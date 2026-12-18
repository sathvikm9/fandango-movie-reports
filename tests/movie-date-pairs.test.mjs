import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInputs} from '../src/config.mjs';
test('three movies with different dates produce exactly three jobs, not nine',()=>{
  const c=parseInputs({MOVIE_DATE_PAIRS:'111111:2027-01-11,222222:2027-01-13,333333:2027-01-09'});
  assert.equal(c.pairing,'explicit');assert.deepEqual(c.include,[{movieId:'111111',date:'2027-01-11'},{movieId:'222222',date:'2027-01-13'},{movieId:'333333',date:'2027-01-09'}]);
});
test('explicit pairs allow one movie on multiple dates and deduplicate repeats',()=>{
  const c=parseInputs({MOVIE_DATE_PAIRS:'111111 : 2027-01-11;111111:2027-01-12\n111111:2027-01-11'});assert.equal(c.include.length,2);
});
test('old cross-product input stays compatible',()=>{
  const c=parseInputs({MOVIE_IDS:'111111,222222',SHOW_DATES:'2027-01-11,2027-01-13'});assert.equal(c.include.length,4);assert.equal(c.pairing,'cross-product');
});
test('ambiguous mixed inputs fail before scanning',()=>{
  for(const extra of [{MOVIE_IDS:'111111'},{SHOW_DATES:'2027-01-11'}])assert.throws(()=>parseInputs({MOVIE_DATE_PAIRS:'111111:2027-01-11',...extra}),/not both/);
});
test('invalid IDs, malformed pairs and impossible dates are rejected',()=>{
  for(const pairs of ['x:2027-01-11','111111=2027-01-11','111111:2027-02-30','111111:2027-01-11;echo hi','../x:2027-01-11'])assert.throws(()=>parseInputs({MOVIE_DATE_PAIRS:pairs}));
});
test('explicit-pair limits are based on actual requested jobs, not a hypothetical cross product',()=>{
  const dates=Array.from({length:4},(_,i)=>`2027-01-${String(i+1).padStart(2,'0')}`);
  assert.equal(parseInputs({MOVIE_DATE_PAIRS:['111111','222222','333333','444444'].map((id,i)=>`${id}:${dates[i]}`).join(',')}).include.length,4);
  const tooMany=['111111','222222','333333','444444'].flatMap(id=>dates.map(date=>`${id}:${date}`));assert.throws(()=>parseInputs({MOVIE_DATE_PAIRS:tooMany.join(',')}),/12/);
  assert.throws(()=>parseInputs({MOVIE_DATE_PAIRS:['1','2','3','4','5'].map(id=>`${id}:2027-01-11`).join(',')}),/1-4/);
});
test('optional movie names label exact IDs without changing requested pairs',()=>{
  const singles=parseInputs({MOVIE_DATE_PAIRS:'248728:2027-01-12',MOVIE_NAMES:'Kaaka'});
  assert.deepEqual(singles.include,[{movieId:'248728',date:'2027-01-12',movieTitle:'Kaaka'}]);
  const multi=parseInputs({MOVIE_DATE_PAIRS:'248728:2027-01-12,247784:2026-12-23',MOVIE_NAMES:'248728=Kaaka;247784=Dada'});
  assert.deepEqual(multi.include,[{movieId:'248728',date:'2027-01-12',movieTitle:'Kaaka'},{movieId:'247784',date:'2026-12-23',movieTitle:'Dada'}]);
  assert.throws(()=>parseInputs({MOVIE_DATE_PAIRS:'248728:2027-01-12',MOVIE_NAMES:'247784=Dada'}),/requested ID/);
  assert.throws(()=>parseInputs({MOVIE_DATE_PAIRS:'248728:2027-01-12',MOVIE_NAMES:'Kaaka|bad'}),/Movie names/);
});
