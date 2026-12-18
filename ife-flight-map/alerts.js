const alertNames={pause:'Le simulateur est en pause',activePause:'Pause active de MSFS',stationary:'Avion immobile en vol',stale:'Données de vol interrompues',internet:'Connexion Internet du PC perdue',ivaoLost:'Indicatif absent du réseau · Vérifie Pilot UI',stall:'Avertissement de décrochage',speed:'Survitesse',warning:'Master Warning',caution:'Master Caution',fire1:'Feu moteur 1',fire2:'Feu moteur 2',fire3:'Feu moteur 3',fire4:'Feu moteur 4'}
const relayLabels={off:'relais désactivé sur le PC',absent:'journal Altitude introuvable',locked:'journal verrouillé',active:'lecture du journal Altitude',quiet:'aucune activité récente · vérifier Altitude'}
let seenSession='',seenSerial=0,seenRadio='',todKey='',priorRange=null,todDone=false

// A reusable, local PCM clip also works on unencrypted LAN pages.
// Start playback in the click handler, independently of the visual alert queue.
function chimeWave(){
 const rate=24000,n=Math.round(rate*.94),bytes=new ArrayBuffer(44+2*n),view=new DataView(bytes)
 function tag(i,s){for(const ch of s)view.setUint8(i++,ch.charCodeAt(0))}
 function u16(i,x){view.setUint16(i,x,true)}
 function u32(i,x){view.setUint32(i,x,true)}
 tag(0,'RIFF');u32(4,36+n*2);tag(8,'WAVEfmt ');u32(16,16)
 u16(20,1);u16(22,1);u32(24,rate);u32(28,rate*2);u16(32,2);u16(34,16)
 tag(36,'data');u32(40,n*2)
 for(let i=0;i<n;i++){
  const t=i/rate,second=t>=.38,x=second?t-.38:t,span=second ? .54 : .34
  if(x>=span)continue
  const phase=2*Math.PI*x*(second?880:660)
  const envelope=Math.min(1,x/.014,(span-x)/.09)*Math.exp(-1.65*x)
  view.setInt16(44+i*2,Math.round(20700*envelope*(Math.sin(phase)+.16*Math.sin(phase*2))),true)
 }
 return bytes
}
const soundPlayer=new Audio()
soundPlayer.preload='auto'
soundPlayer.src=URL.createObjectURL(new Blob([chimeWave()],{type:'audio/wav'}))
let soundAttempt=0,nativeSound=false,audioBlocked=false,armed=false
let activeAlarm=null,revision=-1,sharedItems=[],inFlight=false,belowFloor=false
const soundChannels=['chime','signals','motionAlert','faultAlert','todAlert','pauseAlert','staleAlert','internetAlert','ivaoLostAlert']
$('chime').checked=saved('audioEnabled','1')==='1'
function desktopAudio(){
 if(owner&&!previewOnly)window.chrome?.webview?.postMessage('audio:'+soundChannels.map(k=>+$(k).checked).join(''))
}
function soundState(){
 if(belowFloor)return 'Alarmes suspendues sous 5 000 ft · reprise automatique à 5 000 ft.'
 if(!$('chime').checked)return 'Son désactivé sur cet écran.'
 if(nativeSound)return 'Son Windows activé, même si la fenêtre est réduite.'
 if(audioBlocked)return 'Son bloqué. Appuie sur « Activer le son » pour reprendre.'
 return armed?'Son activé sur cet écran.':'Touche l’écran pour autoriser le son des alertes.'
}
function refreshSound(){
 $('allowAudio').hidden=!activeAlarm||(!audioBlocked&&$('chime').checked)
 write('soundStatus',soundState())
}
function stopRing(){
 soundAttempt++
 soundPlayer.pause()
 soundPlayer.loop=false
}
window.chrome?.webview?.addEventListener('message',e=>{
 if(!owner)return
 if(e.data==='audio-ready'){
  nativeSound=true;audioBlocked=false;stopRing();refreshSound()
 }else if(e.data==='audio-fallback'){
  nativeSound=false
  if(activeAlarm)ring()
  refreshSound()
 }
})
async function ring(loop=true,prime=false){
 if(nativeSound||!$('chime').checked||belowFloor&&!prime)return
 // Let a trusted gesture unlock audio for later, with no audible test below the floor.
 soundPlayer.muted=prime&&belowFloor
 const id=++soundAttempt
 try{
  soundPlayer.loop=loop
  if(soundPlayer.ended||soundPlayer.currentTime>0)soundPlayer.currentTime=0
  const playing=soundPlayer.play()
  if(loop)setTimeout(()=>{
   if(id===soundAttempt&&activeAlarm&&(soundPlayer.paused||soundPlayer.currentTime===0)){
    audioBlocked=true;refreshSound()
   }
  },1600)
  await playing
  if(id!==soundAttempt)return
  if(prime&&!activeAlarm)soundPlayer.pause()
  armed=true;audioBlocked=false
 }catch{
  if(id!==soundAttempt)return
  armed=false;audioBlocked=true
 }
 refreshSound()
}
function enableAudio(){
 $('chime').checked=true;save('audioEnabled',1);audioBlocked=false
 desktopAudio();refreshSound()
}
$('chime').onchange=()=>{
 if($('chime').checked){
  enableAudio()
  if(!nativeSound)ring(!!activeAlarm)
 }else{
  save('audioEnabled',0);stopRing();desktopAudio();refreshSound()
 }
}
$('allowAudio').onclick=()=>{enableAudio();ring()}
function primeRemote(e){
 if(!e.isTrusted||nativeSound||!$('chime').checked||activeAlarm||armed||e.target.closest?.('#testAlert,#chime,#allowAudio'))return
 ring(false,true)
}
document.addEventListener('click',primeRemote,true)
document.addEventListener('keydown',primeRemote,true)
function resumeAlarm(){
 if(activeAlarm&&!$('dismissAlert').disabled&&!nativeSound&&$('chime').checked&&!audioBlocked&&soundPlayer.paused&&!document.hidden)ring()
}
document.addEventListener('visibilitychange',resumeAlarm)
window.addEventListener('pageshow',resumeAlarm)
soundPlayer.addEventListener('pause',()=>{
 if(soundPlayer.loop&&activeAlarm&&!document.hidden)setTimeout(resumeAlarm,350)
})
refreshSound()
function logAlert(text,at){
 const row=document.createElement('div')
 row.textContent=new Date(at).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})+' · '+text
 const list=$('alertHistory')
 list.prepend(row)
 if(list.children.length>16)list.lastChild.remove()
}
const watchKeys=['pause','stationary','stale','internet','ivao']
const watchChannels={pause:'pauseAlert',activePause:'pauseAlert',stationary:'motionAlert',stale:'staleAlert',internet:'internetAlert',ivaoLost:'ivaoLostAlert'}
function initWatch(c){
 $('watchOwner').hidden=!owner
 if(!owner)return
 $('watchId').value=c.watchid||''
 const stored=saved('watchLimits','').split(',').map(Number)
 const restore=stored.length===5&&stored.every((n,i)=>Number.isInteger(n)&&n>=(i===4?30:5)&&n<=900)
 watchKeys.forEach((key,i)=>{
  const input=$('wait_'+key)
  input.disabled=false
  input.value=restore?stored[i]:c.limits[key]
 })
 if(restore&&watchKeys.some((k,i)=>stored[i]!==c.limits[k]))saveWatch(true)
}
async function saveWatch(restore=false){
 if(!owner||$('saveWatch').disabled)return
 const id=$('watchId').value.trim().toUpperCase()
 if(id&&!/^[A-Z0-9][A-Z0-9_-]{1,15}$/.test(id)){
  write('watchSaved','Vérifie ton indicatif IVAO, sans espace.');return
 }
 const fields=watchKeys.map(k=>$('wait_'+k))
 if(fields.some(el=>!el.value||!el.checkValidity())){
  write('watchSaved','Entre un nombre entier de 5 à 900 secondes, avec un minimum de 30 s pour IVAO.');return
 }
 const limits=fields.map(el=>+el.value).join(',')
 $('saveWatch').disabled=true
 try{
  await api('watch',{limits,watchid:id})
  save('watchLimits',limits)
  if(!restore){$('watchId').value=id;write('watchSaved',id?'Délais enregistrés · Suivi de '+id:'Délais enregistrés · Suivi IVAO arrêté')}
 }catch{write('watchSaved','Modification impossible. Vérifie la connexion au Host.')}
 finally{$('saveWatch').disabled=false}
}
$('saveWatch').onclick=()=>saveWatch()
$('watchPanel').oninput=()=>write('watchSaved','')
function updateWatch(s){
 const limits=s.watch?.limits
 if(limits&&!owner)for(const key of watchKeys)$('wait_'+key).value=limits[key]
 const motions={ground:'Au sol · surveillance en veille',air:'En vol · surveillance active',missing:'Données de vol interrompues',stopped:'Position figée',unknown:'État sol/vol indisponible'}
 const pause={active:'Pause active',pause:'Pause du simulateur',sim:'Simulation de l’avion en pause'}
 const net={online:'Internet disponible',pending:'Coupure à confirmer',offline:'Internet indisponible',unknown:'État Internet inconnu'}
 const pilot={off:'Saisis ton indicatif sur le PC',online:'Indicatif présent sur le réseau',waiting:'En attente de la première détection',checking:'Absence à confirmer',unknown:'Liste des pilotes indisponible ou trop ancienne',suspended:'Suivi suspendu pendant la coupure Internet',offline:'Indicatif absent de plusieurs relevés'}
 write('motionStatus',s.demo?'Surveillance disponible en mode MSFS':(pause[s.pause]||motions[s.motion]||'En attente du PC')+(s.pause==='unknown'&&s.data?' · État de pause inconnu':''))
 write('netStatus',s.watch?'PC · '+net[s.watch.internet]:'')
 write('pilotStatus',s.watch?'IVAO · '+pilot[s.watch.pilot]:'')
}
function eventEnabled(code){
 if(code==='ap')return false
 if(code==='ivao'||code==='pilotNotice'||code==='waypoint')return true
 return $(watchChannels[code]||(code==='tod'?'todAlert':'faultAlert')).checked
}
function visibleAlarm(item){
 if(item.code==='test')return true
 if(!$('signals').checked)return false
 return eventEnabled(item.code)
}
function alarmText(item){
 switch(item.code){
  case 'test':return ['Test IFE Flight Map','Essai de l’alarme sonore']
  case 'pilotNotice':return ['IVAO · Notification','Vérifie Pilot UI · message ou demande de contact']
  case 'ivao':return ['IVAO · Contact demandé',item.detail]
  case 'waypoint':return ['Point de route',item.detail||'Point de route atteint']
  case 'tod':return ['Rappel de descente',item.detail||(current?.plan?.tod?'Approche du TOD SimBrief':'Seuil de distance atteint · '+(current?.plan?.to?.[0]||'arrivée'))]
  case 'pause':case 'activePause':return ['MSFS · Pause prolongée',alertNames[item.code]]
  case 'internet':return ['Réseau · Internet indisponible',alertNames.internet]
  case 'ivaoLost':return ['IVAO · Déconnexion probable',alertNames.ivaoLost]
  case 'stale':return ['SimConnect · Dernier état en vol',alertNames.stale]
  case 'stationary':return ['MSFS · Position figée',alertNames.stationary]
  default:return ['MSFS · Alerte de bord',alertNames[item.code]]
 }
}
function renderAlarms(){
 const queue=belowFloor?[]:sharedItems.filter(visibleAlarm)
 const next=queue[0]||null
 $('tag').toggleAttribute('data-alarm',!!next)
 $('alertBar').dataset.severity=next&&['fire1','fire2','fire3','fire4','warning','stall','speed'].includes(next.code)?'warning':'notice'
 if(next?.id===activeAlarm?.id){
  if(next)write('alarmCount',queue.length>1?' + '+(queue.length-1)+' en attente':'')
  return
 }
 stopRing()
 activeAlarm=next
 $('alertBar').hidden=!next
 $('dismissAlert').disabled=false
 write('ackError','')
 refreshSound()
 if(!next)return
 const [label,text]=alarmText(next)
 write('alertType',label.toUpperCase());write('alertMessage',text)
 write('alarmCount',queue.length>1?' + '+(queue.length-1)+' en attente':'')
 ring()
}
function setAlarmFloor(low){
 if(low===belowFloor)return
 belowFloor=low
 $('testAlert').disabled=inFlight||low
 if(low){
  stopRing();sharedItems=[];renderAlarms()
  priorRange=null
 }
 refreshSound()
}
function syncAlarms(packet){
 if(!packet||packet.revision<revision)return
 const old=sharedItems
 revision=packet.revision
 if(packet.belowFloor)setAlarmFloor(true)
 sharedItems=belowFloor?[]:packet.items
 for(const a of sharedItems)if((['tod','waypoint','pilotNotice','internet','ivaoLost'].includes(a.code))&&!old.some(o=>o.id===a.id)&&visibleAlarm(a))logAlert(alarmText(a)[1],a.at)
 renderAlarms()
}
let localID=0
function localAlarm(code,detail){
 if(belowFloor)return
 syncAlarms({revision:revision+1,items:[...sharedItems,{code,detail,at:Date.now(),id:'local-'+(++localID)}]})
}
$('testAlert').onclick=async()=>{
 if(belowFloor)return
 if(inFlight||activeAlarm&&activeAlarm.code!=='test'){
  write('soundStatus','Acquitte d’abord l’alarme en cours.');return
 }
 enableAudio()
 if(activeAlarm){ring();return}
 if(!previewOnly&&!nativeSound&&!armed)ring(false,true)
 if(previewOnly){localAlarm('test');return}
 inFlight=true
 $('testAlert').disabled=true
 try{
  const result=await api('alarm/test',{alarm:'test'})
  syncAlarms(result)
  if(!activeAlarm)stopRing()
 }catch{
  if(!activeAlarm)stopRing()
  write('soundStatus','Test partagé indisponible. Vérifie la connexion au PC.')
 }finally{inFlight=false;$('testAlert').disabled=belowFloor}
}
$('dismissAlert').onclick=async()=>{
 const a=activeAlarm
 if(!a||$('dismissAlert').disabled)return
 $('dismissAlert').disabled=true
 stopRing()
 if(a.id.startsWith('local-')){
  syncAlarms({revision:revision+1,items:sharedItems.filter(x=>x.id!==a.id)});return
 }
 try{
  const result=await api('alarm/ack',{alarm:a.id})
  syncAlarms(result)
 }catch{
  if(activeAlarm?.id===a.id)write('ackError','Son coupé ici. Acquittement non confirmé sur le PC, réessaie.')
 }finally{$('dismissAlert').disabled=false}
}
function clearAlerts(){
 stopRing();revision=-1;sharedItems=[];activeAlarm=null
 $('tag').removeAttribute('data-alarm');$('alertBar').hidden=true;$('alertHistory').replaceChildren()
}
for(const key of soundChannels.slice(1)){
 $(key).checked=saved(key,'1')==='1'
 $(key).onchange=()=>{save(key,+$(key).checked);desktopAudio();renderAlarms()}
}
for(const key of ['todRange','todLead']){
 $(key).value=saved(key,$(key).value)
 $(key).onchange=()=>{
  if(key==='todRange')$(key).value=limit(Math.round(+$(key).value)||120,1,500)
  save(key,$(key).value);todKey=''
 }
}
function relayStatus(r){
 if(!r)return 'en attente du PC'
 const base=relayLabels[r.state]||'en attente'
 if(r.state==='off'||r.state==='active')return base
 if(!r.taskbar)return base+' · clignotement indisponible'
 const last=r.flash?' · dernier signal à '+new Date(r.flash).toLocaleTimeString('fr-FR'):''
 return base+' · '+(r.pilotOpen?'écoute du clignotement de Pilot UI':'en attente de la fenêtre Pilot UI')+last
}
$('ivaoSwitch').onchange=async()=>{
 const el=$('ivaoSwitch');el.disabled=true
 try{const r=await api('ivao',{relay:el.checked?'on':'off'});write('ivaoState','IVAO · '+relayStatus(r))}
 catch{el.checked=!el.checked;write('ivaoState','IVAO · modification impossible')}
 finally{el.disabled=false}
}
function updateDescent(s){
 const p=s.plan,d=s.data
 if(!d||!p){priorRange=null;write('todState','En attente du vol et du plan SimBrief');return}
 const target=p.tod||p.to.slice(1),nm=distance(d,target)/1.852,speed=d[3]
 const lead=+$('todLead').value,limitNM=p.tod?speed*lead/60:+$('todRange').value
 const key=[s.demo,s.alerts?.session,p.flight,p.from[0],p.to[0],!!p.tod,...target].join('/')
 if(todKey!==key){todKey=key;priorRange=null;todDone=false}
 const label=p.tod?'TOD SimBrief':'Arrivée '+p.to[0],eta=speed>60?Math.round(nm*60/speed):null
 write('todState',label+' · '+fmt(nm)+' NM'+(eta==null?'':' · ≈ '+eta+' min')+(todDone?' · seuil franchi':''))
 if(belowFloor||speed<=60||s.demo){priorRange=null;return}
 const inside=nm<=limitNM
 // Require an actual inbound crossing. Starting the program inside the circle never fires.
 if(!todDone&&priorRange&&inside&&priorRange.outside&&priorRange.nm>nm&&
    Date.now()-priorRange.at<10000&&priorRange.nm-nm<60){
  todDone=true
  if($('signals').checked&&$('todAlert').checked){
   const desc=p.tod?'TOD SimBrief à ≈ '+eta+' min':p.to[0]+' à '+fmt(nm)+' NM · seuil réglé'
   if(!s.alarms)localAlarm('tod',desc)
   else api('alarm/tod',{alarm:'tod'}).then(syncAlarms).catch(()=>write('todState','Rappel non transmis · connexion au PC interrompue'))
  }
 }
 priorRange={nm,at:Date.now(),outside:!inside}
}
function updateAlerts(s){
 const feet=s.data?.[2]
 if(Number.isFinite(feet))setAlarmFloor(feet<5000||s.alarms?.belowFloor===true)
 else if(typeof s.alarms?.belowFloor==='boolean')setAlarmFloor(s.alarms.belowFloor)
 const packet=s.alerts,states=packet?.states||{},relay=s.ivao
 $('ivaoOwner').hidden=$('ivaoHelp').hidden=!owner||!!s.demo||previewOnly
 if(!$('ivaoSwitch').disabled)$('ivaoSwitch').checked=!!relay&&relay.state!=='off'
 write('ivaoState','IVAO · '+(s.demo?'indisponible en démo':relayStatus(relay)))
 write('apState','AP · '+(!s.data||states.ap==null?'—':states.ap?'ON':'OFF'))
 updateWatch(s);updateWaypoint(s)
 const active=Object.keys(states).filter(k=>k!=='ap'&&states[k]).map(k=>alertNames[k])
 write('systemsState',!s.data||s.demo?'En attente de MSFS':active.length?active.join(' · '):Object.keys(states).filter(k=>k!=='ap').length+' signaux reçus sur 8 · disponibilité selon l’avion')
 if(s.demo&&!packet&&seenSession!=='demo'){clearAlerts();seenSession='demo';seenSerial=0}
 if(packet){
  if(seenSession!==packet.session){clearAlerts();seenSerial=0;seenSession=packet.session}
  for(const event of packet.events){
   if(event.id<=seenSerial)continue
   seenSerial=event.id
   if(belowFloor||!$('signals').checked||!eventEnabled(event.code))continue
   logAlert(alertNames[event.code],event.at)
   if(!s.alarms&&s.data&&packet.now-event.at<15000)localAlarm(event.code)
  }
 }
 if(relay?.text&&seenRadio!==relay.at+'/'+relay.id){
  seenRadio=relay.at+'/'+relay.id
  if(!belowFloor&&$('signals').checked){logAlert(relay.text,relay.at);if(!s.alarms&&relay.age<30000)localAlarm('ivao',relay.text)}
 }
 syncAlarms(s.alarms)
 updateDescent(s)
}
// The PC owns the reminder so one ACK and one alarm are shared by every viewer.
let routeVersion=0,routeLoading=false,waypointBusy=false,wpRetryAt=0
const wpPick=$('wpPick'),wpMode=$('wpMode'),wpRange=$('wpRange'),wpIdent=$('wpIdent')
wpIdent.value=saved('wpIdent','')
wpMode.value=saved('wpMode','next')==='next'?'next':'near'
wpRange.value=limit(+saved('wpRange','15')||15,1,500)
function wpHint(){
 const manual=wpPick.value==='-1',near=wpMode.value==='near'
 $('wpManual').hidden=!manual;$('wpRangeRow').hidden=!near
 write('wpHelp',near?(manual?'En saisie libre, le point doit être actif dans le GPS.':'Distance directe aux coordonnées SimBrief, même si le GPS ne transmet pas le point actif.'):'Le rappel suit l’identifiant du prochain point transmis par MSFS.')
}
wpPick.onchange=wpMode.onchange=wpHint
wpHint()
async function waypointList(state){
 routeLoading=true
 try{
  const r=await api('route')
  if(r.version!==state.version)return
  wpPick.replaceChildren(new Option('Saisie libre','-1'),...r.fixes.map((p,i)=>new Option((i+1)+' · '+p.id,String(i))))
  routeVersion=r.version
  const preset=state.mode!=='off'
  const choice=preset?state.index:r.fixes.findIndex(p=>p.id===wpIdent.value.trim().toUpperCase())
  wpPick.value=String(choice)
  if(preset){wpMode.value=state.mode;wpRange.value=state.radius;wpIdent.value=state.target}
  wpHint();write('wpError','')
 }catch{wpRetryAt=Date.now()+5000;write('wpError','Liste indisponible. Nouvel essai automatique.')}
 finally{routeLoading=false}
}
async function setWaypoint(off){
 if(!owner||waypointBusy||!routeVersion)return
 const ident=wpPick.value==='-1'?wpIdent.value.toUpperCase().trim():''
 if(!off&&wpPick.value==='-1'&&!/^[A-Z0-9][A-Z0-9+./-]{0,14}$/.test(ident)){write('wpError','Choisis un point ou saisis son identifiant.');return}
 if(!off&&wpMode.value==='near'&&(!wpRange.value||!wpRange.reportValidity())){write('wpError','Entre une distance entière de 1 à 500 NM.');return}
 waypointBusy=true;$('wpAlert').disabled=$('wpOff').disabled=true
 try{
  const result=await api('route/set',{version:String(routeVersion),trigger:off?'off':wpMode.value,pick:wpPick.value,ident,'range-nm':off||wpMode.value==='next'?'15':wpRange.value})
  if(!off){save('wpIdent',result.target);save('wpMode',result.mode);save('wpRange',wpRange.value)}
  write('wpError','');updateWaypoint({...current,waypoint:result})
 }catch{write('wpError','Vérifie le plan et le point choisi. Le PC n’a pas confirmé le réglage.')}
 finally{waypointBusy=false;$('wpAlert').disabled=$('wpOff').disabled=false}
}
$('wpAlert').onclick=()=>setWaypoint(false)
$('wpOff').onclick=()=>setWaypoint(true)
function updateWaypoint(s){
 const a=s.waypoint
 $('wpEditor').hidden=!owner||!a||s.demo
 if(!a||s.demo){write('wpState',s.demo?'Disponible en vol MSFS.':'En attente du PC.');return}
 if(owner&&a.version!==routeVersion&&!routeLoading&&Date.now()>wpRetryAt)waypointList(a)
 $('wpAlert').disabled=waypointBusy||routeVersion!==a.version
 $('wpOff').hidden=a.mode==='off'
 write('wpAlert',a.mode==='off'?'Activer le rappel':a.done?'Réarmer':'Appliquer et réarmer')
 const gps=a.gps?'GPS → '+a.gps:'Point GPS indisponible'
 const label=a.mode==='off'?'Rappel désactivé':a.target+' · '+(a.mode==='next'?'prochain point':a.radius+' NM')+' · '+(a.done?(a.skipped?'ignoré sous 5 000 ft':'déclenché'):a.nm!=null?a.nm.toFixed(1)+' NM restants':'armé')
 write('wpState',label+' · '+gps+(!owner?' · réglage sur le PC':''))
}

