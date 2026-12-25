import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'
import {Pool} from 'pg'
import {it,expect} from 'vitest'
import {createApp} from '../apps/server/src/app.js'

it('runs all original organizer intents against actual seeded MCP/HTTP and blocks evaluation regressions',async()=>{
  const pool=new Pool({connectionString:process.env.DATABASE_URL})
  const server=createApp(pool).listen(0,'127.0.0.1')
  const dir=await mkdtemp(join(tmpdir(),'twiggy-organizer-eval-'))
  const mode=process.env.GENIE_MODE
  try{
    expect((await pool.query('SELECT current_database() AS db')).rows[0].db).toBe('twiggy_test')
    if(!server.listening)await once(server,'listening')
    process.env.GENIE_MODE='local'
    const out=join(dir,'report.json')
    const {stdout}=await promisify(execFile)(process.execPath,['evals/run.mjs'],{
      env:{...process.env,TWIGGY_ORIGIN:'http://127.0.0.1:'+(server.address() as AddressInfo).port,TWIGGY_EVAL_MODE:'local',TWIGGY_EVAL_OUT:out},
      timeout:100000,maxBuffer:1024*1024
    })
    const report=JSON.parse(await readFile(out,'utf8'))
    // Keep the original 40-case denominator, rather than optimising away
    // the six catalogue/expectation mismatches in the published baseline.
    expect(report.cases).toBe(40)
    expect(report.violations).toBe(0)
    expect(report.passed).toBeGreaterThanOrEqual(34)
    expect(report.model_cost_usd).toBe(0)
    console.log('ORGANIZER_EVAL_REGRESSION',stdout.trim())
  }finally{
    if(mode===undefined)delete process.env.GENIE_MODE
    else process.env.GENIE_MODE=mode
    server.closeAllConnections();server.close();await pool.end();await rm(dir,{recursive:true,force:true})
  }
},120000)
