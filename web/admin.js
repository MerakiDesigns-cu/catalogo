/* App de gestión del catálogo de ImpresionA.
   Lee y guarda datos/catalogo.json (y las fotos de web/img/) en GitHub con un permiso personal
   que se guarda solo en este móvil. Cada "Guardar y publicar" es un único commit; la tarea de
   GitHub Actions reconstruye la web en uno o dos minutos. Sin servidor y sin dependencias. */
(async function () {
  "use strict";
  // Contra el "clickjacking": la app no funciona dentro de un marco de otra web.
  if (window.top !== window.self) { document.body.textContent = "Abra la app de gestión directamente."; return; }
  var C = window.CAT, REPO = C.repo, API = "https://api.github.com/repos/" + REPO;
  var WEB = C.url || "../";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var slug = function (s) {
    return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  };
  var copia = function (o) { return JSON.parse(JSON.stringify(o)); };
  var num = function (v) { var n = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isFinite(n) ? n : null; };
  var usdTxt = function (n) { return n == null ? "—" : String(n).replace(".", ",") + " USD"; };
  function leer(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function escribir(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

  var token = leer("gestion.token");
  var S = {
    cat: null, base: null, blobSha: null, tasa: null, tasaFecha: "", fotos: {},
    pend: {}, locales: {}, cambios: [], tab: "productos", filtro: "", publicando: false
  };

  /* ---------- GitHub ---------- */
  function mensajeError(status, texto) {
    if (status === 401) return "El permiso de GitHub no es válido o caducó. Vuelva a conectar con uno nuevo.";
    if (status === 403) return /rate limit/i.test(texto) ? "GitHub pide esperar un poco (demasiadas peticiones). Pruebe en unos minutos."
      : "El permiso no tiene acceso suficiente. Debe tener «Contents: Read and write» sobre " + REPO + ".";
    if (status === 404) return "No encuentro el repositorio " + REPO + ". ¿El permiso lo incluye?";
    if (status === 409 || status === 422) return "GitHub rechazó el cambio porque el catálogo cambió mientras tanto. Recargue y repita el cambio.";
    return "GitHub respondió con un error (" + status + "). Pruebe de nuevo en un momento.";
  }
  async function gh(ruta, opciones) {
    opciones = opciones || {};
    var cab = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (opciones.cuerpo) cab["Content-Type"] = "application/json";
    var r;
    try {
      r = await fetch(ruta.indexOf("http") === 0 ? ruta : API + ruta, {
        method: opciones.metodo || "GET", headers: cab, cache: "no-store",
        body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined
      });
    } catch (e) {
      var err = new Error("No hay conexión con GitHub (api.github.com). Compruebe los datos o el wifi y pruebe de nuevo.");
      err.red = true; throw err;
    }
    if (!r.ok) { var t = await r.text(); var e2 = new Error(mensajeError(r.status, t)); e2.status = r.status; throw e2; }
    return r.status === 204 ? null : r.json();
  }
  var b64aTexto = function (b) {
    var bin = atob(b.replace(/\s/g, "")), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  };

  async function cargar() {
    pub("trabajando", "Cargando…");
    var f = await gh("/contents/datos/catalogo.json?ref=main");
    var cat = JSON.parse(b64aTexto(f.content));
    var t = await gh("/contents/datos/tasa.json?ref=main").catch(function () { return null; });
    var tasa = t ? JSON.parse(b64aTexto(t.content)) : {};
    var imgs = await gh("/contents/web/img?ref=main");
    var ref = await gh("/git/ref/heads/main");
    S.cat = cat; S.blobSha = f.sha; S.base = ref.object.sha;
    S.tasa = tasa.tasa || cat.tasa_respaldo; S.tasaFecha = tasa.fecha || "";
    S.fotos = {};
    imgs.forEach(function (i) { if (/\.webp$/.test(i.name)) S.fotos[i.name.replace(/\.webp$/, "")] = true; });
    S.pend = {}; S.cambios = [];
    var b = leer("gestion.borrador");
    if (b && b.blobSha === S.blobSha && b.cat) {
      S.cat = b.cat; S.pend = b.pend || {}; S.cambios = b.cambios || [];
      Object.keys(S.pend).forEach(function (n) { S.locales[n] = "data:image/webp;base64," + S.pend[n]; });
      if (S.cambios.length) aviso("Recuperé sus cambios sin publicar.");
    } else if (b) {
      escribir("gestion.borrador", null);
      aviso("Había cambios sin publicar de una versión anterior del catálogo y se descartaron.");
    }
    estadoPublicacion();
    ultimaPublicacion();
  }

  function guardarBorrador() {
    var ok = escribir("gestion.borrador", { blobSha: S.blobSha, cat: S.cat, pend: S.pend, cambios: S.cambios });
    if (!ok && Object.keys(S.pend).length) aviso("El móvil no deja guardar el borrador; publique pronto para no perder las fotos.");
  }
  function cambio(texto) {
    if (S.cambios.indexOf(texto) < 0) S.cambios.push(texto);
    guardarBorrador(); estadoPublicacion(); pintarBarra();
  }

  /* ---------- precios ---------- */
  function cup(usd) { return usd == null || !S.tasa ? null : Math.ceil(Math.round(usd * S.tasa * 1e6) / 1e6 / 10) * 10; }
  function cupTxt(usd) { var c = cup(usd); return c == null ? "" : c + " CUP"; }
  function variantes(p) {
    return p.variantes && p.variantes.length ? p.variantes : [{ usd: p.usd, antes: p.antes, vale: p.vale, express: p.express }];
  }
  function precioFila(p) {
    var vs = variantes(p), min = vs.reduce(function (a, v) { return v.usd != null && (a == null || v.usd < a) ? v.usd : a; }, null);
    return (vs.length > 1 ? "desde " : "") + usdTxt(min) + (min != null ? " · " + cupTxt(min) : "");
  }

  /* ---------- fotos ---------- */
  function fotoUrl(n) {
    if (!n) return "";
    if (S.locales[n]) return S.locales[n];
    return "../img/mini/" + n + ".webp";
  }
  function procesarFoto(archivo) {
    return new Promise(function (ok, mal) {
      var url = URL.createObjectURL(archivo), im = new Image();
      im.onload = function () {
        var l = Math.min(im.naturalWidth, im.naturalHeight), c = document.createElement("canvas");
        c.width = c.height = 480;
        var g = c.getContext("2d");
        g.fillStyle = "#ffffff"; g.fillRect(0, 0, 480, 480);
        g.drawImage(im, (im.naturalWidth - l) / 2, (im.naturalHeight - l) / 2, l, l, 0, 0, 480, 480);
        c.toBlob(function (blob) {
          URL.revokeObjectURL(url);
          if (!blob || blob.type !== "image/webp") return mal(new Error("Este navegador no puede preparar fotos WebP. Use Chrome en Android."));
          var fr = new FileReader();
          fr.onload = function () { ok({ dataURL: fr.result, b64: String(fr.result).split(",")[1], kb: Math.round(blob.size / 1024) }); };
          fr.readAsDataURL(blob);
        }, "image/webp", 0.8);
      };
      im.onerror = function () { URL.revokeObjectURL(url); mal(new Error("No pude abrir esa imagen. Pruebe con una foto JPG o PNG.")); };
      im.src = url;
    });
  }
  async function elegirFoto(input, base) {
    var archivo = input.files && input.files[0];
    if (!archivo) return null;
    try {
      var r = await procesarFoto(archivo);
      var nombre = (slug(base) || "foto").slice(0, 40) + "-" + Date.now().toString(36).slice(-5);
      S.pend[nombre] = r.b64; S.locales[nombre] = r.dataURL;
      aviso("Foto preparada (" + r.kb + " KB, recortada en cuadrado).");
      return nombre;
    } catch (e) { aviso(e.message); return null; } finally { input.value = ""; }
  }

  /* ---------- validación ---------- */
  function existeFoto(n) { return !!(n && (S.fotos[n] || S.pend[n])); }
  function validar() {
    var c = S.cat, err = [], ids = {}, cats = {};
    c.categorias.forEach(function (k) { cats[k.id] = true; });
    c.productos.forEach(function (p) {
      var n = "«" + (p.nombre || p.id || "sin nombre") + "»";
      if (!p.id) err.push(n + ": le falta el identificador.");
      else if (ids[p.id]) err.push(n + ": el identificador «" + p.id + "» está repetido."); else ids[p.id] = true;
      if (!p.nombre) err.push(n + ": le falta el nombre.");
      if (!cats[p.categoria]) err.push(n + ": la categoría no existe.");
      if (!existeFoto(p.foto)) err.push(n + ": falta la foto.");
      variantes(p).forEach(function (v, i) {
        var o = p.variantes ? " (opción " + (i + 1) + ")" : "";
        if (!(v.usd > 0)) err.push(n + o + ": falta el precio en USD.");
        if (!v.vale) err.push(n + o + ": falta el nombre para el vale.");
        if (v.foto && !existeFoto(v.foto)) err.push(n + o + ": falta su foto.");
        if (v.express && !(v.express.usd > 0)) err.push(n + o + ": falta el precio del express.");
      });
    });
    c.productos.forEach(function (p) {
      (p.contiene || []).forEach(function (k) {
        var q = c.productos.filter(function (x) { return x.id === k.id; })[0];
        if (!q || !variantes(q)[k.variante]) err.push("El combo «" + p.nombre + "» incluye un producto que ya no existe (" + k.id + "). Edítelo o quite ese producto del combo.");
      });
    });
    c.posters_xl.titulos.forEach(function (t) {
      if (!t.t) err.push("Hay un póster XL sin título.");
      if (!existeFoto(t.foto)) err.push("Póster XL «" + (t.t || "sin título") + "»: falta la foto.");
    });
    if (!(c.posters_xl.usd > 0)) err.push("Falta el precio general de los pósters XL.");
    return err;
  }

  /* ---------- publicar (un único commit con el JSON y las fotos nuevas) ---------- */
  async function publicar() {
    if (S.publicando) return;
    var errores = validar();
    if (errores.length) { pintar(errores); window.scrollTo(0, 0); aviso("Hay que corregir algunos datos antes de publicar."); return; }
    S.publicando = true; pintarBarra(); pub("trabajando", "Publicando…");
    try {
      var f = await gh("/contents/datos/catalogo.json?ref=main");
      if (f.sha !== S.blobSha) throw new Error("El catálogo cambió en GitHub desde que lo abrió (¿desde otro móvil o a mano?). Use «Recargar desde GitHub» y repita el cambio.");
      var ref = await gh("/git/ref/heads/main"), base = ref.object.sha;
      var commit = await gh("/git/commits/" + base);
      var usadas = {};
      S.cat.productos.forEach(function (p) { usadas[p.foto] = 1; (p.variantes || []).forEach(function (v) { if (v.foto) usadas[v.foto] = 1; }); });
      S.cat.posters_xl.titulos.forEach(function (t) { usadas[t.foto] = 1; });
      var arbol = [];
      for (var n in S.pend) {
        if (!usadas[n]) continue;
        var blob = await gh("/git/blobs", { metodo: "POST", cuerpo: { content: S.pend[n], encoding: "base64" } });
        arbol.push({ path: "web/img/" + n + ".webp", mode: "100644", type: "blob", sha: blob.sha });
      }
      var json = JSON.stringify(S.cat, null, 2) + "\n";
      var bj = await gh("/git/blobs", { metodo: "POST", cuerpo: { content: json, encoding: "utf-8" } });
      arbol.push({ path: "datos/catalogo.json", mode: "100644", type: "blob", sha: bj.sha });
      var t = await gh("/git/trees", { metodo: "POST", cuerpo: { base_tree: commit.tree.sha, tree: arbol } });
      var mensaje = "Gestión: " + S.cambios.slice(0, 6).join("; ") + (S.cambios.length > 6 ? " y " + (S.cambios.length - 6) + " más" : "");
      var nuevo = await gh("/git/commits", { metodo: "POST", cuerpo: { message: mensaje.slice(0, 300), tree: t.sha, parents: [base] } });
      await gh("/git/refs/heads/main", { metodo: "PATCH", cuerpo: { sha: nuevo.sha } });
      Object.keys(S.pend).forEach(function (k) { if (usadas[k]) S.fotos[k] = true; });
      S.pend = {}; S.cambios = []; S.blobSha = bj.sha; S.base = nuevo.sha;
      escribir("gestion.borrador", null);
      S.publicando = false; pintar(); vigilar(nuevo.sha);
    } catch (e) {
      S.publicando = false; pintarBarra(); pub("mal", "Sin publicar");
      aviso(e.message, 9000);
    }
  }

  var vigilando = null;
  async function vigilar(sha) {
    pub("trabajando", "Publicando… (1-2 min)");
    var inicio = Date.now();
    clearTimeout(vigilando);
    var paso = async function () {
      try {
        var r = await gh("/actions/runs?per_page=5&head_sha=" + sha);
        var run = r.workflow_runs && r.workflow_runs[0];
        if (run && run.status === "completed") {
          if (run.conclusion === "success") { pub("ok", "Publicado"); aviso("¡Listo! La web ya muestra los cambios (recárguela para verlos)."); }
          else { pub("mal", "Falló la publicación"); aviso("La publicación falló en GitHub. La web sigue con la versión anterior. Revise «Ver publicaciones» en el menú.", 10000); }
          return;
        }
      } catch (e) {
        if (e.status === 403 || e.status === 404) { pub("ok", "Guardado"); aviso("Guardado. La web se actualiza sola en 1-2 minutos."); return; }
      }
      if (Date.now() - inicio < 6 * 60000) vigilando = setTimeout(paso, 8000);
      else pub("ok", "Guardado");
    };
    vigilando = setTimeout(paso, 6000);
  }
  async function ultimaPublicacion() {
    try {
      var r = await gh("/actions/runs?per_page=1&branch=main");
      var run = r.workflow_runs && r.workflow_runs[0];
      if (run && run.status !== "completed") vigilar(run.head_sha);
      else if (run && run.conclusion === "failure" && !S.cambios.length) pub("mal", "Última publicación fallida");
    } catch (e) { /* sin permiso de Actions: no pasa nada */ }
  }

  /* ---------- estado y avisos ---------- */
  function pub(clase, texto) { var e = $("#pub"); e.className = "pub " + clase; e.textContent = texto; }
  function estadoPublicacion() {
    if (S.publicando) return;
    if (S.cambios.length) pub("cambios", S.cambios.length + (S.cambios.length === 1 ? " cambio" : " cambios"));
    else pub("ok", "Al día");
  }
  function aviso(t, ms) {
    var a = document.createElement("div");
    a.className = "aviso-flotante"; a.setAttribute("role", "status"); a.textContent = t;
    document.body.appendChild(a);
    setTimeout(function () { a.remove(); }, ms || 3200);
  }

  /* ---------- hojas (editor y menú) ---------- */
  var origenFoco = null;
  function abrirHoja(titulo, html, pie) {
    origenFoco = document.activeElement;
    $$("body > *").forEach(function (e) { if (e.id !== "capa" && e.tagName !== "SCRIPT") e.inert = true; });
    $("#capa").innerHTML = '<div class="velo"></div><div class="hoja" role="dialog" aria-modal="true" aria-label="' + esc(titulo) + '">' +
      '<header><h2>' + esc(titulo) + '</h2><button class="boton-icono" data-cerrar aria-label="Cerrar">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>' +
      '<div class="cuerpo"><div class="ficha">' + html + "</div></div>" + (pie ? '<div class="pie-hoja">' + pie + "</div>" : "") + "</div>";
    document.body.style.overflow = "hidden";
    $("[data-cerrar]").addEventListener("click", cerrarHoja);
    $(".velo").addEventListener("click", cerrarHoja);
    setTimeout(function () { var b = $("[data-cerrar]"); if (b) b.focus({ preventScroll: true }); }, 30);
  }
  function cerrarHoja() {
    $("#capa").innerHTML = ""; document.body.style.overflow = "";
    $$("body > *").forEach(function (e) { e.inert = false; });
    if (origenFoco && document.contains(origenFoco)) origenFoco.focus({ preventScroll: true });
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $("#capa .hoja")) cerrarHoja(); });

  /* ---------- pantalla de conexión ---------- */
  function pintarConectar(error) {
    pub("", "Sin conectar");
    $("#app").innerHTML = '<div class="conectar">' +
      '<img class="logo-conectar" src="../logos/impresiona.svg" alt="ImpresionA" width="190" height="67">' +
      "<h1>Conecte su GitHub</h1>" +
      "<p>Esta app guarda los cambios del catálogo directamente en su repositorio <code>" + esc(REPO) + "</code>. Necesita un permiso personal de GitHub, que se guarda solo en este móvil.</p>" +
      '<div class="tarjeta-form"><h2>Cómo crear el permiso (una sola vez)</h2><ol>' +
      '<li>Abra <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com › Settings › Fine-grained tokens › Generate new token</a> con la cuenta <b>MerakiDesigns-cu</b>.</li>' +
      "<li>Nombre: <code>Gestión catálogo</code>. Caducidad: la que prefiera (por ejemplo, 1 año).</li>" +
      "<li>Repository access: <b>Only select repositories</b> › <code>catalogo</code>.</li>" +
      "<li>Permissions › Repository permissions: <b>Contents › Read and write</b> y <b>Actions › Read-only</b>.</li>" +
      "<li>Pulse <b>Generate token</b>, copie el código (empieza por <code>github_pat_</code>) y péguelo aquí.</li></ol></div>" +
      (error ? '<ul class="errores"><li>' + esc(error) + "</li></ul>" : "") +
      '<label class="campo"><span>Permiso de GitHub</span><input id="token" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></label>' +
      '<button class="boton ancho" id="conectar">Conectar</button>' +
      '<p class="nota">Si pierde el móvil, borre el permiso en GitHub (Settings › Fine-grained tokens) y nadie podrá usarlo.</p></div>';
    $("#conectar").addEventListener("click", async function () {
      var v = $("#token").value.trim();
      if (!v) { $("#token").focus(); return; }
      token = v;
      this.disabled = true; this.textContent = "Comprobando…";
      try { await cargar(); escribir("gestion.token", token); pintar(); }
      catch (e) { token = null; pintarConectar(e.message); }
    });
  }

  /* ---------- pantalla principal ---------- */
  /* Iconos del menú (trazo redondeado y grueso, sin líneas finas) */
  var ICO = {
    productos: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
    xl: '<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8.5 16.5l3-4 2.2 2.6 1.8-2"/><circle cx="14.5" cy="8.5" r="1"/>',
    tarjetas: '<rect x="3" y="5.5" width="18" height="13" rx="3.5"/><path d="M3 10.5h18M7 15h4"/>',
    resenas: '<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
    negocio: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    buscar: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    flecha: '<path d="M9 6l6 6-6 6"/>',
    foto: '<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9.5" r="1.6"/><path d="M5 17l4.5-4.5 3 3 2.5-2.5L19 16"/>'
  };
  var svg = function (n, clase) { return '<svg viewBox="0 0 24 24" aria-hidden="true"' + (clase ? ' class="' + clase + '"' : "") + ">" + ICO[n] + "</svg>"; };
  var PESTANAS = [["productos", "Productos"], ["xl", "Pósters XL"], ["tarjetas", "Tarjetas"], ["resenas", "Reseñas"], ["negocio", "Negocio"]];
  var CORTO = { xl: "XL" };
  function numeritos() {
    return { tarjetas: T.datos ? T.datos.pendientes.length : 0, resenas: T.datos && T.datos.resenas ? T.datos.resenas.length : 0 };
  }

  function pintar(errores) {
    if (!S.cat) return;
    var n = numeritos();
    $("#titulo-pag").textContent = PESTANAS.filter(function (p) { return p[0] === S.tab; })[0][1];
    $("#app").innerHTML = '<nav class="menu-app" aria-label="Secciones"><div class="marca-lateral"><img src="../logos/impresiona-hueso.svg" alt="ImpresionA" width="176" height="62"></div><ul>' +
      PESTANAS.map(function (p) {
        return '<li><button data-tab="' + p[0] + '"' + (S.tab === p[0] ? ' aria-current="page"' : "") + ">" + svg(p[0]) + "<span>" + (CORTO[p[0]] || p[1]) + "</span>" +
          '<span class="num"' + (n[p[0]] ? "" : " hidden") + ' aria-label="' + (n[p[0]] || 0) + ' pendientes">' + (n[p[0]] || "") + "</span></button></li>";
      }).join("") + '</ul></nav><div class="envoltura"><div class="panel" id="panel">' +
      (errores && errores.length ? '<ul class="errores">' + errores.map(function (e) { return "<li>" + esc(e) + "</li>"; }).join("") + "</ul>" : "") +
      "</div></div>";
    $$("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { S.tab = b.getAttribute("data-tab"); pintar(); window.scrollTo(0, 0); });
    });
    ({ productos: panelProductos, xl: panelXL, tarjetas: panelTarjetas, resenas: panelResenas, negocio: panelNegocio })[S.tab]($("#panel"));
    pintarBarra();
  }

  function pintarBarra() {
    var b = $(".barra-guardar");
    document.body.classList.toggle("con-barra", S.cambios.length > 0);
    if (!S.cambios.length) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("div"); b.className = "barra-guardar"; document.body.appendChild(b); }
    var k = S.cambios.length;
    b.innerHTML = '<div class="envoltura"><div class="cont-barra"><div class="txt"><b>' + k + (k === 1 ? " cambio" : " cambios") + '</b><span>' + (S.publicando ? "Subiendo a GitHub…" : "sin publicar") + "</span></div>" +
      '<button class="boton secundario" id="descartar"' + (S.publicando ? " disabled" : "") + '>Descartar</button>' +
      '<button class="boton" id="publicar"' + (S.publicando ? " disabled" : "") + ">" +
      (S.publicando ? "Publicando…" : "Publicar") + "</button></div></div>";
    $("#publicar").addEventListener("click", publicar);
    $("#descartar").addEventListener("click", function () {
      if (!confirm("¿Descartar los " + S.cambios.length + " cambios sin publicar? No se puede deshacer.")) return;
      escribir("gestion.borrador", null);
      cargar().then(function () { pintar(); aviso("Cambios descartados."); }).catch(function (e) { aviso(e.message); });
    });
  }

  function chipEstado(estado) {
    return estado === "agotado" ? '<span class="chip agotado">Agotado</span>' : estado === "oculto" ? '<span class="chip oculto">Oculto</span>' : "";
  }

  // Foto de una fila: si la miniatura no existe se prueba la grande y, si tampoco, se muestra un icono
  function fotoFila(n) {
    return n ? '<img src="' + esc(fotoUrl(n)) + '" alt="" loading="lazy" width="68" height="68" data-n="' + esc(n) + '">' : '<span class="sin-foto">' + svg("foto") + "</span>";
  }
  document.addEventListener("error", function (e) {
    var im = e.target;
    if (!im || im.tagName !== "IMG" || !im.hasAttribute("data-n")) return;
    if (!im.hasAttribute("data-grande")) { im.setAttribute("data-grande", "1"); im.src = "../img/" + im.getAttribute("data-n") + ".webp"; return; }
    var s = document.createElement("span"); s.className = "sin-foto"; s.innerHTML = svg("foto"); im.replaceWith(s);
  }, true);
  // Precio de una fila: en CUP (lo que ve el cliente) y, pequeño, en USD
  function precioDos(p) {
    var vs = variantes(p), min = vs.reduce(function (a, v) { return v.usd != null && (a == null || v.usd < a) ? v.usd : a; }, null);
    if (min == null) return '<span class="precio">Sin precio</span>';
    return '<span class="precio">' + (vs.length > 1 ? "desde " : "") + cupTxt(min) + "<small>" + usdTxt(min) + "</small></span>";
  }
  function filaProducto(p) {
    var n = variantes(p).length;
    return '<li><button class="fila" data-id="' + esc(p.id) + '">' + fotoFila(p.foto) +
      "<span><b>" + esc(p.nombre) + "</b>" + precioDos(p) + (n > 1 ? "<small>" + n + " opciones</small>" : "") + "</span>" +
      '<span class="lado">' + chipEstado(p.estado) + svg("flecha", "flecha") + "</span></button></li>";
  }

  function panelProductos(el) {
    var c = S.cat, f = slug(S.filtro);
    if (S.filtroCat && !c.categorias.some(function (k) { return k.id === S.filtroCat; })) S.filtroCat = "";
    var fechaTasa = String(S.tasaFecha || "").replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");
    var html = '<div class="dato-tasa"><b>1 USD = ' + (S.tasa || "—") + ' CUP</b><span>Tasa de elTOQUE' + (fechaTasa ? " del " + esc(fechaTasa) : "") + ". Se actualiza sola cada lunes.</span></div>" +
      '<div class="herramientas"><div class="buscar-caja">' + svg("buscar") + '<input id="buscar" type="search" placeholder="Buscar producto…" aria-label="Buscar producto" value="' + esc(S.filtro) + '"></div>' +
      '<button class="boton" id="nuevo">+ Nuevo</button></div>';
    html += '<div class="filtros" role="group" aria-label="Filtrar por categoría"><button data-cat="" aria-pressed="' + !S.filtroCat + '">Todos <small>' + c.productos.length + "</small></button>" +
      c.categorias.map(function (k) {
        var n = c.productos.filter(function (p) { return p.categoria === k.id; }).length;
        return n ? '<button data-cat="' + esc(k.id) + '" aria-pressed="' + (S.filtroCat === k.id) + '">' + esc(k.nombre) + " <small>" + n + "</small></button>" : "";
      }).join("") + "</div>";
    var hay = false;
    c.categorias.forEach(function (k) {
      if (S.filtroCat && S.filtroCat !== k.id) return;
      var ps = c.productos.filter(function (p) { return p.categoria === k.id && (!f || slug(p.nombre).indexOf(f) >= 0); });
      if (!ps.length) return;
      hay = true;
      html += '<section class="grupo-cat"><h2>' + esc(k.nombre) + " <small>" + ps.length + (ps.length === 1 ? " producto" : " productos") + '</small></h2><ul class="lista">' + ps.map(filaProducto).join("") + "</ul></section>";
    });
    if (!hay) html += '<p class="vacio-lista">Ningún producto coincide con «' + esc(S.filtro) + "». Pruebe con otra palabra o cree uno nuevo.</p>";
    el.insertAdjacentHTML("beforeend", html);
    $$("[data-cat]").forEach(function (b) {
      b.addEventListener("click", function () { S.filtroCat = b.getAttribute("data-cat"); pintar(); });
    });
    $("#buscar").addEventListener("input", function () {
      S.filtro = this.value; var pos = this.selectionStart; pintar(); var b = $("#buscar"); b.focus(); b.setSelectionRange(pos, pos);
    });
    $("#nuevo").addEventListener("click", function () {
      editarProducto({ id: "", categoria: S.cat.categorias[0].id, nombre: "", foto: "", descripcion: "", usd: null, vale: "" }, true);
    });
    $$(".fila[data-id]").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = S.cat.productos.filter(function (x) { return x.id === b.getAttribute("data-id"); })[0];
        editarProducto(copia(p), false);
      });
    });
  }

  /* ---------- editor de producto ---------- */
  function campoPrecio(clase, etiqueta, valor, opcional) {
    return '<label class="campo"><span>' + etiqueta + (opcional ? " (opcional)" : "") + '</span><input class="' + clase + '" type="text" inputmode="decimal" value="' +
      (valor == null ? "" : esc(String(valor).replace(".", ","))) + '" placeholder="0,00"><small class="cup"></small></label>';
  }
  function bloqueVariante(v, i, conNombre) {
    var ex = v.express || null;
    return '<div class="bloque" data-v="' + i + '">' +
      (conNombre ? '<header><b>Opción ' + (i + 1) + '</b><button type="button" class="enlace peligro" data-quitar-v="' + i + '">Quitar</button></header>' +
        '<label class="campo"><span>Nombre de la opción</span><input class="v-nombre" value="' + esc(v.nombre || "") + '" placeholder="Ej.: 20×25 cm, 12 polaroids"></label>' : "") +
      '<div class="dos">' + campoPrecio("v-usd", "Precio USD", v.usd) + campoPrecio("v-antes", "Precio anterior", v.antes, true) + "</div>" +
      '<label class="campo"><span>Nombre en el vale y la contabilidad</span><input class="v-vale" value="' + esc(v.vale || "") + '" placeholder="Igual que en la hoja Precio de Venta"></label>' +
      (conNombre ? '<input type="hidden" class="v-foto" value="' + esc(v.foto || "") + '"><div class="foto-edit"><img class="v-foto-img" src="' + esc(fotoUrl(v.foto)) + '" alt=""' + (v.foto ? "" : " hidden") + '>' +
        '<div><label class="boton secundario pequeno" style="color:var(--texto);border-color:var(--negro)">Foto propia de esta opción<input class="v-foto-in" type="file" accept="image/*" hidden></label>' +
        (v.foto ? ' <button type="button" class="enlace" data-sin-foto="' + i + '">Usar la del producto</button>' : "") + "</div></div>" : "") +
      '<label class="casilla"><input type="checkbox" class="v-ex"' + (ex ? " checked" : "") + "> Tiene express (listo el mismo día)</label>" +
      '<div class="ex-datos"' + (ex ? "" : " hidden") + '><div class="dos">' + campoPrecio("v-ex-usd", "Precio express USD", ex && ex.usd) +
      campoPrecio("v-ex-antes", "Anterior express", ex && ex.antes, true) + "</div>" +
      '<label class="campo"><span>Nombre del express en el vale</span><input class="v-ex-vale" value="' + esc(ex && ex.vale || "") + '"></label></div></div>';
  }

  function editarProducto(p, esNuevo) {
    var conOpciones = !!(p.variantes && p.variantes.length);
    var cats = S.cat.categorias.map(function (k) { return '<option value="' + esc(k.id) + '"' + (k.id === p.categoria ? " selected" : "") + ">" + esc(k.nombre) + "</option>"; }).join("");
    var est = p.estado || "activo";
    var campos = (p.campos || []).map(function (f, i) {
      return '<div class="bloque" data-c="' + i + '"><div class="fila-edit"><label class="campo"><span>Dato que se pide</span><input class="c-et" value="' + esc(f.etiqueta) + '"></label>' +
        '<button type="button" class="quitar-x" data-quitar-c="' + i + '" aria-label="Quitar este dato">×</button></div>' +
        '<label class="campo"><span>Ejemplo (opcional)</span><input class="c-ayuda" value="' + esc(f.ayuda || "") + '"></label>' +
        '<label class="casilla"><input type="checkbox" class="c-req"' + (f.requerido ? " checked" : "") + "> Obligatorio</label>" +
        '<input type="hidden" class="c-id" value="' + esc(f.id) + '"></div>';
    }).join("");
    var contiene = (p.contiene || []).map(function (k) {
      var q = S.cat.productos.filter(function (x) { return x.id === k.id; })[0];
      var v = q && variantes(q)[k.variante];
      return (k.n > 1 ? k.n + " × " : "") + (q ? q.nombre + (v && v.nombre ? " (" + v.nombre + ")" : "") : k.id + " (ya no existe)");
    });
    var vs = conOpciones ? p.variantes : [{ usd: p.usd, antes: p.antes, vale: p.vale, express: p.express }];
    var html =
      '<label class="campo"><span>Nombre</span><input id="e-nombre" value="' + esc(p.nombre) + '"></label>' +
      '<label class="campo"><span>Categoría</span><select id="e-cat">' + cats + "</select></label>" +
      '<input type="hidden" id="e-foto" value="' + esc(p.foto) + '">' +
      '<div class="foto-edit"><img id="e-foto-img" src="' + esc(fotoUrl(p.foto)) + '" alt=""' + (p.foto ? "" : " hidden") + '>' +
      '<div><label class="boton pequeno">' + (p.foto ? "Cambiar foto" : "Subir foto") + '<input id="e-foto-in" type="file" accept="image/*" hidden></label>' +
      '<p class="nota">Se recorta en cuadrado y se comprime sola.</p></div></div>' +
      '<label class="campo"><span>Descripción</span><textarea id="e-desc">' + esc(p.descripcion || "") + "</textarea></label>" +
      '<fieldset class="grupo"><legend>Estado</legend><div class="seg">' +
      [["activo", "Activo"], ["agotado", "Agotado"], ["oculto", "Oculto"]].map(function (o) {
        return '<label><input type="radio" name="e-estado" value="' + o[0] + '"' + (est === o[0] ? " checked" : "") + "><span>" + o[1] + "</span></label>";
      }).join("") + "</div></fieldset>" +
      '<label class="casilla"><input type="checkbox" id="e-dest"' + (p.destacado ? " checked" : "") + "> Destacado</label>" +
      '<fieldset class="grupo"><legend>Precio</legend>' +
      '<label class="casilla"><input type="checkbox" id="e-opciones"' + (conOpciones ? " checked" : "") + "> Tiene varias opciones (tamaños o cantidades)</label>" +
      vs.map(function (v, i) { return bloqueVariante(v, i, conOpciones); }).join("") +
      (conOpciones ? '<button type="button" class="enlace" id="mas-v">+ Añadir opción</button>' : "") + "</fieldset>" +
      '<fieldset class="grupo"><legend>Datos que se piden al cliente</legend>' + campos +
      '<button type="button" class="enlace" id="mas-c">+ Añadir dato (ej.: canción, fecha)</button></fieldset>' +
      (contiene.length ? '<p class="nota">Este combo agrupa: ' + esc(contiene.join(", ")) + ". Se usa para sugerirlo en el carrito.</p>" : "") +
      (esNuevo ? "" : '<button type="button" class="enlace peligro" id="eliminar">Eliminar este producto</button>');
    abrirHoja(esNuevo ? "Nuevo producto" : "Editar producto", html,
      '<button class="boton ancho" id="aplicar">' + (esNuevo ? "Añadir al catálogo" : "Aplicar cambios") + "</button>");

    function precios() {
      $$(".campo .cup").forEach(function (s) {
        var v = num(s.parentNode.querySelector("input").value);
        s.textContent = v != null ? "≈ " + cupTxt(v) + " en la web" : "";
      });
    }
    precios();
    $(".hoja").addEventListener("input", function (e) { if (e.target.matches("[inputmode=decimal]")) precios(); });
    $$(".v-ex").forEach(function (c) { c.addEventListener("change", function () { c.closest(".bloque").querySelector(".ex-datos").hidden = !c.checked; }); });

    function leerVariante(b) {
      var v = {}, nom = $(".v-nombre", b);
      if (nom) v.nombre = nom.value.trim();
      v.usd = num($(".v-usd", b).value);
      var a = num($(".v-antes", b).value); if (a != null) v.antes = a;
      v.vale = $(".v-vale", b).value.trim();
      var fo = $(".v-foto", b); if (fo && fo.value) v.foto = fo.value;
      if ($(".v-ex", b).checked) {
        v.express = { usd: num($(".v-ex-usd", b).value) };
        var ea = num($(".v-ex-antes", b).value); if (ea != null) v.express.antes = ea;
        v.express.vale = $(".v-ex-vale", b).value.trim() || (v.vale ? v.vale + " Express" : "");
      }
      return v;
    }
    function leer() {
      p.nombre = $("#e-nombre").value.trim();
      p.categoria = $("#e-cat").value;
      p.foto = $("#e-foto").value;
      var d = $("#e-desc").value.trim(); if (d) p.descripcion = d; else delete p.descripcion;
      var est2 = $('input[name="e-estado"]:checked').value; if (est2 === "activo") delete p.estado; else p.estado = est2;
      if ($("#e-dest").checked) p.destacado = true; else delete p.destacado;
      var lista = $$(".bloque[data-v]").map(leerVariante);
      if (conOpciones) {
        p.variantes = lista; delete p.usd; delete p.antes; delete p.vale; delete p.express;
      } else {
        var v = lista[0]; delete p.variantes;
        p.usd = v.usd; if (v.antes != null) p.antes = v.antes; else delete p.antes;
        p.vale = v.vale; if (v.express) p.express = v.express; else delete p.express;
      }
      var cs = $$(".bloque[data-c]").map(function (b) {
        var et = $(".c-et", b).value.trim();
        var f = { id: $(".c-id", b).value || slug(et).slice(0, 30), etiqueta: et };
        if ($(".c-req", b).checked) f.requerido = true;
        var ay = $(".c-ayuda", b).value.trim(); if (ay) f.ayuda = ay;
        return f;
      }).filter(function (f) { return f.etiqueta; });
      if (cs.length) p.campos = cs; else delete p.campos;
    }
    function reabrir() { var y = $(".hoja .cuerpo").scrollTop; cerrarHoja(); editarProducto(p, esNuevo); $(".hoja .cuerpo").scrollTop = y; }

    $("#e-foto-in").addEventListener("change", async function () {
      var n = await elegirFoto(this, $("#e-nombre").value || "producto");
      if (n) { $("#e-foto").value = n; var im = $("#e-foto-img"); im.src = fotoUrl(n); im.hidden = false; }
    });
    $$(".v-foto-in").forEach(function (inp) {
      inp.addEventListener("change", async function () {
        var b = inp.closest(".bloque"), n = await elegirFoto(inp, ($("#e-nombre").value || "producto") + "-" + ($(".v-nombre", b).value || "opcion"));
        if (n) { $(".v-foto", b).value = n; var im = $(".v-foto-img", b); im.src = fotoUrl(n); im.hidden = false; }
      });
    });
    $$("[data-sin-foto]").forEach(function (b) { b.addEventListener("click", function () { var bl = b.closest(".bloque"); $(".v-foto", bl).value = ""; leer(); reabrir(); }); });
    $("#e-opciones").addEventListener("change", function () {
      leer();
      if (this.checked) {
        p.variantes = [{ nombre: "", usd: p.usd, vale: p.vale }];
        if (p.antes != null) p.variantes[0].antes = p.antes;
        if (p.express) p.variantes[0].express = p.express;
        delete p.usd; delete p.antes; delete p.vale; delete p.express;
        conOpciones = true;
      } else {
        if (p.variantes && p.variantes.length > 1 && !confirm("Se quedará solo la primera opción. ¿Seguir?")) { this.checked = true; return; }
        var v = (p.variantes || [{}])[0]; delete p.variantes;
        p.usd = v.usd; p.vale = v.vale; if (v.antes != null) p.antes = v.antes; if (v.express) p.express = v.express;
        conOpciones = false;
      }
      reabrir();
    });
    if ($("#mas-v")) $("#mas-v").addEventListener("click", function () { leer(); p.variantes.push({ nombre: "", usd: null, vale: "" }); reabrir(); });
    $$("[data-quitar-v]").forEach(function (b) {
      b.addEventListener("click", function () {
        leer();
        if (p.variantes.length === 1) { aviso("Debe quedar al menos una opción. Desmarque «varias opciones» si solo hay un precio."); return; }
        p.variantes.splice(+b.getAttribute("data-quitar-v"), 1); reabrir();
      });
    });
    $("#mas-c").addEventListener("click", function () { leer(); p.campos = (p.campos || []).concat([{ id: "", etiqueta: "Nuevo dato", requerido: true }]); reabrir(); });
    $$("[data-quitar-c]").forEach(function (b) { b.addEventListener("click", function () { leer(); p.campos.splice(+b.getAttribute("data-quitar-c"), 1); if (!p.campos.length) delete p.campos; reabrir(); }); });

    $("#aplicar").addEventListener("click", function () {
      leer();
      if (!p.nombre) { $("#e-nombre").focus(); aviso("Escriba el nombre del producto."); return; }
      var lista = S.cat.productos;
      if (esNuevo) {
        var base = slug(p.nombre) || "producto", id = base, i = 2;
        while (lista.some(function (x) { return x.id === id; }) || id.indexOf("xl-") === 0) id = base + "-" + i++;
        p.id = id;
        var ultimo = -1; lista.forEach(function (x, j) { if (x.categoria === p.categoria) ultimo = j; });
        lista.splice(ultimo + 1, 0, p);
        cambio("Nuevo: " + p.nombre);
      } else {
        var k = lista.findIndex(function (x) { return x.id === p.id; });
        lista[k] = p;
        cambio("Editado: " + p.nombre);
      }
      cerrarHoja(); pintar(); aviso("Cambio aplicado. Pulse «Publicar» cuando termine.");
    });
    if ($("#eliminar")) $("#eliminar").addEventListener("click", function () {
      var combos = S.cat.productos.filter(function (x) { return (x.contiene || []).some(function (k) { return k.id === p.id; }); });
      var msg = "¿Eliminar «" + p.nombre + "» del catálogo?" + (combos.length ? "\n\nTambién se quitará de los combos: " + combos.map(function (x) { return x.nombre; }).join(", ") + "." : "") +
        "\n\nSi solo quiere dejar de venderlo un tiempo, mejor márquelo como Oculto.";
      if (!confirm(msg)) return;
      S.cat.productos = S.cat.productos.filter(function (x) { return x.id !== p.id; });
      combos.forEach(function (x) { x.contiene = x.contiene.filter(function (k) { return k.id !== p.id; }); if (!x.contiene.length) delete x.contiene; });
      cambio("Eliminado: " + p.nombre);
      cerrarHoja(); pintar();
    });
  }

  /* ---------- pósters XL ---------- */
  function panelXL(el) {
    var x = S.cat.posters_xl;
    el.insertAdjacentHTML("beforeend",
      '<div class="tarjeta-form"><h2>Precio de todos los pósters XL en stock</h2>' +
      '<div class="dos">' + campoPrecio("xl-usd", "Precio USD", x.usd) +
      '<label class="campo"><span>Nombre en el vale</span><input id="xl-vale" value="' + esc(x.vale) + '"></label></div>' +
      '<p class="nota">En el vale sale como «' + esc(x.vale) + ': Título». Un póster puede tener su propio precio (oferta).</p></div>' +
      '<div class="herramientas"><div class="buscar-caja">' + svg("buscar") + '<input id="buscar" type="search" placeholder="Buscar título…" aria-label="Buscar póster" value="' + esc(S.filtro) + '"></div><button class="boton" id="nuevo-xl">+ Nuevo</button></div>' +
      '<p class="nota">' + x.titulos.length + " títulos de pósters XL en stock.</p>" +
      '<ul class="lista">' + x.titulos.map(function (t, i) {
        if (S.filtro && slug(t.t).indexOf(slug(S.filtro)) < 0) return "";
        var u = t.usd != null ? t.usd : x.usd;
        return '<li><button class="fila" data-i="' + i + '">' + fotoFila(t.foto) +
          "<span><b>" + esc(t.t) + '</b><span class="precio">' + cupTxt(u) + "<small>" + esc(usdTxt(u)) + (t.antes ? " · oferta" : "") + "</small></span></span>" +
          '<span class="lado">' + chipEstado(t.estado) + svg("flecha", "flecha") + "</span></button></li>";
      }).join("") + "</ul>");
    var precio = function () { var s = $(".tarjeta-form .cup"), v = num($(".xl-usd").value); s.textContent = v != null ? "≈ " + cupTxt(v) + " en la web" : ""; };
    precio();
    $(".xl-usd").addEventListener("input", precio);
    $(".xl-usd").addEventListener("change", function () { x.usd = num(this.value); cambio("Precio de los pósters XL"); });
    $("#xl-vale").addEventListener("change", function () { x.vale = this.value.trim(); cambio("Vale de los pósters XL"); });
    $("#buscar").addEventListener("input", function () { S.filtro = this.value; var pos = this.selectionStart; pintar(); var b = $("#buscar"); b.focus(); b.setSelectionRange(pos, pos); });
    $("#nuevo-xl").addEventListener("click", function () { editarXL({ t: "", foto: "" }, -1); });
    $$(".fila[data-i]").forEach(function (b) { b.addEventListener("click", function () { var i = +b.getAttribute("data-i"); editarXL(copia(x.titulos[i]), i); }); });
  }
  function editarXL(t, i) {
    var est = t.estado || "activo";
    abrirHoja(i < 0 ? "Nuevo póster XL" : "Editar póster XL",
      '<label class="campo"><span>Título</span><input id="x-t" value="' + esc(t.t) + '"></label>' +
      '<input type="hidden" id="x-foto" value="' + esc(t.foto) + '"><div class="foto-edit"><img id="x-foto-img" src="' + esc(fotoUrl(t.foto)) + '" alt=""' + (t.foto ? "" : " hidden") + ">" +
      '<div><label class="boton pequeno">' + (t.foto ? "Cambiar foto" : "Subir foto") + '<input id="x-foto-in" type="file" accept="image/*" hidden></label><p class="nota">Se recorta en cuadrado.</p></div></div>' +
      '<fieldset class="grupo"><legend>Estado</legend><div class="seg">' + [["activo", "Disponible"], ["agotado", "Agotado"], ["oculto", "Oculto"]].map(function (o) {
        return '<label><input type="radio" name="x-estado" value="' + o[0] + '"' + (est === o[0] ? " checked" : "") + "><span>" + o[1] + "</span></label>";
      }).join("") + "</div></fieldset>" +
      '<fieldset class="grupo"><legend>Precio propio (déjelo vacío para usar el general)</legend><div class="dos">' +
      campoPrecio("x-usd", "Precio USD", t.usd, true) + campoPrecio("x-antes", "Precio anterior", t.antes, true) + "</div></fieldset>" +
      (i < 0 ? "" : '<button type="button" class="enlace peligro" id="x-eliminar">Eliminar este póster</button>'),
      '<button class="boton ancho" id="x-aplicar">' + (i < 0 ? "Añadir póster" : "Aplicar cambios") + "</button>");
    var precios = function () { $$(".campo .cup").forEach(function (s) { var v = num(s.parentNode.querySelector("input").value); s.textContent = v != null ? "≈ " + cupTxt(v) + " en la web" : ""; }); };
    precios(); $(".hoja").addEventListener("input", precios);
    $("#x-foto-in").addEventListener("change", async function () {
      var n = await elegirFoto(this, "xl-" + ($("#x-t").value || "poster"));
      if (n) { $("#x-foto").value = n; var im = $("#x-foto-img"); im.src = fotoUrl(n); im.hidden = false; }
    });
    $("#x-aplicar").addEventListener("click", function () {
      t.t = $("#x-t").value.trim(); t.foto = $("#x-foto").value;
      if (!t.t) { $("#x-t").focus(); aviso("Escriba el título."); return; }
      var e = $('input[name="x-estado"]:checked').value; if (e === "activo") delete t.estado; else t.estado = e;
      var u = num($(".x-usd").value), a = num($(".x-antes").value);
      if (u != null) t.usd = u; else delete t.usd;
      if (a != null) t.antes = a; else delete t.antes;
      var lista = S.cat.posters_xl.titulos;
      if (i < 0) { lista.push(t); cambio("Nuevo póster XL: " + t.t); } else { lista[i] = t; cambio("Póster XL: " + t.t); }
      cerrarHoja(); pintar();
    });
    if ($("#x-eliminar")) $("#x-eliminar").addEventListener("click", function () {
      if (!confirm("¿Eliminar «" + t.t + "»? Si solo se acabó, mejor márquelo como Agotado.")) return;
      S.cat.posters_xl.titulos.splice(i, 1); cambio("Eliminado póster XL: " + t.t); cerrarHoja(); pintar();
    });
  }

  /* ---------- negocio ---------- */
  function panelNegocio(el) {
    var n = S.cat.negocio, h = n.horario || { modo: "siempre" }, ev = n.evento || {}, r = S.cat.resenas, d = S.cat.diseno_usd;
    var DIAS = ["D", "L", "M", "X", "J", "V", "S"];
    // Portada: ofertas fijadas a mano y ranking de ventas del catálogo
    var po = S.cat.portada = S.cat.portada || { fijas: [] };
    po.fijas = po.fijas || [];
    var opciones = [];
    S.cat.productos.forEach(function (p) {
      var vs = p.variantes || [p];
      vs.forEach(function (v, i) {
        opciones.push({ k: p.id + "|" + i, t: p.nombre + (p.variantes ? " · " + v.nombre : ""), ex: !!v.express });
      });
    });
    el.insertAdjacentHTML("beforeend",
      '<section class="tarjeta-form"><h2>Portada</h2><p class="nota">El carrusel de la portada se renueva solo cada lunes: el más vendido de las últimas 4 semanas (pedidos del catálogo aprobados), una oferta Express y otras en oferta que van rotando. ' +
      "Aquí puede <b>fijar</b> hasta 4 ofertas, que salen primero y en este orden.</p>" +
      po.fijas.map(function (f, i) {
        var k = f.id + "|" + (f.vi || 0), op = opciones.filter(function (o) { return o.k === k; })[0];
        return '<div class="bloque" data-fija="' + i + '"><div class="fila-edit"><label class="campo"><span>Oferta fijada ' + (i + 1) + '</span><select class="fj-prod">' +
          opciones.map(function (o) { return '<option value="' + esc(o.k) + '"' + (o.k === k ? " selected" : "") + ">" + esc(o.t) + "</option>"; }).join("") + "</select></label>" +
          '<button type="button" class="quitar-x" data-quitar-fija="' + i + '" aria-label="Quitar oferta fijada">×</button></div>' +
          (op && op.ex ? '<label class="casilla"><input type="checkbox" class="fj-ex"' + (f.ex ? " checked" : "") + "> Mostrar con precio Express</label>" : "") +
          '<label class="campo"><span>Texto de la pegatina (opcional)</span><input class="fj-peg" maxlength="24" value="' + esc(f.pegatina || "") + '" placeholder="Ej.: San Valentín"><small>Si lo deja vacío, se pone solo: «Ahorra 10 %», «Listo hoy mismo»…</small></label></div>';
      }).join("") +
      (po.fijas.length < 4 ? '<button type="button" class="enlace" id="mas-fija">+ Fijar una oferta</button>' : "") +
      '<div id="ranking-ventas"><button type="button" class="boton secundario" id="ver-ranking">Ver los más vendidos</button></div></section>');
    var leerFijas = function () {
      po.fijas = $$(".bloque[data-fija]").map(function (b) {
        var k = $(".fj-prod", b).value.split("|"), ex = $(".fj-ex", b), peg = $(".fj-peg", b).value.trim();
        var f = { id: k[0], vi: +k[1] };
        if (ex && ex.checked) f.ex = true;
        if (peg) f.pegatina = peg;
        return f;
      });
      cambio("Ofertas de la portada");
    };
    $$(".bloque[data-fija] select, .bloque[data-fija] input").forEach(function (x) {
      x.addEventListener("change", function () { leerFijas(); if (x.classList.contains("fj-prod")) pintar(); });
    });
    $$("[data-quitar-fija]").forEach(function (b) {
      b.addEventListener("click", function () { leerFijas(); po.fijas.splice(+b.getAttribute("data-quitar-fija"), 1); cambio("Ofertas de la portada"); pintar(); });
    });
    if ($("#mas-fija")) $("#mas-fija").addEventListener("click", function () { leerFijas(); po.fijas.push({ id: opciones[0].k.split("|")[0], vi: 0 }); cambio("Ofertas de la portada"); pintar(); });
    $("#ver-ranking").addEventListener("click", async function () {
      var caja = $("#ranking-ventas");
      if (!T.clave) { caja.innerHTML = '<p class="nota">Conecte antes las tarjetas de fidelidad (pestaña Tarjetas): las ventas salen de sus pedidos.</p>'; return; }
      this.disabled = true; this.textContent = "Calculando…";
      try {
        var r = (await tj("ranking", { dias: 28 })).datos;
        caja.innerHTML = '<p class="nota">Últimas 4 semanas: <b>' + r.pedidos + " pedidos aprobados</b>" + (r.pedidos < 5 ? " (aún pocos: el más vendido no cambia hasta tener 5)" : "") + ".</p>" +
          (r.ventas.length ? '<ol class="ranking">' + r.ventas.slice(0, 10).map(function (v) {
            return "<li>" + esc(v.vale) + " <small>· " + v.q + (v.q === 1 ? " unidad" : " unidades") + " en " + v.pedidos + (v.pedidos === 1 ? " pedido" : " pedidos") + "</small></li>";
          }).join("") + "</ol>" : '<p class="nota">Aún no hay ventas aprobadas.</p>');
      } catch (e) {
        caja.innerHTML = '<p class="nota">' + esc(/desconocida/.test(e.message) ? "El Apps Script aún no tiene la versión con el ranking. Pegue el Gestion.gs nuevo e implemente una nueva versión." : e.message) + "</p>";
      }
    });

    el.insertAdjacentHTML("beforeend",
      '<section class="tarjeta-form"><h2>Cintillo</h2><p class="nota">Los mensajes que pasan por la banda naranja de arriba.</p>' +
      (n.cintillo || []).map(function (m, i) {
        return '<div class="fila-edit"><label class="campo"><span>Mensaje ' + (i + 1) + '</span><input class="n-cinta" data-i="' + i + '" value="' + esc(m) + '"></label>' +
          '<button type="button" class="quitar-x" data-quitar-cinta="' + i + '" aria-label="Quitar mensaje ' + (i + 1) + '">×</button></div>';
      }).join("") + '<button type="button" class="enlace" id="mas-cinta">+ Añadir mensaje</button></section>' +

      '<section class="tarjeta-form"><h2>Horario</h2><div class="seg">' + [["siempre", "Siempre"], ["rangos", "Por horas"], ["cerrado", "Cerrado"]].map(function (o) {
        return '<label><input type="radio" name="n-modo" value="' + o[0] + '"' + (h.modo === o[0] ? " checked" : "") + "><span>" + o[1] + "</span></label>";
      }).join("") + "</div>" +
      (h.modo === "rangos" ? (h.rangos || []).map(function (rg, i) {
        return '<div class="bloque" data-r="' + i + '"><div class="dias">' + DIAS.map(function (dl, k) {
          return '<label><input type="checkbox" value="' + k + '"' + (rg.dias.indexOf(k) >= 0 ? " checked" : "") + '><span>' + dl + "</span></label>";
        }).join("") + '</div><div class="tres"><label class="campo"><span>Desde</span><input type="time" class="r-desde" value="' + esc(rg.desde) + '"></label>' +
          '<label class="campo"><span>Hasta</span><input type="time" class="r-hasta" value="' + esc(rg.hasta) + '"></label>' +
          '<button type="button" class="quitar-x" data-quitar-r="' + i + '" aria-label="Quitar este horario" style="align-self:end">×</button></div></div>';
      }).join("") + '<button type="button" class="enlace" id="mas-r">+ Añadir horario</button>' : "") +
      '<p class="nota">«Siempre» muestra «Abierto ahora»; «Cerrado» avisa a los clientes de que no hay servicio.</p></section>' +

      '<section class="tarjeta-form"><h2>Entrega</h2><label class="casilla"><input type="checkbox" id="n-dom"' + (n.domicilio ? " checked" : "") + "> Domicilio</label>" +
      '<label class="casilla"><input type="checkbox" id="n-rec"' + (n.recogida ? " checked" : "") + "> Recogida en " + esc(n.lugar) + "</label></section>" +

      '<section class="tarjeta-form"><h2>Evento</h2><label class="casilla"><input type="checkbox" id="ev-activo"' + (ev.activo ? " checked" : "") + "> Mostrar en la portada</label>" +
      '<label class="campo"><span>Título</span><input id="ev-titulo" value="' + esc(ev.titulo || "") + '"></label>' +
      '<label class="campo"><span>Fecha</span><input id="ev-fecha" value="' + esc(ev.fecha || "") + '" placeholder="Ej.: 17 de diciembre"></label>' +
      '<label class="campo"><span>Texto</span><textarea id="ev-texto">' + esc(ev.texto || "") + "</textarea></label></section>" +

      '<section class="tarjeta-form"><h2>Reseñas</h2><div class="dos"><label class="campo"><span>Nota media</span><input id="r-nota" inputmode="decimal" value="' + esc(String(r.nota).replace(".", ",")) + '"></label>' +
      '<label class="campo"><span>Total de reseñas</span><input id="r-total" type="number" min="0" value="' + esc(r.total) + '"></label></div>' +
      r.destacadas.map(function (x, i) {
        return '<div class="bloque" data-res="' + i + '"><div class="fila-edit"><label class="campo"><span>Nombre</span><input class="res-nombre" value="' + esc(x.nombre) + '"></label>' +
          '<button type="button" class="quitar-x" data-quitar-res="' + i + '" aria-label="Quitar reseña">×</button></div>' +
          '<label class="campo"><span>Estrellas</span><select class="res-est">' + [5, 4, 3, 2, 1].map(function (s) { return "<option" + (x.estrellas === s ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label>" +
          '<label class="campo"><span>Texto</span><textarea class="res-texto">' + esc(x.texto) + "</textarea></label></div>";
      }).join("") + '<button type="button" class="enlace" id="mas-res">+ Añadir reseña</button><p class="nota">En la web solo salen las de 4 y 5 estrellas.</p></section>' +

      '<section class="tarjeta-form"><h2>Portada y diseño</h2><label class="campo"><span>Frase de la portada</span><textarea id="n-lema">' + esc(n.lema) + "</textarea></label>" +
      '<div class="dos"><label class="campo"><span>Diseño desde (USD)</span><input id="d-desde" inputmode="decimal" value="' + esc(d.desde) + '"></label>' +
      '<label class="campo"><span>Diseño hasta (USD)</span><input id="d-hasta" inputmode="decimal" value="' + esc(d.hasta) + '"></label></div>' +
      '<label class="campo"><span>Tasa de respaldo (CUP por USD)</span><input id="t-resp" inputmode="decimal" value="' + esc(S.cat.tasa_respaldo) + '"><small>Solo se usa si elTOQUE no responde.</small></label></section>');

    var on = function (sel, ev2, fn) { $$(sel).forEach(function (e) { e.addEventListener(ev2, fn); }); };
    on(".n-cinta", "change", function () { n.cintillo[+this.getAttribute("data-i")] = this.value.trim(); cambio("Cintillo"); });
    on("[data-quitar-cinta]", "click", function () { n.cintillo.splice(+this.getAttribute("data-quitar-cinta"), 1); cambio("Cintillo"); pintar(); });
    $("#mas-cinta").addEventListener("click", function () { n.cintillo = (n.cintillo || []).concat(["Nuevo mensaje"]); cambio("Cintillo"); pintar(); });
    on('input[name="n-modo"]', "change", function () {
      n.horario = n.horario || {}; n.horario.modo = this.value;
      if (this.value === "rangos" && !(n.horario.rangos && n.horario.rangos.length)) n.horario.rangos = [{ dias: [1, 2, 3, 4, 5, 6], desde: "09:00", hasta: "20:00" }];
      cambio("Horario"); pintar();
    });
    var leerRangos = function () {
      n.horario.rangos = $$(".bloque[data-r]").map(function (b) {
        return { dias: $$(".dias input", b).filter(function (c) { return c.checked; }).map(function (c) { return +c.value; }),
          desde: $(".r-desde", b).value || "09:00", hasta: $(".r-hasta", b).value || "20:00" };
      });
      cambio("Horario");
    };
    on(".bloque[data-r] input", "change", leerRangos);
    on("[data-quitar-r]", "click", function () { leerRangos(); n.horario.rangos.splice(+this.getAttribute("data-quitar-r"), 1); pintar(); });
    if ($("#mas-r")) $("#mas-r").addEventListener("click", function () { leerRangos(); n.horario.rangos.push({ dias: [0], desde: "10:00", hasta: "14:00" }); pintar(); });
    $("#n-dom").addEventListener("change", function () { n.domicilio = this.checked; cambio("Entrega"); });
    $("#n-rec").addEventListener("change", function () { n.recogida = this.checked; cambio("Entrega"); });
    var leerEvento = function () {
      n.evento = { activo: $("#ev-activo").checked, titulo: $("#ev-titulo").value.trim(), fecha: $("#ev-fecha").value.trim(), texto: $("#ev-texto").value.trim() };
      cambio("Evento");
    };
    on("#ev-activo, #ev-titulo, #ev-fecha, #ev-texto", "change", leerEvento);
    var leerResenas = function () {
      r.nota = num($("#r-nota").value) || r.nota; r.total = parseInt($("#r-total").value, 10) || 0;
      r.destacadas = $$(".bloque[data-res]").map(function (b) {
        return { nombre: $(".res-nombre", b).value.trim(), estrellas: +$(".res-est", b).value, texto: $(".res-texto", b).value.trim() };
      });
      cambio("Reseñas");
    };
    on("#r-nota, #r-total, .bloque[data-res] input, .bloque[data-res] select, .bloque[data-res] textarea", "change", leerResenas);
    on("[data-quitar-res]", "click", function () { leerResenas(); r.destacadas.splice(+this.getAttribute("data-quitar-res"), 1); pintar(); });
    $("#mas-res").addEventListener("click", function () { leerResenas(); r.destacadas.push({ nombre: "", estrellas: 5, texto: "" }); pintar(); });
    $("#n-lema").addEventListener("change", function () { n.lema = this.value.trim(); cambio("Frase de la portada"); });
    $("#d-desde").addEventListener("change", function () { d.desde = num(this.value) || d.desde; cambio("Rango de diseño"); });
    $("#d-hasta").addEventListener("change", function () { d.hasta = num(this.value) || d.hasta; cambio("Rango de diseño"); });
    $("#t-resp").addEventListener("change", function () { S.cat.tasa_respaldo = num(this.value) || S.cat.tasa_respaldo; cambio("Tasa de respaldo"); });
  }

  /* ---------- tarjetas de fidelidad (Apps Script + hoja "Base de Datos Fidelidad") ---------- */
  // Los pedidos del catálogo llegan como pendientes; aquí se revisan, se aprueban (compra + logros)
  // o se rechazan. Los sellos los calcula la fórmula de la hoja: 1 por cada 2 USD + lo que da cada logro − canjes.
  var T = { datos: null, cargando: false, error: "", vista: "pendientes", filtro: "", clave: leer("gestion.claveTarjetas") };
  var LOGROS_AUTO = ["Primera compra", "Salvavidas", "Cupido", "Coleccionista", "Colaborativo"];
  var normal = function (s) { return slug(s).replace(/-/g, " "); };

  async function tj(accion, datos) {
    var r;
    try {
      r = await fetch(C.tarjeta_api, {
        method: "POST", credentials: "omit", redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ accion: accion, clave: T.clave }, datos || {}))
      });
    } catch (e) { throw new Error("No hay conexión con Google (Apps Script). Compruebe los datos y pruebe de nuevo."); }
    var j;
    try { j = await r.json(); } catch (e) { throw new Error("El Apps Script no respondió bien. ¿Está implementada la versión nueva con Gestion.gs?"); }
    if (!j.ok) {
      if (j.error === "clave") { var e2 = new Error("La clave de tarjetas no es correcta."); e2.clave = true; throw e2; }
      throw new Error(j.error || "Error del Apps Script");
    }
    return j;
  }
  async function cargarTarjetas() {
    T.cargando = true; T.error = "";
    try { T.datos = (await tj("resumen")).datos; }
    catch (e) { T.error = e.message; if (e.clave) { T.clave = null; escribir("gestion.claveTarjetas", null); } }
    T.cargando = false;
    if (S.tab === "tarjetas" || S.tab === "resenas") pintar(); else pintarPestanas();
  }
  function pintarPestanas() {
    if (!T.datos) return;
    var n = numeritos();
    ["tarjetas", "resenas"].forEach(function (k) {
      var e = $('[data-tab="' + k + '"] .num');
      if (!e) return;
      e.textContent = n[k] || ""; e.hidden = !n[k]; e.setAttribute("aria-label", n[k] + " pendientes");
    });
  }

  /* ---------- reseñas que dejan los clientes en el catálogo ----------
     Llegan al Apps Script como pendientes. Al aprobar una, se marca en la hoja y se añade al catálogo
     (primera de la lista, con la nota media y el total recalculados); sale en la web al pulsar Publicar. */
  function panelResenas(el) {
    if (!T.clave) {
      el.insertAdjacentHTML("beforeend", '<p class="vacio-lista">Conecte primero las tarjetas de fidelidad (pestaña Tarjetas): las reseñas llegan al mismo Apps Script.</p>');
      return;
    }
    if (!T.datos) { el.insertAdjacentHTML("beforeend", '<p class="vacio-lista">' + (T.cargando ? "Cargando…" : esc(T.error || "Sin datos.")) + "</p>"); return; }
    if (!T.datos.resenas) {
      el.insertAdjacentHTML("beforeend", '<p class="vacio-lista">El Apps Script aún no tiene la versión con reseñas. Pegue el Gestion.gs nuevo e implemente una nueva versión.</p>');
      return;
    }
    var lista = T.datos.resenas;
    el.insertAdjacentHTML("beforeend", '<p class="nota">Revise cada reseña antes de publicarla. Puede corregir una falta en el nombre o el texto. ' +
      "Al aprobarla se añade al catálogo; sale en la web cuando pulse <b>Publicar</b>. En la web solo se ven las de 4 y 5 estrellas, pero todas cuentan para la nota media.</p>" +
      '<div class="fila-botones"><button class="boton secundario" id="res-recargar">Buscar reseñas nuevas</button></div>' +
      (lista.length ? lista.map(function (x, i) {
        return '<section class="tarjeta-form" data-rp="' + i + '"><h2>' + "★★★★★".slice(0, x.estrellas) + "☆☆☆☆☆".slice(0, 5 - x.estrellas) +
          (x.verificada ? ' <span class="chip">✓ Cliente verificado</span>' : "") + "</h2>" +
          '<p class="nota">' + esc(x.fecha) + (x.telefono ? " · Tel. " + esc(x.telefono) + (x.verificada ? "" : " (sin tarjeta)") : " · sin teléfono") + "</p>" +
          '<label class="campo"><span>Nombre</span><input class="rp-nombre" value="' + esc(x.nombre) + '"></label>' +
          '<label class="campo"><span>Reseña</span><textarea class="rp-texto">' + esc(x.texto) + "</textarea></label>" +
          '<div class="fila-botones"><button class="boton secundario rp-no">Descartar</button><button class="boton rp-si">Aprobar</button></div></section>';
      }).join("") : '<p class="vacio-lista">No hay reseñas pendientes.</p>'));

    $("#res-recargar").addEventListener("click", function () { this.disabled = true; this.textContent = "Buscando…"; cargarTarjetas(); });
    $$("[data-rp]").forEach(function (sec) {
      var x = lista[+sec.getAttribute("data-rp")];
      var hacer = async function (aprobar, boton) {
        $$("button", sec).forEach(function (b) { b.disabled = true; });
        boton.textContent = aprobar ? "Aprobando…" : "Descartando…";
        try {
          await tj(aprobar ? "resena-aprobar" : "resena-rechazar", { fila: x.fila });
          if (aprobar) {
            var r = S.cat.resenas, nueva = { nombre: $(".rp-nombre", sec).value.trim() || x.nombre, estrellas: x.estrellas, texto: $(".rp-texto", sec).value.trim() || x.texto };
            if (x.verificada) nueva.verificada = true;
            r.nota = Math.round(((Number(r.nota) || 0) * (r.total || 0) + x.estrellas) / ((r.total || 0) + 1) * 10) / 10;
            r.total = (r.total || 0) + 1;
            r.destacadas.unshift(nueva);
            cambio("Reseña de " + nueva.nombre);
          }
          T.datos.resenas.splice(T.datos.resenas.indexOf(x), 1);
          aviso(aprobar ? "Reseña aprobada. Pulse Publicar para que salga en la web." : "Reseña descartada.");
          pintar();
        } catch (e) { aviso(e.message); $$("button", sec).forEach(function (b) { b.disabled = false; }); boton.textContent = aprobar ? "Aprobar" : "Descartar"; }
      };
      $(".rp-si", sec).addEventListener("click", function () { hacer(true, this); });
      $(".rp-no", sec).addEventListener("click", function () { if (confirm("¿Descartar la reseña de " + x.nombre + "? No saldrá en la web.")) hacer(false, this); });
    });
  }

  function clientePorTelefono(tel) {
    var a = String(tel || "").replace(/\D/g, "").slice(-8);
    if (a.length < 8 || !T.datos) return null;
    return T.datos.clientes.filter(function (c) { return String(c.telefono).replace(/\D/g, "").slice(-8) === a; })[0] || null;
  }
  function clientePorId(id) { return T.datos.clientes.filter(function (c) { return c.id === id; })[0] || null; }
  function usdDeCup(cupN) { return S.tasa ? Math.round(cupN / S.tasa * 100) / 100 : 0; }
  // Logros que este pedido haría ganar (solo los que el cliente aún no tiene)
  function logrosDetectados(cli, p, monto) {
    var tiene = function (n) { return cli && cli.logros.some(function (l) { return l.toLowerCase() === n.toLowerCase(); }); };
    var L = [];
    if (!cli || !cli.compras) L.push("Primera compra");
    if (p.express) L.push("Salvavidas");
    // Compra de un producto en colaboración con otro emprendimiento (también se puede marcar a mano)
    if (p.lineas.some(function (l) { return /colabora|miluna|moon/i.test(l.vale); })) L.push("Colaborativo");
    var f = new Date(p.fecha + "T12:00:00");
    if (f.getMonth() === 1 && f.getDate() <= 14) L.push("Cupido");
    var prods = {};
    (cli ? cli.productos : []).forEach(function (x) { String(x).split("·").forEach(function (y) { if (y.trim()) prods[normal(y)] = 1; }); });
    p.lineas.forEach(function (l) { prods[normal(l.vale)] = 1; });
    if (Object.keys(prods).length >= 4) L.push("Coleccionista");
    // («Nivel Oro» ya no va por el gasto: se da sola al canjear y llegar al último rango)
    return L.filter(function (n) { return !tiene(n); });
  }
  // 1 sello por cada 2 USD + lo que da cada medalla (columna Sellos_Costo de su «hito»; vacío o 0 = 1)
  function valorMedalla(n) {
    var h = (T.datos && T.datos.premios || []).filter(function (p) { return p.tipo === "hito" && p.nombre.toLowerCase() === n.toLowerCase(); })[0];
    return h && h.costo > 0 ? h.costo : 1;
  }
  function sellosQueSuma(cli, monto, logros) {
    var g = cli ? cli.gastado : 0;
    return Math.floor((g + monto) / 2) - Math.floor(g / 2) +
      logros.reduce(function (s, n) { return s + valorMedalla(n); }, 0);
  }
  function enlaceTarjeta(c) { return C.tarjeta_web + encodeURIComponent(c.codigo); }

  function panelTarjetas(el) {
    if (!C.tarjeta_api) { el.insertAdjacentHTML("beforeend", '<p class="vacio-lista">Falta la dirección del Apps Script (tarjeta_api) en el catálogo.</p>'); return; }
    if (!T.clave) {
      el.insertAdjacentHTML("beforeend", '<div class="tarjeta-form"><h2>Conecte las tarjetas de fidelidad</h2>' +
        '<p>Pegue la <b>clave de gestión</b> que le dio el Apps Script al ejecutar <code>configurarGestion</code> (está en el registro de ejecución).</p>' +
        (T.error ? '<ul class="errores"><li>' + esc(T.error) + "</li></ul>" : "") +
        '<label class="campo"><span>Clave de gestión</span><input id="tj-clave" type="password" autocomplete="off" spellcheck="false"></label>' +
        '<button class="boton ancho" id="tj-conectar">Conectar</button></div>');
      $("#tj-conectar").addEventListener("click", function () {
        var v = $("#tj-clave").value.trim(); if (!v) return;
        T.clave = v; escribir("gestion.claveTarjetas", v); this.disabled = true; this.textContent = "Comprobando…";
        cargarTarjetas();
      });
      return;
    }
    if (!T.datos) {
      el.insertAdjacentHTML("beforeend", T.error
        ? '<ul class="errores"><li>' + esc(T.error) + '</li></ul><button class="boton" id="tj-reintentar">Reintentar</button>'
        : '<div class="esqueleto"></div><div class="esqueleto"></div><div class="esqueleto"></div>');
      if (T.error) $("#tj-reintentar").addEventListener("click", function () { T.error = ""; pintar(); cargarTarjetas(); });
      else if (!T.cargando) cargarTarjetas();
      return;
    }
    var d = T.datos, np = d.pendientes.length;
    el.insertAdjacentHTML("beforeend", '<div class="vista-tarjetas"><div class="seg" style="flex:1;min-width:260px" role="radiogroup" aria-label="Vista de tarjetas">' +
      [["pendientes", "Pendientes" + (np ? " (" + np + ")" : "")], ["clientes", "Clientes (" + d.clientes.length + ")"]].map(function (v) {
        return '<label><input type="radio" name="tj-vista" value="' + v[0] + '"' + (T.vista === v[0] ? " checked" : "") + "><span>" + v[1] + "</span></label>";
      }).join("") + '</div><button class="enlace" id="tj-recargar">Actualizar</button></div>');
    $$('input[name="tj-vista"]').forEach(function (r) { r.addEventListener("change", function () { T.vista = r.value; pintar(); }); });
    $("#tj-recargar").addEventListener("click", function () { T.datos = null; pintar(); cargarTarjetas(); });
    if (T.vista === "pendientes") vistaPendientes(el); else vistaClientes(el);
  }

  function vistaPendientes(el) {
    var d = T.datos;
    if (!d.pendientes.length) {
      el.insertAdjacentHTML("beforeend", '<p class="vacio-lista">No hay compras pendientes. Cuando alguien envíe un pedido desde el catálogo, aparecerá aquí para que lo apruebe al cobrarlo o entregarlo.</p>');
      return;
    }
    d.pendientes.slice().reverse().forEach(function (p) {
      var cli = clientePorTelefono(p.telefono), monto = usdDeCup(p.cup);
      var logros = logrosDetectados(cli, p, monto);
      var opciones = d.clientes.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (cli && cli.id === c.id ? " selected" : "") + ">" + esc(c.nombre) + (c.telefono ? " · " + esc(c.telefono) : "") + "</option>";
      }).join("");
      el.insertAdjacentHTML("beforeend", '<section class="pedido" data-p="' + p.fila + '">' +
        '<header><div><h2>' + esc(p.nombre || "Sin nombre") + "</h2><p>" + esc(p.fecha) + " · " + esc(p.pedido) + " · Tel. " + esc(p.telefono) + '</p></div>' +
        '<div class="monto">' + p.cup + " CUP" + (p.express ? "<small>con express</small>" : "") + "</div></header>" +
        '<div class="cuerpo-ped">' +
        (p.referido ? '<p class="nota">Invitado por <b>' + esc(p.referido) + "</b>: gana la medalla Altavoz si es un cliente nuevo y el pedido es de 1800 CUP o más. Aprueba solo cuando esté cobrado.</p>" : "") +
        '<ul class="avisos">' + p.lineas.map(function (l) { return "<li>" + (l.q > 1 ? l.q + " × " : "") + esc(l.nombre) + " — " + l.cup + " CUP</li>"; }).join("") + "</ul>" +
        '<label class="campo"><span>Tarjeta</span><select class="p-cli"><option value="">Crear tarjeta nueva: ' + esc(p.nombre) + "</option>" + opciones + "</select>" +
        '<small>' + (cli ? "Encontrada por su teléfono." : "No hay ninguna tarjeta con este teléfono.") + "</small></label>" +
        '<div class="dos"><label class="campo"><span>Monto USD</span><input class="p-monto" inputmode="decimal" value="' + String(monto).replace(".", ",") + '"><small>Tasa ' + (S.tasa || "—") + "</small></label>" +
        '<div class="campo"><span>Suma a la tarjeta</span><b class="suma p-suma"></b></div></div>' +
        '<fieldset class="grupo"><legend>Logros</legend><div class="logros-grid p-logros">' + LOGROS_AUTO.map(function (n) {
          return '<label class="casilla"><input type="checkbox" value="' + esc(n) + '"' + (logros.indexOf(n) >= 0 ? " checked" : "") + "> " + esc(n) + (logros.indexOf(n) >= 0 ? " ✓ detectado" : "") + "</label>";
        }).join("") + "</div></fieldset>" +
        '<div class="fila-accion"><button class="boton secundario p-rechazar">Rechazar</button><button class="boton p-aprobar">Aprobar</button></div></div></section>');
      var sec = $('[data-p="' + p.fila + '"]');
      var actualizar = function () {
        var c = $(".p-cli", sec).value ? clientePorId($(".p-cli", sec).value) : null;
        var m = num($(".p-monto", sec).value) || 0;
        var marcados = $$(".p-logros input", sec).filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
        var s = sellosQueSuma(c, m, marcados);
        $(".p-suma", sec).textContent = "+" + s + (s === 1 ? " sello" : " sellos") + (c ? " (tiene " + c.sellos + ")" : "");
      };
      actualizar();
      $(".p-cli", sec).addEventListener("change", function () {
        var c = this.value ? clientePorId(this.value) : null, ls = logrosDetectados(c, p, num($(".p-monto", sec).value) || 0);
        $$(".p-logros input", sec).forEach(function (x) { x.checked = ls.indexOf(x.value) >= 0; });
        actualizar();
      });
      $(".p-monto", sec).addEventListener("input", actualizar);
      $$(".p-logros input", sec).forEach(function (x) { x.addEventListener("change", actualizar); });
      $(".p-rechazar", sec).addEventListener("click", async function () {
        if (!confirm("¿Rechazar este pedido? No sumará nada a ninguna tarjeta.")) return;
        this.disabled = true;
        try { await tj("rechazar", { fila: p.fila }); aviso("Pedido rechazado."); await cargarTarjetas(); }
        catch (e) { aviso(e.message, 8000); this.disabled = false; }
      });
      $(".p-aprobar", sec).addEventListener("click", async function () {
        var id = $(".p-cli", sec).value, m = num($(".p-monto", sec).value);
        if (!(m > 0)) { $(".p-monto", sec).focus(); aviso("Escriba el monto en USD."); return; }
        var lg = $$(".p-logros input", sec).filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
        var c = id ? clientePorId(id) : null;
        var cuerpo = {
          fila: p.fila, monto: m, logros: lg,
          producto: p.lineas.map(function (l) { return (l.q > 1 ? l.q + " x " : "") + l.vale; }).join(" · ")
        };
        if (id) { cuerpo.id = id; if (c && !c.telefono) cuerpo.telefonoNuevo = p.telefono; }
        else cuerpo.nueva = { nombre: p.nombre, telefono: p.telefono };
        this.disabled = true; this.textContent = "Aprobando…";
        try {
          var r = await tj("aprobar", cuerpo);
          var padrino = r.referido ? clientePorId(r.referido) : null;
          aviso((r.creada ? "Aprobado. Tarjeta nueva creada para " + r.creada.nombre + "." : "Aprobado y sumado a la tarjeta.") +
            (padrino ? " " + padrino.nombre + " gana la medalla Altavoz por invitarle." : ""), 6000);
          await cargarTarjetas();
          if (r.creada) {
            var nueva = clientePorId(r.creada.id);
            if (nueva) fichaCliente(nueva);
          }
        } catch (e) { aviso(e.message, 8000); this.disabled = false; this.textContent = "Aprobar"; }
      });
    });
  }

  function vistaClientes(el) {
    var f = normal(T.filtro), lista = T.datos.clientes.filter(function (c) {
      return !f || normal(c.nombre).indexOf(f) >= 0 || String(c.telefono).indexOf(T.filtro.replace(/\D/g, "") || "~") >= 0;
    }).sort(function (a, b) { return (b.ultima || "").localeCompare(a.ultima || ""); });
    el.insertAdjacentHTML("beforeend", '<div class="herramientas"><div class="buscar-caja">' + svg("buscar") + '<input id="buscar" type="search" placeholder="Nombre o teléfono…" aria-label="Buscar cliente por nombre o teléfono" value="' + esc(T.filtro) + '"></div>' +
      '<button class="boton" id="tj-nueva">+ Nueva</button></div>' +
      (lista.length ? '<ul class="lista">' + lista.map(function (c) {
        return '<li><button class="fila cli" data-c="' + esc(c.id) + '">' +
          '<span class="sellos-n" aria-label="' + c.sellos + (c.sellos === 1 ? " sello" : " sellos") + '">' + c.sellos + "</span>" +
          "<span><b>" + esc(c.nombre) + "</b><small>" + String(c.gastado).replace(".", ",") + " USD gastados" + (c.telefono ? " · " + esc(c.telefono) : "") + "</small></span>" +
          '<span class="lado"><span class="chip">' + esc(c.nivel) + "</span>" + svg("flecha", "flecha") + "</span></button></li>";
      }).join("") + "</ul>" : '<p class="vacio-lista">Ningún cliente coincide. Pruebe con otra búsqueda o cree uno nuevo.</p>'));
    $("#buscar").addEventListener("input", function () { T.filtro = this.value; var pos = this.selectionStart; pintar(); var b = $("#buscar"); b.focus(); b.setSelectionRange(pos, pos); });
    $("#tj-nueva").addEventListener("click", nuevoCliente);
    $$(".fila[data-c]").forEach(function (b) { b.addEventListener("click", function () { fichaCliente(clientePorId(b.getAttribute("data-c"))); }); });
  }

  function nuevoCliente() {
    abrirHoja("Nuevo cliente",
      '<label class="campo"><span>Nombre</span><input id="nc-nombre" autocomplete="off"></label>' +
      '<label class="campo"><span>Teléfono (opcional)</span><input id="nc-tel" type="tel" inputmode="tel"><small>Con él, sus pedidos del catálogo se asocian solos a su tarjeta.</small></label>',
      '<button class="boton ancho" id="nc-crear">Crear tarjeta</button>');
    $("#nc-crear").addEventListener("click", async function () {
      var n = $("#nc-nombre").value.trim(); if (!n) { $("#nc-nombre").focus(); return; }
      this.disabled = true; this.textContent = "Creando…";
      try {
        var r = await tj("crear", { nombre: n, telefono: $("#nc-tel").value.trim() });
        cerrarHoja(); await cargarTarjetas(); aviso("Tarjeta creada.");
        var c = clientePorId(r.cliente.id); if (c) fichaCliente(c);
      } catch (e) { aviso(e.message, 8000); this.disabled = false; this.textContent = "Crear tarjeta"; }
    });
  }

  function fichaCliente(c) {
    var premios = T.datos.premios || [];
    var hitos = premios.filter(function (p) { return p.tipo === "hito" && c.logros.indexOf(p.nombre) < 0; });
    var canjeables = premios.filter(function (p) { return p.tipo === "consumible"; });
    var enlace = c.codigo ? enlaceTarjeta(c) : "";
    abrirHoja(c.nombre,
      '<div class="stats-ficha"><div><b>' + c.sellos + "</b><span>" + (c.sellos === 1 ? "sello" : "sellos") + '</span></div><div class="nivel"><b>' + esc(c.nivel) + "</b><span>" + String(c.gastado).replace(".", ",") + " USD gastados</span></div></div>" +
      (enlace ? '<div class="bloque"><b>Enlace de su tarjeta</b><code style="word-break:break-all">' + esc(enlace) + '</code><div class="fila-accion"><button class="boton pequeno" id="cf-copiar">Copiar</button>' +
        '<a class="boton secundario pequeno" target="_blank" rel="noopener" href="' + esc(enlace) + '">Abrir</a></div></div>' : "") +
      '<div class="fila-edit"><label class="campo"><span>Teléfono</span><input id="cf-tel" type="tel" value="' + esc(c.telefono) + '"></label><button class="boton pequeno" id="cf-guardar-tel" style="min-height:48px">Guardar</button></div>' +
      '<p class="nota">Logros: ' + (c.logros.length ? esc(c.logros.join(", ")) : "ninguno todavía") + " · Compras: " + c.compras + (c.ultima ? " · Última: " + esc(c.ultima) : "") + "</p>" +
      '<section class="bloque"><b>Registrar una compra</b><label class="campo"><span>Producto</span><input id="cf-prod" placeholder="Ej.: 12 polaroids"></label>' +
      '<div class="dos"><label class="campo"><span>Monto USD</span><input id="cf-monto" inputmode="decimal"></label><label class="campo"><span>Nota (opcional)</span><input id="cf-nota" placeholder="Ej.: Feria"></label></div>' +
      '<button class="boton pequeno" id="cf-compra">Registrar compra</button></section>' +
      '<section class="bloque"><b>Dar un logro</b>' + (hitos.length ? '<div class="fila-edit"><label class="campo"><span>Logro</span><select id="cf-logro">' +
        hitos.map(function (h) { return "<option>" + esc(h.nombre) + "</option>"; }).join("") + '</select></label><button class="boton pequeno" id="cf-dar" style="min-height:48px">Dar</button></div>' : '<p class="nota">Ya tiene todos los logros del catálogo de premios.</p>') + "</section>" +
      '<section class="bloque"><b>Canjear un premio</b>' + (canjeables.length ? '<div class="fila-edit"><label class="campo"><span>Premio</span><select id="cf-premio">' +
        canjeables.map(function (p) { return '<option value="' + esc(p.nombre) + '" data-s="' + p.costo + '"' + (p.costo > c.sellos ? " disabled" : "") + ">" + esc(p.nombre) + " · " + p.costo + " sellos</option>"; }).join("") +
        '</select></label><button class="boton pequeno" id="cf-canjear" style="min-height:48px">Canjear</button></div>' : '<p class="nota">No hay premios canjeables activos.</p>') + "</section>" +
      (c.canjes.length ? '<p class="nota">Canjes: ' + c.canjes.map(function (x) { return esc(x.premio) + " (" + x.sellos + ", " + esc(x.fecha) + ")"; }).join(" · ") + "</p>" : ""));
    var ocupado = async function (boton, fn, ok) {
      boton.disabled = true;
      try { await fn(); await cargarTarjetas(); var n = clientePorId(c.id); cerrarHoja(); if (n) fichaCliente(n); aviso(ok); }
      catch (e) { aviso(e.message, 8000); boton.disabled = false; }
    };
    if ($("#cf-copiar")) $("#cf-copiar").addEventListener("click", function () {
      if (navigator.share) navigator.share({ title: "Su tarjeta ImpresionA", url: enlace }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(enlace).then(function () { aviso("Enlace copiado."); });
    });
    $("#cf-guardar-tel").addEventListener("click", function () {
      var v = $("#cf-tel").value.trim();
      ocupado(this, function () { return tj("telefono", { id: c.id, telefono: v }); }, "Teléfono guardado.");
    });
    $("#cf-compra").addEventListener("click", function () {
      var m = num($("#cf-monto").value), pr = $("#cf-prod").value.trim();
      if (!pr) { $("#cf-prod").focus(); return; }
      if (!(m > 0)) { $("#cf-monto").focus(); aviso("Escriba el monto en USD."); return; }
      ocupado(this, function () { return tj("compra", { id: c.id, producto: pr, monto: m, notas: $("#cf-nota").value.trim() }); }, "Compra registrada.");
    });
    if ($("#cf-dar")) $("#cf-dar").addEventListener("click", function () {
      var l = $("#cf-logro").value;
      ocupado(this, function () { return tj("logro", { id: c.id, logro: l }); }, "Logro «" + l + "» dado.");
    });
    if ($("#cf-canjear")) $("#cf-canjear").addEventListener("click", function () {
      var o = $("#cf-premio").selectedOptions[0];
      if (!o || o.disabled) { aviso("No tiene sellos suficientes para ese premio."); return; }
      if (!confirm("¿Canjear «" + o.value + "» por " + o.getAttribute("data-s") + " sellos?")) return;
      var boton = this;
      ocupado(boton, function () { return tj("canje", { id: c.id, premio: o.value, sellos: +o.getAttribute("data-s") }); }, "Premio canjeado.");
    });
  }

  /* ---------- menú ---------- */
  $("#menu").addEventListener("click", function () {
    abrirHoja("Opciones",
      '<a class="boton secundario ancho" style="color:var(--texto);border-color:var(--negro)" href="' + esc(WEB) + '" target="_blank" rel="noopener">Ver la web</a>' +
      '<a class="boton secundario ancho" style="color:var(--texto);border-color:var(--negro)" href="https://github.com/' + esc(REPO) + '/actions" target="_blank" rel="noopener">Ver publicaciones en GitHub</a>' +
      '<a class="boton secundario ancho" style="color:var(--texto);border-color:var(--negro)" href="https://github.com/' + esc(REPO) + '/commits/main/datos/catalogo.json" target="_blank" rel="noopener">Historial de cambios</a>' +
      (token ? '<button class="boton secundario ancho" style="color:var(--texto);border-color:var(--negro)" id="m-recargar">Recargar desde GitHub</button>' +
        '<button class="enlace peligro" id="m-salir">Desconectar este móvil</button>' : "") +
      '<p class="nota">Cada publicación queda en el historial de GitHub y se puede deshacer desde allí.</p>');
    if ($("#m-recargar")) $("#m-recargar").addEventListener("click", function () {
      if (S.cambios.length && !confirm("Perderá los " + S.cambios.length + " cambios sin publicar. ¿Recargar?")) return;
      escribir("gestion.borrador", null); cerrarHoja();
      cargar().then(function () { pintar(); aviso("Catálogo recargado."); }).catch(function (e) { aviso(e.message); });
    });
    if ($("#m-salir")) $("#m-salir").addEventListener("click", function () {
      if (!confirm("¿Borrar el permiso de GitHub de este móvil? Tendrá que volver a pegarlo para gestionar el catálogo.")) return;
      escribir("gestion.token", null); escribir("gestion.borrador", null); token = null; cerrarHoja(); location.reload();
    });
  });

  window.addEventListener("beforeunload", function (e) { if (S.cambios.length) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- arranque ---------- */
  if (!token) { pintarConectar(); return; }
  $("#app").innerHTML = '<div class="envoltura"><div class="panel"><div class="esqueleto"></div><div class="esqueleto"></div><div class="esqueleto"></div></div></div>';
  try { await cargar(); pintar(); if (T.clave && C.tarjeta_api) cargarTarjetas(); }
  catch (e) {
    if (e.status === 401) { escribir("gestion.token", null); token = null; pintarConectar(e.message); }
    else { pub("mal", "Sin conexión"); $("#app").innerHTML = '<div class="conectar"><ul class="errores"><li>' + esc(e.message) + '</li></ul><button class="boton ancho" id="reintentar">Reintentar</button></div>';
      $("#reintentar").addEventListener("click", function () { location.reload(); }); }
  }
})();
