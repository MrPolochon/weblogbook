let ifeRatePending=0,ifeRateFailure=0
function ifeRateLabel(s){
 const n=s?.hud?.simRate
 return !s?.demo&&s?.data&&Number.isFinite(n)&&n>=.0625&&n<=128?n.toLocaleString('fr-FR',{maximumFractionDigits:4})+'×':'—'
}
function ifeRateRefresh(s){
 const root=$('ife-rate'),button=$('ife-rate-reset'),value=$('ife-rate-value'),msg=$('ife-rate-message')
 root.hidden=!!s?.demo||previewOnly
 const label=ifeRateLabel(s),valid=label!=='—',normal=valid&&Math.abs(s.hud.simRate-1)<.00001
 const now=performance.now(),state=s?.hud?.rateStatus
 if(!valid||state===1||normal)ifeRatePending=0
 const waiting=state===1||now<ifeRatePending
 if(value.textContent!==label)value.textContent=label
 root.toggleAttribute('data-changed',valid&&!normal)
 button.hidden=!owner||root.hidden
 button.disabled=button.hidden||!valid||normal||waiting||s.hud.canResetRate!==1
 const text=!owner||root.hidden?'':!valid?(s?.data?'Sim Rate indisponible':''):waiting?'Retour à 1× en cours…':
    normal?(state===2?'1× confirmé par MSFS':''):state===-1||now<ifeRateFailure?'1× non confirmé. Réessaie.':
    s.hud.canResetRate!==1?'Lecture seule':''
 if(msg.textContent!==text)msg.textContent=text
}
$('ife-rate-reset').addEventListener('click',async e=>{
 e.stopPropagation()
 if(!owner||previewOnly||!current?.data||current.demo||e.currentTarget.disabled)return
 ifeRatePending=performance.now()+3500;ifeRateFailure=0
 ifeRateRefresh(current)
 try{
  const result=await api('config',{'x-ife-sim-rate':'normal'})
  if(!result?.rateAccepted)throw Error('refused')
 }catch{
  ifeRatePending=0;ifeRateFailure=performance.now()+5500
  ifeRateRefresh(current)
 }
})
