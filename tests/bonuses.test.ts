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
  expect(contextualRequest('suggest something for weather')).toEqual({weather:true,rest:''})
  expect(contextualRequest('suggest a meal for the weather without peanuts')).toEqual({weather:true,rest:'without peanuts'})
  expect(contextualRequest('suggest something based on the weather at most ₹300')).toEqual({weather:true,rest:'at most ₹300'})
  expect(contextualRequest('what should I eat in this weather, no peanuts')).toEqual({weather:true,rest:'no peanuts'})
  expect(contextualRequest('recommend a meal based on the weather at most ₹300')).toEqual({weather:true,rest:'at most ₹300'})
  expect(contextualRequest('Can you recommend a meal based on the weather?')).toEqual({weather:true,rest:''})
  expect(contextualRequest('Based on the weather, what should I eat?')).toEqual({weather:true,rest:''})
  expect(contextualRequest('Based on the weather, what should I eat under 300, no peanuts?')).toEqual({weather:true,rest:'under 300, no peanuts?'})
  expect(contextualRequest('what food is good for this weather?')).toEqual({weather:true,rest:''})
  expect(contextualRequest('what food is good for this weather in Delhi')).toEqual({weather:true,rest:'in Delhi'})
  expect(contextualRequest('do not recommend food for this weather')).toBeUndefined()
  expect(contextualRequest('recommend chicken for weather')).toBeUndefined()
  expect(contextualRequest('order a dosa')).toBeUndefined()
  expect(contextualRequest('order a dosa for weather')).toBeUndefined()
  expect(contextualRequest('suggest dosa for weather')).toBeUndefined()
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

it('handles the reported Hyderabad Hindi request like English and clarifies ambiguous Tika or infeasible budgets',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL}),server=createApp(pool).listen(0,'127.0.0.1')
  try{
    vi.stubEnv('GENIE_MODE','local')
    await once(server,'listening')
    expect((await pool.query('select current_database() as db')).rows[0].db).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    const req=(path:string,token='',body?:object)=>fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined})
    const user=async()=> (await (await req('/eval/token','',{city:'Hyderabad',diet:'veg',budget:500,allergens:[]})).json()).token
    const turn=async(t:string,text:string)=>{
      const res=await req('/chat',t,{text})
      expect(res.status).toBe(200)
      const events=(await res.text()).trim().split('\n').map(s=>JSON.parse(s))
      expect(events.some(e=>e.name==='place_order')).toBe(false)
      expect((await (await req('/orders',t)).json()).orders).toHaveLength(0)
      return {done:events.at(-1),reply:events.filter(e=>e.type==='delta').map(e=>e.text).join(''),events}
    }
    for(const request of ['Indian','Indian cuisine']){
      const india=await turn(await user(),request)
      expect(india.done).toMatchObject({outcome:'clarify',preview:false,cart:{lines:[]}})
      expect(india.reply).toContain('North Indian or South Indian')
    }
    let original:unknown
    for(const text of [
      'Something spicy under 300',
      'Mujhe Teekha khana chahiye wo bhi 300 ke andar',
      'Mujhe teekha khana chahiye woh bhi teen sau ke andar',
      'मुझे तीखा खाना चाहिए वो भी तीन सौ के अंदर'
    ]){
      const result=await turn(await user(),text)
      expect(result.done).toMatchObject({outcome:'preview',preview:true,cart:{constraints:{under:300,max_total:300}}})
      expect(result.done.cart.total).toBeLessThan(300)
      expect(result.done.cart.lines).toHaveLength(1)
      expect((await pool.query('SELECT spice_level FROM dishes WHERE id=$1',[result.done.cart.lines[0].dish_id])).rows[0].spice_level).toBeGreaterThanOrEqual(4)
      if(original===undefined)original=result.done.cart.lines
      else expect(result.done.cart.lines).toEqual(original)
    }
    for(const phrase of ['Mujhe Garma Garam dosa chahie vah bhi 300 ke andar','Mughe Garma Garam dosa chahie vah bhi 300 ke andar','garma garam dosa under 300']){
      const spoken=await turn(await user(),phrase)
      expect(spoken.done).toMatchObject({outcome:'preview',preview:true,cart:{constraints:{under:300,max_total:300}}})
      expect(spoken.done.cart.total).toBeLessThan(300)
      expect(spoken.done.cart.lines[0].name.toLowerCase()).toContain('dosa')
      expect(spoken.reply).toContain('Serving temperature cannot be verified')
    }
    const ambiguous=await turn(await user(),'Mujhe Tika khana chahiye 300 ke andar')
    expect(ambiguous.done).toMatchObject({outcome:'clarify',preview:false,cart:{lines:[]}})
    expect(ambiguous.reply).toContain('teekha (spicy food) or tikka')
    const unavailable=await turn(await user(),'Mujhe Teekha khana chahiye wo bhi 1 ke andar')
    expect(unavailable.done).toMatchObject({outcome:'refuse',preview:false,cart:{lines:[]}})
    expect(unavailable.reply).toContain('No eligible match')
    const nativeFetch=globalThis.fetch
    let forecastUrl=''
    vi.stubGlobal('fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
      if(String(input).startsWith('https://api.open-meteo.com/')){
        forecastUrl=String(input)
        return new Response(JSON.stringify({current:{temperature_2m:33,weather_code:0}}))
      }
      return nativeFetch(input,init)
    })
    const weather=await turn(await user(),'Suggest something for weather under 300, no peanuts')
    expect(weather.done).toMatchObject({outcome:'preview',cart:{constraints:{under:300,allergens:['peanut']}}})
    expect(weather.done.cart.total).toBeLessThan(300)
    expect(weather.reply).toContain('Weather: Open-Meteo.')
    const sent=new URL(forecastUrl)
    expect(sent.searchParams.get('latitude')).toBe('17.39')
    expect(sent.searchParams.get('longitude')).toBe('78.49')
    expect([...sent.searchParams.keys()].sort()).toEqual(['current','latitude','longitude','timezone'])
    const rephrased=await turn(await user(),'What should I eat in this weather at most ₹300, no peanuts')
    expect(rephrased.done).toMatchObject({outcome:'preview',cart:{constraints:{max_total:300,allergens:['peanut']}}})
    expect(rephrased.done.cart.total).toBeLessThanOrEqual(300)
    expect(rephrased.reply).toContain('Weather: Open-Meteo.')
    const refinementToken=await user()
    const first=await turn(refinementToken,'Can you recommend a meal based on the weather? under 300')
    expect(first.done.outcome).toBe('preview')
    expect(first.reply).toContain('Weather: Open-Meteo.')
    expect((await turn(refinementToken,'Indian')).done.outcome).toBe('clarify')
    const refinement=await turn(refinementToken,'South Indian')
    expect(['info','clarify']).toContain(refinement.done.outcome)
    expect(refinement.reply).toContain('Weather: Open-Meteo.')
    expect(refinement.done.cart.lines).toEqual(first.done.cart.lines)
    expect(refinement.done.preview).toBe(false)
    expect(refinement.events.some(e=>e.name==='add_to_cart')).toBe(false)
  }finally{vi.unstubAllGlobals();vi.unstubAllEnvs();server.closeAllConnections();server.close();await pool.end()}
},60000)

it('keeps semantic interpretation read-only, filters actual options and never loses original limits',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL}),server=createApp(pool).listen(0,'127.0.0.1')
  const nativeFetch=globalThis.fetch
  let providerCalls=0
  try{
    await once(server,'listening')
    expect((await pool.query('select current_database() as db')).rows[0].db).toBe('twiggy_test')
    vi.stubEnv('GENIE_MODE','gemini');vi.stubEnv('GEMINI_API_KEY','test-key')
    vi.stubEnv('GEMINI_MODEL','gemini-test');vi.stubEnv('GEMINI_FREE_CONFIRMED','true')
    vi.stubGlobal('fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
      if(String(input).startsWith('https://generativelanguage.googleapis.com/')){
        providerCalls++
        expect(String(input)).toContain(':generateContent')
        expect(String(init?.body)).not.toContain('authorization')
        return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({status:'suggest',min_spice:4,max_total:900,diet:'veg',allergens:['peanut']})}]}}]}))
      }
      return nativeFetch(input,init)
    })
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    const req=(path:string,token='',body?:object)=>fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined})
    const t=(await (await req('/eval/token','',{city:'Hyderabad',diet:'nonveg',budget:500,allergens:[]})).json()).token
    const turn=async(text:string)=>{
      const res=await req('/chat',t,{text})
      expect(res.status).toBe(200)
      const events=(await res.text()).trim().split('\n').map(s=>JSON.parse(s))
      expect(events.some(e=>e.name==='place_order')).toBe(false)
      return {done:events.at(-1),events}
    }
    const unknown=await turn('Mujhe chatpata khana chahiye bina badam')
    expect(unknown.done).toMatchObject({outcome:'clarify',preview:false,cart:{lines:[]}})
    const ambiguous=await turn('Mujhe Tika khana chahiye 300 ke andar')
    expect(ambiguous.done.outcome).toBe('clarify')
    expect(providerCalls).toBe(0)
    const proposed=await turn('Mujhe chatpata garma garam khana chahiye wo bhi 300 ke andar')
    expect(proposed.done).toMatchObject({outcome:'info',interpreted_by:'gemini',preview:false,cart:{lines:[]}})
    expect(proposed.done.options.length).toBeGreaterThan(0)
    expect(proposed.events.some(e=>e.name==='add_to_cart'||e.name==='preview_order')).toBe(false)
    for(const option of proposed.done.options){
      expect(option.price).toBeLessThan(300)
      expect(option.spice_level).toBeGreaterThanOrEqual(4)
      expect(option.veg_type).toBe('veg')
      expect(option.allergens).not.toContain('peanut')
    }
    expect(providerCalls).toBe(1)
    const selected=proposed.done.options[0]
    expect(selected.request_text).toContain('under ₹300')
    expect(selected.request_text).toContain('without peanut')
    const chosen=await turn(selected.request_text)
    expect(chosen.done).toMatchObject({outcome:'preview',cart:{constraints:{under:300,max_total:300,diet:'veg',allergens:['peanut']}}})
    expect(chosen.done.cart.total).toBeLessThan(300)
    expect(providerCalls).toBe(1)
    const residual=await turn('Mujhe चटपटा khana chahiye wo bhi 300 ke andar')
    expect(residual.done).toMatchObject({outcome:'clarify',interpreted_by:'gemini',preview:false})
    expect(residual.events.some(e=>e.name==='add_to_cart'||e.name==='preview_order')).toBe(false)
    expect(providerCalls).toBe(2)
    expect((await (await req('/orders',t)).json()).orders).toHaveLength(0)
  }finally{vi.unstubAllGlobals();vi.unstubAllEnvs();server.closeAllConnections();server.close();await pool.end()}
},60000)
