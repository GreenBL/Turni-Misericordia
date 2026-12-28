
"use strict";
// ================= CONFIGURAZIONE =================
const URL_SCRIPT = "https://script.google.com/macros/s/AKfycbwVHZPAAeVCNfInfLYgGzEf0-zmQDCssTAPpu5ufv80CAoQsyQ-xp7nwH0ZSwYPd9jQ/exec";
const GIORNI = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
let ORE_ABILITATE = false; // true per riattivare la sezione Ore
let TAB_ATTIVE = ORE_ABILITATE ? ["turni", "avvisi", "calendario", "ore"] : ["turni", "avvisi", "calendario"];
const POLL_MS = 60000; // intervallo minimo tra sincronizzazioni automatiche
// Capienza, volontari e turni non disponibili si impostano in Code.gs
// ==================================================

const DEMO = URL_SCRIPT.startsWith("INCOLLA");
const $ = (id) => document.getElementById(id);
const ID_KEY="turni-identita", AUTH_TOKEN_KEY="turni-auth-session", AUTH_PROTOCOL_KEY="turni-auth-protocol";
let rolesReady=false,authRole="member",anonymousNotices=false;
const roleAdmin=()=>rolesReady&&authRole==="admin";
const roleStaff=()=>rolesReady&&["admin","moderator"].includes(authRole);
const AUTH_PENDING_KEY="turni-auth-pending-v1";
let authMode="pending",authToken="",authPinned=false,authPendingToken="",authActivating=false,authEnding=false,authCheckFlight=null;

/* Device credential redundancy. Same token, same server-side validation.
   Never store roster, state snapshots, or activation codes in this database. */
const AUTH_DB="turni-device-credential-v1",AUTH_STORE="credentials",AUTH_RECORD="session",AUTH_TOMBSTONE="turni-auth-revoked-v1";
let authStorageReadFailed=false,authStorageStatus="Non verificato",authStorageEvent="Avvio",authBackupQueue=Promise.resolve(),authPersistRequested=false;
let authRecoveryWait=false,authRecoveryFlight=null,authStartFlight=null,authRecoveryTimer=0,authRecoveryAuto=0;
const authRecoveryLog=[];
function authLog(message){authRecoveryLog.push(new Date().toISOString()+" · "+message);if(authRecoveryLog.length>20)authRecoveryLog.shift();}
function authDiagnostics(){return ["Archivio licenza: "+authStorageStatus,"Evento accesso: "+authStorageEvent,"Protocollo: "+authMode,"Token presente: "+(authTokenValid(authToken)?"sì":"no"),...authRecoveryLog].join("\n");}
function authTokenValid(t){return typeof t==="string"&&/^[a-f0-9]{64}$/.test(t);}
function authDbOperation(mode,operation,timeout=6500){
  return new Promise((resolve,reject)=>{
    let db=null,tx=null,done=false;
    const finish=(ok,value)=>{if(done)return;done=true;clearTimeout(timer);if(db)db.close();ok?resolve(value):reject(value);};
    const timer=setTimeout(()=>{try{tx?.abort();}catch(e){}finish(false,Error("Archivio locale non disponibile"));},timeout);
    try{
      const req=indexedDB.open(AUTH_DB,1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(AUTH_STORE))req.result.createObjectStore(AUTH_STORE);};
      req.onerror=()=>finish(false,Error("Accesso IndexedDB non riuscito"));
      req.onblocked=()=>finish(false,Error("Archivio locale occupato"));
      req.onsuccess=()=>{
        if(done){req.result.close();return;}
        db=req.result;
        try{
          tx=db.transaction(AUTH_STORE,mode);const r=operation(tx.objectStore(AUTH_STORE));
          tx.oncomplete=()=>finish(true,r.result);
          tx.onabort=tx.onerror=()=>finish(false,Error("Transazione locale non riuscita"));
        }catch(e){finish(false,e);}
      };
    }catch(e){finish(false,e);}
  });
}
function authBackupWrite(token){
  if(!authTokenValid(token))return Promise.resolve(false);
  const task=async()=>{
    if(authEnding||authToken!==token||authSuperseded(token))return false;
    try{await authDbOperation("readwrite",s=>s.put({token,protocol:1},AUTH_RECORD));authStorageStatus="Backup IndexedDB disponibile";return true;}
    catch(e){authStorageStatus="Backup IndexedDB non disponibile";return false;}
  };
  authBackupQueue=authBackupQueue.then(task,task);return authBackupQueue;
}
function authBackupClear(){
  const task=async()=>{try{
    await authDbOperation("readwrite",store=>{
      const read=store.get(AUTH_RECORD);
      read.onsuccess=()=>{
        const local=authLocalRead();
        if(!local.ok||local.revoked||!local.token||local.token!==read.result?.token)store.delete(AUTH_RECORD);
      };
      return read;
    });
    authStorageStatus="Backup rimosso";return true;}catch(e){authStorageStatus="Backup non cancellabile; verifica server obbligatoria";return false;}};
  authBackupQueue=authBackupQueue.then(task,task);return authBackupQueue;
}
function authPersistRequest(){
  if(authPersistRequested)return;authPersistRequested=true;
  try{if(navigator.storage?.persist)navigator.storage.persist().then(ok=>{authStorageStatus+=(ok?" · Persistente":" · Persistenza non concessa");}).catch(()=>{});}catch(e){}
}
function authLocalRead(){
  try{
    const token=localStorage.getItem(AUTH_TOKEN_KEY)||"",pinned=localStorage.getItem(AUTH_PROTOCOL_KEY)==="1",revoked=localStorage.getItem(AUTH_TOMBSTONE)==="1";
    authStorageReadFailed=false;authPinned=authPinned||pinned;
    return {ok:true,token:authTokenValid(token)?token:"",revoked};
  }catch(e){authStorageReadFailed=true;return {ok:false,token:"",revoked:false};}
}
// An older tab must never overwrite or erase a newer activation.
function authSuperseded(token){
  const local=authLocalRead();
  return local.ok&&(local.revoked||!!local.token&&local.token!==token);
}
function authReloadChanged(){
  authEnding=true;
  clearTimeout(authRecoveryTimer);
  location.replace(location.href.split("#")[0]);
}
async function authRestoreBackup(){
  if(authEnding)return false;
  if(authTokenValid(authToken)){authStorageEvent="Token locale disponibile";return true;}
  if(authRecoveryFlight)return authRecoveryFlight;
  const task=(async()=>{
    let cleanEmpty=0;
    authStorageStatus="Verifica archivi locali in corso";
    for(let i=0;i<3;i++){
      if(authEnding)return false;
      const local=authLocalRead();
      if(local.ok&&!local.revoked&&local.token){authToken=local.token;authPinned=true;authStorageEvent="Token locale riletto";authLog("LocalStorage: recuperato");return true;}
      if(local.ok&&local.revoked){authStorageEvent="Disattivazione precedente confermata";authLog("Marcatore disattivazione presente");return true;}
      authStorageEvent="Ripristino credenziali · tentativo "+(i+1)+"/3";
      authScreen("boot","Ripristino della licenza in corso ("+(i+1)+"/3)…",true);
      splashPhase("auth","Ripristino sessione…");
      let record,dbOK=false;
      try{record=await authDbOperation("readonly",store=>store.get(AUTH_RECORD),[3000,5000,8000][i]);dbOK=true;authLog("IndexedDB: "+(record?"record presente":"vuoto"));}
      catch(e){authStorageStatus="Lettura IndexedDB non riuscita";authLog("IndexedDB: "+e.message);}
      if(authEnding)return false;
      const check=authLocalRead();
      if(check.ok&&check.revoked){authStorageEvent="Disattivazione precedente confermata";return true;}
      if(check.ok&&check.token){authToken=check.token;authPinned=true;authStorageEvent="Token locale riletto";authLog("LocalStorage: recuperato dopo IndexedDB");return true;}
      if(dbOK&&record?.protocol===1&&authTokenValid(record.token)){
        authToken=record.token;authPinned=true;
        if(check.ok)try{localStorage.setItem(AUTH_TOKEN_KEY,authToken);localStorage.setItem(AUTH_PROTOCOL_KEY,"1");}catch(e){authLog("LocalStorage: scrittura non riuscita");}
        authStorageStatus="Token recuperato da IndexedDB";authStorageEvent="Recupero automatico";authLog("Backup ripristinato; verifica server obbligatoria");return true;
      }
      if(local.ok&&check.ok&&dbOK&&!record){cleanEmpty++;}else{cleanEmpty=0;}
      // A new installation can proceed after two independent successful empty reads.
      if(cleanEmpty>=2&&(!authPinned&&!localIdentity||authPendingToken)){authStorageStatus="Archivi locali vuoti";authStorageEvent="Nessuna licenza locale rilevata";return true;}
      if(i<2)await new Promise(resolve=>setTimeout(resolve,i===0?350:900));
    }
    authStorageEvent="Recupero non conclusivo";
    if(cleanEmpty===3){authStorageStatus="Archivi vuoti su dispositivo già noto";authLog("Licenza locale non trovata; nessuna cancellazione eseguita");}
    else {authStorageStatus="Archivio non verificabile";authLog("Archivio non verificabile; attivazione automatica bloccata");}
    return false;
  })();
  authRecoveryFlight=task;
  try{return await task;}finally{if(authRecoveryFlight===task)authRecoveryFlight=null;}
}
const authInitial=authLocalRead();if(authInitial.ok&&!authInitial.revoked)authToken=authInitial.token;
try{authPendingToken=localStorage.getItem(AUTH_PENDING_KEY)||"";}catch(e){}
if(!/^[a-f0-9]{64}$/.test(authPendingToken))authPendingToken="";
let localIdentity="";
try{localIdentity=localStorage.getItem(ID_KEY)||"";}catch(e){}
const supervisore=()=>authMode==="secure"&&localIdentity==="supervisor";
const ospite=()=>localIdentity==="guest"||localIdentity==="supervisor";
const senzaIdentita=()=>!localIdentity;
function syncIdentity(){document.documentElement.dataset.identity=ospite()?"guest":senzaIdentita()?"unset":"member";const name=supervisore()?"Supervisore":ospite()?"Ospite":localIdentity?localIdentity.charAt(0)+localIdentity.slice(1).toLowerCase():"Profilo";for(const id of ["header-profile","min-profile"]){$(id).querySelector(".profile-name").textContent=name;$(id).setAttribute("aria-label",name+", apri profilo");$(id).querySelector(".id-avatar").textContent=ospite()?"–":name[0];}careerThemeApply();careerPaintOwnAvatar();}
let identityChoice="";
const identityLoadingHTML=$("identity-names").innerHTML;
function identityLoading(){const box=$("identity-names");box.setAttribute("aria-busy","true");box.innerHTML=identityLoadingHTML;identityChoice="";$("identity-continue").disabled=true;$("identity-continue").textContent="Continua";$("identity-status").textContent="Puoi consultare i turni anche come ospite.";}
function renderIdentityNames(names){
  const box=$("identity-names");box.setAttribute("aria-busy","false");box.replaceChildren();identityChoice="";
  if(!names.length){const empty=document.createElement("p");empty.className="id-empty";empty.textContent="Nessun profilo disponibile.";box.append(empty);}
  $("identity-continue").disabled=true;$("identity-continue").textContent="Continua";
  names.forEach(n=>{const b=document.createElement("button");b.type="button";b.className="id-choice";b.setAttribute("aria-pressed","false");const a=document.createElement("span");a.className="id-avatar";a.textContent=n[0];const label=document.createElement("span");label.textContent=titolo(n);b.append(a,label);b.onclick=()=>{identityChoice=n;box.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));$("identity-continue").disabled=false;$("identity-continue").textContent="Continua come "+titolo(n);};box.append(b);});
}
async function changeIdentity(value){
  if(S.invio||S.caricando||S.salvando||ccBusy||pinInCorso){toast("Completa prima l’operazione in corso.","err");return;}
  if(sporco()&&!await nativeConfirm("Le modifiche non inviate andranno perse.",{title:"Scartare le modifiche?",danger:true,ok:"Scarta"}))return;
  if(authMode==="secure"){if(!value)await authLogout();return;}
  try{if(value)localStorage.setItem(ID_KEY,value);else localStorage.removeItem(ID_KEY);}catch(e){toast("Impossibile salvare la scelta sul dispositivo.","err");return;}
  S.sel=new Set(S.saved);
  const url=new URL(location.href);url.hash="";location.replace(url.href);
}
function apriProfilo(directRecovery=false){
  $("profile-avatar").textContent=ospite()?"–":localIdentity[0]||"?";$("profile-avatar").dataset.careerFrame="";$("profile-avatar").title="";
  $("profile-name").textContent=supervisore()?"Supervisore":ospite()?"Ospite":titolo(localIdentity);
  $("profile-description").textContent=supervisore()?"Supervisione · Turni in sola lettura":ospite()?(authMode==="secure"?"Ospite autorizzato · Sola lettura":"Consultazione · Sola lettura"):(roleAdmin()?"Admin · Volontario":roleStaff()?"Moderator · Volontario":"Volontario del Servizio Civile");
  $("profile-change").textContent=ospite()?"Accedi come volontario":"Cambia volontario";
  $("profile-logout").hidden=ospite()&&authMode!=="secure";
  $("profile-change").hidden=authMode==="secure";$("profile-logout").textContent=authMode==="secure"?"Disattiva dispositivo":"Esci dal profilo";
  const panel=$("profile-panel");
  if(panel.classList.contains("aperta"))return;
  profileTrail.length=0;profileReturnFocus=document.activeElement;profilePreviousOverflow=document.body.style.overflow;
  profMemberPage="home";panel.classList.remove("prof-subview");$("profile-title").textContent=ospite()?"Profilo ospite":"Il tuo profilo";
  panel.classList.add("aperta");panel.setAttribute("aria-hidden","false");
  document.body.style.overflow="hidden";$("app").inert=true;$("fab").inert=true;$("minimal-view").inert=true;
  $("profile-sheet").scrollTop=0;
  if(directRecovery==="register"&&roleAdmin())registroOpen.enter(true);else if(directRecovery===true)tipsOpen(true,true);else profMenuOpen();
  profileAnimate("profile-enter");$("profile-back").focus({preventScroll:true});
}
let profileAfterClose=null;
let profileReturnFocus=null,profilePreviousOverflow="",profileMotionTimer=0,profileClosing=false;
const profileMotionClasses=["profile-enter","profile-forward","profile-backward","profile-tab-forward","profile-tab-backward","profile-exit"];
function profileAnimate(cls){
  const duration=motionMs(cls==="profile-enter"?"screen":cls==="profile-exit"?"exit":cls==="profile-backward"?"back":cls.startsWith("profile-tab")?"normal":"nav")+32;
  const panel=$("profile-panel");clearTimeout(profileMotionTimer);panel.classList.remove(...profileMotionClasses);
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  void panel.offsetWidth;panel.classList.add(cls);
  profileMotionTimer=setTimeout(()=>panel.classList.remove(cls),duration);
}
function chiudiProfilo(){
  const panel=$("profile-panel");if(!panel.classList.contains("aperta")||profileClosing)return;
  profileClosing=true;profMemberEpoch++;
  const finish=()=>{
    clearTimeout(profileMotionTimer);panel.classList.remove("aperta","prof-subview",...profileMotionClasses);
    document.body.style.overflow=profilePreviousOverflow;$("app").inert=false;$("fab").inert=false;$("minimal-view").inert=false;
    if(profileReturnFocus?.isConnected)profileReturnFocus.focus({preventScroll:true});
    const next=profileAfterClose;profileAfterClose=null;if(next)queueMicrotask(next);
    panel.setAttribute("aria-hidden","true");profileReturnFocus=null;profileClosing=false;
  };
  if(matchMedia("(prefers-reduced-motion: reduce)").matches){finish();return;}
  profileAnimate("profile-exit");motionAfter("exit",finish);
}


const SVG_SOLE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const SVG_TRAMONTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 18a5 5 0 0 0-10 0"/><path d="M12 9V4M4.2 11.2l1.4 1.4M19.8 11.2l-1.4 1.4M2 18h20M8 22h8"/></svg>';
const SVG_TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';

const S = {
  pronto: false,      // primo stato ricevuto dal server
  caricando: false,   // sto caricando i dati del volontario
  invio: false,       // sto inviando
  seq: 0,             // scarta risposte vecchie
  volontario: null,   // cognome in maiuscolo
  volontari: [],      // [{nome, inviato}]
  cap: 2,
  nonDisp: [],
  slot: {},           // "0-M" -> [nomi]
  servizi: [],
  eventiSettimana: [],
  serviziDisponibili: false,
  pushDisponibili: false,
  saved: new Set(),   // turni già salvati sul foglio
  sel: new Set(),     // selezione corrente
  settimana: "",      // lunedì del programma attivo, dal server
  tab: "turni",       // sezione aperta: turni | avvisi
  avvisi: null,       // lista avvisi (null = non ancora caricata)
  avvisiFirma: "",    // per accorgersi se la lista è cambiata
  idRend: new Set(),  // avvisi già disegnati (per animare solo i nuovi)
  disegnati: false,
  propri: new Set(),  // avvisi scritti da me in questa sessione
  visteFino: 0,       // data oltre la quale un avviso è "nuovo"
  confermaId: null,   // avviso con il cestino in attesa di conferma
  modificaId: null,   // avviso in modifica nel cassetto
  salvando: false,
  errore: false,      // caricamento iniziale fallito
  bloccati: false,    // turni bloccati con il PIN
  bloccoQuando: "",   // da quando
  richieste: null,    // richieste di variazione (null = non ancora caricate)
  richiesteFirma: "",
  confermaRichId: null
};

// ---------- utilità ----------
const dataISO = (d) => d.toISOString().slice(0, 10);
const giornoRoma = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function spostaData(iso, giorni) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + giorni);
  return dataISO(d);
}
function lunediDi(iso) {
  const d = new Date(iso + "T12:00:00Z");
  return spostaData(iso, -((d.getUTCDay() + 6) % 7));
}
function settimanaValida(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return false;
  const d = new Date(iso + "T12:00:00Z");
  return Number.isFinite(d.getTime()) && dataISO(d) === iso && d.getUTCDay() === 1;
}
const dataIT = (iso) => iso.split("-").reverse().join("/");
function periodoBreve(iso){
  if(!settimanaValida(iso))return "Settimana non impostata";
  const end=spostaData(iso,6);
  const format=(date,year)=>new Intl.DateTimeFormat("it-IT",{day:"numeric",month:"short",year:year?"numeric":undefined,timeZone:"UTC"}).format(new Date(date+"T12:00Z"));
  return format(iso,iso.slice(0,4)!==end.slice(0,4))+" – "+format(end,true);
}
const periodoSettimana = (iso) => settimanaValida(iso) ? dataIT(iso) + " – " + dataIT(spostaData(iso, 6)) : "Settimana non impostata";
function dayCalendarIcon(data,d){
  const today=giornoRoma(),state=!data?"normal":data<today?"past":data===today?"today":data===spostaData(today,1)?"tomorrow":"normal";
  const service=d>=0&&serviziGiorno(d).length>0,number=data?String(Number(data.slice(-2))):"";
  return '<span class="day-calendar" data-day-state="'+state+'"'+(service?' data-service="true" role="img" aria-label="Servizi presenti"':' aria-hidden="true"')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M7.5 3v4m9-4v4M3.5 10h17"/>'+(number?'<text x="12" y="17.5" text-anchor="middle" fill="currentColor" stroke="none" font-size="8" font-weight="800" font-family="system-ui,sans-serif">'+number+'</text>':'<path d="M9 15h6"/>')+'</svg>'+(service?'<span class="day-service-dot"></span>':'')+'</span>';
}
const nativeHTMLCache=new WeakMap();
function giornoPassato(d) { return Number.isInteger(d) && d>=0 && d<=6 && !!S.settimana && spostaData(S.settimana,d)<giornoRoma(); }
function normalizzaServizi(lista) {
  return lista.filter(x=>x&&typeof x.id==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x.data)&&x.data>=giornoRoma()&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x.ora)&&Array.isArray(x.volontari)).map(x=>({id:x.id,data:x.data,ora:x.ora,volontari:[...new Set(x.volontari.filter(n=>typeof n==="string"))]})).sort((a,b)=>(a.data+a.ora).localeCompare(b.data+b.ora));
}
function serviziGiorno(d,week=S.settimana) { if(!settimanaValida(week)||!Number.isInteger(d)||d<0||d>6)return [];const date=spostaData(week,d);return date>=giornoRoma()?S.servizi.filter(x=>x.data===date):[]; }
function srvWeeks(){return settimanaValida(S.settimana)?[S.settimana,spostaData(S.settimana,7)]:[];}
function srvDateValid(week,d){return srvWeeks().includes(week)&&Number.isInteger(d)&&d>=0&&d<=6&&spostaData(week,d)>=giornoRoma();}
function partecipaServizio(n,d) { return serviziGiorno(d).some(x=>x.volontari.includes(n)); }
const srvIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17V6a1 1 0 0 1 1-1h11v12M15 9h3l3 4v4h-2M3 17h2m4 0h6M8 8v5m-2.5-2.5h5"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>';
const srvMark='<span class="srv-mark" role="img" aria-label="Partecipa a un servizio">'+srvIcon+'</span>';
// Preserve disclosure state for the active week, across all views and polling.
const serviceExpanded=new Set();
let serviceExpandedWeek="";
function serviceSyncWeek(){if(serviceExpandedWeek!==S.settimana){serviceExpandedWeek=S.settimana;serviceExpanded.clear();}}
function sharedAvatarFor(n){
  const key=String(n||"").trim().toUpperCase(),own=key===String(localIdentity||"").toUpperCase();
  const id=(own?careerPrefs().avatar:null)||S.avatars?.[key]||"initial";
  return monogramFrom(id)||careerAvatars.find(a=>a.id===id)||(!careerAvatarLoaded?CAREER_AVATAR_FALLBACK.find(a=>a.id===id):null)||careerAvatars[0];
}
function sharedFrameFor(n){
  const key=String(n||"").trim().toUpperCase();
  const own=key===String(localIdentity||"").toUpperCase();
  const prefs=own?careerPrefs():{};
  const selected=own?(prefs.frame??S.avatarFrames?.[key]):S.avatarFrames?.[key];
  const r=CAREER_REWARDS.find(r=>r.key===selected&&r.frame);
  if(!r)return "";
  if(own&&profMemberCache){const p=profMemberCache.profili.find(p=>p.nome===localIdentity);if(p&&!careerStats(p).rewards.some(x=>x.key===r.key&&x.unlocked))return "";}
  return r.frame;
}
function sharedAvatarHTML(n){
  const a=sharedAvatarFor(n),letter=esc(a?.letters||String(n||"?")[0]);
  if(a?.letters)return '<span class="shift-avatar" aria-hidden="true" data-career-frame="'+esc(sharedFrameFor(n))+'" data-mono="'+a.letters.length+'" style="--mono-bg:'+a.bg+';--mono-ink:'+a.ink+'">'+letter+'</span>';
  return '<span class="shift-avatar" aria-hidden="true" data-career-frame="'+esc(sharedFrameFor(n))+'" data-letter="'+letter+'">'+(a?.file?'<img alt="" src="'+esc(careerAvatarURL(a))+'" onerror="this.parentNode.textContent=this.parentNode.dataset.letter" data-avatar-id="'+esc(a.id)+'">':letter)+'</span>';
}
function sharedAvatarNode(n){const el=profMake("span","prof-avatar");careerAvatarPaint(el,sharedAvatarFor(n),String(n||"?")[0]);el.dataset.careerFrame=sharedFrameFor(n);return el;}
function shiftPersonHTML(n,k,d,orari=S.orari){
  return sharedAvatarHTML(n)+'<span class="shift-person-copy"><span>'+esc(titolo(n))+'</span>'+bookingTimeHTML(k,n,orari)+'</span>'+(partecipaServizio(n,d)?srvMark:"");
}
function serviziHTML(d,view="week",week=S.settimana) {
  serviceSyncWeek();
  const rows=serviziGiorno(d,week);if(!rows.length)return "";
  const day=spostaData(week,d),open=serviceExpanded.has(day),id="srv-"+view+"-"+day;
  const personIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>';
  const chevron='<svg class="srv-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  return '<section class="srv-band srv-disclosure" data-service-day="'+day+'" data-open="'+open+'" aria-label="Servizi della giornata"><button type="button" class="srv-disclosure-toggle" aria-expanded="'+open+'" aria-controls="'+id+'"><span class="srv-disclosure-icon" aria-hidden="true">'+srvIcon+'</span><span class="srv-disclosure-label">Servizi programmati</span><span class="srv-count">'+rows.length+'</span>'+chevron+'</button><div class="srv-disclosure-body" id="'+id+'" aria-hidden="'+(!open)+'"'+(open?'':' inert')+'><div class="srv-disclosure-inner"><div class="srv-disclosure-list">'+rows.map((x,i)=>'<article class="srv-line"><div class="srv-head"><span class="srv-time">'+esc(x.ora)+'</span><span class="srv-item-label">Servizio'+(rows.length>1?' '+(i+1):'')+'</span></div><div class="srv-people">'+x.volontari.map(n=>'<span class="srv-person">'+sharedAvatarHTML(n)+'<span>'+esc(titolo(n))+'</span></span>').join("")+'</div></article>').join("")+'</div></div></div></section>';
}
function toggleServiceDisclosure(section){
  serviceSyncWeek();const day=section.dataset.serviceDay;if(!day||!S.settimana)return;
  const open=!serviceExpanded.has(day);if(open)serviceExpanded.add(day);else serviceExpanded.delete(day);
  document.querySelectorAll(".srv-disclosure[data-service-day]").forEach(el=>{
    if(el.dataset.serviceDay!==day)return;
    el.dataset.open=String(open);el.querySelector(".srv-disclosure-toggle").setAttribute("aria-expanded",String(open));const body=el.querySelector(".srv-disclosure-body");body.setAttribute("aria-hidden",String(!open));body.inert=!open;
    // Keep the selective-render cache aligned with the live disclosure, so polling never restarts it.
    const host=el.closest(".srv-giorno");if(host)nativeHTMLCache.set(host,serviziHTML(Number(GIORNI.findIndex((_,d)=>spostaData(S.settimana,d)===day)),"edit"));
  });
}

const calendarTurniExpanded=new Set();
let calendarTurniWeek="";
function calendarTurniSync(){if(calendarTurniWeek!==S.settimana){calendarTurniWeek=S.settimana;calendarTurniExpanded.clear();}}
function normalizzaEventiTurni(rows){
  return rows.filter(e=>e&&typeof e.data==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(e.data)&&typeof e.titolo==="string"&&Object.hasOwn(CAL_CATS,e.categoria)).map(e=>({id:String(e.id||""),data:e.data,titolo:e.titolo,descrizione:typeof e.descrizione==="string"?e.descrizione:"",categoria:e.categoria,modalita:e.modalita,ora:typeof e.ora==="string"?e.ora:""}));
}
function eventiTurniHTML(data,view="week",week=S.settimana){
  if(!data||ospite()||senzaIdentita())return "";
  calendarTurniSync();
  const rows=weekCalendarEvents(week,data).sort((a,b)=>(a.modalita==="all"?"":a.modalita==="time"?a.ora:"99:99").localeCompare(b.modalita==="all"?"":b.modalita==="time"?b.ora:"99:99")||a.titolo.localeCompare(b.titolo,"it"));
  if(!rows.length)return "";
  const open=calendarTurniExpanded.has(data),id="cal-turni-"+view+"-"+data;
  const icon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v4m9-4v4M3 10h18m-13 5h3m3 0h2"/></svg>';
  const chevron='<svg class="srv-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  return '<section class="srv-band srv-disclosure cal-turni-disclosure" data-event-day="'+data+'" data-open="'+open+'" aria-label="Eventi della giornata"><button type="button" class="srv-disclosure-toggle" aria-expanded="'+open+'" aria-controls="'+id+'"><span class="srv-disclosure-icon">'+icon+'</span><span class="srv-disclosure-label">Eventi in calendario</span><span class="srv-count">'+rows.length+'</span>'+chevron+'</button><div class="srv-disclosure-body" id="'+id+'" aria-hidden="'+(!open)+'"'+(open?'':' inert')+'><div class="srv-disclosure-inner"><div class="srv-disclosure-list">'+rows.map(e=>{
    const cat=CAL_CATS[e.categoria],time=e.modalita==="time"?e.ora:e.modalita==="all"?"Tutto il giorno":"Orario da definire";
    return '<article class="srv-line"><div class="cal-turni-meta"><span class="cal-turni-time">'+esc(time)+'</span><span class="cal-turni-category" style="--cat:'+cat[1]+'">'+esc(cat[0])+'</span></div><strong class="cal-turni-title">'+esc(e.titolo)+'</strong>'+(e.descrizione?'<p class="cal-turni-desc">'+esc(e.descrizione)+'</p>':'')+'</article>';
  }).join("")+'</div></div></div></section>';
}
function toggleCalendarTurni(section){
  calendarTurniSync();const data=section.dataset.eventDay;if(!data)return;
  const open=!calendarTurniExpanded.has(data);if(open)calendarTurniExpanded.add(data);else calendarTurniExpanded.delete(data);
  document.querySelectorAll(".cal-turni-disclosure[data-event-day]").forEach(el=>{
    if(el.dataset.eventDay!==data)return;
    el.dataset.open=String(open);el.querySelector(".srv-disclosure-toggle").setAttribute("aria-expanded",String(open));const body=el.querySelector(".srv-disclosure-body");body.setAttribute("aria-hidden",String(!open));body.inert=!open;
    const host=el.closest(".cal-event-giorno");if(host)nativeHTMLCache.set(host,eventiTurniHTML(data,"edit"));
  });
}
function calendarTurniMonthUpdated(month,rows){
  if(!S.settimana||ospite()||senzaIdentita())return;
  const end=spostaData(S.settimana,6);
  if(month<S.settimana.slice(0,7)||month>end.slice(0,7))return;
  S.eventiSettimana=[...S.eventiSettimana.filter(e=>!e.data.startsWith(month)),...normalizzaEventiTurni(rows).filter(e=>e.data>=S.settimana&&e.data<=end)];
  disegnaPeriodo();disegnaVistaBloccata();disegnaMinimal();
}

function initServiceDisclosure(){
  document.addEventListener("click",e=>{const button=e.target.closest?.(".srv-disclosure-toggle");if(!button)return;e.stopPropagation();const section=button.closest(".srv-disclosure");if(section?.classList.contains("cal-turni-disclosure"))toggleCalendarTurni(section);else if(section)toggleServiceDisclosure(section);},true);
}
// Per-date, in-memory disclosure state: polling cannot collapse an explicitly expanded day.
const pastDaysExpanded=new Set();
let pastDaysWeek="";
function pastDaysSyncWeek(){
  if(pastDaysWeek!==S.settimana){pastDaysWeek=S.settimana;pastDaysExpanded.clear();}
}
function pastDayKey(d){return S.settimana?spostaData(S.settimana,d):"";}
function pastDayApply(card,button,d){
  const past=giornoPassato(d),open=past&&pastDaysExpanded.has(pastDayKey(d)),body=card.querySelector(".past-day-body");
  card.classList.toggle("past-expanded",open);
  if(past){button.setAttribute("aria-expanded",String(open));button.setAttribute("aria-controls",body.id);button.removeAttribute("aria-haspopup");}
  else{button.removeAttribute("aria-expanded");button.removeAttribute("aria-controls");button.setAttribute("aria-haspopup","dialog");}
  body.inert=past&&!open;body.setAttribute("aria-hidden",String(past&&!open));
}
function pastDayToggle(d){
  if(!giornoPassato(d))return;
  pastDaysSyncWeek();const key=pastDayKey(d);
  if(pastDaysExpanded.has(key))pastDaysExpanded.delete(key);else pastDaysExpanded.add(key);
  const a=$("giorni").children[d],b=$("settimana").children[d];
  if(a)pastDayApply(a,a.querySelector(".giorno-menu-trigger"),d);
  if(b?.classList.contains("passato")&&b.querySelector(".past-day-trigger"))pastDayApply(b,b.querySelector(".past-day-trigger"),d);
}
function disegnaPeriodo() {
  pastDaysSyncWeek();
  $("top-settimana").textContent=S.settimana?periodoSettimana(S.settimana):"Settimana attiva";
  ["settimana-scelta", "settimana-programma"].forEach(id => {
    $(id).hidden = !S.settimana;
    $(id).textContent = periodoSettimana(S.settimana);
  });
  document.querySelectorAll("#giorni .giorno h3").forEach((el, i) => {
    const btn=el.querySelector(".giorno-menu-trigger");
    const label=GIORNI[i]+(S.settimana?" "+dataIT(spostaData(S.settimana,i)).slice(0,5):"");
    const passato=giornoPassato(i);
    el.closest(".giorno").classList.toggle("passato",passato);
    if(btn){btn.querySelector(".day-heading").innerHTML=dayCalendarIcon(S.settimana?spostaData(S.settimana,i):"",i)+"<span>"+esc(label)+"</span>";btn.disabled=false;btn.setAttribute("aria-label",passato?label+", trascorso, mostra o nascondi turni":"Azioni per "+label);pastDayApply(el.closest(".giorno"),btn,i);}
    else el.textContent=label;
    setHTMLChanged(el.closest(".giorno").querySelector(".srv-giorno"),serviziHTML(i,"edit"));
    setHTMLChanged(el.closest(".giorno").querySelector(".cal-event-giorno"),eventiTurniHTML(S.settimana?spostaData(S.settimana,i):"","edit"));
  });
  if ($("admin").classList.contains("aperta")) $("admin-settimana-attiva").textContent = periodoSettimana(S.settimana);
}
const titolo = (n) => n.charAt(0) + n.slice(1).toLowerCase();
const ordine = (k) => { const [d, t] = k.split("-"); return +d * 2 + (t === "P" ? 1 : 0); };
const etichetta = (k) => { const [d, t] = k.split("-"); return GIORNI[+d] + (t === "M" ? " mattina" : " pomeriggio"); };
const breve = (k) => { const [d, t] = k.split("-"); return GIORNI[+d].slice(0, 3) + " " + (t === "M" ? "M" : "P"); };
const uguali = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
const sporco = () => !uguali(S.sel, S.saved);
const haRiga = () => { const v = S.volontari.find((x) => x.nome === S.volontario); return !!(v && v.inviato); };

let tt;
function toast(msg, tipo) {
  const el = $("toast");
  el.textContent = msg;
  {
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","2");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");svg.setAttribute("aria-hidden","true");
    const path=document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("d",tipo==="ok"?"M9 12l2 2 4-4M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0":tipo==="err"?"M12 8v5m0 3v.1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0":"M12 11v5m0-8v.1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0");
    svg.append(path);const span=document.createElement("span");span.textContent=msg;el.replaceChildren(svg,span);
  }
  el.className = "show " + (tipo || "");
  clearTimeout(tt);
  tt = setTimeout(() => { el.className = ""; }, 4200);
}

// ---------- rete ----------

const NET_TIMEOUT=20000,NET_LIMIT=50;
const netState={samples:[],fault:null,uncertain:false,busy:false,pending:0,writes:0,dismissed:false,lastFaultSample:null};
function netDuration(ms){return Number.isFinite(ms)?(ms<1000?Math.round(ms)+" ms":(ms/1000).toFixed(2).replace(".",",")+" s"):"—";}
function netRender(){
  const data=netState.samples,ok=data.filter(x=>x.ok),sorted=ok.map(x=>x.ms).sort((a,b)=>a-b),last=ok[ok.length-1],attempt=data[data.length-1];
  $("net-last").textContent=netDuration(last?.ms);
  $("net-avg").textContent=netDuration(sorted.length?sorted.reduce((a,b)=>a+b,0)/sorted.length:NaN);
  $("net-p95").textContent=netDuration(sorted.length?sorted[Math.ceil(sorted.length*.95)-1]:NaN);
  $("net-rate").textContent=data.length?Math.round(100*(data.length-ok.length)/data.length)+"%":"—";
  $("net-attempt").textContent=netDuration(attempt?.ms);
  const trace=netState.lastFaultSample||attempt;
  $("net-phase-result").textContent=trace?(trace.ok?"Risposta ricevuta":trace.kind||"Errore"):"—";
  $("net-phase-action").textContent=trace?trace.action+" · "+new Date(trace.at).toLocaleTimeString("it-IT")+" · "+netDuration(trace.ms):"Nessun tentativo registrato.";
  for(const [id,key] of [["net-phase-headers","headers"],["net-phase-body","body"],["net-phase-json","json"]])$(id).textContent=netDuration(trace?.[key]);
  $("net-phase-redirect").textContent=trace?.redirected===true?"Sì":trace?.redirected===false?"No":"—";
  $("net-phase-note").textContent=trace&&!trace.ok?"Interruzione: "+trace.phase+". "+(trace.status?"HTTP "+trace.status+". ":"")+"Le fasi incomplete non hanno durata definitiva.":"L'attesa degli header include rete, code, redirect e backend. Non è possibile isolare i tempi dei redirect cross-origin.";
  if(trace&&Number.isFinite(trace.serverMs))$("net-phase-note").textContent+=" · Server: "+trace.serverMs+" ms · Cache: "+trace.serverCache+" · "+Object.entries(trace.serverPhases||{}).map(([k,v])=>k+" "+v+" ms").join(" / ");
  $("net-copy").disabled=!trace;
  $("net-sample").textContent=data.length+" / "+NET_LIMIT+" tentativi";
  $("net-status").dataset.online=String(navigator.onLine);
  $("net-network").textContent=navigator.onLine?"Rete rilevata dal dispositivo":"Dispositivo offline";
  $("net-uncertain").hidden=!netState.uncertain;
  $("net-retry").disabled=netState.busy||netState.pending>0;
  $("net-retry").textContent=netState.busy?"Riconnessione…":netState.pending>0?"Attendi operazione in corso…":"Riprova";
  $("net-dismiss").hidden=!S.pronto||netState.busy;
  const f=netState.fault;if(f){$("net-title").textContent=f.title;$("net-reason").textContent=f.reason;}
  if($("admin").dataset.ccPage==="performance"&&$("admin").classList.contains("aperta"))perfDashboardPaint();
}
function netRecord(ms,ok,trace,kind=""){
  const sample={...trace,ms,ok,kind,at:Date.now()};
  netState.samples.push(sample);if(netState.samples.length>NET_LIMIT)netState.samples.shift();
  if(!ok)netState.lastFaultSample=sample;
  netRender();
}

var perfBenchBusy=false,perfBenchStop=false,perfBenchRows=[];
function perfStats(rows){
 const ok=rows.filter(r=>r.ok&&Number.isFinite(r.ms)),times=ok.map(r=>r.ms).sort((a,b)=>a-b),server=ok.filter(r=>Number.isFinite(r.serverMs)),cached=ok.filter(r=>["hit","miss"].includes(r.serverCache)),mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:NaN;
 return {avg:mean(times),last:ok.at(-1)?.ms,min:times[0],max:times.at(-1),p95:times[Math.ceil(times.length*.95)-1],server:mean(server.map(r=>r.serverMs)),cache:cached.length?Math.round(100*cached.filter(r=>r.serverCache==="hit").length/cached.length):null,errors:rows.length?Math.round(100*rows.filter(r=>!r.ok).length/rows.length):null};
}
function perfLine(label,detail,value){
 const row=document.createElement("div"),left=document.createElement("div"),name=document.createElement("span"),sub=document.createElement("small"),number=document.createElement("strong");
 row.className="perf-line";name.textContent=label;sub.textContent=detail||"";number.textContent=value;left.append(name);if(detail)left.append(sub);row.append(left,number);return row;
}
function perfDashboardPaint(){
 const rows=netState.samples,stats=perfStats(rows);
 $("perf-count").textContent=rows.length+" / "+NET_LIMIT+" tentativi · "+APP_BUILD;
 $("perf-online").textContent=navigator.onLine?"Online":"Offline";
 for(const k of ["avg","last","min","max","p95","server"])$("perf-"+k).textContent=netDuration(stats[k]);
 for(const k of ["cache","errors"])$("perf-"+k).textContent=stats[k]===null?"—":stats[k]+"%";
 const chart=$("perf-chart"),max=Math.max(1,...rows.map(r=>r.ms||0));chart.replaceChildren();chart.setAttribute("aria-label",rows.length?"Latenze dei "+rows.length+" tentativi, massimo "+netDuration(max):"Nessuna richiesta");
 for(const r of rows){const bar=document.createElement("i");bar.style.height=Math.max(3,100*(r.ms||0)/max)+"%";bar.dataset.error=String(!r.ok);bar.title=r.action+" · "+netDuration(r.ms);chart.append(bar);}
 const telemetry=[...rows].reverse().find(r=>r.ok&&Number.isFinite(r.serverMs));
 $("perf-phase-summary").textContent=telemetry?telemetry.action+" · "+netDuration(telemetry.serverMs)+" · Cache: "+(telemetry.serverCache||"—"):"Nessuna telemetria server disponibile.";
 const phases=$("perf-phases");phases.replaceChildren();if(telemetry){
 const items=Object.entries(telemetry.serverPhases||{}).filter(([,v])=>Number.isFinite(v)&&v>=0),maxPhase=Math.max(1,...items.map(([,v])=>v));
 for(const [k,v] of items){const line=perfLine(k,"",netDuration(v)),track=document.createElement("div"),bar=document.createElement("i");track.className="perf-phase-track";bar.style.width=100*v/maxPhase+"%";track.append(bar);phases.append(line,track);}
 }
 const history=$("perf-history");history.replaceChildren();for(const r of [...rows].reverse()){history.append(perfLine(r.action+" · "+(r.ok?"Risposta":"Errore"),new Date(r.at).toLocaleTimeString("it-IT")+" · server "+netDuration(r.serverMs)+(r.serverCache?" · "+r.serverCache:""),netDuration(r.ms)));}
 if(!rows.length)history.textContent="Nessun tentativo registrato.";
 $("perf-run").disabled=perfBenchBusy||netState.pending>0||netState.busy||!navigator.onLine||DEMO;
 $("perf-stop").hidden=!perfBenchBusy;$("perf-clear").disabled=perfBenchBusy||netState.pending>0;$("perf-copy").disabled=!rows.length&&!perfBenchRows.length;
}
async function perfBenchmark(){
 if(!roleAdmin()||perfBenchBusy||netState.pending||netState.busy||DEMO||!navigator.onLine)return;
 perfBenchBusy=true;perfBenchStop=false;perfBenchRows=[];const token=authToken;
 $("perf-bench-results").replaceChildren();perfDashboardPaint();
 try{
 for(let i=0;i<6;i++){
 if(perfBenchStop||ccPage!=="performance"||!$("admin").classList.contains("aperta")||authToken!==token||!roleAdmin()||document.hidden)break;
 const fresh=i===0||i===5,label=fresh?"Lettura senza cache":"Lettura con cache";
 $("perf-bench-status").textContent="Test "+(i+1)+"/6 · "+label;
 const start=performance.now();
 try{
 const j=await fetchJson(URL_SCRIPT+"?"+new URLSearchParams({fresh:fresh?"1":"0",_:Date.now()}));
 if(!j.ok)throw Error(j.errore||"Risposta non valida.");
 const row={n:i+1,mode:fresh?"fresh":"cache",ms:Math.round(performance.now()-start),serverMs:j.perf?.ms??null,serverCache:j.perf?.cache??null,serverPhases:j.perf?.phases??null,ok:true};
 perfBenchRows.push(row);$("perf-bench-results").append(perfLine("Test "+row.n+" · "+label,"Server "+netDuration(row.serverMs)+" · "+(row.serverCache||"telemetria assente"),netDuration(row.ms)));
 }catch(e){perfBenchRows.push({n:i+1,mode:fresh?"fresh":"cache",ms:Math.round(performance.now()-start),ok:false,error:String(e.message||"Errore").slice(0,160)});$("perf-bench-results").append(perfLine("Test "+(i+1),"Interrotto per errore",netDuration(perfBenchRows.at(-1).ms)));break;}
 if(i<5)await new Promise(r=>setTimeout(r,200));
 }
 const ok=perfBenchRows.filter(r=>r.ok);$("perf-bench-status").textContent=ok.length===6?"Benchmark completato · media "+netDuration(ok.reduce((s,r)=>s+r.ms,0)/6):"Benchmark terminato · "+ok.length+"/6 letture riuscite.";
 }finally{perfBenchBusy=false;perfDashboardPaint();pollSchedule();}
}
function perfDashboardText(){
 const rows=netState.samples,stats=perfStats(rows);
 return ["Turni Misericordia · "+APP_BUILD,"Timeout: "+NET_TIMEOUT+" ms","Sessione corrente · "+rows.length+" tentativi","Statistiche: "+JSON.stringify(stats),authDiagnostics(),"Benchmark:",...perfBenchRows.map(r=>JSON.stringify(r)),"Tentativi (ms):",...rows.map(r=>JSON.stringify(r))].join("\n");
}
$("perf-run").onclick=perfBenchmark;
$("perf-stop").onclick=()=>{perfBenchStop=true;$("perf-bench-status").textContent="Interruzione dopo la richiesta corrente…";};
$("perf-clear").onclick=()=>{if(perfBenchBusy||netState.pending)return;netState.samples.length=0;netState.lastFaultSample=null;perfBenchRows=[];$("perf-bench-results").replaceChildren();$("perf-bench-status").textContent="";$("perf-copy-status").textContent="Statistiche azzerate.";netRender();};
$("perf-copy").onclick=async()=>{const value=perfDashboardText();try{await navigator.clipboard.writeText(value);$("perf-copy-status").textContent="Diagnostica copiata.";}catch(e){const area=document.createElement("textarea");area.value=value;area.readOnly=true;$("perf-copy-status").replaceChildren(area);area.select();$("perf-copy-status").prepend(document.createTextNode("Seleziona e copia il testo. "));}};

function netCopyText(){
  const rows=netState.samples.slice(-10);
  return ["Turni Misericordia · "+APP_BUILD,"Timeout: "+NET_TIMEOUT+" ms","Rete: "+(navigator.onLine?"online":"offline"),authDiagnostics(),"Ultimi tentativi (ms):",...rows.map(r=>JSON.stringify(r))].join("\n");
}
function netFault(kind,detail="",uncertain=false){
  if(DEMO)return;
  const faults={
    offline:["Nessuna connessione","Il dispositivo segnala di non essere connesso a Internet. Controlla Wi-Fi o rete mobile."],
    timeout:["Il server non risponde","La richiesta ha superato il limite di "+NET_TIMEOUT/1000+" secondi. Il backend o la rete potrebbero essere congestionati."],
    network:["Connessione interrotta","Il browser non è riuscito a raggiungere il backend. Possibili cause: rete instabile, DNS, blocco di rete o servizio non raggiungibile. La causa esatta non è disponibile."],
    http:["Risposta del server non riuscita","Il backend ha restituito HTTP "+detail+". Controlla la disponibilità del servizio."],
    invalid:["Risposta non valida","Il backend ha restituito una risposta non leggibile come JSON. Potrebbe esserci un errore del servizio o un'interruzione intermedia."],
    recovery:["Sincronizzazione non riuscita",detail||"Non è stato possibile aggiornare i dati."]
  };
  const pair=faults[kind]||faults.network;
  netState.fault={title:pair[0],reason:pair[1]};netState.uncertain||=uncertain;
  netRender();
  const el=$("net-recovery");if(!el.open&&!netState.dismissed){el.showModal();$("net-retry").focus({preventScroll:true});}
}
function netIsRead(az,method){
  return method==="GET"||!method||["auth_read","auth_status","push_status","push_radio_join","profili_personali","cc_read","auth_admin_list","calendario_lista","stampa_sede_pdf","mance_read","recupero_read","registro_read"].includes(az);
}
async function netRetry(){
  if(netState.busy||netState.pending)return;
  netState.dismissed=false;
  if(!navigator.onLine){netFault("offline");return;}
  netState.busy=true;netRender();
  try{
    if(!S.pronto||authMode==="pending"||senzaIdentita()){
      if(!await avvia())throw Error("Non è stato possibile completare l'accesso o caricare i dati.");
    }else{
      const seq=S.seq;
      const st=await getStato(S.volontario,true);
      if(seq!==S.seq||S.invio||S.caricando||S.salvando||bookingBusy)throw Error("Un'altra operazione è in corso. Riprova.");
      applica(st,false);if(!supervisore())togliPersi();disegnaTutto();if(!supervisore())profRefreshNext();
    }
    const uncertain=netState.uncertain;
    netState.fault=null;netState.uncertain=false;netState.dismissed=false;netState.lastFaultSample=null;
    $("net-recovery").close();
    pollFailures=0;pollLast=Date.now();pollSchedule();
    if(uncertain)toast("Connessione ripristinata. Verifica le modifiche prima di riprovare.","err");
    else toast("Connessione ripristinata","ok");
  }catch(e){if(!e.netKind)netFault("recovery",e.message);}
  finally{netState.busy=false;netRender();}
}
function netInit(){
  const d=$("net-recovery");
  $("net-retry").onclick=netRetry;
  $("net-copy").onclick=async()=>{const value=netCopyText();try{await navigator.clipboard.writeText(value);$("net-copy").textContent="Diagnostica copiata";}catch(e){const area=document.createElement("textarea");area.value=value;area.readOnly=true;d.querySelector(".net-inner").append(area);area.select();$("net-copy").textContent="Seleziona e copia il testo";}};
  $("net-dismiss").onclick=()=>{if(!S.pronto||netState.busy)return;netState.dismissed=true;d.close();pollSchedule();toast("Dati non aggiornati. Riconnetti Internet per sincronizzare.","err");};
  d.addEventListener("cancel",e=>e.preventDefault());
  window.addEventListener("offline",()=>{netState.dismissed=false;netFault("offline","",netState.writes>0);});
  window.addEventListener("online",()=>{netState.dismissed=false;netRender();});
  if(!navigator.onLine)netFault("offline");
}

async function fetchJson(url, opts) {
  const c=new AbortController(),t=setTimeout(()=>c.abort(),NET_TIMEOUT),started=performance.now();
  let tracked=false,write=false,sent=false,kind="",detail="",attemptStarted=started,requestAuthToken="";
  const trace={action:"state",phase:"Preparazione",headers:null,body:null,json:null,redirected:null,status:null};
  try{
    let request=Object.assign({signal:c.signal,cache:"no-store"},opts||{}),target=url;
    const u=new URL(url,location.href),backend=new URL(URL_SCRIPT,location.href),isBackend=u.origin===backend.origin&&u.pathname===backend.pathname;
    const probe=isBackend&&u.searchParams.get("azione")==="auth_status"&&(!request.method||request.method==="GET");
    if(isBackend&&!probe&&!DEMO){
      if(authMode==="pending")throw Error("Verifica accesso non completata.");
      if(authMode==="secure"){
        let payload;
        if(!request.method||request.method==="GET")payload={azione:"auth_read",route:u.searchParams.get("azione")||"state",mese:u.searchParams.get("mese")||""};
        else payload=JSON.parse(request.body||"{}");
        if(payload.azione==="auth_read"&&payload.route==="state"){payload.revision=u.searchParams.get("revision")||"";payload.fresh=u.searchParams.get("fresh")==="1";const device=pushToken(false);if(device)payload.pushDeviceToken=device;}
        payload.perf=1;
        if(payload.azione!=="auth_activate"){
          if(!authToken)throw Error("Attivazione richiesta.");
          payload.sessionToken=authToken;requestAuthToken=authToken;
        }
        target=URL_SCRIPT;request=Object.assign({},request,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(payload)});
      }
    }
    if(isBackend&&!DEMO){
      tracked=true;const payload=request.body?JSON.parse(request.body):{};
      trace.action=String(payload.azione==="auth_read"?payload.route||"state":payload.azione||u.searchParams.get("azione")||"state").replace(/[^a-zA-Z0-9_-]/g,"").slice(0,48)||"state";
      write=!netIsRead(payload.azione,request.method);netState.pending++;if(write)netState.writes++;
      if(!navigator.onLine){kind="offline";throw Error("Nessuna connessione Internet.");}
    }
    // Only explicit read routes may be retried. Never replay a mutation or a PDF export.
    const retryable=tracked&&!write&&["auth_status","state","calendario_lista"].includes(trace.action);
    let j;
    for(let attempt=1;attempt<=(retryable?2:1);attempt++){
      attemptStarted=performance.now();trace.attempt=attempt;
      const remaining=NET_TIMEOUT-(attemptStarted-started);
      const controller=retryable?new AbortController():c;
      let timer=null;
      const budget=attempt===1&&retryable?Math.min(remaining,trace.action==="auth_status"?6500:9000):remaining;
      if(retryable)timer=setTimeout(()=>controller.abort(),Math.max(0,budget));
      try{
        let attemptTarget=target;
        if(attempt>1){const fresh=new URL(target,location.href);fresh.searchParams.set("_retry",String(Date.now()));attemptTarget=fresh.href;}
        trace.phase="Attesa header / redirect";const sentAt=performance.now();
        sent=true;const response=await fetch(attemptTarget,{...request,signal:controller.signal});
        const headersAt=performance.now();trace.headers=Math.round(headersAt-sentAt);trace.redirected=response.redirected;trace.status=response.status;
        // A responding server gets the rest of the original 20-second budget.
        if(retryable){clearTimeout(timer);timer=setTimeout(()=>controller.abort(),Math.max(0,NET_TIMEOUT-(headersAt-started)));}
        if(!response.ok){kind="http";detail=String(response.status);throw Error("Errore HTTP "+response.status+".");}
        trace.phase="Lettura corpo";const body=await response.text();const bodyAt=performance.now();trace.body=Math.round(bodyAt-headersAt);
        trace.phase="Parsing JSON";try{j=JSON.parse(body);}catch(e){kind="invalid";throw Error("Risposta del server non valida.");}
        trace.json=Math.round(performance.now()-bodyAt);trace.phase="Completata";
        if(j.perf&&Number.isFinite(j.perf.ms)){trace.serverMs=j.perf.ms;trace.serverCache=j.perf.cache;trace.serverPhases=j.perf.phases||{};}
        if(tracked)netRecord(performance.now()-attemptStarted,true,trace);
        break;
      }catch(e){
        const earlyFailure=trace.headers===null&&(e.name==="AbortError"||e instanceof TypeError);
        const transientHttp=kind==="http"&&[502,503,504].includes(trace.status);
        if(retryable&&attempt===1&&navigator.onLine&&(earlyFailure||transientHttp)&&NET_TIMEOUT-(performance.now()-started)>2500){
          netRecord(performance.now()-attemptStarted,false,trace,kind||(e.name==="AbortError"?"timeout":"network"));
          kind="";detail="";Object.assign(trace,{phase:"Preparazione",headers:null,body:null,json:null,redirected:null,status:null});
          await new Promise(resolve=>setTimeout(resolve,250+Math.random()*350));
          continue;
        }
        throw e;
      }finally{clearTimeout(timer);}
    }
    if(isBackend&&!probe&&authMode==="secure"){
      if(j.authProtocol!==1)throw Error("Backend non compatibile. Contatta l'amministratore.");
      if(j.authRequired===true&&j.ok===false&&requestAuthToken){
        const outcome=await authConfirmRejection(requestAuthToken);
        if(outcome==="invalid"&&authToken===requestAuthToken){await authForget(true);throw Error("Sessione non valida. Attivazione richiesta.");}
        kind="recovery";detail="Verifica sessione non conclusiva. La licenza è conservata; riprova la sincronizzazione.";
        throw Error(detail);
      }
    }
    if(requestAuthToken&&(authEnding||requestAuthToken!==authToken||authSuperseded(requestAuthToken))){
      if(!authEnding)authReloadChanged();
      throw Error("Sessione cambiata.");
    }
    return j;
  }catch(e){
    if(!kind&&e.name==="AbortError")kind="timeout";
    if(!kind&&sent&&e instanceof TypeError)kind=navigator.onLine?"network":"offline";
    if(kind){
      if(tracked){netRecord(performance.now()-attemptStarted,false,trace,kind);if(write)netState.dismissed=false;netFault(kind,detail,write&&sent);}
      const msg=kind==="timeout"?"Connessione troppo lenta.":kind==="offline"?"Nessuna connessione Internet.":kind==="network"?"Impossibile contattare il server.":e.message;
      const failure=Error(msg);failure.netKind=kind;throw failure;
    }
    throw e;
  }finally{clearTimeout(t);if(tracked){netState.pending--;if(write)netState.writes--;netRender();}}
}

// Independent, read-only confirmation; never replay the rejected operation.
async function authConfirmRejection(token){
  if(!authTokenValid(token)||token!==authToken)return "unknown";
  return authVerifySession(token);
}
async function authVerifySession(token){
  if(!authTokenValid(token))return "unknown";
  if(authCheckFlight?.token===token)return authCheckFlight.promise;
  const promise=(async()=>{
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),NET_TIMEOUT);
    try{
      const response=await fetch(URL_SCRIPT,{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"auth_read",route:"state",sessionToken:token})});
      if(!response.ok)return "unknown";
      const result=await response.json();
      if(result?.authProtocol!==1)return "unknown";
      if(result.ok===true&&typeof result.authNome==="string"&&result.authNome)return "valid";
      if(result.ok===false&&result.authRequired===true)return "invalid";
      return "unknown";
    }catch(e){return "unknown";}finally{clearTimeout(timer);}
  })();
  authCheckFlight={token,promise};
  try{return await promise;}finally{if(authCheckFlight?.promise===promise)authCheckFlight=null;}
}
async function authForget(reload){
  radioPanel.leave();
  if(authEnding)return;
  const local=authLocalRead();
  if(local.ok&&local.token&&local.token!==authToken){authReloadChanged();return;}
  authEnding=true;authStorageEvent="Sessione disattivata o rifiutata dal server";authRecoveryWait=false;clearTimeout(authRecoveryTimer);authLog("Disattivazione esplicita o rifiuto server confermato");
  try{localStorage.setItem(AUTH_TOMBSTONE,"1");}catch(e){}
  stateSyncMemo=null;pushStateMemo=null;
  authToken="";localIdentity="";authPendingToken="";
  try{localStorage.removeItem(AUTH_PENDING_KEY);localStorage.removeItem(AUTH_TOKEN_KEY);localStorage.removeItem(ID_KEY);localStorage.removeItem("turni-push-device");}catch(e){}
  syncIdentity();document.documentElement.dataset.auth="secure";
  await authBackupClear();
  if(reload)location.replace(location.href.split("#")[0]);
}
function authScreen(kind,msg,busy=false){
  $("identity-legacy").hidden=true;$("auth-boot-card").hidden=kind!=="boot";$("auth-activation").hidden=kind!=="activate";
  if(kind==="boot"){$("auth-boot-title").textContent=busy||authRecoveryWait?"Ripristino sessione":"Verifica accesso";$("auth-boot-status").textContent=msg||"Verifica accesso…";$("auth-boot-retry").hidden=busy||!msg;$("auth-boot-copy").hidden=busy||!msg;$("auth-boot-new").hidden=busy||authStorageStatus!=="Archivi vuoti su dispositivo già noto";}
  else {authFieldUpdate();if(msg)authFeedback(msg,"error");}
}
async function authBootstrap(){
  if(!DEMO&&!await authRestoreBackup()){authRecoveryWait=true;document.documentElement.dataset.identity="unset";authScreen("boot","Non è stato possibile recuperare la licenza. Non inserire un nuovo codice: riprova il ripristino.");terminaSplash(true);authScheduleRecovery();return false;}
  authRecoveryWait=false;clearTimeout(authRecoveryTimer);
  if(DEMO){authMode="legacy";document.documentElement.dataset.auth="legacy";return true;}
  if(authMode==="pending"&&authPinned&&authToken){
    // Previously confirmed secure protocol. The authenticated state request still validates the session server-side.
    authMode="secure";document.documentElement.dataset.auth="secure";
  }
  if(authMode==="pending"){
    if(senzaIdentita())authScreen("boot");
    try{
      const j=await fetchJson(URL_SCRIPT+"?azione=auth_status&_="+Date.now());
      if(j.ok===true&&j.authProtocol===1&&j.authReady===true){
        authMode="secure";authPinned=true;try{localStorage.setItem(AUTH_PROTOCOL_KEY,"1");}catch(e){}
      }else throw Error("Backend di autenticazione non disponibile. Riprova.");
    }catch(e){authRecoveryWait=true;authScreen("boot",e.message);terminaSplash(true);authScheduleRecovery();return false;}
    document.documentElement.dataset.auth=authMode;
  }
  // The server may have accepted a one-time code before the response was lost.
  // Never resend the code or trust a pending token without a protected read.
  if(!authToken&&authPendingToken){
    const candidate=authPendingToken;
    authScreen("boot","Verifica dell’attivazione precedente…",true);
    const result=await authVerifySession(candidate);
    if(authEnding)return false;
    const local=authLocalRead();
    if(local.ok&&local.token&&!local.revoked){authReloadChanged();return false;}
    if(result==="unknown"){
      authRecoveryWait=true;
      authScreen("boot","Verifica interrotta. Riprova quando la connessione è disponibile.");
      terminaSplash(true);authScheduleRecovery();return false;
    }
    if(result==="valid"){
      try{
        if(localStorage.getItem(AUTH_PENDING_KEY)!==candidate){authReloadChanged();return false;}
        localStorage.setItem(AUTH_TOKEN_KEY,candidate);
        localStorage.removeItem(AUTH_TOMBSTONE);
        localStorage.removeItem(AUTH_PENDING_KEY);
      }catch(e){
        authRecoveryWait=true;authScreen("boot","Archivio del dispositivo non disponibile. Riprova il ripristino.");
        terminaSplash(true);authScheduleRecovery();return false;
      }
      authToken=candidate;authPendingToken="";authLog("Attivazione interrotta recuperata");
      await authBackupWrite(candidate);
    }
  }
  if(!authToken){localIdentity="";syncIdentity();authLog("Attivazione richiesta dopo verifica archivi locali");authScreen("activate");terminaSplash(true);return false;}
  return true;
}
function authRandomToken(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");}
function authRandomCode(){const abc="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";return "MS-"+Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>abc[b&31]).join("").match(/.{4}/g).join("-");}
function authCanonical(value){
  const raw=String(value||"").toUpperCase().replace(/[\s-]/g,"");
  return raw.length===26&&raw.startsWith("MS")?raw.slice(2):raw;
}
function authFeedback(message,state=""){
  const status=$("auth-status");status.textContent=message;status.dataset.state=state;
  $("auth-key").setAttribute("aria-invalid",String(state==="error"));
}
function authFieldUpdate(){
  const input=$("auth-key"),value=authCanonical(input.value),raw=input.value.toUpperCase().replace(/[\s-]/g,"");
  // For partial typing of the displayed prefix, count only the body. Full raw codes may themselves start MS.
  const body=/^\s*MS-/i.test(input.value)?raw.slice(2):value;
  const valid=/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{24}$/.test(value);
  $("auth-key-count").textContent=body.length+"/24";
  $("auth-activate").disabled=authActivating||!valid;
  authFeedback(valid?"Formato corretto":body.length>24?"La chiave contiene troppi caratteri.":"Chiave personale o ospite",valid?"ready":body.length>24?"error":"");
  return valid;
}
function authFormatKey(){
  const input=$("auth-key"),original=input.value,caret=input.selectionStart??original.length;
  const explicit=/^\s*MS-/i.test(original),raw=original.toUpperCase().replace(/[\s-]/g,"");
  const prefix=explicit||(raw.length===26&&raw.startsWith("MS"));
  const body=prefix?raw.slice(2):raw;
  const before=original.slice(0,caret).replace(/[\s-]/g,"").length;
  const logical=Math.max(0,before-(prefix?2:0));
  const formatted=body?("MS-"+(body.match(/.{1,4}/g)||[]).join("-")):"";
  if(original!==formatted){
    input.value=formatted;
    let pos=body?3:0,count=0;
    while(pos<formatted.length&&count<logical){if(formatted[pos]!=="-")count++;pos++;}
    if(caret===original.length)pos=formatted.length;
    try{input.setSelectionRange(pos,pos);}catch(e){}
  }
  return authFieldUpdate();
}
$("auth-key").addEventListener("input",authFormatKey);
$("auth-key").addEventListener("keydown",ev=>{
  const input=ev.currentTarget,pos=input.selectionStart,end=input.selectionEnd;
  if(pos!==end)return;
  if(ev.key==="Backspace"&&pos>3&&input.value[pos-1]==="-"){
    ev.preventDefault();input.setRangeText("",pos-2,pos,"end");authFormatKey();
  }else if(ev.key==="Delete"&&pos>=3&&input.value[pos]==="-"&&pos+1<input.value.length){
    ev.preventDefault();input.setRangeText("",pos,pos+2,"end");authFormatKey();
  }
});
$("auth-key").addEventListener("blur",()=>{if(!authActivating)authFormatKey();});
$("auth-paste").addEventListener("click",async()=>{
  if(authActivating)return;
  const input=$("auth-key");
  try{
    if(!navigator.clipboard?.readText)throw Error("Clipboard non disponibile");
    const text=await navigator.clipboard.readText();
    if(!text.trim()){authFeedback("Gli appunti sono vuoti.","error");return;}
    input.value=text.trim();authFormatKey();if(!authFieldUpdate())authFeedback("Controlla la chiave incollata.","error");
  }catch(e){input.focus({preventScroll:true});authFeedback("Tieni premuto il campo e scegli Incolla.");}
});
async function authActivate(ev){
  ev.preventDefault();if(authActivating||authMode!=="secure")return;
  const key=$("auth-key").value.trim().toUpperCase(),canon=authCanonical(key);
  if(!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{24}$/.test(canon)){authFeedback("Inserisci una chiave valida (24 caratteri).","error");return;}
  authActivating=true;$("auth-activate").disabled=true;$("auth-activate").setAttribute("aria-busy","true");$("auth-activate").textContent="Attivazione…";$("auth-key").readOnly=true;$("auth-paste").disabled=true;$("auth-key").blur();authFeedback("Verifica della chiave…");
  try{
    const before=authLocalRead();
    if(before.token&&!before.revoked){authReloadChanged();return;}
    if(!authPendingToken)authPendingToken=authRandomToken();
    // Check persistent storage before consuming a one-time code.
    localStorage.setItem(AUTH_PENDING_KEY,authPendingToken);
    const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"auth_activate",key,sessionToken:authPendingToken})});
    if(!j.ok||typeof j.nome!=="string"||!j.nome||(j.nome==="guest"&&j.role!=="guest"))throw Error(j.errore||"Attivazione non riuscita.");
    if(localStorage.getItem(AUTH_PENDING_KEY)!==authPendingToken){authReloadChanged();return;}
    localStorage.setItem(AUTH_TOKEN_KEY,authPendingToken);authToken=authPendingToken;localStorage.setItem(ID_KEY,j.nome);localStorage.setItem(AUTH_PROTOCOL_KEY,"1");localStorage.removeItem(AUTH_PENDING_KEY);authPendingToken="";$("auth-key").value="";
    try{localStorage.removeItem(AUTH_TOMBSTONE);}catch(e){}
    await authBackupWrite(authToken);authPersistRequest();
    location.replace(location.href.split("#")[0]);
  }catch(e){
    // Keep the pending token across reloads: the backend activation is idempotent for the same key/token.
    authFeedback(e.message+" Riprova con la stessa chiave.","error");
  }finally{authActivating=false;$("auth-key").readOnly=false;$("auth-paste").disabled=false;$("auth-activate").removeAttribute("aria-busy");$("auth-activate").disabled=!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{24}$/.test(authCanonical($("auth-key").value));$("auth-activate").textContent="Attiva dispositivo";}
}
async function authLogout(){
  if(authEnding||!authToken)return;
  if(!await nativeConfirm("Per rientrare servirà una nuova chiave.",{title:"Disattivare il dispositivo?",danger:true,ok:"Disattiva"}))return;
  try{
    const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"auth_logout"})});
    if(!j.ok)throw Error(j.errore||"Disattivazione non riuscita.");
    try{const reg=await navigator.serviceWorker?.getRegistration();const sub=await reg?.pushManager.getSubscription();if(sub)await sub.unsubscribe();}catch(e){}
    await authForget(true);
  }catch(e){toast(e.message,"err");}
}
$("auth-activation").addEventListener("submit",authActivate);
function authScheduleRecovery(){
  clearTimeout(authRecoveryTimer);
  if(!authRecoveryWait||document.hidden||authRecoveryAuto>=2||authEnding)return;
  authRecoveryTimer=setTimeout(()=>{if(!authRecoveryWait||document.hidden||authEnding)return;authRecoveryAuto++;avvia();},authRecoveryAuto===0?3500:10000);
}
function authResumeRecovery(){
  if(document.hidden||authEnding||authActivating)return;
  if(authToken&&authSuperseded(authToken)){authReloadChanged();return;}
  if(!authToken&&authMode==="secure"){
    const local=authLocalRead();
    if(local.token&&!local.revoked){authReloadChanged();return;}
  }
  if(authRecoveryWait&&!authStartFlight){authRecoveryAuto=0;avvia();}
}
$("auth-boot-retry").onclick=()=>{authRecoveryAuto=0;avvia();};
$("auth-boot-new").onclick=async()=>{if(authStorageStatus!=="Archivi vuoti su dispositivo già noto"||authStartFlight||authEnding)return;authRecoveryWait=false;clearTimeout(authRecoveryTimer);authMode="secure";authPinned=true;localIdentity="";syncIdentity();document.documentElement.dataset.auth="secure";authLog("Nuova attivazione scelta esplicitamente");authScreen("activate");};
$("auth-boot-copy").onclick=async()=>{const value="Turni Misericordia · "+APP_BUILD+"\n"+authDiagnostics();try{await navigator.clipboard.writeText(value);$("auth-boot-copy-status").textContent="Diagnostica copiata.";}catch(e){$("auth-boot-copy-status").textContent=value;}};
window.addEventListener("storage",event=>{
  if(event.key===AUTH_TOKEN_KEY||event.key===AUTH_TOMBSTONE)authResumeRecovery();
});
document.addEventListener("visibilitychange",authResumeRecovery);window.addEventListener("pageshow",authResumeRecovery);window.addEventListener("online",authResumeRecovery);

let stateSyncMemo=null,pushStateMemo=null;
async function getStato(nome,fresh=false) {
  if (DEMO) return demoStato(nome);
  const token=authToken,device=authMode==="secure"?pushToken(false):"",known=stateSyncMemo?.token===token?stateSyncMemo:null;
  const q = new URLSearchParams();
  if (nome) q.set("volontario", nome);
  q.set("_", Date.now());if(fresh)q.set("fresh","1");if(known?.revision)q.set("revision",known.revision);
  const j = await fetchJson(URL_SCRIPT + "?" + q.toString());
  if (!j.ok) throw new Error(j.errore || "Errore del server.");
  if(authMode==="secure"&&token!==authToken)throw Error("Sessione cambiata.");
  if(authMode==="secure"&&device&&device===pushToken(false)&&typeof j.pushDeviceRegistered==="boolean")pushStateMemo={token,device,registered:j.pushDeviceRegistered,at:Date.now()};
  else pushStateMemo=null;
  delete j.pushDeviceRegistered;
  if(j.stateUnchanged===true){if(!known||known.revision!==j.stateRevision||known.state.authNome!==j.authNome||known.state.authRole!==j.authRole){stateSyncMemo=null;throw Error("Sincronizzazione da ripetere.");}return JSON.parse(JSON.stringify(known.state));}
  if(typeof j.stateRevision==="string"&&authMode==="secure"){const state={...j};delete state.perf;stateSyncMemo={token,revision:j.stateRevision,state:JSON.parse(JSON.stringify(state))};}
  return j;
}

async function postTurni(nome, turni) {
  if (DEMO) return demoPost(nome, turni);
  // text/plain evita il preflight CORS, che Apps Script non gestisce
  return fetchJson(URL_SCRIPT, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ volontario: nome, turni, settimana: S.settimana || undefined })
  });
}

// ---------- modalità demo (senza backend) ----------
const DEMO_VOL = ["PARISI", "VALENTI", "SPINELLA", "CUTTITTA", "VITRANO", "OLIVERI", "NASTASI"];
const demoDB = { VALENTI: ["0-M", "1-M"], OLIVERI: ["0-M", "3-P"], SPINELLA: ["0-M", "1-M", "3-P"], CUTTITTA: ["0-M", "3-P"], VITRANO: ["0-M"] };
let demoSettimana = lunediDi(giornoRoma());
function demoComponi(nome) {
  const slot = {};
  for (let d = 0; d < 7; d++) ["M", "P"].forEach((t) => { slot[d + "-" + t] = []; });
  Object.keys(demoDB).forEach((n) => demoDB[n].forEach((k) => slot[k].push(n)));
  return { ok: true, settimana: demoSettimana, capacita: 4, nonDisponibili: [], slot, avvisi: demoLista(), bloccati: demoBloccoStato.bloccati, bloccoQuando: demoBloccoStato.quando, richieste: demoListaRich(), ore: demoOreStato().ore, oreMesi: demoMesi, oreSettimanali: 25, giornoRiposo: 6,
    volontari: DEMO_VOL.map((n) => ({ nome: n, inviato: !!demoDB[n] })),
    miei: nome && demoDB[nome] ? demoDB[nome].slice() : [] };
}
const demoStato = (nome) => new Promise((res) => setTimeout(() => res(demoComponi(nome)), 500));
const demoPost = (nome, turni) => new Promise((res) => setTimeout(() => {
  const st = demoComponi(nome);
  if (demoBloccoStato.bloccati) return res(Object.assign(st, { ok: false, errore: "I turni sono bloccati: non si possono più modificare." }));
  const conf = turni.filter((k) => !st.slot[k].includes(nome) && st.slot[k].length >= 4);
  if (conf.length) return res(Object.assign(st, { ok: false, conflitti: conf, errore: "Alcuni turni sono stati appena presi da altri." }));
  if (turni.length) demoDB[nome] = turni.slice(); else delete demoDB[nome];
  res(demoComponi(nome));
}, 600));

// Avvisi di prova per la modalità demo
const demoAvvisiDB = [
  { id: "d1", creato: new Date(Date.now() - 3 * 3600e3).toISOString(), autore: "Valenti", titolo: "Cambio orario", testo: "Domani il turno del mattino inizia alle 8:30 invece che alle 8:00.", modificato: "" },
  { id: "d2", creato: new Date(Date.now() - 26 * 3600e3).toISOString(), autore: "Spinella", titolo: "", testo: "Chi può porti le chiavi del magazzino sabato.\nGrazie!", modificato: "" }
];
const demoLista = () => demoAvvisiDB.slice().sort((a, b) => b.creato.localeCompare(a.creato));
const demoAvviso = (c) => new Promise((res, rej) => setTimeout(() => {
  if (c.azione === "avviso_crea") {
    const a = { id: "d" + Date.now(), creato: new Date().toISOString(), autore: c.autore, titolo: c.titolo, testo: c.testo, modificato: "" };
    demoAvvisiDB.push(a);
    return res({ ok: true, id: a.id, avvisi: demoLista() });
  }
  const i = demoAvvisiDB.findIndex((x) => x.id === c.id);
  if (i < 0) return rej(new Error("Questo avviso non esiste più."));
  if (c.azione === "avviso_modifica") Object.assign(demoAvvisiDB[i], { autore: c.autore, titolo: c.titolo, testo: c.testo, modificato: new Date().toISOString() });
  else demoAvvisiDB.splice(i, 1);
  res({ ok: true, avvisi: demoLista() });
}, 450));

// Blocco turni di prova (modalità demo): PIN 1234
const demoBloccoStato = { bloccati: false, quando: "" };
const demoBlocco = (azione, pin, extra) => new Promise((res, rej) => setTimeout(() => {
  if (pin !== "1234") return rej(new Error("PIN non corretto."));
  if (azione === "admin_settimana" || azione === "ore_reset" || azione === "cc_annuncio") return rej(new Error("Operazione Master disponibile solo con il backend reale."));
  if (azione === "admin_accesso") return res({ ok: true, admin: true, settimana: demoSettimana });
  if (azione === "admin_settimana") { if (!settimanaValida(extra.settimana)) return rej(new Error("Seleziona un lunedì.")); demoSettimana = extra.settimana; return res({ ok: true, settimana: demoSettimana }); }
  if (azione === "ore_reset") { ORE_ORDINE.forEach((n) => { delete demoOre[n + "|" + (extra && extra.mese)]; }); return res(Object.assign({ ok: true }, demoOreStato())); }
  demoBloccoStato.bloccati = azione === "turni_blocca";
  demoBloccoStato.quando = demoBloccoStato.bloccati ? new Date().toISOString() : "";
  res({ ok: true, bloccati: demoBloccoStato.bloccati, bloccoQuando: demoBloccoStato.quando });
}, 450));

// Richieste di prova (modalità demo)
const demoRichDB = [
  { id: "r1", creato: new Date(Date.now() - 2 * 3600e3).toISOString(), volontario: "VALENTI", giorno: 2, tipo: "Spostamento", nota: "Visita medica al mattino", stato: "aperta", gestita: "", dettaglio: "" },
  { id: "r2", creato: new Date(Date.now() - 20 * 3600e3).toISOString(), volontario: "OLIVERI", giorno: 4, tipo: "Permesso", nota: "", stato: "gestita", gestita: new Date().toISOString(), dettaglio: "Nessuna modifica ai turni." }
];
const demoListaRich = () => demoRichDB.slice().sort((a, b) => (a.stato === b.stato ? b.creato.localeCompare(a.creato) : (a.stato === "aperta" ? -1 : 1)));
const demoRichiesta = (c) => new Promise((res, rej) => setTimeout(() => {
  if (c.azione === "richiesta_crea") {
    if (demoRichDB.some((r) => r.stato === "aperta" && r.volontario === c.volontario && r.giorno === c.giorno && r.tipo === c.tipo)) return rej(new Error("Hai già inviato questa richiesta: è in attesa di essere gestita."));
    demoRichDB.push({ id: "r" + Date.now(), creato: new Date().toISOString(), volontario: c.volontario, giorno: c.giorno, tipo: c.tipo, nota: c.nota || "", stato: "aperta", gestita: "", dettaglio: "" });
    return res({ ok: true, richieste: demoListaRich() });
  }
  const i = demoRichDB.findIndex((r) => r.id === c.id);
  if (i < 0) return rej(new Error("Questa richiesta non esiste più."));
  if (c.azione === "richiesta_elimina") { demoRichDB.splice(i, 1); return res({ ok: true, richieste: demoListaRich() }); }
  if (c.pin !== "1234") return rej(new Error("PIN non corretto."));
  const r = demoRichDB[i];
  if (c.azione === "richiesta_scambia") {
    const a = demoDB[r.volontario] || [], b = demoDB[c.partner] || [];
    if (r.stato !== "aperta" || r.tipo !== "Spostamento" || c.settimana !== demoSettimana || c.partner === r.volontario || !a.includes(c.da) || a.includes(c.a) || !b.includes(c.a) || b.includes(c.da)) return rej(new Error("Scambio non più disponibile."));
    demoDB[r.volontario] = a.map(k => k === c.da ? c.a : k);
    demoDB[c.partner] = b.map(k => k === c.a ? c.da : k);
    Object.assign(r, { stato: "gestita", gestita: new Date().toISOString(), dettaglio: "Scambio con " + c.partner + "." });
    return res({ ok: true, richieste: demoListaRich() });
  }
  const vecchi = demoDB[r.volontario] || [];
  const nuovi = c.turni || [];
  const tolti = vecchi.filter((k) => !nuovi.includes(k));
  const aggiunti = nuovi.filter((k) => !vecchi.includes(k));
  if (tolti.length || aggiunti.length) { if (nuovi.length) demoDB[r.volontario] = nuovi.slice(); else delete demoDB[r.volontario]; }
  const nome = (k) => { const q = k.split("-"); return GIORNI[+q[0]].slice(0, 3) + (q[1] === "M" ? " mattina" : " pomeriggio"); };
  const parti = [];
  if (tolti.length) parti.push("Tolto: " + tolti.map(nome).join(", "));
  if (aggiunti.length) parti.push("Aggiunto: " + aggiunti.map(nome).join(", "));
  Object.assign(r, { stato: "gestita", gestita: new Date().toISOString(), dettaglio: parti.length ? parti.join(". ") + "." : "Nessuna modifica ai turni." });
  res({ ok: true, richieste: demoListaRich() });
}, 450));

// Ore di prova (modalità demo)
const demoOre = {}; // chiave "NOME|AAAA-MM"
const demoMesi = (() => { const o = []; let a = 2026, m = 9; while (a < 2027 || (a === 2027 && m <= 9)) { o.push(a + "-" + (m < 10 ? "0" : "") + m); m++; if (m > 12) { m = 1; a++; } } return o; })();
const demoOreStato = () => ({ ok: true, oreMesi: demoMesi, oreSettimanali: 25, giornoRiposo: 6,
  ore: ORE_ORDINE.map((n) => { const mesi = {}; demoMesi.forEach((m) => { mesi[m] = demoOre[n + "|" + m] || 0; }); return { volontario: n, mesi: mesi, aggiornato: "" }; }) });
const demoOreApi = (c) => new Promise((res) => setTimeout(() => {
  const k = c.volontario + "|" + c.mese;
  if (c.azione === "ore_incrementa") demoOre[k] = Math.max(0, Math.round(((demoOre[k] || 0) + c.delta) * 100) / 100);
  else if (c.azione === "ore_imposta") demoOre[k] = c.valore;
  res(demoOreStato());
}, 350));

// ---------- stato ----------
function info(k) {
  const nomi = S.slot[k] || [];
  const altri = nomi.filter((n) => n !== S.volontario);
  const mio = S.sel.has(k);
  const tot = altri.length + (mio ? 1 : 0);
  return { altri, mio, tot, straord: tot > S.cap, piena: altri.length >= S.cap, nd: S.nonDisp.includes(k) };
}

function disegnaAnnuncio(st) {
  const banner=$("cc-banner"), messaggio=typeof st.annuncio==="string"?st.annuncio:"";
  const priorita=ccPrioritaValida(st.annuncioPriorita);
  banner.replaceChildren();banner.dataset.priority=st.manutenzione?"importante":priorita;
  if(st.manutenzione||messaggio){
    const head=document.createElement("div"),title=document.createElement("strong"),body=document.createElement("p");
    head.className="cc-banner-head";
    title.textContent=st.manutenzione?"Manutenzione":CC_PRIORITA[priorita];
    head.append(title);
    if(messaggio&&(!rolesReady||roleAdmin())){
      const remove=document.createElement("button");
      remove.type="button";remove.id="cc-banner-remove";remove.setAttribute("aria-label","Rimuovi annuncio");remove.title="Rimuovi annuncio";
      remove.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
      remove.addEventListener("click",()=>apriPin("cc_annuncio"));
      head.append(remove);
    }
    body.textContent=[st.manutenzione?"Sistema in manutenzione: modifiche sospese.":"",messaggio].filter(Boolean).join("\n");
    banner.append(head,body);
  }
  banner.hidden=!st.manutenzione&&!messaggio;
}


let bookingDraft=null,bookingBusy=false,bookingClosing=false,bookingRange=null,bookingPreviousOverflow="",bookingPreviousFocus=null;
const bookingV2=()=>S.versione==="settimane-2";
const MALE_VOLUNTEERS=new Set(["PARISI","CUTTITTA","VITRANO"]);
const volunteerSex=name=>MALE_VOLUNTEERS.has(String(name).trim().toUpperCase())?"M":"F";
const bookingHasMale=(others,mine,identity)=>others.some(n=>volunteerSex(n)==="M")||(mine&&volunteerSex(identity)==="M");
const bookingKeys=()=>GIORNI.flatMap((_,d)=>["M","P"].map(t=>d+"-"+t));
const bookingClockSvg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
function bookingTimeLabel(k,n,orari=S.orari){return orari?.[k]?.[n]||"";}
function bookingTimeHTML(k,n,orari=S.orari){const v=bookingTimeLabel(k,n,orari);return v?'<small class="shift-custom-time">'+esc(v)+'</small>':"";}
function bookingSnapshot(p){const keys=(p?.miei||[]).slice().sort(),orari={};keys.forEach(k=>{const v=bookingTimeLabel(k,localIdentity,p?.orari);if(v)orari[k]=v;});return {keys,orari};}
function availabilityFor(week){return week===S.settimana?(S.disponibilita||{}):(S.prenotazioni?.settimana===week?S.prenotazioni.disponibilita||{}:S.sundayGuestPreview?.settimana===week?S.sundayGuestPreview.disponibilita||{}:{});}
function availabilityHoliday(week,d){return (availabilityFor(week).festivi||[]).includes(Number(d));}
function availabilityAbsences(week,d){return availabilityFor(week).assenze?.[d]||{};}
function availabilityBlocked(week,n,k){return availabilityHoliday(week,k[0])||!!availabilityAbsences(week,k[0])[n];}
const AVAIL_ICONS={"holiday":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"3\"/><path d=\"M7 3v4m10-4v4M3 10h18m-12 5h6\"/></svg>","permit":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"3\"/><path d=\"M7 3v4m10-4v4M3 10h18m-12 5h6\"/></svg>","sick":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M20.8 8.6c0 4.7-8.8 10.4-8.8 10.4S3.2 13.3 3.2 8.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.8 1.9Z\"/><path d=\"M7 11h3l1-2 2 4 1-2h3\"/></svg>","move":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4\"/></svg>","swap":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 8h16l-4-4m4 12H4l4 4\"/></svg>","check":"<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m5 12 4 4L19 6\"/></svg>"};
function availabilityKind(t){return ({Permesso:"permit",Malattia:"sick",Spostamento:"move",Scambio:"swap"})[t]||"neutral";}
function availabilityIcon(kind){return '<span class="avail-icon">'+(AVAIL_ICONS[kind]||AVAIL_ICONS.permit)+'</span>';}
function availabilityHolidayHTML(booking=false){return '<div class="avail-holiday-content avail-holiday">'+availabilityIcon("holiday")+'<div class="avail-copy"><strong>Giornata festiva</strong><small>'+(booking?"Prenotazioni non disponibili":"Nessun turno previsto")+'</small></div><span class="avail-state">Chiuso</span></div>';}
function availabilityHTML(week,d,booking=false,omitSelf=false){const entries=Object.entries(availabilityAbsences(week,d)).filter(([n])=>!omitSelf||n!==localIdentity);if(!entries.length)return "";return '<div class="avail-list"><span class="avail-list-title">Assenze</span>'+entries.map(([n,t])=>{const kind=availabilityKind(t),own=n===localIdentity;return '<div class="avail-row avail-'+kind+'">'+availabilityIcon(kind)+'<div class="avail-copy"><strong>'+esc(titolo(n))+(own&&booking?' · Tu':'')+'</strong><small>'+esc(t)+'</small></div>'+(own&&booking?'<span class="avail-state">Non prenotabile</span>':'')+'</div>';}).join("")+'</div>';}
function weekSlots(week){return week===S.settimana?S.slot:(S.prenotazioni?.settimana===week?S.prenotazioni.slot||{}:{});}
function weekMine(week,n){const slots=weekSlots(week);return Object.keys(slots).filter(k=>slots[k].includes(n));}
function bookingAvailable(k,p){return !availabilityBlocked(p.settimana,localIdentity,k)&&!S.nonDisp.includes(k)&&(p.slot?.[k]||[]).filter(n=>n!==localIdentity).length<S.cap;}
function bookingSuggested(p){
  const keys=bookingKeys().filter(k=>S.slot[k]?.includes(localIdentity)&&bookingAvailable(k,p));
  // Copy the weekly pattern only; exceptional hours are specific to their original dates.
  return {keys,orari:{}};
}
// Config-disabled slots are read-only, including assignments made by an administrator.
function bookingLockedSync(d,p=d.remote){
 const saved=bookingSnapshot(p);
 for(const k of S.nonDisp){
   d.autoKeys.delete(k);
   if(saved.keys.includes(k)){d.absent.delete(Number(k[0]));d.keys.add(k);if(saved.orari[k])d.orari[k]=saved.orari[k];else delete d.orari[k];}
   else{d.keys.delete(k);delete d.orari[k];}
   if(bookingRange?.key===k)bookingRange=null;
 }
}
function bookingFingerprint(keys,orari){return JSON.stringify([...keys].sort().map(k=>[k,orari[k]||""]));}
function bookingAbsences(p){
  return new Set(GIORNI.map((_,i)=>i).filter(i=>p?.assenzeProtocol===1&&p.disponibilita?.assenze?.[i]?.[localIdentity]==="Assenza"));
}
function bookingAbsenceKey(days){return JSON.stringify([...days].sort());}
function bookingDirty(){
  const d=bookingDraft;
  return !!d&&(bookingFingerprint(d.keys,d.orari)!==d.baseline||bookingAbsenceKey(d.absent)!==d.absenceBase);
}
function bookingAbsenceButton(d,i){
  if(d.remote.assenzeProtocol!==1||d.keys.has(i+"-M")||d.keys.has(i+"-P"))return "";
  const on=d.absent.has(i);
  return '<button type="button" class="booking-absence" data-book-absence="'+i+'" aria-pressed="'+on+'" aria-label="'+(on?'Assenza · Annulla':'Segna assenza')+' · '+esc(GIORNI[i])+'" '+(bookingBusy?'disabled':'')+'><span aria-hidden="true">'+(on?'✓':'−')+'</span>'+(on?'Assenza <small>Annulla</small>':'Segna assenza')+'</button>';
}
function bookingFmt(n){return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
function bookingParse(s){return Number(s.slice(0,2))*60+Number(s.slice(3,5));}
function bookingOpen(){
  if(bookingClosing||!$("booking-panel").hidden||!bookingV2()||ospite()||senzaIdentita()||!S.prenotazioni?.aperte)return;
  const p=S.prenotazioni,saved=bookingSnapshot(p),absent=bookingAbsences(p),x=saved.keys.length||absent.size?saved:bookingSuggested(p);
  bookingDraft={week:p.settimana,absent,absenceBase:bookingAbsenceKey(absent),keys:new Set(x.keys),orari:x.orari,baseline:bookingFingerprint(saved.keys,saved.orari),suggested:!saved.keys.length&&x.keys.length>0,autoKeys:new Set(saved.keys.length?[]:x.keys),remote:p,signature:JSON.stringify([p,S.cap,S.nonDisp])};
  bookingRange=null;bookingLockedSync(bookingDraft);bookingPreviousFocus=document.activeElement;bookingPreviousOverflow=document.body.style.overflow;
  $("booking-panel").hidden=false;$("booking-scroll").scrollTop=0;document.body.style.overflow="hidden";$("app").inert=true;$("fab").inert=true;
  $("booking-feedback").textContent="";bookingRender();void loadFutureWeekEvents(bookingDraft.week);const panel=$("booking-panel");panel.classList.remove("booking-entering");void panel.offsetWidth;panel.classList.add("booking-entering");$("booking-back").focus({preventScroll:true});
}
async function bookingClose(force=false){
  if($("booking-panel").hidden||bookingBusy||bookingClosing)return;
  if(!force&&(bookingDirty()||bookingRange)&&!await nativeConfirm("Le modifiche non salvate andranno perse.",{title:"Uscire dalle prenotazioni?",danger:true,ok:"Scarta"}))return;
  if($("booking-panel").hidden||bookingBusy||bookingClosing)return;
  bookingClosing=true;const panel=$("booking-panel");panel.classList.remove("booking-entering");panel.classList.add("booking-exit");panel.inert=true;
  bookingDraft=null;bookingRange=null;
  const finish=()=>{panel.hidden=true;panel.classList.remove("booking-exit");panel.inert=false;document.body.style.overflow=bookingPreviousOverflow;$("app").inert=false;$("fab").inert=false;bookingPreviousFocus?.focus({preventScroll:true});bookingClosing=false;};
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)finish();else motionAfter("exit",finish);
}
function bookingFooter(){
  if(!bookingDraft)return;
  const d=bookingDraft,p=S.prenotazioni,valid=p?.aperte&&p.settimana===d.week;
  $("booking-count").textContent=d.keys.size+(d.keys.size===1?" turno scelto":" turni scelti");
  $("booking-summary").textContent=[...d.keys].filter(k=>k.endsWith("M")).length+" mattine · "+[...d.keys].filter(k=>k.endsWith("P")).length+" pomeriggi";
  if(d.absent.size)$("booking-summary").textContent=d.absent.size+(d.absent.size===1?" assenza":" assenze");
  $("booking-window-label").textContent=valid?"Aperte":"Chiuse";$("booking-window").dataset.closed=valid?"0":"1";
  $("booking-save").disabled=bookingBusy||!valid||!bookingDirty()||!!bookingRange;
  $("booking-clear").disabled=bookingBusy||!valid||![...d.keys].some(k=>!S.nonDisp.includes(k));
  $("booking-save").textContent=bookingBusy?"Salvataggio…":d.absent.size||d.absenceBase!=="[]"?"Salva":d.suggested?"Conferma turni":"Salva turni";
  $("booking-suggestion").hidden=!d.suggested;
  betaBookingSummary();
  if(document.documentElement.dataset.ui4==="1"){
    const values=[d.keys.size,[...d.keys].filter(k=>k.endsWith("-M")).length,[...d.keys].filter(k=>k.endsWith("-P")).length];
    ["u4-book-total","u4-book-morning","u4-book-afternoon"].forEach((id,i)=>{const el=$(id);if(el)el.textContent=String(values[i]);});
  }
  if(!valid){$("booking-feedback").textContent="Le prenotazioni di questa settimana sono terminate.";document.querySelectorAll("#booking-days button,#booking-days input").forEach(el=>{el.disabled=true;});}
}
function bookingJumpPaint(d){
  const strip=$("booking-jump");
  if(strip.dataset.week!==d.week){
    strip.dataset.week=d.week;
    strip.replaceChildren(...GIORNI.map((day,i)=>{
      const button=document.createElement("button");
      button.type="button";
      const label=document.createElement("small"),number=document.createElement("strong");
      label.textContent=day.slice(0,3);
      number.textContent=String(Number(spostaData(d.week,i).slice(-2)));
      button.append(label," ",number,document.createElement("i"));
      button.addEventListener("click",()=>{
        const card=$("booking-days").children[i];
        if(!card)return;
        card.tabIndex=-1;
        card.focus({preventScroll:true});
        card.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
      });
      return button;
    }));
  }
  [...strip.children].forEach((button,i)=>{
    const count=Number(d.keys.has(i+"-M"))+Number(d.keys.has(i+"-P"));
    button.dataset.count=String(count);
    button.dataset.absent=String(d.absent.has(i));
    const date=spostaData(d.week,i);
    button.setAttribute("aria-label",GIORNI[i].slice(0,3)+" "+Number(date.slice(-2))+" · "+GIORNI[i]+" "+dataIT(date)+" · "+(d.absent.has(i)?"Assenza":count===1?"1 turno scelto":count+" turni scelti"));
  });
}
function bookingRender(){
  if(!bookingDraft)return;
  const d=bookingDraft,p=d.remote;
  $("booking-period").textContent=periodoBreve(d.week);
  bookingJumpPaint(d);
  $("booking-days").innerHTML=GIORNI.map((g,i)=>{
    const label=esc(g+" "+dataIT(spostaData(d.week,i)).slice(0,5)),dayLocked=["M","P"].every(t=>S.nonDisp.includes(i+"-"+t));
    if(availabilityHoliday(d.week,i))return '<article class="booking-day avail-holiday-day"><h3>'+label+'</h3>'+availabilityHolidayHTML(true)+'<div class="booking-events"></div></article>';
    const reason=availabilityAbsences(d.week,i)[localIdentity];
    if(reason&&!(reason==="Assenza"&&p.assenzeProtocol===1))return '<article class="booking-day"><h3>'+label+'</h3>'+availabilityHTML(d.week,i,true)+'<div class="booking-events"></div></article>';
    const cards=["M","P"].map(t=>{
      const k=i+"-"+t,mine=d.keys.has(k),others=(p.slot?.[k]||[]).filter(n=>n!==localIdentity),full=others.length>=S.cap,closed=S.nonDisp.includes(k),disabled=bookingBusy||d.absent.has(i)||closed||(!mine&&full);
      const total=others.length+(mine?1:0),dots=Array.from({length:Math.max(S.cap,total)},(_,j)=>'<span class="'+(j>=S.cap?"extra":j<others.length?"altro":mine&&j===others.length?"mio":"")+'"></span>').join("");
      const label=closed?(mine?"Assegnato · bloccato":"Non disponibile"):mine?"Scelto da te":full?"Al completo":S.cap-others.length===1?"1 posto libero":(S.cap-others.length)+" posti liberi";
      const maleIndicator=!closed&&bookingHasMale(others,mine,localIdentity)?'<span class="booking-male" role="img" aria-label="Almeno un volontario uomo" title="Almeno un volontario uomo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="15" r="6"/><path d="M13.25 10.75 21 3M15 3h6v6"/></svg></span>':"";
      const names=[...others,...(mine?[localIdentity]:[])].map(n=>{const own=n===localIdentity,time=own?d.orari[k]:bookingTimeLabel(k,n,p.orari),name=esc(titolo(n));return (own?'<strong class="booking-own-name">'+name+'</strong>':name)+(time?' <span class="booking-time">'+esc(time)+'</span>':"");}).join(", ");
      return '<div class="booking-slot-wrap"><button type="button" class="slot" data-book-slot="'+k+'" data-u4-book-state="'+(closed?(mine?'assigned':'closed'):mine?'selected':full?'full':'available')+'" aria-pressed="'+mine+'" '+(disabled?"disabled":"")+'><span class="tick" aria-hidden="true">'+SVG_TICK+'</span><span class="riga1"><span class="ico">'+(t==="M"?SVG_SOLE:SVG_TRAMONTO)+'</span><span>'+(t==="M"?"Mattina":"Pomeriggio")+'</span></span><span class="booking-slot-meta"><span class="dots">'+dots+'</span>'+maleIndicator+'</span><span class="st">'+esc(label)+'</span><span class="nomi">'+names+'</span></button>'+(mine&&!closed?'<button type="button" class="booking-clock" data-book-clock="'+k+'" aria-expanded="'+(bookingRange?.key===k)+'" '+(bookingBusy?"disabled":"")+'>'+bookingClockSvg+esc(d.orari[k]||"Orario")+'</button>':"")+'</div>';
    }).join("");
    return '<article class="booking-day'+(dayLocked?' booking-day-locked':'')+'"><h3>'+label+(dayLocked?'<small class="booking-day-locked-label">Prenotazioni bloccate · assegnazioni riservate all’admin</small>':'')+'</h3><div class="booking-day-grid"'+(dayLocked?' inert':'')+'>'+cards+(bookingRange&&Number(bookingRange.key[0])===i?bookingRangeHTML():"")+'</div>'+bookingAbsenceButton(d,i)+availabilityHTML(d.week,i,true,true)+'<div class="booking-events"></div></article>';
  }).join("");
  for(const card of $("booking-days").children){
    const heading=card.querySelector("h3");
    if(heading)card.setAttribute("aria-label",heading.textContent);
  }
  bookingRangeDraw();bookingFooter();bookingEventsPaint();
}
function bookingEventsPaint(){
 if(!bookingDraft)return;const week=bookingDraft.week,state=futureEventsState(week);const status=$("booking-events-status");status.hidden=state==="ready";status.textContent=state==="loading"?"Caricamento eventi…":"Eventi non ancora disponibili.";for(const [i,host] of [...$("booking-days").querySelectorAll(".booking-events")].entries()){const markup=serviziHTML(i,"booking",week)+eventiTurniHTML(spostaData(week,i),"booking",week);if(host.dataset.markup!==markup){host.innerHTML=markup;host.dataset.markup=markup;}}
}
function bookingRangeHTML(){
  const q=bookingRange;
  const ticks=[];for(let n=q.min;n<=q.max;n+=60)ticks.push('<span><i></i>'+String(Math.floor(n/60)).padStart(2,"0")+'</span>');
  return '<div class="booking-range"><div class="booking-range-heading"><strong>Orario personalizzato</strong><small id="booking-duration"></small></div><div class="booking-range-values"><span id="booking-from-label"></span><span id="booking-to-label"></span></div><div class="booking-track"><span class="booking-track-base"></span><span class="booking-track-fill" id="booking-track-fill"></span><input id="booking-from" aria-label="Ora di entrata" type="range" min="'+q.min+'" max="'+q.max+'" step="15" value="'+q.from+'"><input id="booking-to" aria-label="Ora di uscita" type="range" min="'+q.min+'" max="'+q.max+'" step="15" value="'+q.to+'"></div><div class="booking-ticks" aria-hidden="true">'+ticks.join("")+'</div><div class="booking-range-actions"><button type="button" data-book-range="standard">Orario standard</button><button type="button" data-book-range="confirm">Conferma</button></div></div>';
}
function bookingRangeDraw(){
  if(!bookingRange||!$("booking-from"))return;
  const q=bookingRange,a=100*(q.from-q.min)/(q.max-q.min),b=100*(q.to-q.min)/(q.max-q.min),delta=q.to-q.from;
  $("booking-from").value=q.from;$("booking-to").value=q.to;
  $("booking-from").setAttribute("aria-valuetext",bookingFmt(q.from));$("booking-to").setAttribute("aria-valuetext",bookingFmt(q.to));
  $("booking-from-label").textContent=bookingFmt(q.from);$("booking-to-label").textContent=bookingFmt(q.to);
  $("booking-duration").textContent=Math.floor(delta/60)+"h"+(delta%60?" "+delta%60+"m":"");
  $("booking-track-fill").style.left=a+"%";$("booking-track-fill").style.right=(100-b)+"%";
}
function bookingRangeOpen(k){
  if(!bookingDraft?.keys.has(k)||S.nonDisp.includes(k))return;
  if(bookingRange?.key===k){bookingRange=null;bookingRender();return;}
  const m=k.endsWith("M"),v=bookingDraft.orari[k];let min=m?360:720,max=m?960:1440,from=m?540:900,to=m?780:1140;
  if(v){from=bookingParse(v);to=bookingParse(v.slice(6));min=Math.min(min,Math.floor(from/60)*60);max=Math.max(max,to);}
  bookingRange={key:k,min,max,from,to};bookingRender();$("booking-from")?.focus({preventScroll:true});
}
async function bookingSave(){
  if(!bookingDraft||bookingBusy||bookingRange||!bookingDirty())return;
  const d=bookingDraft;if(!S.prenotazioni?.aperte||S.prenotazioni.settimana!==d.week){bookingFooter();return;}
  bookingLockedSync(d,S.prenotazioni);if(!bookingDirty()){bookingRender();return;}
  bookingBusy=true;++S.seq;bookingRender();$("booking-feedback").textContent="";
  try{
    const r=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"prenotazioni_salva",settimana:d.week,turni:[...d.keys],orari:d.orari,baseline:d.baseline,...(d.remote.assenzeProtocol===1?{assenze:[...d.absent],assenzeBase:d.absenceBase}:{})})});
    const checkAbsences=d.remote.assenzeProtocol===1;
    if(r.prenotazioni?.settimana===d.week){S.prenotazioni=r.prenotazioni;d.remote=r.prenotazioni;}
    if(!r.ok)throw Error(r.errore||"Prenotazione non riuscita.");
    if(r.prenotazioni?.settimana!==d.week||!Array.isArray(r.prenotazioni.miei)||checkAbsences&&(r.prenotazioni.assenzeProtocol!==1||bookingAbsenceKey(bookingAbsences(r.prenotazioni))!==bookingAbsenceKey(d.absent)))
      throw Error("Salvataggio non confermato. Verifica le prenotazioni prima di riprovare.");
    const x=bookingSnapshot(r.prenotazioni);d.keys=new Set(x.keys);d.orari=x.orari;d.baseline=bookingFingerprint(x.keys,x.orari);
    bookingBusy=false;bookingClose(true);disegnaStato();toast("Prenotazioni salvate","ok");await aggiorna();
  }catch(e){$("booking-feedback").textContent=e.message;bookingRender();}
  finally{bookingBusy=false;bookingFooter();if(bookingDraft)bookingRender();}
}
function bookingRemoteUpdate(p){
  if(!bookingDraft||bookingBusy)return;
  const d=bookingDraft;
  if(!p||p.settimana!==d.week||!p.aperte){d.closed=true;d.signature=null;if(!bookingDirty()&&!bookingRange){bookingClose(true);return;}bookingFooter();return;}
  const signature=JSON.stringify([p,S.cap,S.nonDisp]);
  if(d.signature===signature)return;d.signature=signature;
  const dirty=bookingDirty()||!!bookingRange;
  if(d.closed){d.closed=false;$("booking-feedback").textContent="";}
  d.remote=p;
  for(const k of [...d.keys])if(availabilityHoliday(d.week,k[0])||availabilityAbsences(d.week,k[0])[localIdentity]&&!(p.assenzeProtocol===1&&availabilityAbsences(d.week,k[0])[localIdentity]==="Assenza")){d.keys.delete(k);d.autoKeys.delete(k);delete d.orari[k];if(bookingRange?.key===k)bookingRange=null;}
  for(const k of d.autoKeys){if(!p.miei?.includes(k)&&!bookingAvailable(k,p)){d.autoKeys.delete(k);d.keys.delete(k);delete d.orari[k];if(bookingRange?.key===k)bookingRange=null;$("booking-feedback").textContent="Un turno preselezionato non è più disponibile ed è stato rimosso.";}}
  for(const i of d.absent){
    const reason=availabilityAbsences(d.week,i)[localIdentity];
    if(availabilityHoliday(d.week,i)||reason&&reason!=="Assenza")d.absent.delete(i);
  }
  if(!dirty){d.absent=bookingAbsences(p);d.absenceBase=bookingAbsenceKey(d.absent);const x=bookingSnapshot(p);d.keys=new Set(x.keys);d.orari=x.orari;d.baseline=bookingFingerprint(x.keys,x.orari);d.suggested=false;}
  bookingLockedSync(d,p);
  const focus=document.activeElement;
  const slider=bookingRange&&["booking-from","booking-to"].includes(focus?.id)?focus.id:null;
  bookingRender();
  if(slider)$(slider)?.focus({preventScroll:true});
}
function bookingAdminRefresh(){
  const v=bookingV2(),p=S.prenotazioni;
  $("booking-admin").hidden=!v;$("booking-admin-target-label").hidden=!v;$("booking-danger-target-label").hidden=!v;
  $("cc-week-chip").textContent=v?(p?.aperte?"Aperte":"Chiuse"):(S.bloccati?"Bloccati":"Aperti");$("cc-week-chip").dataset.open=String(v?!!p?.aperte:!S.bloccati);
  if(!v)return;
  $("availability-admin").hidden=!S.disponibilitaProtocol||!roleAdmin();
  const person=$("availability-person"),old=person.value;person.replaceChildren(...S.volontari.map(v=>new Option(titolo(v.nome),v.nome)));if(old)person.value=old;
  for(const id of ["availability-date","availability-absence-date"]){const el=$(id);el.min=giornoRoma();if(!el.value)el.value=giornoRoma();}
  availabilityAdminPaint();
  $("booking-admin-state").textContent=p?.aperte?"Prenotazioni aperte · "+periodoSettimana(p.settimana):"Apertura automatica venerdì alle 00:00.";
  $("booking-admin-open").disabled=ccBusy||!p||p.aperte;
}
function bookingAdminChecks(){
  const n=$("cc-vol").value,p=bookingV2()&&$("booking-admin-target").value==="next"?S.prenotazioni:null;
  ccChecks("cc-override",p?bookingKeys().filter(k=>p.slot?.[k]?.includes(n)):turniDi(n));
  $("cc-override").dataset.week=p?.settimana||S.settimana;
}

function applica(st, reset) {
  if(supervisore()){supervisorApply(st);return;}
  anonymousNotices=authMode==="secure"&&st.anonymousNotices===1;
  rolesReady=authMode==="secure"&&st.rolesProtocol===1;authRole=rolesReady&&["admin","moderator","member","guest","supervisor"].includes(st.authRole)?st.authRole:"member";document.documentElement.dataset.role=rolesReady?authRole:"legacy";
  if(rolesReady&&!roleStaff()&&$("admin").classList.contains("aperta"))chiudiAdmin();
  if (typeof st.oreAbilitate === "boolean") {
    ORE_ABILITATE = st.oreAbilitate;
    TAB_ATTIVE = ORE_ABILITATE ? ["turni","avvisi","calendario","ore"] : ["turni","avvisi","calendario"];
    if (!ORE_ABILITATE && S.tab === "ore") vaiTab("turni");
    $("tab-ore").hidden = !ORE_ABILITATE;
    $("tabs").style.setProperty("--numero-tab",TAB_ATTIVE.length);
  }
  S.versione = st.versione || "";
  S.orari=st.orari||{};S.prenotazioni=st.prenotazioni||null;S.sundayGuestPreview=st.sundayPreview||null;
  document.documentElement.dataset.bookingV2=bookingV2()?"1":"0";
  if(!ospite()&&!senzaIdentita())disegnaAnnuncio(st);
  const eraSporco = sporco();
  const nuovaSettimana = settimanaValida(st.settimana) ? st.settimana : S.settimana;
  const cambiaSettimana = !!S.settimana && nuovaSettimana !== S.settimana;
  S.settimana = nuovaSettimana;
  if(cambiaSettimana||ospite()||senzaIdentita())S.eventiSettimana=[];
  if((!ospite()||supervisore())&&!senzaIdentita()&&Array.isArray(st.eventiSettimana))S.eventiSettimana=normalizzaEventiTurni(st.eventiSettimana);
  if(typeof st.pushAbilitate==="boolean"){const primaPush=S.pushDisponibili;S.pushDisponibili=st.pushAbilitate;if(S.pushDisponibili&&!primaPush)schedulePushPrompt();}
  if(Array.isArray(st.servizi)){S.serviziDisponibili=true;S.servizi=normalizzaServizi(st.servizi);}
  const primo = !S.pronto;
  const eraBloccato = S.bloccati;
  S.cap = st.capacita;
  S.nonDisp = st.nonDisponibili || [];S.disponibilita=st.disponibilita||{};S.disponibilitaProtocol=st.disponibilitaProtocol===1;
  S.slot = st.slot || {};
  if(st.avatarFrames&&typeof st.avatarFrames==="object"&&!Array.isArray(st.avatarFrames)){const next=Object.fromEntries(Object.entries(st.avatarFrames).map(([n,id])=>[n.trim().toUpperCase(),id]));const own=String(localIdentity||"").toUpperCase();if(sharedFrameBusy||Date.now()<sharedFrameSavedUntil){if(Object.prototype.hasOwnProperty.call(S.avatarFrames||{},own))next[own]=S.avatarFrames[own];}S.avatarFrames=next;if(!sharedFrameBusy&&Date.now()>=sharedFrameSavedUntil&&Object.prototype.hasOwnProperty.call(next,own)&&!ospite()){const p=careerPrefs();if(p.frame!==next[own])careerSave({...p,frame:next[own]});careerPaintOwnAvatar();}}
  if(st.avatars&&typeof st.avatars==="object"&&!Array.isArray(st.avatars)){const next=Object.fromEntries(Object.entries(st.avatars).map(([n,id])=>[n.trim().toUpperCase(),id]));const own=String(localIdentity||"").toUpperCase();if(sharedAvatarBusy||Date.now()<sharedAvatarSavedUntil){if(S.avatars?.[own])next[own]=S.avatars[own];}S.avatars=next;S.avatarsReady=true;syncSharedOwnAvatar();}
  S.bloccati = !!st.bloccati;
  S.bloccoQuando = st.bloccoQuando || "";
  S.volontari = st.volontari || [];
  S.saved = new Set(S.volontario ? st.miei || [] : []);
  if (reset || !eraSporco || cambiaSettimana) S.sel = new Set(S.saved);
  if (!primo && !bookingV2() && S.bloccati !== eraBloccato) {
    if (!S.bloccati) toast("I turni sono stati sbloccati", "ok");
    else if (sporco()) { S.sel = new Set(S.saved); toast("Turni bloccati. Modifiche non salvate annullate.", "err"); }
    else toast("I turni sono stati bloccati");
  }
  S.pronto = true;
  S.errore = false;
  bookingRemoteUpdate(S.prenotazioni);if($("admin").classList.contains("aperta"))bookingAdminRefresh();
  if ((!ospite()||supervisore())&&!senzaIdentita()&&Array.isArray(st.avvisi)) impostaAvvisi(st.avvisi);
  if ((!ospite()||supervisore())&&!senzaIdentita()&&Array.isArray(st.richieste)) impostaRichieste(st.richieste);
  if (!ospite()&&!senzaIdentita()&&ORE_ABILITATE && Array.isArray(st.ore)) impostaOre(st);
  const ora = new Date();
  S.aggiornato = ora;
  const agg = $("agg");
  agg.hidden = false;
  agg.textContent = "Aggiornato alle " + String(ora.getHours()).padStart(2, "0") + ":" + String(ora.getMinutes()).padStart(2, "0");
  $("agg2").hidden = false;
  const updateTime = new Intl.DateTimeFormat("it-IT",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Rome"}).format(ora);
  $("agg2-time").textContent = updateTime;
  $("agg2").setAttribute("aria-label","Ultimo aggiornamento alle "+updateTime);
}

// Toglie dalla selezione i turni nel frattempo presi da altri
function togliPersi(extra) {
  const persi = [];
  S.sel.forEach((k) => { if (!S.saved.has(k) && info(k).piena) persi.push(k); });
  (extra || []).forEach((k) => { if (S.sel.has(k) && !persi.includes(k)) persi.push(k); });
  persi.forEach((k) => S.sel.delete(k));
  if (persi.length) {
    persi.sort((a, b) => ordine(a) - ordine(b));
    toast((persi.length === 1 ? "Turno non più disponibile: " : "Turni non più disponibili: ") + persi.map(etichetta).join(", "), "err");
  }
}

// ---------- disegno ----------
const chipRefs = {};
const slotRefs = {};
let chipsCostruiti = false;

function costruisciChips() {
  const box = $("chips");
  box.innerHTML = "";
  S.volontari.forEach((v) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.innerHTML = '<span class="av"></span><span class="nm"></span><span class="fatto" hidden></span>';
    b.querySelector(".av").textContent = v.nome.charAt(0);
    b.querySelector(".nm").textContent = titolo(v.nome);
    b.addEventListener("click", () => scegli(v.nome));
    chipRefs[v.nome] = b;
    box.appendChild(b);
  });
  chipsCostruiti = true;
}

function costruisciGiorni() {
  const box = $("giorni");
  box.innerHTML = "";
  GIORNI.forEach((g, d) => {
    const sec = document.createElement("div");
    sec.className = "giorno";
    const h = document.createElement("h3");
    const menu=document.createElement("button");menu.type="button";menu.className="giorno-menu-trigger";menu.innerHTML='<span class="day-heading"></span>';menu.querySelector(".day-heading").textContent=g;menu.insertAdjacentHTML("beforeend","<svg class=\"giorno-chevron\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"m9 18 6-6-6-6\"/></svg>");menu.setAttribute("aria-label","Azioni per "+g);menu.setAttribute("aria-haspopup","dialog");menu.addEventListener("click",()=>giornoPassato(d)?pastDayToggle(d):apriGiornoMenu(d));h.append(menu);
    const riga = document.createElement("div");
    riga.className = "turni";
    ["M", "P"].forEach((t) => {
      const k = d + "-" + t;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "slot";
      b.innerHTML = '<span class="tick" aria-hidden="true">' + SVG_TICK + '</span>' +
        '<span class="riga1"><span class="ico" aria-hidden="true">' + (t === "M" ? SVG_SOLE : SVG_TRAMONTO) + '</span>' +
        '<span>' + (t === "M" ? "Mattina" : "Pomeriggio") + '</span></span>' +
        '<span class="dots" aria-hidden="true"></span><span class="st"></span><span class="nomi"></span>' +
        '<span class="luc" aria-hidden="true">' + SVG_LUC_CHIUSO + '</span>';
      b.addEventListener("click", () => toggle(k));
      slotRefs[k] = { b, dots: b.querySelector(".dots"), st: b.querySelector(".st"), nomi: b.querySelector(".nomi") };
      riga.appendChild(b);
    });
    const servizi=document.createElement("div");servizi.className="srv-giorno";const body=document.createElement("div"),inner=document.createElement("div");body.className="past-day-body";body.id="past-edit-"+d;inner.className="past-day-inner";const events=document.createElement("div");events.className="cal-event-giorno";inner.append(riga,servizi,events);body.append(inner);sec.append(h,body);
    box.appendChild(sec);
  });
}

function disegnaChips() {
  if (!S.pronto) return;
  if (!chipsCostruiti) costruisciChips();
  const occupato = S.caricando || S.invio;
  S.volontari.forEach((v) => {
    const b = chipRefs[v.nome];
    if (!b) return;
    const attivo = v.nome === S.volontario;
    b.setAttribute("aria-pressed", attivo ? "true" : "false");
    b.disabled = occupato;
    b.querySelector(".fatto").hidden = !v.inviato;
    const av=b.querySelector(".av"),id=sharedAvatarFor(v.nome)?.id||"initial";av.dataset.careerFrame=sharedFrameFor(v.nome);if(av.dataset.avatar!==id){av.dataset.avatar=id;careerAvatarPaint(av,sharedAvatarFor(v.nome),v.nome[0]);}
    b.setAttribute("aria-label", titolo(v.nome) + (v.inviato ? ", ha già scelto i turni" : ""));
  });
}

function disegnaSlot(k) {
  const r = slotRefs[k];
  const { altri, mio, tot, straord, piena, nd } = info(k);
  const occupato = S.caricando || S.invio || !S.pronto;
  const tuoSalvato = S.saved.has(k); // già tuo sul foglio: resta modificabile anche se straordinario
  r.b.setAttribute("aria-pressed", mio ? "true" : "false");
  const passato=giornoPassato(Number(k.split("-")[0]));
  r.b.disabled = passato || occupato || S.bloccati || nd || (piena && !mio && !tuoSalvato);
  r.b.classList.toggle("locked", !S.volontario);

  let dots = "";
  const n = Math.max(S.cap, tot);
  for (let i = 0; i < n; i++) {
    const c = i >= S.cap ? "extra" : (i < altri.length ? "altro" : (mio && i === altri.length ? "mio" : ""));
    dots += '<span class="' + c + '"></span>';
  }
  setHTMLChanged(r.dots,dots);

  let testo;
  if (!S.pronto) testo = "…";
  else if (nd) testo = "Non disponibile";
  else if (straord) testo = "Straordinario";
  else if (mio) testo = "Scelto da te";
  else if (piena) testo = "Al completo";
  else { const l = S.cap - altri.length; testo = l + (l === 1 ? " posto libero" : " posti liberi"); }
  r.st.textContent = testo;
  const nomi = altri.map(titolo).join(", ");
  const d=Number(k.split("-")[0]);
  setHTMLChanged(r.nomi,altri.map(n=>'<span class="slot-person">'+sharedAvatarHTML(n)+esc(titolo(n))+(partecipaServizio(n,d)?srvMark:"")+'</span>').join(", "));
  r.b.setAttribute("aria-label", etichetta(k) + ": " + testo + (nomi ? ", con " + nomi : ""));
}

function disegnaGiorni() {
  $("giorni").classList.toggle("loading", S.caricando || !S.pronto);
  $("giorni").classList.toggle("bloccati", S.bloccati);
  Object.keys(slotRefs).forEach(disegnaSlot);
}

function disegnaHint() {
  const h = $("hint");
  if (S.bloccati) h.textContent = S.volontario ? "I tuoi turni sono consultabili in sola lettura." : "I turni sono in sola lettura. Seleziona il tuo profilo.";
  else if (!S.volontario) h.textContent = "Seleziona il tuo profilo per consultare le disponibilità.";
  else h.textContent = "Seleziona i turni disponibili. Capienza per turno: " + S.cap + " posti.";
}

function disegnaRiepilogo() {
  const box = $("legenda");
  if (!S.volontario) {
    box.innerHTML = "<p>Nessun turno selezionato.</p>";
    return;
  }
  const giorni = (t) => [...S.sel].filter((k) => k.endsWith("-" + t)).sort((a, b) => ordine(a) - ordine(b)).map((k) => GIORNI[+k.split("-")[0]]);
  const riga = (nome, lista) => "<p><strong>" + nome + ":</strong> " + (lista.length ? lista.join(", ") : "nessuno") + "</p>";
  box.innerHTML = riga("Mattine", giorni("M")) + riga("Pomeriggi", giorni("P"));
}

function disegnaBar() {
  disegnaRiepilogo();
  const n = S.sel.size;
  const btn = $("invia");
  if (S.bloccati) {
    $("t1").textContent = "Turni bloccati";
    $("t2").textContent = S.volontario && n ? [...S.sel].sort((a, b) => ordine(a) - ordine(b)).map(breve).join(", ") : "Modifiche non disponibili";
    btn.textContent = "Bloccati";
    btn.disabled = true;
    return;
  }
  if (!S.volontario) {
    $("t1").textContent = "Scegli il tuo nome";
    $("t2").textContent = "";
    btn.textContent = "Invia turni";
    btn.disabled = true;
    return;
  }
  $("t1").textContent = n === 0 ? "Nessun turno scelto" : n + (n === 1 ? " turno scelto" : " turni scelti");
  $("t2").textContent = [...S.sel].sort((a, b) => ordine(a) - ordine(b)).map(breve).join(", ") || (haRiga() ? "Turni già registrati" : "");
  btn.textContent = S.invio ? "Invio…" : (n === 0 && haRiga() ? "Rimuovi i miei turni" : (haRiga() ? "Aggiorna turni" : "Invia turni"));
  btn.disabled = S.invio || S.caricando || !sporco();
}

const minimalAttiva=()=>document.documentElement.dataset.minimal==="1";
function disegnaMinimal(){
  if(!minimalAttiva())return;
  const box=$("min-days"),status=$("min-status");
  if(!S.pronto){
    if(S.errore){box.setAttribute("aria-busy","false");status.textContent="Connessione non disponibile";box.innerHTML='<div class="sg min-empty">Impossibile caricare i turni. <button class="min-primary" type="button" id="min-retry">Riprova</button></div>';$("min-retry").onclick=()=>{S.errore=false;status.textContent="Caricamento programma…";box.setAttribute("aria-busy","true");$("min-retry").disabled=true;avvia();};}
    return;
  }
  box.setAttribute("aria-busy","false");
  status.classList.toggle("definitivo",S.bloccati);
  status.textContent=S.bloccati?"Programma definitivo":"Programma provvisorio · Turni modificabili";
  const oggi=giornoRoma(),domani=spostaData(oggi,1);
  const date=settimanaValida(S.settimana)?GIORNI.map((_,d)=>spostaData(S.settimana,d)):[];
  const minimalHTML=[oggi,domani].map((data,i)=>{
    const d=date.indexOf(data),label=i?"Domani":"Oggi",cls=i?"domani":"oggi";
    const dayName=new Intl.DateTimeFormat("it-IT",{weekday:"long",day:"numeric",month:"long",timeZone:"Europe/Rome"}).format(new Date(data+"T12:00:00Z"));
    const heading='<div class="sg-g">'+dayCalendarIcon(data,d)+'<strong>'+esc(dayName.charAt(0).toUpperCase()+dayName.slice(1))+'</strong><span class="'+cls+'-pill">'+label+'</span></div>';
    if(d<0){const preview=i===1?sundayMondayData(oggi):null;if(preview)return sundayMondayHTML(preview);return '<article class="sg '+cls+'">'+heading+'<div class="min-empty">Programma non disponibile per questa data.</div></article>';}
    if(availabilityHoliday(S.settimana,d))return '<article class="sg avail-holiday-day '+cls+'">'+heading+availabilityHolidayHTML()+'</article>';
    const celle=["M","P"].map(t=>{
      const k=d+"-"+t,nomi=nomiTurno(k),chiuso=S.nonDisp.includes(k)&&!nomi.length;
      const corpo=chiuso?'<span class="sg-vuoto">Nessun turno previsto</span>':nomi.length?nomi.map(n=>'<span class="sg-nome'+(partecipaServizio(n,d)?' servizio':'')+'">'+shiftPersonHTML(n,k,d)+'</span>').join(""):'<span class="sg-vuoto">Nessuno</span>';
      return '<div class="sg-c'+(!chiuso&&nomi.length>S.cap?' strao':'')+'"><div class="sg-e"><span class="sg-ico">'+(t==="M"?SVG_SOLE:SVG_TRAMONTO)+'</span>'+(t==="M"?"Mattina":"Pomeriggio")+(chiuso?"":'<i>'+nomi.length+'/'+S.cap+'</i>')+'</div><div class="sg-n">'+corpo+'</div></div>';
    }).join("");
    return '<article class="sg '+cls+'">'+heading+'<div class="sg-t">'+celle+'</div>'+availabilityHTML(S.settimana,d)+serviziHTML(d,"minimal")+eventiTurniHTML(data,"minimal")+'</article>';
  }).join("");
  const signature=JSON.stringify([S.settimana,oggi,sundayMondayData(oggi),S.slot,S.orari,S.nonDisp,S.cap,S.servizi,S.eventiSettimana,S.disponibilita,S.avatars,S.avatarFrames,careerAvatars,localIdentity?careerPrefs().avatar:"",localIdentity?careerPrefs().frame:""]);
  if(box.dataset.serviceRender!==signature||!box.querySelector(".sg-g")){box.innerHTML=minimalHTML;box.dataset.serviceRender=signature;}
  $("min-updated").textContent="Aggiornato alle "+new Intl.DateTimeFormat("it-IT",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Rome"}).format(S.aggiornato||new Date())+" · Sola lettura";
}
function impostaMinimal(attiva){
  if(attiva&&(S.invio||S.caricando||S.salvando)){toast("Attendi il completamento dell’operazione.","err");return;}
  if(attiva&&sporco()){toast("Salva prima le modifiche ai turni.","err");return;}
  try{localStorage.setItem("turni-minimal",attiva?"1":"0");}catch(e){toast("Preferenza non salvabile su questo dispositivo.","err");}
  if(attiva){
    document.documentElement.dataset.minimal="1";
    clearTimeout(pushPromptTimer);
    disegnaMinimal();
  }else{
    delete document.documentElement.dataset.minimal;
    document.documentElement.classList.add("startup-ready");
    $("startup-splash").hidden=true;
    vaiTab("turni");
    disegnaTutto();mostraTestata();misuraTestata();
    if(S.pushDisponibili)schedulePushPrompt();
  }
  $("settings-minimal").checked=minimalAttiva();
  window.scrollTo(0,0);
}
function disegnaTutto() { betaWeekSummary(); $("srv-plan-item").hidden=!(roleStaff()&&S.pronto&&S.serviziDisponibili&&!ospite());if(supervisore()){supervisorPaint();if(S.prenotazioni?.settimana)void loadFutureWeekEvents(S.prenotazioni.settimana);return;} disegnaPeriodo(); disegnaChips(); disegnaGiorni(); disegnaHint(); disegnaBar(); disegnaStato(); disegnaVistaBloccata(); disegnaVista(); disegnaMinimal(); profRenderBookings(); supervisorPaint();if(supervisore()&&S.prenotazioni?.settimana)void loadFutureWeekEvents(S.prenotazioni.settimana); }

// ---------- azioni ----------
function toggle(k) {
  if(giornoPassato(Number(k.split("-")[0])))return;
  if (S.bloccati) { toast("I turni sono bloccati", "err"); return; }
  if (!S.volontario) {
    toast("Scegli prima il tuo nome", "err");
    const c = $("chips");
    c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake");
    $("sez-chi").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const { piena, nd, mio } = info(k);
  if (nd || (piena && !mio && !S.saved.has(k))) return;
  if (S.sel.has(k)) S.sel.delete(k); else S.sel.add(k);
  disegnaSlot(k);
  disegnaBar();
}

let rivelato = false;
function rivela(mostra) {
  const sezioni = [$("sez-turni"), $("legenda")];
  sezioni.forEach((el) => el.classList.toggle("visibile", mostra));
  if (mostra && !rivelato) {
    rivelato = true;
    setTimeout(() => { if (!window.matchMedia("(min-width:768px) and (min-height:500px)").matches) $("sez-turni").scrollIntoView({ behavior: "smooth", block: "start" }); }, 250);
  }
  if (!mostra) rivelato = false;
}

async function scegli(nome) {
  if (nome === S.volontario || S.caricando || S.invio) return;
  if (sporco() && !await nativeConfirm("Cambiando volontario perderai le modifiche non inviate.",{title:"Cambiare volontario?",danger:true,ok:"Continua"})) return;
  const seq = ++S.seq;
  S.volontario = nome;
  S.sel = new Set();
  S.saved = new Set();
  S.caricando = true;
  rivela(true);
  disegnaTutto();
  try {
    // Qui si controlla la disponibilità aggiornata, nel momento in cui scegli il nome
    const st = await getStato(nome);
    if (seq !== S.seq) return;
    applica(st, true);
  } catch (e) {
    if (seq !== S.seq) return;
    S.volontario = null;
    rivela(false);
    toast(e.message, "err");
  } finally {
    if (seq === S.seq) { S.caricando = false; disegnaTutto(); }
  }
}

async function invia() {
  if (!S.volontario || S.invio || S.bloccati || !sporco()) return;
  const seq = ++S.seq;
  S.invio = true;
  disegnaTutto();
  try {
    const r = await postTurni(S.volontario, [...S.sel]);
    if (r.ok) {
      applica(r, true);
      toast(S.sel.size ? "Turni salvati" : "Turni rimossi", "ok");
    } else if (r.bloccati) {
      // Nel frattempo i turni sono stati bloccati: il server non ha salvato nulla
      applica(r, false);
      toast(r.errore || "I turni sono bloccati.", "err");
    } else if (r.slot) {
      // Conflitto: qualcuno ha preso un turno mentre scegliavi. Il server ha rifiutato tutto.
      applica(r, false);
      const c = (r.conflitti || []).slice().sort((a, b) => ordine(a) - ordine(b));
      c.forEach((k) => S.sel.delete(k));
      toast(c.length
        ? "Nulla è stato salvato: " + c.map(etichetta).join(", ") + (c.length > 1 ? " sono stati presi." : " è stato preso.") + " Scegli altro e reinvia."
        : (r.errore || "Invio non riuscito."), "err");
    } else {
      throw new Error(r.errore || "Invio non riuscito.");
    }
  } catch (e) {
    toast(e.message, "err");
  } finally {
    S.invio = false;
    disegnaTutto();
  }
}

// One completion-driven polling loop; manual refreshes are coalesced, never replay writes.
let pollTimer=null,pollFlight=null,pollQueued=false,pollFailures=0,pollLast=0,pollEpoch=0;
function pollDelay(){
  const successes=netState.samples.filter(x=>x.ok).slice(-8);
  const mean=successes.length?successes.reduce((sum,x)=>sum+x.ms,0)/successes.length:0;
  return Math.min(300000,Math.max(POLL_MS,mean*4)*Math.pow(2,Math.min(pollFailures,3)))+Math.random()*8000;
}
function pollSchedule(delay=pollDelay()){
  clearTimeout(pollTimer);pollTimer=null;
  if(document.hidden||!navigator.onLine||$("net-recovery").open)return;
  pollTimer=setTimeout(()=>{pollTimer=null;void aggiorna(true);},delay);
}
function pollBlocked(){return perfBenchBusy||S.caricando||S.invio||S.salvando||bookingBusy||netState.busy||netState.pending>0;}
function aggiorna(automatic=false){
  if(document.hidden||!navigator.onLine||$("net-recovery").open||senzaIdentita()||!S.pronto)return Promise.resolve(false);
  if(pollFlight||pollBlocked()){
    if(!automatic)pollQueued=true;
    pollSchedule(pollQueued?1500:Math.min(pollDelay(),15000));
    return pollFlight||Promise.resolve(false);
  }
  clearTimeout(pollTimer);pollTimer=null;pollQueued=false;
  const seq=S.seq,epoch=pollEpoch,started=performance.now();
  pollFlight=(async()=>{
    try{
      const st=await getStato(S.volontario,!automatic);
      if(seq!==S.seq||epoch!==pollEpoch||S.invio||S.caricando||S.salvando||bookingBusy){pollQueued=true;return false;}
      applica(st,false);togliPersi();disegnaTutto();profRefreshNext();
      pollFailures=0;pollLast=Date.now();
      if(netState.dismissed&&!netState.uncertain){netState.dismissed=false;netState.fault=null;}
      return true;
    }catch(e){pollFailures=Math.min(pollFailures+1,3);return false;}
    finally{
      pollFlight=null;
      pollSchedule(pollQueued&&!pollFailures?1500:pollDelay());
    }
  })();
  return pollFlight;
}

const splashStart=performance.now();
let splashFinishing=false,splashWaitTimers=[];
function splashPhase(phase,label){
  const el=$("startup-splash");
  if(!el||el.hidden||splashFinishing||minimalAttiva())return;
  el.dataset.phase=phase;
  $("splash-status").textContent=label;
  if(phase==="render"||phase==="done")$("splash-detail").textContent="";
}
function splashWatch(){
  const el=$("startup-splash");if(!el||el.hidden||splashFinishing||minimalAttiva())return;
  if(splashWaitTimers.length)return;
  for(const [ms,copy] of [[5500,"La sincronizzazione richiede più tempo del previsto."],[10000,"Il server o la rete potrebbero essere rallentati."]]){
    splashWaitTimers.push(setTimeout(()=>{
      if(el.hidden||splashFinishing||["render","done"].includes(el.dataset.phase))return;
      el.dataset.wait="long";$("splash-detail").textContent=copy;
    },Math.max(0,ms-(performance.now()-splashStart))));
  }
}
// Status-bar lab: no storage writes, no header geometry or scroll changes.
let iosLabTimer=0,iosLabFrame=0,iosLabOriginalTheme=null,iosLabPanelState="non eseguito";
function iosLabStatus(){
  const root=document.documentElement,h=$("testata"),meta=document.querySelector('meta[name="theme-color"]');
  const panel=$("ojapp-blur-panel");
  return ["iOS: "+IN_IOS+" · standalone: "+giaInstallata(),
    "Pannello: "+iosLabPanelState+(panel?" · presente":" · assente"),
    "Striscia: "+!!$("ios-lab-strip")+" · maschera rimossa",
    "Theme: "+meta.content+" · tinta unita: "+(root.dataset.iosLabSolid==="1"),
    "Sticky top: "+getComputedStyle(h).top+" · scrollY: "+Math.round(window.scrollY),
    "Meta: "+document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content].join("\n");
}
function iosLabPaint(){
  $("ios-lab-info").textContent=iosLabStatus();
  $("ios-lab-summary").textContent=iosLabStatus();
  const root=document.documentElement;
  for(const [name,on] of [["strip",!!$("ios-lab-strip")],["color",iosLabOriginalTheme!==null],["solid",root.dataset.iosLabSolid==="1"]]){
    $("ios-lab-dock").querySelector('[data-ios-lab="'+name+'"]').setAttribute("aria-pressed",String(on));
  }
}
function iosLabClearPanel(){
  clearTimeout(iosLabTimer);cancelAnimationFrame(iosLabFrame);
  $("ojapp-blur-cover")?.remove();$("ojapp-blur-panel")?.remove();iosLabPanelState="non eseguito";
}
function iosLabReset(){
  iosLabClearPanel();$("ios-lab-strip")?.remove();
  const root=document.documentElement;delete root.dataset.iosLabSolid;
  if(iosLabOriginalTheme!==null){document.querySelector('meta[name="theme-color"]').content=iosLabOriginalTheme;iosLabOriginalTheme=null;}
  iosLabPaint();
}
function iosLabPanel(){
  iosLabClearPanel();
  const cover=document.createElement("div"),panel=document.createElement("div");
  cover.id="ojapp-blur-cover";panel.id="ojapp-blur-panel";
  cover.setAttribute("aria-hidden","true");panel.setAttribute("aria-hidden","true");
  document.body.append(cover,panel);void panel.offsetWidth;
  iosLabPanelState="creato";iosLabPaint();
  iosLabFrame=requestAnimationFrame(()=>{
    cover.style.display="block";panel.style.transform="translateX(0%)";
    iosLabPanelState="aperto";iosLabPaint();
    iosLabTimer=setTimeout(()=>{cover.style.display="none";panel.style.transform="translateX(110%)";iosLabPanelState="chiuso, conservato";iosLabPaint();},500);
  });
}
function iosLabInit(){
  if(!IN_IOS||!giaInstallata())return;
  $("ios-lab-card").hidden=false;
  $("ios-lab-launch").onclick=()=>{
    if(!roleAdmin()||!S.pronto||minimalAttiva())return;
    chiudiAdmin();$("ios-lab-dock").hidden=false;iosLabPaint();
  };
  $("ios-lab-dock").addEventListener("click",async e=>{
    const action=e.target.closest("[data-ios-lab]")?.dataset.iosLab;
    if(!action)return;
    const root=document.documentElement,meta=document.querySelector('meta[name="theme-color"]');
    if(action==="close"){iosLabReset();$("ios-lab-dock").hidden=true;return;}
    if(action==="reset"){iosLabReset();return;}
    if(action==="panel"){iosLabPanel();return;}
    if(action==="strip"){const old=$("ios-lab-strip");if(old)old.remove();else{const el=document.createElement("div");el.id="ios-lab-strip";el.setAttribute("aria-hidden","true");document.body.append(el);}}
    if(action==="solid"){if(root.dataset.iosLabSolid)delete root.dataset.iosLabSolid;else root.dataset.iosLabSolid="1";}
    if(action==="color"){if(iosLabOriginalTheme===null){iosLabOriginalTheme=meta.content;meta.content="#075d85";}else{meta.content=iosLabOriginalTheme;iosLabOriginalTheme=null;}}
    if(action==="copy"){try{await navigator.clipboard.writeText(APP_BUILD+"\n"+iosLabStatus());toast("Diagnostica iOS copiata","ok");}catch(e){toast("Copia non disponibile","err");}}
    iosLabPaint();
  });
}
function terminaSplash(errore=false){
  const el=$("startup-splash");
  for(const timer of splashWaitTimers)clearTimeout(timer);splashWaitTimers=[];
  if(!el)return;
  const root=document.documentElement;
  if(minimalAttiva()){el.hidden=true;el.setAttribute("aria-hidden","true");root.classList.add("startup-ready");return;}
  if(el.hidden||splashFinishing)return;
  if(!errore)splashPhase("done","Pronto");
  splashFinishing=true;
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const reveal=!errore&&!reduced&&!senzaIdentita()&&S.pronto;
  root.classList.add("startup-ready");
  if(reveal)root.classList.add("startup-reveal");
  el.classList.add("splash-exit");
  el.setAttribute("aria-hidden","true");
  const finish=()=>{el.hidden=true;if(S.pushDisponibili)schedulePushPrompt();};
  if(reduced||errore)finish();else setTimeout(finish,350);
  if(reveal)setTimeout(()=>root.classList.remove("startup-reveal"),450);
}
function avvia(){if(authStartFlight)return authStartFlight;const task=avviaInternal();authStartFlight=task;task.then(()=>{if(authStartFlight===task)authStartFlight=null;},()=>{if(authStartFlight===task)authStartFlight=null;});return task;}
async function avviaInternal() {
  splashPhase("auth","Verifica dispositivo…");splashWatch();
  if(!await authBootstrap())return false;
  if(senzaIdentita()&&authMode!=="secure")identityLoading();
  $("errore").classList.remove("show");
  try {
    splashPhase("state","Sincronizzazione turni…");
    const st = await getStato(ospite()||senzaIdentita()?null:localIdentity);
    splashPhase("render","Preparazione interfaccia…");
    if(authMode==="secure"){
      if(typeof st.authNome!=="string"||!st.authNome||(st.authNome==="guest"&&st.authRole!=="guest"))throw Error("Identità del server non valida.");
      if(authEnding||!authTokenValid(authToken))return false;
      if(authSuperseded(authToken)){authReloadChanged();return false;}
      localIdentity=st.authNome;try{localStorage.setItem(AUTH_TOKEN_KEY,authToken);localStorage.setItem(AUTH_PROTOCOL_KEY,"1");localStorage.setItem(ID_KEY,localIdentity);if(localStorage.getItem(AUTH_PENDING_KEY)===authToken)localStorage.removeItem(AUTH_PENDING_KEY);}catch(e){authLog("LocalStorage: ripristino dopo verifica server non riuscito");}syncIdentity();
      if(authMode==="secure"&&authTokenValid(authToken)){authBackupWrite(authToken);authPersistRequest();}$("guest-login").textContent=authMode==="secure"?"Disattiva dispositivo":"Accedi come volontario";
      $("auth-activation").hidden=true;$("auth-boot-card").hidden=true;
    }
    const roster=(st.volontari||[]).map(x=>x.nome).filter(n=>typeof n==="string"&&n);
    if(!ospite()&&!senzaIdentita()&&!roster.includes(localIdentity)){localIdentity="";try{localStorage.removeItem(ID_KEY);}catch(e){}syncIdentity();}
    if(senzaIdentita()&&authMode!=="secure"){renderIdentityNames(roster);$("identity-status").textContent=roster.length?"La scelta verrà ricordata su questo dispositivo.":"Nessun profilo disponibile. Puoi entrare come ospite.";}
    S.volontario=ospite()||senzaIdentita()?null:localIdentity;
    if(S.volontario){$("sez-turni").classList.add("visibile");$("legenda").classList.add("visibile");rivelato=true;}
    applica(st, true);
    disegnaTutto();
    terminaSplash();
    authRecoveryWait=false;authRecoveryAuto=0;clearTimeout(authRecoveryTimer);pollFailures=0;pollLast=Date.now();pollSchedule();
    return true;
  } catch (e) {
    terminaSplash(true);
    $("errore-msg").textContent = e.message||"Errore durante il caricamento. Riprova senza disattivare il dispositivo.";
    $("errore").classList.add("show");
    S.errore = true;
    if(authMode==="secure"&&authTokenValid(authToken)&&!authEnding){authRecoveryWait=!supervisore();authLog("Sincronizzazione accesso non riuscita: "+(e.netKind||e.message||"risposta non valida"));if(authRecoveryWait)authScheduleRecovery();}
    if(authMode==="secure"&&senzaIdentita()){authScreen("boot",e.message);}else if(senzaIdentita()){$("identity-names").setAttribute("aria-busy","false");identityChoice="";$("identity-continue").disabled=true;$("identity-continue").textContent="Continua";$("identity-status").textContent="Impossibile caricare i volontari. Riprova o entra come ospite.";const retry=document.createElement("button");retry.className="id-secondary";retry.textContent="Riprova";retry.onclick=()=>{retry.remove();avvia();};$("identity-names").replaceChildren(retry);}
    if(!ospite()&&!senzaIdentita())disegnaAvvisi();
    disegnaMinimal();
    return false;
  }
}

// ---------- vista completa ----------
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const p2 = (n) => String(n).padStart(2, "0");
const quando = (d) => p2(d.getDate()) + "/" + p2(d.getMonth() + 1) + "/" + d.getFullYear() + " alle " + p2(d.getHours()) + ":" + p2(d.getMinutes());
const nomiTurno = (k) => (S.slot[k] || []).slice().sort((a, b) => a.localeCompare(b, "it"));
let apertoDa = null,vistaWeek="current",vistaActiveWeek="",vistaExplicitChoice=false;
const vistaOverrides=new Map();
function vistaOverride(d,create=false){
  const week=vistaData().week||"",key=week+":"+d;
  if(create&&!vistaOverrides.has(key))vistaOverrides.set(key,{holiday:false,permits:new Set()});
  return vistaOverrides.get(key)||{holiday:false,permits:new Set()};
}
function vistaCustomPaint(){
  const day=$("vista-custom-day"),d=Number(day.value)||0, data=vistaData();
  day.replaceChildren(...GIORNI.map((g,i)=>new Option(g+(data.week?" "+dataIT(spostaData(data.week,i)).slice(0,5):""),String(i))));
  day.value=String(d);
  const ov=vistaOverride(d),holiday=$("vista-custom-holiday");
  holiday.checked=ov.holiday;
  const names=[...new Set([...S.volontari.map(v=>v.nome),...vistaNames(data,d+"-M"),...vistaNames(data,d+"-P")])].sort((a,b)=>a.localeCompare(b,"it"));
  $("vista-custom-people").replaceChildren(...names.map(n=>{
    const label=document.createElement("label"),box=document.createElement("input");
    box.type="checkbox";box.checked=ov.permits.has(n);box.disabled=ov.holiday;
    box.onchange=()=>{const p=vistaOverride(d,true).permits;if(box.checked)p.add(n);else p.delete(n);vistaExportRefresh();};
    label.append(box,document.createTextNode(" "+titolo(n)));return label;
  }));
}
function vistaNextAvailable(){const p=S.prenotazioni;return bookingV2()&&!!p?.settimana&&!!p.slot&&(p.aperte||S.disponibilitaProtocol||Object.values(p.slot).some(a=>Array.isArray(a)&&a.length>0));}
function vistaData(){
  const next=vistaWeek==="next"&&vistaNextAvailable(),p=S.prenotazioni;
  return {next,week:next?p.settimana:S.settimana,slot:next?p.slot:S.slot,orari:next?(p.orari||{}):(S.orari||{})};
}
function vistaNames(data,k){return (data.slot?.[k]||[]).slice().sort((a,b)=>a.localeCompare(b,"it"));}
function vistaSelectWeek(which){if(which==="next"&&vistaWeek!=="next"&&!ospite())$("vista-events").checked=true;vistaExplicitChoice=true;vistaWeek=which==="next"&&vistaNextAvailable()?"next":"current";disegnaVista();}
function disegnaVista() {
  const vista = $("vista");
  if (!vista.classList.contains("aperta")) return;
  if(vistaActiveWeek!==S.settimana){vistaActiveWeek=S.settimana;vistaExplicitChoice=false;}
  const available=vistaNextAvailable();
  if(!available)vistaWeek="current";else if(!vistaExplicitChoice)vistaWeek="next";
  const data=vistaData();
  const period=$("u4-export-period");if(period)period.textContent=data.week?periodoSettimana(data.week):"";
  $("vista-week-toggle").hidden=!available;
  $("vista-current").setAttribute("aria-pressed",String(!data.next));
  $("vista-next").setAttribute("aria-pressed",String(data.next));
  $("vista-services").disabled=false;$("vista-events").disabled=ospite();
  vistaCustomPaint();vistaExportRefresh();vistaEventsStatus();if(data.next&&!ospite())void loadFutureWeekEvents(data.week);
}


let vistaImageKey="",vistaImageBlob=null,vistaImagePromise=null,vistaExportBusy=false;
function vistaSnapshot(){
  const data=vistaData(),withServices=$("vista-services").checked,withEvents=$("vista-events").checked&&!ospite();
  const days=GIORNI.map((g,d)=>{
    const date=data.week?spostaData(data.week,d):"";
    const manual=vistaOverride(d),real=availabilityAbsences(data.week,d),ov={holiday:manual.holiday||availabilityHoliday(data.week,d),permits:new Set([...manual.permits,...Object.keys(real)])};
    const shifts=["M","P"].map(t=>{
      const k=d+"-"+t,people=ov.holiday?[]:vistaNames(data,k).filter(n=>!ov.permits.has(n)).map(n=>({name:titolo(n),time:String(bookingTimeLabel(k,n,data.orari)||"").replace(/\s*[-–—]\s*/g,"–")}));
      return {closed:S.nonDisp.includes(k)&&!people.length,people};
    });
    const extra=[];
    if(withServices)for(const e of serviziGiorno(d,data.week))extra.push({type:"service",label:"Servizio · "+e.ora+" · "+e.volontari.map(titolo).join(", ")});
    if(withEvents)for(const e of weekCalendarEvents(data.week,date))extra.push({type:"event",label:(e.modalita==="time"?e.ora+" · ":e.modalita==="all"?"Tutto il giorno · ":"")+e.titolo});
    if(!ov.holiday)for(const tipo of ["Permesso","Malattia","Assenza","Assente"]){const names=[...ov.permits].filter(n=>(real[n]||"Permesso")===tipo).sort((a,b)=>a.localeCompare(b,"it"));if(names.length)extra.unshift({type:"permit",label:tipo+" · "+names.map(titolo).join(", ")});}
    return {day:g,date,shifts,extra,holiday:ov.holiday};
  });
  return {next:data.next,week:data.week,days,theme:$("vista").dataset.vistaTema||"light",hd:$("vista-hd").getAttribute("aria-pressed")==="true",updated:quando(S.aggiornato||new Date()),status:data.next?"Programma prossima settimana":S.bloccati?"Programma definitivo":"Programma settimanale"};
}
function vistaRender(){
  const snap=vistaSnapshot(),logo=$("vista-logo-source");
  const key=JSON.stringify(snap)+":"+!!(logo.complete&&logo.naturalWidth);
  if(key===vistaImageKey&&vistaImagePromise)return vistaImagePromise;
  const canvas=$("vista-canvas"),ctx=canvas.getContext("2d");if(!ctx)throw Error("Rendering non disponibile.");
  const W=540,scale=snap.hd?4:2,p=16,dayW=82,colW=(W-2*p-dayW)/2;
  const dark=snap.theme==="dark";
  const C=dark?{paper:"#0b131a",row:"#131f29",alt:"#1a2934",line:"#354957",ink:"#f2f7fa",sub:"#b9c9d4",date:"#c8eaff",am:"#463b21",amInk:"#ffe29b",pm:"#173a57",pmInk:"#b6dafe",time:"#8bd9ff",service:"#482b30",serviceInk:"#ffb2ac",event:"#173b59",eventInk:"#bedfff"}:{paper:"#ffffff",row:"#ffffff",alt:"#f0f5f9",line:"#d0dce5",ink:"#172c3c",sub:"#526675",date:"#143b58",am:"#fff0c7",amInk:"#805000",pm:"#deedfc",pmInk:"#215f9c",time:"#075e94",service:"#fce5e3",serviceInk:"#9f2424",event:"#e3efff",eventInk:"#164e96"};
  const font=(size,weight=500)=>weight+" "+size+"px system-ui, -apple-system, sans-serif";
  function wrap(text,max,size,weight=500){
    ctx.font=font(size,weight);const out=[];let line="";
    for(const word of String(text).split(/\s+/)){
      if(!word)continue;
      if(ctx.measureText(line?line+" "+word:word).width<=max){line=line?line+" "+word:word;continue;}
      if(line){out.push(line);line="";}
      let chunk="";for(const ch of word){if(chunk&&ctx.measureText(chunk+ch).width>max){out.push(chunk);chunk="";}chunk+=ch;}line=chunk;
    }
    if(line)out.push(line);return out.length?out:[""];
  }
  const plan=snap.days.map(d=>{
    const shifts=d.shifts.map(sh=>({closed:sh.closed,people:sh.people.map(n=>({name:wrap(n.name,colW-24,20,700),time:n.time?wrap(n.time,colW-24,15,650):[]}))}));
    const heights=shifts.map(sh=>sh.people.reduce((sum,n)=>sum+n.name.length*25+n.time.length*19+6,0));
    const extra=d.extra.map(e=>({...e,lines:wrap(e.label,W-2*p-36,15,650)}));
    return {...d,shifts,extra,h:Math.max(72,...heights.map(v=>v+18))};
  });
  const title="Turni SCU";
  const period=snap.week?periodoSettimana(snap.week):"Settimana non impostata";
  const headH=128,tableH=38,footH=54;
  const H=headH+tableH+plan.reduce((sum,d)=>sum+d.h+d.extra.reduce((a,e)=>a+e.lines.length*20+14,0),0)+footH;
  if(H*scale>16000||W*scale*H*scale>26000000)throw Error("Prospetto troppo lungo per questa risoluzione. Disattiva HD o gli eventi.");
  canvas.width=W*scale;canvas.height=H*scale;ctx.setTransform(scale,0,0,scale,0,0);ctx.textBaseline="top";
  const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  const text=(v,x,y,size,color,weight=500)=>{ctx.font=font(size,weight);ctx.fillStyle=color;ctx.fillText(String(v),x,y);};
  rect(0,0,W,H,C.paper);const headerGradient=ctx.createLinearGradient(0,0,W,headH*.27);headerGradient.addColorStop(0,"#076aa3");headerGradient.addColorStop(.6,"#0b8fd0");headerGradient.addColorStop(1,"#2bb7f0");rect(0,0,W,headH-4,headerGradient);rect(0,headH-4,W,4,"#facc15");
  const hasLogo=logo.complete&&logo.naturalWidth>0,tx=hasLogo?84:20;
  if(hasLogo){const ratio=Math.min(54/logo.naturalWidth,62/logo.naturalHeight);ctx.drawImage(logo,18,19,logo.naturalWidth*ratio,logo.naturalHeight*ratio);}
  text("MISERICORDIA DI MARINEO",tx,16,14,"#ffdf55",800);
  text(title,tx,38,28,"#ffffff",800);
  text(period,tx,75,18,"#ffffff",650);
  text("Servizio Civile Universale",tx,100,14,"#c6e4f5",500);
  let y=headH;rect(p,y,dayW,tableH,C.alt);rect(p+dayW,y,colW,tableH,C.am);rect(p+dayW+colW,y,colW,tableH,C.pm);
  text("Giorno",p+10,y+10,14,C.sub,700);text("Mattina",p+dayW+12,y+9,17,C.amInk,800);text("Pomeriggio",p+dayW+colW+12,y+9,17,C.pmInk,800);y+=tableH;
  for(let i=0;i<plan.length;i++){
    const d=plan[i],bg=i%2?C.alt:C.row;
    rect(p,y,W-2*p,d.h,bg);rect(p,y, W-2*p,1,C.line);
    rect(p+dayW,y,1,d.h,C.line);rect(p+dayW+colW,y,1,d.h,C.line);
    text(d.day.slice(0,3).toUpperCase(),p+10,y+12,14,C.sub,750);
    text(d.date?d.date.slice(8,10):"—",p+10,y+31,31,C.date,800);
    if(d.holiday){rect(p+dayW+1,y+1,2*colW-1,d.h-1,dark?"#482b30":"#fce5e3");ctx.font=font(22,800);text("FESTIVO",p+dayW+(2*colW-ctx.measureText("FESTIVO").width)/2,y+(d.h-26)/2,22,C.serviceInk,800);}
    else for(let j=0;j<2;j++){
      const sh=d.shifts[j],x=p+dayW+j*colW+12;let cy=y+10;
      if(sh.closed||!sh.people.length){text(sh.closed?"Nessun turno":"—",x,cy+9,17,C.sub,600);continue;}
      for(const n of sh.people){
        for(const line of n.name){text(line,x,cy,20,C.ink,700);cy+=25;}
        for(const line of n.time){text(line,x,cy,15,C.time,650);cy+=19;}
        cy+=6;
      }
    }
    y+=d.h;
    for(const e of d.extra){const h=e.lines.length*20+14;rect(p,y,W-2*p,h,e.type==="permit"?C.am:e.type==="service"?C.service:C.event);rect(p,y,4,h,e.type==="permit"?"#d99b18":e.type==="service"?"#ef4444":"#3b82f6");let ey=y+7;for(const line of e.lines){text(line,p+16,ey,15,e.type==="permit"?C.amInk:e.type==="service"?C.serviceInk:C.eventInk,650);ey+=20;}y+=h;}
  }
  rect(p,y,W-2*p,1,C.line);text(snap.status,p,y+10,14,C.ink,750);text("Aggiornato il "+snap.updated,p,y+30,12,C.sub,500);
  $("vista-accessible").textContent=snap.days.map(d=>d.day+" "+d.date+": "+(d.holiday?"Festivo":d.shifts.map((sh,i)=>(i?"Pomeriggio: ":"Mattina: ")+(sh.closed?"Nessun turno previsto":sh.people.map(n=>n.name+(n.time?" "+n.time:"")).join(", ")||"Nessuno")).join("; "))+" "+d.extra.map(e=>e.label).join("; ")).join("\n");
  vistaImageKey=key;vistaImageBlob=null;
  vistaImagePromise=new Promise((resolve,reject)=>canvas.toBlob(blob=>{if(!blob){reject(Error("Immagine non generata."));return;}if(vistaImageKey===key)vistaImageBlob=blob;resolve(blob);},"image/png"));
  vistaImagePromise.catch(()=>{if(vistaImageKey===key){vistaImageKey="";vistaImagePromise=null;}});
  return vistaImagePromise;
}
function vistaEventsStatus(){const el=$("vista-events-status"),data=vistaData();const state=data.next&&!ospite()&&$("vista-events").checked?futureEventsState(data.week):"ready";el.hidden=state==="ready";el.textContent=state==="loading"?"Caricamento eventi della prossima settimana…":"Eventi non disponibili: il prospetto potrebbe essere incompleto.";}
function vistaExportStatus(message){$("vista-export-status").textContent=message;}
function vistaFilename(){return "turni-"+(vistaData().week||"settimana")+".png";}
function vistaExportRefresh(){try{vistaRender();vistaExportStatus("");}catch(e){vistaImageKey="";vistaImagePromise=null;vistaImageBlob=null;vistaExportStatus(e.message);}}
async function vistaCopyImage(){
  if(vistaExportBusy)return;
  vistaExportBusy=true;
  try{
    if(!navigator.clipboard?.write||typeof ClipboardItem==="undefined")throw Error("Copia immagine non supportata: usa Condividi o Salva PNG.");
    const promise=vistaRender();
    // Call clipboard.write within the original click, including Safari.
    await navigator.clipboard.write([new ClipboardItem({"image/png":vistaImageBlob||promise})]);
    vistaExportStatus("Immagine copiata negli appunti.");toast("Immagine copiata","ok");
  }catch(e){vistaExportStatus("Copia non riuscita. Usa Condividi o Salva PNG.");}
  finally{vistaExportBusy=false;}
}
async function vistaDownload(){
  if(vistaExportBusy)return;vistaExportBusy=true;
  try{const name=vistaFilename(),blob=await vistaRender(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);vistaExportStatus("PNG generato.");}
  catch(e){vistaExportStatus(e.message);}finally{vistaExportBusy=false;}
}
async function vistaShare(){
  if(vistaExportBusy)return;vistaExportBusy=true;
  try{
    const blob=vistaImageBlob;if(!blob){vistaExportStatus("Immagine in preparazione. Tocca nuovamente Condividi.");vistaRender();return;}
    const file=new File([blob],vistaFilename(),{type:"image/png"});
    if(!navigator.share||!navigator.canShare?.({files:[file]})){vistaExportStatus("Condivisione non supportata. Usa Copia immagine o Salva PNG.");return;}
    await navigator.share({files:[file]});vistaExportStatus("");
  }catch(e){if(e.name!=="AbortError")vistaExportStatus("Condivisione non riuscita. Usa Salva PNG.");}finally{vistaExportBusy=false;}
}

function impostaTemaVista(tema){
  const light=tema==="light";
  $("vista").dataset.vistaTema=light?"light":"dark";
  $("vista-sole").hidden=light;
  $("vista-luna").hidden=!light;
  const label=light?"Passa al tema scuro":"Passa al tema chiaro";
  $("vista-tema").setAttribute("aria-label",label);$("vista-tema").title=label;
  if($("vista").classList.contains("aperta"))vistaExportRefresh();
}
function apriVista() {
  if (!S.pronto) { toast("Sto ancora caricando i turni…"); return; }
  apertoDa = document.activeElement;
  const vista = $("vista");
  vista.classList.remove("pulita");
  vistaOverrides.clear();$("vista-custom-day").value="0";$("vista-custom").hidden=true;$("vista-custom").style.display="none";$("vista-custom-toggle").setAttribute("aria-expanded","false");
  vistaActiveWeek=S.settimana;vistaExplicitChoice=false;vistaWeek=vistaNextAvailable()?"next":"current";if(vistaWeek==="next"&&!ospite())$("vista-events").checked=true;
  impostaTemaVista("light");
  vistaExportStatus("");
  vista.classList.add("aperta");
  vista.scrollTop = 0;
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  disegnaVista();
  $("vista-chiudi").focus();
  aggiorna(true); // riutilizza lo snapshot condiviso durante l’apertura del prospetto
}

function chiudiVista() {
  $("vista").classList.remove("aperta", "pulita");
  document.body.style.overflow = "";
  $("app").inert = false;
  if (apertoDa && apertoDa.focus) apertoDa.focus();
}

function testoCondiviso() {
  const data=vistaData();
  const righe = ["*Turni SCU – Misericordia di Marineo*", data.week ? "Settimana: " + periodoSettimana(data.week) : "", "Aggiornato il " + quando(S.aggiornato || new Date()), data.next?"Programma prossima settimana":bookingV2()?"Programma settimanale":S.bloccati ? "Turni bloccati" : "Turni ancora modificabili", ""];
  GIORNI.forEach((g, d) => {
    righe.push("*" + g + (data.week ? " " + dataIT(spostaData(data.week, d)).slice(0, 5) : "") + "*");
    ["M", "P"].forEach((t) => {
      const k = d + "-" + t;
      const elenco = availabilityHoliday(data.week,d)?"FESTIVO":(vistaNames(data,k).map(n=>titolo(n)+(bookingTimeLabel(k,n,data.orari)?" ("+bookingTimeLabel(k,n,data.orari)+")":"")).join(", ") || "—");
      righe.push((t === "M" ? "Mattina" : "Pomeriggio") + ": " + elenco);
    });
    if(!availabilityHoliday(data.week,d))for(const [n,t] of Object.entries(availabilityAbsences(data.week,d)))righe.push(t+" · "+titolo(n));
    righe.push("");
  });
  return righe.join("\n").trim();
}

async function copiaTesto() {
  const testo = testoCondiviso();
  try {
    await navigator.clipboard.writeText(testo);
    toast("Testo copiato. Incollalo in chat.", "ok");
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = testo;
    ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) { /* niente */ }
    ta.remove();
    toast(ok ? "Testo copiato. Incollalo in chat." : "Copia non riuscita", ok ? "ok" : "err");
  }
}

// ---------- tema ----------
function syncThemeChrome(){
  const root=document.documentElement;
  const color=getComputedStyle(root).getPropertyValue("--u4-bg").trim()||
    (root.dataset.tema==="light"?"#f3f6fb":"#0b1422");
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta.content!==color)meta.content=color;
}
function impostaTema(t, salva) {
  document.documentElement.dataset.tema = t;

  $("settings-dark").checked=t!=="light";
  if(salva&&localIdentity&&!ospite()){const p=careerPrefs();if(p.theme)careerSave({...p,theme:""});document.documentElement.dataset.careerTheme="";}
  if (salva) { try { localStorage.setItem("turni-tema", t); } catch (e) { /* tema non salvato */ } }
  $("settings-theme-detail").textContent="Usa il tema scuro.";
  syncThemeChrome();
}

// ---------- installazione come app ----------
const SVG_CONDIVIDI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 11H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
const UA = navigator.userAgent;
// iPadOS si presenta come "Macintosh" ma ha lo schermo touch
const IN_IOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
if(IN_IOS)document.documentElement.dataset.iosSticky="1";
const IN_MAC_SAFARI = !IN_IOS && /Macintosh/.test(UA) && /Safari/.test(UA) && !/Chrome|Chromium|Edg|OPR|Firefox|FxiOS|CriOS/.test(UA);
let promptInstall = null; // evento di Chrome / Edge / Android / Samsung Internet
let guidaDa = null;

const giaInstallata = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

function aggiornaInstall() {
  $("installa").hidden = giaInstallata() || !(promptInstall || IN_IOS || IN_MAC_SAFARI);
}

function apriGuida() {
  const passi = IN_IOS
    ? ["Tocca il pulsante <strong>Condividi</strong> " + SVG_CONDIVIDI + " nella barra di Safari (in basso su iPhone, in alto su iPad).",
       "Scorri il menu e tocca <strong>Aggiungi alla schermata Home</strong>.",
       "Tocca <strong>Aggiungi</strong>: l'icona compare tra le tue app e si apre a schermo intero."]
    : ["Nel menu <strong>File</strong> scegli <strong>Aggiungi al Dock…</strong> (oppure tocca <strong>Condividi</strong> " + SVG_CONDIVIDI + " nella barra).",
       "Conferma con <strong>Aggiungi</strong>: l'app compare nel Dock e si apre in una finestra tutta sua."];
  $("guida-sotto").textContent = IN_IOS ? "Su iPhone e iPad si fa in tre tocchi dal menu di Safari." : "Serve Safari 17 o successivo.";
  $("guida-passi").innerHTML = passi.map((t) => "<li><span>" + t + "</span></li>").join("");
  $("guida-nota").textContent = IN_IOS ? "Se non vedi l'opzione, apri questa pagina con Safari." : "";
  guidaDa = document.activeElement;
  $("guida").classList.add("aperta");
  $("guida-chiudi").focus();
}

function chiudiGuida() {
  $("guida").classList.remove("aperta");
  if (guidaDa && guidaDa.focus) guidaDa.focus();
}

async function installa() {
  if (!promptInstall) { apriGuida(); return; }
  const evento = promptInstall;
  promptInstall = null; // il prompt si può usare una volta sola
  aggiornaInstall();
  try {
    evento.prompt();
    await evento.userChoice;
  } catch (e) { /* prompt chiuso o non disponibile */ }
}

// L'evento può arrivare prima che la pagina sia pronta: ascolto subito
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); promptInstall = e; aggiornaInstall(); });
window.addEventListener("appinstalled", () => { promptInstall = null; aggiornaInstall(); toast("App installata", "ok"); });

// ---------- bacheca avvisi ----------
const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const SVG_MATITA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
const SVG_CESTINO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>';
const SVG_CAMPANA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
const VISTI_KEY = "turni-avvisi-visti";

const leggiVisti = () => { try { return Number(localStorage.getItem(VISTI_KEY)) || 0; } catch (e) { return 0; } };
const tsAvviso = (a) => Date.parse(a.creato) || 0;

function quandoBreve(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const ora = p2(d.getHours()) + ":" + p2(d.getMinutes());
  const oggi = new Date();
  const ieri = new Date();
  ieri.setDate(oggi.getDate() - 1);
  if (d.toDateString() === oggi.toDateString()) return "oggi alle " + ora;
  if (d.toDateString() === ieri.toDateString()) return "ieri alle " + ora;
  return d.getDate() + " " + MESI[d.getMonth()] + (d.getFullYear() !== oggi.getFullYear() ? " " + d.getFullYear() : "") + " alle " + ora;
}

// Testo sicuro: tutto è escapato, e solo gli indirizzi http(s) diventano link
function linkifica(testo) {
  let out = "", ultimo = 0, m;
  const re = /https?:\/\/[^\s<>"']+/g;
  while ((m = re.exec(testo))) {
    let url = m[0], coda = "";
    const t = url.match(/[.,;:!?)\]]+$/);
    if (t) { coda = t[0]; url = url.slice(0, -coda.length); }
    out += esc(testo.slice(ultimo, m.index)) + '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + "</a>" + esc(coda);
    ultimo = m.index + m[0].length;
  }
  return out + esc(testo.slice(ultimo));
}

function coloreAutore(nome) {
  let h = 0;
  for (const c of nome) h = (h * 31 + c.charCodeAt(0)) % 360;
  return "hsl(" + h + " 48% 30%)";
}

function cardAvviso(a) {
  const nuovo = S.tab === "avvisi" && tsAvviso(a) > S.visteFino && !S.propri.has(a.id);
  const anima = S.disegnati && !S.idRend.has(a.id);
  const conferma = S.confermaId === a.id;
  const quando = quandoBreve(a.creato) + (a.modificato ? ", modificato" : "");
  const autore = a.autore || "Anonimo";
  return '<article class="avviso' + (nuovo ? " nuovo" : "") + (anima ? " anima" : "") + '" data-id="' + esc(a.id) + '">' +
    '<div class="av-testa">' +
      '<span class="av-iniz" style="background:' + coloreAutore(autore) + '" aria-hidden="true">' + esc(autore.charAt(0).toUpperCase()) + "</span>" +
      '<div class="av-chi"><strong>' + esc(autore) + "</strong><span>" + esc(quando) + "</span>" + (nuovo ? '<span class="nuovo-pill">Nuovo</span>' : "") + "</div>" +
      (authMode!=="secure"||avvisoProprio(a)?'<div class="av-az">' +
        '<button type="button" class="mini" data-az="modifica" aria-label="Modifica avviso">' + SVG_MATITA + "</button>" +
        (conferma
          ? '<button type="button" class="mini conferma" data-az="elimina" aria-label="Conferma eliminazione">Elimina?</button>'
          : '<button type="button" class="mini" data-az="elimina" aria-label="Elimina avviso">' + SVG_CESTINO + "</button>") +
      "</div>":"") +
    "</div>" +
    (a.titolo ? '<h2 class="av-titolo">' + esc(a.titolo) + "</h2>" : "") +
    '<p class="av-testo">' + linkifica(a.testo) + "</p>" +
    "</article>";
}

function disegnaAvvisi() {
  const box = $("lista-avvisi");
  if (!S.avvisi) {
    box.innerHTML = S.errore
      ? '<div class="vuoto">' + SVG_CAMPANA + '<strong>Non riesco a caricare gli avvisi</strong><p>Controlla la connessione.</p><button type="button" id="av-riprova">Riprova</button></div>'
      : '<div class="sk-card"></div>'.repeat(3);
    return;
  }
  if (!S.avvisi.length) {
    box.innerHTML = '<div class="vuoto">' + SVG_CAMPANA + "<strong>Nessun avviso</strong><p>Non ci sono comunicazioni da mostrare.</p></div>";
  } else {
    box.innerHTML = S.avvisi.map(cardAvviso).join("");
    S.avvisi.forEach((a) => S.idRend.add(a.id));
  }
  S.disegnati = true;
}

// Inbox read state is local and scoped to the signed-in volunteer.
let inboxMode="notices",requestSeenIdentity="",requestSeen=new Set();
function inboxSeen(){
 const identity=String(localIdentity||"legacy");
 if(requestSeenIdentity!==identity){requestSeenIdentity=identity;requestSeen=new Set();try{const data=JSON.parse(localStorage.getItem("turni-inbox-requests-v1:"+identity)||"[]");if(Array.isArray(data))requestSeen=new Set(data.map(String));}catch(e){}}
 return requestSeen;
}
function inboxUnreadRequests(){const seen=inboxSeen();return (S.richieste||[]).filter(r=>r.stato==="aperta"&&!seen.has(String(r.id)));}
function inboxMarkRequests(){
 const seen=inboxSeen();for(const r of S.richieste||[])seen.add(String(r.id));
 try{localStorage.setItem("turni-inbox-requests-v1:"+requestSeenIdentity,JSON.stringify([...seen].slice(-2000)));}catch(e){}
}
function inboxPaint(){
 const host=$("inbox-switch");if(!host)return;
 const allowed=!ospite()&&!senzaIdentita()&&!supervisore();
 host.hidden=!allowed;
 $("lista-avvisi").hidden=allowed&&inboxMode==="requests";
 $("sez-richieste").hidden=!allowed||inboxMode!=="requests";
 host.querySelectorAll("[data-inbox]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.inbox===inboxMode)));
 const n=inboxUnreadRequests().length,el=$("inbox-request-count");el.hidden=!n;el.textContent=n>9?"9+":String(n);
}
function inboxSelect(mode){
 inboxMode=mode==="requests"?"requests":"notices";
 if(S.tab==="avvisi"&&!document.hidden&&!$("app").inert){if(inboxMode==="requests"){inboxMarkRequests();disegnaRichieste();}else{S.visteFino=leggiVisti();disegnaAvvisi();segnaVisti();}}
 inboxPaint();aggiornaBadge();
}
$("inbox-switch").addEventListener("click",e=>{const b=e.target.closest("[data-inbox]");if(b)inboxSelect(b.dataset.inbox);});
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&S.tab==="avvisi"&&!$("app").inert)inboxSelect(inboxMode);});
function aggiornaBadge() {
  const b = $("badge-avvisi");
  const visti = leggiVisti();
  const notices = !S.avvisi ? 0 : S.avvisi.filter(a=>tsAvviso(a)>visti).length;
  const requests=inboxUnreadRequests().length;
  const n=notices+requests;
  const noticeCount=$("inbox-notice-count");noticeCount.hidden=!notices;noticeCount.textContent=notices>9?"9+":String(notices);
  inboxPaint();
  b.hidden = n === 0;
  b.textContent = n > 9 ? "9+" : String(n);
  $("tab-avvisi").setAttribute("aria-label", "Avvisi" + (n ? ", " + n + (n === 1 ? " nuovo" : " nuovi") : ""));
}

function segnaVisti() {
  if (!S.avvisi || !S.avvisi.length) { aggiornaBadge(); return; }
  const max = Math.max.apply(null, S.avvisi.map(tsAvviso));
  if (max > leggiVisti()) { try { localStorage.setItem(VISTI_KEY, String(max)); } catch (e) { /* non salvato */ } }
  aggiornaBadge();
}

function impostaAvvisi(lista, silenzioso) {
  const firma = JSON.stringify(lista);
  if (firma === S.avvisiFirma) return;
  S.avvisiFirma = firma;
  if (!silenzioso && S.avvisi && S.tab !== "avvisi") {
    const prima = new Set(S.avvisi.map((a) => a.id));
    if (lista.some((a) => !prima.has(a.id) && !S.propri.has(a.id))) toast("Nuovo avviso in bacheca");
  }
  S.avvisi = lista;
  S.confermaId = S.confermaId && lista.some((a) => a.id === S.confermaId) ? S.confermaId : null;
  disegnaAvvisi();
  if (S.tab === "avvisi" && inboxMode==="notices" && !document.hidden && !$("app").inert) segnaVisti(); else aggiornaBadge();
}

async function avvisoApi(corpo) {
  if (DEMO) return demoAvviso(corpo);
  const r = await fetchJson(URL_SCRIPT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(r.errore || "Operazione non riuscita.");
  return r;
}

let timerConferma;
async function chiediElimina(id) {
  if (S.confermaId !== id) {
    // primo tocco: il cestino diventa "Elimina?" per qualche secondo
    S.confermaId = id;
    disegnaAvvisi();
    const bottone = $("lista-avvisi").querySelector('[data-id="' + id + '"] [data-az="elimina"]');
    if (bottone) bottone.focus();
    clearTimeout(timerConferma);
    timerConferma = setTimeout(() => { S.confermaId = null; disegnaAvvisi(); }, 3500);
    return;
  }
  clearTimeout(timerConferma);
  S.confermaId = null;
  try {
    const r = await avvisoApi({ azione: "avviso_elimina", id });
    impostaAvvisi(r.avvisi, true);
    toast("Avviso eliminato", "ok");
  } catch (e) {
    toast(e.message, "err");
    disegnaAvvisi();
    aggiorna();
  }
}

// ---------- cassetto per scrivere / modificare ----------
let scriviIniziale = "";
let scriviDa = null;
let trascina = null;
function avvisoProprio(a){return typeof a.proprio==="boolean"?a.proprio:String(a.autore||"").trim().toUpperCase()===localIdentity;}
function avvisoFirma(anonimo){$("f-autore").value=anonimo?"Anonimo":titolo(localIdentity);$("f-anonimo").setAttribute("aria-pressed",String(anonimo));$("f-anonimo").setAttribute("aria-label",anonimo?"Usa il mio nome":"Pubblica come anonimo");$("f-anonimo-info").setAttribute("aria-hidden",String(!anonimo));}
$("f-anonimo").onclick=()=>{if(!S.salvando&&anonymousNotices)avvisoFirma($("f-anonimo").getAttribute("aria-pressed")!=="true");};
const valoriForm = () => JSON.stringify([$("f-autore").value.trim(), $("f-titolo").value.trim(), $("f-testo").value.trim()]);
const sporcoScrivi = () => valoriForm() !== scriviIniziale;

function contaTesto() {
  const n = $("f-testo").value.length;
  $("f-conta").textContent = n + "/1000";
  $("f-conta").classList.toggle("limite", n > 900);
}
function autoAltezza() {
  const t = $("f-testo");
  t.style.height = "auto";
  t.style.height = Math.min(Math.max(t.scrollHeight + 2, 112), Math.round(window.innerHeight * 0.34)) + "px";
}

function apriScrivi(id) {
  if(ospite()||senzaIdentita())return;
  const a = id ? (S.avvisi || []).find((x) => x.id === id) : null;
  if (id && !a) { toast("Questo avviso non esiste più", "err"); return; }
  S.modificaId = a ? a.id : null;
  let firma = "";
  try { firma = localStorage.getItem("turni-firma") || ""; } catch (e) { /* niente firma salvata */ }
  $("scrivi-titolo").textContent = a ? "Modifica avviso" : "Nuovo avviso";
  $("sh-invia").textContent = a ? "Salva" : "Pubblica";
  if(authMode==="secure"&&a&&!avvisoProprio(a)){toast("Puoi modificare solo i tuoi avvisi.","err");return;}
  $("f-anonimo").hidden=!anonymousNotices;
  avvisoFirma(anonymousNotices&&!!a?.anonimo);
  $("f-autore").readOnly=true;
  $("f-titolo").value = a ? a.titolo : "";
  $("f-testo").value = a ? a.testo : "";
  $("sh-errore").textContent = "";
  scriviIniziale = valoriForm();
  contaTesto();
  scriviDa = document.activeElement;
  const el = $("scrivi");
  el.classList.remove("chiude");
  el.classList.add("aperta");
  $("sh-foglio").style.transform = "";
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  autoAltezza();
  // il focus deve partire subito, dentro il tocco: altrimenti su iPhone la tastiera non si apre
  const t = $("f-testo");
  const campo = $("f-autore").value ? t : $("f-autore");
  campo.focus({ preventScroll: true });
  if (campo === t) t.setSelectionRange(t.value.length, t.value.length);
}

async function chiudiScrivi(forza) {
  const el = $("scrivi");
  if (!el.classList.contains("aperta") || el.classList.contains("chiude")) return;
  if (!forza && sporcoScrivi() && !await nativeConfirm("Il testo non salvato andrà perso.",{title:"Scartare l’avviso?",danger:true,ok:"Scarta"})) return;
  if(!el.classList.contains("aperta")||el.classList.contains("chiude"))return;
  el.classList.add("chiude");
  setTimeout(() => {
    el.classList.remove("aperta", "chiude");
    $("sh-foglio").style.transform = "";
    document.documentElement.style.removeProperty("--kb");
    document.body.style.overflow = "";
    $("app").inert = false;
    $("fab").inert = false;
    if (scriviDa && scriviDa.focus) scriviDa.focus();
  }, motionMs("exit"));
}

async function inviaAvviso() {
  if (S.salvando) return;
  const anonimo=anonymousNotices&&$("f-anonimo").getAttribute("aria-pressed")==="true";
  const autore = $("f-autore").value.trim();
  const tit = $("f-titolo").value.trim();
  const testo = $("f-testo").value.trim();
  const err = $("sh-errore");
  if (!testo) { err.textContent = "Scrivi il testo dell'avviso."; $("f-testo").focus(); return; }
  if (!autore) { err.textContent = "Aggiungi la tua firma."; $("f-autore").focus(); return; }
  err.textContent = "";
  S.salvando = true;
  $("sh-invia").disabled = true;
  $("sh-annulla").disabled = true;
  $("sh-invia").textContent = "Invio…";
  const modifica = !!S.modificaId;
  try {
    const r = await avvisoApi(modifica
      ? { azione: "avviso_modifica", id: S.modificaId, autore, anonimo, titolo: tit, testo }
      : { azione: "avviso_crea", autore, anonimo, titolo: tit, testo });
    try { localStorage.setItem("turni-firma", autore); } catch (e) { /* firma non salvata */ }
    if (r.id) S.propri.add(r.id);
    impostaAvvisi(r.avvisi, true);
    chiudiScrivi(true);
    toast(modifica ? "Avviso aggiornato" : "Avviso pubblicato", "ok");
    if (!modifica) window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (e) {
    err.textContent = e.message;
    if (modifica) aggiorna();
  } finally {
    S.salvando = false;
    $("sh-invia").disabled = false;
    $("sh-annulla").disabled = false;
    $("sh-invia").textContent = modifica ? "Salva" : "Pubblica";
  }
}

// ---------- tab e testata a scomparsa ----------
let altezzaHeader=0,offsetHeader=0,ultimoY=0;
let scrollInAttesa=false,timerSnapHeader=0,frameSnapHeader=0,toccoHeader=false;
let velocitaHeader=0,ultimoMovimentoHeader=0,direzioneHeader=0;
let scrollSnapAtteso=null;
let headerMaxScroll=0,headerScrollMeasured=false;
const HEADER_IDLE=110,HEADER_FLING=.45;
function annullaSnapHeader(){
  clearTimeout(timerSnapHeader);cancelAnimationFrame(frameSnapHeader);
  timerSnapHeader=frameSnapHeader=0;scrollSnapAtteso=null;
}
function resetMotoHeader(){
  velocitaHeader=0;ultimoMovimentoHeader=0;direzioneHeader=0;
}
function programmaSnapHeader(){
  clearTimeout(timerSnapHeader);
  if(IN_IOS)return;
  if(toccoHeader||frameSnapHeader||offsetHeader<=.5||offsetHeader>=altezzaHeader-.5)return;
  timerSnapHeader=setTimeout(snapHeader,HEADER_IDLE);
}
function snapHeader(){
  clearTimeout(timerSnapHeader);timerSnapHeader=0;
  if(IN_IOS)return;
  if(toccoHeader||frameSnapHeader||!altezzaHeader)return;
  const max=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
  const partenza=offsetHeader;
  if(partenza<=.5||partenza>=altezzaHeader-.5)return;
  // Proiezione breve del gesto, con isteresi per evitare oscillazioni al centro.
  const v=performance.now()-ultimoMovimentoHeader<220?velocitaHeader:0;
  const proiezione=partenza+v*110;
  const soglia=altezzaHeader*(direzioneHeader>0?.46:direzioneHeader<0?.54:.5);
  const chiudi=v>HEADER_FLING||(v>=-HEADER_FLING&&proiezione>=soglia);
  const arrivo=chiudi&&max>=altezzaHeader&&(!IN_IOS||posizioneScroll()>=altezzaHeader)?altezzaHeader:0;
  if(Math.abs(partenza-arrivo)<.5)return;
  const yIniziale=posizioneScroll(),yFinale=Math.max(yIniziale,arrivo);
  const distanza=Math.abs(arrivo-partenza);
  const durata=window.matchMedia("(prefers-reduced-motion: reduce)").matches?0:Math.min(280,Math.max(150,145+120*distanza/altezzaHeader));
  let inizio;
  function passo(ora){
    if(inizio===undefined)inizio=ora;
    const t=durata?Math.min(1,(ora-inizio)/durata):1;
    // Ease-out quartica: risposta rapida, decelerazione morbida senza overshoot.
    const k=1-Math.pow(1-t,4);
    if(yFinale>yIniziale){
      scrollSnapAtteso=yIniziale+(yFinale-yIniziale)*k;
      window.scrollTo({top:scrollSnapAtteso,behavior:"instant"});
    }
    ultimoY=posizioneScroll();
    impostaOffsetHeader(partenza+(arrivo-partenza)*k);
    if(t<1)frameSnapHeader=requestAnimationFrame(passo);
    else{frameSnapHeader=0;resetMotoHeader();}
  }
  frameSnapHeader=requestAnimationFrame(passo);
}
function posizioneScroll(){
  const max=headerScrollMeasured?headerMaxScroll:Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
  return Math.max(0,Math.min(window.scrollY,max));
}
function misuraScrollHeader(){
  headerMaxScroll=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
  headerScrollMeasured=true;
}
function impostaOffsetHeader(offset){
  offsetHeader=desktopWorkspace()||IN_IOS||ospite()||senzaIdentita()?0:Math.max(0,Math.min(offset,altezzaHeader,posizioneScroll()));
  const testata=$("testata");
  const chiusa=altezzaHeader>0&&offsetHeader>=altezzaHeader-.5;
  testata.style.setProperty("--offset-header",offsetHeader+"px");
  if(testata.classList.contains("chiusa")!==chiusa){
    testata.classList.toggle("chiusa",chiusa);
  }
}
function misuraTestata(){
  const h=document.querySelector("header.top");if(!h)return;
  misuraScrollHeader();
  const safe=Math.max(0,(parseFloat(getComputedStyle(h).paddingTop)||16)-16);
  altezzaHeader=Math.max(0,h.offsetHeight-safe);
  if(IN_IOS&&h.offsetHeight>0)$("testata").style.setProperty("--header-native-travel",altezzaHeader+"px");

  impostaOffsetHeader(offsetHeader);ultimoY=posizioneScroll();
}
function mostraTestata(){annullaSnapHeader();resetMotoHeader();impostaOffsetHeader(0);}
function suScroll(){
  const y=posizioneScroll(),delta=y-ultimoY;
  if(document.documentElement.dataset.ui==="beta"||document.documentElement.dataset.ui4==="1"){ultimoY=y;return;}
  if(desktopWorkspace()||IN_IOS||ospite()||senzaIdentita()||minimalAttiva()){ultimoY=y;return;}
  // Gli eventi prodotti dallo snap stesso non devono interrompere l'animazione.
  if(scrollSnapAtteso!==null&&Math.abs(y-scrollSnapAtteso)<2){ultimoY=y;return;}
  if(Math.abs(delta)<.01)return;
  annullaSnapHeader();
  const ora=performance.now(),dt=ora-ultimoMovimentoHeader;
  const istantanea=Math.max(-3,Math.min(3,delta/Math.max(8,dt)));
  velocitaHeader=ultimoMovimentoHeader&&dt<120?velocitaHeader*.55+istantanea*.45:0;
  ultimoMovimentoHeader=ora;direzioneHeader=Math.sign(delta);
  impostaOffsetHeader(y===0?0:offsetHeader+delta);
  ultimoY=y;programmaSnapHeader();
}

function motionMs(token){if(matchMedia("(prefers-reduced-motion: reduce)").matches)return 0;const value=getComputedStyle(document.documentElement).getPropertyValue("--motion-"+token).trim();return parseFloat(value)*(value.endsWith("ms")?1:1000)||0;}
function motionAfter(token,fn){const ms=motionMs(token);if(!ms){fn();return 0;}return setTimeout(fn,ms);}
function vaiTab(nome) {
  if((ospite()||senzaIdentita())&&nome!=="turni")return;
  if (nome === S.tab) return;
  if (!TAB_ATTIVE.includes(nome)) return;
  const direction=TAB_ATTIVE.indexOf(nome)>TAB_ATTIVE.indexOf(S.tab)?1:-1;
  S.tab = nome;
  S.confermaId = null;
  $("tabs").dataset.attiva = nome;
  ["turni", "avvisi", "calendario", "ore"].forEach((n) => {
    const attivo = n === nome;
    $("tab-" + n).setAttribute("aria-selected", attivo ? "true" : "false");
    $("tab-" + n).tabIndex = attivo ? 0 : -1;
    $("pannello-" + n).hidden = !attivo;
  });
  const pannello = $("pannello-" + nome);
  pannello.style.setProperty("--tab-motion-x",direction>0?"var(--motion-tab-distance)":"calc(-1 * var(--motion-tab-distance))");
  pannello.classList.remove("entra-tab");
  void pannello.offsetWidth; // riavvia l'animazione
  pannello.classList.add("entra-tab");
  $("fab").hidden = nome !== "avvisi" && nome !== "calendario";
  $("fab").innerHTML=nome==="calendario"?CAL_PLUS+"<span>Evento</span>":calFabOriginal;
  $("fab").title=nome==="calendario"?"Aggiungi evento":"Scrivi un avviso";
  $("fab").setAttribute("aria-label",$("fab").title);
  if(nome==="calendario")calOpen();
  aggiornaBarra();
  aggiornaPill();
  window.scrollTo(0, 0);
  ultimoY = 0;
  mostraTestata();
  if (nome === "avvisi") {
    inboxSelect(inboxUnreadRequests().length?"requests":"notices");
  } else {
    aggiornaBadge();
  }
  if (nome === "ore") paintOre();
  // The navigation controller owns browser history after initialization.
}

// ---------- blocco dei turni con PIN ----------
const SVG_LUC_CHIUSO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg>';
const SVG_LUC_APERTO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg>';
let pinAzione = "turni_blocca";
let pinDa = null;
let pinInCorso = false;

function aggiornaPill() {
  const p = $("pill");
  if(S.tab==="calendario"){p.textContent="Calendario";p.classList.remove("bloccata");}
  else if (S.tab === "avvisi" || S.tab === "ore") { p.textContent = S.tab === "ore" ? "Conteggio ore" : "Bacheca avvisi"; p.classList.remove("bloccata"); }
  else if(bookingV2()){p.textContent="Programma settimanale";p.classList.remove("bloccata");}
  else if (S.bloccati) { p.innerHTML = SVG_LUC_CHIUSO + "Turni bloccati"; p.classList.add("bloccata"); }
  else { p.textContent = "Scegli i tuoi turni"; p.classList.remove("bloccata"); }
}

function disegnaStato() {
  const b = S.bloccati;
  const card = $("stato-blocco");
  card.hidden = !S.pronto;
  const bookingLive=S.pronto&&bookingV2()&&!ospite()&&!senzaIdentita()&&!!S.prenotazioni?.aperte;
  if($("booking-home").hidden===bookingLive)$("booking-home").hidden=!bookingLive;
  card.classList.toggle("booking-replaced",bookingLive);
  if(bookingLive){
    const monday=bookingV2()?S.prenotazioni.settimana:spostaData(lunediDi(giornoRoma()),7);
    const period=periodoBreve(monday);
    if($("booking-home-period").textContent!==period)$("booking-home-period").textContent=period;
  }
  card.classList.toggle("bloccato", b);
  card.classList.toggle("aperto", !b);
  $("stato-ico").innerHTML = b ? SVG_LUC_CHIUSO : SVG_LUC_APERTO;
  $("stato-titolo").textContent = b ? "Turni bloccati" : "Turni sbloccati";
  $("stato-sotto").textContent = b
    ? "Modifiche sospese" + (S.bloccoQuando ? " da " + quandoBreve(S.bloccoQuando) : "") + ". Puoi solo consultarli."
    : "Selezione e modifica disponibili.";
  $("stato-btn").innerHTML = (b ? SVG_LUC_APERTO : SVG_LUC_CHIUSO) + (b ? "Sblocca" : "Blocca");
  $("stato-btn").setAttribute("aria-label", b ? "Sblocca i turni con il PIN" : "Blocca i turni con il PIN");
  $("tab-lock").innerHTML = b ? SVG_LUC_CHIUSO : "";
  $("tab-lock").hidden = !b;
  $("tab-turni").setAttribute("aria-label", b ? "Turni, bloccati" : "Turni");
  if(bookingV2()){$("tab-lock").hidden=true;$("tab-turni").setAttribute("aria-label","Turni");const saved=!!S.prenotazioni?.miei?.length||bookingAbsences(S.prenotazioni).size>0,label=saved?"Modifica":"Prenota";if($("booking-home-label").textContent!==label)$("booking-home-label").textContent=label;$("booking-home-cta").dataset.saved=saved?"1":"0";$("booking-home-cta").setAttribute("aria-label",label+" i turni della prossima settimana");}
  aggiornaPill();
}

async function bloccoApi(azione, pin, extra) {
  if (DEMO) return demoBlocco(azione, pin, extra);
  const payload=Object.assign({azione,pin},extra||{});
  if(rolesReady){delete payload.pin;delete payload.passwordMaster;}
  const r = await fetchJson(URL_SCRIPT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload) });
  if (!r.ok) {if(rolesReady&&/\bpin\b|password master/i.test(r.errore||""))throw Error("Backend non allineato ai ruoli: aggiorna tutti i file Apps Script e ridistribuisci.");throw new Error(r.errore || "Operazione non riuscita.");}
  return r;
}

function apriPin(azione) {
  if(ospite()||senzaIdentita())return;
  if(rolesReady){if(azione==="admin_accesso"&&roleStaff()){apriAdmin();return;}if(!roleAdmin())return;}
  if (!S.pronto || pinInCorso || $("pin").classList.contains("aperta")) return;
  if (azione === "cc_annuncio") {
    pinAzione = "cc_annuncio";
    $("pin-titolo").textContent = "Rimuovi annuncio";
    $("pin-info").textContent = "Inserisci PIN e password Master per rimuovere l’annuncio per tutti.";
    $("pin-conferma").textContent = "Rimuovi";
  } else if (azione === "admin_accesso") {
    pinAzione = "admin_accesso";
    $("pin-titolo").textContent = "Area riservata";
    $("pin-info").textContent = "Inserisci il PIN amministratore.";
    $("pin-conferma").textContent = "Accedi";
  } else if (azione === "ore_reset") {
    pinAzione = "ore_reset";
    $("pin-titolo").textContent = "Azzera le ore del mese";
    $("pin-info").textContent = "Porta a zero le ore di tutti i volontari per " + etichettaMese(ore.mese).toLowerCase() + ". Gli altri mesi non cambiano. Serve il PIN.";
    $("pin-conferma").textContent = "Azzera";
  } else {
    pinAzione = S.bloccati ? "turni_sblocca" : "turni_blocca";
    $("pin-titolo").textContent = S.bloccati ? "Sblocca i turni" : "Blocca i turni";
    $("pin-info").textContent = S.bloccati
      ? "Consenti nuovamente la selezione e la modifica dei turni."
      : "Sospendi le modifiche ai turni fino allo sblocco. Gli avvisi restano disponibili.";
    $("pin-conferma").textContent = S.bloccati ? "Sblocca" : "Blocca";
  }
  if(roleAdmin())$("pin-info").textContent=pinAzione==="cc_annuncio"?"Rimuovere l’annuncio per tutti?":pinAzione==="ore_reset"?"Azzerare le ore di tutti per il mese selezionato?":"Conferma operazione.";
  $("pin-master-wrap").hidden = roleAdmin()||!["ore_reset","cc_annuncio"].includes(pinAzione);
  $("pin-master").value = "";
  $("pin-campo").value = "";
  $("pin-errore").textContent = "";
  pinDa = document.activeElement;
  const el = $("pin");
  el.classList.remove("chiude");
  el.classList.add("aperta");
  $("pin-foglio").style.transform = "";
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  $(roleAdmin()?"pin-conferma":"pin-campo").focus({ preventScroll: true });
}

function chiudiPin() {
  const el = $("pin");
  if (!el.classList.contains("aperta") || el.classList.contains("chiude")) return;
  el.classList.add("chiude");
  setTimeout(() => {
    el.classList.remove("aperta", "chiude");
    $("pin-foglio").style.transform = "";
    $("pin-master").value = "";
    $("pin-campo").value = "";
    document.documentElement.style.removeProperty("--kb");
    const tendaAperta = $("tenda").classList.contains("aperta");
    document.body.style.overflow = tendaAperta ? "hidden" : "";
    $("app").inert = tendaAperta;
    $("fab").inert = false;
    if (pinDa && pinDa.focus) pinDa.focus();
  }, motionMs("exit"));
}

async function confermaPin() {
  if (pinInCorso) return;
  const pin = $("pin-campo").value.trim();
  const err = $("pin-errore");
  if (!roleAdmin()&&!/^\d{4,8}$/.test(pin)) {
    err.textContent = "Inserisci il PIN: da 4 a 8 cifre.";
    $("pin-campo").classList.remove("shake");
    void $("pin-campo").offsetWidth;
    $("pin-campo").classList.add("shake");
    return;
  }
  const passwordMaster = $("pin-master").value;
  if (!roleAdmin()&&["ore_reset","cc_annuncio"].includes(pinAzione) && (passwordMaster.length < 16 || passwordMaster.length > 128)) { err.textContent = "Inserisci la password Master."; return; }
  $("pin-master").value = "";
  pinInCorso = true;
  $("pin-conferma").disabled = true;
  $("pin-annulla").disabled = true;
  const etichetta = $("pin-conferma").textContent;
  $("pin-conferma").textContent = "Verifica…";
  try {
    const azione = pinAzione;
    const r = await bloccoApi(azione, pin, azione === "ore_reset" ? { mese: ore.mese, passwordMaster } : azione === "cc_annuncio" ? { settimana:S.settimana, annuncio:"", annuncioPriorita:"info", passwordMaster } : undefined);
    if (azione === "cc_annuncio") {
      if (!r.config || typeof r.config.annuncio !== "string" || r.config.annuncio.trim()) throw new Error("Rimozione non confermata dal server.");
      ++S.seq;
      disegnaAnnuncio(r.config);
      chiudiPin();
      toast("Annuncio rimosso","ok");
      aggiorna();
      return;
    }
    if (pinAzione === "admin_accesso") {
      if (r.admin !== true) throw new Error("Accesso non autorizzato.");
      if (!$("pin").classList.contains("aperta") || $("pin").classList.contains("chiude")) return;
      if (settimanaValida(r.settimana)) S.settimana = r.settimana;
      chiudiPin();
      setTimeout(() => { if (!document.hidden) apriAdmin(pin); }, 250);
      return;
    }
    if (pinAzione === "ore_reset") { impostaOre(r); chiudiPin(); toast("Ore azzerate: " + etichettaMese(ore.mese).toLowerCase(), "ok"); return; }
    S.bloccati = !!r.bloccati;
    S.bloccoQuando = r.bloccoQuando || "";
    if (S.bloccati && sporco()) S.sel = new Set(S.saved); // le modifiche non inviate non valgono più
    chiudiPin();
    disegnaTutto();
    toast(S.bloccati ? "Turni bloccati" : "Turni sbloccati", "ok");
    aggiorna();
  } catch (e) {
    err.textContent = e.message;
    $("pin-campo").classList.remove("shake");
    void $("pin-campo").offsetWidth;
    $("pin-campo").classList.add("shake");
    $("pin-campo").select();
  } finally {
    pinInCorso = false;
    $("pin-conferma").disabled = false;
    $("pin-annulla").disabled = false;
    $("pin-conferma").textContent = etichetta;
  }
}

// ---------- settimana (turni bloccati) e richieste ----------
const SVG_SPOSTA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h14M14 3l4 4-4 4M20 17H6M10 13l-4 4 4 4"/></svg>';
const TIPO_FRASE = { Spostamento: "uno spostamento", Permesso: "un permesso", Malattia:"un’assenza per malattia", Scambio:"uno scambio" };
const fraseRichiesta = (r) => "<strong>" + esc(titolo(r.volontario)) + "</strong> ha richiesto " + (TIPO_FRASE[r.tipo] || "una variazione") + " per <strong>" + esc(GIORNI[r.giorno].toLowerCase()+" "+(r.settimana?dataIT(spostaData(r.settimana,r.giorno)).slice(0,5):"")) + "</strong>";
const turniDi = (nome) => Object.keys(S.slot).filter((k) => (S.slot[k] || []).includes(nome));
const altriSu = (k, nome) => (S.slot[k] || []).filter((n) => n !== nome).length;

function aggiornaBarra() { $("barra-turni").hidden = ospite()||senzaIdentita()||S.tab !== "turni" || S.bloccati; }

// Con i turni bloccati: niente cognomi da scegliere, ma il programma della settimana e le richieste
function supervisorApply(st){
  if(st.authRole!=="supervisor"||st.authNome!=="supervisor")throw Error("Risposta del server non compatibile con il ruolo Supervisore.");
  if(!settimanaValida(st.settimana))throw Error("Il server non ha restituito una settimana valida.");
  const arr=x=>Array.isArray(x)?x.filter(v=>v&&typeof v==="object"):[];
  const obj=x=>x&&typeof x==="object"&&!Array.isArray(x)?x:{};
  rolesReady=true;authRole="supervisor";document.documentElement.dataset.role="supervisor";
  document.documentElement.dataset.identity="guest";
  delete document.documentElement.dataset.minimal;
  S.volontario=null;S.versione=st.versione||"";S.settimana=st.settimana;S.slot=obj(st.slot);S.orari=obj(st.orari);S.nonDisp=Array.isArray(st.nonDisponibili)?st.nonDisponibili:[];S.cap=Number(st.capacita)||0;
  S.prenotazioni=st.prenotazioni&&settimanaValida(st.prenotazioni.settimana)?st.prenotazioni:null;
  S.disponibilita=obj(st.disponibilita);S.bloccati=!!st.bloccati;S.volontari=arr(st.volontari);S.eventiSettimana=arr(st.eventiSettimana);S.servizi=arr(st.servizi);S.avvisi=arr(st.avvisi);S.richieste=arr(st.richieste);S.pushDisponibili=false;S.avatars= obj(st.avatars);S.avatarFrames=obj(st.avatarFrames);S.sel=new Set();S.saved=new Set();
  S.pronto=true;S.errore=false;S.aggiornato=new Date();
  for(const id of ["sez-chi","sez-turni","legenda","sez-settimana","sez-richieste","sez-anteprima-lunedi","booking-home","stato-blocco","barra-turni","fab"])$(id).hidden=true;
  $("top-settimana").textContent=periodoSettimana(S.settimana);
  $("pill").textContent="Supervisione · Turni in sola lettura";
}
function supervisorPaint(){
 const box=$("supervisor-next");if(!box)return;box.hidden=!supervisore()||!S.pronto;if(box.hidden)return;
 const list=x=>Array.isArray(x)?x.filter(Boolean):[];
 const label=x=>esc(String(x??""));
 const today=giornoRoma(),tomorrow=spostaData(today,1);
 const clock='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
 const shield='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>';
 const person=n=>'<span class="sg-nome sup-person">'+sharedAvatarHTML(n)+'<span class="shift-person-copy"><span>'+label(titolo(n))+'</span></span></span>';
 const weekHTML=(title,week,slots,orari,availability,provisional)=>{
   const status=provisional?"Provvisoria":S.bloccati?"Definitiva":"Corrente";
   if(!settimanaValida(week))return '<section class="sup-week card" data-provisional="'+provisional+'"><h2>'+title+'</h2><p class="sub">Programma non disponibile.</p></section>';
   const assigned=Object.values(slots||{}).reduce((a,v)=>a+list(v).length,0);
   const days=Array.from({length:7},(_,d)=>{
     const date=spostaData(week,d),isToday=date===today,isTomorrow=date===tomorrow,day=GIORNI[d]||"Domenica";
     const holiday=list(availability?.festivi).map(Number).includes(d);
     const heading='<div class="sup-day-head">'+dayCalendarIcon(date,-1)+'<div class="sup-day-copy"><strong>'+label(day)+'</strong><small>'+label(dataIT(date).slice(0,5))+'</small></div>'+(isToday?'<span class="oggi-pill">Oggi</span>':isTomorrow?'<span class="domani-pill">Domani</span>':'')+'</div>';
     const cells=holiday?availabilityHolidayHTML():'<div class="sup-shifts">'+["M","P"].map(t=>{
       const k=d+"-"+t,names=list(slots?.[k]).filter(n=>typeof n==="string"),closed=S.nonDisp.includes(k)&&!names.length;
       return '<div class="sup-shift" data-shift="'+t+'"><div class="sup-shift-head"><span class="sup-shift-icon">'+(t==="M"?SVG_SOLE:SVG_TRAMONTO)+'</span><strong>'+(t==="M"?"Mattina":"Pomeriggio")+'</strong><small>'+names.length+(S.cap?"/"+S.cap:"")+'</small></div><div class="sup-people">'+(names.length?names.map(n=>'<div class="sg-nome sup-person">'+sharedAvatarHTML(n)+'<span class="shift-person-copy"><span>'+label(titolo(n))+'</span>'+(orari?.[k]?.[n]?'<small class="shift-custom-time">'+label(orari[k][n])+'</small>':'')+'</span></div>').join(""):'<span class="sup-empty">'+(closed?"Nessun turno previsto":"Nessun volontario")+'</span>')+'</div></div>';
     }).join("")+'</div>';
     const abs=Object.keys(availability?.assenze?.[d]||{}).map(n=>'<div class="sup-extra sup-absence"><strong>Assente</strong><span>'+label(titolo(n))+'</span></div>').join("");
     const events=(provisional?weekCalendarEvents(week,date):list(S.eventiSettimana).filter(e=>e.data===date)).map(e=>'<div class="sup-extra sup-event"><strong>Evento'+(e.ora?" · "+label(e.ora):"")+'</strong><span>'+label(e.titolo||"")+'</span></div>').join("");
     const services=list(S.servizi).filter(e=>e.data===date).map(e=>'<div class="sup-extra sup-service"><strong>Servizio · '+label(e.ora||"")+'</strong><span>'+label(list(e.volontari).map(n=>titolo(String(n))).join(", "))+'</span></div>').join("");
     return '<article class="sup-day'+(isToday?' is-today':isTomorrow?' is-tomorrow':'')+(holiday?' is-holiday':'')+'">'+heading+cells+(abs||events||services?'<div class="sup-extras">'+abs+events+services+'</div>':'')+'</article>';
   }).join("");
   return '<section class="sup-week card" data-provisional="'+provisional+'"><header class="sup-week-head"><div><span class="sup-kicker">'+(provisional?"PROGRAMMA SUCCESSIVO":"PROGRAMMA ATTIVO")+'</span><h2>'+title+'</h2><p>'+label(periodoSettimana(week))+'</p></div><span class="sup-status">'+status+'</span></header><div class="sup-week-meta"><span>'+assigned+' assegnazioni</span><span>Mattina e pomeriggio</span></div><div class="sup-days">'+days+'</div></section>';
 };
 const p=S.prenotazioni;
 const notices=list(S.avvisi).map(a=>'<article class="sup-feed-item"><strong>'+label(a.titolo||"Avviso")+'</strong><p>'+label(a.testo||"")+'</p></article>').join("");
 const requests=list(S.richieste).map(r=>'<article class="sup-feed-item"><div class="sup-request-head"><strong>'+label(r.volontario||"Volontario")+'</strong><span>'+label(r.stato==="aperta"?"Da gestire":r.stato==="gestita"?"Gestita":r.stato||"")+'</span></div><p>'+label(r.tipo||"Variazione")+(r.settimana?" · "+label(r.settimana):"")+'</p></article>').join("");
 const html='<div class="sup-hero"><div class="sup-hero-top"><span class="sup-shield">'+shield+'</span><span class="sup-kicker">AREA SUPERVISORE</span></div><h1>Programmazione turni</h1><p>Consulta entrambe le settimane, i servizi e le comunicazioni.</p><div class="sup-hero-meta"><span>'+shield+' Turni in sola lettura</span><span>'+clock+' Aggiornamento automatico</span></div></div>'+weekHTML("Settimana corrente",S.settimana,S.slot,S.orari,S.disponibilita,false)+weekHTML("Prossima settimana",p?.settimana,p?.slot,p?.orari,p?.disponibilita,true)+'<div class="sup-feeds"><section class="card sup-feed"><header><h2>Avvisi</h2><span>'+list(S.avvisi).length+'</span></header>'+(notices||'<p class="sup-empty">Nessun avviso.</p>')+'</section><section class="card sup-feed"><header><h2>Richieste di variazione</h2><span>'+list(S.richieste).length+'</span></header>'+(requests||'<p class="sup-empty">Nessuna richiesta.</p>')+'</section></div>';
 if(box.dataset.rendered!==html){box.innerHTML=html;box.dataset.rendered=html;}
 if(typeof window.__supDesktopPaint==="function")window.__supDesktopPaint();
}
function disegnaVistaBloccata() {
  const b = (S.bloccati||ospite()) && S.pronto;
  if(supervisore()){$("booking-home").hidden=true;$("stato-blocco").hidden=true;}
  ["sez-chi", "sez-turni", "legenda"].forEach((id) => $(id).classList.toggle("nascosto-b", b));
  $("sez-settimana").hidden = !b;
  disegnaAnteprimaLunedi();
  inboxPaint();
  $("stato-rich").hidden = !S.pronto||ospite();
  $("week-caption").textContent=ospite()?(S.bloccati?"Programma definitivo · Sola lettura":"Programma provvisorio · Sola lettura"):"Il contorno arancione indica una richiesta di variazione in attesa.";
  aggiornaBarra();
  if (b) disegnaSettimana();if(S.pronto&&!ospite())disegnaRichieste();
}

function sundayMondayData(today=giornoRoma()){
  if(!settimanaValida(S.settimana)||today!==spostaData(S.settimana,6))return null;
  const next=spostaData(today,1),p=S.prenotazioni||S.sundayGuestPreview;
  return p?.settimana===next&&p.slot?p:null;
}
function sundayMondayHTML(p){
  if(!p)return "";
  const day=p.settimana,holiday=availabilityHoliday(day,0);
  const heading='<div class="sg-g">'+dayCalendarIcon(day,-1)+'<strong>'+esc("Lunedì "+dataIT(day).slice(0,5))+'</strong><span class="domani-pill">Domani</span></div>';
  const cells=holiday?availabilityHolidayHTML():('<div class="sg-t">'+["M","P"].map(t=>{
    const k="0-"+t,names=(p.slot[k]||[]).filter(n=>!availabilityBlocked(day,n,k)),closed=S.nonDisp.includes(k)&&!names.length;
    const body=closed?'<span class="sg-vuoto">Nessun turno previsto</span>':names.length?names.map(n=>'<span class="sg-nome">'+sharedAvatarHTML(n)+'<span class="shift-person-copy"><span>'+esc(titolo(n))+'</span>'+bookingTimeHTML(k,n,p.orari||{})+'</span></span>').join(""):'<span class="sg-vuoto">Nessun volontario prenotato</span>';
    return '<div class="sg-c'+(!closed&&names.length>S.cap?' strao':'')+'"><div class="sg-e"><span class="sg-ico">'+(t==="M"?SVG_SOLE:SVG_TRAMONTO)+'</span>'+(t==="M"?"Mattina":"Pomeriggio")+(closed?"":"<i>"+names.length+"/"+S.cap+"</i>")+'</div><div class="sg-n">'+body+'</div></div>';
  }).join("")+'</div>'+availabilityHTML(day,0));
  return '<section class="sunday-preview" aria-label="Anteprima del lunedì"><div class="sunday-preview-kicker"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>Prossima settimana</span><span>Provvisorio</span></div><article class="sg domani'+(holiday?' avail-holiday-day':'')+'">'+heading+cells+serviziHTML(0,"sunday",day)+'<div class="sunday-preview-note">Il programma definitivo sarà disponibile da lunedì.</div></article></section>';
}
function disegnaAnteprimaLunedi(){
  const section=$("sez-anteprima-lunedi"),box=$("anteprima-lunedi");
  if(!section||!box)return;
  const preview=S.pronto&&!supervisore()?sundayMondayData():null;
  section.hidden=!preview;
  if(!preview){if(box.childElementCount)box.replaceChildren();delete box.dataset.rendered;return;}
  const html=sundayMondayHTML(preview);
  if(box.dataset.rendered!==html){box.innerHTML=html;box.dataset.rendered=html;}
}
function disegnaSettimana() {
  pastDaysSyncWeek();
  const dataOggi = giornoRoma();
  const dataDomani = spostaData(dataOggi, 1);
  const date = GIORNI.map((_, d) => S.settimana ? spostaData(S.settimana, d) : "");
  const oggi = date.indexOf(dataOggi);
  const domani = date.indexOf(dataDomani);
  const rich = new Set();
  (S.richieste || []).forEach((r) => { if (r.stato === "aperta"&&(!r.settimana||r.settimana===S.settimana)) rich.add(r.volontario + "|" + r.giorno); });
  const weekBox=$("settimana"),focus=document.activeElement,focusDay=focus?.dataset?.pastToggle,guestBoard=ospite()&&desktopWorkspace();
  const html = GIORNI.map((g, d) => {
    const passato=giornoPassato(d);
    if(availabilityHoliday(S.settimana,d))return '<div class="sg avail-holiday-day'+(passato?' passato':d===oggi?' oggi':d===domani?' domani':'')+'"><div class="sg-g">'+dayCalendarIcon(date[d],d)+'<strong>'+esc(g+" "+dataIT(date[d]).slice(0,5))+'</strong>'+(d===oggi?'<span class="oggi-pill">Oggi</span>':d===domani?'<span class="domani-pill">Domani</span>':'')+'</div>'+availabilityHolidayHTML()+'</div>';
    const celle = ["M", "P"].map((t) => {
      const k = d + "-" + t;
      const nomi = nomiTurno(k);
      const chiuso = S.nonDisp.includes(k)&&!nomi.length;
      const corpo = chiuso ? '<span class="sg-vuoto">Nessun turno previsto</span>'
        : (nomi.length ? nomi.map((n) => '<span class="sg-nome' + (rich.has(n + "|" + d) ? " rich" : "") + (partecipaServizio(n,d) ? " servizio" : "") + '">' + shiftPersonHTML(n,k,d) + "</span>").join("") : '<span class="sg-vuoto">Nessuno</span>');
      return '<div class="sg-c' + (nomi.length > S.cap ? " strao" : "") + '"><div class="sg-e"><span class="sg-ico">' + (t === "M" ? SVG_SOLE : SVG_TRAMONTO) + "</span>" +
        (t === "M" ? "Mattina" : "Pomeriggio") + (chiuso ? "" : "<i>" + nomi.length + "/" + S.cap + "</i>") + '</div><div class="sg-n">' + corpo + "</div></div>";
    }).join("");
    if(passato&&(guestBoard||supervisore())){
      const label=g+(date[d]?" "+dataIT(date[d]).slice(0,5):"");
      return '<div class="sg passato" aria-label="'+esc(label)+', trascorso"><div class="sg-g">'+dayCalendarIcon(date[d],d)+'<strong>'+esc(label)+'</strong></div><div class="sg-t">'+celle+'</div>'+availabilityHTML(S.settimana,d)+serviziHTML(d)+eventiTurniHTML(date[d],"week")+'</div>';
    }
    if(passato){
      const open=pastDaysExpanded.has(date[d]),label=g+(date[d]?" "+dataIT(date[d]).slice(0,5):"");
      return '<div class="sg passato'+(open?' past-expanded':'')+'"><button type="button" class="sg-g past-day-trigger" data-past-toggle="'+d+'" aria-expanded="'+open+'" aria-controls="past-week-'+d+'" aria-description="Giorno trascorso, mostra o nascondi turni">'+dayCalendarIcon(date[d],d)+'<strong>'+esc(label)+'</strong><svg class="giorno-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button><div class="past-day-body" id="past-week-'+d+'" aria-hidden="'+(!open)+'"'+(open?'':' inert')+'><div class="past-day-inner"><div class="sg-t">'+celle+'</div>'+availabilityHTML(S.settimana,d)+serviziHTML(d)+eventiTurniHTML(date[d],"week")+'</div></div></div>';
    }
    return '<div class="sg' + (passato ? " passato" : d === oggi ? " oggi" : d === domani ? " domani" : "") + '"' + (passato||ospite() ? ' aria-label="' + g + (passato?', trascorso':'')+'"' : '') + '><div class="sg-g"'+(ospite()?'':' data-day="'+d+'" role="button" tabindex="0" aria-haspopup="dialog" aria-description="Apri azioni del giorno"')+'>' + dayCalendarIcon(date[d],d) + '<strong>' + g + (date[d] ? " " + dataIT(date[d]).slice(0, 5) : "") + "</strong>" + (d === oggi ? '<span class="oggi-pill">Oggi</span>' : d === domani ? '<span class="domani-pill">Domani</span>' : "") + '<svg class="giorno-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>' + '</div><div class="sg-t">' + celle + "</div>" + availabilityHTML(S.settimana,d) + serviziHTML(d) + eventiTurniHTML(date[d],"week") + "</div>";
  }).join("");
  // Avoid replacing nodes during unchanged polling; preserve focus and any running disclosure transition.
  const signature=JSON.stringify([S.settimana,dataOggi,S.slot,S.orari,S.nonDisp,S.cap,S.servizi,S.eventiSettimana,S.disponibilita,S.richieste,ospite(),guestBoard,S.avatars,S.avatarFrames,careerAvatars,localIdentity?careerPrefs().avatar:"",localIdentity?careerPrefs().frame:""]);
  if(weekBox.dataset.rendered!==signature){
    weekBox.innerHTML=html;weekBox.dataset.rendered=signature;
    if(focusDay!==undefined&&weekBox.contains(focus)===false)weekBox.querySelector('[data-past-toggle="'+focusDay+'"]')?.focus({preventScroll:true});
  }
}

function cardRichiesta(r) {
  const gest = r.stato === "gestita";
  const conf = S.confermaRichId === r.id;
  const mine=weekMine(r.settimana||S.settimana,localIdentity),offered=(r.candidati||[]).includes(localIdentity),eligible=!gest&&r.volontario!==localIdentity&&r.a&&r.da&&(offered||(mine.includes(r.a)&&!mine.includes(r.da)))&&spostaData(r.settimana||S.settimana,r.giorno)>=giornoRoma();
  return '<article class="ric avail-'+availabilityKind(r.tipo)+(gest?" gestita":"")+'" data-request-type="'+esc(r.tipo)+'" data-rejected="'+!!r.rifiutata+'" data-id="'+esc(r.id)+'"><div class="ric-type-line">'+availabilityIcon(availabilityKind(r.tipo))+'<strong>'+esc(r.tipo)+'</strong><span class="ric-week">'+esc(r.settimana&&r.settimana!==S.settimana?"Prossima settimana":"Settimana corrente")+'</span></div>' +
    '<div class="ric-testa"><p class="ric-frase">' + fraseRichiesta(r) + '</p><div class="av-az">' +
      (gest||!roleStaff() ? "" : '<button type="button" class="ric-sposta" data-az="sposta" aria-label="Sposta ' + esc(titolo(r.volontario)) + ' con il PIN">' + SVG_SPOSTA + "Gestisci</button>") +
      (!gest&&r.volontario===localIdentity?(conf ? '<button type="button" class="mini conferma" data-az="elimina-r" aria-label="Conferma eliminazione">Elimina?</button>'
            : '<button type="button" class="mini" data-az="elimina-r" aria-label="Elimina richiesta">' + SVG_CESTINO + "</button>"):"") +
    "</div></div>" +
    '<div class="ric-meta"><span class="ric-stato ' + (gest ? "ok" : "aperta") + '">' + (gest ? (r.rifiutata?"Rifiutata":"Gestita") : "Da gestire") + "</span><span>" + esc(quandoBreve(r.creato)) + "</span></div>" +
    (r.nota ? '<p class="ric-nota">\u201c' + esc(r.nota) + "\u201d</p>" : "") +
    (r.a&&r.da?'<p class="ric-det">'+esc(etichetta(r.da)+" → "+etichetta(r.a))+'</p>':"")+(r.candidati?.length?'<p class="ric-det">Disponibili: '+esc(r.candidati.map(titolo).join(", "))+'</p>':"")+(eligible?'<button type="button" class="id-secondary" data-az="offer">'+(offered?"Ritira disponibilità":"Sono disponibile allo scambio")+'</button>':"")+(!gest&&roleStaff()?'<button type="button" class="id-secondary" data-az="reject">Rifiuta richiesta</button>':"")+
    (gest && r.dettaglio ? '<p class="ric-det">' + esc(r.dettaglio) + "</p>" : "") + "</article>";
}

function disegnaRichieste() {
  const lista = S.richieste;
  const aperte = lista ? lista.filter((r) => r.stato === "aperta").length : 0;
  $("ric-conta").textContent = aperte ? aperte + " da gestire" : "";
  $("lista-richieste").innerHTML = !lista ? '<p class="ric-vuoto">Caricamento richieste…</p>' : (lista.length ? [...lista].sort((a,b)=>Number(b.stato==="aperta")-Number(a.stato==="aperta")).map(cardRichiesta).join("") : '<p class="ric-vuoto">Nessuna richiesta registrata.</p>');
}

function impostaRichieste(lista, silenzioso) {
  const firma = JSON.stringify(lista);
  if (firma === S.richiesteFirma) return;
  S.richiesteFirma = firma;
  if (!silenzioso && S.richieste) {
    const prima = new Set(S.richieste.map((r) => r.id));
    const nuove = lista.filter((r) => !prima.has(r.id) && r.stato === "aperta");
    if (nuove.length) toast("Nuova richiesta: " + titolo(nuove[0].volontario));
  }
  S.richieste = lista;
  if(S.tab==="avvisi"&&inboxMode==="requests"&&!document.hidden&&!$("app").inert)inboxMarkRequests();
  aggiornaBadge();
  if (S.confermaRichId && !lista.some((r) => r.id === S.confermaRichId)) S.confermaRichId = null;
  disegnaVistaBloccata();
}

async function richiestaApi(corpo) {
  if (DEMO) return demoRichiesta(corpo);
  const r = await fetchJson(URL_SCRIPT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(r.errore || "Operazione non riuscita.");
  return r;
}

let timerConfermaRich;
async function chiediEliminaRichiesta(id) {
  if (S.confermaRichId !== id) {
    S.confermaRichId = id; // primo tocco: il cestino diventa "Elimina?"
    disegnaRichieste();
    const b = $("lista-richieste").querySelector('[data-id="' + id + '"] [data-az="elimina-r"]');
    if (b) b.focus();
    clearTimeout(timerConfermaRich);
    timerConfermaRich = setTimeout(() => { S.confermaRichId = null; disegnaRichieste(); }, 3500);
    return;
  }
  clearTimeout(timerConfermaRich);
  S.confermaRichId = null;
  try {
    const r = await richiestaApi({ azione: "richiesta_elimina", id });
    impostaRichieste(r.richieste, true);
    toast("Richiesta eliminata", "ok");
  } catch (e) {
    toast(e.message, "err");
    disegnaRichieste();
    aggiorna();
  }
}

// ---------- cassetti generici ----------
const daOverlay = {}, overlayTimers = new Map();
function apriOverlay(id, foglioId, focusId) {
  if (overlayTimers.has(id)) {
    clearTimeout(overlayTimers.get(id));
    overlayTimers.delete(id);
  } else {
    daOverlay[id] = document.activeElement;
  }
  const el = $(id);
  el.classList.remove("chiude");
  el.classList.add("aperta");
  $(foglioId).style.transform = "";
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  const sheet = $(foglioId);
  if (el.classList.contains("u4-page-sheet")) sheet.scrollTop = 0;
  const target = focusId && $(focusId);
  if (target) {
    const back = sheet.querySelector(".u4-back");
    (el.classList.contains("u4-page-sheet") && target.matches("button") && back ? back : target).focus({preventScroll:true});
  }
}
function chiudiOverlay(id, foglioId) {
  const el = $(id);
  if (!el.classList.contains("aperta") || el.classList.contains("chiude")) return;
  el.classList.add("chiude");
  overlayTimers.set(id, setTimeout(() => {
    overlayTimers.delete(id);
    el.classList.remove("aperta", "chiude");
    $(foglioId).style.transform = "";
    document.documentElement.style.removeProperty("--kb");
    document.body.style.overflow = "";
    $("app").inert = false;
    $("fab").inert = false;
    const da = daOverlay[id];
    delete daOverlay[id];
    if (da?.isConnected && da.focus) da.focus({preventScroll:true});
  }, motionMs("exit")));
}

// ---------- richiesta di spostamento / permesso ----------
let giornoMenu=null;
function apriGiornoMenu(d){
  if(ospite()||senzaIdentita())return;
  if(!S.pronto||!Number.isInteger(d)||d<0||d>6||giornoPassato(d))return;
  giornoMenu={d,settimana:S.settimana};
  $("giorno-menu-title").textContent=GIORNI[d]+(S.settimana?" "+dataIT(spostaData(S.settimana,d)):"");
  $("giorno-menu-richiesta").querySelector("small").textContent=S.disponibilitaProtocol
    ?"Spostamento, permesso, malattia o scambio.":"Spostamento o permesso.";
  $("giorno-menu-servizio").disabled=!S.serviziDisponibili;
  $("giorno-menu-servizio").querySelector("small").textContent=S.serviziDisponibili?"Indica orario e partecipanti.":"Richiede aggiornamento Apps Script.";
  apriOverlay("giorno-menu","giorno-menu-foglio","giorno-menu-richiesta");
}
function chiudiGiornoMenu(){giornoMenu=null;chiudiOverlay("giorno-menu","giorno-menu-foglio");}
function richiestaDaGiorno(){
  const g=giornoMenu;if(!g)return;
  giornoMenu=null;
  $("giorno-menu").classList.remove("aperta","chiude");
  $("giorno-menu-foglio").style.transform="";
  if(g.settimana!==S.settimana){document.body.style.overflow="";$("app").inert=false;$("fab").inert=false;toast("La settimana è cambiata. Seleziona nuovamente il giorno.","err");return;}
  if(giornoPassato(g.d)){document.body.style.overflow="";$("app").inert=false;$("fab").inert=false;toast("La giornata è già trascorsa.","err");return;}
  apriRichiesta(g.d);
}
let srv={giorno:null,settimana:"",id:"",busy:false,vol:new Set()};
function srvPaint(){
  $("srv-vol").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(srv.vol.has(b.dataset.v))));
  $("srv-save").disabled=srv.busy||!srv.vol.size||!$("srv-ora").value;
  $("srv-save").textContent=srv.busy?"Attendi…":srv.id?"Salva modifiche":"Salva servizio";
  $("srv-cancel").disabled=srv.busy;$("srv-date-select").disabled=srv.busy;
  const count=$("u4-srv-count");if(count)count.textContent=srv.vol.size+(srv.vol.size===1?" partecipante selezionato":" partecipanti selezionati");
}
function srvLista(){
  const box=$("srv-list");box.replaceChildren();
  serviziGiorno(srv.giorno,srv.settimana).forEach(s=>{
    const row=document.createElement("div"),label=document.createElement("span");
    row.className="srv-edit";label.textContent=s.ora+" · "+s.volontari.map(titolo).join(", ");
    const edit=document.createElement("button"),del=document.createElement("button");
    edit.type=del.type="button";edit.textContent="Modifica";del.textContent="Elimina";edit.disabled=del.disabled=srv.busy;
    edit.addEventListener("click",()=>{srv.id=s.id;srv.vol=new Set(s.volontari);$("srv-ora").value=s.ora;$("srv-error").textContent="";srvPaint();});
    del.addEventListener("click",async()=>{if(await nativeConfirm("Il servizio delle "+s.ora+" sarà rimosso.",{title:"Eliminare il servizio?",danger:true,ok:"Elimina"}))salvaServizio(s.id);});
    row.append(label,edit,del);box.append(row);
  });
}
function apriServizio(){
  if(!roleStaff()||ospite())return;
  const g=giornoMenu;if(!g||!S.serviziDisponibili||!srvDateValid(g.settimana,g.d))return;
  giornoMenu=null;$("giorno-menu").classList.remove("aperta","chiude");$("giorno-menu-foglio").style.transform="";
  srv={giorno:g.d,settimana:g.settimana,id:"",busy:false,vol:new Set()};
  $("srv-title").textContent="Programma servizio";srvDateOptions();
  $("srv-ora").value="";$("srv-pin").value="";$("srv-error").textContent="";
  const box=$("srv-vol");box.replaceChildren();
  S.volontari.forEach(v=>{const b=document.createElement("button");b.type="button";b.className="opz";b.dataset.v=v.nome;b.textContent=titolo(v.nome);b.addEventListener("click",()=>{if(srv.busy)return;if(srv.vol.has(v.nome))srv.vol.delete(v.nome);else srv.vol.add(v.nome);srvPaint();});box.append(b);});
  srvLista();srvPaint();apriOverlay("servizio","srv-foglio",null);
}
function srvDateOptions(){const select=$("srv-date-select");select.replaceChildren();for(const week of srvWeeks()){const group=document.createElement("optgroup");group.label=week===S.settimana?"Settimana corrente":"Prossima settimana";for(let d=0;d<7;d++){if(!srvDateValid(week,d))continue;const date=spostaData(week,d);group.append(new Option((GIORNI[d]||"Domenica")+" · "+dataIT(date),date));}if(group.children.length)select.append(group);}select.value=spostaData(srv.settimana,srv.giorno);$("srv-date").textContent=(srv.settimana===S.settimana?"Settimana corrente":"Prossima settimana")+" · "+dataIT(select.value);}
function srvDateChange(){if(srv.busy)return;const date=$("srv-date-select").value;for(const week of srvWeeks())for(let d=0;d<7;d++)if(srvDateValid(week,d)&&spostaData(week,d)===date){srv.settimana=week;srv.giorno=d;srv.id="";srv.vol.clear();$("srv-ora").value="";$("srv-error").textContent="";srvDateOptions();srvLista();srvPaint();return;}}
function openServicePlanner(){if(!roleStaff()||!S.pronto||!S.serviziDisponibili)return;const week=srvWeeks().find(w=>spostaData(w,6)>=giornoRoma());if(!week)return;const next=spostaData(S.settimana,7),target=giornoRoma()===spostaData(S.settimana,6)?next:week;const d=Array.from({length:7},(_,i)=>i).find(i=>srvDateValid(target,i));if(d===undefined)return;giornoMenu={d,settimana:target};apriServizio();}
function chiudiServizio(){if(srv.busy)return;$("srv-pin").value="";chiudiOverlay("servizio","srv-foglio");}
async function salvaServizio(elimina=""){
  if(srv.busy)return;
  const err=$("srv-error"),pin=$("srv-pin").value.trim(),ora=$("srv-ora").value;
  if(!srvDateValid(srv.settimana,srv.giorno)){err.textContent="La giornata non è più disponibile.";return;}
  if(!roleStaff()&&!/^\d{4,8}$/.test(pin)){err.textContent="Inserisci il PIN (4–8 cifre).";$("srv-pin").focus();return;}
  if(!elimina&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(ora)||!srv.vol.size)){err.textContent="Specifica l’ora e almeno un volontario.";return;}
  srv.busy=true;err.textContent="";$("srv-pin").value="";srvPaint();srvLista();
  try{
    if(DEMO)throw Error("Servizi disponibili solo con il backend reale.");
    const r=await bloccoApi(elimina?"servizio_elimina":"servizio_salva",pin,{settimana:srv.settimana,data:spostaData(srv.settimana,srv.giorno),id:elimina||srv.id,ora,volontari:[...srv.vol]});
    if(!Array.isArray(r.servizi))throw Error("Risposta servizi non valida.");
    S.seq++;S.servizi=normalizzaServizi(r.servizi);disegnaTutto();
    srv.busy=false;chiudiServizio();toast(elimina?"Servizio eliminato":"Servizio salvato","ok");aggiorna();
  }catch(e){err.textContent=e.message;toast(e.message,"err");}
  finally{srv.busy=false;srvPaint();srvLista();}
}
const rq = { vol: null, giorno: null, tipo: "Spostamento", invio: false, settimana:"" };
const chiudiRichiesta = () => {if(!rq.invio) return chiudiOverlay("richiesta", "rq-foglio");};
function rqWeeks(){return [...new Set([S.settimana,S.disponibilitaProtocol?S.prenotazioni?.settimana:null].filter(Boolean))];}
function rqUnavailable(week,d){return spostaData(week,d)<giornoRoma()||availabilityHoliday(week,d)||!!availabilityAbsences(week,d)[rq.vol];}
function rqPaint() {
  const sick=rq.tipo==="Malattia";
  $("rq-note-field").hidden=sick;
  $("rq-nota").disabled=sick||rq.invio;if(sick)$("rq-nota").value="";
  if(rq.giorno!==null&&rqUnavailable(rq.settimana,rq.giorno))rq.giorno=null;
  $("rq-chi").querySelectorAll(".opz").forEach(b=>{b.setAttribute("aria-pressed",String(b.dataset.v===rq.vol));b.disabled=rq.invio;});
  $("rq-tipo").querySelectorAll(".opz").forEach(b=>{b.setAttribute("aria-pressed",String(b.dataset.t===rq.tipo));b.disabled=rq.invio;});
  $("rq-giorno").querySelectorAll(".opz").forEach(b=>{
    const d=Number(b.dataset.g),w=b.dataset.w,holiday=availabilityHoliday(w,d),absence=!!availabilityAbsences(w,d)[rq.vol],past=spostaData(w,d)<giornoRoma();
    const assigned=!!rq.vol&&weekMine(w,rq.vol).some(k=>Number(k.split("-")[0])===d);
    b.setAttribute("aria-pressed",String(rq.settimana===w&&rq.giorno===d));
    b.classList.toggle("ha",assigned);b.dataset.holiday=String(holiday);
    b.disabled=rq.invio||rqUnavailable(w,d);
    const status=holiday?"Festivo":absence?"Assenza già registrata":past?"Data trascorsa":assigned?"Turno assegnato":"Nessun turno assegnato";
    b.setAttribute("aria-label",GIORNI[d].slice(0,3)+" "+spostaData(w,d).slice(-2)+" · "+GIORNI[d]+" "+dataIT(spostaData(w,d))+" · "+status);
    b.title=status;
    if(spostaData(w,d)===giornoRoma())b.setAttribute("aria-current","date");else b.removeAttribute("aria-current");
  });
  const hint=({Permesso:"L’assenza copre l’intera giornata dopo l’approvazione.",Malattia:"L’assenza copre l’intera giornata. Non inserire dati sanitari.",Spostamento:"Richiedi il cambio della fascia oraria.",Scambio:"Proponi uno scambio con un altro volontario."})[rq.tipo];
  $("rq-context").textContent=hint+" La richiesta resta in attesa di gestione.";
  $("rq-invia").disabled=rq.invio||!rq.vol||rq.giorno===null;
  $("rq-annulla").disabled=rq.invio;
  if(document.documentElement.dataset.ui4==="1"){
    const review=$("u4-rq-review");
    if(review)review.textContent=rq.giorno===null?"Seleziona una data per verificare la richiesta.":rq.tipo+" · "+GIORNI[rq.giorno]+" "+dataIT(spostaData(rq.settimana,rq.giorno))+(rq.vol?" · "+titolo(rq.vol):"");
  }
}
function apriRichiesta(giorno = null) {
  if(ospite()||senzaIdentita()||!S.pronto||rq.invio)return;
  let ultimo="";
  try{ultimo=localStorage.getItem("turni-ultimo-vol")||"";}catch(e){}
  rq.vol=authMode==="secure"?localIdentity:S.volontario||(S.volontari.some(v=>v.nome===ultimo)?ultimo:null);
  rq.settimana=S.settimana;
  $("rq-tipo").querySelectorAll("[data-t=Malattia],[data-t=Scambio]").forEach(b=>b.hidden=!S.disponibilitaProtocol);
  rq.giorno=Number.isInteger(giorno)&&giorno>=0&&giorno<=6?giorno:null;
  rq.tipo="Spostamento";
  $("rq-nota").value="";$("rq-errore").textContent="";
  $("rq-person-field").hidden=authMode==="secure";
  $("rq-chi").innerHTML=authMode==="secure"?"":S.volontari.map(v=>'<button type="button" class="opz" data-v="'+esc(v.nome)+'" aria-pressed="false">'+esc(titolo(v.nome))+'</button>').join("");
  $("rq-giorno").innerHTML=rqWeeks().map(w=>'<div class="rq-date-week"><div class="rq-date-heading"><strong>'+esc(w===S.settimana?"Questa settimana":"Prossima settimana")+'</strong><span>'+esc(periodoBreve(w))+'</span></div><div class="rq-date-grid">'+GIORNI.map((g,d)=>'<button type="button" class="opz" data-w="'+esc(w)+'" data-g="'+d+'" aria-pressed="false"><span>'+esc(g.slice(0,3))+'</span> <strong>'+esc(dataIT(spostaData(w,d)).slice(0,2))+'</strong><i aria-hidden="true"></i></button>').join("")+'</div></div>').join("")+'<div class="rq-date-legend"><i></i>Turno assegnato · Le date non disponibili sono attenuate</div>';
  rqPaint();
  apriOverlay("richiesta","rq-foglio",null);
}

async function inviaRichiesta() {
  if (rq.invio) return;
  const err = $("rq-errore");
  if (!rq.vol) { err.textContent = "Scegli il tuo cognome."; return; }
  if (rq.giorno === null) { err.textContent = "Scegli il giorno."; return; }
  err.textContent = "";
  if(rqUnavailable(rq.settimana,rq.giorno)){err.textContent="Data non disponibile.";rqPaint();return;}
  rq.invio = true;
  rqPaint();
  $("rq-invia").disabled = true;
  $("rq-annulla").disabled = true;
  $("rq-invia").textContent = "Invio…";
  try {
    const r = await richiestaApi({ azione: "richiesta_crea", settimana:rq.settimana, volontario: rq.vol, giorno: rq.giorno, tipo: rq.tipo, nota: $("rq-nota").value.trim() });
    try { localStorage.setItem("turni-ultimo-vol", rq.vol); } catch (e) { /* niente */ }
    impostaRichieste(r.richieste, true);
    rq.invio=false;
    chiudiRichiesta();
    toast("Richiesta inviata", "ok");
  } catch (e) {
    err.textContent = e.message;
  } finally {
    rq.invio = false;
    rqPaint();
    $("rq-invia").textContent = "Invia richiesta";
  }
}

// ---------- sposta un volontario da una richiesta (serve il PIN) ----------
const sp = { r: null, iniz: new Set(), sel: new Set(), invio: false, modo: "sposta", settimana: "" };
const chiudiSposta = () => chiudiOverlay("sposta", "sp-foglio");

function spOpzioni() {
  const d = Number($("sp-giorno").value);
  if (!Number.isInteger(d) || d < 0 || d > 6) return null;
  const nome = sp.r.volontario;
  const m = d + "-M", p = d + "-P";
  const presenti = weekMine(sp.settimana,nome);
  const a = presenti.includes(m), b = presenti.includes(p);
  if (a === b || availabilityBlocked(sp.settimana,nome,m)||S.nonDisp.includes(m) || S.nonDisp.includes(p)) return null;
  const da = a ? m : p, aTurno = a ? p : m;
  return { da, a: aTurno, candidati: (weekSlots(sp.settimana)[aTurno]||[]).filter(n => n !== nome && !weekMine(sp.settimana,n).includes(da)&&!availabilityBlocked(sp.settimana,n,da)) };
}
function spPaintScambio() {
  const o = spOpzioni(), partner = $("sp-partner"), precedente = partner.value;
  partner.replaceChildren(new Option("Seleziona volontario", ""));
  if(o)[...o.candidati].sort((a,b)=>Number((sp.r.candidati||[]).includes(b))-Number((sp.r.candidati||[]).includes(a))).forEach(n=>partner.add(new Option(titolo(n)+((sp.r.candidati||[]).includes(n)?" · Disponibile":""),n)));
  if (o && o.candidati.includes(precedente)) partner.value = precedente;
  partner.disabled = !o || !o.candidati.length || sp.invio;
  $("sp-scambio-info").textContent = o ? titolo(sp.r.volontario) + ": " + etichetta(o.da) + " → " + etichetta(o.a) : "Il volontario deve avere un solo turno nel giorno scelto, con entrambi i turni aperti.";
  $("sp-riepilogo").textContent = o && partner.value ? titolo(sp.r.volontario) + " ↔ " + titolo(partner.value) + ". Entrambi i turni saranno scambiati." : o && !o.candidati.length ? "Nessun volontario compatibile per questo giorno." : "Scegli il volontario con cui scambiare.";
  $("sp-conferma").textContent = "Scambia e chiudi";
  $("sp-conferma").disabled = sp.invio || !o || !o.candidati.includes(partner.value);
}
function spModo(modo) {
  if (sp.invio) return;
  sp.modo = modo;
  $("sp-griglia").hidden = modo === "scambio";
  $("sp-scambio").hidden = modo !== "scambio";
  $("sp-modo-sposta").setAttribute("aria-pressed", String(modo === "sposta"));
  $("sp-modo-scambio").setAttribute("aria-pressed", String(modo === "scambio"));
  $("sp-errore").textContent = "";
  spPaint();
}
function spPaint() {
  if (sp.modo === "scambio") { spPaintScambio(); return; }
  if(["Permesso","Malattia"].includes(sp.r.tipo)&&S.disponibilitaProtocol){$("sp-griglia").hidden=true;$("sp-riepilogo").textContent=sp.r.tipo+" per tutta la giornata: entrambi i turni saranno rimossi e la giornata bloccata per il volontario.";$("sp-conferma").textContent="Approva "+sp.r.tipo.toLowerCase();$("sp-conferma").disabled=sp.invio;return;}
  $("sp-conferma").disabled = sp.invio;
  const nome = sp.r.volontario;
  $("sp-griglia").querySelectorAll(".sp-t").forEach((b) => {
    const k = b.dataset.k;
    const on = sp.sel.has(k);
    const chiuso = S.nonDisp.includes(k)||availabilityBlocked(sp.settimana,nome,k);
    b.classList.toggle("on", on);
    b.classList.toggle("pieno", !chiuso && !sp.iniz.has(k) && (weekSlots(sp.settimana)[k]||[]).filter(n=>n!==nome).length >= S.cap);
    b.disabled = chiuso;
    b.setAttribute("aria-pressed", String(on));
  });
  const tolti = [...sp.iniz].filter((k) => !sp.sel.has(k)).sort((a, b) => ordine(a) - ordine(b));
  const aggiunti = [...sp.sel].filter((k) => !sp.iniz.has(k)).sort((a, b) => ordine(a) - ordine(b));
  let testo = "Nessuna modifica: la richiesta verrà solo chiusa.";
  if (tolti.length || aggiunti.length) {
    const parti = [];
    if (tolti.length) parti.push("Tolto: " + tolti.map(etichetta).join(", "));
    if (aggiunti.length) parti.push("Aggiunto: " + aggiunti.map(etichetta).join(", "));
    testo = parti.join(". ") + ".";
    const pieni = aggiunti.filter((k) => (weekSlots(sp.settimana)[k]||[]).filter(n=>n!==nome).length >= S.cap);
    if (pieni.length) testo += " Attenzione: " + pieni.map(etichetta).join(", ") + (pieni.length > 1 ? " sono pieni e diventeranno straordinari." : " è pieno e diventerà straordinario.");
  }
  $("sp-riepilogo").textContent = testo;
  $("sp-conferma").textContent = tolti.length || aggiunti.length ? "Sposta e chiudi richiesta" : "Chiudi richiesta";
}

function apriSposta(id) {
  if(rolesReady&&!roleStaff())return;
  const r = (S.richieste || []).find((x) => x.id === id);
  if (!r || r.stato !== "aperta") { toast("Questa richiesta non è più da gestire", "err"); return; }
  sp.r = r;
  sp.settimana = r.settimana||S.settimana;
  sp.iniz = new Set(weekMine(sp.settimana,r.volontario));
  sp.sel = new Set(sp.iniz);
  if(["Permesso","Malattia"].includes(r.tipo))for(const k of sp.sel)if(Number(k[0])===r.giorno)sp.sel.delete(k);
  $("sp-titolo").textContent = "Sposta " + titolo(r.volontario);
  $("sp-info").innerHTML = fraseRichiesta(r) + (r.nota ? ". Motivo: \u201c" + esc(r.nota) + "\u201d" : "") + (roleStaff()?". Tocca i turni per spostarlo, poi conferma.":". Tocca i turni per spostarlo, poi conferma con il PIN.");
  $("sp-griglia").innerHTML = GIORNI.map((g, d) => '<div class="sp-riga' + (d === r.giorno ? " richiesto" : "") + '"><span class="sp-g">' + g.slice(0, 3) + "</span>" +
    ["M", "P"].map((t) => '<button type="button" class="sp-t" data-k="' + d + "-" + t + '">' + (t === "M" ? "Mattina" : "Pomeriggio") + "</button>").join("") + "</div>").join("");
  $("sposta").classList.remove("sp-pin-fallback");
  $("sp-pin").value = "";
  $("sp-errore").textContent = "";
  $("sp-giorno").replaceChildren(...GIORNI.map((g,d) => new Option(g + (sp.settimana ? " " + dataIT(spostaData(sp.settimana,d)).slice(0,5) : ""), String(d))));
  $("sp-giorno").value = String(r.giorno);
  $("sp-partner").replaceChildren();
  $("sp-modalita").hidden = r.tipo !== "Spostamento";
  spModo(r.tipo==="Scambio"||r.tipo==="Spostamento"&&r.candidati?.length?"scambio":"sposta");
  apriOverlay("sposta", "sp-foglio", null);
}

async function confermaSposta() {
  if (sp.invio || !sp.r) return;
  const pin = $("sp-pin").value.trim();
  const err = $("sp-errore");
  if ((!roleStaff()||$("sposta").classList.contains("sp-pin-fallback"))&&!/^\d{4,8}$/.test(pin)) { err.textContent = "Inserisci il PIN: da 4 a 8 cifre."; $("sp-pin").focus(); return; }
  if (![S.settimana,S.prenotazioni?.settimana].includes(sp.settimana)) { err.textContent = "La settimana è cambiata. Riapri la richiesta."; return; }
  const scambio = sp.modo === "scambio" ? spOpzioni() : null;
  const partner = $("sp-partner").value;
  if (sp.modo === "scambio" && (!scambio || !scambio.candidati.includes(partner))) { err.textContent = "Scegli un volontario compatibile."; return; }
  sp.invio = true;
  $("sp-conferma").disabled = true;
  $("sp-annulla").disabled = true;
  const etichettaBtn = $("sp-conferma").textContent;
  $("sp-conferma").textContent = "Verifica…";
  try {
    const modificato = sp.sel.size !== sp.iniz.size || [...sp.sel].some((k) => !sp.iniz.has(k));
    const nome = titolo(sp.r.volontario);
    const r = await richiestaApi(scambio ? { azione: "richiesta_scambia", id: sp.r.id, pin, settimana: sp.settimana, partner, da: scambio.da, a: scambio.a } : { azione: "richiesta_gestisci", id: sp.r.id, pin, settimana:sp.settimana, turni: [...sp.sel] });
    impostaRichieste(r.richieste, true);
    chiudiSposta();
    toast(scambio ? "Scambio effettuato" : modificato ? nome + " spostato" : "Richiesta chiusa", "ok");
    aggiorna(); // rilegge i turni: la settimana si aggiorna
  } catch (e) {
    if (roleStaff() && /\bpin\b/i.test(e.message) && /errat|invalid|non valid|richiest|mancant|inserisc|necessari/i.test(e.message)) {
      $("sposta").classList.add("sp-pin-fallback");
      err.textContent = pin ? e.message + " Riprova con il PIN corretto." : "Il server richiede ancora il PIN. Inseriscilo e conferma di nuovo.";
      $("sp-pin").focus();
      $("sp-pin").select();
    } else {
      err.textContent = e.message;
    }
  } finally {
    sp.invio = false;
    $("sp-conferma").disabled = false;
    $("sp-annulla").disabled = false;
    $("sp-conferma").textContent = etichettaBtn;
    if (sp.modo === "scambio") spPaintScambio();
  }
}

// ---------- conteggio ore (tab) ----------
const ORE_ORDINE = ["PARISI", "VALENTI", "CUTTITTA", "NASTASI", "SPINELLA", "OLIVERI", "VITRANO"];
const MESI_LUNGHI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const ore = { righe: null, mesi: [], mese: null, val: {}, srv: {}, coda: {}, attivo: {}, sett: 25, costruita: false, selezione: false };
const MENO = "\u2212";
const fmtOre = (n) => String(Math.round(n * 100) / 100).replace(".", ",");
const chiaveOre = (nome, mese) => nome + "|" + mese;
const etichettaMese = (k) => { const q = k.split("-"); const m = MESI_LUNGHI[Number(q[1]) - 1]; return m.charAt(0).toUpperCase() + m.slice(1) + " " + q[0]; };
const meseOggi = () => { const d = new Date(); return d.getFullYear() + "-" + p2(d.getMonth() + 1); };
const giornoSett = (d) => (d.getDay() + 6) % 7; // 0 = lunedì

// Il mese è un periodo di rendicontazione, non un obbligo orario.
// Il riferimento grafico conta soltanto le settimane intere (lunedì-domenica).
function oreCalcolo(chiave) {
  const q = chiave.split("-").map(Number);
  const nGiorni = new Date(q[0], q[1], 0).getDate();
  let intere = 0;
  for (let g = 1; g + 6 <= nGiorni; g++) {
    if (giornoSett(new Date(q[0], q[1] - 1, g)) === 0) intere++;
  }
  return { intere, divisi: nGiorni - intere * 7, riferimento: intere * ore.sett };
}

function costruisciSelezioneMese() {
  $("ore-select").innerHTML = ore.mesi.map((k) => '<option value="' + k + '">' + etichettaMese(k) + "</option>").join("");
  if (!ore.mese || !ore.mesi.includes(ore.mese)) {
    const oggi = meseOggi();
    ore.mese = ore.mesi.includes(oggi) ? oggi : (oggi < ore.mesi[0] ? ore.mesi[0] : ore.mesi[ore.mesi.length - 1]);
  }
  ore.selezione = true;
}

function costruisciOre() {
  const presenti = ore.righe.map((r) => r.volontario);
  const nomi = ORE_ORDINE.filter((n) => presenti.includes(n)).concat(presenti.filter((n) => !ORE_ORDINE.includes(n)));
  $("ore-lista").innerHTML = nomi.map((n) =>
    '<div class="ore-riga" data-n="' + esc(n) + '">' +
      '<div class="ore-testa"><strong>' + esc(titolo(n)) + '</strong><span class="ore-tot"><b></b><span class="ore-obj"></span></span></div>' +
      '<div class="ore-barra"><i></i><span class="tacca"></span></div>' +
      '<div class="ore-sotto"><span class="ore-mancano"></span><span class="ore-prec"></span></div>' +
      '<div class="ore-ctrl">' +
        '<button type="button" data-d="-5" aria-label="Togli 5 ore a ' + esc(titolo(n)) + '">' + MENO + "5</button>" +
        '<button type="button" data-d="-1" aria-label="Togli 1 ora a ' + esc(titolo(n)) + '">' + MENO + "1</button>" +
        '<input type="text" inputmode="decimal" autocomplete="off" aria-label="Ore di ' + esc(titolo(n)) + '">' +
        '<button type="button" class="piu" data-d="1" aria-label="Aggiungi 1 ora a ' + esc(titolo(n)) + '">+1</button>' +
        '<button type="button" class="piu" data-d="5" aria-label="Aggiungi 5 ore a ' + esc(titolo(n)) + '">+5</button>' +
      "</div></div>").join("");
  ore.costruita = true;
}

function paintOre() {
  if (!ore.righe || !ore.mesi.length) {
    $("ore-lista").innerHTML = '<p class="ore-info">Conteggio ore non disponibile. È necessario aggiornare il backend.</p>';
    ore.costruita = false;
    ore.selezione = false;
    return;
  }
  if (!ore.selezione) costruisciSelezioneMese();
  if (!ore.costruita) costruisciOre();
  const calc = oreCalcolo(ore.mese);
  const i = ore.mesi.indexOf(ore.mese);
  const prec = i > 0 ? ore.mesi[i - 1] : null;
  $("ore-select").value = ore.mese;
  $("ore-prec").disabled = i <= 0;
  $("ore-succ").disabled = i >= ore.mesi.length - 1;
  $("ore-obiettivo").innerHTML = "<strong>" + fmtOre(ore.sett) + " ore a settimana</strong><span>" + etichettaMese(ore.mese) + ": riferimento " + fmtOre(calc.riferimento) + " h (" + calc.intere + " settimane intere)</span>";
  $("ore-info").textContent = "Il totale mensile riporta le ore registrate. Il riferimento considera solo le settimane intere; non è una verifica delle " + ore.sett + " ore previste per ciascuna settimana.";
  $("ore-reset").textContent = "Azzera " + etichettaMese(ore.mese).toLowerCase();
  $("ore-lista").querySelectorAll(".ore-riga").forEach((riga) => {
    const n = riga.dataset.n;
    const v = ore.val[chiaveOre(n, ore.mese)] || 0;
    riga.querySelector(".ore-tot b").textContent = fmtOre(v);
    riga.querySelector(".ore-obj").textContent = " h";
    const barra = riga.querySelector(".ore-barra i");
    barra.style.width = Math.min(100, calc.riferimento ? (v / calc.riferimento) * 100 : 0) + "%";
    barra.classList.remove("ok"); // il totale mensile non certifica le singole settimane
    riga.querySelector(".tacca").style.display = "none";
    riga.querySelector(".ore-mancano").textContent = "Rif. " + fmtOre(calc.riferimento) + " h (indicativo)";
    riga.querySelector(".ore-prec").textContent = prec ? etichettaMese(prec).split(" ")[0] + ": " + fmtOre(ore.val[chiaveOre(n, prec)] || 0) + " h" : "";
    const inp = riga.querySelector("input");
    if (document.activeElement !== inp) inp.value = fmtOre(v);
  });
}

// Dati dal server. Chi ha tocchi ancora in coda tiene il valore "ottimistico" finché il server non risponde.
function impostaOre(st, kOk) {
  ore.sett = st.oreSettimanali || 25;
  ore.mesi = st.oreMesi || [];
  ore.righe = st.ore;
  st.ore.forEach((r) => {
    ore.mesi.forEach((m) => {
      const k = chiaveOre(r.volontario, m);
      ore.srv[k] = (r.mesi && r.mesi[m]) || 0;
      const libero = !(ore.coda[k] || []).length && (!ore.attivo[k] || k === kOk);
      if (libero) ore.val[k] = ore.srv[k];
    });
  });
  paintOre();
}

async function oreApi(corpo) {
  if (DEMO) return demoOreApi(corpo);
  const r = await fetchJson(URL_SCRIPT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(r.errore || "Operazione non riuscita.");
  return r;
}

// Le operazioni su una persona e un mese partono una alla volta e in ordine; i +1 ravvicinati si fondono in un'unica richiesta
function accoda(op) {
  const k = chiaveOre(op.nome, op.mese);
  const q = (ore.coda[k] = ore.coda[k] || []);
  const ultimo = q[q.length - 1];
  if (op.azione === "ore_incrementa" && ultimo && ultimo.azione === "ore_incrementa") ultimo.delta += op.delta;
  else if (op.azione === "ore_imposta") { q.length = 0; q.push(op); }
  else q.push(op);
  avviaCoda(k);
}

async function avviaCoda(k) {
  if (ore.attivo[k]) return;
  ore.attivo[k] = true;
  let fallito = false;
  while ((ore.coda[k] || []).length) {
    const op = ore.coda[k].shift();
    try {
      const r = await oreApi({ azione: op.azione, volontario: op.nome, mese: op.mese, delta: op.delta, valore: op.valore });
      impostaOre(r, k);
    } catch (e) {
      toast(e.message, "err");
      ore.coda[k].length = 0;
      fallito = true;
    }
  }
  ore.attivo[k] = false;
  if (fallito) { ore.val[k] = ore.srv[k] || 0; paintOre(); aggiorna(); }
}

function modificaOre(nome, d) {
  const k = chiaveOre(nome, ore.mese);
  const vecchio = ore.val[k] || 0;
  const nuovo = Math.min(999, Math.max(0, Math.round((vecchio + d) * 100) / 100));
  if (nuovo === vecchio) return;
  ore.val[k] = nuovo;
  paintOre();
  accoda({ azione: "ore_incrementa", nome, mese: ore.mese, delta: Math.round((nuovo - vecchio) * 100) / 100 });
}

function impostaOreManuale(nome, inp) {
  const k = chiaveOre(nome, ore.mese);
  const t = inp.value.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) { toast("Scrivi un numero di ore, per esempio 12 o 7,5", "err"); inp.value = fmtOre(ore.val[k] || 0); return; }
  const v = Number(t);
  if (v === (ore.val[k] || 0)) { inp.value = fmtOre(v); return; }
  ore.val[k] = v;
  paintOre();
  accoda({ azione: "ore_imposta", nome, mese: ore.mese, valore: v });
}

function vaiMese(delta) {
  const i = ore.mesi.indexOf(ore.mese) + delta;
  if (i < 0 || i >= ore.mesi.length) return;
  ore.mese = ore.mesi[i];
  paintOre();
}

// ---------- menu utilità (tenda) ----------
function aggiornaAdminSettimana() {
  const iso = $("admin-settimana").value;
  $("admin-sett-anteprima").textContent = settimanaValida(iso) ? periodoSettimana(iso) : "Seleziona un lunedì valido.";
  $("admin-sett-salva").disabled = ccBusy;
}
function passoAdminSettimana(delta) {
  const iso = $("admin-settimana").value;
  $("admin-settimana").value = spostaData(settimanaValida(iso) ? iso : lunediDi(giornoRoma()), delta * 7);
  aggiornaAdminSettimana();
}
async function salvaAdminSettimana() {
  const iso=$("admin-settimana").value;
  if(ccBusy)return;
  if(!settimanaValida(iso)){ccFeedback("Seleziona un lunedì valido.","err");return;}
  if(iso===S.settimana){ccFeedback("Questa settimana è già attiva.","err");return;}
  await ccExecute("admin_settimana",{settimana:iso},$("admin-sett-salva"));
}
const CC_PRIORITA={info:"Informazione",importante:"Importante",emergenza:"Emergenza"};
function ccPrioritaValida(v){return Object.prototype.hasOwnProperty.call(CC_PRIORITA,v)?v:"info";}
let ccPriorita="info";
function ccSetPriorita(v){ccPriorita=ccPrioritaValida(v);document.querySelectorAll("#cc-priority [data-priority]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.priority===ccPriorita)));const p=$("cc-preview");p.dataset.priority=ccPriorita;p.querySelector("strong").textContent=CC_PRIORITA[ccPriorita];p.querySelector("p").textContent=$("cc-annuncio").value||"Anteprima del messaggio";const b=document.querySelector('#admin [data-cc="cc_annuncio"]');if(!ccBusy)b.textContent=$("cc-annuncio").value.trim()?"Pubblica annuncio":"Rimuovi annuncio";}
function ccFeedback(msg,state){$("cc-status").textContent=msg;$("cc-feedback").dataset.state=state;$("cc-retry").hidden=state!=="err"||ccLoaded;if(state!=="wait"&&ccPage!=="home")toast(msg,state);}
let ccPage="home",ccHomeScroll=0,ccPageOrigin=null;
const ccPageNames={"notifications":"Centro notifiche","week":"Prenotazioni","override":"Assegnazioni","config":"Configurazione","roster":"Volontari","notice":"Annunci","snapshot":"Snapshot","log":"Registro","diagnostics":"Diagnostica","performance":"Prestazioni backend","test":"Test","roles":"Ruoli","licenses":"Licenze","services":"Servizi","danger":"Danger zone"};
function ccNavigate(page,restore=true){
  if(authRole==="moderator"&&page!=="notifications"&&page!=="home")return;
  if(page!=="home"&&!ccPageNames[page]||page==="roles"&&!roleAdmin()||page===ccPage&&restore)return;
  const root=$("admin"),home=$("cc-home"),fragments=$("cc-fragments");
  if(ccPage==="home"&&page!=="home"){ccHomeScroll=root.scrollTop;ccPageOrigin=document.activeElement;}
  ccPage=page;root.dataset.ccPage=page;home.hidden=page!=="home";fragments.hidden=page==="home";
  for(const el of fragments.querySelectorAll("[data-cc-fragment]"))el.hidden=el.dataset.ccFragment!==page;
  $("admin-titolo").textContent=page==="home"?"Control Center":ccPageNames[page];$("cc-nav-label").textContent=page==="home"?"AREA RISERVATA":"CONTROL CENTER";
  $("admin-chiudi").setAttribute("aria-label",page==="home"?"Chiudi area riservata":"Torna al Control Center");$("admin-chiudi").querySelector("path").setAttribute("d",page==="home"?"m6 6 12 12M18 6 6 18":"m15 18-6-6 6-6");
  const target=page==="home"?home:fragments.querySelector('[data-cc-fragment="'+page+'"]');target.classList.remove("cc-page-enter","cc-page-back");void target.offsetWidth;target.classList.add(page==="home"&&restore?"cc-page-back":"cc-page-enter");
  root.scrollTop=page==="home"&&restore?ccHomeScroll:0;
  if(restore){if(page==="home"&&ccPageOrigin?.isConnected)ccPageOrigin.focus({preventScroll:true});else $("admin-titolo").focus({preventScroll:true});}
  if(["week","override","config","roster","notice","snapshot","log","danger"].includes(page)&&!ccLoaded&&!ccBusy&&roleAdmin())void ccExecute("cc_read",{},null);
  if(page==="performance"){perfDashboardPaint();if(!$("ios-lab-card").hidden)iosLabPaint();}
  if(page==="notifications")void notifyLoad();
  if(page==="roles"&&!$("roles-list").children.length&&!$("roles-load").disabled)rolesLoad();
  if(page==="licenses"&&!authAdminData&&!authAdminBusy&&!ccBusy)authAdminRequest("auth_admin_list");
  if(page==="services"&&!profData&&!profBusy&&!ccBusy)profRequest("profili_read");
}
let notifyData=null,notifyBusy=false;
async function notifyApi(azione,extra={}){const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione,...extra})});if(!j.ok)throw Error(j.errore||"Operazione non riuscita.");return j;}
function notifyPaint(){
 const mode=$("notify-mode").value;$("notify-people").hidden=mode!=="selected";$("notify-shift-wrap").hidden=mode!=="shift";
 $("notify-preview-title").textContent=$("notify-title").value||"Titolo";$("notify-preview-body").textContent=$("notify-body").value||"Messaggio";
 const names=[...$("notify-people").querySelectorAll("input:checked")],n=mode==="selected"?names.length:mode==="shift"?(S.slot[$("notify-shift").value]||[]).length:mode==="all"?(notifyData?.volontari.length||0):null;
 $("notify-send").textContent=notifyBusy?"Attendi…":"Invia notifica"+(n===null?"":" · "+n);$("notify-send").disabled=notifyBusy||!notifyData?.configured||!$("notify-title").value.trim()||!$("notify-body").value.trim()||n===0;$("notify-refresh").disabled=notifyBusy;
}
async function notifyLoad(){
 if(notifyBusy||!roleStaff())return;notifyBusy=true;notifyPaint();$("notify-status").textContent="Caricamento…";
 try{const j=await notifyApi("notify_read");notifyData=j;const old=new Set([...$("notify-people").querySelectorAll("input:checked")].map(b=>b.value));$("notify-people").replaceChildren(...j.volontari.map(n=>{const l=profMake("label","cc-check"),i=document.createElement("input");i.type="checkbox";i.value=n;i.checked=old.has(n);l.append(i,document.createTextNode(titolo(n)+" · "+(j.counts[n]||0)+" disp."));return l;}));
 const sel=$("notify-shift"),prior=sel.value;sel.replaceChildren(...GIORNI.flatMap((g,d)=>["M","P"].map(t=>new Option(g+" · "+(t==="M"?"Mattina":"Pomeriggio"),d+"-"+t))));if(prior)sel.value=prior;
 $("notify-history").replaceChildren(...j.history.map(r=>{const el=profMake("div","prof-member-card");el.append(profMake("strong","",r.title),profMake("small","prof-note",new Date(r.date).toLocaleString("it-IT")+" · "+r.actor),profMake("p","prof-note",r.target),profMake("small","prof-note",r.accepted+"/"+r.devices+" accettati · "+r.failed+" falliti · "+r.status));return el;}));if(!j.history.length)$("notify-history").textContent="Nessun invio registrato.";
 $("notify-status").textContent=j.configured?"Gateway configurato · "+Object.values(j.counts).reduce((a,b)=>a+b,0)+" dispositivi attivi":"Gateway non configurato.";
 }catch(e){notifyData=null;$("notify-status").textContent=e.message;}finally{notifyBusy=false;notifyPaint();}
}
async function notifyManualSend(){
 if(notifyBusy||!roleStaff()||$("notify-send").disabled)return;
 const extra={mode:$("notify-mode").value,names:[...$("notify-people").querySelectorAll("input:checked")].map(b=>b.value),shift:$("notify-shift").value,settimana:S.settimana,title:$("notify-title").value.trim(),body:$("notify-body").value.trim(),tab:$("notify-tab").value};
 if(!await nativeConfirm("Inviare ai destinatari selezionati?",{title:"Invia notifica",ok:"Invia"}))return;
 notifyBusy=true;notifyPaint();try{const j=await notifyApi("notify_send",extra);$("notify-status").textContent=j.uncertain?"Esito incerto: verifica il registro.":j.accepted+"/"+j.devices+" dispositivi accettati · "+j.failed+" falliti"+(j.logged?"":" · Registro non aggiornato");if(!j.uncertain)$("notify-body").value="";}catch(e){$("notify-status").textContent=e.message+" Verifica il registro prima di riprovare.";}finally{notifyBusy=false;notifyPaint();}
}
async function notifyRequestAction(id,action,btn){
 const r=(S.richieste||[]).find(x=>x.id===id);if(!r||r.stato!=="aperta")return;
 if(action==="reject"&&!await nativeConfirm("Rifiutare senza modificare i turni?",{title:"Rifiuta richiesta",danger:true,ok:"Rifiuta"}))return;
 btn.disabled=true;try{const j=await richiestaApi({azione:action==="reject"?"richiesta_rifiuta":"richiesta_candidatura",id,settimana:r.settimana||S.settimana,disponibile:!(r.candidati||[]).includes(localIdentity)});impostaRichieste(j.richieste,true);toast("Richiesta aggiornata","ok");}catch(e){toast(e.message,"err");}finally{btn.disabled=false;}
}
for(const id of ["notify-mode","notify-people","notify-shift","notify-title","notify-body"])$(id).addEventListener("input",notifyPaint);
$("notify-refresh").onclick=notifyLoad;$("notify-send").onclick=notifyManualSend;
function ccBack(){if(authRole==="moderator"){chiudiAdmin();return;}if(ccPage!=="home"){ccNavigate("home");return;}chiudiAdmin();}
$("cc-home").addEventListener("click",e=>{const b=e.target.closest("[data-cc-page]");if(b)ccNavigate(b.dataset.ccPage);});
$("cc-refresh").onclick=$("cc-retry").onclick=()=>ccExecute("cc_read",{},$("cc-refresh"));
function ccSuccess(azione,d){
  if(azione==="cc_reset"&&bookingV2())return "Programma selezionato azzerato";
  if(azione==="cc_annuncio")return d.annuncio.trim()?"Annuncio pubblicato · "+CC_PRIORITA[d.annuncioPriorita]:"Annuncio rimosso";
  return ({cc_read:"Configurazione aggiornata",prenotazioni_apri:"Prenotazioni aperte",admin_settimana:"Settimana attiva aggiornata",cc_override:"Assegnazioni di "+d.volontario+" salvate",cc_config:"Configurazione salvata",cc_roster:"Elenco volontari aggiornato",cc_snapshot:"Snapshot creato",cc_restore:"Snapshot ripristinato",cc_newweek:"Nuova settimana inizializzata",cc_generate:"Turni generati",cc_reset:"Turni e richieste azzerati"})[azione]||"Operazione completata";
}
function ccSetBusy(busy,button){ccBusy=busy;$("admin").dataset.ccLoading=String(busy);$("cc-refresh").disabled=busy;$("cc-retry").disabled=busy;document.querySelectorAll("#admin [data-cc],#cc-carica,#admin-sett-salva").forEach(b=>{b.disabled=busy;});if(button&&button!==$("cc-refresh")){if(busy){button.dataset.original=button.textContent;button.textContent="Attendi…";button.classList.add("cc-wait");}else{button.textContent=button.dataset.original||button.textContent;button.classList.remove("cc-wait");delete button.dataset.original;}}if(!busy)aggiornaAdminSettimana();}
let ccBusy = false, ccLoaded = false, ccPin="", ccSession=0, ccResolve=null, ccFocus=null, ccExpiry=null;
function ccAuthorized(){return $("admin").classList.contains("aperta")&&(rolesReady?roleAdmin():!!ccPin);}
function ccMasterPopup(label){
  if(roleAdmin())return Promise.resolve("");
  if(ccResolve)return Promise.resolve(null);
  ccFocus=document.activeElement;
  $("cc-master-desc").textContent=label+". Conferma con la password Master.";
  $("cc-master-password").value="";$("cc-master-error").textContent="";
  $("cc-master-dialog").hidden=false;$("admin").inert=true;
  return new Promise(resolve=>{ccResolve=resolve;$("cc-master-password").focus();});
}
function ccMasterClose(value){
  const done=ccResolve;ccResolve=null;
  $("cc-master-password").value="";$("cc-master-error").textContent="";
  $("cc-master-dialog").hidden=true;$("admin").inert=false;
  if(ccFocus&&ccFocus.isConnected)ccFocus.focus({preventScroll:true});ccFocus=null;
  if(done)done(value);
}
async function ccExecute(azione,d,button){
  if(ccBusy||!ccAuthorized())return;
  const session=ccSession,pin=ccPin;
  if(azione!=="cc_read"&&!ccLoaded){ccFeedback("Configurazione non disponibile. Riprova dalla diagnostica.","err");return;}
  ccSetBusy(true,button);
  try{
    if(!roleAdmin()&&azione!=="cc_read"&&azione!=="prenotazioni_apri"){
      const passwordMaster=await ccMasterPopup(button?.dataset.original||"Conferma operazione");
      if(session!==ccSession||document.hidden)return;
      if(passwordMaster===null){ccFeedback("Operazione annullata.","info");return;}
      d.passwordMaster=passwordMaster;
    }
    ccFeedback(azione==="cc_read"?"Caricamento configurazione…":"Operazione in corso…","wait");
    const t=performance.now();let response;
    try{response=await bloccoApi(azione,pin,d);}finally{delete d.passwordMaster;}
    if(session!==ccSession||!$("admin").classList.contains("aperta"))return;
    if(azione==="admin_settimana"){
      if(!settimanaValida(response.settimana))throw Error("Risposta non valida.");
      ++S.seq;S.settimana=response.settimana;S.sel=new Set(S.saved);disegnaTutto();
    }else ccRender(response);
    if(azione!=="cc_read")await aggiorna();
    if(session!==ccSession)return;
    ccKpi();bookingAdminRefresh();
    if(azione==="cc_read")$("cc-diagnostica").textContent += " · "+Math.round(performance.now()-t)+" ms";
    ccFeedback(ccSuccess(azione,d),"ok");
  }catch(e){if(session===ccSession)ccFeedback(e.message,"err");}
  finally{ccSetBusy(false,button);bookingAdminRefresh();}
}
function ccChecks(id, selected) {
  $(id).replaceChildren();
  GIORNI.forEach((g,d)=>["M","P"].forEach(t=>{
    const k=d+"-"+t, lab=document.createElement("label"), input=document.createElement("input");
    lab.className="cc-check";input.type="checkbox";input.value=k;input.checked=selected.includes(k);
    lab.append(input,document.createTextNode(g.slice(0,3)+" "+t));$(id).append(lab);
  }));
}
function u4FilterAdmin(){
 const input=$("u4-admin-search"),result=$("u4-admin-results");if(!input||!result)return;
 const q=input.value.trim().toLocaleLowerCase("it");let n=0;
 for(const tile of $("cc-home").querySelectorAll("[data-cc-page]")){
  const match=!q||tile.textContent.toLocaleLowerCase("it").includes(q);
  tile.toggleAttribute("data-u4-filtered",!match);
  if(match&&!tile.hidden)n++;
 }
 result.textContent=q?n+" strumenti trovati":"";
}
$("u4-admin-search").addEventListener("input",u4FilterAdmin);
function ccKpi(){
  const k=$("cc-kpi");k.replaceChildren();
  const week=$("u4-admin-week");if(week)week.textContent=S.settimana?periodoSettimana(S.settimana):"Settimana non disponibile";
  [["Volontari",S.volontari.length],["Posti occupati",Object.values(S.slot).reduce((a,x)=>a+x.length,0)],["Richieste aperte",(S.richieste||[]).filter(r=>r.stato==="aperta").length],["Prenotazioni",bookingV2()?(S.prenotazioni?.aperte?"Aperte":"Chiuse"):(S.bloccati?"Bloccato":"Aperto")]].forEach(([a,b])=>{
    const el=document.createElement("div"),v=document.createElement("strong");el.className="cc-kpi";v.textContent=b;el.append(document.createTextNode(a),v);k.append(el);
  });
  $("cc-diagnostica").textContent="Backend: "+(S.versione||"non disponibile")+" · Settimana: "+periodoSettimana(S.settimana);
}
function ccRender(r){
  if (!r.config) throw new Error("Aggiorna il backend Control Center.");
  ccLoaded=true;
  const c=r.config;
  $("cc-cap").value=c.capacita;$("cc-ore").checked=c.ore;$("cc-manutenzione").checked=c.manutenzione;
  $("cc-roster").value=c.volontari.join("\n");$("cc-annuncio").value=c.annuncio||"";ccSetPriorita(c.annuncioPriorita);
  ccChecks("cc-chiusi",c.chiusi);
  $("cc-snapshot").replaceChildren(new Option("Seleziona snapshot",""),...(r.snapshots||[]).map(x=>new Option(x.settimana+" · "+x.motivo+" · "+x.data,x.id)));
  queuePickers();
  $("cc-log").textContent=(r.log||[]).map(x=>x.join(" · ")).join("\n")||"Nessuna operazione registrata.";
}
async function ccAction(azione,button){
  if(ccBusy)return;
  if(["cc_config","cc_roster","cc_annuncio","cc_restore"].includes(azione)&&!ccLoaded){ccFeedback("Configurazione non disponibile. Riprova dalla diagnostica.","err");return;}
  const nextTarget=bookingV2()&&((azione==="cc_override"&&$("booking-admin-target").value==="next")||(["cc_reset","cc_generate"].includes(azione)&&$("booking-danger-target").value==="next"));
  const d={settimana:nextTarget?S.prenotazioni?.settimana:S.settimana};
  if(azione==="cc_override"&&$("cc-override").dataset.week!==d.settimana){bookingAdminChecks();ccFeedback("La settimana è cambiata. Controlla nuovamente le assegnazioni.","err");return;}
  const checked=id=>Array.from($(id).querySelectorAll("input:checked"),x=>x.value);
  if(azione==="cc_config"){const cap=Number($("cc-cap").value);if(!Number.isInteger(cap)||cap<1||cap>20){ccFeedback("Inserisci una capienza intera da 1 a 20.","err");return;}Object.assign(d,{capacita:cap,chiusi:checked("cc-chiusi"),ore:$("cc-ore").checked,manutenzione:$("cc-manutenzione").checked});}
  if(azione==="cc_override"){if(!$("cc-vol").value){ccFeedback("Seleziona prima un volontario.","err");return;}Object.assign(d,{volontario:$("cc-vol").value,turni:checked("cc-override")});}
  if(azione==="cc_roster"){d.volontari=$("cc-roster").value.split("\n").map(x=>x.trim().toUpperCase()).filter(Boolean);if(!d.volontari.length){ccFeedback("Inserisci almeno un volontario.","err");return;}if(new Set(d.volontari).size!==d.volontari.length){ccFeedback("Rimuovi i cognomi duplicati.","err");return;}}
  if(azione==="cc_annuncio"){d.annuncio=$("cc-annuncio").value.trim();d.annuncioPriorita=ccPriorita;}
  if(azione==="cc_restore"){d.id=$("cc-snapshot").value;if(!d.id){ccFeedback("Seleziona uno snapshot.","err");return;}d.conferma=await nativeWord("RIPRISTINA");if(d.conferma!=="RIPRISTINA"){ccFeedback(d.conferma===null?"Ripristino annullato.":"Conferma non valida: digita RIPRISTINA.",""+(d.conferma===null?"info":"err"));return;}}
  if(["cc_newweek","cc_reset","cc_generate"].includes(azione)){const parola=azione==="cc_generate"?"GENERA":"AZZERA";d.conferma=await nativeWord(parola);if(d.conferma!==parola){ccFeedback(d.conferma===null?"Operazione annullata.":"Conferma non valida: digita "+parola+".",d.conferma===null?"info":"err");return;}}
  await ccExecute(azione,d,button);
}

function apriAuthTest(){
  if(!$("admin").classList.contains("aperta")||!ccAuthorized()||ccBusy||!$("cc-master-dialog").hidden)return;
  $("auth-test").hidden=false;$("auth-test").scrollTop=0;$("admin").inert=true;
  $("auth-test-close").focus({preventScroll:true});
}
function chiudiAuthTest(restoreFocus=true){
  if($("auth-test").hidden)return;
  $("auth-test").hidden=true;$("admin").inert=false;
  if(restoreFocus&&$("admin").classList.contains("aperta"))$("auth-test-open").focus({preventScroll:true});
}
$("auth-test-open").addEventListener("click",apriAuthTest);
$("auth-test-close").addEventListener("click",()=>chiudiAuthTest());
function apriAdmin(pin) {
  if(ccBusy||(rolesReady?!roleStaff():!/^\d{4,8}$/.test(pin||"")))return;
  $("roles-admin").hidden=!roleAdmin();$("cc-roles-tile").hidden=!roleAdmin();$("roles-list").replaceChildren();$("roles-status").textContent="";$("roles-load").disabled=false;ccHomeScroll=0;ccNavigate("home",false);$("cc-access-note").textContent=roleAdmin()?"Accesso autorizzato · Admin":"Consultazione con PIN; modifiche con password Master.";
  ccPin=roleAdmin()?"":pin;++ccSession;clearTimeout(ccExpiry);ccExpiry=setTimeout(()=>{if($("admin").classList.contains("aperta"))chiudiAdmin();},10*60*1000);
  $("admin").scrollTop=0;ccSetPriorita("info");
  ccLoaded=false;ccFeedback("Configurazione disponibile nelle sezioni dedicate.","info");
  ccKpi();
  if($("u4-admin-search")){$("u4-admin-search").value="";u4FilterAdmin();}
  $("cc-vol").replaceChildren(...S.volontari.map(v=>new Option(titolo(v.nome),v.nome)));
  $("booking-admin-target").value="active";$("booking-danger-target").value="active";bookingAdminChecks();bookingAdminRefresh();
  ccChecks("cc-chiusi",S.nonDisp);
  $("admin").classList.add("aperta");document.body.classList.add("cc-open");
  $("admin-settimana").value = S.settimana || lunediDi(giornoRoma());
  $("admin-settimana-attiva").textContent = periodoSettimana(S.settimana);
  $("admin-errore").textContent = "";
  aggiornaAdminSettimana();
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  $("admin-chiudi").focus({ preventScroll: true });
  if(!rolesReady)ccExecute("cc_read",{},null);else if(!roleAdmin()){ccFeedback("Accesso moderator","ok");ccNavigate("notifications",false);}
}
function chiudiAdmin() {
  authAdminReset();
  profResetAdmin();
  chiudiAuthTest(false);
  document.body.classList.remove("cc-open");clearTimeout(tt);$("toast").className="";
  ccPin="";++ccSession;clearTimeout(ccExpiry);ccLoaded=false;ccMasterClose(null);
  $("admin").classList.remove("aperta");
  document.body.style.overflow = "";
  $("app").inert = false;
  $("fab").inert = false;
  (document.documentElement.dataset.ui4==="1"&&!ospite()&&!minimalAttiva()?document.querySelector('[data-u4-top="apri-tenda"]'):$("apri-tenda"))?.focus({preventScroll:true});
}
function apriTenda() {
  if (!S.pronto) { toast("Caricamento in corso…"); return; }
  $("tenda-pannello").scrollTop = 0;
  apriOverlay("tenda", "tenda-pannello", "tenda-chiudi");
}
function chiudiTenda() { chiudiOverlay("tenda", "tenda-pannello"); }
function apriImpostazioni(){
  $("settings-dark").checked=document.documentElement.dataset.tema!=="light";
  $("settings-minimal").checked=minimalAttiva();
  $("settings-sheet").scrollTop=0;
  apriOverlay("settings-panel","settings-sheet","settings-close");
  $("minimal-view").inert=true;
}
function chiudiImpostazioni(){
  if(!$("settings-panel").classList.contains("aperta")||$("settings-panel").classList.contains("chiude"))return;
  chiudiOverlay("settings-panel","settings-sheet");
  setTimeout(()=>{$("minimal-view").inert=false;(document.documentElement.dataset.ui4==="1"&&!minimalAttiva()&&!ospite()?document.querySelector('[data-u4-top="apri-impostazioni"]'):$(minimalAttiva()?"min-settings":"apri-impostazioni"))?.focus({preventScroll:true});},240);
}

// Web Push: local capability token, no credential or secret in public source.
const PUSH_PUBLIC="BJu3swxYJO0zToGkMtStJYOeZO-naU6aOTE6-_ym3rp73NWWXc2glCVIq0EuzuHU9b72K9tbeLB_m0TFISQVBiY";
let pushBusy=false,pushReg=null,pushSub=null,pushRegistered=false,pushLocalToken="",pushAvailable=false,pushChecked=false;
let pushPromptShown=false,pushPromptChecking=false,pushPromptTimer=0,pushHiddenAt=0,pushExplicitOff=false,pushReminder=false;
function pushPromptBlocked(){
  return ospite()||senzaIdentita()||minimalAttiva()||document.hidden||!$("startup-splash").hidden||!S.pronto||!S.pushDisponibili||DEMO||pushBusy||updateReloading||updateAvailable||updateBusy||updateBlocked()||
    ["tenda","guida","settings-panel","profile-panel","push-panel","vista","admin","cal-modal","scrivi","pin","servizio","giorno-menu","richiesta","sposta","stampa-sede"].some(id=>$(id).classList.contains("aperta"))||!$("booking-panel").hidden||
    ["INPUT","TEXTAREA","SELECT"].includes(document.activeElement?.tagName);
}
function schedulePushPrompt(delay=1800){
  clearTimeout(pushPromptTimer);
  if(ospite()||senzaIdentita()||minimalAttiva()||pushPromptShown||pushExplicitOff||document.hidden)return;
  pushPromptTimer=setTimeout(maybePushPrompt,delay);
}
async function maybePushPrompt(){
  if(ospite()||senzaIdentita()||minimalAttiva()||pushPromptShown||pushPromptChecking||pushExplicitOff||document.hidden||DEMO)return;
  if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))return;
  // A denied permission can only be changed by the user in system/browser settings.
  if(!S.pushDisponibili||!S.pronto)return;
  if(pushPromptBlocked()){schedulePushPrompt(3000);return;}
  pushPromptChecking=true;
  try{
    const reg=await navigator.serviceWorker.getRegistration();
    if(!reg||!reg.active){schedulePushPrompt(5000);return;}
    const sub=await reg.pushManager.getSubscription();
    const token=pushToken(false);
    let registered=false;
    if(token&&sub&&Notification.permission==="granted"){
      const memo=pushStateMemo;
      if(memo&&memo.token===authToken&&memo.device===token&&Date.now()-memo.at<30000)registered=memo.registered;
      else{const res=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"push_status",deviceToken:token})});if(!res.ok)return;registered=!!res.registrato;}
    }
    if(sub&&registered&&Notification.permission==="granted"){pushPromptShown=true;return;}
    if(pushPromptShown||pushExplicitOff)return;
    if(pushPromptBlocked()){schedulePushPrompt(3000);return;}
    apriPush(true);
  }catch(e){/* non disturbare se il server o il browser non sono disponibili */}
  finally{pushPromptChecking=false;}
}
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){pushHiddenAt=Date.now();clearTimeout(pushPromptTimer);}
  else{
    // A return after a meaningful absence counts as a new session.
    if(pushHiddenAt&&Date.now()-pushHiddenAt>=60000){pushPromptShown=false;pushExplicitOff=false;}
    pushHiddenAt=0;schedulePushPrompt();
  }
});
function pushKeyBytes(s){return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
function pushToken(create=false){
  let token=localStorage.getItem("turni-push-device")||"";
  if(!/^[a-f0-9]{64}$/.test(token)&&create){token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");localStorage.setItem("turni-push-device",token);}
  return /^[a-f0-9]{64}$/.test(token)?token:"";
}
async function pushApi(azione,extra={}){
  if(azione!=="push_status")pushStateMemo=null;
  if(!pushLocalToken)throw Error("Identificativo dispositivo assente.");
  const r=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione,deviceToken:pushLocalToken,...extra})});
  if(!r.ok)throw Error(r.errore||"Operazione non riuscita.");
  return r;
}
function pushPaint(){
  const denied=typeof Notification!=="undefined"&&Notification.permission==="denied";
  $("push-enable").hidden=!pushChecked||!pushAvailable||denied||(pushRegistered&&!!pushSub);
  if(pushReminder&&pushRegistered&&pushSub&&!denied)$("push-close").textContent="Chiudi";
  $("push-disable").hidden=!pushChecked||(!pushSub&&!pushRegistered);
  ["push-enable","push-disable","push-close"].forEach(id=>$(id).disabled=pushBusy);
}
function pushMessage(title,detail=""){$("push-state").textContent=title;$("push-detail").textContent=detail;}
function pushFail(e){$("push-error").textContent=e.message||"Errore notifiche.";toast(e.message||"Errore notifiche.","err");}
async function pushRefresh(){
  pushAvailable=false;pushChecked=false;pushRegistered=false;pushSub=null;pushReg=null;
  pushPaint();pushMessage("Verifica in corso…");
  try{
    if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window)){
      pushMessage("Non disponibile","Su iPhone installa l’app nella schermata Home e usa iOS 16.4 o successivo.");return;
    }
    const registration=await navigator.serviceWorker.getRegistration();
    if(!registration||!registration.active){pushMessage("Notifiche non ancora disponibili","Riapri l’app e riprova.");return;}
    pushReg=registration;pushSub=await pushReg.pushManager.getSubscription();pushLocalToken=pushToken(false);
    if(!S.pushDisponibili||DEMO){pushMessage("Notifiche non configurate","La configurazione del server deve essere completata.");return;}
    pushAvailable=true;
    if(pushLocalToken){const r=await pushApi("push_status");pushRegistered=!!r.registrato;}
    if(Notification.permission==="denied")pushMessage("Notifiche bloccate","Consenti le notifiche per questa app nelle impostazioni del dispositivo o del browser, poi riaprila.");
    else if(pushRegistered&&pushSub)pushMessage("Notifiche attive","Attive su questo dispositivo.");
    else if(pushRegistered&&!pushSub){await pushApi("push_unregister");pushRegistered=false;pushMessage("Da riattivare","Registrazione del dispositivo scaduta o rimossa.");}
    else pushMessage("Notifiche non attive","Attiva le notifiche per ricevere gli aggiornamenti.");
    pushChecked=true;
  }catch(e){pushMessage("Verifica non riuscita","Controlla la connessione e riapri la schermata.");pushFail(e);}
  finally{pushChecked=true;pushPaint();}
}
function apriPush(reminder=false){
  if(ospite()||senzaIdentita()||$("push-panel").classList.contains("aperta"))return;
  pushReminder=reminder===true;pushPromptShown=true;
  $("push-panel").dataset.reminder=pushReminder?"1":"0";
  $("push-title").textContent=pushReminder?"Attiva le notifiche":"Comunicazioni";
  radioPanel.reset(pushReminder);
  $("push-intro").textContent=pushReminder?"Non perdere l’apertura delle prenotazioni, gli avvisi e gli aggiornamenti dei turni, anche ad app chiusa.":"Ricevi le notifiche su questo dispositivo anche quando l’app è chiusa.";
  $("push-close").textContent=pushReminder?"Non ora":"Chiudi";
  $("push-error").textContent="";pushBusy=true;pushPaint();
  apriOverlay("push-panel","push-sheet",null);
  pushRefresh().finally(()=>{pushBusy=false;pushPaint();});
}
function chiudiPush(){if(pushBusy)return;radioPanel.close();chiudiOverlay("push-panel","push-sheet");}
async function pushEnable(){
  if(pushBusy||!pushAvailable||!pushReg)return;
  pushBusy=true;pushPaint();$("push-error").textContent="";
  try{
    const permission=await Notification.requestPermission();
    if(permission!=="granted")throw Error("Permesso notifiche non concesso.");
    pushLocalToken=pushToken(true);
    let sub=await pushReg.pushManager.getSubscription();
    if(!sub)sub=await pushReg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKeyBytes(PUSH_PUBLIC)});
    pushSub=sub;
    await pushApi("push_register",{subscription:sub.toJSON()});
    pushRegistered=true;pushMessage("Notifiche attive","Attive su questo dispositivo.");toast("Notifiche attivate","ok");
  }catch(e){pushFail(e);}
  finally{pushBusy=false;pushPaint();if(pushReminder&&pushRegistered&&pushSub&&Notification.permission==="granted")chiudiPush();}
}
async function pushDisable(){
  if(pushBusy)return;pushBusy=true;pushPaint();$("push-error").textContent="";
  try{if(pushSub){await pushSub.unsubscribe();pushSub=null;}if(pushLocalToken&&S.pushDisponibili)await pushApi("push_unregister");pushRegistered=false;pushExplicitOff=true;localStorage.removeItem("turni-push-device");pushLocalToken="";pushMessage("Notifiche disattivate","Disattivate su questo dispositivo.");toast("Notifiche disattivate","ok");}
  catch(e){pushFail(e);}finally{pushBusy=false;pushPaint();}
}

// Stampa del foglio originale: il backend restituisce il PDF, non l'intero spreadsheet.
let stampaSeq = 0, stampaFile = null, stampaUrl = null;
const stampaUrls = new Set();
function liberaStampa() {
  stampaFile = null;
  if (stampaUrl) {
    // Conserva l'URL per il visualizzatore aperto in un'altra scheda.
    const u = stampaUrl;
    setTimeout(() => { URL.revokeObjectURL(u); stampaUrls.delete(u); }, 300000);
    stampaUrl = null;
  }
  $("stampa-apri").removeAttribute("href");
  $("stampa-scarica").removeAttribute("href");
}
function apriStampaSede() {
  $("stampa-sede").classList.add("aperta");
  document.body.style.overflow = "hidden";
  $("app").inert = true;
  $("fab").inert = true;
  $("stampa-chiudi").focus({preventScroll: true});
  caricaStampaSede();
}
function chiudiStampaSede() {
  ++stampaSeq;
  liberaStampa();
  $("stampa-sede").classList.remove("aperta");
  document.body.style.overflow = "";
  $("app").inert = false;
  $("fab").inert = false;
  $("apri-tenda").focus({preventScroll: true});
}
async function caricaStampaSede() {
  const seq = ++stampaSeq;
  liberaStampa();
  $("stampa-azioni").hidden = true;
  $("stampa-riprova").hidden = true;
  $("stampa-stato").textContent = "Preparazione PDF…";
  try {
    if (DEMO) throw new Error("La stampa richiede il Google Sheet collegato.");
    const r = await fetchJson(URL_SCRIPT + "?azione=stampa_sede_pdf&_=" + Date.now());
    if (seq !== stampaSeq) return;
    if (!r.ok) throw new Error(r.errore || "Esportazione non riuscita.");
    if (r.mime !== "application/pdf" || typeof r.pdf !== "string") throw new Error("Aggiorna la distribuzione di Apps Script per abilitare la stampa.");
    const raw = atob(r.pdf);
    if (!raw.startsWith("%PDF-")) throw new Error("Documento PDF non valido.");
    const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    const blob = new Blob([bytes], {type:"application/pdf"});
    const nome = typeof r.nome === "string" && /^Turni-in-sede-[0-9-]+\.pdf$/.test(r.nome) ? r.nome : "Turni-in-sede.pdf";
    stampaUrl = URL.createObjectURL(blob);
    stampaUrls.add(stampaUrl);
    try { stampaFile = new File([blob], nome, {type:"application/pdf"}); } catch (_) { stampaFile = null; }
    $("stampa-apri").href = stampaUrl;
    $("stampa-scarica").href = stampaUrl;
    $("stampa-scarica").download = nome;
    let condivisibile = false;
    try { condivisibile = !!(stampaFile && navigator.share && navigator.canShare && navigator.canShare({files:[stampaFile]})); } catch (_) {}
    $("stampa-condividi").hidden = !condivisibile;
    $("stampa-stato").textContent = condivisibile ? "PDF pronto. Seleziona Stampa nel menu di sistema, se disponibile." : "PDF pronto. Aprilo per stampare oppure scaricalo.";
    $("stampa-azioni").hidden = false;
  } catch (e) {
    if (seq !== stampaSeq) return;
    liberaStampa();
    $("stampa-stato").textContent = e.message || "Impossibile generare il PDF.";
    $("stampa-riprova").hidden = false;
  }
}
async function condividiStampaSede() {
  if (!stampaFile) return;
  try { await navigator.share({files:[stampaFile]}); }
  catch (e) { if (e.name !== "AbortError") $("stampa-stato").textContent = "Condivisione non disponibile. Usa Apri PDF o Scarica PDF per stampare."; }
}

function abilitaTrascinaSu(maniglia, pannello, chiudi) {
  let t = null;
  maniglia.addEventListener("pointerdown", (e) => { t = { y: e.clientY, dy: 0 }; maniglia.setPointerCapture(e.pointerId); pannello.style.transition = "none"; });
  maniglia.addEventListener("pointermove", (e) => {
    if (!t) return;
    t.dy = Math.min(0, e.clientY - t.y);
    pannello.style.transform = "translateY(" + t.dy + "px)";
  });
  const fine = () => {
    if (!t) return;
    const dy = t.dy;
    t = null;
    pannello.style.transition = "";
    if (dy < -90) chiudi(); else pannello.style.transform = "";
  };
  maniglia.addEventListener("pointerup", fine);
  maniglia.addEventListener("pointercancel", fine);
}

// ---------- avvio ----------
$("demo").hidden = !DEMO;
costruisciGiorni();
disegnaGiorni();
$("invia").addEventListener("click", invia);
$("riprova").addEventListener("click", avvia);
$("apri-push").addEventListener("click", apriPush);
$("installa").addEventListener("click", installa);
$("tab-ore").hidden = !ORE_ABILITATE;
$("tabs").style.setProperty("--numero-tab", TAB_ATTIVE.length);
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => vaiTab(t.dataset.tab)));
$("tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const ord = TAB_ATTIVE;
  const nome = ord[(ord.indexOf(S.tab) + (e.key === "ArrowRight" ? 1 : ord.length - 1)) % ord.length];
  vaiTab(nome);
  $("tab-" + nome).focus();
  e.preventDefault();
});
if(!IN_IOS){
window.addEventListener("scroll", () => {
  if (scrollInAttesa) return;
  scrollInAttesa = true;
  requestAnimationFrame(() => { scrollInAttesa = false; suScroll(); });
}, { passive: true });
window.addEventListener("touchstart", () => { toccoHeader=true;annullaSnapHeader();resetMotoHeader();ultimoY=posizioneScroll(); }, { passive:true });
function fineToccoHeader(e) {
  toccoHeader = e.touches.length > 0;
  if (!toccoHeader) programmaSnapHeader();
}
window.addEventListener("touchend", fineToccoHeader, { passive: true });
window.addEventListener("touchcancel", fineToccoHeader, { passive: true });
window.addEventListener("wheel", () => { annullaSnapHeader(); programmaSnapHeader(); }, { passive:true });
if("onscrollend" in document)document.addEventListener("scrollend",()=>{if(!toccoHeader&&!frameSnapHeader&&scrollSnapAtteso===null)snapHeader();},{passive:true});
}
window.addEventListener("resize", () => { annullaSnapHeader(); misuraTestata(); programmaSnapHeader(); });
$("fab").addEventListener("click", () => S.tab==="calendario"?calEdit():apriScrivi(null));
$("lista-avvisi").addEventListener("click", (e) => {
  if (e.target.closest("#av-riprova")) { avvia(); return; }
  const btn = e.target.closest("[data-az]");
  if (!btn) return;
  const id = btn.closest(".avviso").dataset.id;
  if (btn.dataset.az === "modifica") apriScrivi(id);
  else chiediElimina(id);
});
$("sh-annulla").addEventListener("click", () => chiudiScrivi(false));
$("sh-invia").addEventListener("click", inviaAvviso);
$("scrivi").addEventListener("click", (e) => { if (e.target === $("scrivi")) chiudiScrivi(false); });
$("f-testo").addEventListener("input", () => { contaTesto(); autoAltezza(); });
// trascinare la maniglia verso il basso chiude il cassetto
function abilitaTrascina(maniglia, foglio, sovrapposizione, chiudi) {
  let t = null;
  maniglia.addEventListener("pointerdown", (e) => { t = { y: e.clientY, dy: 0 }; maniglia.setPointerCapture(e.pointerId); foglio.style.transition = "none"; });
  maniglia.addEventListener("pointermove", (e) => {
    if (!t) return;
    t.dy = Math.max(0, e.clientY - t.y);
    foglio.style.transform = "translateY(" + t.dy + "px)";
  });
  const fine = () => {
    if (!t) return;
    const dy = t.dy;
    t = null;
    foglio.style.transition = "";
    if (dy > 110) {
      chiudi();
      if (sovrapposizione.classList.contains("aperta") && !sovrapposizione.classList.contains("chiude")) foglio.style.transform = "";
    } else foglio.style.transform = "";
  };
  maniglia.addEventListener("pointerup", fine);
  maniglia.addEventListener("pointercancel", fine);
}
abilitaTrascina($("sh-maniglia"), $("sh-foglio"), $("scrivi"), () => chiudiScrivi(false));
abilitaTrascina($("pin-maniglia"), $("pin-foglio"), $("pin"), () => chiudiPin());
$("stato-btn").addEventListener("click", () => apriPin());
$("booking-home-cta").addEventListener("click",bookingOpen);
$("booking-back").addEventListener("click",()=>bookingClose());
$("booking-save").addEventListener("click",bookingSave);
$("booking-clear").addEventListener("click",()=>{
  const d=bookingDraft,p=S.prenotazioni;
  if(!d||bookingBusy||bookingClosing||!p?.aperte||p.settimana!==d.week||!d.keys.size)return;
  for(const k of [...d.keys])if(!S.nonDisp.includes(k)){d.keys.delete(k);delete d.orari[k];}d.autoKeys.clear();d.suggested=false;bookingRange=null;bookingLockedSync(d,p);
  $("booking-feedback").textContent="";bookingRender();
});
$("booking-days").addEventListener("click",e=>{
  if(!bookingDraft||bookingBusy||!S.prenotazioni?.aperte||S.prenotazioni.settimana!==bookingDraft.week)return;
  const absence=e.target.closest("[data-book-absence]");
  if(absence&&!absence.disabled){
    const i=Number(absence.dataset.bookAbsence),days=bookingDraft.absent;
    if(days.has(i))days.delete(i);else days.add(i);
    $("booking-feedback").textContent="";
    bookingRender();
    $("booking-days").querySelector('[data-book-absence="'+i+'"]')?.focus({preventScroll:true});
    return;
  }
  const slot=e.target.closest("[data-book-slot]"),clock=e.target.closest("[data-book-clock]"),range=e.target.closest("[data-book-range]");
  if(slot){const k=slot.dataset.bookSlot;if(slot.disabled||S.nonDisp.includes(k))return;bookingDraft.autoKeys.delete(k);if(bookingDraft.keys.has(k)){bookingDraft.keys.delete(k);delete bookingDraft.orari[k];if(bookingRange?.key===k)bookingRange=null;}else bookingDraft.keys.add(k);bookingRender();$("booking-days").querySelector('[data-book-slot="'+k+'"]')?.focus({preventScroll:true});}
  else if(clock){if(clock.disabled||S.nonDisp.includes(clock.dataset.bookClock))return;bookingDraft.autoKeys.delete(clock.dataset.bookClock);bookingRangeOpen(clock.dataset.bookClock);}
  else if(range&&bookingRange){const q=bookingRange;if(S.nonDisp.includes(q.key)){bookingLockedSync(bookingDraft,S.prenotazioni);bookingRender();return;}if(range.dataset.bookRange==="standard")delete bookingDraft.orari[q.key];else bookingDraft.orari[q.key]=bookingFmt(q.from)+"–"+bookingFmt(q.to);bookingRange=null;bookingRender();$("booking-days").querySelector('[data-book-clock="'+q.key+'"]')?.focus({preventScroll:true});}
});
$("booking-days").addEventListener("input",e=>{if(!bookingRange)return;const q=bookingRange;if(e.target.id==="booking-from")q.from=Math.min(Number(e.target.value),q.to-15);else if(e.target.id==="booking-to")q.to=Math.max(Number(e.target.value),q.from+15);else return;bookingRangeDraw();});
$("booking-admin-open").addEventListener("click",()=>{if(bookingV2()&&S.prenotazioni&&!S.prenotazioni.aperte)ccExecute("prenotazioni_apri",{settimana:S.prenotazioni.settimana},$("booking-admin-open"));});
$("booking-admin-target").addEventListener("change",bookingAdminChecks);
$("stato-rich").addEventListener("click",()=>apriRichiesta());
$("settimana").addEventListener("click",e=>{const past=e.target.closest("[data-past-toggle]");if(past){pastDayToggle(Number(past.dataset.pastToggle));return;}if(e.target.closest(".srv-disclosure"))return;const el=e.target.closest("[data-day]");if(el)apriGiornoMenu(Number(el.dataset.day));});
$("settimana").addEventListener("keydown",e=>{if(e.target.closest(".srv-disclosure"))return;const el=e.target.closest("[data-day]");if(el&&(e.key==="Enter"||e.key===" ")){e.preventDefault();apriGiornoMenu(Number(el.dataset.day));}});
$("giorno-menu-servizio").addEventListener("click",apriServizio);
$("srv-date-select").addEventListener("change",srvDateChange);
$("srv-plan-open").addEventListener("click",()=>{if(!roleStaff()||!S.pronto||!S.serviziDisponibili)return;chiudiTenda();motionAfter("exit",()=>requestAnimationFrame(openServicePlanner));});
$("srv-cancel").addEventListener("click",chiudiServizio);
$("srv-save").addEventListener("click",()=>salvaServizio());
$("srv-ora").addEventListener("input",srvPaint);
$("servizio").addEventListener("click",e=>{if(e.target===$("servizio"))chiudiServizio();});
abilitaTrascina($("srv-maniglia"),$("srv-foglio"),$("servizio"),chiudiServizio);
$("giorno-menu-richiesta").addEventListener("click",richiestaDaGiorno);
$("giorno-menu-annulla").addEventListener("click",chiudiGiornoMenu);
$("giorno-menu").addEventListener("click",e=>{if(e.target===$("giorno-menu"))chiudiGiornoMenu();});
abilitaTrascina($("giorno-menu-maniglia"),$("giorno-menu-foglio"),$("giorno-menu"),chiudiGiornoMenu);
$("apri-tenda").addEventListener("click", apriTenda);
$("tenda-chiudi").addEventListener("click", chiudiTenda);
$("tenda").addEventListener("click", (e) => { if (e.target === $("tenda")) chiudiTenda(); });
abilitaTrascinaSu($("tenda-maniglia"), $("tenda-pannello"), chiudiTenda);
$("ut-vista").addEventListener("click", () => { chiudiTenda(); motionAfter("exit",()=>requestAnimationFrame(apriVista)); });
$("ut-copia").addEventListener("click", () => { copiaTesto(); });
$("ut-stampa").addEventListener("click", () => { chiudiTenda(); motionAfter("exit",()=>requestAnimationFrame(apriStampaSede)); });
$("stampa-chiudi").addEventListener("click", chiudiStampaSede);
$("stampa-riprova").addEventListener("click", caricaStampaSede);
$("stampa-condividi").addEventListener("click", condividiStampaSede);
$("ut-admin").addEventListener("click", () => { chiudiTenda(); motionAfter("exit",()=>requestAnimationFrame(()=>apriPin("admin_accesso"))); });
$("admin-chiudi").addEventListener("click", ccBack);
$("cc-annuncio").addEventListener("input",()=>ccSetPriorita(ccPriorita));
document.querySelectorAll("#cc-priority [data-priority]").forEach(b=>b.addEventListener("click",()=>ccSetPriorita(b.dataset.priority)));
$("cc-master-cancel").addEventListener("click",()=>ccMasterClose(null));
$("cc-master-form").addEventListener("submit",e=>{e.preventDefault();const p=$("cc-master-password").value;if(p.length<16||p.length>128){$("cc-master-error").textContent="Inserisci la password Master (16–128 caratteri).";toast("Inserisci la password Master (16–128 caratteri).","err");return;}ccMasterClose(p);});
$("cc-master-dialog").addEventListener("click",e=>{if(e.target===$("cc-master-dialog"))ccMasterClose(null);});
$("cc-vol").addEventListener("change",bookingAdminChecks);
document.querySelectorAll("#admin [data-cc]").forEach(b=>b.addEventListener("click",()=>ccAction(b.dataset.cc,b)));
$("admin-settimana").addEventListener("change", aggiornaAdminSettimana);
$("admin-sett-prec").addEventListener("click", () => passoAdminSettimana(-1));
$("admin-sett-succ").addEventListener("click", () => passoAdminSettimana(1));
$("admin-sett-salva").addEventListener("click", salvaAdminSettimana);
document.addEventListener("visibilitychange", () => { if (document.hidden && $("admin").classList.contains("aperta")) chiudiAdmin(); });
{
$("ore-prec").addEventListener("click", () => vaiMese(-1));
$("ore-succ").addEventListener("click", () => vaiMese(1));
$("ore-select").addEventListener("change", () => { ore.mese = $("ore-select").value; paintOre(); });
$("ore-reset").addEventListener("click", () => apriPin("ore_reset"));
$("ore-lista").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-d]");
  if (b) modificaOre(b.closest(".ore-riga").dataset.n, Number(b.dataset.d));
});
$("ore-lista").addEventListener("change", (e) => { if (e.target.matches("input")) impostaOreManuale(e.target.closest(".ore-riga").dataset.n, e.target); });
$("ore-lista").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) e.target.blur(); });
$("ore-lista").addEventListener("focusin", (e) => { if (e.target.matches("input")) e.target.select(); });
}
abilitaTrascina($("rq-maniglia"), $("rq-foglio"), $("richiesta"), chiudiRichiesta);
abilitaTrascina($("sp-maniglia"), $("sp-foglio"), $("sposta"), chiudiSposta);
$("rq-annulla").addEventListener("click", chiudiRichiesta);

function availabilityAdminPaint(){const date=$("availability-date").value,adate=$("availability-absence-date").value,weekFor=v=>[S.settimana,S.prenotazioni?.settimana].find(w=>w&&v>=w&&v<=spostaData(w,6)),dayFor=(w,v)=>GIORNI.findIndex((_,i)=>spostaData(w,i)===v),w=weekFor(date),aw=weekFor(adate),closed=w&&availabilityHoliday(w,dayFor(w,date)),absence=aw&&availabilityAbsences(aw,dayFor(aw,adate))[$("availability-person").value];
  $("availability-date-hint").textContent=w?(closed?"Giornata già chiusa per festività.":"Giornata attualmente aperta."):"Data futura · la chiusura verrà applicata alla settimana corrispondente.";
  $("availability-absence-hint").textContent=aw?(absence?"Stato attuale: "+absence:"Nessuna assenza registrata."):"Scegli una data della settimana corrente o prossima.";
  $("availability-close").disabled=!date||!!closed;$("availability-open").disabled=!date||!!w&&!closed;$("availability-save").disabled=!aw;
}
for(const id of ["availability-date","availability-absence-date","availability-person"])$(id).addEventListener("change",availabilityAdminPaint);
async function availabilityAdminSave(payload,warning){
  if(!roleAdmin()||!S.disponibilitaProtocol)return;
  if(!await nativeConfirm(warning,{title:"Conferma disponibilità",ok:"Conferma"}))return;
  const status=$("availability-status"),buttons=["availability-close","availability-open","availability-save"].map(id=>$(id));buttons.forEach(b=>b.disabled=true);
  try{await richiestaApi(payload);status.textContent="Modifica salvata.";await aggiorna(true);}
  catch(e){status.textContent=e.message;}finally{buttons.forEach(b=>b.disabled=false);availabilityAdminPaint();}
}
$("availability-close").onclick=()=>availabilityAdminSave({azione:"disponibilita_festivo",data:$("availability-date").value,attivo:true},"I turni della giornata verranno cancellati e non potranno essere prenotati.");
$("availability-open").onclick=()=>availabilityAdminSave({azione:"disponibilita_festivo",data:$("availability-date").value,attivo:false},"La giornata sarà riaperta. I turni cancellati non saranno ripristinati.");
$("availability-save").onclick=()=>{const date=$("availability-absence-date").value,week=[S.settimana,S.prenotazioni?.settimana].find(w=>w&&date>=w&&date<=spostaData(w,6));if(!week){$("availability-status").textContent="Seleziona una data della settimana corrente o prossima.";return;}const day=GIORNI.findIndex((g,i)=>spostaData(week,i)===date);availabilityAdminSave({azione:"disponibilita_assenza",settimana:week,giorno:day,volontario:$("availability-person").value,tipo:$("availability-type").value},"La disponibilità del volontario sarà aggiornata. I turni rimossi non saranno ripristinati automaticamente.");};
$("rq-invia").addEventListener("click", inviaRichiesta);
$("richiesta").addEventListener("click", (e) => { if (e.target === $("richiesta")) chiudiRichiesta(); });
$("rq-chi").addEventListener("click", (e) => { const b = e.target.closest(".opz"); if (b&&!b.disabled&&!rq.invio) { rq.vol = b.dataset.v; $("rq-errore").textContent=""; rqPaint(); } });
$("rq-giorno").addEventListener("click", (e) => { const b = e.target.closest(".opz"); if (b&&!b.disabled&&!rq.invio) { rq.settimana=b.dataset.w; rq.giorno = Number(b.dataset.g); $("rq-errore").textContent=""; rqPaint(); } });
$("rq-tipo").addEventListener("click", (e) => { const b = e.target.closest(".opz"); if (b&&!b.disabled&&!rq.invio) { rq.tipo = b.dataset.t; $("rq-errore").textContent=""; rqPaint(); } });
$("sp-modo-sposta").addEventListener("click", () => spModo("sposta"));
$("sp-modo-scambio").addEventListener("click", () => spModo("scambio"));
$("sp-giorno").addEventListener("change", () => { $("sp-partner").value = ""; spPaintScambio(); });
$("sp-partner").addEventListener("change", spPaintScambio);
$("sp-annulla").addEventListener("click", chiudiSposta);
$("sp-conferma").addEventListener("click", confermaSposta);
$("sposta").addEventListener("click", (e) => { if (e.target === $("sposta")) chiudiSposta(); });
$("sp-griglia").addEventListener("click", (e) => {
  const b = e.target.closest(".sp-t");
  if (!b || b.disabled) return;
  if (sp.sel.has(b.dataset.k)) sp.sel.delete(b.dataset.k); else sp.sel.add(b.dataset.k);
  spPaint();
});
$("sp-pin").addEventListener("keydown", (e) => { if (e.key === "Enter") confermaSposta(); });
$("sp-pin").addEventListener("input", () => { $("sp-pin").value = $("sp-pin").value.replace(/\D/g, ""); $("sp-errore").textContent = ""; });
$("lista-richieste").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-az]");
  if (!btn) return;
  const id = btn.closest(".ric").dataset.id;
  if (btn.dataset.az === "sposta") apriSposta(id);
  else if(btn.dataset.az==="offer"||btn.dataset.az==="reject")void notifyRequestAction(id,btn.dataset.az,btn);
  else chiediEliminaRichiesta(id);
});
$("pin-annulla").addEventListener("click", chiudiPin);
$("pin-conferma").addEventListener("click", confermaPin);
$("pin").addEventListener("click", (e) => { if (e.target === $("pin")) chiudiPin(); });
$("pin-campo").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (!$("pin-master-wrap").hidden && !$("pin-master").value) $("pin-master").focus(); else confermaPin(); } });
$("pin-master").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); confermaPin(); } });
$("pin-campo").addEventListener("input", () => { $("pin-campo").value = $("pin-campo").value.replace(/\D/g, ""); $("pin-errore").textContent = ""; });
// la tastiera del telefono non deve coprire il cassetto
if (window.visualViewport) {
  const suViewport = () => {
    if (!["scrivi", "pin", "richiesta", "sposta"].some((id) => $(id).classList.contains("aperta"))) return;
    const vv = window.visualViewport;
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty("--kb", kb + "px");
  };
  window.visualViewport.addEventListener("resize", suViewport);
  window.visualViewport.addEventListener("scroll", suViewport);
}
$("guida-chiudi").addEventListener("click", chiudiGuida);
$("guida").addEventListener("click", (e) => { if (e.target === $("guida")) chiudiGuida(); });
window.matchMedia("(display-mode: standalone)").addEventListener("change", aggiornaInstall);
aggiornaInstall();
// Aggiornamenti PWA: versione indipendente dal backend, controllo senza cache HTTP.

/* Service statistics. Private until server-side member authentication exists. */
let profData=null,profEditId="",profMode="own",profPeriod="all",profSelected="",profBusy=false;
function profMenuOpen(){
  profBookingVisibility();
  $("profile-stats").hidden=ospite()||senzaIdentita();
  if($("profile-stats").hidden)return;
  if(authMode==="secure"){profMemberPage="home";profMemberName=localIdentity;$("profile-panel").classList.remove("prof-subview");$("profile-title").textContent="Il tuo profilo";profMemberLoad();return;}
  $("profile-panel").classList.remove("prof-subview");$("profile-title").textContent="Il tuo profilo";
  const view=$("prof-content");view.replaceChildren(profNextCard(profNextService(localIdentity)),profMake("p","prof-note","Storico e classifica disponibili nell’Area riservata. L’accesso personale sarà attivato con l’autenticazione."));
}
function profResetAdmin(){
  profData=null;profEditId="";profMode="own";profSelected="";profBusy=false;
  $("prof-admin-tools").hidden=true;$("prof-admin-list").replaceChildren();$("prof-admin-view").replaceChildren();$("prof-admin-status").textContent="";
}
function profSetStatus(t){$("prof-admin-status").textContent=t;}
async function profRequest(azione,extra={}){
  if(profBusy||ccBusy||!ccAuthorized())return;
  if(DEMO){profSetStatus("Archivio non disponibile in modalità demo.");return;}
  const session=ccSession,pin=ccPin;profBusy=true;
  const button=$("prof-admin-load");button.disabled=true;
  try{
    const master=await ccMasterPopup(azione==="profili_read"?"Apri archivio servizi":"Conferma modifica archivio");
    if(master===null||session!==ccSession)return;
    profSetStatus("Caricamento…");
    if(!profData)$("prof-admin-view").innerHTML='<div class="prof-sk" aria-hidden="true"></div>';
    const result=await bloccoApi(azione,pin,Object.assign({},extra,{passwordMaster:master}));
    if(session!==ccSession)return;
    if(!Array.isArray(result.profili)||!Array.isArray(result.storico))throw Error("Aggiorna il backend Apps Script per attivare i profili.");
    profData=result;profMemberCache=null;profMemberAt=0;profRenderAdmin();profSetStatus(azione==="profili_read"?"Archivio aggiornato.":"Operazione completata.");
  }catch(e){if(session===ccSession){profSetStatus(e.message);if(!profData)$("prof-admin-view").replaceChildren();}}
  finally{if(session===ccSession){profBusy=false;button.disabled=false;}}
}
function profResetForm(){
  profEditId="";$("prof-admin-date").value="";$("prof-admin-time").value="";
  $("prof-admin-names").querySelectorAll("input").forEach(i=>i.checked=false);
  $("prof-admin-save").textContent="Salva servizio";
}
function profRenderAdmin(){
  $("prof-admin-tools").hidden=false;
  const names=$("prof-admin-names"),select=$("prof-admin-name"),old=select.value;
  names.replaceChildren();select.replaceChildren();
  for(const p of profData.profili){
    const l=document.createElement("label"),c=document.createElement("input");c.type="checkbox";c.value=p.nome;l.append(c,document.createTextNode(titolo(p.nome)));names.append(l);
    select.add(new Option(titolo(p.nome),p.nome));
  }
  if(profData.profili.some(p=>p.nome===old))select.value=old;
  $("prof-admin-date").max=spostaData(giornoRoma(),-1);
  profResetForm();profBalance();profArchive();profRenderView();
}
function profBalance(){$("prof-admin-balance").value=profData?.saldi?.[$("prof-admin-name").value]||0;}
function profArchive(){
  if(!profData)return;
  const month=$("prof-admin-month").value,list=$("prof-admin-list");list.replaceChildren();
  const rows=profData.storico.filter(e=>!month||e.data.startsWith(month)).sort((a,b)=>(b.data+b.ora).localeCompare(a.data+a.ora));
  if(!rows.length){list.textContent="Nessun servizio archiviato.";return;}
  for(const e of rows){
    const row=document.createElement("div");row.className="prof-row";
    const text=document.createElement("div");text.className="prof-person";text.textContent=dataIT(e.data)+(e.ora?" · "+e.ora:"")+" — "+e.volontari.map(titolo).join(", ");
    const edit=document.createElement("button");edit.type="button";edit.textContent="Modifica";edit.onclick=()=>{
      profEditId=e.id;$("prof-admin-date").value=e.data;$("prof-admin-time").value=e.ora;
      $("prof-admin-names").querySelectorAll("input").forEach(i=>i.checked=e.volontari.includes(i.value));
      $("prof-admin-save").textContent="Aggiorna servizio";$("prof-admin-date").focus();
    };
    const del=document.createElement("button");del.type="button";del.textContent="Elimina";del.onclick=async()=>{if(await nativeConfirm("Il servizio sarà rimosso dallo storico.",{title:"Eliminare il servizio?",danger:true,ok:"Elimina"}))profRequest("profili_elimina",{id:e.id});};
    row.append(text,edit,del);list.append(row);
  }
}
function profRenderView(){
  const view=$("prof-admin-view");view.replaceChildren();if(!profData)return;
  const nav=document.createElement("div");nav.className="prof-nav";
  for(const [mode,label] of [["own","Profilo"],["people","Altri volontari"],["rank","Classifica"]]){
    const b=document.createElement("button");b.type="button";b.textContent=label;b.setAttribute("aria-pressed",String(profMode===mode));b.onclick=()=>{profMode=mode;if(mode==="own")profSelected=localIdentity;profRenderView();};nav.append(b);
  }view.append(nav);
  const stats=profData.profili;
  if(profMode==="rank"||profMode==="people"){
    const value=p=>profPeriod==="month"?p.mese:p.totale;
    const ranked=[...stats].sort((a,b)=>value(b)-value(a)||a.nome.localeCompare(b.nome,"it"));
    if(profMode==="rank"){
      const filters=document.createElement("div");filters.className="prof-nav";
      for(const [k,l] of [["all","Complessiva"],["month","Questo mese"]]){const b=document.createElement("button");b.type="button";b.textContent=l;b.setAttribute("aria-pressed",String(k===profPeriod));b.onclick=()=>{profPeriod=k;profRenderView();};filters.append(b);}view.append(filters);
      const top=ranked.filter(p=>value(p)>0).slice(0,3);
      if(top.length===3&&value(top[0])>value(top[1])&&value(top[1])>value(top[2])&&(!ranked[3]||value(top[2])>value(ranked[3]))){const podium=document.createElement("div");podium.className="prof-podium";for(const i of [1,0,2]){const p=top[i],b=document.createElement("button");b.type="button";b.style.minHeight=[110,88,70][i]+"px";b.innerHTML='<strong style="color:'+["#e9b949","#aab8c5","#bb8057"][i]+'">'+(i+1)+'°</strong><span>'+esc(titolo(p.nome))+'</span><small>'+value(p)+' servizi</small>';b.onclick=()=>{profSelected=p.nome;profMode="detail";profRenderView();};podium.append(b);}view.append(podium);}
    }
    const items=profMode==="rank"?ranked:[...stats].sort((a,b)=>a.nome.localeCompare(b.nome,"it"));const max=Math.max(1,...ranked.map(value));
    items.forEach((p,i)=>{
      const row=document.createElement("div");row.className="prof-row"+(p.nome===localIdentity?" mine":"");
      if(profMode==="rank"){const rank=document.createElement("span");rank.className="prof-rank";rank.textContent=(ranked.findIndex(x=>value(x)===value(p))+1)+"°";row.append(rank);}
      const b=document.createElement("button");b.type="button";b.className="prof-person";b.textContent=titolo(p.nome)+(p.nome===localIdentity?" · Tu":"");if(profMode==="rank"){const bar=document.createElement("span");bar.className="prof-meter";const fill=document.createElement("i");fill.style.width=100*value(p)/max+"%";bar.append(fill);b.append(bar);}b.onclick=()=>{profSelected=p.nome;profMode="detail";profRenderView();};
      const count=document.createElement("strong");count.textContent=profMode==="rank"?value(p):p.totale;row.append(b,count);view.append(row);
    });
  }else{
    const p=stats.find(x=>x.nome===(profSelected||localIdentity))||stats[0];if(!p)return;
    const h=document.createElement("h3");h.textContent=titolo(p.nome);view.append(h);
    const k=document.createElement("div");k.className="profile-stat-grid";for(const [v,l] of [[p.totale,"Servizi totali"],[p.mese,"Questo mese"]]){const c=document.createElement("div");c.className="profile-stat";c.innerHTML='<strong>'+Number(v)+'</strong><small>'+l+'</small>';k.append(c);}view.append(k);
    if(p.prossimo){const n=document.createElement("div");n.className="prof-next";n.textContent="Prossimo servizio · "+dataIT(p.prossimo.data)+" · "+p.prossimo.ora;view.append(n);}
    const months=Object.entries(p.mesi).sort((a,b)=>a[0].localeCompare(b[0]));if(months.length){const chart=document.createElement("div");chart.className="prof-chart";const max=Math.max(1,...months.map(x=>x[1]));for(const [m,v] of months){const c=document.createElement("div");c.className="prof-chart-col";c.innerHTML='<span>'+Number(v)+'</span><i style="height:'+Math.max(3,60*v/max)+'px"></i><span>'+esc(m.slice(5)+"/"+m.slice(2,4))+'</span>';chart.append(c);}view.append(chart);}
    const title=document.createElement("h4");title.textContent="Storico servizi";view.append(title);
    if(p.saldo){const note=document.createElement("p");note.className="prof-note";note.textContent="Saldo iniziale: "+p.saldo+" servizi senza data.";view.append(note);}
    for(const e of p.storico){const row=document.createElement("div");row.className="prof-row";row.textContent=dataIT(e.data)+(e.ora?" · "+e.ora:"");view.append(row);}
    if(!p.storico.length){const n=document.createElement("p");n.className="prof-note";n.textContent="Nessun servizio dettagliato.";view.append(n);}
  }

}
$("prof-admin-load").onclick=()=>profRequest("profili_read");
$("prof-admin-new").onclick=()=>{profResetForm();$("prof-admin-date").focus();};
$("prof-admin-cancel").onclick=profResetForm;
$("prof-admin-save").onclick=()=>profRequest("profili_salva",{id:profEditId,data:$("prof-admin-date").value,ora:$("prof-admin-time").value,volontari:[...$("prof-admin-names").querySelectorAll("input:checked")].map(i=>i.value)});
$("prof-admin-name").onchange=profBalance;
$("prof-admin-balance-save").onclick=async()=>{if($("prof-admin-balance").value!==""&&await nativeConfirm("Il saldo riguarda solo i servizi non già registrati.",{title:"Impostare il saldo?",ok:"Imposta"}))profRequest("profili_saldo",{nome:$("prof-admin-name").value,valore:Number($("prof-admin-balance").value)});};
$("prof-admin-month").onchange=profArchive;
$("prof-admin-profiles").onclick=()=>{profMode="own";profSelected=localIdentity;profRenderView();$("prof-admin-view").scrollIntoView({block:"start",behavior:"smooth"});};


let profMemberCache=null,profMemberAt=0,profMemberEpoch=0,profMemberPage="home",profMemberTab="people",profMemberPeriod="all",profMemberName="",profMemberMonth="";
const profSvg=(path)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>';
const profTipsIcon=profSvg('<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="12" cy="12" r="3"/><path d="M6 9h1m10 6h1"/>');
const profChevron=profSvg('<path d="m9 18 6-6-6-6"/>');
const profHistoryIcon=profSvg('<path d="M3 12a9 9 0 1 1 3 6.7M3 3v9h9m0-5v5l4 2"/>');
const profUsersIcon=profSvg('<circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2m1-16a3 3 0 0 1 0 6m5 10v-2a6 6 0 0 0-4-5"/>');
const profCalIcon=profSvg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>');
const profileTrail=[];
const profileUI4=()=>document.documentElement.dataset.ui4==="1";
function profileRemember(){
  if(!profileUI4())return;
  const content=$("profile-page-content");
  profileTrail.push({
    scroll:$("profile-sheet").scrollTop,
    chart:!!content.querySelector(".prof-trend[open]"),
    focus:[...content.querySelectorAll("button")].indexOf(document.activeElement)
  });
}
function profileArrive(back){
  const sheet=$("profile-sheet"),content=$("profile-page-content");
  const saved=back&&profileUI4()?profileTrail.pop():null;
  const chart=content.querySelector(".prof-trend");
  if(chart&&saved?.chart)chart.open=true;
  sheet.scrollTop=saved?.scroll||0;
  if(profileUI4()){
    const origin=saved&&content.querySelectorAll("button")[saved.focus];
    (origin?.getClientRects().length?origin:$("profile-back")).focus({preventScroll:true});
  }
  profileAnimate(back?"profile-backward":"profile-forward");
}
function profMemberPageSet(page,direction="forward"){
  if(profileClosing||page===profMemberPage)return;
  if(direction!=="backward")profileRemember();
  profMemberPage=page;$("profile-panel").classList.toggle("prof-subview",page!=="home");profBookingVisibility();
  $("profile-title").textContent=page==="home"?"Il tuo profilo":page==="custom"?"Personalizza":page==="career"?(profileUI4()?"Carriera":"Carriera e reward"):page==="history"||page==="detailHistory"?"Storico servizi":page==="people"?"Altri volontari":"Profilo volontario";
  if(!profMemberCache&&$("prof-content").getAttribute("aria-busy")!=="true")void profMemberLoad(true);
  else profMemberRender();
  profileArrive(direction==="backward");
}
function profMemberBack(){
  if(profileClosing)return;
  if(profMemberPage==="register")return registroOpen.back();
  if(profMemberPage==="tips")return tipsBack();
  if(profMemberPage==="home"){chiudiProfilo();return;}
  if(profMemberPage==="bookings"){profMemberPage="home";profMenuOpen();profileArrive(true);return;}
  if(profMemberPage==="detailHistory")profMemberPageSet("detail","backward");
  else if(profMemberPage==="detail")profMemberPageSet("people","backward");
  else profMemberPageSet("home","backward");
}
$("profile-back").onclick=profMemberBack;
async function profMemberLoad(force=false){
  const epoch=++profMemberEpoch,view=$("prof-content");
  if(profMemberCache?.nome===localIdentity&&!force&&Date.now()-profMemberAt<60000){view.setAttribute("aria-busy","false");profBookingVisibility();profMemberRender();return;}
  const cached=profMemberCache?.nome===localIdentity;
  if(cached){profMemberRender();if(!profileUI4())profStatus("Aggiornamento statistiche…",false);}
  else{profMemberCache=null;profBookingVisibility();profSkeleton();}
  view.setAttribute("aria-busy","true");
  try{
    const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"profili_personali"})});
    if(!j.ok||!Array.isArray(j.profili)||j.nome!==localIdentity)throw Error(j.errore||"Statistiche non disponibili.");
    if(epoch!==profMemberEpoch)return;
    profMemberCache=j;profMemberAt=Date.now();view.setAttribute("aria-busy","false");if(!["bookings","tips","register"].includes(profMemberPage)){profBookingVisibility();profMemberRender();}
  }catch(e){
    if(epoch!==profMemberEpoch)return;
    view.setAttribute("aria-busy","false");if(["bookings","tips","register"].includes(profMemberPage))return;if(cached)profMemberRender();else profSkeleton(false);profStatus((cached?"Statistiche non aggiornate · ":"")+e.message,true);
  }
}
function profStatus(message,retry){
  const view=$("prof-content");let status=view.querySelector(".prof-home-status");if(!status){status=profMake("div","prof-home-status");status.setAttribute("role","status");view.append(status);}status.replaceChildren(profMake("span","",message));if(retry){const b=profMake("button","id-secondary","Riprova");b.type="button";b.onclick=()=>profMemberLoad(true);status.append(b);}
}
// Keep the interactive shell mounted while the personal statistics are in flight.
function profOverview(view,p,loading=false){
  let card=view.querySelector(":scope > .prof-home-data");
  if(!card||card.dataset.owner!==localIdentity){
    card=profMake("div","prof-member-card prof-home-data");
    card.dataset.owner=localIdentity;
    profMemberStats(p||{nome:localIdentity},card);
    const trend=profMake("details","prof-trend");
    trend.append(profMake("summary","","Attività degli ultimi 6 mesi"),card.querySelector(".prof-chart"));
    card.querySelector("h3").remove();
    card.append(trend);
    const career=profMake("button","prof-progress");
    career.type="button";career.onclick=()=>profMemberPageSet("career");
    const title=profMake("span","prof-progress-title");
    const arrow=profMake("span","prof-menu-chevron");arrow.innerHTML=profChevron;
    title.append(profMake("strong","","Carriera"),profMake("span","prof-level"),arrow);
    const caption=profMake("span","prof-progress-caption");
    caption.append(profMake("span","prof-rank"),profMake("span","prof-xp"));
    const meter=profMake("span","career-meter");meter.append(profMake("i"));
    career.append(title,caption,meter);
    view.replaceChildren(card,career);
  }else{
    const fresh=profMake("div");
    profMemberStats(p||{nome:localIdentity},fresh);
    card.querySelector(".prof-chart").replaceWith(fresh.querySelector(".prof-chart"));
    card.querySelector(".prof-next").replaceWith(fresh.querySelector(".prof-next"));
  }
  view.querySelector(".prof-home-status")?.remove();
  const c=p?careerStats(p):null;
  const values=[...card.querySelectorAll(".profile-stat strong"),view.querySelector(".prof-level"),view.querySelector(".prof-rank"),view.querySelector(".prof-xp")];
  const data=c?[Number(p.totale)||0,Number(p.mese)||0,"Livello "+c.level,c.rank[1],careerNum(c.xp)+" XP"]:[];
  values.forEach((el,i)=>{
    el.textContent=data[i]??"—";
    el.classList.toggle("prof-pending",loading);
    el.setAttribute("aria-hidden",String(loading));
  });
  const meter=view.querySelector(".career-meter");
  meter.classList.toggle("prof-pending",loading);
  meter.firstChild.style.width=(c?.progress||0)+"%";
  const chart=card.querySelector(".prof-chart");
  chart.hidden=!p;
  if(!p)chart.replaceChildren();
  let note=card.querySelector(".prof-chart-state");
  if(!p){
    if(!note){note=profMake("p","prof-note prof-chart-state");chart.after(note);}
    note.textContent=loading?"Caricamento attività…":"Attività non disponibile";
  }else note?.remove();
  if(c){careerCelebrate(c);careerAvatar(c);}
}
function profPendingPage(view,loading){
  const box=profMake("div","prof-member-card prof-wait");
  box.setAttribute("role","status");
  box.append(profMake("span","prof-note",loading?"Caricamento…":"Dati non disponibili"));
  if(loading)for(let i=0;i<3;i++)box.append(profMake("span","prof-pending"));
  view.replaceChildren(box);
}
function profSkeleton(loading=true){
  if(profileUI4()){
    const root=$("prof-content");
    if(profMemberPage==="home")profOverview(root,null,loading);
    else profPendingPage(root,loading);
    return;
  }
  const view=$("prof-content");view.replaceChildren();const section=profMake("section","prof-home-overview");section.append(profMake("h3","","Attività di servizio"));const card=profMake("div","prof-member-card prof-home-data"),grid=profMake("div","profile-stat-grid");card.append(profNextCard(profNextService(localIdentity)));for(const label of ["Servizi totali","Questo mese"]){const stat=profMake("div","profile-stat");stat.append(profMake("span","prof-placeholder-icon"),profMake("strong",loading?"prof-placeholder-number":"","—"),profMake("small","",label));grid.append(stat);}card.append(grid,profMake("h3","","Attività mensile"));const chart=profMake("div","prof-chart prof-chart-placeholder");chart.setAttribute("aria-hidden","true");for(let i=0;i<6;i++){const col=profMake("div","prof-chart-col"),bar=profMake("i");bar.style.height=[24,43,32,55,38,48][i]+"px";col.append(profMake("span","","—"),bar,profMake("span","","—"));chart.append(col);}card.append(chart);section.append(card);view.append(section);const career=profMake("section","prof-home-career");career.append(profMake("h3","","Carriera"),profMake("div","prof-career-placeholder",loading?"Caricamento progressi…":"Progressi non disponibili"));view.append(career);if(loading)profStatus("Caricamento statistiche…",false);
}
function profMake(tag,cls,txt){const el=document.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;return el;}
function profBookingVisibility(){
  const member=!ospite()&&!senzaIdentita(), active=profMemberPage==="bookings";
  const edit=$("profile-edit");
  edit.hidden=!(member&&profMemberPage==="home"&&authMode==="secure");
  edit.disabled=!profileUI4()&&profMemberCache?.nome!==localIdentity;
  edit.onclick=openCustomize;
  const quick=$("u4-profile-quick");if(quick)quick.hidden=!(member&&profMemberPage==="home");
  $("prof-bookings-menu").hidden=!member||profMemberPage!=="home";
  $("prof-bookings-view").hidden=!member||!active;
  const tips=profMemberPage==="tips";
  $("profile-stats").hidden=!member;
  $("prof-reg-view").hidden=!member||!roleAdmin()||profMemberPage!=="register";
  $("prof-content").hidden=active||tips||profMemberPage==="register";
  $("prof-tips-view").hidden=!member||!tips;
  if(member&&profMemberPage==="home"){
    const menu=$("prof-bookings-menu");
    const links=[profMemberLink("Le mie prenotazioni",profCalIcon,profOpenBookings,"Turni salvati e prossima settimana")];
    if(authMode==="secure"){if(roleAdmin())links.push(profMemberLink("Registro personale",profHistoryIcon,()=>registroOpen(),"Archivio e import JSON"));links.push(profMemberLink("Mance in sospeso",profTipsIcon,()=>tipsOpen(),"Contatore personale"),profMemberLink("Ore da recuperare",profSvg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),()=>tipsOpen(true),"Saldo personale di ore e minuti"));const ready=profileUI4()||profMemberCache?.nome===localIdentity;const history=profMemberLink("Storico servizi",profHistoryIcon,()=>{profMemberMonth="";profMemberPageSet("history");},"Archivio delle attività");const people=profMemberLink("Altri volontari",profUsersIcon,()=>{profMemberTab="people";profMemberPeriod="all";profMemberPageSet("people");},"Profili e classifica");const career=profMemberLink("Carriera e ricompense",CAREER_ICON,()=>profMemberPageSet("career"),"Livelli, avatar e temi");for(const b of [history,people,career])b.disabled=!ready;links.push(history,people);if(!profileUI4())links.push(career);}
    const signature=JSON.stringify([localIdentity,authMode,roleAdmin()]);
    if(menu.dataset.signature!==signature||menu.querySelectorAll("button").length!==links.length){menu.replaceChildren(profMake("h3","prof-home-section-label","Attività e strumenti"),...links);menu.dataset.signature=signature;}else{menu.querySelectorAll("button").forEach((b,i)=>{b.disabled=links[i].disabled;});}
  }
}
const tipsFmt=new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"});
let recoveryMode=false,recoveryFromUtilities=false;
function counterFormat(n){
  if(!recoveryMode)return tipsFmt.format(n/100);
  const h=Math.floor(n/60),m=n%60;
  return [h?h+" h":"",m||!h?m+" min":""].filter(Boolean).join(" ");
}
function recoveryAllowed(){
  return authMode==="secure"&&!ospite()&&!supervisore()&&!senzaIdentita();
}
const recoveryItem=$("ut-recovery-item");
new MutationObserver(()=>{recoveryItem.hidden=!recoveryAllowed();})
  .observe($("tenda"),{attributes:true,attributeFilter:["class","aria-hidden"]});
$("ut-recovery").addEventListener("click",()=>{
  if(!recoveryAllowed()||profileClosing||tipsBusy&&tipsReady)return;
  $("ut-recovery").focus({preventScroll:true});
  apriProfilo(true);
});
let tipsSaved=0,tipsDraft=0,tipsRev=0,tipsReady=false,tipsBusy=false,tipsMessage="",tipsConflict=false,tipsEpoch=0;
function tipsRender(){
  if(profMemberPage!=="tips")return;
  const view=$("prof-tips-view"),card=profMake("div","prof-member-card");view.replaceChildren(card);
  const total=profMake("div","tips-total");
  total.append(profMake("small","prof-note",recoveryMode?"Ore da recuperare":"Totale da ricevere"),profMake("strong","",tipsReady?counterFormat(tipsDraft):"—"));
  total.setAttribute("aria-live","polite");card.append(total);
  card.append(profMake("p","prof-note",recoveryMode?"Aggiungi il tempo da recuperare e sottrai quello già recuperato.":"Promemoria personale delle mance da ricevere. Aggiungi le nuove somme e sottrai quelle già ricevute."));
  for(const sign of [1,-1]){
    card.append(profMake("h3","",recoveryMode?(sign>0?"Da recuperare":"Già recuperate"):sign>0?"Aggiungi mancia":"Sottrai mancia ricevuta"));
    const grid=profMake("div","tips-grid");
    for(const n of (recoveryMode?[5,15,30,60,120]:[10,50,100,200,500])){
      const b=profMake("button","",(sign>0?"+":"−")+(recoveryMode?counterFormat(n):(n/100).toLocaleString("it-IT",{minimumFractionDigits:n<100?2:0,maximumFractionDigits:2})));
      b.type="button";b.dataset.sign=sign>0?"plus":"minus";b.setAttribute("aria-label",(sign>0?"Aggiungi ":"Sottrai ")+counterFormat(n));
      b.disabled=!tipsReady||tipsBusy||tipsConflict||tipsDraft+sign*n<0||tipsDraft+sign*n>1000000;
      b.onclick=()=>{tipsDraft+=sign*n;tipsMessage="Modifiche non salvate";tipsRender();};grid.append(b);
    }card.append(grid);
  }
  const status=profMake("p","prof-note tips-status",tipsMessage||(tipsReady?"Saldo salvato: "+counterFormat(tipsSaved):"Caricamento…"));status.setAttribute("role","status");card.append(status);
  const actions=profMake("div","tips-actions");
  const reset=profMake("button","id-secondary",tipsConflict||!tipsReady?"Ricarica":"Annulla modifiche");reset.type="button";reset.disabled=tipsBusy||(!tipsConflict&&tipsReady&&tipsSaved===tipsDraft);
  reset.onclick=()=>{if(tipsConflict||!tipsReady){void tipsLoad();return;}tipsDraft=tipsSaved;tipsMessage="";tipsRender();};
  const save=profMake("button","min-primary",tipsBusy?"Attendi…":"Salva");save.type="button";save.disabled=!tipsReady||tipsBusy||tipsConflict||tipsSaved===tipsDraft;save.onclick=tipsSave;
  actions.append(reset,save);card.append(actions);
}
async function tipsApi(azione,extra={}){
  const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione,...extra})});
  if(j.conflict===true)return j;
  const value=recoveryMode?j.minutes:j.cents;
  if(!j.ok||!Number.isInteger(value)||value<0||value>1000000||!Number.isInteger(j.revision)||j.revision<0)throw Error(j.errore||"Contatore non disponibile.");
  return {value,revision:j.revision};
}
function tipsOpen(recovery=false,fromUtilities=false){
  if(profileClosing||!recoveryAllowed()||tipsBusy&&tipsReady)return;
  if(tipsBusy){++tipsEpoch;tipsBusy=false;}
  recoveryMode=recovery===true;
  recoveryFromUtilities=recoveryMode&&fromUtilities;
  if(!recoveryFromUtilities)profileRemember();
  profMemberPage="tips";$("profile-panel").classList.add("prof-subview");$("profile-title").textContent=recoveryMode?"Ore da recuperare":"Mance in sospeso";profBookingVisibility();
  if(!recoveryFromUtilities)profileArrive(false);
  void tipsLoad();
}
async function tipsLoad(){
  if(tipsBusy)return;const epoch=++tipsEpoch;tipsReady=false;tipsBusy=true;tipsConflict=false;tipsMessage="Caricamento del saldo…";tipsRender();
  try{const j=await tipsApi(recoveryMode?"recupero_read":"mance_read");if(epoch!==tipsEpoch)return;tipsSaved=tipsDraft=j.value;tipsRev=j.revision;tipsReady=true;tipsMessage="";}
  catch(e){if(epoch===tipsEpoch)tipsMessage=e.message;}
  finally{if(epoch===tipsEpoch){tipsBusy=false;tipsRender();}}
}
async function tipsSave(){
  if(tipsBusy||!tipsReady||tipsConflict||tipsSaved===tipsDraft)return;
  tipsBusy=true;tipsMessage="Salvataggio…";tipsRender();
  try{
    const j=await tipsApi(recoveryMode?"recupero_save":"mance_save",{[recoveryMode?"minutes":"cents"]:tipsDraft,revision:tipsRev});
    if(j.conflict){tipsConflict=true;tipsMessage="Saldo modificato su un altro dispositivo. Ricarica prima di modificare.";return;}
    tipsSaved=tipsDraft=j.value;tipsRev=j.revision;tipsMessage="Saldo salvato e sincronizzato.";toast(recoveryMode?"Ore aggiornate":"Mance aggiornate","ok");
  }catch(e){tipsMessage=e.message+" Riprova a salvare.";}
  finally{tipsBusy=false;tipsRender();}
}
async function tipsBack(){
  if(tipsBusy&&tipsReady)return;
  if(tipsReady&&tipsSaved!==tipsDraft&&!await nativeConfirm("Il saldo non salvato verrà scartato.",{title:"Scartare le modifiche?",danger:true,ok:"Scarta"}))return;
  ++tipsEpoch;tipsBusy=false;
  if(recoveryFromUtilities){chiudiProfilo();return;}
  profMemberPage="home";profMenuOpen();profileArrive(true);
}
function profOpenBookings(){
  if(profileClosing||ospite()||senzaIdentita())return;
  profileRemember();profMemberPage="bookings";$("profile-panel").classList.add("prof-subview");
  $("profile-title").textContent="Le mie prenotazioni";profBookingVisibility();
  profRenderBookings();profileArrive(false);
}
function profRenderBookings(){
  if(profMemberPage!=="bookings"||ospite()||senzaIdentita()||profileClosing||!$("profile-panel").classList.contains("aperta"))return;
  const view=$("prof-bookings-view"), today=giornoRoma(),next=bookingV2()?S.prenotazioni:null;
  const signature=JSON.stringify([localIdentity,S.pronto,S.errore,S.settimana,today,S.slot,S.orari,next?.settimana,next?.aperte,next?.miei,next?.orari]);
  if(view.dataset.signature===signature&&view.childElementCount)return;
  view.dataset.signature=signature;view.replaceChildren();
  if(!S.pronto||!settimanaValida(S.settimana)){
    const card=profMake("div","prof-member-card");card.append(profMake("p","prof-note",S.errore?"Prenotazioni non disponibili.":"Caricamento delle prenotazioni…"));view.append(card);return;
  }
  function cardWeek(label,week,keys,orari){
    const card=profMake("div","prof-member-card");view.append(card);
    card.append(profMake("h3","",label),profMake("p","prof-note",periodoSettimana(week)));
    const grid=profMake("div","profile-stat-grid");
    for(const [suffix,caption,svg] of [["M","Mattine",SVG_SOLE],["P","Pomeriggi",SVG_TRAMONTO]]){
      const stat=profMake("div","profile-stat"),ico=profMake("span","prof-stat-icon");ico.innerHTML=svg;ico.style.color="var(--brand)";
      stat.append(ico,profMake("strong","",keys.filter(k=>k.endsWith(suffix)).length),profMake("small","",caption));grid.append(stat);
    }
    card.append(grid);
    if(!keys.length)card.append(profMake("p","prof-note","Non hai prenotazioni per questa settimana."));
    for(const k of keys.slice().sort((a,b)=>ordine(a)-ordine(b))){
      const d=Number(k[0]),morning=k.endsWith("M"),date=spostaData(week,d),time=bookingTimeLabel(k,localIdentity,orari);
      const row=profMake("div","prof-row booking-row"+(date<today?" booking-past":"")),ico=profMake("span","prof-stat-icon");ico.innerHTML=morning?SVG_SOLE:SVG_TRAMONTO;ico.style.color="var(--brand)";
      const copy=profMake("div","booking-copy");copy.append(profMake("strong","",GIORNI[d]+" "+dataIT(date).slice(0,5)),profMake("small","",(morning?"Mattina":"Pomeriggio")+(time?" · "+time:"")));
      row.append(ico,copy);
      if(date===today)row.append(profMake("small","booking-today","Oggi"));
      else if(date===spostaData(today,1))row.append(profMake("small","prof-note","Domani"));
      else if(date<today)row.append(profMake("small","prof-note","Trascorso"));
      card.append(row);
    }
  }
  cardWeek("Settimana attiva",S.settimana,bookingKeys().filter(k=>S.slot[k]?.includes(localIdentity)),S.orari||{});
  if(next&&(next.aperte||next.miei?.length))cardWeek("Prossima settimana",next.settimana,next.miei||[],next.orari||{});
  view.append(profMake("p","prof-note","Sono mostrati solo i turni salvati, non le modifiche ancora da confermare."));
}
function profMemberLink(label,ico,onClick,detail=""){
  const b=profMake("button","prof-link");b.type="button";if(detail){const icon=profMake("span","prof-menu-icon");icon.innerHTML=ico;const copy=profMake("span","prof-menu-copy");copy.append(profMake("strong","",label),profMake("small","",detail));const arrow=profMake("span","prof-menu-chevron");arrow.innerHTML=profChevron;b.append(icon,copy,arrow);}else b.innerHTML=ico+'<span>'+esc(label)+'</span>'+profChevron;b.onclick=onClick;return b;
}
// The weekly schedule keeps today's elapsed entries visible. Filter by Rome local start time only for the next-service card.
const profRomeClock=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function profNowKey(now=new Date()){
  const p=Object.fromEntries(profRomeClock.formatToParts(now).map(x=>[x.type,x.value]));
  return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute;
}
function profNextService(nome,fallback=null,now=new Date(),services=S.servizi,ready=S.serviziDisponibili){
  const current=profNowKey(now);
  const candidates=ready&&Array.isArray(services)?services.filter(x=>Array.isArray(x.volontari)&&x.volontari.includes(nome)):(fallback?[fallback]:[]);
  return candidates.filter(x=>x&&/^\d{4}-\d{2}-\d{2}$/.test(x.data)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x.ora)&&(x.data+"T"+x.ora)>current).sort((a,b)=>(a.data+a.ora).localeCompare(b.data+b.ora))[0]||null;
}
function profNextCard(service){
  const next=profMake("div","prof-next"+(service?"":" prof-next-empty"));next.setAttribute("data-prof-next","");
  const ico=profMake("span","prof-next-icon");ico.innerHTML=srvIcon;
  const copy=profMake("div","prof-next-copy");
  copy.append(profMake("span","prof-next-label","Prossimo servizio"));
  let label="Nessun servizio in programma";
  if(service){
    const today=giornoRoma(),tomorrow=spostaData(today,1);
    const date=new Intl.DateTimeFormat("it-IT",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(service.data+"T12:00:00Z"));
    label=service.data===today?"Oggi":service.data===tomorrow?"Domani, "+date.split(" ").slice(1).join(" "):date.charAt(0).toUpperCase()+date.slice(1);
  }
  copy.append(profMake("strong","prof-next-date",label));next.append(ico,copy);
  if(service)next.append(profMake("span","prof-next-time",service.ora));
  return next;
}
function profRefreshNext(){
  if(profileClosing||!$("profile-panel").classList.contains("aperta")||ospite())return;
  const old=$("prof-content").querySelector("[data-prof-next]");if(!old)return;
  const name=profMemberPage==="detail"?profMemberName:localIdentity,p=profMemberCache?.profili.find(x=>x.nome===name);
  const next=profNextCard(profNextService(name,p?.prossimo));
  if(old.textContent!==next.textContent)old.replaceWith(next);
}
function profMemberStats(p,card){
  const grid=profMake("div","profile-stat-grid");
  for(const [v,label,ico,c] of [[p.totale,"Servizi totali",srvIcon,"var(--service-ink)"],[p.mese,"Questo mese",profCalIcon,"var(--brand)"]]){
    const stat=profMake("div","profile-stat"),icon=profMake("span","prof-stat-icon");icon.style.color=c;icon.innerHTML=ico;stat.append(icon,profMake("strong","",Number(v)||0),profMake("small","",label));grid.append(stat);
  }card.append(profNextCard(profNextService(p.nome,p.prossimo)));
  card.append(grid);
  card.append(profMake("h3","","Attività mensile"));
  const chart=profMake("div","prof-chart"),months=[],now=giornoRoma().slice(0,7),d=new Date(now+"-01T12:00:00Z");
  for(let i=5;i>=0;i--){const a=new Date(d);a.setUTCMonth(d.getUTCMonth()-i);const k=a.toISOString().slice(0,7);months.push([k,Number(p.mesi?.[k])||0]);}
  const max=Math.max(1,...months.map(x=>x[1]));for(const [m,v] of months){const c=profMake("div","prof-chart-col"),bar=profMake("i");bar.style.height=Math.max(3,64*v/max)+"px";if(!v)bar.style.background="var(--line)";c.append(profMake("span","",v),bar,profMake("span","",new Intl.DateTimeFormat("it-IT",{month:"short",timeZone:"UTC"}).format(new Date(m+"-01T12:00:00Z"))));chart.append(c);}card.append(chart);
}

/* Career: purely cosmetic, deterministic from archived service statistics.
   No XP from bookings, no client writes to the activity archive. */
const CAREER_RANKS=[[1,"Recluta del Sacro Giubbotto","common"],[5,"Novizio della Sede","common"],[10,"Scudiero del Lampeggiante","common"],[15,"Custode delle Chiavi","rare"],[20,"Operatore del Sacro Telo","rare"],[25,"Cavaliere della Spinale","rare"],[30,"Gran Cerimoniere del Citofono","rare"],[35,"Custode della Sacra Barella","epic"],[40,"Tribuno dei Trasporti","epic"],[45,"Prefetto del Terzo Piano","epic"],[50,"Maresciallo del Lampeggiante","epic"],[55,"Console del Giubbotto","epic"],[60,"Arcidiacono dell’Ambulanza","legendary"],[65,"Paladino della Confederazione Immaginaria","legendary"],[70,"Gran Visir dei Trasporti","legendary"],[75,"Inquisitore Confederale","legendary"],[80,"Arconte del Sacro Telo","mythic"],[85,"Imperatore delle Rampe","mythic"],[90,"Supremo Governatore del Multiverso","mythic"],[95,"Ascendente del Soccorso Cosmico","mythic"],[100,"Sua Misericordiosità Eterna","mythic"]];
const CAREER_REWARDS=[{"key":"first","n":1,"name":"Battesimo del giubbotto","title":"Recluta operativa","rarity":"common","frame":"common","frameName":"Stemma della recluta"},{"key":"two","n":2,"name":"Tutorial completato","title":"NPC promosso a giocatore","rarity":"common"},{"key":"three","n":3,"name":"La trilogia del telo","title":"Terzo episodio","rarity":"common"},{"key":"five","n":5,"name":"Ma oggi non riposavo?","title":"Reperibile per vocazione","rarity":"common","bonus":50},{"key":"seven","n":7,"name":"Sette servizi, sette sacramenti","title":"Chierico del Giubbotto","rarity":"common"},{"key":"ten","n":10,"name":"Fast & Misericordious","title":"Pilota del Sacro Telo","rarity":"rare","frame":"rare","frameName":"Circuito ciano","bonus":100},{"key":"twelve","n":12,"name":"Il citofono colpisce ancora","title":"Evocato dalla centrale","rarity":"rare"},{"key":"fifteen","n":15,"name":"Side quest infinita","title":"Esploratore della provincia","rarity":"rare","bonus":100},{"key":"eighteen","n":18,"name":"La sede è il mio spawn point","title":"Respawn Confederale","rarity":"rare","frame":"navy","frameName":"Nastro blu notte"},{"key":"twenty","n":20,"name":"Obiettivo aggiornato","title":"Specialista delle missioni secondarie","rarity":"rare","bonus":150},{"key":"twentyfive","n":25,"name":"Il giubbotto è la mia skin","title":"NPC della sede","rarity":"epic","frame":"epic","frameName":"Aura ametista","bonus":150},{"key":"thirty","n":30,"name":"L’espansione non richiesta","title":"Protagonista del DLC","rarity":"epic","bonus":200},{"key":"thirtyfive","n":35,"name":"Il telo ha scelto te","title":"Prescelto del Sacro Telo","rarity":"epic","frame":"teal","frameName":"Sigillo smeraldo"},{"key":"forty","n":40,"name":"La confederazione chiama","title":"Ministro delle convocazioni","rarity":"epic","bonus":200},{"key":"fortyfive","n":45,"name":"Quest log sovraccarico","title":"Archivista delle missioni","rarity":"epic"},{"key":"fifty","n":50,"name":"Non era previsto dal progetto","title":"Sopravvissuto Confederale","rarity":"legendary","frame":"legendary","frameName":"Alloro dorato","bonus":300},{"key":"fiftyfive","n":55,"name":"Patch notes: ancora servizi","title":"Veterano della versione stabile","rarity":"legendary"},{"key":"sixty","n":60,"name":"Dark Souls: il terzo piano","title":"Signore delle Scale (onorario)","rarity":"legendary","frame":"ember","frameName":"Brace del terzo piano","bonus":200},{"key":"sixtyfive","n":65,"name":"Il Sacro Telo II","title":"Custode della reliquia","rarity":"legendary"},{"key":"seventy","n":70,"name":"Il Gran Consiglio immaginario","title":"Gran Cerimoniere","rarity":"legendary","bonus":250},{"key":"seventyfive","n":75,"name":"Boss finale della burocrazia","title":"Distruttore di moduli","rarity":"legendary","frame":"royal","frameName":"Corona confederale","bonus":300},{"key":"eighty","n":80,"name":"Platino misericordioso","title":"Collezionista di missioni","rarity":"mythic","bonus":250},{"key":"ninety","n":90,"name":"L’ambulanza del destino","title":"Arconte del Multiverso","rarity":"mythic","frame":"cosmic","frameName":"Eclissi cosmica","bonus":300},{"key":"hundred","n":100,"name":"Servizio Civile Prestige","title":"Dipendente non dipendente","rarity":"mythic","frame":"mythic","frameName":"Sigillo dell’eternità","bonus":500},{"key":"double","n":1,"metric":"double","name":"Il bis della misericordia","title":"Doppia convocazione","rarity":"rare"},{"key":"double3","n":3,"metric":"double","name":"Una giornata non bastava","title":"Doppio capitolo","rarity":"epic"},{"key":"morning","n":5,"metric":"morning","name":"Il carburante del volontario","title":"Caffeinomane Confederale","rarity":"rare"},{"key":"morning15","n":15,"metric":"morning","name":"Prima dell’alba (quasi)","title":"Custode della moka","rarity":"epic"},{"key":"afternoon","n":5,"metric":"afternoon","name":"Il tramonto può aspettare","title":"Cavaliere del pomeriggio","rarity":"rare"},{"key":"afternoon15","n":15,"metric":"afternoon","name":"Sole al tramonto, giubbotto acceso","title":"Araldo del crepuscolo","rarity":"epic"},{"key":"months1","n":1,"metric":"months","name":"Il primo capitolo","title":"Prologo completato","rarity":"common"},{"key":"months","n":3,"metric":"months","name":"Presenza scenica","title":"Entità persistente","rarity":"epic"},{"key":"months6","n":6,"metric":"months","name":"Mezza stagione","title":"Veterano di metà campagna","rarity":"legendary"},{"key":"months9","n":9,"metric":"months","name":"La saga continua","title":"Custode delle nove lune","rarity":"legendary"},{"key":"months12","n":12,"metric":"months","name":"Titoli di coda","title":"Leggenda della stagione","rarity":"mythic"},{"key":"days5","n":5,"metric":"days","name":"Calendario delle side quest","title":"Esploratore del calendario","rarity":"common"},{"key":"days20","n":20,"metric":"days","name":"Missioni su più fronti","title":"Cartografo delle convocazioni","rarity":"rare"},{"key":"days40","n":40,"metric":"days","name":"La saga del giubbotto","title":"Cronista della Misericordia","rarity":"epic"},{"key":"lv10","n":10,"metric":"level","name":"Prima promozione immaginaria","title":"Scudiero certificato da nessuno","rarity":"rare"},{"key":"lv30","n":30,"metric":"level","name":"Il preferito del Governatore","title":"Consigliere del Sacro Lampeggiante","rarity":"epic"},{"key":"lv50","n":50,"metric":"level","name":"Metà della leggenda","title":"Eroe della campagna","rarity":"legendary"},{"key":"lv75","n":75,"metric":"level","name":"Il concilio segreto","title":"Membro del conclave immaginario","rarity":"legendary"},{"key":"lv100","n":100,"metric":"level","name":"Misericordia New Game+","title":"Leggenda senza fine","rarity":"mythic"}];
const CAREER_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l8 4v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM12 7l1.5 3 3.5.5-2.5 2.5.6 3.5L12 15l-3.1 1.5.6-3.5L7 10.5l3.5-.5z"/></svg>';
const CAREER_LOCK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
const careerNum=n=>Number(n).toLocaleString("it-IT");
function careerStats(p){
  const total=Math.max(0,Math.floor(Number(p?.totale)||0)),history=Array.isArray(p?.storico)?p.storico:[],days=new Map();
  let morning=0,afternoon=0;for(const e of history){if(!e?.data)continue;days.set(e.data,(days.get(e.data)||0)+1);if(/^([01]\d|2[0-3]):[0-5]\d$/.test(e.ora||"")){if(e.ora<"13:00")morning++;else afternoon++;}}
  const double=[...days.values()].filter(n=>n>=2).length,months=new Set(history.map(e=>e.data?.slice(0,7)).filter(Boolean)).size;
  const bonus=CAREER_REWARDS.filter(r=>!r.metric&&total>=r.n).reduce((a,r)=>a+(r.bonus||0),0);
  const xp=total*100+bonus;
  const threshold=lv=>Math.round(11500*Math.pow((lv-1)/99,.92)/10)*10;
  let level=1;while(level<100&&xp>=threshold(level+1))level++;
  const base=threshold(level),next=threshold(Math.min(100,level+1));
  const rank=[...CAREER_RANKS].reverse().find(r=>level>=r[0])||CAREER_RANKS[0];
  const metrics={total,double,morning,afternoon,months,days:days.size,level};
  const rewards=CAREER_REWARDS.map(r=>({...r,value:metrics[r.metric||"total"],unlocked:metrics[r.metric||"total"]>=r.n}));
  return {total,xp,level,base,next,progress:level===100?100:Math.max(0,Math.min(100,100*(xp-base)/(next-base))),rank,rewards};
}
const careerKey=()=> "turni-career-v1:"+localIdentity;

const CAREER_THEMES=[{"id":"cyber","level":3,"name":"Night City 2077","desc":"Neon giallo, ciano elettrico e grafite","bg":"#0d0e17","card":"#1c2030","brand":"#fcee09","accent":"#00e5ff","muted":"#9ba6be","line":"#373c54","a":"#242a40","b":"#135067","ink":"#f4f4fa"},{"id":"palermo","level":8,"name":"Rosanero","desc":"Palermo, rosa e nero","bg":"#151017","card":"#251b26","brand":"#f2a4c7","accent":"#f7c4da","muted":"#c5adbf","line":"#48303e","a":"#a74070","b":"#af4c7b","ink":"#f4f4fa"},{"id":"mise","level":12,"name":"Misericordia Heritage","desc":"Blu confederale e oro intenso","bg":"#08192e","card":"#112c46","brand":"#57c8ff","accent":"#ffd60a","muted":"#a7bfd5","line":"#284964","a":"#07538d","b":"#086da5","ink":"#f4f4fa"},{"id":"mono","level":18,"name":"Monochrome","desc":"Grafite, bianco e argento","bg":"#101010","card":"#202020","brand":"#dedede","accent":"#ffffff","muted":"#b0b0b0","line":"#3e3e3e","a":"#414141","b":"#555555","ink":"#f4f4fa"},{"id":"vapor","level":25,"name":"Vaporwave 1989","desc":"Rosa neon e viola sintetico","bg":"#150f2e","card":"#241c43","brand":"#f79bd8","accent":"#76e5ec","muted":"#c3b4e1","line":"#483666","a":"#7441aa","b":"#a23987","ink":"#f4f4fa"},{"id":"terminal","level":32,"name":"Terminal 1984","desc":"Fosforo verde e nero","bg":"#07130c","card":"#10241a","brand":"#70ef9b","accent":"#b8ffbd","muted":"#a0bea8","line":"#254b33","a":"#176238","b":"#1b7542","ink":"#f4f4fa"},{"id":"blood","level":40,"name":"Crimson Oath","desc":"Rosso cupo e ambra","bg":"#1a0b11","card":"#30151d","brand":"#ff8792","accent":"#ffca78","muted":"#d1a5ac","line":"#572a36","a":"#91243d","b":"#a53149","ink":"#f4f4fa"},{"id":"arctic","level":50,"name":"Arctic Rescue","desc":"Blu ghiaccio e petrolio","bg":"#071d27","card":"#12313d","brand":"#a4e8ff","accent":"#e1fbff","muted":"#b0cbd2","line":"#30535f","a":"#176780","b":"#237994","ink":"#f4f4fa"},{"id":"sunset","level":60,"name":"Sunset Protocol","desc":"Arancio, rame e notte","bg":"#21130e","card":"#36211a","brand":"#ffbd83","accent":"#ffe0a6","muted":"#d1b3a5","line":"#583d31","a":"#925026","b":"#a9552b","ink":"#f4f4fa"},{"id":"abyss","level":70,"name":"Abyssal Order","desc":"Viola profondo e cristallo","bg":"#110c25","card":"#221a3e","brand":"#c1a8ff","accent":"#91b7ff","muted":"#bdb0d8","line":"#40345d","a":"#583bb1","b":"#7247b3","ink":"#f4f4fa"},{"id":"gold","level":80,"name":"Confederale Prestige","desc":"Oro antico e ossidiana","bg":"#17140b","card":"#2b2414","brand":"#f6d575","accent":"#fff0ab","muted":"#c9bd9a","line":"#514528","a":"#79601e","b":"#866822","ink":"#f4f4fa"},{"id":"void","level":90,"name":"Evento di Estinzione","desc":"Fucsia cosmico e blu elettrico","bg":"#09091d","card":"#1b1637","brand":"#e8a4ff","accent":"#76b5ff","muted":"#bcb2da","line":"#42375f","a":"#6939a3","b":"#434eac","ink":"#f4f4fa"},{"id":"eternal","level":100,"name":"Misericordia ∞","desc":"Oro, perla e blu reale","bg":"#0d1828","card":"#1c3049","brand":"#ffe6a1","accent":"#b5deff","muted":"#b9c9de","line":"#43536e","a":"#725b29","b":"#47567c","ink":"#f4f4fa"}];
const CAREER_AVATAR_FALLBACK=[{"id":"initial","name":"Iniziale","level":1,"file":null},{"id":"shield","name":"Scudiero","level":1,"file":"shield.png"},{"id":"ambulance","name":"Ambulanza pixel","level":5,"file":"ambulance.png"},{"id":"robot","name":"Operatore 2077","level":3,"file":"robot.png"},{"id":"crown","name":"Gran Visir","level":50,"file":"crown.png"}];
let careerAvatars=CAREER_AVATAR_FALLBACK,careerAvatarLoading=null,careerAvatarLoaded=false,careerAvatarFetchedAt=0;
const MONOGRAM_LEVELS=[1,1,1,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,17,19,21,23,25,28,30,33,36,40,45,50,55,60,65,75,90,100];
// Stable palette IDs are stored with the initials in AvatarVolontari.
const monogramColors=[
 ["Oceano","#0369a1"],["Bosco","#047857"],["Viola","#6d28d9"],["Grafite","#384256"],
 ["Lampone","#be185d"],["Rame","#b45309"],["Indaco","#4338ca"],["Laguna","#0e7490"],
 ["Fragola","#be123c"],["Salvia","#53734c"],["Cobalto","#1d4ed8"],["Prugna","#86198f"],
 ["Pesca","#fec7a7"],["Menta","#86efce"],["Lavanda","#c4b5fd"],["Cielo","#9ddcff"],
 ["Rosa","#f9a8d4"],["Limone","#fde68a"],["Petrolio","#134e4a"],["Bordeaux","#761b39"],
 ["Mezzanotte","#172554"],["Melanzana","#4c1d69"],["Caffè","#633b30"],["Ardesia","#273944"],
 ["Corallo","#ff8579"],["Turchese","#29dbc5"],["Mango","#ffb33a"],["Lilla","#dc9cff"],
 ["Lime","#b6ee42"],["Ghiaccio","#c6f4ff"],["Fluo","#63ff9c"],["Orchidea","#ff80d5"],
 ["Perla","#f6f1e7"],["Ossidiana","#101014"],["Argento","#cbd5e1"],["Oro","#ffcf40"]
].map(([name,bg],i)=>({name,bg,level:MONOGRAM_LEVELS[i],ink:(i>=12&&i<18||i>=24&&i!==33)?"#101828":"#fff"}));
function monogramFrom(id){
 if(typeof id!=="string")return null;
 const match=/^mono:(0|[1-9][0-9]?):([A-ZÀ-ÖØ-Þ]{1,2})$/.exec(id);
 if(!match||match[0]!==id)return null;
 const color=monogramColors[Number(match[1])];
 return color?{...color,id,index:Number(match[1]),letters:match[2]}:null;
}
let customTab="letters",customDraft=null;
function openCustomize(){
 const saved=monogramFrom(careerPrefs().avatar);
 customDraft={letters:saved?.letters||"",index:saved?.index||0};
 customTab="letters";profMemberPageSet("custom");
}
function renderMonogram(c,card){
 const draft=customDraft,initial=localIdentity[0].toUpperCase();
 const intro=profMake("div","mono-intro"),preview=profMake("span","mono-preview");
 const label=profMake("label","mono-label","Sigla"),field=profMake("input","mono-input");
 field.placeholder=initial;field.value=draft.letters;field.maxLength=2;field.autocapitalize="characters";field.autocomplete="off";field.spellcheck=false;
 label.append(field,profMake("small","","Una o due lettere"));
 intro.append(preview,label);
 const status=profMake("span","mono-status"),grid=profMake("div","mono-grid");
 const save=profMake("button","mono-save"),reset=profMake("button","mono-reset","Ripristina iniziale");
 save.type=reset.type="button";status.setAttribute("role","status");
 const busy=sharedAvatarBusy||sharedFrameBusy;
 field.disabled=busy;
 const current=careerPrefs().avatar||"initial";
 reset.disabled=busy||current==="initial";
 reset.onclick=()=>{customDraft={letters:"",index:0};saveSharedAvatar(careerAvatars[0],c);};
 function update(){
  const color=monogramColors[draft.index],letters=draft.letters||initial;
  const id="mono:"+draft.index+":"+letters,valid=monogramFrom(id);
  preview.style.background=color.bg;preview.style.color=color.ink;preview.textContent=valid?letters:"?";
  preview.dataset.careerFrame=sharedFrameFor(localIdentity);
  field.setAttribute("aria-invalid",String(!valid));
  status.textContent=valid?color.name+" · Livello "+c.level:"Usa solo lettere, senza spazi o numeri.";
  save.disabled=busy||!valid||id===current||color.level>c.level;
  save.textContent=busy?"Salvataggio…":id===current?"Sigla in uso":"Usa questa sigla";
  save.onclick=()=>{if(valid&&!save.disabled)saveSharedAvatar(valid,c);};
  Array.from(grid.children).forEach((b,i)=>b.setAttribute("aria-pressed",String(draft.index===i)));
 }
 field.oninput=()=>{draft.letters=field.value.normalize("NFC").toUpperCase();update();};
 field.onblur=()=>{if(draft.letters.length<=2)field.value=draft.letters;};
 field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();save.click();}};
 monogramColors.forEach((color,i)=>{
  const b=profMake("button","mono-choice"),dot=profMake("span","mono-dot");
  b.type="button";b.disabled=busy||c.level<color.level;
  b.title=color.name+" · Livello "+color.level;b.setAttribute("aria-label",b.title);
  dot.style.background=color.bg;dot.style.color=color.ink;
  if(c.level<color.level)dot.innerHTML=CAREER_LOCK;
  b.append(dot,profMake("small","",c.level<color.level?"Lv "+color.level:color.name));
  b.onclick=()=>{draft.index=i;update();};grid.append(b);
 });
 card.append(intro,status,save,grid,reset,profMake("p","prof-note","La sigla sostituisce l’immagine anche nei turni. Il nome del profilo resta invariato."));
 update();
}

function careerAvatarURL(a){return a?.file?new URL("avatars/"+a.file,location.href).href:"";}
function careerAvatarPaint(el,a,letter){el.replaceChildren();
  if(a?.letters){
    el.dataset.mono=a.letters.length;el.style.setProperty("--mono-bg",a.bg);el.style.setProperty("--mono-ink",a.ink);
    el.textContent=a.letters;return;
  }
  delete el.dataset.mono;el.style.removeProperty("--mono-bg");el.style.removeProperty("--mono-ink");
  if(!a?.file){el.textContent=letter;return;}const img=document.createElement("img");img.className="career-avatar-image";img.alt="";img.src=careerAvatarURL(a);img.onerror=()=>{if(img.isConnected){el.replaceChildren();el.textContent=letter;}};el.append(img);}
function careerAvatarCatalog(){
  if(careerAvatarLoaded&&Date.now()-careerAvatarFetchedAt<60000)return Promise.resolve(careerAvatars);
  if(careerAvatarLoading)return careerAvatarLoading;
  careerAvatarLoading=fetch(new URL("avatars/catalog.json",location.href),{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("catalog");return r.json();}).then(j=>{
    if(!Array.isArray(j.avatars))throw Error("catalog");
    const seen=new Set(["initial","__proto__","constructor","prototype"]);const valid=j.avatars.filter(a=>{
      if(!a||typeof a.id!=="string"||!/^[a-z0-9_-]{1,48}$/.test(a.id)||seen.has(a.id)||typeof a.name!=="string"||!a.name.trim()||a.name.length>60||!Number.isInteger(a.level)||a.level<1||a.level>100||typeof a.file!=="string"||!/^[a-zA-Z0-9_-]+\.png$/i.test(a.file))return false;
      seen.add(a.id);return true;
    });if(valid.length!==j.avatars.length)throw Error("Invalid avatar catalog");careerAvatars=[CAREER_AVATAR_FALLBACK[0],...valid];careerAvatarLoaded=true;careerAvatarFetchedAt=Date.now();return careerAvatars;
  }).catch(()=>{careerAvatarFetchedAt=Date.now();return careerAvatars;}).finally(()=>{careerAvatarLoading=null;});return careerAvatarLoading;
}
function careerThemeApply(){
  const root=document.documentElement,prefs=(!localIdentity||localIdentity==="guest")?{}:careerPrefs(),lv=Number(prefs.lastLevel)||1;
  const theme=CAREER_THEMES.find(t=>t.id===prefs.theme&&lv>=t.level),profile=CAREER_THEMES.find(t=>t.id===prefs.profileColor&&lv>=t.level);
  const previousTheme=root.dataset.careerTheme,previousMode=root.dataset.tema;
  root.dataset.careerTheme=theme?.id||"";
  $("profile-panel").dataset.profileColor=profile?.id||"";
  if(theme){root.dataset.tema="dark";$("settings-dark").checked=true;}
  else{let mode="dark";try{mode=localStorage.getItem("turni-tema")==="light"?"light":"dark";}catch(e){}root.dataset.tema=mode;$("settings-dark").checked=mode==="dark";}
  $("settings-theme-detail").textContent=theme?theme.name+" attivo. Disattiva per tornare a Classico chiaro.":"Usa il tema scuro.";
  if(previousTheme!==root.dataset.careerTheme||previousMode!==root.dataset.tema)syncThemeChrome();
}
function careerRefreshAppearance(c){
  const prefs=careerPrefs();
  if(prefs.lastLevel!==c.level)try{localStorage.setItem(careerKey(),JSON.stringify({...prefs,lastLevel:c.level}));}catch(e){}
  careerThemeApply();careerPaintOwnAvatar();
}
function careerPaintOwnAvatar(){
  const prefs=(!localIdentity||localIdentity==="guest")?{}:careerPrefs(),lv=Number(prefs.lastLevel)||1,a=monogramFrom(prefs.avatar)||careerAvatars.find(x=>x.id===prefs.avatar&&x.level<=lv);
  const letter=ospite()?"–":localIdentity?.[0]||"?";
  for(const el of [$("profile-avatar"),$("u4-nav-avatar"),$("header-profile").querySelector(".id-avatar"),$("min-profile").querySelector(".id-avatar")]){careerAvatarPaint(el,a,letter);el.dataset.careerFrame=ospite()?"":sharedFrameFor(localIdentity);}
}
let sharedAvatarBusy=false,sharedAvatarSavedUntil=0,sharedFrameBusy=false,sharedFrameSavedUntil=0;
async function saveSharedFrame(key,c){
  if(sharedAvatarBusy||sharedFrameBusy||ospite()||(key&&!c.rewards.some(r=>r.key===key&&r.frame&&r.unlocked)))return;
  return saveCosmeticOptimistic("frame",key,c);
}
async function saveCosmeticOptimistic(field,value,c){
  const actor=localIdentity,token=authToken,isFrame=field==="frame";
  if(isFrame)sharedFrameBusy=true;else sharedAvatarBusy=true;
  const pending={actor,field,value,level:c.level};
  cosmeticPending_=pending;
  const paint=()=>{careerPaintOwnAvatar();if(S.pronto)disegnaTutto();if(["career","custom"].includes(profMemberPage))profMemberRender();};
  let failed=null;
  try{
    paint();
    const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:isFrame?"avatar_frame_save":"avatar_save",[field]:value})});
    if(!j.ok||j[field]!==value)throw Error(j.errore||"Preferenza non salvata.");
    if(localIdentity!==actor||authToken!==token)return;
    cosmeticPending_=null;
    if(isFrame){sharedFrameSavedUntil=Date.now()+25000;S.avatarFrames={...(S.avatarFrames||{}),...(j.avatarFrames||{}),[actor]:value};}
    else{sharedAvatarSavedUntil=Date.now()+25000;S.avatars={...(S.avatars||{}),...(j.avatars||{}),[actor]:value};}
    careerSave({...careerStoredPrefs(),[field]:value,lastLevel:c.level});
    toast(isFrame?"Cornice sincronizzata":"Avatar sincronizzato","ok");
  }catch(e){failed=e;if(localIdentity===actor&&authToken===token)toast(e.message,"err");}
  finally{
    if(cosmeticPending_===pending)cosmeticPending_=null;
    if(isFrame)sharedFrameBusy=false;else sharedAvatarBusy=false;
    if(localIdentity===actor&&authToken===token){paint();if(failed?.netKind)pollQueued=true;}
  }
}
function syncSharedOwnAvatar(){
  if(!localIdentity||ospite()||!S.avatarsReady||sharedAvatarBusy||Date.now()<sharedAvatarSavedUntil)return;
  // Preserve old local selection until the user explicitly publishes it.
  if(!Object.prototype.hasOwnProperty.call(S.avatars,localIdentity))return;
  const id=S.avatars[localIdentity],p=careerPrefs();
  if(p.avatar!==id){careerSave({...p,avatar:id});careerPaintOwnAvatar();}
}
async function saveSharedAvatar(a,c){
  if(sharedAvatarBusy||sharedFrameBusy||c.level<a.level||ospite())return;
  return saveCosmeticOptimistic("avatar",a.id,c);
}
function careerAppearanceRender(c,card,part="all"){
  const prefs=careerPrefs(),save=(k,val)=>{if(careerSave({...careerPrefs(),[k]:val,lastLevel:c.level})){careerThemeApply();careerPaintOwnAvatar();profMemberRender();}};
  if(part!=="images"){
  card.append(profMake("h3","","Temi dell’app"),profMake("p","prof-note","Sblocca le palette con i livelli. Il tema classico segue la modalità chiara o scura."));
  const grid=profMake("div","career-theme-grid");
  let light=false;
  try{light=localStorage.getItem("turni-tema")==="light";}catch(e){}
  const festive=document.documentElement.dataset.xmas==="1";
  const classic={id:"",name:"Classico",level:1,
    bg:festive?(light?"#fff0eb":"#291016"):(light?"#f3f6fb":"#0b1422"),
    card:festive?(light?"#fffaf6":"#3b1921"):(light?"#fff":"#152438"),
    brand:festive?(light?"#a21c32":"#ffa8aa"):(light?"#075da9":"#8dceff"),
    accent:festive?"#ffe09b":"#ffda64"};
  const current=CAREER_THEMES.find(t=>t.id===prefs.theme&&c.level>=t.level)||classic;
  for(const t of [classic,...CAREER_THEMES]){
    const b=profMake("button","career-theme-card"),preview=profMake("span","career-theme-preview"),caption=profMake("span","career-theme-copy"),locked=c.level<t.level;
    b.type="button";b.disabled=locked;b.setAttribute("aria-pressed",String(current===t));
    preview.setAttribute("aria-hidden","true");
    const start=t.id?"color-mix(in srgb,"+t.bg+" 67%,"+t.a+")":festive?"#571528":"#10294a";
    const end=t.id?"color-mix(in srgb,"+t.card+" 52%,"+t.b+")":festive?"#92273d":"#1e5590";
    preview.style.background=t.bg;
    const mock=profMake("span","career-theme-mock");
    mock.style.background="linear-gradient(110deg,"+start+","+end+")";
    for(let i=0;i<7;i++){
      const day=profMake("i","");
      if(i===2)day.style.background=t.accent;
      mock.append(day);
    }
    const bars=profMake("span","career-theme-bars");
    bars.style.background=t.card;
    bars.style.color=t.brand;
    preview.append(mock,bars);
    const status=locked?"Livello "+t.level+" · Bloccato":current===t?"In uso":"Disponibile";
    caption.append(profMake("strong","",t.name),profMake("small","",status));
    b.append(preview,caption);b.onclick=()=>save("theme",t.id);grid.append(b);
  }card.append(grid,profMake("h3","","Colore profilo"));
  const colors=profMake("div","career-theme-grid");
  for(const t of [classic,...CAREER_THEMES]){
    const b=profMake("button","career-color-card"),dot=profMake("span","career-color-dot");dot.style.background="linear-gradient(135deg,"+t.brand+","+t.accent+")";b.type="button";b.disabled=c.level<t.level;b.setAttribute("aria-pressed",String((prefs.profileColor||"")===t.id&&!b.disabled));b.append(dot,profMake("span","",t.name),profMake("small","","LVL "+t.level));b.onclick=()=>save("profileColor",t.id);colors.append(b);
  }card.append(colors);if(part==="themes")return;
  }
  card.append(profMake("h3","","Avatar"),profMake("p","prof-note","Gli avatar equipaggiati sono visibili anche nei turni e si sincronizzano tra dispositivi."));
  const ag=profMake("div","career-avatar-grid");for(const a of careerAvatars){
    const b=profMake("button","career-avatar-card"),ico=profMake("span","career-avatar-preview");b.type="button";b.disabled=c.level<a.level||sharedAvatarBusy;b.setAttribute("aria-pressed",String((prefs.avatar||"initial")===a.id&&c.level>=a.level));careerAvatarPaint(ico,a,localIdentity[0]||"?");b.append(ico,profMake("strong","",a.name),profMake("small","","LVL "+a.level));b.onclick=()=>saveSharedAvatar(a,c);ag.append(b);
  }card.append(ag);
}

var cosmeticPending_=null;
function careerStoredPrefs(){try{return JSON.parse(localStorage.getItem(careerKey())||"{}")||{};}catch(e){return {};}}
function careerPrefs(){const p=careerStoredPrefs();if(cosmeticPending_?.actor===localIdentity)return {...p,[cosmeticPending_.field]:cosmeticPending_.value,lastLevel:cosmeticPending_.level};return p;}
function careerSave(p){try{if(cosmeticPending_?.actor===localIdentity){p={...p};const old=careerStoredPrefs(),k=cosmeticPending_.field;if(Object.prototype.hasOwnProperty.call(old,k))p[k]=old[k];else delete p[k];}localStorage.setItem(careerKey(),JSON.stringify(p));return true;}catch(e){toast("Preferenza non salvabile.","err");return false;}}
function careerEquipped(c){const prefs=careerPrefs(),title=c.rewards.find(r=>r.key===prefs.title&&r.unlocked),frame=c.rewards.find(r=>r.key===prefs.frame&&r.unlocked&&r.frame);return {title,frame,prefs};}
function careerAvatar(c){const el=$("profile-avatar"),eq=careerEquipped(c);el.dataset.careerFrame=eq.frame?.frame||"";el.title=eq.title?.title||"";careerRefreshAppearance(c);}
function careerHero(p,own,showLink=own){
  const c=careerStats(p),eq=own?careerEquipped(c):{},card=profMake("section","career-hero");card.dataset.rarity=c.rank[2];
  const head=profMake("div","career-head"),icon=profMake("span","career-emblem"),copy=profMake("div","career-copy"),level=profMake("span","career-level");icon.innerHTML=CAREER_ICON;copy.append(profMake("small","","RANGO"),profMake("strong","",c.rank[1]));level.append(profMake("small","","LVL"),profMake("b","",c.level));head.append(icon,copy,level);card.append(head);
  if(eq.title)card.append(profMake("div","career-equipped-title",eq.title.title));
  const line=profMake("div","career-xp-line");line.append(profMake("strong","",careerNum(c.xp)+" XP"),profMake("small","",c.level===100?"Livello massimo":careerNum(c.next-c.xp)+" XP al livello "+(c.level+1)));
  const meter=profMake("div","career-meter"),fill=profMake("i");meter.setAttribute("role","progressbar");meter.setAttribute("aria-label","Progresso al prossimo livello");meter.setAttribute("aria-valuenow",String(Math.round(c.progress)));meter.setAttribute("aria-valuemin","0");meter.setAttribute("aria-valuemax","100");fill.style.width=c.progress+"%";meter.append(fill);card.append(line,meter);
  if(showLink){const b=profMemberLink("Carriera e ricompense",CAREER_ICON,()=>profMemberPageSet("career"));card.append(b);}
  return card;
}
function careerCelebrate(c){
  const prefs=careerPrefs(),last=prefs.curve===3?Number(prefs.lastLevel)||0:0;if(!careerSave({...prefs,lastLevel:c.level,curve:3}))return;
  if(!last||c.level<=last)return;
  const box=profMake("div","career-levelup"),icon=profMake("span","career-levelup-emblem");icon.innerHTML=CAREER_ICON;box.setAttribute("role","status");box.append(icon,profMake("strong","","LEVEL UP"),profMake("b","","Livello "+c.level),profMake("span","",c.rank[1]));$("prof-content").prepend(box);
}
let careerTab="rewards";
function careerRender(p,view){
  const c=careerStats(p),eq=careerEquipped(c),custom=profMemberPage==="custom";if(!custom)view.append(careerHero(p,false));
  const card=profMake("section","prof-member-card career-catalog"),nav=profMake("div","prof-nav");
  const tab=custom?customTab:careerTab;
  const items=custom?[["letters","Sigla"],["images","Immagini"],["inventory","Inventario"],["themes","Temi"]]:[["rewards",profileUI4()?"Premi":"Reward"],["ranks","Ranghi"],["inventory","Inventario"],["appearance","Aspetto"]];
  for(const [key,label] of items){const b=profMake("button","",label);b.type="button";b.setAttribute("aria-pressed",String(tab===key));b.onclick=()=>{
    if(tab===key)return;
    const forward=[...nav.children].indexOf(b)>[...nav.children].indexOf(nav.querySelector('[aria-pressed="true"]'));
    if(custom)customTab=key;else careerTab=key;profMemberRender();
    if(profileUI4()){
      view.querySelector('.career-catalog .prof-nav [aria-pressed="true"]')?.focus({preventScroll:true});
      profileAnimate(forward?"profile-tab-forward":"profile-tab-backward");
    }
  };nav.append(b);}card.append(nav);
  const rarityName={common:"Comune",rare:"Raro",epic:"Epico",legendary:"Leggendario",mythic:"Mitico"};
  if(tab==="letters"){renderMonogram(c,card);
  }else if(tab==="images"||tab==="themes"||tab==="appearance"){careerAppearanceRender(c,card,custom?tab:"all");if(!careerAvatarLoading&&Date.now()-careerAvatarFetchedAt>=60000)refreshAvatarCatalog();
  }else if(tab==="ranks"){
    card.append(profMake("p","prof-note","Gerarchia parodistica · nessun valore ufficiale."));
    for(const [lv,name,rarity] of CAREER_RANKS){const row=profMake("div","career-reward"),icon=profMake("span","career-reward-icon"),copy=profMake("div","career-reward-copy");row.dataset.rarity=rarity;row.dataset.locked=String(c.level<lv);icon.innerHTML=c.level<lv?CAREER_LOCK:CAREER_ICON;copy.append(profMake("strong","",name),profMake("small","","Livello "+lv+" · "+rarityName[rarity]));row.append(icon,copy);if(c.rank[0]===lv)row.append(profMake("span","career-status","Attuale"));card.append(row);}
  }else if(tab==="inventory"){
    card.append(profMake("p","prof-note","I titoli restano locali. Le cornici avatar sono sincronizzate e visibili anche nei turni."));
    const equip=(key,value)=>{if(key==="frame"){void saveSharedFrame(value,c);return;}const prefs=careerPrefs();if(careerSave({...prefs,[key]:value})){careerAvatar(c);profMemberRender();toast("Aspetto aggiornato","ok");}};
    for(const [key,label] of [["title","Titoli"],["frame","Cornici avatar"]]){
      card.append(profMake("h3","",label));const reset=profMake("button","id-secondary","Nessuno");reset.type="button";reset.disabled=!eq.prefs[key]||(key==="frame"&&sharedFrameBusy);reset.onclick=()=>equip(key,"");card.append(reset);
      for(const r of c.rewards.filter(r=>r.unlocked&&(key==="title"||r.frame))){const b=profMake("button","career-inventory");b.type="button";b.dataset.rarity=r.rarity;b.disabled=key==="frame"&&sharedFrameBusy;b.setAttribute("aria-pressed",String(eq[key]?.key===r.key));const icon=profMake("span","career-reward-icon");if(key==="frame"){icon.classList.add("frame-preview");icon.dataset.careerFrame=r.frame;careerAvatarPaint(icon,sharedAvatarFor(localIdentity),localIdentity[0]);}else icon.innerHTML=CAREER_ICON;b.append(icon,profMake("span","",key==="title"?r.title:r.frameName||rarityName[r.rarity]),profMake("small","",eq[key]?.key===r.key?"Equipaggiato":"Equipaggia"));b.onclick=()=>equip(key,r.key);card.append(b);}
    }
  }else{
    card.append(profMake("h3","",c.rewards.filter(r=>r.unlocked).length+" / "+c.rewards.length+" ricompense"));
    for(const r of c.rewards){const row=profMake("div","career-reward"),icon=profMake("span","career-reward-icon"),copy=profMake("div","career-reward-copy");row.dataset.rarity=r.rarity;row.dataset.locked=String(!r.unlocked);icon.innerHTML=r.unlocked?CAREER_ICON:CAREER_LOCK;const unit={double:"giorni con almeno 2 servizi",morning:"servizi mattutini",afternoon:"servizi pomeridiani",months:"mesi con servizi",days:"giorni con servizi",level:"livelli"}[r.metric]||"servizi registrati";copy.append(profMake("strong","",r.name),profMake("small","",Math.min(r.value,r.n)+" / "+r.n+" "+unit),profMake("span","career-reward-title",r.title+(r.bonus?" · +"+careerNum(r.bonus)+" XP":"")+(r.frame?" · "+(r.frameName||"Cornice"):"")));const meter=profMake("div","career-reward-meter"),fill=profMake("i");fill.style.width=Math.min(100,100*r.value/r.n)+"%";meter.append(fill);copy.append(meter);row.append(icon,copy);if(r.unlocked)row.append(profMake("span","career-status","Sbloccato"));card.append(row);}
  }
  if(custom){view.append(card);return;}
  view.append(card,profMake("p","prof-note","100 XP per servizio registrato e bonus traguardi. Livello 100 a 11.500 XP; ricompense extra anche oltre il livello massimo."));
}

function profMemberRender(){
  const view=$("prof-content");
  if(!profMemberCache){profSkeleton(view.getAttribute("aria-busy")==="true");return;}
  const people=profMemberCache.profili,p=people.find(x=>x.nome===(["home","history","career","custom"].includes(profMemberPage)?localIdentity:profMemberName));
  if(!p&&["home","career","custom","history"].includes(profMemberPage)){
    view.replaceChildren();profStatus("Profilo non disponibile.",true);return;
  }
  if(profileUI4()&&profMemberPage==="home"&&p){profOverview(view,p);return;}
  view.replaceChildren();
  if(["custom","career"].includes(profMemberPage)){if(p)careerRender(p,view);return;}
  const card=profMake("div","prof-member-card");
  if(profMemberPage==="home"||profMemberPage==="detail"){
    if(!p){view.append(profMake("p","prof-note","Profilo non disponibile."));return;}
    if(profMemberPage==="detail"){const row=profMake("div","prof-row");row.append(sharedAvatarNode(p.nome),profMake("strong","",titolo(p.nome)));card.append(row);}
    if(profMemberPage==="home"){const overview=profMake("section","prof-home-overview"),career=profMake("section","prof-home-career");card.classList.add("prof-home-data");profMemberStats(p,card);overview.append(profMake("h3","","Attività di servizio"),card);career.append(profMake("h3","","Carriera"),careerHero(p,true,false));view.append(overview,career);careerCelebrate(careerStats(p));careerAvatar(careerStats(p));return;}else view.append(careerHero(p,false));
    profMemberStats(p,card);
    card.append(profMemberLink("Storico servizi",profHistoryIcon,()=>{profMemberMonth="";profMemberPageSet("detailHistory");}));
  }else if(profMemberPage==="history"||profMemberPage==="detailHistory"){
    if(!p)return;
    card.append(profMake("h3","",titolo(p.nome)));
    const select=profMake("select","prof-history-filter");select.setAttribute("aria-label","Mese");select.add(new Option("Tutti i mesi",""));for(const m of Object.keys(p.mesi||{}).sort().reverse())select.add(new Option(m.slice(5)+"/"+m.slice(0,4),m));select.value=profMemberMonth;select.onchange=()=>{profMemberMonth=select.value;profMemberRender();};card.append(select);
    if(p.saldo)card.append(profMake("p","prof-note",p.saldo+" servizi pregressi senza data (saldo iniziale)."));
    const rows=p.storico.filter(e=>!profMemberMonth||e.data.startsWith(profMemberMonth));for(const e of rows){const row=profMake("div","prof-row");const ic=profMake("span","prof-stat-icon");ic.innerHTML=srvIcon;ic.style.color="var(--service-ink)";row.append(ic,profMake("strong","",dataIT(e.data)+(e.ora?" · "+e.ora:"")));card.append(row);}if(!rows.length)card.append(profMake("p","prof-note","Nessun servizio nel periodo selezionato."));
  }else{
    const nav=profMake("div","prof-nav");
    for(const [k,l] of [["people","Volontari"],["rank","Classifica"]]){const b=profMake("button","",l);b.type="button";b.setAttribute("aria-pressed",String(k===profMemberTab));b.onclick=()=>{if(profMemberTab===k||profileClosing)return;profMemberTab=k;profMemberRender();if(profileUI4())view.querySelector('.prof-nav [aria-pressed="true"]')?.focus({preventScroll:true});profileAnimate(k==="rank"?"profile-tab-forward":"profile-tab-backward");};nav.append(b);}card.append(nav);
    const value=p=>Number(profMemberPeriod==="month"?p.mese:p.totale)||0,ranked=[...people].sort((a,b)=>value(b)-value(a)||a.nome.localeCompare(b.nome,"it")),open=p=>{profMemberName=p.nome;profMemberPageSet("detail");};
    if(profMemberTab==="rank"){
      const filter=profMake("div","prof-nav");for(const [k,l] of [["all","Complessiva"],["month","Questo mese"]]){const b=profMake("button","",l);b.type="button";b.setAttribute("aria-pressed",String(profMemberPeriod===k));b.onclick=()=>{if(profMemberPeriod===k)return;profMemberPeriod=k;profMemberRender();if(profileUI4()){view.querySelector('.prof-nav+.prof-nav [aria-pressed="true"]')?.focus({preventScroll:true});profileAnimate(k==="month"?"profile-tab-forward":"profile-tab-backward");}};filter.append(b);}card.append(filter);
      const top=ranked.filter(x=>value(x)>0).slice(0,3);
      if(top.length===3&&value(top[0])>value(top[1])&&value(top[1])>value(top[2])&&(!ranked[3]||value(top[2])>value(ranked[3]))){const pod=profMake("div","prof-podium");for(const i of [1,0,2]){const x=top[i],b=profMake("button");b.type="button";b.style.minHeight=[110,88,70][i]+"px";const rank=profMake("strong","",(i+1)+"°");rank.style.color=["#e9b949","#aab8c5","#bb8057"][i];b.append(rank,profMake("span","",titolo(x.nome)),profMake("small","",value(x)+" servizi"));b.onclick=()=>open(x);pod.append(b);}card.append(pod);}
    }
    const list=profMemberTab==="rank"?ranked:[...people].sort((a,b)=>a.nome.localeCompare(b.nome,"it")),max=Math.max(1,...ranked.map(value));
    for(const x of list){const row=profMake("div","prof-row"+(x.nome===localIdentity?" mine":""));if(profMemberTab==="rank")row.append(profMake("span","prof-rank",(ranked.findIndex(y=>value(y)===value(x))+1)+"°"));row.append(sharedAvatarNode(x.nome));const c=careerStats(x),b=profMake("button","prof-person career-person");b.dataset.rarity=c.rank[2];b.append(profMake("strong","",titolo(x.nome)+(x.nome===localIdentity?" · Tu":"")));const subtitle=profMake("span","career-person-rank");subtitle.append(profMake("span","career-person-level","LVL "+c.level),profMake("span","",c.rank[1]));b.append(subtitle);b.type="button";b.onclick=()=>open(x);if(profMemberTab==="rank"){const bar=profMake("span","prof-meter"),fill=profMake("i");fill.style.width=100*value(x)/max+"%";bar.append(fill);b.append(bar);}const count=profMake("span","career-person-count");count.append(profMake("strong","",profMemberTab==="rank"?value(x):Number(x.totale)||0),profMake("small","",profMemberTab==="rank"&&profMemberPeriod==="month"?"nel mese":"servizi"));row.append(b,count);card.append(row);}
  }
  view.append(card);
}
let authAdminData=null,authAdminBusy=false;
function authAdminReset(){authAdminData=null;authAdminBusy=false;$("auth-admin-output").hidden=true;$("auth-admin-key").hidden=true;$("auth-admin-key-text").value="";$("auth-admin-keys").replaceChildren();$("auth-admin-sessions").replaceChildren();$("auth-admin-load").disabled=false;$("auth-admin-status").textContent="Carica le licenze per gestire gli accessi.";}
function authAdminPaint(j){
  authAdminData=j;$("auth-admin-output").hidden=false;const sel=$("auth-admin-who"),old=sel.value;sel.replaceChildren(...j.volontari.map(n=>new Option(titolo(n),n)));if(j.guestEnabled===true)sel.add(new Option("Ospite · sola lettura","guest"));if(j.supervisorEnabled===true)sel.add(new Option("Supervisore · turni e firma presenze","supervisor"));if([...sel.options].some(o=>o.value===old))sel.value=old;
  const fmt=t=>new Date(t).toLocaleString("it-IT",{dateStyle:"short",timeStyle:"short"});
  for(const [id,rows,act] of [["auth-admin-keys",j.keys,"auth_admin_revoke_key"],["auth-admin-sessions",j.sessions,"auth_admin_revoke_session"]]){
    const box=$(id);box.replaceChildren();if(!rows.length){box.append(profMake("p","prof-note","Nessuna voce."));continue;}
    for(const x of rows){const row=profMake("div","auth-admin-entry"),label=profMake("div");label.append(profMake("strong","",x.role==="supervisor"?"Supervisore · "+x.id.slice(0,6):x.role==="guest"?"Ospite · "+x.id.slice(0,6):titolo(x.nome)),profMake("small","",id==="auth-admin-keys"?"Scadenza "+fmt(x.exp):"Ultimo accesso "+fmt(x.last)));const b=profMake("button","","Revoca");b.type="button";b.onclick=async()=>{if(await nativeConfirm("Il dispositivo non potrà più accedere con questa licenza.",{title:"Revocare l’accesso?",danger:true,ok:"Revoca"}))authAdminRequest(act,{id:x.id});};row.append(label,b);box.append(row);}
  }
}
async function authAdminRequest(azione,extra={},key=""){
  if(authMode!=="secure"){$("auth-admin-status").textContent="Autenticazione non ancora attiva: aggiorna Apps Script seguendo AUTH.md." ;return;}
  if(authAdminBusy||ccBusy||!ccAuthorized())return;
  const epoch=ccSession,pin=ccPin;authAdminBusy=true;$("auth-admin-load").disabled=true;
  try{
    const master=await ccMasterPopup(azione==="auth_admin_list"?"Consulta licenze":"Gestisci licenze");
    if(master===null||epoch!==ccSession)return;
    $("auth-admin-status").textContent="Operazione in corso…";
    const j=await bloccoApi(azione,pin,Object.assign({},extra,{passwordMaster:master}));
    if(epoch!==ccSession)return;
    if(!Array.isArray(j.volontari)||!Array.isArray(j.keys)||!Array.isArray(j.sessions))throw Error("Risposta licenze non valida.");
    authAdminPaint(j);$("auth-admin-status").textContent="Operazione completata.";
    if(key){$("auth-admin-key-text").value=key;$("auth-admin-key").hidden=false;}
  }catch(e){if(epoch===ccSession)$("auth-admin-status").textContent=e.message;}
  finally{if(epoch===ccSession){authAdminBusy=false;$("auth-admin-load").disabled=false;}}
}
async function rolesLoad(change){
  if(!roleAdmin()||!$("admin").classList.contains("aperta"))return;
  const epoch=ccSession,button=$("roles-load"),status=$("roles-status"),box=$("roles-list");
  button.disabled=true;box.querySelectorAll("select").forEach(el=>el.disabled=true);status.textContent="Caricamento…";
  try{
    const j=await bloccoApi(change?"auth_admin_role":"auth_admin_list","",change||{});
    if(epoch!==ccSession)return;
    if(!j.roles)throw Error("Aggiorna il backend.");
    box.replaceChildren();
    for(const n of j.volontari){
      const row=document.createElement("div");row.className="role-row";
      const name=document.createElement("strong");name.textContent=titolo(n);
      const sel=document.createElement("select");sel.setAttribute("aria-label","Ruolo di "+titolo(n));
      if(n==="PARISI"){sel.add(new Option("Admin","admin"));sel.disabled=true;}
      else{sel.add(new Option("Volontario","member"));sel.add(new Option("Moderator","moderator"));sel.value=j.roles[n]||"member";sel.onchange=async()=>{const role=sel.value;if(!await nativeConfirm("Impostare "+titolo(n)+" come "+(role==="moderator"?"moderator":"volontario")+"?",{title:"Modificare il ruolo?",ok:"Imposta"})){sel.value=j.roles[n];pickerSync(sel);return;}rolesLoad({nome:n,role});};}
      row.append(name,sel);box.append(row);
    }
    status.textContent=change?"Ruolo aggiornato.":"Ruoli aggiornati.";
  }catch(e){if(epoch===ccSession){status.textContent=e.message;box.replaceChildren();}}
  finally{if(epoch===ccSession)button.disabled=false;}
}
$("roles-load").onclick=()=>rolesLoad();
$("auth-admin-load").onclick=()=>authAdminRequest("auth_admin_list");
$("auth-admin-generate").onclick=()=>{if(authAdminBusy||ccBusy||!ccAuthorized())return;try{const key=authRandomCode();$("auth-admin-key").hidden=true;$("auth-admin-key-text").value="";authAdminRequest("auth_admin_issue",{nome:$("auth-admin-who").value,key},key);}catch(e){$("auth-admin-status").textContent="Generazione sicura non disponibile.";}};
$("auth-admin-copy").onclick=async()=>{const el=$("auth-admin-key-text");el.select();try{await navigator.clipboard.writeText(el.value);$("auth-admin-status").textContent="Chiave copiata.";}catch(e){$("auth-admin-status").textContent="Copia il testo selezionato.";}};

const APP_BUILD="2.0.20261228.r0386";
// Measure only fragment navigation bars; no scroll listeners or animation-frame loops.
function initFragmentGlass(){
 if(typeof ResizeObserver!=="function")return;
 const pairs=[["#profile-nav","--profile-nav-h"],[".booking-nav","--booking-nav-h"],[".hours-nav","--hours-nav-h"]];
 const observer=new ResizeObserver(entries=>{for(const entry of entries){const h=entry.target.offsetHeight;if(h>0)document.documentElement.style.setProperty(entry.target.dataset.glassHeight,h+"px");}});
 for(const [selector,token] of pairs){const node=document.querySelector(selector);if(node){node.dataset.glassHeight=token;observer.observe(node);}}
}
initFragmentGlass();
const APP_VERSION=Number(APP_BUILD.match(/\.r(\d+)$/)[1]);
const APP_SCOPE=new URL("./",location.href);
let updateBusy=false, updateAvailable=false, updateLast=0, updateRegistration=null, updateReloading=false;
function updateBlocked(manual=false){
  // A manual check is launched from Settings or Utilities. Never interrupt a form or a write.
  if(authActivating||authEnding||netState.writes>0||document.querySelector("dialog[open]")||
     (!$("auth-activation").hidden&&$("auth-key").value.trim()))return true;
  if(!manual&&(document.documentElement.dataset.u4OverlayOpen==="1"||
     $("settings-panel").classList.contains("aperta")||$("tenda").classList.contains("aperta")||
     !$("u4-action-menu").hidden||document.activeElement?.matches("input,textarea,select,[contenteditable=true]")))return true;
  return $("cal-import-dialog").open||!$("booking-panel").hidden||!$("startup-splash").hidden||sporco()||S.invio||S.caricando||ccBusy||pinInCorso||
    ["admin","pin","scrivi","richiesta","sposta","stampa-sede","vista","giorno-menu","servizio","push-panel","cal-modal","profile-panel","hours-tool"].some(id=>$(id).classList.contains("aperta"))||
    !$("cc-master-dialog").hidden;
}
function updateReload(){
  if(updateReloading)return;
  updateReloading=true;
  const url=new URL("./",APP_SCOPE);
  url.searchParams.set("_app",String(Date.now()));
  url.hash=location.hash;
  location.replace(url.href);
}
async function updateCheck(manual=false){
  if(updateBusy||updateReloading||document.hidden)return;
  if(!manual&&Date.now()-updateLast<15000)return;
  if(manual&&updateBlocked(true)){toast("Salva o chiudi le operazioni in corso prima di aggiornare.","err");return;}
  updateBusy=true;updateLast=Date.now();
  const btn=$("ut-update"),status=$("ut-update-status");
  btn.disabled=true;status.textContent="Build "+APP_BUILD+" · Controllo in corso…";
  try{
    // Il parametro casuale aggira anche il vecchio service worker, che usa la cache per URL esatto.
    const url=new URL("version.json",APP_SCOPE);url.searchParams.set("_",String(Date.now()));
    const data=await fetchJson(url.href,{cache:"no-store"});
    if(!Number.isSafeInteger(data.version)||data.version<1)throw Error("Versione remota non valida.");
    updateAvailable=data.version>APP_VERSION;
    if(updateRegistration){try{await updateRegistration.update();}catch(e){/* il controllo versione resta valido */}}
    if(updateAvailable||manual){
      if(updateBlocked(manual)){
        status.textContent="Build "+APP_BUILD+(updateAvailable?" · Aggiornamento disponibile":" · Aggiornata");
        if(manual)toast("Salva prima le modifiche.");
        return;
      }
      if(manual||updateAvailable){status.textContent="Scaricamento dalla rete…";toast("Aggiornamento applicazione…");updateReload();return;}
    }
    status.textContent="Build "+APP_BUILD+" · Aggiornata";
  }catch(e){
    status.textContent="Build "+APP_BUILD+" · Controllo non riuscito";
    if(manual)toast("Aggiornamento non riuscito. Controlla la connessione e riprova.","err");
  }finally{updateBusy=false;btn.disabled=false;}
}
$("push-enable").addEventListener("click",pushEnable);
$("push-disable").addEventListener("click",pushDisable);
$("push-close").addEventListener("click",chiudiPush);
$("push-panel").addEventListener("click",e=>{if(e.target===$("push-panel"))chiudiPush();});
abilitaTrascina($("push-handle"),$("push-sheet"),$("push-panel"),chiudiPush);
$("ut-update").addEventListener("click",()=>updateCheck(true));
if("serviceWorker" in navigator&&location.protocol.indexOf("http")===0){
  navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(reg=>{
    updateRegistration=reg;
    if(reg.waiting)reg.waiting.postMessage({type:"SKIP_WAITING"});
    reg.addEventListener("updatefound",()=>{
      const worker=reg.installing;
      if(worker)worker.addEventListener("statechange",()=>{
        if(worker.state==="installed"&&navigator.serviceWorker.controller)worker.postMessage({type:"SKIP_WAITING"});
      });
    });
  }).catch(()=>{});
  navigator.serviceWorker.addEventListener("controllerchange",()=>{updateLast=0;updateCheck();});
}
window.addEventListener("pageshow",()=>updateCheck());
window.addEventListener("online",()=>{updateLast=0;updateCheck();});
document.addEventListener("visibilitychange",()=>{if(!document.hidden){updateLast=0;updateCheck();}});
setInterval(()=>updateCheck(),60000);
setTimeout(()=>updateCheck(),1200);
if(new URL(location.href).searchParams.has("_app")){
  const clean=new URL(location.href);clean.searchParams.delete("_app");
  try{history.replaceState(null,"",clean.href);}catch(e){}
}
$("vista-chiudi").addEventListener("click", chiudiVista);
$("vista-copia").addEventListener("click", copiaTesto);
$("vista-copy-image").onclick=vistaCopyImage;$("vista-download").onclick=vistaDownload;$("vista-share").onclick=vistaShare;
$("vista-custom-toggle").onclick=()=>{const p=$("vista-custom"),open=p.hidden;p.hidden=!open;p.style.display=open?"flex":"none";$("vista-custom-toggle").setAttribute("aria-expanded",String(open));if(open)vistaCustomPaint();};
$("vista-custom-day").onchange=vistaCustomPaint;
$("vista-custom-holiday").onchange=()=>{vistaOverride(Number($("vista-custom-day").value),true).holiday=$("vista-custom-holiday").checked;vistaCustomPaint();vistaExportRefresh();};
$("vista-custom-reset").onclick=()=>{for(const key of vistaOverrides.keys())if(key.startsWith((vistaData().week||"")+":"))vistaOverrides.delete(key);vistaCustomPaint();vistaExportRefresh();};
$("vista-services").onchange=vistaExportRefresh;$("vista-events").onchange=()=>{vistaExportRefresh();vistaEventsStatus();};
$("vista-hd").onclick=()=>{const b=$("vista-hd");b.setAttribute("aria-pressed",String(b.getAttribute("aria-pressed")!=="true"));vistaExportRefresh();};
$("vista-logo-source").addEventListener("load",()=>{if($("vista").classList.contains("aperta"))vistaExportRefresh();});
$("vista-current").addEventListener("click",()=>vistaSelectWeek("current"));
$("vista-next").addEventListener("click",()=>vistaSelectWeek("next"));
$("vista-tema").addEventListener("click",()=>impostaTemaVista($("vista").dataset.vistaTema==="light"?"dark":"light"));
$("vista-pulito").addEventListener("click", (e) => {
  e.stopPropagation();
  $("vista").classList.add("pulita");
  $("vista").scrollTop = 0;
});
$("vista").addEventListener("click", () => { $("vista").classList.remove("pulita"); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  if ($("cal-import-dialog").open || $("net-recovery").open || !$("guest-saver").hidden) return;
  if(nativePending||$("native-sheet").classList.contains("native-closing")){nativeFinish(null);return;}
  if(!$("booking-panel").hidden){bookingClose();return;}
  if (!$("auth-test").hidden){chiudiAuthTest();return;}
  if (!$("cc-master-dialog").hidden) {ccMasterClose(null);return;}
  if ($("cal-modal").classList.contains("aperta")) calClose();
  else if ($("sposta").classList.contains("aperta")) chiudiSposta();
  else if ($("richiesta").classList.contains("aperta")) chiudiRichiesta();
  else if ($("push-panel").classList.contains("aperta")) chiudiPush();
  else if ($("servizio").classList.contains("aperta")) chiudiServizio();
  else if ($("giorno-menu").classList.contains("aperta")) chiudiGiornoMenu();
  else if ($("pin").classList.contains("aperta")) chiudiPin();
  else if ($("scrivi").classList.contains("aperta")) chiudiScrivi(false);
  else if ($("guida").classList.contains("aperta")) chiudiGuida();
  else if ($("vista").classList.contains("aperta")) chiudiVista();
  else if ($("stampa-sede").classList.contains("aperta")) chiudiStampaSede();
  else if ($("admin").classList.contains("aperta")) ccBack();
  else if ($("profile-panel").classList.contains("aperta")) profMemberBack();
  else if ($("hours-tool").classList.contains("aperta")) hoursClose();
  else if ($("settings-panel").classList.contains("aperta")) chiudiImpostazioni();
  else if ($("tenda").classList.contains("aperta")) chiudiTenda();
});
impostaTema(document.documentElement.dataset.tema === "light" ? "light" : "dark", false);
$("apri-impostazioni").addEventListener("click",apriImpostazioni);
$("min-settings").addEventListener("click",apriImpostazioni);
$("settings-close").addEventListener("click",chiudiImpostazioni);
$("settings-panel").addEventListener("click",e=>{if(e.target===$("settings-panel"))chiudiImpostazioni();});
abilitaTrascinaSu($("settings-handle"),$("settings-sheet"),chiudiImpostazioni);
$("settings-dark").addEventListener("change",e=>impostaTema(e.target.checked?"dark":"light",true));
$("settings-minimal").addEventListener("change",e=>{impostaMinimal(e.target.checked);e.target.checked=minimalAttiva();});
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){clearTimeout(pollTimer);pollTimer=null;return;}
  if(S.pronto&&Date.now()-Math.max(pollLast,S.aggiornato?.getTime?.()||0)>=POLL_MS)pollSchedule(Math.random()*2500);
  else pollSchedule();
});
window.addEventListener("offline",()=>{clearTimeout(pollTimer);pollTimer=null;});
window.addEventListener("online",()=>{if(!$("net-recovery").open)pollSchedule(1000+Math.random()*3000);});
window.addEventListener("beforeunload", (e) => { if (sporco()) { e.preventDefault(); e.returnValue = ""; } });
misuraTestata();
if (window.ResizeObserver) {
  new ResizeObserver(misuraTestata).observe(document.querySelector("header.top"));
  new ResizeObserver(misuraScrollHeader).observe($("app"));
  new ResizeObserver(misuraScrollHeader).observe(document.body);
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(misuraTestata);

/* Agenda: dedicated API, never invokes notification functions. */
const CAL_PLUS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const calFabOriginal=$("fab").innerHTML;
const CAL_CATS={convivialita:["Convivialità","#c084fc"],formazione:["Formazione","#60a5fa"],ente:["Ente","#eab308"],volontari:["Volontari","#34d399"],altro:["Altro","#94a3b8"]};
let calDate=giornoRoma(),calMonth=calDate.slice(0,7),calRows=[],calSeq=0,calMode="none",calCat="altro",calId="",calBusy=false,calReady=false,calLoading=false;
const calCache=new Map(),calCacheAt=new Map(),calFilters=new Set(Object.keys(CAL_CATS));
let calPending=null,calRecoverDraft=null;
const futureEventCache=new Map(),futureEventFlights=new Map();
let futureEventOwner="",futureEventGeneration=0;
function futureEventsReset(){futureEventGeneration++;futureEventCache.clear();futureEventFlights.clear();}
function futureEventsScope(){const owner=JSON.stringify([localIdentity,authMode,authToken]);if(owner!==futureEventOwner){futureEventsReset();futureEventOwner=owner;}return owner;}
function futureEventMonths(week){return [...new Set([week.slice(0,7),spostaData(week,6).slice(0,7)])];}
function weekCalendarEvents(week,date){
 if(!week||(ospite()&&!supervisore())||senzaIdentita())return [];
 if(week===S.settimana)return S.eventiSettimana.filter(e=>e.data===date);
 futureEventsScope();return (futureEventCache.get(date.slice(0,7))?.rows||[]).filter(e=>e.data===date);
}
function futureEventsState(week){futureEventsScope();const months=futureEventMonths(week);return months.some(m=>futureEventFlights.has(m))?"loading":months.every(m=>futureEventCache.has(m)&&!futureEventCache.get(m).stale)?"ready":"unavailable";}
function futureEventsRefresh(week){
 if(supervisore())supervisorPaint();
 if(bookingDraft?.week===week&&!$("booking-panel").hidden)bookingEventsPaint();
 if($("vista").classList.contains("aperta")&&vistaData().week===week){vistaExportRefresh();vistaEventsStatus();}
}
function loadFutureWeekEvents(week){
 if(!week||week===S.settimana||(ospite()&&!supervisore())||senzaIdentita()||!settimanaValida(week))return Promise.resolve();
 const owner=futureEventsScope(),gen=futureEventGeneration;
 const jobs=futureEventMonths(week).map(month=>{
   const hit=futureEventCache.get(month);if(hit&&Date.now()-hit.at<30000)return Promise.resolve();
   if(futureEventFlights.has(month))return futureEventFlights.get(month);
   const p=Promise.resolve().then(async()=>{try{
     const j=DEMO?{ok:true,eventi:calCache.get(month)||[]}:await fetchJson(URL_SCRIPT+"?"+new URLSearchParams({azione:"calendario_lista",mese:month,volontario:localIdentity,_:Date.now()}));
     if(!j.ok||!Array.isArray(j.eventi))throw Error(j.errore||"Eventi non disponibili");
     if(owner!==futureEventsScope()||gen!==futureEventGeneration)return;
     futureEventCache.set(month,{rows:normalizzaEventiTurni(j.eventi).filter(e=>e.data.startsWith(month)),at:Date.now()});
   }catch(e){if(owner===futureEventsScope()&&gen===futureEventGeneration&&hit)futureEventCache.set(month,{...hit,at:0,stale:true});}
   finally{if(gen===futureEventGeneration&&futureEventFlights.get(month)===p)futureEventFlights.delete(month);}});
   futureEventFlights.set(month,p);return p;
 });
 futureEventsRefresh(week);return Promise.all(jobs).then(()=>{if(owner===futureEventsScope()&&gen===futureEventGeneration)futureEventsRefresh(week);});
}

function calVisibleRows(){if(!calPending||calPending.actor!==localIdentity||calPending.token!==authToken)return calRows;const p=calPending.payload;const rows=calRows.filter(e=>!p.id||e.id!==p.id);if(p.azione!=="calendario_elimina"&&p.data.slice(0,7)===calMonth)rows.push({...p,id:p.id||"pending-create",autore:localIdentity,pending:true});return rows;}
const calFmt=(d,opt)=>new Intl.DateTimeFormat("it-IT",Object.assign({timeZone:"UTC"},opt)).format(new Date(d+"T12:00:00Z"));
const calKey=(y,m,d)=>String(y).padStart(4,"0")+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0");
let calPaintedMonth="",calPaintedDate="",calPaintedGrid="",calPaintedAgenda="";
function calPaint(){
  const visibleRows=calVisibleRows();
  $("cal-month").textContent=calFmt(calMonth+"-01",{month:"long",year:"numeric"});
  const [y,m]=calMonth.split("-").map(Number),first=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7,n=new Date(Date.UTC(y,m,0)).getUTCDate();
  const grid=$("cal-grid"),monthChanged=calPaintedMonth!==calMonth,dateChanged=calPaintedDate!==calDate,pending=calLoading&&!calReady,gridKey=JSON.stringify([calMonth,pending,calReady,visibleRows.map(e=>[e.data,e.categoria]),[...calFilters]]),gridChanged=gridKey!==calPaintedGrid;
  grid.setAttribute("aria-busy",String(pending));$("cal-events").setAttribute("aria-busy",String(pending));
  if(gridChanged){const fragment=document.createDocumentFragment();
  ["Lun","Mar","Mer","Gio","Ven","Sab","Dom"].forEach(v=>{const el=document.createElement("span");el.className="cal-weekday";el.textContent=v;fragment.append(el);});
  for(let i=0;i<first;i++)fragment.append(document.createElement("span"));
  for(let d=1;d<=n;d++){
    if(pending){const sk=document.createElement("span");sk.className="cal-day cal-sk-cell";sk.setAttribute("aria-hidden","true");fragment.append(sk);continue;}
    const date=calKey(y,m,d),rows=visibleRows.filter(e=>e.data===date&&calFilters.has(e.categoria)),b=document.createElement("button");b.type="button";b.className="cal-day";b.textContent=d;b.setAttribute("aria-pressed",String(date===calDate));b.setAttribute("aria-label",calFmt(date,{day:"numeric",month:"long"})+(calReady?", "+rows.length+" eventi":", eventi non disponibili"));
    if(date===giornoRoma())b.setAttribute("aria-current","date");
    if(rows.length){const colors=[...new Set(rows.map(e=>CAL_CATS[e.categoria][1]))];b.classList.add("has-events");b.style.setProperty("--cal-gradient","linear-gradient(135deg,"+(colors.length===1?[colors[0],colors[0]]:colors).join(",")+")");const count=document.createElement("i");count.textContent=rows.length;b.append(count);}
    b.dataset.date=date;b.onclick=()=>{if(calMoving||calDate===date)return;calDate=date;calPaint();};fragment.append(b);
  }
  grid.replaceChildren(fragment);calPaintedGrid=gridKey;
  }
  for(const b of grid.querySelectorAll("button.cal-day")){const selected=b.dataset.date===calDate;b.setAttribute("aria-pressed",String(selected));b.classList.toggle("cal-selected",selected&&dateChanged&&!monthChanged);}
  if(monthChanged){const dir=calPaintedMonth&&calMonth<calPaintedMonth?-1:1;for(const el of [grid,$("cal-month")]){el.style.setProperty("--cal-enter",dir*36+"px");el.classList.remove("cal-month-leave","cal-month-motion");void el.offsetWidth;el.classList.add("cal-month-motion");}}
  calPaintedMonth=calMonth;calPaintedDate=calDate;
  $("cal-date").textContent=calFmt(calDate,{weekday:"long",day:"numeric",month:"long"});
  const rows=visibleRows.filter(e=>e.data===calDate&&calFilters.has(e.categoria)).sort((a,b)=>(a.modalita==="all"?"":a.ora||"99:99").localeCompare(b.modalita==="all"?"":b.ora||"99:99"));
  $("cal-count").textContent=calReady?rows.length+(rows.length===1?" evento":" eventi"):"";
  const list=$("cal-events"),agendaKey=JSON.stringify([calDate,calReady,pending,localIdentity,rows]);if(agendaKey===calPaintedAgenda)return;calPaintedAgenda=agendaKey;list.replaceChildren();
  if(pending){const fragment=document.createDocumentFragment();for(let i=0;i<2;i++){const card=document.createElement("div");card.className="card cal-sk-event";card.setAttribute("aria-hidden","true");for(let j=0;j<4;j++){const line=document.createElement("span");line.className="cal-sk-line";card.append(line);}fragment.append(card);}list.append(fragment);return;}
  if(!rows.length){const p=document.createElement("div");p.className="card cal-empty";p.textContent=calReady?"Nessun evento programmato":"Eventi non disponibili";list.append(p);}
  rows.forEach(e=>{const c=document.createElement("article");c.className="card cal-event";c.style.setProperty("--cat",CAL_CATS[e.categoria][1]);const top=document.createElement("div");top.className="cal-event-top";const lab=document.createElement("b");lab.textContent="● "+CAL_CATS[e.categoria][0];const time=document.createElement("span");time.textContent=e.modalita==="all"?"Tutto il giorno":e.ora||"Orario da definire";top.append(lab,time);const h=document.createElement("h3");h.textContent=e.titolo;c.append(top,h);if(e.descrizione){const p=document.createElement("p");p.textContent=e.descrizione;c.append(p);}const by=document.createElement("small");by.className="cal-event-top";by.textContent=e.pending?"Salvataggio in corso…":"Aggiunto da "+titolo(e.autore);c.append(by);if(e.pending)c.classList.add("cal-event-pending");if(!e.pending&&e.autore===localIdentity){const actions=document.createElement("div");actions.className="cal-event-actions";for(const [label,fn] of [["Modifica",()=>calEdit(e)],["Elimina",()=>calDelete(e)]]){const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=fn;actions.append(b);}c.append(actions);}list.append(c);});
  [...list.children].forEach((el,i)=>{el.classList.add("cal-agenda-motion");el.style.setProperty("--cal-delay",Math.min(i,5)*28+"ms");});
}
function calValid(rows){return rows.filter(e=>e&&typeof e.data==="string"&&Object.hasOwn(CAL_CATS,e.categoria)&&typeof e.titolo==="string"&&typeof e.autore==="string");}
async function calLoad(){
  const month=calMonth,seq=++calSeq;calRows=calCache.get(month)||[];calReady=calCache.has(month);calLoading=true;$("cal-status").dataset.loading="true";$("cal-status").textContent="Caricamento eventi…";$("cal-retry").hidden=true;calPaint();
  try{const j=DEMO?{ok:true,eventi:calRows}:await fetchJson(URL_SCRIPT+"?"+new URLSearchParams({azione:"calendario_lista",mese:month,volontario:localIdentity,_:Date.now()}));if(!j.ok||!Array.isArray(j.eventi))throw Error(j.errore||"Calendario non disponibile sul server.");const rows=calValid(j.eventi);if(seq!==calSeq)return;calCache.set(month,rows);calCacheAt.set(month,Date.now());calRows=rows;calReady=true;calLoading=false;calendarTurniMonthUpdated(month,rows);$("cal-status").dataset.loading="false";$("cal-status").textContent="";calPaint();}
  catch(e){if(seq!==calSeq)return;calLoading=false;$("cal-status").dataset.loading="false";$("cal-status").textContent=e.message;$("cal-retry").hidden=false;calPaint();}
}
function calUseRecentMonth(){if(!calCache.has(calMonth)||Date.now()-(calCacheAt.get(calMonth)||0)>30000)return false;++calSeq;calRows=calCache.get(calMonth);calReady=true;calLoading=false;$("cal-status").dataset.loading="false";$("cal-status").textContent="";$("cal-retry").hidden=true;calPaint();return true;}
function calOpen(){if(!ospite()&&!senzaIdentita()&&!calBusy&&!calUseRecentMonth())calLoad();}
let calMoving=false;
const calMotionWait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function calNavigate(date){
  if(calMoving||calBusy)return;
  const month=date.slice(0,7);
  if(month===calMonth){calDate=date;calPaint();if(!calReady&&!calLoading)calLoad();return;}
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const controls=[$("cal-prev"),$("cal-next"),$("cal-today")],parts=[$("cal-grid"),$("cal-month")];
  const dir=month>calMonth?1:-1;
  calMoving=true;controls.forEach(b=>b.disabled=true);
  try{
    if(!reduced){for(const el of parts){el.style.setProperty("--cal-exit",-dir*36+"px");el.classList.remove("cal-month-motion");void el.offsetWidth;el.classList.add("cal-month-leave");}await calMotionWait(110);}
    calMonth=month;calDate=date;
    if(!calUseRecentMonth())calLoad();
    if(!reduced)await calMotionWait(160);
  }finally{parts.forEach(el=>el.classList.remove("cal-month-leave","cal-month-motion"));controls.forEach(b=>b.disabled=false);calMoving=false;}
}
function calMove(delta){const [y,m]=calMonth.split("-").map(Number),d=new Date(Date.UTC(y,m-1+delta,1));return calNavigate(calKey(d.getUTCFullYear(),d.getUTCMonth()+1,1));}
function calControls(){for(const b of $("cal-modes").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.mode===calMode));const time=$("cal-time"),showTime=calMode==="time";if(time.hidden&&showTime){time.classList.remove("cal-time-in");time.hidden=false;void time.offsetWidth;time.classList.add("cal-time-in");}else time.hidden=!showTime;$("cal-time").required=calMode==="time";for(const b of $("cal-categories").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.cat===calCat));}
function calEdit(e){if(calBusy||ospite()||senzaIdentita())return;calId=e?e.id:"";calMode=e?e.modalita:"none";calCat=e?e.categoria:"altro";$("cal-modal-title").textContent=e?"Modifica evento":"Nuovo evento";$("cal-input-date").value=e?e.data:calDate;$("cal-title").value=e?e.titolo:"";$("cal-desc").value=e?e.descrizione:"";$("cal-time").value=e?e.ora:"";$("cal-error").textContent="";calControls();apriOverlay("cal-modal","cal-sheet",null);}
function calClose(){if(!calBusy)chiudiOverlay("cal-modal","cal-sheet");}
async function calWrite(payload){payload={...payload,meseVista:calMonth};if(DEMO){let rows=[...calCache.values()].flat();if(payload.id)rows=rows.filter(e=>e.id!==payload.id);if(payload.azione!=="calendario_elimina")rows.push(Object.assign({},payload,{id:payload.id||String(Date.now()),autore:localIdentity}));for(const m of new Set([calMonth,...rows.map(e=>e.data.slice(0,7)),...calCache.keys()]))calCache.set(m,rows.filter(e=>e.data.startsWith(m)));return {ok:true};}const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(payload)});if(!j.ok||j.calendario!==true)throw Error(j.errore||"Calendario non disponibile sul server.");if(j.settimanaEventi===S.settimana&&Array.isArray(j.eventiSettimana)){S.eventiSettimana=normalizzaEventiTurni(j.eventiSettimana);disegnaPeriodo();disegnaVistaBloccata();disegnaMinimal();}return j;}

function calStatusText(message){$("cal-status").dataset.loading="false";$("cal-status").textContent=message;}
function calRememberDraft(payload){calRecoverDraft={actor:localIdentity,token:authToken,payload};$("cal-draft-recover").hidden=false;}
function calForgetDraft(){calRecoverDraft=null;$("cal-draft-recover").hidden=true;}
$("cal-draft-recover").onclick=()=>{
  const draft=calRecoverDraft;if(!draft||draft.actor!==localIdentity||draft.token!==authToken||calBusy)return;
  if(!$("cal-retry").hidden){toast("Aggiorna prima il calendario per verificare l’esito.","err");return;}
  const p=draft.payload;calEdit(p.id?p:null);calId=p.id||"";calMode=p.modalita;calCat=p.categoria;
  $("cal-input-date").value=p.data;$("cal-title").value=p.titolo;$("cal-desc").value=p.descrizione;$("cal-time").value=p.ora;calControls();
  calForgetDraft();
};
async function calApplyWriteMonth(j,date){
  futureEventsReset();
  if(date){calDate=date;calMonth=date.slice(0,7);}
  ++calSeq; // An earlier in-flight month read may not overwrite the committed snapshot.
  if(!DEMO){
    calCache.clear();calCacheAt.clear();
    if(typeof j.meseEventi==="string"&&Array.isArray(j.eventiMese)){calCache.set(j.meseEventi,calValid(j.eventiMese));calCacheAt.set(j.meseEventi,Date.now());}
  }
  if(calCache.has(calMonth)){
    calRows=calCache.get(calMonth);calReady=true;calLoading=false;
    $("cal-retry").hidden=true;calStatusText("");calPaint();
    return;
  }
  await calLoad(); // Compatible with old backend or unavailable post-write projection.
}
async function calSave(ev){
  ev.preventDefault();if(calBusy)return;
  const data=$("cal-input-date").value,t=$("cal-title").value.trim();if(!t)return;
  const payload={azione:calId?"calendario_modifica":"calendario_crea",id:calId,volontario:localIdentity,data,titolo:t,descrizione:$("cal-desc").value.trim(),modalita:calMode,ora:calMode==="time"?$("cal-time").value:"",categoria:calCat};
  const actor=localIdentity,token=authToken,optimistic=calReady&&data.slice(0,7)===calMonth;
  $("cal-error").textContent="";calBusy=true;S.salvando=true;
  $("cal-save").disabled=true;$("cal-save").setAttribute("aria-busy","true");$("cal-cancel").disabled=true;
  try{
    if(optimistic){calPending={actor,token,payload};calDate=data;calStatusText("Salvataggio evento…");chiudiOverlay("cal-modal","cal-sheet");calPaint();}
    const j=await calWrite(payload);
    if(actor!==localIdentity||token!==authToken)return;
    calPending=null;calForgetDraft();
    if(!optimistic)chiudiOverlay("cal-modal","cal-sheet");
    await calApplyWriteMonth(j,data);toast("Evento salvato","ok");
  }catch(e){
    if(actor!==localIdentity||token!==authToken)return;
    calPending=null;calPaint();
    if(optimistic){calRememberDraft(payload);calStatusText(e.netKind?"Esito incerto. Aggiorna il calendario prima di recuperare la bozza.":e.message);$("cal-retry").hidden=!e.netKind;toast(e.message,"err");}
    else $("cal-error").textContent=e.message;
  }finally{calPending=null;calBusy=false;S.salvando=false;$("cal-save").disabled=false;$("cal-save").removeAttribute("aria-busy");$("cal-cancel").disabled=false;}
}
async function calDelete(e){
  if(calBusy||!await nativeConfirm("L’evento sarà rimosso dal calendario.",{title:"Eliminare l’evento?",danger:true,ok:"Elimina"}))return;
  if(calBusy)return;
  const actor=localIdentity,token=authToken,payload={azione:"calendario_elimina",id:e.id,volontario:localIdentity};
  calBusy=true;S.salvando=true;
  try{
    calPending={actor,token,payload};calStatusText("Eliminazione evento…");calPaint();
    const j=await calWrite(payload);if(actor!==localIdentity||token!==authToken)return;
    calPending=null;await calApplyWriteMonth(j);toast("Evento eliminato","ok");
  }catch(err){
    if(actor!==localIdentity||token!==authToken)return;
    calPending=null;calPaint();calStatusText(err.netKind?"Esito incerto. Aggiorna il calendario per verificare.":err.message);$("cal-retry").hidden=!err.netKind;toast(err.message,"err");
  }finally{calPending=null;calBusy=false;S.salvando=false;}
}
for(const [key,[name,color]] of Object.entries(CAL_CATS)){const b=document.createElement("button");b.type="button";b.dataset.cat=key;b.style.setProperty("--cat",color);b.textContent=name;b.onclick=()=>{calCat=key;calControls();};$("cal-categories").append(b);const l=document.createElement("button");l.type="button";l.style.setProperty("--cat",color);l.setAttribute("aria-pressed","true");const dot=document.createElement("b");l.append(dot,document.createTextNode(name));l.onclick=()=>{if(calFilters.has(key))calFilters.delete(key);else calFilters.add(key);l.setAttribute("aria-pressed",String(calFilters.has(key)));calPaint();};$("cal-legend").append(l);}
$("cal-modes").onclick=e=>{const b=e.target.closest("[data-mode]");if(b){calMode=b.dataset.mode;calControls();}};
// JSON import schema v1. Keep this validator identical on client and server.
function calendarImportNormalize(input){
  if(!input||typeof input!=="object")throw Error("Inserisci un array JSON o un oggetto con eventi.");
  const list=Array.isArray(input)?input:input.eventi;
  if(!Array.isArray(list)||!list.length||list.length>100)throw Error("Inserisci da 1 a 100 eventi per importazione.");
  if(!Array.isArray(input)&&input.versione!==undefined&&input.versione!==1)throw Error("Versione del formato non supportata.");
  const result=[],keys=new Set();let duplicates=0;
  for(let i=0;i<list.length;i++){
    const e=list[i],err=m=>{throw Error("Evento "+(i+1)+": "+m);};
    if(!e||typeof e!=="object"||Array.isArray(e))err("oggetto non valido.");
    const fields=["data","titolo","descrizione","categoria","modalita","ora"];
    if(Object.keys(e).some(k=>!fields.includes(k)))err("campo sconosciuto. Usa il formato documentato.");
    const data=e.data;
    if(typeof data!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(data))err("data in formato AAAA-MM-GG.");
    const date=new Date(data+"T12:00:00Z");
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==data)err("data inesistente.");
    if(typeof e.titolo!=="string"||!e.titolo.trim()||e.titolo.trim().length>100)err("titolo obbligatorio (max 100 caratteri).");
    if(e.descrizione!==undefined&&(typeof e.descrizione!=="string"||e.descrizione.trim().length>1000))err("descrizione max 1000 caratteri.");
    const categoria=e.categoria===undefined?"altro":e.categoria;
    if(!["convivialita","formazione","ente","volontari","altro"].includes(categoria))err("categoria non valida.");
    const ora=e.ora===undefined?"":e.ora;
    if(typeof ora!=="string")err("ora non valida.");
    const modalita=e.modalita===undefined?(ora?"time":"none"):e.modalita;
    if(!["time","all","none"].includes(modalita))err("modalita non valida.");
    if(modalita==="time"&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(ora))err("ora in formato HH:MM.");
    if(modalita!=="time"&&ora)err("ora incompatibile con modalita.");
    const row={data,titolo:e.titolo.trim(),descrizione:(e.descrizione||"").trim(),categoria,modalita,ora};
    const key=calendarImportKey(row);
    if(keys.has(key)){duplicates++;continue;}keys.add(key);result.push(row);
  }
  return {eventi:result,duplicati:duplicates};
}
function calendarImportKey(e){return JSON.stringify([e.data,e.modalita||"none",e.ora||"",String(e.titolo||"").trim().toLowerCase()]);}

const CI_EXAMPLE="{\n  \"versione\": 1,\n  \"eventi\": [\n    {\n      \"data\": \"2026-12-08\",\n      \"titolo\": \"Evento di esempio\",\n      \"descrizione\": \"Luogo e dettagli del programma\",\n      \"categoria\": \"ente\",\n      \"modalita\": \"time\",\n      \"ora\": \"10:00\"\n    }\n  ]\n}";
const CI_PROMPT="Converti esclusivamente il manifesto, la locandina o il PDF allegato in JSON valido per il calendario Turni Misericordia. Rispondi solo con JSON, senza commenti o Markdown. Usa {\"versione\":1,\"eventi\":[{\"data\":\"AAAA-MM-GG\",\"titolo\":\"Nome evento\",\"descrizione\":\"Luogo, dettagli ed eventuale orario di fine\",\"categoria\":\"ente\",\"modalita\":\"time\",\"ora\":\"HH:MM\"}]}. Ogni appuntamento distinto è un evento. Categorie ammesse: convivialita, formazione, ente, volontari, altro. Modalita: time se l'orario di inizio è esplicito, all per eventi esplicitamente di tutto il giorno, none se l'orario non è indicato; per all e none usa ora \"\". Date ISO reali e orari locali italiani, 24 ore. Non inventare date, anni, orari o dettagli non presenti: se l'anno o la data non sono determinabili, chiedi chiarimento prima di generare il JSON. Se un evento copre più giorni, crea una voce per ogni data esplicitamente prevista, senza inventare attività. Includi eventuale luogo e orario di fine nella descrizione. Titolo max 100 caratteri, descrizione max 1000, max 100 eventi.";
let ciBatch=null,ciRaw="",ciBusy=false;
function ciStatus(message,kind=""){const el=$("ci-status");el.textContent=message;el.dataset.kind=kind;}
function ciInvalidate(){ciBatch=null;ciRaw="";$("ci-preview").hidden=true;$("ci-preview").replaceChildren();$("ci-save").disabled=true;ciStatus("");}
function ciClose(){if(ciBusy)return;if($("cal-import-dialog").open)$("cal-import-dialog").close();}
function ciOpen(){if(!roleStaff()||calBusy||ciBusy||ospite()||senzaIdentita())return;if(!$("cal-import-dialog").open)$("cal-import-dialog").showModal();$("ci-close").focus({preventScroll:true});}
function ciCheck(){
 if(ciBusy)return;ciInvalidate();
 let raw=$("ci-input").value.trim();
 try{
  // Accept JSON pasted from an AI code block, but no arbitrary prose.
  const fenced=raw.match(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i);if(fenced)raw=fenced[1].trim();
  ciBatch=calendarImportNormalize(JSON.parse(raw));ciRaw=$("ci-input").value;
  const preview=$("ci-preview"),frag=document.createDocumentFragment();
  for(const e of [...ciBatch.eventi].sort((a,b)=>(a.data+a.ora).localeCompare(b.data+b.ora))){
   const row=document.createElement("article");row.className="ci-row";
   const meta=document.createElement("small");meta.textContent=calFmt(e.data,{day:"numeric",month:"long",year:"numeric"})+" · "+(e.modalita==="time"?e.ora:e.modalita==="all"?"Tutto il giorno":"Orario da definire")+" · "+CAL_CATS[e.categoria][0];
   const title=document.createElement("strong");title.textContent=e.titolo;row.append(meta,title);
   if(e.descrizione){const d=document.createElement("p");d.textContent=e.descrizione;row.append(d);}frag.append(row);
  }
  preview.replaceChildren(frag);preview.hidden=false;
  ciStatus(ciBatch.eventi.length+" eventi validi"+(ciBatch.duplicati?" · "+ciBatch.duplicati+" duplicati nel JSON":"")+" · Controlla l'anteprima prima di importare.","ok");
  $("ci-save").disabled=false;$("ci-save").textContent="Importa "+ciBatch.eventi.length;
 }catch(e){ciStatus(e instanceof SyntaxError?"JSON non valido: "+e.message:e.message,"err");}
}
async function ciCopy(){
 try{await navigator.clipboard.writeText(CI_PROMPT);ciStatus("Prompt copiato. Incollalo nella chat insieme al manifesto o PDF.","ok");}
 catch(e){const input=document.createElement("textarea");input.value=CI_PROMPT;input.readOnly=true;input.style.cssText="position:fixed;left:0;top:0;opacity:0";$("cal-import-dialog").append(input);input.select();let ok=false;try{ok=document.execCommand("copy");}catch(err){}input.remove();ciStatus(ok?"Prompt copiato.":"Copia non disponibile sul dispositivo.",ok?"ok":"err");}
}
async function ciSave(){
 if(ciBusy||calBusy||!roleStaff()||!ciBatch||ciRaw!==$("ci-input").value)return;
 ciBusy=true;calBusy=true;S.salvando=true;
 for(const id of ["ci-close","ci-cancel","ci-check","ci-save","ci-prompt","ci-example","ci-input"])$(id).disabled=true;
 $("ci-save").textContent="Importazione…";ciStatus("Salvataggio nel calendario…");
 try{
  const payload={azione:"calendario_importa",eventi:ciBatch.eventi};
  let j;
  if(DEMO){
   const rows=[...calCache.values()].flat(),seen=new Set(rows.map(calendarImportKey)),date=[];let skipped=0;
   for(const e of payload.eventi){const k=calendarImportKey(e);if(seen.has(k)){skipped++;continue;}seen.add(k);date.push(e.data);rows.push({...e,id:"import-"+Date.now()+"-"+date.length,autore:localIdentity});}
   for(const m of new Set(rows.map(e=>e.data.slice(0,7))))calCache.set(m,rows.filter(e=>e.data.startsWith(m)));
   j={importati:date.length,duplicati:skipped,date:date.sort()};
  }else{
   j=await calWrite(payload);
   if(!Number.isInteger(j.importati)||!Number.isInteger(j.duplicati)||!Array.isArray(j.date))throw Error("Risposta di importazione non valida.");
  }
  const first=j.date[0];
  $("ci-input").value="";ciInvalidate();ciStatus(j.importati+" importati · "+j.duplicati+" già presenti, ignorati.","ok");await calApplyWriteMonth(j,first);
 }catch(e){ciStatus(e.message+(e.netKind?" · Puoi riprovare lo stesso JSON: gli eventi già salvati verranno ignorati.":""),"err");}
 finally{ciBusy=false;calBusy=false;S.salvando=false;for(const id of ["ci-close","ci-cancel","ci-check","ci-prompt","ci-example","ci-input"])$(id).disabled=false;$("ci-save").disabled=!ciBatch;$("ci-save").textContent=ciBatch?"Importa "+ciBatch.eventi.length:"Importa";}
}
$("cal-import-open").onclick=ciOpen;$("ci-close").onclick=$("ci-cancel").onclick=ciClose;$("ci-check").onclick=ciCheck;$("ci-save").onclick=ciSave;$("ci-prompt").onclick=ciCopy;$("ci-example").onclick=()=>{if(!$("ci-input").value.trim()){$("ci-input").value=CI_EXAMPLE;ciCheck();}else ciStatus("Svuota il campo prima di inserire l'esempio.");};$("ci-input").addEventListener("input",ciInvalidate);
$("cal-import-dialog").addEventListener("cancel",e=>{e.preventDefault();ciClose();});

$("cal-prev").onclick=()=>calMove(-1);$("cal-next").onclick=()=>calMove(1);$("cal-today").onclick=()=>calNavigate(giornoRoma());$("cal-retry").onclick=calLoad;
$("cal-form").addEventListener("submit",calSave);$("cal-cancel").onclick=calClose;$("cal-modal").onclick=e=>{if(e.target===$("cal-modal"))calClose();};abilitaTrascina($("cal-handle"),$("cal-sheet"),$("cal-modal"),calClose);

if (TAB_ATTIVE.includes(location.hash.slice(1))) vaiTab(location.hash.slice(1));
else if (location.hash === "#ore") { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* ambienti senza history */ } }
$("min-exit").addEventListener("click",()=>impostaMinimal(false));
syncIdentity();
function refreshAvatarCatalog(){
  const before=JSON.stringify(careerAvatars);
  return careerAvatarCatalog().then(()=>{
    if(before===JSON.stringify(careerAvatars))return;
    careerPaintOwnAvatar();if(S.pronto)disegnaTutto();
    if((profMemberPage==="career"&&careerTab==="appearance")||(profMemberPage==="custom"&&customTab==="images"))profMemberRender();
  });
}
careerThemeApply();careerPaintOwnAvatar();void refreshAvatarCatalog();
document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refreshAvatarCatalog();});
$("identity-continue").onclick=()=>{if(identityChoice)changeIdentity(identityChoice);};
$("identity-guest").onclick=()=>changeIdentity("guest");
$("u4-profile-settings").onclick=()=>{if(profMemberPage!=="home")return;profileAfterClose=apriImpostazioni;profMemberBack();};$("u4-profile-notices").onclick=()=>{if(profMemberPage!=="home")return;profileAfterClose=()=>apriPush();profMemberBack();};
$("header-profile").onclick=apriProfilo;$("min-profile").onclick=apriProfilo;


$("profile-change").onclick=()=>changeIdentity("");$("profile-logout").onclick=()=>changeIdentity("");
$("guest-login").onclick=()=>changeIdentity("");
// One edge overlay, observing only the visible page or active scroll surface.
function initScrollEdge(){
  const edge=document.createElement("div");edge.id="scroll-edge";edge.setAttribute("aria-hidden","true");edge.innerHTML='<i class="edge-soft"></i><i class="edge-deep"></i><i class="edge-fade"></i>';document.body.append(edge);
  const routes=[["booking-panel",null],["cc-master-dialog",null],["auth-test","auth-test"],["cal-modal","cal-sheet"],["servizio","srv-foglio"],["push-panel","push-sheet"],["scrivi","sh-foglio"],["pin","pin-foglio"],["richiesta","rq-foglio"],["sposta","sp-foglio"],["giorno-menu","giorno-menu-foglio"],["profile-panel","profile-sheet"],["guida",null],["settings-panel","settings-sheet"],["tenda","tenda-pannello"],["stampa-sede","stampa-sede"],["admin","admin"],["vista",null]];
  const root=document.scrollingElement||document.documentElement;
  let frame=0,active=null,last="",visible=false;
  const shown=el=>!!el&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=="hidden";
  function schedule(){if(!frame)frame=requestAnimationFrame(update);}
  const resize=typeof ResizeObserver==="function"?new ResizeObserver(schedule):null;
  function hide(){if(visible){edge.classList.remove("edge-visible");visible=false;}}
  function update(){
    frame=0;
    if(shown($("startup-splash"))||document.hidden||(document.documentElement.dataset.ui4==="1"&&document.documentElement.dataset.u4OverlayOpen==="1")){hide();return;}
    let scroller=root,host=null;
    for(const [id,target] of routes){
      const el=$(id);
      if(!shown(el))continue;
      host=el;
      if(!target||el.classList.contains("chiude")||el.classList.contains("profile-exit")){hide();return;}
      scroller=$(target);break;
    }
    if(!scroller||!shown(scroller)){hide();return;}
    if(active!==scroller){
      if(resize){resize.disconnect();resize.observe(scroller);if(scroller===root)resize.observe(document.body);else for(const c of scroller.children)resize.observe(c);}
      active=scroller;
    }
    const vv=window.visualViewport;
    // Keep the edge out of the way while the software keyboard is open.
    if(vv&&window.innerHeight-vv.height>100){hide();return;}
    const field=document.activeElement;
    if(field&&/^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName)&&host){hide();return;}
    if(scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop<=8){hide();return;}
    const rect=scroller===root?{left:0,right:window.innerWidth,top:0,bottom:window.innerHeight}:scroller.getBoundingClientRect();
    let bottom=Math.min(rect.bottom,window.innerHeight),left=Math.max(0,rect.left),right=Math.min(window.innerWidth,rect.right);
    // Keep existing save toolbar and FAB above the effect, not under it.
    if(!host){
      if(document.documentElement.dataset.identity==="unset"){hide();return;}
      const bar=$("barra-turni");if(shown(bar)){const b=bar.getBoundingClientRect();if(b.top<bottom&&b.bottom>0)bottom=b.top;}
    }
    const height=Math.min(60,Math.max(0,bottom-Math.max(0,rect.top)));
    if(height<24||right-left<40){hide();return;}
    const color=scroller===root?getComputedStyle(document.body).backgroundColor:getComputedStyle(scroller).backgroundColor;
    const surface=color==="rgba(0, 0, 0, 0)"||color==="transparent"?getComputedStyle(host||document.body).backgroundColor:color;
    // Root edge stays below fixed action controls; nested edges sit above their own content.
    const z=host?29:4;
    const key=[left,bottom-height,right-left,height,surface,z].join("|");
    if(key!==last){last=key;Object.assign(edge.style,{left:left+"px",top:(bottom-height)+"px",width:(right-left)+"px",height:height+"px",zIndex:String(z)});edge.style.setProperty("--edge-surface",surface==="rgba(0, 0, 0, 0)"?"var(--bg)":surface);}
    if(!visible){edge.classList.add("edge-visible");visible=true;}
  }
  window.addEventListener("scroll",schedule,{passive:true,capture:true});window.addEventListener("resize",schedule,{passive:true});
  window.visualViewport?.addEventListener("resize",schedule,{passive:true});
  document.addEventListener("focusin",schedule);document.addEventListener("focusout",schedule);
  document.addEventListener("visibilitychange",schedule);
  document.addEventListener("animationend",schedule);document.addEventListener("transitionend",schedule);
  // Only watch visibility/layout changes and content insertion; ignore the edge's own updates.
  const observer=new MutationObserver(records=>{if(records.some(r=>r.target!==edge&&!edge.contains(r.target)))schedule();});
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","class","aria-hidden","open"]});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-tema","data-minimal","data-identity","data-ui4","data-u4-overlay-open"]});
  schedule();
}
initScrollEdge();

function initPullRefresh(){
  if(!("ontouchstart" in window)&&!(navigator.maxTouchPoints>0))return;
  const el=document.createElement("div");el.id="pull-refresh";el.dataset.state="idle";el.setAttribute("role","status");el.setAttribute("aria-live","polite");el.setAttribute("aria-label","");el.innerHTML='<svg class="ptr-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.2 8.5A8 8 0 1 0 20 13"/><path d="M19.2 3.5v5h-5"/></svg><svg class="ptr-result" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path/></svg>';document.body.append(el);
  const threshold=56;let gesture=null,busy=false,timer=0;
  function blocked(){
    if(document.documentElement.dataset.ui4==="1"&&document.documentElement.dataset.u4OverlayOpen==="1")return true;
    if($("cal-import-dialog").open)return true;
    if(!S.pronto||senzaIdentita()||document.hidden||updateReloading||S.invio||S.salvando||S.caricando||$("net-recovery").open)return true;
    if(["startup-splash","booking-panel","cc-master-dialog","native-sheet","auth-test"].some(id=>!$(id).hidden&&getComputedStyle($(id)).display!=="none"))return true;
    return ["cal-modal","servizio","push-panel","scrivi","pin","richiesta","sposta","giorno-menu","profile-panel","guida","settings-panel","tenda","stampa-sede","admin","vista"].some(id=>$(id).classList.contains("aperta")||$(id).classList.contains("chiude"));
  }
  function atTop(){return Math.max(0,window.scrollY,(document.scrollingElement||document.documentElement).scrollTop)<=4;}
  function reset(){clearTimeout(timer);gesture=null;el.dataset.state="idle";el.setAttribute("aria-label","");}
  function paint(raw){
    const distance=104*(1-Math.exp(-Math.max(0,raw)/75)),p=Math.min(1,distance/threshold);
    el.style.setProperty("--ptr-y",(distance-48)+"px");el.style.setProperty("--ptr-angle",(p*360)+"deg");el.style.setProperty("--ptr-opacity",String(Math.min(1,distance/26)));el.style.setProperty("--ptr-scale",String(.8+.2*p));el.dataset.state=distance>=threshold?"armed":"pull";
    return distance>=threshold;
  }
  async function refresh(){
    if(busy||blocked()){reset();return;}
    if(sporco()){reset();toast("Salva prima le modifiche ai turni.","err");return;}
    busy=true;el.dataset.state="loading";el.setAttribute("aria-label","Aggiornamento dati in corso");
    const start=performance.now(),tab=S.tab;let ok=false;
    // Give the spinner a rendered frame before applying potentially expensive state updates.
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    try{
      if(!navigator.onLine)throw Error("Nessuna connessione");
      // Join polling already in progress. Never start overlapping state requests.
      ok=await aggiorna(false)===true;
      if(ok&&tab==="calendario"&&S.tab===tab&&!ospite()){await calLoad();ok=calReady&&!calLoading&&$("cal-retry").hidden;}
    }catch(e){ok=false;}
    finally{
      const remain=Math.max(0,800-(performance.now()-start));if(remain)await new Promise(r=>setTimeout(r,remain));
      busy=false;if(blocked()){reset();return;}
      if(ok){reset();return;}
      el.querySelector(".ptr-result path").setAttribute("d","M12 7v6m0 4h.01");
      el.dataset.state="error";el.setAttribute("aria-label","Aggiornamento non riuscito");
      timer=setTimeout(reset,1100);
    }
  }
  function start(e){
    if(busy||blocked()||e.touches.length!==1)return;
    const target=e.target instanceof Element?e.target:null;
    if(!target||!target.closest("#app,#minimal-view")||target.closest("input,textarea,select,[contenteditable=true],.sh-maniglia,.tenda-maniglia,[role=slider]"))return;
    for(let n=target;n&&n!==document.body;n=n.parentElement){const cs=getComputedStyle(n);if(/auto|scroll/.test(cs.overflowY)&&n.scrollHeight>n.clientHeight+2&&n.scrollTop>4)return;}
    clearTimeout(timer);const t=e.touches[0];gesture={x:t.clientX,y:t.clientY,id:t.identifier,locked:false,armed:false,tab:S.tab,top:atTop()};
  }
  function move(e){
    if(!gesture)return;
    if(e.touches.length!==1||blocked()||S.tab!==gesture.tab){reset();return;}
    const t=e.touches[0];if(t.identifier!==gesture.id){reset();return;}
    const dx=t.clientX-gesture.x,dy=t.clientY-gesture.y;
    if(!gesture.locked){if(!atTop()){gesture.x=t.clientX;gesture.y=t.clientY;gesture.top=false;return;}if(!gesture.top){gesture.x=t.clientX;gesture.y=t.clientY;gesture.top=true;return;}if(Math.abs(dx)>10&&Math.abs(dx)>=Math.abs(dy)||dy< -8){reset();return;}if(dy<=2||dy<Math.abs(dx))return;if(e.cancelable)e.preventDefault();if(dy<5)return;gesture.locked=true;mostraTestata();}
    if(e.cancelable)e.preventDefault();
    gesture.armed=paint(dy);
  }
  function end(e){
    if(!gesture)return;
    const armed=gesture.locked&&gesture.armed&&e.touches.length===0;gesture=null;
    if(armed)void refresh();else reset();
  }
  window.addEventListener("touchstart",start,{passive:true,capture:true});
  window.addEventListener("touchmove",move,{passive:false,capture:true});
  window.addEventListener("touchend",end,{passive:true,capture:true});
  document.addEventListener("touchcancel",()=>{if(gesture)reset();},{passive:true});
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&!busy)reset();});
}
initPullRefresh();

// Keep the compact booking action attached to the existing collapsing header.
function initBookingSticky(){
  const sticky=$("booking-sticky"),source=$("booking-home-cta"),label=$("booking-sticky-label"),button=$("booking-sticky-cta"),variation=$("variation-sticky-cta"),variationSource=$("stato-rich");
  const root=document.documentElement,reduce=matchMedia("(prefers-reduced-motion: reduce)");
  let frame=0,exitTimer=0,wasBeta=false;
  function resetExit(){clearTimeout(exitTimer);exitTimer=0;sticky.classList.remove("beta-fab-exit");sticky.inert=false;}
  function setChildren(show,showVariation){
    if(button.hidden===show)button.hidden=!show;
    if(variation.hidden===showVariation)variation.hidden=!showVariation;
    const both=show&&showVariation?"1":"0";if(sticky.dataset.both!==both)sticky.dataset.both=both;
  }
  function paint(){
    frame=0;
    const beta=root.dataset.ui==="beta",saveBar=beta&&!$("barra-turni").hidden;
    const base=S.tab==="turni"&&!minimalAttiva()&&!ospite()&&!senzaIdentita();
    const live=base&&!$("booking-home").hidden&&!!S.prenotazioni?.aperte;
    const variationLive=base&&S.pronto&&!variationSource.hidden&&!$("stato-blocco").hidden&&variationSource.getClientRects().length>0;
    const edge=(beta?$("testata"):$("tabs")).getBoundingClientRect().bottom+3;
    let show=live&&!saveBar&&source.getBoundingClientRect().bottom<=edge;
    let showVariation=variationLive&&!saveBar&&variationSource.getBoundingClientRect().bottom<=edge;
    if(beta&&live&&variationLive){const together=show&&showVariation;show=together;showVariation=together;}
    const any=show||showVariation;
    const saved=source.dataset.saved==="1",copy=(saved?"Modifica":"Prenota")+" prossima settimana";
    if(label.textContent!==copy)label.textContent=copy;
    if(button.dataset.saved!==(saved?"1":"0"))button.dataset.saved=saved?"1":"0";
    if(button.getAttribute("aria-label")!==copy){button.setAttribute("aria-label",copy);button.title=copy;}
    variation.setAttribute("aria-label","Richiedi variazione");variation.title="Richiedi variazione";
    if(beta!==wasBeta){resetExit();sticky.classList.remove("beta-fab-enter");wasBeta=beta;}
    if(!beta){resetExit();setChildren(show,showVariation);sticky.hidden=!any;return;}
    if(!base||saveBar){resetExit();sticky.classList.remove("beta-fab-enter");sticky.hidden=true;setChildren(false,false);return;}
    if(any){
      const entering=sticky.hidden||sticky.classList.contains("beta-fab-exit");
      resetExit();setChildren(show,showVariation);sticky.hidden=false;
      if(entering){sticky.classList.remove("beta-fab-enter");void sticky.offsetWidth;sticky.classList.add("beta-fab-enter");}
    }else if(!sticky.hidden&&!exitTimer){
      sticky.classList.remove("beta-fab-enter");
      sticky.inert=true;
      if(reduce.matches){sticky.hidden=true;setChildren(false,false);resetExit();return;}
      sticky.classList.add("beta-fab-exit");
      exitTimer=setTimeout(()=>{sticky.hidden=true;setChildren(false,false);resetExit();},180);
    }
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(paint);}
  button.addEventListener("click",bookingOpen);
  variation.addEventListener("click",()=>apriRichiesta());
  window.addEventListener("scroll",schedule,{passive:true});window.addEventListener("resize",schedule,{passive:true});
  const mo=new MutationObserver(schedule);
  for(const el of [$("booking-home"),source,variationSource,$("stato-blocco"),$("barra-turni"),$("tabs"),$("testata"),root])mo.observe(el,{attributes:true,attributeFilter:["hidden","data-saved","data-attiva","data-minimal","data-identity","data-ui","style","class"]});
  schedule();
}
// Track in-app views as real same-document browser history entries.

const nativeIcon=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
let nativePending=null,nativeGeneration=0;
function nativeFinish(value=null){
  const n=nativePending;if(!n)return;nativePending=null;const generation=++nativeGeneration,root=$("native-sheet");root.classList.remove("native-open");root.classList.add("native-closing");root.inert=true;
  const finish=()=>{if(generation!==nativeGeneration)return;root.hidden=true;root.inert=false;root.classList.remove("native-closing");n.inert.forEach(([el,prev])=>{el.inert=prev;});if(n.focus?.isConnected&&!n.focus.closest("[hidden]"))n.focus.focus({preventScroll:true});n.resolve(value);};
  return new Promise(resolve=>motionAfter("exit",()=>{finish();resolve();}));
}
function nativeOpen({title="Conferma",message="",danger=false,word="",options=null,selected="",ok="Conferma"}={}){
  if(nativePending||$("native-sheet").classList.contains("native-closing"))return Promise.resolve(null);
  const root=$("native-sheet"),input=$("native-input"),list=$("native-options"),focus=document.activeElement,inert=[];
  for(const el of document.body.children){if(el===root||el.tagName==="SCRIPT"||el.tagName==="STYLE"||el.id==="toast")continue;inert.push([el,el.inert]);el.inert=true;}
  root.dataset.danger=String(danger);$("native-title").textContent=title;$("native-message").textContent=message;$("native-message").hidden=!message;
  $("native-icon").innerHTML=nativeIcon(options?"M4 6h16M4 12h16M4 18h16":danger?"M12 3 2 21h20L12 3zM12 9v5m0 3v.1":"M12 8v4m0 4v.1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0");
  input.hidden=!word;input.value="";input.placeholder=word;input.setAttribute("aria-label",word?"Digita "+word:"Conferma");
  list.hidden=!options;list.replaceChildren();$("native-ok").hidden=!!options;$("native-ok").textContent=ok;$("native-ok").disabled=!!word;
  $("native-cancel").textContent=options?"Chiudi":"Annulla";
  if(options)for(const o of options){const b=document.createElement("button"),label=document.createElement("span");b.type="button";b.setAttribute("role","option");b.setAttribute("aria-selected",String(o.key===selected));b.disabled=o.disabled;label.textContent=o.label;b.append(label);if(o.key===selected)b.insertAdjacentHTML("beforeend",nativeIcon("m5 12 4 4L19 6"));b.onclick=()=>nativeFinish(o.key);list.append(b);}
  const promise=new Promise(resolve=>{nativePending={resolve,inert,focus,word};});root.hidden=false;void root.offsetWidth;const generation=++nativeGeneration;requestAnimationFrame(()=>{if(generation===nativeGeneration&&nativePending){root.classList.add("native-open");(word?input:options?list.querySelector('[aria-selected=true]:not(:disabled)')||list.querySelector("button:not(:disabled)")||$("native-cancel"):$("native-cancel")).focus({preventScroll:true});}});return promise;
}
async function nativeConfirm(message,{title="Conferma operazione",danger=false,ok="Conferma"}={}){return (await nativeOpen({title,message,danger,ok}))===true;}
function nativeWord(word){return nativeOpen({title:"Conferma richiesta",message:"Digita "+word+" per autorizzare questa operazione.",danger:true,word,ok:"Conferma"});}
$("native-cancel").onclick=()=>nativeFinish(null);$("native-ok").onclick=()=>{if(nativePending&&!$("native-ok").disabled)nativeFinish(nativePending.word?$("native-input").value.trim():true);};
$("native-input").addEventListener("input",()=>{$("native-ok").disabled=$("native-input").value.trim()!==nativePending?.word;});
$("native-input").addEventListener("keydown",e=>{if(e.key==="Enter"&&!$("native-ok").disabled){e.preventDefault();$("native-ok").click();}});
$("native-sheet").addEventListener("click",e=>{if(e.target===$("native-sheet"))nativeFinish(null);});
$("native-sheet").addEventListener("keydown",e=>{if(e.key!=="Tab")return;const nodes=[...$("native-sheet").querySelectorAll("button:not(:disabled),input:not(:disabled)")].filter(el=>!el.closest("[hidden]"));if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}});
const pickerMap=new WeakMap();
function pickerSync(select){
  // Un picker custom nel document resta sotto il top layer dei dialog nativi.
  if(!select.isConnected||select.multiple||select.size>1||select.closest("dialog")||select.hasAttribute("data-system-select"))return;
  let b=pickerMap.get(select);
  if(!b){b=document.createElement("button");b.type="button";b.className="native-picker-trigger";b.setAttribute("aria-haspopup","listbox");b.innerHTML='<span></span>'+nativeIcon("m6 9 6 6 6-6");select.classList.add("native-select");select.tabIndex=-1;select.setAttribute("aria-hidden","true");select.insertAdjacentElement("afterend",b);pickerMap.set(select,b);
    b.onclick=async()=>{if(select.disabled||!select.isConnected)return;const opts=[...select.options].map((o,i)=>({key:String(i),label:o.textContent,disabled:o.disabled||!!o.closest("optgroup")?.disabled}));const title=select.getAttribute("aria-label")||select.labels?.[0]?.textContent?.split("\n")[0]?.trim()||"Seleziona un’opzione";const value=await nativeOpen({title:title.length>60?"Seleziona un’opzione":title,options:opts,selected:String(select.selectedIndex)});if(value===null||!select.isConnected||select.disabled)return;const index=Number(value);if(!select.options[index]||select.options[index].disabled||select.options[index].textContent!==opts[index]?.label)return;if(select.selectedIndex!==index){select.selectedIndex=index;select.dispatchEvent(new Event("input",{bubbles:true}));select.dispatchEvent(new Event("change",{bubbles:true}));}pickerSync(select);};
    select.addEventListener("change",()=>pickerSync(select));
  }
  const label=select.options[select.selectedIndex]?.textContent||"Seleziona";if(b.firstElementChild.textContent!==label)b.firstElementChild.textContent=label;b.disabled=select.disabled||!select.options.length;b.hidden=select.hidden;
  b.setAttribute("aria-label",(select.getAttribute("aria-label")||"Seleziona")+": "+label);
}
let pickerFrame=0;
function syncPickers(){pickerFrame=0;document.querySelectorAll("select").forEach(pickerSync);}
function queuePickers(){if(!pickerFrame)pickerFrame=requestAnimationFrame(syncPickers);}
function initNativeControls(){document.addEventListener("click",e=>{const b=e.target.closest(".slot,.booking-slot,.opz");if(!b||b.disabled||matchMedia("(prefers-reduced-motion: reduce)").matches)return;const before=b.getAttribute("aria-pressed");queueMicrotask(()=>{if(!b.isConnected||b.getAttribute("aria-pressed")===before)return;b.classList.remove("motion-selected");void b.offsetWidth;b.classList.add("motion-selected");motionAfter("select",()=>b.classList.remove("motion-selected"));});},true);syncPickers();new MutationObserver(queuePickers).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["disabled","hidden","selected"]});}
function setHTMLChanged(el,html){if(nativeHTMLCache.get(el)===html)return;el.innerHTML=html;nativeHTMLCache.set(el,html);}


/* Hours calculator: minute arithmetic, six days, no backend access. */
const HOURS_KEY="turni-hours-utility-v1",HOURS_MIN=240,HOURS_MAX=300,HOURS_WEEK=1500;
let hoursRows=[],hoursClosing=false,hoursPreviousOverflow="",hoursOwner="",hoursStorageOK=true;
const hoursBlank=()=>Array.from({length:6},()=>["",""]);
function hoursMinutes(v){return typeof v==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)?Number(v.slice(0,2))*60+Number(v.slice(3)):null;}
function hoursClock(n){return Number.isInteger(n)&&n>=0&&n<1440?String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0"):"";}
function hoursDuration(row){const a=hoursMinutes(row[0]),b=hoursMinutes(row[1]);return a===null||b===null?null:b-a;}
function hoursFmt(n){n=Math.abs(n);return Math.floor(n/60)+"h "+String(n%60).padStart(2,"0")+"m";}
function hoursStats(rows){const ds=rows.map(hoursDuration);return {ds,total:ds.reduce((s,n)=>s+(n!==null&&n>0?n:0),0),valid:ds.filter(n=>n!==null&&n>=HOURS_MIN&&n<=HOURS_MAX).length};}
function hoursPlan(rows){
  const st=hoursStats(rows);
  if(st.valid!==6||st.total>=HOURS_WEEK)return null;
  let left=HOURS_WEEK-st.total,copy=rows.map(r=>r.slice()),changed=[];
  // Prefer the last day; distribute only if needed. Never exceed a day's maximum or midnight.
  for(let i=5;i>=0&&left>0;i--){
    const exit=hoursMinutes(copy[i][1]),add=Math.min(left,HOURS_MAX-st.ds[i],1439-exit);
    if(add>0){copy[i][1]=hoursClock(exit+add);changed.push(i);left-=add;}
  }
  return left===0?{rows:copy,changed}:null;
}
function hoursPreset(mode,i){return mode==="afternoon"||mode==="mixed"&&i%2===1?["15:00","19:00"]:["09:00","13:00"];}
function hoursLoad(){
  hoursOwner=String(localIdentity||"guest");hoursRows=hoursBlank();hoursStorageOK=true;
  try{const x=JSON.parse(localStorage.getItem(HOURS_KEY+":"+hoursOwner)||"null");if(Array.isArray(x)&&x.length===6&&x.every(r=>Array.isArray(r)&&r.length===2&&r.every(v=>v===""||hoursMinutes(v)!==null)))hoursRows=x.map(r=>r.slice());}catch(e){hoursStorageOK=false;}
}
function hoursSave(){try{localStorage.setItem(HOURS_KEY+":"+hoursOwner,JSON.stringify(hoursRows));hoursStorageOK=true;}catch(e){hoursStorageOK=false;}}
function hoursBuild(){
  $("hours-days").innerHTML='<div class="hours-table-head" aria-hidden="true"><span>Giorno</span><span>Entrata</span><span>Uscita</span><span>Ore</span></div>'+GIORNI.slice(0,6).map((day,i)=>'<div class="hours-day" data-hours-day="'+i+'"><span class="hours-day-name" title="'+day+'">'+day.slice(0,3)+'</span><input type="time" step="60" aria-label="'+day+' entrata" data-hours-field="0" id="hours-in-'+i+'"><input type="time" step="60" aria-label="'+day+' uscita" data-hours-field="1" id="hours-out-'+i+'"><span class="hours-day-output" id="hours-duration-'+i+'">—</span><p class="hours-day-note" id="hours-note-'+i+'"></p></div>').join("");
}
function hoursPaint(sync=true){
  const st=hoursStats(hoursRows),over=st.total>HOURS_WEEK,complete=st.valid===6&&st.total===HOURS_WEEK;
  $("hours-tool").dataset.result=over?"over":complete?"complete":"normal";
  $("hours-total").textContent=hoursFmt(st.total);
  $("hours-meter-fill").style.width=Math.min(100,st.total/HOURS_WEEK*100)+"%";
  $("hours-meter").setAttribute("aria-valuenow",String(Math.min(HOURS_WEEK,st.total)));
  $("hours-meter").setAttribute("aria-valuetext",hoursFmt(st.total)+" su 25 ore");
  for(let i=0;i<6;i++){
    const [a,b]=hoursRows[i],n=st.ds[i],valid=n!==null&&n>=HOURS_MIN&&n<=HOURS_MAX;
    if(sync){$("hours-in-"+i).value=a;$("hours-out-"+i).value=b;}
    const day=$("hours-in-"+i).closest(".hours-day");day.dataset.valid=valid?"ok":n===null?"empty":"bad";
    $("hours-duration-"+i).textContent=n===null?"—":n<0?"Err.":Math.floor(n/60)+"h"+(n%60?" "+String(n%60).padStart(2,"0"):"");
    $("hours-note-"+i).textContent=n===null?"":n<0?"Uscita precedente all’entrata":n<HOURS_MIN?"Minimo 4 ore":n>HOURS_MAX?"Massimo 5 ore":"";
  }
  const plan=hoursPlan(hoursRows);$("hours-complete").hidden=!plan;
  $("hours-status").textContent=over?hoursFmt(st.total-HOURS_WEEK)+" in eccesso":complete?"25 ore · settimana completa":hoursFmt(HOURS_WEEK-st.total)+" rimanenti · "+st.valid+"/6 giorni validi";
  $("hours-saved").textContent=hoursStorageOK?"Salvataggio automatico sul dispositivo":"Salvataggio locale non disponibile";
}
function hoursApply(rows){hoursRows=rows;hoursSave();hoursPaint();}
function hoursOpen(){
  if(senzaIdentita()||hoursClosing||$("hours-tool").classList.contains("aperta"))return;
  hoursLoad();hoursBuild();hoursPaint();hoursPreviousOverflow=document.body.style.overflow;
  const panel=$("hours-tool");panel.classList.add("aperta");panel.setAttribute("aria-hidden","false");$("hours-scroll").scrollTop=0;document.body.style.overflow="hidden";$("app").inert=true;$("fab").inert=true;$("hours-back").focus({preventScroll:true});
}
function hoursClose(){
  const panel=$("hours-tool");if(!panel.classList.contains("aperta")||hoursClosing)return;
  hoursClosing=true;panel.classList.add("chiude");panel.inert=true;
  const finish=()=>{panel.classList.remove("aperta","chiude");panel.setAttribute("aria-hidden","true");panel.inert=false;document.body.style.overflow=hoursPreviousOverflow;$("app").inert=false;$("fab").inert=false;hoursClosing=false;(document.documentElement.dataset.ui4==="1"&&!ospite()&&!minimalAttiva()?document.querySelector('[data-u4-top="apri-tenda"]'):$("apri-tenda"))?.focus({preventScroll:true});};
  motionAfter("exit",finish);
}
function hoursText(){
  const st=hoursStats(hoursRows);
  return ["Contatore ore · SCU",...hoursRows.map((r,i)=>GIORNI[i]+": "+(r[0]||"—")+"–"+(r[1]||"—")+" · "+(st.ds[i]===null||st.ds[i]<0?"—":hoursFmt(st.ds[i]))),"Totale: "+hoursFmt(st.total)+" / 25h","Giorni validi: "+st.valid+"/6",st.total>HOURS_WEEK?"Limite settimanale superato":st.valid===6?"Orari conformi":"Orari incompleti o non conformi"].join("\n");
}
async function hoursCopy(){try{await navigator.clipboard.writeText(hoursText());toast("Riepilogo copiato","ok");}catch(e){const t=document.createElement("textarea");t.value=hoursText();t.style.cssText="position:fixed;opacity:0;top:0;left:0";$("hours-tool").append(t);t.select();let ok=false;try{ok=document.execCommand("copy");}catch(_){}t.remove();toast(ok?"Riepilogo copiato":"Copia non disponibile",ok?"ok":"err");}}
function hoursInit(){
  $("ut-hours").addEventListener("click",()=>{chiudiTenda();motionAfter("exit",()=>requestAnimationFrame(hoursOpen));});
  $("hours-back").onclick=hoursClose;
  $("hours-reset").onclick=async()=>{if(hoursRows.some(r=>r.some(Boolean))&&!await nativeConfirm("Svuotare tutti e sei i giorni?",{title:"Azzera contatore",danger:true,ok:"Azzera"}))return;hoursApply(hoursBlank());};
  $("hours-tool").addEventListener("click",e=>{
    const all=e.target.closest("[data-hours-all]");if(all){hoursApply(Array.from({length:6},(_,i)=>hoursPreset(all.dataset.hoursAll,i)));return;}
  });
  // Seed the native picker before its default activation, never from the device clock.
  // An empty field becomes a real, saved value so the visible UI matches the model.
  const seed=e=>{
    const el=e.target;if(!el.matches("[data-hours-field]")||el.value||hoursClosing)return;
    const i=Number(el.closest("[data-hours-day]").dataset.hoursDay),f=Number(el.dataset.hoursField),row=hoursRows[i];
    if(!row)return;
    if(f===0){
      const exit=hoursMinutes(row[1]);
      const start=exit!==null&&exit>=240?hoursClock(exit-240):"09:00";
      row[0]=start;el.value=start;
      if(!row[1]){row[1]=hoursClock(hoursMinutes(start)+240);$("hours-out-"+i).value=row[1];}
    }else{
      const start=hoursMinutes(row[0]);
      row[1]=start===null?"13:00":hoursClock(start+240)||"23:59";el.value=row[1];
    }
    hoursSave();hoursPaint(false);
  };
  $("hours-days").addEventListener("pointerdown",seed,true);
  $("hours-days").addEventListener("focusin",seed);
  const input=e=>{const el=e.target;if(!el.matches("[data-hours-field]"))return;const i=Number(el.closest("[data-hours-day]").dataset.hoursDay),f=Number(el.dataset.hoursField);hoursRows[i][f]=el.value; if(f===0&&el.value&&!hoursRows[i][1]){const end=hoursClock(hoursMinutes(el.value)+240);if(end){hoursRows[i][1]=end;$("hours-out-"+i).value=end;}} hoursSave();hoursPaint(false);};
  $("hours-days").addEventListener("input",input);$("hours-days").addEventListener("change",input);
  $("hours-complete").onclick=()=>{const plan=hoursPlan(hoursRows);if(plan)hoursApply(plan.rows);};
  $("hours-copy").onclick=hoursCopy;
}


function desktopWorkspace(){return !IN_IOS&&matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)").matches;}
function desktopInit(){
  const b=$("desktop-fullscreen"),root=document.documentElement,desktopWorkspaceQuery=matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)");
  const enter=root.requestFullscreen||root.webkitRequestFullscreen,exit=document.exitFullscreen||document.webkitExitFullscreen;
  const active=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
  const paint=()=>{
    b.hidden=!desktopWorkspace()||!enter||!exit||(document.fullscreenEnabled===false&&!root.webkitRequestFullscreen);
    const on=active(),label=on?"Esci da schermo intero":"Schermo intero";
    b.setAttribute("aria-label",label);b.title=label;b.setAttribute("aria-pressed",String(on));
    b.querySelector("path").setAttribute("d",on?"M3 8h5V3m8 0v5h5M8 21v-5H3m13 5v-5h5":"M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5");
  };
  b.addEventListener("click",async()=>{
    try{if(active())await exit.call(document);else await enter.call(root);}
    catch(e){toast("Schermo intero non disponibile. Usa il comando del browser.","err");}
    paint();
  });
  document.addEventListener("fullscreenchange",paint);document.addEventListener("webkitfullscreenchange",paint);
  const resized=()=>{mostraTestata();misuraTestata();paint();if(ospite()&&S.pronto&&!$("sez-settimana").hidden)disegnaSettimana();};
  if(desktopWorkspaceQuery.addEventListener)desktopWorkspaceQuery.addEventListener("change",resized);else desktopWorkspaceQuery.addListener(resized);
  paint();
}


/* Screen saver uses only the already authorized guest snapshot. No new network calls or persistent data. */
let gsTimer=0,gsPrevious=null,gsSignature="",gsControlsTimer=0;
function gsShowControls(){const panel=$("guest-saver");if(panel.hidden)return;panel.dataset.controls="show";clearTimeout(gsControlsTimer);gsControlsTimer=setTimeout(()=>{delete panel.dataset.controls;},3500);}
function gsRome(now){
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Rome",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const a={};for(const x of parts)a[x.type]=x.value;
  return {date:a.year+"-"+a.month+"-"+a.day,minutes:(Number(a.hour)%24)*60+Number(a.minute),clock:String(Number(a.hour)%24).padStart(2,"0")+":"+a.minute};
}
function gsRange(value){
  const m=String(value||"").trim().match(/^([01]\d|2[0-3]):([0-5]\d)\s*[-–—]\s*([01]\d|2[0-3]):([0-5]\d)$/);
  if(!m)return null;const a=Number(m[1])*60+Number(m[2]),b=Number(m[3])*60+Number(m[4]);return b>a?[a,b]:null;
}
function gsPeriod(minutes){return minutes>=420&&minutes<840?"M":minutes>=900&&minutes<1200?"P":"";}
function gsEligible(range,minutes){return !range||minutes>=range[0]&&minutes<range[1];}
function gsAllowed(){return desktopWorkspace()&&(ospite()||(document.documentElement.dataset.ui4==="1"&&!senzaIdentita()))&&!minimalAttiva()&&S.pronto&&!authEnding&&(authMode!=="secure"||!!authToken);}
let gsServiceSignature="";
function gsPaintServices(r){
  const panel=$("guest-saver"),section=$("gs-services"),list=$("gs-services-list");
  const rows=(Array.isArray(S.servizi)?S.servizi:[]).filter(x=>x.data===r.date);
  const signature=JSON.stringify([r.date,rows]);if(signature===gsServiceSignature)return;gsServiceSignature=signature;
  section.hidden=!rows.length;panel.dataset.services=rows.length?"yes":"no";list.replaceChildren();if(!rows.length)return;
  $("gs-services-date").textContent=rows.length===1?"Oggi":"Oggi";$("gs-services-count").textContent=String(rows.length);
  for(const x of rows){const row=document.createElement("article");row.className="gs-service-row";const time=document.createElement("div");time.className="gs-service-time";time.textContent=x.ora;const label=document.createElement("small");label.textContent="";label.hidden=true;time.append(label);const names=document.createElement("div");names.className="gs-service-names";for(const n of x.volontari){const chip=document.createElement("span");chip.className="gs-service-name";chip.textContent=titolo(n);names.append(chip);}if(!x.volontari.length){const none=document.createElement("span");none.textContent="Nessun volontario assegnato";names.append(none);}row.append(time,names);list.append(row);}
}
function gsPaint(){
  const panel=$("guest-saver");if(panel.hidden)return;
  if(!gsAllowed()){gsClose();return;}
  if(document.hidden)return;
  const now=new Date(),r=gsRome(now),period=gsPeriod(r.minutes);
  gsPaintServices(r);
  if($("gs-clock").textContent!==r.clock)$("gs-clock").textContent=r.clock;
  const date=new Intl.DateTimeFormat("it-IT",{timeZone:"Europe/Rome",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(now);
  if($("gs-date").textContent!==date)$("gs-date").textContent=date;
  const day=S.settimana?Array.from({length:7},(_,i)=>spostaData(S.settimana,i)).indexOf(r.date):-1;
  let title="Volontari di turno",kicker="OGGI",sub="",people=[],empty="",live=false;
  const entries=p=>{
    const k=day+"-"+p;
    if(day<0||availabilityHoliday(S.settimana,day))return [];
    const absent=availabilityAbsences(S.settimana,day);
    return nomiTurno(k).filter(n=>!absent[n]).map(n=>{
      const time=bookingTimeLabel(k,n),range=gsRange(time);
      return {name:titolo(n),time,range};
    });
  };
  if(day<0){empty="Turni non disponibili.";sub="";}
  else if(availabilityHoliday(S.settimana,day)){title="Giornata festiva";empty="Nessun turno oggi.";}
  else{
    const active=period?entries(period).filter(n=>gsEligible(n.range,r.minutes)):[];
    if(active.length){live=true;kicker="TURNO ATTUALE";sub=(period==="M"?"Mattina · Fascia 07:00 – 14:00":"Pomeriggio · Fascia 15:00 – 20:00");people=active;}
    else{
      const later=period?entries(period).filter(n=>n.range&&n.range[0]>r.minutes):[];
      const nextPeriod=r.minutes<420?"M":r.minutes<900?"P":"";
      const next=nextPeriod&&nextPeriod!==period?entries(nextPeriod).filter(n=>!n.range||n.range[1]>r.minutes):[];
      people=later.length?later:next;
      if(people.length){title="Prossimo turno";kicker="PROSSIMO TURNO";const p=later.length?period:nextPeriod;sub=p==="M"?"Mattina · Fascia 07:00 – 14:00":"Pomeriggio · Fascia 15:00 – 20:00";}
      else{empty="Nessun turno in questa fascia.";sub=period==="M"?"Turno mattutino":period==="P"?"Turno pomeridiano":r.minutes>=840&&r.minutes<900?"Pausa tra i turni":"Fuori fascia di turno";}
    }
  }

  const signature=JSON.stringify([title,kicker,sub,people,empty,live]);
  if(signature!==gsSignature){
    gsSignature=signature;panel.dataset.live=live?"yes":"no";
    $("gs-shift-title").textContent=title;$("gs-shift-kicker").textContent=kicker;$("gs-shift-sub").textContent=sub;
    const count=$("gs-count"),list=$("gs-people");count.hidden=!people.length;count.textContent=String(people.length);count.setAttribute("aria-label",people.length+" volontari");list.dataset.count=String(people.length);
    list.replaceChildren();
    for(const n of people){
      const card=document.createElement("div");card.className="gs-person";card.dataset.state=live?"live":"upcoming";
      const avatar=document.createElement("span");avatar.className="gs-person-avatar";avatar.setAttribute("aria-hidden","true");avatar.textContent=n.name.trim().charAt(0).toUpperCase()||"?";
      const copy=document.createElement("div");copy.className="gs-person-copy";
      const name=document.createElement("strong");name.textContent=n.name;
      const meta=document.createElement("div");meta.className="gs-person-meta";
      const status=document.createElement("span");status.className="gs-person-state";status.textContent=live?"Di turno":"Prossimo turno";status.hidden=true;meta.append(status);
      if(n.time){const time=document.createElement("small");time.textContent=n.time;meta.append(time);}
      copy.append(name,meta);card.append(avatar,copy);list.append(card);
    }
    list.hidden=!people.length;$("gs-empty").hidden=!!people.length;$("gs-empty").textContent=empty;
  }
  const sync=!navigator.onLine?"Offline":"";
  if($("gs-sync").textContent!==sync)$("gs-sync").textContent=sync;
}
function gsOpen(){
  if(!gsAllowed()||!$("guest-saver").hidden)return;
  gsPrevious={overflow:document.body.style.overflow,app:$("app").inert,fab:$("fab").inert,focus:document.activeElement};
  $("guest-saver").hidden=false;document.body.style.overflow="hidden";$("app").inert=true;$("fab").inert=true;
  gsSignature="";gsServiceSignature="";gsPaint();gsShowControls();gsTimer=setInterval(gsPaint,5000);$("gs-exit").focus({preventScroll:true});
}
function gsClose(){
  clearInterval(gsTimer);gsTimer=0;clearTimeout(gsControlsTimer);
  const panel=$("guest-saver");delete panel.dataset.controls;panel.hidden=true;gsSignature="";gsServiceSignature="";$("gs-services-list").replaceChildren();$("gs-services").hidden=true;panel.dataset.services="no";$("gs-people").replaceChildren();$("gs-empty").textContent="";
  if(gsPrevious){const prev=gsPrevious;gsPrevious=null;document.body.style.overflow=prev.overflow;$("app").inert=prev.app;$("fab").inert=prev.fab;prev.focus?.focus({preventScroll:true});}
}
function gsInit(){
  const launch=$("guest-saver-launch"),root=document.documentElement,b=$("gs-fullscreen");
  const enter=root.requestFullscreen||root.webkitRequestFullscreen,exit=document.exitFullscreen||document.webkitExitFullscreen,active=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
  const paint=()=>{launch.hidden=!desktopWorkspace()||!(ospite()||(root.dataset.ui4==="1"&&!senzaIdentita()));b.hidden=!enter||!exit||(document.fullscreenEnabled===false&&!root.webkitRequestFullscreen);b.textContent=active()?"Esci da fullscreen":"Schermo intero";if(!$("guest-saver").hidden&&!gsAllowed())gsClose();};
  launch.onclick=gsOpen;$("gs-exit").onclick=gsClose;$("guest-saver").addEventListener("pointermove",gsShowControls,{passive:true});$("guest-saver").addEventListener("keydown",gsShowControls);
  b.onclick=async()=>{try{if(active())await exit.call(document);else await enter.call(root);}catch(e){b.textContent="Usa F11";}paint();};
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("guest-saver").hidden){e.preventDefault();gsClose();}});
  document.addEventListener("fullscreenchange",paint);document.addEventListener("webkitfullscreenchange",paint);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)gsPaint();});
  const mq=matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)");
  if(mq.addEventListener)mq.addEventListener("change",paint);else mq.addListener(paint);
  new MutationObserver(paint).observe(root,{attributes:true,attributeFilter:["data-identity","data-minimal","data-auth","data-ui4"]});
  paint();
}

function initSystemBack(){
  const routes=[
    ["tenda",chiudiTenda],["settings-panel",chiudiImpostazioni],["profile-panel",()=>profMemberPage==="tips"?tipsBack():chiudiProfilo()],
    ["admin",chiudiAdmin],["vista",chiudiVista],["guest-saver",gsClose],["hours-tool",hoursClose],["stampa-sede",chiudiStampaSede],["guida",chiudiGuida],
    ["giorno-menu",chiudiGiornoMenu],["scrivi",()=>chiudiScrivi(false)],["richiesta",chiudiRichiesta],
    ["sposta",chiudiSposta],["pin",chiudiPin],["push-panel",chiudiPush],["servizio",chiudiServizio],
    ["native-sheet",()=>nativeFinish(null)],["cal-import-dialog",ciClose],["cal-modal",calClose],["auth-test",()=>chiudiAuthTest()],["cc-master-dialog",()=>ccMasterClose(null)],["booking-panel",()=>bookingClose()]
  ];
  const close=new Map(routes);
  const hiddenRoutes=new Set(["auth-test","cc-master-dialog","booking-panel","native-sheet","guest-saver"]);
  const session=Date.now().toString(36)+Math.random().toString(36).slice(2);
  let current=[],index=0,waiting=false,handling=false;
  const visible=id=>{const el=$(id);if(id==="cal-import-dialog")return el.open;return hiddenRoutes.has(id)?!el.hidden&&!(id==="booking-panel"&&bookingClosing)&&!(id==="native-sheet"&&el.classList.contains("native-closing")):el.classList.contains("aperta")&&!el.classList.contains("chiude")&&!(id==="profile-panel"&&profileClosing);};
  function snapshot(){
    const active=routes.map(r=>r[0]).filter(id=>visible(id)&&!(handling&&id==="native-sheet"));
    // Retain opening order, not DOM order, for nested overlays.
    const ui4Order=document.documentElement.dataset.ui4==="1"?window.__u4OverlayOrder?.():null;const ordered=(ui4Order||current).filter(k=>active.includes(k));for(const k of active)if(!ordered.includes(k))ordered.push(k);
    if(active.includes("profile-panel")){
      const chain={home:[],history:["history"],people:["people"],detail:["people","detail"],detailHistory:["people","detail","detailHistory"],bookings:["bookings"],tips:recoveryFromUtilities?[]:["tips"],career:["career"],custom:["custom"]}[profMemberPage]||[];
      ordered.splice(ordered.indexOf("profile-panel")+1,0,...chain.map(k=>"profile:"+k));
    }
    if(active.includes("admin")&&ccPage!=="home")ordered.splice(ordered.indexOf("admin")+1,0,"admin:"+ccPage);
    return ["tab:"+S.tab,...ordered];
  }
  // Trap keyboard focus within the top custom overlay; native dialogs manage their own focus.
  document.addEventListener("keydown",e=>{
    if(e.key!=="Tab"||e.defaultPrevented||document.querySelector("dialog[open]"))return;
    const stack=snapshot(),id=stack.slice().reverse().find(k=>close.has(k));
    if(!id||id==="native-sheet"||id==="cal-import-dialog")return;
    const root=$(id),nodes=[...root.querySelectorAll("button,input,select,textarea,a[href],[tabindex],[contenteditable=true]")].filter(el=>el.tabIndex>=0&&!el.disabled&&!el.closest("[hidden],[inert],[aria-hidden=true]")&&el.getClientRects().length&&getComputedStyle(el).visibility!=="hidden");
    if(!nodes.length)return;
    const active=document.activeElement,first=nodes[0],last=nodes[nodes.length-1];
    if(!root.contains(active)||(e.shiftKey&&active===first)||(!e.shiftKey&&active===last)){e.preventDefault();(e.shiftKey?last:first).focus({preventScroll:true});}
  });
  const equal=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
  const prefix=(a,b)=>a.length<=b.length&&a.every((x,i)=>x===b[i]);
  const url=stack=>location.pathname+location.search+(stack[0]==="tab:turni"?"":"#"+stack[0].slice(4));
  function write(stack,push){if(push)index++;history[push?"pushState":"replaceState"]({turniNav:session,index,stack},"",url(stack));current=stack;}
  try{write(snapshot(),false);}catch(e){return;}
  function sync(){
    if(waiting||handling)return;
    const next=snapshot();if(equal(current,next))return;
    if(prefix(next,current)&&index>0){
      const delta=Math.min(current.length-next.length,index);waiting=true;history.go(-delta);return;
    }
    write(next,true);
  }
  const observer=new MutationObserver(sync);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","class","data-attiva","open"]});
  window.addEventListener("popstate",async e=>{
    const state=e.state;
    if(!state||state.turniNav!==session){return;}
    const target=state.stack,previous=current,wasWaiting=waiting;waiting=false;handling=true;
    const oldIndex=index;index=state.index;
    try{
      if(wasWaiting){const actual=snapshot();write(actual,false);return;}
      if(prefix(target,previous)){
        for(let i=previous.length-1;i>=target.length;i--){
          const key=previous[i];
          if(key.startsWith("profile:"))await profMemberBack();else if(key.startsWith("admin:"))ccNavigate("home");else await close.get(key)?.();
          const actual=snapshot();
          if(actual.includes(key)){ // Busy operation or discard confirmation declined.
            current=actual;waiting=true;history.go(oldIndex-index);return;
          }
        }
        write(snapshot(),false);
      }else if(target.length===1&&previous.length===1){
        vaiTab(target[0].slice(4));write(snapshot(),false);
      }else{
        // Forward navigation must not resurrect stale drafts or privileged dialogs.
        write(snapshot(),false);
      }
    }finally{handling=false;}
  });
}

/* Seasonal preference is local and scoped to the current December (Rome). */
function xmasInit(){
  const root=document.documentElement,snow=$("xmas-snow"),saverToggle=$("gs-xmas-toggle"),qualityButton=$("gs-xmas-quality"),saver=$("guest-saver"),saverSnow=document.querySelector(".gs-xmas-snow"),offers=[],toggle=$("xmas-switch"),motion=$("xmas-motion"),reduce=matchMedia("(prefers-reduced-motion: reduce)");
  const season=()=>{const d=giornoRoma();return d.slice(5,7)==="12"?d.slice(0,4):"";};
  let saved="",effects=true,quality="eco";
  try{saved=localStorage.getItem("turni-xmas-season")||"";effects=localStorage.getItem("turni-xmas-motion")!=="0";quality=["eco","full","static"].includes(localStorage.getItem("turni-xmas-quality"))?localStorage.getItem("turni-xmas-quality"):"eco";}catch(e){}
  function paint(){
    const year=season(),on=!!year&&saved===year,animated=on&&effects&&!reduce.matches&&!document.hidden;
    const saverOpen=!saver.hidden;root.dataset.gsOpen=saverOpen?"1":"0";
    const seasonal=on?"1":"0";
    if(root.dataset.xmas!==seasonal){
      root.dataset.xmas=seasonal;
      syncThemeChrome();
    }
    root.dataset.xmasMotion=animated?"1":"0";root.dataset.xmasQuality=quality;qualityButton.hidden=!on;qualityButton.textContent="Effetti: "+({eco:"Eco",full:"Fluido",static:"Statico"})[quality];qualityButton.setAttribute("aria-label",qualityButton.textContent+" · cambia modalità");qualityButton.removeAttribute("aria-pressed");
    for(const offer of offers){offer.hidden=!year;const b=offer.querySelector("button");b.setAttribute("aria-pressed",String(on));b.textContent=on?"Disattiva":"Attiva";offer.querySelector(".xmas-copy span").textContent=on?"Buone feste dalla Misericordia!":"Accendi la magia delle feste.";}
    $("xmas-settings").hidden=!year;$("xmas-motion-row").hidden=!on;toggle.checked=on;motion.checked=effects;motion.disabled=reduce.matches;
    saverToggle.hidden=!year;saverToggle.setAttribute("aria-pressed",String(on));saverToggle.textContent=on?"✦ Natale · Attivo":"✦ Natale";
    if(on&&saverOpen&&!saverSnow.children.length){for(let j=0;j<24;j++){const f=document.createElement("i");f.style.cssText="--x:"+((j*37+11)%100)+"%;--s:"+(2+j%5)+"px;--o:"+(.15+(j%5)*.11)+";--static:"+((j*23)%100)+"vh;--t:"+(12+j%16)+"s;--d:-"+(j*2.7%25)+"s";saverSnow.append(f);}}
    if((!on||!saverOpen)&&saverSnow.children.length)saverSnow.replaceChildren();
    const homeAnimated=animated&&!saverOpen;
    snow.hidden=!homeAnimated;
    if(homeAnimated&&!snow.children.length){
      const count=matchMedia("(min-width: 900px)").matches?30:18;
      for(let j=0;j<count;j++){const f=document.createElement("i");f.style.cssText="--x:"+((j*37+11)%100)+"%;--s:"+(2+j%3)+"px;--o:"+(.17+(j%4)*.08)+";--t:"+(12+j%9)+"s;--d:-"+(j*2.7%19)+"s";snow.append(f);}
    }
    if(!homeAnimated&&snow.children.length)snow.replaceChildren();
  }
  function set(on){saved=on?season():"";try{localStorage.setItem("turni-xmas-season",saved);}catch(e){}paint();}
  for(const offer of offers)offer.querySelector("button").addEventListener("click",()=>set(!toggle.checked));
  toggle.addEventListener("change",()=>set(toggle.checked));
  saverToggle.addEventListener("click",()=>set(!toggle.checked));
  qualityButton.addEventListener("click",()=>{quality=({eco:"static",static:"full",full:"eco"})[quality];try{localStorage.setItem("turni-xmas-quality",quality);}catch(e){}paint();});
  new MutationObserver(paint).observe(saver,{attributes:true,attributeFilter:["hidden"]});
  motion.addEventListener("change",()=>{effects=motion.checked;try{localStorage.setItem("turni-xmas-motion",effects?"1":"0");}catch(e){}paint();});
  document.addEventListener("visibilitychange",paint);window.addEventListener("pageshow",paint);window.addEventListener("focus",paint);
  if(reduce.addEventListener)reduce.addEventListener("change",paint);else reduce.addListener(paint);
  setInterval(paint,60000);paint();
}

// Suspend decorative animation while the PWA is backgrounded.
function syncUiVisibility(){document.documentElement.dataset.uiHidden=document.hidden?"1":"0";}
document.addEventListener("visibilitychange",syncUiVisibility);syncUiVisibility();
initBookingSticky();
xmasInit();
initNativeControls();
initServiceDisclosure();
hoursInit();
desktopInit();
gsInit();
initSystemBack();
if(minimalAttiva()||senzaIdentita()){$("startup-splash").hidden=true;document.documentElement.classList.add("startup-ready");}
netInit();
iosLabInit();
avvia().catch(e=>{console.error('Startup failed',e);if(window.__turniBootFailed)window.__turniBootFailed();});
if(window.__turniBootOK)window.__turniBootOK();

/* Read-only summaries shared with the existing state, without network requests. */
function betaWeekSummary(){try{renderBetaWeekSummary();}catch(e){disableBetaAfterError(e);}}
function disableBetaAfterError(e){console.error('Beta UI disabled:',e);delete document.documentElement.dataset.ui;for(const id of ['beta-nav','beta-week-summary','beta-booking-summary']){const el=$(id);if(el)el.hidden=true;}}
function renderBetaWeekSummary(){
 const box=$("beta-week-summary");if(!box)return;
 const ready=document.documentElement.dataset.ui==="beta"&&S.pronto&&!supervisore()&&settimanaValida(S.settimana);
 box.hidden=!ready;if(!ready)return;
 const today=giornoRoma(),d=GIORNI.findIndex((_,i)=>spostaData(S.settimana,i)===today);
 const services=Array.isArray(S.servizi)?S.servizi.filter(x=>x.data>=S.settimana&&x.data<=spostaData(S.settimana,6)).length:0;
 const shifts=GIORNI.reduce((total,_,i)=>total+["M","P"].filter(t=>nomiTurno(i+"-"+t).length>0).length,0);
 const mine=ospite()?"—":String(GIORNI.reduce((total,_,i)=>total+["M","P"].filter(t=>nomiTurno(i+"-"+t).includes(localIdentity)).length,0));
 const set=(id,value)=>{const el=$(id);if(el.textContent!==String(value))el.textContent=String(value);};
 set("beta-week-period",periodoSettimana(S.settimana));set("beta-week-state",S.bloccati?"Definitiva":"Modificabile");set("beta-week-shifts",shifts);set("beta-week-mine",mine);set("beta-week-services",services);
 $("beta-week-mine-tile").hidden=ospite();box.dataset.locked=String(S.bloccati);
 set("beta-week-day",d>=0?"Oggi · "+GIORNI[d]:"Programma settimanale");
}
function betaBookingSummary(){try{renderBetaBookingSummary();}catch(e){disableBetaAfterError(e);}}
function renderBetaBookingSummary(){
 if(!bookingDraft)return;
 const d=bookingDraft,box=$("beta-booking-summary");if(!box)return;
 const on=document.documentElement.dataset.ui==="beta";box.hidden=!on;if(!on)return;
 $("beta-booking-total").textContent=String(d.keys.size);
 $("beta-booking-morning").textContent=String([...d.keys].filter(k=>k.endsWith("-M")).length);
 $("beta-booking-afternoon").textContent=String([...d.keys].filter(k=>k.endsWith("-P")).length);
}

/* Siri bridge setup; no session credentials ever leave the existing authenticated API. */
(function(){
"use strict";
const panel=$("siri-settings"),details=$("siri-details"),status=$("siri-status"),setup=$("siri-setup"),code=$("siri-code");
let value="",busy=false;
function allowed(){return authMode==="secure"&&!ospite()&&!senzaIdentita()&&!authEnding&&!!authToken;}
function clear(){value="";code.textContent="";setup.hidden=true;}
function paint(){panel.hidden=!allowed();if(panel.hidden){clear();details.hidden=true;}}
function finish(message){status.textContent=message;}
async function call(action){return fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:action})});}
async function run(action){if(busy||!allowed())return;busy=true;$("siri-issue").disabled=true;$("siri-revoke").disabled=true;try{const r=await call(action);if(!r||!r.ok)throw Error(r?.errore||"Risposta non valida.");if(action==="siri_issue"){if(typeof r.codice!=="string"||!r.codice)throw Error("Codice non ricevuto.");value=r.codice;code.textContent=value;setup.hidden=false;finish("Codice generato. Configura il comando rapido su questo iPhone.");}else{clear();finish("Codice revocato.");}}catch(e){finish("Siri non disponibile: verifica che il bridge Apps Script sia stato pubblicato. "+String(e.message||""));}finally{busy=false;$("siri-issue").disabled=false;$("siri-revoke").disabled=false;paint();}}
$("siri-config").addEventListener("click",()=>{details.hidden=!details.hidden;});
$("siri-issue").addEventListener("click",()=>run("siri_issue"));$("siri-revoke").addEventListener("click",()=>run("siri_revoke"));
async function copy(text){try{await navigator.clipboard.writeText(text);finish("Copiato.");}catch(e){finish("Copia non disponibile. Seleziona il testo manualmente.");}}
$("siri-copy-url").addEventListener("click",()=>copy(URL_SCRIPT));$("siri-copy-code").addEventListener("click",()=>{if(value)copy(value);});
new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:["data-auth","data-role","data-identity"]});
$("apri-impostazioni").addEventListener("click",paint);paint();
})();
// One radio session. A late permission grant or network reply cannot
// resurrect a channel that the user has left.
const radioPanel=(()=>{
  const el=id=>$("radio-"+id),talk=el("talk"),join=el("join"),mic=el("mic");
  const worklet=document.querySelector('meta[name="radio-worklet"]').content;
  const bars=Array.from({length:25},()=>el("meter").appendChild(document.createElement("i")));
  let session=null,fade,inviteUntil=0,inviteTimer;
  // A seven-row dot matrix for the fixed call sign. Status text stays selectable.
  const glyphs={
    S:[15,16,16,14,1,1,30],C:[14,17,16,16,16,17,14],U:[17,17,17,17,17,17,14],
    M:[17,27,21,21,17,17,17],A:[14,17,17,31,17,17,17],R:[30,17,17,30,20,18,17],
    I:[31,4,4,4,4,4,31],N:[17,25,25,21,19,19,17],E:[31,16,16,30,16,16,31],O:[14,17,17,17,17,17,14]
  };
  const matrix=document.createElementNS("http://www.w3.org/2000/svg","path");
  let dots="";
  [..."SCU MARINEO"].forEach((letter,x)=>glyphs[letter]?.forEach((row,y)=>{
    for(let i=0;i<5;i++)if(row&(16>>i))dots+="M"+(x*6+i)+" "+y+"h.88v.88h-.88Z";
  }));
  matrix.setAttribute("d",dots);
  el("name").append(matrix);
  let volume=10,preview,previewTimer;
  const bands=["Generale","Sede","Ambulanza 1","Ambulanza 2"];
  const channel=el("channel"),scan=el("scan"),target=el("target");
  let localTest=null;
  // Keep the touch surface stationary. Only the painted dial rotates.
  function knob(input){
    const pad=el(input===el("sql")?"sql-pad":"volknob-pad");
    pad.style.setProperty("--turn",(Number(input.value)*27-135)+"deg");
  }
  for(const id of ["volknob","sql"]){
    const input=el(id),pad=el(id+"-pad");
    let drag;
    function adjust(value){
      value=Math.max(0,Math.min(10,value));
      if(Number(input.value)===value)return;
      input.value=String(value);
      input.dispatchEvent(new Event("input",{bubbles:true}));
    }
    pad.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0||drag)return;
      e.preventDefault();
      input.focus({preventScroll:true});
      pad.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,value:Number(input.value)};
    };
    pad.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const dx=e.clientX-drag.x,dy=drag.y-e.clientY;
      if(!drag.axis){
        if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;
        drag.axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
      }
      const distance=drag.axis==="x"?dx:dy;
      const steps=Math.sign(distance)*Math.floor((Math.abs(distance)+4)/10);
      if(!steps)return;
      adjust(Number(input.value)+steps);
      if(drag.axis==="x")drag.x+=steps*10;
      else drag.y-=steps*10;
    };
    pad.onpointerup=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      const start=drag;
      drag=null;
      if(!start.axis){
        const rect=pad.getBoundingClientRect();
        adjust(start.value+(start.x<rect.left+rect.width/2?-1:1));
      }
      if(Number(input.value)!==start.value)input.dispatchEvent(new Event("change",{bubbles:true}));
    };
    pad.onpointercancel=pad.onlostpointercapture=e=>{
      if(drag?.id===e.pointerId)drag=null;
    };
  }
  el("volknob").oninput=e=>setVolume(Number(e.target.value));
  function haptic(ms){
    if(el("haptic").checked)navigator.vibrate?.(ms);
  }
  function stopTest(message=""){
    const t=localTest;
    if(!t)return;
    localTest=null;
    clearTimeout(t.timer);
    t.stream?.getTracks().forEach(x=>x.stop());
    t.processor?.disconnect();
    t.audio.close().catch(()=>{});
    el("loop").textContent="Prova microfono · 3 s";
    el("loop-result").textContent=message;
    join.disabled=false;
    clearMeter();
  }
  // An isolated audio graph with no WebSocket. Release the track before replay.
  el("loop").onclick=async()=>{
    if(localTest)return stopTest("Prova annullata.");
    if(session||document.hidden)return;
    const Audio=window.AudioContext||window.webkitAudioContext;
    const result=msg=>el("loop-result").textContent=msg;
    if(!volume)return result("Alza il volume della radio.");
    if(!Audio||!navigator.mediaDevices?.getUserMedia)return result("Microfono non disponibile.");
    closePreview();
    const t=localTest={audio:new Audio(),frames:[]};
    join.disabled=true;
    el("loop").textContent="Annulla prova";
    result("In attesa del microfono…");
    try{
      await t.audio.resume();
      if(localTest!==t)return;
      await t.audio.audioWorklet.addModule(worklet);
      if(localTest!==t)return;
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
      if(t!==localTest){stream.getTracks().forEach(x=>x.stop());return;}
      t.stream=stream;
      t.output=t.audio.createGain();
      t.output.gain.value=volume/10;
      t.output.connect(t.audio.destination);
      receiver(t);
      t.processor=new AudioWorkletNode(t.audio,"radio-mic",{numberOfOutputs:0});
      t.processor.port.onmessage=({data})=>{
        if(localTest===t&&!t.replay&&t.frames.length<38){t.frames.push(data);meter(new Int16Array(data));}
      };
      t.audio.createMediaStreamSource(stream).connect(t.processor);
      startMic(t.processor);
      result("Parla ora · 3 secondi");
      t.timer=setTimeout(()=>{
        t.replay=true;
        stream.getTracks().forEach(x=>x.stop());
        if(!t.frames.length)return stopTest("Nessun segnale dal microfono.");
        result("Riascolto locale…");
        let at=t.audio.currentTime+.1;
        for(const frame of t.frames){
          t.next=at;
          play(t,frame);
          at+=.08;
        }
        roger(t,at);
        t.timer=setTimeout(()=>stopTest("Prova terminata. Audio eliminato."),3500);
      },3000);
    }catch{if(t===localTest)stopTest("Verifica il permesso del microfono e riprova.");}
  };
  function tick(s){
    if(session!==s)return;
    if(s.tx){
      const seconds=Math.ceil((s.deadline-Date.now())/1000);
      if(seconds<=0){release();info("Limite di 45 secondi raggiunto.");return;}
      el("link").textContent=seconds+" s";
    }else el("link").textContent=s.rtt==null?"—":(s.rtt<180?"▂▄▆":s.rtt<450?"▂▄":"▂")+" "+s.rtt+" ms";
  }
  function logEnd(s){
    if(!s?.event)return;
    const {name,start,rx}=s.event;
    s.event=null;
    const item=document.createElement("li"),log=el("log");
    item.textContent=new Date(start).toLocaleTimeString("it-IT")+" · "+titolo(name)+" · "+bands[rx]+" · "+Math.max(1,Math.round((Date.now()-start)/1000))+" s";
    log.prepend(item);
    if(log.children.length>40)log.lastElementChild.remove();
  }
  function station(s){
    const desk=!!s?.desk;
    el("console").hidden=el("saver").hidden=!desk;
    el("mini").hidden=!s?.mini;
    const rx=s?.rx||0;
    el("band").textContent=bands[rx];
    el("ch").textContent="CH 0"+(rx+1);
    el("tools").hidden=!s?.live||desk;
    el("loop").disabled=!!s;
    el("tuner").hidden=!s?.channels;
    el("selective").hidden=!s?.selective&&!s?.channels;
    channel.disabled=scan.disabled=!!(s?.held||s?.tuning);
    el("minimize").disabled=!!s?.held;
    if(!s){
      el("link").textContent="—";
      el("expand").textContent="";
      el("board").replaceChildren();el("board2").replaceChildren();
      return;
    }
    tick(s);
    const status=!s.live?"Connessione…":s.audio.state!=="running"?"Audio sospeso":s.speaker?"RX · "+titolo(s.speaker):"In ascolto";
    el("expand").textContent=s.ringNotice?"Chiamata · "+s.ringNotice:bands[rx]+" · "+status;
    if(!desk)return;
    for(const id of ["board","board2"]){
      const board=el(id);
      board.replaceChildren();
      const head=document.createElement("strong");
      head.textContent=bands[rx]+" · "+status;
      board.append(head);
      (s.channels||[{members:s.members||[],speaker:s.speaker}]).forEach((group,i)=>{
        const row=document.createElement("div");
        row.textContent=bands[i]+(group.speaker?" • RX "+titolo(group.speaker):" · Libero")+" — "+(group.members.filter(n=>n!=="supervisor").map(n=>titolo(n)).join(", ")||"Nessun volontario");
        board.append(row);
      });
    }
  }
  function tune(){
    const s=session;
    if(!s?.live||!s.channels||s.held||s.tuning)return;
    s.tuning=true;
    s.ringNotice="";
    send(s,"tune:"+channel.value+":"+Number(scan.checked));
    paint();
  }
  channel.onchange=scan.onchange=tune;
  el("minimize").onclick=()=>{
    const s=session;
    if(!s?.live||s.desk)return;
    release();stopMic(s);
    s.mini=true;
    paint();chiudiOverlay("push-panel","push-sheet");
  };
  el("expand").onclick=()=>{
    if(!session?.mini||$("push-panel").classList.contains("aperta"))return;
    apriPush();show(true);
  };
  el("stop").onclick=()=>leave();
  el("ring").onclick=async()=>{
    const s=session,name=target.value;
    if(!s?.live||!name||s.desk||s.calling||s.tuning)return;
    const online=s.channels?.some(g=>g.members.includes(name));
    if(!online&&!s.selective)return info("Volontario fuori linea.");
    if(!await nativeConfirm((online?"Far squillare la radio di ":"Inviare una notifica a ")+titolo(name)+"?",{title:"Chiamata selettiva",ok:"Chiama"})||s!==session)return;
    if(online){send(s,"ring:"+name);return;}
    try{
      s.calling=true;paint();
      const others=S.volontari.map(v=>v.nome).filter(n=>n!==name);
      const r=await api("push_radio_call",{target:name,channel:s.ch||0,online:others});
      if(session===s)info(r.accepted?"Invito inviato.":"Nessun dispositivo raggiunto.");
    }catch(e){if(session===s)info(e.message);}
    finally{s.calling=false;if(session===s)paint();}
  };
  const pitch=el("pitch");
  function startMic(processor){
    processor.port.postMessage({live:true,pitch:Number(pitch.value)});
  }
  el("neutral").onclick=()=>{
    pitch.value="0";
    pitch.dispatchEvent(new Event("input"));
  };
  const prefs=["pitch","noise","beeps","entry","steps","sql","roger","haptic","crackle","compress","bright"];
  for(const key of prefs){
    const input=el(key),toggle=input.type==="checkbox",storage="turni-radio-"+key;
    try{
      const saved=localStorage.getItem(storage);
      if(saved!==null){
        if(toggle)input.checked=saved==="true";
        else input.value=saved;
      }
    }catch{}
    const update=()=>{
      if(key==="pitch"){
        const n=Number(input.value);
        const label=n?(n>0?"+":"")+n+(Math.abs(n)===1?" semitono":" semitoni"):"Originale";
        el("pitch-value").textContent=label;
        input.setAttribute("aria-valuetext",label);
        if(session?.tx)session.processor?.port.postMessage({pitch:n});
        if(localTest&&!localTest.replay)localTest.processor?.port.postMessage({pitch:n});
      }else if(!toggle&&key!=="roger")el(key+"-value").textContent=input.value+(key==="sql"?"":"%");
      if(key==="sql")knob(input);
      if(key==="bright")el("dial").style.setProperty("--backlight",input.value/100);
      const s=session||preview||localTest;
      if(key==="compress"&&s?.leveler)compression(s);
      if(key==="noise"&&s?.staticLevel)s.staticLevel.gain.setTargetAtTime(input.value/100,s.audio.currentTime,.01);
    };
    update();
    input.oninput=()=>{
      update();
      if(key==="roger")feedback("roger");
      try{localStorage.setItem(storage,toggle?input.checked:input.value);}catch{}
    };
  }
  // Offline button sounds never open a socket or request microphone access.
  function closePreview(){
    clearTimeout(previewTimer);
    preview?.audio.close().catch(()=>{});
    preview=null;
  }
  function feedback(kind){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(localTest||!Audio||!volume||session?.desk||session?.held)return;
    if(!session&&!preview){
      const audio=new Audio();
      preview={audio,output:audio.createGain()};
      preview.output.connect(audio.destination);
      receiver(preview);
    }
    const s=session||preview;
    if(s===preview){
      s.output.gain.value=volume/10;
      clearTimeout(previewTimer);
      previewTimer=setTimeout(closePreview,1500);
    }
    const sound=()=>{
      if(s!==session&&s!==preview)return;
      if(kind==="preview")staticTail(s,cue(s,"join"));
      else cue(s,kind);
    };
    if(s.audio.state==="running")sound();
    else s.audio.resume().then(sound).catch(()=>{});
  }
  el("preview").onclick=()=>feedback("preview");
  function setVolume(value){
    const previous=volume;
    volume=Math.max(0,Math.min(10,value));
    el("volknob").value=volume;knob(el("volknob"));
    if(localTest?.output)localTest.output.gain.value=volume/10;
    el("volume").textContent=String(volume).padStart(2,"0");
    el("up").disabled=volume===10;
    el("down").disabled=volume===0;
    el("preview").disabled=!volume;
    if(!volume)closePreview();
    if(session?.output)session.output.gain.setTargetAtTime(volume/10,session.audio.currentTime,.012);
    if(previous!==volume&&el("steps").checked)feedback(volume>previous?"up":"down");
  }
  el("down").onclick=()=>setVolume(volume-1);
  el("up").onclick=()=>setVolume(volume+1);
  setVolume(volume);
  const info=t=>el("info").textContent=t;
  const send=(s,msg)=>{if(s?.ws?.readyState===1)s.ws.send(msg);};
  function show(on){
    if(!on){
      stopTest();closePreview();
      if(!session?.desk&&!session?.mini)leave();
    }else if(session?.mini){session.mini=false;session.ringNotice="";paint();}
    $("comms-push").setAttribute("aria-pressed",String(!on));
    $("comms-radio").setAttribute("aria-pressed",String(on));
    $("comms-notices").hidden=on;
    el("panel").hidden=!on;
  }
  // Public station identity only. Never expose a volunteer on the lock screen.
  function nowPlaying(s,leaving=false){
    try{
      const media=navigator.mediaSession;
      if(!media||!window.MediaMetadata)return;
      if(leaving){
        if(s.metadata&&media.metadata===s.metadata){
          media.metadata=null;
          media.playbackState="none";
        }
        return;
      }
      if(!s.live&&!s.retrying)return;
      if(!s.metadata){
        const metadata=new MediaMetadata({
          title:"Radio SCU Marineo",
          artist:"Misericordia di Marineo",
          artwork:[{src:new URL("icon-512.png",document.baseURI).href,sizes:"512x512",type:"image/png"}]
        });
        media.metadata=metadata;
        s.metadata=metadata;
      }
      const state=s.live&&s.audio.state==="running"?"playing":"paused";
      if(media.metadata===s.metadata&&media.playbackState!==state)media.playbackState=state;
    }catch{ /* Partial Media Session support must not interrupt the channel. */ }
  }
  const route=el("route"),devices=navigator.mediaDevices;
  async function outputs(s){
    if(!s||s!==session)return;
    const seq=s.scan=(s.scan||0)+1;
    const canSwitch=typeof s.audio.setSinkId==="function";
    let list=[];
    if(canSwitch){
      try{list=await devices.enumerateDevices();}catch{}
    }
    if(session!==s||seq!==s.scan)return;
    const options=[new Option("Sistema","")];
    const current=s.audio.sinkId||"";
    for(const d of list){
      if(d.kind==="audiooutput"&&d.deviceId&&d.deviceId!=="default"&&d.label)
        options.push(new Option(d.label,d.deviceId));
    }
    if(current&&!options.some(o=>o.value===current))options.push(new Option(s.routeName||"Selezionata",current));
    if(canSwitch&&devices?.selectAudioOutput)options.push(new Option("Scegli…","@pick"));
    route.replaceChildren(...options);
    route.value=current;
    route.disabled=!!s.switching;
    el("route-row").hidden=options.length===1;
    el("routing").hidden=options.length>1;
  }
  route.onchange=async()=>{
    const s=session;
    if(!s?.live||s.switching)return;
    s.switching=route.disabled=true;
    try{
      const picked=route.value==="@pick"?await devices.selectAudioOutput():null;
      if(session!==s)return;
      await s.audio.setSinkId(picked?picked.deviceId:route.value);
      s.routeName=picked?.label;
    }catch(e){
      if(session===s&&e.name!=="AbortError")info("Cambio uscita non riuscito. Controlla le impostazioni audio.");
    }finally{s.switching=false;outputs(s);}
  };
  devices?.addEventListener?.("devicechange",()=>outputs(session));
  const deskButton=$("sup-radio");
  function paint(){
    const s=session,live=!!s?.live,remote=s?.speaker&&!s.transmitting;
    station(s);
    if(s?.desk||deskButton.getAttribute("aria-pressed")==="true"){
      deskButton.setAttribute("aria-pressed",String(!!s));
      deskButton.title=s?"Disattiva ascolto radio":"Ascolta radio";
      deskButton.querySelector("span").textContent=!s?"Ascolta radio":!live?(s.retrying?"Riconnessione…":"Connessione…"):
        s.audio.state!=="running"?"Audio sospeso":remote?"RX · "+titolo(s.speaker):"Radio in ascolto";
      if(s)return;
    }
    if(s)nowPlaying(s);
    const paused=live&&s.audio.state!=="running";
    el("session").hidden=!live&&!s?.retrying;
    el("trial").hidden=!s?.background;
    el("test").disabled=!live||!!s?.held;
    el("resume").hidden=!paused;
    const mode=!s?"off":!live?"link":s.tx?"tx":remote?"rx":"on";
    el("dial").dataset.mode=mode;
    el("mode").textContent=mode.toUpperCase();
    el("state").textContent=!s?"Disconnesso":!live?(s.retrying?"Riconnessione…":"Connessione…"):paused?"Audio sospeso":s.tx?"In trasmissione":remote?(s.speaker===s.name?"Altro dispositivo":titolo(s.speaker)+" parla"):"In ascolto";
    el("hint").textContent=!s?"Entra per ascoltare":!live?"Accesso al canale":remote?"Canale occupato":s.tx?"Rilascia per ascoltare":s.held?"Attendi il segnale":s.track?"Tieni premuto per parlare":"Microfono spento";
    if(s?.scan)el("hint").textContent="Scansione · Solo ascolto";
    talk.disabled=!!s?.scan||!!s?.tuning||!live||paused||!s.track||!!remote||document.hidden;
    talk.setAttribute("aria-pressed",String(!!s?.tx));
    join.dataset.on=String(!!s);
    join.querySelector("span").textContent=live?"Esci dal canale":s?"Annulla":"Entra nel canale";
    mic.hidden=!live;
    mic.disabled=paused||!!s?.pending||!!s?.held;
    mic.setAttribute("aria-pressed",String(!!s?.track));
    mic.querySelector("span").textContent=s?.track?"Spegni microfono":s?.pending?"Attendi…":"Abilita microfono";
    el("people").hidden=!live;
    el("wake-row").hidden=!live||!("wakeLock" in navigator);
    el("ring").disabled=!!s?.calling||!target.value||!!s?.tuning;
    el("call").disabled=!!s?.calling||inviteUntil>Date.now();
    el("count").textContent=(s?.members?.length||0)+" sul canale";
    el("list").replaceChildren(...(s?.members||[]).map(name=>{
      const li=document.createElement("li");
      li.append(sharedAvatarNode(name),titolo(name)+(name===s.name?(s.devices>1?" (tu · "+s.devices+" dispositivi)":" (tu)"):""));
      if(s.speaker===name){const tag=document.createElement("small");tag.textContent="Parla";li.append(tag);}
      return li;
    }));
  }
  function clearMeter(){
    el("vu").value=el("vu2").value=0;
    for(const bar of bars)bar.classList.remove("lit");
  }
  function meter(samples){
    if(!session?.desk&&matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    let peak=0;
    for(const v of samples)peak=Math.max(peak,Math.abs(v));
    const level=Math.round(bars.length*Math.sqrt(peak/32768));
    el("vu").value=el("vu2").value=level;
    bars.forEach((bar,i)=>bar.classList.toggle("lit",i<level));
    clearTimeout(fade);
    fade=setTimeout(clearMeter,160);
  }
  // Key-up, roger and busy signals stay local and follow the radio volume.
  function cue(s,kind,at=s.audio.currentTime){
    const c=s.audio;
    const strength=el("beeps").value/75;
    if(c.state!=="running"||!strength)return at;
    s.tone??=c.createPeriodicWave(new Float32Array(6),new Float32Array([0,1,.09,.19,0,.045]));
    const pulse=(hz,start,duration,level)=>{
      const o=c.createOscillator(),g=c.createGain(),end=start+duration;
      level*=strength;
      o.setPeriodicWave(s.tone);
      o.frequency.value=hz;
      g.gain.setValueAtTime(0,start);
      g.gain.linearRampToValueAtTime(level,start+.003);
      g.gain.setValueAtTime(level*.92,end-.006);
      g.gain.linearRampToValueAtTime(0,end);
      o.connect(g).connect(s.output);
      o.start(start);o.stop(end);
      return end;
    };
    if(kind==="join"){
      pulse(740,at,.035,.045);
      pulse(990,at+.052,.035,.045);
      pulse(1320,at+.104,.047,.045);
      return pulse(1660,at+.19,.078,.05);
    }
    if(kind==="up"||kind==="down"){
      const hz=520+volume*92;
      pulse(hz+(kind==="up"?-170:170),at,.026,.057);
      return pulse(hz,at+.036,.038,.057);
    }
    if(kind==="ready"){
      pulse(1040,at,.034,.048);
      return pulse(1560,at+.046,.046,.048);
    }
    if(kind==="ring"){
      for(let i=0;i<3;i++){pulse(1120,at+i*.25,.09,.055);pulse(1620,at+i*.25+.1,.09,.055);}
      return at+.7;
    }
    if(kind==="roger"){
      const tone=el("roger").value;
      if(tone==="none")return at;
      if(tone==="double"||tone==="fall"){
        pulse(1480,at,.045,.045);
        return pulse(tone==="fall"?840:1480,at+.065,.06,.045);
      }
    }
    if(kind==="busy"){
      pulse(410,at,.10,.055);
      return pulse(410,at+.15,.10,.055);
    }
    return pulse(1260,at,.068,.045);
  }
  function roger(s,at=s.audio.currentTime){
    return staticTail(s,cue(s,"roger",at));
  }
  function staticTail(s,end){
    if(effect.value!=="off"&&s.audio.state==="running"){
      const tail=s.audio.createBufferSource();
      tail.buffer=s.noise;
      tail.connect(s.squelch);
      tail.start(end);
    }
    return end;
  }
  // Receive only. Share one continuous filter chain across 80 ms packets.
  const effect=el("effect");
  const voiceModes=["off","on","drive","digital","vintage"];
  function compression(s){
    s.leveler.ratio.setTargetAtTime(el("compress").checked?4:1,s.audio.currentTime,.01);
    s.makeup.gain.setTargetAtTime(el("compress").checked?1.55:1,s.audio.currentTime,.01);
  }
  try{
    const stored=localStorage.getItem("turni-radio-voice");
    effect.value=voiceModes.includes(stored)?stored:localStorage.getItem("turni-radio-effect")==="off"?"off":"drive";
  }catch{}
  function mixVoice(s,initial=false){
    for(const mode of voiceModes){
      const gain=s.paths[mode].gain,target=Number(mode===effect.value);
      if(initial)gain.value=target;
      else gain.setTargetAtTime(target,s.audio.currentTime,.008);
    }
  }
  effect.onchange=()=>{
    try{localStorage.setItem("turni-radio-voice",effect.value);}catch{}
    if(session)mixVoice(session);
    if(preview)mixVoice(preview);
    if(localTest?.paths)mixVoice(localTest);
  };
  // Follow the speech level so quiet syllables also overdrive the radio.
  // Schedule against the playback clock, not the arrival time of each packet.
  function driveVoice(s,samples,start){
    let energy=0;
    for(const x of samples)energy+=x*x;
    const rms=Math.sqrt(energy/samples.length)/32768;
    const level=Math.max(.012,rms,start-s.lastDrive<.15?s.envelope*.78:0);
    s.envelope=level;s.lastDrive=start;
    const drive=1.65/level;
    s.pre.gain.setTargetAtTime(drive,start,.006);
    s.post.gain.setTargetAtTime(Math.min(.42,level*1.65),start,.006);
    return rms;
  }
  function receiver(s){
    const c=s.audio;
    function filter(type,hz,q){
      const f=c.createBiquadFilter();
      f.type=type;f.frequency.value=hz;f.Q.value=q;
      return f;
    }
    const bassCut=filter("highpass",330,-3);
    const presence=filter("peaking",1850,1.1);
    presence.gain.value=3;
    const trebleCut=filter("lowpass",3300,-3);
    const limiter=c.createWaveShaper();
    limiter.curve=Float32Array.from({length:2049},(_,i)=>.85*Math.tanh(1.65*(i/1024-1)));
    s.voice=c.createGain();
    s.paths=Object.fromEntries(voiceModes.map(mode=>[mode,c.createGain()]));
    s.leveler=c.createDynamicsCompressor();
    s.leveler.threshold.value=-19;
    s.leveler.knee.value=12;
    s.leveler.attack.value=.004;
    s.leveler.release.value=.16;
    s.makeup=c.createGain();
    s.leveler.connect(s.makeup).connect(s.output);
    compression(s);
    const quant=c.createWaveShaper();
    quant.curve=Float32Array.from({length:2049},(_,i)=>Math.round((i/1024-1)*96)/96);
    presence.connect(quant).connect(filter("lowpass",2850,-3)).connect(s.paths.digital);
    limiter.connect(filter("bandpass",1350,1.1)).connect(s.paths.vintage);
    mixVoice(s,true);
    for(const path of Object.values(s.paths))path.connect(s.leveler);
    s.voice.connect(s.paths.off);
    s.voice.connect(bassCut).connect(presence).connect(limiter).connect(trebleCut).connect(s.paths.on);
    // Asymmetric clipping produces both even and odd harmonics.
    const clip=c.createWaveShaper();
    clip.oversample="2x";
    clip.curve=Float32Array.from({length:4097},(_,i)=>{
      const x=i/2048-1;
      return x<0 ? .69*Math.tanh(x*2.9):Math.tanh(x*2.1);
    });
    s.pre=c.createGain();s.post=c.createGain();
    s.pre.gain.value=16;s.post.gain.value=.12;
    presence.connect(s.pre).connect(clip).connect(filter("highpass",370,-3))
      .connect(filter("lowpass",3050,-3)).connect(s.post).connect(s.paths.drive);
    s.noise=c.createBuffer(1,2400,16000);
    const data=s.noise.getChannelData(0);
    for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*.23*Math.min(1,i/52)*(1-i/data.length)**2;
    s.squelch=filter("bandpass",2200,.85);
    s.staticLevel=c.createGain();
    s.staticLevel.gain.value=el("noise").value/100;
    s.squelch.connect(s.staticLevel).connect(s.output);
    // Random offsets avoid repeating the same noise pattern every 80 ms.
    s.hiss=c.createBuffer(1,32000,16000);
    const hiss=s.hiss.getChannelData(0);
    for(let i=0;i<hiss.length;i++)hiss[i]=(Math.random()*2-1)*.044;
  }
  function endReception(s){
    if(s.heard&&s.audio.state==="running"&&s.next>=s.audio.currentTime-.15){
      s.next=roger(s,Math.max(s.next,s.audio.currentTime));
    }
    s.heard=false;
  }
  function play(s,data,voice=true){
    if(data.byteLength!==2560||s.audio.state!=="running")return;
    const c=s.audio,now=c.currentTime,samples=new Int16Array(data);
    if(!s.replay&&s.next>now+.42)return;
    const buf=c.createBuffer(1,samples.length,16000),out=buf.getChannelData(0);
    for(let i=0;i<samples.length;i++)out[i]=samples[i]/32768;
    const node=c.createBufferSource();node.buffer=buf;node.connect(voice?s.voice:s.output);
    if(voice&&s.desk&&!s.heard)cue(s,"rx");
    if(voice)s.heard=true;
    if(!s.next||s.next<now)s.next=now+.10;
    if(voice){
      const rms=driveVoice(s,samples,s.next);
      const sql=Number(el("sql").value);
      const open=!sql||rms>.001*Math.pow(1.55,sql);
      const gate=c.createGain();
      const depth=effect.value==="off"?0:effect.value==="digital"?.15:effect.value==="vintage"?1.3:1;
      const burst=el("crackle").checked&&Math.random()<.09;
      gate.gain.value=open?depth:0;
      if(burst&&open&&depth>0){
        gate.gain.setValueAtTime(depth*2.7,s.next+.015);
        gate.gain.exponentialRampToValueAtTime(Math.max(.001,depth),s.next+.038);
      }
      const hiss=c.createBufferSource();
      hiss.buffer=s.hiss;
      hiss.connect(gate).connect(s.squelch);
      hiss.start(s.next,Math.random()*(s.hiss.duration-buf.duration),buf.duration);
    }
    node.start(s.next);s.next+=buf.duration;
    meter(samples);
  }
  function audioType(s){
    try{
      const api=navigator.audioSession;
      if(!api)return;
      if(s.background&&!s.track&&!s.pending){
        if(!s.previousType)s.previousType=api.type||"auto";
        api.type="playback";
      }else if(s.previousType){
        api.type=s.previousType;
        s.previousType=null;
      }
    }catch{ /* Playback type is optional. */ }
  }
  function resume(s){
    if(session!==s||s.audio.state==="running"||s.audio.state==="closed")return;
    s.audio.resume().catch(()=>{}).finally(()=>{if(session===s)paint();});
  }
  function finishProbe(s,text){
    if(!s.probe)return;
    clearTimeout(s.probeTimer);
    s.probe=0;
    el("test").textContent="Prova a schermo spento";
    el("result").textContent=text;
  }
  function stopMic(s){
    s.micGeneration++;
    if(s.track){s.track.onended=null;s.track.stop();s.track=null;}
    s.source?.disconnect();s.processor?.disconnect();
    if(s.processor)s.processor.port.onmessage=null;
    s.side?.disconnect();s.side=null;
    s.source=s.processor=null;
    audioType(s);
  }
  function release(){
    const s=session;
    if(!s?.held)return;
    s.held=false;
    clearInterval(s.countdown);
    haptic(12);
    if(s.track)s.track.enabled=false;
    s.processor?.port.postMessage(false);
    send(s,"drop");
    if(s.tx&&!document.hidden)roger(s,Math.max(s.readyUntil||0,s.audio.currentTime));
    s.tx=false;
    paint();
  }
  function leave(message=""){
    stopTest();closePreview();
    const s=session;
    session=null;
    clearInterval(s?.countdown);
    el("log").replaceChildren();
    target.replaceChildren();
    channel.value="0";scan.checked=false;
    if(s){
      nowPlaying(s,true);
      clearInterval(s.ping);clearTimeout(s.timeout);clearTimeout(s.retryTimer);
      finishProbe(s,"");
      s.background=false;
      s.audio.onstatechange=null;
      el("background").checked=false;
      el("result").textContent="";
      stopMic(s);s.ws?.close();s.audio.close().catch(()=>{});
      s.wake?.release().catch(()=>{});
    }
    el("wake").checked=false;
    clearTimeout(fade);clearMeter();info(message);paint();
    if(s?.desk&&message){
      deskButton.querySelector("span").textContent="Radio · Riprova";
      deskButton.title=message;
    }
  }
  el("side").onchange=()=>{
    if(session?.side)session.side.gain.setTargetAtTime(el("side").checked?.065:0,session.audio.currentTime,.012);
  };
  async function toggleMic(){
    const s=session;
    if(s?.desk||!s?.live||s.pending||document.hidden)return;
    info("");
    if(s.track){release();stopMic(s);paint();return;}
    const generation=++s.micGeneration;
    s.pending=true;audioType(s);paint();
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
      if(s!==session||document.hidden||s.micGeneration!==generation){stream.getTracks().forEach(t=>t.stop());return;}
      s.track=stream.getAudioTracks()[0];outputs(s);s.track.enabled=false;
      s.track.onended=()=>{if(s===session){release();stopMic(s);info("Microfono disconnesso.");paint();}};
      if(!s.loaded){await s.audio.audioWorklet.addModule(worklet);s.loaded=true;}
      if(s!==session||!s.track||s.micGeneration!==generation||document.hidden)return;
      s.source=s.audio.createMediaStreamSource(stream);
      s.processor=new AudioWorkletNode(s.audio,"radio-mic",{numberOfOutputs:0});
      s.processor.port.onmessage=({data})=>{
        if(s===session&&!document.hidden&&s.tx&&s.held&&s.ws.bufferedAmount<12800){send(s,data);meter(new Int16Array(data));}
      };
      s.source.connect(s.processor);
      s.side=s.audio.createGain();
      s.side.gain.value=el("side").checked?.065:0;
      s.source.connect(s.side).connect(s.output);
    }catch(e){
      stopMic(s);
      if(s===session)info(e.name==="NotAllowedError"?"Consenti l’accesso al microfono per parlare. Puoi continuare ad ascoltare.":"Microfono non disponibile. Puoi continuare ad ascoltare.");
    }finally{s.pending=false;if(s===session){audioType(s);paint();}}
  }
  function receive(s,data){
    if(s!==session)return;
    if(data==="probe"){
      if(!s.probe)return;
      if(!document.hidden||Date.now()-s.probe>135000)return finishProbe(s,"Segnale arrivato in ritardo o con lo schermo acceso.");
      if(s.audio.state!=="running"||!volume)return finishProbe(s,"Segnale ricevuto, ma audio sospeso o volume a zero.");
      // Route the short local test through the same PCM playback queue as speech.
      for(let j=0;j<4;j++){
        const samples=new Int16Array(1280);
        for(let i=0;i<samples.length;i++){
          const n=j*1280+i;
          samples[i]=4500*Math.sin(2*Math.PI*880*n/16000)*Math.min(1,n/100,(5119-n)/100);
        }
        play(s,samples.buffer,false);
      }
      finishProbe(s,"Segnale ricevuto in background. Se hai sentito il bip prima dello sblocco, la prova è riuscita.");
      return;
    }
    if(data==="pong"){
      s.last=Date.now();
      if(s.pingAt){s.rtt=Math.max(0,s.last-s.pingAt);s.pingAt=0;tick(s);}
      return;
    }
    if(data==="tune-busy"){s.tuning=false;channel.value=String(s.ch||0);scan.checked=!!s.scan;paint();return;}
    if(data==="ringing")return info("Chiamata inoltrata.");
    if(data==="offline")return info("Volontario non più collegato.");
    if(data==="cooldown")return info("Attendi 30 secondi fra le chiamate.");
    if(data==="busy"){release();el("dial").dataset.busy="true";
      setTimeout(()=>el("dial").dataset.busy="false",900);cue(s,"busy");info("Canale occupato. Riprova tra poco.");return;}
    if(typeof data!=="string"){
      if(s.audio.state==="running")play(s,data);
      else if(!s.resumeAt||Date.now()-s.resumeAt>3000){s.resumeAt=Date.now();resume(s);}
      return;
    }
    const state=JSON.parse(data);
    if(state.ring){
      if(!s.held)cue(s,"ring");
      s.ringNotice=titolo(state.ring)+" · "+bands[state.ch];
      if(s.mini)station(s);
      haptic([70,80,70]);
      info(titolo(state.ring)+" ti chiama su "+bands[state.ch]+".");
      return;
    }
    clearTimeout(s.timeout);
    if(!s.live){
      if(!s.desk)outputs(s);
      if(!s.retrying&&el("entry").checked&&s.audio.state==="running"){
        if(state.speaker)cue(s,"rx");
        else staticTail(s,cue(s,"join"));
      }
      if(s.background)send(s,"listen");
      if(s.retrying)info("Riconnesso in ascolto. Potresti aver perso parte della conversazione.");
      s.retrying=false;s.attempt=0;
    }
    const rx=state.rx||0;
    if(s.speaker!==state.speaker||rx!==s.rx){
      if(s.speaker&&!s.transmitting)endReception(s);
      logEnd(s);
      if(state.speaker)s.event={name:state.speaker,start:Date.now(),rx};
    }
    s.channels=state.channels;s.rx=rx;
    if(!state.channels&&(s.ch||s.scan)){
      // A reconnect starts with the legacy channel snapshot. Await tune acknowledgement.
      s.tuning=true;
    }
    if(state.channels){
      s.ch=state.ch;s.scan=state.scan;
      if(s.desk||!s.tuning||(state.ch===Number(channel.value)&&state.scan===scan.checked)){
        s.tuning=false;
        if(!s.desk){channel.value=String(s.ch);scan.checked=s.scan;}
      }
    }
    s.live=true;s.members=state.members;s.speaker=state.speaker;
    s.devices=state.devices||1;
    s.transmitting=state.transmitting??(s.speaker===s.name);
    if(s.transmitting){
      if(document.hidden||!s.held||!s.track){send(s,"drop");return;}
      if(!s.tx){
        s.tx=true;s.deadline=Date.now()+45000;
        s.countdown=setInterval(()=>tick(s),250);
        s.readyUntil=cue(s,"ready");s.track.enabled=true;startMic(s.processor);}
    }else if(s.tx||s.speaker)release();
    paint();
  }
  async function api(azione,extra={}){
    const r=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione,...extra})});
    if(r.radioPending)throw Error("La radio è in attesa di attivazione sul server.");
    if(!r.ok)throw Error(r.errore||"Canale non disponibile.");
    return r;
  }
  async function connect(desk=false){
    if(session){leave();return;}
    if(authMode!=="secure"||!authToken||(desk?!supervisore():ospite())||DEMO)return info("Accedi con il tuo profilo di volontario.");
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio||!window.WebSocket)return info("Audio in diretta non supportato su questo dispositivo.");
    closePreview();
    const s=session={audio:new Audio(),token:authToken,attempt:0,micGeneration:0,desk,background:desk};
    el("background").checked=false;
    s.audio.onstatechange=()=>{
      if(s!==session)return;
      if(s.audio.state!=="running"){release();s.next=0;}
      paint();
    };
    s.output=s.audio.createGain();
    s.output.gain.value=desk?1:volume/10;
    s.output.connect(s.audio.destination);
    receiver(s);
    info("");paint();
    try{
      await s.audio.resume();
      if(session!==s)return;
      await openSocket(s);
    }catch{if(session===s)leave("Audio non disponibile. Riprova.");}
  }
  function reconnect(s){
    if(session!==s)return;
    if(!s.background||s.token!==authToken||(!s.desk&&s.attempt>=3)||Date.now()>=s.expires){
      leave("Connessione interrotta. Rientra nel canale.");return;
    }
    logEnd(s);release();stopMic(s);
    if(!s.desk){channel.value=String(s.ch||0);scan.checked=!!s.scan;}
    clearInterval(s.ping);clearTimeout(s.timeout);clearTimeout(s.retryTimer);
    const old=s.ws;s.ws=null;old?.close();
    s.live=false;s.tuning=false;s.heard=false;s.speaker="";s.retrying=true;s.next=0;
    finishProbe(s,"Prova interrotta per perdita di connessione.");
    info("Connessione interrotta. Riprovo in solo ascolto…");paint();
    s.retryTimer=setTimeout(()=>openSocket(s),[1000,4000,10000,30000][Math.min(3,s.attempt++)]);
  }
  function heartbeat(s){
    if(session!==s||!s.ws)return;
    if(s.token!==authToken||Date.now()>=s.expires)return leave("Sessione terminata. Rientra nel canale.");
    if(Date.now()-s.last>(s.background?160000:45000))return reconnect(s);
    s.pingAt=Date.now();send(s,"ping");
  }
  async function openSocket(s){
    if(session!==s)return;
    if(s.token!==authToken||Date.now()>=s.expires)return leave("Sessione terminata. Rientra nel canale.");
    try{
      const r=await api("push_radio_join");
      if(session!==s)return;
      if(!r.ticket||r.name!==localIdentity||s.token!==authToken)return leave("Accesso al canale non riuscito.");
      s.name=r.name;
      s.selective=!!r.selective;
      if(!s.desk)target.replaceChildren(...S.volontari.filter(v=>v.nome!==s.name).map(v=>new Option(titolo(v.nome),v.nome)));
      const ws=s.ws=new WebSocket("wss://misericordia-push.bd7wkb7dgy.workers.dev/radio",["radio-v1",r.ticket]);
      const current=()=>session===s&&s.ws===ws;
      ws.binaryType="arraybuffer";
      s.timeout=setTimeout(()=>{if(current())reconnect(s);},12000);
      ws.onopen=()=>{
        if(!current())return;
        s.last=Date.now();
        send(s,"tune:"+(s.ch||0)+":"+Number(s.desk||!!s.scan));
        s.pingAt=s.last;send(s,"ping");
        if(!s.desk)s.expires??=s.last+1800000;
        s.ping=setInterval(()=>heartbeat(s),20000);
      };
      ws.onmessage=e=>{if(current())receive(s,e.data);};
      ws.onclose=()=>{
        if(!current())return;
        if(s.live||s.retrying)reconnect(s);
        else leave("Canale non raggiungibile. Verifica la rete e il limite di 3 connessioni per profilo.");
      };
    }catch(e){
      if(session!==s)return;
      if(s.retrying)reconnect(s);
      else leave(e.message?.startsWith("La radio è")?e.message:"Accesso al canale non riuscito. Riprova tra poco.");
    }
  }
  function take(){
    const s=session;
    if(s?.desk||!s?.track||talk.disabled||s.held||document.hidden)return;
    haptic(22);info("");s.audio.resume().catch(()=>release());s.held=true;send(s,"take");paint();
  }
  talk.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||talk.disabled)return;
    e.preventDefault();talk.setPointerCapture(e.pointerId);take();
  };
  talk.onpointerup=talk.onpointercancel=talk.onlostpointercapture=release;
  talk.oncontextmenu=e=>e.preventDefault();
  talk.onkeydown=e=>{if([" ","Enter"].includes(e.key)){e.preventDefault();if(!e.repeat)take();}};
  talk.onkeyup=e=>{if([" ","Enter"].includes(e.key))release();};
  talk.onblur=release;
  window.addEventListener("blur",release);
  window.addEventListener("pagehide",()=>{closePreview();leave();});
  el("resume").onclick=()=>{if(session)resume(session);};
  el("background").onchange=()=>{
    const s=session;
    if(!s)return;
    s.background=el("background").checked;
    if(!s.background){
      if(s.retrying)return leave();
      finishProbe(s,"");el("result").textContent="";
    }
    send(s,s.background?"listen":"foreground");
    audioType(s);resume(s);paint();
    if(s.background)el("trial").scrollIntoView({block:"nearest"});
  };
  el("test").onclick=()=>{
    const s=session;
    if(!s?.live||!s.background)return;
    if(s.probe){send(s,"cancel-probe");finishProbe(s,"Prova annullata.");return;}
    if(!volume){el("result").textContent="Alza il volume della radio prima della prova.";return;}
    resume(s);
    s.probe=Date.now();
    send(s,"probe");
    el("test").textContent="Annulla prova";
    el("result").textContent="Blocca ora il telefono. Attendi due minuti per il bip privato, poi sblocca.";
    el("result").scrollIntoView({block:"nearest"});
    s.probeTimer=setTimeout(()=>finishProbe(s,"Nessun segnale ricevuto in tempo. Il sistema potrebbe aver sospeso la radio."),135000);
  };
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){stopTest();closePreview();}
    const s=session;
    if(!s)return;
    if(document.hidden){
      if(!s.background)return leave("Radio disconnessa in background. Rientra per ascoltare.");
      release();stopMic(s);resume(s);
      if(s.live)heartbeat(s);
    }else if(s.background){
      if(s.live)heartbeat(s);
      resume(s);
    }
    if(s===session)paint();
  });
  new MutationObserver(()=>{
    if(!$("push-panel").classList.contains("aperta")){
      stopTest();closePreview();
      if(session&&!session.desk&&!session.mini)leave();
    }
  }).observe($("push-panel"),{attributes:true,attributeFilter:["class"]});
  deskButton.onclick=()=>connect(true);
  join.onclick=()=>connect();mic.onclick=toggleMic;
  el("wake").onchange=async()=>{
    const s=session;
    if(!s?.live)return;
    if(!el("wake").checked){await s.wake?.release();return;}
    try{
      const wake=await navigator.wakeLock.request("screen");
      if(session!==s||!el("wake").checked){await wake.release();return;}
      s.wake=wake;
      wake.onrelease=()=>{if(session===s&&s.wake===wake)el("wake").checked=false;};
    }catch{if(session===s){el("wake").checked=false;info("Il dispositivo non consente di mantenere lo schermo acceso.");}}
  };
  el("call").onclick=async()=>{
    const s=session;
    if(s?.desk||!s?.live||s.calling||Date.now()<inviteUntil)return;
    if(!await nativeConfirm("Inviare una notifica ai volontari fuori dal canale?",{title:"Invita via push",ok:"Invia"})||session!==s)return;
    s.calling=true;paint();info("Invio in corso…");
    try{
      const r=await api("push_radio_call",{online:s.channels?.[s.ch]?.members||s.members,channel:s.ch||0});
      inviteUntil=Date.now()+120000;clearTimeout(inviteTimer);inviteTimer=setTimeout(paint,120010);
      if(session===s)info(r.accepted?"Invito inviato a "+r.accepted+(r.accepted===1?" dispositivo.":" dispositivi."):"Nessun dispositivo raggiunto.");
    }catch(e){if(session===s)info(e.message);}
    finally{s.calling=false;if(session===s)paint();}
  };
  $("comms-radio").onclick=()=>show(true);
  $("comms-push").onclick=()=>show(false);
  function openInvite(){
    if(!S.pronto||!authToken||ospite()||supervisore()||senzaIdentita())return false;
    if($("push-panel").classList.contains("aperta")&&pushReminder){
      pushReminder=false;$("push-panel").dataset.reminder="0";
      $("push-title").textContent="Comunicazioni";$("comms-tabs").hidden=false;
      $("push-close").textContent="Chiudi";
    }
    apriPush();show(true);return true;
  }
  navigator.serviceWorker?.addEventListener("message",e=>{if(e.data?.type==="open-radio")openInvite();});
  if(location.hash==="#radio"){
    const until=Date.now()+30000;
    const timer=setInterval(()=>{
      if(Date.now()>until||location.hash!=="#radio"){clearInterval(timer);return;}
      if(openInvite()){clearInterval(timer);history.replaceState(null,"",location.pathname+location.search);}
    },300);
  }
  return {leave,close(){if(!session?.mini&&!session?.desk)leave();},reset(reminder){$("comms-tabs").hidden=reminder||supervisore();show(false);}};
})();
