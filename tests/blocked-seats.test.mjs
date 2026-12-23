import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {countSeats,soldOutFallback} from '../src/seats.mjs';
import {validateBlockedSeats,applyBlockedSeats,applyBlockedSeatsToReport,suggestBlockedSeats} from '../src/blocked-seats.mjs';
import {reports} from '../src/report.mjs';
import {validateReport,makeRows,summarize} from '../web/core.mjs';
import {applyConfirmedSeats} from '../web/confirmed-seats.mjs';

const seat=(id,row,column,status,areaId='1')=>({id,row,column,status,type:'standard',areaId});
const areas=[{id:'1',ticketInfo:[{desc:'Adult',price:'16.50',admissionsPerTicket:1}]},{id:'2',ticketInfo:[{desc:'Adult',price:'20.00',admissionsPerTicket:1}]}];
function map(reservedIds,{screen=2,extraSeats=[]}={}){
  const seats=[];for(let row=1;row<=4;row++)for(let column=1;column<=5;column++){const id=String.fromCharCode(64+row)+column;seats.push(seat(id,row,column,reservedIds.includes(id)?'R':'A'));}
  seats.push(...extraSeats);
  return {tmsId:'AAVBQ',auditoriumId:screen,totalSeatCount:seats.length,totalAvailableSeatCount:seats.filter(s=>s.status==='A').length,seats,areas};
}
const list=validateBlockedSeats({version:1,screens:[{theaterId:'aavbq',theater:'Cinemark Bistro Charlotte',screen:'2',seats:['A1','C3']}]});
const record=(reserved,opts)=>({movieId:'248907',date:'2027-01-11',theaterId:'aavbq',showId:'s',hash:'s',localDateTime:'2027-01-11T11:00:00-05:00',checkedAt:'2026-12-19T00:00:00Z',...countSeats(map(reserved,opts),'aavbq')});

test('seat counts save the screen number and exact R seat labels with their own prices',()=>{
  const r=countSeats(map(['A1','B2'],{extraSeats:[seat('E1',5,1,'R','2')]}),'aavbq');
  assert.equal(r.screen,'2');assert.equal(r.status,'verified');
  assert.deepEqual(r.reservedSeats,[['A1',1650,1,1],['B2',1650,2,2],['E1',2000,5,1]]);
  const noScreen=map(['A1']);delete noScreen.auditoriumId;assert.equal(countSeats(noScreen,'aavbq').screen,null,'missing screen stays unknown');
  const badLabel=map(['A1']);badLabel.seats[0].id='<b>';assert.equal(countSeats(badLabel,'aavbq').reservedSeats,null,'unlabelled R seats disable the list for that show');
});

test('the repository blocked-seats file is valid, and malformed lists are rejected',()=>{
  const index=validateBlockedSeats(JSON.parse(fs.readFileSync(new URL('../data/blocked-seats.json',import.meta.url),'utf8')));
  assert.deepEqual([...index.get('aavbq|2').seats],['A6','F7','J11']);
  assert.deepEqual([...index.get('aauru|3').seats],['C4','E10','F12','G7','G8']);
  for(const bad of [{version:2,screens:[]},{version:1,screens:[{theaterId:'AA VBQ',screen:'2',seats:['A1']}]},{version:1,screens:[{theaterId:'aavbq',screen:'2',seats:[]}]},{version:1,screens:[{theaterId:'aavbq',screen:'2',seats:['A1','A1']}]},{version:1,screens:[{theaterId:'aavbq',screen:'2',seats:['A1']},{theaterId:'aavbq',screen:'2',seats:['B1']}]},{version:1,screens:[{theaterId:'aavbq',screen:'2',seats:['<x>']}]}])
    assert.throws(()=>validateBlockedSeats(bad));
});

test('listed seats are removed only when R on that exact theatre and screen; real bookings stay',()=>{
  const r=applyBlockedSeats(record(['A1','C3','D4','D5']),list);
  assert.equal(r.booked,2);assert.equal(r.grossCents,3300);assert.deepEqual(r.blockedSeatsRemoved,['A1','C3']);assert.equal(r.blockedSeatsRemovedCount,2);
  assert.equal(r.blockedSeatBase.booked,4);assert.equal(r.blockedSeatBase.grossCents,6600);assert.equal(r.occupancy,2/20*100);assert.equal(r.available,16,'availability is never changed');
  const other=applyBlockedSeats(record(['A1','C3'],{screen:5}),list);
  assert.equal(other.booked,2,'same seat labels on another screen are real bookings');assert.equal(other.blockedSeatBase,undefined);
  const otherTheatre=applyBlockedSeats({...record(['A1']),theaterId:'aaxpt'},list);assert.equal(otherTheatre.booked,1);
});

test('a listed seat that is not reserved is flagged for review, never used to remove sales',()=>{
  const r=applyBlockedSeats(record(['A1','D4']),list);
  assert.equal(r.booked,1);assert.deepEqual(r.blockedSeatsNotReserved,['C3']);
  assert.ok(r.warnings.some(w=>w.includes('C3')&&w.includes('check whether')));
});

test('re-applying is idempotent and an edited or empty list restores raw values',()=>{
  const once=applyBlockedSeats(record(['A1','C3','D4']),list),twice=applyBlockedSeats(once,list);
  assert.deepEqual(twice,once);
  const cleared=applyBlockedSeats(once,new Map());
  assert.equal(cleared.booked,3);assert.equal(cleared.grossCents,4950);assert.equal(cleared.blockedSeatsRemoved,undefined);assert.equal(cleared.blockedSeatBase,undefined);
});

test('provider-reconciled shows never remove the same blocked seat twice',()=>{
  const r=applyBlockedSeats({...record(['A1','C3','D4']),status:'provider-reconciled',booked:2,grossCents:3300,excludedReservedPositions:1,capacity:19},list);
  assert.equal(r.booked,1,'two listed R seats, one already excluded by reconciliation');assert.equal(r.grossCents,1650);
  const all=applyBlockedSeats({...record(['A1','C3']),status:'provider-reconciled',booked:0,grossCents:0,excludedReservedPositions:2,capacity:18},list);
  assert.equal(all.booked,0);assert.equal(all.blockedSeatsRemovedCount,0);
});

test('mixed seat prices are subtracted per seat; unknown prices make gross unknown, not wrong',()=>{
  const index=validateBlockedSeats({version:1,screens:[{theaterId:'aavbq',screen:'2',seats:['A1','E1']}]});
  const r=applyBlockedSeats(record(['A1','B2'],{extraSeats:[seat('E1',5,1,'R','2')]}),index);
  assert.equal(r.booked,1);assert.equal(r.grossCents,1650,'1650 + 1650 + 2000 minus A1 (1650) and E1 (2000)');
  const unpriced=record(['A1','B2']);unpriced.reservedSeats[0][1]=null;
  assert.equal(applyBlockedSeats(unpriced,list).grossCents,null);
});

test('sold-out estimates on a listed screen remove the listed seats too',()=>{
  const previous={movieId:'248907',date:'2027-01-11',records:[{...record(['A1','C3','D4']),countingVersion:3}]};
  const fallback=soldOutFallback(previous,{movieId:'248907',date:'2027-01-11',theaterId:'aavbq',hash:'s',localDateTime:'2027-01-11T11:00:00-05:00'});
  assert.equal(fallback.screen,'2');
  const r=applyBlockedSeats({theaterId:'aavbq',...fallback},list);
  assert.equal(r.booked,18);assert.equal(r.grossCents,18*1650);
});

test('suggestions list seats R in every show on one screen, skip busy shows and listed seats',()=>{
  const theaters=[{id:'aavbq',name:'Cinemark Bistro Charlotte',shows:[]}];
  const shows=[['A1','C3','B5'],['A1','C3','B5','D1','D2'],['A1','C3','B5']].map((ids,i)=>({...record(ids),showId:'s'+i}));
  const data=applyBlockedSeatsToReport({theaters,records:shows},list);
  assert.deepEqual(suggestBlockedSeats(data,list),[{theaterId:'aavbq',theater:'Cinemark Bistro Charlotte',screen:'2',shows:3,seats:['B5']}]);
  assert.deepEqual(suggestBlockedSeats({theaters,records:shows.slice(0,2)},list),[],'needs at least 3 shows');
  const busy=[...shows,{...record(['A1','C3','B5','A2','A3','A4','A5','B1','B2','B3','B4']),showId:'busy'}];
  assert.deepEqual(suggestBlockedSeats({theaters,records:busy},list),[],'a show over half full stops suggestions for that screen');
  assert.equal(data.blockedSeats.removedSeats,6);
});

test('reports show screen, raw and adjusted booked, removed seats and suggestions',()=>{
  const theaters=[{id:'aavbq',name:'Cinemark Bistro Charlotte',state:'NC',city:'Charlotte',chain:'Cinemark',shows:['s0','s1','s2'].map((id,i)=>({id,localDateTime:`2027-01-11T1${i}:00:00-05:00`,format:'Standard',bookingUrl:'https://tickets.fandango.com/x?mid=248907'}))}];
  const records=[['A1','C3','B5'],['A1','C3','B5','D1'],['A1','C3','B5']].map((ids,i)=>({...record(ids),showId:'s'+i,hash:'s'+i,localDateTime:theaters[0].shows[i].localDateTime,countingVersion:3}));
  const data={version:1,movieId:'248907',date:'2027-01-11',scope:'nationwide',mode:'seats',checkedAt:'2026-12-19T01:00:00Z',...applyBlockedSeatsToReport({theaters,records},list)};
  data.blockedSeatSuggestions=suggestBlockedSeats(data,list);
  const r=reports(data);
  assert.equal(r.summary.booked,4);assert.equal(r.summary.bookedRaw,10);assert.equal(r.summary.blockedSeatsRemoved,6);
  const [header,first]=r.csv.split('\r\n');
  assert.ok(header.includes('"Format","Screen","Status","Booked/held","Booked/held (raw)","Blocked seats removed"'));
  assert.ok(first.includes('"Standard","2","verified","1","3","A1 C3"'));
  assert.ok(r.html.includes('Possible blocked seats (not applied)'));assert.ok(r.html.includes('<td>B5</td>'));
  const viewer=validateReport(data),rows=makeRows(viewer);
  assert.equal(summarize(rows).booked,4,'the website uses the adjusted count');
  assert.equal(rows[0].record.screen,'2');assert.equal(rows[0].record.bookedRaw,3);assert.deepEqual(rows[0].record.blockedSeats,['A1','C3']);
});

test('a show whose only reserved seats are listed blocked seats without prices ends at $0, not unpriced',()=>{
  // Cinemark Century Oakridge 20 screen 10: J4 and J5 are R on the map with no price; nothing else is booked.
  const r={movieId:'248907',date:'2027-01-11',theaterId:'aavbq',showId:'s',hash:'s',localDateTime:'2027-01-11T11:00:00-05:00',checkedAt:'2026-12-19T00:00:00Z',countingVersion:3,status:'verified',capacity:20,available:18,booked:2,blocked:0,mappedTotal:20,reportedTotal:20,reportedAvailable:18,priceCents:null,grossCents:null,currency:'USD',screen:'2',reservedSeats:[['A1',null,1,1],['C3',null,3,3]],occupancy:10,warnings:[]};
  const out=applyBlockedSeats(r,list);
  assert.equal(out.booked,0);assert.equal(out.grossCents,0);assert.equal(out.blockedSeatBase.grossCents,null,'raw value kept');
  assert.deepEqual(applyBlockedSeats(out,list),out,'idempotent');
  const partly={...r,booked:3,reservedSeats:[...r.reservedSeats,['B2',null,2,2]]};
  assert.equal(applyBlockedSeats(partly,list).grossCents,null,'a real booking with no price stays unpriced');
});

test('seats confirmed in the viewer drop from tickets and gross, together with the repository list',()=>{
  const theaters=[{id:'aavbq',name:'Cinemark Bistro Charlotte',state:'NC',city:'Charlotte',chain:'Cinemark',shows:['s0','s1','s2'].map((id,i)=>({id,localDateTime:`2027-01-11T1${i}:00:00-05:00`,format:'Standard',bookingUrl:'https://tickets.fandango.com/x?mid=248907'}))}];
  const records=[['A1','C3','B5'],['A1','C3','B5','D1'],['A1','C3','B5']].map((ids,i)=>({...record(ids),showId:'s'+i,hash:'s'+i,localDateTime:theaters[0].shows[i].localDateTime,countingVersion:3}));
  const data={version:1,movieId:'248907',date:'2027-01-11',scope:'nationwide',mode:'seats',checkedAt:'2026-12-19T01:00:00Z',...applyBlockedSeatsToReport({theaters,records},list)};
  data.blockedSeatSuggestions=suggestBlockedSeats(data,list);
  assert.deepEqual(data.blockedSeatSuggestions.map(x=>x.seats),[['B5']]);
  const confirmed=[{theaterId:'aavbq',screen:'2',seats:['B5'],theater:'Cinemark Bistro Charlotte',confirmedAt:'2026-12-22T00:00:00Z'}];
  const once=applyConfirmedSeats(data,confirmed),twice=applyConfirmedSeats(once,confirmed);
  const v=validateReport(once),sum=summarize(makeRows(v));
  assert.equal(sum.booked,1,'B5 removed from all 3 shows; A1 and C3 stay removed; D1 is a real booking');
  assert.equal(sum.grossCents,1650);
  assert.equal(summarize(makeRows(validateReport(twice))).booked,1,'applying again never removes twice');
  assert.equal(v.blockedSuggestions[0].confirmed,true);
  assert.equal(summarize(makeRows(validateReport(applyConfirmedSeats(data,[])))).booked,4,'undo returns to the repository figures');
  const otherScreen=applyConfirmedSeats(data,[{...confirmed[0],screen:'5'}]);
  assert.equal(summarize(makeRows(validateReport(otherScreen))).booked,4,'only the exact theatre and screen');
});
