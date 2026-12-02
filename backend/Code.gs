// Apps Script legato al Google Sheet (Estensioni > Apps Script)

// ===== CONFIGURAZIONE =====
const FOGLIO = "Turni";
const VOLONTARI = ["PARISI", "VALENTI", "SPINELLA", "CUTTITTA", "VITRANO", "OLIVERI", "NASTASI"];
const CAPACITA = 4;               // quanti volontari al massimo per ogni turno
const NON_DISPONIBILI = [];       // turni chiusi, es. ["0-P"] per chiudere il Lunedì pomeriggio: "giorno-turno", giorno 0=Lunedì … 6=Domenica, M=mattina, P=pomeriggio
// ==========================

// Serve a controllare che la distribuzione abbia il codice aggiornato: compare nella risposta del server
const VERSIONE_CODICE = "calendario-1";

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
  const per = {};
  const ultima = sh.getLastRow();
  if (ultima >= 2) {
    const valori = sh.getRange(2, 1, ultima - 1, N_COLONNE).getValues();
    valori.forEach((r, i) => {
      const nome = String(r[1]).trim().toUpperCase();
      if (ccConfig_().volontari.indexOf(nome) < 0 || per[nome]) return; // ignora righe estranee o duplicate
      const turni = [];
      for (let d = 0; d < 7; d++) {
        ["M", "P"].forEach(t => {
          if (String(r[colonna_(d, t) - 1]).trim().toUpperCase() === "X") {
            const k = d + "-" + t;
            turni.push(k);
            slot[k].push(nome);
          }
        });
      }
      per[nome] = { riga: i + 2, turni: turni };
    });
  }
  return { per: per, slot: slot };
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

function componiStato_(st, nome) {
  return {
    ok: true,
    capacita: ccConfig_().capacita,
    nonDisponibili: ccConfig_().chiusi,
    oreAbilitate: ccConfig_().ore,
    manutenzione: ccConfig_().manutenzione,
    annuncio: ccConfig_().annuncio,
    annuncioPriorita: ccConfig_().annuncioPriorita || 'info',
    versione: VERSIONE_CODICE,
    settimana: settimanaAttiva_(),
    bloccati: turniBloccati_(),
    bloccoQuando: bloccoQuando_(),
    slot: st.slot,
    volontari: ccConfig_().volontari.map(n => ({ nome: n, inviato: !!st.per[n] })),
    miei: nome && st.per[nome] ? st.per[nome].turni : []
  };
}

function risposta_(obj) {
  return ContentService.createTextOutput(JSON.stringify(Object.assign({}, obj, {authProtocol:1}))).setMimeType(ContentService.MimeType.JSON);
}

// Restituisce solo i posti occupati (cognomi per turno), mai altri dati del foglio
function authDatiGet_(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.azione === "calendario_lista") return risposta_(calendarioLista_(p));
    if (p.azione === "stampa_sede_pdf") return risposta_(esportaStampaSede_());
    let nome = null;
    if (p.volontario) {
      nome = normalizza_(p.volontario);
      if (!nome) throw new Error("Volontario non valido");
    }
    const stato = componiStato_(leggiStato_(getFoglio_()), nome);
    stato.servizi = serviziStato_();
    stato.pushAbilitate = pushConfigurato_();
    try { stato.avvisi = leggiAvvisi_(getFoglioAvvisi_()); } catch (e2) { /* gli avvisi non devono bloccare i turni */ }
    try { stato.richieste = leggiRichieste_(getFoglioRichieste_()); } catch (e3) { /* idem per le richieste */ }
    try { if (ccConfig_().ore) Object.assign(stato, statoOre_(getFoglioOre_())); } catch (e4) { /* e per le ore */ }
    return risposta_(stato);
  } catch (err) {
    return risposta_({ ok: false, errore: err.message });
  }
}

function validaTurni_(turni) {
  if (!Array.isArray(turni)) throw new Error("Turni non validi");
  const visti = {};
  turni.forEach(k => {
    if (typeof k !== "string" || !/^[0-6]-[MP]$/.test(k)) throw new Error("Turno non valido");
    if (ccConfig_().chiusi.indexOf(k) >= 0) throw new Error("Turno non disponibile");
    visti[k] = true;
  });
  return Object.keys(visti);
}

// Il controllo dei posti e la scrittura avvengono insieme sotto lock:
// due invii contemporanei non possono superare la capienza.
function doPost(e) {
  const lock = LockService.getScriptLock();
  let preso = false;
  let eventoPush = null;
  try {
    lock.waitLock(20000);
    preso = true;
    const dati = JSON.parse(e.postData.contents);
    const auth = authGate_(dati);
    if (auth.reply) return risposta_(auth.reply);
    if (auth.guestRead) {
      lock.releaseLock(); preso = false;
      const out = JSON.parse(authDatiGet_({parameter:{}}).getContent());
      return risposta_(authGuestState_(out));
    }
  if (auth.read) {
    lock.releaseLock(); preso = false;
    const out = JSON.parse(authDatiGet_({parameter:auth.read}).getContent());
    if (out.ok) out.authNome = auth.actor;
    return risposta_(out);
  }
    if (String(dati.azione || "").startsWith("profili_")) return risposta_(profAzione_(dati));
    // Calendario: usa il lock esistente, senza impostare eventoPush.
    if (String(dati.azione || "").startsWith("calendario_")) return risposta_(calendarioAzione_(dati));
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
      if (risultato.ok === true && JSON.stringify(prima) !== JSON.stringify(risultato.servizi)) {
        const titolo = dati.azione === "servizio_elimina" ? "Servizio annullato" : dati.id ? "Servizio aggiornato" : "Nuovo servizio";
        const servizio = dati.azione === "servizio_elimina"
          ? prima.find(s => s.id === String(dati.id))
          : risultato.servizi.find(s => dati.id ? s.id === String(dati.id) : s.data === dati.data && s.ora === dati.ora);
        if (servizio) {
          const giorno = pushData_(servizio.data, true);
          const testo = "Ore " + servizio.ora + (dati.azione === "servizio_elimina" ? "" : " · " + (servizio.volontari || []).join(", "));
          eventoPush = ["servizi", pushAnteprima_(titolo + " · " + giorno, 90), pushAnteprima_(testo, 150), "turni"];
        } else eventoPush = ["servizi", titolo, "Controlla i servizi nella settimana.", "turni"];
      }
      return risposta_(risultato);
    }
    if (String(dati.azione || "").startsWith("ore_") && !ccConfig_().ore) throw new Error("Funzione ore disattivata.");
    if (dati.azione === "admin_accesso") {
      verificaPin_(dati.pin);
      return risposta_({ ok: true, admin: true, settimana: settimanaAttiva_() });
    }
    if (dati.azione === "admin_settimana") {
      verificaPin_(dati.pin);
      verificaMaster_(dati.passwordMaster);
      const settimana = validaSettimana_(dati.settimana);
      ccSnapshot_("Prima del cambio settimana");
      proprieta_().setProperty("SETTIMANA_ATTIVA", settimana);
      ccLog_("admin_settimana", settimana);
      return risposta_({ ok: true, settimana });
    }
    if (dati.azione === "turni_blocca" || dati.azione === "turni_sblocca") {
      const prima = turniBloccati_();
      const risultato = gestisciBlocco_(dati);
      if (risultato.ok === true && prima !== turniBloccati_()) {
        if (turniBloccati_()) eventoPush = ["turni", "Turni pubblicati", "Programma definitivo: " + pushPeriodo_(settimanaAttiva_()) + ".", "turni"];
        else eventoPush = ["turni", "Turni riaperti", "Puoi modificare i turni: " + pushPeriodo_(settimanaAttiva_()) + ".", "turni"];
      }
      return risposta_(risultato);
    }
    if (String(dati.azione || "").indexOf("richiesta_") === 0) return risposta_(gestisciRichiesta_(dati)); // Richieste.gs
    if (dati.azione === "ore_reset") { verificaPin_(dati.pin); verificaMaster_(dati.passwordMaster); }
    if (String(dati.azione || "").indexOf("ore_") === 0) return risposta_(gestisciOre_(dati)); // Ore.gs
    if (dati.azione) {
      const risultato = gestisciAvviso_(dati);
      if (risultato && risultato.ok === true && dati.azione === "avviso_crea") eventoPush = ["avvisi", pushAnteprima_("Nuovo avviso" + (dati.titolo ? " · " + dati.titolo : ""), 90), pushAnteprima_(dati.testo, 150) || "C’è una nuova comunicazione in bacheca.", "avvisi"];
      return risposta_(risultato);
    }
    const nome = normalizza_(dati.volontario);
    if (!nome) throw new Error("Volontario non valido");
    const turni = validaTurni_(dati.turni);
    if (dati.settimana && dati.settimana !== settimanaAttiva_()) {
      return risposta_(Object.assign(componiStato_(leggiStato_(getFoglio_()), nome), { ok: false, errore: "La settimana è cambiata. Controlla i turni e riprova." }));
    }

    if (turniBloccati_()) {
      return risposta_(Object.assign(componiStato_(leggiStato_(getFoglio_()), nome), {
        ok: false,
        errore: "I turni sono bloccati: non si possono più modificare."
      }));
    }

    const sh = getFoglio_();
    const st = leggiStato_(sh);

    // un turno è pieno per chi non ci è già dentro; chi è già sul foglio (anche in posto straordinario) può modificare la propria scelta
    const conflitti = turni.filter(k => st.slot[k].indexOf(nome) < 0 && st.slot[k].length >= ccConfig_().capacita);
    if (conflitti.length) {
      return risposta_(Object.assign(componiStato_(st, nome), {
        ok: false,
        conflitti: conflitti,
        errore: "Alcuni turni sono stati appena presi da altri."
      }));
    }

    const riga = [new Date(), nome];
    for (let d = 0; d < 7; d++) {
      ["M", "P"].forEach(t => riga.push(turni.indexOf(d + "-" + t) >= 0 ? "X" : ""));
    }
    const dest = st.per[nome] ? st.per[nome].riga : sh.getLastRow() + 1;
    sh.getRange(dest, 1, 1, N_COLONNE).setValues([riga]);
    sh.getRange(dest, 1).setNumberFormat("dd/MM/yyyy HH:mm:ss");
    SpreadsheetApp.flush();

    return risposta_(componiStato_(leggiStato_(sh), nome));
  } catch (err) {
    return risposta_({ ok: false, errore: err.message });
  } finally {
    if (preso) lock.releaseLock();
    if (eventoPush) {
      try { pushBroadcast_(...eventoPush); }
      catch (errPush) { console.error("Invio push fallito: " + errPush.name); }
    }
  }
}

// Menu nel foglio: Turni > Azzera settimana
function onOpen() {
  SpreadsheetApp.getUi().createMenu("Turni")
    .addItem("Blocca turni", "bloccaTurniDalFoglio")
    .addItem("Sblocca turni", "sbloccaTurniDalFoglio")
    .addItem("Imposta PIN", "impostaPin")
    .addItem("Imposta password Master", "impostaPasswordMaster")
    .addSeparator()
    .addItem("Crea foglio stampa", "creaFoglioStampa")
    .addItem("PDF da stampare", "apriPdfStampa")
    .addSeparator()
    .addItem("Azzera settimana", "azzeraSettimana")
    .addItem("Azzera ore del mese corrente", "azzeraOreMeseDalFoglio")
    .addItem("Licenze dispositivi", "authApriLicenze")
    .addToUi();
}

function azzeraSettimana() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert("Azzera settimana", "Cancello tutti i turni scelti dai volontari. Continuare?", ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = getFoglio_();
    const n = sh.getLastRow() - 1;
    if (n > 0) sh.getRange(2, 1, n, N_COLONNE).clearContent();
    impostaBlocco_(false); // la nuova settimana riparte con i turni sbloccati
    azzeraRichieste_();    // e senza richieste in sospeso
  } finally {
    lock.releaseLock();
  }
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
