export const COUNTING_VERSION=3;
const natural=n=>Number.isSafeInteger(n)&&n>=0;

// Counts and geometry have separate confidence: agreeing reserved counts do not prove every position exists in the map.
export function reconcileRecord(record){
  if(record.countingVersion===COUNTING_VERSION)return record;
  if(record.status==='soldout-estimate'||record.status==='unknown'&&record.reason!=='counting-discrepancy')return {...record,countingVersion:COUNTING_VERSION};
  const {reportedTotal:capacity,reportedAvailable:providerAvailable}=record;
  const total=record.rawMap?.positions??record.mappedTotal;
  const open=record.rawMap?.available??record.available,rawReserved=record.rawMap?.reserved??record.mapReserved??record.booked;
  const nonSale=record.rawMap?.explicitNonSale??record.mapBlocked??record.blocked??0;
  const price=natural(record.priceCents)&&record.priceCents<=100000?record.priceCents:null;
  // Version 2 may have suppressed a discrepant record's gross; recover only a uniform known rate.
  const rawGross=natural(record.rawMap?.grossCents)?record.rawMap.grossCents:record.booked===rawReserved&&natural(record.grossCents)?record.grossCents:price===null||!natural(rawReserved)?null:rawReserved*price;
  const evidence={positions:total,available:open,reserved:rawReserved,explicitNonSale:nonSale,grossCents:rawGross};
  const audit={...record,countingVersion:COUNTING_VERSION,rawMap:evidence,mapReserved:rawReserved,mapBlocked:nonSale};
  delete audit.reason;
  const valid=[total,open,rawReserved,nonSale,capacity,providerAvailable].every(natural)&&total>0&&capacity>0&&open+rawReserved+nonSale===total&&providerAvailable<=capacity;
  if(valid&&(providerAvailable!==open||capacity>total)){
    const unavailable=capacity-providerAvailable;
    if(unavailable===rawReserved&&capacity>=open+rawReserved){
      const excludedNonSale=Math.max(0,total-capacity);
      const retainedNonSale=nonSale-excludedNonSale;
      const unmappedCapacity=Math.max(0,capacity-total);
      if(retainedNonSale>=0){
        return {...audit,status:'count-agreement',capacity,available:open,booked:rawReserved,blocked:retainedNonSale,occupancy:rawReserved/capacity*100,grossCents:rawReserved===0?0:rawGross,excludedMapPositions:excludedNonSale,excludedReservedPositions:0,unmappedCapacity,capacityStatus:'provider-estimate',availabilityBasis:'observed-map-only',countBasis:'provider-unavailable-matches-map-reserved',groups:null,warnings:[`Reserved-count agreement: provider ${capacity} minus ${providerAvailable} available equals ${rawReserved} map R position(s). ${nonSale} explicit non-sale position(s) are not booked. Capacity remains a provider estimate; ${unmappedCapacity} reported capacity position(s) are absent from the map. Observed availability is ${open}; no missing seat identities or paid sales are inferred`]};
      }
    }
  }
  if(!valid||capacity>total||providerAvailable!==open){
    return {...audit,status:'unknown',reason:'counting-discrepancy',capacity:null,booked:null,blocked:null,occupancy:null,grossCents:null,groups:null,warnings:['Seat map received, but provider/map totals cannot be reconciled; excluded from booked, occupancy and gross totals']};
  }
  const difference=total-capacity;
  const excludedReserved=Math.max(0,difference-nonSale);
  const blockedWithinCapacity=Math.max(0,nonSale-difference);
  const booked=rawReserved-excludedReserved;
  if(booked<0||booked+open+blockedWithinCapacity!==capacity)throw Error('Invalid reconciliation arithmetic');
  const direct=difference===0||difference===nonSale;
  // Aggregate corrections cannot allocate exclusions across differently priced seating areas.
  const gross=booked===0?0:excludedReserved===0?rawGross:price===null?null:booked*price;
  return {...audit,status:direct?'verified':'provider-reconciled',capacity,available:open,booked,blocked:blockedWithinCapacity,occupancy:booked/capacity*100,grossCents:gross??null,excludedMapPositions:difference,excludedReservedPositions:excludedReserved,unmappedCapacity:0,capacityStatus:direct?'reconciled':'provider-estimate',availabilityBasis:'matching-provider-and-map',groups:excludedReserved?null:record.groups,countBasis:difference===0?'matching-provider-and-map':excludedReserved?'provider-capacity-with-matching-availability':'provider-excludes-explicit-non-sale',warnings:direct?[]:[`Provider-reconciled estimate: excluded ${difference} map position(s), including ${excludedReserved} R position(s); exact excluded seat identities and paid sales are not confirmed`]};
}
export function recalculateReport(data,now=Date.now){
  if(data?.version!==1||!Array.isArray(data.records)||!Array.isArray(data.theaters))throw Error('A completed report is required for recalculation');
  return {...data,countingVersion:COUNTING_VERSION,recalculatedAt:new Date(now()).toISOString(),records:data.records.map(reconcileRecord)};
}
