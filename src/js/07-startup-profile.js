// ---------- avvio ----------
$("demo").hidden = !DEMO;
costruisciGiorni();
disegnaGiorni();
$("invia").addEventListener("click", invia);
$("riprova").addEventListener("click", avvia);
$("apri-push").addEventListener("click", apriPush);
$("installa").addEventListener("click", installa);
$("tab-ore").hidden = !ORE_ABILITATE;
$("tabs").style.setProperty("--numero-tab", TAB_ATTIVE.length);
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => vaiTab(t.dataset.tab)));
$("tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const ord = TAB_ATTIVE;
  const nome = ord[(ord.indexOf(S.tab) + (e.key === "ArrowRight" ? 1 : ord.length - 1)) % ord.length];
  vaiTab(nome);
  $("tab-" + nome).focus();
  e.preventDefault();
});
if(!IN_IOS){
window.addEventListener("scroll", () => {
  if (scrollInAttesa) return;
  scrollInAttesa = true;
  requestAnimationFrame(() => { scrollInAttesa = false; suScroll(); });
}, { passive: true });
window.addEventListener("touchstart", () => { toccoHeader=true;annullaSnapHeader();resetMotoHeader();ultimoY=posizioneScroll(); }, { passive:true });
function fineToccoHeader(e) {
  toccoHeader = e.touches.length > 0;
  if (!toccoHeader) programmaSnapHeader();
}
window.addEventListener("touchend", fineToccoHeader, { passive: true });
window.addEventListener("touchcancel", fineToccoHeader, { passive: true });
window.addEventListener("wheel", () => { annullaSnapHeader(); programmaSnapHeader(); }, { passive:true });
if("onscrollend" in document)document.addEventListener("scrollend",()=>{if(!toccoHeader&&!frameSnapHeader&&scrollSnapAtteso===null)snapHeader();},{passive:true});
}
window.addEventListener("resize", () => { annullaSnapHeader(); misuraTestata(); programmaSnapHeader(); });
$("fab").addEventListener("click", () => S.tab==="calendario"?calEdit():apriScrivi(null));
$("lista-avvisi").addEventListener("click", (e) => {
  if (e.target.closest("#av-riprova")) { avvia(); return; }
  const btn = e.target.closest("[data-az]");
  if (!btn) return;
  const id = btn.closest(".avviso").dataset.id;
  if (btn.dataset.az === "modifica") apriScrivi(id);
  else chiediElimina(id);
});
$("sh-annulla").addEventListener("click", () => chiudiScrivi(false));
$("sh-invia").addEventListener("click", inviaAvviso);
$("scrivi").addEventListener("click", (e) => { if (e.target === $("scrivi")) chiudiScrivi(false); });
$("f-testo").addEventListener("input", () => { contaTesto(); autoAltezza(); });
// trascinare la maniglia verso il basso chiude il cassetto
function abilitaTrascina(maniglia, foglio, sovrapposizione, chiudi) {
  let t = null;
  maniglia.addEventListener("pointerdown", (e) => { t = { y: e.clientY, dy: 0 }; maniglia.setPointerCapture(e.pointerId); foglio.style.transition = "none"; });
  maniglia.addEventListener("pointermove", (e) => {
    if (!t) return;
    t.dy = Math.max(0, e.clientY - t.y);
    foglio.style.transform = "translateY(" + t.dy + "px)";
  });
  const fine = () => {
    if (!t) return;
    const dy = t.dy;
    t = null;
    foglio.style.transition = "";
    if (dy > 110) {
      chiudi();
      if (sovrapposizione.classList.contains("aperta") && !sovrapposizione.classList.contains("chiude")) foglio.style.transform = "";
    } else foglio.style.transform = "";
  };
  maniglia.addEventListener("pointerup", fine);
  maniglia.addEventListener("pointercancel", fine);
}
abilitaTrascina($("sh-maniglia"), $("sh-foglio"), $("scrivi"), () => chiudiScrivi(false));
abilitaTrascina($("pin-maniglia"), $("pin-foglio"), $("pin"), () => chiudiPin());
$("stato-btn").addEventListener("click", () => apriPin());
$("booking-home-cta").addEventListener("click",bookingOpen);
$("booking-back").addEventListener("click",()=>bookingClose());
$("booking-save").addEventListener("click",bookingSave);
$("booking-clear").addEventListener("click",()=>{
  const d=bookingDraft,p=S.prenotazioni;
  if(!d||bookingBusy||bookingClosing||!p?.aperte||p.settimana!==d.week||!d.keys.size)return;
  for(const k of [...d.keys])if(!S.nonDisp.includes(k)){d.keys.delete(k);delete d.orari[k];}d.autoKeys.clear();d.suggested=false;bookingRange=null;bookingLockedSync(d,p);
  $("booking-feedback").textContent="";bookingRender();
});
$("booking-days").addEventListener("click",e=>{
  if(!bookingDraft||bookingBusy||!S.prenotazioni?.aperte||S.prenotazioni.settimana!==bookingDraft.week)return;
  const absence=e.target.closest("[data-book-absence]");
  if(absence&&!absence.disabled){
    const i=Number(absence.dataset.bookAbsence),days=bookingDraft.absent;
    if(days.has(i))days.delete(i);else days.add(i);
    $("booking-feedback").textContent="";
    bookingRender();
    $("booking-days").querySelector('[data-book-absence="'+i+'"]')?.focus({preventScroll:true});
    return;
  }
  const slot=e.target.closest("[data-book-slot]"),clock=e.target.closest("[data-book-clock]"),range=e.target.closest("[data-book-range]");
  if(slot){const k=slot.dataset.bookSlot;if(slot.disabled||S.nonDisp.includes(k))return;bookingDraft.autoKeys.delete(k);if(bookingDraft.keys.has(k)){bookingDraft.keys.delete(k);delete bookingDraft.orari[k];if(bookingRange?.key===k)bookingRange=null;}else bookingDraft.keys.add(k);bookingRender();$("booking-days").querySelector('[data-book-slot="'+k+'"]')?.focus({preventScroll:true});}
  else if(clock){if(clock.disabled||S.nonDisp.includes(clock.dataset.bookClock))return;bookingDraft.autoKeys.delete(clock.dataset.bookClock);bookingRangeOpen(clock.dataset.bookClock);}
  else if(range&&bookingRange){const q=bookingRange;if(S.nonDisp.includes(q.key)){bookingLockedSync(bookingDraft,S.prenotazioni);bookingRender();return;}if(range.dataset.bookRange==="standard")delete bookingDraft.orari[q.key];else bookingDraft.orari[q.key]=bookingFmt(q.from)+"–"+bookingFmt(q.to);bookingRange=null;bookingRender();$("booking-days").querySelector('[data-book-clock="'+q.key+'"]')?.focus({preventScroll:true});}
});
$("booking-days").addEventListener("input",e=>{if(!bookingRange)return;const q=bookingRange;if(e.target.id==="booking-from")q.from=Math.min(Number(e.target.value),q.to-15);else if(e.target.id==="booking-to")q.to=Math.max(Number(e.target.value),q.from+15);else return;bookingRangeDraw();});
$("booking-admin-open").addEventListener("click",()=>{if(bookingV2()&&S.prenotazioni&&!S.prenotazioni.aperte)ccExecute("prenotazioni_apri",{settimana:S.prenotazioni.settimana},$("booking-admin-open"));});
$("booking-admin-target").addEventListener("change",bookingAdminChecks);
$("stato-rich").addEventListener("click",()=>apriRichiesta());
$("settimana").addEventListener("click",e=>{const past=e.target.closest("[data-past-toggle]");if(past){pastDayToggle(Number(past.dataset.pastToggle));return;}if(e.target.closest(".srv-disclosure"))return;const el=e.target.closest("[data-day]");if(el)apriGiornoMenu(Number(el.dataset.day));});
$("settimana").addEventListener("keydown",e=>{if(e.target.closest(".srv-disclosure"))return;const el=e.target.closest("[data-day]");if(el&&(e.key==="Enter"||e.key===" ")){e.preventDefault();apriGiornoMenu(Number(el.dataset.day));}});
$("giorno-menu-servizio").addEventListener("click",apriServizio);
$("srv-date-select").addEventListener("change",srvDateChange);
$("srv-plan-open").addEventListener("click",()=>{if(!roleStaff()||!S.pronto||!S.serviziDisponibili)return;chiudiTenda();motionAfter("exit",()=>requestAnimationFrame(openServicePlanner));});
$("srv-cancel").addEventListener("click",chiudiServizio);
$("srv-save").addEventListener("click",()=>salvaServizio());
$("srv-ora").addEventListener("input",srvPaint);
$("servizio").addEventListener("click",e=>{if(e.target===$("servizio"))chiudiServizio();});
abilitaTrascina($("srv-maniglia"),$("srv-foglio"),$("servizio"),chiudiServizio);
$("giorno-menu-richiesta").addEventListener("click",richiestaDaGiorno);
$("giorno-menu-annulla").addEventListener("click",chiudiGiornoMenu);
$("giorno-menu").addEventListener("click",e=>{if(e.target===$("giorno-menu"))chiudiGiornoMenu();});
abilitaTrascina($("giorno-menu-maniglia"),$("giorno-menu-foglio"),$("giorno-menu"),chiudiGiornoMenu);
$("apri-tenda").addEventListener("click", apriTenda);
$("tenda-chiudi").addEventListener("click", chiudiTenda);
$("tenda").addEventListener("click", (e) => { if (e.target === $("tenda")) chiudiTenda(); });
abilitaTrascinaSu($("tenda-maniglia"), $("tenda-pannello"), chiudiTenda);
$("ut-vista").addEventListener("click", () => { chiudiTenda(); motionAfter("exit",()=>requestAnimationFrame(apriVista)); });
$("ut-copia").addEventListener("click", () => { copiaTesto(); });
$("ut-stampa").addEventListener("click", () => { chiudiTenda(); motionAfter("exit",()=>requestAnimationFrame(apriStampaSede)); });
$("stampa-chiudi").addEventListener("click", chiudiStampaSede);
$("stampa-riprova").addEventListener("click", caricaStampaSede);
$("stampa-condividi").addEventListener("click", condividiStampaSede);
$("ut-admin").addEventListener("click", () => { chiudiTenda(); motionAfter("exit",()=>requestAnimationFrame(()=>apriPin("admin_accesso"))); });
$("admin-chiudi").addEventListener("click", ccBack);
$("cc-annuncio").addEventListener("input",()=>ccSetPriorita(ccPriorita));
document.querySelectorAll("#cc-priority [data-priority]").forEach(b=>b.addEventListener("click",()=>ccSetPriorita(b.dataset.priority)));
$("cc-master-cancel").addEventListener("click",()=>ccMasterClose(null));
$("cc-master-form").addEventListener("submit",e=>{e.preventDefault();const p=$("cc-master-password").value;if(p.length<16||p.length>128){$("cc-master-error").textContent="Inserisci la password Master (16–128 caratteri).";toast("Inserisci la password Master (16–128 caratteri).","err");return;}ccMasterClose(p);});
$("cc-master-dialog").addEventListener("click",e=>{if(e.target===$("cc-master-dialog"))ccMasterClose(null);});
$("cc-vol").addEventListener("change",bookingAdminChecks);
document.querySelectorAll("#admin [data-cc]").forEach(b=>b.addEventListener("click",()=>ccAction(b.dataset.cc,b)));
$("admin-settimana").addEventListener("change", aggiornaAdminSettimana);
$("admin-sett-prec").addEventListener("click", () => passoAdminSettimana(-1));
$("admin-sett-succ").addEventListener("click", () => passoAdminSettimana(1));
$("admin-sett-salva").addEventListener("click", salvaAdminSettimana);
document.addEventListener("visibilitychange", () => { if (document.hidden && $("admin").classList.contains("aperta")) chiudiAdmin(); });
{
$("ore-prec").addEventListener("click", () => vaiMese(-1));
$("ore-succ").addEventListener("click", () => vaiMese(1));
$("ore-select").addEventListener("change", () => { ore.mese = $("ore-select").value; paintOre(); });
$("ore-reset").addEventListener("click", () => apriPin("ore_reset"));
$("ore-lista").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-d]");
  if (b) modificaOre(b.closest(".ore-riga").dataset.n, Number(b.dataset.d));
});
$("ore-lista").addEventListener("change", (e) => { if (e.target.matches("input")) impostaOreManuale(e.target.closest(".ore-riga").dataset.n, e.target); });
$("ore-lista").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) e.target.blur(); });
$("ore-lista").addEventListener("focusin", (e) => { if (e.target.matches("input")) e.target.select(); });
}
abilitaTrascina($("rq-maniglia"), $("rq-foglio"), $("richiesta"), chiudiRichiesta);
abilitaTrascina($("sp-maniglia"), $("sp-foglio"), $("sposta"), chiudiSposta);
$("rq-annulla").addEventListener("click", chiudiRichiesta);

function availabilityAdminPaint(){const date=$("availability-date").value,adate=$("availability-absence-date").value,weekFor=v=>[S.settimana,S.prenotazioni?.settimana].find(w=>w&&v>=w&&v<=spostaData(w,6)),dayFor=(w,v)=>GIORNI.findIndex((_,i)=>spostaData(w,i)===v),w=weekFor(date),aw=weekFor(adate),closed=w&&availabilityHoliday(w,dayFor(w,date)),absence=aw&&availabilityAbsences(aw,dayFor(aw,adate))[$("availability-person").value];
  $("availability-date-hint").textContent=w?(closed?"Giornata già chiusa per festività.":"Giornata attualmente aperta."):"Data futura · la chiusura verrà applicata alla settimana corrispondente.";
  $("availability-absence-hint").textContent=aw?(absence?"Stato attuale: "+absence:"Nessuna assenza registrata."):"Scegli una data della settimana corrente o prossima.";
  $("availability-close").disabled=!date||!!closed;$("availability-open").disabled=!date||!!w&&!closed;$("availability-save").disabled=!aw;
}
for(const id of ["availability-date","availability-absence-date","availability-person"])$(id).addEventListener("change",availabilityAdminPaint);
async function availabilityAdminSave(payload,warning){
  if(!roleAdmin()||!S.disponibilitaProtocol)return;
  if(!await nativeConfirm(warning,{title:"Conferma disponibilità",ok:"Conferma"}))return;
  const status=$("availability-status"),buttons=["availability-close","availability-open","availability-save"].map(id=>$(id));buttons.forEach(b=>b.disabled=true);
  try{await richiestaApi(payload);status.textContent="Modifica salvata.";await aggiorna(true);}
  catch(e){status.textContent=e.message;}finally{buttons.forEach(b=>b.disabled=false);availabilityAdminPaint();}
}
$("availability-close").onclick=()=>availabilityAdminSave({azione:"disponibilita_festivo",data:$("availability-date").value,attivo:true},"I turni della giornata verranno cancellati e non potranno essere prenotati.");
$("availability-open").onclick=()=>availabilityAdminSave({azione:"disponibilita_festivo",data:$("availability-date").value,attivo:false},"La giornata sarà riaperta. I turni cancellati non saranno ripristinati.");
$("availability-save").onclick=()=>{const date=$("availability-absence-date").value,week=[S.settimana,S.prenotazioni?.settimana].find(w=>w&&date>=w&&date<=spostaData(w,6));if(!week){$("availability-status").textContent="Seleziona una data della settimana corrente o prossima.";return;}const day=GIORNI.findIndex((g,i)=>spostaData(week,i)===date);availabilityAdminSave({azione:"disponibilita_assenza",settimana:week,giorno:day,volontario:$("availability-person").value,tipo:$("availability-type").value},"La disponibilità del volontario sarà aggiornata. I turni rimossi non saranno ripristinati automaticamente.");};
$("rq-invia").addEventListener("click", inviaRichiesta);
$("richiesta").addEventListener("click", (e) => { if (e.target === $("richiesta")) chiudiRichiesta(); });
$("rq-chi").addEventListener("click", (e) => { const b = e.target.closest(".opz"); if (b&&!b.disabled&&!rq.invio) { rq.vol = b.dataset.v; $("rq-errore").textContent=""; rqPaint(); } });
$("rq-giorno").addEventListener("click", (e) => { const b = e.target.closest(".opz"); if (b&&!b.disabled&&!rq.invio) { rq.settimana=b.dataset.w; rq.giorno = Number(b.dataset.g); $("rq-errore").textContent=""; rqPaint(); } });
$("rq-tipo").addEventListener("click", (e) => { const b = e.target.closest(".opz"); if (b&&!b.disabled&&!rq.invio) { rq.tipo = b.dataset.t; $("rq-errore").textContent=""; rqPaint(); } });
$("sp-modo-sposta").addEventListener("click", () => spModo("sposta"));
$("sp-modo-scambio").addEventListener("click", () => spModo("scambio"));
$("sp-giorno").addEventListener("change", () => { $("sp-partner").value = ""; spPaintScambio(); });
$("sp-partner").addEventListener("change", spPaintScambio);
$("sp-annulla").addEventListener("click", chiudiSposta);
$("sp-conferma").addEventListener("click", confermaSposta);
$("sposta").addEventListener("click", (e) => { if (e.target === $("sposta")) chiudiSposta(); });
$("sp-griglia").addEventListener("click", (e) => {
  const b = e.target.closest(".sp-t");
  if (!b || b.disabled) return;
  if (sp.sel.has(b.dataset.k)) sp.sel.delete(b.dataset.k); else sp.sel.add(b.dataset.k);
  spPaint();
});
$("sp-pin").addEventListener("keydown", (e) => { if (e.key === "Enter") confermaSposta(); });
$("sp-pin").addEventListener("input", () => { $("sp-pin").value = $("sp-pin").value.replace(/\D/g, ""); $("sp-errore").textContent = ""; });
$("lista-richieste").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-az]");
  if (!btn) return;
  const id = btn.closest(".ric").dataset.id;
  if (btn.dataset.az === "sposta") apriSposta(id);
  else if(btn.dataset.az==="offer"||btn.dataset.az==="reject")void notifyRequestAction(id,btn.dataset.az,btn);
  else chiediEliminaRichiesta(id);
});
$("pin-annulla").addEventListener("click", chiudiPin);
$("pin-conferma").addEventListener("click", confermaPin);
$("pin").addEventListener("click", (e) => { if (e.target === $("pin")) chiudiPin(); });
$("pin-campo").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (!$("pin-master-wrap").hidden && !$("pin-master").value) $("pin-master").focus(); else confermaPin(); } });
$("pin-master").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); confermaPin(); } });
$("pin-campo").addEventListener("input", () => { $("pin-campo").value = $("pin-campo").value.replace(/\D/g, ""); $("pin-errore").textContent = ""; });
// la tastiera del telefono non deve coprire il cassetto
if (window.visualViewport) {
  const suViewport = () => {
    if (!["scrivi", "pin", "richiesta", "sposta"].some((id) => $(id).classList.contains("aperta"))) return;
    const vv = window.visualViewport;
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty("--kb", kb + "px");
  };
  window.visualViewport.addEventListener("resize", suViewport);
  window.visualViewport.addEventListener("scroll", suViewport);
}
$("guida-chiudi").addEventListener("click", chiudiGuida);
$("guida").addEventListener("click", (e) => { if (e.target === $("guida")) chiudiGuida(); });
window.matchMedia("(display-mode: standalone)").addEventListener("change", aggiornaInstall);
aggiornaInstall();
// Aggiornamenti PWA: versione indipendente dal backend, controllo senza cache HTTP.

/* Service statistics. Private until server-side member authentication exists. */
let profData=null,profEditId="",profMode="own",profPeriod="all",profSelected="",profBusy=false;
function profMenuOpen(){
  profBookingVisibility();
  $("profile-stats").hidden=ospite()||senzaIdentita();
  if($("profile-stats").hidden)return;
  if(authMode==="secure"){profMemberPage="home";profMemberName=localIdentity;$("profile-panel").classList.remove("prof-subview");$("profile-title").textContent="Il tuo profilo";profMemberLoad();return;}
  $("profile-panel").classList.remove("prof-subview");$("profile-title").textContent="Il tuo profilo";
  const view=$("prof-content");view.replaceChildren(profNextCard(profNextService(localIdentity)),profMake("p","prof-note","Storico e classifica disponibili nell’Area riservata. L’accesso personale sarà attivato con l’autenticazione."));
}
function profResetAdmin(){
  profData=null;profEditId="";profMode="own";profSelected="";profBusy=false;
  $("prof-admin-tools").hidden=true;$("prof-admin-list").replaceChildren();$("prof-admin-view").replaceChildren();$("prof-admin-status").textContent="";
}
function profSetStatus(t){$("prof-admin-status").textContent=t;}
async function profRequest(azione,extra={}){
  if(profBusy||ccBusy||!ccAuthorized())return;
  if(DEMO){profSetStatus("Archivio non disponibile in modalità demo.");return;}
  const session=ccSession,pin=ccPin;profBusy=true;
  const button=$("prof-admin-load");button.disabled=true;
  try{
    const master=await ccMasterPopup(azione==="profili_read"?"Apri archivio servizi":"Conferma modifica archivio");
    if(master===null||session!==ccSession)return;
    profSetStatus("Caricamento…");
    if(!profData)$("prof-admin-view").innerHTML='<div class="prof-sk" aria-hidden="true"></div>';
    const result=await bloccoApi(azione,pin,Object.assign({},extra,{passwordMaster:master}));
    if(session!==ccSession)return;
    if(!Array.isArray(result.profili)||!Array.isArray(result.storico))throw Error("Aggiorna il backend Apps Script per attivare i profili.");
    profData=result;profMemberCache=null;profMemberAt=0;profRenderAdmin();profSetStatus(azione==="profili_read"?"Archivio aggiornato.":"Operazione completata.");
  }catch(e){if(session===ccSession){profSetStatus(e.message);if(!profData)$("prof-admin-view").replaceChildren();}}
  finally{if(session===ccSession){profBusy=false;button.disabled=false;}}
}
function profResetForm(){
  profEditId="";$("prof-admin-date").value="";$("prof-admin-time").value="";
  $("prof-admin-names").querySelectorAll("input").forEach(i=>i.checked=false);
  $("prof-admin-save").textContent="Salva servizio";
}
function profRenderAdmin(){
  $("prof-admin-tools").hidden=false;
  const names=$("prof-admin-names"),select=$("prof-admin-name"),old=select.value;
  names.replaceChildren();select.replaceChildren();
  for(const p of profData.profili){
    const l=document.createElement("label"),c=document.createElement("input");c.type="checkbox";c.value=p.nome;l.append(c,document.createTextNode(titolo(p.nome)));names.append(l);
    select.add(new Option(titolo(p.nome),p.nome));
  }
  if(profData.profili.some(p=>p.nome===old))select.value=old;
  $("prof-admin-date").max=spostaData(giornoRoma(),-1);
  profResetForm();profBalance();profArchive();profRenderView();
}
function profBalance(){$("prof-admin-balance").value=profData?.saldi?.[$("prof-admin-name").value]||0;}
function profArchive(){
  if(!profData)return;
  const month=$("prof-admin-month").value,list=$("prof-admin-list");list.replaceChildren();
  const rows=profData.storico.filter(e=>!month||e.data.startsWith(month)).sort((a,b)=>(b.data+b.ora).localeCompare(a.data+a.ora));
  if(!rows.length){list.textContent="Nessun servizio archiviato.";return;}
  for(const e of rows){
    const row=document.createElement("div");row.className="prof-row";
    const text=document.createElement("div");text.className="prof-person";text.textContent=dataIT(e.data)+(e.ora?" · "+e.ora:"")+" — "+e.volontari.map(titolo).join(", ");
    const edit=document.createElement("button");edit.type="button";edit.textContent="Modifica";edit.onclick=()=>{
      profEditId=e.id;$("prof-admin-date").value=e.data;$("prof-admin-time").value=e.ora;
      $("prof-admin-names").querySelectorAll("input").forEach(i=>i.checked=e.volontari.includes(i.value));
      $("prof-admin-save").textContent="Aggiorna servizio";$("prof-admin-date").focus();
    };
    const del=document.createElement("button");del.type="button";del.textContent="Elimina";del.onclick=async()=>{if(await nativeConfirm("Il servizio sarà rimosso dallo storico.",{title:"Eliminare il servizio?",danger:true,ok:"Elimina"}))profRequest("profili_elimina",{id:e.id});};
    row.append(text,edit,del);list.append(row);
  }
}
function profRenderView(){
  const view=$("prof-admin-view");view.replaceChildren();if(!profData)return;
  const nav=document.createElement("div");nav.className="prof-nav";
  for(const [mode,label] of [["own","Profilo"],["people","Altri volontari"],["rank","Classifica"]]){
    const b=document.createElement("button");b.type="button";b.textContent=label;b.setAttribute("aria-pressed",String(profMode===mode));b.onclick=()=>{profMode=mode;if(mode==="own")profSelected=localIdentity;profRenderView();};nav.append(b);
  }view.append(nav);
  const stats=profData.profili;
  if(profMode==="rank"||profMode==="people"){
    const value=p=>profPeriod==="month"?p.mese:p.totale;
    const ranked=[...stats].sort((a,b)=>value(b)-value(a)||a.nome.localeCompare(b.nome,"it"));
    if(profMode==="rank"){
      const filters=document.createElement("div");filters.className="prof-nav";
      for(const [k,l] of [["all","Complessiva"],["month","Questo mese"]]){const b=document.createElement("button");b.type="button";b.textContent=l;b.setAttribute("aria-pressed",String(k===profPeriod));b.onclick=()=>{profPeriod=k;profRenderView();};filters.append(b);}view.append(filters);
      const top=ranked.filter(p=>value(p)>0).slice(0,3);
      if(top.length===3&&value(top[0])>value(top[1])&&value(top[1])>value(top[2])&&(!ranked[3]||value(top[2])>value(ranked[3]))){const podium=document.createElement("div");podium.className="prof-podium";for(const i of [1,0,2]){const p=top[i],b=document.createElement("button");b.type="button";b.style.minHeight=[110,88,70][i]+"px";b.innerHTML='<strong style="color:'+["#e9b949","#aab8c5","#bb8057"][i]+'">'+(i+1)+'°</strong><span>'+esc(titolo(p.nome))+'</span><small>'+value(p)+' servizi</small>';b.onclick=()=>{profSelected=p.nome;profMode="detail";profRenderView();};podium.append(b);}view.append(podium);}
    }
    const items=profMode==="rank"?ranked:[...stats].sort((a,b)=>a.nome.localeCompare(b.nome,"it"));const max=Math.max(1,...ranked.map(value));
    items.forEach((p,i)=>{
      const row=document.createElement("div");row.className="prof-row"+(p.nome===localIdentity?" mine":"");
      if(profMode==="rank"){const rank=document.createElement("span");rank.className="prof-rank";rank.textContent=(ranked.findIndex(x=>value(x)===value(p))+1)+"°";row.append(rank);}
      const b=document.createElement("button");b.type="button";b.className="prof-person";b.textContent=titolo(p.nome)+(p.nome===localIdentity?" · Tu":"");if(profMode==="rank"){const bar=document.createElement("span");bar.className="prof-meter";const fill=document.createElement("i");fill.style.width=100*value(p)/max+"%";bar.append(fill);b.append(bar);}b.onclick=()=>{profSelected=p.nome;profMode="detail";profRenderView();};
      const count=document.createElement("strong");count.textContent=profMode==="rank"?value(p):p.totale;row.append(b,count);view.append(row);
    });
  }else{
    const p=stats.find(x=>x.nome===(profSelected||localIdentity))||stats[0];if(!p)return;
    const h=document.createElement("h3");h.textContent=titolo(p.nome);view.append(h);
    const k=document.createElement("div");k.className="profile-stat-grid";for(const [v,l] of [[p.totale,"Servizi totali"],[p.mese,"Questo mese"]]){const c=document.createElement("div");c.className="profile-stat";c.innerHTML='<strong>'+Number(v)+'</strong><small>'+l+'</small>';k.append(c);}view.append(k);
    if(p.prossimo){const n=document.createElement("div");n.className="prof-next";n.textContent="Prossimo servizio · "+dataIT(p.prossimo.data)+" · "+p.prossimo.ora;view.append(n);}
    const months=Object.entries(p.mesi).sort((a,b)=>a[0].localeCompare(b[0]));if(months.length){const chart=document.createElement("div");chart.className="prof-chart";const max=Math.max(1,...months.map(x=>x[1]));for(const [m,v] of months){const c=document.createElement("div");c.className="prof-chart-col";c.innerHTML='<span>'+Number(v)+'</span><i style="height:'+Math.max(3,60*v/max)+'px"></i><span>'+esc(m.slice(5)+"/"+m.slice(2,4))+'</span>';chart.append(c);}view.append(chart);}
    const title=document.createElement("h4");title.textContent="Storico servizi";view.append(title);
    if(p.saldo){const note=document.createElement("p");note.className="prof-note";note.textContent="Saldo iniziale: "+p.saldo+" servizi senza data.";view.append(note);}
    for(const e of p.storico){const row=document.createElement("div");row.className="prof-row";row.textContent=dataIT(e.data)+(e.ora?" · "+e.ora:"");view.append(row);}
    if(!p.storico.length){const n=document.createElement("p");n.className="prof-note";n.textContent="Nessun servizio dettagliato.";view.append(n);}
  }

}
$("prof-admin-load").onclick=()=>profRequest("profili_read");
$("prof-admin-new").onclick=()=>{profResetForm();$("prof-admin-date").focus();};
$("prof-admin-cancel").onclick=profResetForm;
$("prof-admin-save").onclick=()=>profRequest("profili_salva",{id:profEditId,data:$("prof-admin-date").value,ora:$("prof-admin-time").value,volontari:[...$("prof-admin-names").querySelectorAll("input:checked")].map(i=>i.value)});
$("prof-admin-name").onchange=profBalance;
$("prof-admin-balance-save").onclick=async()=>{if($("prof-admin-balance").value!==""&&await nativeConfirm("Il saldo riguarda solo i servizi non già registrati.",{title:"Impostare il saldo?",ok:"Imposta"}))profRequest("profili_saldo",{nome:$("prof-admin-name").value,valore:Number($("prof-admin-balance").value)});};
$("prof-admin-month").onchange=profArchive;
$("prof-admin-profiles").onclick=()=>{profMode="own";profSelected=localIdentity;profRenderView();$("prof-admin-view").scrollIntoView({block:"start",behavior:"smooth"});};


let profMemberCache=null,profMemberAt=0,profMemberEpoch=0,profMemberPage="home",profMemberTab="people",profMemberPeriod="all",profMemberName="",profMemberMonth="";
const profSvg=(path)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>';
const profTipsIcon=profSvg('<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="12" cy="12" r="3"/><path d="M6 9h1m10 6h1"/>');
const profChevron=profSvg('<path d="m9 18 6-6-6-6"/>');
const profHistoryIcon=profSvg('<path d="M3 12a9 9 0 1 1 3 6.7M3 3v9h9m0-5v5l4 2"/>');
const profUsersIcon=profSvg('<circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2m1-16a3 3 0 0 1 0 6m5 10v-2a6 6 0 0 0-4-5"/>');
const profCalIcon=profSvg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>');
const profileTrail=[];
const profileUI4=()=>document.documentElement.dataset.ui4==="1";
function profileRemember(){
  if(!profileUI4())return;
  const content=$("profile-page-content");
  profileTrail.push({
    scroll:$("profile-sheet").scrollTop,
    chart:!!content.querySelector(".prof-trend[open]"),
    focus:[...content.querySelectorAll("button")].indexOf(document.activeElement)
  });
}
function profileArrive(back){
  const sheet=$("profile-sheet"),content=$("profile-page-content");
  const saved=back&&profileUI4()?profileTrail.pop():null;
  const chart=content.querySelector(".prof-trend");
  if(chart&&saved?.chart)chart.open=true;
  sheet.scrollTop=saved?.scroll||0;
  if(profileUI4()){
    const origin=saved&&content.querySelectorAll("button")[saved.focus];
    (origin?.getClientRects().length?origin:$("profile-back")).focus({preventScroll:true});
  }
  profileAnimate(back?"profile-backward":"profile-forward");
}
function profMemberPageSet(page,direction="forward"){
  if(profileClosing||page===profMemberPage)return;
  if(direction!=="backward")profileRemember();
  profMemberPage=page;$("profile-panel").classList.toggle("prof-subview",page!=="home");profBookingVisibility();
  $("profile-title").textContent=page==="home"?"Il tuo profilo":page==="custom"?"Personalizza":page==="career"?(profileUI4()?"Carriera":"Carriera e reward"):page==="history"||page==="detailHistory"?"Storico servizi":page==="people"?"Altri volontari":"Profilo volontario";
  if(!profMemberCache&&$("prof-content").getAttribute("aria-busy")!=="true")void profMemberLoad(true);
  else profMemberRender();
  profileArrive(direction==="backward");
}
function profMemberBack(){
  if(profileClosing)return;
  if(profMemberPage==="register")return registroOpen.back();
  if(profMemberPage==="tips")return tipsBack();
  if(profMemberPage==="home"){chiudiProfilo();return;}
  if(profMemberPage==="bookings"){profMemberPage="home";profMenuOpen();profileArrive(true);return;}
  if(profMemberPage==="detailHistory")profMemberPageSet("detail","backward");
  else if(profMemberPage==="detail")profMemberPageSet("people","backward");
  else profMemberPageSet("home","backward");
}
$("profile-back").onclick=profMemberBack;
async function profMemberLoad(force=false){
  const epoch=++profMemberEpoch,view=$("prof-content");
  if(profMemberCache?.nome===localIdentity&&!force&&Date.now()-profMemberAt<60000){view.setAttribute("aria-busy","false");profBookingVisibility();profMemberRender();return;}
  const cached=profMemberCache?.nome===localIdentity;
  if(cached){profMemberRender();if(!profileUI4())profStatus("Aggiornamento statistiche…",false);}
  else{profMemberCache=null;profBookingVisibility();profSkeleton();}
  view.setAttribute("aria-busy","true");
  try{
    const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"profili_personali"})});
    if(!j.ok||!Array.isArray(j.profili)||j.nome!==localIdentity)throw Error(j.errore||"Statistiche non disponibili.");
    if(epoch!==profMemberEpoch)return;
    profMemberCache=j;profMemberAt=Date.now();view.setAttribute("aria-busy","false");if(!["bookings","tips","register"].includes(profMemberPage)){profBookingVisibility();profMemberRender();}
  }catch(e){
    if(epoch!==profMemberEpoch)return;
    view.setAttribute("aria-busy","false");if(["bookings","tips","register"].includes(profMemberPage))return;if(cached)profMemberRender();else profSkeleton(false);profStatus((cached?"Statistiche non aggiornate · ":"")+e.message,true);
  }
}
function profStatus(message,retry){
  const view=$("prof-content");let status=view.querySelector(".prof-home-status");if(!status){status=profMake("div","prof-home-status");status.setAttribute("role","status");view.append(status);}status.replaceChildren(profMake("span","",message));if(retry){const b=profMake("button","id-secondary","Riprova");b.type="button";b.onclick=()=>profMemberLoad(true);status.append(b);}
}
// Keep the interactive shell mounted while the personal statistics are in flight.
function profOverview(view,p,loading=false){
  let card=view.querySelector(":scope > .prof-home-data");
  if(!card||card.dataset.owner!==localIdentity){
    card=profMake("div","prof-member-card prof-home-data");
    card.dataset.owner=localIdentity;
    profMemberStats(p||{nome:localIdentity},card);
    const trend=profMake("details","prof-trend");
    trend.append(profMake("summary","","Attività degli ultimi 6 mesi"),card.querySelector(".prof-chart"));
    card.querySelector("h3").remove();
    card.append(trend);
    const career=profMake("button","prof-progress");
    career.type="button";career.onclick=()=>profMemberPageSet("career");
    const title=profMake("span","prof-progress-title");
    const arrow=profMake("span","prof-menu-chevron");arrow.innerHTML=profChevron;
    title.append(profMake("strong","","Carriera"),profMake("span","prof-level"),arrow);
    const caption=profMake("span","prof-progress-caption");
    caption.append(profMake("span","prof-rank"),profMake("span","prof-xp"));
    const meter=profMake("span","career-meter");meter.append(profMake("i"));
    career.append(title,caption,meter);
    view.replaceChildren(card,career);
  }else{
    const fresh=profMake("div");
    profMemberStats(p||{nome:localIdentity},fresh);
    card.querySelector(".prof-chart").replaceWith(fresh.querySelector(".prof-chart"));
    card.querySelector(".prof-next").replaceWith(fresh.querySelector(".prof-next"));
  }
  view.querySelector(".prof-home-status")?.remove();
  const c=p?careerStats(p):null;
  const values=[...card.querySelectorAll(".profile-stat strong"),view.querySelector(".prof-level"),view.querySelector(".prof-rank"),view.querySelector(".prof-xp")];
  const data=c?[Number(p.totale)||0,Number(p.mese)||0,"Livello "+c.level,c.rank[1],careerNum(c.xp)+" XP"]:[];
  values.forEach((el,i)=>{
    el.textContent=data[i]??"—";
    el.classList.toggle("prof-pending",loading);
    el.setAttribute("aria-hidden",String(loading));
  });
  const meter=view.querySelector(".career-meter");
  meter.classList.toggle("prof-pending",loading);
  meter.firstChild.style.width=(c?.progress||0)+"%";
  const chart=card.querySelector(".prof-chart");
  chart.hidden=!p;
  if(!p)chart.replaceChildren();
  let note=card.querySelector(".prof-chart-state");
  if(!p){
    if(!note){note=profMake("p","prof-note prof-chart-state");chart.after(note);}
    note.textContent=loading?"Caricamento attività…":"Attività non disponibile";
  }else note?.remove();
  if(c){careerCelebrate(c);careerAvatar(c);}
}
function profPendingPage(view,loading){
  const box=profMake("div","prof-member-card prof-wait");
  box.setAttribute("role","status");
  box.append(profMake("span","prof-note",loading?"Caricamento…":"Dati non disponibili"));
  if(loading)for(let i=0;i<3;i++)box.append(profMake("span","prof-pending"));
  view.replaceChildren(box);
}
function profSkeleton(loading=true){
  if(profileUI4()){
    const root=$("prof-content");
    if(profMemberPage==="home")profOverview(root,null,loading);
    else profPendingPage(root,loading);
    return;
  }
  const view=$("prof-content");view.replaceChildren();const section=profMake("section","prof-home-overview");section.append(profMake("h3","","Attività di servizio"));const card=profMake("div","prof-member-card prof-home-data"),grid=profMake("div","profile-stat-grid");card.append(profNextCard(profNextService(localIdentity)));for(const label of ["Servizi totali","Questo mese"]){const stat=profMake("div","profile-stat");stat.append(profMake("span","prof-placeholder-icon"),profMake("strong",loading?"prof-placeholder-number":"","—"),profMake("small","",label));grid.append(stat);}card.append(grid,profMake("h3","","Attività mensile"));const chart=profMake("div","prof-chart prof-chart-placeholder");chart.setAttribute("aria-hidden","true");for(let i=0;i<6;i++){const col=profMake("div","prof-chart-col"),bar=profMake("i");bar.style.height=[24,43,32,55,38,48][i]+"px";col.append(profMake("span","","—"),bar,profMake("span","","—"));chart.append(col);}card.append(chart);section.append(card);view.append(section);const career=profMake("section","prof-home-career");career.append(profMake("h3","","Carriera"),profMake("div","prof-career-placeholder",loading?"Caricamento progressi…":"Progressi non disponibili"));view.append(career);if(loading)profStatus("Caricamento statistiche…",false);
}
function profMake(tag,cls,txt){const el=document.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;return el;}
function profBookingVisibility(){
  const member=!ospite()&&!senzaIdentita(), active=profMemberPage==="bookings";
  const edit=$("profile-edit");
  edit.hidden=!(member&&profMemberPage==="home"&&authMode==="secure");
  edit.disabled=!profileUI4()&&profMemberCache?.nome!==localIdentity;
  edit.onclick=openCustomize;
  const quick=$("u4-profile-quick");if(quick)quick.hidden=!(member&&profMemberPage==="home");
  $("prof-bookings-menu").hidden=!member||profMemberPage!=="home";
  $("prof-bookings-view").hidden=!member||!active;
  const tips=profMemberPage==="tips";
  $("profile-stats").hidden=!member;
  $("prof-reg-view").hidden=!member||!roleAdmin()||profMemberPage!=="register";
  $("prof-content").hidden=active||tips||profMemberPage==="register";
  $("prof-tips-view").hidden=!member||!tips;
  if(member&&profMemberPage==="home"){
    const menu=$("prof-bookings-menu");
    const links=[profMemberLink("Le mie prenotazioni",profCalIcon,profOpenBookings,"Turni salvati e prossima settimana")];
    if(authMode==="secure"){if(roleAdmin())links.push(profMemberLink("Registro personale",profHistoryIcon,()=>registroOpen(),"Archivio e import JSON"));links.push(profMemberLink("Mance in sospeso",profTipsIcon,()=>tipsOpen(),"Contatore personale"),profMemberLink("Ore da recuperare",profSvg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),()=>tipsOpen(true),"Saldo personale di ore e minuti"));const ready=profileUI4()||profMemberCache?.nome===localIdentity;const history=profMemberLink("Storico servizi",profHistoryIcon,()=>{profMemberMonth="";profMemberPageSet("history");},"Archivio delle attività");const people=profMemberLink("Altri volontari",profUsersIcon,()=>{profMemberTab="people";profMemberPeriod="all";profMemberPageSet("people");},"Profili e classifica");const career=profMemberLink("Carriera e ricompense",CAREER_ICON,()=>profMemberPageSet("career"),"Livelli, avatar e temi");for(const b of [history,people,career])b.disabled=!ready;links.push(history,people);if(!profileUI4())links.push(career);}
    const signature=JSON.stringify([localIdentity,authMode,roleAdmin()]);
    if(menu.dataset.signature!==signature||menu.querySelectorAll("button").length!==links.length){menu.replaceChildren(profMake("h3","prof-home-section-label","Attività e strumenti"),...links);menu.dataset.signature=signature;}else{menu.querySelectorAll("button").forEach((b,i)=>{b.disabled=links[i].disabled;});}
  }
}
const tipsFmt=new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"});
let recoveryMode=false,recoveryFromUtilities=false;
function counterFormat(n){
  if(!recoveryMode)return tipsFmt.format(n/100);
  const h=Math.floor(n/60),m=n%60;
  return [h?h+" h":"",m||!h?m+" min":""].filter(Boolean).join(" ");
}
function recoveryAllowed(){
  return authMode==="secure"&&!ospite()&&!supervisore()&&!senzaIdentita();
}
const recoveryItem=$("ut-recovery-item");
new MutationObserver(()=>{recoveryItem.hidden=!recoveryAllowed();})
  .observe($("tenda"),{attributes:true,attributeFilter:["class","aria-hidden"]});
$("ut-recovery").addEventListener("click",()=>{
  if(!recoveryAllowed()||profileClosing||tipsBusy&&tipsReady)return;
  $("ut-recovery").focus({preventScroll:true});
  apriProfilo(true);
});
let tipsSaved=0,tipsDraft=0,tipsRev=0,tipsReady=false,tipsBusy=false,tipsMessage="",tipsConflict=false,tipsEpoch=0;
function tipsRender(){
  if(profMemberPage!=="tips")return;
  const view=$("prof-tips-view"),card=profMake("div","prof-member-card");view.replaceChildren(card);
  const total=profMake("div","tips-total");
  total.append(profMake("small","prof-note",recoveryMode?"Ore da recuperare":"Totale da ricevere"),profMake("strong","",tipsReady?counterFormat(tipsDraft):"—"));
  total.setAttribute("aria-live","polite");card.append(total);
  card.append(profMake("p","prof-note",recoveryMode?"Aggiungi il tempo da recuperare e sottrai quello già recuperato.":"Promemoria personale delle mance da ricevere. Aggiungi le nuove somme e sottrai quelle già ricevute."));
  for(const sign of [1,-1]){
    card.append(profMake("h3","",recoveryMode?(sign>0?"Da recuperare":"Già recuperate"):sign>0?"Aggiungi mancia":"Sottrai mancia ricevuta"));
    const grid=profMake("div","tips-grid");
    for(const n of (recoveryMode?[5,15,30,60,120]:[10,50,100,200,500])){
      const b=profMake("button","",(sign>0?"+":"−")+(recoveryMode?counterFormat(n):(n/100).toLocaleString("it-IT",{minimumFractionDigits:n<100?2:0,maximumFractionDigits:2})));
      b.type="button";b.dataset.sign=sign>0?"plus":"minus";b.setAttribute("aria-label",(sign>0?"Aggiungi ":"Sottrai ")+counterFormat(n));
      b.disabled=!tipsReady||tipsBusy||tipsConflict||tipsDraft+sign*n<0||tipsDraft+sign*n>1000000;
      b.onclick=()=>{tipsDraft+=sign*n;tipsMessage="Modifiche non salvate";tipsRender();};grid.append(b);
    }card.append(grid);
  }
  const status=profMake("p","prof-note tips-status",tipsMessage||(tipsReady?"Saldo salvato: "+counterFormat(tipsSaved):"Caricamento…"));status.setAttribute("role","status");card.append(status);
  const actions=profMake("div","tips-actions");
  const reset=profMake("button","id-secondary",tipsConflict||!tipsReady?"Ricarica":"Annulla modifiche");reset.type="button";reset.disabled=tipsBusy||(!tipsConflict&&tipsReady&&tipsSaved===tipsDraft);
  reset.onclick=()=>{if(tipsConflict||!tipsReady){void tipsLoad();return;}tipsDraft=tipsSaved;tipsMessage="";tipsRender();};
  const save=profMake("button","min-primary",tipsBusy?"Attendi…":"Salva");save.type="button";save.disabled=!tipsReady||tipsBusy||tipsConflict||tipsSaved===tipsDraft;save.onclick=tipsSave;
  actions.append(reset,save);card.append(actions);
}
async function tipsApi(azione,extra={}){
  const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione,...extra})});
  if(j.conflict===true)return j;
  const value=recoveryMode?j.minutes:j.cents;
  if(!j.ok||!Number.isInteger(value)||value<0||value>1000000||!Number.isInteger(j.revision)||j.revision<0)throw Error(j.errore||"Contatore non disponibile.");
  return {value,revision:j.revision};
}
function tipsOpen(recovery=false,fromUtilities=false){
  if(profileClosing||!recoveryAllowed()||tipsBusy&&tipsReady)return;
  if(tipsBusy){++tipsEpoch;tipsBusy=false;}
  recoveryMode=recovery===true;
  recoveryFromUtilities=recoveryMode&&fromUtilities;
  if(!recoveryFromUtilities)profileRemember();
  profMemberPage="tips";$("profile-panel").classList.add("prof-subview");$("profile-title").textContent=recoveryMode?"Ore da recuperare":"Mance in sospeso";profBookingVisibility();
  if(!recoveryFromUtilities)profileArrive(false);
  void tipsLoad();
}
async function tipsLoad(){
  if(tipsBusy)return;const epoch=++tipsEpoch;tipsReady=false;tipsBusy=true;tipsConflict=false;tipsMessage="Caricamento del saldo…";tipsRender();
  try{const j=await tipsApi(recoveryMode?"recupero_read":"mance_read");if(epoch!==tipsEpoch)return;tipsSaved=tipsDraft=j.value;tipsRev=j.revision;tipsReady=true;tipsMessage="";}
  catch(e){if(epoch===tipsEpoch)tipsMessage=e.message;}
  finally{if(epoch===tipsEpoch){tipsBusy=false;tipsRender();}}
}
async function tipsSave(){
  if(tipsBusy||!tipsReady||tipsConflict||tipsSaved===tipsDraft)return;
  tipsBusy=true;tipsMessage="Salvataggio…";tipsRender();
  try{
    const j=await tipsApi(recoveryMode?"recupero_save":"mance_save",{[recoveryMode?"minutes":"cents"]:tipsDraft,revision:tipsRev});
    if(j.conflict){tipsConflict=true;tipsMessage="Saldo modificato su un altro dispositivo. Ricarica prima di modificare.";return;}
    tipsSaved=tipsDraft=j.value;tipsRev=j.revision;tipsMessage="Saldo salvato e sincronizzato.";toast(recoveryMode?"Ore aggiornate":"Mance aggiornate","ok");
  }catch(e){tipsMessage=e.message+" Riprova a salvare.";}
  finally{tipsBusy=false;tipsRender();}
}
async function tipsBack(){
  if(tipsBusy&&tipsReady)return;
  if(tipsReady&&tipsSaved!==tipsDraft&&!await nativeConfirm("Il saldo non salvato verrà scartato.",{title:"Scartare le modifiche?",danger:true,ok:"Scarta"}))return;
  ++tipsEpoch;tipsBusy=false;
  if(recoveryFromUtilities){chiudiProfilo();return;}
  profMemberPage="home";profMenuOpen();profileArrive(true);
}
function profOpenBookings(){
  if(profileClosing||ospite()||senzaIdentita())return;
  profileRemember();profMemberPage="bookings";$("profile-panel").classList.add("prof-subview");
  $("profile-title").textContent="Le mie prenotazioni";profBookingVisibility();
  profRenderBookings();profileArrive(false);
}
function profRenderBookings(){
  if(profMemberPage!=="bookings"||ospite()||senzaIdentita()||profileClosing||!$("profile-panel").classList.contains("aperta"))return;
  const view=$("prof-bookings-view"), today=giornoRoma(),next=bookingV2()?S.prenotazioni:null;
  const signature=JSON.stringify([localIdentity,S.pronto,S.errore,S.settimana,today,S.slot,S.orari,next?.settimana,next?.aperte,next?.miei,next?.orari]);
  if(view.dataset.signature===signature&&view.childElementCount)return;
  view.dataset.signature=signature;view.replaceChildren();
  if(!S.pronto||!settimanaValida(S.settimana)){
    const card=profMake("div","prof-member-card");card.append(profMake("p","prof-note",S.errore?"Prenotazioni non disponibili.":"Caricamento delle prenotazioni…"));view.append(card);return;
  }
  function cardWeek(label,week,keys,orari){
    const card=profMake("div","prof-member-card");view.append(card);
    card.append(profMake("h3","",label),profMake("p","prof-note",periodoSettimana(week)));
    const grid=profMake("div","profile-stat-grid");
    for(const [suffix,caption,svg] of [["M","Mattine",SVG_SOLE],["P","Pomeriggi",SVG_TRAMONTO]]){
      const stat=profMake("div","profile-stat"),ico=profMake("span","prof-stat-icon");ico.innerHTML=svg;ico.style.color="var(--brand)";
      stat.append(ico,profMake("strong","",keys.filter(k=>k.endsWith(suffix)).length),profMake("small","",caption));grid.append(stat);
    }
    card.append(grid);
    if(!keys.length)card.append(profMake("p","prof-note","Non hai prenotazioni per questa settimana."));
    for(const k of keys.slice().sort((a,b)=>ordine(a)-ordine(b))){
      const d=Number(k[0]),morning=k.endsWith("M"),date=spostaData(week,d),time=bookingTimeLabel(k,localIdentity,orari);
      const row=profMake("div","prof-row booking-row"+(date<today?" booking-past":"")),ico=profMake("span","prof-stat-icon");ico.innerHTML=morning?SVG_SOLE:SVG_TRAMONTO;ico.style.color="var(--brand)";
      const copy=profMake("div","booking-copy");copy.append(profMake("strong","",GIORNI[d]+" "+dataIT(date).slice(0,5)),profMake("small","",(morning?"Mattina":"Pomeriggio")+(time?" · "+time:"")));
      row.append(ico,copy);
      if(date===today)row.append(profMake("small","booking-today","Oggi"));
      else if(date===spostaData(today,1))row.append(profMake("small","prof-note","Domani"));
      else if(date<today)row.append(profMake("small","prof-note","Trascorso"));
      card.append(row);
    }
  }
  cardWeek("Settimana attiva",S.settimana,bookingKeys().filter(k=>S.slot[k]?.includes(localIdentity)),S.orari||{});
  if(next&&(next.aperte||next.miei?.length))cardWeek("Prossima settimana",next.settimana,next.miei||[],next.orari||{});
  view.append(profMake("p","prof-note","Sono mostrati solo i turni salvati, non le modifiche ancora da confermare."));
}
function profMemberLink(label,ico,onClick,detail=""){
  const b=profMake("button","prof-link");b.type="button";if(detail){const icon=profMake("span","prof-menu-icon");icon.innerHTML=ico;const copy=profMake("span","prof-menu-copy");copy.append(profMake("strong","",label),profMake("small","",detail));const arrow=profMake("span","prof-menu-chevron");arrow.innerHTML=profChevron;b.append(icon,copy,arrow);}else b.innerHTML=ico+'<span>'+esc(label)+'</span>'+profChevron;b.onclick=onClick;return b;
}
// The weekly schedule keeps today's elapsed entries visible. Filter by Rome local start time only for the next-service card.
const profRomeClock=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function profNowKey(now=new Date()){
  const p=Object.fromEntries(profRomeClock.formatToParts(now).map(x=>[x.type,x.value]));
  return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute;
}
function profNextService(nome,fallback=null,now=new Date(),services=S.servizi,ready=S.serviziDisponibili){
  const current=profNowKey(now);
  const candidates=ready&&Array.isArray(services)?services.filter(x=>Array.isArray(x.volontari)&&x.volontari.includes(nome)):(fallback?[fallback]:[]);
  return candidates.filter(x=>x&&/^\d{4}-\d{2}-\d{2}$/.test(x.data)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x.ora)&&(x.data+"T"+x.ora)>current).sort((a,b)=>(a.data+a.ora).localeCompare(b.data+b.ora))[0]||null;
}
function profNextCard(service){
  const next=profMake("div","prof-next"+(service?"":" prof-next-empty"));next.setAttribute("data-prof-next","");
  const ico=profMake("span","prof-next-icon");ico.innerHTML=srvIcon;
  const copy=profMake("div","prof-next-copy");
  copy.append(profMake("span","prof-next-label","Prossimo servizio"));
  let label="Nessun servizio in programma";
  if(service){
    const today=giornoRoma(),tomorrow=spostaData(today,1);
    const date=new Intl.DateTimeFormat("it-IT",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(service.data+"T12:00:00Z"));
    label=service.data===today?"Oggi":service.data===tomorrow?"Domani, "+date.split(" ").slice(1).join(" "):date.charAt(0).toUpperCase()+date.slice(1);
  }
  copy.append(profMake("strong","prof-next-date",label));next.append(ico,copy);
  if(service)next.append(profMake("span","prof-next-time",service.ora));
  return next;
}
function profRefreshNext(){
  if(profileClosing||!$("profile-panel").classList.contains("aperta")||ospite())return;
  const old=$("prof-content").querySelector("[data-prof-next]");if(!old)return;
  const name=profMemberPage==="detail"?profMemberName:localIdentity,p=profMemberCache?.profili.find(x=>x.nome===name);
  const next=profNextCard(profNextService(name,p?.prossimo));
  if(old.textContent!==next.textContent)old.replaceWith(next);
}
function profMemberStats(p,card){
  const grid=profMake("div","profile-stat-grid");
  for(const [v,label,ico,c] of [[p.totale,"Servizi totali",srvIcon,"var(--service-ink)"],[p.mese,"Questo mese",profCalIcon,"var(--brand)"]]){
    const stat=profMake("div","profile-stat"),icon=profMake("span","prof-stat-icon");icon.style.color=c;icon.innerHTML=ico;stat.append(icon,profMake("strong","",Number(v)||0),profMake("small","",label));grid.append(stat);
  }card.append(profNextCard(profNextService(p.nome,p.prossimo)));
  card.append(grid);
  card.append(profMake("h3","","Attività mensile"));
  const chart=profMake("div","prof-chart"),months=[],now=giornoRoma().slice(0,7),d=new Date(now+"-01T12:00:00Z");
  for(let i=5;i>=0;i--){const a=new Date(d);a.setUTCMonth(d.getUTCMonth()-i);const k=a.toISOString().slice(0,7);months.push([k,Number(p.mesi?.[k])||0]);}
  const max=Math.max(1,...months.map(x=>x[1]));for(const [m,v] of months){const c=profMake("div","prof-chart-col"),bar=profMake("i");bar.style.height=Math.max(3,64*v/max)+"px";if(!v)bar.style.background="var(--line)";c.append(profMake("span","",v),bar,profMake("span","",new Intl.DateTimeFormat("it-IT",{month:"short",timeZone:"UTC"}).format(new Date(m+"-01T12:00:00Z"))));chart.append(c);}card.append(chart);
}

/* Career: purely cosmetic, deterministic from archived service statistics.
   No XP from bookings, no client writes to the activity archive. */
const CAREER_RANKS=[[1,"Recluta del Sacro Giubbotto","common"],[5,"Novizio della Sede","common"],[10,"Scudiero del Lampeggiante","common"],[15,"Custode delle Chiavi","rare"],[20,"Operatore del Sacro Telo","rare"],[25,"Cavaliere della Spinale","rare"],[30,"Gran Cerimoniere del Citofono","rare"],[35,"Custode della Sacra Barella","epic"],[40,"Tribuno dei Trasporti","epic"],[45,"Prefetto del Terzo Piano","epic"],[50,"Maresciallo del Lampeggiante","epic"],[55,"Console del Giubbotto","epic"],[60,"Arcidiacono dell’Ambulanza","legendary"],[65,"Paladino della Confederazione Immaginaria","legendary"],[70,"Gran Visir dei Trasporti","legendary"],[75,"Inquisitore Confederale","legendary"],[80,"Arconte del Sacro Telo","mythic"],[85,"Imperatore delle Rampe","mythic"],[90,"Supremo Governatore del Multiverso","mythic"],[95,"Ascendente del Soccorso Cosmico","mythic"],[100,"Sua Misericordiosità Eterna","mythic"]];
const CAREER_REWARDS=[{"key":"first","n":1,"name":"Battesimo del giubbotto","title":"Recluta operativa","rarity":"common","frame":"common","frameName":"Stemma della recluta"},{"key":"two","n":2,"name":"Tutorial completato","title":"NPC promosso a giocatore","rarity":"common"},{"key":"three","n":3,"name":"La trilogia del telo","title":"Terzo episodio","rarity":"common"},{"key":"five","n":5,"name":"Ma oggi non riposavo?","title":"Reperibile per vocazione","rarity":"common","bonus":50},{"key":"seven","n":7,"name":"Sette servizi, sette sacramenti","title":"Chierico del Giubbotto","rarity":"common"},{"key":"ten","n":10,"name":"Fast & Misericordious","title":"Pilota del Sacro Telo","rarity":"rare","frame":"rare","frameName":"Circuito ciano","bonus":100},{"key":"twelve","n":12,"name":"Il citofono colpisce ancora","title":"Evocato dalla centrale","rarity":"rare"},{"key":"fifteen","n":15,"name":"Side quest infinita","title":"Esploratore della provincia","rarity":"rare","bonus":100},{"key":"eighteen","n":18,"name":"La sede è il mio spawn point","title":"Respawn Confederale","rarity":"rare","frame":"navy","frameName":"Nastro blu notte"},{"key":"twenty","n":20,"name":"Obiettivo aggiornato","title":"Specialista delle missioni secondarie","rarity":"rare","bonus":150},{"key":"twentyfive","n":25,"name":"Il giubbotto è la mia skin","title":"NPC della sede","rarity":"epic","frame":"epic","frameName":"Aura ametista","bonus":150},{"key":"thirty","n":30,"name":"L’espansione non richiesta","title":"Protagonista del DLC","rarity":"epic","bonus":200},{"key":"thirtyfive","n":35,"name":"Il telo ha scelto te","title":"Prescelto del Sacro Telo","rarity":"epic","frame":"teal","frameName":"Sigillo smeraldo"},{"key":"forty","n":40,"name":"La confederazione chiama","title":"Ministro delle convocazioni","rarity":"epic","bonus":200},{"key":"fortyfive","n":45,"name":"Quest log sovraccarico","title":"Archivista delle missioni","rarity":"epic"},{"key":"fifty","n":50,"name":"Non era previsto dal progetto","title":"Sopravvissuto Confederale","rarity":"legendary","frame":"legendary","frameName":"Alloro dorato","bonus":300},{"key":"fiftyfive","n":55,"name":"Patch notes: ancora servizi","title":"Veterano della versione stabile","rarity":"legendary"},{"key":"sixty","n":60,"name":"Dark Souls: il terzo piano","title":"Signore delle Scale (onorario)","rarity":"legendary","frame":"ember","frameName":"Brace del terzo piano","bonus":200},{"key":"sixtyfive","n":65,"name":"Il Sacro Telo II","title":"Custode della reliquia","rarity":"legendary"},{"key":"seventy","n":70,"name":"Il Gran Consiglio immaginario","title":"Gran Cerimoniere","rarity":"legendary","bonus":250},{"key":"seventyfive","n":75,"name":"Boss finale della burocrazia","title":"Distruttore di moduli","rarity":"legendary","frame":"royal","frameName":"Corona confederale","bonus":300},{"key":"eighty","n":80,"name":"Platino misericordioso","title":"Collezionista di missioni","rarity":"mythic","bonus":250},{"key":"ninety","n":90,"name":"L’ambulanza del destino","title":"Arconte del Multiverso","rarity":"mythic","frame":"cosmic","frameName":"Eclissi cosmica","bonus":300},{"key":"hundred","n":100,"name":"Servizio Civile Prestige","title":"Dipendente non dipendente","rarity":"mythic","frame":"mythic","frameName":"Sigillo dell’eternità","bonus":500},{"key":"double","n":1,"metric":"double","name":"Il bis della misericordia","title":"Doppia convocazione","rarity":"rare"},{"key":"double3","n":3,"metric":"double","name":"Una giornata non bastava","title":"Doppio capitolo","rarity":"epic"},{"key":"morning","n":5,"metric":"morning","name":"Il carburante del volontario","title":"Caffeinomane Confederale","rarity":"rare"},{"key":"morning15","n":15,"metric":"morning","name":"Prima dell’alba (quasi)","title":"Custode della moka","rarity":"epic"},{"key":"afternoon","n":5,"metric":"afternoon","name":"Il tramonto può aspettare","title":"Cavaliere del pomeriggio","rarity":"rare"},{"key":"afternoon15","n":15,"metric":"afternoon","name":"Sole al tramonto, giubbotto acceso","title":"Araldo del crepuscolo","rarity":"epic"},{"key":"months1","n":1,"metric":"months","name":"Il primo capitolo","title":"Prologo completato","rarity":"common"},{"key":"months","n":3,"metric":"months","name":"Presenza scenica","title":"Entità persistente","rarity":"epic"},{"key":"months6","n":6,"metric":"months","name":"Mezza stagione","title":"Veterano di metà campagna","rarity":"legendary"},{"key":"months9","n":9,"metric":"months","name":"La saga continua","title":"Custode delle nove lune","rarity":"legendary"},{"key":"months12","n":12,"metric":"months","name":"Titoli di coda","title":"Leggenda della stagione","rarity":"mythic"},{"key":"days5","n":5,"metric":"days","name":"Calendario delle side quest","title":"Esploratore del calendario","rarity":"common"},{"key":"days20","n":20,"metric":"days","name":"Missioni su più fronti","title":"Cartografo delle convocazioni","rarity":"rare"},{"key":"days40","n":40,"metric":"days","name":"La saga del giubbotto","title":"Cronista della Misericordia","rarity":"epic"},{"key":"lv10","n":10,"metric":"level","name":"Prima promozione immaginaria","title":"Scudiero certificato da nessuno","rarity":"rare"},{"key":"lv30","n":30,"metric":"level","name":"Il preferito del Governatore","title":"Consigliere del Sacro Lampeggiante","rarity":"epic"},{"key":"lv50","n":50,"metric":"level","name":"Metà della leggenda","title":"Eroe della campagna","rarity":"legendary"},{"key":"lv75","n":75,"metric":"level","name":"Il concilio segreto","title":"Membro del conclave immaginario","rarity":"legendary"},{"key":"lv100","n":100,"metric":"level","name":"Misericordia New Game+","title":"Leggenda senza fine","rarity":"mythic"}];
const CAREER_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l8 4v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM12 7l1.5 3 3.5.5-2.5 2.5.6 3.5L12 15l-3.1 1.5.6-3.5L7 10.5l3.5-.5z"/></svg>';
const CAREER_LOCK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
const careerNum=n=>Number(n).toLocaleString("it-IT");
function careerStats(p){
  const total=Math.max(0,Math.floor(Number(p?.totale)||0)),history=Array.isArray(p?.storico)?p.storico:[],days=new Map();
  let morning=0,afternoon=0;for(const e of history){if(!e?.data)continue;days.set(e.data,(days.get(e.data)||0)+1);if(/^([01]\d|2[0-3]):[0-5]\d$/.test(e.ora||"")){if(e.ora<"13:00")morning++;else afternoon++;}}
  const double=[...days.values()].filter(n=>n>=2).length,months=new Set(history.map(e=>e.data?.slice(0,7)).filter(Boolean)).size;
  const bonus=CAREER_REWARDS.filter(r=>!r.metric&&total>=r.n).reduce((a,r)=>a+(r.bonus||0),0);
  const xp=total*100+bonus;
  const threshold=lv=>Math.round(11500*Math.pow((lv-1)/99,.92)/10)*10;
  let level=1;while(level<100&&xp>=threshold(level+1))level++;
  const base=threshold(level),next=threshold(Math.min(100,level+1));
  const rank=[...CAREER_RANKS].reverse().find(r=>level>=r[0])||CAREER_RANKS[0];
  const metrics={total,double,morning,afternoon,months,days:days.size,level};
  const rewards=CAREER_REWARDS.map(r=>({...r,value:metrics[r.metric||"total"],unlocked:metrics[r.metric||"total"]>=r.n}));
  return {total,xp,level,base,next,progress:level===100?100:Math.max(0,Math.min(100,100*(xp-base)/(next-base))),rank,rewards};
}
const careerKey=()=> "turni-career-v1:"+localIdentity;

const CAREER_THEMES=[{"id":"cyber","level":3,"name":"Night City 2077","desc":"Neon giallo, ciano elettrico e grafite","bg":"#0d0e17","card":"#1c2030","brand":"#fcee09","accent":"#00e5ff","muted":"#9ba6be","line":"#373c54","a":"#242a40","b":"#135067","ink":"#f4f4fa"},{"id":"palermo","level":8,"name":"Rosanero","desc":"Palermo, rosa e nero","bg":"#151017","card":"#251b26","brand":"#f2a4c7","accent":"#f7c4da","muted":"#c5adbf","line":"#48303e","a":"#a74070","b":"#af4c7b","ink":"#f4f4fa"},{"id":"mise","level":12,"name":"Misericordia Heritage","desc":"Blu confederale e oro intenso","bg":"#08192e","card":"#112c46","brand":"#57c8ff","accent":"#ffd60a","muted":"#a7bfd5","line":"#284964","a":"#07538d","b":"#086da5","ink":"#f4f4fa"},{"id":"mono","level":18,"name":"Monochrome","desc":"Grafite, bianco e argento","bg":"#101010","card":"#202020","brand":"#dedede","accent":"#ffffff","muted":"#b0b0b0","line":"#3e3e3e","a":"#414141","b":"#555555","ink":"#f4f4fa"},{"id":"vapor","level":25,"name":"Vaporwave 1989","desc":"Rosa neon e viola sintetico","bg":"#150f2e","card":"#241c43","brand":"#f79bd8","accent":"#76e5ec","muted":"#c3b4e1","line":"#483666","a":"#7441aa","b":"#a23987","ink":"#f4f4fa"},{"id":"terminal","level":32,"name":"Terminal 1984","desc":"Fosforo verde e nero","bg":"#07130c","card":"#10241a","brand":"#70ef9b","accent":"#b8ffbd","muted":"#a0bea8","line":"#254b33","a":"#176238","b":"#1b7542","ink":"#f4f4fa"},{"id":"blood","level":40,"name":"Crimson Oath","desc":"Rosso cupo e ambra","bg":"#1a0b11","card":"#30151d","brand":"#ff8792","accent":"#ffca78","muted":"#d1a5ac","line":"#572a36","a":"#91243d","b":"#a53149","ink":"#f4f4fa"},{"id":"arctic","level":50,"name":"Arctic Rescue","desc":"Blu ghiaccio e petrolio","bg":"#071d27","card":"#12313d","brand":"#a4e8ff","accent":"#e1fbff","muted":"#b0cbd2","line":"#30535f","a":"#176780","b":"#237994","ink":"#f4f4fa"},{"id":"sunset","level":60,"name":"Sunset Protocol","desc":"Arancio, rame e notte","bg":"#21130e","card":"#36211a","brand":"#ffbd83","accent":"#ffe0a6","muted":"#d1b3a5","line":"#583d31","a":"#925026","b":"#a9552b","ink":"#f4f4fa"},{"id":"abyss","level":70,"name":"Abyssal Order","desc":"Viola profondo e cristallo","bg":"#110c25","card":"#221a3e","brand":"#c1a8ff","accent":"#91b7ff","muted":"#bdb0d8","line":"#40345d","a":"#583bb1","b":"#7247b3","ink":"#f4f4fa"},{"id":"gold","level":80,"name":"Confederale Prestige","desc":"Oro antico e ossidiana","bg":"#17140b","card":"#2b2414","brand":"#f6d575","accent":"#fff0ab","muted":"#c9bd9a","line":"#514528","a":"#79601e","b":"#866822","ink":"#f4f4fa"},{"id":"void","level":90,"name":"Evento di Estinzione","desc":"Fucsia cosmico e blu elettrico","bg":"#09091d","card":"#1b1637","brand":"#e8a4ff","accent":"#76b5ff","muted":"#bcb2da","line":"#42375f","a":"#6939a3","b":"#434eac","ink":"#f4f4fa"},{"id":"eternal","level":100,"name":"Misericordia ∞","desc":"Oro, perla e blu reale","bg":"#0d1828","card":"#1c3049","brand":"#ffe6a1","accent":"#b5deff","muted":"#b9c9de","line":"#43536e","a":"#725b29","b":"#47567c","ink":"#f4f4fa"}];
const CAREER_AVATAR_FALLBACK=[{"id":"initial","name":"Iniziale","level":1,"file":null},{"id":"shield","name":"Scudiero","level":1,"file":"shield.png"},{"id":"ambulance","name":"Ambulanza pixel","level":5,"file":"ambulance.png"},{"id":"robot","name":"Operatore 2077","level":3,"file":"robot.png"},{"id":"crown","name":"Gran Visir","level":50,"file":"crown.png"}];
let careerAvatars=CAREER_AVATAR_FALLBACK,careerAvatarLoading=null,careerAvatarLoaded=false,careerAvatarFetchedAt=0;
const MONOGRAM_LEVELS=[1,1,1,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,17,19,21,23,25,28,30,33,36,40,45,50,55,60,65,75,90,100];
// Stable palette IDs are stored with the initials in AvatarVolontari.
const monogramColors=[
 ["Oceano","#0369a1"],["Bosco","#047857"],["Viola","#6d28d9"],["Grafite","#384256"],
 ["Lampone","#be185d"],["Rame","#b45309"],["Indaco","#4338ca"],["Laguna","#0e7490"],
 ["Fragola","#be123c"],["Salvia","#53734c"],["Cobalto","#1d4ed8"],["Prugna","#86198f"],
 ["Pesca","#fec7a7"],["Menta","#86efce"],["Lavanda","#c4b5fd"],["Cielo","#9ddcff"],
 ["Rosa","#f9a8d4"],["Limone","#fde68a"],["Petrolio","#134e4a"],["Bordeaux","#761b39"],
 ["Mezzanotte","#172554"],["Melanzana","#4c1d69"],["Caffè","#633b30"],["Ardesia","#273944"],
 ["Corallo","#ff8579"],["Turchese","#29dbc5"],["Mango","#ffb33a"],["Lilla","#dc9cff"],
 ["Lime","#b6ee42"],["Ghiaccio","#c6f4ff"],["Fluo","#63ff9c"],["Orchidea","#ff80d5"],
 ["Perla","#f6f1e7"],["Ossidiana","#101014"],["Argento","#cbd5e1"],["Oro","#ffcf40"]
].map(([name,bg],i)=>({name,bg,level:MONOGRAM_LEVELS[i],ink:(i>=12&&i<18||i>=24&&i!==33)?"#101828":"#fff"}));
function monogramFrom(id){
 if(typeof id!=="string")return null;
 const match=/^mono:(0|[1-9][0-9]?):([A-ZÀ-ÖØ-Þ]{1,2})$/.exec(id);
 if(!match||match[0]!==id)return null;
 const color=monogramColors[Number(match[1])];
 return color?{...color,id,index:Number(match[1]),letters:match[2]}:null;
}
let customTab="letters",customDraft=null;
function openCustomize(){
 const saved=monogramFrom(careerPrefs().avatar);
 customDraft={letters:saved?.letters||"",index:saved?.index||0};
 customTab="letters";profMemberPageSet("custom");
}
function renderMonogram(c,card){
 const draft=customDraft,initial=localIdentity[0].toUpperCase();
 const intro=profMake("div","mono-intro"),preview=profMake("span","mono-preview");
 const label=profMake("label","mono-label","Sigla"),field=profMake("input","mono-input");
 field.placeholder=initial;field.value=draft.letters;field.maxLength=2;field.autocapitalize="characters";field.autocomplete="off";field.spellcheck=false;
 label.append(field,profMake("small","","Una o due lettere"));
 intro.append(preview,label);
 const status=profMake("span","mono-status"),grid=profMake("div","mono-grid");
 const save=profMake("button","mono-save"),reset=profMake("button","mono-reset","Ripristina iniziale");
 save.type=reset.type="button";status.setAttribute("role","status");
 const busy=sharedAvatarBusy||sharedFrameBusy;
 field.disabled=busy;
 const current=careerPrefs().avatar||"initial";
 reset.disabled=busy||current==="initial";
 reset.onclick=()=>{customDraft={letters:"",index:0};saveSharedAvatar(careerAvatars[0],c);};
 function update(){
  const color=monogramColors[draft.index],letters=draft.letters||initial;
  const id="mono:"+draft.index+":"+letters,valid=monogramFrom(id);
  preview.style.background=color.bg;preview.style.color=color.ink;preview.textContent=valid?letters:"?";
  preview.dataset.careerFrame=sharedFrameFor(localIdentity);
  field.setAttribute("aria-invalid",String(!valid));
  status.textContent=valid?color.name+" · Livello "+c.level:"Usa solo lettere, senza spazi o numeri.";
  save.disabled=busy||!valid||id===current||color.level>c.level;
  save.textContent=busy?"Salvataggio…":id===current?"Sigla in uso":"Usa questa sigla";
  save.onclick=()=>{if(valid&&!save.disabled)saveSharedAvatar(valid,c);};
  Array.from(grid.children).forEach((b,i)=>b.setAttribute("aria-pressed",String(draft.index===i)));
 }
 field.oninput=()=>{draft.letters=field.value.normalize("NFC").toUpperCase();update();};
 field.onblur=()=>{if(draft.letters.length<=2)field.value=draft.letters;};
 field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();save.click();}};
 monogramColors.forEach((color,i)=>{
  const b=profMake("button","mono-choice"),dot=profMake("span","mono-dot");
  b.type="button";b.disabled=busy||c.level<color.level;
  b.title=color.name+" · Livello "+color.level;b.setAttribute("aria-label",b.title);
  dot.style.background=color.bg;dot.style.color=color.ink;
  if(c.level<color.level)dot.innerHTML=CAREER_LOCK;
  b.append(dot,profMake("small","",c.level<color.level?"Lv "+color.level:color.name));
  b.onclick=()=>{draft.index=i;update();};grid.append(b);
 });
 card.append(intro,status,save,grid,reset,profMake("p","prof-note","La sigla sostituisce l’immagine anche nei turni. Il nome del profilo resta invariato."));
 update();
}

function careerAvatarURL(a){return a?.file?new URL("avatars/"+a.file,location.href).href:"";}
function careerAvatarPaint(el,a,letter){el.replaceChildren();
  if(a?.letters){
    el.dataset.mono=a.letters.length;el.style.setProperty("--mono-bg",a.bg);el.style.setProperty("--mono-ink",a.ink);
    el.textContent=a.letters;return;
  }
  delete el.dataset.mono;el.style.removeProperty("--mono-bg");el.style.removeProperty("--mono-ink");
  if(!a?.file){el.textContent=letter;return;}const img=document.createElement("img");img.className="career-avatar-image";img.alt="";img.src=careerAvatarURL(a);img.onerror=()=>{if(img.isConnected){el.replaceChildren();el.textContent=letter;}};el.append(img);}
function careerAvatarCatalog(){
  if(careerAvatarLoaded&&Date.now()-careerAvatarFetchedAt<60000)return Promise.resolve(careerAvatars);
  if(careerAvatarLoading)return careerAvatarLoading;
  careerAvatarLoading=fetch(new URL("avatars/catalog.json",location.href),{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("catalog");return r.json();}).then(j=>{
    if(!Array.isArray(j.avatars))throw Error("catalog");
    const seen=new Set(["initial","__proto__","constructor","prototype"]);const valid=j.avatars.filter(a=>{
      if(!a||typeof a.id!=="string"||!/^[a-z0-9_-]{1,48}$/.test(a.id)||seen.has(a.id)||typeof a.name!=="string"||!a.name.trim()||a.name.length>60||!Number.isInteger(a.level)||a.level<1||a.level>100||typeof a.file!=="string"||!/^[a-zA-Z0-9_-]+\.png$/i.test(a.file))return false;
      seen.add(a.id);return true;
    });if(valid.length!==j.avatars.length)throw Error("Invalid avatar catalog");careerAvatars=[CAREER_AVATAR_FALLBACK[0],...valid];careerAvatarLoaded=true;careerAvatarFetchedAt=Date.now();return careerAvatars;
  }).catch(()=>{careerAvatarFetchedAt=Date.now();return careerAvatars;}).finally(()=>{careerAvatarLoading=null;});return careerAvatarLoading;
}
function careerThemeApply(){
  const root=document.documentElement,prefs=(!localIdentity||localIdentity==="guest")?{}:careerPrefs(),lv=Number(prefs.lastLevel)||1;
  const theme=CAREER_THEMES.find(t=>t.id===prefs.theme&&lv>=t.level),profile=CAREER_THEMES.find(t=>t.id===prefs.profileColor&&lv>=t.level);
  const previousTheme=root.dataset.careerTheme,previousMode=root.dataset.tema;
  root.dataset.careerTheme=theme?.id||"";
  $("profile-panel").dataset.profileColor=profile?.id||"";
  if(theme){root.dataset.tema="dark";$("settings-dark").checked=true;}
  else{let mode="dark";try{mode=localStorage.getItem("turni-tema")==="light"?"light":"dark";}catch(e){}root.dataset.tema=mode;$("settings-dark").checked=mode==="dark";}
  $("settings-theme-detail").textContent=theme?theme.name+" attivo. Disattiva per tornare a Classico chiaro.":"Usa il tema scuro.";
  if(previousTheme!==root.dataset.careerTheme||previousMode!==root.dataset.tema)syncThemeChrome();
}
function careerRefreshAppearance(c){
  const prefs=careerPrefs();
  if(prefs.lastLevel!==c.level)try{localStorage.setItem(careerKey(),JSON.stringify({...prefs,lastLevel:c.level}));}catch(e){}
  careerThemeApply();careerPaintOwnAvatar();
}
function careerPaintOwnAvatar(){
  const prefs=(!localIdentity||localIdentity==="guest")?{}:careerPrefs(),lv=Number(prefs.lastLevel)||1,a=monogramFrom(prefs.avatar)||careerAvatars.find(x=>x.id===prefs.avatar&&x.level<=lv);
  const letter=ospite()?"–":localIdentity?.[0]||"?";
  for(const el of [$("profile-avatar"),$("u4-nav-avatar"),$("header-profile").querySelector(".id-avatar"),$("min-profile").querySelector(".id-avatar")]){careerAvatarPaint(el,a,letter);el.dataset.careerFrame=ospite()?"":sharedFrameFor(localIdentity);}
}
let sharedAvatarBusy=false,sharedAvatarSavedUntil=0,sharedFrameBusy=false,sharedFrameSavedUntil=0;
async function saveSharedFrame(key,c){
  if(sharedAvatarBusy||sharedFrameBusy||ospite()||(key&&!c.rewards.some(r=>r.key===key&&r.frame&&r.unlocked)))return;
  return saveCosmeticOptimistic("frame",key,c);
}
async function saveCosmeticOptimistic(field,value,c){
  const actor=localIdentity,token=authToken,isFrame=field==="frame";
  if(isFrame)sharedFrameBusy=true;else sharedAvatarBusy=true;
  const pending={actor,field,value,level:c.level};
  cosmeticPending_=pending;
  const paint=()=>{careerPaintOwnAvatar();if(S.pronto)disegnaTutto();if(["career","custom"].includes(profMemberPage))profMemberRender();};
  let failed=null;
  try{
    paint();
    const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:isFrame?"avatar_frame_save":"avatar_save",[field]:value})});
    if(!j.ok||j[field]!==value)throw Error(j.errore||"Preferenza non salvata.");
    if(localIdentity!==actor||authToken!==token)return;
    cosmeticPending_=null;
    if(isFrame){sharedFrameSavedUntil=Date.now()+25000;S.avatarFrames={...(S.avatarFrames||{}),...(j.avatarFrames||{}),[actor]:value};}
    else{sharedAvatarSavedUntil=Date.now()+25000;S.avatars={...(S.avatars||{}),...(j.avatars||{}),[actor]:value};}
    careerSave({...careerStoredPrefs(),[field]:value,lastLevel:c.level});
    toast(isFrame?"Cornice sincronizzata":"Avatar sincronizzato","ok");
  }catch(e){failed=e;if(localIdentity===actor&&authToken===token)toast(e.message,"err");}
  finally{
    if(cosmeticPending_===pending)cosmeticPending_=null;
    if(isFrame)sharedFrameBusy=false;else sharedAvatarBusy=false;
    if(localIdentity===actor&&authToken===token){paint();if(failed?.netKind)pollQueued=true;}
  }
}
function syncSharedOwnAvatar(){
  if(!localIdentity||ospite()||!S.avatarsReady||sharedAvatarBusy||Date.now()<sharedAvatarSavedUntil)return;
  // Preserve old local selection until the user explicitly publishes it.
  if(!Object.prototype.hasOwnProperty.call(S.avatars,localIdentity))return;
  const id=S.avatars[localIdentity],p=careerPrefs();
  if(p.avatar!==id){careerSave({...p,avatar:id});careerPaintOwnAvatar();}
}
async function saveSharedAvatar(a,c){
  if(sharedAvatarBusy||sharedFrameBusy||c.level<a.level||ospite())return;
  return saveCosmeticOptimistic("avatar",a.id,c);
}
function careerAppearanceRender(c,card,part="all"){
  const prefs=careerPrefs(),save=(k,val)=>{if(careerSave({...careerPrefs(),[k]:val,lastLevel:c.level})){careerThemeApply();careerPaintOwnAvatar();profMemberRender();}};
  if(part!=="images"){
  card.append(profMake("h3","","Temi dell’app"),profMake("p","prof-note","Sblocca le palette con i livelli. Il tema classico segue la modalità chiara o scura."));
  const grid=profMake("div","career-theme-grid");
  let light=false;
  try{light=localStorage.getItem("turni-tema")==="light";}catch(e){}
  const festive=document.documentElement.dataset.xmas==="1";
  const classic={id:"",name:"Classico",level:1,
    bg:festive?(light?"#fff0eb":"#291016"):(light?"#f3f6fb":"#0b1422"),
    card:festive?(light?"#fffaf6":"#3b1921"):(light?"#fff":"#152438"),
    brand:festive?(light?"#a21c32":"#ffa8aa"):(light?"#075da9":"#8dceff"),
    accent:festive?"#ffe09b":"#ffda64"};
  const current=CAREER_THEMES.find(t=>t.id===prefs.theme&&c.level>=t.level)||classic;
  for(const t of [classic,...CAREER_THEMES]){
    const b=profMake("button","career-theme-card"),preview=profMake("span","career-theme-preview"),caption=profMake("span","career-theme-copy"),locked=c.level<t.level;
    b.type="button";b.disabled=locked;b.setAttribute("aria-pressed",String(current===t));
    preview.setAttribute("aria-hidden","true");
    const start=t.id?"color-mix(in srgb,"+t.bg+" 67%,"+t.a+")":festive?"#571528":"#10294a";
    const end=t.id?"color-mix(in srgb,"+t.card+" 52%,"+t.b+")":festive?"#92273d":"#1e5590";
    preview.style.background=t.bg;
    const mock=profMake("span","career-theme-mock");
    mock.style.background="linear-gradient(110deg,"+start+","+end+")";
    for(let i=0;i<7;i++){
      const day=profMake("i","");
      if(i===2)day.style.background=t.accent;
      mock.append(day);
    }
    const bars=profMake("span","career-theme-bars");
    bars.style.background=t.card;
    bars.style.color=t.brand;
    preview.append(mock,bars);
    const status=locked?"Livello "+t.level+" · Bloccato":current===t?"In uso":"Disponibile";
    caption.append(profMake("strong","",t.name),profMake("small","",status));
    b.append(preview,caption);b.onclick=()=>save("theme",t.id);grid.append(b);
  }card.append(grid,profMake("h3","","Colore profilo"));
  const colors=profMake("div","career-theme-grid");
  for(const t of [classic,...CAREER_THEMES]){
    const b=profMake("button","career-color-card"),dot=profMake("span","career-color-dot");dot.style.background="linear-gradient(135deg,"+t.brand+","+t.accent+")";b.type="button";b.disabled=c.level<t.level;b.setAttribute("aria-pressed",String((prefs.profileColor||"")===t.id&&!b.disabled));b.append(dot,profMake("span","",t.name),profMake("small","","LVL "+t.level));b.onclick=()=>save("profileColor",t.id);colors.append(b);
  }card.append(colors);if(part==="themes")return;
  }
  card.append(profMake("h3","","Avatar"),profMake("p","prof-note","Gli avatar equipaggiati sono visibili anche nei turni e si sincronizzano tra dispositivi."));
  const ag=profMake("div","career-avatar-grid");for(const a of careerAvatars){
    const b=profMake("button","career-avatar-card"),ico=profMake("span","career-avatar-preview");b.type="button";b.disabled=c.level<a.level||sharedAvatarBusy;b.setAttribute("aria-pressed",String((prefs.avatar||"initial")===a.id&&c.level>=a.level));careerAvatarPaint(ico,a,localIdentity[0]||"?");b.append(ico,profMake("strong","",a.name),profMake("small","","LVL "+a.level));b.onclick=()=>saveSharedAvatar(a,c);ag.append(b);
  }card.append(ag);
}

var cosmeticPending_=null;
function careerStoredPrefs(){try{return JSON.parse(localStorage.getItem(careerKey())||"{}")||{};}catch(e){return {};}}
function careerPrefs(){const p=careerStoredPrefs();if(cosmeticPending_?.actor===localIdentity)return {...p,[cosmeticPending_.field]:cosmeticPending_.value,lastLevel:cosmeticPending_.level};return p;}
function careerSave(p){try{if(cosmeticPending_?.actor===localIdentity){p={...p};const old=careerStoredPrefs(),k=cosmeticPending_.field;if(Object.prototype.hasOwnProperty.call(old,k))p[k]=old[k];else delete p[k];}localStorage.setItem(careerKey(),JSON.stringify(p));return true;}catch(e){toast("Preferenza non salvabile.","err");return false;}}
function careerEquipped(c){const prefs=careerPrefs(),title=c.rewards.find(r=>r.key===prefs.title&&r.unlocked),frame=c.rewards.find(r=>r.key===prefs.frame&&r.unlocked&&r.frame);return {title,frame,prefs};}
function careerAvatar(c){const el=$("profile-avatar"),eq=careerEquipped(c);el.dataset.careerFrame=eq.frame?.frame||"";el.title=eq.title?.title||"";careerRefreshAppearance(c);}
function careerHero(p,own,showLink=own){
  const c=careerStats(p),eq=own?careerEquipped(c):{},card=profMake("section","career-hero");card.dataset.rarity=c.rank[2];
  const head=profMake("div","career-head"),icon=profMake("span","career-emblem"),copy=profMake("div","career-copy"),level=profMake("span","career-level");icon.innerHTML=CAREER_ICON;copy.append(profMake("small","","RANGO"),profMake("strong","",c.rank[1]));level.append(profMake("small","","LVL"),profMake("b","",c.level));head.append(icon,copy,level);card.append(head);
  if(eq.title)card.append(profMake("div","career-equipped-title",eq.title.title));
  const line=profMake("div","career-xp-line");line.append(profMake("strong","",careerNum(c.xp)+" XP"),profMake("small","",c.level===100?"Livello massimo":careerNum(c.next-c.xp)+" XP al livello "+(c.level+1)));
  const meter=profMake("div","career-meter"),fill=profMake("i");meter.setAttribute("role","progressbar");meter.setAttribute("aria-label","Progresso al prossimo livello");meter.setAttribute("aria-valuenow",String(Math.round(c.progress)));meter.setAttribute("aria-valuemin","0");meter.setAttribute("aria-valuemax","100");fill.style.width=c.progress+"%";meter.append(fill);card.append(line,meter);
  if(showLink){const b=profMemberLink("Carriera e ricompense",CAREER_ICON,()=>profMemberPageSet("career"));card.append(b);}
  return card;
}
function careerCelebrate(c){
  const prefs=careerPrefs(),last=prefs.curve===3?Number(prefs.lastLevel)||0:0;if(!careerSave({...prefs,lastLevel:c.level,curve:3}))return;
  if(!last||c.level<=last)return;
  const box=profMake("div","career-levelup"),icon=profMake("span","career-levelup-emblem");icon.innerHTML=CAREER_ICON;box.setAttribute("role","status");box.append(icon,profMake("strong","","LEVEL UP"),profMake("b","","Livello "+c.level),profMake("span","",c.rank[1]));$("prof-content").prepend(box);
}
let careerTab="rewards";
function careerRender(p,view){
  const c=careerStats(p),eq=careerEquipped(c),custom=profMemberPage==="custom";if(!custom)view.append(careerHero(p,false));
  const card=profMake("section","prof-member-card career-catalog"),nav=profMake("div","prof-nav");
  const tab=custom?customTab:careerTab;
  const items=custom?[["letters","Sigla"],["images","Immagini"],["inventory","Inventario"],["themes","Temi"]]:[["rewards",profileUI4()?"Premi":"Reward"],["ranks","Ranghi"],["inventory","Inventario"],["appearance","Aspetto"]];
  for(const [key,label] of items){const b=profMake("button","",label);b.type="button";b.setAttribute("aria-pressed",String(tab===key));b.onclick=()=>{
    if(tab===key)return;
    const forward=[...nav.children].indexOf(b)>[...nav.children].indexOf(nav.querySelector('[aria-pressed="true"]'));
    if(custom)customTab=key;else careerTab=key;profMemberRender();
    if(profileUI4()){
      view.querySelector('.career-catalog .prof-nav [aria-pressed="true"]')?.focus({preventScroll:true});
      profileAnimate(forward?"profile-tab-forward":"profile-tab-backward");
    }
  };nav.append(b);}card.append(nav);
  const rarityName={common:"Comune",rare:"Raro",epic:"Epico",legendary:"Leggendario",mythic:"Mitico"};
  if(tab==="letters"){renderMonogram(c,card);
  }else if(tab==="images"||tab==="themes"||tab==="appearance"){careerAppearanceRender(c,card,custom?tab:"all");if(!careerAvatarLoading&&Date.now()-careerAvatarFetchedAt>=60000)refreshAvatarCatalog();
  }else if(tab==="ranks"){
    card.append(profMake("p","prof-note","Gerarchia parodistica · nessun valore ufficiale."));
    for(const [lv,name,rarity] of CAREER_RANKS){const row=profMake("div","career-reward"),icon=profMake("span","career-reward-icon"),copy=profMake("div","career-reward-copy");row.dataset.rarity=rarity;row.dataset.locked=String(c.level<lv);icon.innerHTML=c.level<lv?CAREER_LOCK:CAREER_ICON;copy.append(profMake("strong","",name),profMake("small","","Livello "+lv+" · "+rarityName[rarity]));row.append(icon,copy);if(c.rank[0]===lv)row.append(profMake("span","career-status","Attuale"));card.append(row);}
  }else if(tab==="inventory"){
    card.append(profMake("p","prof-note","I titoli restano locali. Le cornici avatar sono sincronizzate e visibili anche nei turni."));
    const equip=(key,value)=>{if(key==="frame"){void saveSharedFrame(value,c);return;}const prefs=careerPrefs();if(careerSave({...prefs,[key]:value})){careerAvatar(c);profMemberRender();toast("Aspetto aggiornato","ok");}};
    for(const [key,label] of [["title","Titoli"],["frame","Cornici avatar"]]){
      card.append(profMake("h3","",label));const reset=profMake("button","id-secondary","Nessuno");reset.type="button";reset.disabled=!eq.prefs[key]||(key==="frame"&&sharedFrameBusy);reset.onclick=()=>equip(key,"");card.append(reset);
      for(const r of c.rewards.filter(r=>r.unlocked&&(key==="title"||r.frame))){const b=profMake("button","career-inventory");b.type="button";b.dataset.rarity=r.rarity;b.disabled=key==="frame"&&sharedFrameBusy;b.setAttribute("aria-pressed",String(eq[key]?.key===r.key));const icon=profMake("span","career-reward-icon");if(key==="frame"){icon.classList.add("frame-preview");icon.dataset.careerFrame=r.frame;careerAvatarPaint(icon,sharedAvatarFor(localIdentity),localIdentity[0]);}else icon.innerHTML=CAREER_ICON;b.append(icon,profMake("span","",key==="title"?r.title:r.frameName||rarityName[r.rarity]),profMake("small","",eq[key]?.key===r.key?"Equipaggiato":"Equipaggia"));b.onclick=()=>equip(key,r.key);card.append(b);}
    }
  }else{
    card.append(profMake("h3","",c.rewards.filter(r=>r.unlocked).length+" / "+c.rewards.length+" ricompense"));
    for(const r of c.rewards){const row=profMake("div","career-reward"),icon=profMake("span","career-reward-icon"),copy=profMake("div","career-reward-copy");row.dataset.rarity=r.rarity;row.dataset.locked=String(!r.unlocked);icon.innerHTML=r.unlocked?CAREER_ICON:CAREER_LOCK;const unit={double:"giorni con almeno 2 servizi",morning:"servizi mattutini",afternoon:"servizi pomeridiani",months:"mesi con servizi",days:"giorni con servizi",level:"livelli"}[r.metric]||"servizi registrati";copy.append(profMake("strong","",r.name),profMake("small","",Math.min(r.value,r.n)+" / "+r.n+" "+unit),profMake("span","career-reward-title",r.title+(r.bonus?" · +"+careerNum(r.bonus)+" XP":"")+(r.frame?" · "+(r.frameName||"Cornice"):"")));const meter=profMake("div","career-reward-meter"),fill=profMake("i");fill.style.width=Math.min(100,100*r.value/r.n)+"%";meter.append(fill);copy.append(meter);row.append(icon,copy);if(r.unlocked)row.append(profMake("span","career-status","Sbloccato"));card.append(row);}
  }
  if(custom){view.append(card);return;}
  view.append(card,profMake("p","prof-note","100 XP per servizio registrato e bonus traguardi. Livello 100 a 11.500 XP; ricompense extra anche oltre il livello massimo."));
}

function profMemberRender(){
  const view=$("prof-content");
  if(!profMemberCache){profSkeleton(view.getAttribute("aria-busy")==="true");return;}
  const people=profMemberCache.profili,p=people.find(x=>x.nome===(["home","history","career","custom"].includes(profMemberPage)?localIdentity:profMemberName));
  if(!p&&["home","career","custom","history"].includes(profMemberPage)){
    view.replaceChildren();profStatus("Profilo non disponibile.",true);return;
  }
  if(profileUI4()&&profMemberPage==="home"&&p){profOverview(view,p);return;}
  view.replaceChildren();
  if(["custom","career"].includes(profMemberPage)){if(p)careerRender(p,view);return;}
  const card=profMake("div","prof-member-card");
  if(profMemberPage==="home"||profMemberPage==="detail"){
    if(!p){view.append(profMake("p","prof-note","Profilo non disponibile."));return;}
    if(profMemberPage==="detail"){const row=profMake("div","prof-row");row.append(sharedAvatarNode(p.nome),profMake("strong","",titolo(p.nome)));card.append(row);}
    if(profMemberPage==="home"){const overview=profMake("section","prof-home-overview"),career=profMake("section","prof-home-career");card.classList.add("prof-home-data");profMemberStats(p,card);overview.append(profMake("h3","","Attività di servizio"),card);career.append(profMake("h3","","Carriera"),careerHero(p,true,false));view.append(overview,career);careerCelebrate(careerStats(p));careerAvatar(careerStats(p));return;}else view.append(careerHero(p,false));
    profMemberStats(p,card);
    card.append(profMemberLink("Storico servizi",profHistoryIcon,()=>{profMemberMonth="";profMemberPageSet("detailHistory");}));
  }else if(profMemberPage==="history"||profMemberPage==="detailHistory"){
    if(!p)return;
    card.append(profMake("h3","",titolo(p.nome)));
    const select=profMake("select","prof-history-filter");select.setAttribute("aria-label","Mese");select.add(new Option("Tutti i mesi",""));for(const m of Object.keys(p.mesi||{}).sort().reverse())select.add(new Option(m.slice(5)+"/"+m.slice(0,4),m));select.value=profMemberMonth;select.onchange=()=>{profMemberMonth=select.value;profMemberRender();};card.append(select);
    if(p.saldo)card.append(profMake("p","prof-note",p.saldo+" servizi pregressi senza data (saldo iniziale)."));
    const rows=p.storico.filter(e=>!profMemberMonth||e.data.startsWith(profMemberMonth));for(const e of rows){const row=profMake("div","prof-row");const ic=profMake("span","prof-stat-icon");ic.innerHTML=srvIcon;ic.style.color="var(--service-ink)";row.append(ic,profMake("strong","",dataIT(e.data)+(e.ora?" · "+e.ora:"")));card.append(row);}if(!rows.length)card.append(profMake("p","prof-note","Nessun servizio nel periodo selezionato."));
  }else{
    const nav=profMake("div","prof-nav");
    for(const [k,l] of [["people","Volontari"],["rank","Classifica"]]){const b=profMake("button","",l);b.type="button";b.setAttribute("aria-pressed",String(k===profMemberTab));b.onclick=()=>{if(profMemberTab===k||profileClosing)return;profMemberTab=k;profMemberRender();if(profileUI4())view.querySelector('.prof-nav [aria-pressed="true"]')?.focus({preventScroll:true});profileAnimate(k==="rank"?"profile-tab-forward":"profile-tab-backward");};nav.append(b);}card.append(nav);
    const value=p=>Number(profMemberPeriod==="month"?p.mese:p.totale)||0,ranked=[...people].sort((a,b)=>value(b)-value(a)||a.nome.localeCompare(b.nome,"it")),open=p=>{profMemberName=p.nome;profMemberPageSet("detail");};
    if(profMemberTab==="rank"){
      const filter=profMake("div","prof-nav");for(const [k,l] of [["all","Complessiva"],["month","Questo mese"]]){const b=profMake("button","",l);b.type="button";b.setAttribute("aria-pressed",String(profMemberPeriod===k));b.onclick=()=>{if(profMemberPeriod===k)return;profMemberPeriod=k;profMemberRender();if(profileUI4()){view.querySelector('.prof-nav+.prof-nav [aria-pressed="true"]')?.focus({preventScroll:true});profileAnimate(k==="month"?"profile-tab-forward":"profile-tab-backward");}};filter.append(b);}card.append(filter);
      const top=ranked.filter(x=>value(x)>0).slice(0,3);
      if(top.length===3&&value(top[0])>value(top[1])&&value(top[1])>value(top[2])&&(!ranked[3]||value(top[2])>value(ranked[3]))){const pod=profMake("div","prof-podium");for(const i of [1,0,2]){const x=top[i],b=profMake("button");b.type="button";b.style.minHeight=[110,88,70][i]+"px";const rank=profMake("strong","",(i+1)+"°");rank.style.color=["#e9b949","#aab8c5","#bb8057"][i];b.append(rank,profMake("span","",titolo(x.nome)),profMake("small","",value(x)+" servizi"));b.onclick=()=>open(x);pod.append(b);}card.append(pod);}
    }
    const list=profMemberTab==="rank"?ranked:[...people].sort((a,b)=>a.nome.localeCompare(b.nome,"it")),max=Math.max(1,...ranked.map(value));
    for(const x of list){const row=profMake("div","prof-row"+(x.nome===localIdentity?" mine":""));if(profMemberTab==="rank")row.append(profMake("span","prof-rank",(ranked.findIndex(y=>value(y)===value(x))+1)+"°"));row.append(sharedAvatarNode(x.nome));const c=careerStats(x),b=profMake("button","prof-person career-person");b.dataset.rarity=c.rank[2];b.append(profMake("strong","",titolo(x.nome)+(x.nome===localIdentity?" · Tu":"")));const subtitle=profMake("span","career-person-rank");subtitle.append(profMake("span","career-person-level","LVL "+c.level),profMake("span","",c.rank[1]));b.append(subtitle);b.type="button";b.onclick=()=>open(x);if(profMemberTab==="rank"){const bar=profMake("span","prof-meter"),fill=profMake("i");fill.style.width=100*value(x)/max+"%";bar.append(fill);b.append(bar);}const count=profMake("span","career-person-count");count.append(profMake("strong","",profMemberTab==="rank"?value(x):Number(x.totale)||0),profMake("small","",profMemberTab==="rank"&&profMemberPeriod==="month"?"nel mese":"servizi"));row.append(b,count);card.append(row);}
  }
  view.append(card);
}
let authAdminData=null,authAdminBusy=false;
function authAdminReset(){authAdminData=null;authAdminBusy=false;$("auth-admin-output").hidden=true;$("auth-admin-key").hidden=true;$("auth-admin-key-text").value="";$("auth-admin-keys").replaceChildren();$("auth-admin-sessions").replaceChildren();$("auth-admin-load").disabled=false;$("auth-admin-status").textContent="Carica le licenze per gestire gli accessi.";}
function authAdminPaint(j){
  authAdminData=j;$("auth-admin-output").hidden=false;const sel=$("auth-admin-who"),old=sel.value;sel.replaceChildren(...j.volontari.map(n=>new Option(titolo(n),n)));if(j.guestEnabled===true)sel.add(new Option("Ospite · sola lettura","guest"));if(j.supervisorEnabled===true)sel.add(new Option("Supervisore · turni e firma presenze","supervisor"));if([...sel.options].some(o=>o.value===old))sel.value=old;
  const fmt=t=>new Date(t).toLocaleString("it-IT",{dateStyle:"short",timeStyle:"short"});
  for(const [id,rows,act] of [["auth-admin-keys",j.keys,"auth_admin_revoke_key"],["auth-admin-sessions",j.sessions,"auth_admin_revoke_session"]]){
    const box=$(id);box.replaceChildren();if(!rows.length){box.append(profMake("p","prof-note","Nessuna voce."));continue;}
    for(const x of rows){const row=profMake("div","auth-admin-entry"),label=profMake("div");label.append(profMake("strong","",x.role==="supervisor"?"Supervisore · "+x.id.slice(0,6):x.role==="guest"?"Ospite · "+x.id.slice(0,6):titolo(x.nome)),profMake("small","",id==="auth-admin-keys"?"Scadenza "+fmt(x.exp):"Ultimo accesso "+fmt(x.last)));const b=profMake("button","","Revoca");b.type="button";b.onclick=async()=>{if(await nativeConfirm("Il dispositivo non potrà più accedere con questa licenza.",{title:"Revocare l’accesso?",danger:true,ok:"Revoca"}))authAdminRequest(act,{id:x.id});};row.append(label,b);box.append(row);}
  }
}
async function authAdminRequest(azione,extra={},key=""){
  if(authMode!=="secure"){$("auth-admin-status").textContent="Autenticazione non ancora attiva: aggiorna Apps Script seguendo AUTH.md." ;return;}
  if(authAdminBusy||ccBusy||!ccAuthorized())return;
  const epoch=ccSession,pin=ccPin;authAdminBusy=true;$("auth-admin-load").disabled=true;
  try{
    const master=await ccMasterPopup(azione==="auth_admin_list"?"Consulta licenze":"Gestisci licenze");
    if(master===null||epoch!==ccSession)return;
    $("auth-admin-status").textContent="Operazione in corso…";
    const j=await bloccoApi(azione,pin,Object.assign({},extra,{passwordMaster:master}));
    if(epoch!==ccSession)return;
    if(!Array.isArray(j.volontari)||!Array.isArray(j.keys)||!Array.isArray(j.sessions))throw Error("Risposta licenze non valida.");
    authAdminPaint(j);$("auth-admin-status").textContent="Operazione completata.";
    if(key){$("auth-admin-key-text").value=key;$("auth-admin-key").hidden=false;}
  }catch(e){if(epoch===ccSession)$("auth-admin-status").textContent=e.message;}
  finally{if(epoch===ccSession){authAdminBusy=false;$("auth-admin-load").disabled=false;}}
}
async function rolesLoad(change){
  if(!roleAdmin()||!$("admin").classList.contains("aperta"))return;
  const epoch=ccSession,button=$("roles-load"),status=$("roles-status"),box=$("roles-list");
  button.disabled=true;box.querySelectorAll("select").forEach(el=>el.disabled=true);status.textContent="Caricamento…";
  try{
    const j=await bloccoApi(change?"auth_admin_role":"auth_admin_list","",change||{});
    if(epoch!==ccSession)return;
    if(!j.roles)throw Error("Aggiorna il backend.");
    box.replaceChildren();
    for(const n of j.volontari){
      const row=document.createElement("div");row.className="role-row";
      const name=document.createElement("strong");name.textContent=titolo(n);
      const sel=document.createElement("select");sel.setAttribute("aria-label","Ruolo di "+titolo(n));
      if(n==="PARISI"){sel.add(new Option("Admin","admin"));sel.disabled=true;}
      else{sel.add(new Option("Volontario","member"));sel.add(new Option("Moderator","moderator"));sel.value=j.roles[n]||"member";sel.onchange=async()=>{const role=sel.value;if(!await nativeConfirm("Impostare "+titolo(n)+" come "+(role==="moderator"?"moderator":"volontario")+"?",{title:"Modificare il ruolo?",ok:"Imposta"})){sel.value=j.roles[n];pickerSync(sel);return;}rolesLoad({nome:n,role});};}
      row.append(name,sel);box.append(row);
    }
    status.textContent=change?"Ruolo aggiornato.":"Ruoli aggiornati.";
  }catch(e){if(epoch===ccSession){status.textContent=e.message;box.replaceChildren();}}
  finally{if(epoch===ccSession)button.disabled=false;}
}
$("roles-load").onclick=()=>rolesLoad();
$("auth-admin-load").onclick=()=>authAdminRequest("auth_admin_list");
$("auth-admin-generate").onclick=()=>{if(authAdminBusy||ccBusy||!ccAuthorized())return;try{const key=authRandomCode();$("auth-admin-key").hidden=true;$("auth-admin-key-text").value="";authAdminRequest("auth_admin_issue",{nome:$("auth-admin-who").value,key},key);}catch(e){$("auth-admin-status").textContent="Generazione sicura non disponibile.";}};
$("auth-admin-copy").onclick=async()=>{const el=$("auth-admin-key-text");el.select();try{await navigator.clipboard.writeText(el.value);$("auth-admin-status").textContent="Chiave copiata.";}catch(e){$("auth-admin-status").textContent="Copia il testo selezionato.";}};

const APP_BUILD="2.0.20261227.r0374";
// Measure only fragment navigation bars; no scroll listeners or animation-frame loops.
function initFragmentGlass(){
 if(typeof ResizeObserver!=="function")return;
 const pairs=[["#profile-nav","--profile-nav-h"],[".booking-nav","--booking-nav-h"],[".hours-nav","--hours-nav-h"]];
 const observer=new ResizeObserver(entries=>{for(const entry of entries){const h=entry.target.offsetHeight;if(h>0)document.documentElement.style.setProperty(entry.target.dataset.glassHeight,h+"px");}});
 for(const [selector,token] of pairs){const node=document.querySelector(selector);if(node){node.dataset.glassHeight=token;observer.observe(node);}}
}
initFragmentGlass();
const APP_VERSION=Number(APP_BUILD.match(/\.r(\d+)$/)[1]);
const APP_SCOPE=new URL("./",location.href);
let updateBusy=false, updateAvailable=false, updateLast=0, updateRegistration=null, updateReloading=false;
function updateBlocked(manual=false){
  // A manual check is launched from Settings or Utilities. Never interrupt a form or a write.
  if(authActivating||authEnding||netState.writes>0||document.querySelector("dialog[open]")||
     (!$("auth-activation").hidden&&$("auth-key").value.trim()))return true;
  if(!manual&&(document.documentElement.dataset.u4OverlayOpen==="1"||
     $("settings-panel").classList.contains("aperta")||$("tenda").classList.contains("aperta")||
     !$("u4-action-menu").hidden||document.activeElement?.matches("input,textarea,select,[contenteditable=true]")))return true;
  return $("cal-import-dialog").open||!$("booking-panel").hidden||!$("startup-splash").hidden||sporco()||S.invio||S.caricando||ccBusy||pinInCorso||
    ["admin","pin","scrivi","richiesta","sposta","stampa-sede","vista","giorno-menu","servizio","push-panel","cal-modal","profile-panel","hours-tool"].some(id=>$(id).classList.contains("aperta"))||
    !$("cc-master-dialog").hidden;
}
function updateReload(){
  if(updateReloading)return;
  updateReloading=true;
  const url=new URL("./",APP_SCOPE);
  url.searchParams.set("_app",String(Date.now()));
  url.hash=location.hash;
  location.replace(url.href);
}
async function updateCheck(manual=false){
  if(updateBusy||updateReloading||document.hidden)return;
  if(!manual&&Date.now()-updateLast<15000)return;
  if(manual&&updateBlocked(true)){toast("Salva o chiudi le operazioni in corso prima di aggiornare.","err");return;}
  updateBusy=true;updateLast=Date.now();
  const btn=$("ut-update"),status=$("ut-update-status");
  btn.disabled=true;status.textContent="Build "+APP_BUILD+" · Controllo in corso…";
  try{
    // Il parametro casuale aggira anche il vecchio service worker, che usa la cache per URL esatto.
    const url=new URL("version.json",APP_SCOPE);url.searchParams.set("_",String(Date.now()));
    const data=await fetchJson(url.href,{cache:"no-store"});
    if(!Number.isSafeInteger(data.version)||data.version<1)throw Error("Versione remota non valida.");
    updateAvailable=data.version>APP_VERSION;
    if(updateRegistration){try{await updateRegistration.update();}catch(e){/* il controllo versione resta valido */}}
    if(updateAvailable||manual){
      if(updateBlocked(manual)){
        status.textContent="Build "+APP_BUILD+(updateAvailable?" · Aggiornamento disponibile":" · Aggiornata");
        if(manual)toast("Salva prima le modifiche.");
        return;
      }
      if(manual||updateAvailable){status.textContent="Scaricamento dalla rete…";toast("Aggiornamento applicazione…");updateReload();return;}
    }
    status.textContent="Build "+APP_BUILD+" · Aggiornata";
  }catch(e){
    status.textContent="Build "+APP_BUILD+" · Controllo non riuscito";
    if(manual)toast("Aggiornamento non riuscito. Controlla la connessione e riprova.","err");
  }finally{updateBusy=false;btn.disabled=false;}
}
$("push-enable").addEventListener("click",pushEnable);
$("push-disable").addEventListener("click",pushDisable);
$("push-close").addEventListener("click",chiudiPush);
$("push-panel").addEventListener("click",e=>{if(e.target===$("push-panel"))chiudiPush();});
abilitaTrascina($("push-handle"),$("push-sheet"),$("push-panel"),chiudiPush);
$("ut-update").addEventListener("click",()=>updateCheck(true));
if("serviceWorker" in navigator&&location.protocol.indexOf("http")===0){
  navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(reg=>{
    updateRegistration=reg;
    if(reg.waiting)reg.waiting.postMessage({type:"SKIP_WAITING"});
    reg.addEventListener("updatefound",()=>{
      const worker=reg.installing;
      if(worker)worker.addEventListener("statechange",()=>{
        if(worker.state==="installed"&&navigator.serviceWorker.controller)worker.postMessage({type:"SKIP_WAITING"});
      });
    });
  }).catch(()=>{});
  navigator.serviceWorker.addEventListener("controllerchange",()=>{updateLast=0;updateCheck();});
}
window.addEventListener("pageshow",()=>updateCheck());
window.addEventListener("online",()=>{updateLast=0;updateCheck();});
document.addEventListener("visibilitychange",()=>{if(!document.hidden){updateLast=0;updateCheck();}});
setInterval(()=>updateCheck(),60000);
setTimeout(()=>updateCheck(),1200);
if(new URL(location.href).searchParams.has("_app")){
  const clean=new URL(location.href);clean.searchParams.delete("_app");
  try{history.replaceState(null,"",clean.href);}catch(e){}
}
$("vista-chiudi").addEventListener("click", chiudiVista);
$("vista-copia").addEventListener("click", copiaTesto);
$("vista-copy-image").onclick=vistaCopyImage;$("vista-download").onclick=vistaDownload;$("vista-share").onclick=vistaShare;
$("vista-custom-toggle").onclick=()=>{const p=$("vista-custom"),open=p.hidden;p.hidden=!open;p.style.display=open?"flex":"none";$("vista-custom-toggle").setAttribute("aria-expanded",String(open));if(open)vistaCustomPaint();};
$("vista-custom-day").onchange=vistaCustomPaint;
$("vista-custom-holiday").onchange=()=>{vistaOverride(Number($("vista-custom-day").value),true).holiday=$("vista-custom-holiday").checked;vistaCustomPaint();vistaExportRefresh();};
$("vista-custom-reset").onclick=()=>{for(const key of vistaOverrides.keys())if(key.startsWith((vistaData().week||"")+":"))vistaOverrides.delete(key);vistaCustomPaint();vistaExportRefresh();};
$("vista-services").onchange=vistaExportRefresh;$("vista-events").onchange=()=>{vistaExportRefresh();vistaEventsStatus();};
$("vista-hd").onclick=()=>{const b=$("vista-hd");b.setAttribute("aria-pressed",String(b.getAttribute("aria-pressed")!=="true"));vistaExportRefresh();};
$("vista-logo-source").addEventListener("load",()=>{if($("vista").classList.contains("aperta"))vistaExportRefresh();});
$("vista-current").addEventListener("click",()=>vistaSelectWeek("current"));
$("vista-next").addEventListener("click",()=>vistaSelectWeek("next"));
$("vista-tema").addEventListener("click",()=>impostaTemaVista($("vista").dataset.vistaTema==="light"?"dark":"light"));
$("vista-pulito").addEventListener("click", (e) => {
  e.stopPropagation();
  $("vista").classList.add("pulita");
  $("vista").scrollTop = 0;
});
$("vista").addEventListener("click", () => { $("vista").classList.remove("pulita"); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  if ($("cal-import-dialog").open || $("net-recovery").open || !$("guest-saver").hidden) return;
  if(nativePending||$("native-sheet").classList.contains("native-closing")){nativeFinish(null);return;}
  if(!$("booking-panel").hidden){bookingClose();return;}
  if (!$("auth-test").hidden){chiudiAuthTest();return;}
  if (!$("cc-master-dialog").hidden) {ccMasterClose(null);return;}
  if ($("cal-modal").classList.contains("aperta")) calClose();
  else if ($("sposta").classList.contains("aperta")) chiudiSposta();
  else if ($("richiesta").classList.contains("aperta")) chiudiRichiesta();
  else if ($("push-panel").classList.contains("aperta")) chiudiPush();
  else if ($("servizio").classList.contains("aperta")) chiudiServizio();
  else if ($("giorno-menu").classList.contains("aperta")) chiudiGiornoMenu();
  else if ($("pin").classList.contains("aperta")) chiudiPin();
  else if ($("scrivi").classList.contains("aperta")) chiudiScrivi(false);
  else if ($("guida").classList.contains("aperta")) chiudiGuida();
  else if ($("vista").classList.contains("aperta")) chiudiVista();
  else if ($("stampa-sede").classList.contains("aperta")) chiudiStampaSede();
  else if ($("admin").classList.contains("aperta")) ccBack();
  else if ($("profile-panel").classList.contains("aperta")) profMemberBack();
  else if ($("hours-tool").classList.contains("aperta")) hoursClose();
  else if ($("settings-panel").classList.contains("aperta")) chiudiImpostazioni();
  else if ($("tenda").classList.contains("aperta")) chiudiTenda();
});
impostaTema(document.documentElement.dataset.tema === "light" ? "light" : "dark", false);
$("apri-impostazioni").addEventListener("click",apriImpostazioni);
$("min-settings").addEventListener("click",apriImpostazioni);
$("settings-close").addEventListener("click",chiudiImpostazioni);
$("settings-panel").addEventListener("click",e=>{if(e.target===$("settings-panel"))chiudiImpostazioni();});
abilitaTrascinaSu($("settings-handle"),$("settings-sheet"),chiudiImpostazioni);
$("settings-dark").addEventListener("change",e=>impostaTema(e.target.checked?"dark":"light",true));
$("settings-minimal").addEventListener("change",e=>{impostaMinimal(e.target.checked);e.target.checked=minimalAttiva();});
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){clearTimeout(pollTimer);pollTimer=null;return;}
  if(S.pronto&&Date.now()-Math.max(pollLast,S.aggiornato?.getTime?.()||0)>=POLL_MS)pollSchedule(Math.random()*2500);
  else pollSchedule();
});
window.addEventListener("offline",()=>{clearTimeout(pollTimer);pollTimer=null;});
window.addEventListener("online",()=>{if(!$("net-recovery").open)pollSchedule(1000+Math.random()*3000);});
window.addEventListener("beforeunload", (e) => { if (sporco()) { e.preventDefault(); e.returnValue = ""; } });
misuraTestata();
if (window.ResizeObserver) {
  new ResizeObserver(misuraTestata).observe(document.querySelector("header.top"));
  new ResizeObserver(misuraScrollHeader).observe($("app"));
  new ResizeObserver(misuraScrollHeader).observe(document.body);
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(misuraTestata);

