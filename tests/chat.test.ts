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
