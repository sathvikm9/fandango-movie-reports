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
  for(const override of [{reportedAvailable:54},{reportedTotal:300,reportedAvailable:20},{reportedTotal:null},{reportedAvailable:null}]){
    const r=reconcileRecord({...base,...override});assert.equal(r.status,'unknown');assert.equal(r.reason,'counting-discrepancy');assert.equal(r.grossCents,null);assert.equal(r.booked,null);assert.equal(r.rawMap.reserved,224);
  }
});
test('unknown identities across mixed-price areas do not invent a gross correction',()=>{
  const r=reconcileRecord({...base,priceCents:null});assert.equal(r.booked,223);assert.equal(r.grossCents,null);
});
test('explicit non-sale row and no R recovers zero booked/gross, without calling blocks available',()=>{
  const r=reconcileRecord({...base,mappedTotal:135,reportedTotal:135,reportedAvailable:135,available:123,booked:0,blocked:12,priceCents:1700,grossCents:0});
  assert.equal(r.status,'count-agreement');assert.equal(r.booked,0);assert.equal(r.grossCents,0);assert.equal(r.available,123);assert.equal(r.blocked,12);assert.equal(r.capacityStatus,'provider-estimate');
});
test('provider unavailable count matches R despite six missing map positions',()=>{
  for(const [reserved,open,providerOpen]of [[2,84,90],[19,67,73]]){
    const r=reconcileRecord({...base,mappedTotal:86,reportedTotal:92,reportedAvailable:providerOpen,available:open,booked:reserved,blocked:0,priceCents:1700,grossCents:reserved*1700});
    assert.equal(r.status,'count-agreement');assert.equal(r.booked,reserved);assert.equal(r.capacity,92);assert.equal(r.available,open);assert.equal(r.unmappedCapacity,6);assert.equal(r.grossCents,reserved*1700);assert.equal(r.groups,null);
  }
});
test('West Monroe and Fremont style non-sale positions do not become bookings',()=>{
  const west=reconcileRecord({...base,mappedTotal:110,reportedTotal:118,reportedAvailable:118,available:109,booked:0,blocked:1,grossCents:0});
  assert.equal(west.booked,0);assert.equal(west.available,109);assert.equal(west.blocked,1);assert.equal(west.unmappedCapacity,8);
  const fremont=reconcileRecord({...base,mappedTotal:107,reportedTotal:106,reportedAvailable:106,available:105,booked:0,blocked:2,grossCents:0});
  assert.equal(fremont.booked,0);assert.equal(fremont.blocked,1);assert.equal(fremont.excludedMapPositions,1);assert.equal(fremont.available,105);
});
test('a version 2 unknown record can recover from preserved raw evidence',()=>{
  const old={...base,countingVersion:2,status:'unknown',reason:'counting-discrepancy',mappedTotal:86,reportedTotal:92,reportedAvailable:90,booked:null,capacity:null,blocked:null,available:84,occupancy:null,grossCents:null,priceCents:1700,mapReserved:2,mapBlocked:0,rawMap:{positions:86,available:84,reserved:2,explicitNonSale:0}};
  const r=reconcileRecord(old);assert.equal(r.status,'count-agreement');assert.equal(r.booked,2);assert.equal(r.grossCents,3400);assert.equal(r.countingVersion,3);assert.equal(r.reason,undefined);
  assert.equal(reconcileRecord({...old,priceCents:null}).grossCents,null);
});
test('new count agreement is not accepted as verified soldout-capacity history',()=>{
  const r=reconcileRecord({...base,mappedTotal:86,reportedTotal:92,reportedAvailable:90,available:84,booked:2,blocked:0,grossCents:4330});
  assert.equal(soldOutFallback({movieId:base.movieId,date:base.date,records:[r]},base),null);
  assert.equal(mergeHistory(null,{movieId:base.movieId,date:base.date,records:[r]}).records.length,0);
});
test('mismatched reserved counts and map availability that exceeds provider capacity remain unknown',()=>{
  const smallGap=reconcileRecord({...base,mappedTotal:86,reportedTotal:92,reportedAvailable:89,available:84,booked:2,blocked:0});
  assert.equal(smallGap.status,'availability-differs');assert.equal(smallGap.booked,2);assert.equal(smallGap.bookedUpperBound,3);
  assert.equal(reconcileRecord({...base,mappedTotal:86,reportedTotal:92,reportedAvailable:91,available:84,booked:2,blocked:0}).status,'unknown','unavailable must cover every R seat');
  assert.equal(reconcileRecord({...base,mappedTotal:100,reportedTotal:90,reportedAvailable:80,available:90,booked:10,blocked:0}).status,'unknown');
});
test('count agreement preserves accounting across explicit non-sale and unmapped capacity combinations',()=>{
  for(let open=0;open<6;open++)for(let reserved=0;reserved<6;reserved++)for(let blocked=0;blocked<4;blocked++)for(let extra=0;extra<8;extra++){
    const mapped=open+reserved+blocked,capacity=open+reserved+extra;if(!mapped||!capacity)continue;
    const r=reconcileRecord({...base,mappedTotal:mapped,reportedTotal:capacity,reportedAvailable:open+extra,available:open,booked:reserved,blocked,grossCents:reserved*2165});
    assert.notEqual(r.status,'unknown');assert.equal(r.booked,reserved);assert.equal(r.grossCents,reserved*2165);assert.equal(r.capacity,r.available+r.booked+r.blocked+r.unmappedCapacity);
  }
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

test('drawn-seats: Fandango available matches the drawn map, total also counts undrawn unavailable seats (KING examples)',()=>{
  const rec=(total,avail,positions,open,reserved,nonSale,price=1500)=>({...base,mappedTotal:positions,reportedTotal:total,reportedAvailable:avail,capacity:positions,available:open,booked:reserved,blocked:nonSale,priceCents:price,grossCents:reserved*price});
  const southBarrington=reconcileRecord(rec(137,99,136,99,37,0));
  assert.equal(southBarrington.status,'drawn-seats');assert.equal(southBarrington.booked,37);assert.equal(southBarrington.capacity,136);assert.equal(southBarrington.available,99);
  assert.equal(southBarrington.unmappedCapacity,1);assert.equal(southBarrington.grossCents,37*1500);assert.ok(southBarrington.warnings[0].includes('1 seat(s) not drawn'));
  const hooky=reconcileRecord(rec(78,36,63,36,12,15));
  assert.equal(hooky.status,'drawn-seats');assert.equal(hooky.booked,12);assert.equal(hooky.blocked,15,'explicit not-for-sale seats are never booked');assert.equal(hooky.unmappedCapacity,15);
  const cineplanet=reconcileRecord(rec(50,41,41,41,0,0));
  assert.equal(cineplanet.status,'drawn-seats');assert.equal(cineplanet.booked,0);assert.equal(cineplanet.grossCents,0);assert.equal(cineplanet.unmappedCapacity,9);
  assert.equal(reconcileRecord(rec(144,102,120,102,18,0)).booked,18,'LOOK Tysons');
  // Availability gaps (Maya Chino, Apple Westbrook, AMC Irving Mall) are counted from R with an upper bound.
  const expected=[[rec(165,147,149,143,0,6),0,18],[rec(41,39,38,36,1,1),1,2],[rec(60,55,60,52,4,4),4,5]];
  for(const [input,booked,upper] of expected){const r=reconcileRecord(input);assert.equal(r.status,'availability-differs');assert.equal(r.booked,booked);assert.equal(r.bookedUpperBound,upper);assert.equal(r.grossCents,booked*1500);}
  // Real conflicts stay unknown: Fandango sees fewer available seats than the map, its unavailable does not cover R,
  // the gap is large, or the map covers too little of Fandango's seats.
  for(const conflict of [rec(60,40,60,52,4,4),rec(60,57,60,52,4,4),rec(200,190,200,150,40,10),rec(200,60,120,50,60,10)]){const r=reconcileRecord(conflict);assert.equal(r.status,'unknown');assert.equal(r.booked,null);assert.equal(r.grossCents,null);}
  // A saved unresolved record from before this rule is recovered on recalculation.
  const saved={...base,countingVersion:3,status:'unknown',reason:'counting-discrepancy',booked:null,capacity:null,grossCents:null,reportedTotal:137,reportedAvailable:99,rawMap:{positions:136,available:99,reserved:37,explicitNonSale:0,grossCents:37*1500}};
  const upgraded=recalculateReport({version:1,theaters:[],records:[saved]}).records[0];
  assert.equal(upgraded.status,'drawn-seats');assert.equal(upgraded.booked,37);
  assert.equal(mergeHistory(null,{movieId:base.movieId,date:base.date,records:[upgraded]}).records.length,0,'not used as sold-out capacity history');
});
test('Fandango shows a seat fewer available than the map: R counted, upper bound noted',()=>{
  // AMC Causeway 13, DADA Dec 23 5:45 PM: 69 drawn, 18 open, 51 R; Fandango 69 total, 17 available.
  const saved={...base,countingVersion:3,status:'unknown',reason:'counting-discrepancy',booked:null,capacity:null,grossCents:null,priceCents:2000,mappedTotal:69,reportedTotal:69,reportedAvailable:17,available:18,rawMap:{positions:69,available:18,reserved:51,explicitNonSale:0,grossCents:102000}};
  const r=recalculateReport({version:1,theaters:[],records:[saved]}).records[0];
  assert.equal(r.status,'availability-differs');assert.equal(r.booked,51);assert.equal(r.bookedUpperBound,52);assert.equal(r.capacity,69);assert.equal(r.grossCents,102000);
  // Bigger gaps, or totals that also disagree, stay unknown.
  for(const raw of [{reportedAvailable:14},{reportedTotal:70,reportedAvailable:17}]){
    const x=recalculateReport({version:1,theaters:[],records:[{...saved,...raw}]}).records[0];assert.equal(x.status,'unknown');assert.equal(x.booked,null);
  }
});
