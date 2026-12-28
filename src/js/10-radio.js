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
  const prefs=["noise","beeps","entry","steps"];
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
      if(!toggle)el(key+"-value").textContent=input.value+"%";
      const s=session||preview;
      if(key==="noise"&&s)s.staticLevel.gain.setTargetAtTime(input.value/100,s.audio.currentTime,.01);
    };
    update();
    input.oninput=()=>{
      update();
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
    if(!Audio||!volume||session?.desk||session?.held)return;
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
    if(!on&&!session?.desk)leave();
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
    talk.disabled=!live||paused||!s.track||!!remote||document.hidden;
    talk.setAttribute("aria-pressed",String(!!s?.tx));
    join.dataset.on=String(!!s);
    join.querySelector("span").textContent=live?"Esci dal canale":s?"Annulla":"Entra nel canale";
    mic.hidden=!live;
    mic.disabled=paused||!!s?.pending||!!s?.held;
    mic.setAttribute("aria-pressed",String(!!s?.track));
    mic.querySelector("span").textContent=s?.track?"Spegni microfono":s?.pending?"Attendi…":"Abilita microfono";
    el("people").hidden=!live;
    el("wake-row").hidden=!live||!("wakeLock" in navigator);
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
    if(s.audio.state==="running"){
      const tail=s.audio.createBufferSource();
      tail.buffer=s.noise;
      tail.connect(s.squelch);
      tail.start(end);
    }
    return end;
  }
  // Receive only. Share one continuous filter chain across 80 ms packets.
  const effect=el("effect");
  const voiceModes=["off","on","drive"];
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
    s.paths={off:c.createGain(),on:c.createGain(),drive:c.createGain()};
    mixVoice(s,true);
    for(const path of Object.values(s.paths))path.connect(s.output);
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
    if(effect.value!=="off"&&s.heard&&s.audio.state==="running"&&s.next>=s.audio.currentTime-.15){
      s.next=roger(s,Math.max(s.next,s.audio.currentTime));
    }
    s.heard=false;
  }
  function play(s,data,voice=true){
    if(data.byteLength!==2560||s.audio.state!=="running")return;
    const c=s.audio,now=c.currentTime,samples=new Int16Array(data);
    if(s.next>now+.42)return;
    const buf=c.createBuffer(1,samples.length,16000),out=buf.getChannelData(0);
    for(let i=0;i<samples.length;i++)out[i]=samples[i]/32768;
    const node=c.createBufferSource();node.buffer=buf;node.connect(voice?s.voice:s.output);
    if(voice&&s.desk&&!s.heard)cue(s,"rx");
    if(voice)s.heard=true;
    if(!s.next||s.next<now)s.next=now+.10;
    if(voice){
      driveVoice(s,samples,s.next);
      const hiss=c.createBufferSource();
      hiss.buffer=s.hiss;
      hiss.connect(s.squelch);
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
    s.source=s.processor=null;
    audioType(s);
  }
  function release(){
    const s=session;
    if(!s?.held)return;
    s.held=false;
    if(s.track)s.track.enabled=false;
    s.processor?.port.postMessage(false);
    send(s,"drop");
    if(s.tx&&!document.hidden)roger(s,Math.max(s.readyUntil||0,s.audio.currentTime));
    s.tx=false;
    paint();
  }
  function leave(message=""){
    const s=session;
    session=null;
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
    if(data==="pong"){s.last=Date.now();return;}
    if(data==="busy"){release();cue(s,"busy");info("Canale occupato. Riprova tra poco.");return;}
    if(typeof data!=="string"){
      if(s.audio.state==="running")play(s,data);
      else if(!s.resumeAt||Date.now()-s.resumeAt>3000){s.resumeAt=Date.now();resume(s);}
      return;
    }
    const state=JSON.parse(data);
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
    if(s.speaker&&!s.transmitting&&s.speaker!==state.speaker)endReception(s);
    s.live=true;s.members=state.members;s.speaker=state.speaker;
    s.devices=state.devices||1;
    s.transmitting=state.transmitting??(s.speaker===s.name);
    if(s.transmitting){
      if(document.hidden||!s.held||!s.track){send(s,"drop");return;}
      if(!s.tx){s.tx=true;s.readyUntil=cue(s,"ready");s.track.enabled=true;s.processor.port.postMessage(true);}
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
    release();stopMic(s);
    clearInterval(s.ping);clearTimeout(s.timeout);clearTimeout(s.retryTimer);
    const old=s.ws;s.ws=null;old?.close();
    s.live=false;s.heard=false;s.speaker="";s.retrying=true;s.next=0;
    finishProbe(s,"Prova interrotta per perdita di connessione.");
    info("Connessione interrotta. Riprovo in solo ascolto…");paint();
    s.retryTimer=setTimeout(()=>openSocket(s),[1000,4000,10000,30000][Math.min(3,s.attempt++)]);
  }
  function heartbeat(s){
    if(session!==s||!s.ws)return;
    if(s.token!==authToken||Date.now()>=s.expires)return leave("Sessione terminata. Rientra nel canale.");
    if(Date.now()-s.last>(s.background?160000:45000))return reconnect(s);
    send(s,"ping");
  }
  async function openSocket(s){
    if(session!==s)return;
    if(s.token!==authToken||Date.now()>=s.expires)return leave("Sessione terminata. Rientra nel canale.");
    try{
      const r=await api("push_radio_join");
      if(session!==s)return;
      if(!r.ticket||r.name!==localIdentity||s.token!==authToken)return leave("Accesso al canale non riuscito.");
      s.name=r.name;
      const ws=s.ws=new WebSocket("wss://misericordia-push.bd7wkb7dgy.workers.dev/radio",["radio-v1",r.ticket]);
      const current=()=>session===s&&s.ws===ws;
      ws.binaryType="arraybuffer";
      s.timeout=setTimeout(()=>{if(current())reconnect(s);},12000);
      ws.onopen=()=>{
        if(!current())return;
        s.last=Date.now();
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
  new MutationObserver(()=>{if(session&&!session.desk&&!$("push-panel").classList.contains("aperta"))leave();}).observe($("push-panel"),{attributes:true,attributeFilter:["class"]});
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
