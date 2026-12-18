let historyID='',trail=[],flown=0,firstRecorded=null
const styleMenu=$('routeStyle')
const routeChoice=saved('routeStyle','gps')
styleMenu.value=['classic','gps','none'].includes(routeChoice)?routeChoice:'classic'
function gpsVisible(plan){return styleMenu.value==='gps'||(!plan&&styleMenu.value==='classic')}
function describeRoute(){
 write('trackHelp',({classic:'La bande bleue relie le départ à l’avion. Le blanc rejoint la destination. Sans plan, la trace GPS apparaît à la place.',gps:'Le bleu suit les positions du PC. En virage, un relevé supplémentaire est enregistré tous les 10° de cap. Les pointillés gris indiquent la partie estimée avant le premier relevé.',none:'La distance parcourue reste enregistrée sur le PC.'})[styleMenu.value])
}
styleMenu.onchange=()=>{save('routeStyle',styleMenu.value);describeRoute()}
describeRoute()
function historyCursor(){return historyID?historyID+'/'+trail.length:''}
function acceptHistory(s){
 if(!Number.isFinite(s.utc)){s.utc=Date.now();s.clock='PC'}
 if(s.demo){
  const k=s.progress??0
  historyID='demo';trail=[];flown=0
  const count=Math.ceil(k*160)
  for(let i=0;i<=count;i++){
   const t=Math.min(k,i/160),p=xyz(-17.55+51.49*t,-149.61+31.2*t)
   if(i)flown+=6371*angle(p,trail[i-1].v)
   trail.push({v:p,split:!i})
  }
  firstRecorded=trail[0]?.v
 }else if(s.trail){
  const {id,offset,rows,km}=s.trail
  if(offset===0||id!==historyID){historyID=id;trail=[]}
  if(offset!==trail.length){historyID='';trail=[];firstRecorded=null;flown=0;return}
  for(const [lat,lon,newSegment] of rows)trail.push({v:xyz(lat,lon),split:!!newSegment})
  firstRecorded=trail[0]?.v;flown=km
 }else return
 write('trackDistance',fmt(flown)+' km')
 $('newTrack').hidden=!owner||s.demo
 $('newTrack').disabled=!trail.length
}
$('newTrack').onclick=async()=>{
 if(!owner||current?.demo||!confirm('Recommencer le tracé sur tous les écrans ? La trace et les alertes MSFS seront effacées.'))return
 try{await api('trail/reset',{reset:'flight'});historyID='';trail=[];flown=0;firstRecorded=null}
 catch{write('trackDistance','Réinitialisation impossible')}
}
function drawTrail(c,close,t){
 if(!trail.length)return
 const segments=[]
 let seg=[]
 function pushPoint(v,split=false){
  const p=project(v)
  if(!p){if(seg.length>1)segments.push(seg);seg=[];return}
  if(split){if(seg.length>1)segments.push(seg);seg=[p];return}
  const prev=seg.at(-1)
  if(prev&&hypot(p[0]-prev[0],p[1]-prev[1])<.65)return
  seg.push(p)
 }
 const tail=trail.at(-1)
 for(const row of trail){
  if(row===tail&&t<1&&previous&&!row.split&&angle(c,xyz(current.data[0],current.data[1]))>angle(tail.v,xyz(current.data[0],current.data[1]))+1e-8)break
  pushPoint(row.v,row.split)
 }
 pushPoint(c,angle(c,tail.v)>.004)
 if(seg.length>1)segments.push(seg)
 if(!segments.length)return
 ctx.save()
 ctx.beginPath()
 for(const pts of segments){
  ctx.moveTo(pts[0][0],pts[0][1])
  if(pts.length===2){
   ctx.lineTo(pts[1][0],pts[1][1])
  }else{
   for(let i=1;i<pts.length-1;i++){
    const mx=(pts[i][0]+pts[i+1][0])/2,my=(pts[i][1]+pts[i+1][1])/2
    ctx.quadraticCurveTo(pts[i][0],pts[i][1],mx,my)
   }
   const end=pts.at(-1)
   ctx.lineTo(end[0],end[1])
  }
 }
 ctx.lineJoin=ctx.lineCap='round'
 ctx.lineWidth=mix(4,limit(Math.min(w,h)*.022,7,22),close)
 ctx.strokeStyle='#25d5ff';ctx.shadowBlur=5;ctx.shadowColor='#002b56'
 ctx.stroke();ctx.restore()
}
function unobserved(a,b){
 if(angle(a,b)<.006)return
 ctx.save();ctx.beginPath()
 let visible=false
 for(let i=0;i<=96;i++){
  const p=project(along(a,b,i/96))
  if(!p){visible=false;continue}
  if(visible)ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1])
  visible=true
 }
 ctx.setLineDash([5,7]);ctx.lineWidth=2;ctx.strokeStyle='#c1d8eb9e';ctx.stroke();ctx.restore()
}
