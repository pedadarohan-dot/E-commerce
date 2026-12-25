import { normalizeHinglish, exclusionList } from './hinglish.js'

export type Intent={action:'search'|'set'|'swap'|'remove'|'track'|'cancel'|'clarify'|'view',query?:string,cuisine?:string,restaurant?:string,dish_id?:string,quantity?:number,diet?:'veg'|'jain'|'eggetarian'|'nonveg',allergens?:string[],under?:number,max_total?:number,max_eta?:number,min_spice?:number,max_spice?:number,lessSpicy?:boolean,target?:string}

const numberWords:Record<string,number>={one:1,a:1,an:1,two:2,to:2,too:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,half:0.5,dozen:12}
function numberFrom(value:string|undefined):number|undefined{
  if(!value)return undefined
  const n=Number(value)
  if(Number.isFinite(n))return n
  return numberWords[value.toLowerCase()]
}
function cleanQuery(s:string):string{return s.toLowerCase().replace(/\b(?:please|me|some|something|anything|a|an|the|for|my|order|add|get|find|show|search|want|would|like|i|am|can|you|could|bring|food|dish|dishes|restaurant|restaurants|under|below|less|than|within|arrives?|in|minutes?|mins?|rupees?|rs\.?|₹|budget|with|without|no|free|not|too|spicy|mild|light|jain|vegetarian|veg|non.?veg|eggetarian|peanuts?|dairy|shellfish|gluten|soy|soya|tree nuts?|nuts?|sesame|eggs?|it|that|dinner|lunch|breakfast)\b/g,' ').replace(/\b\d+(?:\.\d+)?\b/g,' ').replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|dozen)\b/g,' ').replace(/[^a-z\s-]/g,' ').replace(/\s+/g,' ').trim()}

export function parseIntent(text:string):Intent{
  const normalized=normalizeHinglish(text).replace(/\b(allergic to|allergy to|avoid|free of|excluding|exclude)\s+/g,'without ')
    .replace(/\b(gluten|dairy|milk|peanuts?|groundnuts?|eggs?|soy|soya|shellfish|prawns?|shrimp|wheat|tree[ _-]nuts?|nuts?)[ -]free\b/g,'without $1')
    .replace(/under (\d+) (minutes?|mins?)\b/g,'within $1 $2')
  const intent=parseWords(normalized)
  if(intent.action==='search'&&!intent.query&&!intent.diet&&!intent.allergens&&!intent.max_eta&&!intent.under&&!intent.dish_id&&!/\b(spicy|mild|light)\b/.test(normalized))return {action:'clarify'}
  if(/\bspicy\b/.test(normalized)&&!intent.lessSpicy)intent.min_spice??=4
  if(/\b(mild|not (?:too )?spicy)\b/.test(normalized))intent.max_spice??=2
  if(/\b(egg|eggs)\b/.test(normalized)&&!intent.allergens?.includes('egg')&&intent.action==='search')
    intent.query=('egg '+(intent.query??'')).trim()
  const from=normalized.match(/\bfrom ([\w '&-]+?)(?:,|$|\s+(?:for|under|below|within|with|without|no|please)\b)/)
  if(from){
    intent.restaurant=from[1].trim()
    if(intent.query) {
      const name=cleanQuery(intent.restaurant)
      intent.query=intent.query.replace(/\bfrom\b/g,' ').replace(name,' ').replace(/\b(?:whatever|they|recommend)\b/g,' ').replace(/\s+/g,' ').trim()||undefined
    }
  }
  if(intent.query){
    const cuisine=intent.query.match(/\b(chinese|desserts?|south indian|north indian|street food|healthy|seafood)\b/)
    if(cuisine)intent.cuisine=cuisine[1]==='dessert'?'Desserts':cuisine[1]
  }
  return intent
}

function parseWords(text:string):Intent{
  const s=text.trim().toLowerCase().replace(/[’]/g,"'")
  if(!s)return{action:'clarify'}
  const id=s.match(/\b(?:dish\s*)?([a-z]\d{3,})\b/i)?.[1]?.toUpperCase()
  const qty=s.match(/\b(?:set|change|make|update)\s+(?:[a-z]\d{3,}\s+)?(?:quantity\s+)?(?:to\s+)?(\d+|one|two|too|three|four|five|six|seven|eight|nine|ten)\b/i) ?? s.match(/\b(?:make it|make that|set it to|set that to|change it to)\s+(\d+|one|two|too|three|four|five|six|seven|eight|nine|ten)\b/i)
  const quantity=numberFrom(qty?.[1])
  const orderQty=numberFrom(s.match(/\b(?:order|add|want|like|get|bring)\s+(?:me\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|dozen)\b/)?.[1] ?? s.match(/^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|dozen)\s+[a-z]/)?.[1] ?? s.match(/\bfor\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/)?.[1])
  const diet=s.match(/\b(jain|eggetarian|non[- ]?veg(?:etarian)?|vegetarian|veg(?:etarian)?)\b/)?.[1]
  const normalizedDiet:Intent['diet']=diet?.startsWith('jain')?'jain':diet?.startsWith('egg')?'eggetarian':diet?.startsWith('non')?'nonveg':diet?'veg':undefined
  const {allergens}=exclusionList(s)
  const under=s.match(/\b(?:under|below|less than|max(?:imum)?(?: budget)?)\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)/)?.[1]
  const eta=s.match(/\b(?:within|in|arrive(?:s)? in|under)\s*(\d+)\s*(?:minutes?|mins?)\b/)?.[1]
  const spiceLow=s.match(/\b(?:at least|minimum|min)\s*(\d+)\s*(?:out of\s*5\s*)?spice\b/)?.[1]
  const spiceHigh=s.match(/\b(?:at most|maximum|max)\s*(\d+)\s*(?:out of\s*5\s*)?spice\b/)?.[1]
  const lessSpicy=/\b(?:less spicy|milder|mild|not (?:too )?spicy)\b/.test(s)
  const filters:Partial<Intent>={...(normalizedDiet?{diet:normalizedDiet}:{}),...(allergens.length?{allergens}:{}),...(under?{under:Number(under),max_total:Number(under)}:{}),...(eta?{max_eta:Number(eta)}:{}),...(spiceLow?{min_spice:Number(spiceLow)}:{}),...(spiceHigh?{max_spice:Number(spiceHigh)}:{}),...(lessSpicy?{lessSpicy:true}:{})}
  const restaurant=s.match(/\b(?:from|at)\s+([a-z][a-z0-9 '&-]{1,40}?)(?=\s+(?:for|with|and|please|,|$))/)?.[1]?.trim()
  if(/\b(?:track|where is|status of)\b/.test(s))return{action:'track',...filters}
  if(/\b(?:cancel|stop)\b/.test(s))return{action:'cancel',...filters}
  if(/\b(?:remove|delete)\b/.test(s))return{action:'remove',...(id?{dish_id:id}:{}),...filters}
  if(/\b(?:swap|replace|instead of|change .* for)\b/.test(s)){
    const m=s.match(/\b(?:swap|replace)\s+(.+?)\s+(?:for|with|to)\s+(.+?)(?:\s+(?:please|instead))?$/)
    return{action:'swap',...(m?{target:cleanQuery(m[1])||m[1].trim(),query:cleanQuery(m[2])||undefined}:{target:cleanQuery(s.replace(/\b(?:swap|replace)\b/g,''))}),...filters}
  }
  if(quantity!==undefined && (id||/\b(?:make it|make that|set|change|update)\b/.test(s)))return{action:'set',...(id?{dish_id:id}:{}),quantity,...filters}
  if(/\b(?:view|show|what(?:'s| is) in|see)\s+(?:my\s+)?cart\b/.test(s)||/\bcart\b/.test(s)&&/\b(?:view|show|what|check)\b/.test(s))return{action:'view',...filters}
  if(/\b(?:add|order|want|i'd like|i would like|get me|bring me)\b/.test(s)||orderQty!==undefined||Object.keys(filters).length>0){
    const query=cleanQuery(s.replace(/\b(?:no|without|free of|exclude|excluding)\s+(?:any\s+)?(?:peanuts?|groundnuts?|dairy|milk|shellfish|prawns?|shrimp|gluten|wheat|soy|soya|tree[ _-]nuts?|nuts?|eggs?)(?:\s*(?:,\s*(?:and |or )?|and |or |\/|&)\s*(?:peanuts?|groundnuts?|dairy|milk|shellfish|prawns?|shrimp|gluten|wheat|soy|soya|tree[ _-]nuts?|nuts?|eggs?))*\b/g,' ').replace(/\b(?:under|below|less than|max(?:imum)?(?: budget)?)\s*(?:₹|rs\.?\s*)?\d+(?:\.\d+)?/g,' ').replace(/\b(?:within|in|arrive(?:s)? in|under)\s*\d+\s*(?:minutes?|mins?)\b/g,' '))
    const result:Intent={action:'search',...(query?{query}:{}),...(id?{dish_id:id}:{}),...((orderQty??quantity)!==undefined?{quantity:orderQty??quantity}:{})}
    Object.assign(result,filters)
    if(restaurant)result.restaurant=restaurant
    return result
  }
  if(/\b(?:cart|basket)\b/.test(s))return{action:'view',...filters}
  if(/\?$/.test(s)||!cleanQuery(s)||/\b(?:something|anything|recommend|suggest)\b/.test(s))return{action:'clarify',...filters}
  return{action:'search',...(cleanQuery(s)?{query:cleanQuery(s)}:{}),...filters}
}
