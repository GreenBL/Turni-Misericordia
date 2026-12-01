// Auth.gs — installare con le modifiche a Code.gs e Push.gs descritte in AUTH.md.
// Il server non genera segreti con Math.random(): chiavi e token nascono da Web Crypto.
const AUTH_K_="AUTH_KEY_V1_", AUTH_S_="AUTH_SESSION_V1_";
const AUTH_KEY_TTL_=86400000, AUTH_IDLE_=30*86400000, AUTH_DEVICES_=3;
function authProps_(){return PropertiesService.getScriptProperties();}
function authHash_(s){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8)).replace(/=+$/,"");}
function authCode_(v){const raw=String(v||"").toUpperCase().replace(/[\s-]/g,"");return raw.length===26&&raw.startsWith("MS")?raw.slice(2):raw;}
function authValidCode_(v){return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{24}$/.test(v);}
function authHashId_(v){return /^[A-Za-z0-9_-]{43}$/.test(String(v||""));}
function authReadRecord_(raw){if(!raw)return null;try{return JSON.parse(raw);}catch(e){return null;}}
function authValidSession_(r,now,roster){return !!r&&typeof r.nome==="string"&&roster.includes(r.nome)&&Number.isFinite(r.last)&&r.last<=now&&now-r.last<AUTH_IDLE_;}
function authSessionHash_(token){return typeof token==="string"&&/^[a-f0-9]{64}$/.test(token)?authHash_(token):"";}
function authLookupHash_(id, touch){
  if(!authHashId_(id))return null;
  const p=authProps_(),r=authReadRecord_(p.getProperty(AUTH_S_+id)),now=Date.now();
  if(!authValidSession_(r,now,ccConfig_().volontari))return null;
  // Max una scrittura/ora per dispositivo durante il polling; nessuna cache di autorizzazione.
  if(touch&&now-r.last>=3600000){r.last=now;p.setProperty(AUTH_S_+id,JSON.stringify(r));}
  return r;
}
function authDeleteSession_(id,props){
  const p=authProps_(),all=props||p.getProperties(),r=authReadRecord_(all[AUTH_S_+id]);
  if(r&&authHashId_(r.key))p.deleteProperty(AUTH_K_+r.key);
  p.deleteProperty(AUTH_S_+id);
  for(const k of Object.keys(all)){if(k.startsWith("PUSH_DEVICE_")&&authReadRecord_(all[k])?.authSession===id)p.deleteProperty(k);}
}
function authPrune_(){
  const p=authProps_(),all=p.getProperties(),now=Date.now(),roster=ccConfig_().volontari;
  for(const k of Object.keys(all)){
    const r=authReadRecord_(all[k]);
    if(k.startsWith(AUTH_K_)&&(!r||!roster.includes(r.nome)||r.exp<=now||r.used))p.deleteProperty(k);
    if(k.startsWith(AUTH_S_)&&!authValidSession_(r,now,roster))authDeleteSession_(k.slice(AUTH_S_.length),all);
  }
  return p.getProperties();
}
function authList_(){
  const all=authPrune_(),keys=[],sessions=[];
  for(const k of Object.keys(all)){
    const r=authReadRecord_(all[k]);if(!r)continue;
    if(k.startsWith(AUTH_K_))keys.push({id:k.slice(AUTH_K_.length),nome:r.nome,created:r.created,exp:r.exp});
    if(k.startsWith(AUTH_S_))sessions.push({id:k.slice(AUTH_S_.length),nome:r.nome,created:r.created,last:r.last});
  }
  return {ok:true,volontari:ccConfig_().volontari,keys,sessions};
}
function authIssue_(nome,code){
  nome=normalizza_(nome);code=authCode_(code);
  if(!nome||!authValidCode_(code))throw Error("Volontario o chiave non validi.");
  const p=authProps_(),all=authPrune_(),id=authHash_(code),now=Date.now();
  if(all[AUTH_K_+id]||Object.keys(all).some(k=>k.startsWith(AUTH_S_)&&authReadRecord_(all[k])?.key===id))throw Error("Genera una nuova chiave.");
  const pending=Object.keys(all).filter(k=>k.startsWith(AUTH_K_)&&authReadRecord_(all[k])?.nome===nome).length;
  const devices=Object.keys(all).filter(k=>k.startsWith(AUTH_S_)&&authReadRecord_(all[k])?.nome===nome).length;
  if(pending+devices>=AUTH_DEVICES_)throw Error("Limite di tre dispositivi/chiavi pendenti. Revoca una voce prima di procedere.");
  p.setProperty(AUTH_K_+id,JSON.stringify({nome,created:now,exp:now+AUTH_KEY_TTL_}));
  return authList_();
}
function authRate_(){
  // Finestra globale per tentativi formalmente validi. Il lock di doPost serializza i tentativi.
  const c=CacheService.getScriptCache(),k="AUTH_ATTEMPTS_"+Math.floor(Date.now()/60000),n=Number(c.get(k)||0);
  if(n>=30)throw Error("Troppi tentativi. Riprova tra un minuto.");
  c.put(k,String(n+1),90);
}
function authActivate_(d){
  const code=authCode_(d.key),id=authSessionHash_(d.sessionToken);
  if(!authValidCode_(code)||!id)throw Error("Formato chiave non valido.");
  authRate_();
  const p=authProps_(),all=authPrune_(),kh=authHash_(code),now=Date.now();
  const existing=authReadRecord_(all[AUTH_S_+id]);
  // Retry idempotente se la risposta alla prima attivazione è andata persa.
  if(existing&&existing.key===kh&&authValidSession_(existing,now,ccConfig_().volontari)){
    p.deleteProperty(AUTH_K_+kh);return {ok:true,nome:existing.nome};
  }
  if(existing||Object.keys(all).some(k=>k.startsWith(AUTH_S_)&&authReadRecord_(all[k])?.key===kh))throw Error("Chiave non valida, scaduta o già utilizzata.");
  const key=authReadRecord_(all[AUTH_K_+kh]);
  if(!key||key.exp<=now||!normalizza_(key.nome))throw Error("Chiave non valida, scaduta o già utilizzata.");
  if(Object.keys(all).filter(k=>k.startsWith(AUTH_S_)&&authReadRecord_(all[k])?.nome===key.nome).length>=AUTH_DEVICES_)throw Error("Limite dispositivi raggiunto.");
  p.setProperty(AUTH_S_+id,JSON.stringify({nome:key.nome,created:now,last:now,key:kh}));
  p.deleteProperty(AUTH_K_+kh);
  return {ok:true,nome:key.nome};
}
function authAdminAction_(d){
  if(d.azione==="auth_admin_list")return authList_();
  if(d.azione==="auth_admin_issue")return authIssue_(d.nome,d.key);
  const p=authProps_(),id=String(d.id||"");
  if(d.azione==="auth_admin_revoke_key"&&authHashId_(id)){p.deleteProperty(AUTH_K_+id);return authList_();}
  if(d.azione==="auth_admin_revoke_session"&&authHashId_(id)){authDeleteSession_(id);return authList_();}
  if(d.azione==="auth_admin_revoke_person"){
    const nome=String(d.nome||"").toUpperCase(),all=p.getProperties();
    for(const k of Object.keys(all)){const r=authReadRecord_(all[k]);if(r?.nome!==nome)continue;if(k.startsWith(AUTH_K_))p.deleteProperty(k);if(k.startsWith(AUTH_S_))authDeleteSession_(k.slice(AUTH_S_.length),all);}
    return authList_();
  }
  throw Error("Azione licenze non valida.");
}
// GET pubblico non restituisce mai dati personali, nemmeno su URL con azione o volontario.
function doGet(e){return risposta_({ok:true,authReady:true});}
// Da chiamare sotto il lock già acquisito in Code.gs, PRIMA di tutti gli altri handler.
function authGate_(d){
  if(!d||typeof d!=="object"||Array.isArray(d))throw Error("Richiesta non valida.");
  const az=String(d.azione||"");
  if(az==="auth_activate")return {reply:authActivate_(d)};
  const hash=authSessionHash_(d.sessionToken),session=authLookupHash_(hash,true);
  if(!session)return {reply:{ok:false,authRequired:true,errore:"Attivazione richiesta o sessione scaduta."}};
  const actor=session.nome;
  delete d.sessionToken;delete d._authSession;
  if(az==="auth_logout"){authDeleteSession_(hash);return {reply:{ok:true}};}
  if(az.startsWith("auth_admin_")){verificaPin_(d.pin);verificaMaster_(d.passwordMaster);return {reply:authAdminAction_(d)};}
  if(az==="auth_read"){
    const route=String(d.route||"state");
    if(route==="state")return {read:{volontario:actor},actor};
    if(route==="calendario_lista")return {read:{azione:route,volontario:actor,mese:String(d.mese||"")},actor};
    if(route==="stampa_sede_pdf")return {read:{azione:route},actor};
    return {reply:{ok:false,errore:"Lettura non autorizzata."}};
  }
  if(az==="profili_personali"){
    const snapshot=profSnapshot_();
    return {reply:{ok:true,profili:snapshot.profili,oggi:snapshot.oggi,nome:actor}};
  }
  // Nessuna fiducia nell'identità fornita dal client. Le azioni admin esistenti conservano PIN/Master.
  if(!az||az==="richiesta_crea"||az.startsWith("calendario_")||az==="ore_incrementa"||az==="ore_imposta")d.volontario=actor;
  if(az==="avviso_crea"||az==="avviso_modifica")d.autore=actor.charAt(0)+actor.slice(1).toLowerCase();
  if(az==="avviso_modifica"||az==="avviso_elimina"){
    const a=leggiAvvisi_(getFoglioAvvisi_()).find(x=>x.id===String(d.id||""));
    if(!a||normalizza_(a.autore)!==actor)throw Error("Puoi modificare o eliminare solo i tuoi avvisi.");
  }
  if(az==="richiesta_elimina"){
    const sh=getFoglioRichieste_(),r=trovaRigaRichiesta_(sh,String(d.id||""));
    if(!r||normalizza_(leggiCella_(sh.getRange(r,3).getValue()))!==actor)throw Error("Puoi eliminare solo le tue richieste.");
  }
  if(az.startsWith("push_"))d._authSession=hash;
  return {actor};
}
// Usare esclusivamente da Push.gs dopo il suo secondo lock.
function authPushGuard_(d){if(!authLookupHash_(d._authSession,false))throw Error("Sessione notifiche non valida.");}
function authPushRecordActive_(record,props,roster,now){return !!record&&authHashId_(record.authSession)&&authValidSession_(authReadRecord_(props[AUTH_S_+record.authSession]),now,roster);}
// Pannello di bootstrap: disponibile agli editor del foglio tramite menu Turni.
function authApriLicenze(){
  const html=HtmlService.createHtmlOutputFromFile("Licenze").setWidth(540).setHeight(570);
  SpreadsheetApp.getUi().showModalDialog(html,"Licenze dispositivi");
}
function authFoglioAzione(d){
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{return authAdminAction_(d||{});}finally{lock.releaseLock();}
}
