import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {historyEntry} from '../src/history-index.mjs';

export function rebuildHistoryIndex(root){
  const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:30*1024*1024,timeout:60000});
  const paths=git(['ls-tree','-r','--name-only','HEAD']).split('\n').filter(name=>/^movies\/[^/]+\/[^/]+\/[^/]+\/[^/]+\/latest\.json$/.test(name));
  const entries=[];
  for(const name of paths){
    const commits=git(['log','--format=%H','--',name]).trim().split('\n').filter(Boolean);
    for(const sha of commits){
      const report=JSON.parse(git(['show',`${sha}:${name}`]));
      entries.push(historyEntry(name,sha,report));
    }
  }
  entries.sort((a,b)=>Date.parse(b.eventAt)-Date.parse(a.eventAt)||b.sha.localeCompare(a.sha));
  fs.writeFileSync(path.join(root,'history-index.json'),JSON.stringify({version:1,entries}));
  return entries.length;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=path.resolve(process.argv[2]??'state-data');
  console.log(`Indexed ${rebuildHistoryIndex(root)} completed report revisions.`);
}
