import {useState} from 'react'
import {Button} from './ui'
import {groupOffers} from './catalogue-view.mjs'
import {GlassLayer} from '@/components/liquid-glass/glass-layer'
import {GlassLens} from '@/components/liquid-glass/glass-lens'
import {GlassDialog,GlassDialogTrigger,GlassDialogContent,GlassDialogTitle,GlassDialogDescription,GlassDialogClose} from '@/components/liquid-glass/glass-dialog'

const money=n=>'\u20b9'+Number(n??0).toLocaleString('en-IN')
const diets={veg:'Vegetarian',jain:'Jain',eggetarian:'Eggetarian',nonveg:'Non-vegetarian'}
const cuisines=['South Indian','North Indian','Chinese','Biryani','Desserts','Healthy','Street Food','Seafood']
const steps=[['PLACED','Order placed','Your request is confirmed.'],['ACCEPTED','Accepted','The restaurant accepted your order.'],['PREPARING','Preparing','Your meal is being prepared.'],['OUT_FOR_DELIVERY','Out for delivery','Your delivery is on its way.'],['DELIVERED','Delivered','Enjoy your meal!']]

export function Icon({name}){
  const paths={
    browse:<><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
    genie:<><path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5H5l1.5-3A8.5 8.5 0 1 1 20.5 11.5Z"/><path d="M9 11h6M12 8v6"/></>,
    basket:<><path d="M3 8h18l-2 12H5L3 8ZM8 8l4-5 4 5"/><path d="M9 12v4m6-4v4"/></>,
    orders:<><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h3"/></>,
    search:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
    location:<><path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/></>,
    arrow:<path d="M4 12h16m-6-6 6 6-6 6"/>,
    check:<path d="m5 12 4 4L19 6"/>,
    chevron:<path d="m9 5 7 7-7 7"/>,
    logout:<><path d="M10 4H5v16h5M10 12h10m-4-4 4 4-4 4"/></>,
    close:<path d="m6 6 12 12M18 6 6 18"/>,
    history:<><path d="M4 11a8 8 0 1 1 2.4 6M4 5v6h6M12 8v5l3 2"/></>,
    back:<path d="M20 12H4m6-6-6 6 6 6"/>,
  }
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}
const routes=[['browse','Browse'],['genie','Genie'],['basket','Basket'],['orders','Orders']]
export function Navigation({page,navigate,count}){
  function key(e,index){
    let next
    if(e.key==='ArrowRight'||e.key==='ArrowDown')next=(index+1)%routes.length
    else if(e.key==='ArrowLeft'||e.key==='ArrowUp')next=(index+routes.length-1)%routes.length
    else if(e.key==='Home')next=0
    else if(e.key==='End')next=routes.length-1
    else return
    e.preventDefault()
    const id=routes[next][0]
    navigate(id)
    e.currentTarget.parentElement.querySelector('#nav-'+id)?.focus()
  }
  return <nav className="store-nav" aria-label="Main navigation">
    <div className="glass-nav-track" role="tablist" aria-label="Twiggy views" data-glass-host="">
      <GlassLayer surface="liquid" material="clear" tint={.78} blur={8} optics={{rimShine:.7,borderAlpha:.24}} swell={false} pull={false}/>
      <GlassLens value={page} surface="liquid"/>
      {routes.map(([id,label],i)=>{
        const active=page===id
        return <a key={id} id={'nav-'+id} href={'#'+id} role="tab" aria-selected={active} aria-current={active?'page':undefined} aria-controls="page-view" tabIndex={active?0:-1} className={active?'active':''} onClick={e=>{e.preventDefault();navigate(id)}} onKeyDown={e=>key(e,i)}>
          {active&&<span className="nav-highlight" data-glass-highlight="" aria-hidden="true"/>}
          <span className="nav-label"><Icon name={id}/><span>{label}</span></span>
          {id==='basket'&&count>0&&<b key={count} className="nav-badge" aria-label={count+' items'}>{count}</b>}
        </a>
      })}
    </div>
  </nav>
}
function OfferPicker({group,selected,onChoose}){
  return <GlassDialog>
    <GlassDialogTrigger asChild>
      <button type="button" className="offer-trigger" aria-label={'Compare '+group.offers.length+' offers for '+group.name}>
        <span className="offer-source">{selected.restaurant}</span><span className="offer-link">{group.offers.length} offers <Icon name="chevron"/></span>
      </button>
    </GlassDialogTrigger>
    <GlassDialogContent className="offer-sheet" dim={.38} tint={.94} blur={16} optics={{frame:false,borderAlpha:.25,rimShine:.65}}>
      <div className="offer-sheet-header">
        <div><GlassDialogTitle>{group.name}</GlassDialogTitle><GlassDialogDescription>{group.offers.length} available offers</GlassDialogDescription></div>
        <GlassDialogClose className="offer-close" aria-label="Close offer comparison"><Icon name="close"/></GlassDialogClose>
      </div>
      <div className="offer-list" aria-label="Available offers">
        {group.offers.map(o=><GlassDialogClose key={o.dish_id} data-offer-id={o.dish_id} aria-pressed={selected.dish_id===o.dish_id} className={'offer-row'+(selected.dish_id===o.dish_id?' selected':'')} onClick={()=>onChoose(o.dish_id)}>
          <span className="offer-radio" aria-hidden="true">{selected.dish_id===o.dish_id&&<Icon name="check"/>}</span>
          <span className="offer-info"><strong>{o.restaurant}</strong><small>{o.rating.toFixed(1)} ★ · {o.eta_minutes} min · Spice {o.spice_level}/5</small><small>{o.veg_type==='veg'?'Vegetarian':o.veg_type==='egg'?'Contains egg':'Non-veg'} · {o.allergens?.length?'Allergens: '+o.allergens.join(', '):'No allergens listed'}</small></span>
          <span className="offer-price">{money(o.price)}</span>
        </GlassDialogClose>)}
      </div>
    </GlassDialogContent>
  </GlassDialog>
}
function DishCard({group,g,index}){
  const [offerId,setOfferId]=useState('')
  const d=group.offers.find(o=>o.dish_id===offerId)??group.offers[0]
  const diet=d.veg_type==='veg'?'Vegetarian':d.veg_type==='egg'?'Contains egg':'Non-veg'
  return <article style={{'--i':index%12}} className="product-card" data-dish-key={group.key} data-selected-offer={d.dish_id} data-offer-count={group.offers.length}>
    <div className="product-body">
      <div className="dish-heading"><h3>{group.name}</h3><span className="dish-rating" aria-label={d.rating.toFixed(1)+' out of 5'}><span aria-hidden="true">★</span> {d.rating.toFixed(1)}</span></div>
      <div className="product-meta"><span className={'diet-mark '+d.veg_type} aria-hidden="true"/>{diet}<span className="meta-divider"/> {d.eta_minutes} min</div>
      {group.offers.length>1?<OfferPicker group={group} selected={d} onChoose={setOfferId}/>:<small className="dish-restaurant">{d.restaurant} · {d.cuisine}</small>}
      <div className="dish-details"><small>Spice {d.spice_level}/5</small><small>{d.allergens?.length?'Allergens: '+d.allergens.join(', '):'No allergens listed'}</small></div>
      <div className="product-footer"><strong>{money(d.price)}</strong><Button className="dish add-product" aria-label={'Add '+group.name} disabled={g.busy} onClick={()=>void g.changeCart(d.dish_id,'add',1)}>Add <span aria-hidden="true">+</span></Button></div>
    </div>
  </article>
}

export function Storefront({g,open,ask}){
  const [query,setQuery]=useState('')
  const [restaurant,setRestaurant]=useState('')
  const [visible,setVisible]=useState(12)
  const [sort,setSort]=useState('recommended')
  const {profile:p,filters:f,catalogue:c}=g
  const all=c.restaurants??[]
  const q=query.trim().toLowerCase()
  const matches=all.filter(r=>!q||r.name.toLowerCase().includes(q)||r.cuisine.toLowerCase().includes(q)||r.dishes.some(d=>d.name.toLowerCase().includes(q)))
  const active=all.find(r=>r.restaurant_id===restaurant)
  const rows=(active?[active]:matches).flatMap(r=>r.dishes.filter(d=>d.eligible&&(!q||r.name.toLowerCase().includes(q)||r.cuisine.toLowerCase().includes(q)||d.name.toLowerCase().includes(q))).map(d=>({...d,restaurant:r.name,restaurant_id:r.restaurant_id,cuisine:r.cuisine})))
  const groups=groupOffers(rows,sort)
  const offerCount=groups.reduce((n,group)=>n+group.offers.length,0)
  const reset=()=>{g.setFilters({diet:'',cuisine:'',max_eta:'',max_price:'',min_rating:''});setQuery('');setRestaurant('');setVisible(12);setSort('recommended')}
  const apply=partial=>{g.setFilters(partial);setVisible(12);setRestaurant('')}
  const pick=id=>{setRestaurant(id);setQuery('');setVisible(12)}
  const clearQuery=()=>{setQuery('');setVisible(12)}
  return <div className="storefront">
    <section className="store-intro"><div className="store-hero-copy"><span className="eyebrow"><Icon name="location"/>{p?'Delivering in '+p.city:'Explore Twiggy'}</span><h1>{p?'Food near you.':'Find your next favorite.'}</h1><p>{p?'Find something delicious within your preferences.':'Discover restaurants or ask Genie to find your meal.'}</p>{p&&<small className="profile-chip">{diets[p.diet]} · {money(p.budget)} budget{p.allergens?.length?' · Excludes '+p.allergens.join(', '):''}</small>}</div><div className="store-actions"><Button variant="primary" onClick={()=>ask('')}><Icon name="genie"/> Ask Genie <Icon name="arrow"/></Button>{g.orders?.some(o=>o.status==='DELIVERED')&&<Button className="usual-action" onClick={()=>ask('my usual')}><Icon name="history"/> My usual</Button>}</div></section>
    {!p?<section className="store-empty guest-welcome"><h2>Make your menu yours</h2><p>Choose your city, dietary preferences, allergens and budget to browse the real catalogue.</p><Button variant="primary" onClick={open}>Set preferences / sign in</Button><div className="quick-suggestions">{[['dosa','Masala dosa','Find masala dosa under 400'],['rice','Rice bowls','Find lemon rice in 45 minutes'],['sweet','Something sweet','Find gulab jamun under 250']].map(([art,label,prompt])=><Button key={art} onClick={()=>ask(prompt)}><img src={'/art/'+art+'.svg'} alt=""/>{label}</Button>)}</div></section>:<>
      <section className="browse-controls"><label className="search-box"><Icon name="search"/><input aria-label="Search dishes or restaurants" placeholder="Search dishes or restaurants" value={query} onChange={e=>{setQuery(e.target.value);setVisible(12);setRestaurant('')}}/>{query&&<button type="button" className="link" onClick={clearQuery}>Clear</button>}</label>
        <div id="filters" className="filter-row">
          <select aria-label="Price per dish" value={f.max_price||''} onChange={e=>apply({max_price:e.target.value})}><option value="">Any price</option><option value="300">Under 300</option><option value="500">Under 500</option></select>
          <select id="cuisine" aria-label="Cuisine" value={f.cuisine} onChange={e=>apply({cuisine:e.target.value})}><option value="">All cuisines</option>{cuisines.map(v=><option key={v}>{v}</option>)}</select>
          <select aria-label="Diet" value={f.diet} onChange={e=>apply({diet:e.target.value})}><option value="">My diet</option>{Object.entries(diets).slice(0,3).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
          <select aria-label="Delivery time" value={f.max_eta} onChange={e=>apply({max_eta:e.target.value})}><option value="">Any ETA</option>{[20,30,45].map(t=><option value={t} key={t}>{t} min</option>)}</select>
          <select aria-label="Minimum restaurant rating" value={f.min_rating||''} onChange={e=>apply({min_rating:e.target.value})}><option value="">Any rating</option><option value="4">4+ rating</option><option value="4.5">4.5+ rating</option></select>
          <Button onClick={reset}>Reset</Button>
        </div>
      </section>
      {g.cartNotice&&<p className="cart-notice" role="status"><Icon name="check"/>{g.cartNotice}</p>}
      {c.loading?<section className="store-loading" aria-live="polite" aria-label="Loading restaurants">{[0,1,2].map(i=><div className="skeleton" key={i}/>)}</section>:c.error?<section className="store-empty"><p role="alert">{c.error}</p><Button onClick={()=>g.refreshCatalogue()}>Try again</Button></section>:<>
        {!active&&matches.length>0&&<section className="restaurant-section"><div className="section-heading"><div><h2>Restaurants near you</h2><small>{matches.length} matching restaurants</small></div></div><div className="restaurant-list" aria-label="Matching restaurants">{matches.map(r=><button key={r.restaurant_id} className="restaurant-card" onClick={()=>pick(r.restaurant_id)}><span className="restaurant-mark" aria-hidden="true">{r.name.slice(0,1)}</span><span><strong>{r.name}</strong><small>{r.cuisine} · {r.rating.toFixed(1)} rating</small><small>{Math.min(...r.dishes.map(d=>d.eta_minutes))} min from · {r.dishes.length} dishes</small></span><Icon name="arrow"/></button>)}</div></section>}
        {active&&<div className="restaurant-selected"><button className="link" onClick={()=>{setRestaurant('');setVisible(12)}}><Icon name="back"/> All restaurants</button><h2>{active.name}</h2><small>{active.cuisine} · {active.rating.toFixed(1)} rating · {active.is_open?'Open':'Closed'}</small></div>}
        <section className="menu-block full-menu"><div className="section-heading"><div><h2>{active?'Menu':'Dishes for you'}</h2><small>{groups.length} dishes{offerCount>groups.length?' · '+offerCount+' restaurant offers':''}</small></div><label className="sort-label">Sort <select aria-label="Sort dishes" value={sort} onChange={e=>{setSort(e.target.value);setVisible(12)}}><option value="recommended">Recommended</option><option value="price">Price</option><option value="eta">Fastest</option><option value="rating">Rating</option></select></label></div>
          {!groups.length?<div className="store-empty"><strong>No matching dishes</strong><p>Try another cuisine, price or ETA. Your saved dietary and allergen restrictions still apply.</p><Button onClick={reset}>Clear filters</Button></div>:<div className="dish-grid" id="menu">{groups.slice(0,visible).map((group,i)=><DishCard key={group.key} group={group} g={g} index={i}/>)}</div>}
          {visible<groups.length&&<Button className="load-more" onClick={()=>setVisible(v=>v+12)}>Show more dishes</Button>}
        </section>
      </>}
      <small className="catalogue-note">Dietary labels come from the menu dataset; cross-contact cannot be ruled out.</small>
    </>}
  </div>
}

export function OrderPage({g,navigate}){
  const o=g.order?{...g.orders.find(x=>x.order_id===g.order.order_id),...g.order}:null
  const active=steps.findIndex(s=>s[0]===o?.status)
  const cancelled=o?.status==='CANCELLED'
  const [confirmCancel,setConfirmCancel]=useState(false)
  return <section className="order-page"><div className="page-heading"><div><span className="eyebrow">Delivery</span><h1>Your orders</h1></div><Button className="quiet-action" onClick={()=>navigate('browse')}>Browse more <Icon name="chevron"/></Button></div>
    {!o?<div className="store-empty order-empty"><span className="empty-symbol"><Icon name="orders"/></span><h2>No order yet</h2><p>A confirmed simulated order will appear here with its live delivery status.</p><Button variant="primary" onClick={()=>navigate('browse')}>Find a meal</Button></div>:<div className="order-detail">
      <div className="order-top"><div className="order-kicker"><span className="order-chip"><span className="delivery-dot"/>Simulated order</span><Icon name="orders"/></div><h2 aria-live="polite">{cancelled?'Order cancelled':steps[Math.max(active,0)][1]}</h2>{o.summary&&<div className="order-summary"><strong>{o.summary.restaurant}</strong><div className="order-facts"><span><small>Estimated time</small><b>{o.summary.eta_minutes} min</b></span><span><small>Order total</small><b>{money(o.summary.total)}</b></span></div></div>}<small className="order-ref">Order {o.order_id.slice(0,8).toUpperCase()} · No real delivery or payment</small></div>
      {!cancelled&&<ol className="timeline">{steps.map(([id,label,detail],i)=><li key={id} className={i<=active?'done':''} aria-current={i===active?'step':undefined}><span className="step-marker">{i<=active?<Icon name="check"/>:i+1}</span><div><strong>{label}</strong><small>{detail}</small></div></li>)}</ol>}
      {['PLACED','ACCEPTED'].includes(o.status)&&<div className="cancel-box">{confirmCancel?<><p>Cancel this simulated order?</p><div className="group-row"><Button onClick={()=>setConfirmCancel(false)}>Keep order</Button><Button disabled={g.busy} onClick={async()=>{if(await g.cancelOrder())setConfirmCancel(false)}}>Yes, cancel</Button></div></>:<Button onClick={()=>setConfirmCancel(true)}>Cancel order</Button>}</div>}
    </div>}
    {g.orders?.some(x=>x.order_id!==o?.order_id)&&<section className="order-history"><h2>Past orders</h2>{g.orders.filter(x=>x.order_id!==o?.order_id).map(x=><article key={x.order_id} className="history-row"><div><strong>{x.summary.restaurant}</strong><small>{x.summary.lines.map(l=>l.quantity+' × '+l.name).join(', ')}</small><small>{new Date(x.placed_at).toLocaleDateString('en-IN')} · {x.status.toLowerCase().replaceAll('_',' ')}</small></div><b>{money(x.summary.total)}</b></article>)}</section>}
  </section>
}
