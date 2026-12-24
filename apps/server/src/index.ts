import { Pool } from 'pg'
import { createApp } from './app.js'
import { simulate, tick } from '../../../packages/commerce/src/lifecycle.js'
import { cleanup } from './identity.js'
import { checkDatabase, listener, publicOrigin } from './startup.js'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL')
const onDemand = process.env.TWIGGY_ON_DEMAND === '1'
const pool = new Pool({connectionString:process.env.DATABASE_URL, idleTimeoutMillis:10000, connectionTimeoutMillis:5000})
pool.on('error', () => console.error('Idle database connection lost'))
const {host, port} = listener(process.env)
if (process.env.NODE_ENV === 'production') process.env.APP_ORIGIN = publicOrigin(process.env)
await checkDatabase(pool)
await cleanup(pool)
// Tracking, cancellation and SSE advance from durable deadlines on every read.
if (onDemand) await tick(pool)
const simulator=onDemand ? undefined : simulate(pool)
const timer = setInterval(() => {
  cleanup(pool).catch(() => console.error('Credential cleanup failed'))
}, 3600000)
timer.unref()
const server = createApp(pool).listen(port, host, () => {
  console.log('Twiggy listening on port', port)
})
for (const signal of ['SIGINT','SIGTERM']) {
  process.once(signal, () => {
    clearInterval(timer)
    clearInterval(simulator)
    server.close(() => void pool.end())
  })
}
