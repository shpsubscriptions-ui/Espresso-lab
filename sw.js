/* Espresso Lab móvil — guarda la app en el teléfono para que funcione sin conexión.
   Si cambias algún archivo, sube VERSION para que el teléfono descargue la nueva versión. */
const VERSION = "espresso-lab-movil-1.10.2";
const ARCHIVOS = ["./", "index.html", "styles.css", "app.js", "diana-calc.js", "diana-dibujo.js", "datos-locales.js", "movil.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
/* Primero la red (para recibir actualizaciones); si no hay conexión, la copia guardada */
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).then(r => {
      const copia = r.clone();
      caches.open(VERSION).then(c => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("index.html")))
  );
});
