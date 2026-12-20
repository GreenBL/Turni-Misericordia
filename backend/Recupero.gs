// Ore personali: minuti interi e revisione ottimistica. Chiamata solo da authGate_, sotto ScriptLock.
function recuperoAzione_(d,actor){
  if(!ccConfig_().volontari.includes(actor))throw Error("Accesso non autorizzato.");
  if(d.azione!=="recupero_read"&&d.azione!=="recupero_save")throw Error("Azione non valida.");
  const ss=getFoglio_().getParent();
  let sh=ss.getSheetByName("Recupero");
  if(!sh){sh=ss.insertSheet("Recupero");sh.getRange(1,1,1,4).setValues([["Volontario","Minuti da recuperare","Revisione","Ultimo aggiornamento"]]);sh.setFrozenRows(1);sh.getRange("B2:B").setNumberFormat("0");}
  const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,4).getValues():[];
  const matches=rows.map((r,i)=>String(r[0]).trim().toUpperCase()===actor?i:-1).filter(i=>i>=0);
  if(matches.length>1)throw Error("Saldo duplicato nel foglio Recupero.");
  const i=matches.length?matches[0]:-1,r=i>=0?rows[i]:null;
  const minutes=r?Number(r[1]):0,revision=r?Number(r[2]):0;
  if(!Number.isSafeInteger(minutes)||minutes<0||minutes>1000000||!Number.isSafeInteger(revision)||revision<0)throw Error("Saldo non valido nel foglio Recupero.");
  if(d.azione==="recupero_read")return {ok:true,minutes,revision};
  if(ccConfig_().manutenzione)throw Error("Sistema in manutenzione.");
  if(!Number.isSafeInteger(d.minutes)||d.minutes<0||d.minutes>1000000||!Number.isSafeInteger(d.revision)||d.revision<0)throw Error("Tempo o revisione non valida.");
  if(d.minutes===minutes)return {ok:true,minutes,revision};
  if(d.revision!==revision)return {ok:false,conflict:true,errore:"Saldo aggiornato da un altro dispositivo."};
  const next=revision+1;
  sh.getRange(i<0?sh.getLastRow()+1:i+2,1,1,4).setValues([[actor,d.minutes,next,new Date()]]);
  SpreadsheetApp.flush();return {ok:true,minutes:d.minutes,revision:next};
}
