import {MAX_JSON,esc,dollars,exactDollars,validateReport,makeRows,summarize,groupRows,formatGroups,warningGroups,jsonFromZip,comparisonCandidates,salesGrowth} from './core.mjs';
import {showsHeading,imageModel,drawReportImage} from './report-image.mjs';
import {demoReport} from './demo.mjs';
import {COUNTING_VERSION} from '../src/seat-policy.mjs';
const $=id=>document.getElementById(id),loaded=new Map(),historyEntries=new Map();let active=null,activeKey=null,tab='overview',page=0,visibleRows=[],busy=false,exporting=false,importCount=0,switchRequest=0;
// Sales growth: the earlier scan chosen for comparison, and earlier reports fetched only for comparing.
const compareCache=new Map();let compareKey=null,compareLoadingKey=null,compareError='',compareRequest=0;
const hiddenStore='frame-hidden-report-history-v1';
let hiddenReports=new Set();
if(HOSTED_VIEWER)try{const saved=JSON.parse(localStorage.getItem(hiddenStore)??'[]');if(Array.isArray(saved))hiddenReports=new Set(saved.filter(key=>typeof key==='string'&&key.length<180).slice(0,1000));}catch{}
function saveHidden(){try{localStorage.setItem(hiddenStore,JSON.stringify([...hiddenReports]));}catch{}}
const smallScreen=window.matchMedia('(max-width:650px)'),pageSize=()=>smallScreen.matches?10:50;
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
  $('dashboard').hidden=false;$('empty').hidden=true;$('download-report').disabled=exporting;document.body.classList.add('has-report');$('demo-banner').hidden=!active.demo;document.querySelector('.intro h1').textContent='Your report workspace.';
  $('report-title').textContent=showsHeading(active.date);
  $('report-meta').textContent=`Checked ${clock(active.checkedAt,'America/Chicago')} Central · ${clock(active.checkedAt,'Asia/Kolkata')} IST${active.recheckedAt?` · unresolved shows rechecked ${clock(active.recheckedAt,'America/Chicago')} Central`:''} · ${active.scope||'Imported scope'}`;
  render();
}
function addReport(text,label,key=`import:${++importCount}`){if(text.length>MAX_JSON)throw Error('JSON exceeds the 20 MB limit.');const report=validateReport(JSON.parse(text));loaded.set(key,report);$('importer').hidden=true;$('toggle-import').setAttribute('aria-expanded','false');
  renderHistory();activate(key);message(report.demo?'Demo preview loaded. All theatres and figures in this sample are fictional.':`Loaded ${label}: ${report.theaters.length.toLocaleString()} theatres, ${makeRows(report).length.toLocaleString()} shows.${historyEntries.has(key)?' Public report opened from GitHub.':' Imported data stays on this device.'}`);
}
async function downloadReport(entry){
  const response=await fetch(snapshotUrl(entry),{cache:'force-cache'});
  if(!response.ok)throw Error(`Report download failed (HTTP ${response.status})`);
  if(Number(response.headers.get('content-length'))>MAX_JSON)throw Error('Report exceeds the 20 MB limit.');
  const text=await response.text(),report=validateReport(JSON.parse(text));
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
async function refreshHistory(autoOpen=false){
  if(!HOSTED_VIEWER)return;
  $('refresh-history').disabled=true;$('history-note').textContent='Checking completed GitHub scans…';
  try{
    const url=`https://raw.githubusercontent.com/${REPORT_REPOSITORY}/data/history-index.json?at=${Date.now()}`;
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
function meter(value){return `<div class="occupancy-track"><i style="width:${Math.min(100,Math.max(0,value??0))}%"></i></div>`;}
function metrics(rows){const s=summarize(rows),partial=s.unpriced||s.unknown;
  $('metrics').innerHTML=[['Est. gross',dollars(s.grossCents),`${partial?'Known priced maps only':'Listed base-price total'} · USD`,true],['Booked / held',num(s.booked),`${num(s.available)} observed available${s.blockedRemoved?` · ${num(s.blockedRemoved)} blocked seats removed (raw ${num(s.bookedRaw)})`:''}`],['Occupancy',pct(s.occupancy),`${num(s.capacity||null)} ${s.countAgreement?'provider-estimated':'counted'} capacity`],['Theatres',num(s.theaters),'Within selected filters'],['Showtimes',num(s.shows),active.mode==='showtimes'?'Seat data not requested':`${s.known} counted · ${s.unknown} unresolved`]].map(([name,value,note,feature])=>`<div class="metric ${feature?'featured':''}"><small>${name}</small><b>${esc(value)}</b><p>${esc(note)}</p></div>`).join('');
  $('theatre-count').textContent=s.theaters;$('show-count').textContent=s.shows;
  $('fineprint').textContent=`${s.flagged?`${s.flagged} reconciled/agreement/sold-out estimate(s). `:''}${s.countAgreement?`${s.countAgreement} count-agreement map(s) retain capacity/availability warnings; ${s.unmappedCapacity} reported capacity positions are absent from maps. `:''}${s.unknown&&active.mode==='seats'?`${s.unknown} unresolved map(s) excluded from totals. `:''}Booked/held estimates are not confirmed sales. Count agreement does not verify geometry; these cases use provider-estimated capacity and only observed map availability. Raw R positions are not automatically sales. Gross excludes fees, taxes and discounts. ZIP-sweep completion does not prove exhaustive nationwide coverage.`;
}
function theatreTable(groups,ranked=false){return `<div class="scroll"><table><thead><tr>${ranked?'<th>#</th>':''}<th>Theatre / location</th><th>Chain</th><th class="numeric">Shows</th><th class="numeric">Booked / capacity</th><th class="numeric">Occupancy</th><th class="numeric">Est. gross</th></tr></thead><tbody>${groups.map((g,i)=>{const t=g.rows[0].theater;return `<tr>${ranked?`<td class="rank">${String(i+1).padStart(2,'0')}</td>`:''}<td><button class="link theatre-name" data-theatre="${esc(t.id)}">${esc(t.name)}</button><span class="location">${esc(t.city)}, ${esc(t.state)}</span></td><td>${esc(t.chain)}</td><td class="numeric">${g.shows}</td><td class="numeric">${num(g.booked)} / ${num(g.capacity||null)}${g.unknown?`<span class="location">${g.unknown} unknown map(s)</span>`:''}</td><td class="numeric">${pct(g.occupancy)}${meter(g.occupancy)}</td><td class="numeric" title="${esc(exactDollars(g.grossCents))}"><b>${dollars(g.grossCents)}</b>${g.unpriced?'<span class="location">Partial pricing</span>':''}</td></tr>`;}).join('')}</tbody></table></div>`;}
function formatTable(rows){const groups=formatGroups(rows),total=summarize(rows);return `<div class="scroll"><table><thead><tr><th>Format</th><th class="numeric">Shows</th><th class="numeric">Booked / held</th><th class="numeric">Occupancy</th><th class="numeric">Est. gross</th></tr></thead><tbody>${groups.map(g=>`<tr><td><b>${esc(g.name)}</b></td><td class="numeric">${num(g.shows)}</td><td class="numeric">${num(g.booked)}${g.unknown?`<span class="location">${g.unknown} unknown map(s)</span>`:''}</td><td class="numeric">${pct(g.occupancy)}</td><td class="numeric">${dollars(g.grossCents)}${g.unpriced?'<span class="location">Partial pricing</span>':''}</td></tr>`).join('')}<tr><td><b>Total</b></td><td class="numeric"><b>${num(total.shows)}</b></td><td class="numeric"><b>${num(total.booked)}</b></td><td class="numeric"><b>${pct(total.occupancy)}</b></td><td class="numeric"><b>${dollars(total.grossCents)}</b></td></tr></tbody></table></div>`;}
function suggestionList(){const list=active.blockedSuggestions??[];if(!list.length)return '';return `<section class="panel ranking"><div class="panel-head"><h2>Possible blocked seats.</h2><span class="note">Not applied · seats R in every show on one screen</span></div><div class="scroll"><table><thead><tr><th>Theatre</th><th>Screen</th><th class="numeric">Shows</th><th>Seats</th></tr></thead><tbody>${list.map(x=>`<tr><td><b>${esc(x.theater)}</b><span class="location">${esc(x.theaterId)}</span></td><td>${esc(x.screen)}</td><td class="numeric">${x.shows}</td><td>${esc(x.seats.join(', '))}</td></tr>`).join('')}</tbody></table></div><p class="growth-note">Check these seats on Fandango, then add real blocked seats to data/blocked-seats.json in the repository.</p></section>`;}
function warningList(rows){const groups=warningGroups(rows);return `<section class="panel ranking"><div class="panel-head"><h2>Theatres to check.</h2><span class="note">${groups.length} theatres / ${groups.reduce((n,g)=>n+g.issues.length,0)} affected shows</span></div>${groups.length?`<div class="scroll"><table><thead><tr><th>Theatre / location</th><th>Affected showtimes</th><th>What needs checking</th></tr></thead><tbody>${groups.map(g=>`<tr><td><button class="link theatre-name" data-theatre="${esc(g.theater.id)}">${esc(g.theater.name)}</button><span class="location">${esc(g.theater.city)}, ${esc(g.theater.state)}</span></td><td>${g.issues.map(i=>`<span class="location">${esc(i.show.localDateTime.slice(0,10))} ${esc(localTime(i.show.localDateTime))}</span>`).join('')}</td><td>${g.issues.map(i=>`<span class="location"><b>${esc(localTime(i.show.localDateTime))}</b> · ${esc(i.status)}${i.unpriced?' · price unknown':''}${i.unmappedCapacity?` · ${i.unmappedCapacity} map positions missing`:''}${i.reason?` · ${esc(i.reason)}`:''}${i.warnings.length?` · ${esc(i.warnings.join('; '))}`:''}</span>`).join('')}</td></tr>`).join('')}</tbody></table></div>`:'<p>No source warnings in the current filters.</p>'}</section>`;}
function showTable(rows){return `<table><thead><tr><th>Theatre</th><th>Local showtime</th><th class="numeric">Booked / capacity</th><th class="numeric">Available</th><th class="numeric">Occupancy</th><th class="numeric">Est. gross</th><th>Source status</th></tr></thead><tbody>${rows.map(({theater:t,show:s,record:r})=>`<tr><td><b>${esc(t.name)}</b><span class="location">${esc(t.city)}, ${esc(t.state)}</span></td><td>${s.bookingUrl?`<a href="${esc(s.bookingUrl)}" target="_blank" rel="noopener noreferrer">${localTime(s.localDateTime)} ↗</a>`:localTime(s.localDateTime)}<span class="location">${esc(s.localDateTime.slice(0,10))} · ${esc(s.format)}${r?.screen?` · Screen ${esc(r.screen)}`:''}</span></td><td class="numeric">${num(r?.booked)} / ${num(r?.capacity)}${r?.blockedRemoved?`<span class="location" title="${esc(r.blockedSeats.join(', '))}">${r.blockedRemoved} blocked removed (raw ${num(r.bookedRaw)})</span>`:''}</td><td class="numeric">${num(r?.available)}</td><td class="numeric">${pct(r?.capacity?100*r.booked/r.capacity:null)}</td><td class="numeric" title="${esc(exactDollars(r?.grossCents))}">${dollars(r?.grossCents)}</td><td><span class="status ${!r||r.status!=='verified'?'warn':''}">${esc(r?.status??'not requested')}</span>${r?.reason?`<span class="location">${esc(r.reason)}</span>`:''}${r?.warnings?.length?`<details class="map-note"><summary>Source note</summary><p>${esc(r.warnings.join('; '))}</p></details>`:''}</td></tr>`).join('')}</tbody></table>`;}
function pagination(total){const size=pageSize(),max=Math.max(1,Math.ceil(total/size));return `<div class="pagination"><span>${total?`${page*size+1}–${Math.min(total,(page+1)*size)}`:'0'} of ${num(total)} · Page ${page+1} / ${max}</span><div class="toolbar"><button class="button" data-page="prev" ${page===0?'disabled':''}>Previous</button><button class="button" data-page="next" ${page+1>=max?'disabled':''}>Next</button></div></div>`;}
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
function growthView(){
  const panel=body=>`<section class="panel growth"><div class="panel-head"><h2>Sales growth.</h2><span class="note">Change since an earlier scan of the same movie, date and scope</span></div>${body}</section>`;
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
  const g=salesGrowth(visibleRows,previous),t=g.total,size=pageSize();
  page=Math.min(page,Math.max(0,Math.ceil(g.theatres.length/size)-1));
  const cards=[['Booked / held change',signed(t.bookedChange),`${num(t.bookedBefore)} → ${num(t.bookedNow)} on ${num(t.shows)} shows compared`,true],['Est. gross change',signedDollars(t.grossChange),t.unpriced?`${t.unpriced} compared show(s) without prices left out`:'Listed base prices · USD'],['Time between scans',duration(Date.parse(active.checkedAt)-Date.parse(g.previousCheckedAt)),`Earlier scan ${clock(g.previousCheckedAt,'America/Chicago')} CT`],['Shows not compared',num(g.newShows+g.removedShows+g.notComparable),`${g.newShows} new · ${g.removedShows} no longer listed · ${g.notComparable} unknown in a scan`]];
  const row=(x,label)=>`<td class="numeric">${num(x.shows)}</td><td class="numeric">${num(x.bookedBefore)}</td><td class="numeric">${num(x.bookedNow)}</td><td class="numeric ${changeClass(x.bookedChange)}"><b>${signed(x.bookedChange)}</b></td><td class="numeric ${changeClass(x.grossChange)}">${signedDollars(x.grossChange)}${x.unpriced?'<span class="location">Partial pricing</span>':''}</td>`;
  const head=first=>`<thead><tr>${first}<th class="numeric">Shows compared</th><th class="numeric">Earlier</th><th class="numeric">Now</th><th class="numeric">Change</th><th class="numeric">Gross change</th></tr></thead>`;
  return panel(`${picker}<div class="metrics growth-metrics">${cards.map(([name,value,note,feature])=>`<div class="metric ${feature?'featured':''}"><small>${name}</small><b>${esc(value)}</b><p>${esc(note)}</p></div>`).join('')}</div>
    <p class="growth-note">Only shows with seat counts in both scans are compared. New shows, shows no longer listed and unknown maps are left out of the change, so a missing map never looks like a sale or a drop. Booked/held includes temporary holds, so a small drop can happen when holds expire. Current filters apply.</p>
    <h3>By format</h3><div class="scroll"><table>${head('<th>Format</th>')}<tbody>${g.formats.map(f=>`<tr><td><b>${esc(f.name)}</b></td>${row(f)}</tr>`).join('')}<tr><td><b>Total</b></td>${row(t)}</tr></tbody></table></div>
    <h3>By theatre</h3><div class="scroll"><table>${head('<th>#</th><th>Theatre / location</th>')}<tbody>${g.theatres.slice(page*size,page*size+size).map((x,i)=>`<tr><td class="rank">${String(page*size+i+1).padStart(2,'0')}</td><td><button class="link theatre-name" data-theatre="${esc(x.theater.id)}">${esc(x.theater.name)}</button><span class="location">${esc(x.theater.city)}, ${esc(x.theater.state)} · ${esc(x.theater.chain)}</span></td>${row(x)}</tr>`).join('')}</tbody></table></div>${pagination(g.theatres.length)}`);
}
function render(){if(!active)return;visibleRows=getRows();metrics(visibleRows);const groups=order(groupRows(visibleRows,r=>r.theater.id).map(g=>({...g,name:g.rows[0].theater.name})));const content=$('content');
  $('match-label').textContent=`${visibleRows.length.toLocaleString()} of ${makeRows(active).length.toLocaleString()} shows`;
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)));
  if(!visibleRows.length){content.innerHTML='<div class="panel blank">No shows match these filters. Clear the filters or import another report.</div>';return;}
  if(tab==='overview'){
    const states=groupRows(visibleRows,r=>r.theater.state).sort((a,b)=>(b.grossCents??-1)-(a.grossCents??-1)),max=Math.max(1,...states.map(s=>s.grossCents??0));
    const chains=groupRows(visibleRows,r=>r.theater.chain).sort((a,b)=>(b.grossCents??-1)-(a.grossCents??-1));
content.innerHTML=`<div class="grid"><section class="panel"><div class="panel-head"><h2>Where the audience is.</h2><span class="note">Top 8 states / est. gross</span></div><div class="bars">${states.slice(0,8).map(s=>`<div class="bar-row"><b>${esc(s.name)}</b><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0,(s.grossCents??0)/max*100)}%"></div></div><span class="bar-value">${dollars(s.grossCents)}</span></div>`).join('')}</div></section><section class="panel"><div class="panel-head"><h2>By cinema chain.</h2><span class="note">Weighted occupancy</span></div>${chains.map(c=>`<div class="chain-row"><b><span class="chain-mark">${esc(c.name[0])}</span>${esc(c.name)}</b><div class="align-right">${pct(c.occupancy)}<span class="tiny-label">${c.theaters} theatres · ${c.shows} shows</span></div><div class="align-right"><b>${dollars(c.grossCents)}</b><span class="tiny-label">${num(c.booked)} booked/held</span></div></div>`).join('')}</section></div><section class="panel ranking"><div class="panel-head"><h2>Format breakdown.</h2><span class="note">Show formats / current filters</span></div>${formatTable(visibleRows)}</section><section class="panel ranking"><div class="panel-head"><h2>Leading theatres.</h2><span class="note">Top 10 / current sort</span></div>${theatreTable(groups.slice(0,10),true)}</section>`;
  }else if(tab==='growth'){content.innerHTML=growthView();
  }else if(tab==='theatres'){const size=pageSize();page=Math.min(page,Math.max(0,Math.ceil(groups.length/size)-1));content.innerHTML=`<section class="panel"><div class="panel-head"><h2>The full theatre picture.</h2><span class="note">Click a theatre for every show</span></div>${theatreTable(groups.slice(page*size,page*size+size))}${pagination(groups.length)}</section>`;
  }else if(tab==='shows'){const sort=$('sort').value,size=pageSize();const rows=[...visibleRows].sort((a,b)=>sort==='gross'?(b.record?.grossCents??-1)-(a.record?.grossCents??-1):sort==='booked'?(b.record?.booked??-1)-(a.record?.booked??-1):sort==='occupancy'?(b.record?.occupancy??-1)-(a.record?.occupancy??-1):`${a.theater[sort==='state'?'state':'name']} ${a.show.localDateTime}`.localeCompare(`${b.theater[sort==='state'?'state':'name']} ${b.show.localDateTime}`));page=Math.min(page,Math.max(0,Math.ceil(rows.length/size)-1));content.innerHTML=`<section class="panel"><div class="panel-head"><h2>Every performance.</h2><span class="note">Showtimes are theatre-local</span></div><div class="scroll">${showTable(rows.slice(page*size,page*size+size))}</div>${pagination(rows.length)}</section>`;
  }else if(tab==='states'){const states=groupRows(visibleRows,r=>r.theater.state).sort((a,b)=>a.name.localeCompare(b.name));content.innerHTML=`<section class="panel"><div class="panel-head"><h2>State by state.</h2><span class="note">Alphabetical order</span></div><div class="scroll"><table><thead><tr><th>State</th><th class="numeric">Theatres</th><th class="numeric">Shows</th><th class="numeric">Booked / capacity</th><th class="numeric">Occupancy</th><th class="numeric">Est. gross</th></tr></thead><tbody>${states.map(s=>`<tr><td><b>${esc(s.name)}</b></td><td class="numeric">${s.theaters}</td><td class="numeric">${s.shows}</td><td class="numeric">${num(s.booked)} / ${num(s.capacity||null)}</td><td class="numeric">${pct(s.occupancy)}</td><td class="numeric">${dollars(s.grossCents)}</td></tr>`).join('')}</tbody></table></div></section>`;
  }else{
    const c=active.coverage;
    content.innerHTML=`<section class="panel data-details"><h2>Read the numbers with confidence.</h2><dl>
    <dt>Scope and freshness</dt><dd>Movie ${esc(active.movieId)} / ${esc(active.date)} / ${esc(active.mode)}. Scope: ${esc(active.scope)}. ${Number(c.zipCount)||0} ZIPs; ${Number(c.queries)||0} configured queries. Sweep: ${c.complete===true?'complete':'not confirmed complete'}. Source report completed ${esc(clock(active.checkedAt,'America/Chicago'))}; individual shows can have earlier check times. Nationwide coverage is not guaranteed exhaustive.</dd>
    <dt>R does not prove a sale</dt><dd>R positions can include reserved/held bookings and implicit blocked positions. When provider availability exactly matches the available map records, a valid provider capacity gap is reconciled: explicit non-sale positions are removed first, then the remaining gap is excluded from R. The result is a provider-reconciled estimate, not confirmed sales or identified blocked seat labels.</dd>
    <dt>Reserved-count agreement is separate from geometry</dt><dd>When provider total minus provider available equals the map R count, the reserved/held estimate can be recovered even if geometry differs. Explicit O/X non-sale positions are never booked. Capacity remains a flagged provider estimate; available counts contain only observed A/H records. Missing map positions are not invented or assumed observed available. These cases are not used as verified sold-out capacity history.</dd>
    <dt>Occupancy and unknown maps</dt><dd>Booked/held estimates divided by provider capacity, weighted across shows. Count-agreement capacity remains an estimate, not fully verified geometry. Wheelchair and companion positions remain included. If neither availability nor reserved counts can be reconciled, the show stays unknown and does not enter seat/gross totals.</dd>
    <dt>Gross is an estimate</dt><dd>Listed adult/base prices, excluding fees, taxes, discounts, refunds and actual amounts paid. Implicit exclusions with multiple seating-area prices cannot be priced without exact seat identities, so gross remains unknown. Main money displays round up at 40 cents; CSV preserves cents.</dd>
    <dt>Audit and legacy files</dt><dd>The current counting policy is applied when older files are imported. Provider-reconciled and sold-out history estimates stay labeled. The JSON retains raw evidence; corrected category-specific counts are not invented when excluded seat identities are unknown.</dd>
    <dt>After-midnight performances</dt><dd>Returned next-day shows before 4 AM may belong to the selected cinema day. Actual dates remain visible beside showtimes. Query policy: ${esc(c.queryPolicy??'not specified')}.</dd>
    <dt>Format breakdown</dt><dd>Uses show-specific source format evidence, not the theatre name. Explicit D-Box, 4DX, IMAX, Dolby Cinema, ScreenX, RPX and XD shows each get their own row; a show with two tags counts once, in that priority order (so combined XD/D-Box counts under D-Box and 4DX/ScreenX under 4DX). Dolby Atmos is sound only and does not make a show Dolby Cinema. Reports scanned before Dolby Cinema, ScreenX and 4DX rows existed keep those shows under Other PLF. Other premium groups are combined as Other PLF. The two older Jan 11/12 ZIPs use exact verified XD hashes; their remaining generic premium shows appear under Other PLF. Standalone 3D remains 3D.</dd>
    <dt>Map only, drawn seats and rechecks</dt><dd>When Fandango sends no usable seat totals for a show, a self-consistent seat map is counted as drawn and labelled map-only (no provider cross-check). When Fandango's available count matches the drawn map exactly but its total also counts seats that are not drawn (all unavailable, not bookable online), the drawn seats are counted and labelled drawn-seats; the undrawn seats are listed as unmapped capacity, never as booked. When only the available counts differ slightly (wheelchair spaces marked O, undrawn seats) and Fandango's unavailable count covers every R seat, the R seats are counted and labelled availability-differs, with the most that could be booked noted. A rechecked report asked Fandango again only for its unresolved shows; recovered shows carry their own later check time.</dd>
    <dt>Blocked seats</dt><dd>Some theatres keep a few seats reserved (R) in every show (broken, house or staff seats). Fandango does not mark them, so the owner keeps an audited list by theatre, screen and seat label. Listed seats are removed from booked/held and gross only when they are R in a show on that exact screen; the raw count stays visible. A listed seat that is free in a show is flagged for review.</dd>
    <dt>Sales growth</dt><dd>Compares this report with an earlier completed scan of the same movie, show date, ZIP scope and mode. Only shows with seat counts in both scans enter the change; new shows, shows no longer listed and unknown maps are counted separately. Changes are in booked/held estimates, which include temporary holds, not confirmed ticket sales.</dd>
    <dt>Report access</dt><dd>Hosted history reads completed public reports from this repository's data branch. Manual ZIP and JSON imports stay in this tab and never upload. ZIP imports read latest.json only and never execute bundled HTML. No third-party fonts, analytics or account access are used.</dd></dl></section>${suggestionList()}${warningList(visibleRows)}`;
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
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;page=0;render();});
$('content').addEventListener('click',e=>{const button=e.target.closest('button');if(!button)return;if(button.dataset.page){page+=button.dataset.page==='next'?1:-1;render();}else if(button.dataset.theatre){const rows=visibleRows.filter(r=>r.theater.id===button.dataset.theatre),t=rows[0]?.theater;if(!t)return;$('detail-title').textContent=t.name;$('detail-meta').textContent=`${t.city}, ${t.state} · ${t.chain} · ${rows.length} shows`;$('detail-content').innerHTML=showTable(rows);$('detail').showModal();}});
$('content').addEventListener('change',e=>{if(e.target.id==='compare-with'){compareKey=e.target.value;compareError='';page=0;render();}});
$('detail-close').onclick=()=>$('detail').close();$('detail').addEventListener('click',e=>{if(e.target===$('detail')){const r=$('detail').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('detail').close();}});
$('toggle-import').onclick=()=>{$('importer').hidden=!$('importer').hidden;$('toggle-import').setAttribute('aria-expanded',String(!$('importer').hidden));if(!$('importer').hidden)$('choose').focus();};
$('download-report').onclick=async()=>{
  if(!active||exporting)return;exporting=true;const button=$('download-report'),report=active,rows=[...visibleRows];button.disabled=true;button.textContent='Preparing report…';button.setAttribute('aria-busy','true');message('Preparing your report image on this device…');
  try{
    await document.fonts.ready;
    const canvas=drawReportImage(imageModel(rows,report.date,report.checkedAt,{demo:report.demo}));
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not encode report image')),'image/jpeg',.96));
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${report.demo?'demo-':''}${showsHeading(report.date).toLowerCase().replaceAll(' ','-')}-${report.date.slice(0,4)}.jpg`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    message(`Downloaded ${report.demo?'fictional demo ':''}JPEG report for ${rows.length} filtered shows.`);
  }catch(e){message(e.message,true);}finally{exporting=false;button.disabled=!active;button.textContent='Download Report';button.removeAttribute('aria-busy');}
};
try{const initial=JSON.parse($('initial-data').textContent);if(initial)addReport(JSON.stringify(initial),'your supplied report');}catch(e){message(e.message,true);}
if(HOSTED_VIEWER){$('history').hidden=false;$('refresh-history').hidden=false;renderHistory();refreshHistory(true);}
