/* =========================================================================
   Espresso Lab — frontend (JavaScript sin librerías)

   Secciones:
     1. Utilidades y API
     2. Estado y constantes
     3. Controles del formulario (autocompletado, fecha de tueste, hoy busco, cata)
     4. Vista previa en vivo (taza, ratio, caudal)
     5. Análisis (tarjeta protagonista, diana, medidores)
     6. Guardar / usar sugerencia
     7. ¿Qué buscas?
     8. Historial
     9. Calibración
    10. Ajustes (actualizaciones, paquete completo, mi equipo)
    11. Tema, pestañas y arranque
   ========================================================================= */
"use strict";

/* ---------- 1. Utilidades y API ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const SVGNS = "http://www.w3.org/2000/svg";
const sleep = ms => new Promise(r => setTimeout(r, ms));

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function num(v) {
  if (v === null || v === undefined) return NaN;
  const s = String(v).trim().replace(",", ".");
  return s === "" ? NaN : Number(s);
}
function fmt(n, d = 1) {
  if (!Number.isFinite(n)) return "—";
  return String(Number(n.toFixed(d)));
}
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
const minus = s => String(s || "").toLowerCase();

/* Convierte la respuesta de error del servidor en un Error legible */
function errorDe(res, data) {
  const det = data && data.detail;
  let msg = `Error ${res.status}`;
  if (Array.isArray(det)) msg = det.map(d => (typeof d === "string" ? d : `${(d.loc || []).slice(-1)[0]}: ${d.msg}`)).join(" · ");
  else if (det && typeof det === "object") msg = det.mensaje || msg;
  else if (det) msg = String(det);
  const err = new Error(msg);
  err.detalle = det && typeof det === "object" && !Array.isArray(det) ? det.detalle || "" : "";
  return err;
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) throw errorDe(res, data);
  return data;
}

/* Envía un archivo .zip tal cual (sin librerías extra en el servidor) */
async function enviarZip(path, file) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/zip" }, body: file });
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) throw errorDe(res, data);
  return data;
}

function toast(msg, err = false) {
  const el = document.createElement("div");
  el.className = "toast" + (err ? " err" : "");
  el.innerHTML = `<i></i><span>${esc(msg)}</span>`;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 320); }, err ? 5200 : 3000);
}

function svg(tag, attrs = {}, parent) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (parent) parent.appendChild(el);
  return el;
}
function svgText(parent, x, y, text, attrs = {}) {
  const t = svg("text", { x, y, ...attrs }, parent);
  t.textContent = text;
  return t;
}
/* Ticks "bonitos" para un eje */
function niceTicks(min, max, count = 6) {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || step0;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}
/* Fechas "AAAA-MM-DD" */
function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function diasEntre(desdeISO, hastaISO) {
  const p = s => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desdeISO || "")) return null;
  return Math.round((p(hastaISO) - p(desdeISO)) / 86400000);
}

/* ---------- 2. Estado y constantes ---------- */
const PERFIL_COLOR = {
  "Frutal / cítrico": ["#9fbf8f", "#4f7a5e"],   // v1.10.1: verde salvia suave (v1.9: lima #b5d334, demasiado chillón)
  "Floral / té": ["#c9a2ff", "#7d6bd8"],
  "Equilibrado": ["#e8b86d", "#b86b3a"],
  "Caramelo / nuez": ["#e8a25e", "#a35d2c"],
  "Cacao / chocolate": ["#cf8f66", "#6e3b22"],
};
const color = p => (PERFIL_COLOR[p] || PERFIL_COLOR.Equilibrado)[0];
const TUESTE_COLOR = { Claro: "#c99a5c", Medio: "#8a5a33", Oscuro: "#3a2216" };
const DEFAULTS = { molienda: 10, dosis: 18, tiempo: 28, peso: 36, primeras_gotas: 10 };
const STEPS = { molienda: 1, dosis: 0.5, tiempo: 1, peso: 1, primeras_gotas: 1 };
const INSTRUMENTOS = ["molienda", "dosis", "primeras_gotas", "tiempo", "peso"];
const INTENSIDAD_TXT = ["Ninguno", "Leve", "Media", "Fuerte"];
const CUERPO_TXT = { "-2": "Aguado", "-1": "Ligero", "0": "Equilibrado", "1": "Denso", "2": "Muy denso" };
const FLUJO_TXT = { gota: "gota a gota", fino: "fino y lento", normal: "normal", rapido: "rápido y grueso", irregular: "irregular / salpica" };
const COLOR_TXT = { oscuro: "oscuro", marron: "marrón", claro: "claro pronto" };
const GRUMOS_TXT = { suelto: "suelto", algunos: "algunos grumos", muchos: "muchos grumos" };

/* Defecto tal como se elige en pantalla (igual que core/cata.py · tipo_defecto) */
function tipoDefecto(s) {
  if (s.canalizacion) return "agrio_aspero";
  if (s.defecto === "Agrio") return "agrio";
  if (s.defecto === "Áspero / astringente") return "aspero";
  if (s.plano) return "plano";
  return "ninguno";
}
const DEFECTO_TXT = { ninguno: "Sin defectos", agrio: "Agrio", aspero: "Áspero", plano: "Plano / sin nota", agrio_aspero: "Agrio y áspero a la vez" };
const cuerpoAceptable = c => c >= -1 && c <= 1;
const esLimpio = s => tipoDefecto(s) === "ninguno" && cuerpoAceptable(s.cuerpo);

/* v1.14 · datos para el motor estadístico. Si la API (o datos-locales.js del móvil) aún no los da, estos. */
const PROCESOS_DEF = ["Lavado", "Natural", "Honey", "Anaeróbico", "Otro"];
const ESCALAS_DEF = ["acidez", "dulzor", "amargor", "claridad", "balance"];
const ESCALA_TXT = { acidez: "Acidez", dulzor: "Dulzor", amargor: "Amargor", claridad: "Claridad", balance: "Balance" };
const SABOR_VACIO = { acidez: 0, dulzor: 0, amargor: 0, claridad: 0, balance: 0 };
const escalas = () => (state.meta && state.meta.escalas_sabor) || ESCALAS_DEF;
const hayMC = () => typeof ModeloCalc !== "undefined";
const nuevoUid = () => (hayMC() && ModeloCalc.nuevoUid ? ModeloCalc.nuevoUid() : "");
const REC_ORIGEN_TXT = { modelo: "la predicción", reglas: "la estimación", teorica: "la estimación", mejor: "tu mejor receta",
  experimento: "el experimento", siguiente: "el siguiente shot", otra: "una receta que funcionó", sugerencia: "la sugerencia", buscar: "¿Qué buscas?" };

const formVacio = () => ({
  cafe: "", origen: "", tueste: "Medio", perfil: "Equilibrado", notas_esperadas: "", fecha_tueste: "",
  proceso: "", variedad: "", ...SABOR_VACIO, uid: nuevoUid(), rec: null,
  molienda: "", dosis: "", tiempo: "", peso: "",
  defecto: "Ninguno", intensidad: 0, cuerpo: 0, gusto: 3, notas_cata: [],
  plano: false, canalizacion: false, notas: "", corte_manual: false,
  primeras_gotas: "", flujo: "normal", color_final: "marron", grumos: "algunos",
  transicion: false, purgado: false, molienda_anterior: 0,
});
const CATA_VACIA = { tiempo: "", peso: "", defecto: "Ninguno", intensidad: 0, cuerpo: 0, gusto: 3,
                     notas_cata: [], plano: false, canalizacion: false, notas: "",
                     primeras_gotas: "", flujo: "normal", color_final: "marron", grumos: "algunos",
                     transicion: false, purgado: false, ...SABOR_VACIO };
/* ¿Se puede cortar a mano? Solo con la máquina que para sola y la opción activada en Mi equipo */
const puedeCortar = () => esVolumetrico() && !!state.meta.puedo_cortar;
const textoCorte = (g, s) => `corta a ≈ ${fmt(g, 0)} g${Number.isFinite(s) ? ` (~${fmt(s, 0)} s)` : ""}`;

const state = {
  meta: null,
  cafes: [],
  form: formVacio(),
  objetivos: null,
  analysis: null,
  past: [],
  reqId: 0,
  targetMsg: null,
  acIndex: -1,          // elemento resaltado en la lista de cafés
  appliedCafe: null,    // último café cuyos datos se han rellenado
  bus: { objetivo: "Cacao / chocolate", cafe: null, tueste: "" },
  busReq: 0,
  histFilter: null,
  calCafe: null,
  updFile: null,        // paquete de actualización elegido
  equipo: null,         // ajustes de "Mi equipo" en edición
  reco: null,           // v1.9: receta recomendada para el café y lo que buscas
  recoReq: 0,
  detalle: null,        // v1.9: shot abierto en el historial
};
const esVolumetrico = () => state.meta && state.meta.modo_maquina === "volumetrico";

/* ---------- 3. Controles del formulario ---------- */
function buildControls() {
  const m = state.meta;

  // Tueste
  $("#tueste").innerHTML = m.tuestes.map(t =>
    `<button type="button" data-v="${esc(t)}"><span class="bean" style="background:${TUESTE_COLOR[t] || "#8a5a33"}"></span>${esc(t)}</button>`).join("");
  // Hoy busco
  $("#perfil").innerHTML = Object.keys(m.perfiles).map(p =>
    `<button type="button" class="chip" data-v="${esc(p)}" style="--c:${color(p)}"><i></i>${esc(p)}</button>`).join("");
  // ¿Qué notaste? (varias)
  $("#notasCata").classList.add("multi");
  $("#notasCata").innerHTML = m.notas.map(n =>
    `<button type="button" class="chip" data-v="${esc(n)}" style="--c:${color(n)}" aria-pressed="false"><i></i>${esc(n)}</button>`).join("");
  // Defecto: Agrio / Áspero / Ninguno como siempre; debajo, «Plano» y «Agrio y áspero a la vez».
  // Se elige UNO solo (los cinco botones funcionan como un único selector).
  $("#defecto").innerHTML = m.defectos.map(d =>
    `<button type="button" data-v="${esc(d)}">${esc(d === "Áspero / astringente" ? "Áspero" : d)}</button>`).join("");
  // ¿Te ha gustado? (granos 0-5)
  $("#gusto").innerHTML = [0, 1, 2, 3, 4, 5].map(v =>
    `<button type="button" data-v="${v}" class="${v === 0 ? "zero" : ""}" aria-label="Te ha gustado ${v} de 5">
      <svg viewBox="0 0 26 30"><ellipse cx="13" cy="15" rx="8.5" ry="12" transform="rotate(20 13 15)"/>
      <path d="M9.5 5.5c4.5 5 2 13 7 19" fill="none" stroke-width="1.8" stroke-linecap="round"/></svg>${v}</button>`).join("");

  aplicarMeta();
  buildDatosV114();

  const opciones = {
    flowChoice: [["gota","Gota a gota"],["fino","Fino y lento"],["normal","Normal"],["rapido","Rápido y grueso"],["irregular","Irregular / salpica"]],
  };   // v1.13: sin «Color final» ni «Cómo es el café molido» (no cambiaban ninguna decisión)
  for(const [id,items] of Object.entries(opciones)) {
    $("#"+id).innerHTML=items.map(([v,t])=>`<button class="chip" type="button" data-v="${v}">${t}</button>`).join("");
    $("#"+id).addEventListener("click",e=>{const b=e.target.closest("button[data-v]");if(!b)return;
      state.form[{flowChoice:"flujo"}[id]]=b.dataset.v;
      syncUI();onFormChange(id);});
  }
  $("#molAnterior").addEventListener("input", e => {
    const v = num(e.target.value);
    state.form.molienda_anterior = Number.isFinite(v) && v > 0 ? v : 0;
    pintarTransicion(); onFormChange("molienda_anterior");
  });
  for(const key of ["transicion","purgado"]){$("#"+key).addEventListener("change",e=>{
    state.form[key]=e.target.checked;if(key==="purgado"&&e.target.checked)state.form.transicion=false;
    syncUI();onFormChange(key);});}

  // Eventos: selectores de un valor
  const single = (sel, key, cast = v => v) => {
    $(sel).addEventListener("click", e => {
      const b = e.target.closest("button[data-v]");
      if (!b) return;
      state.form[key] = cast(b.dataset.v);
      syncUI();
      onFormChange(key);
    });
  };
  single("#tueste", "tueste");
  single("#perfil", "perfil");
  single("#cuerpo", "cuerpo", Number);
  const elegirDefecto = e => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    setDefecto({ "Ninguno": "ninguno", "Agrio": "agrio", "Áspero / astringente": "aspero" }[b.dataset.v] || b.dataset.v);
    syncUI();
    onFormChange("defecto");
  };
  $("#defecto").addEventListener("click", elegirDefecto);
  $("#defecto2").addEventListener("click", elegirDefecto);
  // Intensidad: barra de 4 posiciones (0 ninguno · 1 leve · 2 media · 3 fuerte)
  $("#intensidad").addEventListener("input", e => {
    const f = state.form;
    f.intensidad = tipoDefecto(f) === "ninguno" ? 0 : clamp(Number(e.target.value), 1, 3);
    syncUI();
    onFormChange("intensidad");
  });
  single("#gusto", "gusto", Number);
  single("#corte", "corte_manual", v => v === "true");

  // Notas de cata: se pueden marcar varias
  $("#notasCata").addEventListener("click", e => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    const lista = state.form.notas_cata, v = b.dataset.v;
    state.form.notas_cata = lista.includes(v) ? lista.filter(x => x !== v) : [...lista, v];
    syncUI();
    onFormChange("notas_cata");
  });

  // Textos
  const texts = { origen: "origen", notasEsp: "notas_esperadas", notas: "notas" };
  for (const [id, key] of Object.entries(texts)) {
    $("#" + id).addEventListener("input", e => { state.form[key] = e.target.value; if (key === "notas_esperadas") pintarTostador(); onFormChange(key); });
  }
  bindCafeAutocomplete();

  // Fecha de tueste
  const ft = $("#fechaTueste");
  ft.max = hoyISO();
  ft.addEventListener("input", () => { state.form.fecha_tueste = ft.value; actualizarEdad(); onFormChange("fecha_tueste"); });

  // Instrumentos numéricos (v1.9: también el tiempo de infusión = primeras gotas)
  for (const key of INSTRUMENTOS) {
    const input = $("#" + key);
    input.addEventListener("input", () => { state.form[key] = input.value; onFormChange(key); });
    input.addEventListener("keydown", e => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); stepValue(key, e.key === "ArrowUp" ? 1 : -1); }
    });
  }
  $$(".inst").forEach(inst => {
    inst.addEventListener("click", e => {
      const b = e.target.closest(".stp");
      if (b) stepValue(inst.dataset.key, Number(b.dataset.d));
    });
  });

  $("#recoBody").addEventListener("click", e => {
    const b = e.target.closest("button[data-pan]");
    const p = state.reco && state.reco.panel;
    if (!b || !p) return;
    const x = recetaDelPanel(p, b.dataset.pan);
    const origen = { est: x && x.origen, mejor: "mejor", exp: "experimento", sig: "siguiente" }[b.dataset.pan] || "otra";   // v1.14
    if (x) aplicarReceta(x, PANEL_MSG[b.dataset.pan] || `Receta cargada (${x.gusto}/5 · ${perfilesTxt(x)})`, origen);
  });
  $("#saveBtn").addEventListener("click", guardar);
  $("#applyBtn").addEventListener("click", usarSugerencia);
}

/* v1.14 · Proceso, variedad y perfil de sabor. Si el index.html (p. ej. el del móvil antiguo) no tiene
   estos campos, no se pinta nada y los shots se guardan como siempre. */
function buildDatosV114() {
  const m = state.meta, f = () => state.form;
  const proc = $("#proceso");
  if (proc) {
    proc.innerHTML = (m.procesos || PROCESOS_DEF).map(p => `<button type="button" data-v="${esc(p)}">${esc(p)}</button>`).join("");
    proc.addEventListener("click", e => {
      const b = e.target.closest("button[data-v]");
      if (!b) return;
      f().proceso = f().proceso === b.dataset.v ? "" : b.dataset.v;   // tocar otra vez = sin indicar
      syncUI(); onFormChange("proceso");
    });
  }
  const varInp = $("#variedad");
  if (varInp) {
    $("#variedadesList").innerHTML = (m.variedades || []).map(v => `<option value="${esc(v)}">`).join("");
    varInp.addEventListener("input", () => { f().variedad = varInp.value; onFormChange("variedad"); });
  }
  const sab = $("#sabor");
  if (sab) {
    sab.innerHTML = escalas().map(k => `<div class="sabor-row"><span>${esc(ESCALA_TXT[k] || k)}</span>
      <div class="seg" data-escala="${k}" role="group" aria-label="${esc(ESCALA_TXT[k] || k)} de 1 a 5">
        ${[1, 2, 3, 4, 5].map(v => `<button type="button" data-v="${v}" aria-label="${esc(ESCALA_TXT[k] || k)} ${v}">${v}</button>`).join("")}
      </div></div>`).join("");
    sab.addEventListener("click", e => {
      const b = e.target.closest("button[data-v]"), g = b && b.closest("[data-escala]");
      if (!g) return;
      const k = g.dataset.escala, v = Number(b.dataset.v);
      f()[k] = f()[k] === v ? 0 : v;
      syncUI(); onFormChange(k);
    });
  }
}

/* v1.14 · ¿Estás haciendo la receta que cargaste? (se guarda con el shot: receta_seguida) */
function pintarRecSeguida() {
  const el = $("#recSeguida"), f = state.form, r = f.rec;
  if (!el) return;
  el.hidden = !r;
  if (!r) return;
  const sigue = hayMC() ? ModeloCalc.recetaSeguida({ molienda: num(f.molienda), dosis: num(f.dosis),
    corte_manual: puedeCortar() && f.corte_manual, rec_molienda: r.molienda, rec_dosis: r.dosis, rec_corte: r.corte }) : true;
  el.className = "rec-seguida " + (sigue ? "ok" : "cambiada");
  const txt = `molienda ${fmt(r.molienda, 2)} · ${fmt(r.dosis)} g${r.corte ? " · ✂" : ""}`;
  el.innerHTML = sigue ? `Sigues ${esc(REC_ORIGEN_TXT[r.origen] || "la receta cargada")}: <b>${txt}</b>`
    : `Has cambiado ${esc(REC_ORIGEN_TXT[r.origen] || "la receta cargada")} (<b>${txt}</b>): se guardará como receta propia`;
}

/* Textos que dependen de "Mi equipo" (modo de máquina y molino) */
function aplicarMeta() {
  const m = state.meta, vol = esVolumetrico();
  STEPS.molienda = m.paso_molienda || 1;
  $("#grindHint").textContent = m.numero_alto_es_grueso ? "molienda: − más fino · + más grueso" : "molienda: − más grueso · + más fino";
  $('.inst[data-key="peso"] .inst-l').textContent = "Peso húmedo";
  $('.inst[data-key="peso"] .inst-u').textContent = vol ? "g · la máquina para sola" : "g líquido";
  DEFAULTS.primeras_gotas = m.primeras_gotas_defecto || 10;
  $("#modeTag").hidden = !vol;
  $("#objLbl").textContent = vol ? "ratio objetivo" : "peso objetivo";
  $("#corteField").hidden = !puedeCortar();
  if (!puedeCortar()) state.form.corte_manual = false;
  etiquetaPeso();
}

/* El peso es un resultado si la máquina para sola; si lo cortaste tú, es lo que hay en la taza */
function etiquetaPeso() {
  if (!esVolumetrico()) return;
  const cortado = state.form.corte_manual;
  $('.inst[data-key="peso"] .inst-l').textContent = "Peso húmedo";
  $('.inst[data-key="peso"] .inst-u').textContent = cortado ? "g · lo cortaste tú" : "g · la máquina para sola";
}

function stepValue(key, dir) {
  const cur = num(state.form[key]);
  const base = Number.isFinite(cur) ? cur : DEFAULTS[key];
  const next = Number.isFinite(cur) ? base + dir * STEPS[key] : base;
  state.form[key] = fmt(Math.max(0, next), 2);
  $("#" + key).value = state.form[key];
  onFormChange(key);
}

/* Un solo defecto a la vez. Se guarda con los campos de siempre (defecto, plano, canalizacion)
   para que los CSV antiguos y el móvil sigan siendo compatibles. */
function setDefecto(tipo) {
  const f = state.form;
  f.defecto = tipo === "agrio" ? "Agrio" : tipo === "aspero" ? "Áspero / astringente" : "Ninguno";
  f.plano = tipo === "plano";
  f.canalizacion = tipo === "agrio_aspero";
  f.intensidad = tipo === "ninguno" ? 0 : clamp(Number(f.intensidad) || 1, 1, 3);
}

/* v1.13 · «Vienes de X»: el último número que se molió (de cualquier café). Editable. */
function ultimaMoliendaMolino() {
  const us = (state.cafes || []).map(c => c.ultimo).filter(u => u && u.fecha);
  if (!us.length) return null;
  return us.reduce((a, b) => (b.fecha > a.fecha ? b : a)).molienda;
}
function pintarTransicion() {
  const f = state.form, row = $("#transRow");
  if (!row) return;
  row.hidden = !f.transicion;
  const ant = Number(f.molienda_anterior), nueva = num(f.molienda);
  const inp = $("#molAnterior");
  if (document.activeElement !== inp) inp.value = ant > 0 ? fmt(ant, 2) : "";
  if (!(ant > 0) || !Number.isFinite(nueva) || ant === nueva) { $("#transTxt").textContent = "Indica de qué número vienes."; return; }
  const grueso = (ant > nueva) === !!(state.meta && state.meta.numero_alto_es_grueso);
  const ef = ant + 0.5 * (nueva - ant);
  $("#transTxt").innerHTML = `Vienes de <b>más ${grueso ? "grueso" : "fino"}</b>: este shot cuenta como <b>${fmt(ef, 2)}</b> y pesa la mitad al aprender.`;
}

function syncUI() {
  const f = state.form;
  const mark = (sel, val) => $$(sel + " button[data-v]").forEach(b => b.classList.toggle("on", b.dataset.v === String(val)));
  mark("#tueste", f.tueste);
  mark("#perfil", f.perfil);
  const tipo = tipoDefecto(f);
  mark("#defecto", { ninguno: "Ninguno", agrio: "Agrio", aspero: "Áspero / astringente" }[tipo] || "-");
  mark("#defecto2", tipo);
  mark("#cuerpo", f.cuerpo);
  for(const [id,key] of [["flowChoice","flujo"]])
    $$("#"+id+" button").forEach(b=>b.classList.toggle("on",b.dataset.v===f[key]));
  $("#transicion").checked=f.transicion;$("#purgado").checked=f.purgado;
  pintarTransicion();
  renderFlow();
  mark("#corte", f.corte_manual);
  etiquetaPeso();
  $$("#notasCata button").forEach(b => {
    const on = f.notas_cata.includes(b.dataset.v);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    // marca cuál es la nota que buscas
    const ya = b.querySelector(".goal");
    if (b.dataset.v === f.perfil && !ya) b.insertAdjacentHTML("beforeend", '<span class="goal">buscas</span>');
    if (b.dataset.v !== f.perfil && ya) ya.remove();
  });
  // Intensidad: sin defecto, la barra queda a la izquierda y bloqueada
  const sinDef = tipo === "ninguno";
  if (sinDef) f.intensidad = 0;
  const rng = $("#intensidad");
  rng.disabled = sinDef;
  rng.value = f.intensidad;
  rng.style.setProperty("--p", (f.intensidad / 3 * 100) + "%");
  rng.setAttribute("aria-valuetext", INTENSIDAD_TXT[f.intensidad]);
  $("#intensidadTxt").textContent = INTENSIDAD_TXT[f.intensidad];
  $$("#intensityField .range-ticks span").forEach((s, i) => s.classList.toggle("on", i === f.intensidad));
  $("#intensityField").classList.toggle("off", sinDef);
  $$("#gusto button").forEach(b => b.classList.toggle("on", Number(b.dataset.v) <= f.gusto && Number(b.dataset.v) > 0 || (f.gusto === 0 && b.dataset.v === "0")));
  for (const k of INSTRUMENTOS) if ($("#" + k).value !== String(f[k])) $("#" + k).value = f[k];
  $("#cafe").value = f.cafe; $("#origen").value = f.origen;
  $("#notasEsp").value = f.notas_esperadas; $("#notas").value = f.notas;
  $("#fechaTueste").value = f.fecha_tueste;
  // v1.14
  mark("#proceso", f.proceso);
  if ($("#variedad") && $("#variedad").value !== f.variedad) $("#variedad").value = f.variedad;
  $$("#sabor [data-escala]").forEach(g => $$("button", g).forEach(b => b.classList.toggle("on", Number(b.dataset.v) === f[g.dataset.escala])));
  if ($("#saborRes")) {
    const hechas = escalas().filter(k => f[k] > 0);
    $("#saborRes").textContent = hechas.length ? hechas.map(k => `${ESCALA_TXT[k] || k} ${f[k]}`).join(" · ") : "sin valorar";
  }
  pintarRecSeguida();
  actualizarEdad();
  pintarTostador();
  setAccent(f.perfil);
}

/* «El tostador dice: …» bajo Hoy busco, para no confundir las dos cosas */
function pintarTostador() {
  const el = $("#roasterHint");
  const notas = state.form.notas_esperadas.split(/[,;/]+/).map(s => s.trim()).filter(Boolean);
  el.hidden = !notas.length;
  el.innerHTML = notas.length ? `<b>El tostador dice</b>${notas.map(n => `<span>${esc(n)}</span>`).join("")}` : "";
}

function setAccent(perfil) {
  const [a, b] = PERFIL_COLOR[perfil] || PERFIL_COLOR.Equilibrado;
  document.documentElement.style.setProperty("--accent", a);
  document.documentElement.style.setProperty("--accent-2", b);
}

/* Etiqueta "hace N días" junto a la fecha de tueste */
function actualizarEdad() {
  const el = $("#tuesteEdad"), f = state.form.fecha_tueste;
  const dias = diasEntre(f, hoyISO());
  if (dias === null) { el.textContent = ""; el.className = "age"; return; }
  const m = state.meta || {};
  if (dias < 0) { el.textContent = "fecha futura"; el.className = "age old"; return; }
  el.textContent = dias === 0 ? "tostado hoy" : `hace ${dias} ${dias === 1 ? "día" : "días"}`;
  el.className = "age " + (dias < (m.cafe_fresco_dias ?? 4) ? "fresh" : dias > (m.cafe_pasado_dias ?? 35) ? "old" : "ok");
}

const reloadPast = debounce(async () => {
  const cafe = state.form.cafe.trim();
  state.past = cafe ? await api("/api/shots?cafe=" + encodeURIComponent(cafe)).catch(() => []) : [];
  await cargarPrevia();
  renderTarget();
}, 300);

/* v1.15: punto de partida jerárquico de la diana (necesita TODOS los shots: lo calcula el servidor) */
async function cargarPrevia() {
  const f = state.form, cafe = (f.cafe || "").trim();
  if (!cafe || !f.tueste || !f.perfil) { state.dianaPrev = null; return; }
  const q = `cafe=${encodeURIComponent(cafe)}&tueste=${encodeURIComponent(f.tueste)}&perfil=${encodeURIComponent(f.perfil)}`;
  const r = await api("/api/diana?" + q).catch(() => null);
  state.dianaPrev = r ? r.previa : null;
}

async function refreshObjetivos() {
  const f = state.form;
  state.objetivos = await api(`/api/objetivos?tueste=${encodeURIComponent(f.tueste)}&perfil=${encodeURIComponent(f.perfil)}`).catch(() => null);
  await cargarPrevia();
}

async function onFormChange(key) {
  if(key==="molienda" && state.form.molienda_anterior>0){
    const changed=Number(state.form.molienda)!==Number(state.form.molienda_anterior);
    state.form.transicion=changed&&!state.form.purgado;
    $("#transicion").checked=state.form.transicion;
  }
  renderFlow();
  pintarRecSeguida();   // v1.14
  if (key === "cafe" || key === "perfil" || key === "fecha_tueste") scheduleReco();
  if (key === "tueste" || key === "perfil") await refreshObjetivos();
  if (key === "cafe") reloadPast();
  updateLive();
  scheduleAnalyze();
}

/* ----- Autocompletado del nombre del café -----
   Reconoce el café aunque cambien mayúsculas, tildes o espacios.
   Al elegirlo rellena los datos del café (origen, tueste, notas del tostador, fecha de tueste)
   y lo que buscaste la última vez; si la receta está vacía, también la molienda y dosis del último shot. */
function norm(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
function cafeExacto(texto) {
  const k = norm(texto);
  return k ? state.cafes.find(c => norm(c.nombre) === k) || null : null;
}
function coincidencias(texto) {
  const k = norm(texto);
  return state.cafes
    .map(c => ({ c, pos: norm(c.nombre).indexOf(k) }))
    .filter(x => !k || x.pos >= 0)
    .sort((a, b) => (b.pos === 0) - (a.pos === 0) || b.c.n - a.c.n)   // primero los que empiezan igual, luego los más usados
    .slice(0, 8).map(x => x.c);
}
function resaltar(nombre, texto) {
  const k = norm(texto);
  if (!k) return esc(nombre);
  const i = norm(nombre).indexOf(k);
  if (i < 0 || norm(nombre).length !== nombre.length) return esc(nombre);
  return esc(nombre.slice(0, i)) + "<mark>" + esc(nombre.slice(i, i + k.length)) + "</mark>" + esc(nombre.slice(i + k.length));
}

function renderCafeList(abrir = true) {
  const list = $("#cafeList"), input = $("#cafe");
  const items = coincidencias(input.value);
  if (!abrir || !state.cafes.length || (!items.length && !input.value.trim())) {
    list.hidden = true; input.setAttribute("aria-expanded", "false"); return;
  }
  state.acIndex = Math.min(state.acIndex, items.length - 1);
  list.innerHTML = items.length ? items.map((c, i) => {
    const u = c.ultimo;
    return `<li class="ac-item ${i === state.acIndex ? "on" : ""}" role="option" id="ac-${i}" data-i="${i}" style="--c:${color(c.perfil)}"
              aria-selected="${i === state.acIndex}">
      <span class="dot"></span><b>${resaltar(c.nombre, input.value)}</b><span class="n">${c.n} shot${c.n === 1 ? "" : "s"}</span>
      <span class="sub">${esc([c.origen, c.tueste, c.notas_esperadas].filter(Boolean).join(" · "))} · último: molienda ${fmt(u.molienda, 2)}, ${fmt(u.dosis)} g</span>
    </li>`;
  }).join("") : `<li class="ac-empty">Café nuevo: se creará al guardar el primer shot.</li>`;
  list.hidden = false;
  input.setAttribute("aria-expanded", "true");
  if (state.acIndex >= 0) input.setAttribute("aria-activedescendant", "ac-" + state.acIndex);
  else input.removeAttribute("aria-activedescendant");
  list._items = items;
}

function actualizarBadge() {
  const badge = $("#cafeBadge"), txt = $("#cafe").value.trim();
  const c = cafeExacto(txt);
  if (!txt) { badge.hidden = true; return; }
  badge.hidden = false;
  badge.className = "ac-badge " + (c ? "known" : "new");
  badge.textContent = c ? `Café conocido · ${c.n} ${c.n === 1 ? "shot guardado" : "shots guardados"}` : "Café nuevo";
}

function elegirCafe(c, avisar = true) {
  const f = state.form;
  f.cafe = c.nombre;   // usa el nombre tal como está guardado
  Object.assign(f, { origen: c.origen, tueste: c.tueste, perfil: c.perfil,
                     notas_esperadas: c.notas_esperadas, fecha_tueste: c.fecha_tueste || "",
                     proceso: c.proceso || "", variedad: c.variedad || "" });
  const recetaVacia = !String(f.molienda).trim() && !String(f.dosis).trim();
  if (recetaVacia) Object.assign(f, { molienda: fmt(c.ultimo.molienda, 2), dosis: fmt(c.ultimo.dosis, 2) });
  state.form.molienda_anterior = ultimaMoliendaMolino() ?? c.ultimo.molienda;   // v1.13: lo que hay en el molino
  state.appliedCafe = c.nombre;
  syncUI();
  renderCafeList(false);
  actualizarBadge();
  reloadPast();
  scheduleReco();
  refreshObjetivos().then(() => { updateLive(); scheduleAnalyze(); });
  if (avisar) toast(recetaVacia
    ? `«${c.nombre}» cargado · último shot: molienda ${f.molienda}, ${f.dosis} g`
    : `Datos de «${c.nombre}» cargados (tu receta no se ha tocado)`);
}

function bindCafeAutocomplete() {
  const input = $("#cafe"), list = $("#cafeList");
  input.addEventListener("input", () => {
    state.form.cafe = input.value;
    if (state.appliedCafe && norm(input.value) !== norm(state.appliedCafe)) state.appliedCafe = null;
    state.acIndex = -1;
    renderCafeList();
    actualizarBadge();
    onFormChange("cafe");
  });
  input.addEventListener("focus", () => renderCafeList());
  input.addEventListener("keydown", e => {
    const items = list._items || [];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (list.hidden) { renderCafeList(); return; }
      e.preventDefault();
      const d = e.key === "ArrowDown" ? 1 : -1;
      state.acIndex = items.length ? (state.acIndex + d + items.length) % items.length : -1;
      renderCafeList();
    } else if (e.key === "Enter") {
      // Enter elige la sugerencia marcada o, si no hay ninguna marcada, la primera de la lista
      const c = items[state.acIndex] || (!list.hidden && items[0]) || cafeExacto(input.value);
      if (c) { e.preventDefault(); elegirCafe(c); }
    } else if (e.key === "Escape") {
      renderCafeList(false);
    }
  });
  // mousedown (no click) para que el input no pierda el foco antes de elegir
  list.addEventListener("mousedown", e => {
    const li = e.target.closest(".ac-item");
    if (!li) return;
    e.preventDefault();
    elegirCafe(list._items[Number(li.dataset.i)]);
  });
  input.addEventListener("blur", () => {
    renderCafeList(false);
    const c = cafeExacto(input.value);
    if (c && state.appliedCafe !== c.nombre) elegirCafe(c);
  });
}

/* ---------- 4. Vista previa en vivo (vaso + chorro) ---------- */
function updateLive() {
  const f = state.form;
  const d = num(f.dosis), p = num(f.peso), t = num(f.tiempo), t0 = num(f.primeras_gotas);
  const ratio = d > 0 && p > 0 ? p / d : NaN;
  // Caudal: desde las primeras gotas si se midió el tiempo de infusión; si no, como en la v1.6
  const desdeGotas = Number.isFinite(t0) && t0 > 0 && t > t0;
  const caudal = p > 0 && t > 0 ? p / (desdeGotas ? t - t0 : t) : NaN;
  const obj = state.objetivos;
  const pesoObj = d > 0 && obj ? d * obj.ratio_obj : NaN;

  $("#ratioOut").textContent = Number.isFinite(ratio) ? "1:" + ratio.toFixed(2) : "—";
  $("#caudalOut").textContent = Number.isFinite(caudal) ? caudal.toFixed(2) : "—";
  $("#caudalLbl").textContent = desdeGotas ? "g/s desde 1.ª gota" : "g/s caudal";
  if (esVolumetrico()) $("#objOut").textContent = obj ? "1:" + obj.ratio_obj : "—";   // el peso no se elige
  else $("#objOut").textContent = Number.isFinite(pesoObj) ? fmt(pesoObj) + " g" : "—";

  // Vaso: el nivel objetivo es la línea; el líquido sube según peso / objetivo
  const top = 68, bottom = 128, targetY = 84;
  const frac = Number.isFinite(pesoObj) && p > 0 ? p / pesoObj : 0;
  const y = clamp(bottom - frac * (bottom - targetY), top - 4, bottom + 2);
  state.cupY = p > 0 ? y : null;
  $("#cupFill").setAttribute("y", y);
  $("#cupTarget").setAttribute("y1", targetY); $("#cupTarget").setAttribute("y2", targetY);
  $("#cupWave").setAttribute("d", p > 0 ? `M20 ${y} q 12 -4 24 0 t 24 0 t 24 0 t 24 0 v 4 h -96z` : "");
  renderFlow();
}

/* ---------- 5. Análisis ---------- */
/* Chorro dentro del vaso (v1.9): una sola imagen. Representa lo que TÚ observaste
   (tipo de chorro y color final); no mide el flujo. */
const COLOR_CHORRO = { oscuro: ["#46220e", "#5f3016"], marron: ["#4a2611", "#8a5228"], claro: ["#8a5a2e", "#d2a46c"] };
function renderFlow() {
  const f = state.form, g = $("#cupStream"), sp = $("#cupSplash");
  if (!g) return;
  const [c1, c2] = COLOR_CHORRO[f.color_final] || COLOR_CHORRO.marron;
  $("#streamTop").setAttribute("stop-color", c1);
  $("#streamBot").setAttribute("stop-color", c2);
  const x = 65, y0 = 23.5, yEnd = (state.cupY ?? 126) + 1, fall = yEnd - y0;
  // forma ahusada: ancho arriba (a) y abajo (b), con un leve desvío lateral (dx)
  const cono = (a, b, dx = 0, cls = "") => {
    const cx = x + dx / 2;
    return `<path class="st ${cls}" d="M${x - a / 2} ${y0} C ${x - a / 2} ${y0 + fall * .45}, ${cx + dx / 2 - b / 2} ${yEnd - fall * .3}, ${x + dx - b / 2} ${yEnd}
      L ${x + dx + b / 2} ${yEnd} C ${cx + dx / 2 + b / 2} ${yEnd - fall * .3}, ${x + a / 2} ${y0 + fall * .45}, ${x + a / 2} ${y0} Z" fill="url(#streamG)"/>`;
  };
  const brillo = (w, dx = 0) => `<path class="st-glint" d="M${x - w * .18} ${y0 + 2} Q ${x - w * .18 + dx * .4} ${y0 + fall * .6} ${x + dx - w * .12} ${yEnd - 2}" stroke-width="${Math.max(.6, w * .16)}"/>`;
  const gotas = [0, 1, 2].map(i => `<ellipse class="drip" cx="${x}" cy="${y0 + 2}" rx="2.1" ry="2.8" fill="${c2}" style="--fall:${fall - 2}px;animation-delay:${i * .55}s"/>`).join("");
  const formas = {
    gota: `<ellipse cx="${x}" cy="${y0 + 1.6}" rx="1.9" ry="2.4" fill="${c1}"/>` + gotas,
    fino: cono(2.2, 1.3) + brillo(2.2),
    normal: cono(4.6, 3.2) + brillo(4.6),
    rapido: cono(8.6, 7) + brillo(8.6),
    irregular: cono(3.6, 2.4, -7) + cono(2.2, 1.6, 8, "thin") + brillo(3.6, -7) +
      `<circle cx="${x + 13}" cy="${y0 + fall * .55}" r="1.3" fill="${c2}"/><circle cx="${x - 14}" cy="${y0 + fall * .72}" r="1.1" fill="${c2}"/><circle cx="${x + 17}" cy="${y0 + fall * .8}" r=".9" fill="${c2}"/>`,
  };
  g.innerHTML = formas[f.flujo] || formas.normal;
  g.classList.toggle("idle", state.cupY == null);
  // ondas donde el chorro toca el café
  const anchoOnda = { gota: 3, fino: 4, normal: 6, rapido: 10, irregular: 8 }[f.flujo] || 6;
  sp.innerHTML = state.cupY == null ? "" :
    `<ellipse class="ripple" cx="${f.flujo === "irregular" ? x - 3 : x}" cy="${state.cupY + 1}" rx="${anchoOnda}" ry="1.4"/>` +
    `<ellipse class="ripple r2" cx="${f.flujo === "irregular" ? x - 3 : x}" cy="${state.cupY + 1}" rx="${anchoOnda}" ry="1.4"/>`;

  const t = num(f.tiempo), t0 = num(f.primeras_gotas);
  const medido = Number.isFinite(t0) && t0 > 0;
  $("#flowLevel").textContent = "Chorro " + (FLUJO_TXT[f.flujo] || "normal");
  $("#flowRate").textContent = medido && t > t0
    ? `Infusión ${fmt(t0, 0)} s · extracción ${fmt(t - t0, 0)} s desde la primera gota.`
    : "Apunta el tiempo de infusión para calcular el caudal desde la primera gota.";
}

/* ---------- 4b. Receta recomendada (v1.9, v1.11) ----------
   Entre «Hoy busco» y «Receta». La calcula el servidor (core/recomendador.py · receta_recomendada):
   v1.11: «prediccion» (centro de la diana de «Hoy busco») arriba y «mejor» (lo mejor real) debajo. */
const scheduleReco = debounce(cargarReco, 250);

async function cargarReco() {
  const f = state.form, id = ++state.recoReq;
  const q = new URLSearchParams({ perfil: f.perfil });
  const cafe = cafeExacto(f.cafe);
  if (cafe) q.set("cafe", cafe.nombre);
  if (f.fecha_tueste) q.set("fecha_tueste", f.fecha_tueste);
  let r = null;
  try { r = cafe ? await api("/api/receta_recomendada?" + q) : null; } catch { r = null; }
  if (id !== state.recoReq) return;
  state.reco = r;
  renderReco();
  renderTarget();   // v1.18: la diana dibuja la zona de la predicción
}

/* v1.13 · Panel común de Dial-in › «Receta recomendada» y de «¿Qué buscas?» (recomendador.py ·
   panel_recetas). Arriba, la PREDICCIÓN del modelo para el perfil y el café, con su margen; debajo, tu
   mejor receta real y un experimento opcional; al final, «Otras recetas que funcionaron». */
const ORIGEN_TXT = { modelo: "Predicción para", reglas: "Estimación para", teorica: "Estimación para" };
const ICONO_CARGAR = `<svg viewBox="0 0 24 24"><path d="M4 12h14M13 6l6 6-6 6"/></svg>`;

function perfilesTxt(x) {
  return x.notas.length ? x.notas.join(", ") : x.perfil_buscado === "Equilibrado" ? "Equilibrado" : "sin nota marcada";
}
function tagsPerfil(x) {
  const ps = x.notas.length ? x.notas : [x.perfil_buscado === "Equilibrado" ? "Equilibrado" : null];
  return ps.map(p => p ? `<span class="ptag" style="--c:${color(p)}"><i></i>${esc(p)}</span>`
                       : `<span class="ptag none">sin nota marcada</span>`).join("");
}
const recetaLinea = x => `${fmt(x.molienda, 2)} · ${fmt(x.dosis)} g → ${x.corte ? "✂ " : ""}${fmt(x.peso, 0)} g · 1:${Number(x.ratio).toFixed(2)} · ~${fmt(x.tiempo, 0)} s`;
function palancaTxt(x) {
  if (x.palanca === "dosis") return `Dosis ${fmt(x.de)} → ${fmt(x.a)} g`;
  if (x.palanca === "molienda") {
    const grueso = (x.a > x.de) === !!(state.meta && state.meta.numero_alto_es_grueso);
    return `Molienda ${fmt(x.de, 2)} → ${fmt(x.a, 2)} (más ${grueso ? "grueso" : "fino"})`;
  }
  if (x.palanca === "repetir") return "Repite tu último shot";
  if (x.palanca === "segura") return "Haz la predicción de arriba";
  if (x.a === null || x.a === undefined) return "Deja que pare sola (sin cortar)";
  if (x.de !== null && x.de !== undefined) return `Corte ${fmt(x.de, 0)} → ${fmt(x.a, 0)} g (${x.a > x.de ? "más tarde" : "antes"})`;
  return `Córtalo antes: ≈ ${fmt(x.a, 0)} g`;
}

/* v1.17 · «Siguiente shot»: desde tu último shot de este café, una sola cosa (o la predicción), la de
   mejor nota esperada contando con que el tiempo puede salir ± margen (core/decision.py). */
function cajaSiguiente(p) {
  const x = p.siguiente;
  if (!x) return "";
  if (x.igual_que_prediccion) return `<div class="sig-box same"><div class="rb-txt"><small>Siguiente shot · recomendado</small>
      <b>Haz la predicción de arriba</b><em>Contando con que el tiempo puede salir ± ${fmt(x.sd_t, 1)} s, ningún cambio de una sola cosa desde tu último shot la mejora en nota esperada.</em></div></div>`;
  const mejor = x.ventaja >= 0.05 ? ` (la predicción: ${fmt(x.gusto_segura, 1)})` : "";
  return `<div class="sig-box"><div class="rb-txt"><small>Siguiente shot · recomendado · un solo cambio desde tu último shot</small>
      <b>${palancaTxt(x)}</b><span>${recetaLinea(x)} · nota esperada ${fmt(x.gusto_esperado, 1)}${mejor}</span>
      <em>Cambia una sola cosa, así sabrás qué ha funcionado. La nota esperada ya cuenta con que el tiempo puede salir ± ${fmt(x.sd_t, 1)} s.</em></div>
      <button type="button" class="btn primary small" data-pan="sig">Cargar</button></div>`;
}

function panelHero(p, { conCafe = false, boton = "Cargar" } = {}) {
  const e = p.estimacion, modelo = e.origen === "modelo";
  const quiere = p.perfil === "Equilibrado" ? "un shot equilibrado" : minus(p.perfil);
  const tiene = e.molienda !== null && e.molienda !== undefined;
  const conf = modelo ? "confianza " + e.confianza : "estimación";
  const k = modelo ? (e.diana === "tuya" ? "apunta a tu diana" : "apunta a la diana teórica")
    : e.origen === "reglas" ? "aún sin modelo: reglas y tu último shot" : "sin shots todavía";
  const mas = x => (modelo ? ` <small class="pm">± ${fmt(x, 1)}</small>` : "");
  const rec = tiene
    ? `<div class="bres-rec">Molienda <span>${fmt(e.molienda, 2)}</span> · <span>${fmt(e.dosis)} g</span>${e.corte ? ` · <span>${textoCorte(e.peso, e.tiempo)}</span>` : ""}</div>
       <p class="bres-sub">${e.corte ? "Cortándolo a mano: " : esVolumetrico() ? "Saldrá " : "Para en "}≈ ${fmt(e.peso, 0)} g${mas(e.margen_p)} en ~${fmt(e.tiempo, 0)} s${mas(e.margen_t)} · ratio 1:${Number(e.ratio).toFixed(2)}</p>`
    : `<div class="bres-rec">Ratio <span>1:${e.ratio}</span> · ~<span>${e.tiempo} s</span></div>`;
  const facts = modelo ? `<div class="facts">
      <span class="fact"><b>${fmt(e.gusto_esperado, 1)}</b>nota esperada ± ${fmt(e.gusto_u, 1)}</span>
      <span class="fact"><b>${e.buenos}</b>${e.buenos === 1 ? "shot bueno" : "shots buenos"} de este perfil</span>
      <span class="fact"><b>${e.n}</b>shots en el modelo</span>
    </div>` : "";
  let html = `<div class="hero-top"><span class="badge ${modelo ? "good" : "est"}">${ORIGEN_TXT[e.origen]} ${esc(quiere)}</span>
      <span class="conf ${modelo ? e.confianza : "estimacion"}">${conf}</span></div>
    <p class="hero-k">${conCafe && e.cafe ? esc(e.cafe) + " · " : ""}${k}</p>
    ${rec}${facts}
    <p class="hero-why">${esc(e.explicacion)}</p>
    ${tiene ? `<div class="hero-btns"><button type="button" class="btn primary" data-pan="est">${ICONO_CARGAR}${boton}</button></div>` : ""}`;
  const m = p.mejor_real;
  if (m) html += `<div class="reco-best${m.repite ? " same" : ""}"><div class="rb-txt"><small>Tu mejor receta real · ${m.gusto}/5 · ${esc((m.fecha || "").slice(0, 10))}</small>
      <span>${recetaLinea(m)}</span>${m.repite ? `<em>La diferencia con la predicción es menor que el margen: puedes repetir tu receta.</em>` : ""}</div>
      <button type="button" class="btn ghost small" data-pan="mejor">Cargar</button></div>`;
  html += cajaSiguiente(p);   // v1.17
  const x = p.experimento;
  if (x) html += `<div class="exp-box"><div class="rb-txt"><small>Experimento · opcional · ${x.tipo === "hacia" ? "hacia la teórica" : "explorar"}</small>
      <b>${palancaTxt(x)}</b><span>${recetaLinea(x)} · nota esperada ${fmt(x.gusto_esperado, 1)} ± ${fmt(x.gusto_u, 1)}</span>
      <em>${x.tipo === "hacia"
        ? `Tu diana está lejos de la teórica: un paso hacia ella sin dejar tu perfil. Si sigues notando ${esc(minus(p.perfil))} con 4–5/5, tu diana aprende que también te gusta ahí.`
        : "Un cambio pequeño donde el modelo aún tiene más dudas. Si sale mejor, tu diana irá hacia ahí."}</em></div>
      <button type="button" class="btn exp small" data-pan="exp">Probar</button></div>`;
  return html;
}
const recetaDelPanel = (p, v) => (v === "est" ? p.estimacion : v === "mejor" ? p.mejor_real : v === "exp" ? p.experimento : v === "sig" ? p.siguiente : p.otras[Number(v)]);
const PANEL_MSG = { est: "Predicción cargada", mejor: "Tu mejor receta cargada", exp: "Experimento cargado", sig: "Siguiente shot cargado" };

function panelOtrasHint(p) {
  const quiere = p.perfil === "Equilibrado" ? "equilibrado" : minus(p.perfil);
  return `${p.n_otras} ${p.n_otras === 1 ? "shot" : "shots"} de 4/5 o 5/5 · ${p.n_perfil} de ${esc(quiere)}` +
    (p.n_otras > p.otras.length ? ` · se muestran ${p.otras.length}` : "");
}
function panelOtras(p, { conCafe = false } = {}) {
  if (!p.otras.length) return `<p class="reco-msg">Aún no hay shots de 4/5 o 5/5${p.cafe ? " de este café" : ""}.</p>`;
  return `<div class="alts">` + p.otras.map((x, i) => `<div class="alt${x.es_perfil ? " match" : ""}">
      <div><div class="ptags">${tagsPerfil(x)}</div>
        <b>${conCafe ? esc(x.cafe) + " · " : ""}Molienda ${fmt(x.molienda, 2)} · ${fmt(x.dosis)} g${x.corte ? " · ✂ corte" : ""}</b><br>
        <span>${x.corte ? "cortado a " : ""}≈ ${fmt(x.peso, 0)} g en ~${x.tiempo} s · 1:${Number(x.ratio).toFixed(2)} · ${esc((x.fecha || "").slice(0, 10))}</span></div>
      <span class="gusto-tag g${x.gusto}">${x.gusto}/5</span>
      <button type="button" class="btn ghost small" data-pan="${i}">Cargar</button></div>`).join("") + `</div>`;
}

function renderReco() {
  const r = state.reco, el = $("#recoBody"), f = state.form, card = $("#recoCard");
  const busca = f.perfil === "Equilibrado" ? "un shot equilibrado" : minus(f.perfil);
  const p = r && r.panel;
  $("#recoScope").textContent = p && p.cafe ? `${p.cafe} · ${busca}` : busca;
  card.classList.toggle("hero", !!p);
  card.classList.toggle("good", !!p && p.estimacion.origen === "modelo");
  if (!p) {
    el.innerHTML = `<p class="reco-msg">${esc(r && r.mensaje ? r.mensaje : f.cafe.trim()
      ? "Café nuevo: cuando guardes shots aparecerá aquí su receta."
      : "Elige un café para ver su receta recomendada.")}</p>`;
    return;
  }
  el.innerHTML = panelHero(p) +
    `<div class="sub-h"><span>Otras recetas que funcionaron</span></div>
     <p class="reco-sub otras-hint">${panelOtrasHint(p)}</p>` + panelOtras(p);
}

/* Rellena la Parte 3 con una receta del panel (la estimada o una de «Otras recetas»): molienda,
   peso seco, peso húmedo objetivo y el corte si lo hay. No toca «Hoy busco», el diagnóstico ni la cata. */
function aplicarReceta(r, que = "Receta cargada", origen = "") {
  const f = state.form;
  if (!r || r.molienda === null || r.molienda === undefined) return;
  const nuevos = { molienda: fmt(r.molienda, 2), dosis: fmt(r.dosis, 2), peso: fmt(r.peso, 1) };
  const cambiados = Object.keys(nuevos).filter(k => String(f[k]) !== nuevos[k]);
  Object.assign(f, nuevos);
  f.corte_manual = puedeCortar() && !!r.corte;
  f.rec = { molienda: Number(r.molienda), dosis: Number(r.dosis), corte: f.corte_manual, origen };   // v1.14
  syncUI();
  onFormChange("molienda");
  cambiados.forEach(k => { const el = $(`.inst[data-key="${k}"]`); el.classList.remove("changed"); void el.offsetWidth; el.classList.add("changed"); });
  toast(r.corte ? `${que} · ${textoCorte(r.peso, r.tiempo)}` : `${que}: haz el shot y apunta tiempo y cata`);
}

function shotPayload() {
  const f = state.form;
  return {
    cafe: f.cafe.trim() || "Sin nombre", origen: f.origen.trim(), tueste: f.tueste, perfil: f.perfil,
    molienda: num(f.molienda), dosis: num(f.dosis), tiempo: num(f.tiempo), peso: num(f.peso),
    defecto: f.defecto, intensidad: f.intensidad, cuerpo: f.cuerpo, gusto: f.gusto,
    notas_cata: f.notas_cata, plano: f.plano, canalizacion: f.canalizacion,
    corte_manual: puedeCortar() && f.corte_manual,
    primeras_gotas: Number.isFinite(num(f.primeras_gotas)) ? num(f.primeras_gotas) : 0,
    flujo: f.flujo, color_final: f.color_final, grumos: f.grumos,
    transicion: f.transicion, purgado: f.purgado, molienda_anterior: f.molienda_anterior,
    notas_esperadas: f.notas_esperadas.trim(), notas: f.notas.trim(), fecha_tueste: f.fecha_tueste,
    // v1.14 · datos para el motor estadístico
    uid: f.uid || "", proceso: f.proceso || "", variedad: (f.variedad || "").trim(),
    ...Object.fromEntries(escalas().map(k => [k, f[k] || 0])),
    rec_molienda: f.rec ? f.rec.molienda : 0, rec_dosis: f.rec ? f.rec.dosis : 0,
    rec_corte: !!(f.rec && f.rec.corte), rec_origen: f.rec ? f.rec.origen || "" : "",
  };
}
function recetaCompleta() {
  const p = shotPayload();
  return ["molienda", "dosis", "tiempo", "peso"].every(k => Number.isFinite(p[k]) && p[k] > 0);
}

const scheduleAnalyze = debounce(analizar, 220);

async function analizar() {
  if (!recetaCompleta()) {
    state.analysis = null;
    renderHero(); renderTarget(); renderMeters();
    return;
  }
  const id = ++state.reqId;
  try {
    const res = await api("/api/analizar", { method: "POST", body: shotPayload() });
    if (id !== state.reqId) return; // respuesta antigua
    state.analysis = res;
    state.objetivos = res.objetivos;
    state.targetMsg = null;
    renderHero(true); renderTarget(); renderMeters();
    $(".live-tag").classList.remove("saved");
    $(".live-tag").lastChild.textContent = "en vivo";
  } catch (e) {
    if (id !== state.reqId) return;
    state.analysis = null;
    renderHero(); renderTarget(); renderMeters();
    $("#heroEmpty h2").textContent = "Revisa los datos";
    $("#heroEmpty p").textContent = e.message;
  }
}

function renderHero(animate = false) {
  const a = state.analysis;
  $("#heroEmpty").hidden = !!a;
  $("#heroFull").hidden = !a;
  if (!a) {
    $("#hero").classList.remove("good");
    const m = state.targetMsg;
    $("#heroEmpty h2").textContent = m ? m.h : "Introduce molienda, dosis, tiempo y peso";
    $("#heroEmpty p").textContent = m ? m.p : "El análisis se actualiza en vivo mientras escribes. Guarda el shot cuando lo hayas catado.";
    return;
  }
  const r = a.recomendacion, s = a.shot, n = r.siguiente;
  const good = r.diagnostico === "Shot conseguido";
  const bad = /canalizaci/i.test(r.diagnostico);
  $("#hero").classList.toggle("good", good);
  const badge = $("#diagBadge");
  badge.textContent = r.diagnostico;
  badge.className = "badge" + (good ? " good" : bad ? " bad" : "");

  // Resalta la parte "→ valor" de la acción
  const action = esc(r.accion).replace(/(→\s*[\d.,]+\s*g?)/, '<span class="hl">$1</span>');
  $("#heroAction").innerHTML = action;
  $("#heroWhy").textContent = r.motivo;

  const item = (lbl, val, unit, from, dec = 1) => {
    const chg = Math.abs(val - from) > 0.05;
    return `<div class="nx ${chg ? "chg" : ""}"><small>${lbl}</small><b>${fmt(val, dec)}${unit}${chg ? `<span class="from">${fmt(from, dec)}</span>` : ""}</b></div>`;
  };
  let pesoItem;
  if (!esVolumetrico()) pesoItem = item("Peso", n.peso, " g", s.peso);
  else if (n.corte) {
    // Cortar a mano: el punto de corte es una palanca más (se resalta si cambia)
    const cambia = !s.corte_manual || Math.abs(n.peso - s.peso) > 0.5;
    pesoItem = `<div class="nx ${cambia ? "chg" : ""}"><small>Cortar a</small><b>≈ ${fmt(n.peso, 0)} g` +
      `${cambia && s.corte_manual ? `<span class="from">${fmt(s.peso, 0)}</span>` : ""}</b></div>`;
  } else if (s.corte_manual) {
    pesoItem = `<div class="nx chg"><small>Final</small><b>que pare sola ≈ ${fmt(n.peso, 0)} g</b></div>`;
  } else pesoItem = `<div class="nx pred"><small>Peso esperado</small><b>≈ ${fmt(n.peso, 0)} g</b></div>`;
  $("#nextRecipe").innerHTML =
    item("Molienda", n.molienda, "", s.molienda, 2) + item("Peso seco", n.dosis, " g", s.dosis) +
    pesoItem +
    `<div class="nx"><small>${n.corte ? "Cortar hacia" : "Tiempo aprox."}</small><b>~${fmt(n.tiempo_objetivo, 0)} s</b></div>` +
    `<div class="nx"><small>Ratio</small><b>1:${(n.peso / n.dosis).toFixed(2)}</b></div>`;

  $("#warns").innerHTML = (r.avisos || []).map(w => `<li>${esc(w)}</li>`).join("");
  $("#applyBtn").hidden = good;

  if (animate) {
    const h = $("#hero");
    h.classList.remove("swap"); void h.offsetWidth; h.classList.add("swap");
  }
}

/* ---------- Diana evolutiva (v1.10) ----------
   Teórica + tu diana, que aprende de tus shots buenos de este café con este «Hoy busco».
   Cálculo en diana-calc.js (igual que core/diana.py); dibujo, reproducción y panel en diana-dibujo.js. */
const dianaUI = DianaDibujo.crearUI();
let dianaClave = "";

function renderTarget() {
  const a = state.analysis, sig = a?.recomendacion?.siguiente;
  const clave = `${state.form.cafe}|${state.form.perfil}|${state.past.length}`;
  if (clave !== dianaClave) { DianaDibujo.parar(dianaUI); dianaUI.hasta = null; dianaClave = clave; }
  DianaDibujo.dibujar({
    el: $("#target"), obj: state.objetivos || a?.objetivos, shots: state.past, perfil: state.form.perfil,
    prev: a?.diana?.previa ?? state.dianaPrev ?? null,   // v1.15
    cafe: state.form.cafe,
    cur: a ? { t: a.shot.tiempo, r: a.shot.ratio } : null,
    nx: sig ? { t: sig.tiempo_objetivo, r: sig.peso / sig.dosis } : null,
    // shot que estás introduciendo: el panel dice si, al guardarlo, moverá tu diana
    curShot: a ? { ...state.form, tiempo: a.shot.tiempo, dosis: a.shot.dosis, peso: a.shot.peso } : null,
    ...zonaPrediccion(),   // v1.18
    ui: dianaUI,
  });
}

/* v1.18 · Zona donde caerá la predicción (rango del 80 %: ± 1,28 · margen) y el siguiente shot.
   Solo con la predicción del modelo para el café y el perfil que tienes elegidos. */
function zonaPrediccion() {
  const p = state.reco && state.reco.panel, e = p && p.estimacion;
  if (!e || e.origen !== "modelo" || p.perfil !== state.form.perfil || !e.margen_t) return {};
  const z = 1.2816, d = Number(e.dosis);
  const pred = { t: Number(e.tiempo), r: Number(e.ratio), mt: z * e.margen_t,
                 mr: e.corte ? 0.03 : z * (e.margen_p || 0) / d };   // cortado a mano: el peso lo decides tú
  const x = p.siguiente;
  return { pred, sig: x && !x.igual_que_prediccion ? { t: Number(x.tiempo), r: Number(x.ratio) } : null };
}

function renderMeters() {
  const a = state.analysis;
  const meter = (el, label, e, est, detail, lo, hi) => {
    if (!a) {
      el.innerHTML = `<div class="meter-h"><b>${label}</b><span>—</span></div><div class="bar"><span class="mid"></span></div>
        <div class="ticks"><span>${lo}</span><span>objetivo</span><span>${hi}</span></div>`;
      return;
    }
    const cls = est === "en rango" ? "en" : est;
    const pos = (clamp(e, -3, 3) + 3) / 6 * 100;
    el.innerHTML = `<div class="meter-h"><b>${label}</b><span>${detail}</span>
        <span class="state ${cls}">${esc(est)} · ${e > 0 ? "+" : ""}${fmt(e, 1)}</span></div>
      <div class="bar"><span class="mid"></span><span class="knob ${Math.abs(e) > 3 ? "out" : ""}" style="left:${pos}%"></span></div>
      <div class="ticks"><span>${lo}</span><span>−1</span><span>objetivo</span><span>+1</span><span>${hi}</span></div>`;
  };
  if (!a) {
    meter($("#mRatio"), "Ratio", 0, "", "", "más corto", "más largo");
    meter($("#mTiempo"), "Tiempo", 0, "", "", "más rápido", "más lento");
    return;
  }
  const d = a.recomendacion.distancias, s = a.shot;
  // v1.10: desde 3 shots buenos, el objetivo es tu diana (la API lo devuelve en diana.objetivo_medida)
  const o = a.diana?.objetivo_medida || a.objetivos, tuya = o.personal ? "tu diana " : "objetivo ";
  meter($("#mRatio"), "Ratio", d.ratio, d.estado_ratio, `1:${s.ratio.toFixed(2)} · ${tuya}1:${fmt(o.ratio_obj, 2)} (${fmt(o.ratio_min, 2)}–${fmt(o.ratio_max, 2)})`, "más corto", "más largo");
  meter($("#mTiempo"), "Tiempo", d.tiempo, d.estado_tiempo, `${fmt(s.tiempo, 0)} s · ${tuya}${fmt(o.t_obj, 1)} s (${fmt(o.t_min, 1)}–${fmt(o.t_max, 1)})`, "más rápido", "más lento");
}

/* ---------- 6. Guardar / usar sugerencia ---------- */
async function guardar(ev) {
  if (!recetaCompleta()) { toast("Faltan molienda, dosis, tiempo o peso", true); return; }
  // v1.11: en el móvil también se guarda desde la barra inferior (su botón se desactiva y lanza la crema)
  const btn = ev && ev.currentTarget instanceof Element ? ev.currentTarget : $("#saveBtn");
  btn.disabled = true;
  try {
    const res = await api("/api/shots", { method: "POST", body: shotPayload() });
    state.analysis = res;
    renderHero(); renderMeters();
    const tag = $(".live-tag");
    tag.classList.add("saved"); tag.lastChild.textContent = "guardado";
    toast(`Shot de «${res.shot.cafe}» guardado`);
    state.form.uid = nuevoUid();   // v1.14: el siguiente shot es otro shot
    state.form.rec = null; pintarRecSeguida();
    if (res.recomendacion.diagnostico === "Shot conseguido") cremaBurst(btn);
    await loadCafes();
    state.form.cafe = res.shot.cafe; state.appliedCafe = res.shot.cafe;
    $("#cafe").value = res.shot.cafe; actualizarBadge();
    state.past = await api("/api/shots?cafe=" + encodeURIComponent(res.shot.cafe));
    renderTarget();
    scheduleReco();
    document.dispatchEvent(new CustomEvent("el:guardado", { detail: res }));   // v1.11: lo usa el móvil
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.disabled = false;
  }
}

function usarSugerencia() {
  const a = state.analysis;
  if (!a) return;
  const n = a.recomendacion.siguiente, f = state.form;
  const changed = [];
  if (Math.abs(num(f.molienda) - n.molienda) > 0.01) changed.push("molienda");
  if (Math.abs(num(f.dosis) - n.dosis) > 0.01) changed.push("dosis");
  Object.assign(f, { molienda: fmt(n.molienda, 2), dosis: fmt(n.dosis, 2) }, CATA_VACIA,
                { notas_cata: [], corte_manual: !!n.corte });
  f.rec = { molienda: Number(n.molienda), dosis: Number(n.dosis), corte: puedeCortar() && !!n.corte, origen: "sugerencia" };   // v1.14
  syncUI();
  state.targetMsg = esVolumetrico() && n.corte
    ? { h: `Molienda ${fmt(n.molienda, 2)} · ${fmt(n.dosis)} g → ${textoCorte(n.peso, n.tiempo_objetivo)}`,
        p: "Pulsa el doble y vuelve a pulsarlo para pararlo cuando llegue a ese peso (o a ese tiempo, si no tienes báscula debajo). Después apunta tiempo, peso y cata." }
    : esVolumetrico()
    ? { h: `Molienda ${fmt(n.molienda, 2)} · ${fmt(n.dosis)} g → espera ≈ ${fmt(n.peso, 0)} g en ~${fmt(n.tiempo_objetivo, 0)} s`,
        p: "Pulsa el doble, deja que pare sola, pesa lo que salga y apunta tiempo, peso y cata." }
    : { h: `Objetivo: ${fmt(n.peso)} g en ~${fmt(n.tiempo_objetivo, 0)} s`,
        p: "Prepara el shot con la receta cargada y apunta tiempo, peso y cata." };
  state.analysis = null;
  updateLive(); renderHero(); renderMeters(); renderTarget();
  changed.forEach(k => { const el = $(`.inst[data-key="${k}"]`); el.classList.remove("changed"); void el.offsetWidth; el.classList.add("changed"); });
  $("#tiempo").focus();
}

function cremaBurst(origin) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = origin.getBoundingClientRect();
  const colors = [getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(), "#d9a066", "#f3dcc0", "#8a5228"];
  for (let i = 0; i < 34; i++) {
    const p = document.createElement("span");
    p.className = "burst";
    p.style.background = colors[i % colors.length];
    p.style.left = r.left + r.width / 2 + "px";
    p.style.top = r.top + r.height / 2 + "px";
    document.body.appendChild(p);
    const ang = Math.random() * Math.PI * 2, dist = 80 + Math.random() * 140;
    p.animate([
      { transform: "translate(-50%,-50%) rotate(0deg) scale(1)", opacity: 1 },
      { transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist - 60}px) rotate(${Math.random() * 540}deg) scale(.4)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 600, easing: "cubic-bezier(.2,.8,.3,1)" }).onfinish = () => p.remove();
  }
}

/* Carga una receta en Dial-in (desde «¿Qué buscas?» o «Calibración») */
function cargarEnDial({ cafe, molienda, dosis, peso, objetivo, msg, corte = false }) {
  const f = state.form;
  const c = cafe ? state.cafes.find(x => x.nombre === cafe) : null;
  if (c) {
    Object.assign(f, { cafe: c.nombre, origen: c.origen, tueste: c.tueste,
                       notas_esperadas: c.notas_esperadas, fecha_tueste: c.fecha_tueste || "",
                       proceso: c.proceso || "", variedad: c.variedad || "" });
    state.appliedCafe = c.nombre;
  }
  if (molienda !== null && molienda !== undefined) f.molienda = fmt(molienda, 2);
  if (dosis !== null && dosis !== undefined) f.dosis = fmt(dosis, 2);
  if (peso !== null && peso !== undefined) f.peso = fmt(peso, 1);
  if (objetivo) f.perfil = objetivo;
  Object.assign(f, CATA_VACIA, { notas_cata: [], corte_manual: puedeCortar() && !!corte });
  if (molienda !== null && molienda !== undefined && dosis !== null && dosis !== undefined)   // v1.14
    f.rec = { molienda: Number(molienda), dosis: Number(dosis), corte: f.corte_manual, origen: "buscar" };
  state.analysis = null;
  state.targetMsg = msg;
  syncUI();
  actualizarBadge();
  showView("dial");
  refreshObjetivos().then(() => { updateLive(); renderHero(); renderMeters(); reloadPast(); });
  scheduleReco();
}

/* ---------- 7. ¿Qué buscas? ---------- */
function pintarControlesBuscar() {
  const b = state.bus, m = state.meta;
  $("#busObj").innerHTML = Object.keys(m.perfiles).map(p =>
    `<button type="button" class="chip ${b.objetivo === p ? "on" : ""}" data-v="${esc(p)}" style="--c:${color(p)}"><i></i>${esc(p)}</button>`).join("");
  $("#busCafe").innerHTML = `<button type="button" class="chip ${!b.cafe ? "on" : ""}" data-v="">Cualquier café</button>` +
    state.cafes.map(c => `<button type="button" class="chip ${b.cafe === c.nombre ? "on" : ""}" data-v="${esc(c.nombre)}" style="--c:${color(c.perfil)}"><i></i>${esc(c.nombre)} <span class="n">${c.n}</span></button>`).join("");
  $("#busTuesteField").hidden = !!b.cafe;
  $("#busTueste").innerHTML = ["", ...m.tuestes].map(t =>
    `<button type="button" data-v="${esc(t)}" class="${b.tueste === t ? "on" : ""}">${esc(t || "Todos")}</button>`).join("");
  setAccent(b.objetivo);
}

async function renderBuscar() {
  const b = state.bus;
  if (b.cafe && !state.cafes.some(c => c.nombre === b.cafe)) b.cafe = null;
  pintarControlesBuscar();
  const id = ++state.busReq;
  const q = new URLSearchParams({ objetivo: b.objetivo });
  if (b.cafe) q.set("cafe", b.cafe);
  else if (b.tueste) q.set("tueste", b.tueste);
  let r;
  try { r = await api("/api/buscar?" + q); } catch (e) { $("#busRes").innerHTML = `<article class="card"><p class="set-p">${esc(e.message)}</p></article>`; return; }
  if (id !== state.busReq) return;
  state.busRes = r;

  const obj = minus(r.objetivo);
  const quiere = r.objetivo === "Equilibrado" ? "un shot equilibrado" : obj;
  const vol = esVolumetrico();
  let html = "";

  // v1.12 · Mismos recuadros que Dial-in › «Receta recomendada»
  const p = r.panel, conCafe = !b.cafe;
  html += `<article class="card hero ${p.estimacion.origen === "modelo" ? "good" : ""}">
      ${panelHero(p, { conCafe, boton: "Cargar en Dial-in" })}
    </article>
    <article class="card"><header class="card-h"><h2>Otras recetas que funcionaron</h2><span class="hint">${panelOtrasHint(p)}</span></header>
      ${panelOtras(p, { conCafe })}
    </article>`;

  // Comparación: cuándo sale y cuándo no
  if (r.comparacion) {
    const c = r.comparacion, max = Math.max(c.con.ratio, c.sin.ratio) * 1.1;
    const mas = c.con.ratio < c.sin.ratio ? "más corto" : "más largo";
    const dosisTxt = !vol ? "" : c.con.ratio < c.sin.ratio
      ? (puedeCortar() ? " (en tu Sage: algo más de dosis o cortarlo antes)" : " (en tu Sage: algo más de dosis)")
      : " (en tu Sage: algo menos de dosis)";
    html += `<article class="card"><header class="card-h"><h2>Cuándo notas ${esc(obj)}</h2><span class="hint">shots sin defectos</span></header>
      <div class="cmp">
        <div class="cmp-row"><span>Lo notaste (${c.con.n})</span><span class="barra"><i style="width:${c.con.ratio / max * 100}%"></i></span><b>1:${c.con.ratio.toFixed(2)} · ${c.con.tiempo} s</b></div>
        <div class="cmp-row sin"><span>No lo notaste (${c.sin.n})</span><span class="barra"><i style="width:${c.sin.ratio / max * 100}%"></i></span><b>1:${c.sin.ratio.toFixed(2)} · ${c.sin.tiempo} s</b></div>
      </div>
      <p class="insight">Con ${esc(b.cafe ? "este café" : "estos cafés")}, el ${esc(obj)} te sale más con un ratio ${mas}${dosisTxt}.</p>
    </article>`;
  }

  html += `<p class="counts">De ${r.n_base} ${r.n_base === 1 ? "shot" : "shots"} de ${esc(r.ambito)}: ${r.n_limpios} sin defectos` +
    (r.objetivo !== "Equilibrado" ? `, en ${r.n_logrado} notaste ${esc(obj)}.` : ".") + `</p>`;

  $("#busRes").innerHTML = html;
}

function bindBuscar() {
  const set = (sel, key) => $(sel).addEventListener("click", e => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    state.bus[key] = b.dataset.v || (key === "cafe" ? null : "");
    renderBuscar();
  });
  set("#busObj", "objetivo");
  set("#busCafe", "cafe");
  set("#busTueste", "tueste");
  $("#busRes").addEventListener("click", e => {
    const btn = e.target.closest("button[data-pan]");
    const r = state.busRes, p = r && r.panel;
    if (!btn || !p) return;
    const v = btn.dataset.pan, est = isNaN(Number(v));
    const x = recetaDelPanel(p, v);
    if (!x) return;
    const cafe = x.cafe || p.estimacion.cafe || state.bus.cafe;
    const receta = `molienda ${fmt(x.molienda, 2)} · ${fmt(x.dosis)} g → ${x.corte ? textoCorte(x.peso, x.tiempo) : `≈ ${fmt(x.peso, 0)} g en ~${x.tiempo} s`}`;
    cargarEnDial({ cafe, molienda: x.molienda, dosis: x.dosis, peso: x.peso, objetivo: r.objetivo, corte: x.corte,
      msg: { h: est ? `${PANEL_MSG[v]} · ${minus(r.objetivo)}: ${receta}` : `Receta de ${x.gusto}/5 (${perfilesTxt(x)}): ${receta}`,
             p: x.corte ? "Pulsa el doble y páralo tú al llegar a ese peso. Después apunta lo que notes."
                        : "Haz el shot y apunta lo que notes." } });
    toast(est ? PANEL_MSG[v] : "Receta cargada");
  });
}

/* ---------- 8. Historial ---------- */
async function loadCafes() {
  state.cafes = await api("/api/cafes").catch(() => []);
  if ($("#cafeBadge")) actualizarBadge();
}

async function renderHistorial() {
  const all = await api("/api/shots").catch(() => []);
  const cafes = state.cafes;
  if (state.histFilter && !cafes.some(c => c.nombre === state.histFilter)) state.histFilter = null;
  const shots = state.histFilter ? all.filter(s => s.cafe === state.histFilter) : all;

  const limpio = esLimpio;
  const sinDef = shots.filter(limpio).length;
  const logrados = shots.filter(s => limpio(s) && s.logrado && s.perfil !== "Equilibrado").length;
  const conObjetivo = shots.filter(s => s.perfil !== "Equilibrado").length;
  const mejor = shots.reduce((m, s) => (limpio(s) && (!m || s.gusto >= m.gusto) ? s : m), null);
  $("#histStats").innerHTML = `
    <div class="card stat"><small>Shots</small><b>${shots.length}</b><span>${state.histFilter ? esc(state.histFilter) : "todos los cafés"}</span></div>
    <div class="card stat"><small>Sin defectos</small><b>${shots.length ? Math.round(sinDef / shots.length * 100) : 0}%</b><span>${sinDef} de ${shots.length}</span></div>
    <div class="card stat"><small>Salió lo que buscabas</small><b>${conObjetivo ? Math.round(logrados / conObjetivo * 100) + "%" : "—"}</b><span>${logrados} de ${conObjetivo} con una nota buscada</span></div>
    <div class="card stat"><small>El que más te gustó</small><b>${mejor ? mejor.gusto + "/5" : "—"}</b><span>${mejor ? `molienda ${fmt(mejor.molienda, 2)} · ${fmt(mejor.dosis)} g · ${fmt(mejor.tiempo, 0)} s` : "aún sin shot limpio"}</span></div>`;

  $("#histFilter").innerHTML = `<button type="button" class="chip ${!state.histFilter ? "on" : ""}" data-v="">Todos <span class="n">${all.length}</span></button>` +
    cafes.map(c => `<button type="button" class="chip ${state.histFilter === c.nombre ? "on" : ""}" data-v="${esc(c.nombre)}" style="--c:${color(c.perfil)}"><i></i>${esc(c.nombre)} <span class="n">${c.n}</span></button>`).join("");

  renderJourney(shots);

  const tl = $("#timeline");
  if (!shots.length) {
    tl.innerHTML = `<div class="card empty-state"><svg viewBox="0 0 64 64"><path d="M12 22h34l-4 26q-1 6-7 6H23q-6 0-7-6z"/><path d="M46 28q10 0 9 8t-11 8"/><path d="M24 8q-3 5 0 9M32 6q-3 5 0 9"/></svg><p>Aún no hay shots guardados. Ve a <b>Dial-in</b> y guarda el primero.</p></div>`;
    return;
  }
  // v1.14 · posibles duplicados (misma receta, tiempo y peso en pocos minutos): solo se avisa
  const dupIdx = hayMC() && ModeloCalc.posiblesDuplicados ? ModeloCalc.posiblesDuplicados(all) : {};
  const dupDe = new Map(Object.entries(dupIdx).map(([i, j]) => [all[Number(i)].id, all[j].id]));
  const numero = new Map();
  const porCafe = {};
  all.forEach(s => { porCafe[s.cafe] = (porCafe[s.cafe] || 0) + 1; numero.set(s.id, porCafe[s.cafe]); });
  const nDup = shots.filter(s => dupDe.has(s.id)).length;
  const banner = nDup ? `<div class="card dup-banner"><b>${nDup === 1 ? "1 posible duplicado" : nDup + " posibles duplicados"}</b> ·
      misma receta, tiempo y peso que el shot anterior, guardados con menos de 10 minutos de diferencia.
      Si es el mismo shot guardado dos veces, borra el que sobre con la papelera: si no, cuenta doble en tu diana y en el modelo.</div>` : "";
  tl.innerHTML = banner + shots.slice().reverse().map((s, i) => {
    const tipo = tipoDefecto(s), inten = INTENSIDAD_TXT[s.intensidad] ? " · " + INTENSIDAD_TXT[s.intensidad].toLowerCase() : "";
    const tag = (tipo === "agrio_aspero" ? `<span class="tag chan">Agrio y áspero${inten}</span>`
      : tipo === "agrio" ? `<span class="tag sour">Agrio${inten}</span>`
      : tipo === "aspero" ? `<span class="tag harsh">Áspero${inten}</span>`
      : tipo === "plano" ? `<span class="tag flat">Plano${inten}</span>` : "")
      + (cuerpoAceptable(s.cuerpo) ? "" : `<span class="tag harsh">${esc(CUERPO_TXT[String(s.cuerpo)])}</span>`);
    const notas = (s.notas_cata_lista || []).map(n => `<span class="tag note ${n === s.perfil ? "hit" : ""}">${esc(n)}</span>`).join("");
    const score = [1, 2, 3, 4, 5].map(v => `<i class="${v <= s.gusto ? "on" : ""}"></i>`).join("");
    const edad = s.dias_tueste !== null && s.dias_tueste !== undefined ? ` · día ${s.dias_tueste} del tueste` : "";
    const busco = s.perfil !== "Equilibrado" ? ` · buscabas ${esc(minus(s.perfil))}${s.logrado ? " ✓" : ""}` : "";
    const dup = dupDe.has(s.id) ? `<span class="tag dup" title="Misma receta, tiempo y peso que el #${numero.get(dupDe.get(s.id))}">¿Duplicado del #${numero.get(dupDe.get(s.id))}?</span>` : "";
    return `<div class="shot" data-open="${s.id}" role="button" tabindex="0" aria-label="Ver el shot #${numero.get(s.id)} de ${esc(s.cafe)}" style="animation-delay:${Math.min(i, 12) * 35}ms; --accent:${color(s.perfil)}">
      <span class="num">#${numero.get(s.id)}</span>
      <div class="t"><b>${esc(s.cafe)}</b><span>${esc(s.fecha || "")}${busco}${edad}</span></div>
      <div class="m"><small>Molienda</small>${fmt(s.molienda, 2)}${s.transicion&&!s.purgado?` <small>≈${fmt(s.molienda_efectiva,2)} transición</small>`:""}</div>
      <div class="m"><small>Seco → húmedo</small>${fmt(s.dosis)}→${fmt(s.peso)} g${s.corte_manual ? ` <span class="cut" title="Lo cortaste tú">✂</span>` : ""}</div>
      <div class="m"><small>Tiempo</small>${fmt(s.tiempo, 0)} s</div>
      <div class="m"><small>Ratio</small>1:${s.ratio.toFixed(2)}</div>
      <div class="tagcell"><div class="tags">${dup}${tag}${notas || (tag ? "" : `<span class="tag ok">Sin defectos</span>`)}</div><div class="score" title="Te gustó ${s.gusto}/5">${score}</div></div>
      <button type="button" class="del" data-id="${s.id}" aria-label="Eliminar shot"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>
    </div>`;
  }).join("");
}

/* ---------- 8b. Detalle de un shot (v1.9) ----------
   Al pulsar un shot del historial se abre un panel: resumen y comparación con los demás.
   Se cierra con ×, tocando fuera, con Esc o con el botón «atrás» del móvil. */
async function abrirDetalle(id) {
  let d;
  try { d = await api(`/api/shots/${id}/detalle`); } catch (e) { toast(e.message, true); return; }
  state.detalle = d;
  const s = d.shot, c = d.comparacion, r = d.recomendacion;
  const vol = esVolumetrico();
  $("#sheetTitle").textContent = `${s.cafe} · shot #${d.numero}`;
  $("#sheetSub").textContent = [s.fecha, s.perfil !== "Equilibrado" ? "buscabas " + minus(s.perfil) : "buscabas equilibrio",
                                s.dias_tueste != null ? `día ${s.dias_tueste} del tueste` : "",
                                s.proceso || "", s.variedad || ""].filter(Boolean).join(" · ");
  const it = (lbl, val, cls = "") => `<div class="nx ${cls}"><small>${lbl}</small><b>${val}</b></div>`;
  const tipo = s.tipo_defecto || tipoDefecto(s);
  const t0 = s.primeras_gotas > 0 ? s.primeras_gotas : null;
  const caudal = t0 && s.tiempo > t0 ? s.peso / (s.tiempo - t0) : s.caudal;
  const beans = [1, 2, 3, 4, 5].map(v => `<i class="${v <= s.gusto ? "on" : ""}"></i>`).join("");
  const notas = (s.notas_cata_lista || []).map(n => `<span class="tag note ${n === s.perfil ? "hit" : ""}" style="--accent:${color(n)}">${esc(n)}</span>`).join("")
    || `<span class="tag note">ninguna marcada</span>`;
  const defTag = tipo === "ninguno" ? `<span class="tag ok">Sin defectos</span>`
    : `<span class="tag ${{ agrio: "sour", aspero: "harsh", plano: "flat", agrio_aspero: "chan" }[tipo]}">${esc(DEFECTO_TXT[tipo])} · ${esc(INTENSIDAD_TXT[s.intensidad] || "Leve").toLowerCase()}</span>`;
  const cuerpoTag = `<span class="tag ${cuerpoAceptable(s.cuerpo) ? "note" : "harsh"}">Cuerpo ${esc(CUERPO_TXT[String(s.cuerpo)] || "—").toLowerCase()}</span>`;
  const good = r.diagnostico === "Shot conseguido";
  const ord = n => n + ".º";
  const dr = r.distancias || {};

  $("#sheetBody").innerHTML = `
    <section class="sh-sec"><h3>Receta</h3><div class="next">
      ${it("Molienda", fmt(s.molienda, 2) + (s.transicion && !s.purgado ? ` <span class="from">≈${fmt(s.molienda_efectiva, 2)}</span>` : ""))}
      ${it("Peso seco", fmt(s.dosis) + " g")}${it("Peso húmedo", fmt(s.peso) + " g")}
      ${it("Ratio", "1:" + s.ratio.toFixed(2))}
      ${vol ? it("Final", s.corte_manual ? "✂ lo cortaste" : "paró sola") : ""}
    </div></section>
    <section class="sh-sec"><h3>Extracción</h3><div class="next">
      ${it("Infusión", t0 ? fmt(t0, 0) + " s" : "sin medir")}${it("Extracción", fmt(s.tiempo, 0) + " s")}
      ${it(t0 ? "Caudal desde 1.ª gota" : "Caudal", fmt(caudal, 2) + " g/s")}
    </div>
    <p class="sh-line">Chorro <b>${esc(FLUJO_TXT[s.flujo] || s.flujo)}</b>${s.transicion && !s.purgado ? " · primer shot tras cambiar molienda" : ""}</p></section>
    <section class="sh-sec"><h3>Cata</h3>
      <div class="sh-cata"><div class="score big-score" title="Te gustó ${s.gusto}/5">${beans}</div><b>${s.gusto}/5</b></div>
      <div class="tags">${notas}</div>
      <div class="tags" style="margin-top:6px">${defTag}${cuerpoTag}</div>
      ${saborDetalle(s)}
      ${s.notas ? `<p class="sh-line">«${esc(s.notas)}»</p>` : ""}</section>
    ${prediccionDetalle(s)}
    <section class="sh-sec"><h3>Valoración</h3>
      <span class="badge ${good ? "good" : /canalizaci/i.test(r.diagnostico) ? "bad" : ""}">${esc(r.diagnostico)}</span>
      <p class="sh-action">${esc(r.accion)}</p><p class="sh-line">${esc(r.motivo)}</p>
      <p class="mini">Recalculada con los shots anteriores de este café, como cuando lo guardaste.</p></section>
    <section class="sh-sec"><h3>Comparado con tus otros shots de ${esc(s.cafe)}</h3>
      <div class="sh-cmp">
        <div class="chart-wrap"><svg id="sheetTarget" class="chart" viewBox="0 0 420 260" role="img" aria-label="Posición en la diana"></svg></div>
        <div class="sh-kpis">
          <div class="card kpi"><div><small>Distancia al objetivo</small><b>${fmt(d.distancia, 1)}</b>
            <p>${c.n > 1 ? `${ord(c.rank_distancia)} más cercano de ${c.n} · media ${fmt(c.distancia_media, 1)}` : "único shot de este café"}</p>
            <p>ratio ${dr.ratio > 0 ? "+" : ""}${fmt(dr.ratio, 1)} (${esc(dr.estado_ratio || "")}) · tiempo ${dr.tiempo > 0 ? "+" : ""}${fmt(dr.tiempo, 1)} (${esc(dr.estado_tiempo || "")})</p></div></div>
          <div class="card kpi"><div><small>Te gustó</small><b>${s.gusto}/5</b>
            <p>${c.n > 1 ? `${ord(c.rank_gusto)} de ${c.n} en este café · media ${fmt(c.gusto_medio, 1)}` : "único shot de este café"}</p>
            <p>${ord(c.rank_gusto_todos)} de ${c.n_todos} entre todos tus shots</p></div></div>
        </div>
      </div>
      <p class="mini">0 = centro de la zona objetivo · 1 = borde del rango. Los empates comparten puesto.</p></section>`;
  dibujarDianaDetalle(d);
  const sh = $("#shotSheet");
  sh.hidden = false;
  document.body.classList.add("sheet-open");
  requestAnimationFrame(() => sh.classList.add("open"));
  if (!history.state || !history.state.sheet) history.pushState({ sheet: true }, "");
  $(".sheet-x").focus({ preventScroll: true });
}

/* v1.14 · Perfil de sabor del shot (si lo valoraste) */
function saborDetalle(s) {
  const ks = escalas().filter(k => s[k] > 0);
  return ks.length ? `<div class="tags" style="margin-top:6px">${ks.map(k => `<span class="tag note">${esc(ESCALA_TXT[k] || k)} ${s[k]}/5</span>`).join("")}</div>` : "";
}

/* v1.14 · Lo que predijo la app ANTES de este shot frente a lo que salió */
function prediccionDetalle(s) {
  const r = s.receta_seguida ? `<p class="sh-line">✓ Hiciste exactamente ${esc(REC_ORIGEN_TXT[s.rec_origen] || "la receta cargada")}.</p>`
    : s.rec_dosis > 0 ? `<p class="sh-line">Cargaste ${esc(REC_ORIGEN_TXT[s.rec_origen] || "una receta")} (molienda ${fmt(s.rec_molienda, 2)} · ${fmt(s.rec_dosis)} g) pero la cambiaste.</p>` : "";
  if (!(s.pred_tiempo > 0)) return r ? `<section class="sh-sec"><h3>Predicción</h3>${r}</section>` : "";
  const barra = (lo, hi, pt, real) => {
    const a = Math.min(lo, real) - 2, b = Math.max(hi, real) + 2, x = v => ((v - a) / (b - a) * 100).toFixed(1) + "%";
    return `<div class="pred-bar"><span class="rng" style="left:${x(lo)};width:calc(${x(hi)} - ${x(lo)})"></span>
      <span class="pt" style="left:${x(pt)}"></span><span class="real ${real < lo || real > hi ? "fuera" : ""}" style="left:${x(real)}"></span></div>`;
  };
  const dentro = (v, lo, hi) => v >= lo && v <= hi ? "dentro del rango" : "fuera del rango";
  const t = `<div class="pred-line"><span class="sh-line">Tiempo: esperaba <b>${fmt(s.pred_tiempo, 0)} s</b> (${fmt(s.pred_t_lo, 0)}–${fmt(s.pred_t_hi, 0)}) · salió <b>${fmt(s.tiempo, 0)} s</b>, ${dentro(s.tiempo, s.pred_t_lo, s.pred_t_hi)}</span>${barra(s.pred_t_lo, s.pred_t_hi, s.pred_tiempo, s.tiempo)}</div>`;
  const p = s.corte_manual ? `<p class="mini">Lo cortaste: el peso no se compara con el previsto si paraba sola (≈ ${fmt(s.pred_peso, 0)} g).</p>`
    : `<div class="pred-line"><span class="sh-line">Peso: esperaba <b>${fmt(s.pred_peso, 0)} g</b> (${fmt(s.pred_p_lo, 0)}–${fmt(s.pred_p_hi, 0)}) · salió <b>${fmt(s.peso, 0)} g</b>, ${dentro(s.peso, s.pred_p_lo, s.pred_p_hi)}</span>${barra(s.pred_p_lo, s.pred_p_hi, s.pred_peso, s.peso)}</div>`;
  return `<section class="sh-sec"><h3>Predicción antes del shot</h3>${t}${p}${r}
    <p class="mini">Lo que esperaba la app con la molienda y la dosis que usaste, antes de ver el resultado (rango del 80 %). Sirve para medir cuánto acierta el modelo.</p></section>`;
}

function cerrarDetalle(desdeHistorial = false) {
  const sh = $("#shotSheet");
  if (sh.hidden) return;
  sh.classList.remove("open");
  document.body.classList.remove("sheet-open");
  setTimeout(() => { sh.hidden = true; }, 220);
  if (!desdeHistorial && history.state && history.state.sheet) history.back();
}

function dibujarDianaDetalle(d) {
  const el = $("#sheetTarget");
  el.innerHTML = "";
  const W = 420, H = 260, M = { l: 50, r: 14, t: 22, b: 34 }, obj = d.objetivos;
  const pts = d.comparacion.puntos;
  const ts = [obj.t_min, obj.t_max, ...pts.map(p => p.tiempo)], rs = [obj.ratio_min, obj.ratio_max, ...pts.map(p => p.ratio)];
  const x0 = Math.floor((Math.min(...ts) - 4) / 5) * 5, x1 = Math.ceil((Math.max(...ts) + 4) / 5) * 5;
  const y0 = Math.max(0, Math.floor((Math.min(...rs) - .3) * 2) / 2), y1 = Math.ceil((Math.max(...rs) + .3) * 2) / 2;
  const X = v => M.l + (v - x0) / (x1 - x0) * (W - M.l - M.r);
  const Y = v => H - M.b - (v - y0) / (y1 - y0) * (H - M.t - M.b);
  for (const v of niceTicks(x0, x1, 5)) { svg("line", { x1: X(v), x2: X(v), y1: M.t, y2: H - M.b, class: "grid" }, el); svgText(el, X(v), H - M.b + 18, v + " s", { "text-anchor": "middle" }); }
  for (const v of niceTicks(y0, y1, 5)) { svg("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), class: "grid" }, el); svgText(el, M.l - 8, Y(v) + 4, "1:" + fmt(v, 2), { "text-anchor": "end" }); }
  const zx = X(obj.t_min), zy = Y(obj.ratio_max);
  svg("rect", { x: zx, y: zy, width: X(obj.t_max) - zx, height: Y(obj.ratio_min) - zy, rx: 10, class: "zone" }, el);
  svg("line", { x1: X(obj.t_obj), x2: X(obj.t_obj), y1: zy - 6, y2: Y(obj.ratio_min) + 6, class: "cross" }, el);
  svg("line", { x1: zx - 6, x2: X(obj.t_max) + 6, y1: Y(obj.ratio_obj), y2: Y(obj.ratio_obj), class: "cross" }, el);
  pts.filter(p => !p.actual).forEach(p => {
    const c = svg("circle", { cx: X(p.tiempo), cy: Y(p.ratio), r: 5, class: "past" + (p.limpio ? "" : " dim") }, el);
    svg("title", {}, c).textContent = `1:${p.ratio.toFixed(2)} · ${fmt(p.tiempo, 0)} s · gusto ${p.gusto}/5 · distancia ${fmt(p.distancia, 1)}`;
  });
  const a = pts.find(p => p.actual);
  svg("circle", { cx: X(a.tiempo), cy: Y(a.ratio), r: 9, class: "now-ring" }, el);
  svg("circle", { cx: X(a.tiempo), cy: Y(a.ratio), r: 8, class: "now" }, el);
  const izq = X(a.tiempo) > W - 140;
  svgText(el, X(a.tiempo) + (izq ? -14 : 14), Y(a.ratio) + 4, `este · 1:${a.ratio.toFixed(2)}`, { class: "lbl-now", "text-anchor": izq ? "end" : "start" });
}

function renderJourney(shots) {
  const el = $("#journey");
  el.innerHTML = "";
  const W = 900, H = 260, M = { l: 44, r: 54, t: 34, b: 34 };
  if (shots.length < 2) {
    svgText(el, W / 2, H / 2, shots.length ? "Guarda al menos 2 shots para ver la evolución" : "Sin datos todavía", { "text-anchor": "middle", class: "empty" });
    return;
  }
  const n = shots.length;
  const X = i => M.l + i / (n - 1) * (W - M.l - M.r);
  const Y = v => H - M.b - v / 5 * (H - M.t - M.b);
  const rMin = Math.min(1, ...shots.map(s => s.ratio)), rMax = Math.max(3.5, ...shots.map(s => s.ratio));
  const YR = v => H - M.b - (v - rMin) / (rMax - rMin) * (H - M.t - M.b);

  const defs = svg("defs", {}, el);
  const lg = svg("linearGradient", { id: "areaG", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  svg("stop", { offset: "0", "stop-color": "var(--accent)", "stop-opacity": ".35" }, lg);
  svg("stop", { offset: "1", "stop-color": "var(--accent)", "stop-opacity": "0" }, lg);

  for (let v = 0; v <= 5; v++) {
    svg("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), class: "grid" }, el);
    svgText(el, M.l - 10, Y(v) + 4, v, { "text-anchor": "end" });
  }
  for (const v of niceTicks(rMin, rMax, 4)) svgText(el, W - M.r + 8, YR(v) + 4, "1:" + fmt(v, 1), { "text-anchor": "start" });
  svgText(el, M.l - 10, M.t - 16, "gusto", { "text-anchor": "end" });
  svgText(el, W - M.r + 8, M.t - 16, "ratio", { "text-anchor": "start" });

  const line = shots.map((s, i) => (i ? "L" : "M") + X(i) + " " + Y(s.gusto)).join(" ");
  svg("path", { d: `${line} L ${X(n - 1)} ${H - M.b} L ${X(0)} ${H - M.b} Z`, class: "area" }, el);
  svg("path", { d: line, class: "l1" }, el);
  svg("path", { d: shots.map((s, i) => (i ? "L" : "M") + X(i) + " " + YR(s.ratio)).join(" "), class: "l2" }, el);
  shots.forEach((s, i) => {
    const tipo = tipoDefecto(s);
    const col = { agrio_aspero: "var(--bad)", agrio: "var(--sour)", aspero: "var(--harsh)", plano: "var(--flat)" }[tipo] || "var(--accent)";
    const c = svg("circle", { cx: X(i), cy: Y(s.gusto), r: 6, style: `fill:${col};stroke:var(--bg);stroke-width:2.5` }, el);
    svg("title", {}, c).textContent = `${s.cafe} · te gustó ${s.gusto}/5 · 1:${s.ratio.toFixed(2)} · ${DEFECTO_TXT[tipo]}${s.notas_cata_lista.length ? " · notaste " + s.notas_cata_lista.join(", ") : ""}`;
    if (s.logrado && s.perfil !== "Equilibrado" && esLimpio(s)) svgText(el, X(i) - 4, Y(s.gusto) - 11, "✓", { class: "check" });
    if (n <= 24) svgText(el, X(i), H - M.b + 18, i + 1, { "text-anchor": "middle" });
  });
}

function bindHistorial() {
  $("#shotSheet").addEventListener("click", e => { if (e.target.closest("[data-close]")) cerrarDetalle(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") cerrarDetalle(); });
  window.addEventListener("popstate", () => cerrarDetalle(true));
  $("#histFilter").addEventListener("click", e => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    state.histFilter = b.dataset.v || null;
    renderHistorial();
  });
  $("#timeline").addEventListener("keydown", e => {
    const fila = e.target.closest(".shot[data-open]");
    if (fila && e.target === fila && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirDetalle(fila.dataset.open); }
  });
  $("#timeline").addEventListener("click", async e => {
    const b = e.target.closest(".del");
    if (!b) {
      const fila = e.target.closest(".shot[data-open]");
      if (fila) abrirDetalle(fila.dataset.open);
      return;
    }
    if (!b.classList.contains("confirm")) {
      $$(".del.confirm").forEach(x => { x.classList.remove("confirm"); x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>'; });
      b.classList.add("confirm"); b.textContent = "¿Borrar?";
      return;
    }
    try {
      await api("/api/shots/" + b.dataset.id, { method: "DELETE" });
      toast("Shot eliminado");
      await loadCafes();
      await renderHistorial();
      reloadPast();
    } catch (err) { toast(err.message, true); }
  });
}

/* ---------- 9. Calibración ---------- */
async function renderCalibracion() {
  const cafes = state.cafes;
  if (!state.calCafe || !cafes.some(c => c.nombre === state.calCafe)) {
    state.calCafe = cafes.some(c => c.nombre === state.form.cafe) ? state.form.cafe : cafes[0]?.nombre || null;
  }
  $("#calFilter").innerHTML = cafes.map(c => `<button type="button" class="chip ${state.calCafe === c.nombre ? "on" : ""}" data-v="${esc(c.nombre)}" style="--c:${color(c.perfil)}"><i></i>${esc(c.nombre)} <span class="n">${c.n}</span></button>`).join("");

  const chart = $("#calChart"), side = $("#calSide");
  chart.innerHTML = "";
  if (!state.calCafe) {
    svgText(chart, 320, 190, "Guarda shots para calibrar tu molino", { "text-anchor": "middle", class: "empty" });
    side.innerHTML = `<div class="card"><p class="hint" style="margin:0">Sin cafés registrados.</p></div>`;
    return;
  }
  const info = cafes.find(c => c.nombre === state.calCafe);
  const [data, obj] = await Promise.all([
    api("/api/calibracion?cafe=" + encodeURIComponent(state.calCafe)),
    api(`/api/objetivos?tueste=${encodeURIComponent(info.tueste)}&perfil=${encodeURIComponent(info.perfil)}`).catch(() => null),
  ]);
  const cal = data.calibracion;
  const pts = data.puntos;

  const W = 640, H = 380, M = { l: 54, r: 22, t: 36, b: 46 };
  const gs = pts.map(p => p.molienda), ts = pts.map(p => p.tiempo);
  if (obj) ts.push(obj.t_min, obj.t_max);
  let gMin = Math.min(...gs), gMax = Math.max(...gs);
  let gStar = null;
  if (cal && Math.abs(cal.b) > 1e-6 && obj) {
    gStar = (obj.t_obj - cal.a - cal.c * cal.dosis_media) / cal.b;
    if (Number.isFinite(gStar) && Math.abs(gStar - (gMin + gMax) / 2) < 30) { gMin = Math.min(gMin, gStar); gMax = Math.max(gMax, gStar); }
    else gStar = null;
  }
  const padG = Math.max(1, (gMax - gMin) * .15);
  const x0 = gMin - padG, x1 = gMax + padG;
  const y0 = Math.max(0, Math.floor((Math.min(...ts) - 5) / 5) * 5), y1 = Math.ceil((Math.max(...ts) + 5) / 5) * 5;
  const X = v => M.l + (v - x0) / (x1 - x0) * (W - M.l - M.r);
  const Y = v => H - M.b - (v - y0) / (y1 - y0) * (H - M.t - M.b);

  for (const v of niceTicks(x0, x1, 8)) { svg("line", { x1: X(v), x2: X(v), y1: M.t, y2: H - M.b, class: "grid" }, chart); svgText(chart, X(v), H - M.b + 20, fmt(v, 1), { "text-anchor": "middle" }); }
  for (const v of niceTicks(y0, y1, 6)) { svg("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), class: "grid" }, chart); svgText(chart, M.l - 10, Y(v) + 4, v + " s", { "text-anchor": "end" }); }
  svg("line", { x1: M.l, x2: W - M.r, y1: H - M.b, y2: H - M.b, class: "ax" }, chart);
  svg("line", { x1: M.l, x2: M.l, y1: M.t, y2: H - M.b, class: "ax" }, chart);
  svgText(chart, W - M.r, H - 8, `molienda → (${state.meta.numero_alto_es_grueso ? "más grueso" : "más fino"})`, { "text-anchor": "end" });
  svgText(chart, M.l, M.t - 14, "tiempo ↑", { "text-anchor": "middle" });

  if (obj) {
    svg("rect", { x: M.l, y: Y(obj.t_max), width: W - M.l - M.r, height: Y(obj.t_min) - Y(obj.t_max), class: "band" }, chart);
    svgText(chart, W - M.r - 8, Y(obj.t_max) + 16, `tiempo objetivo ${obj.t_min}–${obj.t_max} s`, { "text-anchor": "end", class: "zone-lbl" });
  }
  if (cal) {
    const f = g => cal.a + cal.b * g + cal.c * cal.dosis_media;
    svg("line", { x1: X(x0), y1: Y(clamp(f(x0), y0, y1)), x2: X(x1), y2: Y(clamp(f(x1), y0, y1)), class: "reg" }, chart);
    if (gStar !== null) {
      svg("line", { x1: X(gStar), x2: X(gStar), y1: Y(obj.t_obj), y2: H - M.b, class: "cross", "stroke-dasharray": "4 4", style: "opacity:.9" }, chart);
      svg("circle", { cx: X(gStar), cy: Y(obj.t_obj), r: 8, class: "next-pt" }, chart);
      svgText(chart, X(gStar) + 12, Y(obj.t_obj) - 12, `≈ ${fmt(gStar, 1)} → ${obj.t_obj} s`, { class: "lbl-now", style: "fill:var(--accent)" });
    }
  }
  pts.forEach(p => {
    const c = svg("circle", { cx: X(p.molienda), cy: Y(p.tiempo), r: 6.5, class: "pt" + (p.canalizacion || p.corte_manual ? " bad" : "") }, chart);
    svg("title", {}, c).textContent = `Molienda ${p.molienda} · ${p.tiempo} s · ${p.dosis} g${p.canalizacion ? " · canalización (excluido)" : p.corte_manual ? " · cortado a mano (excluido)" : ""}`;
  });

  const ring = (frac, label) => {
    const C = 2 * Math.PI * 30;
    return `<svg class="ring" viewBox="0 0 74 74"><circle class="bg" cx="37" cy="37" r="30"/>
      <circle class="fg" cx="37" cy="37" r="30" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - clamp(frac, 0, 1))}"/>
      <text x="37" y="38">${label}</text></svg>`;
  };
  let html = "";
  if (!cal) {
    html += `<div class="card kpi">${ring(data.n / data.minimo, `${data.n}/${data.minimo}`)}
      <div><small>Calibrando</small><b>Faltan ${Math.max(0, data.minimo - data.n)} shots</b>
      <p>Necesita ${data.minimo} shots sin canalización, que pararan solos y con al menos dos moliendas distintas.</p></div></div>`;
  } else {
    const fiab = cal.r2 >= .7 ? "alta" : cal.r2 >= .4 ? "media" : "baja";
    html += `<div class="card kpi">${ring(cal.r2, fmt(cal.r2, 2))}
      <div><small>Fiabilidad (R²)</small><b>${fiab}</b><p>${cal.n} shots usados en el ajuste</p></div></div>`;
    html += `<div class="card kpi"><div><small>Cada paso hacia fino</small><b>${cal.s_por_paso ? "+" + fmt(cal.s_por_paso, 1) + " s" : "sin relación clara"}</b>
      <p>${cal.s_por_paso ? "La app ya usa este dato para decidir cuántos números mover." : "Prueba moliendas más separadas para que se vea el efecto."}</p></div></div>`;
    html += `<div class="card kpi"><div><small>Cada gramo extra de dosis</small><b>${cal.s_por_gramo >= 0 ? "+" : ""}${fmt(cal.s_por_gramo, 1)} s</b><p>Efecto estimado de la dosis sobre el tiempo.</p></div></div>`;
    if (gStar !== null) html += `<div class="card kpi"><div><small>Molienda estimada para ${obj.t_obj} s</small><b>≈ ${fmt(gStar, 1)}</b>
      <p>Con ${fmt(cal.dosis_media)} g de dosis. Estimación: compruébala con un shot.</p></div></div>`;
  }
  if (data.mejor) {
    const b = data.mejor;
    html += `<div class="card best"><small class="hint" style="margin:0">MEJOR SHOT HASTA AHORA</small>
      <h3>${esc(state.calCafe)} · te gustó ${b.gusto}/5${b.logrado && b.perfil !== "Equilibrado" ? ` · salió ${esc(minus(b.perfil))}` : ""}</h3>
      <div class="rec">Molienda <span>${fmt(b.molienda, 2)}</span> · ${fmt(b.dosis)} → ${fmt(b.peso)} g · ${fmt(b.tiempo, 0)} s${b.corte_manual ? " · cortado a mano" : ""}</div>
      <button type="button" class="btn primary small" id="loadBest"><svg viewBox="0 0 24 24"><path d="M4 12h14M13 6l6 6-6 6"/></svg>Cargar en Dial-in</button>
      <p class="counts" style="margin-top:10px">Para elegir según lo que buscas, usa la pestaña «¿Qué buscas?».</p></div>`;
  }
  side.innerHTML = html;
  const lb = $("#loadBest");
  if (lb) lb.addEventListener("click", () => {
    const b = data.mejor;
    cargarEnDial({ cafe: b.cafe, molienda: b.molienda, dosis: b.dosis, objetivo: b.perfil, corte: b.corte_manual,
      msg: { h: b.corte_manual ? `Mejor shot cargado: ${textoCorte(b.peso, b.tiempo)}` : `Mejor shot cargado: ${fmt(b.peso)} g en ~${fmt(b.tiempo, 0)} s`,
             p: "Prepara el shot y apunta tiempo, peso y cata." } });
    toast("Mejor shot cargado");
  });
}

function bindCalibracion() {
  $("#calFilter").addEventListener("click", e => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    state.calCafe = b.dataset.v;
    renderCalibracion();
  });
}

/* ---------- 10. Ajustes ---------- */
function updBox(html, cls = "") {
  const box = $("#updBox");
  box.className = "upd " + cls;
  box.innerHTML = html;
  box.hidden = false;
}

async function renderAjustes() {
  let a;
  try { a = await api("/api/ajustes"); } catch (e) { toast(e.message, true); return; }
  $("#verInfo").textContent = a.version === a.version_instalada
    ? `tienes la v${a.version}` : `instalada v${a.version_instalada} · en uso v${a.version} (reinicia la app)`;
  $("#backups").innerHTML = a.backups.length ? a.backups.map((b, i) => `
    <div class="bk"><b>v${esc(b.version)}</b>
      <span>Guardada al instalar la v${esc(b.hacia)} · ${esc(b.fecha)}</span>
      ${i === 0 ? `<button type="button" class="btn danger small" id="undoBtn" data-v="${esc(b.version)}">Volver a v${esc(b.version)}</button>` : ""}
    </div>`).join("")
    : `<p class="empty-small">Aún no hay ninguna. Se guarda una copia automática cada vez que instalas una actualización.</p>`;
  rellenarEquipo(a.equipo);
  renderImportar();
}

async function revisarPaquete(file) {
  if (!file) return;
  state.updFile = file;
  if (!/\.zip$/i.test(file.name)) { updBox(`<h3>Archivo no válido</h3><p>Elige el archivo .zip de la actualización.</p>`, "err"); return; }
  updBox(`<h3><span class="spinner"></span>Revisando ${esc(file.name)}…</h3>`);
  try {
    const r = await enviarZip("/api/update/revisar", file);
    const lista = r.archivos.map(x => `<li><i class="${x.estado}">${x.estado}</i>${esc(x.ruta)}</li>`).join("") +
      r.eliminar.map(x => `<li><i class="eliminar">eliminar</i>${esc(x)}</li>`).join("");
    updBox(`<div class="vers">v${esc(r.actual)} → <span>v${esc(r.version)}</span></div>
      ${r.notas ? `<p>${esc(r.notas)}</p>` : ""}
      <details><summary>${r.archivos.length} archivo${r.archivos.length === 1 ? "" : "s"}${r.eliminar.length ? ` · ${r.eliminar.length} a eliminar` : ""}</summary><ul>${lista}</ul></details>
      ${r.cambia_requirements ? `<p>⚠ Esta actualización necesita paquetes nuevos de Python. Después de instalarla, ejecuta en PowerShell, dentro de la carpeta: <code>python -m pip install -r requirements.txt</code></p>` : ""}
      <div class="hero-btns">
        <button type="button" class="btn primary" id="instBtn"><svg viewBox="0 0 24 24"><path d="M12 4v12M7 11l5 5 5-5M4 20h16"/></svg>Instalar v${esc(r.version)}</button>
        <button type="button" class="btn ghost" id="cancelBtn">Cancelar</button>
      </div>`);
  } catch (e) {
    updBox(`<h3>No se puede instalar</h3><p>${esc(e.message)}</p>`, "err");
    $("#updFile").value = "";
  }
}

async function instalarPaquete() {
  const file = state.updFile;
  if (!file) return;
  updBox(`<h3><span class="spinner"></span>Instalando y ejecutando las pruebas…</h3><p>Puede tardar unos segundos. No cierres la ventana negra.</p>`);
  try {
    const r = await enviarZip("/api/update/instalar", file);
    updBox(`<h3>✓ Versión ${esc(r.version)} instalada</h3>
      <p>Copia de seguridad de la v${esc(r.anterior)} guardada · ${r.archivos} archivo${r.archivos === 1 ? "" : "s"} actualizados · ${esc(r.pruebas)}.</p>
      <p id="rstMsg"></p>`, "ok");
    esperarReinicio(r.version, r.reinicio, `Actualizada a la v${r.version}`);
  } catch (e) {
    updBox(`<h3>No se ha instalado</h3><p>${esc(e.message)}</p>
      ${e.detalle ? `<details><summary>Ver el resultado de las pruebas (para pasárselo a Copilot)</summary><pre>${esc(e.detalle)}</pre></details>` : ""}`, "err");
  } finally {
    state.updFile = null;
    $("#updFile").value = "";
  }
}

/* ---------- 10b. Importar shots del móvil (v1.14.1, solo PC) ---------- */
function impBox(html, cls = "") {
  const box = $("#impBox");
  box.className = "upd " + cls;
  box.innerHTML = html;
  box.hidden = false;
}

async function enviarCSV(path, file) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "text/csv" }, body: file });
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) throw errorDe(res, data);
  return data;
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
function listaShots(lista) {
  return `<ul>${lista.map(s => `<li>${esc(s.fecha || "sin fecha")} · ${esc(s.cafe)} · ${fmt(+s.molienda)} · ${fmt(+s.dosis)} g → ${fmt(+s.peso)} g en ${fmt(+s.tiempo)} s · ${s.gusto}/5</li>`).join("")}</ul>`;
}

async function renderImportar() {
  if (!$("#impHist")) return;
  let r;
  try { r = await api("/api/importar/historial"); } catch { return; }
  const h = r.historial;
  $("#impInfo").textContent = h.length ? `última: ${h[0].fecha}` : "una vez al mes";
  $("#impHist").innerHTML = h.length ? `<details class="imp-hist"><summary>Importaciones anteriores (${h.length})</summary>
    ${h.map((e, i) => `<div class="bk"><b>${esc(e.fecha)}</b>
      <span>${e.deshecha ? "deshecha · " : ""}${e.modo === "combinar" ? "combinada" : "reemplazó"} · ${e.antes} → ${e.despues} shots · ${plural(e.nuevos, "nuevo", "nuevos")}${e.quitados ? ` · ${e.quitados} quitados` : ""}${e.archivo ? ` · ${esc(e.archivo)}` : ""}</span>
      ${i === h.findIndex(x => !x.deshecha) ? `<button type="button" class="btn danger small" id="impUndo">Deshacer esta importación</button>` : ""}
    </div>`).join("")}</details>` : "";
}

async function revisarCSV(file, quitar = false) {
  if (!file) return;
  state.impFile = file;
  if (!/\.csv$/i.test(file.name)) { impBox(`<h3>Archivo no válido</h3><p>Elige el archivo .csv exportado desde el móvil.</p>`, "err"); return; }
  impBox(`<h3><span class="spinner"></span>Leyendo ${esc(file.name)}…</h3>`);
  try {
    const r = await enviarCSV(`/api/importar/revisar?quitar_duplicados=${quitar}`, file);
    state.impRev = r;
    const avisos = r.avisos.length ? `<details><summary>⚠ ${plural(r.avisos.length, "aviso", "avisos")}</summary><ul>${r.avisos.map(a => `<li>${esc(a)}</li>`).join("")}</ul></details>` : "";
    const soloPc = r.solo_pc ? `<p>⚠ <b>${plural(r.solo_pc, "shot está", "shots están")} solo en el PC</b> (no en el archivo). Con «Reemplazar» se quitan; con «Combinar» se conservan.</p>
      <details><summary>Ver cuáles</summary>${listaShots(r.lista_solo_pc)}</details>` : "";
    const camb = r.cambiados ? `<details><summary>${plural(r.cambiados, "shot cambiado", "shots cambiados")} en el móvil (p. ej. cata corregida)</summary>${listaShots(r.lista_cambiados)}</details>` : "";
    const dup = r.duplicados || quitar ? `<label class="switch"><input type="checkbox" id="impDup" ${quitar ? "checked" : ""}><span class="track"></span>Quitar ${plural(r.duplicados, "posible duplicado", "posibles duplicados")} del archivo</label>
      ${r.lista_duplicados.length ? `<details><summary>Ver cuáles</summary>${listaShots(r.lista_duplicados)}</details>` : ""}` : "";
    const cafes = r.cafes_nuevos.map(c => `${esc(c.cafe)} (${c.n})`).join(", ");
    impBox(`<div class="vers">${r.en_pc} → <span>${r.tras_reemplazar} shots</span></div>
      <p>El archivo tiene <b>${r.en_archivo}</b> shots${r.desde ? ` (${esc(r.desde.slice(0, 10))} → ${esc(r.hasta.slice(0, 10))})` : ""}:
        <b>${plural(r.nuevos, "nuevo", "nuevos")}</b>, ${r.ya_estaban} ya estaban${r.cambiados ? `, ${r.cambiados} cambiados` : ""}.</p>
      ${r.nuevos ? `<details><summary>Nuevos${cafes ? `: ${cafes}` : ""}</summary>${listaShots(r.lista_nuevos)}</details>` : ""}
      ${camb}${soloPc}${dup}${avisos}
      <div class="hero-btns">
        <button type="button" class="btn primary" id="impReemplazar" ${r.solo_pc ? 'data-ojo="1"' : ""}>Reemplazar con el móvil (${r.tras_reemplazar})</button>
        ${r.solo_pc || r.cambiados ? `<button type="button" class="btn ghost" id="impCombinar">Combinar (${r.tras_combinar})</button>` : ""}
        <button type="button" class="btn ghost" id="impCancel">Cancelar</button>
      </div>
      <p class="set-p">Reemplazar: tu historial del PC queda igual que el del móvil. Combinar: conserva los del PC y añade solo los nuevos.</p>`);
  } catch (e) {
    impBox(`<h3>No se puede importar</h3><p>${esc(e.message)}</p>${e.detalle ? `<p class="set-p">${esc(e.detalle)}</p>` : ""}`, "err");
    $("#impFile").value = ""; state.impFile = null;
  }
}

async function aplicarCSV(modo) {
  const file = state.impFile;
  if (!file) return;
  const quitar = !!$("#impDup")?.checked;
  impBox(`<h3><span class="spinner"></span>Guardando una copia e importando…</h3>`);
  try {
    const r = await enviarCSV(`/api/importar/aplicar?modo=${modo}&quitar_duplicados=${quitar}&nombre=${encodeURIComponent(file.name)}`, file);
    impBox(`<h3>✓ Importado</h3><p>${r.antes} → <b>${r.despues}</b> shots · ${plural(r.nuevos, "nuevo", "nuevos")}${r.quitados ? ` · ${r.quitados} quitados` : ""}${r.duplicados_quitados ? ` · ${r.duplicados_quitados} duplicados quitados` : ""}.</p>
      <p class="set-p">Copia de antes: data/importaciones/${esc(r.copia)}. Recargando…</p>`, "ok");
    setTimeout(() => location.reload(), 1500);
  } catch (e) {
    impBox(`<h3>No se ha importado</h3><p>${esc(e.message)}</p><p class="set-p">Tus shots no han cambiado.</p>`, "err");
  } finally { state.impFile = null; $("#impFile").value = ""; }
}

async function deshacerImportacion(b) {
  if (!b.classList.contains("confirm")) {
    b.classList.add("confirm"); b.textContent = "¿Seguro? Pulsa otra vez para deshacer"; return;
  }
  b.disabled = true;
  const pedir = forzar => api(`/api/importar/deshacer${forzar ? "?forzar=true" : ""}`, { method: "POST" });
  try {
    let r;
    try { r = await pedir(false); } catch (e) {
      if (e.detalle !== "cambios" || !confirm(e.message + "\n\n¿Deshacer igualmente? (se guarda una copia del estado actual)")) throw e;
      r = await pedir(true);
    }
    impBox(`<h3>↩ Importación deshecha</h3><p>Vuelves a tener ${r.shots} shots, como antes del ${esc(r.fecha)}. Recargando…</p>`, "ok");
    setTimeout(() => location.reload(), 1500);
  } catch (e) { toast(e.message, true); b.disabled = false; }
}

function bindImportar() {
  const input = $("#impFile"), drop = $("#impDrop");
  if (!input || !drop) return;   // móvil: tiene su propia importación (movil.js)
  input.addEventListener("change", () => revisarCSV(input.files[0]));
  ["dragenter", "dragover"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(t => drop.addEventListener(t, () => drop.classList.remove("over")));
  drop.addEventListener("drop", e => { e.preventDefault(); revisarCSV(e.dataTransfer.files[0]); });
  $("#impBox").addEventListener("click", e => {
    const rep = e.target.closest("#impReemplazar");
    if (rep) {
      if (rep.dataset.ojo && !rep.classList.contains("confirm")) {
        rep.classList.add("confirm"); rep.textContent = `Se quitan ${state.impRev.solo_pc} del PC · pulsa otra vez`; return;
      }
      aplicarCSV("reemplazar");
    }
    if (e.target.closest("#impCombinar")) aplicarCSV("combinar");
    if (e.target.closest("#impCancel")) { $("#impBox").hidden = true; state.impFile = null; input.value = ""; }
  });
  $("#impBox").addEventListener("change", e => { if (e.target.id === "impDup") revisarCSV(state.impFile, e.target.checked); });
  $("#impHist").addEventListener("click", e => { const b = e.target.closest("#impUndo"); if (b) deshacerImportacion(b); });
}

async function esperarReinicio(version, reinicio, aviso) {
  const msg = $("#rstMsg");
  const manual = "Para terminar, cierra la ventana negra de Espresso Lab y vuelve a abrir <b>Abrir Espresso Lab.bat</b>.";
  if (!reinicio) { msg.innerHTML = manual; return; }
  msg.innerHTML = `<span class="spinner" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>Reiniciando la app…`;
  const t0 = Date.now();
  await sleep(1500);
  while (Date.now() - t0 < 45000) {
    try {
      const m = await api("/api/meta");
      if (m.version === version) {
        try { sessionStorage.setItem("el-aviso", aviso); } catch { /* nada */ }
        location.reload();
        return;
      }
    } catch { /* el servidor aún está arrancando */ }
    await sleep(700);
  }
  msg.innerHTML = "La app no ha vuelto sola. " + manual;
}

function rellenarEquipo(e) {
  state.equipo = { ...e };
  $$("#eqModo button").forEach(b => b.classList.toggle("on", b.dataset.v === e.modo_maquina));
  $$("#eqDir button").forEach(b => b.classList.toggle("on", b.dataset.v === String(e.numero_alto_es_grueso)));
  rellenarEquipoParcial();
  $("#eqGotasMin").value=e.primeras_gotas_min ?? 8;
  $("#eqGotasMax").value=e.primeras_gotas_max ?? 12;
  $("#eqPrefMin").value=e.dosis_preferida?.[0] ?? 17;
  $("#eqPrefMax").value=e.dosis_preferida?.[1] ?? 19;
  $("#eqHabitual").value=e.dosis_habitual ?? 18;
  $("#eqAhorro").checked=e.priorizar_ahorro !== false;
  $("#eqMantener").checked=e.preferir_mantener_molienda !== false;
  $("#eqPaso").value = e.paso_molienda;
  $("#eqMin").value = e.dosis_cesta[0];
  $("#eqMax").value = e.dosis_cesta[1];
  $("#eqErr").hidden = true;
  $$("#equipoForm input").forEach(i => i.classList.remove("invalid"));
}

async function guardarEquipo(ev) {
  ev.preventDefault();
  const err = $("#eqErr");
  const paso = num($("#eqPaso").value), dMin = num($("#eqMin").value), dMax = num($("#eqMax").value);
  $$("#equipoForm input").forEach(i => i.classList.remove("invalid"));
  const mal = [];
  if (!(paso > 0)) mal.push("#eqPaso");
  if (!(dMin > 0)) mal.push("#eqMin");
  if (!(dMax > dMin)) mal.push("#eqMax");
  if (!(num($("#eqGotasMin").value) < num($("#eqGotasMax").value))) mal.push("#eqGotasMax");
  if (!(dMin <= num($("#eqPrefMin").value) && num($("#eqPrefMin").value) <= num($("#eqHabitual").value)
    && num($("#eqHabitual").value) <= num($("#eqPrefMax").value) && num($("#eqPrefMax").value) <= dMax)) mal.push("#eqPrefMax");
  if (mal.length) {
    mal.forEach(s => $(s).classList.add("invalid"));
    err.textContent = "Revisa los valores marcados: deben ser números y la dosis máxima mayor que la mínima.";
    err.hidden = false;
    return;
  }
  try {
    const r = await api("/api/ajustes", { method: "PUT", body: { ...state.equipo, paso_molienda: paso, dosis_cesta: [dMin, dMax], primeras_gotas_defecto: (num($("#eqGotasMin").value) + num($("#eqGotasMax").value))/2,
      primeras_gotas_min: num($("#eqGotasMin").value), primeras_gotas_max: num($("#eqGotasMax").value),
      dosis_preferida: [num($("#eqPrefMin").value),num($("#eqPrefMax").value)],
      dosis_habitual: num($("#eqHabitual").value),
      priorizar_ahorro: $("#eqAhorro").checked,
      preferir_mantener_molienda: $("#eqMantener").checked } });
    rellenarEquipo(r.equipo);
    state.meta = await api("/api/meta");
    aplicarMeta(); updateLive(); analizar();
    toast("Ajustes guardados");
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  }
}

function bindAjustes() {
  const input = $("#updFile"), drop = $("#drop");
  bindImportar();
  input.addEventListener("change", () => revisarPaquete(input.files[0]));
  ["dragenter", "dragover"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(t => drop.addEventListener(t, () => drop.classList.remove("over")));
  drop.addEventListener("drop", e => { e.preventDefault(); revisarPaquete(e.dataTransfer.files[0]); });

  $("#updBox").addEventListener("click", e => {
    if (e.target.closest("#instBtn")) instalarPaquete();
    if (e.target.closest("#cancelBtn")) { $("#updBox").hidden = true; state.updFile = null; $("#updFile").value = ""; }
  });

  $("#backups").addEventListener("click", async e => {
    const b = e.target.closest("#undoBtn");
    if (!b) return;
    if (!b.classList.contains("confirm")) {
      b.classList.add("confirm");
      b.textContent = `¿Seguro? Pulsa otra vez para volver a v${b.dataset.v}`;
      return;
    }
    b.disabled = true;
    try {
      const r = await api("/api/update/deshacer", { method: "POST" });
      updBox(`<h3>↩ Restaurada la v${esc(r.version)}</h3><p>Se ha deshecho la v${esc(r.desde)}. Tus datos no se han tocado.</p><p id="rstMsg"></p>`, "ok");
      $("#updBox").scrollIntoView({ behavior: "smooth", block: "center" });
      esperarReinicio(r.version, r.reinicio, `Vuelta a la v${r.version}`);
    } catch (err) { toast(err.message, true); b.disabled = false; }
  });

  $("#pkgDatos").addEventListener("change", e => { $("#pkgBtn").href = "/api/paquete" + (e.target.checked ? "?datos=true" : ""); });

  $("#eqModo").addEventListener("click", e => {
    const b = e.target.closest("button[data-v]");
    if (b) { state.equipo.modo_maquina = b.dataset.v; rellenarEquipoParcial(); }
  });
  $("#eqDir").addEventListener("click", e => {
    const b = e.target.closest("button[data-v]");
    if (b) { state.equipo.numero_alto_es_grueso = b.dataset.v === "true"; rellenarEquipoParcial(); }
  });
  $("#eqCorte").addEventListener("click", e => {
    const b = e.target.closest("button[data-v]");
    if (b) { state.equipo.puedo_cortar = b.dataset.v === "true"; rellenarEquipoParcial(); }
  });
  $("#equipoForm").addEventListener("submit", guardarEquipo);
}
function rellenarEquipoParcial() {
  $$("#eqModo button").forEach(b => b.classList.toggle("on", b.dataset.v === state.equipo.modo_maquina));
  $$("#eqDir button").forEach(b => b.classList.toggle("on", b.dataset.v === String(state.equipo.numero_alto_es_grueso)));
  $$("#eqCorte button").forEach(b => b.classList.toggle("on", b.dataset.v === String(state.equipo.puedo_cortar !== false)));
  $("#eqCorteField").hidden = state.equipo.modo_maquina !== "volumetrico";
}

/* ---------- 11. Tema, pestañas y arranque ---------- */
/* Escritorio: las dos columnas de Dial-in ocupan el alto de la ventana y
   hacen scroll cada una por su cuenta (barra invisible, ver styles.css). */
function ajustarAlturaDial() {
  const grid = $(".dial-grid");
  if (!grid || !$("#view-dial").classList.contains("active")) return;
  if (innerWidth <= 1020) { grid.style.removeProperty("--dial-h"); return; }
  const top = grid.getBoundingClientRect().top + scrollY;
  grid.style.setProperty("--dial-h", Math.max(420, innerHeight - top - 18) + "px");
  marcarFinal();
}
function marcarFinal() {
  $$(".col-in, .col-out").forEach(c => c.classList.toggle("end", c.scrollTop + c.clientHeight >= c.scrollHeight - 4));
}

function moveInk() {
  const t = $(".tab.active"), ink = $(".tab-ink");
  if (!t) return;
  ink.style.width = t.offsetWidth + "px";
  ink.style.transform = `translateX(${t.offsetLeft - 4}px)`;
}
/* v1.13 · Pestaña «Modelo»: la página interactiva (modelo.html) en un marco. Lee tus shots con la
   misma API que el resto de la app y se abre con el café, el perfil y el tueste de Dial-in. */
function cargarModelo() {
  const fr = $("#modeloFrame"), f = state.form;
  if (!fr) return;
  const css = document.querySelector('link[rel="stylesheet"]').getAttribute("href") || "";
  const base = css.startsWith("/static/") ? "/static/" : "";
  const q = new URLSearchParams({ cafe: cafeExacto(f.cafe)?.nombre || "", perfil: f.perfil, tueste: f.tueste, v: state.meta?.version || "" });
  const src = `${base}modelo.html#${q}`;
  if (fr.getAttribute("src") !== src) fr.src = src;   // v1.13.1: si solo cambia el café o el perfil, la página se actualiza sin recargar
  requestAnimationFrame(altoModelo);
}
/* v1.13.1: la página del modelo ocupa el alto visible de la ventana (sin scroll en el PC) */
function altoModelo() {
  const fr = $("#modeloFrame");
  if (!fr || !fr.offsetParent) return;
  const top = fr.getBoundingClientRect().top + window.scrollY;
  fr.style.height = Math.max(520, window.innerHeight - top - 12) + "px";
}
function showView(name) {
  $$(".tab").forEach(t => t.classList.toggle("active", t.dataset.view === name));
  $$(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + name));
  moveInk();
  if (name !== "buscar") setAccent(state.form.perfil);
  if (name === "buscar") renderBuscar();
  if (name === "hist") renderHistorial();
  if (name === "cal") renderCalibracion();
  if (name === "modelo") cargarModelo();
  const t = $(`.tab[data-view="${name}"]`);
  if (t && t.scrollIntoView) t.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  if (name === "ajustes") renderAjustes();
  if (name === "dial") { renderTarget(); requestAnimationFrame(ajustarAlturaDial); }
}
function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem("el-theme"); } catch { /* sin almacenamiento */ }
  const theme = saved || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  document.documentElement.dataset.theme = theme;
  $("#themeBtn").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("el-theme", next); } catch { /* nada */ }
  });
}

async function init() {
  initTheme();
  // v1.13: mostrar u ocultar la teórica y tu diana (azul hielo)
  for (const [id, cls] of [["#dvTeoSw", "sin-teo"], ["#dvMiaSw", "sin-mia"]]) {
    const el = $(id);
    if (el) el.addEventListener("change", () => $("#target").closest(".dv-wrap, .card").classList.toggle(cls, !el.checked));
  }
  $$(".tab").forEach(t => t.addEventListener("click", () => showView(t.dataset.view)));
  window.addEventListener("resize", () => { moveInk(); ajustarAlturaDial(); altoModelo(); });
  // v1.10: controles de la Diana (Reproducir, historial, Fantasmas, Estela) y lienzo estrecho en móvil
  DianaDibujo.conectar(dianaUI, () => state.past.length, renderTarget);
  let anchoDiana = $("#target")?.parentElement?.clientWidth || 0;
  window.addEventListener("resize", debounce(() => {
    const w = $("#target")?.parentElement?.clientWidth || 0;
    if ((w < 520) !== (anchoDiana < 520)) { dianaUI.prev = null; renderTarget(); }
    anchoDiana = w;
  }, 150));
  $$(".col-in, .col-out").forEach(c => c.addEventListener("scroll", marcarFinal, { passive: true }));
  try {
    state.meta = await api("/api/meta");
  } catch {
    $("#heroEmpty h2").textContent = "No se puede conectar con el servidor";
    $("#heroEmpty p").textContent = "¿Está abierta la ventana de Espresso Lab (Abrir Espresso Lab.bat)?";
    return;
  }
  $("#version").textContent = "v" + state.meta.version;
  document.title = `${state.meta.app} v${state.meta.version}`;
  buildControls();
  bindBuscar();
  bindHistorial();
  bindCalibracion();
  bindAjustes();
  await Promise.all([loadCafes(), refreshObjetivos()]);
  syncUI();
  updateLive();
  renderHero(); renderTarget(); renderMeters();
  renderReco();
  requestAnimationFrame(() => { moveInk(); ajustarAlturaDial(); });

  let aviso = null;
  try { aviso = sessionStorage.getItem("el-aviso"); sessionStorage.removeItem("el-aviso"); } catch { /* nada */ }
  if (aviso) { toast(aviso); showView("ajustes"); }
}

init();
