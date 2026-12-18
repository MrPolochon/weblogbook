// A collimated, forward-looking display for flight simulation. Angles are in radians.
// SimConnect reports nose-up as negative pitch and left bank as positive.
function cockpitAttitude(d,old,t){
 const angleAt=i=>old?old[i]*R+wrap((d[i]-old[i])*R)*t:d[i]*R
 return {pitch:-angleAt(6),bank:angleAt(5)}
}
function hudLayout(width,height){
 const reserve=width>600?Math.max(76,Math.min(34,width*.023)+64):0
 const scale=Math.min(height/944,(width-2*reserve)/710)
 return {scale,span:Math.min(530,(width/2-reserve)/scale-122),focal:scale*1290}
}
function hudCourse(deg){
 return String((Math.round(deg)%360+360)%360).padStart(3,'0')
}
function hudReadings(d,extra={},states={}){
 const known=Number.isFinite
 const mag=known(extra.mag)
 return {
  speed:known(extra.ias)?extra.ias:d[3],speedType:known(extra.ias)?'IAS':'GS',
  alt:known(extra.alt)?extra.alt:d[2],altType:known(extra.alt)?'ALT':'MSL',
  heading:mag?extra.mag:d[4],north:mag?'MAG':'TRUE',
  vs:known(extra.vs)?extra.vs:null,
  track:known(extra.track)?extra.track:null,
  wind:known(extra.wind)&&known(extra.windFrom)?[extra.windFrom,extra.wind]:null,
  ap:states.ap===true?'A/P':states.ap===false?'A/P OFF':''
 }
}
function hudVelocity(r,d,hdg,att,focal){
 if(r.track===null||r.vs===null||d[3]<12)return null
 const drift=wrap(r.track*R-hdg),slope=atan2(r.vs,d[3]*6076.11549/60)
 const right=sin(drift)*cos(slope),ahead=cos(drift)*cos(slope)
 const vertical=sin(slope)*cos(att.pitch)-ahead*sin(att.pitch)
 const depth=ahead*cos(att.pitch)+sin(slope)*sin(att.pitch)
 if(depth<.1)return null
 return [focal*(right*cos(att.bank)+vertical*sin(att.bank))/depth,
         focal*(right*sin(att.bank)-vertical*cos(att.bank))/depth]
}
function drawCockpit(d,att,hdg,alpha){
 const {scale,span}=hudLayout(w,h),u=f/scale
 const r=hudReadings(d,current.hud||{},current.alerts?.states)
 const g=ctx,green='#67ff80',ink='rgba(0,20,19,.91)'
 g.save()
 g.globalAlpha=alpha
 // Darkened combiner with a soft surround. The terrain stays visible through the glass.
 const veil=g.createRadialGradient(ox,oy,0,ox,oy,hypot(w,h)*.56)
 veil.addColorStop(0,'rgba(0,14,14,.37)');veil.addColorStop(.6,'rgba(0,13,18,.55)');veil.addColorStop(1,'rgba(0,4,9,.92)')
 g.fillStyle=veil;g.fillRect(0,0,w,h)
 g.translate(ox,oy);g.scale(scale,scale)
 const extra=limit((h/scale-980)*.23,0,130)
 const bottom=(h-oy)/scale,side=w/scale/2
 const cover=g.createLinearGradient(0,299+extra,0,bottom)
 cover.addColorStop(0,'rgba(0,4,9,0)');cover.addColorStop(1,'rgba(0,4,9,.98)')
 g.fillStyle=cover;g.fillRect(-side,299+extra,2*side,bottom-299-extra)
 function path(points,fill=false){
  g.beginPath();for(const [x,y] of points)g.lineTo(x,y)
  if(fill){g.closePath();g.fill()}else g.stroke()
 }
 function line(x,y,a,b){path([[x,y],[a,b]])}
 function circle(x,y,rad){g.beginPath();g.arc(x,y,rad,0,T);g.stroke()}
 const half=span+112
 g.lineWidth=1.6
 g.strokeStyle='rgba(162,255,217,.15)'
 path([[-half,301+extra],[-half-8,-248-extra],[-half+76,-404-extra],[half-76,-404-extra],[half+8,-248-extra],[half,301+extra]])
 for(const sign of [-1,1]){
  g.save();g.scale(sign,1)
  g.fillStyle='#020910db'
  const edge=[[side,bottom],[side,224+extra],[half,301+extra],[half-95,347+extra],[185,390+extra],[125,bottom]]
  path(edge,true);g.strokeStyle='#769faf44';g.lineWidth=3;path(edge.slice(1));g.restore()
 }
 g.lineJoin='round';g.lineCap='round'
 g.strokeStyle=g.fillStyle=green;g.lineWidth=Math.max(2,1.25/scale)
 g.shadowColor='rgba(48,255,97,.66)';g.shadowBlur=3*scale
 function label(text,x,y,size=23,align='center'){
  g.font='600 '+size+'px Consolas, monospace'
  g.textAlign=align;g.textBaseline='middle'
  g.fillText(String(text),x,y)
 }
 function blackBox(x,y,width,height){
  g.save();g.shadowBlur=0;g.fillStyle=ink
  g.fillRect(x,y,width,height);g.restore();g.strokeRect(x,y,width,height)
 }
 // Data strip. Do not infer LNAV or VNAV from a loaded flight plan.
 const top=-367-extra
 const gap=Math.min(156,span*.52)
 line(-gap/2,top-16,-gap/2,top+16);line(gap/2,top-16,gap/2,top+16)
 label('GS '+Math.round(d[3]),-gap,top,23)
 label(r.ap||(current.demo?'DEMO':'HUD'),0,top,24)
 label(r.track==null?'TRK —':'TRK '+hudCourse(r.track)+'T',gap,top,22)
 // Fixed bank scale and moving pointer.
 g.save();g.translate(0,-99-extra)
 for(const a of [-60,-45,-30,-20,-10,0,10,20,30,45,60]){
  g.save();g.rotate(a*R)
  if(a===0)path([[-8,-222],[8,-222],[0,-209],[-8,-222]])
  else line(0,-210,0,a%30===0?-229:-221)
  g.restore()
 }
 g.rotate(att.bank);path([[0,-204],[-9,-190],[9,-190],[0,-204]]);g.restore()
 if(r.wind){
  g.save();g.translate(-span+24,-308-extra);g.rotate(wrap(r.wind[0]*R+PI-hdg))
  line(0,20,0,-20);path([[-7,-8],[0,-20],[7,-8]]);g.restore()
  label(Math.round(r.wind[1])+' KT',-span+24,-266-extra,21)
 }
 // Horizon and pitch ladder use the same perspective and rotation as the camera.
 const centerWidth=span-29
 g.save();g.beginPath();g.rect(-centerWidth,-228-extra,2*centerWidth,406+extra*2);g.clip()
 g.rotate(att.bank)
 const pitchStep=Math.min(102,span*.28)
 for(let deg=-90;deg<=90;deg+=5){
  const a=att.pitch-deg*R
  if(abs(a)>.43)continue
  const y=Math.tan(a)*u
  if(deg===0){
   for(const sign of [-1,1])line(sign*34,y,sign*(centerWidth+75),y)
   // Ten-degree heading graduations along the horizon.
   for(let eighth=-5;eighth<=5;eighth++){
    const heading=5*(Math.round(r.heading/5)+eighth)
    const x=u*Math.tan((heading-r.heading)*R)/Math.max(.4,cos(att.pitch))
    if(abs(x)<41||abs(x)>centerWidth-22)continue
    line(x,y,x,y-(heading%10===0?10:6))
    if(heading%10===0)label(hudCourse(heading),x,y-24,18)
   }
   continue
  }
  const left=pitchStep*.52,right=pitchStep*1.19
  if(deg<0)g.setLineDash([13,6])
  for(const sign of [-1,1]){
   line(sign*left,y,sign*right,y)
   line(sign*right,y,sign*right,y+(deg<0?-10:10))
   label(deg,sign*(right+11),y,21,sign>0?'left':'right')
  }
  g.setLineDash([])
 }
 g.restore()
 // Aircraft waterline and actual ground-relative flight path marker.
 g.save();g.lineWidth=2.7
 path([[-61,-4],[-9,-4],[0,4],[9,-4],[61,-4],[61,2],[12,2],[0,12],[-12,2],[-61,2],[-61,-4]])
 g.restore()
 const fp=hudVelocity(r,d,hdg,att,u)
 if(fp&&abs(fp[0])<centerWidth-32&&abs(fp[1])<179){
  const [x,y]=fp
  circle(x,y,13);line(x-39,y,x-13,y);line(x+13,y,x+39,y);line(x,y-13,x,y-26)
 }
 // Rolling IAS / GS and indicated altitude scales.
 function tape(value,sign,step,pixels,title,unit){
  const speed=sign<0,x=span*sign,wide=speed?83:105,box=x+(speed?-wide:0)
  const px=speed?x+13:x-13
  const lo=-203-extra*.67,hi=202+extra*.67
  g.save();g.fillStyle='rgba(0,16,16,.18)';g.fillRect(box,lo,wide,hi-lo);g.restore()
  line(px,lo,px,hi);line(px,lo,x+sign*(wide-5),lo);line(px,hi,x+sign*(wide-5),hi)
  for(let i=Math.floor(value/step)-24;i<=Math.floor(value/step)+24;i++){
   const mark=i*step,y=(value-mark)/step*pixels
   if(y<lo+11||y>hi-11||(speed&&mark<0))continue
   const major=i%4===0
   line(px,y,px+sign*(major?19:9),y)
   if(major&&abs(y)>36)label(mark,px+sign*26,y,22,speed?'right':'left')
  }
  const num=Math.round(value)
  blackBox(box,-27,wide,54)
  path([[x,-10],[px,0],[x,10]],true)
  label(num,box+wide/2,1,String(num).length>5?24:30)
  label(title,box+wide/2,-229-extra*.67,23)
  label(unit,box+wide/2,228+extra*.67,20)
 }
 tape(r.speed,-1,5,17,r.speedType,'KT')
 tape(r.alt,1,50,24,r.altType,'FT')
 label('M '+d[8].toFixed(3),-span-33,279+extra*.8,25)
 const vs=r.vs===null?null:Math.round(r.vs/10)*10
 label(vs===null?'VS —':'VS '+(vs>0?'+':'')+vs,span+70,279+extra*.8,24,'right')
 if(vs!==null)label('FT/MIN',span+70,309+extra*.8,17,'right')
 // Heading arc. Labels use tens of degrees, the window above gives the exact heading.
 g.save();g.translate(0,extra)
 const radius=149,cy=393
 g.save();g.beginPath();g.rect(-168,221,336,169);g.clip()
 g.beginPath();g.arc(0,cy,radius,-PI+.07,-.07);g.stroke()
 for(let i=-17;i<=17;i++){
  const deg=5*(Math.round(r.heading/5)+i),a=(deg-r.heading)*R
  const major=deg%10===0,k=major?17:9
  line(radius*sin(a),cy-radius*cos(a),(radius-k)*sin(a),cy-(radius-k)*cos(a))
  if(deg%20===0)label(hudCourse(deg).slice(0,2),(radius-34)*sin(a),cy-(radius-34)*cos(a),19)
 }
 g.restore()
 path([[-8,235],[0,245],[8,235],[-8,235]],true)
 blackBox(-54,187,108,41);label(hudCourse(r.heading)+'°',0,208,26)
 line(0,288,0,367);line(-17,347,17,347)
 label(r.north,32,345,19,'left')
 g.restore()
 g.restore()
}
