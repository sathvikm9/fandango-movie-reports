import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {POSTERS,posterUrl,posterFor,titleKey,loadPoster} from '../web/posters.mjs';

test('posters are matched by movie title, ignoring case, spaces and punctuation', ()=>{
  assert.equal(posterUrl('Kaaka'),'https://image.tmdb.org/t/p/w500/mqwifEnbEAAD134Noz6Eq0q1Rlx.jpg');
  assert.equal(posterUrl('KAAKA'),posterUrl('Kaaka'));
  // The saved reports spell it without spaces.
  assert.equal(posterUrl('January12Vidudala'),'https://image.tmdb.org/t/p/w500/m6QQ7RcgG0Hw8jyvBDFfVmIx5Qd.jpg');
  assert.equal(posterUrl('January 12 Vidudala'),posterUrl('January12Vidudala'));
  for(const title of ['DADA','KING','Kaaka 2','','Kaak'])assert.equal(posterUrl(title),null,`${title||'empty'} has no poster`);
  const keys=POSTERS.map(p=>titleKey(p.title));assert.equal(new Set(keys).size,keys.length,'one poster per title');
  for(const p of POSTERS){assert.ok(Number.isSafeInteger(p.tmdbId));assert.ok(posterUrl(p.title),`${p.title} poster path is valid`);assert.equal(posterFor(p.title),p);}
});

test('no poster without a browser, and the viewer allows only TMDB images', async ()=>{
  assert.equal(await loadPoster('Kaaka'),null);
  const html=fs.readFileSync(new URL('../viewer.html',import.meta.url),'utf8');
  assert.match(html,/img-src data: blob: https:\/\/image\.tmdb\.org;/);
});
