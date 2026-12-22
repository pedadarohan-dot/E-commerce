import { z } from 'zod'

const allergy = z.string().trim().toLowerCase().transform(name =>
  name.replace(/[ -]/g, '_').replace(/^(peanut|egg|tree_nut)s$/, '$1')
).pipe(z.enum(['peanut','egg','tree_nut','dairy','gluten','shellfish','soy']))

export const evalProfile = z.object({
  city: z.enum(['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune']),
  diet: z.enum(['veg','jain','eggetarian','nonveg']),
  allergens: z.array(allergy).max(20).transform(values => [...new Set(values)].sort()),
  budget: z.number().positive().max(1_000_000).multipleOf(0.01)
}).strict()

export const profile = evalProfile.extend({ address: z.string().trim().min(1).max(300) })
export const editProfile = profile.partial().extend({
  coordinates:z.strictObject({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).optional()
}).refine(value => Object.keys(value).length > 0)
export const login = z.object({
  email: z.string().trim().max(254).email().toLowerCase(),
  password: z.string().min(12).max(128)
}).strict()
export const signup = login.extend({ profile })
export type Profile = z.infer<typeof evalProfile> & {address?: string}
