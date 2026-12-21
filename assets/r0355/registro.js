"use strict";
window.registroOpen=(()=>{
  const home=$("gd-clock"), menu=$("ut-reg-item"), modal=document.createElement("dialog");
  modal.className="reg"; modal.setAttribute("aria-label","Registro personale");
  document.body.append(modal);
  const types=["Servizio","Riposo","Festivo","Permesso","Malattia","Formazione"];
  const iso=d=>d.toISOString().slice(0,10), add=(k,n)=>iso(new Date(Date.parse(k)+86400000*n));
  const pad=n=>String(n).padStart(2,"0"), time=n=>pad(Math.floor(n/60))+":"+pad(n%60);
  const mins=s=>s?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
  const fmt=n=>Math.floor(n/60)+"h"+(n%60?pad(n%60):"");
  const now=()=>new Date().toLocaleString("sv-SE",{timeZone:"Europe/Rome"}), today=()=>now().slice(0,10);
  const label=(k,o)=>new Date(k).toLocaleDateString("it-IT",{...o,timeZone:"UTC"});
  const button=(act,txt,cls="")=>'<button type="button" class="'+cls+'" data-act="'+act+'">'+txt+'</button>';
  let state,month,edit="",undo,timer;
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
        if(edit)j.days[edit]=s.days[edit]||{rev:0,value:null};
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
    modal.close();edit="";undo=null;state=null;home.replaceChildren();modal.replaceChildren();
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
    if(modal.open&&!edit)calendar();
  }
  function stamp(){
    if(!canStamp()||!state.ready)return;
    const k=active()||today(),v=get(k),m=mins(now().slice(11,16)),slots=structuredClone(v?.slots||[]);
    if(k!==today()||slots.length&&m<(slots.at(-1)[1]??slots.at(-1)[0]+1)||v&&!slots.length){
      open();editor(k);return;
    }
    if(slots.length&&slots.at(-1)[1]===null)slots.at(-1)[1]=m;
    else slots.push([m,null]);
    undo={k,v:v||null};clearTimeout(timer);timer=setTimeout(()=>{undo=null;paint();},5000);
    change(k,{type:"Servizio",note:"",signed:null,...v,slots},true);
    navigator.vibrate?.(15);
  }
  function calendar(){
    const first=month+"-01",start=add(first,-((new Date(first).getUTCDay()+6)%7));
    let sum=0,grid="";
    for(let w=start;w<=month+"-31"&&w.slice(0,7)<=month;w=add(w,7)){
      let week=0,rawWeek=0;
      const current=w<=today()&&today()<=add(w,6);
      grid+='<div class="rgrow '+(current?"current":"")+'">';
      for(let i=0;i<7;i++){
        const k=add(w,i),n=counted(k),v=get(k),inside=k.startsWith(month);
        week+=n;rawWeek+=total(k);if(inside)sum+=n;
        const running=v?.slots.some(s=>s[1]===null);
        const warning=v?.slots.length&&!running&&(total(k)<180||total(k)>300);
        const detail=running?"●":v?.slots.length?fmt(n):v?.type[0]||"–";
        grid+=button(k,Number(k.slice(-2))+"<small>"+detail+"</small>",
          (inside?"":"dim ")+(k===today()?"today ":"")+(warning?"warn":v?.slots.length?"worked":v?"absence":""));
      }
      grid+='<b class="'+(rawWeek>1500?"warn":"")+'">'+fmt(week)+(rawWeek>1500?"!":"")+'</b></div>';
    }
    modal.classList.remove("rg-edit");
    modal.innerHTML='<header>'+button("close","‹ Indietro")+'<strong>Registro personale</strong>'+button("today","Oggi")+'</header>'+
      '<div class="rg-month"><strong>'+label(first,{month:"long",year:"numeric"})+'</strong>'+button("prev","‹","arrow")+button("next","›","arrow")+'</div>'+
      '<div class="rg-summary"><div><small>Totale mese</small><strong>'+fmt(sum)+'</strong></div><div class="rg-switch">'+button("rounded","Ore",exact?"":"on")+button("precise","Esatte",exact?"on":"")+'</div></div>'+
      '<div class="rgrow rg-label">'+[..."LMMGVSD","TOT"].map(t=>"<small>"+t+"</small>").join("")+'</div>'+grid+
      '<p class="rg-note">'+(exact?"Durate effettive":"Durate giornaliere arrotondate · da 30 min in su")+'</p>'+
      '<p><i></i> Fuori soglia sulle ore effettive · 3–5 h al giorno, max 25 h a settimana.</p>'+
      '<p>R Riposo · F Festivo · P Permesso · M Malattia</p>'+status()+button("print","Stampa / PDF");
    modal.querySelector('[data-act="prev"]').setAttribute("aria-label","Mese precedente");
    modal.querySelector('[data-act="next"]').setAttribute("aria-label","Mese successivo");
  }
  function editor(k){
    edit=k;modal.classList.add('rg-edit');
    const v=get(k)||{type:"Servizio",slots:[],note:"",signed:null};
    modal.innerHTML='<header>'+button("back","Indietro")+'<strong>'+label(k,{dateStyle:"medium"})+'</strong></header>'+
      (v.slots.length?'<p>'+fmt(total(k))+' effettive · '+fmt(Math.round(total(k)/60)*60)+' arrotondate</p>':'')+
      '<form><select aria-label="Tipo giornata">'+types.map(t=>'<option>'+t+'</option>').join("")+'</select>'+
      '<section><div class="rg-times"><small>Entrata</small><small>Uscita</small></div><div class="intervals"></div>'+button("add","+ Intervallo")+
      '<details><summary>Ore firmate (facoltative)</summary><input aria-label="Durata firmata" type="time" name="signed"></details></section>'+
      '<textarea maxlength="300" placeholder="Note facoltative" aria-label="Note"></textarea><p role="alert"></p>'+
      '<header>'+button("delete","Elimina")+'<button class="go">Salva</button></header></form>';
    const f=modal.querySelector("form"),sel=f.querySelector("select"),list=f.querySelector(".intervals");
    function append(a=null,b=null){
      const row=document.createElement("div");row.className="pair";
      row.innerHTML='<input aria-label="Entrata" type="time"><input aria-label="Uscita" type="time">'+button("remove","×");
      if(a!==null)row.children[0].value=time(a);
      if(b!==null)row.children[1].value=b===1440?"00:00":time(b);
      row.lastChild.onclick=()=>row.remove();list.append(row);
    }
    let initial=v.slots;
    if(!get(k)&&typeof S!=="undefined"&&S.pronto&&S.settimana){
      initial=bookingKeys().filter(key=>S.slot[key]?.includes(localIdentity)&&spostaData(S.settimana,Number(key[0]))===k)
        .map(key=>gsRange(bookingTimeLabel(key,localIdentity))).filter(Boolean);
      if(initial.length)list.before("Orari da prenotazione · verifica prima di salvare");
    }
    initial.forEach(s=>append(...s));if(!initial.length)append();
    f.querySelector('[data-act="add"]').onclick=()=>append();
    sel.value=v.type;sel.onchange=()=>f.querySelector("section").hidden=![0,5].includes(sel.selectedIndex);sel.onchange();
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
      undo=null;edit="";change(k,{type:sel.value,slots,note:f.querySelector("textarea").value,signed:slots.length?mins(f.elements.signed.value):null});
    };
  }
  function open(){
    watch();if(!state?.ready){if(state){sync(state,true);toast("Caricamento registro…","ok");}return;}
    month=today().slice(0,7);edit="";calendar();if(!modal.open)modal.showModal();
  }
  function click(e){
    const a=e.target.closest("[data-act]")?.dataset.act;
    if(!a||!state||identity()!==state.user)return;
    if(a==="open")open();
    if(a==="stamp")stamp();
    if(a==="undo"&&undo){const {k,v}=undo;undo=null;change(k,v,true);}
    if(a==="close")modal.close();
    if(a==="today")open();
    if(a==="rounded"||a==="precise"){exact=a==="precise";calendar();}
    if(a==="print")window.print();
    if(a==="retry")sync(state,true);
    if(a==="reload"&&confirm("Scartare la modifica locale del "+state.conflict+" e ricaricare dal server?")){
      delete state.pending[state.conflict];state.conflict=null;cache(state);sync(state,true);
    }
    if(a==="prev"||a==="next"){month=add(month+"-01",a==="prev"?-1:31).slice(0,7);calendar();}
    if(a==="back"){edit="";calendar();}
    if(a==="delete"&&confirm("Eliminare questa giornata?")){const k=edit;edit="";undo=null;change(k,null);}
    if(/^20\d\d-/.test(a))editor(a);
  }
  home.onclick=modal.onclick=click;$("ut-reg").onclick=open;
  modal.oncancel=e=>{if(edit){e.preventDefault();edit="";calendar();}};
  modal.onclose=()=>{edit="";};
  let x;
  modal.ontouchstart=e=>x=e.touches[0].clientX;
  modal.ontouchend=e=>{
    const dx=e.changedTouches[0].clientX-x;
    if(!edit&&Math.abs(dx)>75)modal.querySelector(dx>0?'[data-act="prev"]':'[data-act="next"]').click();
  };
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
