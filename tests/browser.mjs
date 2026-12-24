/* global console, document, window */
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import process from 'node:process'
import { randomUUID } from 'node:crypto'
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome'})
try{
  for(const width of [1366,390]){
    const context=await browser.newContext({viewport:{width,height:width===390?844:900}})
    const page=await context.newPage()
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    page.setDefaultTimeout(8000)
    await page.goto(process.env.TWIGGY_ORIGIN || 'http://127.0.0.1:3100')
    const demo=page.locator('#demo-start')
    await demo.waitFor()
    await page.keyboard.press('Tab')
    assert.ok(await page.locator('dialog :focus').count())
    if(width===390){
      await page.fill('[name=address]','Demo street')
      const email=randomUUID()+'@example.test',password=randomUUID()
      await page.fill('[name=email]',email)
      await page.fill('[name=password]',password)
      await page.locator('#account-submit').press('Enter')
      await page.locator('dialog').waitFor({state:'hidden'})
      await page.locator('#signout').click()
      await page.locator('#account-login').click()
      await page.fill('[name=email]',email)
      await page.fill('[name=password]',password)
      await page.locator('#account-submit').press('Enter')
    }else await demo.press('Enter')
    await page.locator('dialog').waitFor({state:'hidden'})
    const input=page.locator('#chat-input')
    await input.fill('Something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian')
    await input.press('Enter')
    const yes=page.locator('#preview button')
    try{await yes.waitFor()}catch(e){console.log(await page.locator('#messages').innerText(),errors);throw e}
    assert.match(await page.locator('#trace').innerText(),/preview_order/)
    assert.ok(await page.locator('#cart-lines').innerText())
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+width+'.png',fullPage:true})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
    await yes.press('Enter')
    await page.locator('#order-status').filter({hasText:/order placed/i}).waitFor()
    assert.equal(errors.length,0)
    console.log('PASS',width,await page.locator('#order-status').innerText())
    if(width===390){
      await page.locator('#order-status').filter({hasText:/accepted/i}).waitFor({timeout:30000})
      assert.match(await page.locator('#messages').innerText(),/order accepted/i)
      console.log('PASS live status in chat')
    }
    await context.close()
  }
}finally{await browser.close()}
