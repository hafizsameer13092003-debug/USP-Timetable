/* USP Timetable worker: OneSignal push + offline cache (ek hi worker, taake dono saath chalein) */
try{importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js")}catch(e){}
var CACHE="usp-tt-v1";
self.addEventListener("install",function(e){
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function(c){
    return Promise.all(["./","icon-192.png","icon-512.png","favicon-32.png","manifest.json"].map(function(u){
      return fetch(new Request(u,{cache:"reload"})).then(function(r){if(r.ok)return c.put(u,r)}).catch(function(){});
    }));
  }));
});
self.addEventListener("activate",function(e){
  e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k.indexOf("usp-tt-")===0&&k!==CACHE}).map(function(k){return caches.delete(k)}))}).then(function(){return self.clients.claim()}));
});
self.addEventListener("fetch",function(e){
  var r=e.request;if(r.method!=="GET")return;
  var u=new URL(r.url);if(u.origin!==location.origin)return;
  if(r.mode==="navigate"){
    e.respondWith(fetch(r.url,{cache:"no-cache",credentials:"same-origin"}).then(function(res){
      if(res&&res.ok){var cp=res.clone();caches.open(CACHE).then(function(c){c.put("./",cp)})}
      return res;
    }).catch(function(){return caches.match("./").then(function(m){return m||Response.error()})}));
    return;
  }
  if(/\.(png|ico|json|webmanifest)$/.test(u.pathname)){
    e.respondWith(caches.match(r).then(function(m){
      var net=fetch(r).then(function(res){if(res&&res.ok){var cp=res.clone();caches.open(CACHE).then(function(c){c.put(r,cp)})}return res}).catch(function(){return m});
      return m||net;
    }));
  }
});
