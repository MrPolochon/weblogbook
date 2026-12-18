const nightURL='https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144897/BlackMarble_2016_01deg_gray.jpg'
let lightLayer=null
$('sunMode').value=saved('sunMode','auto')
$('cityLights').checked=saved('cityLights','1')==='1'
$('sunMode').onchange=()=>{save('sunMode',$('sunMode').value);lastEarth=''}
$('cityLights').onchange=()=>{save('cityLights',+$('cityLights').checked);lastEarth=''}
// NOAA fractional-year approximation. The local noon meridian moves west with UTC.
function solarVector(ms){
 const date=new Date(ms),year=date.getUTCFullYear(),jan=Date.UTC(year,0,1)
 const days=(Date.UTC(year+1,0,1)-jan)/86400000
 const hours=((ms%86400000+86400000)%86400000)/3600000
 const a=T*((ms-jan)/86400000-.5)/days
 const eq=229.18*(.000075+.001868*cos(a)-.032077*sin(a)-.014615*cos(2*a)-.040849*sin(2*a))
 const lat=.006918-.399912*cos(a)+.070257*sin(a)-.006758*cos(2*a)+.000907*sin(2*a)-.002697*cos(3*a)+.00148*sin(3*a)
 return geo(lat,(180-hours*15-eq/4)*R)
}
function solarClass(s,d){
 const elev=asin(limit(dot(solarVector(s.utc),xyz(d[0],d[1])),-1,1))/R
 return elev>0?'Jour':elev> -6?'Crépuscule':'Nuit'
}
function utcLabel(s){return new Date(s.utc).toISOString().slice(11,16)+' UTC'}
// Small deterministic radiance mask as a fallback when the satellite source is unavailable.
function localLights(surface){
 const g=surface.getContext('2d'),w=surface.width,h=surface.height
 g.fillStyle='#000';g.fillRect(0,0,w,h)
 const extra=[[37.34,-121.9],[36.17,-115.14],[32.72,-117.16],[33.45,-112.07],[39.74,-104.99],[32.78,-96.8],[29.76,-95.37],[44.98,-93.26],[33.75,-84.39],[42.33,-83.05],[43.65,-79.38],[45.42,-75.69],[38.91,-77.04],[42.36,-71.06],[39.95,-75.16],[30,-90],[27.95,-82.46],[23.12,-82.37],[18.47,-66.1],[19.43,-99.13],[25.68,-100.32],[14.63,-90.51],[9,-79.52],[10.49,-66.88],[-.18,-78.47],[-15.8,-47.86],[-8.05,-34.88],[-12.98,-38.5],[-30.04,-51.23],[-34.9,-56.16],[53.35,-6.26],[53.48,-2.24],[55.86,-4.25],[50.85,4.35],[52.37,4.9],[51.22,6.77],[50.11,8.68],[48.14,11.58],[47.38,8.54],[45.76,4.84],[43.3,5.37],[43.7,7.27],[41.39,2.17],[38.72,-9.14],[45.46,9.19],[40.85,14.27],[48.21,16.37],[50.08,14.43],[52.23,21.01],[55.68,12.57],[59.33,18.07],[60.17,24.94],[59.91,10.75],[55.75,37.62],[59.94,30.31],[50.45,30.52],[44.43,26.1],[37.98,23.73],[41.01,28.98],[33.57,-7.59],[36.75,3.06],[36.81,10.18],[6.52,3.38],[-4.33,15.31],[-26.2,28.04],[-29.86,31.02],[9.03,38.74],[32.09,34.78],[33.89,35.5],[24.71,46.68],[21.54,39.17],[25.29,51.53],[35.69,51.39],[33.31,44.36],[24.86,67.01],[31.52,74.36],[12.97,77.59],[13.08,80.27],[17.39,78.49],[22.57,88.36],[23.81,90.41],[22.54,114.06],[23.13,113.26],[30.57,104.07],[30.59,114.31],[29.56,106.55],[34.34,108.94],[25.03,121.56],[34.69,135.5],[35.18,136.91],[33.59,130.4],[43.06,141.35],[35.18,129.08],[21.03,105.85],[10.82,106.63],[3.14,101.69],[-7.25,112.75],[-8.65,115.22],[-34.93,138.6],[-43.53,172.64]]
 let seed=7717
 const rand=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
 function cluster(a,b,r){
  const x=(b+180)*w/360,y=(90-a)*h/180
  const glow=g.createRadialGradient(x,y,0,x,y,r)
  glow.addColorStop(0,'#fff');glow.addColorStop(.23,'#aaaaaa');glow.addColorStop(1,'#000')
  g.fillStyle=glow;g.fillRect(x-r,y-r,2*r,2*r)
  for(let j=0;j<r*5;j++){
   const t=rand()*T,k=rand()*r*1.35
   g.fillStyle='rgba(255,255,255,'+(.12+.64*rand())+')'
   g.fillRect(x+cos(t)*k,y+sin(t)*k*.67,1,1)
  }
 }
 g.globalCompositeOperation='lighter'
 for(const {v,name} of cities){
  const [a,b]=ll(v)
  cluster(a/R,b/R,abs(b/R)>130&&a<0&&abs(a/R)<24?1.15:name==='Honolulu'?2.2:5.6)
 }
 for(const p of extra)cluster(...p,4.3)
 g.globalCompositeOperation='source-over'
}
function makeLightLayer(gl,prog){
 const tex=gl.createTexture(),loc=n=>gl.getUniformLocation(prog,n)
 const sun=loc('sun'),override=loc('overrideLight'),citiesOn=loc('nightStrength')
 const width=gl.getParameter(gl.MAX_TEXTURE_SIZE)>=4096?4096:2048
 let ready=false,loading=false,real=false,disposed=false,retry=0
 function upload(img){
  const surface=document.createElement('canvas')
  surface.width=width;surface.height=width/2
  if(img)surface.getContext('2d').drawImage(img,0,0,width,width/2)
  else localLights(surface)
  gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,tex)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,gl.LUMINANCE,gl.UNSIGNED_BYTE,surface)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  gl.generateMipmap(gl.TEXTURE_2D);gl.uniform1i(loc('nightMap'),3)
  ready=true;lastEarth=''
 }
 async function load(){
  loading=true
  try{
   const r=await fetch(previewOnly?nightURL:'/sat/night',{headers:previewOnly?{}:{authorization:token},signal:timeoutSignal(15000),credentials:'omit',referrerPolicy:'no-referrer'})
   if(!r.ok)throw Error('Night atlas')
   const blob=await r.blob(),url=URL.createObjectURL(blob)
   try{
    const img=new Image();img.src=url;await img.decode()
    if(disposed||img.width!==3600||img.height!==1800)return
    upload(img);real=true
   }finally{URL.revokeObjectURL(url)}
  }catch{}finally{loading=false;retry=Date.now()+90000}
 }
 function update(){
  if(!ready)upload(null)
  const enabled=$('cityLights').checked,mode=$('sunMode').value
  if(!real&&!loading&&Date.now()>retry&&enabled&&mode!=='day'&&current?.data&&$('sat').checked)load()
  const source=real?'NASA Black Marble 2016':'Éclairage urbain simulé'
  write('lightSource',!enabled?'Lumières désactivées':loading?'Chargement des lumières…':source)
  gl.uniform3fv(sun,solarVector(current?.utc??Date.now()))
  gl.uniform1f(override,mode==='day'?1:mode==='night'?-1:0)
  gl.uniform1f(citiesOn,enabled?1:0)
 }
 return {update,dispose(){disposed=true;gl.deleteTexture(tex)}}
}
