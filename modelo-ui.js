window.iniciarUI = function () {
/* modelo-ui.js — Pestaña «El modelo» (v1.13.1): 7 pasos; en cada uno, explicación y mandos a la izquierda y
 * el resultado a la derecha, en la misma vista. Los gráficos se dibujan al tamaño real de su hueco (se
 * vuelven a dibujar al cambiar el tamaño), con los datos recortados al área del gráfico y sin textos encima
 * de otros. Los cálculos están en modelo-pagina.js (la misma lógica que la receta recomendada). */
const $ = s => document.querySelector(s);
const CAFES = [...new Set(DATA.map(s => s.c))].sort((a, b) => DATA.filter(s => s.c === b).length - DATA.filter(s => s.c === a).length);
const colCafe = c => CAFE_COLOR[CAFES.indexOf(c) % CAFE_COLOR.length];
const minus = s => String(s).toLowerCase();
const corto = p => p.split(" /")[0];
const tuesteDe = c => ([...DATA].reverse().find(s => s.c === c) || {}).tueste;
const PERFILES = Object.keys(CFG.PERFILES), TUESTES = Object.keys(CFG.TUESTES);
const S = { cafe: null, perfil: PERFILES[0], tueste: TUESTES[0], paso: 1, capas: { teo: true, mia: true, mapa: true, v112: false }, sim: null, chorro: "gota", vRec: "diana", vConf: "pvr" };
function leerHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  S.cafe = CAFES.includes(h.get("cafe")) ? h.get("cafe") : (S.cafe || ([...DATA].reverse()[0] || {}).c || CAFES[0]);
  if (PERFILES.includes(h.get("perfil"))) S.perfil = h.get("perfil");
  S.tueste = TUESTES.includes(h.get("tueste")) ? h.get("tueste") : (tuesteDe(S.cafe) in CFG.TUESTES ? tuesteDe(S.cafe) : S.tueste);
  const p = +h.get("paso"); if (p >= 1 && p <= 7) S.paso = p;
  S.sim = null;
}
leerHash();
let X = null, REC = null, EXP = null, SIG = null, MEJOR = null, CURVA = null;
const PASOS = ["Objetivo", "Tu diana", "Molino y Sage", "¿Y si…?", "Receta de hoy", "Qué cambiar", "Confianza"];
const tipShot = s => `${s.fecha.slice(0, 16)} · molienda ${fmt(s.mol)} · ${fmt(s.d)} g → ${fmt(s.p)} g en ${fmt(s.t, 0)} s (1:${fmt(s.p / s.d, 2)})${s.corte ? " ✂ cortado" : ""}\nGusto ${s.g}/5 · notaste: ${s.notas.join(", ") || "—"} · defecto: ${s.def} · chorro ${s.flujo}`;
const fin = Number.isFinite;
const mg = (v, u = "") => fin(v) ? `± ${fmt(v, 1)}${u}` : "margen: faltan shots";

/* ================= utilidades de dibujo ================= */
const lin = (d0, d1, r0, r1) => v => r0 + (v - d0) / ((d1 - d0) || 1) * (r1 - r0);
function ticks(a, b, n) {
  const span = b - a; if (!(span > 0)) return [a];
  const raw = span / Math.max(2, n), mag = 10 ** Math.floor(Math.log10(raw));
  const st = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => span / k <= n) || 10 * mag;
  const out = []; for (let v = Math.ceil(a / st - 1e-9) * st; v <= b + 1e-9; v += st) out.push(+v.toFixed(6));
  return out;
}
/* dominio que incluye todos los valores, con margen y un ancho mínimo */
function dominio(vals, minSpan, pad = 0.08, lim = [-Infinity, Infinity]) {
  vals = vals.filter(fin); if (!vals.length) vals = [0, minSpan];
  let a = Math.min(...vals), b = Math.max(...vals);
  if (b - a < minSpan) { const c = (a + b) / 2; a = c - minSpan / 2; b = c + minSpan / 2; }
  const p = (b - a) * pad; return [Math.max(lim[0], a - p), Math.min(lim[1], b + p)];
}
const anchoTxt = (t, fs = 11) => String(t).length * fs * 0.56 + 4;
let nClip = 0;
/* dibuja en el hueco #id con su tamaño real */
function lienzo(id, draw) {
  const el = $(id); if (!el) return;
  const W = Math.floor(el.clientWidth), H = Math.floor(el.clientHeight);
  if (W < 60 || H < 40) { el.innerHTML = ""; return; }
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">${draw(W, H)}</svg>`;
}
/* ejes + área recortada. Devuelve escalas y el principio/fin del grupo recortado */
function marco(W, H, xd, yd, { xl = "", yl = "", xf = v => fmt(v, 1), yf = v => fmt(v, 1), P = {} } = {}) {
  P = { l: 44, r: 10, t: 8, b: xl ? 34 : 20, ...P };
  const x0 = P.l, x1 = W - P.r, y0 = P.t, y1 = H - P.b, xs = lin(xd[0], xd[1], x0, x1), ys = lin(yd[0], yd[1], y1, y0);
  const id = "k" + (++nClip);
  let s = `<defs><clipPath id="${id}"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/></clipPath></defs>`;
  for (const v of ticks(xd[0], xd[1], Math.max(2, Math.floor((x1 - x0) / 60)))) s += `<line class="gl" x1="${xs(v)}" x2="${xs(v)}" y1="${y0}" y2="${y1}"/><text class="al" x="${xs(v)}" y="${y1 + 13}" text-anchor="middle">${xf(v)}</text>`;
  for (const v of ticks(yd[0], yd[1], Math.max(2, Math.floor((y1 - y0) / 36)))) s += `<line class="gl" x1="${x0}" x2="${x1}" y1="${ys(v)}" y2="${ys(v)}"/><text class="al" x="${x0 - 5}" y="${ys(v) + 3.5}" text-anchor="end">${yf(v)}</text>`;
  s += `<rect class="fr" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`;
  if (xl) s += `<text class="al" x="${(x0 + x1) / 2}" y="${H - 3}" text-anchor="middle">${xl}</text>`;
  if (yl) s += `<text class="al" transform="translate(10 ${(y0 + y1) / 2}) rotate(-90)" text-anchor="middle">${yl}</text>`;
  return { xs, ys, x0, x1, y0, y1, xd0: xd[0], xd1: xd[1], yd0: yd[0], yd1: yd[1], s, abre: `<g clip-path="url(#${id})">`, cierra: "</g>" };
}
/* etiqueta que no se sale del área: si no cabe a la derecha, va a la izquierda; y dentro en vertical */
function etq(F, x, y, txt, style = "", fs = 11, dx = 8) {
  const w = anchoTxt(txt, fs);
  let anchor = "start", xx = x + dx;
  if (xx + w > F.x1 - 2) { anchor = "end"; xx = x - dx; }
  if (anchor === "end" && xx - w < F.x0 + 2) { anchor = "middle"; xx = Math.min(Math.max(x, F.x0 + w / 2), F.x1 - w / 2); }
  const yy = Math.min(Math.max(y, F.y0 + fs), F.y1 - 3);
  return `<text x="${xx}" y="${yy}" text-anchor="${anchor}" style="font-size:${fs}px;${style}">${txt}</text>`;
}
/* reparte etiquetas en niveles para que no se monten: items [{x, w}] → nivel de cada uno */
function niveles(items, gap = 6) {
  const fins = [], out = new Array(items.length);
  items.map((it, i) => ({ ...it, i })).sort((a, b) => a.x - b.x).forEach(it => {
    let n = fins.findIndex(f => f <= it.x - it.w / 2 - gap); if (n < 0) { n = fins.length; fins.push(-Infinity); }
    fins[n] = it.x + it.w / 2; out[it.i] = n;
  });
  return out;
}
const cruz = (x, y, c, r = 7) => `<path d="M${x - r} ${y}h${2 * r}M${x} ${y - r}v${2 * r}" style="stroke:${c}" stroke-width="2" stroke-linecap="round"/>`;
const rrect = (x0, y0, x1, y1, attrs) => { const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), r = Math.min(14, w / 2, h / 2); return `<rect x="${Math.min(x0, x1)}" y="${Math.min(y0, y1)}" width="${w}" height="${h}" rx="${r}" ${attrs}/>`; };
const SOMBRA = "var(--bg)";

/* ================= selección ================= */
function pintarSel() {
  $("#selCafe").innerHTML = CAFES.map(c => `<option ${c === S.cafe ? "selected" : ""}>${c.replace(/</g, "&lt;")}</option>`).join("");
  $("#selCafe").onchange = e => { S.cafe = e.target.value; if (tuesteDe(S.cafe) in CFG.TUESTES) S.tueste = tuesteDe(S.cafe); S.sim = null; todo(); };
  $("#selPerfil").innerHTML = PERFILES.map(p => `<button class="chip ${p === S.perfil ? "on" : ""}" data-v="${p}" title="${p}" style="--c:${PERFIL_COLOR[p]}"><i></i>${corto(p)}</button>`).join("");
  $("#selPerfil").onclick = e => { const b = e.target.closest("button"); if (b) { S.perfil = b.dataset.v; S.sim = null; todo(); } };
  $("#selTueste").innerHTML = TUESTES.map(t => `<button class="${t === S.tueste ? "on" : ""}" data-v="${t}">${t}</button>`).join("");
  $("#selTueste").onclick = e => { const b = e.target.closest("button"); if (b) { S.tueste = b.dataset.v; S.sim = null; todo(); } };
}
function pintarPasos() {
  const o = X.o, d = X.dm, sim = S.sim ? simActual() : REC, f = clasificarFlujo(qFlujo());
  const val = [`1:${fmt(o.ratio_obj, 2)} · ${fmt(o.t_obj, 0)} s`,
    d.n ? `1:${fmt(d.r, 2)} · ${fmt(d.t, 0)} s` : "0 de 3 buenos",
    `${fmt(X.mt.b, 1)} s/número`,
    `${fmt(sim.t, 0)} s · 1:${fmt(sim.r, 2)}`,
    `${fmt(REC.mol)} · ${fmt(REC.d)} g${REC.corte ? " ✂" : ""}`,
    NOMBRE_FLUJO[f.nivel],
    `${mg(X.et, " s")}`];
  $("#steps").innerHTML = PASOS.map((k, i) => `<button class="stp ${S.paso === i + 1 ? "on" : ""} ${i === 1 && d.activa ? "hielo" : ""} ${i === 4 ? "fin" : ""}" data-p="${i + 1}"><small>${i + 1} · ${k}</small><b>${val[i]}</b></button>`).join("");
  const on = $("#steps .stp.on"); if (on && on.scrollIntoView && matchMedia("(max-width:820px)").matches) on.scrollIntoView({ block: "nearest", inline: "center" });
}
function irA(p) {
  S.paso = Math.max(1, Math.min(7, p));
  document.querySelectorAll(".step").forEach(s => s.classList.toggle("on", +s.dataset.step === S.paso));
  pintarPasos(); pintarPaso();
}
$("#steps").onclick = e => { const b = e.target.closest("[data-p]"); if (b) irA(+b.dataset.p); };
document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) irA(S.paso + +b.dataset.go); });
document.addEventListener("keydown", e => {
  if (e.target.closest("input,select") || !$("#modal").hidden) { if (e.key === "Escape") $("#modal").hidden = true; return; }
  if (e.key === "ArrowRight") irA(S.paso + 1); else if (e.key === "ArrowLeft") irA(S.paso - 1);
});

/* ================= 1 · regla de tueste y perfil ================= */
function pintarRegla() {
  const o = X.o, d = CFG.PERFILES[S.perfil], r = CFG.TUESTES[S.tueste];
  $("#fxObjetivo").innerHTML = `<span class="fx"><small>ratio objetivo</small><b>1:${fmt(o.ratio_obj, 2)}</b></span><span class="op">=</span>
    <span class="fx" style="--c:#c99a5c"><small>centro tueste ${minus(S.tueste)}</small><b>${fmt((r.ratio[0] + r.ratio[1]) / 2, 2)}</b></span><span class="op">${d >= 0 ? "+" : "−"}</span>
    <span class="fx" style="--c:${PERFIL_COLOR[S.perfil]}"><small>${minus(corto(S.perfil))}</small><b>${fmt(Math.abs(d), 1)}</b></span>
    <span class="fx"><small>tiempo objetivo</small><b>${fmt(o.t_obj, 0)} s</b><small>rango ${r.tiempo.join("–")} s</small></span>`;
  const mios = DATA.filter(s => s.c === S.cafe);
  $("#legRegla").innerHTML = `<span><i style="background:#c99a5c"></i>rango del tueste</span><span>✚ objetivo teórico</span>
    <span><i style="background:${colCafe(S.cafe)}"></i>tus shots de ${S.cafe} (${mios.length})</span>${X.dm.n ? `<span style="color:var(--hielo)">┆ tu diana</span>` : ""}`;
  lienzo("#pRegla", (W, H) => {
    const todos = TUESTES.flatMap(t => CFG.TUESTES[t].ratio).concat(mios.map(s => s.p / s.d), X.dm.n ? [X.dm.r] : []);
    const xd = dominio(todos, 1, 0.04, [0.5, 5]);
    const L = 74, R = 52, xs = lin(xd[0], xd[1], L, W - R);
    // etiquetas de perfil del tueste elegido, en niveles
    const items = PERFILES.map(p => ({ p, x: Math.min(Math.max(xs(objetivos(S.tueste, p).ratio_obj), L), W - R), w: anchoTxt(corto(p), p === S.perfil ? 12 : 11) }));
    const lev = niveles(items), nL = Math.max(...lev) + 1;
    const top = 20, abajo = 44, banda = Math.min(28, Math.max(16, (H - top - abajo - nL * 14) / 5));
    const libre = Math.max(0, H - top - abajo - nL * 14 - banda * 3), gap = Math.min(40, libre / 4);
    let y = top + gap, s = "";
    const filas = {};
    for (const t of TUESTES) { if (t === S.tueste) y += nL * 14 + 4; filas[t] = y + banda / 2; y += banda + gap; }
    const yEje = H - 18, yShots = yEje - 16;
    for (const v of ticks(xd[0], xd[1], Math.floor((W - L - R) / 55))) s += `<line class="gl" x1="${xs(v)}" x2="${xs(v)}" y1="${top}" y2="${yEje - 10}"/><text class="al" x="${xs(v)}" y="${yEje + 4}" text-anchor="middle">1:${fmt(v, 1)}</text>`;
    for (const t of TUESTES) {
      const rr = CFG.TUESTES[t].ratio, on = t === S.tueste, yc = filas[t];
      s += `<text x="${L - 8}" y="${yc + 4}" text-anchor="end" style="fill:var(${on ? "--text" : "--faint"});font-weight:${on ? 700 : 400}">${t}</text>`;
      s += `<rect data-t="${t}" x="${xs(rr[0])}" y="${yc - banda / 2}" width="${xs(rr[1]) - xs(rr[0])}" height="${banda}" rx="${banda / 2}" fill="#c99a5c" fill-opacity="${on ? .24 : .08}" stroke="#c99a5c" stroke-opacity="${on ? .75 : .25}" style="cursor:pointer"><title>Tueste ${minus(t)}: 1:${fmt(rr[0], 1)}–1:${fmt(rr[1], 1)} · ${CFG.TUESTES[t].tiempo.join("–")} s</title></rect>`;
      s += `<text class="al" x="${Math.min(xs(rr[1]) + 6, W - R + 4)}" y="${yc + 4}">${CFG.TUESTES[t].tiempo.join("–")} s</text>`;
    }
    const y0 = filas[S.tueste];
    items.forEach((it, i) => {
      const on = it.p === S.perfil, ly = y0 - banda / 2 - 6 - lev[i] * 14, xc = xs(objetivos(S.tueste, it.p).ratio_obj);
      const lx = Math.min(Math.max(it.x, it.w / 2 + 2), W - it.w / 2 - 2);
      s += `<g data-p="${it.p}" style="cursor:pointer"><line x1="${xc}" x2="${xc}" y1="${ly + 3}" y2="${y0 - 5}" stroke="${PERFIL_COLOR[it.p]}" stroke-opacity=".5"/>
        <circle cx="${xc}" cy="${y0}" r="${on ? 6 : 4}" fill="${PERFIL_COLOR[it.p]}" style="stroke:${SOMBRA}" stroke-width="2"/>
        <text x="${lx}" y="${ly}" text-anchor="middle" style="fill:${on ? PERFIL_COLOR[it.p] : "var(--muted)"};font-weight:${on ? 700 : 400};font-size:${on ? 12 : 11}px">${corto(it.p)}</text><title>${it.p}: 1:${fmt(objetivos(S.tueste, it.p).ratio_obj, 2)}</title></g>`;
    });
    s += cruz(xs(o.ratio_obj), y0, "var(--text)", 10);
    for (const sh of mios) { const x = xs(sh.p / sh.d); s += `<line x1="${x}" x2="${x}" y1="${yShots - 6}" y2="${yShots + 6}" stroke="${colCafe(S.cafe)}" stroke-opacity="${sh.g >= 4 ? .95 : .3}" stroke-width="${sh.g >= 4 ? 3 : 2}"><title>${tipShot(sh)}</title></line>`; }
    s += `<text class="al" x="${L - 8}" y="${yShots + 4}" text-anchor="end">tus shots</text>`;
    if (X.dm.n) { const x = xs(X.dm.r); s += `<line x1="${x}" x2="${x}" y1="${top - 4}" y2="${yShots + 8}" style="stroke:var(--hielo)" stroke-width="2" stroke-dasharray="4 4"/>`;
      const t = `tu diana 1:${fmt(X.dm.r, 2)}`, w = anchoTxt(t, 11.5); s += `<text x="${Math.min(Math.max(x, L + w / 2), W - w / 2 - 2)}" y="${top - 7}" text-anchor="middle" style="fill:var(--hielo);font-weight:700;font-size:11.5px">${t}</text>`; }
    return s;
  });
  $("#pRegla").onclick = e => { const g = e.target.closest("[data-p]"), t = e.target.closest("[data-t]"); if (g) { S.perfil = g.dataset.p; S.sim = null; todo(); } else if (t) { S.tueste = t.dataset.t; S.sim = null; todo(); } };
}

/* ================= 2 · diana (con mapa de gusto) ================= */
function dibujarDiana(W, H, { capas, sim = null, marcas = true }) {
  const o = X.o, d = X.dm, mios = DATA.filter(s => s.c === S.cafe);
  const tv = [o.t_min, o.t_max, ...mios.map(s => s.t)], rv = [o.ratio_min, o.ratio_max, ...mios.map(s => s.p / s.d)];
  if (d.n) { tv.push(d.t - d.rt, d.t + d.rt); rv.push(d.r - d.rr, d.r + d.rr); }
  if (marcas) { for (const m of [REC, EXP, MEJOR && { t: MEJOR.t, r: MEJOR.p / MEJOR.d }]) if (m) { tv.push(m.t); rv.push(m.r); } }
  if (sim) { tv.push(sim.t - (X.et || 0), sim.t + (X.et || 0)); rv.push(sim.r); }
  const F = marco(W, H, dominio(tv, 10, 0.07, [0, 90]), dominio(rv, 0.8, 0.08, [0.3, 6]), { xl: "tiempo (s)", yl: "ratio (1:x)", xf: v => fmt(v, 0), P: { l: 46 } });
  const { xs, ys } = F; let s = F.s + F.abre;
  if (capas.mapa) {
    const nx = Math.max(8, Math.round((F.x1 - F.x0) / 16)), ny = Math.max(6, Math.round((F.y1 - F.y0) / 16));
    const tw = (F.x1 - F.x0) / nx, rh = (F.y1 - F.y0) / ny;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const px = F.x0 + (i + .5) * tw, py = F.y0 + (j + .5) * rh;
      const T = F.xd0 + (px - F.x0) / (F.x1 - F.x0) * (F.xd1 - F.xd0), R = F.yd0 + (F.y1 - py) / (F.y1 - F.y0) * (F.yd1 - F.yd0);
      const g = gustoEsperado(DATA, S.cafe, S.perfil, R, T, o).g;
      const c = g >= 3 ? `rgba(126,214,160,${Math.min(.5, (g - 3) / 2 * .55).toFixed(3)})` : `rgba(240,122,104,${Math.min(.3, (3 - g) / 2 * .35).toFixed(3)})`;
      s += `<rect x="${(F.x0 + i * tw).toFixed(1)}" y="${(F.y0 + j * rh).toFixed(1)}" width="${(tw + .6).toFixed(1)}" height="${(rh + .6).toFixed(1)}" fill="${c}"/>`;
    }
  }
  let etiquetas = "";
  if (capas.teo) {
    s += rrect(xs(o.t_min), ys(o.ratio_min), xs(o.t_max), ys(o.ratio_max), `fill="rgba(246,236,225,.03)" style="stroke:var(--muted)" stroke-dasharray="6 5"`) + cruz(xs(o.t_obj), ys(o.ratio_obj), "var(--muted)");
    const tx = Math.min(xs(o.t_max), F.x1) - 6, ty = Math.max(ys(o.ratio_max), F.y0) + 14;
    if (tx - 40 > F.x0 && ty < F.y1) etiquetas += `<text x="${tx}" y="${ty}" text-anchor="end" style="fill:var(--muted)">teórica</text>`;
  }
  if (capas.v112 && X.d12.n) s += `<circle cx="${xs(X.d12.t)}" cy="${ys(X.d12.r)}" r="7" fill="none" style="stroke:var(--hielo)" stroke-opacity=".6" stroke-dasharray="3 3"><title>Dónde quedaba tu diana con el límite fijo de la 1.12</title></circle>`;
  if (capas.mia && d.n) {
    s += `<line x1="${xs(o.t_obj)}" y1="${ys(o.ratio_obj)}" x2="${xs(d.t)}" y2="${ys(d.r)}" style="stroke:var(--hielo)" stroke-opacity=".5" stroke-dasharray="2 5"/>`;
    s += rrect(xs(d.t - d.rt), ys(d.r - d.rr), xs(d.t + d.rt), ys(d.r + d.rr), `style="fill:var(--hielo);stroke:var(--hielo)" fill-opacity=".13" stroke-width="2" ${d.activa ? "" : 'stroke-dasharray="7 5"'}`) + cruz(xs(d.t), ys(d.r), "var(--hielo)");
    etiquetas += etq(F, xs(d.t + d.rt), ys(d.r) + 4, d.activa ? "tu diana" : `tu diana (${d.n}/3)`, "fill:var(--hielo);font-weight:700", 11.5, 6);
  }
  for (const sh of mios) {
    const bueno = esBueno(sh, S.perfil), x = xs(sh.t), y = ys(sh.p / sh.d);
    s += `<circle cx="${x}" cy="${y}" r="${(2.5 + sh.g * 1.1).toFixed(1)}" fill="${bueno ? PERFIL_COLOR[S.perfil] : "none"}" style="stroke:${bueno ? SOMBRA : "var(--muted)"}" stroke-width="${bueno ? 2 : 1.3}" ${sh.corte ? 'stroke-dasharray="2 2"' : ""} opacity="${bueno ? 1 : .75}"><title>${tipShot(sh)}</title></circle>`;
  }
  if (marcas) {
    if (MEJOR) s += `<circle cx="${xs(MEJOR.t)}" cy="${ys(MEJOR.p / MEJOR.d)}" r="${2.5 + MEJOR.g * 1.1 + 4}" fill="none" style="stroke:var(--text)" stroke-width="1.5"><title>Tu mejor shot real de ${minus(S.perfil)}</title></circle>`;
    if (EXP) s += `<text x="${xs(EXP.t)}" y="${ys(EXP.r) + 6}" text-anchor="middle" style="fill:var(--mid);font-size:17px">◆</text>`;
    if (REC) s += `<text x="${xs(REC.t)}" y="${ys(REC.r) + 7}" text-anchor="middle" style="fill:var(--ok);font-size:21px">★</text>`;
  }
  if (sim) {
    const rx = Math.abs(xs(sim.t + (X.et || 0)) - xs(sim.t)), ry = Math.abs(ys(sim.r) - ys(sim.r + (X.ep || 0) / sim.d));
    s += `<ellipse cx="${xs(sim.t)}" cy="${ys(sim.r)}" rx="${rx}" ry="${ry}" style="fill:var(--text);stroke:var(--text)" fill-opacity=".08" stroke-opacity=".55" stroke-dasharray="3 3"/>
      <circle cx="${xs(sim.t)}" cy="${ys(sim.r)}" r="6" style="fill:var(--text);stroke:${SOMBRA}" stroke-width="2"/>`;
    etiquetas += etq(F, xs(sim.t) + rx, ys(sim.r) - 8, "tu simulación", "fill:var(--text);font-weight:700", 11.5, 4);
  }
  return s + F.cierra + etiquetas;
}

function pintarDiana() {
  const nombres = { teo: ["Teórica", "var(--muted)"], mia: ["Mía", "var(--hielo)"], mapa: ["Mapa de gusto", "var(--ok)"], v112: ["Límite 1.12", "var(--hielo)"] };
  $("#capas").innerHTML = Object.entries(nombres).map(([k, [n, c]]) => `<button class="tog ${S.capas[k] ? "on" : ""}" data-k="${k}" style="--c:${c}">${n}</button>`).join("");
  $("#capas").onclick = e => { const b = e.target.closest("button"); if (b) { S.capas[b.dataset.k] = !S.capas[b.dataset.k]; pintarDiana(); } };
  const d = X.dm, o = X.o;
  $("#vtDiana").innerHTML = `Ratio × tiempo de <b>${S.cafe}</b> · ${minus(S.perfil)} · tueste ${minus(S.tueste)}`;
  lienzo("#pDiana", (W, H) => dibujarDiana(W, H, { capas: S.capas }));
  $("#legDiana").innerHTML = `<span><i style="background:${PERFIL_COLOR[S.perfil]}"></i>shot bueno (tamaño = gusto)</span><span><i style="border:1px solid var(--muted)"></i>otros (no mueven la diana)</span>
    <span><i style="background:var(--hielo)"></i>tu diana</span>${S.capas.mapa ? `<span><i style="background:rgba(126,214,160,.55)"></i>nota esperada alta</span><span><i style="background:rgba(240,122,104,.35)"></i>baja</span>` : ""}<span style="color:var(--ok)">★ receta</span><span style="color:var(--mid)">◆ experimento</span><span>◯ mejor real</span>`;
  $("#statsDiana").innerHTML = `<div class="st"><small>Shots buenos</small><b>${d.n}</b><em>${d.evid}</em></div>
    <div class="st"><small>Peso teórica</small><b>${fmt(d.ancla, 1)}</b><em>3/(1+n/2)</em></div>
    <div class="st hielo"><small>Tu diana</small><b>${d.n || d.jer ? `1:${fmt(d.r, 2)}` : "—"}</b><em>${d.n || d.jer ? fmt(d.t, 0) + " s" : ""}</em></div>
    <div class="st"><small>Teórica</small><b>1:${fmt(o.ratio_obj, 2)}</b><em>${fmt(o.t_obj, 0)} s</em></div>`;
  const escJ = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const notasJer = (d.notas || []).map(x => `<div class="aviso">${escJ(x)}</div>`).join("");   // v1.15
  $("#avisoDiana").innerHTML = notasJer + (d.jer && !d.n ? `<div class="aviso">Aún no hay shots buenos de <b>${minus(S.perfil)}</b> con ${S.cafe}: la receta apunta al centro de este café más el desplazamiento del perfil.</div>`
    : !d.n ? `<div class="aviso">Aún no hay shots buenos de <b>${minus(S.perfil)}</b> con ${S.cafe}: manda la teórica.</div>`
    : d.lejos ? `<div class="aviso">Tu diana está <b>lejos de la teórica</b> (1:${fmt(d.r, 2)} frente a 1:${fmt(o.ratio_obj, 2)}): es tu gusto y la app lo respeta. ${d.activa ? "La receta apunta a tu diana; el experimento puede dar un paso hacia la teórica sin perder el perfil." : `Con ${3 - d.n} ${3 - d.n === 1 ? "shot bueno más" : "shots buenos más"} la receta empezará a usarla.`}</div>`
    : `<div class="aviso">${d.activa ? "Con 3 o más shots buenos, <b>la receta apunta a tu diana</b>." : `Con ${3 - d.n} ${3 - d.n === 1 ? "shot bueno más" : "shots buenos más"} la receta empezará a apuntar a tu diana.`}</div>`);
}

/* ================= 3 · molino y Sage ================= */
function pintarLlegar() {
  const mt = X.mt, mp = X.mp, baseC = c => (mt.cuenta[c] ? mt.bases[c] : mt.media);
  $("#fxTiempo").innerHTML = `<span class="fx" style="--c:${colCafe(S.cafe)}" title="Lo que tarda este café a molienda 10 y 18 g."><small>base de ${S.cafe}</small><b>${fmt(baseC(S.cafe) + mt.b * 10 + mt.c * 18, 1)} s</b></span><span class="op">+</span>
    <span class="fx" style="--c:var(--accent-2)" title="Compartido por todos los cafés: es tu molino."><small>por número</small><b>${fmt(mt.b, 2)} s</b></span><span class="op">+</span>
    <span class="fx" style="--c:#d9a066"><small>por gramo</small><b>+${fmt(mt.c, 2)} s</b></span>
    <span class="fx" style="--c:var(--ok)"><small>margen</small><b>${mg(X.et, " s")}</b></span>`;
  $("#txtMolino").innerHTML = `Rectas <b>paralelas</b>: el molino es el mismo para todos los cafés; cambia la altura (la base de cada café). Con pocos shots, la pendiente parte de un valor típico (−1,5 s por número) y se va ajustando a la tuya.`;
  $("#fxPeso").innerHTML = `<span class="fx" style="--c:${colCafe(S.cafe)}"><small>agua del botón</small><b>${fmt(mp.cuenta[S.cafe] ? mp.agua[S.cafe] : mp.media, 0)} g</b></span><span class="op">−</span>
    <span class="fx" style="--c:#d9a066"><small>retenido por g</small><b>${fmt(CFG.RET, 1)} g</b></span><span class="op">−</span>
    <span class="fx" style="--c:var(--accent-2)"><small>por segundo</small><b>${fmt(mp.e, 2)} g</b></span>
    <span class="fx" style="--c:var(--ok)"><small>margen</small><b>${mg(X.ep, " g")}</b></span>`;
  $("#txtSage").innerHTML = `La Sage para por agua, no por peso: <b>cada segundo más deja ≈ ${fmt(mp.e, 1)} g menos</b> en la taza. Y con más dosis se queda más líquido en el café: <b>subir la dosis baja el ratio</b>.`;
  const libres = DATA.filter(x => !x.corte);
  lienzo("#pMolino", (W, H) => {
    const mols = libres.map(molEf).concat(REC ? [REC.mol] : []), xd = dominio(mols, 3, 0.1);
    const lineas = CAFES.flatMap(c => [baseC(c) + mt.b * xd[0] + mt.c * 18, baseC(c) + mt.b * xd[1] + mt.c * 18]);
    const yd = dominio(libres.map(s => s.t).concat([X.o.t_min, X.o.t_max], lineas.filter(v => v > 0 && v < 80)), 10, 0.08, [0, 90]);
    const F = marco(W, H, xd, yd, { xl: CFG.ALTO_GRUESO ? "molienda (más alto = más grueso)" : "molienda (más alto = más fino)", yl: "tiempo (s)", yf: v => fmt(v, 0) });
    const { xs, ys } = F; let s = F.s + F.abre;
    s += `<rect x="${F.x0}" y="${ys(X.o.t_max)}" width="${F.x1 - F.x0}" height="${ys(X.o.t_min) - ys(X.o.t_max)}" style="fill:var(--text)" fill-opacity=".05"/>`;
    const em = X.et || 0;
    for (const c of [...CAFES.filter(c => c !== S.cafe), S.cafe]) {
      const on = c === S.cafe, f = g => baseC(c) + mt.b * g + mt.c * 18, col = colCafe(c);
      if (on) s += `<path d="M${xs(xd[0])} ${ys(f(xd[0]) + em)}L${xs(xd[1])} ${ys(f(xd[1]) + em)}L${xs(xd[1])} ${ys(f(xd[1]) - em)}L${xs(xd[0])} ${ys(f(xd[0]) - em)}Z" fill="${col}" fill-opacity=".13"/>`;
      s += `<line x1="${xs(xd[0])}" y1="${ys(f(xd[0]))}" x2="${xs(xd[1])}" y2="${ys(f(xd[1]))}" stroke="${col}" stroke-width="${on ? 2.6 : 1.2}" stroke-opacity="${on ? 1 : .4}"/>`;
      for (const sh of libres.filter(x => x.c === c)) s += `<circle cx="${xs(molEf(sh))}" cy="${ys(sh.t)}" r="${(2 + sh.g * .9).toFixed(1)}" fill="${col}" fill-opacity="${on ? .95 : .3}" style="stroke:${SOMBRA}" stroke-width="1.3"><title>${tipShot(sh)}</title></circle>`;
    }
    return s + F.cierra + etq(F, F.x1, ys(X.o.t_max) + 12, "tiempo objetivo", "fill:var(--faint)", 10.5, -4);
  });
  lienzo("#pSage", (W, H) => {
    const xd = dominio(libres.map(s => s.t).concat([X.o.t_min, X.o.t_max]), 10, 0.08, [0, 90]);
    const lineas = CAFES.flatMap(c => { const a = (mp.cuenta[c] ? mp.agua[c] : mp.media) - CFG.RET * 18; return [a - mp.e * xd[0], a - mp.e * xd[1]]; });
    const yd = dominio(libres.map(s => s.p).concat(lineas.filter(v => v > 0 && v < 90)), 10, 0.08, [0, 100]);
    const F = marco(W, H, xd, yd, { xl: "tiempo (s)", yl: "líquido (g)", xf: v => fmt(v, 0), yf: v => fmt(v, 0) });
    const { xs, ys } = F; let s = F.s + F.abre;
    for (const c of [...CAFES.filter(c => c !== S.cafe), S.cafe]) {
      const on = c === S.cafe, a = (mp.cuenta[c] ? mp.agua[c] : mp.media) - CFG.RET * 18, f = t => a - mp.e * t, col = colCafe(c), ep = X.ep || 0;
      if (on) s += `<path d="M${xs(xd[0])} ${ys(f(xd[0]) + ep)}L${xs(xd[1])} ${ys(f(xd[1]) + ep)}L${xs(xd[1])} ${ys(f(xd[1]) - ep)}L${xs(xd[0])} ${ys(f(xd[0]) - ep)}Z" fill="${col}" fill-opacity=".13"/>`;
      s += `<line x1="${xs(xd[0])}" y1="${ys(f(xd[0]))}" x2="${xs(xd[1])}" y2="${ys(f(xd[1]))}" stroke="${col}" stroke-width="${on ? 2.6 : 1.2}" stroke-opacity="${on ? 1 : .4}"/>`;
      for (const sh of libres.filter(x => x.c === c)) s += `<circle cx="${xs(sh.t)}" cy="${ys(sh.p)}" r="${(2 + sh.g * .9).toFixed(1)}" fill="${col}" fill-opacity="${on ? .95 : .3}" style="stroke:${SOMBRA}" stroke-width="1.3"><title>${tipShot(sh)}</title></circle>`;
    }
    return s + F.cierra;
  });
  $("#legMolino").innerHTML = CAFES.map(c => `<span><i style="background:${colCafe(c)}"></i>${c} (${X.mt.cuenta[c] || 0})</span>`).join("") + `<span>banda = margen · franja gris = tiempo objetivo · los cortados no cuentan</span>`;
}

/* ================= 4 · simulador ================= */
function simActual() {
  const m = S.sim; X.mctx.edad = edadActiva() ? m.edad : null;   // v1.19
  try { return simular(X, m.mol, m.d, m.corte, m.corte ? m.corteG / m.d : null); } finally { delete X.mctx.edad; }
}
/* v1.19 · ¿Ya sabe el modelo cuánto cambia este café al envejecer? */
const edadActiva = () => !!(X.m.k_edad && (X.m.edad_cafes || []).includes(S.cafe) && X.m.edad_media && X.m.edad_media[S.cafe] != null);
function iniciarSim() {
  if (S.sim) return;
  const mols = DATA.map(s => s.mol).concat([REC.mol]);
  const ult = X.m.edad_ult && X.m.edad_ult[S.cafe];
  S.sim = { mol: REC.mol, d: REC.d, corte: REC.corte, corteG: Math.round(REC.p), edad: ult ?? 20 };
  Object.assign($("#sMol"), { min: Math.floor(Math.min(...mols)) - 3, max: Math.ceil(Math.max(...mols)) + 3, step: CFG.PASO });
  Object.assign($("#sDos"), { min: CFG.CESTA[0], max: CFG.CESTA[1], step: CFG.PASO_DOSIS });
  $("#ctlCorte").hidden = !CFG.CORTAR;
}
function pintarSim() {
  iniciarSim();
  const m = S.sim;
  $("#sMol").value = m.mol; $("#sDos").value = m.d; $("#sCorte").checked = m.corte; $("#sCorteG").value = m.corteG; $("#sCorteG").disabled = !m.corte;
  $("#vMol").textContent = fmt(m.mol); $("#vDos").textContent = fmt(m.d) + " g"; $("#vCorte").textContent = m.corte ? `≈ ${m.corteG} g` : "para sola";
  $("#cargaExp").hidden = !EXP; $("#cargaReal").hidden = !MEJOR;
  // v1.19: días desde el tueste (solo si el modelo ya lo ha aprendido con este café)
  const act = edadActiva();
  $("#sEdad").value = m.edad; $("#sEdad").disabled = !act;
  $("#ctlEdad").classList.toggle("off", !act);
  $("#vEdad").textContent = act ? `día ${m.edad}` : "aún sin efecto";
  $("#hEdad").textContent = act
    ? `${fmt(Math.abs(X.m.k_edad), 2)} s ${X.m.k_edad < 0 ? "menos" : "más"} por cada día (aprendido con tus cafés de dos paquetes o más). Desde el día ${ModeloCalc.MODELO.EDAD_MAX}, igual.`
    : `Se activa cuando un café tenga shots con ${ModeloCalc.MODELO.EDAD_RANGO_MIN} días o más de diferencia desde el tueste (p. ej. un paquete nuevo del mismo café).`;
  const x = simActual(), mt = X.mt, est = Math.max(0, Math.min(5, Math.round(x.g)));
  $("#statsSim").innerHTML = `<div class="st"><small>Tiempo</small><b>${fmt(x.t, 0)} s</b><em>${mg(X.et, "")}</em></div>
    <div class="st"><small>Líquido</small><b>${fmt(x.p, 0)} g</b><em>${mg(X.ep, "")}</em></div>
    <div class="st"><small>Ratio</small><b>1:${fmt(x.r, 2)}</b></div>
    <div class="st ok"><small>Nota · ${minus(corto(S.perfil))}</small><b>${fmt(x.g, 1)}</b><em>${"★".repeat(est)}${"☆".repeat(5 - est)}</em></div>`;
  lienzo("#pSim", (W, H) => dibujarDiana(W, H, { capas: { teo: true, mia: true, mapa: true }, sim: x }));
  // piezas del tiempo
  const base = (mt.cuenta[S.cafe] ? mt.bases[S.cafe] : mt.media) + mt.b * 10 + mt.c * 18;
  const piezas = [[`base ${S.cafe} (10 · 18 g)`, base, colCafe(S.cafe)], [`molienda ${fmt(m.mol)}`, mt.b * (m.mol - 10), "var(--accent-2)"], [`dosis ${fmt(m.d)} g`, mt.c * (m.d - 18), "#d9a066"]];
  const fe = act ? ModeloCalc.efectoEdad(X.m, S.cafe, m.edad) : 0;
  if (Math.abs(fe) > 0.05) piezas.push([`frescura (día ${m.edad})`, fe, "#9fbf8f"]);
  if (x.corte && fin(x.tNat)) piezas.push([`corte a ≈ ${m.corteG} g`, x.t - x.tNat, "#c9a2ff"]);
  $("#pCascada").style.height = (piezas.length + 1) * 19 + 6 + "px";
  lienzo("#pCascada", (W, H) => {
    const rowH = (H - 6) / (piezas.length + 1), lw = Math.min(W * .38, Math.max(...piezas.map(p => anchoTxt(p[0], 11))) + 6);
    let acc = 0, mx = base; const sums = []; piezas.forEach(([, v], i) => { acc = i ? acc + v : v; sums.push(acc); mx = Math.max(mx, acc); });
    const xs = lin(0, Math.max(mx, x.t + (X.et || 0)) * 1.05, lw + 4, W - 46);
    const cabe = k => anchoTxt(k, 11) <= lw - 2 ? k : k.slice(0, Math.max(3, Math.floor((lw - 8) / (11 * .56)) - 1)) + "…";
    piezas.forEach(p => { p[0] = cabe(p[0]); });
    let s = ""; acc = 0;
    piezas.forEach(([k, v, c], i) => {
      const y = 3 + i * rowH, a = i ? acc : 0, b = i ? acc + v : v;
      s += `<text x="${lw}" y="${y + rowH * .7}" text-anchor="end">${k}</text><rect x="${xs(Math.min(a, b))}" y="${y + rowH * .18}" width="${Math.max(2, Math.abs(xs(b) - xs(a)))}" height="${rowH * .64}" rx="4" style="fill:${c}"/>
        <text x="${xs(Math.max(a, b)) + 5}" y="${y + rowH * .7}" style="fill:var(--text)">${i ? (v >= 0 ? "+" : "−") + fmt(Math.abs(v), 1) : fmt(v, 1)} s</text>`;
      acc = b;
    });
    const y = 3 + piezas.length * rowH, e = X.et || 0;
    s += `<text x="${lw}" y="${y + rowH * .7}" text-anchor="end" class="tx">tiempo previsto</text><rect x="${xs(0)}" y="${y + rowH * .18}" width="${Math.max(2, xs(x.t) - xs(0))}" height="${rowH * .64}" rx="4" style="fill:var(--ok)"/>
      <rect x="${xs(Math.max(0, x.t - e))}" y="${y + 1}" width="${xs(x.t + e) - xs(Math.max(0, x.t - e))}" height="${rowH - 2}" rx="5" fill="none" style="stroke:var(--text)" stroke-dasharray="3 3"/>
      <text x="${Math.min(xs(x.t + e) + 5, W - 40)}" y="${y + rowH * .7}" style="fill:var(--ok);font-weight:700">${fmt(x.t, 0)} s</text>`;
    return s;
  });
}
function enlazarSim() {
  const set = (k, v) => { S.sim[k] = v; pintarSim(); pintarPasos(); };
  $("#sMol").oninput = e => set("mol", +e.target.value);
  $("#sDos").oninput = e => set("d", +e.target.value);
  $("#sCorte").onchange = e => set("corte", e.target.checked);
  $("#sCorteG").oninput = e => set("corteG", +e.target.value);
  $("#sEdad").oninput = e => set("edad", +e.target.value);   // v1.19
  const cargar = r => { if (r) { Object.assign(S.sim, r); pintarSim(); pintarPasos(); } };
  $("#cargaRec").onclick = () => cargar({ mol: REC.mol, d: REC.d, corte: REC.corte, corteG: Math.round(REC.p) });
  $("#cargaExp").onclick = () => EXP && cargar({ mol: EXP.mol, d: EXP.d, corte: EXP.corte, corteG: Math.round(EXP.p) });
  $("#cargaReal").onclick = () => MEJOR && cargar({ mol: MEJOR.mol, d: MEJOR.d, corte: MEJOR.corte, corteG: Math.round(MEJOR.p) });
}

/* ================= 5 · receta y experimento ================= */
function pintarReceta() {
  const r = REC, e = EXP, d = X.dm;
  $("#recMain").innerHTML = `<div class="rec main"><div><span class="badge ok">★ ${X.listo ? "Predicción" : "Estimación"}</span><span class="badge h">apunta a ${r.tgt.fuente}</span></div>
    <div class="big-rec">Molienda <span>${fmt(r.mol)}</span> · <span>${fmt(r.d)} g</span>${r.corte ? ` · <span>✂ ${fmt(r.p, 0)} g</span>` : ""}</div>
    <div class="row"><span>${fmt(r.t, 0)} s ${mg(X.et, "")} · ${fmt(r.p, 0)} g ${mg(X.ep, "")} · 1:${fmt(r.r, 2)}</span><b style="color:var(--ok)">nota ≈ ${fmt(r.g, 1)}</b></div>
    <p>Objetivo 1:${fmt(r.tgt.r, 2)} en ${fmt(r.tgt.t, 0)} s. Es lo que el modelo predice más cerca, sin alejarse de ${fmt(CFG.HABITUAL)} g ni de tu última molienda.</p>
    <div class="btns"><button class="btn ghost" data-sim="rec">Probar en ¿Y si…?</button></div></div>`;
  const sg = SIG;   // v1.17
  const cajaSig = !sg ? "" : `<div class="rec"><div><span class="badge ok">→ Siguiente shot · recomendado</span>${sg.igual ? "" : `<span class="badge h">un solo cambio</span>`}</div>
    <div class="big-rec" style="font-size:1rem">${sg.igual ? "Haz la predicción de arriba" : sg.txt}</div>
    ${sg.igual ? "" : `<div class="row"><span>${fmt(sg.mol)} · ${fmt(sg.d)} g · ${fmt(sg.t, 0)} s · ${fmt(sg.p, 0)} g · 1:${fmt(sg.r, 2)}</span><b style="color:var(--ok)">nota ≈ ${fmt(sg.g, 1)}</b></div>`}
    <p>Desde tu último shot, cambiar <b>una sola cosa</b> (o hacer la predicción): la opción con mejor nota esperada si el tiempo sale ± ${fmt(sg.sd, 1)} s.
      ${sg.igual ? "Ninguna mejora a la predicción en 0,1 o más." : `La predicción: ${fmt(sg.gSeg, 1)}.`}
      En el laboratorio con el catador virtual (datos simulados) subió la nota media de los primeros shots de un café nuevo.</p>
    ${sg.igual ? "" : `<div class="btns"><button class="btn ghost" data-sim="sig">Probar en ¿Y si…?</button></div>`}</div>`;
  $("#recExp").innerHTML = cajaSig + (e ? `<div class="rec exp"><div><span class="badge mid">◆ Experimento · opcional</span>${e.tipo === "hacia" ? `<span class="badge h">hacia la teórica</span>` : ""}</div>
    <div class="big-rec" style="font-size:1rem">${e.txt}</div>
    <div class="row"><span>${fmt(e.t, 0)} s · ${fmt(e.p, 0)} g · 1:${fmt(e.r, 2)}</span><b style="color:var(--mid)">nota ≈ ${fmt(e.g, 1)} ± ${fmt(e.gu, 1)}</b></div>
    <p>${e.tipo === "hacia" ? `Tu diana (1:${fmt(d.r, 2)}) está lejos de la teórica: este paso <b>acerca el ratio sin dejar tu perfil</b>. Si sigue gustándote, la diana aprende que también te gusta ahí.`
      : `Un cambio pequeño donde el modelo tiene <b>más dudas</b>. Si sale mejor, tu diana irá hacia ahí; si sale peor, aprende que por ahí no.`}</p>
    <div class="btns"><button class="btn ghost" data-sim="exp">Probar en ¿Y si…?</button></div></div>` : "");
  $("#recReal").innerHTML = MEJOR ? `<div class="rec"><div><span class="badge">◯ Tu mejor real · ${MEJOR.g}/5</span></div>
    <div class="row"><span><b style="color:var(--text)">${fmt(MEJOR.mol)} · ${fmt(MEJOR.d)} g → ${fmt(MEJOR.p, 0)} g en ${fmt(MEJOR.t, 0)} s</b></span><span>${MEJOR.fecha.slice(0, 10)}</span></div>
    ${Math.abs(MEJOR.t - r.t) < (X.et || 0) && Math.abs(MEJOR.p - r.p) < (X.ep || 0) ? `<p>La diferencia con la receta es menor que el margen: <b>repite tu receta</b>.</p>` : ""}</div>`
    : `<p class="hint">Aún no hay ningún shot bueno de ${minus(S.perfil)} con ${S.cafe}.</p>`;
  document.querySelectorAll("[data-sim]").forEach(b => b.onclick = () => { const z = b.dataset.sim === "exp" ? EXP : b.dataset.sim === "sig" ? SIG : REC; Object.assign(S.sim, { mol: z.mol, d: z.d, corte: z.corte, corteG: Math.round(z.p) }); irA(4); });
  // v1.18: dos vistas, la diana o el mapa de recetas
  document.querySelectorAll("#vistaReceta .chip").forEach(b => b.classList.toggle("on", b.dataset.v === S.vRec));
  $("#vistaReceta").onclick = ev => { const b = ev.target.closest("button"); if (b) { S.vRec = b.dataset.v; pintarReceta(); } };
  if (S.vRec === "mapa") { pintarMapa(); return; }
  $("#vtReceta").innerHTML = `La app prueba moliendas (tu última ± 3 pasos) y dosis de la cesta, y elige la que el modelo predice <b>más cerca del centro</b> de la diana.`;
  lienzo("#pReceta", (W, H) => dibujarDiana(W, H, { capas: { teo: true, mia: true, mapa: false } }));
  $("#legReceta").innerHTML = `<span style="color:var(--ok)">★ receta de hoy</span><span style="color:var(--mid)">◆ experimento</span><span>◯ tu mejor real</span><span><i style="background:var(--hielo)"></i>tu diana</span><span><i style="background:${PERFIL_COLOR[S.perfil]}"></i>shots buenos</span>`;
}

/* v1.18 · Mapa de recetas: cada casilla = molienda × dosis (sin cortar), color = nota esperada contando
   con el margen del tiempo. Tachadas: el modelo las predice fuera de 18–42 s. Con borde: un solo cambio
   desde tu último shot (misma molienda o misma dosis). */
const colorNota = g => { const k = Math.max(0, Math.min(1, (g - 1) / 3.5)); return `hsl(${Math.round(8 + k * 132)} 62% ${Math.round(46 + 6 * k)}%)`; };
function pintarMapa() {
  const celdas = mapaRecetas(X);
  $("#vtReceta").innerHTML = `Nota esperada de cada receta <b>sin cortar</b>, contando con que el tiempo puede salir ± margen. Verde = mejor; tachada = fuera de 18–42 s; borde = un solo cambio desde tu último shot.`;
  if (!celdas.length) {
    $("#pReceta").innerHTML = `<p class="ex" style="padding:10px">Aparecerá cuando el modelo esté listo (${ModeloCalc.MODELO.MIN_SHOTS} shots que pararon solos, con 2 moliendas distintas).</p>`;
    $("#legReceta").innerHTML = ""; return;
  }
  const dosis = [...new Set(celdas.map(c => c.dosis))].sort((a, b) => a - b), mols = [...new Set(celdas.map(c => c.molienda))].sort((a, b) => a - b);
  const u = X.ultimo, sg = SIG && !SIG.igual ? SIG : null;
  lienzo("#pReceta", (W, H) => {
    const P = { l: 46, r: 8, t: 6, b: 32 }, cw = (W - P.l - P.r) / dosis.length, ch = (H - P.t - P.b) / mols.length;
    const cx = d => P.l + (dosis.indexOf(d) + .5) * cw, cy = g => P.t + (mols.length - 1 - mols.indexOf(g) + .5) * ch;   // más alto = arriba
    let s = `<defs><pattern id="rayas" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" style="stroke:var(--bg)" stroke-width="2.4"/></pattern></defs>`;
    for (const c of celdas) {
      const x = cx(c.dosis) - cw / 2, y = cy(c.molienda) - ch / 2;
      s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${ch - 2}" rx="4" style="fill:${colorNota(c.gusto)}" fill-opacity="${c.seguro ? .85 : .35}"><title>Molienda ${fmt(c.molienda)} · ${fmt(c.dosis)} g → ~${fmt(c.tiempo, 0)} s · 1:${fmt(c.ratio, 2)}\nNota esperada ${fmt(c.gusto, 1)} ± ${fmt(c.gusto_u, 1)}${c.seguro ? "" : "\nFuera de 18–42 s: no se propone"}</title></rect>`;
      if (!c.seguro) s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${ch - 2}" rx="4" fill="url(#rayas)" pointer-events="none"/>`;
      if (c.unCambio) s += `<rect x="${x + 2}" y="${y + 2}" width="${cw - 4}" height="${ch - 4}" rx="3" fill="none" style="stroke:var(--text)" stroke-opacity=".55" stroke-width="1.2" pointer-events="none"/>`;
      if (cw > 34 && ch > 22) s += `<text x="${x + cw / 2}" y="${y + ch / 2 + 4}" text-anchor="middle" style="font-size:${Math.min(12, ch / 2.4)}px;fill:#10161c;font-weight:700" pointer-events="none">${fmt(c.gusto, 1)}</text>`;
    }
    for (const d of dosis) if (dosis.length <= 8 || Math.round(d) === d) s += `<text class="al" x="${cx(d)}" y="${H - P.b + 13}" text-anchor="middle">${fmt(d)}</text>`;
    for (const g of mols) s += `<text class="al" x="${P.l - 6}" y="${cy(g) + 3.5}" text-anchor="end">${fmt(g)}</text>`;
    s += `<text class="al" x="${(P.l + W - P.r) / 2}" y="${H - 3}" text-anchor="middle">dosis (g)</text>`;
    s += `<text class="al" transform="translate(10 ${(P.t + H - P.b) / 2}) rotate(-90)" text-anchor="middle">molienda (${CFG.ALTO_GRUESO ? "↑ más grueso" : "↑ más fino"})</text>`;
    const marca = (d, g, txt, st, dy = 0) => dosis.includes(d) && mols.includes(g)
      ? `<text x="${cx(d)}" y="${cy(g) + dy}" text-anchor="middle" style="font-size:17px;${st}" pointer-events="none">${txt}</text>` : "";
    if (u) s += marca(u.d, u.mol, "●", "fill:var(--text)", -ch / 4 + 6);
    if (REC && !REC.corte) s += marca(REC.d, REC.mol, "★", "fill:#fff;stroke:#10161c;stroke-width:.8", ch / 4 + 4);
    if (sg && !sg.corte) s += marca(sg.d, sg.mol, "◆", "fill:#fff;stroke:#10161c;stroke-width:.8", ch / 4 + 4);
    return s;
  });
  $("#legReceta").innerHTML = `<span>● tu último shot</span><span>★ predicción${REC && REC.corte ? " (con corte: no sale en el mapa)" : ""}</span>${sg ? `<span>◆ siguiente shot${sg.corte ? " (con corte: no sale en el mapa)" : ""}</span>` : ""}<span><i style="background:${colorNota(1.5)}"></i>nota baja</span><span><i style="background:${colorNota(4.3)}"></i>alta</span>`;
}

/* ================= 6 · qué cambiar ================= */
const NOMBRE_FLUJO = { ahogado: "Ahogado", lento: "Lento", normal: "Normal", rapido: "Rápido", muy_rapido: "Muy rápido", irregular: "Irregular", sin_datos: "Sin observar" };
function qFlujo() { return { chorro: S.chorro, gotas: +$("#fGotas").value, tiempo: +$("#fT").value, peso: +$("#fP").value, dosis: +$("#fD").value }; }
function pintarDecision() {
  const op = { gota: "Gota a gota", fino: "Fino", normal: "Normal", rapido: "Rápido", irregular: "Irregular" };
  $("#fChorro").innerHTML = Object.entries(op).map(([k, n]) => `<button class="chip ${S.chorro === k ? "on" : ""}" data-v="${k}">${n}</button>`).join("");
  $("#fChorro").onclick = e => { const b = e.target.closest("button"); if (b) { S.chorro = b.dataset.v; pintarDecision(); pintarPasos(); } };
  const q = qFlujo(), r = clasificarFlujo(q);
  $("#vGotas").textContent = q.gotas ? q.gotas + " s" : `sin medir (${CFG.GOTAS_DEF} s)`; $("#vFt").textContent = q.tiempo + " s"; $("#vFp").textContent = q.peso + " g"; $("#vFd").textContent = fmt(q.dosis) + " g";
  $("#tdCesta").textContent = `${fmt(CFG.CESTA[0])}–${fmt(CFG.CESTA[1])} g · ideal ${fmt(CFG.HABITUAL)} g`;
  $("#fPts").innerHTML = r.filas.map(([k, v]) => `<span>${k} <b>${v > 0 ? "+" : ""}${v}</b></span>`).join("") || `<span>sin puntos</span>`;
  $("#fRes").innerHTML = `<b>${NOMBRE_FLUJO[r.nivel]}${r.filas.length ? ` (${r.puntos > 0 ? "+" : ""}${r.puntos})` : ""}.</b> ${r.accion}`;
  lienzo("#pFlujo", (W, H) => {
    const xs = lin(-6, 6, 10, W - 10), y = 26, zonas = [[-6, -3.5, "muy rápido", "var(--hielo)"], [-3.5, -1.5, "rápido", "var(--hielo)"], [-1.5, 1.5, "normal", "var(--ok)"], [1.5, 3.5, "lento", "var(--bad)"], [3.5, 6, "ahogado", "var(--bad)"]];
    let s = "";
    zonas.forEach(([a, b, n, c], i) => { s += `<rect x="${xs(a) + 1}" y="${y - 8}" width="${xs(b) - xs(a) - 2}" height="16" rx="5" style="fill:${c}" fill-opacity="${[.45, .22, .22, .22, .45][i]}"/><text class="al" x="${(xs(a) + xs(b)) / 2}" y="${y + 22}" text-anchor="middle">${n}</text>`; });
    for (const v of [-4, -2, 0, 2, 4]) s += `<text class="al" x="${xs(v)}" y="${y - 12}" text-anchor="middle">${v > 0 ? "+" : ""}${v}</text>`;
    if (r.filas.length) { const p = Math.max(-5.6, Math.min(5.6, r.puntos)); s += `<path d="M${xs(p)} ${y + 9}l-6 9h12z" style="fill:var(--text)"/><circle cx="${xs(p)}" cy="${y}" r="6" style="fill:var(--text);stroke:${SOMBRA}" stroke-width="2"/>`; }
    return s;
  });
}
function pintarTrans() {
  const de = +$("#tDe").value, a = +$("#tA").value;
  $("#vDe").textContent = fmt(de); $("#vA").textContent = fmt(a);
  const ef = de + CFG.TRANSICION * (a - de), viene = (de > a) === CFG.ALTO_GRUESO ? "de más grueso" : "de más fino";
  $("#resTrans").innerHTML = de === a ? "Misma molienda: no hay transición." : `Vienes ${viene}: este primer shot se trata como <b>${fmt(ef)}</b> y pesa la mitad al aprender. En Dial-in, «Vienes de» se rellena con el último shot del molino (de cualquier café) y lo puedes cambiar.`;
  lienzo("#pTrans", (W, H) => {
    const lo = Math.min(de, a) - 1, hi = Math.max(de, a) + 1, xs = lin(lo, hi, 16, W - 16), y = 30;
    let s = `<line x1="${xs(lo)}" x2="${xs(hi)}" y1="${y}" y2="${y}" style="stroke:var(--line-2)" stroke-width="2"/>`;
    for (const v of ticks(lo, hi, Math.floor(W / 40))) s += `<line x1="${xs(v)}" x2="${xs(v)}" y1="${y - 3}" y2="${y + 3}" style="stroke:var(--faint)"/>`;
    if (de !== a) s += `<path d="M${xs(de)} ${y}L${xs(a)} ${y}" style="stroke:var(--accent)" stroke-width="3" stroke-opacity=".5"/>`;
    s += `<circle cx="${xs(de)}" cy="${y}" r="6" fill="none" style="stroke:var(--muted)" stroke-width="2"/><circle cx="${xs(a)}" cy="${y}" r="6" style="fill:var(--accent)"/>`;
    s += `<text class="al" x="${xs(de)}" y="${y + 22}" text-anchor="middle">vienes ${fmt(de)}</text><text class="al" x="${xs(a)}" y="${y + 22}" text-anchor="${de === a ? "middle" : (a > de ? "start" : "end")}" dx="${de === a ? 0 : (a > de ? -6 : 6)}">${de === a ? "" : "pones " + fmt(a)}</text>`;
    if (de !== a) s += `<path d="M${xs(ef)} ${y - 7}l-6 -9h12z" style="fill:var(--text)"/><text x="${xs(ef)}" y="${y - 19}" text-anchor="middle" style="fill:var(--text);font-weight:700">cuenta como ${fmt(ef)}</text>`;
    return s;
  });
}

/* ================= 7 · confianza ================= */
function pintarConfianza() {
  const d = X.dm;
  $("#statsConf").innerHTML = `<div class="st ok"><small>Margen tiempo</small><b>${mg(X.et, " s")}</b></div><div class="st ok"><small>Margen líquido</small><b>${mg(X.ep, " g")}</b></div>
    <div class="st"><small>Shots usados</small><b>${X.mt.n}</b><em>de ${DATA.length}</em></div>`;
  const nivel = d.n === 0 ? 0 : d.n <= 2 ? 1 : d.n <= 7 ? 2 : 3;
  $("#evi").innerHTML = ["0 · sin datos", "1–2 · baja", "3–7 · media", "8+ · alta"].map((t, i) => `<span class="${i === nivel ? "on" : ""}">${t}</span>`).join("");
  $("#pesa").innerHTML = `<li><b>El café</b>: su base de tiempo y su agua.</li><li><b>Molienda</b>: ${fmt(Math.abs(X.mt.b), 1)} s por número.</li>
    <li><b>Dosis</b>: ${fmt(X.mt.c, 1)} s por gramo y menos líquido.</li><li><b>Corte</b>: cambia el ratio directamente.</li>
    <li><b>Chorro y gotas</b>: deciden qué shots cuentan.</li><li><b>La cata</b>: mueve la diana y el mapa de gusto.</li>`;
  // v1.18: dos vistas, predicho frente a real (por defecto) o margen
  document.querySelectorAll("#vistaConf .chip").forEach(b => b.classList.toggle("on", b.dataset.v === S.vConf));
  $("#vistaConf").onclick = ev => { const b = ev.target.closest("button"); if (b) { S.vConf = b.dataset.v; pintarConfianza(); } };
  if (S.vConf === "pvr") { pintarPvr(); return; }
  $("#vtConf").textContent = "Margen del tiempo a medida que guardas shots";
  if (!CURVA) CURVA = curvaAprendizaje(DATA, CAFES);
  const c = CURVA;
  if (!c.length) { $("#pCurva").innerHTML = `<p class="ex" style="padding:10px">Aparecerá cuando tengas más de ${ModeloCalc.MODELO.MIN_SHOTS} shots que pararon solos.</p>`; return; }
  lienzo("#pCurva", (W, H) => {
    const F = marco(W, H, [Math.min(6, c[0].k), Math.max(c[c.length - 1].k, 7)], [0, Math.max(4, Math.ceil(Math.max(...c.map(p => p.m)) + .5))], { xl: "shots guardados", yl: "margen (s)", xf: v => fmt(v, 0), yf: v => fmt(v, 0) });
    const { xs, ys } = F, pts = c.map(p => `${xs(p.k).toFixed(1)},${ys(p.m).toFixed(1)}`).join(" ");
    let s = F.s + F.abre + `<polyline points="${xs(c[0].k)},${ys(0)} ${pts} ${xs(c[c.length - 1].k)},${ys(0)}" style="fill:var(--ok)" fill-opacity=".1"/><polyline points="${pts}" fill="none" style="stroke:var(--ok)" stroke-width="2.4"/>`;
    for (const p of c) s += `<circle cx="${xs(p.k)}" cy="${ys(p.m)}" r="3" style="fill:var(--ok)"><title>${p.k} shots: ± ${fmt(p.m, 1)} s</title></circle>`;
    s += F.cierra;
    const salto = c.find((p, i) => i && p.m - c[i - 1].m > 1);
    if (salto) s += etq(F, xs(salto.k), ys(salto.m) - 8, "café nuevo: sube y vuelve a bajar", "fill:var(--text)", 11, 6);
    return s;
  });
}
/* v1.18 · Predicho frente a real: cada shot que paró solo, predicho SOLO con los anteriores. Barra = rango
   del 80 %, raya = lo predicho, punto = lo que salió (verde dentro, rojo fuera). Si el modelo es honesto,
   ~8 de cada 10 puntos caen dentro. */
function pintarPvr() {
  const f = predichoReal();
  if (!f.length) {
    $("#vtConf").textContent = "Predicho y real";
    $("#pCurva").innerHTML = `<p class="ex" style="padding:10px">Aparecerá cuando tengas más de ${ModeloCalc.MODELO.MIN_SHOTS} shots que pararon solos.</p>`; return;
  }
  const dentro = f.filter(p => p.dentro).length, pct = Math.round(100 * dentro / f.length);
  const err = f.reduce((a, p) => a + Math.abs(p.real - p.pred), 0) / f.length;
  $("#vtConf").innerHTML = `Cada shot, predicho <b>antes</b> de verlo: <b>${dentro} de ${f.length}</b> dentro del rango del 80 % (${pct} %) · error medio <b>${fmt(err, 1)} s</b>`;
  lienzo("#pCurva", (W, H) => {
    const ys = f.flatMap(p => [p.lo, p.hi, p.real]);
    const F = marco(W, H, [-0.5, f.length - 0.5], dominio(ys, 8, .06), { xl: "shots que pararon solos (de antiguo a reciente)", yl: "tiempo (s)", xf: () => "", yf: v => fmt(v, 0) });
    const { xs, ys: yy } = F, w = Math.max(2, Math.min(10, (F.x1 - F.x0) / f.length * .45));
    let s = F.s + F.abre;
    f.forEach((p, k) => {
      const x = xs(k), col = p.dentro ? "var(--ok)" : "var(--bad, #f07a68)";
      s += `<rect x="${x - w / 2}" y="${yy(p.hi)}" width="${w}" height="${Math.max(1, yy(p.lo) - yy(p.hi))}" rx="2" style="fill:var(--hielo)" fill-opacity=".28"/>`;
      s += `<line x1="${x - w / 2 - 2}" x2="${x + w / 2 + 2}" y1="${yy(p.pred)}" y2="${yy(p.pred)}" style="stroke:var(--hielo)" stroke-width="1.6"/>`;
      s += `<circle cx="${x}" cy="${yy(p.real)}" r="${Math.min(4, w / 2 + 1)}" style="fill:${col}"><title>${String(p.cafe).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))} · real ${fmt(p.real, 1)} s · predicho ${fmt(p.pred, 1)} s (${fmt(p.lo, 1)}–${fmt(p.hi, 1)})${p.dentro ? "" : " · fuera del rango"}</title></circle>`;
      if (k && f[k - 1].cafe !== p.cafe) s += `<line x1="${x - (xs(1) - xs(0)) / 2}" x2="${x - (xs(1) - xs(0)) / 2}" y1="${F.y0}" y2="${F.y1}" class="gl" stroke-dasharray="3 3"/>`;
    });
    return s + F.cierra;
  });
}
function pintarFormulas() {
  $("#formulas").innerHTML = `<li><b>Objetivo teórico</b>: <code>ratio = centro del tueste + ajuste del perfil</code> (Frutal y Floral +0,2 · Equilibrado 0 · Caramelo −0,1 · Cacao −0,2), dentro del rango del tueste; <code>tiempo = centro del rango</code>.</li>
    <li><b>Tu diana</b>: cada shot bueno en unidades de «medio rango» de la teórica. Peso 5/5 → 1,5; 4/5 → 1; × 0,85 por cada shot bueno posterior. <code>centro = Σ peso·posición / (ancla + Σ peso)</code>, <code>ancla = 3 / (1 + n/2)</code>, límite <code>1,5 + 0,5·n</code> (máx. 4). Tamaño <code>máx(0,45; 1/√(1 + Σ peso/3))</code>. Desde 3 shots buenos manda tu diana.</li>
    <li><b>Diana jerárquica (v1.15)</b>: si el café ya tiene 3 shots buenos (de cualquier perfil), tu diana del perfil no parte de la teórica sino de <code>centro del café + Δ perfil</code>. <code>Δ perfil = (Σ peso·(shot − centro de su café) + 3·Δ teórico) / (3 + Σ peso)</code>, con los shots buenos de ese perfil en los <i>otros</i> cafés (Δ teórico: +0,2 Frutal/Floral, −0,1 Caramelo, −0,2 Cacao). Alcance de la Sage: <code>ratio máx = (máx(peso + 1,5·dosis) − 1,5·dosis mín) / dosis mín</code> con los shots que pararon solos; la diana no pasa de ahí.</li>
    <li><b>Frescura (v1.19)</b>: <code>+ k·(días desde el tueste − media de ese café)</code>, días hasta ${ModeloCalc.MODELO.EDAD_MAX}. k es compartido por tus cafés y solo lo aprenden los que tienen shots con ${ModeloCalc.MODELO.EDAD_RANGO_MIN} días o más de diferencia (dos paquetes); parte de 0 y pesa como ${ModeloCalc.MODELO.EDAD_FUERZA} «shots·día²». Ahora: ${X.m.k_edad ? `${fmt(X.m.k_edad, 2)} s/día` : "sin efecto (ningún café tiene aún esa diferencia)"}. Para la receta se usan los días de tu último shot.</li>
    <li><b>Tiempo</b>: <code>t = base del café ${X.mt.b < 0 ? "−" : "+"} ${fmt(Math.abs(X.mt.b), 2)}·molienda + ${fmt(X.mt.c, 2)}·dosis</code>. Mínimos cuadrados con los últimos ${ModeloCalc.MODELO.MAX_SHOTS} shots que pararon solos (sin cortados, canalizados ni irregulares); recientes pesan más (×0,97 por shot); primer shot tras cambiar sin purgar: molienda intermedia y mitad de peso. Con pocos shots, molienda, dosis y segundos parten de valores típicos (−1,5 s/número, +1 s/g, −0,8 g/s) que pesan como ${ModeloCalc.MODELO.PRIOR_FUERZA} shots.</li>
    <li><b>Líquido</b>: <code>peso = agua del café − ${fmt(CFG.RET, 1)}·dosis − ${fmt(X.mp.e, 2)}·tiempo</code>.</li>
    <li><b>Nota esperada</b>: media de las notas de tus shots de ese café, pesadas por cercanía <code>e^(−distancia²/(2·0,7²))</code>; si no notaste el perfil cuenta su nota − 1 (máx. 3). Lejos de tus shots tiende a 3. Margen <code>1,4/√(cercanía + 0,5)</code>.</li>
    <li><b>Receta</b>: molienda (tu última ± 3 pasos) y dosis (${fmt(CFG.CESTA[0])}–${fmt(CFG.CESTA[1])} g) que minimizan <code>(Δtiempo/medio rango)² + (Δratio/medio rango)² + 0,03·(dosis − ${fmt(CFG.HABITUAL)})² + 0,01·pasos²</code>; si sobra líquido y puedes cortar, corte.</li>
    <li><b>Margen del tiempo (v1.16)</b>: sale de un modelo jerárquico en el que los cafés se parecen entre sí. <code>varianza = σ²·(1 + z·A⁻¹·z) [+ τ² si el café es nuevo]</code>: σ = tu ruido, τ = cuánto difieren tus cafés entre sí. Café con muchos shots ≈ ±1,28·σ; con pocos, algo más; café nuevo, bastante más. Ganó en el laboratorio de modelos (tools/motor).</li>
    <li><b>Margen del líquido</b>: error medio al predecir cada shot sin haberlo visto (dejar uno fuera).</li>
    <li><b>Siguiente shot (v1.17)</b>: candidatas = tu último shot cambiando una sola cosa (molienda ±1…±3, dosis ±0,5/±1 g, corte) o la predicción. Fuera las que el modelo predice por debajo de 18 s o por encima de 42 s. <code>nota esperada = ⅙·nota(t − √3·sd) + ⅔·nota(t) + ⅙·nota(t + √3·sd)</code>, con sd el margen del tiempo del café; nota = tu mapa de gusto y, donde no hay shots, <code>4 − 0,7·distancia²</code> a la diana. Otra receta solo si mejora a la predicción en ≥ 0,1.</li>
    <li><b>Gráficos (v1.18)</b>: <i>Mapa de recetas</i> = esa misma nota esperada para cada molienda × dosis sin cortar. <i>Predicho y real</i> = cada shot que paró solo, predicho únicamente con los anteriores (lo mismo que se guarda antes de cada shot); si el rango es honesto, ~8 de cada 10 caen dentro. En Dial-in, la elipse es el rango del 80 % de la predicción: <code>tiempo ± 1,28·margen</code>, <code>ratio ± 1,28·margen del líquido / dosis</code>.</li>`;
}
$("#verFx").onclick = () => { pintarFormulas(); $("#modal").hidden = false; };
$("#cerrarFx").onclick = () => { $("#modal").hidden = true; };
$("#modal").onclick = e => { if (e.target.id === "modal") $("#modal").hidden = true; };

/* ================= todo ================= */
const PINTA = { 1: pintarRegla, 2: pintarDiana, 3: pintarLlegar, 4: pintarSim, 5: pintarReceta, 6: () => { pintarDecision(); pintarTrans(); }, 7: pintarConfianza };
function pintarPaso() { nClip = 0; iniciarSim(); PINTA[S.paso](); }
function todo() {
  X = contexto(DATA, CAFES, S.cafe, S.perfil, S.tueste);
  REC = receta(X); EXP = experimento(X, REC); SIG = siguiente(X, REC);
  MEJOR = DATA.filter(s => s.c === S.cafe && esBueno(s, S.perfil)).sort((a, b) => b.g - a.g || b.fecha.localeCompare(a.fecha))[0] || null;
  document.documentElement.style.setProperty("--accent", PERFIL_COLOR[S.perfil]);
  $("#nShots").textContent = `${DATA.length} shots · ${CAFES.length} ${CAFES.length === 1 ? "café" : "cafés"}`;
  $("#aviso").innerHTML = X.listo ? "" : `<span class="pill warn" title="Necesita al menos ${ModeloCalc.MODELO.MIN_SHOTS} shots que pararon solos, con 2 moliendas distintas. Mientras, la receta recomendada usa las reglas.">Modelo aún provisional</span>`;
  iniciarSim(); pintarSel(); pintarPasos(); pintarPaso();
}
// valores iniciales de los mandos de «Qué cambiar»
{
  const mols = DATA.map(s => s.mol), lo = Math.floor(Math.min(...mols)) - 3, hi = Math.ceil(Math.max(...mols)) + 3, ult = [...DATA].reverse()[0];
  for (const id of ["#tDe", "#tA"]) Object.assign($(id), { min: lo, max: hi });
  $("#tA").value = ult.mol; $("#tDe").value = ult.mol + (CFG.ALTO_GRUESO ? 2 : -2);
  Object.assign($("#fD"), { min: CFG.CESTA[0], max: CFG.CESTA[1] }); $("#fD").value = CFG.HABITUAL;
  $("#fGotas").value = 14; $("#fT").value = 40; $("#fP").value = 18;
  ["#tDe", "#tA"].forEach(s => $(s).addEventListener("input", pintarTrans));
  ["#fGotas", "#fT", "#fP", "#fD"].forEach(s => $(s).addEventListener("input", () => { pintarDecision(); pintarPasos(); }));
}
enlazarSim();
document.querySelectorAll(".step").forEach(s => s.classList.toggle("on", +s.dataset.step === S.paso));
todo();
// al cambiar el tamaño, se redibuja solo el paso visible (con su tamaño nuevo)
let rz = 0;
if (window.ResizeObserver) new ResizeObserver(() => { cancelAnimationFrame(rz); rz = requestAnimationFrame(pintarPaso); }).observe($("#stage"));
window.addEventListener("hashchange", () => { leerHash(); todo(); irA(S.paso); });
window.repintar = todo;
window.irAPaso = irA;
};
