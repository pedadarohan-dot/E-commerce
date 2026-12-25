/* global window, document, innerWidth, innerHeight, console */
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import process from 'node:process'
const origin=process.env.TWIGGY_ORIGIN||'http://127.0.0.1:3100'
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 for(const [width,height] of [[1440,900],[390,844],[320,700]]){
  const p=await browser.newPage({viewport:{width,height}})
  const errors=[];p.on('pageerror',e=>errors.push(e.message))
  await p.goto(origin+'/#genie')
  await p.locator('#chat-input').waitFor()
  await p.waitForFunction(()=>document.querySelector('.glass-nav-track[data-glass-ready]')&&document.querySelector('#chat-form[data-glass-ready]'))
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  assert.ok(await p.evaluate(()=>document.querySelector('#send').getBoundingClientRect().bottom<=innerHeight))
  if(width<=670){
    assert.ok(await p.evaluate(()=>document.querySelector('.store-nav').getBoundingClientRect().top>innerHeight-100),'dock is at bottom')
    assert.ok(await p.locator('#bag .control-content strong').isVisible(),'mobile basket amount remains visible')
  }
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/genie-glass-'+width+'.png'})
  await p.evaluate(()=>{window.__lensMoved=false;new window.MutationObserver(()=>{if(document.querySelector('[data-glass-moving]'))window.__lensMoved=true}).observe(document.querySelector('.glass-nav-track'),{attributes:true,subtree:true})})
  await p.locator('#nav-browse').click()
  await p.waitForFunction(()=>window.__lensMoved)
  await p.locator('#nav-genie').click()
  await p.locator('#chat-input').fill('first')
  await p.locator('#chat-input').press('Shift+Enter')
  await p.keyboard.insertText('second')
  assert.equal(await p.locator('#chat-input').inputValue(),'first\nsecond')
  await p.locator('#chat-input').clear()
  if(width===1440){
    await p.locator('#profile-open').click()
    await p.locator('#demo-start').click()
    await p.locator('#profile-dialog').waitFor({state:'hidden'})
    await p.locator('#chat-input').fill('Something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian')
    await p.locator('#send').click()
    await p.locator('#preview').waitFor()
    assert.equal(await p.locator('#trace').evaluate(e=>e.open),false)
    await p.getByRole('button',{name:'Keep editing'}).click()
    await p.getByText(/Nothing was ordered/).waitFor()
    assert.equal(await p.locator('#trace').evaluate(e=>e.open),false)
    if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/genie-glass-conversation.png'})
    await p.locator('#trace summary').click();await p.locator('#trace code').first().waitFor()
    await p.waitForTimeout(250)
    if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/genie-glass-trace.png'})
    assert.equal(await p.locator('#order-status').count(),0)
  }
  assert.deepEqual(errors,[])
  console.log('PASS WebGL glass, sliding lens and multiline composer',width)
  await p.close()
 }
}finally{await browser.close()}
