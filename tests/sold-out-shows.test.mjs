import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateSoldOutShows,applySoldOutShows,applySoldOutShowsToReport} from '../src/sold-out-shows.mjs';

const hash='v2-'+'a'.repeat(64);
const entry={movieId:'247784',date:'2026-12-23',theaterId:'aamac',theater:'Regal Commerce Center',localDateTime:'2026-12-23T17:00:00-05:00',showId:hash,capacity:128,priceCents:1545,verifiedOn:'2026-12-19'};
const identity={movieId:'247784',date:'2026-12-23',theaterId:'aamac',hash,showId:hash,localDateTime:'2026-12-23T17:00:00-05:00',checkedAt:'2026-12-20T00:32:50.593Z'};

test('the committed sold-out list is valid', ()=>{
  const index=validateSoldOutShows(JSON.parse(fs.readFileSync(new URL('../data/sold-out-shows.json',import.meta.url))));
  assert.ok(index.size>=2);
});

test('an unresolved sold-out show becomes fully booked at the confirmed price', ()=>{
  const index=validateSoldOutShows({version:1,shows:[entry]});
  const r=applySoldOutShows({...identity,status:'unknown',reason:'sold-out'},index);
  assert.equal(r.status,'soldout-estimate');assert.equal(r.source,'owner-verified');
  assert.equal(r.booked,128);assert.equal(r.capacity,128);assert.equal(r.available,0);assert.equal(r.grossCents,197760);
  assert.equal(r.reason,undefined);assert.equal(r.checkedAt,identity.checkedAt);
  assert.deepEqual(applySoldOutShows(r,index),r,'idempotent');
});

test('a prior-capacity estimate is replaced, a live count is kept', ()=>{
  const index=validateSoldOutShows({version:1,shows:[entry]});
  assert.equal(applySoldOutShows({...identity,status:'soldout-estimate',capacity:120,booked:120,available:0,blocked:0,priceCents:1545,grossCents:185400,currency:'USD'},index).booked,128);
  const live={...identity,status:'verified',capacity:128,booked:126,available:2,blocked:0,priceCents:1545,grossCents:194670,currency:'USD'};
  const out=applySoldOutShowsToReport({movieId:'247784',date:'2026-12-23',records:[live]},index);
  assert.deepEqual(out.records[0],live);assert.deepEqual(out.soldOutShows,{listed:1,applied:0,liveKept:1});
});

test('only the exact show is changed', ()=>{
  const index=validateSoldOutShows({version:1,shows:[entry]});
  for(const other of [{...identity,localDateTime:'2026-12-23T21:10:00-05:00'},{...identity,showId:'v2-'+'b'.repeat(64)},{...identity,theaterId:'aacut'},{...identity,date:'2026-12-24'},{...identity,movieId:'248678'}]){
    const r={...other,status:'unknown',reason:'sold-out'};
    assert.equal(applySoldOutShows(r,index),r);
  }
});

test('broken entries stop the run', ()=>{
  for(const bad of [{...entry,showId:'5pm'},{...entry,capacity:0},{...entry,priceCents:15.45},{...entry,verifiedOn:undefined},{...entry,localDateTime:'5 PM'}])
    assert.throws(()=>validateSoldOutShows({version:1,shows:[bad]}));
  assert.throws(()=>validateSoldOutShows({version:1,shows:[entry,entry]}),/duplicate/);
});
