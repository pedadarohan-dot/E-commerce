import { connectWithRetry, readWithRetry } from '../../../packages/commerce/src/connect.js'
import { createHash, randomBytes } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import type { Request } from 'express'
import { parseCookie } from 'cookie'
import type { Profile } from '../../../packages/contracts/src/index.js'

export const sessionSeconds = 7 * 86400
export const demoSeconds = 86400
export const cookieName = 'twiggy_session'
const digest = (value: string) => createHash('sha256').update(value).digest()

export async function issue(db: Pool | PoolClient, id: string, demo: boolean) {
  const token = randomBytes(32).toString('base64url')
  await db.query(`INSERT INTO credentials (digest,user_id,kind,expires_at)
    VALUES ($1,$2,$3,now()+$4*interval '1 second')`,
    [digest(token), id, demo ? 'bearer' : 'session', demo ? demoSeconds : sessionSeconds])
  return token
}

export async function register(pool: Pool, data: Profile, account?: {email:string, hash:string}) {
  const db = await connectWithRetry(() => pool.connect())
  try {
    await db.query('BEGIN')
    const result = await db.query<{id:string}>(`INSERT INTO users (email,password_hash,demo_expires_at)
      VALUES ($1,$2,now()+$3*interval '1 second') RETURNING id`,
      [account?.email, account?.hash, account ? null : demoSeconds])
    const id = result.rows[0]!.id
    await db.query(`INSERT INTO profiles(user_id,city,diet,allergens,budget_paise,address)
      VALUES ($1,$2,$3,$4,$5,$6)`, [id, data.city, data.diet, data.allergens,
      Math.round(data.budget * 100), data.address ?? ''])
    const token = await issue(db, id, !account)
    await db.query('COMMIT')
    return token
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

// An invalid Authorization header must never fall back to a browser session.
export async function authenticate(pool: Pool, req: Request) {
  const header = req.get('authorization')
  const raw = header !== undefined
    ? /^Bearer ([\w-]{43})$/i.exec(header)?.[1]
    : parseCookie(req.headers.cookie ?? '')[cookieName]
  if (!raw || !/^[\w-]{43}$/.test(raw)) return
  const key = digest(raw)
  const { rows } = await readWithRetry(() => pool.query<{user_id:string}>(`SELECT user_id FROM credentials
    WHERE digest=$1 AND kind=$2 AND expires_at>now()`, [key, header ? 'bearer' : 'session']))
  if (rows[0]) return { id: rows[0].user_id, key }
}

export async function cleanup(pool: Pool) {
  await pool.query('DELETE FROM group_orders WHERE expires_at <= now()')
  await pool.query('DELETE FROM credentials WHERE expires_at <= now()')
  await pool.query('DELETE FROM users WHERE demo_expires_at <= now()')
}
