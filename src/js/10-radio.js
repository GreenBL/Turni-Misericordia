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
