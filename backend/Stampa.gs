// Stampa.gs: scheda "Stampa" e PDF. File separato dentro lo stesso progetto Apps Script.
// Usa FOGLIO, CAPACITA, colonna_ e getFoglio_ definiti in Code.gs.
// Funziona dal menu del foglio con il codice salvato: non richiede una nuova distribuzione della web app.

// ===== Foglio "Stampa": tabella giorni x turni, si aggiorna da sola =====
const FOGLIO_STAMPA = "Stampa";
const GIORNI_ESTESI = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];

function lettera_(n) {
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

// Le formule scritte da script usano il separatore degli argomenti della lingua del foglio:
// "," per l'inglese, ";" per l'italiano e altre lingue con la virgola decimale.
// Lo si scopre provando una formula di test.
function separatore_(sh) {
  const t = sh.getRange("F1");
  t.setFormula("=SUM(1,1)");
  SpreadsheetApp.flush();
  const funziona = t.getValue() === 2;
  t.clear();
  return funziona ? "," : ";";
}

// Crea (o ricostruisce) la scheda "Stampa". Le celle sono formule che leggono la scheda "Turni":
// ogni scelta, e ogni modifica fatta a mano nel foglio, compare da sola.
function creaFoglioStampa() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  getFoglio_(); // si assicura che la scheda "Turni" esista
  let sh = ss.getSheetByName(FOGLIO_STAMPA);
  if (sh) {
    sh.getDataRange().breakApart();
    sh.clear();
    sh.clearConditionalFormatRules();
  } else {
    sh = ss.insertSheet(FOGLIO_STAMPA);
  }
  sh.setHiddenGridlines(true);
  const sep = separatore_(sh);

  // Titolo
  sh.getRange("A1:C1").merge().setValue("Turni Servizio Civile – Misericordia di Marineo")
    .setFontSize(18).setFontWeight("bold").setFontColor("#076aa3").setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.setRowHeight(1, 44);
  sh.getRange("A2").setValue("Aggiornato al").setFontColor("#5a6b7a").setHorizontalAlignment("right");
  sh.getRange("B2").setFormula("=TODAY()").setNumberFormat("dd/MM/yyyy").setFontColor("#5a6b7a").setHorizontalAlignment("left");

  // Intestazione tabella
  sh.getRange("A4:C4").setValues([["Giorno", "Mattina", "Pomeriggio"]])
    .setBackground("#0b8fd0").setFontColor("#ffffff").setFontWeight("bold").setFontSize(13)
    .setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.setRowHeight(4, 34);

  // Corpo: una riga per giorno, nomi in ordine alfabetico, uno per riga
  for (let d = 0; d < 7; d++) {
    const riga = 5 + d;
    sh.getRange(riga, 1).setValue(GIORNI_ESTESI[d]);
    ["M", "P"].forEach((t, i) => {
      const col = lettera_(colonna_(d, t));
      const celle = FOGLIO + '!' + col + '$2:' + col;
      const nomi = FOGLIO + '!$B$2:$B';
      const formula = '=IFERROR(TEXTJOIN(CHAR(10)' + sep + 'TRUE' + sep + 'SORT(FILTER(ARRAYFORMULA(PROPER(' + nomi + ')&IF(' + celle + '="X"' + sep + '""' + sep + '" ("&' + celle + '&")"))' + sep + celle + '<>"")))' + sep + '"")';
      sh.getRange(riga, 2 + i).setFormula(formula);
    });
  }

  const corpo = sh.getRange("A5:C11");
  corpo.setFontSize(13).setVerticalAlignment("middle").setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP)
    .setBorder(true, true, true, true, true, true, "#9bb4c4", SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange("A5:A11").setFontWeight("bold").setHorizontalAlignment("center").setBackground("#eef5fa");
  sh.getRange("B5:C11").setHorizontalAlignment("center");
  sh.getRange("A4:C4").setBorder(true, true, true, true, true, true, "#0b8fd0", SpreadsheetApp.BorderStyle.SOLID);
  sh.setRowHeights(5, 7, 96); // spazio per 4 nomi; se i nomi sono di più, allarga la riga a mano
  sh.setColumnWidth(1, 130);
  sh.setColumnWidths(2, 2, 250);

  // Turni oltre la capienza (straordinari): cella rossa chiara
  const regola = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND(B5<>""' + sep + 'LEN(B5)-LEN(SUBSTITUTE(B5' + sep + 'CHAR(10)' + sep + '""))+1>' + CAPACITA + ')')
    .setBackground("#fde2e2").setRanges([sh.getRange("B5:C11")]).build();
  sh.setConditionalFormatRules([regola]);

  sh.getRange("A13:C13").merge().setValue("Celle rosse: turno straordinario (oltre " + CAPACITA + " volontari).")
    .setFontSize(10).setFontColor("#5a6b7a").setHorizontalAlignment("left");

  sh.activate();
}

// Mostra un link al PDF della scheda "Stampa", già impaginato per A4
function apriPdfStampa() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(FOGLIO_STAMPA);
  if (!sh) { ui.alert('Crea prima la scheda "Stampa" dal menu Turni.'); return; }
  const url = "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/export?format=pdf&gid=" + sh.getSheetId() +
    "&portrait=true&size=A4&fitw=true&gridlines=false&printtitle=false&sheetnames=false&pagenum=UNDEFINED" +
    "&horizontal_alignment=CENTER&top_margin=0.5&bottom_margin=0.5&left_margin=0.5&right_margin=0.5";
  const html = HtmlService.createHtmlOutput(
    '<div style="font-family:Arial,sans-serif;font-size:14px">' +
    '<p>Il PDF dei turni è pronto.</p>' +
    '<p><a href="' + url + '" target="_blank" style="display:inline-block;padding:10px 16px;background:#0b8fd0;color:#fff;border-radius:6px;text-decoration:none;font-weight:bold">Apri PDF da stampare</a></p>' +
    '</div>').setWidth(320).setHeight(140);
  ui.showModalDialog(html, "PDF da stampare");
}


// Esporta esclusivamente la scheda esistente: nessuna modifica al foglio o ai permessi Drive.
function esportaStampaSede_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName("Stampa in Sede");
  if (!sh) throw new Error('Il foglio "Stampa in Sede" non esiste.');
  // Avoid silently omitting custom-time bookings in a still-unmigrated known print formula.
  if(Object.keys(leggiStato_(getFoglio_()).orari||{}).length){
    const legacy=[sh,ss.getSheetByName("Stampa")].filter(Boolean).some(x=>stampaAnalisiV2_(x).some(y=>y.modifica));
    if(legacy)throw Error("Formule di stampa da aggiornare. Esegui aggiornaFormuleStampaInSedeV2 dall’editor Apps Script.");
  }
  SpreadsheetApp.flush();
  const url = "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/export?format=pdf" +
    "&gid=" + sh.getSheetId() + "&size=A4&portrait=false&scale=4" +
    "&gridlines=false&printtitle=false&sheetnames=false&pagenum=UNDEFINED" +
    "&horizontal_alignment=CENTER&top_margin=0.25&bottom_margin=0.25&left_margin=0.25&right_margin=0.25" +
    "&attachment=true&fzr=false&fzc=false";
  const res = UrlFetchApp.fetch(url, {
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error("Esportazione PDF non riuscita (HTTP " + res.getResponseCode() + ").");
  const blob = res.getBlob();
  const bytes = blob.getBytes();
  if (bytes.length < 5 || bytes.slice(0, 5).join(",") !== "37,80,68,70,45") throw new Error("Google non ha restituito un PDF valido.");
  if (bytes.length > 10 * 1024 * 1024) throw new Error("PDF troppo grande per la PWA.");
  return { ok: true, mime: "application/pdf", nome: "Turni-in-sede-" + settimanaAttiva_() + ".pdf", pdf: Utilities.base64Encode(bytes) };
}

// Esegui una volta dall'editor Apps Script per autorizzare la nuova esportazione.
function autorizzaStampaSede() {
  const r = esportaStampaSede_();
  Logger.log("Esportazione riuscita: " + r.nome);
}

// Narrow migration: only the known FILTER(Turni!B...,Turni!C...="X") pattern.
// Retains the original separators, layout, surrounding TEXTJOIN/SORT/PROPER and date formulas.
function stampaFormulaV2_(formula){
  return String(formula||"").replace(/\bFILTER\s*\(\s*((?:'Turni'|Turni)!\$?B\$?(\d+):\$?B(?:\$?\d+)?)\s*([;,])\s*((?:'Turni'|Turni)!\$?([C-P])\$?(\d+):\$?\5(?:\$?\d+)?)\s*=\s*"X"\s*\)/gi,
    (match,nomi,row,sep,celle,col,cellRow)=>{
      if(row!==cellRow)return match;
      return 'FILTER(ARRAYFORMULA(PROPER('+nomi+')&IF('+celle+'="X"'+sep+'""'+sep+'" ("&'+celle+'&")"))'+sep+celle+'<>"")';
    });
}
function stampaAnalisiV2_(sh){
  const out=[];
  sh.getDataRange().getFormulas().forEach((row,i)=>row.forEach((f,j)=>{
    if(!f)return;
    const nuovo=stampaFormulaV2_(f);
    if(nuovo!==f||/Turni!/i.test(f)||/'Turni'!/i.test(f)||/["']X["']/i.test(f)||/\b(TODAY|OGGI|WEEKDAY|GIORNO\.SETTIMANA)\s*\(/i.test(f)){
      out.push({foglio:sh.getName(),cella:lettera_(j+1)+(i+1),riga:i+1,colonna:j+1,formula:f,nuova:nuovo,modifica:nuovo!==f});
    }
  }));
  return out;
}
// Read-only diagnostic: formulas only, no cell contents or changes.
function diagnosticaStampaInSedeV2(){
  const ss=SpreadsheetApp.getActiveSpreadsheet(),out=[];
  ["Stampa","Stampa in Sede"].forEach(n=>{const sh=ss.getSheetByName(n);if(sh)out.push(...stampaAnalisiV2_(sh));});
  Logger.log(JSON.stringify(out));return out;
}
// Run once after copying all v2 sources. Does not recreate sheets or modify formatting.
function aggiornaFormuleStampaInSedeV2(){
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    const ss=SpreadsheetApp.getActiveSpreadsheet(),out=[];
    ["Stampa","Stampa in Sede"].forEach(n=>{const sh=ss.getSheetByName(n);if(!sh)return;
      stampaAnalisiV2_(sh).filter(x=>x.modifica).forEach(x=>{sh.getRange(x.riga,x.colonna).setFormula(x.nuova);out.push({foglio:n,cella:x.cella});});
    });
    SpreadsheetApp.flush();Logger.log(JSON.stringify({aggiornate:out}));return out;
  }finally{lock.releaseLock();}
}
