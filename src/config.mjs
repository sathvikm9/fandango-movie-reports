import {createHash} from 'node:crypto';
import {cleanMovieTitle} from './history-index.mjs';
export function calendarDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw Error('Expected a real YYYY-MM-DD date');
  return value;
}
export const nextDate=date=>new Date(Date.parse(calendarDate(date)) + 86400000).toISOString().slice(0,10);
function list(text){return [...new Set(String(text??'').trim().split(/[\s,;]+/).filter(Boolean))];}
export function parseInputs(env){
  let movies=list(env.MOVIE_IDS),dates=list(env.SHOW_DATES),include;
  const pairs=list(String(env.MOVIE_DATE_PAIRS??'').replace(/\s*:\s*/g,':')),zips=list(env.SEARCH_ZIPS);
  if(pairs.length){
    if(movies.length||dates.length)throw Error('Use movie_date_pairs OR movie_ids + dates, not both. Leave the other fields blank.');
    include=pairs.map(pair=>{const match=/^([1-9]\d{0,8}):(\d{4}-\d{2}-\d{2})$/.exec(pair);if(!match)throw Error('Each pair must be numericMovieID:YYYY-MM-DD, separated by commas');return {movieId:match[1],date:calendarDate(match[2])};});
    movies=[...new Set(include.map(p=>p.movieId))];dates=[...new Set(include.map(p=>p.date))];
  }
  if(!movies.length||movies.length>4||movies.some(m=>!(/^[1-9]\d{0,8}$/.test(m))))throw Error('Supply 1-4 numeric Fandango movie IDs');
  if(!dates.length||dates.length>7)throw Error('Supply 1-7 dates');dates.forEach(calendarDate);
  const names=new Map(),rawNames=String(env.MOVIE_NAMES??'').trim();
  if(rawNames){
    if(movies.length===1&&!rawNames.includes('='))names.set(movies[0],cleanMovieTitle(rawNames));
    else for(const piece of rawNames.split(';')){
      const match=/^([1-9]\d{0,8})=(.+)$/.exec(piece.trim());
      if(!match||!movies.includes(match[1])||names.has(match[1]))throw Error('Use movie_names as movieID=Title;movieID=Title, with each requested ID once');
      names.set(match[1],cleanMovieTitle(match[2]));
    }
  }
  include??=movies.flatMap(movieId=>dates.map(date=>({movieId,date})));
  include=include.map(pair=>names.has(pair.movieId)?{...pair,movieTitle:names.get(pair.movieId)}:pair);
  if(include.length>12)throw Error('At most 12 movie/date combinations per dispatch');
  if(zips.length>50||zips.some(z=>!/^\d{5}$/.test(z)))throw Error('Pilot ZIPs must be five digits, at most 50');
  if(!['showtimes','seats'].includes(env.SCAN_MODE??'seats'))throw Error('Invalid scan mode');
  if(env.INCLUDE_NEXT_DAY!==undefined&&!['true','false'].includes(env.INCLUDE_NEXT_DAY))throw Error('Invalid next-day fallback flag');
  return {include,pairing:pairs.length?'explicit':'cross-product',zips,mode:env.SCAN_MODE??'seats',includeNextDay:env.INCLUDE_NEXT_DAY==='true'};
}
export function businessDate(time,date){
  if(typeof time!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)$/.test(time)||!Number.isFinite(Date.parse(time)))return false;
  const day=time.slice(0,10),hour=Number(time.slice(11,13));
  return day===date||day===nextDate(date)&&hour<4;
}
export function scopeKey(zips){return zips.length?'zips-'+createHash('sha256').update([...zips].sort().join(',')).digest('hex').slice(0,12):'nationwide';}
