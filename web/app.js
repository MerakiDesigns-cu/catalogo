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
  S.lineas = (S.lineas || []).filter(function (l) { return P[l.id] && P[l.id].v[l.vi]; });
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
      '<div class="marco"><img class="foto" ' + fotoTarjeta(p.foto) + ' alt="" loading="lazy" decoding="async" width="480" height="480">' + pild +
      '</div><div class="info"><h3>' + esc(p.nombre) + "</h3>" + precioHTML(v, p.v.length > 1) +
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
      var falta = !est ? "Elija cuántas estrellas nos da." : nombre.length < 2 ? "Escriba su nombre." :
        texto.length < 5 ? "Cuéntenos un poco más en su opinión." : tel && tel.length < 8 ? "El teléfono debe tener al menos 8 cifras." : "";
      error.textContent = falta;
      if (falta) return;
      enviar.disabled = true; enviar.textContent = "Enviando…";
      fetch(N.tarjeta_api, {
        method: "POST", credentials: "omit", redirect: "follow", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ accion: "resena", estrellas: +est.value, nombre: nombre, texto: texto, telefono: tel, web: $("#r-web").value })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.ok) throw new Error(j.error === "limite" ? "Hemos recibido muchas reseñas seguidas. Pruebe de nuevo más tarde." : "No se pudo enviar.");
        form.remove(); $("#gracias-resena").classList.remove("oculto");
      }).catch(function (er) {
        error.textContent = (er && /seguidas/.test(er.message) ? er.message : "No se pudo enviar. Compruebe la conexión y pruebe de nuevo.");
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
    C.categorias.forEach(function (c) {
      var ps = C.productos.filter(function (p) { return p.cat === c.id; });
      if (!ps.length) return;
      ps.sort(function (a, b) { return (a.agotado ? 1 : 0) - (b.agotado ? 1 : 0); });
      chips.push('<a href="#' + c.id + '">' + esc(c.nombre) + "</a>");
      var extra = c.id === "posters-xl"
        ? '<a class="tarjeta encargo" href="#poster-pelicula-serie/1" data-buscar="' + esc(norm("encargo poster xl pelicula serie anime")) + '">' +
          "<h3>¿No está su serie o película?</h3><p>Se lo hacemos por encargo en 30×45 cm.</p>" +
          '<span class="boton pequeno">Pedir por encargo</span></a>'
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
    $$(".fila-envoltura").forEach(prepararFila);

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
      '<p class="enlace-diseno"><a href="https://merakidesigns-cu.github.io/">Conozca Meraki Designs →</a></p>' +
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
      $$(".seccion[id]").forEach(function (s) { if (CATS[s.id]) io.observe(s); });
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

  function abrirProducto(id, vi, editar) {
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

    var opciones = p.v.length > 1 ? '<fieldset class="grupo"><legend>Elija una opción</legend><div class="opciones">' +
      p.v.map(function (v, i) {
        return '<label><input type="radio" name="vi" value="' + i + '"' + (i === st.vi ? " checked" : "") + "><span" + (v.antes ? ' class="con-oferta"' : "") + ">" + esc(v.n) +
          "<small>" + cup(v.cup) + (v.antes ? " <em>−" + pct(v) + " %</em>" : "") + "</small></span></label>";
      }).join("") + "</div></fieldset>" : "";
    var campos = (p.campos || []).map(function (f) {
      return '<label class="campo" data-campo="' + esc(f.id) + '"><span>' + esc(f.etiqueta) + (f.requerido ? "" : "") + "</span>" +
        '<input name="' + esc(f.id) + '" value="' + esc(valor(f.id)) + '" placeholder="' + esc(f.ayuda || "") + '"' + (f.requerido ? " required" : "") + ' maxlength="160">' +
        "</label>";
    }).join("");
    var html = '<div class="cuerpo"><img class="ficha-foto" id="ficha-foto" src="' + grande(p.v[st.vi].foto || p.foto) + '" alt="' + esc(p.nombre) + '" width="480" height="480">' +
      '<div class="ficha"><div><h3>' + esc(p.nombre) + '</h3><div id="ficha-precio"></div></div>' +
      (p.desc ? '<p class="desc">' + esc(p.desc) + "</p>" : "") + opciones +
      '<div id="ficha-express"></div>' + campos +
      (p.campos && p.campos.length ? '<p class="nota">¿Quiere otro con datos distintos? Añádalo de nuevo con los otros datos.</p>' : "") +
      (pideFotos(p) ? '<p class="nota">📸 Las fotos o imágenes se envían por WhatsApp después de hacer el pedido.</p>' : "") +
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
      $("#ficha-foto").src = grande(v.foto || p.foto);
      $("#ficha-express").innerHTML = v.ex ? '<label class="interruptor"><input type="checkbox" id="express"' + (st.ex ? " checked" : "") + ">" +
        "<span><b>Express: listo el mismo día</b><small>+" + cup(v.ex.cup - v.cup) + " · se prepara el mismo día en que se confirma</small></span></label>" : "";
      if (!v.ex) st.ex = false;
      var ex = $("#express");
      if (ex) ex.addEventListener("change", function () { st.ex = ex.checked; actualizar(); });
      $("#q").textContent = st.q;
      $("#anadir").textContent = p.agotado ? "Agotado" : (linea ? "Guardar cambios · " : "Añadir al pedido · ") + cup(ve.cup * st.q);
    }
    actualizar();

    $$('input[name="vi"]').forEach(function (r) { r.addEventListener("change", function () { st.vi = +r.value; actualizar(); }); });
    $$("[data-q]").forEach(function (b) {
      b.addEventListener("click", function () { st.q = Math.max(1, Math.min(99, st.q + (+b.getAttribute("data-q")))); actualizar(); });
    });
    $("#compartir").addEventListener("click", function () {
      var url = location.href.split("#")[0] + "#" + p.id + (st.vi ? "/" + st.vi : "");
      if (navigator.share) navigator.share({ title: p.nombre, text: p.nombre + " · ImpresionA", url: url }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { aviso("Enlace copiado"); });
      else prompt("Copie este enlace:", url);
    });
    $("#anadir").addEventListener("click", function () {
      var datos = [], falta = null;
      (p.campos || []).forEach(function (f) {
        var inp = $('input[name="' + f.id + '"]'), v = inp.value.trim();
        marcarError(inp, f.requerido && !v ? "Escriba " + f.etiqueta.toLowerCase().replace(/\s*\(opcional\)/i, "") + "." : null);
        if (f.requerido && !v && !falta) falta = inp;
        if (v) datos.push({ id: f.id, et: f.etiqueta.replace(/\s*\(opcional\)/i, ""), v: v });
      });
      if (falta) { falta.focus(); aviso("Complete: " + falta.closest(".campo").querySelector("span").textContent); return; }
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
  // Un cliente comparte el catálogo con ?ref=RXXXXX (su código de la tarjeta de fidelidad). Se guarda 30 días
  // en este móvil y viaja con el pedido; al aprobarlo, quien invitó gana la medalla «Altavoz».
  function referido() {
    var r = null;
    try { r = JSON.parse(localStorage.getItem("impresiona_ref")); } catch (e) { r = null; }
    return r && r.c && Date.now() - r.t < 30 * 864e5 ? r.c : "";
  }
  (function () {
    var c = (new URLSearchParams(location.search).get("ref") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (/^R[A-Z0-9]{5}$/.test(c)) try { localStorage.setItem("impresiona_ref", JSON.stringify({ c: c, t: Date.now() })); } catch (e) { /* sin memoria */ }
  })();

  /* ---------- pedido ---------- */
  function abrirPedido() {
    abrirHoja('<div class="cuerpo"><div class="ficha" id="pedido"></div></div><div class="pie-hoja" id="pedido-pie"></div>', "Su pedido");
    pintarPedido();
  }

  function pintarPedido() {
    var cont = $("#pedido"), pie = $("#pedido-pie");
    if (!cont) return;
    if (!S.lineas.length) {
      cont.innerHTML = '<div class="vacio"><b>Su pedido está vacío</b>Añada productos desde el catálogo.</div>';
      pie.innerHTML = '<button class="boton ancho" data-cerrar-pedido>Ver el catálogo</button>';
      $("[data-cerrar-pedido]").addEventListener("click", cerrar);
      return;
    }
    var t = calcular(), sug = comboSugerido();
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

    cont.innerHTML = '<ul class="lineas">' + lineas + "</ul>" +
      (sug ? '<div class="sugerencia"><span>💡 Si lo pide como combo <b>«' + esc(sug.combo.nombre) + "»</b> ahorra <b>" + cup(sug.ahorro) + "</b>.</span>" +
        '<button class="boton" id="usar-combo">Cambiar al combo</button></div>' : "") +
      '<fieldset class="grupo"><legend>Entrega</legend><div class="opciones">' + entregas + "</div></fieldset>" +
      '<p class="nota">Los campos sin «(opcional)» son obligatorios. Con su teléfono le sumamos los sellos de su tarjeta de fidelidad ImpresionA.</p>' +
      '<label class="campo"><span>Su nombre</span><input id="c-nombre" autocomplete="name" required value="' + esc(CLIENTE.nombre || "") + '" maxlength="60"></label>' +
      '<label class="campo"><span>Su teléfono</span><input id="c-tel" type="tel" inputmode="tel" autocomplete="tel" required value="' + esc(CLIENTE.tel || "") + '" maxlength="20"></label>' +
      (dom ? '<label class="campo"><span>Dirección de entrega</span><textarea id="c-dir" autocomplete="street-address" required maxlength="200" placeholder="Calle, número, entre calles, municipio">' + esc(CLIENTE.dir || "") + "</textarea></label>" : "") +
      '<label class="campo"><span>Nota (opcional)</span><textarea id="c-nota" maxlength="300">' + esc(S.nota || "") + "</textarea></label>" +
      '<div class="totales"><div><span>Productos (' + t.piezas + ")</span><span>" + cup(t.total) + "</span></div>" +
      "<div><span>" + (dom ? "Envío" : "Recogida") + "</span><span>" + (dom ? "a confirmar" : "sin coste") + "</span></div>" +
      '<div class="total"><span>Total</span><span>' + cup(t.total) + "</span></div></div>" +
      '<ul class="avisos"><li>Plazo: de 2 a 4 días.</li>' +
      "<li>Antes de imprimir le enviamos una vista previa para su aprobación.</li>" +
      "<li>Pago: la mitad por transferencia al aprobar la vista previa y la otra mitad al recibir.</li>" +
      (dom ? "<li>El envío se cobra aparte según la distancia; se lo confirmamos antes de salir.</li>" : "") + "</ul>";

    pie.innerHTML = '<button class="boton ancho" id="enviar">Enviar pedido por WhatsApp · ' + cup(t.total) + "</button>";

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

  function numeroPedido() {
    var d = new Date(), az = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", s = "";
    for (var i = 0; i < 5; i++) s += az[Math.floor(Math.random() * az.length)];
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return "MD" + String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) + "-" + s;
  }

  function enviar() {
    recordar();
    var falta = null;
    [["#c-nombre", "su nombre"], ["#c-tel", "su teléfono"], ["#c-dir", "la dirección de entrega"]].forEach(function (c) {
      var e = $(c[0]);
      if (!e) return;
      var vacio = !e.value.trim(), corto = c[0] === "#c-tel" && !vacio && e.value.replace(/\D/g, "").length < 8;
      var mal = vacio || corto;
      marcarError(e, vacio ? "Escriba " + c[1] + "." : corto ? "El teléfono debe tener al menos 8 cifras." : null);
      if (mal && !falta) falta = [e, c[1]];
    });
    if (falta) { falta[0].focus(); aviso("Escriba " + falta[1]); return; }
    var incompleta = S.lineas.filter(function (l) { return faltanDatos(l).length; })[0];
    if (incompleta) { aviso("Complete los datos de «" + P[incompleta.id].nombre + "»"); return; }

    var t = calcular();
    var numero = numeroPedido();
    var m = ["Holaa, quiero hacer este pedido desde el catálogo 🧾 " + numero, "", "Entonces sería:"];
    t.filas.forEach(function (f) {
      var v = varianteDe(f.l);
      m.push(f.importe + " - " + (f.l.q > 1 ? f.l.q + " x " : "") + v.vale);
    });
    m.push("=", String(t.total), "");
    if (S.entrega === "domicilio") {
      m.push("🚚 Entrega: a domicilio (el envío se cobra aparte)");
      m.push("📍Dirección: " + CLIENTE.dir.replace(/\s*\n\s*/g, ", "));
    } else {
      m.push("🚚 Entrega: recogida en el local");
      m.push("📍Dirección: recogida en el local");
    }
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
    // El pedido ya va en el mensaje: se vacía el carrito para que el próximo pedido empiece de cero.
    S = { lineas: [], entrega: S.entrega };
    guardar();
    abiertaPorNosotros = false;
    history.replaceState(null, "", location.pathname + location.search);
    quitarHoja();
    location.href = url;
  }

  /* ---------- barra inferior ---------- */
  function pintarBarra() {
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
    if (!abrirProducto(partes[0], partes[1] ? +partes[1] : null)) quitarHoja();
    pintarBarra();
  }

  pintarInicio();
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
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $("#capa .hoja")) cerrar(); });
  ruta();
  pintarBarra();

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
