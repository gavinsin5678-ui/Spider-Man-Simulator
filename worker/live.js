// How many are playing right now, for the count in the corner of the game:
// the browsers whose play counts said, in the last 75 seconds, that they
// were in play in a tab on show. A game in play reports every 30 seconds
// and says so when it stops, so 75 seconds covers two reports and a late
// one. Only the number leaves: no row, ID or time of anyone's play.
//
// The count reads only the rows written in that window, through the
// play_recent index on updated_at (worker/play.sql). A database made
// before the index still answers, by reading every row. The answer is the
// same for everyone: it is counted at most once every ten seconds for the
// whole game and stored (race_stats, key 'live'), each location shares the
// stored answer for what is left of its ten seconds, and the database sees
// one row read per location in that time, however many are looking. A
// database without race_stats counts for each location, as before.
import {trouble} from './trouble.js'

export const span=75, fresh=10
const query='SELECT COUNT(DISTINCT player_id) AS n FROM play_sessions WHERE live=1 AND updated_at>?'
const stored="SELECT value,at FROM race_stats WHERE key='live'"
// Counts and stores, unless another request has stored a fresh answer
// meanwhile (then nothing is returned). One stored in the future, as after
// a clock step, is not trusted.
const recount=`INSERT INTO race_stats (key,value,at) SELECT 'live',(${query}),?2 WHERE true
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,at=excluded.at WHERE race_stats.at<=?3 OR race_stats.at>?2
  RETURNING value,at`
const usable=(row,seconds)=>Number.isSafeInteger(row?.value)&&Number.isSafeInteger(row?.at)&&
  seconds-row.at<fresh&&row.at<=seconds

async function counted(db,seconds){
  let row=await db.prepare(stored).first().catch(()=>undefined)
  if(row===undefined){
    // No race_stats: count here.
    const n=await db.prepare(query).bind(seconds-span).first()
    return {live:Number(n?.n)||0,at:seconds}
  }
  if(!usable(row,seconds)){
    row=await db.prepare(recount).bind(seconds-span,seconds,seconds-fresh).first()??await db.prepare(stored).first()
  }
  return {live:Number(row?.value)||0,at:Math.min(row?.at??seconds,seconds)}
}

function json(status,body,age=0){
  return new Response(body===undefined?null:JSON.stringify(body),{status,headers:{
    ...(body===undefined?{}:{'Content-Type':'application/json'}),
    // A browser may keep an answer only as long as it has left of its ten
    // seconds, so a count is never more than ten seconds old.
    'Cache-Control':age>0?'public, max-age='+age:'no-store','X-Content-Type-Options':'nosniff'}})
}

// GET /play/live  {live: browsers in play now, at: when counted, in seconds}
// Without a database it answers 204, and the game shows no count.
export async function live(request,db,now=Date.now(),cache=globalThis.caches?.default){
  if(request.method!=='GET')return json(404)
  if(!db)return json(204)
  const seconds=Math.floor(now/1000)
  const key=new Request(new URL('/play/live',request.url))
  let answer=await cache?.match(key).then(hit=>hit?.json()).catch(()=>null)
  if(!Number.isSafeInteger(answer?.live)||!Number.isSafeInteger(answer?.at)||seconds-answer.at>=fresh||answer.at>seconds){
    try{
      answer=await counted(db,seconds)
    }catch(error){
      trouble('live',error)
      return json(503,{error:'busy'})
    }
    await cache?.put(key,json(200,answer,fresh)).catch(()=>{})
  }
  return json(200,answer,fresh-(seconds-answer.at))
}
