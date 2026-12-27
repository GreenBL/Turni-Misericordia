// Scheduling v2. All functions ending in SottoLock_ require the script lock.
// Turni remains the active sheet (including its gid and existing print formulas).
const PRENOTAZIONI_FOGLIO_ = "Prenotazioni";
const SETTIMANE_VERSIONE_ = 2;
function settimanaDopo_(iso){const d=new Date(iso+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+7);return d.toISOString().slice(0,10);}
function getFoglioPrenotazioni_(){
  const ss=SpreadsheetApp.getActiveSpreadsheet();let sh=ss.getSheetByName(PRENOTAZIONI_FOGLIO_);
  if(!sh){sh=ss.insertSheet(PRENOTAZIONI_FOGLIO_);const h=["Ultimo invio","Volontario"];GIORNI.forEach(g=>h.push(g+" M",g+" P"));sh.getRange(1,1,1,N_COLONNE).setValues([h]).setFontWeight("bold");sh.setFrozenRows(1);}
  return sh;
}
function settimanaRighe_(sh){const n=sh.getLastRow()-1;return n>0?sh.getRange(2,1,n,N_COLONNE).getValues():[];}
function settimanaScriviRighe_(sh,rows){
  const n=Math.max(sh.getLastRow()-1,rows.length);
  if(!n)return;
  if(sh.getMaxRows()<n+1)sh.insertRowsAfter(sh.getMaxRows(),n+1-sh.getMaxRows());
  const out=Array.from({length:n},(_,i)=>rows[i]||Array(N_COLONNE).fill(""));
  sh.getRange(2,1,n,N_COLONNE).setValues(out);
  if(rows.length)sh.getRange(2,1,rows.length,1).setNumberFormat("dd/MM/yyyy HH:mm:ss");
}
function settimaneSottoLock_(){
  const p=proprieta_(),oggi=lunediCorrente_();
  let active=settimanaAttiva_(),next=p.getProperty("PRENOTAZIONI_SETTIMANA");
  // Never guess the date of existing, unlabelled bookings or silently relabel a future active week.
  if(active>oggi)throw Error("La settimana attiva è nel futuro. Correggi SETTIMANA_ATTIVA prima della migrazione.");
  let journal=p.getProperty("SETTIMANE_ROLLOVER");
  if(next){validaSettimana_(active);validaSettimana_(next);if(!journal&&active===oggi){if(next!==settimanaDopo_(active))throw Error("Settimana prenotazioni non coerente. Controlla le proprietà.");return {attiva:active,prossima:next,aperte:prenotazioniAperte_(next)};}}
  const sh=getFoglioPrenotazioni_();
  if(!next){if(sh.getLastRow()>1)throw Error("Prenotazioni senza settimana associata. Controlla il foglio prima della migrazione.");next=settimanaDopo_(active);p.setProperty("PRENOTAZIONI_SETTIMANA",next);}
  validaSettimana_(active);validaSettimana_(next);
  if(journal){
    perfStateInvalidate_();
    const j=JSON.parse(journal);validaSettimana_(j.target);
    if(j.phase!=="copy"&&j.phase!=="cleanup")throw Error("Rollover non valido.");
    if(j.phase==="copy"){
      settimanaScriviRighe_(getFoglio_(),next===j.target?settimanaRighe_(sh):[]);
      azzeraRichieste_(j.target);SpreadsheetApp.flush();
      p.setProperties({SETTIMANA_ATTIVA:j.target,SETTIMANE_ROLLOVER:JSON.stringify({target:j.target,phase:"cleanup"})});
      active=j.target;
    }
    // Source sheet is only cleared after destination and active date are committed.
    settimanaScriviRighe_(sh,[]);SpreadsheetApp.flush();
    next=settimanaDopo_(j.target);
    p.setProperties({PRENOTAZIONI_SETTIMANA:next,SETTIMANA_ATTIVA:j.target});
    p.deleteProperty("PRENOTAZIONI_APERTURA_ANTICIPATA");
    p.deleteProperty("SETTIMANE_ROLLOVER");
    active=j.target;
  }
  if(active<oggi){
    p.setProperty("SETTIMANE_ROLLOVER",JSON.stringify({target:oggi,phase:"copy"}));
    return settimaneSottoLock_();
  }
  if(next!==settimanaDopo_(active))throw Error("Settimana prenotazioni non coerente. Controlla le proprietà.");
  return {attiva:active,prossima:next,aperte:prenotazioniAperte_(next)};
}
function prenotazioniAperte_(next){
  const oggi=Utilities.formatDate(new Date(),"Europe/Rome","yyyy-MM-dd");
  const d=new Date(oggi+"T12:00:00Z").getUTCDay();
  return next===settimanaDopo_(lunediCorrente_())&&([5,6,0].includes(d)||proprieta_().getProperty("PRENOTAZIONI_APERTURA_ANTICIPATA")===next);
}
function prenotazioniApriSottoLock_(d){
  authRequireRole_(d,['admin']);
  const w=settimaneSottoLock_();
  if(d.settimana!==w.prossima)throw Error("La settimana è cambiata.");
  proprieta_().setProperty("PRENOTAZIONI_APERTURA_ANTICIPATA",w.prossima);
  ccLog_("prenotazioni_apri",w.prossima);
  return ccRead_();
}
function orarioMinuti_(s){if(s==="24:00")return 1440;const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);return m?Number(m[1])*60+Number(m[2]):-1;}
function orarioValido_(v){
  if(typeof v!=="string")return null;
  const m=/^(\d{2}:\d{2})\s*[–-]\s*(\d{2}:\d{2})$/.exec(v.trim());
  if(!m)return null;
  const a=orarioMinuti_(m[1]),b=orarioMinuti_(m[2]);
  return a>=0&&b>a&&a%15===0&&b%15===0?m[1]+"–"+m[2]:null;
}
function prenotazioniOrari_(turni,orari){
  if(orari==null)return {};
  if(typeof orari!=="object"||Array.isArray(orari))throw Error("Orari non validi.");
  const out={};
  Object.keys(orari).forEach(k=>{if(!turni.includes(k))throw Error("Orario senza turno.");const v=orarioValido_(orari[k]);if(!v)throw Error("Intervallo orario non valido.");out[k]=v;});
  // Explicit intervals for both shifts of the same day must not overlap.
  for(let d=0;d<7;d++){const m=out[d+"-M"],p=out[d+"-P"];if(m&&p&&orarioMinuti_(m.slice(6))>orarioMinuti_(p.slice(0,5)))throw Error("Gli orari dei due turni si sovrappongono.");}
  return out;
}
function prenotazioniStato_(w,nome){
  const st=leggiStato_(getFoglioPrenotazioni_());
  return {assenzeProtocol:1,settimana:w.prossima,aperte:w.aperte,disponibilita:disponibilitaLeggi_(w.prossima),slot:st.slot,orari:st.orari,miei:nome&&st.per[nome]?st.per[nome].turni:[]};
}
// Only generic, self-declared absences are editable from bookings.
function prenotazioniAssenze_(d,week,nome,turni){
  const v=disponibilitaLeggi_(week);
  const old=[0,1,2,3,4,5,6].filter(i=>v.assenze[i]?.[nome]==="Assenza");
  const days=d.assenze===undefined?old:d.assenze;
  if(!Array.isArray(days)||days.length>7||days.some(i=>!Number.isInteger(i)||i<0||i>6)||new Set(days).size!==days.length)throw Error("Assenze non valide.");
  const next=JSON.parse(JSON.stringify(v.assenze));
  for(const i of old){
    delete next[i][nome];
    if(!Object.keys(next[i]).length)delete next[i];
  }
  for(const i of days){
    if(next[i]?.[nome]||v.festivi.includes(i)&&!old.includes(i))throw Error("Giornata già coperta da un’assenza o festiva.");
    if(turni.some(k=>Number(k[0])===i))throw Error("Turno e assenza non possono coincidere.");
    if(!next[i])next[i]={};
    next[i][nome]="Assenza";
  }
  const baseline=JSON.stringify(old);
  return {v,next,changed:baseline!==JSON.stringify(days.slice().sort()),stale:d.assenze!==undefined&&d.assenzeBase!==baseline};
}
function prenotazioniSalvaSottoLock_(d,actor){
  const w=settimaneSottoLock_();
  if(!w.aperte||d.settimana!==w.prossima)throw Error("Prenotazioni chiuse o settimana cambiata.");
  if(ccConfig_().manutenzione)throw Error("Sistema in manutenzione.");
  const nome=normalizza_(actor);if(!nome)throw Error("Volontario non valido.");
  const sh=getFoglioPrenotazioni_(),st=leggiStato_(sh);
  const fingerprint=(keys,times)=>JSON.stringify(keys.slice().sort().map(k=>[k,times[k]||""]));
  const mine=st.per[nome]?.turni||[],old={};mine.forEach(k=>{if(st.orari[k]?.[nome])old[k]=st.orari[k][nome];});
  // Config closure prohibits new bookings, not existing administrator assignments.
  const closed=ccConfig_().chiusi,locked=mine.filter(k=>closed.includes(k));
  const requested=validaTurni_(d.turni,mine),turni=[...new Set([...requested,...locked])];
  const requestedTimes=prenotazioniOrari_(requested,d.orari);for(const k of locked){delete requestedTimes[k];if(old[k])requestedTimes[k]=old[k];}
  const orari=prenotazioniOrari_(turni,requestedTimes);
  const abs=prenotazioniAssenze_(d,w.prossima,nome,turni);
  const current=fingerprint(mine,old),desired=fingerprint(turni,orari);
  if(current===desired&&!abs.changed)return {ok:true,prenotazioni:prenotazioniStato_(w,nome)};
  if(d.baseline!==current||abs.stale)return {ok:false,errore:"Le tue prenotazioni sono cambiate. Esci e riapri la schermata prima di riprovare.",prenotazioni:prenotazioniStato_(w,nome)};
  const conflitti=turni.filter(k=>!st.slot[k].includes(nome)&&st.slot[k].length>=ccConfig_().capacita);
  if(conflitti.length)return {ok:false,errore:"Alcuni turni sono al completo.",conflitti,prenotazioni:prenotazioniStato_(w,nome)};
  // Validate against the proposed state before touching either store. The
  // doPost lock covers both writes. A retry of an identical save is a no-op.
  const before=abs.v.assenze,key="DISP_ASS_"+w.prossima;
  abs.v.assenze=abs.next;
  let stored=false;
  try{
    disponibilitaValida_(w.prossima,nome,turni);
    if(abs.changed){proprieta_().setProperty(key,JSON.stringify(abs.next));stored=true;}
    if(current!==desired){scriviTurniVolontario_(sh,st,nome,turni,orari);SpreadsheetApp.flush();}
  }catch(error){
    abs.v.assenze=before;
    if(stored)proprieta_().setProperty(key,JSON.stringify(before));
    throw error;
  }
  return {ok:true,prenotazioni:prenotazioniStato_(w,nome)};
}
// Optional clock trigger, in addition to the authoritative check on every API read/write.
// Google time triggers are approximate, not guaranteed to execute at 00:00.
function prenotazioniEventoSottoLock_(w){
  if(!w.aperte)return null;
  const p=proprieta_();if(p.getProperty("PRENOTAZIONI_NOTIFICA")===w.prossima||!pushConfigurato_())return null;
  p.setProperty("PRENOTAZIONI_NOTIFICA",w.prossima);
  return ["turni","Prenotazioni aperte","Scegli i turni "+pushPeriodo_(w.prossima)+".","turni"];
}
function aggiornaSettimane(){
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  let w,event;
  try{w=settimaneSottoLock_();event=prenotazioniEventoSottoLock_(w);}finally{lock.releaseLock();}
  if(event){try{pushBroadcast_(...event);}catch(e){console.error("Notifica prenotazioni: "+e.name);}}
  return w;
}
function verificaMigrazioneSettimane(){
  const p=proprieta_(),ss=SpreadsheetApp.getActiveSpreadsheet(),active=ss.getSheetByName(FOGLIO),next=ss.getSheetByName(PRENOTAZIONI_FOGLIO_);
  const info={settimanaSalvata:p.getProperty("SETTIMANA_ATTIVA"),settimanaReale:lunediCorrente_(),righeAttive:active?Math.max(0,active.getLastRow()-1):0,prossimaSalvata:p.getProperty("PRENOTAZIONI_SETTIMANA"),righePrenotate:next?Math.max(0,next.getLastRow()-1):0,rolloverInCorso:!!p.getProperty("SETTIMANE_ROLLOVER")};
  Logger.log(JSON.stringify(info));return info;
}
function inizializzaSettimane(){
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{return settimaneSottoLock_();}finally{lock.releaseLock();}
}
function installaRolloverSettimane(){
  inizializzaSettimane();
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==="aggiornaSettimane").forEach(t=>ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("aggiornaSettimane").timeBased().atHour(0).nearMinute(15).everyDays(1).inTimezone("Europe/Rome").create();
}
