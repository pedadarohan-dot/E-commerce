import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Pool } from 'pg'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { createApp } from '../apps/server/src/app.js'

const pool = new Pool({connectionString:process.env.DATABASE_URL})
let server:Server, base:string
beforeAll(async()=>{
  expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe('twiggy_test')
  server=createApp(pool).listen(0,'127.0.0.1')
  await new Promise<void>(resolve=>server.once('listening',resolve))
  base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
})
afterAll(async()=>{server?.close(); await pool.end()})
async function call(token:string,path:string,body?:unknown,status=200,method=body?'POST':'GET'){
  const res=await fetch(base+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify(body)})
  const data=await res.json()
  expect(res.status, data.code ?? path).toBe(status)
  return data
}
async function user(extra:object={}):Promise<string>{
  return (await call('','/eval/token',{diet:'veg',city:'Bengaluru',budget:500,allergens:['peanut'],...extra})).token
}
it('requires identity, validates filters and never combines different dish matches',async()=>{
  await call('bad','/restaurants',undefined,401)
  const t=await user()
  await call(t,'/restaurants?user_id=other',undefined,400)
  const menu=await call(t,'/restaurants/R001/menu')
  expect(menu.restaurants[0].dishes).toHaveLength(25)
  expect(JSON.stringify(menu)).not.toContain('description')
  const hits=await call(t,'/restaurants?min_spice=4&max_price=300')
  expect(hits.restaurants.some((r:{restaurant_id:string})=>r.restaurant_id==='R001')).toBe(false)
  const found=await call(t,'/restaurants?cuisine=South%20Indian&min_rating=4&max_price=343&min_spice=4')
  expect(found.restaurants.length).toBeGreaterThan(0)
  for(const r of found.restaurants){
    expect(r.is_open).toBe(true)
    for(const d of r.dishes){
      expect(d.veg_type).toBe('veg')
      expect(d.allergens).not.toContain('peanut')
      expect(d.price).toBeLessThanOrEqual(343)
      expect(d.spice_level).toBeGreaterThanOrEqual(4)
    }
  }
})
it('uses saved coordinates and resets them after an address change',async()=>{
  const t=await user()
  const menu=()=>call(t,'/restaurants/R001/menu')
  expect((await menu()).estimated_from).toBe('city_center')
  await call(t,'/profile',{coordinates:{latitude:13.04221,longitude:77.61355}},200,'PATCH')
  const near=await menu()
  expect(near.restaurants[0].dishes.find((d:{dish_id:string})=>d.dish_id==='D0001').eta_minutes).toBe(10)
  await call(t,'/profile',{address:'Demo street'},200,'PATCH')
  expect((await menu()).estimated_from).toBe('city_center')
})

it('preserves stricter rules through edits and rolls back an unsafe swap',async()=>{
  const t=await user({diet:'nonveg',allergens:[],budget:1000})
  const first=await call(t,'/cart',{dish_id:'D0001',constraints:{diet:'veg',allergens:['peanuts'],max_total:600}})
  expect(first.total).toBe(343)
  for(const [dish_id,code] of [['D0002','DIET'],['D0010','ALLERGEN'],['D0001','BUDGET']]){
    expect((await call(t,'/cart',{dish_id},409)).code).toBe(code)
  }
  await call(t,'/cart',{dish_id:'D0010',operation:'replace',target:'D0001'},409)
  expect(await call(t,'/cart')).toEqual(first)
  const second=await call(t,'/cart',{dish_id:'D0005',operation:'replace',target:'D0001'})
  expect(second.total).toBe(286)
  expect((await call(t,'/cart',{dish_id:'D0005',operation:'set',quantity:2})).total).toBe(572)
  await call(t,'/cart',{dish_id:'D0005',expected_version:1},409)
  expect((await call(t,'/cart',{operation:'remove',dish_id:'D0005'})).lines).toEqual([])
})
it('enforces owner boundaries, retry identity and explicit budget changes',async()=>{
  const a=await user(), b=await user()
  const edit={dish_id:'D0001',request_id:'first'}
  const [one,two]=await Promise.all([call(a,'/cart',edit),call(a,'/cart',edit)])
  expect(one).toEqual(two)
  expect((await call(a,'/cart')).total).toBe(343)
  await call(a,'/cart',{...edit,quantity:2},409)
  expect((await call(b,'/cart')).lines).toEqual([])
  await call(a,'/cart',{dish_id:'D0001',quantity:0},400)
  await call(a,'/cart',{dish_id:'D0001',constraints:{max_total:800}},409)
  await call(a,'/cart',{dish_id:'D0001',approved_revision:{max_total:800}},400)
  expect((await call(a,'/cart',{dish_id:'D0001',expected_version:1,approved_revision:{max_total:800}})).total).toBe(686)
  expect((await call(a,'/profile')).budget).toBe(500)
})
it('blocks closed, mixed, excluded and late dishes and respects strict ceilings',async()=>{
  const a=await user({diet:'nonveg',budget:5000})
  const closed=(await pool.query("SELECT d.id FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE NOT is_open AND city='Bengaluru' LIMIT 1")).rows[0]
  expect((await call(a,'/cart',{dish_id:closed.id},409)).code).toBe('CLOSED')
  for(const constraints of [{max_eta:1},{under:343},{diet:'jain'}])
    await call(a,'/cart',{dish_id:'D0001',constraints},409)
  await call(a,'/cart',{dish_id:'D0001',constraints:{max_total:343}})
  await call(a,'/cart',{dish_id:'D1354'},409)
  expect((await call(a,'/cart')).total).toBe(343)
})

it('rejects missing, foreign, expired, edited and profile-stale confirmations',async()=>{
  const t=await user(), foreign=await user()
  const preview=async()=>({confirmation_id:(await call(t,'/orders/preview',{})).confirmation_id})
  await call(t,'/orders',{},400)
  await call(t,'/orders/preview',{},409)
  await call(t,'/cart',{dish_id:'D0001'})
  const first=await preview()
  await call(foreign,'/orders',first,409)
  await call(t,'/cart',{operation:'replace',target:'D0001',dish_id:'D0005'})
  await call(t,'/orders',first,409)
  const second=await preview()
  await call(t,'/profile',{address:'Demo road'},200,'PATCH')
  await call(t,'/orders',second,409)
  const expired=await preview()
  const id=(await call(t,'/profile')).id
  await pool.query('UPDATE previews SET expires_at=now() WHERE user_id=$1',[id])
  await call(t,'/orders',expired,409)
  expect((await pool.query('SELECT * FROM orders WHERE user_id=$1',[id])).rowCount).toBe(0)
})
it('serializes concurrent placements, returns one receipt and clears the cart once',async()=>{
  const t=await user()
  await call(t,'/cart',{dish_id:'D0001'})
  const {confirmation_id}=await call(t,'/orders/preview',{})
  const results=await Promise.all([1,2,3].map(()=>call(t,'/orders',{confirmation_id})))
  expect(new Set(results.map(r=>r.order_id)).size).toBe(1)
  expect(results.filter(r=>r.replayed)).toHaveLength(2)
  expect((await call(t,'/cart')).lines).toEqual([])
  expect(results.find(r=>!r.replayed).summary.total).toBe(343)
})
it('separates budget approval and the two high-spend confirmations',async()=>{
  const t=await user({diet:'nonveg',allergens:[],budget:2000})
  await call(t,'/cart',{dish_id:'D1354',quantity:20})
  const normal=await call(t,'/orders/preview',{})
  expect(normal.summary.total).toBe(2000)
  expect(normal.requires_second_approval).toBe(false)
  expect((await call(t,'/orders',{confirmation_id:normal.confirmation_id})).status).toBe('PLACED')
  const edit={dish_id:'D1354',quantity:21}
  await call(t,'/cart',edit,409)
  await call(t,'/cart',{...edit,expected_version:2,approved_revision:{max_total:2100}})
  const {confirmation_id}=await call(t,'/orders/preview',{})
  const send=()=>call(t,'/orders',{confirmation_id})
  await call(t,'/orders',{confirmation_id,challenge_response:'x'.repeat(43)},409)
  const pending=await send()
  expect(pending.status).toBe('SECOND_APPROVAL_REQUIRED')
  expect((await send()).challenge).toBe(pending.challenge)
  expect((await call(t,'/cart')).total).toBe(2100)
  const receipt=await call(t,'/orders',{confirmation_id,challenge_response:pending.challenge})
  expect(receipt.status).toBe('PLACED')
  expect(receipt.demo).toBe(true)
})
it('uses the first paise above the threshold',async()=>{
  const {needsChallenge}=await import('../packages/commerce/src/checkout.js')
  expect(needsChallenge(2000)).toBe(false)
  expect(needsChallenge(2000.01)).toBe(true)
})

async function purchase(){
  const token=await user()
  const id=(await call(token,'/profile')).id
  await call(token,'/cart',{dish_id:'D0001'})
  const {confirmation_id}=await call(token,'/orders/preview',{})
  const receipt=await call(token,'/orders',{confirmation_id})
  return {token,id,order:receipt.order_id,start:Date.parse(receipt.placed_at)}
}
it('catches up after downtime once per transition across overlapping workers',async()=>{
  const {tick}=await import('../packages/commerce/src/lifecycle.js')
  const {token,id,order,start}=await purchase()
  const path='/orders/'+order
  await call(await user(),path,undefined,404)
  await call(await user(),path+'/cancel',{},404)
  const future=new Date(start+300000)
  const restarted=new Pool({connectionString:process.env.DATABASE_URL})
  try { await Promise.all([tick(pool,future,id),tick(restarted,future,id)]) }
  finally { await restarted.end() }
  const tracked=await call(token,path)
  expect(tracked.status).toBe('DELIVERED')
  expect(tracked.events.map((e:{status:string})=>e.status)).toEqual(['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'])
  expect((await call(token,path+'/cancel',{},409)).code).toBe('TOO_LATE')
  const response=await fetch(base+path+'/events',{headers:{authorization:'Bearer '+token,'last-event-id':tracked.events[3].sequence}})
  const data=await response.text()
  expect(data).toContain('DELIVERED')
  expect(data).not.toContain('PLACED')
  await call(await user(),path+'/events',undefined,404)
})
it('allows early cancellation, keeps it terminal and races safely with preparation',async()=>{
  const {tick,track}=await import('../packages/commerce/src/lifecycle.js')
  const a=await purchase()
  const path='/orders/'+a.order+'/cancel'
  expect((await call(a.token,path,{})).status).toBe('CANCELLED')
  await tick(pool,new Date(a.start+300000),a.id)
  expect((await call(a.token,path,{})).events).toHaveLength(2)
  const b=await purchase()
  const accepted=new Date(b.start+20000)
  await tick(pool,accepted,b.id)
  expect((await track(pool,b.id,b.order,true,accepted)).status).toBe('CANCELLED')
  const c=await purchase()
  const late=new Date(c.start+60000)
  await Promise.all([track(pool,c.id,c.order,true,late),tick(pool,late,c.id)])
  const result=await track(pool,c.id,c.order,false,late)
  expect(result.status).toBe('PREPARING')
  expect(result.events).toHaveLength(3)
})

it('rechecks normalized allergens, uncertain metadata, closing and price changes at placement',async()=>{
  const {place}=await import('../packages/commerce/src/checkout.js')
  const token=await user()
  const id=(await call(token,'/profile')).id
  await call(token,'/cart',{dish_id:'D0001'})
  const {confirmation_id}=await call(token,'/orders/preview',{})
  // Shadow the catalogue only on this connection. Never change the organizer seed.
  const isolated=new Pool({connectionString:process.env.DATABASE_URL,max:1})
  try {
    await isolated.query("CREATE TEMP TABLE restaurants AS SELECT * FROM public.restaurants WHERE id='R001'")
    await isolated.query("CREATE TEMP TABLE dishes AS SELECT * FROM public.dishes WHERE id='D0001'")
    const attempt=()=>place(isolated,id,{confirmation_id})
    await isolated.query("UPDATE pg_temp.dishes SET allergens=ARRAY['Peanuts']")
    await expect(attempt()).rejects.toMatchObject({code:'ALLERGEN'})
    await isolated.query('UPDATE pg_temp.dishes SET allergens=NULL')
    await expect(attempt()).rejects.toMatchObject({code:'UNKNOWN_SAFETY'})
    await isolated.query("UPDATE pg_temp.dishes SET allergens='{}',price_paise=price_paise+1")
    await expect(attempt()).rejects.toMatchObject({code:'STALE_PREVIEW'})
    await isolated.query('UPDATE pg_temp.restaurants SET is_open=false')
    await expect(attempt()).rejects.toMatchObject({code:'CLOSED'})
    expect((await call(token,'/cart')).total).toBe(343)
    expect((await pool.query('SELECT id FROM orders WHERE user_id=$1',[id])).rowCount).toBe(0)
  } finally {await isolated.end()}
})
