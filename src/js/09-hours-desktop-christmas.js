/* Hours calculator: minute arithmetic, six days, no backend access. */
const HOURS_KEY="turni-hours-utility-v1",HOURS_MIN=240,HOURS_MAX=300,HOURS_WEEK=1500;
let hoursRows=[],hoursClosing=false,hoursPreviousOverflow="",hoursOwner="",hoursStorageOK=true;
const hoursBlank=()=>Array.from({length:6},()=>["",""]);
function hoursMinutes(v){return typeof v==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)?Number(v.slice(0,2))*60+Number(v.slice(3)):null;}
function hoursClock(n){return Number.isInteger(n)&&n>=0&&n<1440?String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0"):"";}
function hoursDuration(row){const a=hoursMinutes(row[0]),b=hoursMinutes(row[1]);return a===null||b===null?null:b-a;}
function hoursFmt(n){n=Math.abs(n);return Math.floor(n/60)+"h "+String(n%60).padStart(2,"0")+"m";}
function hoursStats(rows){const ds=rows.map(hoursDuration);return {ds,total:ds.reduce((s,n)=>s+(n!==null&&n>0?n:0),0),valid:ds.filter(n=>n!==null&&n>=HOURS_MIN&&n<=HOURS_MAX).length};}
function hoursPlan(rows){
  const st=hoursStats(rows);
  if(st.valid!==6||st.total>=HOURS_WEEK)return null;
  let left=HOURS_WEEK-st.total,copy=rows.map(r=>r.slice()),changed=[];
  // Prefer the last day; distribute only if needed. Never exceed a day's maximum or midnight.
  for(let i=5;i>=0&&left>0;i--){
    const exit=hoursMinutes(copy[i][1]),add=Math.min(left,HOURS_MAX-st.ds[i],1439-exit);
    if(add>0){copy[i][1]=hoursClock(exit+add);changed.push(i);left-=add;}
  }
  return left===0?{rows:copy,changed}:null;
}
function hoursPreset(mode,i){return mode==="afternoon"||mode==="mixed"&&i%2===1?["15:00","19:00"]:["09:00","13:00"];}
function hoursLoad(){
  hoursOwner=String(localIdentity||"guest");hoursRows=hoursBlank();hoursStorageOK=true;
  try{const x=JSON.parse(localStorage.getItem(HOURS_KEY+":"+hoursOwner)||"null");if(Array.isArray(x)&&x.length===6&&x.every(r=>Array.isArray(r)&&r.length===2&&r.every(v=>v===""||hoursMinutes(v)!==null)))hoursRows=x.map(r=>r.slice());}catch(e){hoursStorageOK=false;}
}
function hoursSave(){try{localStorage.setItem(HOURS_KEY+":"+hoursOwner,JSON.stringify(hoursRows));hoursStorageOK=true;}catch(e){hoursStorageOK=false;}}
function hoursBuild(){
  $("hours-days").innerHTML='<div class="hours-table-head" aria-hidden="true"><span>Giorno</span><span>Entrata</span><span>Uscita</span><span>Ore</span></div>'+GIORNI.slice(0,6).map((day,i)=>'<div class="hours-day" data-hours-day="'+i+'"><span class="hours-day-name" title="'+day+'">'+day.slice(0,3)+'</span><input type="time" step="60" aria-label="'+day+' entrata" data-hours-field="0" id="hours-in-'+i+'"><input type="time" step="60" aria-label="'+day+' uscita" data-hours-field="1" id="hours-out-'+i+'"><span class="hours-day-output" id="hours-duration-'+i+'">—</span><p class="hours-day-note" id="hours-note-'+i+'"></p></div>').join("");
}
function hoursPaint(sync=true){
  const st=hoursStats(hoursRows),over=st.total>HOURS_WEEK,complete=st.valid===6&&st.total===HOURS_WEEK;
  $("hours-tool").dataset.result=over?"over":complete?"complete":"normal";
  $("hours-total").textContent=hoursFmt(st.total);
  $("hours-meter-fill").style.width=Math.min(100,st.total/HOURS_WEEK*100)+"%";
  $("hours-meter").setAttribute("aria-valuenow",String(Math.min(HOURS_WEEK,st.total)));
  $("hours-meter").setAttribute("aria-valuetext",hoursFmt(st.total)+" su 25 ore");
  for(let i=0;i<6;i++){
    const [a,b]=hoursRows[i],n=st.ds[i],valid=n!==null&&n>=HOURS_MIN&&n<=HOURS_MAX;
    if(sync){$("hours-in-"+i).value=a;$("hours-out-"+i).value=b;}
    const day=$("hours-in-"+i).closest(".hours-day");day.dataset.valid=valid?"ok":n===null?"empty":"bad";
    $("hours-duration-"+i).textContent=n===null?"—":n<0?"Err.":Math.floor(n/60)+"h"+(n%60?" "+String(n%60).padStart(2,"0"):"");
    $("hours-note-"+i).textContent=n===null?"":n<0?"Uscita precedente all’entrata":n<HOURS_MIN?"Minimo 4 ore":n>HOURS_MAX?"Massimo 5 ore":"";
  }
  const plan=hoursPlan(hoursRows);$("hours-complete").hidden=!plan;
  $("hours-status").textContent=over?hoursFmt(st.total-HOURS_WEEK)+" in eccesso":complete?"25 ore · settimana completa":hoursFmt(HOURS_WEEK-st.total)+" rimanenti · "+st.valid+"/6 giorni validi";
  $("hours-saved").textContent=hoursStorageOK?"Salvataggio automatico sul dispositivo":"Salvataggio locale non disponibile";
}
function hoursApply(rows){hoursRows=rows;hoursSave();hoursPaint();}
function hoursOpen(){
  if(senzaIdentita()||hoursClosing||$("hours-tool").classList.contains("aperta"))return;
  hoursLoad();hoursBuild();hoursPaint();hoursPreviousOverflow=document.body.style.overflow;
  const panel=$("hours-tool");panel.classList.add("aperta");panel.setAttribute("aria-hidden","false");$("hours-scroll").scrollTop=0;document.body.style.overflow="hidden";$("app").inert=true;$("fab").inert=true;$("hours-back").focus({preventScroll:true});
}
function hoursClose(){
  const panel=$("hours-tool");if(!panel.classList.contains("aperta")||hoursClosing)return;
  hoursClosing=true;panel.classList.add("chiude");panel.inert=true;
  const finish=()=>{panel.classList.remove("aperta","chiude");panel.setAttribute("aria-hidden","true");panel.inert=false;document.body.style.overflow=hoursPreviousOverflow;$("app").inert=false;$("fab").inert=false;hoursClosing=false;(document.documentElement.dataset.ui4==="1"&&!ospite()&&!minimalAttiva()?document.querySelector('[data-u4-top="apri-tenda"]'):$("apri-tenda"))?.focus({preventScroll:true});};
  motionAfter("exit",finish);
}
function hoursText(){
  const st=hoursStats(hoursRows);
  return ["Contatore ore · SCU",...hoursRows.map((r,i)=>GIORNI[i]+": "+(r[0]||"—")+"–"+(r[1]||"—")+" · "+(st.ds[i]===null||st.ds[i]<0?"—":hoursFmt(st.ds[i]))),"Totale: "+hoursFmt(st.total)+" / 25h","Giorni validi: "+st.valid+"/6",st.total>HOURS_WEEK?"Limite settimanale superato":st.valid===6?"Orari conformi":"Orari incompleti o non conformi"].join("\n");
}
async function hoursCopy(){try{await navigator.clipboard.writeText(hoursText());toast("Riepilogo copiato","ok");}catch(e){const t=document.createElement("textarea");t.value=hoursText();t.style.cssText="position:fixed;opacity:0;top:0;left:0";$("hours-tool").append(t);t.select();let ok=false;try{ok=document.execCommand("copy");}catch(_){}t.remove();toast(ok?"Riepilogo copiato":"Copia non disponibile",ok?"ok":"err");}}
function hoursInit(){
  $("ut-hours").addEventListener("click",()=>{chiudiTenda();motionAfter("exit",()=>requestAnimationFrame(hoursOpen));});
  $("hours-back").onclick=hoursClose;
  $("hours-reset").onclick=async()=>{if(hoursRows.some(r=>r.some(Boolean))&&!await nativeConfirm("Svuotare tutti e sei i giorni?",{title:"Azzera contatore",danger:true,ok:"Azzera"}))return;hoursApply(hoursBlank());};
  $("hours-tool").addEventListener("click",e=>{
    const all=e.target.closest("[data-hours-all]");if(all){hoursApply(Array.from({length:6},(_,i)=>hoursPreset(all.dataset.hoursAll,i)));return;}
  });
  // Seed the native picker before its default activation, never from the device clock.
  // An empty field becomes a real, saved value so the visible UI matches the model.
  const seed=e=>{
    const el=e.target;if(!el.matches("[data-hours-field]")||el.value||hoursClosing)return;
    const i=Number(el.closest("[data-hours-day]").dataset.hoursDay),f=Number(el.dataset.hoursField),row=hoursRows[i];
    if(!row)return;
    if(f===0){
      const exit=hoursMinutes(row[1]);
      const start=exit!==null&&exit>=240?hoursClock(exit-240):"09:00";
      row[0]=start;el.value=start;
      if(!row[1]){row[1]=hoursClock(hoursMinutes(start)+240);$("hours-out-"+i).value=row[1];}
    }else{
      const start=hoursMinutes(row[0]);
      row[1]=start===null?"13:00":hoursClock(start+240)||"23:59";el.value=row[1];
    }
    hoursSave();hoursPaint(false);
  };
  $("hours-days").addEventListener("pointerdown",seed,true);
  $("hours-days").addEventListener("focusin",seed);
  const input=e=>{const el=e.target;if(!el.matches("[data-hours-field]"))return;const i=Number(el.closest("[data-hours-day]").dataset.hoursDay),f=Number(el.dataset.hoursField);hoursRows[i][f]=el.value; if(f===0&&el.value&&!hoursRows[i][1]){const end=hoursClock(hoursMinutes(el.value)+240);if(end){hoursRows[i][1]=end;$("hours-out-"+i).value=end;}} hoursSave();hoursPaint(false);};
  $("hours-days").addEventListener("input",input);$("hours-days").addEventListener("change",input);
  $("hours-complete").onclick=()=>{const plan=hoursPlan(hoursRows);if(plan)hoursApply(plan.rows);};
  $("hours-copy").onclick=hoursCopy;
}


function desktopWorkspace(){return !IN_IOS&&matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)").matches;}
function desktopInit(){
  const b=$("desktop-fullscreen"),root=document.documentElement,desktopWorkspaceQuery=matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)");
  const enter=root.requestFullscreen||root.webkitRequestFullscreen,exit=document.exitFullscreen||document.webkitExitFullscreen;
  const active=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
  const paint=()=>{
    b.hidden=!desktopWorkspace()||!enter||!exit||(document.fullscreenEnabled===false&&!root.webkitRequestFullscreen);
    const on=active(),label=on?"Esci da schermo intero":"Schermo intero";
    b.setAttribute("aria-label",label);b.title=label;b.setAttribute("aria-pressed",String(on));
    b.querySelector("path").setAttribute("d",on?"M3 8h5V3m8 0v5h5M8 21v-5H3m13 5v-5h5":"M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5");
  };
  b.addEventListener("click",async()=>{
    try{if(active())await exit.call(document);else await enter.call(root);}
    catch(e){toast("Schermo intero non disponibile. Usa il comando del browser.","err");}
    paint();
  });
  document.addEventListener("fullscreenchange",paint);document.addEventListener("webkitfullscreenchange",paint);
  const resized=()=>{mostraTestata();misuraTestata();paint();if(ospite()&&S.pronto&&!$("sez-settimana").hidden)disegnaSettimana();};
  if(desktopWorkspaceQuery.addEventListener)desktopWorkspaceQuery.addEventListener("change",resized);else desktopWorkspaceQuery.addListener(resized);
  paint();
}


/* Screen saver uses only the already authorized guest snapshot. No new network calls or persistent data. */
let gsTimer=0,gsPrevious=null,gsSignature="",gsControlsTimer=0;
function gsShowControls(){const panel=$("guest-saver");if(panel.hidden)return;panel.dataset.controls="show";clearTimeout(gsControlsTimer);gsControlsTimer=setTimeout(()=>{delete panel.dataset.controls;},3500);}
function gsRome(now){
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const a={};for(const x of parts)a[x.type]=x.value;
  return {date:a.year+"-"+a.month+"-"+a.day,minutes:(Number(a.hour)%24)*60+Number(a.minute),clock:String(Number(a.hour)%24).padStart(2,"0")+":"+a.minute};
}
function gsRange(value){
  const m=String(value||"").trim().match(/^([01]\d|2[0-3]):([0-5]\d)\s*[-–—]\s*([01]\d|2[0-3]):([0-5]\d)$/);
  if(!m)return null;const a=Number(m[1])*60+Number(m[2]),b=Number(m[3])*60+Number(m[4]);return b>a?[a,b]:null;
}
function gsPeriod(minutes){return minutes>=420&&minutes<840?"M":minutes>=900&&minutes<1200?"P":"";}
function gsEligible(range,minutes){return !range||minutes>=range[0]&&minutes<range[1];}
function gsAllowed(){return desktopWorkspace()&&(ospite()||(document.documentElement.dataset.ui4==="1"&&!senzaIdentita()))&&!minimalAttiva()&&S.pronto&&!authEnding&&(authMode!=="secure"||!!authToken);}
let gsServiceSignature="";
function gsPaintServices(r){
  const panel=$("guest-saver"),section=$("gs-services"),list=$("gs-services-list");
  const rows=(Array.isArray(S.servizi)?S.servizi:[]).filter(x=>x.data===r.date);
  const signature=JSON.stringify([r.date,rows]);if(signature===gsServiceSignature)return;gsServiceSignature=signature;
  section.hidden=!rows.length;panel.dataset.services=rows.length?"yes":"no";list.replaceChildren();if(!rows.length)return;
  $("gs-services-date").textContent=rows.length===1?"Oggi":"Oggi";$("gs-services-count").textContent=String(rows.length);
  for(const x of rows){const row=document.createElement("article");row.className="gs-service-row";const time=document.createElement("div");time.className="gs-service-time";time.textContent=x.ora;const label=document.createElement("small");label.textContent="";label.hidden=true;time.append(label);const names=document.createElement("div");names.className="gs-service-names";for(const n of x.volontari){const chip=document.createElement("span");chip.className="gs-service-name";chip.textContent=titolo(n);names.append(chip);}if(!x.volontari.length){const none=document.createElement("span");none.textContent="Nessun volontario assegnato";names.append(none);}row.append(time,names);list.append(row);}
}
function gsPaint(){
  const panel=$("guest-saver");if(panel.hidden)return;
  if(!gsAllowed()){gsClose();return;}
  if(document.hidden)return;
  const now=new Date(),r=gsRome(now),period=gsPeriod(r.minutes);
  gsPaintServices(r);
  if($("gs-clock").textContent!==r.clock)$("gs-clock").textContent=r.clock;
  const date=new Intl.DateTimeFormat("it-IT",{timeZone:"Europe/Rome",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(now);
  if($("gs-date").textContent!==date)$("gs-date").textContent=date;
  const day=S.settimana?Array.from({length:7},(_,i)=>spostaData(S.settimana,i)).indexOf(r.date):-1;
  let title="Volontari di turno",kicker="OGGI",sub="",people=[],empty="",live=false;
  const entries=p=>{
    const k=day+"-"+p;
    if(day<0||availabilityHoliday(S.settimana,day))return [];
    const absent=availabilityAbsences(S.settimana,day);
    return nomiTurno(k).filter(n=>!absent[n]).map(n=>{
      const time=bookingTimeLabel(k,n),range=gsRange(time);
      return {name:titolo(n),time,range};
    });
  };
  if(day<0){empty="Turni non disponibili.";sub="";}
  else if(availabilityHoliday(S.settimana,day)){title="Giornata festiva";empty="Nessun turno oggi.";}
  else{
    const active=period?entries(period).filter(n=>gsEligible(n.range,r.minutes)):[];
    if(active.length){live=true;kicker="TURNO ATTUALE";sub=(period==="M"?"Mattina · Fascia 07:00 – 14:00":"Pomeriggio · Fascia 15:00 – 20:00");people=active;}
    else{
      const later=period?entries(period).filter(n=>n.range&&n.range[0]>r.minutes):[];
      const nextPeriod=r.minutes<420?"M":r.minutes<900?"P":"";
      const next=nextPeriod&&nextPeriod!==period?entries(nextPeriod).filter(n=>!n.range||n.range[1]>r.minutes):[];
      people=later.length?later:next;
      if(people.length){title="Prossimo turno";kicker="PROSSIMO TURNO";const p=later.length?period:nextPeriod;sub=p==="M"?"Mattina · Fascia 07:00 – 14:00":"Pomeriggio · Fascia 15:00 – 20:00";}
      else{empty="Nessun turno in questa fascia.";sub=period==="M"?"Turno mattutino":period==="P"?"Turno pomeridiano":r.minutes>=840&&r.minutes<900?"Pausa tra i turni":"Fuori fascia di turno";}
    }
  }
  
  const signature=JSON.stringify([title,kicker,sub,people,empty,live]);
  if(signature!==gsSignature){
    gsSignature=signature;panel.dataset.live=live?"yes":"no";
    $("gs-shift-title").textContent=title;$("gs-shift-kicker").textContent=kicker;$("gs-shift-sub").textContent=sub;
    const count=$("gs-count"),list=$("gs-people");count.hidden=!people.length;count.textContent=String(people.length);count.setAttribute("aria-label",people.length+" volontari");list.dataset.count=String(people.length);
    list.replaceChildren();
    for(const n of people){
      const card=document.createElement("div");card.className="gs-person";card.dataset.state=live?"live":"upcoming";
      const avatar=document.createElement("span");avatar.className="gs-person-avatar";avatar.setAttribute("aria-hidden","true");avatar.textContent=n.name.trim().charAt(0).toUpperCase()||"?";
      const copy=document.createElement("div");copy.className="gs-person-copy";
      const name=document.createElement("strong");name.textContent=n.name;
      const meta=document.createElement("div");meta.className="gs-person-meta";
      const status=document.createElement("span");status.className="gs-person-state";status.textContent=live?"Di turno":"Prossimo turno";status.hidden=true;meta.append(status);
      if(n.time){const time=document.createElement("small");time.textContent=n.time;meta.append(time);}
      copy.append(name,meta);card.append(avatar,copy);list.append(card);
    }
    list.hidden=!people.length;$("gs-empty").hidden=!!people.length;$("gs-empty").textContent=empty;
  }
  const sync=!navigator.onLine?"Offline":"";
  if($("gs-sync").textContent!==sync)$("gs-sync").textContent=sync;
}
function gsOpen(){
  if(!gsAllowed()||!$("guest-saver").hidden)return;
  gsPrevious={overflow:document.body.style.overflow,app:$("app").inert,fab:$("fab").inert,focus:document.activeElement};
  $("guest-saver").hidden=false;document.body.style.overflow="hidden";$("app").inert=true;$("fab").inert=true;
  gsSignature="";gsServiceSignature="";gsPaint();gsShowControls();gsTimer=setInterval(gsPaint,5000);$("gs-exit").focus({preventScroll:true});
}
function gsClose(){
  clearInterval(gsTimer);gsTimer=0;clearTimeout(gsControlsTimer);
  const panel=$("guest-saver");delete panel.dataset.controls;panel.hidden=true;gsSignature="";gsServiceSignature="";$("gs-services-list").replaceChildren();$("gs-services").hidden=true;panel.dataset.services="no";$("gs-people").replaceChildren();$("gs-empty").textContent="";
  if(gsPrevious){const prev=gsPrevious;gsPrevious=null;document.body.style.overflow=prev.overflow;$("app").inert=prev.app;$("fab").inert=prev.fab;prev.focus?.focus({preventScroll:true});}
}
function gsInit(){
  const launch=$("guest-saver-launch"),root=document.documentElement,b=$("gs-fullscreen");
  const enter=root.requestFullscreen||root.webkitRequestFullscreen,exit=document.exitFullscreen||document.webkitExitFullscreen,active=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
  const paint=()=>{launch.hidden=!desktopWorkspace()||!(ospite()||(root.dataset.ui4==="1"&&!senzaIdentita()));b.hidden=!enter||!exit||(document.fullscreenEnabled===false&&!root.webkitRequestFullscreen);b.textContent=active()?"Esci da fullscreen":"Schermo intero";if(!$("guest-saver").hidden&&!gsAllowed())gsClose();};
  launch.onclick=gsOpen;$("gs-exit").onclick=gsClose;$("guest-saver").addEventListener("pointermove",gsShowControls,{passive:true});$("guest-saver").addEventListener("keydown",gsShowControls);
  b.onclick=async()=>{try{if(active())await exit.call(document);else await enter.call(root);}catch(e){b.textContent="Usa F11";}paint();};
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("guest-saver").hidden){e.preventDefault();gsClose();}});
  document.addEventListener("fullscreenchange",paint);document.addEventListener("webkitfullscreenchange",paint);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)gsPaint();});
  const mq=matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)");
  if(mq.addEventListener)mq.addEventListener("change",paint);else mq.addListener(paint);
  new MutationObserver(paint).observe(root,{attributes:true,attributeFilter:["data-identity","data-minimal","data-auth","data-ui4"]});
  paint();
}

function initSystemBack(){
  const routes=[
    ["tenda",chiudiTenda],["settings-panel",chiudiImpostazioni],["profile-panel",chiudiProfilo],
    ["admin",chiudiAdmin],["vista",chiudiVista],["guest-saver",gsClose],["hours-tool",hoursClose],["stampa-sede",chiudiStampaSede],["guida",chiudiGuida],
    ["giorno-menu",chiudiGiornoMenu],["scrivi",()=>chiudiScrivi(false)],["richiesta",chiudiRichiesta],
    ["sposta",chiudiSposta],["pin",chiudiPin],["push-panel",chiudiPush],["servizio",chiudiServizio],
    ["native-sheet",()=>nativeFinish(null)],["cal-import-dialog",ciClose],["cal-modal",calClose],["auth-test",()=>chiudiAuthTest()],["cc-master-dialog",()=>ccMasterClose(null)],["booking-panel",()=>bookingClose()]
  ];
  const close=new Map(routes);
  const hiddenRoutes=new Set(["auth-test","cc-master-dialog","booking-panel","native-sheet","guest-saver"]);
  const session=Date.now().toString(36)+Math.random().toString(36).slice(2);
  let current=[],index=0,waiting=false,handling=false;
  const visible=id=>{const el=$(id);if(id==="cal-import-dialog")return el.open;return hiddenRoutes.has(id)?!el.hidden&&!(id==="booking-panel"&&bookingClosing)&&!(id==="native-sheet"&&el.classList.contains("native-closing")):el.classList.contains("aperta")&&!el.classList.contains("chiude")&&!(id==="profile-panel"&&profileClosing);};
  function snapshot(){
    const active=routes.map(r=>r[0]).filter(id=>visible(id)&&!(handling&&id==="native-sheet"));
    // Retain opening order, not DOM order, for nested overlays.
    const ui4Order=document.documentElement.dataset.ui4==="1"?window.__u4OverlayOrder?.():null;const ordered=(ui4Order||current).filter(k=>active.includes(k));for(const k of active)if(!ordered.includes(k))ordered.push(k);
    if(active.includes("profile-panel")){
      const chain={home:[],history:["history"],people:["people"],detail:["people","detail"],detailHistory:["people","detail","detailHistory"],bookings:["bookings"],tips:["tips"],career:["career"],custom:["custom"]}[profMemberPage]||[];
      ordered.splice(ordered.indexOf("profile-panel")+1,0,...chain.map(k=>"profile:"+k));
    }
    if(active.includes("admin")&&ccPage!=="home")ordered.splice(ordered.indexOf("admin")+1,0,"admin:"+ccPage);
    return ["tab:"+S.tab,...ordered];
  }
  // Trap keyboard focus within the top custom overlay; native dialogs manage their own focus.
  document.addEventListener("keydown",e=>{
    if(e.key!=="Tab"||e.defaultPrevented||document.querySelector("dialog[open]"))return;
    const stack=snapshot(),id=stack.slice().reverse().find(k=>close.has(k));
    if(!id||id==="native-sheet"||id==="cal-import-dialog")return;
    const root=$(id),nodes=[...root.querySelectorAll("button,input,select,textarea,a[href],[tabindex],[contenteditable=true]")].filter(el=>el.tabIndex>=0&&!el.disabled&&!el.closest("[hidden],[inert],[aria-hidden=true]")&&el.getClientRects().length&&getComputedStyle(el).visibility!=="hidden");
    if(!nodes.length)return;
    const active=document.activeElement,first=nodes[0],last=nodes[nodes.length-1];
    if(!root.contains(active)||(e.shiftKey&&active===first)||(!e.shiftKey&&active===last)){e.preventDefault();(e.shiftKey?last:first).focus({preventScroll:true});}
  });
  const equal=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
  const prefix=(a,b)=>a.length<=b.length&&a.every((x,i)=>x===b[i]);
  const url=stack=>location.pathname+location.search+(stack[0]==="tab:turni"?"":"#"+stack[0].slice(4));
  function write(stack,push){if(push)index++;history[push?"pushState":"replaceState"]({turniNav:session,index,stack},"",url(stack));current=stack;}
  try{write(snapshot(),false);}catch(e){return;}
  function sync(){
    if(waiting||handling)return;
    const next=snapshot();if(equal(current,next))return;
    if(prefix(next,current)&&index>0){
      const delta=Math.min(current.length-next.length,index);waiting=true;history.go(-delta);return;
    }
    write(next,true);
  }
  const observer=new MutationObserver(sync);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","class","data-attiva","open"]});
  window.addEventListener("popstate",async e=>{
    const state=e.state;
    if(!state||state.turniNav!==session){return;}
    const target=state.stack,previous=current,wasWaiting=waiting;waiting=false;handling=true;
    const oldIndex=index;index=state.index;
    try{
      if(wasWaiting){const actual=snapshot();write(actual,false);return;}
      if(prefix(target,previous)){
        for(let i=previous.length-1;i>=target.length;i--){
          const key=previous[i];
          if(key.startsWith("profile:"))await profMemberBack();else if(key.startsWith("admin:"))ccNavigate("home");else await close.get(key)?.();
          const actual=snapshot();
          if(actual.includes(key)){ // Busy operation or discard confirmation declined.
            current=actual;waiting=true;history.go(oldIndex-index);return;
          }
        }
        write(snapshot(),false);
      }else if(target.length===1&&previous.length===1){
        vaiTab(target[0].slice(4));write(snapshot(),false);
      }else{
        // Forward navigation must not resurrect stale drafts or privileged dialogs.
        write(snapshot(),false);
      }
    }finally{handling=false;}
  });
}

/* Seasonal preference is local and scoped to the current December (Rome). */
function xmasInit(){
  const root=document.documentElement,snow=$("xmas-snow"),saverToggle=$("gs-xmas-toggle"),qualityButton=$("gs-xmas-quality"),saver=$("guest-saver"),saverSnow=document.querySelector(".gs-xmas-snow"),offers=[],toggle=$("xmas-switch"),motion=$("xmas-motion"),reduce=matchMedia("(prefers-reduced-motion: reduce)");
  const season=()=>{const d=giornoRoma();return d.slice(5,7)==="12"?d.slice(0,4):"";};
  let saved="",effects=true,quality="eco";
  try{saved=localStorage.getItem("turni-xmas-season")||"";effects=localStorage.getItem("turni-xmas-motion")!=="0";quality=["eco","full","static"].includes(localStorage.getItem("turni-xmas-quality"))?localStorage.getItem("turni-xmas-quality"):"eco";}catch(e){}
  function paint(){
    const year=season(),on=!!year&&saved===year,animated=on&&effects&&!reduce.matches&&!document.hidden;
    const saverOpen=!saver.hidden;root.dataset.gsOpen=saverOpen?"1":"0";root.dataset.xmas=on?"1":"0";root.dataset.xmasMotion=animated?"1":"0";root.dataset.xmasQuality=quality;qualityButton.hidden=!on;qualityButton.textContent="Effetti: "+({eco:"Eco",full:"Fluido",static:"Statico"})[quality];qualityButton.setAttribute("aria-label",qualityButton.textContent+" · cambia modalità");qualityButton.removeAttribute("aria-pressed");
    for(const offer of offers){offer.hidden=!year;const b=offer.querySelector("button");b.setAttribute("aria-pressed",String(on));b.textContent=on?"Disattiva":"Attiva";offer.querySelector(".xmas-copy span").textContent=on?"Buone feste dalla Misericordia!":"Accendi la magia delle feste.";}
    $("xmas-settings").hidden=!year;$("xmas-motion-row").hidden=!on;toggle.checked=on;motion.checked=effects;motion.disabled=reduce.matches;
    saverToggle.hidden=!year;saverToggle.setAttribute("aria-pressed",String(on));saverToggle.textContent=on?"✦ Natale · Attivo":"✦ Natale";
    if(on&&saverOpen&&!saverSnow.children.length){for(let j=0;j<24;j++){const f=document.createElement("i");f.style.cssText="--x:"+((j*37+11)%100)+"%;--s:"+(2+j%5)+"px;--o:"+(.15+(j%5)*.11)+";--static:"+((j*23)%100)+"vh;--t:"+(12+j%16)+"s;--d:-"+(j*2.7%25)+"s";saverSnow.append(f);}}
    if((!on||!saverOpen)&&saverSnow.children.length)saverSnow.replaceChildren();
    const homeAnimated=animated&&!saverOpen;
    snow.hidden=!homeAnimated;
    if(homeAnimated&&!snow.children.length){
      const count=matchMedia("(min-width: 900px)").matches?30:18;
      for(let j=0;j<count;j++){const f=document.createElement("i");f.style.cssText="--x:"+((j*37+11)%100)+"%;--s:"+(2+j%3)+"px;--o:"+(.17+(j%4)*.08)+";--t:"+(12+j%9)+"s;--d:-"+(j*2.7%19)+"s";snow.append(f);}
    }
    if(!homeAnimated&&snow.children.length)snow.replaceChildren();
  }
  function set(on){saved=on?season():"";try{localStorage.setItem("turni-xmas-season",saved);}catch(e){}paint();}
  for(const offer of offers)offer.querySelector("button").addEventListener("click",()=>set(!toggle.checked));
  toggle.addEventListener("change",()=>set(toggle.checked));
  saverToggle.addEventListener("click",()=>set(!toggle.checked));
  qualityButton.addEventListener("click",()=>{quality=({eco:"static",static:"full",full:"eco"})[quality];try{localStorage.setItem("turni-xmas-quality",quality);}catch(e){}paint();});
  new MutationObserver(paint).observe(saver,{attributes:true,attributeFilter:["hidden"]});
  motion.addEventListener("change",()=>{effects=motion.checked;try{localStorage.setItem("turni-xmas-motion",effects?"1":"0");}catch(e){}paint();});
  document.addEventListener("visibilitychange",paint);window.addEventListener("pageshow",paint);window.addEventListener("focus",paint);
  if(reduce.addEventListener)reduce.addEventListener("change",paint);else reduce.addListener(paint);
  setInterval(paint,60000);paint();
}

// Suspend decorative animation while the PWA is backgrounded.
function syncUiVisibility(){document.documentElement.dataset.uiHidden=document.hidden?"1":"0";}
document.addEventListener("visibilitychange",syncUiVisibility);syncUiVisibility();
initBookingSticky();
try{initBetaUI();}catch(e){disableBetaAfterError(e);}
xmasInit();
initNativeControls();
initServiceDisclosure();
hoursInit();
desktopInit();
gsInit();
initSystemBack();
if(minimalAttiva()||senzaIdentita()){$("startup-splash").hidden=true;document.documentElement.classList.add("startup-ready");}
netInit();
iosLabInit();
avvia().catch(e=>{console.error('Startup failed',e);if(window.__turniBootFailed)window.__turniBootFailed();});
if(window.__turniBootOK)window.__turniBootOK();

/* Opt-in visual shell; no duplicated state, API calls or credentials. */
function initBetaUI(){
 const root=document.documentElement,nav=$("beta-nav"),toggle=$("beta-ui-switch"),status=$("beta-ui-status"),tabs=$("tabs"),badge=$("badge-avvisi");
 const paint=()=>{
   const on=root.dataset.ui==="beta",guest=ospite(),active=tabs.dataset.attiva||"turni";
   toggle.checked=on;status.textContent=on?"UI 3.0 Beta attiva · torna indietro quando vuoi." :root.dataset.ui4==="1"?"UI 3.0 disattivata":"Interfaccia classica attiva.";
   nav.hidden=!on||guest;
   const buttons=[...nav.querySelectorAll("[data-beta-tab]")];
   for(const b of buttons){
     const key=b.dataset.betaTab;b.hidden=guest&&key!=="turni"||key==="ore"&&!TAB_ATTIVE.includes("ore");
     if(key!=="utilita"){if(key===active)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}
   }
   const visible=buttons.filter(b=>!b.hidden),index=visible.findIndex(b=>b.dataset.betaTab===active);
   nav.style.setProperty("--beta-count",String(visible.length));nav.style.setProperty("--beta-index",String(Math.max(0,index)));
   const dot=$("beta-avvisi-count");dot.hidden=badge.hidden;dot.textContent=badge.textContent;
   const title=$("beta-page-title");title.textContent=({turni:guest&&supervisore()?"Supervisione":"Turni",avvisi:"Avvisi",calendario:"Calendario",ore:"Ore"})[active]||"Turni";
 };
 toggle.addEventListener("change",()=>{
   const on=toggle.checked;
   try{localStorage.setItem("turni-ui-beta",on?"1":"0");}catch(e){toast("Preferenza disponibile solo per questa sessione.","err");}
   if(on)root.dataset.ui="beta";else delete root.dataset.ui;
   mostraTestata();misuraTestata();paint();betaWeekSummary();
 });
 nav.addEventListener("click",e=>{const b=e.target.closest("[data-beta-tab]");if(!b||b.hidden)return;const key=b.dataset.betaTab;if(key==="utilita"){apriTenda();return;}const target=$("tab-"+key);if(target&&!target.hidden)target.click();});
 const observer=new MutationObserver(()=>{try{paint();}catch(e){observer.disconnect();disableBetaAfterError(e);}});observer.observe(root,{attributes:true,attributeFilter:["data-ui","data-ui4","data-identity","data-role","data-minimal"]});observer.observe(tabs,{attributes:true,attributeFilter:["data-attiva","style"]});observer.observe(badge,{attributes:true,attributeFilter:["hidden"],childList:true,characterData:true,subtree:true});
 paint();
}

/* Read-only summaries shared with the existing state, without network requests. */
function betaWeekSummary(){try{renderBetaWeekSummary();}catch(e){disableBetaAfterError(e);}}
function disableBetaAfterError(e){console.error('Beta UI disabled:',e);delete document.documentElement.dataset.ui;try{localStorage.setItem('turni-ui-beta','0');}catch(_){}for(const id of ['beta-nav','beta-week-summary','beta-booking-summary']){const el=$(id);if(el)el.hidden=true;}}
function renderBetaWeekSummary(){
 const box=$("beta-week-summary");if(!box)return;
 const ready=document.documentElement.dataset.ui==="beta"&&S.pronto&&!supervisore()&&settimanaValida(S.settimana);
 box.hidden=!ready;if(!ready)return;
 const today=giornoRoma(),d=GIORNI.findIndex((_,i)=>spostaData(S.settimana,i)===today);
 const services=Array.isArray(S.servizi)?S.servizi.filter(x=>x.data>=S.settimana&&x.data<=spostaData(S.settimana,6)).length:0;
 const shifts=GIORNI.reduce((total,_,i)=>total+["M","P"].filter(t=>nomiTurno(i+"-"+t).length>0).length,0);
 const mine=ospite()?"—":String(GIORNI.reduce((total,_,i)=>total+["M","P"].filter(t=>nomiTurno(i+"-"+t).includes(localIdentity)).length,0));
 const set=(id,value)=>{const el=$(id);if(el.textContent!==String(value))el.textContent=String(value);};
 set("beta-week-period",periodoSettimana(S.settimana));set("beta-week-state",S.bloccati?"Definitiva":"Modificabile");set("beta-week-shifts",shifts);set("beta-week-mine",mine);set("beta-week-services",services);
 $("beta-week-mine-tile").hidden=ospite();box.dataset.locked=String(S.bloccati);
 set("beta-week-day",d>=0?"Oggi · "+GIORNI[d]:"Programma settimanale");
}
function betaBookingSummary(){try{renderBetaBookingSummary();}catch(e){disableBetaAfterError(e);}}
function renderBetaBookingSummary(){
 if(!bookingDraft)return;
 const d=bookingDraft,box=$("beta-booking-summary");if(!box)return;
 const on=document.documentElement.dataset.ui==="beta";box.hidden=!on;if(!on)return;
 $("beta-booking-total").textContent=String(d.keys.size);
 $("beta-booking-morning").textContent=String([...d.keys].filter(k=>k.endsWith("-M")).length);
 $("beta-booking-afternoon").textContent=String([...d.keys].filter(k=>k.endsWith("-P")).length);
}

/* Siri bridge setup; no session credentials ever leave the existing authenticated API. */
(function(){
"use strict";
const panel=$("siri-settings"),details=$("siri-details"),status=$("siri-status"),setup=$("siri-setup"),code=$("siri-code");
let value="",busy=false;
function allowed(){return authMode==="secure"&&!ospite()&&!senzaIdentita()&&!authEnding&&!!authToken;}
function clear(){value="";code.textContent="";setup.hidden=true;}
function paint(){panel.hidden=!allowed();if(panel.hidden){clear();details.hidden=true;}}
function finish(message){status.textContent=message;}
async function call(action){return fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:action})});}
async function run(action){if(busy||!allowed())return;busy=true;$("siri-issue").disabled=true;$("siri-revoke").disabled=true;try{const r=await call(action);if(!r||!r.ok)throw Error(r?.errore||"Risposta non valida.");if(action==="siri_issue"){if(typeof r.codice!=="string"||!r.codice)throw Error("Codice non ricevuto.");value=r.codice;code.textContent=value;setup.hidden=false;finish("Codice generato. Configura il comando rapido su questo iPhone.");}else{clear();finish("Codice revocato.");}}catch(e){finish("Siri non disponibile: verifica che il bridge Apps Script sia stato pubblicato. "+String(e.message||""));}finally{busy=false;$("siri-issue").disabled=false;$("siri-revoke").disabled=false;paint();}}
$("siri-config").addEventListener("click",()=>{details.hidden=!details.hidden;});
$("siri-issue").addEventListener("click",()=>run("siri_issue"));$("siri-revoke").addEventListener("click",()=>run("siri_revoke"));
async function copy(text){try{await navigator.clipboard.writeText(text);finish("Copiato.");}catch(e){finish("Copia non disponibile. Seleziona il testo manualmente.");}}
$("siri-copy-url").addEventListener("click",()=>copy(URL_SCRIPT));$("siri-copy-code").addEventListener("click",()=>{if(value)copy(value);});
new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:["data-auth","data-role","data-identity"]});
$("apri-impostazioni").addEventListener("click",paint);paint();
})();
