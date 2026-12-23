import {reconcileRecord} from '../src/seat-policy.mjs';
import {legacyFormat} from './legacy-formats.mjs';
export const MAX_JSON=20*1024*1024;
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const integer=n=>Number.isSafeInteger(n)&&n>=0;
export const dollars=c=>c===null||c===undefined?'Unknown':'$'+(Math.floor(c/100)+(c%100>=40?1:0)).toLocaleString('en-US');
export const exactDollars=c=>c===null||c===undefined?'Unknown':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
export function canonicalChain(name){return /\bamc\b/i.test(name)?'AMC':/cinemark/i.test(name)?'Cinemark':/regal/i.test(name)?'Regal':'Independent/Others';}
export function safeBooking(value,movieId){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='tickets.fandango.com'&&!u.username&&!u.password&&u.searchParams.get('mid')===movieId?u.href:null;}catch{return null;}}
export function validateReport(raw){
  if(!raw||raw.version!==1||!/^\d{1,9}$/.test(raw.movieId)||!/^\d{4}-\d{2}-\d{2}$/.test(raw.date)||!Number.isFinite(Date.parse(raw.checkedAt))||!['seats','showtimes'].includes(raw.mode)||!Array.isArray(raw.theaters)||!Array.isArray(raw.records)||raw.theaters.length>10000||raw.records.length>100000)throw Error('Not a supported movie report. Import the ZIP artifact or its latest.json file.');
  if(!Number.isFinite(Date.parse(raw.date+'T00:00:00Z'))||new Date(raw.date+'T00:00:00Z').toISOString().slice(0,10)!==raw.date)throw Error('Invalid report calendar date');
  const identities=new Set(),times=new Map(),theaterIds=new Set(),recordIds=new Set(),records=new Map();let count=0;
  // A rechecked report keeps its scan time; its rechecked shows carry later check times, up to recheckedAt.
  const rechecked=typeof raw.recheckedAt==='string'&&Number.isFinite(Date.parse(raw.recheckedAt))&&Date.parse(raw.recheckedAt)>=Date.parse(raw.checkedAt)?raw.recheckedAt:null;
  const latestCheck=Date.parse(rechecked??raw.checkedAt);
  const theaters=raw.theaters.map(t=>{
    if(typeof t.id!=='string'||!t.id||typeof t.name!=='string'||!Array.isArray(t.shows)||theaterIds.has(t.id))throw Error('Invalid or duplicate theatre identity');theaterIds.add(t.id);
    return {id:t.id,name:t.name.slice(0,400),city:String(t.city??'').slice(0,200),state:String(t.state??'').slice(0,50),chain:canonicalChain(`${t.chain??''} ${t.name}`),shows:t.shows.map(s=>{
      if(++count>100000||typeof s.id!=='string'||typeof s.localDateTime!=='string'||!Number.isFinite(Date.parse(s.localDateTime))||!/^\d{4}-\d\d-\d\dT/.test(s.localDateTime))throw Error('Invalid show identity or too many shows');
      const key=t.id+':'+s.id;if(identities.has(key))throw Error('Duplicate show identity');identities.add(key);times.set(key,s.localDateTime);
      const sourceFormat=String(s.format??'Standard').slice(0,200);
      return {id:s.id,localDateTime:s.localDateTime,format:legacyFormat(raw.movieId,raw.date,s.id,sourceFormat),bookingStatus:String(s.bookingStatus??'available'),bookingUrl:safeBooking(s.bookingUrl,raw.movieId)};
    })};
  });
  for(const input of raw.records){
    const r=reconcileRecord(input);
    if(r.movieId!==raw.movieId||r.date!==raw.date||typeof r.theaterId!=='string'||typeof r.showId!=='string'||!['verified','provider-reconciled','count-agreement','map-only','drawn-seats','availability-differs','soldout-estimate','unknown'].includes(r.status))throw Error('Record belongs to another movie/date or has an invalid status');
    const key=r.theaterId+':'+r.showId;
    if(!identities.has(key)||recordIds.has(key)||r.localDateTime!==times.get(key)||!Number.isFinite(Date.parse(r.checkedAt))||Date.parse(r.checkedAt)>latestCheck)throw Error('Orphan, duplicate or mismatched seat record');recordIds.add(key);
    if(r.status!=='unknown'&&(!integer(r.capacity)||!r.capacity||r.capacity>10000000||!integer(r.booked)||!integer(r.available)||r.booked+r.available>r.capacity||r.grossCents!==null&&(!integer(r.grossCents)||r.grossCents>10000000000)||r.currency!=='USD'))throw Error('Invalid seat counts or price');
    records.set(key,{status:r.status,checkedAt:r.checkedAt,capacity:r.status==='unknown'?null:r.capacity,booked:r.status==='unknown'?null:r.booked,available:r.status==='unknown'?null:r.available,grossCents:r.status==='unknown'?null:r.grossCents,occupancy:r.status==='unknown'?null:100*r.booked/r.capacity,unmappedCapacity:integer(r.unmappedCapacity)&&r.unmappedCapacity<10000000?r.unmappedCapacity:0,ownerVerified:r.status==='soldout-estimate'&&r.source==='owner-verified',screenConfirmedTime:r.status==='map-only'&&typeof r.screenConfirmedBy==='string'&&typeof r.screenConfirmedTime==='string'&&Number.isFinite(Date.parse(r.screenConfirmedTime))?r.screenConfirmedTime:null,screen:typeof r.screen==='string'&&/^[A-Za-z0-9 _-]{1,16}$/.test(r.screen)?r.screen:null,bookedRaw:r.status!=='unknown'&&integer(r.blockedSeatBase?.booked)&&r.blockedSeatBase.booked>=r.booked&&r.blockedSeatBase.booked<=r.capacity?r.blockedSeatBase.booked:r.status==='unknown'?null:r.booked,blockedRemoved:integer(r.blockedSeatsRemovedCount)&&r.status!=='unknown'?r.blockedSeatsRemovedCount:0,blockedSeats:Array.isArray(r.blockedSeatsRemoved)?r.blockedSeatsRemoved.filter(x=>typeof x==='string').slice(0,200).map(x=>x.slice(0,16)):[],reason:typeof r.reason==='string'?r.reason.slice(0,600):'',warnings:Array.isArray(r.warnings)?r.warnings.filter(w=>typeof w==='string').map(w=>w.slice(0,600)):[]});
  }
  const blockedSuggestions=Array.isArray(raw.blockedSeatSuggestions)?raw.blockedSeatSuggestions.slice(0,500).filter(x=>typeof x?.theaterId==='string'&&typeof x.screen==='string'&&Array.isArray(x.seats)).map(x=>({theaterId:x.theaterId.slice(0,12),theater:String(x.theater??'').slice(0,200),screen:x.screen.slice(0,16),shows:Number.isSafeInteger(x.shows)?x.shows:0,seats:x.seats.filter(y=>typeof y==='string').slice(0,20).map(y=>y.slice(0,16)),confirmed:x.confirmed===true})):[];
  return {blockedSuggestions,recheckedAt:rechecked,movieId:raw.movieId,movieTitle:typeof raw.movieTitle==='string'?raw.movieTitle.slice(0,80):'',date:raw.date,mode:raw.mode,demo:raw.demo===true,checkedAt:raw.checkedAt,startedAt:raw.startedAt,scope:String(raw.scope??''),coverage:raw.coverage??{},theaters,records,raw};
}
export function makeRows(report){return report.theaters.flatMap(t=>t.shows.map(s=>({theater:t,show:s,record:report.records.get(t.id+':'+s.id)})));}
export function summarize(rows){
  const known=rows.filter(x=>x.record&&x.record.status!=='unknown'),priced=known.filter(x=>x.record.grossCents!==null);
  const capacity=known.reduce((n,x)=>n+x.record.capacity,0),booked=known.reduce((n,x)=>n+x.record.booked,0);
  return {theaters:new Set(rows.map(x=>x.theater.id)).size,shows:rows.length,known:known.length,unknown:rows.length-known.length,capacity,booked:known.length?booked:null,available:known.length?known.reduce((n,x)=>n+x.record.available,0):null,occupancy:capacity?booked/capacity*100:null,grossCents:priced.length?priced.reduce((n,x)=>n+x.record.grossCents,0):null,unpriced:known.length-priced.length,flagged:known.filter(x=>x.record.status!=='verified').length,countAgreement:known.filter(x=>x.record.status==='count-agreement').length,unmappedCapacity:known.reduce((n,x)=>n+(x.record.unmappedCapacity??0),0),bookedRaw:known.length?known.reduce((n,x)=>n+(x.record.bookedRaw??x.record.booked),0):null,blockedRemoved:known.reduce((n,x)=>n+(x.record.blockedRemoved??0),0)};
}
export function groupRows(rows,key){const map=new Map();for(const row of rows){const k=key(row);if(!map.has(k))map.set(k,[]);map.get(k).push(row);}return [...map].map(([name,rows])=>({name,rows,...summarize(rows)}));}
// Average ticket price: gross of counted, priced shows divided by their tickets. Null when there are none.
export function atpCents(rows){let gross=0,tickets=0;for(const {record:r} of rows){if(!r||r.status==='unknown'||r.grossCents===null||!(r.booked>0))continue;gross+=r.grossCents;tickets+=r.booked;}return tickets?Math.round(gross/tickets):null;}
export function formatGroups(rows){return groupRows(rows,r=>r.show.format.trim()||'Unspecified').sort((a,b)=>(b.grossCents??-1)-(a.grossCents??-1)||a.name.localeCompare(b.name));}
export function warningGroups(rows){
  // A map-only show confirmed by a verified show on the same screen needs no check unless it is unpriced.
  const affected=rows.filter(({record:r})=>r?.ownerVerified?false:r?.screenConfirmedTime?r.grossCents===null:r&&r.status!=='verified'||r?.warnings?.length||r&&r.status!=='unknown'&&r.grossCents===null);
  return groupRows(affected,r=>r.theater.id).map(group=>({
    ...group,theater:group.rows[0].theater,
    issues:group.rows.map(({show,record})=>({show,status:record?.status??'unknown',reason:record?.reason??'',warnings:record?.warnings??[],unpriced:record?.status!=='unknown'&&record?.grossCents===null,unmappedCapacity:record?.unmappedCapacity??0}))
  })).sort((a,b)=>a.theater.state.localeCompare(b.theater.state)||a.theater.name.localeCompare(b.theater.name));
}
export function toCSV(rows){
  const cell=v=>'"'+(/^[=+\-@\r\t]/.test(String(v??''))?"'":'')+String(v??'').replaceAll('"','""')+'"';
  return [['State','City','Theatre','Chain','Showtime (theatre local)','Booked/held','Capacity','Available','Occupancy %','Estimated gross USD','Status','Checked at'],...rows.map(({theater:t,show:s,record:r})=>[t.state,t.city,t.name,t.chain,s.localDateTime,r?.booked,r?.capacity,r?.available,r?.capacity?(100*r.booked/r.capacity).toFixed(1):null,r?.grossCents===undefined||r.grossCents===null?null:(r.grossCents/100).toFixed(2),r?.status??'not-requested',r?.checkedAt])].map(r=>r.map(cell).join(',')).join('\r\n');
}
export function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let n=0;n<8;n++)c=c&1?(c>>>1)^0xedb88320:c>>>1;}return (c^0xffffffff)>>>0;}
export async function jsonFromZip(buffer){
  if(buffer.byteLength>50*1024*1024)throw Error('ZIP is too large (maximum 50 MB).');
  const view=new DataView(buffer),bytes=new Uint8Array(buffer);let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===bytes.length){end=i;break;}
  if(end<0)throw Error('Invalid ZIP archive. You can extract it and import latest.json instead.');
  const count=view.getUint16(end+10,true),size=view.getUint32(end+12,true),offset=view.getUint32(end+16,true);
  if(view.getUint16(end+4,true)||view.getUint16(end+6,true)||view.getUint16(end+8,true)!==count||count>1000||offset+size>end)throw Error('Unsupported multi-part or oversized ZIP.');
  let p=offset;const matches=[];
  for(let i=0;i<count;i++){
    if(p+46>offset+size||view.getUint32(p,true)!==0x02014b50)throw Error('Invalid ZIP directory');
    const len=view.getUint16(p+28,true),extra=view.getUint16(p+30,true),comment=view.getUint16(p+32,true);
    if(p+46+len+extra+comment>offset+size)throw Error('Truncated ZIP directory');
    const name=new TextDecoder().decode(bytes.subarray(p+46,p+46+len));
    if(name==='latest.json'||name.endsWith('/latest.json'))matches.push({flags:view.getUint16(p+8,true),method:view.getUint16(p+10,true),crc:view.getUint32(p+16,true),compressed:view.getUint32(p+20,true),size:view.getUint32(p+24,true),local:view.getUint32(p+42,true)});
    p+=46+len+extra+comment;
  }
  if(matches.length!==1)throw Error('ZIP must contain exactly one latest.json. Import each movie/date ZIP separately.');
  const m=matches[0];if(m.flags&1||![0,8].includes(m.method)||m.size>MAX_JSON||m.compressed>50*1024*1024||m.local+30>offset)throw Error('Encrypted, oversized or unsupported ZIP. Extract latest.json manually.');
  if(view.getUint32(m.local,true)!==0x04034b50)throw Error('Invalid local ZIP header');
  const start=m.local+30+view.getUint16(m.local+26,true)+view.getUint16(m.local+28,true);
  if(start+m.compressed>offset)throw Error('Truncated ZIP data');
  let data=bytes.subarray(start,start+m.compressed);
  if(m.method===8){
    let stream;try{stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch{throw Error('This browser cannot unpack ZIPs. Use current Chrome/Edge, or extract and import latest.json.');}
    const reader=stream.getReader(),chunks=[];let total=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_JSON||total>m.size){await reader.cancel();throw Error('ZIP expansion exceeds its declared size');}chunks.push(value);}}finally{reader.releaseLock();}
    data=new Uint8Array(total);let at=0;for(const chunk of chunks){data.set(chunk,at);at+=chunk.length;}
  }
  if(data.length!==m.size||crc32(data)!==m.crc)throw Error('ZIP data is damaged (size/checksum mismatch).');
  return new TextDecoder('utf-8',{fatal:true}).decode(data);
}
// Earlier scans of the same movie/date/scope/mode, newest first. One option per source check time:
// a rebuilt (recalculated) copy of a scan replaces that scan, because it uses newer counting rules.
export function comparisonCandidates(active,activeKey,options){
  const before=Date.parse(active.checkedAt),best=new Map();
  for(const option of options){
    if(option.key===activeKey||option.movieId!==active.movieId||option.date!==active.date||option.scope!==active.scope||option.mode!==active.mode)continue;
    const at=Date.parse(option.checkedAt);if(!Number.isFinite(at)||at>=before)continue;
    const current=best.get(option.checkedAt);
    if(!current||Date.parse(option.eventAt??option.checkedAt)>Date.parse(current.eventAt??current.checkedAt))best.set(option.checkedAt,option);
  }
  return [...best.values()].sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
}
// Change in booked/held seats and gross between an earlier report and the current rows.
// Only shows with known counts in BOTH scans are compared, so unknown maps never look like sales or drops.
export function salesGrowth(rows,previous){
  const before=new Map(makeRows(previous).map(row=>[row.theater.id+':'+row.show.id,row]));
  const current=new Set(rows.map(row=>row.theater.id+':'+row.show.id)),theatres=new Set(rows.map(row=>row.theater.id));
  const compared=[],added=[],unknownShows=[];let newShows=0,notComparable=0;
  for(const row of rows){
    const prior=before.get(row.theater.id+':'+row.show.id);
    if(!prior){newShows++;added.push(row);continue;}
    const a=prior.record,b=row.record;
    if(!a||!b||a.status==='unknown'||b.status==='unknown'){notComparable++;unknownShows.push({...row,before:a});continue;}
    const priced=a.grossCents!==null&&b.grossCents!==null;
    compared.push({...row,bookedBefore:a.booked,bookedNow:b.booked,bookedChange:b.booked-a.booked,grossChange:priced?b.grossCents-a.grossCents:null});
  }
  const total=items=>{const priced=items.filter(x=>x.grossChange!==null);return {shows:items.length,bookedBefore:items.reduce((n,x)=>n+x.bookedBefore,0),bookedNow:items.reduce((n,x)=>n+x.bookedNow,0),bookedChange:items.reduce((n,x)=>n+x.bookedChange,0),grossChange:priced.length?priced.reduce((n,x)=>n+x.grossChange,0):null,unpriced:items.length-priced.length};};
  const group=key=>{const map=new Map();for(const item of compared){const k=key(item);if(!map.has(k))map.set(k,[]);map.get(k).push(item);}return [...map].map(([name,items])=>({name,theater:items[0].theater,...total(items)})).sort((a,b)=>b.bookedChange-a.bookedChange||(b.grossChange??-Infinity)-(a.grossChange??-Infinity)||a.name.localeCompare(b.name));};
  // Per-show lists back the clickable growth figures; the counts stay as before.
  const removed=[...before.values()].filter(row=>theatres.has(row.theater.id)&&!current.has(row.theater.id+':'+row.show.id));
  return {previousCheckedAt:previous.checkedAt,total:total(compared),theatres:group(x=>x.theater.id),formats:group(x=>x.show.format.trim()||'Unspecified'),newShows,notComparable,
    removedShows:removed.length,shows:compared,added,removed,unknownShows};
}
