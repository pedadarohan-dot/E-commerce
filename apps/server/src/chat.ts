import type { Pool } from 'pg'
import type { RequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { authenticate } from './identity.js'
import { parseIntent } from './intent.js'
import { normalizeHinglish, unresolvedHinglish, explicitApproval, isHinglish, unknownExclusion } from './hinglish.js'
import { withTools, ToolError } from './bridge.js'
import { choose } from './choose.js'
import { contextualRequest, suggestContext } from './contextual.js'
import { recentOrders } from '../../../packages/commerce/src/lifecycle.js'

type State={touched:number,order?:string,pending?:{approval:string,confirmation_id:string,challenge_response?:string}}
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
const mode=()=>process.env.GENIE_MODE==='gemini'?'gemini':'local'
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
    delete state.pending
    res.set({'Content-Type':'application/x-ndjson','X-Accel-Buffering':'no','Cache-Control':'no-store'})
    res.flushHeaders()
    const send=(event:object)=>{if(!res.destroyed)res.write(JSON.stringify(event)+'\n')}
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
            mode:mode(),cost:mode()==='local'?0:null,...extra})
        }
        const preview=async(options:object[]=[],contextLabel="")=>{
          const p=await call('preview_order',{expected_version:cart.version})
          state.pending={approval:randomUUID(),confirmation_id:p.confirmation_id}
          cart=p.summary
          const items=cart.lines.map(l=>l.quantity+' × '+l.name).join(', ')
          await reply('preview',contextLabel+items+' from '+cart.restaurant+' · ₹'+cart.total+' · about '+cart.eta_minutes+' min. Place this order? Say yes to confirm.',{options})
        }
        const {approval}=input.data
        const text=normalizeHinglish(rawText)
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
          if(/^no\b|^never mind|^stop\b/i.test(text) && !/^no (peanut|dairy|soy|egg|gluten|shellfish|tree nut)/i.test(text))
            return reply('info','Approval cleared. Nothing was ordered.')
          if(/^(?:yes|haan|han|ha|ji haan)\b/i.test(text))return reply('clarify','Approval cleared. What change should I make before you confirm?')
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
          const contextual=contextualRequest(text)
          const parsedIntent=parseIntent(contextual?contextual.rest:text)
          if(contextual&&contextual.rest&&!["search","clarify"].includes(parsedIntent.action))return reply("clarify","Do you want a meal suggestion or a cart change?")
          const intent=contextual?{...parsedIntent,action:"search" as const}:parsedIntent
          if(unresolvedHinglish(text)||unknownExclusion(text)||(/\b(?:allergic|allergy|without|exclude|free of|avoid)\b/i.test(text)&&!intent.allergens?.length))
            return reply('clarify','Which listed allergen should I exclude?')
          if(intent.action==='track'||intent.action==='cancel'){
            if(!state.order)return reply('clarify','There is no recent order in this chat. Which order do you mean?')
            const order=await call(intent.action==='track'?'track_order':'cancel_order',{order_id:state.order})
            return reply('info','Order status · '+order.status.replaceAll('_',' '),{order:{order_id:order.order_id,status:order.status}})
          }
          if(intent.action==='view'||/^(preview|checkout|show cart)\b/i.test(text))
            return cart.lines.length?await preview():reply('info','Your cart is empty.')
          if(intent.action==='clarify')return reply('clarify','What dish or cuisine would you like?')
          const {diet,allergens,max_eta,under,max_total,quantity,dish_id}=intent
          const constraints={diet,allergens,max_eta,under,max_total}
          const target=intent.target && !/^(it|that|this)$/.test(intent.target)?intent.target:undefined
          const candidates=cart.lines.filter(l=>target?l.name.toLowerCase().includes(target.toLowerCase()):!dish_id||l.dish_id===dish_id)
          const line=candidates.length===1?candidates[0]:undefined
          if(intent.action!=='search'&&!line)return reply('clarify','Which dish should I change?')
          const edit=async(fields:object)=>{
            cart=await call('add_to_cart',{expected_version:cart.version,request_id:randomUUID(),constraints,...fields})
          }
          if(intent.action==='remove'||intent.action==='set'){
            await edit({dish_id:line!.dish_id,quantity,operation:intent.action})
            return cart.lines.length?await preview():reply('info','Your cart is empty.')
          }
          if(dish_id && intent.action==='search'){
            await edit({dish_id,quantity})
            return await preview()
          }
          let ceiling=intent.max_spice
          if(intent.action==='swap' && intent.lessSpicy){
            const menu=await call('get_menu',{restaurant_id:cart.restaurant_id})
            const original=menu.restaurants[0]?.dishes.find(d=>d.dish_id===line!.dish_id)
            ceiling=(original?.spice_level ?? 0)-1
            if(ceiling<0)return reply('refuse','This dish is already at the lowest spice level.')
          }
          const search=await call('search_restaurants',{diet,allergens,max_eta,cuisine:intent.cuisine,
            min_spice:intent.min_spice,max_spice:ceiling})
          const words=(intent.query ?? '').toLowerCase().replace(intent.cuisine?.toLowerCase() ?? '','')
            .replace(/\b(desserts?|office|warm|quick|comforting|and|or|to)\b/g,'').replace(/biryanis\b/g,'biryani').split(/\s+/).filter(Boolean)
          const count=quantity ?? (intent.action==='swap'?line!.quantity:1)
          const remaining=Math.min(cart.budget,max_total ?? Infinity,under===undefined?Infinity:under-0.01)-cart.total+
            (intent.action==='swap'?line!.line_total:0)
          let options=search.restaurants.filter(r=>(!cart.restaurant_id||cart.restaurant_id===r.restaurant_id)&&
            (!intent.restaurant||r.name.toLowerCase()===intent.restaurant.toLowerCase())).flatMap(r=>r.dishes)
            .filter(d=>d.eligible && (intent.action!=='swap'||d.dish_id!==line!.dish_id)
              && d.price*count<=remaining && words.every(w=>d.name.toLowerCase().includes(w)))
          if(!options.length){
            if(intent.restaurant)return reply('clarify','I couldn’t find a matching open restaurant. Which other restaurant should I check?')
            return reply('refuse','No eligible match for that request within your budget and delivery limits. Would you like another dish?')
          }
          const context=contextual?await suggestContext(cart.city,contextual.weather):undefined
          if(context){
            const matching=options.filter(d=>context.pattern.test(d.name))
            if(matching.length)options=matching
            else context.label+='No exact contextual match; showing an eligible alternative. '
          }
          const selected=options[await choose(options,intent.query ?? intent.cuisine ?? '')]
          await edit({dish_id:selected.dish_id,quantity:count,...(intent.action==='swap'?{operation:'replace',target:line!.dish_id}:{})})
          await preview(options.filter(d=>d.dish_id!==selected.dish_id).slice(0,3),context?.label)
        }catch(e){
          if(!(e instanceof ToolError)) throw e
          await reply('refuse',messages[e.message] ?? 'I couldn’t complete this safely. Please review your cart.')
        }
      })
    }catch{
      delete state.pending
      send({type:'delta',text:'Service unavailable. Check your cart and order status before retrying.'})
      send({type:'done',outcome:'error',preview:false,mode:mode(),cost:null})
    }finally{
      busy.delete(actor.id)
      res.end()
    }
  }
}
