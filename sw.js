// Versionamento e aggiornamenti PWA. Cache esclusiva di questa applicazione.
const CACHE="turni-v28";
const SCOPE=new URL(self.registration.scope);
const HOME=new URL("index.html",SCOPE).href;
const FILE=["index.html","manifest.json","icon-192.png","icon-512.png","misericordialogo3.png"];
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
      if(res.ok&&FILE.some(name=>new URL(name,SCOPE).pathname===url.pathname)&&!url.search)await c.put(req,res.clone());
      return res;
    }catch(err){return (await c.match(req))||Response.error();}
  })());
});
