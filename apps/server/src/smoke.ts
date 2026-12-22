import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

// Synthetic protocol checks only. No model or natural-language evaluation.
const origin = new URL(process.env.TWIGGY_ORIGIN ?? 'http://127.0.0.1:3100')
if (origin.origin !== (process.env.TWIGGY_ORIGIN ?? origin.origin) ||
    (origin.protocol !== 'https:' && !['127.0.0.1','localhost'].includes(origin.hostname))) {
  throw new Error('Use an HTTPS origin or local loopback')
}
const clients:Client[]=[]
async function connect() {
  const started=performance.now()
  const response=await fetch(new URL('/api/eval/token',origin),{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({diet:'veg',allergens:['peanut'],city:'Bengaluru',budget:500})
  })
  assert.equal(response.status,200)
  const {token}=await response.json()
  const client=new Client({name:'twiggy-smoke',version:'1.0.0'})
  clients.push(client)
  const beforeAuth=performance.now()
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',origin),{
    requestInit:{headers:{authorization:'Bearer '+token}}
  }))
  console.log('Token issuance and authenticated connection (ms)',Math.round(beforeAuth-started),Math.round(performance.now()-beforeAuth))
  return client
}
async function run(client:Client,name:string,args:Record<string,unknown>={},denial?:string):Promise<Record<string,unknown>> {
  const result=await client.callTool({name,arguments:args})
  if (denial) {
    assert.ok(result.isError)
    const error=(result.content as {text:string}[])[0]
    assert.equal(JSON.parse(error.text).code,denial)
    console.log(name,denial)
    return {}
  }
  if (result.isError || !result.structuredContent) throw new Error(name+' failed')
  return result.structuredContent as Record<string,unknown>
}
try {
  const a=await connect()
  const {tools}=await a.listTools()
  assert.equal(tools.length,8)
  console.log('Tools',tools.map(t=>t.name).sort().join(', '))
  const b=await connect()
  const search=await run(a,'search_restaurants',{cuisine:'South Indian'})
  assert.ok((search.restaurants as {restaurant_id:string}[]).some(r=>r.restaurant_id==='R001'))
  const menu=await run(a,'get_menu',{restaurant_id:'R001'})
  assert.ok(!JSON.stringify(menu).includes('"description":'))
  async function checkout() {
    const cart=await run(a,'add_to_cart',{dish_id:'D0001',constraints:{max_total:400}})
    assert.equal(cart.total,343)
    await run(a,'add_to_cart',{dish_id:'D0010'},'ALLERGEN')
    assert.ok(JSON.stringify(await run(a,'view_cart'))===JSON.stringify(cart),'Cart changed after refusal')
    const preview=await run(a,'preview_order')
    assert.equal((preview.summary as {total:number}).total,343)
    // This harness explicitly approves only its own synthetic one-line ₹343 order.
    const order=await run(a,'place_order',{confirmation_id:preview.confirmation_id})
    assert.equal(order.demo,true)
    assert.equal(order.status,'PLACED')
    console.log('Cart unchanged after refusal. Simulated ₹343 order placed.')
    return {order_id:order.order_id}
  }
  const first=await checkout()
  console.log('Tracking',(await run(a,'track_order',first)).status)
  await run(b,'track_order',first,'NOT_FOUND')
  const second=await checkout()
  assert.notEqual(first.order_id,second.order_id)
  assert.equal((await run(a,'cancel_order',second)).status,'CANCELLED')
  console.log('Separate order cancelled. PASS')
} catch {
  console.error('MCP smoke failed. Inspect the failing stage locally without sharing credentials.')
  process.exitCode=1
} finally {
  await Promise.all(clients.map(client=>client.close()))
}
