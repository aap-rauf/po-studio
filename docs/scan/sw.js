const cacheName='po-mobile-store-v25';
const files=['./','index.html','scanner.css?v=25','phone.js?v=24','product-names.json','common.js','install.js','vendor/html5-qrcode.min.js','icon-192.png','icon-512.png','manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(files.map(file=>new Request(new URL(file,self.registration.scope),{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.delete('po-mobile-store-v24').then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
  e.respondWith(fetch(e.request,e.request.mode==='navigate'?{cache:'no-cache'}:{}).catch(()=>caches.match(e.request).then(hit=>hit || (e.request.mode==='navigate'?caches.match(new URL('./',self.registration.scope)):Response.error()))));
});