import test from 'node:test';
import assert from 'node:assert/strict';
import {ordinal,showsHeading,reportTime,imageModel} from '../web/report-image.mjs';
import {formatGroups,warningGroups} from '../web/core.mjs';
test('image headings use only month/day and handle ordinal suffixes',()=>{
  assert.equal(showsHeading('2026-12-23'),'Dec 23rd shows');assert.equal(showsHeading('2027-01-12'),'Jan 12th shows');
  for(const [day,expected]of [[1,'1st'],[2,'2nd'],[3,'3rd'],[11,'11th'],[12,'12th'],[13,'13th'],[21,'21st'],[22,'22nd'],[23,'23rd'],[31,'31st']])assert.equal(ordinal(day),expected);
});
test('report timestamps include Central and IST with date rollover',()=>{
  const at='2026-12-18T04:45:00Z';assert.equal(reportTime(at,'America/Chicago'),'Dec 17th, 2026 10:45pm CST');assert.equal(reportTime(at,'Asia/Kolkata'),'Dec 18th, 2026 10:15am IST');
});
test('image model includes filtered totals, state order, grouped chains and top 20 only',()=>{
  const rows=Array.from({length:25},(_,i)=>({theater:{id:String(i),name:'Theatre '+i,state:i%2?'TX':'AL',city:'City',chain:i%2?'Cinemark':'AMC'},show:{id:String(i),format:i%2?'Premium Format':'Standard'},record:{status:'verified',capacity:100,booked:i,available:100-i,grossCents:i*100}}));
  const m=imageModel(rows,'2027-01-12','2026-12-18T16:00:00Z');assert.equal(m.theaters.length,20);assert.equal(m.theaters[0].rows[0].theater.id,'24');assert.deepEqual(m.states.map(s=>s.name),['AL','TX']);assert.equal(m.summary.shows,25);assert.equal(m.chains.length,2);
  const filtered=imageModel(rows.filter(r=>r.theater.state==='TX'),'2027-01-12','2026-12-18T16:00:00Z');assert.equal(filtered.states.length,1);assert.equal(filtered.summary.shows,12);
  assert.deepEqual(new Set(m.formats.map(f=>f.name)),new Set(['Standard','Premium Format']));
  assert.equal(m.formats.reduce((n,f)=>n+f.shows,0),m.summary.shows);
  assert.equal(m.formats.reduce((n,f)=>n+f.booked,0),m.summary.booked);
  assert.equal(m.formats.reduce((n,f)=>n+f.grossCents,0),m.summary.grossCents);
});
test('format and warning groups use saved show labels and affected theatre identities',()=>{
  const theatre={id:'1',name:'Cinemark XD venue',city:'Dallas',state:'TX'};
  const rows=[
    {theater:theatre,show:{id:'a',format:'Standard',localDateTime:'2027-01-12T11:00:00-06:00'},record:{status:'verified',capacity:100,booked:1,available:99,grossCents:1800}},
    {theater:theatre,show:{id:'b',format:'Premium Format',localDateTime:'2027-01-12T18:00:00-06:00'},record:{status:'count-agreement',capacity:100,booked:2,available:98,grossCents:3600,warnings:['capacity differs'],unmappedCapacity:8}},
    {theater:theatre,show:{id:'c',format:'Premium Format',localDateTime:'2027-01-12T21:00:00-06:00'},record:{status:'verified',capacity:100,booked:3,available:97,grossCents:null}}
  ];
  assert.deepEqual(formatGroups(rows).map(g=>[g.name,g.shows]),[['Premium Format',2],['Standard',1]]);
  const flagged=warningGroups(rows);assert.equal(flagged.length,1);assert.equal(flagged[0].issues.length,2);assert.deepEqual(flagged[0].issues.map(i=>i.show.id),['b','c']);assert.equal(flagged[0].issues[1].unpriced,true);
});
