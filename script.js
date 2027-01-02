let timetable = {};
let serviceConfig = {lastDeparture:"20:30",weekdayPeak:[["08:00","09:00"],["13:00","17:00"]]};
let intervalConfig = {};
let vehicleConfig = {};
const $ = id => document.getElementById(id);
const mins = value => { const [h,m]=value.split(":").map(Number); return h*60+m; };
const clockText = value => String(Math.floor(value/60)).padStart(2,"0")+":"+String(value%60).padStart(2,"0");
const todayIsWeekend = () => ["Sat","Sun"].includes(new Intl.DateTimeFormat("en-US",{timeZone:"Europe/Prague",weekday:"short"}).format(new Date()));
const rush = m => (serviceConfig.weekdayPeak||[["08:00","09:00"],["13:00","17:00"]]).some(([a,b])=>m>=mins(a)&&m<mins(b));
function intervalFor(line, minute, weekend) {
  const cfg=intervalConfig[line]||{};
  if (weekend) return cfg.weekend||30;
  return rush(minute)?(cfg.peak||20):(cfg.offPeak||30);
}
function seededShuffle(values,seed) {
 const out=values.slice(); let state=seed>>>0;
 for(let i=out.length-1;i>0;i--){state=(state*1664525+1013904223)>>>0;const j=state%(i+1);[out[i],out[j]]=[out[j],out[i]];}
 return out;
}
function dateSeed() {
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Prague",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 return date.replace(/-/g,"").split("").reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,7);
}
function buildDepartures() {
 const weekend=todayIsWeekend(),result=[];
 // Daily deterministic shuffle: fleet numbers change each Prague calendar day,
 // but remain fixed for each assigned vehicle throughout that day.
 const seed=dateSeed();
 const dailyNumbers={
  "17":Array.from({length:16},(_,i)=>1501+i),
  "22":seededShuffle(Array.from({length:17},(_,i)=>2701+i),seed^0x22a11),
  "63":[],
  "74":[],
  "23":seededShuffle(Array.from({length:21},(_,i)=>2501+i),seed^0x2301).slice(0,3).concat(seededShuffle(Array.from({length:17},(_,i)=>2701+i),seed^0x2302).slice(0,1))
 };
 const shared63to74=seededShuffle(Array.from({length:18},(_,i)=>2601+i),seed^0x6374);
 dailyNumbers["63"]=shared63to74.slice(0,9);
 dailyNumbers["74"]=shared63to74.slice(9);

 Object.entries(timetable).forEach(([line,dirs])=>{
  dirs.forEach(dir=>{
   let t=mins(weekend?dir.weekendFirst:dir.weekdayFirst),guard=0;
   while(t<=mins(serviceConfig.lastDeparture||"20:30")&&guard++<100){
    const interval=intervalFor(line,t,weekend);
    const trip={line,dir,time:t,interval,arrival:t+dir.stops[dir.stops.length-1][1]};
    trip.delayMinutes=delayForTrip(trip);
    result.push(trip);t+=interval;
   }
  });
  // Courses belong to vehicles, not to directions. Assign every departure
  // from both directions to the same fleet, respecting a five-minute
  // terminal turnaround before a vehicle can start its next trip.
  const trips=result.filter(x=>x.line===line);
  const vehicleCount=line==="17"?16:(line==="23"?(weekend?3:4):(line==="74"?2:(weekend?1:2)));
  const fleet=Array.from({length:vehicleCount},(_,i)=>({
   id:line+"-"+String(i+1).padStart(2,"0"),
   location:line==="17"?(timetable[line][0]?.from||"Pánská"):null,
   availableAt:-Infinity
  }));
  [...trips].sort((a,b)=>a.time-b.time||a.dir.id.localeCompare(b.dir.id)).forEach(trip=>{
   let vehicleIndex;
   if(line==="17"){
    // A course may only depart from the terminal where its previous trip ended.
    // This keeps the Pánská <-> Sminov, sídliště cycle physically consistent.
    vehicleIndex=fleet.findIndex(v=>v.location===trip.dir.from&&v.availableAt<=trip.time);
    if(vehicleIndex<0){
     // Use an unused vehicle at the correct starting terminal before reporting
     // a timetable conflict; all line-17 vehicles start at Pánská.
     vehicleIndex=fleet.findIndex(v=>v.location===trip.dir.from&&v.availableAt===-Infinity);
    }
    if(vehicleIndex<0)return;
   }else{
    vehicleIndex=fleet.findIndex(v=>v.availableAt<=trip.time);
    if(vehicleIndex<0)vehicleIndex=fleet.indexOf(fleet.reduce((best,v)=>v.availableAt<best.availableAt?v:best,fleet[0]));
   }
   const v=fleet[vehicleIndex];
   trip.scheduledTime=trip.time;
   trip.vehicleId=v.id;
   trip.arrival=trip.time+trip.dir.stops[trip.dir.stops.length-1][1];
   v.availableAt=trip.arrival+5;
   if(line==="17")v.location=trip.dir.to;
  });
  const cfg=vehicleConfig[line]||{type:"Neznámý typ",fleetNumbers:[]};
  const numbers=dailyNumbers[line]||[];
  fleet.forEach((v,i)=>{
   v.fleetNumber=line==="23"&&weekend&&i===2?numbers[3]:(numbers[i]??(line==="22"?2701+i:2601+i));
   v.type=line==="17"?"Škoda 45T":line==="23"?(weekend?(i===2?"Solaris Urbino Electric 12":"SOR NS 12"):(i===3?"Solaris Urbino Electric 12":"SOR NS 12")):cfg.type;
  });
  trips.forEach(trip=>{
   const v=fleet.find(x=>x.id===trip.vehicleId);
   trip.fleetNumber=v.fleetNumber;trip.vehicleType=v.type;
  });
 });
 return result.sort((a,b)=>a.time-b.time||a.line.localeCompare(b.line));
}
let departures=[];
let selectedVehicleId=null;
let selectedLine=null;
let selectedStop=null;
function stableHash(value) {
  let hash=2166136261;
  for(let i=0;i<value.length;i++){hash^=value.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return hash>>>0;
}
function delayForTrip(trip) {
  const seed=stableHash(dateSeed()+"|"+trip.line+"|"+trip.dir.id+"|"+trip.time);
  const bucket=seed%100,value=(seed>>>7)%1000;
  // 82% on time, 15% delayed by 1-4 minutes, 3% delayed by 5-10 minutes.
  if(bucket<82)return 0;
  if(bucket<97)return 1+(value%4);
  return 5+(value%6);
}
const mobileTimelineCache=new WeakMap();
function buildTripTimeline(trip) {
  const mobileMode=window.matchMedia("(max-width: 700px)").matches;
  if(mobileMode&&mobileTimelineCache.has(trip))return mobileTimelineCache.get(trip);
  const stops=trip.dir.stops,actualTimes=[trip.time],delays=[0];
  let delay=0;
  for(let i=1;i<stops.length;i++){
    const scheduled=trip.time+stops[i][1];
    // The vehicle leaves the first stop on time and cannot gain delay
    // before completing the second stop.
    if(i<2) delay=0;
    else if(i===2) delay=delayForTrip(trip);
    else {
      const seed=stableHash(dateSeed()+"|"+trip.line+"|"+trip.dir.id+"|"+trip.time+"|change|"+i);
      const change=[-1,0,1][seed%3];
      delay=Math.max(0,Math.min(10,delay+change));
    }
    // Apply the updated delay directly: a vehicle can recover one minute
    // and return to its scheduled time at the next stop.
    const actual=scheduled+delay;
    delay=Math.max(0,Math.min(10,actual-scheduled));
    actualTimes.push(actual);
    delays.push(delay);
  }
  const timeline={actualTimes,delays};
  if(mobileMode)mobileTimelineCache.set(trip,timeline);
  return timeline;
}
function delayAtStop(trip,index,now) {
  const timeline=buildTripTimeline(trip);
  if(index<0||now<timeline.actualTimes[index])return 0;
  let current=0;
  for(let i=0;i<timeline.actualTimes.length;i++){
    if(now>=timeline.actualTimes[i])current=i;else break;
  }
  return timeline.delays[Math.min(current,timeline.delays.length-1)];
}
function getTripPosition(trip,now) {
  const timeline=buildTripTimeline(trip),stops=trip.dir.stops;
  if(now<trip.time||now>timeline.actualTimes[timeline.actualTimes.length-1])return null;
  let index=0;
  while(index<stops.length-1&&now>=timeline.actualTimes[index+1])index++;
  const current=stops[index],next=stops[Math.min(index+1,stops.length-1)];
  const start=timeline.actualTimes[index],end=timeline.actualTimes[Math.min(index+1,stops.length-1)];
  const progress=end===start?0:Math.max(0,Math.min(1,(now-start)/(end-start)));
  let mapX=null,mapY=null,mapAngle=null;
  if(trip.line==="63"){
    const forward=[
      [[1102,319],[998,319]],
      [[998,319],[912,319],[947,363],[1012,363]],
      [[1012,363],[1060,363],[1093,432]],
      [[1093,432],[1095,527]],
      [[1095,527],[1078,611]],
      [[1078,611],[966,640],[967,710]],
      [[967,710],[967,660],[889,600],[867,607],[830,607]]
    ];
    const reverse=trip.dir.from==="OC Euronea";
    // Reverse trips must traverse the forward route legs in reverse order,
    // not merely reverse the coordinates of the same leg index.
    let leg=reverse?forward[forward.length-1-index]:forward[index];
    leg=leg||forward[forward.length-1];
    if(reverse)leg=leg.slice().reverse();
    const lengths=[];let total=0;
    for(let k=1;k<leg.length;k++){const d=Math.hypot(leg[k][0]-leg[k-1][0],leg[k][1]-leg[k-1][1]);lengths.push(d);total+=d;}
    let target=total*progress,segment=0;
    while(segment<lengths.length-1&&target>lengths[segment]){target-=lengths[segment];segment++;}
    const a=leg[segment],b=leg[segment+1],f=lengths[segment]?target/lengths[segment]:0;
    mapX=a[0]+(b[0]-a[0])*f;mapY=a[1]+(b[1]-a[1])*f;
    mapAngle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
  } else if(trip.line==="74"){
    const forward=[[830,737],[967,710],[1078,611],[1301,589],[1301,490],[1301,393],[1392,391],[1536,363],[1566,318],[1472,318],[1372,318],[1215,318],[1102,318]];
    const path=trip.dir.from==="Lamovská"?forward.slice().reverse():forward;
    const a=path[index],b=path[Math.min(index+1,path.length-1)];
    mapX=a[0]+(b[0]-a[0])*progress;mapY=a[1]+(b[1]-a[1])*progress;
    mapAngle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
  }
  else if(trip.line==="17"){
    const forward=[[369,155],[708,318],[998,318],[1102,318],[1093,432],[1095,527],[1210,700],[1240,780],[1450,780],[1590,690],[1650,550],[1651,318],[1770,315]];
    const path=trip.dir.from==="Sminov, sídliště"?forward.slice().reverse():forward;
    const a=path[index],b=path[Math.min(index+1,path.length-1)];
    mapX=a[0]+(b[0]-a[0])*progress;mapY=a[1]+(b[1]-a[1])*progress;
    mapAngle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
  }
  else if(trip.line==="23"){
    const forward=[[747,1090],[731,971],[816,884],[816,777],[715,750],[830,737],[967,710],[1078,611],[1112,578],[1095,527],[1093,432],[1102,319],[1215,318],[1241,268],[1164,150],[1151,203]];
    const path=trip.dir.from==="Avion"?forward.slice().reverse():forward;
    const a=path[index],b=path[Math.min(index+1,path.length-1)];
    mapX=a[0]+(b[0]-a[0])*progress;mapY=a[1]+(b[1]-a[1])*progress;
    mapAngle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
  }
  return {stop:current[0],next:next[0],progress,mapX,mapY,mapAngle,atStop:progress===0,elapsed:now-trip.time,index,delayMinutes:timeline.delays[index]};
}
function activeTrips(now) {
 const active=departures.map(trip=>({...trip,position:getTripPosition(trip,now),vehicle:trip.fleetNumber,vehicleType:trip.vehicleType})).filter(t=>t.position);
 const byVehicle=new Map();
 active.forEach(trip=>{
  const previous=byVehicle.get(trip.vehicleId);
  if(!previous||trip.time>previous.time)byVehicle.set(trip.vehicleId,trip);
 });
 return [...byVehicle.values()];
}
function getStopDepartures(now,stop,lineFilter) {
 const events=[];
 departures.forEach(trip=>{
  if(lineFilter!=="all"&&trip.line!==lineFilter)return;
  const timeline=buildTripTimeline(trip);
  let currentIndex=-1;
  for(let i=0;i<timeline.actualTimes.length;i++){
   if(now>=timeline.actualTimes[i])currentIndex=i;else break;
  }
  const currentDelay=currentIndex>=1?timeline.delays[currentIndex]:0;
  trip.dir.stops.slice(0,-1).forEach(([name,offset],index)=>{
   if(stop!=="all"&&name!==stop)return;
   const delay=(currentIndex>=1&&index>=currentIndex)?currentDelay:0;
   const time=trip.time+offset;
   const actualTime=time+delay;
   if(actualTime>=now)events.push({time,actualTime,delay,line:trip.line,dir:trip.dir,stop:name,vehicle:trip.fleetNumber,vehicleId:trip.vehicleId,type:trip.vehicleType});
  });
 });
 return events.sort((a,b)=>a.time-b.time).slice(0,10);
}
function getNext(now){return getStopDepartures(now,"Centrum","all");}
function pragueMinutes() {
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Prague",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const h=Number(parts.find(p=>p.type==="hour").value),m=Number(parts.find(p=>p.type==="minute").value);
  return h*60+m;
}
function updateClock() {
  const d=new Date();
  $("clock").textContent=new Intl.DateTimeFormat("cs-CZ",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false,timeZone:"Europe/Prague"}).format(d);
  $("dateLabel").textContent=new Intl.DateTimeFormat("cs-CZ",{weekday:"long",day:"numeric",month:"long",timeZone:"Europe/Prague"}).format(d);
}
function renderStats(now,active,next) {
  $("activeCount").textContent=active.length;
  $("lineCount").textContent=new Set(active.map(x=>x.line)).size;
  if(next.length){$("nextDeparture").textContent=clockText(next[0].time);$("nextDepartureInfo").textContent="Linka "+next[0].line+" · "+next[0].stop;}
  else {$("nextDeparture").textContent="—";$("nextDepartureInfo").textContent="Dnešní odjezdy skončily";}
  const weekend=todayIsWeekend(), time=now%1440;
  let label=time<480?"Před zahájením provozu":time>1230?"Po skončení provozu":weekend?"Víkendový provoz":rush(time)?"Špičkový provoz":"Mimo špičku";
  $("serviceLabel").textContent=label;
  $("serviceSub").textContent=weekend?"Víkend · intervaly 30 minut":"Pracovní den · intervaly podle období";
}
function renderCompact(next,now) {
 const host=$("compactDepartures");
 if(!host)return;
 if(!next.length){host.innerHTML='<div class="empty-state">Dnes už nejsou naplánované žádné odjezdy.</div>';return;}
 host.innerHTML=next.map(d=>'<div class="departure-item"><span class="dep-time">'+clockText(d.time)+'</span><span class="line-badge '+(d.line==="17"?"dark-green":d.line==="22"?"green":d.line==="63"?"orange":d.line==="74"?"brown":"light-brown")+'">'+d.line+'</span><span class="dep-destination"><b>'+d.stop+' → '+d.dir.to+'</b><small>'+d.type+' · <b class="fleet-inline">'+d.vehicle+'</b> <span class="vehicle-code">'+d.vehicleId+'</span></small></span></div>').join("");
}
function renderVehicles(active) {
  const sorted=[...active].sort((a,b)=>Number(a.line)-Number(b.line)||String(a.vehicleId).localeCompare(String(b.vehicleId),undefined,{numeric:true}));
  const html=sorted.length?sorted.map((v,i)=>'<article class="vehicle-card"><div class="vehicle-symbol '+(v.line==="17"?"dark-green":v.line==="22"?"green":v.line==="63"?"orange":v.line==="74"?"brown":"light-brown")+'">▰</div><div class="vehicle-info"><b>Linka '+v.line+' · '+v.vehicle+' <span class="vehicle-code">'+v.vehicleId+'</span></b><small>'+v.vehicleType+' · '+v.position.stop+' → '+v.dir.to+'</small></div><span class="vehicle-state">V PROVOZU</span></article>').join(""):'<div class="empty-state">V tuto chvíli není podle jízdního řádu žádné vozidlo na trase.</div>';
  if($("vehicleGrid"))$("vehicleGrid").innerHTML=html;
  if($("fullVehicleGrid"))$("fullVehicleGrid").innerHTML=html;
  if($("vehicleUpdated"))$("vehicleUpdated").textContent="Aktualizováno "+($("clock")?.textContent||"");
}
function renderMap(active) {
  const host=$("mapStops");
  const points=[
    {name:"Centrum",x:967,y:710,lines:["22","63","74","23"]},
    {name:"Pánská",x:369,y:155,lines:["17"]},
    {name:"Malířka",x:708,y:318,lines:["17"]},
    {name:"Dinocesta Ana",x:1651,y:318,lines:["17"]},
    {name:"Sminov, sídliště",x:1770,y:315,lines:["17"]},
    {name:"Hlavní nádraží",x:1029,y:772,lines:["22"]},
    {name:"Nové dvory",x:1209,y:784,lines:["17","22"]},
    {name:"Lesní",x:1431,y:784,lines:["17","22"]},
    {name:"NC Ana",x:1581,y:685,lines:["17","22"]},
    {name:"Česká",x:1648,y:503,lines:["17","22"]},
    {name:"Nová Čtvrť",x:1730,y:454,lines:["22"]},
    {name:"Strnadova",x:1785,y:393,lines:["22"]},
    {name:"Lamovská",x:1102,y:319,lines:["17","63","74","23"]},
    {name:"Nové Mlýny",x:998,y:319,lines:["17","63"]},
    {name:"Novoměstská",x:1012,y:363,lines:["63"]},
    {name:"Kašparova",x:1093,y:432,lines:["17","63","23"]},
    {name:"Laciná",x:1095,y:527,lines:["17","63","23"]},
    {name:"Okružní",x:1078,y:611,lines:["63","74","23"]},
    {name:"OC Euronea",x:830,y:607,lines:["63"]},
    {name:"Kolombus",x:830,y:737,lines:["74","23"]},
    {name:"ZŠ Ana",x:1301,y:589,lines:["74"]},
    {name:"Černínská",x:1301,y:490,lines:["74"]},
    {name:"Bazén",x:1301,y:393,lines:["74"]},
    {name:"Sídliště Lamovská",x:1392,y:391,lines:["74"]},
    {name:"Školní",x:1536,y:363,lines:["74"]},
    {name:"VŠ umění",x:1566,y:318,lines:["74"]},
    {name:"Mlýnská",x:1472,y:318,lines:["74"]},
    {name:"Lamovské náměstí",x:1372,y:318,lines:["74"]},
    {name:"K náměstí",x:1215,y:318,lines:["74","23"]},
    {name:"Lázně",x:747,y:1090,lines:["23"]},
    {name:"Sminov, smyčka",x:731,y:971,lines:["23"]},
    {name:"Arturova",x:816,y:884,lines:["23"]},
    {name:"Nové nádraží",x:816,y:777,lines:["23"]},
    {name:"U nádraží",x:715,y:750,lines:["23"]},
    {name:"Na mostě",x:1112,y:578,lines:["17","23"]},
    {name:"Halasova",x:1241,y:268,lines:["23"]},
    {name:"Food-court",x:1164,y:150,lines:["23"]},
    {name:"Avion",x:1151,y:203,lines:["23"]}
  ];
  const byName=new Map(points.map(p=>[p.name,p]));
  const routePaths={
    "17":"M369 155 L555 318 L708 318 L998 318 L1102 318 L1093 432 L1095 527 L1112 578 L1112 622 L1210 700 L1240 780 L1450 780 L1581 685 L1648 503 L1651 318 L1770 315",
    "22":"M963 710 L963 708 L1030 713 L1027 782 L1445 782 L1586 685 L1630 505 L1685 490 L1730 455 L1785 435 L1783 386",
    "63":"M1102 319 L998 319 L912 319 L947 363 L1012 363 L1060 363 L1093 432 L1095 527 L1078 611 L966 640 L967 710 L967 660 L889 600 L867 607 L830 607",
    "74":"M830 737 L967 710 L1078 611 L1301 589 L1301 490 L1301 393 L1392 391 L1536 363 L1566 318 L1472 318 L1372 318 L1215 318 L1102 318",
    "23":"M747 1090 L706 1090 L706 971 L731 971 L805 964 L816 915 L816 884 L816 777 L715 750 L830 737 L967 710 L1078 611 L1112 578 L1095 527 L1093 432 L1102 319 L1215 318 L1241 268 L1164 150 L1151 203"
  };
  const route=selectedLine&&routePaths[selectedLine]?'<svg class="map-route-overlay" viewBox="0 0 2048 1245" preserveAspectRatio="none" aria-hidden="true"><path class="map-route-path route-'+selectedLine+'" d="'+routePaths[selectedLine]+'"/></svg>':'';
  const stopButtons=points.map(p=>{
    const active=p.lines.includes(selectedLine);
    return '<button type="button" class="map-stop-icon '+(active?'on-selected-route':'')+(selectedStop===p.name?' selected':'')+'" data-stop="'+p.name+'" style="left:'+(p.x/2048*100)+'%;top:'+(p.y/1245*100)+'%" aria-label="Zastávka '+p.name+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v14H5zM8 17v4m8-4v4M8 7h8m-8 4h8" /></svg></button>';
  }).join("");
  const vehicleDots=active.map(v=>{
    const a=byName.get(v.position.stop),b=byName.get(v.position.next)||a;
    if(!a)return "";
    const x=v.position.mapX??(a.x+(b.x-a.x)*v.position.progress),y=v.position.mapY??(a.y+(b.y-a.y)*v.position.progress);
    const angle=v.position.mapAngle??Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
    return '<button type="button" class="map-vehicle line-'+v.line+'" data-vehicle-id="'+v.vehicleId+'" aria-label="Podrobnosti vozidla linky '+v.line+', '+v.vehicle+'" style="left:'+(x/2048*100)+'%;top:'+(y/1245*100)+'%"><span class="vehicle-arrow" style="transform:rotate('+angle+'deg)">➤</span><b>'+v.line+'</b></button>';
  }).join("");
  const stop=points.find(p=>p.name===selectedStop);
  const popup=stop?'<div class="map-stop-popup" style="left:'+(stop.x/2048*100)+'%;top:'+(stop.y/1245*100)+'%"><button type="button" class="stop-popup-close" aria-label="Zavřít">×</button><b>'+stop.name+'</b><small>Jezdí zde linky</small><div>'+stop.lines.map(n=>'<button type="button" class="popup-line line-'+n+'" data-popup-line="'+n+'">'+n+'</button>').join("")+'</div></div>':'';
  if(window.matchMedia("(max-width: 700px)").matches){
    // On phones, keep the static route and stop markers in the DOM. Only
    // replace the lightweight vehicle layer when the simulation advances.
    if(!host.querySelector(".map-static-layer")){
      host.innerHTML='<div class="map-static-layer"></div><div class="map-vehicle-layer"></div>';
      host.dataset.mobileStaticKey="";
    }
    const staticKey=(selectedLine||"")+"|"+(selectedStop||"");
    if(host.dataset.mobileStaticKey!==staticKey){
      host.querySelector(".map-static-layer").innerHTML=route+stopButtons+popup;
      host.dataset.mobileStaticKey=staticKey;
    }
    host.querySelector(".map-vehicle-layer").innerHTML=vehicleDots;
    if(host.dataset.mobilePopupHandler!=="1"){
      host.dataset.mobilePopupHandler="1";
      host.addEventListener("click",e=>{
        const lineButton=e.target.closest("[data-popup-line]");
        if(lineButton){
          e.stopPropagation();selectedLine=lineButton.dataset.popupLine;selectedStop=null;selectedVehicleId=null;
          updateMapLineButtons();renderMap(activeTrips(pragueMinutes()));
          const panel=$("vehicleDetail");if(panel)panel.remove();return;
        }
        const closeButton=e.target.closest(".stop-popup-close");
        if(closeButton){
          e.stopPropagation();selectedStop=null;renderMap(activeTrips(pragueMinutes()));
        }
      });
    }
    return;
  }
  host.innerHTML=route+stopButtons+vehicleDots+popup;
  host.querySelectorAll("[data-popup-line]").forEach(b=>b.addEventListener("click",e=>{e.stopPropagation();selectedLine=b.dataset.popupLine;selectedStop=null;selectedVehicleId=null;updateMapLineButtons();renderMap(activeTrips(pragueMinutes()));const panel=$("vehicleDetail");if(panel)panel.remove();}));
  host.querySelector(".stop-popup-close")?.addEventListener("click",e=>{e.stopPropagation();selectedStop=null;renderMap(activeTrips(pragueMinutes()));});
}
function renderVehicleDetail(active) {
  const schematic=$("schematic");
  let panel=$("vehicleDetail");
  const vehicle=active.find(v=>v.vehicleId===selectedVehicleId);
  if(!vehicle){if(panel)panel.remove();return;}
  if(!panel){panel=document.createElement("section");panel.id="vehicleDetail";panel.className="vehicle-detail";schematic.appendChild(panel);}
  const points={"Pánská":[369,155],"Malířka":[708,318],"Dinocesta Ana":[1651,318],"Sminov, sídliště":[1770,315],"Lázně":[747,1090],"Sminov, smyčka":[731,971],"Arturova":[816,884],"Nové nádraží":[816,777],"U nádraží":[715,750],"Na mostě":[1112,578],"Halasova":[1241,268],"Food-court":[1164,150],"Avion":[1151,203],"Centrum":[967,710],"Hlavní nádraží":[1029,772],"Nové dvory":[1209,784],"Lesní":[1431,784],"NC Ana":[1581,685],"Česká":[1648,503],"Nová Čtvrť":[1730,454],"Strnadova":[1785,393],"Lamovská":[1102,319],"Nové Mlýny":[998,319],"Novoměstská":[1012,363],"Kašparova":[1093,432],"Laciná":[1095,527],"Okružní":[1078,611],"OC Euronea":[830,607],"Kolombus":[830,737],"ZŠ Ana":[966,639],"Černínská":[1301,589],"Bazén":[1301,393],"Sídliště Lamovská":[1392,391],"Školní":[1536,363],"VŠ umění":[1566,318],"Mlýnská":[1472,318],"Lamovské náměstí":[1372,318],"K náměstí":[1215,318],"Lamovská":[1102,319]};
  const a=points[vehicle.position.stop]||points[vehicle.dir.from],b=points[vehicle.position.next]||a;
  const x=vehicle.position.mapX??(a[0]+(b[0]-a[0])*vehicle.position.progress),y=vehicle.position.mapY??(a[1]+(b[1]-a[1])*vehicle.position.progress);
  panel.style.left=(x/2048*100)+"%";panel.style.top=(y/1245*100)+"%";panel.style.right="auto";panel.style.bottom="auto";
  const currentIndex=vehicle.position.index,delay=vehicle.position.delayMinutes||0;
  const rows=vehicle.dir.stops.map(([name,offset],index)=>{
    const passed=index<currentIndex,shownTime=vehicle.time+offset;
    const delayLabel=(!passed&&delay>0&&index>=currentIndex)?'<span class="stop-delay">+'+delay+'</span> ':'';
    return '<div class="vehicle-timetable-row '+(passed?'passed':'')+'"><span>'+name+'</span><b>'+delayLabel+clockText(shownTime)+'</b></div>';
  }).join("");
  const status=delay===0?'<span class="vehicle-delay-status on-time">Včas</span>':'<span class="vehicle-delay-status minor">+'+delay+' min</span>';
  panel.innerHTML='<button type="button" class="vehicle-detail-close" aria-label="Zavřít">×</button><div class="vehicle-detail-status">'+status+'</div><div class="eyebrow">PODROBNOSTI VOZIDLA</div><h3>Linka '+vehicle.line+'</h3><div class="vehicle-detail-course">Kurz '+vehicle.vehicleId+'</div><div class="vehicle-detail-type">'+vehicle.vehicleType+' · '+vehicle.vehicle+'</div><div class="vehicle-detail-route">'+vehicle.dir.from+' → '+vehicle.dir.to+'</div><div class="vehicle-detail-heading">Jízdní řád vozidla</div><div class="vehicle-timetable">'+rows+'</div>';
  panel.querySelector(".vehicle-detail-close").addEventListener("click",()=>{selectedVehicleId=null;selectedLine=null;selectedStop=null;panel.remove();updateMapLineButtons();renderMap(activeTrips(pragueMinutes()));});
}
let lastDeparturesMarkup="";
function renderDeparturesTable(now) {
 if(!$("departureRows"))return;
 const line=$("departureFilter")?.value||"all",stop=$("stopFilter")?.value||"Centrum";
 const list=getStopDepartures(now,stop,line);
 const markup=list.map(d=>'<tr><td class="table-time">'+clockText(d.time)+'</td><td><span class="table-route '+(d.line==="17"?"dark-green":d.line==="22"?"green":d.line==="63"?"orange":d.line==="74"?"brown":"light-brown")+'">'+d.line+'</span></td><td>'+d.dir.to+'</td><td>'+d.stop+'</td><td><b>'+d.vehicle+' <span class="vehicle-code">'+d.vehicleId+'</span></b></td><td><span class="status-tag '+(d.delay===0?'on-time':d.delay<=7?'minor':'major')+'">'+(d.delay===0?'Včas':'+'+d.delay+' min')+'</span></td></tr>').join("")||'<tr><td colspan="6" class="empty-state">Žádné další odjezdy pro vybranou zastávku.</td></tr>';
 // Avoid replacing identical rows every seven seconds; this prevents visible flashing.
 if(markup!==lastDeparturesMarkup){$("departureRows").innerHTML=markup;lastDeparturesMarkup=markup;}
}
function populateStopFilter() {
 const select=$("stopFilter");if(!select)return;
 const current=select.value||"Centrum";
 const stops=[...new Set(Object.values(timetable).flat().flatMap(d=>d.stops.slice(0,-1).map(s=>s[0])))].sort((a,b)=>a.localeCompare(b,"cs"));
 select.innerHTML=stops.map(s=>'<option value="'+s+'">'+s+'</option>').join("");
 select.value=stops.includes(current)?current:(stops.includes("Centrum")?"Centrum":stops[0]||"");
}
function updateMapLineButtons(){document.querySelectorAll("[data-line-toggle]").forEach(b=>{const on=b.dataset.lineToggle===selectedLine;b.classList.toggle("active",on);b.setAttribute("aria-pressed",String(on));});}
let lastRenderedMinute=null;
function render() {
  updateClock();
  const now=pragueMinutes();
  // Timetable and vehicle positions have minute precision. Do not rebuild the
  // whole map and departure lists every seven seconds when nothing can change.
  if(now===lastRenderedMinute)return;
  lastRenderedMinute=now;
  const active=activeTrips(now), next=getNext(now);
  renderStats(now,active,next);renderCompact(next,now);renderVehicles(active);renderMap(active);renderVehicleDetail(active);updateMapLineButtons();renderDeparturesTable(now);
}
function showView(name) {
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+name));
  document.querySelectorAll(".nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  $("pageTitle").textContent={live:"Živý provoz",departures:"Odjezdy",vehicles:"Vozidla",search:"Vyhledávání"}[name]||"DPMA LIVE";
}
async function initialize() {
  const response=await fetch("timetable.json");
  if(!response.ok) throw new Error("Nepodařilo se načíst timetable.json");
  const data=await response.json();
  serviceConfig=data.service||serviceConfig;
  Object.entries(data.lines||{}).forEach(([line,definition])=>{
    intervalConfig[line]=definition.intervals||{};
    vehicleConfig[line]=definition.vehicle||{};
    timetable[line]=(definition.directions||[]).map((direction,index)=>({
      id:line+(index===0?"A":"B"),
      from:direction.from,
      to:direction.to,
      weekdayFirst:direction.firstDeparture,
      weekendFirst:direction.firstDeparture,
      stops:direction.stops
    }));
  });
  departures=buildDepartures();
  populateStopFilter();
  render();
}

function searchVehicle(query) {
  const value=query.trim().toLocaleLowerCase("cs-CZ");
  const host=$("vehicleSearchResult");
  if(!value){host.innerHTML='<div class="empty-state">Zadej evidenční číslo, kurz nebo typ vozidla.</div>';return;}
  const vehicles=new Map();
  departures.forEach(trip=>{
    if(!vehicles.has(trip.vehicleId))vehicles.set(trip.vehicleId,{vehicleId:trip.vehicleId,fleetNumber:trip.fleetNumber,type:trip.vehicleType,line:trip.line});
  });
  const matches=[...vehicles.values()].filter(v=>
    String(v.fleetNumber).toLocaleLowerCase("cs-CZ").includes(value)||
    v.vehicleId.toLocaleLowerCase("cs-CZ").includes(value)||
    v.type.toLocaleLowerCase("cs-CZ").includes(value)
  ).sort((a,b)=>String(a.fleetNumber).localeCompare(String(b.fleetNumber),undefined,{numeric:true}));
  if(!matches.length){host.innerHTML='<div class="empty-state">Žádné vozidlo odpovídající hledání nebylo nalezeno.</div>';return;}
  const now=pragueMinutes(),active=activeTrips(now);
  const results=matches.map(v=>{
    const running=active.find(t=>t.vehicleId===v.vehicleId);
    if(running){
      const lastIndex=running.dir.stops.length-1;
      if(running.position.atStop&&(running.position.index===0||running.position.index===lastIndex)){
        const stop=running.position.index===0?running.dir.from:running.dir.to;
        return {vehicle:v,status:"terminal",stop,trip:running};
      }
      return {vehicle:v,status:"running",trip:running};
    }
    const vehicleTrips=departures.filter(t=>t.vehicleId===v.vehicleId);
    let terminal=null;
    vehicleTrips.forEach(trip=>{
      const timeline=buildTripTimeline(trip),end=timeline.actualTimes[timeline.actualTimes.length-1];
      if(now>=end&&now<=end+5&&(!terminal||end>terminal.end))terminal={trip,end};
    });
    if(terminal){
      const trip=terminal.trip,last=trip.dir.stops[trip.dir.stops.length-1][0];
      return {vehicle:v,status:"terminal",stop:last,trip};
    }
    return {vehicle:v,status:"off"};
  });
  host.innerHTML=results.map(result=>{
    const v=result.vehicle;
    const state=result.status==="running"?
      '<span class="search-status running">V PROVOZU</span>':
      result.status==="terminal"?
      '<span class="search-status terminal">NA KONEČNÉ · '+result.stop+'</span>':
      '<span class="search-status off">Vůz v provozu není</span>';
    const action=result.status==="running"?
      '<button type="button" class="primary-button search-map-button" data-search-vehicle="'+v.vehicleId+'">Ukázat na mapě</button>':"";
    const detail=result.status==="running"?
      '<small>Linka '+result.trip.line+' · '+result.trip.position.stop+' → '+result.trip.dir.to+'</small>':
      result.status==="terminal"?
      '<small>Linka '+result.trip.line+' · konečná '+result.stop+'</small>':
      '<small>Linka '+v.line+'</small>';
    return '<article class="search-vehicle-card"><div class="search-vehicle-main"><div><b>'+v.fleetNumber+'</b><span class="vehicle-code">'+v.vehicleId+'</span></div><strong>'+v.type+'</strong>'+detail+'</div><div class="search-vehicle-actions">'+state+action+'</div></article>';
  }).join("");
  host.querySelectorAll("[data-search-vehicle]").forEach(button=>button.addEventListener("click",()=>{
    const vehicleId=button.dataset.searchVehicle,now=pragueMinutes(),active=activeTrips(now);
    if(!active.some(v=>v.vehicleId===vehicleId))return;
    selectedVehicleId=vehicleId;
    const vehicle=active.find(v=>v.vehicleId===vehicleId);
    selectedLine=vehicle.line;selectedStop=null;
    showView("live");
    renderMap(active);renderVehicleDetail(active);updateMapLineButtons();
  }));
}

document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
$("vehicleSearchForm")?.addEventListener("submit",event=>{event.preventDefault();searchVehicle($("vehicleSearchInput").value);});
$("mapStops").addEventListener("click",event=>{
  if(suppressMapClick){suppressMapClick=false;return;}
  const vehicle=event.target.closest("[data-vehicle-id]");
  if(vehicle){event.stopPropagation();selectedVehicleId=vehicle.dataset.vehicleId;selectedLine=vehicle.classList.contains("line-17")?"17":vehicle.classList.contains("line-22")?"22":vehicle.classList.contains("line-23")?"23":vehicle.classList.contains("line-63")?"63":vehicle.classList.contains("line-74")?"74":null;selectedStop=null;const active=activeTrips(pragueMinutes());renderMap(active);renderVehicleDetail(active);updateMapLineButtons();return;}
  const stop=event.target.closest("[data-stop]");
  if(stop){event.stopPropagation();selectedStop=stop.dataset.stop;selectedVehicleId=null;const panel=$("vehicleDetail");if(panel)panel.remove();renderMap(activeTrips(pragueMinutes()));return;}
  if(event.target.closest(".map-stop-popup"))return;
  selectedLine=null;selectedStop=null;selectedVehicleId=null;
  const panel=$("vehicleDetail");if(panel)panel.remove();
  updateMapLineButtons();renderMap(activeTrips(pragueMinutes()));
});
document.querySelectorAll("[data-line-toggle]").forEach(button=>button.addEventListener("click",()=>{
  const line=button.dataset.lineToggle;
  selectedLine=selectedLine===line?null:line;selectedStop=null;selectedVehicleId=null;
  const panel=$("vehicleDetail");if(panel)panel.remove();
  updateMapLineButtons();renderMap(activeTrips(pragueMinutes()));
}));
document.querySelectorAll("[data-open]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.open)));
$("departureFilter").addEventListener("change",()=>renderDeparturesTable(pragueMinutes()));
$("stopFilter").addEventListener("change",()=>renderDeparturesTable(pragueMinutes()));
initialize().catch(error=>{
  console.error(error);
  $("serviceLabel").textContent="Chyba načtení jízdních řádů";
  $("compactDepartures").innerHTML='<div class="empty-state">Nepodařilo se načíst timetable.json.</div>';
});
setInterval(render,7000);

let mapScale=1,mapOffsetX=0,mapOffsetY=0;
const mapViewport=$("schematic"),mapPointers=new Map();
let mapPointerStart=null,mapPinchStart=null,suppressMapClick=false;
function clampMapOffset(){
 const rect=mapViewport.getBoundingClientRect();
 const minX=Math.min(0,rect.width-2048*mapScale),minY=Math.min(0,rect.height-1245*mapScale);
 mapOffsetX=Math.max(minX,Math.min(0,mapOffsetX));
 mapOffsetY=Math.max(minY,Math.min(0,mapOffsetY));
}
function applyMapTransform(){
 const stage=$("mapStage");if(!stage)return;
 clampMapOffset();
 stage.style.transform="translate("+mapOffsetX+"px,"+mapOffsetY+"px) scale("+mapScale+")";
 const desktopMarkers=window.matchMedia("(min-width: 701px)").matches;
 stage.style.setProperty("--marker-scale",String(1/(desktopMarkers?mapScale:Math.pow(mapScale,1.35))));
}
function zoomMapAt(factor,x,y){
 const rect=mapViewport.getBoundingClientRect(),cx=x-rect.left,cy=y-rect.top,old=mapScale;
 mapScale=Math.max(.5,Math.min(4,mapScale*factor));
 const ratio=mapScale/old;
 mapOffsetX=cx-(cx-mapOffsetX)*ratio;mapOffsetY=cy-(cy-mapOffsetY)*ratio;
 applyMapTransform();
}
function changeMapZoom(factor){const rect=mapViewport.getBoundingClientRect();zoomMapAt(factor,rect.left+rect.width/2,rect.top+rect.height/2);}
$("mapZoomIn").addEventListener("click",()=>changeMapZoom(1.25));
$("mapZoomOut").addEventListener("click",()=>changeMapZoom(0.8));
$("mapZoomReset").addEventListener("click",()=>{mapScale=1;mapOffsetX=0;mapOffsetY=0;applyMapTransform();});
mapViewport.addEventListener("wheel",event=>{
 event.preventDefault();zoomMapAt(event.deltaY<0?1.15:0.87,event.clientX,event.clientY);
},{passive:false});
mapViewport.addEventListener("pointerdown",event=>{
 if(event.target.closest(".map-zoom-controls,.vehicle-detail,.map-stop-icon,.map-vehicle,.map-stop-popup"))return;
 mapViewport.setPointerCapture(event.pointerId);
 mapPointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
 if(mapPointers.size===1){
  mapPointerStart={x:event.clientX,y:event.clientY,offsetX:mapOffsetX,offsetY:mapOffsetY,moved:false};
  mapPinchStart=null;
 }else if(mapPointers.size===2){
  const pts=[...mapPointers.values()],dx=pts[1].x-pts[0].x,dy=pts[1].y-pts[0].y;
  mapPinchStart={distance:Math.max(1,Math.hypot(dx,dy)),scale:mapScale,offsetX:mapOffsetX,offsetY:mapOffsetY,midX:(pts[0].x+pts[1].x)/2,midY:(pts[0].y+pts[1].y)/2};
  mapPointerStart=null;
 }
});
mapViewport.addEventListener("pointermove",event=>{
 if(!mapPointers.has(event.pointerId))return;
 mapPointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
 if(mapPointers.size===1&&mapPointerStart){
  const dx=event.clientX-mapPointerStart.x,dy=event.clientY-mapPointerStart.y;
  if(Math.hypot(dx,dy)>5){mapPointerStart.moved=true;suppressMapClick=true;}
  if(mapPointerStart.moved){mapOffsetX=mapPointerStart.offsetX+dx;mapOffsetY=mapPointerStart.offsetY+dy;applyMapTransform();}
 }else if(mapPointers.size===2&&mapPinchStart){
  const pts=[...mapPointers.values()],dx=pts[1].x-pts[0].x,dy=pts[1].y-pts[0].y;
  const midX=(pts[0].x+pts[1].x)/2,midY=(pts[0].y+pts[1].y)/2,rect=mapViewport.getBoundingClientRect();
  const nextScale=Math.max(.5,Math.min(4,mapPinchStart.scale*Math.hypot(dx,dy)/mapPinchStart.distance));
  const ratio=nextScale/mapPinchStart.scale;
  mapOffsetX=midX-rect.left-(mapPinchStart.midX-rect.left-mapPinchStart.offsetX)*ratio;
  mapOffsetY=midY-rect.top-(mapPinchStart.midY-rect.top-mapPinchStart.offsetY)*ratio;
  mapScale=nextScale;suppressMapClick=true;applyMapTransform();
 }
});
function finishMapPointer(event){
 mapPointers.delete(event.pointerId);
 if(mapPointers.size===1){
  const remaining=[...mapPointers.values()][0];
  mapPointerStart={x:remaining.x,y:remaining.y,offsetX:mapOffsetX,offsetY:mapOffsetY,moved:true};
  mapPinchStart=null;
 }else if(mapPointers.size===0){mapPointerStart=null;mapPinchStart=null;setTimeout(()=>{suppressMapClick=false;},0);}
}
mapViewport.addEventListener("pointerup",finishMapPointer);
mapViewport.addEventListener("pointercancel",finishMapPointer);
