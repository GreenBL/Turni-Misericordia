import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const ctx=vm.createContext({});
vm.runInContext(read("src/js/registro.js").split("window.registroOpen=")[0],ctx);
const sample={volontario:"PARISI",giornate:[{data:"2026-12-21",tipo:"Servizio",intervalli:[["09:00","13:00"]],oreFirmate:"04:00"}]};
const parse=j=>JSON.parse(JSON.stringify(ctx.registroParse(JSON.stringify(j))));
const valid=parse(sample);
assert.deepEqual(valid.entries[0].value,{type:"Servizio",slots:[[540,780]],note:"",signed:240});
for(const bad of [
 {...sample,giornate:[{...sample.giornate[0],data:"2026-02-30"}]},
 {...sample,giornate:[sample.giornate[0],sample.giornate[0]]},
 {...sample,giornate:[{...sample.giornate[0],intervalli:[["09:00",null]]}]},
 {...sample,giornate:[{...sample.giornate[0],intervalli:[["09:00","13:00"],["12:00","14:00"]]}]}
])assert.throws(()=>parse(bad));
let rows=[["ALTRO","D2026-12-21",JSON.stringify(valid.entries[0].value),1,new Date()]],writes=0;
const sheet={getLastRow:()=>rows.length+1,getMaxRows:()=>1000,getRange:(r,c,n)=>({getValues:()=>rows.map(x=>[...x]),setValues:r=>{writes++;rows=r.map(x=>[...x]);}})};
const server=vm.createContext({
 authRequireRole_:(d,roles)=>{if(!roles.includes(d._authRole))throw Error("denied");},
 ccConfig_:()=>({volontari:["PARISI","ALTRO"],manutenzione:false}),
 getFoglio_:()=>({getParent:()=>({getSheetByName:()=>sheet})}),
 SpreadsheetApp:{flush(){}}
});
vm.runInContext(read("backend/Registro.gs"),server);
const call=(azione,extra={},role="admin")=>server.registroAzione_({azione,nome:"PARISI",_authRole:role,...extra},"PARISI");
assert.throws(()=>call("registro_read",{},"member"));
assert.throws(()=>call("registro_import",{},"moderator"));
assert.throws(()=>call("registro_save"));
assert.equal(call("registro_read").volontari.length,2);
const entries=valid.entries.map(e=>({...e,rev:0}));
assert.throws(()=>call("registro_import",{entries:[...entries,{date:"2026-12-22",rev:0,value:{...entries[0].value,slots:[[540,null]]}}]}));
assert.equal(writes,0);
assert.equal(call("registro_import",{entries}).imported,1);
assert.equal(writes,1);
assert.equal(rows[0][0],"ALTRO");
assert.equal(call("registro_import",{entries}).unchanged,1);
assert.equal(writes,1);
const changed=[{...entries[0],value:{...entries[0].value,note:"Correzione"}}];
assert.equal(call("registro_import",{entries:changed,overwrite:true}).conflict,true);
changed[0].rev=1;
assert.throws(()=>call("registro_import",{entries:changed}));
assert.equal(writes,1);
assert.equal(call("registro_import",{entries:changed,overwrite:true}).imported,1);
assert.equal(writes,2);
console.log("Registro: formato, ruoli, validazione completa, conflitti, overwrite e retry verificati");
