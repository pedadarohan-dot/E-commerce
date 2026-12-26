type Period='breakfast'|'lunch'|'snack'|'dinner'|'late-night'
const centers:Record<string,[number,number]>={Bengaluru:[12.97,77.59],Mumbai:[19.08,72.88],Delhi:[28.61,77.21],Hyderabad:[17.39,78.49],Chennai:[13.08,80.27],Pune:[18.52,73.86]}
const periods:Record<Period,RegExp>={
  breakfast:/dosa|idli|upma|poha|paratha|uttapam/i,
  lunch:/rice|biryani|thali|dal|roti|curry/i,
  snack:/samosa|pakora|sandwich|chaat|momo|roll/i,
  dinner:/biryani|thali|curry|roti|noodle|rice/i,
  'late-night':/idli|dosa|sandwich|soup|upma/i
}
export function localPeriod(now=new Date()):Period{
  const hour=new Date(now.getTime()+330*60_000).getUTCHours()
  return hour<5?'late-night':hour<11?'breakfast':hour<15?'lunch':hour<18?'snack':hour<23?'dinner':'late-night'
}
export function contextualRequest(text:string){
  // Opt-in contextual suggestion, never an implicit override of a named dish.
  const weatherPhrase=String.raw`(?:(?:today['’]s|the current|the|this) )?weather`
  const request=String.raw`(?:(?:can|could|would) you )?(?:(?:suggest|recommend) (?:something|a meal|food)|what should i eat|what food is good)`
  const m=text.match(new RegExp(String.raw`^(?:${request} (?:for|in|based on) ${weatherPhrase}|(?:based on|given|considering) ${weatherPhrase}[, ]+${request}|(?:suggest|recommend) (?:something|a meal|food) for (?:right )?now)(?=\s|[,.!?]|$)`,'i'))
  return m?{weather:/weather/i.test(m[0]),rest:text.slice(m[0].length).replace(/^[,.!?\s]+/,'').trim()}:undefined
}
type Forecast={temperature:number,code:number}
const cache=new Map<string,{until:number,forecast?:Forecast}>()
async function weather(city:string):Promise<Forecast|undefined>{
  const point=centers[city];if(!point)return
  const stored=cache.get(city);if(stored&&stored.until>Date.now())return stored.forecast
  // Only the fixed city-centre coordinate leaves the service, not the user address.
  cache.set(city,{until:Date.now()+60_000})
  try{
    const url=new URL('https://api.open-meteo.com/v1/forecast')
    url.search=new URLSearchParams({latitude:String(point[0]),longitude:String(point[1]),current:'temperature_2m,weather_code',timezone:'Asia/Kolkata'}).toString()
    const response=await fetch(url,{signal:AbortSignal.timeout(2500)})
    if(!response.ok)return
    const {current}=await response.json()
    if(typeof current?.temperature_2m!=='number'||!Number.isFinite(current.temperature_2m)||!Number.isInteger(current?.weather_code))return
    const forecast={temperature:current.temperature_2m,code:current.weather_code}
    cache.set(city,{until:Date.now()+15*60_000,forecast})
    return forecast
  }catch{return undefined}
}
export function contextualPreference(period:Period,forecast?:Forecast){
  const wet=forecast&&((forecast.code>=51&&forecast.code<=67)||(forecast.code>=80&&forecast.code<=99))
  const cold=forecast&&forecast.temperature<=20
  const hot=forecast&&forecast.temperature>=32
  const pattern=wet||cold?/soup|rasam|sambar|pakora|samosa|chai|curry/i:hot?/lassi|salad|curd|lemon|juice|raita/i:periods[period]
  return {pattern,label:wet?'rainy':cold?'cool':hot?'hot':forecast?'moderate':period}
}
export async function suggestContext(city:string,wantsWeather:boolean){
  const period=localPeriod()
  const current=wantsWeather?await weather(city):undefined
  const choice=contextualPreference(period,current)
  const forecast=current?'City-centre forecast: '+Math.round(current.temperature)+' C ('+choice.label+'). Weather: Open-Meteo. ':wantsWeather?'Weather unavailable; using the time of day. ':''
  return {pattern:choice.pattern,label:forecast+'Suggestion for '+period+' (IST). '}
}
