// SkyView local aircraft renderer. Coordinates: +Z nose, +X port, +Y up.
// All geometry is generated locally. No simulator assets are read or sent.
function aircraftRenderer(){
 const surface=document.createElement('canvas')
 const gl=surface.getContext('webgl',{antialias:true,alpha:true,premultipliedAlpha:true})
 if(!gl)throw Error('WebGL indisponible')
 const program=gl.createProgram()
 function shader(type,src){
  const part=gl.createShader(type)
  gl.shaderSource(part,src);gl.compileShader(part)
  if(!gl.getShaderParameter(part,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(part))
  gl.attachShader(program,part)
 }
 shader(gl.VERTEX_SHADER,`
 attribute vec3 point,normal,paint;
 attribute float material;
 uniform mat3 view,part;
 uniform vec3 pivot;
 uniform float lens;
 varying vec3 n,c,pos,v;
 varying float mat;
 void main(){
   vec3 q=view*(part*(point-pivot)+pivot);
   n=view*part*normal;c=paint;mat=material;pos=point;
   v=vec3(0.,0.,41.)-q;
   gl_Position=vec4(q.xy*lens,-q.z*1.8,41.-q.z);
 }`)
 shader(gl.FRAGMENT_SHADER,`
 precision highp float;
 varying vec3 n,c,pos,v;
 varying float mat;
 uniform float wide;
 void main(){
   vec3 N=normalize(n),V=normalize(v),base=c;
   if(dot(N,V)<0.)N=-N;
   float gloss=.14;
   if(mat>.5 && mat<1.5){
     float y=pos.y/wide,z=pos.z,x=abs(pos.x)/wide;
     float curve=y+.14*sin(z*.44)-.5*smoothstep(4.,9.,-z);
     if(curve<-.34)base=vec3(.06,.18,.32);
     if(abs(curve+.31)<.034)base=vec3(.06,.74,.78);
     if(abs(curve+.215)<.013)base=vec3(.99,.73,.27);
     // Passenger windows and cabin door edging, in object space.
     if(abs(z)<6.85 && x>.74){
       float door=min(abs(abs(z)-6.23),abs(abs(z)-1.83));
       if(door<.185){
          vec2 q=abs(vec2(door,y-.07))-vec2(.113,.41);
          float d=length(max(q,0.))+min(max(q.x,q.y),0.);
          if(abs(d-.045)<.012)base=vec3(.25,.37,.46);
          if(length(vec2(door,y-.24))<.045)base=vec3(.05,.18,.25);
       }else{
          vec2 w=vec2((fract(z*3.5+.5)-.5)*.285,y-.18);
          float d=length(w*vec2(1.,.76));
          if(d<.069)base=vec3(.46,.6,.68);
          if(d<.056){base=vec3(.025,.095,.15);gloss=.65;}
       }
     }
     // Swept windscreen and side panes.
     float pane=y-.35+.19*(z-9.);
     if(z>7.94 && z<9.47 && abs(pane)<.14 && x>.038 && abs(z-8.64)>.035 && abs(z-9.17)>.029){
       base=vec3(.018,.075,.145);gloss=.8;
     }
   }
   if(mat>1.5 && mat<2.5)gloss=.65;
   if(mat>2.5 && mat<3.5){
     float band=pos.y+.62*pos.z+3.92;
     if(abs(band)<.31)base=vec3(.04,.78,.79);
     if(abs(band-.43)<.061)base=vec3(1.,.75,.31);
   }
   if(mat>3.5){gl_FragColor=vec4(c,1.);return;}
   vec3 sun=normalize(vec3(-.55,.84,.42));
   float light=max(0.,dot(sun,N));
   float shine=pow(max(0.,dot(reflect(-sun,N),V)),55.);
   float rim=pow(1.-max(dot(N,V),0.),3.);
   vec3 ambient=mix(vec3(.36,.47,.64),vec3(.72,.84,.98),N.y*.5+.5);
   vec3 color=base*(ambient+vec3(.61,.55,.48)*light)+gloss*shine+rim*vec3(.14,.23,.34);
   gl_FragColor=vec4(color,1.);
 }`)
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL)
 const uniform=k=>gl.getUniformLocation(program,k)
 const U=Object.fromEntries(['view','part','pivot','lens','wide'].map(k=>[k,uniform(k)]))
 const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
 for(const [key,count,start] of [['point',3,0],['normal',3,3],['paint',3,6],['material',1,9]]){
  const loc=gl.getAttribLocation(program,key)
  gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,count,gl.FLOAT,false,40,start*4)
 }
 const {sin,cos,PI}=Math,rad=PI/180
 const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
 const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
 const norm=a=>a.map(x=>x/(Math.hypot(...a)||1))
 const sub=(a,b)=>a.map((x,i)=>x-b[i])
 const id=[1,0,0,0,1,0,0,0,1],zero=[0,0,0]
 function rot(axis,angle){
  const [x,y,z]=norm(axis),s=sin(angle),c=cos(angle),d=1-c
  return [c+x*x*d,y*x*d+z*s,z*x*d-y*s,x*y*d-z*s,c+y*y*d,z*y*d+x*s,x*z*d+y*s,y*z*d-x*s,c+z*z*d]
 }
 const vec=(m,[x,y,z])=>[0,1,2].map(i=>m[i]*x+m[3+i]*y+m[6+i]*z)
 const mul=(a,b)=>[...vec(a,b.slice(0,3)),...vec(a,b.slice(3,6)),...vec(a,b.slice(6))]
 const X=[1,0,0],Y=[0,1,0],Z=[0,0,1]
 const white=[.92,.955,.98],wing=[.69,.76,.83],edge=[.46,.53,.6],metal=[.58,.65,.69],blue=[.036,.14,.29],teal=[.04,.74,.74],black=[.028,.043,.06],hub=[.2,.26,.31]
 let vertices,groups=[],key='',body=1,engineCount,lights=[]
 function group(move,build){
  const start=vertices.length/10
  build()
  groups.push({start,count:vertices.length/10-start,move})
 }
 function tri(a,b,c,color,mat=0,na,nb,nc){
  if(!na)na=nb=nc=norm(cross(sub(b,a),sub(c,a)))
  vertices.push(...a,...na,...color,mat,...b,...nb,...color,mat,...c,...nc,...color,mat)
 }
 function quad(a,b,c,d,color,mat=0){
  tri(a,b,c,color,mat);tri(a,c,d,color,mat)
 }
 // Rings [longitudinal position, radius, vertical offset]. Smooth normals
 // are computed from the longitudinal profile, including the upswept tail.
 function tube(x,y,rings,color,mat=0,sides=32,across=false){
  const ring=rings.map(([z,r,lift=0],j)=>{
   const prev=rings[Math.max(j-1,0)],next=rings[Math.min(j+1,rings.length-1)]
   const dz=next[0]-prev[0],dr=next[1]-prev[1],dy=(next[2]||0)-(prev[2]||0)
   return Array.from({length:sides},(_,i)=>{
    const u=cos(2*PI*i/sides),v=sin(2*PI*i/sides)
    let point=[x+r*u,y+r*v+lift,z],normal=norm([dz*u,dz*v,-dr-v*dy])
    if(across){point.reverse();normal.reverse()}
    return {point,normal}
   })
  })
  for(let j=1;j<rings.length;j++)for(let i=0;i<sides;i++){
   const k=(i+1)%sides,a=ring[j-1][i],b=ring[j-1][k],c=ring[j][k],d=ring[j][i]
   tri(a.point,b.point,c.point,color,mat,a.normal,b.normal,c.normal)
   tri(a.point,c.point,d.point,color,mat,a.normal,c.normal,d.normal)
  }
 }
 function beam(a,b,r,color,mat=0,sides=10){
  const w=norm(sub(b,a)),u=norm(cross(w,Math.abs(w[1])>.91?Z:Y)),v=cross(w,u)
  const at=(p,i)=>p.map((x,j)=>x+r*(cos(2*i*PI/sides)*u[j]+sin(2*i*PI/sides)*v[j]))
  for(let i=0;i<sides;i++){
   quad(at(a,i),at(a,i+1),at(b,i+1),at(b,i),color,mat)
   tri(b,at(b,i),at(b,i+1),color,mat)
   tri(a,at(a,i),at(a,i+1),color,mat)
  }
 }
 function plate(points,offset,color,mat=0){
  const lifted=points.map(p=>p.map((x,i)=>x+offset[i]))
  for(const f of [points,lifted])quad(...f,color,mat)
  for(let i=0;i<4;i++)quad(points[i],points[(i+1)%4],lifted[(i+1)%4],lifted[i],color,mat)
 }
 const hinge=(a,b,angle)=>state=>[a,rot(sub(b,a),angle(state))]
 function generate(kind){
  vertices=[];groups=[];lights=[]
  body=kind.includes('narrow')?1.02:kind.includes('jumbo')?1.08:.91
  engineCount=kind.startsWith('four')?4:2
  const w=body,span=kind.includes('jumbo')?11:9.65
  const engines=[]
  group(null,()=>{
   tube(0,0,[[-10,.03,.52],[-9.55,.19,.48],[-8.7,.38,.38],[-7.25,.74,.17],[-6.1,.94,.04],[-5.2,1],[6.45,1],[7.28,.99],[7.9,.95],[8.47,.87,-.035],[8.98,.74,-.11],[9.34,.595,-.19],[9.65,.47,-.25],[9.87,.31,-.28],[10,.10,-.3],[10.02,0,-.3]].map(([z,r,l=0])=>[z,r*w,l*w]),white,1,48)
   // Vertical stabilizer with a separate rudder.
   plate([[.055,.57,-5.9],[.055,3.64,-8.56],[.055,3.64,-9.15],[.055,.46,-8.65]],[-.11,0,0],blue,3)
   for(const s of [-1,1]){
    // Cranked, tapered wing with a curved leading edge section.
    const stations=[[.55,-.35,2.63,-2.36,.245],[3.75,-.17,.65,-2.36,.156],[span*.76,.19,-1.48,-3.37,.094],[span,.67,-3.16,-3.84,.049]]
    const section=([x,y,front,back,h])=>[[0,0],[.045,.67],[.24,1],[.71,.43],[1,.04],[1,-.16],[.25,-.48],[.05,-.38]].map(([f,l])=>[s*x,y+l*h,front+f*(back-front)])
    for(let j=1;j<stations.length;j++){
     const a=section(stations[j-1]),b=section(stations[j])
     for(let i=0;i<a.length;i++){
      const k=(i+1)%a.length
      quad(a[i],b[i],b[k],a[k],i===0||i===7?metal:i===2?wing:[.79,.85,.89],i===0?2:0)
     }
    }
    plate([[s*span,.65,-3.16],[s*(span+.31),1.36,-3.72],[s*(span+.31),1.4,-3.96],[s*span,.65,-3.85]],[s*.034,0,0],blue)
    beam([s*(span+.30),1.34,-3.73],[s*(span+.31),1.39,-3.96],.035,teal)
    plate([[s*.1,.46,-6.53],[s*3.63,.98,-8.41],[s*3.63,.98,-8.99],[s*.1,.46,-8.32]],[0,.075,0],wing)
    for(const [x,z,y] of [[2,-2.28,-.4],[3.55,-2.33,-.24],[5.23,-2.76,-.10],[6.73,-3.15,.08]]){
     tube(s*x,y,[[z-.76,.008],[z-.48,.066],[z+.34,.095],[z+.85,.03]],white,0,12)
    }
    const locations=engineCount===4?[[2.9,-1,1.85,.57],[5.68,-.65,.16,.54]]:[[3.45,-1.08,1.73,.72]]
    locations.forEach(([x,y,z,r],i)=>{
     x*=s
     engines.push({x,y,z,r,num:i===0?(s>0?0:1):(s>0?2:3)})
     plate([[x-.09,y+.1,z+.55],[x-.09,y+r+.45,z-.5],[x-.09,y+r+.2,z-1.64],[x-.09,y+.22,z-1]],[.18,0,0],wing)
     const shell=(rings,col,m=0)=>tube(x,y,rings.map(([a,b])=>[z+a*r,r*b]),col,m,32)
     shell([[-1.35,.67],[-.67,.93],[.5,1],[1.13,.93]],blue)
     shell([[.85,.968],[.98,.953]],teal)
     shell([[1.12,.935],[1.22,.91],[1.245,.843],[1.185,.804]],metal,2)
     shell([[1.187,.804],[.91,.772],[.89,0]],black)
     shell([[-1.8,.41],[-1.34,.65],[-1.25,.68]],metal,2)
     shell([[-1.81,0],[-1.79,.404]],black)
     shell([[-2.1,.04],[-1.8,.235]],hub,2)
    })
    lights.push([[span*s,.69,-3.16],s>0?[1,.06,.02]:[.02,1,.46],2])
    lights.push([[span*s,.72,-3.43],[1,1,1],1])
    lights.push([[s*1.25,-.26,2.23],[1,.96,.8],3])
   }
   lights.push([[0,w+.018,.94],[1,.06,.03],0],[[0,-w-.02,.2],[1,.06,.03],0])
  })
  for(const s of [-1,1]){
   const side=s>0?0:1
   const flap=(a,b,chord,angle)=>group(hinge(a,b,t=>s*angle(t)),()=>{
    plate([a,b,[b[0],b[1],b[2]-chord*.69],[a[0],a[1],a[2]-chord]],[0,-.054,0],[.74,.81,.87])
   })
   flap([s*1.04,-.315,-2.36],[s*3.71,-.16,-2.36],.69,t=>-t.flaps[side]*.69)
   flap([s*3.79,-.154,-2.38],[s*span*.755,.19,-3.37],.47,t=>-t.flaps[side]*.64)
   flap([s*span*.765,.204,-3.38],[s*span*.99,.65,-3.84],.25,t=>t.ctrl[side])
   flap([s*.16,.49,-8.32],[s*3.55,1,-8.98],.52,t=>t.ctrl[2])
  }
  const ra=[0,.5,-8.65],rb=[0,3.64,-9.15]
  group(hinge(ra,rb,t=>t.ctrl[3]),()=>plate([ra,rb,[0,3.64,-9.52],[0,.5,-9.51]],[.045,0,0],blue,3))
  for(const {x,y,z,r,num} of engines){
   group(t=>[[x,y,z],rot(Z,t.phase[num])],()=>{
    for(let j=0;j<20;j++){
     const at=(a,l,h)=>[x+r*l*cos(a),y+r*l*sin(a),z+h*r],a=j*PI/10
     quad(at(a,.14,1),at(a+.25,.15,1.09),at(a+.46,.773,1.078),at(a+.205,.773,.96),j%2?hub:edge,2)
    }
    tube(x,y,[[z+.94*r,.2*r],[z+1.12*r,.146*r],[z+1.22*r,.026*r]],hub,2,18)
    beam([x,y,z+1.22*r],[x+.117*r,y,z+1.15*r],.016,white)
   })
  }
  for(let i=0;i<3;i++){
   const s=[0,1,-1][i],x=s*1.58,z=i?-1.32:7.12,y=i?-.38:-.74
   group(t=>[[x,y,z],rot(i?Z:X,(1-t.gear[i])*(i?-s:1)*1.57),t.gear[i]>.015],()=>{
    beam([x,y,z],[x,-2.14,z],.065,metal,2)
    beam([x,y,z-.34],[x,-1.82,z],.045,edge,2)
    const radius=i?.236:.157
    for(const axle of i?[-.25,.25]:[0]){
     const center=-2.38+radius
     beam([x-.29,center,z+axle],[x+.29,center,z+axle],.06,hub)
     for(const dx of [-.17,.17]){
      const wheel=x+dx
      tube(z+axle,center,[[wheel-.095,0],[wheel-.094,radius*.85],[wheel-.068,radius],[wheel+.068,radius],[wheel+.094,radius*.85],[wheel+.095,0]],black,0,16,true)
      beam([wheel-.1,center,z+axle],[wheel+.1,center,z+axle],radius*.48,edge,2)
     }
    }
   })
  }
  for(const [p,color,idx] of lights){
   group(t=>[zero,id,t.bulbs[idx]],()=>beam(p,[p[0],p[1]+.062,p[2]],.064,color,4))
  }
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW)
  vertices=null
 }
 const phase=[0,0,0,0]
 let last=0
 function render(ctx,now,cx,cy,size,az,el,bank,pitch,type,s){
  const kind=(/^(A34|A38|B74|IL96)/.test(type)?'four':'twin')+(/^(A38|B74)/.test(type)?'jumbo':/^(B73|B38|A3[12][0-9N]|A19|A20|A21|E1)/.test(type)?'narrow':'wide')
  if(key!==kind){generate(kind);key=kind}
  const dt=clamp((now-last)/1000,0,.08);last=now
  for(let i=0;i<4;i++)phase[i]=(phase[i]+dt*clamp(s.n1[i]/100,0,1.25)*8)%(PI*2)
  const pulse=now%1230
  const bulbs=[s.lights[0]&&now%1040<132,s.lights[1]&&(pulse<70||pulse>150&&pulse<210),s.lights[2],s.lights[3]]
  const state={...s,phase,bulbs}
  const px=clamp(Math.ceil(size*Math.min(devicePixelRatio||1,2)),96,1600)
  if(surface.width!==px||surface.height!==px)surface.width=surface.height=px
  const view=mul(mul(rot(X,el),rot(Y,-az)),mul(rot(X,pitch*rad),rot(Z,-bank*rad)))
  const lens=3.64
  gl.viewport(0,0,px,px)
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
  gl.uniform1f(U.lens,lens);gl.uniform1f(U.wide,body);gl.uniformMatrix3fv(U.view,false,view)
  for(const g of groups){
   const [origin,matrix,visible=true]=g.move?g.move(state):[zero,id]
   if(!visible)continue
   gl.uniformMatrix3fv(U.part,false,matrix);gl.uniform3fv(U.pivot,origin)
   gl.drawArrays(gl.TRIANGLES,g.start,g.count)
  }
  ctx.drawImage(surface,cx-size/2,cy-size/2,size,size)
  for(const [p,col,idx] of lights){
   if(!bulbs[idx])continue
   const [x,y,z]=vec(view,p)
   if(idx===0&&p[1]*z<0||idx===3&&cos(az)<0)continue
   const scale=lens*size/(2*(41-z)),u=cx+x*scale,v=cy-y*scale,r=Math.max(2.7,size*(idx===2?.012:.029))
   const glow=ctx.createRadialGradient(u,v,0,u,v,r)
   const rgb=col.map(f=>Math.round(f*255)).join(',')
   glow.addColorStop(0,'white');glow.addColorStop(.18,'rgba('+rgb+',.84)');glow.addColorStop(1,'rgba('+rgb+',0)')
   ctx.fillStyle=glow;ctx.fillRect(u-r,v-r,2*r,2*r)
  }
 }
 return render
}
