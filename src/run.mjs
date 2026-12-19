import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {parseInputs,scopeKey} from './config.mjs';
import {newCheckpoint,scan,resumeFailedDiscovery,setQueryPolicy} from './engine.mjs';
import {mergeHistory} from './seats.mjs';
import {sourceClient,Restricted} from './source.mjs';
import {reports} from './report.mjs';
import {recalculateReport} from './seat-policy.mjs';
import {rebuildHistoryIndex} from '../tools/rebuild-history-index.mjs';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {validateBlockedSeats,applyBlockedSeatsToReport,suggestBlockedSeats,withoutSeats,watchFor,removeFromList,formatBlockedSeatsFile} from './blocked-seats.mjs';

const config=parseInputs(process.env);
const recalculateOnly=process.env.RECALCULATE_ONLY==='true';
if(config.include.length!==1)throw Error('Runner accepts one matrix combination');
if(process.env.CONFIRM_ACCESS!=='true')throw Error('Confirm authorized source access before a live scan');
if(process.env.GITHUB_REPOSITORY&&process.env.GITHUB_REPOSITORY!=='sathvikm9/fandango-movie-reports')throw Error('This workflow must not publish into the existing DADA repository');
const {movieId,date,movieTitle}=config.include[0],scope=scopeKey(config.zips);
const root=path.resolve(process.env.STATE_DIR??'state-data'),out=path.resolve(process.env.OUTPUT_DIR??'output');
const directory=path.join(root,'movies',movieId,date,scope,config.mode);
fs.mkdirSync(directory,{recursive:true});fs.mkdirSync(out,{recursive:true});
const load=file=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
const write=(file,data)=>{fs.writeFileSync(file+'.tmp',JSON.stringify(data));fs.renameSync(file+'.tmp',file);};
const runGit=args=>execFileSync('git',args,{cwd:root,stdio:'pipe',timeout:60000}).toString();
let lastPublish=0;
function blockedSummary(data,summary){
  const removed=summary.blockedSeatsRemoved?`Blocked-seats list: ${summary.blockedSeatsRemoved} listed seat(s) removed from booked/held (raw ${summary.bookedRaw}, adjusted ${summary.booked}).\n\n`:'';
  const s=data.blockedSeatSuggestions??[];
  const u=data.blockedSeats?.unblocked??[];
  const freed=u.length?`### Seats no longer blocked\nSeen available, so no longer removed: ${u.map(x=>`${x.theater||x.theaterId} screen ${x.screen} ${x.seat}`).join('; ')}. List: ${data.blockedSeats.listUpdate}.\n\n`:'';
  if(!s.length)return removed+freed;
  const lines=s.map(x=>JSON.stringify({theaterId:x.theaterId,theater:x.theater,screen:x.screen,seats:x.seats}));
  return `${removed}${freed}### Possible blocked seats (not applied)\nSeats reserved in every show on one screen (${s.length} screen(s)). Check them; copy real ones into data/blocked-seats.json:\n\n\`\`\`json\n${lines.join(',\n')}\n\`\`\`\n\n`;
}
function persist(force=false){
  if(process.env.PUBLISH_DATA!=='true'||!force&&Date.now()-lastPublish<60000)return;
  if(!fs.existsSync(path.join(root,'.git')))throw Error('Publication requires the separate data branch checkout');
  runGit(['add','movies','source-pause.json',...['history-index.json','blocked-seats-unblocked.json'].filter(f=>fs.existsSync(path.join(root,f)))]);
  if(runGit(['status','--porcelain']).trim()){
    runGit(['-c','user.name=github-actions[bot]','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com','commit','-m',`Report ${movieId} ${date}: checkpoint/publication`]);
    runGit(['push','origin','HEAD:data']);
  }
  lastPublish=Date.now();
}
const pauseFile=path.join(root,'source-pause.json');
if(!fs.existsSync(pauseFile))write(pauseFile,{until:null});
const paused=load(pauseFile);if(!recalculateOnly&&paused?.until&&Date.parse(paused.until)>Date.now())throw Error(`Source cooldown active until ${paused.until}; no requests made`);
const checkpointFile=path.join(directory,'checkpoint.json'),latestFile=path.join(directory,'latest.json');
const previous=load(latestFile);
if(recalculateOnly&&(!previous||previous.movieId!==movieId||previous.date!==date||previous.mode!==config.mode||previous.scope!==scope))throw Error('No matching completed report for recalculation');
const historyFile=path.join(directory,'history.json');
const history=load(historyFile)??(previous?mergeHistory(null,previous):null);
const metadata=load(new URL('../data/coverage.json',import.meta.url));
const markets=load(new URL('../data/markets.json',import.meta.url));
// Owner-audited blocked seats (theatre + screen + seat labels). A broken file stops the run before any request.
const fileIndex=validateBlockedSeats(load(new URL('../data/blocked-seats.json',import.meta.url))??{version:1,screens:[]});
// Seats already seen available stay out even if this checkout's copy of the list still has them
// (matrix jobs share the dispatch commit, or the list commit to main failed).
const unblockedFile=path.join(root,'blocked-seats-unblocked.json');
const pendingSaved=load(unblockedFile)?.seats??[];
const pending=pendingSaved.filter(u=>typeof u?.theaterId==='string'&&typeof u.screen==='string'&&typeof u.seat==='string'&&fileIndex.get(`${u.theaterId}|${u.screen}`)?.seats.has(u.seat));
const blockedIndex=withoutSeats(fileIndex,pending);
function removeSeatsOnMain(seats){
  if(process.env.PUBLISH_DATA!=='true'||process.env.GITHUB_ACTIONS!=='true')return 'not attempted (local run)';
  const repo=path.resolve(fileURLToPath(new URL('..',import.meta.url))),tree=fs.mkdtempSync(path.join(os.tmpdir(),'blocked-list-'));
  const git=(args,cwd=repo)=>execFileSync('git',args,{cwd,stdio:'pipe',timeout:60000}).toString();
  try{
    for(let attempt=1;attempt<=2;attempt++){
      git(['fetch','-q','--depth','1','origin','main']);
      try{git(['worktree','remove','--force',tree]);}catch{}
      git(['worktree','add','-q','--detach',tree,'FETCH_HEAD']);
      const file=path.join(tree,'data','blocked-seats.json'),latest=JSON.parse(fs.readFileSync(file,'utf8'));
      validateBlockedSeats(latest);
      const updated=removeFromList(latest,seats);
      if(JSON.stringify(updated)===JSON.stringify(latest))return 'already removed from data/blocked-seats.json';
      validateBlockedSeats(updated);fs.writeFileSync(file,formatBlockedSeatsFile(updated));
      git(['add','data/blocked-seats.json'],tree);
      git(['-c','user.name=github-actions[bot]','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com','commit','-q','-m',`Blocked seats: remove ${seats.map(u=>`${u.theater||u.theaterId} screen ${u.screen} ${u.seat}`).join('; ')} (seen available)`],tree);
      try{git(['push','-q','origin','HEAD:main'],tree);return 'removed from data/blocked-seats.json on main';}catch(error){if(attempt===2)throw error;}
    }
  }catch(error){return `could not update data/blocked-seats.json (${String(error.stderr||error.message).trim().split('\n').pop()}); the seats stay excluded via the data branch; delete them from the file by hand`;}
  finally{try{git(['worktree','remove','--force',tree]);}catch{}fs.rmSync(tree,{recursive:true,force:true});}
}
const alias=zip=>metadata.searchZipAliases?.[zip]??zip;
const zips=config.zips.length?config.zips:[...new Set([...markets.map(m=>m[1]),...(previous?.theaters??[]).map(t=>t.zip).filter(Boolean)].map(alias))];
let checkpoint=!recalculateOnly&&process.env.RESUME!=='false'?load(checkpointFile):null;
if(checkpoint&&(checkpoint.version!==1||checkpoint.movieId!==movieId||checkpoint.date!==date||checkpoint.mode!==config.mode||checkpoint.scope!==scope))throw Error('Checkpoint identity mismatch');
if(!recalculateOnly){
  if(!checkpoint||checkpoint.stage==='complete'||Date.now()-Date.parse(checkpoint.createdAt)>6*3600000)checkpoint=newCheckpoint({movieId,date,zips,mode:config.mode,scope,includeNextDay:config.includeNextDay});
  else resumeFailedDiscovery(setQueryPolicy(checkpoint,config.includeNextDay));
}
let saves=0;
try{
  const result=recalculateOnly?{complete:true,data:recalculateReport(previous)}:await scan(checkpoint,{get:sourceClient(),previous:history,watchSeats:watchFor(blockedIndex),retryDelayMs:30000,save:async c=>{write(checkpointFile,c);if(++saves%25===0)console.log(JSON.stringify({movieId,date,stage:c.stage,discovery:c.cursor,totalQueries:c.queue.length,maps:c.seatCursor,retries:c.retryCursor,retryTotal:c.retryIndices.length,recovered:c.retryRecovered??0,finalRetries:c.finalRetryCursor??0,finalRetryTotal:c.finalRetryIndices?.length??0,finalRecovered:c.finalRetryRecovered??0}));persist();}});
  if(result.complete){
    const data=applyBlockedSeatsToReport(result.data,blockedIndex);
    data.blockedSeatSuggestions=suggestBlockedSeats(data,blockedIndex);
    const unblocked=data.blockedSeats.unblocked;
    const merged=new Map([...pending,...unblocked].map(u=>[`${u.theaterId}|${u.screen}|${u.seat}`,u]));
    if(unblocked.length||pending.length!==pendingSaved.length)write(unblockedFile,{version:1,seats:[...merged.values()]});
    data.blockedSeats.listUpdate=unblocked.length?removeSeatsOnMain(unblocked):null;
    if(movieTitle||previous?.movieTitle)data.movieTitle=movieTitle??previous.movieTitle;
    // Never replace readable completed seat data with an all-failed map batch.
    if(!recalculateOnly&&data.mode==='seats'&&data.records.length&&data.records.every(r=>r.status==='unknown'))throw Error('No readable seat maps; previous completed report retained');
    const report=reports(data);data.summary=report.summary;
    write(historyFile,mergeHistory(history,data));
    write(latestFile,data);
    fs.writeFileSync(path.join(directory,'report.html'),report.html);fs.writeFileSync(path.join(directory,'shows.csv'),report.csv);
    for(const file of ['latest.json','report.html','shows.csv'])fs.copyFileSync(path.join(directory,file),path.join(out,file));
    console.log(JSON.stringify({complete:true,movieId,date,scope,recalculateOnly,mapRetries:data.coverage.mapRetries??0,recoveredMaps:data.coverage.recoveredMaps??0,finalMapRetries:data.coverage.finalMapRetries??0,finalRecoveredMaps:data.coverage.finalRecoveredMaps??0,summary:report.summary}));
    if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,`## Movie ${movieId} / ${date}\n\nScope: ${scope}. Completed ${data.checkedAt}.\n\n${report.summary.theaters} theatres / ${report.summary.shows} shows / ${report.summary.knownMaps} known maps / ${report.summary.unknownMaps??'not requested'} unknown maps. Second attempt: ${data.coverage.mapRetries??0} failed maps retried, ${data.coverage.recoveredMaps??0} recovered. Third attempt (general admission skipped): ${data.coverage.finalMapRetries??0} retried, ${data.coverage.finalRecoveredMaps??0} recovered.\n\n${blockedSummary(data,report.summary)}Download the report artifact and open report.html. Source coverage is not guaranteed exhaustive; booked/held counts and gross are estimates.\n`);
  }else{
    fs.writeFileSync(path.join(out,'PAUSED.txt'),'Time budget reached. Partial results are NOT published as a complete report. Run the same inputs with resume=true; completed requests are checkpointed.');
    console.log('PAUSED: resume the same movie/date/scope/mode to continue.');
    if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Paused safely\nRun the same inputs with Resume enabled. The previous completed report is unchanged.\n');
  }
  persist(true);
  if(result.complete){
    const indexed=rebuildHistoryIndex(root);
    persist(true);
    console.log(`Published history index with ${indexed} completed report revisions.`);
  }
}catch(error){
  if(error instanceof Restricted)write(pauseFile,{until:new Date(Date.now()+3600000).toISOString(),reason:error.message});
  if(checkpoint)write(checkpointFile,checkpoint);
  fs.writeFileSync(path.join(out,'ERROR.txt'),error.message);
  persist(true);throw error;
}
