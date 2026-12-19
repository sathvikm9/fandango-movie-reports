import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync,createInflateRaw} from 'node:zlib';
import {Transform} from 'node:stream';
import {validateReport,makeRows,summarize,groupRows,safeBooking,toCSV,crc32,jsonFromZip} from '../web/core.mjs';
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
