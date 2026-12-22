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
