import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Pool } from 'pg'
import type { Request } from 'express'
import { randomBytes,createHash } from 'node:crypto'
import { browseOutput,cartOutput,previewOutput,placeOutput,trackOutput } from './outputs.js'

const schemas={search_restaurants:browseOutput,get_menu:browseOutput,view_cart:cartOutput,
  add_to_cart:cartOutput,preview_order:previewOutput,place_order:placeOutput,track_order:trackOutput,cancel_order:trackOutput}
export class ToolError extends Error {}
export async function withTools(pool:Pool,req:Request,id:string,emit:(e:object)=>void,work:(call:Call)=>Promise<void>){
  const client=new Client({name:'twiggy-web',version:'1.0.0'})
  const session=!req.get('authorization')
  const token=session ? randomBytes(32).toString('base64url') : req.get('authorization')!.slice(7)
  const key=createHash('sha256').update(token).digest()
  if(session) await pool.query("INSERT INTO credentials VALUES ($1,$2,'bearer',now()+interval '2 minutes')",[key,id])
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+req.socket.localPort+'/mcp'),{
      requestInit:{headers:{authorization:'Bearer '+token}}
    }))
    let calls=0
    await work(async(name,args={})=>{
      if(++calls>10) throw Error('Tool limit')
      const result=await client.callTool({name,arguments:args})
      if(result.isError){
        const content=result.content as {text:string}[]
        let code='INVALID_INPUT'
        try {code=JSON.parse(content[0].text).code ?? code} catch { /* SDK validation error */ }
        emit({type:'tool',name,detail:'Blocked · '+code})
        throw new ToolError(code)
      }
      const value=schemas[name].parse(result.structuredContent)
      const detail='restaurants' in value ? value.restaurants.length+' restaurants' :
        'lines' in value ? value.lines.length+' lines · ₹'+value.total :
        'status' in value ? value.status : 'Preview · ₹'+value.summary.total
      emit({type:'tool',name,detail})
      return value as never
    })
  } finally {
    await client.close().catch(()=>{})
    if(session) await pool.query('DELETE FROM credentials WHERE digest=$1',[key])
  }
}
export type Call=<T extends keyof typeof schemas>(name:T,args?:Record<string,unknown>)=>Promise<ReturnType<typeof schemas[T]['parse']>>
