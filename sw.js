// Keeps the app's own files on the phone so it opens fast and works with a weak signal.
// Data always comes fresh from the Google Sheet when there is a connection.
var CACHE = 'monarch-v82';
var FILES = ['./', 'index.html', 'style.css', 'app.js', 'drawings.js', 'config.js', 'manifest.webmanifest', 'inventory.webmanifest',
  'icons/logo-white.png', 'icons/truck.png', 'icons/icon-192.png', 'icons/favicon-32.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // never cache the Google data calls
  if (/\/video\//.test(url.pathname)) return; // how-to videos stream straight from the site (phones ask for them in pieces)
  // network first, but on a weak signal don't wait more than 3 seconds before using the saved copy
  // no-cache = always check GitHub for a newer copy (otherwise the browser may reuse an old one for up to 10 minutes)
  var net = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(function (res) {
    var copy = res.clone();
    caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return res;
  });
  var saved = function () { return caches.match(e.request, { ignoreSearch: true }); };
  e.respondWith(new Promise(function (resolve) {
    var done = false;
    var finish = function (r) { if (!done && r) { done = true; resolve(r); } };
    var timer = setTimeout(function () { saved().then(finish); }, 3000);
    net.then(function (r) { clearTimeout(timer); finish(r); }).catch(function () {
      clearTimeout(timer); saved().then(function (r) { finish(r); if (!done) net.then(finish, function () { resolve(Response.error()); }); });
    });
  }));
});

// Phone notifications (6.11): show what the Sheet sent; a tap opens the app on that part of it.
self.addEventListener('push', function (e) {
  var d = {}; try { d = e.data.json(); } catch (x) { /* shown without details */ }
  e.waitUntil(self.registration.showNotification(d.t || 'Monarch Live', { body: d.b || 'Open the app to see what’s new.', icon: 'icons/icon-192.png', data: { go: d.go || '' } }));
});
self.addEventListener('notificationclick', function (e) {
  var go = (e.notification.data || {}).go || '';
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    var app = list.filter(function (c) { return /\/(index\.html)?$/.test(new URL(c.url).pathname); })[0];
    if (!app) return self.clients.openWindow('./' + (go ? '?go=' + encodeURIComponent(go) : ''));
    app.postMessage({ go: go });
    return app.focus();
  }));
});
