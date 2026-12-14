/* Siri: read-only access tied to an existing authorized session, never a new license. */
function siriAction_(d){
  const fail=message=>({ok:false,errore:message,risposta:message});
  const props=authProps_(),prefix="turni_siri_v1_";
  if(d.azione==="siri_query"){
    if(typeof d.codice!=="string"||!/^[a-f0-9]{64}$/.test(d.codice))return fail("Configura Siri dalla PWA.");
    if(!["oggi","domani"].includes(d.giorno))return fail("Indica oggi oppure domani.");
    const record=authReadRecord_(props.getProperty(prefix+authHash_(d.codice)));
    if(!record)return fail("Codice non valido o revocato.");
    const session=authLookupHash_(record.sessionHash,false);
    if(!session||authGuest_(session)||authSupervisor_(session)||session.nome!==record.nome)return fail("Accesso non più valido. Configura Siri dalla PWA.");
    const state=perfStateSnapshot_(settimaneSottoLock_(),false);
    return {ok:true,risposta:siriReply_({...state,authNome:session.nome},d.giorno)};
  }
  const hash=authSessionHash_(d.sessionToken),session=authLookupHash_(hash,false);
  if(!session||authGuest_(session)||authSupervisor_(session))return fail("Accesso non valido.");
  const index=prefix+"index_"+hash,old=props.getProperty(index);
  if(old)props.deleteProperty(prefix+old);
  props.deleteProperty(index);
  if(d.azione==="siri_revoke")return {ok:true};
  const code=(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,"").toLowerCase(),id=authHash_(code),values={};
  values[prefix+id]=JSON.stringify({sessionHash:hash,nome:session.nome});
  values[index]=id;props.setProperties(values);
  return {ok:true,codice:code};
}
function siriRemoveSession_(hash){
  const p=authProps_(),prefix="turni_siri_v1_",index=prefix+"index_"+hash,id=p.getProperty(index);
  if(id)p.deleteProperty(prefix+id);
  p.deleteProperty(index);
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
