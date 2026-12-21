// Movie posters for the downloadable report, from TMDB (The Movie Database). Owner-maintained:
// Fandango movie ID -> exact TMDB movie ID and poster path, matched by hand so a same-name film
// never supplies the wrong poster. Images load from TMDB's own image server; a movie that is not
// listed, or a poster that fails to load, keeps the plain "Jan 12th shows" heading.
export const POSTER_HOST='https://image.tmdb.org';
export const POSTERS={
  '248728':{title:'Kaaka',tmdbId:1533741,path:'/mqwifEnbEAAD134Noz6Eq0q1Rlx.jpg'},
  '248907':{title:'January 12 Vidudala',tmdbId:1632665,path:'/m6QQ7RcgG0Hw8jyvBDFfVmIx5Qd.jpg'},
};
const PATH=/^\/[A-Za-z0-9]{10,40}\.(jpg|png)$/;
export function posterUrl(movieId,size='w500'){const p=POSTERS[String(movieId)];return p&&PATH.test(p.path)?`${POSTER_HOST}/t/p/${size}${p.path}`:null;}
// Loads the poster with CORS so the report canvas can still be saved as a JPEG. Never throws.
export function loadPoster(movieId,{timeoutMs=6000}={}){
  const src=posterUrl(movieId);if(!src||typeof Image==='undefined')return Promise.resolve(null);
  return new Promise(resolve=>{const img=new Image(),done=v=>{clearTimeout(timer);resolve(v);};const timer=setTimeout(()=>done(null),timeoutMs);
    img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';img.onload=()=>done(img.naturalWidth&&img.naturalHeight?img:null);img.onerror=()=>done(null);img.src=src;});
}
