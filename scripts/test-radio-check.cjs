const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
function load(file,deps={}) {
  const mod={exports:{}};
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',code)(name=>deps[name]||require(name),mod,mod.exports);
  return mod.exports;
}
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function harness({level=0.2,denied=false,delayed=false,failed=false,blocked=false,noReturn=false}={}) {
  const originals=Object.fromEntries(['fetch','navigator','AudioContext','MediaStream','MediaRecorder','document'].map(k=>[k,Object.getOwnPropertyDescriptor(global,k)]));
  const events=[],states=[],rooms=[],recordings=[],elements=[];
  let permission;
  function track(id) {const t=new EventTarget();Object.assign(t,{id,kind:'audio',enabled:true,stopped:false,stop(){this.stopped=true;events.push('stop:'+id);}});return t;}
  const local=track('local-hardware'),remote=track('server-return');
  global.MediaStream=class {constructor(tracks){this.tracks=tracks;}getTracks(){return this.tracks;}getAudioTracks(){return this.tracks;}};
  const microphone=new MediaStream([local]);
  Object.defineProperty(global,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia:async()=>{
    if(denied)throw Object.assign(new Error('denied'),{name:'NotAllowedError'});
    if(delayed)await new Promise(resolve=>{permission=resolve;});
    return microphone;
  }}}});
  global.AudioContext=class {
    state='running';currentTime=0;
    async resume(){}
    async close(){this.state='closed';}
    createMediaStreamSource(stream){return{connect:node=>node,disconnect(){},stream};}
    createGain(){return{gain:{value:0},connect:node=>node,disconnect(){}};}
    createMediaStreamDestination(){return{stream:new MediaStream([track('gated-microphone')])};}
    createAnalyser(){return{fftSize:2048,getFloatTimeDomainData(data){data.fill(level);},disconnect(){}};}
  };
  global.MediaRecorder=class {
    state='inactive';mimeType='audio/webm';
    constructor(stream){this.stream=stream;recordings.push(this);}
    start(){this.state='recording';events.push('record:'+this.stream.getTracks()[0].id);}
    stop(){if(this.state==='inactive')throw new Error('stopped twice');this.state='inactive';queueMicrotask(()=>{this.ondataavailable?.({data:new Blob(['returned-voice'])});this.onstop?.();});}
  };
  global.document={createElement:()=>{
    const el={muted:false,sink:'',volume:1,setAttribute(){},removeAttribute(){},load(){},pause(){events.push('pause');},
      async setSinkId(id){this.sink=id;events.push('sink:'+id);},
      async play(){events.push('play');assert.equal(local.stopped,true,'microphone stopped before playing');assert.equal(rooms.every(r=>r.closed),true);assert.equal(this.sink,'headset');if(blocked)throw new Error('autoplay');}};
    elements.push(el);return el;
  }};
  global.fetch=async(_url,options)=>{assert.deepEqual(JSON.parse(options.body),{roomName:'vhf-136975',radioTest:true,participantName:'Test microphone'});return Response.json({token:'publisher',echoToken:'receiver',canPublish:true,url:'wss://radio.test/connect'});};
  class Room {
    handlers={};closed=false;
    constructor(){rooms.push(this);}
    on(event,fn){this.handlers[event]=fn;}
    removeAllListeners(){this.handlers={};}
    localParticipant={publishTrack:async t=>{events.push('publish:'+t.mediaStreamTrack.id);}};
    async connect(_url,token,options){events.push('join:'+token);if(failed)throw new Error('transport failed');if(token==='receiver'){assert.equal(options.canPublish,false);if(!noReturn)this.handlers.track({mediaStreamTrack:remote});}}
    async disconnect(){this.closed=true;}
  }
  class LocalAudioTrack {constructor(track){this.mediaStreamTrack=track;}stop(){this.mediaStreamTrack.stop();}}
  const mod=load('src/lib/radio-check.ts',{
    '@/lib/cloudflare/client':{Room,LocalAudioTrack,RoomEvent:{Disconnected:'disconnect',TrackSubscribed:'track'}},
    '@/lib/vhf-frequencies':load('src/lib/vhf-frequencies.ts'),
    '@/lib/radio-microphone':load('src/lib/radio-microphone.ts'),
    '@/lib/radio-output':load('src/lib/radio-output.ts'),
    '@/lib/radio-playback':load('src/lib/radio-playback.ts'),
  });
  const check=new mod.RadioCheck(s=>states.push(s),()=>{});
  return {check,states,events,rooms,recordings,elements,local,remote,allow:()=>permission(),restore(){check.close();for(const[k,d]of Object.entries(originals)){if(d)Object.defineProperty(global,k,d);else delete global[k];}}};
}

test('test records the SFU return, closes the microphone after five seconds, then plays on selected output',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});const h=harness();
  try {
    const run=h.check.start('selected-mic','headset',0.8,false);await flush();
    assert.equal(h.states.at(-1).phase,'recording');
    assert.equal(h.recordings[0].stream.getTracks()[0],h.remote);
    assert.equal(h.local.enabled,true);
    assert.equal(h.events.includes('play'),false);
    t.mock.timers.tick(5000);await flush();
    assert.equal(h.local.stopped,true);
    assert.equal(h.states.at(-1).phase,'returning');
    assert.equal(h.events.includes('play'),false);
    t.mock.timers.tick(750);await run;
    assert.equal(h.states.at(-1).phase,'playing');
    assert.ok(h.events.indexOf('stop:local-hardware')<h.events.indexOf('play'));
    assert.equal(h.remote.stopped,false,'do not stop another participant track directly');
    h.check.close();assert.equal(h.elements[0].onended,null);
  } finally {h.restore();t.mock.timers.reset();}
});
test('silence never reports success or plays a local fallback',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});const h=harness({level:0});
  try {const run=h.check.start('','headset',1,false);await flush();t.mock.timers.tick(5000);t.mock.timers.tick(750);await run;
    assert.equal(h.states.at(-1).phase,'silent');assert.equal(h.events.includes('play'),false);
  } finally {h.restore();t.mock.timers.reset();}
});
test('OFF while recording stops capture, both connections and every pending playback',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});const h=harness();
  try {const run=h.check.start('','headset',1,false);await flush();h.check.close();t.mock.timers.tick(100000);await run;
    assert.equal(h.local.stopped,true);assert.ok(h.rooms.every(r=>r.closed));assert.equal(h.events.includes('play'),false);
  } finally {h.restore();t.mock.timers.reset();}
});
test('late microphone permission after OFF cannot connect or publish',async()=>{
  const h=harness({delayed:true});
  try {const run=h.check.start('','headset',1,false);await flush();h.check.close();h.allow();await run;
    assert.equal(h.local.stopped,true);assert.equal(h.rooms.length,0);assert.equal(h.recordings.length,0);
  } finally {h.restore();}
});
test('denied permission and failed transport show errors without recording',async()=>{
  for(const options of [{denied:true},{failed:true}]) {const h=harness(options);
    try {await h.check.start('','headset',1,false);assert.equal(h.states.at(-1).phase,'error');assert.equal(h.recordings.length,0);assert.ok(h.rooms.every(r=>r.closed));}
    finally {h.restore();}
  }
});
test('autoplay rejection keeps the received recording available for an explicit replay',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});const h=harness({blocked:true});
  try {const run=h.check.start('','headset',1,false);await flush();t.mock.timers.tick(5000);t.mock.timers.tick(750);await run;
    assert.equal(h.states.at(-1).phase,'ready');assert.match(h.states.at(-1).message,/Clique sur Écouter/);assert.ok(h.elements[0].src.startsWith('blob:'));
  } finally {h.restore();t.mock.timers.reset();}
});

test('missing SFU return times out without transmitting or recording locally',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});const h=harness({noReturn:true});
  try {const run=h.check.start('','headset',1,false);await flush();assert.equal(h.local.enabled,false);
    t.mock.timers.tick(15000);await run;
    assert.equal(h.states.at(-1).phase,'error');assert.match(h.states.at(-1).message,/Aucun retour du serveur/);
    assert.equal(h.recordings.length,0);assert.equal(h.local.stopped,true);assert.ok(h.rooms.every(r=>r.closed));
  } finally {h.restore();t.mock.timers.reset();}
});

test('administrators cannot assign the diagnostic channel to an operational position',async()=>{
  let writes=0;
  const auth={getUser:async()=>({data:{user:{id:'admin'}}})};
  const admin={from:table=>({select(){return this;},eq(){return this;},async single(){return{data:{role:'admin'}};},
    async maybeSingle(){return{data:{aeroport:'TEST',position:'Tower'}};},insert(){writes++;return this;},update(){writes++;return this;}})};
  const api=load('src/app/api/vhf/frequencies/route.ts',{
    'next/server':{NextResponse:{json:Response.json}},
    '@/lib/supabase/server':{createClient:async()=>({auth})},
    '@/lib/supabase/admin':{createAdminClient:()=>admin},
    '@supabase/supabase-js':{createClient:()=>({auth})},
    '@/lib/vhf-frequencies':load('src/lib/vhf-frequencies.ts'),
    '@/lib/official-vhf':{isOfficialAssignment:()=>false,publishedRadioAssignments:()=>[]},
  });
  for(const method of ['POST','PATCH']) {
    const request=new Request('https://site.test/api/vhf/frequencies',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify({id:'custom',aeroport:'TEST',position:'Tower',frequency:'136.975'})});
    assert.equal((await api[method](request)).status,409);
  }
  assert.equal(writes,0);
});
