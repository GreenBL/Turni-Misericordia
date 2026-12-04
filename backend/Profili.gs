// Profili.gs — dati di attività, non attestazioni di presenza.
function profSheet_(name,headers){
  const ss=getFoglio_().getParent();let sh=ss.getSheetByName(name);
  if(!sh){sh=ss.insertSheet(name);sh.getRange(1,1,1,headers.length).setValues([headers]);sh.setFrozenRows(1);}
  return sh;
}
function profStorico_(){return profSheet_("StoricoServizi",["ID","Data","Ora","Volontari JSON","Origine"]);}
function profSaldi_(){return profSheet_("SaldiServizi",["Volontario","Saldo iniziale"]);}
function profRows_(sh,n){const last=sh.getLastRow();return last>1?sh.getRange(2,1,last-1,n).getValues():[];}
function profData_(v){return v instanceof Date?Utilities.formatDate(v,"Europe/Rome","yyyy-MM-dd"):String(v);}
function profOra_(v){return v instanceof Date?Utilities.formatDate(v,"Europe/Rome","HH:mm"):String(v||"");}
function profDecode_(r){const volontari=JSON.parse(String(r[3]));if(!Array.isArray(volontari))throw Error("Storico non valido.");return {id:String(r[0]),data:profData_(r[1]),ora:profOra_(r[2]),volontari:[...new Set(volontari)],origine:String(r[4])};}
function profArchivia_(services){
  if(!services.length)return;
  const sh=profStorico_(),ids=new Set(profRows_(sh,5).map(r=>String(r[0]))),add=[];
  for(const s of services){if(!s.id||!s.data||!Array.isArray(s.volontari))throw Error("Servizio non valido: archiviazione interrotta.");if(ids.has(s.id))continue;ids.add(s.id);add.push([s.id,s.data,s.ora,JSON.stringify(s.volontari),"automatico"]);}
  if(add.length){const range=sh.getRange(sh.getLastRow()+1,1,add.length,5);range.setNumberFormat("@");range.setValues(add);}
}
function profSnapshot_(){
  const attivi=serviziLeggiSottoLock_(),adesso=Utilities.formatDate(new Date(),"Europe/Rome","yyyy-MM-dd'T'HH:mm"),oggi=adesso.slice(0,10),mese=oggi.slice(0,7);
  const futuri=attivi.filter(s=>(s.data+"T"+s.ora)>adesso).sort((a,b)=>(a.data+a.ora).localeCompare(b.data+b.ora));
  const storico=profRows_(profStorico_(),5).map(profDecode_);
  const saldi=Object.create(null);for(const r of profRows_(profSaldi_(),2))saldi[String(r[0])]=Math.max(0,Number(r[1])||0);
  const nomi=ccConfig_().volontari;
  const profili=nomi.map(nome=>{
    const eventi=storico.filter(s=>s.volontari.includes(nome)).sort((a,b)=>(b.data+b.ora).localeCompare(a.data+a.ora));
    const mesi={};for(const e of eventi){const k=e.data.slice(0,7);mesi[k]=(mesi[k]||0)+1;}
    return {nome,totale:eventi.length+(saldi[nome]||0),mese:mesi[mese]||0,saldo:saldi[nome]||0,mesi,prossimo:futuri.find(s=>s.volontari.includes(nome))||null,storico:eventi.map(s=>({id:s.id,data:s.data,ora:s.ora}))};
  });
  return {ok:true,profili,storico,saldi,oggi};
}
function profAzione_(d){
  authRequireRole_(d,['admin']);
  if(d.azione==="profili_read")return profSnapshot_();
  if(ccConfig_().manutenzione)throw Error("Sistema in manutenzione.");
  const roster=ccConfig_().volontari;
  if(d.azione==="profili_saldo"){
    const nome=String(d.nome||"").trim().toUpperCase(),v=Number(d.valore);
    if(!roster.includes(nome)||!Number.isInteger(v)||v<0||v>10000)throw Error("Saldo non valido.");
    const sh=profSaldi_(),i=profRows_(sh,2).findIndex(r=>String(r[0])===nome);
    sh.getRange(i<0?sh.getLastRow()+1:i+2,1,1,2).setValues([[nome,v]]);
  }else{
    // Archive pending expired rows before any manual insertion or correction.
    serviziLeggiSottoLock_();
    const sh=profStorico_(),rows=profRows_(sh,5).map(profDecode_),id=String(d.id||""),i=rows.findIndex(s=>s.id===id);
    if(d.azione==="profili_elimina"){if(i<0)throw Error("Servizio non trovato.");sh.deleteRow(i+2);}
    else if(d.azione==="profili_salva"){
      const data=String(d.data||""),ora=String(d.ora||""),date=new Date(data+"T12:00:00Z");
      if(!/^\d{4}-\d{2}-\d{2}$/.test(data)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==data||data>=serviziOggi_())throw Error("Inserisci una data trascorsa.");
      if(ora&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(ora))throw Error("Ora non valida.");
      const nomi=Array.isArray(d.volontari)?[...new Set(d.volontari.map(n=>String(n).trim().toUpperCase()))]:[];
      if(!nomi.length||nomi.some(n=>!roster.includes(n)))throw Error("Seleziona volontari validi.");
      if(id&&i<0)throw Error("Servizio non trovato.");
      if(rows.some((s,j)=>j!==i&&s.data===data&&s.ora===ora&&JSON.stringify([...s.volontari].sort())===JSON.stringify([...nomi].sort())))throw Error("Servizio identico già registrato.");
      const range=sh.getRange(i<0?sh.getLastRow()+1:i+2,1,1,5);range.setNumberFormat("@");range.setValues([[id||Utilities.getUuid(),data,ora,JSON.stringify(nomi),i<0?"manuale":rows[i].origine]]);
    }else throw Error("Azione non valida.");
  }
  SpreadsheetApp.flush();return profSnapshot_();
}

// Personal profile reads only; never use cached statistics for reward authorization or writes.
function profPersonalCached_(){
  let cache,key;
  try{
    const epoch=proprieta_().getProperty(PERF_EPOCH_)||"";
    const minute=Utilities.formatDate(new Date(),"Europe/Rome","yyyy-MM-dd'T'HH:mm");
    key="prof-personal-v1-"+authHash_(JSON.stringify([epoch,minute,ccConfig_().volontari]));
    cache=CacheService.getScriptCache();
    const raw=cache.get(key);
    if(raw){const result=JSON.parse(raw);if(Array.isArray(result.profili)){if(perfCtx_)perfCtx_.cache="hit";return result;}}
  }catch(e){}
  if(perfCtx_)perfCtx_.cache="miss";
  const snapshot=profSnapshot_(),result={profili:snapshot.profili,oggi:snapshot.oggi};
  try{const raw=JSON.stringify(result);if(cache&&key&&Utilities.newBlob(raw).getBytes().length<=95000)cache.put(key,raw,60);}catch(e){}
  return result;
}
