import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {rememberedTheatreZips,searchPlan,MAX_REMEMBERED_ZIPS} from '../src/zip-plan.mjs';

function dataCheckout(reports){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'zip-plan-'));
  for(const [rel,content] of Object.entries(reports)){
    const file=path.join(root,rel);fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,typeof content==='string'?content:JSON.stringify(content));
  }
  return root;
}
const report=zips=>({version:1,theaters:zips.map((zip,i)=>({id:'t'+i,zip}))});

test('remembers theatre ZIPs from every completed report, any movie, date, scope or mode',()=>{
  const root=dataCheckout({
    'movies/111111/2027-01-11/nationwide/seats/latest.json':report(['75001','75002',null,'bad']),
    'movies/222222/2027-01-14/zips-abc123/showtimes/latest.json':report(['75002','90210','90210']),
    'movies/222222/2027-01-14/nationwide/seats/checkpoint.json':report(['11111']),
    'movies/333333/2027-01-05/nationwide/seats/latest.json':'{broken json',
    'movies/notanid/2027-01-05/nationwide/seats/latest.json':report(['22222'])
  });
  const {zips,skipped}=rememberedTheatreZips(root);
  assert.deepEqual(zips,[['75002',2],['75001',1],['90210',1]],'most-seen first; checkpoints and malformed paths ignored; one count per report');
  assert.equal(skipped,2,'broken JSON and unexpected paths are skipped, not fatal');
  assert.deepEqual(rememberedTheatreZips(path.join(root,'missing')).zips,[]);
});

test('base plan is unchanged and remembered ZIPs are added after it without duplicates',()=>{
  const markets=[['Dallas, TX','75201'],['Old alias','85117']];
  const plan=searchPlan({markets,aliases:{'85117':'85217','85118':'85218'},excluded:['87654'],previousTheatres:['75001'],remembered:[['75001',3],['75201',2],['85118',2],['87654',1],['abcde',1],['90210',1]]});
  assert.deepEqual(plan.zips,['75201','85217','75001','85218','90210']);
  assert.equal(plan.baseZips,3);assert.equal(plan.rememberedZips,2);assert.equal(plan.rememberedAvailable,2);
});

test('remembered ZIPs are capped, keeping the most-seen theatres',()=>{
  const remembered=Array.from({length:MAX_REMEMBERED_ZIPS+25},(_,i)=>[String(10000+i),MAX_REMEMBERED_ZIPS+25-i]);
  const plan=searchPlan({markets:[['A','99999']],remembered});
  assert.equal(plan.rememberedZips,MAX_REMEMBERED_ZIPS);assert.equal(plan.rememberedAvailable,MAX_REMEMBERED_ZIPS+25);
  assert.equal(plan.zips[1],'10000');assert.ok(!plan.zips.includes(String(10000+MAX_REMEMBERED_ZIPS)));
  assert.equal(searchPlan({markets:[['A','99999']],remembered,limit:0}).zips.length,1);
});
