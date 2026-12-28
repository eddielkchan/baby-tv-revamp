const CACHE='baby-tv-shell-v2-20261227';
const FILES=['./','index.html','css/app.css','js/bootstrap.js','js/storage.js','js/app.js','js/cloud.js','js/settings.js','data/catalog.json','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('baby-tv-shell-')&&key!==CACHE).map(key=>caches.delete(key))))));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
  // Serve a coherent shell release; do not cache YouTube, Supabase, or auth requests.
  if(event.request.mode==='navigate'){
    event.respondWith(caches.match(new URL('index.html',self.registration.scope)).then(response=>response||fetch(event.request)));return;
  }
  event.respondWith(caches.match(event.request).then(response=>response||fetch(event.request)));
});
