import { z } from 'zod'
import { limits } from '../../../packages/commerce/src/catalog.js'

const money = z.number().nonnegative()
const count = z.number().int().nonnegative()
const location = {
  city: z.string(),
  estimated_from: z.enum(['city_center', 'coordinates'])
}
const dish = z.object({
  dish_id: z.string(), name: z.string(), price: money, rating: z.number(),
  veg_type: z.string(), jain_friendly: z.boolean(), spice_level: count,
  allergens: z.array(z.string()), eta_minutes: count, eligible: z.boolean(),
  reason: z.string().nullable()
})
const restaurant = z.object({
  restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(),
  is_open: z.boolean(), open_hours: z.string(), dishes: z.array(dish)
})
export const browseOutput = z.object({ ...location, restaurants: z.array(restaurant) })
const line = z.object({
  dish_id: z.string(), name: z.string(), quantity: count, price: money, line_total: money
})
export const cartOutput = z.object({
  ...location, version: count, restaurant_id: z.string().nullable(), restaurant: z.string().nullable(),
  // Output values are canonical already. Input normalization transforms cannot
  // be expressed in the JSON Schema advertised to external MCP clients.
  constraints: limits.extend({allergens:z.array(z.string()).optional()}),
  budget: money, lines: z.array(line), subtotal: money, total: money, eta_minutes: count
})
export const previewOutput = z.object({
  summary: cartOutput, confirmation_id: z.string(), expires_at: z.string(), requires_second_approval: z.boolean()
})
const status = z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'])
export const placeOutput = z.object({
  status: z.union([status, z.literal('SECOND_APPROVAL_REQUIRED')]),
  order_id: z.string().optional(), placed_at: z.string().optional(), demo: z.boolean().optional(),
  summary: cartOutput.optional(), replayed: z.literal(true).optional(),
  challenge: z.string().optional(), total: money.optional(), expires_at: z.string().optional()
})
const orderSummary = cartOutput.extend({
  address: z.string(), latitude: z.number().nullable(), longitude: z.number().nullable()
})
export const trackOutput = z.object({
  order_id: z.string(), status, summary: orderSummary, placed_at: z.string(), demo: z.boolean(),
  events: z.array(z.object({ sequence: z.union([z.string(), z.number()]), status, occurred_at: z.string() }))
})
