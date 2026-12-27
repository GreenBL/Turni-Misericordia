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

