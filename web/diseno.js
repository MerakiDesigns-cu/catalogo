/* Página de diseño gráfico: rango orientativo en CUP y consulta por WhatsApp. */
(function () {
  "use strict";
  // Safari en iPhone solo aplica :active (el efecto de pulsar) si la página escucha toques.
  document.addEventListener("touchstart", function () {}, { passive: true });
  var C = window.CAT, N = C.negocio;
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var miles = function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " "); };

  $("#rango").innerHTML = "Entre " + miles(C.diseno.desde) + ' y <span class="n">' + miles(C.diseno.hasta) + " CUP</span>";

  var wa = "https://api.whatsapp.com/send?phone=" + N.whatsapp;
  $("#pie").innerHTML = '<div class="envoltura"><h2><img src="../logos/meraki-horizontal-hueso.svg" alt="Meraki Designs" width="163" height="64" loading="lazy"></h2><ul>' +
    '<li>WhatsApp: <a href="' + wa + '">+' + N.whatsapp.replace(/^53/, "53 ") + "</a></li>" +
    '<li>Instagram: <a href="https://instagram.com/' + esc(N.instagram) + '">@' + esc(N.instagram) + "</a></li>" +
    '<li>Correo: <a href="mailto:' + esc(N.email) + '">' + esc(N.email) + "</a></li>" +
    "<li>" + esc(N.lugar) + "</li></ul>" +
    "<small>© " + new Date().getFullYear() + " Meraki Designs</small></div>";

  $("#formulario").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = function (id) { return $("#" + id).value.trim(); };
    var nombre = $("#f-nombre"), campo = nombre.closest(".campo"), previo = campo.querySelector(".msg-error");
    if (previo) previo.remove();
    campo.classList.toggle("error", !v("f-nombre"));
    if (!v("f-nombre")) {
      nombre.setAttribute("aria-invalid", "true");
      nombre.setAttribute("aria-describedby", "error-f-nombre");
      campo.insertAdjacentHTML("beforeend", '<small class="msg-error" id="error-f-nombre">Escriba su nombre para que sepamos a quién responder.</small>');
      nombre.focus();
      return;
    }
    nombre.removeAttribute("aria-invalid");
    nombre.removeAttribute("aria-describedby");
    var m = ["Holaa, quiero un diseño (desde la web) 🎨", "", "✏️ Qué necesito: " + v("f-tipo")];
    if (v("f-negocio")) m.push("🏷️ Negocio: " + v("f-negocio"));
    if (v("f-sector")) m.push("💼 A qué se dedica: " + v("f-sector"));
    if (v("f-ideas")) m.push("🎨 Ideas y referencias: " + v("f-ideas").replace(/\s*\n\s*/g, " "));
    if (v("f-cuando")) m.push("🗓️ Lo necesito para: " + v("f-cuando"));
    m.push("👤 Nombre: " + v("f-nombre"));
    location.href = wa + "&text=" + encodeURIComponent(m.join("\n"));
  });
})();
