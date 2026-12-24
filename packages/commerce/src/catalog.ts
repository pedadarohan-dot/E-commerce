import type { Pool, PoolClient } from 'pg'
import { connectWithRetry } from './connect.js'
import { z } from 'zod'
import { evalProfile } from '../../contracts/src/index.js'

export class Rejection extends Error {
  constructor(public code: string, message: string, public status = 409) { super(message) }
}
export function requireThat(ok: unknown, code: string, message: string, status = 409): asserts ok {
  if (!ok) throw new Rejection(code, message, status)
}

const centers = {
  Bengaluru: [12.9716,77.5946], Mumbai: [19.076,72.8777], Delhi: [28.6139,77.209],
  Hyderabad: [17.385,78.4867], Chennai: [13.0827,80.2707], Pune: [18.5204,73.8567]
} as const
export type Customer = {
  user_id:string, city:keyof typeof centers, latitude:number|null, longitude:number|null,
  budget_paise:number, diet:string, allergens:string[], address:string, revision:number
}
export type Dish = {
  id:string, restaurant_id:string, name:string, veg_type:string, jain_friendly:boolean,
  spice_level:number, allergens:string[], price_paise:number, prep_minutes:number,
  rating:number, restaurant:string, restaurant_rating:number, city:string, cuisine:string,
  is_open:boolean, open_hours:string, lat:number, lng:number
}
export const limits = z.strictObject({
  diet:evalProfile.shape.diet.optional(), allergens:evalProfile.shape.allergens.optional(),
  max_total:evalProfile.shape.budget.optional(), under:evalProfile.shape.budget.optional(),
  max_eta:z.number().int().positive().optional()
})
export type Limits = z.infer<typeof limits>
export const filters = z.strictObject({
  city:evalProfile.shape.city.optional(), cuisine:z.string().trim().min(1).max(80).optional(),
  min_rating:z.coerce.number().min(0).max(5).optional(),
  max_price:z.coerce.number().positive().optional(), max_eta:z.coerce.number().int().positive().optional(),
  min_spice:z.coerce.number().int().min(0).max(5).optional(),
  max_spice:z.coerce.number().int().min(0).max(5).optional(),
  diet:evalProfile.shape.diet.optional(),
  allergens:z.preprocess(v => typeof v === 'string' ? v.split(',') : v,evalProfile.shape.allergens).optional()
})
export const paise = (amount:number) => Math.round(amount * 100)
export function eta(p:Customer,d:Dish) {
  const [lat,lng] = centers[p.city]
  const a = p.latitude ?? lat, b = p.longitude ?? lng
  const rad = Math.PI / 180
  const h = Math.sin((d.lat-a)*rad/2)**2 + Math.cos(a*rad)*Math.cos(d.lat*rad)*Math.sin((d.lng-b)*rad/2)**2
  return d.prep_minutes + Math.ceil(60 * 12742 * Math.asin(Math.sqrt(Math.min(1,h))) / 25)
}

export function blocked(p:Customer,d:Dish, rules:Limits) {
  if (d.city !== p.city) return 'CITY'
  if (!d.is_open) return 'CLOSED'
  const tags = evalProfile.shape.allergens.safeParse(d.allergens)
  if (!['veg','egg','nonveg'].includes(d.veg_type) || !tags.success ||
      typeof d.jain_friendly !== 'boolean') return 'UNKNOWN_SAFETY'
  for (const diet of [p.diet,rules.diet]) {
    if (diet === 'jain' && !d.jain_friendly) return 'DIET'
    if ((diet === 'veg' || diet === 'jain') && d.veg_type !== 'veg') return 'DIET'
    if (diet === 'eggetarian' && d.veg_type === 'nonveg') return 'DIET'
  }
  const avoid = new Set([...p.allergens,...rules.allergens ?? []])
  if (tags.data.some(x=>avoid.has(x)) || (avoid.has('egg') && d.veg_type === 'egg')) return 'ALLERGEN'
  if (rules.max_eta !== undefined && eta(p,d)>rules.max_eta) return 'ETA'
}

export async function owned<T>(pool:Pool,id:string,work:(db:PoolClient,p:Customer)=>Promise<T>) {
  const db = await connectWithRetry(() => pool.connect())
  try {
    await db.query('BEGIN')
    const {rows} = await db.query<Customer>('SELECT * FROM profiles WHERE user_id=$1 FOR UPDATE',[id])
    requireThat(rows[0],'AUTH','Sign in again.',401)
    const result = await work(db,rows[0])
    await db.query('COMMIT')
    return result
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally { db.release() }
}

// Never select free-text descriptions into the commerce or assistant response.
export async function dishes(db:PoolClient,city:string, ids?:string[]) {
  return (await db.query<Dish>(`SELECT d.*, d.rating::float8 AS rating, r.name AS restaurant,
    r.rating::float8 AS restaurant_rating,r.city,r.cuisine,r.is_open,r.open_hours,r.lat,r.lng
    FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
    WHERE r.city=$1 AND ($2::text[] IS NULL OR d.id=ANY($2))
    ORDER BY d.id `+(ids ? 'FOR SHARE OF d,r' : ''),[city,ids])).rows
}

export function browse(pool:Pool,id:string,q:z.infer<typeof filters>,restaurant?:string) {
  return owned(pool,id,async(db,p)=>{
    const all = (await dishes(db,p.city)).filter(d=>!restaurant || d.restaurant_id===restaurant)
    requireThat(all.length || !restaurant,'NOT_FOUND','Choose a restaurant in your city.',404)
    const groups = new Map<string, {restaurant_id:string,name:string,cuisine:string,rating:number,
      is_open:boolean,open_hours:string,dishes:ReturnType<typeof present>[]}>()
    function present(d:Dish) {
      const reason = blocked(p,d,q) ?? (d.price_paise>p.budget_paise ? 'BUDGET' : null)
      return {dish_id:d.id,name:d.name,price:d.price_paise/100,rating:d.rating,veg_type:d.veg_type,
        jain_friendly:d.jain_friendly,spice_level:d.spice_level,allergens:d.allergens,
        eta_minutes:eta(p,d),eligible:!reason,reason}
    }
    for (const d of all) {
      if ((q.city && q.city!==p.city) || (q.cuisine && d.cuisine.toLowerCase()!==q.cuisine.toLowerCase())
        || d.restaurant_rating < (q.min_rating ?? 0) || d.price_paise>paise(q.max_price ?? Infinity)
        || d.spice_level<(q.min_spice ?? 0) || d.spice_level>(q.max_spice ?? 5)) continue
      const item = present(d)
      if (!item.eligible && (!restaurant || q.diet || q.allergens || q.max_eta)) continue
      const group = groups.get(d.restaurant_id) ?? {restaurant_id:d.restaurant_id,name:d.restaurant,
        cuisine:d.cuisine,rating:d.restaurant_rating,is_open:d.is_open,open_hours:d.open_hours,dishes:[] as ReturnType<typeof present>[]}
      group.dishes.push(item)
      groups.set(d.restaurant_id,group)
    }
    const results = [...groups.values()]
    for (const g of results) g.dishes.sort((a,b)=>b.rating-a.rating || a.eta_minutes-b.eta_minutes || a.dish_id.localeCompare(b.dish_id))
    return {city:p.city,estimated_from:p.latitude===null?'city_center':'coordinates',
      restaurants:results.sort((a,b)=>b.rating-a.rating || a.dishes[0].eta_minutes-b.dishes[0].eta_minutes || a.restaurant_id.localeCompare(b.restaurant_id))}
  })
}
