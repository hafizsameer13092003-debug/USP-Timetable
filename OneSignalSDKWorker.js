// Push notifications (OneSignal). Keep this line first.
importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");

// Offline support: fresh data when online, last saved copy when offline
var CACHE = "usp-v1";
var SHELL = ["./", "index.html", "config.js", "manifest.json", "icon-192.png", "icon-512.png", "favicon-32.png"];
var HOSTS = /(^|\.)(script\.google\.com|docs\.google\.com|googleusercontent\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.onesignal\.com)$/;

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("fetch", function (e) {
  var r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || (u.origin !== location.origin && !HOSTS.test(u.hostname)) || u.pathname.indexOf("admin") > -1) return;
  u.searchParams.delete("_"); // ignore the cache-busting number
  var key = u.href;
  var net = fetch(r).then(function (res) {
    if (res.ok || res.type === "opaque") { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(key, copy); }); }
    return res;
  });
  var saved = function () {
    return caches.match(key).then(function (m) { return m || (r.mode === "navigate" ? caches.match("index.html") : undefined); });
  };
  // use the saved copy if the network fails or takes more than 5 seconds
  e.respondWith(new Promise(function (done, fail) {
    var t = setTimeout(function () { saved().then(function (m) { if (m) done(m); }); }, 5000);
    net.then(function (res) { clearTimeout(t); done(res); }).catch(function (err) {
      clearTimeout(t); saved().then(function (m) { if (m) done(m); else fail(err); });
    });
  }));
});
