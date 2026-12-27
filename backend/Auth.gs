// Auth.gs — installare con le modifiche a Code.gs e Push.gs descritte in AUTH.md.
// Il server non genera segreti con Math.random(): chiavi e token nascono da Web Crypto.
const AUTH_K_="AUTH_KEY_V1_", AUTH_S_="AUTH_SESSION_V1_";
const AUTH_KEY_TTL_=86400000, AUTH_IDLE_=30*86400000, AUTH_DEVICES_=3, AUTH_GUEST_="guest", AUTH_GUEST_LIMIT_=30;
function authProps_(){return PropertiesService.getScriptProperties();}
function authHash_(s){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8)).replace(/=+$/,"");}
function authCode_(v){const raw=String(v||"").toUpperCase().replace(/[\s-]/g,"");return raw.length===26&&raw.startsWith("MS")?raw.slice(2):raw;}
function authValidCode_(v){return /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{24}$/.test(v);}
function authHashId_(v){return /^[A-Za-z0-9_-]{43}$/.test(String(v||""));}
function authReadRecord_(raw){if(!raw)return null;try{return JSON.parse(raw);}catch(e){return null;}}
function authSupervisor_(r){return !!r&&r.role==="supervisor"&&r.nome==="supervisor";}
function authGuest_(r){return !!r&&r.role==="guest"&&r.nome===AUTH_GUEST_;}
function authRecordRole_(r){return authSupervisor_(r)?"supervisor":authGuest_(r)?"guest":"member";}
function authModerators_(){const raw=authProps_().getProperty("AUTH_MODERATORS_V1");const list=authReadRecord_(raw);return Array.isArray(list)?list.filter(n=>n!=="PARISI"&&ccConfig_().volontari.includes(n)):[];}
function authRole_(nome){return nome===AUTH_GUEST_?"guest":nome==="PARISI"?"admin":authModerators_().includes(nome)?"moderator":"member";}
function authRequireRole_(d,allowed){const role=d._authRole;if(!allowed.includes(role))throw Error("Operazione non autorizzata per il tuo ruolo.");}
function authRoleSet_(d){const nome=normalizza_(d.nome);if(!nome||nome==="PARISI"||!["member","moderator"].includes(d.role))throw Error("Ruolo o volontario non valido.");const list=new Set(authModerators_());if(d.role==="moderator")list.add(nome);else list.delete(nome);authProps_().setProperty("AUTH_MODERATORS_V1",JSON.stringify([...list]));ccLog_("auth_admin_role",nome+" · "+d.role);return authList_();}
function authIdentityValid_(r,roster){return !!r&&(authGuest_(r)||authSupervisor_(r)||((!r.role||r.role==="member")&&r.nome!==AUTH_GUEST_&&roster.includes(r.nome)));}
function authValidSession_(r,now,roster){return authIdentityValid_(r,roster)&&Number.isFinite(r.last)&&r.last<=now&&now-r.last<AUTH_IDLE_;}
function authSessionHash_(token){return typeof token==="string"&&/^[a-f0-9]{64}$/.test(token)?authHash_(token):"";}
function authLookupHash_(id, touch){
  if(!authHashId_(id))return null;
  const p=authProps_(),r=authReadRecord_(p.getProperty(AUTH_S_+id)),now=Date.now();
  // A clock discrepancy must not turn a temporary denial into a device revocation.
  if(r&&Number.isFinite(r.last)&&r.last>now)throw Error("Verifica temporaneamente non disponibile. Riprova.");
  if(!authValidSession_(r,now,ccConfig_().volontari))return null;
  // Max una scrittura/ora per dispositivo durante il polling; nessuna cache di autorizzazione.
  if(touch&&now-r.last>=3600000){r.last=now;p.setProperty(AUTH_S_+id,JSON.stringify(r));}
  return r;
}
function authDeleteSession_(id,props){
  const p=authProps_(),all=props||p.getProperties(),r=authReadRecord_(all[AUTH_S_+id]);
  if(r&&authHashId_(r.key))p.deleteProperty(AUTH_K_+r.key);
  p.deleteProperty(AUTH_S_+id);
  siriRemoveSession_(id);
  for(const k of Object.keys(all)){if(k.startsWith("PUSH_DEVICE_")&&authReadRecord_(all[k])?.authSession===id)p.deleteProperty(k);}
}
function authPrune_(){
  const p=authProps_(),all=p.getProperties(),now=Date.now(),roster=ccConfig_().volontari;
  for(const k of Object.keys(all)){
    const r=authReadRecord_(all[k]);
    if(k.startsWith(AUTH_K_)&&(!authIdentityValid_(r,roster)||r.exp<=now||r.used))p.deleteProperty(k);
    if(k.startsWith(AUTH_S_)&&!(r&&Number.isFinite(r.last)&&r.last>now)&&!authValidSession_(r,now,roster))authDeleteSession_(k.slice(AUTH_S_.length),all);
  }
  return p.getProperties();
}
function authList_(){
  const all=authPrune_(),keys=[],sessions=[];
  for(const k of Object.keys(all)){
    const r=authReadRecord_(all[k]);if(!r)continue;
    if(k.startsWith(AUTH_K_))keys.push({id:k.slice(AUTH_K_.length),nome:r.nome,role:authRecordRole_(r),created:r.created,exp:r.exp});
    if(k.startsWith(AUTH_S_))sessions.push({id:k.slice(AUTH_S_.length),nome:r.nome,role:authRecordRole_(r),created:r.created,last:r.last});
  }
  return {ok:true,volontari:ccConfig_().volontari,guestEnabled:true,supervisorEnabled:true,keys,sessions,roles:Object.fromEntries(ccConfig_().volontari.map(n=>[n,authRole_(n)]))};
}
function authIssue_(nome,code){
  const supervisor=nome==="supervisor",guest=nome===AUTH_GUEST_||supervisor;nome=supervisor?"supervisor":guest?AUTH_GUEST_:normalizza_(nome);code=authCode_(code);
  if(!nome||!authValidCode_(code))throw Error("Volontario o chiave non validi.");
  const p=authProps_(),all=authPrune_(),id=authHash_(code),now=Date.now();
  if(all[AUTH_K_+id]||Object.keys(all).some(k=>k.startsWith(AUTH_S_)&&authReadRecord_(all[k])?.key===id))throw Error("Genera una nuova chiave.");
  const pending=Object.keys(all).filter(k=>k.startsWith(AUTH_K_)&&authReadRecord_(all[k])?.nome===nome).length;
  const devices=Object.keys(all).filter(k=>k.startsWith(AUTH_S_)&&authReadRecord_(all[k])?.nome===nome).length;
  if(pending+devices>=(guest?AUTH_GUEST_LIMIT_:AUTH_DEVICES_))throw Error(guest?"Limite licenze ospite raggiunto. Revoca una voce.":"Limite di tre dispositivi/chiavi pendenti. Revoca una voce prima di procedere.");
  p.setProperty(AUTH_K_+id,JSON.stringify({nome,role:supervisor?"supervisor":guest?"guest":"member",created:now,exp:now+AUTH_KEY_TTL_}));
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
    p.deleteProperty(AUTH_K_+kh);return {ok:true,nome:existing.nome,role:authRecordRole_(existing)};
  }
  if(existing||Object.keys(all).some(k=>k.startsWith(AUTH_S_)&&authReadRecord_(all[k])?.key===kh))throw Error("Chiave non valida, scaduta o già utilizzata.");
  const key=authReadRecord_(all[AUTH_K_+kh]);
  if(!key||key.exp<=now||!authIdentityValid_(key,ccConfig_().volontari))throw Error("Chiave non valida, scaduta o già utilizzata.");
  if(Object.keys(all).filter(k=>k.startsWith(AUTH_S_)&&authReadRecord_(all[k])?.nome===key.nome).length>=((authGuest_(key)||authSupervisor_(key))?AUTH_GUEST_LIMIT_:AUTH_DEVICES_))throw Error("Limite dispositivi raggiunto.");
  p.setProperty(AUTH_S_+id,JSON.stringify({nome:key.nome,role:authRecordRole_(key),created:now,last:now,key:kh}));
  p.deleteProperty(AUTH_K_+kh);
  return {ok:true,nome:key.nome,role:authRecordRole_(key)};
}
function authAdminAction_(d){
  if(d.azione==="auth_admin_list")return authList_();
  if(d.azione==="auth_admin_role")return authRoleSet_(d);
  if(d.azione==="auth_admin_issue")return authIssue_(d.nome,d.key);
  const p=authProps_(),id=String(d.id||"");
  if(d.azione==="auth_admin_revoke_key"&&authHashId_(id)){p.deleteProperty(AUTH_K_+id);return authList_();}
  if(d.azione==="auth_admin_revoke_session"&&authHashId_(id)){authDeleteSession_(id);return authList_();}
  if(d.azione==="auth_admin_revoke_person"){
    const nome=d.nome==="supervisor"?"supervisor":d.nome===AUTH_GUEST_?AUTH_GUEST_:String(d.nome||"").toUpperCase(),all=p.getProperties();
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
  delete d.sessionToken;delete d._authSession;delete d._authRole;
  const role=authSupervisor_(session)?"supervisor":authRole_(actor);d._authRole=role;
  perfAuthorize_(d);
  if(!["auth_read","profili_personali","profili_read","cc_read","notify_read","mance_read","recupero_read","registro_read","registro_import","registro_firma_supervisore","push_status","auth_admin_list","admin_accesso"].includes(az))perfStateInvalidate_(az);
  if(az==="auth_logout"){authDeleteSession_(hash);return {reply:{ok:true}};}
  if(az==="registro_firma_supervisore"){authRequireRole_(d,["supervisor"]);return {reply:registroFirmaSupervisore_(d,actor)};}
  if(authSupervisor_(session)){
    if(az==="push_radio_join"){d._authSession=hash;return {actor};}
    if(az==="auth_read"){const route=String(d.route||"state");if(route==="state")return {read:{volontario:actor},supervisorRead:true,actor,role};if(route==="calendario_lista")return {read:{azione:route,volontario:actor,mese:String(d.mese||"")},actor,role};if(route==="stampa_sede_pdf")return {read:{azione:route},actor,role};}
    if(az==="profili_personali"){const snapshot=perfMeasure_("profiles",profPersonalCached_);return {reply:{ok:true,profili:snapshot.profili,oggi:snapshot.oggi,nome:actor}};}
    return {reply:{ok:false,errore:"Accesso supervisore: operazione non consentita."}};
  }
  if(authGuest_(session)){
    if(az==="auth_read"&&String(d.route||"state")==="state")return {guestRead:true,actor:AUTH_GUEST_};
    return {reply:{ok:false,errore:"Operazione non disponibile per gli ospiti."}};
  }
  if(az==="avatar_frame_save")return {reply:avatarFrameSave_(d,actor)};
  if(az==="avatar_save")return {reply:avatarSave_(d,actor)};
  if(az==="turno_orario")return {reply:turnoOrarioAttivo_(d,actor)};
  if(["registro_read","registro_save","registro_import"].includes(az)){authRequireRole_(d,["admin"]);return {reply:registroAzione_(d,actor)};}
  if(az==="recupero_read"||az==="recupero_save")return {reply:recuperoAzione_(d,actor)};
  if(az==="mance_read"||az==="mance_save")return {reply:manceAzione_(d,actor)};
  if(["notify_read","notify_send","richiesta_rifiuta"].includes(az))authRequireRole_(d,["admin","moderator"]);
  if(az.startsWith("auth_admin_")){authRequireRole_(d,["admin"]);return {reply:authAdminAction_(d)};}
  if(az.startsWith("cc_")||az.startsWith("profili_")&&az!=="profili_personali"||["admin_accesso","admin_settimana","turni_blocca","turni_sblocca","ore_reset","prenotazioni_apri"].includes(az))authRequireRole_(d,["admin"]);
  if(az.startsWith("servizio_")||["richiesta_gestisci","richiesta_scambia"].includes(az))authRequireRole_(d,["admin","moderator"]);
  if(az==="auth_read"){
    const route=String(d.route||"state");
    if(route==="state")return {read:{volontario:actor},actor,role,sessionHash:hash};
    if(route==="calendario_lista")return {read:{azione:route,volontario:actor,mese:String(d.mese||"")},actor};
    if(route==="stampa_sede_pdf")return {read:{azione:route},actor};
    return {reply:{ok:false,errore:"Lettura non autorizzata."}};
  }
  if(az==="profili_personali"){
    const snapshot=perfMeasure_("profiles",profPersonalCached_);
    return {reply:{ok:true,profili:snapshot.profili,oggi:snapshot.oggi,nome:actor}};
  }
  // Nessuna fiducia nell'identità fornita dal client. Le azioni admin esistenti conservano PIN/Master.
  if(!az||az==="richiesta_crea"||az.startsWith("calendario_")||az==="ore_incrementa"||az==="ore_imposta")d.volontario=actor;
  if(az==="avviso_crea"||az==="avviso_modifica")d.autore=actor.charAt(0)+actor.slice(1).toLowerCase();
  if(az==="avviso_modifica"||az==="avviso_elimina"){
    const sh=getFoglioAvvisi_(),row=trovaRigaAvviso_(sh,String(d.id||""));
    if(!row||normalizza_(leggiCella_(sh.getRange(row,3).getValue()))!==actor)throw Error("Puoi modificare o eliminare solo i tuoi avvisi.");
  }
  if(az==="richiesta_elimina"){
    const sh=getFoglioRichieste_(),r=trovaRigaRichiesta_(sh,String(d.id||""));
    if(!r||normalizza_(leggiCella_(sh.getRange(r,3).getValue()))!==actor)throw Error("Puoi eliminare solo le tue richieste.");
  }
  if(az.startsWith("push_"))d._authSession=hash;
  return {actor};
}
// Usare esclusivamente da Push.gs dopo il suo secondo lock.
function authPushGuard_(d){const r=authLookupHash_(d._authSession,false);if(!r||authGuest_(r)||authSupervisor_(r))throw Error("Sessione notifiche non valida.");}
function authPushRecordActive_(record,props,roster,now){const r=record&&authReadRecord_(props[AUTH_S_+record.authSession]);return !!record&&authHashId_(record.authSession)&&!authGuest_(r)&&!authSupervisor_(r)&&authValidSession_(r,now,roster);}
// Pannello di bootstrap: disponibile agli editor del foglio tramite menu Turni.
function authApriLicenze(){
  const html=HtmlService.createHtmlOutputFromFile("Licenze").setWidth(540).setHeight(570);
  SpreadsheetApp.getUi().showModalDialog(html,"Licenze dispositivi");
}
function authFoglioAzione(d){
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{return authAdminAction_(d||{});}finally{lock.releaseLock();}
}

// Allowlist only; never return the underlying member payload verbatim.
function authGuestState_(out){
  if(!out||out.ok!==true)return {ok:false,errore:"Impossibile caricare i turni."};
  // Guests receive only Monday's read-only preview on Sunday, not the booking state.
  const next=out.prenotazioni,today=Utilities.formatDate(new Date(),"Europe/Rome","yyyy-MM-dd");
  const tomorrow=new Date(today+"T12:00:00Z");tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
  const nextDate=tomorrow.toISOString().slice(0,10);
  let sundayPreview=null;
  if(tomorrow.getUTCDay()===1&&next?.settimana===nextDate&&next.slot){
    sundayPreview={settimana:nextDate,slot:{"0-M":next.slot["0-M"]||[],"0-P":next.slot["0-P"]||[]},orari:{"0-M":next.orari?.["0-M"]||{},"0-P":next.orari?.["0-P"]||{}},disponibilita:{festivi:(next.disponibilita?.festivi||[]).filter(d=>d===0),assenze:{0:Object.fromEntries(Object.keys(next.disponibilita?.assenze?.[0]||{}).map(n=>[n,"Assente"]))}}};
  }
  return {ok:true,sundayPreview,authNome:AUTH_GUEST_,authRole:"guest",versione:out.versione,settimana:out.settimana,capacita:out.capacita,nonDisponibili:out.nonDisponibili,disponibilitaProtocol:out.disponibilitaProtocol,disponibilita:{festivi:out.disponibilita?.festivi||[],assenze:Object.fromEntries(Object.entries(out.disponibilita?.assenze||{}).map(([d,a])=>[d,Object.fromEntries(Object.keys(a).map(n=>[n,"Assente"]))]))},slot:out.slot,orari:out.orari||{},avatars:out.avatars||{},avatarFrames:out.avatarFrames||{},bloccati:!!out.bloccati,volontari:Array.isArray(out.volontari)?out.volontari.map(v=>({nome:v.nome})):[],servizi:Array.isArray(out.servizi)?out.servizi.map(v=>({id:v.id,data:v.data,ora:v.ora,volontari:v.volontari})):[],miei:[],oreAbilitate:false,pushAbilitate:false};
}
