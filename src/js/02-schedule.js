// ---------- stato ----------
function info(k) {
  const nomi = S.slot[k] || [];
  const altri = nomi.filter((n) => n !== S.volontario);
  const mio = S.sel.has(k);
  const tot = altri.length + (mio ? 1 : 0);
  return { altri, mio, tot, straord: tot > S.cap, piena: altri.length >= S.cap, nd: S.nonDisp.includes(k) };
}

function disegnaAnnuncio(st) {
  const banner=$("cc-banner"), messaggio=typeof st.annuncio==="string"?st.annuncio:"";
  const priorita=ccPrioritaValida(st.annuncioPriorita);
  banner.replaceChildren();banner.dataset.priority=st.manutenzione?"importante":priorita;
  if(st.manutenzione||messaggio){
    const head=document.createElement("div"),title=document.createElement("strong"),body=document.createElement("p");
    head.className="cc-banner-head";
    title.textContent=st.manutenzione?"Manutenzione":CC_PRIORITA[priorita];
    head.append(title);
    if(messaggio&&(!rolesReady||roleAdmin())){
      const remove=document.createElement("button");
      remove.type="button";remove.id="cc-banner-remove";remove.setAttribute("aria-label","Rimuovi annuncio");remove.title="Rimuovi annuncio";
      remove.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
      remove.addEventListener("click",()=>apriPin("cc_annuncio"));
      head.append(remove);
    }
    body.textContent=[st.manutenzione?"Sistema in manutenzione: modifiche sospese.":"",messaggio].filter(Boolean).join("\n");
    banner.append(head,body);
  }
  banner.hidden=!st.manutenzione&&!messaggio;
}


let bookingDraft=null,bookingBusy=false,bookingClosing=false,bookingRange=null,bookingPreviousOverflow="",bookingPreviousFocus=null;
const bookingV2=()=>S.versione==="settimane-2";
const MALE_VOLUNTEERS=new Set(["PARISI","CUTTITTA","VITRANO"]);
const volunteerSex=name=>MALE_VOLUNTEERS.has(String(name).trim().toUpperCase())?"M":"F";
const bookingHasMale=(others,mine,identity)=>others.some(n=>volunteerSex(n)==="M")||(mine&&volunteerSex(identity)==="M");
const bookingKeys=()=>GIORNI.flatMap((_,d)=>["M","P"].map(t=>d+"-"+t));
const bookingClockSvg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
function bookingTimeLabel(k,n,orari=S.orari){return orari?.[k]?.[n]||"";}
function bookingTimeHTML(k,n,orari=S.orari){const v=bookingTimeLabel(k,n,orari);return v?'<small class="shift-custom-time">'+esc(v)+'</small>':"";}
function bookingSnapshot(p){const keys=(p?.miei||[]).slice().sort(),orari={};keys.forEach(k=>{const v=bookingTimeLabel(k,localIdentity,p?.orari);if(v)orari[k]=v;});return {keys,orari};}
function availabilityFor(week){return week===S.settimana?(S.disponibilita||{}):(S.prenotazioni?.settimana===week?S.prenotazioni.disponibilita||{}:S.sundayGuestPreview?.settimana===week?S.sundayGuestPreview.disponibilita||{}:{});}
function availabilityHoliday(week,d){return (availabilityFor(week).festivi||[]).includes(Number(d));}
function availabilityAbsences(week,d){return availabilityFor(week).assenze?.[d]||{};}
function availabilityBlocked(week,n,k){return availabilityHoliday(week,k[0])||!!availabilityAbsences(week,k[0])[n];}
const AVAIL_ICONS={"holiday":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"3\"/><path d=\"M7 3v4m10-4v4M3 10h18m-12 5h6\"/></svg>","permit":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"3\"/><path d=\"M7 3v4m10-4v4M3 10h18m-12 5h6\"/></svg>","sick":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M20.8 8.6c0 4.7-8.8 10.4-8.8 10.4S3.2 13.3 3.2 8.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.8 1.9Z\"/><path d=\"M7 11h3l1-2 2 4 1-2h3\"/></svg>","move":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4\"/></svg>","swap":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 8h16l-4-4m4 12H4l4 4\"/></svg>","check":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m5 12 4 4L19 6\"/></svg>"};
function availabilityKind(t){return ({Permesso:"permit",Malattia:"sick",Spostamento:"move",Scambio:"swap"})[t]||"neutral";}
function availabilityIcon(kind){return '<span class="avail-icon">'+(AVAIL_ICONS[kind]||AVAIL_ICONS.permit)+'</span>';}
function availabilityHolidayHTML(booking=false){return '<div class="avail-holiday-content avail-holiday">'+availabilityIcon("holiday")+'<div class="avail-copy"><strong>Giornata festiva</strong><small>'+(booking?"Prenotazioni non disponibili":"Nessun turno previsto")+'</small></div><span class="avail-state">Chiuso</span></div>';}
function availabilityHTML(week,d,booking=false,omitSelf=false){const entries=Object.entries(availabilityAbsences(week,d)).filter(([n])=>!omitSelf||n!==localIdentity);if(!entries.length)return "";return '<div class="avail-list"><span class="avail-list-title">Assenze</span>'+entries.map(([n,t])=>{const kind=availabilityKind(t),own=n===localIdentity;return '<div class="avail-row avail-'+kind+'">'+availabilityIcon(kind)+'<div class="avail-copy"><strong>'+esc(titolo(n))+(own&&booking?' · Tu':'')+'</strong><small>'+esc(t)+'</small></div>'+(own&&booking?'<span class="avail-state">Non prenotabile</span>':'')+'</div>';}).join("")+'</div>';}
function weekSlots(week){return week===S.settimana?S.slot:(S.prenotazioni?.settimana===week?S.prenotazioni.slot||{}:{});}
function weekMine(week,n){const slots=weekSlots(week);return Object.keys(slots).filter(k=>slots[k].includes(n));}
function bookingAvailable(k,p){return !availabilityBlocked(p.settimana,localIdentity,k)&&!S.nonDisp.includes(k)&&(p.slot?.[k]||[]).filter(n=>n!==localIdentity).length<S.cap;}
function bookingSuggested(p){
  const keys=bookingKeys().filter(k=>S.slot[k]?.includes(localIdentity)&&bookingAvailable(k,p));
  // Copy the weekly pattern only; exceptional hours are specific to their original dates.
  return {keys,orari:{}};
}
// Config-disabled slots are read-only, including assignments made by an administrator.
function bookingLockedSync(d,p=d.remote){
 const saved=bookingSnapshot(p);
 for(const k of S.nonDisp){
   d.autoKeys.delete(k);
   if(saved.keys.includes(k)){d.absent.delete(Number(k[0]));d.keys.add(k);if(saved.orari[k])d.orari[k]=saved.orari[k];else delete d.orari[k];}
   else{d.keys.delete(k);delete d.orari[k];}
   if(bookingRange?.key===k)bookingRange=null;
 }
}
function bookingFingerprint(keys,orari){return JSON.stringify([...keys].sort().map(k=>[k,orari[k]||""]));}
function bookingAbsences(p){
  return new Set(GIORNI.map((_,i)=>i).filter(i=>p?.assenzeProtocol===1&&p.disponibilita?.assenze?.[i]?.[localIdentity]==="Assenza"));
}
function bookingAbsenceKey(days){return JSON.stringify([...days].sort());}
function bookingDirty(){
  const d=bookingDraft;
  return !!d&&(bookingFingerprint(d.keys,d.orari)!==d.baseline||bookingAbsenceKey(d.absent)!==d.absenceBase);
}
function bookingAbsenceButton(d,i){
  if(d.remote.assenzeProtocol!==1||d.keys.has(i+"-M")||d.keys.has(i+"-P"))return "";
  const on=d.absent.has(i);
  return '<button type="button" class="booking-absence" data-book-absence="'+i+'" aria-pressed="'+on+'" aria-label="'+(on?'Assenza · Annulla':'Segna assenza')+' · '+esc(GIORNI[i])+'" '+(bookingBusy?'disabled':'')+'><span aria-hidden="true">'+(on?'✓':'−')+'</span>'+(on?'Assenza <small>Annulla</small>':'Segna assenza')+'</button>';
}
function bookingFmt(n){return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
function bookingParse(s){return Number(s.slice(0,2))*60+Number(s.slice(3,5));}
function bookingOpen(){
  if(bookingClosing||!$("booking-panel").hidden||!bookingV2()||ospite()||senzaIdentita()||!S.prenotazioni?.aperte)return;
  const p=S.prenotazioni,saved=bookingSnapshot(p),absent=bookingAbsences(p),x=saved.keys.length||absent.size?saved:bookingSuggested(p);
  bookingDraft={week:p.settimana,absent,absenceBase:bookingAbsenceKey(absent),keys:new Set(x.keys),orari:x.orari,baseline:bookingFingerprint(saved.keys,saved.orari),suggested:!saved.keys.length&&x.keys.length>0,autoKeys:new Set(saved.keys.length?[]:x.keys),remote:p,signature:JSON.stringify([p,S.cap,S.nonDisp])};
  bookingRange=null;bookingLockedSync(bookingDraft);bookingPreviousFocus=document.activeElement;bookingPreviousOverflow=document.body.style.overflow;
  $("booking-panel").hidden=false;$("booking-scroll").scrollTop=0;document.body.style.overflow="hidden";$("app").inert=true;$("fab").inert=true;
  $("booking-feedback").textContent="";bookingRender();void loadFutureWeekEvents(bookingDraft.week);const panel=$("booking-panel");panel.classList.remove("booking-entering");void panel.offsetWidth;panel.classList.add("booking-entering");$("booking-back").focus({preventScroll:true});
}
async function bookingClose(force=false){
  if($("booking-panel").hidden||bookingBusy||bookingClosing)return;
  if(!force&&(bookingDirty()||bookingRange)&&!await nativeConfirm("Le modifiche non salvate andranno perse.",{title:"Uscire dalle prenotazioni?",danger:true,ok:"Scarta"}))return;
  if($("booking-panel").hidden||bookingBusy||bookingClosing)return;
  bookingClosing=true;const panel=$("booking-panel");panel.classList.remove("booking-entering");panel.classList.add("booking-exit");panel.inert=true;
  bookingDraft=null;bookingRange=null;
  const finish=()=>{panel.hidden=true;panel.classList.remove("booking-exit");panel.inert=false;document.body.style.overflow=bookingPreviousOverflow;$("app").inert=false;$("fab").inert=false;bookingPreviousFocus?.focus({preventScroll:true});bookingClosing=false;};
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)finish();else motionAfter("exit",finish);
}
function bookingFooter(){
  if(!bookingDraft)return;
  const d=bookingDraft,p=S.prenotazioni,valid=p?.aperte&&p.settimana===d.week;
  $("booking-count").textContent=d.keys.size+(d.keys.size===1?" turno scelto":" turni scelti");
  $("booking-summary").textContent=[...d.keys].filter(k=>k.endsWith("M")).length+" mattine · "+[...d.keys].filter(k=>k.endsWith("P")).length+" pomeriggi";
  if(d.absent.size)$("booking-summary").textContent=d.absent.size+(d.absent.size===1?" assenza":" assenze");
  $("booking-window-label").textContent=valid?"Aperte":"Chiuse";$("booking-window").dataset.closed=valid?"0":"1";
  $("booking-save").disabled=bookingBusy||!valid||!bookingDirty()||!!bookingRange;
  $("booking-clear").disabled=bookingBusy||!valid||![...d.keys].some(k=>!S.nonDisp.includes(k));
  $("booking-save").textContent=bookingBusy?"Salvataggio…":d.absent.size||d.absenceBase!=="[]"?"Salva":d.suggested?"Conferma turni":"Salva turni";
  $("booking-suggestion").hidden=!d.suggested;
  betaBookingSummary();
  if(document.documentElement.dataset.ui4==="1"){
    const values=[d.keys.size,[...d.keys].filter(k=>k.endsWith("-M")).length,[...d.keys].filter(k=>k.endsWith("-P")).length];
    ["u4-book-total","u4-book-morning","u4-book-afternoon"].forEach((id,i)=>{const el=$(id);if(el)el.textContent=String(values[i]);});
  }
  if(!valid){$("booking-feedback").textContent="Le prenotazioni di questa settimana sono terminate.";document.querySelectorAll("#booking-days button,#booking-days input").forEach(el=>{el.disabled=true;});}
}
function bookingJumpPaint(d){
  const strip=$("booking-jump");
  if(strip.dataset.week!==d.week){
    strip.dataset.week=d.week;
    strip.replaceChildren(...GIORNI.map((day,i)=>{
      const button=document.createElement("button");
      button.type="button";
      const label=document.createElement("small"),number=document.createElement("strong");
      label.textContent=day.slice(0,3);
      number.textContent=String(Number(spostaData(d.week,i).slice(-2)));
      button.append(label," ",number,document.createElement("i"));
      button.addEventListener("click",()=>{
        const card=$("booking-days").children[i];
        if(!card)return;
        card.tabIndex=-1;
        card.focus({preventScroll:true});
        card.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
      });
      return button;
    }));
  }
  [...strip.children].forEach((button,i)=>{
    const count=Number(d.keys.has(i+"-M"))+Number(d.keys.has(i+"-P"));
    button.dataset.count=String(count);
    button.dataset.absent=String(d.absent.has(i));
    const date=spostaData(d.week,i);
    button.setAttribute("aria-label",GIORNI[i].slice(0,3)+" "+Number(date.slice(-2))+" · "+GIORNI[i]+" "+dataIT(date)+" · "+(d.absent.has(i)?"Assenza":count===1?"1 turno scelto":count+" turni scelti"));
  });
}
function bookingRender(){
  if(!bookingDraft)return;
  const d=bookingDraft,p=d.remote;
  $("booking-period").textContent=periodoBreve(d.week);
  bookingJumpPaint(d);
  $("booking-days").innerHTML=GIORNI.map((g,i)=>{
    const label=esc(g+" "+dataIT(spostaData(d.week,i)).slice(0,5)),dayLocked=["M","P"].every(t=>S.nonDisp.includes(i+"-"+t));
    if(availabilityHoliday(d.week,i))return '<article class="booking-day avail-holiday-day"><h3>'+label+'</h3>'+availabilityHolidayHTML(true)+'<div class="booking-events"></div></article>';
    const reason=availabilityAbsences(d.week,i)[localIdentity];
    if(reason&&!(reason==="Assenza"&&p.assenzeProtocol===1))return '<article class="booking-day"><h3>'+label+'</h3>'+availabilityHTML(d.week,i,true)+'<div class="booking-events"></div></article>';
    const cards=["M","P"].map(t=>{
      const k=i+"-"+t,mine=d.keys.has(k),others=(p.slot?.[k]||[]).filter(n=>n!==localIdentity),full=others.length>=S.cap,closed=S.nonDisp.includes(k),disabled=bookingBusy||d.absent.has(i)||closed||(!mine&&full);
      const total=others.length+(mine?1:0),dots=Array.from({length:Math.max(S.cap,total)},(_,j)=>'<span class="'+(j>=S.cap?"extra":j<others.length?"altro":mine&&j===others.length?"mio":"")+'"></span>').join("");
      const label=closed?(mine?"Assegnato · bloccato":"Non disponibile"):mine?"Scelto da te":full?"Al completo":S.cap-others.length===1?"1 posto libero":(S.cap-others.length)+" posti liberi";
      const maleIndicator=!closed&&bookingHasMale(others,mine,localIdentity)?'<span class="booking-male" role="img" aria-label="Almeno un volontario uomo" title="Almeno un volontario uomo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="15" r="6"/><path d="M13.25 10.75 21 3M15 3h6v6"/></svg></span>':"";
      const names=[...others,...(mine?[localIdentity]:[])].map(n=>{const own=n===localIdentity,time=own?d.orari[k]:bookingTimeLabel(k,n,p.orari),name=esc(titolo(n));return (own?'<strong class="booking-own-name">'+name+'</strong>':name)+(time?' <span class="booking-time">'+esc(time)+'</span>':"");}).join(", ");
      return '<div class="booking-slot-wrap"><button type="button" class="slot" data-book-slot="'+k+'" data-u4-book-state="'+(closed?(mine?'assigned':'closed'):mine?'selected':full?'full':'available')+'" aria-pressed="'+mine+'" '+(disabled?"disabled":"")+'><span class="tick" aria-hidden="true">'+SVG_TICK+'</span><span class="riga1"><span class="ico">'+(t==="M"?SVG_SOLE:SVG_TRAMONTO)+'</span><span>'+(t==="M"?"Mattina":"Pomeriggio")+'</span></span><span class="booking-slot-meta"><span class="dots">'+dots+'</span>'+maleIndicator+'</span><span class="st">'+esc(label)+'</span><span class="nomi">'+names+'</span></button>'+(mine&&!closed?'<button type="button" class="booking-clock" data-book-clock="'+k+'" aria-expanded="'+(bookingRange?.key===k)+'" '+(bookingBusy?"disabled":"")+'>'+bookingClockSvg+esc(d.orari[k]||"Orario")+'</button>':"")+'</div>';
    }).join("");
    return '<article class="booking-day'+(dayLocked?' booking-day-locked':'')+'"><h3>'+label+(dayLocked?'<small class="booking-day-locked-label">Prenotazioni bloccate · assegnazioni riservate all’admin</small>':'')+'</h3><div class="booking-day-grid"'+(dayLocked?' inert':'')+'>'+cards+(bookingRange&&Number(bookingRange.key[0])===i?bookingRangeHTML():"")+'</div>'+bookingAbsenceButton(d,i)+availabilityHTML(d.week,i,true,true)+'<div class="booking-events"></div></article>';
  }).join("");
  for(const card of $("booking-days").children){
    const heading=card.querySelector("h3");
    if(heading)card.setAttribute("aria-label",heading.textContent);
  }
  bookingRangeDraw();bookingFooter();bookingEventsPaint();
}
function bookingEventsPaint(){
 if(!bookingDraft)return;const week=bookingDraft.week,state=futureEventsState(week);const status=$("booking-events-status");status.hidden=state==="ready";status.textContent=state==="loading"?"Caricamento eventi…":"Eventi non ancora disponibili.";for(const [i,host] of [...$("booking-days").querySelectorAll(".booking-events")].entries()){const markup=serviziHTML(i,"booking",week)+eventiTurniHTML(spostaData(week,i),"booking",week);if(host.dataset.markup!==markup){host.innerHTML=markup;host.dataset.markup=markup;}}
}
function bookingRangeHTML(){
  const q=bookingRange;
  const ticks=[];for(let n=q.min;n<=q.max;n+=60)ticks.push('<span><i></i>'+String(Math.floor(n/60)).padStart(2,"0")+'</span>');
  return '<div class="booking-range"><div class="booking-range-heading"><strong>Orario personalizzato</strong><small id="booking-duration"></small></div><div class="booking-range-values"><span id="booking-from-label"></span><span id="booking-to-label"></span></div><div class="booking-track"><span class="booking-track-base"></span><span class="booking-track-fill" id="booking-track-fill"></span><input id="booking-from" aria-label="Ora di entrata" type="range" min="'+q.min+'" max="'+q.max+'" step="15" value="'+q.from+'"><input id="booking-to" aria-label="Ora di uscita" type="range" min="'+q.min+'" max="'+q.max+'" step="15" value="'+q.to+'"></div><div class="booking-ticks" aria-hidden="true">'+ticks.join("")+'</div><div class="booking-range-actions"><button type="button" data-book-range="standard">Orario standard</button><button type="button" data-book-range="confirm">Conferma</button></div></div>';
}
function bookingRangeDraw(){
  if(!bookingRange||!$("booking-from"))return;
  const q=bookingRange,a=100*(q.from-q.min)/(q.max-q.min),b=100*(q.to-q.min)/(q.max-q.min),delta=q.to-q.from;
  $("booking-from").value=q.from;$("booking-to").value=q.to;
  $("booking-from").setAttribute("aria-valuetext",bookingFmt(q.from));$("booking-to").setAttribute("aria-valuetext",bookingFmt(q.to));
  $("booking-from-label").textContent=bookingFmt(q.from);$("booking-to-label").textContent=bookingFmt(q.to);
  $("booking-duration").textContent=Math.floor(delta/60)+"h"+(delta%60?" "+delta%60+"m":"");
  $("booking-track-fill").style.left=a+"%";$("booking-track-fill").style.right=(100-b)+"%";
}
function bookingRangeOpen(k){
  if(!bookingDraft?.keys.has(k)||S.nonDisp.includes(k))return;
  if(bookingRange?.key===k){bookingRange=null;bookingRender();return;}
  const m=k.endsWith("M"),v=bookingDraft.orari[k];let min=m?360:720,max=m?960:1440,from=m?540:900,to=m?780:1140;
  if(v){from=bookingParse(v);to=bookingParse(v.slice(6));min=Math.min(min,Math.floor(from/60)*60);max=Math.max(max,to);}
  bookingRange={key:k,min,max,from,to};bookingRender();$("booking-from")?.focus({preventScroll:true});
}
async function bookingSave(){
  if(!bookingDraft||bookingBusy||bookingRange||!bookingDirty())return;
  const d=bookingDraft;if(!S.prenotazioni?.aperte||S.prenotazioni.settimana!==d.week){bookingFooter();return;}
  bookingLockedSync(d,S.prenotazioni);if(!bookingDirty()){bookingRender();return;}
  bookingBusy=true;++S.seq;bookingRender();$("booking-feedback").textContent="";
  try{
    const r=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"prenotazioni_salva",settimana:d.week,turni:[...d.keys],orari:d.orari,baseline:d.baseline,...(d.remote.assenzeProtocol===1?{assenze:[...d.absent],assenzeBase:d.absenceBase}:{})})});
    const checkAbsences=d.remote.assenzeProtocol===1;
    if(r.prenotazioni?.settimana===d.week){S.prenotazioni=r.prenotazioni;d.remote=r.prenotazioni;}
    if(!r.ok)throw Error(r.errore||"Prenotazione non riuscita.");
    if(r.prenotazioni?.settimana!==d.week||!Array.isArray(r.prenotazioni.miei)||checkAbsences&&(r.prenotazioni.assenzeProtocol!==1||bookingAbsenceKey(bookingAbsences(r.prenotazioni))!==bookingAbsenceKey(d.absent)))
      throw Error("Salvataggio non confermato. Verifica le prenotazioni prima di riprovare.");
    const x=bookingSnapshot(r.prenotazioni);d.keys=new Set(x.keys);d.orari=x.orari;d.baseline=bookingFingerprint(x.keys,x.orari);
    bookingBusy=false;bookingClose(true);disegnaStato();toast("Prenotazioni salvate","ok");await aggiorna();
  }catch(e){$("booking-feedback").textContent=e.message;bookingRender();}
  finally{bookingBusy=false;bookingFooter();if(bookingDraft)bookingRender();}
}
function bookingRemoteUpdate(p){
  if(!bookingDraft||bookingBusy)return;
  const d=bookingDraft;
  if(!p||p.settimana!==d.week||!p.aperte){d.closed=true;d.signature=null;if(!bookingDirty()&&!bookingRange){bookingClose(true);return;}bookingFooter();return;}
  const signature=JSON.stringify([p,S.cap,S.nonDisp]);
  if(d.signature===signature)return;d.signature=signature;
  const dirty=bookingDirty()||!!bookingRange;
  if(d.closed){d.closed=false;$("booking-feedback").textContent="";}
  d.remote=p;
  for(const k of [...d.keys])if(availabilityHoliday(d.week,k[0])||availabilityAbsences(d.week,k[0])[localIdentity]&&!(p.assenzeProtocol===1&&availabilityAbsences(d.week,k[0])[localIdentity]==="Assenza")){d.keys.delete(k);d.autoKeys.delete(k);delete d.orari[k];if(bookingRange?.key===k)bookingRange=null;}
  for(const k of d.autoKeys){if(!p.miei?.includes(k)&&!bookingAvailable(k,p)){d.autoKeys.delete(k);d.keys.delete(k);delete d.orari[k];if(bookingRange?.key===k)bookingRange=null;$("booking-feedback").textContent="Un turno preselezionato non è più disponibile ed è stato rimosso.";}}
  for(const i of d.absent){
    const reason=availabilityAbsences(d.week,i)[localIdentity];
    if(availabilityHoliday(d.week,i)||reason&&reason!=="Assenza")d.absent.delete(i);
  }
  if(!dirty){d.absent=bookingAbsences(p);d.absenceBase=bookingAbsenceKey(d.absent);const x=bookingSnapshot(p);d.keys=new Set(x.keys);d.orari=x.orari;d.baseline=bookingFingerprint(x.keys,x.orari);d.suggested=false;}
  bookingLockedSync(d,p);
  const focus=document.activeElement;
  const slider=bookingRange&&["booking-from","booking-to"].includes(focus?.id)?focus.id:null;
  bookingRender();
  if(slider)$(slider)?.focus({preventScroll:true});
}
function bookingAdminRefresh(){
  const v=bookingV2(),p=S.prenotazioni;
  $("booking-admin").hidden=!v;$("booking-admin-target-label").hidden=!v;$("booking-danger-target-label").hidden=!v;
  $("cc-week-chip").textContent=v?(p?.aperte?"Aperte":"Chiuse"):(S.bloccati?"Bloccati":"Aperti");$("cc-week-chip").dataset.open=String(v?!!p?.aperte:!S.bloccati);
  if(!v)return;
  $("availability-admin").hidden=!S.disponibilitaProtocol||!roleAdmin();
  const person=$("availability-person"),old=person.value;person.replaceChildren(...S.volontari.map(v=>new Option(titolo(v.nome),v.nome)));if(old)person.value=old;
  for(const id of ["availability-date","availability-absence-date"]){const el=$(id);el.min=giornoRoma();if(!el.value)el.value=giornoRoma();}
  availabilityAdminPaint();
  $("booking-admin-state").textContent=p?.aperte?"Prenotazioni aperte · "+periodoSettimana(p.settimana):"Apertura automatica venerdì alle 00:00.";
  $("booking-admin-open").disabled=ccBusy||!p||p.aperte;
}
function bookingAdminChecks(){
  const n=$("cc-vol").value,p=bookingV2()&&$("booking-admin-target").value==="next"?S.prenotazioni:null;
  ccChecks("cc-override",p?bookingKeys().filter(k=>p.slot?.[k]?.includes(n)):turniDi(n));
  $("cc-override").dataset.week=p?.settimana||S.settimana;
}

function applica(st, reset) {
  if(supervisore()){supervisorApply(st);return;}
  anonymousNotices=authMode==="secure"&&st.anonymousNotices===1;
  rolesReady=authMode==="secure"&&st.rolesProtocol===1;authRole=rolesReady&&["admin","moderator","member","guest","supervisor"].includes(st.authRole)?st.authRole:"member";document.documentElement.dataset.role=rolesReady?authRole:"legacy";
  if(rolesReady&&!roleStaff()&&$("admin").classList.contains("aperta"))chiudiAdmin();
  if (typeof st.oreAbilitate === "boolean") {
    ORE_ABILITATE = st.oreAbilitate;
    TAB_ATTIVE = ORE_ABILITATE ? ["turni","avvisi","calendario","ore"] : ["turni","avvisi","calendario"];
    if (!ORE_ABILITATE && S.tab === "ore") vaiTab("turni");
    $("tab-ore").hidden = !ORE_ABILITATE;
    $("tabs").style.setProperty("--numero-tab",TAB_ATTIVE.length);
  }
  S.versione = st.versione || "";
  S.orari=st.orari||{};S.prenotazioni=st.prenotazioni||null;S.sundayGuestPreview=st.sundayPreview||null;
  document.documentElement.dataset.bookingV2=bookingV2()?"1":"0";
  if(!ospite()&&!senzaIdentita())disegnaAnnuncio(st);
  const eraSporco = sporco();
  const nuovaSettimana = settimanaValida(st.settimana) ? st.settimana : S.settimana;
  const cambiaSettimana = !!S.settimana && nuovaSettimana !== S.settimana;
  S.settimana = nuovaSettimana;
  if(cambiaSettimana||ospite()||senzaIdentita())S.eventiSettimana=[];
  if((!ospite()||supervisore())&&!senzaIdentita()&&Array.isArray(st.eventiSettimana))S.eventiSettimana=normalizzaEventiTurni(st.eventiSettimana);
  if(typeof st.pushAbilitate==="boolean"){const primaPush=S.pushDisponibili;S.pushDisponibili=st.pushAbilitate;if(S.pushDisponibili&&!primaPush)schedulePushPrompt();}
  if(Array.isArray(st.servizi)){S.serviziDisponibili=true;S.servizi=normalizzaServizi(st.servizi);}
  const primo = !S.pronto;
  const eraBloccato = S.bloccati;
  S.cap = st.capacita;
  S.nonDisp = st.nonDisponibili || [];S.disponibilita=st.disponibilita||{};S.disponibilitaProtocol=st.disponibilitaProtocol===1;
  S.slot = st.slot || {};
  if(st.avatarFrames&&typeof st.avatarFrames==="object"&&!Array.isArray(st.avatarFrames)){const next=Object.fromEntries(Object.entries(st.avatarFrames).map(([n,id])=>[n.trim().toUpperCase(),id]));const own=String(localIdentity||"").toUpperCase();if(sharedFrameBusy||Date.now()<sharedFrameSavedUntil){if(Object.prototype.hasOwnProperty.call(S.avatarFrames||{},own))next[own]=S.avatarFrames[own];}S.avatarFrames=next;if(!sharedFrameBusy&&Date.now()>=sharedFrameSavedUntil&&Object.prototype.hasOwnProperty.call(next,own)&&!ospite()){const p=careerPrefs();if(p.frame!==next[own])careerSave({...p,frame:next[own]});careerPaintOwnAvatar();}}
  if(st.avatars&&typeof st.avatars==="object"&&!Array.isArray(st.avatars)){const next=Object.fromEntries(Object.entries(st.avatars).map(([n,id])=>[n.trim().toUpperCase(),id]));const own=String(localIdentity||"").toUpperCase();if(sharedAvatarBusy||Date.now()<sharedAvatarSavedUntil){if(S.avatars?.[own])next[own]=S.avatars[own];}S.avatars=next;S.avatarsReady=true;syncSharedOwnAvatar();}
  S.bloccati = !!st.bloccati;
  S.bloccoQuando = st.bloccoQuando || "";
  S.volontari = st.volontari || [];
  S.saved = new Set(S.volontario ? st.miei || [] : []);
  if (reset || !eraSporco || cambiaSettimana) S.sel = new Set(S.saved);
  if (!primo && !bookingV2() && S.bloccati !== eraBloccato) {
    if (!S.bloccati) toast("I turni sono stati sbloccati", "ok");
    else if (sporco()) { S.sel = new Set(S.saved); toast("Turni bloccati. Modifiche non salvate annullate.", "err"); }
    else toast("I turni sono stati bloccati");
  }
  S.pronto = true;
  S.errore = false;
  bookingRemoteUpdate(S.prenotazioni);if($("admin").classList.contains("aperta"))bookingAdminRefresh();
  if ((!ospite()||supervisore())&&!senzaIdentita()&&Array.isArray(st.avvisi)) impostaAvvisi(st.avvisi);
  if ((!ospite()||supervisore())&&!senzaIdentita()&&Array.isArray(st.richieste)) impostaRichieste(st.richieste);
  if (!ospite()&&!senzaIdentita()&&ORE_ABILITATE && Array.isArray(st.ore)) impostaOre(st);
  const ora = new Date();
  S.aggiornato = ora;
  const agg = $("agg");
  agg.hidden = false;
  agg.textContent = "Aggiornato alle " + String(ora.getHours()).padStart(2, "0") + ":" + String(ora.getMinutes()).padStart(2, "0");
  $("agg2").hidden = false;
  const updateTime = new Intl.DateTimeFormat("it-IT",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Rome"}).format(ora);
  $("agg2-time").textContent = updateTime;
  $("agg2").setAttribute("aria-label","Ultimo aggiornamento alle "+updateTime);
}

// Toglie dalla selezione i turni nel frattempo presi da altri
function togliPersi(extra) {
  const persi = [];
  S.sel.forEach((k) => { if (!S.saved.has(k) && info(k).piena) persi.push(k); });
  (extra || []).forEach((k) => { if (S.sel.has(k) && !persi.includes(k)) persi.push(k); });
  persi.forEach((k) => S.sel.delete(k));
  if (persi.length) {
    persi.sort((a, b) => ordine(a) - ordine(b));
    toast((persi.length === 1 ? "Turno non più disponibile: " : "Turni non più disponibili: ") + persi.map(etichetta).join(", "), "err");
  }
}

// ---------- disegno ----------
const chipRefs = {};
const slotRefs = {};
let chipsCostruiti = false;

function costruisciChips() {
  const box = $("chips");
  box.innerHTML = "";
  S.volontari.forEach((v) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.innerHTML = '<span class="av"></span><span class="nm"></span><span class="fatto" hidden></span>';
    b.querySelector(".av").textContent = v.nome.charAt(0);
    b.querySelector(".nm").textContent = titolo(v.nome);
    b.addEventListener("click", () => scegli(v.nome));
    chipRefs[v.nome] = b;
    box.appendChild(b);
  });
  chipsCostruiti = true;
}

function costruisciGiorni() {
  const box = $("giorni");
  box.innerHTML = "";
  GIORNI.forEach((g, d) => {
    const sec = document.createElement("div");
    sec.className = "giorno";
    const h = document.createElement("h3");
    const menu=document.createElement("button");menu.type="button";menu.className="giorno-menu-trigger";menu.innerHTML='<span class="day-heading"></span>';menu.querySelector(".day-heading").textContent=g;menu.insertAdjacentHTML("beforeend","<svg class=\"giorno-chevron\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m9 18 6-6-6-6\"/></svg>");menu.setAttribute("aria-label","Azioni per "+g);menu.setAttribute("aria-haspopup","dialog");menu.addEventListener("click",()=>giornoPassato(d)?pastDayToggle(d):apriGiornoMenu(d));h.append(menu);
    const riga = document.createElement("div");
    riga.className = "turni";
    ["M", "P"].forEach((t) => {
      const k = d + "-" + t;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "slot";
      b.innerHTML = '<span class="tick" aria-hidden="true">' + SVG_TICK + '</span>' +
        '<span class="riga1"><span class="ico" aria-hidden="true">' + (t === "M" ? SVG_SOLE : SVG_TRAMONTO) + '</span>' +
        '<span>' + (t === "M" ? "Mattina" : "Pomeriggio") + '</span></span>' +
        '<span class="dots" aria-hidden="true"></span><span class="st"></span><span class="nomi"></span>' +
        '<span class="luc" aria-hidden="true">' + SVG_LUC_CHIUSO + '</span>';
      b.addEventListener("click", () => toggle(k));
      slotRefs[k] = { b, dots: b.querySelector(".dots"), st: b.querySelector(".st"), nomi: b.querySelector(".nomi") };
      riga.appendChild(b);
    });
    const servizi=document.createElement("div");servizi.className="srv-giorno";const body=document.createElement("div"),inner=document.createElement("div");body.className="past-day-body";body.id="past-edit-"+d;inner.className="past-day-inner";const events=document.createElement("div");events.className="cal-event-giorno";inner.append(riga,servizi,events);body.append(inner);sec.append(h,body);
    box.appendChild(sec);
  });
}

function disegnaChips() {
  if (!S.pronto) return;
  if (!chipsCostruiti) costruisciChips();
  const occupato = S.caricando || S.invio;
  S.volontari.forEach((v) => {
    const b = chipRefs[v.nome];
    if (!b) return;
    const attivo = v.nome === S.volontario;
    b.setAttribute("aria-pressed", attivo ? "true" : "false");
    b.disabled = occupato;
    b.querySelector(".fatto").hidden = !v.inviato;
    const av=b.querySelector(".av"),id=sharedAvatarFor(v.nome)?.id||"initial";av.dataset.careerFrame=sharedFrameFor(v.nome);if(av.dataset.avatar!==id){av.dataset.avatar=id;careerAvatarPaint(av,sharedAvatarFor(v.nome),v.nome[0]);}
    b.setAttribute("aria-label", titolo(v.nome) + (v.inviato ? ", ha già scelto i turni" : ""));
  });
}

function disegnaSlot(k) {
  const r = slotRefs[k];
  const { altri, mio, tot, straord, piena, nd } = info(k);
  const occupato = S.caricando || S.invio || !S.pronto;
  const tuoSalvato = S.saved.has(k); // già tuo sul foglio: resta modificabile anche se straordinario
  r.b.setAttribute("aria-pressed", mio ? "true" : "false");
  const passato=giornoPassato(Number(k.split("-")[0]));
  r.b.disabled = passato || occupato || S.bloccati || nd || (piena && !mio && !tuoSalvato);
  r.b.classList.toggle("locked", !S.volontario);

  let dots = "";
  const n = Math.max(S.cap, tot);
  for (let i = 0; i < n; i++) {
    const c = i >= S.cap ? "extra" : (i < altri.length ? "altro" : (mio && i === altri.length ? "mio" : ""));
    dots += '<span class="' + c + '"></span>';
  }
  setHTMLChanged(r.dots,dots);

  let testo;
  if (!S.pronto) testo = "…";
  else if (nd) testo = "Non disponibile";
  else if (straord) testo = "Straordinario";
  else if (mio) testo = "Scelto da te";
  else if (piena) testo = "Al completo";
  else { const l = S.cap - altri.length; testo = l + (l === 1 ? " posto libero" : " posti liberi"); }
  r.st.textContent = testo;
  const nomi = altri.map(titolo).join(", ");
  const d=Number(k.split("-")[0]);
  setHTMLChanged(r.nomi,altri.map(n=>'<span class="slot-person">'+sharedAvatarHTML(n)+esc(titolo(n))+(partecipaServizio(n,d)?srvMark:"")+'</span>').join(", "));
  r.b.setAttribute("aria-label", etichetta(k) + ": " + testo + (nomi ? ", con " + nomi : ""));
}

function disegnaGiorni() {
  $("giorni").classList.toggle("loading", S.caricando || !S.pronto);
  $("giorni").classList.toggle("bloccati", S.bloccati);
  Object.keys(slotRefs).forEach(disegnaSlot);
}

function disegnaHint() {
  const h = $("hint");
  if (S.bloccati) h.textContent = S.volontario ? "I tuoi turni sono consultabili in sola lettura." : "I turni sono in sola lettura. Seleziona il tuo profilo.";
  else if (!S.volontario) h.textContent = "Seleziona il tuo profilo per consultare le disponibilità.";
  else h.textContent = "Seleziona i turni disponibili. Capienza per turno: " + S.cap + " posti.";
}

function disegnaRiepilogo() {
  const box = $("legenda");
  if (!S.volontario) {
    box.innerHTML = "<p>Nessun turno selezionato.</p>";
    return;
  }
  const giorni = (t) => [...S.sel].filter((k) => k.endsWith("-" + t)).sort((a, b) => ordine(a) - ordine(b)).map((k) => GIORNI[+k.split("-")[0]]);
  const riga = (nome, lista) => "<p><strong>" + nome + ":</strong> " + (lista.length ? lista.join(", ") : "nessuno") + "</p>";
  box.innerHTML = riga("Mattine", giorni("M")) + riga("Pomeriggi", giorni("P"));
}

function disegnaBar() {
  disegnaRiepilogo();
  const n = S.sel.size;
  const btn = $("invia");
  if (S.bloccati) {
    $("t1").textContent = "Turni bloccati";
    $("t2").textContent = S.volontario && n ? [...S.sel].sort((a, b) => ordine(a) - ordine(b)).map(breve).join(", ") : "Modifiche non disponibili";
    btn.textContent = "Bloccati";
    btn.disabled = true;
    return;
  }
  if (!S.volontario) {
    $("t1").textContent = "Scegli il tuo nome";
    $("t2").textContent = "";
    btn.textContent = "Invia turni";
    btn.disabled = true;
    return;
  }
  $("t1").textContent = n === 0 ? "Nessun turno scelto" : n + (n === 1 ? " turno scelto" : " turni scelti");
  $("t2").textContent = [...S.sel].sort((a, b) => ordine(a) - ordine(b)).map(breve).join(", ") || (haRiga() ? "Turni già registrati" : "");
  btn.textContent = S.invio ? "Invio…" : (n === 0 && haRiga() ? "Rimuovi i miei turni" : (haRiga() ? "Aggiorna turni" : "Invia turni"));
  btn.disabled = S.invio || S.caricando || !sporco();
}

const minimalAttiva=()=>document.documentElement.dataset.minimal==="1";
function disegnaMinimal(){
  if(!minimalAttiva())return;
  const box=$("min-days"),status=$("min-status");
  if(!S.pronto){
    if(S.errore){box.setAttribute("aria-busy","false");status.textContent="Connessione non disponibile";box.innerHTML='<div class="sg min-empty">Impossibile caricare i turni. <button class="min-primary" type="button" id="min-retry">Riprova</button></div>';$("min-retry").onclick=()=>{S.errore=false;status.textContent="Caricamento programma…";box.setAttribute("aria-busy","true");$("min-retry").disabled=true;avvia();};}
    return;
  }
  box.setAttribute("aria-busy","false");
  status.classList.toggle("definitivo",S.bloccati);
  status.textContent=S.bloccati?"Programma definitivo":"Programma provvisorio · Turni modificabili";
  const oggi=giornoRoma(),domani=spostaData(oggi,1);
  const date=settimanaValida(S.settimana)?GIORNI.map((_,d)=>spostaData(S.settimana,d)):[];
  const minimalHTML=[oggi,domani].map((data,i)=>{
    const d=date.indexOf(data),label=i?"Domani":"Oggi",cls=i?"domani":"oggi";
    const dayName=new Intl.DateTimeFormat("it-IT",{weekday:"long",day:"numeric",month:"long",timeZone:"Europe/Rome"}).format(new Date(data+"T12:00:00Z"));
    const heading='<div class="sg-g">'+dayCalendarIcon(data,d)+'<strong>'+esc(dayName.charAt(0).toUpperCase()+dayName.slice(1))+'</strong><span class="'+cls+'-pill">'+label+'</span></div>';
    if(d<0){const preview=i===1?sundayMondayData(oggi):null;if(preview)return sundayMondayHTML(preview);return '<article class="sg '+cls+'">'+heading+'<div class="min-empty">Programma non disponibile per questa data.</div></article>';}
    if(availabilityHoliday(S.settimana,d))return '<article class="sg avail-holiday-day '+cls+'">'+heading+availabilityHolidayHTML()+'</article>';
    const celle=["M","P"].map(t=>{
      const k=d+"-"+t,nomi=nomiTurno(k),chiuso=S.nonDisp.includes(k)&&!nomi.length;
      const corpo=chiuso?'<span class="sg-vuoto">Nessun turno previsto</span>':nomi.length?nomi.map(n=>'<span class="sg-nome'+(partecipaServizio(n,d)?' servizio':'')+'">'+shiftPersonHTML(n,k,d)+'</span>').join(""):'<span class="sg-vuoto">Nessuno</span>';
      return '<div class="sg-c'+(!chiuso&&nomi.length>S.cap?' strao':'')+'"><div class="sg-e"><span class="sg-ico">'+(t==="M"?SVG_SOLE:SVG_TRAMONTO)+'</span>'+(t==="M"?"Mattina":"Pomeriggio")+(chiuso?"":'<i>'+nomi.length+'/'+S.cap+'</i>')+'</div><div class="sg-n">'+corpo+'</div></div>';
    }).join("");
    return '<article class="sg '+cls+'">'+heading+'<div class="sg-t">'+celle+'</div>'+availabilityHTML(S.settimana,d)+serviziHTML(d,"minimal")+eventiTurniHTML(data,"minimal")+'</article>';
  }).join("");
  const signature=JSON.stringify([S.settimana,oggi,sundayMondayData(oggi),S.slot,S.orari,S.nonDisp,S.cap,S.servizi,S.eventiSettimana,S.disponibilita,S.avatars,S.avatarFrames,careerAvatars,localIdentity?careerPrefs().avatar:"",localIdentity?careerPrefs().frame:""]);
  if(box.dataset.serviceRender!==signature||!box.querySelector(".sg-g")){box.innerHTML=minimalHTML;box.dataset.serviceRender=signature;}
  $("min-updated").textContent="Aggiornato alle "+new Intl.DateTimeFormat("it-IT",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Rome"}).format(S.aggiornato||new Date())+" · Sola lettura";
}
function impostaMinimal(attiva){
  if(attiva&&(S.invio||S.caricando||S.salvando)){toast("Attendi il completamento dell’operazione.","err");return;}
  if(attiva&&sporco()){toast("Salva prima le modifiche ai turni.","err");return;}
  try{localStorage.setItem("turni-minimal",attiva?"1":"0");}catch(e){toast("Preferenza non salvabile su questo dispositivo.","err");}
  if(attiva){
    document.documentElement.dataset.minimal="1";
    clearTimeout(pushPromptTimer);
    disegnaMinimal();
  }else{
    delete document.documentElement.dataset.minimal;
    document.documentElement.classList.add("startup-ready");
    $("startup-splash").hidden=true;
    vaiTab("turni");
    disegnaTutto();mostraTestata();misuraTestata();
    if(S.pushDisponibili)schedulePushPrompt();
  }
  $("settings-minimal").checked=minimalAttiva();
  window.scrollTo(0,0);
}
function disegnaTutto() { betaWeekSummary(); $("srv-plan-item").hidden=!(roleStaff()&&S.pronto&&S.serviziDisponibili&&!ospite());if(supervisore()){supervisorPaint();if(S.prenotazioni?.settimana)void loadFutureWeekEvents(S.prenotazioni.settimana);return;} disegnaPeriodo(); disegnaChips(); disegnaGiorni(); disegnaHint(); disegnaBar(); disegnaStato(); disegnaVistaBloccata(); disegnaVista(); disegnaMinimal(); profRenderBookings(); supervisorPaint();if(supervisore()&&S.prenotazioni?.settimana)void loadFutureWeekEvents(S.prenotazioni.settimana); }

// ---------- azioni ----------
function toggle(k) {
  if(giornoPassato(Number(k.split("-")[0])))return;
  if (S.bloccati) { toast("I turni sono bloccati", "err"); return; }
  if (!S.volontario) {
    toast("Scegli prima il tuo nome", "err");
    const c = $("chips");
    c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake");
    $("sez-chi").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const { piena, nd, mio } = info(k);
  if (nd || (piena && !mio && !S.saved.has(k))) return;
  if (S.sel.has(k)) S.sel.delete(k); else S.sel.add(k);
  disegnaSlot(k);
  disegnaBar();
}

let rivelato = false;
function rivela(mostra) {
  const sezioni = [$("sez-turni"), $("legenda")];
  sezioni.forEach((el) => el.classList.toggle("visibile", mostra));
  if (mostra && !rivelato) {
    rivelato = true;
    setTimeout(() => { if (!window.matchMedia("(min-width:768px) and (min-height:500px)").matches) $("sez-turni").scrollIntoView({ behavior: "smooth", block: "start" }); }, 250);
  }
  if (!mostra) rivelato = false;
}

async function scegli(nome) {
  if (nome === S.volontario || S.caricando || S.invio) return;
  if (sporco() && !await nativeConfirm("Cambiando volontario perderai le modifiche non inviate.",{title:"Cambiare volontario?",danger:true,ok:"Continua"})) return;
  const seq = ++S.seq;
  S.volontario = nome;
  S.sel = new Set();
  S.saved = new Set();
  S.caricando = true;
  rivela(true);
  disegnaTutto();
  try {
    // Qui si controlla la disponibilità aggiornata, nel momento in cui scegli il nome
    const st = await getStato(nome);
    if (seq !== S.seq) return;
    applica(st, true);
  } catch (e) {
    if (seq !== S.seq) return;
    S.volontario = null;
    rivela(false);
    toast(e.message, "err");
  } finally {
    if (seq === S.seq) { S.caricando = false; disegnaTutto(); }
  }
}

async function invia() {
  if (!S.volontario || S.invio || S.bloccati || !sporco()) return;
  const seq = ++S.seq;
  S.invio = true;
  disegnaTutto();
  try {
    const r = await postTurni(S.volontario, [...S.sel]);
    if (r.ok) {
      applica(r, true);
      toast(S.sel.size ? "Turni salvati" : "Turni rimossi", "ok");
    } else if (r.bloccati) {
      // Nel frattempo i turni sono stati bloccati: il server non ha salvato nulla
      applica(r, false);
      toast(r.errore || "I turni sono bloccati.", "err");
    } else if (r.slot) {
      // Conflitto: qualcuno ha preso un turno mentre scegliavi. Il server ha rifiutato tutto.
      applica(r, false);
      const c = (r.conflitti || []).slice().sort((a, b) => ordine(a) - ordine(b));
      c.forEach((k) => S.sel.delete(k));
      toast(c.length
        ? "Nulla è stato salvato: " + c.map(etichetta).join(", ") + (c.length > 1 ? " sono stati presi." : " è stato preso.") + " Scegli altro e reinvia."
        : (r.errore || "Invio non riuscito."), "err");
    } else {
      throw new Error(r.errore || "Invio non riuscito.");
    }
  } catch (e) {
    toast(e.message, "err");
  } finally {
    S.invio = false;
    disegnaTutto();
  }
}

// One completion-driven polling loop; manual refreshes are coalesced, never replay writes.
let pollTimer=null,pollFlight=null,pollQueued=false,pollFailures=0,pollLast=0,pollEpoch=0;
function pollDelay(){
  const successes=netState.samples.filter(x=>x.ok).slice(-8);
  const mean=successes.length?successes.reduce((sum,x)=>sum+x.ms,0)/successes.length:0;
  return Math.min(300000,Math.max(POLL_MS,mean*4)*Math.pow(2,Math.min(pollFailures,3)))+Math.random()*8000;
}
function pollSchedule(delay=pollDelay()){
  clearTimeout(pollTimer);pollTimer=null;
  if(document.hidden||!navigator.onLine||$("net-recovery").open)return;
  pollTimer=setTimeout(()=>{pollTimer=null;void aggiorna(true);},delay);
}
function pollBlocked(){return perfBenchBusy||S.caricando||S.invio||S.salvando||bookingBusy||netState.busy||netState.pending>0;}
function aggiorna(automatic=false){
  if(document.hidden||!navigator.onLine||$("net-recovery").open||senzaIdentita()||!S.pronto)return Promise.resolve(false);
  if(pollFlight||pollBlocked()){
    if(!automatic)pollQueued=true;
    pollSchedule(pollQueued?1500:Math.min(pollDelay(),15000));
    return pollFlight||Promise.resolve(false);
  }
  clearTimeout(pollTimer);pollTimer=null;pollQueued=false;
  const seq=S.seq,epoch=pollEpoch,started=performance.now();
  pollFlight=(async()=>{
    try{
      const st=await getStato(S.volontario,!automatic);
      if(seq!==S.seq||epoch!==pollEpoch||S.invio||S.caricando||S.salvando||bookingBusy){pollQueued=true;return false;}
      applica(st,false);togliPersi();disegnaTutto();profRefreshNext();
      pollFailures=0;pollLast=Date.now();
      if(netState.dismissed&&!netState.uncertain){netState.dismissed=false;netState.fault=null;}
      return true;
    }catch(e){pollFailures=Math.min(pollFailures+1,3);return false;}
    finally{
      pollFlight=null;
      pollSchedule(pollQueued&&!pollFailures?1500:pollDelay());
    }
  })();
  return pollFlight;
}

const splashStart=performance.now();
let splashFinishing=false,splashWaitTimers=[];
function splashPhase(phase,label){
  const el=$("startup-splash");
  if(!el||el.hidden||splashFinishing||minimalAttiva())return;
  el.dataset.phase=phase;
  $("splash-status").textContent=label;
  if(phase==="render"||phase==="done")$("splash-detail").textContent="";
}
function splashWatch(){
  const el=$("startup-splash");if(!el||el.hidden||splashFinishing||minimalAttiva())return;
  if(splashWaitTimers.length)return;
  for(const [ms,copy] of [[5500,"La sincronizzazione richiede più tempo del previsto."],[10000,"Il server o la rete potrebbero essere rallentati."]]){
    splashWaitTimers.push(setTimeout(()=>{
      if(el.hidden||splashFinishing||["render","done"].includes(el.dataset.phase))return;
      el.dataset.wait="long";$("splash-detail").textContent=copy;
    },Math.max(0,ms-(performance.now()-splashStart))));
  }
}
// Status-bar lab: no storage writes, no header geometry or scroll changes.
let iosLabTimer=0,iosLabFrame=0,iosLabOriginalTheme=null,iosLabPanelState="non eseguito";
function iosLabStatus(){
  const root=document.documentElement,h=$("testata"),meta=document.querySelector('meta[name="theme-color"]');
  const panel=$("ojapp-blur-panel");
  return ["iOS: "+IN_IOS+" · standalone: "+giaInstallata(),
    "Pannello: "+iosLabPanelState+(panel?" · presente":" · assente"),
    "Striscia: "+!!$("ios-lab-strip")+" · maschera rimossa",
    "Theme: "+meta.content+" · tinta unita: "+(root.dataset.iosLabSolid==="1"),
    "Sticky top: "+getComputedStyle(h).top+" · scrollY: "+Math.round(window.scrollY),
    "Meta: "+document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content].join("\n");
}
function iosLabPaint(){
  $("ios-lab-info").textContent=iosLabStatus();
  $("ios-lab-summary").textContent=iosLabStatus();
  const root=document.documentElement;
  for(const [name,on] of [["strip",!!$("ios-lab-strip")],["color",iosLabOriginalTheme!==null],["solid",root.dataset.iosLabSolid==="1"]]){
    $("ios-lab-dock").querySelector('[data-ios-lab="'+name+'"]').setAttribute("aria-pressed",String(on));
  }
}
function iosLabClearPanel(){
  clearTimeout(iosLabTimer);cancelAnimationFrame(iosLabFrame);
  $("ojapp-blur-cover")?.remove();$("ojapp-blur-panel")?.remove();iosLabPanelState="non eseguito";
}
function iosLabReset(){
  iosLabClearPanel();$("ios-lab-strip")?.remove();
  const root=document.documentElement;delete root.dataset.iosLabSolid;
  if(iosLabOriginalTheme!==null){document.querySelector('meta[name="theme-color"]').content=iosLabOriginalTheme;iosLabOriginalTheme=null;}
  iosLabPaint();
}
function iosLabPanel(){
  iosLabClearPanel();
  const cover=document.createElement("div"),panel=document.createElement("div");
  cover.id="ojapp-blur-cover";panel.id="ojapp-blur-panel";
  cover.setAttribute("aria-hidden","true");panel.setAttribute("aria-hidden","true");
  document.body.append(cover,panel);void panel.offsetWidth;
  iosLabPanelState="creato";iosLabPaint();
  iosLabFrame=requestAnimationFrame(()=>{
    cover.style.display="block";panel.style.transform="translateX(0%)";
    iosLabPanelState="aperto";iosLabPaint();
    iosLabTimer=setTimeout(()=>{cover.style.display="none";panel.style.transform="translateX(110%)";iosLabPanelState="chiuso, conservato";iosLabPaint();},500);
  });
}
function iosLabInit(){
  if(!IN_IOS||!giaInstallata())return;
  $("ios-lab-card").hidden=false;
  $("ios-lab-launch").onclick=()=>{
    if(!roleAdmin()||!S.pronto||minimalAttiva())return;
    chiudiAdmin();$("ios-lab-dock").hidden=false;iosLabPaint();
  };
  $("ios-lab-dock").addEventListener("click",async e=>{
    const action=e.target.closest("[data-ios-lab]")?.dataset.iosLab;
    if(!action)return;
    const root=document.documentElement,meta=document.querySelector('meta[name="theme-color"]');
    if(action==="close"){iosLabReset();$("ios-lab-dock").hidden=true;return;}
    if(action==="reset"){iosLabReset();return;}
    if(action==="panel"){iosLabPanel();return;}
    if(action==="strip"){const old=$("ios-lab-strip");if(old)old.remove();else{const el=document.createElement("div");el.id="ios-lab-strip";el.setAttribute("aria-hidden","true");document.body.append(el);}}
    if(action==="solid"){if(root.dataset.iosLabSolid)delete root.dataset.iosLabSolid;else root.dataset.iosLabSolid="1";}
    if(action==="color"){if(iosLabOriginalTheme===null){iosLabOriginalTheme=meta.content;meta.content="#075d85";}else{meta.content=iosLabOriginalTheme;iosLabOriginalTheme=null;}}
    if(action==="copy"){try{await navigator.clipboard.writeText(APP_BUILD+"\n"+iosLabStatus());toast("Diagnostica iOS copiata","ok");}catch(e){toast("Copia non disponibile","err");}}
    iosLabPaint();
  });
}
function terminaSplash(errore=false){
  const el=$("startup-splash");
  for(const timer of splashWaitTimers)clearTimeout(timer);splashWaitTimers=[];
  if(!el)return;
  const root=document.documentElement;
  if(minimalAttiva()){el.hidden=true;el.setAttribute("aria-hidden","true");root.classList.add("startup-ready");return;}
  if(el.hidden||splashFinishing)return;
  if(!errore)splashPhase("done","Pronto");
  splashFinishing=true;
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const reveal=!errore&&!reduced&&!senzaIdentita()&&S.pronto;
  root.classList.add("startup-ready");
  if(reveal)root.classList.add("startup-reveal");
  el.classList.add("splash-exit");
  el.setAttribute("aria-hidden","true");
  const finish=()=>{el.hidden=true;if(S.pushDisponibili)schedulePushPrompt();};
  if(reduced||errore)finish();else setTimeout(finish,350);
  if(reveal)setTimeout(()=>root.classList.remove("startup-reveal"),450);
}
function avvia(){if(authStartFlight)return authStartFlight;const task=avviaInternal();authStartFlight=task;task.then(()=>{if(authStartFlight===task)authStartFlight=null;},()=>{if(authStartFlight===task)authStartFlight=null;});return task;}
async function avviaInternal() {
  splashPhase("auth","Verifica dispositivo…");splashWatch();
  if(!await authBootstrap())return false;
  if(senzaIdentita()&&authMode!=="secure")identityLoading();
  $("errore").classList.remove("show");
  try {
    splashPhase("state","Sincronizzazione turni…");
    const st = await getStato(ospite()||senzaIdentita()?null:localIdentity);
    splashPhase("render","Preparazione interfaccia…");
    if(authMode==="secure"){
      if(typeof st.authNome!=="string"||!st.authNome||(st.authNome==="guest"&&st.authRole!=="guest"))throw Error("Identità del server non valida.");
      if(authEnding||!authTokenValid(authToken))return false;
      if(authSuperseded(authToken)){authReloadChanged();return false;}
      localIdentity=st.authNome;try{localStorage.setItem(AUTH_TOKEN_KEY,authToken);localStorage.setItem(AUTH_PROTOCOL_KEY,"1");localStorage.setItem(ID_KEY,localIdentity);if(localStorage.getItem(AUTH_PENDING_KEY)===authToken)localStorage.removeItem(AUTH_PENDING_KEY);}catch(e){authLog("LocalStorage: ripristino dopo verifica server non riuscito");}syncIdentity();
      if(authMode==="secure"&&authTokenValid(authToken)){authBackupWrite(authToken);authPersistRequest();}$("guest-login").textContent=authMode==="secure"?"Disattiva dispositivo":"Accedi come volontario";
      $("auth-activation").hidden=true;$("auth-boot-card").hidden=true;
    }
    const roster=(st.volontari||[]).map(x=>x.nome).filter(n=>typeof n==="string"&&n);
    if(!ospite()&&!senzaIdentita()&&!roster.includes(localIdentity)){localIdentity="";try{localStorage.removeItem(ID_KEY);}catch(e){}syncIdentity();}
    if(senzaIdentita()&&authMode!=="secure"){renderIdentityNames(roster);$("identity-status").textContent=roster.length?"La scelta verrà ricordata su questo dispositivo.":"Nessun profilo disponibile. Puoi entrare come ospite.";}
    S.volontario=ospite()||senzaIdentita()?null:localIdentity;
    if(S.volontario){$("sez-turni").classList.add("visibile");$("legenda").classList.add("visibile");rivelato=true;}
    applica(st, true);
    disegnaTutto();
    terminaSplash();
    authRecoveryWait=false;authRecoveryAuto=0;clearTimeout(authRecoveryTimer);pollFailures=0;pollLast=Date.now();pollSchedule();
    return true;
  } catch (e) {
    terminaSplash(true);
    $("errore-msg").textContent = e.message||"Errore durante il caricamento. Riprova senza disattivare il dispositivo.";
    $("errore").classList.add("show");
    S.errore = true;
    if(authMode==="secure"&&authTokenValid(authToken)&&!authEnding){authRecoveryWait=!supervisore();authLog("Sincronizzazione accesso non riuscita: "+(e.netKind||e.message||"risposta non valida"));if(authRecoveryWait)authScheduleRecovery();}
    if(authMode==="secure"&&senzaIdentita()){authScreen("boot",e.message);}else if(senzaIdentita()){$("identity-names").setAttribute("aria-busy","false");identityChoice="";$("identity-continue").disabled=true;$("identity-continue").textContent="Continua";$("identity-status").textContent="Impossibile caricare i volontari. Riprova o entra come ospite.";const retry=document.createElement("button");retry.className="id-secondary";retry.textContent="Riprova";retry.onclick=()=>{retry.remove();avvia();};$("identity-names").replaceChildren(retry);}
    if(!ospite()&&!senzaIdentita())disegnaAvvisi();
    disegnaMinimal();
    return false;
  }
}

