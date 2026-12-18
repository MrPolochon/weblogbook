// Run in the built preview with browser playback allowed.
function verify(value,label){if(!value)throw Error(label)}
const offline=new OfflineAudioContext(1,24000,24000)
const bytes=await (await fetch(soundPlayer.src)).arrayBuffer()
const decoded=await offline.decodeAudioData(bytes)
const samples=decoded.getChannelData(0)
verify(decoded.duration>.9&&decoded.duration<1,'length')
for(const [start,freq] of [[.04,660],[.42,880]]){
 const clip=samples.slice(start*24000,(start+.2)*24000)
 const rms=Math.sqrt(clip.reduce((s,v)=>s+v*v,0)/clip.length)
 const hz=clip.reduce((n,x,i)=>n+(x>0&&clip[i-1]<=0?5:0),0)
 verify(rms>.26&&rms<.55&&Math.abs(hz-freq)<=5,'tone '+freq+' rms '+rms+' Hz '+hz)
}
verify($('chime').checked,'sound on by default')
let plays=0
const play=soundPlayer.play.bind(soundPlayer)
let started
soundPlayer.play=()=>{plays++;started=play();return started}
const msg={id:'real',code:'warning'}
syncAlarms({revision:1,items:[msg]});await started
verify(plays===1&&soundPlayer.loop&&!soundPlayer.paused&&$('alertMessage').textContent==='Master Warning','unprompted cockpit alert')
syncAlarms({revision:2,items:[]})
verify(soundPlayer.paused,'remote ACK master warning')
$('chime').click()
syncAlarms({revision:3,items:[msg]})
verify(plays===1&&soundPlayer.paused&&!$('allowAudio').hidden,'explicit mute')
syncAlarms({revision:4,items:[]})
$('testAlert').click();await started
verify(plays===2&&soundPlayer.loop&&!$('alertBar').hidden&&!soundPlayer.paused,'looping test')
$('testAlert').click();await started
verify(plays===3&&sharedItems.length===1&&$('chime').checked&&saved('audioEnabled','0')==='1','repeat + persisted sound')
$('dismissAlert').click()
verify(soundPlayer.paused&&!soundPlayer.loop&&$('alertBar').hidden,'stop on ACK')
const base=revision+1
const stopped={id:'123',code:'stationary'},fire={id:'abc',code:'fire1'}
syncAlarms({revision:base,items:[stopped,fire]});await started
verify(soundPlayer.loop&&activeAlarm.id==='123','stationary first')
syncAlarms({revision:base+1,items:[fire]});await started
verify(soundPlayer.loop&&activeAlarm.id==='abc','next on remote ACK')
syncAlarms({revision:base+2,items:[]})
syncAlarms({revision:base,items:[stopped]})
verify(!soundPlayer.loop&&soundPlayer.paused&&$('alertBar').hidden,'remote ACK, stale snapshot ignored')
const resumePlay=soundPlayer.play
soundPlayer.play=()=>Promise.reject(new DOMException('blocked','NotAllowedError'))
syncAlarms({revision:base+3,items:[msg]});await Promise.resolve()
verify($('soundStatus').textContent.includes('bloqué')&&!$('allowAudio').hidden&&$('chime').checked,'policy feedback')
soundPlayer.play=resumePlay
$('allowAudio').click();await started
verify(!soundPlayer.paused&&soundPlayer.loop&&$('allowAudio').hidden,'retry after denial')
syncAlarms({revision:base+4,items:[]})
for(const code of ['pause','activePause','stationary','stale','ivaoLost','internet','waypoint']){
 const key=code==='waypoint'?'signals':watchChannels[code]
 $(key).checked=true
 const a={id:'local-'+code,code,at:Date.now()}
 syncAlarms({revision:revision+1,items:[a]})
 await started
 verify(soundPlayer.loop&&!soundPlayer.paused&&!$('alertBar').hidden&&$('alertMessage').textContent===(code==='waypoint'?'Point de route atteint':alertNames[code]),'loop '+code)
 $('dismissAlert').click()
 verify(soundPlayer.paused&&$('alertBar').hidden,'ACK '+code)
 $(key).checked=false
 syncAlarms({revision:revision+1,items:[a]})
 verify($('alertBar').hidden&&soundPlayer.paused,'opt out '+code)
 syncAlarms({revision:revision+1,items:[]})
 $(key).checked=true
}
localAlarm('warning');await started
verify(!soundPlayer.paused,'before descent')
const snapshot=feet=>({demo:true,data:[0,0,feet,220]})
updateAlerts(snapshot(4999.9))
const quiet=plays
verify(soundPlayer.paused&&!soundPlayer.loop&&$('alertBar').hidden&&$('testAlert').disabled,'automatic stop')
for(const code of ['ivao','fire1','tod','test','internet','stationary','pilotNotice'])localAlarm(code)
$('testAlert').click();updateAlerts(snapshot(-5));updateAlerts(snapshot(4999))
verify(quiet===plays&&!activeAlarm&&!sharedItems.length,'no queue below floor')
updateAlerts(snapshot(5000))
verify(quiet===plays&&!activeAlarm&&!$('testAlert').disabled,'no replay')
localAlarm('warning');await started
verify(plays===quiet+1&&!soundPlayer.paused,'rearm inclusive')
$('dismissAlert').click()
document.title='PASS altitude and audio '+plays+' plays + loop + local/remote ACK + denied'
