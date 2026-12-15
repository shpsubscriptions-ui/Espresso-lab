/* Espresso Lab móvil — guarda la app en el teléfono para que funcione sin conexión.
   Si cambias algún archivo, sube VERSION (y el ?v= de index.html) para que el teléfono descargue la nueva versión. */
const VERSION = "espresso-lab-movil-1.13.1";
const V = "?v=1.13.1";
const ARCHIVOS = ["./", "index.html", "styles.css" + V, "app.js" + V, "diana-calc.js" + V, "diana-dibujo.js" + V,
  "datos-locales.js" + V, "movil.js" + V,
  "modelo-calc.js" + V, "modelo-pagina.js" + V, "modelo-ui.js" + V, "modelo.html", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

/* Al instalar, descarga TODOS los archivos saltándose la caché HTTP (así nunca mezcla versiones) */
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
/* Primero la red sin caché HTTP (para recibir actualizaciones); si no hay conexión, la copia guardada */
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    // (una petición de navegación no admite opciones: se pide su URL)
    fetch(e.request.mode === "navigate" ? e.request.url : e.request, { cache: "no-store" }).then(r => {
      if (r.ok) { const copia = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request).then(r => r || caches.match(e.request, { ignoreSearch: true }))
      .then(r => r || caches.match("index.html")))
  );
});
