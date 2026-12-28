// Installare accanto a Code.gs. PUSH_TOKEN va nelle Script Properties, non nel codice.
const PUSH_GATEWAY_ = 'https://misericordia-push.bd7wkb7dgy.workers.dev/send';
const PUSH_PREFIX_ = 'PUSH_DEVICE_';
function pushConfigurato_() {
  return /^[a-f0-9]{64}$/i.test(PropertiesService.getScriptProperties().getProperty('PUSH_TOKEN') || '');
}
function pushKey_(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Error('Dispositivo non valido.');
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8);
  return PUSH_PREFIX_ + Utilities.base64EncodeWebSafe(hash).replace(/=+$/, '');
}
function pushSub_(s) {
  if (!s || typeof s.endpoint !== 'string' || s.endpoint.length > 2048 || !/^https:\/\/(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com)\//i.test(s.endpoint) || !s.keys || !/^[A-Za-z0-9_-]{87}$/.test(s.keys.p256dh || '') || !/^[A-Za-z0-9_-]{22}$/.test(s.keys.auth || '')) throw new Error('Sottoscrizione non valida.');
  return {endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}};
}
function pushInvia_(sub,payload) {
  const token=PropertiesService.getScriptProperties().getProperty('PUSH_TOKEN');
  if (!pushConfigurato_()) throw new Error('Configura PUSH_TOKEN in Apps Script.');
  const res=UrlFetchApp.fetch(PUSH_GATEWAY_,{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+token},payload:JSON.stringify({subscription:sub,payload:payload}),muteHttpExceptions:true,followRedirects:false});
  let r;try{r=JSON.parse(res.getContentText());}catch(e){throw new Error('Gateway push non disponibile.');}
  if(res.getResponseCode()!==200)throw new Error(res.getResponseCode()===401?'Token gateway non valido.':'Gateway push non configurato o errore di cifratura.');
  return r;
}
// doPost deve rilasciare il suo lock prima di chiamare questa funzione.
function pushAzione_(dati) {
  if(!pushConfigurato_())throw new Error('Notifiche non configurate sul server.');
  if(['push_radio_join','push_radio_call'].includes(dati.azione))return radioAction_(dati);
  const p=PropertiesService.getScriptProperties(),key=pushKey_(dati.deviceToken);
  const lock=LockService.getScriptLock();let record;
  lock.waitLock(20000);
  try {
    authPushGuard_(dati);
    const raw=p.getProperty(key);record=raw?JSON.parse(raw):null;
    const owner=record&&record.authSession;
    if(owner&&owner!==dati._authSession&&authLookupHash_(owner,false))throw Error('Dispositivo associato a un’altra sessione.');
    if(record&&owner!==dati._authSession)record=null;
    if(dati.azione==='push_status')return {ok:true,registrato:!!record};
    if(dati.azione==='push_register'){
      const sub=pushSub_(dati.subscription);
      const props=p.getProperties(),roster=ccConfig_().volontari,now=Date.now();
      // Legacy and revoked devices must never receive protected previews.
      for(const k of Object.keys(props))if(k.startsWith(PUSH_PREFIX_)&&!authPushRecordActive_(authReadRecord_(props[k]),props,roster,now)){p.deleteProperty(k);delete props[k];}
      const keys=Object.keys(props).filter(k=>k.startsWith(PUSH_PREFIX_));
      // A token cannot register another device's existing endpoint.
      if(keys.some(k=>k!==key&&JSON.parse(props[k]).sub.endpoint===sub.endpoint))throw new Error('Dispositivo già registrato. Disattiva la vecchia sottoscrizione.');
      if(!record&&keys.length>=50)throw new Error('Limite dispositivi raggiunto.');
      if (!record) {
        const now = Date.now();
        const recent = JSON.parse(p.getProperty('PUSH_REGISTER_WINDOW') || '[]').filter(t => now-t < 3600000);
        if (recent.length >= 20) throw new Error('Troppe nuove registrazioni. Riprova più tardi.');
        recent.push(now);
        p.setProperty('PUSH_REGISTER_WINDOW', JSON.stringify(recent));
      }
      p.setProperty(key,JSON.stringify({sub,created:record?record.created:Date.now(),authSession:dati._authSession}));
      return {ok:true,registrato:true};
    }
    if(dati.azione==='push_unregister'){p.deleteProperty(key);return {ok:true,registrato:false};}
    throw new Error('Azione notifiche non valida.');
  } finally {lock.releaseLock();}
}

// Invio immediato, solo dopo una mutazione riuscita e fuori dal lock di doPost.
// Non richiamabile come azione HTTP pubblica.
function pushBroadcast_(tipo, titolo, testo, tab, destinatari) {
  const target=Array.isArray(destinatari)?new Set(destinatari):null;
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty('PUSH_TOKEN');
  if (!/^[a-f0-9]{64}$/i.test(token || '')) {
    console.warn('Push: gateway non configurato');
    return {configured:false,devices:0,accepted:0,failed:0};
  }
  const props = p.getProperties();
  const roster=ccConfig_().volontari, now=Date.now();
  const dispositivi = Object.keys(props).filter(k => k.startsWith(PUSH_PREFIX_)).flatMap(k => {
    try { const r=JSON.parse(props[k]);const owner=authReadRecord_(props[AUTH_S_+r.authSession]);return authPushRecordActive_(r,props,roster,now)&&(!target||target.has(owner.nome))?[{key:k,sub:pushSub_(r.sub),raw:props[k]}]:[]; }
    catch(e) { return []; }
  });
  if (!dispositivi.length) { console.info('Push: nessun dispositivo registrato'); return {configured:true,devices:0,accepted:0,failed:0}; }
  const payload = {title:titolo, body:testo, tag:tipo+'-'+Utilities.getUuid(), tab:['avvisi','radio'].includes(tab) ? tab : 'turni'};
  let accettati=0, falliti=0;
  const scaduti=[];
  for (let i=0; i<dispositivi.length; i+=10) {
    const batch=dispositivi.slice(i,i+10);
    try {
      const risposte=UrlFetchApp.fetchAll(batch.map(d=>({
        url:PUSH_GATEWAY_, method:'post', contentType:'application/json',
        headers:{Authorization:'Bearer '+token},
        payload:JSON.stringify({subscription:d.sub,payload}),
        muteHttpExceptions:true, followRedirects:false
      })));
      risposte.forEach((r,j)=>{
        try {
          if (r.getResponseCode()!==200) { falliti++; console.warn('Push gateway HTTP '+r.getResponseCode()); return; }
          const out=JSON.parse(r.getContentText());
          if (out.ok) { accettati++; return; }
          falliti++;
          if (out.expired && [404,410].includes(out.status)) scaduti.push(batch[j]);
          else console.warn('Push provider HTTP '+Number(out.status));
        } catch(e) { falliti++; console.warn('Push: risposta gateway non valida'); }
      });
    } catch(e) { falliti+=batch.length; console.warn('Push: errore batch '+e.name); }
  }
  console.info('Push '+tipo+': accettati '+accettati+', falliti '+falliti+', scaduti '+scaduti.length);
  if (scaduti.length) {
    const lock=LockService.getScriptLock();
    if (!lock.tryLock(1000)) return {configured:true,devices:dispositivi.length,accepted:accettati,failed:falliti};
    try { scaduti.forEach(d=>{if(p.getProperty(d.key)===d.raw)p.deleteProperty(d.key);}); }
    finally { lock.releaseLock(); }
  }
  return {configured:true,devices:dispositivi.length,accepted:accettati,failed:falliti};
}

// Migrazione una tantum. Eseguire prima di rimuovere lo scope script.scriptapp.
function rimuoviSchedulerPush() {
  const lock=LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='elaboraCodaPush').forEach(t=>ScriptApp.deleteTrigger(t));
    const p=PropertiesService.getScriptProperties();
    ['PUSH_BROADCAST_QUEUE_V1','PUSH_BROADCAST_LAST_V1','PUSH_BROADCAST_TIMER_V2'].forEach(k=>p.deleteProperty(k));
  } finally { lock.releaseLock(); }
}
// Innocuo anche se un vecchio trigger è già partito.
function elaboraCodaPush() {}
// Called only through the authenticated push_* route. No microphone or push
// subscription is necessary for listening. Never take the name from the client.
function radioAction_(d) {
  const lock=LockService.getScriptLock(),p=PropertiesService.getScriptProperties();
  // Probe before taking the lock. The old gateway returns 404 until upgraded.
  const check=UrlFetchApp.fetch(PUSH_GATEWAY_.replace('/send','/radio/ready'),{muteHttpExceptions:true,followRedirects:false});
  if(check.getResponseCode()!==200||JSON.parse(check.getContentText()).radio!==1)return {ok:false,radioPending:true};
  let targets,name;
  lock.waitLock(10000);
  try {
    const session=authLookupHash_(d._authSession,false);
    if(session?.nome==='supervisor'){
      if(!authSupervisor_(session)||d.azione!=='push_radio_join')throw Error('Solo ascolto.');
      if(JSON.parse(check.getContentText()).supervisorRx!==1)return {ok:false,radioPending:true};
    }else authPushGuard_(d);
    name=session.nome;
    if(d.azione==='push_radio_join'){
      const body=Utilities.base64EncodeWebSafe(JSON.stringify({name,exp:Date.now()+60000}),Utilities.Charset.UTF_8).replace(/=+$/,'');
      const sig=Utilities.computeHmacSha256Signature('radio-v1.'+body,p.getProperty('PUSH_TOKEN'),Utilities.Charset.UTF_8);
      return {ok:true,name,selective:true,ticket:body+'.'+Utilities.base64EncodeWebSafe(sig).replace(/=+$/,'')};
    }
    const now=Date.now();
    if(now-Number(p.getProperty('RADIO_LAST_CALL')||0)<120000)throw Error('Chiamata già inviata. Attendi due minuti.');
    const online=Array.isArray(d.online)?d.online:[];
    targets=ccConfig_().volontari.filter(n=>n!==name&&(d.target!==undefined?n===d.target:!online.includes(n)));
    if(!targets.length)return {ok:true,accepted:0};
    p.setProperty('RADIO_LAST_CALL',String(now));
  } finally {lock.releaseLock();}
  const channel=["Generale","Sede","Ambulanza 1","Ambulanza 2"][Number.isInteger(d.channel)&&d.channel>=0?d.channel:0]||"Generale";
  const sent=pushBroadcast_("radio","Radio · SCU Marineo",name+" ti invita su "+channel+". Tocca per aprire la radio.","radio",targets);
  return {ok:true,accepted:sent.accepted||0};
}
