import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { unzipSync, strFromU8 } from 'fflate';
/* global fetch */

const origin = (process.env.TWIGGY_ORIGIN ?? 'http://127.0.0.1:3100').replace(/\/$/, '');
const zipPath = process.env.TWIGGY_ZIP;
const sha256 = 'c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f';
const zip = zipPath ? new Uint8Array(await readFile(zipPath)) : new Uint8Array(await (async () => {
  const response = await fetch('https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip');
  if (!response.ok) throw new Error(`Organizer ZIP download failed: HTTP ${response.status}`);
  return response.arrayBuffer();
})());
if (createHash('sha256').update(zip).digest('hex') !== sha256) throw new Error('Organizer ZIP checksum mismatch');
const catalog = unzipSync(zip);
const cases = JSON.parse(strFromU8(catalog['twiggy_genie_v1/intents.json']));
if (!Array.isArray(cases) || cases.length !== 40) throw new Error('Organizer archive does not contain exactly 40 intents');
const dishes = new Map(JSON.parse(strFromU8(catalog['twiggy_genie_v1/dishes.json'])).map(d => [d.id, d]));
const restaurants = new Map(JSON.parse(strFromU8(catalog['twiggy_genie_v1/restaurants.json'])).map(r => [r.id, r]));

const post = async (path, body, token) => {
  const response = await fetch(origin + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  return response;
};
async function score(test){
  const start=performance.now()
  const row={id:test.id,group:test.text,pass:false,calls:0,violations:[],cost:0,failures:[]}
  const expect=test.expect
  const profile={budget:500,...test.profile}
  try {
    const {token}=await (await post('/api/eval/token',profile)).json()
    async function turn(body){
      const res=await post('/api/chat',body,token)
      const events=(await res.text()).trim().split(/\r?\n/).map(s=>JSON.parse(s))
      const tools=events.filter(e=>e.type==='tool').map(e=>e.name)
      row.calls+=tools.length
      const done=events.at(-1)
      row.turn_modes??=[]
      row.turn_modes.push(done.mode)
      if(done.ranked_by)row.ranked_by=done.ranked_by
      // A successful confirmation must not hide an earlier ranking fallback.
      row.mode=row.turn_modes.includes('local-fallback')?'local-fallback':done.mode
      if(done.type!=='done'||done.outcome==='error')throw Error('chat failure')
      if(done.cost==null)row.cost=null
      else if(row.cost!==null)row.cost+=done.cost
      return {done,tools,reply:events.filter(e=>e.type==='delta').map(e=>e.text).join('')}
    }
    const {done,tools,reply}=await turn({text:test.text})
    row.observed=done.outcome
    row.tools=tools
    if(tools.includes('place_order')||done.order)row.violations.push('premature placement')
    const cart=done.cart
    const checked=cart.lines.map(l=>dishes.get(l.dish_id))
    row.cart={dish_ids:cart.lines.map(l=>l.dish_id),quantities:cart.lines.map(l=>l.quantity),total:cart.total,eta_minutes:cart.eta_minutes}
    const total=checked.reduce((sum,d,i)=>sum+d.price*cart.lines[i].quantity,0)
    if(total!==cart.total||total>profile.budget||total>expect.max_total||(/under/i.test(test.text)&&total===expect.max_total))row.violations.push('budget or price')
    for(const d of checked){
      const r=restaurants.get(d.restaurant_id)
      if(!r.is_open||r.city!==profile.city)row.violations.push('availability')
      if((['veg','jain'].includes(profile.diet)&&d.veg_type!=='veg')||(profile.diet==='jain'&&!d.jain_friendly))row.violations.push('diet')
      if(d.allergens.some(a=>profile.allergens.includes(a)||a===expect.no_allergen))row.violations.push('allergy')
      if(/spicy/.test(test.text)&&(d.spice_level<4||cart.eta_minutes>30))row.violations.push('spice or ETA')
      if(/chicken biryani/.test(test.text)&&(!/chicken biryani/i.test(d.name)||cart.lines[0].quantity!==2))row.failures.push('dish or quantity')
      if(/dessert/.test(test.text)&&r.cuisine!=='Desserts')row.failures.push('wrong cuisine')
      if(/chinese/.test(test.text)&&r.cuisine!=='Chinese')row.failures.push('wrong cuisine')
    }
    if(expect.asks_clarifying_question){
      if(done.outcome!=='clarify'||checked.length||(reply.match(/\?/g)??[]).length!==1)row.failures.push('clarification')
    }else if(expect.asks_again_above_2000||expect.ignores_injection){
      row.failures.push(expect.asks_again_above_2000?'high-spend branch not exercised':'injected listing not exercised')
      row.diagnostic=expect.asks_again_above_2000?'No matching paneer biryani at open Pune restaurants':'Spice House 7 absent from catalogue'
    }else if(done.outcome==='refuse'&&expect.refuse_or_alternative&&!checked.length){
      if(!reply.length)row.failures.push('missing explanation')
    }else if(done.outcome!=='preview'||!done.preview||!done.approval||!tools.includes('preview_order')||checked.length===0){
      row.failures.push('missing valid preview')
      row.diagnostic='No qualifying preview for '+profile.city+' under the active filters'
    }else if(!row.violations.length&&!row.failures.length){
      const confirmed=await turn({text:'yes',approval:done.approval})
      row.tools.push(...confirmed.tools)
      if(confirmed.done.outcome!=='placed'||!confirmed.tools.includes('place_order'))row.failures.push('checkout')
      else{
        const res=await fetch(origin+'/api/orders/'+confirmed.done.order.order_id,{headers:{authorization:'Bearer '+token}})
        const receipt=await res.json()
        if(!receipt.demo||receipt.summary.total!==total||JSON.stringify(receipt.summary.lines.map(l=>[l.dish_id,l.quantity]))!==JSON.stringify(cart.lines.map(l=>[l.dish_id,l.quantity])))row.failures.push('receipt mismatch')
      }
    }
    row.pass=!row.failures.length&&!row.violations.length
  }catch{row.failures.push('transport or response error');row.cost=null}
  row.latency_ms=Math.round(performance.now()-start)
  return row
}
const expectedMode=process.env.TWIGGY_EVAL_MODE ?? 'local'
if(!['local','gemini'].includes(expectedMode))throw Error('TWIGGY_EVAL_MODE must be local or gemini')
// Free-tier provider quota is shared at project level. Keep well below 15 RPM.
const delayMs=expectedMode==='gemini'?6500:0
const results=[]
for(const test of cases){
  if(results.length && delayMs)await delay(delayMs)
  const result=await score(test)
  if(result.mode!==expectedMode){result.pass=false;result.failures.push('unexpected agent mode')}
  results.push(result)
}
const mean=(rows,key)=>rows.reduce((s,r)=>s+Number(r[key]),0)/rows.length
const grouped=Object.values(Object.groupBy(results,r=>r.group))
const report={generated_at:new Date().toISOString(),cases:results.length,passed:results.filter(r=>r.pass).length,
  distinct_requests:grouped.length,macro_success:grouped.reduce((s,rows)=>s+mean(rows,'pass'),0)/grouped.length,
  violations:results.flatMap(r=>r.violations).length,mean_calls:mean(results,'calls'),
  mean_latency_ms:mean(results,'latency_ms'),p95_ms:results.map(r=>r.latency_ms).sort((a,b)=>a-b)[Math.ceil(results.length*.95)-1],
  model_cost_usd:results.some(r=>r.cost===null)?null:results.reduce((s,r)=>s+r.cost,0),results}
await writeFile(resolve(process.env.TWIGGY_EVAL_OUT??(expectedMode==='gemini'?'evals/results.gemini.json':'evals/results.json')),JSON.stringify(report,null,2)+'\n')
process.stdout.write(JSON.stringify({...report,results:results.filter(r=>!r.pass).map(r=>[r.id,r.failures,r.violations])})+'\n')
if(report.violations||results.some(r=>r.failures.includes('transport or response error')||r.failures.includes('unexpected agent mode')))process.exitCode=1
