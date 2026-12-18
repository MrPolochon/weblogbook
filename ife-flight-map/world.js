const canvas=$('globe'),ctx=canvas.getContext('2d'),sky=$('sky')
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const sum=(a,b,s=1)=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s]
const mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const unit=a=>mul(a,1/(hypot(...a)||1))
const geo=(lat,lon)=>[cos(lat)*sin(lon),sin(lat),cos(lat)*cos(lon)]
const xyz=(lat,lon)=>geo(lat*R,lon*R)
const ll=v=>[asin(limit(v[1],-1,1)),atan2(v[0],v[2])]
const angle=(a,b)=>Math.acos(limit(dot(a,b),-1,1))
const distance=(a,b)=>6371*angle(xyz(a[0],a[1]),xyz(b[0],b[1]))
const up=[0,1,0]
function rotate(p,n,t){return sum(sum(mul(p,cos(t)),cross(n,p),sin(t)),n,dot(n,p)*(1-cos(t)))}
function basis(c,b=0){
 const l=ll(c)[1],east=[cos(l),0,-sin(l)],north=cross(c,east)
 return {c,x:sum(mul(east,cos(b)),north,-sin(b)),y:sum(mul(north,cos(b)),east,sin(b))}
}
function along(a,b,t){
 const n=cross(a,b)
 if(hypot(...n)<1e-7)return dot(a,b)>0?a:rotate(a,basis(a).x,PI*t)
 return rotate(a,unit(n),angle(a,b)*t)
}
let w=0,h=0,ox=0,oy=0,f=0,cam=null
function camera(base,D,tilt,rise=0){
 const {c,x,y}=base,Y=sum(mul(y,cos(tilt)),c,sin(tilt)),Z=sum(mul(c,cos(tilt)),y,-sin(tilt))
 const eye=sum(mul(c,1+rise),Z,D)
 return {base,D,tilt,x,y:Y,z:Z,eye}
}
function project(v){
 const a=sum(v,cam.eye,-1),d=-dot(a,cam.z)
 if(d<=0||dot(v,cam.eye)<.9999998)return null
 return [ox+f*dot(a,cam.x)/d,oy-f*dot(a,cam.y)/d,d]
}
function ray(x,y,view=cam){
 if(!view)return null
 const dir=unit(sum(sum(mul(view.z,-1),view.x,(x-ox)/f),view.y,(oy-y)/f))
 const b=-dot(view.eye,dir),disc=b*b-dot(view.eye,view.eye)+1
 return b>0&&disc>=0?unit(sum(view.eye,dir,b-sqrt(disc))):null
}
// Split land crossing the date line at the texture seam, including the polar cap.
function splitCoasts(){
 const result=[]
 for(const src of coastlines){
  const path=[src[0],src[1]]
  for(let i=2;i<src.length;i+=2){
   let x=src[i],prev=path.at(-2)
   while(x-prev>18000)x-=36000
   while(x-prev< -18000)x+=36000
   path.push(x,src[i+1])
  }
  if(abs(path.at(-2)-path[0])>18000)path.push(path.at(-2),-9000,path[0],-9000)
  const xs=path.filter((x,i)=>i%2===0)
  result.push(path)
  for(const off of [-36000,36000]){
   if(Math.max(...xs)+off<=-18000||Math.min(...xs)+off>=18000)continue
   result.push(path.map((v,i)=>i%2?v:v+off))
  }
 }
 return result
}
const shore=splitCoasts()
function coastMap(){
 const tmp=document.createElement('canvas');tmp.width=4096;tmp.height=2048
 const g=tmp.getContext('2d')
 g.lineJoin='round';g.beginPath()
 for(const line of shore){
  g.moveTo((line[0]/100+180)*4096/360,(90-line[1]/100)*2048/180)
  for(let i=2;i<line.length;i+=2)g.lineTo((line[i]/100+180)*4096/360,(90-line[i+1]/100)*2048/180)
  g.closePath()
 }
 g.fillStyle='#000';g.fillRect(0,0,4096,2048)
 for(const [width,c] of [[15,'#002200'],[7,'#006600'],[3,'#00aa00']]){g.strokeStyle=c;g.lineWidth=width;g.stroke()}
 g.fillStyle='#ff0000';g.fill('evenodd')
 return tmp
}
function earthRenderer(){
 const gl=sky.getContext('webgl',{alpha:false,antialias:false,depth:false,powerPreference:'low-power'})
 if(!gl)throw Error('WebGL')
 const prog=gl.createProgram()
 function shader(type,text){
  const s=gl.createShader(type);gl.shaderSource(s,text);gl.compileShader(s)
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
  gl.attachShader(prog,s)
 }
 shader(gl.VERTEX_SHADER,'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}')
 shader(gl.FRAGMENT_SHADER,FRAGMENT)
 gl.linkProgram(prog)
 if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog))
 gl.useProgram(prog)
 const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf)
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
 const a=gl.getAttribLocation(prog,'p');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0)
 const loc=name=>gl.getUniformLocation(prog,name)
 const u=Object.fromEntries(['X','Y','Z','eye','res','center','f','cockpit'].map(k=>[k,loc(k)]))
 const land=gl.createTexture()
 gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,land)
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,coastMap())
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
 gl.generateMipmap(gl.TEXTURE_2D)
 gl.uniform1i(loc('land'),0)
 tiles=satelliteLayer(gl,prog)
 lightLayer=makeLightLayer(gl,prog)
 return ()=>{
  const scale=Math.min(devicePixelRatio||1,1.6,Math.sqrt(2000000/(w*h)))
  const W=Math.round(w*scale),H=Math.round(h*scale)
  if(sky.width!==W||sky.height!==H){sky.width=W;sky.height=H;gl.viewport(0,0,W,H)}
  gl.uniform3fv(u.X,cam.x);gl.uniform3fv(u.Y,cam.y);gl.uniform3fv(u.Z,cam.z);gl.uniform3fv(u.eye,cam.eye)
  gl.uniform2f(u.res,W,H);gl.uniform2f(u.center,ox*scale,(h-oy)*scale)
  gl.uniform1f(u.f,f*scale);gl.uniform1f(u.cockpit,shot?.hud||0);lightLayer.update()
  gl.drawArrays(gl.TRIANGLES,0,3)
 }
}
const FRAGMENT=`
precision highp float;
uniform vec3 X,Y,Z,eye;
uniform vec2 res,center;
uniform float f,cockpit;
uniform sampler2D land,atlas,pages,nightMap;
uniform vec3 sun;
uniform float overrideLight,nightStrength;
uniform vec4 tileRows;
uniform vec2 focusUV,atlasGrid;
vec4 mosaic(vec2 uv,float n,float band,vec4 base){
 if(n<.5)return base;
 vec2 dims=vec2(n*2.,n);
 vec2 local=vec2(fract(uv.x),clamp(uv.y,0.,.99999994))*dims;
 vec2 cell=floor(local);
 vec2 delta=cell-floor(focusUV*dims);
 delta.x=mod(delta.x+n,2.*n)-n;
 if(max(abs(delta.x+.5),abs(delta.y+.5))>7.5)return base;
 vec2 addr=(mod(cell,16.)+vec2(.5,band*16.+.5))/vec2(16.,64.);
 vec4 entry=texture2D(pages,addr);
 if(entry.b<.5)return base;
 // Ease the interpolation around source texel centres without sampling across tiles.
 vec2 texel=fract(local)*256.-.5;
 vec2 weight=fract(texel);
 texel=floor(texel)+mix(weight,weight*weight*(3.-2.*weight),.44);
 vec2 pos=(floor(entry.rg*255.+.5)+clamp((texel+.5)/256.,.5/256.,255.5/256.))/atlasGrid;
 vec3 photo=texture2D(atlas,pos).rgb;
 return vec4(mix(base.rgb,photo,entry.a),mix(base.a,1.,entry.a));
}
float hash(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
 q+=dot(q,q.yzx+19.19);return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 i=floor(p),a=fract(p);a=a*a*(3.-2.*a);
 return mix(mix(hash(i),hash(i+vec2(1,0)),a.x),mix(hash(i+vec2(0,1)),hash(i+1.),a.x),a.y);
}
float terrain(vec2 p){
 mat2 r=mat2(1.75,1.24,-1.24,1.75);
 float n=noise(p)*.48;p=r*p+2.4;n+=.27*noise(p);p=r*p;n+=.15*noise(p);p=r*p;return n+.1*noise(p);
}
void main(){
 vec2 px=gl_FragCoord.xy;
 vec3 dir=normalize(X*(px.x-center.x)+Y*(px.y-center.y)-Z*f);
 float b=-dot(eye,dir),disc=1.-dot(eye,eye)+b*b;
 float dist=sqrt(abs(disc));
 vec3 pt=normalize(eye+(b-dist)*dir);
 vec2 uv=vec2(.5+atan(pt.x,pt.z)/6.283185,.5-atan(pt.y,length(pt.xz))/3.141593);
 vec3 map=texture2D(land,uv).rgb;

 float rough=terrain(uv*vec2(170.,98.));
 float waves=terrain(uv*vec2(840.,2040.)+rough*4.);
 float ridges=abs(waves-.46);
 float depth=clamp(.29+(rough-.45)*.87+waves*.23-ridges*.39,0.,1.);
 float shelf=smoothstep(.01,.3,map.g);
 float close=1.-smoothstep(.12,1.1,length(eye)-1.);
 vec3 water=mix(vec3(.008,.075,.22),vec3(.025,.365,.72),depth);
 water+=vec3(.005,.19,.19)*shelf+vec3(.02,.26,.22)*map.g;
 float glint=pow(max(0.,dot(reflect(dir,pt),normalize(eye+Y*.51-X*.34))),23.);
 water+=vec3(.10,.18,.23)*glint*(.3+.78*waves);
 float arid=smoothstep(.06,.36,abs(pt.y))*(1.-smoothstep(.41,.63,abs(pt.y)))*smoothstep(.21,.69,rough);
 vec3 ground=mix(vec3(.034,.18,.15),vec3(.40,.54,.31),rough*.69+waves*.31);
 ground=mix(ground,vec3(.76,.60,.37),arid*.77);
 ground*=.82+.35*waves;
 ground=mix(ground,vec3(.86,.925,.98),smoothstep(.84,.99,abs(pt.y)+.1*(rough-.5)));
 vec3 color=mix(water,ground,map.r);
 // Decorative cloud bands, fixed to the globe and independent of the camera.
 vec2 q=pt.xz*vec2(18.,16.)+pt.y*vec2(7.,28.);
 float banks=terrain(q+rough*2.);
 float clouds=smoothstep(.55,.82,banks*.83+.16*waves+.065*rough);
 color=mix(color,vec3(.88,.945,1.),clouds*(.33-.08*close));
 vec4 image=mosaic(uv,tileRows.x,0.,vec4(color,0.));
 image=mosaic(uv,tileRows.y,1.,image);
 image=mosaic(uv,tileRows.z,2.,image);
 image=mosaic(uv,tileRows.w,3.,image);
 color=image.rgb;
 float lit=.85+.12*pt.y-.13*dot(pt,X)+.06*dot(pt,normalize(eye));
 color*=mix(lit,1.,image.a*.80);
 float elevation=mix(dot(sun,pt),overrideLight,abs(overrideLight));
 float day=smoothstep(-.15,.14,elevation);
 float twilight=1.-smoothstep(.0,.21,abs(elevation+.016));
 float light=texture2D(nightMap,uv).r;
 float intensity=smoothstep(.018,.65,light)*nightStrength;
 float street=noise(uv*vec2(49000.,24500.));
 float luma=dot(color,vec3(.25,.62,.13));
 vec3 night=vec3(.009,.033,.095)+luma*vec3(.10,.16,.27)+color*vec3(.045,.065,.095);
 vec3 warmth=mix(vec3(1.,.38,.074),vec3(1.,.86,.55),intensity);
 night+=warmth*intensity*mix(1.12,.35+street*1.42,close);
 color=mix(night,color*(.74+.26*smoothstep(-.08,.5,elevation)),day);
 color+=vec3(.24,.069,.014)*twilight*(.32+luma);
 float rim=pow(1.-clamp(dist,0.,1.),4.);
 vec3 glow=mix(vec3(.045,.13,.38),vec3(.23,.65,1.),day);
 glow=mix(glow,vec3(1.,.43,.18),twilight*.75);
 color=mix(color,glow,.63*rim)+vec3(.33,.42,.47)*pow(rim,5.)*(.19+.81*day);
 float height=max(.002,length(eye)-1.);
 float edge=max(0.,dot(eye,eye)-1.-b*abs(b))/min(1.,height);
 vec3 space=mix(vec3(.004,.026,.083),vec3(.014,.064,.155),1.-px.y/res.y);
 float stars=hash(floor(px));space+=smoothstep(.99905,1.,stars)*.65*(1.-close);
 space+=glow*(.68*exp(-edge*21.)+.18*exp(-edge*3.));
 float haze=exp(-edge*.73)*close*(.12+.88*day);
 space+=vec3(.09,.21,.37)*haze;
 if(b<0.||disc<0.)color=space;
 if(cockpit>.0){
  vec3 localUp=normalize(eye);
  float h=dot(dir,localUp);
  float daylight=smoothstep(-.14,.22,mix(dot(sun,localUp),overrideLight,abs(overrideLight)));
  float dusk=1.-smoothstep(.01,.24,abs(mix(dot(sun,localUp),overrideLight,abs(overrideLight))));
  vec3 mist=mix(vec3(.02,.065,.105),vec3(.42,.60,.72),daylight);
  mist+=vec3(.32,.14,.04)*dusk;
  vec3 high=mix(vec3(.002,.013,.030),vec3(.025,.14,.29),daylight);
  vec3 air=mix(mist,high,smoothstep(-.07,.32,h));
  if(b<0.||disc<0.)color=mix(color,air,cockpit);
  else color=mix(color,mix(color*.68,mist,.67*exp(-dist*10.)),cockpit);
 }
 color+=(hash(px)-.5)*.008;
 gl_FragColor=vec4(color,1.);
}`
sky.addEventListener('webglcontextlost',event=>{event.preventDefault();tiles?.dispose();tiles=null;lightLayer?.dispose();lightLayer=null})
sky.addEventListener('webglcontextrestored',()=>{lastEarth='';setupWorld()})
function setupWorld(){
 try{drawEarth=earthRenderer()}
 catch(e){
  $('satStatus').textContent='WebGL indisponible · carte simplifiée'
  $('sat').disabled=true
  console.warn(e);$('renderNote').textContent='WebGL indisponible · carte simplifiée'
  drawEarth=()=>{
   const c=sky.getContext('2d')
   if(!c)return
   if(sky.width!==w||sky.height!==h){sky.width=w;sky.height=h}
   c.fillStyle='#00102b';c.fillRect(0,0,w,h)
   c.fillStyle='#06599b';c.beginPath();c.arc(ox,oy,f/sqrt(cam.D*(2+cam.D)),0,T);c.fill()
   c.fillStyle='#318c97'
   for(const line of shore){
    c.beginPath();let ok=false
    for(let i=0;i<line.length;i+=2){
     const p=project(xyz(line[i+1]/100,line[i]/100));if(!p){ok=false;continue}
     if(ok)c.lineTo(...p);else c.moveTo(...p);ok=true
    }
    c.fill()
   }
  }
 }
}
setupWorld()
const cityLocations=[
 ['Papeete',-17.54,-149.57],['Los Angeles',34.05,-118.24],['Honolulu',21.31,-157.86],
 ['Auckland',-36.85,174.76],['Sydney',-33.87,151.21],['Tokyo',35.68,139.69],['Paris',48.86,2.35],
 ['New York',40.71,-74.01],['Londres',51.51,-.13],['Singapour',1.29,103.85],['Dubaï',25.2,55.27],
 ['San Francisco',37.77,-122.42],['Vancouver',49.28,-123.12],['Seattle',47.61,-122.33],
 ['Mexico',19.43,-99.13],['Chicago',41.88,-87.63],['Miami',25.76,-80.19],['Montréal',45.5,-73.57],
 ['Lima',-12.05,-77.04],['Santiago',-33.45,-70.67],['Buenos Aires',-34.6,-58.38],['São Paulo',-23.55,-46.63],
 ['Rio de Janeiro',-22.91,-43.17],['Bogotá',4.71,-74.07],['Reykjavík',64.15,-21.94],['Madrid',40.42,-3.7],
 ['Rome',41.9,12.5],['Berlin',52.52,13.4],['Dakar',14.72,-17.47],['Le Cap',-33.92,18.42],
 ['Le Caire',30.04,31.24],['Nairobi',-1.29,36.82],['Mumbai',19.08,72.88],['Delhi',28.61,77.21],
 ['Bangkok',13.76,100.5],['Pékin',39.9,116.41],['Hong Kong',22.32,114.17],['Shanghai',31.23,121.47],
 ['Séoul',37.57,126.98],['Manille',14.6,120.98],['Jakarta',-6.21,106.85],['Perth',-31.95,115.86],
 ['Melbourne',-37.81,144.96],['Brisbane',-27.47,153.03],['Wellington',-41.29,174.78],
 ['Nouméa',-22.28,166.46],['Suva',-18.14,178.44],['Apia',-13.83,-171.75],['Hilo',19.72,-155.09],
 ['Nuku Hiva',-8.87,-140.1],['Rangiroa',-14.95,-147.66],['Bora Bora',-16.5,-151.74],
 ['Ahe',-14.49,-146.3],['Hao',-18.1,-140.95],['Moorea',-17.54,-149.83],['Raiatea',-16.82,-151.44]
]
const cities=cityLocations.map(([name,a,b])=>({name,v:xyz(a,b)}))
function drawLabels(c,ends){
 const blocked=[]
 const block=(v,r,h)=>{const p=project(v);if(p)blocked.push([p[0]-r,p[1]-h,p[0]+r,p[1]+h])}
 if(ends)for(const v of ends)block(v,61,56)
 if(current?.data)block(c,w*.035+shot.size*Math.min(w,h)*.49,shot.size*Math.min(w,h)*.52)
 ctx.save();ctx.textBaseline='middle';ctx.font='500 '+(w<=600?11:13)+'px Segoe UI, sans-serif'
 ctx.shadowBlur=4;ctx.shadowColor='#00142e';ctx.lineWidth=3;ctx.lineJoin='round'
 for(const {name,v} of cities){
  const p=project(v)
  if(!p)continue
  const [x,y]=p,right=x+ctx.measureText(name).width+13
  if(x<(idle||w<=600?12:73)||right>w-(idle?10:59)||y<72||y>h-(w<=600?204:125))continue
  if(blocked.some(([a,b,d,e])=>x-10<d&&right>a&&y-13<e&&y+13>b))continue
  const alpha=limit((dot(v,cam.eye)-1)/cam.D*4,0,1)
  if(alpha<.05)continue
  blocked.push([x-11,y-15,right+10,y+15])
  ctx.globalAlpha=alpha*.88
  ctx.strokeStyle='#06213b95';ctx.fillStyle='#e9f9ff'
  ctx.beginPath();ctx.arc(x,y,2,0,T);ctx.stroke();ctx.fill()
  ctx.strokeText(name,x+8,y);ctx.fillText(name,x+8,y)
 }
 ctx.restore()
}
