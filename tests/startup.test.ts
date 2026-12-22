import { expect, it } from 'vitest'
import { Pool } from 'pg'
import { checkDatabase, listener } from '../apps/server/src/startup.js'

it('keeps local binding private and honors the provider port on hosted HTTPS',()=>{
  expect(listener({})).toEqual({host:'127.0.0.1', port:3100})
  const env = {NODE_ENV:'production', PORT:'8081', APP_ORIGIN:'https://demo.example'}
  expect(listener(env)).toEqual({host:'0.0.0.0',port:8081})
  expect(()=>listener({...env,PORT:'-1'})).toThrow()
  expect(()=>listener({...env,APP_ORIGIN:'http://demo.example'})).toThrow()
})

it('requires populated storage before listening',async()=>{
  const pool = new Pool({connectionString:process.env.DATABASE_URL,max:1})
  try {
    expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe('twiggy_test')
    await checkDatabase(pool)
    await pool.query('CREATE TEMP TABLE dishes (restaurant_id text)')
    await expect(checkDatabase(pool)).rejects.toThrow('Database not ready')
  } finally { await pool.end() }
})
