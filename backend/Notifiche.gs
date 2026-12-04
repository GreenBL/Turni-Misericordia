function notifyStaff_(){return ccConfig_().volontari.filter(n=>["admin","moderator"].includes(authRole_(n)));}
function notifyCandidates_(raw){try{const a=JSON.parse(String(raw||"[]"));return Array.isArray(a)?[...new Set(a.filter(n=>typeof n==="string"))]:[];}catch(e){return [];}}
function notifyValidateDay_(d){if(!Number.isInteger(d)||d<0||d>6)throw Error("Giorno non valido.");const day=new Date(settimanaAttiva_()+"T12:00:00Z");day.setUTCDate(day.getUTCDate()+d);if(day.toISOString().slice(0,10)<serviziOggi_())throw Error("Giorno trascorso.");}
function notifyServiceEvents_(before,after){
 const out=[],old=new Map(before.map(s=>[s.id,s])),next=new Map(after.map(s=>[s.id,s]));
 for(const id of new Set([...old.keys(),...next.keys()])){
 const a=old.get(id),b=next.get(id),x=a?a.volontari:[],y=b?b.volontari:[];
 const event=(title,s,names)=>{if(names.length)out.push(["servizi",title+" · "+pushData_(s.data,true),"Ore "+s.ora,"turni",names]);};
 if(b)event("Sei stato aggiunto a un servizio",b,y.filter(n=>!x.includes(n)));
 if(a)event(b?"Sei stato rimosso da un servizio":"Servizio annullato",a,x.filter(n=>!y.includes(n)));
 if(a&&b&&(a.data!==b.data||a.ora!==b.ora))event("Orario servizio aggiornato",b,y.filter(n=>x.includes(n)));
 }return out;
}
function notifyRead_(){
 const sh=getFoglio_().getParent().getSheetByName("RegistroNotifiche"),rows=sh&&sh.getLastRow()>1?sh.getRange(Math.max(2,sh.getLastRow()-29),1,Math.min(30,sh.getLastRow()-1),8).getValues():[];
 const props=authProps_().getProperties(),roster=ccConfig_().volontari,counts=Object.fromEntries(roster.map(n=>[n,0]));
 for(const k of Object.keys(props))if(k.startsWith(PUSH_PREFIX_)){const r=authReadRecord_(props[k]);if(authPushRecordActive_(r,props,roster,Date.now()))counts[authReadRecord_(props[AUTH_S_+r.authSession]).nome]++;}
 return {ok:true,configured:pushConfigurato_(),volontari:roster,counts,history:rows.reverse().map(r=>({date:new Date(r[0]).toISOString(),actor:String(r[1]),title:String(r[2]),target:String(r[3]),devices:Number(r[4]),accepted:Number(r[5]),failed:Number(r[6]),status:String(r[7])}))};
}
function notifyPrepare_(d,actor){
 if(!pushConfigurato_()||ccConfig_().manutenzione)throw Error("Invio non disponibile.");
 const title=String(d.title||"").trim(),body=String(d.body||"").trim(),roster=ccConfig_().volontari;if(!title||title.length>90||!body||body.length>200)throw Error("Titolo o messaggio non valido.");
 let dest;if(d.mode==="all")dest=roster;else if(d.mode==="staff")dest=notifyStaff_();else if(d.mode==="selected"){if(!Array.isArray(d.names)||d.names.some(n=>!roster.includes(n)))throw Error("Destinatari non validi.");dest=d.names;}else if(d.mode==="shift"){if(d.settimana!==settimanaAttiva_()||!/^([0-6])-[MP]$/.test(String(d.shift)))throw Error("Turno non valido.");dest=leggiStato_(getFoglio_()).slot[d.shift]||[];}else throw Error("Destinatari non validi.");
 dest=[...new Set(dest)];if(!dest.length)throw Error("Nessun destinatario.");
 const p=authProps_(),key="NOTIFY_MANUAL_LAST_"+actor,now=Date.now();if(now-Number(p.getProperty(key)||0)<15000)throw Error("Attendi prima di inviare nuovamente.");p.setProperty(key,String(now));return {actor,title,body,dest,tab:d.tab==="avvisi"?"avvisi":"turni"};
}
function notifySend_(job){
 let result;try{result=pushBroadcast_("manuale",job.title,job.body,job.tab,job.dest);}catch(e){result={devices:0,accepted:0,failed:0,error:true};}
 let logged=false;const lock=LockService.getScriptLock();if(lock.tryLock(5000)){try{const sh=profSheet_("RegistroNotifiche",["Data","Mittente","Titolo","Destinatari","Dispositivi","Accettati","Falliti","Stato"]);sh.appendRow([new Date(),job.actor,sicuraCella_(job.title),job.dest.join(", "),result.devices,result.accepted,result.failed,result.error?"Esito incerto":result.failed?"Parziale":"Completato"]);logged=true;}catch(e){console.warn("Registro non disponibile");}finally{lock.releaseLock();}}
 return {ok:true,uncertain:!!result.error,recipients:job.dest.length,logged,...result};
}