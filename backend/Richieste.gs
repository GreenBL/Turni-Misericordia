// Richieste.gs: richieste di spostamento o permesso a turni bloccati.
// File separato dentro lo stesso progetto Apps Script. Usa funzioni di Code.gs, Avvisi.gs e Blocco.gs.
// Chiunque può inviare o annullare una richiesta; per gestirla (spostare il volontario) serve il PIN.

const FOGLIO_RICHIESTE = "Richieste";
const COL_RICH = 13; // ID | Creato | Volontario | Giorno | Tipo | Nota | Stato | Gestita il | Dettaglio
const TIPI_RICHIESTA = ["Spostamento", "Permesso", "Malattia", "Scambio"];
const NOMI_GIORNI_RICH = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
const MAX_RICHIESTE_MOSTRATE = 60;
const MAX_RICHIESTE_TENUTE = 200;

function getFoglioRichieste_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(FOGLIO_RICHIESTE);
  if (!sh) {
    sh = ss.insertSheet(FOGLIO_RICHIESTE);
    sh.appendRow(["ID", "Creato", "Volontario", "Giorno", "Tipo", "Nota", "Stato", "Gestita il", "Dettaglio"]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, COL_RICH).setFontWeight("bold");
    sh.setColumnWidth(6, 260);
    sh.setColumnWidth(9, 300);
  }
  if(sh.getMaxColumns()<COL_RICH)sh.insertColumnsAfter(sh.getMaxColumns(),COL_RICH-sh.getMaxColumns());
  const h=sh.getRange(1,10,1,3);if(h.getValues()[0][0]!=="Da")h.setValues([["Da","A","Disponibilità JSON"]]);
  if(sh.getRange(1,13).getValue()!=="Settimana")sh.getRange(1,13).setValue("Settimana");
  return sh;
}
function leggiRichieste_(sh) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return richiesteDaRighe_(sh.getRange(2, 1, n, COL_RICH).getValues());
}
// Snapshot path: read header and rows together, retaining legacy schema migration fallback.
function leggiRichiesteSnapshot_(){
  const sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(FOGLIO_RICHIESTE);
  if(!sh||sh.getMaxColumns()<COL_RICH)return leggiRichieste_(getFoglioRichieste_());
  const last=sh.getLastRow();
  if(last<1)return leggiRichieste_(getFoglioRichieste_());
  const rows=sh.getRange(1,1,last,COL_RICH).getValues();
  if(rows[0][9]!=="Da"||rows[0][12]!=="Settimana")return leggiRichieste_(getFoglioRichieste_());
  return richiesteDaRighe_(rows.slice(1));
}
function richiesteDaRighe_(rows){
  const lista = [];
  rows.forEach(r => {
    const giorno = NOMI_GIORNI_RICH.indexOf(leggiCella_(r[3]));
    if (!r[0] || giorno < 0) return;
    lista.push({
      id: String(r[0]),settimana: richiestaWeek_(r),
      creato: isoData_(r[1]),
      volontario: leggiCella_(r[2]),
      giorno: giorno,
      tipo: leggiCella_(r[4]),
      nota: leggiCella_(r[5]),
      stato: ["Gestita","Rifiutata"].includes(leggiCella_(r[6])) ? "gestita" : "aperta",rifiutata:leggiCella_(r[6])==="Rifiutata",da:String(r[9]||""),a:String(r[10]||""),candidati:notifyCandidates_(r[11]),
      gestita: isoData_(r[7]),
      dettaglio: leggiCella_(r[8])
    });
  });
  // prima quelle da gestire, poi le più recenti
  lista.sort((a, b) => (a.stato === b.stato ? b.creato.localeCompare(a.creato) : (a.stato === "aperta" ? -1 : 1)));
  return lista.slice(0, MAX_RICHIESTE_MOSTRATE);
}

function trovaRigaRichiesta_(sh, id) {
  const n = sh.getLastRow() - 1;
  if (n < 1 || !id) return 0;
  const ids = sh.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

function nomeTurno_(k) {
  const p = k.split("-");
  return GIORNI[Number(p[0])] + (p[1] === "M" ? " mattina" : " pomeriggio");
}

// Scrive i turni di un volontario (come fa la pagina, ma senza controllare blocco e capienza: l'ha deciso chi ha il PIN)
function scriviTurniVolontario_(sh, st, nome, turni, orari) {
  disponibilitaValida_(disponibilitaSettimanaFoglio_(sh),nome,turni);
  const riga = [new Date(), nome];
  for (let d = 0; d < 7; d++) ["M", "P"].forEach(t => riga.push(turni.indexOf(d + "-" + t) >= 0 ? (orari ? orari[d+"-"+t] : st.orari?.[d+"-"+t]?.[nome]) || "X" : ""));
  const dest = st.per[nome] ? st.per[nome].riga : sh.getLastRow() + 1;
  sh.getRange(dest, 1, 1, N_COLONNE).setValues([riga]);
  sh.getRange(dest, 1).setNumberFormat("dd/MM/yyyy HH:mm:ss");
}

// Chiamata da doPost (lock già preso)
function richiestaWeek_(r){return r[12] instanceof Date?Utilities.formatDate(r[12],"Europe/Rome","yyyy-MM-dd"):String(r[12]||settimanaAttiva_());}
function gestisciRichiesta_(dati,actor) {
  const sh = getFoglioRichieste_();
  const azione = dati.azione,week=dati.settimana||settimanaAttiva_();

  if (azione === "richiesta_crea") {
    const target=disponibilitaFoglio_(week);
    const nome = normalizza_(dati.volontario);
    if (!nome) throw new Error("Scegli il tuo cognome.");
    const giorno = Number(dati.giorno);
    if (!Number.isInteger(giorno) || giorno < 0 || giorno > 6) throw new Error("Scegli il giorno.");
    const tipo = String(dati.tipo || "");
    if (TIPI_RICHIESTA.indexOf(tipo) < 0) throw new Error("Scegli se è uno spostamento o un permesso.");
    const nota = tipo==="Malattia"?"":pulisciTesto_(dati.nota, 120, false);
    const nomeGiorno = NOMI_GIORNI_RICH[giorno],st=leggiStato_(target),cfg=ccConfig_();
    let da="",a="";
    if(["Spostamento","Scambio"].includes(tipo)){const mine=(st.per[nome]||{}).turni||[],m=giorno+"-M",p=giorno+"-P";if(mine.includes(m)===mine.includes(p))throw Error("Devi avere un solo turno nel giorno scelto.");da=mine.includes(m)?m:p;a=da===m?p:m;if(cfg.chiusi.includes(a))throw Error("Turno richiesto chiuso.");}
    disponibilitaGiorno_(week,giorno);if(disponibilitaBloccato_(week,nome,giorno+"-M"))throw Error("Giorno già non disponibile.");
    const doppia = leggiRichieste_(sh).some(r => r.stato === "aperta" && r.volontario === nome && r.giorno === giorno && r.settimana===week);
    if (doppia) throw new Error("Hai già inviato questa richiesta: è in attesa di essere gestita.");
    const riga = sh.getLastRow() + 1;
    sh.getRange(riga, 1, 1, COL_RICH).setNumberFormat("@");
    sh.getRange(riga, 1, 1, COL_RICH).setValues([[Utilities.getUuid(), new Date(), nome, nomeGiorno, tipo, sicuraCella_(nota), "Aperta", "", "",da,a,"[]",week]]);
    sh.getRange(riga, 2).setNumberFormat("dd/MM/yyyy HH:mm");
    const totale = sh.getLastRow() - 1;
    if (totale > MAX_RICHIESTE_TENUTE) sh.deleteRows(2, totale - MAX_RICHIESTE_TENUTE);
    SpreadsheetApp.flush();
    const full=a&&(st.slot[a]||[]).length>=cfg.capacita,dest=[...new Set([...notifyStaff_(),...(full?st.slot[a]:[])])].filter(n=>n!==actor);
    return {ok:true,richieste:leggiRichieste_(sh),_notifications:[["richieste","Nuova richiesta",nome+" · "+(a?nomeTurno_(da)+" → "+nomeTurno_(a):nomeGiorno)+(full?" · Turno pieno":""),"turni",dest]]};
  }
  if(azione==="richiesta_candidatura"||azione==="richiesta_rifiuta"){
    const target=disponibilitaFoglio_(week);
    const row=trovaRigaRichiesta_(sh,String(dati.id||""));if(!row)throw Error("Richiesta non trovata.");
    const r=sh.getRange(row,1,1,COL_RICH).getValues()[0],nome=String(r[2]),da=String(r[9]),a=String(r[10]);
    if(richiestaWeek_(r)!==week)throw Error("Settimana della richiesta non valida.");
    if(leggiCella_(r[6])!=="Aperta")throw Error("Richiesta già gestita.");
    if(azione==="richiesta_rifiuta"){authRequireRole_(dati,["admin","moderator"]);sh.getRange(row,7,1,3).setValues([["Rifiutata",new Date(),"Richiesta rifiutata."]]);SpreadsheetApp.flush();return {ok:true,richieste:leggiRichieste_(sh),_notifications:[["richieste","Richiesta rifiutata","La richiesta non è stata approvata.","turni",[nome,...notifyCandidates_(r[11])]]]};}
    if(typeof dati.disponibile!=="boolean"||actor===nome||!da||!a)throw Error("Disponibilità non valida.");
    const st=leggiStato_(target),mine=(st.per[actor]||{}).turni||[],other=(st.per[nome]||{}).turni||[],cfg=ccConfig_();
    if(dati.disponibile&&(!mine.includes(a)||mine.includes(da)||!other.includes(da)||other.includes(a)||cfg.chiusi.includes(a)||cfg.chiusi.includes(da)))throw Error("Scambio non compatibile.");
    disponibilitaGiorno_(week,Number(a[0]));
    const set=new Set(notifyCandidates_(r[11])),had=set.has(actor);
    if(dati.disponibile)set.add(actor);else set.delete(actor);
    sh.getRange(row,12).setValue(JSON.stringify([...set]));SpreadsheetApp.flush();
    return {ok:true,richieste:leggiRichieste_(sh),_notifications:had===dati.disponibile?[]:[["richieste",dati.disponibile?"Disponibilità allo scambio":"Disponibilità ritirata",actor+" · Richiesta di "+nome,"turni",[...new Set([nome,...notifyStaff_()])].filter(n=>n!==actor)]]};
  }
  if (azione === "richiesta_elimina") {
    const riga = trovaRigaRichiesta_(sh, String(dati.id || ""));
    if (!riga) throw new Error("Questa richiesta non esiste più.");
    if(leggiCella_(sh.getRange(riga,7).getValue())!=="Aperta")throw Error("Una richiesta gestita non può essere eliminata.");
    sh.deleteRow(riga);
    SpreadsheetApp.flush();
    return { ok: true, richieste: leggiRichieste_(sh) };
  }

  if (azione === "richiesta_gestisci" || azione === "richiesta_scambia") {
    authRequireRole_(dati,['admin','moderator']);
    const riga = trovaRigaRichiesta_(sh, String(dati.id || ""));
    if (!riga) throw new Error("Questa richiesta non esiste più.");
    const cella = sh.getRange(riga, 1, 1, COL_RICH).getValues()[0];
    if(richiestaWeek_(cella)!==week)throw Error("Settimana della richiesta non valida.");
    const target=disponibilitaFoglio_(week),day=NOMI_GIORNI_RICH.indexOf(leggiCella_(cella[3]));disponibilitaGiorno_(week,day);
    if (leggiCella_(cella[6]) !== "Aperta") throw new Error("Questa richiesta è già stata gestita.");
    const nome = normalizza_(leggiCella_(cella[2]));
    if (!nome) throw new Error("Volontario non valido nella richiesta.");
    if (azione === "richiesta_scambia") {
      if (!["Spostamento","Scambio"].includes(leggiCella_(cella[4]))) throw new Error("Lo scambio è disponibile solo per richieste di spostamento.");
      if (!dati.settimana) throw Error("Settimana mancante.");
      const partner = normalizza_(dati.partner);
      const da = dati.da, a = dati.a;
      if (!partner || partner === nome || typeof da !== "string" || typeof a !== "string" || !/^[0-6]-[MP]$/.test(da) || !/^[0-6]-[MP]$/.test(a) || da[0] !== a[0] || da === a) throw new Error("Scambio non valido.");
      if(cella[9]&&(String(cella[9])!==da||String(cella[10])!==a))throw Error("Scambio diverso da quello richiesto.");
      if(ccConfig_().chiusi.includes(da)||ccConfig_().chiusi.includes(a))throw Error("Turno chiuso.");disponibilitaGiorno_(week,Number(da[0]));
      validaTurni_([da, a]);disponibilitaValida_(week,nome,[a]);disponibilitaValida_(week,partner,[da]);
      const turniSh = target;
      const st = leggiStato_(turniSh);
      const v1 = st.per[nome], v2 = st.per[partner];
      if (!v1 || !v2 || !v1.turni.includes(da) || v1.turni.includes(a) || !v2.turni.includes(a) || v2.turni.includes(da)) throw new Error("I turni sono cambiati. Aggiorna e scegli di nuovo il volontario.");
      // Una sola scrittura delle due colonne del giorno, sotto il lock di doPost.
      // Conserva tutte le celle intermedie, incluse eventuali formule.
      const prima = Math.min(v1.riga, v2.riga), ultima = Math.max(v1.riga, v2.riga);
      const range = turniSh.getRange(prima, colonna_(Number(da[0]), "M"), ultima - prima + 1, 2);
      const valori = range.getValues(), formule = range.getFormulas();
      const originali = valori.map((r,i) => r.map((v,j) => formule[i][j] || v));
      const nuovi = originali.map(r => r.slice());
      const cDa = da[2] === "M" ? 0 : 1, cA = 1 - cDa;
      nuovi[v1.riga-prima][cDa] = "";
      nuovi[v1.riga-prima][cA] = orarioValido_(String(valori[v2.riga-prima][cA]))||"X";
      nuovi[v2.riga-prima][cA] = "";
      nuovi[v2.riga-prima][cDa] = orarioValido_(String(valori[v1.riga-prima][cDa]))||"X";
      const dettaglio = "Scambio con " + partner + ": " + nomeTurno_(da) + " ↔ " + nomeTurno_(a) + ".";
      range.setValues(nuovi);
      try {
        sh.getRange(riga, 7, 1, 3).setValues([["Gestita", new Date(), dettaglio]]);
        SpreadsheetApp.flush();
      } catch (err) {
        range.setValues(originali);
        sh.getRange(riga, 7, 1, 3).setValues([cella.slice(6,9)]);
        SpreadsheetApp.flush();
        throw err;
      }
      return {ok:true,richieste:leggiRichieste_(sh),_notifications:[["richieste","Scambio approvato",dettaglio,"turni",[nome,partner]]]};
    }
    const tipo=leggiCella_(cella[4]);
    if(["Permesso","Malattia"].includes(tipo)){
      disponibilitaAssenza_(week,day,nome,tipo);const dettaglio=tipo+" registrato per l’intera giornata.";
      sh.getRange(riga,7,1,3).setValues([["Gestita",new Date(),dettaglio]]);SpreadsheetApp.flush();
      return {ok:true,richieste:leggiRichieste_(sh),_notifications:[["richieste","Assenza registrata",dettaglio,"turni",[nome]]]};
    }
    if(tipo==="Scambio")throw Error("Seleziona un partner per lo scambio.");
    const nuovi = validaTurni_(dati.turni);disponibilitaValida_(week,nome,nuovi);

    const turniSh = target;
    const st = leggiStato_(turniSh);
    const vecchi = st.per[nome] ? st.per[nome].turni : [];
    const tolti = vecchi.filter(k => nuovi.indexOf(k) < 0);
    const aggiunti = nuovi.filter(k => vecchi.indexOf(k) < 0);
    let dettaglio = "Nessuna modifica ai turni.";
    if (tolti.length || aggiunti.length) {
      scriviTurniVolontario_(turniSh, st, nome, nuovi);
      const parti = [];
      if (tolti.length) parti.push("Tolto: " + tolti.map(nomeTurno_).join(", "));
      if (aggiunti.length) parti.push("Aggiunto: " + aggiunti.map(nomeTurno_).join(", "));
      dettaglio = parti.join(". ") + ".";
    }
    sh.getRange(riga, 7, 1, 3).setNumberFormat("@");
    sh.getRange(riga, 7, 1, 3).setValues([["Gestita", "", dettaglio]]);
    sh.getRange(riga, 8).setNumberFormat("dd/MM/yyyy HH:mm");
    sh.getRange(riga, 8).setValue(new Date());
    SpreadsheetApp.flush();
    return {ok:true,richieste:leggiRichieste_(sh),_notifications:[["richieste",tolti.length||aggiunti.length?"Richiesta approvata":"Richiesta chiusa",dettaglio,"turni",[nome]]]};
  }

  throw new Error("Azione non valida");
}

// Per "Azzera settimana": le richieste valgono solo per la settimana in corso
function azzeraRichieste_(keepWeek) {
  const sh=getFoglioRichieste_(),n=sh.getLastRow()-1;if(n<=0)return;
  const rows=sh.getRange(2,1,n,COL_RICH).getValues(),active=settimanaAttiva_();
  const keep=rows.filter(r=>r[0]&&(keepWeek?richiestaWeek_(r)>=keepWeek:richiestaWeek_(r)!==active));
  if(keep.length)sh.getRange(2,1,keep.length,COL_RICH).setValues(keep);
  if(n>keep.length)sh.getRange(2+keep.length,1,n-keep.length,COL_RICH).clearContent();
}
