// Movie posters for the downloadable report. Each movie's Fandango poster is fetched once by the
// scan (src/poster.mjs) and kept in the data branch as movies/<movieId>/poster.jpg, matched by the
// Fandango movie ID. It is loaded from raw.githubusercontent.com, which allows the report canvas to
// be saved as a JPEG. No poster yet, or a failed load, keeps the plain "Jan 12th shows" heading.
export function posterUrl(movieId,repository='sathvikm9/fandango-movie-reports'){return /^\d{1,9}$/.test(String(movieId??''))?`https://raw.githubusercontent.com/${repository}/data/movies/${movieId}/poster.jpg`:null;}
// Loads the poster with CORS. Never throws.
export function loadPoster(movieId,{timeoutMs=6000}={}){
  const src=posterUrl(movieId);if(!src||typeof Image==='undefined')return Promise.resolve(null);
  return new Promise(resolve=>{const img=new Image(),done=v=>{clearTimeout(timer);resolve(v);};const timer=setTimeout(()=>done(null),timeoutMs);
    img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';img.onload=()=>done(img.naturalWidth&&img.naturalHeight?img:null);img.onerror=()=>done(null);img.src=src;});
}
