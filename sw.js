// Versionamento e aggiornamenti PWA. Cache esclusiva di questa applicazione.
const CACHE="turni-v242";
const SCOPE=new URL(self.registration.scope);
const HOME=new URL("index.html",SCOPE).href;
const FILE=["index.html","manifest.json","icon-192.png","icon-512.png","misericordialogo3.png","notification-badge-v209.png","avatars/catalog.json","avatars/shield.png","avatars/ambulance.png","avatars/robot.png","avatars/crown.png"];
self.addEventListener("install",e=>{
  e.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    await Promise.all(FILE.map(async name=>{
      const url=new URL(name,SCOPE);
      const res=await fetch(url.href,{cache:"no-store"});
      if(!res.ok)throw Error("Installazione incompleta: "+name);
      await c.put(url.href,res);
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener("message",e=>{if(e.data&&e.data.type==="SKIP_WAITING")e.waitUntil(self.skipWaiting());});
self.addEventListener("activate",e=>{
  e.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>/^turni-v\d+$/.test(k)&&k!==CACHE).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",e=>{
  const req=e.request,url=new URL(req.url);
  if(req.method!=="GET"||url.origin!==SCOPE.origin||!url.pathname.startsWith(SCOPE.pathname))return;
  if(url.pathname===new URL("version.json",SCOPE).pathname){
    e.respondWith(fetch(req,{cache:"no-store"}));return;
  }
  if(req.mode==="navigate"){
    e.respondWith((async()=>{
      try{
        const res=await fetch(req,{cache:"no-store"});
        if(res.ok&&(url.pathname===SCOPE.pathname||url.pathname===new URL(HOME).pathname)){
          const c=await caches.open(CACHE);await c.put(HOME,res.clone());
        }
        return res;
      }catch(err){
        const c=await caches.open(CACHE);
        return (await c.match(HOME))||new Response("Connessione non disponibile.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
      }
    })());return;
  }
  e.respondWith((async()=>{
    const c=await caches.open(CACHE);
    try{
      const res=await fetch(req,{cache:"no-cache"});
      if(res.ok&&(FILE.some(name=>new URL(name,SCOPE).pathname===url.pathname)||/^avatars\/[a-zA-Z0-9_-]+\.png$/.test(url.pathname.slice(SCOPE.pathname.length)))&&!url.search)await c.put(req,res.clone());
      return res;
    }catch(err){return (await c.match(req))||Response.error();}
  })());
});

self.addEventListener("push",e=>{
  let d={};try{d=e.data?e.data.json():{};}catch(err){}
  const title=typeof d.title==="string"?d.title.slice(0,100):"Turni Misericordia";
  const body=typeof d.body==="string"?d.body.slice(0,500):"È disponibile un aggiornamento.";
  e.waitUntil(self.registration.showNotification(title,{body,icon:new URL("icon-192.png",SCOPE).href,badge:new URL("notification-badge-v209.png",SCOPE).href,tag:typeof d.tag==="string"?d.tag.slice(0,80):"turni",data:{tab:d.tab==="avvisi"?"avvisi":"turni"}}));
});
self.addEventListener("notificationclick",e=>{
  e.notification.close();
  const url=new URL("./",SCOPE);if(e.notification.data?.tab==="avvisi")url.hash="avvisi";
  e.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const client=clients.find(c=>{const u=new URL(c.url);return u.origin===SCOPE.origin&&u.pathname.startsWith(SCOPE.pathname);});
    if(client){try{await client.focus();return;}catch(err){}}
    await self.clients.openWindow(url.href);
  })());
});
