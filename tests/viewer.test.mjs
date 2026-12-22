import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync,createInflateRaw} from 'node:zlib';
import {Transform} from 'node:stream';
import {validateReport,makeRows,summarize,groupRows,safeBooking,toCSV,crc32,jsonFromZip,comparisonCandidates,salesGrowth} from '../web/core.mjs';
import {legacyFormat} from '../web/legacy-formats.mjs';
function fixture(){return {version:1,movieId:'123456',date:'2027-01-12',mode:'seats',checkedAt:'2026-12-18T16:00:00Z',theaters:[{id:'a',name:'AMC Example',city:'Dallas',state:'TX',chain:'AMC',shows:[{id:'s',localDateTime:'2027-01-12T19:00:00-06:00',bookingUrl:'https://tickets.fandango.com/x?mid=123456'}]}],records:[{countingVersion:3,movieId:'123456',date:'2027-01-12',theaterId:'a',showId:'s',localDateTime:'2027-01-12T19:00:00-06:00',checkedAt:'2026-12-18T15:59:00Z',status:'verified',capacity:100,booked:60,available:40,grossCents:120000,currency:'USD'}]};}
function zip(text,compress=false){const name=Buffer.from('latest.json'),data=Buffer.from(text),packed=compress?deflateRawSync(data):data;const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(compress?8:0,8);local.writeUInt32LE(crc32(data),14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(compress?8:0,10);central.writeUInt32LE(crc32(data),16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+packed.length,16);const b=Buffer.concat([local,name,packed,central,name,end]);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);}
test('viewer validates data and computes weighted totals without trusting summary',()=>{
  const raw=fixture();raw.summary={booked:999999};const report=validateReport(raw),rows=makeRows(report),s=summarize(rows);
  assert.equal(s.booked,60);assert.equal(s.occupancy,60);assert.equal(s.grossCents,120000);assert.equal(groupRows(rows,r=>r.theater.state)[0].name,'TX');
});
test('older exact-show XD labels are corrected without guessing from theatre name',()=>{
  const hash='v2-0b1b8ea1ace549276fe19e74dc4269896edbbfe113206146512f89af661eb775';
  assert.equal(legacyFormat('248728','2027-01-12',hash,'Premium Format'),'XD');
  assert.equal(legacyFormat('248728','2027-01-12',hash,'Standard'),'Standard');
  assert.equal(legacyFormat('248728','2027-01-12',hash,'IMAX'),'IMAX');
  assert.equal(legacyFormat('248728','2027-01-12',hash,'D-BOX'),'D-Box');
  assert.equal(legacyFormat('248728','2027-01-12',hash,'Dolby Cinema'),'Dolby Cinema');
  for(const format of ['4DX','ScreenX','Dolby Cinema'])assert.equal(legacyFormat('999999','2027-01-20','v2-new',format),format,'new scanner rows survive viewer import');
  assert.equal(legacyFormat('999999','2027-01-20','v2-new','Dolby Atmos'),'Other PLF');
  assert.equal(legacyFormat('248728','2027-01-13',hash,'Premium Format'),'Other PLF');
  assert.equal(legacyFormat('248728','2027-01-12','v2-unknown','Premium Format'),'Other PLF');
  const raw=fixture();raw.movieId='248728';raw.theaters[0].name='Cinemark Dallas XD and IMAX';raw.theaters[0].shows[0].id=hash;raw.theaters[0].shows[0].format='Premium Format';raw.records[0].movieId='248728';raw.records[0].showId=hash;
  assert.equal(makeRows(validateReport(raw))[0].show.format,'XD');
});
test('unknown counts and prices remain unknown',()=>{
  const raw=fixture();raw.records[0].status='unknown';delete raw.records[0].capacity;delete raw.records[0].booked;const s=summarize(makeRows(validateReport(raw)));
  assert.equal(s.booked,null);assert.equal(s.grossCents,null);assert.equal(s.unknown,1);
});
test('unknown map payloads cannot inject markup through numeric display fields',()=>{
  const f=fixture();Object.assign(f.records[0],{status:'unknown',booked:'<img src=x onerror=alert(1)>',capacity:'<script>bad</script>',grossCents:'bad'});
  const r=makeRows(validateReport(f))[0].record;assert.equal(r.booked,null);assert.equal(r.capacity,null);assert.equal(r.grossCents,null);
});
test('rejects cross-movie records, duplicate IDs, negative counts and invalid dates',()=>{
  let f=fixture();f.records[0].movieId='9';assert.throws(()=>validateReport(f));
  f=fixture();f.theaters[0].shows.push(f.theaters[0].shows[0]);assert.throws(()=>validateReport(f),/Duplicate/);
  f=fixture();f.records[0].capacity=-1;assert.throws(()=>validateReport(f));
  f=fixture();f.date='2027-02-30';assert.throws(()=>validateReport(f));
});
test('links are allowlisted, CSV formulas neutralized',()=>{
  assert.equal(safeBooking('javascript:alert(1)','123456'),null);assert.equal(safeBooking('https://evil.test/?mid=123456','123456'),null);
  const f=fixture();f.theaters[0].name='=HYPERLINK("bad")';assert.ok(toCSV(makeRows(validateReport(f))).includes("'=HYPERLINK"));
});
test('reads stored and deflated ZIPs without executing archive HTML',async()=>{
  const text=JSON.stringify(fixture());assert.equal(await jsonFromZip(zip(text)),text);
  // Node 22 lacks the browser's deflate-raw stream format; use the same stream interface.
  const Native=globalThis.DecompressionStream;
  try{globalThis.DecompressionStream=class{constructor(format){return format==='deflate-raw'?Transform.toWeb(createInflateRaw()):new Native(format);}};assert.equal(await jsonFromZip(zip(text,true)),text);}finally{globalThis.DecompressionStream=Native;}
});
test('rejects malformed ZIP and corrupt checksums',async()=>{
  await assert.rejects(jsonFromZip(new ArrayBuffer(8)),/Invalid ZIP/);
  const archive=zip('hello');const bytes=new Uint8Array(archive);bytes[41]^=1;await assert.rejects(jsonFromZip(archive),/checksum/);
});
function growthScan(checkedAt,shows){
  const theaters=[{id:'a',name:'AMC Example',city:'Dallas',state:'TX',chain:'AMC',shows:[]},{id:'b',name:'Cinemark XD',city:'Plano',state:'TX',chain:'Cinemark',shows:[]}],records=[];
  for(const [theaterId,id,format,booked,gross] of shows){
    const localDateTime='2027-01-12T19:00:00-06:00';theaters.find(t=>t.id===theaterId).shows.push({id,localDateTime,format});
    records.push(booked===null?{countingVersion:3,movieId:'123456',date:'2027-01-12',theaterId,showId:id,localDateTime,checkedAt,status:'unknown',reason:'HTTP 500'}:{countingVersion:3,movieId:'123456',date:'2027-01-12',theaterId,showId:id,localDateTime,checkedAt,status:'verified',capacity:100,booked,available:100-booked,grossCents:gross,currency:'USD'});
  }
  return validateReport({version:1,movieId:'123456',date:'2027-01-12',mode:'seats',scope:'nationwide',checkedAt,theaters,records});
}
test('sales growth compares only shows known in both scans, by theatre and format',()=>{
  const before=growthScan('2026-12-18T16:00:00Z',[['a','s1','Standard',10,20000],['a','s2','Standard',5,10000],['b','x1','XD',20,null],['b','x2','XD',null,null],['b','gone','XD',3,6000]]);
  const after=growthScan('2026-12-18T22:00:00Z',[['a','s1','Standard',25,50000],['a','s2','Standard',4,8000],['b','x1','XD',50,90000],['b','x2','XD',30,60000],['b','new','XD',9,18000]]);
  const g=salesGrowth(makeRows(after),before);
  assert.deepEqual([g.total.shows,g.total.bookedBefore,g.total.bookedNow,g.total.bookedChange],[3,35,79,44]);
  assert.equal(g.total.grossChange,28000,'x1 has no earlier price, so only s1 and s2 enter gross change');assert.equal(g.total.unpriced,1);
  assert.deepEqual([g.newShows,g.removedShows,g.notComparable],[1,1,1]);
  assert.deepEqual(g.theatres.map(x=>[x.name,x.bookedChange]),[['b',30],['a',14]]);
  assert.deepEqual(g.formats.map(x=>[x.name,x.shows,x.bookedChange]),[['XD',1,30],['Standard',2,14]]);
  assert.equal(g.previousCheckedAt,'2026-12-18T16:00:00Z');
  assert.deepEqual(g.shows.map(x=>[x.show.id,x.bookedChange,x.grossChange]),[['s1',15,30000],['s2',-1,-2000],['x1',30,null]],'per-show changes back the ticket and gross lists');
  assert.deepEqual([g.added.map(x=>x.show.id),g.removed.map(x=>x.show.id),g.unknownShows.map(x=>x.show.id)],[['new'],['gone'],['x2']]);
  assert.equal(g.unknownShows[0].before.status,'unknown');
  const filtered=salesGrowth(makeRows(after).filter(r=>r.theater.id==='a'),before);
  assert.deepEqual([filtered.total.bookedChange,filtered.removedShows,filtered.newShows],[14,0,0],'filters apply to both scans');
});
test('comparison candidates are earlier scans of the same movie/date/scope/mode only, newest first',()=>{
  const active={movieId:'1',date:'2027-01-12',scope:'nationwide',mode:'seats',checkedAt:'2026-12-18T22:00:00Z'};
  const base={movieId:'1',date:'2027-01-12',scope:'nationwide',mode:'seats'};
  const options=[
    {key:'self',...base,checkedAt:active.checkedAt},
    {key:'later',...base,checkedAt:'2026-12-19T01:00:00Z'},
    {key:'morning',...base,checkedAt:'2026-12-18T10:00:00Z',eventAt:'2026-12-18T10:00:00Z',kind:'scan'},
    {key:'morning-rebuilt',...base,checkedAt:'2026-12-18T10:00:00Z',eventAt:'2026-12-18T12:00:00Z',kind:'recalculated'},
    {key:'noon',...base,checkedAt:'2026-12-18T16:00:00Z'},
    {key:'other-date',...base,date:'2027-01-11',checkedAt:'2026-12-18T09:00:00Z'},
    {key:'pilot',...base,scope:'zips-abc',checkedAt:'2026-12-18T09:00:00Z'},
    {key:'showtimes',...base,mode:'showtimes',checkedAt:'2026-12-18T09:00:00Z'},
    {key:'other-movie',...base,movieId:'2',checkedAt:'2026-12-18T09:00:00Z'}];
  assert.deepEqual(comparisonCandidates(active,'self',options).map(o=>o.key),['noon','morning-rebuilt']);
  assert.deepEqual(comparisonCandidates({...active,checkedAt:'2026-12-18T10:00:00Z'},'x',options),[]);
});

test('rechecked reports open: rechecked shows may be checked after the scan, never after the recheck',()=>{
  const raw=fixture();raw.records[0].checkedAt='2026-12-18T18:00:00Z';
  assert.throws(()=>validateReport(raw),/Orphan, duplicate or mismatched/,'a plain scan still rejects later check times');
  const rechecked={...raw,recheckedAt:'2026-12-18T18:05:00Z'};
  const report=validateReport(rechecked);assert.equal(report.recheckedAt,'2026-12-18T18:05:00Z');assert.equal(summarize(makeRows(report)).booked,60);
  assert.throws(()=>validateReport({...rechecked,recheckedAt:'2026-12-18T17:59:00Z'}),/Orphan, duplicate or mismatched/);
  assert.throws(()=>validateReport({...raw,recheckedAt:'2026-12-18T15:00:00Z'}),/Orphan, duplicate or mismatched/,'a recheck time before the scan is ignored');
});

test('average ticket price uses only counted, priced shows with tickets', async ()=>{
  const {atpCents}=await import('../web/core.mjs');
  const rec=(booked,grossCents,status='verified')=>({record:{status,booked,grossCents}});
  assert.equal(atpCents([rec(10,15000),rec(5,9000)]),1600);
  assert.equal(atpCents([rec(10,15000),rec(3,null),rec(0,0),rec(null,null,'unknown'),{record:null}]),1500);
  assert.equal(atpCents([rec(0,0)]),null);
});

test('owner format corrections apply only to the exact listed shows', async ()=>{
  const {legacyFormat}=await import('../web/legacy-formats.mjs');
  assert.equal(legacyFormat('248907','2027-01-11','v2-191233d12ffe3094a27c65d7ea04ac552febf0d13367f5d529e6485adee56fa9','4DX'),'Standard');
  assert.equal(legacyFormat('248907','2027-01-11','v2-'+'0'.repeat(64),'4DX'),'4DX');
  assert.equal(legacyFormat('248728','2027-01-12','v2-191233d12ffe3094a27c65d7ea04ac552febf0d13367f5d529e6485adee56fa9','4DX'),'4DX');
});
