(()=>{'use strict';let epoch=0,uid=null;
const ID2='owner104',LABEL2='Pre-Market Swing + POI Model 🔒';
(function(){['pdArrayStyle','pmStyle','pmStyle2'].forEach(id=>{const o=document.getElementById(id);if(o)o.remove();});const st=document.createElement('style');st.id='pmStyle3';st.textContent='.cl-model-picker47 .chip[data-entry-model="owner57"],.cl-model-picker47 .chip[data-entry-model="owner104"]{order:-1}';document.head.appendChild(st);})();
if(!SETUPS[ID2])SETUPS[ID2]={id:ID2,label:'Pre-Market Swing + POI Model',steps:[]};

/* دلیل ورود اجباری برای هر دو مدل شخصی */
if(!window.__ownerReasonHook2){window.__ownerReasonHook2=true;document.addEventListener('submit',e=>{
 if(e.target.id!=='tradeForm'||(formSetupId!=='owner57'&&formSetupId!==ID2))return;
 if(formSetupId===ID2&&!window.ownerChecklist104){e.preventDefault();e.stopImmediatePropagation();showToast('ابتدا دسترسی مدل خصوصی باید تأیید شود.');return;}
 const f=document.getElementById('f-entryReason');
 if(f&&!f.value.trim()){e.preventDefault();e.stopImmediatePropagation();const det=f.closest('details');if(det)det.open=true;f.focus();f.scrollIntoView({behavior:'smooth',block:'center'});showToast('دلیل ورود را بنویس.');}
},true);}

if(typeof buildFormChecklist==='function'&&!window.__ownerDefaultHook){window.__ownerDefaultHook=true;const orig=buildFormChecklist;window.buildFormChecklist=function(id,checked){if(id==='cisd48'&&!checked&&window.ownerChecklist57)id='owner57';return orig(id,checked);};}

/* اتصال مدل دوم به ژورنال */
if(!window.__owner104Hooks){window.__owner104Hooks=true;
 const m2=()=>window.ownerChecklist104;
 const oSteps=modelSteps47;window.modelSteps47=function(id,state){if(id===ID2&&m2()){m2().render(state);return m2().steps(state);}return oSteps(id,state);};
 const oDone=stepDone;window.stepDone=function(step,state){if(state&&state._model47===ID2)return !!state[step.items?.[0]?.key];return oDone(step,state);};
 const oBlocks=renderChecklistBlocks;window.renderChecklistBlocks=function(steps,state,ns){
  if(ns&&ns.endsWith(':'+ID2)){const m=m2();if(!m)return '<p>در حال بررسی دسترسی مدل خصوصی؛ تا دریافت مدل، ثبت تغییرات ممکن نیست.</p>';
   return '<div class="cl-model-picker47"><strong>مدل ورود</strong><div class="chips">'+SETUP_ORDER.map(id=>'<button type="button" class="chip '+(id===ID2?'on':'')+'" aria-pressed="'+(id===ID2)+'" data-entry-model="'+id+'">'+SETUPS[id].label+'</button>').join('')+'</div></div><div class="owner60">'+m.render(state)+'</div>';}
  return oBlocks(steps,state,ns);};
 const oWire=wireChecklist;window.wireChecklist=function(el,steps,state,after){if(state&&state._model47===ID2&&m2())m2().wire(el,state,()=>{if(el.id==='formChecklist')setTradeSymbol('NQ');after();});return oWire(el,steps,state,after);};
 const oForm=renderFormChecklist;window.renderFormChecklist=function(){if(formSetupId===ID2){if(tradeSymbol(document.getElementById('f-symbol').value)!=='NQ')setTradeSymbol('NQ');formChecklistState.symbol='NQ';}return oForm();};
 document.getElementById('f-symbol').addEventListener('change',()=>{if(formSetupId===ID2){setTradeSymbol('NQ');renderFormChecklist();}});
}

function redraw(){renderFormChecklist();renderStandaloneChecklist();}
function clear(){epoch++;uid=null;window.ownerChecklist57=null;window.ownerChecklist104=null;
 for(const id of ['owner57',ID2]){const i=SETUP_ORDER.indexOf(id);if(i>=0)SETUP_ORDER.splice(i,1);if(formSetupId===id){formSetupId='cisd48';formChecklistState={};}if(currentSetupId===id)currentSetupId='cisd48';delete standaloneChecklistState[id];}
 SETUPS.owner57={id:"owner57",label:"Pre-Market Swing Model",steps:[]};SETUPS[ID2]={id:ID2,label:'Pre-Market Swing + POI Model',steps:[]};redraw();}
function makeDefault(){const empty=o=>!o||Object.keys(o).every(k=>k==='_model47');if(formSetupId==='cisd48'&&empty(formChecklistState)&&editingTradeId==null){formSetupId='owner57';formChecklistState={_model47:'owner57'};}if(currentSetupId==='cisd48'&&empty(standaloneChecklistState.cisd48)){currentSetupId='owner57';}}
function build(src){const m=new Function(src)();if(!m?.render||!m?.wire||!m?.steps)throw Error('Invalid private model');return m;}
async function load(){const n=++epoch;try{
 const {data:a,error:e}=await supabaseClient.auth.getUser();if(n!==epoch)return;if(e||!a.user){clear();return;}
 if(uid===a.user.id&&window.ownerChecklist57)return;
 const [r1,r2]=await Promise.all([supabaseClient.rpc('journal_owner_checklist_v70'),supabaseClient.rpc('journal_owner_checklist_v104')]);if(n!==epoch)return;
 if(r1.error||!r1.data){clear();return;}
 window.ownerChecklist57=build(r1.data);
 SETUPS.owner57={id:'owner57',label:'Pre-Market Swing Model 🔒',accent:'amber',steps:[]};
 let j=SETUP_ORDER.indexOf('owner57');if(j>=0)SETUP_ORDER.splice(j,1);SETUP_ORDER.unshift('owner57');
 j=SETUP_ORDER.indexOf(ID2);if(j>=0)SETUP_ORDER.splice(j,1);
 window.ownerChecklist104=null;
 if(!r2.error&&r2.data){try{window.ownerChecklist104=build(r2.data);SETUPS[ID2]={id:ID2,label:LABEL2,accent:'amber',steps:[]};SETUP_ORDER.splice(1,0,ID2);}catch{window.ownerChecklist104=null;}}
 uid=a.user.id;makeDefault();redraw();
}catch{if(n===epoch)clear();}}
supabaseClient.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(uid&&session?.user?.id&&session.user.id!==uid))clear();setTimeout(load,0)});window.addEventListener('offline',clear);window.addEventListener('online',load);setInterval(load,60000);load();})();