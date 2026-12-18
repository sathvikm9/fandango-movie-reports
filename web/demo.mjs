import {COUNTING_VERSION} from '../src/seat-policy.mjs';
export function demoReport(){
  const movieId='900001',date='2027-01-12',checkedAt='2026-12-18T16:00:00Z';
  const venues=[['AMC Harbor Point','Seattle','WA',108,2150,[36,71,93]],['Cinemark North Avenue','Dallas','TX',146,1840,[18,103,122]],['Regal Garden Square','Atlanta','GA',124,1700,[27,62,85]],['AMC Park Lane','New York','NY',92,2390,[45,79,86]],['Cinemark Westgate','Los Angeles','CA',132,1950,[22,91,108]],['Lakeside Cinema','Madison','WI',80,1500,[11,38,56]]];
  const records=[];
  const theaters=venues.map(([name,city,state,capacity,price,bookings],i)=>{
    const id=`demo-${i}`,offset=state==='NY'||state==='GA'?'-05:00':state==='WA'||state==='CA'?'-08:00':'-06:00';
    const shows=bookings.map((booked,j)=>{
      const showId=`demo-show-${i}-${j}`,localDateTime=`${date}T${['17:00','20:30','23:45'][j]}:00${offset}`;
      records.push({countingVersion:COUNTING_VERSION,movieId,date,theaterId:id,showId,localDateTime,checkedAt,status:'verified',capacity,available:capacity-booked,booked,grossCents:booked*price,currency:'USD',warnings:[]});
      return {id:showId,localDateTime,format:'Standard',bookingUrl:null};
    });
    return {id,name,city,state,shows};
  });
  return {version:1,demo:true,movieId,date,checkedAt,mode:'seats',scope:'fictional-demo',coverage:{complete:false,exhaustive:false},theaters,records};
}
