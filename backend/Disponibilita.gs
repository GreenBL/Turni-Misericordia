// Date-specific scheduling constraints; all writes under doPost script lock.
var disponibilitaMemo_={};
function disponibilitaData_(week,d){const x=new Date(week+"T12:00:00Z");x.setUTCDate(x.getUTCDate()+Number(d));return x.toISOString().slice(0,10);}
function disponibilitaSettimanaFoglio_(sh){return sh.getName()===PRENOTAZIONI_FOGLIO_?proprieta_().getProperty("PRENOTAZIONI_SETTIMANA"):settimanaAttiva_();}
function disponibilitaLeggi_(week){
  if(!week)return {festivi:[],assenze:{}};
  if(disponibilitaMemo_[week])return disponibilitaMemo_[week];
  const p=proprieta_(),raw=p.getProperty("DISP_ASS_"+week),assenze=raw?JSON.parse(raw):{},festivi=[];
  const holidays=JSON.parse(p.getProperty("DISP_FESTIVI")||"[]");
  for(let d=0;d<7;d++)if(holidays.includes(disponibilitaData_(week,d)))festivi.push(d);
  return disponibilitaMemo_[week]={festivi,assenze};
}
function disponibilitaBloccato_(week,n,k){const v=disponibilitaLeggi_(week),d=Number(k[0]);return v.festivi.includes(d)||!!v.assenze[d]?.[n];}
function disponibilitaValida_(week,n,turni){for(const k of turni)if(disponibilitaBloccato_(week,n,k))throw Error("Turno non disponibile: festività o assenza registrata.");}
function disponibilitaGiorno_(week,d){if(!Number.isInteger(d)||d<0||d>6)throw Error("Giorno non valido.");if(disponibilitaData_(week,d)<serviziOggi_())throw Error("Giorno trascorso.");}
function disponibilitaFoglio_(week){
  if(week===settimanaAttiva_())return getFoglio_();
  if(week===proprieta_().getProperty("PRENOTAZIONI_SETTIMANA"))return getFoglioPrenotazioni_();
  throw Error("Settimana cambiata.");
}
function disponibilitaPulisci_(sh,d,n){settimanaRighe_(sh).forEach((r,i)=>{if(!n||String(r[1]).trim().toUpperCase()===n)sh.getRange(i+2,colonna_(d,"M"),1,2).clearContent();});}
function disponibilitaAssenza_(week,d,n,tipo){
  const sh=disponibilitaFoglio_(week);disponibilitaGiorno_(week,d);const v=disponibilitaLeggi_(week);
  if(v.festivi.includes(d)&&tipo)throw Error("Giornata festiva.");
  const a=v.assenze[d]||(v.assenze[d]={});if(tipo)a[n]=tipo;else delete a[n];
  if(!Object.keys(a).length)delete v.assenze[d];
  if(tipo)disponibilitaPulisci_(sh,d,n);
  proprieta_().setProperty("DISP_ASS_"+week,JSON.stringify(v.assenze));SpreadsheetApp.flush();
}
function disponibilitaAdmin_(d){
  authRequireRole_(d,["admin"]);
  if(d.azione==="disponibilita_festivo"){
    const date=String(d.data||""),x=new Date(date+"T12:00:00Z");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(x.getTime())||x.toISOString().slice(0,10)!==date||date<serviziOggi_())throw Error("Data non valida o trascorsa.");
    if(typeof d.attivo!=="boolean")throw Error("Stato non valido.");
    const day=(x.getUTCDay()+6)%7;x.setUTCDate(x.getUTCDate()-day);const week=x.toISOString().slice(0,10);
    if(d.attivo&&[settimanaAttiva_(),proprieta_().getProperty("PRENOTAZIONI_SETTIMANA")].includes(week))disponibilitaPulisci_(disponibilitaFoglio_(week),day,null);
    const p=proprieta_(),set=new Set(JSON.parse(p.getProperty("DISP_FESTIVI")||"[]"));if(d.attivo)set.add(date);else set.delete(date);
    p.setProperty("DISP_FESTIVI",JSON.stringify([...set].sort()));delete disponibilitaMemo_[week];SpreadsheetApp.flush();
  }else if(d.azione==="disponibilita_assenza"){
    const n=normalizza_(d.volontario),tipo=String(d.tipo||"");if(!n||!["","Permesso","Malattia"].includes(tipo))throw Error("Assenza non valida.");
    disponibilitaAssenza_(d.settimana,Number(d.giorno),n,tipo);
  }else throw Error("Azione non valida.");
  return {ok:true};
}
