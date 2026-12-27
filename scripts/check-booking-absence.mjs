import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=file=>readFileSync(new URL("../backend/"+file+".gs",import.meta.url),"utf8");
const ctx=vm.createContext({});
const validator=source("Code").match(/function validaTurni_\([\s\S]*?\n\}/)[0];
vm.runInContext([source("Settimane"),source("Disponibilita"),validator].join("\n"),ctx);
const week="2027-01-04",props=new Map([["DISP_ASS_"+week,JSON.stringify({1:{B:"Permesso"},4:{A:"Malattia"}})],["DISP_FESTIVI",'["2027-01-09"]']]);
let keys=["0-M"],writes=0,fail=false;
Object.assign(ctx,{
  settimaneSottoLock_:()=>({prossima:week,aperte:true}),
  proprieta_:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)}),
  ccConfig_:()=>({chiusi:["0-M"],capacita:1}),
  normalizza_:n=>n,getFoglioPrenotazioni_:()=>({}),
  leggiStato_:()=>({per:{A:{turni:keys}},orari:{},slot:{"0-M":["A"],"1-P":[],"2-M":["B"],"3-M":[]}}),
  scriviTurniVolontario_(sh,st,n,turni){if(fail)throw Error("write");writes++;keys=turni;},
  SpreadsheetApp:{flush(){}}
});
function save(assenze,turni=[],base="[]",baseline='[["0-M",""]]'){
  ctx.disponibilitaMemo_={};
  return ctx.prenotazioniSalvaSottoLock_({settimana:week,turni,baseline,assenze,assenzeBase:base,volontario:"B"},"A");
}
for(const bad of [[0],[4],[5],[7],[1,1],["2"],null])assert.throws(()=>save(bad));
assert.throws(()=>save([1],["1-P"]));
assert.equal(save([1],["2-M"]).ok,false);
assert.equal(save([1]).prenotazioni.disponibilita.assenze[1].A,"Assenza");
assert.equal(save([1]).ok,true); // retry
assert.equal(save([3]).ok,false); // another device has a stale snapshot
assert.equal(save(undefined).prenotazioni.disponibilita.assenze[1].A,"Assenza");
assert.equal(writes,0);
fail=true;
assert.throws(()=>save([],["1-P"],"[1]"),/write/);
assert.equal(JSON.parse(props.get("DISP_ASS_"+week))[1].A,"Assenza");
fail=false;
const final=save([],["1-P"],"[1]").prenotazioni;
assert.deepEqual([...final.miei].sort(),["0-M","1-P"]);
assert.equal(final.disponibilita.assenze[1].A,undefined);
assert.equal(final.disponibilita.assenze[1].B,"Permesso");
assert.equal(final.disponibilita.assenze[4].A,"Malattia");
console.log("Booking absence: locked shifts, protected absences, conflicts, retries and removal passed");
