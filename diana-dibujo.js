/* diana-dibujo.js — Dibujo de la tarjeta Diana (v1.10.1, v1.11). Necesita diana-calc.js antes.
 * Zona rectangular con bordes redondeados (como en la 1.9) y una cruz que marca el objetivo:
 *   - TEÓRICA: rango del tueste, muy tenue; su cruz se mueve según «Hoy busco».
 *   - TU DIANA: la misma zona desplazada hacia tus shots buenos y algo más estrecha.
 *   - Fantasmas (dianas anteriores), estela (recorrido de la cruz) y «Reproducir» para ver
 *     cómo se ha ido moviendo shot a shot.
 * El mismo archivo sirve en el PC y, más adelante, en el móvil. */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const C = () => root.DianaCalc;
  const fmt = (n, d = 1) => Number.isFinite(n) ? String(Number(n.toFixed(d))) : "—";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const byId = id => document.getElementById(id);
  function svg(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  }
  function text(p, x, y, t, a = {}) { const e = svg("text", { x, y, ...a }, p); e.textContent = t; return e; }
  function ticks(min, max, count) {
    const step0 = (max - min || 1) / count, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || step0;
    const out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }
  const reduce = () => !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);
  // v1.11 · móvil: sin número ni tooltip en los puntos (el cuadro «Último shot» ya lo resume)
  const compacta = () => typeof document !== "undefined" && document.documentElement?.dataset?.diana === "compacta";

  /* Estado de la tarjeta (interruptores, reproducción y posición anterior para animar). */
  function crearUI() {
    return { fantasmas: true, estela: true, hasta: null, timer: null, prev: null, prevTeo: null, cafe: null, nFant: 0 };
  }

  function claseShot(s, perfil) {
    if (C().esBueno(s, perfil)) return "bueno";
    const t = C().tipoDefecto(s);
    if (t === "agrio") return "agrio";
    if (t === "aspero" || t === "agrio_aspero") return "aspero";
    return "correcto";
  }
  const ratio = s => (s.dosis ? s.peso / s.dosis : s.ratio);

  /* Tu diana: rectángulo redondeado CENTRADO en su cruz, de medio ancho = medio rango × factor.
     Es justo la zona «±1» con la que se mide la distancia al objetivo. En píxeles, relativo a la cruz. */
  function zona(obj, f, kx, ky) {
    const hu = (obj.t_max - obj.t_min) / 2 * f * kx, hv = (obj.ratio_max - obj.ratio_min) / 2 * f * ky;
    return { x: -hu, w: 2 * hu, y: -hv, h: 2 * hv };
  }

  /**
   * opts: { el (svg), obj (objetivos teóricos), shots (historial del café, cronológico), perfil,
   *         cafe, cur ({t,r} shot en vivo o null), nx ({t,r} siguiente o null), ui }
   * Devuelve la diana calculada con los shots visibles.
   */
  function dibujar(opts) {
    const { el, obj, perfil, ui } = opts;
    const todos = opts.shots || [];
    el.innerHTML = "";
    if (!obj) { panel(null, ui, todos); return null; }
    const visibles = ui.hasta == null ? todos : todos.slice(0, ui.hasta);
    const enVivo = ui.hasta == null;
    const cur = enVivo ? opts.cur : null, nx = enVivo ? opts.nx : null;
    // v1.15: prev = punto de partida jerárquico (centro del café + perfil), calculado con TODOS tus shots
    const prev = opts.prev || null;
    const d = C().evolutiva(visibles, obj, perfil, prev);
    const dFinal = enVivo ? d : C().evolutiva(todos, obj, perfil, prev);

    // v1.11: si la tarjeta está oculta (pantallas del móvil) su ancho es 0: se usa el de la ventana
    const estrecho = (el.parentElement?.clientWidth || root.innerWidth || 640) < 520;
    const W = estrecho ? 380 : 640, H = estrecho ? 330 : 380;
    const M = estrecho ? { l: 46, r: 12, t: 30, b: 40 } : { l: 58, r: 22, t: 36, b: 46 };
    el.setAttribute("viewBox", `0 0 ${W} ${H}`);

    // Ejes fijos durante la reproducción: se calculan con TODOS los shots y la diana final
    const A0 = dFinal.actual, ext = 1.15;
    const mt = (obj.t_max - obj.t_min) / 2, mr = (obj.ratio_max - obj.ratio_min) / 2;
    const ts = [obj.t_min - 1, obj.t_max + 1, A0.t - mt * A0.factor * ext, A0.t + mt * A0.factor * ext, ...todos.map(s => s.tiempo)];
    const rs = [obj.ratio_min - .1, obj.ratio_max + .1, A0.ratio - mr * A0.factor * ext, A0.ratio + mr * A0.factor * ext,
                obj.ratio_obj - mr - .05, ...todos.map(ratio)];
    if (opts.cur) { ts.push(opts.cur.t); rs.push(opts.cur.r); }
    if (opts.nx) { ts.push(opts.nx.t); rs.push(opts.nx.r); }
    // v1.18: zona de aterrizaje de la predicción y siguiente shot (solo en vivo)
    // (con un shot en vivo manda la flecha «siguiente» de las reglas: el rombo del modelo se oculta)
    const pred = enVivo ? opts.pred : null, sigP = enVivo && !opts.cur ? opts.sig : null;
    if (pred) { ts.push(pred.t - pred.mt, pred.t + pred.mt); rs.push(pred.r - pred.mr, pred.r + pred.mr); }
    if (sigP) { ts.push(sigP.t); rs.push(sigP.r); }
    const x0 = Math.floor((Math.min(...ts) - 1) / 2) * 2, x1 = Math.ceil((Math.max(...ts) + 1) / 2) * 2;
    const y0 = Math.max(0, Math.floor((Math.min(...rs) - .05) * 10) / 10), y1 = Math.ceil((Math.max(...rs) + .05) * 10) / 10;
    const X = v => M.l + (v - x0) / (x1 - x0) * (W - M.l - M.r);
    const Y = v => H - M.b - (v - y0) / (y1 - y0) * (H - M.t - M.b);
    const kx = (W - M.l - M.r) / (x1 - x0), ky = (H - M.t - M.b) / (y1 - y0);

    const defs = svg("defs", {}, el);
    const rg = svg("radialGradient", { id: "zoneGlow" }, defs);
    svg("stop", { offset: "0", "stop-color": "var(--accent)", "stop-opacity": ".35" }, rg);
    svg("stop", { offset: "1", "stop-color": "var(--accent)", "stop-opacity": "0" }, rg);
    const mk = svg("marker", { id: "ah", viewBox: "0 0 10 10", refX: "8", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" }, defs);
    svg("path", { d: "M0 0 L10 5 L0 10 z", style: "fill:var(--accent)" }, mk);

    for (const v of ticks(x0, x1, estrecho ? 4 : 7)) {
      svg("line", { x1: X(v), x2: X(v), y1: M.t, y2: H - M.b, class: "grid" }, el);
      text(el, X(v), H - M.b + 20, v + " s", { "text-anchor": "middle" });
    }
    for (const v of ticks(y0, y1, estrecho ? 5 : 6)) {
      svg("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), class: "grid" }, el);
      text(el, M.l - 10, Y(v) + 4, "1:" + fmt(v, 2), { "text-anchor": "end" });
    }
    svg("line", { x1: M.l, x2: W - M.r, y1: H - M.b, y2: H - M.b, class: "ax" }, el);
    svg("line", { x1: M.l, x2: M.l, y1: M.t, y2: H - M.b, class: "ax" }, el);
    text(el, W - M.r, H - 8, "tiempo →", { "text-anchor": "end" });
    text(el, M.l, M.t - 14, "ratio ↑", { "text-anchor": "middle" });

    const animar = !reduce();
    // Al cambiar de café no se anima desde la diana de otro café
    if (opts.cafe !== ui.cafe) { ui.prev = null; ui.prevTeo = null; ui.cafe = opts.cafe; }

    // --- Teórica: zona tenue + cruz que se mueve con «Hoy busco»
    // (la zona teórica es el rango del tueste, como en la 1.9; la cruz es el objetivo de «Hoy busco»)
    const T = d.teorica, tx = X(T.t), ty = Y(T.ratio);
    const zx = X(obj.t_min), zy = Y(obj.ratio_max), zw = X(obj.t_max) - zx, zh = Y(obj.ratio_min) - zy;
    svg("rect", { x: zx, y: zy, width: zw, height: zh, rx: 12, class: "dv-teo" }, el);
    text(el, zx + 2, zy - 8, "TEÓRICA", { class: "dv-lbl dv-lbl-teo" });
    const gT = svg("g", { class: "dv-teo-x", transform: `translate(${tx} ${ty})` }, el);
    svg("path", { d: `M${zx - tx - 6} 0H${zx + zw - tx + 6}M0 ${zy - ty - 6}V${zy + zh - ty + 6}` }, gT);
    if (animar && ui.prevTeo && gT.animate && (ui.prevTeo.x !== tx || ui.prevTeo.y !== ty))
      gT.animate([{ transform: `translate(${ui.prevTeo.x}px, ${ui.prevTeo.y}px)` }, { transform: `translate(${tx}px, ${ty}px)` }],
                 { duration: 700, easing: "cubic-bezier(.3,.9,.3,1)" });   // v1.11: posiciones absolutas (ver «Tu diana»)
    ui.prevTeo = { x: tx, y: ty };

    // --- Fantasmas: zonas anteriores, cada vez más tenues; la más reciente entra con un fundido
    const nuevo = d.fantasmas.length > 0 && d.buenos !== (ui.prev?.n ?? d.buenos);
    if (ui.fantasmas) d.fantasmas.forEach((g, i) => {
      const z = zona(obj, g.factor, kx, ky), gx = X(g.t), gy = Y(g.ratio);
      const gg = svg("g", { class: "dv-ghost" + (i === 0 && nuevo && animar ? " in" : ""), style: `--o:${C().DIANA.OPACIDADES[i]}` }, el);
      svg("rect", { x: gx + z.x, y: gy + z.y, width: z.w, height: z.h, rx: 10 }, gg);
      svg("circle", { cx: gx, cy: gy, r: 2.2, class: "dot" }, gg);
    });

    // --- Estela: recorrido de la cruz desde la teórica, con un punto en cada parada
    if (ui.estela && d.estela.length > 1) {
      svg("polyline", { points: d.estela.map(e => `${X(e.t)},${Y(e.ratio)}`).join(" "), class: "dv-trail" }, el);
      d.estela.slice(1, -1).forEach(e => svg("circle", { cx: X(e.t), cy: Y(e.ratio), r: 2.6, class: "dv-stop" }, el));
    }

    // --- v1.15: punto de partida de tu diana (centro del café + perfil) si no es la teórica
    if (d.jerarquica) {
      const P = d.partida, px = X(P.t), py = Y(P.ratio);
      svg("path", { d: `M${px} ${py - 6}L${px + 6} ${py}L${px} ${py + 6}L${px - 6} ${py}Z`, class: "dv-partida" }, el);
      text(el, px + 9, py + 14, "partida", { class: "dv-lbl dv-lbl-teo" });
    }
    const limSage = d.previa && d.previa.ratio_max;
    if (limSage && limSage < y1 && limSage > y0) {   // ratio máximo con la Sage parando sola
      svg("line", { x1: M.l, x2: W - M.r, y1: Y(limSage), y2: Y(limSage), class: "dv-limite" }, el);
      text(el, W - M.r, Y(limSage) - 6, "máx. Sage", { class: "dv-lbl dv-lbl-teo", "text-anchor": "end" });
    }

    // --- Tu diana: zona con halo, borde de acento y cruz (igual que la teórica si aún no hay shots buenos)
    const A = d.actual, z = zona(obj, A.factor, kx, ky), ax = X(A.t), ay = Y(A.ratio);
    const g = svg("g", { class: "dv-mine", transform: `translate(${ax} ${ay})` }, el);
    svg("ellipse", { cx: z.x + z.w / 2, cy: z.y + z.h / 2, rx: z.w * 1.1, ry: z.h * 1.2, class: "zone-glow" }, g);
    svg("rect", { x: z.x, y: z.y, width: z.w, height: z.h, rx: 12, class: "dv-zone" }, g);
    svg("path", { d: `M${z.x - 8} 0H${z.x + z.w + 8}M0 ${z.y - 8}V${z.y + z.h + 8}`, class: "dv-cross" }, g);
    svg("circle", { cx: 0, cy: 0, r: 3.4, class: "dv-c" }, g);
    text(g, z.x + z.w, z.y - 8, "TU DIANA", { class: "dv-lbl", "text-anchor": "end" });
    const p = ui.prev;
    if (animar && p && g.animate && (Math.abs(p.x - ax) > .01 || Math.abs(p.y - ay) > .01 || Math.abs(p.f - A.factor) > 1e-6))
      // v1.11: la animación CSS sustituye al atributo transform mientras dura, así que los
      // fotogramas llevan la posición ABSOLUTA; antes eran relativos y la diana saltaba a la esquina.
      g.animate([{ transform: `translate(${p.x}px, ${p.y}px) scale(${p.f / A.factor})` }, { transform: `translate(${ax}px, ${ay}px) scale(1)` }],
                { duration: 700, easing: "cubic-bezier(.3,.9,.3,1)" });
    ui.prev = { x: ax, y: ay, f: A.factor, n: d.buenos };

    // --- v1.18: dónde caerá la predicción (rango del 80 %) y el siguiente shot recomendado
    if (pred) {
      const px = X(pred.t), py = Y(pred.r), rx = Math.max(4, pred.mt * kx), ry = Math.max(4, pred.mr * ky);
      const gp = svg("g", { class: "dv-pred" }, el);
      svg("ellipse", { cx: px, cy: py, rx, ry, class: "dv-pred-zona" }, gp);
      svg("path", { d: `M${px - 6} ${py - 6}L${px + 6} ${py + 6}M${px + 6} ${py - 6}L${px - 6} ${py + 6}`, class: "dv-pred-x" }, gp);
      text(gp, px, py - ry - 6, "predicción · 80 %", { class: "dv-lbl dv-lbl-pred", "text-anchor": "middle" });
      if (!compacta()) svg("title", {}, gp).textContent =
        `Si haces la predicción, 8 de cada 10 veces caerá dentro: ${fmt(pred.t - pred.mt, 0)}–${fmt(pred.t + pred.mt, 0)} s · ` +
        `1:${(pred.r - pred.mr).toFixed(2)}–${(pred.r + pred.mr).toFixed(2)}`;
    }
    if (sigP) {
      const qx = X(sigP.t), qy = Y(sigP.r);
      const gs = svg("g", { class: "dv-sig" }, el);
      svg("path", { d: `M${qx} ${qy - 8}L${qx + 8} ${qy}L${qx} ${qy + 8}L${qx - 8} ${qy}Z` }, gs);
      const izq = qx > W - 150;
      text(gs, qx + (izq ? -12 : 12), qy + 4, "siguiente shot", { class: "dv-lbl dv-lbl-sig", "text-anchor": izq ? "end" : "start" });
    }

    // --- Shots visibles
    const sinDetalles = compacta();
    visibles.forEach((s, i) => {
      const k = claseShot(s, perfil), last = i === visibles.length - 1, sx = X(s.tiempo), sy = Y(ratio(s));
      if (last && animar) svg("circle", { cx: sx, cy: sy, r: 6, class: "dv-pulse " + k }, el);
      const c = svg("circle", { cx: sx, cy: sy, r: last ? 6 : 5, class: `dv-shot ${k}${s.perfil !== perfil && k !== "bueno" ? " otro" : ""}` }, el);
      if (!sinDetalles) {
        const por = C().motivo(s, perfil);
        svg("title", {}, c).textContent = `Shot #${i + 1} · 1:${ratio(s).toFixed(2)} · ${fmt(s.tiempo, 0)} s · gusto ${s.gusto}/5 · ` +
          (por ? `no mueve tu diana: ${por}` : "mueve tu diana");
      }
      if (k === "bueno") text(el, sx + 6, sy - 6, "✓", { class: "check" });   // como en la 1.9: ✓ verde = salió lo que buscabas
      if (last && !cur && !sinDetalles) {
        const t = `#${i + 1} · 1:${ratio(s).toFixed(2)} · ${fmt(s.tiempo, 0)} s · ${s.gusto}/5`;
        const tip = svg("g", { class: "dv-tip" }, el), w = t.length * 6.4 + 16;
        const qx = sx + w + 14 > W - M.r ? sx - w - 10 : sx + 10, qy = Math.max(M.t - 6, sy - 34);
        svg("rect", { x: qx, y: qy, width: w, height: 22, rx: 8 }, tip);
        text(tip, qx + 8, qy + 15, t);
      }
    });

    if (!visibles.length && !cur)
      text(el, (M.l + W - M.r) / 2, M.t + 18, todos.length ? "Pulsa Reproducir o mueve el historial" : "Introduce un shot para verlo en la diana",
           { "text-anchor": "middle", class: "empty" });

    // --- Shot en vivo y siguiente (como en la 1.9)
    if (cur) {
      const cx = X(cur.t), cy = Y(cur.r);
      if (nx) {
        const nxX = X(nx.t), nxY = Y(nx.r), dist = Math.hypot(nxX - cx, nxY - cy);
        if (dist > 14) {
          const ux = (nxX - cx) / dist, uy = (nxY - cy) / dist, b = Math.min(40, dist * .25);
          svg("path", { d: `M${cx + ux * 12} ${cy + uy * 12} Q ${(cx + nxX) / 2 - uy * b} ${(cy + nxY) / 2 + ux * b} ${nxX - ux * 12} ${nxY - uy * 12}`,
                        class: "arrow", "marker-end": "url(#ah)" }, el);
          svg("circle", { cx: nxX, cy: nxY, r: 8, class: "next-pt" }, el);
          const izq = nxX > W - 150;
          text(el, nxX + (izq ? -13 : 13), nxY - 10, `siguiente · 1:${nx.r.toFixed(2)}`,
               { class: "lbl-now", style: "fill:var(--accent)", "text-anchor": izq ? "end" : "start" });
        }
      }
      svg("circle", { cx, cy, r: 9, class: "now-ring" }, el);
      svg("circle", { cx, cy, r: 9, class: "now" }, el);
      const izq = cx > W - 170;
      text(el, cx + (izq ? -15 : 15), cy + 22, `1:${cur.r.toFixed(2)} · ${fmt(cur.t, 0)} s`, { class: "lbl-now", "text-anchor": izq ? "end" : "start" });
    }

    panel(d, ui, todos, visibles, perfil, cur ? opts.curShot : null);
    return d;
  }

  /* Datos junto a la gráfica (ids dv*). vivo = shot que estás introduciendo (aún sin guardar). */
  function panel(d, ui, todos, visibles = [], perfil = "", vivo = null) {
    const set = (id, html) => { const e = byId(id); if (e) e.innerHTML = html; };
    const n = ui.hasta == null ? todos.length : ui.hasta;
    set("dvHist", `Historial: <b>${n} de ${todos.length} shots</b>`);
    const sl = byId("dvSlider");
    if (sl) { sl.max = todos.length; sl.value = n; sl.disabled = !todos.length; sl.style.setProperty("--p", todos.length ? `${n / todos.length * 100}%` : "0%"); }
    const pb = byId("dvPlay");
    if (pb) { pb.textContent = ui.timer ? "Pausar" : "Reproducir"; pb.disabled = !todos.length; }
    if (!d) {
      ["dvMine", "dvTeo", "dvEviTxt", "dvBadge"].forEach(id => set(id, "—"));
      set("dvShift", "—"); set("dvEviNote", ""); set("dvMode", ""); set("dvLast", "—");
      return;
    }
    const A = d.actual, T = d.teorica, fr = A.ratio - T.ratio, ft = A.t - T.t, sg = x => (x >= 0 ? "+" : "−");
    set("dvMine", `1:${A.ratio.toFixed(2)} · ${fmt(A.t, 1)} s`);
    set("dvTeo", `1:${T.ratio.toFixed(2)} · ${fmt(T.t, 1)} s`);
    set("dvShift", d.buenos || d.jerarquica ? `ratio ${sg(fr)}${Math.abs(fr).toFixed(2)} · tiempo ${sg(ft)}${fmt(Math.abs(ft), 1)} s` : "Sin desplazar");
    const ev = byId("dvEvi"); if (ev) ev.dataset.lvl = { "sin datos": 0, baja: 1, media: 2, alta: 3 }[d.evidencia];
    set("dvEviTxt", esc(d.evidencia)); set("dvBadge", `Evidencia: ${esc(d.evidencia)}`);
    const bar = byId("dvEviBar"); if (bar) bar.style.width = `${Math.min(100, d.buenos / 8 * 100)}%`;
    set("dvEviNote", d.buenos
      ? `${d.buenos} shot${d.buenos === 1 ? "" : "s"} bueno${d.buenos === 1 ? "" : "s"} · radio ${Math.round(A.factor * 100)} % del teórico`
      : d.jerarquica ? "Aún no hay shots buenos de este perfil: parte del centro de este café." : "Aún no hay shots buenos: diana teórica.");
    const s = visibles[visibles.length - 1];
    const linea = (x, etiqueta) => {
      const por = C().motivo(x, perfil);
      return `${etiqueta} · 1:${ratio(x).toFixed(2)} · ${fmt(x.tiempo, 0)} s · ${+x.gusto || 0}/5 → ` +
        (por ? `no mueve tu diana: ${esc(por)}` : "<b>mueve tu diana</b>");
    };
    let html = s ? linea(s, `#${visibles.length}`) : "Aún no hay shots.";
    // El shot que estás introduciendo solo cuenta cuando lo guardas
    if (vivo && Number.isFinite(+vivo.tiempo) && +vivo.dosis > 0) {
      const por = C().motivo(vivo, perfil);
      html += `<br><span class="dv-vivo">Este shot (sin guardar): ${por ? `no la moverá: ${esc(por)}` : "<b>al guardarlo moverá tu diana</b>"}</span>`;
    }
    set("dvLast", html);
    const notas = (C().explicar ? C().explicar(d, perfil) : []).map(x => `<br>${esc(x)}`).join("");   // v1.15
    set("dvMode", (d.personal_activa ? "La distancia al objetivo se mide respecto a tu diana."
      : `La distancia se mide respecto a la teórica hasta tener ${C().DIANA.MIN_SHOTS} shots buenos con «${esc(perfil)}» (o ${C().DIANA.MIN_SHOTS} de este café).`) + notas);
  }

  /* Reproducir: empieza en 0 shots y añade uno cada PASO_MS; la diana se desliza en cada paso. */
  const PASO_MS = 900;
  function reproducir(ui, total, redibujar) {
    if (ui.timer) { parar(ui); redibujar(); return; }
    if (!total) return;
    if (ui.hasta == null || ui.hasta >= total) ui.hasta = 0;
    const paso = () => {
      ui.hasta += 1;
      if (ui.hasta >= total) { parar(ui); ui.hasta = null; }
      redibujar();
    };
    ui.timer = setInterval(paso, PASO_MS);
    redibujar();
  }
  function parar(ui) { if (ui.timer) clearInterval(ui.timer); ui.timer = null; }
  function irA(ui, n, total, redibujar) {
    parar(ui);
    ui.hasta = n >= total ? null : n;
    redibujar();
  }

  /* Conecta los controles (ids dvPlay, dvSlider, dvGhosts, dvTrail). getTotal() = nº de shots del café. */
  function conectar(ui, getTotal, redibujar) {
    byId("dvPlay")?.addEventListener("click", () => reproducir(ui, getTotal(), redibujar));
    byId("dvSlider")?.addEventListener("input", e => irA(ui, +e.target.value, getTotal(), redibujar));
    byId("dvGhosts")?.addEventListener("change", e => { ui.fantasmas = e.target.checked; redibujar(); });
    byId("dvTrail")?.addEventListener("change", e => { ui.estela = e.target.checked; redibujar(); });
  }

  root.DianaDibujo = { crearUI, dibujar, panel, reproducir, parar, irA, conectar, claseShot };
})(typeof window !== "undefined" ? window : globalThis);
