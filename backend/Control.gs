// Control Center. Tutte le operazioni mutanti passano dal lock di doPost.
var ccConfigMemo_=null;
function ccConfigReset_(){ccConfigMemo_=null;}
function ccConfig_() {
  if(ccConfigMemo_===null)ccConfigMemo_=proprieta_().getProperty('CC_CONFIG') || JSON.stringify({capacita:4,chiusi:[],volontari:VOLONTARI,ore:false,manutenzione:false,annuncio:'',annuncioPriorita:'info'});
  return JSON.parse(ccConfigMemo_);
}
function ccLog_(azione, dettaglio) {
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  let sh=ss.getSheetByName('Registro amministrativo');
  if(!sh){sh=ss.insertSheet('Registro amministrativo');sh.appendRow(['Data','Operazione','Dettaglio']);}
  sh.appendRow([new Date(),azione,sicuraCella_(String(dettaglio||'').slice(0,500))]);
}
function ccSnapshot_(motivo) {
  const ss=SpreadsheetApp.getActiveSpreadsheet(); let sh=ss.getSheetByName('Snapshot turni');
  if(!sh){sh=ss.insertSheet('Snapshot turni');sh.appendRow(['ID','Data','Settimana','Motivo','Dati']);}
  const t=getFoglio_(), r=getFoglioRichieste_();
  const read=(s,n)=>s.getLastRow()>1?s.getRange(2,1,s.getLastRow()-1,n).getValues():[];
  const obj={turni:read(t,N_COLONNE),richieste:read(r,COL_RICH),config:ccConfig_(),settimana:settimanaAttiva_(),bloccati:true,prossima:proprieta_().getProperty('PRENOTAZIONI_SETTIMANA'),prenotazioni:read(getFoglioPrenotazioni_(),N_COLONNE)};
  const json=JSON.stringify(obj); if(json.length>45000) throw new Error('Snapshot troppo grande. Esegui backup dal foglio.');
  const id=Utilities.getUuid();sh.appendRow([id,new Date(),obj.settimana,motivo,json]);return id;
}
function ccList_(){const ss=SpreadsheetApp.getActiveSpreadsheet(),sh=ss.getSheetByName('Snapshot turni');if(!sh||sh.getLastRow()<2)return [];return sh.getRange(Math.max(2,sh.getLastRow()-49),1,Math.min(50,sh.getLastRow()-1),4).getValues().reverse().map(r=>({id:String(r[0]),data:isoData_(r[1]),settimana:String(r[2]),motivo:String(r[3])}));}
function ccRead_(){const ss=SpreadsheetApp.getActiveSpreadsheet(),sh=ss.getSheetByName('Registro amministrativo');return {ok:true,config:ccConfig_(),snapshots:ccList_(),log:sh&&sh.getLastRow()>1?sh.getRange(Math.max(2,sh.getLastRow()-49),1,Math.min(50,sh.getLastRow()-1),3).getValues().reverse().map(r=>[isoData_(r[0]),String(r[1]),String(r[2])]):[],versione:VERSIONE_CODICE};}
function ccRestore_(id){const sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Snapshot turni');if(!sh||sh.getLastRow()<2)throw new Error('Snapshot inesistente.');const row=sh.getRange(2,1,sh.getLastRow()-1,5).getValues().find(r=>String(r[0])===id);if(!row)throw new Error('Snapshot inesistente.');const s=JSON.parse(row[4]);validaSettimana_(s.settimana);if(s.settimana!==settimanaAttiva_()||s.prossima!==proprieta_().getProperty('PRENOTAZIONI_SETTIMANA')||!Array.isArray(s.prenotazioni))throw Error('Ripristino consentito solo per snapshot delle due settimane attuali.');ccSnapshot_('Prima del ripristino');const write=(sheet,rows,n,dates)=>{const count=sheet.getLastRow()-1;if(count>0)sheet.getRange(2,1,count,n).clearContent();if(rows.length){const out=rows.map(r=>Array.from({length:n},(_,i)=>r[i]??'').map((v,i)=>dates.includes(i)&&v?new Date(v):typeof v==='string'&&/^[=+\-@]/.test(v)?sicuraCella_(v):v));if(sheet.getMaxRows()<rows.length+1)sheet.insertRowsAfter(sheet.getMaxRows(),rows.length+1-sheet.getMaxRows());sheet.getRange(2,1,rows.length,n).setValues(out);}};write(getFoglio_(),s.turni,N_COLONNE,[0]);write(getFoglioRichieste_(),s.richieste,COL_RICH,[1,7]);proprieta_().setProperties({CC_CONFIG:JSON.stringify(s.config),SETTIMANA_ATTIVA:s.settimana});ccConfigReset_();write(getFoglioPrenotazioni_(),s.prenotazioni,N_COLONNE,[0]);}
function ccAction_(d){authRequireRole_(d,['admin']);if(d.azione==='cc_read')return ccRead_();const c=ccConfig_(), a=d.azione;let dettaglio='';
  if(a==='cc_config'){const cap=Number(d.capacita);if(!Number.isInteger(cap)||cap<1||cap>20)throw new Error('Capienza da 1 a 20.');if(!Array.isArray(d.chiusi)||d.chiusi.some(k=>! /^[0-6]-[MP]$/.test(k)))throw new Error('Turni chiusi non validi.');c.capacita=cap;c.chiusi=[...new Set(d.chiusi)];c.ore=d.ore===true;c.manutenzione=d.manutenzione===true;proprieta_().setProperty('CC_CONFIG',JSON.stringify(c));ccConfigReset_();}
  else if(a==='cc_annuncio'){c.annuncio=pulisciTesto_(d.annuncio,500,true);c.annuncioPriorita=['info','importante','emergenza'].includes(d.annuncioPriorita)?d.annuncioPriorita:'info';proprieta_().setProperty('CC_CONFIG',JSON.stringify(c));ccConfigReset_();}
  else if(a==='cc_override'){const nome=normalizza_(d.volontario);if(!nome)throw new Error('Volontario non valido.');const w=settimaneSottoLock_();if(![w.attiva,w.prossima].includes(d.settimana))throw new Error('Settimana cambiata.');const turni=validaTurni_(d.turni);ccSnapshot_('Prima di override');const sh=d.settimana===w.attiva?getFoglio_():getFoglioPrenotazioni_();scriviTurniVolontario_(sh,leggiStato_(sh),nome,turni,d.orari==null?undefined:prenotazioniOrari_(turni,d.orari));dettaglio=nome+' · '+d.settimana;}
  else if(a==='cc_snapshot'){dettaglio=ccSnapshot_('Manuale');}
  else if(a==='cc_restore'){if(d.conferma!=='RIPRISTINA')throw new Error('Conferma obbligatoria.');ccRestore_(String(d.id||''));dettaglio=String(d.id||'');}
  else if(a==='cc_newweek')throw Error('Il cambio settimana è automatico.');
  else if(a==='cc_reset'){const w=settimaneSottoLock_();if(d.conferma!=='AZZERA'||![w.attiva,w.prossima].includes(d.settimana))throw Error('Conferma o settimana non valida.');ccSnapshot_('Prima di reset');settimanaScriviRighe_(d.settimana===w.attiva?getFoglio_():getFoglioPrenotazioni_(),[]);if(d.settimana===w.attiva)azzeraRichieste_();}
  else if(a==='cc_roster'){if(!Array.isArray(d.volontari)||d.volontari.length<1||d.volontari.length>50||d.volontari.some(n=>typeof n!=='string'||! /^[A-ZÀ-Ü][A-ZÀ-Ü '-]{0,39}$/.test(n)))throw new Error('Elenco non valido.');const nuovi=[...new Set(d.volontari)];if(!nuovi.includes('PARISI'))throw Error('Non puoi rimuovere l’amministratore.');const st=leggiStato_(getFoglio_()),next=leggiStato_(getFoglioPrenotazioni_());if(c.volontari.some(n=>!nuovi.includes(n)&&(st.per[n]?.turni.length||next.per[n]?.turni.length)))throw new Error('Rimuovi prima le assegnazioni del volontario.');ccSnapshot_('Prima di modifica volontari');c.volontari=nuovi;proprieta_().setProperty('CC_CONFIG',JSON.stringify(c));ccConfigReset_();}
  else if(a==='cc_generate'){const w=settimaneSottoLock_();if(![w.attiva,w.prossima].includes(d.settimana)||d.conferma!=='GENERA')throw new Error('Conferma obbligatoria.');const sh=d.settimana===w.attiva?getFoglio_():getFoglioPrenotazioni_(),st=leggiStato_(sh);if(Object.values(st.slot).some(x=>x.length))throw new Error('Generazione consentita solo con turni vuoti.');ccSnapshot_('Prima di generazione');const assegnati=Object.fromEntries(c.volontari.map(n=>[n,[]]));for(let i=0;i<7;i++)for(const t of ['M','P']){const k=i+'-'+t;if(c.chiusi.includes(k))continue;const opp=i+'-'+(t==='M'?'P':'M');c.volontari.filter(n=>!assegnati[n].includes(opp)&&!disponibilitaBloccato_(d.settimana,n,k)).sort((a,b)=>assegnati[a].length-assegnati[b].length).slice(0,c.capacita).forEach(n=>assegnati[n].push(k));}for(const n of c.volontari)scriviTurniVolontario_(sh,leggiStato_(sh),n,assegnati[n]);}
  else throw new Error('Operazione non valida.');
  SpreadsheetApp.flush();ccLog_(a,dettaglio);return ccRead_();
}
