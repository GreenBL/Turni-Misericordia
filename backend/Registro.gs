// Accesso esclusivamente amministrativo; chiamato sotto il lock di doPost.
function registroDataValida_(date){
  return typeof date==="string"&&/^20\d\d-\d\d-\d\d$/.test(date)&&
    Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
}
function registroValore_(value){
  if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Giornata non valida.");
  const {type,slots,note,signed}=value;
  if(!["Servizio","Riposo","Festivo","Permesso","Malattia","Formazione"].includes(type)||
    !Array.isArray(slots)||slots.length>24||(["Servizio","Formazione"].includes(type)!==(slots.length>0))||
    typeof note!=="string"||note.length>300||!(signed===null||Number.isInteger(signed)&&signed>=0&&signed<=1440))
    throw Error("Giornata non valida.");
  let end=0;
  for(const slot of slots){
    if(!Array.isArray(slot)||slot.length!==2)throw Error("Intervallo non valido.");
    const [a,b]=slot;
    if(!Number.isInteger(a)||a<end||a>=1440||!Number.isInteger(b)||b<=a||b>1440)throw Error("Controlla gli orari: intervalli completi e non sovrapposti.");
    end=b;
  }
  return {type,slots,note,signed};
}
function registroUguale_(a,b){
  if(!a||!b)return a===b;
  return a.type===b.type&&a.note===b.note&&a.signed===b.signed&&JSON.stringify(a.slots)===JSON.stringify(b.slots);
}
function registroAzione_(d,actor){
  authRequireRole_(d,["admin"]);
  const cfg=ccConfig_(),volontari=cfg.volontari,nome=d.nome||actor;
  if(!volontari.includes(nome))throw Error("Volontario non valido.");
  if(!["registro_read","registro_import"].includes(d.azione))throw Error("Usa l'import del registro.");
  const ss=getFoglio_().getParent();
  let sheet=ss.getSheetByName("RegistroPersonale");
  const rows=sheet&&sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,5).getValues():[];
  const days=Object.create(null),indices=Object.create(null);
  rows.forEach(([name,key,json,rev],i)=>{
    if(name!==nome)return;
    const date=String(key).slice(1);
    if(!registroDataValida_(date)||Object.prototype.hasOwnProperty.call(days,date))throw Error("Registro: data non valida o duplicata.");
    days[date]={value:JSON.parse(json),rev:Number(rev)||0};indices[date]=i;
  });
  if(d.azione==="registro_read")return {ok:true,nome,volontari,days};
  if(cfg.manutenzione)throw Error("Scrittura non disponibile.");
  if(!Array.isArray(d.entries)||!d.entries.length||d.entries.length>366)throw Error("Import: da 1 a 366 giornate.");
  const seen=new Set(),changes=[];
  let unchanged=0;
  for(const entry of d.entries){
    const date=entry?.date;
    if(!registroDataValida_(date)||seen.has(date))throw Error("Data non valida o duplicata: "+String(date));
    seen.add(date);
    const value=registroValore_(entry.value),prev=days[date]||{rev:0,value:null};
    if(registroUguale_(prev.value,value)){unchanged++;continue;}
    if(entry.rev!==prev.rev)return {ok:false,conflict:true,errore:"Giornata modificata altrove: "+date};
    if(prev.value!==null&&d.overwrite!==true)throw Error("Conferma la sostituzione del "+date);
    changes.push({date,value,rev:prev.rev+1});
  }
  // Nessuna scrittura prima della validazione completa. Le righe degli altri volontari restano inalterate.
  if(changes.length){
    if(!sheet){sheet=ss.insertSheet("RegistroPersonale");sheet.appendRow(["Volontario","Giorno ISO","Dati JSON","Revisione","Aggiornato"]);sheet.setFrozenRows(1);}
    const now=new Date();
    for(const c of changes){
      const row=[nome,"D"+c.date,JSON.stringify(c.value),c.rev,now];
      if(indices[c.date]===undefined)rows.push(row);else rows[indices[c.date]]=row;
      days[c.date]={value:c.value,rev:c.rev};
    }
    const missing=rows.length+1-sheet.getMaxRows();
    if(missing>0)sheet.insertRowsAfter(sheet.getMaxRows(),missing);
    sheet.getRange(2,1,rows.length,5).setValues(rows);
    SpreadsheetApp.flush();
  }
  return {ok:true,nome,days,volontari,imported:changes.length,unchanged};
}
