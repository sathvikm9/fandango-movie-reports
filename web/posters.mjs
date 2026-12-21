// Movie posters for the downloadable report, from TMDB (The Movie Database), matched by movie TITLE.
// Each title was searched on TMDB and the right film picked by hand (release year, language, cast),
// because TMDB has several films with the same name (three called "Dada"). Titles are compared
// ignoring case, spaces and punctuation, so the report title "January12Vidudala" matches
// "January 12 Vidudala". A title that is not listed, or a poster that fails to load, keeps the
// plain "Jan 12th shows" heading.
export const POSTER_HOST='https://image.tmdb.org';
export const POSTERS=[
  {title:'Kaaka',year:2027,tmdbId:1533741,path:'/mqwifEnbEAAD134Noz6Eq0q1Rlx.jpg'},
  {title:'January 12 Vidudala',year:2027,tmdbId:1632665,path:'/m6QQ7RcgG0Hw8jyvBDFfVmIx5Qd.jpg'},
];
const PATH=/^\/[A-Za-z0-9]{10,40}\.(jpg|png)$/;
export const titleKey=title=>String(title??'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
export function posterFor(title){const key=titleKey(title);return key?POSTERS.find(p=>titleKey(p.title)===key)??null:null;}
export function posterUrl(title,size='w500'){const p=posterFor(title);return p&&PATH.test(p.path)?`${POSTER_HOST}/t/p/${size}${p.path}`:null;}
// Loads the poster with CORS so the report canvas can still be saved as a JPEG. Never throws.
export function loadPoster(title,{timeoutMs=6000}={}){
  const src=posterUrl(title);if(!src||typeof Image==='undefined')return Promise.resolve(null);
  return new Promise(resolve=>{const img=new Image(),done=v=>{clearTimeout(timer);resolve(v);};const timer=setTimeout(()=>done(null),timeoutMs);
    img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';img.onload=()=>done(img.naturalWidth&&img.naturalHeight?img:null);img.onerror=()=>done(null);img.src=src;});
}
