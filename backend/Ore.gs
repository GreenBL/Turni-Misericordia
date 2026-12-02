// Ore.gs: conteggio ore dei volontari, mese per mese. File separato dentro lo stesso progetto Apps Script.
// Chiunque può aggiungere, togliere o impostare le ore (scelta di fiducia). Azzerare un mese per tutti richiede il PIN.
// Il foglio "Ore" ha una riga per volontario e una colonna per ogni mese: lo storico resta sempre salvato.

const FOGLIO_ORE = "Ore";
const ORE_SETTIMANALI = 25;     // ore da fare ogni settimana
const GIORNO_RIPOSO = 6;        // giorno di riposo settimanale: 0 = lunedì, 1 = martedì ... 6 = domenica
const ORE_MESE_INIZIO = "2026-09";
const ORE_MESE_FINE = "2027-09";
const ORE_MAX = 999;

// L'obiettivo di ogni mese lo calcola la pagina: 25 ore su 6 giorni di servizio a settimana, quindi ogni giorno di servizio
// vale 25/6 ore. Una settimana divisa tra due mesi si ripartisce da sola, giorno per giorno.

function mesiOre_() { // ["2026-09", ..., "2027-09"]
  const out = [];
  let a = Number(ORE_MESE_INIZIO.split("-")[0]), m = Number(ORE_MESE_INIZIO.split("-")[1]);
  const fa = Number(ORE_MESE_FINE.split("-")[0]), fm = Number(ORE_MESE_FINE.split("-")[1]);
  while (a < fa || (a === fa && m <= fm)) {
    out.push(a + "-" + (m < 10 ? "0" : "") + m);
    m++;
    if (m > 12) { m = 1; a++; }
  }
  return out;
}

function meseCorrenteOre_() {
  const mesi = mesiOre_();
  const d = new Date();
  const k = d.getFullYear() + "-" + (d.getMonth() < 9 ? "0" : "") + (d.getMonth() + 1);
  return mesi.indexOf(k) >= 0 ? k : (k < mesi[0] ? mesi[0] : mesi[mesi.length - 1]);
}

function arrotonda2_(x) { return Math.round(x * 100) / 100; }
function numeroOre_(v) {
  const n = Number(String(v == null ? "" : v).replace(",", "."));
  return isFinite(n) && n > 0 ? arrotonda2_(n) : 0;
}

function scriviIntestazioneOre_(sh, mesi) {
  const intest = ["Volontario"].concat(mesi, ["Ultimo aggiornamento"]);
  const r = sh.getRange(1, 1, 1, intest.length);
  r.setNumberFormat("@"); // i mesi restano testo ("2026-09"), non diventano date
  r.setValues([intest]);
  r.setFontWeight("bold");
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);
}

// Il primo formato aveva un solo totale ("Ore"): lo porto nel mese corrente e "Mese precedente" in quello prima
function migraOreVecchie_(sh, mesi) {
  const n = sh.getLastRow() - 1;
  const vecchie = n > 0 ? sh.getRange(2, 1, n, 4).getValues() : [];
  const iCorr = mesi.indexOf(meseCorrenteOre_());
  sh.clear();
  scriviIntestazioneOre_(sh, mesi);
  vecchie.forEach(r => {
    const nome = String(r[0]).trim().toUpperCase();
    if (VOLONTARI.indexOf(nome) < 0) return;
    const riga = [nome].concat(mesi.map(() => 0), [r[3] || ""]);
    riga[1 + iCorr] = numeroOre_(r[1]);
    if (iCorr > 0 && r[2] !== "" && r[2] != null) riga[iCorr] = numeroOre_(r[2]);
    sh.appendRow(riga);
  });
  proprieta_().deleteProperty("ORE_INIZIO");
}

function getFoglioOre_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const mesi = mesiOre_();
  let sh = ss.getSheetByName(FOGLIO_ORE);
  if (!sh) {
    sh = ss.insertSheet(FOGLIO_ORE);
    scriviIntestazioneOre_(sh, mesi);
  } else if (String(sh.getRange(1, 2).getValue()) === "Ore") {
    migraOreVecchie_(sh, mesi);
  }
  const n = sh.getLastRow() - 1;
  const presenti = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0]).trim().toUpperCase()) : [];
  VOLONTARI.forEach(v => { if (presenti.indexOf(v) < 0) sh.appendRow([v].concat(mesi.map(() => 0), [""])); });
  return sh;
}

function leggiOre_(sh, mesi) {
  const n = sh.getLastRow() - 1;
  const nCol = 2 + mesi.length;
  const per = {};
  if (n > 0) {
    sh.getRange(2, 1, n, nCol).getValues().forEach(r => {
      const nome = String(r[0]).trim().toUpperCase();
      if (VOLONTARI.indexOf(nome) >= 0 && !per[nome]) per[nome] = r;
    });
  }
  return VOLONTARI.map(nome => {
    const r = per[nome] || [];
    const m = {};
    mesi.forEach((k, i) => { m[k] = numeroOre_(r[1 + i]); });
    return { volontario: nome, mesi: m, aggiornato: isoData_(r[1 + mesi.length]) };
  });
}

function statoOre_(sh) {
  const mesi = mesiOre_();
  return { ore: leggiOre_(sh, mesi), oreMesi: mesi, oreSettimanali: ORE_SETTIMANALI, giornoRiposo: GIORNO_RIPOSO };
}

function trovaRigaOre_(sh, nome) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  const nomi = sh.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < nomi.length; i++) if (String(nomi[i][0]).trim().toUpperCase() === nome) return i + 2;
  return 0;
}

function azzeraMeseOre_(sh, col) {
  const n = sh.getLastRow() - 1;
  if (n > 0) {
    const zeri = [];
    for (let i = 0; i < n; i++) zeri.push([0]);
    sh.getRange(2, col, n, 1).setValues(zeri);
  }
  SpreadsheetApp.flush();
}

// Chiamata da doPost (lock già preso)
function gestisciOre_(dati) {
  const sh = getFoglioOre_();
  const mesi = mesiOre_();
  const azione = dati.azione;
  const idx = mesi.indexOf(String(dati.mese || ""));
  if (idx < 0) throw new Error("Mese non valido.");
  const col = 2 + idx;

  if (azione === "ore_reset") {
    verificaPin_(dati.pin); // azzerare un mese per tutti: serve il PIN
    azzeraMeseOre_(sh, col);
    return Object.assign({ ok: true }, statoOre_(sh));
  }

  const nome = normalizza_(dati.volontario);
  if (!nome) throw new Error("Volontario non valido");
  const riga = trovaRigaOre_(sh, nome);
  if (!riga) throw new Error("Volontario non trovato nel foglio Ore.");
  const attuale = numeroOre_(sh.getRange(riga, col).getValue());

  let nuovo;
  if (azione === "ore_incrementa") {
    // si invia la variazione, non il totale: due persone che premono insieme non si cancellano a vicenda
    const delta = Number(dati.delta);
    if (!isFinite(delta) || Math.abs(delta) > 100) throw new Error("Valore non valido.");
    nuovo = attuale + delta;
  } else if (azione === "ore_imposta") {
    const v = Number(dati.valore);
    if (!isFinite(v) || v < 0 || v > ORE_MAX) throw new Error("Inserisci un numero di ore tra 0 e " + ORE_MAX + ".");
    nuovo = v;
  } else {
    throw new Error("Azione non valida");
  }
  nuovo = Math.min(ORE_MAX, Math.max(0, arrotonda2_(nuovo)));
  sh.getRange(riga, col).setValue(nuovo);
  sh.getRange(riga, 2 + mesi.length).setValue(new Date());
  sh.getRange(riga, 2 + mesi.length).setNumberFormat("dd/MM/yyyy HH:mm");
  SpreadsheetApp.flush();
  return Object.assign({ ok: true }, statoOre_(sh));
}

// Menu del foglio: Turni > Azzera ore del mese corrente (senza PIN: chi ha il foglio è il proprietario)
function azzeraOreMeseDalFoglio() {
  const ui = SpreadsheetApp.getUi();
  const mese = meseCorrenteOre_();
  if (ui.alert("Azzera ore del mese", "Porto a zero le ore di tutti i volontari per " + mese + ". Gli altri mesi non cambiano. Continuare?", ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    azzeraMeseOre_(getFoglioOre_(), 2 + mesiOre_().indexOf(mese));
  } finally {
    lock.releaseLock();
  }
}
