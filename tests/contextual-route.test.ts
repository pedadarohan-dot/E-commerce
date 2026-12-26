import express from 'express'
import type {Pool} from 'pg'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'
import {expect,it,vi} from 'vitest'
import {chat} from '../apps/server/src/chat.js'

// Route-level regression: real request handler and parser, isolated mock MCP
// transport. This does not replace the PostgreSQL/MCP integration suite.
const fixture=vi.hoisted(()=>{
  const dish={dish_id:'D0001',name:'Mysore Masala Dosa',price:115,eta_minutes:18,eligible:true}
  const cart={city:'Hyderabad',budget:500,version:0,restaurant_id:null as string|null,restaurant:null as string|null,
    constraints:{} as Record<string,unknown>,lines:[] as object[],total:0,eta_minutes:18}
  return {dish,cart,calls:[] as {name:string,args:Record<string,unknown>}[]}
})
vi.mock('../apps/server/src/identity.js',()=>({authenticate:async()=>({id:'route-test',key:Buffer.from('route-test')})}))
vi.mock('../apps/server/src/bridge.js',()=>({ToolError:class extends Error{},withTools:async(_p:unknown,_r:unknown,_id:unknown,_emit:unknown,work:(call:(name:string,args?:Record<string,unknown>)=>unknown)=>Promise<void>)=>work(async(name,args={})=>{
  fixture.calls.push({name,args})
  if(name==='view_cart')return fixture.cart
  if(name==='search_restaurants')return {restaurants:[{restaurant_id:'R001',name:'Test South Indian',dishes:[fixture.dish]}]}
  if(name==='add_to_cart'){
    fixture.cart.lines=[{dish_id:fixture.dish.dish_id,name:fixture.dish.name,quantity:1,price:115,line_total:115}]
    fixture.cart.total=115;fixture.cart.version++;fixture.cart.restaurant_id='R001';fixture.cart.restaurant='Test South Indian';fixture.cart.constraints=args.constraints as Record<string,unknown>
    return fixture.cart
  }
  if(name==='preview_order')return {summary:fixture.cart,confirmation_id:'test-confirmation'}
  throw Error('Unexpected tool: '+name)
})}))

it('routes weather refinement and a voice transcript through the real chat handler without a placement',async()=>{
  vi.stubEnv('GENIE_MODE','local')
  const app=express();app.use(express.json());app.post('/chat',chat({} as Pool))
  const server=app.listen(0,'127.0.0.1')
  const nativeFetch=globalThis.fetch
  vi.stubGlobal('fetch',async(input:RequestInfo|URL,init?:RequestInit)=>String(input).startsWith('https://api.open-meteo.com/')?
    new Response(JSON.stringify({current:{temperature_2m:18,weather_code:0}})):nativeFetch(input,init))
  try{
    await once(server,'listening')
    const url='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/chat'
    const turn=async(text:string)=>{
      fixture.calls.length=0
      const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text})})
      const events=(await res.text()).trim().split('\n').map(s=>JSON.parse(s))
      return {done:events.at(-1),reply:events.filter(e=>e.type==='delta').map(e=>e.text).join('')}
    }
    const initial=await turn('Can you recommend a meal based on the weather? under 300')
    expect(initial.done).toMatchObject({outcome:'preview',cart:{constraints:{under:300}}})
    expect(initial.reply).toContain('Weather: Open-Meteo.')
    expect((await turn('Indian')).done.outcome).toBe('clarify')
    const refined=await turn('South Indian')
    expect(refined.done).toMatchObject({outcome:'info',preview:false,options:[{dish_id:'D0001'}]})
    expect(refined.reply).toContain('Weather: Open-Meteo.')
    expect(refined.done.cart.lines).toEqual(initial.done.cart.lines)
    expect(refined.done.options[0].request_text).toContain('under ₹300')
    expect(fixture.calls.map(c=>c.name)).toEqual(['view_cart','search_restaurants'])
    fixture.cart.lines=[];fixture.cart.total=0;fixture.cart.restaurant_id=null;fixture.cart.restaurant=null;fixture.cart.constraints={}
    const spoken=await turn('Mughe Garma Garam dosa chahie vah bhi 300 ke andar')
    expect(spoken.done).toMatchObject({outcome:'preview',cart:{constraints:{under:300},lines:[{dish_id:'D0001'}]}})
    expect(spoken.reply).toContain('Serving temperature cannot be verified')
    expect(fixture.calls.some(c=>c.name==='place_order')).toBe(false)
  }finally{server.closeAllConnections();server.close();vi.unstubAllEnvs();vi.unstubAllGlobals()}
},10000)
