// Avvisi.gs: bacheca avvisi. File separato dentro lo stesso progetto Apps Script.
// Tutti possono scrivere, modificare ed eliminare (scelta di fiducia). Ogni avviso è una riga della scheda "Avvisi".

const FOGLIO_AVVISI = "Avvisi";
const MAX_AVVISI_MOSTRATI = 100; // quanti ne restituisce alla pagina (i più recenti)
const MAX_AVVISI_TENUTI = 300;   // oltre questa soglia i più vecchi vengono cancellati dal foglio
const COL_AVVISI = 7;            // ID | Creato | Autore | Titolo | Testo | Modificato

function getFoglioAvvisi_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(FOGLIO_AVVISI);
  if (!sh) {
    sh = ss.insertSheet(FOGLIO_AVVISI);
    sh.appendRow(["ID", "Creato", "Autore", "Titolo", "Testo", "Modificato", "Anonimo"]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, COL_AVVISI).setFontWeight("bold");
    sh.setColumnWidth(5, 420);
  }
  if(sh.getMaxColumns()<COL_AVVISI)sh.insertColumnsAfter(sh.getMaxColumns(),COL_AVVISI-sh.getMaxColumns());
  if(!sh.getRange(1,7).getValue())sh.getRange(1,7).setValue("Anonimo").setFontWeight("bold");
  return sh;
}

// Toglie caratteri di controllo e limita la lunghezza
function pulisciTesto_(v, max, multiriga) {
  let s = String(v == null ? "" : v)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B]/g, "");
  if (!multiriga) s = s.replace(/\n+/g, " ");
  return s.trim().slice(0, max);
}

// Un testo che inizia con = + - @ potrebbe essere letto come formula: lo si rende inerte con un carattere invisibile
function sicuraCella_(s) { return /^[=+\-@]/.test(s) ? "\u200B" + s : s; }
function leggiCella_(v) { return String(v == null ? "" : v).replace(/^\u200B/, ""); }
function isoData_(v) { return v instanceof Date ? v.toISOString() : String(v || ""); }

function leggiAvvisi_(sh) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  const righe = sh.getRange(2, 1, n, COL_AVVISI).getValues();
  const lista = righe.filter(r => r[0] !== "" && r[0] != null).map(r => ({
    id: String(r[0]),
    creato: isoData_(r[1]),
    autore: leggiCella_(r[2]),
    titolo: leggiCella_(r[3]),
    testo: leggiCella_(r[4]),
    modificato: isoData_(r[5]),
    anonimo: r[6]===true
  }));
  lista.sort((a, b) => b.creato.localeCompare(a.creato)); // le date ISO si ordinano come testo
  return lista.slice(0, MAX_AVVISI_MOSTRATI);
}

function avvisiPubblici_(lista,actor){
  return lista.map(a=>{const proprio=normalizza_(a.autore)===actor;return {...a,autore:a.anonimo?"Anonimo":a.autore,proprio};});
}
function trovaRigaAvviso_(sh, id) {
  const n = sh.getLastRow() - 1;
  if (n < 1 || !id) return 0;
  const ids = sh.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

function campiAvviso_(dati) {
  const testo = pulisciTesto_(dati.testo, 1000, true);
  if (!testo) throw new Error("Scrivi il testo dell'avviso.");
  return {
    testo: testo,
    autore: pulisciTesto_(dati.autore, 40, false) || "Anonimo",
    titolo: pulisciTesto_(dati.titolo, 80, false)
  };
}

// Chiamata da doPost, che ha già preso il lock: due scritture insieme non si pestano i piedi.
function gestisciAvviso_(dati) {
  const sh = getFoglioAvvisi_();
  const azione = dati.azione;

  if (azione === "avviso_crea") {
    const c = campiAvviso_(dati);
    const id = Utilities.getUuid();
    const riga = sh.getLastRow() + 1;
    sh.getRange(riga, 1).setNumberFormat("@");
    sh.getRange(riga, 3, 1, 3).setNumberFormat("@"); // testo semplice: niente numeri, date o formule
    sh.getRange(riga, 1, 1, COL_AVVISI).setValues([[id, new Date(), sicuraCella_(c.autore), sicuraCella_(c.titolo), sicuraCella_(c.testo), "", dati.anonimo===true]]);
    sh.getRange(riga, 2).setNumberFormat("dd/MM/yyyy HH:mm");
    const totale = sh.getLastRow() - 1;
    if (totale > MAX_AVVISI_TENUTI) sh.deleteRows(2, totale - MAX_AVVISI_TENUTI);
    SpreadsheetApp.flush();
    return { ok: true, id: id, avvisi: leggiAvvisi_(sh) };
  }

  if (azione === "avviso_modifica") {
    const riga = trovaRigaAvviso_(sh, String(dati.id || ""));
    if (!riga) throw new Error("Questo avviso non esiste più.");
    const c = campiAvviso_(dati);
    sh.getRange(riga, 3, 1, 3).setNumberFormat("@");
    sh.getRange(riga, 3, 1, 3).setValues([[sicuraCella_(c.autore), sicuraCella_(c.titolo), sicuraCella_(c.testo)]]);
    sh.getRange(riga, 6).setNumberFormat("dd/MM/yyyy HH:mm");
    sh.getRange(riga, 6).setValue(new Date());
    sh.getRange(riga,7).setValue(dati.anonimo===true);
    SpreadsheetApp.flush();
    return { ok: true, avvisi: leggiAvvisi_(sh) };
  }

  if (azione === "avviso_elimina") {
    const riga = trovaRigaAvviso_(sh, String(dati.id || ""));
    if (!riga) throw new Error("Questo avviso non esiste più.");
    sh.deleteRow(riga);
    SpreadsheetApp.flush();
    return { ok: true, avvisi: leggiAvvisi_(sh) };
  }

  throw new Error("Azione non valida");
}
