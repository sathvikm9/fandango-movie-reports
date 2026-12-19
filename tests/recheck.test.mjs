import test from 'node:test';
import assert from 'node:assert/strict';
import {recheckUnresolved,recheckableRecord} from '../src/engine.mjs';
import {reconcileRecord} from '../src/seat-policy.mjs';
import {historyEntry,validateHistoryIndex} from '../src/history-index.mjs';
import {sourceClient,Restricted} from '../src/source.mjs';

const movieId='248678',date='2026-12-23';
const seat=(column,status='A')=>({id:'A'+column,row:1,column,status,type:'standard',areaId:'1'});
const map=(statuses,{totals=true}={})=>{const seats=statuses.map((s,i)=>seat(i+1,s));return {tmsId:'AAEGJ',auditoriumId:21,...(totals?{totalSeatCount:seats.length,totalAvailableSeatCount:seats.filter(s=>s.status==='A').length}:{}),seats,areas:[{id:'1',ticketInfo:[{desc:'Adult',price:'14.25',admissionsPerTicket:1}]}]};};
const show=(id,t='18:35')=>({id,hash:id,localDateTime:`${date}T${t}:00-08:00`,format:'Standard'});
const record=(id,extra)=>({movieId,date,theaterId:'aaegj',showId:id,hash:id,localDateTime:`${date}T18:35:00-08:00`,checkedAt:'2026-12-19T22:00:00Z',countingVersion:3,...extra});
function report(records){return {version:1,movieId,date,mode:'seats',scope:'nationwide',checkedAt:'2026-12-19T22:09:17Z',coverage:{complete:true},theaters:[{id:'aaegj',name:'Cinemark Century Orange and XD',state:'CA',city:'Orange',shows:records.map(r=>show(r.showId))}],records};}

test('recheck asks again only for unresolved shows, never general admission or shows without a map link',()=>{
  assert.equal(recheckableRecord({status:'unknown',reason:'counting-discrepancy'}),true);
  assert.equal(recheckableRecord({status:'unknown',reason:'theatre-system-error'}),true);
  assert.equal(recheckableRecord({status:'unknown',reason:'sold-out'}),true);
  assert.equal(recheckableRecord({status:'unknown',reason:'general-admission'}),false);
  assert.equal(recheckableRecord({status:'unknown',reason:'no-seat-map-hash'}),false);
  assert.equal(recheckableRecord({status:'verified'}),false);
  assert.equal(recheckableRecord({status:'map-only'}),true,'map-only may now verify');
  assert.equal(recheckableRecord({status:'drawn-seats'}),false);
});

test('recovered shows replace the old record with their own check time; failures keep earlier evidence',async()=>{
  const data=report([
    record('v2-ok',{status:'verified',capacity:2,booked:1,available:1,grossCents:1425,currency:'USD'}),
    record('v2-fixed',{status:'unknown',reason:'HTTP 500'}),
    record('v2-ga',{status:'unknown',reason:'general-admission'}),
    record('v2-still',{status:'unknown',reason:'counting-discrepancy',rawMap:{positions:3,available:1,reserved:1,explicitNonSale:1,grossCents:1425},reportedTotal:9,reportedAvailable:2,mappedTotal:3}),
  ]);
  const asked=[];let clock=Date.parse('2026-12-19T22:30:00Z');
  const get=async url=>{const id=decodeURIComponent(url.split('/seatMap/')[1]);asked.push(id);return id==='v2-fixed'?{body:map(['R','R','A'])}:{error:'HTTP 500'};};
  const out=await recheckUnresolved(data,{get,now:()=>clock+=1000});
  assert.deepEqual(asked,['v2-fixed','v2-still'],'verified and general-admission shows are not asked again');
  const byId=Object.fromEntries(out.records.map(r=>[r.showId,r]));
  assert.equal(byId['v2-fixed'].status,'verified');assert.equal(byId['v2-fixed'].booked,2);assert.ok(Date.parse(byId['v2-fixed'].checkedAt)>Date.parse(data.checkedAt));
  assert.equal(byId['v2-still'].status,'unknown');assert.equal(byId['v2-still'].rawMap.reserved,1,'earlier map evidence kept');assert.equal(byId['v2-still'].recheckReason,'HTTP 500');
  assert.equal(byId['v2-ok'],data.records[0]);assert.equal(byId['v2-ga'].reason,'general-admission');
  assert.deepEqual(out.coverage.recheck,{attempted:2,recovered:1});assert.equal(out.checkedAt,data.checkedAt);assert.ok(out.recheckedAt);
});

test('a source restriction during a recheck stops it instead of continuing',async()=>{
  const data=report([record('v2-a',{status:'unknown',reason:'HTTP 500'}),record('v2-b',{status:'unknown',reason:'HTTP 500'})]);
  let calls=0;const get=async()=>{calls++;throw new Restricted('HTTP 429');};
  await assert.rejects(recheckUnresolved(data,{get}),Restricted);assert.equal(calls,1);
});

test('saved discrepancies caused only by missing Fandango totals become map-only on recalculation',()=>{
  const saved=record('v2-orange',{status:'unknown',reason:'counting-discrepancy',capacity:null,booked:null,grossCents:null,available:25,mappedTotal:58,reportedTotal:null,reportedAvailable:null,priceCents:1425,currency:'USD',rawMap:{positions:58,available:25,reserved:33,explicitNonSale:0,grossCents:47025}});
  const r=reconcileRecord(saved);
  assert.equal(r.status,'map-only');assert.equal(r.booked,33);assert.equal(r.capacity,58);assert.equal(r.grossCents,47025);
  const conflict=reconcileRecord({...saved,reportedTotal:60,reportedAvailable:30});
  assert.equal(conflict.status,'unknown','real provider/map conflicts stay unknown');assert.equal(conflict.booked,null);assert.equal(conflict.grossCents,null);
});

test('history labels rechecked reports and keeps the newest correction',()=>{
  const sha='a'.repeat(40),path=`movies/${movieId}/${date}/nationwide/seats/latest.json`;
  const base={version:1,movieId,date,scope:'nationwide',mode:'seats',checkedAt:'2026-12-19T22:09:17Z'};
  assert.deepEqual([historyEntry(path,sha,base).kind,historyEntry(path,sha,{...base,recheckedAt:'2026-12-19T23:00:00Z'}).kind],['scan','rechecked']);
  const both=historyEntry(path,sha,{...base,recheckedAt:'2026-12-19T23:00:00Z',recalculatedAt:'2026-12-20T01:00:00Z'});
  assert.equal(both.kind,'recalculated');assert.equal(both.eventAt,'2026-12-20T01:00:00Z');
  validateHistoryIndex({version:1,entries:[historyEntry(path,sha,{...base,recheckedAt:'2026-12-19T23:00:00Z'})]});
});

test('Fandango PosCommunicationError is reported as a theatre system error',async()=>{
  const get=sourceClient({pause:async()=>{},fetchImpl:async()=>new Response(JSON.stringify([{id:'PosCommunicationError'}]),{status:500})});
  assert.deepEqual(await get('https://www.fandango.com/napi/seatMap/v2-x'),{error:'theatre-system-error'});
});

test('a map-only show is re-asked: it becomes verified when totals return, and is kept if the new answer is worse',async()=>{
  const orange=record('v2-orange',{status:'unknown',reason:'counting-discrepancy',capacity:null,booked:null,grossCents:null,available:1,mappedTotal:3,reportedTotal:null,reportedAvailable:null,priceCents:1425,currency:'USD',rawMap:{positions:3,available:1,reserved:2,explicitNonSale:0,grossCents:2850}});
  const verified=await recheckUnresolved(report([orange]),{get:async()=>({body:map(['R','R','A'])})});
  assert.equal(verified.records[0].status,'verified');assert.equal(verified.records[0].booked,2);assert.deepEqual(verified.coverage.recheck,{attempted:1,recovered:1});
  const failed=await recheckUnresolved(report([orange]),{get:async()=>({error:'theatre-system-error'})});
  assert.equal(failed.records[0].status,'map-only');assert.equal(failed.records[0].booked,2);assert.equal(failed.records[0].recheckReason,'theatre-system-error');
});
