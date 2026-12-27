/* UI4 default shell: delegates every operation to the existing application. */
(function(){
"use strict";
const root=document.documentElement;
const by=id=>document.getElementById(id);
const nav=by("u4-nav"),actions=by("u4-actions"),menu=by("u4-action-menu"),trigger=by("u4-action-toggle");
if(!nav||!actions||!menu||!trigger)return;
const visibleActions=new Set();
const scheduleCard=by("sez-settimana");
const originalPosition=document.createComment("weekly schedule");
scheduleCard.before(originalPosition);
function positionSchedule(singleDay){
 const anchor=singleDay?by("cc-banner"):originalPosition;
 if(anchor.nextSibling!==scheduleCard)anchor.after(scheduleCard);
}

const directIcon=menu.querySelector('[data-u4-action="variation"] svg').cloneNode(true);
directIcon.classList.add("u4-direct-icon");trigger.append(directIcon);
let enabled=false,frame=0,observer;
function closeMenu(returnFocus=false){
 if(!menu.hidden)schedule();
 menu.hidden=true;trigger.setAttribute("aria-expanded","false");
 if(returnFocus&&!actions.hidden)trigger.focus({preventScroll:true});
}
const desktopMedia=matchMedia("(min-width:1000px) and (hover:hover) and (pointer:fine)");
let selectedDate="",allDays=desktopMedia.matches,weekSignature="";
function paintWeek(on,member,active){
 const box=by("u4-week"),days=by("u4-week-days"),board=by("settimana");
 const ready=on&&member&&active==="turni"&&S.pronto&&S.bloccati&&settimanaValida(S.settimana);
 box.hidden=!ready;
 positionSchedule(ready&&!allDays);
 if(!ready){if(by("t-sett").textContent==="Turni del giorno")by("t-sett").textContent="Turni della settimana";for(const node of board.children)node.removeAttribute("data-u4-away");return;}
 const today=giornoRoma(),dates=GIORNI.map((_,i)=>spostaData(S.settimana,i));
 if(!dates.includes(selectedDate)){selectedDate=dates.includes(today)?today:dates[0];allDays=desktopMedia.matches;}

 const shifts=dates.map((_,i)=>availabilityHoliday(S.settimana,i)?[]:
  ["M","P"].filter(t=>nomiTurno(i+"-"+t).includes(localIdentity)));
 const signature=JSON.stringify([dates,today,shifts,selectedDate,allDays]);
 if(signature!==weekSignature){
  weekSignature=signature;
  by("u4-week-period").textContent=periodoBreve(dates[0]);
  by("u4-today").hidden=!dates.includes(today);
  const index=dates.indexOf(selectedDate), count=shifts.flat().length;
  const labels=shifts[index].map(t=>t==="M"?"mattina":"pomeriggio");
  by("u4-week-own").dataset.scheduled=String(allDays?count>0:labels.length>0);
  by("u4-week-own").textContent=allDays
   ? (count===1?"1 turno assegnato":count+" turni assegnati")
   : availabilityHoliday(S.settimana,index)?"Festivo":labels.length?"Tu · "+labels.join(" e "):"Non sei in turno";
  by("u4-week-all").setAttribute("aria-pressed",String(allDays));
  dates.forEach((date,i)=>{
   let b=days.children[i];
   if(!b){
    b=document.createElement("button");b.type="button";
    b.append(document.createElement("small")," ",document.createElement("strong"),document.createElement("i"));
    days.append(b);
   }
   b.dataset.u4Date=date;
   b.setAttribute("aria-pressed",String(!allDays&&date===selectedDate));
   const dateLabel=new Intl.DateTimeFormat("it-IT",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00Z"));
   b.setAttribute("aria-label",GIORNI[i].slice(0,3)+" "+dateLabel+(shifts[i].length?", in turno":""));
   if(date===today)b.setAttribute("aria-current","date");else b.removeAttribute("aria-current");
   b.children[0].textContent=GIORNI[i].slice(0,3);
   b.children[1].textContent=String(Number(date.slice(-2)));
   b.children[2].className=shifts[i].length?"mine":"";
  });
 }
 const title=by("t-sett"),caption=allDays?"Turni della settimana":"Turni del giorno";
 if(title.textContent!==caption)title.textContent=caption;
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
// Follow actual button geometry, including optional tabs and the desktop rail.
let indicatorKey="";
function alignIndicator(){
 const current=nav.querySelector('button[aria-current="page"]:not([hidden])');
 if(!current||nav.hidden||!current.offsetWidth){
  delete nav.dataset.indicator;indicatorKey="";return;
 }
 const rect=[current.offsetLeft,current.offsetTop,current.offsetWidth,current.offsetHeight];
 const key=rect.join(",");
 if(key===indicatorKey)return;
 indicatorKey=key;
 ["x","y","w","h"].forEach((axis,i)=>nav.style.setProperty("--indicator-"+axis,rect[i]+"px"));
 nav.dataset.indicator="1";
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
 count.hidden=badge.hidden;if(count.textContent!==badge.textContent)count.textContent=badge.textContent;nav.querySelector('[data-u4-tab="avvisi"]')?.setAttribute("aria-label",(by("tab-avvisi").getAttribute("aria-label")||"Avvisi").replace("Avvisi, ","Avvisi "));
 const allowed={booking:!by("booking-home").hidden&&!by("booking-home-cta").disabled,variation:!by("stato-rich").hidden&&!by("stato-blocco").hidden,service:!by("srv-plan-item").hidden};
 for(const button of menu.querySelectorAll("[data-u4-action]"))button.hidden=!allowed[button.dataset.u4Action];
 const bookingText=by("booking-home-cta").dataset.saved==="1"?"Modifica prenotazione":"Prenota turni";
 const bookingLabel=menu.querySelector('[data-u4-action="booking"] span');
 if(bookingLabel.textContent!==bookingText)bookingLabel.textContent=bookingText;
 const direct=allowed.variation&&!allowed.booking&&!allowed.service;
 if(direct!==trigger.hasAttribute("data-direct")){
  closeMenu();trigger.toggleAttribute("data-direct",direct);
  trigger.setAttribute("aria-label",direct?"Richiedi variazione":"Azioni");
 }
 if(direct){trigger.removeAttribute("aria-expanded");trigger.removeAttribute("aria-controls");}
 else{trigger.setAttribute("aria-controls",menu.id);trigger.setAttribute("aria-expanded",String(!menu.hidden));}
 const shortcutsVisible=!allowed.service&&(
   (allowed.variation&&visibleActions.has("stato-rich"))||
   (allowed.booking&&visibleActions.has("booking-home-cta")));
 const visible=(!shortcutsVisible||!menu.hidden)&&on&&member&&active==="turni"&&by("barra-turni").hidden&&Object.values(allowed).some(Boolean);
 actions.hidden=!visible;
 if(!visible&&!menu.hidden)closeMenu();

 paintWeek(on,member,active);
 paintTop(on,member);
 alignIndicator();
}
function schedule(){if(!frame)frame=requestAnimationFrame(safePaint);}
function safePaint(){try{paint();}catch(e){fallback(e);}}
function fallback(e){positionSchedule(false);by("u4-top-controls").hidden=true;for(const heading of document.querySelectorAll(".u4-page-intro"))heading.hidden=true;by("u4-week").hidden=true;for(const node of by("settimana").children)node.removeAttribute("data-u4-away");const title=by("testata").querySelector(".titoli h1");if(title)title.textContent="Servizio Civile";console.error("UI4 shell disabled",e);enabled=false;delete root.dataset.ui4;nav.hidden=true;actions.hidden=true;closeMenu();if(observer)observer.disconnect();}
try{
 nav.addEventListener("click",event=>{
 const button=event.target.closest("[data-u4-tab]");if(!button||button.hidden)return;
 closeMenu();const key=button.dataset.u4Tab;
 if(key===by("tabs").dataset.attiva){
  window.scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  return;
 }
 if(key==="profilo")by("header-profile").click();else by("tab-"+key)?.click();
 });
 function selectDay(date){
  selectedDate=date;allDays=false;safePaint();
  const past=by("settimana").querySelector('.sg:not([data-u4-away]) .past-day-trigger[aria-expanded="false"]');
  if(past)past.click();
 }
 const days=by("u4-week-days");
 days.addEventListener("click",e=>{
  const button=e.target.closest("[data-u4-date]");
  if(button)selectDay(button.dataset.u4Date);
 });
 days.addEventListener("keydown",e=>{
  if(e.altKey||e.ctrlKey||e.metaKey)return;
  const index=Array.from(days.children).indexOf(e.target);
  const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:6}[e.key];
  if(index<0||next===undefined)return;
  e.preventDefault();
  const button=days.children[Math.max(0,Math.min(6,next))];
  button.focus({preventScroll:true});selectDay(button.dataset.u4Date);
 });
 by("u4-today").addEventListener("click",()=>selectDay(giornoRoma()));
 by("u4-week-all").addEventListener("click",()=>{
  if(allDays)selectDay(selectedDate);else{allDays=true;safePaint();}
 });
 by("u4-top-controls").addEventListener("click",e=>{const b=e.target.closest("[data-u4-top]");if(b&&!b.hidden)by(b.dataset.u4Top)?.click();});
 if("IntersectionObserver" in window){
  const shortcuts=new IntersectionObserver(entries=>{
   for(const entry of entries){
    if(entry.isIntersecting)visibleActions.add(entry.target.id);
    else visibleActions.delete(entry.target.id);
   }
   schedule();
  },{rootMargin:"-68px 0px -80px 0px"});
  shortcuts.observe(by("stato-rich"));
  shortcuts.observe(by("booking-home-cta"));
 }
 trigger.addEventListener("click",event=>{
 if(trigger.hasAttribute("data-direct")){by("stato-rich").click();return;}
 const open=menu.hidden;menu.hidden=!open;trigger.setAttribute("aria-expanded",String(open));
 if(open && event.detail===0)menu.querySelector("button:not([hidden]):not(:disabled)")?.focus();});
 menu.addEventListener("click",event=>{
 const button=event.target.closest("[data-u4-action]");if(!button||button.hidden)return;
 const key=button.dataset.u4Action;closeMenu(true);
 if(key==="booking")by("booking-home-cta").click();
 else if(key==="variation")by("stato-rich").click();
 else if(key==="service")openServicePlanner();
 });
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!menu.hidden){event.preventDefault();closeMenu(true);}},true);
 actions.addEventListener("focusout",event=>{
  if(event.relatedTarget&&!actions.contains(event.relatedTarget))closeMenu();
 });
 document.addEventListener("pointerdown",event=>{if(!menu.hidden&&!actions.contains(event.target))closeMenu();},true);
 const desktopChange=()=>{allDays=desktopMedia.matches;weekSignature="";safePaint();};
 if(desktopMedia.addEventListener)desktopMedia.addEventListener("change",desktopChange);else desktopMedia.addListener(desktopChange);
 observer=new MutationObserver(schedule);
 observer.observe(root,{attributes:true,attributeFilter:["data-identity","data-minimal","data-ui"]});
 for(const id of ["tabs","tab-turni","tab-avvisi","tab-calendario","tab-ore","booking-home","booking-home-cta","stato-rich","stato-blocco","srv-plan-item","barra-turni","badge-avvisi"]){
 const node=by(id);if(node)observer.observe(node,{attributes:true,attributeFilter:["hidden","disabled","data-attiva","data-saved"],childList:id==="badge-avvisi",characterData:id==="badge-avvisi",subtree:id==="badge-avvisi"});
 }
 for(const id of ["installa","desktop-fullscreen","guest-saver-launch","apri-push","apri-tenda","apri-impostazioni","top-settimana"]){observer.observe(by(id),{attributes:true,attributeFilter:["hidden","disabled","aria-pressed"],childList:id==="top-settimana",characterData:id==="top-settimana",subtree:id==="top-settimana"});}
 observer.observe(by("settimana"),{childList:true});
 observer.observe(by("stato-blocco"),{attributes:true,attributeFilter:["class","hidden"]});
 observer.observe(by("sez-settimana"),{attributes:true,attributeFilter:["hidden"]});
 if("ResizeObserver" in window){
  const sizes=new ResizeObserver(alignIndicator);
  sizes.observe(nav);
  for(const button of nav.querySelectorAll("button"))sizes.observe(button);
 }else window.addEventListener("resize",schedule,{passive:true});
 enabled=true;
 root.dataset.ui4="1";
 syncThemeChrome();
 if(typeof mostraTestata==="function"){mostraTestata();misuraTestata();}
 safePaint();
}catch(e){fallback(e);}
})();

/* Desktop supervisor: read-only scheduling and a dedicated attendance action. */
(function(){
"use strict";
const root=document.documentElement,nav=document.getElementById("sup-desktop-nav"),board=document.getElementById("supervisor-next");
if(!nav||!board)return;
const media=matchMedia("(min-width:1000px) and (hover:hover) and (pointer:fine)");
let page="current",signBusy=false,signDate="";
const signDialog=document.getElementById("sup-sign-dialog"),signForm=document.getElementById("sup-sign-form");
const signPerson=document.getElementById("sup-sign-person"),signIn=document.getElementById("sup-sign-in"),signOut=document.getElementById("sup-sign-out"),signError=document.getElementById("sup-sign-error"),signDuration=document.getElementById("sup-sign-duration");
if(!signDialog||!signForm||!signPerson||!signIn||!signOut||!signError||!signDuration)return;
function active(){return media.matches&&root.dataset.role==="supervisor"&&root.dataset.ui4==="1"&&!board.hidden;}
function paint(){
 const on=active();nav.hidden=!on;
 if(!on){if(signDialog?.open)signDialog.close();delete root.dataset.supDesktop;delete board.dataset.supPage;return;}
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
 else if(b.dataset.supAction==="sign"){openSign();}
 else if(b.dataset.supAction){const ids={utilities:"apri-tenda",settings:"apri-impostazioni",profile:"header-profile",saver:"guest-saver-launch",fullscreen:"desktop-fullscreen"};document.getElementById(ids[b.dataset.supAction])?.click();}
});
function openSign(){
 if(!active()||!supervisore()||signBusy||signDialog.open)return;
 signForm.reset();signDate=giornoRoma();document.getElementById("sup-sign-date").textContent=new Date(signDate+"T12:00Z").toLocaleDateString("it-IT",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"});
 signPerson.replaceChildren(new Option("Seleziona volontario",""),...S.volontari.filter(v=>typeof v.nome==="string").map(v=>new Option(titolo(v.nome),v.nome)));
 signPerson.value="";signError.textContent="";signDuration.textContent="";signDialog.showModal();
}
const signMinutes=v=>{const [h,m]=v.split(":").map(Number);return h*60+m;};
function signUpdate(){
 const mins=signMinutes(signOut.value)-signMinutes(signIn.value);
 signDuration.textContent=signIn.value&&signOut.value&&mins>0?Math.floor(mins/60)+" h"+(mins%60?" "+mins%60+" min":"")+" firmate":"";
}
signIn.addEventListener("input",signUpdate);signOut.addEventListener("input",signUpdate);
document.getElementById("sup-sign-close").onclick=()=>{if(!signBusy)signDialog.close();};
signDialog.addEventListener("cancel",e=>{if(signBusy)e.preventDefault();});
signForm.onsubmit=async e=>{
 e.preventDefault();if(!active()||!supervisore()||signBusy||!signDialog.open)return;
 if(signMinutes(signOut.value)<=signMinutes(signIn.value)){signError.textContent="L’uscita deve essere successiva all’entrata.";return;}
 const token=authToken,nome=signPerson.value;
 const payload={azione:"registro_firma_supervisore",nome,date:signDate,entrata:signIn.value,uscita:signOut.value};
 signBusy=true;signError.textContent="Salvataggio…";signForm.querySelectorAll("button,input,select").forEach(el=>el.disabled=true);
 try{
  const result=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(payload)});
  if(!result.ok)throw Error(result.errore||"Firma non salvata.");
  if(active()&&authToken===token&&signDialog.open){signDialog.close();toast(result.unchanged?"Presenza già firmata":"Firma salvata · "+titolo(nome),"ok");}
 }catch(err){if(active()&&authToken===token&&signDialog.open)signError.textContent=err.message||"Salvataggio non riuscito.";}
 finally{signBusy=false;signForm.querySelectorAll("button,input,select").forEach(el=>el.disabled=false);}
};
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


/* UI4 navigation layer — fragments and transient modals use distinct geometry.
   This module never replaces domain handlers or clones controls. */
(function(){
"use strict";
const root=document.documentElement,by=id=>document.getElementById(id);
const enabled=()=>root.dataset.ui4==="1";
const moves=[],labels=[],generated=[],pages=[],headers=[];
function move(node,dest,mode="prepend"){
 if(!node||!dest)return;
 const marker=document.createComment("UI4 original position");node.before(marker);moves.push({node,dest,mode,marker});
}
function label(button){
 if(!button)return;
 let span=button.querySelector(".u4-profile-back-label");
 if(!span){span=document.createElement("span");span.textContent="Indietro";button.append(span);}
 span.classList.add("u4-nav-label");labels.push(span);button.classList.add("u4-back");
}
function nav(el){if(el){el.classList.add("u4-fragment-nav");headers.push(el);}return el;}
function title(el){if(el)el.classList.add("u4-fragment-title");return el;}
function uiOnly(el){el.classList.add("u4-ui-only");generated.push(el);return el;}
function newBack(sheet,close){
 const head=uiOnly(document.createElement("div"));nav(head);
 const b=document.createElement("button");b.type="button";b.className="u4-back";b.textContent="Indietro";
 b.onclick=()=>close.click();head.append(b);sheet.prepend(head);
}
function rowAfter(anchor,cls){
 const row=uiOnly(document.createElement("div"));row.classList.add(cls);anchor.after(row);return row;
}
// Full-page versions of former sheets. Push reminders remain transient modals.
for(const [id,sheetId,titleId,closeId] of [
 ["settings-panel","settings-sheet","settings-title","settings-close"],
 ["tenda","tenda-pannello","tenda-titolo","tenda-chiudi"],
 ["push-panel","push-sheet","push-title","push-close"],
 ["richiesta","rq-foglio","rq-titolo","rq-annulla"],
 ["servizio","srv-foglio","srv-title","srv-cancel"],
 ["sposta","sp-foglio","sp-titolo","sp-annulla"],
 ["scrivi","sh-foglio","scrivi-titolo","sh-annulla"],
 ["cal-modal","cal-sheet","cal-modal-title","cal-cancel"]
]){
 const panel=by(id),sheet=by(sheetId),heading=title(by(titleId)),close=by(closeId);
 if(!panel||!sheet||!heading||!close)continue;
 sheet.classList.add("u4-fragment-scroll");
 if(id==="settings-panel"||id==="tenda"){const head=nav(heading.parentElement);label(close);move(heading,head,"after");}
 else newBack(sheet,close);
 pages.push({panel,sheet});
}
// Existing page screens keep their independent scroll containers.
move(by("prof-content"),by("profile-stats"));
const profile=by("profile-panel"),profileHeading=title(by("profile-title"));
if(profile){nav(by("profile-nav"));label(by("profile-back"));move(profileHeading,by("profile-page-content"));}
const booking=by("booking-panel");
if(booking){nav(booking.querySelector(".booking-nav"));label(by("booking-back"));move(title(by("booking-title")),booking.querySelector(".booking-content"));}
function contextHeader(header,titleId,buttonId,backId,dest,after){
 if(!header||!dest)return;
 nav(header);label(by(backId));const heading=title(by(titleId));
 const row=uiOnly(document.createElement("div"));row.classList.add("u4-context-heading");
 if(after)dest.after(row);else dest.prepend(row);
 if(heading)move(heading.parentElement,row,"append");
 move(by(buttonId),row,"append");
}
const hours=by("hours-tool");
if(hours)contextHeader(hours.querySelector(".hours-nav"),"hours-title","hours-reset","hours-back",hours.querySelector(".hours-inner"),false);
const admin=by("admin"),adminNav=admin?.querySelector(".cc-nav");
if(adminNav)contextHeader(adminNav,"admin-titolo","cc-refresh","admin-chiudi",adminNav,true);
const vista=by("vista"),exportNav=vista?.querySelector(".vista-barra"),exportBack=by("vista-chiudi");
if(exportNav&&exportBack){
 nav(exportNav);label(exportBack);
 // Export actions stay together in their original compact toolbar; no extra row.

}
const print=by("stampa-sede"),printNav=print?.querySelector(".vista-barra"),printBack=by("stampa-chiudi");
if(printNav&&printBack){nav(printNav);printBack.classList.add("u4-back");}
for(const panel of [profile,booking,hours,admin,vista,print,by("auth-test")])if(panel)panel.classList.add("u4-existing-page");
// Settings: DOM order matches visual and keyboard order. Original order is restored in older UIs.
const settings=by("settings-sheet"),seasonal=by("xmas-settings"),desktop=by("u4-desktop-settings"),siri=by("siri-settings");
let originalSettings=[],settingsOrder=[],seasonTitle=null,version=null;
if(settings&&seasonal){
 const headings=[...settings.querySelectorAll(":scope > .settings-section")];
 const appearance=headings.find(n=>n.textContent==="Aspetto"),application=headings.find(n=>n.textContent==="Applicazione");
 const appearanceGroup=appearance?.nextElementSibling,updateGroup=application?.nextElementSibling;
 const note=settings.querySelector(".settings-note"),handle=by("settings-handle");
 seasonTitle=uiOnly(document.createElement("p"));seasonTitle.classList.add("settings-section");seasonTitle.textContent="Personalizzazione";seasonal.before(seasonTitle);
 version=uiOnly(document.createElement("p"));version.classList.add("settings-note","u4-settings-version");version.textContent="Versione "+APP_BUILD;note?.after(version);
 originalSettings=[...settings.children];
 settingsOrder=[settings.querySelector(".tenda-testa"),by("settings-title"),appearance,appearanceGroup,seasonTitle,seasonal,desktop,siri,application,updateGroup,note,version,...originalSettings.filter(el=>![
 settings.querySelector(".tenda-testa"),appearance,appearanceGroup,seasonTitle,seasonal,desktop,siri,application,updateGroup,note,version,handle].includes(el)),handle].filter(Boolean);
}
let currentMode=null;
function paintMode(){
 const on=enabled();
 if(currentMode!==on){
  currentMode=on;
  for(const item of moves){
   const {node,dest,mode,marker}=item;
   if(on){if(mode==="after")dest.after(node);else if(mode==="append")dest.append(node);else dest.prepend(node);}
   else marker.after(node);
  }
  if(settings){for(const node of on?settingsOrder:originalSettings)settings.append(node);}
  for(const el of generated)el.hidden=!on;
  for(const span of labels)span.hidden=!on;
  for(const id of ["settings-close","tenda-chiudi"])by(id)?.setAttribute("aria-label",on?"Indietro":"Chiudi");
  if(printBack)printBack.textContent=on?"Indietro":"Chiudi";
  if(profile){if(on){profile.setAttribute("role","dialog");profile.setAttribute("aria-modal","true");}else{profile.removeAttribute("role");profile.removeAttribute("aria-modal");}}
 }
 for(const {panel} of pages){const page=on&&!(panel.id==="push-panel"&&panel.dataset.reminder==="1");panel.classList.toggle("u4-page-sheet",page);panel.classList.toggle("u4-transient",on&&!page);}
 if(seasonTitle)seasonTitle.hidden=!on||seasonal.hidden;
}
new MutationObserver(paintMode).observe(root,{attributes:true,attributeFilter:["data-ui4"]});
if(seasonal)new MutationObserver(paintMode).observe(seasonal,{attributes:true,attributeFilter:["hidden"]});
if(by("push-panel"))new MutationObserver(paintMode).observe(by("push-panel"),{attributes:true,attributeFilter:["data-reminder"]});
paintMode();
// Managed overlay stack. Existing workflow functions remain the authority for opening,
// validation, dirty-form confirmations and closure. Stack owns only presentation/locking.
const routeIds=["tenda","settings-panel","profile-panel","admin","vista","hours-tool","stampa-sede","guida","giorno-menu","scrivi","richiesta","sposta","pin","push-panel","servizio","cal-modal","auth-test","cc-master-dialog","booking-panel","guest-saver"];
const hiddenRoutes=new Set(["auth-test","cc-master-dialog","booking-panel","guest-saver"]);
const routes=routeIds.map(by).filter(Boolean);
const closing=el=>["chiude","profile-exit","booking-exit"].some(c=>el.classList.contains(c));
const open=el=>hiddenRoutes.has(el.id)?!el.hidden:el.classList.contains("aperta");
const modalIds=["guida","giorno-menu","pin","cc-master-dialog","native-sheet"];
for(const id of modalIds)by(id)?.classList.add("u4-transient");
const native=by("native-sheet");
let order=[],lastTop=null,baseOwned=false,focusFrame=0;
const held=new Set(),lastFocus=new WeakMap();
const baseNodes=["app","fab","minimal-view"].map(by).filter(Boolean);
function refreshOrder(){
 const active=routes.filter(open);order=order.filter(el=>active.includes(el));
 for(const el of active)if(!order.includes(el))order.push(el);
 return order;
}
function nativeActive(){return native&&!native.hidden||!!document.querySelector("dialog[open]");}
window.__u4OverlayOrder=()=>{
 const ids=refreshOrder().filter(el=>!closing(el)).map(el=>el.id);
 if(native&&!native.hidden&&!native.classList.contains("native-closing"))ids.push("native-sheet");
 if(by("cal-import-dialog")?.open)ids.push("cal-import-dialog");
 return ids;
};
function release(el){if(held.delete(el))el.inert=false;}
function lock(el){if(!el.inert){held.add(el);el.inert=true;}}
function visibleFocus(el){return !!el&&el.isConnected&&!el.disabled&&!el.closest("[hidden],[inert]")&&el.getClientRects().length>0;}
function restoreFocus(top){
 cancelAnimationFrame(focusFrame);focusFrame=requestAnimationFrame(()=>{
  if(!enabled()||nativeActive()||refreshOrder().at(-1)!==top||closing(top)||top.contains(document.activeElement))return;
  const previous=lastFocus.get(top),fallback=[...top.querySelectorAll(".u4-back,button,[tabindex]")].find(visibleFocus);
  (visibleFocus(previous)?previous:fallback)?.focus({preventScroll:true});
 });
}
function viewport(){
 const vv=window.visualViewport;
 if(!enabled()||root.dataset.u4OverlayOpen!=="1"||!vv||window.innerHeight-vv.height<100){
  root.style.removeProperty("--u4-overlay-height");root.style.removeProperty("--u4-overlay-top");return;
 }
 root.style.setProperty("--u4-overlay-height",Math.round(vv.height)+"px");
 root.style.setProperty("--u4-overlay-top",Math.max(0,Math.round(vv.offsetTop))+"px");
}
function paintStack(){
 const active=refreshOrder(),on=enabled(),hasNative=nativeActive(),top=active.at(-1)||null;
 if(!on){
  delete root.dataset.u4OverlayOpen;viewport();
  if(!hasNative)for(const el of [...held])release(el);
  for(const el of routes)el.style.removeProperty("--u4-overlay-z");
  if(baseOwned&&!active.length&&!hasNative){document.body.style.overflow="";for(const el of baseNodes)el.inert=false;}
  baseOwned=false;lastTop=null;return;
 }
 if(active.length||hasNative){if(root.dataset.u4OverlayOpen!=="1")root.dataset.u4OverlayOpen="1";}
 else if(root.dataset.u4OverlayOpen)delete root.dataset.u4OverlayOpen;
 for(const el of routes){
  const i=active.indexOf(el);
  if(i>=0){const z=String(40+i*2);if(el.style.getPropertyValue("--u4-overlay-z")!==z)el.style.setProperty("--u4-overlay-z",z);}
  else if(el.style.getPropertyValue("--u4-overlay-z"))el.style.removeProperty("--u4-overlay-z");
 }
 viewport();
 // Native dialogs retain their own inert snapshots. Never overwrite them.
 if(hasNative)return;
 for(const el of [...held])if(!active.includes(el)||el===top&&!closing(el))release(el);
 for(const el of active)if(el!==top||closing(el))lock(el);
 if(active.length){
  baseOwned=true;if(document.body.style.overflow!=="hidden")document.body.style.overflow="hidden";
  for(const el of baseNodes)if(!el.inert)el.inert=true;
  if(top!==lastTop&&!closing(top))restoreFocus(top);
 }else if(baseOwned){
  baseOwned=false;document.body.style.overflow="";
  for(const el of baseNodes)if(el.inert)el.inert=false;
 }
 lastTop=top;
}
const stackObserver=new MutationObserver(paintStack);
for(const el of [...routes,...baseNodes,native,by("cal-import-dialog"),by("net-recovery")].filter(Boolean))stackObserver.observe(el,{attributes:true,attributeFilter:["class","hidden","inert","open"]});
stackObserver.observe(root,{attributes:true,attributeFilter:["data-ui4"]});
stackObserver.observe(document.body,{attributes:true,attributeFilter:["style"]});
for(const el of routes)el.classList.add("u4-managed-overlay");
document.addEventListener("focusin",event=>{const el=refreshOrder().at(-1);if(el?.contains(event.target))lastFocus.set(el,event.target);});
window.visualViewport?.addEventListener("resize",viewport,{passive:true});
window.visualViewport?.addEventListener("scroll",viewport,{passive:true});
window.addEventListener("resize",viewport,{passive:true});
const escapeClose={
 "tenda":()=>chiudiTenda(),"settings-panel":()=>chiudiImpostazioni(),"profile-panel":()=>profMemberBack(),
 "admin":()=>ccBack(),"vista":()=>chiudiVista(),"hours-tool":()=>hoursClose(),"stampa-sede":()=>chiudiStampaSede(),
 "guida":()=>chiudiGuida(),"giorno-menu":()=>chiudiGiornoMenu(),"scrivi":()=>chiudiScrivi(false),"richiesta":()=>chiudiRichiesta(),
 "sposta":()=>chiudiSposta(),"pin":()=>chiudiPin(),"push-panel":()=>chiudiPush(),"servizio":()=>chiudiServizio(),
 "cal-modal":()=>calClose(),"auth-test":()=>chiudiAuthTest(),"cc-master-dialog":()=>ccMasterClose(null),"booking-panel":()=>bookingClose(),"guest-saver":()=>gsClose()
};
document.addEventListener("keydown",event=>{
 if(!enabled()||event.key!=="Escape"||event.defaultPrevented||document.querySelector("dialog[open]"))return;
 if(native&&!native.hidden){event.preventDefault();event.stopImmediatePropagation();if(!native.classList.contains("native-closing"))nativeFinish(null);return;}
 const top=refreshOrder().at(-1);if(!top)return;
 event.preventDefault();event.stopImmediatePropagation();if(!closing(top))escapeClose[top.id]?.();
},true);
paintStack();
})();
