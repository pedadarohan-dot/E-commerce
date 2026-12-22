import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { evalProfile } from '../../contracts/src/index.js'
import { blocked, dishes, eta, limits, owned, paise, requireThat, type Customer, type Limits } from './catalog.js'

const dishId=z.string().regex(/^D\d{4}$/)
export const version=z.number().int().nonnegative()
export const change=z.strictObject({
  dish_id:dishId, quantity:z.number().int().min(1).max(100).optional(),
  operation:z.enum(['add','set','replace','remove','switch']).default('add'),
  target:dishId.optional(), expected_version:version.optional(),
  request_id:z.string().trim().min(1).max(128).optional(),
  constraints:limits.optional(),
  approved_revision:z.strictObject({
    max_total:evalProfile.shape.budget.optional(), max_eta:z.number().int().positive().optional()
  }).refine(v=>v.max_total!==undefined || v.max_eta!==undefined).optional()
}).refine(v=> (v.operation==='replace')===Boolean(v.target) &&
  (!(v.approved_revision || v.operation==='switch') || v.expected_version!==undefined))

type Cart={version:number,lines:Record<string,number>,constraints_json:Limits,approved_budget:number|null}
export async function lockCart(db:PoolClient,p:Customer) {
  await db.query('INSERT INTO carts(user_id) VALUES ($1) ON CONFLICT DO NOTHING',[p.user_id])
  return (await db.query<Cart>('SELECT * FROM carts WHERE user_id=$1 FOR UPDATE',[p.user_id])).rows[0]
}
export function checkVersion(c:Cart,expected?:number) {
  requireThat(expected===undefined || expected===c.version,'STALE_CART','Refresh your cart and retry.')
}

export async function quote(db:PoolClient,p:Customer,c:Cart) {
  const ids=Object.keys(c.lines)
  const rows=await dishes(db,p.city,ids)
  requireThat(rows.length===ids.length,'NOT_FOUND','Choose a dish in your city.',404)
  const rules=c.constraints_json
  const cap=Math.min(c.approved_budget ?? p.budget_paise,paise(rules.max_total ?? Infinity),
    paise(rules.under ?? Infinity)-1)
  let total=0, minutes=0
  const lines=rows.map(d=>{
    requireThat(d.restaurant_id===rows[0].restaurant_id,'MULTIPLE_RESTAURANTS','Confirm switching restaurants first.')
    const reason=blocked(p,d,rules)
    requireThat(!reason,reason ?? 'UNAVAILABLE','Choose another dish or remove the conflicting line.')
    const quantity=c.lines[d.id]
    requireThat(Number.isInteger(quantity) && quantity>0 && quantity<=100,'QUANTITY','Use 1 to 100 per item.')
    total+=quantity*d.price_paise
    minutes=Math.max(minutes,eta(p,d))
    return {dish_id:d.id,name:d.name,quantity,price:d.price_paise/100,line_total:quantity*d.price_paise/100}
  })
  requireThat(total<=cap,'BUDGET','Reduce the basket or explicitly approve a revised order limit.')
  return {version:c.version,restaurant_id:rows[0]?.restaurant_id ?? null,restaurant:rows[0]?.restaurant ?? null,
    constraints:rules,budget:cap/100,lines,subtotal:total/100,total:total/100,eta_minutes:minutes,
    city:p.city,estimated_from:p.latitude===null?'city_center':'coordinates'}
}
export function viewCart(pool:Pool,id:string) {
  return owned(pool,id,async(db,p)=>quote(db,p,await lockCart(db,p)))
}

function tighten(c:Cart,input:z.infer<typeof change>) {
  const r=c.constraints_json, next=input.constraints ?? {}, revision=input.approved_revision
  const diets=['nonveg','eggetarian','veg','jain']
  if (next.diet && diets.indexOf(next.diet)>diets.indexOf(r.diet ?? '')) r.diet=next.diet
  if (next.allergens) r.allergens=[...new Set([...(r.allergens ?? []),...next.allergens])].sort()
  if (revision?.max_total!==undefined) {
    c.approved_budget=paise(revision.max_total)
    r.max_total=revision.max_total
    delete r.under
  }
  if (revision?.max_eta!==undefined) r.max_eta=revision.max_eta
  for(const key of ['max_eta','max_total','under'] as const) {
    if(next[key]!==undefined) r[key]=Math.min(next[key],r[key] ?? Infinity)
  }
}

export function mutate(pool:Pool,id:string,input:z.infer<typeof change>) {
  return owned(pool,id,async(db,p)=>{
    const c=await lockCart(db,p)
    if(input.request_id) {
      const previous=await db.query('SELECT operation=$3::jsonb AS same,result FROM cart_requests WHERE user_id=$1 AND request_id=$2',
        [id,input.request_id,input])
      if(previous.rows[0]){
        requireThat(previous.rows[0].same,'RETRY_CONFLICT','Use a new request ID for a different edit.')
        return previous.rows[0].result
      }
    }
    checkVersion(c,input.expected_version)
    const {dish_id:key,operation,target,quantity}=input
    if(operation==='switch') c.lines={}
    if(operation==='remove' || operation==='set' || target)
      requireThat(c.lines[target ?? key],'MISSING_LINE','Choose an existing cart line.')
    if(operation==='remove') delete c.lines[key]
    else if(target) {
      const count=quantity ?? c.lines[target]
      delete c.lines[target]
      c.lines[key]=(c.lines[key] ?? 0)+count
    } else c.lines[key]=(operation==='add' ? c.lines[key] ?? 0 : 0)+(quantity ?? 1)
    tighten(c,input)
    c.version++
    const result=await quote(db,p,c)
    await db.query('UPDATE carts SET version=$2,lines=$3,constraints_json=$4,approved_budget=$5 WHERE user_id=$1',
      [id,c.version,c.lines,c.constraints_json,c.approved_budget])
    if(input.request_id) await db.query('INSERT INTO cart_requests VALUES ($1,$2,$3,$4)',[id,input.request_id,input,result])
    return result
  })
}
