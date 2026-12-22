// Registro admin; firma puntuale del supervisore sotto il lock di doPost.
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
// Riepilogo compatto, solo admin e senza ulteriori letture del foglio.
function registroStati_(volontari,rows,today){
  const offset=(date,n)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
  const previous=offset(today.slice(0,7)+"-01",-1).slice(0,7)+"-01";
  const start=previous<"2026-09-18"?"2026-09-18":previous;
  const byName=Object.create(null),states=Object.create(null),invalid=new Set();
  for(const name of volontari)byName[name]=Object.create(null);
  for(const [name,key,json] of rows){
    if(!Object.prototype.hasOwnProperty.call(byName,name))continue;
    const date=String(key).slice(1);
    if(date<start||date>=today)continue;
    if(!registroDataValida_(date)||Object.prototype.hasOwnProperty.call(byName[name],date)){invalid.add(name);continue;}
    try{byName[name][date]=registroValore_(JSON.parse(json));}catch(e){invalid.add(name);}
  }
  for(const name of volontari){
    const weeks=Object.create(null);let pending=false,irregular=false,checked=false;
    for(let date=start;date<today;date=offset(date,1)){
      checked=true;
      const v=byName[name][date],work=v&&["Servizio","Formazione"].includes(v.type);
      const signed=v?.signed??null;
      if(!v||work&&signed===null)pending=true;
      else if(signed!==null&&(signed>300||(work||signed>0)&&signed<180))irregular=true;
      const week=offset(date,-((new Date(date).getUTCDay()+6)%7));
      weeks[week]=(weeks[week]||0)+(signed??0);
      if(weeks[week]>1500)irregular=true;
    }
    states[name]=irregular?"irregular":invalid.has(name)?"unknown":pending?"pending":checked?"regular":"empty";
  }
  return {today,states};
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
  const riepilogo=()=>registroStati_(volontari,rows,Utilities.formatDate(new Date(),"Europe/Rome","yyyy-MM-dd"));
  if(d.azione==="registro_read")return {ok:true,nome,volontari,days,regolarita:riepilogo()};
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
  return {ok:true,nome,days,volontari,imported:changes.length,unchanged,regolarita:riepilogo()};
}


// Il supervisore firma unicamente una presenza di oggi, senza leggere o sovrascrivere l'archivio.
function registroFirmaSupervisore_(d,actor){
  authRequireRole_(d,["supervisor"]);
  if(actor!=="supervisor")throw Error("Operazione riservata al supervisore.");
  const cfg=ccConfig_(),nome=d.nome;
  if(cfg.manutenzione)throw Error("Scrittura non disponibile.");
  if(!cfg.volontari.includes(nome))throw Error("Volontario non valido.");
  const today=Utilities.formatDate(new Date(),"Europe/Rome","yyyy-MM-dd");
  if(d.date!==today)throw Error("La data è cambiata. Riapri la finestra di firma.");
  const parse=v=>{
    if(typeof v!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))throw Error("Inserisci entrata e uscita in formato HH:MM.");
    const [h,m]=v.split(":").map(Number);return h*60+m;
  };
  const a=parse(d.entrata),b=parse(d.uscita);
  if(b<=a)throw Error("L’uscita deve essere successiva all’entrata.");
  // La firma registra le ore dichiarate; eventuali sforamenti restano visibili nel registro.
  const ss=getFoglio_().getParent();let sheet=ss.getSheetByName("RegistroPersonale");
  const rows=sheet&&sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,5).getValues():[];
  const key="D"+today,indices=[];
  rows.forEach(([n,k],i)=>{if(n===nome&&String(k)===key)indices.push(i);});
  if(indices.length>1)throw Error("Giornata duplicata: contatta un amministratore.");
  let value={type:"Servizio",slots:[[a,b]],note:"Firma registrata dal supervisore",signed:b-a},rev=1;
  if(indices.length){
    const row=rows[indices[0]],prev=registroValore_(JSON.parse(row[2]));
    const matching=["Servizio","Formazione"].includes(prev.type)&&JSON.stringify(prev.slots)===JSON.stringify([[a,b]]);
    if(!matching||prev.signed!==null&&prev.signed!==b-a)throw Error("Giornata già registrata con dati diversi. Contatta un amministratore per correggerla.");
    if(prev.signed===b-a)return {ok:true,unchanged:true,date:today};
    value={...prev,signed:b-a};rev=(Number(row[3])||0)+1;
  }
  if(!sheet){sheet=ss.insertSheet("RegistroPersonale");sheet.appendRow(["Volontario","Giorno ISO","Dati JSON","Revisione","Aggiornato"]);sheet.setFrozenRows(1);}
  const row=[nome,key,JSON.stringify(registroValore_(value)),rev,new Date()];
  if(indices.length)rows[indices[0]]=row;else rows.push(row);
  const missing=rows.length+1-sheet.getMaxRows();if(missing>0)sheet.insertRowsAfter(sheet.getMaxRows(),missing);
  sheet.getRange(2,1,rows.length,5).setValues(rows);SpreadsheetApp.flush();
  try{ccLog_("registro_firma_supervisore",nome+" · "+today+" · "+d.entrata+"–"+d.uscita);}catch(e){/* la presenza è già salvata */}
  return {ok:true,date:today,unchanged:false};
}
