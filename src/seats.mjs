import {COUNTING_VERSION,reconcileRecord} from './seat-policy.mjs';
const int=n=>Number.isSafeInteger(n)&&n>=0;
const reserved=['R'],available=['A','H'],blocked=['O','X'];
const SEAT_LABEL=/^[A-Za-z0-9 ._-]{1,16}$/,SCREEN=/^[A-Za-z0-9 _-]{1,16}$/;
// Fandango's auditorium number for the show (the screen). Absent or malformed -> null, never guessed.
export function screenOf(raw){const v=raw?.auditoriumId;return Number.isSafeInteger(v)&&v>=0?String(v):typeof v==='string'&&SCREEN.test(v.trim())?v.trim():null;}
function price(area){
  const tickets=(area?.ticketInfo??[]).filter(t=>t.admissionsPerTicket===1&&!t.isFanSeat&&/^\d+(?:\.\d{1,2})?$/.test(String(t.price)));
  const adult=tickets.filter(t=>/\b(adult|general(?: admission)?|regular|admit one)\b/i.test(t.desc??''));
  const pool=adult.length?adult:tickets,rates=[...new Set(pool.map(t=>Math.round(Number(t.price)*100)))];
  // Some theatres list every ticket under one shared name (e.g. two "Gen Adm: Special Event" tickets at $16.28 and
  // $13.02): the higher one is the full-price ticket, the lower a child/senior rate. Only when every candidate ticket
  // has the same name; differently named tickets with no adult label stay unpriced.
  const sameName=rates.length>1&&new Set(pool.map(t=>String(t.desc??'').trim().toLowerCase())).size===1&&String(pool[0].desc??'').trim();
  const rate=rates.length===1?rates[0]:sameName?Math.max(...rates):null;
  return int(rate)&&rate<=100000?rate:null;
}
export function countSeats(raw,theaterId){
  if(String(raw?.tmsId).toLowerCase()!==theaterId.toLowerCase()||!Array.isArray(raw?.seats)||!raw.seats.length)throw Error('Seat-map identity or inventory missing');
  const positions=new Set(),groups={},reservedSeats=[];let open=0,booked=0,nonSale=0,gross=0,priced=0,labelled=true;const rates=new Set();
  for(const s of raw.seats){
    if(!int(s.row)||!int(s.column)||typeof s.type!=='string'||![...available,...reserved,...blocked].includes(s.status))throw Error('Unknown seat geometry/status');
    const key=`${s.row}:${s.column}`;if(positions.has(key))throw Error('Duplicate seat position');positions.add(key);
    const type=/wheelchair/i.test(s.type)?'wheelchair':/companion/i.test(s.type)?'companion':'standard';
    const g=groups[type]??={total:0,available:0,booked:0,blocked:0};g.total++;
    if(available.includes(s.status)){open++;g.available++;}else if(blocked.includes(s.status)){nonSale++;g.blocked++;}else{booked++;g.booked++;}
    if(!blocked.includes(s.status)){
      const matches=(raw.areas??[]).filter(a=>s.areaId&&String(a.id)===String(s.areaId)||s.areaCode&&a.code===s.areaCode);
      const values=[...new Set(matches.map(price))];const p=values.length===1?values[0]:null;
      rates.add(p);if(reserved.includes(s.status)&&p!==null){gross+=p;priced++;}
      // Exact R seat identities: [label, priceCents|null, row, column]. Used only by the owner's blocked-seats list.
      if(reserved.includes(s.status)){if(typeof s.id==='string'&&SEAT_LABEL.test(s.id))reservedSeats.push([s.id,p,s.row,s.column]);else labelled=false;}
    }
  }
  const mappedTotal=positions.size,reportedTotal=raw.totalSeatCount,reportedAvailable=raw.totalAvailableSeatCount;
  const providerValid=int(reportedTotal)&&reportedTotal>0&&int(reportedAvailable)&&reportedAvailable<=reportedTotal;
  return reconcileRecord({status:'map-derived',capacity:mappedTotal,available:open,booked,blocked:nonSale,mappedTotal,reportedTotal:providerValid?reportedTotal:null,reportedAvailable:providerValid?reportedAvailable:null,groups,priceCents:rates.size===1&&![...rates].includes(null)?[...rates][0]:null,grossCents:priced===booked?gross:null,currency:'USD',screen:screenOf(raw),reservedSeats:labelled&&new Set(reservedSeats.map(x=>x[0])).size===reservedSeats.length?reservedSeats:null});
}
export function soldOutFallback(previous,identity){
  if(!previous||previous.movieId!==identity.movieId||previous.date!==identity.date)return null;
  const found=previous.records?.find(r=>r.theaterId===identity.theaterId&&r.hash===identity.hash&&r.localDateTime===identity.localDateTime);
  const old=found?reconcileRecord(found):null;
  if(!old||!['verified','provider-reconciled','soldout-estimate'].includes(old.status)||!int(old.capacity)||!old.capacity||!int(old.blocked)||old.blocked>old.capacity)return null;
  const sellable=old.capacity-old.blocked;
  return {countingVersion:COUNTING_VERSION,status:'soldout-estimate',capacity:old.capacity,booked:sellable,available:0,blocked:old.blocked,occupancy:sellable/old.capacity*100,priceCents:old.priceCents,grossCents:int(old.priceCents)?sellable*old.priceCents:null,currency:'USD',basisCheckedAt:old.basisCheckedAt??old.checkedAt,screen:typeof old.screen==='string'?old.screen:null,warnings:['Sold-out confirmation with prior exact-show provider capacity; reserved/held estimate, not confirmed ticket sales']};
}
export function mergeHistory(history,data){
  if(history&&(history.movieId!==data.movieId||history.date!==data.date))throw Error('History movie/date mismatch');
  const rows=new Map();
  for(const source of [...(history?.records??[]),...data.records]){
    const r=reconcileRecord(source);
    if(r.movieId!==data.movieId||r.date!==data.date)throw Error('Record history scope mismatch');
    if(!['verified','provider-reconciled','soldout-estimate'].includes(r.status))continue;
    const key=`${r.theaterId}:${r.hash}:${r.localDateTime}`,old=rows.get(key);
    if(!old||Date.parse(r.checkedAt)>=Date.parse(old.checkedAt))rows.set(key,r);
  }
  return {movieId:data.movieId,date:data.date,records:[...rows.values()]};
}
