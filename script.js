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
 Object.entries(timetable).forEach(([line,dirs])=>{
  const fleet=[];
  dirs.forEach(dir=>{
   let t=mins(weekend?dir.weekendFirst:dir.weekdayFirst),guard=0;
   while(t<=mins(serviceConfig.lastDeparture||"20:30")&&guard++<100){
    const interval=intervalFor(line,t,weekend);
    result.push({line,dir,time:t,interval,arrival:t+dir.stops[dir.stops.length-1][1]});t+=interval;
   }
  });
  const trips=result.filter(x=>x.line===line).sort((a,b)=>a.time-b.time);
  trips.forEach(trip=>{
   let v=fleet.find(x=>x.terminal===trip.dir.from&&x.availableAt<=trip.time);
   if(!v){v={id:line+"-"+String(fleet.length+1).padStart(2,"0"),terminal:trip.dir.from,availableAt:0};fleet.push(v);}
   trip.vehicleId=v.id;v.terminal=trip.dir.to;v.availableAt=trip.arrival+5;
  });
  const cfg=vehicleConfig[line]||{type:"Neznámý typ",fleetNumbers:[]};
  const numbers=seededShuffle(cfg.fleetNumbers||[],dateSeed()+Number(line));
  fleet.forEach((v,i)=>{v.fleetNumber=numbers[i%numbers.length]||"—";v.type=cfg.type;});
  trips.forEach(trip=>{const v=fleet.find(x=>x.id===trip.vehicleId);trip.fleetNumber=v.fleetNumber;trip.vehicleType=v.type;trip.delayMinutes=delayForTrip(trip);});
 });
 return result.sort((a,b)=>a.time-b.time);
}
let departures=[];
let selectedVehicleId=null;
function stableHash(value) {
  let hash=2166136261;
  for(let i=0;i<value.length;i++){hash^=value.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return hash>>>0;
}
function delayForTrip(trip) {
  const seed=stableHash(dateSeed()+"|"+trip.line+"|"+trip.dir.id+"|"+trip.time);
  const bucket=seed%100, value=(seed>>>7)%1000;
  if(bucket<50)return 0;
  if(bucket<70)return 1+(value%3);
  if(bucket<85)return 4+(value%4);
  if(bucket<95)return 8+(value%3);
  return 11+(value%10);
}
function getTripPosition(trip, now) {
  const elapsed=now-trip.time, stops=trip.dir.stops, delay=trip.delayMinutes||0;
  const secondOffset=stops[1]?.[1]||0;
  if(elapsed<0||elapsed>stops[stops.length-1][1]+delay)return null;
  if(delay>0&&elapsed>=secondOffset&&elapsed<secondOffset+delay){
    return {stop:stops[1][0],next:stops[2]?.[0]||stops[1][0],progress:0,atStop:true,elapsed,index:1};
  }
  const effectiveElapsed=elapsed>=secondOffset?elapsed-delay:elapsed;
  let index=0;
  while(index<stops.length-1&&effectiveElapsed>=stops[index+1][1])index++;
  const current=stops[index],next=stops[Math.min(index+1,stops.length-1)];
  const fraction=next[1]===current[1]?0:(effectiveElapsed-current[1])/(next[1]-current[1]);
  return {stop:current[0],next:next[0],progress:fraction,atStop:fraction===0,elapsed,index};
}
function activeTrips(now) {
  return departures.map(trip=>({...trip,position:getTripPosition(trip,now),vehicle:trip.fleetNumber,vehicleType:trip.vehicleType})).filter(t=>t.position);
}
function getStopDepartures(now,stop,lineFilter) {
 const events=[];
 departures.forEach(trip=>{
  if(lineFilter!=="all"&&trip.line!==lineFilter)return;
  trip.dir.stops.slice(0,-1).forEach(([name,offset])=>{
   if(stop!=="all"&&name!==stop)return;
   const time=trip.time+offset;
   if(time>=now)events.push({time,line:trip.line,dir:trip.dir,stop:name,vehicle:trip.fleetNumber,vehicleId:trip.vehicleId,type:trip.vehicleType});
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
 if(!next.length){host.innerHTML='<div class="empty-state">Dnes už nejsou naplánované žádné odjezdy.</div>';return;}
 host.innerHTML=next.map(d=>'<div class="departure-item"><span class="dep-time">'+clockText(d.time)+'</span><span class="line-badge '+(d.line==="63"?"gold":"")+'">'+d.line+'</span><span class="dep-destination"><b>'+d.stop+' → '+d.dir.to+'</b><small>'+d.type+' · <b class="fleet-inline">'+d.vehicle+'</b> <span class="vehicle-code">'+d.vehicleId+'</span></small></span></div>').join("");
}
function renderVehicles(active) {
  const html=active.length?active.map((v,i)=>'<article class="vehicle-card"><div class="vehicle-symbol '+(v.line==="63"?"gold":"")+'">▰</div><div class="vehicle-info"><b>Linka '+v.line+' · '+v.vehicle+' <span class="vehicle-code">'+v.vehicleId+'</span></b><small>'+v.vehicleType+' · '+v.position.stop+' → '+v.dir.to+'</small></div><span class="vehicle-state">V PROVOZU</span></article>').join(""):'<div class="empty-state">V tuto chvíli není podle jízdního řádu žádné vozidlo na trase.</div>';
  $("vehicleGrid").innerHTML=html;if($("fullVehicleGrid"))$("fullVehicleGrid").innerHTML=html;
  $("vehicleUpdated").textContent="Aktualizováno "+$("clock").textContent;
}
function renderMap(active) {
  const host=$("mapStops");
  const points=[
    {name:"Centrum",x:10,y:21,line:"22"},{name:"Hlavní nádraží",x:25,y:21,line:"22"},{name:"Nové dvory",x:40,y:21,line:"22"},{name:"Lesní",x:54,y:21,line:"22"},{name:"NC Ana",x:68,y:21,line:"22"},{name:"Česká",x:84,y:21,line:"22"},{name:"Nová Čtvrť",x:84,y:49,line:"22"},{name:"Strnadova",x:68,y:49,line:"22"},
    {name:"Lamovská",x:10,y:80,line:"63"},{name:"Nové Mlýny",x:25,y:80,line:"63"},{name:"Novoměstská",x:40,y:80,line:"63"},{name:"Kašparova",x:54,y:80,line:"63"},{name:"Laciná",x:68,y:80,line:"63"},{name:"Okružní",x:84,y:80,line:"63"},{name:"Centrum",x:84,y:60,line:"63"},{name:"OC Euronea",x:68,y:60,line:"63"}
  ];
  const vehicleDots=active.map(v=>{const route=points.filter(p=>p.line===v.line);const a=route.find(p=>p.name===v.position.stop),b=route.find(p=>p.name===v.position.next)||a;if(!a)return "";const x=a.x+(b.x-a.x)*v.position.progress,y=a.y+(b.y-a.y)*v.position.progress,angle=Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;return '<button type="button" class="map-stop vehicle" data-vehicle-id="'+v.vehicleId+'" aria-label="Podrobnosti vozidla linky '+v.line+', '+v.vehicle+'" style="left:'+x+'%;top:'+y+'%"><span class="vehicle-arrow" style="transform:rotate('+angle+'deg)">➤</span></button>';}).join("");
  host.innerHTML=points.map(p=>'<div class="map-stop '+(p.line==="63"?"gold":"")+'" style="left:'+p.x+'%;top:'+p.y+'%"><span class="dot"></span><span>'+p.name+'</span></div>').join("")+vehicleDots;
}

function renderVehicleDetail(active) {
  const schematic=$("schematic");
  let panel=$("vehicleDetail");
  const vehicle=active.find(v=>v.vehicleId===selectedVehicleId);
  if(!vehicle){if(panel)panel.remove();return;}
  if(!panel){panel=document.createElement("section");panel.id="vehicleDetail";panel.className="vehicle-detail";schematic.appendChild(panel);}
  const delay=vehicle.delayMinutes||0, currentIndex=vehicle.position.index;
  const rows=vehicle.dir.stops.map(([name,offset],index)=>{
    const passed=index<currentIndex, shownTime=vehicle.time+offset+(index>=1?delay:0);
    const delayLabel=(!passed&&delay>0&&index>=1)?'<span class="stop-delay">+'+delay+'</span> ': '';
    return '<div class="vehicle-timetable-row '+(passed?'passed':'')+'"><span>'+name+'</span><b>'+delayLabel+clockText(shownTime)+'</b></div>';
  }).join("");
  const status=delay===0?'<span class="vehicle-delay-status on-time">Včas</span>': '<span class="vehicle-delay-status '+(delay<=10?'minor':'major')+'">+'+delay+' min</span>';
  panel.innerHTML='<button type="button" class="vehicle-detail-close" aria-label="Zavřít">×</button><div class="vehicle-detail-status">'+status+'</div><div class="eyebrow">PODROBNOSTI VOZIDLA</div><h3>Linka '+vehicle.line+'</h3><div class="vehicle-detail-course">Kurz '+vehicle.vehicleId+'</div><div class="vehicle-detail-type">'+vehicle.vehicleType+' · '+vehicle.vehicle+'</div><div class="vehicle-detail-route">'+vehicle.dir.from+' → '+vehicle.dir.to+'</div><div class="vehicle-detail-heading">Jízdní řád vozidla</div><div class="vehicle-timetable">'+rows+'</div>';
  panel.querySelector(".vehicle-detail-close").addEventListener("click",()=>{selectedVehicleId=null;panel.remove();});
}
function renderDeparturesTable(now) {
 const line=$("departureFilter")?.value||"all",stop=$("stopFilter")?.value||"Centrum";
 const list=getStopDepartures(now,stop,line);
 $("departureRows").innerHTML=list.map(d=>'<tr><td class="table-time">'+clockText(d.time)+'</td><td><span class="table-route '+(d.line==="63"?"gold":"")+'">'+d.line+'</span></td><td>'+d.dir.to+'</td><td>'+d.stop+'</td><td><b>'+d.vehicle+' <span class="vehicle-code">'+d.vehicleId+'</span></b></td><td><span class="status-tag">PLÁNOVÁNO</span></td></tr>').join("")||'<tr><td colspan="6" class="empty-state">Žádné další odjezdy pro vybranou zastávku.</td></tr>';
}
function populateStopFilter() {
 const select=$("stopFilter"),current=select.value||"Centrum";
 const stops=[...new Set(Object.values(timetable).flat().flatMap(d=>d.stops.slice(0,-1).map(s=>s[0])))].sort((a,b)=>a.localeCompare(b,"cs"));
 select.innerHTML=stops.map(s=>'<option value="'+s+'">'+s+'</option>').join("");
 select.value=stops.includes(current)?current:(stops.includes("Centrum")?"Centrum":stops[0]||"");
}
function render() {
  updateClock();
  const now=pragueMinutes(), active=activeTrips(now), next=getNext(now);
  renderStats(now,active,next);renderCompact(next,now);renderVehicles(active);renderMap(active);renderVehicleDetail(active);renderDeparturesTable(now);
}
function showView(name) {
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+name));
  document.querySelectorAll(".nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  $("pageTitle").textContent={live:"Živý provoz",departures:"Odjezdy",vehicles:"Vozidla"}[name]||"DPMA LIVE";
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
document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
$("mapStops").addEventListener("click",event=>{const marker=event.target.closest("[data-vehicle-id]");if(!marker)return;selectedVehicleId=marker.dataset.vehicleId;renderVehicleDetail(activeTrips(pragueMinutes()));});
document.querySelectorAll("[data-open]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.open)));
$("departureFilter").addEventListener("change",()=>renderDeparturesTable(pragueMinutes()));
$("stopFilter").addEventListener("change",()=>renderDeparturesTable(pragueMinutes()));
initialize().catch(error=>{
  console.error(error);
  $("serviceLabel").textContent="Chyba načtení jízdních řádů";
  $("compactDepartures").innerHTML='<div class="empty-state">Nepodařilo se načíst timetable.json.</div>';
});
setInterval(render,1000);
