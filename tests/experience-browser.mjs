/* global document, innerWidth, innerHeight, console, window, setTimeout */
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import process from 'node:process'
import {URL} from 'node:url'
import {createServer} from 'node:http'
import {readFile,mkdir} from 'node:fs/promises'
import {join,extname,resolve} from 'node:path'
const root=resolve('dist/web'),output=process.env.SHOTS
if(output)await mkdir(output,{recursive:true})
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.ttf':'font/ttf'}
const http=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');const file=join(root,url.pathname==='/'?'index.html':url.pathname);res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file))}catch{res.statusCode=404;res.end('not found')}});await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+http.address().port
const browser=await chromium.launch({...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{channel:process.env.CHROME_CHANNEL||'chrome'}),args:process.env.NO_WEBGL?['--disable-webgl','--disable-gpu']:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const names=['Mysore Masala Dosa','Veg Thali (Coastal) (Regular)','Lemon Rice','Paneer Tikka Bowl','Tomato Uttapam','Gulab Jamun (Regular)','Idli and Sambar','Vegetable Biryani','Chole Bhature','Veg Thali (Coastal) (Large)','Aloo Paratha','Rava Dosa']
const restaurants=['Chaat Hub 1','Sweet Express 40','Coastal House','Green Table','Dosa Junction 97'].map((name,i)=>({restaurant_id:'R'+i,name,cuisine:i%2?'North Indian':'South Indian',rating:4.7-i*.12,is_open:true,dishes:names.map((name,j)=>({dish_id:'D'+i+'-'+j,name,price:150+j*22+i*10,eta_minutes:20+j+i*2,rating:4.7-i*.12,spice_level:j%5,veg_type:'veg',allergens:j%2?['dairy']:[],eligible:true}))}))
const cart={restaurant:'Chaat Hub 1',lines:[{dish_id:'D0-0',name:names[0],quantity:1,price:272,line_total:272},{dish_id:'D0-5',name:names[5],quantity:1,price:99,line_total:99}],total:371,eta_minutes:25,version:1}
const delivered={order_id:'demo-order-delivered',status:'DELIVERED',summary:{restaurant:'Coastal House',total:280,eta_minutes:23,lines:[{name:'Lemon Rice',quantity:2}]},placed_at:'2026-12-24T10:00:00Z'}
const current={order_id:'demo-order-active',status:'PREPARING',summary:{restaurant:'Chaat Hub 1',total:272,eta_minutes:18,lines:[{name:'Mysore Masala Dosa',quantity:1}]},placed_at:'2026-12-25T08:00:00Z'}
try{
 const sizes=[[320,700],[390,844],[540,900],[768,1024],[1024,768],[1440,900],[844,390]].filter(([w])=>!process.env.TEST_WIDTH||w===Number(process.env.TEST_WIDTH))
 for(const [width,height] of sizes){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,isMobile:width<=670,hasTouch:width<=670,reducedMotion:'reduce'})
  await context.addInitScript(()=>{
    class Recognition{
      start(){window.__voiceLocale=this.lang;setTimeout(()=>{this.onresult?.({resultIndex:0,results:[[{transcript:'Mujhe Teekha khana chahiye wo bhi 300 ke andar'}]]});this.onend?.()},30)}
      stop(){this.onend?.()}
      abort(){this.onend?.()}
    }
    window.SpeechRecognition=Recognition
  })
  const page=await context.newPage();page.setDefaultTimeout(45000);const errors=[];page.on('pageerror',e=>errors.push(e.message))
  let chatCalls=0
  await page.route('**/api/**',async route=>{const req=route.request(),url=new URL(req.url());let json
   if(url.pathname==='/api/profile')json={id:'fixture',city:'Bengaluru',diet:'veg',budget:500,allergens:['peanut']}
   else if(url.pathname==='/api/restaurants')json={restaurants}
   else if(url.pathname==='/api/orders')json={orders:[current,delivered]}
   else if(url.pathname==='/api/orders/'+current.order_id+'/events'){await route.fulfill({status:200,contentType:'text/event-stream',body:'data: '+JSON.stringify({status:'PREPARING'})+'\n\n'});return}
   else if(url.pathname==='/api/orders/'+current.order_id)json=current
   else if(url.pathname==='/api/cart')json=cart
   else if(url.pathname==='/api/chat'){chatCalls++;const body=req.postDataJSON();const preview=body.text==='preview'?{...cart,challenge:false}:null;const chunks=[{type:'tool',name:'view_cart',detail:'2 lines'}, {type:'delta',text:body.text==='no'?'Nothing was ordered. You can keep editing.':'Try Mysore Masala Dosa for ₹272, arriving in 18 minutes. It matches your vegetarian preference and excludes peanuts.'}];if(body.text!=='simulate interrupted reply')chunks.push({type:'done',cart,preview,options:[]});const payload=chunks.map(x=>JSON.stringify(x)).join('\n');await route.fulfill({status:200,contentType:'application/x-ndjson',body:payload});return}
   else if(url.pathname.startsWith('/api/group'))json={groups:[]}
   else {await route.fulfill({status:404,json:{message:'Fixture only'}});return}
   await route.fulfill({json})
  })
  await page.goto(origin+'/#browse');await page.locator('.product-card').first().waitFor()
  await page.getByRole('button',{name:'My usual',exact:true}).waitFor()
  for(const route of ['browse','genie','basket','orders']){
   if(route!=='browse')await page.locator('#nav-'+route).click()
   if(route==='genie'){
    await page.locator('#chat-input').waitFor()
    assert.ok(await page.getByRole('heading',{name:'What are you craving?'}).isVisible(),'Order notices must not replace the chat welcome')
    assert.ok(await page.locator('#messages .notice').count(),'Active order notice is available')
   }
   if(route==='basket')await page.locator('#cart-total').waitFor()
   if(route==='orders')await page.locator('.timeline').waitFor()
   const layout=await page.evaluate(()=>({scrollWidth:document.documentElement.scrollWidth,width:innerWidth,height:innerHeight,nav:document.querySelector('.store-nav')?.getBoundingClientRect().toJSON(),composer:document.querySelector('#chat-form')?.getBoundingClientRect().toJSON(),main:document.querySelector('main').getBoundingClientRect().toJSON()}))
   assert.ok(layout.scrollWidth<=layout.width+1,route+' overflows at '+width)
   if(route==='genie')assert.ok(layout.composer.bottom<=height+1,'Composer fits at '+width)
   if(width<=670&&height>500)assert.ok(layout.nav.bottom<=height&&layout.nav.top>height-100,'Mobile dock fixed at '+width)
   if(output)await page.screenshot({path:join(output,route+'-'+width+'.png')})
   console.log(route,width,JSON.stringify({overflow:layout.scrollWidth>layout.width,navBottom:Math.round(layout.nav.bottom),composerBottom:layout.composer&&Math.round(layout.composer.bottom),mainWidth:Math.round(layout.main.width)}))
  }
  // Exercise the actual chat layout, active tracking, checkout review, preferences and group sheet.
  await page.locator('#nav-genie').click()
  await page.getByLabel('Speech language').selectOption('hi-IN')
  const beforeVoice=chatCalls
  await page.locator('#voice-input').click()
  await page.waitForFunction(()=>document.getElementById('chat-input').value==='Mujhe Teekha khana chahiye wo bhi 300 ke andar')
  assert.equal(await page.evaluate(()=>window.__voiceLocale),'hi-IN')
  assert.equal(chatCalls,beforeVoice,'Hindi recognition only populates the editable draft')
  await page.locator('#quick button').first().click()
  assert.ok((await page.locator('#chat-input').inputValue()).includes('spicy'))
  await page.locator('#send').click()
  await page.locator('#messages .assistant-turn').first().waitFor()
  assert.ok(await page.locator('#messages .human-turn').first().isVisible())
  assert.ok(await page.locator('#trace summary').isVisible())
  if(output)await page.screenshot({path:join(output,'conversation-'+width+'.png')})
  await page.locator('#chat-input').fill('simulate interrupted reply');await page.locator('#send').click()
  await page.getByText('The reply was interrupted. Check Basket and Orders before trying again.',{exact:true}).first().waitFor()
  assert.equal(await page.locator('#preview').count(),0,'An incomplete stream cannot create a confirmation')
  await page.locator('#nav-basket').click()
  await page.locator('#review').click()
  await page.locator('#preview').waitFor({state:'visible'})
  const preview=await page.locator('#preview').boundingBox()
  assert.ok(preview.x>=-1&&preview.x+preview.width<=width+1&&preview.y>=-1&&preview.y+preview.height<=height+1,'Review fits at '+width)
  if(output)await page.screenshot({path:join(output,'review-'+width+'.png')})
  await page.getByRole('button',{name:'Keep editing',exact:true}).click()
  await page.locator('#preview').waitFor({state:'hidden'})
  assert.equal(await page.locator('#cart-total').innerText(),'₹371')
  await page.getByRole('button',{name:'Order together',exact:false}).click()
  await page.getByLabel('Shared budget (INR)').waitFor()
  if(output)await page.screenshot({path:join(output,'group-'+width+'.png')})
  await page.locator('#profile-open').click()
  const prefs=page.locator('#profile-dialog')
  await prefs.waitFor()
  const box=await prefs.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=height+1,'Preferences fit')
  if(output)await page.screenshot({path:join(output,'preferences-'+width+'.png')})
  await page.getByRole('button',{name:'Close preferences'}).click()
  assert.deepEqual(errors,[])
  console.log('PASS full view and interaction audit',width)
  await context.close()
 }
}finally{await browser.close();http.close()}
