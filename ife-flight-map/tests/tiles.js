// Load as a classic script after the standalone preview and before its first frame.
const calls=[],realFetch=window.fetch
window.createImageBitmap=async tile=>tile.canvas
let failService=false
window.fetch=async (url,opt)=>{
 if(!String(url).startsWith(satelliteSource))return realFetch(url,opt)
 const m=/WGS84\/(\d+)\/(\d+)\/(\d+)\.jpg$/.exec(url)
 if(!m||opt.headers.authorization)throw Error('unexpected request')
 const [z,y,x]=m.slice(1).map(Number)
 calls.push([z,x,y])
 if(failService)return new Response(null,{status:503})
 const node=document.createElement('canvas');node.width=node.height=256
 const c=node.getContext('2d')
 c.fillStyle='rgb('+(z*16+12)+','+(x%8*30+17)+','+(y%8*30+14)+')'
 c.fillRect(0,0,256,256)
 const data={size:128,canvas:node}
 return {ok:true,blob:async()=>data}
}
async function verifyTiles(){
 $('sunMode').value='day'
 const check=(ok,msg)=>{if(!ok)throw Error(msg)}
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 const g=sky.getContext('webgl')
 check(g&&tiles,'WebGL')
 window.requestAnimationFrame=()=>0;delay=0
 choose('map');travel=null;free=true;idle=null
 $('sat').checked=true;$('preload').checked=true;resetSatellite()
 let clock=performance.now()+5000
 function move(a,b,d){
  mapBase=basis(xyz(a,b));mapD=d;lastFrame=-Infinity;draw(clock)
 }
 async function settle(){
  for(let i=0;i<74;i++){
   await wait(4);clock+=200;tiles.update(clock)
  }
  drawEarth()
 }
 function pixel(x,y){
  const px=new Uint8Array(4)
  g.readPixels(Math.floor((x+.5)*sky.width/w),sky.height-1-Math.floor((y+.5)*sky.height/h),1,1,g.RGBA,g.UNSIGNED_BYTE,px)
  return px
 }
 function color(x,y,z){
  const [a,b]=tileCoord(ray(x+.5,y+.5),z)
  const p=pixel(x,y),target=[z*16+12,a%8*30+17,b%8*30+14]
  check(target.every((n,i)=>abs(n-p[i])<17),[z,a,b,'expected',target,'got',Array.from(p)].join(' '))
 }
 fingers.set(1,[100,150])
 move(-17.551,-149.611,.0006)
 await wait(6);clock+=200;tiles.update(clock)
 check(calls.some(([z])=>z===13),'loading paused during a gesture')
 fingers.clear();await settle()
 check(calls.some(([z])=>z===13),'missing high detail')
 color(Math.floor(ox),Math.floor(oy),13)
 check(!$('credit').hidden,'credit')
 move(-14.5,179.9999,.0006);await settle()
 color(Math.floor(ox)-150,Math.floor(oy),13)
 color(Math.floor(ox)+150,Math.floor(oy),13)
 check(calls.some(([z,x])=>z===13&&x===0)&&calls.some(([z,x])=>z===13&&x===16383),'date line')
 const count=calls.length
 await settle()
 check(count===calls.length,'cache')
 $('layer').click();tiles.update(clock+100);drawEarth()
 check($('credit').hidden&&!$('sat').checked,'toggle')
 const p=pixel(Math.floor(ox),Math.floor(oy))
 check(p[0]<130,'fallback')
 $('layer').click()
 $('preload').checked=false;resetSatellite()
 const here=xyz(33.94,-118.41),start=calls.length
 move(33.94,-118.41,.025);await settle()
 const zoom=Number(/zoom (\d+)/.exec($('satStatus').textContent)[1])
 check(zoom<13&&!calls.slice(start).some(([z])=>z>zoom),'preload off')
 $('preload').checked=true;resetSatellite();await settle()
 const [xc,yc]=tileCoord(here,zoom+1)
 const fetched=()=>calls.slice(start).filter(([z,x,y])=>z===zoom+1&&x===xc&&y===yc).length
 check(fetched()===1,'next level not ready')
 failService=true
 move(33.94,-118.41,.0125);drawEarth()
 color(Math.floor(ox),Math.floor(oy),zoom+1)
 check(fetched()===1,'redundant fetch after zoom')
 failService=false
 check(calls.some(([z])=>z>=8&&z<12),'intermediate zoom')
 check(calls.every(([z,x,y])=>y>=0&&y<2**z&&x>=0&&x<2**(z+1)),'tile bounds')
 // Even while looking away from the aircraft, prepare the opening cockpit scene.
 const before=calls.length
 delay=45;activity=clock;resetSatellite()
 for(let i=0;i<70;i++){
  await wait(4);clock+=200
  current={...current,data:[48.85,2.35,37000,460,0],hud:{track:0}}
  tiles.update(clock)
 }
 const px=Math.min(w,h)*1.18*Math.min(devicePixelRatio||1,1.6,Math.sqrt(2000000/(w*h)))*1.14
 const zHUD=Math.round(Math.log2(PI*px/(256*(37012*.3048/6371000*3.5))))
 const [a,b]=tileCoord(xyz(48.85+Math.atan(37012*.3048/6371000*3.5)/R,2.35),zHUD)
 check(calls.slice(before).some(([z,x,y])=>z===zHUD&&a===x&&b===y),'HUD anticipation')
 check(g.getError()===0,'gl')
 document.title='PASS tiles '+calls.length
}
