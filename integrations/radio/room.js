// Four independent half-duplex channels. Only membership metadata survives hibernation.
export class RadioRoom {
  constructor(ctx){
    this.ctx=ctx;
    this.peers=new Map(ctx.getWebSockets().map(s=>[s,s.deserializeAttachment()]));
    this.floors=new Map();
  }
  get tx(){return this.floors.get(0)?.socket||null;}
  listening(p){
    if(!p.scan)return p.ch||0;
    if(!this.floors.has(p.rx))p.rx=this.floors.keys().next().value??p.ch;
    return p.rx;
  }
  async fetch(req){
    const name=decodeURIComponent(req.headers.get("X-Member"));
    if([...this.peers.values()].filter(p=>p.name===name).length>=3)return new Response(null,{status:429});
    if(this.peers.size>=50)return new Response(null,{status:429});
    const [client,socket]=Object.values(new WebSocketPair());
    const peer={name,until:Date.now()+1800000,last:Date.now()};
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment(peer);
    this.peers.set(socket,peer);
    this.state();
    if(!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(Date.now()+30000);
    return new Response(null,{status:101,webSocket:client,headers:{"Sec-WebSocket-Protocol":"radio-v1"}});
  }
  state(){
    const groups=Array.from({length:4},()=>new Set());
    const counts=new Map();
    for(const p of this.peers.values()){
      counts.set(p.name,(counts.get(p.name)||0)+1);
      groups[p.ch||0].add(p.name);
    }
    const channels=groups.map((names,i)=>({
      members:[...names],speaker:this.peers.get(this.floors.get(i)?.socket)?.name||""
    }));
    for(const [s,p] of this.peers)if(s.readyState===1){
      const rx=this.listening(p);
      const state={...channels[rx],transmitting:this.floors.get(rx)?.socket===s,devices:counts.get(p.name)};
      if(p.v2)Object.assign(state,{channels,rx,ch:p.ch,scan:p.scan});
      s.send(JSON.stringify(state));
    }
  }
  release(ch){
    clearTimeout(this.floors.get(ch)?.timer);
    this.floors.delete(ch);
    this.state();
  }
  watchdog(ch,f){
    clearTimeout(f.timer);
    f.timer=setTimeout(()=>this.release(ch),Math.min(3500,Math.max(1,f.end-Date.now())));
  }
  webSocketMessage(s,msg){
    const peer=this.peers.get(s),now=Date.now();
    if(!peer)return;
    if(now>=peer.until)return this.remove(s,4001);
    const ch=peer.ch||0,f=this.floors.get(ch);
    if(typeof msg==="string"&&/^tune:[0-3]:[01]$/.test(msg)){
      if(f?.socket===s||now-(peer.tuned||0)<150){s.send("tune-busy");return;}
      Object.assign(peer,{v2:true,ch:Number(msg[5]),scan:msg[7]==="1",tuned:now});
      delete peer.rx;
      s.serializeAttachment(peer);
      this.state();
      return;
    }
    if(peer.name==="supervisor"&&msg!=="listen"&&msg!=="ping")return;
    if(typeof msg==="string"&&msg.startsWith("ring:")&&msg.length<=45){
      if(now-(peer.called||0)<30000){s.send("cooldown");return;}
      peer.called=now;
      s.serializeAttachment(peer);
      let found=false;
      for(const [other,p] of this.peers){
        if(p.v2&&p.name===msg.slice(5)&&p.name!==peer.name&&p.name!=="supervisor"&&other.readyState===1){
          other.send(JSON.stringify({ring:peer.name,ch}));
          found=true;
        }
      }
      s.send(found?"ringing":"offline");
      return;
    }
    if(typeof msg==="string"){
      if(msg==="listen"||msg==="foreground"||msg==="probe"||msg==="cancel-probe"){
        if(msg==="listen")peer.listen=true;
        if(msg==="foreground"){peer.listen=false;delete peer.probe;}
        if(msg==="probe"&&peer.listen&&!peer.probe)peer.probe=now+90000;
        if(msg==="cancel-probe")delete peer.probe;
        peer.last=now;
        s.serializeAttachment(peer);
      }else if(msg==="ping"){
        if(now-peer.last>5000){peer.last=now;s.serializeAttachment(peer);}
        s.send("pong");
      }else if(msg==="take"){
        if(f||peer.scan||now-(peer.at||0)<500){s.send("busy");return;}
        peer.at=now;
        const floor={socket:s};
        this.floors.set(ch,floor);
        floor.end=now+45000;
        floor.budget=4;
        floor.creditAt=now;
        this.watchdog(ch,floor);
        this.state();
      }else if(msg==="drop"&&s===f?.socket)this.release(ch);
      return;
    }
    // Mono signed 16-bit PCM, 16 kHz, exactly 80 ms/frame. Limit bursts.
    if(s!==f?.socket||msg.byteLength!==2560)return;
    if(now>=f.end)return this.release(ch);
    f.budget=Math.min(5,f.budget+(now-f.creditAt)/78);
    f.creditAt=now;
    if(f.budget<1)return;
    f.budget--;
    this.watchdog(ch,f);
    for(const [other,p] of this.peers)if(other!==s&&other.readyState===1&&this.listening(p)===ch&&p.until>now)other.send(msg);
  }
  remove(s,code){
    const ch=this.peers.get(s)?.ch||0;
    if(!this.peers.delete(s))return;
    if(s.readyState<2)s.close(code,"");
    if(this.floors.get(ch)?.socket===s)this.release(ch);else this.state();
  }
  webSocketClose(s){this.remove(s,1000);}
  webSocketError(s){this.remove(s,1011);}
  async alarm(){
    const now=Date.now();
    for(const [s,p] of this.peers){
      if(now>=p.until||now-p.last>(p.listen?180000:65000)){this.remove(s,4001);continue;}
      // Private test, delivered once on the normal 30 s alarm. No audio stored.
      if(p.listen&&p.probe&&now>=p.probe){
        delete p.probe;
        s.serializeAttachment(p);
        if(s.readyState===1)s.send("probe");
      }
    }
    if(this.peers.size)await this.ctx.storage.setAlarm(Date.now()+30000);
  }
}
