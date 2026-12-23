import {validateBlockedSeats,applyBlockedSeats} from '../src/blocked-seats.mjs';
// Blocked seats the owner confirmed from "Possible blocked seats" on this device. Kept in this
// browser (localStorage), applied to every report the viewer opens, so tickets and gross drop on
// the website and in the downloaded report straight away. They are not written to GitHub: to make
// them permanent for every device and for Actions reports, add them to data/blocked-seats.json.
// Uses the same rules as the scanner (applyBlockedSeats): exact theatre + screen, only seats that
// are reserved in that show, never removed twice.
const CONFIRMED_KEY='usa-boxoffice:confirmed-blocked-seats';
const CONFIRM_THEATER=/^[a-z0-9]{3,12}$/,CONFIRM_SCREEN=/^[A-Za-z0-9 _-]{1,16}$/,CONFIRM_SEAT=/^[A-Za-z0-9 ._-]{1,16}$/;
function cleanConfirmed(list){
  const out=new Map();
  for(const x of Array.isArray(list)?list:[]){
    const theaterId=String(x?.theaterId??'').toLowerCase(),screen=String(x?.screen??'');
    if(!CONFIRM_THEATER.test(theaterId)||!CONFIRM_SCREEN.test(screen)||!Array.isArray(x.seats))continue;
    const seats=x.seats.map(String).filter(s=>CONFIRM_SEAT.test(s)).slice(0,200);if(!seats.length)continue;
    const key=`${theaterId}|${screen}`,prev=out.get(key);
    out.set(key,{theaterId,screen,theater:String(x.theater??prev?.theater??'').slice(0,120),seats:[...new Set([...(prev?.seats??[]),...seats])],confirmedAt:String(x.confirmedAt??prev?.confirmedAt??'')});
  }
  return [...out.values()];
}
export function loadConfirmed(){try{return cleanConfirmed(JSON.parse(localStorage.getItem(CONFIRMED_KEY)||'[]'));}catch{return [];}}
export function saveConfirmed(list){const clean=cleanConfirmed(list);try{localStorage.setItem(CONFIRMED_KEY,JSON.stringify(clean));}catch{}return clean;}
export const confirmedKey=x=>`${String(x.theaterId).toLowerCase()}|${x.screen}`;

// Returns a copy of a raw report with confirmed seats removed. The report's own blocked-seat
// removals (from the repository list) are kept by merging them into the same screen entry.
export function applyConfirmedSeats(raw,confirmed){
  if(!raw||!Array.isArray(raw.records)||!confirmed?.length)return raw;
  const byKey=new Map(confirmed.map(x=>[confirmedKey(x),x]));
  const merged=new Map();
  for(const r of raw.records){
    const key=`${r.theaterId}|${r.screen}`;if(!byKey.has(key))continue;
    const seats=merged.get(key)??new Set(byKey.get(key).seats);
    for(const s of [...(Array.isArray(r.blockedSeatsRemoved)?r.blockedSeatsRemoved:[]),...(Array.isArray(r.blockedSeatsNotReserved)?r.blockedSeatsNotReserved:[])])if(typeof s==='string'&&CONFIRM_SEAT.test(s))seats.add(s);
    merged.set(key,seats);
  }
  if(!merged.size)return {...raw,blockedSeatSuggestions:markSuggestions(raw.blockedSeatSuggestions,byKey)};
  const index=validateBlockedSeats({version:1,screens:[...merged].map(([key,seats])=>{const [theaterId,screen]=key.split('|');return {theaterId,screen,seats:[...seats]};})});
  const records=raw.records.map(r=>merged.has(`${r.theaterId}|${r.screen}`)?{...applyBlockedSeats(r,index),confirmedOnDevice:true}:r);
  return {...raw,records,blockedSeatSuggestions:markSuggestions(raw.blockedSeatSuggestions,byKey)};
}
function markSuggestions(list,byKey){return Array.isArray(list)?list.map(x=>{const c=byKey.get(`${String(x?.theaterId).toLowerCase()}|${x?.screen}`);return c&&Array.isArray(x.seats)&&x.seats.every(s=>c.seats.includes(s))?{...x,confirmed:true}:x;}):list;}
