const icons={
 hud:'<path d="M2.5 16V6Q2.5 4 5 4h14q2.5 0 2.5 2v10q0 2-2.5 2H5q-2.5 0-2.5-2ZM7 21h10M5 11h4m6 0h4m-7-5v2"/><circle cx="12" cy="11" r="2.5"/>',
 bell:'<path d="M5.5 10a6.5 6.5 0 0 1 13 0c0 4.5 1.6 5 2 7.5h-17c.4-2.5 2-3 2-7.5ZM10 21a3 3 0 0 0 4 0M12 2v1"/>',
 devices:'<rect x="2" y="4" width="16" height="13" rx="2"/><rect x="14" y="9" width="8" height="12" rx="1.8" fill="#10283e"/><path d="M9 17v3H6m11-2h2"/>',
 altitude:'<path d="m2 19 7-13 4 7 3-5 6 11ZM6.5 11l2.5 1.5L11.5 11"/>',
 speed:'<path d="M4 18a9.5 9.5 0 1 1 16 0M12 14l5-6"/><circle cx="12" cy="14" r="1.6"/>',
 layers:'<path d="M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
 jet:'<use href="#jetShape" fill="currentColor" stroke="none"/>',
 earth:'<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.4" ry="9.5"/><path d="M3 9h18M3 15h18"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
 route:'<circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="6" r="2.5"/><path d="M7.5 18H16a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8.5"/>',
 weather:'<path d="M6 20a4 4 0 0 1 0-8 6.1 6.1 0 0 1 11.8 1A3.5 3.5 0 1 1 18 20Z"/><path d="M13 7a4 4 0 0 1 7 4m-3-9v1m5 1-1 1M11 4l1 1"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.4"/>',
 play:'<path d="M7 4l13 8-13 8z"/>',full:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6"/>',
 settings:'<path d="M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11"/><circle cx="10" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
 plus:'<path d="M5 12h14M12 5v14"/>',minus:'<path d="M5 12h14"/>',close:'<path d="M6 6l12 12M18 6L6 18"/>',
 focus:'<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>',
 north:'<path d="M12 2L5 21l7-4 7 4z"/><path d="M12 2v15l7 4Z" fill="currentColor"/>'
}
for(const el of document.querySelectorAll('[data-icon]')){
 el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[el.dataset.icon]+'</svg>'
 if(el.dataset.tip)el.setAttribute('aria-label',el.dataset.tip)
}
// QR 2-L. Only encode a local URL. The PIN is always entered separately.
function drawQR(url){
 const input=new TextEncoder().encode(url),bits=[],put=(x,k)=>{while(k--)bits.push(x>>k&1)}
 if(input.length>32){$('qr').hidden=true;return}
 put(4,4);put(input.length,8);for(const b of input)put(b,8);put(0,4)
 for(let i=0;bits.length<272;i++)put(i%2?17:236,8)
 const times=(x,y)=>{let t=0;while(y){if(y&1)t^=x;x=(x<<1)^(x&128?285:0);y>>=1}return t}
 let g=[1],a=1
 for(let i=0;i<10;i++){
  const next=[...g,0];g.forEach((v,k)=>next[k+1]^=times(v,a));g=next;a=times(a,2)
 }
 const message=new Array(44).fill(0)
 bits.forEach((v,i)=>message[i>>3]|=v<<(7-i%8))
 for(let i=0;i<34;i++){const v=message[i];g.forEach((p,k)=>message[i+k]^=times(v,p))}
 for(const v of message.slice(34))put(v,8)
 const m=Array.from({length:25},()=>Array(25).fill(null))
 for(let i=0;i<25;i++)m[6][i]=m[i][6]=+(i%2===0)
 function square(x,y,r){
  for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
   const z=Math.max(Math.abs(i),Math.abs(j))
   if(m[y+j]&&x+i>=0&&x+i<25)m[y+j][x+i]=+(r===4?z!==2&&z!==4:z!==1)
  }
 }
 square(3,3,4);square(21,3,4);square(3,21,4);square(18,18,2)
 for(let i=0;i<15;i++){
  const b=0x77c4>>i&1
  if(i<8)m[i<6?i:i+1][8]=b
  else m[8][i===8?7:14-i]=b
  if(i<8)m[8][24-i]=b
  else m[10+i][8]=b
 }
 m[17][8]=1
 let bit=0,up=true
 for(let x=24;x>0;x-=2){
  if(x===6)x--
  for(let row=0;row<25;row++)for(let j=x;j>=x-1;j--){
   const y=up?24-row:row
   if(m[y][j]===null)m[y][j]=(bits[bit++]||0)^+((j+y)%2===0)
  }
  up=!up
 }
 $('qr').hidden=false
 const q=$('qr').getContext('2d')
 q.fillStyle='white';q.fillRect(0,0,198,198);q.fillStyle='#021124'
 m.forEach((row,y)=>row.forEach((v,x)=>{if(v)q.fillRect(24+6*x,24+6*y,6,6)}))
}
function timeoutSignal(ms){
 if(AbortSignal.timeout)return AbortSignal.timeout(ms)
 const c=new AbortController();setTimeout(()=>c.abort(),ms);return c.signal
}
const {PI,cos,sin,atan2,asin,sqrt,abs,hypot}=Math,R=PI/180,T=2*PI
const limit=(v,lo,hi)=>Math.max(lo,Math.min(hi,v)),wrap=a=>atan2(sin(a),cos(a))
const saved=(k,d)=>{try{return localStorage.getItem('sv6-'+k)??d}catch{return d}}
function save(k,v){try{localStorage.setItem('sv6-'+k,v)}catch{}}
let portable=true,owner=false,host=false,busy=false,delay=+saved('delay',45)
$('delay').value=delay
$('sat').checked=saved('sat','1')==='1'
$('delay').onchange=()=>{delay=+$('delay').value;save('delay',delay);activity=performance.now()}
$('towns').checked=saved('towns','1')==='1'
$('towns').onchange=()=>save('towns',+$('towns').checked)
$('preload').checked=saved('preload','1')==='1'
$('preload').onchange=()=>{save('preload',+$('preload').checked);resetSatellite()}
function syncLayer(){
 const on=$('sat').checked
 $('layer').setAttribute('aria-pressed',String(on))
 $('layer').dataset.tip=on?'Afficher la carte intégrée':'Afficher la carte satellite'
 $('preload').disabled=$('retrySat').disabled=!on
}
syncLayer()
$('retrySat').onclick=()=>resetSatellite()
$('layer').onclick=()=>$('sat').click()
$('sat').onchange=()=>{save('sat',+$('sat').checked);syncLayer();resetSatellite()}
let settingsPage='flight',previousFocus=null
const tabs=[...document.querySelectorAll('#setNav button')]
function openPage(name){
 if(name==='pair'&&!host)name='flight'
 for(const el of tabs){
  const active=el.dataset.page===name
  el.setAttribute('aria-pressed',String(active))
  el.classList.toggle('active',active)
  $('page-'+el.dataset.page).hidden=!active
 }
 settingsPage=name
 $('setBody').scrollTop=0
 if(name==='pair')refreshClients()
}
for(const tab of tabs){
 tab.setAttribute('aria-controls','page-'+tab.dataset.page)
 tab.onclick=()=>openPage(tab.dataset.page)
}
function panel(visible,name=settingsPage){
 const wasOpen=!$('settings').hidden
 if(visible&&!wasOpen)previousFocus=document.activeElement
 $('settings').hidden=$('veil').hidden=!visible
 $('gear').setAttribute('aria-expanded',String(visible))
 if(visible){
  openPage(name)
  if(!wasOpen)$('settings').focus({preventScroll:true})
 }else if(wasOpen&&previousFocus?.isConnected)previousFocus.focus({preventScroll:true})
 activity=performance.now()
}
$('pairDone').onclick=()=>panel(false)
$('tag').onclick=()=>panel(true,'alarms')
$('settings').addEventListener('keydown',e=>{
 if(e.key!=='Tab'||!$('alertBar').hidden)return
 const els=[...$('settings').querySelectorAll('button,input,select,summary,a[href]')].filter(el=>!el.disabled&&el.getClientRects().length)
 if(!els.length)return
 const first=els[0],last=els.at(-1)
 if(e.shiftKey&&(e.target===first||e.target===$('settings'))){e.preventDefault();last.focus()}
 if(!e.shiftKey&&e.target===last){e.preventDefault();first.focus()}
})
$('gear').onclick=()=>panel(true);$('veil').onclick=$('close').onclick=()=>panel(false)
$('full').hidden=!document.fullscreenEnabled
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{$('renderNote').textContent='Plein écran indisponible dans ce navigateur.'}}
$('pin').onkeydown=e=>{if(e.key==='Enter')$('join').click()}
for(const key of ['live','demo'])$(key).onclick=async()=>{
 try{await api('mode',{source:key});mode=key;panel(false)}
 catch{$('result').textContent='Changement de source impossible.'}
}
async function refreshClients(){
 try{const c=await api('config')
 $('clients').textContent=(c.connected||0)+' écran'+(c.connected>1?'s connectés':' connecté')
 }catch{}
}
async function begin(){
 if(busy)return
 busy=true
 try{
  const c=await api('config').catch(()=>null)
  if(!c)await api('state')
  owner=!!c;host=!!c?.code
  initFleet()
  desktopAudio()
  initWatch(c)
  $('source').hidden=$('importer').hidden=!owner

  $('pairTab').hidden=$('remote').hidden=!host
  $('address').textContent=(host?'Hôte Wi-Fi':owner?'Solo':'Écran distant')+'  ·  1.7.2'
  if(previewOnly)$('address').textContent='Aperçu hors ligne · 1.7.2'
  if(host){
   $('key').textContent=c.code
   $('urls').replaceChildren()
   const urls=c.urls||[]
   if(!urls.length){$('qr').hidden=true;$('urls').textContent='Aucun réseau local IPv4 détecté. Vérifie le Wi-Fi et relance le Host.'}
   for(const url of urls){
    const choice=document.createElement('button')
    choice.textContent=url;choice.className='outline';choice.onclick=()=>drawQR(url)
    $('urls').append(choice)
   }
   if(urls.length)drawQR(urls[0])
  }
  if(!previewOnly)sessionStorage.token=token
  $('login').hidden=true;$('screen').hidden=false
  mode=c?.mode||'live';activity=performance.now();panel(host,host?'pair':'flight')
  poll()
 }catch{
  busy=false;sessionStorage.removeItem('token');$('login').hidden=false;$('error').textContent='Rejoins le vol avec le code actuel du PC.'
 }
}
const fmt=v=>Math.round(v).toLocaleString('fr-FR')
const write=(id,v)=>{if($(id).textContent!==v)$(id).textContent=v}
let flightKey='',lastRefresh=0
function updateHud(s){
 const d=s.data,p=s.plan,valid=!!d
 updateAlerts(s)
 paintControls()
 $('empty').hidden=valid
 $('tray').hidden=$('play').disabled=$('preview').disabled=!valid
 $('hudBtn').disabled=$('weatherBtn').disabled=$('info').disabled=$('focus').disabled=!valid
 $('tag').dataset.state=s.demo?'demo':s.pause&&s.pause!=='running'&&s.pause!=='unknown'?'paused':valid?'live':'waiting'
 $('linkLabel').textContent=s.demo?'DÉMO':s.pause==='active'?'PAUSE ACTIVE':['pause','sim'].includes(s.pause)?'MSFS · PAUSE':valid?'MSFS · DIRECT':'MSFS'
 $('routeBtn').disabled=!p&&!valid
 for(const k of ['live','demo'])$(k).classList.toggle('active',mode===k)
 if(!d){
  $('routeLegend').hidden=true
  if(idle)wake()
  if(onSheet()||view==='hud')choose('plane')
  if(fleetKey){fleetKey='';fsl?.dispose();fsl=null}
  write('modelTag','');write('modelState','En attente du vol')
  write('linkTitle',p?'PLAN CHARGÉ · '+describePlan(p):'CONNEXION À MSFS')
  write('advice',/0x|non visible/.test(s.status||'')?'En attente de la position. Laisse le vol et IFE Flight Map ouverts dans la même session Windows.':s.status||'En attente du simulateur.')
  write('debug',s.status||'Recherche en cours')
  write('timeLeft','—');return
 }
 const key=[s.demo,d[10],p?.flight,p?.from?.[0],p?.to?.[0]].join('/')
 if(flightKey!==key){flightKey=key;if(view==='map'&&!free)centerFlight()}
 if(onSheet())prepareWeather()
 const km=p?distance(d,p.to.slice(1)):null
 const min=km!==null&&d[3]>30?Math.round(60*km/(1.852*d[3])):null
 const elapsed=p&&firstRecorded?flown+6371*angle(firstRecorded,xyz(...p.from.slice(1))):flown
 write('clockSource',utcLabel(s)+' · '+(s.clock==='PC'?'heure du PC':s.clock))
 write('skyPhase',solarClass(s,d))
 $('routeLegend').hidden=view!=='route'||!!idle||styleMenu.value!=='gps'||!p
 const percent=100*elapsed/Math.max(1,elapsed+(km||0))
 document.body.style.setProperty('--percent',(p?limit(percent,0,100):0)+'%')
 document.body.toggleAttribute('data-no-plan',!p)
 write('progressText',p?fmt(limit(percent,0,100))+' %':'')
 const left=min===null?'—':Math.floor(min/60)+' h '+String(min%60).padStart(2,'0')
 const alt=fmt(d[2])+' ft',speed=fmt(d[3]*1.852)+' km/h',remain=km===null?'—':fmt(km)+' km'
 const model=classify(d[9],p?.type)
 const id=[p?.flight||'Vol libre',model,d[10]].filter(Boolean).join('   ·   ')
 write('ident',id);write('flt',p?.flight||d[10]||model)
 write('timeLabel',p?'Temps restant':'Altitude');write('timeLeft',p?left:alt)
 write('from',p?.from[0]||'VOL');write('to',p?.to[0]||'LIBRE');write('orig',$('from').textContent);write('dest',$('to').textContent)
 write('alt',alt);write('speed',speed);write('remain',remain)
 const parts=d[11],percentOf=a=>a?Math.round(limit(a.reduce((x,y)=>x+y,0)/a.length,0,1)*100)+' %':'—'
 const n1=parts?.[2]?.map(v=>v.toFixed(1)).join(' / ')
 const data=[['Temps restant',left],['Distance restante',remain],['Altitude',alt],['Vitesse sol',speed],['Mach',d[8].toFixed(3)],['Température',Math.round(d[7])+' °C'],['Cap vrai',String(Math.round(d[4])%360).padStart(3,'0')+'°'],['Train',percentOf(parts?.[0])],['Volets',percentOf(parts?.[1])],['Trace mesurée',fmt(flown)+' km'],['Heure UTC',utcLabel(s).slice(0,5)],['Lumière',solarClass(s,d)]]
 if(!$('infogrid').childElementCount)for(const [label] of data){
  const cell=document.createElement('div'),l=document.createElement('small')
  l.textContent=label;cell.append(l,document.createElement('b'));$('infogrid').append(cell)
 }
 data.forEach(([,v],i)=>$('infogrid').children[i].lastChild.textContent=v)
 loadFleet(s)
 write('details',[d[9],n1?'N1 '+n1+' %':'',d[0].toFixed(3)+'° / '+d[1].toFixed(3)+'°'].filter(Boolean).join('   ·   '))
}
async function poll(){
 try{
  const source=mode,s=await api('state',{track:historyCursor()})
  if(source!==mode)return
  mode=s.demo?'demo':'live'
  previous=current&&current.demo===s.demo&&current.data?.[10]===s.data?.[10]?current.data:null
  if(previous&&s.data&&(s.trail?.rows.some(r=>r[2])||distance(previous,s.data)>25))previous=null
  current=s;stamp=performance.now()
  acceptHistory(s)
  updateHud(s)
  if(host&&!$('settings').hidden&&stamp-lastRefresh>3000){lastRefresh=stamp;refreshClients()}
 }catch(e){
  if(e.message==='401'){sessionStorage.removeItem('token');location.reload();return}
  current=null;previous=null;updateHud({status:'Connexion au PC interrompue. Nouvelle tentative automatique.'})
 }finally{setTimeout(poll,document.hidden?2000:500)}
}
