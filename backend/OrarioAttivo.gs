// authGate_ has verified the session and holds the script lock.
function turnoOrarioAttivo_(d,actor){
  const cfg=ccConfig_(),key=d.key;
  if(cfg.manutenzione||!cfg.volontari.includes(actor))throw Error("Modifica non disponibile.");
  if(typeof key!=="string"||!/^\d-[MP]$/.test(key)||Number(key[0])>6||cfg.chiusi.includes(key))throw Error("Turno bloccato.");
  if(settimaneSottoLock_().attiva!==d.settimana)throw Error("Settimana cambiata.");
  const sh=getFoglio_(),st=leggiStato_(sh),person=st.per[actor];
  if(!person||!person.turni.includes(key))throw Error("Turno non assegnato.");
  const old=st.orari[key]?.[actor]||"",value=d.value===""?"":orarioValido_(d.value);
  if(value===null)throw Error("Usa intervalli di 15 minuti.");
  if(old===value)return {ok:true,value};
  if(old!==d.previous)return {ok:false,conflict:true,errore:"Orario cambiato. Aggiorna i turni."};
  const times={};
  person.turni.forEach(k=>{
    const v=k===key?value:st.orari[k]?.[actor];
    if(v)times[k]=v;
  });
  prenotazioniOrari_(person.turni,times);
  sh.getRange(person.riga,colonna_(Number(key[0]),key[2])).setValue(value||"X");
  SpreadsheetApp.flush();
  return {ok:true,value};
}
