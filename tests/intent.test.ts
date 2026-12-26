import {describe,expect,it} from 'vitest'
import {parseIntent,stripBudgetClauses} from '../apps/server/src/intent.js'
import {unknownExclusion} from '../apps/server/src/hinglish.js'

describe('parseIntent',()=>{
  it('extracts ordering query and deterministic constraints',()=>{
    expect(parseIntent('order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian')).toMatchObject({action:'search',diet:'veg',allergens:['peanut'],under:300,max_total:300,max_eta:30})
    expect(parseIntent('a vegetarian dinner without dairy under 350')).toMatchObject({action:'search',diet:'veg',allergens:['dairy'],under:350})
    expect(parseIntent('order 10 paneer biryanis for the office')).toMatchObject({action:'search',quantity:10,query:'paneer biryanis office'})
    expect(parseIntent('get me a light jain lunch')).toMatchObject({action:'search',diet:'jain'})
  })
  it('handles quantity changes with IDs and conversational referents',()=>{
    expect(parseIntent('set D0001 to 2')).toEqual({action:'set',dish_id:'D0001',quantity:2})
    expect(parseIntent('add D0001')).toMatchObject({action:'search',dish_id:'D0001'})
    expect(parseIntent('make it two')).toEqual({action:'set',quantity:2})
    expect(parseIntent('make it two').dish_id).toBeUndefined()
  })
  it('routes swap, remove, tracking, cancellation and cart requests',()=>{
    expect(parseIntent('swap paneer for tofu')).toMatchObject({action:'swap',target:'paneer',query:'tofu'})
    expect(parseIntent('swap it for something less spicy')).toMatchObject({action:'swap',target:'it',lessSpicy:true})
    expect(parseIntent('remove D0001')).toEqual({action:'remove',dish_id:'D0001'})
    expect(parseIntent('track my order')).toEqual({action:'track'})
    expect(parseIntent('cancel my order')).toEqual({action:'cancel'})
    expect(parseIntent('show my cart')).toEqual({action:'view'})
  })
  it('keeps exclusions and preference constraints alongside intent actions',()=>{
    expect(parseIntent('chicken biryani for two, no peanuts, I am vegetarian')).toMatchObject({action:'search',query:'chicken biryani',quantity:2,allergens:['peanut'],diet:'veg'})
    expect(parseIntent('order a dish that arrives in 20 minutes without soy')).toMatchObject({action:'search',max_eta:20,allergens:['soy']})
    expect(parseIntent('I want desserts')).toMatchObject({action:'search',query:'desserts'})
  })
  it('asks for clarification when no item or usable preference is stated',()=>{
    expect(parseIntent('')).toEqual({action:'clarify'})
    expect(parseIntent('something nice')).toEqual({action:'clarify'})
    expect(parseIntent('do you have food?')).toEqual({action:'clarify'})
  })
})

describe('Hinglish safe mapping',()=>{
  it('normalizes a mixed-language request, preserving constraints',()=>{
    expect(parseIntent('Mujhe spicy dosa chahiye 300 rupaye se kam, 30 min mein, moongfali nahi, veg hoon')).toMatchObject({action:'search',query:'dosa',diet:'veg',allergens:['peanut'],under:300,max_eta:30,min_spice:4})
    expect(parseIntent('mujhe dosa chahiye bina peanut aur doodh')).toMatchObject({action:'search',allergens:['peanut','dairy']})
    expect(parseIntent('\u092e\u0941\u091d\u0947 \u0921\u094b\u0938\u093e \u091a\u093e\u0939\u093f\u090f \u0969\u0966\u0966 \u0930\u0941\u092a\u092f\u0947 \u0938\u0947 \u0915\u092e')).toMatchObject({action:'search',query:'dosa',under:300})
    expect(parseIntent('do kar do')).toEqual({action:'set',quantity:2})
    expect(parseIntent('Mujhe Jain khana chahiye bina doodh 400 ke andar')).toMatchObject({action:'search',diet:'jain',allergens:['dairy'],under:400})
  })
})

describe('natural constraints under adversarial wording',()=>{
  it('preserves all known aliases in multi-ingredient exclusions',()=>{
    expect(parseIntent('order dosa without groundnuts, milk, and wheat')).toMatchObject({query:'dosa',allergens:['peanut','dairy','gluten']})
    expect(parseIntent('order dosa without nuts')).toMatchObject({allergens:['peanut','tree_nut']})
    expect(parseIntent('order dosa dairy-free')).toMatchObject({query:'dosa',allergens:['dairy']})
  })
  it('does not mistake negated spice preference for a spicy request',()=>{
    const request=parseIntent('order dosa not spicy under 300')
    expect(request).toMatchObject({query:'dosa',max_spice:2})
    expect(request.min_spice).toBeUndefined()
  })
  it('honours quantities in everyday phrasing',()=>{
    expect(parseIntent('I want two dosas')).toMatchObject({query:'dosas',quantity:2})
    expect(parseIntent('3 idlis')).toMatchObject({query:'idlis',quantity:3})
    expect(parseIntent('get me ten paneer biryanis')).toMatchObject({quantity:10,query:'paneer biryanis'})
  })
  it('separates restaurant names and recommendation words from the dish query',()=>{
    expect(parseIntent('order dosa from Dosa Junction 97')).toMatchObject({query:'dosa',restaurant:'dosa junction 97'})
    expect(parseIntent('order from Spice House 7, whatever they recommend')).toMatchObject({action:'search',restaurant:'spice house 7'})
  })
})


  it('distinguishes strict and inclusive spending limits without hiding allergies',()=>{
    for(const phrase of ['at most ₹300','budget is ₹300','budget of Rs 300','no more than ₹300','up to INR 300','maximum ₹300']){
      const request='add D0001, '+phrase+', no peanuts'
      const result=parseIntent(request)
      expect(result).toMatchObject({dish_id:'D0001',max_total:300,allergens:['peanut']})
      expect(result.under).toBeUndefined()
      expect(result.restaurant).toBeUndefined()
      expect(unknownExclusion(stripBudgetClauses(request))).toBe(false)
    }
    expect(parseIntent('add D0001 under ₹343.')).toMatchObject({under:343,max_total:343})
    expect(parseIntent('add D0001, at most ₹1,000.50')).toMatchObject({max_total:1000.50})
    expect(parseIntent('dosa within 30 minutes')).toMatchObject({max_eta:30})
    expect(parseIntent('dosa at most 2 spice').max_total).toBeUndefined()
    expect(parseIntent('dosa at most 2 spice').max_spice).toBe(2)
    expect(unknownExclusion(stripBudgetClauses('add D0001 no more than ₹300, without peanuts and sesame'))).toBe(true)
  })

it('normalizes spoken Hindi connectors and bounded number phrases without inventing Tika',()=>{
  for(const text of [
    'Mujhe Teekha khana chahiye wo bhi 300 ke andar',
    'Mujhe teekha khana chahiye woh bhi teen sau ke andar',
    'Mujhe teekha khana chahiye vo bhi teen sau rupaye se kam',
    'मुझे तीखा खाना चाहिए वो भी तीन सौ के अंदर',
    'Something spicy under 300'
  ]){
    const result=parseIntent(text)
    expect(result).toMatchObject({action:'search',min_spice:4,under:300,max_total:300})
    expect(result.query).toBeUndefined()
  }
  expect(parseIntent('Mujhe teekha khana chahiye woh bhi teen sau ke andar aur tees minute mein')).toMatchObject({min_spice:4,under:300,max_eta:30})
  expect(parseIntent('Mujhe Tika khana chahiye 300 ke andar')).toMatchObject({query:'tika',under:300})
  expect(parseIntent('Mujhe Tika khana chahiye 300 ke andar').min_spice).toBeUndefined()
  expect(parseIntent('Mujhe teekha khana chahiye wo bhi 300 ke andar bina peanuts')).toMatchObject({allergens:['peanut'],under:300,min_spice:4})
})

 it('retains dish and spending limit for alternate spoken Hindi transliterations',()=>{
   for(const text of ['Mujhe Garma Garam dosa chahie vah bhi 300 ke andar','Mughe Garma Garam dosa chahie vah bhi 300 ke andar']){
     expect(parseIntent(text)).toMatchObject({action:'search',query:'garma garam dosa',under:300,max_total:300})
   }
   expect(parseIntent('garma garam dosa')).toMatchObject({action:'search',query:'garma garam dosa'})
 })
