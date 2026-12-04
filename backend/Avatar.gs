// Avatar cosmetici condivisi. Identità derivata dal token, mai dal client.
const AVATAR_LEVELS_={"initial":1,"shield":1,"ambulance":5,"robot":3,"crown":50};
const AVATAR_BONUSES_=[[5,50],[10,100],[15,100],[20,150],[25,150],[30,200],[40,200],[50,300],[60,200],[70,250],[75,300],[80,250],[90,300],[100,500]];
function avatarMap_(){
  const sh=getFoglio_().getParent().getSheetByName("AvatarVolontari"),out=Object.create(null);
  if(!sh)return out;
  const roster=ccConfig_().volontari;
  for(const r of profRows_(sh,2)){const n=String(r[0]).trim().toUpperCase(),id=String(r[1]).trim();if(roster.includes(n)&&Object.prototype.hasOwnProperty.call(AVATAR_LEVELS_,id))out[n]=id;}
  return out;
}
function avatarSave_(d,actor){
  if(!ccConfig_().volontari.includes(actor))throw Error("Accesso non autorizzato.");
  if(ccConfig_().manutenzione)throw Error("Sistema in manutenzione.");
  const id=d.avatar;
  if(typeof id!=="string"||!Object.prototype.hasOwnProperty.call(AVATAR_LEVELS_,id))throw Error("Avatar non valido.");
  if(AVATAR_LEVELS_[id]>1){
    const p=profSnapshot_().profili.find(x=>x.nome===actor);
    const total=Math.max(0,Math.floor(Number(p&&p.totale)||0));
    const xp=total*100+AVATAR_BONUSES_.reduce((sum,r)=>sum+(total>=r[0]?r[1]:0),0);
    const threshold=Math.round(11500*Math.pow((AVATAR_LEVELS_[id]-1)/99,.92)/10)*10;
    if(xp<threshold)throw Error("Avatar non ancora sbloccato.");
  }
  const sh=profSheet_("AvatarVolontari",["Volontario","Avatar","Ultimo aggiornamento"]);
  const rows=profRows_(sh,2),i=rows.findIndex(r=>String(r[0])===actor);
  sh.getRange(i<0?sh.getLastRow()+1:i+2,1,1,3).setValues([[actor,id,new Date()]]);
  SpreadsheetApp.flush();return {ok:true,avatar:id,avatars:avatarMap_()};
}
