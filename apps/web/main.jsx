/* global document, FormData, window */
import {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {GlassButton} from '@/components/liquid-glass/glass-button'
import {Button} from './ui'
import {GlassSurfaceProvider} from '@/components/liquid-glass/glass-surface'
import {GlassLayer} from '@/components/liquid-glass/glass-layer'
import {GlassDialog, GlassDialogContent, GlassDialogTitle, GlassDialogDescription, GlassDialogFooter, GlassDialogClose} from '@/components/liquid-glass/glass-dialog'
import {GlassToaster, toast} from '@/components/liquid-glass/glass-toast'
import {useGenie} from './useGenie'
import {GroupHost,GroupGuest} from './groups'
import {Icon,Navigation,Storefront,OrderPage} from './storefront'
import './style.css'
import './experience.css'

const money=n=>'₹'+Number(n??0).toLocaleString('en-IN')
const cities=['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune']
const diets={veg:'Vegetarian',jain:'Jain',eggetarian:'Eggetarian',nonveg:'Non-vegetarian'}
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
  return <aside id="basket" className={expanded?'basket-expanded':'basket-compact'} tabIndex={-1}>
    <div className="basket-title row"><h2>{expanded?'Items':'Your basket'}</h2><b id="basket-count" className={lines.length?"":"empty-count"}>{lines.reduce((n,l)=>n+l.quantity,0)}</b></div>
    {order&&<div className="order-inline"><div id="order-status" role="status"><span className="delivery-dot" aria-hidden="true"/>Order {order.status.toLowerCase().replaceAll('_',' ')}</div><button className="link" onClick={()=>navigate('orders')}>Track <Icon name="chevron"/></button></div>}
    <div id="cart-lines">{lines.length?lines.map(l=><div className="line" key={l.dish_id}>
      <div className="line-details"><strong>{nameOf(l)}</strong><small>{cart.restaurant} · {cart.eta_minutes} min</small></div>
      <div className="line-actions"><div className="cart-controls">
        <Button disabled={busy} aria-label={'Decrease '+nameOf(l)} onClick={()=>void g.changeCart(l.dish_id,l.quantity===1?'remove':'set',l.quantity-1)}>−</Button>
        <span aria-label={'Quantity '+l.quantity}>{l.quantity}</span>
        <Button disabled={busy} aria-label={'Increase '+nameOf(l)} onClick={()=>void g.changeCart(l.dish_id,'set',l.quantity+1)}>+</Button></div>
        <strong className="line-price">{money(l.line_total??l.price*l.quantity)}</strong></div></div>):<div className="empty-basket"><span className="empty-symbol"><Icon name="basket"/></span><strong>Your basket is empty.</strong>{expanded&&<Button onClick={()=>navigate('browse')}>Browse dishes</Button>}</div>}</div>
    <div className="basket-summary">
      <div className="row total"><span>Subtotal</span><strong id="cart-total">{priceOf(cart)}</strong></div>
      {lines.length>0&&<Button id="review" variant="primary" className="w-full" disabled={busy} onClick={()=>g.sendChat('preview')}>Review order <Icon name="arrow"/></Button>}
      {!expanded&&<button className="link basket-link" onClick={()=>navigate('basket')}>Open basket <Icon name="chevron"/></button>}
      <div className="basket-foot"><button className="link preferences-link" disabled={busy} onClick={open}>{g.profile?diets[g.profile.diet]+", "+money(g.profile.budget)+" budget":"Set city, diet and budget"}</button><small className="demo-disclaimer">Simulated orders only. No payment.</small></div>
    </div>
  </aside>
}

function Review({g}){
  const p=g.preview
  function answer(text){if(!g.busy)void g.sendChat(text)}
  return <GlassDialog open onOpenChange={v=>{if(!v)answer('no')}}>
    <GlassDialogContent id="preview" className="review-pane" optics={{frame:false}}>
      <GlassDialogTitle>{p.challenge?'Approve this amount again?':'Review your order'}</GlassDialogTitle>
      <GlassDialogDescription><span>{p.restaurant}</span><span>{p.eta_minutes} min</span><span>Simulated order</span></GlassDialogDescription>
      <div className="review-lines min-h-0 overflow-auto">{linesOf(p).map(l=><p key={l.dish_id}><span className="review-quantity">{l.quantity} ×</span> {nameOf(l)}</p>)}<div className="row review-total"><span>Total</span><strong>{priceOf(p)}</strong></div></div>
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
  const [language,setLanguage]=useState(()=>{
    try{const saved=window.sessionStorage.getItem('twiggy-voice-language');if(saved==='en-IN'||saved==='hi-IN')return saved}catch{ /* optional preference */ }
    return /^hi(?:-|$)/i.test(window.navigator.language)?'hi-IN':'en-IN'
  })
  const voiceLocale=language==='hi-IN'?'Hindi':'English'
  const [status,setStatus]=useState('')
  const [voiceError,setVoiceError]=useState(false)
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
    setVoiceError(false)
    if(speaking){window.speechSynthesis.cancel();setSpeaking(false)}
    const rec=new Speech()
    rec.lang=language;rec.continuous=false;rec.interimResults=false;rec.maxAlternatives=1
    rec.onresult=e=>{
      const transcript=e.results[e.resultIndex]?.[0]?.transcript
      if(!alive.current||current.current!==rec||!transcript)return
      draft(transcript.slice(0,600))
      setStatus('Transcript ready. Edit or send when ready.')
    }
    rec.onerror=()=>{if(alive.current&&current.current===rec){setVoiceError(true);setStatus('Speech unavailable. Try typing instead.')}}
    rec.onend=()=>{if(alive.current&&current.current===rec){current.current=null;setListening(false)}}
    try{current.current=rec;rec.start();setListening(true);setStatus('Listening in '+voiceLocale+'. Tap Stop to finish.')}
    catch{current.current=null;setListening(false);setVoiceError(true);setStatus('Microphone unavailable. Try typing instead.')}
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
      {Speech?<><Button type="button" id="voice-input" glass disabled={busy} aria-pressed={listening} title={'Dictate a draft in '+voiceLocale+' using browser speech'} onClick={record}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6"/></svg>{listening?'Stop':'Speak'}</Button>
      <select aria-label="Speech language" title="Choose the language before speaking" value={language} disabled={listening||busy} onChange={e=>{const value=e.target.value;setLanguage(value);try{window.sessionStorage.setItem('twiggy-voice-language',value)}catch{ /* optional preference */ }}}><option value="en-IN">Voice: English</option><option value="hi-IN">Voice: Hindi</option></select></>:<small>Voice input unavailable here. Type instead.</small>}
      {canSpeak&&lastReply&&<Button type="button" id="voice-output" glass disabled={busy||listening} aria-pressed={speaking} onClick={speak}>{speaking?'Stop reading':'Read reply'}</Button>}
    </div>
    <small role="status" className={voiceError?'voice-error':'sr-only'}>{status}</small>
  </div>
}

const toolLabels={
  'Genie is thinking':'Preparing your request',
  search_restaurants:'Finding compatible restaurants',
  get_menu:'Checking the menu',
  view_cart:'Checking your basket',
  add_to_cart:'Updating the basket',
  preview_order:'Preparing your review',
  place_order:'Confirming the simulated order',
  track_order:'Checking delivery status',
  cancel_order:'Cancelling your order',
}
function Trace({trace,busy}){
  if(!trace.length)return null
  const latest=toolLabels[trace.at(-1)?.name]??'Checking your request'
  return <details id="trace" className="agent-activity">
    <summary><span className={busy?'activity-dot live':'activity-dot'} aria-hidden="true"/><span>{busy?latest:'Activity · '+trace.length+' step'+(trace.length===1?'':'s')}</span><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m6 9 6 6 6-6"/></svg></summary>
    <div className="activity-steps">{trace.map(t=><div className="activity-step" key={t.id}><Icon name="check"/><div><strong>{toolLabels[t.name]??t.name}</strong><small><code>{t.name}</code>{t.detail?' · '+t.detail:''}</small></div></div>)}</div>
  </details>
}
function GenieMark({large=false}){
  return <span className={large?'genie-mark large':'genie-mark'} aria-hidden="true">
    <svg viewBox="0 0 44 44" fill="none"><path d="M22 4c.8 11.6 6.4 17.4 18 18-11.6.6-17.2 6.4-18 18-.8-11.6-6.4-17.4-18-18C15.6 21.4 21.2 15.6 22 4Z" fill="currentColor"/><path d="M35 4v8M31 8h8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"/></svg>
  </span>
}
function ChatExperience({g,text,setText,draft,submit,history,navigate,open}){
  const input=useRef(null)
  const hasMessages=g.messages.some(m=>m.kind!=='notice')
  const visibleMessages=hasMessages?g.messages:g.messages.filter(m=>m.kind==='notice').slice(-1)
  useEffect(()=>{
    const e=input.current
    if(!e)return
    e.style.height='auto'
    e.style.height=Math.min(e.scrollHeight,112)+'px'
  },[text])
  const promptRows=[
    ['Spicy under \u20b9300','Find me a spicy dish under 300, no peanuts, vegetarian'],
    ['Lunch in 30 min','Find a vegetarian lunch in 30 minutes'],
    ['Jain lunch','Find a Jain lunch under 400'],
    ['Try Hinglish','Mujhe spicy dosa chahiye 300 rupaye se kam, 30 min mein, moongfali nahi, veg hoon'],
    ['Time of day','Suggest something for now'],
    ['Current weather','Suggest something for the current weather'],
    ...(g.orders.some(o=>o.status==='DELIVERED')?[['My usual','my usual']]:[])
  ]
  return <section className={`genie-chat ${hasMessages?'has-messages':'empty-chat'}`} aria-label="Genie AI chat">
    <div className="genie-toolbar"><div className="genie-identity"><GenieMark/><div><strong>Genie</strong><small>{g.profile?'Food concierge · '+g.profile.city:'Your food concierge'}</small></div></div><button className="mini-cart" onClick={()=>navigate('basket')} aria-label={'Open basket, '+priceOf(g.cart)}><Icon name="basket"/><strong>{priceOf(g.cart)}</strong></button></div>
    <div className="genie-scroll" ref={history}>
      {!hasMessages&&<div className="genie-welcome">
        <GenieMark large/>
        <h1>What are you craving?</h1>
        <p>Tell me what sounds good. I'll find dishes that fit your taste, budget and delivery time.</p>
        <div id="quick" className="genie-suggestions" aria-label="Try a request">{promptRows.map(([label,prompt])=><button type="button" key={label} onClick={()=>draft(prompt)}>{label}<Icon name="arrow"/></button>)}</div>
      </div>}
      <div id="messages" role="log" aria-label="Conversation">{visibleMessages.map(m=>m.kind==='you'?<article key={m.id} className="chat-turn human-turn"><span className="sr-only">You</span><p className="you">{m.text}</p></article>:m.kind==='notice'?<p className="notice" key={m.id}><Icon name="check"/>{m.text}</p>:<article key={m.id} className="chat-turn assistant-turn"><div className="assistant-identity"><GenieMark/><span>Genie</span></div><p className="genie">{m.text}{m.text.includes("Weather: Open-Meteo.")&&<small><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather source</a></small>}</p></article>)}</div>
      <Trace trace={g.trace} busy={g.busy}/>
      {g.options.length>0&&<div className="chat-options" aria-label="Suggested dishes">{g.options.map(o=><button className="option" key={o.dish_id} disabled={g.busy} onClick={()=>g.sendChat(o.request_text??("add "+o.dish_id))}><span>{o.name}</span><small>{o.eta_minutes} min</small><strong>{money(o.price)} <span aria-hidden="true">+</span></strong></button>)}</div>}
    </div>
    <div className="genie-composer-zone"><form id="chat-form" className="genie-composer" onSubmit={submit} data-glass-host="">
      <GlassLayer surface="liquid" tint={.84} blur={13} optics={{rimShine:.7,borderAlpha:.3}} swell={false} pull={false}/>
      <div className="composer-field"><textarea ref={input} id="chat-input" rows="1" maxLength={600} aria-label="Message Genie" placeholder="Message Genie..." value={text} onChange={e=>setText(e.target.value)} disabled={g.busy} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(!g.busy)e.currentTarget.form.requestSubmit()}}}/>{text&&!g.busy&&<button type="button" className="clear-draft" aria-label="Clear request" onClick={()=>{setText('');input.current?.focus()}}>×</button>}</div>
      <div className="composer-toolbar">
        <VoiceControls draft={draft} busy={g.busy} lastReply={g.messages.filter(m=>m.kind==="genie").at(-1)?.text}/>
        <GlassButton id="send" size="lg" type="submit" disabled={g.busy||!text.trim()} material="tinted" className="send-glass bg-[#143d2f] text-white !rounded-full" pull={false}><span>{g.busy?"Wait":"Ask"}</span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></GlassButton>
      </div>
    </form><div className="composer-caption"><span>Nothing is ordered until you confirm.</span>{!g.profile&&<button className="link" onClick={open}>Set preferences</button>}</div></div>
  </section>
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
  useEffect(()=>{if(history.current)history.current.scrollTop=g.messages.some(m=>m.kind!=='notice')?history.current.scrollHeight:0},[g.messages,g.trace,g.options,page])
  useEffect(()=>{
    const header=document.querySelector('.app-header')
    const measure=()=>{if(header)document.documentElement.style.setProperty('--twiggy-header',header.getBoundingClientRect().height+'px')}
    measure();const observer=window.ResizeObserver?new window.ResizeObserver(measure):null;if(header)observer?.observe(header)
    return ()=>observer?.disconnect()
  },[])
  const count=linesOf(g.cart).reduce((n,l)=>n+l.quantity,0)
  return <>
    <header className="app-header"><div className="topbar">
      <a className="brand" href="#browse" onClick={e=>{e.preventDefault();navigate('browse')}} aria-label="Twiggy Genie home">twiggy<span>genie</span></a>
      <Navigation page={page} navigate={navigate} count={count}/><div className="header-actions"><Button id="profile-open" glass disabled={g.busy} onClick={open}><Icon name="location"/>{g.profile?.city??'Preferences'}</Button>
      {g.profile&&<button id="signout" disabled={g.busy} className="link" aria-label="Sign out" title="Sign out" onClick={()=>{setText('');void g.signOut()}}><Icon name="logout"/><span>Sign out</span></button>}
      <Button id="bag" glass onClick={()=>navigate('basket')}><Icon name="basket"/><span>Basket</span><strong>{priceOf(g.cart)}</strong></Button>
    </div></div></header>
    <main className={`app-shell route-${page}`}>
      <div key={page} id="page-view" role="tabpanel" aria-labelledby={'nav-'+page} className="page-content min-w-0">
        {g.error&&!prefs&&<p className="global-alert" role="alert">{g.error}</p>}
        {page==='browse'&&<Storefront g={g} open={open} ask={draft}/>}
        {page==='genie'&&<ChatExperience g={g} text={text} setText={setText} draft={draft} submit={submit} history={history} navigate={navigate} open={open}/>}
        {page==='basket'&&<><div className="page-heading"><div><span className="eyebrow">Checkout</span><h1>Your basket</h1></div><Button className="quiet-action" onClick={()=>navigate('browse')}>Add dishes <Icon name="chevron"/></Button></div><div className="basket-panel"><Basket g={g} open={open} navigate={navigate} expanded/></div>{g.cartNotice&&<p className="cart-notice" role="status"><Icon name="check"/>{g.cartNotice}</p>}</>}
        {page==='orders'&&<OrderPage g={g} navigate={navigate}/>}
      </div>
      {['genie','basket'].includes(page)&&<div className="side min-w-0">
        {page==='genie'&&<div className="basket-panel"><Basket g={g} open={open} navigate={navigate}/>{g.cartNotice&&<p className="cart-notice inset" role="status"><Icon name="check"/>{g.cartNotice}</p>}</div>}
        {page==='basket'&&g.profile&&<GroupHost key={g.profile.id} g={g}/>}
        {page==='genie'&&<Button className="quiet-action" onClick={()=>navigate('basket')}>Order together <Icon name="arrow"/></Button>}
        <Button className="quiet-action" popoverTarget="ordering-guide">How ordering works</Button>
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
