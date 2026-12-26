/* global window, document, console, setTimeout */
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import process from 'node:process'

const origin=process.env.TWIGGY_ORIGIN||'http://127.0.0.1:3100'
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'})
try{
  const host=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'})
  await host.addInitScript(()=>{
    // Simulated browser speech event: verifies draft/permission/fallback UI without a real microphone or cloud audio service.
    class Recognition{
      start(){setTimeout(()=>{this.onresult?.({resultIndex:0,results:[[{transcript:'Mughe Garma Garam dosa chahie vah bhi 300 ke andar'}]]});this.onend?.()},50)}
      stop(){this.onend?.()}
      abort(){this.onend?.()}
    }
    window.SpeechRecognition=Recognition
    window.speechSynthesis.speak=utterance=>{window.__spoken=utterance.text;setTimeout(()=>utterance.onend?.(),10)}
  })
  const page=await host.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  let chatCalls=0
  page.on('request',r=>{if(r.url().endsWith('/api/chat'))chatCalls++})
  await page.goto(origin)
  await page.locator('#nav-genie').click()
  await page.locator('#voice-input').click()
  await page.locator('#chat-input').waitFor()
  await page.waitForFunction(()=>document.getElementById('chat-input').value==='Mughe Garma Garam dosa chahie vah bhi 300 ke andar')
  assert.equal(chatCalls,0)
  await page.locator('#chat-input').fill('Mujhe Garma Garam dosa chahie vah bhi 300 ke andar')
  assert.equal(await page.locator('#chat-input').inputValue(),'Mujhe Garma Garam dosa chahie vah bhi 300 ke andar')
  assert.equal(chatCalls,0)
  await page.locator('#chat-input').fill('')
  await page.locator('#profile-open').click()
  await page.locator('[name=budget]').fill('1000')
  await page.locator('[name=allergens]').fill('peanut')
  await page.locator('#demo-start').click()
  await page.locator('#nav-basket').click()
  await page.getByRole('button',{name:/order together/i}).click()
  await page.locator('.group-panel select').locator('option[value="R001"]').waitFor({state:'attached'})
  await page.locator('.group-panel select').selectOption('R001')
  await page.getByLabel('Shared budget (INR)').fill('700')
  await page.getByRole('button',{name:'Create invite'}).click()
  const invite=page.getByLabel('Private invite link')
  await invite.waitFor()
  const url=await invite.inputValue()
  assert.match(url,/#group=[A-Za-z0-9_-]{43}$/)
  const guest=await browser.newContext({viewport:{width:320,height:700},reducedMotion:'reduce'})
  const friend=await guest.newPage();friend.on('pageerror',e=>errors.push(e.message))
  await friend.goto(url)
  await friend.getByLabel('gluten',{exact:true}).check()
  await friend.getByRole('button',{name:'See compatible dishes'}).click()
  const item=friend.locator('.group-menu li').filter({hasText:'Mysore Masala Dosa'}).first()
  await item.getByRole('button',{name:'Add',exact:true}).click()
  await friend.getByText('Added to the shared basket. No order has been placed.').waitFor()
  assert.equal(await page.locator('#cart-total').innerText(),'\u20b90')
  await page.reload()
  await page.getByLabel('Private invite link').waitFor()
  assert.equal(await page.getByLabel('Private invite link').inputValue(),url)
  await page.getByRole('button',{name:'Refresh group'}).click()
  await page.locator('.group-content li').first().waitFor()
  await page.getByRole('button',{name:'Import shared basket'}).click()
  await page.locator('#cart-lines').getByText('Mysore Masala Dosa').waitFor()
  assert.equal(await page.locator('#cart-total').innerText(),'\u20b9343')
  assert.equal(await page.locator('#order-status').count(),0)
  await page.locator('#review').click()
  await page.locator('#preview').waitFor()
  await page.getByRole('button',{name:'Keep editing'}).click()
  await page.locator('#preview').waitFor({state:'hidden'})
  assert.equal(await page.locator('#order-status').count(),0)
  assert.equal(await page.locator('#cart-total').innerText(),'\u20b9343')
  const beforeRead=chatCalls
  await page.locator('#nav-genie').click()
  await page.locator('#voice-output').click()
  await page.waitForFunction(()=>Boolean(window.__spoken))
  assert.equal(chatCalls,beforeRead)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  assert.equal(await friend.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false)
  assert.deepEqual(errors,[])
  console.log('PASS: draft-only speech event, independent mobile guest, shared import, fresh checkout and decline.')
  await guest.close();await host.close()
}finally{await browser.close()}
