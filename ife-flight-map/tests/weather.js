const expect=(v,m)=>{if(!v)throw Error(m)}
const original=window.fetch,now=Math.floor(Date.now()/1000)
let calls=0
window.fetch=async(url,options)=>{
 calls++
 const u=new URL(url)
 expect(u.hostname==='api.open-meteo.com'&&!options.headers&&options.credentials==='omit','private request')
 const lat=u.searchParams.get('latitude').split(',').map(Number)
 expect(lat.length===6&&lat[0]===-17.55&&lat[1]===33.94,'coordinates')
 return {ok:true,json:async()=>[0,2,3,61,71,95].map((weather_code,i)=>({current:{temperature_2m:29-i,weather_code,is_day:i%2,time:now,wind_speed_10m:20}}))}
}
choose('info')
await weatherJob
choose('weather')
const g=$('wxGrid')
expect(g.childElementCount===6&&calls===1,'six locations + cache')
expect(g.children[0].textContent.includes('NTAA')&&g.children[1].textContent.includes('KLAX'),'both airports')
expect(g.textContent.includes('29°C')&&g.textContent.includes('Orage')&&g.textContent.includes('20 km/h'),'weather details')
expect(new Set(weatherStops([-17.6,-149.6],current.plan).map(x=>x.name)).size===6,'no city duplicate')
expect(weatherStops([0,179],null).length===6,'free flight')
window.fetch=async()=>({ok:true,json:async()=>[{current:{temperature_2m:0,weather_code:0,time:now}},{current:{temperature_2m:8,time:now-7200}}]})
await prepareWeather(true)
expect(g.children[0].textContent.includes('0°C')&&g.children[1].textContent.includes('Indisponible')&&$('wxTime').textContent.includes('partielles'),'partial and stale')
window.fetch=async()=>{throw Error('offline')}
await prepareWeather(true)
expect(g.childElementCount===6&&!$('wxRetry').hidden&&$('wxTime').textContent.includes('indisponible')&&!g.textContent.includes('°C'),'offline')
window.fetch=original
document.title='PASS weather'
