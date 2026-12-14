// Apps Script legato al Google Sheet (Estensioni > Apps Script)

// ===== CONFIGURAZIONE =====
const FOGLIO = "Turni";
const VOLONTARI = ["PARISI", "VALENTI", "SPINELLA", "CUTTITTA", "VITRANO", "OLIVERI", "NASTASI"];
const CAPACITA = 4;               // quanti volontari al massimo per ogni turno
const NON_DISPONIBILI = [];       // turni chiusi, es. ["0-P"] per chiudere il Lunedì pomeriggio: "giorno-turno", giorno 0=Lunedì … 6=Domenica, M=mattina, P=pomeriggio
// ==========================

// Serve a controllare che la distribuzione abbia il codice aggiornato: compare nella risposta del server
const VERSIONE_CODICE = "settimane-2";

const GIORNI = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
const N_COLONNE = 2 + 7 * 2;

function colonna_(d, t) { return 3 + d * 2 + (t === "P" ? 1 : 0); } // 1-based: A=timestamp, B=nome, C=Lun M …

function getFoglio_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(FOGLIO);
  if (!sh) {
    sh = ss.insertSheet(FOGLIO);
    const intest = ["Ultimo invio", "Volontario"];
    GIORNI.forEach(g => intest.push(g + " M", g + " P"));
    sh.appendRow(intest);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, N_COLONNE).setFontWeight("bold");
  }
  return sh;
}

function normalizza_(v) {
  const n = String(v || "").trim().toUpperCase();
  return ccConfig_().volontari.indexOf(n) >= 0 ? n : null;
}

// Legge il foglio: per ogni volontario i turni scelti, e per ogni turno chi lo occupa
function leggiStato_(sh) {
  const slot = {};
  for (let d = 0; d < 7; d++) ["M", "P"].forEach(t => { slot[d + "-" + t] = []; });
  const per = {}, orari = {}, roster=new Set(ccConfig_().volontari),week=disponibilitaSettimanaFoglio_(sh);
  const ultima = sh.getLastRow();
  if (ultima >= 2) {
    const valori = sh.getRange(2, 1, ultima - 1, N_COLONNE).getValues();
    valori.forEach((r, i) => {
      const nome = String(r[1]).trim().toUpperCase();
      if (!roster.has(nome) || per[nome]) return; // ignora righe estranee o duplicate
      const turni = [];
      for (let d = 0; d < 7; d++) {
        ["M", "P"].forEach(t => {
          const cella = String(r[colonna_(d, t) - 1]).trim(), orario = orarioValido_(cella);
          if (cella.toUpperCase() === "X" || orario) {
            const k = d + "-" + t;
            if(disponibilitaBloccato_(week,nome,k))return;
            turni.push(k);
            slot[k].push(nome);
            if(orario)(orari[k]||(orari[k]={}))[nome]=orario;
          }
        });
      }
      per[nome] = { riga: i + 2, turni: turni };
    });
  }
  return { per: per, slot: slot, orari: orari };
}

// Il lunedì identifica il programma attivo; non cambia automaticamente a mezzanotte.
function lunediCorrente_() {
  const iso = Utilities.formatDate(new Date(), "Europe/Rome", "yyyy-MM-dd");
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}
function validaSettimana_(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error("Data non valida.");
  const d = new Date(iso + "T12:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== iso || d.getUTCDay() !== 1) throw new Error("Seleziona un lunedì valido.");
  return iso;
}
function settimanaAttiva_() {
  const p = proprieta_();
  const salvata = p.getProperty("SETTIMANA_ATTIVA");
  if (salvata) return salvata;
  const iniziale = lunediCorrente_();
  p.setProperty("SETTIMANA_ATTIVA", iniziale);
  return iniziale;
}

function componiStato_(st, nome, settimana) {
  const cfg=ccConfig_();
  return {
    ok: true,
    capacita: cfg.capacita,
    nonDisponibili: cfg.chiusi,
    oreAbilitate: cfg.ore,
    manutenzione: cfg.manutenzione,
    annuncio: cfg.annuncio,
    annuncioPriorita: cfg.annuncioPriorita || 'info',
    versione: VERSIONE_CODICE,
    settimana: settimana||settimanaAttiva_(),
    bloccati: turniBloccati_(),
    bloccoQuando: bloccoQuando_(),
    slot: st.slot,
    orari: st.orari,
    volontari: cfg.volontari.map(n => ({ nome: n, inviato: !!st.per[n] })),
    miei: nome && st.per[nome] ? st.per[nome].turni : []
  };
}

function risposta_(obj) {
  const perf=perfInfo_();
  const out=Object.assign({},obj,{authProtocol:1});
  if(perf&&obj.ok===true)out.perf=perf;
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// Read-only snapshot under the script lock. Never used for write validation or authorization.
const PERF_CACHE_KEY_="turni-state-v5",PERF_CACHE_TTL_=45,PERF_EPOCH_="PERF_STATE_EPOCH";
const PERF_SECTION_EPOCH_="PERF_SECTION_EPOCH_V1",PERF_SECTIONS_=["turni","richieste","eventiSettimana"];
var perfCtx_=null;
function perfStart_(){perfCtx_={start:Date.now(),phases:{},authorized:false,cache:"none"};}
function perfAuthorize_(d){if(perfCtx_)perfCtx_.authorized=d.perf===1;}
function perfMeasure_(label,fn){
  const t=Date.now();try{return fn();}finally{if(perfCtx_)perfCtx_.phases[label]=(perfCtx_.phases[label]||0)+Date.now()-t;}
}
function perfInfo_(){return perfCtx_&&perfCtx_.authorized?{ms:Date.now()-perfCtx_.start,cache:perfCtx_.cache,phases:perfCtx_.phases}:null;}
function perfSectionChanges_(action){
  // Unknown actions and rollover invalidate everything. Only audited routes are selective.
  if(["calendario_crea","calendario_modifica","calendario_elimina","calendario_importa"].includes(action))return ["eventiSettimana"];
  if(["richiesta_crea","richiesta_elimina","richiesta_rifiuta","richiesta_gestisci","richiesta_scambia"].includes(action))return ["turni","richieste"];
  if(["prenotazioni_salva","prenotazioni_apri","cc_annuncio","cc_snapshot","avatar_save","avatar_frame_save","push_register","push_unregister"].includes(action))return [];
  return PERF_SECTIONS_;
}
function perfSectionEpochs_(p){
  const raw=p.getProperty(PERF_SECTION_EPOCH_);
  if(!raw)return {};
  const epochs=JSON.parse(raw);
  if(!epochs||typeof epochs!=="object"||Array.isArray(epochs))throw Error("Invalid section generations");
  return epochs;
}
function perfStateInvalidate_(action){
  // Both generations change before mutation, under the existing script lock.
  const p=proprieta_(),generation=Utilities.getUuid(),changes=[...perfSectionChanges_(action)];
  if(!changes.length){p.setProperty(PERF_EPOCH_,generation);return;}
  let epochs;
  try{epochs=perfSectionEpochs_(p);}catch(e){epochs={};changes.push(...PERF_SECTIONS_);}
  for(const field of changes)epochs[field]=generation;
  p.setProperties({[PERF_EPOCH_]:generation,[PERF_SECTION_EPOCH_]:JSON.stringify(epochs)});
}
function perfSectionReader_(cache,w,fresh){
  const keys={},stored={};
  let expires=Date.now()+PERF_CACHE_TTL_*1000;
  if(cache)try{
    const epochs=perfSectionEpochs_(proprieta_());
    for(const field of PERF_SECTIONS_)keys[field]="state-section-v2-"+field+"-"+authHash_(JSON.stringify([epochs[field]||"",w.attiva,ccConfig_().volontari]));
    if(!fresh)Object.assign(stored,perfMeasure_("sectionRead",()=>cache.getAll(Object.values(keys))));
  }catch(e){for(const field of PERF_SECTIONS_)delete keys[field];}
  return {
    read(field,fn){
      const key=keys[field];
      if(key&&!fresh)try{
        const item=JSON.parse(stored[key]||"null");
        if(item&&Number.isFinite(item.expires)&&item.expires>Date.now()+1000&&Object.prototype.hasOwnProperty.call(item,"value")){
          expires=Math.min(expires,item.expires);
          if(perfCtx_)perfCtx_.phases[field+"CacheHit"]=1;
          return item.value;
        }
      }catch(e){}
      const value=fn();
      if(key)try{
        const until=Date.now()+PERF_CACHE_TTL_*1000;
        const raw=JSON.stringify({expires:until,value});
        if(Utilities.newBlob(raw).getBytes().length<=95000)cache.put(key,raw,PERF_CACHE_TTL_);
        expires=Math.min(expires,until);
      }catch(e){}
      return value;
    },
    ttl(){return Math.max(0,Math.floor((expires-Date.now())/1000));}
  };
}
function perfStateKey_(w){
  return JSON.stringify([proprieta_().getProperty(PERF_EPOCH_)||"",Utilities.formatDate(new Date(),"Europe/Rome","yyyy-MM-dd"),w.attiva,w.prossima,w.aperte,ccConfig_()]);
}
function perfStateSnapshot_(w,fresh){
  const key=perfStateKey_(w);let cache=null;
  try{cache=CacheService.getScriptCache();}catch(e){}
  if(cache&&!fresh){
    try{
      const raw=perfMeasure_("cacheRead",()=>cache.get(PERF_CACHE_KEY_));
      if(raw){const item=JSON.parse(raw);if(item.key===key&&item.state&&item.state.ok===true){if(perfCtx_)perfCtx_.cache="hit";return item.state;}}
    }catch(e){}
  }
  if(perfCtx_)perfCtx_.cache=fresh?"fresh":"miss";
  const sections=perfSectionReader_(cache,w,fresh);
  const state=perfMeasure_("turni",()=>componiStato_(sections.read("turni",()=>leggiStato_(getFoglio_())),null,w.attiva));
  state.disponibilita=disponibilitaLeggi_(w.attiva);state.disponibilitaProtocol=1;
  state.prenotazioni=perfMeasure_("prenotazioni",()=>prenotazioniStato_(w,null));
  let complete=true;
  const optional=(field,fn)=>{try{state[field]=perfMeasure_(field,fn);}catch(e){complete=false;console.warn("State section unavailable: "+field);}};
  optional("richieste",()=>sections.read("richieste",leggiRichiesteSnapshot_));
  optional("avatars",avatarMap_);
  optional("avatarFrames",avatarFrameMap_);
  state.servizi=perfMeasure_("servizi",serviziLeggiSottoLock_);
  optional("eventiSettimana",()=>sections.read("eventiSettimana",()=>calendarioSettimana_(w.attiva)));
  state.pushAbilitate=perfMeasure_("push",pushConfigurato_);
  optional("avvisi",()=>leggiAvvisi_(getFoglioAvvisi_()));
  if(ccConfig_().ore){try{Object.assign(state,perfMeasure_("ore",()=>statoOre_(getFoglioOre_())));}catch(e){complete=false;}}
  if(cache&&complete){
    try{const raw=JSON.stringify({key,state});const ttl=sections.ttl();if(ttl>0&&Utilities.newBlob(raw).getBytes().length<=95000)perfMeasure_("cacheWrite",()=>cache.put(PERF_CACHE_KEY_,raw,ttl));}catch(e){}
  }
  return state;
}
function perfStateForActor_(state,actor,role,known){
  let out;
  if(role==="guest")out=authGuestState_(state);
  else if(role==="supervisor"){
    const base=authGuestState_(state),p=state.prenotazioni;
    out={...base,authNome:"supervisor",authRole:"supervisor",rolesProtocol:1,anonymousNotices:1,prenotazioni:p?{settimana:p.settimana,aperte:p.aperte,slot:p.slot,orari:p.orari,disponibilita:{festivi:p.disponibilita?.festivi||[],assenze:Object.fromEntries(Object.entries(p.disponibilita?.assenze||{}).map(([d,a])=>[d,Object.fromEntries(Object.keys(a).map(n=>[n,"Assente"]))]))},miei:[]}:null,eventiSettimana:state.eventiSettimana||[],avvisi:avvisiPubblici_(state.avvisi||[],"supervisor"),richieste:(state.richieste||[]).map(r=>({id:r.id,volontario:r.volontario,giorno:r.giorno,settimana:r.settimana,stato:r.stato,da:r.da,a:r.a,tipo:r.tipo==="Malattia"?"Assenza":r.tipo,creato:r.creato})),pushAbilitate:false};
  }
  else{
    const mine=slots=>Object.keys(slots||{}).filter(k=>Array.isArray(slots[k])&&slots[k].includes(actor));
    out={...state,miei:mine(state.slot),prenotazioni:{...state.prenotazioni,miei:mine(state.prenotazioni?.slot)},authNome:actor,authRole:role||"member",rolesProtocol:1,anonymousNotices:1};
    if(Array.isArray(state.avvisi))out.avvisi=avvisiPubblici_(state.avvisi,actor);
  }
  // Digest the personalized, redacted output only. No raw authors or session tokens in the revision.
  const revision=perfMeasure_("revision",()=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(out),Utilities.Charset.UTF_8).map(b=>((b+256)%256).toString(16).padStart(2,"0")).join(""));
  if(typeof known==="string"&&known===revision)return {ok:true,stateUnchanged:true,stateRevision:revision,authNome:out.authNome,authRole:out.authRole};
  return {...out,stateRevision:revision};
}

function validaTurni_(turni, giaAssegnati = []) {
  if (!Array.isArray(turni)) throw new Error("Turni non validi");
  const visti = {};
  turni.forEach(k => {
    if (typeof k !== "string" || !/^[0-6]-[MP]$/.test(k)) throw new Error("Turno non valido");
    if (ccConfig_().chiusi.indexOf(k) >= 0 && !giaAssegnati.includes(k)) throw new Error("Turno non disponibile");
    visti[k] = true;
  });
  return Object.keys(visti);
}

// Il controllo dei posti e la scrittura avvengono insieme sotto lock:
// due invii contemporanei non possono superare la capienza.
function doPost(e) {
  perfStart_();ccConfigReset_();disponibilitaMemo_={};
  const lock = LockService.getScriptLock();
  let preso = false;
  let eventoPush = null;
  let eventiSelettivi=[];
  try {
    const dati = JSON.parse(e.postData.contents);
    perfMeasure_("lock",()=>lock.waitLock(20000));
    preso = true;
    if(dati&&["siri_issue","siri_revoke","siri_query"].includes(dati.azione))return risposta_(siriAction_(dati));
    const auth = perfMeasure_("auth",()=>authGate_(dati));
    if (auth.reply) return risposta_(auth.reply);
    if(auth.guestRead||auth.supervisorRead||(auth.read&&!auth.read.azione)){
      const settimane=perfMeasure_("weeks",settimaneSottoLock_);
      if(!auth.guestRead&&!auth.supervisorRead)eventoPush=perfMeasure_("bookingNotice",()=>prenotazioniEventoSottoLock_(settimane));
      const state=perfStateSnapshot_(settimane,dati.fresh===true);
      const out=perfStateForActor_(state,auth.actor,auth.guestRead?"guest":auth.role,dati.revision);
      // Device-specific status is never stored in the shared state cache or revision.
      if(!auth.guestRead&&!auth.supervisorRead&&auth.sessionHash&&state.pushAbilitate&&typeof dati.pushDeviceToken==="string"&&/^[a-f0-9]{64}$/.test(dati.pushDeviceToken)){
        try{out.pushDeviceRegistered=perfMeasure_("pushDevice",()=>{
          const raw=proprieta_().getProperty(pushKey_(dati.pushDeviceToken));
          const record=raw?JSON.parse(raw):null;
          return !!record&&record.authSession===auth.sessionHash;
        });}catch(e){/* optional status; client can use the existing endpoint */}
      }
      return risposta_(out);
    }
    if(auth.read){
      lock.releaseLock();preso=false;
      const route=auth.read.azione;
      const out=perfMeasure_(route,()=>route==="calendario_lista"?calendarioLista_(auth.read):esportaStampaSede_());
      if(out.ok){out.authNome=auth.actor;out.authRole=auth.role||"member";out.rolesProtocol=1;out.anonymousNotices=1;}
      return risposta_(out);
    }
    if(!["cc_read","notify_read","push_status"].includes(dati.azione))perfMeasure_("weeks",settimaneSottoLock_);
    if(String(dati.azione||"").startsWith("disponibilita_"))return risposta_(disponibilitaAdmin_(dati));
    if(dati.azione==="prenotazioni_salva")return risposta_(prenotazioniSalvaSottoLock_(dati,auth.actor));
    if(dati.azione==="prenotazioni_apri"){const r=prenotazioniApriSottoLock_(dati);eventoPush=prenotazioniEventoSottoLock_(settimaneSottoLock_());return risposta_(r);}
    if (String(dati.azione || "").startsWith("profili_")) return risposta_(profAzione_(dati));
    // Calendario: usa il lock esistente, senza impostare eventoPush.
    if (String(dati.azione || "").startsWith("calendario_")) {
      const out=perfMeasure_("calendarWrite",()=>calendarioAzione_(dati));
      if(out.ok){try{perfMeasure_("calendarSnapshot",()=>calendarioRiepilogoScrittura_(out,dati));}catch(e){console.warn("Riepilogo calendario non disponibile");}}
      return risposta_(out);
    }
    if(dati.azione==="notify_read"||dati.azione==="notify_send"){
      authRequireRole_(dati,["admin","moderator"]);
      if(dati.azione==="notify_read")return risposta_(notifyRead_());
      const job=notifyPrepare_(dati,auth.actor);
      lock.releaseLock();preso=false;return risposta_(notifySend_(job));
    }
    if (String(dati.azione || "").startsWith("push_")) {
      lock.releaseLock(); preso = false;
      return risposta_(pushAzione_(dati));
    }
    if (String(dati.azione || "").startsWith("cc_")) {
      const prima = dati.azione === "cc_annuncio" ? ccConfig_() : null;
      const risultato = ccAction_(dati);
      if (prima && risultato.ok === true) {
        const dopo = risultato.config || ccConfig_();
        if (dopo.annuncio && (dopo.annuncio !== prima.annuncio || dopo.annuncioPriorita !== prima.annuncioPriorita)) {
          const titolo = dopo.annuncioPriorita === "emergenza" ? "Annuncio urgente" : dopo.annuncioPriorita === "importante" ? "Annuncio importante" : "Nuovo annuncio";
          eventoPush = ["annunci", titolo, pushAnteprima_(dopo.annuncio, 150) || "Apri l’app per leggere la comunicazione.", "turni"];
        }
      }
      return risposta_(risultato);
    }
    if (ccConfig_().manutenzione && !["admin_accesso","admin_settimana","turni_blocca","turni_sblocca"].includes(dati.azione)) throw new Error("Sistema in manutenzione.");
    if (String(dati.azione || "").startsWith("servizio_")) {
      const prima = serviziLeggiSottoLock_();
      const risultato = serviziAzione_(dati);
      if(risultato.ok===true)eventiSelettivi=notifyServiceEvents_(prima,risultato.servizi);
      return risposta_(risultato);
    }
    if (String(dati.azione || "").startsWith("ore_") && !ccConfig_().ore) throw new Error("Funzione ore disattivata.");
    if (dati.azione === "admin_accesso") {
      authRequireRole_(dati,["admin"]);
      return risposta_({ ok: true, admin: true, settimana: settimanaAttiva_() });
    }
    if(["admin_settimana","turni_blocca","turni_sblocca"].includes(dati.azione))throw Error("Il programma cambia automaticamente. Aggiorna l’app.");
    if (String(dati.azione || "").indexOf("richiesta_") === 0) {
      const risultato=gestisciRichiesta_(dati,auth.actor);
      eventiSelettivi=risultato._notifications||[];delete risultato._notifications;return risposta_(risultato);
    }
    if (dati.azione === "ore_reset") authRequireRole_(dati,["admin"]);
    if (String(dati.azione || "").indexOf("ore_") === 0) return risposta_(gestisciOre_(dati)); // Ore.gs
    if (dati.azione) {
      const risultato = gestisciAvviso_(dati);
      if (risultato && risultato.ok === true && dati.azione === "avviso_crea") eventoPush = ["avvisi", pushAnteprima_("Nuovo avviso" + (dati.titolo ? " · " + dati.titolo : ""), 90), pushAnteprima_(dati.testo, 150) || "C’è una nuova comunicazione in bacheca.", "avvisi"];
      if(Array.isArray(risultato.avvisi))risultato.avvisi=avvisiPubblici_(risultato.avvisi,auth.actor);
      return risposta_(risultato);
    }
    throw Error("Il programma attivo è in sola lettura. Usa le prenotazioni della prossima settimana.");
  } catch (err) {
    return risposta_({ ok: false, errore: err.message });
  } finally {
    if (preso) lock.releaseLock();
    for(const ev of eventiSelettivi){try{pushBroadcast_(...ev);}catch(errPush){console.error("Push selettivo fallito: "+errPush.name);}}
    if (eventoPush) {
      try { pushBroadcast_(...eventoPush); }
      catch (errPush) { console.error("Invio push fallito: " + errPush.name); }
    }
  }
}

// Menu nel foglio: Turni > Azzera settimana
function onOpen() {
  SpreadsheetApp.getUi().createMenu("Turni")
    .addItem("Aggiorna settimane", "aggiornaSettimane")
    .addItem("Installa rollover automatico", "installaRolloverSettimane")
    .addItem("Imposta PIN", "impostaPin")
    .addItem("Imposta password Master", "impostaPasswordMaster")
    .addSeparator()
    .addItem("Crea foglio stampa", "creaFoglioStampa")
    .addItem("PDF da stampare", "apriPdfStampa")
    .addSeparator()
    .addItem("Azzera ore del mese corrente", "azzeraOreMeseDalFoglio")
    .addItem("Licenze dispositivi", "authApriLicenze")
    .addToUi();
}

// Formattazione locale, senza chiamate esterne o letture aggiuntive dei fogli.
function pushAnteprima_(valore, max) {
  const testo = String(valore || "").replace(/\s+/g, " ").trim();
  const caratteri = Array.from(testo);
  return caratteri.length > max ? caratteri.slice(0, max - 1).join("") + "…" : testo;
}
function pushData_(iso, giorno) {
  const d = new Date(String(iso) + "T12:00:00Z");
  if (!Number.isFinite(d.getTime())) return String(iso || "");
  const giorni = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
  const mesi = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
  return (giorno ? giorni[d.getUTCDay()] + " " : "") + d.getUTCDate() + " " + mesi[d.getUTCMonth()];
}
function pushPeriodo_(iso) {
  const d = new Date(String(iso) + "T12:00:00Z");
  if (!Number.isFinite(d.getTime())) return String(iso || "");
  d.setUTCDate(d.getUTCDate() + 6);
  return "dal " + pushData_(iso, false) + " al " + pushData_(d.toISOString().slice(0, 10), false);
}
