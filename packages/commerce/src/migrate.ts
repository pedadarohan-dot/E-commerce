import { readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Client } from 'pg'
import { connectWithRetry } from './connect.js'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL')
const db = await connectWithRetry(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 })
  try { await client.connect(); return client } catch (error) {
    await client.end().catch(() => undefined)
    throw error
  }
})
try {
  await db.query('BEGIN')
  await db.query('SELECT pg_advisory_xact_lock(804310)')
  await db.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, checksum text NOT NULL)')
  const files = (await readdir('migrations')).filter(f => /^\d+_.*\.sql$/.test(f)).sort()
  for (const name of files) {
    const sql = (await readFile('migrations/' + name, 'utf8')).replaceAll('\r\n', '\n')
    const checksum = createHash('sha256').update(sql).digest('hex')
    const existing = await db.query('SELECT checksum FROM migrations WHERE name=$1', [name])
    if (existing.rowCount) {
      if (existing.rows[0].checksum !== checksum) throw new Error('Changed migration ' + name)
      continue
    }
    await db.query(sql)
    await db.query('INSERT INTO migrations VALUES ($1,$2)', [name, checksum])
    console.log('Applied', name)
  }
  await db.query('COMMIT')
} catch (error) {
  await db.query('ROLLBACK')
  throw error
} finally {
  await db.end()
}
