// Movie poster from Fandango, fetched once per movie and saved in the data branch as
// movies/<movieId>/poster.jpg, so downloaded reports can show it. Two paced, read-only GETs:
// the movie's own overview page (to find its poster file) and the poster image itself.
// Best effort: any failure leaves the report without a poster and never fails the scan.
// HTTP 403/429 pauses poster fetching for a day; it does not touch the seat-scan cooldown.
export const POSTER_MAX_BYTES=3*1024*1024;
const HEADERS={'User-Agent':'Mozilla/5.0 (compatible; movie-report)','Accept-Language':'en-US'};
export class PosterBlocked extends Error {}

export function posterFileFromPage(html,movieId){
  if(!/^\d{1,9}$/.test(String(movieId)))return null;
  const re=new RegExp(`images\\.fandango\\.com/ImageRenderer/\\d+/0/[^"'\\s)]*?/images/masterrepository/fandango/${movieId}/([A-Za-z0-9._-]{1,120}\\.jpe?g)`,'i');
  return String(html).match(re)?.[1]??null;
}
export const posterImageUrl=(movieId,file,width=500)=>`https://images.fandango.com/ImageRenderer/${width}/0/redesign/static/img/default_poster.png/0/images/masterrepository/fandango/${movieId}/${encodeURIComponent(file)}`;
const isJpeg=b=>b.length>3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff;

export async function fetchPoster(movieId,{fetchImpl=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
  if(!/^\d{1,9}$/.test(String(movieId)))throw Error('Invalid movie ID');
  const page=await fetchImpl(`https://www.fandango.com/x-${movieId}/movie-overview`,{redirect:'follow',headers:{...HEADERS,Accept:'text/html'},signal:AbortSignal.timeout(20000)});
  if([403,429].includes(page.status))throw new PosterBlocked(`HTTP ${page.status} on the movie page`);
  const landed=new URL(page.url||'https://www.fandango.com/');
  if(!page.ok||landed.origin!=='https://www.fandango.com'||!landed.pathname.endsWith(`-${movieId}/movie-overview`))throw Error(`Movie page not found (HTTP ${page.status})`);
  const file=posterFileFromPage(await page.text(),movieId);
  if(!file)throw Error('No poster on the movie page');
  await pause(1500);
  const source=posterImageUrl(movieId,file);
  const img=await fetchImpl(source,{redirect:'error',headers:{...HEADERS,Accept:'image/jpeg'},signal:AbortSignal.timeout(20000)});
  if([403,429].includes(img.status))throw new PosterBlocked(`HTTP ${img.status} on the poster image`);
  if(!img.ok)throw Error(`Poster image HTTP ${img.status}`);
  const bytes=new Uint8Array(await img.arrayBuffer());
  if(bytes.length<2000||bytes.length>POSTER_MAX_BYTES||!isJpeg(bytes))throw Error('Poster is not a usable JPEG');
  return {bytes,file,source};
}
