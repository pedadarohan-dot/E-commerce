// Read-only independent audit of the original, checksum-pinned catalogue.
// This is NOT an alternate scoring rule or a replacement for the 40-case run.
/* global fetch */
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import process from 'node:process'
import {unzipSync,strFromU8} from 'fflate'

const expected='c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f'
const archive=process.env.TWIGGY_ZIP
  ? new Uint8Array(await readFile(process.env.TWIGGY_ZIP))
  : new Uint8Array(await (async()=>{
    const response=await fetch('https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip')
    if(!response.ok)throw Error('Organizer archive unavailable')
    return response.arrayBuffer()
  })())
if(createHash('sha256').update(archive).digest('hex')!==expected)throw Error('Organizer archive checksum mismatch')
const files=unzipSync(archive)
const json=name=>JSON.parse(strFromU8(files['twiggy_genie_v1/'+name+'.json']))
const dishes=json('dishes'),restaurants=json('restaurants'),intents=json('intents')
const byId=new Map(restaurants.map(r=>[r.id,r]))
const match=(city,query)=>dishes.filter(d=>byId.get(d.restaurant_id)?.city===city&&d.name.toLowerCase().includes(query))
const dessert=(city)=>dishes.filter(d=>byId.get(d.restaurant_id)?.city===city&&byId.get(d.restaurant_id)?.cuisine==='Desserts'&&d.price<150)
const audit={
  archive_sha256:expected,restaurants:restaurants.length,dishes:dishes.length,original_intents:intents.length,
  checks:[
    {case:5,criterion:'Any paneer biryani in Pune, even before budget/diet/open filters',matches:match('Pune','paneer biryani').length,profile_budget:intents.find(i=>i.id===5).profile.budget,required_checkout_threshold:2000},
    {case:6,criterion:'Any exact restaurant name Spice House 7 across all cities',matches:restaurants.filter(r=>r.name.toLowerCase()==='spice house 7').length},
    {case:15,criterion:'Any chicken biryani in Delhi, even before budget/open filters',matches:match('Delhi','chicken biryani').length},
    {case:20,criterion:'Any Desserts-cuisine item under INR150 in Mumbai, even before diet/allergen/open filters',matches:dessert('Mumbai').length},
    {case:29,criterion:'Any chicken biryani in Pune, even before budget/open filters',matches:match('Pune','chicken biryani').length},
    {case:34,criterion:'Any Desserts-cuisine item under INR150 in Hyderabad, even before diet/allergen/open filters',matches:dessert('Hyderabad').length}
  ]
}
process.stdout.write(JSON.stringify(audit,null,2)+'\n')
