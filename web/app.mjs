import {atpCents,MAX_JSON,esc,dollars,exactDollars,validateReport,makeRows,summarize,groupRows,formatGroups,warningGroups,jsonFromZip,comparisonCandidates,salesGrowth} from './core.mjs';
import {showsHeading,imageModel,drawReportImage} from './report-image.mjs';
import {loadPoster} from './posters.mjs';
import {loadConfirmed,saveConfirmed,applyConfirmedSeats,confirmedKey} from './confirmed-seats.mjs';
import {demoReport} from './demo.mjs';
import {COUNTING_VERSION} from '../src/seat-policy.mjs';
const $=id=>document.getElementById(id),loaded=new Map(),historyEntries=new Map();let active=null,activeKey=null,tab='overview',page=0,visibleRows=[],busy=false,exporting=false,importCount=0,switchRequest=0;
// Sales growth: the earlier scan chosen for comparison, and earlier reports fetched only for comparing.
const compareCache=new Map();let compareKey=null,compareLoadingKey=null,compareError='',compareRequest=0;
const hiddenStore='frame-hidden-report-history-v1';
let hiddenReports=new Set();
if(HOSTED_VIEWER)try{const saved=JSON.parse(localStorage.getItem(hiddenStore)??'[]');if(Array.isArray(saved))hiddenReports=new Set(saved.filter(key=>typeof key==='string'&&key.length<180).slice(0,1000));}catch{}
function saveHidden(){try{localStorage.setItem(hiddenStore,JSON.stringify([...hiddenReports]));}catch{}}
const smallScreen=window.matchMedia('(max-width:720px)'),pageSize=()=>smallScreen.matches?10:50;
const num=n=>n===null||n===undefined?'Unknown':n.toLocaleString('en-US');
const pct=n=>n===null||n===undefined?'Unknown':n.toFixed(1)+'%';
const clock=(value,zone)=>{try{return new Intl.DateTimeFormat('en-US',{timeZone:zone,dateStyle:'medium',timeStyle:'short'}).format(new Date(value));}catch{return 'Unknown';}};
function localTime(value){const hour=Number(value.slice(11,13)),minute=value.slice(14,16);return `${hour%12||12}:${minute} ${hour>=12?'PM':'AM'}`;}
function message(text,error=false){$('message').textContent=text;$('message').className=error?'error':'success';}
function setBusy(value){busy=value;for(const id of ['choose','paste-load'])$(id).disabled=value;}
function historyKey(entry){return `remote:${entry.sha}:${entry.movieId}:${entry.date}:${entry.scope}:${entry.mode}`;}
function visibleHistoryCount(){return [...historyEntries.keys()].filter(key=>!hiddenReports.has(key)).length;}
function reportLabel(key){
  const entry=historyEntries.get(key);
  if(entry)return `Movie ${entry.movieId}${entry.movieTitle?` · ${entry.movieTitle}`:''} · ${showsHeading(entry.date)} · ${({recalculated:'Rebuilt',rechecked:'Rechecked'})[entry.kind]??'Scanned'} ${clock(entry.eventAt,'America/Chicago')} CT${entry.scope==='nationwide'?'':' · pilot'}${entry.mode==='showtimes'?' · showtimes only':''}`;
  const report=loaded.get(key);
  return report?`${report.demo?'Demo':'Imported'} · Movie ${report.movieId}${report.movieTitle?` · ${report.movieTitle}`:''} · ${showsHeading(report.date)} · ${clock(report.checkedAt,'America/Chicago')} CT`:'Choose a completed scan';
}
function renderHistory(){
  const keys=[...historyEntries.keys()].filter(key=>!hiddenReports.has(key)).concat([...loaded.keys()].filter(key=>!historyEntries.has(key)));
  $('history-list').innerHTML=(keys.length?keys.map(key=>`<div class="history-row ${key===activeKey?'current':''}"><button type="button" class="history-open" data-open="${esc(key)}">${esc(reportLabel(key))}</button><button type="button" class="history-hide" data-hide="${esc(key)}" aria-label="${historyEntries.has(key)?'Hide':'Remove'} ${esc(reportLabel(key))} from this page" title="${historyEntries.has(key)?'Hide on this device; GitHub scan is unchanged':'Remove imported report'}">×</button></div>`).join(''):'<p class="history-empty">No visible reports. Restore hidden scans or import a ZIP.</p>')+(hiddenReports.size?'<button type="button" class="history-restore" data-restore="true">Restore hidden scans</button>':'');
  $('history-trigger').textContent=activeKey?reportLabel(activeKey):'Choose a completed scan';
  $('history').hidden=!HOSTED_VIEWER&&loaded.size===0;
}
function activate(key){activeKey=key;active=loaded.get(key);compareKey=null;compareError='';renderHistory();page=0;$('search').value='';
  $('state').innerHTML='<option value="">All states</option>'+[...new Set(active.theaters.map(t=>t.state))].sort().map(s=>`<option value="${esc(s)}">${esc(s||'Unspecified')}</option>`).join('');
  $('chain').innerHTML='<option value="">All chains</option>'+[...new Set(active.theaters.map(t=>t.chain))].sort().map(s=>`<option>${esc(s)}</option>`).join('');
  $('dashboard').hidden=false;$('empty').hidden=true;$('download-report').disabled=exporting;document.body.classList.add('has-report');$('demo-banner').hidden=!active.demo;
  $('report-title').textContent=active.movieTitle||`Movie ${active.movieId}`;
  $('report-kicker').innerHTML=[showsHeading(active.date),`Movie ${active.movieId}`,active.scope&&active.scope!=='nationwide'?'Pilot ZIPs':'Nationwide',active.mode==='showtimes'?'Showtimes only':''].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join('');
  $('report-meta').innerHTML=[`Checked ${clock(active.checkedAt,'America/Chicago')} CT`,`${clock(active.checkedAt,'Asia/Kolkata')} IST`,active.recheckedAt?`Unresolved shows rechecked ${clock(active.recheckedAt,'America/Chicago')} CT`:''].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join('');
  render();
}
// Raw reports are kept so blocked seats confirmed on this device can be re-applied at any time.
const rawReports=new Map();
const buildReport=raw=>validateReport(applyConfirmedSeats(raw,loadConfirmed()));
function rebuildReports(){for(const [key,raw] of rawReports)loaded.set(key,buildReport(raw));if(activeKey&&loaded.has(activeKey)){active=loaded.get(activeKey);render();}}
function addReport(text,label,key=`import:${++importCount}`){if(text.length>MAX_JSON)throw Error('JSON exceeds the 20 MB limit.');const raw=JSON.parse(text);const report=buildReport(raw);rawReports.set(key,raw);loaded.set(key,report);$('importer').hidden=true;$('toggle-import').setAttribute('aria-expanded','false');
  renderHistory();activate(key);message(report.demo?'Demo preview loaded. All theatres and figures in this sample are fictional.':`Loaded ${label}: ${report.theaters.length.toLocaleString()} theatres, ${makeRows(report).length.toLocaleString()} shows.${historyEntries.has(key)?' Public report opened from GitHub.':' Imported data stays on this device.'}`);
}
async function downloadReport(entry){
  const response=await fetch(snapshotUrl(entry),{cache:'force-cache'});
  if(!response.ok)throw Error(`Report download failed (HTTP ${response.status})`);
  if(Number(response.headers.get('content-length'))>MAX_JSON)throw Error('Report exceeds the 20 MB limit.');
  const text=await response.text(),report=buildReport(JSON.parse(text));
  if(report.movieId!==entry.movieId||report.date!==entry.date||report.scope!==entry.scope||report.mode!==entry.mode||report.checkedAt!==entry.checkedAt)throw Error('Snapshot does not match its history entry.');
  return {text,report};
}
async function openHistory(key){
  const request=++switchRequest;
  if(loaded.has(key)){activate(key);const r=loaded.get(key);message(`Showing ${reportLabel(key)}: ${r.theaters.length.toLocaleString()} theatres, ${makeRows(r).length.toLocaleString()} shows.`);return;}
  const entry=historyEntries.get(key);if(!entry)return;
  $('history-trigger').textContent='Opening completed report…';$('history-note').textContent='Opening completed report…';
  try{
    const {text}=await downloadReport(entry);if(request!==switchRequest)return;
    addReport(text,'completed GitHub scan',key);
    $('history-note').textContent=`${visibleHistoryCount()} visible completed scans. Select another run to compare.`;
  }catch(error){if(request===switchRequest){message(`Could not open this run: ${error.message}. You can still import its ZIP.`,true);$('history-note').textContent='Select another run or import a ZIP.';renderHistory();}}
}
function hideReport(key){
  if(historyEntries.has(key)){hiddenReports.add(key);saveHidden();loaded.delete(key);}
  else loaded.delete(key);
  if(activeKey===key){
    switchRequest++;activeKey=null;active=null;$('dashboard').hidden=true;$('empty').hidden=false;$('download-report').disabled=true;document.body.classList.remove('has-report');
    const next=[...historyEntries.keys()].find(candidate=>!hiddenReports.has(candidate))??loaded.keys().next().value;
    renderHistory();if(next)openHistory(next);
  }else renderHistory();
  $('history-note').textContent=`${visibleHistoryCount()} visible completed scans. Hidden reports stay on GitHub.`;
  message(historyEntries.has(key)?'Hidden from this device only. The GitHub scan is unchanged. Use Restore hidden to bring it back.':'Imported report removed from this tab.');
}
// Re-check the scan list when the page comes back into view, at most every 2 minutes.
let historyCheckedAt=0;
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&HOSTED_VIEWER&&Date.now()-historyCheckedAt>120000)refreshHistory(false);});
async function refreshHistory(autoOpen=false){
  historyCheckedAt=Date.now();
  if(!HOSTED_VIEWER)return;
  $('refresh-history').disabled=true;$('history-note').textContent='Checking completed GitHub scans…';
  try{
    // The data branch's latest commit gives a fresh, uncached copy of the list (the branch URL is
    // cached for up to 5 minutes, so a scan that just finished could be missing). Falls back to it.
    let ref='data';
    try{const head=await fetch(`https://api.github.com/repos/${REPORT_REPOSITORY}/commits/data`,{cache:'no-store',headers:{Accept:'application/vnd.github.sha'}});const sha=head.ok?(await head.text()).trim():'';if(/^[0-9a-f]{40}$/.test(sha))ref=sha;}catch{}
    const url=`https://raw.githubusercontent.com/${REPORT_REPOSITORY}/${ref}/history-index.json${ref==='data'?`?at=${Date.now()}`:''}`;
    const response=await fetch(url,{cache:'no-store'});
    if(!response.ok)throw Error(`History request failed (HTTP ${response.status})`);
    const entries=validateHistoryIndex(await response.json());
    historyEntries.clear();for(const entry of entries)historyEntries.set(historyKey(entry),entry);
    renderHistory();$('history-note').textContent=entries.length?`${visibleHistoryCount()} visible completed scans. Choose a movie, show date and scan time.`:'No completed scans indexed yet. You can still import a ZIP.';
    const first=entries.find(entry=>!hiddenReports.has(historyKey(entry)));
    if(autoOpen&&first)await openHistory(historyKey(first));
  }catch(error){$('history-note').textContent='History is temporarily unavailable. Import a ZIP or try Refresh.';message(`Could not load scan history: ${error.message}`,true);}
  finally{$('refresh-history').disabled=false;}
}
async function importFiles(files){if(busy)return;setBusy(true);let imported=0;
  try{for(const file of files){if(file.size>50*1024*1024)throw Error('File exceeds the 50 MB limit.');message(`Reading ${file.name}…`);let text;
    if(/\.zip$/i.test(file.name))text=await jsonFromZip(await file.arrayBuffer());else if(/\.json$/i.test(file.name)){if(file.size>MAX_JSON)throw Error('JSON exceeds 20 MB.');text=await file.text();}else throw Error('Choose a ZIP artifact or latest.json, not the exported HTML/CSV.');
    addReport(text,file.name);imported++;
  }}catch(error){message(error instanceof SyntaxError?'Invalid JSON. Paste the full contents of latest.json.':error.message,true);}finally{setBusy(false);$('file').value='';}
}
function getRows(){const q=$('search').value.trim().toLowerCase(),state=$('state').value,chain=$('chain').value;
  return makeRows(active).filter(({theater:t})=>(!q||`${t.name} ${t.city} ${t.state}`.toLowerCase().includes(q))&&(!state||t.state===state)&&(!chain||t.chain===chain));
}
function order(groups){const sort=$('sort').value;return groups.sort((a,b)=>sort==='state'?(a.rows[0]?.theater.state??a.name).localeCompare(b.rows[0]?.theater.state??b.name)||a.name.localeCompare(b.name):sort==='name'?a.name.localeCompare(b.name):(b[sort==='gross'?'grossCents':sort]??-1)-(a[sort==='gross'?'grossCents':sort]??-1)||a.name.localeCompare(b.name));}
function meter(value){return `<div class="occupancy-track" aria-hidden="true"><i style="width:${Math.min(100,Math.max(0,value??0))}%"></i></div>`;}
// Plain-language labels for counting statuses and unresolved reasons.
const STATUS={verified:['Verified','ok'],'provider-reconciled':['Reconciled','est'],'count-agreement':['Count agreement','est'],'map-only':['Map only','est'],'drawn-seats':['Drawn seats','est'],'availability-differs':['Availability differs','est'],'soldout-estimate':['Sold out, estimated','est'],unknown:['Unresolved','bad']};
const REASON={'general-admission':'General admission, no seat map','counting-discrepancy':'Fandango and seat map disagree','theatre-system-error':'Theatre system not answering','sold-out':'Sold out, capacity unknown','no-seat-map-hash':'No seat map link','missing-geometry':'Seat map missing','HTTP 500':'Fandango error','not-requested':'Seat data not requested'};
const reasonText=r=>REASON[r]??r;
function badge(record){const [label,tone]=record?.ownerVerified?['Sold out, owner verified','ok']:record?.screenConfirmedTime?['Screen confirmed','ok']:record?STATUS[record.status]??[record.status,'est']:['Not requested','bad'];return `<span class="badge ${tone}">${esc(label)}</span>`;}
// Phone card layout hints (used only when a table turns into cards): money goes top right,
// descriptive cells take a full or half line without a label, figures sit in a row of four.
const LEAD=new Set(['Est. gross','Gross change']),WIDE=new Set(['Theatre','Status','What to check','Why','Why it is unresolved','Seats']),HALF=new Set(['Format','Chain']);
const cellRole=(label,cls)=>LEAD.has(label)?'lead':WIDE.has(label)||label==='Shows'&&!cls.includes('numeric')?'wide nolabel':HALF.has(label)?'half nolabel':'';
const SHORT={'Booked / seats':'Booked','Shows compared':'Compared','Occupancy':'Occ.'};
const cell=(label,content,cls='')=>{const c=[cls,cellRole(label,cls)].filter(Boolean).join(' ');return `<td data-label="${esc(label)}" data-short="${esc(SHORT[label]??label)}"${c?` class="${c}"`:''}>${content}</td>`;};
const formatChip=f=>`<span class="chip${/^(standard|3d)$/i.test(f)?'':' plf'}">${esc(f)}</span>`;
function metrics(rows){const s=summarize(rows),partial=s.unpriced||s.unknown,seats=active.mode!=='showtimes';
  const priced=rows.filter(x=>x.record&&x.record.status!=='unknown'&&x.record.grossCents!==null),avg=atpCents(rows);
  $('headline-gross').innerHTML=seats?`<span class="label">Estimated gross</span><b>${esc(dollars(s.grossCents))}</b><span class="sub">${partial?'Counted, priced shows only':'Listed base prices'}, USD</span><div class="ticket-foot"><span>Average ticket <b>${avg===null?'—':esc(exactDollars(Math.round(avg)))}</b></span><span><b>${num(priced.length)}</b> priced shows</span></div>`:'<span class="label">Seat counts</span><b>—</b><span class="sub">This scan collected showtimes only</span>';
  const chains=new Set(rows.map(r=>r.theater.chain)).size,countedShare=s.shows?100*s.known/s.shows:0;
  const spark=(a,b=0)=>`<div class="spark" aria-hidden="true"><i style="width:${Math.max(0,Math.min(100,a))}%"></i>${b?`<i class="alt" style="width:${Math.max(0,Math.min(100,b))}%"></i>`:''}</div>`;
  const items=[['Booked / held',num(s.booked),s.blockedRemoved?`${num(s.blockedRemoved)} blocked seats removed, raw ${num(s.bookedRaw)}`:`${num(s.available)} seats still available`,false,''],['Occupancy',pct(s.occupancy),`of ${num(s.capacity||null)} seats`,false,spark(s.occupancy??0)],['Theatres',num(s.theaters),`${num(s.shows)} shows · ${chains} chain${chains===1?'':'s'}`,false,''],['Counted shows',seats?`${num(s.known)} / ${num(s.shows)}`:'—',seats?(s.unknown?{html:`<button class="metric-link" data-unresolved="1" aria-haspopup="dialog">${num(s.unknown)} unresolved, left out of totals</button>`}:'Every show counted'):'Seat data not requested',seats&&s.unknown>0,seats?spark(countedShare,100-countedShare):'']];
  $('metrics').innerHTML=items.map(([name,value,note,warn,extra])=>`<div class="metric${warn?' warn':''}"><span class="metric-label">${name}</span><b>${esc(value)}</b><span class="metric-note">${note?.html??esc(note)}</span>${extra}</div>`).join('');
  $('theatre-count').textContent=s.theaters;$('show-count').textContent=s.shows;
  $('fineprint').textContent=`${s.flagged?`${s.flagged} show(s) use a labelled estimate rule. `:''}${s.unknown&&seats?`${s.unknown} unresolved show(s) are left out of totals. `:''}Booked/held are reserved or held seats on public seat maps, not confirmed sales. Gross uses listed adult/base prices and excludes fees, taxes and discounts. The ZIP search plan does not prove every US theatre was found.`;
}
function topStates(rows,limit=8){const states=groupRows(rows,r=>r.theater.state).sort((a,b)=>(b.grossCents??-1)-(a.grossCents??-1));
  return `<div class="state-list">${states.slice(0,limit).map((g,i)=>`<div class="state-line"><span class="rank">${i+1}</span><b>${esc(g.name||'Unspecified')}</b><span class="money">${dollars(g.grossCents)}</span><span class="tiny-label">${g.theaters} theatres · ${g.shows} shows · ${num(g.booked)} tickets · ${pct(g.occupancy)}</span></div>`).join('')}</div>${states.length>limit?`<div class="pagination"><span>${states.length} states in this report.</span><div class="toolbar"><button class="button" data-goto="states">See all states</button></div></div>`:''}`;
}
const FORMAT_COLORS={Standard:'#c3c8d2','3D':'#8e97a8',XD:'#b3122e',IMAX:'#1f3b8f','Dolby Cinema':'#0c101b',RPX:'#d97706','D-Box':'#6d28d9','4DX':'#0e7c66',ScreenX:'#be185d','Other PLF':'#64748b'};
function formatShare(rows){const groups=formatGroups(rows),total=groups.reduce((n,g)=>n+(g.grossCents??0),0)||1;
  return `<div class="share" aria-hidden="true">${groups.map(g=>`<i style="width:${(g.grossCents??0)/total*100}%;background:${FORMAT_COLORS[g.name]??'#64748b'}" title="${esc(g.name)}"></i>`).join('')}</div><div class="share-legend">${groups.map(g=>`<span style="--c:${FORMAT_COLORS[g.name]??'#64748b'}">${esc(g.name)} ${((g.grossCents??0)/total*100).toFixed(1)}%</span>`).join('')}</div>`;
}
const atpText=c=>c===null?'<span class="location">—</span>':`<span class="atp">${esc(exactDollars(c))}</span>`;
function theatreTable(groups,ranked=false){return `<div class="scroll"><table class="rtable"><thead><tr>${ranked?'<th>#</th>':''}<th>Theatre</th><th class="numeric">Shows</th><th class="numeric">Booked / seats</th><th class="numeric">Occupancy</th><th class="numeric">ATP</th><th class="numeric">Est. gross</th></tr></thead><tbody>${groups.map((g,i)=>{const t=g.rows[0].theater;return `<tr>${ranked?`<td class="rank">${i+1}</td>`:''}<td class="primary"><button class="link theatre-name" data-theatre="${esc(t.id)}">${esc(t.name)}</button><span class="location">${esc(t.city)}, ${esc(t.state)} · ${esc(t.chain)}</span></td>${cell('Shows',`${g.shows}${g.unknown?`<span class="location">${g.unknown} unresolved</span>`:''}`,'numeric')}${cell('Booked / seats',`${num(g.booked)} / ${num(g.capacity||null)}`,'numeric')}${cell('Occupancy',`${pct(g.occupancy)}${meter(g.occupancy)}`,'numeric')}${cell('ATP',atpText(atpCents(g.rows)),'numeric')}${cell('Est. gross',`<span class="money" title="${esc(exactDollars(g.grossCents))}">${dollars(g.grossCents)}</span>${g.unpriced?'<span class="location">Partly priced</span>':''}`,'numeric')}</tr>`;}).join('')}</tbody></table></div>`;}
function formatTable(rows){const groups=formatGroups(rows);return `<div class="scroll"><table class="rtable"><thead><tr><th>Format</th><th class="numeric">Shows</th><th class="numeric">Tickets</th><th class="numeric">Occupancy</th><th class="numeric">Est. gross</th></tr></thead><tbody>${groups.map(g=>`<tr><td class="primary"><button class="format-open" data-format="${esc(g.name)}" aria-haspopup="dialog" title="See every ${esc(g.name)} show">${formatChip(g.name)}</button></td>${cell('Shows',num(g.shows),'numeric')}${cell('Tickets',`${num(g.booked)}${g.unknown?`<span class="location">${g.unknown} unresolved</span>`:''}`,'numeric')}${cell('Occupancy',pct(g.occupancy),'numeric')}${cell('Est. gross',`<span class="money">${dollars(g.grossCents)}</span>${g.unpriced?'<span class="location">Partly priced</span>':''}`,'numeric')}</tr>`).join('')}</tbody></table></div>`;}
function suggestionList(){const list=active.blockedSuggestions??[],confirmed=loadConfirmed();if(!list.length&&!confirmed.length)return '';
  const rows=list.map(x=>`<tr><td class="primary"><b>${esc(x.theater)}</b><span class="location">${esc(x.theaterId)}</span></td>${cell('Screen',esc(x.screen))}${cell('Shows',x.shows,'numeric')}${cell('Seats',esc(x.seats.join(', ')))}<td data-label="Action" class="action-cell">${x.confirmed?`<span class="badge ok">Confirmed</span><button class="quiet" data-unconfirm="${esc(confirmedKey(x))}">Undo</button>`:`<button class="button confirm-seats" data-confirm='${esc(JSON.stringify({theaterId:x.theaterId,theater:x.theater,screen:x.screen,seats:x.seats}))}'>Confirm</button>`}</td></tr>`).join('');
  const others=confirmed.filter(c=>!list.some(x=>x.confirmed&&confirmedKey(x)===confirmedKey(c)));
  return `<section class="panel"><div class="panel-head"><h2>Possible blocked seats</h2><span class="note">Seats reserved in every show on one screen</span></div>
  ${list.length?`<div class="scroll"><table class="rtable"><thead><tr><th>Theatre</th><th>Screen</th><th class="numeric">Shows</th><th>Seats</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:''}
  ${others.length?`<h3>Also confirmed on this device</h3><div class="scroll"><table class="rtable"><tbody>${others.map(c=>`<tr><td class="primary"><b>${esc(c.theater||c.theaterId)}</b><span class="location">${esc(c.theaterId)}</span></td>${cell('Screen',esc(c.screen))}${cell('Seats',esc(c.seats.join(', ')))}<td data-label="Action" class="action-cell"><button class="quiet" data-unconfirm="${esc(confirmedKey(c))}">Undo</button></td></tr>`).join('')}</tbody></table></div>`:''}
  <p class="growth-note">Confirm removes those seats from tickets and gross right away, on the website and in the downloaded report, for every movie on that screen. It is saved in this browser only. To make it permanent for every device and future GitHub reports, send the confirmed list to add to data/blocked-seats.json.${confirmed.length?' <button class="link" data-copy-confirmed>Copy confirmed list</button>':''}</p></section>`;}
function warningList(rows){const groups=warningGroups(rows);return `<section class="panel"><div class="panel-head"><h2>Shows to check</h2><span class="note">${groups.length} theatres, ${groups.reduce((n,g)=>n+g.issues.length,0)} shows</span></div>${groups.length?`<div class="scroll"><table class="rtable"><thead><tr><th>Theatre</th><th>Show</th><th>What to check</th></tr></thead><tbody>${groups.map(g=>`<tr><td class="primary"><button class="link theatre-name" data-theatre="${esc(g.theater.id)}">${esc(g.theater.name)}</button><span class="location">${esc(g.theater.city)}, ${esc(g.theater.state)}</span></td>${cell('Shows',g.issues.map(i=>`<span class="location">${esc(localTime(i.show.localDateTime))}, ${esc(i.show.localDateTime.slice(5,10))}</span>`).join(''))}${cell('What to check',g.issues.map(i=>`<span class="location"><b>${esc(localTime(i.show.localDateTime))}</b> ${esc((STATUS[i.status]??[i.status])[0])}${i.reason?`: ${esc(reasonText(i.reason))}`:''}${i.unpriced?', price unknown':''}${i.unmappedCapacity?`, ${i.unmappedCapacity} seats not drawn`:''}</span>`).join(''))}</tr>`).join('')}</tbody></table></div>`:'<p class="note">Nothing to check in the current filters.</p>'}</section>`;}
function showTable(rows,{theatre=true}={}){return `<table class="rtable"><thead><tr><th>Show</th>${theatre?'<th>Theatre</th>':''}<th>Format</th><th class="numeric">Booked / seats</th><th class="numeric">ATP</th><th class="numeric">Est. gross</th><th>Status</th></tr></thead><tbody>${rows.map(({theater:t,show:s,record:r})=>`<tr><td class="primary">${s.bookingUrl?`<a class="showtime" href="${esc(s.bookingUrl)}" target="_blank" rel="noopener noreferrer" title="Open this show on Fandango">${localTime(s.localDateTime)}</a>`:`<span class="showtime">${localTime(s.localDateTime)}</span>`}<span class="location">${esc(new Date(s.localDateTime.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}))}</span></td>${theatre?cell('Theatre',`<b>${esc(t.name)}</b><span class="location">${esc(t.city)}, ${esc(t.state)}</span>`):''}${cell('Format',`${formatChip(s.format)}${r?.screen?`<span class="screen">Screen ${esc(r.screen)}</span>`:''}`)}${cell('Booked / seats',`${num(r?.booked)} / ${num(r?.capacity)}${r?.capacity?meter(100*r.booked/r.capacity):''}${r?.blockedRemoved?`<span class="location" title="${esc(r.blockedSeats.join(', '))}">${r.blockedRemoved} blocked removed, raw ${num(r.bookedRaw)}</span>`:''}`,'numeric')}${cell('ATP',atpText(atpCents([{record:r}])),'numeric')}${cell('Est. gross',`<span class="money" title="${esc(exactDollars(r?.grossCents))}">${dollars(r?.grossCents)}</span>`,'numeric')}${cell('Status',`${badge(r)}${r?.screenConfirmedTime?`<span class="location">Same seats as the verified ${esc(localTime(r.screenConfirmedTime))} show</span>`:''}${r?.reason?`<span class="location">${esc(reasonText(r.reason))}</span>`:''}${r?.warnings?.length?`<details class="map-note"><summary>Source note</summary><p>${esc(r.warnings.join('; '))}</p></details>`:''}`)}</tr>`).join('')}</tbody></table>`;}
function pagination(total){const size=pageSize(),max=Math.max(1,Math.ceil(total/size));if(total<=size)return '';return `<div class="pagination"><span>${page*size+1}–${Math.min(total,(page+1)*size)} of ${num(total)}</span><div class="toolbar"><button class="button" data-page="prev" ${page===0?'disabled':''}>Previous</button><button class="button" data-page="next" ${page+1>=max?'disabled':''}>Next</button></div></div>`;}
const signed=n=>n===null||n===undefined?'Unknown':(n>0?'+':n<0?'−':'±')+Math.abs(n).toLocaleString('en-US');
const signedDollars=c=>c===null||c===undefined?'Unknown':(c>0?'+':c<0?'−':'±')+dollars(Math.abs(c));
const changeClass=n=>n>0?'change-up':n<0?'change-down':'';
function duration(ms){const minutes=Math.round(ms/60000),days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60),mins=minutes%60;return days?`${days} d ${hours} h`:hours?`${hours} h ${mins} min`:`${mins} min`;}
function compareOptions(){
  const options=[...historyEntries].filter(([key])=>!hiddenReports.has(key)).map(([key,entry])=>({key,...entry}));
  for(const [key,report] of loaded)if(!historyEntries.has(key)&&!report.demo)options.push({key,movieId:report.movieId,date:report.date,scope:report.scope,mode:report.mode,checkedAt:report.checkedAt,eventAt:report.checkedAt,imported:true});
  return comparisonCandidates(active,activeKey,options);
}
async function loadComparison(option){
  const request=++compareRequest;compareLoadingKey=option.key;compareError='';
  try{
    const report=loaded.get(option.key)??(await downloadReport(historyEntries.get(option.key))).report;
    if(request!==compareRequest)return;
    compareCache.set(option.key,report);
  }catch(error){if(request===compareRequest)compareError=`Could not open the earlier scan: ${error.message}`;}
  if(request===compareRequest){compareLoadingKey=null;if(tab==='growth')render();}
}
let lastGrowth=null;
// Show lists behind the clickable growth figures.
const showCell=s=>`${s.bookingUrl?`<a class="showtime" href="${esc(s.bookingUrl)}" target="_blank" rel="noopener noreferrer" title="Open this show on Fandango">${localTime(s.localDateTime)}</a>`:`<span class="showtime">${localTime(s.localDateTime)}</span>`}<span class="location">${esc(new Date(s.localDateTime.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}))}</span>`;
const theatreCell=t=>cell('Theatre',`<b>${esc(t.name)}</b><span class="location">${esc(t.city)}, ${esc(t.state)} · ${esc(t.chain)}</span>`);
const formatCell=(s,r)=>cell('Format',`${formatChip(s.format)}${r?.screen?`<span class="screen">Screen ${esc(r.screen)}</span>`:''}`);
const countText=r=>!r?'Not requested':r.status==='unknown'?'Unknown':num(r.booked);
function growthTable(items,{sortBy}){
  if(!items.length)return '<p class="note sheet-empty">None.</p>';
  return `<div class="scroll"><table class="rtable"><thead><tr><th>Show</th><th>Theatre</th><th>Format</th><th class="numeric">Earlier</th><th class="numeric">Now</th><th class="numeric">Change</th><th class="numeric">Gross change</th></tr></thead><tbody>${items.map(x=>`<tr><td class="primary">${showCell(x.show)}</td>${theatreCell(x.theater)}${formatCell(x.show,x.record)}${cell('Earlier',num(x.bookedBefore),'numeric')}${cell('Now',num(x.bookedNow),'numeric')}${cell('Change',`<b>${signed(x.bookedChange)}</b>`,`numeric ${changeClass(x.bookedChange)}${sortBy==='tickets'?' sorted':''}`)}${cell('Gross change',`<b>${signedDollars(x.grossChange)}</b>`,`numeric ${changeClass(x.grossChange)}${sortBy==='gross'?' sorted':''}`)}</tr>`).join('')}</tbody></table></div>`;
}
function listTable(items,{label,record}){
  if(!items.length)return '<p class="note sheet-empty">None.</p>';
  return `<div class="scroll"><table class="rtable"><thead><tr><th>Show</th><th>Theatre</th><th>Format</th><th class="numeric">${label}</th><th class="numeric">Est. gross</th></tr></thead><tbody>${items.map(x=>{const r=record(x);return `<tr><td class="primary">${showCell(x.show)}</td>${theatreCell(x.theater)}${formatCell(x.show,r)}${cell(label,`${num(r?.booked)} / ${num(r?.capacity)}`,'numeric')}${cell('Est. gross',`<span class="money">${dollars(r?.grossCents)}</span>`,'numeric')}</tr>`;}).join('')}</tbody></table></div>`;
}
function unknownTable(items){
  if(!items.length)return '<p class="note sheet-empty">None.</p>';
  return `<div class="scroll"><table class="rtable"><thead><tr><th>Show</th><th>Theatre</th><th>Format</th><th class="numeric">Earlier</th><th class="numeric">Now</th><th>Why</th></tr></thead><tbody>${items.map(x=>{const why=[x.before?.status==='unknown'?`Earlier: ${reasonText(x.before.reason??'unknown')}`:'',x.record?.status==='unknown'?`Now: ${reasonText(x.record.reason??'unknown')}`:'',!x.before?'Earlier: not requested':'',!x.record?'Now: not requested':''].filter(Boolean);return `<tr><td class="primary">${showCell(x.show)}</td>${theatreCell(x.theater)}${formatCell(x.show,x.record)}${cell('Earlier',countText(x.before),'numeric')}${cell('Now',countText(x.record),'numeric')}${cell('Why',why.map(w=>`<span class="location">${esc(w)}</span>`).join(''))}</tr>`;}).join('')}</tbody></table></div>`;
}
const sheetSection=(title,count,body)=>`<section class="sheet-section"><h3>${title}<span class="count">${num(count)}</span></h3>${body}</section>`;
function openGrowthList(kind){const g=lastGrowth;if(!g)return;const since=`Since ${clock(g.previousCheckedAt,'America/Chicago')} CT`;
  const byTickets=(a,b)=>b.bookedChange-a.bookedChange||(b.grossChange??0)-(a.grossChange??0);
  if(kind==='tickets'){const up=g.shows.filter(x=>x.bookedChange>0).sort(byTickets),down=g.shows.filter(x=>x.bookedChange<0).sort((a,b)=>a.bookedChange-b.bookedChange),same=g.shows.length-up.length-down.length;
    $('detail-title').textContent=`Ticket changes ${signed(g.total.bookedChange)}`;$('detail-meta').textContent=`${since} · ${num(up.length)} shows gained · ${num(down.length)} dropped · ${num(same)} unchanged`;
    $('detail-content').innerHTML=sheetSection('Gained tickets',up.length,growthTable(up,{sortBy:'tickets'}))+sheetSection('Dropped tickets',down.length,`${down.length?'<p class="note sheet-hint">A drop is usually a temporary hold that expired or a refund.</p>':''}${growthTable(down,{sortBy:'tickets'})}`);
  }else if(kind==='gross'){const priced=g.shows.filter(x=>x.grossChange!==null&&x.grossChange!==0),up=priced.filter(x=>x.grossChange>0).sort((a,b)=>b.grossChange-a.grossChange),down=priced.filter(x=>x.grossChange<0).sort((a,b)=>a.grossChange-b.grossChange),unpriced=g.shows.filter(x=>x.grossChange===null);
    $('detail-title').textContent=`Gross changes ${signedDollars(g.total.grossChange)}`;$('detail-meta').textContent=`${since} · ${num(up.length)} shows up · ${num(down.length)} down${unpriced.length?` · ${num(unpriced.length)} without prices left out`:''}`;
    $('detail-content').innerHTML=sheetSection('Gross up',up.length,growthTable(up,{sortBy:'gross'}))+sheetSection('Gross down',down.length,growthTable(down,{sortBy:'gross'}))+(unpriced.length?sheetSection('Without prices',unpriced.length,growthTable(unpriced,{sortBy:'tickets'})):'');
  }else{const order=(a,b)=>a.theater.name.localeCompare(b.theater.name)||a.show.localDateTime.localeCompare(b.show.localDateTime);
    $('detail-title').textContent=`Shows not compared ${num(g.added.length+g.removed.length+g.unknownShows.length)}`;$('detail-meta').textContent=`${since} · left out of the change`;
    $('detail-content').innerHTML=sheetSection('New shows',g.added.length,listTable([...g.added].sort(order),{label:'Tickets now',record:x=>x.record}))+sheetSection('No longer listed',g.removed.length,`${g.removed.length?'<p class="note sheet-hint">Values from the earlier scan. The show may have been cancelled or moved.</p>':''}${listTable([...g.removed].sort(order),{label:'Tickets earlier',record:x=>x.record})}`)+sheetSection('Unknown in a scan',g.unknownShows.length,unknownTable([...g.unknownShows].sort(order)));
  }
  $('detail').showModal();$('detail-content').scrollTop=0;
}
function growthView(){
  const panel=body=>`<section class="panel growth"><div class="panel-head"><h2>Sales growth</h2><span class="note">Change since an earlier scan of the same movie, date and scope</span></div>${body}</section>`;
  if(active.mode!=='seats')return panel('<p>Sales growth needs seat counts. This report is showtimes only.</p>');
  if(active.demo)return panel('<p>The fictional demo has no earlier scans. Open a real report to see sales growth.</p>');
  const options=compareOptions();
  if(!options.length)return panel(`<p>No earlier scan of Movie ${esc(active.movieId)} / ${esc(showsHeading(active.date))} / ${esc(active.scope)} yet. ${HOSTED_VIEWER?'Run the same movie, date and ZIP scope again later and the change will show here.':'Import an earlier ZIP of the same movie, date and scope to compare.'}</p>`);
  if(!options.some(o=>o.key===compareKey))compareKey=options[0].key;
  const option=options.find(o=>o.key===compareKey),previous=compareCache.get(compareKey)??loaded.get(compareKey);
  const picker=`<label class="field compare-field">Compare with earlier scan<select id="compare-with">${options.map(o=>`<option value="${esc(o.key)}" ${o.key===compareKey?'selected':''}>${esc(clock(o.checkedAt,'America/Chicago'))} CT${o.kind==='recalculated'?' · rebuilt':o.kind==='rechecked'?' · rechecked':''}${o.imported?' · imported':''}</option>`).join('')}</select></label>`;
  if(!previous){
    if(compareError)return panel(`${picker}<p class="error-text">${esc(compareError)} You can also import its ZIP.</p>`);
    if(compareLoadingKey!==compareKey)queueMicrotask(()=>loadComparison(option));
    return panel(`${picker}<p>Opening the earlier scan…</p>`);
  }
  const g=lastGrowth=salesGrowth(visibleRows,previous),t=g.total,size=pageSize();
  page=Math.min(page,Math.max(0,Math.ceil(g.theatres.length/size)-1));
  const cards=[['Booked / held change',signed(t.bookedChange),`${num(t.bookedBefore)} → ${num(t.bookedNow)} on ${num(t.shows)} shows compared`,'tickets'],['Est. gross change',signedDollars(t.grossChange),t.unpriced?`${t.unpriced} compared show(s) without prices left out`:'Listed base prices · USD','gross'],['Time between scans',duration(Date.parse(active.checkedAt)-Date.parse(g.previousCheckedAt)),`Earlier scan ${clock(g.previousCheckedAt,'America/Chicago')} CT`,''],['Shows not compared',num(g.newShows+g.removedShows+g.notComparable),`${g.newShows} new · ${g.removedShows} no longer listed · ${g.notComparable} unknown in a scan`,'changes']];
  const row=x=>`${cell('Shows compared',num(x.shows),'numeric')}${cell('Earlier',num(x.bookedBefore),'numeric')}${cell('Now',num(x.bookedNow),'numeric')}${cell('Change',`<b>${signed(x.bookedChange)}</b>`,`numeric ${changeClass(x.bookedChange)}`)}${cell('Gross change',`${signedDollars(x.grossChange)}${x.unpriced?'<span class="location">Partly priced</span>':''}`,`numeric ${changeClass(x.grossChange)}`)}`;
  const head=first=>`<thead><tr>${first}<th class="numeric">Shows compared</th><th class="numeric">Earlier</th><th class="numeric">Now</th><th class="numeric">Change</th><th class="numeric">Gross change</th></tr></thead>`;
  return panel(`${picker}<div class="metrics growth-metrics">${cards.map(([name,value,note,list])=>list?`<button class="metric metric-button" data-growth="${list}" aria-haspopup="dialog"><span class="metric-label">${name}</span><b>${esc(value)}</b><span class="metric-note">${esc(note)}</span><span class="metric-more">See shows</span></button>`:`<div class="metric"><span class="metric-label">${name}</span><b>${esc(value)}</b><span class="metric-note">${esc(note)}</span></div>`).join('')}</div>
    <p class="growth-note">Only shows with seat counts in both scans are compared. New shows, shows no longer listed and unknown maps are left out of the change, so a missing map never looks like a sale or a drop. Booked/held includes temporary holds, so a small drop can happen when holds expire. Current filters apply.</p>
    <h3>By format</h3><div class="scroll"><table class="rtable">${head('<th>Format</th>')}<tbody>${g.formats.map(f=>`<tr><td class="primary">${formatChip(f.name)}</td>${row(f)}</tr>`).join('')}<tr class="total-row"><td class="primary"><b>All formats</b></td>${row(t)}</tr></tbody></table></div>
    <h3>By theatre</h3><div class="scroll"><table class="rtable">${head('<th>#</th><th>Theatre</th>')}<tbody>${g.theatres.slice(page*size,page*size+size).map((x,i)=>`<tr><td class="rank">${page*size+i+1}</td><td class="primary"><button class="link theatre-name" data-theatre="${esc(x.theater.id)}">${esc(x.theater.name)}</button><span class="location">${esc(x.theater.city)}, ${esc(x.theater.state)} · ${esc(x.theater.chain)}</span></td>${row(x)}</tr>`).join('')}</tbody></table></div>${pagination(g.theatres.length)}`);
}
function render(){if(!active)return;visibleRows=getRows();metrics(visibleRows);const groups=order(groupRows(visibleRows,r=>r.theater.id).map(g=>({...g,name:g.rows[0].theater.name})));const content=$('content');
  $('match-label').textContent=`${visibleRows.length.toLocaleString()} of ${makeRows(active).length.toLocaleString()} shows`;
  $('clear-filters').hidden=!($('search').value||$('state').value||$('chain').value||$('sort').value!=='gross');
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)));
  if(!visibleRows.length){content.innerHTML='<div class="panel blank">No shows match these filters. Clear the filters to see every show.</div>';return;}
  if(tab==='overview'){
    const chains=groupRows(visibleRows,r=>r.theater.chain).sort((a,b)=>(b.grossCents??-1)-(a.grossCents??-1));
    content.innerHTML=`<div class="grid">
      <div class="stack span-8"><section class="panel"><div class="panel-head"><h2>Top theatres</h2><span class="note">${groups.length>10?`10 of ${groups.length}, `:''}sorted by ${esc($('sort').selectedOptions[0]?.textContent.toLowerCase()??'gross')}</span></div>${theatreTable(groups.slice(0,10),true)}${groups.length>10?'<div class="pagination"><span>Every theatre is under Theatres.</span><div class="toolbar"><button class="button" data-goto="theatres">See all theatres</button></div></div>':''}</section>
      <section class="panel"><div class="panel-head"><h2>Formats</h2><span class="note">Share of estimated gross</span></div>${formatShare(visibleRows)}${formatTable(visibleRows)}</section></div>
      <div class="stack span-4"><section class="panel"><div class="panel-head"><h2>Top states</h2><span class="note">By estimated gross</span></div>${topStates(visibleRows)}</section>
      <section class="panel"><div class="panel-head"><h2>Chains</h2></div>${chains.map(c=>`<div class="chain-row"><b>${esc(c.name)}</b><span class="money">${dollars(c.grossCents)}</span><span class="tiny-label">${c.theaters} theatres, ${c.shows} shows</span><span class="tiny-label right">${num(c.booked)} tickets, ${pct(c.occupancy)}</span></div>`).join('')}</section></div>

    </div>`;
  }else if(tab==='growth'){content.innerHTML=growthView();
  }else if(tab==='theatres'){const size=pageSize();page=Math.min(page,Math.max(0,Math.ceil(groups.length/size)-1));content.innerHTML=`<section class="panel"><div class="panel-head"><h2>Theatres</h2><span class="note">Open a theatre to see every show</span></div>${theatreTable(groups.slice(page*size,page*size+size))}${pagination(groups.length)}</section>`;
  }else if(tab==='shows'){const sort=$('sort').value,size=pageSize();const rows=[...visibleRows].sort((a,b)=>sort==='gross'?(b.record?.grossCents??-1)-(a.record?.grossCents??-1):sort==='booked'?(b.record?.booked??-1)-(a.record?.booked??-1):sort==='occupancy'?(b.record?.occupancy??-1)-(a.record?.occupancy??-1):`${a.theater[sort==='state'?'state':'name']} ${a.show.localDateTime}`.localeCompare(`${b.theater[sort==='state'?'state':'name']} ${b.show.localDateTime}`));page=Math.min(page,Math.max(0,Math.ceil(rows.length/size)-1));content.innerHTML=`<section class="panel"><div class="panel-head"><h2>Shows</h2><span class="note">Times are local to each theatre. Tap a time to open the show on Fandango.</span></div><div class="scroll">${showTable(rows.slice(page*size,page*size+size))}</div>${pagination(rows.length)}</section>`;
  }else if(tab==='states'){const states=groupRows(visibleRows,r=>r.theater.state).sort((a,b)=>a.name.localeCompare(b.name));content.innerHTML=`<section class="panel"><div class="panel-head"><h2>States</h2><span class="note">Alphabetical</span></div><div class="scroll"><table class="rtable"><thead><tr><th>State</th><th class="numeric">Theatres</th><th class="numeric">Shows</th><th class="numeric">Booked / seats</th><th class="numeric">Occupancy</th><th class="numeric">Est. gross</th></tr></thead><tbody>${states.map(s=>`<tr><td class="primary"><b>${esc(s.name||'Unspecified')}</b></td>${cell('Theatres',s.theaters,'numeric')}${cell('Shows',s.shows,'numeric')}${cell('Booked / seats',`${num(s.booked)} / ${num(s.capacity||null)}`,'numeric')}${cell('Occupancy',pct(s.occupancy),'numeric')}${cell('Est. gross',`<span class="money">${dollars(s.grossCents)}</span>`,'numeric')}</tr>`).join('')}</tbody></table></div></section>`;
  }else{
    const c=active.coverage,note=(title,text)=>`<details><summary>${title}</summary><p>${text}</p></details>`;
    content.innerHTML=`${warningList(visibleRows)}${suggestionList()}<section class="panel"><div class="panel-head"><h2>How these numbers work</h2></div><div class="notes-list">
    ${note('Scope and freshness',`Movie ${esc(active.movieId)}, ${esc(active.date)}, ${esc(active.mode)} scan, ${esc(active.scope)} scope. ${Number(c.zipCount)||0} ZIPs searched in ${Number(c.queries)||0} queries; sweep ${c.complete===true?'complete':'not confirmed complete'}. Scan completed ${esc(clock(active.checkedAt,'America/Chicago'))} CT${active.recheckedAt?`; unresolved shows rechecked ${esc(clock(active.recheckedAt,'America/Chicago'))} CT`:''}. Each show keeps its own check time. Coverage of every US theatre is not guaranteed.`)}
    ${note('Booked/held is not confirmed sales','Seats marked reserved (R) on public seat maps include paid bookings and temporary holds. When Fandango’s own totals show some R positions are not sellable seats, those are removed first and the show is labelled reconciled.')}
    ${note('Gross is an estimate','Listed adult/base prices, excluding fees, taxes, discounts and refunds. Shows with mixed prices and unidentified exclusions stay unpriced rather than guessed. Large figures round up at 40 cents; the CSV keeps cents.')}
    ${note('Status labels','<b>Verified</b>: Fandango and the seat map agree. <b>Reconciled</b> and <b>Count agreement</b>: Fandango’s totals explain the difference. <b>Map only</b>: Fandango sent no totals, so the map is counted as drawn. <b>Screen confirmed</b>: map only, and another show on the same screen is verified with exactly the same drawn seats. <b>Drawn seats</b>: Fandango also counts seats not drawn on the map, all unavailable; only drawn seats count. <b>Availability differs</b>: R seats are clear, a few other seats are counted differently; the most possible booked is noted. <b>Unresolved</b>: left out of totals, never counted as zero.')}
    ${note('Owner-verified sold-out shows','When a show is sold out, Fandango closes its seat map. The owner can confirm the capacity and adult/base price of that exact show on Fandango; it is then counted as fully booked at that price in every scan of that movie and date. A show with a live counted seat map keeps the live count.')}
    ${note('Blocked seats','Some theatres keep a few seats reserved in every show (broken, house or staff seats). They are listed by theatre, screen and seat in the repository and removed from booked and gross only when reserved on that exact screen. The raw count stays visible.')}
    ${note('Formats','Taken from each show’s own listing, not the theatre name. D-Box, 4DX, IMAX, Dolby Cinema, ScreenX, RPX and XD each get their own row; a show with two tags counts once in that order. Other premium shows are grouped as Other PLF.')}
    ${note('After-midnight shows','Shows before 4 AM the next day count toward the selected day, as cinemas do. Their real dates stay visible.')}
    ${note('Sales growth','Compares this report with an earlier scan of the same movie, date and scope, using only shows counted in both scans. New, removed and unresolved shows are listed separately.')}
    ${note('Where the data comes from','Hosted reports are read from the repository’s public data branch. Imported files stay in this tab and are never uploaded. No analytics, accounts or third-party fonts.')}
    </div></section>`;
  }
}
$('choose').onclick=()=>$('file').click();$('file').onchange=e=>importFiles(e.target.files);
$('paste-load').onclick=()=>{if(busy)return;try{addReport($('json').value,'pasted JSON');$('json').value='';}catch(e){message(e instanceof SyntaxError?'Paste valid JSON from latest.json, not HTML or CSV.':e.message,true);}};
for(const type of ['dragenter','dragover'])$('drop').addEventListener(type,e=>{e.preventDefault();$('drop').classList.add('drag');});
for(const type of ['dragleave','drop'])$('drop').addEventListener(type,e=>{e.preventDefault();$('drop').classList.remove('drag');});
$('drop').addEventListener('drop',e=>importFiles(e.dataTransfer.files));
document.addEventListener('dragover',e=>e.preventDefault());document.addEventListener('drop',e=>{e.preventDefault();if(!e.target.closest('#drop')&&e.dataTransfer.files.length)importFiles(e.dataTransfer.files);});
document.addEventListener('paste',e=>{if(e.clipboardData?.files.length){e.preventDefault();importFiles(e.clipboardData.files);}});
let dragDepth=0;
document.addEventListener('dragenter',e=>{if([...e.dataTransfer?.types??[]].includes('Files')){dragDepth++;document.body.classList.add('dragging');}});
document.addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)document.body.classList.remove('dragging');});
document.addEventListener('drop',()=>{dragDepth=0;document.body.classList.remove('dragging');});
$('policy-version').textContent=`Counting rules v${COUNTING_VERSION} / browser rendering`;
smallScreen.addEventListener('change',()=>{page=0;if(active)render();});
document.querySelector('.filters').insertAdjacentHTML('afterend','<div class="filter-actions"><span id="match-label"></span><button id="clear-filters" class="quiet">Clear filters</button></div>');
$('clear-filters').onclick=()=>{$('search').value='';$('state').value='';$('chain').value='';$('sort').value='gross';page=0;render();};
$('try-demo').onclick=()=>addReport(JSON.stringify(demoReport()),'fictional demo');
$('demo-import').onclick=()=>$('file').click();
$('help-open').onclick=()=>$('help').showModal();$('help-close').onclick=()=>$('help').close();
$('history-list').onclick=e=>{const button=e.target.closest('button');if(!button)return;if(button.dataset.hide){hideReport(button.dataset.hide);}else if(button.dataset.open){$('history-menu').open=false;openHistory(button.dataset.open);}else if(button.dataset.restore){hiddenReports.clear();saveHidden();renderHistory();$('history-note').textContent='Hidden scans restored. Select a run to open it.';message('Hidden scans restored.');}};
$('refresh-history').onclick=()=>refreshHistory();
for(const id of ['search','state','chain','sort'])$(id).addEventListener(id==='search'?'input':'change',()=>{page=0;render();});
const transition=update=>document.startViewTransition&&!matchMedia('(prefers-reduced-motion: reduce)').matches?document.startViewTransition(update):update();
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{if(tab===b.dataset.tab)return;transition(()=>{tab=b.dataset.tab;page=0;render();});if(smallScreen.matches)window.scrollTo({top:0,behavior:'smooth'});});
$('content').addEventListener('click',e=>{const button=e.target.closest('button');if(!button)return;
  if(button.dataset.confirm){const x=JSON.parse(button.dataset.confirm);saveConfirmed([...loadConfirmed(),{...x,confirmedAt:new Date().toISOString()}]);rebuildReports();message(`Confirmed ${x.seats.length} blocked seat(s) at ${x.theater}, screen ${x.screen}. Tickets and gross updated on this device.`);return;}
  if(button.dataset.unconfirm){saveConfirmed(loadConfirmed().filter(c=>confirmedKey(c)!==button.dataset.unconfirm));rebuildReports();message('Confirmation removed. Those seats count as booked again on this device.');return;}
  if('copyConfirmed' in button.dataset){const text=loadConfirmed().map(c=>JSON.stringify({theaterId:c.theaterId,theater:c.theater,screen:c.screen,seats:c.seats,note:`owner confirmed ${c.confirmedAt.slice(0,10)}`})).join(',\n');navigator.clipboard?.writeText(text).then(()=>message('Confirmed list copied. Paste it into data/blocked-seats.json, or send it to have it added.'),()=>message('Could not copy. Select the seats in the list instead.',true));return;}
  if(button.dataset.growth){openGrowthList(button.dataset.growth);}else if(button.dataset.goto){tab=button.dataset.goto;page=0;render();window.scrollTo({top:$('dashboard').offsetTop,behavior:'smooth'});}else if(button.dataset.page){page+=button.dataset.page==='next'?1:-1;render();}else if(button.dataset.theatre){const rows=visibleRows.filter(r=>r.theater.id===button.dataset.theatre),t=rows[0]?.theater;if(!t)return;$('detail-title').textContent=t.name;{const atp=atpCents(rows);$('detail-meta').textContent=`${t.city}, ${t.state} · ${t.chain} · ${rows.length} shows${atp===null?'':` · ATP ${exactDollars(atp)}`}`;}$('detail-content').innerHTML=showTable([...rows].sort((a,b)=>a.show.localDateTime.localeCompare(b.show.localDateTime)),{theatre:false});$('detail').showModal();}});
$('content').addEventListener('change',e=>{if(e.target.id==='compare-with'){compareKey=e.target.value;compareError='';page=0;render();}});
// "N unresolved" opens every unresolved show in the current filters at once.
$('metrics').addEventListener('click',e=>{if(!e.target.closest('[data-unresolved]'))return;// Real failures (sold out, theatre errors, disagreements) first; general admission, which has no seat map at all, last.
  const gaLast=r=>r.record?.reason==='general-admission'?1:0;
  const rows=visibleRows.filter(r=>!r.record||r.record.status==='unknown').sort((a,b)=>gaLast(a)-gaLast(b)||a.theater.state.localeCompare(b.theater.state)||a.theater.name.localeCompare(b.theater.name)||a.show.localDateTime.localeCompare(b.show.localDateTime));if(!rows.length)return;
  const reasons=new Map();for(const r of rows){const k=reasonText(r.record?.reason??'not-requested');reasons.set(k,(reasons.get(k)??0)+1);}
  $('detail-title').textContent=`${rows.length} unresolved show${rows.length===1?'':'s'}`;$('detail-meta').textContent=`Left out of booked, occupancy and gross. ${[...reasons].map(([k,n])=>`${n} ${k.toLowerCase()}`).join(' · ')}`;
  $('detail-content').innerHTML=`<table class="rtable"><thead><tr><th>Show and theatre</th><th>Chain</th><th>Format</th><th>Why it is unresolved</th></tr></thead><tbody>${rows.map(({theater:t,show:x,record:r})=>`<tr><td class="primary">${x.bookingUrl?`<a class="showtime" href="${esc(x.bookingUrl)}" target="_blank" rel="noopener noreferrer" title="Open this show on Fandango">${localTime(x.localDateTime)}</a>`:`<span class="showtime">${localTime(x.localDateTime)}</span>`}<span class="location">${esc(t.name)}, ${esc(t.city)}, ${esc(t.state)}</span></td>${cell('Chain',`<b>${esc(t.chain)}</b><span class="location">Theatre ID ${esc(t.id)}</span>`)}${cell('Format',`${formatChip(x.format)}${r?.screen?`<span class="screen">Screen ${esc(r.screen)}</span>`:''}`)}${cell('Why it is unresolved',`<span class="badge bad">${esc(reasonText(r?.reason??'not-requested'))}</span>`)}</tr>`).join('')}</tbody></table>`;$('detail').showModal();});
// A format row opens every show of that format in the current filters, highest gross first.
$('content').addEventListener('click',e=>{const b=e.target.closest('button.format-open');if(!b)return;const name=b.dataset.format;
  const rows=visibleRows.filter(r=>(r.show.format.trim()||'Unspecified')===name).sort((a,b)=>(b.record?.grossCents??-1)-(a.record?.grossCents??-1)||a.theater.name.localeCompare(b.theater.name)||a.show.localDateTime.localeCompare(b.show.localDateTime));
  const s=summarize(rows),atp=atpCents(rows);
  $('detail-title').textContent=`${name} shows`;$('detail-meta').textContent=`${num(rows.length)} shows · ${num(s.theaters)} theatres · ${num(s.booked)} tickets · ${pct(s.occupancy)} · ${dollars(s.grossCents)}${atp===null?'':` · ATP ${exactDollars(atp)}`}`;
  $('detail-content').innerHTML=showTable(rows);$('detail').showModal();$('detail-content').scrollTop=0;});
$('detail-close').onclick=()=>$('detail').close();
// Whole-row clicks: a show row opens that show on Fandango in a new tab; a theatre row opens its show list.
// Clicks on the row's own links, buttons and notes keep their usual behaviour.
document.addEventListener('click',e=>{
  const row=e.target.closest('tbody tr');if(!row||e.target.closest('a,button,summary,details,input,select,label,textarea'))return;
  if(getSelection()?.toString())return;
  const show=row.querySelector('a.showtime'),theatre=row.querySelector('button.theatre-name'),format=row.querySelector('button.format-open');
  if(show)window.open(show.href,'_blank','noopener,noreferrer');else if(theatre)theatre.click();else if(format)format.click();
});$('detail').addEventListener('click',e=>{if(e.target===$('detail')){const r=$('detail').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('detail').close();}});
$('toggle-import').onclick=()=>{$('importer').hidden=!$('importer').hidden;$('toggle-import').setAttribute('aria-expanded',String(!$('importer').hidden));if(!$('importer').hidden)$('choose').focus();};
const DOWNLOAD_LABEL=$('download-report').innerHTML;
$('download-report').onclick=async()=>{
  if(!active||exporting)return;exporting=true;const button=$('download-report'),report=active,rows=[...visibleRows];button.disabled=true;button.innerHTML='<span>Preparing…</span>';button.setAttribute('aria-busy','true');message('Preparing your report image on this device…');
  try{
    await document.fonts.ready;
    const poster=report.demo?null:await loadPoster(report.movieId);
    const canvas=drawReportImage(imageModel(rows,report.date,report.checkedAt,{demo:report.demo,poster}));
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not encode report image')),'image/jpeg',.96));
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${report.demo?'demo-':''}${showsHeading(report.date).toLowerCase().replaceAll(' ','-')}-${report.date.slice(0,4)}.jpg`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    message(`Downloaded ${report.demo?'fictional demo ':''}JPEG report for ${rows.length} filtered shows.`);
  }catch(e){message(e.message,true);}finally{exporting=false;button.disabled=!active;button.innerHTML=DOWNLOAD_LABEL;button.removeAttribute('aria-busy');}
};
try{const initial=JSON.parse($('initial-data').textContent);if(initial)addReport(JSON.stringify(initial),'your supplied report');}catch(e){message(e.message,true);}
if(HOSTED_VIEWER){$('history').hidden=false;$('refresh-history').hidden=false;renderHistory();refreshHistory(true);}
