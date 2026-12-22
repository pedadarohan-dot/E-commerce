import { Pool } from 'pg'
import { createApp } from './app.js'
import { simulate } from '../../../packages/commerce/src/lifecycle.js'
import { cleanup } from './identity.js'
import { checkDatabase, listener } from './startup.js'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL')
const pool = new Pool({connectionString:process.env.DATABASE_URL})
const {host, port} = listener(process.env)
await checkDatabase(pool)
await cleanup(pool)
const simulator=simulate(pool)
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
