/* global document, FormData, window */
import {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {GlassButton} from '@/components/liquid-glass/glass-button'
import {Button} from './ui'
import {GlassSurfaceProvider} from '@/components/liquid-glass/glass-surface'
import {GlassInput} from '@/components/liquid-glass/glass-input'
import {GlassDialog, GlassDialogContent, GlassDialogTitle, GlassDialogDescription, GlassDialogFooter, GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
import {GlassToaster, toast} from '@/components/liquid-glass/glass-toast'
import {useGenie} from './useGenie'
import {GroupHost,GroupGuest} from './groups'
import {Icon,Navigation,Storefront,OrderPage} from './storefront'
import './style.css'

const money=n=>'₹'+Number(n??0).toLocaleString('en-IN')
const cities=['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune']
const diets={veg:'Vegetarian',jain:'Jain',eggetarian:'Eggetarian',nonveg:'Non-vegetarian'}
const choices=['Spicy under ₹300','Lunch in 30 min','Jain lunch']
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
      <div className="row"><h2 id="pref-title">{login?'Sign in':'Your preferences'}</h2><Button type="button" className="icon-control" aria-label="Close preferences" onClick={close}>×</Button></div>
      {!login&&<>
        <div className="pair"><label>City<select name="city" defaultValue={p?.city}>{cities.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Diet<select name="diet" defaultValue={p?.diet}>{Object.entries(diets).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></div>
        <label>Allergens, separated by commas<input name="allergens" defaultValue={p?.allergens?.join(', ')} placeholder="peanut, dairy"/></label>
        <label>Budget (₹)<input type="number" name="budget" required min="1" step="0.01" defaultValue={p?.budget??500}/></label>
        <label>Address for your account<input name="address" defaultValue={p?.address??''} autoComplete="street-address"/></label>
        {!p&&<Button variant="primary" id="demo-start" type="submit" disabled={g.busy}>Start demo</Button>}
      </>}
      {!p&&<>
        <button id="account-login" type="button" className="link" onClick={g.toggleAccountMode}>{login?'Create account or try demo':'Already registered? Sign in'}</button>
        <label>Email<input type="email" name="email" autoComplete="email"/></label>
        <label>Password<input name="password" type="password" minLength={12} autoComplete={login?'current-password':'new-password'} placeholder="At least 12 characters"/></label>
      </>}
      {g.error&&<p role="alert">{g.error}</p>}
      <Button id="account-submit" variant={p||login?"primary":"secondary"} type="submit" disabled={g.busy}>{p?'Save preferences':login?'Sign in':'Create account'}</Button>
    </form>
  </dialog>
}

function Basket({g,open,navigate,expanded=false}){
  const {cart,order,busy}=g
  const lines=linesOf(cart)
  return <aside id="basket" tabIndex={-1}>
    <div className="row"><h2>Your basket</h2><b id="basket-count" className={lines.length?"":"empty-count"}>{lines.reduce((n,l)=>n+l.quantity,0)}</b></div>
    {order&&<div className="order-inline"><div id="order-status" role="status">Order {order.status.toLowerCase().replaceAll('_',' ')}</div><button className="link" onClick={()=>navigate('orders')}>Track order <Icon name="arrow"/></button></div>}
    <div id="cart-lines">{lines.length?lines.map(l=><div className="line" key={l.dish_id}>
      <strong>{nameOf(l)}</strong><small>{cart.restaurant}</small><small className="dish-time">{cart.eta_minutes} min</small>
      <div className="row"><div className="cart-controls">
        <Button disabled={busy} aria-label={'Decrease '+nameOf(l)} onClick={()=>void g.changeCart(l.dish_id,l.quantity===1?'remove':'set',l.quantity-1)}>−</Button>
        {l.quantity}
        <Button disabled={busy} aria-label={'Increase '+nameOf(l)} onClick={()=>void g.changeCart(l.dish_id,'set',l.quantity+1)}>+</Button></div>
        {money(l.line_total??l.price*l.quantity)}</div></div>):<div className="empty-basket"><p>{order?'Follow your order here.':'Your basket is empty.'}</p>{expanded&&<Button onClick={()=>navigate('browse')}>Browse dishes</Button>}</div>}</div>
    <div className="row total">Subtotal<strong id="cart-total">{priceOf(cart)}</strong></div>
    {lines.length>0&&<Button id="review" variant="primary" className="w-full" disabled={busy} onClick={()=>g.sendChat('preview')}>Review order</Button>}
    {!expanded&&<button className="link basket-link" onClick={()=>navigate('basket')}>Open basket <Icon name="arrow"/></button>}
    <button className="link preferences-link" disabled={busy} onClick={open}>{g.profile?diets[g.profile.diet]+", "+money(g.profile.budget)+" budget":"Set city, diet and budget"}</button>
    <small className="demo-disclaimer">Simulated orders only. No payment.</small>
  </aside>
}

function Review({g}){
  const p=g.preview
  function answer(text){if(!g.busy)void g.sendChat(text)}
  return <GlassDialog open onOpenChange={v=>{if(!v)answer('no')}}>
    <GlassDialogContent id="preview" optics={{frame:false}}>
      <GlassDialogTitle>{p.challenge?'Approve this amount again?':'Review your order'}</GlassDialogTitle>
      <GlassDialogDescription><span>{p.restaurant}</span><span>{p.eta_minutes} min</span><span>Simulated order</span></GlassDialogDescription>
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
    {Speech&&<small>Speech may be processed by your browser. Review the transcript before sending.</small>}
    <small role="status">{status}</small>
  </div>
}

const pageFromHash=()=>['browse','genie','basket','orders'].includes(window.location.hash.slice(1))?window.location.hash.slice(1):'browse'
function App(){
  useFocusMode()
  const g=useGenie()
  const [page,setPage]=useState(pageFromHash)
  const [prefs,setPrefs]=useState(false)
  const [text,setText]=useState('')
  const [queued,queue]=useState('')
  const history=useRef(null)
  const pendingFocus=useRef(false)
  const open=()=>{g.clearError();setPrefs(true)}
  useEffect(()=>{
    const update=()=>setPage(pageFromHash())
    window.addEventListener('hashchange',update)
    return ()=>window.removeEventListener('hashchange',update)
  },[])
  useEffect(()=>{
    window.scrollTo(0,0)
    if(pendingFocus.current&&page==='genie'){document.getElementById('chat-input')?.focus();pendingFocus.current=false}
  },[page])
  function navigate(next){
    if(page===next)return
    window.location.hash=next
    setPage(next)
  }
  function draft(v){
    setText(v)
    if(page==='genie')document.getElementById('chat-input')?.focus()
    else {pendingFocus.current=true;navigate('genie')}
  }
  function submit(e){
    e.preventDefault()
    if(!text.trim()||g.busy)return
    if(!g.profile){queue(text);open();return}
    void g.sendChat(text);setText('')
  }
  useEffect(()=>{
    if(g.profile&&queued&&!prefs){void g.sendChat(queued);queue('');setText('')}
  },[g.profile,prefs,queued])
  useEffect(()=>{if(history.current)history.current.scrollTop=history.current.scrollHeight},[g.messages,page])
  const count=linesOf(g.cart).reduce((n,l)=>n+l.quantity,0)
  return <>
    <header className="app-header"><div className="topbar">
      <a className="brand" href="#browse" onClick={e=>{e.preventDefault();navigate('browse')}} aria-label="Twiggy Genie home">twiggy<span>genie</span></a>
      <Button id="profile-open" disabled={g.busy} onClick={open}><Icon name="location"/>{g.profile?.city??'Preferences'}</Button>
      {g.profile&&<button id="signout" disabled={g.busy} className="link" onClick={()=>{setText('');void g.signOut()}}>Sign out</button>}
      <Button id="bag" onClick={()=>navigate('basket')}><Icon name="basket"/><span>Basket</span><strong>{priceOf(g.cart)}</strong></Button>
    </div><Navigation page={page} navigate={navigate} count={count}/></header>
    <main className={`app-shell route-${page}`}>
      <div key={page} className="page-content min-w-0">
        {g.error&&!prefs&&<p className="global-alert" role="alert">{g.error}</p>}
        {page==='browse'&&<Storefront g={g} open={open} ask={draft}/>}
        {page==='genie'&&<>
          <section className="concierge">
            <span className="eyebrow"><Icon name="genie"/> Your food concierge</span>
            <h1>What are you craving?</h1>
            <form id="chat-form" onSubmit={submit}>
              <GlassInput size="lg" id="chat-input" aria-label="Message Genie" placeholder="Ask for a dish." clearLabel="Clear request" value={text} onValueChange={setText} disabled={g.busy} className="w-full min-w-0 bg-white/90 text-stone-950"/>
              <GlassButton id="send" size="lg" type="submit" disabled={g.busy} material="tinted" className="bg-[#143d2f] text-white">{g.busy?"Wait":"Ask"}</GlassButton>
            </form>
            <VoiceControls draft={draft} busy={g.busy} lastReply={g.messages.filter(m=>m.kind==="genie").at(-1)?.text}/>
            {!g.messages.length&&<div id="quick"><div className="quick-row">{choices.map(c=><button key={c} onClick={()=>draft(c)}>{c}</button>)}{g.orders.some(o=>o.status==='DELIVERED')&&<button onClick={()=>draft('my usual')}>My usual</button>}</div><div className="quick-row quick-context"><button onClick={()=>draft('Mujhe spicy dosa chahiye 300 rupaye se kam, 30 min mein, moongfali nahi, veg hoon')}>Try Hinglish</button><button onClick={()=>draft('Suggest something for now')}>Time of day</button><button onClick={()=>draft('Suggest something for the current weather')}>Current weather</button></div></div>}
          </section>
          <div id="messages" ref={history} role="log">{g.messages.map(m=><p key={m.id} className={m.kind}>{m.text}{m.kind==="genie"&&m.text.includes("Weather: Open-Meteo.")&&<small> <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather source</a></small>}</p>)}</div>
          {g.trace.length>0&&<details id="trace" open><summary>Tool activity</summary>{g.trace.map(t=><span key={t.id}>{t.name} {t.detail}</span>)}</details>}
          {g.options.map(o=><button className="option" key={o.dish_id} disabled={g.busy} onClick={()=>g.sendChat("add "+o.dish_id)}><span>{o.name}</span><small>{o.eta_minutes} min</small><strong>{money(o.price)}</strong></button>)}
          <div className="chat-footer"><span>Prefer to choose yourself?</span><Button onClick={()=>navigate('browse')}>Browse the menu <Icon name="arrow"/></Button></div>
        </>}
        {page==='basket'&&<><div className="page-heading"><div><span className="eyebrow">Checkout</span><h1>Review your basket.</h1></div><Button onClick={()=>navigate('browse')}>Add dishes</Button></div><div className="basket-panel"><Basket g={g} open={open} navigate={navigate} expanded/></div>{g.cartNotice&&<p className="cart-notice" role="status"><Icon name="check"/>{g.cartNotice}</p>}</>}
        {page==='orders'&&<OrderPage g={g} navigate={navigate}/>}
      </div>
      {['genie','basket'].includes(page)&&<div className="side min-w-0">
        {page==='genie'&&<div className="basket-panel"><Basket g={g} open={open} navigate={navigate}/>{g.cartNotice&&<p className="cart-notice inset" role="status"><Icon name="check"/>{g.cartNotice}</p>}</div>}
        {page==='basket'&&g.profile&&<GroupHost key={g.profile.id} g={g}/>}
        {page==='genie'&&<Button onClick={()=>navigate('basket')}>Order together <Icon name="arrow"/></Button>}
        <Button popoverTarget="ordering-guide">How ordering works</Button>
        <div popover="auto" id="ordering-guide"><section className="guide-content"><strong>You choose when to order</strong><p>Check the basket, then confirm the preview. Orders over ₹2,000 need a second yes. You can decline and keep editing.</p></section></div>
      </div>}
    </main>
    {prefs&&<Preferences g={g} close={saved=>{if(saved!==true)queue('');setPrefs(false)}}/>}
    {g.preview&&<Review g={g}/>}
    <GlassToaster optics={{frame:false}}/>
  </>
}
const groupToken=window.location.hash.match(/^#group=([A-Za-z0-9_-]{43})$/)?.[1]
createRoot(document.getElementById('root')).render(<GlassSurfaceProvider surface="liquid">{groupToken?<GroupGuest token={groupToken}/>:<App/>}</GlassSurfaceProvider>)
