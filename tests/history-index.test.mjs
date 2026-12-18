import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {historyEntry,validateHistoryIndex,snapshotUrl} from '../src/history-index.mjs';
import {rebuildHistoryIndex} from '../tools/rebuild-history-index.mjs';

const name='movies/248728/2027-01-12/nationwide/seats/latest.json';
const sha='a'.repeat(40);
const report=checkedAt=>({version:1,movieId:'248728',date:'2027-01-12',scope:'nationwide',mode:'seats',checkedAt});

test('history index builds immutable entries for each completed report revision',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'report-history-'));
  const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
  try{
    git(['init','-b','data']);
    const file=path.join(root,name);fs.mkdirSync(path.dirname(file),{recursive:true});
    for(const checkedAt of ['2026-12-18T16:00:00Z','2026-12-18T17:00:00Z']){
      fs.writeFileSync(file,JSON.stringify(report(checkedAt)));
      git(['add',name]);git(['-c','user.name=Test','-c','user.email=test@example.com','commit','-m','Completed scan']);
    }
    assert.equal(rebuildHistoryIndex(root),2);
    const entries=validateHistoryIndex(JSON.parse(fs.readFileSync(path.join(root,'history-index.json'),'utf8')));
    assert.equal(entries.length,2);assert.equal(entries[0].checkedAt,'2026-12-18T17:00:00Z');
    assert.equal(entries[1].checkedAt,'2026-12-18T16:00:00Z');
    assert.equal(entries[0].sha,git(['rev-parse','HEAD']));
    assert.equal(snapshotUrl(entries[0]),`https://raw.githubusercontent.com/sathvikm9/fandango-movie-reports/${entries[0].sha}/${name}`);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('history entries reject forged paths, revisions and mismatched reports',()=>{
  const entry=historyEntry(name,sha,report('2026-12-18T16:00:00Z'));
  assert.equal(validateHistoryIndex({version:1,entries:[entry]}).length,1);
  assert.throws(()=>historyEntry(name,'not-a-sha',report(entry.checkedAt)));
  assert.throws(()=>historyEntry(name,sha,{...report(entry.checkedAt),movieId:'123456'}));
  assert.throws(()=>validateHistoryIndex({version:1,entries:[entry,entry]}));
  assert.throws(()=>snapshotUrl({...entry,scope:'../secret'}));
  const titled=historyEntry(name,sha,{...report(entry.checkedAt),movieTitle:'Kaaka'});
  assert.equal(titled.movieTitle,'Kaaka');
  assert.equal(validateHistoryIndex({version:1,entries:[titled]})[0].movieTitle,'Kaaka');
  assert.throws(()=>historyEntry(name,sha,{...report(entry.checkedAt),movieTitle:'Bad | name'}));
});
