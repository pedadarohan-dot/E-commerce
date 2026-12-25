import {afterEach,describe,expect,it,vi} from 'vitest'
import {choose} from '../apps/server/src/choose.js'
import {unknownExclusion} from '../apps/server/src/hinglish.js'

const dishes=[{name:'Dosa',price:200,eta_minutes:20},{name:'Idli',price:150,eta_minutes:18}]
describe('provider resilience',()=>{
  afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
  function configure(){
    vi.stubEnv('GENIE_MODE','gemini');vi.stubEnv('GEMINI_API_KEY','test-key')
    vi.stubEnv('GEMINI_MODEL','gemini-test');vi.stubEnv('GEMINI_FREE_CONFIRMED','true')
  }
  it('does not attempt a provider request in local mode',async()=>{
    vi.stubEnv('GENIE_MODE','local');const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher)
    expect(await choose(dishes,'breakfast')).toEqual({index:0,mode:'local'})
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('returns actual streamed model selection',async()=>{
    configure()
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text:'1'}]}}]})+'\n\n')))
    expect(await choose(dishes,'breakfast')).toEqual({index:1,mode:'gemini'})
  })
  it('fails over to the first qualified option without hiding provider failure or retrying',async()=>{
    configure()
    const fetcher=vi.fn(async()=>new Response('',{status:429}));vi.stubGlobal('fetch',fetcher)
    expect(await choose(dishes,'breakfast')).toEqual({index:0,mode:'local-fallback'})
    expect(fetcher).toHaveBeenCalledTimes(1)
    fetcher.mockImplementation(async()=>new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text:'9'}]}}]})+'\n\n'))
    expect(await choose(dishes,'breakfast')).toEqual({index:0,mode:'local-fallback'})
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})
describe('allergen list safety',()=>{
  it('rejects an unrepresented third or later exclusion',()=>{
    for(const text of ['order D0001 without peanuts, dairy and mushrooms','add D0001 without milk and soy and sesame','add D0001 sesame-free','add D0001 peanut-butter-free','add D0001 without peanuts mushroom','add D0001 without peanuts/cinnamon','add D0001 without nuts or peanuts, badam'])expect(unknownExclusion(text)).toBe(true)
  })
  it('accepts documented tags and separate request clauses',()=>{
    for(const text of ['no peanuts, I am vegetarian','without groundnuts, milk, and wheat','without peanuts and dairy under 350','order dairy-free dosa'])expect(unknownExclusion(text)).toBe(false)
  })
})
