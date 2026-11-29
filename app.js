'use strict';
const $=id=>document.getElementById(id);
const colors={new:'#168666',reconstructed:'#e14e4e',resurfaced:'#e14e4e',uncertain:'#a88823'};
const VECTOR_PAGE=$('vectorPage');
let vectorLoadToken=0;
function syncVectorPage(){if(!ST.image||VECTOR_PAGE.hidden)return;VECTOR_PAGE.style.width=ST.image.width+'px';VECTOR_PAGE.style.height=ST.image.height+'px';VECTOR_PAGE.style.transform=`translate(${ST.panX}px,${ST.panY}px) scale(${ST.scale})`;}
async function loadVectorPage(){const token=++vectorLoadToken;VECTOR_PAGE.hidden=true;if(!$('vectorFidelity').checked||!ST.project||!ST.meta||!ST.image)return;const page=ST.page,pid=ST.project;try{const r=await fetch(`/api/vector?id=${encodeURIComponent(pid)}&page=${page}`,{cache:'no-store'});if(!r.ok)throw Error('Vector drawing not available');const blob=await r.blob();const url=URL.createObjectURL(blob);const img=new Image();try{await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(Error('SVG unsupported'));img.src=url});if(token!==vectorLoadToken||pid!==ST.project||page!==ST.page)return;VECTOR_PAGE.src=url;VECTOR_PAGE.hidden=false;syncVectorPage();paint();}finally{setTimeout(()=>URL.revokeObjectURL(url),15000)}}catch(err){console.warn('Using exact PDF raster fallback:',err);VECTOR_PAGE.hidden=true;paint();}}
const SELECT_BLUE='#156cfa';
const labels={new:'New',reconstructed:'Reconstructed',resurfaced:'Reconstructed',uncertain:'Ungrouped'};
const ST={project:null,meta:null,page:0,scale:1,fitScale:1,panX:0,panY:0,image:null,imageSize:null,tool:'select',selected:null,vertex:-1,draft:null,drawCursor:null,drawPointerInside:false,edgePanFrame:0,edgePanPrevious:0,calPoints:[],calStart:null,drag:null,moved:false,spaceHeld:false,suppressClick:false,contextPoint:null,highResolution:2,loadToken:0,history:[],future:[],data:{},loaded:false};
const canvas=$('canvas'),ctx=canvas.getContext('2d');
const key=()=>`audit_studio_v1_${ST.project}`; // Clean workspace; older measurements are not imported automatically
let saveTimer=0, toastTimer=0;
const msg=s=>{const el=$('toast');el.textContent=s;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,3200)};
const deep=x=>JSON.parse(JSON.stringify(x));
const sheet=()=>{ST.data.sheets??={};return ST.data.sheets[ST.page]??={segments:[],feetPerInch:20,calibration:null}};
function pushHistory(){ST.history.push(deep(ST.data));if(ST.history.length>80)ST.history.shift();ST.future.length=0;}
function modified(){window.geoDataChanged?.();clearTimeout(saveTimer);$('saveStatus').textContent='Saving…';saveTimer=setTimeout(()=>{try{localStorage.setItem(key(),JSON.stringify(ST.data));$('saveStatus').textContent='Saved locally'}catch(e){$('saveStatus').textContent='Storage full — export JSON';msg('Could not save in browser. Export JSON to preserve work.')}},260);updateSidebar();paint();}
function loadLocal(){try{ST.data=JSON.parse(localStorage.getItem(key()))||{}}catch{ST.data={}};if(!ST.data.sheets)ST.data={sheets:{}};migrate();ST.history=[];ST.future=[];}
function migrate(){for(const sh of Object.values(ST.data.sheets||{}))for(const s of (sh.segments||[])){
 // For old projects, group membership takes priority over the old disconnected classification.
 if(Object.prototype.hasOwnProperty.call(s,'group')){if(s.group==='new')s.type='new';else if(s.group==='reconstructed')s.type='resurfaced';else s.type='uncertain';delete s.group;}
}}

function factor(){const sh=sheet();return sh.calibration?.feetPerPdfPoint??sh.feetPerInch/72;}
function distance(points){if(!ST.meta||points.length<2)return 0;const [w,h]=ST.meta.sizes[ST.page];let d=0;for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];d+=Math.hypot((b.x-a.x)*w,(b.y-a.y)*h)}return d*factor()}
function getSegments(){return sheet().segments}
function segmentGroup(s){return s.type==='new'?'new':(['resurfaced','reconstructed'].includes(s.type)?'reconstructed':'ungrouped')}
function groupName(g){return g==='new'?'New':g==='reconstructed'?'Reconstructed':'Ungrouped'}
function cursorDefault(){return ST.tool==='draw'?'crosshair':ST.tool==='calibrate'?'crosshair':'grab'}
function clearContext(){ $('segmentContextMenu').hidden=true;ST.contextPoint=null }
const selected=()=>getSegments().find(s=>s.id===ST.selected);
function select(id,vertex=-1){ST.selected=id;ST.vertex=vertex;clearContext();updateSidebar();paint();window.geoDataChanged?.()}
function viewport(){const r=$('canvasHost').getBoundingClientRect();return {w:r.width,h:r.height}}
function fit(){if(!ST.image)return;const {w,h}=viewport();ST.fitScale=Math.min((w-36)/ST.image.width,(h-36)/ST.image.height);ST.scale=ST.fitScale;ST.panX=(w-ST.image.width*ST.scale)/2;ST.panY=(h-ST.image.height*ST.scale)/2;paint()}
function pos(e){const r=canvas.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}}
function normalize(p){return{x:(p.x-ST.panX)/ST.scale/ST.image.width,y:(p.y-ST.panY)/ST.scale/ST.image.height}}
function locate(p){return{x:ST.panX+p.x*ST.image.width*ST.scale,y:ST.panY+p.y*ST.image.height*ST.scale}}
function constrain(p){return{x:Math.max(0,Math.min(1,p.x)),y:Math.max(0,Math.min(1,p.y))}}
function nearSegment(p){
 // Always prioritize every vertex over ANY line; interior points are not obstructed by line hit tests.
 const segs=getSegments();let point=null,line=null;
 const preferred=segs.filter(s=>s.id===ST.selected).concat(segs.filter(s=>s.id!==ST.selected));
 for(const seg of preferred){const ps=seg.points.map(locate);
  for(let i=0;i<ps.length;i++){const d=Math.hypot(p.x-ps[i].x,p.y-ps[i].y);
   if(d<=18&&(!point||d<point.d-0.01||(Math.abs(d-point.d)<0.01&&seg.id===ST.selected)))point={d,id:seg.id,index:i,kind:'point'};
  }
  for(let i=1;i<ps.length;i++){const x=ps[i-1],y=ps[i],dx=y.x-x.x,dy=y.y-x.y,den=dx*dx+dy*dy;if(den<1)continue;
   const t=Math.max(0,Math.min(1,((p.x-x.x)*dx+(p.y-x.y)*dy)/den));const d=Math.hypot(p.x-x.x-t*dx,p.y-x.y-t*dy);
   if(d<12&&(!line||d<line.d))line={d,id:seg.id,index:i,kind:'line'};
  }
 }
 return point||line;
}
function resize(){const {w,h}=viewport(),dpr=window.devicePixelRatio||1;canvas.width=Math.max(1,Math.round(w*dpr));canvas.height=Math.max(1,Math.round(h*dpr));canvas.style.width=w+'px';canvas.style.height=h+'px';paint()}
function paint(){const {w,h}=viewport(),dpr=window.devicePixelRatio||1;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);if(ST.image){ctx.save();ctx.translate(ST.panX,ST.panY);ctx.scale(ST.scale,ST.scale);if(VECTOR_PAGE.hidden)ctx.drawImage(ST.image,0,0);ctx.restore();syncVectorPage();}
 for(const seg of getSegments())drawSegment(seg);if(ST.draft&&ST.draft.length)drawDraft(ST.draft);if(ST.tool==='calibrate'&&ST.calPoints.length){const c=locate(ST.calPoints[0]);ctx.fillStyle='#0b9eac';ctx.beginPath();ctx.arc(c.x,c.y,7,0,Math.PI*2);ctx.fill();} }
function drawSegment(seg){const points=seg.points.map(locate);if(!points.length)return;const active=ST.selected===seg.id;const color=colors[seg.type]||colors.uncertain;ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.strokeStyle='#fff';ctx.lineWidth=active?8:7;ctx.stroke();ctx.strokeStyle=active?SELECT_BLUE:color;ctx.lineWidth=active?5.5:3.5;ctx.stroke();if(active&&$('showVertices').checked){for(let i=0;i<points.length;i++){let p=points[i];ctx.beginPath();ctx.arc(p.x,p.y,i===ST.vertex?10:8,0,Math.PI*2);ctx.fillStyle=i===ST.vertex?'#fff8ad':'#fff';ctx.fill();ctx.strokeStyle=SELECT_BLUE;ctx.lineWidth=2.5;ctx.stroke()}}
 if(seg.label!==false&&$('showLabels').checked&&points.length>1){let total=0,parts=[];for(let i=1;i<points.length;i++){const d=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);parts.push(d);total+=d}let halfway=total/2,k=1;while(k<parts.length&&halfway>parts[k-1]){halfway-=parts[k-1];k++}const a=points[k-1],b=points[k],t=parts[k-1]>0?halfway/parts[k-1]:0.5;const x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t-20;const txt=`${distance(seg.points).toFixed(1)} ft`;ctx.font='bold 13px system-ui';let tw=ctx.measureText(txt).width;ctx.fillStyle='#fff';ctx.strokeStyle=active?SELECT_BLUE:'#b2c1c7';ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(x-tw/2-7,y-13,tw+14,22,5);ctx.fill();ctx.stroke();ctx.textAlign='center';ctx.fillStyle='#163140';ctx.fillText(txt,x,y+2)}ctx.restore()}
function drawDraft(ps){
 const points=ps.map(locate);ctx.save();ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
 ctx.strokeStyle='#087b98';ctx.lineWidth=3;ctx.setLineDash([9,4]);ctx.stroke();ctx.setLineDash([]);
 // A live rubber-band runs from the last committed vertex to the pointer.
 if(ST.tool==='draw'&&ST.drawCursor&&ST.drawPointerInside){
  const last=points[points.length-1],end=ST.drawCursor;
  ctx.beginPath();ctx.moveTo(last.x,last.y);ctx.lineTo(end.x,end.y);
  ctx.strokeStyle='rgba(255,255,255,.9)';ctx.lineWidth=5;ctx.stroke();
  ctx.strokeStyle='#087b98';ctx.lineWidth=2.5;ctx.setLineDash([7,4]);ctx.stroke();ctx.setLineDash([]);
  ctx.beginPath();ctx.arc(end.x,end.y,4,0,Math.PI*2);ctx.fillStyle='#087b98';ctx.fill();
 }
 for(const p of points){ctx.fillStyle='white';ctx.strokeStyle='#087b98';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.fill();ctx.stroke()}ctx.restore()}
// Smooth edge autoscroll during tracing. Runs only while the pointer is in the plan viewport.
function edgePanTick(now){
 ST.edgePanFrame=0;
 if(!ST.image||ST.tool!=='draw'||!ST.drawPointerInside||!ST.draft?.length||ST.drag?.kind==='pan')return;
 const p=ST.drawCursor;if(!p)return;
 const {w,h}=viewport(),margin=65;
 const edgeSpeed=(v,length)=>v<margin?-(margin-v)/margin:v>length-margin?(v-(length-margin))/margin:0;
 const vx=edgeSpeed(p.x,w),vy=edgeSpeed(p.y,h);
 const dt=Math.min(40,Math.max(8,now-(ST.edgePanPrevious||now-16)))/16.667;ST.edgePanPrevious=now;
 if(vx||vy){const speed=12*dt;ST.panX-=vx*speed;ST.panY-=vy*speed;paint();ST.edgePanFrame=requestAnimationFrame(edgePanTick)}
}
function updateDrawingCursor(p){ST.drawCursor=p;ST.drawPointerInside=true;
 if(ST.tool==='draw'&&ST.draft?.length){paint();if(!ST.edgePanFrame){ST.edgePanPrevious=0;ST.edgePanFrame=requestAnimationFrame(edgePanTick)}}
}
function stopDrawingEdgePan(){ST.drawPointerInside=false;ST.drawCursor=null;if(ST.edgePanFrame)cancelAnimationFrame(ST.edgePanFrame);ST.edgePanFrame=0;ST.edgePanPrevious=0}

function setTool(tool){if(ST.tool==='draw'&&tool!=='draw')commitDraft();ST.tool=tool;if(tool!=='draw')stopDrawingEdgePan();ST.calPoints=[];document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===tool));canvas.style.cursor=cursorDefault();$('hint').textContent=tool==='draw'?'Click points · Live line follows cursor · Auto-pan near edges · Enter to finish':tool==='calibrate'?'Click two known-distance points on the drawing':tool==='camera'?'Click the georeferenced drawing to place Street View camera':'Select a segment · Drag blue vertex handles · Middle mouse pans · Wheel zooms';paint()}
function commitDraft(){if(!ST.draft||ST.draft.length<2){ST.draft=null;stopDrawingEdgePan();paint();return}pushHistory();const seg={id:'s'+Date.now()+Math.random().toString(36).slice(2,6),name:`Sidewalk S-${String(getSegments().length+1).padStart(3,'0')}`,type:'uncertain',material:'unknown',status:'draft',points:deep(ST.draft),notes:'',label:true};getSegments().push(seg);ST.draft=null;stopDrawingEdgePan();ST.selected=seg.id;ST.vertex=-1;modified();msg('Measurement created in Ungrouped — assign it to a group from the sidebar')}
function handleClick(e){if(!ST.image)return;const p=pos(e),np=constrain(normalize(p));if(window.geoPlanClick&&window.geoPlanClick(np))return;if(ST.tool==='draw'){ST.draft??=[];ST.draft.push(np);updateDrawingCursor(p);paint();return}if(ST.tool==='calibrate'){ST.calPoints.push(np);if(ST.calPoints.length===2){$('knownDistance').value=100;$('calibrationModal').hidden=false}paint();return}}
// Pan using the middle mouse button in EVERY mode, including while tracing.
// Use pointer capture, but do not add a drawing vertex on pointerup after panning.
canvas.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault()});
canvas.addEventListener('contextmenu',e=>{
 e.preventDefault();if(!ST.image)return;
 const hit=nearSegment(pos(e));if(hit){select(hit.id,hit.kind==='point'?hit.index:-1);ST.contextPoint=pos(e);const menu=$('segmentContextMenu');menu.style.left=Math.min(e.clientX,innerWidth-225)+'px';menu.style.top=Math.min(e.clientY,innerHeight-150)+'px';menu.hidden=false;}else clearContext();
});
canvas.addEventListener('pointerdown',e=>{
 if(!ST.image)return;
 if(e.button===2)return;
 const p=pos(e);
 if(e.button===1||ST.spaceHeld){e.preventDefault();if(ST.edgePanFrame){cancelAnimationFrame(ST.edgePanFrame);ST.edgePanFrame=0}canvas.setPointerCapture(e.pointerId);ST.drag={kind:'pan',p0:p,x0:ST.panX,y0:ST.panY};ST.suppressClick=true;canvas.style.cursor='grabbing';return}
 if(e.button!==0)return;
 ST.suppressClick=false;ST.moved=false;
 if(ST.tool==='camera'){if(window.geoDropOnPlan){window.geoDropOnPlan(normalize(p));}return;}
 if(ST.tool==='draw'||ST.tool==='calibrate')return;
 canvas.setPointerCapture(e.pointerId);ST.moved=false;
 const hit=nearSegment(p);
 if(hit&&hit.kind==='point'){
  select(hit.id,hit.index);
  ST.drag={kind:'vertex',p0:p,recorded:false};canvas.style.cursor='grabbing';
 }else if(hit){select(hit.id);ST.drag={kind:'maybe',p0:p};canvas.style.cursor='pointer'}
 else{select(null);ST.drag={kind:'pan',p0:p,x0:ST.panX,y0:ST.panY};canvas.style.cursor='grabbing'}
});
canvas.addEventListener('pointermove',e=>{
 const p=pos(e),d=ST.drag;
 if(ST.tool==='draw'&&!d&&e.buttons===0)updateDrawingCursor(p);
 if(!d){if(ST.tool==='select'){const h=nearSegment(p);canvas.style.cursor=h?(h.kind==='point'?'move':'pointer'):'grab'}return}
 if(Math.hypot(p.x-d.p0.x,p.y-d.p0.y)>2)ST.moved=true;
 if(d.kind==='pan'){ST.panX=d.x0+(p.x-d.p0.x);ST.panY=d.y0+(p.y-d.p0.y);paint()}
 if(d.kind==='vertex'&&ST.moved){if(!d.recorded){pushHistory();d.recorded=true}const seg=selected();if(seg&&ST.vertex>=0){seg.points[ST.vertex]=constrain(normalize(p));paint();updateSidebar(false);window.geoDataChanged?.()}}
});
canvas.addEventListener('pointerup',e=>{
 if(ST.drag?.kind==='vertex'&&ST.drag.recorded)modified();
 if(ST.drag?.kind==='pan'&&ST.moved)ST.suppressClick=true;
 ST.drag=null;canvas.style.cursor=cursorDefault();if(ST.tool==='draw'&&ST.drawPointerInside&&ST.draft?.length)updateDrawingCursor(pos(e));
});
canvas.addEventListener('pointercancel',()=>{ST.drag=null;stopDrawingEdgePan();canvas.style.cursor=cursorDefault()});
canvas.addEventListener('pointerleave',()=>{if(!ST.drag)stopDrawingEdgePan()});
window.addEventListener('blur',stopDrawingEdgePan);
canvas.addEventListener('click',e=>{if(ST.suppressClick){ST.suppressClick=false;return}if(ST.moved)return;handleClick(e)});
canvas.addEventListener('dblclick',e=>{e.preventDefault();if(ST.tool==='draw'){
 if(ST.draft?.length>2){const a=ST.draft.at(-1),b=ST.draft.at(-2);if(Math.hypot(a.x-b.x,a.y-b.y)<.004)ST.draft.pop()}commitDraft();return}
 if(ST.tool==='select'){const hit=nearSegment(pos(e));if(hit&&hit.kind==='line'){pushHistory();const seg=getSegments().find(x=>x.id===hit.id);seg.points.splice(hit.index,0,constrain(normalize(pos(e))));select(hit.id,hit.index);modified()}}});
// Browser context menu is replaced by segment-specific actions.
$('contextDelete').onclick=()=>{clearContext();deleteSelected()};
$('contextAddPoint').onclick=()=>{const p=ST.contextPoint;const h=p&&nearSegment(p);if(!h||h.kind!=='line')return;pushHistory();const seg=getSegments().find(x=>x.id===h.id);seg.points.splice(h.index,0,constrain(normalize(p)));select(seg.id,h.index);modified()};
$('contextUngroup').onclick=()=>{clearContext();const seg=selected();if(seg){pushHistory();seg.type='uncertain';modified()}};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#segmentContextMenu')&&!e.target.closest('#canvas'))clearContext()});
canvas.addEventListener('wheel',e=>{e.preventDefault();if(!ST.image)return;const p=pos(e),old=ST.scale;ST.scale=Math.max(ST.fitScale*.5,Math.min(ST.fitScale*15,ST.scale*Math.exp(-e.deltaY*.0015)));ST.panX=p.x-(p.x-ST.panX)*ST.scale/old;ST.panY=p.y-(p.y-ST.panY)*ST.scale/old;paint();$('zoomLabel').textContent=Math.round(ST.scale/ST.fitScale*100)+'%'},{passive:false});
function changeZoom(z){const {w,h}=viewport(),p={x:w/2,y:h/2};const old=ST.scale;ST.scale=Math.max(ST.fitScale*.5,Math.min(ST.fitScale*15,ST.scale*z));ST.panX=p.x-(p.x-ST.panX)*ST.scale/old;ST.panY=p.y-(p.y-ST.panY)*ST.scale/old;paint();$('zoomLabel').textContent=Math.round(ST.scale/ST.fitScale*100)+'%'}
function updateSidebar(includeList=true){
 const seg=selected(),ls=getSegments();$('segmentCount').textContent=ls.length;
 $('editor').hidden=!seg;$('editorEmpty').hidden=!!seg;
 if(seg){
  $('segmentName').value=seg.name;$('segmentType').value=['new','resurfaced'].includes(seg.type)?seg.type:'uncertain';$('segmentMaterial').value=seg.material||'unknown';
  $('segmentStatus').value=seg.status||'draft';$('segmentNotes').value=seg.notes||'';
  $('labelToggle').checked=seg.label!==false;$('measuredLength').textContent=distance(seg.points).toFixed(1)+' ft';
  $('deleteVertex').disabled=ST.vertex<0||seg.points.length<=2;
  $('splitSegment').disabled=ST.vertex<=0||ST.vertex>=seg.points.length-1;
 }
 if(!includeList)return;
 const root=$('segmentList');root.innerHTML='';
 for(const group of ['ungrouped','new','reconstructed']){
  const members=ls.filter(s=>segmentGroup(s)===group);
  const header=document.createElement('div');header.className='group-header';header.innerHTML=`<span>${groupName(group)}</span><span>${members.length}</span>`;
  root.append(header);
  const list=document.createElement('div');list.className='segment-group';list.dataset.group=group;
  list.ondragover=e=>{e.preventDefault();list.classList.add('dropping')};
  list.ondragleave=()=>list.classList.remove('dropping');
  list.ondrop=e=>{e.preventDefault();list.classList.remove('dropping');const id=e.dataTransfer.getData('text/plain');const found=ls.find(s=>s.id===id);if(found){pushHistory();found.type=group==='new'?'new':group==='reconstructed'?'resurfaced':'uncertain';modified();msg(`Moved to ${groupName(group)}`)}};
  if(!members.length){const empty=document.createElement('p');empty.className='group-empty';empty.textContent=group==='ungrouped'?'Drawn segments appear here first':'Drag a segment here, or change its group on the right';list.append(empty)}
  for(const s of members){
   const item=document.createElement('div');item.className='segment-card'+(s.id===ST.selected?' active':'');item.draggable=true;
   item.ondragstart=e=>{e.dataTransfer.setData('text/plain',s.id);e.dataTransfer.effectAllowed='move'};
   const col=document.createElement('span');col.className='line';col.style.background=colors[s.type]||colors.uncertain;
   const body=document.createElement('div');const n=document.createElement('div');n.className='name';n.textContent=s.name;
   const meta=document.createElement('div');meta.className='meta';meta.textContent=`${labels[s.type]||'Not classified'} · ${s.status||'draft'}`;
   body.append(n,meta);const ft=document.createElement('span');ft.className='ft';ft.textContent=distance(s.points).toFixed(1)+' ft';
   item.append(col,body,ft);item.onclick=()=>select(s.id);list.append(item);
  }
  root.append(list);
 }
 const sums={new:0,resurfaced:0,uncertain:0};
 for(const s of ls){const kind=s.type==='reconstructed'?'resurfaced':s.type;if(kind in sums)sums[kind]+=distance(s.points);else sums.uncertain+=distance(s.points)}
 $('totals').innerHTML=`<div class="totalrow"><span>New</span><strong>${sums.new.toFixed(1)} ft</strong></div><div class="totalrow"><span>Reconstructed / resurfaced</span><strong>${sums.resurfaced.toFixed(1)} ft</strong></div><div class="totalrow"><span>Ungrouped</span><strong>${sums.uncertain.toFixed(1)} ft</strong></div><div class="totalrow"><span>Current sheet total</span><strong>${(sums.new+sums.resurfaced+sums.uncertain).toFixed(1)} ft</strong></div>`;
 $('scaleFeet').value=sheet().feetPerInch;$('calibrationState').textContent=sheet().calibration?`Two-point calibration · ${factor().toFixed(6)} ft per PDF point`:`1″ = ${sheet().feetPerInch}′ · Confirm printed scale on this sheet`;
}
function updateSegment(prop,value){const s=selected();if(!s)return;pushHistory();s[prop]=value;modified()}
for(const [id,prop] of [['segmentName','name'],['segmentType','type'],['segmentMaterial','material'],['segmentStatus','status'],['segmentNotes','notes']])$(id).addEventListener('change',e=>updateSegment(prop,e.target.value));$('labelToggle').addEventListener('change',e=>updateSegment('label',e.target.checked));
function deleteSelected(){if(!selected())return;if(!confirm('Delete selected sidewalk measurement?'))return;pushHistory();sheet().segments=sheet().segments.filter(s=>s.id!==ST.selected);select(null);modified();msg('Segment deleted')}
$('deleteSegment').onclick=deleteSelected;
function removeVertex(){const s=selected();if(!s||ST.vertex<0)return;if(s.points.length<=2)return msg('A centerline needs at least two points');pushHistory();s.points.splice(ST.vertex,1);ST.vertex=-1;modified()};$('deleteVertex').onclick=removeVertex;
$('splitSegment').onclick=()=>{const s=selected(),i=ST.vertex;if(!s||i<=0||i>=s.points.length-1)return msg('Select an interior point to split');pushHistory();const newSeg=deep(s);newSeg.id='s'+Date.now()+'b';newSeg.name=s.name+' (part 2)';newSeg.points=s.points.slice(i);s.points=s.points.slice(0,i+1);sheet().segments.push(newSeg);select(newSeg.id);modified()};
function undo(){if(!ST.history.length)return;ST.future.push(deep(ST.data));ST.data=ST.history.pop();select(null);modified()}
function redo(){if(!ST.future.length)return;ST.history.push(deep(ST.data));ST.data=ST.future.pop();select(null);modified()}
$('undo').onclick=undo;$('redo').onclick=redo;
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!e.target.matches('input,textarea,select,button')){e.preventDefault();ST.spaceHeld=true;canvas.style.cursor='grab';return}if(e.target.matches('input,textarea,select'))return;if(e.ctrlKey||e.metaKey){if(e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo()}if(e.key.toLowerCase()==='y'){e.preventDefault();redo()}return}if(e.key==='Escape'){stopDrawingEdgePan();ST.draft=null;ST.calPoints=[];$('calibrationModal').hidden=true;setTool('select')}if(e.key==='Enter'&&ST.tool==='draw'){commitDraft();setTool('select')}if(e.key==='Delete'||e.key==='Backspace'){if(selected()){e.preventDefault();if(ST.vertex>=0)removeVertex();else deleteSelected()}}if(e.key.toLowerCase()==='d')setTool('draw');if(e.key.toLowerCase()==='v')setTool('select');if(e.key.toLowerCase()==='c')setTool('calibrate')});
document.addEventListener('keyup',e=>{if(e.code==='Space'){ST.spaceHeld=false;canvas.style.cursor=cursorDefault()}});
for(const b of document.querySelectorAll('[data-tool]'))b.onclick=()=>setTool(b.dataset.tool);
$('calibrateButton').onclick=()=>setTool('calibrate');
$('confirmCalibration').onclick=()=>{const d=Number($('knownDistance').value);if(!(d>0)||ST.calPoints.length!==2)return msg('Enter a positive known distance');const [w,h]=ST.meta.sizes[ST.page],a=ST.calPoints[0],b=ST.calPoints[1];const pdfDist=Math.hypot((b.x-a.x)*w,(b.y-a.y)*h);if(pdfDist<.01)return msg('Choose two separate points');pushHistory();sheet().calibration={feetPerPdfPoint:d/pdfDist,referenceFeet:d,points:deep(ST.calPoints)};$('calibrationModal').hidden=true;setTool('select');modified();msg('Sheet calibrated using two known points')};
$('cancelCalibration').onclick=()=>{$('calibrationModal').hidden=true;setTool('select')};
$('applyScale').onclick=()=>{const feet=Number($('scaleFeet').value);if(!(feet>0))return msg('Invalid scale');pushHistory();sheet().feetPerInch=feet;sheet().calibration=null;modified();msg(`Sheet scale: 1″ = ${feet}′`)};
$('showLabels').onchange=paint;$('showVertices').onchange=paint;
$('zoomIn').onclick=()=>changeZoom(1.3);$('zoomOut').onclick=()=>changeZoom(1/1.3);$('fit').onclick=()=>{fit();$('zoomLabel').textContent='Fit'};
$('firstPage').onclick=()=>loadPage(0);$('lastPage').onclick=()=>{if(ST.meta)loadPage(ST.meta.pages-1)};$('prevPage').onclick=()=>loadPage(ST.page-1);$('nextPage').onclick=()=>loadPage(ST.page+1);$('pageInput').onchange=e=>loadPage(Number(e.target.value)-1);for(const b of document.querySelectorAll('[data-page]'))b.onclick=()=>loadPage(Number(b.dataset.page)-1);
$('vectorFidelity').onchange=()=>{if($('vectorFidelity').checked)loadVectorPage();else{vectorLoadToken++;VECTOR_PAGE.hidden=true;paint()}};$('resolution').value=String(ST.highResolution);$('resolution').onchange=e=>{ST.highResolution=Number(e.target.value);loadPage(ST.page,true)};
async function loadPage(n,force=false){
 if(!ST.meta||n<0||n>=ST.meta.pages)return;
 if(ST.draft)commitDraft();
 const token=++ST.loadToken;
 ST.page=n;ST.selected=null;ST.vertex=-1;ST.draft=null;ST.calPoints=[];
 // Keep the previous sheet on screen while loading the replacement instead of blanking the canvas.
 $('loading').hidden=false;$('loading').textContent='Loading sheet '+(n+1)+'…';
 $('pageInput').value=n+1;$('pageCount').textContent=ST.meta.pages+' sheets';$('ofPages').textContent='/ '+ST.meta.pages;
 updateSidebar();
 const target=`/api/render?id=${encodeURIComponent(ST.project)}&page=${n}&resolution=${ST.highResolution}&v=2`;
 try{
  const response=await fetch(target,{cache:'no-store'});
  if(!response.ok){let detail='';try{detail=(await response.json()).error||''}catch{}throw new Error('PDF render HTTP '+response.status+' '+detail)}
  const blob=await response.blob();const url=URL.createObjectURL(blob);
  const img=new Image();
  try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('Invalid rendered image'));img.src=url});}
  finally{URL.revokeObjectURL(url)}
  if(token!==ST.loadToken)return;
  ST.image=img;VECTOR_PAGE.hidden=true;fit();loadVectorPage();window.geoSheetChanged?.();window.geoLoadOverlay?.();$('zoomLabel').textContent='Fit';
 }catch(error){if(token===ST.loadToken){console.error('Plan render error',error);msg('Sheet could not load: '+error.message);$('loading').textContent='Unable to load sheet — check Python server terminal';return}}
 finally{if(token===ST.loadToken)$('loading').hidden=true}
}
async function setProject(id){
 ST.project=id;$('welcome').hidden=true;
 window.geoProjectChanged?.();
 const response=await fetch(`/api/project?id=${encodeURIComponent(id)}`,{cache:'no-store'});
 if(!response.ok)throw new Error(`Project metadata request failed (${response.status})`);
 ST.meta=await response.json();
 if(!Array.isArray(ST.meta.sizes)||!ST.meta.pages)throw new Error('Invalid plan metadata');
 loadLocal();resize();await loadPage(0);
}

async function refreshProjects(){
 const response=await fetch('/api/projects',{cache:'no-store'});if(!response.ok)throw new Error('Could not list plan sets');
 const projects=await response.json();$('projectSelect').innerHTML='';
 if(!projects.length){$('projectSelect').add(new Option('Upload a PDF plan set to begin',''));$('projectSelect').disabled=true}
 else{$('projectSelect').add(new Option('Select a saved plan set',''));for(const p of projects){const o=new Option(`${p.name} · ${p.pages} sheets`,p.id);$('projectSelect').add(o)}$('projectSelect').disabled=false;}
 $('projectSelect').value=ST.project||'';return projects;
}
function showWelcome(){ST.project=null;ST.meta=null;ST.image=null;ST.data={sheets:{}};ST.selected=null;ST.draft=null;
 $('welcome').hidden=false;$('loading').hidden=true;$('pageInput').value='';$('pageCount').textContent='0 sheets';$('ofPages').textContent='/ —';
 $('projectSelect').value='';$('saveStatus').textContent='Upload a PDF to start';updateSidebar();paint();
}

$('projectSelect').onchange=e=>{if(e.target.value)setProject(e.target.value).catch(err=>msg(err.message))};
$('upload').onchange=async e=>{const file=e.target.files[0];if(!file)return;$('saveStatus').textContent='Uploading…';try{const res=await fetch('/api/upload',{method:'POST',headers:{'Content-Type':'application/pdf','X-File-Name':file.name},body:file});const out=await res.json();if(!res.ok)throw new Error(out.error);ST.project=out.id;await refreshProjects();await setProject(out.id);$('welcome').hidden=true;msg('Plan set uploaded — blank measurements are ready')}catch(error){msg('Upload failed: '+error.message)}finally{e.target.value='';$('saveStatus').textContent='Ready'}};
function downloadFile(content,name,type){const blob=content instanceof Blob?content:new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500)}
function csvCell(v){const s=String(v??'');return '"'+s.replaceAll('"','""')+'"'}
$('exportCsv').onclick=()=>{if(!ST.meta)return msg('Upload a PDF before exporting');const rows=[['project','sheet','segment_id','segment_name','classification','material','status','sidebar_group','length_ft','vertices','notes','scale_feet_per_inch','calibrated']];for(const [pg,sh] of Object.entries(ST.data.sheets)){for(const s of sh.segments){const [w,h]=ST.meta.sizes[Number(pg)];const fact=sh.calibration?.feetPerPdfPoint??sh.feetPerInch/72;let len=0;for(let i=1;i<s.points.length;i++)len+=Math.hypot((s.points[i].x-s.points[i-1].x)*w,(s.points[i].y-s.points[i-1].y)*h)*fact;rows.push([ST.project,Number(pg)+1,s.id,s.name,s.type,s.material,s.status,segmentGroup(s),len.toFixed(2),s.points.length,s.notes,sh.feetPerInch,!!sh.calibration])}}downloadFile(rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),`${ST.project}_measurements.csv`,'text/csv');msg('CSV exported across all sheets')};
$('exportJson').onclick=()=>{if(!ST.meta)return msg('Upload a PDF before exporting');downloadFile(JSON.stringify({schema_version:3,project:ST.project,exported_at:new Date().toISOString(),source:ST.meta,data:ST.data},null,2),`${ST.project}_audit_project.json`,'application/json');msg('Project JSON exported')};
$('importJson').onchange=async e=>{if(!ST.meta)return msg('Upload the matching PDF first');const f=e.target.files[0];if(!f)return;try{const src=JSON.parse(await f.text());if(![1,2,3].includes(src.schema_version)||src.project!==ST.project||!src.data?.sheets)throw new Error('Project ID or file format does not match the open PDF');if(!confirm('Replace saved measurements for this project with the imported JSON?'))return;pushHistory();ST.data=src.data;if(src.schema_version<=2)migrate();ST.selected=null;ST.vertex=-1;modified();msg('Project measurements restored from JSON')}catch(err){msg('Import failed: '+err.message)}finally{e.target.value=''}};
$('savePng').onclick=()=>{if(!ST.image)return;const out=document.createElement('canvas');out.width=ST.image.width;out.height=ST.image.height;const c=out.getContext('2d');c.drawImage(ST.image,0,0);const old={ctx:window.ctx};const r=canvas.getBoundingClientRect(); // Render annotations at image resolution with visible length tags
 const sc=1,pts=s=>s.points.map(p=>({x:p.x*out.width,y:p.y*out.height}));for(const s of getSegments()){const p=pts(s);if(p.length<2)continue;c.lineWidth=7;c.strokeStyle='white';c.lineCap='round';c.lineJoin='round';c.beginPath();p.forEach((v,i)=>i?c.lineTo(v.x,v.y):c.moveTo(v.x,v.y));c.stroke();c.strokeStyle=colors[s.type]||colors.uncertain;c.lineWidth=4;c.stroke();if(s.label!==false){const mid=p[Math.floor((p.length-1)/2)];c.font='bold 22px Arial';const t=distance(s.points).toFixed(1)+' ft';const wd=c.measureText(t).width;c.fillStyle='white';c.fillRect(mid.x-wd/2-8,mid.y-45,wd+16,28);c.fillStyle='#153748';c.fillText(t,mid.x-wd/2,mid.y-23)}}out.toBlob(blob=>{if(blob)downloadFile(blob,`${ST.project}_sheet_${ST.page+1}_annotated.png`,'image/png')});msg('Annotated drawing image exported')};
window.addEventListener('resize',()=>{resize();if(ST.image)fit()});
(async()=>{try{const projects=await refreshProjects();
 // A new launch starts on the upload screen; existing locally uploaded plans remain selectable.
 showWelcome();if(projects.length)$('projectSelect').value='';
 }catch(e){console.error(e);showWelcome();msg('Unable to list saved plans: '+e.message)}})();
$('welcomeUpload').onclick=()=>$('upload').click();

