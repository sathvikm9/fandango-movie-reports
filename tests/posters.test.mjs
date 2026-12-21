import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {posterUrl,loadPoster} from '../web/posters.mjs';
import {posterFileFromPage,posterImageUrl,fetchPoster,PosterBlocked} from '../src/poster.mjs';

const jpeg=new Uint8Array(5000);jpeg.set([0xff,0xd8,0xff,0xe0]);
const page=`<img src="https://images.fandango.com/ImageRenderer/200/0/redesign/static/img/default_poster--dark-mode.png/0/images/masterrepository/Fandango/248728/Kaaka-27x40.jpg" alt="Kaaka poster art">
<img src="https://images.fandango.com/ImageRenderer/200/0/redesign/static/img/default_poster.png/0/images/masterrepository/Fandango/244800/DUNE3_VERT.jpg">`;
const res=(status,{body='',bytes=null,url='https://www.fandango.com/kaaka-2027-248728/movie-overview'}={})=>({status,ok:status>=200&&status<300,url,text:async()=>body,arrayBuffer:async()=>(bytes??new Uint8Array()).buffer});

test('the viewer loads a movie poster by Fandango movie ID from the data branch', async ()=>{
  assert.equal(posterUrl('248728'),'https://raw.githubusercontent.com/sathvikm9/fandango-movie-reports/data/movies/248728/poster.jpg');
  assert.equal(posterUrl('../x'),null);assert.equal(posterUrl(undefined),null);
  assert.equal(await loadPoster('248728'),null,'no browser, no poster');
  const html=fs.readFileSync(new URL('../viewer.html',import.meta.url),'utf8');
  assert.match(html,/img-src data: blob: https:\/\/raw\.githubusercontent\.com;/);
});

test('the scan finds this movie\'s poster on its own Fandango page, never another movie\'s', ()=>{
  assert.equal(posterFileFromPage(page,'248728'),'Kaaka-27x40.jpg');
  assert.equal(posterFileFromPage(page,'248907'),null);
  assert.equal(posterImageUrl('248728','Kaaka-27x40.jpg'),'https://images.fandango.com/ImageRenderer/500/0/redesign/static/img/default_poster.png/0/images/masterrepository/fandango/248728/Kaaka-27x40.jpg');
});

test('poster fetch: two paced requests, JPEG checked, blocks reported', async ()=>{
  const calls=[];const fetchImpl=async url=>{calls.push(String(url));return calls.length===1?res(200,{body:page}):res(200,{bytes:jpeg});};
  const p=await fetchPoster('248728',{fetchImpl,pause:async()=>{}});
  assert.equal(p.file,'Kaaka-27x40.jpg');assert.equal(p.bytes.length,5000);
  assert.deepEqual(calls,['https://www.fandango.com/x-248728/movie-overview',posterImageUrl('248728','Kaaka-27x40.jpg')]);
  await assert.rejects(fetchPoster('248728',{fetchImpl:async()=>res(403),pause:async()=>{}}),PosterBlocked);
  await assert.rejects(fetchPoster('248728',{fetchImpl:async()=>res(200,{body:page,url:'https://www.fandango.com/other-999/movie-overview'}),pause:async()=>{}}),/not found/);
  let n=0;await assert.rejects(fetchPoster('248728',{fetchImpl:async()=>++n===1?res(200,{body:page}):res(200,{bytes:new Uint8Array(5000)}),pause:async()=>{}}),/not a usable JPEG/);
  await assert.rejects(fetchPoster('1/../2',{fetchImpl:async()=>res(200),pause:async()=>{}}),/Invalid movie ID/);
});
