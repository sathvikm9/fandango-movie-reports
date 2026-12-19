export const REPORT_REPOSITORY='sathvikm9/fandango-movie-reports';
const shaPattern=/^[a-f0-9]{40}$/;
const pathPattern=/^movies\/(\d+)\/(\d{4}-\d{2}-\d{2})\/(nationwide|zips-[a-f0-9]+)\/(seats|showtimes)\/latest\.json$/;

export function cleanMovieTitle(text){
  if(typeof text!=='string'||/[\r\n\t|;<>\u0000-\u001f\u007f]/.test(text))throw Error('Movie names must be one line without |, ;, < or >');
  const title=text.trim();
  if(!title||title.length>80)throw Error('Movie names must be 1-80 characters');
  return title;
}

export function historyEntry(path,sha,report){
  const match=pathPattern.exec(path);
  if(!match||!shaPattern.test(sha)||report?.version!==1||report.movieId!==match[1]||report.date!==match[2]||report.scope!==match[3]||report.mode!==match[4]||!Number.isFinite(Date.parse(report.checkedAt)))throw Error('Invalid completed report history entry');
  const valid=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
  // The newest correction decides the label: a rebuilt (recalculated) or rechecked copy of the scan.
  const [kind,eventAt]=[['recalculated',report.recalculatedAt],['rechecked',report.recheckedAt]].filter(([,v])=>valid(v)).sort((a,b)=>Date.parse(b[1])-Date.parse(a[1]))[0]??['scan',report.checkedAt];
  return {sha,movieId:match[1],date:match[2],scope:match[3],mode:match[4],checkedAt:report.checkedAt,eventAt,kind,...(report.movieTitle?{movieTitle:cleanMovieTitle(report.movieTitle)}:{})};
}

export function validateHistoryIndex(index){
  if(index?.version!==1||!Array.isArray(index.entries)||index.entries.length>10000)throw Error('Invalid report history index');
  const seen=new Set();
  return index.entries.map(entry=>{
    const path=`movies/${entry?.movieId}/${entry?.date}/${entry?.scope}/${entry?.mode}/latest.json`;
    historyEntry(path,entry?.sha,{version:1,movieId:entry?.movieId,date:entry?.date,scope:entry?.scope,mode:entry?.mode,checkedAt:entry?.checkedAt,recalculatedAt:entry?.kind==='recalculated'?entry?.eventAt:undefined,recheckedAt:entry?.kind==='rechecked'?entry?.eventAt:undefined,movieTitle:entry?.movieTitle});
    if(!['scan','recalculated','rechecked'].includes(entry.kind)||!Number.isFinite(Date.parse(entry.eventAt))||seen.has(`${entry.sha}:${path}`))throw Error('Invalid report history index entry');
    seen.add(`${entry.sha}:${path}`);
    return entry;
  });
}

export function snapshotUrl(entry){
  validateHistoryIndex({version:1,entries:[entry]});
  return `https://raw.githubusercontent.com/${REPORT_REPOSITORY}/${entry.sha}/movies/${entry.movieId}/${entry.date}/${entry.scope}/${entry.mode}/latest.json`;
}
