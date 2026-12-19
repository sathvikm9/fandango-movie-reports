export class Restricted extends Error {}
export function sourceClient({fetchImpl=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}={}){
  let next=0,stopped=false;
  return async function get(url,interval=500){
    const u=new URL(url);
    if(u.origin!=='https://www.fandango.com'||!u.pathname.startsWith('/napi/'))throw Error('Unapproved source URL');
    for(let attempt=0;attempt<2;attempt++){
      if(stopped)throw new Restricted('Source access restricted; no more requests');
      if(now()<next)await pause(next-now());next=now()+interval;
      let r;
      try{r=await fetchImpl(u,{redirect:'error',headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest',Referer:'https://www.fandango.com/'},signal:AbortSignal.timeout(20000)});}
      catch(error){if(attempt===0){await pause(2000);continue;}throw error;}
      if([403,429].includes(r.status)){stopped=true;throw new Restricted(`HTTP ${r.status}; source restriction, no bypass or immediate retry`);}
      if(attempt===0&&[408,500,502,503,504].includes(r.status)){await pause(2000);continue;}
      let body;try{body=await r.json();}catch{throw Error(`Invalid JSON (HTTP ${r.status})`);}
      if(!r.ok){
        const ids=Array.isArray(body)?body.map(e=>e.id):[];
        return {error:ids.includes('PerformanceSoldOut')?'sold-out':ids.includes('GeneralAdmissionShowtimeError')?'general-admission':ids.includes('GeometryNotFound')?'missing-geometry':ids.includes('PosCommunicationError')?'theatre-system-error':`HTTP ${r.status}`};
      }
      return {body};
    }
  };
}
