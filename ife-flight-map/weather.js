// Fixed city catalogue. Only the six selected locations are sent to Open-Meteo.
const weatherCities=[
 ...cityLocations.slice(0,cityLocations.findIndex(c=>c[0]==='Nuku Hiva')),
 ['San Diego',32.72,-117.16],['Las Vegas',36.17,-115.14],['Phoenix',33.45,-112.07],['Portland',45.52,-122.68],
 ['Denver',39.74,-104.99],['Dallas',32.78,-96.8],['Houston',29.76,-95.37],['Atlanta',33.75,-84.39],
 ['Toronto',43.65,-79.38],['Calgary',51.05,-114.07],['Boston',42.36,-71.06],['Washington',38.91,-77.04],
 ['Anchorage',61.22,-149.9],['Guadalajara',20.67,-103.35],['Panama',8.98,-79.52],['La Havane',23.11,-82.37],
 ['Quito',-.18,-78.47],['Caracas',10.48,-66.9],['Brasilia',-15.79,-47.88],['Manaus',-3.12,-60.02],
 ['Lyon',45.76,4.84],['Nice',43.7,7.26],['Marseille',43.3,5.37],['Toulouse',43.6,1.44],['Bordeaux',44.84,-.58],
 ['Nantes',47.22,-1.55],['Lille',50.63,3.06],['Strasbourg',48.58,7.75],['Barcelone',41.39,2.17],
 ['Lisbonne',38.72,-9.14],['Bilbao',43.26,-2.93],['Bruxelles',50.85,4.35],['Amsterdam',52.37,4.9],
 ['Dublin',53.35,-6.26],['Manchester',53.48,-2.24],['Édimbourg',55.95,-3.19],['Francfort',50.11,8.68],
 ['Munich',48.14,11.58],['Zurich',47.38,8.54],['Genève',46.2,6.14],['Milan',45.46,9.19],
 ['Vienne',48.21,16.37],['Varsovie',52.23,21.01],['Prague',50.08,14.44],['Athènes',37.98,23.73],
 ['Copenhague',55.68,12.57],['Oslo',59.91,10.75],['Helsinki',60.17,24.94],['Stockholm',59.33,18.07],
 ['Moscou',55.76,37.62],['Istanbul',41.01,28.98],['Doha',25.29,51.53],['Riyad',24.71,46.68],
 ['Casablanca',33.57,-7.59],['Alger',36.75,3.06],['Tunis',36.81,10.18],['Lagos',6.52,3.38],
 ['Accra',5.6,-.19],['Johannesburg',-26.2,28.05],['Addis-Abeba',9.03,38.74],['Kinshasa',-4.32,15.31],
 ['Le Port',-20.94,55.29],['Antananarivo',-18.88,47.51],['Port-Louis',-20.16,57.5],
 ['Karachi',24.86,67.01],['Dacca',23.81,90.41],['Colombo',6.93,79.86],['Hanoï',21.03,105.85],
 ['Kuala Lumpur',3.14,101.69],['Taipei',25.03,121.56],['Osaka',34.69,135.5],['Sapporo',43.06,141.35],
 ['Canton',23.13,113.26],['Chengdu',30.57,104.07],['Hô Chi Minh-Ville',10.82,106.63],
 ['Adélaïde',-34.93,138.6],['Darwin',-12.46,130.84],['Cairns',-16.92,145.77],['Christchurch',-43.53,172.64],
 ['Port Moresby',-9.44,147.18],['Port-Vila',-17.73,168.32],['Nukuʻalofa',-21.14,-175.2]
]
function weatherStops(d,plan){
 const nearby=weatherCities.map(([name,...pos])=>({name,pos,km:distance(d,pos)})).sort((a,b)=>a.km-b.km)
 const stops=[],used=new Set()
 for(const [place,label] of [[plan?.from,'Départ'],[plan?.to,'Arrivée']]){
  if(!place)continue
  const [code,...pos]=place
  const match=nearby.reduce((a,b)=>distance(a.pos,pos)<distance(b.pos,pos)?a:b)
  const city=distance(match.pos,pos)<60?match.name:null
  if(city)used.add(city)
  stops.push({name:city||code,pos,label:label+(city?' · '+code:''),airport:true})
 }
 for(const c of nearby){
  if(used.has(c.name))continue
  stops.push({...c,label:fmt(c.km)+' km'})
  if(stops.length===6)break
 }
 return stops
}
function weatherCondition(code,day){
 if(code===0)return [day?'Ciel dégagé':'Nuit claire',day?'sun':'moon']
 if(code===1||code===2)return [code===1?'Peu nuageux':'Éclaircies',day?'part':'night']
 if(code===3)return ['Couvert','cloud']
 if([45,48].includes(code))return ['Brouillard','fog']
 if([51,53,55].includes(code))return ['Bruine','rain']
 if([56,57,66,67].includes(code))return ['Pluie verglaçante','rain']
 if([61,63,65].includes(code))return [code===65?'Forte pluie':'Pluie','rain']
 if([71,73,75,77,85,86].includes(code))return ['Neige','snow']
 if([80,81,82].includes(code))return ['Averses','rain']
 if([95,96,99].includes(code))return ['Orage','storm']
 return ['Indisponible','unknown']
}
function weatherIcon(kind){
 const sun='<g stroke="#ffdc84"><circle cx="20" cy="18" r="7" fill="#ffce63"/><path d="M20 5v2m0 22v2M7 18h2m22 0h2M11 9l1.5 1.5m15 15L29 27M11 27l1.5-1.5m15-15L29 9"/></g>'
 const moon='<path d="M23 6a12 12 0 1 0 10 18A13 13 0 0 1 23 6Z" fill="#fff1c5" stroke="#fff1c5"/>'
 const cloud='<path d="M10 27a6 6 0 1 1 0-12 10 10 0 0 1 19 1 5.5 5.5 0 0 1 0 11Z" fill="#b9ddfb" stroke="#dcf4ff"/>'
 const extra={rain:'<path d="M13 31l-2 4m10-4-2 4m10-4-2 4"/>',fog:'<path d="M7 31h19m-12 4h18"/>',snow:'<path d="M10 32h.1m9 3h.1m9-3h.1" stroke-width="4"/>',storm:'<path d="M21 21l-7 10h6l-2 6 9-11h-7l3-5Z" fill="#ffce63" stroke="#ffce63"/>'}
 const icon=kind==='unknown'?'':kind==='sun'?sun:kind==='moon'?moon:
  (kind==='part'||kind==='night'?'<g transform="translate(11,-1) scale(.75)">'+(kind==='part'?sun:moon)+'</g><g transform="translate(-1,5)">'+cloud+'</g>':cloud+(extra[kind]||''))
 return '<svg aria-hidden="true" viewBox="0 0 40 40">'+icon+'</svg>'
}
let weatherBatch=null,weatherJob=null
function renderWeather(batch){
 if(batch!==weatherBatch)return
 const grid=$('wxGrid'),count=batch.rows.filter(Boolean).length
 grid.replaceChildren()
 batch.stops.forEach((stop,i)=>{
  const row=batch.rows[i],card=document.createElement('article')
  const [label,kind]=row?weatherCondition(row.weather_code,row.is_day):[batch.loading?'Chargement…':'Indisponible','unknown']
  // Only static markup and local icons. Airport identifiers and data are text.
  card.innerHTML='<div><small></small><b></b></div>'+weatherIcon(kind)+'<strong></strong><span></span><em></em>'
  if(stop.airport)card.className='endpoint'
  card.querySelector('small').textContent=stop.label
  card.querySelector('b').textContent=stop.name
  card.querySelector('strong').textContent=row?fmt(row.temperature_2m)+'°C':'—'
  card.querySelector('span').textContent=label
  card.querySelector('em').textContent=row&&Number.isFinite(row.wind_speed_10m)?'Vent '+fmt(row.wind_speed_10m)+' km/h':''
  grid.append(card)
 })
 const time=count?new Date(Math.min(...batch.rows.filter(Boolean).map(r=>r.time))*1000).toISOString().slice(11,16)+' UTC':''
 write('wxTime',batch.loading?'Actualisation…':count?(count<6?'Données partielles · ':'')+time:'Météo indisponible')
 $('wxRetry').hidden=batch.loading||count===6||!!idle
}
function prepareWeather(force=false,opening=false){
 const {plan,data}=current||{}
 if(!data)return
 const key=JSON.stringify([plan?.from,plan?.to]),now=Date.now()
 if(weatherBatch?.key===key){
  if(!weatherBatch.loading&&view==='weather'&&now-(weatherBatch.lastDistance||0)>5000){
   weatherBatch.lastDistance=now
   weatherBatch.stops.forEach((s,i)=>{
    if(!s.airport){
     s.label=fmt(distance(data,s.pos))+' km'
     $('wxGrid').children[i].querySelector('small').textContent=s.label
    }
   })
  }
  if(opening&&!weatherBatch.loading){
   const next=weatherStops(data,plan)
   if(next.every((v,i)=>v.name===weatherBatch.stops[i].name)){
    weatherBatch.stops=next;renderWeather(weatherBatch)
   }else if(now-weatherBatch.at>=60000)force=true
  }
  if(weatherBatch.loading)return weatherJob
  if(!force&&now-weatherBatch.at<(weatherBatch.rows.filter(Boolean).length===6?900000:120000))return weatherJob
 }
 const batch=weatherBatch={key,at:now,stops:weatherStops(data,plan),rows:[],loading:true}
 renderWeather(batch)
 weatherJob=(async()=>{
  try{
   const coords=i=>batch.stops.map(s=>s.pos[i].toFixed(4)).join(',')
   const url='https://api.open-meteo.com/v1/forecast?latitude='+coords(0)+'&longitude='+coords(1)+'&current=temperature_2m,weather_code,wind_speed_10m,is_day&wind_speed_unit=kmh&timezone=GMT&timeformat=unixtime'
   let results
   if(!previewOnly)results=await api('weather',{latitudes:coords(0),longitudes:coords(1)})
   else{
    const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:timeoutSignal(8500)})
    if(!res.ok)throw Error()
    results=await res.json()
   }
   if(!Array.isArray(results))throw Error()
   batch.rows=batch.stops.map((_,i)=>{
    const row=results[i]?.current
    return Number.isFinite(row?.temperature_2m)&&Number.isFinite(row.time)&&Math.abs(Date.now()-1000*row.time)<5400000?row:null
   })
  }catch{batch.rows=[]}
  finally{batch.loading=false;renderWeather(batch)}
 })()
 return weatherJob
}
$('wxRetry').onclick=()=>prepareWeather(true)
