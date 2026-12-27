import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInputs,calendarDate,businessDate,scopeKey} from '../src/config.mjs';
import {parseListings,mergeTheaters,chain,showFormat} from '../src/listings.mjs';
import {countSeats,soldOutFallback,mergeHistory} from '../src/seats.mjs';
import {newCheckpoint,scan,resumeFailedDiscovery,setQueryPolicy,retryableSeatRecord,finalRetryableSeatRecord} from '../src/engine.mjs';
import {sourceClient,Restricted} from '../src/source.mjs';
import {reports,totals,money,formatTotals} from '../src/report.mjs';
const movieId='123456',date='2026-12-23';
const url=(hash='v2-one',mid=movieId)=>`https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=${mid}&tid=abcde&showtimehashcode=${hash}`;
function listing(shows=[{id:'one',type:'available',dateLocal:date+'T17:00:00-06:00',ticketingJumpPageURL:url()}]){return {theaterShowtimes:{paginated:{totalPages:1},theaters:[{id:'abcde',name:'AMC Example',city:'Dallas',state:'TX',isTicketing:true,variants:[{amenityGroups:[{movieID:movieId,showtimes:shows}]}]}]}};}
const seat=(column,status='A',type='standard')=>({row:1,column,status,type,areaId:'1'});
const raw=(seats=[seat(1,'R'),seat(2),seat(3,'O')])=>({tmsId:'ABCDE',totalSeatCount:seats.length,totalAvailableSeatCount:seats.filter(s=>['A','H'].includes(s.status)).length,seats,areas:[{id:'1',ticketInfo:[{desc:'Adult',price:'21.65',fee:'3.00',admissionsPerTicket:1},{desc:'Child',price:'17.00',admissionsPerTicket:1}]}]});
test('cross product inputs deduplicate and reject unsafe IDs/date/size',()=>{
  assert.equal(parseInputs({MOVIE_IDS:'123456,654321,123456',SHOW_DATES:'2026-12-23 2026-12-24'}).include.length,4);
  for(const value of ['../../data','1; echo hi','https://example.com','0'])assert.throws(()=>parseInputs({MOVIE_IDS:value,SHOW_DATES:date}));
  assert.throws(()=>calendarDate('2026-02-30'));assert.throws(()=>calendarDate('26-12-23'));
  assert.throws(()=>parseInputs({MOVIE_IDS:'1,2,3,4',SHOW_DATES:'2026-12-23,2026-12-24,2026-12-25,2026-12-26'}));
  assert.notEqual(scopeKey(['75270']),scopeKey([]));assert.equal(scopeKey(['10001','75270']),scopeKey(['75270','10001']));
});
test('theatre local business date includes before 4 AM and excludes other days',()=>{
  assert.equal(businessDate('2026-12-24T03:59:00-08:00',date),true);
  assert.equal(businessDate('2026-12-24T04:00:00-08:00',date),false);
  assert.equal(businessDate('2026-12-22T23:59:00-08:00',date),false);
});
test('listing parser isolates movies, retains soldout/disabled and deduplicates only by hash',()=>{
  const shows=['available','soldout','disabled'].map((type,i)=>({id:String(i),type,dateLocal:date+'T17:00:00-06:00',ticketingJumpPageURL:url('v2-'+i)}));
  shows.push({...shows[0],ticketingJumpPageURL:url('v2-other','999')});
  const parsed=parseListings(listing(shows),movieId,date).theaters;
  assert.equal(parsed[0].shows.length,3);assert.equal(parsed[0].shows[1].bookingStatus,'soldout');
  assert.equal(mergeTheaters([...parsed,...parsed])[0].shows.length,3);
  assert.equal(parseListings(listing(), '999',date).theaters.length,0);
  assert.equal(chain('', 'Unknown Cinemas'),'Independent/Others');
  assert.throws(()=>parseListings({},movieId,date));assert.deepEqual(parseListings({hasShowtimes:false},movieId,date).theaters,[]);
});
test('generic premium groups use explicit amenity format, never theatre name',()=>{
  assert.equal(showFormat('Premium Format',[{name:'Cinemark XD'},{name:'Reserved seating'}]),'XD');
  assert.equal(showFormat('Premium Format',[{name:'Regal RPX'}]),'RPX');
  assert.equal(showFormat('Premium Format',[{name:'RPX'},{name:'Reserved seating'}]),'RPX');
  assert.equal(showFormat('Premium Format',[{name:'IMAX with Laser'}]),'IMAX');
  assert.equal(showFormat('Premium Format',[{name:'Cinemark XD'},{name:'IMAX'}]),'IMAX');
  assert.equal(showFormat('Premium Format',[{name:'Cinemark XD'},{name:'D-Box'}]),'D-Box');
  assert.equal(showFormat('Premium Format',[{name:'Cinemark D-BOX Motion Seats'}]),'D-Box');
  assert.equal(showFormat('Premium Format',[{name:'Reserved seating'}]),'Other PLF');
  assert.equal(showFormat('Premium Format',[{name:'Premium Large Format'}]),'Other PLF');
  assert.equal(showFormat('Premium Format',[{name:'Dolby Cinema'}]),'Dolby Cinema');
  assert.equal(showFormat('Dolby Cinema at AMC',[]),'Dolby Cinema');
  assert.equal(showFormat('Standard',[{name:'Dolby Atmos'}]),'Standard','Dolby Atmos is sound, not Dolby Cinema');
  assert.equal(showFormat('Premium Format',[{name:'ScreenX'}]),'ScreenX');
  assert.equal(showFormat('Premium Format',[{name:'4DX'}]),'4DX');
  assert.equal(showFormat('Premium Format',[{name:'Ultra 4DX'},{name:'ScreenX'}]),'4DX','4DX outranks ScreenX');
  assert.equal(showFormat('Premium Format',[{name:'D-Box'},{name:'4DX'}]),'D-Box','D-Box outranks 4DX');
  assert.equal(showFormat('Premium Format',[{name:'IMAX with Laser'},{name:'Dolby Cinema'}]),'IMAX','IMAX outranks Dolby Cinema');
  assert.equal(showFormat('Premium Format',[{name:'Dolby Cinema'},{name:'ScreenX'}]),'Dolby Cinema');
  assert.equal(showFormat('Premium Format',[{name:'ScreenX'},{name:'Regal RPX'}]),'ScreenX');
  assert.equal(showFormat('Premium Format',[{name:'Regal RPX'},{name:'Cinemark XD'}]),'RPX');
  assert.equal(showFormat('3D',[]),'3D');
  assert.equal(showFormat('Standard',[{name:'Cinemark XD'}]),'XD');
  const response=listing();response.theaterShowtimes.theaters[0].name='Cinemark Example and XD';
  response.theaterShowtimes.theaters[0].variants[0].filmFormatHeader='Premium Format';
  response.theaterShowtimes.theaters[0].variants[0].amenityGroups[0].amenities=[{name:'Cinemark XD'}];
  assert.equal(parseListings(response,movieId,date).theaters[0].shows[0].format,'XD');
});
test('same-time XD and D-Box screenings remain separate shows by source hash',()=>{
  const first={id:'xd',type:'available',dateLocal:date+'T17:00:00-06:00',ticketingJumpPageURL:url('v2-xd')};
  const second={...first,id:'dbox',ticketingJumpPageURL:url('v2-dbox')};
  const response=listing([first]);
  const variant=response.theaterShowtimes.theaters[0].variants[0];variant.filmFormatHeader='Premium Format';
  variant.amenityGroups[0].amenities=[{name:'Cinemark XD'}];
  variant.amenityGroups.push({...variant.amenityGroups[0],amenities:[{name:'Cinemark XD'},{name:'D-Box'}],showtimes:[second]});
  assert.deepEqual(parseListings(response,movieId,date).theaters[0].shows.map(s=>s.format),['XD','D-Box']);
});
test('seat pricing uses adult base price and never counts explicit blocked positions as booked',()=>{
  const s=countSeats(raw(),'abcde');assert.equal(s.status,'verified');assert.equal(s.booked,1);assert.equal(s.blocked,1);assert.equal(s.grossCents,2165);assert.equal(s.capacity,3);
  assert.throws(()=>countSeats(raw(),'other'));assert.throws(()=>countSeats(raw([seat(1),seat(1)]),'abcde'));
  assert.throws(()=>countSeats(raw([seat(1,'UNKNOWN')]),'abcde'));
});
test('missing provider totals are counted from a self-consistent map and labelled map-only',()=>{
  const b=raw();delete b.totalSeatCount;delete b.totalAvailableSeatCount;
  const s=countSeats(b,'abcde');assert.equal(s.status,'map-only');assert.equal(s.booked,1);assert.equal(s.capacity,3);assert.equal(s.available,1);assert.equal(s.blocked,1);assert.equal(s.grossCents,2165);assert.equal(s.rawMap.reserved,1);
  assert.ok(s.warnings[0].includes('no usable seat totals'));
  const broken=raw();broken.totalSeatCount=2;broken.totalAvailableSeatCount=5;assert.equal(countSeats(broken,'abcde').status,'map-only','unusable totals are treated like missing ones');
  b.totalSeatCount=2;b.totalAvailableSeatCount=1;
  const reconciled=countSeats(b,'abcde');assert.equal(reconciled.capacity,2);assert.equal(reconciled.status,'verified');
});
test('ambiguous prices remain unknown, wheelchair/companion counts included',()=>{
  const b=raw([seat(1,'R','wheelchair'),seat(2,'R','companion')]);
  b.areas[0].ticketInfo.push({desc:'Regular',price:'30.00',admissionsPerTicket:1});
  const s=countSeats(b,'abcde');assert.equal(s.booked,2);assert.equal(s.grossCents,null);assert.equal(s.groups.wheelchair.booked,1);
});
test('soldout recovery is exact-movie/date/hash/time only and persists prior capacity',()=>{
  const identity={movieId,date,theaterId:'abcde',hash:'v2-one',localDateTime:date+'T17:00:00-06:00'};
  const previous={movieId,date,records:[{...identity,...countSeats(raw(),'abcde'),checkedAt:'2026-12-18T00:00:00Z'}]};
  const estimate=soldOutFallback(previous,identity);assert.equal(estimate.booked,2);assert.equal(estimate.grossCents,4330);
  assert.equal(soldOutFallback(previous,{...identity,movieId:'999'}),null);assert.equal(soldOutFallback(previous,{...identity,date:'2026-12-24'}),null);
  assert.equal(soldOutFallback(previous,{...identity,hash:'v2-two'}),null);
  assert.equal(soldOutFallback({...previous,records:[{...identity,...estimate}]},identity).booked,2);
});
test('source client stops on restriction and rejects arbitrary destinations',async()=>{
  let calls=0;const get=sourceClient({now:()=>0,pause:async()=>{},fetchImpl:async()=>{calls++;return {status:429};}});
  await assert.rejects(get('https://www.fandango.com/napi/test'),Restricted);
  await assert.rejects(get('https://www.fandango.com/napi/test'),Restricted);assert.equal(calls,1);
  await assert.rejects(get('https://evil.test/napi/test'),/Unapproved/);
});
test('engine resume skips finished queries, requests both calendar dates and retries failed maps once',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot',includeNextDay:true});let tick=0;const calls=[];
  const get=async url=>{calls.push(url);return {body:url.includes('seatMap')?raw():listing()};};
  const first=await scan(c,{get,save:async()=>{tick+=100;},now:()=>tick,budgetMs:25050});
  assert.equal(first.complete,false);assert.equal(c.cursor,1);
  const second=await scan(c,{get,save:async()=>{},now:()=>tick,budgetMs:100000});
  assert.equal(second.complete,true);assert.equal(second.data.records.length,1);
  assert.equal(calls.filter(u=>u.includes('theaterShowtime')).length,2);
  assert.equal(second.data.records[0].movieId,movieId);
});
test('failed discovery cannot publish an incomplete sweep as a completed report',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'showtimes',scope:'pilot'});
  await assert.rejects(scan(c,{get:async()=>({error:'HTTP 500'}),save:async()=>{}}),/discovery requests failed/);
  assert.equal(c.discoveryRetried,true);assert.equal(c.stage,'discovery');
});
test('a new manual resume retries only failed discovery tasks instead of staying stuck',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'showtimes',scope:'pilot'});
  await assert.rejects(scan(c,{get:async()=>({error:'HTTP 500'}),save:async()=>{}}));
  const before=c.cursor;resumeFailedDiscovery(c);
  const out=await scan(c,{get:async()=>({body:listing()}),save:async()=>{}});
  assert.equal(out.complete,true);assert.equal(c.cursor,before+1);
});
test('default makes one cinema-day query and retains returned next-day 2:30 AM shows',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'showtimes',scope:'pilot'});const urls=[];
  const out=await scan(c,{save:async()=>{},get:async u=>{urls.push(u);return {body:listing([{id:'overnight',type:'available',dateLocal:'2026-12-24T02:30:00-06:00',ticketingJumpPageURL:url()}])};}});
  assert.equal(urls.length,1);assert.ok(urls[0].includes('/2026-12-23?'));
  assert.equal(out.data.theaters[0].shows[0].localDateTime,'2026-12-24T02:30:00-06:00');
  assert.equal(out.data.coverage.queryPolicy,'cinema-day');
});
test('legacy extended checkpoint migration keeps selected-day progress without fetching next date again',()=>{
  const c=newCheckpoint({movieId,date,zips:['75270','10001'],mode:'seats',scope:'pilot',includeNextDay:true});
  delete c.queryPolicy;c.cursor=3;c.discoveryErrors=[{zip:'75270',day:'2026-12-24',page:1}];
  setQueryPolicy(c,false);
  assert.equal(c.cursor,2);assert.equal(c.queue.length,2);assert.equal(c.earlierExtraDateQueries,1);
  assert.equal(c.discoveryErrors.length,0);assert.ok(c.queue.every(q=>q.day===date));
  assert.throws(()=>setQueryPolicy(c,true),/resume=false/);
});
test('verified history survives intervening unknown maps, without cross-movie leakage',()=>{
  const identity={movieId,date,theaterId:'abcde',hash:'v2-one',localDateTime:date+'T17:00:00-06:00',checkedAt:'2026-12-18T00:00:00Z'};
  const history=mergeHistory(null,{movieId,date,records:[{...identity,...countSeats(raw(),'abcde')}]});
  const next=mergeHistory(history,{movieId,date,records:[{...identity,status:'unknown',reason:'HTTP 500'}]});
  assert.equal(soldOutFallback(next,identity).booked,2);
  assert.throws(()=>mergeHistory(history,{movieId:'999',date,records:[]}),/mismatch/);
});
test('failed maps get one bounded second pass and source errors never fabricate soldout',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let count=0;
  const result=await scan(c,{save:async()=>{},get:async url=>url.includes('seatMap')?(++count===1?{error:'HTTP 500'}:{body:raw()}):{body:listing()}});
  assert.equal(count,2);assert.equal(result.data.records[0].status,'verified');
});
test('general-admission map gets exactly one delayed retry after the full first pass',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let calls=0,elapsed=0;const waits=[];
  const result=await scan(c,{now:()=>elapsed,retryDelayMs:30000,pause:async ms=>{waits.push(ms);elapsed+=ms;},save:async()=>{},get:async url=>url.includes('seatMap')?(++calls===1?{error:'general-admission'}:{body:raw()}):{body:listing()}});
  assert.equal(calls,2);assert.deepEqual(waits,[30000]);assert.equal(result.data.records[0].status,'verified');
  assert.equal(result.data.coverage.mapRetries,1);assert.equal(result.data.coverage.recoveredMaps,1);
  assert.equal(retryableSeatRecord({status:'unknown',reason:'general-admission'}),true);
  assert.equal(retryableSeatRecord({status:'unknown',reason:'sold-out'}),false);
  assert.equal(retryableSeatRecord({status:'unknown',reason:'no-seat-map-hash'}),false);
});
test('retry wait and one retry survive a paused checkpoint',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let calls=0,elapsed=0,waits=0;
  const options={now:()=>elapsed,retryDelayMs:30000,pause:async ms=>{waits++;elapsed+=ms;},save:async()=>{},get:async url=>url.includes('seatMap')?(++calls===1?{error:'general-admission'}:{body:raw()}):{body:listing()}};
  const first=await scan(c,{...options,budgetMs:50000});assert.equal(first.complete,false);assert.equal(c.stage,'retry');assert.equal(c.retryCursor,0);assert.equal(waits,0);
  const second=await scan(c,{...options,budgetMs:100000});assert.equal(second.complete,true);assert.equal(waits,1);assert.equal(calls,2);assert.equal(c.retryCursor,1);
});
test('transient retry failure does not erase first-pass map evidence',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let calls=0;
  const invalid=raw();invalid.totalSeatCount=20;invalid.totalAvailableSeatCount=10;
  const result=await scan(c,{save:async()=>{},get:async url=>url.includes('seatMap')?(++calls===1?{body:invalid}:{error:'HTTP 500'}):{body:listing()}});
  assert.equal(calls,3,'first pass, second attempt and third attempt');assert.equal(result.data.records[0].status,'unknown');assert.equal(result.data.records[0].reason,'counting-discrepancy');
  assert.equal(result.data.records[0].retryReason,'HTTP 500');assert.equal(result.data.records[0].rawMap.positions,3);
  assert.equal(result.data.coverage.recoveredMaps,0);assert.equal(result.data.coverage.finalMapRetries,1);assert.equal(result.data.coverage.finalRecoveredMaps,0);
});
test('maps still failing after the second attempt get a third attempt after another wait',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let calls=0,elapsed=0;const waits=[];
  const result=await scan(c,{now:()=>elapsed,retryDelayMs:30000,pause:async ms=>{waits.push(ms);elapsed+=ms;},save:async()=>{},get:async url=>url.includes('seatMap')?(++calls<3?{error:'HTTP 500'}:{body:raw()}):{body:listing()}});
  assert.equal(calls,3);assert.deepEqual(waits,[30000,30000]);assert.equal(result.data.records[0].status,'verified');
  assert.equal(result.data.coverage.mapRetries,1);assert.equal(result.data.coverage.recoveredMaps,0);
  assert.equal(result.data.coverage.finalMapRetries,1);assert.equal(result.data.coverage.finalRecoveredMaps,1);
});
test('general admission is not given a third attempt',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let calls=0;const waits=[];
  const result=await scan(c,{retryDelayMs:30000,pause:async ms=>{waits.push(ms);},save:async()=>{},get:async url=>url.includes('seatMap')?(++calls,{error:'general-admission'}):{body:listing()}});
  assert.equal(calls,2);assert.deepEqual(waits,[30000]);assert.equal(result.data.records[0].reason,'general-admission');
  assert.equal(result.data.coverage.finalMapRetries,0);
  assert.equal(finalRetryableSeatRecord({status:'unknown',reason:'general-admission'}),false);
  assert.equal(finalRetryableSeatRecord({status:'unknown',reason:'HTTP 500'}),true);
  assert.equal(finalRetryableSeatRecord({status:'unknown',reason:'counting-discrepancy'}),true);
  assert.equal(finalRetryableSeatRecord({status:'unknown',reason:'sold-out'}),false);
  assert.equal(finalRetryableSeatRecord({status:'verified'}),false);
});
test('third attempt survives a paused checkpoint and a legacy retry-stage checkpoint',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let calls=0,elapsed=0,waits=0;
  const options={now:()=>elapsed,retryDelayMs:30000,pause:async ms=>{waits++;elapsed+=ms;},save:async()=>{},get:async url=>url.includes('seatMap')?(++calls<3?{error:'HTTP 500'}:{body:raw()}):{body:listing()}};
  const first=await scan(c,{...options,budgetMs:80000});assert.equal(first.complete,false);assert.equal(c.stage,'final-retry');assert.equal(c.finalRetryCursor,0);
  const second=await scan(c,{...options,budgetMs:100000});assert.equal(second.complete,true);assert.equal(calls,3);assert.equal(waits,2);assert.equal(second.data.records[0].status,'verified');
  const legacy=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});
  for(const key of ['finalRetryCursor','finalRetryIndices','finalRetryWaited','finalRetryRecovered'])delete legacy[key];
  let legacyCalls=0;const r=await scan(legacy,{save:async()=>{},get:async url=>url.includes('seatMap')?(++legacyCalls<3?{error:'HTTP 502'}:{body:raw()}):{body:listing()}});
  assert.equal(r.complete,true);assert.equal(legacyCalls,3);assert.equal(r.data.records[0].status,'verified');
});
test('2,000-map batches have no small-show cap and keep exact identity',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});
  c.stage='seats';c.cursor=c.queue.length;
  c.theaters=[{id:'abcde',name:'Example',state:'TX',shows:Array.from({length:2000},(_,i)=>({id:`v2-${i}`,hash:`v2-${i}`,localDateTime:date+'T17:00:00-06:00'}))}];
  let calls=0;
  const r=await scan(c,{now:()=>0,save:async()=>{},get:async()=>{calls++;return {body:raw()};}});
  assert.equal(r.complete,true);assert.equal(calls,2000);assert.equal(r.data.records.length,2000);
  assert.equal(new Set(r.data.records.map(r=>r.showId)).size,2000);
  assert.ok(r.data.records.every(r=>r.movieId===movieId&&r.date===date));
});
test('reports escape source text, neutralize CSV formulas, and exclude unknowns from totals',()=>{
  const d={movieId,date,scope:'pilot',mode:'seats',checkedAt:'2026-12-18T01:00:00Z',theaters:[{id:'abcde',name:'<script>alert(1)</script>',state:'TX',city:'=SUM(1)',chain:'AMC',shows:[{id:'one',localDateTime:date+'T17:00:00-06:00',bookingUrl:url()}]}],records:[{theaterId:'abcde',showId:'one',status:'unknown'}]};
  const r=reports(d);assert.equal(r.summary.booked,null);assert.equal(r.summary.grossCents,null);assert.equal(r.summary.unknownMaps,1);
  assert.ok(r.html.includes('&lt;script&gt;'));assert.ok(r.csv.includes("'=SUM(1)"));assert.ok(!r.html.includes('<script>alert(1)</script>'));
  assert.equal(money(100039),'$1,000');assert.equal(money(100040),'$1,001');
  assert.equal(totals({...d,mode:'showtimes',records:[]}).unknownMaps,null);
});
test('Actions report and CSV carry each show format and a per-format breakdown',()=>{
  const shows=[['a','Dolby Cinema'],['b','4DX'],['c','ScreenX'],['d','Standard'],['e','Dolby Cinema']].map(([id,format],i)=>({id,format,localDateTime:date+`T1${i}:00:00-06:00`,bookingUrl:url('v2-'+id)}));
  const d={movieId,date,scope:'pilot',mode:'seats',checkedAt:'2026-12-18T01:00:00Z',theaters:[{id:'abcde',name:'AMC Example',state:'TX',city:'Dallas',chain:'AMC',shows}],records:[
    {theaterId:'abcde',showId:'a',status:'verified',capacity:100,booked:40,grossCents:80000},{theaterId:'abcde',showId:'e',status:'verified',capacity:100,booked:10,grossCents:null},
    {theaterId:'abcde',showId:'b',status:'verified',capacity:50,booked:5,grossCents:10000},{theaterId:'abcde',showId:'c',status:'unknown',reason:'HTTP 500'},{theaterId:'abcde',showId:'d',status:'verified',capacity:200,booked:20,grossCents:30000}]};
  const groups=formatTotals(d),dolby=groups.find(g=>g.name==='Dolby Cinema'),screenx=groups.find(g=>g.name==='ScreenX');
  assert.deepEqual(groups.map(g=>g.name),['Dolby Cinema','Standard','4DX','ScreenX']);
  assert.equal(dolby.shows,2);assert.equal(dolby.booked,50);assert.equal(dolby.capacity,200);assert.equal(dolby.grossCents,80000);assert.equal(dolby.occupancy,25);
  assert.equal(screenx.shows,1);assert.equal(screenx.booked,null);assert.equal(screenx.grossCents,null);
  assert.equal(groups.reduce((n,g)=>n+g.shows,0),5);
  const r=reports(d),[header,first]=r.csv.split('\r\n');
  assert.ok(header.includes('"Showtime (local)","Format","Screen","Status"'));assert.ok(first.includes('"Dolby Cinema","","verified"'),'no screen saved on this record');
  assert.ok(r.html.includes('<h2>Format breakdown</h2>'));assert.ok(r.html.includes('<td>4DX</td>'));assert.ok(r.html.includes("querySelectorAll('#shows tbody tr')"));
});
test('theatre-system errors get one more try after a longer wait; other failures do not',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let calls=0,elapsed=0;const waits=[];
  const result=await scan(c,{now:()=>elapsed,retryDelayMs:30000,systemRetryDelayMs:120000,pause:async ms=>{waits.push(ms);elapsed+=ms;},save:async()=>{},get:async url=>url.includes('seatMap')?(++calls<4?{error:'theatre-system-error'}:{body:raw()}):{body:listing()}});
  assert.equal(calls,4,'first pass, second, third, then the theatre-system retry');assert.deepEqual(waits,[30000,30000,120000]);
  assert.equal(result.data.records[0].status,'verified');
  assert.equal(result.data.coverage.systemMapRetries,1);assert.equal(result.data.coverage.systemRecoveredMaps,1);assert.equal(result.data.coverage.systemRetrySkipped,0);
  const other=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let otherCalls=0;
  const plain=await scan(other,{save:async()=>{},get:async url=>url.includes('seatMap')?(++otherCalls,{error:'HTTP 500'}):{body:listing()}});
  assert.equal(otherCalls,3);assert.equal(plain.data.coverage.systemMapRetries,0);
});
test('without enough time left the theatre-system retry is skipped, not a reason to pause the scan',async()=>{
  const c=newCheckpoint({movieId,date,zips:['75270'],mode:'seats',scope:'pilot'});let elapsed=0,calls=0;
  const result=await scan(c,{now:()=>elapsed,budgetMs:150000,retryDelayMs:30000,systemRetryDelayMs:120000,pause:async ms=>{elapsed+=ms;},save:async()=>{},get:async url=>url.includes('seatMap')?(++calls,{error:'theatre-system-error'}):{body:listing()}});
  assert.equal(result.complete,true);assert.equal(calls,3);assert.equal(result.data.coverage.systemRetrySkipped,1);
  assert.equal(result.data.records[0].reason,'theatre-system-error','left for recheck_unresolved');
});

test('tickets that all share one name are priced at the full-price (highest) rate',()=>{
  const seats=[seat(1,'R'),seat(2),seat(3)];
  const map=tickets=>({tmsId:'AAOPP',totalSeatCount:3,totalAvailableSeatCount:2,seats,areas:[{id:'1',code:'reserved1',ticketInfo:tickets}]});
  const shared=countSeats(map([{desc:'Gen Adm: Special Event',price:'16.28',admissionsPerTicket:1},{desc:'Gen Adm: Special Event',price:'13.02',admissionsPerTicket:1}]),'aaopp');
  assert.equal(shared.priceCents,1628);assert.equal(shared.grossCents,1628);
  const mixed=countSeats(map([{desc:'Matinee',price:'16.28',admissionsPerTicket:1},{desc:'Child',price:'13.02',admissionsPerTicket:1}]),'aaopp');
  assert.equal(mixed.priceCents,null,'differently named tickets with no adult label stay unpriced');
});
