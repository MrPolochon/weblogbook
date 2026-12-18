let view='plane',pose='chase',az=PI+.83,el=.68,scale3d=1
let mapBase=basis(xyz(-15,-148)),mapD=2.35,free=false,activity=performance.now(),idle=null,orbitStart=0
const stages=[['hud','HUD cockpit',18000],['plane','Tour à 360°',20000],['top','Vue de dessus',11500],['route','Route complète',15800],['info','Informations du vol',22000],['weather','Météo du trajet',20000]]
const onSheet=()=>view==='info'||view==='weather'
const fingers=new Map()
function paintControls(){
 document.body.dataset.view=view
 document.body.toggleAttribute('data-idle',!!idle)
 $('sheet').hidden=false
 $('sheet').inert=view!=='info'
 $('weatherSheet').hidden=false
 $('weatherSheet').inert=view!=='weather'
 $('automode').hidden=!idle
 $('camera').hidden=view!=='plane'||!current?.data
 $('tools').hidden=view==='hud'||onSheet()||!current?.data
 $('north').hidden=view==='plane'
 for(const [id,k] of [['hudBtn','hud'],['routeBtn','route'],['info','info'],['weatherBtn','weather']])$(id).classList.toggle('active',k===view)
 for(const k of ['chase','orbit','top','side','front','belly'])$(k).classList.toggle('active',k===pose)
 if(idle){
  write('sequence',idle.approaching?(idle.step===0?'Entrée dans le cockpit':'Passage en vue extérieure'):idle.step===3&&!current?.plan?'Vue du globe':stages[idle.step][1])
  $('automode').querySelectorAll('i').forEach((e,i)=>e.classList.toggle('on',i===idle.step))
 }
}
function centerFlight(){
 const d=current?.data
 if(d)mapBase=basis(xyz(d[0],d[1]))
 mapD=.56;free=false
}
function preset(name,ms=1400,now=performance.now(),fly=false){
 depart(ms,now,fly)
 pose=name
 ;[az,el]=({chase:[PI+.83,.68],orbit:[PI+.83,.65],top:[PI,PI/2],side:[-1.57,.14],front:[-.16,.12],belly:[-.8,-.6]})[name]
 orbitStart=now+ms;scale3d=name==='top' ? .62:1;paintControls()
}
function choose(name){
 const ms=focusDuration()
 if(name==='hud'){
  if(!current?.data)return
  depart(ms,performance.now(),ms>2000);view='hud';paintControls();return
 }
 if(name==='plane'){view=name;preset('chase',ms,performance.now(),ms>2000);return}
 depart(name==='route'?3350:['info','weather'].includes(name)?2300:1900)
 view=name
 if(onSheet())prepareWeather(false,true)
 if(view==='map')centerFlight()
 paintControls()
}
function step(i,now){
 const kind=stages[i][0]
 idle={step:i,start:now,approaching:false}
 if(kind==='hud'){
  const ms=view==='hud'?0:focusDuration()
  idle.start+=ms;idle.approaching=ms>0
  depart(ms,now,ms>2000);view='hud'
 }else if(kind==='plane'){
  const ms=2300
  idle.start+=ms;idle.approaching=true
  view='plane';preset('orbit',ms,now)
 }else if(kind==='top'){view='plane';preset('top',3100,now)}
 else if(kind==='route'){view='route';depart(4650,now)}
 else{view=kind;travel=null;prepareWeather(false,true)}
 paintControls()
}
function startIdle(){
 if(!current?.data||idle)return
 panel(false);fingers.clear();step(0,performance.now())
}
function wake(){
 if(!idle&&!travel)return
 idle=null;activity=performance.now()
 if(view==='hud'&&(!travel||shot?.hud>.3)){paintControls();return}
 preserve()
}
function tickIdle(t){
 if(!current?.data||!$('settings').hidden||document.hidden)return
 if(!idle){
  if(delay>0&&t-activity>=delay*1000&&!fingers.size)startIdle()
  return
 }
 if(idle.approaching&&t>=idle.start){idle.approaching=false;paintControls()}
 const span=stages[idle.step][2]
 if(t>=idle.start+span)step((idle.step+1)%stages.length,idle.start+span)
}
function showControls(){
 activity=performance.now()
 document.body.removeAttribute('data-clean')
}
function fadeControls(now){
 const quiet=current?.data&&!idle&&(view==='plane'||view==='map'||view==='hud')&&$('settings').hidden&&
  now-activity>=3500&&!fingers.size&&!document.querySelector('#rail :focus-visible,#tools :focus-visible,#camera :focus-visible')
 document.body.toggleAttribute('data-clean',!!quiet)
}
function touch(e){
 if(e.type==='pointermove'&&e.pointerType!=='mouse'&&!fingers.size)return
 showControls()
 if(idle)wake()
}
for(const event of ['pointerdown','pointermove','wheel','keydown','focusin'])window.addEventListener(event,touch,{capture:true,passive:false})
document.addEventListener('visibilitychange',()=>{if(!document.hidden){activity=performance.now();if(idle)wake()}else fingers.clear()})
$('play').onclick=$('preview').onclick=startIdle
$('hudBtn').onclick=()=>choose(view==='hud'?'plane':'hud')
$('weatherBtn').onclick=()=>choose('weather')
$('info').onclick=()=>choose('info')
$('routeBtn').onclick=()=>choose('route')
for(const key of ['chase','orbit','top','side','front','belly'])$(key).onclick=()=>preset(key)
$('focus').onclick=()=>{if(view==='plane')preset('chase');else choose('plane')}
function freeMap(){
 if(travel)preserve()
 if(view!=='map'){
  if(cam){mapBase=cam.base;mapD=cam.D}
  view='map';paintControls()
 }
 free=true
}
$('north').onclick=()=>{freeMap();depart(1100);mapBase=basis(mapBase.c)}
function turn(a,b){
 const n=cross(a,b)
 if(hypot(...n)<1e-8)return
 const q=unit(n),t=angle(a,b)
 const c=unit(rotate(mapBase.c,q,t)),x=unit(rotate(mapBase.x,q,t))
 mapBase={c,x,y:unit(cross(c,x))}
}
function pan(x,y,dx,dy){
 freeMap()
 const c=mapCamera()
 const from=ray(x,y,c),to=ray(x+dx,y+dy,c)
 if(from&&to)turn(to,from)
 else{
  const r=hypot(dx,dy)
  if(r>.001){
   const dir=unit(sum(mul(mapBase.x,-dx),mapBase.y,dy))
   turn(mapBase.c,rotate(mapBase.c,unit(cross(mapBase.c,dir)),Math.min(1.4,r*mapD/f)))
  }
 }
}
// Keep distinct entry and exit distances so a noisy pinch cannot toggle the view repeatedly.
const planeEntry=.148,planeExit=.14
function transitionZoom(now){
 depart(1150,now)
 if(travel)travel.zoom=true
 paintControls()
}
function zoom(k,x=ox,y=oy){
 if(view==='hud'){if(k<1)choose('plane');return}
 if(onSheet()||!current?.data||!Number.isFinite(k)||k<=0||abs(k-1)<.00001)return
 const now=performance.now(),c=xyz(current.data[0],current.data[1])
 if(!travel?.zoom)manualControl()
 if(view==='plane'){
  const next=scale3d*k
  if(k<1&&.056/next>=planeExit){
   view='map';free=false
   mapBase=basis(c);mapD=limit(.21*(.056/next)/planeExit,.21,6.8)
   transitionZoom(now)
  }else scale3d=limit(next,.056/planeExit,3.8)
  return
 }
 if(!travel?.zoom)freeMap()
 const near=angle(mapBase.c,c)<mapD*.18
 const over=project(c)
 const aimed=over&&hypot(over[0]-x,over[1]-y)<limit(Math.min(w,h)*.16,56,160)
 const centered=hypot(x-ox,y-oy)<Math.min(w,h)*.24
 if(k>1&&mapD/k<=planeEntry&&(aimed||(near&&centered)||(!free&&travel?.zoom))){
  view='plane';free=false
  if(pose==='orbit')pose='manual'
  scale3d=limit(.64*planeEntry/(mapD/k),.64,1.3)
  transitionZoom(now)
  return
 }
 if(travel?.zoom){
  mapD=limit(mapD/k,.00055,6.8)
  return
 }
 const before=ray(x,y,mapCamera())
 mapD=limit(mapD/k,.00055,6.8)
 const after=ray(x,y,mapCamera())
 if(before&&after)turn(after,before)
}
$('in').onclick=()=>zoom(1.38);$('out').onclick=()=>zoom(1/1.38)
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-limit(e.deltaY*(e.deltaMode===1?16:1),-300,300)*.0024),e.clientX,e.clientY)},{passive:false})
canvas.ondblclick=e=>zoom(1.9,e.clientX,e.clientY)
canvas.onpointerdown=e=>{
 if(e.button!==0||!current?.data||view==='hud')return
 manualControl()
 canvas.setPointerCapture(e.pointerId)
 fingers.set(e.pointerId,[e.clientX,e.clientY])
}
canvas.onpointermove=e=>{
 const old=fingers.get(e.pointerId)
 if(!old)return
 const [x,y]=old,dx=e.clientX-x,dy=e.clientY-y
 fingers.set(e.pointerId,[e.clientX,e.clientY])
 if(fingers.size===2){
  const [bx,by]=[...fingers.entries()].find(([k])=>k!==e.pointerId)[1]
  zoom(hypot(e.clientX-bx,e.clientY-by)/Math.max(1,hypot(x-bx,y-by)),(x+bx)/2,(y+by)/2)
  if(view!=='plane'&&!travel?.zoom)pan((x+bx)/2,(y+by)/2,dx/2,dy/2)
 }else if(view==='plane'){
  if(travel?.zoom){az=shot.az;el=shot.el;pose='manual'}
  pose='manual';az-=dx*.008;el=limit(el+dy*.008,-PI/2,PI/2);paintControls()
 }else pan(x,y,dx,dy)
}
canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{fingers.delete(e.pointerId);activity=performance.now()}
window.onblur=()=>fingers.clear()
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  if(!$('settings').hidden)panel(false)
  else if(view==='hud')choose('plane')
  return
 }
 if(!$('settings').hidden||!current?.data||e.altKey||e.metaKey||e.ctrlKey)return
 if(e.key.toLowerCase()==='h'&&!e.repeat){$('hudBtn').click();return}
 if(view==='hud'){if(e.key==='-')choose('plane');return}
 if(e.key==='+'||e.key==='=')zoom(1.35)
 if(e.key==='-')zoom(1/1.35)
 const move={ArrowLeft:[42,0],ArrowRight:[-42,0],ArrowUp:[0,42],ArrowDown:[0,-42]}[e.key]
 if(move&&!onSheet()){
  e.preventDefault();manualControl()
  if(view==='plane'){pose='manual';az-=move[0]*.006;el=limit(el+move[1]*.006,-PI/2,PI/2);paintControls()}
  else pan(ox,oy,...move)
 }
})
