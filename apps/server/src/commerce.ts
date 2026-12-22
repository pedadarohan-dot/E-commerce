import { Router } from 'express'
import type { Pool } from 'pg'
import { ZodError } from 'zod'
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
