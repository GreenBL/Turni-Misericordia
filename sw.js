// Versionamento e aggiornamenti PWA. Cache esclusiva di questa applicazione.
const CACHE="turni-v378";
const SCOPE=new URL(self.registration.scope);
const HOME=new URL("index.html",SCOPE).href;
const FILE=["index.html","assets/r0378/foundation.css","assets/r0378/foundation.js","assets/r0378/early.css","assets/r0378/app.css","assets/r0378/app.js","assets/r0378/radio-mic.js","assets/r0378/registro.js","assets/r0378/registro.css","manifest.json","icon-192.png","icon-512.png","icon-maskable-512.png","apple-touch-icon.png","misericordialogo3.png","notification-badge-v209.png","avatars/catalog.json"];
const AVATAR_CATALOG=new URL("avatars/catalog.json",SCOPE).href;
// The catalog is the only source of avatar assets. Precache missing images in small batches.
async function cacheAvatarCatalog(cache,response){
  try{
    const j=await response.json();
    if(!Array.isArray(j.avatars))return;
    const names=[...new Set(j.avatars.map(a=>a?.file).filter(n=>typeof n==="string"&&/^[a-zA-Z0-9_-]+\.png$/i.test(n)))];
    for(let i=0;i<names.length;i+=6){
      await Promise.allSettled(names.slice(i,i+6).map(async name=>{
        const url=new URL("avatars/"+name,SCOPE).href;
        if(await cache.match(url))return;
        const res=await fetch(url,{cache:"no-cache"});
        if(res.ok)await cache.put(url,res);
      }));
    }
  }catch(e){/* An optional avatar must not prevent the PWA from working. */}
}
self.addEventListener("install",e=>{
  e.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    await Promise.all(FILE.map(async name=>{
      const url=new URL(name,SCOPE);
      const res=await fetch(url.href,{cache:"no-store"});
      if(!res.ok)throw Error("Installazione incompleta: "+name);
      // During a rolling deployment HTML and the worker can reach the CDN out of order.
      if(name==="index.html"){
        const html=await res.clone().text();
        if(!FILE.filter(path=>path.startsWith("assets/")).every(path=>html.includes('"'+path+'"')))
          throw Error("Versione dell’interfaccia incoerente");
      }
      await c.put(url.href,res);
    }));
    // The catalog fetch warms optional avatars after startup. Do not block activation on them.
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
  if(url.pathname===new URL(AVATAR_CATALOG).pathname){
    const result=(async()=>{
      const c=await caches.open(CACHE);
      try{
        const res=await fetch(req,{cache:"no-cache"});
        if(!res.ok)return {response:(await c.match(AVATAR_CATALOG))||res,warm:Promise.resolve()};
        // Clone before returning the original response to the page.
        const warmSource=res.clone();
        const warm=c.put(AVATAR_CATALOG,res.clone()).then(()=>cacheAvatarCatalog(c,warmSource)).catch(()=>{});
        return {response:res,warm};
      }catch(e){return {response:(await c.match(AVATAR_CATALOG))||Response.error(),warm:Promise.resolve()};}
    })();
    e.respondWith(result.then(r=>r.response));e.waitUntil(result.then(r=>r.warm));
    return;
  }
  // Immutable release assets: never mix cached CSS/JS with a different build.
  if(/^assets\/r\d+\/(?:early\.css|(?:app|foundation|registro)\.(?:css|js))$/.test(url.pathname.slice(SCOPE.pathname.length))&&!url.search){
    e.respondWith((async()=>{const c=await caches.open(CACHE);const hit=await c.match(req);if(hit)return hit;return fetch(req,{cache:"no-cache"});})());return;
  }
  if(req.mode==="navigate"){
    e.respondWith((async()=>{
      // Keep the installed HTML paired with the assets verified during install.
      // An online navigation can see a newer release before its worker takes over.
      const home=url.pathname===SCOPE.pathname||url.pathname===new URL(HOME).pathname;
      const controller=new AbortController();
      const timer=home?setTimeout(()=>controller.abort(),6000):null;
      let response;
      try{
        response=await fetch(req,{cache:"no-store",signal:controller.signal});
        if(!home||response.status<500)return response;
      }catch(err){
        if(!home)throw err;
      }finally{clearTimeout(timer);}
      const c=await caches.open(CACHE);
      return (await c.match(HOME))||response||new Response("Connessione non disponibile.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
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
  e.waitUntil(self.registration.showNotification(title,{body,icon:new URL("icon-192.png",SCOPE).href,badge:new URL("notification-badge-v209.png",SCOPE).href,tag:typeof d.tag==="string"?d.tag.slice(0,80):"turni",data:{tab:typeof d.tag==="string"&&d.tag.startsWith("radio-")?"radio":["avvisi","radio"].includes(d.tab)?d.tab:"turni"}}));
});
self.addEventListener("notificationclick",e=>{
  e.notification.close();
  const url=new URL("./",SCOPE);if(["avvisi","radio"].includes(e.notification.data?.tab))url.hash=e.notification.data.tab;
  e.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const client=clients.find(c=>{const u=new URL(c.url);return u.origin===SCOPE.origin&&u.pathname.startsWith(SCOPE.pathname);});
    if(client){try{await client.focus();if(url.hash==="#radio")client.postMessage({type:"open-radio"});return;}catch(err){}}
    await self.clients.openWindow(url.href);
  })());
});
