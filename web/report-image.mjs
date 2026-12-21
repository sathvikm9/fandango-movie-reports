import {summarize,groupRows,formatGroups,dollars} from './core.mjs';
export function ordinal(day){const n=Number(day),last=n%100;return `${n}${last>=11&&last<=13?'th':({1:'st',2:'nd',3:'rd'}[n%10]??'th')}`;}
export function showsHeading(date){const month=new Intl.DateTimeFormat('en-US',{month:'short',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));return `${month} ${ordinal(date.slice(8,10))} shows`;}
export function reportTime(value,zone){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:zone,month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'}).formatToParts(new Date(value));
  const p=Object.fromEntries(parts.map(p=>[p.type,p.value]));return `${p.month} ${ordinal(p.day)}, ${p.year} ${p.hour}:${p.minute}${p.dayPeriod.toLowerCase()} ${zone==='Asia/Kolkata'?'IST':p.timeZoneName}`;
}
export function imageModel(rows,date,checkedAt,{demo=false,poster=null}={}){
  const states=groupRows(rows,r=>r.theater.state||'Unknown').sort((a,b)=>a.name.localeCompare(b.name));
  const theaters=groupRows(rows,r=>r.theater.id).sort((a,b)=>(b.grossCents??-1)-(a.grossCents??-1)||a.rows[0].theater.name.localeCompare(b.rows[0].theater.name)).slice(0,20);
  const chainOrder=['Regal','Cinemark','AMC','Independent/Others'];
  const chains=groupRows(rows,r=>r.theater.chain).sort((a,b)=>chainOrder.indexOf(a.name)-chainOrder.indexOf(b.name));
  return {demo,poster,title:showsHeading(date),central:reportTime(checkedAt,'America/Chicago'),ist:reportTime(checkedAt,'Asia/Kolkata'),summary:summarize(rows),states,theaters,chains,formats:formatGroups(rows)};
}
export function drawReportImage(model){
  if(model.states.length>100)throw Error('Too many state groups for one image. Narrow your filters.');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas is unavailable in this browser.');
  const W=2400,P=70,GAP=70,L=950,R=1240,RX=P+L+GAP,RIGHT=W-P;
  const colors={ink:'#181a1c',red:'#aa273b',gold:'#a87b23',line:'#c9ced1',stripe:'#f4f5f6'};
  const font=(size,bold=false)=>`${bold?'700':'500'} ${size}px "Avenir Next", "Trebuchet MS", sans-serif`;
  function lines(text,maxWidth,size=26,maxLines=2){ctx.font=font(size,true);const words=String(text).split(/\s+/),out=[];let line='';for(const word of words){const next=line?line+' '+word:word;if(ctx.measureText(next).width>maxWidth&&line){out.push(line);line=word;}else line=next;}if(line)out.push(line);if(out.length>maxLines){out.length=maxLines;let tail=out[maxLines-1];while(tail&&ctx.measureText(tail+'…').width>maxWidth)tail=tail.slice(0,-1);out[maxLines-1]=tail+'…';}return out;}
  // Theatre names stay on one line: shrink the font for long names, and only past the minimum size end with an ellipsis.
  function fit(value,maxWidth,size=26,min=20){let s=size;ctx.font=font(s,true);while(s>min&&ctx.measureText(value).width>maxWidth){s--;ctx.font=font(s,true);}let t=String(value);if(ctx.measureText(t).width>maxWidth){while(t&&ctx.measureText(t+'…').width>maxWidth)t=t.slice(0,-1);t=t.trimEnd()+'…';}return {text:t,size:s};}
  const theatreNames=model.theaters.map(t=>fit(t.rows[0].theater.name,630));
  const theatreHeights=model.theaters.map(()=>58);
  const start=365,leftBottom=start+93+model.states.length*43+50;
  const theatreBottom=start+93+theatreHeights.reduce((a,b)=>a+b,0);
  const chainStart=theatreBottom+64,chainBottom=chainStart+93+model.chains.length*58;
  const formatStart=chainBottom+64,formatHeights=model.formats.map(f=>Math.max(58,lines(f.name,360,25,2).length*27+18));
  const formatBottom=formatStart+93+formatHeights.reduce((a,b)=>a+b,0);
  const H=Math.max(950,leftBottom,formatBottom)+125;
  if(W*H>18000000)throw Error('Report image is too large. Narrow the selected filters.');
  canvas.width=W;canvas.height=H;ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.textBaseline='middle';
  function text(value,x,y,{size=26,bold=false,color=colors.ink,align='left',max}={}){ctx.font=font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;const s=String(value);if(max)ctx.fillText(s,x,y,max);else ctx.fillText(s,x,y);}
  function rect(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}
  function line(x,y,w){rect(x,y,w,2,colors.line);}
  const number=n=>n===null||n===undefined?'Unknown':n.toLocaleString('en-US');
  const percent=n=>n===null||n===undefined?'Unknown':n.toFixed(1)+'%';
  function section(title,x,y,w){text(title,x,y,{size:30,bold:true});line(x,y+28,w);rect(x,y+27,72,4,colors.red);}
  // With a poster, it takes the place of the "Jan 12th shows" heading: 2:3 artwork beside the header and figure cards.
  const PH=303-24,PW=Math.round(PH*2/3),X0=model.poster?P+PW+36:P;
  if(model.poster){ctx.save();ctx.fillStyle='#e6e8ea';ctx.fillRect(P,24,PW,PH);const img=model.poster,s=Math.max(PW/img.naturalWidth,PH/img.naturalHeight),dw=img.naturalWidth*s,dh=img.naturalHeight*s;ctx.beginPath();ctx.rect(P,24,PW,PH);ctx.clip();ctx.drawImage(img,P+(PW-dw)/2,24+(PH-dh)/2,dw,dh);ctx.restore();ctx.strokeStyle='#c9ced1';ctx.lineWidth=2;ctx.strokeRect(P+1,25,PW-2,PH-2);}
  else text(model.title,P,61,{size:36,bold:true,color:colors.red});
  text('Data at '+model.central,RIGHT,36,{size:27,align:'right',bold:true});text(model.ist,RIGHT,77,{size:27,align:'right'});line(X0,110,RIGHT-X0);
  const cards=[['EST. TOTAL GROSS',dollars(model.summary.grossCents),'#fce8eb',colors.red],['BOOKED / HELD',number(model.summary.booked),'#fff0c8',colors.ink],['TOTAL OCCUPANCY',percent(model.summary.occupancy),'#f4f5f6',colors.ink],['THEATRES & SHOWS',`${number(model.summary.theaters)} / ${number(model.summary.shows)}`,'#f4f5f6',colors.ink]];
  const cardW=(RIGHT-X0-3*18)/4;
  cards.forEach(([label,value,bg,color],i)=>{const x=X0+i*(cardW+18);rect(x,143,cardW,160,bg);if(i<2)rect(x+20,143,cardW-40,5,i===0?colors.red:colors.gold);text(label,x+24,180,{size:24,bold:true});text(value,x+24,249,{size:62,bold:true,color,max:cardW-45});});
  section('STATE BREAKDOWN',P,start,L);section(`TOP ${model.theaters.length} GROSSING THEATRES`,RX,start,R);
  const stateX=[P+20,P+235,P+335,P+505,P+685,P+L-20];
  rect(P,start+50,L,43,colors.stripe);
  ['STATE','THEATRES','SHOWS','BOOKED','OCC.','EST. GROSS'].forEach((h,i)=>text(h,stateX[i],start+72,{size:20,bold:true,align:i?'right':'left'}));
  model.states.forEach((s,i)=>{const y=start+93+i*43;if(i%2)rect(P,y,L,43,colors.stripe);[s.name,s.theaters,s.shows,number(s.booked),percent(s.occupancy),dollars(s.grossCents)].forEach((v,k)=>text(v,stateX[k],y+22,{size:26,bold:k===0,align:k?'right':'left'}));});
  const sy=start+93+model.states.length*43;rect(P,sy,L,50,'#fbeff1');
  ['TOTAL',model.summary.theaters,model.summary.shows,number(model.summary.booked),percent(model.summary.occupancy),dollars(model.summary.grossCents)].forEach((v,k)=>text(v,stateX[k],sy+25,{size:25,bold:true,color:colors.red,align:k?'right':'left'}));
  const topX=[RX+20,RX+780,RX+940,RX+1050,RX+R-20];
  rect(RX,start+50,R,43,colors.stripe);
  ['THEATRE','EST. GROSS','BOOKED','SHOWS','OCC.'].forEach((h,i)=>text(h,topX[i],start+72,{size:20,bold:true,align:i?'right':'left'}));
  let y=start+93;
  model.theaters.forEach((t,i)=>{const h=theatreHeights[i];if(i%2)rect(RX,y,R,h,colors.stripe);text(theatreNames[i].text,topX[0],y+h/2,{size:theatreNames[i].size,bold:true});[dollars(t.grossCents),number(t.booked),t.shows,percent(t.occupancy)].forEach((v,k)=>text(v,topX[k+1],y+h/2,{size:27,bold:k===0,color:k===0?colors.red:colors.ink,align:'right'}));y+=h;});
  const cy=y+64;section('CHAIN SUMMARY',RX,cy,R);rect(RX,cy+50,R,43,colors.stripe);
  const chainX=[RX+20,RX+400,RX+525,RX+760,RX+960,RX+R-20];
  ['CHAIN','THEATRES','SHOWS','BOOKED','OCC.','EST. GROSS'].forEach((h,i)=>text(h,chainX[i],cy+72,{size:20,bold:true,align:i?'right':'left'}));
  model.chains.forEach((c,i)=>{const yy=cy+93+i*58;if(i%2)rect(RX,yy,R,58,colors.stripe);const label=lines(c.name,290,25,2);label.forEach((v,j)=>text(v,chainX[0],yy+(label.length===1?29:18+j*26),{size:25,bold:true}));[c.theaters,c.shows,number(c.booked),percent(c.occupancy),dollars(c.grossCents)].forEach((v,k)=>text(v,chainX[k+1],yy+29,{size:27,align:'right',bold:k===4}));});
  const fy=cy+93+model.chains.length*58+64;section('FORMAT BREAKDOWN',RX,fy,R);rect(RX,fy+50,R,43,colors.stripe);
  const formatX=[RX+20,RX+475,RX+690,RX+905,RX+R-20];
  ['FORMAT','SHOWS','BOOKED','OCC.','EST. GROSS'].forEach((h,i)=>text(h,formatX[i],fy+72,{size:20,bold:true,align:i?'right':'left'}));
  let frow=fy+93;
  model.formats.forEach((f,i)=>{const h=formatHeights[i],label=lines(f.name,360,25,2);if(i%2)rect(RX,frow,R,h,colors.stripe);label.forEach((v,j)=>text(v,formatX[0],frow+(label.length===1?h/2:19+j*27),{size:25,bold:true}));[f.shows,number(f.booked),percent(f.occupancy),dollars(f.grossCents)].forEach((v,k)=>text(v,formatX[k+1],frow+h/2,{size:27,align:'right',bold:k===3}));frow+=h;});
  const notes=`${model.demo?'DEMO - FICTIONAL THEATRES AND DATA. ':''}${model.poster?'Poster: TMDB. ':''}Booked/held and gross are estimates. Current filters applied. ${model.summary.countAgreement} count-agreement map(s) retain capacity/availability warnings.`;
  const coverage=`${model.summary.unknown} unresolved shows excluded; ${model.summary.unpriced} known maps without pricing. ${model.summary.unmappedCapacity} reported capacity positions absent from maps; not added to observed availability.`;
  line(P,H-75,W-2*P);text(notes,P,H-47,{size:19,color:'#62686d',max:W-2*P});text(coverage,P,H-20,{size:19,color:'#62686d',max:W-2*P});
  return canvas;
}
