import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Pool } from 'pg'
import { z } from 'zod'
import { owned, paise, requireThat } from './catalog.js'
import { checkVersion, lockCart, quote, version } from './cart.js'

export const previewInput=z.strictObject({expected_version:version.optional()})
const secret=z.string().regex(/^[\w-]{43}$/)
export const placement=z.strictObject({confirmation_id:secret,challenge_response:secret.optional()})
const digest=(value:string)=>createHash('sha256').update(value).digest()
export const needsChallenge=(total:number)=>paise(total)>200000

export function preview(pool:Pool,id:string,input:z.infer<typeof previewInput>){
  return owned(pool,id,async(db,p)=>{
    const c=await lockCart(db,p)
    checkVersion(c,input.expected_version)
    const summary=await quote(db,p,c)
    requireThat(summary.lines.length,'EMPTY','Add a dish first.')
    const token=randomBytes(32).toString('base64url')
    const {rows}=await db.query(`INSERT INTO previews(digest,user_id,cart_version,profile_revision,snapshot)
      VALUES ($1,$2,$3,$4,$5) RETURNING expires_at`,[digest(token),id,c.version,p.revision,summary])
    return {summary,confirmation_id:token,expires_at:rows[0].expires_at,requires_second_approval:needsChallenge(summary.total)}
  })
}

export function place(pool:Pool,id:string,input:z.infer<typeof placement>){
  return owned(pool,id,async(db,p)=>{
    const c=await lockCart(db,p)
    const key=digest(input.confirmation_id)
    const approval=(await db.query(`SELECT * FROM previews WHERE digest=$1 AND user_id=$2
      AND expires_at>clock_timestamp() FOR UPDATE`,[key,id])).rows[0]
    requireThat(approval,'INVALID_CONFIRMATION','Request a new preview.')
    if(approval.consumed_at) {
      const {rows}=await db.query('SELECT id AS order_id,status FROM orders WHERE preview_digest=$1 AND user_id=$2',[key,id])
      return {...rows[0],replayed:true}
    }
    requireThat(c.version===approval.cart_version && p.revision===approval.profile_revision,
      'STALE_PREVIEW','Your cart or profile changed. Preview again.')
    const summary=await quote(db,p,c)
    requireThat(summary.lines.length && isDeepStrictEqual(summary,approval.snapshot),
      'STALE_PREVIEW','Review updated price and ETA.')
    if(needsChallenge(summary.total)){
      const nonce:Buffer=approval.nonce ?? randomBytes(32)
      const answer=createHmac('sha256',nonce).update(input.confirmation_id).digest('base64url')
      if(!input.challenge_response){
        if(!approval.nonce) await db.query('UPDATE previews SET nonce=$2,challenged_at=clock_timestamp() WHERE digest=$1',[key,nonce])
        return {status:'SECOND_APPROVAL_REQUIRED',challenge:answer,total:summary.total,expires_at:approval.expires_at}
      }
      requireThat(approval.nonce && timingSafeEqual(Buffer.from(answer),Buffer.from(input.challenge_response)),
        'INVALID_CHALLENGE','Confirm the exact total a second time.')
    } else requireThat(!input.challenge_response,'UNEXPECTED_CHALLENGE','Use the preview ID alone.')
    const updated=await db.query(`UPDATE previews SET consumed_at=clock_timestamp(),nonce=NULL
      WHERE digest=$1 AND consumed_at IS NULL AND expires_at>clock_timestamp()`,[key])
    requireThat(updated.rowCount,'INVALID_CONFIRMATION','Request a new preview.')
    const {rows}=await db.query(`INSERT INTO orders(user_id,preview_digest,snapshot,demo)
      SELECT id,$2,$3,demo_expires_at IS NOT NULL FROM users WHERE id=$1
      RETURNING id AS order_id,status,placed_at,demo`,
      [id,key,{...summary,address:p.address,latitude:p.latitude,longitude:p.longitude}])
    await db.query('INSERT INTO order_events(order_id,status,occurred_at) VALUES ($1,$2,$3)',
      [rows[0].order_id,'PLACED',rows[0].placed_at])
    await db.query(`UPDATE carts SET version=version+1,lines='{}',constraints_json='{}',approved_budget=NULL
      WHERE user_id=$1`,[id])
    return {...rows[0],summary}
  })
}
