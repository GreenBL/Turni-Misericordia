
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

