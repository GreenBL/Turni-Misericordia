// One foreground session. A late permission grant or network reply cannot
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
  let volume=10;
  function setVolume(value){
    volume=Math.max(0,Math.min(10,value));
    el("volume").textContent=String(volume).padStart(2,"0");
    el("up").disabled=volume===10;
    el("down").disabled=volume===0;
    if(session?.output)session.output.gain.setTargetAtTime(volume/10,session.audio.currentTime,.012);
  }
  el("down").onclick=()=>setVolume(volume-1);
  el("up").onclick=()=>setVolume(volume+1);
  setVolume(volume);
  const info=t=>el("info").textContent=t;
  const send=(s,msg)=>{if(s?.ws?.readyState===1)s.ws.send(msg);};
  function show(on){
    if(!on)leave();
    $("comms-push").setAttribute("aria-pressed",String(!on));
    $("comms-radio").setAttribute("aria-pressed",String(on));
    $("comms-notices").hidden=on;
    el("panel").hidden=!on;
  }
  function paint(){
    const s=session,live=!!s?.live,remote=s?.speaker&&s.speaker!==s.name;
    const mode=!s?"off":!live?"link":s.tx?"tx":remote?"rx":"on";
    el("dial").dataset.mode=mode;
    el("mode").textContent=mode.toUpperCase();
    el("state").textContent=!s?"Disconnesso":!live?"Connessione…":s.tx?"In trasmissione":remote?titolo(s.speaker)+" parla":"In ascolto";
    el("hint").textContent=!s?"Entra per ascoltare":!live?"Accesso al canale":remote?"Canale occupato":s.tx?"Rilascia per ascoltare":s.held?"Attendi il segnale":s.track?"Tieni premuto per parlare":"Microfono spento";
    talk.disabled=!live||!s.track||!!remote;
    talk.setAttribute("aria-pressed",String(!!s?.tx));
    join.dataset.on=String(!!s);
    join.querySelector("span").textContent=live?"Esci dal canale":s?"Annulla":"Entra nel canale";
    mic.hidden=!live;
    mic.disabled=!!s?.pending||!!s?.held;
    mic.setAttribute("aria-pressed",String(!!s?.track));
    mic.querySelector("span").textContent=s?.track?"Spegni microfono":s?.pending?"Attendi…":"Abilita microfono";
    el("people").hidden=!live;
    el("wake-row").hidden=!live||!("wakeLock" in navigator);
    el("call").disabled=!!s?.calling||inviteUntil>Date.now();
    el("count").textContent=(s?.members?.length||0)+" sul canale";
    el("list").replaceChildren(...(s?.members||[]).map(name=>{
      const li=document.createElement("li");
      li.append(sharedAvatarNode(name),titolo(name)+(name===s.name?" (tu)":""));
      if(s.speaker===name){const tag=document.createElement("small");tag.textContent="Parla";li.append(tag);}
      return li;
    }));
  }
  function clearMeter(){
    for(const bar of bars)bar.classList.remove("lit");
  }
  function meter(samples){
    if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    let peak=0;
    for(const v of samples)peak=Math.max(peak,Math.abs(v));
    const level=Math.round(bars.length*Math.sqrt(peak/32768));
    bars.forEach((bar,i)=>bar.classList.toggle("lit",i<level));
    clearTimeout(fade);
    fade=setTimeout(clearMeter,160);
  }
  function beep(s,hz){
    const c=s.audio,o=c.createOscillator(),g=c.createGain(),now=c.currentTime;
    o.frequency.value=hz;g.gain.value=.04;g.gain.exponentialRampToValueAtTime(.0001,now+.085);
    o.connect(g).connect(s.output);o.start();o.stop(now+.09);
  }
  function play(s,data){
    if(data.byteLength!==2560||s.audio.state!=="running")return;
    const c=s.audio,now=c.currentTime,samples=new Int16Array(data);
    if(s.next>now+.42)return;
    const buf=c.createBuffer(1,samples.length,16000),out=buf.getChannelData(0);
    for(let i=0;i<samples.length;i++)out[i]=samples[i]/32768;
    const node=c.createBufferSource();node.buffer=buf;node.connect(s.output);
    if(!s.next||s.next<now)s.next=now+.10;
    node.start(s.next);s.next+=buf.duration;
    meter(samples);
  }
  function stopMic(s){
    if(s.track){s.track.onended=null;s.track.stop();s.track=null;}
    s.source?.disconnect();s.processor?.disconnect();
    if(s.processor)s.processor.port.onmessage=null;
    s.source=s.processor=null;
  }
  function release(){
    const s=session;
    if(!s?.held)return;
    s.held=false;
    if(s.track)s.track.enabled=false;
    s.processor?.port.postMessage(false);
    send(s,"drop");
    if(s.tx)beep(s,540);
    s.tx=false;
    paint();
  }
  function leave(message=""){
    const s=session;
    session=null;
    if(s){
      clearInterval(s.ping);clearTimeout(s.timeout);
      stopMic(s);s.ws?.close();s.audio.close().catch(()=>{});
      s.wake?.release().catch(()=>{});
    }
    el("wake").checked=false;
    clearTimeout(fade);clearMeter();info(message);paint();
  }
  async function toggleMic(){
    const s=session;
    if(!s?.live||s.pending)return;
    info("");
    if(s.track){release();stopMic(s);paint();return;}
    s.pending=true;paint();
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
      if(s!==session){stream.getTracks().forEach(t=>t.stop());return;}
      s.track=stream.getAudioTracks()[0];s.track.enabled=false;
      s.track.onended=()=>{if(s===session){release();stopMic(s);info("Microfono disconnesso.");paint();}};
      if(!s.loaded){await s.audio.audioWorklet.addModule(worklet);s.loaded=true;}
      if(s!==session||!s.track)return;
      s.source=s.audio.createMediaStreamSource(stream);
      s.processor=new AudioWorkletNode(s.audio,"radio-mic",{numberOfOutputs:0});
      s.processor.port.onmessage=({data})=>{
        if(s===session&&s.tx&&s.held&&s.ws.bufferedAmount<12800){send(s,data);meter(new Int16Array(data));}
      };
      s.source.connect(s.processor);
    }catch(e){
      stopMic(s);
      if(s===session)info(e.name==="NotAllowedError"?"Consenti l’accesso al microfono per parlare. Puoi continuare ad ascoltare.":"Microfono non disponibile. Puoi continuare ad ascoltare.");
    }finally{s.pending=false;if(s===session)paint();}
  }
  function receive(s,data){
    if(s!==session)return;
    if(data==="pong"){s.last=Date.now();return;}
    if(data==="busy"){release();info("Canale occupato. Riprova tra poco.");return;}
    if(typeof data!=="string"){play(s,data);return;}
    const state=JSON.parse(data);
    clearTimeout(s.timeout);
    s.live=true;s.members=state.members;s.speaker=state.speaker;
    if(s.speaker===s.name){
      if(!s.held||!s.track){send(s,"drop");return;}
      if(!s.tx){s.tx=true;beep(s,910);s.track.enabled=true;s.processor.port.postMessage(true);}
    }else if(s.tx||s.speaker)release();
    paint();
  }
  async function api(azione,extra={}){
    const r=await fetchJson(URL_SCRIPT,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({azione,...extra})});
    if(r.radioPending)throw Error("La radio è in attesa di attivazione sul server.");
    if(!r.ok)throw Error(r.errore||"Canale non disponibile.");
    return r;
  }
  async function connect(){
    if(session){leave();return;}
    if(authMode!=="secure"||!authToken||ospite()||supervisore()||DEMO)return info("Accedi con il tuo profilo di volontario.");
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio||!window.WebSocket)return info("Audio in diretta non supportato su questo dispositivo.");
    const s=session={audio:new Audio(),token:authToken};
    s.output=s.audio.createGain();
    s.output.gain.value=volume/10;
    s.output.connect(s.audio.destination);
    info("");paint();
    try{
      await s.audio.resume();
      if(session!==s)return;
      const r=await api("push_radio_join");
      if(session!==s)return;
      if(!r.ticket||r.name!==localIdentity||s.token!==authToken)throw Error();
      s.name=r.name;
      const ws=s.ws=new WebSocket("wss://misericordia-push.bd7wkb7dgy.workers.dev/radio",["radio-v1",r.ticket]);
      ws.binaryType="arraybuffer";
      s.timeout=setTimeout(()=>{if(session===s)leave("Il canale non risponde. Riprova.");},12000);
      ws.onopen=()=>{
        if(session!==s)return;
        s.last=Date.now();
        s.ping=setInterval(()=>{
          if(session!==s)return;
          if(s.token!==authToken||Date.now()-s.last>45000)return leave("Connessione persa. Rientra nel canale.");
          send(s,"ping");
        },20000);
      };
      ws.onmessage=e=>receive(s,e.data);
      ws.onclose=e=>{
        if(session===s)leave(e.code===4001?"Sessione terminata. Rientra nel canale.":s.live?"Connessione interrotta. Rientra nel canale.":"Canale non raggiungibile. Verifica la rete o chiudi la radio sugli altri dispositivi.");
      };
    }catch(e){if(session===s)leave(e.message?.startsWith("La radio è")?e.message:"Accesso al canale non riuscito. Riprova tra poco.");}
  }
  function take(){
    const s=session;
    if(!s?.track||talk.disabled||s.held)return;
    info("");s.audio.resume().catch(()=>release());s.held=true;send(s,"take");paint();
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
  window.addEventListener("pagehide",()=>leave());
  document.addEventListener("visibilitychange",()=>{if(session&&document.hidden)leave("Radio disconnessa in background. Rientra per ascoltare.");});
  new MutationObserver(()=>{if(session&&!$("push-panel").classList.contains("aperta"))leave();}).observe($("push-panel"),{attributes:true,attributeFilter:["class"]});
  join.onclick=connect;mic.onclick=toggleMic;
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
    if(!s?.live||s.calling||Date.now()<inviteUntil)return;
    if(!await nativeConfirm("Inviare una notifica ai volontari fuori dal canale?",{title:"Invita via push",ok:"Invia"})||session!==s)return;
    s.calling=true;paint();info("Invio in corso…");
    try{
      const r=await api("push_radio_call",{online:s.members});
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
  return {leave,reset(reminder){$("comms-tabs").hidden=reminder||supervisore();show(false);}};
})();
