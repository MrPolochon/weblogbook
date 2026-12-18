const $=id=>document.getElementById(id)
let token=location.hash.slice(1)||sessionStorage.token,mode='demo',current,previous,stamp=0
if(location.protocol!=='file:')history.replaceState(null,'','/')
async function api(path,headers={}){
 let r
 try{r=await fetch('/'+path,{headers:{authorization:token,...headers},signal:timeoutSignal((path==='brief'||path==='weather')?22000:12000)})}
 catch{throw Object.assign(Error('Le serveur local ne répond pas.'),{retry:path==='brief'})}
 if(!r.ok){
  const info=await r.json().catch(()=>null)
  throw Object.assign(Error(info?.error||String(r.status)),{code:r.status,retry:info?.retry})
 }
 return r.json()
}
$('join').onclick=async()=>{
 try{token=await api('join',{pin:$('pin').value});begin()}
 catch(e){$('error').textContent=e.message==='429'?'Réessaie dans une minute.':'Code incorrect ou Host inaccessible.'}
}
const describePlan=p=>p.flight+' · '+p.from[0]+' → '+p.to[0]
function ofpFields(data){
 const get=(section,key)=>data?.[section]?.[key]
 const airport=a=>({icao_code:get(a,'icao_code'),pos_lat:get(a,'pos_lat'),pos_long:get(a,'pos_long')})
 const fixes=[].concat(data?.navlog?.fix||[]).filter(f=>f&&typeof f.ident==='string')
 const fix=fixes.map(f=>({ident:f.ident,pos_lat:f.pos_lat,pos_long:f.pos_long}))
 return {navlog:{fix},origin:airport('origin'),destination:airport('destination'),
  general:{icao_airline:get('general','icao_airline'),flight_number:get('general','flight_number'),callsign:get('general','callsign'),icao_aircraft:get('general','icao_aircraft')},
  aircraft:{icaocode:get('aircraft','icaocode'),reg:get('aircraft','reg')}}
}
function parsePlanText(txt){
 txt=txt.trim()
 if(txt.startsWith('{'))return ofpFields(JSON.parse(txt))
 if(!txt.startsWith('<')||/<!DOCTYPE|<!ENTITY/i.test(txt))throw Error('Utilise un plan de vol SimBrief JSON ou XML.')
 const xml=new DOMParser().parseFromString(txt,'application/xml')
 if(xml.querySelector('parsererror'))throw Error('Le fichier XML est illisible.')
 const sections={}
 for(const [name,fields] of Object.entries(ofpFields({}))){
  const block=xml.getElementsByTagName(name)[0]
  sections[name]={}
  for(const key in fields){
   const value=block?.getElementsByTagName(key)[0]?.textContent?.trim()
   if(value)sections[name][key]=value
  }
 }
 sections.navlog={fix:Array.from(xml.querySelectorAll('navlog fix'),f=>
  Object.fromEntries(['ident','pos_lat','pos_long'].map(k=>[k,f.querySelector(k)?.textContent.trim()])))}
 return sections
}
async function saveOfp(obj){
 const body=JSON.stringify(obj)
 if(new Blob([body]).size>524288)throw Error('Le plan de vol dépasse 512 Kio.')
 const r=await fetch('/ofp',{method:'POST',headers:{authorization:token,'content-type':'application/json'},body,signal:timeoutSignal(14000)})
 const result=await r.json()
 if(!r.ok)throw Error(result?.error||'Import du plan impossible.')
 return result
}
async function loadOfp(operation){
 if($('load').disabled)return
 $('load').disabled=$('briefFile').disabled=true
 $('result').textContent='Lecture du plan de vol…'
 try{
  const p=await operation()
  mode='live';$('result').textContent='Plan chargé · '+describePlan(p)
 }catch(e){
  $('result').textContent=e instanceof SyntaxError?'Fichier JSON illisible.':e.message==='401'?'Session expirée. Rouvre la page du pilote.':e.message
 }finally{$('load').disabled=$('briefFile').disabled=false}
}
$('pilot').oninput=()=>{$('direct').hidden=true}
$('pilot').onkeydown=e=>{if(e.key==='Enter')$('load').click()}
$('load').onclick=()=>loadOfp(async()=>{
 const pilot=$('pilot').value.trim()
 if(!/^[0-9]{1,12}$/.test(pilot))throw Error('Le Pilot ID doit contenir uniquement des chiffres.')
 const url='https://www.simbrief.com/api/xml.fetcher.php?userid='+pilot+'&json=1'
 $('direct').href=url;$('direct').hidden=false
 try{return await api('brief',{pilot})}
 catch(e){
  if(!portable||e.code===400||e.code===401||e.code===403||e.code===422||!e.retry)throw e
  $('result').textContent='Essai depuis le navigateur…'
  let response
  try{response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:timeoutSignal(12000)})}
  catch{throw Error(e.message+' Tu peux aussi enregistrer le plan depuis le lien SimBrief puis ouvrir ce fichier ici.')}
  if(response.status===400)throw Error('Vérifie ton Pilot ID et génère un plan dans SimBrief.')
  if(!response.ok)throw Error('SimBrief a répondu avec le code HTTP '+response.status+'.')
  return saveOfp(parsePlanText(await response.text()))
 }
})
$('briefFile').onchange=async e=>{
 const file=e.target.files[0]
 if(!file)return
 await loadOfp(async()=>{
  if(file.size>16000000)throw Error('Le fichier doit faire moins de 16 Mo.')
  return saveOfp(parsePlanText(await file.text()))
 })
 e.target.value=''
}
function classify(title,planned){
 const code=(title||'').toUpperCase().replace(/[^A-Z0-9]/g,'')
 if(/BA789|B78[089X]|Boeing787/i.test(code))return 'B787'
 const m=code.match(/A(318|319|320|321|330|340|350|380)|(?:BOEING|B)?(737|747|757|767|777|787)/)
 return m?(m[1]?'A'+m[1]:'B'+m[2]):planned||'JET'
}
let renderer
try{renderer=aircraftRenderer()}catch(error){
 console.warn(error);$('renderNote').textContent='WebGL indisponible · affichage simplifié'
}
function animation(data,prev,t){
 const blend=(i,j,fallback=0)=>{
  const x=data[11]?.[i]?.[j]??fallback,y=prev?.[11]?.[i]?.[j]??x
  return y+(x-y)*t
 }
 const gear=[0,1,2].map(i=>limit(blend(0,i),0,1))
 const flaps=[0,1].map(i=>limit(blend(1,i),0,1))
 const n1=[blend(2,0),blend(2,1),blend(4,0,blend(2,0)),blend(4,1,blend(2,1))]
 const ctrl=[0,1,2,3].map(i=>limit(blend(5,i),-.85,.85))
 const lights=[0,1,2,3].map(i=>data[11]?.[3]?.[i]>0)
 return {gear,flaps,n1,lights,ctrl,spoilers:limit(blend(6,0),0,1)}
}

