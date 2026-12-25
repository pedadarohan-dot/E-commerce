import { Router } from 'express'
import type { Pool } from 'pg'
import { z, ZodError } from 'zod'
import { recentOrders, track } from '../../../packages/commerce/src/lifecycle.js'
import { authenticate } from './identity.js'
import { place, placement, preview, previewInput } from '../../../packages/commerce/src/checkout.js'
import { change, mutate, viewCart } from '../../../packages/commerce/src/cart.js'
import { browse, filters, Rejection } from '../../../packages/commerce/src/catalog.js'

export function commerce(pool:Pool) {
  const api = Router()
  api.use(async(req,res,next)=>{
    const user = await authenticate(pool,req)
    if (!user) throw new Rejection('AUTH','Sign in again.',401)
    res.locals.owner = user.id
    next()
  })
  api.get('/orders',async(_req,res)=>{
    res.json({orders:await recentOrders(pool,res.locals.owner)})
  })
  api.get('/orders/:id',async(req,res)=>{
    res.json(await track(pool,res.locals.owner,z.uuid().parse(req.params.id)))
  })
  api.post('/orders/:id/cancel',async(req,res)=>{
    z.strictObject({}).parse(req.body ?? {})
    const result=await track(pool,res.locals.owner,z.uuid().parse(req.params.id),true)
    if(result.status!=='CANCELLED') return res.status(409).json({code:'TOO_LATE',message:'Cancellation closes at preparation.',status:result.status})
    res.json(result)
  })
  api.get('/orders/:id/events',async(req,res)=>{
    const order=z.uuid().parse(req.params.id)
    let cursor=BigInt(z.string().regex(/^\d{1,19}$/).parse(req.get('last-event-id') ?? req.query.after ?? '0'))
    const owner=res.locals.owner
    let result=await track(pool,owner,order)
    res.set({'Content-Type':'text/event-stream','X-Accel-Buffering':'no'})
    res.flushHeaders()
    try {
      while(!res.destroyed){
        for(const event of result.events){
          if(BigInt(event.sequence)<=cursor) continue
          res.write('id: '+event.sequence+'\nevent: status\ndata: '+JSON.stringify(event)+'\n\n')
          cursor=BigInt(event.sequence)
        }
        if(['DELIVERED','CANCELLED'].includes(result.status)) break
        res.write(': keepalive\n\n')
        await new Promise(resolve=>setTimeout(resolve,2000))
        if(res.destroyed || (await authenticate(pool,req))?.id!==owner) break
        result=await track(pool,owner,order)
      }
    } finally { res.end() }
  })
  api.post('/orders/preview',async(req,res)=>{
    res.json(await preview(pool,res.locals.owner,previewInput.parse(req.body ?? {})))
  })
  api.post('/orders',async(req,res)=>{
    res.json(await place(pool,res.locals.owner,placement.parse(req.body)))
  })
  api.get('/cart',async(_req,res)=>{
    res.json(await viewCart(pool,res.locals.owner))
  })
  api.post('/cart',async(req,res)=>{
    res.json(await mutate(pool,res.locals.owner,change.parse(req.body)))
  })
  api.get('/restaurants',async(req,res)=>{
    res.json(await browse(pool,res.locals.owner,filters.parse(req.query)))
  })
  api.get('/restaurants/:id/menu',async(req,res)=>{
    res.json(await browse(pool,res.locals.owner,filters.parse(req.query),req.params.id))
  })
  api.use((err:unknown,_req:import('express').Request,res:import('express').Response,next:import('express').NextFunction)=>{
    if (err instanceof Rejection) return res.status(err.status).json({code:err.code,message:err.message})
    if (err instanceof ZodError) return res.status(400).json({code:'INVALID_INPUT',message:'Check fields and values.'})
    next(err)
  })
  return api
}
