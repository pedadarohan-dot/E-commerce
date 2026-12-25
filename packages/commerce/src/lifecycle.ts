import type { Pool,PoolClient } from 'pg'
import { owned, requireThat } from './catalog.js'
import { readWithRetry } from './connect.js'

const transitions = {
  PLACED:['ACCEPTED',30],
  ACCEPTED:['PREPARING',60],
  PREPARING:['OUT_FOR_DELIVERY',90],
  OUT_FOR_DELIVERY:['DELIVERED',0]
} as const

// Base each deadline on the previous scheduled time. A delayed tick catches up in order.
async function advance(db:PoolClient,orderId:string,owner:string,at?:Date) {
  const result=await db.query(`SELECT id,status,due_at FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE`,[orderId,owner])
  requireThat(result.rowCount,'NOT_FOUND','Check the order ID.',404)
  let {status,due_at}=result.rows[0]
  const now=at ?? (await db.query('SELECT clock_timestamp() AS instant')).rows[0].instant
  while(due_at && due_at<=now){
    const [next,delay]=transitions[status as keyof typeof transitions]
    const deadline=delay ? new Date(due_at.getTime()+delay*1000) : null
    await db.query('UPDATE orders SET status=$2,due_at=$3 WHERE id=$1',[orderId,next,deadline])
    await db.query('INSERT INTO order_events(order_id,status,occurred_at) VALUES ($1,$2,$3)',[orderId,next,due_at])
    status=next
    due_at=deadline
  }
  return status
}

export async function tick(pool:Pool,at?:Date,owner?:string) {
  const {rows}=await pool.query(`SELECT id,user_id FROM orders WHERE due_at<=coalesce($1,clock_timestamp())
    AND ($2::uuid IS NULL OR user_id=$2) ORDER BY due_at LIMIT 100`,[at,owner])
  for(const row of rows) {
    await owned(pool,row.user_id,db=>advance(db,row.id,row.user_id,at))
  }
}

export function track(pool:Pool,id:string,orderId:string,cancel=false,at?:Date) {
  return owned(pool,id,async db=>{
    const status=await advance(db,orderId,id,at)
    if(cancel && status!=='CANCELLED'){
      // Return the conflict after committing any overdue transitions.
      const changed=await db.query(`UPDATE orders SET status='CANCELLED',due_at=NULL
        WHERE id=$1 AND user_id=$2 AND status IN ('PLACED','ACCEPTED')`,[orderId,id])
      if(changed.rowCount) await db.query(`INSERT INTO order_events(order_id,status,occurred_at)
        VALUES ($1,'CANCELLED',coalesce($2,clock_timestamp()))`,[orderId,at])
    }
    const {rows}=await db.query(`SELECT id AS order_id,status,snapshot AS summary,placed_at,demo
      FROM orders WHERE id=$1 AND user_id=$2`,[orderId,id])
    const events=await db.query('SELECT sequence,status,occurred_at FROM order_events WHERE order_id=$1 ORDER BY sequence',[orderId])
    return {...rows[0],events:events.rows}
  })
}

// Private, bounded order history; no delivery address, precise coordinates or
// credentials are returned. Owner is always derived from authenticated identity.
export async function recentOrders(pool:Pool,id:string,deliveredOnly=false) {
  await tick(pool,undefined,id)
  const {rows}=await readWithRetry(()=>pool.query<{
    order_id:string,status:string,placed_at:Date,
    summary:{city:string,restaurant:string,restaurant_id:string,total:number,eta_minutes:number,lines:{dish_id:string,name:string,quantity:number,price:number}[]}
  }>(`SELECT id AS order_id,status,placed_at,
    snapshot - 'address' - 'latitude' - 'longitude' AS summary
    FROM orders WHERE user_id=$1 AND (NOT $2::boolean OR status='DELIVERED')
    ORDER BY placed_at DESC LIMIT 20`,[id,deliveredOnly]))
  return rows
}

export function simulate(pool:Pool) {
  let running=false
  const run=async()=>{
    if(running) return
    running=true
    try { await tick(pool) }
    catch { console.error('Order simulation failed. Retrying next tick.') }
    finally { running=false }
  }
  void run()
  const timer=setInterval(run,2000)
  timer.unref()
  return timer
}
