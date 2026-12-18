function expect(v,m){if(!v)throw Error(m)}
expect(current?.demo && renderer,'3D initialization')
expect(angularError()<.06,'solar vector')
function angularError(){return angle(solarVector(Date.UTC(2026,2,20,12)),xyz(0,0))}
expect(solarClass({utc:Date.UTC(2026,5,21,0)},[83,0])==='Jour','midnight sun')
expect(solarClass({utc:Date.UTC(2026,11,21,12)},[83,0])==='Nuit','polar night')
expect(trail.length>10&&flown>1000,'demo trail')

draw(performance.now()+50)
choose('map');travel=null
const x=ox+15,y=oy-20
const inspect=()=>ray(x,y,camera(mapBase,mapD,0))
const old=inspect()
zoom(1.85,x,y)
expect(angle(old,inspect())<.000001,'zoom')
pan(x,y,45,10)
expect(angle(old,ray(x+45,y+10,camera(mapBase,mapD,0)))<.000001,'drag')
for(let i=0;i<50;i++)pan(ox,oy,88,-29)
expect(abs(dot(mapBase.c,mapBase.x))<.000001&&abs(dot(mapBase.x,mapBase.y))<.000001,'basis')
expect(abs(distance([0,179],[0,-179])-222.39)<.02,'date line')

function stable(a,b){
 expect(angle(a.base.c,b.base.c)<1e-6&&angle(a.base.x,b.base.x)<1e-6&&abs(a.D-b.D)<1e-6&&abs(a.tilt-b.tilt)<1e-6&&abs(a.size-b.size)<1e-6,'discontinuity')
}
let now=performance.now()+160
mapBase=basis(xyz(42,40));mapD=.058
lastFrame=-Infinity
draw(now)
const before=shot
delay=45
tickIdle(activity+44999)
expect(!idle,'early')
tickIdle(activity+45001)
expect(idle.approaching&&travel.returning,'rejoin')
const start=idle.start
stable(before,glide({...before,D:.09},travel.start))
draw(start-3700)
expect(shot.D>1,'pull out')
const mid=shot
draw(start-2100)
expect(angle(mid.base.c,shot.base.c)>.2,'cross globe')
const cut=shot
window.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch'}))
draw(start-1900)
expect(!idle&&!travel&&free,'manual takeover')
stable(cut,shot)
step(0,start)
const cockpitStart=idle.start
draw(cockpitStart+1)
expect(view==='hud'&&idle.step===0&&shot.hud===1,'HUD first')
expect(abs(hypot(...cam.eye)-1-37012*.3048/6371000)<.00001,'cockpit altitude')
draw(cockpitStart+17940)
expect(view==='hud'&&!travel,'hold cockpit')
draw(cockpitStart+18001)
expect(idle.step===1&&pose==='orbit'&&travel&&shot.hud>.99,'HUD to exterior')
const orbit=idle.start
draw(orbit-1100)
expect(shot.hud>0&&shot.hud<1,'continuous HUD exit')
draw(orbit+1)
expect(shot.D<.06&&pose==='orbit','approach')
const initial=az,large=shot.size
draw(orbit+10000)
expect(abs(az-initial-PI)<.001,'half turn')
draw(orbit+19960)
expect(abs(az-initial-T)<.01,'turn')
const end=shot
draw(orbit+20001)
expect(idle.step===2&&travel&&abs(shot.el-end.el)<.01,'rise start')
draw(orbit+21550)
expect(shot.el>end.el&&shot.el<PI/2&&shot.size<large,'rise')
draw(orbit+23200)
expect(pose==='top'&&cam.tilt<.001&&shot.size<large*.7,'overhead')
const topD=shot.D
draw(orbit+31501)
expect(idle.step===3&&abs(shot.D-topD)<.0001,'route start')
draw(orbit+33825)
const halfD=shot.D
draw(orbit+36500)
expect(shot.D>halfD&&halfD>topD&&view==='route','zoom out')
for(const end of [current.plan.from,current.plan.to]){
 const p=project(xyz(...end.slice(1)))
 expect(p&&p[0]>0&&p[0]<w&&p[1]>0&&p[1]<h,'framing')
}
const route=shot
const savedFetch=window.fetch
window.fetch=async()=>({ok:false})
draw(orbit+47301)
expect(idle.step===4&&!$('sheet').inert&&getComputedStyle($('sheet')).transitionDuration.includes('1.1s'),'dissolve')
stable(route,shot)
draw(orbit+59301)
expect(idle.step===4&&view==='info','extended info')
draw(orbit+69250)
expect(view==='info','hold 22 s')
draw(orbit+69301)
expect(idle.step===5&&view==='weather'&&!$('weatherSheet').inert&&$('sheet').inert,'weather after info')
stable(route,shot)
expect($('wxGrid').children.length===6&&$('automode').querySelectorAll('i').length===6,'weather count')
window.fetch=savedFetch
draw(orbit+89250)
expect(view==='weather','hold weather 20 s')
draw(orbit+89301)
expect(idle.step===0&&view==='hud','repeat')
draw(idle.start+100)
const stopped=shot;delay=0
window.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch'}))
draw(orbit+96000)
expect(view==='hud'&&!idle,'manual takeover in cockpit')
stable(stopped,shot)
delay=0;tickIdle(activity+500000);expect(!idle,'disabled')
expect(['gps','classic','none'].includes(styleMenu.value),'valid saved track')
styleMenu.value='classic'
expect(!gpsVisible(current.plan)&&gpsVisible(null),'classic route + flight without plan')
styleMenu.value='gps';styleMenu.onchange()
expect(gpsVisible(current.plan),'measured route')
styleMenu.value='none';styleMenu.onchange()
expect(!gpsVisible(current.plan)&&!gpsVisible(null),'hide past route')
styleMenu.value='classic';styleMenu.onchange()
const fakeTrack={utc:Date.now(),trail:{id:'fixture',offset:0,rows:[[10,179,1],[10,-179,0]],km:210}}
acceptHistory(fakeTrack)
expect(historyCursor()==='fixture/2','full history')
acceptHistory({trail:{id:'fixture',offset:2,rows:[[12,1,1]],km:210}})
expect(historyCursor()==='fixture/3'&&trail[2].split&&flown===210,'delta history')
acceptHistory(current)
const fields=parsePlanText('<OFP><navlog><fix><ident>TEST</ident></fix><fix><ident>T/D</ident><pos_lat>30</pos_lat><pos_long>-120</pos_long></fix></navlog></OFP>')
expect(fields.navlog.fix[0].ident==='TEST'&&fields.navlog.fix[1].pos_long==='-120','XML TOD')
const snap={demo:false,plan:{flight:'TEST',from:['AAA',0,-17],to:['BBB',0,2],tod:[0,0]},data:[0,-.7,36000,420],alerts:{session:'sample',states:{ap:true},events:[],now:Date.now()}}
updateAlerts(snap)
expect($('apState').textContent.includes('ON')&&$('alertBar').hidden,'armed')
snap.data[1]=-.56
updateAlerts(snap);updateAlerts(snap)
expect($('alertMessage').textContent.includes('TOD')&&$('alertHistory').children.length===1,'TOD crossing')
$('dismissAlert').click()
snap.alerts.events=[{id:1,at:Date.now(),code:'ap'}]
snap.alerts.states.ap=false
updateAlerts(snap);updateAlerts(snap)
expect($('alertHistory').children.length===1&&$('alertBar').hidden&&$('apState').textContent.includes('OFF'),'AP silent')
snap.alerts.events.push({id:2,at:Date.now(),code:'stationary'})
updateAlerts(snap);updateAlerts(snap)
expect($('alertHistory').children.length===2&&$('alertMessage').textContent.includes('immobile'),'stationary alarm')
$('dismissAlert').click()
snap.ivao={id:1,at:Date.now(),text:'TEST_TWR · 118.100 MHz',state:'active',age:350}
updateAlerts(snap);updateAlerts(snap)
expect($('alertHistory').children.length===3&&$('alertMessage').textContent.includes('TEST_TWR'),'IVAO')
$('dismissAlert').click()
snap.plan.tod=null;snap.data[1]=-.2;updateAlerts(snap);snap.data[1]=.05;updateAlerts(snap)
expect($('alertMessage').textContent.includes('seuil réglé'),'distance reminder')
$('dismissAlert').click()
updateAlerts(current)
expect(relayStatus({state:'locked',taskbar:true,pilotOpen:true}).includes('écoute du clignotement'),'taskbar status')
localAlarm('pilotNotice')
expect(!$('alertBar').hidden&&$('alertMessage').textContent.includes('Vérifie Pilot UI')&&!$('alertMessage').textContent.includes('MHz'),'generic notice')
$('dismissAlert').click()
expect($('alertBar').hidden,'ACK notice')
previous=null;held=null;travel=null;view='plane';preset('chase',0)
draw(orbit+105001)
const center=xyz(current.data[0],current.data[1])
expect(project(center)[1]-project(mul(center,1+airHeight))[1]>Math.min(w,h)*.1,'air gap')
expect(elevationOffset(shot,0)===0,'ground')
const closeup=shot
zoom(.35)
expect(view==='map'&&travel.zoom,'exit 3D')
stable(closeup,glide({...closeup,D:.67},travel.start))
draw(orbit+107000)
expect(shot.weight===0&&mapD>=.21,'map reached')
zoom(2)
expect(view==='plane'&&travel.zoom,'enter 3D')
draw(orbit+109000)
expect(shot.weight===1&&!travel,'3D reached')
view='map';mapBase=basis(xyz(-40,65));mapD=.16;free=true
draw(orbit+111000)
zoom(2)
expect(view==='map'&&mapD<.1,'explore freely')
fadeControls(activity+3501)
expect(document.body.hasAttribute('data-clean'),'hide controls')
showControls()
expect(!document.body.hasAttribute('data-clean'),'restore controls')
expect(hudCourse(359.8)==='000'&&hudCourse(-1)==='359','heading wrap')
const basic=hudReadings(current.data)
expect(basic.speedType==='GS'&&basic.altType==='MSL'&&basic.north==='TRUE'&&basic.vs===null&&basic.ap==='','explicit HUD fallbacks')
expect(hudVelocity(basic,current.data,0,{pitch:0,bank:0},1000)===null,'no phantom vector')
const read=hudReadings(current.data,current.hud,{ap:true})
expect(read.ap==='A/P'&&read.speedType==='IAS'&&read.altType==='ALT'&&read.north==='MAG','live instruments')
const fp=hudVelocity({...read,track:0,vs:0},current.data,0,{pitch:5*R,bank:0},1000)
expect(abs(fp[0])<.01&&abs(fp[1]-87.49)<.1,'path below nose')
$('hudBtn').click();draw(orbit+120000)
expect(view==='hud'&&shot.hud===1&&!idle,'manual HUD')
window.dispatchEvent(new KeyboardEvent('keydown',{key:'h'}))
draw(orbit+124000)
expect(view==='plane'&&!shot.hud,'keyboard HUD exit')
document.title='PASS HUD and complete sequence'

