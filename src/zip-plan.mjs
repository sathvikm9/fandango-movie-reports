import fs from 'node:fs';
import path from 'node:path';

const ZIP=/^\d{5}$/;
// Each extra ZIP is one more paced listing request (at least 500 ms), so cap the remembered pool.
export const MAX_REMEMBERED_ZIPS=500;
const reportPath=/^movies\/[1-9]\d{0,8}\/\d{4}-\d{2}-\d{2}\/(?:nationwide|zips-[a-f0-9]+)\/(?:seats|showtimes)\/latest\.json$/;

// Theatre ZIPs from every completed report in the data checkout, any movie, date, scope or mode.
// Returns [zip, number of reports that found a theatre there]. Unreadable files are skipped, never fatal.
export function rememberedTheatreZips(root){
  const base=path.join(root,'movies'),counts=new Map();let skipped=0;
  if(!fs.existsSync(base))return {zips:[],skipped};
  const files=[];
  const walk=(dir,depth)=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const full=path.join(dir,entry.name);
    if(entry.isDirectory()&&depth<4)walk(full,depth+1);
    else if(entry.isFile()&&entry.name==='latest.json'&&depth===4)files.push(full);
  }};
  walk(base,0);
  for(const file of files){
    if(!reportPath.test(path.relative(root,file).split(path.sep).join('/'))){skipped++;continue;}
    try{
      const report=JSON.parse(fs.readFileSync(file,'utf8'));
      if(report?.version!==1||!Array.isArray(report.theaters))throw Error('not a completed report');
      for(const zip of new Set(report.theaters.map(t=>t?.zip).filter(z=>typeof z==='string'&&ZIP.test(z))))counts.set(zip,(counts.get(zip)??0)+1);
    }catch{skipped++;}
  }
  return {zips:[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])),skipped};
}

// Base plan is unchanged: market ZIPs plus theatre ZIPs from earlier scans of this movie/date/scope.
// Remembered ZIPs from other reports are added after it, most-seen first, up to the cap.
export function searchPlan({markets,aliases={},excluded=[],previousTheatres=[],remembered=[],limit=MAX_REMEMBERED_ZIPS}){
  const alias=zip=>aliases[zip]??zip;
  const base=[...new Set([...markets.map(m=>m[1]),...previousTheatres].map(alias))];
  const seen=new Set(base),extra=[];let available=0;
  for(const [zip] of remembered){
    const z=ZIP.test(zip)?alias(zip):null;
    if(!z||!ZIP.test(z)||excluded.includes(z)||seen.has(z))continue;
    seen.add(z);available++;
    if(extra.length<limit)extra.push(z);
  }
  return {zips:[...base,...extra],baseZips:base.length,rememberedZips:extra.length,rememberedAvailable:available};
}
