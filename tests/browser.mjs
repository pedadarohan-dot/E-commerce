/* global HTMLCanvasElement, console, document, window */
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import process from 'node:process'

const browser = await chromium.launch({ args: process.env.NO_WEBGL ? ['--disable-webgl'] : [], channel: process.env.CHROME_CHANNEL || 'chrome' })
const origin = process.env.TWIGGY_ORIGIN || 'http://127.0.0.1:3100'
const viewports = [
  { name: 'phone-320', width: 320, height: 700, reducedMotion: 'reduce', enlargedText: true, webglOff: true },
  { name: 'phone-390', width: 390, height: 844, reducedMotion: 'reduce' },
  { name: 'small-tablet-600', width: 600, height: 900 },
  { name: 'compact-774', width: 774, height: 686 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'tablet-landscape-1024', width: 1024, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-short-1521', width: 1521, height: 667 },
  { name: 'phone-landscape', width: 844, height: 390, reducedMotion: 'reduce' },
]

try {
  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      reducedMotion: viewport.reducedMotion || 'no-preference',
    })
    if (viewport.webglOff || viewport.enlargedText) {
      await context.addInitScript(({ enlargedText, webglOff }) => {
        if (enlargedText) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '125%' })
        if (webglOff) {
          const getContext = HTMLCanvasElement.prototype.getContext
          HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null
            return getContext.call(this, type, ...args)
          }
        }
      }, { enlargedText: Boolean(viewport.enlargedText), webglOff: Boolean(viewport.webglOff) })
    }

    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(20000)
    await page.goto(origin)
    await page.getByRole('heading',{name:'Find your next favorite.'}).waitFor()
    await page.locator('#nav-genie').click()
    await page.locator('#chat-input').waitFor()
    assert.equal(await page.locator('#menu').count(),0,'Genie and shopping are separate views')

    const input = page.locator('#chat-input')
    if (viewport.width === 774) {
      const focusStyle = () => page.locator('#chat-form').evaluate(el => window.getComputedStyle(el).outlineStyle)
      await input.click()
      assert.equal(await focusStyle(), 'none')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Shift+Tab')
      assert.equal(await focusStyle(), 'solid')
    }
    await page.locator('#quick button').first().press('Enter')
    assert.match(await input.inputValue(), /spicy/i)
    await input.clear()
    await page.locator('#profile-open').focus()
    await page.keyboard.press('Enter')
    const profileDialog = page.locator('#profile-dialog')
    await profileDialog.waitFor({ state: 'visible' })
    await page.keyboard.press('Tab')
    assert.ok(await profileDialog.locator(':focus').count(), `${viewport.name}: keyboard focus remains in profile dialog`)
    if (viewport.width === 774 || viewport.width === 320) {
      const city = profileDialog.locator('[name=city]')
      await city.click()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      assert.equal(await city.inputValue(), 'Mumbai')
      await profileDialog.locator('[name=diet]').click()
      await page.keyboard.press('Escape')
      assert.ok(await profileDialog.isVisible())
      await city.selectOption('Bengaluru')
    }
    if (viewport.width === 390) {
      const email = randomUUID()+'@example.test', password = randomUUID()
      await page.fill('[name=address]', 'Demo street')
      await page.fill('[name=email]', email)
      await page.fill('[name=password]', password)
      await page.locator('#account-submit').press('Enter')
      await page.locator('#signout').click()
      await page.locator('#signout').waitFor({state:'hidden'})
      await page.locator('#profile-open').click()
      await page.locator('#account-login').click()
      await page.fill('[name=email]', email)
      await page.fill('[name=password]', password)
      await page.locator('#account-submit').press('Enter')
    } else {
      if(viewport.width === 768) await page.fill('[name=budget]', '5000')
      if(viewport.width === 1440) await page.fill('[name=budget]', '1000')
      await profileDialog.locator('#demo-start').press('Enter')
    }
    await profileDialog.waitFor({ state: 'hidden' })

    await page.locator('#nav-browse').click()
    await page.locator('#filters').waitFor({ state: 'visible' })
    const cuisine = page.locator('#cuisine')
    assert.equal(await cuisine.evaluate(element => element.tagName), 'SELECT', `${viewport.name}: cuisine remains a native select`)
    await cuisine.selectOption({ label: 'South Indian' })
    await page.locator('#menu .dish').first().waitFor()
    assert.equal(await page.locator('#chat-input').count(),0,'Browse has no chat composer')
    assert.ok(await page.locator('.product-card').count()>3,'Full shopping catalogue, not three suggestions')
    const names=await page.locator('.product-card').evaluateAll(cards=>cards.map(c=>c.dataset.dishKey))
    assert.equal(new Set(names).size,names.length,'No duplicate dish-name cards')
    const offerTrigger=page.locator('.offer-trigger').first()
    if(await offerTrigger.count()){
      const card=page.locator('.product-card').filter({has:offerTrigger}).first()
      await offerTrigger.click()
      const sheet=page.locator('.offer-sheet')
      await sheet.waitFor({state:'visible'})
      const options=await sheet.locator('.offer-row').evaluateAll(opts=>opts.map(o=>({id:o.dataset.offerId,label:o.textContent})))
      assert.ok(options.length>1,'Alternate restaurant offers remain available')
      assert.equal(new Set(options.map(o=>o.id)).size,options.length,'Each alternate has a unique menu ID')
      await sheet.locator('.offer-row').nth(1).click()
      await sheet.waitFor({state:'hidden'})
      assert.equal(await card.getAttribute('data-selected-offer'),options[1].id)
    }
    assert.ok(await page.locator('.restaurant-card').count()>0,'Restaurant navigation available')
    await page.locator('.restaurant-card').first().click()
    await page.locator('.restaurant-selected').waitFor()
    await page.getByRole('button',{name:'All restaurants'}).click()
    await page.locator('#menu .dish').first().waitFor()
    if(process.env.SHOTS){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:process.env.SHOTS+'/'+viewport.name+'-browse.png'})}
    await page.locator('#nav-genie').click()
    await page.locator('#chat-input').waitFor()

    const layout = await page.evaluate(() => {
      const composer = document.querySelector('#chat-input')
      const send = document.querySelector('#send')
      const basket = document.querySelector('#basket')
      const rect = element => {
        const box = element.getBoundingClientRect()
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }
      }
      return {
        width: document.documentElement.scrollWidth,
        composer: rect(composer),
        send: rect(send),
        basket: rect(basket),
        visualWidth: window.innerWidth,
      }
    })
    assert.ok(layout.width <= layout.visualWidth + 1, `${viewport.name}: no horizontal page overflow (${layout.width}/${layout.visualWidth})`)
    assert.ok(layout.composer.bottom <= viewport.height, `${viewport.name}: composer visible in the first viewport`)
    assert.ok(layout.send.bottom <= viewport.height, `${viewport.name}: primary send action visible in the first viewport`)
    assert.ok(layout.basket.left >= -1 && layout.basket.right <= viewport.width + 1, `${viewport.name}: basket remains within the viewport`)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${viewport.name}.png`, fullPage: true })

    if (viewport.width === 768) {
      await input.fill('add D0001')
      await input.press('Enter')
      await page.locator('#preview button').first().click()
      await page.getByText(/Approval cleared/).waitFor()
      await input.fill('set D0001 to 10')
      await input.press('Enter')
      await page.locator('#preview button').last().click()
      await page.getByText('Approve this amount again?').waitFor()
      assert.equal(await page.locator('#order-status').count(),0)
      assert.match(await page.locator('#trace').textContent(),/SECOND_APPROVAL_REQUIRED/)
      await page.getByRole('button',{name:'Yes, approve amount'}).click()
      await page.locator('#order-status').filter({hasText:/order placed/i}).waitFor()
      console.log('PASS separate high-value consent')
    }
    if (viewport.width === 1440) {
      await page.locator('#nav-browse').click()
      const search=page.getByRole('textbox',{name:'Search dishes or restaurants'})
      await search.fill('Masala Dosa')
      await page.locator('.product-card h3').first().waitFor()
      assert.ok((await page.locator('.product-card h3').allTextContents()).every(n=>/Masala Dosa/i.test(n)))
      await page.getByLabel('Sort dishes').selectOption('price')
      const amounts=(await page.locator('.product-footer>strong').allTextContents()).map(v=>Number(v.replace(/[^0-9.]/g,'')))
      assert.deepEqual(amounts,[...amounts].sort((a,b)=>a-b))
      await search.clear()
      await page.getByLabel('Sort dishes').selectOption('recommended')
      await page.locator('#menu .dish').first().waitFor()
      let manualChatCalls=0
      page.on('request',r=>{if(r.url().endsWith('/api/chat'))manualChatCalls++})
      await page.locator('#menu .dish').first().click()
      await page.getByText('Added to basket.').waitFor()
      assert.equal(await page.locator('#preview').count(),0,'Manual add must not open checkout')
      assert.equal(manualChatCalls,0,'Manual shopping never invokes agent')
      await page.locator('#nav-basket').click()
      await page.locator('#basket-count').filter({hasText:'1'}).waitFor()
      await page.locator('.cart-controls button:enabled').last().click()
      await page.locator('#basket-count').filter({hasText:'2'}).waitFor()
      assert.equal(await page.locator('#preview').count(),0)
      assert.equal(manualChatCalls,0)
      await page.locator('#review').click()
      await page.locator('#preview button').first().click()
      await page.locator('#preview').waitFor({state:'hidden'})
      assert.equal(await page.locator('#order-status').count(),0)
      await page.locator('#nav-genie').click()
      assert.equal(await page.locator('#basket-count').innerText(),'2','Same cart on Genie')
      await page.goBack()
      await page.locator('#nav-basket[aria-current=page]').waitFor()
      assert.equal(await page.locator('#basket-count').innerText(),'2')
      console.log('PASS manual catalogue, direct cart, separate checkout, back navigation, shared basket')
    }
    if (viewport.name === 'desktop-short-1521' || viewport.width === 390) {
      await input.fill('Something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian')
      await input.press('Enter')

      const preview = page.locator('#preview')
      const buttons = preview.getByRole('button')
      const decline = buttons.first()
      const yes = buttons.last()
      try { await yes.waitFor({ state: 'visible' }) } catch (error) {
        console.log(await page.locator('#messages').innerText(), errors)
        throw error
      }
      assert.match(await page.locator('#trace').textContent(), /preview_order/)
      assert.equal(await page.locator('#trace').evaluate(el=>el.open),false)

      assert.ok((await page.locator('#cart-lines').innerText()).trim())

      if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/preview.png'})
      await decline.focus()
      await page.keyboard.press('Enter')
      await preview.waitFor({ state: 'hidden' })
      await page.getByText(/Approval cleared/).waitFor()
      assert.equal(await page.locator('#trace').evaluate(el=>el.open),false)
      await page.locator('#trace summary').click()
      await page.locator('#trace .activity-step').first().waitFor()
      assert.ok(await page.locator('#trace code').count()>0)
      await page.locator('#trace summary').click()
      assert.equal(await page.locator('#order-status').count(),0)
      const total = await page.locator('#cart-total').innerText()
      await input.fill('make it two')
      await input.press('Enter')
      await page.locator('#trace').filter({ hasText: 'BUDGET' }).waitFor()
      assert.equal(await page.locator('#cart-total').innerText(), total, 'budget refusal must preserve cart subtotal')

      await page.locator('#nav-basket').click()
      await page.locator('#review:enabled').press('Enter')
      try { await yes.waitFor({ state: 'visible' }) } catch (error) {
        console.log(await page.locator('#messages').innerText(), errors)
        throw error
      }
      await yes.focus()
      await page.keyboard.press('Enter')
      await page.locator('#order-status').filter({ hasText: /order placed/i }).waitFor()
      assert.equal(errors.length, 0, `browser errors: ${errors.join('; ')}`)
      console.log('PASS', viewport.name, await page.locator('#order-status').innerText())
      await page.locator('#nav-orders').click()
      await page.locator('.order-top h2').filter({hasText:/Accepted|Preparing|Out for delivery|Delivered/}).waitFor({timeout:35000})
      assert.ok(await page.locator('.timeline li.done').count()>=2)
      await page.reload()
      await page.locator('.order-detail').waitFor()
      assert.equal(await page.locator('.timeline li[aria-current=step]').count(),1)
      await page.locator('#nav-genie').click()
      assert.equal(await page.locator('#order-status').count(),1)
      console.log('PASS live tracking')
    } else {
      assert.equal(errors.length, 0, `${viewport.name}: browser errors: ${errors.join('; ')}`)
      console.log('PASS layout and keyboard', viewport.name)
    }
    await context.close()
  }
} finally {
  await browser.close()
}
