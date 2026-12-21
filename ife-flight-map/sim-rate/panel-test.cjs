const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict')
const controls={}, $=id=>controls[id]??={addEventListener(_,fn){this.click=fn},toggleAttribute(k,v){this[k]=v}}
let requests=0
const c={$,owner:true,previewOnly:false,performance:{now:()=>100},api:async (p,h)=>{assert.equal(p,'config');assert.equal(h['x-ife-sim-rate'],'normal');requests++;return {rateAccepted:true}}}
vm.runInNewContext(fs.readFileSync(__dirname+'/panel.js','utf8'),c)
const b=$('ife-rate-reset'),label=$('ife-rate-value'),msg=$('ife-rate-message')
function draw(rate,state=0,demo=false){
 c.current={data:[1],demo,hud:{simRate:rate,canResetRate:1,rateStatus:state}}
 c.ifeRateRefresh(c.current)
}
const click=()=>b.click({currentTarget:b,stopPropagation(){}})
;(async()=>{
 draw(.5);assert.equal(label.textContent,'0,5×')
 draw(4);assert.equal(b.disabled,false);await click();await click();assert.equal(requests,1)
 draw(2,1);assert(b.disabled);assert(!msg.textContent.includes('confirmé'))
 draw(1,2);assert(b.disabled);assert(msg.textContent.includes('confirmé'))
 draw(4,-1);assert(msg.textContent.includes('non confirmé'))
 draw(undefined);assert(b.disabled);assert.equal(label.textContent,'—')
 draw(2,0,true);assert($('ife-rate').hidden);await click()
 c.owner=false;draw(8);assert(b.hidden);await click();assert.equal(requests,1)
 console.log('Display, status, button, receiver OK')
})().catch(e=>{console.error(e);process.exitCode=1})
