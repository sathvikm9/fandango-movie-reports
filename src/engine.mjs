import {nextDate} from './config.mjs';
import {parseListings,mergeTheaters} from './listings.mjs';
import {countSeats,soldOutFallback} from './seats.mjs';
import {Restricted} from './source.mjs';
import {COUNTING_VERSION,reconcileRecord} from './seat-policy.mjs';
export function newCheckpoint({movieId,date,zips,mode,scope,includeNextDay=false}){
  return {version:1,movieId,date,mode,scope,queryPolicy:includeNextDay?'extended':'cinema-day',createdAt:new Date().toISOString(),stage:'discovery',queue:zips.flatMap(zip=>(includeNextDay?[date,nextDate(date)]:[date]).map(day=>({zip,day,page:1}))),cursor:0,theaters:[],discoveryErrors:[],records:[],seatCursor:0,retryCursor:0,retryIndices:[],retryWaited:false,retryRecovered:0,finalRetryCursor:0,finalRetryIndices:[],finalRetryWaited:false,finalRetryRecovered:0,systemRetryCursor:0,systemRetryIndices:[],systemRetryWaited:false,systemRetryRecovered:0,discoveryRetried:false};
}
export function setQueryPolicy(c,includeNextDay=false){
  const requested=includeNextDay?'extended':'cinema-day',previous=c.queryPolicy??'extended';
  if(previous===requested){c.queryPolicy=requested;return c;}
  if(includeNextDay)throw Error('Changing an unfinished cinema-day scan to extended requires resume=false');
  // Retain completed selected-day work when resuming legacy two-day checkpoints.
  c.earlierExtraDateQueries=(c.earlierExtraDateQueries??0)+c.queue.slice(0,c.cursor).filter(q=>q.day!==c.date).length;
  c.cursor=c.queue.slice(0,c.cursor).filter(q=>q.day===c.date).length;
  c.queue=c.queue.filter(q=>q.day===c.date);
  c.discoveryErrors=c.discoveryErrors.filter(q=>q.day===c.date);
  c.queryPolicy=requested;
  return c;
}
export function resumeFailedDiscovery(c){
  if(c.stage==='discovery'&&c.cursor===c.queue.length&&c.discoveryErrors.length){
    c.queue.push(...c.discoveryErrors.map(({error,...task})=>task));
    c.discoveryErrors=[];c.discoveryRetried=true;delete c.lastError;
  }
  return c;
}
export function retryableSeatRecord(record){return record?.status==='unknown'&&!['sold-out','no-seat-map-hash'].includes(record.reason);}
// Third attempt: every map still unknown after the second, except general admission, which has no assigned seat map.
export function finalRetryableSeatRecord(record){return retryableSeatRecord(record)&&record.reason!=='general-admission';}
// One seat-map request -> one record. Shared by the full scan and the recheck of unresolved shows.
export function seatFetcher({movieId,date,get,previous,now=Date.now}){
  return async job=>{
    const identity={movieId,date,theaterId:job.theaterId,hash:job.hash,localDateTime:job.localDateTime};
    const base={...identity,showId:job.id,checkedAt:new Date(now()).toISOString()};
    if(!job.hash)return {...base,status:'unknown',reason:'no-seat-map-hash'};
    try{
      const res=await get('https://www.fandango.com/napi/seatMap/'+encodeURIComponent(job.hash),1000);
      const checkedAt=new Date(now()).toISOString();
      if(res.error){
        const fallback=res.error==='sold-out'?soldOutFallback(previous,identity):null;
        return {...base,checkedAt,...(fallback??{status:'unknown',reason:res.error})};
      }
      return {...base,checkedAt,...countSeats(res.body,job.theaterId)};
    }catch(e){if(e instanceof Restricted)throw e;return {...base,checkedAt:new Date(now()).toISOString(),status:'unknown',reason:e.message};}
  };
}
// Shows worth asking again: unresolved ones (never general admission or shows without a seat-map link, which have no map)
// and map-only ones, which were counted without Fandango's totals and may now verify.
export const recheckableRecord=r=>r?.status==='map-only'||r?.status==='unknown'&&!['general-admission','no-seat-map-hash'].includes(r.reason);
// Re-fetch only the unresolved shows of a completed report. A recovered show gets its own new checkedAt;
// a show still unresolved keeps its earlier evidence and notes the recheck. Theatres and other shows are untouched.
export async function recheckUnresolved(data,{get,previous,now=Date.now,save=async()=>{}}={}){
  const fetchSeat=seatFetcher({movieId:data.movieId,date:data.date,get,previous,now});
  const shows=new Map(data.theaters.flatMap(t=>t.shows.map(s=>[t.id+':'+s.id,{...s,theaterId:t.id}])));
  const records=data.records.map(reconcileRecord);let attempted=0,recovered=0;
  for(let i=0;i<records.length;i++){
    const prior=records[i],job=shows.get(prior.theaterId+':'+prior.showId);
    if(!recheckableRecord(prior)||!job)continue;
    attempted++;
    const fresh=await fetchSeat(job);
    if(fresh.status!=='unknown'){records[i]=fresh;if(prior.status==='unknown'||fresh.status!=='map-only')recovered++;}
    // Never trade a counted show or earlier map evidence for a worse answer.
    else records[i]=prior.status!=='unknown'||prior.rawMap&&!fresh.rawMap?{...prior,recheckedAt:fresh.checkedAt,recheckReason:fresh.reason}:{...fresh,recheckedAt:fresh.checkedAt};
    await save({attempted,recovered,total:records.filter(recheckableRecord).length});
  }
  return {...data,countingVersion:COUNTING_VERSION,recheckedAt:new Date(now()).toISOString(),records,coverage:{...data.coverage,recheck:{attempted,recovered}}};
}
export async function scan(checkpoint,{get,save,previous,now=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms)),retryDelayMs=0,systemRetryDelayMs=retryDelayMs,budgetMs=40*60000}={}){
  const c=checkpoint,deadline=now()+budgetMs;
  c.records=c.records.map(reconcileRecord);
  const checkpointSave=async()=>{c.updatedAt=new Date(now()).toISOString();await save(c);};
  const listing=async task=>{
    const u=new URL(`https://www.fandango.com/napi/theaterShowtimeGroupings/${c.movieId}/${task.day}`);
    u.search=new URLSearchParams({isdesktop:'true',zip:task.zip,isDesktopMOP:'true',partnerRestrictedTicketing:'',...(task.page>1?{page:String(task.page)}:{})}).toString();
    const res=await get(u.href,500);if(res.error)throw Error(res.error);
    const result=parseListings(res.body,c.movieId,c.date);
    c.theaters=mergeTheaters([...c.theaters,...result.theaters]);
    if(task.page===1)for(let page=2;page<=result.pages;page++)c.queue.push({...task,page});
  };
  const jobs=()=>c.theaters.flatMap(t=>t.shows.map(s=>({...s,theaterId:t.id})));
  const seat=seatFetcher({movieId:c.movieId,date:c.date,get,previous,now});
  try{
    while(c.stage==='discovery'&&c.cursor<c.queue.length){
      if(now()+25000>deadline){await checkpointSave();return {complete:false,checkpoint:c};}
      const task=c.queue[c.cursor];
      try{await listing(task);}catch(e){if(e instanceof Restricted)throw e;c.discoveryErrors.push({...task,error:e.message});}
      c.cursor++;await checkpointSave();
    }
    if(c.stage==='discovery'){
      if(!c.discoveryRetried&&c.discoveryErrors.length){
        c.queue.push(...c.discoveryErrors.map(({error,...task})=>task));c.discoveryErrors=[];c.discoveryRetried=true;
        await checkpointSave();return scan(c,{get,save,previous,now,pause,retryDelayMs,systemRetryDelayMs,budgetMs:Math.max(0,deadline-now())});
      }
      if(c.discoveryErrors.length)throw Error(`${c.discoveryErrors.length} discovery requests failed after retry; previous completed report retained`);
      c.stage=c.mode==='showtimes'?'complete':'seats';await checkpointSave();
    }
    const all=jobs();
    while(c.stage==='seats'&&c.seatCursor<all.length){
      if(now()+25000>deadline){await checkpointSave();return {complete:false,checkpoint:c};}
      c.records[c.seatCursor]=await seat(all[c.seatCursor]);c.seatCursor++;await checkpointSave();
    }
    if(c.stage==='seats'){
      c.retryIndices=c.records.flatMap((r,i)=>retryableSeatRecord(r)?[i]:[]);
      c.stage='retry';await checkpointSave();
    }
    if(c.stage==='retry'&&c.retryIndices.length&&!c.retryWaited){
      if(now()+retryDelayMs+25000>deadline){await checkpointSave();return {complete:false,checkpoint:c};}
      if(retryDelayMs)await pause(retryDelayMs);
      c.retryWaited=true;await checkpointSave();
    }
    // A retry that loses first-pass map evidence to a transient failure keeps the earlier evidence.
    const retryInto=(i,retried)=>{
      const prior=c.records[i];
      if(prior.rawMap&&!retried.rawMap&&retried.status==='unknown'&&!['sold-out','general-admission','missing-geometry'].includes(retried.reason))c.records[i]={...prior,retryReason:retried.reason,retriedAt:retried.checkedAt};
      else c.records[i]=retried;
    };
    while(c.stage==='retry'&&c.retryCursor<c.retryIndices.length){
      if(now()+25000>deadline){await checkpointSave();return {complete:false,checkpoint:c};}
      const i=c.retryIndices[c.retryCursor],retried=await seat(all[i]);
      if(retried.status!=='unknown')c.retryRecovered=(c.retryRecovered??0)+1;
      retryInto(i,retried);
      c.retryCursor++;await checkpointSave();
    }
    if(c.stage==='retry'){
      c.finalRetryIndices=c.records.flatMap((r,i)=>finalRetryableSeatRecord(r)?[i]:[]);
      c.finalRetryCursor=0;c.finalRetryWaited=false;c.finalRetryRecovered=0;
      c.stage='final-retry';await checkpointSave();
    }
    if(c.stage==='final-retry'&&c.finalRetryIndices.length&&!c.finalRetryWaited){
      if(now()+retryDelayMs+25000>deadline){await checkpointSave();return {complete:false,checkpoint:c};}
      if(retryDelayMs)await pause(retryDelayMs);
      c.finalRetryWaited=true;await checkpointSave();
    }
    while(c.stage==='final-retry'&&c.finalRetryCursor<c.finalRetryIndices.length){
      if(now()+25000>deadline){await checkpointSave();return {complete:false,checkpoint:c};}
      const i=c.finalRetryIndices[c.finalRetryCursor],retried=await seat(all[i]);
      if(retried.status!=='unknown')c.finalRetryRecovered=(c.finalRetryRecovered??0)+1;
      retryInto(i,retried);
      c.finalRetryCursor++;await checkpointSave();
    }
    // One more try, after a longer wait, only for shows whose theatre ticketing system was not answering.
    if(c.stage==='final-retry'){
      c.systemRetryIndices=c.records.flatMap((r,i)=>r?.status==='unknown'&&r.reason==='theatre-system-error'?[i]:[]);
      c.systemRetryCursor=0;c.systemRetryWaited=false;c.systemRetryRecovered=0;c.stage='system-retry';await checkpointSave();
    }
    if(c.stage==='system-retry'&&c.systemRetryIndices.length&&!c.systemRetryWaited){
      // Not worth pausing the whole scan for a few shows: without time left, skip and leave them to recheck_unresolved.
      if(now()+systemRetryDelayMs+25000+c.systemRetryIndices.length*2000>deadline){c.systemRetrySkipped=c.systemRetryIndices.length;c.systemRetryIndices=[];}
      else{if(systemRetryDelayMs)await pause(systemRetryDelayMs);c.systemRetryWaited=true;}
      await checkpointSave();
    }
    while(c.stage==='system-retry'&&c.systemRetryCursor<c.systemRetryIndices.length){
      if(now()+25000>deadline){await checkpointSave();return {complete:false,checkpoint:c};}
      const i=c.systemRetryIndices[c.systemRetryCursor],retried=await seat(all[i]);
      if(retried.status!=='unknown')c.systemRetryRecovered=(c.systemRetryRecovered??0)+1;
      retryInto(i,retried);
      c.systemRetryCursor++;await checkpointSave();
    }
    c.stage='complete';await checkpointSave();
    const checkedAt=new Date(now()).toISOString();
    return {complete:true,data:{version:1,countingVersion:COUNTING_VERSION,movieId:c.movieId,date:c.date,mode:c.mode,scope:c.scope,startedAt:c.createdAt,checkedAt,coverage:{complete:true,exhaustive:false,queryPolicy:c.queryPolicy,zipCount:new Set(c.queue.map(q=>q.zip)).size,queries:c.queue.length,mapRetries:c.retryCursor,recoveredMaps:c.retryRecovered??0,finalMapRetries:c.finalRetryCursor??0,finalRecoveredMaps:c.finalRetryRecovered??0,systemMapRetries:c.systemRetryCursor??0,systemRecoveredMaps:c.systemRetryRecovered??0,systemRetrySkipped:c.systemRetrySkipped??0,earlierExtraDateQueries:c.earlierExtraDateQueries??0,afterMidnightUntil:'04:00 theatre local time'},theaters:c.theaters,records:c.records}};
  }catch(error){c.lastError=error.message;await checkpointSave();throw error;}
}
