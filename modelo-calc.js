/* modelo-calc.js — Modelo de predicción (v1.13). Misma fórmula que core/modelo.py.
 * Sirve tal cual en el PC (frontend/) y en el móvil (antes de datos-locales.js).
 * tests/test_modelo.py comprueba con casos aleatorios que da lo mismo que Python.
 *
 * Tres piezas aprendidas de tus shots:
 *   tiempo  ≈ base del café + b·molienda + c·dosis        (b y c: tu molino, compartidos por todos los cafés)
 *   líquido ≈ agua del café − 1,5·dosis − e·tiempo        (tu Sage volumétrica)
 *   nota    ≈ media de tus notas cerca de ese ratio y tiempo (por perfil; lejos de tus shots, 3)
 * y el margen real: error al predecir cada shot sin haberlo visto (dejar uno fuera). */
(function (root) {
  "use strict";
  // Deben coincidir con MODELO_* de core/config.py
  const MODELO = {
    MIN_SHOTS: 5,         // shots que pararon solos para usar el modelo
    MAX_SHOTS: 80,        // solo los últimos (los antiguos apenas pesan)
    RECIENTE: 0.97,       // cada shot anterior pesa ×0,97
    TRANSICION: 0.5,      // primer shot tras cambiar sin purgar: molienda intermedia…
    TRANSICION_PESO: 0.5, // …y la mitad de peso
    RETENCION: 1.5,       // g de líquido que se quedan en el café por gramo de dosis
    KERNEL: 0.7,          // cercanía del mapa de gusto (en «medios rangos» de la teórica)
    PRIOR_GUSTO: 3, PRIOR_PESO: 0.5, INCERT: 1.4,
    PASOS_MOLIENDA: 3,    // la receta no se aleja más de 3 pasos de tu última molienda
    COSTE_DOSIS: 0.03, COSTE_MOLIENDA: 0.01, COSTE_CORTE: 0.05,
    GOTAS: 10,            // primeras gotas por defecto (para estimar el tiempo de un corte)
    PRIOR_B: 1.5, PRIOR_C: 1.0, PRIOR_E: 0.8, PRIOR_FUERZA: 3,   // v1.13.1: valores típicos con pocos shots
  };

  const notasDe = s => Array.isArray(s.notas_cata_lista) ? s.notas_cata_lista
    : Array.isArray(s.notas_cata) ? s.notas_cata.map(n => String(n).trim()).filter(Boolean)
    : String(s.notas_cata || "").split("|").map(n => n.trim()).filter(Boolean);
  function limpio(s) {
    const c = +s.cuerpo || 0;
    return !s.canalizacion && !s.plano && (s.defecto || "Ninguno") === "Ninguno" && c >= -1 && c <= 1;
  }

  /* Shot de la app -> lo que necesita el modelo */
  function normalizar(s) {
    const ant = +s.molienda_anterior || 0, tr = !!s.transicion && !s.purgado && ant > 0;
    return {
      cafe: s.cafe, mol: tr ? ant + MODELO.TRANSICION * (+s.molienda - ant) : +s.molienda,
      d: +s.dosis, t: +s.tiempo, p: +s.peso, g: +s.gusto || 0, corte: !!s.corte_manual,
      valido: !s.corte_manual && !s.canalizacion && s.flujo !== "irregular" && +s.dosis > 0,
      w: tr ? MODELO.TRANSICION_PESO : 1, notas: notasDe(s), limpio: limpio(s), perfil: s.perfil,
    };
  }

  /* Mínimos cuadrados ponderados (ecuaciones normales + Gauss con pivote) */
  function lstsq(X, y, w, prior = []) {
    const p = X[0].length, A = [];
    for (let j = 0; j < p; j++) { A.push(new Array(p + 1).fill(0)); }
    for (let i = 0; i < X.length; i++) {
      const x = X[i], wi = w[i];
      for (let j = 0; j < p; j++) { A[j][p] += wi * x[j] * y[i]; for (let k = 0; k < p; k++) A[j][k] += wi * x[j] * x[k]; }
    }
    for (let j = 0; j < p; j++) A[j][j] += 1e-6;
    for (const [j, lam, val] of prior) { A[j][j] += lam; A[j][p] += lam * val; }
    for (let c = 0; c < p; c++) {
      let m = c;
      for (let r = c + 1; r < p; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
      const tmp = A[c]; A[c] = A[m]; A[m] = tmp;
      for (let r = 0; r < p; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k <= p; k++) A[r][k] -= f * A[c][k];
      }
    }
    return A.map((r, i) => r[p] / r[i]);
  }

  function _ajuste(ns, cafes, altoEsGrueso = true) {
    const v = ns.filter(s => s.valido).slice(-MODELO.MAX_SHOTS), n = v.length;
    if (!n) return null;
    const w = v.map((s, i) => s.w * Math.pow(MODELO.RECIENTE, n - 1 - i));
    const uno = s => cafes.map(c => (s.cafe === c ? 1 : 0));
    const f = MODELO.PRIOR_FUERZA, b0 = altoEsGrueso ? -MODELO.PRIOR_B : MODELO.PRIOR_B;
    const kt = lstsq(v.map(s => [s.mol, s.d].concat(uno(s))), v.map(s => s.t), w, [[0, f, b0], [1, f * 0.5, MODELO.PRIOR_C]]);
    const kp = lstsq(v.map(s => [s.t].concat(uno(s))), v.map(s => s.p + MODELO.RETENCION * s.d), w, [[0, f * 16, -MODELO.PRIOR_E]]);
    const cuenta = {}, bases = {}, agua = {};
    cafes.forEach((c, i) => { cuenta[c] = v.filter(s => s.cafe === c).length; bases[c] = kt[2 + i]; agua[c] = kp[1 + i]; });
    const con = cafes.filter(c => cuenta[c]);
    const media = o => con.reduce((a, c) => a + o[c], 0) / Math.max(1, con.length);
    const mols = new Set(v.map(s => s.mol));
    return { n, b: kt[0], c: kt[1], bases, e: -kp[0], agua, cuenta, base_media: media(bases), agua_media: media(agua), distintas: mols.size };
  }
  const predT = (m, cafe, mol, d) => (m.cuenta[cafe] ? m.bases[cafe] : m.base_media) + m.b * mol + m.c * d;
  const predP = (m, cafe, d, t) => (m.cuenta[cafe] ? m.agua[cafe] : m.agua_media) - MODELO.RETENCION * d - m.e * t;

  /* Ajusta el modelo y calcula su margen real (dejar uno fuera). `altoEsGrueso`: número alto = más grueso. */
  function ajustar(ns, cafes, altoEsGrueso = true) {
    const m = _ajuste(ns, cafes, altoEsGrueso);
    if (!m) return { listo: false, n: 0 };
    const v = ns.filter(s => s.valido).slice(-MODELO.MAX_SHOTS);
    let st = 0, sp = 0, k = 0;
    if (v.length >= MODELO.MIN_SHOTS) {
      for (const s of v) {
        const resto = ns.filter(x => x !== s), mm = _ajuste(resto, cafes, altoEsGrueso);
        if (!mm) continue;
        const et = s.t - predT(mm, s.cafe, s.mol, s.d), ep = s.p - predP(mm, s.cafe, s.d, s.t);
        st += et * et; sp += ep * ep; k++;
      }
    }
    m.et = k ? Math.sqrt(st / k) : null;
    m.ep = k ? Math.sqrt(sp / k) : null;
    m.listo = m.n >= MODELO.MIN_SHOTS && m.distintas >= 2 && (altoEsGrueso ? m.b < 0 : m.b > 0);
    return m;
  }

  /* Nota esperada para `perfil` con ese ratio y tiempo (shots del café, normalizados) */
  function gusto(nsCafe, perfil, r, t, semi) {
    let sk = 0, sg = 0;
    for (const s of nsCafe) {
      const du = (t - s.t) / semi.ht, dv = (r - s.p / s.d) / semi.hr;
      const k = Math.exp(-(du * du + dv * dv) / (2 * MODELO.KERNEL * MODELO.KERNEL));
      const noto = perfil === "Equilibrado" ? s.limpio : s.notas.includes(perfil);
      sk += k; sg += k * (noto ? s.g : Math.min(s.g - 1, 3));
    }
    return { g: (sg + MODELO.PRIOR_GUSTO * MODELO.PRIOR_PESO) / (sk + MODELO.PRIOR_PESO), u: MODELO.INCERT / Math.sqrt(sk + MODELO.PRIOR_PESO), cercania: sk };
  }

  /* Un shot simulado. ctx: { cafe, perfil, nsCafe, semi, volumetrico, tgt:{t,r} } */
  function simular(m, ctx, mol, d, ratioCorte = null) {
    const t = predT(m, ctx.cafe, mol, d);
    const p = ctx.volumetrico ? predP(m, ctx.cafe, d, t) : ctx.tgt.r * d;
    let tf = t, pf = p, corte = false;
    if (ratioCorte !== null && ratioCorte * d < p) { pf = ratioCorte * d; tf = MODELO.GOTAS + (t - MODELO.GOTAS) * pf / p; corte = true; }
    const r = pf / d, gg = gusto(ctx.nsCafe, ctx.perfil, r, tf, ctx.semi);
    return { molienda: mol, dosis: d, tiempo: tf, peso: pf, ratio: r, corte, tiempo_natural: t, peso_natural: p, gusto: gg.g, gusto_u: gg.u };
  }
  const coste = (x, ctx) => Math.pow((x.tiempo - ctx.tgt.t) / ctx.semi.ht, 2) + Math.pow((x.ratio - ctx.tgt.r) / ctx.semi.hr, 2)
    + MODELO.COSTE_DOSIS * Math.pow(x.dosis - ctx.habitual, 2) + MODELO.COSTE_MOLIENDA * Math.pow((x.molienda - ctx.molRef) / ctx.paso, 2)
    + (x.corte ? MODELO.COSTE_CORTE : 0);

  /* Receta que el modelo predice más cerca de ctx.tgt.
     ctx además: molRef, paso, pasoDosis, cesta [mín, máx], habitual, puedeCortar */
  function receta(m, ctx) {
    let best = null, bc = Infinity;
    for (let i = -MODELO.PASOS_MOLIENDA; i <= MODELO.PASOS_MOLIENDA; i++) {
      const g = ctx.molRef + i * ctx.paso;
      if (g <= 0) continue;
      for (let k = 0; ctx.cesta[0] + k * ctx.pasoDosis <= ctx.cesta[1] + 1e-9; k++) {
        const d = ctx.cesta[0] + k * ctx.pasoDosis, nat = simular(m, ctx, g, d), cands = [nat];
        if (ctx.puedeCortar && ctx.volumetrico && nat.ratio > ctx.tgt.r + 0.1) cands.push(simular(m, ctx, g, d, ctx.tgt.r));
        for (const x of cands) { const c = coste(x, ctx); if (c < bc) { bc = c; best = x; } }
      }
    }
    return best;
  }

  /* Experimento: UN cambio pequeño. hacia=true: un paso hacia la teórica (teo {t,r}) sin cambiar
     mucho el ratio; si no hay o hacia=false: explorar donde el modelo tiene más dudas. */
  function experimento(m, ctx, rec, teo, hacia) {
    const ops = [], rc = rec.corte ? rec.ratio : null;
    for (const k of [-2, -1, 1]) {
      const d = rec.dosis + k * ctx.pasoDosis;
      if (d >= ctx.cesta[0] - 1e-9 && d <= ctx.cesta[1] + 1e-9) ops.push(Object.assign(simular(m, ctx, rec.molienda, d, rc), { palanca: "dosis", de: rec.dosis, a: d }));
    }
    for (const k of [-1, 1]) {
      const g = rec.molienda + k * ctx.paso;
      if (g > 0) ops.push(Object.assign(simular(m, ctx, g, rec.dosis, rc), { palanca: "molienda", de: rec.molienda, a: g }));
    }
    if (rec.corte) ops.push(Object.assign(simular(m, ctx, rec.molienda, rec.dosis, null), { palanca: "corte", de: rec.peso, a: null }));
    else if (ctx.puedeCortar && ctx.volumetrico && rec.peso > 3) ops.push(Object.assign(simular(m, ctx, rec.molienda, rec.dosis, (rec.peso - 3) / rec.dosis), { palanca: "corte", de: null, a: rec.peso - 3 }));
    const dTeo = x => Math.hypot((x.tiempo - teo.t) / ctx.semi.ht, (x.ratio - teo.r) / ctx.semi.hr);
    let best = null;
    if (hacia) {
      const d0 = dTeo(rec);
      for (const x of ops) if (dTeo(x) < d0 - 0.1 && Math.abs(x.ratio - rec.ratio) <= 0.35 && (!best || x.gusto > best.gusto)) best = x;
      if (best) best.tipo = "hacia";
    }
    if (!best) {
      for (const x of ops) if (!best || x.gusto + 0.8 * x.gusto_u > best.gusto + 0.8 * best.gusto_u) best = x;
      if (best) best.tipo = "explorar";
    }
    return best;
  }

  root.ModeloCalc = { MODELO, normalizar, lstsq, ajustar, predT, predP, gusto, simular, receta, experimento };
})(typeof window !== "undefined" ? window : globalThis);
