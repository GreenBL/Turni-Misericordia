// Mance personali: centesimi interi e revisione ottimistica. Chiamata solo da authGate_, sotto ScriptLock.
function manceAzione_(d,actor){
  if(!ccConfig_().volontari.includes(actor))throw Error("Accesso non autorizzato.");
  if(d.azione!=="mance_read"&&d.azione!=="mance_save")throw Error("Azione non valida.");
  const ss=getFoglio_().getParent();
  let sh=ss.getSheetByName("Mance");
  if(!sh){sh=ss.insertSheet("Mance");sh.getRange(1,1,1,4).setValues([["Volontario","Mance in sospeso (€)","Revisione","Ultimo aggiornamento"]]);sh.setFrozenRows(1);sh.getRange("B2:B").setNumberFormat("0.00");}
  const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,4).getValues():[];
  const matches=rows.map((r,i)=>String(r[0]).trim().toUpperCase()===actor?i:-1).filter(i=>i>=0);
  if(matches.length>1)throw Error("Saldo duplicato nel foglio Mance.");
  const i=matches.length?matches[0]:-1,r=i>=0?rows[i]:null;
  const cents=r?Math.round(Number(r[1])*100):0,revision=r?Number(r[2]):0;
  if(!Number.isSafeInteger(cents)||cents<0||cents>1000000||!Number.isSafeInteger(revision)||revision<0)throw Error("Saldo non valido nel foglio Mance.");
  if(d.azione==="mance_read")return {ok:true,cents,revision};
  if(ccConfig_().manutenzione)throw Error("Sistema in manutenzione.");
  if(!Number.isSafeInteger(d.cents)||d.cents<0||d.cents>1000000||!Number.isSafeInteger(d.revision)||d.revision<0)throw Error("Importo o revisione non valida.");
  if(d.cents===cents)return {ok:true,cents,revision};
  if(d.revision!==revision)return {ok:false,conflict:true,errore:"Saldo aggiornato da un altro dispositivo."};
  const next=revision+1;
  sh.getRange(i<0?sh.getLastRow()+1:i+2,1,1,4).setValues([[actor,d.cents/100,next,new Date()]]);
  SpreadsheetApp.flush();return {ok:true,cents:d.cents,revision:next};
}
