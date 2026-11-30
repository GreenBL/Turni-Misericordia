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
function calendarioLeggi_(sh){if(!sh||sh.getLastRow()<2)return [];return sh.getRange(2,1,sh.getLastRow()-1,9).getDisplayValues().map((r,i)=>({riga:i+2,id:r[0],data:r[1],ora:r[2],modalita:r[3],titolo:r[4],descrizione:r[5],categoria:r[6],autore:r[7],creatoIl:r[8]}));}
function calendarioLista_(p){
  calendarioAutore_(p.volontario);const mese=calendarioMese_(p.mese);
  const sh=getFoglio_().getParent().getSheetByName("Calendario");
  return {ok:true,calendario:true,eventi:calendarioLeggi_(sh).filter(e=>e.data.slice(0,7)===mese).map(e=>{delete e.riga;return e;})};
}
function calendarioAzione_(d){
  if(ccConfig_().manutenzione)throw new Error("Sistema in manutenzione.");
  const autore=calendarioAutore_(d.volontario),azione=d.azione;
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
