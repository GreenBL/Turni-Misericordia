import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHmac} from "node:crypto";
import vm from "node:vm";
import {RadioRoom} from "../integrations/radio/room.js";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const secret="b".repeat(64),props=new Map([["PUSH_TOKEN",secret]]);
let locked=false,ready=0,recipient;
const mock={
  LockService:{getScriptLock:()=>({waitLock(){locked=true;},releaseLock(){locked=false;}})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
  authPushGuard_(d){assert.equal(d._authSession,"auth");},
  authLookupHash_:()=>({nome:"ANA"}),
  ccConfig_:()=>({volontari:["ANA","LUCA","MARCO"]}),
  Utilities:{Charset:{UTF_8:"utf8"},base64EncodeWebSafe:v=>Buffer.from(v).toString("base64url"),
    computeHmacSha256Signature:(msg,key)=>createHmac("sha256",key).update(msg).digest()},
  UrlFetchApp:{fetch(url){assert(url.endsWith("/radio/ready"));assert(!locked);
    return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({radio:ready})};}}
};
vm.runInNewContext(read("backend/Push.gs"),mock);
mock.pushBroadcast_=(type,title,body,tab,list)=>{assert(!locked);assert.equal(tab,"radio");recipient=list.join(",");return {accepted:1};};
const member={_authSession:"auth",name:"LUCA",azione:"push_radio_join"};
assert(mock.pushAzione_(member).radioPending);
ready=1;
assert.throws(()=>mock.pushAzione_({...member,_authSession:""}));
const {ticket,name}=mock.pushAzione_(member);
assert.equal(name,"ANA");
const verify=vm.runInNewContext(read("integrations/radio/index.js").split("const bytes=")[1].replace(/^/,"const bytes=").split("export default")[0]+"\nauthorize",{TextEncoder,TextDecoder,crypto,atob});
const req=t=>({headers:{get:()=>"radio-v1, "+t}});
assert.equal(await verify(req(ticket),{PUSH_TOKEN:secret}),name);
assert.equal(await verify(req(ticket),{PUSH_TOKEN:"a".repeat(64)}),undefined);
const call={...member,azione:"push_radio_call",online:["LUCA"]};
assert.equal(mock.pushAzione_(call).accepted,1);
assert.equal(recipient,"MARCO");
assert.throws(()=>mock.pushAzione_(call),/Attendi/);
assert(!locked);

function peer(name){
  return {readyState:1,serializeAttachment(p){this.saved={...p}},deserializeAttachment:()=>({name,until:Date.now()+10000}),send(m){this.sent.push(m);},sent:[],close(){this.readyState=3;}};
}
const a=peer("A"),b=peer("B"),room=new RadioRoom({getWebSockets:()=>[a,b]});
const frame=new ArrayBuffer(2560);
room.webSocketMessage(a,"take");
room.webSocketMessage(b,"take");
assert.equal(b.sent.at(-1),"busy");
room.webSocketMessage(b,frame);
assert(!a.sent.includes(frame));
room.webSocketMessage(a,frame);
assert.equal(b.sent.at(-1),frame);
room.webSocketMessage(a,"drop");
room.webSocketMessage(a,frame);
assert.equal(b.sent.filter(m=>m===frame).length,1);
room.webSocketMessage(b,"take");
assert.equal(room.tx,b);
room.webSocketClose(b);
assert.equal(room.tx,null);
assert.deepEqual(JSON.parse(a.sent.at(-1)),{members:["A"],speaker:"",transmitting:false,devices:1});
const v=JSON.parse(read("version.json"));
const path="assets/r"+String(v.version).padStart(4,"0")+"/radio-mic.js";
assert(read("index.html").includes(path)&&read("sw.js").includes(path));
console.log("Radio OK: readiness, signed identity, invitation cooldown, floor control, disconnect and worklet.");

const c=peer("C"),e=peer("E");
const trial=new RadioRoom({getWebSockets:()=>[c,e],storage:{setAlarm:async()=>{}}});
trial.webSocketMessage(c,"listen");
trial.webSocketMessage(c,"probe");
assert(c.saved.probe>Date.now()+89000);
trial.webSocketMessage(c,"cancel-probe");
assert(!c.saved.probe);
trial.webSocketMessage(c,"probe");
Object.assign(trial.peers.get(c),{last:Date.now()-95000,probe:Date.now()-1});
await trial.alarm();
await trial.alarm();
assert.deepEqual(c.sent,["probe"]);
assert(!c.saved.probe);
assert.deepEqual(e.sent,[]);
trial.webSocketMessage(c,"probe");
trial.webSocketMessage(c,"foreground");
assert(!c.saved.listen&&!c.saved.probe);
console.log("Radio background OK");

const phone=peer("ANA"),desktop=peer("ANA"),tablet=peer("ANA");
const multi=new RadioRoom({getWebSockets:()=>[phone,desktop,tablet]});
const status=s=>JSON.parse(s.sent.at(-1));
assert.equal((await multi.fetch(new Request("https://room/radio",{headers:{"X-Member":"ANA"}}))).status,429);
multi.webSocketMessage(phone,"take");
assert.equal(status(phone).transmitting,true);
assert.deepEqual(status(desktop),{members:["ANA"],speaker:"ANA",devices:3,transmitting:false});
multi.webSocketMessage(desktop,"take");
assert.equal(desktop.sent.at(-1),"busy");
multi.webSocketMessage(desktop,"drop");
multi.webSocketMessage(phone,frame);
assert.equal(desktop.sent.at(-1),frame);
assert(!phone.sent.includes(frame));
multi.webSocketClose(phone);
assert.equal(status(desktop).devices,2);
assert.equal(status(desktop).speaker,"");
multi.webSocketMessage(desktop,"take");
assert.equal(status(desktop).transmitting,true);
multi.webSocketMessage(desktop,"drop");
const desk=peer("supervisor"),mobile=peer("ANA");
const channel=new RadioRoom({getWebSockets:()=>[desk,mobile]});
channel.webSocketMessage(desk,"take");
channel.webSocketMessage(desk,frame);
assert.equal(channel.tx,null);
assert(!mobile.sent.includes(frame));
channel.webSocketMessage(mobile,"take");
channel.webSocketMessage(mobile,frame);
assert.equal(desk.sent.at(-1),frame);
channel.webSocketMessage(mobile,"drop");
mock.authLookupHash_=()=>({nome:"supervisor",role:"supervisor"});
mock.authSupervisor_=r=>r.role==="supervisor";
assert(mock.pushAzione_(member).radioPending);
mock.UrlFetchApp.fetch=()=>({getResponseCode:()=>200,getContentText:()=>'{"radio":1,"supervisorRx":1}'});
assert.equal(mock.pushAzione_(member).name,"supervisor");
assert.throws(()=>mock.pushAzione_(call),/Solo ascolto/);
console.log("Radio multi-device + supervisor RX OK");

// Concurrent channels, legacy listeners and scanner handover.
const base=peer("BASE"),crew=peer("CREW"),other=peer("OTHER"),scanner=peer("supervisor"),legacy=peer("OLD");
const channels=new RadioRoom({getWebSockets:()=>[base,crew,other,scanner,legacy]});
const post=(p,m)=>channels.webSocketMessage(p,m);
post(base,"tune:0:0");post(crew,"tune:2:0");post(other,"tune:2:0");post(scanner,"tune:0:1");
post(crew,"take");post(base,"take");
assert.equal(status(scanner).rx,2);
assert.equal(status(legacy).speaker,"BASE");
assert.equal(status(other).speaker,"CREW");
post(crew,frame);
assert.equal(scanner.sent.at(-1),frame);
assert.equal(other.sent.at(-1),frame);
assert(!base.sent.includes(frame)&&!legacy.sent.includes(frame));
const second=frame.slice(0);
post(base,second);
assert(!scanner.sent.includes(second)&&!other.sent.includes(second));
assert.equal(legacy.sent.at(-1),second);
post(crew,"drop");
assert.equal(status(scanner).rx,0);
post(base,second);
assert.equal(scanner.sent.at(-1),second);
post(base,"drop");
post(scanner,"take");assert.equal(channels.floors.size,0);
post(crew,"ring:BASE");
assert.deepEqual(status(base),{ring:"CREW",ch:2});
assert.equal(crew.sent.at(-1),"ringing");
post(crew,"ring:BASE");assert.equal(crew.sent.at(-1),"cooldown");
post(other,"tune:9:0");assert.equal(channels.peers.get(other).ch,2);
channels.peers.get(other).tuned=0;
post(other,"tune:2:1");post(other,"take");assert.equal(other.sent.at(-1),"busy");
mock.authLookupHash_=()=>({nome:"ANA"});
props.delete("RADIO_LAST_CALL");
assert.equal(mock.pushAzione_({...call,target:"LUCA",channel:2}).accepted,1);
assert.equal(recipient,"LUCA");
props.delete("RADIO_LAST_CALL");
assert.equal(mock.pushAzione_({...call,target:"UNKNOWN"}).accepted,0);
console.log("Channels, scanning, directed rings and targeted push OK");

// Exercise the actual microphone worklet with both common device rates.
for(const sampleRate of [44100,48000]){
  let Mic;
  const packets=[];
  const context={sampleRate,registerProcessor(id,ctor){Mic=ctor;},
    AudioWorkletProcessor:class{port={postMessage:buffer=>packets.push(new Int16Array(buffer))};}};
  vm.runInNewContext(read(path),context);
  const mic=new Mic();
  const post=data=>mic.port.onmessage({data});
  const tone=Float32Array.from({length:sampleRate*2},(_,i)=>.45*Math.sin(2*Math.PI*220*i/sampleRate));
  function feed(samples){
    for(let i=0;i<samples.length;i+=128)mic.process([[samples.subarray(i,i+128)]]);
  }
  for(const pitch of [-6,-3,0,3,6]){
    packets.length=0;
    post({live:true,pitch});
    feed(tone);
    assert.equal(packets.length,25);
    assert(packets.every(x=>x.length===1280));
    const out=Int16Array.from(packets.flatMap(x=>[...x]));
    let crossings=0;
    for(let i=3200;i<out.length;i++)if(out[i-1]<0&&out[i]>=0)crossings++;
    const hz=crossings/1.8,expected=220*2**(pitch/12);
    assert(Math.abs(hz-expected)<2,`pitch ${pitch} at ${sampleRate}: ${hz} vs ${expected}`);
    post(false);
  }
  packets.length=0;
  post({live:true,pitch:-4});
  feed(tone.subarray(0,sampleRate*.04));
  post({pitch:5});
  feed(tone.subarray(0,sampleRate*.04));
  assert.equal(packets.length,1);
  post(false);
  feed(tone);
  assert.equal(packets.length,1);
  post({live:true,pitch:6});
  feed(new Float32Array(sampleRate*.08));
  assert(packets[1].every(x=>x===0));
}
console.log("Mic pitch, fixed packet duration, live adjustment and PTT reset OK");
