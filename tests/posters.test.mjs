import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {POSTERS,posterUrl,loadPoster} from '../web/posters.mjs';

test('posters map exact Fandango movie IDs to TMDB image URLs', ()=>{
  assert.equal(posterUrl('248728'),'https://image.tmdb.org/t/p/w500/mqwifEnbEAAD134Noz6Eq0q1Rlx.jpg');
  assert.equal(posterUrl(248907),'https://image.tmdb.org/t/p/w500/m6QQ7RcgG0Hw8jyvBDFfVmIx5Qd.jpg');
  assert.equal(posterUrl('247784'),null,'unlisted movies keep the plain heading');
  for(const [id,p] of Object.entries(POSTERS)){assert.match(id,/^\d{1,9}$/);assert.ok(Number.isSafeInteger(p.tmdbId));assert.ok(posterUrl(id),`${p.title} poster path is valid`);}
});

test('no poster without a browser, and the viewer allows only TMDB images', async ()=>{
  assert.equal(await loadPoster('248728'),null);
  const html=fs.readFileSync(new URL('../viewer.html',import.meta.url),'utf8');
  assert.match(html,/img-src data: blob: https:\/\/image\.tmdb\.org;/);
});
