// Calendar module: install in the existing bound Apps Script project.
// Called from doPost under its existing script lock. No push operations.
function calendarioFoglio_(){
  const ss=getFoglio_().getParent();
  let sh=ss.getSheetByName("Calendario");
  if(!sh){sh=ss.insertSheet("Calendario");sh.getRange(1,1,1,9).setValues([["ID","Data","Ora","Modalita","Titolo","Descrizione","Categoria","Autore","CreatoIl"]]);sh.setFrozenRows(1);sh.getRange("A:I").setNumberFormat("@");}
  return sh;
}
function calendarioMese_(v){v=String(v||"");if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(v))throw new Error("Mese non valido.");return v;}
function calendarioData_(v){v=String(v||"");if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw new Error("Data non valida.");const d=new Date(v+"T12:00:00Z");if(!isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)throw new Error("Data non valida.");return v;}
function calendarioAutore_(v){const n=normalizza_(v);if(!n||!ccConfig_().volontari.includes(n))throw new Error("Volontario non valido.");return n;}
function calendarioTesto_(v,max,obbligatorio){v=String(v||"").trim();if((obbligatorio&&!v)||v.length>max)throw new Error("Testo non valido.");return v;}
function calendarioLeggi_(sh){if(!sh)return [];const last=sh.getLastRow();if(last<2)return [];return sh.getRange(2,1,last-1,9).getDisplayValues().map((r,i)=>({riga:i+2,id:r[0],data:r[1],ora:r[2],modalita:r[3],titolo:r[4],descrizione:r[5],categoria:r[6],autore:r[7],creatoIl:r[8]}));}
function calendarioLista_(p){
  calendarioAutore_(p.volontario);const mese=calendarioMese_(p.mese);
  const sh=getFoglio_().getParent().getSheetByName("Calendario");
  return {ok:true,calendario:true,eventi:calendarioLeggi_(sh).filter(e=>e.data.slice(0,7)===mese).map(e=>{delete e.riga;return e;})};
}
function calendarioAzione_(d){
  if(ccConfig_().manutenzione)throw new Error("Sistema in manutenzione.");
  const autore=calendarioAutore_(d.volontario),azione=d.azione;
  if(azione==="calendario_importa")return calendarioImporta_(d,autore);
  if(!["calendario_crea","calendario_modifica","calendario_elimina"].includes(azione))throw new Error("Azione non valida.");
  const sh=calendarioFoglio_(),rows=calendarioLeggi_(sh),old=rows.find(e=>e.id===String(d.id||""));
  if(azione!=="calendario_crea"&&(!old||old.autore!==autore))throw new Error("Evento non trovato o non modificabile.");
  if(azione==="calendario_elimina"){sh.deleteRow(old.riga);SpreadsheetApp.flush();return {ok:true,calendario:true};}
  const data=calendarioData_(d.data),titolo=calendarioTesto_(d.titolo,100,true),desc=calendarioTesto_(d.descrizione,1000,false),cat=String(d.categoria||""),modo=String(d.modalita||"");
  if(!["convivialita","formazione","ente","volontari","altro"].includes(cat)||!["none","all","time"].includes(modo))throw new Error("Categoria o orario non valido.");
  const ora=modo==="time"?String(d.ora||""):"";if(modo==="time"&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(ora))throw new Error("Orario non valido.");
  const id=old&&azione==="calendario_modifica"?old.id:Utilities.getUuid(),riga=azione==="calendario_modifica"?old.riga:sh.getLastRow()+1;
  // Escape formulas without changing the displayed user text.
  const safe=v=>/^[=+\-@]/.test(v)?"'"+v:v;
  sh.getRange(riga,1,1,9).setNumberFormat("@").setValues([[id,data,ora,modo,safe(titolo),safe(desc),cat,autore,azione==="calendario_modifica"?old.creatoIl:new Date().toISOString()]]);
  SpreadsheetApp.flush();return {ok:true,calendario:true,id:id};
}

// JSON import schema v1. Keep this validator identical on client and server.
function calendarImportNormalize(input){
  if(!input||typeof input!=="object")throw Error("Inserisci un array JSON o un oggetto con eventi.");
  const list=Array.isArray(input)?input:input.eventi;
  if(!Array.isArray(list)||!list.length||list.length>100)throw Error("Inserisci da 1 a 100 eventi per importazione.");
  if(!Array.isArray(input)&&input.versione!==undefined&&input.versione!==1)throw Error("Versione del formato non supportata.");
  const result=[],keys=new Set();let duplicates=0;
  for(let i=0;i<list.length;i++){
    const e=list[i],err=m=>{throw Error("Evento "+(i+1)+": "+m);};
    if(!e||typeof e!=="object"||Array.isArray(e))err("oggetto non valido.");
    const fields=["data","titolo","descrizione","categoria","modalita","ora"];
    if(Object.keys(e).some(k=>!fields.includes(k)))err("campo sconosciuto. Usa il formato documentato.");
    const data=e.data;
    if(typeof data!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(data))err("data in formato AAAA-MM-GG.");
    const date=new Date(data+"T12:00:00Z");
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==data)err("data inesistente.");
    if(typeof e.titolo!=="string"||!e.titolo.trim()||e.titolo.trim().length>100)err("titolo obbligatorio (max 100 caratteri).");
    if(e.descrizione!==undefined&&(typeof e.descrizione!=="string"||e.descrizione.trim().length>1000))err("descrizione max 1000 caratteri.");
    const categoria=e.categoria===undefined?"altro":e.categoria;
    if(!["convivialita","formazione","ente","volontari","altro"].includes(categoria))err("categoria non valida.");
    const ora=e.ora===undefined?"":e.ora;
    if(typeof ora!=="string")err("ora non valida.");
    const modalita=e.modalita===undefined?(ora?"time":"none"):e.modalita;
    if(!["time","all","none"].includes(modalita))err("modalita non valida.");
    if(modalita==="time"&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(ora))err("ora in formato HH:MM.");
    if(modalita!=="time"&&ora)err("ora incompatibile con modalita.");
    const row={data,titolo:e.titolo.trim(),descrizione:(e.descrizione||"").trim(),categoria,modalita,ora};
    const key=calendarImportKey(row);
    if(keys.has(key)){duplicates++;continue;}keys.add(key);result.push(row);
  }
  return {eventi:result,duplicati:duplicates};
}
function calendarImportKey(e){return JSON.stringify([e.data,e.modalita||"none",e.ora||"",String(e.titolo||"").trim().toLowerCase()]);}

function calendarioImporta_(d,autore){
  authRequireRole_(d,["admin","moderator"]);
  if(!Array.isArray(d.eventi))throw Error("Eventi non validi.");
  const batch=calendarImportNormalize(d.eventi);
  const sh=calendarioFoglio_(),old=calendarioLeggi_(sh),seen=new Set(old.map(calendarImportKey)),now=new Date().toISOString();
  const safe=v=>/^[=+\-@]/.test(v)?"'"+v:v;
  let skipped=batch.duplicati;const rows=[],dates=[];
  for(const e of batch.eventi){
    const key=calendarImportKey(e);
    if(seen.has(key)){skipped++;continue;}
    seen.add(key);dates.push(e.data);
    rows.push([Utilities.getUuid(),e.data,e.ora,e.modalita,safe(e.titolo),safe(e.descrizione),e.categoria,autore,now]);
  }
  if(rows.length){
    const first=sh.getLastRow()+1,last=first+rows.length-1;
    if(last>sh.getMaxRows())sh.insertRowsAfter(sh.getMaxRows(),last-sh.getMaxRows());
    sh.getRange(first,1,rows.length,9).setNumberFormat("@").setValues(rows);
    SpreadsheetApp.flush();
  }
  return {ok:true,calendario:true,importati:rows.length,duplicati:skipped,date:dates.sort()};
}

// Member-only calendar summary for the active week, included in the existing state read.
function calendarioSettimana_(settimana,rows){
  const start=calendarioData_(settimana),end=new Date(start+"T12:00:00Z");
  end.setUTCDate(end.getUTCDate()+6);
  const last=end.toISOString().slice(0,10);
  const source=Array.isArray(rows)?rows:calendarioLeggi_(SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Calendario"));
  return source.filter(e=>e.data>=start&&e.data<=last).map(e=>({id:e.id,data:e.data,ora:e.ora,modalita:e.modalita,titolo:e.titolo,descrizione:e.descrizione,categoria:e.categoria}));
}

// Reuse one authoritative post-write sheet read for both the week and the visible month.
// This is an optional acknowledgement: a failed projection must not report a committed write as failed.
function calendarioRiepilogoScrittura_(out,d){
  const settimana=settimanaAttiva_(),rows=calendarioLeggi_(getFoglio_().getParent().getSheetByName("Calendario"));
  out.settimanaEventi=settimana;
  out.eventiSettimana=calendarioSettimana_(settimana,rows);
  const target=d.azione==="calendario_importa"&&out.date?.length?out.date[0].slice(0,7):
    d.azione==="calendario_crea"||d.azione==="calendario_modifica"?String(d.data||"").slice(0,7):String(d.meseVista||"");
  if(/^\d{4}-(0[1-9]|1[0-2])$/.test(target)){
    out.meseEventi=target;
    out.eventiMese=rows.filter(e=>e.data.slice(0,7)===target).map(({riga,...e})=>e);
  }
  return out;
}
