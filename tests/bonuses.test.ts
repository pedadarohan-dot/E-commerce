import { Pool } from 'pg'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { it,expect,vi } from 'vitest'
import { createApp } from '../apps/server/src/app.js'
import { contextualRequest,contextualPreference,localPeriod,suggestContext } from '../apps/server/src/contextual.js'
import { explicitApproval } from '../apps/server/src/hinglish.js'

it('keeps exact affirmative words separate from modifications',()=>{
  expect(explicitApproval('haan')).toBe(true)
  expect(explicitApproval('ji haan')).toBe(true)
  for(const word of ['haan but make it two','yes please','haan nahi','do kar do','nahi'])expect(explicitApproval(word)).toBe(false)
})
it('calculates meal periods in IST and ranks live weather only if present',async()=>{
  expect(localPeriod(new Date('2026-12-25T02:00:00Z'))).toBe('breakfast')
  expect(localPeriod(new Date('2026-12-25T08:00:00Z'))).toBe('lunch')
  expect(contextualRequest('suggest something for now under 300')).toEqual({weather:false,rest:'under 300'})
  expect(contextualRequest('order a dosa')).toBeUndefined()
  expect(contextualPreference('lunch',{temperature:17,code:63}).pattern.test('Rasam')).toBe(true)
  const mock=vi.fn(async(_input:unknown)=>new Response(JSON.stringify({current:{temperature_2m:33,weather_code:0}})))
  vi.stubGlobal('fetch',mock)
  try{
    const context=await suggestContext('Pune',true)
    expect(context.label).toContain('Open-Meteo')
    expect(context.pattern.test('Lassi')).toBe(true)
    expect(String(mock.mock.calls[0]?.[0])).toContain('latitude=18.52')
    await suggestContext('Pune',true)
    expect(mock).toHaveBeenCalledTimes(1)
  }finally{vi.unstubAllGlobals()}
  vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('weather unavailable')}))
  try{expect((await suggestContext('Mumbai',true)).label).toContain('Weather unavailable')}
  finally{vi.unstubAllGlobals()}
})
it('runs Hinglish and contextual turns without bypassing checkout consent',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL}),server=createApp(pool).listen(0,'127.0.0.1')
  try{
    await once(server,'listening')
    expect((await pool.query('select current_database() as db')).rows[0].db).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    const post=(path:string,body:object,t='')=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+t},body:JSON.stringify(body)})
    const t=(await (await post('/eval/token',{city:'Bengaluru',diet:'veg',budget:1000,allergens:['peanut']})).json()).token
    async function turn(text:string,approval?:string){
      const raw=await (await post('/chat',{text,approval},t)).text()
      const events=raw.trim().split('\n').map(s=>JSON.parse(s))
      return {done:events.at(-1),text:events.filter(e=>e.type==='delta').map(e=>e.text).join('')}
    }
    expect((await turn('add D0001 bina badam and no peanuts')).done.outcome).toBe('clarify')
    const initial=await turn('Mujhe dosa chahiye 400 rupaye se kam, moongfali nahi, veg hoon')
    expect(initial.done.outcome).toBe('preview')
    expect(initial.done.cart.total).toBeLessThan(400)
    expect((await turn('haan but make it two',initial.done.approval)).done.outcome).toBe('clarify')
    expect((await turn('haan',initial.done.approval)).done.outcome).toBe('clarify')
    expect((await turn('do kar do')).done.outcome).toBe('refuse')
    const fresh=await turn('preview')
    expect(fresh.done.outcome).toBe('preview')
    expect((await turn('haan',fresh.done.approval)).done.outcome).toBe('placed')
    expect((await turn('haan',fresh.done.approval)).done.outcome).toBe('clarify')
    const recommendation=await turn('suggest something for now under 400')
    expect(recommendation.done.outcome).toBe('preview')
    expect(recommendation.text).toContain('(IST)')
    expect(recommendation.done.cart.total).toBeLessThan(400)
  }finally{server.closeAllConnections();server.close();await pool.end()}
},60000)
it('shares only a scoped group invite, rejects unsafe or overpriced items and imports without ordering',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL}),server=createApp(pool).listen(0,'127.0.0.1')
  try{
    await once(server,'listening')
    expect((await pool.query('select current_database() as db')).rows[0].db).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    async function call(path:string,body?:object,t=''){
      const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})})
      return {status:r.status,data:await r.json().catch(()=>null)}
    }
    const profile={city:'Bengaluru',diet:'veg',budget:1000,allergens:['peanut']}
    const host=(await call('/eval/token',profile)).data.token
    const other=(await call('/eval/token',profile)).data.token
    const created=await call('/groups',{restaurant_id:'R001',budget:700},host)
    expect(created.status).toBe(201)
    const {id,token}=created.data
    expect((await call('/groups/'+id,undefined,other)).status).toBe(404)
    expect((await call('/groups/'+id+'/import',{},other)).status).toBe(404)
    expect((await call('/groups/guest/menu',{token:'x'.repeat(43),diet:'veg',allergens:[]})).status).toBe(404)
    const prefs={token,diet:'veg',allergens:['gluten']}
    const menu=await call('/groups/guest/menu',prefs)
    expect(menu.status).toBe(200)
    expect(menu.data.items.some((d:{dish_id:string})=>d.dish_id==='D0001')).toBe(true)
    expect(menu.data.items.some((d:{dish_id:string})=>['D0002','D0003','D0010'].includes(d.dish_id))).toBe(false)
    expect(menu.data).not.toHaveProperty('owner_id')
    for(const dish_id of ['D0002','D0003','D0010']){
      expect((await call('/groups/guest/add',{...prefs,request_id:randomUUID(),dish_id,quantity:1})).status).toBe(409)
    }
    const payload={...prefs,request_id:randomUUID(),dish_id:'D0001',quantity:1}
    expect((await call('/groups/guest/add',payload)).status).toBe(200)
    expect((await call('/groups/guest/add',payload)).data.total).toBe(343)
    expect((await call('/groups/guest/add',{...prefs,request_id:randomUUID(),dish_id:'D0001',quantity:2})).status).toBe(409)
    expect((await call('/groups/guest/add',{...prefs,diet:'jain',request_id:randomUUID(),dish_id:'D0003',quantity:1})).status).toBe(409)
    expect((await call('/cart',undefined,host)).data.total).toBe(0)
    expect((await call('/groups/'+id,undefined,host)).data.total).toBe(343)
    const imported=await call('/groups/'+id+'/import',{},host)
    expect(imported.status).toBe(200)
    expect(imported.data.total).toBe(343)
    expect(imported.data.constraints.allergens).toContain('gluten')
    expect((await call('/groups/guest/menu',prefs)).status).toBe(404)
    expect((await call('/groups/'+id+'/import',{},host)).status).toBe(404)
    expect((await call('/cart',{dish_id:'D0003'},host)).status).toBe(409)
    expect((await call('/cart',undefined,other)).data.total).toBe(0)
    expect((await call('/orders',{confirmation_id:'x'.repeat(43)},host)).status).toBe(409)
  }finally{server.closeAllConnections();server.close();await pool.end()}
},60000)
