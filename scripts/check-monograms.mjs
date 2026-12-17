import vm from "node:vm";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=name=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
const source=read("src/js/07-startup-profile.js");
const model=source.slice(source.indexOf("const MONOGRAM_LEVELS="),source.indexOf("let customTab="));
const rewards=source.match(/^const CAREER_REWARDS=.*$/m)[0];
let total=0,saved="";
const context=vm.createContext({
 ccConfig_:()=>({volontari:["PARISI"]}),
 profSnapshot_:()=>({profili:[{nome:"PARISI",totale:total}]}),
 profSheet_:()=>({getLastRow:()=>1,getRange:()=>({setValues:rows=>{saved=rows[0][1];}})}),
 profRows_:()=>[],SpreadsheetApp:{flush(){}}
});
const api=vm.runInContext(read("backend/Avatar.gs")+"\n"+model+"\n"+rewards+`
 avatarCacheInvalidate_=()=>{};
 avatarMapRead_=()=>({});
 ({monogramFrom,avatarRequiredLevel_,save:avatar=>avatarSave_({avatar},"PARISI"),levels:MONOGRAM_LEVELS,
 xp:n=>n*100+CAREER_REWARDS.filter(r=>!r.metric&&n>=r.n).reduce((a,r)=>a+(r.bonus||0),0)})
`,context);
assert.equal(api.levels.length,36);
for(const invalid of ["mono:0:","mono:0:ABC","mono:36:A","mono:0:A1","mono:2:<","mono:0:RP\n","mono:00:A"]){
 assert.equal(api.monogramFrom(invalid),null);
 assert.throws(()=>api.save(invalid),/non valido/);
}
for(const [i,level] of api.levels.entries()){
 const id="mono:"+i+":RÈ";
 assert.equal(api.monogramFrom(id).level,level);
 assert.equal(api.avatarRequiredLevel_(id),level);
 const threshold=Math.round(11500*Math.pow((level-1)/99,.92)/10)*10;
 total=0;while(api.xp(total)<threshold)total++;
 if(total){total--;assert.throws(()=>api.save(id),/non ancora sbloccato/);total++;}
 api.save(id);assert.equal(saved,id);
}
api.save("initial");assert.equal(saved,"initial");
console.log("36 palette levels, validation and reset passed");
