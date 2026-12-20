import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmScreenCapacity} from '../src/screen-capacity.mjs';

const base={movieId:'247784',date:'2026-12-23',theaterId:'aatfb',screen:'8',capacity:111,mappedTotal:111,available:74,booked:37,blocked:0,currency:'USD'};
const verified={...base,showId:'v2-'+'1'.repeat(64),localDateTime:'2026-12-23T20:40:00-06:00',status:'verified',reportedTotal:111,reportedAvailable:74};
const mapOnly={...base,showId:'v2-'+'2'.repeat(64),localDateTime:'2026-12-23T17:05:00-06:00',status:'map-only',available:79,booked:32,reportedTotal:null,reportedAvailable:null,capacityStatus:'map'};

test('a map-only show is confirmed by a verified show on the same screen with the same drawn seats', ()=>{
  const out=confirmScreenCapacity({records:[mapOnly,verified]});
  const r=out.records[0];
  assert.equal(r.capacityStatus,'screen-confirmed');assert.equal(r.screenConfirmedBy,verified.showId);assert.equal(r.screenConfirmedTime,verified.localDateTime);
  assert.equal(r.status,'map-only');assert.equal(r.booked,32);assert.equal(out.screenConfirmedMaps,1);
  assert.deepEqual(confirmScreenCapacity(out).records,out.records,'idempotent');
});

test('no confirmation for another screen, another drawn-seat count or an unverified show', ()=>{
  for(const other of [{...verified,screen:'9'},{...verified,mappedTotal:110,capacity:110,reportedTotal:110},{...verified,status:'count-agreement'},{...verified,theaterId:'aacut'}]){
    const r=confirmScreenCapacity({records:[mapOnly,other]}).records[0];
    assert.equal(r.capacityStatus,'map');assert.equal(r.screenConfirmedBy,undefined);
  }
});

test('a stale confirmation is removed when the verified show is gone', ()=>{
  const stale={...mapOnly,screenConfirmedBy:verified.showId,screenConfirmedTime:verified.localDateTime,capacityStatus:'screen-confirmed'};
  assert.equal(confirmScreenCapacity({records:[stale]}).records[0].screenConfirmedBy,undefined);
});
