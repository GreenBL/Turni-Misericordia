// One half-duplex channel. Only membership metadata survives hibernation.
export class RadioRoom {
  constructor(ctx){
    this.ctx=ctx;
    this.peers=new Map(ctx.getWebSockets().map(s=>[s,s.deserializeAttachment()]));
    this.tx=null;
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
    const counts=new Map();
    for(const {name} of this.peers.values())counts.set(name,(counts.get(name)||0)+1);
    const members=[...counts.keys()],speaker=this.peers.get(this.tx)?.name||"";
    // Only the socket holding the floor may start its microphone.
    for(const [s,p] of this.peers)if(s.readyState===1){
      s.send(JSON.stringify({members,speaker,transmitting:this.tx===s,devices:counts.get(p.name)}));
    }
  }
  release(){
    clearTimeout(this.timer);
    this.tx=null;
    this.state();
  }
  watchdog(){
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.release(),Math.min(3500,Math.max(1,this.end-Date.now())));
  }
  webSocketMessage(s,msg){
    const peer=this.peers.get(s),now=Date.now();
    if(!peer)return;
    // The signed supervisor identity can only subscribe and keep the socket alive.
    if(peer.name==="supervisor"&&msg!=="listen"&&msg!=="ping")return;
    if(now>=peer.until)return this.remove(s,4001);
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
        if(this.tx||now-(peer.at||0)<500){s.send("busy");return;}
        peer.at=now;
        this.tx=s;
        this.end=now+45000;
        this.budget=4;
        this.creditAt=now;
        this.watchdog();
        this.state();
      }else if(msg==="drop"&&s===this.tx)this.release();
      return;
    }
    // Mono signed 16-bit PCM, 16 kHz, exactly 80 ms/frame. Limit bursts.
    if(s!==this.tx||msg.byteLength!==2560)return;
    if(now>=this.end)return this.release();
    this.budget=Math.min(5,this.budget+(now-this.creditAt)/78);
    this.creditAt=now;
    if(this.budget<1)return;
    this.budget--;
    this.watchdog();
    for(const other of this.peers.keys())if(other!==s&&other.readyState===1)other.send(msg);
  }
  remove(s,code){
    if(!this.peers.delete(s))return;
    if(s.readyState<2)s.close(code,"");
    if(this.tx===s)this.release();else this.state();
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
