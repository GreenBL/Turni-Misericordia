/**
 * Optional Siri adapter for the existing Turni Apps Script web app.
 * Rename the EXISTING doPost(e) to turniOriginalDoPost(e), without modifying its body.
 * Add this file and deploy a new version of the SAME deployment.
 * No doGet changes. All unrelated POSTs are forwarded unchanged.
 * Test on a staging deployment first: existing auth_read contract must return ok,
 * authNome, authRole, settimana, slot, orari and optionally prenotazioni.
 */
function doPost(e) {
  var p; try { p=JSON.parse(e.postData.contents); } catch (_) { return turniOriginalDoPost(e); }
  if (!p || ['siri_issue','siri_revoke','siri_query'].indexOf(p.azione)<0) return turniOriginalDoPost(e);
  try { return siriJson_(siriRoute_(p)); } catch (_) { return siriJson_({ok:false,errore:'Siri non disponibile.',risposta:'Non riesco a consultare i turni.'}); }
}
function siriJson_(v){return ContentService.createTextOutput(JSON.stringify(v)).setMimeType(ContentService.MimeType.JSON);}
function siriHash_(v){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(v),Utilities.Charset.UTF_8).map(function(x){return ((x+256)%256).toString(16).padStart(2,'0');}).join('');}
function siriState_(session){
  if(typeof session!=='string'||!/^[a-f0-9]{64}$/.test(session))return null;
  var body=JSON.stringify({azione:'auth_read',route:'state',fresh:true,sessionToken:session});
  var out=turniOriginalDoPost({postData:{contents:body,type:'text/plain',length:body.length},parameter:{},parameters:{},queryString:'',contentLength:body.length});
  var st=JSON.parse(out.getContent());
  if(!st||st.ok!==true||!st.authNome||['admin','moderator','member'].indexOf(st.authRole)<0)return null;
  return st;
}
function siriRoute_(p){
  var props=PropertiesService.getScriptProperties(), prefix='turni_siri_v1_';
  var fail=function(message){return {ok:false,errore:message,risposta:message};};
  if(p.azione==='siri_query'){
    if(typeof p.codice!=='string'||!/^[a-f0-9]{64}$/.test(p.codice))return fail('Configura il comando rapido dalla PWA.');
    var raw=props.getProperty(prefix+siriHash_(p.codice));if(!raw)return fail('Codice non valido o revocato.');
    var record=JSON.parse(raw),st=siriState_(record.session);
    if(!st||st.authNome!==record.nome)return fail('Accesso non più valido. Configura nuovamente Siri.');
    return {ok:true,risposta:siriReply_(st,p.giorno)};
  }
  var state=siriState_(p.sessionToken);if(!state)return fail('Accesso non valido.');
  var index=prefix+'index_'+siriHash_(p.sessionToken),lock=LockService.getScriptLock();lock.waitLock(5000);
  try{
    var old=props.getProperty(index);if(old)props.deleteProperty(prefix+old);props.deleteProperty(index);
    if(p.azione==='siri_revoke')return {ok:true};
    var code=(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase(),hash=siriHash_(code);
    var values={};values[prefix+hash]=JSON.stringify({session:p.sessionToken,nome:state.authNome});values[index]=hash;props.setProperties(values);
    return {ok:true,codice:code};
  }finally{lock.releaseLock();}
}
function siriReply_(st,when){
  var offset=when==='domani'?1:0,dayLabel=offset?'Domani':'Oggi';
  var today=Utilities.formatDate(new Date(),'Europe/Rome','yyyy-MM-dd');
  var target=new Date(today+'T12:00:00Z');target.setUTCDate(target.getUTCDate()+offset);
  var candidates=[st,st.prenotazioni].filter(Boolean),selected=null,day=-1;
  for(var i=0;i<candidates.length;i++){
    var w=candidates[i];if(!/^\d{4}-\d{2}-\d{2}$/.test(w.settimana||''))continue;
    var n=(target.getTime()-new Date(w.settimana+'T12:00:00Z').getTime())/86400000;
    if(Number.isInteger(n)&&n>=0&&n<=6&&w.slot&&typeof w.slot==='object'){selected=w;day=n;break;}
  }
  if(!selected)return 'Il programma di '+(offset?'domani':'oggi')+' non è ancora disponibile.';
  var a=selected.disponibilita||{},abs=(a.assenze||{})[day]||{},me=String(st.authNome).toUpperCase(),pieces=[];
  if(Array.isArray(a.festivi)&&a.festivi.map(Number).indexOf(day)>=0)return dayLabel+' è una giornata festiva.';
  if(Object.keys(abs).some(function(n){return n.toUpperCase()===me&&abs[n];}))return dayLabel+' non risulti di turno.';
  ['M','P'].forEach(function(t){
    var key=day+'-'+t,rows=selected.slot[key];if(!Array.isArray(rows))return;
    var mine=rows.find(function(n){return String(n).toUpperCase()===me;});if(!mine)return;
    var colleagues=rows.filter(function(n){return typeof n==='string'&&n.toUpperCase()!==me&&!abs[n];});
    var time=(selected.orari||{})[key];time=time&&time[mine];
    var text=t==='M'?'di mattina':'di pomeriggio';
    if(typeof time==='string'&&time.trim())text+=' dalle '+time.replace(/\s*[-–—]\s*/,' alle ');
    if(colleagues.length)text+=' con '+colleagues.join(', ');else text+=' senza altri volontari assegnati';
    pieces.push(text);
  });
  if(!pieces.length)return dayLabel+' non risulti di turno.';
  return dayLabel+' sei di turno '+pieces.join(' e ')+(selected===st.prenotazioni?'. Il programma è ancora provvisorio.':'.');
}
