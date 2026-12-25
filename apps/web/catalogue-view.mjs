// Group identical display names, never collapse distinct menu IDs or safety metadata.
export const dishNameKey = name => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN')

export function groupOffers(rows, sort = 'recommended') {
  const offers = [...new Map(rows.filter(d => d.eligible).map(d => [d.dish_id, d])).values()]
  const compare = {
    price: (a, b) => a.price - b.price,
    eta: (a, b) => a.eta_minutes - b.eta_minutes,
    rating: (a, b) => b.rating - a.rating,
  }[sort]
  if (compare) offers.sort(compare)
  const groups = new Map()
  for (const offer of offers) {
    const key = dishNameKey(offer.name)
    const group = groups.get(key) ?? {key, name: offer.name.trim(), offers: []}
    group.offers.push(offer)
    groups.set(key, group)
  }
  return [...groups.values()]
}
