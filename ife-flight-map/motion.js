let shot=null,travel=null,held=null
const mix=(a,b,t)=>a+(b-a)*t
const ease=x=>{x=limit(x,0,1);return x*x*x*(10+x*(6*x-15))}
const logMix=(a,b,t)=>Math.exp(mix(Math.log(a),Math.log(b),t))
function blendBase(a,b,t){
 if(t<=0)return a
 if(t>=1)return b
 const v=cross(a.c,b.c),axis=hypot(...v)>1e-7?unit(v):a.x,arc=angle(a.c,b.c)
 const c=rotate(a.c,axis,arc*t),end=rotate(a.x,axis,arc)
 const twist=atan2(dot(cross(end,b.x),b.c),dot(end,b.x))
 const x=unit(rotate(rotate(a.x,axis,arc*t),c,twist*t))
 return {c,x,y:unit(cross(c,x))}
}
function depart(ms,now=performance.now(),returning=false){
 travel=shot&&ms>0?{from:shot,start:now,ms,returning}:null
 held=null
}
function focusDuration(){
 return shot&&current?.data&&(view==='map'||view==='route'||onSheet())?5700:1850
}
function glide(to,now){
 if(!travel)return to
 const {from:a,start,ms,returning}=travel
 const t=limit((now-start)/ms,0,1)
 if(t===0)return a // exact first frame
 if(t>=1){travel=null;return to}
 const k=ease(t),arc=angle(a.base.c,to.base.c)
 let liftAway=0,orient=k,model=k,z=logMix(a.D,to.D,k),tilt=mix(a.tilt,to.tilt,k)
 if(travel.long===undefined)travel.long=returning&&(arc>.008||a.D>.22)
 if(travel.long){
  // Acquire enough distance to see both targets before travelling over the sphere.
  const high=Math.min(6.8,Math.max(a.D,to.D,arc*1.85,.22))
  const lift=ease(t/.35),approach=ease((t-.54)/.46)
  orient=ease((t-.17)/.56)
  z=logMix(logMix(a.D,high,lift),to.D,approach)
  tilt=a.tilt*(1-lift)+to.tilt*approach
  model=approach
  liftAway=lift*(1-approach)
 }else if(a.weight>to.weight&&arc>.006){
  orient=ease(t*t);model=ease(t/.85)
 }
 return {base:blendBase(a.base,to.base,orient),D:z,tilt,hud:mix(a.hud||0,to.hud||0,model),
  weight:mix(a.weight*(1-liftAway),to.weight,model),size:logMix(logMix(a.size,Math.min(.118,a.size),liftAway),to.size,model),
  el:mix(mix(a.el,PI/2,liftAway),to.el,model),az:a.az+wrap(to.az-a.az)*model}
}
function preserve(){
 if(!shot)return
 if(shot.hud>.5&&current?.data){
  view='hud';depart(650);paintControls();return
 }
 travel=null
 held={...shot,hud:0,initialD:shot.D}
 mapBase=shot.base;mapD=shot.D;free=true;view='map';pose='manual'
 paintControls()
}
function manualControl(){
 if(travel)preserve()
 if(view==='plane'&&pose==='orbit'){pose='manual';paintControls()}
}
// Visual scale follows the aircraft model. The ground path stays on the unit sphere.
let liftFactor=null,lastLiftTime=0,airHeight=0
function flightLift(now,d){
 if(!d){liftFactor=null;return 0}
 const parked=current.motion==='ground'||(current.demo&&d[2]<60)
 const target=parked?0:1
 const dt=limit(now-lastLiftTime,0,200)
 liftFactor=liftFactor===null?target:mix(liftFactor,target,1-Math.exp(-dt/680))
 lastLiftTime=now
 return liftFactor
}
function elevationOffset(frame,factor){
 const gap=limit(frame.size*.41,0,.245)*frame.weight*factor
 return gap*frame.D/1.18
}
function mapCamera(){
 if(!held)return camera(mapBase,mapD,0)
 const k=ease(Math.log(Math.max(1,mapD/held.initialD))/1.65)
 const frame={D:mapD,size:logMix(held.size,limit(Math.min(w,h)*.118,44,118)/Math.min(w,h),k),weight:held.weight*(1-k)}
 return camera(mapBase,mapD,held.tilt*(1-k),elevationOffset(frame,liftFactor??0)*.74)
}
function updateShot(now,c,hdg,d,ends,small,att){
 let target
 const wide={weight:0,el:PI/2,az:PI,size:limit(small*.118,44,118)/small}
 if(view==='hud'&&d){
  // Look along the fuselage, using true heading. Altitude is relative to the spherical globe.
  const height=limit((d[2]+12)*.3048/6371000,.000002,.05)
  target={base:basis(c,hdg),D:height,tilt:PI/2+att.pitch,weight:0,hud:1,az:PI,el:0,size:.045}
 }else if(view==='plane'&&d){
  if(pose==='orbit'){
   const u=Math.max(0,(now-orbitStart)/20000)
   const cycle=idle?u-sin(T*u)*.85/T:u
   az=PI+.83+T*cycle;el=.61+.19*sin(cycle*T)
  }
  const tilt=limit(PI/2-el*(.43+.57*(abs(el)/(PI/2))**1.45),0,1.48)
  target={base:basis(c,hdg+PI-az),D:.056/scale3d,tilt,weight:1,az,el,size:(w<=600 ? .58:.52)*scale3d}
 }else if(view==='map'&&d){
  if(!free)mapBase=basis(c)
  const k=held?ease(Math.log(Math.max(1,mapD/held.initialD))/1.65):1
  target=held?{...held,base:mapBase,D:mapD,tilt:held.tilt*(1-k),el:mix(held.el,PI/2,k),size:logMix(held.size,wide.size,k),weight:held.weight*(1-k)}:{...wide,base:mapBase,D:mapD,tilt:0}
 }else if((view==='route'||onSheet())&&(d||ends)){
  const r=fitRoute(d?c:along(...ends,.5),ends)
  target={...wide,base:r.base,D:r.D,tilt:0}
 }else target={...wide,base:basis(c),D:2.15,tilt:0}
 shot=glide(target,now)
 airHeight=elevationOffset(shot,flightLift(now,d))
 cam=camera(shot.base,shot.D,shot.tilt,airHeight*.74)
 if(shot.hud&&d){
  const k=shot.hud,a=att.bank*k,xx=cam.x,yy=cam.y
  cam.x=sum(mul(xx,cos(a)),yy,sin(a))
  cam.y=sum(mul(yy,cos(a)),xx,-sin(a))
  cam.eye=sum(mul(cam.eye,1-k),shot.base.c,k*(1+shot.D))
  if(hypot(...cam.eye)<1.000002)cam.eye=mul(unit(cam.eye),1.000002)
  ox=mix(ox,w*.5,k);oy=mix(oy,h*.476,k)
  f=mix(f,hudLayout(w,h).focal,k)
 }
}
