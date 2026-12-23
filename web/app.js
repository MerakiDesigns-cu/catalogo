/* Catálogo ImpresionA: carrito y pedido por WhatsApp. Sin dependencias. */
(function () {
  "use strict";
  var C = window.CAT, N = C.negocio;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var cup = function (n) { return n + " CUP"; };
  var norm = function (s) { return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); };
  var img = function (f) { return "img/" + f + ".webp"; };
  // Miniatura de 320 px (la genera construir.py) para tarjetas y carrito; la ficha usa la de 480 px.
  // Las promociones con fecha («hasta») desaparecen al pasar su último día, aunque la web no se haya vuelto a construir
  var hoyHabana = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Havana" }).format(new Date());
  C.productos = C.productos.filter(function (p) { return !p.hasta || p.hasta >= hoyHabana; });
  var mini = function (f) { return C.miniaturas ? "img/mini/" + f + ".webp" : img(f); };
  // Al abrir un producto: foto de 800 px si la hay (solo se descarga entonces), si no la de 480 px.
  var GRANDES = {};
  (C.grandes || []).forEach(function (f) { GRANDES[f] = 1; });
  var grande = function (f) { return GRANDES[f] ? "img/grande/" + f + ".webp" : img(f); };
  var fotoTarjeta = function (f) { return 'src="' + mini(f) + '"'; };

  // Sin prototipo: un enlace como #constructor o #__proto__ no se confunde con un producto.
  var P = Object.create(null), CATS = Object.create(null);
  C.productos.forEach(function (p) { P[p.id] = p; });
  C.categorias.forEach(function (c) { CATS[c.id] = c; });

  /* ---------- almacenamiento local (puede no estar disponible) ---------- */
  function leer(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function escribir(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } }

  var S = leer("impresiona.pedido", null) || {};
  // Daniel (18/12): al enviar el pedido, el carrito se queda guardado 1 hora por si el mensaje de WhatsApp no llegó
  // a salir; así el cliente vuelve, lo encuentra y lo envía de nuevo. Pasada la hora, se vacía solo (si el cliente
  // no lo ha tocado desde que lo envió; si lo ha cambiado, es un pedido nuevo y se conserva).
  var HORA = 36e5;
  function firmaCarrito() { return JSON.stringify((S.lineas || []).map(function (l) { return [l.k, l.q]; })); }
  function caducarEnviado() {
    if (!S.enviado || Date.now() - S.enviado <= HORA) return;
    var igual = S.firma === firmaCarrito();
    S = igual ? { lineas: [], entrega: S.entrega } : { lineas: S.lineas, entrega: S.entrega, nota: S.nota };
    escribir("impresiona.pedido", S);
  }
  S.lineas = (S.lineas || []).filter(function (l) { return P[l.id] && P[l.id].v[l.vi]; });
  caducarEnviado();
  S.entrega = S.entrega || (N.domicilio ? "domicilio" : "recogida");
  var CLIENTE = leer("impresiona.cliente", {});
  function guardar() { escribir("impresiona.pedido", S); pintarBarra(); }

  /* ---------- precios ---------- */
  function varianteDe(l) { var v = P[l.id].v[l.vi]; return l.ex && v.ex ? v.ex : v; }
  function unidad(l) { return varianteDe(l).cup; }
  function pct(v) { return v.antes ? Math.round((1 - v.cup / v.antes) * 100) : 0; }
  function nombreLinea(l) {
    var p = P[l.id], v = p.v[l.vi], t = p.nombre;
    if (v.n) t += " · " + v.n;
    if (l.ex) t += " · Express";
    return t;
  }

  function calcular() {
    var total = 0, piezas = 0;
    var filas = S.lineas.map(function (l) {
      var importe = unidad(l) * l.q;
      total += importe; piezas += l.q;
      return { l: l, importe: importe };
    });
    return { filas: filas, total: total, piezas: piezas };
  }

  /* ---------- horario ---------- */
  function abierto() {
    var h = N.horario || {};
    if (h.modo === "cerrado") return false;
    if (h.modo !== "rangos") return true;
    try {
      var partes = new Intl.DateTimeFormat("en-US", { timeZone: "America/Havana", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
      var o = {}; partes.forEach(function (p) { o[p.type] = p.value; });
      var dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(o.weekday);
      var hora = (o.hour === "24" ? "00" : o.hour) + ":" + o.minute;
      return (h.rangos || []).some(function (r) { return r.dias.indexOf(dia) >= 0 && hora >= r.desde && hora < r.hasta; });
    } catch (e) { return true; }
  }

  /* ---------- portada, categorías y tarjetas ---------- */
  function precioHTML(v, desde) {
    return '<div class="precio">' + (desde ? "<small>desde</small>" : "") + "<b>" + cup(v.cup) + "</b>" +
      (v.antes ? "<s>" + v.antes + '<span class="mon"> CUP</span></s>' : "") + "</div>";
  }
  function masBarato(p) {
    return p.v.reduce(function (a, b) { return b.cup < a.cup ? b : a; });
  }
  // "30×45 cm (XL)" → "XL"; si no hay paréntesis, el nombre entero ("12 stickers").
  function nombreCorto(n) { var m = /\(([^)]+)\)/.exec(n || ""); return m ? m[1] : n; }
  // Al abrir un producto sin opción elegida, sale marcada la que está en oferta.
  function opcionInicial(p) {
    var b = masBarato(p);
    if (pct(b)) return p.v.indexOf(b);
    for (var i = 0; i < p.v.length; i++) if (p.v[i].antes) return i;
    return 0;
  }
  function promocion(x) {
    // width y height (los mide construir.py) reservan el hueco de cada imagen: la página no salta al cargar
    var medidas = function (f) { var m = (C.medidas || {})[f]; return m ? ' width="' + m[0] + '" height="' + m[1] + '"' : ""; };
    var foto = function (f, i) { return '<img src="img/promos/' + esc(f) + '.webp" alt="' + (i ? "" : "Promoción: " + esc(x.titulo)) + '"' + medidas(f) + ' loading="lazy" decoding="async">'; };
    return '<article class="promo-colab">' +
      '<div class="promo-logos"><img src="logos/meraki-horizontal.svg" alt="Meraki Designs" width="143" height="56">' + (x.logo ? '<b aria-hidden="true">×</b><img src="img/promos/' + esc(x.logo) + '.webp" alt="' + esc(x.socio) + '"' + medidas(x.logo) + ">" : "") + "</div>" +
      "<h3>" + esc(x.titulo) + "</h3>" + (x.texto ? "<p>" + esc(x.texto) + "</p>" : "") +
      '<div class="promo-fotos n' + x.fotos.length + '">' + x.fotos.map(foto).join("") + "</div>" +
      '<div class="promo-precios">' + (x.precios || []).map(function (q) {
        return "<p><span>" + esc(q.et) + "</span><b>" + (q.antes ? "<s>" + cup(q.antes) + "</s> " : "") + (q.cup.length > 1 ? "de " + q.cup[0] + " a " + cup(q.cup[1]) : cup(q.cup[0])) + "</b></p>";
      }).join("") + (x.hasta ? "<small>Hasta el " + x.hasta.slice(8) + "/" + x.hasta.slice(5, 7) + "</small>" : "") + "</div>" +
      "<ul>" + x.puntos.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" +
      '<a class="boton"' + (x.producto && !x.elegir ? ' href="#' + esc(x.producto) + '"' : '') + (x.producto && !x.elegir ? "" : ' target="_blank" rel="noopener"') + (x.elegir ? ' data-elegir="' + esc(x.id) + '" href="#promociones"' : ' href="https://api.whatsapp.com/send?phone=' + N.whatsapp + "&text=" + encodeURIComponent(x.mensaje) + '"') + '>Haz tu pedido aquí</a>' +
      (x.instagram ? '<small>En colaboración con <a target="_blank" rel="noopener" href="https://instagram.com/' + esc(x.instagram) + '">@' + esc(x.instagram) + "</a></small>" : "") +
      (x.hasta ? '<p class="promo-cuenta" data-fin="' + esc(x.hasta) + '"><span>Esta oferta termina en</span> <b></b></p>' : "") + "</article>";
  }
  // Cuenta atrás de cada promoción: hasta el final del último día (hora de La Habana, UTC-5)
  var relojPromos = null;
  function contadores() {
    var els = $$(".promo-cuenta");
    if (relojPromos) clearInterval(relojPromos);
    if (!els.length) return;
    var dos = function (n) { return (n < 10 ? "0" : "") + n; };
    var tic = function () {
      els.forEach(function (e) {
        var fin = Date.parse(e.getAttribute("data-fin") + "T23:59:59-05:00"), s = Math.floor((fin - Date.now()) / 1000);
        if (s <= 0) { e.closest(".promo-colab").classList.add("oculto"); return; }
        var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
        $("b", e).textContent = (d ? d + (d === 1 ? " día " : " días ") : "") + dos(h) + " h " + dos(m) + " min " + dos(s % 60) + " s";
      });
    };
    tic();
    relojPromos = setInterval(tic, 1000);
  }
  // «Haz tu pedido aquí» de las pulseras: se elige póster (álbum o canción) y tamaño, y el pedido sale por WhatsApp
  function elegirPromo(x) {
    var tipo = function (idp, titulo, nota) {
      var p = P[idp];
      if (!p) return "";
      return '<section class="promo-tipo"><img src="' + mini(p.lista || p.foto) + '" alt="" width="84" height="84">' +
        "<div><h3>" + titulo + "</h3><small>" + nota + '</small><div class="promo-tamanos">' + p.v.map(function (v, i) {
          return '<button type="button" class="opcion-promo" data-op="' + idp + "/" + i + '"><span>' + esc(v.n.replace(/\s*\(XL\)/, " XL")) + "</span><b>" + cup(v.cup) + "</b></button>";
        }).join("") + "</div></div></section>";
    };
    abrirHoja('<div class="cuerpo promo-elegir">' +
      '<div class="promo-intro"><img src="img/promos/pulsera-guitarra.webp" alt=""><div><b>Tu pulsera, a juego</b><span>Elige el póster y le hacemos una pulsera con sus colores. Pulsera: de ' +
      cup(x.precios[0].cup[0]) + " a " + cup(x.precios[0].cup[1]) + ", aparte del póster.</span></div></div>" +
      '<p class="promo-paso"><i>1</i> ¿Qué póster quieres?</p>' +
      tipo("poster-album", "Álbum", "Portada y canciones") + tipo("spotify", "Canción", "Estilo reproductor de Spotify") +
      '<p class="promo-paso"><i>2</i> ¿Solo colgantes?</p>' +
      '<button type="button" class="opcion-promo colgantes" data-op="colgantes"><img src="img/promos/colgantes.webp" alt=""><span>Colgantes con inicial<small>Para regalar a los dos</small></span><b>' + cup(x.precios[1].cup[0]) + "</b></button>" +
      '<p class="promo-pie">Al tocar una opción se abre WhatsApp con tu pedido listo para enviar.</p></div>', "Haz tu pedido");
    $$("#capa .opcion-promo").forEach(function (b) {
      b.addEventListener("click", function () {
        var op = b.getAttribute("data-op").split("/"), txt;
        if (op[0] === "colgantes") { quitarHoja(); abiertaPorNosotros = false; ir("#colgantes-moon"); return; }
        else txt = "pulsera + póster " + (op[0] === "spotify" ? "de canción (Spotify)" : "de álbum") + " " + P[op[0]].v[+op[1]].n;
        window.open("https://api.whatsapp.com/send?phone=" + N.whatsapp + "&text=" + encodeURIComponent("Holaa, quiero la promoción de " + txt + " (colaboración con Handmade by Moon) 🎶"), "_blank", "noopener");
      });
    });
  }
  function tarjeta(p) {
    var v = masBarato(p), ofertas = p.v.filter(function (x) { return x.antes; });
    var maximo = Math.max.apply(null, ofertas.map(pct).concat(0));
    // "Agotado" va sobre la foto; la etiqueta de oferta va bajo el precio para no tapar el diseño.
    var pild = p.agotado ? '<span class="pildora gris">Agotado</span>' : "";
    var etiqueta = p.agotado ? ""
      : pct(v) ? "Ahorra " + pct(v) + " %"
      : ofertas.length === 1 ? "Oferta en " + esc(nombreCorto(ofertas[0].n))
      : ofertas.length ? "Ahorra hasta " + maximo + " %" : "";
    var oferta = !p.agotado && ofertas.length;
    return '<a class="tarjeta' + (p.agotado ? " agotado" : "") + (oferta ? " oferta" : "") + '" href="#' + p.id + '" data-buscar="' +
      esc(norm(p.nombre + " " + p.desc + " " + CATS[p.cat].nombre)) + '">' +
      '<div class="marco"><img class="foto" ' + fotoTarjeta(p.lista || p.foto) + ' alt="' + (p.cat === "posters-xl" ? "Póster XL de " : "Foto de ") + esc(p.nombre) + '" loading="lazy" decoding="async" width="480" height="480">' + pild +
      '</div><div class="info">' + (p.etq ? '<span class="pildora promo">' + esc(p.etq) + "</span>" : "") + "<h3>" + esc(p.nombre) + "</h3>" + precioHTML(v, p.v.length > 1) +
      (etiqueta ? '<span class="pildora en-tarjeta">' + etiqueta + "</span>" : "") + "</div>" +
      "</a>";
  }

  // Encabezados animados: cada dibujo se descarga solo cuando su sección se acerca, y la animación
  // arranca una sola vez, cuando ya se ve la mitad. Sin IntersectionObserver, se muestra quieto.
  var MODESTO = (navigator.deviceMemory && navigator.deviceMemory <= 2) ||
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) ||
    (navigator.connection && navigator.connection.saveData) || /[?&]ligero\b/.test(location.search);
  function encabezadosAnimados() {
    $$(".cabecera-animada").forEach(animarCabecera);
  }
  function animarCabecera(cab) {
    var caja = $(".anim", cab);
    function cargar() {
      return fetch(caja.getAttribute("data-svg")).then(function (r) { return r.ok ? r.text() : ""; })
        .then(function (t) { caja.innerHTML = t; }).catch(function () {});
    }
    if (!("IntersectionObserver" in window)) { cargar().then(function () { cab.classList.add("quieta"); }); return; }
    var cargando = null;
    // Móviles modestos (2 GB de memoria o menos, 2 núcleos) o con ahorro de datos: el dibujo terminado,
    // quieto. Así la animación nunca frena el desplazamiento en un teléfono antiguo.
    if (MODESTO) {
      var cercaQuieta = new IntersectionObserver(function (es) {
        if (!es[0].isIntersecting) return;
        cercaQuieta.disconnect();
        cargar().then(function () { cab.classList.add("quieta"); });
      }, { rootMargin: "600px 0px" });
      cercaQuieta.observe(cab);
      return;
    }
    var cerca = new IntersectionObserver(function (es) {
      if (es[0].isIntersecting && !cargando) { cargando = cargar(); cerca.disconnect(); }
    }, { rootMargin: "600px 0px" });
    var visto = new IntersectionObserver(function (es) {
      if (!es[0].isIntersecting) return;
      visto.disconnect();
      (cargando || (cargando = cargar())).then(function () { cab.classList.add("ver"); });
    }, { threshold: 0.5 });
    cerca.observe(cab); visto.observe(cab);
  }

  // Flechas de las filas deslizables (en el ordenador; en el móvil se desliza con el dedo).
  function prepararFila(env) {
    var fila = $(".fila", env), izq = $(".izq", env), der = $(".der", env);
    function mover(signo) {
      var quieto = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      fila.scrollBy({ left: signo * fila.clientWidth * 0.85, behavior: quieto ? "auto" : "smooth" });
    }
    function estado() {
      izq.disabled = fila.scrollLeft < 4;
      der.disabled = fila.scrollLeft + fila.clientWidth > fila.scrollWidth - 4;
    }
    izq.addEventListener("click", function () { mover(-1); });
    der.addEventListener("click", function () { mover(1); });
    fila.addEventListener("scroll", estado, { passive: true });
    estado();
  }

  /* ---------- portada: carrusel de ofertas ----------
     La primera diapositiva es el abanico de tres pósters XL en stock; las demás, el producto solo (recortado
     de su ficha, en img/portada/, con fondo transparente; si no hay recorte, la miniatura de la ficha), su
     nombre, su precio y una pegatina. Qué ofertas salen lo decide construir.py cada semana (C.portada): las
     fijadas en la app de gestión, el más vendido, una Express y otras en oferta que rotan.
     Cambia sola cada 4,5 s (solo opacidad y transform). Se detiene si la portada no se ve, si la
     pestaña está oculta o si el cliente toca un punto. La foto de cada diapositiva se descarga justo antes
     de mostrarse. Una diapositiva cuyo producto no exista se salta. */
  function mesaDeOfertas() {
    var mesa = $("#mesa"), diapos = [];
    var xl = C.productos.filter(function (p) { return p.cat === "posters-xl" && p.foto; }).slice(0, 3);
    if (xl.length === 3) {
      diapos.push('<div class="diapo abanico">' + xl.map(function (p, i) {
        return '<a class="impreso i' + i + '" href="#' + p.id + '" tabindex="-1"><img src="' + mini(p.foto) +
          '" alt="" width="200" height="300" decoding="async"' + (i === 1 ? ' fetchpriority="high"' : "") + "></a>";
      }).join("") + '<span class="pegatina">Ya<br>impresos</span></div>');
    }
    (C.portada || []).forEach(function (o) {
      var p = P[o.id], v = p && p.v[o.vi];
      if (!v) return;
      var precio = o.ex && v.ex ? v.ex : v;
      var foto = o.recorte ? '<img data-src="' + img("portada/" + o.recorte) + '" alt="" width="' + o.ancho + '" height="' + o.alto + '" decoding="async">'
        : '<img class="sin-recorte" data-src="' + mini(o.foto) + '" alt="" width="320" height="320" decoding="async">';
      diapos.push('<div class="diapo producto-oferta"><a href="#' + p.id + "/" + o.vi + '" tabindex="-1">' +
        '<span class="producto-foto">' + foto + '<span class="pegatina">' + esc(o.pegatina).replace(/&lt;br\s*\/?&gt;/gi, "<br>") + "</span></span>" +
        '<span class="producto-titulo">' + esc(o.titulo) + (o.sub ? "<small>" + esc(o.sub) + "</small>" : "") + "</span>" +
        '<span class="precio-oferta"><b>' + cup(precio.cup) + "</b>" + (precio.antes ? "<s>" + precio.antes + "</s>" : "") +
        "</span></a></div>");
    });
    if (!diapos.length) { mesa.remove(); return; }
    mesa.innerHTML = diapos.join("") + (diapos.length > 1 ? '<div class="puntos">' + diapos.map(function (d, i) {
      return '<button type="button" tabindex="-1" aria-label="Oferta ' + (i + 1) + '"></button>';
    }).join("") + "</div>" : "");
    if (MODESTO) $(".portada").classList.add("quieta");

    var ds = $$(".diapo", mesa), ps = $$(".puntos button", mesa), actual = 0, reloj = null, visible = true, tocado = false;
    function cargar(i) { var im = $("img[data-src]", ds[i]); if (im) { im.src = im.getAttribute("data-src"); im.removeAttribute("data-src"); } }
    function mostrar(i) {
      ds[actual].classList.remove("activa"); if (ps[actual]) ps[actual].classList.remove("activo");
      actual = (i + ds.length) % ds.length;
      cargar(actual); cargar((actual + 1) % ds.length);
      ds[actual].classList.add("activa"); if (ps[actual]) ps[actual].classList.add("activo");
    }
    function programar() {
      clearInterval(reloj); reloj = null;
      if (ds.length > 1 && visible && !tocado && !document.hidden) reloj = setInterval(function () { mostrar(actual + 1); }, 4500);
    }
    ps.forEach(function (b, i) { b.addEventListener("click", function () { tocado = true; mostrar(i); programar(); }); });
    document.addEventListener("visibilitychange", programar);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; programar(); }).observe(mesa);
    }
    mostrar(0); cargar(1 % ds.length); programar();
  }

  /* ---------- reseñas de los clientes ----------
     Se envían al Apps Script de la tarjeta (acción "resena") y quedan pendientes: Daniel las aprueba en la
     app de gestión antes de que salgan aquí. Sin dirección del Apps Script, el botón no aparece. */
  function formularioResena() {
    var caja = $("#dejar-resena");
    if (!N.tarjeta_api) { caja.remove(); return; }
    var abrir = $("#abrir-resena"), form = $("#form-resena"), error = $("#r-error"), enviar = $("#r-enviar");
    abrir.addEventListener("click", function () {
      form.classList.remove("oculto"); abrir.classList.add("oculto"); abrir.setAttribute("aria-expanded", "true");
      $('input[name="r-est"]', form).focus();
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var est = $('input[name="r-est"]:checked', form), nombre = $("#r-nombre").value.trim(), texto = $("#r-texto").value.trim();
      var tel = $("#r-tel").value.replace(/\D/g, "");
      var falta = !est ? "Elige cuántas estrellas nos das." : nombre.length < 2 ? "Escribe tu nombre." :
        texto.length < 5 ? "Cuéntanos un poco más en tu opinión." : tel && tel.length < 8 ? "El teléfono debe tener al menos 8 cifras." : "";
      error.textContent = falta;
      if (falta) return;
      enviar.disabled = true; enviar.textContent = "Enviando…";
      fetch(N.tarjeta_api, {
        method: "POST", credentials: "omit", redirect: "follow", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ accion: "resena", estrellas: +est.value, nombre: nombre, texto: texto, telefono: tel, web: $("#r-web").value })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.ok) throw new Error(j.error === "limite" ? "Hemos recibido muchas reseñas seguidas. Prueba de nuevo más tarde." : "No se pudo enviar.");
        form.remove(); $("#gracias-resena").classList.remove("oculto");
      }).catch(function (er) {
        error.textContent = (er && /seguidas/.test(er.message) ? er.message : "No se pudo enviar. Comprueba la conexión y prueba de nuevo.");
        enviar.disabled = false; enviar.textContent = "Enviar reseña";
      });
    });
  }

  function pintarInicio() {
    var mensajes = (N.cintillo || []).map(esc);
    if (mensajes.length) {
      var una = mensajes.map(function (m) { return "<span>" + m + "</span>"; }).join("");
      // Una copia para lectores de pantalla; las repeticiones de la animación quedan ocultas para ellos.
      $("#cinta").innerHTML = '<p class="sr">' + mensajes.join(" ") + '</p><div aria-hidden="true">' + una + una + una + una + "</div>";
    } else $("#cinta").remove();

    var ab = abierto();
    $("#lema").textContent = N.lema;
    var r = C.resenas;
    var datos = ['<li><span class="estado' + (ab ? "" : " cerrado") + '">' + (ab ? "Abierto ahora" : "Cerrado ahora") + "</span></li>",
      '<li class="estrellas"><span class="est">★</span> ' + String(r.nota.toFixed(1)).replace(".", ",") + " · " + r.total + " reseñas</li>"];
    if (N.domicilio) datos.push("<li>Domicilio en La Habana</li>");
    if (N.recogida) datos.push("<li>Recogida en " + esc(N.lugar.split(",")[0]) + "</li>");
    datos.push("<li>Posibilidad de oferta Express, lista el mismo día</li>");
    $("#datos").innerHTML = datos.join("");
    if (C.evento && ((C.evento.titulo || "").trim() || (C.evento.texto || "").trim())) {
      // solo las partes que tienen texto: sin "·" ni saltos de línea sueltos
      var cab = [C.evento.titulo, C.evento.fecha].filter(function (t) { return t && t.trim(); }).map(esc);
      var ev = (cab.length ? '<b class="n">' + cab[0] + "</b>" + (cab[1] ? " · " + cab[1] : "") : "");
      if ((C.evento.texto || "").trim()) ev += (ev ? "<br>" : "") + esc(C.evento.texto);
      $("#evento").innerHTML = '<p class="aviso-evento">' + ev + "</p>";
    }

    mesaDeOfertas();

    var chips = [], secciones = [];
    // Promociones por tiempo limitado (catalogo.json › promociones): la primera sección, antes de los combos
    var promos = (C.promociones || []).filter(function (x) { return !x.hasta || x.hasta >= hoyHabana; });
    if (promos.length) {
      chips.push('<a href="#promociones">Promociones</a>');
      secciones.push('<section class="seccion" id="promociones"><header class="cab-promos"><h2>Promociones</h2><p>Disponibles por tiempo limitado</p></header>' +
        '<div class="promos">' + promos.map(promocion).join("") + "</div></section>");
    }
    C.categorias.forEach(function (c) {
      if (c.oculta) return;
      var ps = C.productos.filter(function (p) { return p.cat === c.id; });
      if (!ps.length) return;
      ps.sort(function (a, b) { return (a.agotado ? 1 : 0) - (b.agotado ? 1 : 0); });
      chips.push('<a href="#' + c.id + '">' + esc(c.nombre) + "</a>");
      var extra = c.id === "posters-xl"
        ? '<a class="tarjeta encargo" href="#poster-pelicula-serie/1" data-buscar="' + esc(norm("encargo poster xl pelicula serie anime")) + '">' +
          "<h3>¿No está tu serie o película?</h3><p>Te lo hacemos por encargo en 30×45 cm.</p>" +
          '<span class="boton pequeno">Pedir por encargo</span></a>'
        : c.id === "stickers" && G && P["stickers-5"]
        ? '<a class="tarjeta encargo galeria-tarjeta" href="#stickers-5/galeria" data-buscar="' + esc(norm("galeria stickers disenos elegir catalogo")) + '">' +
          // Tres de la misma hoja: una sola imagen, que se pide al acercarse la tarjeta (muestraGaleria)
          '<span class="abanico-stickers" aria-hidden="true">' + ["H01-02", "H01-03", "H01-07"].filter(recorteSticker).map(function (cd) {
            return '<i data-st="' + cd + '"></i>';
          }).join("") + "</span>" +
          "<h3>¿Sin foto? Elige de nuestra galería</h3><p>" + TOTAL_GALERIA + " stickers hechos por nosotros.</p>" +
          '<span class="boton pequeno">Ver la galería</span></a>'
        : "";
      // Con "animacion" en la categoría, el encabezado es el dibujo animado img/<animacion>.svg con el texto
      // debajo; el título queda solo para lectores de pantalla.
      var cabecera = c.animacion && /^[a-z0-9-]+$/.test(c.animacion)
        ? '<header class="cabecera-animada"><h2 class="sr">' + esc(c.nombre) + "</h2>" +
          '<div class="anim" data-svg="img/' + c.animacion + '.svg" aria-hidden="true"></div>' +
          '<p class="anim-texto">' + esc(c.texto) + "</p></header>"
        : "<header><div><h2>" + esc(c.nombre) + "</h2><p>" + esc(c.texto) + "</p></div></header>";
      var tarjetas = ps.map(tarjeta).join("") + extra;
      // Con "fila": true, la sección es una sola fila que se desliza a los lados (las fotos que no se ven no se descargan).
      var cuerpo = c.fila
        ? '<div class="fila-envoltura"><button type="button" class="fila-flecha izq" aria-label="Ver anteriores" disabled>‹</button>' +
          '<div class="rejilla fila">' + tarjetas + "</div>" +
          '<button type="button" class="fila-flecha der" aria-label="Ver más">›</button></div>'
        : '<div class="rejilla">' + tarjetas + "</div>";
      secciones.push('<section class="seccion" id="' + c.id + '">' + cabecera + cuerpo + "</section>");
    });
    $("#chips").innerHTML = chips.join("");
    $("#catalogo").innerHTML = secciones.join("");
    encabezadosAnimados();
    contadores();
    $$("[data-elegir]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        var x = (C.promociones || []).filter(function (q) { return q.id === a.getAttribute("data-elegir"); })[0];
        if (x) elegirPromo(x);
      });
    });
    $$(".fila-envoltura").forEach(prepararFila);
    muestraGaleria();

    $("#nota-resenas").textContent = "★ " + String(r.nota.toFixed(1)).replace(".", ",") + " de media en " + r.total + " reseñas";
    $("#resenas").innerHTML = r.destacadas.filter(function (x) { return x.estrellas >= 4; }).map(function (x) {
      return '<figure class="resena"><span class="est" aria-label="' + x.estrellas + ' estrellas">' + "★★★★★".slice(0, x.estrellas) +
        "</span><blockquote>«" + esc(x.texto) + "»</blockquote><figcaption>" + esc(x.nombre) +
        (x.verificada ? ' <span class="verificada">✓ Cliente verificado</span>' : "") + "</figcaption></figure>";
    }).slice(0, 6).join("");   // las aprobadas entran primero en la lista: se ven las 6 más recientes
    formularioResena();

    var wa = "https://api.whatsapp.com/send?phone=" + N.whatsapp;
    $("#pie").innerHTML = '<div class="envoltura"><h2><img src="logos/meraki-horizontal-hueso.svg" alt="Meraki Designs" width="163" height="64" loading="lazy"></h2><ul>' +
      '<li>WhatsApp: <a href="' + wa + '">+' + N.whatsapp.replace(/^53/, "53 ") + "</a></li>" +
      '<li>Instagram: <a href="https://instagram.com/' + esc(N.instagram) + '">@' + esc(N.instagram) + "</a></li>" +
      '<li>Correo: <a href="mailto:' + esc(N.email) + '">' + esc(N.email) + "</a></li>" +
      "<li>" + esc(N.lugar) + " · Domicilio y recogida</li>" +
      "<li>Pago: la mitad por transferencia al aprobar la vista previa y la otra mitad al recibir.</li></ul>" +
      (N.grupo_whatsapp ? '<a class="boton" href="' + esc(N.grupo_whatsapp) + '">Únase a nuestro grupo de ofertas</a>' : "") +
      '<p class="enlace-diseno"><a href="https://merakidesigns-cu.github.io/">Conoce Meraki Designs →</a></p>' +
      "<small>© " + new Date().getFullYear() + " Meraki Designs · ImpresionA, un servicio de Meraki Designs</small></div>";

    // chip activo según la sección visible
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (!e.isIntersecting) return;
          $$("#chips a").forEach(function (a) {
            var act = a.getAttribute("href") === "#" + e.target.id;
            a.classList.toggle("activa", act);
            if (act && a.scrollIntoView && document.documentElement.scrollTop > 200) {
              var quieto = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
              a.parentNode.scrollTo({ left: a.offsetLeft - 16, behavior: quieto ? "auto" : "smooth" });
            }
          });
        });
      }, { rootMargin: "-130px 0px -60% 0px" });
      $$(".seccion[id]").forEach(function (s) { if (CATS[s.id] || s.id === "promociones") io.observe(s); });
    }
  }

  /* ---------- búsqueda ---------- */
  function buscar(q) {
    q = norm(q.trim());
    var hay = false;
    $$(".seccion[id]").forEach(function (s) {
      if (!CATS[s.id]) return;
      var vis = 0;
      $$(".tarjeta", s).forEach(function (t) {
        var ok = !q || q.split(/\s+/).every(function (w) { return t.getAttribute("data-buscar").indexOf(w) >= 0; });
        t.classList.toggle("oculto", !ok);
        if (ok) vis++;
      });
      s.classList.toggle("oculto", !vis);
      if (vis) hay = true;
    });
    $("#sin-resultados").classList.toggle("oculto", hay);
    $(".portada").classList.toggle("oculto", !!q);
    $("#resenas-seccion").classList.toggle("oculto", !!q);
    if ($("#promociones")) $("#promociones").classList.toggle("oculto", !!q);
  }

  /* ---------- hojas ---------- */
  var abiertaPorNosotros = false, origenFoco = null;
  // Mientras hay una ventana abierta, el resto de la página queda inerte (no se alcanza con Tab ni con lector).
  function fondoInerte(si) {
    $$("body > *").forEach(function (e) { if (e.id !== "capa" && e.tagName !== "SCRIPT") e.inert = si; });
  }
  function abrirHoja(html, titulo) {
    var capa = $("#capa");
    if (!$(".hoja", capa)) origenFoco = document.activeElement;
    fondoInerte(true);
    capa.innerHTML = '<div class="velo"></div><div class="hoja" role="dialog" aria-modal="true" aria-label="' + esc(titulo) + '">' +
      '<header><h2>' + esc(titulo) + '</h2><button class="boton-icono" data-cerrar aria-label="Cerrar">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>' +
      html + "</div>";
    document.body.style.overflow = "hidden";
    var b = $("[data-cerrar]", capa);
    b.addEventListener("click", cerrar);
    $(".velo", capa).addEventListener("click", cerrar);
    setTimeout(function () { b.focus({ preventScroll: true }); }, 30);
  }
  function quitarHoja() {
    if (galeriaAbierta) galeriaAbierta.soltar();
    var habia = !!$("#capa .hoja");
    $("#capa").innerHTML = ""; document.body.style.overflow = "";
    fondoInerte(false);
    pintarBarra();
    // El foco vuelve a la tarjeta o al botón desde el que se abrió la ventana.
    if (habia && origenFoco && document.contains(origenFoco) && origenFoco !== document.body) {
      origenFoco.focus({ preventScroll: true });
    }
    if (habia) origenFoco = null;
  }
  function cerrar() {
    if (abiertaPorNosotros) { abiertaPorNosotros = false; history.back(); }
    else { history.replaceState(null, "", location.pathname + location.search); quitarHoja(); }
  }
  function ir(hash) { abiertaPorNosotros = true; location.hash = hash; }

  // Error junto al campo: borde, texto visible y anunciado por el lector de pantalla.
  function marcarError(inp, mensaje) {
    var campo = inp.closest(".campo"), id = "error-" + (inp.id || inp.name);
    var previo = campo.querySelector(".msg-error");
    if (previo) previo.remove();
    campo.classList.toggle("error", !!mensaje);
    if (mensaje) {
      inp.setAttribute("aria-invalid", "true");
      inp.setAttribute("aria-describedby", id);
      var s = document.createElement("small");
      s.className = "msg-error"; s.id = id; s.textContent = mensaje;
      campo.appendChild(s);
    } else {
      inp.removeAttribute("aria-invalid");
      inp.removeAttribute("aria-describedby");
    }
  }

  function aviso(t) {
    var a = document.createElement("div");
    a.className = "aviso-flotante"; a.setAttribute("role", "status"); a.textContent = t;
    document.body.appendChild(a);
    setTimeout(function () { a.remove(); }, 2600);
  }

  /* ---------- ficha de producto ---------- */
  var NECESITA_FOTOS = ["fotografia", "poster-personalizado", "stickers-5", "stickers-7", "stickers-10", "polaroids", "carretes", "iman", "foto-10x15"];
  function pideFotos(p) {
    if (NECESITA_FOTOS.indexOf(p.cat) >= 0 || NECESITA_FOTOS.indexOf(p.id) >= 0) return true;
    return (p.contiene || []).some(function (c) { return NECESITA_FOTOS.indexOf(c.id) >= 0; });
  }

  /* ---------- galería de stickers ----------
     Los stickers hechos por nosotros, para elegir en vez de mandar fotos. herramientas/stickers.py junta los de
     cada hoja en una sola imagen (img/stickers/hoja-NN.webp, celdas de 200 px en filas de C.galeria.col); aquí
     cada sticker es un recorte de esa imagen (background-position). La imagen de una hoja solo se descarga cuando
     el cliente abre la galería y llega a esa hoja. El código de cada uno es H<hoja>-<posición> (H03-07). */
  var G = C.galeria;
  var TOTAL_GALERIA = G ? G.hojas.reduce(function (s, h) { return s + h[1]; }, 0) : 0;
  // Solo los stickers sueltos (los de diseño propio, como «Exceso» o «Nutrition Facts», no)
  var CON_GALERIA = ["stickers-5", "stickers-7", "stickers-10"];
  function conGaleria(p) { return !!G && CON_GALERIA.indexOf(p.id) >= 0; }
  // Cuántos stickers lleva la opción elegida («12 stickers» → 12) por la cantidad; sin número, sin límite
  function cabenEn(p, vi, q) { var m = /\d+/.exec(p.v[vi].n || ""); return m ? +m[0] * q : Infinity; }
  function recorteSticker(codigo) {
    var m = /^H(\d+)-(\d+)$/.exec(codigo), hoja = m && G.hojas.filter(function (h) { return h[0] === m[1]; })[0];
    if (!hoja) return null;
    var i = +m[2] - 1, filas = Math.ceil(hoja[1] / G.col), col = i % G.col, fila = Math.floor(i / G.col);
    return { hoja: hoja[0], filas: filas, url: "img/stickers/hoja-" + hoja[0] + ".webp" + (hoja[2] ? "?v=" + hoja[2] : ""),
      pos: (G.col > 1 ? col / (G.col - 1) * 100 : 0).toFixed(3) + "% " + (filas > 1 ? fila / (filas - 1) * 100 : 0).toFixed(3) + "%" };
  }
  function estiloSticker(codigo, conImagen) {
    var r = recorteSticker(codigo);
    if (!r) return "";
    return (conImagen ? "background-image:url(" + r.url + ");" : "") +
      "background-size:" + G.col * 100 + "% " + r.filas * 100 + "%;background-position:" + r.pos;
  }
  // Los tres stickers de muestra de la tarjeta de la galería: su imagen se pide solo cuando la tarjeta se acerca
  function muestraGaleria() {
    var t = $(".galeria-tarjeta");
    if (!t) return;
    var poner = function () { $$("[data-st]", t).forEach(function (i) { i.setAttribute("style", estiloSticker(i.getAttribute("data-st"), true)); }); };
    if (!("IntersectionObserver" in window)) { poner(); return; }
    var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); poner(); } }, { rootMargin: "300px 0px" });
    io.observe(t);
  }
  // Diseños originales personalizables: van primero en la galería. Cada uno es una sola tarjeta con su sticker y el
  // texto va cambiando (ejemplos reales). Al tocarla se abre su ficha.
  // Los ejemplos son los diseños reales de las fichas de ImpresionA. Se dibujan con la misma plantilla SVG que el
  // personalizador (PERSONALIZABLES), así que se ven igual que el sticker impreso.
  var ORIGINALES = [
    { id: "exceso", titulo: "Exceso de…",
      textos: [["EXCESO", "FLOW"], ["EXCESO", "REPA"], ["EXCESO", "SUEÑO"], ["EXCESO", "BERRO"], ["EXCESO", "PARTY"], ["EXCESO", "VOLLEY"],
        ["BAJO EN", "NEURONAS"], ["EXCESO", "ESTIPENDIO"]].map(function (t) { return { linea1: t[0], linea2: t[1] }; }) },
    { id: "nutrition-facts", titulo: "Nutrition Facts",
      textos: [
        ["EKO STUDENT", "Una pila", "your facilidad to enredarte.", [["Cálculo", "0.01%"], ["Dominó", "150%"], ["Muela", "80%"], ["Enredo", "220%"],
          ["Estipendio", "5%"], ["Parranda", "110%"], ["Caribe", "180%"], ["Vitamin D", "120%"]]],
        ["FCOM STUDENT", "16 copas", "your capacidad de botar piscina.", [["Agresividad", "101%"], ["Reparto", "80%"], ["Bulla", "400%"], ["Cafetera", "30%"],
          ["Sociedad", "0.01%"], ["Dominó en la cafetería", "300%"], ["Hacer reels", "100%"], ["Caribe", "70%"]]],
        ["ESTOMATOLOGÍA STUDENT", "Me siguen o no me siguen", "your facilidad de meterte en Morfo", [["Integralidad", "5%"], ["Reparto", "120%"], ["Dominó", "100%"],
          ["Machos Alfa", "30%"], ["Estrés", "20%"], ["Dientes", "32%"], ["Jevas", "70%"], ["Pijos", "10000%"]]]
      ].map(function (t) {
        var x = { facultad: t[0], serving: t[1], nota: t[2] };
        t[3].forEach(function (f, i) { x["fila" + (i + 1) + "-nombre"] = f[0]; x["fila" + (i + 1) + "-valor"] = f[1]; });
        return x;
      }) }
  ];
  // Carga la plantilla de un diseño propio en una caja y pinta su primer ejemplo
  function cargarPlantilla(caja, id, textos) {
    var pz = PERSONALIZABLES[id];
    if (!pz) return;
    fetch(pz.svg).then(function (r) { return r.ok ? r.text() : ""; }).then(function (s) {
      if (!s || !document.contains(caja)) return;
      caja.innerHTML = s;
      pintarPlantilla(caja, textos);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { pintarPlantilla(caja, textos); });
    }).catch(function () {});
  }
  function tarjetasOriginales() {
    var hay = ORIGINALES.filter(function (o) { return P[o.id] && !P[o.id].agotado; });
    if (!hay.length) return "";
    return '<section class="g-cat" id="g-originales"><h4>Diseños originales personalizables</h4><div class="g-originales">' +
      hay.map(function (o) {
        var p = P[o.id];
        return '<a class="g-original" href="#' + o.id + '"><span class="st-plantilla st-' + o.id + '" data-plantilla="' + o.id + '" aria-hidden="true"></span>' +
          "<b>" + esc(o.titulo) + "</b><small>" + esc(p.desc) + "</small>" +
          '<span class="precio-mini">' + cup(masBarato(p).cup) + "</span>" +
          '<span class="boton pequeno">Personalizar</span></a>';
      }).join("") + "</div></section>";
  }

  // La galería se abre encima de la ficha, dentro de la misma ventana. Se vuelve a la ficha con la flecha,
  // con «Listo» o con el botón «atrás» del móvil. No hay límite: el cliente elige los que quiera y, al volver,
  // la ficha ajusta la opción y avisa si faltan stickers para completarla.
  var galeriaAbierta = null;
  function abrirGaleria(elegidos, alCambiar, alTerminar) {
    var hoja = $("#capa .hoja");
    if (!hoja || galeriaAbierta) return;
    var caja = document.createElement("div");
    caja.className = "galeria";
    caja.setAttribute("role", "dialog");
    caja.setAttribute("aria-label", "Galería de stickers");
    var cats = G.cats.map(function (c, k) { return { nombre: c[0], cods: c[1].split(" "), id: "g-cat-" + k }; });
    var originales = tarjetasOriginales();
    caja.innerHTML = '<header><button type="button" class="boton-icono" id="g-atras" aria-label="Volver al producto">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<div><h3>Galería de stickers</h3><p id="g-cuenta" aria-live="polite"></p></div>' +
      '<button type="button" class="boton pequeno" id="g-listo">Listo</button></header>' +
      '<nav class="g-chips" aria-label="Categorías de stickers">' +
      (originales ? '<a href="#g-originales" data-ir>Originales</a>' : "") +
      cats.map(function (c) { return '<a href="#' + c.id + '" data-ir>' + esc(c.nombre) + "</a>"; }).join("") + "</nav>" +
      '<div class="galeria-cuerpo"><p class="nota">Toca los que quieras; vuelve a tocar uno para quitarlo. ' +
      "El código (por ejemplo H03-07) nos dice cuál es.</p>" + originales +
      cats.map(function (c) {
        return '<section class="g-cat" id="' + c.id + '"><h4>' + esc(c.nombre) + " <small>" + c.cods.length + "</small></h4>" +
          '<div class="g-rejilla">' + c.cods.map(function (cd) {
            return '<button type="button" class="g-st" data-c="' + cd + '" aria-pressed="false" aria-label="Sticker ' + cd + '" style="' +
              estiloSticker(cd, false) + '"><span class="g-cod" aria-hidden="true">' + cd + "</span></button>";
          }).join("") + "</div></section>";
      }).join("") + "</div>";
    hoja.appendChild(caja);
    galeriaAbierta = caja;
    var cuerpo = $(".galeria-cuerpo", caja), cuenta = $("#g-cuenta", caja);

    function pintar() {
      $$(".g-st", caja).forEach(function (b) {
        var si = elegidos.indexOf(b.getAttribute("data-c")) >= 0;
        b.classList.toggle("elegido", si);
        b.setAttribute("aria-pressed", si ? "true" : "false");
      });
      cuenta.textContent = elegidos.length ? elegidos.length + (elegidos.length === 1 ? " elegido" : " elegidos") : TOTAL_GALERIA + " diseños";
    }
    pintar();
    cuerpo.addEventListener("click", function (e) {
      var b = e.target.closest(".g-st");
      if (!b) return;
      var c = b.getAttribute("data-c"), n = elegidos.indexOf(c);
      if (n >= 0) elegidos.splice(n, 1); else elegidos.push(c);
      pintar();
      alCambiar();
    });
    // Los chips de categorías llevan a su sección dentro de la galería (sin tocar la dirección de la página)
    $$("[data-ir]", caja).forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault(); e.stopPropagation();
        var s = $(a.getAttribute("href"), caja);
        if (s) cuerpo.scrollTo({ top: s.offsetTop - 8, behavior: "auto" });
      });
    });
    // Cada sticker pide la imagen de su hoja al acercarse a la pantalla. Como una categoría mezcla hojas, así solo
    // se descargan las hojas de los stickers que el cliente llega a ver (cada hoja, una sola vez)
    var poner = function (b) {
      var r = recorteSticker(b.getAttribute("data-c"));
      if (r) b.style.backgroundImage = "url(" + r.url + ")";
    };
    var botones = $$(".g-st", caja), io = null;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { poner(e.target); io.unobserve(e.target); } });
      }, { root: cuerpo, rootMargin: "300px 0px" });
      botones.forEach(function (b) { io.observe(b); });
    } else botones.forEach(poner);

    // Los diseños originales, con su plantilla real; el texto va cambiando entre los ejemplos (solo con la galería
    // abierta y sin «reducir movimiento»). Se funde a cero, cambia y vuelve: un solo gesto
    var deOriginal = function (caja2) { return ORIGINALES.filter(function (x) { return x.id === caja2.getAttribute("data-plantilla"); })[0]; };
    $$("[data-plantilla]", caja).forEach(function (c2) { var o = deOriginal(c2); if (o) cargarPlantilla(c2, o.id, o.textos[0]); });
    var quieto = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches, paso = 0, reloj = null;
    if (!quieto && originales) reloj = setInterval(function () {
      paso++;
      $$("[data-plantilla]", caja).forEach(function (c2) {
        var o = deOriginal(c2);
        if (!o || !$("svg", c2)) return;
        c2.classList.add("cambia");
        setTimeout(function () { pintarPlantilla(c2, o.textos[paso % o.textos.length]); c2.classList.remove("cambia"); }, 260);
      });
    }, 2600);

    // «Atrás» del móvil: la galería se abre como un paso más del historial, así que atrás la cierra
    var conHistoria = false;
    try { history.pushState({ galeria: 1 }, ""); conHistoria = true; } catch (er) { conHistoria = false; }
    function quitar() {
      if (!galeriaAbierta) return;
      clearInterval(reloj);
      if (io) io.disconnect();
      window.removeEventListener("popstate", alVolver);
      caja.remove();
      galeriaAbierta = null;
      alTerminar();
    }
    function alVolver() { quitar(); }
    window.addEventListener("popstate", alVolver);
    function volver() { if (conHistoria && history.state && history.state.galeria) history.back(); else quitar(); }
    caja.volver = volver;
    $("#g-atras", caja).addEventListener("click", volver);
    $("#g-listo", caja).addEventListener("click", volver);
    // Si la ventana entera se cierra o se cambia por otra ficha (un diseño original), la galería se suelta sin
    // volver atrás en el historial
    caja.soltar = function () {
      clearInterval(reloj);
      if (io) io.disconnect();
      window.removeEventListener("popstate", alVolver);
      galeriaAbierta = null;
    };
    $$(".g-original", caja).forEach(function (a) { a.addEventListener("click", caja.soltar); });
    setTimeout(function () { $("#g-atras", caja).focus({ preventScroll: true }); }, 30);
  }

  /* ---------- personalizador de los diseños propios (prototipo, 17/12) ----------
     La ficha de Exceso y la de Nutrition Facts enseñan el sticker dibujado (una plantilla SVG en img/plantillas/)
     en lugar de la foto, y cada texto que escribe el cliente aparece en él al momento. En la plantilla, cada texto
     editable lleva un id y data-ancho: si lo escrito no cabe en ese ancho, la letra se reduce (como mucho a la mitad).
     Las plantillas actuales son provisionales: las sustituyen las fieles al .ai que prepara Diseño y motion. */
  var FILAS_NF = 8;
  var PERSONALIZABLES = {
    exceso: {
      svg: "img/plantillas/exceso.svg",
      // Del campo «Texto del sticker» salen las dos líneas: «Exceso de café» → EXCESO / CAFÉ
      textos: function (val) {
        var t = (val("texto") || "Exceso flow").trim().toUpperCase().replace(/\s+/g, " ");
        var m = /^EXCESO\s+(?:DE\s+)?(.+)$/.exec(t);
        if (m) return { linea1: "EXCESO", linea2: m[1] };
        var w = t.split(" "), mitad = Math.ceil(w.length / 2);
        return w.length < 2 ? { linea1: t, linea2: "" } : { linea1: w.slice(0, mitad).join(" "), linea2: w.slice(mitad).join(" ") };
      },
      // Mientras el cliente no escriba su texto, el ejemplo (EXCESO / FLOW) parpadea
      vacios: function (val) { return val("texto") ? {} : { linea1: 1, linea2: 1 }; },
      extras: []
    },
    "nutrition-facts": {
      svg: "img/plantillas/nutrition-facts.svg",
      // Lo que el cliente deja vacío sale con el ejemplo de EKO (el que eligió Daniel), en gris: lo inventamos nosotros
      ejemplo: { facultad: "EKO", serving: "Una pila", nota: "your facilidad to enredarte.",
        filas: [["Cálculo", "0.01%"], ["Dominó", "150%"], ["Muela", "80%"], ["Enredo", "220%"], ["Estipendio", "5%"],
          ["Parranda", "110%"], ["Caribe", "180%"], ["Vitamin D", "120%"]] },
      textos: function (val) {
        var e = PERSONALIZABLES["nutrition-facts"].ejemplo, f = (val("facultad") || e.facultad).trim().toUpperCase();
        var t = { facultad: /STUDENT$/.test(f) ? f : f + " STUDENT", serving: val("serving") || e.serving, nota: val("nota") || e.nota };
        for (var i = 1; i <= FILAS_NF; i++) {
          var fila = partirFila(val("fila" + i));
          t["fila" + i + "-nombre"] = fila[0] || e.filas[i - 1][0];
          t["fila" + i + "-valor"] = fila[1] || e.filas[i - 1][1];
        }
        return t;
      },
      extras: (function () {
        var x = [{ id: "serving", et: "Serving size", ayuda: "Ej.: 16 copas" }];
        for (var i = 1; i <= FILAS_NF; i++) x.push({ id: "fila" + i, et: "Fila " + i, fila: true });
        x.push({ id: "nota", et: "Final de la letra pequeña", ayuda: "Ej.: your capacidad de botar piscina." });
        return x;
      })(),
      resumen: "Personaliza también la tabla",
      notaMas: "Lo que dejes vacío lo rellenamos nosotros con el humor de tu facultad (en la vista previa sale en gris)."
    },
    // Noche estrellada, con la plantilla fiel de Diseño («POSTER Starry Map 20x25.ai», 2026; Montserrat). El cielo
    // es el de un pedido, solo de muestra: el real de esa fecha y ese lugar lo calcula ImpresionA.
    "noche-estrellada": {
      svg: "img/plantillas/noche-estrellada.svg",
      notaVista: "El cielo es de muestra: el de tu noche lo calculamos nosotros con tu fecha y tu lugar.",
      // Reglas de Diseño: se reduce hasta el 80 % y después se corta con «…». La línea del lugar solo se reduce
      // (cortarla borraría el lugar, que va dentro), y puede bajar más
      dibujar: function (svg) {
        ["dedicatoria1", "dedicatoria2", "fecha"].forEach(function (id) {
          var el = svg.getElementById(id);
          if (el && !el.hasAttribute("data-min")) { el.setAttribute("data-min", "0.8"); el.setAttribute("data-cortar", "1"); }
        });
        var l = svg.getElementById("linea-lugar");
        if (l && !l.hasAttribute("data-min")) l.setAttribute("data-min", "0.6");
      },
      textos: function (val) {
        var d = partirDedicatoria(val("dedicatoria") || "Eres la estrella que más brilla en mi cielo");
        return { dedicatoria1: d[0], dedicatoria2: d[1], lugar: val("lugar") || "La Habana", fecha: fechaLarga(val("fecha")) || "14 de febrero de 2025" };
      },
      vacios: function (val) {
        var v = {};
        if (!val("dedicatoria")) { v.dedicatoria1 = 1; v.dedicatoria2 = 1; }
        if (!val("lugar")) v.lugar = 1;
        if (!val("fecha")) v.fecha = 1;
        return v;
      },
      extras: []
    },
    // Póster de álbum (prototipo, 17/12, plantilla provisional de Web a partir de la foto del catálogo). El campo del
    // catálogo «Álbum y artista» se oculta y se rellena solo con «Álbum - Artista». Las canciones y los datos son
    // opcionales: lo que el cliente no escribe lo rellena ImpresionA con los del álbum (sale en gris de ejemplo)
    "poster-album": {
      // Daniel (17/12): el XL es un diseño distinto del 20×25, con su propia plantilla (por orden de opciones)
      svgPorOpcion: ["img/plantillas/poster-album.svg", "img/plantillas/poster-album-xl.svg"],
      ocultar: ["album"],
      sincronizar: function (val) {
        var t = val("nombre-album"), a = val("artista");
        return { album: t && a ? t + " - " + a : t || a };
      },
      ejemploCanciones: ["AQUI", "VAN", "LAS", "CANCIONES", "DE", "TU", "ALBUM", "FAVORITO", "ESCRITAS", "COMO", "TU", "QUIERAS"],
      textos: function (val) {
        return { album: (val("nombre-album") || "Album name").toUpperCase(), artista: (val("artista") || "Artist").toUpperCase(),
          duracion: (val("duracion") || "00:00").toUpperCase(), salida: (val("salida") || "XXX XX, XXXX").toUpperCase(),
          sello: (val("sello") || "...").toUpperCase() };
      },
      vacios: function (val) {
        var v = {};
        ["duracion", "salida", "sello", "artista"].forEach(function (k) { if (!val(k)) v[k] = 1; });
        if (!val("nombre-album")) v.album = 1;
        return v;
      },
      // Las plantillas de Diseño (21/12) mandan: cada una trae en g#canciones su letra, su paso, cuántas filas caben
      // (data-max-col), dónde acaba el número (data-x-num) y dónde empieza el nombre (data-x). Una sola columna: con más
      // filas de las que caben se reducen el paso y la letra juntos. Con data-partir (XL), un nombre largo pasa a una
      // segunda línea sin número. El XL no tiene sello: el campo se esconde.
      dibujar: function (svg, val) {
        var campoSello = document.querySelector('#capa .ficha [data-pz="sello"]');
        if (campoSello) {
          var sinSello = !svg.getElementById("sello");
          campoSello.closest(".campo").classList.toggle("oculto", sinSello);
          if (sinSello) campoSello.value = "";
        }
        // Portada genérica (la de la ficha): disco naranja sobre negro, con los colores de la ficha en la paleta
        var por = svg.getElementById("portada"), pt = svg.getElementById("portada-texto");
        if (por) {
          var NSg = "http://www.w3.org/2000/svg", viejaG = svg.getElementById("portada-generica");
          if (viejaG) viejaG.parentNode.removeChild(viejaG);
          if (pt) pt.setAttribute("display", "none");
          por.setAttribute("fill", "#111111");
          var px = +por.getAttribute("x"), py = +por.getAttribute("y"), pw = +por.getAttribute("width");
          var cx = px + pw / 2, cy = py + pw / 2, gg = document.createElementNS(NSg, "g");
          gg.setAttribute("id", "portada-generica");
          var circ = function (r, atr) {
            var c = document.createElementNS(NSg, "circle");
            c.setAttribute("cx", cx); c.setAttribute("cy", cy); c.setAttribute("r", (r * pw).toFixed(2));
            Object.keys(atr).forEach(function (k) { c.setAttribute(k, atr[k]); });
            gg.appendChild(c);
          };
          circ(.4, { fill: "#f89127" });
          [[.355, 0.74, 20], [.27, 0.62, 140]].forEach(function (a) {
            var len = 2 * Math.PI * a[0] * pw;
            circ(a[0], { fill: "none", stroke: "#111111", "stroke-width": (pw * .011).toFixed(2), "stroke-linecap": "round",
              "stroke-dasharray": (len * a[1]).toFixed(1) + " " + (len * (1 - a[1])).toFixed(1), transform: "rotate(" + a[2] + " " + cx + " " + cy + ")" });
          });
          circ(.175, { fill: "#1d1d1b" });
          circ(.095, { fill: "#f89127" });
          circ(.012, { fill: "#1d1d1b" });
          (pt || por).parentNode.insertBefore(gg, pt ? pt.nextSibling : por.nextSibling);
          ["#1a171b", "#f89127", "#1a171b", "#f89127"].forEach(function (col, i) {
            var q = svg.getElementById("color" + (i + 1));
            if (q) q.setAttribute("fill", col);
          });
        }
        var g = svg.getElementById("canciones");
        if (!g) return;
        var propias = (val("canciones") || "").split(/\n/).map(function (s) { return s.replace(/^\s*\d+[.)\-:]?\s*/, "").trim(); })
          .filter(Boolean).slice(0, 30);
        var lista = propias.length ? propias : PERSONALIZABLES["poster-album"].ejemploCanciones;
        var num = function (k, d) { var n = parseFloat(g.getAttribute(k)); return isFinite(n) ? n : d; };
        var x = num("data-x", 0), xNum = num("data-x-num", x), y0 = num("data-y0", 0), ancho = num("data-ancho", 300);
        var letra0 = num("data-letra", 12), paso0 = num("data-paso", 14.4), maxFilas = num("data-max-col", 14);
        var partir = g.hasAttribute("data-partir");
        var NS = "http://www.w3.org/2000/svg";
        while (g.firstChild) g.removeChild(g.firstChild);
        var ejemplo = !propias.length;
        var nuevo = function (txt, ax, y, letra, ancla, extra) {
          var t = document.createElementNS(NS, "text");
          t.setAttribute("x", ax.toFixed(2)); t.setAttribute("y", y.toFixed(2)); t.setAttribute("font-size", letra.toFixed(2));
          if (ancla) t.setAttribute("text-anchor", ancla);
          if (extra) Object.keys(extra).forEach(function (k) { t.setAttribute(k, extra[k]); });
          if (ejemplo) t.setAttribute("class", "pz-ejemplo");
          t.textContent = txt;
          g.appendChild(t);
          return t;
        };
        // Primero se mide con la letra original: qué nombres no caben y hay que partir
        var medir = nuevo("", x, y0, letra0);
        var filas = [];
        lista.forEach(function (c, i) {
          var nombre = c.toUpperCase(), partes = [nombre];
          medir.textContent = nombre;
          if (partir && medir.getComputedTextLength() > ancho && nombre.indexOf(" ") > 0) {
            var pal = nombre.split(" "), mejor = null;
            for (var k = 1; k < pal.length; k++) {
              var a1 = pal.slice(0, k).join(" "), b1 = pal.slice(k).join(" ");
              medir.textContent = a1; var wa = medir.getComputedTextLength();
              medir.textContent = b1; var wb = medir.getComputedTextLength();
              if (!mejor || Math.max(wa, wb) < mejor.w) mejor = { p: [a1, b1], w: Math.max(wa, wb) };
            }
            partes = mejor.p;
          }
          partes.forEach(function (txt, j) { filas.push({ txt: txt, n: j ? 0 : i + 1 }); });
        });
        g.removeChild(medir);
        // Regla de Diseño: paso = el menor entre el original y lo que cabe; letra = paso / 1,2 (como mucho la original)
        var y1 = num("data-y1", y0), paso = Math.min(paso0, filas.length > 1 ? (y1 - y0) / (filas.length - 1) : paso0), letra = Math.min(letra0, paso / 1.2);
        var peso = g.getAttribute("data-num-peso"), fuente = g.getAttribute("data-num-fuente");
        filas.forEach(function (fila, i) {
          var y = y0 + i * paso;
          if (fila.n) {
            var ex = {};
            if (peso) ex["font-weight"] = peso;
            if (fuente) ex["font-family"] = fuente;
            nuevo(fila.n + ".", xNum, y, letra, "end", ex);
          }
          var t = nuevo(fila.txt, x, y, letra);
          // Si aun partido no cabe, se corta con «…» para no pisar el resto del póster
          var txt = fila.txt;
          while (txt.length > 4 && t.getComputedTextLength() > ancho) { txt = txt.slice(0, -1); t.textContent = txt.replace(/\s+$/, "") + "…"; }
        });
      },
      extras: [
        { id: "nombre-album", et: "Álbum", ayuda: "Ej.: Un Verano Sin Ti", visible: true, noEnviar: true, max: 60,
          desde: function (valor) { return (valor("album").split(" - ")[0] || "").trim(); } },
        { id: "artista", et: "Artista", ayuda: "Ej.: Bad Bunny", visible: true, noEnviar: true, max: 60,
          desde: function (valor) { var p = valor("album").split(" - "); return p.length > 1 ? p.slice(1).join(" - ").trim() : ""; } },
        { id: "canciones", et: "Canciones (una por línea)", tipo: "lineas", ayuda: "Ej.: Moscow Mule, Tití Me Preguntó, Ojitos Lindos. Si lo dejas vacío, ponemos las del álbum", max: 900 },
        { id: "duracion", et: "Duración del álbum", ayuda: "Ej.: 1:21:00", max: 10 },
        { id: "salida", et: "Fecha de salida", ayuda: "Ej.: May 6, 2022", max: 30 },
        { id: "sello", et: "Sello (Released by)", ayuda: "Ej.: Rimas Entertainment", max: 40 }
      ],
      resumen: "Más opciones: canciones, duración, fecha y sello",
      notaMas: "Todo esto es opcional: lo que dejes vacío lo ponemos nosotros con los datos del álbum (en la vista previa sale en gris). " +
        "La portada es la original del álbum y los colores salen de ella."
    },
    // Póster de canción estilo Spotify, con la plantilla fiel de Diseño del diseño actual, sin código (Daniel,
    // 17/12; «Plantilla plu.ai», 432 × 576 pt). El campo del catálogo «Canción y artista» se oculta y se rellena
    // solo con «Canción - Artista», así el pedido sigue igual que siempre.
    spotify: {
      svg: "img/plantillas/spotify.svg",
      ocultar: ["cancion"],
      sincronizar: function (val) {
        var t = val("titulo"), a = val("artista");
        return { cancion: t && a ? t + " - " + a : t || a };
      },
      textos: function (val) {
        // Daniel (17/12): la muestra es la de la ficha del póster genérico (ALBUM NAME / SONG NAME / ARTIST). La
        // duración no se conoce: al final va siempre 3:00, y a la izquierda el minuto exacto (sin «-»).
        var algo = val("titulo") || val("artista");
        return { album: val("album") || (algo ? "" : "ALBUM NAME"), titulo: val("titulo") || "SONG NAME", artista: val("artista") || "ARTIST",
          "t-actual": PERSONALIZABLES.spotify.minuto(val("minuto")) || "0:43", "t-total": "3:00" };
      },
      vacios: function (val) {
        var v = {};
        if (!val("titulo")) v.titulo = 1;
        if (!val("artista")) v.artista = 1;
        if (!val("album")) v.album = 1;
        if (!PERSONALIZABLES.spotify.minuto(val("minuto"))) v["t-actual"] = 1;
        return v;
      },
      seg: function (t) { var m = /^(\d{1,2}):(\d{2})$/.exec((t || "").trim()); return m ? +m[1] * 60 + +m[2] : null; },
      // «1:5», «01:05» o «65» (segundos) → «1:05»; lo que no se entiende, vacío
      minuto: function (t) {
        t = (t || "").trim();
        var m = /^(\d{1,2})[:.,](\d{1,2})$/.exec(t), s = m ? +m[1] * 60 + +m[2] : /^\d{1,3}$/.test(t) ? +t : null;
        return s == null ? "" : Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2);
      },
      DURACION: 180,   // 3:00
      FONDO_MUESTRA: "#29282c",   // el gris oscuro de la ficha del póster genérico
      // Medidas de la plantilla (pt del .ai): la barra empieza en 36,617 y mide 358,766
      barra: { x: 36.617, ancho: 358.766 },
      // La barra avanza según el minuto sobre 3:00; el fondo, el color que elija el cliente o el gris de la muestra
      dibujar: function (svg, val, estado) {
        var S = PERSONALIZABLES.spotify, a = S.seg(S.minuto(val("minuto"))), f = Math.max(0, Math.min(1, (a == null ? 43 : a) / S.DURACION));
        var barra = svg.getElementById("progreso"), bola = svg.getElementById("bolita");
        if (barra) barra.setAttribute("width", (S.barra.ancho * f).toFixed(2));
        if (bola) bola.setAttribute("cx", (S.barra.x + S.barra.ancho * f).toFixed(2));
        var fondo = svg.getElementById("fondo");
        if (fondo) fondo.setAttribute("fill", val("color") || estado.colorPortada || S.FONDO_MUESTRA);
        // Textos largos: como la aplicación de Spotify, se reducen hasta el 80 % y, si no caben, se cortan con «…»
        ["album", "titulo", "artista"].forEach(function (id) {
          var el = svg.getElementById(id);
          if (el && !el.hasAttribute("data-min")) { el.setAttribute("data-min", "0.8"); el.setAttribute("data-cortar", "1"); }
        });
        // La muestra de la ficha: corazón naranja y, en el hueco de la portada, la doble corchea naranja sobre negro
        if (!svg.hasAttribute("data-muestra")) {
          svg.setAttribute("data-muestra", "1");
          [].forEach.call(svg.querySelectorAll('[fill="#0ed760"]'), function (e) { e.setAttribute("fill", "#f89127"); });
          [].forEach.call(svg.querySelectorAll('[stroke="#0ed760"]'), function (e) { e.setAttribute("stroke", "#f89127"); });
          var hueco = svg.getElementById("portada");
          if (hueco) {
            var NS = "http://www.w3.org/2000/svg", g = document.createElementNS(NS, "g");
            g.setAttribute("id", "muestra-portada");
            g.innerHTML = '<defs><radialGradient id="sp-muestra"><stop offset="0" stop-color="#2c2c2e"/><stop offset="1" stop-color="#030303"/></radialGradient></defs>' +
              '<rect x="77.843" y="71.373" width="276.314" height="276.314" rx="9" fill="url(#sp-muestra)"/>' +
              '<g fill="#f89127"><path d="M178 154 L262 138 L262 158 L178 174 Z"/><rect x="178" y="154" width="11" height="92"/>' +
              '<rect x="251" y="140" width="11" height="92"/><ellipse cx="166" cy="248" rx="24" ry="18" transform="rotate(-18 166 248)"/>' +
              '<ellipse cx="239" cy="234" rx="24" ry="18" transform="rotate(-18 239 234)"/></g>';
            hueco.parentNode.insertBefore(g, hueco.nextSibling);
          }
          var txt = svg.getElementById("portada-texto");
          if (txt) { txt.setAttribute("y", "333"); txt.setAttribute("font-size", "10"); }
        }
        // La portada no se sube: en su hueco se dice cuál irá (la original o la foto que mandará el cliente)
        var aviso2 = svg.getElementById("portada-texto");
        if (aviso2) aviso2.textContent = val("foto-propia") ? "Tu foto (mándala por WhatsApp)" : "Portada original de la canción";
      },
      extras: [
        { id: "titulo", et: "Canción", ayuda: "Ej.: M.A.I", visible: true, noEnviar: true, max: 60,
          desde: function (valor) { return (valor("cancion").split(" - ")[0] || "").trim(); } },
        { id: "artista", et: "Artista", ayuda: "Ej.: Milo J", visible: true, noEnviar: true, max: 60,
          desde: function (valor) { var p = valor("cancion").split(" - "); return p.length > 1 ? p.slice(1).join(" - ").trim() : ""; } },
        { id: "album", et: "Álbum", ayuda: "Sale arriba. Si lo dejas vacío, arriba no sale nada", max: 40 },
        { id: "color", et: "Color de fondo", tipo: "color", inicial: "#29282c" },
        // Daniel (17/12): el cliente no sube portada; se busca la original y, si quiere una foto suya, lo pide aquí
        { id: "foto-propia", et: "Portada", tipo: "casilla", texto: "Quiero una foto mía en lugar de la portada original",
          valorSi: "Foto personalizada (la mando por WhatsApp)" }
      ],
      resumen: "Más opciones: álbum, color y portada",
      notaMas: "La portada es la original de la canción: la buscamos nosotros. Si prefieres una foto tuya, marca la casilla " +
        "y mándanos la foto por WhatsApp después del pedido. Si no eliges color, ponemos uno a juego con la portada."
    }
  };
  // «14/02/2024», «14-2-24» o «2024-02-14» → «14 de febrero de 2024». Lo que no es una fecha así, tal cual
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  function fechaLarga(t) {
    t = (t || "").trim();
    var m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/.exec(t), d, mes, a;
    if (m) { d = +m[1]; mes = +m[2]; a = +m[3]; }
    else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) { a = +m[1]; mes = +m[2]; d = +m[3]; }
    else return t;
    if (a < 100) a += a > 50 ? 1900 : 2000;
    return mes >= 1 && mes <= 12 && d >= 1 && d <= 31 ? d + " de " + MESES[mes - 1] + " de " + a : t;
  }
  // La dedicatoria va en una línea si cabe (unos 46 caracteres, según Diseño) y si no, en dos, partida por el
  // espacio más cercano a la mitad
  function partirDedicatoria(t) {
    t = t.trim().replace(/\s+/g, " ");
    if (t.length <= 46) return [t, ""];
    var mitad = t.length / 2, mejor = -1;
    for (var i = 0; i < t.length; i++) if (t[i] === " " && (mejor < 0 || Math.abs(i - mitad) < Math.abs(mejor - mitad))) mejor = i;
    return mejor < 0 ? [t, ""] : [t.slice(0, mejor), t.slice(mejor + 1)];
  }
  // Una fila de la tabla se guarda como «Bulla: 400%»
  function partirFila(v) {
    var m = /^(.*):\s*([^:]*)$/.exec(v || "");
    return m ? [m[1].trim(), m[2].trim()] : [(v || "").trim(), ""];
  }
  // Los campos extra de un personalizable: los «visible» van a la vista, el resto dentro de un desplegable
  function extrasHTML(pz, valor) {
    if (!pz.extras.length) return "";
    var e = pz.ejemplo;
    var uno = function (x) {
      var ini = x.desde ? x.desde(valor) : valor(x.id);
      if (x.fila) {
        var n = +x.id.slice(4), f = partirFila(ini), ej = e.filas[n - 1];
        return '<div class="pz-fila"><span>' + n + '</span><input data-pz="' + x.id + '" data-parte="0" aria-label="Fila ' + n + ', lo que se mide" placeholder="' +
          esc(ej[0]) + '" value="' + esc(f[0]) + '" maxlength="28"><input data-pz="' + x.id + '" data-parte="1" aria-label="Fila ' + n + ', porcentaje" placeholder="' +
          esc(ej[1]) + '" value="' + esc(f[1]) + '" maxlength="8"></div>';
      }
      if (x.tipo === "color") {
        return '<div class="campo pz-color"><span>' + esc(x.et) + '</span><div><input type="color" data-pz="' + x.id + '" value="' + esc(ini || x.inicial || "#2b4e86") +
          '"' + (ini ? "" : " data-sin-tocar") + ' aria-label="' + esc(x.et) + '"><button type="button" class="quitar" data-pz-auto="' + x.id + '">Mejor el de la portada</button></div></div>';
      }
      if (x.tipo === "lineas") {
        return '<label class="campo"><span>' + esc(x.et) + '</span><textarea data-pz="' + x.id + '" rows="5" placeholder="' + esc(x.ayuda || "") +
          '" maxlength="' + (x.max || 600) + '">' + esc((ini || "").split(" / ").join("\n")) + "</textarea></label>";
      }
      if (x.tipo === "casilla") {
        return '<label class="interruptor pz-casilla"><input type="checkbox" data-pz="' + x.id + '" data-si="' + esc(x.valorSi) + '"' +
          (ini ? " checked" : "") + "><span><b>" + esc(x.texto) + "</b></span></label>";
      }
      if (x.tipo === "imagen") {
        return '<label class="campo"><span>' + esc(x.et) + '</span><input type="file" accept="image/*" data-pz-img="' + x.id + '"></label>';
      }
      return '<label class="campo"><span>' + esc(x.et) + '</span><input data-pz="' + x.id + '" placeholder="' + esc(x.ayuda || "") +
        '" value="' + esc(ini) + '" maxlength="' + (x.max || (x.id === "nota" ? 48 : 30)) + '"></label>';
    };
    var vis = pz.extras.filter(function (x) { return x.visible; }), resto = pz.extras.filter(function (x) { return !x.visible; });
    return vis.map(uno).join("") + (resto.length ? '<details class="pz-mas"><summary>' + esc(pz.resumen || "Más opciones") + " <small>(opcional)</small></summary>" +
      (pz.notaMas ? '<p class="nota">' + esc(pz.notaMas) + "</p>" : "") + resto.map(uno).join("") + "</details>" : "");
  }
  // Lo que el cliente escribió en los campos extra: { serving: "…", fila3: "Bulla: 400%", … }
  function leerExtras(caja) {
    var v = {};
    $$("[data-pz]", caja).forEach(function (inp) {
      if (inp.hasAttribute("data-sin-tocar")) return;   // un color que el cliente no ha elegido no cuenta
      var id = inp.getAttribute("data-pz"), t = inp.type === "checkbox" ? (inp.checked ? inp.getAttribute("data-si") : "") : inp.value.trim();
      if (inp.hasAttribute("data-parte")) {
        var f = partirFila(v[id] || ":"), parte = +inp.getAttribute("data-parte");
        f[parte] = t;
        v[id] = f[0] || f[1] ? f[0] + ": " + f[1] : "";
      } else v[id] = t;
    });
    return v;
  }
  // Pone los textos en la plantilla y reduce la letra de los que no caben. Reglas de Diseño (README de
  // disenos/stickers-personalizables): con data-ancho-max, tamaño × máximo / ancho (como hace el .ai con
  // «ESQUIZOFRENIA»); el Serving size no puede pasar del borde de la tabla; el nombre de una fila deja al menos
  // 30 de aire antes de su valor. Se reduce como mucho a la mitad.
  var BORDE_TABLA = 935.497, AIRE_FILA = 30;
  function pintarPlantilla(caja, textos, vacios) {
    var svg = $("svg", caja);
    if (!svg) return;
    var poner = function (id) {
      var el = svg.getElementById ? svg.getElementById(id) : $("#" + id, svg);
      if (!el) return null;
      el.textContent = textos[id];
      el.classList.toggle("pz-ejemplo", !!(vacios && vacios[id]));
      el.style.fontSize = "";
      return el;
    };
    // Se reduce como mucho hasta data-min (por defecto, la mitad). Con data-cortar, lo que aún no cabe se corta con «…»
    var reducir = function (el, largo, max) {
      if (!(largo > max && largo > 0)) return;
      var min = parseFloat(el.getAttribute("data-min")) || .5;
      el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * Math.max(min, max / largo)).toFixed(2) + "px";
      if (el.hasAttribute("data-cortar")) {
        var t = el.textContent;
        while (t.length > 1 && el.getComputedTextLength() > max) { t = t.slice(0, -1); el.textContent = t.replace(/\s+$/, "") + "…"; }
      }
    };
    // data-lineas="2" (póster de álbum): si no cabe en data-ancho-max, el .ai lo parte en dos líneas por un espacio
    // (la segunda baja data-interlineado, misma x y misma alineación) y solo si aun así no cabe se reduce la letra
    var enLineas = function (el, max) {
      var txt = el.textContent, NS = "http://www.w3.org/2000/svg";
      if (el.getComputedTextLength() <= max || txt.indexOf(" ") < 0) { reducir(el, el.getComputedTextLength(), max); return; }
      var pal = txt.split(" "), mejor = null;
      for (var k = 1; k < pal.length; k++) {
        var a = pal.slice(0, k).join(" "), b = pal.slice(k).join(" ");
        el.textContent = a; var wa = el.getComputedTextLength();
        el.textContent = b; var wb = el.getComputedTextLength();
        if (!mejor || Math.max(wa, wb) < mejor.w) mejor = { p: [a, b], w: Math.max(wa, wb) };
      }
      var x = el.getAttribute("x"), salto = el.getAttribute("data-interlineado") || "0";
      el.textContent = "";
      mejor.p.forEach(function (linea, i) {
        var ts = document.createElementNS(NS, "tspan");
        ts.setAttribute("x", x); ts.setAttribute("dy", i ? salto : "0");
        ts.textContent = linea;
        el.appendChild(ts);
      });
      if (mejor.w > max) el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * Math.max(.5, max / mejor.w)).toFixed(2) + "px";
    };
    // Primero los valores de las filas (el nombre se mide contra su valor)
    var ids = Object.keys(textos).sort(function (a, b) { return (/-valor$/.test(b) ? 1 : 0) - (/-valor$/.test(a) ? 1 : 0); });
    ids.forEach(function (id) {
      var el = poner(id);
      if (!el || !el.getComputedTextLength) return;
      var max = parseFloat(el.getAttribute("data-ancho-max") || el.getAttribute("data-ancho"));
      if (max && el.hasAttribute("data-lineas")) { enLineas(el, max); return; }
      if (max) { reducir(el, el.getComputedTextLength(), max); return; }
      if (el.tagName.toLowerCase() === "tspan") {
        var padre = el.parentNode;
        // Si la línea entera tiene ancho máximo («La noche estrellada sobre …»), se reduce la línea entera
        var maxPadre = parseFloat(padre.getAttribute("data-ancho-max"));
        if (maxPadre) {
          padre.style.fontSize = "";
          reducir(padre, padre.getComputedTextLength(), maxPadre);
          return;
        }
        // Si no (el Serving size de Nutrition Facts): lo que pasa del borde de la tabla se le quita al tspan
        var x0 = parseFloat(padre.getAttribute("x")) || 0;
        var sobra = x0 + padre.getComputedTextLength() - BORDE_TABLA;
        if (sobra > 0) reducir(el, el.getComputedTextLength(), el.getComputedTextLength() - sobra);
        return;
      }
      var m = /^(fila\d+)-nombre$/.exec(id), valor = m && (svg.getElementById ? svg.getElementById(m[1] + "-valor") : null);
      if (valor) {
        var inicioValor = parseFloat(valor.getAttribute("x")) - valor.getComputedTextLength();
        reducir(el, el.getComputedTextLength(), inicioValor - AIRE_FILA - parseFloat(el.getAttribute("x")));
      }
    });
  }

  function abrirProducto(id, vi, editar, verGaleria) {
    var p = P[id];
    if (!p) return false;
    var linea = editar ? S.lineas.filter(function (l) { return l.k === editar; })[0] : null;
    var st = {
      vi: linea ? linea.vi : vi == null ? opcionInicial(p) : Math.min(vi, p.v.length - 1),
      ex: linea ? !!linea.ex : false,
      q: linea ? linea.q : 1,
      datos: linea ? linea.datos : []
    };
    var valor = function (fid) { var d = st.datos.filter(function (x) { return x.id === fid; })[0]; return d ? d.v : ""; };
    var galeria = conGaleria(p);
    st.elegidos = valor("galeria") ? valor("galeria").split(/,\s*/) : [];
    // Lo elegido en la galería se guarda mientras dura la visita: si el cliente va a ver un diseño original y
    // vuelve, sigue ahí. Se borra al añadirlo al pedido
    var CLAVE_GAL = "impresiona.galeria." + p.id;
    if (galeria && !linea && !st.elegidos.length) {
      try { st.elegidos = JSON.parse(sessionStorage.getItem(CLAVE_GAL)) || []; } catch (e) { st.elegidos = []; }
    }
    var guardarGal = function () { try { sessionStorage.setItem(CLAVE_GAL, JSON.stringify(st.elegidos)); } catch (e) { /* sin memoria */ } };
    // Si el cliente no ha elegido opción (entra por la galería), al volver se le pone la que encaja con lo elegido
    st.opcionTocada = !!linea || vi != null;

    var opciones = p.v.length > 1 ? '<fieldset class="grupo"><legend>Elige una opción</legend><div class="opciones">' +
      p.v.map(function (v, i) {
        return '<label><input type="radio" name="vi" value="' + i + '"' + (i === st.vi ? " checked" : "") + "><span" + (v.antes ? ' class="con-oferta"' : "") + ">" + esc(v.n) +
          "<small>" + cup(v.cup) + (v.antes ? " <em>−" + pct(v) + " %</em>" : "") + "</small></span></label>";
      }).join("") + "</div></fieldset>" : "";
    var campos = (p.campos || []).map(function (f) {
      return '<label class="campo" data-campo="' + esc(f.id) + '"><span>' + esc(f.etiqueta) + (f.requerido ? "" : "") + "</span>" +
        '<input name="' + esc(f.id) + '" value="' + esc(valor(f.id)) + '" placeholder="' + esc(f.ayuda || "") + '"' + (f.requerido ? " required" : "") + ' maxlength="160">' +
        "</label>";
    }).join("");
    var pz = PERSONALIZABLES[p.id];
    // Express no va dentro de la foto: al marcarlo, la foto (o la vista previa) se encoge y aparece un marco negro con este aviso
    var avisoExpress = '<div class="aviso-express" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.6 1.8 4.4 13.4a.9.9 0 0 0 .7 1.5h5.2l-1.6 7a.6.6 0 0 0 1 .5l9.600-12a.9.9 0 0 0-.7-1.500h-5l1.200-6.600a.6.6 0 0 0-1.200-.5z"/></svg>EXPRESS <span>Listo el mismo día</span></div>';
    var html = '<div class="cuerpo">' + (pz
      ? '<div class="ficha-vivo">' + avisoExpress + '<div id="vivo" class="pz-' + p.id + '" role="img" aria-label="Vista previa de tu diseño"></div>' +
        '<p>Vista previa: cambia mientras escribes</p>' + (pz.notaVista ? '<small class="nota-vista">' + esc(pz.notaVista) + "</small>" : "") + "</div>"
      : '<div class="foto-caja">' + avisoExpress + '<img class="ficha-foto" id="ficha-foto" src="' + grande(p.v[st.vi].foto || p.foto) + '" alt="' + esc(p.nombre) + '" width="480" height="480"></div>') +
      '<div class="ficha"><div>' + (p.etq ? '<span class="pildora promo">' + esc(p.etq) + "</span>" : "") + '<h3>' + esc(p.nombre) + '</h3><div id="ficha-precio"></div></div>' +
      (p.desc ? '<p class="desc">' + esc(p.desc) + "</p>" : "") + opciones +
      '<div id="ficha-express"></div>' + campos + (pz ? extrasHTML(pz, valor) : "") +
      (galeria ? '<div class="eleccion-galeria"><div><b>¿Sin foto? Elige de nuestra galería</b><small>' + TOTAL_GALERIA +
        ' stickers hechos por nosotros</small></div><div id="elegidos"></div>' +
        '<button type="button" class="boton pequeno" id="ver-galeria">Ver la galería</button></div>' : "") +
      (p.campos && p.campos.length ? '<p class="nota">¿Quieres otro con datos distintos? Añádelo de nuevo con los otros datos.</p>' : "") +
      (pideFotos(p) ? '<p class="nota" id="nota-fotos">📸 Las fotos o imágenes se envían por WhatsApp después de hacer el pedido.</p>' : "") +
      '<button class="compartir" id="compartir">Compartir este producto</button>' +
      "</div></div>" +
      '<div class="pie-hoja"><div class="fila-accion">' +
      '<div class="cantidad"><button type="button" data-q="-1" aria-label="Quitar uno">−</button><output id="q">' + st.q + '</output><button type="button" data-q="1" aria-label="Añadir uno">+</button></div>' +
      '<button class="boton" id="anadir"' + (p.agotado ? " disabled" : "") + "></button></div></div>";
    abrirHoja(html, CATS[p.cat].nombre);

    function actualizar() {
      var v = p.v[st.vi], ve = st.ex && v.ex ? v.ex : v;
      var desc = pct(ve);
      $("#ficha-precio").innerHTML = precioHTML(ve) + (desc ? '<span class="pildora en-linea">Ahorra ' + desc + " %</span>" : "");
      if ($("#ficha-foto")) $("#ficha-foto").src = grande(v.foto || p.foto);
      $("#ficha-express").innerHTML = v.ex ? '<label class="interruptor"><input type="checkbox" id="express"' + (st.ex ? " checked" : "") + ">" +
        "<span><b>Express: listo el mismo día</b><small>+" + cup(v.ex.cup - v.cup) + " · se prepara el mismo día en que se confirma</small></span></label>" : "";
      if (!v.ex) st.ex = false;
      var cuerpo = $("#capa .cuerpo");
      if (cuerpo) cuerpo.classList.toggle("es-express", !!st.ex);
      var ex = $("#express");
      if (ex) ex.addEventListener("change", function () { st.ex = ex.checked; actualizar(); });
      $("#q").textContent = st.q;
      $("#anadir").textContent = p.agotado ? "Agotado" : (linea ? "Guardar cambios · " : "Añadir al pedido · ") + cup(ve.cup * st.q);
      if (galeria) pintarElegidos();
    }
    // Los stickers elegidos de la galería, en pequeño, y qué falta por mandar como foto
    function pintarElegidos() {
      var caben = cabenEn(p, st.vi, st.q), n = st.elegidos.length;
      $("#elegidos").innerHTML = n ? '<ul class="mini-stickers">' + st.elegidos.map(function (c) {
        return '<li style="' + estiloSticker(c, true) + '"><span class="sr">' + c + "</span></li>";
      }).join("") + "</ul><small>" + n + (n === 1 ? " elegido: " : " elegidos: ") + esc(st.elegidos.join(", ")) + "</small>" +
        (n > caben ? '<p class="texto-error">Esta opción lleva ' + caben + " stickers y elegiste " + n + ". Sube la cantidad o elige otra opción.</p>" :
         n < caben && caben < Infinity ? '<p class="falta-poco">Te faltan ' + (caben - n) + " para completar " + esc(nombreCorto(p.v[st.vi].n)) +
           (st.q > 1 ? " × " + st.q : "") + ": elige más en la galería o mándalos como foto.</p>" : "") : "";
      $("#ver-galeria").textContent = n ? "Cambiar los elegidos" : "Ver la galería";
      var nota = $("#nota-fotos");
      if (nota) nota.textContent = !n ? "📸 Las fotos o imágenes se envían por WhatsApp después de hacer el pedido." :
        n >= caben ? "✓ Todos tus stickers son de la galería: no hace falta mandar fotos." :
        "📸 Los " + (caben < Infinity ? caben - n + " " : "") + "que no son de la galería, mándalos como foto por WhatsApp después de hacer el pedido.";
    }
    // Al volver de la galería: si lo elegido no cabe en la opción (o el cliente aún no había elegido opción), se le
    // pone la opción y cantidad más baratas en las que caben todos; a igual precio, la que deja menos huecos.
    function ajustarOpcion() {
      var n = st.elegidos.length;
      if (!n) return;
      var porOpcion = p.v.map(function (v, i) { return cabenEn(p, i, 1); });
      if (porOpcion.some(function (x) { return x === Infinity; })) return;
      if (n <= cabenEn(p, st.vi, st.q) && st.opcionTocada) return;
      var antes = st.vi, antesQ = st.q, mejor = null;
      porOpcion.forEach(function (c, i) {
        if (p.v[i].agotado) return;
        var q = Math.ceil(n / c), v = st.ex && p.v[i].ex ? p.v[i].ex : p.v[i];
        var cand = { vi: i, q: q, precio: v.cup * q, huecos: c * q - n };
        if (q <= 99 && (!mejor || cand.precio < mejor.precio || (cand.precio === mejor.precio && cand.huecos < mejor.huecos))) mejor = cand;
      });
      if (!mejor) return;
      st.vi = mejor.vi; st.q = mejor.q;
      var r = $('input[name="vi"][value="' + st.vi + '"]');
      if (r) r.checked = true;
      if (st.vi !== antes || st.q !== antesQ) aviso("Te pusimos " + p.v[st.vi].n + (st.q > 1 ? " × " + st.q : "") + " para tus " + n + " stickers");
    }
    actualizar();
    // Personalizador: carga la plantilla una vez y la repinta con cada tecla
    if (pz) {
      var ficha = $("#capa .ficha"), vivo = $("#vivo"), estadoPz = {};
      // Campos del catálogo que el personalizador sustituye (se rellenan solos, ver «sincronizar»)
      (pz.ocultar || []).forEach(function (k) {
        var inp = $('input[name="' + k + '"]', ficha);
        if (inp) inp.closest(".campo").classList.add("oculto");
      });
      var repintar = function () {
        var extra = leerExtras(ficha), vacios = {};
        var val = function (k) {
          var inp = $('input[name="' + k + '"]', ficha);
          return inp ? inp.value.trim() : extra[k] || "";
        };
        if (pz.sincronizar) {
          var s = pz.sincronizar(function (k) { return extra[k] || ""; });
          Object.keys(s).forEach(function (k) { var inp = $('input[name="' + k + '"]', ficha); if (inp) inp.value = s[k] || ""; });
        }
        var t = pz.textos(val);
        if (pz.vacios) vacios = pz.vacios(val);
        if (pz.dibujar && $("svg", vivo)) pz.dibujar($("svg", vivo), val, estadoPz);
        // Lo que sale del ejemplo (el cliente no lo escribió) se ve en gris
        if (pz.ejemplo) Object.keys(t).forEach(function (k) {
          var base = k.replace(/-(nombre|valor)$/, "");
          if (!val(base)) vacios[k] = 1;
          if (/-(nombre|valor)$/.test(k) && val(base)) {
            var f = partirFila(val(base));
            if (!f[/-nombre$/.test(k) ? 0 : 1]) vacios[k] = 1;
          }
        });
        pintarPlantilla(vivo, t, vacios);
      };
      // Si cada opción tiene su propia plantilla (svgPorOpcion: el XL del póster de álbum es otro diseño), al cambiar
      // de opción se carga la suya y se repinta con lo que ya escribió el cliente
      var plantillaDe = function () { return pz.svgPorOpcion ? pz.svgPorOpcion[st.vi] || pz.svgPorOpcion[0] : pz.svg; };
      var cargada = null;
      var cargar = function () {
        var url = plantillaDe();
        if (url === cargada) return;
        cargada = url;
        fetch(url).then(function (r) { return r.ok ? r.text() : ""; }).then(function (s) {
          if (!s || !document.contains(vivo) || url !== cargada) return;
          vivo.innerHTML = s;
          repintar();
          // Con la letra ya cargada, se vuelve a medir (si no, los textos largos se reducirían con la letra de respaldo)
          if (document.fonts && document.fonts.ready) document.fonts.ready.then(repintar);
        }).catch(function () {
          vivo.innerHTML = '<img class="ficha-foto" src="' + grande(p.foto) + '" alt="' + esc(p.nombre) + '" width="480" height="480">';
        });
      };
      cargar();
      // Después de que la ficha apunte la opción nueva en st.vi (su manejador se añade más abajo)
      $$('input[name="vi"]').forEach(function (r) { r.addEventListener("change", function () { setTimeout(cargar, 0); }); });
      ficha.addEventListener("input", function (e) {
        if (e.target.hasAttribute && e.target.hasAttribute("data-sin-tocar")) e.target.removeAttribute("data-sin-tocar");
        repintar();
      });
      // «Usar el de la portada»: el color vuelve a salir solo de la imagen
      $$("[data-pz-auto]", ficha).forEach(function (b) {
        b.addEventListener("click", function () {
          var c = $('[data-pz="' + b.getAttribute("data-pz-auto") + '"]', ficha);
          if (c) c.setAttribute("data-sin-tocar", "");
          repintar();
        });
      });
      // La portada de prueba: se lee en el móvil (no se sube a ningún sitio) y de ella sale el color del fondo,
      // un tono oscuro de su color medio, como hace el reproductor
      $$("[data-pz-img]", ficha).forEach(function (inp) {
        inp.addEventListener("change", function () {
          var f = inp.files && inp.files[0];
          if (!f) return;
          if (estadoPz.portada) URL.revokeObjectURL(estadoPz.portada);
          estadoPz.portada = URL.createObjectURL(f);
          var im = new Image();
          im.onload = function () {
            try {
              var cv = document.createElement("canvas"); cv.width = cv.height = 24;
              var cx = cv.getContext("2d"); cx.drawImage(im, 0, 0, 24, 24);
              var d = cx.getImageData(0, 0, 24, 24).data, r = 0, g = 0, b = 0;
              for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
              var n = d.length / 4, k = 0.45;
              estadoPz.colorPortada = "rgb(" + Math.round(r / n * k) + "," + Math.round(g / n * k) + "," + Math.round(b / n * k) + ")";
            } catch (er) { estadoPz.colorPortada = null; }
            repintar();
          };
          im.src = estadoPz.portada;
          repintar();
        });
      });
    }
    if (galeria) {
      var verla = function () {
        abrirGaleria(st.elegidos, guardarGal, function () {
          ajustarOpcion(); actualizar();
          var b = $("#ver-galeria");
          if (b) b.focus({ preventScroll: true });
        });
      };
      $("#ver-galeria").addEventListener("click", verla);
      if (verGaleria) verla();
    }

    $$('input[name="vi"]').forEach(function (r) { r.addEventListener("change", function () { st.vi = +r.value; st.opcionTocada = true; actualizar(); }); });
    $$("[data-q]").forEach(function (b) {
      b.addEventListener("click", function () { st.q = Math.max(1, Math.min(99, st.q + (+b.getAttribute("data-q")))); actualizar(); });
    });
    $("#compartir").addEventListener("click", function () {
      var url = location.href.split("#")[0] + "#" + p.id + (st.vi ? "/" + st.vi : "");
      if (navigator.share) navigator.share({ title: p.nombre, text: p.nombre + " · ImpresionA", url: url }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { aviso("Enlace copiado"); });
      else prompt("Copia este enlace:", url);
    });
    $("#anadir").addEventListener("click", function () {
      var datos = [], falta = null;
      (p.campos || []).forEach(function (f) {
        var inp = $('input[name="' + f.id + '"]'), v = inp.value.trim();
        marcarError(inp, f.requerido && !v ? "Escribe " + f.etiqueta.toLowerCase().replace(/\s*\(opcional\)/i, "") + "." : null);
        if (f.requerido && !v && !falta) falta = inp;
        if (v) datos.push({ id: f.id, et: f.etiqueta.replace(/\s*\(opcional\)/i, ""), v: v });
      });
      // Si el campo que falta lo sustituye el personalizador (oculto), el aviso va al primer campo visible de este
      if (falta && falta.closest(".campo").classList.contains("oculto")) {
        var vis = $("#capa .ficha [data-pz]:not([type=color])");
        if (vis) { vis.focus(); aviso("Completa: " + vis.closest(".campo").querySelector("span").textContent); return; }
      }
      if (falta) { falta.focus(); aviso("Completa: " + falta.closest(".campo").querySelector("span").textContent); return; }
      if (galeria && st.elegidos.length) {
        if (st.elegidos.length > cabenEn(p, st.vi, st.q)) { $("#elegidos").scrollIntoView({ block: "center" }); aviso("Elegiste más stickers de los que lleva esta opción"); return; }
        datos.push({ id: "galeria", et: "De la galería", v: st.elegidos.join(", ") });
      }
      if (galeria) try { sessionStorage.removeItem(CLAVE_GAL); } catch (e) { /* sin memoria */ }
      // Lo personalizado de la tabla va con el pedido (solo lo que el cliente escribió)
      if (pz) {
        var extra = leerExtras($("#capa .ficha"));
        pz.extras.forEach(function (x) {
          if (!extra[x.id] || x.noEnviar) return;
          // Las listas (una canción por línea) van en una sola línea del mensaje: «Uno / Dos / Tres»
          var v = x.tipo === "lineas" ? extra[x.id].split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean).join(" / ") : extra[x.id];
          datos.push({ id: x.id, et: x.et.replace(/\s*\(.*\)$/, ""), v: v });
        });
      }
      var k = [p.id, st.vi, st.ex ? 1 : 0, JSON.stringify(datos)].join("|");
      if (linea) S.lineas = S.lineas.filter(function (l) { return l !== linea; });
      var igual = S.lineas.filter(function (l) { return l.k === k; })[0];
      if (igual) igual.q = Math.min(99, igual.q + st.q);
      else S.lineas.push({ k: k, id: p.id, vi: st.vi, ex: st.ex && !!p.v[st.vi].ex, q: st.q, datos: datos });
      guardar();
      if (linea) { quitarHoja(); abrirPedido(); }
      else { cerrar(); aviso("Añadido al pedido ✓"); }
    });
    return true;
  }

  /* ---------- combo sugerido ---------- */
  function comboSugerido() {
    var mejor = null;
    C.productos.forEach(function (combo) {
      if (!combo.contiene || combo.agotado) return;
      var coste = 0, ok = combo.contiene.every(function (c) {
        var n = 0;
        S.lineas.forEach(function (l) { if (l.id === c.id && l.vi === c.variante && !l.ex) n += l.q; });
        var comp = P[c.id];
        if (!comp || !comp.v[c.variante]) return false;
        coste += comp.v[c.variante].cup * c.n;
        return n >= c.n;
      });
      var ahorro = coste - combo.v[0].cup;
      if (ok && ahorro > 0 && (!mejor || ahorro > mejor.ahorro)) mejor = { combo: combo, ahorro: ahorro };
    });
    return mejor;
  }
  function cambiarPorCombo(combo) {
    var quitados = [];
    combo.contiene.forEach(function (c) {
      var resta = c.n;
      S.lineas.forEach(function (l) {
        if (!resta || l.id !== c.id || l.vi !== c.variante || l.ex) return;
        var t = Math.min(resta, l.q);
        l.q -= t; resta -= t;
        for (var i = 0; i < t; i++) quitados = quitados.concat(l.datos);
      });
    });
    S.lineas = S.lineas.filter(function (l) { return l.q > 0; });
    var usados = [], datos = [];
    (combo.campos || []).forEach(function (f) {
      for (var i = 0; i < quitados.length; i++) {
        var d = quitados[i];
        if (usados.indexOf(i) < 0 && (d.id === f.id || f.id.indexOf(d.id) === 0)) {
          usados.push(i); datos.push({ id: f.id, et: f.etiqueta.replace(/\s*\(opcional\)/i, ""), v: d.v }); return;
        }
      }
    });
    quitados.forEach(function (d, i) { if (usados.indexOf(i) < 0) datos.push(d); });
    var k = [combo.id, 0, 0, JSON.stringify(datos)].join("|");
    S.lineas.push({ k: k, id: combo.id, vi: 0, ex: false, q: 1, datos: datos });
    guardar();
  }
  function faltanDatos(l) {
    return (P[l.id].campos || []).filter(function (f) {
      return f.requerido && !l.datos.some(function (d) { return d.id === f.id && d.v; });
    });
  }

  /* ---------- referidos ---------- */
  // Un cliente comparte el catálogo con ?ref=RXXXXX (su código de la tarjeta de fidelidad). Daniel (18/12): el
  // código solo viaja con el pedido (en el vale y a la tarjeta) cuando el cliente ABRIÓ el catálogo por ese enlace.
  // Se recuerda mientras dure esa pestaña (sessionStorage, para que no se pierda al recargar), no en el móvil:
  // antes se guardaba 30 días y salía en todos los pedidos siguientes de quien había aceptado una invitación.
  // Al aprobar el pedido, quien invitó gana la medalla «Altavoz».
  var REF = "";
  function referido() {
    if (REF) return REF;
    try { return sessionStorage.getItem("impresiona_ref") || ""; } catch (e) { return ""; }
  }
  (function () {
    // Lo que guardaba la versión anterior (30 días en el móvil) se borra
    try { localStorage.removeItem("impresiona_ref"); } catch (e) { /* sin memoria */ }
    var c = (new URLSearchParams(location.search).get("ref") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^R[A-Z0-9]{5}$/.test(c)) return;
    REF = c;
    try { sessionStorage.setItem("impresiona_ref", c); } catch (e) { /* sin memoria */ }
  })();

  /* ---------- pedido ---------- */
  function abrirPedido() {
    abrirHoja('<div class="cuerpo"><div class="ficha" id="pedido"></div></div><div class="pie-hoja" id="pedido-pie"></div>', "Tu pedido");
    pintarPedido();
  }

  function pintarPedido() {
    var cont = $("#pedido"), pie = $("#pedido-pie");
    if (!cont) return;
    if (!S.lineas.length) {
      cont.innerHTML = '<div class="vacio"><b>Tu pedido está vacío</b>Añade productos desde el catálogo.</div>';
      pie.innerHTML = '<button class="boton ancho" data-cerrar-pedido>Ver el catálogo</button>';
      $("[data-cerrar-pedido]").addEventListener("click", cerrar);
      return;
    }
    caducarEnviado();
    var t = calcular(), sug = comboSugerido();
    // Aviso de un pedido ya enviado, que sigue en el carrito durante 1 hora
    var yaEnviado = S.enviado && S.lineas.length
      ? '<div class="sugerencia ya-enviado"><span>✉️ Este pedido se envió hace <b>' + Math.max(1, Math.round((Date.now() - S.enviado) / 6e4)) +
        ' min</b>. Lo guardamos 1 hora por si el mensaje no llegó a salir: puedes enviarlo de nuevo. Si ya lo enviaste y quieres hacer otro pedido, vacía el carrito.</span>' +
        '<button class="boton secundario" id="vaciar-carrito">Vaciar el carrito</button></div>' : "";
    var lineas = t.filas.map(function (f) {
      var l = f.l, p = P[l.id], v = p.v[l.vi], falta = faltanDatos(l);
      var detalle = l.datos.map(function (d) { return esc(d.et) + ": " + esc(d.v); }).join(" · ");
      return '<li class="linea-pedido" data-k="' + esc(l.k) + '"><img src="' + mini(v.foto || p.foto) + '" alt="" loading="lazy" width="64" height="64">' +
        "<div><h4>" + esc(nombreLinea(l)) + "</h4>" +
        "<p>" + cup(unidad(l)) + " c/u" + (detalle ? " · " + detalle : "") + "</p>" +
        (falta.length ? '<p class="texto-error">Faltan datos: ' + esc(falta.map(function (x) { return x.etiqueta; }).join(", ")) + "</p>" : "") +
        '<div class="abajo"><div class="cantidad"><button data-mas="-1" aria-label="Quitar uno">−</button><output>' + l.q + '</output><button data-mas="1" aria-label="Añadir uno">+</button></div>' +
        "<span><b>" + cup(f.importe) + "</b></span></div>" +
        '<button class="quitar" data-editar>' + (falta.length ? "Completar datos" : "Editar") + '</button> <button class="quitar" data-quitar>Quitar</button>' +
        "</div></li>";
    }).join("");

    var entregas = (N.domicilio ? '<label><input type="radio" name="entrega" value="domicilio"' + (S.entrega === "domicilio" ? " checked" : "") + "><span>Domicilio<small>Envío aparte, se confirma después</small></span></label>" : "") +
      (N.recogida ? '<label><input type="radio" name="entrega" value="recogida"' + (S.entrega === "recogida" ? " checked" : "") + "><span>Recogida<small>En " + esc(N.lugar.split(",")[0]) + ", sin coste</small></span></label>" : "");
    var dom = S.entrega === "domicilio";

    cont.innerHTML = yaEnviado + '<ul class="lineas">' + lineas + "</ul>" +
      (sug ? '<div class="sugerencia"><span>💡 Si lo pide como combo <b>«' + esc(sug.combo.nombre) + "»</b> ahorra <b>" + cup(sug.ahorro) + "</b>.</span>" +
        '<button class="boton" id="usar-combo">Cambiar al combo</button></div>' : "") +
      '<fieldset class="grupo"><legend>Entrega</legend><div class="opciones">' + entregas + "</div></fieldset>" +
      '<p class="nota">Los campos sin «(opcional)» son obligatorios. Con tu teléfono te sumamos los sellos de tu tarjeta de fidelidad ImpresionA.</p>' +
      '<label class="campo"><span>Tu nombre</span><input id="c-nombre" autocomplete="name" required value="' + esc(CLIENTE.nombre || "") + '" maxlength="60"></label>' +
      '<label class="campo"><span>Tu teléfono</span><input id="c-tel" type="tel" inputmode="tel" autocomplete="tel" required value="' + esc(CLIENTE.tel || "") + '" maxlength="20"></label>' +
      (dom ? '<label class="campo"><span>Dirección de entrega</span><textarea id="c-dir" autocomplete="street-address" required maxlength="200" placeholder="Calle, número, entre calles, municipio">' + esc(CLIENTE.dir || "") + "</textarea></label>" : "") +
      '<label class="campo"><span>Nota (opcional)</span><textarea id="c-nota" maxlength="300">' + esc(S.nota || "") + "</textarea></label>" +
      '<div class="totales"><div><span>Productos (' + t.piezas + ")</span><span>" + cup(t.total) + "</span></div>" +
      "<div><span>" + (dom ? "Envío" : "Recogida") + "</span><span>" + (dom ? "a confirmar" : "sin coste") + "</span></div>" +
      '<div class="total"><span>Total</span><span>' + cup(t.total) + "</span></div></div>" +
      '<ul class="avisos"><li>Plazo: de 2 a 4 días.</li>' +
      "<li>Antes de imprimir te enviamos una vista previa para tu aprobación.</li>" +
      "<li>Pago: la mitad por transferencia al aprobar la vista previa y la otra mitad al recibir.</li>" +
      (dom ? "<li>El envío se cobra aparte según la distancia; te lo confirmamos antes de salir.</li>" : "") + "</ul>";

    pie.innerHTML = '<button class="boton ancho" id="enviar">' + (S.enviado ? "Enviar de nuevo por WhatsApp" : "Enviar pedido por WhatsApp") + " · " + cup(t.total) + "</button>";
    if ($("#vaciar-carrito")) $("#vaciar-carrito").addEventListener("click", function () {
      S = { lineas: [], entrega: S.entrega };
      guardar(); pintarPedido(); aviso("Carrito vacío");
    });

    $$(".linea-pedido").forEach(function (li) {
      var l = S.lineas.filter(function (x) { return x.k === li.getAttribute("data-k"); })[0];
      $$("[data-mas]", li).forEach(function (b) {
        b.addEventListener("click", function () {
          l.q += +b.getAttribute("data-mas");
          if (l.q < 1) S.lineas = S.lineas.filter(function (x) { return x !== l; });
          guardar(); pintarPedido();
        });
      });
      $("[data-quitar]", li).addEventListener("click", function () {
        S.lineas = S.lineas.filter(function (x) { return x !== l; }); guardar(); pintarPedido();
      });
      $("[data-editar]", li).addEventListener("click", function () {
        quitarHoja(); abrirProducto(l.id, l.vi, l.k);
      });
    });
    if (sug) $("#usar-combo").addEventListener("click", function () { cambiarPorCombo(sug.combo); pintarPedido(); aviso("Cambiado al combo ✓"); });
    $$('input[name="entrega"]').forEach(function (r) {
      r.addEventListener("change", function () { recordar(); S.entrega = r.value; guardar(); pintarPedido(); });
    });
    ["#c-nombre", "#c-tel", "#c-dir", "#c-nota"].forEach(function (s) {
      var e = $(s);
      if (e) e.addEventListener("input", function () {
        recordar();
        if (e.value.trim() && e.closest(".campo").classList.contains("error")) marcarError(e, null);
      });
    });
    $("#enviar").addEventListener("click", enviar);
  }

  function recordar() {
    var v = function (s) { var e = $(s); return e ? e.value.trim() : null; };
    if (v("#c-nombre") !== null) CLIENTE.nombre = v("#c-nombre");
    if (v("#c-tel") !== null) CLIENTE.tel = v("#c-tel");
    if (v("#c-dir") !== null) CLIENTE.dir = v("#c-dir");
    S.nota = v("#c-nota") || "";
    escribir("impresiona.cliente", CLIENTE); escribir("impresiona.pedido", S);
  }

  // «sábado 19/12 - lunes 21/12»: de 2 a 4 días desde hoy (la fecha de La Habana, aunque el móvil esté en otra hora)
  function fechaAproximada() {
    var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"], p = {};
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/Havana", year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    } catch (e) { p = {}; }
    var h = new Date(), base = p.year ? Date.UTC(+p.year, +p.month - 1, +p.day, 12) : Date.UTC(h.getFullYear(), h.getMonth(), h.getDate(), 12);
    var dos = function (n) { return (n < 10 ? "0" : "") + n; };
    var dia = function (n) { var d = new Date(base + n * 864e5); return DIAS[d.getUTCDay()] + " " + dos(d.getUTCDate()) + "/" + dos(d.getUTCMonth() + 1); };
    return dia(2) + " - " + dia(4);
  }

  function numeroPedido() {
    var d = new Date(), az = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", s = "";
    for (var i = 0; i < 5; i++) s += az[Math.floor(Math.random() * az.length)];
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return "MD" + String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) + "-" + s;
  }

  function enviar() {
    recordar();
    var falta = null;
    [["#c-nombre", "tu nombre"], ["#c-tel", "tu teléfono"], ["#c-dir", "la dirección de entrega"]].forEach(function (c) {
      var e = $(c[0]);
      if (!e) return;
      var vacio = !e.value.trim(), corto = c[0] === "#c-tel" && !vacio && e.value.replace(/\D/g, "").length < 8;
      var mal = vacio || corto;
      marcarError(e, vacio ? "Escribe " + c[1] + "." : corto ? "El teléfono debe tener al menos 8 cifras." : null);
      if (mal && !falta) falta = [e, c[1]];
    });
    if (falta) { falta[0].focus(); aviso("Escribe " + falta[1]); return; }
    var incompleta = S.lineas.filter(function (l) { return faltanDatos(l).length; })[0];
    if (incompleta) { aviso("Completa los datos de «" + P[incompleta.id].nombre + "»"); return; }

    var t = calcular();
    // Si el cliente reenvía el mismo carrito dentro de la hora, el pedido conserva su número (la tarjeta de
    // fidelidad ignora un número repetido, así no se duplica); si lo ha cambiado, es un pedido nuevo
    var firma = firmaCarrito(), ahora = Date.now();
    var reenvio = S.enviado && ahora - S.enviado <= HORA && S.firma === firma && S.numero;
    var numero = reenvio ? S.numero : numeroPedido();
    var dom = S.entrega === "domicilio";
    // Daniel (18/12): el vale empieza por «Sería:» (sin «Entonces») y trae lo que se paga por adelantado (la mitad
    // del pedido, sin mensajería) y al recoger (la otra mitad, más la mensajería, que se confirma aparte)
    var adelanto = Math.round(t.total / 2), resto = t.total - adelanto;
    var m = ["Holaa, quiero hacer este pedido desde el catálogo 🧾 " + numero, "", "Sería:"];
    t.filas.forEach(function (f) {
      var v = varianteDe(f.l);
      m.push(f.importe + " - " + (f.l.q > 1 ? f.l.q + " x " : "") + v.vale);
    });
    m.push("=", String(t.total), "");
    m.push("Monto a pagar por adelantado: " + adelanto);
    m.push("Monto a pagar a la hora de recoger el pedido: " + resto + (dom ? " + mensajería (a confirmar)" : ""));
    if (dom) m.push("🚚 Entrega: a domicilio (el envío se cobra aparte)");
    // Recogida: se pone la dirección real del local, no «recoger en el local»
    m.push("📍Dirección: " + (dom ? CLIENTE.dir.replace(/\s*\n\s*/g, ", ") : N.direccion_local));
    m.push("⏰Fecha aproximada: " + fechaAproximada());
    m.push("👤 Nombre: " + CLIENTE.nombre);
    m.push("📱: " + CLIENTE.tel);
    var detalles = S.lineas.filter(function (l) { return l.datos.length; }).map(function (l) {
      return "• " + nombreLinea(l) + ": " + l.datos.map(function (d) { return d.et + ": " + d.v; }).join("; ");
    });
    if (detalles.length) m.push("📝 Detalles:", detalles.join("\n"));
    if (S.nota) m.push("💬 Nota: " + S.nota.replace(/\s*\n\s*/g, " "));
    var ref = referido();
    if (ref) m.push("🤝 Me invitó: " + ref);
    var url = "https://api.whatsapp.com/send?phone=" + N.whatsapp + "&text=" + encodeURIComponent(m.join("\n"));
    // Copia del pedido para la tarjeta de fidelidad: queda pendiente hasta que Daniel la aprueba.
    // sendBeacon no espera respuesta ni retrasa la apertura de WhatsApp; si falla, el pedido sigue igual.
    if (N.tarjeta_api && navigator.sendBeacon) {
      try {
        navigator.sendBeacon(N.tarjeta_api, new Blob([JSON.stringify({
          accion: "pedido", pedido: numero, nombre: CLIENTE.nombre, telefono: CLIENTE.tel, ref: ref,
          lineas: t.filas.map(function (f) {
            return { vale: varianteDe(f.l).vale, nombre: nombreLinea(f.l), q: f.l.q, cup: f.importe, ex: !!f.l.ex };
          })
        })], { type: "text/plain;charset=utf-8" }));
      } catch (e) { /* sin copia para la tarjeta; el pedido por WhatsApp no se ve afectado */ }
    }
    // El carrito NO se vacía: queda guardado 1 hora por si el mensaje no llegó a salir (ver caducarEnviado). Si el
    // cliente ya lo envió y quiere otro pedido, lo vacía desde el aviso del carrito.
    S.enviado = ahora; S.numero = numero; S.firma = firma;
    guardar();
    abiertaPorNosotros = false;
    history.replaceState(null, "", location.pathname + location.search);
    quitarHoja();
    location.href = url;
  }

  /* ---------- barra inferior ---------- */
  function pintarBarra() {
    caducarEnviado();
    var t = calcular(), hay = t.piezas > 0;
    $("#barra").classList.toggle("oculto", !hay || !!$("#capa .hoja"));
    $("#contador").classList.toggle("oculto", !hay);
    $("#contador").textContent = t.piezas;
    $("#barra-texto").textContent = t.piezas + (t.piezas === 1 ? " producto · " : " productos · ") + cup(t.total);
  }

  /* ---------- rutas ---------- */
  function ruta() {
    var h = location.hash.slice(1);
    try { h = decodeURIComponent(h); } catch (e) { h = ""; }   // un enlace mal formado (#%) no rompe la página
    if (!h || CATS[h]) { quitarHoja(); pintarBarra(); return; }
    if (h === "pedido") { abrirPedido(); pintarBarra(); return; }
    var partes = h.split("/");
    // #stickers-5/galeria abre la ficha con la galería ya abierta
    var verGal = partes[1] === "galeria";
    if (!abrirProducto(partes[0], partes[1] && !verGal ? +partes[1] : null, null, verGal)) quitarHoja();
    pintarBarra();
  }

  pintarInicio();
  // Safari en iPhone solo aplica :active (el efecto de pulsar) si la página escucha toques.
  document.addEventListener("touchstart", function () {}, { passive: true });
  window.addEventListener("hashchange", ruta);
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    var h = a.getAttribute("href").slice(1);
    if (h && !CATS[h]) { e.preventDefault(); ir(h); }
  });
  $("#abrir-pedido").addEventListener("click", function () { ir("pedido"); });
  $("#ver-pedido").addEventListener("click", function () { ir("pedido"); });
  $("#abrir-buscador").addEventListener("click", function () {
    var b = $("#buscador"), abierto = b.classList.toggle("oculto") === false;
    this.setAttribute("aria-expanded", abierto);
    // La barra de categorías se pega justo debajo de la cabecera, mida lo que mida.
    document.documentElement.style.setProperty("--alto-cab", $(".cab").offsetHeight + "px");
    if (abierto) $("#busqueda").focus(); else { $("#busqueda").value = ""; buscar(""); }
  });
  $("#busqueda").addEventListener("input", function () { buscar(this.value); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (galeriaAbierta) galeriaAbierta.volver();   // con la galería abierta, Escape vuelve a la ficha
    else if ($("#capa .hoja")) cerrar();
  });
  ruta();
  pintarBarra();

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
