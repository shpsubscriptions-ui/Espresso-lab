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
  "Frutal / cítrico": ["#ffa24c", "#e5533d"],
  "Floral / té": ["#c9a2ff", "#7d6bd8"],
  "Equilibrado": ["#e8b86d", "#b86b3a"],
  "Caramelo / nuez": ["#e8a25e", "#a35d2c"],
  "Cacao / chocolate": ["#cf8f66", "#6e3b22"],
};
const color = p => (PERFIL_COLOR[p] || PERFIL_COLOR.Equilibrado)[0];
const TUESTE_COLOR = { Claro: "#c99a5c", Medio: "#8a5a33", Oscuro: "#3a2216" };
const DEFAULTS = { molienda: 10, dosis: 18, tiempo: 28, peso: 36 };
const STEPS = { molienda: 1, dosis: 0.5, tiempo: 1, peso: 1 };

const formVacio = () => ({
  cafe: "", origen: "", tueste: "Medio", perfil: "Equilibrado", notas_esperadas: "", fecha_tueste: "",
  molienda: "", dosis: "", tiempo: "", peso: "",
  defecto: "Ninguno", intensidad: 1, cuerpo: 0, gusto: 3, notas_cata: [],
  plano: false, canalizacion: false, notas: "", corte_manual: false,
  primeras_gotas: "", flujo: "normal", color_final: "marron", grumos: "algunos",
  transicion: false, purgado: false, molienda_anterior: 0,
});
const CATA_VACIA = { tiempo: "", peso: "", defecto: "Ninguno", intensidad: 1, cuerpo: 0, gusto: 3,
                     notas_cata: [], plano: false, canalizacion: false, notas: "",
                     primeras_gotas: "", flujo: "normal", color_final: "marron", grumos: "algunos",
                     transicion: false, purgado: false };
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
  // Defecto
  $("#defecto").innerHTML = m.defectos.map(d =>
    `<button type="button" data-v="${esc(d)}">${esc(d === "Áspero / astringente" ? "Áspero" : d)}</button>`).join("");
  // ¿Te ha gustado? (granos 0-5)
  $("#gusto").innerHTML = [0, 1, 2, 3, 4, 5].map(v =>
    `<button type="button" data-v="${v}" class="${v === 0 ? "zero" : ""}" aria-label="Te ha gustado ${v} de 5">
      <svg viewBox="0 0 26 30"><ellipse cx="13" cy="15" rx="8.5" ry="12" transform="rotate(20 13 15)"/>
      <path d="M9.5 5.5c4.5 5 2 13 7 19" fill="none" stroke-width="1.8" stroke-linecap="round"/></svg>${v}</button>`).join("");

  aplicarMeta();

  const opciones = {
    flowChoice: [["gota","Gota a gota"],["fino","Fino y lento"],["normal","Normal"],["rapido","Rápido y grueso"],["irregular","Irregular / salpica"]],
    colorChoice: [["oscuro","Oscuro"],["marron","Marrón"],["claro","Claro pronto"]],
    grumosChoice: [["suelto","Suelto"],["algunos","Algunos grumos"],["muchos","Muchos grumos"]]
  };
  for(const [id,items] of Object.entries(opciones)) {
    $("#"+id).innerHTML=items.map(([v,t])=>`<button class="chip" type="button" data-v="${v}">${t}</button>`).join("");
    $("#"+id).addEventListener("click",e=>{const b=e.target.closest("button[data-v]");if(!b)return;
      state.form[{flowChoice:"flujo",colorChoice:"color_final",grumosChoice:"grumos"}[id]]=b.dataset.v;
      syncUI();onFormChange(id);});
  }
  $("#primerasGotas").addEventListener("input",e=>{state.form.primeras_gotas=e.target.value;onFormChange("primeras_gotas");});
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
  single("#defecto", "defecto");
  single("#intensidad", "intensidad", Number);
  single("#cuerpo", "cuerpo", Number);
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

  // Instrumentos numéricos
  for (const key of ["molienda", "dosis", "tiempo", "peso"]) {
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

  // Interruptores
  for (const key of ["plano", "canalizacion"]) {
    $("#" + key).addEventListener("change", e => { state.form[key] = e.target.checked; onFormChange(key); });
  }

  $("#saveBtn").addEventListener("click", guardar);
  $("#applyBtn").addEventListener("click", usarSugerencia);
}

/* Textos que dependen de "Mi equipo" (modo de máquina y molino) */
function aplicarMeta() {
  const m = state.meta, vol = esVolumetrico();
  STEPS.molienda = m.paso_molienda || 1;
  $("#grindHint").textContent = m.numero_alto_es_grueso ? "molienda: − más fino · + más grueso" : "molienda: − más grueso · + más fino";
  $('.inst[data-key="peso"] .inst-l').textContent = vol ? "Peso (resultado)" : "Peso";
  $('.inst[data-key="peso"] .inst-u').textContent = vol ? "g · la máquina para sola" : "g líquido";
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
  $('.inst[data-key="peso"] .inst-l').textContent = cortado ? "Peso (al cortar)" : "Peso (resultado)";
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

function syncUI() {
  const f = state.form;
  const mark = (sel, val) => $$(sel + " button[data-v]").forEach(b => b.classList.toggle("on", b.dataset.v === String(val)));
  mark("#tueste", f.tueste);
  mark("#perfil", f.perfil);
  mark("#defecto", f.defecto);
  mark("#cuerpo", f.cuerpo);
  for(const [id,key] of [["flowChoice","flujo"],["colorChoice","color_final"],["grumosChoice","grumos"]])
    $$("#"+id+" button").forEach(b=>b.classList.toggle("on",b.dataset.v===f[key]));
  $("#primerasGotas").value=f.primeras_gotas;
  $("#transicion").checked=f.transicion;$("#purgado").checked=f.purgado;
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
  $$("#intensidad button").forEach(b => {
    const v = Number(b.dataset.v);
    b.classList.toggle("on", v === f.intensidad);
    b.classList.toggle("lit", v < f.intensidad);
  });
  $$("#gusto button").forEach(b => b.classList.toggle("on", Number(b.dataset.v) <= f.gusto && Number(b.dataset.v) > 0 || (f.gusto === 0 && b.dataset.v === "0")));
  $("#intensityField").classList.toggle("off", f.defecto === "Ninguno");
  for (const k of ["molienda", "dosis", "tiempo", "peso"]) if ($("#" + k).value !== String(f[k])) $("#" + k).value = f[k];
  $("#cafe").value = f.cafe; $("#origen").value = f.origen;
  $("#notasEsp").value = f.notas_esperadas; $("#notas").value = f.notas;
  $("#fechaTueste").value = f.fecha_tueste;
  $("#plano").checked = f.plano; $("#canalizacion").checked = f.canalizacion;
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
  renderTarget();
}, 300);

async function refreshObjetivos() {
  const f = state.form;
  state.objetivos = await api(`/api/objetivos?tueste=${encodeURIComponent(f.tueste)}&perfil=${encodeURIComponent(f.perfil)}`).catch(() => null);
}

async function onFormChange(key) {
  if(key==="molienda" && state.form.molienda_anterior>0){
    const changed=Number(state.form.molienda)!==Number(state.form.molienda_anterior);
    state.form.transicion=changed&&!state.form.purgado;
    $("#transicion").checked=state.form.transicion;
  }
  renderFlow();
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
                     notas_esperadas: c.notas_esperadas, fecha_tueste: c.fecha_tueste || "" });
  const recetaVacia = !String(f.molienda).trim() && !String(f.dosis).trim();
  if (recetaVacia) Object.assign(f, { molienda: fmt(c.ultimo.molienda, 2), dosis: fmt(c.ultimo.dosis, 2) });
  state.form.molienda_anterior = c.ultimo.molienda;
  state.appliedCafe = c.nombre;
  syncUI();
  renderCafeList(false);
  actualizarBadge();
  reloadPast();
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

/* ---------- 4. Vista previa en vivo ---------- */
function updateLive() {
  const f = state.form;
  const d = num(f.dosis), p = num(f.peso), t = num(f.tiempo);
  const ratio = d > 0 && p > 0 ? p / d : NaN;
  const caudal = t > 0 && p > 0 ? p / t : NaN;
  const obj = state.objetivos;
  const pesoObj = d > 0 && obj ? d * obj.ratio_obj : NaN;

  $("#ratioOut").textContent = Number.isFinite(ratio) ? "1:" + ratio.toFixed(2) : "—";
  $("#caudalOut").textContent = Number.isFinite(caudal) ? caudal.toFixed(2) : "—";
  if (esVolumetrico()) $("#objOut").textContent = obj ? "1:" + obj.ratio_obj : "—";   // el peso no se elige
  else $("#objOut").textContent = Number.isFinite(pesoObj) ? fmt(pesoObj) + " g" : "—";

  // Taza: el nivel objetivo es la línea; el líquido sube según peso / objetivo
  const top = 24, bottom = 84, targetY = 40;
  const frac = Number.isFinite(pesoObj) && p > 0 ? p / pesoObj : 0;
  const y = clamp(bottom - frac * (bottom - targetY), top - 4, bottom + 2);
  $("#cupFill").setAttribute("y", y);
  $("#cupTarget").setAttribute("y1", targetY); $("#cupTarget").setAttribute("y2", targetY);
  $("#cupWave").setAttribute("d", p > 0 ? `M10 ${y} q 12 -4 24 0 t 24 0 t 24 0 t 24 0 v 4 h -96z` : "");
}

/* ---------- 5. Análisis ---------- */
function renderFlow() {
  const f=state.form, g=$("#flowStream");if(!g)return;
  const colores={oscuro:"#2a160c",marron:"#6b3c1e",claro:"#c59a67"}, col=colores[f.color_final];
  const shapes={gota:Array.from({length:3},(_,i)=>`<circle class="drop" cx="80" cy="${34+i*12}" r="3.3" fill="${col}" style="animation-delay:${i*.5}s"/>`).join(""),
    fino:`<path class="flowline" d="M80 30V105" stroke="${col}" stroke-width="2" fill="none"/>`,
    normal:`<path class="flowline" d="M80 30V105" stroke="${col}" stroke-width="5" fill="none"/>`,
    rapido:`<path class="flowline" d="M80 30V105" stroke="${col}" stroke-width="12" fill="none"/>`,
    irregular:`<path class="flowline" d="M78 30L68 103M83 30L95 103" stroke="${col}" stroke-width="3" fill="none"/>`};
  g.innerHTML=shapes[f.flujo]||shapes.normal;$("#flowCup").setAttribute("fill",col);
  const t=num(f.tiempo),p=num(f.peso),t0=num(f.primeras_gotas);
  const start=Number.isFinite(t0)&&t0>0?t0:(state.meta?.primeras_gotas_defecto||7);
  const caudal=t>start&&p>0?p/(t-start):null;
  $("#flowRate").textContent=caudal!==null?`Caudal aproximado: ${fmt(caudal,2)} g/s` : "El caudal se calcula desde las primeras gotas.";
  $("#flowLevel").textContent="Chorro: "+({gota:"gota a gota",fino:"fino y lento",normal:"normal",rapido:"rápido",irregular:"irregular"}[f.flujo]||"normal");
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
    item("Molienda", n.molienda, "", s.molienda, 2) + item("Dosis", n.dosis, " g", s.dosis) +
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

function renderTarget() {
  const el = $("#target");
  el.innerHTML = "";
  const W = 640, H = 380, M = { l: 58, r: 22, t: 36, b: 46 };
  const obj = state.objetivos || state.analysis?.objetivos;
  const a = state.analysis;
  if (!obj) return;

  const cur = a ? { t: a.shot.tiempo, r: a.shot.ratio } : null;
  const nx = a ? { t: a.recomendacion.siguiente.tiempo_objetivo, r: a.recomendacion.siguiente.peso / a.recomendacion.siguiente.dosis } : null;
  const past = state.past.map(s => ({ t: s.tiempo, r: s.ratio, ok: s.logrado && s.defecto === "Ninguno" && !s.canalizacion }));

  const ts = [obj.t_min, obj.t_max, ...past.map(p => p.t)], rs = [obj.ratio_min, obj.ratio_max, ...past.map(p => p.r)];
  if (cur) { ts.push(cur.t, nx.t); rs.push(cur.r, nx.r); }
  const x0 = Math.floor((Math.min(...ts) - 6) / 5) * 5, x1 = Math.ceil((Math.max(...ts) + 6) / 5) * 5;
  const y0 = Math.max(0, Math.floor((Math.min(...rs) - .4) * 2) / 2), y1 = Math.ceil((Math.max(...rs) + .4) * 2) / 2;
  const X = v => M.l + (v - x0) / (x1 - x0) * (W - M.l - M.r);
  const Y = v => H - M.b - (v - y0) / (y1 - y0) * (H - M.t - M.b);

  const defs = svg("defs", {}, el);
  const rg = svg("radialGradient", { id: "zoneGlow" }, defs);
  svg("stop", { offset: "0", "stop-color": "var(--accent)", "stop-opacity": ".35" }, rg);
  svg("stop", { offset: "1", "stop-color": "var(--accent)", "stop-opacity": "0" }, rg);
  const mk = svg("marker", { id: "ah", viewBox: "0 0 10 10", refX: "8", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" }, defs);
  svg("path", { d: "M0 0 L10 5 L0 10 z", style: "fill:var(--accent)" }, mk);

  for (const v of niceTicks(x0, x1, 7)) {
    svg("line", { x1: X(v), x2: X(v), y1: M.t, y2: H - M.b, class: "grid" }, el);
    svgText(el, X(v), H - M.b + 20, v + " s", { "text-anchor": "middle" });
  }
  for (const v of niceTicks(y0, y1, 6)) {
    svg("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), class: "grid" }, el);
    svgText(el, M.l - 10, Y(v) + 4, "1:" + fmt(v, 2), { "text-anchor": "end" });
  }
  svg("line", { x1: M.l, x2: W - M.r, y1: H - M.b, y2: H - M.b, class: "ax" }, el);
  svg("line", { x1: M.l, x2: M.l, y1: M.t, y2: H - M.b, class: "ax" }, el);
  svgText(el, W - M.r, H - 8, "tiempo →", { "text-anchor": "end" });
  svgText(el, M.l, M.t - 14, "ratio ↑", { "text-anchor": "middle" });

  const zx = X(obj.t_min), zy = Y(obj.ratio_max), zw = X(obj.t_max) - zx, zh = Y(obj.ratio_min) - zy;
  svg("ellipse", { cx: zx + zw / 2, cy: zy + zh / 2, rx: zw * 1.1, ry: zh * 1.2, class: "zone-glow" }, el);
  svg("rect", { x: zx, y: zy, width: zw, height: zh, rx: 12, class: "zone" }, el);
  svgText(el, zx + zw, zy - 8, "zona objetivo", { class: "zone-lbl", "text-anchor": "end" });
  svg("line", { x1: X(obj.t_obj), x2: X(obj.t_obj), y1: zy - 8, y2: zy + zh + 8, class: "cross" }, el);
  svg("line", { x1: zx - 8, x2: zx + zw + 8, y1: Y(obj.ratio_obj), y2: Y(obj.ratio_obj), class: "cross" }, el);

  if (past.length) {
    const pts = past.map(p => `${X(p.t)},${Y(p.r)}`).join(" ");
    if (past.length > 1) svg("polyline", { points: pts, class: "path" }, el);
    past.forEach((p, i) => {
      const c = svg("circle", { cx: X(p.t), cy: Y(p.r), r: 5, class: "past" }, el);
      svg("title", {}, c).textContent = `Shot ${i + 1}: 1:${p.r.toFixed(2)} · ${fmt(p.t, 0)} s${p.ok ? " · salió lo que buscabas" : ""}`;
      if (p.ok) svgText(el, X(p.t) + 6, Y(p.r) - 6, "✓", { class: "check" });
    });
  }

  if (!cur) {
    svgText(el, (M.l + W - M.r) / 2, M.t + 26, past.length ? `${past.length} shots anteriores de este café` : "Introduce un shot para verlo en la diana", { "text-anchor": "middle", class: "empty" });
    return;
  }

  const cx = X(cur.t), cy = Y(cur.r), nxX = X(nx.t), nxY = Y(nx.r);
  const dist = Math.hypot(nxX - cx, nxY - cy);
  if (dist > 14) {
    const ux = (nxX - cx) / dist, uy = (nxY - cy) / dist;
    const mxp = (cx + nxX) / 2 - uy * Math.min(40, dist * .25), myp = (cy + nxY) / 2 + ux * Math.min(40, dist * .25);
    svg("path", { d: `M${cx + ux * 12} ${cy + uy * 12} Q ${mxp} ${myp} ${nxX - ux * 12} ${nxY - uy * 12}`, class: "arrow", "marker-end": "url(#ah)" }, el);
    svg("circle", { cx: nxX, cy: nxY, r: 8, class: "next-pt" }, el);
    svgText(el, nxX + 13, nxY - 10, `siguiente · 1:${nx.r.toFixed(2)}`, { class: "lbl-now", style: "fill:var(--accent)" });
  }
  svg("circle", { cx, cy, r: 9, class: "now-ring" }, el);
  svg("circle", { cx, cy, r: 9, class: "now" }, el);
  const leftSide = cx > W - 170;
  svgText(el, cx + (leftSide ? -15 : 15), cy + 22, `1:${cur.r.toFixed(2)} · ${fmt(cur.t, 0)} s`, { class: "lbl-now", "text-anchor": leftSide ? "end" : "start" });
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
  const d = a.recomendacion.distancias, o = a.objetivos, s = a.shot;
  meter($("#mRatio"), "Ratio", d.ratio, d.estado_ratio, `1:${s.ratio.toFixed(2)} · objetivo 1:${o.ratio_obj} (${o.ratio_min}–${o.ratio_max})`, "más corto", "más largo");
  meter($("#mTiempo"), "Tiempo", d.tiempo, d.estado_tiempo, `${fmt(s.tiempo, 0)} s · objetivo ${o.t_obj} s (${o.t_min}–${o.t_max})`, "más rápido", "más lento");
}

/* ---------- 6. Guardar / usar sugerencia ---------- */
async function guardar() {
  if (!recetaCompleta()) { toast("Faltan molienda, dosis, tiempo o peso", true); return; }
  const btn = $("#saveBtn");
  btn.disabled = true;
  try {
    const res = await api("/api/shots", { method: "POST", body: shotPayload() });
    state.analysis = res;
    renderHero(); renderMeters();
    const tag = $(".live-tag");
    tag.classList.add("saved"); tag.lastChild.textContent = "guardado";
    toast(`Shot de «${res.shot.cafe}» guardado`);
    if (res.recomendacion.diagnostico === "Shot conseguido") cremaBurst(btn);
    await loadCafes();
    state.form.cafe = res.shot.cafe; state.appliedCafe = res.shot.cafe;
    $("#cafe").value = res.shot.cafe; actualizarBadge();
    state.past = await api("/api/shots?cafe=" + encodeURIComponent(res.shot.cafe));
    renderTarget();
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
function cargarEnDial({ cafe, molienda, dosis, objetivo, msg, corte = false }) {
  const f = state.form;
  const c = cafe ? state.cafes.find(x => x.nombre === cafe) : null;
  if (c) {
    Object.assign(f, { cafe: c.nombre, origen: c.origen, tueste: c.tueste,
                       notas_esperadas: c.notas_esperadas, fecha_tueste: c.fecha_tueste || "" });
    state.appliedCafe = c.nombre;
  }
  if (molienda !== null && molienda !== undefined) f.molienda = fmt(molienda, 2);
  if (dosis !== null && dosis !== undefined) f.dosis = fmt(dosis, 2);
  if (objetivo) f.perfil = objetivo;
  Object.assign(f, CATA_VACIA, { notas_cata: [], corte_manual: puedeCortar() && !!corte });
  state.analysis = null;
  state.targetMsg = msg;
  syncUI();
  actualizarBadge();
  showView("dial");
  refreshObjetivos().then(() => { updateLive(); renderHero(); renderMeters(); reloadPast(); });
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

  if (r.tipo === "datos") {
    const m = r.recetas[0];
    html += `<article class="card hero good">
      <div class="hero-top"><span class="badge good">Mejor receta para ${esc(quiere)}</span><span class="conf ${m.confianza}">confianza ${m.confianza}</span></div>
      <p class="hero-k">${b.cafe ? "" : esc(m.cafe) + " · "}lo que mejor te ha funcionado</p>
      <div class="bres-rec">Molienda <span>${fmt(m.molienda, 2)}</span> · <span>${fmt(m.dosis)} g</span>${m.corte ? ` · <span>${textoCorte(m.peso_medio, m.tiempo_medio)}</span>` : ""}</div>
      <p class="bres-sub">${m.corte ? `Cortándolo a mano: ≈ ${fmt(m.peso_medio, 0)} g en ~${m.tiempo_medio} s` : `Suele salir ≈ ${fmt(m.peso_medio, 0)} g en ~${m.tiempo_medio} s`} · ratio 1:${m.ratio_medio.toFixed(2)}</p>
      <div class="facts">
        <span class="fact"><b>${fmt(m.gusto_medio, 1)}/5</b>te gustó de media</span>
        <span class="fact"><b>${m.n}</b>${m.n === 1 ? "shot" : "shots"} con esta receta</span>
        <span class="fact"><b>${esc((m.ultima_fecha || "").slice(0, 10) || "—")}</b>último</span>
      </div>
      <div class="hero-btns"><button type="button" class="btn primary" id="busLoad" data-i="0">
        <svg viewBox="0 0 24 24"><path d="M4 12h14M13 6l6 6-6 6"/></svg>Cargar en Dial-in</button></div>
      ${m.n === 1 ? `<p class="counts" style="margin-top:12px">Solo hay un shot con esta receta: puede ser casualidad. Repítela para confirmarla.</p>` : ""}
    </article>`;
    if (r.recetas.length > 1) {
      html += `<article class="card"><header class="card-h"><h2>Otras recetas que funcionaron</h2></header><div class="alts">` +
        r.recetas.slice(1).map((x, i) => `<div class="alt">
          <div><b>${b.cafe ? "" : esc(x.cafe) + " · "}Molienda ${fmt(x.molienda, 2)} · ${fmt(x.dosis)} g${x.corte ? " · " + textoCorte(x.peso_medio) : ""}</b><br>
          <span>≈ ${fmt(x.peso_medio, 0)} g en ~${x.tiempo_medio} s · ${fmt(x.gusto_medio, 1)}/5 · ${x.n} ${x.n === 1 ? "shot" : "shots"}</span></div>
          <span class="conf ${x.confianza}">${x.confianza}</span>
          <button type="button" class="btn ghost small" data-i="${i + 1}">Cargar</button></div>`).join("") +
        `</div></article>`;
    }
  } else {
    const e = r.estimacion;
    const tiene = e.molienda !== null;
    html += `<article class="card hero">
      <div class="hero-top"><span class="badge est">Estimación</span></div>
      <p class="hero-k">${r.n_base ? `Aún no tienes shots donde notaras ${esc(quiere)} y te gustaran` : "Todavía no hay shots aquí"}</p>
      ${tiene
        ? `<div class="bres-rec">Prueba molienda <span>${fmt(e.molienda, 2)}</span> · <span>${fmt(e.dosis)} g</span>${e.corte ? ` · <span>${textoCorte(e.peso_esperado)}</span>` : ""}</div>
           <p class="bres-sub">${e.corte ? "Cortándolo a mano" : "Espera"} ≈ ${fmt(e.peso_esperado, 0)} g · ~${e.t_obj} s · ratio 1:${e.ratio_obj}</p>`
        : `<div class="bres-rec">Ratio <span>1:${e.ratio_obj}</span> · ~<span>${e.t_obj} s</span></div>`}
      <p class="hero-why">${esc(e.explicacion)}</p>
      ${tiene ? `<div class="hero-btns"><button type="button" class="btn primary" id="busLoad" data-est="1">
        <svg viewBox="0 0 24 24"><path d="M4 12h14M13 6l6 6-6 6"/></svg>Probar en Dial-in</button></div>` : ""}
    </article>`;
  }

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
    const btn = e.target.closest("button[data-i], button[data-est]");
    const r = state.busRes;
    if (!btn || !r) return;
    if (btn.dataset.est) {
      const est = r.estimacion;
      cargarEnDial({ cafe: est.cafe, molienda: est.molienda, dosis: est.dosis, objetivo: r.objetivo, corte: est.corte,
        msg: { h: `Prueba: molienda ${fmt(est.molienda, 2)} · ${fmt(est.dosis)} g → ${est.corte ? textoCorte(est.peso_esperado) : `≈ ${fmt(est.peso_esperado, 0)} g en ~${est.t_obj} s`}`,
               p: `Es una estimación para ${minus(r.objetivo)}. Haz el shot y apunta lo que notes.` } });
      toast("Estimación cargada");
      return;
    }
    const x = r.recetas[Number(btn.dataset.i)];
    cargarEnDial({ cafe: x.cafe, molienda: x.molienda, dosis: x.dosis, objetivo: r.objetivo, corte: x.corte,
      msg: { h: `Receta para ${minus(r.objetivo)}: molienda ${fmt(x.molienda, 2)} · ${fmt(x.dosis)} g${x.corte ? " · " + textoCorte(x.peso_medio, x.tiempo_medio) : ""}`,
             p: x.corte ? "Pulsa el doble y páralo tú al llegar a ese peso. Después apunta lo que notes."
                        : `Suele salir ≈ ${fmt(x.peso_medio, 0)} g en ~${x.tiempo_medio} s. Haz el shot y apunta lo que notes.` } });
    toast("Receta cargada");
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

  const limpio = s => s.defecto === "Ninguno" && !s.canalizacion;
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
  const numero = new Map();
  const porCafe = {};
  all.forEach(s => { porCafe[s.cafe] = (porCafe[s.cafe] || 0) + 1; numero.set(s.id, porCafe[s.cafe]); });
  tl.innerHTML = shots.slice().reverse().map((s, i) => {
    const tag = s.canalizacion ? `<span class="tag chan">Canalización</span>`
      : s.defecto === "Agrio" ? `<span class="tag sour">Agrio · ${s.intensidad}</span>`
      : s.defecto !== "Ninguno" ? `<span class="tag harsh">Áspero · ${s.intensidad}</span>` : "";
    const notas = (s.notas_cata_lista || []).map(n => `<span class="tag note ${n === s.perfil ? "hit" : ""}">${esc(n)}</span>`).join("");
    const score = [1, 2, 3, 4, 5].map(v => `<i class="${v <= s.gusto ? "on" : ""}"></i>`).join("");
    const edad = s.dias_tueste !== null && s.dias_tueste !== undefined ? ` · día ${s.dias_tueste} del tueste` : "";
    const busco = s.perfil !== "Equilibrado" ? ` · buscabas ${esc(minus(s.perfil))}${s.logrado ? " ✓" : ""}` : "";
    return `<div class="shot" style="animation-delay:${Math.min(i, 12) * 35}ms; --accent:${color(s.perfil)}">
      <span class="num">#${numero.get(s.id)}</span>
      <div class="t"><b>${esc(s.cafe)}</b><span>${esc(s.fecha || "")}${busco}${edad}</span></div>
      <div class="m"><small>Molienda</small>${fmt(s.molienda, 2)}${s.transicion&&!s.purgado?` <small>≈${fmt(s.molienda_efectiva,2)} transición</small>`:""}</div>
      <div class="m"><small>Receta</small>${fmt(s.dosis)}→${fmt(s.peso)} g${s.corte_manual ? ` <span class="cut" title="Lo cortaste tú">✂</span>` : ""}</div>
      <div class="m"><small>Tiempo</small>${fmt(s.tiempo, 0)} s</div>
      <div class="m"><small>Ratio</small>1:${s.ratio.toFixed(2)}</div>
      <div class="tagcell"><div class="tags">${tag}${notas || (tag ? "" : `<span class="tag ok">Sin defectos</span>`)}</div><div class="score" title="Te gustó ${s.gusto}/5">${score}</div></div>
      <button type="button" class="del" data-id="${s.id}" aria-label="Eliminar shot"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>
    </div>`;
  }).join("");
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
    const col = s.canalizacion ? "var(--bad)" : s.defecto === "Agrio" ? "var(--sour)" : s.defecto !== "Ninguno" ? "var(--harsh)" : "var(--accent)";
    const c = svg("circle", { cx: X(i), cy: Y(s.gusto), r: 6, style: `fill:${col};stroke:var(--bg);stroke-width:2.5` }, el);
    svg("title", {}, c).textContent = `${s.cafe} · te gustó ${s.gusto}/5 · 1:${s.ratio.toFixed(2)} · ${s.defecto}${s.notas_cata_lista.length ? " · notaste " + s.notas_cata_lista.join(", ") : ""}`;
    if (s.logrado && s.perfil !== "Equilibrado" && s.defecto === "Ninguno" && !s.canalizacion) svgText(el, X(i) - 4, Y(s.gusto) - 11, "✓", { class: "check" });
    if (n <= 24) svgText(el, X(i), H - M.b + 18, i + 1, { "text-anchor": "middle" });
  });
}

function bindHistorial() {
  $("#histFilter").addEventListener("click", e => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    state.histFilter = b.dataset.v || null;
    renderHistorial();
  });
  $("#timeline").addEventListener("click", async e => {
    const b = e.target.closest(".del");
    if (!b) return;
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
function showView(name) {
  $$(".tab").forEach(t => t.classList.toggle("active", t.dataset.view === name));
  $$(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + name));
  moveInk();
  if (name !== "buscar") setAccent(state.form.perfil);
  if (name === "buscar") renderBuscar();
  if (name === "hist") renderHistorial();
  if (name === "cal") renderCalibracion();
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
  $$(".tab").forEach(t => t.addEventListener("click", () => showView(t.dataset.view)));
  window.addEventListener("resize", () => { moveInk(); ajustarAlturaDial(); });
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
  requestAnimationFrame(() => { moveInk(); ajustarAlturaDial(); });

  let aviso = null;
  try { aviso = sessionStorage.getItem("el-aviso"); sessionStorage.removeItem("el-aviso"); } catch { /* nada */ }
  if (aviso) { toast(aviso); showView("ajustes"); }
}

init();
