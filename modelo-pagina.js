/* modelo-pagina.js — Pestaña «El modelo» (v1.13): lee tus datos y prepara lo que dibuja modelo-ui.js.
 * Usa la MISMA lógica que la receta recomendada: ModeloCalc (modelo-calc.js) y DianaCalc (diana-calc.js). */
"use strict";
const PERFIL_COLOR = { "Frutal / cítrico": "#9fbf8f", "Floral / té": "#c9a2ff", "Equilibrado": "#e8b86d", "Caramelo / nuez": "#e8a25e", "Cacao / chocolate": "#cf8f66" };
const CAFE_COLOR = ["#e8b86d", "#f07a68", "#c9a2ff", "#9fbf8f", "#d9a066", "#f2c265"];
let HIELO = "#7cc4e4";
const CFG = { TUESTES: {}, PERFILES: {}, CESTA: [16, 21], HABITUAL: 18, PREF_MIN: 17, DOSIS_ALTA: 20, RET: ModeloCalc.MODELO.RETENCION,
  GOTAS_DEF: 10, GOTAS_MIN: 8, GOTAS_MAX: 12, TRANSICION: ModeloCalc.MODELO.TRANSICION, PASO: 1, PASO_DOSIS: 0.5,
  ALTO_GRUESO: true, VOLUMETRICO: true, CORTAR: true };
let DATA = [];

function fmt(x, n = 1) { if (x === null || x === undefined || !Number.isFinite(+x)) return "—"; const v = +(+x).toFixed(n); return (Number.isInteger(v) ? String(v) : v.toFixed(n)).replace(".", ","); }
/* round() de Python con empates al par (para que el objetivo sea el mismo que en la app) */
function roundPy(x, n = 0) { const f = 10 ** n, y = x * f, r = Math.round(y); return (Math.abs(y % 1) === 0.5 ? (r % 2 ? r - 1 : r) : r) / f; }
function objetivos(tueste, perfil) {
  const r = CFG.TUESTES[tueste];
  const ro = Math.min(Math.max((r.ratio[0] + r.ratio[1]) / 2 + CFG.PERFILES[perfil], r.ratio[0]), r.ratio[1]);
  return { ratio_min: r.ratio[0], ratio_max: r.ratio[1], ratio_obj: roundPy(ro, 2), t_min: r.tiempo[0], t_max: r.tiempo[1], t_obj: roundPy((r.tiempo[0] + r.tiempo[1]) / 2) };
}
const semi = o => ({ ht: (o.t_max - o.t_min) / 2, hr: (o.ratio_max - o.ratio_min) / 2 });
const esBueno = (s, perfil) => DianaCalc.esBueno(s._o, perfil);
const molEf = s => s._n.mol;

/* Shot de la API -> formato de dibujo (y guarda el original y el normalizado) */
function aDibujo(s) {
  const n = ModeloCalc.normalizar(s);
  return { _o: s, _n: n, c: s.cafe, mol: +s.molienda, ant: +s.molienda_anterior || 0, tr: !!s.transicion, pu: !!s.purgado,
    d: +s.dosis, t: +s.tiempo, p: +s.peso, g: +s.gusto || 0, notas: n.notas, def: s.defecto || "Ninguno", cu: +s.cuerpo || 0,
    plano: !!s.plano, canal: !!s.canalizacion, corte: !!s.corte_manual, flujo: s.flujo || "normal", perfil: s.perfil,
    fecha: String(s.fecha || ""), tueste: s.tueste, dias: s.dias_tueste ?? 20 };
}

async function cargarDatos() {
  const api = (window.parent && window.parent !== window && window.parent.fetch) ? window.parent.fetch.bind(window.parent) : fetch;
  const json = async u => { const r = await api(u); if (!r.ok) throw new Error(u); return r.json(); };
  const [meta, shots, aj] = await Promise.all([json("/api/meta"), json("/api/shots"), json("/api/ajustes").catch(() => null)]);
  CFG.TUESTES = meta.tuestes_rangos || { Claro: { ratio: [2.2, 3.0], tiempo: [25, 35] }, Medio: { ratio: [2.0, 2.5], tiempo: [25, 32] }, Oscuro: { ratio: [1.5, 2.0], tiempo: [22, 28] } };
  CFG.PERFILES = meta.perfiles;
  const eq = (aj && aj.equipo) || meta;
  CFG.CESTA = (eq.dosis_cesta || meta.dosis_cesta).map(Number);
  CFG.HABITUAL = +(eq.dosis_habitual ?? meta.dosis_habitual ?? 18);
  CFG.PREF_MIN = +((eq.dosis_preferida || meta.dosis_preferida || [17])[0]);
  CFG.GOTAS_DEF = +(eq.primeras_gotas_defecto ?? meta.primeras_gotas_defecto ?? 10);
  CFG.GOTAS_MIN = +(eq.primeras_gotas_min ?? meta.primeras_gotas_min ?? 8);
  CFG.GOTAS_MAX = +(eq.primeras_gotas_max ?? meta.primeras_gotas_max ?? 12);
  CFG.PASO = +(eq.paso_molienda ?? meta.paso_molienda ?? 1);
  CFG.ALTO_GRUESO = !!(eq.numero_alto_es_grueso ?? meta.numero_alto_es_grueso ?? true);
  CFG.VOLUMETRICO = (eq.modo_maquina ?? meta.modo_maquina) === "volumetrico";
  CFG.CORTAR = CFG.VOLUMETRICO && !!(eq.puedo_cortar ?? meta.puedo_cortar);
  CFG.VERSION = meta.version;
  DATA = shots.map(aDibujo);
  return DATA;
}

/* ---------- contexto: modelo + diana para un café, perfil y tueste ---------- */
function _diana(cafe, perfil, o, v112) {
  const D = DianaCalc.DIANA, guardado = { RELAJA_ANCLA: D.RELAJA_ANCLA, LIMITE_POR_SHOT: D.LIMITE_POR_SHOT };
  if (v112) { D.RELAJA_ANCLA = 0; D.LIMITE_POR_SHOT = 0; }
  try {
    // v1.15: diana jerárquica (centro del café + desplazamiento del perfil), igual que la app
    const ev = DianaCalc.para(DATA.map(s => s._o), cafe, o, perfil, { cestaMin: CFG.CESTA[0], k: CFG.VOLUMETRICO ? CFG.RET : 0 });
    const a = ev.actual, h = semi(o), eo = DianaCalc.objetivoEfectivo(o, ev);
    return { n: ev.buenos, sw: a.peso, ancla: a.ancla ?? D.PESO_ANCLA, lim: a.limite ?? D.LIMITE_CENTRO, u: a.u, v: a.v, f: a.factor,
      t: eo.t_obj, r: eo.ratio_obj, rt: a.factor * h.ht, rr: a.factor * h.hr, activa: ev.personal_activa || !!eo.limitada,
      lejos: Math.hypot(a.u, a.v) > 1, evid: ev.evidencia, jer: ev.jerarquica,
      notas: DianaCalc.explicar(ev, perfil) };
  } finally { Object.assign(D, guardado); }
}
function contexto(shots, cafes, cafe, perfil, tueste) {
  const o = objetivos(tueste, perfil);
  cafes = [...new Set(shots.map(s => s.c))];   // mismo orden que la app (por aparición)
  const ns = shots.map(s => s._n), m = ModeloCalc.ajustar(ns, cafes, CFG.ALTO_GRUESO);
  const dm = _diana(cafe, perfil, o, false), d12 = _diana(cafe, perfil, o, true);
  const ultimo = [...shots].reverse().find(s => s.c === cafe);
  const tgt = dm.activa ? { t: dm.t, r: dm.r, fuente: "tu diana" } : { t: o.t_obj, r: o.ratio_obj, fuente: "la diana teórica" };
  const mctx = { cafe, perfil, nsCafe: ns.filter(s => s.cafe === cafe), semi: semi(o), volumetrico: CFG.VOLUMETRICO, tgt,
    molRef: ultimo ? ultimo.mol : 10, paso: CFG.PASO, pasoDosis: CFG.PASO_DOSIS, cesta: CFG.CESTA, habitual: CFG.HABITUAL, puedeCortar: CFG.CORTAR };
  const vacio = { b: 0, c: 0, bases: {}, cuenta: {}, base_media: 0, e: 0, agua: {}, agua_media: 0, n: 0 };
  const mm = m.n ? m : vacio;
  return { shots, cafes, cafe, perfil, tueste, o, m: mm, mctx, listo: !!m.listo, tgt,
    mt: { b: mm.b, c: mm.c, bases: mm.bases, cuenta: mm.cuenta, media: mm.base_media, n: mm.n },
    mp: { e: mm.e, agua: mm.agua, cuenta: mm.cuenta, media: mm.agua_media, n: mm.n },
    // v1.16: margen del tiempo de ESTE café (tu última molienda y la dosis habitual)
    et: m.n && m.et != null ? ModeloCalc.margenT(m, cafe, ultimo ? ultimo._n.mol : (m.inc ? m.inc.mc : 10), CFG.HABITUAL) : null,
    ep: m.ep ?? null, dm, d12, ultimo };
}
const _map = x => x && { mol: x.molienda, d: x.dosis, t: x.tiempo, p: x.peso, r: x.ratio, corte: x.corte, tNat: x.tiempo_natural, pNat: x.peso_natural, g: x.gusto, gu: x.gusto_u, _x: x };
function simular(ctx, mol, d, corte = false, ratioCorte = null) { return _map(ModeloCalc.simular(ctx.m, ctx.mctx, mol, d, corte ? ratioCorte : null)); }
function receta(ctx) { const r = _map(ModeloCalc.receta(ctx.m, ctx.mctx)); if (r) r.tgt = ctx.tgt; return r; }
function experimento(ctx, rec) {
  const x = ModeloCalc.experimento(ctx.m, ctx.mctx, rec._x, { t: ctx.o.t_obj, r: ctx.o.ratio_obj }, ctx.dm.activa && ctx.dm.lejos);
  if (!x) return null;
  const e = _map(x);
  e.tipo = x.tipo; e.palanca = x.palanca;
  if (x.palanca === "dosis") e.txt = `Dosis ${fmt(x.de)} → ${fmt(x.a)} g`;
  else if (x.palanca === "molienda") e.txt = `Molienda ${fmt(x.de)} → ${fmt(x.a)} (más ${(x.a > x.de) === CFG.ALTO_GRUESO ? "grueso" : "fino"})`;
  else e.txt = x.a === null ? "Deja que pare sola (sin cortar)" : `Córtalo antes: ≈ ${fmt(x.a, 0)} g`;
  return e;
}
/* v1.17 · Siguiente shot: desde tu último shot de este café, una sola cosa (o la predicción) */
function siguiente(ctx, rec) {
  const u = ctx.ultimo && ctx.ultimo._o;
  if (!ctx.listo || !u || !rec) return null;
  const ult = { molienda: +u.molienda, dosis: +u.dosis, corteG: u.corte_manual ? +u.peso : null };
  const x = ModeloCalc.aprender(ctx.m, ctx.mctx, ult, null, rec._x);
  if (!x) return null;
  const e = _map(x), seg = ModeloCalc.evaluar(ctx.m, ctx.mctx, rec._x.molienda, rec._x.dosis, rec._x.corte ? rec._x.peso : null);
  Object.assign(e, { palanca: x.palanca, sd: x.sd_t, gSeg: seg.gusto, igual: x.palanca === "segura" });
  if (x.palanca === "dosis") e.txt = `Dosis ${fmt(ult.dosis)} → ${fmt(x.dosis)} g`;
  else if (x.palanca === "molienda") e.txt = `Molienda ${fmt(ult.molienda)} → ${fmt(x.molienda)} (más ${(x.molienda > ult.molienda) === CFG.ALTO_GRUESO ? "grueso" : "fino"})`;
  else if (x.palanca === "corte") e.txt = x.corte_g === null ? "Deja que pare sola (sin cortar)"
    : ult.corteG === null ? `Córtalo antes: ≈ ${fmt(x.corte_g, 0)} g` : `Corte ${fmt(ult.corteG, 0)} → ${fmt(x.corte_g, 0)} g`;
  else if (x.palanca === "repetir") e.txt = "Repite tu último shot";
  else e.txt = "Haz la predicción";
  return e;
}
/* v1.18 · Mapa de recetas (nota esperada en molienda × dosis) y predicho frente a real */
function mapaRecetas(ctx) {
  if (!ctx.listo) return [];
  const u = ctx.ultimo && ctx.ultimo._o;
  return ModeloCalc.mapa(ctx.m, ctx.mctx, u ? { molienda: +u.molienda, dosis: +u.dosis } : null);
}
let _pvr = null;
function predichoReal() {
  if (!_pvr || _pvr.n !== DATA.length) _pvr = { n: DATA.length, filas: ModeloCalc.predichoReal(DATA.map(s => s._o), CFG.ALTO_GRUESO) };
  return _pvr.filas;
}
function gustoEsperado(shots, cafe, perfil, r, t, o) {
  return ModeloCalc.gusto(shots.filter(s => s.c === cafe).map(s => s._n), perfil, r, t, semi(o));
}
/* Cómo ha ido bajando el margen a medida que guardabas shots (hasta 24 puntos) */
function curvaAprendizaje(shots, cafes) {
  cafes = [...new Set(shots.map(s => s.c))];
  const ns = shots.map(s => s._n), out = [], N = ns.length, paso = Math.max(1, Math.ceil((N - 5) / 24));
  for (let k = 6; k <= N; k += paso) { const m = ModeloCalc.ajustar(ns.slice(0, k), cafes, CFG.ALTO_GRUESO); if (m.et !== null && m.et !== undefined) out.push({ k, m: m.et }); }
  if (out.length && out[out.length - 1].k !== N) { const m = ModeloCalc.ajustar(ns, cafes, CFG.ALTO_GRUESO); if (m.et != null) out.push({ k: N, m: m.et }); }
  return out;
}

/* Decisión del flujo (como rules.py + flow.py, con la regla del gota a gota de la v1.13). Solo para explicarla. */
function clasificarFlujo({ chorro, gotas, tiempo, peso, dosis }) {
  const t0 = gotas > 0 ? gotas : CFG.GOTAS_DEF, observado = chorro !== "normal" || gotas > 0;
  const caudal = tiempo > t0 ? peso / (tiempo - t0) : null, filas = [];
  if (!observado) return { nivel: "sin_datos", puntos: 0, filas, caudal, t0, accion: "Sin observación: no se juzga el flujo solo por el tiempo total." };
  if (chorro === "irregular") return { nivel: "irregular", puntos: 0, filas, caudal, t0, accion: "Revisa la preparación (distribución, WDT, tampado). No se toca la molienda." };
  filas.push(["Chorro " + ({ gota: "gota a gota", fino: "fino", normal: "normal", rapido: "rápido" })[chorro], { gota: 4, fino: 1, normal: 0, rapido: -2 }[chorro]]);
  if (t0 >= Math.max(15, CFG.GOTAS_MAX + 3)) filas.push([`Primeras gotas a ${t0} s (≥ ${Math.max(15, CFG.GOTAS_MAX + 3)} s)`, 2]);
  else if (t0 > CFG.GOTAS_MAX) filas.push([`Primeras gotas a ${t0} s (> ${CFG.GOTAS_MAX} s)`, 1]);
  else if (t0 < Math.min(4, CFG.GOTAS_MIN - 2)) filas.push([`Primeras gotas a ${t0} s (muy pronto)`, -1]);
  if (caudal !== null) { const c = caudal < 0.7 ? 2 : caudal < 1.0 ? 1 : caudal > 2.8 ? -2 : caudal > 2.2 ? -1 : 0; if (c) filas.push([`Caudal ${fmt(caudal, 2)} g/s`, c]); }
  const puntos = filas.reduce((a, f) => a + f[1], 0);
  const nivel = puntos >= 4 ? "ahogado" : puntos >= 2 ? "lento" : puntos <= -4 ? "muy_rapido" : puntos <= -2 ? "rapido" : "normal";
  let accion = "Flujo correcto: se pasa a ajustar el ratio (dosis o corte) según la cata.";
  const grueso = nivel === "ahogado" ? "2 pasos" : "1 paso";
  if (nivel === "ahogado" || nivel === "lento") accion = dosis >= CFG.DOSIS_ALTA ? `Dosis alta: baja de ${fmt(dosis)} g a ${fmt(CFG.HABITUAL)} g.` : `Molienda más gruesa: ${grueso} (con ${fmt(dosis)} g, bajar 1 g casi no cambia nada).`;
  if (nivel === "rapido" || nivel === "muy_rapido") accion = dosis < CFG.PREF_MIN ? `Dosis baja: sube de ${fmt(dosis)} g a ${fmt(CFG.HABITUAL)} g.` : `Molienda más fina: ${nivel === "muy_rapido" ? "2 pasos" : "1 paso"}.`;
  return { nivel, puntos, filas, caudal, t0, accion };
}
