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

/* =========================================================================
   v1.11 · Dial-in en 5 pantallas (solo en pantallas estrechas, ≤ 860 px)
     1 Café · 2 Objetivo (Hoy busco + Receta recomendada) · 3 Receta · 4 Cata
     5 Análisis (Qué cambiar + Guardar, Diana y Distancia al objetivo)
   - Arriba, los pasos (se puede tocar cualquiera); abajo, Atrás / Siguiente.
   - Cada pantalla hace scroll dentro de su marco: arriba y abajo el contenido se difumina.
   - Si una pantalla tiene varios cuadros, resalta el que estás leyendo y atenúa los demás.
   - En la pantalla 3, una línea con el análisis en vivo (tócala para ir a Análisis).
   No cambia ningún dato ni la lógica: solo qué tarjetas se ven.
   ========================================================================= */
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const NOMBRES = ["Café", "Objetivo", "Receta", "Cata", "Análisis"];
  const mq = matchMedia("(max-width: 860px)");
  const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let paso = 1, guardado = false;

  function enlazar() {
    const grid = $("#view-dial .dial-grid"), nav = $("#wzNav"), pasos = $("#wzSteps");
    if (!grid || !nav || !pasos) return;
    const tarjetas = $$("#view-dial .card[data-paso]");
    try { paso = Math.min(5, Math.max(1, +sessionStorage.getItem("el-paso") || 1)); } catch { /* nada */ }

    const activo = () => document.body.classList.contains("wizard");
    const enDial = () => $("#view-dial").classList.contains("active");

    /* Alto del marco: de su borde superior hasta la barra inferior */
    function ajustarAlto() {
      if (!activo()) { grid.style.removeProperty("--wz-h"); return; }
      const top = grid.getBoundingClientRect().top + scrollY;
      const alto = (window.visualViewport ? visualViewport.height : innerHeight) - top - nav.offsetHeight - 6;
      grid.style.setProperty("--wz-h", Math.max(260, alto) + "px");
      bordes();
    }
    /* Difuminado arriba (si hay contenido por encima) y abajo (si queda contenido por debajo) */
    function bordes() {
      grid.classList.toggle("wz-arriba", grid.scrollTop > 4);
      grid.classList.toggle("wz-abajo", grid.scrollTop + grid.clientHeight < grid.scrollHeight - 4);
      foco();
    }
    /* Cuadro que estás leyendo: el que cruza la línea al 35 % del marco (al final, el último) */
    function foco() {
      const vis = tarjetas.filter(c => c.classList.contains("wz-on"));
      if (vis.length < 2) { vis.forEach(c => c.classList.remove("wz-dim", "wz-foco")); return; }
      const r = grid.getBoundingClientRect(), linea = r.top + r.height * .35;
      const alFinal = grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 4 && grid.scrollTop > 4;
      let elegido = alFinal ? vis[vis.length - 1] : null;
      if (!elegido) {
        let mejor = Infinity;
        for (const c of vis) {
          const b = c.getBoundingClientRect();
          const d = linea < b.top ? b.top - linea : linea > b.bottom ? linea - b.bottom : 0;
          if (d < mejor) { mejor = d; elegido = c; }
        }
      }
      vis.forEach(c => { c.classList.toggle("wz-foco", c === elegido); c.classList.toggle("wz-dim", c !== elegido); });
    }

    function botones() {
      $("#wzBack").disabled = paso === 1;
      const sig = $("#wzNext");
      sig.textContent = paso < 5 ? `${NOMBRES[paso]} ›` : guardado ? "Nuevo shot ›" : "Guardar shot";
      sig.classList.toggle("save", paso === 5 && !guardado);
      $("#wzLive").hidden = paso !== 3;
      pasos.querySelectorAll("button").forEach(b => {
        const n = +b.dataset.paso;
        b.classList.toggle("on", n === paso); b.classList.toggle("hecho", n < paso);
        if (n === paso) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
    }

    function ir(n, { animar = true } = {}) {
      const antes = paso;
      paso = Math.min(5, Math.max(1, n));
      if (paso !== 5) guardado = false;
      try { sessionStorage.setItem("el-paso", paso); } catch { /* nada */ }
      tarjetas.forEach(c => c.classList.toggle("wz-on", +c.dataset.paso === paso));
      botones();
      if (!activo()) return;
      grid.scrollTop = 0;
      if (animar && antes !== paso && !reduce()) {
        grid.classList.remove("wz-in-sig", "wz-in-ant"); void grid.offsetWidth;
        grid.classList.add(paso > antes ? "wz-in-sig" : "wz-in-ant");
      }
      // La Diana se dibuja al tamaño real cuando su pantalla se ve
      if (paso === 5 && typeof renderTarget === "function") requestAnimationFrame(() => { try { renderTarget(); } catch { /* nada */ } });
      requestAnimationFrame(ajustarAlto);
    }

    /* Línea de análisis en vivo (pantalla 3): copia el diagnóstico y «Qué cambiar» del cuadro Análisis */
    function lineaVivo() {
      const hay = !$("#heroFull").hidden, badge = $("#wzLiveBadge"), txt = $("#wzLiveTxt");
      if (!hay) {
        badge.className = "badge"; badge.textContent = "Análisis";
        txt.textContent = "Completa molienda, peso seco, tiempo y peso";
        return;
      }
      const d = $("#diagBadge");
      badge.className = d.className; badge.textContent = d.textContent;
      txt.textContent = $("#heroAction").textContent.trim();
    }

    function modo() {
      const on = mq.matches;
      document.body.classList.toggle("wizard", on);
      pasos.hidden = !on; nav.hidden = !on;
      if (on) ir(paso, { animar: false });
      else { tarjetas.forEach(c => c.classList.remove("wz-on", "wz-dim", "wz-foco")); grid.style.removeProperty("--wz-h"); }
      vistas();
    }
    /* La barra inferior solo en Dial-in */
    function vistas() {
      document.body.classList.toggle("en-dial", enDial());
      if (activo() && enDial()) requestAnimationFrame(ajustarAlto);
    }

    pasos.addEventListener("click", e => { const b = e.target.closest("button[data-paso]"); if (b) ir(+b.dataset.paso); });
    $("#wzBack").addEventListener("click", () => ir(paso - 1));
    $("#wzNext").addEventListener("click", e => {
      if (paso < 5) return ir(paso + 1);
      if (guardado) return ir(2);                     // nuevo shot: volver a Objetivo
      if (typeof guardar === "function") guardar(e);   // misma función que «Guardar shot»
    });
    $("#wzLive").addEventListener("click", () => ir(5));
    // Aplicar una receta (recomendada o la mejor) o «Usar sugerencia» llevan a la pantalla Receta
    $("#recoBody").addEventListener("click", e => {
      if (activo() && e.target.closest("#recoApply, #recoApplyBest")) setTimeout(() => ir(3), 250);
    });
    $("#applyBtn").addEventListener("click", () => { if (activo()) setTimeout(() => ir(3), 50); });
    document.addEventListener("el:guardado", () => { guardado = true; botones(); });

    grid.addEventListener("scroll", bordes, { passive: true });
    window.addEventListener("resize", () => requestAnimationFrame(ajustarAlto));
    if (window.visualViewport) visualViewport.addEventListener("resize", () => requestAnimationFrame(ajustarAlto));
    mq.addEventListener ? mq.addEventListener("change", modo) : mq.addListener(modo);
    new MutationObserver(vistas).observe($("#view-dial"), { attributes: true, attributeFilter: ["class"] });
    new MutationObserver(lineaVivo).observe($("#hero"), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "class"] });
    // El contenido cambia de alto (receta recomendada, avisos…): recalcular difuminado y foco
    if (window.ResizeObserver) new ResizeObserver(() => bordes()).observe($("#view-dial .col-in"));

    lineaVivo();
    modo();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enlazar); else enlazar();
})();
