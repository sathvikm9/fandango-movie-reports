import test from 'node:test';
import assert from 'node:assert/strict';
import {ordinal,showsHeading,reportTime,imageModel} from '../web/report-image.mjs';
test('image headings use only month/day and handle ordinal suffixes',()=>{
  assert.equal(showsHeading('2026-12-23'),'Dec 23rd shows');assert.equal(showsHeading('2027-01-12'),'Jan 12th shows');
  for(const [day,expected]of [[1,'1st'],[2,'2nd'],[3,'3rd'],[11,'11th'],[12,'12th'],[13,'13th'],[21,'21st'],[22,'22nd'],[23,'23rd'],[31,'31st']])assert.equal(ordinal(day),expected);
});
test('report timestamps include Central and IST with date rollover',()=>{
  const at='2026-12-18T04:45:00Z';assert.equal(reportTime(at,'America/Chicago'),'Dec 17th, 2026 10:45pm CST');assert.equal(reportTime(at,'Asia/Kolkata'),'Dec 18th, 2026 10:15am IST');
});
test('image model includes filtered totals, state order, grouped chains and top 20 only',()=>{
  const rows=Array.from({length:25},(_,i)=>({theater:{id:String(i),name:'Theatre '+i,state:i%2?'TX':'AL',city:'City',chain:i%2?'Cinemark':'AMC'},show:{id:String(i)},record:{status:'verified',capacity:100,booked:i,available:100-i,grossCents:i*100}}));
  const m=imageModel(rows,'2027-01-12','2026-12-18T16:00:00Z');assert.equal(m.theaters.length,20);assert.equal(m.theaters[0].rows[0].theater.id,'24');assert.deepEqual(m.states.map(s=>s.name),['AL','TX']);assert.equal(m.summary.shows,25);assert.equal(m.chains.length,2);
  const filtered=imageModel(rows.filter(r=>r.theater.state==='TX'),'2027-01-12','2026-12-18T16:00:00Z');assert.equal(filtered.states.length,1);assert.equal(filtered.summary.shows,12);
});
