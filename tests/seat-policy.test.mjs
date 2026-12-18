import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileRecord,recalculateReport} from '../src/seat-policy.mjs';
import {soldOutFallback,mergeHistory} from '../src/seats.mjs';
import {totals,reports} from '../src/report.mjs';
const base={movieId:'248728',date:'2027-01-12',theaterId:'abcde',showId:'v2-test',hash:'v2-test',localDateTime:'2027-01-12T18:00:00-06:00',checkedAt:'2026-12-18T16:00:00Z',status:'map-derived',mappedTotal:277,reportedTotal:276,reportedAvailable:53,capacity:277,available:53,booked:224,blocked:0,priceCents:2165,grossCents:484960,currency:'USD'};
test('R remains reserved/held except for an evidenced provider capacity gap',()=>{
  const r=reconcileRecord(base);assert.equal(r.status,'provider-reconciled');assert.equal(r.booked,223);assert.equal(r.capacity,276);assert.equal(r.grossCents,482795);assert.equal(r.excludedReservedPositions,1);assert.equal(r.rawMap.reserved,224);
  assert.deepEqual(reconcileRecord(r),r);assert.equal(base.booked,224);
});
test('Tracy and McKinney examples reconcile uniformly priced gross and occupancy',()=>{
  const tracy=reconcileRecord({...base,mappedTotal:51,reportedTotal:46,reportedAvailable:22,available:22,booked:29,priceCents:1700,grossCents:49300});
  assert.equal(tracy.booked,24);assert.equal(tracy.grossCents,40800);assert.equal(tracy.capacity,46);
  const empty=reconcileRecord({...base,mappedTotal:110,reportedTotal:108,reportedAvailable:108,available:108,booked:2,priceCents:1840,grossCents:3680});
  assert.equal(empty.booked,0);assert.equal(empty.grossCents,0);assert.equal(empty.occupancy,0);
});
test('explicit non-sale seats are excluded only once',()=>{
  const r=reconcileRecord({...base,mappedTotal:100,reportedTotal:97,reportedAvailable:80,available:80,booked:15,blocked:5,grossCents:32475});
  assert.equal(r.booked,15);assert.equal(r.blocked,2);assert.equal(r.capacity,97);assert.equal(r.grossCents,32475);
});
test('availability disagreement or incomplete capacity cannot contribute sales/gross',()=>{
  for(const override of [{reportedAvailable:54},{reportedTotal:300},{reportedTotal:null},{reportedAvailable:null}]){
    const r=reconcileRecord({...base,...override});assert.equal(r.status,'unknown');assert.equal(r.reason,'counting-discrepancy');assert.equal(r.grossCents,null);assert.equal(r.booked,null);assert.equal(r.rawMap.reserved,224);
  }
});
test('unknown identities across mixed-price areas do not invent a gross correction',()=>{
  const r=reconcileRecord({...base,priceCents:null});assert.equal(r.booked,223);assert.equal(r.grossCents,null);
});
test('soldout history uses corrected provider capacity, not extra R positions',()=>{
  const history=mergeHistory(null,{movieId:base.movieId,date:base.date,records:[base]});
  const r=soldOutFallback(history,base);assert.equal(r.capacity,276);assert.equal(r.booked,276);assert.equal(r.grossCents,597540);
});
test('saved-report recalculation retains source check time and never requests source data',()=>{
  const d={version:1,movieId:base.movieId,date:base.date,mode:'seats',checkedAt:base.checkedAt,theaters:[{id:base.theaterId,name:'Example',state:'TX',city:'Dallas',chain:'Cinemark',shows:[{id:base.showId,localDateTime:base.localDateTime,bookingUrl:'https://tickets.fandango.com/x?mid=248728'}]}],records:[base]};
  const r=recalculateReport(d,()=>Date.parse('2026-12-18T18:00:00Z'));
  assert.equal(r.checkedAt,d.checkedAt);assert.equal(r.recalculatedAt,'2026-12-18T18:00:00.000Z');assert.equal(r.records[0].booked,223);
  assert.equal(totals(r).booked,223);assert.equal(totals(r).grossCents,482795);assert.ok(reports(r).html.includes('provider-reconciled'));
});
