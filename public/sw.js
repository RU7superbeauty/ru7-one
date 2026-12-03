// ru7.one service worker — v3 (2026-09-03)
// .js/.css: stale-while-revalidate (serve cache instantly, refresh in background) so a dictionary/script
//           change reaches old clients on their next visit without bumping ?v= everywhere.
// images/fonts: cache-first (immutable in practice).
// APIs / HTML: never cached here.
const CACHE='ru7-v3';
self.addEventListener('install',e=>{self.skipWaiting();});
self.addEventListener('activate',e=>{
  e.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))
      .then(()=>clients.claim())
  );
});
self.addEventListener('message',e=>{
  if(e.data&&e.data.type==='SKIP_WAITING')self.skipWaiting();
});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  if(url.origin!==location.origin)return;
  if(url.pathname.startsWith('/api/'))return;
  if(/\.(js|css)$/.test(url.pathname)){
    e.respondWith(caches.open(CACHE).then(async c=>{
      const cached=await c.match(e.request);
      const net=fetch(e.request).then(res=>{if(res.ok)c.put(e.request,res.clone());return res;}).catch(()=>null);
      if(cached){net.catch(()=>{});return cached;}
      const res=await net;
      return res||new Response('',{status:504});
    }));
    return;
  }
  if(/\.(jpg|jpeg|png|webp|svg|woff2?)$/.test(url.pathname)){
    e.respondWith(caches.open(CACHE).then(c=>c.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok)c.put(e.request,res.clone());return res;}))));
  }
});
