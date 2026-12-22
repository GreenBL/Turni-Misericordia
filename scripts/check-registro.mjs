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
 Utilities:{formatDate:()=>"2026-12-22"},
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

const audit=(days,start="2026-09-18",today="2026-09-25")=>ctx.registroRegolarita(days,start,today);
const work=(signed,type="Servizio")=>({value:{type,signed,slots:[[540,780]]}});
let reg=Object.fromEntries(["18","19","20","21","22","23","24"].map(d=>["2026-09-"+d,work(0,"Riposo")]));
for(const d of ["18","21","22","23","24"])reg["2026-09-"+d]=work(300);
assert.equal(audit(reg).status,"regular");
assert.equal(audit(reg).weeks["2026-09-21"].minutes,1200);
reg["2026-09-25"]=work(600); // oggi non conta
assert.equal(audit(reg).status,"regular");
reg["2026-09-24"]=work(180,"Formazione");
assert.equal(audit(reg).status,"regular");
reg["2026-09-24"]=work(179);
assert.equal(audit(reg).status,"irregular");
assert.equal(audit(reg).entries["2026-09-24"].issue,"low");
reg["2026-09-24"]=work(301);
assert.equal(audit(reg).entries["2026-09-24"].issue,"high");
reg["2026-09-24"]=work(null);
assert.equal(audit(reg).status,"pending");
assert.equal(audit(reg).unsigned,1);
delete reg["2026-09-23"];
assert.equal(audit(reg).missing,1);
reg["2026-09-23"]=work(0);
assert.equal(audit(reg).status,"irregular");
assert.equal(audit(reg).daily,1);
const cross=Object.fromEntries(["2026-09-28","2026-09-29","2026-09-30","2026-10-01","2026-10-02"].map(d=>[d,work(300)]));
assert.equal(audit(cross,"2026-09-28","2026-10-03").status,"regular");
assert.equal(audit(cross,"2026-09-28","2026-10-03").weeks["2026-09-28"].minutes,1500);
cross["2026-10-03"]=work(180);
const over=audit(cross,"2026-09-28","2026-10-04");
assert.equal(over.weekly,1);assert.equal(over.daily,0);assert.equal(over.status,"irregular");
assert.equal(audit({},"2026-09-18","2026-09-18").status,"empty");
console.log("Regolarità: date passate, firme, soglie inclusive, riposi, settimane tra mesi e anomalie verificate");

// Periodo mobile: cambio mese e anno, storico escluso, oggi escluso.
assert.equal(ctx.registroPeriodo("2026-12-22"),"2026-11-01");
assert.equal(ctx.registroPeriodo("2027-01-01"),"2026-12-01");
assert.equal(ctx.registroPeriodo("2026-10-01"),"2026-09-18");
const rolling={"2026-10-31":work(600),"2026-11-01":work(300),"2026-11-02":work(300),"2026-12-01":work(600)};
const recent=audit(rolling,ctx.registroPeriodo("2026-12-01"),"2026-12-01");
assert.equal(recent.checked,30);
assert.equal(recent.daily,0);
assert.equal(recent.weeks["2026-10-26"].minutes,300);
assert.equal(recent.entries["2026-10-31"],undefined);
assert.equal(recent.entries["2026-12-01"],undefined);
console.log("Periodo mobile: mese precedente e corrente, esclusione storico e oggi verificati");


// Riepilogo di tutti i volontari: stesso esito del frontend, anche con anomalie + incompletezze.
const names=["REGOLARE","INCOMPLETO","IRREGOLARE","SETTIMANA","VUOTO"];
const today="2026-12-22",start=ctx.registroPeriodo(today);
const rest={type:"Riposo",slots:[],note:"",signed:null};
const service=n=>({type:"Servizio",slots:[[540,780]],note:"",signed:n});
const data=Object.fromEntries(names.map(name=>[name,{}]));
for(let date=start;date<today;date=ctx.registroOffset(date,1))
  for(const name of names.slice(0,4))data[name][date]={value:{...rest}};
data.INCOMPLETO["2026-12-21"]={value:service(null)};
delete data.IRREGOLARE["2026-12-20"];
data.IRREGOLARE["2026-12-21"]={value:service(301)};
delete data.SETTIMANA["2026-12-20"];
for(let n=14;n<=19;n++)data.SETTIMANA["2026-12-"+n]={value:service(300)};
data.REGOLARE["2026-10-31"]={value:service(600)};
data.REGOLARE[today]={value:service(600)};
const rosterRows=Object.entries(data).flatMap(([name,days])=>Object.entries(days).map(([date,d])=>[name,"D"+date,JSON.stringify(d.value),1]));
const statuses=server.registroStati_(names,rosterRows,today);
for(const name of names)assert.equal(statuses.states[name],audit(data[name],start,today).status,name);
assert.equal(statuses.states.REGOLARE,"regular");
assert.equal(statuses.states.INCOMPLETO,"pending");
assert.equal(statuses.states.IRREGOLARE,"irregular");
assert.equal(statuses.states.SETTIMANA,"irregular");
assert.equal(statuses.states.VUOTO,"pending");
assert.equal(call("registro_read").regolarita.states.PARISI,"pending");
const badDay={date:"2026-12-21",rev:2,value:service(301)};
const afterImport=call("registro_import",{entries:[badDay],overwrite:true});
assert.equal(afterImport.regolarita.states.PARISI,"irregular");
assert.equal(afterImport.regolarita.states.ALTRO,"pending");
assert.equal(call("registro_read").regolarita.states.PARISI,"irregular");
console.log("Stati dropdown: parità frontend/backend, priorità anomalie, accesso admin e aggiornamento dopo import verificati");

const manual=(type,slots,signed,rev=0)=>JSON.parse(JSON.stringify(ctx.registroManualEntry("PARISI","2026-12-21",type,slots,signed,"",rev)));
assert.deepEqual(manual("Servizio",[["09:00","13:00"]],"04:00",7),{...valid.entries[0],rev:7});
assert.equal(manual("Servizio",[["20:00","00:00"]],"").value.slots[0][1],1440);
assert.equal(manual("Servizio",[["09:00","13:00"]],"").value.signed,null);
assert.deepEqual(manual("Riposo",[["",""]],"").value.slots,[]);
assert.throws(()=>manual("Servizio",[["09:00",""]],"04:00"));
assert.throws(()=>manual("Servizio",[["09:00","13:00"],["12:00","14:00"]],"04:00"));
assert.throws(()=>manual("Servizio",[["09:00","13:00"]],"4"));
console.log("Modulo rapido: payload condiviso, revisione, riposi, firme e validazione intervalli verificati");

// Firma desktop: autorizzazione lato server, oggi soltanto, nessuna sovrascrittura.
const sig={azione:"registro_firma_supervisore",nome:"PARISI",date:"2026-12-22",entrata:"09:00",uscita:"13:00"};
const before=writes;
const sign=(extra={},role="supervisor",actor="supervisor")=>server.registroFirmaSupervisore_({...sig,...extra,_authRole:role},actor);
for(const role of ["admin","member","moderator","guest"])assert.throws(()=>sign({},role));
assert.throws(()=>sign({},"supervisor","PARISI"));
assert.throws(()=>sign({date:"2026-12-21"}));
assert.throws(()=>sign({nome:"NON_VALIDO"}));
assert.throws(()=>sign({uscita:"08:00"}));
assert.equal(writes,before);
assert.equal(sign().ok,true);
assert.equal(writes,before+1);
const persisted=rows.find(r=>r[0]==="PARISI"&&r[1]==="D2026-12-22");
assert.equal(JSON.parse(persisted[2]).signed,240);
assert.equal(sign().unchanged,true);
assert.equal(writes,before+1);
assert.throws(()=>sign({uscita:"14:00"}));
assert.equal(writes,before+1);
rows.push(["ALTRO","D2026-12-22",JSON.stringify({type:"Formazione",slots:[[540,780]],note:"Corso",signed:null}),5,new Date()]);
assert.equal(sign({nome:"ALTRO"}).ok,true);
const completed=rows.find(r=>r[0]==="ALTRO"&&r[1]==="D2026-12-22");
assert.equal(completed[3],6);assert.deepEqual(JSON.parse(completed[2]),{type:"Formazione",slots:[[540,780]],note:"Corso",signed:240});
assert.equal(call("registro_read").days["2026-12-22"].value.signed,240);
assert.throws(()=>call("registro_read",{},"supervisor"));
// Exercise authenticated dispatch using a controlled session, including spoofed client role.
vm.runInContext(read("backend/Auth.gs"),server);
vm.runInContext('authSessionHash_=()=> "mock";authLookupHash_=()=>mockSession;perfAuthorize_=()=>{};perfStateInvalidate_=()=>{};authRole_=n=>n==="PARISI"?"admin":n==="guest"?"guest":"member";',server);
server.mockSession={nome:"supervisor",role:"supervisor"};
assert.equal(server.authGate_({...sig,_authRole:"admin"}).reply.unchanged,true);
assert.equal(server.authGate_({azione:"registro_read"}).reply.ok,false);
for(const [nome,role] of [["PARISI","member"],["ALTRO","member"],["guest","guest"]]){
 server.mockSession={nome,role};assert.throws(()=>server.authGate_({...sig,_authRole:"supervisor"}));
}
server.mockSession=null;assert.equal(server.authGate_(sig).reply.authRequired,true);
assert.ok(read("index.html").indexOf('id="sup-sign-dialog"')<read("index.html").indexOf('assets/r'+String(JSON.parse(read("version.json")).version).padStart(4,'0')+'/foundation.js'));
console.log("Firma supervisore: ruolo autenticato, accesso esclusivo, idempotenza, oggi, conflitti, note e import amministrativo verificati");
