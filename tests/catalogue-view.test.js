import {describe, expect, it} from 'vitest'
import {groupOffers} from '../apps/web/catalogue-view.mjs'

const offer=(id,name,price,eta,rating,extra={})=>({dish_id:id,name,price,eta_minutes:eta,rating,eligible:true,...extra})
const rows=[
  offer('D1','Masala Dosa',150,20,4.6,{restaurant:'A',allergens:[]}),
  offer('D2',' masala  dosa ',120,30,4.4,{restaurant:'B',allergens:['dairy']}),
  offer('D3','Masala Dosa (Combo)',170,15,4.1),
  offer('D4','Idli',90,10,4.9),
  offer('D5','Masala Dosa',80,10,5,{eligible:false}),
]
describe('storefront catalogue',()=>{
  it('renders one card per name while retaining every unique eligible offer and its safety fields',()=>{
    const groups=groupOffers([...rows,rows[0]])
    expect(groups.map(g=>g.key)).toEqual(['masala dosa','masala dosa (combo)','idli'])
    expect(groups[0].offers.map(o=>o.dish_id)).toEqual(['D1','D2'])
    expect(groups[0].offers[1].allergens).toEqual(['dairy'])
    expect(groups.flatMap(g=>g.offers.map(o=>o.dish_id)).sort()).toEqual(['D1','D2','D3','D4'])
  })
  it('preserves distinct combos and sorts by the best eligible offer in each group',()=>{
    expect(groupOffers(rows,'price').map(g=>g.offers[0].dish_id)).toEqual(['D4','D2','D3'])
    expect(groupOffers(rows,'eta').map(g=>g.offers[0].dish_id)).toEqual(['D4','D3','D1'])
    expect(groupOffers(rows,'rating').map(g=>g.offers[0].dish_id)).toEqual(['D4','D1','D3'])
    expect(groupOffers([])).toEqual([])
  })
})
