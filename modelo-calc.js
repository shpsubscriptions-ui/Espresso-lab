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
    // v1.19 · Frescura (= MODELO_EDAD_* de core/config.py)
    EDAD: true, EDAD_MAX: 45, EDAD_FUERZA: 20, EDAD_RANGO_MIN: 7,
  };
  // v1.17 · «Siguiente shot» (= DECISION_*, SEGURO_T_*, MAX_CAMBIO_DOSIS_G de core/config.py)
  const DECISION = { KAPPA: 0.0, PRIOR_TOP: 4.0, PRIOR_PEND: 0.7, MARGEN: 0.1, SD_DEFECTO: 4.0,
                     SEGURO_T_MIN: 18, SEGURO_T_MAX: 42, MAX_CAMBIO_DOSIS_G: 1.0 };

  const notasDe = s => Array.isArray(s.notas_cata_lista) ? s.notas_cata_lista
    : Array.isArray(s.notas_cata) ? s.notas_cata.map(n => String(n).trim()).filter(Boolean)
    : String(s.notas_cata || "").split("|").map(n => n.trim()).filter(Boolean);
  function limpio(s) {
    const c = +s.cuerpo || 0;
    return !s.canalizacion && !s.plano && (s.defecto || "Ninguno") === "Ninguno" && c >= -1 && c <= 1;
  }

  /* v1.19 · Días entre la fecha de tueste y la del shot (null si falta alguna o no es válida). Nunca usa «hoy». */
  function diaUTC(txt) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(txt || "").slice(0, 10));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3], t = Date.UTC(y, mo - 1, d), f = new Date(t);
    return f.getUTCFullYear() === y && f.getUTCMonth() === mo - 1 && f.getUTCDate() === d ? t : null;
  }
  function edadTueste(s) {
    if (!s.fecha_tueste || !s.fecha) return null;
    const a = diaUTC(s.fecha), b = diaUTC(s.fecha_tueste);
    if (a === null || b === null) return null;
    const e = Math.round((a - b) / 86400000);
    return e >= 0 ? e : null;
  }

  /* Shot de la app -> lo que necesita el modelo */
  function normalizar(s) {
    const ant = +s.molienda_anterior || 0, tr = !!s.transicion && !s.purgado && ant > 0;
    return {
      cafe: s.cafe, mol: tr ? ant + MODELO.TRANSICION * (+s.molienda - ant) : +s.molienda,
      d: +s.dosis, t: +s.tiempo, p: +s.peso, g: +s.gusto || 0, corte: !!s.corte_manual,
      valido: !s.corte_manual && !s.canalizacion && s.flujo !== "irregular" && +s.dosis > 0,
      w: tr ? MODELO.TRANSICION_PESO : 1, notas: notasDe(s), limpio: limpio(s), perfil: s.perfil, edad: edadTueste(s),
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
    // v1.19: frescura (días desde el tueste respecto a la media del café), solo cafés con edades bastante distintas
    const { media: edadMedia, ult: edadUlt, rango } = edades(v, cafes);
    const ce = s => (MODELO.EDAD && s.edad !== null && s.edad !== undefined && (rango[s.cafe] || 0) >= MODELO.EDAD_RANGO_MIN
      ? capEdad(s.edad) - edadMedia[s.cafe] : 0);
    const kt = lstsq(v.map(s => [s.mol, s.d].concat(uno(s), [ce(s)])), v.map(s => s.t), w,
      [[0, f, b0], [1, f * 0.5, MODELO.PRIOR_C], [2 + cafes.length, MODELO.EDAD_FUERZA, 0]]);
    const kp = lstsq(v.map(s => [s.t].concat(uno(s))), v.map(s => s.p + MODELO.RETENCION * s.d), w, [[0, f * 16, -MODELO.PRIOR_E]]);
    const cuenta = {}, bases = {}, agua = {};
    cafes.forEach((c, i) => { cuenta[c] = v.filter(s => s.cafe === c).length; bases[c] = kt[2 + i]; agua[c] = kp[1 + i]; });
    const con = cafes.filter(c => cuenta[c]);
    const media = o => con.reduce((a, c) => a + o[c], 0) / Math.max(1, con.length);
    const mols = new Set(v.map(s => s.mol));
    return { n, b: kt[0], c: kt[1], bases, e: -kp[0], agua, cuenta, base_media: media(bases), agua_media: media(agua), distintas: mols.size,
             k_edad: MODELO.EDAD ? kt[2 + cafes.length] : 0, edad_media: edadMedia, edad_ult: edadUlt,
             edad_cafes: cafes.filter(c => (rango[c] || 0) >= MODELO.EDAD_RANGO_MIN) };
  }
  const capEdad = e => Math.min(e, MODELO.EDAD_MAX);
  function edades(v, cafes) {
    const media = {}, ult = {}, rango = {};
    for (const c of cafes) {
      const es = v.filter(s => s.cafe === c && s.edad !== null && s.edad !== undefined).map(s => s.edad);
      media[c] = es.length ? es.reduce((a, e) => a + capEdad(e), 0) / es.length : null;
      ult[c] = es.length ? es[es.length - 1] : null;
      rango[c] = es.length ? Math.max(...es.map(capEdad)) - Math.min(...es.map(capEdad)) : 0;
    }
    return { media, ult, rango };
  }
  /* v1.19 · Segundos que suma (o resta) la frescura respecto a la media de ese café. Café nuevo: 0.
     edad = días desde el tueste; null -> los de tu último shot de ese café. */
  function efectoEdad(m, cafe, edad = null) {
    const k = m.k_edad || 0, media = m.edad_media ? m.edad_media[cafe] : null;
    if (edad === null || edad === undefined) edad = m.edad_ult ? m.edad_ult[cafe] : null;
    if (!k || media === null || media === undefined || edad === null || edad === undefined || !m.cuenta[cafe]) return 0;
    return k * (capEdad(edad) - media);
  }
  const predT = (m, cafe, mol, d, edad = null) => (m.cuenta[cafe] ? m.bases[cafe] : m.base_media) + m.b * mol + m.c * d + efectoEdad(m, cafe, edad);
  const predP = (m, cafe, d, t) => (m.cuenta[cafe] ? m.agua[cafe] : m.agua_media) - MODELO.RETENCION * d - m.e * t;

  /* ---------- v1.16 · Rango honesto del tiempo (= core/incertidumbre.py) ----------
     Jerárquico bayesiano: los cafés se parecen entre sí; café nuevo o con pocos shots -> rango más ancho. */
  const INC = { S0: 2.5, TAU0: 3.0, NU0: 3.0, ITERS: 4 };
  function inversa(A) {
    const n = A.length;
    const M = A.map((f, i) => f.map(Number).concat(Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      const tmp = M[c]; M[c] = M[p]; M[p] = tmp;
      const piv = M[c][c];
      M[c] = M[c].map(x => x / piv);
      for (let r = 0; r < n; r++) {
        if (r !== c && M[r][c] !== 0) { const f = M[r][c]; M[r] = M[r].map((a, k) => a - f * M[c][k]); }
      }
    }
    return M.map(f => f.slice(n));
  }
  const cuad = (z, S) => { let s = 0; for (let i = 0; i < z.length; i++) { let t = 0; for (let j = 0; j < z.length; j++) t += S[i][j] * z[j]; s += z[i] * t; } return s; };
  const xInc = (inc, cafe, mol, d) => { const mcafe = Object.prototype.hasOwnProperty.call(inc.mol_cafe, cafe) ? inc.mol_cafe[cafe] : mol; return [1, mol - inc.mc, d - inc.dc, mcafe - inc.mc]; };
  const filaInc = (inc, x, cafe) => { const z = x.concat(inc.grupos.map(() => 0)); const i = inc.grupos.indexOf(cafe); if (i >= 0) z[4 + i] = 1; return z; };
  function ajustarIncertidumbre(ns, altoEsGrueso = true) {
    const v = ns.filter(s => s.valido).slice(-MODELO.MAX_SHOTS), n = v.length;
    if (!n) return null;
    const w = v.map((s, i) => s.w * Math.pow(MODELO.RECIENTE, n - 1 - i));
    const sw = w.reduce((a, b) => a + b, 0);
    let mc = 0, dc = 0;
    v.forEach((s, i) => { mc += w[i] * s.mol; dc += w[i] * s.d; });
    mc /= sw; dc /= sw;
    const acum = new Map();
    v.forEach(s => { if (!acum.has(s.cafe)) acum.set(s.cafe, []); acum.get(s.cafe).push(s.mol); });
    const mol_cafe = {};
    for (const [c, l] of acum) mol_cafe[c] = l.reduce((a, b) => a + b, 0) / l.length;
    const inc = { mc, dc, mol_cafe, grupos: [...acum.keys()] };
    const G = inc.grupos.length, k = 4, p = k + G;
    const Z = v.map(s => filaInc(inc, xInc(inc, s.cafe, s.mol, s.d), s.cafe)), y = v.map(s => s.t);
    const f = MODELO.PRIOR_FUERZA, b0 = altoEsGrueso ? -MODELO.PRIOR_B : MODELO.PRIOR_B;
    const prior = [[1, f, b0], [2, f * 0.5, MODELO.PRIOR_C], [3, 1, 0]];
    let sigma2 = INC.S0 ** 2, ta2 = INC.TAU0 ** 2, beta = null, Ai = null;
    for (let it = 0; it < INC.ITERS; it++) {
      const A = Array.from({ length: p }, () => new Array(p).fill(0)), bv = new Array(p).fill(0);
      Z.forEach((z, r) => {
        const nz = []; for (let j = 0; j < p; j++) if (z[j] !== 0) nz.push(j);
        for (const j of nz) { bv[j] += w[r] * z[j] * y[r]; for (const l of nz) A[j][l] += w[r] * z[j] * z[l]; }
      });
      for (let j = 0; j < p; j++) A[j][j] += 1e-6;
      for (const [j, lam, val] of prior) { A[j][j] += lam; bv[j] += lam * val; }
      for (let i = 0; i < G; i++) A[k + i][k + i] += sigma2 / ta2;
      Ai = inversa(A);
      const b = Ai.map(fila => fila.reduce((a, x, j) => a + x * bv[j], 0));
      beta = b;
      let traza = 0, rss = 0;
      Z.forEach((z, r) => { const res = y[r] - z.reduce((a, x, j) => a + x * b[j], 0); rss += w[r] * res * res; traza += w[r] * cuad(z, Ai); });
      sigma2 = (rss + INC.NU0 * INC.S0 ** 2) / Math.max(INC.NU0, sw - traza + INC.NU0);
      if (G) ta2 = (b.slice(k, k + G).reduce((a, x) => a + x * x, 0) + 2 * INC.TAU0 ** 2) / (G + 2);
    }
    return Object.assign(inc, { beta, Ai, sigma2, ta2, sigma: Math.sqrt(sigma2), tau: Math.sqrt(ta2) });
  }
  function sdTiempo(inc, cafe, mol, d) {
    const z = filaInc(inc, xInc(inc, cafe, mol, d), cafe);
    let v = inc.sigma2 * (1 + cuad(z, inc.Ai));
    if (!inc.grupos.includes(cafe)) v += inc.ta2;
    return Math.sqrt(v);
  }
  /* Desviación de la predicción del tiempo (v1.16); sin jerárquico, el margen dejando uno fuera */
  const margenT = (m, cafe, mol, d) => (m.inc ? sdTiempo(m.inc, cafe, mol, d) : m.et);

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
        const et = s.t - predT(mm, s.cafe, s.mol, s.d, s.edad), ep = s.p - predP(mm, s.cafe, s.d, s.t);
        st += et * et; sp += ep * ep; k++;
      }
    }
    m.et = k ? Math.sqrt(st / k) : null;
    m.ep = k ? Math.sqrt(sp / k) : null;
    m.inc = ajustarIncertidumbre(ns, altoEsGrueso);   // v1.16: rango honesto del tiempo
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
    const t = predT(m, ctx.cafe, mol, d, ctx.edad ?? null);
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

  /* ---------- v1.17 · «Siguiente shot» (= core/decision.py) ----------
     Desde tu último shot, cambiar UNA cosa (o hacer la receta de arriba): la de mejor nota esperada
     promediando que el tiempo puede salir ± margen. ultimo: { molienda, dosis, corteG (null = para sola) } */
  const NODOS = [[-Math.sqrt(3), 1 / 6], [0, 2 / 3], [Math.sqrt(3), 1 / 6]];
  function gustoMapa(nsCafe, perfil, r, t, ctx) {
    const semi = ctx.semi, du0 = (t - ctx.tgt.t) / semi.ht, dv0 = (r - ctx.tgt.r) / semi.hr;
    const previa = Math.min(5, Math.max(0, DECISION.PRIOR_TOP - DECISION.PRIOR_PEND * (du0 * du0 + dv0 * dv0)));
    let sk = 0, sg = 0;
    const h2 = 2 * MODELO.KERNEL * MODELO.KERNEL;
    for (const s of nsCafe) {
      const du = (t - s.t) / semi.ht, dv = (r - s.p / s.d) / semi.hr, k = Math.exp(-(du * du + dv * dv) / h2);
      const noto = perfil === "Equilibrado" ? s.limpio : s.notas.includes(perfil);
      sk += k; sg += k * (noto ? s.g : Math.min(s.g - 1, 3));
    }
    return { g: (sg + previa * MODELO.PRIOR_PESO) / (sk + MODELO.PRIOR_PESO), u: MODELO.INCERT / Math.sqrt(sk + MODELO.PRIOR_PESO) };
  }
  function resultado(m, ctx, d, t, corteG) {
    let p = ctx.volumetrico ? predP(m, ctx.cafe, d, t) : ctx.tgt.r * d;
    p = Math.max(p, 1);
    if (corteG !== null && corteG < p) return [MODELO.GOTAS + (t - MODELO.GOTAS) * corteG / p, corteG, true];
    return [t, p, false];
  }
  function evaluar(m, ctx, mol, d, corteG = null) {
    const t0 = predT(m, ctx.cafe, mol, d, ctx.edad ?? null), sd = margenT(m, ctx.cafe, mol, d) || DECISION.SD_DEFECTO;
    let eg = 0, eu = 0;
    for (const [z, w] of NODOS) {
      const [tf, pf] = resultado(m, ctx, d, t0 + z * sd, corteG), g = gustoMapa(ctx.nsCafe, ctx.perfil, pf / d, tf, ctx);
      eg += w * g.g; eu += w * g.u;
    }
    const [tf, pf, corte] = resultado(m, ctx, d, t0, corteG);
    return { molienda: mol, dosis: d, tiempo: tf, peso: pf, ratio: pf / d, corte, tiempo_natural: t0, sd_t: sd, gusto: eg, gusto_u: eu };
  }
  function candidatos(ctx, ultimo) {
    const mol = +ultimo.molienda, d = +ultimo.dosis, cg = ultimo.corteG === undefined ? null : ultimo.corteG;
    const out = [["repetir", mol, d, cg]];
    for (let k = 1; k <= MODELO.PASOS_MOLIENDA; k++) for (const s of [-1, 1]) {
      const g = mol + s * k * ctx.paso;
      if (g > 0) out.push(["molienda", g, d, cg]);
    }
    const pasos = Math.round(DECISION.MAX_CAMBIO_DOSIS_G / ctx.pasoDosis);
    for (let k = 1; k <= pasos; k++) for (const s of [-1, 1]) {
      const dd = d + s * k * ctx.pasoDosis;
      if (dd >= ctx.cesta[0] - 1e-9 && dd <= ctx.cesta[1] + 1e-9) out.push(["dosis", mol, dd, cg === null ? null : cg * dd / d]);
    }
    if (ctx.puedeCortar && ctx.volumetrico) {
      if (cg === null) for (const r of [ctx.tgt.r - 0.15, ctx.tgt.r, ctx.tgt.r + 0.15]) out.push(["corte", mol, d, pyRound(r * d)]);
      else {
        out.push(["corte", mol, d, null]);
        for (const dg of [-3, 3]) if (cg + dg > 5) out.push(["corte", mol, d, cg + dg]);
      }
    }
    return out;
  }
  /* round() de Python (mitad al par), para que las candidatas sean idénticas */
  function pyRound(x) {
    const f = Math.floor(x), r = x - f;
    if (Math.abs(r - 0.5) < 1e-12) return f % 2 === 0 ? f : f + 1;
    return Math.round(x);
  }
  function aprender(m, ctx, ultimo, kappa = null, segura = null) {
    kappa = kappa === null ? DECISION.KAPPA : kappa;
    let best = null, bv = -Infinity;
    const cands = candidatos(ctx, ultimo);
    if (segura) cands.push(["segura", segura.molienda, segura.dosis, segura.corte ? segura.peso : null]);
    for (const [palanca, mol, d, cg] of cands) {
      const x = evaluar(m, ctx, mol, d, cg);
      if (!(x.tiempo_natural >= DECISION.SEGURO_T_MIN && x.tiempo_natural <= DECISION.SEGURO_T_MAX)) continue;
      if (cg !== null && !x.corte) continue;
      const v = x.gusto + kappa * x.gusto_u + (palanca === "segura" ? DECISION.MARGEN : 0);
      if (v > bv + 1e-9 || (palanca === "segura" && v >= bv - 1e-9)) { bv = v; best = Object.assign(x, { palanca, valor: v, corte_g: cg }); }
    }
    return best;
  }

  /* ---------- v1.18 · Para dibujar (= core/decision.py mapa y core/modelo.py predicho_real) ---------- */
  /* Mapa de recetas: nota esperada (sin cortar) en molienda (molRef ± PASOS) × dosis de la cesta.
     seguro: el modelo lo predice entre 18 y 42 s; unCambio: misma molienda o misma dosis que tu último shot. */
  function mapa(m, ctx, ultimo = null) {
    const filas = [];
    for (let i = -MODELO.PASOS_MOLIENDA; i <= MODELO.PASOS_MOLIENDA; i++) {
      const g = ctx.molRef + i * ctx.paso;
      if (g <= 0) continue;
      for (let k = 0; ctx.cesta[0] + k * ctx.pasoDosis <= ctx.cesta[1] + 1e-9; k++) {
        const d = ctx.cesta[0] + k * ctx.pasoDosis, x = evaluar(m, ctx, g, d, null);
        filas.push({ molienda: g, dosis: d, tiempo: x.tiempo, ratio: x.ratio, gusto: x.gusto, gusto_u: x.gusto_u,
          seguro: x.tiempo_natural >= DECISION.SEGURO_T_MIN && x.tiempo_natural <= DECISION.SEGURO_T_MAX,
          unCambio: !!ultimo && (Math.abs(g - ultimo.molienda) < 1e-9 || Math.abs(d - ultimo.dosis) < 1e-9) });
      }
    }
    return filas;
  }
  /* Predicho frente a real: cada shot que paró solo, predicho SOLO con los anteriores (sin trampas).
     Los últimos `max` shots. [{ i, cafe, real, pred, lo, hi, dentro }] */
  function predichoReal(shots, altoEsGrueso = true, max = 60) {
    const out = [], desde = Math.max(0, shots.length - max);
    for (let i = desde; i < shots.length; i++) {
      const s = shots[i];
      if (s.corte_manual || !(+s.tiempo > 0)) continue;
      const p = prediccionPrevia(shots.slice(0, i), s, altoEsGrueso);
      if (!("pred_tiempo" in p)) continue;
      out.push({ i, cafe: s.cafe, real: +s.tiempo, pred: p.pred_tiempo, lo: p.pred_t_lo, hi: p.pred_t_hi,
                 dentro: +s.tiempo >= p.pred_t_lo && +s.tiempo <= p.pred_t_hi });
    }
    return out;
  }

  /* ---------- v1.14 · Datos para el motor estadístico (= core/modelo.py y core/datos.py) ---------- */
  const DATOS = {
    PRED_MODELO: "modelo-1.19",  // = config.PRED_MODELO
    PRED_Z80: 1.2816,            // rango del 80 %: predicción ± 1,28 · margen real
    DUPLICADO_MINUTOS: 10,       // = config.DUPLICADO_MINUTOS
  };
  const r2 = x => Math.floor(x * 100 + 0.5) / 100;

  /* Lo que el modelo predecía para el shot `s` con los shots ANTERIORES, antes de ver su resultado.
     Se guarda con el shot (pred_*). Sin margen todavía (menos de 5 shots válidos): {}. */
  function prediccionPrevia(previos, s, altoEsGrueso = true) {
    const cafes = [...new Set([...previos.map(x => x.cafe), s.cafe])];
    const m = ajustar(previos.map(normalizar), cafes, altoEsGrueso);
    if (!m.n || m.et === null || m.et === undefined || m.ep === null || m.ep === undefined) return {};
    const x = normalizar(s), t = predT(m, s.cafe, x.mol, x.d, x.edad), p = predP(m, s.cafe, x.d, t);
    const zt = DATOS.PRED_Z80 * margenT(m, s.cafe, x.mol, x.d), zp = DATOS.PRED_Z80 * m.ep;
    return { pred_tiempo: r2(t), pred_t_lo: r2(t - zt), pred_t_hi: r2(t + zt),
             pred_peso: r2(p), pred_p_lo: r2(p - zp), pred_p_hi: r2(p + zp), pred_modelo: DATOS.PRED_MODELO };
  }

  /* ¿Hiciste exactamente la receta que cargaste? (molienda, dosis y corte) */
  function recetaSeguida(s) {
    if (!(+s.rec_dosis > 0)) return false;
    return Math.abs(+s.molienda - +s.rec_molienda) < 0.01 && Math.abs(+s.dosis - +s.rec_dosis) < 0.06
      && !!s.corte_manual === !!s.rec_corte;
  }

  const fechaMs = f => { const d = new Date(String(f || "").replace(" ", "T")); return isNaN(d) ? null : d.getTime(); };
  const iguales = (a, b) => a.cafe === b.cafe && Math.abs(a.molienda - b.molienda) < 0.01 && Math.abs(a.dosis - b.dosis) < 0.01
    && Math.abs(a.tiempo - b.tiempo) < 0.05 && Math.abs(a.peso - b.peso) < 0.05 && !!a.corte_manual === !!b.corte_manual;
  /* {índice del shot repetido: índice del shot anterior igual} (misma receta, tiempo y peso en pocos minutos) */
  function posiblesDuplicados(shots) {
    const out = {};
    shots.forEach((s, i) => {
      for (let j = i - 1; j >= 0; j--) {
        const a = fechaMs(shots[j].fecha), b = fechaMs(s.fecha);
        if (a === null || b === null || Math.abs(b - a) / 60000 > DATOS.DUPLICADO_MINUTOS) break;
        if (iguales(shots[j], s)) { out[i] = j; break; }
      }
    });
    return out;
  }

  /* Identificador de un shot nuevo: fecha + 6 caracteres al azar (como core/models.py nuevo_uid) */
  function nuevoUid(ahora = new Date()) {
    const p = n => String(n).padStart(2, "0");
    const hex = Array.from({ length: 6 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
    return `${ahora.getFullYear()}${p(ahora.getMonth() + 1)}${p(ahora.getDate())}${p(ahora.getHours())}${p(ahora.getMinutes())}-${hex}`;
  }

  root.ModeloCalc = { MODELO, DATOS, normalizar, lstsq, ajustar, predT, predP, gusto, simular, receta, experimento,
                      prediccionPrevia, recetaSeguida, posiblesDuplicados, nuevoUid,
                      ajustarIncertidumbre, sdTiempo, margenT,
                      DECISION, gustoMapa, evaluar, candidatos, aprender, mapa, predichoReal,
                      edadTueste, efectoEdad };
})(typeof window !== "undefined" ? window : globalThis);
