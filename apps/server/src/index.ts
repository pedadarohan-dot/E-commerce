import { Pool } from 'pg'
import { createApp } from './app.js'
import { simulate } from '../../../packages/commerce/src/lifecycle.js'
import { cleanup } from './identity.js'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL')
const pool = new Pool({connectionString:process.env.DATABASE_URL})
await cleanup(pool)
const simulator=simulate(pool)
const timer = setInterval(() => {
  cleanup(pool).catch(() => console.error('Credential cleanup failed'))
}, 3600000)
timer.unref()
const port = Number(process.env.PORT ?? 3100)
const server = createApp(pool).listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log('Twiggy listening on port', port)
})
for (const signal of ['SIGINT','SIGTERM']) {
  process.once(signal, () => {
    clearInterval(timer)
    clearInterval(simulator)
    server.close(() => void pool.end())
  })
}
