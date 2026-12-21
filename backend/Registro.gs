// Called after session and role checks in authGate_, under the existing script lock.
function registroAzione_(d,actor){
  if(!ccConfig_().volontari.includes(actor)) throw Error("Accesso non autorizzato.");
  const ss=getFoglio_().getParent();
  let sheet=ss.getSheetByName("RegistroPersonale");
  if(!sheet){
    sheet=ss.insertSheet("RegistroPersonale");
    sheet.appendRow(["Volontario","Giorno ISO","Dati JSON","Revisione","Aggiornato"]);
    sheet.setFrozenRows(1);
  }
  const days={}, rows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,4).getValues():[];
  let row=0;
  rows.forEach(([name,key,json,rev],i)=>{
    if(name!==actor)return;
    const date=String(key).slice(1);
    if(days[date])throw Error("Giornata duplicata.");
    days[date]={value:JSON.parse(json),rev};
    if(date===d.date)row=i+2;
  });
  if(d.azione==="registro_read")return {ok:true,days};
  if(d.azione!=="registro_save"||ccConfig_().manutenzione)throw Error("Scrittura non disponibile.");
  const {date,value}=d;
  if(typeof date!=="string"||!/^20\d\d-\d\d-\d\d$/.test(date)||new Date(date).toISOString().slice(0,10)!==date)throw Error("Data non valida.");
  const prev=days[date]||{rev:0,value:null};
  if(value!==null){
    const {type,slots,note,signed}=value;
    if(!["Servizio","Riposo","Festivo","Permesso","Malattia","Formazione"].includes(type)||
       !Array.isArray(slots)||slots.length>24||(["Servizio","Formazione"].includes(type)!==(slots.length>0))||
       typeof note!=="string"||note.length>300||!(signed===null||Number.isInteger(signed)&&signed>=0&&signed<=1440)||
       JSON.stringify(value).length>4096)throw Error("Giornata non valida.");
    let end=0;
    for(const slot of slots){
      if(!Array.isArray(slot)||slot.length!==2)throw Error("Intervallo non valido.");
      const [a,b]=slot;
      if(!Number.isInteger(a)||a<end||a>=1440||!(b===null||Number.isInteger(b)&&b>a&&b<=1440))throw Error("Controlla gli orari.");
      end=b===null?1440:b;
    }
    if(end===1440&&slots[slots.length-1][1]===null&&Object.keys(days).some(k=>k!==date&&days[k].value?.slots.some(s=>s[1]===null)))throw Error("Altra entrata aperta.");
  }
  if(JSON.stringify(prev.value)===JSON.stringify(value))return {ok:true,rev:prev.rev};
  // Timbratura rapida: verifica il turno sul foglio, anche dopo un cambio di assegnazione.
  if(d.clock===true||value?.slots.some(slot=>slot[1]===null)){
    const week=settimaneSottoLock_().attiva;
    const day=(Date.parse(date)-Date.parse(week))/86400000;
    const mine=leggiStato_(getFoglio_()).per[actor]?.turni||[];
    if(day<0||day>6||date>Utilities.formatDate(new Date(),"Europe/Rome","yyyy-MM-dd")||
       !mine.some(key=>key===day+"-M"||key===day+"-P")){
      return {ok:false,denied:true,previous:prev};
    }
  }
  if(prev.rev!==d.rev)return {ok:false,conflict:true,errore:"Giornata modificata altrove."};
  sheet.getRange(row||sheet.getLastRow()+1,1,1,5).setValues([[actor,"D"+date,JSON.stringify(value),prev.rev+1,new Date()]]);
  SpreadsheetApp.flush();
  return {ok:true,rev:prev.rev+1};
}
