/* diana-calc.js — Diana evolutiva (v1.10). Misma fórmula que core/diana.py.
 * Sirve tal cual en el PC (frontend/) y en el móvil (raíz del repositorio, antes de datos-locales.js).
 * tests/test_diana.py comprueba con miles de casos aleatorios que da lo mismo que Python. */
(function (root) {
  "use strict";
  // Parámetros: deben coincidir con DIANA_* de core/config.py.
  const DIANA = {
    PESO_ANCLA: 3,        // la teórica cuenta como 3 shots buenos (mismo «prior» que ¿Qué buscas?)
    DECAIMIENTO: 0.85,    // cada shot bueno anterior pesa ×0,85 respecto al siguiente (el último, entero)
    PESO_GUSTO_5: 1.5,    // un shot con gusto 5 pesa 1,5; con gusto 4, 1
    RELAJA_ANCLA: 0.5,    // v1.13: la teórica pesa PESO_ANCLA / (1 + 0,5·n) con n shots buenos
    LIMITE_POR_SHOT: 0.5, // v1.13: el límite del centro crece 0,5 por shot bueno…
    LIMITE_MAX: 4,        // …hasta 4 semiejes
    LIMITE_CENTRO: 1.5,   // el centro no se aleja más de 1,5 semiejes teóricos en cada eje
    RADIO_MIN: 0.45,      // la diana nunca baja del 45 % del tamaño de la teórica
    MIN_SHOTS: 3,         // desde 3 shots buenos, distancia y diagnóstico se miden con tu diana
    MAX_FANTASMAS: 6,     // dianas anteriores que se dibujan como anillos tenues
    OPACIDADES: [0.50, 0.32, 0.20, 0.12, 0.07, 0.04], // de la más reciente a la más antigua
  };

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const notas = s => Array.isArray(s.notas_cata_lista) ? s.notas_cata_lista
    : Array.isArray(s.notas_cata) ? s.notas_cata.map(n => String(n).trim()).filter(Boolean)   // formulario sin guardar
    : String(s.notas_cata || "").split("|").map(n => n.trim()).filter(Boolean);
  const ratioDe = s => (s.dosis ? s.peso / s.dosis : s.ratio);

  function tipoDefecto(s) {
    if (s.canalizacion) return "agrio_aspero";
    if (s.defecto === "Agrio") return "agrio";
    if (s.defecto === "Áspero / astringente") return "aspero";
    if (s.plano) return "plano";
    return "ninguno";
  }
  const cuerpoAceptable = c => -1 <= (+c || 0) && (+c || 0) <= 1;

  /* Cuenta para la diana de `perfil` si lo NOTASTE (buscaras lo que buscaras), con gusto 4-5,
     sin defecto y flujo normal. «Equilibrado» no se marca como nota: cuentan los shots en los que
     buscabas Equilibrado. Igual que es_bueno() de core/diana.py. */
  function esBueno(s, perfil) {
    if (tipoDefecto(s) !== "ninguno" || !cuerpoAceptable(s.cuerpo)) return false;
    if ((+s.gusto || 0) < 4) return false;
    if (perfil === "Equilibrado" ? s.perfil !== "Equilibrado" : !notas(s).includes(perfil)) return false;
    return (s.flujo || "normal") === "normal";
  }

  /* Por qué un shot NO mueve tu diana (null si sí la mueve). Solo para explicarlo en pantalla. */
  const CHORRO = { gota: "a gotas", fino: "fino", rapido: "rápido", irregular: "irregular" };
  function motivo(s, perfil) {
    const t = tipoDefecto(s);
    if (t !== "ninguno") return { agrio: "salió agrio", aspero: "salió áspero", plano: "salió plano",
                                  agrio_aspero: "salió agrio y áspero" }[t];
    const c = +s.cuerpo || 0;
    if (c < -1) return "cuerpo aguado";
    if (c > 1) return "cuerpo muy denso";
    if ((+s.gusto || 0) < 4) return `gusto ${+s.gusto || 0}/5 (cuenta desde 4)`;
    if (perfil === "Equilibrado" && s.perfil !== "Equilibrado") return `buscabas «${s.perfil}», no «Equilibrado»`;
    if (perfil !== "Equilibrado" && !notas(s).includes(perfil)) {
      const otras = notas(s);
      return otras.length ? `notaste ${otras.map(n => `«${n}»`).join(" y ")}, no «${perfil}»`
                          : `no marcaste «${perfil}» en «¿Qué notaste?»`;
    }
    if ((s.flujo || "normal") !== "normal") return `chorro ${CHORRO[s.flujo] || s.flujo}`;
    return null;
  }

  function calcular(buenos, obj) {
    const hu = (obj.t_max - obj.t_min) / 2, hv = (obj.ratio_max - obj.ratio_min) / 2, n = buenos.length;
    let sw = 0, su = 0, sv = 0;
    buenos.forEach((s, i) => {
      const w = ((+s.gusto >= 5) ? DIANA.PESO_GUSTO_5 : 1) * Math.pow(DIANA.DECAIMIENTO, n - 1 - i);
      sw += w; su += w * (s.tiempo - obj.t_obj) / hu; sv += w * (ratioDe(s) - obj.ratio_obj) / hv;
    });
    const ancla = DIANA.PESO_ANCLA / (1 + DIANA.RELAJA_ANCLA * n);
    const L = Math.min(DIANA.LIMITE_MAX, DIANA.LIMITE_CENTRO + DIANA.LIMITE_POR_SHOT * n);
    const u = clamp(su / (ancla + sw), -L, L), v = clamp(sv / (ancla + sw), -L, L);
    const f = Math.max(DIANA.RADIO_MIN, 1 / Math.sqrt(1 + sw / DIANA.PESO_ANCLA));
    return { u, v, factor: f, peso: sw, n, ancla, limite: L, t: obj.t_obj + u * hu, ratio: obj.ratio_obj + v * hv,
             semi_t: hu * f, semi_ratio: hv * f };
  }

  const evidencia = n => n === 0 ? "sin datos" : n <= 2 ? "baja" : n <= 7 ? "media" : "alta";

  /* ---------- v1.15 · Diana jerárquica (igual que core/diana.py) ----------
     Si el café ya tiene MIN_SHOTS shots buenos (de cualquier perfil), la diana del perfil parte de
     centro del café + desplazamiento del perfil (aprendido en los OTROS cafés, mezclado con el teórico).
     Alcance: ratio máximo con la máquina parando sola y la dosis mínima de la cesta. */
  const esBuenoCafe = s => tipoDefecto(s) === "ninguno" && cuerpoAceptable(s.cuerpo) && (+s.gusto || 0) >= 4
    && (s.flujo || "normal") === "normal";
  const pesoDe = s => (+s.gusto >= 5) ? DIANA.PESO_GUSTO_5 : 1;
  // Desplazamiento teórico de cada perfil: igual que PERFILES de core/config.py
  const PERFILES = { "Frutal / cítrico": 0.2, "Floral / té": 0.2, "Equilibrado": 0.0, "Caramelo / nuez": -0.1, "Cacao / chocolate": -0.2 };
  /* El shot llevado a «sin perfil» (se le quita el desplazamiento teórico de lo que notaste) */
  function neutro(s) {
    const v = notas(s).filter(n => n in PERFILES).map(n => PERFILES[n]);
    const d = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
    return { tiempo: +s.tiempo, ratio: ratioDe(s) - d, gusto: s.gusto };
  }
  const centrada = (obj, t, r) => Object.assign({}, obj, { t_obj: t, ratio_obj: r,
    t_min: obj.t_min + t - obj.t_obj, t_max: obj.t_max + t - obj.t_obj,
    ratio_min: obj.ratio_min + r - obj.ratio_obj, ratio_max: obj.ratio_max + r - obj.ratio_obj });
  const equilibrado = obj => Object.assign({}, obj, { ratio_obj: (obj.ratio_min + obj.ratio_max) / 2, t_obj: (obj.t_min + obj.t_max) / 2 });
  function media(buenos) {
    const n = buenos.length; let sw = 0, st = 0, sr = 0;
    buenos.forEach((s, i) => { const w = pesoDe(s) * Math.pow(DIANA.DECAIMIENTO, n - 1 - i); sw += w; st += w * s.tiempo; sr += w * ratioDe(s); });
    return [st / sw, sr / sw];
  }
  function alcance(shotsCafe, cestaMin, k) {
    const enteros = (shotsCafe || []).filter(s => !s.corte_manual && +s.peso > 0 && +s.dosis > 0);
    if (!enteros.length || !(cestaMin > 0)) return null;
    const agua = Math.max(...enteros.map(s => +s.peso + k * s.dosis));
    return { ratio_max: (agua - k * cestaMin) / cestaMin, agua, n: enteros.length };
  }
  function previa(todos, cafe, obj, perfil, cestaMin = 0, k = 0) {
    const porCafe = new Map();
    (todos || []).forEach(s => { if (!porCafe.has(s.cafe)) porCafe.set(s.cafe, []); porCafe.get(s.cafe).push(s); });
    const propios = porCafe.get(cafe) || [], eq = equilibrado(obj), delta0 = obj.ratio_obj - eq.ratio_obj;
    let sw = 0, sdt = 0, sdr = 0, cafesDelta = 0, nDelta = 0;
    for (const [c, lista] of porCafe) {
      if (c === cafe) continue;
      const base = lista.filter(esBuenoCafe).map(neutro), delPerfil = lista.filter(s => esBueno(s, perfil));
      if (!base.length || !delPerfil.length) continue;
      const [ct, cr] = media(base); cafesDelta++;
      delPerfil.forEach(s => { const w = pesoDe(s); nDelta++; sw += w; sdt += w * (s.tiempo - ct); sdr += w * (ratioDe(s) - cr); });
    }
    const a = DIANA.PESO_ANCLA, deltaT = sdt / (a + sw), deltaR = (sdr + a * delta0) / (a + sw);
    const buenosCafe = propios.filter(esBuenoCafe), centro = calcular(buenosCafe.map(neutro), eq);
    const activa = buenosCafe.length >= DIANA.MIN_SHOTS;
    let t = activa ? centro.t + deltaT : obj.t_obj, r = activa ? centro.ratio + deltaR : obj.ratio_obj;
    const alc = k ? alcance(propios, cestaMin, k) : null, limite = alc ? alc.ratio_max : null;
    const inalcanzable = limite !== null && obj.ratio_obj > limite + 0.02, limitada = limite !== null && r > limite;
    if (limitada) r = limite;
    return { activa, t, ratio: r, centro_t: centro.t, centro_ratio: centro.ratio, n_cafe: buenosCafe.length,
             delta_t: deltaT, delta_ratio: deltaR, delta_teorico: delta0, n_delta: nDelta, cafes_delta: cafesDelta,
             ratio_max: limite, inalcanzable, limitada, teorica_ratio: obj.ratio_obj };
  }

  /* shots: historial de un café en orden cronológico; aquí se eligen los que cuentan para `perfil`.
     prev (v1.15): previa(); si está activa o limitada, la diana parte de ahí. */
  function evolutiva(shots, obj, perfil, prev) {
    const usa = !!(prev && (prev.activa || prev.limitada));
    const base = usa ? centrada(obj, prev.t, prev.ratio) : obj;
    const buenos = (shots || []).filter(s => esBueno(s, perfil));
    const etapas = [];
    for (let k = 0; k <= buenos.length; k++) etapas.push(calcular(buenos.slice(0, k), base));
    const n = buenos.length, hu = (obj.t_max - obj.t_min) / 2, hv = (obj.ratio_max - obj.ratio_min) / 2;
    etapas.forEach(e => {
      if (prev && prev.ratio_max !== null && prev.ratio_max !== undefined) e.ratio = Math.min(e.ratio, prev.ratio_max);
      e.u = (e.t - obj.t_obj) / hu; e.v = (e.ratio - obj.ratio_obj) / hv;   // siempre respecto a la teórica
    });
    return {
      teorica: calcular([], obj), partida: etapas[0], previa: prev || null, jerarquica: usa,
      actual: etapas[n], buenos: n, evidencia: evidencia(n),
      personal_activa: n >= DIANA.MIN_SHOTS || !!(prev && prev.activa),
      fantasmas: etapas.slice(1, -1).reverse().slice(0, DIANA.MAX_FANTASMAS),
      estela: etapas.map(e => ({ t: e.t, ratio: e.ratio })),
    };
  }

  /* Objetivo para medir la distancia: tu diana desde MIN_SHOTS (mismo ancho que la teórica). */
  function objetivoEfectivo(obj, d) {
    const prev = d.previa || {};
    if (!d.personal_activa) {
      if (prev.limitada) return Object.assign(centrada(obj, obj.t_obj, prev.ratio), { personal: false, limitada: true });
      return Object.assign({}, obj, { personal: false });
    }
    const a = d.actual, dt = a.t - obj.t_obj, dr = a.ratio - obj.ratio_obj;
    return Object.assign({}, obj, { t_obj: a.t, ratio_obj: a.ratio, t_min: obj.t_min + dt, t_max: obj.t_max + dt,
      ratio_min: obj.ratio_min + dr, ratio_max: obj.ratio_max + dr, personal: true,
      jerarquica: !!d.jerarquica, limitada: !!prev.limitada });
  }

  /* v1.15 · Diana de (café, perfil) con la parte jerárquica. eq: { cestaMin, k } (k = 0 sin alcance). */
  function para(todos, cafe, obj, perfil, eq = {}, propios = null) {
    const prev = previa(todos, cafe, obj, perfil, eq.cestaMin || 0, eq.k || 0);
    return evolutiva(propios || (todos || []).filter(s => s.cafe === cafe), obj, perfil, prev);
  }

  /* v1.15 · Explicación corta (texto plano) de dónde parte la diana y del límite de la Sage. */
  function explicar(d, perfil) {
    const p = d && d.previa, out = [];
    if (!p) return out;
    const f2 = x => Number(x).toFixed(2).replace(".", ","), f0 = x => String(Math.round(x));
    if (d.jerarquica && p.activa) {
      const sig = p.delta_ratio >= 0 ? "+" : "−";
      const de = p.cafes_delta ? `aprendido en ${p.cafes_delta} café${p.cafes_delta === 1 ? "" : "s"} más (${p.n_delta} shot${p.n_delta === 1 ? "" : "s"}) y el teórico`
                               : "el teórico, aún sin datos de otros cafés";
      out.push(`Parte del centro de este café (1:${f2(p.centro_ratio)} · ${f0(p.centro_t)} s, ${p.n_cafe} shots buenos) ` +
               `${sig} ${f2(Math.abs(p.delta_ratio))} de ratio por ser «${perfil}» (${de}).`);
    }
    if (p.inalcanzable)
      out.push(`Con este café y la Sage parando sola, el ratio más largo esperable es ≈ 1:${f2(p.ratio_max)} (dosis mínima de la cesta). ` +
               `La teórica de «${perfil}» (1:${f2(p.teorica_ratio)}) no se alcanza: la diana no pasa de ahí.`);
    return out;
  }

  root.DianaCalc = { DIANA, esBueno, esBuenoCafe, motivo, calcular, evolutiva, objetivoEfectivo, evidencia, tipoDefecto,
                     previa, alcance, para, explicar };
  if (typeof module !== "undefined" && module.exports) module.exports = root.DianaCalc;
})(typeof window !== "undefined" ? window : globalThis);
