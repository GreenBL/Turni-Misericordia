/* Agenda: dedicated API, never invokes notification functions. */
const CAL_PLUS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const calFabOriginal=$("fab").innerHTML;
const CAL_CATS={convivialita:["Convivialità","#c084fc"],formazione:["Formazione","#60a5fa"],ente:["Ente","#eab308"],volontari:["Volontari","#34d399"],altro:["Altro","#94a3b8"]};
let calDate=giornoRoma(),calMonth=calDate.slice(0,7),calRows=[],calSeq=0,calMode="none",calCat="altro",calId="",calBusy=false,calReady=false,calLoading=false;
const calCache=new Map(),calCacheAt=new Map(),calFilters=new Set(Object.keys(CAL_CATS));
let calPending=null,calRecoverDraft=null;
const futureEventCache=new Map(),futureEventFlights=new Map();
let futureEventOwner="",futureEventGeneration=0;
function futureEventsReset(){futureEventGeneration++;futureEventCache.clear();futureEventFlights.clear();}
function futureEventsScope(){const owner=JSON.stringify([localIdentity,authMode,authToken]);if(owner!==futureEventOwner){futureEventsReset();futureEventOwner=owner;}return owner;}
function futureEventMonths(week){return [...new Set([week.slice(0,7),spostaData(week,6).slice(0,7)])];}
function weekCalendarEvents(week,date){
 if(!week||(ospite()&&!supervisore())||senzaIdentita())return [];
 if(week===S.settimana)return S.eventiSettimana.filter(e=>e.data===date);
 futureEventsScope();return (futureEventCache.get(date.slice(0,7))?.rows||[]).filter(e=>e.data===date);
}
function futureEventsState(week){futureEventsScope();const months=futureEventMonths(week);return months.some(m=>futureEventFlights.has(m))?"loading":months.every(m=>futureEventCache.has(m)&&!futureEventCache.get(m).stale)?"ready":"unavailable";}
function futureEventsRefresh(week){
 if(supervisore())supervisorPaint();
 if(bookingDraft?.week===week&&!$("booking-panel").hidden)bookingEventsPaint();
 if($("vista").classList.contains("aperta")&&vistaData().week===week){vistaExportRefresh();vistaEventsStatus();}
}
function loadFutureWeekEvents(week){
 if(!week||week===S.settimana||(ospite()&&!supervisore())||senzaIdentita()||!settimanaValida(week))return Promise.resolve();
 const owner=futureEventsScope(),gen=futureEventGeneration;
 const jobs=futureEventMonths(week).map(month=>{
   const hit=futureEventCache.get(month);if(hit&&Date.now()-hit.at<30000)return Promise.resolve();
   if(futureEventFlights.has(month))return futureEventFlights.get(month);
   const p=Promise.resolve().then(async()=>{try{
     const j=DEMO?{ok:true,eventi:calCache.get(month)||[]}:await fetchJson(URL_SCRIPT+"?"+new URLSearchParams({azione:"calendario_lista",mese:month,volontario:localIdentity,_:Date.now()}));
     if(!j.ok||!Array.isArray(j.eventi))throw Error(j.errore||"Eventi non disponibili");
     if(owner!==futureEventsScope()||gen!==futureEventGeneration)return;
     futureEventCache.set(month,{rows:normalizzaEventiTurni(j.eventi).filter(e=>e.data.startsWith(month)),at:Date.now()});
   }catch(e){if(owner===futureEventsScope()&&gen===futureEventGeneration&&hit)futureEventCache.set(month,{...hit,at:0,stale:true});}
   finally{if(gen===futureEventGeneration&&futureEventFlights.get(month)===p)futureEventFlights.delete(month);}});
   futureEventFlights.set(month,p);return p;
 });
 futureEventsRefresh(week);return Promise.all(jobs).then(()=>{if(owner===futureEventsScope()&&gen===futureEventGeneration)futureEventsRefresh(week);});
}

function calVisibleRows(){if(!calPending||calPending.actor!==localIdentity||calPending.token!==authToken)return calRows;const p=calPending.payload;const rows=calRows.filter(e=>!p.id||e.id!==p.id);if(p.azione!=="calendario_elimina"&&p.data.slice(0,7)===calMonth)rows.push({...p,id:p.id||"pending-create",autore:localIdentity,pending:true});return rows;}
const calFmt=(d,opt)=>new Intl.DateTimeFormat("it-IT",Object.assign({timeZone:"UTC"},opt)).format(new Date(d+"T12:00:00Z"));
const calKey=(y,m,d)=>String(y).padStart(4,"0")+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0");
let calPaintedMonth="",calPaintedDate="",calPaintedGrid="",calPaintedAgenda="";
function calPaint(){
  const visibleRows=calVisibleRows();
  $("cal-month").textContent=calFmt(calMonth+"-01",{month:"long",year:"numeric"});
  const [y,m]=calMonth.split("-").map(Number),first=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7,n=new Date(Date.UTC(y,m,0)).getUTCDate();
  const grid=$("cal-grid"),monthChanged=calPaintedMonth!==calMonth,dateChanged=calPaintedDate!==calDate,pending=calLoading&&!calReady,gridKey=JSON.stringify([calMonth,pending,calReady,visibleRows.map(e=>[e.data,e.categoria]),[...calFilters]]),gridChanged=gridKey!==calPaintedGrid;
  grid.setAttribute("aria-busy",String(pending));$("cal-events").setAttribute("aria-busy",String(pending));
  if(gridChanged){const fragment=document.createDocumentFragment();
  ["Lun","Mar","Mer","Gio","Ven","Sab","Dom"].forEach(v=>{const el=document.createElement("span");el.className="cal-weekday";el.textContent=v;fragment.append(el);});
  for(let i=0;i<first;i++)fragment.append(document.createElement("span"));
  for(let d=1;d<=n;d++){
    if(pending){const sk=document.createElement("span");sk.className="cal-day cal-sk-cell";sk.setAttribute("aria-hidden","true");fragment.append(sk);continue;}
    const date=calKey(y,m,d),rows=visibleRows.filter(e=>e.data===date&&calFilters.has(e.categoria)),b=document.createElement("button");b.type="button";b.className="cal-day";b.textContent=d;b.setAttribute("aria-pressed",String(date===calDate));b.setAttribute("aria-label",calFmt(date,{day:"numeric",month:"long"})+(calReady?", "+rows.length+" eventi":", eventi non disponibili"));
    if(date===giornoRoma())b.setAttribute("aria-current","date");
    if(rows.length){const colors=[...new Set(rows.map(e=>CAL_CATS[e.categoria][1]))];b.classList.add("has-events");b.style.setProperty("--cal-gradient","linear-gradient(135deg,"+(colors.length===1?[colors[0],colors[0]]:colors).join(",")+")");const count=document.createElement("i");count.textContent=rows.length;b.append(count);}
    b.dataset.date=date;b.onclick=()=>{if(calMoving||calDate===date)return;calDate=date;calPaint();};fragment.append(b);
  }
  grid.replaceChildren(fragment);calPaintedGrid=gridKey;
  }
  for(const b of grid.querySelectorAll("button.cal-day")){const selected=b.dataset.date===calDate;b.setAttribute("aria-pressed",String(selected));b.classList.toggle("cal-selected",selected&&dateChanged&&!monthChanged);}
  if(monthChanged){const dir=calPaintedMonth&&calMonth<calPaintedMonth?-1:1;for(const el of [grid,$("cal-month")]){el.style.setProperty("--cal-enter",dir*36+"px");el.classList.remove("cal-month-leave","cal-month-motion");void el.offsetWidth;el.classList.add("cal-month-motion");}}
  calPaintedMonth=calMonth;calPaintedDate=calDate;
  $("cal-date").textContent=calFmt(calDate,{weekday:"long",day:"numeric",month:"long"});
  const rows=visibleRows.filter(e=>e.data===calDate&&calFilters.has(e.categoria)).sort((a,b)=>(a.modalita==="all"?"":a.ora||"99:99").localeCompare(b.modalita==="all"?"":b.ora||"99:99"));
  $("cal-count").textContent=calReady?rows.length+(rows.length===1?" evento":" eventi"):"";
  const list=$("cal-events"),agendaKey=JSON.stringify([calDate,calReady,pending,localIdentity,rows]);if(agendaKey===calPaintedAgenda)return;calPaintedAgenda=agendaKey;list.replaceChildren();
  if(pending){const fragment=document.createDocumentFragment();for(let i=0;i<2;i++){const card=document.createElement("div");card.className="card cal-sk-event";card.setAttribute("aria-hidden","true");for(let j=0;j<4;j++){const line=document.createElement("span");line.className="cal-sk-line";card.append(line);}fragment.append(card);}list.append(fragment);return;}
  if(!rows.length){const p=document.createElement("div");p.className="card cal-empty";p.textContent=calReady?"Nessun evento programmato":"Eventi non disponibili";list.append(p);}
  rows.forEach(e=>{const c=document.createElement("article");c.className="card cal-event";c.style.setProperty("--cat",CAL_CATS[e.categoria][1]);const top=document.createElement("div");top.className="cal-event-top";const lab=document.createElement("b");lab.textContent="● "+CAL_CATS[e.categoria][0];const time=document.createElement("span");time.textContent=e.modalita==="all"?"Tutto il giorno":e.ora||"Orario da definire";top.append(lab,time);const h=document.createElement("h3");h.textContent=e.titolo;c.append(top,h);if(e.descrizione){const p=document.createElement("p");p.textContent=e.descrizione;c.append(p);}const by=document.createElement("small");by.className="cal-event-top";by.textContent=e.pending?"Salvataggio in corso…":"Aggiunto da "+titolo(e.autore);c.append(by);if(e.pending)c.classList.add("cal-event-pending");if(!e.pending&&e.autore===localIdentity){const actions=document.createElement("div");actions.className="cal-event-actions";for(const [label,fn] of [["Modifica",()=>calEdit(e)],["Elimina",()=>calDelete(e)]]){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=fn;actions.append(b);}c.append(actions);}list.append(c);});
  [...list.children].forEach((el,i)=>{el.classList.add("cal-agenda-motion");el.style.setProperty("--cal-delay",Math.min(i,5)*28+"ms");});
}
function calValid(rows){return rows.filter(e=>e&&typeof e.data==="string"&&Object.hasOwn(CAL_CATS,e.categoria)&&typeof e.titolo==="string"&&typeof e.autore==="string");}
async function calLoad(){
  const month=calMonth,seq=++calSeq;calRows=calCache.get(month)||[];calReady=calCache.has(month);calLoading=true;$("cal-status").dataset.loading="true";$("cal-status").textContent="Caricamento eventi…";$("cal-retry").hidden=true;calPaint();
  try{const j=DEMO?{ok:true,eventi:calRows}:await fetchJson(URL_SCRIPT+"?"+new URLSearchParams({azione:"calendario_lista",mese:month,volontario:localIdentity,_:Date.now()}));if(!j.ok||!Array.isArray(j.eventi))throw Error(j.errore||"Calendario non disponibile sul server.");const rows=calValid(j.eventi);if(seq!==calSeq)return;calCache.set(month,rows);calCacheAt.set(month,Date.now());calRows=rows;calReady=true;calLoading=false;calendarTurniMonthUpdated(month,rows);$("cal-status").dataset.loading="false";$("cal-status").textContent="";calPaint();}
  catch(e){if(seq!==calSeq)return;calLoading=false;$("cal-status").dataset.loading="false";$("cal-status").textContent=e.message;$("cal-retry").hidden=false;calPaint();}
}
function calUseRecentMonth(){if(!calCache.has(calMonth)||Date.now()-(calCacheAt.get(calMonth)||0)>30000)return false;++calSeq;calRows=calCache.get(calMonth);calReady=true;calLoading=false;$("cal-status").dataset.loading="false";$("cal-status").textContent="";$("cal-retry").hidden=true;calPaint();return true;}
function calOpen(){if(!ospite()&&!senzaIdentita()&&!calBusy&&!calUseRecentMonth())calLoad();}
let calMoving=false;
const calMotionWait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function calNavigate(date){
  if(calMoving||calBusy)return;
  const month=date.slice(0,7);
  if(month===calMonth){calDate=date;calPaint();if(!calReady&&!calLoading)calLoad();return;}
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const controls=[$("cal-prev"),$("cal-next"),$("cal-today")],parts=[$("cal-grid"),$("cal-month")];
  const dir=month>calMonth?1:-1;
  calMoving=true;controls.forEach(b=>b.disabled=true);
  try{
    if(!reduced){for(const el of parts){el.style.setProperty("--cal-exit",-dir*36+"px");el.classList.remove("cal-month-motion");void el.offsetWidth;el.classList.add("cal-month-leave");}await calMotionWait(110);}
    calMonth=month;calDate=date;
    if(!calUseRecentMonth())calLoad();
    if(!reduced)await calMotionWait(160);
  }finally{parts.forEach(el=>el.classList.remove("cal-month-leave","cal-month-motion"));controls.forEach(b=>b.disabled=false);calMoving=false;}
}
function calMove(delta){const [y,m]=calMonth.split("-").map(Number),d=new Date(Date.UTC(y,m-1+delta,1));return calNavigate(calKey(d.getUTCFullYear(),d.getUTCMonth()+1,1));}
function calControls(){for(const b of $("cal-modes").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.mode===calMode));const time=$("cal-time"),showTime=calMode==="time";if(time.hidden&&showTime){time.classList.remove("cal-time-in");time.hidden=false;void time.offsetWidth;time.classList.add("cal-time-in");}else time.hidden=!showTime;$("cal-time").required=calMode==="time";for(const b of $("cal-categories").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.cat===calCat));}
function calEdit(e){if(calBusy||ospite()||senzaIdentita())return;calId=e?e.id:"";calMode=e?e.modalita:"none";calCat=e?e.categoria:"altro";$("cal-modal-title").textContent=e?"Modifica evento":"Nuovo evento";$("cal-input-date").value=e?e.data:calDate;$("cal-title").value=e?e.titolo:"";$("cal-desc").value=e?e.descrizione:"";$("cal-time").value=e?e.ora:"";$("cal-error").textContent="";calControls();apriOverlay("cal-modal","cal-sheet",null);}
function calClose(){if(!calBusy)chiudiOverlay("cal-modal","cal-sheet");}
async function calWrite(payload){payload={...payload,meseVista:calMonth};if(DEMO){let rows=[...calCache.values()].flat();if(payload.id)rows=rows.filter(e=>e.id!==payload.id);if(payload.azione!=="calendario_elimina")rows.push(Object.assign({},payload,{id:payload.id||String(Date.now()),autore:localIdentity}));for(const m of new Set([calMonth,...rows.map(e=>e.data.slice(0,7)),...calCache.keys()]))calCache.set(m,rows.filter(e=>e.data.startsWith(m)));return {ok:true};}const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(payload)});if(!j.ok||j.calendario!==true)throw Error(j.errore||"Calendario non disponibile sul server.");if(j.settimanaEventi===S.settimana&&Array.isArray(j.eventiSettimana)){S.eventiSettimana=normalizzaEventiTurni(j.eventiSettimana);disegnaPeriodo();disegnaVistaBloccata();disegnaMinimal();}return j;}

function calStatusText(message){$("cal-status").dataset.loading="false";$("cal-status").textContent=message;}
function calRememberDraft(payload){calRecoverDraft={actor:localIdentity,token:authToken,payload};$("cal-draft-recover").hidden=false;}
function calForgetDraft(){calRecoverDraft=null;$("cal-draft-recover").hidden=true;}
$("cal-draft-recover").onclick=()=>{
  const draft=calRecoverDraft;if(!draft||draft.actor!==localIdentity||draft.token!==authToken||calBusy)return;
  if(!$("cal-retry").hidden){toast("Aggiorna prima il calendario per verificare l’esito.","err");return;}
  const p=draft.payload;calEdit(p.id?p:null);calId=p.id||"";calMode=p.modalita;calCat=p.categoria;
  $("cal-input-date").value=p.data;$("cal-title").value=p.titolo;$("cal-desc").value=p.descrizione;$("cal-time").value=p.ora;calControls();
  calForgetDraft();
};
async function calApplyWriteMonth(j,date){
  futureEventsReset();
  if(date){calDate=date;calMonth=date.slice(0,7);}
  ++calSeq; // An earlier in-flight month read may not overwrite the committed snapshot.
  if(!DEMO){
    calCache.clear();calCacheAt.clear();
    if(typeof j.meseEventi==="string"&&Array.isArray(j.eventiMese)){calCache.set(j.meseEventi,calValid(j.eventiMese));calCacheAt.set(j.meseEventi,Date.now());}
  }
  if(calCache.has(calMonth)){
    calRows=calCache.get(calMonth);calReady=true;calLoading=false;
    $("cal-retry").hidden=true;calStatusText("");calPaint();
    return;
  }
  await calLoad(); // Compatible with old backend or unavailable post-write projection.
}
async function calSave(ev){
  ev.preventDefault();if(calBusy)return;
  const data=$("cal-input-date").value,t=$("cal-title").value.trim();if(!t)return;
  const payload={azione:calId?"calendario_modifica":"calendario_crea",id:calId,volontario:localIdentity,data,titolo:t,descrizione:$("cal-desc").value.trim(),modalita:calMode,ora:calMode==="time"?$("cal-time").value:"",categoria:calCat};
  const actor=localIdentity,token=authToken,optimistic=calReady&&data.slice(0,7)===calMonth;
  $("cal-error").textContent="";calBusy=true;S.salvando=true;
  $("cal-save").disabled=true;$("cal-save").setAttribute("aria-busy","true");$("cal-cancel").disabled=true;
  try{
    if(optimistic){calPending={actor,token,payload};calDate=data;calStatusText("Salvataggio evento…");chiudiOverlay("cal-modal","cal-sheet");calPaint();}
    const j=await calWrite(payload);
    if(actor!==localIdentity||token!==authToken)return;
    calPending=null;calForgetDraft();
    if(!optimistic)chiudiOverlay("cal-modal","cal-sheet");
    await calApplyWriteMonth(j,data);toast("Evento salvato","ok");
  }catch(e){
    if(actor!==localIdentity||token!==authToken)return;
    calPending=null;calPaint();
    if(optimistic){calRememberDraft(payload);calStatusText(e.netKind?"Esito incerto. Aggiorna il calendario prima di recuperare la bozza.":e.message);$("cal-retry").hidden=!e.netKind;toast(e.message,"err");}
    else $("cal-error").textContent=e.message;
  }finally{calPending=null;calBusy=false;S.salvando=false;$("cal-save").disabled=false;$("cal-save").removeAttribute("aria-busy");$("cal-cancel").disabled=false;}
}
async function calDelete(e){
  if(calBusy||!await nativeConfirm("L’evento sarà rimosso dal calendario.",{title:"Eliminare l’evento?",danger:true,ok:"Elimina"}))return;
  if(calBusy)return;
  const actor=localIdentity,token=authToken,payload={azione:"calendario_elimina",id:e.id,volontario:localIdentity};
  calBusy=true;S.salvando=true;
  try{
    calPending={actor,token,payload};calStatusText("Eliminazione evento…");calPaint();
    const j=await calWrite(payload);if(actor!==localIdentity||token!==authToken)return;
    calPending=null;await calApplyWriteMonth(j);toast("Evento eliminato","ok");
  }catch(err){
    if(actor!==localIdentity||token!==authToken)return;
    calPending=null;calPaint();calStatusText(err.netKind?"Esito incerto. Aggiorna il calendario per verificare.":err.message);$("cal-retry").hidden=!err.netKind;toast(err.message,"err");
  }finally{calPending=null;calBusy=false;S.salvando=false;}
}
for(const [key,[name,color]] of Object.entries(CAL_CATS)){const b=document.createElement("button");b.type="button";b.dataset.cat=key;b.style.setProperty("--cat",color);b.textContent=name;b.onclick=()=>{calCat=key;calControls();};$("cal-categories").append(b);const l=document.createElement("button");l.type="button";l.style.setProperty("--cat",color);l.setAttribute("aria-pressed","true");const dot=document.createElement("b");l.append(dot,document.createTextNode(name));l.onclick=()=>{if(calFilters.has(key))calFilters.delete(key);else calFilters.add(key);l.setAttribute("aria-pressed",String(calFilters.has(key)));calPaint();};$("cal-legend").append(l);}
$("cal-modes").onclick=e=>{const b=e.target.closest("[data-mode]");if(b){calMode=b.dataset.mode;calControls();}};
// JSON import schema v1. Keep this validator identical on client and server.
function calendarImportNormalize(input){
  if(!input||typeof input!=="object")throw Error("Inserisci un array JSON o un oggetto con eventi.");
  const list=Array.isArray(input)?input:input.eventi;
  if(!Array.isArray(list)||!list.length||list.length>100)throw Error("Inserisci da 1 a 100 eventi per importazione.");
  if(!Array.isArray(input)&&input.versione!==undefined&&input.versione!==1)throw Error("Versione del formato non supportata.");
  const result=[],keys=new Set();let duplicates=0;
  for(let i=0;i<list.length;i++){
    const e=list[i],err=m=>{throw Error("Evento "+(i+1)+": "+m);};
    if(!e||typeof e!=="object"||Array.isArray(e))err("oggetto non valido.");
    const fields=["data","titolo","descrizione","categoria","modalita","ora"];
    if(Object.keys(e).some(k=>!fields.includes(k)))err("campo sconosciuto. Usa il formato documentato.");
    const data=e.data;
    if(typeof data!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(data))err("data in formato AAAA-MM-GG.");
    const date=new Date(data+"T12:00:00Z");
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==data)err("data inesistente.");
    if(typeof e.titolo!=="string"||!e.titolo.trim()||e.titolo.trim().length>100)err("titolo obbligatorio (max 100 caratteri).");
    if(e.descrizione!==undefined&&(typeof e.descrizione!=="string"||e.descrizione.trim().length>1000))err("descrizione max 1000 caratteri.");
    const categoria=e.categoria===undefined?"altro":e.categoria;
    if(!["convivialita","formazione","ente","volontari","altro"].includes(categoria))err("categoria non valida.");
    const ora=e.ora===undefined?"":e.ora;
    if(typeof ora!=="string")err("ora non valida.");
    const modalita=e.modalita===undefined?(ora?"time":"none"):e.modalita;
    if(!["time","all","none"].includes(modalita))err("modalita non valida.");
    if(modalita==="time"&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(ora))err("ora in formato HH:MM.");
    if(modalita!=="time"&&ora)err("ora incompatibile con modalita.");
    const row={data,titolo:e.titolo.trim(),descrizione:(e.descrizione||"").trim(),categoria,modalita,ora};
    const key=calendarImportKey(row);
    if(keys.has(key)){duplicates++;continue;}keys.add(key);result.push(row);
  }
  return {eventi:result,duplicati:duplicates};
}
function calendarImportKey(e){return JSON.stringify([e.data,e.modalita||"none",e.ora||"",String(e.titolo||"").trim().toLowerCase()]);}

const CI_EXAMPLE="{\n  \"versione\": 1,\n  \"eventi\": [\n    {\n      \"data\": \"2026-12-08\",\n      \"titolo\": \"Evento di esempio\",\n      \"descrizione\": \"Luogo e dettagli del programma\",\n      \"categoria\": \"ente\",\n      \"modalita\": \"time\",\n      \"ora\": \"10:00\"\n    }\n  ]\n}";
const CI_PROMPT="Converti esclusivamente il manifesto, la locandina o il PDF allegato in JSON valido per il calendario Turni Misericordia. Rispondi solo con JSON, senza commenti o Markdown. Usa {\"versione\":1,\"eventi\":[{\"data\":\"AAAA-MM-GG\",\"titolo\":\"Nome evento\",\"descrizione\":\"Luogo, dettagli ed eventuale orario di fine\",\"categoria\":\"ente\",\"modalita\":\"time\",\"ora\":\"HH:MM\"}]}. Ogni appuntamento distinto è un evento. Categorie ammesse: convivialita, formazione, ente, volontari, altro. Modalita: time se l'orario di inizio è esplicito, all per eventi esplicitamente di tutto il giorno, none se l'orario non è indicato; per all e none usa ora \"\". Date ISO reali e orari locali italiani, 24 ore. Non inventare date, anni, orari o dettagli non presenti: se l'anno o la data non sono determinabili, chiedi chiarimento prima di generare il JSON. Se un evento copre più giorni, crea una voce per ogni data esplicitamente prevista, senza inventare attività. Includi eventuale luogo e orario di fine nella descrizione. Titolo max 100 caratteri, descrizione max 1000, max 100 eventi.";
let ciBatch=null,ciRaw="",ciBusy=false;
function ciStatus(message,kind=""){const el=$("ci-status");el.textContent=message;el.dataset.kind=kind;}
function ciInvalidate(){ciBatch=null;ciRaw="";$("ci-preview").hidden=true;$("ci-preview").replaceChildren();$("ci-save").disabled=true;ciStatus("");}
function ciClose(){if(ciBusy)return;if($("cal-import-dialog").open)$("cal-import-dialog").close();}
function ciOpen(){if(!roleStaff()||calBusy||ciBusy||ospite()||senzaIdentita())return;if(!$("cal-import-dialog").open)$("cal-import-dialog").showModal();$("ci-close").focus({preventScroll:true});}
function ciCheck(){
 if(ciBusy)return;ciInvalidate();
 let raw=$("ci-input").value.trim();
 try{
  // Accept JSON pasted from an AI code block, but no arbitrary prose.
  const fenced=raw.match(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i);if(fenced)raw=fenced[1].trim();
  ciBatch=calendarImportNormalize(JSON.parse(raw));ciRaw=$("ci-input").value;
  const preview=$("ci-preview"),frag=document.createDocumentFragment();
  for(const e of [...ciBatch.eventi].sort((a,b)=>(a.data+a.ora).localeCompare(b.data+b.ora))){
   const row=document.createElement("article");row.className="ci-row";
   const meta=document.createElement("small");meta.textContent=calFmt(e.data,{day:"numeric",month:"long",year:"numeric"})+" · "+(e.modalita==="time"?e.ora:e.modalita==="all"?"Tutto il giorno":"Orario da definire")+" · "+CAL_CATS[e.categoria][0];
   const title=document.createElement("strong");title.textContent=e.titolo;row.append(meta,title);
   if(e.descrizione){const d=document.createElement("p");d.textContent=e.descrizione;row.append(d);}frag.append(row);
  }
  preview.replaceChildren(frag);preview.hidden=false;
  ciStatus(ciBatch.eventi.length+" eventi validi"+(ciBatch.duplicati?" · "+ciBatch.duplicati+" duplicati nel JSON":"")+" · Controlla l'anteprima prima di importare.","ok");
  $("ci-save").disabled=false;$("ci-save").textContent="Importa "+ciBatch.eventi.length;
 }catch(e){ciStatus(e instanceof SyntaxError?"JSON non valido: "+e.message:e.message,"err");}
}
async function ciCopy(){
 try{await navigator.clipboard.writeText(CI_PROMPT);ciStatus("Prompt copiato. Incollalo nella chat insieme al manifesto o PDF.","ok");}
 catch(e){const input=document.createElement("textarea");input.value=CI_PROMPT;input.readOnly=true;input.style.cssText="position:fixed;left:0;top:0;opacity:0";$("cal-import-dialog").append(input);input.select();let ok=false;try{ok=document.execCommand("copy");}catch(err){}input.remove();ciStatus(ok?"Prompt copiato.":"Copia non disponibile sul dispositivo.",ok?"ok":"err");}
}
async function ciSave(){
 if(ciBusy||calBusy||!roleStaff()||!ciBatch||ciRaw!==$("ci-input").value)return;
 ciBusy=true;calBusy=true;S.salvando=true;
 for(const id of ["ci-close","ci-cancel","ci-check","ci-save","ci-prompt","ci-example","ci-input"])$(id).disabled=true;
 $("ci-save").textContent="Importazione…";ciStatus("Salvataggio nel calendario…");
 try{
  const payload={azione:"calendario_importa",eventi:ciBatch.eventi};
  let j;
  if(DEMO){
   const rows=[...calCache.values()].flat(),seen=new Set(rows.map(calendarImportKey)),date=[];let skipped=0;
   for(const e of payload.eventi){const k=calendarImportKey(e);if(seen.has(k)){skipped++;continue;}seen.add(k);date.push(e.data);rows.push({...e,id:"import-"+Date.now()+"-"+date.length,autore:localIdentity});}
   for(const m of new Set(rows.map(e=>e.data.slice(0,7))))calCache.set(m,rows.filter(e=>e.data.startsWith(m)));
   j={importati:date.length,duplicati:skipped,date:date.sort()};
  }else{
   j=await calWrite(payload);
   if(!Number.isInteger(j.importati)||!Number.isInteger(j.duplicati)||!Array.isArray(j.date))throw Error("Risposta di importazione non valida.");
  }
  const first=j.date[0];
  $("ci-input").value="";ciInvalidate();ciStatus(j.importati+" importati · "+j.duplicati+" già presenti, ignorati.","ok");await calApplyWriteMonth(j,first);
 }catch(e){ciStatus(e.message+(e.netKind?" · Puoi riprovare lo stesso JSON: gli eventi già salvati verranno ignorati.":""),"err");}
 finally{ciBusy=false;calBusy=false;S.salvando=false;for(const id of ["ci-close","ci-cancel","ci-check","ci-prompt","ci-example","ci-input"])$(id).disabled=false;$("ci-save").disabled=!ciBatch;$("ci-save").textContent=ciBatch?"Importa "+ciBatch.eventi.length:"Importa";}
}
$("cal-import-open").onclick=ciOpen;$("ci-close").onclick=$("ci-cancel").onclick=ciClose;$("ci-check").onclick=ciCheck;$("ci-save").onclick=ciSave;$("ci-prompt").onclick=ciCopy;$("ci-example").onclick=()=>{if(!$("ci-input").value.trim()){$("ci-input").value=CI_EXAMPLE;ciCheck();}else ciStatus("Svuota il campo prima di inserire l'esempio.");};$("ci-input").addEventListener("input",ciInvalidate);
$("cal-import-dialog").addEventListener("cancel",e=>{e.preventDefault();ciClose();});

$("cal-prev").onclick=()=>calMove(-1);$("cal-next").onclick=()=>calMove(1);$("cal-today").onclick=()=>calNavigate(giornoRoma());$("cal-retry").onclick=calLoad;
$("cal-form").addEventListener("submit",calSave);$("cal-cancel").onclick=calClose;$("cal-modal").onclick=e=>{if(e.target===$("cal-modal"))calClose();};abilitaTrascina($("cal-handle"),$("cal-sheet"),$("cal-modal"),calClose);

if (TAB_ATTIVE.includes(location.hash.slice(1))) vaiTab(location.hash.slice(1));
else if (location.hash === "#ore") { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* ambienti senza history */ } }
$("min-exit").addEventListener("click",()=>impostaMinimal(false));
syncIdentity();
function refreshAvatarCatalog(){
  const before=JSON.stringify(careerAvatars);
  return careerAvatarCatalog().then(()=>{
    if(before===JSON.stringify(careerAvatars))return;
    careerPaintOwnAvatar();if(S.pronto)disegnaTutto();
    if((profMemberPage==="career"&&careerTab==="appearance")||(profMemberPage==="custom"&&customTab==="images"))profMemberRender();
  });
}
careerThemeApply();careerPaintOwnAvatar();void refreshAvatarCatalog();
document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refreshAvatarCatalog();});
$("identity-continue").onclick=()=>{if(identityChoice)changeIdentity(identityChoice);};
$("identity-guest").onclick=()=>changeIdentity("guest");
$("u4-profile-settings").onclick=()=>{if(profMemberPage!=="home")return;profileAfterClose=apriImpostazioni;profMemberBack();};$("u4-profile-notices").onclick=()=>{if(profMemberPage!=="home")return;profileAfterClose=()=>apriPush();profMemberBack();};
$("header-profile").onclick=apriProfilo;$("min-profile").onclick=apriProfilo;


$("profile-change").onclick=()=>changeIdentity("");$("profile-logout").onclick=()=>changeIdentity("");
$("guest-login").onclick=()=>changeIdentity("");
// One edge overlay, observing only the visible page or active scroll surface.
function initScrollEdge(){
  const edge=document.createElement("div");edge.id="scroll-edge";edge.setAttribute("aria-hidden","true");edge.innerHTML='<i class="edge-soft"></i><i class="edge-deep"></i><i class="edge-fade"></i>';document.body.append(edge);
  const routes=[["booking-panel",null],["cc-master-dialog",null],["auth-test","auth-test"],["cal-modal","cal-sheet"],["servizio","srv-foglio"],["push-panel","push-sheet"],["scrivi","sh-foglio"],["pin","pin-foglio"],["richiesta","rq-foglio"],["sposta","sp-foglio"],["giorno-menu","giorno-menu-foglio"],["profile-panel","profile-sheet"],["guida",null],["settings-panel","settings-sheet"],["tenda","tenda-pannello"],["stampa-sede","stampa-sede"],["admin","admin"],["vista",null]];
  const root=document.scrollingElement||document.documentElement;
  let frame=0,active=null,last="",visible=false;
  const shown=el=>!!el&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=="hidden";
  function schedule(){if(!frame)frame=requestAnimationFrame(update);}
  const resize=typeof ResizeObserver==="function"?new ResizeObserver(schedule):null;
  function hide(){if(visible){edge.classList.remove("edge-visible");visible=false;}}
  function update(){
    frame=0;
    if(shown($("startup-splash"))||document.hidden||(document.documentElement.dataset.ui4==="1"&&document.documentElement.dataset.u4OverlayOpen==="1")){hide();return;}
    let scroller=root,host=null;
    for(const [id,target] of routes){
      const el=$(id);
      if(!shown(el))continue;
      host=el;
      if(!target||el.classList.contains("chiude")||el.classList.contains("profile-exit")){hide();return;}
      scroller=$(target);break;
    }
    if(!scroller||!shown(scroller)){hide();return;}
    if(active!==scroller){
      if(resize){resize.disconnect();resize.observe(scroller);if(scroller===root)resize.observe(document.body);else for(const c of scroller.children)resize.observe(c);}
      active=scroller;
    }
    const vv=window.visualViewport;
    // Keep the edge out of the way while the software keyboard is open.
    if(vv&&window.innerHeight-vv.height>100){hide();return;}
    const field=document.activeElement;
    if(field&&/^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName)&&host){hide();return;}
    if(scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop<=8){hide();return;}
    const rect=scroller===root?{left:0,right:window.innerWidth,top:0,bottom:window.innerHeight}:scroller.getBoundingClientRect();
    let bottom=Math.min(rect.bottom,window.innerHeight),left=Math.max(0,rect.left),right=Math.min(window.innerWidth,rect.right);
    // Keep existing save toolbar and FAB above the effect, not under it.
    if(!host){
      if(document.documentElement.dataset.identity==="unset"){hide();return;}
      const bar=$("barra-turni");if(shown(bar)){const b=bar.getBoundingClientRect();if(b.top<bottom&&b.bottom>0)bottom=b.top;}
    }
    const height=Math.min(60,Math.max(0,bottom-Math.max(0,rect.top)));
    if(height<24||right-left<40){hide();return;}
    const color=scroller===root?getComputedStyle(document.body).backgroundColor:getComputedStyle(scroller).backgroundColor;
    const surface=color==="rgba(0, 0, 0, 0)"||color==="transparent"?getComputedStyle(host||document.body).backgroundColor:color;
    // Root edge stays below fixed action controls; nested edges sit above their own content.
    const z=host?29:4;
    const key=[left,bottom-height,right-left,height,surface,z].join("|");
    if(key!==last){last=key;Object.assign(edge.style,{left:left+"px",top:(bottom-height)+"px",width:(right-left)+"px",height:height+"px",zIndex:String(z)});edge.style.setProperty("--edge-surface",surface==="rgba(0, 0, 0, 0)"?"var(--bg)":surface);}
    if(!visible){edge.classList.add("edge-visible");visible=true;}
  }
  window.addEventListener("scroll",schedule,{passive:true,capture:true});window.addEventListener("resize",schedule,{passive:true});
  window.visualViewport?.addEventListener("resize",schedule,{passive:true});
  document.addEventListener("focusin",schedule);document.addEventListener("focusout",schedule);
  document.addEventListener("visibilitychange",schedule);
  document.addEventListener("animationend",schedule);document.addEventListener("transitionend",schedule);
  // Only watch visibility/layout changes and content insertion; ignore the edge's own updates.
  const observer=new MutationObserver(records=>{if(records.some(r=>r.target!==edge&&!edge.contains(r.target)))schedule();});
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","class","aria-hidden","open"]});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-tema","data-minimal","data-identity","data-ui4","data-u4-overlay-open"]});
  schedule();
}
initScrollEdge();

function initPullRefresh(){
  if(!("ontouchstart" in window)&&!(navigator.maxTouchPoints>0))return;
  const el=document.createElement("div");el.id="pull-refresh";el.dataset.state="idle";el.setAttribute("role","status");el.setAttribute("aria-live","polite");el.setAttribute("aria-label","");el.innerHTML='<svg class="ptr-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.2 8.5A8 8 0 1 0 20 13"/><path d="M19.2 3.5v5h-5"/></svg><svg class="ptr-result" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path/></svg>';document.body.append(el);
  const threshold=56;let gesture=null,busy=false,timer=0;
  function blocked(){
    if(document.documentElement.dataset.ui4==="1"&&document.documentElement.dataset.u4OverlayOpen==="1")return true;
    if($("cal-import-dialog").open)return true;
    if(!S.pronto||senzaIdentita()||document.hidden||updateReloading||S.invio||S.salvando||S.caricando||$("net-recovery").open)return true;
    if(["startup-splash","booking-panel","cc-master-dialog","native-sheet","auth-test"].some(id=>!$(id).hidden&&getComputedStyle($(id)).display!=="none"))return true;
    return ["cal-modal","servizio","push-panel","scrivi","pin","richiesta","sposta","giorno-menu","profile-panel","guida","settings-panel","tenda","stampa-sede","admin","vista"].some(id=>$(id).classList.contains("aperta")||$(id).classList.contains("chiude"));
  }
  function atTop(){return Math.max(0,window.scrollY,(document.scrollingElement||document.documentElement).scrollTop)<=4;}
  function reset(){clearTimeout(timer);gesture=null;el.dataset.state="idle";el.setAttribute("aria-label","");}
  function paint(raw){
    const distance=104*(1-Math.exp(-Math.max(0,raw)/75)),p=Math.min(1,distance/threshold);
    el.style.setProperty("--ptr-y",(distance-48)+"px");el.style.setProperty("--ptr-angle",(p*360)+"deg");el.style.setProperty("--ptr-opacity",String(Math.min(1,distance/26)));el.style.setProperty("--ptr-scale",String(.8+.2*p));el.dataset.state=distance>=threshold?"armed":"pull";
    return distance>=threshold;
  }
  async function refresh(){
    if(busy||blocked()){reset();return;}
    if(sporco()){reset();toast("Salva prima le modifiche ai turni.","err");return;}
    busy=true;el.dataset.state="loading";el.setAttribute("aria-label","Aggiornamento dati in corso");
    const start=performance.now(),tab=S.tab;let ok=false;
    // Give the spinner a rendered frame before applying potentially expensive state updates.
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    try{
      if(!navigator.onLine)throw Error("Nessuna connessione");
      // Join polling already in progress. Never start overlapping state requests.
      ok=await aggiorna(false)===true;
      if(ok&&tab==="calendario"&&S.tab===tab&&!ospite()){await calLoad();ok=calReady&&!calLoading&&$("cal-retry").hidden;}
    }catch(e){ok=false;}
    finally{
      const remain=Math.max(0,800-(performance.now()-start));if(remain)await new Promise(r=>setTimeout(r,remain));
      busy=false;if(blocked()){reset();return;}
      if(ok){reset();return;}
      el.querySelector(".ptr-result path").setAttribute("d","M12 7v6m0 4h.01");
      el.dataset.state="error";el.setAttribute("aria-label","Aggiornamento non riuscito");
      timer=setTimeout(reset,1100);
    }
  }
  function start(e){
    if(busy||blocked()||e.touches.length!==1)return;
    const target=e.target instanceof Element?e.target:null;
    if(!target||!target.closest("#app,#minimal-view")||target.closest("input,textarea,select,[contenteditable=true],.sh-maniglia,.tenda-maniglia,[role=slider]"))return;
    for(let n=target;n&&n!==document.body;n=n.parentElement){const cs=getComputedStyle(n);if(/auto|scroll/.test(cs.overflowY)&&n.scrollHeight>n.clientHeight+2&&n.scrollTop>4)return;}
    clearTimeout(timer);const t=e.touches[0];gesture={x:t.clientX,y:t.clientY,id:t.identifier,locked:false,armed:false,tab:S.tab,top:atTop()};
  }
  function move(e){
    if(!gesture)return;
    if(e.touches.length!==1||blocked()||S.tab!==gesture.tab){reset();return;}
    const t=e.touches[0];if(t.identifier!==gesture.id){reset();return;}
    const dx=t.clientX-gesture.x,dy=t.clientY-gesture.y;
    if(!gesture.locked){if(!atTop()){gesture.x=t.clientX;gesture.y=t.clientY;gesture.top=false;return;}if(!gesture.top){gesture.x=t.clientX;gesture.y=t.clientY;gesture.top=true;return;}if(Math.abs(dx)>10&&Math.abs(dx)>=Math.abs(dy)||dy< -8){reset();return;}if(dy<=2||dy<Math.abs(dx))return;if(e.cancelable)e.preventDefault();if(dy<5)return;gesture.locked=true;mostraTestata();}
    if(e.cancelable)e.preventDefault();
    gesture.armed=paint(dy);
  }
  function end(e){
    if(!gesture)return;
    const armed=gesture.locked&&gesture.armed&&e.touches.length===0;gesture=null;
    if(armed)void refresh();else reset();
  }
  window.addEventListener("touchstart",start,{passive:true,capture:true});
  window.addEventListener("touchmove",move,{passive:false,capture:true});
  window.addEventListener("touchend",end,{passive:true,capture:true});
  document.addEventListener("touchcancel",()=>{if(gesture)reset();},{passive:true});
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&!busy)reset();});
}
initPullRefresh();

// Keep the compact booking action attached to the existing collapsing header.
function initBookingSticky(){
  const sticky=$("booking-sticky"),source=$("booking-home-cta"),label=$("booking-sticky-label"),button=$("booking-sticky-cta"),variation=$("variation-sticky-cta"),variationSource=$("stato-rich");
  const root=document.documentElement,reduce=matchMedia("(prefers-reduced-motion: reduce)");
  let frame=0,exitTimer=0,wasBeta=false;
  function resetExit(){clearTimeout(exitTimer);exitTimer=0;sticky.classList.remove("beta-fab-exit");sticky.inert=false;}
  function setChildren(show,showVariation){
    if(button.hidden===show)button.hidden=!show;
    if(variation.hidden===showVariation)variation.hidden=!showVariation;
    const both=show&&showVariation?"1":"0";if(sticky.dataset.both!==both)sticky.dataset.both=both;
  }
  function paint(){
    frame=0;
    const beta=root.dataset.ui==="beta",saveBar=beta&&!$("barra-turni").hidden;
    const base=S.tab==="turni"&&!minimalAttiva()&&!ospite()&&!senzaIdentita();
    const live=base&&!$("booking-home").hidden&&!!S.prenotazioni?.aperte;
    const variationLive=base&&S.pronto&&!variationSource.hidden&&!$("stato-blocco").hidden&&variationSource.getClientRects().length>0;
    const edge=(beta?$("testata"):$("tabs")).getBoundingClientRect().bottom+3;
    let show=live&&!saveBar&&source.getBoundingClientRect().bottom<=edge;
    let showVariation=variationLive&&!saveBar&&variationSource.getBoundingClientRect().bottom<=edge;
    if(beta&&live&&variationLive){const together=show&&showVariation;show=together;showVariation=together;}
    const any=show||showVariation;
    const saved=source.dataset.saved==="1",copy=(saved?"Modifica":"Prenota")+" prossima settimana";
    if(label.textContent!==copy)label.textContent=copy;
    if(button.dataset.saved!==(saved?"1":"0"))button.dataset.saved=saved?"1":"0";
    if(button.getAttribute("aria-label")!==copy){button.setAttribute("aria-label",copy);button.title=copy;}
    variation.setAttribute("aria-label","Richiedi variazione");variation.title="Richiedi variazione";
    if(beta!==wasBeta){resetExit();sticky.classList.remove("beta-fab-enter");wasBeta=beta;}
    if(!beta){resetExit();setChildren(show,showVariation);sticky.hidden=!any;return;}
    if(!base||saveBar){resetExit();sticky.classList.remove("beta-fab-enter");sticky.hidden=true;setChildren(false,false);return;}
    if(any){
      const entering=sticky.hidden||sticky.classList.contains("beta-fab-exit");
      resetExit();setChildren(show,showVariation);sticky.hidden=false;
      if(entering){sticky.classList.remove("beta-fab-enter");void sticky.offsetWidth;sticky.classList.add("beta-fab-enter");}
    }else if(!sticky.hidden&&!exitTimer){
      sticky.classList.remove("beta-fab-enter");
      sticky.inert=true;
      if(reduce.matches){sticky.hidden=true;setChildren(false,false);resetExit();return;}
      sticky.classList.add("beta-fab-exit");
      exitTimer=setTimeout(()=>{sticky.hidden=true;setChildren(false,false);resetExit();},180);
    }
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(paint);}
  button.addEventListener("click",bookingOpen);
  variation.addEventListener("click",()=>apriRichiesta());
  window.addEventListener("scroll",schedule,{passive:true});window.addEventListener("resize",schedule,{passive:true});
  const mo=new MutationObserver(schedule);
  for(const el of [$("booking-home"),source,variationSource,$("stato-blocco"),$("barra-turni"),$("tabs"),$("testata"),root])mo.observe(el,{attributes:true,attributeFilter:["hidden","data-saved","data-attiva","data-minimal","data-identity","data-ui","style","class"]});
  schedule();
}
// Track in-app views as real same-document browser history entries.

const nativeIcon=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
let nativePending=null,nativeGeneration=0;
function nativeFinish(value=null){
  const n=nativePending;if(!n)return;nativePending=null;const generation=++nativeGeneration,root=$("native-sheet");root.classList.remove("native-open");root.classList.add("native-closing");root.inert=true;
  const finish=()=>{if(generation!==nativeGeneration)return;root.hidden=true;root.inert=false;root.classList.remove("native-closing");n.inert.forEach(([el,prev])=>{el.inert=prev;});if(n.focus?.isConnected&&!n.focus.closest("[hidden]"))n.focus.focus({preventScroll:true});n.resolve(value);};
  return new Promise(resolve=>motionAfter("exit",()=>{finish();resolve();}));
}
function nativeOpen({title="Conferma",message="",danger=false,word="",options=null,selected="",ok="Conferma"}={}){
  if(nativePending||$("native-sheet").classList.contains("native-closing"))return Promise.resolve(null);
  const root=$("native-sheet"),input=$("native-input"),list=$("native-options"),focus=document.activeElement,inert=[];
  for(const el of document.body.children){if(el===root||el.tagName==="SCRIPT"||el.tagName==="STYLE"||el.id==="toast")continue;inert.push([el,el.inert]);el.inert=true;}
  root.dataset.danger=String(danger);$("native-title").textContent=title;$("native-message").textContent=message;$("native-message").hidden=!message;
  $("native-icon").innerHTML=nativeIcon(options?"M4 6h16M4 12h16M4 18h16":danger?"M12 3 2 21h20L12 3zM12 9v5m0 3v.1":"M12 8v4m0 4v.1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0");
  input.hidden=!word;input.value="";input.placeholder=word;input.setAttribute("aria-label",word?"Digita "+word:"Conferma");
  list.hidden=!options;list.replaceChildren();$("native-ok").hidden=!!options;$("native-ok").textContent=ok;$("native-ok").disabled=!!word;
  $("native-cancel").textContent=options?"Chiudi":"Annulla";
  if(options)for(const o of options){const b=document.createElement("button"),label=document.createElement("span");b.type="button";b.setAttribute("role","option");b.setAttribute("aria-selected",String(o.key===selected));b.disabled=o.disabled;label.textContent=o.label;b.append(label);if(o.key===selected)b.insertAdjacentHTML("beforeend",nativeIcon("m5 12 4 4L19 6"));b.onclick=()=>nativeFinish(o.key);list.append(b);}
  const promise=new Promise(resolve=>{nativePending={resolve,inert,focus,word};});root.hidden=false;void root.offsetWidth;const generation=++nativeGeneration;requestAnimationFrame(()=>{if(generation===nativeGeneration&&nativePending){root.classList.add("native-open");(word?input:options?list.querySelector('[aria-selected=true]:not(:disabled)')||list.querySelector("button:not(:disabled)")||$("native-cancel"):$("native-cancel")).focus({preventScroll:true});}});return promise;
}
async function nativeConfirm(message,{title="Conferma operazione",danger=false,ok="Conferma"}={}){return (await nativeOpen({title,message,danger,ok}))===true;}
function nativeWord(word){return nativeOpen({title:"Conferma richiesta",message:"Digita "+word+" per autorizzare questa operazione.",danger:true,word,ok:"Conferma"});}
$("native-cancel").onclick=()=>nativeFinish(null);$("native-ok").onclick=()=>{if(nativePending&&!$("native-ok").disabled)nativeFinish(nativePending.word?$("native-input").value.trim():true);};
$("native-input").addEventListener("input",()=>{$("native-ok").disabled=$("native-input").value.trim()!==nativePending?.word;});
$("native-input").addEventListener("keydown",e=>{if(e.key==="Enter"&&!$("native-ok").disabled){e.preventDefault();$("native-ok").click();}});
$("native-sheet").addEventListener("click",e=>{if(e.target===$("native-sheet"))nativeFinish(null);});
$("native-sheet").addEventListener("keydown",e=>{if(e.key!=="Tab")return;const nodes=[...$("native-sheet").querySelectorAll("button:not(:disabled),input:not(:disabled)")].filter(el=>!el.closest("[hidden]"));if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}});
const pickerMap=new WeakMap();
function pickerSync(select){
  // Un picker custom nel document resta sotto il top layer dei dialog nativi.
  if(!select.isConnected||select.multiple||select.size>1||select.closest("dialog")||select.hasAttribute("data-system-select"))return;
  let b=pickerMap.get(select);
  if(!b){b=document.createElement("button");b.type="button";b.className="native-picker-trigger";b.setAttribute("aria-haspopup","listbox");b.innerHTML='<span></span>'+nativeIcon("m6 9 6 6 6-6");select.classList.add("native-select");select.tabIndex=-1;select.setAttribute("aria-hidden","true");select.insertAdjacentElement("afterend",b);pickerMap.set(select,b);
    b.onclick=async()=>{if(select.disabled||!select.isConnected)return;const opts=[...select.options].map((o,i)=>({key:String(i),label:o.textContent,disabled:o.disabled||!!o.closest("optgroup")?.disabled}));const title=select.getAttribute("aria-label")||select.labels?.[0]?.textContent?.split("\n")[0]?.trim()||"Seleziona un’opzione";const value=await nativeOpen({title:title.length>60?"Seleziona un’opzione":title,options:opts,selected:String(select.selectedIndex)});if(value===null||!select.isConnected||select.disabled)return;const index=Number(value);if(!select.options[index]||select.options[index].disabled||select.options[index].textContent!==opts[index]?.label)return;if(select.selectedIndex!==index){select.selectedIndex=index;select.dispatchEvent(new Event("input",{bubbles:true}));select.dispatchEvent(new Event("change",{bubbles:true}));}pickerSync(select);};
    select.addEventListener("change",()=>pickerSync(select));
  }
  const label=select.options[select.selectedIndex]?.textContent||"Seleziona";if(b.firstElementChild.textContent!==label)b.firstElementChild.textContent=label;b.disabled=select.disabled||!select.options.length;b.hidden=select.hidden;
  b.setAttribute("aria-label",(select.getAttribute("aria-label")||"Seleziona")+": "+label);
}
let pickerFrame=0;
function syncPickers(){pickerFrame=0;document.querySelectorAll("select").forEach(pickerSync);}
function queuePickers(){if(!pickerFrame)pickerFrame=requestAnimationFrame(syncPickers);}
function initNativeControls(){document.addEventListener("click",e=>{const b=e.target.closest(".slot,.booking-slot,.opz");if(!b||b.disabled||matchMedia("(prefers-reduced-motion: reduce)").matches)return;const before=b.getAttribute("aria-pressed");queueMicrotask(()=>{if(!b.isConnected||b.getAttribute("aria-pressed")===before)return;b.classList.remove("motion-selected");void b.offsetWidth;b.classList.add("motion-selected");motionAfter("select",()=>b.classList.remove("motion-selected"));});},true);syncPickers();new MutationObserver(queuePickers).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["disabled","hidden","selected"]});}
function setHTMLChanged(el,html){if(nativeHTMLCache.get(el)===html)return;el.innerHTML=html;nativeHTMLCache.set(el,html);}


