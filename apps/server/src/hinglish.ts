// Bounded, explicit phrase mapping. Unknown Hindi text is not silently discarded.
export function normalizeHinglish(value:string):string {
  let s=value.trim().toLowerCase()
  const words=[["\u0935\u094b \u092d\u0940","wo bhi"],["\u0935\u0939 \u092d\u0940","woh bhi"],["\u0924\u0940\u0928 \u0938\u094c","teen sau"],["\u0924\u0940\u0938","tees"],["\u092e\u0941\u091d\u0947","mujhe"],["\u091a\u093e\u0939\u093f\u090f","chahiye"],["\u091a\u093e\u0939\u093f\u092f\u0947","chahiye"],["\u0926\u094b \u0915\u0930 \u0926\u094b","do kar do"],["\u092c\u093f\u0928\u093e","bina"],["\u0930\u0941\u092a\u092f\u0947","rupaye"],["\u0938\u0947 \u0915\u092e","se kam"],["\u0915\u0947 \u0905\u0902\u0926\u0930","ke andar"],["\u092e\u093f\u0928\u091f","min"],["\u092e\u0947\u0902","mein"],["\u092e\u0942\u0902\u0917\u092b\u0932\u0940","moongfali"],["\u0928\u0939\u0940\u0902","nahi"],["\u0926\u0942\u0927","doodh"],["\u0936\u093e\u0915\u093e\u0939\u093e\u0930\u0940","shakahari"],["\u091c\u0948\u0928","jain"],["\u0921\u094b\u0938\u093e","dosa"],["\u092c\u093f\u0930\u092f\u093e\u0928\u0940","biryani"],["\u092a\u0928\u0940\u0930","paneer"],["\u0907\u0921\u0932\u0940","idli"],["\u0924\u0940\u0916\u093e","teekha"],["\u0914\u0930","aur"],["\u0939\u0942\u0901","hoon"],["\u0939\u0942\u0902","hoon"],["\u0939\u0948","hai"],["\u0916\u093e\u0928\u093e","khana"]]
  for(const [word,roman] of words)s=s.replaceAll(word,roman)
  s=s.replace(/[\u0966-\u096f]/g,c=>String(c.charCodeAt(0)-0x0966))
  s=s.replace(/\u0939\u093e\u0901|\u0939\u093e\u0902/gu,'haan').replace(/\u0928\u0939\u0940\u0902/gu,'nahi')
  if(/^(?:haan|han|ha|ji haan|yes)[.!]?$/i.test(s))return 'yes'
  if(/^(?:nahi|nahin|na|no)[.!]?$/i.test(s))return 'no'
  s=s.replace(/\b(?:do|2)\s+(?:kar|kr)\s+(?:do|dijiye)\b/g,'make it two')
    .replace(/\b(?:ek|one)\s+(?:kar|kr)\s+(?:do|dijiye)\b/g,'make it one')
    .replace(/\b(?:teen|3)\s+(?:kar|kr)\s+(?:do|dijiye)\b/g,'make it three')
    .replace(/\b(?:moongfali|mungfali|mufali|groundnuts?)\b/g,'peanut')
    .replace(/\b(?:doodh|dudh)\b/g,'dairy').replace(/\banda\b/g,'egg')
    .replace(/\b(?:bina|bagair)\s+/g,'without ')
    .replace(/\b(peanuts?|dairy|eggs?|gluten|soy|shellfish|tree nuts?)\s+(?:mat\s+(?:dalna|daalna)|nahi|nahin|ke bina|se allergy(?: hai)?|allergy hai)\b/g,'without $1')
    .replace(/\b(?:kam teekha|kam tikha|kam spicy)\b/g,'less spicy')
    .replace(/\b(?:zyada teekha|teekha|tikha|masaledar)\b/g,'spicy')
    .replace(/\b(?:shakahari|vegetarian hoon|veg hoon)\b/g,'vegetarian')
    .replace(/\b(?:jain khana|jain food)\b/g,'jain')
    // Bounded spoken-number forms, only in explicit money/time contexts.
    .replace(/\b(?:teen|tin)\s+sau(?=\s*(?:(?:rupaye|rupees?|rs\.?)\s*(?:se kam|ke andar|tak)|se kam|ke andar|tak)\b)/g,'300')
    .replace(/\btees(?=\s*(?:min(?:ute)?s?|minute)\b)/g,'30')
    .replace(/(?:\b(?:inr|rs\.?)\s*|\u20b9\s*)?(\d+(?:\.\d+)?)\s*(?:rupaye|rupees?|rs\.?)?\s+(?:se kam|ke andar|tak)\b/g,'under $1')
    .replace(/\b(\d+)\s*(?:min(?:ute)?s?|minute)\s*(?:mein|me|ke andar|tak)\b/g,'within $1 minutes')
    // “Wo bhi” means “that too” when immediately introducing a limit.
    // Do not erase it from a free-form dish, negation, or referent.
    .replace(/\b(?:(?:aur|and)\s+)?(?:wo|woh|vo|voh|vah)\s+bhi\s+(?=(?:under|within)\s+\d)/g,' ')
    .replace(/\b(?:mujhe|mughe|mere liye|humko|mujhko)\b/g,' ')
    .replace(/\b(?:chahiye|chahie|chahye|la do|le aao|mangao|mangwa do|dijiye|de do|karna hai)\b/g,' ')
    .replace(/\baur\b/g,' and ')
    .replace(/\b(?:kuch|khana|hai|hoon|hun|please)\b/g,' ')
  return s.replace(/\s+/g,' ').trim()
}

export function isHinglish(raw:string):boolean{
  return /[\u0900-\u097f]|\b(?:mujhe|mughe|garma garam|mere liye|chahiye|chahie|khana|haan|han|nahi|nahin|bina|rupaye|moongfali|teekha|tikha|kar do|mein|hoon)\b/i.test(raw)
}
export function explicitApproval(raw:string):boolean{
  return /^(?:yes|haan|han|ha|ji haan|\u0939\u093e\u0901|\u0939\u093e\u0902)[.!]?$/iu.test(raw.trim())
}

// Refuse to interpret unresolved negation/allergy clauses as permission.
export function unresolvedHinglish(text:string):boolean {
  return /[\u0900-\u097f]|\b(?:bina|bagair|nahi|nahin|mat)\b/i.test(text)
}

// Keep negated ingredient lists fail-closed, including third and later items.
// Only tags actually represented in the organiser dataset are accepted.
const exclusionHead=/\b(?:no|without|free of|exclude|excluding|allergic to|allergy to|avoid)\s+(?:any\s+)?/gi
const known=/^(peanuts?|groundnuts?|dairy|milk|shellfish|prawns?|shrimp|gluten|wheat|soy|soya|tree[ _-]nuts?|nuts?|eggs?)\b/i
const boundary=/^(?:(?:i|we)\s+(?:am|are|have|want|would|prefer)|under\b|within\b|in\s+\d|for\b|please\b|veg(?:etarian)?\b|jain\b|non[- ]?veg\b|eggetarian\b|no\b|without\b|exclude\b|avoid\b|allergic\b|allergy\b)/i

export function exclusionList(text:string):{allergens:string[],unknown:boolean}{
  const allergens=new Set<string>()
  let unknown=false
  for(const m of text.matchAll(exclusionHead)){
    let tail=text.slice(m.index!+m[0].length)
    // Treat every element in a comma/and/or/slash list as an exclusion until
    // a recognised new request clause starts. Never silently discard a tag.
    while(tail){
      const item=tail.match(known)
      if(!item){unknown=true;break}
      const v=item[1].toLowerCase().replace(/s$/,'').replace(/[ _-]/g,' ')
      if(v==='nut'){allergens.add('peanut');allergens.add('tree_nut')}
      else allergens.add(({groundnut:'peanut',milk:'dairy',prawn:'shellfish',shrimp:'shellfish',wheat:'gluten',soya:'soy','tree nut':'tree_nut'} as Record<string,string>)[v]??v)
      tail=tail.slice(item[0].length).trimStart()
      const separator=tail.match(/^(?:,\s*(?:(?:and|or)\s+)?|\/\s*|&\s*|(?:and|or)\s+)/i)
      if(!separator){
        // Adjacent known tags are still a list. An unrecognised adjacent
        // ingredient is ambiguous; do not assume it is harmless.
        if(known.test(tail))continue
        if(/^[a-z]/i.test(tail)&&!boundary.test(tail)&&!/^(?:in (?:it|my|the)\b|at all\b|included\b|on top\b|from\b)/i.test(tail))unknown=true
        break
      }
      tail=tail.slice(separator[0].length).trimStart()
      if(!tail||boundary.test(tail))break
    }
  }
  return {allergens:[...allergens],unknown}
}
export function unknownExclusion(text:string):boolean {
  // Unknown '-free' suffixes must not evade the same policy, including
  // when the user names an exact dish ID. 'Free of' is handled above.
  for(const m of text.matchAll(/\b([a-z][a-z_-]*(?: nuts?)?)[ -]free\b/gi)){
    const match=m[1].match(known)
    if(!match||match[0].length!==m[1].length)return true
  }
  return exclusionList(text).unknown
}
