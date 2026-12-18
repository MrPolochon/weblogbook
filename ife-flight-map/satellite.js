let tiles=null,drawEarth
const satelliteSource='https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025/default/WGS84/'
const tileWrap=(v,n)=>((v%n)+n)%n
function tileCoord(v,z){
 const [lat,lon]=ll(v),n=2**z
 return [tileWrap(Math.floor(n*(1+lon/PI)),2*n),limit(Math.floor(n*(.5-lat/PI)),0,n-1)]
}
function resetSatellite(){
 if(tiles)tiles.restart()
 lastEarth=''
}
async function fetchSatelliteTile(key,signal){
 const url=previewOnly?satelliteSource+key+'.jpg':'/sat/'+key
 const response=await fetch(url,{headers:previewOnly?{}:{authorization:token},credentials:'omit',referrerPolicy:'no-referrer',signal})
 if(!response.ok)throw Object.assign(Error('Image indisponible'),{code:response.status})
 const blob=await response.blob()
 if(blob.size>524288||blob.size<32)throw Error('Image invalide')
 let img
 if(typeof createImageBitmap==='function')img=await createImageBitmap(blob)
 else{
  img=new Image()
  const link=URL.createObjectURL(blob)
  try{img.src=link;await img.decode()}finally{URL.revokeObjectURL(link)}
 }
 if(img.width!==256||img.height!==256){img.close?.();throw Error('Format inconnu')}
 return img
}
// Visible pixels always take precedence. Forecast work only uses one spare connection.
function satelliteLayer(gl,prog,load=fetchSatelliteTile){
 const atlas=gl.createTexture(),lookup=gl.createTexture(),table=new Uint8Array(16*64*4)
 const slots=new Map(),active=new Map(),retry=new Map()
 let wanted=new Map(),levels=[],pending=[],revision=1,anchor=null,lastAnchor=null
 let lastScan=-Infinity,zoom=-1,nextFetch=0,misses=0,enabled=false,tableDirty=true,animating=false,lastStatus=''
 let movingUntil=0,forecastAt=0,scene='',lastPlan=0,lookAhead=[]
 const cap=gl.getParameter(gl.MAX_TEXTURE_SIZE)
 const compact=Math.min(innerWidth,innerHeight)<600||navigator.deviceMemory<=4
 let columns=cap>=4096&&!compact?16:cap>=3072?12:8
 let rowsCount=columns===16?12:columns===12?10:8
 const loc=name=>gl.getUniformLocation(prog,name)
 const rows=loc('tileRows'),focus=loc('focusUV')
 function init(i,tex,w,h,filter,name){
  gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
  gl.uniform1i(loc(name),i)
 }
 init(1,atlas,256*columns,256*rowsCount,gl.LINEAR,'atlas')
 if(gl.getError()!==gl.NO_ERROR&&columns>8){
  columns=rowsCount=8;init(1,atlas,2048,2048,gl.LINEAR,'atlas')
 }
 const capacity=columns*rowsCount
 gl.uniform2f(loc('atlasGrid'),columns,rowsCount)
 init(2,lookup,16,64,gl.NEAREST,'pages')
 const keyOf=(z,x,y)=>z+'/'+y+'/'+x
 const levelAt=(px,d)=>Math.log2(PI*px/(256*Math.max(.000002,d)))
 const targetLevel=(px,d)=>limit(Math.round(levelAt(px,d)),1,13)
 const at=(p,z)=>keyOf(z,...tileCoord(p,z))
 function status(msg,show){
  if(lastStatus!==msg){$('satStatus').textContent=msg;lastStatus=msg}
  $('credit').hidden=!show
 }
 function restart(){
  for(const a of active.values())a.abort()
  active.clear();pending=[];retry.clear();misses=nextFetch=0
  lastScan=-Infinity;lastAnchor=null;scene='';lookAhead=[];tableDirty=true;revision++
 }
 function dispose(){
  enabled=false;restart();slots.clear()
  gl.deleteTexture(atlas);gl.deleteTexture(lookup)
 }
 function predict(px,now){
  const d=current.data,p=current.plan,c=xyz(d[0],d[1])
  const next=idle?(idle.step+1)%stages.length:0
  const kind=stages[next][0]
  const future=[]
  const put=(pos,level,priority)=>future.push({pos,level,priority})
  const heading=(current.hud?.track??d[4])*R
  const ahead=km=>unit(sum(c,basis(c,heading).y,km/6371))
  const forward=ahead(limit(d[3]*1.852/60,0,55))
  if(view==='plane'||view==='hud'||(view==='map'&&!free))put(forward,zoom,.07)
  if(idle||delay>0){
   if(kind==='hud'){
    const altitude=limit((d[2]+12)*.3048/6371000,.000002,.05)
    const groundRange=altitude*3.5
    const pos=ahead(groundRange*6371)
    put(pos,targetLevel(px,groundRange),.01)
    put(pos,targetLevel(px,groundRange)-2,.02)
   }
   if(kind==='plane'||kind==='top'||kind==='hud'){
    const z=targetLevel(px,.056/(kind==='top' ? .62:1))
    put(c,z,.03);put(c,z-2,.04)
    put(forward,z,.09)
   }
  }
  if(p&&(kind==='route'||view==='plane'||view==='route')){
   const ends=[xyz(...p.from.slice(1)),xyz(...p.to.slice(1))]
   const route=fitRoute(c,ends),z=targetLevel(px,route.D)
   put(route.base.c,z,.05);put(c,z,.13)
   for(const dest of ends)put(dest,z,.14)
  }
  lookAhead=future;lastPlan=now
 }
 function scan(now){
  const preload=$('preload').checked
  const pxBase=Math.min(w,h)*1.18*Math.min(devicePixelRatio||1,1.6,Math.sqrt(2000000/(w*h)))*1.14
  let d=cam.D
  anchor=cam.base.c
  // The centre of a forward HUD is usually sky. Sample the visible ground ahead.
  if(shot?.hud>.85){
   const p=ray(ox,h*.84)
   if(p){anchor=p;d=hypot(...sum(p,cam.eye,-1))}
   else d*=4
  }
  const raw=levelAt(pxBase,d),oldZ=zoom
  if(zoom<0||abs(raw-zoom)>.62)zoom=limit(Math.round(raw),1,13)
  const changed=lastAnchor&&angle(anchor,lastAnchor)>Math.max(1e-8,.035*d)
  if(oldZ!==zoom||changed||travel||fingers.size)movingUntil=now+140
  const moving=now<movingUntil
  const mid=Math.max(0,zoom-2)
  let backup=-1
  // Select the best existing intermediate layer, including a finer one on zoom-out.
  for(const z of [zoom-1,zoom+1,zoom-3,zoom-4,zoom-5,zoom-6,zoom-7,zoom-8,zoom-9,zoom-10,zoom-11,zoom-12]){
   if(z===zoom+1&&slots.has(at(anchor,zoom)))continue
   if(z>0&&z<=13&&z!==mid&&slots.has(at(anchor,z))){backup=z;break}
  }
  if(backup<0)backup=Math.max(0,zoom-1)
  levels=[...new Set([0,mid,backup,zoom])].sort((a,b)=>a-b)
  const targets=new Map()
  function add(z,x,y,score,prefetch=false){
   if(z<0||z>13||y<0||y>=2**z)return
   x=tileWrap(x,2**(z+1))
   const key=keyOf(z,x,y)
   if(!targets.has(key)||targets.get(key).score>score)targets.set(key,{key,z,x,y,score,prefetch})
  }
  const [first]=tileCoord(anchor,0)
  add(0,first,0,-10);add(0,1-first,0,-9)
  const layers=[mid,zoom].filter(z=>z>0).map(z=>({z,n:2**z,origin:tileCoord(anchor,z)}))
  function sample(p,r){
   if(!p)return
   const [lat,lon]=ll(p)
   for(const {z,n,origin:[cx,cy]} of layers){
    const x=tileWrap(Math.floor(n*(1+lon/PI)),2*n),y=limit(Math.floor(n*(.5-lat/PI)),0,n-1)
    const dx=tileWrap(x-cx+n,n*2)-n
    if(dx< -8||dx>7||y-cy< -8||y-cy>7)continue
    // The lower-resolution parent quickly covers a large portion of the view.
    add(z,x,y,z===zoom?r+.08:r*.43)
   }
  }
  sample(anchor,0)
  for(let j=0;j<=14;j++)for(let i=0;i<=22;i++){
   const x=i*w/22,y=j*h/14
   sample(ray(x,y),hypot((x-ox)/w,(y-oy)/h))
  }
  const visible=[...targets.values()].sort((a,b)=>a.score-b.score).slice(0,Math.min(capacity-16,92))
  const mode=[view,idle?.step,delay,w,h,current.plan?.flight].join('/')
  if(preload){
   const warm=(pos,z,priority,radius)=>{
    if(z<1||z>13)return
    const [x,y]=tileCoord(pos,z)
    for(let i=-radius;i<=radius;i++)for(let j=-radius;j<=radius;j++){
     add(z,x+i,y+j,2+priority+.19*hypot(i,j),true)
    }
   }
   if(scene!==mode||oldZ!==zoom||now-lastPlan>3500){predict(pxBase,now);scene=mode}
   for(const t of lookAhead)warm(t.pos,t.level,t.priority,1)
   // Anticipate the next wheel/pinch step and the leading edge of a pan.
   if(view==='map'||view==='plane'){
    warm(anchor,zoom+1,.08,1);warm(anchor,zoom-1,.11,1)
    if(changed&&lastAnchor)warm(unit(sum(anchor,sum(anchor,lastAnchor,-1),2)),zoom,.03,1)
    for(const t of visible)if(t.z===zoom)for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]])add(zoom,t.x+a,t.y+b,2.47+t.score,true)
   }
  }
  lastAnchor=anchor
  const extra=preload?[...targets.values()].filter(t=>t.prefetch).sort((a,b)=>a.score-b.score).slice(0,Math.min(32,capacity-visible.length-5)):[]
  const list=visible.concat(extra)
  wanted=new Map(list.map(t=>[t.key,t]))
  // Do not discard downloads during a quick drag. Reuse them on the return trip.
  pending=list.filter(t=>!slots.has(t.key)&&!active.has(t.key)&&(retry.get(t.key)||0)<=now&&
   (!moving||!t.prefetch&&(t.z===0||t.score<.30)))
  const ready=visible.filter(t=>slots.has(t.key)).length
  const ahead=extra.filter(t=>slots.has(t.key)).length
  const any=ready>0
  status(any?'Sentinel-2 · zoom '+zoom+'/13 · '+ready+'/'+visible.length+' images'+(misses?' · réseau lent':''):misses?'Images indisponibles · carte intégrée active':'Chargement des images satellite…',any||slots.size>0)
  const progress=$('preloadStatus')
  const note=!preload?'Chargement des zones visibles uniquement':!extra.length?'Préparation de la carte…':ahead===extra.length?'Prochaines vues en mémoire':'Préchargement · '+ahead+'/'+extra.length+' images'
  if(progress.textContent!==note)progress.textContent=note
  const pageID=levels.join('/')+'@'+tileCoord(anchor,levels.at(-1)).join('/')
  if(pageID!==lastPage){lastPage=pageID;tableDirty=true}
 }
 let lastPage=''
 function pump(now){
  if(now<nextFetch||!enabled||document.hidden)return
  while(active.size<4&&pending.length){
   const t=pending[0]
   if(t.prefetch&&(active.size>0||now<forecastAt||travel||fingers.size))return
   pending.shift()
   if(active.has(t.key)||slots.has(t.key))continue
   if(t.prefetch)forecastAt=now+160
   const controller=new AbortController()
   active.set(t.key,controller)
   const timer=setTimeout(()=>controller.abort(),11500)
   load(t.key,controller.signal).then(img=>{
    if(active.get(t.key)!==controller||!enabled){img.close?.();return}
    let slot=slots.size
    if(slot>=capacity){
     let victim
     for(const v of slots.values()){
      if(wanted.has(v.key)||v.z===0)continue
      if(!victim||v.used<victim.used)victim=v
     }
     if(!victim){img.close?.();return}
     slots.delete(victim.key);slot=victim.slot
    }
    const x=slot%columns,y=Math.floor(slot/columns)
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,atlas)
    gl.texSubImage2D(gl.TEXTURE_2D,0,x*256,y*256,gl.RGBA,gl.UNSIGNED_BYTE,img)
    img.close?.()
    const stamp=performance.now()
    slots.set(t.key,{...t,slot,born:stamp,used:stamp})
    misses=0;retry.delete(t.key);tableDirty=true;revision++
   }).catch(e=>{
    if(active.get(t.key)!==controller)return
    const stamp=performance.now()
    if(retry.size>150)retry.clear()
    if(e.code===429){retry.set(t.key,stamp+350);return}
    retry.set(t.key,stamp+26000)
    if(t.prefetch){forecastAt=stamp+15000;return}
    if(++misses>=3){nextFetch=stamp+15000;pending=[]}
   }).finally(()=>{
    clearTimeout(timer)
    if(active.get(t.key)===controller)active.delete(t.key)
   })
  }
 }
 function rebuild(now){
  table.fill(0);animating=false
  const levelsN=[0,0,0,0]
  for(let i=0;i<levels.length;i++){
   const z=levels[i],n=2**z
   levelsN[i]=n
   const [cx,cy]=tileCoord(anchor,z)
   for(const entry of slots.values()){
    if(entry.z!==z)continue
    const alpha=limit((now-entry.born)/125,0,1)
    if(alpha<1)animating=true
    // Only map the 16x16 cells also covered by the shader's wrapped window.
    const dx=tileWrap(entry.x-cx+n,2*n)-n,dy=entry.y-cy
    if(dx< -8||dx>7||dy< -8||dy>7)continue
    const off=((entry.y%16+i*16)*16+entry.x%16)*4
    table[off]=entry.slot%columns;table[off+1]=Math.floor(entry.slot/columns)
    table[off+2]=255;table[off+3]=Math.round(alpha*255)
    if(wanted.has(entry.key))entry.used=now
   }
  }
  const [lat,lon]=ll(anchor)
  gl.uniform2f(focus,.5+lon/T,.5-lat/PI)
  gl.uniform4fv(rows,levelsN)
  gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,lookup)
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,16,64,gl.RGBA,gl.UNSIGNED_BYTE,table)
  tableDirty=false;revision++
 }
 let lastDistance=1
 function update(now){
  const on=$('sat').checked&&!!current?.data&&$('login').hidden
  if(on!==enabled){enabled=on;restart()}
  if(!on){
   if(tableDirty){$('preloadStatus').textContent='';gl.uniform4f(rows,0,0,0,0);tableDirty=false;status($('sat').checked?'En attente du vol':'Carte intégrée · satellite désactivé',false)}
   return revision
  }
  if(now-lastScan>=110||Math.abs(Math.log2(cam.D/lastDistance))>.48){lastScan=now;lastDistance=cam.D;scan(now)}
  pump(now)
  if(tableDirty||animating)rebuild(now)
  return revision
 }
 return {update,dispose,restart}
}
