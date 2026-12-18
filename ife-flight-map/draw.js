function fitRoute(c,ends){
 if(!ends&&firstRecorded&&gpsVisible(null)&&trail.length>1)ends=[firstRecorded,c]
 if(!ends)return camera(basis(c),2.35,0)
 const base=basis(along(ends[0],ends[1],.5))
 const ax=Math.max(60,Math.min(ox,w-ox)-(idle?52:w<=600?62:116)),ay=Math.max(52,Math.min(oy-(h<540?68:96),h-oy-(w<=600?224:h<540?115:176)))
 let dist=.022
 for(const dest of ends)for(let i=0;i<=24;i++){
  const q=along(c,dest,i/24),z=dot(q,base.c)
  const fit=Math.max(abs(dot(q,base.x))*f/ax,abs(dot(q,base.y))*f/ay)
  dist=Math.max(dist,fit+z-1,1/Math.max(.145,z)-1)
 }
 if(gpsVisible(current?.plan))for(let i=0;i<trail.length;i+=Math.max(1,Math.floor(trail.length/160))){
  const q=trail[i].v,z=dot(q,base.c)
  dist=Math.max(dist,Math.max(abs(dot(q,base.x))*f/ax,abs(dot(q,base.y))*f/ay)+z-1,1/Math.max(.145,z)-1)
 }
 return camera(base,Math.min(6.8,dist*1.12),0)
}
function lineToAirport(c,dest,done,close){
 const n=136,dist=angle(c,dest)
 if(dist<.000001)return
 const axis=unit(cross(c,dest)),points=[]
 for(let i=0;i<=n;i++){
  const p=project(rotate(c,axis,dist*(i/n)**1.6))
  if(!p&&points.length)break
  if(p)points.push(p)
 }
 if(points.length<2)return
 ctx.save()
 const thickness=mix(4,limit(Math.min(w,h)*.022,7,23),close)
 ctx.beginPath()
 for(const dir of [1,-1]){
  for(let j=0;j<points.length;j++){
   const i=dir===1?j:points.length-j-1
   const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)]
   const [x,y,z]=points[i],dx=b[0]-a[0],dy=b[1]-a[1]
   const k=.5*dir*thickness*limit(cam.D/z,.16,2.8)/(hypot(dx,dy)||1)
   ctx.lineTo(x-dy*k,y+dx*k)
  }
 }
 ctx.closePath()
 ctx.shadowColor='#02204bbb';ctx.shadowBlur=6
 ctx.fillStyle=done?'#24c3ffd9':'#e7f6ffde';ctx.fill()
 ctx.restore()
}
function airport(v,text,dir){
 const pt=project(v)
 if(!pt)return
 const [x,y]=pt
 if(x<0||x>w||y<0||y>h)return
 ctx.save()
 ctx.fillStyle='#043266';ctx.strokeStyle='white';ctx.lineWidth=2.4
 ctx.beginPath();ctx.arc(x,y,5,0,T);ctx.fill();ctx.stroke()
 const a=limit(x,37,w-37),b=y+dir*26
 if(shot.weight>.15&&hypot(a-ox,b-oy)<Math.min(w,h)*shot.size*.46){ctx.restore();return}
 ctx.fillStyle='#031e42eb';ctx.beginPath()
 if(ctx.roundRect)ctx.roundRect(a-31,b-13,62,26,9);else ctx.rect(a-31,b-13,62,26)
 ctx.fill()
 ctx.fillStyle='white';ctx.textAlign='center';ctx.font='bold 13px Segoe UI, sans-serif';ctx.fillText(text,a,b+4.5)
 ctx.restore()
}
function plane(now,d,t,c,hdg,close,azimuth,elev,size){
 const ground=project(c)
 if(!ground)return
 const lifted=mul(c,1+airHeight)
 const p=project(lifted)
 if(!p)return
 const blend=k=>previous?previous[k]+(d[k]-previous[k])*t:d[k]
 const nose=project(mul(unit(sum(c,basis(c,hdg).y,.00001)),1+airHeight))
 const bearing=nose?atan2(nose[0]-p[0],p[1]-nose[1]):0
 ctx.save();ctx.translate(p[0],p[1])
 azimuth=PI+bearing+wrap(azimuth-PI-bearing)*close
 const pixels=canvas.width/w,drop=ground[1]-p[1]
 ctx.shadowColor=close>.1?'rgba(0,13,35,.48)':'rgba(0,13,35,.65)'
 ctx.shadowOffsetX=(ground[0]-p[0])*pixels
 ctx.shadowOffsetY=(drop+size*.013)*pixels
 ctx.shadowBlur=Math.min(65,size*.021+Math.abs(drop)*.17)*pixels
 if(fsl||renderer){
  try{(fsl||renderer)(ctx,now,0,0,size,azimuth,elev,blend(5),blend(6),classify(d[9],current?.plan?.type),animation(d,previous,t))}
  catch(e){console.warn(e);if(fsl){fsl.dispose();fsl=null;write('modelState','Générique · erreur du modèle 3D');write('modelTag','Générique')}else renderer=null;$('renderNote').textContent='Avion simplifié'}
 }
 if(!fsl&&!renderer){
  ctx.rotate(bearing)
  const k=size/32;ctx.scale(k,k);ctx.translate(-12,-12);ctx.fillStyle='white'
  ctx.fill(new Path2D($('jetShape').getAttribute('d')))
 }
 ctx.restore()
}
let lastFrame=-100,lastEarth=''
function draw(now){
 requestAnimationFrame(draw)
 if(document.hidden||now-lastFrame<1000/40)return
 lastFrame=now
 tickIdle(now)
 fadeControls(now)
 w=innerWidth;h=innerHeight
 const narrow=w<=600,short=h<=540,small=Math.min(w,h)
 const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(3300000/(w*h)))
 const W=Math.round(w*ratio),H=Math.round(h*ratio)
 if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
 ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h)
 const d=current?.data,plan=current?.plan
 const ends=plan?[xyz(...plan.from.slice(1)),xyz(...plan.to.slice(1))]:null
 ox=w*(narrow ? .46:.5)
 oy=h*(narrow ? .392:short ? .42:.445)
 f=small*1.18
 const t=limit((now-stamp)/500,0,1)
 let c=d?xyz(d[0],d[1]):xyz(15,-125+now*.001),hdg=(d?.[4]||0)*R
 if(d&&previous){
  c=along(xyz(previous[0],previous[1]),c,t)
  hdg+=wrap(previous[4]*R-hdg)*(1-t)
 }
 const att=d?cockpitAttitude(d,previous,t):null
 updateShot(now,c,hdg,d,ends,small,att)
 const close=shot.weight
 const tileFrame=tiles?.update(now)||0
 const signature=[Math.floor((current?.utc??Date.now())/1000),tileFrame,w,h,ox,oy,ratio,...cam.x,...cam.z,...cam.eye,$('sat').checked].join(',')
 if(signature!==lastEarth){drawEarth();lastEarth=signature}
 if(!d&&view!=='route')return
 const cockpit=d?shot.hud||0:0
 if(cockpit<.72){
 ctx.save()
 ctx.globalAlpha=1-ease(cockpit/.72)
 if($('towns').checked)drawLabels(c,ends)
 if(d&&gpsVisible(plan))drawTrail(c,close,t)
 if(ends){
  const routeCenter=d?c:ends[0]
  if(d&&styleMenu.value==='classic')lineToAirport(routeCenter,ends[0],true,close)
  if(d&&styleMenu.value==='gps'&&firstRecorded&&close<.15)unobserved(ends[0],firstRecorded)
  lineToAirport(routeCenter,ends[1],false,close)
  if(plan.tod&&$('todAlert').checked&&close<.15){
   const mark=project(xyz(...plan.tod)),end=project(ends[1]),jet=d&&project(c)
   if(mark&&(!jet||hypot(mark[0]-jet[0],mark[1]-jet[1])>20)){
    ctx.save();ctx.translate(mark[0],mark[1]);ctx.strokeStyle='#11243d';ctx.lineWidth=2
    ctx.fillStyle='#ffd28b';ctx.beginPath();ctx.moveTo(-6,-4);ctx.lineTo(6,-4);ctx.lineTo(0,6);ctx.closePath();ctx.fill();ctx.stroke()
    if(!end||hypot(mark[0]-end[0],mark[1]-end[1])>65){
     ctx.font='bold 12px Segoe UI, sans-serif';ctx.lineWidth=3;ctx.strokeText('TOD',9,4);ctx.fillText('TOD',9,4)
    }
    ctx.restore()
   }
  }
  const sign=dot(ends[0],cam.y)>dot(ends[1],cam.y)?-1:1
  airport(ends[0],plan.from[0],sign);airport(ends[1],plan.to[0],-sign)
 }
 if(d)plane(now,d,t,c,hdg,close,shot.az,shot.el,small*shot.size)
 ctx.restore()
 }
 if(cockpit>.36)drawCockpit(d,att,hdg,ease((cockpit-.36)/.64))
}
const previewOnly=location.protocol==='file:'
if(previewOnly){
 token='preview'
 api=async path=>{
  if(path!=='state')throw Error('Aperçu')
  const t=performance.now()/1000,u=.31+.3*sin(t/115),n=83+4*sin(t),v=0
  return {hud:{ias:266+sin(t/3)*2,alt:37000,vs:0,mag:19,track:28,windFrom:82,wind:42},demo:true,progress:u,clock:'Démo',utc:Date.UTC(2026,8,22,14)+u*36000000,data:[-17.55+51.49*u,-149.61+31.2*u,37000,482,30,5*sin(t/4),-2,-54,.837,'Boeing 787-9','F-OMUA',[[v,v,v],[v*.35,v*.35],[n,n],[1,1,1,0],[n,n],[0,0,0,0]]],plan:{flight:'TN 008',from:['NTAA',-17.55,-149.61],to:['KLAX',33.94,-118.41],type:'B789'}}
 }
}
if(token)begin();else $('login').hidden=false
requestAnimationFrame(draw)
