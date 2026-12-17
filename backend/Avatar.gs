// Avatar cosmetici condivisi. Identità derivata dal token, mai dal client.
// Generated at deploy time from avatars/catalog.json; do not edit the allowlist manually.
const AVATAR_LEVELS_={"initial":1,"shield":1,"ambulance":5,"robot":3,"crown":50};
const AVATAR_BONUSES_=[[5,50],[10,100],[15,100],[20,150],[25,150],[30,200],[40,200],[50,300],[60,200],[70,250],[75,300],[80,250],[90,300],[100,500]];
const MONOGRAM_LEVELS_=[1,1,1,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,17,19,21,23,25,28,30,33,36,40,45,50,55,60,65,75,90,100];
function avatarRequiredLevel_(id){
  if(typeof id!=="string")return null;
  if(Object.prototype.hasOwnProperty.call(AVATAR_LEVELS_,id))return AVATAR_LEVELS_[id];
  const m=/^mono:(0|[1-9][0-9]?):[A-ZÀ-ÖØ-Þ]{1,2}$/.exec(id);
  return m&&m[0]===id?MONOGRAM_LEVELS_[Number(m[1])]||null:null;
}
function avatarMap_(){return avatarCachedMap_("avatar",avatarMapRead_);}
function avatarMapRead_(){
  const sh=getFoglio_().getParent().getSheetByName("AvatarVolontari"),out=Object.create(null);
  if(!sh)return out;
  const roster=ccConfig_().volontari;
  for(const r of profRows_(sh,2)){const n=String(r[0]).trim().toUpperCase(),id=String(r[1]).trim();if(roster.includes(n)&&avatarRequiredLevel_(id))out[n]=id;}
  return out;
}
function avatarSave_(d,actor){
  if(!ccConfig_().volontari.includes(actor))throw Error("Accesso non autorizzato.");
  if(ccConfig_().manutenzione)throw Error("Sistema in manutenzione.");
  const id=d.avatar;
  const level=avatarRequiredLevel_(id);
  if(!level)throw Error("Avatar non valido.");
  if(level>1){
    const p=profSnapshot_().profili.find(x=>x.nome===actor);
    const total=Math.max(0,Math.floor(Number(p&&p.totale)||0));
    const xp=total*100+AVATAR_BONUSES_.reduce((sum,r)=>sum+(total>=r[0]?r[1]:0),0);
    const threshold=Math.round(11500*Math.pow((level-1)/99,.92)/10)*10;
    if(xp<threshold)throw Error("Avatar non ancora sbloccato.");
  }
  const sh=profSheet_("AvatarVolontari",["Volontario","Avatar","Ultimo aggiornamento"]);
  const rows=profRows_(sh,2),i=rows.findIndex(r=>String(r[0])===actor);
  avatarCacheInvalidate_("avatar");
  sh.getRange(i<0?sh.getLastRow()+1:i+2,1,1,3).setValues([[actor,id,new Date()]]);
  SpreadsheetApp.flush();return {ok:true,avatar:id,avatars:avatarMapRead_()};
}

// Separate frame sheet avoids overwriting avatar selections from older clients.
const AVATAR_FRAME_REWARDS_={"first":{"frame":"common","n":1},"ten":{"frame":"rare","n":10},"eighteen":{"frame":"navy","n":18},"twentyfive":{"frame":"epic","n":25},"thirtyfive":{"frame":"teal","n":35},"fifty":{"frame":"legendary","n":50},"sixty":{"frame":"ember","n":60},"seventyfive":{"frame":"royal","n":75},"ninety":{"frame":"cosmic","n":90},"hundred":{"frame":"mythic","n":100}};
function avatarFrameMap_(){return avatarCachedMap_("frame",avatarFrameMapRead_);}
function avatarFrameMapRead_(){
 const sh=getFoglio_().getParent().getSheetByName("CorniciVolontari"),out=Object.create(null);if(!sh)return out;
 const roster=ccConfig_().volontari;for(const r of profRows_(sh,2)){const n=String(r[0]).trim().toUpperCase(),id=String(r[1]).trim();if(roster.includes(n)&&(id===""||Object.prototype.hasOwnProperty.call(AVATAR_FRAME_REWARDS_,id)))out[n]=id;}return out;
}
function avatarFrameSave_(d,actor){
 if(!ccConfig_().volontari.includes(actor))throw Error("Accesso non autorizzato.");if(ccConfig_().manutenzione)throw Error("Sistema in manutenzione.");
 const key=d.frame;if(typeof key!=="string"||(key!==""&&!Object.prototype.hasOwnProperty.call(AVATAR_FRAME_REWARDS_,key)))throw Error("Cornice non valida.");
 if(key){const p=profSnapshot_().profili.find(x=>x.nome===actor);if(!p||Number(p.totale)<AVATAR_FRAME_REWARDS_[key].n)throw Error("Cornice non ancora sbloccata.");}
 const sh=profSheet_("CorniciVolontari",["Volontario","Cornice","Ultimo aggiornamento"]),rows=profRows_(sh,2),i=rows.findIndex(r=>String(r[0]).trim().toUpperCase()===actor);
 avatarCacheInvalidate_("frame");
 sh.getRange(i<0?sh.getLastRow()+1:i+2,1,1,3).setValues([[actor,key,new Date()]]);SpreadsheetApp.flush();return {ok:true,frame:key,avatarFrames:avatarFrameMapRead_()};
}

// Independent cosmetic cache, scoped to roster and invalidated before writes.
function avatarCacheKey_(kind){return "cosmetics-v1-"+kind+"-"+authHash_(JSON.stringify([ccConfig_().volontari,proprieta_().getProperty("COSMETICS_EPOCH_"+kind)||""]));}
function avatarCacheInvalidate_(kind){proprieta_().setProperty("COSMETICS_EPOCH_"+kind,Utilities.getUuid());}
function avatarCachedMap_(kind,read){
  let cache,key;try{cache=CacheService.getScriptCache();key=avatarCacheKey_(kind);const raw=cache.get(key);if(raw)return JSON.parse(raw);}catch(e){}
  const out=read();try{if(cache&&key)cache.put(key,JSON.stringify(out),120);}catch(e){}return out;
}
