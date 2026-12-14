/* =========================================================================
   Espresso Lab móvil — lo que solo existe en el teléfono
   - Tarjeta «Mis datos»: exportar / importar el historial (CSV compatible con el PC).
   - Tarjeta «Instalar en el móvil»: instrucciones según el teléfono.
   - Funciona sin conexión (service worker) y pide al navegador no borrar los datos.
   ========================================================================= */
"use strict";
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const D = window.EspressoLabDatos;

  /* --- sin conexión: guarda la app en el teléfono (solo funciona con https) --- */
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    // updateViaCache "none": el teléfono siempre pregunta si hay un sw.js nuevo (sin caché HTTP)
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(r => r.update()).catch(() => {});
    // Cuando se instala una versión nueva, recarga una vez para no mezclar archivos viejos y nuevos
    let recargada = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!recargada) { recargada = true; location.reload(); }
    });
  }
  /* --- aviso si el teléfono mezcla archivos de versiones distintas (index.html viejo con scripts nuevos) --- */
  const esperada = document.querySelector('meta[name="espresso-version"]')?.getAttribute("content");
  const cargada = (window.EspressoLabCore?.config?.VERSION || "").replace("-movil", "");
  if (!esperada || esperada !== cargada || !window.DianaDibujo || !document.getElementById("shotSheet")) {
    const aviso = document.createElement("div");
    aviso.className = "upd err";
    aviso.style.cssText = "position:fixed;left:8px;right:8px;top:8px;z-index:99;background:var(--bg)";
    aviso.textContent = "Archivos de versiones distintas (" + (esperada || "index antiguo") + " / " + (cargada || "?") +
      "). Cierra la app y vuelve a abrirla con conexión; si sigue, sube otra vez TODOS los archivos al repositorio.";
    document.body.appendChild(aviso);
  }
  /* --- pide que el navegador no borre los datos por falta de espacio --- */
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  const instalada = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const esIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  function caja(html, cls = "") {
    const b = $("#datosBox");
    b.className = "upd " + cls; b.innerHTML = html; b.hidden = false;
  }
  function contar() {
    const n = D.contar();
    $("#datosCuenta").textContent = `${n} ${n === 1 ? "shot guardado" : "shots guardados"}`;
  }

  async function exportar() {
    const n = D.contar();
    if (!n) { caja("<h3>Aún no hay shots</h3><p>Guarda alguno en Dial-in y vuelve aquí.</p>", "err"); return; }
    const d = new Date(), f = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const nombre = `espresso_lab_shots_${f}.csv`;
    const archivo = new File([D.exportarCSV()], nombre, { type: "text/csv" });
    try {
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
        await navigator.share({ files: [archivo], title: "Espresso Lab · copia de shots" });
        caja(`<h3>✓ Copia lista</h3><p>${n} shots. Guárdala donde quieras (OneDrive, correo, Archivos…).</p>`, "ok");
        return;
      }
    } catch (e) { if (e && e.name === "AbortError") return; }
    const url = URL.createObjectURL(archivo), a = document.createElement("a");
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    caja(`<h3>✓ Copia descargada</h3><p>${esc(nombre)} · ${n} shots.</p>`, "ok");
  }

  async function importar(file) {
    if (!file) return;
    let texto;
    try { texto = await file.text(); } catch { caja("<h3>No se ha podido leer el archivo</h3>", "err"); return; }
    const hay = D.contar();
    if (hay && !confirm(`Ya tienes ${hay} shots en el teléfono.\n\nAceptar = AÑADIR los del archivo (los repetidos se ignoran).\nCancelar = no importar nada.`)) {
      $("#impFile").value = ""; return;
    }
    try {
      const r = D.importarCSV(texto, "combinar");
      caja(`<h3>✓ Importado</h3><p>${r.anadidos} shots añadidos${r.repetidos ? `, ${r.repetidos} ya estaban` : ""}. Ahora tienes ${r.total}.</p><p>Recargando…</p>`, "ok");
      setTimeout(() => location.reload(), 1200);
    } catch (e) {
      caja(`<h3>No se ha importado</h3><p>${esc(e.message)}</p>`, "err");
    } finally { $("#impFile").value = ""; }
  }

  function pintarInstalar() {
    const el = $("#instInfo");
    if (instalada()) {
      el.innerHTML = `<p class="set-p"><b>✓ Instalada.</b> Ábrela siempre desde el icono de la pantalla de inicio.
        Funciona sin conexión y tus datos se quedan en el teléfono.</p>`;
      return;
    }
    el.innerHTML = esIOS
      ? `<ol class="pasos"><li>Abre esta página en <b>Safari</b>.</li><li>Toca <b>Compartir</b> (el cuadrado con la flecha hacia arriba).</li>
         <li>Elige <b>Añadir a pantalla de inicio</b> y pulsa <b>Añadir</b>.</li><li>Abre Espresso Lab desde el nuevo icono.</li></ol>`
      : `<ol class="pasos"><li>Abre esta página en <b>Chrome</b>.</li><li>Toca el menú <b>⋮</b> (arriba a la derecha).</li>
         <li>Elige <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b>.</li><li>Abre Espresso Lab desde el nuevo icono.</li></ol>`;
  }

  function enlazar() {
    $("#expBtn").addEventListener("click", exportar);
    $("#impFile").addEventListener("change", e => importar(e.target.files[0]));
    document.querySelector('.tab[data-view="ajustes"]').addEventListener("click", () => { contar(); pintarInstalar(); });
    contar(); pintarInstalar();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enlazar); else enlazar();
})();
