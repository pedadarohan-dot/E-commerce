/* global document, innerWidth, console, getComputedStyle */
import {chromium} from 'playwright'
import process from 'node:process'
import {URL} from 'node:url'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,extname,resolve} from 'node:path'
import assert from 'node:assert/strict'
const root=resolve('dist/web')
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.ttf':'font/ttf'}
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost'); const file=join(root,url.pathname==='/'?'index.html':url.pathname);res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file))}catch{res.statusCode=404;res.end('not found')}})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{channel:process.env.CHROME_CHANNEL||'chrome'}),args:process.env.NO_WEBGL?['--disable-webgl','--disable-gpu']:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try{
 const viewports=[[320,700],[390,844],[540,900],[600,900],[768,1024],[1440,900]].filter(([width])=>!process.env.TEST_WIDTH||width===Number(process.env.TEST_WIDTH))
 for(const [width,height] of viewports){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,isMobile:width<=670,hasTouch:width<=670,reducedMotion:'reduce'})
  const restaurants=Array.from({length:7},(_,i)=>({restaurant_id:'R'+i,name:i===0?'Sweet Express 40':i===1?'A rather long restaurant name with regional specialties':'Coastal House '+i,cuisine:'South Indian',rating:4.4+i*.05,is_open:true,dishes:[{dish_id:'D'+i,name:'Veg Thali (Coastal) (Regular)',price:399-i*10,rating:4.7-i*.1,eta_minutes:32+i,spice_level:2+i%3,veg_type:'veg',allergens:i%2?['dairy']:[],eligible:true},{dish_id:'L'+i,name:'Veg Thali (Coastal) (Large)',price:478-i*10,rating:4.6,eta_minutes:37+i,spice_level:2,veg_type:'veg',allergens:[],eligible:true}]}))
  const page=await context.newPage();page.setDefaultTimeout(60000);let cart={lines:[],total:0,version:0},posted=null
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/api/**',async route=>{
   const req=route.request(),url=new URL(req.url());let json
   if(url.pathname==='/api/profile')json={id:'fixture',city:'Bengaluru',diet:'veg',budget:500,allergens:[]}
   else if(url.pathname==='/api/restaurants')json={restaurants}
   else if(url.pathname==='/api/orders')json={orders:[{order_id:'fixture-delivered',status:'DELIVERED',summary:{lines:[],restaurant:'Test restaurant',total:100,eta_minutes:20}}]}
   else if(url.pathname.startsWith('/api/orders/'))json={order_id:'fixture-delivered',status:'DELIVERED'}
   else if(url.pathname==='/api/cart'&&req.method()==='POST'){posted=req.postDataJSON();const r=restaurants.find(x=>x.dishes.some(d=>d.dish_id===posted.dish_id));const d=r.dishes.find(x=>x.dish_id===posted.dish_id);cart={version:1,total:d.price,restaurant:r.name,eta_minutes:d.eta_minutes,lines:[{dish_id:d.dish_id,name:d.name,quantity:1,price:d.price,line_total:d.price}]};json=cart}
   else if(url.pathname==='/api/cart')json=cart
   else {await route.fulfill({status:500,json:{message:'Unexpected request'}});return}
   await route.fulfill({json})
  })
  await page.goto(origin)
  const card=page.locator('.product-card').first()
  const trigger=card.locator('.offer-trigger')
  await trigger.waitFor()
  await page.getByRole('button',{name:'My usual',exact:true}).waitFor()
  assert.equal(await page.locator('.offer-picker').count(),0)
  assert.equal(await page.locator('.product-card').count(),2)
  const before=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,columns:getComputedStyle(document.querySelector('#menu')).gridTemplateColumns.split(' ').length,actions:[...document.querySelectorAll('.store-actions button')].map(b=>({w:b.getBoundingClientRect().width,h:b.getBoundingClientRect().height}))}))
  assert.ok(before.scroll<=before.width,before)
  if(width<=670)assert.equal(before.columns,1)
  await card.scrollIntoViewIfNeeded()
  if(process.env.SHOTS&&(width===390||width===540))await page.screenshot({path:join(process.env.SHOTS,'offer-card-'+width+'.png')})
  await trigger.click()
  const sheet=page.locator('.offer-sheet')
  await sheet.waitFor({state:'visible'})
  await page.waitForTimeout(250)
  const box=await sheet.boundingBox();assert.ok(box.x>=-1&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=height+1,JSON.stringify(box))
  if(width<=670)assert.ok(Math.abs(box.y+box.height-height)<2,JSON.stringify(box))
  assert.equal(await sheet.locator('.offer-row').count(),7)
  assert.equal(await sheet.locator('.offer-close svg path').count(),1)
  assert.equal(await trigger.locator('svg path').count(),1)
  assert.ok(await sheet.locator('.offer-row').evaluateAll(rows=>rows.every(row=>{const info=row.querySelector('.offer-info').getBoundingClientRect(),box=row.getBoundingClientRect();return info.bottom<=box.bottom+1&&info.top>=box.top-1})), 'long restaurant text stays in each row')
  assert.equal(await sheet.locator('.offer-row[aria-pressed=true]').count(),1)
  const overflow=await sheet.locator('.offer-list').evaluate(e=>({scroll:e.scrollWidth,width:e.clientWidth,vertical:e.scrollHeight>e.clientHeight}));assert.ok(overflow.scroll<=overflow.width+1,overflow)
  if(process.env.SHOTS&&(width===390||width===540||width===1440))await page.screenshot({path:join(process.env.SHOTS,'offer-sheet-'+width+'.png')})
  await sheet.locator('.offer-row').nth(1).click()
  await sheet.waitFor({state:'hidden'})
  assert.equal(await card.getAttribute('data-selected-offer'),'D1')
  assert.match(await card.locator('.offer-source').innerText(),/rather long/)
  assert.match(await card.locator('.product-footer strong').innerText(),/389/)
  await trigger.click()
  await sheet.waitFor()
  assert.equal(await sheet.locator('.offer-row[aria-pressed=true]').getAttribute('data-offer-id'),'D1')
  await page.keyboard.press('Escape');await sheet.waitFor({state:'hidden'})
  assert.equal(await card.getAttribute('data-selected-offer'),'D1')
  await card.getByRole('button',{name:'Add Veg Thali (Coastal) (Regular)'}).click()
  await page.waitForFunction(()=>document.querySelector('#bag').textContent.includes('389'))
  assert.equal(posted.dish_id,'D1')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  assert.deepEqual(errors,[])
  console.log('PASS',width,height,'columns',before.columns,'sheet box',box,'selection, escape, exact cart ID')
  await context.close()
 }
}finally{await browser.close();server.close()}
