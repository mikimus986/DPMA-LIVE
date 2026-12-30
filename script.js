let timetable = {};
let serviceConfig = {lastDeparture:"20:30",weekdayPeak:[["08:00","09:00"],["13:00","17:00"]]};
let intervalConfig = {};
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
function buildDepartures() {
  const weekend=todayIsWeekend(), result=[];
  Object.entries(timetable).forEach(([line,dirs])=>dirs.forEach(dir=>{
    let t=mins(weekend?dir.weekendFirst:dir.weekdayFirst), guard=0;
    while(t<=mins(serviceConfig.lastDeparture||"20:30") && guard++<100){
      const interval=intervalFor(line,t,weekend);
      result.push({line,dir,time:t,interval,arrival:t+dir.stops[dir.stops.length-1][1]});
      t+=interval;
    }
  }));
  result.sort((a,b)=>a.time-b.time);
  // Přiřazení skutečných oběhů: vozidlo může vyjet z konečné až po příjezdu
  // předchozího spoje a minimálně pětiminutovém obratu.
  const fleets={"22":[],"63":[]};
  result.forEach(trip=>{
    const fleet=fleets[trip.line];
    let vehicle=fleet.find(v=>v.terminal===trip.dir.from && v.availableAt<=trip.time);
    if(!vehicle){
      vehicle={id:trip.line+"-"+String(fleet.length+1).padStart(2,"0"),terminal:trip.dir.from,availableAt:0};
      fleet.push(vehicle);
    }
    trip.vehicle=vehicle.id;
    vehicle.terminal=trip.dir.to;
    vehicle.availableAt=trip.arrival+5;
  });
  return result;
}
let departures=[];
function getTripPosition(trip, now) {
  const elapsed=now-trip.time;
  const stops=trip.dir.stops;
  if(elapsed<0||elapsed>stops[stops.length-1][1]) return null;
  let index=0;
  while(index<stops.length-1 && elapsed>=stops[index+1][1]) index++;
  const current=stops[index], next=stops[Math.min(index+1,stops.length-1)];
  const fraction=next[1]===current[1]?0:(elapsed-current[1])/(next[1]-current[1]);
  return {stop:current[0],next:next[0],progress:fraction,atStop:fraction===0,elapsed};
}
function activeTrips(now) {
  return departures.map((trip,i)=>({...trip,position:getTripPosition(trip,now),vehicle:trip.vehicle})).filter(t=>t.position);
}
function getNext(now) { return departures.filter(d=>d.time>=now).slice(0,8); }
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
  if(next.length){$("nextDeparture").textContent=clockText(next[0].time);$("nextDepartureInfo").textContent="Linka "+next[0].line+" · "+next[0].dir.from;}
  else {$("nextDeparture").textContent="—";$("nextDepartureInfo").textContent="Dnešní odjezdy skončily";}
  const weekend=todayIsWeekend(), time=now%1440;
  let label=time<480?"Před zahájením provozu":time>1230?"Po skončení provozu":weekend?"Víkendový provoz":rush(time)?"Špičkový provoz":"Mimo špičku";
  $("serviceLabel").textContent=label;
  $("serviceSub").textContent=weekend?"Víkend · intervaly 30 minut":"Pracovní den · intervaly podle období";
}
function renderCompact(next,now) {
  const host=$("compactDepartures");
  if(!next.length){host.innerHTML='<div class="empty-state">Dnes už nejsou naplánované žádné odjezdy.</div>';return;}
  host.innerHTML=next.slice(0,7).map(d=>'<div class="departure-item"><span class="dep-time">'+clockText(d.time)+'</span><span class="line-badge '+(d.line==="63"?"gold":"")+'">'+d.line+'</span><span class="dep-destination"><b>'+d.dir.to+'</b><small>'+d.dir.from+' · '+(d.time-now===0?"odjezd nyní":"za "+(d.time-now)+" min")+'</small></span></div>').join("");
}
function renderVehicles(active) {
  const html=active.length?active.map((v,i)=>'<article class="vehicle-card"><div class="vehicle-symbol '+(v.line==="63"?"gold":"")+'">▰</div><div class="vehicle-info"><b>Linka '+v.line+' <span style="color:#999;font-weight:500">· '+v.vehicle+'</span></b><small>'+v.position.stop+' → '+v.dir.to+'</small></div><span class="vehicle-state">V PROVOZU</span></article>').join(""):'<div class="empty-state">V tuto chvíli není podle jízdního řádu žádné vozidlo na trase.</div>';
  $("vehicleGrid").innerHTML=html;$("fullVehicleGrid").innerHTML=html;
  $("vehicleUpdated").textContent="Aktualizováno "+$("clock").textContent;
}
function renderMap(active) {
  const host=$("mapStops");
  const points=[
    {name:"Centrum",x:10,y:21,line:"22"},{name:"Hlavní nádraží",x:25,y:21,line:"22"},{name:"Nové dvory",x:40,y:21,line:"22"},{name:"Lesní",x:54,y:21,line:"22"},{name:"NC Ana",x:68,y:21,line:"22"},{name:"Česká",x:84,y:21,line:"22"},{name:"Nová Čtvrť",x:84,y:49,line:"22"},{name:"Strnadova",x:68,y:49,line:"22"},
    {name:"Lamovská",x:10,y:80,line:"63"},{name:"Nové Mlýny",x:25,y:80,line:"63"},{name:"Novoměstská",x:40,y:80,line:"63"},{name:"Kašparova",x:54,y:80,line:"63"},{name:"Laciná",x:68,y:80,line:"63"},{name:"Okružní",x:84,y:80,line:"63"},{name:"Centrum",x:84,y:60,line:"63"},{name:"OC Euronea",x:68,y:60,line:"63"}
  ];
  const vehicleDots=active.map(v=>{const route=points.filter(p=>p.line===v.line);const a=route.find(p=>p.name===v.position.stop),b=route.find(p=>p.name===v.position.next)||a;if(!a)return "";return '<div class="map-stop vehicle" style="left:'+(a.x+(b.x-a.x)*v.position.progress)+'%;top:'+(a.y+(b.y-a.y)*v.position.progress)+'%"><span class="dot"></span></div>';}).join("");
  host.innerHTML=points.map(p=>'<div class="map-stop '+(p.line==="63"?"gold":"")+'" style="left:'+p.x+'%;top:'+p.y+'%"><span class="dot"></span><span>'+p.name+'</span></div>').join("")+vehicleDots;
}
function renderDeparturesTable(now) {
  const filter=$("departureFilter")?.value||"all";
  const list=departures.filter(d=>filter==="all"||d.line===filter).filter(d=>d.time>=Math.floor(now/5)*5-30);
  $("departureRows").innerHTML=list.slice(0,120).map(d=>{
    const past=d.time<now, underway=now>=d.time&&now<=d.arrival;
    return '<tr><td class="table-time">'+clockText(d.time)+'</td><td><span class="table-route '+(d.line==="63"?"gold":"")+'">'+d.line+'</span></td><td>'+d.dir.to+'</td><td>'+d.dir.from+'</td><td>'+d.interval+' min</td><td><span class="status-tag '+(past?"past":"")+'">'+(underway?"V PROVOZU":past?"ODJETO":"PLÁNOVÁNO")+'</span></td></tr>';
  }).join("")||'<tr><td colspan="6" class="empty-state">Pro zvolenou linku už dnes nejsou další odjezdy.</td></tr>';
}
function render() {
  updateClock();
  const now=pragueMinutes(), active=activeTrips(now), next=getNext(now);
  renderStats(now,active,next);renderCompact(next,now);renderVehicles(active);renderMap(active);renderDeparturesTable(now);
}
function showView(name) {
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+name));
  document.querySelectorAll(".nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  $("pageTitle").textContent={live:"Živý provoz",departures:"Odjezdový přehled",vehicles:"Vozidla"}[name]||"DPMA LIVE";
}
async function initialize() {
  const response=await fetch("timetable.json");
  if(!response.ok) throw new Error("Nepodařilo se načíst timetable.json");
  const data=await response.json();
  serviceConfig=data.service||serviceConfig;
  Object.entries(data.lines||{}).forEach(([line,definition])=>{
    intervalConfig[line]=definition.intervals||{};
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
  render();
}
document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
document.querySelectorAll("[data-open]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.open)));
$("departureFilter").addEventListener("change",()=>renderDeparturesTable(pragueMinutes()));
initialize().catch(error=>{
  console.error(error);
  $("serviceLabel").textContent="Chyba načtení jízdních řádů";
  $("compactDepartures").innerHTML='<div class="empty-state">Nepodařilo se načíst timetable.json.</div>';
});
setInterval(render,1000);
