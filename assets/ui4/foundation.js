/* UI4 opt-in shell: delegates every operation to the existing application. */
(function(){
"use strict";
const root=document.documentElement;
const by=id=>document.getElementById(id);
const nav=by("u4-nav"),actions=by("u4-actions"),menu=by("u4-action-menu"),trigger=by("u4-action-toggle"),toggle=by("u4-switch"),legacy=by("beta-ui-switch");
if(!nav||!actions||!menu||!trigger||!toggle||!legacy)return;
let enabled=false,frame=0,observer;
function closeMenu(returnFocus=false){
 menu.hidden=true;trigger.setAttribute("aria-expanded","false");
 if(returnFocus&&!actions.hidden)trigger.focus({preventScroll:true});
}
function paint(){
 frame=0;
 const on=enabled&&root.dataset.ui4==="1";
 const member=root.dataset.identity==="member"&&root.dataset.minimal!=="1";
 const active=by("tabs").dataset.attiva||"turni";
 nav.hidden=!(on&&member);
 for(const button of nav.querySelectorAll("[data-u4-tab]")){
  const key=button.dataset.u4Tab,source=by("tab-"+key);
  button.hidden=key!=="profilo"&&(!source||source.hidden);
  if(key===active)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
 }
 const badge=by("badge-avvisi"),count=by("u4-count");
 count.hidden=badge.hidden;if(count.textContent!==badge.textContent)count.textContent=badge.textContent;
 const allowed={booking:!by("booking-home").hidden&&!by("booking-home-cta").disabled,variation:!by("stato-rich").hidden&&!by("stato-blocco").hidden,service:!by("srv-plan-item").hidden};
 for(const button of menu.querySelectorAll("[data-u4-action]"))button.hidden=!allowed[button.dataset.u4Action];
 const visible=on&&member&&active==="turni"&&by("barra-turni").hidden&&Object.values(allowed).some(Boolean);
 actions.hidden=!visible;
 if(!visible)closeMenu();
 toggle.checked=on;
}
function schedule(){if(!frame)frame=requestAnimationFrame(safePaint);}
function safePaint(){try{paint();}catch(e){fallback(e);}}
function fallback(e){console.error("UI4 shell disabled",e);enabled=false;delete root.dataset.ui4;nav.hidden=true;actions.hidden=true;toggle.checked=false;closeMenu();try{localStorage.setItem("turni-ui4","0");}catch(_){}if(observer)observer.disconnect();}
function set(on,persist=true){
 if(on&&legacy.checked)legacy.click();
 enabled=on;
 if(on)root.dataset.ui4="1";else delete root.dataset.ui4;
 if(persist)try{localStorage.setItem("turni-ui4",on?"1":"0");}catch(_){}
 if(typeof mostraTestata==="function"){mostraTestata();misuraTestata();}
 safePaint();
}
try{
 toggle.addEventListener("change",()=>{try{set(toggle.checked);}catch(e){fallback(e);}});
 legacy.addEventListener("change",()=>{if(legacy.checked&&enabled)set(false);});
 nav.addEventListener("click",event=>{
 const button=event.target.closest("[data-u4-tab]");if(!button||button.hidden)return;
 closeMenu();const key=button.dataset.u4Tab;
 if(key==="profilo")by("header-profile").click();else by("tab-"+key)?.click();
 });
 trigger.addEventListener("click",()=>{const open=menu.hidden;menu.hidden=!open;trigger.setAttribute("aria-expanded",String(open));});
 menu.addEventListener("click",event=>{
 const button=event.target.closest("[data-u4-action]");if(!button||button.hidden)return;
 const key=button.dataset.u4Action;closeMenu();
 if(key==="booking")by("booking-home-cta").click();
 else if(key==="variation")by("stato-rich").click();
 else if(key==="service")openServicePlanner();
 });
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!menu.hidden){event.preventDefault();closeMenu(true);}},true);
 document.addEventListener("pointerdown",event=>{if(!menu.hidden&&!actions.contains(event.target))closeMenu();},true);
 observer=new MutationObserver(schedule);
 observer.observe(root,{attributes:true,attributeFilter:["data-identity","data-minimal","data-ui"]});
 for(const id of ["tabs","tab-turni","tab-avvisi","tab-calendario","tab-ore","booking-home","booking-home-cta","stato-rich","stato-blocco","srv-plan-item","barra-turni","badge-avvisi"]){
 const node=by(id);if(node)observer.observe(node,{attributes:true,attributeFilter:["hidden","disabled","data-attiva"],childList:id==="badge-avvisi",characterData:id==="badge-avvisi",subtree:id==="badge-avvisi"});
 }
 let saved=false;try{saved=localStorage.getItem("turni-ui4")==="1";}catch(_){}
 set(saved,false);
}catch(e){fallback(e);}
})();
