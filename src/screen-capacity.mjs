// A map-only show (Fandango sent no seat totals) is confirmed by its own screen when another
// show of the same scan, same theatre and same screen is verified (Fandango's totals agree with
// its map) and has exactly the same number of drawn seats. The count itself is unchanged: booked
// is still the map's reserved seats. Recomputed on every run, so it is safe to re-apply.
const natural=n=>Number.isSafeInteger(n)&&n>0;

export function confirmScreenCapacity(data){
  const verified=new Map();
  for(const r of data.records){
    if(r.status!=='verified'||typeof r.screen!=='string'||!natural(r.mappedTotal)||r.reportedTotal!==r.mappedTotal)continue;
    const key=`${r.theaterId}|${r.screen}|${r.mappedTotal}`;
    if(!verified.has(key))verified.set(key,r);
  }
  let confirmed=0;
  const records=data.records.map(input=>{
    const {screenConfirmedBy,screenConfirmedTime,...r}=input;
    if(r.status!=='map-only'||typeof r.screen!=='string'||!natural(r.mappedTotal))return r;
    const match=verified.get(`${r.theaterId}|${r.screen}|${r.mappedTotal}`);
    if(!match)return r;
    confirmed++;
    return {...r,screenConfirmedBy:match.showId,screenConfirmedTime:match.localDateTime,capacityStatus:'screen-confirmed'};
  });
  return {...data,records,screenConfirmedMaps:confirmed};
}
