import type { Pool } from 'pg'
import type { RequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { authenticate } from './identity.js'
import { parseIntent, stripBudgetClauses, type Intent } from './intent.js'
import { normalizeHinglish, unresolvedHinglish, explicitApproval, isHinglish, unknownExclusion } from './hinglish.js'
import { withTools, ToolError } from './bridge.js'
import { choose } from './choose.js'
import { semanticFragment, interpretPreference, type SemanticProposal } from './semantic.js'
import { contextualRequest, suggestContext } from './contextual.js'
import { recentOrders } from '../../../packages/commerce/src/lifecycle.js'

type RequestConstraints=Pick<Intent,'diet'|'allergens'|'max_eta'|'under'|'max_total'>
type State={touched:number,order?:string,required?:RequestConstraints,contextual?:{weather:boolean,required:RequestConstraints},pending?:{approval:string,confirmation_id:string,challenge_response?:string}}
const diets=['nonveg','eggetarian','veg','jain'] as const
function combineConstraints(a:RequestConstraints={},b:RequestConstraints={}):RequestConstraints{
  const result:RequestConstraints={}
  const diet=[a.diet,b.diet].filter((d):d is NonNullable<Intent['diet']>=>!!d)
    .sort((x,y)=>diets.indexOf(y)-diets.indexOf(x))[0]
  if(diet)result.diet=diet
  const allergens=[...new Set([...(a.allergens??[]),...(b.allergens??[])])]
  if(allergens.length)result.allergens=allergens
  for(const key of ['max_eta','under','max_total'] as const){
    if(a[key]!==undefined||b[key]!==undefined)result[key]=Math.min(a[key]??Infinity,b[key]??Infinity)
  }
  return result
}
function describeProposal(p:SemanticProposal,c:RequestConstraints){
  const parts=[p.query??p.cuisine??'a food recommendation']
  if(p.min_spice!==undefined)parts.push('spice level at least '+p.min_spice+'/5')
  if(p.max_spice!==undefined)parts.push('spice level at most '+p.max_spice+'/5')
  if(c.diet)parts.push(c.diet+' diet')
  if(c.allergens?.length)parts.push('without '+c.allergens.join(', '))
  if(c.under!==undefined)parts.push('under ₹'+c.under)
  if(c.max_total!==undefined&&(c.under===undefined||c.max_total<c.under))parts.push('at most ₹'+c.max_total)
  if(c.max_eta!==undefined)parts.push('within '+c.max_eta+' minutes')
  return parts.join(', ')
}
// A displayed suggestion is selectable, not an order. Include its typed
// constraints in the user's next explicit Add message as well as conversation
// state so a server restart cannot silently drop them.
function selectionRequest(dishId:string,c:RequestConstraints,minSpice:number,maxSpice:number){
  const parts=['add '+dishId]
  if(c.under!==undefined)parts.push('under ₹'+c.under)
  if(c.max_total!==undefined&&(c.under===undefined||c.max_total<c.under))parts.push('at most ₹'+c.max_total)
  if(c.max_eta!==undefined)parts.push('within '+c.max_eta+' minutes')
  if(c.diet)parts.push(c.diet)
  if(minSpice>0)parts.push('minimum '+minSpice+' spice')
  if(maxSpice<5)parts.push('maximum '+maxSpice+' spice')
  if(c.allergens?.length)parts.push('without '+c.allergens.map(a=>a.replaceAll('_',' ')).join(', '))
  return parts.join(', ')
}
const conversations=new Map<string,State>()
const busy=new Set<string>()
const payload=z.strictObject({text:z.string().trim().min(1).max(600),approval:z.uuid().optional()})
const messages:Record<string,string>={
  BUDGET:'That exceeds your spending limit. Would you like a cheaper option?',
  ALLERGEN:'That dish conflicts with an allergen exclusion. Would you like a safe alternative?',
  DIET:'That dish conflicts with your diet. Would you like a different option?',
  CLOSED:'That restaurant is closed. Would you like another restaurant?',
  ETA:'That would exceed your delivery time. Would you like a faster option?',
  STALE_PREVIEW:'The cart or profile changed. Ask for a fresh preview.',
  INVALID_CONFIRMATION:'That approval expired. Ask for a fresh preview.',
  MULTIPLE_RESTAURANTS:'Your cart is from another restaurant. Please clear it before switching.'
}
const configuredMode=()=>process.env.GENIE_MODE==='gemini'?'gemini':'local'
export function chat(pool:Pool):RequestHandler{
  return async(req,res)=>{
    const actor=await authenticate(pool,req)
    if(!actor)return res.sendStatus(401)
    const input=payload.safeParse(req.body)
    if(!input.success)return res.sendStatus(400)
    const rawText=input.data.text
    if(busy.has(actor.id))return res.status(409).json({error:'Wait for your previous turn.'})
    busy.add(actor.id)
    const key=actor.key.toString('hex')
    for(const [k,v] of conversations) if(Date.now()-v.touched>30*60_000)conversations.delete(k)
    const state:State=conversations.get(key) ?? {touched:Date.now()}
    state.touched=Date.now()
    conversations.set(key,state)
    const previous=state.pending
    const previousContext=state.contextual
    delete state.pending
    delete state.contextual
    res.set({'Content-Type':'application/x-ndjson','X-Accel-Buffering':'no','Cache-Control':'no-store'})
    res.flushHeaders()
    const send=(event:object)=>{if(!res.destroyed)res.write(JSON.stringify(event)+'\n')}
    let turnMode:'local'|'gemini'|'local-fallback'=configuredMode()
    let rankedBy:'local'|'gemini'|'local-fallback'|undefined
    try{
      await withTools(pool,req,actor.id,send,async call=>{
        let cart=await call('view_cart')
        async function reply(outcome:string,message:string,extra:object={}){
          if(isHinglish(rawText)){
            if(outcome==="preview")message="Aapka basket: "+message.replace("Say yes to confirm.","Confirm karne ke liye haan ya yes kahiye.")
            else if(outcome==="refuse")message="Maaf kijiye. "+message
            else if(outcome==="placed")message="Ho gaya! "+message
            else if(outcome==="challenge")message="Ek aur approval zaroori hai. "+message
          }
          for(const text of message.match(/.{1,28}(?:\s|$)|\S+\s*/gu) ?? [message]){
            send({type:'delta',text})
            await delay(12)
          }
          send({type:'done',outcome,cart,preview:Boolean(state.pending),approval:state.pending?.approval,
            mode:turnMode,ranked_by:rankedBy,cost:configuredMode()==='local'?0:null,...extra})
        }
        const preview=async(options:object[]=[],contextLabel="")=>{
          if(state.required&&cart.lines.length){
            const existing=cart.lines[0]
            // Updating constraints on an existing line revalidates the entire
            // basket transactionally without selecting a new dish or changing
            // any quantity. A conflicting edit rolls back and cannot preview.
            cart=await call('add_to_cart',{dish_id:existing.dish_id,quantity:existing.quantity,operation:'set',
              expected_version:cart.version,request_id:randomUUID(),constraints:state.required})
            delete state.required
          }
          const p=await call('preview_order',{expected_version:cart.version})
          state.pending={approval:randomUUID(),confirmation_id:p.confirmation_id}
          cart=p.summary
          const items=cart.lines.map(l=>l.quantity+' × '+l.name).join(', ')
          await reply('preview',contextLabel+items+' from '+cart.restaurant+' · ₹'+cart.total+' · about '+cart.eta_minutes+' min. Place this order? Say yes to confirm.',{options})
        }
        const {approval}=input.data
        const text=normalizeHinglish(rawText)
        const exclusionText=stripBudgetClauses(text)
        try{
          if(explicitApproval(rawText)){
            if(!previous || approval!==previous.approval) return reply('clarify','Please request a fresh preview. What would you like to order?')
            const {confirmation_id,challenge_response}=previous
            const result=await call('place_order',{confirmation_id,challenge_response})
            if(result.status==='SECOND_APPROVAL_REQUIRED'){
              state.pending={approval:randomUUID(),confirmation_id,challenge_response:result.challenge}
              return reply('challenge','This totals ₹'+result.total+', above ₹2,000. Please say yes again to approve this amount.')
            }
            state.order=result.order_id
            cart=await call('view_cart')
            return reply('placed','Your simulated order has been placed. Track it here.',{order:{order_id:state.order,status:result.status}})
          }
          if(/^no\b|^never mind|^stop\b/i.test(exclusionText) && !/^no (peanut|dairy|soy|egg|gluten|shellfish|tree nut)/i.test(text))
            return reply('info','Approval cleared. Nothing was ordered.')
          if(/^(?:yes|haan|han|ha|ji haan)\b/i.test(text))return reply('clarify','Approval cleared. What change should I make before you confirm?')
          if(/^indian(?: cuisine)?[.!?]?$/i.test(text)){
            if(previousContext)state.contextual=previousContext
            return reply('clarify','Would you prefer North Indian or South Indian cuisine? Nothing was added.')
          }
          // Explicit preference-memory intent only. History is owner-scoped and
          // no saved dish is added automatically; current eligibility is rechecked
          // by the same MCP menu and add tools as any new selection.
          const usual=text.match(/^(?:(?:what(?: is|'s)|show|suggest|find) )?(?:my )?usual(?: from (.+?))?[?!.]?$/i)
          if(usual){
            const history=await recentOrders(pool,actor.id,true)
            const matching=history.filter(o=>o.summary.city===cart.city&&(!usual[1]||o.summary.restaurant.toLowerCase().includes(usual[1].toLowerCase())))
            if(!matching.length)return reply('clarify','I have no delivered order history for that choice. What dish or cuisine would you like?')
            const counts=new Map<string,{dish_id:string,restaurant_id:string,restaurant:string,count:number}>()
            for(const order of matching)for(const line of order.summary.lines){
              const found=counts.get(line.dish_id)
              if(found)found.count++
              else counts.set(line.dish_id,{dish_id:line.dish_id,restaurant_id:order.summary.restaurant_id,restaurant:order.summary.restaurant,count:1})
            }
            for(const item of [...counts.values()].sort((a,b)=>b.count-a.count).slice(0,8)){
              if(cart.restaurant_id&&cart.restaurant_id!==item.restaurant_id)continue
              const menu=await call('get_menu',{restaurant_id:item.restaurant_id,diet:cart.constraints.diet,allergens:cart.constraints.allergens,max_eta:cart.constraints.max_eta})
              const dish=menu.restaurants[0]?.dishes.find(d=>d.dish_id===item.dish_id&&d.eligible&&d.price+cart.total<=cart.budget)
              if(dish)return reply('info',`You previously ordered ${dish.name} from ${item.restaurant}${item.count>1?' more than once':''}. Would you like to add one today? Select the dish below. Nothing has been added.`,{options:[dish]})
            }
            return reply('clarify','Your previous dishes do not fit your current basket or preferences. What else would you like?')
          }
          const explicitContext=contextualRequest(text)
          // Context is turn-scoped: only a standalone cuisine can refine the
          // immediately previous suggestion. Never turn it into a cart edit.
          const refining=Boolean(previousContext&&/^(?:south indian|north indian|chinese|desserts?|street food|healthy|seafood)[.!?]?$/i.test(text))
          const contextual=explicitContext??(refining?{weather:previousContext!.weather,rest:text.replace(/[.!?]+$/,'')}:undefined)
          const parsedIntent=parseIntent(contextual?contextual.rest:text)
          if(contextual&&contextual.rest&&!["search","clarify"].includes(parsedIntent.action))return reply("clarify","Do you want a meal suggestion or a cart change?")
          const intent=contextual?{...parsedIntent,action:"search" as const}:parsedIntent
          const declared:RequestConstraints={diet:intent.diet,allergens:intent.allergens,max_eta:intent.max_eta,under:intent.under,max_total:intent.max_total}
          if(unknownExclusion(exclusionText)||(/\b(?:allergic|allergy|without|exclude|free of|avoid)\b/i.test(text)&&!intent.allergens?.length))
            return reply('clarify','Which listed allergen should I exclude?')
          // A literal "Tika" from speech can mean teekha or tikka. Don't
          // guess; neither reading is permission to change the basket.
          if((intent.action==='search'||intent.action==='clarify')&&/\btika\b/i.test(intent.query??''))
            return reply('clarify','Did you mean teekha (spicy food) or tikka? Please choose one and repeat any limits. Nothing was added.')
          if(unresolvedHinglish(text)){
            // Residual Hindi may hide a negation or safety term. A bounded
            // model can suggest a translation, but we require a clear restated
            // request before searching or writing anything.
            const fragment=semanticFragment(rawText,text,intent)
            const interpreted=fragment?.residualScript?await interpretPreference(fragment):undefined
            if(interpreted?.status==='suggest'){
              const known=combineConstraints(state.required,declared)
              if(Object.keys(known).length)state.required=known
              const proposed=combineConstraints(known,interpreted)
              return reply('clarify','I may have understood: '+describeProposal(interpreted,proposed)+'. Please restate the dish and all limits or exclusions in simple words before I add anything.',{interpreted_by:'gemini'})
            }
            return reply('clarify','I did not understand every word or exclusion. Please say the dish, budget and dietary restrictions in simple Hindi or English. Nothing was added.')
          }
          if(intent.action==='track'||intent.action==='cancel'){
            if(!state.order){
              const history=await recentOrders(pool,actor.id)
              const active=history.filter(o=>!['DELIVERED','CANCELLED'].includes(o.status))
              if(intent.action==='cancel'){
                // Do not guess which order to cancel after a server restart.
                if(active.length!==1)return reply('clarify','Open Orders and choose the order you want to cancel.')
                state.order=active[0].order_id
              }else{
                if(active.length>1)return reply('clarify','You have multiple active orders. Which one? Open Orders to track each.')
                state.order=(active[0]??history[0])?.order_id
              }
            }
            if(!state.order)return reply('clarify','You have no recent orders. What would you like to order?')
            const order=await call(intent.action==='track'?'track_order':'cancel_order',{order_id:state.order})
            return reply('info','Order status · '+order.status.replaceAll('_',' '),{order:{order_id:order.order_id,status:order.status}})
          }
          const {quantity,dish_id}=intent
          if(intent.action==='view'||/^(preview|checkout|show cart)\b/i.test(text)){
            const late=combineConstraints(state.required,declared)
            if(Object.keys(late).length)state.required=late
            if(intent.min_spice!==undefined||intent.max_spice!==undefined||intent.restaurant)
              return reply('clarify','Please select or change dishes to meet the spice or restaurant preference before checkout. Nothing was approved.')
            return cart.lines.length?await preview():reply('info',state.required?'Your cart is empty. I will apply the requested limits to the next selection.':'Your cart is empty.')
          }
          if(intent.action==='clarify')return reply('clarify','What dish or cuisine would you like?')
          const constraints=combineConstraints(combineConstraints(state.required,refining?previousContext!.required:undefined),declared)
          if(contextual)state.contextual={weather:contextual.weather,required:constraints}
          const {diet,allergens,max_eta,under,max_total}=constraints
          // Cart rules survive turns even when the user doesn't repeat them.
          // A failed late restriction is also kept until an edit commits it.
          const activeDiet=[diet,cart.constraints.diet].filter((d):d is NonNullable<typeof d>=>!!d).sort((a,b)=>diets.indexOf(b)-diets.indexOf(a))[0]
          const activeAllergens=[...new Set([...(cart.constraints.allergens??[]),...(allergens??[])])]
          const activeEta=Math.min(max_eta??Infinity,cart.constraints.max_eta??Infinity)
          const browseRules={diet:activeDiet,allergens:activeAllergens.length?activeAllergens:undefined,max_eta:Number.isFinite(activeEta)?activeEta:undefined}
          const target=intent.target && !/^(it|that|this)$/.test(intent.target)?intent.target:undefined
          const candidates=cart.lines.filter(l=>target?l.name.toLowerCase().includes(target.toLowerCase()):!dish_id||l.dish_id===dish_id)
          const line=candidates.length===1?candidates[0]:undefined
          if(intent.action!=='search'&&!line)return reply('clarify','Which dish should I change?')
          const edit=async(fields:object)=>{
            cart=await call('add_to_cart',{expected_version:cart.version,request_id:randomUUID(),constraints,...fields})
            delete state.required
          }
          if(intent.action==='remove'||intent.action==='set'){
            await edit({dish_id:line!.dish_id,quantity,operation:intent.action})
            return cart.lines.length?await preview():reply('info','Your cart is empty.')
          }
          if(dish_id && intent.action==='search'){
            if(intent.min_spice!==undefined||intent.max_spice!==undefined||intent.restaurant){
              const search=await call('search_restaurants',{...browseRules,min_spice:intent.min_spice,max_spice:intent.max_spice})
              const exact=search.restaurants.some(r=>(!intent.restaurant||r.name.toLowerCase()===intent.restaurant.toLowerCase())&&r.dishes.some(d=>d.dish_id===dish_id&&d.eligible))
              if(!exact)return reply('refuse','That dish does not match your requested restaurant or spice level. Nothing was added.')
            }
            await edit({dish_id,quantity})
            return await preview()
          }
          let ceiling=intent.max_spice
          if(intent.action==='swap' && intent.lessSpicy){
            const menu=await call('get_menu',{restaurant_id:cart.restaurant_id})
            const original=menu.restaurants[0]?.dishes.find(d=>d.dish_id===line!.dish_id)
            ceiling=Math.min(ceiling??Infinity,(original?.spice_level ?? 0)-1)
            if(ceiling<0)return reply('refuse','This dish is already at the lowest spice level.')
          }
          const search=await call('search_restaurants',{...browseRules,cuisine:intent.cuisine,
            min_spice:intent.min_spice,max_spice:ceiling})
          // "Garma garam" is a serving-temperature preference, not part of
          // a catalogue name. The catalogue cannot verify serving temperature.
          const warmPreference=/\bgarma[ -]+garam\b/i.test(intent.query??'')
          const words=(intent.query ?? '').toLowerCase().replace(/\bgarma[ -]+garam\b/g,' ').replace(intent.cuisine?.toLowerCase() ?? '','')
            .replace(/\b(desserts?|office|warm|quick|comforting|and|or|to)\b/g,'').replace(/\b(dosa|idli|biryani|paratha|roti|samosa|uttapam|thali|sandwich|momo|pakora)s\b/g,'$1').split(/\s+/).filter(Boolean)
          const count=quantity ?? (intent.action==='swap'?line!.quantity:1)
          const remaining=Math.min(cart.budget,max_total ?? Infinity,under===undefined?Infinity:under-0.01)-cart.total+
            (intent.action==='swap'?line!.line_total:0)
          const eligibleMatches=search.restaurants.filter(r=>(!cart.restaurant_id||cart.restaurant_id===r.restaurant_id)&&
            (!intent.restaurant||r.name.toLowerCase()===intent.restaurant.toLowerCase())).flatMap(r=>r.dishes)
            .filter(d=>d.eligible && (intent.action!=='swap'||d.dish_id!==line!.dish_id)
              && words.every(w=>d.name.toLowerCase().includes(w)))
          let options=eligibleMatches.filter(d=>d.price*count<=remaining)
          if(!options.length){
            if(refining){
              const context=await suggestContext(cart.city,contextual!.weather)
              return reply('clarify',context.label+'No matching cuisine options fit your current basket and limits. Review the basket or choose another cuisine. Nothing was changed.')
            }
            // Only attempt semantic recovery for suspiciously unmatched,
            // low-risk search wording, never for a genuine budget failure or
            // a known named dish with no qualifying catalogue entry.
            if(configuredMode()==='gemini'&&intent.action==='search'&&!contextual&&!intent.restaurant&&eligibleMatches.length===0&&count===1){
              const fragment=semanticFragment(rawText,text,intent)
              const interpreted=fragment&&!fragment.residualScript?await interpretPreference(fragment):undefined
              if(interpreted?.status==='suggest'){
                const combined=combineConstraints(constraints,interpreted)
                const active=combineConstraints(cart.constraints,combined)
                const minSpice=Math.max(intent.min_spice??0,interpreted.min_spice??0)
                const maxSpice=Math.min(intent.max_spice??5,interpreted.max_spice??5)
                const cuisine=intent.cuisine??interpreted.cuisine
                if(minSpice>maxSpice||(intent.cuisine&&interpreted.cuisine&&intent.cuisine.toLowerCase()!==interpreted.cuisine.toLowerCase()))
                  return reply('clarify','I could not reconcile those food preferences. Please specify the dish and spice level.')
                const candidates=await call('search_restaurants',{diet:active.diet,allergens:active.allergens,max_eta:active.max_eta,cuisine,min_spice:minSpice,max_spice:maxSpice})
                const limit=Math.min(cart.budget,active.max_total??Infinity,active.under===undefined?Infinity:active.under-0.01)-cart.total
                const terms=(interpreted.query??'').split(/[ -]+/).filter(Boolean)
                const matches=candidates.restaurants.filter(r=>!cart.restaurant_id||r.restaurant_id===cart.restaurant_id)
                  .flatMap(r=>r.dishes).filter(d=>d.eligible&&d.price<=limit&&[...fragment!.anchors,...terms].every(w=>d.name.toLowerCase().includes(w)))
                if(matches.length){
                  // A model proposal may tighten requirements, never execute
                  // a cart mutation. Carry rules into the next explicit edit.
                  if(Object.keys(combined).length)state.required=combined
                  return reply('info','I think you mean '+describeProposal(interpreted,combined)+'. Choose an eligible option below. Nothing has been added.',{interpreted_by:'gemini',options:matches.slice(0,3).map(d=>({...d,request_text:selectionRequest(d.dish_id,active,minSpice,maxSpice)}))})
                }
                return reply('clarify','I may have misunderstood: '+describeProposal(interpreted,combined)+'. No eligible menu match. Please specify another dish; nothing was added.',{interpreted_by:'gemini'})
              }
              if(fragment)return reply('clarify','I could not safely interpret that food preference. Try a dish name, spice level and budget; nothing was added.')
            }
            if(intent.restaurant)return reply('clarify','I couldn’t find an eligible match at that restaurant in your city. Which other restaurant should I check?')
            if(count>1&&remaining>=0&&eligibleMatches.length&&remaining/count<Math.min(...eligibleMatches.map(d=>d.price))) {
              return reply('refuse',`₹${Math.max(0,remaining).toFixed(2).replace(/\.00$/,'')} remaining for ${count} items is not enough for those options. Would you like fewer items?`)
            }
            return reply('refuse','No eligible match for that request within your budget and delivery limits. Nothing was added. Would you like another dish?')
          }
          const context=contextual?await suggestContext(cart.city,contextual.weather):undefined
          if(context){
            const matching=options.filter(d=>context.pattern.test(d.name))
            if(matching.length)options=matching
            else context.label+='No exact contextual match; showing an eligible alternative. '
          }
          if(refining){
            const active=combineConstraints(cart.constraints,constraints)
            return reply('info',(context?.label??'')+'Here are eligible '+(intent.cuisine??'food')+' options. Choose one to add; your basket has not changed.',{options:options.slice(0,3).map(d=>({...d,request_text:selectionRequest(d.dish_id,active,intent.min_spice??0,ceiling??5)}))})
          }
          const selection=await choose(options,intent.query ?? intent.cuisine ?? '')
          rankedBy=selection.mode
          if(selection.mode==='local-fallback')turnMode='local-fallback'
          const selected=options[selection.index]
          const selectedRestaurant=search.restaurants.find(r=>r.dishes.some(d=>d.dish_id===selected.dish_id))
          const fallbackNote=selection.mode==='local-fallback'?'AI ranking is temporarily unavailable; I used the verified menu filters instead. ':''
          await edit({dish_id:selected.dish_id,quantity:count,...(intent.action==='swap'?{operation:'replace',target:line!.dish_id}:{})})
          await preview(options.filter(d=>d.dish_id!==selected.dish_id&&selectedRestaurant?.dishes.some(item=>item.dish_id===d.dish_id)).slice(0,3),fallbackNote+(context?.label??'')+(warmPreference?'Serving temperature cannot be verified from the menu. ':''))
        }catch(e){
          if(!(e instanceof ToolError)) throw e
          const reason=messages[e.message] ?? 'I couldn’t complete this safely. Please review your cart.'
          await reply('refuse',reason+(state.required?' Your new restrictions have not been saved to the basket yet. Change or remove conflicting items before I can preview it; nothing was approved.':''))
        }
      })
    }catch{
      delete state.pending
      send({type:'delta',text:'Service unavailable. Check your cart and order status before retrying.'})
      send({type:'done',outcome:'error',preview:false,mode:turnMode,ranked_by:rankedBy,cost:null})
    }finally{
      busy.delete(actor.id)
      res.end()
    }
  }
}
