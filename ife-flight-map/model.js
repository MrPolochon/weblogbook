const decode64=str=>{
 const s=atob(str),u=new Uint8Array(s.length)
 for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i)
 return u
}
// Reconstruct RGB565 endpoints and the opaque BC color palette, even on phones without S3TC.
function colors(map){
 const {w,h}=map,src=decode64(map.rgb),out=new Uint8Array(w*h*4)
 const palette=new Uint8Array(16)
 let b=0
 for(let j=0;j<h;j+=4)for(let i=0;i<w;i+=4){
  for(let n=0;n<8;n+=4){
   const v=src[b++]|(src[b++]<<8)
   palette[n]=(v>>11)*255/31;palette[n+1]=((v>>5)&63)*255/63;palette[n+2]=(v&31)*255/31
  }
  for(let n=0;n<3;n++){
   palette[8+n]=(2*palette[n]+palette[n+4])/3
   palette[12+n]=(palette[n]+2*palette[n+4])/3
  }
  for(let y=0;y<4;y++){
   let indices=src[b++]
   for(let x=0;x<4;x++){
    const k=(indices&3)*4,t=((j+y)*w+i+x)*4;indices>>=2
    if(x+i>=w||y+j>=h)continue
    out[t]=palette[k];out[t+1]=palette[k+1];out[t+2]=palette[k+2];out[t+3]=255
   }
  }
 }
 return out
}
const ident3=[1,0,0,0,1,0,0,0,1],origin3=[0,0,0]
function quatMatrix([x,y,z,w]){
 return [1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),
  2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),
  2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)]
}
function axisM(index,a){
 const q=[0,0,0,cos(a/2)];q[index]=sin(a/2);return quatMatrix(q)
}
const apply3=(m,v)=>[m[0]*v[0]+m[3]*v[1]+m[6]*v[2],m[1]*v[0]+m[4]*v[1]+m[7]*v[2],m[2]*v[0]+m[5]*v[1]+m[8]*v[2]]
const compose3=(a,b)=>[...apply3(a,b.slice(0,3)),...apply3(a,b.slice(3,6)),...apply3(a,b.slice(6))]
function sampleClip(track,u){
 const {time,values,path}=track,dim=path==='rotation'?4:3
 const frame=time[0]+limit(u,0,1)*(time.at(-1)-time[0])
 let i=0
 while(i+1<time.length&&time[i+1]<frame)i++
 const a=i*dim,b=Math.min(i+1,time.length-1)*dim
 const k=(frame-time[i])/((time[i+1]-time[i])||1)
 let sign=1
 if(dim===4&&values[a]*values[b]+values[a+1]*values[b+1]+values[a+2]*values[b+2]+values[a+3]*values[b+3]<0)sign=-1
 const v=[]
 for(let q=0;q<dim;q++)v.push(values[a+q]*(1-k)+values[b+q]*sign*k)
 return dim===4?v.map(x=>x/(hypot(...v)||1)):v
}
function trackValue(name,state,phase){
 const side=/right|^r_|_r_/.test(name)?2:/left|^l_|_l_/.test(name)?1:0
 if(/engine_(turbine|propeller)_/.test(name))return phase[/_[24]$/.test(name)?1:0]
 if(/prop_rotation_angle_|^prop[01]_still/.test(name))return phase[/angle_2_|^prop1/.test(name)?1:0]
 if(/gear/.test(name))return state.gear[side]
 if(/n1_|propeller|fan_/.test(name))return phase[side===2?1:0]
 if(/flap/.test(name)&&!/_12$/.test(name))return state.flaps[side===2?1:0]
 if(/spoiler|sim_on_ground_10/.test(name))return state.spoilers*(name.includes('ground_10') ? .5:1)
 if(/rotation_velocity|steer/.test(name))return .5
 if(/aileron|elevator|rudder/.test(name))return .5+state.ctrl[/rudder/.test(name)?3:/elevator/.test(name)?2:side===2?1:0]*.8
 return 0
}
// Side projection uses the aircraft's own length. Paint each side separately to keep the lettering readable.
function ameliaTexture(gl,mtl){
 const sheet=document.createElement('canvas')
 sheet.width=2048;sheet.height=512
 const g=sheet.getContext('2d')
 g.scale(2.048,2.048)
 const path=(d,fill)=>{g.fillStyle=fill;g.fill(new Path2D(d))}
 const ink='#103b47'
 for(const right of [false,true]){
  g.save()
  if(right)g.translate(0,125)
  g.beginPath();g.rect(0,0,1000,125);g.clip()
  // Teal sweep below the cabin and the paired silver and dark bands toward the tail.
  path('M 280 72 C 498 42 572 64 664 92 S 788 110 853 73 Q 882 55 902 44 C 845 78 802 164 619 100 C 475 46 384 64 280 72Z',ink)
  path('M 615 126 C 742 122 794 79 864 51 Q 910 28 950 23 C 850 51 816 120 698 140Z','#a2aab0')
  path('M 653 131 Q 750 117 824 68 Q 901 22 965 26 Q 892 33 839 73 Q 751 134 653 131Z','#52616c')
  path('M 690 130 Q 749 120 852 65 Q 901 27 974 26 L 1010 25 L 1010 132Z',ink)
  path('M 849 83 Q 906 37 945 34 Q 978 31 1005 27 L 1005 122 L 820 122Z','#164c55')
  if(mtl){
   path('M 51 36 L 71 20 L 87 20 L 85 36 Z M 89 20 L 108 20 L 111 36 L 88 36 Z','#254353')
   g.strokeStyle='#7d8d93';g.lineWidth=1.1
   for(const [x,y,w,h] of [[244,26,26,43],[675,10,31,76]]){
    g.beginPath();g.roundRect(x,y,w,h,5);g.stroke()
   }
  }
  if(mtl||right){
   for(let i=mtl?0:1;i<17;i++){
    const x=227+i*26.9
    g.beginPath();g.roundRect(x-6,35,12,17,5);g.fillStyle='#121d25';g.fill()
   }
  }
  // Lettering is on the actual fuselage rather than a screen overlay.
  function word(x,y,width,height,draw){
   g.save();g.translate(x,y)
   if(right)g.scale(-1,1)
   g.scale(width/100,height/20);g.translate(-50,-10);draw();g.restore()
  }
  function logo(){
   g.strokeStyle=ink;g.lineWidth=1.7;g.lineJoin='round'
   g.stroke(new Path2D('M1 19 L9 1 L17 19 M5 12 L14 12 M22 19 V1 L31 16 L40 1 V19 M60 1 H47 V19 H60 M47 10 H57 M66 1 V19 H78 M83 1 V19 M88 19 L94 1 L101 19 M91 12 H98'))
  }
  word(160,64,118,22,logo)
  word(754,40,75,15,()=>{
   g.font='500 20px Arial';g.fillStyle='#152c39'
   g.scale(100/g.measureText('F-HLIA').width,1);g.fillText('F-HLIA',0,17)
  })
  word(740,57,42,8,logo)
  g.restore()
 }
 const tex=gl.createTexture()
 gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,tex)
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,sheet)
 for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.generateMipmap(gl.TEXTURE_2D)
 gl.activeTexture(gl.TEXTURE0)
}
function flightModel(model){
 const amelia=model.paint==='amelia-at46',mtl=model.source==='IVAO MTL'
 const surface=document.createElement('canvas')
 const gl=surface.getContext('webgl2',{antialias:true,alpha:true,premultipliedAlpha:true})
 if(!gl)throw Error('WebGL 2 requis pour les modèles 3D')
 const program=gl.createProgram()
 function shader(type,code){
  const sh=gl.createShader(type);gl.shaderSource(sh,code);gl.compileShader(sh)
  if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
  gl.attachShader(program,sh);gl.deleteShader(sh)
 }
 shader(gl.VERTEX_SHADER,'#version 300 es\n'+
 'layout(location=0)in vec3 pos;layout(location=1)in vec3 norm;layout(location=2)in vec2 uv;uniform mat3 view;uniform mat3 node;uniform vec3 offset;uniform float span;out vec3 n;out vec2 tc;out vec3 wn;'+
 (amelia?'out vec3 body;':'')+
 'void main(){vec3 point=node*pos+offset;'+(amelia?'body=point;':'')+'vec3 p=view*point/span;wn=node*norm;n=view*wn;tc=uv;gl_Position=vec4(p.xy*4.10,-p.z*2.,2.52-p.z);}')
 shader(gl.FRAGMENT_SHADER,'#version 300 es\n'+
 'precision highp float;in vec3 n;in vec3 wn;in vec2 tc;uniform sampler2D paint;out vec4 color;'+
 (amelia?'in vec3 body;uniform sampler2D markings;uniform float lengthM;':'')+
 'void main(){vec3 N=normalize(n);vec3 sun=normalize(vec3(-.36,.68,.62));vec3 a=texture(paint,tc).rgb;'+
 (amelia?`vec2 q=vec2(.5-body.z/lengthM,(1.42-body.y)*8./lengthM);
 vec4 layer=texture(markings,vec2(q.x,(clamp(q.y,0.,1.)+step(0.,-body.x))*.5));
 if(abs(body.x)<1.56&&q.y>0.&&q.y<1.&&q.x>0.&&q.x<1.)a=mix(a,layer.rgb,layer.a);`:'')+
 'float up=normalize(wn).y;float L=.77+.14*up+.27*max(0.,dot(N,sun));'+
 'float spec=.13*pow(max(0.,dot(N,normalize(sun+vec3(0,0,1)))),38.);float edge=.12*pow(1.-abs(N.z),3.);color=vec4(a*L+spec+vec3(.45,.7,.94)*(edge+.032),1.);}')
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program);gl.enable(gl.DEPTH_TEST)
 const loc=k=>gl.getUniformLocation(program,k),U={view:loc('view'),node:loc('node'),offset:loc('offset'),span:loc('span')}
 const bc=gl.getExtension("EXT_texture_compression_bptc")
 const maps=model.maps.map(m=>{
  const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex)
  if(m?.bc7&&bc){
   gl.compressedTexImage2D(gl.TEXTURE_2D,0,bc.COMPRESSED_RGBA_BPTC_UNORM_EXT,m.w,m.h,0,decode64(m.bc7))
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
   return tex
  }
  if(!m?.rgb)m=null
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,m?.w||1,m?.h||1,0,gl.RGBA,gl.UNSIGNED_BYTE,m?colors(m):new Uint8Array(amelia?[246,248,247,255]:[212,224,236,255]))
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.generateMipmap(gl.TEXTURE_2D)
  return tex
 })
 const parts=model.parts.map(list=>list.map(p=>{
  const u=decode64(p.data),vao=gl.createVertexArray(),size=p.vertices*20
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,u.subarray(0,size),gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,u.subarray(size),gl.STATIC_DRAW)
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);gl.vertexAttribPointer(1,3,gl.BYTE,true,20,12)
  gl.vertexAttribPointer(2,2,gl.HALF_FLOAT,false,20,16)
  for(let i=0;i<3;i++)gl.enableVertexAttribArray(i)
  return {vao,tex:maps[p.material]||maps[0],length:(u.length-size)/2,pts:new Float32Array(u.buffer,0,size/4)}
 }))
 const phase=[0,0],nodes=model.nodes,tracks=model.tracks
 let gear=[0,0,0]
 for(const tr of tracks){
  tr.key=tr.name.toLowerCase()
  if(/n1_blur/.test(tr.key))nodes[tr.id].skip=true
 }
 const tips=[null,null]
 const min=[Infinity,Infinity,Infinity],max=min.map(v=>-v)
 let last=0
 function walk(id,parent,position,measure){
  const n=nodes[id]
  if(n.skip||(n.wheel>=0&&gear[n.wheel]<.5))return
  let m=n.r?quatMatrix(n.r):ident3
  if(n.s)m=m.map((v,i)=>v*n.s[Math.floor(i/3)])
  const mat=m===ident3?parent:compose3(parent,m),p=n.t?sum(position,apply3(parent,n.t)):position
  if(n.mesh>=0){
   if(!measure){gl.uniformMatrix3fv(U.node,false,mat);gl.uniform3fv(U.offset,sum(p,center,-1))}
   for(const part of parts[n.mesh]){
    if(measure){
     for(let i=0;i<part.pts.length;i+=5){
      const pt=sum(p,apply3(mat,part.pts.subarray(i,i+3)))
      if(pt[0]<min[0])tips[0]=pt
      if(pt[0]>max[0])tips[1]=pt
      for(let k=0;k<3;k++){min[k]=Math.min(pt[k],min[k]);max[k]=Math.max(pt[k],max[k])}
     }
    }else{
     gl.bindVertexArray(part.vao);gl.bindTexture(gl.TEXTURE_2D,part.tex);gl.drawElements(gl.TRIANGLES,part.length,gl.UNSIGNED_SHORT,0)
    }
   }
  }
  if(n.kids)for(const child of n.kids)walk(child,mat,p,measure)
 }
 function move(s){
  gear=s.gear
  for(const tr of tracks){
   const value=trackValue(tr.key,s,phase)
   if(tr.prev===value)continue
   tr.prev=value;nodes[tr.id][tr.path[0]]=sampleClip(tr,value)
  }
 }
 move({gear:[0,0,0],flaps:[0,0],ctrl:[0,0,0,0],spoilers:0})
 for(const i of model.roots)walk(i,ident3,origin3,true)
 const center=mul(sum(max,min),.5),span=Math.max(max[0]-min[0],max[2]-min[2])
 if(!(span>2&&span<200))throw Error('Dimensions du modèle incompatibles')
 center[1]=0
 gl.uniform1f(U.span,span)
 if(amelia){
  if(mtl)center[1]=1.80148
  gl.uniform1f(loc('lengthM'),max[2]-min[2])
  ameliaTexture(gl,mtl);gl.uniform1i(loc('markings'),1)
 }
 for(const list of parts)for(const part of list)part.pts=null
 function render(ctx,now,cx,cy,size,az,el,bank,pitch,type,s){
  const px=limit(64*Math.ceil(size*limit(devicePixelRatio||1,1.35,2)/64),128,1536)
  if(surface.width!==px)surface.width=surface.height=px
  const dt=limit((now-last)/1000,0,.08);last=now
  for(let i=0;i<2;i++)phase[i]=(phase[i]+dt*s.n1[i]*.054)%1
  move(s)
  const view=compose3(compose3(axisM(0,el),axisM(1,-az)),compose3(axisM(0,pitch*R),axisM(2,-bank*R)))
  gl.viewport(0,0,px,px);gl.uniformMatrix3fv(U.view,false,view);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
  for(const i of model.roots)walk(i,ident3,origin3,false)
  ctx.drawImage(surface,cx-size/2,cy-size/2,size,size)
  ctx.save();ctx.shadowBlur=0;ctx.shadowOffsetY=0
  function lamp(point,tint){
   const [x,y,z]=apply3(view,mul(sum(point,center,-1),1/span)),k=size*2.05/(2.52-z),u=cx+x*k,v=cy-y*k,r=Math.max(2,size*.022)
   const g=ctx.createRadialGradient(u,v,0,u,v,r)
   g.addColorStop(0,'white');g.addColorStop(.22,tint);g.addColorStop(1,'transparent')
   ctx.fillStyle=g;ctx.fillRect(u-r,v-r,2*r,2*r)
  }
  const flash=s.lights[1]&&now%1120<88
  if((s.lights[2]||flash)&&size>94)for(const side of [-1,1])lamp(tips[side>0?1:0],flash?'white':side>0?'red':'#36ffab')
  if(size>94&&s.lights[0]&&now%1000<115)lamp([0,span*(el>0?.048:-.048),span*.06],'#ff1e11')
  if(s.lights[3]&&cos(az)>.25)for(const sign of [-1,1])lamp([span*.075*sign,-span*.015,span*.1],'#fffbd6')
  ctx.restore()
 }
 render.dispose=()=>gl.getExtension('WEBGL_lose_context')?.loseContext()
 return render
}
let fleetKey='',fsl=null,fleetVersion=0,fleetTimer,scanBusy=false,modelRequest=0
function initFleet(){
 $('scanFleet').hidden=!owner
 $('at46Row').hidden=!owner||previewOnly
 $('paintAt46').onchange=()=>refreshFleet(false,$('paintAt46').value)
 if(previewOnly){
  write('fleetStatus','Les modèles installés sont disponibles dans l’application Windows.')
  return
 }
 clearInterval(fleetTimer)
 refreshFleet()
 fleetTimer=setInterval(()=>{if(!document.hidden)refreshFleet()},owner?30000:8000)
}
async function refreshFleet(force=false,choice=null){
 if(scanBusy||previewOnly||(force||choice)&&!owner)return
 scanBusy=true;$('paintAt46').disabled=$('scanFleet').disabled=true
 if(force)write('fleetStatus','Recherche sur le PC…')
 try{
  const info=choice?await api('fleet/at46',{paint:choice}):await api(force?'fleet/rescan':'fleet')
  $('paintAt46').value=info.at46
  $('at46Help').hidden=!owner||info.at46!=='amelia'
  const label=ok=>ok?'détectée':'introuvable'
  write('fleetStatus','Base FSLTL '+label(info.fsltl)+' · Base IVAO MTL '+label(info.ivao))
  if(choice||force||fleetVersion&&fleetVersion!==info.version){
   fleetKey=''
   if(current?.data)loadFleet(current)
  }
  fleetVersion=info.version
 }catch{write('fleetStatus','Impossible de vérifier les bases du PC. Nouvel essai automatique.')}
 finally{scanBusy=false;$('paintAt46').disabled=$('scanFleet').disabled=false}
}
function loadFleet(s){
 const d=s.data
 if(!d||previewOnly)return
 const key=[s.demo,d[9],d[10],s.plan?.type,s.plan?.flight,s.plan?.reg].join('|')
 if(key===fleetKey)return
 fleetKey=key;fsl?.dispose();fsl=null
 const status=msg=>{write('modelState',msg);write('modelTag',msg)}
 const request=++modelRequest
 const retry=()=>setTimeout(()=>{if(modelRequest===request&&!fsl)fleetKey=''},61000)
 status('Chargement du modèle 3D…')
 api('model').then(model=>{
  if(key!==fleetKey||request!==modelRequest)return
  if(model.reason){status('Générique · '+model.reason);retry();return}
  fsl=flightModel(model)
  status((model.source||'FSLTL')+' · '+model.label+(model.paint||model.maps.some(Boolean)||model.label.includes('sans livrée')?'':' · sans texture'))
 }).catch(e=>{
  if(key!==fleetKey||request!==modelRequest)return
  console.warn(e);status('Générique · '+String(e.message).slice(0,90))
  if(!e.code)setTimeout(()=>{if(fleetKey===key&&!fsl)fleetKey=''},30000)
 })
}
