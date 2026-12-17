import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

// Isolated Apps Script model. No real sessions or spreadsheet connections.
const now=Date.UTC(2026,11,17,12);
const key="a".repeat(43),name="AUTH_SESSION_V1_"+key;
const rows=new Map();
const props={
 getProperties:()=>Object.fromEntries(rows),
 getProperty:k=>rows.get(k),
 setProperty:(k,v)=>rows.set(k,v),
 deleteProperty:k=>rows.delete(k)
};
const context=vm.createContext({
 siriRemoveSession_:()=>{},Date:{now:()=>now},PropertiesService:{getScriptProperties:()=>props},
 ccConfig_:()=>({volontari:["DEMO"]})
});
const api=vm.runInContext(readFileSync(new URL("../backend/Auth.gs",import.meta.url),"utf8")+
 "\n({lookup:authLookupHash_,prune:authPrune_})",context);
function session(last,nome="DEMO"){rows.set(name,JSON.stringify({nome,last,role:"member"}));}
session(now-3600001);
assert.equal(api.lookup(key,true).nome,"DEMO");
assert.equal(JSON.parse(rows.get(name)).last,now);
session(now+1000);
assert.throws(()=>api.lookup(key,true),/temporaneamente/);
api.prune();
assert.ok(rows.has(name));
session(now-30*86400000);
assert.equal(api.lookup(key,true),null);
api.prune();
assert.ok(!rows.has(name));
session(now,"REMOVED");
assert.equal(api.lookup(key,true),null);
rows.clear();
assert.equal(api.lookup(key,true),null);
console.log("Session checks passed");
