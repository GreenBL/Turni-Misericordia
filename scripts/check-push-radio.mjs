// Exercise the full Worker entry point locally. No outbound delivery.
import assert from "node:assert/strict";
import worker from "../integrations/radio/index.js";
const keys = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const raw = await crypto.subtle.exportKey("raw",keys.publicKey);
const env = {
  PUSH_TOKEN: "a".repeat(64),
  VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk",keys.privateKey)).d,
  VAPID_PUBLIC_KEY: Buffer.from(raw).toString("base64url"),
  VAPID_SUBJECT: "mailto:test@example.org",
  RADIO: {}
};
const local = "https://example.org";
const invoke = (path,options) => worker.fetch(new Request(local + path,options),env);
const subscription = {
  endpoint:"https://web.push.apple.com/test",
  keys:{p256dh:env.VAPID_PUBLIC_KEY,auth:Buffer.alloc(16,3).toString("base64url")}
};
const original = globalThis.fetch;
let sent;
try {
  globalThis.fetch = async (url,options)=>{
    assert.equal(url,subscription.endpoint);
    sent=options;
    return new Response(null,{status:201});
  };
  assert.deepEqual(await (await invoke("/radio/ready")).json(),{radio:1,background:1,multiDevice:3,supervisorRx:1});
  const unconfigured=await worker.fetch(new Request(local+"/radio/ready"),{...env,PUSH_TOKEN:""});
  assert.deepEqual(await unconfigured.json(),{radio:0,background:1,multiDevice:3,supervisorRx:1});
  assert.equal((await invoke("/send",{method:"POST"})).status,401);
  assert.equal((await invoke("/radio")).status,403);
  for(const tab of ["radio","turni","avvisi"]){
    sent=null;
    const res=await invoke("/send",{method:"POST",headers:{Authorization:"Bearer "+env.PUSH_TOKEN},
      body:JSON.stringify({subscription,payload:{title:"Test",body:"Test",tab}})});
    assert.equal((await res.json()).ok,true);
    assert.equal(sent.redirect,"manual");
    assert.equal(sent.headers.TTL,tab==="radio"?"120":"3600");
    assert.equal(sent.headers["Content-Encoding"],"aes128gcm");
    assert(sent.body.byteLength>86);
  }
} finally {globalThis.fetch=original;}
console.log("Worker OK: simulated radio, turni and avvisi push delivery");
