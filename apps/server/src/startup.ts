import type { Pool } from 'pg'

// The public hostname comes from Railway, never from a client Host header.
export function publicOrigin(env: NodeJS.ProcessEnv) {
  if (env.APP_ORIGIN) return env.APP_ORIGIN
  const domain=env.RAILWAY_PUBLIC_DOMAIN
  if (domain && /^[a-z0-9-]+\.up\.railway\.app$/.test(domain)) return 'https://'+domain
  return undefined
}

export function listener(env: NodeJS.ProcessEnv) {
  const production = env.NODE_ENV === 'production'
  const port = Number(env.PORT ?? 3100)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
  if (production) {
    const configured = publicOrigin(env)
    const origin = new URL(configured ?? '')
    if (origin.protocol !== 'https:' || origin.origin !== configured) {
      throw new Error('APP_ORIGIN must be a canonical HTTPS origin')
    }
  }
  return {port, host: production ? '0.0.0.0' : env.HOST ?? '127.0.0.1'}
}

// Refuse to advertise a healthy server backed by a new or incomplete database.
export async function checkDatabase(pool:Pool) {
  const {rows} = await pool.query(`SELECT
    (SELECT count(*) FROM migrations WHERE name IN
      ('001_identity.sql','002_catalog.sql','003_location.sql','004_carts.sql','005_checkout.sql','006_groups.sql')) = 6
    AND (SELECT count(*) FROM restaurants) = 120
    AND (SELECT count(*) FROM dishes) = 3000
    AND (SELECT count(DISTINCT city) FROM restaurants) = 6
    AND NOT EXISTS (SELECT restaurant_id FROM dishes GROUP BY restaurant_id HAVING count(*) <> 25)
    AS ready`)
  if (!rows[0]?.ready) throw new Error('Database not ready. Run migrations and seed before startup.')
}
