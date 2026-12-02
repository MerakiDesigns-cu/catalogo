/* Guarda la web en el móvil para que la próxima visita cargue al instante y funcione sin conexión.
   La versión la pone construir.py: cambia cada vez que cambian precios o páginas. */
var VERSION = "impresiona-__VERSION__";
var BASICO = ["./", "diseno/", "logos/impresiona-hueso.svg", "logos/m-minima.svg", "fuentes/nunito.woff2", "fuentes/quicksand.woff2", "manifest.webmanifest"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(BASICO); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== VERSION && k.indexOf("impresiona-") === 0; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function conTiempo(promesa, ms) {
  return new Promise(function (ok, mal) {
    var t = setTimeout(function () { mal(new Error("lento")); }, ms);
    promesa.then(function (r) { clearTimeout(t); ok(r); }, function (er) { clearTimeout(t); mal(er); });
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;

  // Páginas: primero la red (precios al día); si tarda más de 4 s o no hay conexión, la copia guardada.
  if (req.mode === "navigate") {
    var red = fetch(req).then(function (r) {
      var copia = r.clone();
      caches.open(VERSION).then(function (c) { c.put(req, copia); });
      return r;
    });
    e.respondWith(conTiempo(red, 4000).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (r) { return r || red; });
    }));
    return;
  }

  // Fotos, fuente e iconos: la copia guardada si existe; si no, se descargan y se guardan.
  e.respondWith(caches.match(req).then(function (r) {
    return r || fetch(req).then(function (resp) {
      if (resp.ok) { var copia = resp.clone(); caches.open(VERSION).then(function (c) { c.put(req, copia); }); }
      return resp;
    });
  }));
});
