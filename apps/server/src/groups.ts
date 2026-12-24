import { connectWithRetry } from '../../../packages/commerce/src/connect.js'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { createHash,randomBytes } from 'node:crypto'
import type {Pool,PoolClient} from 'pg'
import {z,ZodError} from 'zod'
import {evalProfile} from '../../../packages/contracts/src/index.js'
import {blocked,dishes,owned,paise,requireThat,Rejection,type Customer,type Limits} from '../../../packages/commerce/src/catalog.js'
import {lockCart,quote} from '../../../packages/commerce/src/cart.js'
import {authenticate} from './identity.js'

type Group={id:string,owner_id:string,city:string,restaurant_id:string,budget_paise:number,closed:boolean}
type Line={request_id:string,dish_id:string,quantity:number,diet:z.infer<typeof evalProfile.shape.diet>,allergens:z.infer<typeof evalProfile.shape.allergens>}
const token=z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const prefs=z.strictObject({token,diet:evalProfile.shape.diet,allergens:evalProfile.shape.allergens})
const add=prefs.extend({request_id:z.uuid(),dish_id:z.string().regex(/^D\d{4}$/),quantity:z.number().int().min(1).max(10)})
const digest=(s:string)=>createHash('sha256').update(s).digest()
const diets=['nonveg','eggetarian','veg','jain'] as const
function rulesFor(lines:Line[],previous:Limits={}):Limits{
  const strictest=[...lines.map(x=>x.diet),previous.diet??'nonveg'].sort((a,b)=>diets.indexOf(b)-diets.indexOf(a))[0]
  return {...previous,diet:strictest,allergens:[...new Set([...previous.allergens??[],...lines.flatMap(l=>l.allergens)])].sort()}
}
async function transaction<T>(pool:Pool,work:(db:PoolClient)=>Promise<T>){
  const db=await connectWithRetry(() => pool.connect())
  try{await db.query('BEGIN');const result=await work(db);await db.query('COMMIT');return result}
  catch(error){await db.query('ROLLBACK');throw error}
  finally{db.release()}
}
async function groupBy(db:PoolClient,field:'invite_digest'|'id',value:Buffer|string,owner?:string){
  const row=(await db.query<Group>('SELECT * FROM group_orders WHERE '+field+'=$1 AND NOT closed AND expires_at>now()'+(owner?' AND owner_id=$2':'')+' FOR UPDATE',owner?[value,owner]:[value])).rows[0]
  requireThat(row,'GROUP_MISSING','This group link is closed, expired or invalid.',404)
  const host=(await db.query<Customer>('SELECT * FROM profiles WHERE user_id=$1 FOR UPDATE',[row.owner_id])).rows[0]
  requireThat(host&&host.city===row.city,'GROUP_CHANGED','Host preferences changed. Ask for a fresh link.')
  const lines=(await db.query<Line>('SELECT request_id,dish_id,quantity,diet,allergens FROM group_lines WHERE group_id=$1 ORDER BY request_id',[row.id])).rows
  return {row,host,lines}
}
async function validate(db:PoolClient,group:Group,host:Customer,lines:Line[]){
  const ids=[...new Set(lines.map(l=>l.dish_id))]
  for(const id of ids)requireThat(lines.filter(l=>l.dish_id===id).reduce((n,l)=>n+l.quantity,0)<=100,"GROUP_LIMIT","A dish cannot exceed 100 portions.")
  const menu=await dishes(db,group.city,ids)
  const rules=rulesFor(lines)
  const cap=Math.min(host.budget_paise,group.budget_paise)
  let total=0
  const items=lines.map(line=>{
    const d=menu.find(d=>d.id===line.dish_id)
    requireThat(d&&d.restaurant_id===group.restaurant_id,'GROUP_MENU','Choose an item from the shared restaurant.')
    requireThat(!blocked(host,d,rules),'GROUP_SAFETY','The group basket must respect the strictest diet and every declared allergen.')
    total+=d.price_paise*line.quantity
    return {dish_id:d.id,name:d.name,quantity:line.quantity,price:d.price_paise/100,diet:line.diet,allergens:line.allergens}
  })
  requireThat(total<=cap,'GROUP_BUDGET','That exceeds the shared budget.')
  return {items,total:total/100,budget:cap/100,rules}
}
export function groups(pool:Pool){
  const router=Router()
  router.use('/groups',rateLimit({windowMs:60_000,limit:80}))
  router.post('/groups',async(req,res)=>{
    const actor=await authenticate(pool,req);if(!actor)return res.sendStatus(401)
    const input=z.strictObject({restaurant_id:z.string().regex(/^R\d{3,4}$/),budget:evalProfile.shape.budget}).parse(req.body)
    const invite=randomBytes(32).toString('base64url')
    const row=await owned(pool,actor.id,async(db,host)=>{
      requireThat(paise(input.budget)<=host.budget_paise,'GROUP_BUDGET','The group budget cannot exceed your profile limit.')
      const valid=(await db.query('SELECT id FROM restaurants WHERE id=$1 AND city=$2 AND is_open',[input.restaurant_id,host.city])).rowCount
      requireThat(valid,'GROUP_MENU','Choose an open restaurant in your city.')
      const active=(await db.query('SELECT count(*)::int AS n FROM group_orders WHERE owner_id=$1 AND NOT closed AND expires_at>now()',[actor.id])).rows[0].n
      requireThat(active<5,'GROUP_LIMIT','Close or wait for existing group links before creating more.')
      return (await db.query('INSERT INTO group_orders(owner_id,invite_digest,city,restaurant_id,budget_paise) VALUES ($1,$2,$3,$4,$5) RETURNING id',[actor.id,digest(invite),host.city,input.restaurant_id,paise(input.budget)])).rows[0]
    })
    res.status(201).json({id:row.id,token:invite})
  })
  router.post('/groups/guest/menu',async(req,res)=>{
    const input=prefs.parse(req.body)
    const result=await transaction(pool,async db=>{
      const {row,host,lines}=await groupBy(db,'invite_digest',digest(input.token))
      const current=await validate(db,row,host,lines)
      const proposed:Line={request_id:'',dish_id:'',quantity:1,diet:input.diet,allergens:input.allergens}
      const rule=rulesFor([...lines,proposed])
      const all=(await dishes(db,row.city)).filter(d=>d.restaurant_id===row.restaurant_id)
      const compatible=lines.every(l=>{const d=all.find(d=>d.id===l.dish_id);return d&&!blocked(host,d,rule)})
      return {city:row.city,restaurant:all[0]?.restaurant??'Shared restaurant',remaining:current.budget-current.total,
        items:compatible?all.filter(d=>!blocked(host,d,rule)&&d.price_paise<=paise(current.budget-current.total)).map(d=>({dish_id:d.id,name:d.name,price:d.price_paise/100})):[],
        note:compatible?'All items must respect the strictest shared dietary rules.':'Your preferences conflict with existing group selections.'}
    })
    res.json(result)
  })
  router.post('/groups/guest/add',async(req,res)=>{
    const input=add.parse(req.body)
    const result=await transaction(pool,async db=>{
      const {row,host,lines}=await groupBy(db,'invite_digest',digest(input.token))
      const candidate:Line={request_id:input.request_id,dish_id:input.dish_id,quantity:input.quantity,diet:input.diet,allergens:input.allergens}
      const existing=lines.find(l=>l.request_id===candidate.request_id)
      if(existing){
        requireThat(existing.dish_id===candidate.dish_id&&existing.quantity===candidate.quantity&&existing.diet===candidate.diet&&JSON.stringify(existing.allergens)===JSON.stringify(candidate.allergens),'GROUP_REPLAY','Retry with a fresh request ID.')
        const current=await validate(db,row,host,lines)
        return {added:true,total:current.total,remaining:current.budget-current.total}
      }
      requireThat(lines.length<24,'GROUP_LIMIT','This group is full.')
      const next=await validate(db,row,host,[...lines,candidate])
      await db.query('INSERT INTO group_lines(group_id,request_id,dish_id,quantity,diet,allergens) VALUES ($1,$2,$3,$4,$5,$6)',[row.id,candidate.request_id,candidate.dish_id,candidate.quantity,candidate.diet,candidate.allergens])
      return {added:true,total:next.total,remaining:next.budget-next.total}
    })
    res.json(result)
  })
  router.get('/groups/:id',async(req,res)=>{
    const actor=await authenticate(pool,req);if(!actor)return res.sendStatus(401)
    const result=await transaction(pool,async db=>{
      const {row,host,lines}=await groupBy(db,'id',z.uuid().parse(req.params.id),actor.id)
      const summary=await validate(db,row,host,lines)
      return {items:summary.items,total:summary.total,budget:summary.budget}
    })
    res.json(result)
  })
  router.post('/groups/:id/import',async(req,res)=>{
    const actor=await authenticate(pool,req);if(!actor)return res.sendStatus(401)
    z.strictObject({}).parse(req.body)
    const result=await transaction(pool,async db=>{
      const {row,host,lines}=await groupBy(db,'id',z.uuid().parse(req.params.id),actor.id)
      requireThat(lines.length,'GROUP_EMPTY','Wait for friends to add dishes.')
      const summary=await validate(db,row,host,lines)
      const cart=await lockCart(db,host)
      requireThat(Object.keys(cart.lines).length===0,'GROUP_CART','Empty your existing basket before importing the group.')
      for(const line of lines)cart.lines[line.dish_id]=(cart.lines[line.dish_id]??0)+line.quantity
      cart.constraints_json=rulesFor(lines,{...cart.constraints_json,max_total:Math.min(cart.constraints_json.max_total??Infinity,summary.budget)})
      cart.version++
      const result=await quote(db,host,cart)
      await db.query('UPDATE carts SET version=$2,lines=$3,constraints_json=$4 WHERE user_id=$1',[host.user_id,cart.version,cart.lines,cart.constraints_json])
      await db.query('UPDATE group_orders SET closed=true WHERE id=$1',[row.id])
      return result
    })
    res.json(result)
  })
  router.post('/groups/:id/close',async(req,res)=>{
    const actor=await authenticate(pool,req);if(!actor)return res.sendStatus(401)
    const id=z.uuid().parse(req.params.id)
    const result=await pool.query('UPDATE group_orders SET closed=true WHERE id=$1 AND owner_id=$2',[id,actor.id])
    res.sendStatus(result.rowCount?204:404)
  })
  router.use((err:unknown,_req:import('express').Request,res:import('express').Response,next:import('express').NextFunction)=>{
    if(err instanceof Rejection)return res.status(err.status).json({code:err.code,message:err.message})
    if(err instanceof ZodError)return res.status(400).json({message:'Check group fields and values.'})
    next(err)
  })
  return router
}
