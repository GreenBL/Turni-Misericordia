import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import vm from "node:vm";
const root=new URL("../",import.meta.url),read=p=>readFileSync(new URL(p,root),"utf8");
execFileSync(process.execPath,[new URL("scripts/build-frontend.mjs",root).pathname,"--check"],{stdio:"inherit"});
const v=JSON.parse(read("version.json")),release="r"+String(v.version).padStart(4,"0"),prefix="assets/"+release+"/",html=read("index.html"),sw=read("sw.js"),js=read(prefix+"app.js");
new vm.Script(js);new vm.Script(read(prefix+"foundation.js"));new vm.Script(sw);new vm.Script(read(prefix+"registro.js"));
assert.ok(js.includes('const APP_BUILD="'+v.build+'"'));
assert.ok(sw.includes('const CACHE="turni-v'+v.version+'"'));
for(const name of ["early.css","app.css","app.js","foundation.css","foundation.js","registro.js","registro.css"]){assert.ok(html.includes(prefix+name));assert.ok(sw.includes('"'+prefix+name+'"'));assert.ok(read(prefix+name).length>0);}
for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
assert.ok(html.includes("user-scalable=no"));
assert.ok(html.includes("maximum-scale=1"));
assert.ok(html.includes("gesturestart"));
assert.ok(!read(prefix+"app.css").includes("touch-action:pan-x pan-y pinch-zoom"));
console.log("Static frontend regression checks passed");

// Native HTML selects must remain visible and keyboard-accessible inside native dialogs.
const pickerSrc=read("src/js/08-calendar-navigation.js").split("const pickerMap=new WeakMap();")[1].split("let pickerFrame=0;")[0];
const pickerTest=vm.createContext({});
vm.runInContext("const pickerMap=new WeakMap();"+pickerSrc,pickerTest);
const fake=(dialog,system)=>({isConnected:true,multiple:false,size:0,closest:()=>dialog?{}:null,hasAttribute:()=>system});
// No DOM creation allowed in this harness: the opt-outs must return before creating a trigger.
assert.doesNotThrow(()=>pickerTest.pickerSync(fake(true,false)));
assert.doesNotThrow(()=>pickerTest.pickerSync(fake(false,true)));
assert.match(html,/<select id="sup-sign-person" data-system-select required>/);
console.log("Native dialog selects: picker overlay bypass verified");
