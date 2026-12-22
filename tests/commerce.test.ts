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
