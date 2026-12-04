(function(root){
'use strict';
const CITIES=[{name:'กรุงเทพฯ',lat:13.7563,lon:100.5018},{name:'สระบุรี',lat:14.5289,lon:100.9105},{name:'ปากช่อง',lat:14.7083,lon:101.4167},{name:'นครราชสีมา',lat:14.9799,lon:102.0978},{name:'บ้านไผ่',lat:16.059,lon:102.727},{name:'ขอนแก่น',lat:16.4419,lon:102.835}];
const TEMPLATE={moto:[0,90,165,215,330,435],car:[0,65,125,165,255,330]};
const COLORS={dry:'#1d7449',chance:'#8b6100',rain:'#b3261e',unknown:'#657383'};
const LABELS={dry:'ไม่พบฝนในพยากรณ์',chance:'มีโอกาสฝน',rain:'ฝนแรงตามเกณฑ์เดโม',unknown:'ไม่มีข้อมูล'};
function time(ms){return new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(ms));}
function date(ms){return new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric'}).format(new Date(ms));}
function dateKey(ms){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms));return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');}
function duration(min){min=Math.max(0,Math.round(min));return `${Math.floor(min/60)} ชม. ${min%60} นาที`;}
function departure(day,hhmm){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm))return NaN;
 const ms=Date.parse(`${day}T${hhmm}:00+07:00`);
 return Number.isFinite(ms)&&dateKey(ms)===day?ms:NaN;
}
function haversine(a,b){const rad=x=>x*Math.PI/180;const x=rad(b[1]-a[1]),y=rad(b[0]-a[0]);return 6371000*2*Math.asin(Math.sqrt(Math.sin(x/2)**2+Math.cos(rad(a[1]))*Math.cos(rad(b[1]))*Math.sin(y/2)**2));}
function validPoint(p){return !!p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&p.lat>=5&&p.lat<=22&&p.lon>=97&&p.lon<=106;}
function parseCoordinates(value){
 const parts=String(value).trim().split(',').map(x=>x.trim());
 if(parts.length!==2||parts.some(x=>!/^[-+]?\d+(?:\.\d+)?$/.test(x)))return null;
 const p={lat:Number(parts[0]),lon:Number(parts[1])};return validPoint(p)?p:null;
}
function trackFromRoute(payload,vehicle,useTemplate,selectedStops){
 const route=payload.route,coords=route.geometry.coordinates;
 if(!Array.isArray(coords)||coords.length<2||!Array.isArray(route.legs)||!route.legs.length)throw Error('Invalid route');
 let vertex=0,elapsed=0;const elapsedSeconds=[0],boundaries=[0];
 for(const leg of route.legs){
  const ds=leg.annotation&&leg.annotation.duration;
  if(!Array.isArray(ds)||!ds.length||ds.some(x=>!Number.isFinite(x)||x<0)||!Number.isFinite(leg.duration)||leg.duration<=0)throw Error('Missing route durations');
  const sum=ds.reduce((a,b)=>a+b,0);if(sum<=0)throw Error('Invalid route durations');
  for(const seconds of ds){elapsed+=seconds*leg.duration/sum;elapsedSeconds.push(elapsed);vertex++;}
  boundaries.push(vertex);
 }
 if(elapsedSeconds.length!==coords.length||elapsed<=0)throw Error('Route geometry and timing mismatch');
 const stops=selectedStops||payload.stops||(boundaries.length===CITIES.length?CITIES:[{name:'ต้นทาง',lat:coords[0][1],lon:coords[0][0]},{name:'ปลายทาง',lat:coords.at(-1)[1],lon:coords.at(-1)[0]}]);
 if(stops.length!==boundaries.length||stops.some(p=>!validPoint(p)))throw Error('Route stops mismatch');
 if(useTemplate&&(stops.length!==CITIES.length||!TEMPLATE[vehicle]||stops.some((p,i)=>haversine([p.lon,p.lat],[CITIES[i].lon,CITIES[i].lat])>100)))throw Error('Template requires the original example');
 const offsets=useTemplate?TEMPLATE[vehicle]:boundaries.map(i=>elapsedSeconds[i]/60);
 const track=[];
 for(let i=0;i<coords.length;i++){
  let k=boundaries.findIndex((b,j)=>j>0&&b>=i);if(k<1)k=1;
  const ratio=(elapsedSeconds[i]-elapsedSeconds[boundaries[k-1]])/(elapsedSeconds[boundaries[k]]-elapsedSeconds[boundaries[k-1]]);
  const minute=useTemplate?offsets[k-1]+(offsets[k]-offsets[k-1])*(Number.isFinite(ratio)?ratio:0):elapsedSeconds[i]/60;
  const point={lon:coords[i][0],lat:coords[i][1],minute};if(!validPoint(point))throw Error('Route outside prototype scope');track.push(point);
 }
 return {track,stops,boundaries,cityOffsets:offsets,total:track.at(-1).minute,distance:route.distance/1000,roadGeometry:true};
}
function fallbackTrack(vehicle){
 const track=CITIES.map((p,i)=>({...p,minute:TEMPLATE[vehicle][i]}));
 return {track,stops:CITIES,boundaries:[0,1,2,3,4,5],cityOffsets:TEMPLATE[vehicle],total:TEMPLATE[vehicle][5],distance:null,roadGeometry:false};
}
function position(track,minute){
 if(minute<=0)return {...track[0]};
 let i=track.findIndex(p=>p.minute>=minute);if(i<0)return {...track[track.length-1]};if(i===0)return {...track[0]};
 const a=track[i-1],b=track[i],span=b.minute-a.minute,r=span>0?(minute-a.minute)/span:0;
 return {lat:a.lat+(b.lat-a.lat)*r,lon:a.lon+(b.lon-a.lon)*r,minute};
}
function coordinateLabel(p){return `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;}
function pointLabel(p){
 if(!validPoint(p))return '';
 const name=typeof p.name==='string'?p.name.trim():'';
 return name&&!parseCoordinates(name)?name:coordinateLabel(p);
}
function samplingInterval(route){return Math.max(15,Math.ceil(route.total/((62-route.cityOffsets.length)*15))*15);}
function samples(route){
 const stops=route.stops||CITIES,step=samplingInterval(route),mins=[];
 for(let m=0;m<route.total;m+=step)mins.push(m);mins.push(route.total);
 for(const m of route.cityOffsets)if(!mins.some(x=>Math.abs(x-m)<.01))mins.push(m);
 return mins.sort((a,b)=>a-b).map(m=>{
  const p=position(route.track,m);let k=route.cityOffsets.findIndex((x,i)=>i>0&&m<=x+.01);if(k<1)k=stops.length-1;
  const city=route.cityOffsets.findIndex(x=>Math.abs(x-m)<.01),name=city>=0?pointLabel(stops[city]):coordinateLabel(p);
  return {...p,name,hasName:city>=0&&!!stops[city].name&&!parseCoordinates(stops[city].name),leg:k};
 });
}
function classify(prob,mm){
 if(!Number.isFinite(prob)||!Number.isFinite(mm)||prob<0||prob>100||mm<0)return 'unknown';
 // Application demo thresholds, not TMD's 24-hour rainfall classes.
 if(mm>=5)return 'rain';
 if(prob>=40||mm>=.1)return 'chance';
 return 'dry';
}
function demoForecast(sample,eta,mode){
 if(mode==='missing')return {level:'unknown',prob:null,mm:null};
 if(mode==='dry')return {level:'dry',prob:0,mm:0};
 const parts=new Date(eta+7*3600000);const minute=parts.getUTCHours()*60+parts.getUTCMinutes();
 // Rain begins at Pak Chong and extends toward Korat, not back to Saraburi.

 // Geometry-based fallback for car/live-route timing: use spatial bounds for the rain corridor.
 const inside=(sample.lat>=14.65&&sample.lat<=15.08&&sample.lon>=101.40&&sample.lon<=102.15);
 if(inside&&minute>=630&&minute<750)return {level:'rain',prob:85,mm:8};
 if(inside&&minute>=600&&minute<630)return {level:'chance',prob:50,mm:.2};
 return {level:'dry',prob:0,mm:0};
}
function liveForecast(location,eta){
 const hourly=location&&location.hourly;
 if(!hourly||!Array.isArray(hourly.time)||!Array.isArray(hourly.precipitation_probability)||!Array.isArray(hourly.precipitation)||location.utc_offset_seconds!==25200)return {level:'unknown',prob:null,mm:null};
 const ms=hourly.time.map(t=>typeof t==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t)?Date.parse(t+':00+07:00'):NaN);
 // Precipitation is the preceding hour total; use the interval ending at/after arrival.
 const i=ms.findIndex(t=>eta<=t&&eta>t-3600000);
 if(i<0)return {level:'unknown',prob:null,mm:null};
 const prob=hourly.precipitation_probability?.[i],mm=hourly.precipitation?.[i];
 return {level:classify(prob,mm),prob:Number.isFinite(prob)?prob:null,mm:Number.isFinite(mm)?mm:null,intervalStart:ms[i]-3600000,intervalEnd:ms[i]};
}
function assess(checks,dep,source,locations){return checks.map((p,i)=>{const eta=dep+p.minute*60000;return {...p,eta,...(source==='live'?liveForecast(locations?.[i],eta):demoForecast(p,eta,source))};});}
function nextHazard(points,minute){return points.find(p=>p.minute>=minute-.001&&['chance','rain'].includes(p.level));}
function pathBetween(track,a,b){return [position(track,a),...track.filter(p=>p.minute>a&&p.minute<b),position(track,b)].map(p=>[p.lat,p.lon]);}
const API={pointLabel,coordinateLabel,validPoint,parseCoordinates,samplingInterval,CITIES,TEMPLATE,COLORS,LABELS,time,date,dateKey,duration,departure,haversine,trackFromRoute,fallbackTrack,position,samples,classify,demoForecast,liveForecast,assess,nextHazard,pathBetween};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.RouteRain=API;
})(typeof globalThis!=='undefined'?globalThis:this);

