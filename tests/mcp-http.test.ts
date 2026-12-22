import { request } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { Pool } from 'pg'
import { expect, it } from 'vitest'
import { createApp } from '../apps/server/src/app.js'

it('checks bearer, host, origin and protocol on each MCP request',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL})
  const server=createApp(pool).listen(0,'127.0.0.1')
  try {
    await once(server,'listening')
    expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe('twiggy_test')
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port
    const tokenResponse=await fetch(base+'/api/eval/token',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({city:'Delhi',budget:500,allergens:[],diet:'jain'})})
    const {token}=await tokenResponse.json()
    const auth={authorization:'Bearer '+token}
    const headers={'content-type':'application/json',accept:'application/json, text/event-stream'}
    const post=(extra:Record<string,string>,payload='{}')=>fetch(base+'/mcp',{
      method:'POST',headers:{...headers,...extra},body:payload})
    const denied=await post({})
    expect(denied.status).toBe(401)
    expect(denied.headers.get('www-authenticate')).toMatch(/^Bearer/)
    expect((await post({authorization:'Bearer invalid'})).status).toBe(401)
    expect((await post({...auth,origin:'https://untrusted.example'})).status).toBe(403)
    const spoof=request(base+'/mcp',{headers:{host:'untrusted.example',...auth}})
    spoof.end()
    expect((await once(spoof,'response'))[0].statusCode).toBe(403)
    expect((await fetch(base+'/mcp',{headers:auth})).status).toBe(405)
    expect((await post({...auth,'content-type':'text/plain'})).status).toBe(415)
    expect((await post(auth,'{')).status).toBe(400)
    expect((await post(auth,JSON.stringify({x:'x'.repeat(33000)}))).status).toBe(413)
    const list=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})
    expect((await post({...auth,accept:'text/plain'},list)).status).toBe(406)
    expect((await post({...auth,origin:base},list)).status).toBe(200)
    await fetch(base+'/api/auth/logout',{method:'POST',headers:auth})
    expect((await post(auth,list)).status).toBe(401)
  } finally {
    server.closeAllConnections()
    server.close()
    await pool.end()
  }
})
