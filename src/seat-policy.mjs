export const COUNTING_VERSION=3;
const natural=n=>Number.isSafeInteger(n)&&n>=0;

// Counts and geometry have separate confidence: agreeing reserved counts do not prove every position exists in the map.
const providerTotalsMissing=r=>(r.reportedTotal===null||r.reportedTotal===undefined)&&(r.reportedAvailable===null||r.reportedAvailable===undefined);
export function reconcileRecord(record){
  // Saved discrepancies are re-evaluated from their raw evidence, so newer rules (map-only, drawn-seats) can recover them.
  if(record.countingVersion===COUNTING_VERSION&&!(record.status==='unknown'&&record.reason==='counting-discrepancy'&&record.rawMap))return record;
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
  // Map only: Fandango sent no seat totals, so there is nothing to disagree with; a self-consistent map is counted as drawn.
  if(providerTotalsMissing(record)&&[total,open,rawReserved,nonSale].every(natural)&&total>0&&open+rawReserved+nonSale===total){
    return {...audit,status:'map-only',capacity:total,available:open,booked:rawReserved,blocked:nonSale,occupancy:rawReserved/total*100,grossCents:rawReserved===0?0:rawGross,excludedMapPositions:0,excludedReservedPositions:0,unmappedCapacity:0,capacityStatus:'map',availabilityBasis:'map-only',countBasis:'map-without-provider-totals',groups:record.groups??null,warnings:['Fandango sent no usable seat totals for this show; counted from the seat map only, without a provider cross-check']};
  }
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
  // Drawn seats only: Fandango's available count equals the drawn map exactly, but its total also counts seats that are
  // not drawn anywhere (all unavailable, so not bookable online). Count the drawn seats; list the undrawn ones separately.
  if(valid&&capacity>total&&providerAvailable===open){
    const undrawn=capacity-total;
    return {...audit,status:'drawn-seats',capacity:total,available:open,booked:rawReserved,blocked:nonSale,occupancy:rawReserved/total*100,grossCents:rawReserved===0?0:rawGross,excludedMapPositions:0,excludedReservedPositions:0,unmappedCapacity:undrawn,capacityStatus:'map',availabilityBasis:'matching-provider-and-map',countBasis:'provider-available-matches-drawn-map',groups:record.groups??null,warnings:[`Fandango counts ${undrawn} seat(s) not drawn on the seat map, all unavailable and not bookable online; counted from the ${total} drawn seats only`]};
  }
  // Availability differs: the R seats are clear, but Fandango counts some non-R seats differently (wheelchair spaces marked O,
  // undrawn seats). Count the R seats when Fandango's available is above the map's (equal is handled by the rules above), its unavailable covers every R seat,
  // the map covers at least 75% of its seats and the availability gap is small. Note the most that could be booked.
  if(valid&&providerAvailable>open&&capacity-providerAvailable>=rawReserved&&total>=0.75*capacity&&providerAvailable-open<=Math.max(5,Math.ceil(0.1*capacity))){
    const upper=capacity-providerAvailable;
    return {...audit,status:'availability-differs',capacity:total,available:open,booked:rawReserved,blocked:nonSale,occupancy:rawReserved/total*100,grossCents:rawReserved===0?0:rawGross,excludedMapPositions:0,excludedReservedPositions:0,unmappedCapacity:Math.max(0,capacity-total),bookedUpperBound:upper,capacityStatus:'map',availabilityBasis:'observed-map-only',countBasis:'map-reserved-with-provider-availability-gap',groups:record.groups??null,warnings:[`Fandango and the seat map disagree on available seats (Fandango ${providerAvailable} available, map ${open}; usually wheelchair spaces or undrawn seats). Booked/held counted from the ${rawReserved} R seat(s) on the map; Fandango's unavailable count allows at most ${upper}`]};
  }
  // Fewer available on Fandango: both agree on the seat count, but Fandango shows a seat or two fewer available than the
  // map (usually a seat taken between the two reads). Count the map's R seats and note the most that could be booked.
  if(valid&&capacity===total&&providerAvailable<open&&capacity-providerAvailable>=rawReserved&&open-providerAvailable<=Math.max(2,Math.ceil(0.03*capacity))){
    const upper=capacity-providerAvailable;
    return {...audit,status:'availability-differs',capacity:total,available:open,booked:rawReserved,blocked:nonSale,occupancy:rawReserved/total*100,grossCents:rawReserved===0?0:rawGross,excludedMapPositions:0,excludedReservedPositions:0,unmappedCapacity:0,bookedUpperBound:upper,capacityStatus:'map',availabilityBasis:'observed-map-only',countBasis:'map-reserved-with-provider-availability-gap',groups:record.groups??null,warnings:[`Fandango shows ${open-providerAvailable} fewer available seat(s) than the seat map (Fandango ${providerAvailable}, map ${open}; usually a seat taken between the two reads). Booked/held counted from the ${rawReserved} R seat(s) on the map; Fandango's count allows at most ${upper}`]};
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
