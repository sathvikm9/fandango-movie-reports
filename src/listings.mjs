import {businessDate} from './config.mjs';
export function showFormat(header,amenities){
  const label=typeof header==='string'&&header.trim()?header.trim():'Standard';
  const names=[label,...(Array.isArray(amenities)?amenities:[]).map(a=>typeof a?.name==='string'?a.name.trim():'')];
  const has=pattern=>names.some(name=>pattern.test(name));
  // One show belongs to one format row. Priority: D-Box, 4DX, IMAX, Dolby Cinema, ScreenX, RPX, XD, Other PLF, 3D, Standard.
  if(has(/^(?:Cinemark )?D[\s-]?BOX(?: Motion Seats)?$/i))return 'D-Box';
  if(has(/\b4DX\b/i))return '4DX';
  if(has(/^IMAX(?:\b|\s)/i))return 'IMAX';
  // Dolby Atmos is sound only; it is not the Dolby Cinema premium format.
  if(has(/\bDolby Cinema\b/i))return 'Dolby Cinema';
  if(has(/\bScreen ?X\b/i))return 'ScreenX';
  if(has(/^(?:Regal )?RPX$/i))return 'RPX';
  if(has(/^(?:Cinemark )?XD$/i))return 'XD';
  if(/^Standard$/i.test(label))return 'Standard';
  if(/^3D$/i.test(label))return '3D';
  return /premium|large format|\bplf\b|imax|dolby/i.test(label)||has(/^Premium Large Format$/i)?'Other PLF':label;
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
