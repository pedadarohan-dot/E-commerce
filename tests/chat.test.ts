import { Pool } from 'pg'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { it,expect,vi } from 'vitest'
import { createApp } from '../apps/server/src/app.js'

it('runs authenticated turns over real MCP and never reuses consent',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL})
  const server=createApp(pool).listen(0,'127.0.0.1')
  try {
    await once(server,'listening')
    expect((await pool.query('SELECT current_database() AS db')).rows[0].db).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    async function post(path:string,body:object,token=''){
      return fetch(base+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)})
    }
    async function user(){
      return (await (await post('/eval/token',{city:'Bengaluru',diet:'nonveg',budget:5000,allergens:['peanut']})).json()).token
    }
    const a=await user(),b=await user()
    async function turn(text:string,approval?:string,token=a){
      const raw=await (await post('/chat',{text,approval},token)).text()
      expect(raw).not.toContain('confirmation_id')
      expect(raw).not.toContain('challenge_response')
      const events=raw.trim().split('\n').map(s=>JSON.parse(s))
      expect(events[0].name).toBe('view_cart')
      return events.at(-1)
    }
    expect((await post('/chat',{text:'yes'})).status).toBe(401)
    expect((await turn('make it two')).outcome).toBe('clarify')
    expect((await turn('order something')).outcome).toBe('clarify')
    expect((await turn('add D0010 without dairy and peanuts')).outcome).toBe('refuse')
    const first=await turn('add D0001')
    expect(first.preview).toBe(true)
    expect((await turn('yes',first.approval,b)).outcome).toBe('clarify')
    const two=await turn('make it two',first.approval)
    expect(two.cart.total).toBe(686)
    expect((await turn('yes',first.approval)).outcome).toBe('clarify')
    const swap=await turn('swap it for something less spicy')
    expect(swap.cart.lines[0].dish_id).not.toBe('D0001')
    const spice=await pool.query('SELECT spice_level FROM dishes WHERE id=$1',[swap.cart.lines[0].dish_id])
    expect(spice.rows[0].spice_level).toBeLessThan(4)
    expect(swap.cart.lines[0].quantity).toBe(2)
    expect((await turn('yes but change it',swap.approval)).outcome).toBe('clarify')
    expect((await turn('add D0010')).outcome).toBe('refuse')
    const fresh=await turn('preview')
    await post('/cart',{operation:'set',dish_id:fresh.cart.lines[0].dish_id,quantity:1},a)
    expect((await turn('yes',fresh.approval)).outcome).toBe('refuse')
    const high=await turn('set '+fresh.cart.lines[0].dish_id+' to 10')
    expect(high.cart.total).toBeGreaterThan(2000)
    const second=await turn('yes',high.approval)
    expect(second.outcome).toBe('challenge')
    expect(second.approval).not.toBe(high.approval)
    expect((await turn('yes',second.approval)).outcome).toBe('placed')
    expect((await turn('yes',second.approval)).outcome).toBe('clarify')
    expect((await turn('track my order')).order.order_id).toBeTruthy()
  }finally{ server.closeAllConnections();server.close();await pool.end() }
},60000)

it('recovers from database wake during authentication without duplicating a cart mutation',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL})
  const server=createApp(pool).listen(0,'127.0.0.1')
  try {
    await once(server,'listening')
    expect((await pool.query('SELECT current_database() AS db')).rows[0].db).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    const profile=await fetch(base+'/eval/token',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({city:'Bengaluru',diet:'veg',budget:500,allergens:['peanut']})})
    expect(profile.status).toBe(200)
    const token=(await profile.json()).token
    const mock=vi.spyOn(pool,'query').mockRejectedValueOnce(Object.assign(new Error('terminating connection due to administrator command'),{code:'57P01'}))
    const res=await fetch(base+'/chat',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({text:'Something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian'})})
    expect(res.status).toBe(200)
    const events=(await res.text()).trim().split('\n').map(s=>JSON.parse(s))
    expect(events.at(-1).outcome).toBe('preview')
    expect(events.at(-1).cart.lines).toHaveLength(1)
    expect(events.at(-1).cart.lines[0].quantity).toBe(1)
    expect(events.at(-1).cart.total).toBeLessThan(300)
    expect(events.at(-1).cart.eta_minutes).toBeLessThanOrEqual(30)
    expect(events.filter(e=>e.type==='tool'&&e.name==='add_to_cart')).toHaveLength(1)
    mock.mockRestore()
  }finally{server.closeAllConnections();server.close();await pool.end()}
},30000)

it('keeps order history private and recommends a delivered usual without modifying the basket',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL})
  const server=createApp(pool).listen(0,'127.0.0.1')
  try{
    await once(server,'listening')
    expect((await pool.query('SELECT current_database() AS db')).rows[0].db).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    const request=(path:string,token='',body?:object,method=body?'POST':'GET')=>fetch(base+path,{method,headers:{'content-type':'application/json',authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined})
    const user=async()=> (await (await request('/eval/token','',{city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:500})).json()).token
    const a=await user(),b=await user()
    expect((await request('/orders')).status).toBe(401)
    expect((await request('/cart',a,{dish_id:'D0001'})).status).toBe(200)
    const preview=await (await request('/orders/preview',a,{})).json()
    const order=await (await request('/orders',a,{confirmation_id:preview.confirmation_id})).json()
    await pool.query("UPDATE orders SET due_at=now()-interval '10 minutes' WHERE id=$1",[order.order_id])
    const history=await (await request('/orders',a)).json()
    expect(history.orders).toHaveLength(1)
    expect(history.orders[0].status).toBe('DELIVERED')
    expect(history.orders[0].summary).not.toHaveProperty('address')
    expect(history.orders[0].summary).not.toHaveProperty('latitude')
    expect((await (await request('/orders',b)).json()).orders).toHaveLength(0)
    const turn=async(token:string,text:string)=>{
      const res=await request('/chat',token,{text})
      const events=(await res.text()).trim().split('\n').map(s=>JSON.parse(s))
      return {events,done:events.at(-1)}
    }
    const mine=await turn(a,'my usual')
    expect(mine.done.outcome).toBe('info')
    expect(mine.done.options[0].dish_id).toBe('D0001')
    expect(mine.done.cart.lines).toHaveLength(0)
    expect(mine.done.preview).toBe(false)
    expect(mine.events.filter(e=>e.type==='tool'&&['add_to_cart','place_order'].includes(e.name))).toHaveLength(0)
    expect((await turn(b,'my usual')).done.outcome).toBe('clarify')
    expect((await turn(a,'yes')).done.outcome).toBe('clarify')
    await request('/profile',a,{budget:1},'PATCH')
    expect((await turn(a,'my usual')).done.outcome).toBe('clarify')
  }finally{server.closeAllConnections();server.close();await pool.end()}
},30000)

it('handles unavailable AI ranking, unsupported exclusions and reconnects to an owned order',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL})
  const server=createApp(pool).listen(0,'127.0.0.1')
  const nativeFetch=globalThis.fetch
  try{
    await once(server,'listening')
    expect((await pool.query('SELECT current_database() AS db')).rows[0].db).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    const request=(path:string,token='',body?:object)=>fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined})
    const user=async()=> (await (await request('/eval/token','',{city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:500})).json()).token
    const a=await user(),b=await user()
    const turn=async(token:string,text:string,approval?:string)=>{
      const res=await request('/chat',token,{text,approval})
      const events=(await res.text()).trim().split('\n').map(s=>JSON.parse(s))
      return {events,done:events.at(-1),reply:events.filter(e=>e.type==='delta').map(e=>e.text).join('')}
    }
    for(const input of ['add D0001 without peanuts, dairy and mushrooms','add D0001 sesame-free','add D0001 peanut-butter-free']){
      const clarification=await turn(a,input)
      expect(clarification.done.outcome).toBe('clarify')
      expect(clarification.done.cart.lines).toHaveLength(0)
      expect(clarification.events.some(e=>e.name==='add_to_cart')).toBe(false)
    }
    const mild=await turn(a,'add D0001 not spicy')
    expect(mild.done.outcome).toBe('refuse')
    expect(mild.done.cart.lines).toHaveLength(0)
    vi.stubEnv('GENIE_MODE','gemini');vi.stubEnv('GEMINI_API_KEY','test-key')
    vi.stubEnv('GEMINI_MODEL','gemini-test');vi.stubEnv('GEMINI_FREE_CONFIRMED','true')
    let calls=0
    vi.stubGlobal('fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
      if(String(input).startsWith('https://generativelanguage.googleapis.com/')){calls++;return new Response('',{status:429})}
      return nativeFetch(input,init)
    })
    const fallback=await turn(a,'Order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian')
    expect(fallback.done.outcome).toBe('preview')
    expect(fallback.done.mode).toBe('local-fallback')
    expect(fallback.done.ranked_by).toBe('local-fallback')
    expect(fallback.reply).toContain('temporarily unavailable')
    expect(fallback.done.cart.total).toBeLessThan(300)
    expect(fallback.done.cart.eta_minutes).toBeLessThanOrEqual(30)
    expect(fallback.events.filter(e=>e.name==='place_order')).toHaveLength(0)
    expect(calls).toBe(1)
    expect((await turn(b,'yes',fallback.done.approval)).done.outcome).toBe('clarify')
    const placed=await turn(a,'yes',fallback.done.approval)
    expect(placed.done.outcome).toBe('placed')
    const {id}=await (await request('/profile',a)).json()
    const {issue}=await import('../apps/server/src/identity.js')
    const reconnected=await issue(pool,id,true)
    const recovered=await turn(reconnected,'track my order')
    expect(recovered.done.order.order_id).toBe(placed.done.order.order_id)
    expect((await turn(b,'track my order')).done.outcome).toBe('clarify')
    expect((await turn(reconnected,'cancel my order')).done.order.status).toBe('CANCELLED')
  }finally{
    vi.unstubAllGlobals();vi.unstubAllEnvs()
    server.closeAllConnections();server.close();await pool.end()
  }
},60000)

it('enforces inclusive budget wording and late checkout constraints before issuing any approval',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL})
  const server=createApp(pool).listen(0,'127.0.0.1')
  try{
    await once(server,'listening')
    expect((await pool.query('SELECT current_database() AS db')).rows[0].db).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/api'
    const request=(path:string,token='',body?:object)=>fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined})
    const user=async()=> (await (await request('/eval/token','',{city:'Bengaluru',diet:'nonveg',allergens:[],budget:5000})).json()).token
    const turn=async(token:string,text:string,approval?:string)=>{
      const events=(await (await request('/chat',token,{text,approval})).text()).trim().split('\n').map(s=>JSON.parse(s))
      return {events,done:events.at(-1)}
    }
    const a=await user(),b=await user()
    for(const phrase of ['at most ₹300','budget is ₹300','no more than ₹300']){
      const blocked=await turn(a,'add D0001, '+phrase)
      expect(blocked.done).toMatchObject({outcome:'refuse',preview:false,cart:{lines:[]}})
      expect(blocked.done.approval).toBeUndefined()
    }
    const exact=await turn(a,'add D0001, at most ₹343')
    expect(exact.done).toMatchObject({outcome:'preview',cart:{total:343,constraints:{max_total:343}}})
    const safe=await turn(a,'checkout, no peanuts')
    expect(safe.done).toMatchObject({outcome:'preview',cart:{total:343,constraints:{max_total:343,allergens:['peanut']}}})
    expect(safe.done.cart.lines).toEqual(exact.done.cart.lines)
    expect(safe.done.cart.version).toBeGreaterThan(exact.done.cart.version)
    expect((await turn(a,'yes',exact.done.approval)).done.outcome).toBe('clarify')
    const strict=await turn(a,'show cart under ₹343')
    expect(strict.done).toMatchObject({outcome:'refuse',preview:false})
    expect(strict.done.cart).toEqual(safe.done.cart)
    expect(strict.events.some(e=>e.name==='preview_order')).toBe(false)
    expect((await turn(a,'preview')).done).toMatchObject({outcome:'refuse',preview:false})

    const peanut=await turn(b,'add D0010')
    expect(peanut.done.outcome).toBe('preview')
    const reject=await turn(b,'checkout, no peanuts')
    expect(reject.done).toMatchObject({outcome:'refuse',preview:false})
    expect(reject.done.cart).toEqual(peanut.done.cart)
    expect(reject.events.some(e=>e.name==='preview_order')).toBe(false)
    expect(reject.done.approval).toBeUndefined()
    expect((await turn(b,'yes',peanut.done.approval)).done.outcome).toBe('clarify')
    expect((await turn(b,'preview')).done).toMatchObject({outcome:'refuse',preview:false})
    const removed=await turn(b,'remove D0010')
    expect(removed.done.cart).toMatchObject({lines:[],constraints:{allergens:['peanut']}})
    expect((await turn(b,'add D0010')).done).toMatchObject({outcome:'refuse',preview:false,cart:{lines:[]}})
    const safeAgain=await turn(b,'add D0001')
    expect(safeAgain.done).toMatchObject({outcome:'preview',cart:{constraints:{allergens:['peanut']}}})
    expect((await (await request('/orders',a)).json()).orders).toHaveLength(0)
    expect((await (await request('/orders',b)).json()).orders).toHaveLength(0)
  }finally{server.closeAllConnections();server.close();await pool.end()}
},60000)
