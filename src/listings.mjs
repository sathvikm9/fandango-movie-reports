import {businessDate} from './config.mjs';
export function showFormat(header,amenities){
  const label=typeof header==='string'&&header.trim()?header.trim():'Standard';
  if(label!=='Premium Format')return label;
  const names=(Array.isArray(amenities)?amenities:[]).map(a=>typeof a?.name==='string'?a.name.trim():'');
  const explicit=new Set(names.flatMap(name=>{
    if(/^Cinemark XD$/i.test(name))return ['XD'];
    if(/^IMAX(?:\b|\s)/i.test(name))return ['IMAX'];
    if(/^RPX$|^Regal RPX$/i.test(name))return ['RPX'];
    if(/^Dolby Cinema$/i.test(name))return ['Dolby Cinema'];
    if(/^ScreenX$/i.test(name))return ['ScreenX'];
    if(/^4DX$/i.test(name))return ['4DX'];
    return [];
  }));
  return explicit.size===1?[...explicit][0]:label;
}
export function parseListings(body,movieId,date){
  if(body?.error)throw Error('Source returned a listing error');
  const group=body?.theaterShowtimes;
  if(!Array.isArray(group?.theaters)){if(body?.hasShowtimes===false)return {theaters:[],pages:1};throw Error('Missing listing inventory');}
  const pages=group.paginated?.totalPages??1;
  if(!Number.isSafeInteger(pages)||pages<1||pages>100)throw Error('Invalid source pagination');
  const theaters=[];
  for(const t of group.theaters){
    if(!t.isTicketing||!t.id||typeof t.name!=='string')continue;
    const shows=new Map();
    for(const variant of t.variants??[])for(const a of variant.amenityGroups??[]){
      if(String(a.movieID??a.movieVariantId)!==movieId)continue;
      for(const s of a.showtimes??[]){
        if(!['available','soldout','disabled'].includes(s.type)||s.expired||!businessDate(s.dateLocal,date))continue;
        let u;try{u=new URL(s.ticketingJumpPageURL,'https://www.fandango.com');}catch{continue;}
        if(u.protocol!=='https:'||u.hostname!=='tickets.fandango.com'||u.username||u.password||u.searchParams.get('mid')!==movieId||u.searchParams.get('tid')?.toLowerCase()!==String(t.id).toLowerCase())continue;
        const hash=u.searchParams.get('showtimehashcode');
        const format=showFormat(variant.filmFormatHeader,a.amenities);
        const id=hash&&/^v2-[A-Za-z0-9_-]+$/.test(hash)?hash:String(s.id??`${s.dateLocal}:${format}`);
        shows.set(id,{id,hash:hash&&/^v2-[A-Za-z0-9_-]+$/.test(hash)?hash:null,localDateTime:s.dateLocal,bookingUrl:u.href,format,bookingStatus:s.isSoldOut||s.type==='soldout'?'soldout':s.type});
      }
    }
    if(shows.size)theaters.push({id:String(t.id).toLowerCase(),name:t.name,city:t.city??'',state:t.state??'',chain:chain(t.chainCode,t.name),zip:/^\d{5}$/.test(t.zip)?t.zip:null,shows:[...shows.values()]});
  }
  return {theaters,pages};
}
export function chain(code,name=''){
  const text=`${code??''} ${name}`;
  return /\bAMC\b/i.test(text)?'AMC':/cinemark/i.test(text)?'Cinemark':/regal|\bREG\b/i.test(text)?'Regal':'Independent/Others';
}
export function mergeTheaters(lists){
  const all=new Map();
  for(const t of lists){const previous=all.get(t.id);const shows=new Map([...(previous?.shows??[]),...t.shows].map(s=>[s.id,s]));all.set(t.id,{...previous,...t,shows:[...shows.values()].sort((a,b)=>a.localDateTime.localeCompare(b.localDateTime)||a.id.localeCompare(b.id))});}
  return [...all.values()].sort((a,b)=>a.state.localeCompare(b.state)||a.name.localeCompare(b.name));
}
