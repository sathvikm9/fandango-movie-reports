export const COUNTING_VERSION=2;
const natural=n=>Number.isSafeInteger(n)&&n>=0;

// Provider availability must agree with actual map availability before reconciling capacity.
export function reconcileRecord(record){
  if(record.countingVersion===COUNTING_VERSION)return record;
  if(['unknown','soldout-estimate'].includes(record.status))return {...record,countingVersion:COUNTING_VERSION};
  const {mappedTotal:total,reportedTotal:capacity,reportedAvailable:providerAvailable}=record;
  const open=record.available,rawReserved=record.mapReserved??record.booked;
  const nonSale=record.mapBlocked??record.blocked??0;
  const evidence={positions:total,available:open,reserved:rawReserved,explicitNonSale:nonSale};
  const audit={...record,countingVersion:COUNTING_VERSION,rawMap:evidence,mapReserved:rawReserved,mapBlocked:nonSale};
  const valid=[total,open,rawReserved,nonSale,capacity,providerAvailable].every(natural)&&total>0&&capacity>0&&open+rawReserved+nonSale===total&&providerAvailable<=capacity;
  if(!valid||capacity>total||providerAvailable!==open){
    return {...audit,status:'unknown',reason:'counting-discrepancy',capacity:null,booked:null,blocked:null,occupancy:null,grossCents:null,groups:null,warnings:['Seat map received, but provider/map totals cannot be reconciled; excluded from booked, occupancy and gross totals']};
  }
  const difference=total-capacity;
  const excludedReserved=Math.max(0,difference-nonSale);
  const blockedWithinCapacity=Math.max(0,nonSale-difference);
  const booked=rawReserved-excludedReserved;
  if(booked<0||booked+open+blockedWithinCapacity!==capacity)throw Error('Invalid reconciliation arithmetic');
  const direct=difference===0||difference===nonSale;
  const price=natural(record.priceCents)&&record.priceCents<=100000?record.priceCents:null;
  // Aggregate corrections cannot allocate exclusions across differently priced seating areas.
  const gross=booked===0?0:excludedReserved===0?record.grossCents:price===null?null:booked*price;
  return {...audit,status:direct?'verified':'provider-reconciled',capacity,available:open,booked,blocked:blockedWithinCapacity,occupancy:booked/capacity*100,grossCents:gross??null,excludedMapPositions:difference,excludedReservedPositions:excludedReserved,groups:excludedReserved?null:record.groups,countBasis:difference===0?'matching-provider-and-map':excludedReserved?'provider-capacity-with-matching-availability':'provider-excludes-explicit-non-sale',warnings:direct?[]:[`Provider-reconciled estimate: excluded ${difference} map position(s), including ${excludedReserved} R position(s); exact excluded seat identities and paid sales are not confirmed`]};
}
export function recalculateReport(data,now=Date.now){
  if(data?.version!==1||!Array.isArray(data.records)||!Array.isArray(data.theaters))throw Error('A completed report is required for recalculation');
  return {...data,countingVersion:COUNTING_VERSION,recalculatedAt:new Date(now()).toISOString(),records:data.records.map(reconcileRecord)};
}
