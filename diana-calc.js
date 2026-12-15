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

  /* shots: historial de un café en orden cronológico; aquí se eligen los que cuentan para `perfil`. */
  function evolutiva(shots, obj, perfil) {
    const buenos = (shots || []).filter(s => esBueno(s, perfil));
    const etapas = [];
    for (let k = 0; k <= buenos.length; k++) etapas.push(calcular(buenos.slice(0, k), obj));
    const n = buenos.length;
    return {
      teorica: etapas[0], actual: etapas[n], buenos: n, evidencia: evidencia(n),
      personal_activa: n >= DIANA.MIN_SHOTS,
      fantasmas: etapas.slice(1, -1).reverse().slice(0, DIANA.MAX_FANTASMAS),
      estela: etapas.map(e => ({ t: e.t, ratio: e.ratio })),
    };
  }

  /* Objetivo para medir la distancia: tu diana desde MIN_SHOTS (mismo ancho que la teórica). */
  function objetivoEfectivo(obj, d) {
    if (!d.personal_activa) return Object.assign({}, obj, { personal: false });
    const a = d.actual, dt = a.t - obj.t_obj, dr = a.ratio - obj.ratio_obj;
    return Object.assign({}, obj, { t_obj: a.t, ratio_obj: a.ratio, t_min: obj.t_min + dt, t_max: obj.t_max + dt,
      ratio_min: obj.ratio_min + dr, ratio_max: obj.ratio_max + dr, personal: true });
  }

  root.DianaCalc = { DIANA, esBueno, motivo, calcular, evolutiva, objetivoEfectivo, evidencia, tipoDefecto };
  if (typeof module !== "undefined" && module.exports) module.exports = root.DianaCalc;
})(typeof window !== "undefined" ? window : globalThis);
