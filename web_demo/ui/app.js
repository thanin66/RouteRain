 'use strict';
const R=window.RouteRain,$=id=>document.getElementById(id);
const state={routePayload:null,route:null,points:[],settings:null,elapsed:0,ready:false,loading:false,request:0,controller:null,forecastAt:null,forecastError:false,warning:'',routeError:false,example:false,pickTarget:null,selection:{origin:{...R.CITIES[0]},destination:{...R.CITIES[5]}}};
const picker=Object.fromEntries(['origin','destination'].map(k=>[k,{results:[],active:-1,timer:null,sequence:0,controller:null,composing:false,nameVersion:0,nameController:null}]));
let map,weatherLayer,cityLayer,selectionLayer,baseLine,positionMarker;
function escapeHTML(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function cancelSpeech(){if('speechSynthesis' in window)speechSynthesis.cancel();$('speechStatus').textContent='';}
function setLoading(value){state.loading=value;const incomplete=!R.validPoint(state.selection.origin)||!R.validPoint(state.selection.destination);$('calculate').disabled=value||incomplete;$('calculate').setAttribute('aria-busy',String(value));$('calculate').textContent=value?'กำลังคำนวณเส้นทาง…':'เริ่มเส้นทาง';$('planForm').setAttribute('aria-busy',String(value));$('startHelp').textContent=incomplete?'เลือกต้นทางและปลายทางจากผลค้นหา แผนที่ หรือพิกัดให้ครบ':'คำนวณแผนและพยากรณ์ ยังไม่เปิดติดตาม GPS';}
async function getJSON(url,signal,timeout=18000){
 const ctrl=new AbortController(),onAbort=()=>ctrl.abort();if(signal?.aborted)ctrl.abort();else signal?.addEventListener('abort',onAbort,{once:true});
 const timer=setTimeout(()=>ctrl.abort(),timeout);
 try{const res=await fetch(url,{signal:ctrl.signal});if(!res.ok)throw Error(`HTTP ${res.status}`);return await res.json();}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);}
}
function formatCoordinates(p){return `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;}
function closeResults(kind){picker[kind].active=-1;$(kind+'Results').hidden=true;$(kind+'Input').setAttribute('aria-expanded','false');$(kind+'Input').removeAttribute('aria-activedescendant');}
function cancelSearch(kind){const s=picker[kind];clearTimeout(s.timer);s.timer=null;s.controller?.abort();s.sequence++;closeResults(kind);}
function cancelName(kind){const s=picker[kind];s.nameVersion++;s.nameController?.abort();}
function syncSelection(){
 for(const kind of ['origin','destination']){
  const p=state.selection[kind],input=$(kind+'Input');$(kind+'Clear').hidden=!input.value;
  if(!R.validPoint(p))continue;input.value=R.pointLabel(p);$(kind+'Clear').hidden=false;
  $(kind+'Meta').textContent=p.name?R.coordinateLabel(p):'พิกัดตรงจุดที่เลือก';
 }
 const a=state.selection.origin,b=state.selection.destination;
 $('routeHeading').textContent=`${a?R.pointLabel(a):'เลือกต้นทาง'} → ${b?R.pointLabel(b):'เลือกปลายทาง'}`;$('routeHeading').title=$('routeHeading').textContent;
 $('arrivalLabel').textContent=`ถึง${b?R.pointLabel(b):'ปลายทาง'}ประมาณ`;drawSelection();
}
function drawSelection(){
 if(!selectionLayer)return;selectionLayer.clearLayers();
 for(const [kind,label,letter] of [['origin','ต้นทาง','A'],['destination','ปลายทาง','B']]){
  const p=state.selection[kind];if(!R.validPoint(p))continue;
  const icon=L.divIcon({className:`endpoint-pin ${kind}`,html:`<span><b>${letter}</b></span>`,iconSize:[32,38],iconAnchor:[16,38]});
  const marker=L.marker([p.lat,p.lon],{icon,draggable:true,keyboard:true,title:`${label}: ${R.pointLabel(p)}`,alt:`หมุด${label}`}).bindTooltip(`<span class="endpoint-tooltip-row"><b>${letter}</b><span class="endpoint-label-text">${escapeHTML(R.pointLabel(p))}</span></span>`,{direction:'right',offset:[12,-22],className:'endpoint-tooltip',permanent:true}).bindPopup(`<strong>${label}: ${escapeHTML(R.pointLabel(p))}</strong><br>${R.coordinateLabel(p)}`,{className:'endpoint-popup',minWidth:220,maxWidth:340}).addTo(selectionLayer);
  marker.on('dragend',event=>{const pos=event.target.getLatLng();if(R.validPoint({lat:pos.lat,lon:pos.lng}))commitPoint(kind,{lat:pos.lat,lon:pos.lng,name:''},true);else drawSelection();});
 }
}
function clearResults(){
 for(const id of ['departureTime','departureDate','firstRainTime','arrivalTime','arrivalDate','duration','distance','timeBasis','clock','weatherStamp'])$(id).textContent='—';
 $('firstRainPlace').textContent='รอเริ่มเส้นทาง';$('warningSchedule').textContent='';$('notice').dataset.level='unknown';
 for(const id of ['preview','reset','speak','elapsed'])$(id).disabled=true;
 weatherLayer?.clearLayers();cityLayer?.clearLayers();if(baseLine){baseLine.remove();baseLine=null;}if(positionMarker){positionMarker.remove();positionMarker=null;}
}
function invalidatePlan(message='เลือกจุดและเวลาให้ครบ แล้วกดเริ่มเส้นทาง'){
 ++state.request;state.controller?.abort();cancelSpeech();state.ready=false;state.points=[];state.warning='';state.route=null;state.settings=null;state.elapsed=0;setLoading(false);clearResults();
 $('elapsed').value=0;$('loadStatus').textContent=message;$('modeBadge').textContent='ยังไม่เริ่มเส้นทาง';$('modeBadge').dataset.live='false';
 $('timeline').innerHTML='<tr><td colspan="4">กดเริ่มเส้นทางเพื่อคำนวณเวลาถึงและฝน</td></tr>';$('noticeTitle').textContent='พร้อมวางแผนการเดินทาง';$('noticeText').textContent=message;$('mapCaption').textContent='A ต้นทางสีน้ำเงิน · B ปลายทางสีม่วง';$('mapTag').textContent='ค้นหาสถานที่ · คลิกแผนที่ · ลากหมุด A/B';
}
function setLiveDefaults(){const tomorrow=Date.now()+86400000;$('source').value='live';$('date').value=R.dateKey(tomorrow);$('departure').value='08:00';}
function updateSourceHelp(){
 const live=$('source').value==='live';if(live){$('date').min=R.dateKey(Date.now());$('date').max=R.dateKey(Date.now()+5*86400000);}else{$('date').removeAttribute('min');$('date').removeAttribute('max');}
 const copy={live:'ข้อมูลตามพิกัดและเวลาที่ไปถึง อาจเปลี่ยนแปลงได้',rain:'ฝนจำลองสำหรับตัวอย่างกรุงเทพฯ–ขอนแก่นเท่านั้น',dry:'จำลองไม่มีฝน ใช้ทดสอบกับเส้นทางที่เลือกได้',missing:'จำลองข้อมูลขาดหาย ไม่เท่ากับไม่มีฝน'};
 $('sourceReference').innerHTML=live
  ? 'พยากรณ์จาก <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo ↗</a> · <a href="https://open-meteo.com/en/docs" target="_blank" rel="noopener">ตัวแปรและวิธีพยากรณ์ ↗</a> · <a href="https://open-meteo.com/en/licence" target="_blank" rel="noopener">แหล่งข้อมูลและสัญญาอนุญาต ↗</a><br>ใช้โอกาสหยาดน้ำฟ้า (%) และปริมาณหยาดน้ำฟ้ารายชั่วโมง (มม.) เทียบกับเวลาที่คาดว่าจะไปถึง เป็นพยากรณ์จากแบบจำลอง ไม่ใช่เรดาร์หรือผลวัด ณ จุดนั้น'
  : 'แหล่งข้อมูล: ฉากจำลองของโครงการ RouteRain ไม่ใช่ข้อมูลฝนจริงจาก Open-Meteo ดูที่มาของตัวอย่างด้านล่าง';
 $('sourceHelp').textContent=copy[$('source').value];$('dateHelp').textContent=live?'เวลาไทย UTC+7 · เลือกเวลาในอนาคตไม่เกิน 5 วัน':'เวลาไทย UTC+7 · ข้อมูลฝนจำลอง';
}
function endpointChanged(){
 $('formError').textContent='';for(const kind of ['origin','destination'])$(kind+'Input').removeAttribute('aria-invalid');state.example=false;
 if($('source').value==='rain')setLiveDefaults();updateSourceHelp();invalidatePlan('เปลี่ยนจุดแล้ว กดเริ่มเส้นทางเพื่อคำนวณใหม่');syncSelection();
}
function stopPicking(){state.pickTarget=null;for(const k of ['origin','destination'])$(k+'Input').dataset.active='false';if(map)map.getContainer().classList.toggle('picking-point',false);$('pickStatus').textContent='คลิกช่องต้นทางหรือปลายทาง แล้วเลือกบนแผนที่ · ลากหมุด A/B เพื่อย้ายจุด';}
function focusPoint(kind){
 if(state.selection[kind]&&$(kind+'Input').value===R.pointLabel(state.selection[kind]))$(kind+'Input').select?.();
 state.pickTarget=kind;for(const k of ['origin','destination'])$(k+'Input').dataset.active=String(k===kind);
 if(map)map.getContainer().classList.toggle('picking-point',true);$('pickStatus').textContent=`กำลังเลือก${kind==='origin'?'ต้นทาง A':'ปลายทาง B'} · พิมพ์ชื่อหรือคลิกจุดใกล้ถนนบนแผนที่`;
 const q=$(kind+'Input').value.trim().toLocaleLowerCase('th');picker[kind].results=R.CITIES.filter(p=>!q||p.name.toLocaleLowerCase('th').includes(q));picker[kind].active=-1;paintResults(kind);
}
function paintResults(kind){
 const s=picker[kind],list=$(kind+'Results'),input=$(kind+'Input');
 list.innerHTML=s.results.map((p,i)=>`<li role="presentation"><button type="button" role="option" tabindex="-1" class="place-option" id="${kind}Result${i}" aria-selected="${s.active===i}" onmousedown="event.preventDefault()" onclick="RouteRainUI.chooseResult('${kind}',${i})"><strong>${escapeHTML(R.pointLabel(p))}</strong><small>${escapeHTML(p.context||R.coordinateLabel(p))}</small></button></li>`).join('');
 list.hidden=!s.results.length;input.setAttribute('aria-expanded',String(!!s.results.length));
 if(s.active>=0){input.setAttribute('aria-activedescendant',kind+'Result'+s.active);list.querySelector?.('[aria-selected="true"]')?.scrollIntoView({block:'nearest'});}else input.removeAttribute('aria-activedescendant');
}
function inputChanged(kind){
 const s=picker[kind];cancelSearch(kind);cancelName(kind);state.selection[kind]=null;state.example=false;
 $(kind+'Clear').hidden=!$(kind+'Input').value;$(kind+'Meta').textContent='';$(kind+'Status').textContent='';
 invalidatePlan('เลือกผลค้นหา หรือคลิกแผนที่เพื่อยืนยันจุด');drawSelection();
 const q=$(kind+'Input').value.trim();s.results=R.CITIES.filter(p=>p.name.toLocaleLowerCase('th').includes(q.toLocaleLowerCase('th')));s.active=-1;paintResults(kind);
 if(!s.composing&&q.length>=3&&!R.parseCoordinates(q)&&!/^[-+\d.,\s]+$/.test(q))s.timer=setTimeout(()=>searchNow(kind),800);
}
async function searchNow(kind){
 const s=picker[kind],q=$(kind+'Input').value.trim();clearTimeout(s.timer);s.timer=null;
 const coordinate=R.parseCoordinates(q);if(coordinate){commitPoint(kind,{...coordinate,name:''},true);return;}
 if(q.length<3){$(kind+'Status').textContent='พิมพ์ชื่ออย่างน้อย 3 ตัวอักษร หรือเลือกบนแผนที่';return;}
 s.controller?.abort();s.controller=new AbortController();const sequence=++s.sequence;$(kind+'Status').textContent='กำลังค้นหาสถานที่…';
 try{
  const data=await getJSON('/api/places?'+new URLSearchParams({q}),s.controller.signal,15000);
  if(sequence!==s.sequence||$(kind+'Input').value.trim()!==q)return;
  if(!Array.isArray(data.results))throw Error('Invalid place results');
  const local=R.CITIES.filter(p=>p.name.toLocaleLowerCase('th').includes(q.toLocaleLowerCase('th')));
  const valid=data.results.filter(p=>R.validPoint(p)&&typeof p.name==='string'&&p.name.trim()).slice(0,7);
  s.results=[...local];for(const p of valid)if(!s.results.some(x=>x.name===p.name&&R.haversine([x.lon,x.lat],[p.lon,p.lat])<30))s.results.push(p);
  s.active=-1;paintResults(kind);$(kind+'Status').textContent=s.results.length?`พบ ${s.results.length} แห่ง · เลือกผลลัพธ์เพื่อยืนยัน`:'ไม่พบสถานที่ ลองคำอื่นหรือคลิกบนแผนที่';
 }catch(e){if(sequence!==s.sequence)return;$(kind+'Status').textContent='ค้นหาไม่พร้อม เลือกบนแผนที่หรือใส่พิกัดแทนได้';}
}
function inputKey(event,kind){
 const s=picker[kind];if(event.isComposing||s.composing)return;
 if(event.key==='ArrowDown'||event.key==='ArrowUp'){
  event.preventDefault();if(!s.results.length)focusPoint(kind);if(!s.results.length)return;
  s.active=event.key==='ArrowDown'?(s.active+1)%s.results.length:(s.active<0?s.results.length-1:(s.active-1+s.results.length)%s.results.length);paintResults(kind);
 }else if(event.key==='Enter'){
  event.preventDefault();if(s.active>=0)return chooseResult(kind,s.active);
  const q=$(kind+'Input').value.trim(),local=R.CITIES.find(p=>p.name===q);if(local)return commitPoint(kind,{...local},false);return searchNow(kind);
 }else if(event.key==='Escape'){event.preventDefault();cancelSearch(kind);stopPicking();}else if(event.key==='Tab')closeResults(kind);
}
function chooseResult(kind,index){const point=picker[kind].results[index];if(point)commitPoint(kind,{...point},false);}
function clearPoint(kind){cancelSearch(kind);cancelName(kind);state.selection[kind]=null;$(kind+'Input').value='';$(kind+'Meta').textContent='';$(kind+'Status').textContent='';endpointChanged();$(kind+'Clear').hidden=true;$(kind+'Input').focus();focusPoint(kind);}
function commitPoint(kind,point,lookup){
 if(!R.validPoint(point))return;cancelSearch(kind);cancelName(kind);stopPicking();map?.closePopup?.();
 const local=R.CITIES.find(p=>R.haversine([p.lon,p.lat],[point.lon,point.lat])<5);
 state.selection[kind]={...point,name:point.name||(local?.name||'')};$(kind+'Status').textContent='';endpointChanged();
 if(map&&!lookup)map.setView([point.lat,point.lon],Math.max(map.getZoom(),12),{animate:false});
 if(lookup&&!state.selection[kind].name)resolveName(kind);
}
async function resolveName(kind){
 const p={...state.selection[kind]},s=picker[kind],version=s.nameVersion;s.nameController=new AbortController();$(kind+'Status').textContent='กำลังตรวจชื่อสถานที่…';
 try{
  const data=await getJSON('/api/place-name?'+new URLSearchParams({lat:p.lat.toFixed(5),lon:p.lon.toFixed(5)}),s.nameController.signal,15000);
  const current=state.selection[kind];if(version!==s.nameVersion||!current||current.lat!==p.lat||current.lon!==p.lon)return;
  const match=data.match;
  if(match&&typeof match.name==='string'&&Number.isFinite(match.distanceMetres)&&match.distanceMetres>=0&&match.distanceMetres<=75&&R.validPoint(match)&&R.haversine([p.lon,p.lat],[match.lon,match.lat])<=76){
   current.name=match.distanceMetres>15?'ใกล้ '+match.name:match.name;current.nearby=match.distanceMetres>15;
   $(kind+'Status').textContent=current.nearby?`สถานที่ใกล้หมุด ${Math.round(match.distanceMetres)} ม. · ใช้พิกัดเดิม`:'พบชื่อสถานที่';
  }else{$(kind+'Status').textContent='ไม่พบชื่อสถานที่ตรงจุด ใช้พิกัดนี้';}
  syncSelection();reconcileNames();
 }catch(e){if(version!==s.nameVersion)return;$(kind+'Status').textContent='หาชื่อไม่พร้อม ใช้พิกัดที่เลือกได้';}
}
function reconcileNames(){
 if(!state.ready||!state.route||state.example)return;
 for(const [kind,index] of [['origin',0],['destination',state.route.stops.length-1]]){
  const p=state.selection[kind],snapshot=state.settings[kind];if(!p||!snapshot||p.lat!==snapshot.lat||p.lon!==snapshot.lon)continue;
  state.route.stops[index]={...p,name:R.pointLabel(p)};state.settings[kind]={...p};
 }
 const checks=R.samples(state.route);state.points=state.points.map((p,i)=>({...p,name:checks[i].name,hasName:checks[i].hasName}));render();
}
function chooseMapPoint(kind,lat,lon){commitPoint(kind,{lat,lon,name:''},true);}
function mapPoint(lat,lon){
 const p={lat,lon};if(!R.validPoint(p)){$('pickStatus').textContent='เลือกจุดในขอบเขตทดลองบริเวณประเทศไทย';return;}
 if(state.pickTarget){chooseMapPoint(state.pickTarget,lat,lon);return;}
 if(map)L.popup().setLatLng([lat,lon]).setContent(`<div class="map-choice"><p>${R.coordinateLabel(p)}</p><button type="button" onclick="RouteRainUI.chooseMapPoint('origin',${lat},${lon})">A · ใช้เป็นต้นทาง</button><button type="button" onclick="RouteRainUI.chooseMapPoint('destination',${lat},${lon})">B · ใช้เป็นปลายทาง</button></div>`).openOn(map);
}
function swapPoints(){for(const k of ['origin','destination']){cancelSearch(k);cancelName(k);}stopPicking();const {origin,destination}=state.selection;state.selection={origin:destination,destination:origin};endpointChanged();for(const k of ['origin','destination'])if(!state.selection[k]){$(k+'Input').value='';$(k+'Meta').textContent='';}}
function useExample(){
 for(const k of ['origin','destination']){cancelSearch(k);cancelName(k);}stopPicking();state.selection={origin:{...R.CITIES[0]},destination:{...R.CITIES[5]}};state.example=true;
 document.querySelector('input[name=vehicle][value=moto]').checked=true;$('source').value='rain';$('date').value='2026-11-26';$('departure').value='08:00';
 updateSourceHelp();invalidatePlan('โหลดตัวอย่างแล้ว กดเริ่มเส้นทางเพื่อดู 08:00 → 10:45 และคำเตือน 10:25');syncSelection();fitMap();
}
function settings(){return {vehicle:document.querySelector('input[name=vehicle]:checked').value,source:$('source').value,day:$('date').value,hhmm:$('departure').value,origin:state.selection.origin?{...state.selection.origin}:null,destination:state.selection.destination?{...state.selection.destination}:null,example:state.example};}
function error(text,id){if(id==='source')$('advanced').open=true;$('formError').textContent=text;$(id).setAttribute('aria-invalid','true');$(id).focus();return null;}
function validate(s){
 $('formError').textContent='';for(const id of ['date','departure','originInput','destinationInput','source'])$(id).removeAttribute('aria-invalid');
 if(!R.validPoint(s.origin))return error('เลือกต้นทางหรือใส่พิกัดให้ถูกต้อง','originInput');
 if(!R.validPoint(s.destination))return error('เลือกปลายทางหรือใส่พิกัดให้ถูกต้อง','destinationInput');
 if(R.haversine([s.origin.lon,s.origin.lat],[s.destination.lon,s.destination.lat])<50)return error('ต้นทางและปลายทางต้องห่างกันอย่างน้อย 50 เมตร','destinationInput');
 if(s.source==='rain'&&!s.example)return error('ฉากฝนจากเอกสารใช้กับเส้นทางตัวอย่าง กดใช้ตัวอย่างจากเอกสาร หรือเลือกพยากรณ์ล่าสุด','source');
 const dep=R.departure(s.day,s.hhmm);if(!Number.isFinite(dep))return error('กรุณาใส่วันและเวลาออกให้ถูกต้อง',s.day?'departure':'date');
 if(s.source==='live'){
  if(s.day<R.dateKey(Date.now())||s.day>R.dateKey(Date.now()+5*86400000))return error('เลือกวันตั้งแต่วันนี้ถึงอีก 5 วัน','date');
  if(dep<Date.now())return error('เวลาออกผ่านไปแล้ว เลือกเวลาในอนาคต','departure');
 }
 return dep;
}
async function resolveRoute(s,signal){
 state.routeError=false;
 if(s.example){
  try{return await getJSON('/api/route',signal,28000);}
  catch(e){if(signal.aborted)throw e;state.routeError=true;return await getJSON('../data/route_osrm.json',signal,5000);}
 }
 const query=new URLSearchParams({origin:formatCoordinates(s.origin),destination:formatCoordinates(s.destination)});
 const payload=await getJSON('/api/route?'+query,signal,28000);return {...payload,stops:[{...s.origin,name:R.pointLabel(s.origin)},{...s.destination,name:R.pointLabel(s.destination)}]};
}
async function plan(){
 stopPicking();cancelSpeech();const s=settings(),dep=validate(s);
 if(dep===null){invalidatePlan('กรุณาแก้ข้อมูลที่ระบุ แล้วกดเริ่มเส้นทางอีกครั้ง');return;}
 const request=++state.request;state.controller?.abort();state.controller=new AbortController();const signal=state.controller.signal;
 state.ready=false;state.points=[];state.forecastError=false;state.forecastAt=null;state.elapsed=0;state.settings={...s,dep};$('elapsed').value=0;
 clearResults();setLoading(true);$('loadStatus').textContent='กำลังคำนวณเส้นทางตามต้นทาง–ปลายทางที่เลือก…';$('noticeTitle').textContent='กำลังเริ่มเส้นทาง';$('noticeText').textContent='รอเส้นทางและเวลาถึงก่อนประเมินฝน';
 try{
  const payload=await resolveRoute(s,signal);if(request!==state.request)return;state.routePayload=payload;
  const template=s.example&&(s.source!=='live'||s.vehicle==='moto');
  state.route=R.trackFromRoute(payload,s.vehicle,template);
  const checks=R.samples(state.route);let locations=null;
  if(s.source==='live'){
   $('loadStatus').textContent=`ได้เส้นทางแล้ว กำลังดึงพยากรณ์ ${checks.length} จุด…`;
   try{
    const query=new URLSearchParams({lat:checks.map(p=>p.lat.toFixed(4)).join(','),lon:checks.map(p=>p.lon.toFixed(4)).join(',')});
    const data=await getJSON('/api/forecast?'+query,signal,35000);if(request!==state.request)return;
    if(!Array.isArray(data.locations)||data.locations.length!==checks.length||!Number.isFinite(Date.parse(data.retrievedAt)))throw Error('Invalid forecast response');
    locations=data.locations;state.forecastAt=data.retrievedAt;
   }catch(e){if(request!==state.request)return;state.forecastError=true;}
  }
  if(request!==state.request)return;
  state.points=R.assess(checks,dep,s.source,locations);state.ready=true;reconcileNames();drawRoute();render();fitMap();
  $('loadStatus').textContent=state.forecastError?'ได้เส้นทางแล้ว แต่ดึงพยากรณ์ไม่สำเร็จ แสดงไม่มีข้อมูลฝน กดเริ่มเส้นทางเพื่อลองใหม่':s.source==='live'?`เริ่มเส้นทางแล้ว · รับพยากรณ์ ${checks.length} จุดเมื่อ ${R.time(Date.parse(state.forecastAt))} น.`:`เริ่มเส้นทางแล้ว · ฝนจำลอง ${checks.length} จุด`;
 }catch(e){
  if(request!==state.request)return;state.ready=false;state.points=[];clearResults();
  $('loadStatus').textContent='คำนวณเส้นทางไม่ได้ เลือกจุดใกล้ถนนแล้วกดเริ่มเส้นทางอีกครั้ง';$('noticeTitle').textContent='ยังเริ่มเส้นทางไม่ได้';$('noticeText').textContent='บริการเส้นทางอาจไม่พร้อม หรือจุดที่เลือกไม่มีถนนเชื่อมถึงกัน ระบบไม่ใช้เส้นทางเก่ามาแทน';$('timeline').innerHTML='<tr><td colspan="4">ยังไม่มีเส้นทางสำหรับต้นทางและปลายทางชุดนี้</td></tr>';
 }finally{if(request===state.request)setLoading(false);}
}
function initMap(){
 if(!window.L){$('mapStatus').textContent='โหลดเครื่องมือแผนที่ไม่ได้ ตารางเวลาและคำเตือนยังใช้งานได้';return;}
 map=L.map('map',{scrollWheelZoom:true}).setView([15.15,101.65],7);
 map.getContainer().setAttribute('lang','th');
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).on('tileerror',()=>{$('mapStatus').textContent='ภาพพื้นหลังแผนที่บางส่วนโหลดไม่ได้ ลองตรวจอินเทอร์เน็ต เส้นทางและตารางยังแสดงได้';}).addTo(map);
 map.zoomControl.setPosition('topright');
 const z=map.getContainer().querySelectorAll('.leaflet-control-zoom a');if(z[0]){z[0].setAttribute('aria-label','ขยายแผนที่');z[0].title='ขยายแผนที่';}if(z[1]){z[1].setAttribute('aria-label','ย่อแผนที่');z[1].title='ย่อแผนที่';}
 weatherLayer=L.layerGroup().addTo(map);cityLayer=L.layerGroup().addTo(map);selectionLayer=L.layerGroup().addTo(map);
 map.on('click',event=>mapPoint(event.latlng.lat,event.latlng.lng));
}
function drawRoute(){
 if(!map)return;
 weatherLayer.clearLayers();cityLayer.clearLayers();
 if(baseLine)baseLine.remove();
 baseLine=L.polyline(state.route.track.map(p=>[p.lat,p.lon]),{color:'#b5c5cd',weight:11,opacity:.8,dashArray:state.route.roadGeometry?null:'7 9'}).addTo(map);
 state.points.slice(1).forEach((p,i)=>{
  const prev=state.points[i];
  const line=L.polyline(R.pathBetween(state.route.track,prev.minute,p.minute),{color:R.COLORS[p.level],weight:6,opacity:.95,dashArray:p.level==='unknown'||!state.route.roadGeometry?'5 8':null}).addTo(weatherLayer);
  const observed=state.settings.source==='live'?'พยากรณ์':'ข้อมูลจำลอง';
  const details=p.level==='unknown'?'ไม่มีข้อมูล':`โอกาส ${p.prob}% · ${p.mm} มม. ในชั่วโมง`;
  line.bindPopup(`<strong>${escapeHTML(p.name)}</strong><br>ไปถึง ${R.time(p.eta)} น. · ${R.date(p.eta)}<br>${observed}: ${R.LABELS[p.level]}<br>${details}`);
 });
 state.route.stops.slice(1,-1).forEach((c,j)=>{const i=j+1;return L.circleMarker([c.lat,c.lon],{radius:5,color:'#193847',weight:2,fillColor:'white',fillOpacity:1}).bindTooltip(escapeHTML(c.name),{direction:'top'}).bindPopup(`<strong>${escapeHTML(c.name)}</strong><br>ไปถึง ${R.time(state.settings.dep+state.route.cityOffsets[i]*60000)} น.`).addTo(cityLayer);});
 positionMarker=L.circleMarker([state.route.track[0].lat,state.route.track[0].lon],{radius:8,color:'white',weight:3,fillColor:'#0b57d0',fillOpacity:1}).bindTooltip('ตำแหน่งจำลอง').addTo(map);
}
function fitMap(){if(!map)return;if(baseLine)map.fitBounds(baseLine.getBounds(),{padding:[28,30],animate:false});else{const points=[state.selection.origin,state.selection.destination].filter(R.validPoint);if(points.length===2)map.fitBounds(L.latLngBounds(points.map(p=>[p.lat,p.lon])),{padding:[35,35],animate:false});}}
function render(){
 if(!state.ready)return;
 const {settings:s,route,points,elapsed}=state;
 const live=s.source==='live',first=R.nextHazard(points,0),now=s.dep+elapsed*60000;
 $('modeBadge').textContent=live?'เริ่มเส้นทางแล้ว · พยากรณ์ล่าสุด':'เริ่มเส้นทางแล้ว · ฝนจำลอง';$('modeBadge').dataset.live=String(live);
 $('departureTime').textContent=R.time(s.dep);$('departureDate').textContent=R.date(s.dep);
 $('arrivalTime').textContent=R.time(s.dep+route.total*60000);$('arrivalDate').textContent=R.date(s.dep+route.total*60000);
 const unknown=points.filter(p=>p.level==='unknown').length;
 $('firstRainTime').dataset.level=first?first.level:unknown?'unknown':'dry';
 $('firstRainTime').textContent=first?R.time(first.eta):unknown?'ยังไม่ทราบ':'ไม่พบฝน';
 $('firstRainPlace').textContent=first?`${first.name} · ${R.date(first.eta)}`:unknown?`ไม่มีข้อมูล ${unknown}/${points.length} จุด`:'ตามเวลาถึงของแผนนี้';
 $('duration').textContent=`เดินทางประมาณ ${R.duration(route.total)}`;
 $('distance').textContent=route.distance?`ตามเส้นทาง OSRM ${Math.round(route.distance)} กม.`:'ยังไม่มีระยะทางจากบริการ';
 const realTime=route.roadGeometry&&!(s.example&&(!live||s.vehicle==='moto'));
 $('timeBasis').textContent=realTime?(s.vehicle==='moto'?'เวลาอ้างอิงรถยนต์ OSRM':'เวลา OSRM · ไม่รวมจราจรสด'):'เวลาตัวอย่างจากแนวคิด';
 const moto=s.vehicle==='moto';$('routeNote').dataset.warning=String(moto||!route.roadGeometry);
 $('routeNote').textContent=moto?(s.example?'มอเตอร์ไซค์: เวลาตัวอย่างจากเอกสาร เส้นบนแผนที่อ้างอิงรถยนต์ ยังไม่ยืนยันข้อห้ามมอเตอร์เวย์':'มอเตอร์ไซค์: เส้นและเวลาอ้างอิงรถยนต์ OSRM ไม่ใช่เส้นทางหรือ ETA มอเตอร์ไซค์ที่ยืนยันแล้ว ต้องตรวจข้อห้ามถนนก่อนใช้งานจริง'):route.roadGeometry?`เส้นทางรถยนต์ OSRM ${s.example?'ผ่านจุดตามเอกสาร':'ระหว่างต้นทาง–ปลายทางที่เลือก ไม่มีจุดแวะเพิ่มเติม'} ไม่รวมรถติดหรือแวะพัก`:'บริการเส้นทางไม่พร้อม แสดงเพียงเส้นเชื่อมเมืองของฉากตัวอย่าง';
 $('mapCaption').textContent=route.roadGeometry?`เส้นทาง OSRM ${state.routeError?'จากสำเนาที่บันทึกไว้':'ที่ดึงจากบริการ'} · ${points.length} จุดตรวจ`: 'เส้นเชื่อมพิกัดเมืองชั่วคราว · ยังไม่มีเส้นทางตามถนน';
 $('mapTag').textContent=`${route.roadGeometry?'เส้นทางรถยนต์ OSRM':'เส้นเชื่อมเมือง'} · ${live?'พยากรณ์ล่าสุด':'ฝนจำลอง'}`;
 const routeRetrieved=Date.parse(state.routePayload?.retrievedAt);
 if(route.roadGeometry&&Number.isFinite(routeRetrieved))$('mapCaption').textContent+=` · ดึงเส้นทาง ${R.date(routeRetrieved)} ${R.time(routeRetrieved)} น.`;
 $('weatherStamp').textContent=live?state.forecastAt?`ดึง ${R.date(Date.parse(state.forecastAt))} ${R.time(Date.parse(state.forecastAt))}`:'ยังดึงพยากรณ์ไม่ได้':'ข้อมูลจำลอง';
 $('timelineCaption').textContent=`ทุกเวลาเป็นเวลาไทย · ตรวจทุก ${R.samplingInterval(route)} นาที + จุดเริ่ม/ปลายและจุดแวะ${unknown?` · ไม่มีข้อมูล ${unknown} จุด`:''}`;
 $('timeline').innerHTML=points.map((p,i)=>{
  const values=p.level==='unknown'?'—':`${p.prob}% / ${p.mm.toFixed(1)} มม.`;
  const interval=p.intervalEnd?`${R.time(p.intervalStart)}–${R.time(p.intervalEnd)} น.`:live?'ไม่มีข้อมูลชั่วโมงนี้':'ค่าจำลอง';
  return `<tr class="${p.minute<elapsed?'passed':''}"><td>${R.time(p.eta)} น.<small>${R.date(p.eta)}</small></td><td>${escapeHTML(p.name)}<small>${i===0?'ออกเดินทาง':`หลังออก ${R.duration(p.minute)}${p.minute<elapsed?' · ผ่านแล้วในตัวจำลอง':''}`}</small></td><td class="level" style="color:${R.COLORS[p.level]}">${R.LABELS[p.level]}</td><td>${values}<small>${interval}</small></td></tr>`;
 }).join('');
 $('elapsed').max=Math.ceil(route.total);$('elapsed').disabled=false;$('reset').disabled=false;
 $('clock').textContent=R.time(now)+' น.';$('elapsedText').textContent=`ผ่านไป ${R.duration(elapsed)}`;
 $('elapsed').setAttribute('aria-valuetext',`ผ่านไป ${Math.round(elapsed)} นาที เวลาจำลอง ${R.time(now)}`);
 $('rangeStart').textContent='ออก '+R.time(s.dep);$('rangeEnd').textContent='ถึง '+R.time(s.dep+route.total*60000);
 if(positionMarker){const pos=R.position(route.track,elapsed);positionMarker.setLatLng([pos.lat,pos.lon]);}
 $('preview').disabled=!first;$('previewHelp').textContent=first?'ปุ่มนี้เลื่อนนาฬิกาจำลองไปก่อนถึงจุดฝนแรก 20 นาที ไม่ใช่การเริ่มนำทาง':unknown?'ยังประเมินเวลาเตือนไม่ได้ เพราะมีจุดที่ไม่มีข้อมูลฝน':'แผนนี้ไม่พบช่วงฝน จึงไม่มีตัวอย่างเตือนก่อนถึงฝน';
 const next=R.nextHazard(points,elapsed);const activeIndex=points.findIndex(p=>p.minute>=elapsed);const active=points[activeIndex];const prior=points[activeIndex-1];
 const within=elapsed>0&&active&&prior&&['chance','rain'].includes(active.level)&&['chance','rain'].includes(prior.level);
 $('noticeLabel').textContent=elapsed===0?'สรุปก่อนออกเดินทาง':`ตัวอย่างคำเตือน ณ ${R.time(now)} น. · ${R.date(now)}`;
 $('warningSchedule').textContent='';
 const action=moto?'หาจุดจอดที่ปลอดภัยก่อนถึงช่วงฝน เพื่อใส่เสื้อกันฝน':'ลดความเร็ว เปิดไฟหน้า และเว้นระยะห่าง';
 if(elapsed>=route.total-.01){
  $('notice').dataset.level='dry';$('noticeTitle').textContent='ถึงปลายทางในตัวจำลองแล้ว';state.warning='การเดินทางจำลองสิ้นสุดแล้ว';
 }else if(within){
  $('notice').dataset.level=active.level;$('noticeTitle').textContent=`อยู่ในช่วงที่คาดว่ามีฝน · ${active.hasName?active.name:'จุดตรวจบริเวณนี้'}`;state.warning=`ช่วง${active.hasName?active.name:'จุดตรวจบริเวณนี้'} คาดว่ามีฝน ${moto?'จอดเฉพาะจุดที่ปลอดภัย ไม่หยุดบนช่องจราจร':action}`;
 }else if(next){
  const wait=Math.max(0,Math.round(next.minute-elapsed)),noticeTime=Math.max(s.dep,next.eta-20*60000);
  $('notice').dataset.level=next.level;
  $('noticeTitle').textContent=`${wait===0?'ถึงช่วงฝนแล้ว':`อีก ${R.duration(wait)} จะถึงช่วงฝน`}`;
  state.warning=`${wait===0?'ขณะนี้':`อีกประมาณ ${wait} นาที`} ช่วง${next.hasName?next.name:'จุดตรวจข้างหน้า'} ${next.level==='rain'?'ฝนแรง':'มีโอกาสฝน'} ${action}`;
  $('warningSchedule').textContent=`ไปถึง ${R.time(next.eta)} น. · เตือนล่วงหน้า 20 นาที ณ ${R.time(noticeTime)} น.${next.eta-s.dep<20*60000?' (เวลาเตือนอยู่ก่อนออก จึงสรุปให้ตั้งแต่ออกเดินทาง)':''}`;
 }else if(unknown){
  $('notice').dataset.level='unknown';$('noticeTitle').textContent='ยังสรุปว่าปลอดฝนไม่ได้';state.warning=`มี ${unknown} จุดที่ไม่มีข้อมูลฝน กรุณาตรวจข้อมูลก่อนออกเดินทาง`;
 }else{
  const passed=points.some(p=>p.minute<elapsed&&['rain','chance'].includes(p.level));
  $('notice').dataset.level='dry';$('noticeTitle').textContent=passed?'ผ่านช่วงฝนที่คาดการณ์แล้ว':'ไม่พบฝนตามเวลาไปถึงของแผนนี้';state.warning=passed?'ข้างหน้าไม่พบฝนในข้อมูลชุดนี้ ระวังถนนที่ยังเปียก':'พยากรณ์เปลี่ยนได้ ควรตรวจอีกครั้งก่อนออกเดินทาง';
 }
 $('noticeText').textContent=(live?'':'[ข้อมูลจำลอง] ')+state.warning;$('speak').disabled=false;
}
function preview(){if(!state.ready)return;cancelSpeech();const first=R.nextHazard(state.points,0);if(first){state.elapsed=Math.max(0,first.minute-20);$('elapsed').value=Math.round(state.elapsed);render();}}
function reset(){if(!state.ready)return;cancelSpeech();state.elapsed=0;$('elapsed').value=0;render();}
function speak(){
 if(!state.ready)return;
 cancelSpeech();if(!('speechSynthesis' in window)){$('speechStatus').textContent='เบราว์เซอร์นี้ไม่รองรับเสียง อ่านคำเตือนด้านบนแทนได้';return;}
 const voice=speechSynthesis.getVoices().find(v=>v.lang.toLowerCase().startsWith('th'));
 if(!voice){$('speechStatus').textContent='ไม่พบเสียงภาษาไทยในเครื่อง อ่านคำเตือนด้านบนแทนได้';return;}
 const u=new SpeechSynthesisUtterance((state.settings.source==='live'?'':'ตัวอย่างข้อมูลจำลอง ')+state.warning);u.lang='th-TH';u.voice=voice;
 u.onstart=()=>{$('speechStatus').textContent='กำลังอ่านคำเตือน…';};u.onend=()=>{$('speechStatus').textContent='อ่านคำเตือนจบแล้ว';};u.onerror=()=>{$('speechStatus').textContent='เล่นเสียงไม่ได้ อ่านคำเตือนด้านบนแทนได้';};speechSynthesis.speak(u);
}


function sourceChanged(){if($('source').value==='live')setLiveDefaults();else{$('date').value='2026-11-26';$('departure').value='08:00';}updateSourceHelp();invalidatePlan('เปลี่ยนข้อมูลฝนแล้ว กดเริ่มเส้นทางเพื่อคำนวณใหม่');}
window.RouteRainUI={plan,fitMap,preview,reset,speak,focusPoint,inputChanged,inputKey,searchNow,chooseResult,clearPoint,chooseMapPoint,mapPoint,swapPoints,useExample,choosePlace:(kind,p)=>commitPoint(kind,p,false),get state(){return state;},get pickers(){return picker;}};
for(const kind of ['origin','destination']){
 const input=$(kind+'Input');input.addEventListener('focus',()=>focusPoint(kind));input.addEventListener('input',()=>inputChanged(kind));input.addEventListener('keydown',event=>inputKey(event,kind));
 input.addEventListener('compositionstart',()=>{picker[kind].composing=true;cancelSearch(kind);});input.addEventListener('compositionend',()=>{picker[kind].composing=false;inputChanged(kind);});input.addEventListener('blur',()=>setTimeout(()=>closeResults(kind),180));
}
document.addEventListener?.('click',event=>{if(!event.target.closest?.('.point-field'))for(const kind of ['origin','destination'])closeResults(kind);});
$('source').addEventListener('change',sourceChanged);
for(const input of document.querySelectorAll('input[name=vehicle],#date,#departure'))input.addEventListener('change',()=>invalidatePlan('แก้การเดินทางแล้ว กดเริ่มเส้นทางเพื่อคำนวณใหม่'));
$('elapsed').addEventListener('input',()=>{if(!state.ready)return;cancelSpeech();state.elapsed=Math.min(state.route.total,Number($('elapsed').value));render();});
setLiveDefaults();updateSourceHelp();initMap();syncSelection();invalidatePlan();fitMap();
if(location.protocol==='file:')$('mapStatus').textContent='เปิดผ่าน http://127.0.0.1:8766 เพื่อใช้งานครบ';
