"use strict";
window.registroOpen=(()=>{
  const home=$("gd-clock"), menu=$("ut-reg-item"), modal=$("prof-reg-view");
  const types=["Servizio","Riposo","Festivo","Permesso","Malattia","Formazione"];
  const iso=d=>d.toISOString().slice(0,10), add=(k,n)=>iso(new Date(Date.parse(k)+86400000*n));
  const pad=n=>String(n).padStart(2,"0"), time=n=>pad(Math.floor(n/60))+":"+pad(n%60);
  const mins=s=>s?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
  const fmt=n=>Math.floor(n/60)+"h"+(n%60?pad(n%60):"");
  const now=()=>new Date().toLocaleString("sv-SE",{timeZone:"Europe/Rome"}), today=()=>now().slice(0,10);
  const label=(k,o)=>new Date(k).toLocaleDateString("it-IT",{...o,timeZone:"UTC"});
  const button=(act,txt,cls="")=>'<button type="button" class="'+cls+'" data-act="'+act+'">'+txt+'</button>';
  let state,edit="",undo,timer,selected="",direct=false,dirty=false;
  const identity=()=>recoveryAllowed()?localIdentity:"";
  const get=k=>state.days[k]?.value;
  const total=k=>(get(k)?.slots||[]).reduce((n,[a,b])=>n+(b===null?0:b-a),0);
  let exact=false;
  const counted=k=>exact?total(k):Math.round(total(k)/60)*60;
  const active=()=>Object.keys(state.days).find(k=>get(k)?.slots.some(s=>s[1]===null));
  const cache=s=>{
    try{localStorage.setItem(s.key,JSON.stringify({days:s.days,pending:s.pending}));}
    catch{s.storageError=true;}
  };
  async function api(data){
    const j=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(data)});
    if(!j.ok&&!j.conflict&&!j.denied)throw Error();
    return j;
  }
  async function sync(s,read=false){
    if(!s||s.busy||s!==state||identity()!==s.user)return;
    s.busy=true;s.failed=false;
    try{
      if(read){
        const j=await api({azione:"registro_read"});
        if(s!==state||identity()!==s.user)return;
        if(!j.days)throw Error();
        for(const k of Object.keys(s.pending))j.days[k]=s.days[k];
        if(dirty&&edit)j.days[edit]=s.days[edit]||{rev:0,value:null};
        s.days=j.days;s.ready=true;cache(s);paint();
      }
      while(s===state&&identity()===s.user&&Object.keys(s.pending).length){
        const date=Object.keys(s.pending)[0], item=s.days[date];
        const j=await api({azione:"registro_save",date,...item});
        if(s!==state||identity()!==s.user)return;
        if(j.denied){
          s.days[date]=j.previous;delete s.pending[date];cache(s);undo=null;
          toast("Firma non salvata. Verifica il turno assegnato.","err");void aggiorna();continue;
        }
        if(j.conflict){s.conflict=date;break;}
        if(!Number.isInteger(j.rev))throw Error();
        s.days[date].rev=j.rev;
        if(s.days[date]===item)delete s.pending[date];
        cache(s);
      }
    }catch{s.failed=true;}
    finally{s.busy=false;if(s===state)paint();}
  }
  function change(k,value,clock=false){
    const s=state;
    s.days[k]={value,clock,rev:s.days[k]?.rev||0};
    s.pending[k]=true;cache(s);paint();sync(s);
  }
  function watch(){
    const user=identity();
    if(user===(state?.user||""))return;
    dirty=false;edit="";undo=null;state=null;home.replaceChildren();modal.replaceChildren();delete modal.dataset.snapshot;
    home.hidden=true;menu.hidden=!user;
    if(!user)return;
    const key="registro.v1."+user;
    let data;
    try{data=JSON.parse(localStorage.getItem(key));}catch{}
    state={user,key,days:data?.days||{},pending:data?.pending||{},ready:!!data};
    paint();sync(state,true);
  }
  function status(){
    if(state.conflict)return button("reload","Conflitto "+state.conflict+" · Rivedi");
    if(state.failed)return button("retry","Sincronizzazione sospesa · Riprova");
    if(state.storageError)return "Memoria locale non disponibile";
    return Object.keys(state.pending).length?"Da sincronizzare":"";
  }
  const sheet=$("giorno-menu"),mine=$("gd-mine"),times=$("gd-times");
  function assigned(){
    const g=giornoMenu;
    if(!g||!sheet.classList.contains("aperta")||!S.pronto||g.settimana!==S.settimana||
       !identity()||!state||state.user!==identity()||availabilityHoliday(g.settimana,g.d))return [];
    return ["M","P"].map(t=>g.d+"-"+t).filter(key=>S.slot[key]?.includes(localIdentity));
  }
  function canStamp(){
    return assigned().length>0&&spostaData(giornoMenu.settimana,giornoMenu.d)===today();
  }
  function dayPaint(){
    const keys=assigned();
    if(giornoMenu&&sheet.classList.contains("aperta")){
      const date=spostaData(giornoMenu.settimana,giornoMenu.d);
      const title=label(date,{weekday:"long",day:"numeric",month:"long"});
      $("giorno-menu-title").textContent=title[0].toUpperCase()+title.slice(1);
    }
    mine.hidden=!keys.length;
    home.hidden=!canStamp();
    if(!keys.length){times.replaceChildren();home.replaceChildren();return;}
    const markup=keys.map(key=>{
      const label=key.endsWith("M")?"Mattina":"Pomeriggio",value=bookingTimeLabel(key,localIdentity);
      return '<div class="gd-row"><div><small>Il tuo turno · '+label+'</small><strong>'+esc(value||"Orario standard")+'</strong></div>'+
        (S.nonDisp.includes(key)?'<small>Bloccato</small>':'<button type="button" data-shift-time="'+key+'" aria-label="Modifica orario '+label+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>Orario</button>')+'</div>';
    }).join("");
    if(times.innerHTML!==markup)times.innerHTML=markup;
  }
  sheet.addEventListener("shift-updated",paint);
  new MutationObserver(()=>{watch();paint();}).observe(sheet,{attributes:true,attributeFilter:["class"]});
  new MutationObserver(()=>{if(giornoMenu)paint();}).observe($("settimana"),{childList:true});
  function paint(){
    dayPaint();
    if(!state||identity()!==state.user)return;
    const k=active(),v=get(k||today()),start=k?v.slots.at(-1)[0]:0;
    const elapsed=k?(Date.parse(today())-Date.parse(k))/60000+mins(now().slice(11,16))-start:0;
    const info=k?"Dalle "+time(start)+" · "+fmt(Math.max(0,elapsed))+(elapsed>300?" · Uscita da verificare":""):
      v?.slots.length?"Oggi · "+fmt(Math.round(total(today())/60)*60):v?.type||"Nessuna entrata";
    if(!home.hidden)home.innerHTML=button("open",state.ready?"<strong>Registro personale ›</strong><small>"+info+"</small>":state.failed?"Registro non disponibile":"Registro · Caricamento…")+
      (state.ready?button("stamp",k?"Firma uscita":v?.slots.length?"Firma rientro":"Firma entrata",k?"out":"go"):"")+
      (undo?button("undo","Annulla"):"")+'<small role="status">'+status()+'</small>';
    if(profMemberPage==="register"&&$("profile-panel").classList.contains("aperta")){
      if(!dirty&&(!state.ready||!modal.querySelector("form")||modal.dataset.snapshot!==JSON.stringify(state.days)))render();else refreshStatus();
    }
  }
  function stamp(){
    if(!canStamp()||!state.ready)return;
    const k=active()||today(),v=get(k),m=mins(now().slice(11,16)),slots=structuredClone(v?.slots||[]);
    if(k!==today()||slots.length&&m<(slots.at(-1)[1]??slots.at(-1)[0]+1)||v&&!slots.length){
      open(k);return;
    }
    if(slots.length&&slots.at(-1)[1]===null)slots.at(-1)[1]=m;
    else slots.push([m,null]);
    undo={k,v:v||null};clearTimeout(timer);timer=setTimeout(()=>{undo=null;paint();},5000);
    change(k,{type:"Servizio",note:"",signed:null,...v,slots},true);
    navigator.vibrate?.(15);
  }
  function refreshStatus(){
    const node=modal.querySelector(".rg-sync");
    if(node)node.innerHTML=status();
  }
  function weekStart(date){return add(date,-((new Date(date).getUTCDay()+6)%7));}
  function weekNumber(start){
    const year=add(start,3).slice(0,4);
    return 1+(Date.parse(start)-Date.parse(weekStart(year+"-01-04")))/604800000;
  }
  const short=k=>label(k,{day:"numeric",month:"short"});
  function render(){
    if(!state?.ready){
      modal.innerHTML='<div class="prof-member-card" role="status">'+(status()||"Caricamento orari…")+'</div>';return;
    }
    modal.dataset.snapshot=JSON.stringify(state.days);
    const k=selected, start=weekStart(k),month=k.slice(0,7);
    const days=Array.from({length:7},(_,i)=>add(start,i));
    const week=days.reduce((n,d)=>n+total(d),0);
    const monthDays=Object.keys(state.days).filter(d=>d.startsWith(month)&&get(d)).sort();
    const sum=monthDays.reduce((n,d)=>n+counted(d),0);
    const left=1500-week;
    const dayLabel=d=>get(d)?.slots.some(x=>x[1]===null)?"●":get(d)?.slots.length?fmt(counted(d)):get(d)?.type[0]||"–";
    const v=get(k)||{type:"Servizio",slots:[],note:"",signed:null};
    const dayButtons=days.map((d,i)=>'<button type="button" data-act="'+d+'" aria-pressed="'+(d===k)+'" aria-label="'+GIORNI[i]+' '+short(d)+' '+(get(d)?.slots.length?dayLabel(d):get(d)?.type||"")+'"><small>'+GIORNI[i].slice(0,3)+'</small><b>'+Number(d.slice(8))+'</b><small>'+dayLabel(d)+'</small></button>').join("");
    const history=monthDays.map(d=>'<button type="button" class="rg-line" data-act="'+d+'"><span>'+short(d)+'</span><span>'+(get(d).slots.map(([a,b])=>time(a)+" – "+(b===null?"…":time(b))).join("<br>")||get(d).type)+'</span><b>'+dayLabel(d)+'</b></button>').join("");
    modal.innerHTML='<div class="prof-member-card rg-week"><div class="rg-nav">'+button("prev","‹")+
      '<div><strong>Settimana '+weekNumber(start)+'</strong><small>'+short(start)+' – '+short(days[6])+'</small></div>'+button("next","›")+'</div>'+
      '<div class="rg-days">'+dayButtons+'</div><div class="rg-balance"><strong>'+fmt(week)+' / 25h</strong><span>'+(left<0?fmt(-left)+" oltre":left===0?"25h raggiunte":fmt(left)+" al limite")+'</span></div>'+
      '<progress max="1500" value="'+Math.min(week,1500)+'" aria-label="Ore settimanali"></progress></div>'+
      '<div class="rg-nav"><label class="rg-date">'+GIORNI[days.indexOf(k)]+' '+short(k)+'<input type="date" min="2000-01-01" max="2099-12-31" aria-label="Seleziona giorno" value="'+k+'"></label>'+button("today","Oggi")+'</div>'+
      '<form class="prof-member-card"><select aria-label="Tipo giornata">'+types.map(t=>'<option>'+t+'</option>').join("")+'</select>'+
      '<section><div class="rg-pair"><small>Entrata</small><small>Uscita</small></div><div class="intervals"></div>'+button("add","+ Aggiungi intervallo")+
      '<output></output></section><details><summary>Note e ore firmate</summary><label>Ore firmate<input aria-label="Durata firmata" type="time" name="signed"></label><textarea maxlength="300" placeholder="Note" aria-label="Note"></textarea></details>'+
      '<p role="alert"></p><div class="rg-nav">'+(get(k)?button("delete","Elimina"):"")+'<button class="min-primary">Salva</button></div></form>'+
      '<div class="rg-sync" role="status"></div><details class="prof-member-card"><summary>'+label(k,{month:"long",year:"numeric"})+' · '+fmt(sum)+'</summary>'+button("mode",exact?"Mostra ore arrotondate":"Mostra minuti esatti")+history+button("print","Stampa / PDF")+'</details>';
    refreshStatus();
    modal.querySelector('[data-act=prev]').setAttribute("aria-label","Settimana precedente");
    modal.querySelector('[data-act=next]').setAttribute("aria-label","Settimana successiva");
    const date=modal.querySelector('[type=date]');
    date.onchange=()=>{if(date.value&&date.validity.valid)navigate(date.value);date.value=selected;};
    const f=modal.querySelector("form"),sel=f.querySelector("select"),list=f.querySelector(".intervals");
    function append(a=null,b=null){
      const row=document.createElement("div");row.className="rg-pair";
      row.innerHTML='<input aria-label="Entrata" type="time"><input aria-label="Uscita" type="time">'+button("remove","×");
      if(a!==null)row.children[0].value=time(a);
      if(b!==null)row.children[1].value=b===1440?"00:00":time(b);
      row.lastChild.setAttribute("aria-label","Rimuovi intervallo");row.lastChild.onclick=()=>{row.remove();update();};list.append(row);
    }
    let initial=v.slots;
    if(!get(k)&&typeof S!=="undefined"&&S.pronto&&S.settimana){
      initial=bookingKeys().filter(key=>S.slot[key]?.includes(localIdentity)&&spostaData(S.settimana,Number(key[0]))===k)
        .map(key=>gsRange(bookingTimeLabel(key,localIdentity))).filter(Boolean);
      
    }
    initial.forEach(s=>append(...s));if(!initial.length)append();
    f.querySelector('[data-act="add"]').onclick=()=>{append();update();};
    function update(mark=true){
      if(mark){dirty=true;edit=k;}
      let n=0;
      for(const row of list.children){
        const a=mins(row.children[0].value),b=mins(row.children[1].value);
        if(a!==null&&b!==null)n+=Math.max(0,(b||1440)-a);
      }
      f.querySelector("output").textContent=n?fmt(n)+(n%60?" → "+fmt(Math.round(n/60)*60):"")+(n>300?" · +"+fmt(n-300)+" oltre 5h":n<180?" · "+fmt(180-n)+" per arrivare a 3h":""):"";
    }
    f.oninput=()=>update();update(false);
    sel.value=v.type;sel.onchange=()=>{f.querySelector("section").hidden=![0,5].includes(sel.selectedIndex);update();};f.querySelector("section").hidden=![0,5].includes(sel.selectedIndex);
    f.querySelector("textarea").value=v.note;
    if(v.signed!==null)f.elements.signed.value=time(v.signed);
    const error=t=>f.querySelector("p").textContent=t;
    f.onsubmit=e=>{
      e.preventDefault();if(!state||identity()!==state.user)return;
      const slots=[];
      if(!f.querySelector("section").hidden){
        for(const row of list.children){
          const a=mins(row.children[0].value),b=mins(row.children[1].value);
          if(a===null)return error("Inserisci l’entrata.");
          slots.push([a,b===0&&a>0?1440:b]);
        }
        slots.sort((a,b)=>a[0]-b[0]);
        if(!slots.length||slots.length>24||slots.some(([a,b],i)=>b!==null&&b<=a||i&&a<(slots[i-1][1]??1440)))return error("Controlla orari e sovrapposizioni.");
        if(slots.at(-1)[1]===null&&(k!==today()||!S.pronto||!bookingKeys().some(key=>S.slot[key]?.includes(localIdentity)&&spostaData(S.settimana,Number(key[0]))===k)))return error("Per lasciare aperta l’entrata serve un turno di oggi.");
        if(slots.at(-1)[1]===null&&active()&&active()!==k)return error("Chiudi prima l’altra giornata.");
      }
      undo=null;dirty=false;edit="";change(k,{type:sel.value,slots,note:f.querySelector("textarea").value,signed:slots.length?mins(f.elements.signed.value):null});render();toast("Giornata aggiornata","ok");
    };
  }
  function discard(){return !dirty||confirm("Scartare le modifiche a questa giornata?");}
  function navigate(k){
    if(k<"2000-01-01"||k>"2099-12-31"||!discard())return;
    selected=k;edit="";dirty=false;render();
  }
  function open(date){
    watch();if(!state||profileClosing)return;
    selected=typeof date==="string"?date:today();
    if(giornoMenu){
      const actor=identity(),dateKey=selected;
      chiudiGiornoMenu();
      setTimeout(()=>{if(actor===identity()&&!giornoMenu)open(dateKey);},motionMs("exit")+20);
      return;
    }
    if($("profile-panel").classList.contains("aperta"))open.enter(false);
    else apriProfilo("register");
  }
  open.enter=fromMenu=>{
    direct=fromMenu;dirty=false;edit="";
    if(!direct)profileRemember();
    profMemberPage="register";$("profile-panel").classList.add("prof-subview");
    $("profile-title").textContent="Registro personale";
    profBookingVisibility();render();
    if(!direct)profileArrive(false);
    if(!state.ready)sync(state,true);
  };
  open.back=()=>{
    if(!discard())return;
    dirty=false;edit="";
    if(direct)chiudiProfilo();
    else{profMemberPage="home";profMenuOpen();profileArrive(true);}
  };
  function click(e){
    const a=e.target.closest("[data-act]")?.dataset.act;
    if(!a||!state||identity()!==state.user)return;
    if(a==="open")open();
    if(a==="stamp")stamp();
    if(a==="undo"&&undo){const {k,v}=undo;undo=null;change(k,v,true);}
    if(a==="today")navigate(today());
    if(a==="mode"&&discard()){dirty=false;edit="";exact=!exact;render();modal.querySelector("details.prof-member-card").open=true;}
    if(a==="print"){
      const copy=modal.querySelector("details.prof-member-card").cloneNode(true);
      copy.id="register-print";copy.querySelectorAll("button:not(.rg-line)").forEach(b=>b.remove());
      document.body.append(copy);try{window.print();}finally{copy.remove();}
    }
    if(a==="retry")sync(state,true);
    if(a==="reload"&&confirm("Scartare la modifica locale del "+state.conflict+" e ricaricare dal server?")){
      delete state.pending[state.conflict];state.conflict=null;cache(state);sync(state,true);
    }
    if(a==="prev"||a==="next")navigate(add(selected,a==="prev"?-7:7));
    if(a==="delete"&&confirm("Eliminare questa giornata?")){edit="";dirty=false;undo=null;change(selected,null);}
    if(/^20\d\d-/.test(a))navigate(a);
  }
  home.onclick=modal.onclick=click;$("ut-reg").onclick=()=>open();
  addEventListener("online",()=>sync(state,true));
  document.addEventListener("visibilitychange",()=>{watch();if(!document.hidden&&!edit)sync(state,true);});
  new MutationObserver(watch).observe($("tenda"),{attributes:true,attributeFilter:["class","aria-hidden"]});
  setInterval(watch,1000);setInterval(()=>{if(!document.hidden&&state&&giornoMenu)paint();},30000);

  watch();return open;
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
