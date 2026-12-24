import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import argon2 from 'argon2'
import type { Pool } from 'pg'
import { editProfile, evalProfile, login, signup } from '../../../packages/contracts/src/index.js'
import { authenticate, cookieName, issue, register, sessionSeconds } from './identity.js'
import { health } from './health.js'
import { commerce } from './commerce.js'
import { mcp } from './mcp.js'
import { chat } from './chat.js'
import { groups } from './groups.js'
import { readWithRetry, transientDatabaseError } from '../../../packages/commerce/src/connect.js'

const projection = 'user_id AS id, city, address, latitude, longitude, diet, allergens, budget_paise::float8 / 100 AS budget, revision'
const cookieOptions = {
  httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/'
}

export function createApp(pool: Pool) {
  const app = express()
  app.use(helmet())
  app.get('/health', health)
  app.use(express.static('dist/web'))
  app.use('/mcp',mcp(pool))
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'GET' && req.headers.origin &&
        req.headers.origin !== (process.env.APP_ORIGIN ?? req.protocol + '://' + req.get('host'))) {
      return res.sendStatus(403)
    }
    next()
  }, express.json({ limit: '8kb' }))
  app.use('/api/auth', rateLimit({windowMs: 60_000, limit: 30}))
  app.post('/api/eval/token', rateLimit({windowMs: 60_000, limit: 180}), async (req,res) => {
    const parsed = evalProfile.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({error: 'Invalid evaluation profile'})
    res.json({token: await register(pool, parsed.data)})
  })
  app.post('/api/auth/signup', async (req,res) => {
    const parsed = signup.safeParse(req.body)
    if (!parsed.success) return res.sendStatus(400)
    const { email, password, profile } = parsed.data
    const hash = await argon2.hash(password, {type: argon2.argon2id})
    try {
      const token = await register(pool, profile, {email, hash})
      res.cookie(cookieName, token, {...cookieOptions, maxAge:sessionSeconds * 1000}).sendStatus(201)
    } catch (error) {
      if ((error as {code?:string}).code === '23505') return res.sendStatus(409)
      throw error
    }
  })
  app.post('/api/auth/login', async (req,res) => {
    const parsed = login.safeParse(req.body)
    if (!parsed.success) return res.sendStatus(401)
    const {email,password} = parsed.data
    const {rows} = await readWithRetry(() => pool.query('SELECT id,password_hash FROM users WHERE email=$1', [email]))
    if (!rows[0] || !await argon2.verify(rows[0].password_hash, password)) return res.sendStatus(401)
    const token = await issue(pool, rows[0].id, false)
    res.cookie(cookieName, token, {...cookieOptions, maxAge:sessionSeconds * 1000}).sendStatus(200)
  })
  app.post('/api/auth/logout', async (req,res) => {
    const actor = await authenticate(pool, req)
    if (!actor) return res.sendStatus(401)
    await pool.query('DELETE FROM credentials WHERE digest=$1', [actor.key])
    res.clearCookie(cookieName,cookieOptions).sendStatus(204)
  })
  app.get('/api/profile', async (req,res) => {
    const actor = await authenticate(pool, req)
    if (!actor) return res.sendStatus(401)
    const {rows} = await readWithRetry(() => pool.query('SELECT '+projection+' FROM profiles WHERE user_id=$1',[actor.id]))
    res.json(rows[0])
  })
  app.patch('/api/profile', async (req,res) => {
    const actor = await authenticate(pool, req)
    if (!actor) return res.sendStatus(401)
    const parsed = editProfile.safeParse(req.body)
    if (!parsed.success) return res.sendStatus(400)
    const p = parsed.data
    const {rows} = await pool.query(`UPDATE profiles SET city=coalesce($2,city),
      address=coalesce($3,address), diet=coalesce($4,diet), allergens=coalesce($5,allergens),
      latitude=CASE WHEN $7 THEN $8 ELSE latitude END, longitude=CASE WHEN $7 THEN $9 ELSE longitude END,
      budget_paise=coalesce($6,budget_paise), revision=revision+1 WHERE user_id=$1 RETURNING `+projection,
      [actor.id,p.city,p.address,p.diet,p.allergens,p.budget === undefined ? null : Math.round(p.budget*100),
        Boolean(p.city || p.address || p.coordinates),p.coordinates?.latitude,p.coordinates?.longitude])
    res.json(rows[0])
  })
  app.post('/api/chat',chat(pool))
  app.use('/api',groups(pool))
  app.use('/api',commerce(pool))
  const errors: express.ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) return _next(error)
    if (transientDatabaseError(error)) return res.status(503).json({message:'Database temporarily unavailable. Check your basket before retrying.'})
    res.sendStatus([400,413,415].includes(error.status) ? error.status : 500)
  }
  app.use(errors)
  return app
}
