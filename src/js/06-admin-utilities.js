// ---------- conteggio ore (tab) ----------
const ORE_ORDINE = ["PARISI", "VALENTI", "CUTTITTA", "NASTASI", "SPINELLA", "OLIVERI", "VITRANO"];
const MESI_LUNGHI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const ore = { righe: null, mesi: [], mese: null, val: {}, srv: {}, coda: {}, attivo: {}, sett: 25, costruita: false, selezione: false };
const MENO = "\u2212";
const fmtOre = (n) => String(Math.round(n * 100) / 100).replace(".", ",");
const chiaveOre = (nome, mese) => nome + "|" + mese;
const etichettaMese = (k) => { const q = k.split("-"); const m = MESI_LUNGHI[Number(q[1]) - 1]; return m.charAt(0).toUpperCase() + m.slice(1) + " " + q[0]; };
const meseOggi = () => { const d = new Date(); return d.getFullYear() + "-" + p2(d.getMonth() + 1); };
const giornoSett = (d) => (d.getDay() + 6) % 7; // 0 = lunedì

// Il mese è un periodo di rendicontazione, non un obbligo orario.
// Il riferimento grafico conta soltanto le settimane intere (lunedì-domenica).
function oreCalcolo(chiave) {
  const q = chiave.split("-").map(Number);
  const nGiorni = new Date(q[0], q[1], 0).getDate();
  let intere = 0;
  for (let g = 1; g + 6 <= nGiorni; g++) {
    if (giornoSett(new Date(q[0], q[1] - 1, g)) === 0) intere++;
  }
  return { intere, divisi: nGiorni - intere * 7, riferimento: intere * ore.sett };
}

function costruisciSelezioneMese() {
  $("ore-select").innerHTML = ore.mesi.map((k) => '<option value="' + k + '">' + etichettaMese(k) + "</option>").join("");
  if (!ore.mese || !ore.mesi.includes(ore.mese)) {
    const oggi = meseOggi();
    ore.mese = ore.mesi.includes(oggi) ? oggi : (oggi < ore.mesi[0] ? ore.mesi[0] : ore.mesi[ore.mesi.length - 1]);
  }
  ore.selezione = true;
}

function costruisciOre() {
  const presenti = ore.righe.map((r) => r.volontario);
  const nomi = ORE_ORDINE.filter((n) => presenti.includes(n)).concat(presenti.filter((n) => !ORE_ORDINE.includes(n)));
  $("ore-lista").innerHTML = nomi.map((n) =>
    '<div class="ore-riga" data-n="' + esc(n) + '">' +
      '<div class="ore-testa"><strong>' + esc(titolo(n)) + '</strong><span class="ore-tot"><b></b><span class="ore-obj"></span></span></div>' +
      '<div class="ore-barra"><i></i><span class="tacca"></span></div>' +
      '<div class="ore-sotto"><span class="ore-mancano"></span><span class="ore-prec"></span></div>' +
      '<div class="ore-ctrl">' +
        '<button type="button" data-d="-5" aria-label="Togli 5 ore a ' + esc(titolo(n)) + '">' + MENO + "5</button>" +
        '<button type="button" data-d="-1" aria-label="Togli 1 ora a ' + esc(titolo(n)) + '">' + MENO + "1</button>" +
        '<input type="text" inputmode="decimal" autocomplete="off" aria-label="Ore di ' + esc(titolo(n)) + '">' +
        '<button type="button" class="piu" data-d="1" aria-label="Aggiungi 1 ora a ' + esc(titolo(n)) + '">+1</button>' +
        '<button type="button" class="piu" data-d="5" aria-label="Aggiungi 5 ore a ' + esc(titolo(n)) + '">+5</button>' +
      "</div></div>").join("");
  ore.costruita = true;
}

function paintOre() {
  if (!ore.righe || !ore.mesi.length) {
    $("ore-lista").innerHTML = '<p class="ore-info">Conteggio ore non disponibile. È necessario aggiornare il backend.</p>';
    ore.costruita = false;
    ore.selezione = false;
    return;
  }
  if (!ore.selezione) costruisciSelezioneMese();
  if (!ore.costruita) costruisciOre();
  const calc = oreCalcolo(ore.mese);
  const i = ore.mesi.indexOf(ore.mese);
  const prec = i > 0 ? ore.mesi[i - 1] : null;
  $("ore-select").value = ore.mese;
  $("ore-prec").disabled = i <= 0;
  $("ore-succ").disabled = i >= ore.mesi.length - 1;
  $("ore-obiettivo").innerHTML = "<strong>" + fmtOre(ore.sett) + " ore a settimana</strong><span>" + etichettaMese(ore.mese) + ": riferimento " + fmtOre(calc.riferimento) + " h (" + calc.intere + " settimane intere)</span>";
  $("ore-info").textContent = "Il totale mensile riporta le ore registrate. Il riferimento considera solo le settimane intere; non è una verifica delle " + ore.sett + " ore previste per ciascuna settimana.";
  $("ore-reset").textContent = "Azzera " + etichettaMese(ore.mese).toLowerCase();
  $("ore-lista").querySelectorAll(".ore-riga").forEach((riga) => {
    const n = riga.dataset.n;
    const v = ore.val[chiaveOre(n, ore.mese)] || 0;
    riga.querySelector(".ore-tot b").textContent = fmtOre(v);
    riga.querySelector(".ore-obj").textContent = " h";
    const barra = riga.querySelector(".ore-barra i");
    barra.style.width = Math.min(100, calc.riferimento ? (v / calc.riferimento) * 100 : 0) + "%";
    barra.classList.remove("ok"); // il totale mensile non certifica le singole settimane
    riga.querySelector(".tacca").style.display = "none";
    riga.querySelector(".ore-mancano").textContent = "Rif. " + fmtOre(calc.riferimento) + " h (indicativo)";
    riga.querySelector(".ore-prec").textContent = prec ? etichettaMese(prec).split(" ")[0] + ": " + fmtOre(ore.val[chiaveOre(n, prec)] || 0) + " h" : "";
    const inp = riga.querySelector("input");
    if (document.activeElement !== inp) inp.value = fmtOre(v);
  });
}

// Dati dal server. Chi ha tocchi ancora in coda tiene il valore "ottimistico" finché il server non risponde.
function impostaOre(st, kOk) {
  ore.sett = st.oreSettimanali || 25;
  ore.mesi = st.oreMesi || [];
  ore.righe = st.ore;
  st.ore.forEach((r) => {
    ore.mesi.forEach((m) => {
      const k = chiaveOre(r.volontario, m);
      ore.srv[k] = (r.mesi && r.mesi[m]) || 0;
      const libero = !(ore.coda[k] || []).length && (!ore.attivo[k] || k === kOk);
      if (libero) ore.val[k] = ore.srv[k];
    });
  });
  paintOre();
}

async function oreApi(corpo) {
  if (DEMO) return demoOreApi(corpo);
  const r = await fetchJson(URL_SCRIPT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(r.errore || "Operazione non riuscita.");
  return r;
}

// Le operazioni su una persona e un mese partono una alla volta e in ordine; i +1 ravvicinati si fondono in un'unica richiesta
function accoda(op) {
  const k = chiaveOre(op.nome, op.mese);
  const q = (ore.coda[k] = ore.coda[k] || []);
  const ultimo = q[q.length - 1];
  if (op.azione === "ore_incrementa" && ultimo && ultimo.azione === "ore_incrementa") ultimo.delta += op.delta;
  else if (op.azione === "ore_imposta") { q.length = 0; q.push(op); }
  else q.push(op);
  avviaCoda(k);
}

async function avviaCoda(k) {
  if (ore.attivo[k]) return;
  ore.attivo[k] = true;
  let fallito = false;
  while ((ore.coda[k] || []).length) {
    const op = ore.coda[k].shift();
    try {
      const r = await oreApi({ azione: op.azione, volontario: op.nome, mese: op.mese, delta: op.delta, valore: op.valore });
      impostaOre(r, k);
    } catch (e) {
      toast(e.message, "err");
      ore.coda[k].length = 0;
      fallito = true;
    }
  }
  ore.attivo[k] = false;
  if (fallito) { ore.val[k] = ore.srv[k] || 0; paintOre(); aggiorna(); }
}

function modificaOre(nome, d) {
  const k = chiaveOre(nome, ore.mese);
  const vecchio = ore.val[k] || 0;
  const nuovo = Math.min(999, Math.max(0, Math.round((vecchio + d) * 100) / 100));
  if (nuovo === vecchio) return;
  ore.val[k] = nuovo;
  paintOre();
  accoda({ azione: "ore_incrementa", nome, mese: ore.mese, delta: Math.round((nuovo - vecchio) * 100) / 100 });
}

function impostaOreManuale(nome, inp) {
  const k = chiaveOre(nome, ore.mese);
  const t = inp.value.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) { toast("Scrivi un numero di ore, per esempio 12 o 7,5", "err"); inp.value = fmtOre(ore.val[k] || 0); return; }
  const v = Number(t);
  if (v === (ore.val[k] || 0)) { inp.value = fmtOre(v); return; }
  ore.val[k] = v;
  paintOre();
  accoda({ azione: "ore_imposta", nome, mese: ore.mese, valore: v });
}

function vaiMese(delta) {
  const i = ore.mesi.indexOf(ore.mese) + delta;
  if (i < 0 || i >= ore.mesi.length) return;
  ore.mese = ore.mesi[i];
  paintOre();
}

// ---------- menu utilità (tenda) ----------
function aggiornaAdminSettimana() {
  const iso = $("admin-settimana").value;
  $("admin-sett-anteprima").textContent = settimanaValida(iso) ? periodoSettimana(iso) : "Seleziona un lunedì valido.";
  $("admin-sett-salva").disabled = ccBusy;
}
function passoAdminSettimana(delta) {
  const iso = $("admin-settimana").value;
  $("admin-settimana").value = spostaData(settimanaValida(iso) ? iso : lunediDi(giornoRoma()), delta * 7);
  aggiornaAdminSettimana();
}
async function salvaAdminSettimana() {
  const iso=$("admin-settimana").value;
  if(ccBusy)return;
  if(!settimanaValida(iso)){ccFeedback("Seleziona un lunedì valido.","err");return;}
  if(iso===S.settimana){ccFeedback("Questa settimana è già attiva.","err");return;}
  await ccExecute("admin_settimana",{settimana:iso},$("admin-sett-salva"));
}
const CC_PRIORITA={info:"Informazione",importante:"Importante",emergenza:"Emergenza"};
function ccPrioritaValida(v){return Object.prototype.hasOwnProperty.call(CC_PRIORITA,v)?v:"info";}
let ccPriorita="info";
function ccSetPriorita(v){ccPriorita=ccPrioritaValida(v);document.querySelectorAll("#cc-priority [data-priority]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.priority===ccPriorita)));const p=$("cc-preview");p.dataset.priority=ccPriorita;p.querySelector("strong").textContent=CC_PRIORITA[ccPriorita];p.querySelector("p").textContent=$("cc-annuncio").value||"Anteprima del messaggio";const b=document.querySelector('#admin [data-cc="cc_annuncio"]');if(!ccBusy)b.textContent=$("cc-annuncio").value.trim()?"Pubblica annuncio":"Rimuovi annuncio";}
function ccFeedback(msg,state){$("cc-status").textContent=msg;$("cc-feedback").dataset.state=state;$("cc-retry").hidden=state!=="err"||ccLoaded;if(state!=="wait"&&ccPage!=="home")toast(msg,state);}
let ccPage="home",ccHomeScroll=0,ccPageOrigin=null;
const ccPageNames={"notifications":"Centro notifiche","week":"Prenotazioni","override":"Assegnazioni","config":"Configurazione","roster":"Volontari","notice":"Annunci","snapshot":"Snapshot","log":"Registro","diagnostics":"Diagnostica","performance":"Prestazioni backend","test":"Test","roles":"Ruoli","licenses":"Licenze","services":"Servizi","danger":"Danger zone"};
function ccNavigate(page,restore=true){
  if(authRole==="moderator"&&page!=="notifications"&&page!=="home")return;
  if(page!=="home"&&!ccPageNames[page]||page==="roles"&&!roleAdmin()||page===ccPage&&restore)return;
  const root=$("admin"),home=$("cc-home"),fragments=$("cc-fragments");
  if(ccPage==="home"&&page!=="home"){ccHomeScroll=root.scrollTop;ccPageOrigin=document.activeElement;}
  ccPage=page;root.dataset.ccPage=page;home.hidden=page!=="home";fragments.hidden=page==="home";
  for(const el of fragments.querySelectorAll("[data-cc-fragment]"))el.hidden=el.dataset.ccFragment!==page;
  $("admin-titolo").textContent=page==="home"?"Control Center":ccPageNames[page];$("cc-nav-label").textContent=page==="home"?"AREA RISERVATA":"CONTROL CENTER";
  $("admin-chiudi").setAttribute("aria-label",page==="home"?"Chiudi area riservata":"Torna al Control Center");$("admin-chiudi").querySelector("path").setAttribute("d",page==="home"?"m6 6 12 12M18 6 6 18":"m15 18-6-6 6-6");
  const target=page==="home"?home:fragments.querySelector('[data-cc-fragment="'+page+'"]');target.classList.remove("cc-page-enter","cc-page-back");void target.offsetWidth;target.classList.add(page==="home"&&restore?"cc-page-back":"cc-page-enter");
  root.scrollTop=page==="home"&&restore?ccHomeScroll:0;
  if(restore){if(page==="home"&&ccPageOrigin?.isConnected)ccPageOrigin.focus({preventScroll:true});else $("admin-titolo").focus({preventScroll:true});}
  if(["week","override","config","roster","notice","snapshot","log","danger"].includes(page)&&!ccLoaded&&!ccBusy&&roleAdmin())void ccExecute("cc_read",{},null);
  if(page==="performance"){perfDashboardPaint();if(!$("ios-lab-card").hidden)iosLabPaint();}
  if(page==="notifications")void notifyLoad();
  if(page==="roles"&&!$("roles-list").children.length&&!$("roles-load").disabled)rolesLoad();
  if(page==="licenses"&&!authAdminData&&!authAdminBusy&&!ccBusy)authAdminRequest("auth_admin_list");
  if(page==="services"&&!profData&&!profBusy&&!ccBusy)profRequest("profili_read");
}
let notifyData=null,notifyBusy=false;
async function notifyApi(azione,extra={}){const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione,...extra})});if(!j.ok)throw Error(j.errore||"Operazione non riuscita.");return j;}
function notifyPaint(){
 const mode=$("notify-mode").value;$("notify-people").hidden=mode!=="selected";$("notify-shift-wrap").hidden=mode!=="shift";
 $("notify-preview-title").textContent=$("notify-title").value||"Titolo";$("notify-preview-body").textContent=$("notify-body").value||"Messaggio";
 const names=[...$("notify-people").querySelectorAll("input:checked")],n=mode==="selected"?names.length:mode==="shift"?(S.slot[$("notify-shift").value]||[]).length:mode==="all"?(notifyData?.volontari.length||0):null;
 $("notify-send").textContent=notifyBusy?"Attendi…":"Invia notifica"+(n===null?"":" · "+n);$("notify-send").disabled=notifyBusy||!notifyData?.configured||!$("notify-title").value.trim()||!$("notify-body").value.trim()||n===0;$("notify-refresh").disabled=notifyBusy;
}
async function notifyLoad(){
 if(notifyBusy||!roleStaff())return;notifyBusy=true;notifyPaint();$("notify-status").textContent="Caricamento…";
 try{const j=await notifyApi("notify_read");notifyData=j;const old=new Set([...$("notify-people").querySelectorAll("input:checked")].map(b=>b.value));$("notify-people").replaceChildren(...j.volontari.map(n=>{const l=profMake("label","cc-check"),i=document.createElement("input");i.type="checkbox";i.value=n;i.checked=old.has(n);l.append(i,document.createTextNode(titolo(n)+" · "+(j.counts[n]||0)+" disp."));return l;}));
 const sel=$("notify-shift"),prior=sel.value;sel.replaceChildren(...GIORNI.flatMap((g,d)=>["M","P"].map(t=>new Option(g+" · "+(t==="M"?"Mattina":"Pomeriggio"),d+"-"+t))));if(prior)sel.value=prior;
 $("notify-history").replaceChildren(...j.history.map(r=>{const el=profMake("div","prof-member-card");el.append(profMake("strong","",r.title),profMake("small","prof-note",new Date(r.date).toLocaleString("it-IT")+" · "+r.actor),profMake("p","prof-note",r.target),profMake("small","prof-note",r.accepted+"/"+r.devices+" accettati · "+r.failed+" falliti · "+r.status));return el;}));if(!j.history.length)$("notify-history").textContent="Nessun invio registrato.";
 $("notify-status").textContent=j.configured?"Gateway configurato · "+Object.values(j.counts).reduce((a,b)=>a+b,0)+" dispositivi attivi":"Gateway non configurato.";
 }catch(e){notifyData=null;$("notify-status").textContent=e.message;}finally{notifyBusy=false;notifyPaint();}
}
async function notifyManualSend(){
 if(notifyBusy||!roleStaff()||$("notify-send").disabled)return;
 const extra={mode:$("notify-mode").value,names:[...$("notify-people").querySelectorAll("input:checked")].map(b=>b.value),shift:$("notify-shift").value,settimana:S.settimana,title:$("notify-title").value.trim(),body:$("notify-body").value.trim(),tab:$("notify-tab").value};
 if(!await nativeConfirm("Inviare ai destinatari selezionati?",{title:"Invia notifica",ok:"Invia"}))return;
 notifyBusy=true;notifyPaint();try{const j=await notifyApi("notify_send",extra);$("notify-status").textContent=j.uncertain?"Esito incerto: verifica il registro.":j.accepted+"/"+j.devices+" dispositivi accettati · "+j.failed+" falliti"+(j.logged?"":" · Registro non aggiornato");if(!j.uncertain)$("notify-body").value="";}catch(e){$("notify-status").textContent=e.message+" Verifica il registro prima di riprovare.";}finally{notifyBusy=false;notifyPaint();}
}
async function notifyRequestAction(id,action,btn){
 const r=(S.richieste||[]).find(x=>x.id===id);if(!r||r.stato!=="aperta")return;
 if(action==="reject"&&!await nativeConfirm("Rifiutare senza modificare i turni?",{title:"Rifiuta richiesta",danger:true,ok:"Rifiuta"}))return;
 btn.disabled=true;try{const j=await richiestaApi({azione:action==="reject"?"richiesta_rifiuta":"richiesta_candidatura",id,settimana:r.settimana||S.settimana,disponibile:!(r.candidati||[]).includes(localIdentity)});impostaRichieste(j.richieste,true);toast("Richiesta aggiornata","ok");}catch(e){toast(e.message,"err");}finally{btn.disabled=false;}
}
for(const id of ["notify-mode","notify-people","notify-shift","notify-title","notify-body"])$(id).addEventListener("input",notifyPaint);
$("notify-refresh").onclick=notifyLoad;$("notify-send").onclick=notifyManualSend;
function ccBack(){if(authRole==="moderator"){chiudiAdmin();return;}if(ccPage!=="home"){ccNavigate("home");return;}chiudiAdmin();}
$("cc-home").addEventListener("click",e=>{const b=e.target.closest("[data-cc-page]");if(b)ccNavigate(b.dataset.ccPage);});
$("cc-refresh").onclick=$("cc-retry").onclick=()=>ccExecute("cc_read",{},$("cc-refresh"));
function ccSuccess(azione,d){
  if(azione==="cc_reset"&&bookingV2())return "Programma selezionato azzerato";
  if(azione==="cc_annuncio")return d.annuncio.trim()?"Annuncio pubblicato · "+CC_PRIORITA[d.annuncioPriorita]:"Annuncio rimosso";
  return ({cc_read:"Configurazione aggiornata",prenotazioni_apri:"Prenotazioni aperte",admin_settimana:"Settimana attiva aggiornata",cc_override:"Assegnazioni di "+d.volontario+" salvate",cc_config:"Configurazione salvata",cc_roster:"Elenco volontari aggiornato",cc_snapshot:"Snapshot creato",cc_restore:"Snapshot ripristinato",cc_newweek:"Nuova settimana inizializzata",cc_generate:"Turni generati",cc_reset:"Turni e richieste azzerati"})[azione]||"Operazione completata";
}
function ccSetBusy(busy,button){ccBusy=busy;$("admin").dataset.ccLoading=String(busy);$("cc-refresh").disabled=busy;$("cc-retry").disabled=busy;document.querySelectorAll("#admin [data-cc],#cc-carica,#admin-sett-salva").forEach(b=>{b.disabled=busy;});if(button&&button!==$("cc-refresh")){if(busy){button.dataset.original=button.textContent;button.textContent="Attendi…";button.classList.add("cc-wait");}else{button.textContent=button.dataset.original||button.textContent;button.classList.remove("cc-wait");delete button.dataset.original;}}if(!busy)aggiornaAdminSettimana();}
let ccBusy = false, ccLoaded = false, ccPin="", ccSession=0, ccResolve=null, ccFocus=null, ccExpiry=null;
function ccAuthorized(){return $("admin").classList.contains("aperta")&&(rolesReady?roleAdmin():!!ccPin);}
function ccMasterPopup(label){
  if(roleAdmin())return Promise.resolve("");
  if(ccResolve)return Promise.resolve(null);
  ccFocus=document.activeElement;
  $("cc-master-desc").textContent=label+". Conferma con la password Master.";
  $("cc-master-password").value="";$("cc-master-error").textContent="";
  $("cc-master-dialog").hidden=false;$("admin").inert=true;
  return new Promise(resolve=>{ccResolve=resolve;$("cc-master-password").focus();});
}
function ccMasterClose(value){
  const done=ccResolve;ccResolve=null;
  $("cc-master-password").value="";$("cc-master-error").textContent="";
  $("cc-master-dialog").hidden=true;$("admin").inert=false;
  if(ccFocus&&ccFocus.isConnected)ccFocus.focus({preventScroll:true});ccFocus=null;
  if(done)done(value);
}
async function ccExecute(azione,d,button){
  if(ccBusy||!ccAuthorized())return;
  const session=ccSession,pin=ccPin;
  if(azione!=="cc_read"&&!ccLoaded){ccFeedback("Configurazione non disponibile. Riprova dalla diagnostica.","err");return;}
  ccSetBusy(true,button);
  try{
    if(!roleAdmin()&&azione!=="cc_read"&&azione!=="prenotazioni_apri"){
      const passwordMaster=await ccMasterPopup(button?.dataset.original||"Conferma operazione");
      if(session!==ccSession||document.hidden)return;
      if(passwordMaster===null){ccFeedback("Operazione annullata.","info");return;}
      d.passwordMaster=passwordMaster;
    }
    ccFeedback(azione==="cc_read"?"Caricamento configurazione…":"Operazione in corso…","wait");
    const t=performance.now();let response;
    try{response=await bloccoApi(azione,pin,d);}finally{delete d.passwordMaster;}
    if(session!==ccSession||!$("admin").classList.contains("aperta"))return;
    if(azione==="admin_settimana"){
      if(!settimanaValida(response.settimana))throw Error("Risposta non valida.");
      ++S.seq;S.settimana=response.settimana;S.sel=new Set(S.saved);disegnaTutto();
    }else ccRender(response);
    if(azione!=="cc_read")await aggiorna();
    if(session!==ccSession)return;
    ccKpi();bookingAdminRefresh();
    if(azione==="cc_read")$("cc-diagnostica").textContent += " · "+Math.round(performance.now()-t)+" ms";
    ccFeedback(ccSuccess(azione,d),"ok");
  }catch(e){if(session===ccSession)ccFeedback(e.message,"err");}
  finally{ccSetBusy(false,button);bookingAdminRefresh();}
}
function ccChecks(id, selected) {
  $(id).replaceChildren();
  GIORNI.forEach((g,d)=>["M","P"].forEach(t=>{
    const k=d+"-"+t, lab=document.createElement("label"), input=document.createElement("input");
    lab.className="cc-check";input.type="checkbox";input.value=k;input.checked=selected.includes(k);
    lab.append(input,document.createTextNode(g.slice(0,3)+" "+t));$(id).append(lab);
  }));
}
function u4FilterAdmin(){
 const input=$("u4-admin-search"),result=$("u4-admin-results");if(!input||!result)return;
 const q=input.value.trim().toLocaleLowerCase("it");let n=0;
 for(const tile of $("cc-home").querySelectorAll("[data-cc-page]")){
  const match=!q||tile.textContent.toLocaleLowerCase("it").includes(q);
  tile.toggleAttribute("data-u4-filtered",!match);
  if(match&&!tile.hidden)n++;
 }
 result.textContent=q?n+" strumenti trovati":"";
}
$("u4-admin-search").addEventListener("input",u4FilterAdmin);
function ccKpi(){
  const k=$("cc-kpi");k.replaceChildren();
  const week=$("u4-admin-week");if(week)week.textContent=S.settimana?periodoSettimana(S.settimana):"Settimana non disponibile";
  [["Volontari",S.volontari.length],["Posti occupati",Object.values(S.slot).reduce((a,x)=>a+x.length,0)],["Richieste aperte",(S.richieste||[]).filter(r=>r.stato==="aperta").length],["Prenotazioni",bookingV2()?(S.prenotazioni?.aperte?"Aperte":"Chiuse"):(S.bloccati?"Bloccato":"Aperto")]].forEach(([a,b])=>{
    const el=document.createElement("div"),v=document.createElement("strong");el.className="cc-kpi";v.textContent=b;el.append(document.createTextNode(a),v);k.append(el);
  });
  $("cc-diagnostica").textContent="Backend: "+(S.versione||"non disponibile")+" · Settimana: "+periodoSettimana(S.settimana);
}
function ccRender(r){
  if (!r.config) throw new Error("Aggiorna il backend Control Center.");
  ccLoaded=true;
  const c=r.config;
  $("cc-cap").value=c.capacita;$("cc-ore").checked=c.ore;$("cc-manutenzione").checked=c.manutenzione;
  $("cc-roster").value=c.volontari.join("\n");$("cc-annuncio").value=c.annuncio||"";ccSetPriorita(c.annuncioPriorita);
  ccChecks("cc-chiusi",c.chiusi);
  $("cc-snapshot").replaceChildren(new Option("Seleziona snapshot",""),...(r.snapshots||[]).map(x=>new Option(x.settimana+" · "+x.motivo+" · "+x.data,x.id)));
  queuePickers();
  $("cc-log").textContent=(r.log||[]).map(x=>x.join(" · ")).join("\n")||"Nessuna operazione registrata.";
}
async function ccAction(azione,button){
  if(ccBusy)return;
  if(["cc_config","cc_roster","cc_annuncio","cc_restore"].includes(azione)&&!ccLoaded){ccFeedback("Configurazione non disponibile. Riprova dalla diagnostica.","err");return;}
  const nextTarget=bookingV2()&&((azione==="cc_override"&&$("booking-admin-target").value==="next")||(["cc_reset","cc_generate"].includes(azione)&&$("booking-danger-target").value==="next"));
  const d={settimana:nextTarget?S.prenotazioni?.settimana:S.settimana};
  if(azione==="cc_override"&&$("cc-override").dataset.week!==d.settimana){bookingAdminChecks();ccFeedback("La settimana è cambiata. Controlla nuovamente le assegnazioni.","err");return;}
  const checked=id=>Array.from($(id).querySelectorAll("input:checked"),x=>x.value);
  if(azione==="cc_config"){const cap=Number($("cc-cap").value);if(!Number.isInteger(cap)||cap<1||cap>20){ccFeedback("Inserisci una capienza intera da 1 a 20.","err");return;}Object.assign(d,{capacita:cap,chiusi:checked("cc-chiusi"),ore:$("cc-ore").checked,manutenzione:$("cc-manutenzione").checked});}
  if(azione==="cc_override"){if(!$("cc-vol").value){ccFeedback("Seleziona prima un volontario.","err");return;}Object.assign(d,{volontario:$("cc-vol").value,turni:checked("cc-override")});}
  if(azione==="cc_roster"){d.volontari=$("cc-roster").value.split("\n").map(x=>x.trim().toUpperCase()).filter(Boolean);if(!d.volontari.length){ccFeedback("Inserisci almeno un volontario.","err");return;}if(new Set(d.volontari).size!==d.volontari.length){ccFeedback("Rimuovi i cognomi duplicati.","err");return;}}
  if(azione==="cc_annuncio"){d.annuncio=$("cc-annuncio").value.trim();d.annuncioPriorita=ccPriorita;}
  if(azione==="cc_restore"){d.id=$("cc-snapshot").value;if(!d.id){ccFeedback("Seleziona uno snapshot.","err");return;}d.conferma=await nativeWord("RIPRISTINA");if(d.conferma!=="RIPRISTINA"){ccFeedback(d.conferma===null?"Ripristino annullato.":"Conferma non valida: digita RIPRISTINA.",""+(d.conferma===null?"info":"err"));return;}}
  if(["cc_newweek","cc_reset","cc_generate"].includes(azione)){const parola=azione==="cc_generate"?"GENERA":"AZZERA";d.conferma=await nativeWord(parola);if(d.conferma!==parola){ccFeedback(d.conferma===null?"Operazione annullata.":"Conferma non valida: digita "+parola+".",d.conferma===null?"info":"err");return;}}
  await ccExecute(azione,d,button);
}

function apriAuthTest(){
  if(!$("admin").classList.contains("aperta")||!ccAuthorized()||ccBusy||!$("cc-master-dialog").hidden)return;
  $("auth-test").hidden=false;$("auth-test").scrollTop=0;$("admin").inert=true;
  $("auth-test-close").focus({preventScroll:true});
}
function chiudiAuthTest(restoreFocus=true){
  if($("auth-test").hidden)return;
  $("auth-test").hidden=true;$("admin").inert=false;
  if(restoreFocus&&$("admin").classList.contains("aperta"))$("auth-test-open").focus({preventScroll:true});
}
$("auth-test-open").addEventListener("click",apriAuthTest);
$("auth-test-close").addEventListener("click",()=>chiudiAuthTest());
function apriAdmin(pin) {
  if(ccBusy||(rolesReady?!roleStaff():!/^\d{4,8}$/.test(pin||"")))return;
  $("roles-admin").hidden=!roleAdmin();$("cc-roles-tile").hidden=!roleAdmin();$("roles-list").replaceChildren();$("roles-status").textContent="";$("roles-load").disabled=false;ccHomeScroll=0;ccNavigate("home",false);$("cc-access-note").textContent=roleAdmin()?"Accesso autorizzato · Admin":"Consultazione con PIN; modifiche con password Master.";
  ccPin=roleAdmin()?"":pin;++ccSession;clearTimeout(ccExpiry);ccExpiry=setTimeout(()=>{if($("admin").classList.contains("aperta"))chiudiAdmin();},10*60*1000);
  $("admin").scrollTop=0;ccSetPriorita("info");
  ccLoaded=false;ccFeedback("Configurazione disponibile nelle sezioni dedicate.","info");
  ccKpi();
  if($("u4-admin-search")){$("u4-admin-search").value="";u4FilterAdmin();}
  $("cc-vol").replaceChildren(...S.volontari.map(v=>new Option(titolo(v.nome),v.nome)));
  $("booking-admin-target").value="active";$("booking-danger-target").value="active";bookingAdminChecks();bookingAdminRefresh();
  ccChecks("cc-chiusi",S.nonDisp);
  $("admin").classList.add("aperta");document.body.classList.add("cc-open");
  $("admin-settimana").value = S.settimana || lunediDi(giornoRoma());
  $("admin-settimana-attiva").textContent = periodoSettimana(S.settimana);
  $("admin-errore").textContent = "";
  aggiornaAdminSettimana();
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  $("admin-chiudi").focus({ preventScroll: true });
  if(!rolesReady)ccExecute("cc_read",{},null);else if(!roleAdmin()){ccFeedback("Accesso moderator","ok");ccNavigate("notifications",false);}
}
function chiudiAdmin() {
  authAdminReset();
  profResetAdmin();
  chiudiAuthTest(false);
  document.body.classList.remove("cc-open");clearTimeout(tt);$("toast").className="";
  ccPin="";++ccSession;clearTimeout(ccExpiry);ccLoaded=false;ccMasterClose(null);
  $("admin").classList.remove("aperta");
  document.body.style.overflow = "";
  $("app").inert = false;
  $("fab").inert = false;
  (document.documentElement.dataset.ui4==="1"&&!ospite()&&!minimalAttiva()?document.querySelector('[data-u4-top="apri-tenda"]'):$("apri-tenda"))?.focus({preventScroll:true});
}
function apriTenda() {
  if (!S.pronto) { toast("Caricamento in corso…"); return; }
  $("tenda-pannello").scrollTop = 0;
  apriOverlay("tenda", "tenda-pannello", "tenda-chiudi");
}
function chiudiTenda() { chiudiOverlay("tenda", "tenda-pannello"); }
function apriImpostazioni(){
  $("settings-dark").checked=document.documentElement.dataset.tema!=="light";
  $("settings-minimal").checked=minimalAttiva();
  $("settings-sheet").scrollTop=0;
  apriOverlay("settings-panel","settings-sheet","settings-close");
  $("minimal-view").inert=true;
}
function chiudiImpostazioni(){
  if(!$("settings-panel").classList.contains("aperta")||$("settings-panel").classList.contains("chiude"))return;
  chiudiOverlay("settings-panel","settings-sheet");
  setTimeout(()=>{$("minimal-view").inert=false;(document.documentElement.dataset.ui4==="1"&&!minimalAttiva()&&!ospite()?document.querySelector('[data-u4-top="apri-impostazioni"]'):$(minimalAttiva()?"min-settings":"apri-impostazioni"))?.focus({preventScroll:true});},240);
}

// Web Push: local capability token, no credential or secret in public source.
const PUSH_PUBLIC="BJu3swxYJO0zToGkMtStJYOeZO-naU6aOTE6-_ym3rp73NWWXc2glCVIq0EuzuHU9b72K9tbeLB_m0TFISQVBiY";
let pushBusy=false,pushReg=null,pushSub=null,pushRegistered=false,pushLocalToken="",pushAvailable=false,pushChecked=false;
let pushPromptShown=false,pushPromptChecking=false,pushPromptTimer=0,pushHiddenAt=0,pushExplicitOff=false,pushReminder=false;
function pushPromptBlocked(){
  return ospite()||senzaIdentita()||minimalAttiva()||document.hidden||!$("startup-splash").hidden||!S.pronto||!S.pushDisponibili||DEMO||pushBusy||updateReloading||updateAvailable||updateBusy||updateBlocked()||
    ["tenda","guida","settings-panel","profile-panel","push-panel","vista","admin","cal-modal","scrivi","pin","servizio","giorno-menu","richiesta","sposta","stampa-sede"].some(id=>$(id).classList.contains("aperta"))||!$("booking-panel").hidden||
    ["INPUT","TEXTAREA","SELECT"].includes(document.activeElement?.tagName);
}
function schedulePushPrompt(delay=1800){
  clearTimeout(pushPromptTimer);
  if(ospite()||senzaIdentita()||minimalAttiva()||pushPromptShown||pushExplicitOff||document.hidden)return;
  pushPromptTimer=setTimeout(maybePushPrompt,delay);
}
async function maybePushPrompt(){
  if(ospite()||senzaIdentita()||minimalAttiva()||pushPromptShown||pushPromptChecking||pushExplicitOff||document.hidden||DEMO)return;
  if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))return;
  // A denied permission can only be changed by the user in system/browser settings.
  if(!S.pushDisponibili||!S.pronto)return;
  if(pushPromptBlocked()){schedulePushPrompt(3000);return;}
  pushPromptChecking=true;
  try{
    const reg=await navigator.serviceWorker.getRegistration();
    if(!reg||!reg.active){schedulePushPrompt(5000);return;}
    const sub=await reg.pushManager.getSubscription();
    const token=pushToken(false);
    let registered=false;
    if(token&&sub&&Notification.permission==="granted"){
      const memo=pushStateMemo;
      if(memo&&memo.token===authToken&&memo.device===token&&Date.now()-memo.at<30000)registered=memo.registered;
      else{const res=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"push_status",deviceToken:token})});if(!res.ok)return;registered=!!res.registrato;}
    }
    if(sub&&registered&&Notification.permission==="granted"){pushPromptShown=true;return;}
    if(pushPromptShown||pushExplicitOff)return;
    if(pushPromptBlocked()){schedulePushPrompt(3000);return;}
    apriPush(true);
  }catch(e){/* non disturbare se il server o il browser non sono disponibili */}
  finally{pushPromptChecking=false;}
}
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){pushHiddenAt=Date.now();clearTimeout(pushPromptTimer);}
  else{
    // A return after a meaningful absence counts as a new session.
    if(pushHiddenAt&&Date.now()-pushHiddenAt>=60000){pushPromptShown=false;pushExplicitOff=false;}
    pushHiddenAt=0;schedulePushPrompt();
  }
});
function pushKeyBytes(s){return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
function pushToken(create=false){
  let token=localStorage.getItem("turni-push-device")||"";
  if(!/^[a-f0-9]{64}$/.test(token)&&create){token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");localStorage.setItem("turni-push-device",token);}
  return /^[a-f0-9]{64}$/.test(token)?token:"";
}
async function pushApi(azione,extra={}){
  if(azione!=="push_status")pushStateMemo=null;
  if(!pushLocalToken)throw Error("Identificativo dispositivo assente.");
  const r=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione,deviceToken:pushLocalToken,...extra})});
  if(!r.ok)throw Error(r.errore||"Operazione non riuscita.");
  return r;
}
function pushPaint(){
  const denied=typeof Notification!=="undefined"&&Notification.permission==="denied";
  $("push-enable").hidden=!pushChecked||!pushAvailable||denied||(pushRegistered&&!!pushSub);
  if(pushReminder&&pushRegistered&&pushSub&&!denied)$("push-close").textContent="Chiudi";
  $("push-disable").hidden=!pushChecked||(!pushSub&&!pushRegistered);
  ["push-enable","push-disable","push-close"].forEach(id=>$(id).disabled=pushBusy);
}
function pushMessage(title,detail=""){$("push-state").textContent=title;$("push-detail").textContent=detail;}
function pushFail(e){$("push-error").textContent=e.message||"Errore notifiche.";toast(e.message||"Errore notifiche.","err");}
async function pushRefresh(){
  pushAvailable=false;pushChecked=false;pushRegistered=false;pushSub=null;pushReg=null;
  pushPaint();pushMessage("Verifica in corso…");
  try{
    if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window)){
      pushMessage("Non disponibile","Su iPhone installa l’app nella schermata Home e usa iOS 16.4 o successivo.");return;
    }
    const registration=await navigator.serviceWorker.getRegistration();
    if(!registration||!registration.active){pushMessage("Notifiche non ancora disponibili","Riapri l’app e riprova.");return;}
    pushReg=registration;pushSub=await pushReg.pushManager.getSubscription();pushLocalToken=pushToken(false);
    if(!S.pushDisponibili||DEMO){pushMessage("Notifiche non configurate","La configurazione del server deve essere completata.");return;}
    pushAvailable=true;
    if(pushLocalToken){const r=await pushApi("push_status");pushRegistered=!!r.registrato;}
    if(Notification.permission==="denied")pushMessage("Notifiche bloccate","Consenti le notifiche per questa app nelle impostazioni del dispositivo o del browser, poi riaprila.");
    else if(pushRegistered&&pushSub)pushMessage("Notifiche attive","Attive su questo dispositivo.");
    else if(pushRegistered&&!pushSub){await pushApi("push_unregister");pushRegistered=false;pushMessage("Da riattivare","Registrazione del dispositivo scaduta o rimossa.");}
    else pushMessage("Notifiche non attive","Attiva le notifiche per ricevere gli aggiornamenti.");
    pushChecked=true;
  }catch(e){pushMessage("Verifica non riuscita","Controlla la connessione e riapri la schermata.");pushFail(e);}
  finally{pushChecked=true;pushPaint();}
}
function apriPush(reminder=false){
  if(ospite()||senzaIdentita()||$("push-panel").classList.contains("aperta"))return;
  pushReminder=reminder===true;pushPromptShown=true;
  $("push-panel").dataset.reminder=pushReminder?"1":"0";
  $("push-title").textContent=pushReminder?"Attiva le notifiche":"Comunicazioni";
  radioPanel.reset(pushReminder);
  $("push-intro").textContent=pushReminder?"Non perdere l’apertura delle prenotazioni, gli avvisi e gli aggiornamenti dei turni, anche ad app chiusa.":"Ricevi le notifiche su questo dispositivo anche quando l’app è chiusa.";
  $("push-close").textContent=pushReminder?"Non ora":"Chiudi";
  $("push-error").textContent="";pushBusy=true;pushPaint();
  apriOverlay("push-panel","push-sheet",null);
  pushRefresh().finally(()=>{pushBusy=false;pushPaint();});
}
function chiudiPush(){if(!supervisore())radioPanel.leave();if(pushBusy)return;chiudiOverlay("push-panel","push-sheet");}
async function pushEnable(){
  if(pushBusy||!pushAvailable||!pushReg)return;
  pushBusy=true;pushPaint();$("push-error").textContent="";
  try{
    const permission=await Notification.requestPermission();
    if(permission!=="granted")throw Error("Permesso notifiche non concesso.");
    pushLocalToken=pushToken(true);
    let sub=await pushReg.pushManager.getSubscription();
    if(!sub)sub=await pushReg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKeyBytes(PUSH_PUBLIC)});
    pushSub=sub;
    await pushApi("push_register",{subscription:sub.toJSON()});
    pushRegistered=true;pushMessage("Notifiche attive","Attive su questo dispositivo.");toast("Notifiche attivate","ok");
  }catch(e){pushFail(e);}
  finally{pushBusy=false;pushPaint();if(pushReminder&&pushRegistered&&pushSub&&Notification.permission==="granted")chiudiPush();}
}
async function pushDisable(){
  if(pushBusy)return;pushBusy=true;pushPaint();$("push-error").textContent="";
  try{if(pushSub){await pushSub.unsubscribe();pushSub=null;}if(pushLocalToken&&S.pushDisponibili)await pushApi("push_unregister");pushRegistered=false;pushExplicitOff=true;localStorage.removeItem("turni-push-device");pushLocalToken="";pushMessage("Notifiche disattivate","Disattivate su questo dispositivo.");toast("Notifiche disattivate","ok");}
  catch(e){pushFail(e);}finally{pushBusy=false;pushPaint();}
}

// Stampa del foglio originale: il backend restituisce il PDF, non l'intero spreadsheet.
let stampaSeq = 0, stampaFile = null, stampaUrl = null;
const stampaUrls = new Set();
function liberaStampa() {
  stampaFile = null;
  if (stampaUrl) {
    // Conserva l'URL per il visualizzatore aperto in un'altra scheda.
    const u = stampaUrl;
    setTimeout(() => { URL.revokeObjectURL(u); stampaUrls.delete(u); }, 300000);
    stampaUrl = null;
  }
  $("stampa-apri").removeAttribute("href");
  $("stampa-scarica").removeAttribute("href");
}
function apriStampaSede() {
  $("stampa-sede").classList.add("aperta");
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  $("stampa-chiudi").focus({preventScroll: true});
  caricaStampaSede();
}
function chiudiStampaSede() {
  ++stampaSeq;
  liberaStampa();
  $("stampa-sede").classList.remove("aperta");
  document.body.style.overflow = "";
  $("app").inert = false;
  $("fab").inert = false;
  $("apri-tenda").focus({preventScroll: true});
}
async function caricaStampaSede() {
  const seq = ++stampaSeq;
  liberaStampa();
  $("stampa-azioni").hidden = true;
  $("stampa-riprova").hidden = true;
  $("stampa-stato").textContent = "Preparazione PDF…";
  try {
    if (DEMO) throw new Error("La stampa richiede il Google Sheet collegato.");
    const r = await fetchJson(URL_SCRIPT + "?azione=stampa_sede_pdf&_=" + Date.now());
    if (seq !== stampaSeq) return;
    if (!r.ok) throw new Error(r.errore || "Esportazione non riuscita.");
    if (r.mime !== "application/pdf" || typeof r.pdf !== "string") throw new Error("Aggiorna la distribuzione di Apps Script per abilitare la stampa.");
    const raw = atob(r.pdf);
    if (!raw.startsWith("%PDF-")) throw new Error("Documento PDF non valido.");
    const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    const blob = new Blob([bytes], {type:"application/pdf"});
    const nome = typeof r.nome === "string" && /^Turni-in-sede-[0-9-]+\.pdf$/.test(r.nome) ? r.nome : "Turni-in-sede.pdf";
    stampaUrl = URL.createObjectURL(blob);
    stampaUrls.add(stampaUrl);
    try { stampaFile = new File([blob], nome, {type:"application/pdf"}); } catch (_) { stampaFile = null; }
    $("stampa-apri").href = stampaUrl;
    $("stampa-scarica").href = stampaUrl;
    $("stampa-scarica").download = nome;
    let condivisibile = false;
    try { condivisibile = !!(stampaFile && navigator.share && navigator.canShare && navigator.canShare({files:[stampaFile]})); } catch (_) {}
    $("stampa-condividi").hidden = !condivisibile;
    $("stampa-stato").textContent = condivisibile ? "PDF pronto. Seleziona Stampa nel menu di sistema, se disponibile." : "PDF pronto. Aprilo per stampare oppure scaricalo.";
    $("stampa-azioni").hidden = false;
  } catch (e) {
    if (seq !== stampaSeq) return;
    liberaStampa();
    $("stampa-stato").textContent = e.message || "Impossibile generare il PDF.";
    $("stampa-riprova").hidden = false;
  }
}
async function condividiStampaSede() {
  if (!stampaFile) return;
  try { await navigator.share({files:[stampaFile]}); }
  catch (e) { if (e.name !== "AbortError") $("stampa-stato").textContent = "Condivisione non disponibile. Usa Apri PDF o Scarica PDF per stampare."; }
}

function abilitaTrascinaSu(maniglia, pannello, chiudi) {
  let t = null;
  maniglia.addEventListener("pointerdown", (e) => { t = { y: e.clientY, dy: 0 }; maniglia.setPointerCapture(e.pointerId); pannello.style.transition = "none"; });
  maniglia.addEventListener("pointermove", (e) => {
    if (!t) return;
    t.dy = Math.min(0, e.clientY - t.y);
    pannello.style.transform = "translateY(" + t.dy + "px)";
  });
  const fine = () => {
    if (!t) return;
    const dy = t.dy;
    t = null;
    pannello.style.transition = "";
    if (dy < -90) chiudi(); else pannello.style.transform = "";
  };
  maniglia.addEventListener("pointerup", fine);
  maniglia.addEventListener("pointercancel", fine);
}

