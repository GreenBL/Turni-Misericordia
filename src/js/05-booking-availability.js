// ---------- blocco dei turni con PIN ----------
const SVG_LUC_CHIUSO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg>';
const SVG_LUC_APERTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg>';
let pinAzione = "turni_blocca";
let pinDa = null;
let pinInCorso = false;

function aggiornaPill() {
  const p = $("pill");
  if(S.tab==="calendario"){p.textContent="Calendario";p.classList.remove("bloccata");}
  else if (S.tab === "avvisi" || S.tab === "ore") { p.textContent = S.tab === "ore" ? "Conteggio ore" : "Bacheca avvisi"; p.classList.remove("bloccata"); }
  else if(bookingV2()){p.textContent="Programma settimanale";p.classList.remove("bloccata");}
  else if (S.bloccati) { p.innerHTML = SVG_LUC_CHIUSO + "Turni bloccati"; p.classList.add("bloccata"); }
  else { p.textContent = "Scegli i tuoi turni"; p.classList.remove("bloccata"); }
}

function disegnaStato() {
  const b = S.bloccati;
  const card = $("stato-blocco");
  card.hidden = !S.pronto;
  const bookingLive=S.pronto&&bookingV2()&&!ospite()&&!senzaIdentita()&&!!S.prenotazioni?.aperte;
  if($("booking-home").hidden===bookingLive)$("booking-home").hidden=!bookingLive;
  card.classList.toggle("booking-replaced",bookingLive);
  if(bookingLive){
    const monday=bookingV2()?S.prenotazioni.settimana:spostaData(lunediDi(giornoRoma()),7);
    const period=periodoSettimana(monday);
    if($("booking-home-period").textContent!==period)$("booking-home-period").textContent=period;
  }
  card.classList.toggle("bloccato", b);
  card.classList.toggle("aperto", !b);
  $("stato-ico").innerHTML = b ? SVG_LUC_CHIUSO : SVG_LUC_APERTO;
  $("stato-titolo").textContent = b ? "Turni bloccati" : "Turni sbloccati";
  $("stato-sotto").textContent = b
    ? "Modifiche sospese" + (S.bloccoQuando ? " da " + quandoBreve(S.bloccoQuando) : "") + ". Puoi solo consultarli."
    : "Selezione e modifica disponibili.";
  $("stato-btn").innerHTML = (b ? SVG_LUC_APERTO : SVG_LUC_CHIUSO) + (b ? "Sblocca" : "Blocca");
  $("stato-btn").setAttribute("aria-label", b ? "Sblocca i turni con il PIN" : "Blocca i turni con il PIN");
  $("tab-lock").innerHTML = b ? SVG_LUC_CHIUSO : "";
  $("tab-lock").hidden = !b;
  $("tab-turni").setAttribute("aria-label", b ? "Turni, bloccati" : "Turni");
  if(bookingV2()){$("tab-lock").hidden=true;$("tab-turni").setAttribute("aria-label","Turni");const saved=!!S.prenotazioni?.miei?.length,label=saved?"Modifica":"Prenota";if($("booking-home-label").textContent!==label)$("booking-home-label").textContent=label;$("booking-home-cta").dataset.saved=saved?"1":"0";$("booking-home-cta").setAttribute("aria-label",label+" i turni della prossima settimana");}
  aggiornaPill();
}

async function bloccoApi(azione, pin, extra) {
  if (DEMO) return demoBlocco(azione, pin, extra);
  const payload=Object.assign({azione,pin},extra||{});
  if(rolesReady){delete payload.pin;delete payload.passwordMaster;}
  const r = await fetchJson(URL_SCRIPT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload) });
  if (!r.ok) {if(rolesReady&&/\bpin\b|password master/i.test(r.errore||""))throw Error("Backend non allineato ai ruoli: aggiorna tutti i file Apps Script e ridistribuisci.");throw new Error(r.errore || "Operazione non riuscita.");}
  return r;
}

function apriPin(azione) {
  if(ospite()||senzaIdentita())return;
  if(rolesReady){if(azione==="admin_accesso"&&roleStaff()){apriAdmin();return;}if(!roleAdmin())return;}
  if (!S.pronto || pinInCorso || $("pin").classList.contains("aperta")) return;
  if (azione === "cc_annuncio") {
    pinAzione = "cc_annuncio";
    $("pin-titolo").textContent = "Rimuovi annuncio";
    $("pin-info").textContent = "Inserisci PIN e password Master per rimuovere l’annuncio per tutti.";
    $("pin-conferma").textContent = "Rimuovi";
  } else if (azione === "admin_accesso") {
    pinAzione = "admin_accesso";
    $("pin-titolo").textContent = "Area riservata";
    $("pin-info").textContent = "Inserisci il PIN amministratore.";
    $("pin-conferma").textContent = "Accedi";
  } else if (azione === "ore_reset") {
    pinAzione = "ore_reset";
    $("pin-titolo").textContent = "Azzera le ore del mese";
    $("pin-info").textContent = "Porta a zero le ore di tutti i volontari per " + etichettaMese(ore.mese).toLowerCase() + ". Gli altri mesi non cambiano. Serve il PIN.";
    $("pin-conferma").textContent = "Azzera";
  } else {
    pinAzione = S.bloccati ? "turni_sblocca" : "turni_blocca";
    $("pin-titolo").textContent = S.bloccati ? "Sblocca i turni" : "Blocca i turni";
    $("pin-info").textContent = S.bloccati
      ? "Consenti nuovamente la selezione e la modifica dei turni."
      : "Sospendi le modifiche ai turni fino allo sblocco. Gli avvisi restano disponibili.";
    $("pin-conferma").textContent = S.bloccati ? "Sblocca" : "Blocca";
  }
  if(roleAdmin())$("pin-info").textContent=pinAzione==="cc_annuncio"?"Rimuovere l’annuncio per tutti?":pinAzione==="ore_reset"?"Azzerare le ore di tutti per il mese selezionato?":"Conferma operazione.";
  $("pin-master-wrap").hidden = roleAdmin()||!["ore_reset","cc_annuncio"].includes(pinAzione);
  $("pin-master").value = "";
  $("pin-campo").value = "";
  $("pin-errore").textContent = "";
  pinDa = document.activeElement;
  const el = $("pin");
  el.classList.remove("chiude");
  el.classList.add("aperta");
  $("pin-foglio").style.transform = "";
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  $(roleAdmin()?"pin-conferma":"pin-campo").focus({ preventScroll: true });
}

function chiudiPin() {
  const el = $("pin");
  if (!el.classList.contains("aperta") || el.classList.contains("chiude")) return;
  el.classList.add("chiude");
  setTimeout(() => {
    el.classList.remove("aperta", "chiude");
    $("pin-foglio").style.transform = "";
    $("pin-master").value = "";
    $("pin-campo").value = "";
    document.documentElement.style.removeProperty("--kb");
    const tendaAperta = $("tenda").classList.contains("aperta");
    document.body.style.overflow = tendaAperta ? "hidden" : "";
    $("app").inert = tendaAperta;
    $("fab").inert = false;
    if (pinDa && pinDa.focus) pinDa.focus();
  }, motionMs("exit"));
}

async function confermaPin() {
  if (pinInCorso) return;
  const pin = $("pin-campo").value.trim();
  const err = $("pin-errore");
  if (!roleAdmin()&&!/^\d{4,8}$/.test(pin)) {
    err.textContent = "Inserisci il PIN: da 4 a 8 cifre.";
    $("pin-campo").classList.remove("shake");
    void $("pin-campo").offsetWidth;
    $("pin-campo").classList.add("shake");
    return;
  }
  const passwordMaster = $("pin-master").value;
  if (!roleAdmin()&&["ore_reset","cc_annuncio"].includes(pinAzione) && (passwordMaster.length < 16 || passwordMaster.length > 128)) { err.textContent = "Inserisci la password Master."; return; }
  $("pin-master").value = "";
  pinInCorso = true;
  $("pin-conferma").disabled = true;
  $("pin-annulla").disabled = true;
  const etichetta = $("pin-conferma").textContent;
  $("pin-conferma").textContent = "Verifica…";
  try {
    const azione = pinAzione;
    const r = await bloccoApi(azione, pin, azione === "ore_reset" ? { mese: ore.mese, passwordMaster } : azione === "cc_annuncio" ? { settimana:S.settimana, annuncio:"", annuncioPriorita:"info", passwordMaster } : undefined);
    if (azione === "cc_annuncio") {
      if (!r.config || typeof r.config.annuncio !== "string" || r.config.annuncio.trim()) throw new Error("Rimozione non confermata dal server.");
      ++S.seq;
      disegnaAnnuncio(r.config);
      chiudiPin();
      toast("Annuncio rimosso","ok");
      aggiorna();
      return;
    }
    if (pinAzione === "admin_accesso") {
      if (r.admin !== true) throw new Error("Accesso non autorizzato.");
      if (!$("pin").classList.contains("aperta") || $("pin").classList.contains("chiude")) return;
      if (settimanaValida(r.settimana)) S.settimana = r.settimana;
      chiudiPin();
      setTimeout(() => { if (!document.hidden) apriAdmin(pin); }, 250);
      return;
    }
    if (pinAzione === "ore_reset") { impostaOre(r); chiudiPin(); toast("Ore azzerate: " + etichettaMese(ore.mese).toLowerCase(), "ok"); return; }
    S.bloccati = !!r.bloccati;
    S.bloccoQuando = r.bloccoQuando || "";
    if (S.bloccati && sporco()) S.sel = new Set(S.saved); // le modifiche non inviate non valgono più
    chiudiPin();
    disegnaTutto();
    toast(S.bloccati ? "Turni bloccati" : "Turni sbloccati", "ok");
    aggiorna();
  } catch (e) {
    err.textContent = e.message;
    $("pin-campo").classList.remove("shake");
    void $("pin-campo").offsetWidth;
    $("pin-campo").classList.add("shake");
    $("pin-campo").select();
  } finally {
    pinInCorso = false;
    $("pin-conferma").disabled = false;
    $("pin-annulla").disabled = false;
    $("pin-conferma").textContent = etichetta;
  }
}

// ---------- settimana (turni bloccati) e richieste ----------
const SVG_SPOSTA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h14M14 3l4 4-4 4M20 17H6M10 13l-4 4 4 4"/></svg>';
const TIPO_FRASE = { Spostamento: "uno spostamento", Permesso: "un permesso", Malattia:"un’assenza per malattia", Scambio:"uno scambio" };
const fraseRichiesta = (r) => "<strong>" + esc(titolo(r.volontario)) + "</strong> ha richiesto " + (TIPO_FRASE[r.tipo] || "una variazione") + " per <strong>" + esc(GIORNI[r.giorno].toLowerCase()+" "+(r.settimana?dataIT(spostaData(r.settimana,r.giorno)).slice(0,5):"")) + "</strong>";
const turniDi = (nome) => Object.keys(S.slot).filter((k) => (S.slot[k] || []).includes(nome));
const altriSu = (k, nome) => (S.slot[k] || []).filter((n) => n !== nome).length;

function aggiornaBarra() { $("barra-turni").hidden = ospite()||senzaIdentita()||S.tab !== "turni" || S.bloccati; }

// Con i turni bloccati: niente cognomi da scegliere, ma il programma della settimana e le richieste
function disegnaVistaBloccata() {
  const b = (S.bloccati||ospite()) && S.pronto;
  ["sez-chi", "sez-turni", "legenda"].forEach((id) => $(id).classList.toggle("nascosto-b", b));
  $("sez-settimana").hidden = !b;
  disegnaAnteprimaLunedi();
  $("sez-richieste").hidden = !S.pronto||ospite();
  $("stato-rich").hidden = !S.pronto||ospite();
  $("week-caption").textContent=ospite()?(S.bloccati?"Programma definitivo · Sola lettura":"Programma provvisorio · Sola lettura"):"Il contorno arancione indica una richiesta di variazione in attesa.";
  aggiornaBarra();
  if (b) disegnaSettimana();if(S.pronto&&!ospite())disegnaRichieste();
}

function sundayMondayData(today=giornoRoma()){
  if(!settimanaValida(S.settimana)||today!==spostaData(S.settimana,6))return null;
  const next=spostaData(today,1),p=S.prenotazioni||S.sundayGuestPreview;
  return p?.settimana===next&&p.slot?p:null;
}
function sundayMondayHTML(p){
  if(!p)return "";
  const day=p.settimana,holiday=availabilityHoliday(day,0);
  const heading='<div class="sg-g">'+dayCalendarIcon(day,-1)+'<strong>'+esc("Lunedì "+dataIT(day).slice(0,5))+'</strong><span class="domani-pill">Domani</span></div>';
  const cells=holiday?availabilityHolidayHTML():('<div class="sg-t">'+["M","P"].map(t=>{
    const k="0-"+t,names=(p.slot[k]||[]).filter(n=>!availabilityBlocked(day,n,k)),closed=S.nonDisp.includes(k)&&!names.length;
    const body=closed?'<span class="sg-vuoto">Nessun turno previsto</span>':names.length?names.map(n=>'<span class="sg-nome">'+sharedAvatarHTML(n)+'<span class="shift-person-copy"><span>'+esc(titolo(n))+'</span>'+bookingTimeHTML(k,n,p.orari||{})+'</span></span>').join(""):'<span class="sg-vuoto">Nessun volontario prenotato</span>';
    return '<div class="sg-c'+(!closed&&names.length>S.cap?' strao':'')+'"><div class="sg-e"><span class="sg-ico">'+(t==="M"?SVG_SOLE:SVG_TRAMONTO)+'</span>'+(t==="M"?"Mattina":"Pomeriggio")+(closed?"":"<i>"+names.length+"/"+S.cap+"</i>")+'</div><div class="sg-n">'+body+'</div></div>';
  }).join("")+'</div>'+availabilityHTML(day,0));
  return '<section class="sunday-preview" aria-label="Anteprima del lunedì"><div class="sunday-preview-kicker"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>Prossima settimana</span><span>Provvisorio</span></div><article class="sg domani'+(holiday?' avail-holiday-day':'')+'">'+heading+cells+'<div class="sunday-preview-note">Il programma definitivo sarà disponibile da lunedì.</div></article></section>';
}
function disegnaAnteprimaLunedi(){
  const section=$("sez-anteprima-lunedi"),box=$("anteprima-lunedi");
  if(!section||!box)return;
  const preview=S.pronto?sundayMondayData():null;
  section.hidden=!preview;
  if(!preview){if(box.childElementCount)box.replaceChildren();delete box.dataset.rendered;return;}
  const html=sundayMondayHTML(preview);
  if(box.dataset.rendered!==html){box.innerHTML=html;box.dataset.rendered=html;}
}
function disegnaSettimana() {
  pastDaysSyncWeek();
  const dataOggi = giornoRoma();
  const dataDomani = spostaData(dataOggi, 1);
  const date = GIORNI.map((_, d) => S.settimana ? spostaData(S.settimana, d) : "");
  const oggi = date.indexOf(dataOggi);
  const domani = date.indexOf(dataDomani);
  const rich = new Set();
  (S.richieste || []).forEach((r) => { if (r.stato === "aperta"&&(!r.settimana||r.settimana===S.settimana)) rich.add(r.volontario + "|" + r.giorno); });
  const weekBox=$("settimana"),focus=document.activeElement,focusDay=focus?.dataset?.pastToggle,guestBoard=ospite()&&desktopWorkspace();
  const html = GIORNI.map((g, d) => {
    const passato=giornoPassato(d);
    if(availabilityHoliday(S.settimana,d))return '<div class="sg avail-holiday-day'+(passato?' passato':d===oggi?' oggi':d===domani?' domani':'')+'"><div class="sg-g">'+dayCalendarIcon(date[d],d)+'<strong>'+esc(g+" "+dataIT(date[d]).slice(0,5))+'</strong>'+(d===oggi?'<span class="oggi-pill">Oggi</span>':d===domani?'<span class="domani-pill">Domani</span>':'')+'</div>'+availabilityHolidayHTML()+'</div>';
    const celle = ["M", "P"].map((t) => {
      const k = d + "-" + t;
      const nomi = nomiTurno(k);
      const chiuso = S.nonDisp.includes(k)&&!nomi.length;
      const corpo = chiuso ? '<span class="sg-vuoto">Nessun turno previsto</span>'
        : (nomi.length ? nomi.map((n) => '<span class="sg-nome' + (rich.has(n + "|" + d) ? " rich" : "") + (partecipaServizio(n,d) ? " servizio" : "") + '">' + shiftPersonHTML(n,k,d) + "</span>").join("") : '<span class="sg-vuoto">Nessuno</span>');
      return '<div class="sg-c' + (nomi.length > S.cap ? " strao" : "") + '"><div class="sg-e"><span class="sg-ico">' + (t === "M" ? SVG_SOLE : SVG_TRAMONTO) + "</span>" +
        (t === "M" ? "Mattina" : "Pomeriggio") + (chiuso ? "" : "<i>" + nomi.length + "/" + S.cap + "</i>") + '</div><div class="sg-n">' + corpo + "</div></div>";
    }).join("");
    if(passato&&guestBoard){
      const label=g+(date[d]?" "+dataIT(date[d]).slice(0,5):"");
      return '<div class="sg passato" aria-label="'+esc(label)+', trascorso"><div class="sg-g">'+dayCalendarIcon(date[d],d)+'<strong>'+esc(label)+'</strong></div><div class="sg-t">'+celle+'</div>'+availabilityHTML(S.settimana,d)+serviziHTML(d)+eventiTurniHTML(date[d],"week")+'</div>';
    }
    if(passato){
      const open=pastDaysExpanded.has(date[d]),label=g+(date[d]?" "+dataIT(date[d]).slice(0,5):"");
      return '<div class="sg passato'+(open?' past-expanded':'')+'"><button type="button" class="sg-g past-day-trigger" data-past-toggle="'+d+'" aria-expanded="'+open+'" aria-controls="past-week-'+d+'" aria-label="'+esc(label)+', trascorso, mostra o nascondi turni">'+dayCalendarIcon(date[d],d)+'<strong>'+esc(label)+'</strong><svg class="giorno-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button><div class="past-day-body" id="past-week-'+d+'" aria-hidden="'+(!open)+'"'+(open?'':' inert')+'><div class="past-day-inner"><div class="sg-t">'+celle+'</div>'+availabilityHTML(S.settimana,d)+serviziHTML(d)+eventiTurniHTML(date[d],"week")+'</div></div></div>';
    }
    return '<div class="sg' + (passato ? " passato" : d === oggi ? " oggi" : d === domani ? " domani" : "") + '"' + (passato||ospite() ? ' aria-label="' + g + (passato?', trascorso':'')+'"' : '') + '><div class="sg-g"'+(ospite()?'':' data-day="'+d+'" role="button" tabindex="0" aria-haspopup="dialog" aria-label="Azioni per '+g+'"')+'>' + dayCalendarIcon(date[d],d) + '<strong>' + g + (date[d] ? " " + dataIT(date[d]).slice(0, 5) : "") + "</strong>" + (d === oggi ? '<span class="oggi-pill">Oggi</span>' : d === domani ? '<span class="domani-pill">Domani</span>' : "") + '<svg class="giorno-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>' + '</div><div class="sg-t">' + celle + "</div>" + availabilityHTML(S.settimana,d) + serviziHTML(d) + eventiTurniHTML(date[d],"week") + "</div>";
  }).join("");
  // Avoid replacing nodes during unchanged polling; preserve focus and any running disclosure transition.
  const signature=JSON.stringify([S.settimana,dataOggi,S.slot,S.orari,S.nonDisp,S.cap,S.servizi,S.eventiSettimana,S.disponibilita,S.richieste,ospite(),guestBoard,S.avatars,S.avatarFrames,careerAvatars,localIdentity?careerPrefs().avatar:"",localIdentity?careerPrefs().frame:""]);
  if(weekBox.dataset.rendered!==signature){
    weekBox.innerHTML=html;weekBox.dataset.rendered=signature;
    if(focusDay!==undefined&&weekBox.contains(focus)===false)weekBox.querySelector('[data-past-toggle="'+focusDay+'"]')?.focus({preventScroll:true});
  }
}

function cardRichiesta(r) {
  const gest = r.stato === "gestita";
  const conf = S.confermaRichId === r.id;
  const mine=weekMine(r.settimana||S.settimana,localIdentity),offered=(r.candidati||[]).includes(localIdentity),eligible=!gest&&r.volontario!==localIdentity&&r.a&&r.da&&(offered||(mine.includes(r.a)&&!mine.includes(r.da)))&&spostaData(r.settimana||S.settimana,r.giorno)>=giornoRoma();
  return '<article class="ric avail-'+availabilityKind(r.tipo)+(gest?" gestita":"")+'" data-request-type="'+esc(r.tipo)+'" data-rejected="'+!!r.rifiutata+'" data-id="'+esc(r.id)+'"><div class="ric-type-line">'+availabilityIcon(availabilityKind(r.tipo))+'<strong>'+esc(r.tipo)+'</strong><span class="ric-week">'+esc(r.settimana&&r.settimana!==S.settimana?"Prossima settimana":"Settimana corrente")+'</span></div>' +
    '<div class="ric-testa"><p class="ric-frase">' + fraseRichiesta(r) + '</p><div class="av-az">' +
      (gest||!roleStaff() ? "" : '<button type="button" class="ric-sposta" data-az="sposta" aria-label="Sposta ' + esc(titolo(r.volontario)) + ' con il PIN">' + SVG_SPOSTA + "Gestisci</button>") +
      (!gest&&r.volontario===localIdentity?(conf ? '<button type="button" class="mini conferma" data-az="elimina-r" aria-label="Conferma eliminazione">Elimina?</button>'
            : '<button type="button" class="mini" data-az="elimina-r" aria-label="Elimina richiesta">' + SVG_CESTINO + "</button>"):"") +
    "</div></div>" +
    '<div class="ric-meta"><span class="ric-stato ' + (gest ? "ok" : "aperta") + '">' + (gest ? (r.rifiutata?"Rifiutata":"Gestita") : "Da gestire") + "</span><span>" + esc(quandoBreve(r.creato)) + "</span></div>" +
    (r.nota ? '<p class="ric-nota">\u201c' + esc(r.nota) + "\u201d</p>" : "") +
    (r.a&&r.da?'<p class="ric-det">'+esc(etichetta(r.da)+" → "+etichetta(r.a))+'</p>':"")+(r.candidati?.length?'<p class="ric-det">Disponibili: '+esc(r.candidati.map(titolo).join(", "))+'</p>':"")+(eligible?'<button type="button" class="id-secondary" data-az="offer">'+(offered?"Ritira disponibilità":"Sono disponibile allo scambio")+'</button>':"")+(!gest&&roleStaff()?'<button type="button" class="id-secondary" data-az="reject">Rifiuta richiesta</button>':"")+
    (gest && r.dettaglio ? '<p class="ric-det">' + esc(r.dettaglio) + "</p>" : "") + "</article>";
}

function disegnaRichieste() {
  const lista = S.richieste;
  const aperte = lista ? lista.filter((r) => r.stato === "aperta").length : 0;
  $("ric-conta").textContent = aperte ? aperte + " da gestire" : "";
  $("lista-richieste").innerHTML = !lista ? "" : (lista.length ? lista.map(cardRichiesta).join("") : '<p class="ric-vuoto">Nessuna richiesta registrata.</p>');
}

function impostaRichieste(lista, silenzioso) {
  const firma = JSON.stringify(lista);
  if (firma === S.richiesteFirma) return;
  S.richiesteFirma = firma;
  if (!silenzioso && S.richieste) {
    const prima = new Set(S.richieste.map((r) => r.id));
    const nuove = lista.filter((r) => !prima.has(r.id) && r.stato === "aperta");
    if (nuove.length) toast("Nuova richiesta: " + titolo(nuove[0].volontario));
  }
  S.richieste = lista;
  if (S.confermaRichId && !lista.some((r) => r.id === S.confermaRichId)) S.confermaRichId = null;
  disegnaVistaBloccata();
}

async function richiestaApi(corpo) {
  if (DEMO) return demoRichiesta(corpo);
  const r = await fetchJson(URL_SCRIPT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(r.errore || "Operazione non riuscita.");
  return r;
}

let timerConfermaRich;
async function chiediEliminaRichiesta(id) {
  if (S.confermaRichId !== id) {
    S.confermaRichId = id; // primo tocco: il cestino diventa "Elimina?"
    disegnaRichieste();
    const b = $("lista-richieste").querySelector('[data-id="' + id + '"] [data-az="elimina-r"]');
    if (b) b.focus();
    clearTimeout(timerConfermaRich);
    timerConfermaRich = setTimeout(() => { S.confermaRichId = null; disegnaRichieste(); }, 3500);
    return;
  }
  clearTimeout(timerConfermaRich);
  S.confermaRichId = null;
  try {
    const r = await richiestaApi({ azione: "richiesta_elimina", id });
    impostaRichieste(r.richieste, true);
    toast("Richiesta eliminata", "ok");
  } catch (e) {
    toast(e.message, "err");
    disegnaRichieste();
    aggiorna();
  }
}

// ---------- cassetti generici ----------
const daOverlay = {};
function apriOverlay(id, foglioId, focusId) {
  daOverlay[id] = document.activeElement;
  const el = $(id);
  el.classList.remove("chiude");
  el.classList.add("aperta");
  $(foglioId).style.transform = "";
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  if (focusId) $(focusId).focus({ preventScroll: true });
}
function chiudiOverlay(id, foglioId) {
  const el = $(id);
  if (!el.classList.contains("aperta") || el.classList.contains("chiude")) return;
  el.classList.add("chiude");
  setTimeout(() => {
    el.classList.remove("aperta", "chiude");
    $(foglioId).style.transform = "";
    document.documentElement.style.removeProperty("--kb");
    document.body.style.overflow = "";
    $("app").inert = false;
    $("fab").inert = false;
    const da = daOverlay[id];
    if (da && da.focus) da.focus();
  }, motionMs("exit"));
}

// ---------- richiesta di spostamento / permesso ----------
let giornoMenu=null;
function apriGiornoMenu(d){
  if(ospite()||senzaIdentita())return;
  if(!S.pronto||!Number.isInteger(d)||d<0||d>6||giornoPassato(d))return;
  giornoMenu={d,settimana:S.settimana};
  $("giorno-menu-title").textContent=GIORNI[d]+(S.settimana?" "+dataIT(spostaData(S.settimana,d)):"");
  $("giorno-menu-servizio").disabled=!S.serviziDisponibili;
  $("giorno-menu-servizio").querySelector("small").textContent=S.serviziDisponibili?"Indica orario e partecipanti.":"Richiede aggiornamento Apps Script.";
  apriOverlay("giorno-menu","giorno-menu-foglio","giorno-menu-richiesta");
}
function chiudiGiornoMenu(){giornoMenu=null;chiudiOverlay("giorno-menu","giorno-menu-foglio");}
function richiestaDaGiorno(){
  const g=giornoMenu;if(!g)return;
  giornoMenu=null;
  $("giorno-menu").classList.remove("aperta","chiude");
  $("giorno-menu-foglio").style.transform="";
  if(g.settimana!==S.settimana){document.body.style.overflow="";$("app").inert=false;$("fab").inert=false;toast("La settimana è cambiata. Seleziona nuovamente il giorno.","err");return;}
  if(giornoPassato(g.d)){document.body.style.overflow="";$("app").inert=false;$("fab").inert=false;toast("La giornata è già trascorsa.","err");return;}
  apriRichiesta(g.d);
}
let srv={giorno:null,settimana:"",id:"",busy:false,vol:new Set()};
function srvPaint(){
  $("srv-vol").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(srv.vol.has(b.dataset.v))));
  $("srv-save").disabled=srv.busy||!srv.vol.size||!$("srv-ora").value;
  $("srv-save").textContent=srv.busy?"Attendi…":srv.id?"Salva modifiche":"Salva servizio";
  $("srv-cancel").disabled=srv.busy;
}
function srvLista(){
  const box=$("srv-list");box.replaceChildren();
  serviziGiorno(srv.giorno).forEach(s=>{
    const row=document.createElement("div"),label=document.createElement("span");
    row.className="srv-edit";label.textContent=s.ora+" · "+s.volontari.map(titolo).join(", ");
    const edit=document.createElement("button"),del=document.createElement("button");
    edit.type=del.type="button";edit.textContent="Modifica";del.textContent="Elimina";edit.disabled=del.disabled=srv.busy;
    edit.addEventListener("click",()=>{srv.id=s.id;srv.vol=new Set(s.volontari);$("srv-ora").value=s.ora;$("srv-error").textContent="";srvPaint();});
    del.addEventListener("click",async()=>{if(await nativeConfirm("Il servizio delle "+s.ora+" sarà rimosso.",{title:"Eliminare il servizio?",danger:true,ok:"Elimina"}))salvaServizio(s.id);});
    row.append(label,edit,del);box.append(row);
  });
}
function apriServizio(){
  if(rolesReady&&!roleStaff())return;
  const g=giornoMenu;if(!g||!S.serviziDisponibili||g.settimana!==S.settimana||giornoPassato(g.d))return;
  giornoMenu=null;$("giorno-menu").classList.remove("aperta","chiude");$("giorno-menu-foglio").style.transform="";
  srv={giorno:g.d,settimana:g.settimana,id:"",busy:false,vol:new Set()};
  $("srv-title").textContent="Aggiungi servizio";$("srv-date").textContent=GIORNI[g.d]+" · "+dataIT(spostaData(g.settimana,g.d));
  $("srv-ora").value="";$("srv-pin").value="";$("srv-error").textContent="";
  const box=$("srv-vol");box.replaceChildren();
  S.volontari.forEach(v=>{const b=document.createElement("button");b.type="button";b.className="opz";b.dataset.v=v.nome;b.textContent=titolo(v.nome);b.addEventListener("click",()=>{if(srv.busy)return;if(srv.vol.has(v.nome))srv.vol.delete(v.nome);else srv.vol.add(v.nome);srvPaint();});box.append(b);});
  srvLista();srvPaint();apriOverlay("servizio","srv-foglio",null);
}
function chiudiServizio(){if(srv.busy)return;$("srv-pin").value="";chiudiOverlay("servizio","srv-foglio");}
async function salvaServizio(elimina=""){
  if(srv.busy)return;
  const err=$("srv-error"),pin=$("srv-pin").value.trim(),ora=$("srv-ora").value;
  if(srv.settimana!==S.settimana||giornoPassato(srv.giorno)){err.textContent="La giornata non è più disponibile.";return;}
  if(!roleStaff()&&!/^\d{4,8}$/.test(pin)){err.textContent="Inserisci il PIN (4–8 cifre).";$("srv-pin").focus();return;}
  if(!elimina&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(ora)||!srv.vol.size)){err.textContent="Specifica l’ora e almeno un volontario.";return;}
  srv.busy=true;err.textContent="";$("srv-pin").value="";srvPaint();srvLista();
  try{
    if(DEMO)throw Error("Servizi disponibili solo con il backend reale.");
    const r=await bloccoApi(elimina?"servizio_elimina":"servizio_salva",pin,{settimana:srv.settimana,data:spostaData(srv.settimana,srv.giorno),id:elimina||srv.id,ora,volontari:[...srv.vol]});
    if(!Array.isArray(r.servizi))throw Error("Risposta servizi non valida.");
    S.seq++;S.servizi=normalizzaServizi(r.servizi);disegnaTutto();
    srv.busy=false;chiudiServizio();toast(elimina?"Servizio eliminato":"Servizio salvato","ok");aggiorna();
  }catch(e){err.textContent=e.message;toast(e.message,"err");}
  finally{srv.busy=false;srvPaint();srvLista();}
}
const rq = { vol: null, giorno: null, tipo: "Spostamento", invio: false, settimana:"" };
const chiudiRichiesta = () => {if(!rq.invio) return chiudiOverlay("richiesta", "rq-foglio");};
function rqWeeks(){return [...new Set([S.settimana,S.disponibilitaProtocol?S.prenotazioni?.settimana:null].filter(Boolean))];}
function rqUnavailable(week,d){return spostaData(week,d)<giornoRoma()||availabilityHoliday(week,d)||!!availabilityAbsences(week,d)[rq.vol];}
function rqPaint() {
  const sick=rq.tipo==="Malattia";
  $("rq-note-field").hidden=sick;
  $("rq-nota").disabled=sick||rq.invio;if(sick)$("rq-nota").value="";
  if(rq.giorno!==null&&rqUnavailable(rq.settimana,rq.giorno))rq.giorno=null;
  $("rq-chi").querySelectorAll(".opz").forEach(b=>{b.setAttribute("aria-pressed",String(b.dataset.v===rq.vol));b.disabled=rq.invio;});
  $("rq-tipo").querySelectorAll(".opz").forEach(b=>{b.setAttribute("aria-pressed",String(b.dataset.t===rq.tipo));b.disabled=rq.invio;});
  $("rq-giorno").querySelectorAll(".opz").forEach(b=>{
    const d=Number(b.dataset.g),w=b.dataset.w,holiday=availabilityHoliday(w,d),absence=!!availabilityAbsences(w,d)[rq.vol],past=spostaData(w,d)<giornoRoma();
    const assigned=!!rq.vol&&weekMine(w,rq.vol).some(k=>Number(k.split("-")[0])===d);
    b.setAttribute("aria-pressed",String(rq.settimana===w&&rq.giorno===d));
    b.classList.toggle("ha",assigned);b.dataset.holiday=String(holiday);
    b.disabled=rq.invio||rqUnavailable(w,d);
    const status=holiday?"Festivo":absence?"Assenza già registrata":past?"Data trascorsa":assigned?"Turno assegnato":"Nessun turno assegnato";
    b.setAttribute("aria-label",GIORNI[d]+" "+dataIT(spostaData(w,d))+" · "+status);b.title=status;
  });
  const hint=({Permesso:"L’assenza copre l’intera giornata dopo l’approvazione.",Malattia:"L’assenza copre l’intera giornata. Non inserire dati sanitari.",Spostamento:"Richiedi il cambio della fascia oraria.",Scambio:"Proponi uno scambio con un altro volontario."})[rq.tipo];
  $("rq-context").textContent=hint+" La richiesta resta in attesa di gestione.";
  $("rq-invia").disabled=rq.invio||!rq.vol||rq.giorno===null;
  $("rq-annulla").disabled=rq.invio;
}
function apriRichiesta(giorno = null) {
  if(ospite()||senzaIdentita()||!S.pronto||rq.invio)return;
  let ultimo="";
  try{ultimo=localStorage.getItem("turni-ultimo-vol")||"";}catch(e){}
  rq.vol=authMode==="secure"?localIdentity:S.volontario||(S.volontari.some(v=>v.nome===ultimo)?ultimo:null);
  rq.settimana=S.settimana;
  $("rq-tipo").querySelectorAll("[data-t=Malattia],[data-t=Scambio]").forEach(b=>b.hidden=!S.disponibilitaProtocol);
  rq.giorno=Number.isInteger(giorno)&&giorno>=0&&giorno<=6?giorno:null;
  rq.tipo="Spostamento";
  $("rq-nota").value="";$("rq-errore").textContent="";
  $("rq-person-field").hidden=authMode==="secure";
  $("rq-chi").innerHTML=authMode==="secure"?"":S.volontari.map(v=>'<button type="button" class="opz" data-v="'+esc(v.nome)+'" aria-pressed="false">'+esc(titolo(v.nome))+'</button>').join("");
  $("rq-giorno").innerHTML=rqWeeks().map(w=>'<div class="rq-date-week"><div class="rq-date-heading"><strong>'+esc(w===S.settimana?"Questa settimana":"Prossima settimana")+'</strong><span>'+esc(periodoSettimana(w))+'</span></div><div class="rq-date-grid">'+GIORNI.map((g,d)=>'<button type="button" class="opz" data-w="'+esc(w)+'" data-g="'+d+'" aria-pressed="false"><span>'+esc(g.slice(0,3))+'</span><strong>'+esc(dataIT(spostaData(w,d)).slice(0,2))+'</strong><i aria-hidden="true"></i></button>').join("")+'</div></div>').join("")+'<div class="rq-date-legend"><i></i>Turno assegnato · Le date non disponibili sono attenuate</div>';
  rqPaint();
  apriOverlay("richiesta","rq-foglio",null);
}

async function inviaRichiesta() {
  if (rq.invio) return;
  const err = $("rq-errore");
  if (!rq.vol) { err.textContent = "Scegli il tuo cognome."; return; }
  if (rq.giorno === null) { err.textContent = "Scegli il giorno."; return; }
  err.textContent = "";
  if(rqUnavailable(rq.settimana,rq.giorno)){err.textContent="Data non disponibile.";rqPaint();return;}
  rq.invio = true;
  rqPaint();
  $("rq-invia").disabled = true;
  $("rq-annulla").disabled = true;
  $("rq-invia").textContent = "Invio…";
  try {
    const r = await richiestaApi({ azione: "richiesta_crea", settimana:rq.settimana, volontario: rq.vol, giorno: rq.giorno, tipo: rq.tipo, nota: $("rq-nota").value.trim() });
    try { localStorage.setItem("turni-ultimo-vol", rq.vol); } catch (e) { /* niente */ }
    impostaRichieste(r.richieste, true);
    rq.invio=false;
    chiudiRichiesta();
    toast("Richiesta inviata", "ok");
  } catch (e) {
    err.textContent = e.message;
  } finally {
    rq.invio = false;
    rqPaint();
    $("rq-invia").textContent = "Invia richiesta";
  }
}

// ---------- sposta un volontario da una richiesta (serve il PIN) ----------
const sp = { r: null, iniz: new Set(), sel: new Set(), invio: false, modo: "sposta", settimana: "" };
const chiudiSposta = () => chiudiOverlay("sposta", "sp-foglio");

function spOpzioni() {
  const d = Number($("sp-giorno").value);
  if (!Number.isInteger(d) || d < 0 || d > 6) return null;
  const nome = sp.r.volontario;
  const m = d + "-M", p = d + "-P";
  const presenti = weekMine(sp.settimana,nome);
  const a = presenti.includes(m), b = presenti.includes(p);
  if (a === b || availabilityBlocked(sp.settimana,nome,m)||S.nonDisp.includes(m) || S.nonDisp.includes(p)) return null;
  const da = a ? m : p, aTurno = a ? p : m;
  return { da, a: aTurno, candidati: (weekSlots(sp.settimana)[aTurno]||[]).filter(n => n !== nome && !weekMine(sp.settimana,n).includes(da)&&!availabilityBlocked(sp.settimana,n,da)) };
}
function spPaintScambio() {
  const o = spOpzioni(), partner = $("sp-partner"), precedente = partner.value;
  partner.replaceChildren(new Option("Seleziona volontario", ""));
  if(o)[...o.candidati].sort((a,b)=>Number((sp.r.candidati||[]).includes(b))-Number((sp.r.candidati||[]).includes(a))).forEach(n=>partner.add(new Option(titolo(n)+((sp.r.candidati||[]).includes(n)?" · Disponibile":""),n)));
  if (o && o.candidati.includes(precedente)) partner.value = precedente;
  partner.disabled = !o || !o.candidati.length || sp.invio;
  $("sp-scambio-info").textContent = o ? titolo(sp.r.volontario) + ": " + etichetta(o.da) + " → " + etichetta(o.a) : "Il volontario deve avere un solo turno nel giorno scelto, con entrambi i turni aperti.";
  $("sp-riepilogo").textContent = o && partner.value ? titolo(sp.r.volontario) + " ↔ " + titolo(partner.value) + ". Entrambi i turni saranno scambiati." : o && !o.candidati.length ? "Nessun volontario compatibile per questo giorno." : "Scegli il volontario con cui scambiare.";
  $("sp-conferma").textContent = "Scambia e chiudi";
  $("sp-conferma").disabled = sp.invio || !o || !o.candidati.includes(partner.value);
}
function spModo(modo) {
  if (sp.invio) return;
  sp.modo = modo;
  $("sp-griglia").hidden = modo === "scambio";
  $("sp-scambio").hidden = modo !== "scambio";
  $("sp-modo-sposta").setAttribute("aria-pressed", String(modo === "sposta"));
  $("sp-modo-scambio").setAttribute("aria-pressed", String(modo === "scambio"));
  $("sp-errore").textContent = "";
  spPaint();
}
function spPaint() {
  if (sp.modo === "scambio") { spPaintScambio(); return; }
  if(["Permesso","Malattia"].includes(sp.r.tipo)&&S.disponibilitaProtocol){$("sp-griglia").hidden=true;$("sp-riepilogo").textContent=sp.r.tipo+" per tutta la giornata: entrambi i turni saranno rimossi e la giornata bloccata per il volontario.";$("sp-conferma").textContent="Approva "+sp.r.tipo.toLowerCase();$("sp-conferma").disabled=sp.invio;return;}
  $("sp-conferma").disabled = sp.invio;
  const nome = sp.r.volontario;
  $("sp-griglia").querySelectorAll(".sp-t").forEach((b) => {
    const k = b.dataset.k;
    const on = sp.sel.has(k);
    const chiuso = S.nonDisp.includes(k)||availabilityBlocked(sp.settimana,nome,k);
    b.classList.toggle("on", on);
    b.classList.toggle("pieno", !chiuso && !sp.iniz.has(k) && (weekSlots(sp.settimana)[k]||[]).filter(n=>n!==nome).length >= S.cap);
    b.disabled = chiuso;
    b.setAttribute("aria-pressed", String(on));
  });
  const tolti = [...sp.iniz].filter((k) => !sp.sel.has(k)).sort((a, b) => ordine(a) - ordine(b));
  const aggiunti = [...sp.sel].filter((k) => !sp.iniz.has(k)).sort((a, b) => ordine(a) - ordine(b));
  let testo = "Nessuna modifica: la richiesta verrà solo chiusa.";
  if (tolti.length || aggiunti.length) {
    const parti = [];
    if (tolti.length) parti.push("Tolto: " + tolti.map(etichetta).join(", "));
    if (aggiunti.length) parti.push("Aggiunto: " + aggiunti.map(etichetta).join(", "));
    testo = parti.join(". ") + ".";
    const pieni = aggiunti.filter((k) => (weekSlots(sp.settimana)[k]||[]).filter(n=>n!==nome).length >= S.cap);
    if (pieni.length) testo += " Attenzione: " + pieni.map(etichetta).join(", ") + (pieni.length > 1 ? " sono pieni e diventeranno straordinari." : " è pieno e diventerà straordinario.");
  }
  $("sp-riepilogo").textContent = testo;
  $("sp-conferma").textContent = tolti.length || aggiunti.length ? "Sposta e chiudi richiesta" : "Chiudi richiesta";
}

function apriSposta(id) {
  if(rolesReady&&!roleStaff())return;
  const r = (S.richieste || []).find((x) => x.id === id);
  if (!r || r.stato !== "aperta") { toast("Questa richiesta non è più da gestire", "err"); return; }
  sp.r = r;
  sp.settimana = r.settimana||S.settimana;
  sp.iniz = new Set(weekMine(sp.settimana,r.volontario));
  sp.sel = new Set(sp.iniz);
  if(["Permesso","Malattia"].includes(r.tipo))for(const k of sp.sel)if(Number(k[0])===r.giorno)sp.sel.delete(k);
  $("sp-titolo").textContent = "Sposta " + titolo(r.volontario);
  $("sp-info").innerHTML = fraseRichiesta(r) + (r.nota ? ". Motivo: \u201c" + esc(r.nota) + "\u201d" : "") + (roleStaff()?". Tocca i turni per spostarlo, poi conferma.":". Tocca i turni per spostarlo, poi conferma con il PIN.");
  $("sp-griglia").innerHTML = GIORNI.map((g, d) => '<div class="sp-riga' + (d === r.giorno ? " richiesto" : "") + '"><span class="sp-g">' + g.slice(0, 3) + "</span>" +
    ["M", "P"].map((t) => '<button type="button" class="sp-t" data-k="' + d + "-" + t + '">' + (t === "M" ? "Mattina" : "Pomeriggio") + "</button>").join("") + "</div>").join("");
  $("sposta").classList.remove("sp-pin-fallback");
  $("sp-pin").value = "";
  $("sp-errore").textContent = "";
  $("sp-giorno").replaceChildren(...GIORNI.map((g,d) => new Option(g + (sp.settimana ? " " + dataIT(spostaData(sp.settimana,d)).slice(0,5) : ""), String(d))));
  $("sp-giorno").value = String(r.giorno);
  $("sp-partner").replaceChildren();
  $("sp-modalita").hidden = r.tipo !== "Spostamento";
  spModo(r.tipo==="Scambio"||r.tipo==="Spostamento"&&r.candidati?.length?"scambio":"sposta");
  apriOverlay("sposta", "sp-foglio", null);
}

async function confermaSposta() {
  if (sp.invio || !sp.r) return;
  const pin = $("sp-pin").value.trim();
  const err = $("sp-errore");
  if ((!roleStaff()||$("sposta").classList.contains("sp-pin-fallback"))&&!/^\d{4,8}$/.test(pin)) { err.textContent = "Inserisci il PIN: da 4 a 8 cifre."; $("sp-pin").focus(); return; }
  if (![S.settimana,S.prenotazioni?.settimana].includes(sp.settimana)) { err.textContent = "La settimana è cambiata. Riapri la richiesta."; return; }
  const scambio = sp.modo === "scambio" ? spOpzioni() : null;
  const partner = $("sp-partner").value;
  if (sp.modo === "scambio" && (!scambio || !scambio.candidati.includes(partner))) { err.textContent = "Scegli un volontario compatibile."; return; }
  sp.invio = true;
  $("sp-conferma").disabled = true;
  $("sp-annulla").disabled = true;
  const etichettaBtn = $("sp-conferma").textContent;
  $("sp-conferma").textContent = "Verifica…";
  try {
    const modificato = sp.sel.size !== sp.iniz.size || [...sp.sel].some((k) => !sp.iniz.has(k));
    const nome = titolo(sp.r.volontario);
    const r = await richiestaApi(scambio ? { azione: "richiesta_scambia", id: sp.r.id, pin, settimana: sp.settimana, partner, da: scambio.da, a: scambio.a } : { azione: "richiesta_gestisci", id: sp.r.id, pin, settimana:sp.settimana, turni: [...sp.sel] });
    impostaRichieste(r.richieste, true);
    chiudiSposta();
    toast(scambio ? "Scambio effettuato" : modificato ? nome + " spostato" : "Richiesta chiusa", "ok");
    aggiorna(); // rilegge i turni: la settimana si aggiorna
  } catch (e) {
    if (roleStaff() && /\bpin\b/i.test(e.message) && /errat|invalid|non valid|richiest|mancant|inserisc|necessari/i.test(e.message)) {
      $("sposta").classList.add("sp-pin-fallback");
      err.textContent = pin ? e.message + " Riprova con il PIN corretto." : "Il server richiede ancora il PIN. Inseriscilo e conferma di nuovo.";
      $("sp-pin").focus();
      $("sp-pin").select();
    } else {
      err.textContent = e.message;
    }
  } finally {
    sp.invio = false;
    $("sp-conferma").disabled = false;
    $("sp-annulla").disabled = false;
    $("sp-conferma").textContent = etichettaBtn;
    if (sp.modo === "scambio") spPaintScambio();
  }
}

