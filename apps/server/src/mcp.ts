import express from 'express'
import type { Pool } from 'pg'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { authenticate } from './identity.js'
import { registerTools } from './tools.js'

function trusted(req:express.Request) {
  const host=req.get('host')
  if (!host) return false
  if (req.socket.remoteAddress==='127.0.0.1' && host==='127.0.0.1:'+req.socket.localPort && !req.get('origin')) return true
  const configured=process.env.APP_ORIGIN
  if (configured) {
    if (host.toLowerCase()!==new URL(configured).host) return false
  } else if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i.test(host)) return false
  const origin=req.get('origin')
  return origin===undefined || origin===(configured ?? req.protocol+'://'+host)
}

export function mcp(pool:Pool) {
  const router=express.Router()
  router.all('/',async(req,res,next)=>{
    res.set('Cache-Control','no-store')
    if (!trusted(req)) return res.sendStatus(403)
    // The web session cookie cannot substitute for this user's bearer credential.
    const actor=req.get('authorization') ? await authenticate(pool,req) : undefined
    if (!actor) return res.set('WWW-Authenticate','Bearer realm="twiggy"').sendStatus(401)
    if (req.method!=='POST') return res.set('Allow','POST').sendStatus(405)
    if (!req.is('application/json')) return res.sendStatus(415)
    res.locals.owner=actor.id
    next()
  })
  router.post('/',express.json({limit:'32kb'}),async(req,res)=>{
    // Stateless transport. Never reuse the server's identity closure across requests.
    const server=new McpServer({name:'twiggy-genie',version:'1.0.0'})
    const transport=new StreamableHTTPServerTransport({
      sessionIdGenerator:undefined,enableJsonResponse:true
    })
    try {
      registerTools(server,pool,res.locals.owner)
      await server.connect(transport)
      await transport.handleRequest(req,res,req.body)
    } finally {
      await server.close()
    }
  })
  return router
}
