// Owner-verified sold-out shows: exact shows the owner checked on Fandango when the seat map
// was closed (sold out). Each entry names one show by movie, date, theatre, local time and
// Fandango's show hash, with the capacity and adult/base price the owner saw. Never added
// automatically. A show with a live counted seat map keeps the live count.
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const ID=/^[a-z0-9]{2,12}$/i,HASH=/^v2-[0-9a-f]{64}$/;
const keyOf=x=>`${x.movieId}|${x.date}|${x.theaterId}|${x.showId}`;

export function validateSoldOutShows(json){
  if(!json||json.version!==1||!Array.isArray(json.shows)||json.shows.length>2000)throw Error('data/sold-out-shows.json: expected {version:1,shows:[...]}');
  const index=new Map();
  json.shows.forEach((s,i)=>{
    const where=`data/sold-out-shows.json show ${i+1}`;
    if(!/^\d{1,9}$/.test(s?.movieId??'')||!/^\d{4}-\d\d-\d\d$/.test(s.date??'')||!ID.test(s.theaterId??'')||!HASH.test(s.showId??''))throw Error(`${where}: movieId, date, theaterId and showId (v2- hash) are required`);
    if(typeof s.localDateTime!=='string'||!s.localDateTime.startsWith(s.date.slice(0,4))||!Number.isFinite(Date.parse(s.localDateTime)))throw Error(`${where}: localDateTime must be the show's exact local time`);
    if(!natural(s.capacity)||s.capacity<1||s.capacity>2000)throw Error(`${where}: capacity must be a whole number of seats`);
    if(!natural(s.priceCents)||s.priceCents<1||s.priceCents>20000)throw Error(`${where}: priceCents must be the adult/base price in cents`);
    if(!/^\d{4}-\d\d-\d\d$/.test(s.verifiedOn??''))throw Error(`${where}: verifiedOn date is required`);
    if(index.has(keyOf(s)))throw Error(`${where}: duplicate show`);
    index.set(keyOf(s),s);
  });
  return index;
}

const replaceable=r=>r.status==='unknown'||r.status==='soldout-estimate';

export function applySoldOutShows(record,index){
  const entry=index?.get(keyOf(record));
  if(!entry||entry.localDateTime!==record.localDateTime||!replaceable(record))return record;
  const {reason,warnings,basisCheckedAt,...identity}=record;
  return {...identity,status:'soldout-estimate',source:'owner-verified',verifiedOn:entry.verifiedOn,capacity:entry.capacity,booked:entry.capacity,available:0,blocked:0,occupancy:100,priceCents:entry.priceCents,grossCents:entry.capacity*entry.priceCents,currency:'USD',screen:typeof record.screen==='string'?record.screen:null,warnings:[`Sold out. Capacity and adult/base price confirmed by the owner on Fandango (${entry.verifiedOn}); reserved/held estimate, not confirmed ticket sales`]};
}

export function applySoldOutShowsToReport(data,index){
  let applied=0,liveKept=0;
  const records=data.records.map(r=>{
    const next=applySoldOutShows(r,index);
    if(next!==r)applied++;else if(index?.has(keyOf(r))&&!replaceable(r))liveKept++;
    return next;
  });
  return {...data,records,soldOutShows:{listed:[...(index?.values()??[])].filter(s=>s.movieId===data.movieId&&s.date===data.date).length,applied,liveKept}};
}
