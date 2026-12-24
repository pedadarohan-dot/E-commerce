/* global fetch, sessionStorage, window, crypto, navigator */
import {useEffect,useRef,useState} from 'react'
import {GlassButton as Button} from '@/components/liquid-glass/glass-button'
const money=v=>'INR '+Number(v??0).toLocaleString('en-IN')
const diets={nonveg:'No dietary restriction',eggetarian:'Eggetarian',veg:'Vegetarian',jain:'Jain'}
const allergens=['peanut','egg','tree_nut','dairy','gluten','shellfish','soy']
async function request(path,body,host=false){
  const token=host?sessionStorage.getItem('twiggy-demo-token'):null
  const response=await fetch('/api/groups'+path,{
    credentials:host?'same-origin':'omit',
    method:body===undefined?'GET':'POST',
    headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  })
  if(response.status===204)return null
  const data=await response.json().catch(()=>null)
  if(!response.ok)throw new Error(data?.message??'Group unavailable. Please try again.')
  return data
}
function savedGroup(id){
  try{const value=JSON.parse(sessionStorage.getItem("twiggy-group:"+id)||"null");return value&&/^[a-f0-9-]{36}$/i.test(value.id)&&/^[A-Za-z0-9_-]{43}$/.test(value.token)?value:null}catch{return null}
}
export function GroupHost({g}){
  const [expanded,setExpanded]=useState(()=>Boolean(savedGroup(g.profile.id)))
  const [selected,setSelected]=useState('')
  const [budget,setBudget]=useState(String(g.profile.budget))
  const [group,setGroup]=useState(()=>savedGroup(g.profile.id))
  const [summary,setSummary]=useState(null)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  useEffect(()=>{
    const key="twiggy-group:"+g.profile.id
    if(group)sessionStorage.setItem(key,JSON.stringify(group))
    else sessionStorage.removeItem(key)
  },[group,g.profile.id])
  const restaurants=g.catalogue.restaurants??[]
  const link=group?window.location.origin+'/#group='+group.token:''
  const disabled=busy||g.busy||Boolean(g.preview)
  async function run(work){
    setBusy(true);setNotice('')
    try{await work()}catch(error){setNotice(error.message)}finally{setBusy(false)}
  }
  async function refresh(){const data=await request('/'+group.id,undefined,true);setSummary(data)}
  async function copy(){
    try{await navigator.clipboard.writeText(link);setNotice('Link copied. Share it only with your group.')}
    catch{setNotice('Select and copy the invite link above.')}
  }
  return <section className="group-panel">
    <button type="button" className="group-heading" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><span><strong>Order together</strong><small>One restaurant, one shared budget</small></span><span aria-hidden="true">{expanded?'−':'+'}</span></button>
    {expanded&&<div className="group-content">
      {!group?<form onSubmit={e=>{e.preventDefault();void run(async()=>{
        const result=await request('',{restaurant_id:selected,budget:Number(budget)},true)
        setGroup(result);setSummary({items:[],total:0,budget:Number(budget)});setNotice('Invite ready. Friends can add compatible items for 12 hours.')
      })}}>
        <label>Restaurant<select value={selected} required onChange={e=>setSelected(e.target.value)}><option value="">Choose a restaurant</option>{restaurants.filter(r=>r.is_open).map(r=><option key={r.restaurant_id} value={r.restaurant_id}>{r.name}</option>)}</select></label>
        <label>Shared budget (INR)<input type="number" required min="1" step=".01" max={g.profile.budget} value={budget} onChange={e=>setBudget(e.target.value)}/></label>
        <small>Every item respects the strictest group diet and combined exclusions. The host alone can import and confirm.</small>
        <Button type="submit" disabled={disabled||!selected}>Create invite</Button>
      </form>:<>
        <label>Private invite link<input readOnly value={link} onFocus={e=>e.target.select()}/></label>
        <div className="group-row"><Button disabled={busy} onClick={copy}>Copy link</Button><Button disabled={busy} onClick={()=>void run(refresh)}>Refresh group</Button></div>
        <h3>Shared basket</h3>
        {summary?.items?.length?<ul>{summary.items.map((l,index)=><li key={index}>{l.quantity} x {l.name} <span>{money(l.price*l.quantity)}</span></li>)}</ul>:<p>Waiting for friends to add dishes.</p>}
        <div className="row"><span>Total</span><strong>{money(summary?.total)} / {money(summary?.budget)}</strong></div>
        {g.cart.lines?.length>0&&<small>Empty your personal basket before importing this group.</small>}
        <Button disabled={disabled||!summary?.items?.length||g.cart.lines?.length>0} onClick={()=>void run(async()=>{
          await request('/'+group.id+'/import',{},true)
          setGroup(null);setSummary(null);await g.refreshCart()
          setNotice('Group added to your basket. Review and explicitly confirm when ready.')
        })}>Import shared basket</Button>
        <button className="link" disabled={busy} onClick={()=>void run(async()=>{await request('/'+group.id+'/close',{},true);setGroup(null);setSummary(null);setNotice('Invite closed.')})}>Close invite</button>
      </>}
      <p role="status">{notice}</p>
    </div>}
  </section>
}
export function GroupGuest({token}){
  const [diet,setDiet]=useState('veg'),[avoid,setAvoid]=useState([])
  const [menu,setMenu]=useState(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
  const pending=useRef(null)
  const run=async work=>{setBusy(true);setNotice('');try{await work()}catch(error){setNotice(error.message)}finally{setBusy(false)}}
  const load=async()=>{setMenu(await request('/guest/menu',{token,diet,allergens:avoid}))}
  useEffect(()=>{setMenu(null);pending.current=null},[diet,avoid])
  return <main className="group-guest">
    <section className="group-panel group-guest-card">
      <div className="brand">Twiggy <i>Genie</i></div>
      <h1>Join the table.</h1>
      <p>Choose something for the shared order. The host reviews the basket and places the simulated order.</p>
      <label>Your diet<select value={diet} onChange={e=>setDiet(e.target.value)} disabled={busy}>{Object.entries(diets).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <fieldset disabled={busy}><legend>Exclude allergens</legend>{allergens.map(a=><label className="group-check" key={a}><input type="checkbox" checked={avoid.includes(a)} onChange={e=>setAvoid(v=>e.target.checked?[...v,a]:v.filter(x=>x!==a))}/>{a.replace('_',' ')}</label>)}</fieldset>
      <small>Your selected dietary rules are shared with the host. Every item must respect the strictest diet and combined exclusions. Food metadata cannot guarantee protection from cross-contact.</small>
      <Button disabled={busy} onClick={()=>void run(load)}>{busy?'Checking...':'See compatible dishes'}</Button>
      {menu&&<><h2>{menu.restaurant}</h2><p>{menu.city} · {money(menu.remaining)} remaining</p><small>{menu.note}</small><ul className="group-menu">{menu.items.map(d=><li key={d.dish_id}><span><strong>{d.name}</strong><small>{money(d.price)}</small></span><Button disabled={busy} onClick={()=>void run(async()=>{
        if(pending.current?.dish_id!==d.dish_id)pending.current={dish_id:d.dish_id,quantity:1,request_id:crypto.randomUUID()}
        await request('/guest/add',{token,diet,allergens:avoid,...pending.current})
        pending.current=null;setNotice('Added to the shared basket. No order has been placed.');await load()
      })}>Add</Button></li>)}</ul>{!menu.items.length&&<p>No compatible items are available at this budget.</p>}</>}
      <p role="status">{notice}</p>
      <a href="/">Back to Genie</a>
    </section>
  </main>
}
