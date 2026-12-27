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
  return "hsl(" + h + " 52% 40%)";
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
    (a.titolo ? '<h3 class="av-titolo">' + esc(a.titolo) + "</h3>" : "") +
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

