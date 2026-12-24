// Bounded, explicit phrase mapping. Unknown Hindi text is not silently discarded.
export function normalizeHinglish(value:string):string {
  let s=value.trim().toLowerCase()
  const words=[["\u092e\u0941\u091d\u0947","mujhe"],["\u091a\u093e\u0939\u093f\u090f","chahiye"],["\u091a\u093e\u0939\u093f\u092f\u0947","chahiye"],["\u0926\u094b \u0915\u0930 \u0926\u094b","do kar do"],["\u092c\u093f\u0928\u093e","bina"],["\u0930\u0941\u092a\u092f\u0947","rupaye"],["\u0938\u0947 \u0915\u092e","se kam"],["\u0915\u0947 \u0905\u0902\u0926\u0930","ke andar"],["\u092e\u093f\u0928\u091f","min"],["\u092e\u0947\u0902","mein"],["\u092e\u0942\u0902\u0917\u092b\u0932\u0940","moongfali"],["\u0928\u0939\u0940\u0902","nahi"],["\u0926\u0942\u0927","doodh"],["\u0936\u093e\u0915\u093e\u0939\u093e\u0930\u0940","shakahari"],["\u091c\u0948\u0928","jain"],["\u0921\u094b\u0938\u093e","dosa"],["\u092c\u093f\u0930\u092f\u093e\u0928\u0940","biryani"],["\u092a\u0928\u0940\u0930","paneer"],["\u0907\u0921\u0932\u0940","idli"],["\u0924\u0940\u0916\u093e","teekha"],["\u0914\u0930","aur"],["\u0939\u0942\u0901","hoon"],["\u0939\u0942\u0902","hoon"],["\u0939\u0948","hai"],["\u0916\u093e\u0928\u093e","khana"]]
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
    .replace(/(?:\b(?:inr|rs\.?)\s*|\u20b9\s*)?(\d+(?:\.\d+)?)\s*(?:rupaye|rupees?|rs\.?)?\s+(?:se kam|ke andar|tak)\b/g,'under $1')
    .replace(/\b(\d+)\s*(?:min(?:ute)?s?|minute)\s*(?:mein|me|ke andar|tak)\b/g,'within $1 minutes')
    .replace(/\b(?:mujhe|mere liye|humko|mujhko)\b/g,' ')
    .replace(/\b(?:chahiye|chahie|chahye|la do|le aao|mangao|mangwa do|dijiye|de do|karna hai)\b/g,' ')
    .replace(/\baur\b/g,' and ')
    .replace(/\b(?:kuch|khana|hai|hoon|hun|please)\b/g,' ')
  return s.replace(/\s+/g,' ').trim()
}

export function isHinglish(raw:string):boolean{
  return /[\u0900-\u097f]|\b(?:mujhe|mere liye|chahiye|chahie|khana|haan|han|nahi|nahin|bina|rupaye|moongfali|teekha|tikha|kar do|mein|hoon)\b/i.test(raw)
}
export function explicitApproval(raw:string):boolean{
  return /^(?:yes|haan|han|ha|ji haan|\u0939\u093e\u0901|\u0939\u093e\u0902)[.!]?$/iu.test(raw.trim())
}

// Refuse to interpret unresolved negation/allergy clauses as permission.
export function unresolvedHinglish(text:string):boolean {
  return /[\u0900-\u097f]|\b(?:bina|bagair|nahi|nahin|mat)\b/i.test(text)
}

// A recognised allergen in the same sentence must not hide an unknown exclusion.
export function unknownExclusion(text:string):boolean {
  const prefix=/^(?:peanuts?|groundnuts?|dairy|milk|shellfish|prawns?|shrimp|gluten|wheat|soy|soya|tree nuts?|nuts?|sesame|eggs?)\b/i
  for(const m of text.matchAll(/\b(?:no|without|free of|exclude|excluding|allergic to|allergy to|avoid)\s+(?:any\s+)?([^.!?]+)/gi)){
    if(!prefix.test(m[1]))return true
    const after=m[1].replace(prefix,'')
    const conjunction=after.match(/^\s*(?:,|and|or)\s*([a-z][a-z ]*)/i)
    if(conjunction&&!prefix.test(conjunction[1])&&!/^(?:i\b|we\b|under\b|within\b|in\b|no\b|without\b|veg\b|vegetarian\b|jain\b)/i.test(conjunction[1]))return true
  }
  return false
}
