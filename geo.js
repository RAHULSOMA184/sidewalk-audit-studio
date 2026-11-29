'use strict';
// Google Maps is displayed through Google's own JavaScript API. No satellite tiles or Street View
// images are downloaded, exported, or stored in the local project file.
const GEO={map:null,panorama:null,service:null,marker:null,pending:null,mode:'normal',pin:null,ready:false,script:null,request:0,drawPending:false,heading:0,cameraPosition:null,streetZoom:1,streetDate:null,streetPano:null,overlayImage:null,overlayRequest:0,cameraOnPlan:null};
const geoAnchors=()=>ST.meta?(sheet().geoAnchors??[]):[];
const geoOpen=()=>{const dock=$('geoDock');dock.hidden=false;$('dockResizer').hidden=false;window.dispatchEvent(new Event('resize'));if(GEO.map){google.maps.event.trigger(GEO.map,'resize');geoRedraw()}geoUpdateUI()};
const geoClose=()=>{$('geoDock').hidden=true;$('dockResizer').hidden=true;window.dispatchEvent(new Event('resize'))};
$('geoToggle').onclick=()=>{$('geoDock').hidden?geoOpen():geoClose()};
$('openGeo').onclick=geoOpen;$('geoClose').onclick=geoClose;
function geoUpdateUI(){const n=geoAnchors().length;$('geoCount').textContent=`${Math.min(n,2)} / 2 pairs`;
 const help=$('geoHelp');if(GEO.pending?.stage==='plan')help.textContent='Step 1: CLICK an identifiable feature on the PDF drawing (e.g. street intersection).';
 else if(GEO.pending?.stage==='map')help.textContent='Step 2: CLICK the SAME feature on the satellite map at right.';
 else if(!GEO.ready)help.textContent='Connect Google Maps using your API key in the right sidebar. Then pair two matching points.';
 else if(n<2)help.textContent=`Add ${2-n} more matching plan ↔ map ${n===1?'point':'points'}. Choose points far apart for better alignment.`;
 else help.textContent='Aligned! Pan or zoom the satellite map to compare it with the semitransparent engineering plan. Use 📷 to inspect a sidewalk.';
}
$('pairGeo').onclick=()=>{if(!GEO.ready)return msg('Connect Google Maps first');if(geoAnchors().length>=2)return msg('Two points are already registered. Undo or clear to change them.');geoOpen();GEO.pending={stage:'plan',page:ST.page};setTool('select');geoUpdateUI()};
$('undoGeo').onclick=()=>{if(GEO.pending){GEO.pending=null;geoUpdateUI();return}if(!geoAnchors().length)return;pushHistory();geoAnchors().pop();modified();geoUpdateUI();geoRedraw()};
$('clearGeo').onclick=()=>{if(!geoAnchors().length&&!GEO.pending)return;if(!confirm('Remove georeferencing points for this sheet? Measurements remain unchanged.'))return;pushHistory();sheet().geoAnchors=[];GEO.pending=null;modified();geoUpdateUI();geoRedraw()};
window.geoPlanClick=(p)=>{if(GEO.pending?.stage!=='plan')return false;
 if(GEO.pending.page!==ST.page){GEO.pending=null;geoUpdateUI();msg('Choose control points on the same drawing sheet');return true}
 GEO.pending={stage:'map',page:ST.page,point:constrain(p)};geoUpdateUI();msg('Now click that same location on the satellite map');return true;
};
function geoMapClick(event){if(!event.latLng)return;
 if(GEO.pending?.stage==='map'){
  if(GEO.pending.page!==ST.page){GEO.pending=null;geoUpdateUI();return}
  const a={point:GEO.pending.point,lat:event.latLng.lat(),lng:event.latLng.lng()};
  if(geoAnchors().length===1){const prev=geoAnchors()[0],p=prev.point;
   if(Math.hypot((p.x-a.point.x)*ST.image.width,(p.y-a.point.y)*ST.image.height)<60){msg('Choose control points farther apart on the plan');return}
   if(Math.hypot(prev.lat-a.lat,prev.lng-a.lng)<0.00004){msg('Choose two distinct locations on the map');return}
  }
  pushHistory();sheet().geoAnchors??=[];sheet().geoAnchors.push(a);GEO.pending=null;modified();geoUpdateUI();geoRedraw();msg(`${geoAnchors().length}/2 georeference points captured`);return;
 }
 if(GEO.mode==='camera'){GEO.mode='normal';geoStreetAt(event.latLng);msg('Street View camera placed on the map')}
}
const toLatLng=(v)=>new google.maps.LatLng(v.lat,v.lng);
function mapXY(latlng){if(!GEO.ready||!GEO.map.getProjection())return null;const proj=GEO.map.getProjection(),c=proj.fromLatLngToPoint(GEO.map.getCenter()),p=proj.fromLatLngToPoint(latlng);
 let dx=p.x-c.x;if(dx>128)dx-=256;if(dx< -128)dx+=256;
 const z=2**GEO.map.getZoom(),el=$('geoMap');return {x:el.clientWidth/2+dx*z,y:el.clientHeight/2+(p.y-c.y)*z};
}
function geoSimilarity(){if(geoAnchors().length<2||!ST.image||!GEO.ready)return null;
 const a=geoAnchors(),p1={x:a[0].point.x*ST.image.width,y:a[0].point.y*ST.image.height},p2={x:a[1].point.x*ST.image.width,y:a[1].point.y*ST.image.height};
 const q1=mapXY(toLatLng(a[0])),q2=mapXY(toLatLng(a[1]));if(!q1||!q2)return null;
 const vx=p2.x-p1.x,vy=p2.y-p1.y,wx=q2.x-q1.x,wy=q2.y-q1.y;
 const l1=Math.hypot(vx,vy),l2=Math.hypot(wx,wy);if(l1<30||l2<1)return null;
 return {p1,q1,s:l2/l1,rot:Math.atan2(wy,wx)-Math.atan2(vy,vx)};
}
function geoCanvasSetup(cv,w,h,dpr){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);cv.style.width=w+'px';cv.style.height=h+'px';const c=cv.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);return c}
function geoRedraw(){if(!GEO.ready||$('geoDock').hidden)return;
 if(GEO.drawPending)return;GEO.drawPending=true;requestAnimationFrame(()=>{GEO.drawPending=false;
 const el=$('geoMap'),dpr=window.devicePixelRatio||1,w=el.clientWidth,h=el.clientHeight;if(w<5||h<5)return;
 const paper=geoCanvasSetup($('geoOverlay'),w,h,dpr),ann=geoCanvasSetup($('geoAnnotations'),w,h,dpr),tr=geoSimilarity();
 // The map fade is a white veil above imagery, below plan/measurement overlays.
 // Preserve Google attribution and map-type controls by leaving their edges uncovered.
 const veil=geoCanvasSetup($('mapFade'),w,h,dpr),mapOpacity=Number($('mapOpacity').value)/100;
 if(mapOpacity<1){veil.fillStyle=`rgba(255,255,255,${1-mapOpacity})`;veil.fillRect(0,45,w,Math.max(0,h-78));}

 if(tr){
  const {p1,q1,s,rot}=tr;
  // Keep PDF white transparent via multiply blend on the separate paper canvas;
  // measurements are drawn separately and remain vivid at any paper opacity.
  if($('overlayToggle').checked){paper.save();paper.globalAlpha=Number($('overlayOpacity').value)/100;paper.translate(q1.x,q1.y);paper.rotate(rot);paper.scale(s,s);paper.translate(-p1.x,-p1.y);paper.drawImage(GEO.overlayImage||ST.image,0,0,ST.image.width,ST.image.height);paper.restore()}
  ann.save();ann.translate(q1.x,q1.y);ann.rotate(rot);ann.scale(s,s);ann.translate(-p1.x,-p1.y);
  for(const seg of getSegments()){
   if(!seg.points||seg.points.length<2)continue;
   const c=colors[seg.type]||colors.uncertain,pts=seg.points.map(p=>({x:p.x*ST.image.width,y:p.y*ST.image.height}));
   ann.beginPath();pts.forEach((p,i)=>i?ann.lineTo(p.x,p.y):ann.moveTo(p.x,p.y));
   ann.lineJoin='round';ann.lineCap='round';ann.strokeStyle='white';ann.lineWidth=5/s;ann.stroke();ann.strokeStyle=seg.id===ST.selected?SELECT_BLUE:c;ann.lineWidth=3/s;ann.stroke();
   if(seg.label!==false&&$('showLabels').checked){const at=pts[Math.floor((pts.length-1)/2)],txt=distance(seg.points).toFixed(1)+' ft';ann.font=`bold ${12/s}px Arial`;const tw=ann.measureText(txt).width;ann.fillStyle='#fff';ann.fillRect(at.x-tw/2-4/s,at.y-24/s,tw+8/s,18/s);ann.fillStyle='#163c50';ann.textAlign='center';ann.fillText(txt,at.x,at.y-10/s)}
  }
  ann.restore();
 }
 // Camera cone is in geographic/map space and follows the actual Street View POV.
 if(GEO.cameraPosition){const at=mapXY(new google.maps.LatLng(GEO.cameraPosition.lat,GEO.cameraPosition.lng));if(at){
  const heading=(GEO.heading||0)*Math.PI/180,half=(GEO.streetZoom>1?28:42)*Math.PI/180;
  const radius=70;ann.save();ann.beginPath();ann.moveTo(at.x,at.y);
  // Screen direction for geographic heading: north = up, east = right.
  for(let i=0;i<=32;i++){const angle=heading-half+2*half*i/32;ann.lineTo(at.x+radius*Math.sin(angle),at.y-radius*Math.cos(angle))}
  ann.closePath();ann.fillStyle='rgba(39,111,250,.18)';ann.strokeStyle='rgba(20,95,235,.8)';ann.lineWidth=1.8;ann.fill();ann.stroke();
  ann.translate(at.x,at.y);ann.rotate(heading);ann.fillStyle='#1267e8';ann.strokeStyle='white';ann.lineWidth=2;
  ann.beginPath();ann.moveTo(0,-17);ann.lineTo(11,9);ann.lineTo(0,4);ann.lineTo(-11,9);ann.closePath();ann.fill();ann.stroke();ann.restore();
 }}
 });
}
$('mapOpacity').oninput=()=>{$('mapOpacityValue').textContent=$('mapOpacity').value+'%';geoRedraw()};
$('overlayOpacity').oninput=geoRedraw;$('overlayToggle').onchange=geoRedraw;
$('overlayStrength').oninput=()=>{ $('overlayStrengthValue').textContent=$('overlayStrength').value+'%';$('geoOverlay').style.opacity=Number($('overlayStrength').value)/100;geoRedraw() };
window.geoLoadOverlay=async()=>{const token=++GEO.overlayRequest;GEO.overlayImage=null;if(!ST.meta||!ST.image)return;
 try{const response=await fetch(`/api/overlay?id=${encodeURIComponent(ST.project)}&page=${ST.page}`);
 if(!response.ok)throw new Error('Overlay unavailable');const blob=await response.blob(),url=URL.createObjectURL(blob),img=new Image();
 try{await new Promise((ok,fail)=>{img.onload=ok;img.onerror=fail;img.src=url})}finally{URL.revokeObjectURL(url)}
 if(token!==GEO.overlayRequest)return;GEO.overlayImage=img;geoRedraw();
 }catch(e){console.warn('Using main plan image as aerial fallback',e);geoRedraw()}
};
$('focusGeo').onclick=()=>{if(!GEO.ready)return msg('Connect Google Maps first');
 if(geoAnchors().length){const a=geoAnchors();GEO.map.setCenter({lat:a.reduce((v,x)=>v+x.lat,0)/a.length,lng:a.reduce((v,x)=>v+x.lng,0)/a.length});GEO.map.setZoom(19)}
 else msg('Pair two control points to locate your plan on the map');geoRedraw()};
$('cameraFromMap').onclick=()=>{if(!GEO.ready)return msg('Connect Google Maps first');geoOpen();GEO.mode='camera';msg('Click the satellite map to place a Street View camera')};
function planToLatLng(p){const anchors=geoAnchors();if(anchors.length<2||!GEO.ready||!GEO.map.getProjection())return null;
 const proj=GEO.map.getProjection(),a=anchors,b1=a[0].point,b2=a[1].point;
 const w=ST.meta.sizes[ST.page][0],h=ST.meta.sizes[ST.page][1];
 const vx=(b2.x-b1.x)*w,vy=(b2.y-b1.y)*h;
 const g1=proj.fromLatLngToPoint(toLatLng(a[0])),g2=proj.fromLatLngToPoint(toLatLng(a[1]));
 const wx=g2.x-g1.x,wy=g2.y-g1.y,den=vx*vx+vy*vy;if(den<1)return null;
 // Similarity transform from PDF (points, aspect-correct) to Mercator world coordinates.
 const A=(vx*wx+vy*wy)/den,B=(vx*wy-vy*wx)/den;
 const px=(p.x-b1.x)*w,py=(p.y-b1.y)*h;
 return proj.fromPointToLatLng(new google.maps.Point(g1.x+A*px-B*py,g1.y+B*px+A*py));
}
window.geoDropOnPlan=(p)=>{if(!GEO.ready)return msg('Connect Google Maps before placing a camera');const loc=planToLatLng(constrain(p));if(!loc)return msg('Pair two plan ↔ satellite control points before dropping a camera');
 sheet().camera={point:constrain(p),lat:loc.lat(),lng:loc.lng()};modified();geoOpen();geoStreetAt(loc);paint();setTool('select')};
function geoMarkerSync(){
 if(!GEO.ready||!GEO.cameraPosition)return;
 const gps=GEO.cameraPosition;
 if(!GEO.marker){GEO.marker=new google.maps.Marker({map:GEO.map,title:'Street View camera',zIndex:999,
 icon:{path:google.maps.SymbolPath.FORWARD_CLOSED_ARROW,scale:6,rotation:0,fillColor:'#1267e8',fillOpacity:1,strokeColor:'#ffffff',strokeWeight:2}})}
 GEO.marker.setPosition(gps);const icon={...GEO.marker.getIcon(),rotation:((GEO.heading||0)%360+360)%360};GEO.marker.setIcon(icon);
 // Map camera follows panorama geographic position; plan camera is generated from same GPS point.
 geoRedraw();paint();
}
function latLngToPlan(loc){
 if(!GEO.ready||geoAnchors().length<2||!GEO.map.getProjection()||!ST.meta)return null;
 const a=geoAnchors(),pr=GEO.map.getProjection(),q1=pr.fromLatLngToPoint(toLatLng(a[0])),q2=pr.fromLatLngToPoint(toLatLng(a[1])),z=pr.fromLatLngToPoint(new google.maps.LatLng(loc.lat,loc.lng));
 const [w,h]=ST.meta.sizes[ST.page],dx=(a[1].point.x-a[0].point.x)*w,dy=(a[1].point.y-a[0].point.y)*h,wx=q2.x-q1.x,wy=q2.y-q1.y;
 const den=dx*wx+dy*wy,cr=dx*wy-dy*wx,mag2=wx*wx+wy*wy;if(mag2<1e-15)return null;
 const u=z.x-q1.x,v=z.y-q1.y;
 const px=(u*den+v*cr)/mag2,py=(v*den-u*cr)/mag2;
 return {x:a[0].point.x+px/w,y:a[0].point.y+py/h};
}
function planCameraDirection(){
 const tr=geoSimilarity();return ((GEO.heading||0)*Math.PI/180)-(tr?.rot||0);
}
function geoStreetAt(loc){if(!GEO.ready)return;geoOpen();$('streetWrap').hidden=false;$('streetResizer').hidden=false;
 const geo={lat:loc.lat(),lng:loc.lng()};if(GEO.marker)GEO.marker.setMap(null);
 GEO.cameraPosition=geo;geoMarkerSync();
 $('streetStatus').textContent='Looking for nearest Street View panorama…';$('streetCaptureDate').textContent='Capture date: checking…';$('streetMoreDates').disabled=true;
 const n=++GEO.request;GEO.service.getPanorama({location:geo,radius:100,source:google.maps.StreetViewSource.OUTDOOR},(data,status)=>{
  if(n!==GEO.request)return;
  if(status==='OK'&&data?.location?.pano){GEO.panorama.setPano(data.location.pano);GEO.panorama.setVisible(true);GEO.panorama.setPov({heading:GEO.heading||0,pitch:0});GEO.cameraPosition={lat:data.location.latLng.lat(),lng:data.location.latLng.lng()};geoMarkerSync();$('streetStatus').textContent='Street View reference imagery. For older imagery, open Google Maps and choose See more dates (when available).';geoUpdateCaptureDate(data);}
  else{$('streetStatus').textContent='No nearby Street View panorama available; try dropping the camera elsewhere.';$('streetCaptureDate').textContent='Capture date: unavailable';}
 });
 google.maps.event.trigger(GEO.panorama,'resize');
}
$('closeStreet').onclick=()=>{$('streetWrap').hidden=true;$('streetResizer').hidden=true;GEO.panorama?.setVisible(false)};
window.geoPaintPlanCamera=(c,locate)=>{const pin=GEO.cameraPosition;if(!pin||!GEO.ready||geoAnchors().length<2)return;const planPoint=latLngToPlan(pin);if(!planPoint)return;const p=locate(planPoint);
 c.save();const a=planCameraDirection();c.fillStyle='rgba(30,108,240,.14)';c.strokeStyle='#1267e8';c.lineWidth=1.5;c.beginPath();c.moveTo(p.x,p.y);for(let i=0;i<=20;i++){const theta=a-.65+1.3*i/20;c.lineTo(p.x+50*Math.sin(theta),p.y-50*Math.cos(theta))}c.closePath();c.fill();c.stroke();c.translate(p.x,p.y);c.rotate(a);c.fillStyle='#1267e8';c.strokeStyle='#fff';c.lineWidth=2;c.beginPath();c.moveTo(0,-13);c.lineTo(9,8);c.lineTo(0,3);c.lineTo(-9,8);c.closePath();c.fill();c.stroke();c.restore();};
window.geoSheetChanged=()=>{GEO.pending=null;GEO.cameraPosition=null;geoUpdateUI();geoRedraw();if(GEO.marker){GEO.marker.setMap(null);GEO.marker=null}};
window.geoProjectChanged=()=>{GEO.pending=null;GEO.pin=null;GEO.cameraPosition=null;if(GEO.marker){GEO.marker.setMap(null);GEO.marker=null}GEO.overlayImage=null;geoRedraw()};
window.geoDataChanged=()=>{geoUpdateUI();geoRedraw()};
async function initGoogle(){if(GEO.ready)return geoOpen();const key=$('googleKey').value.trim();if(!key)return msg('Paste a Google Maps JavaScript API key first');
 $('initMaps').disabled=true;$('initMaps').textContent='Connecting…';
 try{
  if(!window.google?.maps){await new Promise((resolve,reject)=>{
   const cb='__auditGoogleMapsReady';const timer=setTimeout(()=>reject(new Error('Maps API timed out. Check key, internet, billing and APIs.')),18000);
   window[cb]=()=>{clearTimeout(timer);resolve()};const scr=document.createElement('script');scr.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key)+'&callback='+cb+'&v=weekly&loading=async';scr.async=true;scr.onerror=()=>{clearTimeout(timer);reject(new Error('Google Maps script could not load'))};document.head.append(scr);
  })}
  if(!window.google?.maps)throw Error('Maps API unavailable');
  GEO.map=new google.maps.Map($('geoMap'),{center:{lat:42.3601,lng:-71.0589},zoom:18,mapTypeId:'hybrid',tilt:0,streetViewControl:false,fullscreenControl:false,gestureHandling:'greedy'});
  GEO.panorama=new google.maps.StreetViewPanorama($('streetPanorama'),{visible:false,addressControl:true,linksControl:true,motionTracking:false});
  GEO.service=new google.maps.StreetViewService();GEO.map.addListener('click',geoMapClick);setupMapSearch();
  // Keep the blue arrow and view cone in sync while the user drags/rotates Street View.
  GEO.panorama.addListener('pov_changed',()=>{const pov=GEO.panorama.getPov();GEO.heading=(Number(pov.heading)||0);geoMarkerSync()});
  GEO.panorama.addListener('zoom_changed',()=>{GEO.streetZoom=GEO.panorama.getZoom();geoRedraw()});
  GEO.panorama.addListener('pano_changed',()=>{const id=GEO.panorama.getPano();if(!id||id===GEO.streetPano)return;GEO.streetPano=id;GEO.service.getPanorama({pano:id},(data,status)=>{if(GEO.panorama.getPano()===id&&status==='OK')geoUpdateCaptureDate(data)});});
  GEO.panorama.addListener('position_changed',()=>{const loc=GEO.panorama.getPosition();if(!loc)return;GEO.cameraPosition={lat:loc.lat(),lng:loc.lng()};geoMarkerSync()});
  for(const ev of ['bounds_changed','idle','zoom_changed'])GEO.map.addListener(ev,geoRedraw);
  GEO.ready=true;$('geoMapPlaceholder').hidden=true;geoOpen();geoUpdateUI();geoRedraw();
  // Geocode official project intersection; if it fails, the fallback city coordinates remain usable.
  // No location is assumed; the reviewer georeferences their uploaded design plans.
  msg('Google Maps connected. Add two plan/map control point pairs to align aerial imagery.');
 }catch(e){console.error(e);msg('Maps setup failed: '+e.message)}finally{$('initMaps').disabled=false;$('initMaps').textContent='Connect Maps'}
}
$('initMaps').onclick=initGoogle;
function geoUpdateCaptureDate(data){
 GEO.streetDate=data?.imageDate||null;GEO.streetPano=data?.location?.pano||GEO.panorama?.getPano()||null;
 $('streetCaptureDate').textContent=GEO.streetDate?`Captured: ${GEO.streetDate}`:'Capture date: not provided by Google';
 $('streetMoreDates').disabled=!GEO.cameraPosition;
}
$('streetMoreDates').onclick=()=>{
 if(!GEO.cameraPosition)return;
 const p=GEO.cameraPosition,pov=GEO.panorama?.getPov()||{heading:0,pitch:0};
 const link=`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(p.lat+','+p.lng)}&heading=${encodeURIComponent(Math.round(pov.heading||0))}&pitch=${encodeURIComponent(Math.round(pov.pitch||0))}`;
 window.open(link,'_blank','noopener,noreferrer');
 msg('Google Maps opens separately. Use “See more dates” there when historical panoramas exist.');
};
const geoGeocoder=()=>new google.maps.Geocoder();
function geoMapSearch(){const query=$('mapSearchInput').value.trim();if(!GEO.ready)return msg('Connect Google Maps first');if(!query)return;
 $('mapSearchState').textContent='Searching…';geoGeocoder().geocode({address:query},(results,status)=>{
  if(status==='OK'&&results?.length){const r=results[0];GEO.map.panTo(r.geometry.location);if(r.geometry.viewport)GEO.map.fitBounds(r.geometry.viewport);else GEO.map.setZoom(18);$('mapSearchState').textContent=r.formatted_address;geoRedraw()}
  else{$('mapSearchState').textContent='Location not found';msg('No map search results. Try a street address or city.')}
 });
}
$('mapSearchGo').onclick=geoMapSearch;
$('mapSearchInput').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();geoMapSearch()}});
function setupMapSearch(){/* Google Maps Geocoding API via JavaScript supports text address search without deprecated SearchBox. */}

// Add a camera icon on the engineering plan without changing existing line measurements.
const oldPaint=paint;paint=function(){oldPaint();if(ST.image)window.geoPaintPlanCamera(ctx,locate)};

// Dragging splitters avoids forcing either map or panorama into a fixed card size.
(function initPanels(){
 const stage=$('planStage'),dock=$('geoDock'),split=$('dockResizer'),map=$('geoMapWrap'),street=$('streetWrap'),vsplit=$('streetResizer'),ws=$('workspace');
 function reflow(){resize();if(GEO.ready){google.maps.event.trigger(GEO.map,'resize');if(GEO.panorama)google.maps.event.trigger(GEO.panorama,'resize');geoRedraw()}}
 function splitter(handle,move){handle.addEventListener('pointerdown',e=>{e.preventDefault();handle.setPointerCapture(e.pointerId);handle.classList.add('drag-active')});handle.addEventListener('pointermove',e=>{if(!handle.hasPointerCapture(e.pointerId))return;move(e);reflow()});for(const evt of ['pointerup','pointercancel'])handle.addEventListener(evt,e=>{handle.classList.remove('drag-active');if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);reflow()})}
 splitter(split,e=>{const box=stage.getBoundingClientRect();const width=Math.max(230,Math.min(box.width-230,box.right-e.clientX));dock.style.width=width+'px';dock.style.setProperty('--geo-width',width+'px')});
 splitter(vsplit,e=>{const r=map.getBoundingClientRect(),desired=e.clientY-r.top;map.style.height=Math.max(120,Math.min(650,desired))+'px';const streetHeight=Math.max(115,Math.min(750,window.innerHeight-e.clientY-125));$('streetPanorama').style.height=streetHeight+'px'});
 function toggle(id,cls,button,open,closed){$(button).addEventListener('click',()=>{const collapsed=ws.classList.toggle(cls);$(button).textContent=collapsed?open:closed;$(button).title=collapsed?'Expand panel':'Collapse panel';requestAnimationFrame(reflow)})}
 toggle(null,'left-hidden','collapseLeft','›','‹');toggle(null,'right-hidden','collapseRight','‹','›');
 const ro=new ResizeObserver(()=>{if(!GEO.ready)return;geoRedraw()});ro.observe(map);ro.observe(dock);
})();
