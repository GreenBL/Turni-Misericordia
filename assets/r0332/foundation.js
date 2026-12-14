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
const desktopMedia=matchMedia("(min-width:1000px) and (hover:hover) and (pointer:fine)");
let selectedDate="",allDays=desktopMedia.matches,weekSignature="";
function paintWeek(on,member,active){
 const box=by("u4-week"),days=by("u4-week-days"),board=by("settimana");
 const ready=on&&member&&active==="turni"&&S.pronto&&S.bloccati&&settimanaValida(S.settimana);
 box.hidden=!ready;
 if(!ready){for(const node of board.children)node.removeAttribute("data-u4-away");return;}
 const today=giornoRoma(),dates=GIORNI.map((_,i)=>spostaData(S.settimana,i));
 if(!dates.includes(selectedDate)){selectedDate=dates.includes(today)?today:dates[0];allDays=desktopMedia.matches;}
 by("u4-week-period").textContent=periodoSettimana(S.settimana);by("u4-week-status").textContent="Definitiva";
 const own=dates.map((date,i)=>["M","P"].some(t=>nomiTurno(i+"-"+t).includes(localIdentity)));
 by("u4-week-own").textContent=own.filter(Boolean).length+" giorni con i tuoi turni";
 const signature=JSON.stringify([dates,today,own,selectedDate,allDays]);
 if(signature!==weekSignature){weekSignature=signature;const previous=document.activeElement?.dataset?.u4Date;days.replaceChildren(...dates.map((date,i)=>{const b=document.createElement("button");b.type="button";b.dataset.u4Date=date;b.setAttribute("aria-pressed",String(!allDays&&date===selectedDate));b.setAttribute("aria-label",GIORNI[i]+" "+dataIT(date)+(own[i]?", hai un turno":""));if(date===today)b.setAttribute("aria-current","date");const weekday=document.createElement("small"),number=document.createElement("strong"),dot=document.createElement("i");weekday.textContent=GIORNI[i].slice(0,3);number.textContent=String(Number(date.slice(-2)));dot.className=own[i]?"mine":"";b.append(weekday,number,dot);return b;}));if(previous)Array.from(days.children).find(b=>b.dataset.u4Date===previous)?.focus({preventScroll:true});}
 by("u4-week-all").setAttribute("aria-pressed",String(allDays));by("u4-week-all").textContent=allDays?"Giorno singolo":"Tutta la settimana";
 const cards=Array.from(board.children).filter(el=>el.classList.contains("sg"));
 for(const card of cards)for(const person of card.querySelectorAll(".sg-nome")){const name=person.querySelector(".shift-person-copy>span");if(name&&name.textContent.trim().toLocaleUpperCase("it")===localIdentity.toLocaleUpperCase("it"))person.dataset.u4Own="1";else person.removeAttribute("data-u4-own");}
 cards.forEach((card,i)=>{if(cards.length===7&&!allDays&&dates[i]!==selectedDate)card.dataset.u4Away="1";else card.removeAttribute("data-u4-away");});
}
function paintTop(on,member){
 const group=by("u4-top-controls");group.hidden=!(on&&member);
 for(const button of group.querySelectorAll("[data-u4-top]")){const source=by(button.dataset.u4Top);button.hidden=!source||source.hidden||source.disabled;if(source&&button.dataset.u4Top==="desktop-fullscreen"){const label=source.getAttribute("aria-label")||"Schermo intero";button.setAttribute("aria-label",label);button.title=label;button.setAttribute("aria-pressed",source.getAttribute("aria-pressed")||"false");const path=source.querySelector("path");if(path)button.querySelector("path")?.setAttribute("d",path.getAttribute("d"));}}
 for(const heading of document.querySelectorAll(".u4-page-intro"))heading.hidden=!(on&&member);
 const period=by("u4-period-caption");if(period){const value=S.pronto&&settimanaValida(S.settimana)?periodoSettimana(S.settimana):"Programma settimanale";if(period.textContent!==value)period.textContent=value;}
}
function paint(){
 frame=0;
 const on=enabled&&root.dataset.ui4==="1";
 const member=root.dataset.identity==="member"&&root.dataset.minimal!=="1";
 const active=by("tabs").dataset.attiva||"turni";
 if(on&&member){const title=by("testata").querySelector(".titoli h1");if(title)title.textContent=({turni:"Turni",avvisi:"Avvisi",calendario:"Eventi",ore:"Ore"})[active]||"Turni";}else{const title=by("testata").querySelector(".titoli h1");if(title)title.textContent="Servizio Civile";}
 nav.hidden=!(on&&member);
 for(const button of nav.querySelectorAll("[data-u4-tab]")){
  const key=button.dataset.u4Tab,source=by("tab-"+key);
  button.hidden=key!=="profilo"&&(!source||source.hidden);
  if(key===active)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
 }
 const badge=by("badge-avvisi"),count=by("u4-count");
 count.hidden=badge.hidden;if(count.textContent!==badge.textContent)count.textContent=badge.textContent;nav.querySelector('[data-u4-tab="avvisi"]')?.setAttribute("aria-label",by("tab-avvisi").getAttribute("aria-label")||"Avvisi");
 const allowed={booking:!by("booking-home").hidden&&!by("booking-home-cta").disabled,variation:!by("stato-rich").hidden&&!by("stato-blocco").hidden,service:!by("srv-plan-item").hidden};
 for(const button of menu.querySelectorAll("[data-u4-action]"))button.hidden=!allowed[button.dataset.u4Action];
 const visible=on&&member&&active==="turni"&&by("barra-turni").hidden&&Object.values(allowed).some(Boolean);
 actions.hidden=!visible;
 if(!visible)closeMenu();
 toggle.checked=on;
 paintWeek(on,member,active);
 paintTop(on,member);
}
function schedule(){if(!frame)frame=requestAnimationFrame(safePaint);}
function safePaint(){try{paint();}catch(e){fallback(e);}}
function fallback(e){by("u4-top-controls").hidden=true;for(const heading of document.querySelectorAll(".u4-page-intro"))heading.hidden=true;by("u4-week").hidden=true;for(const node of by("settimana").children)node.removeAttribute("data-u4-away");const title=by("testata").querySelector(".titoli h1");if(title)title.textContent="Servizio Civile";console.error("UI4 shell disabled",e);enabled=false;delete root.dataset.ui4;nav.hidden=true;actions.hidden=true;toggle.checked=false;closeMenu();try{localStorage.setItem("turni-ui4","0");}catch(_){}if(observer)observer.disconnect();}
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
 by("u4-week-days").addEventListener("click",e=>{const b=e.target.closest("[data-u4-date]");if(!b)return;selectedDate=b.dataset.u4Date;allDays=false;safePaint();});
 by("u4-week-all").addEventListener("click",()=>{allDays=!allDays;safePaint();});
 by("u4-top-controls").addEventListener("click",e=>{const b=e.target.closest("[data-u4-top]");if(b&&!b.hidden)by(b.dataset.u4Top)?.click();});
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
 const desktopChange=()=>{allDays=desktopMedia.matches;weekSignature="";safePaint();};
 if(desktopMedia.addEventListener)desktopMedia.addEventListener("change",desktopChange);else desktopMedia.addListener(desktopChange);
 observer=new MutationObserver(schedule);
 observer.observe(root,{attributes:true,attributeFilter:["data-identity","data-minimal","data-ui"]});
 for(const id of ["tabs","tab-turni","tab-avvisi","tab-calendario","tab-ore","booking-home","booking-home-cta","stato-rich","stato-blocco","srv-plan-item","barra-turni","badge-avvisi"]){
 const node=by(id);if(node)observer.observe(node,{attributes:true,attributeFilter:["hidden","disabled","data-attiva"],childList:id==="badge-avvisi",characterData:id==="badge-avvisi",subtree:id==="badge-avvisi"});
 }
 for(const id of ["installa","desktop-fullscreen","guest-saver-launch","apri-push","apri-tenda","apri-impostazioni","top-settimana"]){observer.observe(by(id),{attributes:true,attributeFilter:["hidden","disabled","aria-pressed"],childList:id==="top-settimana",characterData:id==="top-settimana",subtree:id==="top-settimana"});}
 observer.observe(by("settimana"),{childList:true});
 observer.observe(by("sez-settimana"),{attributes:true,attributeFilter:["hidden"]});
 let saved=false;try{saved=localStorage.getItem("turni-ui4")==="1";}catch(_){}
 set(saved,false);
}catch(e){fallback(e);}
})();

/* Read-only desktop supervisor: same rendered data, local navigation only. */
(function(){
"use strict";
const root=document.documentElement,nav=document.getElementById("sup-desktop-nav"),board=document.getElementById("supervisor-next");
if(!nav||!board)return;
const media=matchMedia("(min-width:1000px) and (hover:hover) and (pointer:fine)");
let page="current";
function active(){return media.matches&&root.dataset.role==="supervisor"&&root.dataset.ui4==="1"&&!board.hidden;}
function paint(){
 const on=active();nav.hidden=!on;
 if(!on){delete root.dataset.supDesktop;delete board.dataset.supPage;return;}
 root.dataset.supDesktop="1";board.dataset.supPage=page;
 nav.querySelectorAll("[data-sup-target]").forEach(b=>{if(b.dataset.supTarget===page)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
 for(const [action,id] of [["saver","guest-saver-launch"],["fullscreen","desktop-fullscreen"]]){const btn=nav.querySelector('[data-sup-action="'+action+'"]'),source=document.getElementById(id);if(btn&&source){btn.hidden=source.hidden;if(action==="fullscreen"){const label=source.getAttribute("aria-label")||"Schermo intero";btn.querySelector("[data-full-label]").textContent=label;btn.setAttribute("aria-pressed",source.getAttribute("aria-pressed")||"false");}}}
 const count=document.getElementById("sup-desktop-count"),pending=(S.richieste||[]).filter(r=>r.stato==="aperta").length;
 count.hidden=!pending;count.textContent=pending>9?"9+":String(pending);
}
function safe(){try{paint();}catch(e){nav.hidden=true;delete root.dataset.supDesktop;delete board.dataset.supPage;console.error("Supervisor desktop shell",e);}}
nav.addEventListener("click",e=>{
 const b=e.target.closest("button");if(!b||!active())return;
 if(b.dataset.supTarget){page=b.dataset.supTarget;safe();window.scrollTo(0,0);}
 else if(b.dataset.supAction){const ids={utilities:"apri-tenda",settings:"apri-impostazioni",profile:"header-profile",saver:"guest-saver-launch",fullscreen:"desktop-fullscreen"};document.getElementById(ids[b.dataset.supAction])?.click();}
});
const observer=new MutationObserver(safe);
observer.observe(root,{attributes:true,attributeFilter:["data-role","data-ui4","data-identity"]});
observer.observe(board,{attributes:true,attributeFilter:["hidden"]});for(const id of ["guest-saver-launch","desktop-fullscreen"]){const b=document.getElementById(id);if(b)observer.observe(b,{attributes:true,attributeFilter:["hidden","aria-pressed"]});}
if(media.addEventListener)media.addEventListener("change",safe);else media.addListener(safe);
window.__supDesktopPaint=safe;safe();
})();

/* Desktop fullscreen preference; use a trusted first click if automatic entry is blocked. */
(function(){
"use strict";
const root=document.documentElement,group=document.getElementById("u4-desktop-settings"),toggle=document.getElementById("u4-autofull");
if(!group||!toggle)return;
const key="turni-u4-autofull",media=matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)");
const enter=root.requestFullscreen||root.webkitRequestFullscreen;
const active=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
let attempted=false,armed=false,pending=false,enabled=false;
try{enabled=localStorage.getItem(key)==="1";}catch(e){}
toggle.checked=enabled;
function supported(){return media.matches&&!!enter&&(document.fullscreenEnabled!==false||!!root.webkitRequestFullscreen);}
function eligible(){return supported()&&root.dataset.ui4==="1"&&root.dataset.identity!=="unset"&&!!root.dataset.identity&&root.dataset.minimal!=="1"&&S.pronto&&!authEnding;}
function request(){
 if(!eligible()||active()||pending)return;
 pending=true;
 try{Promise.resolve(enter.call(root)).then(()=>{pending=false;armed=false;},()=>{pending=false;armed=true;});}catch(e){pending=false;armed=true;}
}
function paint(){
 group.hidden=!supported()||root.dataset.ui4!=="1";
 if(!enabled||!eligible()){armed=false;return;}
 if(!attempted&&!active()){attempted=true;armed=true;request();}
}
function gesture(e){
 if(!e.isTrusted||!enabled||(!armed&&attempted)||!eligible()||active())return;
 if(e.target.closest('input,textarea,select,button[data-u4-top="desktop-fullscreen"],button[data-sup-action="fullscreen"],#desktop-fullscreen,#gs-fullscreen,#gs-exit'))return;
 armed=false;attempted=true;
 // A rejected trusted request must not keep retrying on every click.
 try{Promise.resolve(enter.call(root)).catch(()=>{});}catch(e){}
}
toggle.addEventListener("change",()=>{enabled=toggle.checked;try{localStorage.setItem(key,enabled?"1":"0");}catch(e){}attempted=false;armed=false;if(enabled)paint();});
document.addEventListener("click",gesture,true);
document.addEventListener("fullscreenchange",()=>{if(active()){armed=false;attempted=true;}});
document.addEventListener("webkitfullscreenchange",()=>{if(active()){armed=false;attempted=true;}});
const observer=new MutationObserver(paint);observer.observe(root,{attributes:true,attributeFilter:["data-ui4","data-identity","data-minimal","data-auth","data-role"]});
const watch=document.getElementById("startup-splash");if(watch)observer.observe(watch,{attributes:true,attributeFilter:["hidden","class"]});
if(media.addEventListener)media.addEventListener("change",paint);else media.addListener(paint);
window.addEventListener("load",paint,{once:true});paint();
})();

/* UI4 settings page: reuse existing controls, lifecycle and saved preferences. */
(function(){
 const root=document.documentElement,panel=document.getElementById("settings-panel"),sheet=document.getElementById("settings-sheet");
 if(!panel||!sheet)return;
 const head=sheet.querySelector(".tenda-testa"),close=document.getElementById("settings-close"),title=document.getElementById("settings-title");
 const seasonal=document.getElementById("xmas-settings"),desktop=document.getElementById("u4-desktop-settings"),siri=document.getElementById("siri-settings");
 const headings=[...sheet.querySelectorAll(":scope > .settings-section")];
 const appearance=headings.find(n=>n.textContent==="Aspetto"),experimental=headings.find(n=>n.textContent==="Funzionalità sperimentali"),application=headings.find(n=>n.textContent==="Applicazione");
 const seasonTitle=document.createElement("p");seasonTitle.className="settings-section u4-settings-only";seasonTitle.textContent="Personalizzazione";seasonal.before(seasonTitle);
 const version=document.createElement("p");version.className="settings-note u4-settings-only u4-settings-version";version.textContent="Versione "+APP_BUILD;sheet.querySelector(".settings-note").after(version);
 const beta=document.getElementById("beta-ui-switch").closest(".settings-row"),u4=document.getElementById("u4-switch").closest(".settings-row");
 const icon=document.createElement("span");icon.className="settings-icon u4-settings-only";icon.setAttribute("aria-hidden","true");icon.textContent="4";u4.prepend(icon);
 const back=document.createElement("span");back.className="u4-settings-only u4-settings-back";back.textContent="Indietro";close.append(back);
 function mark(node,order){if(node)node.style.setProperty("--u4-settings-order",order);}
 mark(head,0);mark(appearance,10);mark(appearance?.nextElementSibling,11);mark(seasonTitle,20);mark(seasonal,21);mark(desktop,30);mark(siri,40);mark(application,50);mark(application?.nextElementSibling,51);mark(experimental,60);mark(beta.parentElement,61);mark(u4.parentElement,62);mark(sheet.querySelector(".settings-note"),70);mark(version,71);
 function sync(){const on=root.dataset.ui4==="1";close.setAttribute("aria-label",on?"Indietro":"Chiudi");seasonTitle.hidden=!on||seasonal.hidden;version.hidden=!on;icon.hidden=!on;back.hidden=!on;}
 new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:["data-ui4"]});
 new MutationObserver(sync).observe(seasonal,{attributes:true,attributeFilter:["hidden"]});
 sync();
})();

/* UI4 shared fragment navigation: preserve the existing close handlers and validation. */
(function(){
 const root=document.documentElement;
 const configs=[
 ["settings-panel","settings-sheet","settings-title","settings-close"],
 ["tenda","tenda-pannello","tenda-titolo","tenda-chiudi"],
 ["push-panel","push-sheet","push-title","push-close"],
 ["richiesta","rq-foglio","rq-titolo","rq-annulla"],
 ["servizio","srv-foglio","srv-title","srv-cancel"],
 ["sposta","sp-foglio","sp-titolo","sp-annulla"],
 ["scrivi","sh-foglio","scrivi-titolo","sh-annulla"],
 ["cal-modal","cal-sheet","cal-modal-title","cal-cancel"]
 ];
 const pages=[];
 for(const [id,sheetId,titleId,closeId] of configs){
  const panel=document.getElementById(id),sheet=document.getElementById(sheetId),title=document.getElementById(titleId),close=document.getElementById(closeId);
  if(!panel||!sheet||!title||!close)continue;
  panel.classList.add("u4-fragment");sheet.classList.add("u4-fragment-sheet");
  if(id==="settings-panel"){pages.push({panel});continue;}
  if(id==="tenda"){
   const header=title.parentElement;header.classList.add("u4-fragment-head");close.classList.add("u4-fragment-back");
   const label=document.createElement("span");label.className="u4-fragment-only";label.textContent="Indietro";close.append(label);
  }else{
   // Keep the original title and form hierarchy; insert a separate navigation action.
   const back=document.createElement("button");back.type="button";back.className="u4-fragment-only u4-fragment-back u4-fragment-newback";back.textContent="Indietro";
   back.addEventListener("click",()=>close.click());title.before(back);title.classList.add("u4-fragment-title");
  }
  pages.push({panel});
 }
 for(const id of ["profile-panel","booking-panel","vista","admin","hours-tool","stampa-sede"]){
  const panel=document.getElementById(id);if(panel)panel.classList.add("u4-fragment-existing");
 }
 // The push permission reminder remains a lightweight sheet, not a navigation page.
 function sync(){const on=root.dataset.ui4==="1";for(const {panel} of pages){const page=on&&!(panel.id==="push-panel"&&panel.dataset.reminder==="1");panel.classList.toggle("u4-fragment-active",page);}}
 new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:["data-ui4"]});
 const push=document.getElementById("push-panel");if(push)new MutationObserver(sync).observe(push,{attributes:true,attributeFilter:["data-reminder"]});
 sync();
})();

/* UI4: only back navigation floats; large titles and contextual tools scroll. */
(function(){
 const root=document.documentElement,by=id=>document.getElementById(id);
 const moves=[],labels=[];
 function relocate(node,destination,after=false){
  if(!node||!destination)return;
  const marker=document.createComment("original fragment position");node.before(marker);
  moves.push({node,destination,marker,after});
 }
 function backLabel(id){
  const button=by(id);if(!button)return;
  const span=document.createElement("span");span.className="u4-compact-back-label";span.textContent="Indietro";button.append(span);button.classList.add("u4-compact-back");
  labels.push(span);
 }
 for(const [titleId,closeId] of [["settings-title","settings-close"],["tenda-titolo","tenda-chiudi"]]){
  const title=by(titleId);if(!title)continue;
  const head=title.parentElement;head.classList.add("u4-back-only-header");
  title.classList.add("u4-scrolling-title");
  if(titleId==="settings-title")title.style.setProperty("--u4-settings-order","1");
  relocate(title,head,true);
 }
 const profile=by("profile-title"),profileBody=by("profile-page-content");
 if(profile&&profileBody){profile.classList.add("u4-scrolling-title");relocate(profile,profileBody);}
 const booking=by("booking-title"),bookingBody=document.querySelector("#booking-scroll .booking-content");
 if(booking&&bookingBody){booking.classList.add("u4-scrolling-title");relocate(booking,bookingBody);backLabel("booking-back");}
 function contextual(titleId,actionId,header,destination,after){
  const title=by(titleId),action=by(actionId);if(!title||!header||!destination)return;
  const row=document.createElement("div");row.className="u4-scrolling-heading";row.hidden=true;
  if(after)destination.after(row);else destination.prepend(row);
  title.classList.add("u4-scrolling-title");
  const block=title.parentElement;
  relocate(block,row);
  if(action)relocate(action,row,true); // place alongside heading below via sync
  return {row,action};
 }
 const contexts=[];
 const hours=contextual("hours-title","hours-reset",document.querySelector(".hours-nav"),document.querySelector("#hours-scroll .hours-inner"),false);
 if(hours){contexts.push(hours);backLabel("hours-back");}
 const adminHeader=document.querySelector("#admin .cc-nav");
 const admin=contextual("admin-titolo","cc-refresh",adminHeader,adminHeader,true);
 if(admin){contexts.push(admin);backLabel("admin-chiudi");}
 // Export tools remain accessible, but their toolbar scrolls with the preview.
 const vistaBar=document.querySelector("#vista .vista-barra"),vistaClose=by("vista-chiudi");
 let exportRow=null;
 if(vistaBar&&vistaClose){
  exportRow=document.createElement("div");exportRow.className="u4-export-scroll-tools";exportRow.hidden=true;vistaBar.after(exportRow);
  for(const node of [...vistaBar.children].filter(n=>n!==vistaClose)){
   if(node.classList.contains("spazio"))continue;
   relocate(node,exportRow);
  }
  backLabel("vista-chiudi");
 }
 function sync(){
  const on=root.dataset.ui4==="1";
  for(const {node,destination,marker,after} of moves){
   if(on){
    if(after)destination.after(node);else destination.prepend(node);
   }else marker.after(node);
  }
  for(const {row,action} of contexts){row.hidden=!on;if(on&&action)row.append(action);}
  if(exportRow)exportRow.hidden=!on;
  for(const label of labels)label.hidden=!on;
 }
 new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:["data-ui4"]});sync();
})();
