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

it('only derives the hosted origin from a Railway-issued hostname', async()=>{
  const {publicOrigin}=await import('../apps/server/src/startup.js')
  const env={NODE_ENV:'production',PORT:'8282',RAILWAY_PUBLIC_DOMAIN:'twiggy-test.up.railway.app'}
  expect(listener(env)).toEqual({host:'0.0.0.0',port:8282})
  expect(publicOrigin(env)).toBe('https://twiggy-test.up.railway.app')
  expect(publicOrigin({...env,APP_ORIGIN:'https://demo.example'})).toBe('https://demo.example')
  for(const domain of ['example.org','bad.up.railway.app/','bad.up.railway.app@evil.test','']){
    expect(()=>listener({...env,RAILWAY_PUBLIC_DOMAIN:domain})).toThrow()
  }
})
