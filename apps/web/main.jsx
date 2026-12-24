/* global document, FormData, window */
import {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {GlassButton as Button} from '@/components/liquid-glass/glass-button'
import {GlassSurfaceProvider} from '@/components/liquid-glass/glass-surface'
import {GlassCard} from '@/components/liquid-glass/glass-card'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import {GlassTabs} from '@/components/liquid-glass/glass-tabs'
import {GlassDialog, GlassDialogContent, GlassDialogTitle, GlassDialogDescription, GlassDialogFooter, GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
import {GlassToaster, toast} from '@/components/liquid-glass/glass-toast'
import {useGenie} from './useGenie'
import {GroupHost,GroupGuest} from './groups'
import './style.css'

const green='bg-[#104d39] text-white'
const orange='bg-[#ac310e] text-white'
const money=n=>'₹'+Number(n??0).toLocaleString('en-IN')
const cities=['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune']
const diets={veg:'Vegetarian',jain:'Jain',eggetarian:'Eggetarian',nonveg:'Non-vegetarian'}
const choices=['Spicy under ₹300','Lunch in 30 min','Jain lunch']
const examples=[['dosa','Masala dosa','Find a masala dosa under ₹400'],['rice','Lemon rice','Find lemon rice in 45 minutes'],['sweet','Gulab jamun','Find gulab jamun under ₹250']]
const linesOf=c=>c?.lines??c?.items??[]
const priceOf=c=>money(c?.total??c?.subtotal??c?.total_rupees)
const nameOf=l=>l.name??l.dish_name??l.dish_id

function Preferences({g,close}) {
  const dialog=useRef(null)
  const p=g.profile
  const login=!p&&g.accountMode==='login'
  useEffect(()=>{dialog.current.showModal()},[])
  async function submit(event){
    event.preventDefault()
    const demo=event.nativeEvent.submitter?.id==='demo-start'
    const {email,password,address,allergens,budget,city,diet}=Object.fromEntries(new FormData(event.currentTarget))
    const profile={city,diet,budget:Number(budget),allergens:allergens?.split(',').map(v=>v.trim()).filter(Boolean)??[]}
    if(address?.trim()&&!demo)profile.address=address.trim()
    const ok=await (p?g.saveProfile(profile):demo?g.startDemo(profile):g.submitAccount({email,password,profile}))
    if(ok){close(true);if(p)toast('Preferences updated')}
  }
  return <dialog ref={dialog} id="profile-dialog" aria-labelledby="pref-title" onCancel={close}>
    <form onSubmit={submit} className="prefs">
      <div className="row"><h2 id="pref-title">{login?'Sign in':'Your preferences'}</h2><Button type="button" aria-label="Close preferences" onClick={close}>×</Button></div>
      {!login&&<>
        <div className="pair"><label>City<select name="city" defaultValue={p?.city}>{cities.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Diet<select name="diet" defaultValue={p?.diet}>{Object.entries(diets).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></div>
        <label>Allergens, separated by commas<input name="allergens" defaultValue={p?.allergens?.join(', ')} placeholder="peanut, dairy"/></label>
        <label>Budget (₹)<input type="number" name="budget" required min="1" step="0.01" defaultValue={p?.budget??500}/></label>
        <label>Address for your account<input name="address" defaultValue={p?.address??''} autoComplete="street-address"/></label>
        {!p&&<Button material="tinted" className={green} id="demo-start" type="submit" disabled={g.busy}>Start demo</Button>}
      </>}
      {!p&&<>
        <button id="account-login" type="button" className="link" onClick={g.toggleAccountMode}>{login?'Create account or try demo':'Already registered? Sign in'}</button>
        <label>Email<input type="email" name="email" autoComplete="email"/></label>
        <label>Password<input name="password" type="password" minLength={12} autoComplete={login?'current-password':'new-password'} placeholder="At least 12 characters"/></label>
      </>}
      {g.error&&<p role="alert">{g.error}</p>}
      <Button id="account-submit" material="tinted" className={orange} type="submit" disabled={g.busy}>{p?'Save preferences':login?'Sign in':'Create account'}</Button>
    </form>
  </dialog>
}

function Menu({g,draft}){
  const {filters:f,catalogue:c,profile:p}=g
  const dishes=p?c.dishes??[]:examples.map(([art,name,prompt])=>({art,name,prompt}))
  return <section className="menu-block">
    <div className="row"><h2>{p?'On the menu in '+p.city:'Try a request'}</h2>
      {p&&<button className="link" onClick={()=>g.setFilters({diet:'',cuisine:'',max_eta:'',max_price:''})}>Reset filters</button>}</div>
    {p&&<div id="filters">
      <GlassTabs aria-label="Price per dish" value={String(f.max_price||'all')} onValueChange={v=>g.setFilters({max_price:v==='all'?'':v})} options={[{value:'all',label:'Any price'},{value:'300',label:'≤ ₹300'},{value:'500',label:'≤ ₹500'}]}/>
      <select id="cuisine" aria-label="Cuisine" value={f.cuisine} onChange={e=>g.setFilters({cuisine:e.target.value})}><option value="">All cuisines</option>{['South Indian','North Indian','Chinese','Biryani','Desserts','Healthy','Street Food','Seafood'].map(v=><option key={v}>{v}</option>)}</select>
      <select aria-label="Diet" value={f.diet} onChange={e=>g.setFilters({diet:e.target.value})}><option value="">My diet</option>{Object.entries(diets).slice(0,3).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select>
      <select aria-label="Delivery time" value={f.max_eta} onChange={e=>g.setFilters({max_eta:e.target.value})}><option value="">Any ETA</option>{[20,30,45].map(t=><option value={t} key={t}>{t} min</option>)}</select>
    </div>}
    <div id="menu" aria-live="polite">{p&&c.loading?'Looking for dishes…':p&&c.error?c.error:!dishes.length?'No matches. Try another cuisine or time.':dishes.slice(0,3).map(d=>
      <button key={d.dish_id??d.name} disabled={g.busy} className="dish" onClick={()=>p?g.sendChat('add '+d.dish_id):draft(d.prompt)}>
        <span className={'art '+d.art}>{d.art?<img alt="" src={'/art/'+d.art+'.svg'}/>:<svg className="food-type" aria-hidden="true" viewBox="0 0 100 80" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M17 36 Q50 42 83 36 Q78 65 50 65 Q22 65 17 36Z" fill="#fff8de"/><path d="M34 68H66 M36 28Q30 24 36 19T36 10 M50 28Q44 24 50 19T50 10 M64 28Q58 24 64 19T64 10"/></svg>}<b aria-hidden="true">{p?'+':'↗'}</b></span>
        <span><strong>{d.name}</strong><small>{p?d.restaurant+' · '+d.eta_minutes+' min':d.prompt}</small><span className="action">{p?money(d.price)+' · Add to basket':'Edit request'}</span></span>
      </button>)}</div>
  </section>
}

function Basket({g,open}){
  const {cart,order,busy}=g
  const lines=linesOf(cart)
  return <aside id="basket" tabIndex={-1}>
    <div className="row"><h2>Your basket</h2><b id="basket-count">{lines.reduce((n,l)=>n+l.quantity,0)}</b></div>
    {order&&<div id="order-status" role="status">Order {order.status.toLowerCase().replaceAll('_',' ')}</div>}
    <div id="cart-lines">{lines.length?lines.map(l=><div className="line" key={l.dish_id}>
      <strong>{nameOf(l)}</strong><small>{cart.restaurant} · {cart.eta_minutes} min</small>
      <div className="row"><div className="cart-controls">
        <Button disabled={busy} aria-label={'Decrease '+nameOf(l)} onClick={()=>g.sendChat(l.quantity===1?'remove '+l.dish_id:'set '+l.dish_id+' to '+(l.quantity-1))}>−</Button>
        {l.quantity}
        <Button disabled={busy} aria-label={'Increase '+nameOf(l)} onClick={()=>g.sendChat('set '+l.dish_id+' to '+(l.quantity+1))}>+</Button></div>
        {money(l.line_total??l.price*l.quantity)}</div></div>):<p>{order?'Follow your order here.':'Your basket is empty. Choose a dish or ask Genie for a suggestion.'}</p>}</div>
    <div className="row total">Subtotal<strong id="cart-total">{priceOf(cart)}</strong></div>
    {lines.length>0&&<Button id="review" material="tinted" className={green+' w-full'} disabled={busy} onClick={()=>g.sendChat('preview')}>Review order</Button>}
    <button className="link" disabled={busy} onClick={open}>{g.profile?diets[g.profile.diet]+' · '+money(g.profile.budget)+' budget':'Set city, diet & budget'}</button>
    <small>Weather data: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></small><small>Simulated orders · No payment</small>
  </aside>
}

function Review({g}){
  const p=g.preview
  function answer(text){if(!g.busy)void g.sendChat(text)}
  return <GlassDialog open onOpenChange={v=>{if(!v)answer('no')}}>
    <GlassDialogContent id="preview" optics={{frame:false}}>
      <GlassDialogTitle>{p.challenge?'Approve this amount again?':'Review your order'}</GlassDialogTitle>
      <GlassDialogDescription>{p.restaurant} · {p.eta_minutes} min · Simulated order</GlassDialogDescription>
      <div className="min-h-0 overflow-auto">{linesOf(p).map(l=><p key={l.dish_id}>{l.quantity} × {nameOf(l)}</p>)}
      <strong>Total {priceOf(p)}</strong></div>
      <GlassDialogFooter><GlassDialogClose>Keep editing</GlassDialogClose>
      <GlassDialogClose variant="solid" onClick={e=>{e.preventDefault();answer('yes')}}>{p.challenge?'Yes, approve amount':'Yes, confirm'}</GlassDialogClose></GlassDialogFooter>
    </GlassDialogContent>
  </GlassDialog>
}


// Text inputs match :focus-visible even after a mouse click.
function useFocusMode(){
  useEffect(()=>{
    const root=document.documentElement
    const pointer=()=>{root.dataset.pointer=''}
    const keyboard=e=>{if(e.key==='Tab')delete root.dataset.pointer}
    document.addEventListener('pointerdown',pointer,true)
    document.addEventListener('keydown',keyboard,true)
    return ()=>{
      document.removeEventListener('pointerdown',pointer,true)
      document.removeEventListener('keydown',keyboard,true)
    }
  },[])
}

function VoiceControls({draft,busy,lastReply}){
  const [listening,setListening]=useState(false)
  const [language,setLanguage]=useState('en-IN')
  const [status,setStatus]=useState('')
  const [speaking,setSpeaking]=useState(false)
  const current=useRef(null)
  const alive=useRef(true)
  const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
  const canSpeak=Boolean(window.speechSynthesis&&window.SpeechSynthesisUtterance)
  useEffect(()=>{
    alive.current=true
    return ()=>{alive.current=false;current.current?.abort();window.speechSynthesis?.cancel()}
  },[])
  useEffect(()=>{
    if(busy&&current.current){current.current.abort();current.current=null;setListening(false)}
  },[busy])
  function record(){
    if(current.current){current.current.stop();return}
    if(!Speech||busy)return
    if(speaking){window.speechSynthesis.cancel();setSpeaking(false)}
    const rec=new Speech()
    rec.lang=language;rec.continuous=false;rec.interimResults=false;rec.maxAlternatives=1
    rec.onresult=e=>{
      const transcript=e.results[e.resultIndex]?.[0]?.transcript
      if(!alive.current||current.current!==rec||!transcript)return
      draft(transcript.slice(0,600))
      setStatus('Review or edit the transcript, then press Ask. Nothing was sent.')
    }
    rec.onerror=()=>{if(alive.current&&current.current===rec)setStatus('Speech unavailable. Please type your request instead.')}
    rec.onend=()=>{if(alive.current&&current.current===rec){current.current=null;setListening(false)}}
    try{current.current=rec;rec.start();setListening(true);setStatus('Listening. Tap Stop to finish.')}
    catch{current.current=null;setListening(false);setStatus('Microphone unavailable. You can still type.')}
  }
  function speak(){
    if(!canSpeak)return
    if(speaking){window.speechSynthesis.cancel();setSpeaking(false);return}
    if(!lastReply||busy||listening)return
    const utterance=new window.SpeechSynthesisUtterance(lastReply)
    utterance.lang='en-IN'
    utterance.onend=utterance.onerror=()=>{if(alive.current)setSpeaking(false)}
    window.speechSynthesis.cancel();window.speechSynthesis.speak(utterance);setSpeaking(true)
  }
  return <div className="voice-controls">
    <div className="voice-actions">
      {Speech?<><Button type="button" id="voice-input" disabled={busy} aria-pressed={listening} onClick={record}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6"/></svg>{listening?'Stop':'Speak'}</Button>
      <select aria-label="Speech language" value={language} disabled={listening} onChange={e=>setLanguage(e.target.value)}><option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option></select></>:<small>Voice input unavailable here. Type instead.</small>}
      {canSpeak&&lastReply&&<Button type="button" id="voice-output" disabled={busy||listening} aria-pressed={speaking} onClick={speak}>{speaking?'Stop reading':'Read reply'}</Button>}
    </div>
    {Speech&&<small>Microphone is optional. Your browser may process speech online; review the transcript before sending.</small>}
    <small role="status">{status}</small>
  </div>
}

function App(){
  useFocusMode()
  const g=useGenie()
  const [prefs,setPrefs]=useState(false)
  const [text,setText]=useState('')
  const [queued,queue]=useState('')
  const history=useRef(null)
  const open=()=>{g.clearError();setPrefs(true)}
  function draft(v){setText(v);document.getElementById('chat-input').focus()}
  function submit(e){
    e.preventDefault()
    if(!text.trim()||g.busy)return
    if(!g.profile){queue(text);open();return}
    void g.sendChat(text);setText('')
  }
  useEffect(()=>{
    if(g.profile&&queued&&!prefs){void g.sendChat(queued);queue('');setText('')}
  },[g.profile,prefs,queued])
  useEffect(()=>{if(history.current)history.current.scrollTop=history.current.scrollHeight},[g.messages])
  const jump=()=>{const el=document.getElementById('basket');el.focus();el.scrollIntoView({block:'nearest'})}
  return <>
    <header><nav>
      <div className="brand"><span aria-hidden="true">✦</span>Twiggy <i>Genie</i></div>
      <Button id="profile-open" disabled={g.busy} onClick={open}>{g.profile?.city??'Preferences'}</Button>
      {g.profile&&<button id="signout" disabled={g.busy} className="link" onClick={()=>{setText('');void g.signOut()}}>Sign out</button>}
      <Button id="bag" material="tinted" className={green} onClick={jump}>Basket · {priceOf(g.cart)}</Button>
    </nav></header>
    <main>
      <div className="min-w-0">
        <section className="concierge">
          <img className="plate" alt="" src="/art/dosa.svg"/>
          <h1>What are you<br/><em>craving?</em></h1>
          <form id="chat-form" onSubmit={submit}>
            <GlassInput size="lg" id="chat-input" aria-label="Message Genie" placeholder="Ask for a dish…" clearLabel="Clear request" value={text} onValueChange={setText} disabled={g.busy} className="w-full min-w-0 bg-white/90 text-stone-950"/>
            <Button id="send" size="lg" type="submit" disabled={g.busy} material="tinted" className={orange}>{g.busy?'Wait…':'Ask ↑'}</Button>
          </form>
          <VoiceControls draft={draft} busy={g.busy} lastReply={g.messages.filter(m=>m.kind==="genie").at(-1)?.text}/>
          {!g.messages.length&&<div id="quick">{choices.map(c=><button key={c} onClick={()=>draft(c)}>{c}</button>)}<button onClick={()=>draft('Suggest something for now')}>For this time of day</button><button onClick={()=>draft('Suggest something for the current weather')}>For the weather</button><button onClick={()=>draft('Mujhe spicy dosa chahiye 300 rupaye se kam, 30 min mein, moongfali nahi, veg hoon')}>Try Hinglish</button></div>}
        </section>
        <div id="messages" ref={history} role="log">{g.messages.map(m=><p key={m.id} className={m.kind}>{m.text}{m.kind==="genie"&&m.text.includes("Weather: Open-Meteo.")&&<small> <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather source</a></small>}</p>)}</div>
        {g.trace.length>0&&<details id="trace" open><summary>Genie’s steps</summary>{g.trace.map(t=><span key={t.id}>{t.name} {t.detail}</span>)}</details>}
        {g.error&&!prefs&&<p role="alert">{g.error}</p>}
        {g.options.map(o=><button className="option" key={o.dish_id} onClick={()=>g.sendChat('add '+o.dish_id)}>{o.name} · {money(o.price)} · {o.eta_minutes} min</button>)}
        <Menu g={g} draft={draft}/>
      </div>
      <div className="side min-w-0">
        <GlassCard className="w-full" adaptive={false}><Basket g={g} open={open}/></GlassCard>
        {g.profile&&<GroupHost key={g.profile.id} g={g}/>}
        <Button popoverTarget="ordering-guide">How ordering works</Button>
          <div popover="auto" id="ordering-guide"><GlassCard className="p-6" adaptive={false}><strong>You choose when to order</strong>
          <p>Check the basket, then confirm the preview. Orders over ₹2,000 need a second yes. You can decline and keep editing.</p></GlassCard></div>
      </div>
    </main>
    {prefs&&<Preferences g={g} close={saved=>{if(saved!==true)queue('');setPrefs(false)}}/>}
    {g.preview&&<Review g={g}/>}
    <GlassToaster optics={{frame:false}}/>
  </>
}
const groupToken=window.location.hash.match(/^#group=([A-Za-z0-9_-]{43})$/)?.[1]
createRoot(document.getElementById('root')).render(<GlassSurfaceProvider surface="liquid">{groupToken?<GroupGuest token={groupToken}/>:<App/>}</GlassSurfaceProvider>)
