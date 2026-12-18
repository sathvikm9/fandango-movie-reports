const int=n=>Number.isSafeInteger(n)&&n>=0;
const reserved=['R'],available=['A','H'],blocked=['O','X'];
function price(area){
  const tickets=(area?.ticketInfo??[]).filter(t=>t.admissionsPerTicket===1&&!t.isFanSeat&&/^\d+(?:\.\d{1,2})?$/.test(String(t.price)));
  const adult=tickets.filter(t=>/\b(adult|general(?: admission)?|regular|admit one)\b/i.test(t.desc??''));
  const rates=[...new Set((adult.length?adult:tickets).map(t=>Math.round(Number(t.price)*100)))];
  return rates.length===1&&int(rates[0])&&rates[0]<=100000?rates[0]:null;
}
export function countSeats(raw,theaterId){
  if(String(raw?.tmsId).toLowerCase()!==theaterId.toLowerCase()||!Array.isArray(raw?.seats)||!raw.seats.length)throw Error('Seat-map identity or inventory missing');
  const positions=new Set(),groups={};let open=0,booked=0,nonSale=0,gross=0,priced=0;const rates=new Set();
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
    }
  }
  const mappedTotal=positions.size,reportedTotal=raw.totalSeatCount,reportedAvailable=raw.totalAvailableSeatCount;
  const providerValid=int(reportedTotal)&&reportedTotal>0&&int(reportedAvailable)&&reportedAvailable<=reportedTotal;
  const exact=providerValid&&reportedTotal===mappedTotal&&reportedAvailable===open;
  // Only reconcile a capacity difference when explicit non-sale positions explain it.
  const reconciled=providerValid&&reportedTotal===mappedTotal-nonSale&&reportedAvailable===open;
  const capacity=reconciled?reportedTotal:mappedTotal;
  const warnings=[];
  if(!exact&&!reconciled)warnings.push(providerValid?'Provider totals disagree with seat records':'Provider totals missing or invalid; map-derived counts');
  return {status:exact||reconciled?'verified':'map-derived',capacity,available:open,booked,blocked:nonSale,mappedTotal,reportedTotal:providerValid?reportedTotal:null,reportedAvailable:providerValid?reportedAvailable:null,groups,occupancy:booked/capacity*100,priceCents:rates.size===1&&![...rates].includes(null)?[...rates][0]:null,grossCents:priced===booked?gross:null,currency:'USD',warnings};
}
export function soldOutFallback(previous,identity){
  if(!previous||previous.movieId!==identity.movieId||previous.date!==identity.date)return null;
  const old=previous.records?.find(r=>r.theaterId===identity.theaterId&&r.hash===identity.hash&&r.localDateTime===identity.localDateTime);
  if(!old||!['verified','soldout-estimate'].includes(old.status)||!int(old.capacity)||!old.capacity||!int(old.blocked)||old.blocked>old.capacity)return null;
  const sellable=old.capacity-(old.status==='soldout-estimate'||old.mappedTotal===old.capacity?old.blocked:0);
  return {status:'soldout-estimate',capacity:old.capacity,booked:sellable,available:0,blocked:old.capacity-sellable,occupancy:sellable/old.capacity*100,priceCents:old.priceCents,grossCents:int(old.priceCents)?sellable*old.priceCents:null,currency:'USD',basisCheckedAt:old.basisCheckedAt??old.checkedAt,warnings:['Sold-out confirmation with prior exact-show capacity; not confirmed ticket sales']};
}
export function mergeHistory(history,data){
  if(history&&(history.movieId!==data.movieId||history.date!==data.date))throw Error('History movie/date mismatch');
  const rows=new Map();
  for(const r of [...(history?.records??[]),...data.records]){
    if(r.movieId!==data.movieId||r.date!==data.date)throw Error('Record history scope mismatch');
    if(!['verified','soldout-estimate'].includes(r.status))continue;
    const key=`${r.theaterId}:${r.hash}:${r.localDateTime}`,old=rows.get(key);
    if(!old||Date.parse(r.checkedAt)>=Date.parse(old.checkedAt))rows.set(key,r);
  }
  return {movieId:data.movieId,date:data.date,records:[...rows.values()]};
}
