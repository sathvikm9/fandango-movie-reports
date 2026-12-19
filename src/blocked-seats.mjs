// Owner-maintained blocked-seats list: exact theatre + screen + seat labels that are R in every show
// but are not real sales (broken, house or staff seats). Fandango gives no field for these, so the
// owner audits each entry. Raw counts are always kept beside the adjusted ones.
const THEATER=/^[a-z0-9]{3,12}$/,SCREEN=/^[A-Za-z0-9 _-]{1,16}$/,SEAT=/^[A-Za-z0-9 ._-]{1,16}$/;
const MAP_STATUSES=['verified','provider-reconciled','count-agreement'];
const natural=n=>Number.isSafeInteger(n)&&n>=0;

export function validateBlockedSeats(list){
  if(list?.version!==1||!Array.isArray(list.screens)||list.screens.length>5000)throw Error('blocked-seats.json must be {"version":1,"screens":[...]}');
  const index=new Map();
  for(const entry of list.screens){
    const theaterId=typeof entry?.theaterId==='string'?entry.theaterId.trim().toLowerCase():'';
    const screen=entry?.screen===undefined||entry?.screen===null?'':String(entry.screen).trim();
    if(!THEATER.test(theaterId))throw Error(`blocked-seats.json: invalid theaterId ${JSON.stringify(entry?.theaterId)}`);
    if(!SCREEN.test(screen))throw Error(`blocked-seats.json: invalid screen for ${theaterId}`);
    if(!Array.isArray(entry.seats)||!entry.seats.length||entry.seats.length>200||entry.seats.some(seat=>typeof seat!=='string'||!SEAT.test(seat)))throw Error(`blocked-seats.json: ${theaterId} screen ${screen} needs 1-200 seat labels like "A6"`);
    if(new Set(entry.seats).size!==entry.seats.length)throw Error(`blocked-seats.json: duplicate seat in ${theaterId} screen ${screen}`);
    const key=`${theaterId}|${screen}`;
    if(index.has(key))throw Error(`blocked-seats.json: ${theaterId} screen ${screen} is listed twice; put all its seats in one entry`);
    index.set(key,{theaterId,screen,theater:typeof entry.theater==='string'?entry.theater.slice(0,120):'',seats:new Set(entry.seats)});
  }
  return index;
}

// Idempotent: always starts from the pre-list values, so re-running with an edited list is safe.
export function applyBlockedSeats(input,index){
  const record={...input};
  const base=record.blockedSeatBase;
  if(base){record.booked=base.booked;record.grossCents=base.grossCents;record.occupancy=base.occupancy;record.warnings=base.warnings;}
  for(const key of ['blockedSeatBase','blockedSeatsRemoved','blockedSeatsRemovedCount','blockedSeatsGrossCents','blockedSeatsNotReserved'])delete record[key];
  const entry=typeof record.screen==='string'?index?.get(`${record.theaterId}|${record.screen}`):null;
  if(!entry)return record;
  const saved={booked:record.booked,grossCents:record.grossCents,occupancy:record.occupancy,warnings:record.warnings};
  let removedSeats=[],removed=0,removedGross=null,notReserved=[];
  if(record.status==='soldout-estimate'){
    // Sold out: every sellable seat is taken, so each listed seat on this exact screen is one of them.
    removedSeats=[...entry.seats];removed=Math.min(removedSeats.length,natural(record.booked)?record.booked:0);
    removedGross=natural(record.priceCents)?removed*record.priceCents:null;
  }else if(MAP_STATUSES.includes(record.status)&&Array.isArray(record.reservedSeats)){
    const reservedIds=new Set(record.reservedSeats.map(seat=>seat[0]));
    const listed=record.reservedSeats.filter(seat=>entry.seats.has(seat[0]));
    const known=record.listedSeatStatus&&typeof record.listedSeatStatus==='object'?record.listedSeatStatus:null;
    notReserved=[...entry.seats].filter(id=>!reservedIds.has(id)&&(!known||known[id]==='missing'));
    removedSeats=listed.map(seat=>seat[0]);
    // Provider reconciliation may already have removed some unidentified R positions; never remove twice.
    removed=record.status==='provider-reconciled'?Math.max(0,listed.length-(record.excludedReservedPositions??0)):listed.length;
    removed=Math.min(removed,natural(record.booked)?record.booked:0);
    const prices=listed.map(seat=>seat[1]);
    if(removed===listed.length)removedGross=prices.every(natural)?prices.reduce((a,b)=>a+b,0):null;
    else removedGross=prices.length&&prices.every(p=>natural(p)&&p===prices[0])?removed*prices[0]:null;
  }else return record;
  if(!removedSeats.length&&!notReserved.length)return record;
  const booked=record.booked-removed;
  const grossCents=record.grossCents===null||record.grossCents===undefined?record.grossCents:removed===0?record.grossCents:removedGross===null?null:Math.max(0,record.grossCents-removedGross);
  const warnings=[...(Array.isArray(record.warnings)?record.warnings:[])];
  if(notReserved.length)warnings.push(`Blocked-seats list: ${notReserved.join(', ')} on screen ${entry.screen} not reserved in this show (available, not for sale, or no longer in the map); check whether they should stay on the list`);
  return {...record,booked,grossCents,occupancy:natural(record.capacity)&&record.capacity?booked/record.capacity*100:record.occupancy,warnings,
    blockedSeatBase:saved,blockedSeatsRemoved:removedSeats,blockedSeatsRemovedCount:removed,blockedSeatsGrossCents:removed?removedGross:0,blockedSeatsNotReserved:notReserved};
}

// Owner rule: a listed seat seen available (A/H) in any show on its screen is no longer blocked.
export function unblockedSeats(records,index){
  const found=new Map();
  for(const r of records){
    const entry=typeof r.screen==='string'?index?.get(`${r.theaterId}|${r.screen}`):null;
    if(!entry||!r.listedSeatStatus||typeof r.listedSeatStatus!=='object')continue;
    for(const [seat,status] of Object.entries(r.listedSeatStatus)){
      if(!entry.seats.has(seat)||!['A','H'].includes(status))continue;
      const key=`${r.theaterId}|${r.screen}|${seat}`,old=found.get(key);
      if(!old||Date.parse(r.checkedAt)<Date.parse(old.seenAvailableAt))found.set(key,{theaterId:r.theaterId,theater:entry.theater,screen:r.screen,seat,seenAvailableAt:r.checkedAt,movieId:r.movieId,date:r.date,showId:r.showId});
    }
  }
  return [...found.values()].sort((a,b)=>a.theaterId.localeCompare(b.theaterId)||a.screen.localeCompare(b.screen,'en',{numeric:true})||a.seat.localeCompare(b.seat,'en',{numeric:true}));
}
export function withoutSeats(index,removals){
  const out=new Map([...(index??new Map())].map(([k,e])=>[k,{...e,seats:new Set(e.seats)}]));
  for(const r of removals){const k=`${r.theaterId}|${r.screen}`,e=out.get(k);if(!e)continue;e.seats.delete(r.seat);if(!e.seats.size)out.delete(k);}
  return out;
}
export const watchFor=index=>(theaterId,screen)=>typeof screen==='string'?index?.get(`${String(theaterId).toLowerCase()}|${screen}`)?.seats??null:null;
export function applyBlockedSeatsToReport(data,index){
  const unblocked=unblockedSeats(data.records,index),effective=withoutSeats(index,unblocked);
  const seen=new Map(unblocked.map(u=>[`${u.theaterId}|${u.screen}|${u.seat}`,u]));
  const records=data.records.map(record=>{
    const r=applyBlockedSeats(record,effective);
    const hits=Object.entries(record.listedSeatStatus??{}).filter(([seat,status])=>['A','H'].includes(status)&&seen.has(`${record.theaterId}|${record.screen}|${seat}`)).map(([seat])=>seat);
    return hits.length?{...r,warnings:[...(r.warnings??[]),`Blocked-seats list: ${hits.join(', ')} on screen ${record.screen} was available in this show, so it is no longer treated as blocked and was removed from the list`]}:r;
  });
  return {...data,records,blockedSeats:{listedScreens:effective.size,removedSeats:records.reduce((n,r)=>n+(r.blockedSeatsRemovedCount??0),0),unblocked}};
}
// Rewrites the owner's list without the given seats; an entry left with no seats is dropped. One entry per line.
export function removeFromList(list,removals){
  const drop=new Set(removals.map(r=>`${r.theaterId}|${r.screen}|${r.seat}`));
  const screens=list.screens.map(e=>({...e,seats:e.seats.filter(seat=>!drop.has(`${String(e.theaterId).trim().toLowerCase()}|${String(e.screen).trim()}|${seat}`))})).filter(e=>e.seats.length);
  return {...list,screens};
}
export function formatBlockedSeatsFile(list){
  const {screens,...rest}=list;
  const head=Object.entries(rest).map(([k,v])=>`  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
  const text=`{\n${head}\n  "screens": [\n${screens.map(e=>'    '+JSON.stringify(e).replace(/","/g,'", "').replace(/":/g,'": ').replace(/,"/g,', "')).join(',\n')}\n  ]\n}\n`;
  // The compact layout must never change content; otherwise fall back to plain JSON.
  return JSON.stringify(JSON.parse(text))===JSON.stringify(list)?text:JSON.stringify(list,null,2)+'\n';
}

// Suggestions only, never applied: seats R in every show on one screen (3+ shows), while every one
// of those shows is at most half full, so a busy or sold-out show never makes every seat look blocked.
export function suggestBlockedSeats(data,index,{minShows=3,maxOccupancy=50,maxSeats=20}={}){
  const names=new Map(data.theaters.map(t=>[t.id,t.name])),groups=new Map();
  for(const r of data.records){
    if(!MAP_STATUSES.includes(r.status)||typeof r.screen!=='string'||!Array.isArray(r.reservedSeats)||!natural(r.capacity)||!r.capacity)continue;
    const key=`${r.theaterId}|${r.screen}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);
  }
  const suggestions=[];
  for(const [key,shows] of groups){
    if(shows.length<minShows)continue;
    const rawBooked=r=>r.blockedSeatBase?.booked??r.booked;
    if(shows.some(r=>!natural(rawBooked(r))||rawBooked(r)/r.capacity*100>maxOccupancy))continue;
    const listed=index?.get(key)?.seats??new Set();
    let common=new Set(shows[0].reservedSeats.map(seat=>seat[0]));
    for(const r of shows.slice(1)){const ids=new Set(r.reservedSeats.map(seat=>seat[0]));common=new Set([...common].filter(id=>ids.has(id)));}
    const seats=[...common].filter(id=>!listed.has(id)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
    if(!seats.length||seats.length>maxSeats)continue;
    const [theaterId,screen]=key.split('|');
    suggestions.push({theaterId,theater:names.get(theaterId)??'',screen,shows:shows.length,seats});
  }
  return suggestions.sort((a,b)=>a.theater.localeCompare(b.theater)||a.screen.localeCompare(b.screen,'en',{numeric:true}));
}
