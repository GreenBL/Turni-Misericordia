"use strict";
// Formato leggibile e ripetibile per trascrizioni da un registro cartaceo.
function registroParse(text){
  if(text.length>500000)throw Error("JSON troppo grande.");
  const j=JSON.parse(text),types=["Servizio","Riposo","Festivo","Permesso","Malattia","Formazione"];
  if(!j||typeof j.volontario!=="string"||!Array.isArray(j.giornate)||!j.giornate.length||j.giornate.length>366)throw Error("Indica volontario e giornate (1–366).");
  const minutes=(v,end=false)=>{
    if(typeof v!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)&&!(end&&v==="24:00"))throw Error("Usa orari HH:MM.");
    const [h,m]=v.split(":").map(Number);return h*60+m;
  };
  const seen=new Set();
  const entries=j.giornate.map(g=>{
    const date=g?.data;
    if(typeof date!=="string"||!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||seen.has(date))throw Error("Data non valida o duplicata: "+String(date));
    seen.add(date);
    if(!types.includes(g.tipo)||!Array.isArray(g.intervalli)||g.intervalli.length>24||(["Servizio","Formazione"].includes(g.tipo)!==(g.intervalli.length>0)))throw Error(date+": tipo o intervalli non validi.");
    let end=0;
    const slots=g.intervalli.map(s=>{
      if(!Array.isArray(s)||s.length!==2)throw Error(date+": ogni intervallo contiene entrata e uscita.");
      const a=minutes(s[0]),b=minutes(s[1],true);
      if(a<end||b<=a)throw Error(date+": intervalli sovrapposti, non ordinati o incompleti.");
      end=b;return [a,b];
    });
    const note=g.note??"";if(typeof note!=="string"||note.length>300)throw Error(date+": nota non valida.");
    const signed=g.oreFirmate==null?null:minutes(g.oreFirmate,true);
    return {date,value:{type:g.tipo,slots,note,signed}};
  });
  return {nome:j.volontario.trim().toUpperCase(),entries:entries.sort((a,b)=>a.date.localeCompare(b.date))};
}
// Il modulo rapido produce esattamente lo stesso payload dell'import JSON.
function registroManualEntry(nome,date,type,slots,signed,note,rev=0){
  const intervalli=["Servizio","Formazione"].includes(type)?slots.map(([a,b])=>[a,b==="00:00"?"24:00":b]):[];
  const result=registroParse(JSON.stringify({volontario:nome,giornate:[{data:date,tipo:type,intervalli,oreFirmate:signed.trim()||null,note}]}));
  return {...result.entries[0],rev};
}
// Regolarità del registro cartaceo: solo giornate trascorse e ore firmate.
const REGISTRO_INIZIO="2026-09-18";
function registroOffset(date,n){return new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);}
function registroPeriodo(today){
  const first=today.slice(0,7)+"-01";
  const previous=registroOffset(first,-1).slice(0,7)+"-01";
  return previous<REGISTRO_INIZIO?REGISTRO_INIZIO:previous;
}
function registroWeek(date){return registroOffset(date,-((new Date(date).getUTCDay()+6)%7));}
function registroRegolarita(days,start,today){
  const entries={},weeks={};let missing=0,unsigned=0,daily=0,weekly=0,checked=0;
  for(let date=start;date<today;date=registroOffset(date,1)){
    const v=days[date]?.value,work=v&&["Servizio","Formazione"].includes(v.type);
    const signed=Number.isInteger(v?.signed)&&v.signed>=0?v.signed:null;
    const week=weeks[registroWeek(date)]??={minutes:0,missing:0,unsigned:0,daily:0,over:false};
    let issue="";
    if(!v){issue="missing";missing++;week.missing++;}
    else if(work&&signed===null){issue="unsigned";unsigned++;week.unsigned++;}
    else if(signed!==null&&(signed>300||(work||signed>0)&&signed<180)){
      issue=signed>300?"high":"low";daily++;week.daily++;
    }
    week.minutes+=signed??0;
    entries[date]={issue,signed};checked++;
  }
  for(const w of Object.values(weeks)){w.over=w.minutes>1500;if(w.over)weekly++;}
  const status=daily||weekly?"irregular":missing||unsigned?"pending":checked?"regular":"empty";
  return {entries,weeks,missing,unsigned,daily,weekly,checked,status};
}
window.registroOpen=(()=>{
  const modal=$("prof-reg-view"),item=$("ut-reg-item"),profile=$("profile-panel");
  const allowed=()=>recoveryAllowed()&&roleAdmin();
  let state=null,epoch=0,direct=false,busy=false,preview=null;
  const time=n=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
  const fmt=n=>Math.floor(n/60)+" h"+(n%60?" "+n%60+" min":"");
  const duration=v=>(v?.slots||[]).reduce((n,[a,b])=>n+(b==null?0:b-a),0);
  const monthLabel=k=>new Date(k.slice(0,7)+"-01T12:00Z").toLocaleDateString("it-IT",{month:"long",year:"numeric",timeZone:"UTC"});
  const dateLabel=k=>new Date(k+"T12:00Z").toLocaleDateString("it-IT",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"});
  const monthNow=()=>giornoRoma().slice(0,7);
  const visible=()=>allowed()&&profMemberPage==="register"&&profile.classList.contains("aperta");
  const api=async d=>{const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(d)});if(!j.ok)throw Error(j.errore||"Operazione non riuscita.");return j;};
  const get=id=>modal.querySelector("#"+id);
  const msg=(s,error=false)=>{const el=get("rg-status");if(el){el.textContent=s;el.dataset.error=String(error);}};
  const example=()=>JSON.stringify({volontario:state?.nome||localIdentity,giornate:[{data:giornoRoma(),tipo:"Servizio",intervalli:[["09:00","13:00"]],oreFirmate:"04:00",note:""}]},null,2);
  function shell(){
    modal.innerHTML='<section class="prof-member-card rg-filter"><label>Volontario<select id="rg-person"></select></label><label>Mese<input id="rg-month" type="month"></label></section>'+
       '<section class="prof-member-card rg-regularity" id="rg-regularity" aria-live="polite"></section>'+
      '<section class="prof-member-card rg-summary"><div><small>Ore registrate</small><strong id="rg-total">—</strong></div><div><small>Ore firmate</small><strong id="rg-signed">—</strong></div><div><small>Giornate</small><strong id="rg-count">—</strong></div></section>'+
      '<section class="prof-member-card rg-archive"><div class="rg-head"><h3>Riepilogo mensile</h3><div class="rg-actions"><button type="button" id="rg-print">Stampa</button><button type="button" id="rg-toggle-import" aria-expanded="false" aria-controls="rg-import">Importa JSON</button></div></div><div id="rg-list"></div></section>'+
      '<section class="prof-member-card rg-import" id="rg-import" hidden><div class="rg-head"><h3>Importa registro cartaceo</h3><button type="button" id="rg-close-import" aria-label="Chiudi import">Chiudi</button></div>'+
      '<div class="rg-actions"><button type="button" id="rg-example">Esempio JSON</button><label class="rg-file">Scegli file<input id="rg-file" type="file" accept=".json,application/json"></label></div>'+
      '<label>JSON<textarea id="rg-json" rows="8" spellcheck="false" autocomplete="off" placeholder="Incolla qui il JSON"></textarea></label><button type="button" id="rg-preview" class="rg-primary">Verifica import</button>'+
      '<div id="rg-preview-list" hidden></div><label id="rg-overwrite-wrap" class="rg-check" hidden><input id="rg-overwrite" type="checkbox"> Sostituisci le giornate già registrate</label><button type="button" id="rg-submit" class="rg-primary" hidden>Conferma import</button></section>'+
      '<p id="rg-status" role="status" aria-live="polite"></p>'+
      '<div class="rg-fab-wrap"><button type="button" class="rg-primary rg-fab" id="rg-add" aria-haspopup="dialog"><span aria-hidden="true">+</span> Giornata</button></div>'+
      '<dialog id="rg-manual" aria-labelledby="rg-manual-title"><form id="rg-manual-form"><header><div><h3 id="rg-manual-title">Aggiungi giornata</h3><small id="rg-manual-person"></small></div><button id="rg-manual-close" type="button" aria-label="Chiudi">×</button></header>'+
      '<div class="rg-manual-grid"><label>Data<input id="rg-manual-date" type="date" required></label><label>Tipo<select id="rg-manual-type"><option>Servizio</option><option>Formazione</option><option>Riposo</option><option>Festivo</option><option>Permesso</option><option>Malattia</option></select></label></div>'+
      '<div id="rg-manual-work"><div id="rg-manual-slots"></div><button type="button" id="rg-manual-more">+ Intervallo</button></div>'+
      '<label>Ore firmate (HH:MM)<input id="rg-manual-signed" type="text" placeholder="04:00" maxlength="5" autocomplete="off"></label>'+
      '<label>Note (facoltative)<textarea id="rg-manual-note" rows="2" maxlength="300"></textarea></label>'+
      '<p id="rg-manual-msg" role="alert"></p><button id="rg-manual-save" class="rg-primary" type="submit">Salva giornata</button></form></dialog>';
    get("rg-month").value=monthNow();
    get("rg-add").onclick=()=>openManual();
    get("rg-add").disabled=true;
    get("rg-person").onchange=()=>{const nome=get("rg-person").value;resetPreview();get("rg-json").value="";load(nome);};
    get("rg-month").onchange=renderArchive;
    get("rg-toggle-import").onclick=()=>toggleImport(true);
    get("rg-print").onclick=()=>{
      if(!state||busy)return;
      const copy=profMake("section","rg-print");copy.id="register-print";
      copy.append(profMake("h1","","Registro personale · "+titolo(state.nome)+" · "+get("rg-month").value),get("rg-list").cloneNode(true));
      document.body.append(copy);try{window.print();}finally{copy.remove();}
    };
    get("rg-close-import").onclick=()=>toggleImport(false);
    get("rg-example").onclick=()=>{get("rg-json").value=example();resetPreview();get("rg-json").focus();};
    get("rg-file").onchange=async e=>{const f=e.target.files[0];if(!f)return;if(f.size>500000){msg("File troppo grande.",true);return;}const id=epoch;try{const text=await f.text();if(id===epoch&&visible()){get("rg-json").value=text;resetPreview();msg("");}}catch{msg("File non leggibile.",true);}finally{e.target.value="";}};
    get("rg-json").oninput=resetPreview;
    get("rg-preview").onclick=validate;
    get("rg-overwrite").onchange=()=>{get("rg-submit").disabled=!!preview?.replaced&&!get("rg-overwrite").checked;};
    get("rg-submit").onclick=submit;
  }
  function toggleImport(open){
    if(busy)return;
    get("rg-import").hidden=!open;get("rg-toggle-import").setAttribute("aria-expanded",String(open));
    (open?get("rg-json"):get("rg-toggle-import")).focus({preventScroll:true});
    if(open)get("rg-import").scrollIntoView({block:"start",behavior:"instant"});
  }
  function resetPreview(){
    preview=null;get("rg-preview-list").hidden=true;get("rg-preview-list").replaceChildren();get("rg-overwrite-wrap").hidden=true;get("rg-overwrite").checked=false;get("rg-submit").hidden=true;
  }
  function controls(disabled){
    for(const id of ["rg-person","rg-month","rg-add","rg-print","rg-example","rg-file","rg-json","rg-preview","rg-close-import","rg-toggle-import","rg-submit","rg-overwrite"])get(id).disabled=disabled;
  }
  const issueText={missing:"Giornata mancante",unsigned:"Ore firmate mancanti",low:"Meno di 3 h",high:"Oltre 5 h"};
  const statusText={regular:"Regolare",pending:"Da completare",irregular:"Non regolare",empty:"Nessun giorno da verificare"};
  function renderArchive(){
    if(!state)return;
    const month=get("rg-month").value||monthNow(),today=giornoRoma(),periodStart=registroPeriodo(today),check=registroRegolarita(state.days,periodStart,today);
    const card=get("rg-regularity");card.replaceChildren();card.dataset.state=check.status;
    const head=profMake("div","rg-head");
    head.append(profMake("h3","","Regolarità"),profMake("span","rg-status-pill",statusText[check.status]));
    const stats=profMake("div","rg-check-stats");
    for(const [n,label] of [[check.missing,"Giorni mancanti"],[check.unsigned,"Firme mancanti"],[check.daily,"Giorni fuori limite"],[check.weekly,"Settimane oltre 25 h"]]){
      const cell=profMake("div","");cell.append(profMake("strong","",String(n)),profMake("small","",label));stats.append(cell);
    }
    const range=profMake("small","rg-period","Dal "+dataIT(periodStart)+" a ieri · "+check.checked+" giornate");
    card.append(head,range,stats,profMake("small","","3–5 h per giornata di servizio o formazione · max 25 h settimanali (lun–dom)."));
    const first=Object.keys(check.entries).find(date=>check.entries[date].issue||check.weeks[registroWeek(date)].over);
    if(first){
      const jump=profMake("button","rg-issue-jump","Vai alla prima anomalia");jump.type="button";jump.onclick=()=>{get("rg-month").value=first.slice(0,7);renderArchive();const target=get("rg-list").querySelector('[data-date="'+first+'"]');if(target){target.focus({preventScroll:true});target.scrollIntoView({block:"center"});}};card.append(jump);
    }
    const days=Object.entries(state.days).filter(([k,d])=>k.startsWith(month)&&d.value).sort(([a],[b])=>a.localeCompare(b));
    get("rg-total").textContent=fmt(days.reduce((n,[,d])=>n+duration(d.value),0));
    const signed=days.filter(([,d])=>d.value.signed!=null);
    get("rg-signed").textContent=signed.length?fmt(signed.reduce((n,[,d])=>n+d.value.signed,0)):"—";
    get("rg-count").textContent=days.length;
    const dates=[...new Set([...days.map(([k])=>k),...Object.keys(check.entries).filter(k=>k.startsWith(month))])].sort();
    const list=get("rg-list");list.replaceChildren();
    if(!dates.length){list.append(profMake("p","rg-empty","Nessuna giornata da mostrare."));return;}
    const currentPeriod=month>=periodStart.slice(0,7)&&month<=today.slice(0,7);
    if(!currentPeriod&&month<periodStart.slice(0,7))list.append(profMake("p","rg-history","Storico · "+monthLabel(month)));
    let lastWeek="",group=null;
    for(const date of dates){
      const v=state.days[date]?.value,entry=check.entries[date],start=registroWeek(date);
      if(start!==lastWeek){
        const w=currentPeriod?check.weeks[start]:null,end=registroOffset(start,6);
        group=profMake("section","rg-week");
        const heading=profMake("div","rg-week-label"),left=profMake("div","rg-week-main");
        const title=profMake("h4","",dateLabel(start)+" – "+dateLabel(end));left.append(title);
        if(w){
          const status=w.over||w.daily?"irregular":w.missing||w.unsigned?"pending":"regular";
          left.append(profMake("small","rg-week-status",w.over?"Oltre 25 h":w.daily?"Giornate fuori limite":w.missing||w.unsigned?"Da completare":end>=today||start<periodStart?"Regolare finora":"Regolare"));
          heading.dataset.state=status;
        }
        heading.append(left);
        if(w){
          const hours=profMake("div","rg-week-hours");hours.append(profMake("strong","",fmt(w.minutes)),profMake("small","","/ 25 h firmate"));
          heading.append(hours);
        }
        group.append(heading);
        if(w){
          const meter=profMake("progress","rg-week-meter");meter.max=1500;meter.value=Math.min(w.minutes,1500);meter.setAttribute("aria-label","Ore firmate nella settimana");meter.setAttribute("aria-valuetext",fmt(w.minutes)+" su 25 h");meter.dataset.over=String(w.over);group.append(meter);
          if(start<periodStart)group.append(profMake("small","rg-week-partial","Conteggio dal "+dataIT(periodStart)));
        }
        list.append(group);lastWeek=start;
      }
      const row=profMake("button","rg-row");row.type="button";
      row.dataset.date=date;
      if(date===today)row.setAttribute("aria-current","date");
      const tile=profMake("span","rg-date-tile"),weekday=new Date(date+"T12:00Z").toLocaleDateString("it-IT",{weekday:"short",timeZone:"UTC"});
      tile.append(profMake("small","",weekday.replace(".","")),profMake("strong","",String(Number(date.slice(-2)))));
      const left=profMake("span","rg-row-main"),right=profMake("span","rg-row-end");
      left.append(profMake("strong","",v?.type||"Da registrare"));
      if(v?.slots.length)left.append(profMake("small","rg-intervals",v.slots.map(([a,b])=>time(a)+" – "+(b==null?"…":time(b))).join(" · ")));
      if(v?.note)left.append(profMake("small","",v.note));
      const issue=entry?.issue;
      if(issue){
        row.dataset.state=issue==="missing"||issue==="unsigned"?"pending":"irregular";
        if(issue!=="missing")left.append(profMake("small","rg-day-status",issueText[issue]));
      }else if(date>=today&&currentPeriod)left.append(profMake("small","",date===today?"Oggi · non verificata":"Non verificata"));
      row.append(tile,left);
      if(v?.signed!=null){right.append(profMake("strong","",fmt(v.signed)),profMake("small","","Firmate"));row.append(right);}
      const arrow=profMake("span","rg-row-chevron",v?"›":"+");arrow.setAttribute("aria-hidden","true");row.append(arrow);
      row.onclick=()=>openManual(date);
      group.append(row);
    }
  }
  function openManual(date){
    if(!state||busy||!visible())return;
    const dialog=get("rg-manual"),form=get("rg-manual-form"),dateInput=get("rg-manual-date"),type=get("rg-manual-type"),
      slots=get("rg-manual-slots"),signed=get("rg-manual-signed"),note=get("rg-manual-note"),work=get("rg-manual-work"),alert=get("rg-manual-msg"),save=get("rg-manual-save");
    if(dialog.open)return;
    const today=giornoRoma(),month=get("rg-month").value||monthNow();
    const missing=Object.keys(registroRegolarita(state.days,registroPeriodo(today),today).entries).filter(d=>d.startsWith(month)&&!state.days[d]?.value);
    dateInput.value=date||missing.at(-1)||(month===monthNow()?today:month+"-01");
    dateInput.max=date&&date>today?date:today;
    get("rg-manual-person").textContent=titolo(state.nome);
    const addSlot=(a="",b="")=>{
      const row=profMake("div","rg-manual-slot");
      row.innerHTML='<label>Entrata<input type="time" step="60" required></label><label>Uscita<input type="time" step="60" required></label><button type="button" aria-label="Rimuovi intervallo">×</button>';
      const inputs=row.querySelectorAll("input");inputs[0].value=a;inputs[1].value=b==="24:00"?"00:00":b;
      row.querySelector("button").onclick=()=>{row.remove();if(!slots.childElementCount)addSlot();};
      slots.append(row);
    };
    const syncType=()=>{
      const active=["Servizio","Formazione"].includes(type.value);
      work.hidden=!active;slots.querySelectorAll("input").forEach(el=>{el.disabled=!active;});
      if(active&&!slots.childElementCount)addSlot();
    };
    const populate=()=>{
      const v=state.days[dateInput.value]?.value;
      get("rg-manual-title").textContent=v?"Modifica giornata":"Aggiungi giornata";
      save.textContent=v?"Salva modifiche":"Salva giornata";
      type.value=v?.type||"Servizio";signed.value=v?.signed==null?"":time(v.signed);note.value=v?.note||"";
      slots.replaceChildren();if(v?.slots.length)for(const [a,b] of v.slots)addSlot(time(a),time(b));else addSlot();
      alert.textContent="";syncType();
    };
    dateInput.onchange=populate;type.onchange=syncType;
    get("rg-manual-more").onclick=()=>{if(slots.childElementCount<24)addSlot();else alert.textContent="Massimo 24 intervalli.";};
    get("rg-manual-close").onclick=()=>{if(!busy)dialog.close();};
    dialog.oncancel=e=>{if(busy)e.preventDefault();};
    form.onsubmit=async e=>{
      e.preventDefault();if(busy||!visible())return;
      const day=dateInput.value,prev=state.days[day],name=state.nome;
      let entry;
      try{
        const intervals=Array.from(slots.children,row=>Array.from(row.querySelectorAll("input"),el=>el.value));
        entry=registroManualEntry(name,day,type.value,intervals,signed.value,note.value,prev?.rev||0);
      }catch(err){alert.textContent=err.message;return;}
      if(prev?.value&&!same(prev.value,entry.value)&&!confirm("Sostituire la giornata del "+dataIT(day)+"?"))return;
      const id=epoch;busy=true;controls(true);form.querySelectorAll("button,input,select,textarea").forEach(el=>el.disabled=true);alert.textContent="Salvataggio…";
      try{
        const j=await api({azione:"registro_import",nome:name,entries:[entry],overwrite:!!prev?.value});
        if(id!==epoch||!visible())return;
        state=j;renderPeople();get("rg-month").value=day.slice(0,7);renderArchive();resetPreview();dialog.close();msg("Giornata salvata.");
        const target=get("rg-list").querySelector('[data-date="'+day+'"]');if(target){target.focus({preventScroll:true});target.scrollIntoView({block:"center"});}
      }catch(err){if(id===epoch&&visible())alert.textContent=err.message+" Ricarica il registro in caso di conflitto.";}
      finally{if(id===epoch&&visible()){busy=false;controls(false);form.querySelectorAll("button,input,select,textarea").forEach(el=>el.disabled=false);syncType();}}
    };
    populate();dialog.showModal();
  }
  function renderPeople(){
    if(!state)return;
    const today=giornoRoma(),statuses=state.regolarita?.today===today?state.regolarita.states:null;
    const select=get("rg-person");
    select.replaceChildren(...state.volontari.map(n=>{
      const status=n===state.nome?registroRegolarita(state.days,registroPeriodo(today),today).status:statuses?.[n];
      const name=titolo(n);
      const label=status==="irregular"?"🔴 "+name+" · Irregolare":status==="pending"?"🟠 "+name+" · Incompleto":status==="regular"||status==="empty"?name:name+" · Stato non disponibile";
      return new Option(label,n);
    }));
    select.value=state.nome;
  }
  async function load(nome){
    const id=++epoch;busy=true;state=null;controls(true);msg("Caricamento registro…");get("rg-list").replaceChildren();get("rg-regularity").replaceChildren();delete get("rg-regularity").dataset.state;
    for(const k of ["rg-total","rg-signed","rg-count"])get(k).textContent="—";
    try{
      const j=await api({azione:"registro_read",nome});if(id!==epoch||!visible())return;
      if(j.nome!==nome||!Array.isArray(j.volontari)||!j.days)throw Error("Risposta registro non valida.");
      state=j;renderPeople();renderArchive();msg("");
    }catch(e){if(id===epoch&&visible()){msg(e.message,true);const b=profMake("button","rg-retry","Riprova");b.onclick=()=>load(nome);get("rg-list").append(b);}}
    finally{if(id===epoch){busy=false;if(visible()){controls(false);if(!state){get("rg-preview").disabled=true;get("rg-toggle-import").disabled=true;get("rg-add").disabled=true;}}}}
  }
  const same=(a,b)=>!!a&&a.type===b.type&&a.note===b.note&&a.signed===b.signed&&JSON.stringify(a.slots)===JSON.stringify(b.slots);
  function validate(){
    resetPreview();msg("");if(!state||busy||!visible())return;
    try{
      const j=registroParse(get("rg-json").value);if(j.nome!==state.nome)throw Error("Il volontario nel JSON non coincide con quello selezionato.");
      const entries=j.entries.map(e=>({...e,rev:state.days[e.date]?.rev||0}));
      let replaced=0,unchanged=0;
      const list=get("rg-preview-list");
      for(const e of entries){
        const prev=state.days[e.date]?.value,eq=same(prev,e.value);
        if(eq)unchanged++;else if(prev)replaced++;
        const row=profMake("div","rg-preview-row");const a=profMake("span","rg-row-main");
        a.append(profMake("strong","",dateLabel(e.date)),profMake("small","",e.value.type+" · "+e.value.slots.map(([s,t])=>time(s)+"–"+time(t)).join(", ")));
        if(prev&&!eq)a.append(profMake("small","","Prima: "+prev.type+" · "+prev.slots.map(([s,t])=>time(s)+"–"+(t==null?"…":time(t))).join(", ")));
        row.append(a,profMake("span","rg-tag",eq?"Invariata":prev?"Sostituzione":"Nuova"));list.append(row);
      }
      list.prepend(profMake("p","rg-preview-summary",entries.length+" giornate · "+(entries.length-replaced-unchanged)+" nuove · "+replaced+" da sostituire · "+unchanged+" invariate"));
      preview={nome:j.nome,entries,replaced};list.hidden=false;get("rg-overwrite-wrap").hidden=!replaced;
      get("rg-submit").hidden=false;get("rg-submit").disabled=!!replaced;msg("Anteprima pronta.");
    }catch(e){msg(e.message,true);}
  }
  async function submit(){
    if(!preview||busy||!visible()||preview.replaced&&!get("rg-overwrite").checked)return;
    const id=epoch, payload=preview;busy=true;controls(true);msg("Importazione…");
    try{
      const j=await api({azione:"registro_import",nome:payload.nome,entries:payload.entries,overwrite:get("rg-overwrite").checked});
      if(id!==epoch||!visible())return;state=j;renderPeople();get("rg-month").value=payload.entries[0].date.slice(0,7);renderArchive();get("rg-json").value="";resetPreview();msg(j.imported+" giornate importate · "+j.unchanged+" invariate.");get("rg-import").hidden=true;get("rg-toggle-import").setAttribute("aria-expanded","false");
    }catch(e){if(id===epoch&&visible()){msg(e.message+" Ricarica il registro prima di riprovare.",true);resetPreview();const b=profMake("button","rg-retry","Ricarica registro");b.onclick=()=>load(payload.nome);get("rg-list").prepend(b);}}
    finally{if(id===epoch){busy=false;if(visible())controls(false);}}
  }
  function open(){if(!allowed()||profileClosing)return;if(profile.classList.contains("aperta"))open.enter(false);else apriProfilo("register");}
  open.enter=fromMenu=>{if(!allowed())return;direct=fromMenu;if(!direct)profileRemember();profMemberPage="register";profile.classList.add("prof-subview");$("profile-title").textContent="Registro personale";profBookingVisibility();shell();load(localIdentity);if(!direct)profileArrive(false);};
  open.back=()=>{if(busy)return;if(get("rg-json")?.value.trim()&&!confirm("Chiudere senza importare il JSON?"))return;clear();if(direct)chiudiProfilo();else{profMemberPage="home";profMenuOpen();profileArrive(true);}};
  function clear(){epoch++;busy=false;state=null;preview=null;if(get("rg-manual")?.open)get("rg-manual").close();modal.replaceChildren();}
  function watch(){item.hidden=!allowed();if(!allowed()&&profMemberPage==="register"){clear();if(profile.classList.contains("aperta"))chiudiProfilo();}else if(!profile.classList.contains("aperta")&&(state||busy||modal.childElementCount))clear();}
  $("ut-reg").onclick=open;
  new MutationObserver(watch).observe(document.documentElement,{attributes:true,attributeFilter:["data-role","data-auth","data-identity"]});
  new MutationObserver(watch).observe(profile,{attributes:true,attributeFilter:["class"]});
  new MutationObserver(watch).observe($("tenda"),{attributes:true,attributeFilter:["class"]});watch();
  return open;
})();

// Il menu del giorno mantiene la modifica dell'orario del turno per i volontari.
(()=>{
  const sheet=$("giorno-menu"),mine=$("gd-mine"),times=$("gd-times");
  function paint(){
    const g=giornoMenu;
    const keys=g&&sheet.classList.contains("aperta")&&S.pronto&&g.settimana===S.settimana&&recoveryAllowed()&&!availabilityHoliday(g.settimana,g.d)?["M","P"].map(t=>g.d+"-"+t).filter(k=>S.slot[k]?.includes(localIdentity)):[];
    if(g&&sheet.classList.contains("aperta")){
      const date=spostaData(g.settimana,g.d),title=new Date(date+"T12:00Z").toLocaleDateString("it-IT",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"});
      $("giorno-menu-title").textContent=title[0].toUpperCase()+title.slice(1);
      const status=$("gd-status");
      const assigned=["M","P"].filter(t=>S.slot[g.d+"-"+t]?.includes(localIdentity));
      status.hidden=keys.length>0||g.settimana!==S.settimana;
      status.textContent=availabilityHoliday(g.settimana,g.d)?"Giorno festivo":
        availabilityAbsences(g.settimana,g.d)[localIdentity]?"Assenza registrata":
        assigned.length?"In turno · "+assigned.map(t=>t==="M"?"Mattina":"Pomeriggio").join(" e "):"Non sei in turno";
    }
    mine.hidden=!keys.length;
    const markup=keys.map(key=>{
      const label=key.endsWith("M")?"Mattina":"Pomeriggio",value=bookingTimeLabel(key,localIdentity);
      return '<div class="gd-row"><div><small>Il tuo turno · '+label+'</small><strong>'+esc(value||"Orario standard")+'</strong></div>'+
        (S.nonDisp.includes(key)?'<small>Bloccato</small>':'<button type="button" data-shift-time="'+key+'" aria-label="Modifica orario '+label+'">Orario</button>')+'</div>';
    }).join("");
    if(times.innerHTML!==markup)times.innerHTML=markup;
  }
  sheet.addEventListener("shift-updated",paint);
  new MutationObserver(paint).observe(sheet,{attributes:true,attributeFilter:["class"]});
  new MutationObserver(()=>{if(giornoMenu)paint();}).observe($("settimana"),{childList:true});
})();

(()=>{
  const panel=document.createElement("dialog");
  panel.className="reg rg-edit";panel.setAttribute("aria-label","Orario del turno");
  document.body.append(panel);
  $("gd-times").addEventListener("click",e=>{
    const key=e.target.closest("[data-shift-time]")?.dataset.shiftTime;
    if(!key||!giornoMenu||giornoMenu.settimana!==S.settimana||!key.startsWith(giornoMenu.d+"-")||!S.pronto||!recoveryAllowed()||!S.slot[key]?.includes(localIdentity)||S.nonDisp.includes(key))return;
    const user=localIdentity,settimana=S.settimana,previous=bookingTimeLabel(key,user);
    const morning=key.endsWith("M"),start=previous.slice(0,5)||(morning?"09:00":"15:00"),
      end=previous.slice(6)||(morning?"13:00":"19:00");
    panel.innerHTML='<header><strong>Orario del turno</strong><button type="button">Chiudi</button></header>'+
      '<p>'+GIORNI[Number(key[0])]+' '+dataIT(spostaData(settimana,Number(key[0])))+' · '+(morning?"Mattina":"Pomeriggio")+'</p>'+
      '<form><div class="rg-times"><label>Inizio<input type="time" step="900" required></label><label>Fine<input type="time" step="900" required></label></div>'+
      '<p>Visibile nella settimana corrente. Intervalli di 15 minuti.</p><p role="alert"></p>'+
      '<header><button type="button" class="reset">Rimuovi orario</button><button class="go">Salva</button></header></form>';
    const form=panel.querySelector("form"),[a,b]=form.querySelectorAll("input"),reset=form.querySelector(".reset"),msg=form.querySelector("[role=alert]");
    a.value=start;b.value=end==="24:00"?"00:00":end;
    reset.hidden=!previous;
    panel.querySelector("button").onclick=()=>panel.close();
    let busy=false;
    panel.oncancel=e=>{if(busy)e.preventDefault();};
    async function save(value){
      if(busy||user!==localIdentity||!recoveryAllowed())return;
      busy=true;msg.textContent="Salvataggio…";
      panel.querySelectorAll("button,input").forEach(el=>el.disabled=true);
      try{
        const r=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione:"turno_orario",settimana,key,previous,value})});
        if(!r.ok){msg.textContent=r.errore||"Modifica non riuscita.";if(r.conflict)void aggiorna();return;}
        panel.close();
        if(user===localIdentity&&settimana===S.settimana){
          if(value)(S.orari[key]??={})[user]=value;else if(S.orari[key])delete S.orari[key][user];
          disegnaSettimana();$("giorno-menu").dispatchEvent(new Event("shift-updated"));void aggiorna();toast("Orario aggiornato","ok");
        }
      }catch{msg.textContent="Salvataggio non confermato. Aggiorna i turni e riprova.";}
      finally{busy=false;panel.querySelectorAll("button,input").forEach(el=>el.disabled=false);}
    }
    reset.onclick=()=>save("");
    form.onsubmit=e=>{
      e.preventDefault();
      const finish=b.value==="00:00"?"24:00":b.value;
      if(finish<=a.value){msg.textContent="La fine deve seguire l’inizio.";return;}
      save(a.value+"–"+finish);
    };
    panel.showModal();
  });
})();
