const {spawn}=require('node:child_process'), assert=require('node:assert/strict')
const host=process.argv.includes('--host')
const app=spawn('.\\IFEFlightMap.exe',host?['--test','--host']:['--test'],{windowsHide:true})
let started=false
const watchdog=setTimeout(()=>{app.kill();console.error('Timed out');process.exitCode=1},18000)
app.on('exit',n=>{clearTimeout(watchdog);if(!started){console.error('Early exit',n);process.exitCode=1}})
app.stderr.on('data',s=>console.error(String(s).slice(0,500)))
app.stdout.on('data', async data=>{
 if(started)return
 const match=String(data).match(/(http:\/\/127\.0\.0\.1:\d+)\/#(\S+)/)
 if(!match)return
 started=true
 const [,url,authorization]=match
 const request=(path,headers={})=>fetch(url+'/'+path,{headers:{authorization,...headers}})
 async function get(path,headers){
   const response=await request(path,headers)
   assert.equal(response.status,200,path+' '+response.status)
   return response.json()
 }
 try{
   const conf=await get('config')
   assert.equal(conf.version,'1.9.2')
   assert.ok((await (await request('app.js')).text()).includes('vatNotice'))
   const js=await (await request('app.js')).text()
   new Function(js)
   assert.ok(js.includes('ifeRateRefresh(s)'))
   assert.ok((await (await request('')).text()).includes('ife-rate-reset'))
   const reset={'x-ife-sim-rate':'normal'}
   assert.equal((await get('config',reset)).rateAccepted,false)
   console.log('config, UI & demo interlock OK')
   const h={netver:'1',watchid:'',vatid:'',limits:'60,30,30,30,60',atcnet:'off',atcmin:'8',vatwait:'90',vprelay:'1'}
   const watch=await get('watch',h)
   assert.equal(watch.networks.minutes,8)
   assert.equal(watch.networks.wait,90)
   assert.equal(watch.networks.relay,true)
   await get('mode',{source:'live'})
   const state=await get('state')
   assert.ok(!state.demo)
   assert.equal(state.watch.networks.minutes,8)
   assert.equal(state.watch.networks.relay,true)
   assert.equal((await get('config',reset)).rateAccepted,false)
   console.log('settings, live state and no flight interlock OK')
   if(host){
     const guest=await get('join',{pin:conf.code})
     assert.equal((await get('state',{authorization:guest})).watch.networks.minutes,8)
     const refused=await request('watch',{...h,authorization:guest,atcmin:'12'})
     assert.equal(refused.status,403)
     assert.equal((await request('config',{...reset,authorization:guest})).status,403)
     assert.equal((await get('state',{authorization:guest})).watch.networks.minutes,8)
     console.log('paired receiver view OK, host-only settings OK')
   }
   const denied=await request('watch',{...h,authorization:'',atcmin:'2'})
   assert.ok(!denied.ok)
   console.log('unauthenticated configuration rejected')
 }catch(e){console.error(e);process.exitCode=1}finally{app.kill()}
})

