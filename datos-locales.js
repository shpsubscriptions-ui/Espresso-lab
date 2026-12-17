/* =========================================================================
   Espresso Lab móvil — «servidor» dentro del teléfono
   -------------------------------------------------------------------------
   La versión de PC tiene un servidor en Python (core/ + backend/app.py).
   En el móvil no hay servidor: este archivo hace lo mismo en JavaScript y
   guarda los datos en el propio teléfono (localStorage).

   Cómo funciona: intercepta las llamadas fetch("/api/...") que hace app.js
   (la misma interfaz que en el PC) y las responde aquí. Por eso app.js,
   index.html y styles.css son prácticamente los del PC.

   Lógica equivalente a la versión de PC 1.19.0. Los cálculos pesados están en los mismos
   archivos que el PC: diana-calc.js (diana jerárquica, v1.15) y modelo-calc.js (modelo, margen
   por café v1.16, «Siguiente shot» v1.17, gráficos v1.18, frescura v1.19).

   Secciones (equivalen a los archivos de Python):
     1. config.py       valores por defecto y «Mi equipo»
     2. models.py       el shot, migración de datos antiguos
        cata.py         tipo de defecto, cuerpo aceptable, shot limpio (v1.9)
     3. storage.py      guardar / leer, nombres de café, CSV
     4. rules.py        diagnóstico y recomendación (molienda, dosis o corte a mano)
        flow.py / optimizer.py  chorro observado, molienda validada, dosis o corte
     5. calibration.py  aprendizaje del molino, agua de la máquina
     6. recomendador.py pestaña «¿Qué buscas?» y «Receta recomendada»
     7. app.py          las rutas /api/...
   ========================================================================= */
"use strict";
(() => {
  /* ---------- utilidades para imitar a Python ---------- */
  /* round() de Python: redondea el valor decimal EXACTO del número y los empates exactos van al par */
  const round = (x, n = 0) => {
    if (!Number.isFinite(x)) return x;
    const exacto = Math.abs(x).toFixed(Math.min(100, n + 60));       // expansión decimal exacta
    const [ent, dec = ""] = exacto.split(".");
    const resto = dec.slice(n);
    let digitos = BigInt(ent + dec.slice(0, n));
    const mitad = resto[0] >= "5", empate = resto[0] === "5" && /^0*$/.test(resto.slice(1));
    if (mitad && (!empate || digitos % 2n === 1n)) digitos += 1n;
    const v = Number(digitos) / 10 ** n;
    return x < 0 ? -v : v;
  };
  const g = x => String(Number(Number(x).toPrecision(6)));               // f"{x:g}"
  const f0 = x => round(x).toFixed(0);                                   // f"{x:.0f}"
  const plus = x => (x >= 0 ? "+" : "") + (Number.isInteger(x) ? x.toFixed(1) : String(x)); // f"{x:+}"
  const media = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
  const pyStr = v => typeof v === "boolean" ? (v ? "True" : "False")
    : typeof v === "number" ? (Number.isInteger(v) ? v.toFixed(1) : String(v)) : String(v ?? "");
  class ApiError extends Error { constructor(status, detail) { super("api"); this.status = status; this.detail = detail; } }

  /* =========================== 1. config =========================== */
  const config = {
    APP_NAME: "Espresso Lab",
    VERSION: "1.19.0-movil",
    NUMERO_ALTO_ES_GRUESO: true,
    PASO_MOLIENDA: 1,
    MAX_PASOS_POR_CAMBIO: 4,
    MODO_MAQUINA: "volumetrico",
    RETENCION_G_POR_G: 1.5,
    PASO_DOSIS: 0.5,
    MAX_CAMBIO_DOSIS_G: 1.0,
    SEGUNDOS_POR_GRAMO_DOSIS: 2,
    PUEDO_CORTAR: true,
    PRIMERAS_GOTAS_DEFECTO_S: 10, TRANSICION_FRACCION: 0.5, TRANSICION_PESO: 0.5,
    FLUJO_GOTA_TARDE_S: 15, FLUJO_LENTO_GOTAS_S: 10, FLUJO_RAPIDO_GOTAS_S: 4,
    FLUJO_CAUDAL_MUY_BAJO: 0.7, FLUJO_CAUDAL_BAJO: 1.0,
    FLUJO_CAUDAL_ALTO: 2.2, FLUJO_CAUDAL_MUY_ALTO: 2.8,          // volumétrico: puedes parar el shot a mano antes de que pare la máquina
    T_PRIMERAS_GOTAS: 6,         // s hasta que empieza a caer café (para estimar cuándo cortar)
    RATIO_MIN_CORTE: 1.3,        // nunca recomendar cortar por debajo de este ratio
    MIN_CORTE_G: 2,              // un corte debe quitar al menos estos gramos
    DOSIS_CESTA: [16, 21], DOSIS_PREFERIDA: [17,19], DOSIS_HABITUAL:18, DOSIS_ALTA_G: 20,   // v1.13
    PRIORIZAR_AHORRO:true, PREFERIR_MANTENER_MOLIENDA:true,
    PRIMERAS_GOTAS_MIN:8, PRIMERAS_GOTAS_MAX:12, MIN_SHOTS_MOLIENDA_VALIDADA:3,
    CAFE_FRESCO_DIAS: 4,
    CAFE_PASADO_DIAS: 35,
    // v1.14 · datos para el motor estadístico (= core/config.py)
    PROCESOS: ["Lavado", "Natural", "Honey", "Anaeróbico", "Otro"],
    VARIEDADES_SUGERIDAS: ["Bourbon", "Typica", "Caturra", "Catuaí", "Geisha", "SL28", "SL34", "Heirloom",
      "Pacamara", "Castillo", "Mundo Novo", "Batian", "Ruiru 11", "Pink Bourbon"],
    ESCALAS_SABOR: ["acidez", "dulzor", "amargor", "claridad", "balance"],
    TUESTES: {
      "Claro": { ratio: [2.2, 3.0], tiempo: [25, 35] },
      "Medio": { ratio: [2.0, 2.5], tiempo: [25, 32] },
      "Oscuro": { ratio: [1.5, 2.0], tiempo: [22, 28] },
    },
    PERFILES: { "Frutal / cítrico": 0.2, "Floral / té": 0.2, "Equilibrado": 0.0, "Caramelo / nuez": -0.1, "Cacao / chocolate": -0.2 },
    NOTAS: ["Cacao / chocolate", "Caramelo / nuez", "Frutal / cítrico", "Floral / té"],
    DEFECTOS: ["Ninguno", "Agrio", "Áspero / astringente"],
    SEGUNDOS_POR_INTENSIDAD: { 1: 2, 2: 4, 3: 6 },
    CERCA: 1.0, LEJOS: 2.0,
    MAX_SALTO_RATIO: 0.3, AJUSTE_RATIO: 0.2, AJUSTE_DOSIS_G: 0.5,
    MIN_SHOTS_CALIBRACION: 5, GUSTO_MINIMO_RECETA: 3,
    LIMITES: { dosis: [5, 30], peso: [5, 120], tiempo: [5, 90] },
    // Diana evolutiva (v1.10): igual que DIANA_* de core/config.py del PC.
    DIANA: {
      RELAJA_ANCLA: 0.5,    // v1.13: la teórica pesa PESO_ANCLA / (1 + 0,5·n)
      LIMITE_POR_SHOT: 0.5, // v1.13: el límite crece 0,5 por shot bueno…
      LIMITE_MAX: 4,        // …hasta 4
      PESO_ANCLA: 3,        // la teórica cuenta como 3 shots buenos (mismo «prior» que ¿Qué buscas?)
      DECAIMIENTO: 0.85,    // cada shot bueno anterior pesa ×0,85 respecto al siguiente (el último, entero)
      PESO_GUSTO_5: 1.5,    // un shot con gusto 5 pesa 1,5; con gusto 4, 1
      LIMITE_CENTRO: 1.5,   // el centro no se aleja más de 1,5 semiejes teóricos en cada eje
      RADIO_MIN: 0.45,      // la diana nunca baja del 45 % del tamaño de la teórica
      MIN_SHOTS: 3,         // desde 3 shots buenos, distancia y diagnóstico se miden con tu diana
      MAX_FANTASMAS: 6,     // dianas anteriores que se dibujan como contornos tenues
      OPACIDADES: [0.50, 0.32, 0.20, 0.12, 0.07, 0.04], // de la más reciente a la más antigua
    },
  };
  // El cálculo está en diana-calc.js (el mismo archivo que el PC); aquí manda la config de arriba.
  if (window.DianaCalc) Object.assign(window.DianaCalc.DIANA, config.DIANA);
  const CLAVE_SHOTS = "espressoLab.shots", CLAVE_AJUSTES = "espressoLab.ajustes";

  const ajustesActuales = () => ({
    modo_maquina: config.MODO_MAQUINA, numero_alto_es_grueso: config.NUMERO_ALTO_ES_GRUESO,
    paso_molienda: config.PASO_MOLIENDA, dosis_cesta: [...config.DOSIS_CESTA], puedo_cortar: config.PUEDO_CORTAR,
    primeras_gotas_min:config.PRIMERAS_GOTAS_MIN,primeras_gotas_max:config.PRIMERAS_GOTAS_MAX,
    dosis_preferida:[...config.DOSIS_PREFERIDA],dosis_habitual:config.DOSIS_HABITUAL,
    priorizar_ahorro:config.PRIORIZAR_AHORRO,preferir_mantener_molienda:config.PREFERIR_MANTENER_MOLIENDA, primeras_gotas_defecto: config.PRIMERAS_GOTAS_DEFECTO_S,
  });
  function validarAjustes(datos) {
    const base = { ...ajustesActuales() };
    for (const k of Object.keys(base)) if (datos && k in datos) base[k] = datos[k];
    if(datos&&'dosis_cesta' in datos&&!('dosis_preferida' in datos||'dosis_habitual' in datos)){
      const [lo,hi]=base.dosis_cesta;
      const habitual=Math.min(Math.max(base.dosis_habitual,lo),hi);
      base.dosis_habitual=habitual;
      base.dosis_preferida=[Math.min(Math.max(base.dosis_preferida[0],lo),habitual),
        Math.max(habitual,Math.min(base.dosis_preferida[1],hi))];
    }
    if (!["volumetrico", "manual"].includes(base.modo_maquina)) throw new Error("Modo de máquina no válido.");
    if (typeof base.numero_alto_es_grueso !== "boolean") throw new Error("Dirección del molino no válida.");
    if (typeof base.puedo_cortar !== "boolean") throw new Error("Opción de cortar el shot no válida.");
    const primeras = Number(base.primeras_gotas_defecto);
    if (!Number.isFinite(primeras) || primeras < 0 || primeras > 20) throw new Error("Primeras gotas debe estar entre 0 y 20 s.");
    const paso = Number(base.paso_molienda), dMin = Number(base.dosis_cesta?.[0]), dMax = Number(base.dosis_cesta?.[1]);
    if (![paso, dMin, dMax].every(Number.isFinite)) throw new Error("Paso de molienda y dosis de la cesta deben ser números.");
    if (paso < 0.1 || paso > 5) throw new Error("El paso de molienda debe estar entre 0,1 y 5.");
    const [lo, hi] = config.LIMITES.dosis;
    if (!(lo <= dMin && dMin < dMax && dMax <= hi)) throw new Error(`La dosis de la cesta debe cumplir ${lo} ≤ mínimo < máximo ≤ ${hi} g.`);
    const [gmin,gmax]=[Number(base.primeras_gotas_min),Number(base.primeras_gotas_max)];
    const [pmin,pmax]=base.dosis_preferida.map(Number),habitual=Number(base.dosis_habitual);
    if(!(0<=gmin&&gmin<gmax&&gmax<=25))throw new Error("Primeras gotas: mínimo < máximo, entre 0 y 25 s.");
    if(!(dMin<=pmin&&pmin<=habitual&&habitual<=pmax&&pmax<=dMax))
      throw new Error("La dosis preferida y habitual deben estar dentro de la capacidad de la cesta.");
    if(typeof base.priorizar_ahorro!=="boolean"||typeof base.preferir_mantener_molienda!=="boolean")
      throw new Error("Prioridades no válidas.");
    return { modo_maquina: base.modo_maquina, numero_alto_es_grueso: base.numero_alto_es_grueso, paso_molienda: paso,
      dosis_cesta: [dMin, dMax], puedo_cortar: base.puedo_cortar, primeras_gotas_defecto: primeras,
      primeras_gotas_min:gmin,primeras_gotas_max:gmax,dosis_preferida:[pmin,pmax],dosis_habitual:habitual,
      priorizar_ahorro:base.priorizar_ahorro,preferir_mantener_molienda:base.preferir_mantener_molienda };
  }
  function aplicarAjustes(v) {
    config.MODO_MAQUINA = v.modo_maquina; config.NUMERO_ALTO_ES_GRUESO = v.numero_alto_es_grueso;
    config.PASO_MOLIENDA = v.paso_molienda; config.DOSIS_CESTA = [...v.dosis_cesta]; config.PUEDO_CORTAR = v.puedo_cortar; config.PRIMERAS_GOTAS_DEFECTO_S = v.primeras_gotas_defecto;
    config.PRIMERAS_GOTAS_MIN=v.primeras_gotas_min;config.PRIMERAS_GOTAS_MAX=v.primeras_gotas_max;
    config.DOSIS_PREFERIDA=[...v.dosis_preferida];config.DOSIS_HABITUAL=v.dosis_habitual;
    config.PRIORIZAR_AHORRO=v.priorizar_ahorro;config.PREFERIR_MANTENER_MOLIENDA=v.preferir_mantener_molienda;
  }
  try { const a = JSON.parse(localStorage.getItem(CLAVE_AJUSTES) || "null"); if (a) aplicarAjustes(validarAjustes(a)); } catch { /* por defecto */ }

  /* =========================== 2. models =========================== */
  const CAMPOS = ["cafe", "origen", "tueste", "perfil", "molienda", "dosis", "tiempo", "peso", "defecto", "intensidad",
    "cuerpo", "gusto", "notas_cata", "plano", "canalizacion", "notas_esperadas", "notas", "fecha", "fecha_tueste", "corte_manual", "primeras_gotas", "flujo", "color_final", "grumos", "transicion", "purgado", "molienda_anterior",
    // v1.14 (mismo orden que core/models.py)
    "uid", "proceso", "variedad", "acidez", "dulzor", "amargor", "claridad", "balance",
    "pred_tiempo", "pred_t_lo", "pred_t_hi", "pred_peso", "pred_p_lo", "pred_p_hi", "pred_modelo",
    "rec_molienda", "rec_dosis", "rec_corte", "rec_origen", "receta_seguida"];
  const MEDIDAS = ["molienda", "dosis", "tiempo", "peso", "primeras_gotas", "molienda_anterior"];
  const FLOATS = MEDIDAS.concat(["pred_tiempo", "pred_t_lo", "pred_t_hi", "pred_peso", "pred_p_lo", "pred_p_hi", "rec_molienda", "rec_dosis"]);
  const ESCALAS = ["acidez", "dulzor", "amargor", "claridad", "balance"];
  const INTS = { intensidad: 1, cuerpo: 0, gusto: 3, acidez: 0, dulzor: 0, amargor: 0, claridad: 0, balance: 0 };
  const BOOLS = ["plano", "canalizacion", "corte_manual", "transicion", "purgado", "rec_corte", "receta_seguida"];
  const SEP_NOTAS = " | ";

  function nuevoShot(d) {
    return {
      cafe: d.cafe ?? "", origen: d.origen ?? "", tueste: d.tueste, perfil: d.perfil,
      molienda: d.molienda, dosis: d.dosis, tiempo: d.tiempo, peso: d.peso,
      defecto: d.defecto ?? "Ninguno", intensidad: d.intensidad ?? 1, cuerpo: d.cuerpo ?? 0, gusto: d.gusto ?? 3,
      notas_cata: d.notas_cata ?? "", plano: !!d.plano, canalizacion: !!d.canalizacion,
      notas_esperadas: d.notas_esperadas ?? "", notas: d.notas ?? "", fecha: d.fecha ?? "", fecha_tueste: d.fecha_tueste ?? "",
      corte_manual: !!d.corte_manual,
      primeras_gotas: d.primeras_gotas ?? 0, flujo: d.flujo || "normal", color_final: d.color_final || "marron",
      grumos: d.grumos || "algunos", transicion: !!d.transicion, purgado: !!d.purgado,
      molienda_anterior: d.molienda_anterior ?? 0,
      // v1.14
      uid: d.uid ?? "", proceso: d.proceso ?? "", variedad: d.variedad ?? "",
      acidez: d.acidez ?? 0, dulzor: d.dulzor ?? 0, amargor: d.amargor ?? 0, claridad: d.claridad ?? 0, balance: d.balance ?? 0,
      pred_tiempo: d.pred_tiempo ?? 0, pred_t_lo: d.pred_t_lo ?? 0, pred_t_hi: d.pred_t_hi ?? 0,
      pred_peso: d.pred_peso ?? 0, pred_p_lo: d.pred_p_lo ?? 0, pred_p_hi: d.pred_p_hi ?? 0, pred_modelo: d.pred_modelo ?? "",
      rec_molienda: d.rec_molienda ?? 0, rec_dosis: d.rec_dosis ?? 0, rec_corte: !!d.rec_corte, rec_origen: d.rec_origen ?? "",
      receta_seguida: !!d.receta_seguida,
    };
  }
  const ratio = s => s.dosis ? s.peso / s.dosis : 0;
  const caudal = s => s.tiempo ? s.peso / s.tiempo : 0;
  const notasLista = s => String(s.notas_cata || "").split("|").map(x => x.trim()).filter(Boolean);
  const logrado = s => s.perfil === "Equilibrado" || notasLista(s).includes(s.perfil);
  const fechaISO = s => /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : null;
  function hoyISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
  function ahora() { const d = new Date(); return hoyISO() + ` ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
  function diasDesdeTueste(s) {
    if (!s.fecha_tueste) return null;
    const t = fechaISO(String(s.fecha_tueste).slice(0, 10));
    const r = fechaISO(s.fecha ? String(s.fecha).slice(0, 10) : hoyISO());
    if (t === null || r === null || Number.isNaN(t) || Number.isNaN(r)) return null;
    return Math.round((r - t) / 86400000);
  }

  /* --- cata.py (v1.9): cómo se interpreta la cata ---
     Defectos nuevos guardados con los campos de siempre: «Plano / sin nota» -> plano = true,
     «Agrio y áspero a la vez» -> canalizacion = true. Intensidad: 0 ninguno, 1 leve, 2 media, 3 fuerte. */
  const CUERPOS = { "-2": "Aguado", "-1": "Ligero", "0": "Equilibrado", "1": "Denso", "2": "Muy denso" };
  // Textos que pueden venir de CSV editados a mano o de versiones anteriores
  const CUERPO_TEXTO = { "aguado": -2, "ligero": -1, "bien": 0, "equilibrado": 0, "denso": 1, "muy denso": 2 };
  const cuerpoAceptable = c => -1 <= c && c <= 1;
  function tipoDefecto(s) {
    if (s.canalizacion) return "agrio_aspero";
    if (s.defecto === "Agrio") return "agrio";
    if (s.defecto === "Áspero / astringente") return "aspero";
    if (s.plano) return "plano";
    return "ninguno";
  }
  const hayDefecto = s => tipoDefecto(s) !== "ninguno";
  // Sin defectos de sabor y con un cuerpo aceptable (no dice nada del flujo)
  const esLimpio = s => !hayDefecto(s) && cuerpoAceptable(s.cuerpo);
  // Sin defecto -> 0; con defecto, al menos 1 (leve)
  function normalizarIntensidad(s) {
    s.intensidad = hayDefecto(s) ? Math.min(3, Math.max(1, Math.trunc(s.intensidad || 1))) : 0;
  }

  /* Convierte una fila (de CSV o de versiones antiguas) en shot, igual que Shot.from_row */
  function desdeFila(row) {
    row = { ...row };
    // v1.9: el cuerpo «Bien» se llama «Equilibrado»; si una fila trae el texto, se convierte
    const cuerpoTxt = String(row.cuerpo ?? "").trim().toLowerCase();
    if (cuerpoTxt && cuerpoTxt in CUERPO_TEXTO) row.cuerpo = String(CUERPO_TEXTO[cuerpoTxt]);
    if ("balance" in row && !row.defecto) {
      const b = Math.trunc(parseFloat(row.balance || 0));
      row.defecto = b < 0 ? "Agrio" : b > 0 ? "Áspero / astringente" : "Ninguno";
      row.intensidad = Math.abs(b) >= 2 ? "3" : "1";
      row.balance = "0";   // v1.14: «balance» es ahora una escala de sabor 1-5
    }
    if ("acido_y_amargo" in row && !row.canalizacion) row.canalizacion = row.acido_y_amargo;
    if (row.nota_perfil !== undefined && row.nota_perfil !== "" && (row.gusto === undefined || row.gusto === "")) {
      const nota = Math.trunc(parseFloat(row.nota_perfil));
      row.gusto = String(nota);
      if (nota >= 4 && row.perfil && row.perfil !== "Equilibrado" && !row.notas_cata) row.notas_cata = row.perfil;
    }
    const d = {};
    for (const c of CAMPOS) {
      const v = row[c];
      if (FLOATS.includes(c)) d[c] = parseFloat(v || 0) || 0;
      else if (c in INTS) d[c] = (v === undefined || v === "" || v === null) ? INTS[c] : Math.trunc(parseFloat(v));
      else if (BOOLS.includes(c)) d[c] = typeof v === "boolean" ? v : String(v ?? "").trim().toLowerCase() === "true";
      else d[c] = v ?? "";
    }
    if (!d.defecto) d.defecto = "Ninguno";
    for (const e of ESCALAS) if (!(d[e] >= 0 && d[e] <= 5)) d[e] = 0;   // v1.14: fuera de 1-5 = sin valorar
    return nuevoShot(d);
  }

  /* =========================== 3. storage =========================== */
  function cargar() {
    let shots;
    try { shots = (JSON.parse(localStorage.getItem(CLAVE_SHOTS) || "[]")).map(desdeFila); } catch { return []; }
    asignarUids(shots);
    return shots;
  }
  /* v1.14 · SHA-1 (para el uid estable de los shots antiguos, igual que hashlib.sha1 del PC) */
  function sha1(texto) {
    const b = new TextEncoder().encode(texto), n = b.length, L = ((n + 8) >> 6) + 1, w = new Uint32Array(L * 16);
    for (let i = 0; i < n; i++) w[i >> 2] |= b[i] << (24 - 8 * (i & 3));
    w[n >> 2] |= 0x80 << (24 - 8 * (n & 3));
    w[L * 16 - 1] = n * 8;
    let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    const W = new Uint32Array(80), rol = (x, k) => (x << k) | (x >>> (32 - k));
    for (let o = 0; o < w.length; o += 16) {
      for (let t = 0; t < 80; t++) W[t] = t < 16 ? w[o + t] : rol(W[t - 3] ^ W[t - 8] ^ W[t - 14] ^ W[t - 16], 1);
      let a = h0, bb = h1, c = h2, d = h3, e = h4;
      for (let t = 0; t < 80; t++) {
        const f = t < 20 ? (bb & c) | (~bb & d) : t < 40 ? bb ^ c ^ d : t < 60 ? (bb & c) | (bb & d) | (c & d) : bb ^ c ^ d;
        const k = t < 20 ? 0x5A827999 : t < 40 ? 0x6ED9EBA1 : t < 60 ? 0x8F1BBCDC : 0xCA62C1D6;
        const tmp = (rol(a, 5) + f + e + k + W[t]) >>> 0;
        e = d; d = c; c = rol(bb, 30) >>> 0; bb = a; a = tmp;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + bb) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }
    return [h0, h1, h2, h3, h4].map(x => x.toString(16).padStart(8, "0")).join("");
  }
  /* str() de Python: los float con «.0» (10.0), los int sin él */
  const pyFloat = x => (Number.isInteger(x) ? x.toFixed(1) : String(x));
  function uidEstable(s, rep = 0) {
    const clave = [s.fecha, s.cafe, pyFloat(+s.molienda), pyFloat(+s.dosis), pyFloat(+s.tiempo), pyFloat(+s.peso),
                   String(Math.trunc(+s.gusto)), String(rep)].join("|");
    return "h-" + sha1(clave).slice(0, 10);
  }
  function asignarUids(shots) {
    const vistos = new Set(shots.filter(s => s.uid).map(s => s.uid));
    for (const s of shots) {
      if (s.uid) continue;
      let k = 0;
      while (vistos.has(uidEstable(s, k))) k++;
      s.uid = uidEstable(s, k);
      vistos.add(s.uid);
    }
  }
  function guardarTodos(shots) { localStorage.setItem(CLAVE_SHOTS, JSON.stringify(shots)); }
  const deCafe = n => cargar().filter(s => s.cafe === n);
  const normalizar = n => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  const nombresCafes = () => [...new Set(cargar().map(s => s.cafe).filter(Boolean))].sort();
  function nombreCanonico(n) {
    const limpio = String(n || "").split(/\s+/).filter(Boolean).join(" ");
    const k = normalizar(limpio);
    return nombresCafes().find(e => normalizar(e) === k) || limpio;
  }

  /* CSV con el mismo formato que data/shots.csv del PC (separador ; y BOM para Excel) */
  function aCSV(shots) {
    const q = (v, c) => { const s = c in INTS ? String(Math.trunc(+v || 0)) : pyStr(v); return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return "\uFEFF" + [CAMPOS.join(";"), ...shots.map(s => CAMPOS.map(c => q(s[c], c)).join(";"))].join("\r\n") + "\r\n";
  }
  function leerCSV(texto) {
    texto = texto.replace(/^\uFEFF/, "");
    const filas = []; let fila = [], campo = "", comillas = false;
    for (let i = 0; i < texto.length; i++) {
      const c = texto[i];
      if (comillas) {
        if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
        else if (c === '"') comillas = false;
        else campo += c;
      } else if (c === '"') comillas = true;
      else if (c === ";") { fila.push(campo); campo = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && texto[i + 1] === "\n") i++;
        fila.push(campo); campo = "";
        if (fila.some(x => x !== "")) filas.push(fila);
        fila = [];
      } else campo += c;
    }
    if (campo !== "" || fila.length) { fila.push(campo); if (fila.some(x => x !== "")) filas.push(fila); }
    if (!filas.length) return [];
    const cab = filas[0].map(x => x.trim());
    if (!cab.includes("cafe") || !cab.includes("molienda")) throw new Error("El archivo no parece un historial de Espresso Lab (falta la cabecera).");
    const shots = filas.slice(1).map(f => desdeFila(Object.fromEntries(cab.map((h, i) => [h, f[i] ?? ""]))));
    asignarUids(shots);   // v1.14: los CSV antiguos (sin uid) reciben el mismo uid que en el PC
    return shots;
  }
  const huella = s => [s.cafe, s.fecha, s.molienda, s.dosis, s.tiempo, s.peso].join("|");

  /* =========================== 4. rules =========================== */
  function validar(s) {
    const e = [];
    for (const [c, [mn, mx]] of Object.entries(config.LIMITES)) {
      const v = s[c]; if (!(mn <= v && v <= mx)) e.push(`${c} = ${pyStr(v)} fuera de rango (${mn}-${mx})`);
    }
    if (!(s.tueste in config.TUESTES)) e.push(`Tueste desconocido: ${s.tueste}`);
    if (!(s.perfil in config.PERFILES)) e.push(`«Hoy busco» desconocido: ${s.perfil}`);
    for (const n of notasLista(s)) if (!config.NOTAS.includes(n)) e.push(`Nota de cata desconocida: ${n}`);
    if (!(s.gusto >= 0 && s.gusto <= 5)) e.push(`Gusto ${s.gusto} fuera de rango (0-5)`);
    if (!(s.intensidad === 0 || s.intensidad in config.SEGUNDOS_POR_INTENSIDAD)) e.push(`Intensidad ${s.intensidad} fuera de rango (0-3)`);
    if (!(Number.isInteger(s.cuerpo) && String(s.cuerpo) in CUERPOS)) e.push(`Cuerpo ${s.cuerpo} fuera de rango (-2 a +2)`);
    if (!config.DEFECTOS.includes(s.defecto)) e.push(`Defecto desconocido: ${s.defecto}`);
    if (s.fecha_tueste) {
      const d = diasDesdeTueste(s);
      if (d === null) e.push(`Fecha de tueste no válida: ${s.fecha_tueste}`);
      else if (d < 0) e.push("La fecha de tueste es posterior a la del shot");
      else if (d > 365) e.push("La fecha de tueste tiene más de un año: revísala");
    }
    if(!["gota","fino","normal","rapido","irregular"].includes(s.flujo))e.push("Tipo de chorro desconocido");
    if(!["oscuro","marron","claro"].includes(s.color_final))e.push("Color final desconocido");
    if(!["suelto","algunos","muchos"].includes(s.grumos))e.push("Grumos desconocidos");
    if(s.primeras_gotas<0||(s.primeras_gotas&&s.primeras_gotas>=s.tiempo))e.push("Primeras gotas debe ser anterior al tiempo total");
    return e;
  }
  function objetivos(tueste, perfil) {
    const [rMin, rMax] = config.TUESTES[tueste].ratio, [tMin, tMax] = config.TUESTES[tueste].tiempo;
    let rObj = (rMin + rMax) / 2 + (config.PERFILES[perfil] ?? 0);
    rObj = Math.min(Math.max(rObj, rMin), rMax);
    return { ratio_min: rMin, ratio_max: rMax, ratio_obj: round(rObj, 2), t_min: tMin, t_max: tMax, t_obj: round((tMin + tMax) / 2) };
  }
  const estado = e => Math.abs(e) <= config.CERCA ? "en rango" : Math.abs(e) <= config.LEJOS ? "cerca" : "lejos";
  function distancias(s, o) {
    const eR = (ratio(s) - o.ratio_obj) / ((o.ratio_max - o.ratio_min) / 2);
    const eT = (s.tiempo - o.t_obj) / ((o.t_max - o.t_min) / 2);
    return { ratio: round(eR, 1), tiempo: round(eT, 1), estado_ratio: estado(eR), estado_tiempo: estado(eT) };
  }
  function cambioMolienda(dir, seg, sPorPaso) {
    let pasos = sPorPaso && sPorPaso > 0 ? round(Math.abs(seg) / sPorPaso) : 1;
    pasos = Math.max(1, Math.min(pasos, config.MAX_PASOS_POR_CAMBIO));
    const delta = pasos * config.PASO_MOLIENDA;
    if (dir === "fino") return config.NUMERO_ALTO_ES_GRUESO ? -delta : delta;
    return config.NUMERO_ALTO_ES_GRUESO ? delta : -delta;
  }
  const pasoRatio = (act, obj) => act + Math.max(-config.MAX_SALTO_RATIO, Math.min(config.MAX_SALTO_RATIO, obj - act));
  /* Segundos aproximados para llegar a cierto peso, con el caudal medio desde las primeras gotas */
  function tiempoHasta(pesoObj, peso, tiempo) {
    const t0 = config.T_PRIMERAS_GOTAS;
    if (peso <= 0) return tiempo;
    if (tiempo > t0 + 1) return t0 + (tiempo - t0) * pesoObj / peso;
    return tiempo * pesoObj / peso;
  }

  function moliendaEfectiva(s){return s.transicion&&!s.purgado&&s.molienda_anterior>0?
    s.molienda_anterior+config.TRANSICION_FRACCION*(s.molienda-s.molienda_anterior):s.molienda;}
  function evaluarFlujo(s){
    const t0=s.primeras_gotas>0?s.primeras_gotas:config.PRIMERAS_GOTAS_DEFECTO_S;
    const caudal=s.tiempo>t0?s.peso/(s.tiempo-t0):null;
    if(s.flujo==="normal"&&!(s.primeras_gotas>0))return {nivel:"sin_datos",caudal,t0,accion:null};
    if(s.flujo==="irregular")return {nivel:"irregular",caudal,t0,accion:"preparacion"};
    let pts=({gota:4,fino:1,normal:0,rapido:-2})[s.flujo]??0;
    if(t0>=Math.max(15,config.PRIMERAS_GOTAS_MAX+3))pts+=2;
    else if(t0>config.PRIMERAS_GOTAS_MAX)pts++;
    else if(t0<Math.min(4,config.PRIMERAS_GOTAS_MIN-2))pts--;
    if(caudal!==null){if(caudal<.7)pts+=2;else if(caudal<1)pts++;else if(caudal>2.8)pts-=2;else if(caudal>2.2)pts--;}
    const nivel=pts>=4?"ahogado":pts>=2?"lento":pts<=-4?"muy_rapido":pts<=-2?"rapido":"normal";
    return {nivel,caudal,t0,accion:["ahogado","lento"].includes(nivel)?"resistencia_alta":
      ["rapido","muy_rapido"].includes(nivel)?"resistencia_baja":null};
  }
  const buenFlujo=s=>!["ahogado","muy_rapido","irregular"].includes(evaluarFlujo(s).nivel);
  function cargaCesta(d){const [mn,mx]=config.DOSIS_CESTA,t=(mx-mn)/3;
    return d<=mn+t?"baja":d>=mx-t?"alta":"media";}

  function moliendaValidada(shots,actual){
    // v1.9: shots limpios (sin defectos y con cuerpo aceptable) de flujo observado normal
    return shots.filter(x=>x.molienda===actual&&!x.transicion&&esLimpio(x)&&
      evaluarFlujo(x).nivel==="normal"&&x.gusto>=3).length>=config.MIN_SHOTS_MOLIENDA_VALIDADA;
  }
  function elegirAjuste(s,obj,historial=[],preferencia="sabor"){
    if(config.MODO_MAQUINA!=="volumetrico"||s.corte_manual)return null;
    const delta=obj-ratio(s);if(Math.abs(delta)<.045)return null;
    const [dmin,dmax]=config.DOSIS_CESTA,[pmin,pmax]=config.DOSIS_PREFERIDA,k=config.RETENCION_G_POR_G;
    const opciones=[];
    if(delta<0&&config.PUEDO_CORTAR){
      const p=Math.max(round(s.dosis*config.RATIO_MIN_CORTE),round(s.dosis*obj));
      if(s.peso-p>=config.MIN_CORTE_G)opciones.push(["corte",p,Math.abs(p/s.dosis-obj),"Mantiene molienda y dosis; concentra al recoger menos líquido."]);
    }
    const agua=s.peso+k*s.dosis;
    for(const d of [s.dosis-.5,s.dosis+.5,s.dosis-1,s.dosis+1]){
      if(d<dmin||d>dmax)continue;
      const r=(agua-k*d)/d;
      if(delta*(r-ratio(s))<=0)continue;
      const error=Math.abs(r-obj);
      let penal=(d<pmin||d>pmax)?.8:0;
      if(config.PRIORIZAR_AHORRO)penal+=.4*Math.max(0,d-config.DOSIS_HABITUAL);
      penal+=Math.abs(d-s.dosis)*.25;
      opciones.push(["dosis",d,error+penal,"Ajusta el ratio con dosis, sin cambiar la molienda."]);
    }
    if(!opciones.length)return null;
    function score(o){let penal=0;
      if(o[0]==="dosis")penal=Math.min(2,historial.filter(x=>x.cafe===s.cafe&&Math.abs(x.dosis-o[1])<.01&&hayDefecto(x)&&x.gusto<=2).length*.5);
      return o[2]+penal+(o[0]==="corte"&&preferencia==="sabor"?.15:0);
    }
    opciones.sort((a,b)=>score(a)-score(b));
    return [opciones[0][0],opciones[0][1],opciones[0][3]];
  }
  function diagnosticar(shot, sPorPaso = null, retencion = null, sPorGramo = null, aguaMaquina = null, historial = [], todos = null) {
    // v1.10: desde DIANA.MIN_SHOTS shots buenos de este café y «Hoy busco», el objetivo es tu diana
    // (mismo ancho que la teórica, centro desplazado). Antes, la teórica. El resto de reglas no cambia.
    const teo = objetivos(shot.tueste, shot.perfil);
    // v1.15: con `todos` (todos tus shots), diana jerárquica: centro del café + desplazamiento del perfil
    const obj = window.DianaCalc ? DianaCalc.objetivoEfectivo(teo, todos !== null
      ? dianaPara(todos, shot.cafe, teo, shot.perfil, historial) : DianaCalc.evolutiva(historial, teo, shot.perfil)) : teo;
    const dist = distancias(shot, obj);
    dist.respecto_a = obj.personal ? "tu diana" : "teórica";
    const eR = dist.ratio, eT = dist.tiempo;
    const mol = shot.molienda, dosis = shot.dosis, peso = shot.peso, tiempo = shot.tiempo, r = ratio(shot);
    const vol = config.MODO_MAQUINA === "volumetrico";
    const puedeCortar = vol && config.PUEDO_CORTAR;
    const cortado = vol && shot.corte_manual;
    const k = retencion ? retencion : config.RETENCION_G_POR_G;
    const segG = sPorGramo && sPorGramo > 0 ? sPorGramo : config.SEGUNDOS_POR_GRAMO_DOSIS;
    const agua = vol ? (cortado ? aguaMaquina : peso + k * dosis) : null;

    const avisos = [];
    const [dMin, dMax] = config.DOSIS_CESTA;
    if (!(dMin <= dosis && dosis <= dMax))
      avisos.push(`Dosis ${g(dosis)} g fuera de lo habitual para la cesta (${g(dMin)}-${g(dMax)} g). Si tu cesta no es de ese tamaño, cámbialo en Ajustes › Mi equipo.`);
    const dias = diasDesdeTueste(shot);
    if (dias !== null) {
      if (dias < config.CAFE_FRESCO_DIAS) avisos.push(`Café muy fresco (${dias} días desde el tueste): aún suelta mucho gas y los shots pueden salir irregulares. Suele estabilizarse en unos días.`);
      else if (dias > config.CAFE_PASADO_DIAS) avisos.push(`Café de hace ${dias} días: con las semanas pierde aroma y suele extraerse más rápido. Es normal que cada día salga un poco antes.`);
    }
    if (sPorPaso === null) avisos.push("Molino sin calibrar: los cambios de molienda son de 1 paso.");
    if (cortado) avisos.push("Shot cortado a mano: no se usa para calibrar el molino.");

    const natural = d => agua !== null && agua !== undefined ? agua - k * d : null;
    const pesoPrevisto = d => {
      if (!vol) return d * r;
      if (cortado) { const nat = natural(d); return nat !== null ? Math.min(peso, nat) : peso; }
      return agua - k * d;
    };
    const redDosis = x => round(x / config.PASO_DOSIS) * config.PASO_DOSIS;
    const receta = (m = mol, d = dosis, p = peso, t = tiempo, corte = cortado) =>
      ({ molienda: round(m, 2), dosis: round(d, 1), peso: round(p, 1), tiempo_objetivo: round(t), corte: !!corte });
    const rec = (diagnostico, accion, motivo, siguiente) => ({ diagnostico, accion, motivo, siguiente, distancias: dist, avisos });

    /* --- Palancas --- */
    const acortarAlargar = (nuevoRatio, diag, motivo) => {
      const nuevo = round(dosis * nuevoRatio, 1);
      const verbo = nuevo > peso ? "Alarga" : "Acorta";
      return rec(diag, `${verbo} el shot: ${g(peso)} g → ${g(nuevo)} g (misma molienda y dosis).`, motivo, receta(mol, dosis, nuevo, tiempo * nuevo / peso));
    };
    const subirDosis = (diag, motivo, cantidad = null) => {
      const nueva = dosis + (cantidad || config.AJUSTE_DOSIS_G);
      const extra = vol ? "" : " manteniendo el ratio";
      if (vol && !cortado) motivo += ` Tu máquina para sola: con más café sale algo menos de líquido (≈ ${f0(pesoPrevisto(nueva))} g).`;
      return rec(diag, `Sube la dosis: ${g(dosis)} g → ${g(nueva)} g${extra}.`, motivo,
        receta(mol, nueva, pesoPrevisto(nueva), tiempo + segG * (nueva - dosis)));
    };
    const cambiarDosisParaRatio = (nuevoRatio, diag, motivo) => {
      const ideal = agua / (nuevoRatio + k);
      const cambio = Math.max(-config.MAX_CAMBIO_DOSIS_G, Math.min(config.MAX_CAMBIO_DOSIS_G, ideal - dosis));
      let nueva = redDosis(dosis + cambio);
      if (nueva === dosis) nueva = dosis + (ideal > dosis ? config.PASO_DOSIS : -config.PASO_DOSIS);
      if (dMin <= dosis && dosis <= dMax) nueva = Math.min(Math.max(nueva, dMin), dMax);
      if (nueva === dosis) {
        if (puedeCortar && nuevoRatio < r) return cortar(nuevoRatio, diag, motivo + " La dosis ya está en el límite de la cesta.");
        const sentido = nuevoRatio > r ? "más" : "menos";
        return rec(diag + " (dosis en el límite)",
          `La dosis ya está en el límite de la cesta. Para sacar ${sentido} líquido, reprograma el volumen del botón de doble en tu Sage.`,
          "Con la máquina en automático, el ratio solo se mueve con la dosis o con el volumen programado.", receta());
      }
      const pN = pesoPrevisto(nueva), tN = tiempo + segG * (nueva - dosis);
      const verbo = nueva < dosis ? "Baja" : "Sube";
      const efecto = nueva < dosis ? "menos café → sale algo más de líquido y el ratio sube" : "más café → sale algo menos de líquido y el ratio baja";
      return rec(diag, `${verbo} la dosis: ${g(dosis)} g → ${g(nueva)} g (misma molienda).`,
        `${motivo} Tu máquina para sola: ${efecto} (≈ ${f0(pN)} g).`, receta(mol, nueva, pN, tN));
    };
    function cortar(nuevoRatio, diag, motivo) {
      let objetivo = round(dosis * nuevoRatio);
      objetivo = Math.min(objetivo, round(peso - config.MIN_CORTE_G));
      objetivo = Math.max(objetivo, Math.ceil(dosis * config.RATIO_MIN_CORTE));
      if (objetivo > peso - config.MIN_CORTE_G) return subirDosis(diag, motivo + " El shot ya es muy corto para cortarlo más.");
      const t = tiempoHasta(objetivo, peso, tiempo);
      const accion = cortado
        ? `Córtalo antes: ${g(peso)} g → ${g(objetivo)} g (~${f0(t)} s). Misma molienda y dosis.`
        : `Córtalo tú a ≈ ${g(objetivo)} g (~${f0(t)} s), sin esperar a que pare la máquina. Misma molienda y dosis.`;
      if (!motivo.includes("final del shot")) motivo += " Cortar antes deja fuera el final del shot: sale menos líquido y más concentrado.";
      return rec(diag, accion, motivo, receta(mol, dosis, objetivo, t, true));
    }
    const alargarCorte = (nuevoRatio, diag, motivo) => {
      const objetivo = Math.max(round(dosis * nuevoRatio), round(peso + config.MIN_CORTE_G));
      const nat = natural(dosis);
      if (nat !== null && objetivo >= nat - 1) {
        const t = tiempoHasta(nat, peso, tiempo);
        return rec(diag, `No lo cortes: deja que la máquina pare sola (≈ ${f0(nat)} g, ~${f0(t)} s).`,
          motivo + " Cortando a mano te quedabas corto de líquido.", receta(mol, dosis, nat, t, false));
      }
      const t = tiempoHasta(objetivo, peso, tiempo);
      const extra = nat !== null ? "" : " Si la máquina para sola antes, perfecto.";
      return rec(diag, `Córtalo más tarde: ${g(peso)} g → ${g(objetivo)} g (~${f0(t)} s).${extra}`,
        motivo + " Más líquido con la misma molienda y dosis.", receta(mol, dosis, objetivo, t, true));
    };
    const bajarRatio = (nuevoRatio, diag, motivo, preferir = "dosis") => {
      if (!vol) return acortarAlargar(nuevoRatio, diag, motivo);
      if (cortado || (puedeCortar && preferir === "corte")) return cortar(nuevoRatio, diag, motivo);
      return cambiarDosisParaRatio(nuevoRatio, diag, motivo);
    };
    const subirRatio = (nuevoRatio, diag, motivo) => {
      if (!vol) return acortarAlargar(nuevoRatio, diag, motivo);
      if (cortado) return alargarCorte(nuevoRatio, diag, motivo);
      return cambiarDosisParaRatio(nuevoRatio, diag, motivo);
    };
    const moverRatio = (nuevoRatio, diag, motivo, preferir = "dosis") =>
      nuevoRatio < r ? bajarRatio(nuevoRatio, diag, motivo, preferir) : subirRatio(nuevoRatio, diag, motivo);
    const cambiarMolienda = (dir, diag, motivo) => {
      const seg = config.SEGUNDOS_POR_INTENSIDAD[shot.intensidad] ?? 3;
      const delta = cambioMolienda(dir, seg, sPorPaso);
      const tN = dir === "fino" ? tiempo + seg : tiempo - seg;
      const extra = cortado ? ` Sigue cortando a ≈ ${g(peso)} g.` : "";
      return rec(diag, `Molienda ${dir === "fino" ? "más fina" : "más gruesa"}: ${g(mol)} → ${g(mol + delta)}.${extra}`, motivo, receta(mol + delta, dosis, peso, tN));
    };
    const avisoRapido = "Salió rápido y con aspereza: si el chorro fue irregular o salpicó, revisa la distribución y el tamper (puede haber canalización).";

    /* Canalización / extracción desigual (v1.9). NO es un ajuste de molienda en una dirección:
         1. Dosis fuera de la capacidad de la cesta -> llevarla hacia el rango (única palanca).
         2. Dosis dentro del rango -> mantener molienda y dosis y mejorar la preparación del puck. */
    function revisarPreparacion(diag, motivo) {
      const carga = cargaCesta(dosis);
      const repetidos = [...historial].slice(-3).filter(x => x.cafe === shot.cafe && x.canalizacion).length;
      if (repetidos >= 2)
        avisos.push("Se repite la extracción desigual con este café: comprueba la capacidad real de tu cesta en Ajustes › Mi equipo y que la ducha y la cesta estén limpias.");
      if (dosis > dMax) {
        const nueva = redDosis(Math.max(dMax, dosis - config.MAX_CAMBIO_DOSIS_G));
        return rec(diag + " · cesta demasiado llena", `Baja la dosis: ${g(dosis)} g → ${g(nueva)} g (misma molienda).`,
          `${motivo} Con ${g(dosis)} g la cesta (${g(dMin)}-${g(dMax)} g) va demasiado llena: el café toca la ducha y el agua no se reparte igual. No es un problema de molienda.`,
          receta(mol, nueva, pesoPrevisto(nueva), tiempo - segG * (dosis - nueva)));
      }
      if (dosis < dMin) {
        const nueva = redDosis(Math.min(dMin, dosis + config.MAX_CAMBIO_DOSIS_G));
        return rec(diag + " · cesta poco cargada", `Sube la dosis: ${g(dosis)} g → ${g(nueva)} g (misma molienda).`,
          `${motivo} Con ${g(dosis)} g la pastilla queda fina para la cesta (${g(dMin)}-${g(dMax)} g) y el agua abre caminos con facilidad. No es un problema de molienda.`,
          receta(mol, nueva, pesoPrevisto(nueva), tiempo + segG * (nueva - dosis)));
      }
      const pasos = ["distribuye con WDT (aguja)",
        "nivela antes de compactar y aprieta recto", "cesta limpia y seca antes de dosificar"];
      if (carga === "alta")
        avisos.push(`La cesta va cerca de su máximo (${g(dosis)} de ${g(dMax)} g): si se repite, prueba 0,5 g menos.`);
      return rec(diag, "Mantén molienda y dosis; mejora la preparación del puck: " + pasos.join(", ") + ".",
        `${motivo} La dosis (${g(dosis)} g) está dentro de la capacidad de la cesta (${g(dMin)}-${g(dMax)} g), así que no se corrige con la molienda.`,
        receta());
    }

    // Prioridad física: antes de la cata, revisar resistencia/chorro observado.
    const flujoInfo=evaluarFlujo(shot),nivel=flujoInfo.nivel;
    if(nivel==="irregular")return revisarPreparacion("Flujo irregular: posible canalización",
      "Las salpicaduras pueden indicar extracción desigual.");
    // Agrio y áspero a la vez (v1.9: antes de interpretar el caudal): señal de canalización.
    if (shot.canalizacion)
      return revisarPreparacion("Extracción desigual (canalización)",
        "Agrio y áspero a la vez: parte del café se sobreextrae y parte se queda corta porque el agua pasa por caminos preferentes.");
    if(["ahogado","lento","rapido","muy_rapido"].includes(nivel)){
      if(shot.transicion&&!shot.purgado&&["lento","rapido"].includes(nivel))
        return rec("Molienda en transición","Repite el mismo número de molienda.",
          "El primer shot tras cambiar el dial puede contener café de la molienda anterior.",receta());
      const carga=cargaCesta(dosis),rapido=["rapido","muy_rapido"].includes(nivel);
      let pasos=["ahogado","muy_rapido"].includes(nivel)?2:1;
      if(shot.transicion&&!shot.purgado)pasos=1;
      // v1.13: la RAPIDEZ se arregla con la molienda. La dosis solo si está fuera de lo normal.
      const habitual=Math.min(Math.max(config.DOSIS_HABITUAL,dMin),dMax);
      if(rapido&&dosis<config.DOSIS_PREFERIDA[0]&&habitual>dosis)
        return rec("Flujo demasiado rápido",`Sube la dosis: ${g(dosis)} g → ${g(habitual)} g.`,
          `Con ${g(dosis)} g la cesta lleva poco café para el flujo observado.`,
          receta(mol,habitual,pesoPrevisto(habitual),tiempo+segG*(habitual-dosis)));
      if(!rapido&&dosis>=config.DOSIS_ALTA_G&&habitual<dosis)
        return rec("Flujo demasiado lento",`Baja la dosis: ${g(dosis)} g → ${g(habitual)} g.`,
          `Con ${g(dosis)} g la cesta va muy cargada: volver a ${g(habitual)} g reduce la resistencia.`,
          receta(mol,habitual,pesoPrevisto(habitual),tiempo-segG*(dosis-habitual)));
      const dir=rapido?"fino":"grueso",delta=pasos*config.PASO_MOLIENDA*((dir==="fino")===config.NUMERO_ALTO_ES_GRUESO?-1:1);
      let motivo=rapido?"Sale demasiado rápido: falta resistencia.":"El agua encuentra demasiada resistencia incluso con esta dosis.";
      if(!rapido)motivo+=` Con ${g(dosis)} g, bajar la dosis apenas cambiaría el flujo.`;
      return rec("Flujo "+nivel.replace("_"," "),`Molienda más ${rapido?"fina":"gruesa"}: ${g(mol)} → ${g(mol+delta)}.`,
        motivo,receta(mol+delta,dosis,peso,tiempo+(rapido?-2:2)*pasos));
    }
    // Con flujo correcto, evaluar alternativas (dosis o corte) antes de tocar la molienda.
    function alternativaRatio(destino,diag,motivo,preferencia="sabor"){
      const alt=elegirAjuste(shot,destino,historial,preferencia);if(!alt)return null;
      const [tipo,valor,razon]=alt;
      if(tipo==="corte")return cortar(valor/dosis,diag,motivo+" "+razon);
      const nueva=valor,pN=pesoPrevisto(nueva);
      return rec(diag,`${nueva>dosis?"Sube":"Baja"} la dosis: ${g(dosis)} g → ${g(nueva)} g.`,
        motivo+" "+razon,receta(mol,nueva,pN,tiempo+segG*(nueva-dosis)));
    }
    // 1. Canalización: ya tratada arriba (revisarPreparacion).
    // Molienda validada (>=3 shots limpios de flujo estable): ante defectos leves, primero el ratio.
    if(config.PREFERIR_MANTENER_MOLIENDA && ["normal","sin_datos"].includes(nivel) &&
       shot.intensidad===1 && cuerpoAceptable(shot.cuerpo) && !shot.canalizacion && moliendaValidada(historial,mol)){
      if(shot.defecto==="Agrio"){
        const alt=alternativaRatio(r+config.AJUSTE_RATIO,"Agrio leve con molienda validada",
          "La molienda ha funcionado en otros shots; primero ajustamos el ratio.");if(alt)return alt;
      }
      if(shot.defecto==="Áspero / astringente"){
        const alt=alternativaRatio(r-config.AJUSTE_RATIO,"Aspereza leve con molienda validada",
          "La molienda ha funcionado en otros shots; primero ajustamos el ratio.");if(alt)return alt;
      }
    }
    // 2. Áspero y aguado: sobra el final del shot. v1.9: solo «Aguado» (−2); cuánto bajar
    //    depende de la intensidad de la aspereza (leve: ajuste normal; media o fuerte: el máximo).
    if (shot.defecto === "Áspero / astringente" && shot.cuerpo <= -2) {
      if (eT <= -config.CERCA) avisos.push(avisoRapido);
      const bajada = shot.intensidad <= 1 ? config.AJUSTE_RATIO : config.MAX_SALTO_RATIO;
      const suelo = Math.max(obj.ratio_min - config.MAX_SALTO_RATIO, config.RATIO_MIN_CORTE);
      const nuevo = Math.max(r - bajada, suelo);
      const diag = "Aguado y áspero: sobra el final del shot";
      const motivo = "Lo aguado y lo áspero suelen venir del final del shot. Con menos líquido sale más concentrado y menos seco; moler más grueso lo haría aún más aguado.";
      if (nuevo >= r - 0.05) return subirDosis("Aguado y áspero con un shot ya corto", "El ratio ya es corto: más café da más cuerpo sin moler más grueso.");
      return bajarRatio(nuevo, diag, motivo, "corte");
    }
    // 3. Agrio
    if (shot.defecto === "Agrio") {
      if (cortado && r < obj.ratio_obj)
        return alargarCorte(pasoRatio(r, obj.ratio_obj), "Agrio en un shot cortado a mano", "Al cortar pronto la extracción se queda corta.");
      if (eR < -config.CERCA && Math.abs(eR) >= Math.abs(eT))
        return subirRatio(pasoRatio(r, obj.ratio_obj), "Subextraído: el ratio es lo que más se aleja", `Ratio ${dist.estado_ratio} (${plus(eR)}): hay que subirlo.`);
      if (eT >= config.CERCA)
        return subirRatio(r + config.AJUSTE_RATIO, "Subextraído con tiempo ya largo", "Moler más fino alargaría aún más el tiempo; mejor subir el ratio.");
      return cambiarMolienda("fino", "Subextraído (agrio)", "Más fino = más contacto con el agua = más extracción.");
    }
    // 4. Áspero (con cuerpo aceptable)
    if (shot.defecto === "Áspero / astringente") {
      if (eR > config.CERCA && Math.abs(eR) >= Math.abs(eT))
        return bajarRatio(pasoRatio(r, obj.ratio_obj), "Sobreextraído: el ratio es lo que más se aleja", `Ratio ${dist.estado_ratio} (${plus(eR)}): hay que bajarlo.`, "corte");
      if (eT <= -config.CERCA) {
        avisos.push(avisoRapido);
        return bajarRatio(r - config.AJUSTE_RATIO, "Sobreextraído con tiempo ya corto", "Moler más grueso acortaría aún más; mejor bajar el ratio.", "corte");
      }
      return cambiarMolienda("grueso", "Sobreextraído (áspero)", "Más grueso = el agua pasa más rápido = menos aspereza.");
    }
    // --- Sin defectos de agrio/áspero a partir de aquí ---
    const ok = logrado(shot), buscado = shot.perfil.toLowerCase();
    const otras = notasLista(shot).filter(n => n !== shot.perfil).map(n => n.toLowerCase());
    // 4b. Plano / sin nota (v1.9: es un defecto): extracción débil o falta de intensidad.
    //     Una sola palanca: rápido -> más fino; ratio corto o denso -> subir ratio;
    //     aguado o ligero -> más dosis; molienda validada -> más dosis; si no -> más fino.
    if (shot.plano) {
      if (dias !== null && dias > config.CAFE_PASADO_DIAS)
        avisos.push(`El café tiene ${dias} días: con las semanas pierde aroma y puede salir plano aunque la receta sea buena.`);
      const motivo = "Plano / sin nota suele ser extracción débil o falta de intensidad.";
      if (eT <= -config.CERCA)
        return cambiarMolienda("fino", "Plano: salió rápido", motivo + " Salió rápido: más fino da más contacto y más extracción.");
      if (shot.cuerpo >= 1 || eR < -config.CERCA)
        return subirRatio(r + config.AJUSTE_RATIO, "Plano con un ratio corto", motivo + " Un ratio muy corto concentra pero extrae poco y tapa las notas.");
      if (shot.cuerpo <= -1)
        return subirDosis("Plano y con poco cuerpo", motivo + " Más café da más intensidad sin tocar el molino.");
      if (config.PREFERIR_MANTENER_MOLIENDA && moliendaValidada(historial, mol))
        return subirDosis("Plano con molienda validada", motivo + " Tu molienda ya ha funcionado: primero más intensidad con la dosis.");
      return cambiarMolienda("fino", "Plano (extracción débil)", motivo + " Más fino = más extracción y más notas.");
    }
    // 5. Conseguido (v1.9: Ligero, Equilibrado y Denso son cuerpos aceptables)
    if (shot.gusto >= 4 && ok && cuerpoAceptable(shot.cuerpo) && !shot.plano) {
      const fuera = ["ratio", "tiempo"].filter(x => dist["estado_" + x] !== "en rango");
      const extra = fuera.length ? ` Está fuera del rango típico (${fuera.join(", ")}), pero el sabor manda.` : "";
      const seNota = shot.perfil !== "Equilibrado" ? ` y se nota ${buscado}` : "";
      const accion = cortado ? `Mantén esta receta: vuelve a cortarlo a ≈ ${g(peso)} g (~${f0(tiempo)} s).` : "Mantén esta receta.";
      return rec("Shot conseguido", accion, `Sin defectos, te ha gustado${seNota}.` + extra, receta());
    }
    // 6. Aguado (v1.9: solo −2; «Ligero» es aceptable)
    if (shot.cuerpo <= -2) {
      if (eR > 0) return alternativaRatio(pasoRatio(r,obj.ratio_min),"Aguado (ratio alto)",
        "Reducir el ratio puede aumentar la concentración.","cuerpo") ||
        bajarRatio(pasoRatio(r, obj.ratio_min), "Aguado (ratio alto)", "Menos agua por gramo de café = bebida más concentrada.", "corte");
      return subirDosis("Aguado", "Más café = más sólidos disueltos y más textura.");
    }
    // 7. Muy denso (v1.9: mal resultado; «Denso» es aceptable): demasiado concentrado
    if (shot.cuerpo >= 2)
      return subirRatio(pasoRatio(r, Math.max(obj.ratio_obj, r + config.AJUSTE_RATIO)),
        "Muy denso: demasiado concentrado", "Más líquido por gramo de café suaviza la textura y deja salir las notas.");
    // 8. Nota concreta
    const sesgo = config.PERFILES[shot.perfil] ?? 0;
    if (sesgo !== 0) {
      let diag, base;
      if (!ok && otras.length) { diag = `Sale ${otras.join(", ")}, no ${buscado}`; base = `Notaste ${otras.join(", ")} y buscabas ${buscado}. Es una nota del café, no un defecto.`; }
      else if (!ok) { diag = `No se nota ${buscado}`; base = `No notaste ${buscado}.`; }
      else { diag = `Se nota ${buscado}, pero puede ir a más`; base = `Se nota ${buscado}, pero no te ha convencido del todo.`; }
      if (sesgo > 0) return subirRatio(r + config.AJUSTE_RATIO, diag, base + " Un ratio más largo abre acidez y fruta.");
      return alternativaRatio(r-config.AJUSTE_RATIO,diag,base+" Un ratio más corto concentra dulzor y notas de cacao.") ||
        bajarRatio(r - config.AJUSTE_RATIO, diag, base + " Un ratio más corto concentra dulzor y notas de cacao.");
    }
    // 9. Equilibrio
    if (Math.abs(eR) > config.CERCA)
      return moverRatio(pasoRatio(r, obj.ratio_obj), "Sin defectos, ratio alejado", "Acercar el ratio al objetivo suele dar más equilibrio.");
    return subirDosis("Sin defectos, poco expresivo", "Más dosis suele dar más intensidad.");
  }

  /* v1.15 · = core/diana.py para(): alcance de la Sage con la retención (solo volumétrica) */
  function dianaPara(todos, cafe, teo, perfil, propios = null) {
    const k = config.MODO_MAQUINA === "volumetrico" ? config.RETENCION_G_POR_G : 0;
    return DianaCalc.para(todos, cafe, teo, perfil, { cestaMin: +config.DOSIS_CESTA[0], k }, propios);
  }

  /* =========================== 5. calibration =========================== */
  function ajuste(gs, ds, ys, pesos = null) {
    pesos=pesos||gs.map(()=>1);const sw=pesos.reduce((a,b)=>a+b,0);
    const wm=xs=>xs.reduce((a,x,i)=>a+x*pesos[i],0)/sw;
    const mg = wm(gs), md = wm(ds), my = wm(ys);
    const gc = gs.map(x => x - mg), dc = ds.map(x => x - md), yc = ys.map(x => x - my);
    const sum = (a, b) => a.reduce((t, x, i) => t + pesos[i] * x * b[i], 0);
    const sgg = sum(gc, gc), sdd = sum(dc, dc), sgd = sum(gc, dc), sgy = sum(gc, yc), sdy = sum(dc, yc);
    if (sgg === 0 && sdd === 0) return null;
    const det = sgg * sdd - sgd ** 2;
    let b, c;
    if (sgg > 1e-9 && sdd > 1e-9 && Math.abs(det) > 1e-9) { b = (sgy * sdd - sdy * sgd) / det; c = (sdy * sgg - sgy * sgd) / det; }
    else if (sgg > 1e-9) { b = sgy / sgg; c = 0; }
    else { b = 0; c = sdy / sdd; }
    const a = my - b * mg - c * md;
    const ssRes = ys.reduce((t, y, i) => t + pesos[i]*(y - (a + b * gs[i] + c * ds[i])) ** 2, 0), ssTot = sum(yc, yc);
    return [a, b, c, ssTot ? 1 - ssRes / ssTot : 0];
  }
  function calibrar(shots) {
    shots = shots.filter(s => !s.canalizacion && !s.corte_manual && buenFlujo(s));
    if (shots.length < config.MIN_SHOTS_CALIBRACION) return null;
    const gs = shots.map(moliendaEfectiva), ds = shots.map(s => s.dosis);
    const pesos=shots.map(s=>s.transicion&&!s.purgado?config.TRANSICION_PESO:1);
    if (new Set(gs).size < 2) return null;
    const [a, b, c, r2] = ajuste(gs, ds, shots.map(s => s.tiempo),pesos);
    const sPorPaso = (config.NUMERO_ALTO_ES_GRUESO ? -b : b) * config.PASO_MOLIENDA;
    let retencion = null;
    if (new Set(ds).size >= 2) {
      const [, , cp, r2p] = ajuste(gs, ds, shots.map(s => s.peso),pesos);
      if (-cp >= 0.3 && -cp <= 4 && r2p >= 0.3) retencion = round(-cp, 2);
    }
    return { n: shots.length, s_por_paso: sPorPaso > 0 ? round(sPorPaso, 2) : null, s_por_gramo: round(c, 2), r2: round(r2, 2), retencion, a, b, c, dosis_media: media(ds) };
  }
  /* Agua que suelta la máquina en un shot entero: mediana de los últimos shots que pararon solos */
  function estimarAgua(shots, k, ultimos = 10) {
    const validos = shots.filter(s => !s.corte_manual && !s.canalizacion && s.peso > 0).slice(-ultimos);
    if (!validos.length) return null;
    const v = validos.map(s => s.peso + k * s.dosis).sort((x, y) => x - y), n = v.length;
    return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
  }
  function mejorReceta(shots) {
    const buenos = shots.filter(s => esLimpio(s) && buenFlujo(s));   // v1.9: también cuerpo aceptable
    if (!buenos.length) return null;
    let mejor = null, clave = null;
    buenos.forEach((s, i) => {
      const k = [logrado(s) ? 1 : 0, s.gusto, i];
      if (!clave || k[0] > clave[0] || (k[0] === clave[0] && (k[1] > clave[1] || (k[1] === clave[1] && k[2] > clave[2])))) { mejor = s; clave = k; }
    });
    return mejor;
  }

  /* =========================== 6. recomendador =========================== */
  function buscar(shots, objetivo, cafe, tueste) {
    if (!(objetivo in config.PERFILES)) throw new ApiError(422, `Objetivo desconocido: ${objetivo}`);
    let base, ambito;
    if (cafe) { base = shots.filter(s => s.cafe === cafe); ambito = cafe; }
    else if (tueste) {
      if (!(tueste in config.TUESTES)) throw new ApiError(422, `Tueste desconocido: ${tueste}`);
      base = shots.filter(s => s.tueste === tueste); ambito = `tus cafés de tueste ${tueste.toLowerCase()}`;
    } else { base = [...shots]; ambito = "todos tus cafés"; }
    const limpios = base.filter(s => esLimpio(s) && buenFlujo(s));
    const logra = s => objetivo === "Equilibrado" || notasLista(s).includes(objetivo);
    const grupos = new Map();
    limpios.forEach((s, i) => {
      if (logra(s) && s.gusto >= config.GUSTO_MINIMO_RECETA) {
        const k = JSON.stringify([s.cafe, s.molienda, s.dosis, s.corte_manual]);
        if (!grupos.has(k)) grupos.set(k, []);
        grupos.get(k).push([i, s]);
      }
    });
    const recetas = [...grupos.values()].map(lista => {
      const ss = lista.map(x => x[1]), gustos = ss.map(s => s.gusto), n = ss.length;
      return {
        cafe: ss[0].cafe, molienda: ss[0].molienda, dosis: ss[0].dosis, corte: ss[0].corte_manual, n,
        gusto_medio: round(media(gustos), 1), puntuacion: round((gustos.reduce((a, b) => a + b, 0) + 3) / (n + 1), 2),
        tiempo_medio: round(media(ss.map(s => s.tiempo))), peso_medio: round(media(ss.map(s => s.peso)), 1),
        ratio_medio: round(media(ss.map(ratio)), 2), ultima_fecha: ss[n - 1].fecha,
        confianza: n >= 3 ? "alta" : n === 2 ? "media" : "baja", _orden: Math.max(...lista.map(x => x[0])),
      };
    }).sort((x, y) => (y.puntuacion - x.puntuacion) || (y.n - x.n) || (y._orden - x._orden));
    recetas.forEach(x => delete x._orden);
    const tuesteRef = cafe && base.length ? base[base.length - 1].tueste : (tueste || "Medio");
    const obj = objetivos(tuesteRef, objetivo);
    let comparacion = null;
    if (objetivo !== "Equilibrado") {
      const con = limpios.filter(logra), sin = limpios.filter(s => !logra(s));
      const res = gr => ({ n: gr.length, ratio: round(media(gr.map(ratio)), 2), tiempo: round(media(gr.map(s => s.tiempo))) });
      if (con.length >= 2 && sin.length >= 2) comparacion = { con: res(con), sin: res(sin) };
    }
    return {
      objetivo, ambito, tueste_ref: tuesteRef, n_base: base.length, n_limpios: limpios.length,
      n_logrado: limpios.filter(logra).length, tipo: recetas.length ? "datos" : "estimacion",
      recetas: recetas.slice(0, 3), estimacion: recetas.length ? null : estimar(cafe ? base : [], obj, objetivo, cafe || null),
      comparacion, objetivos: obj,
    };
  }
  function estimar(base, obj, objetivo, cafe) {
    const est = { cafe, molienda: null, dosis: null, peso_esperado: null, corte: false, ratio_obj: obj.ratio_obj, t_obj: obj.t_obj, explicacion: "" };
    if (!base.length) {
      est.explicacion = `Para ${objetivo.toLowerCase()}, apunta a un ratio de 1:${obj.ratio_obj} en unos ${obj.t_obj} s. Elige un café con shots guardados para tener molienda y dosis concretas.`;
      return est;
    }
    const enteros = base.filter(s => !s.corte_manual);
    const u = enteros.length ? enteros[enteros.length - 1] : base[base.length - 1];
    const cal = calibrar(base);
    const k = cal && cal.retencion ? cal.retencion : config.RETENCION_G_POR_G;
    const [dMin, dMax] = config.DOSIS_CESTA;
    let d, peso, corte = false;
    if (config.MODO_MAQUINA === "volumetrico") {
      const agua = enteros.length ? u.peso + k * u.dosis : (estimarAgua(base, k) || u.peso + k * u.dosis);
      d = round(agua / (obj.ratio_obj + k) / config.PASO_DOSIS) * config.PASO_DOSIS;
      d = Math.min(Math.max(d, dMin), dMax); peso = agua - k * d;
      if (config.PUEDO_CORTAR && peso / d > obj.ratio_obj + 0.1) { peso = round(d * obj.ratio_obj); corte = true; }
    } else { d = u.dosis; peso = d * obj.ratio_obj; }
    let mol = u.molienda;
    const calOk = cal && Math.abs(cal.b) > 1e-6;
    if (calOk) {
      const gg = round((obj.t_obj - cal.a - cal.c * d) / cal.b / config.PASO_MOLIENDA) * config.PASO_MOLIENDA;
      const lim = 3 * config.PASO_MOLIENDA;
      mol = Math.min(Math.max(gg, u.molienda - lim), u.molienda + lim);
    }
    Object.assign(est, { molienda: round(mol, 2), dosis: round(d, 1), peso_esperado: round(peso, 1), corte });
    const fuente = calOk ? "la calibración de tu molino" : "tu último shot (molino aún sin calibrar)";
    const extra = corte ? " Con la dosis máxima aún saldría demasiado líquido: córtalo a mano." : "";
    est.explicacion = `Estimación a partir de ${fuente} y del objetivo para ${objetivo.toLowerCase()}: ratio 1:${obj.ratio_obj} en unos ${obj.t_obj} s.${extra}`;
    return est;
  }
  /* v1.9 · Dial-in › «Receta recomendada», como receta_recomendada() de recomendador.py.
     Usa el lote actual (misma fecha de tueste) y, si aún no tiene shots, todos los lotes del café.
     tipo: "modelo" (origen "datos" o "estimacion"), "mejor_shot" (no es estimación) o "sin_datos".
     v1.11: además "prediccion" (receta para el centro de la diana de «Hoy busco»), "mejor"
     (la mejor receta real hasta ahora) y "coincide" (si son la misma). */
  function recetaRecomendada(shots, perfil, cafe, fechaTueste = "") {
    if (!(perfil in config.PERFILES)) throw new ApiError(422, `Perfil desconocido: ${perfil}`);
    const delCafe = shots.filter(s => cafe && s.cafe === cafe);
    fechaTueste = String(fechaTueste || "").trim();
    const lote = delCafe.filter(s => fechaTueste && s.fecha_tueste === fechaTueste);
    let base, ambito;
    if (lote.length) { base = lote; ambito = "lote_actual"; }
    else { base = delCafe; ambito = fechaTueste && delCafe.length ? "otros_lotes" : "todos_lotes"; }
    const salida = { perfil, cafe, ambito, n_base: base.length, fecha_tueste: fechaTueste,
      prediccion: null, mejor: null, coincide: false };
    if (!base.length) return Object.assign(salida, { tipo: "sin_datos", mensaje: cafe
      ? "Aún no hay shots de este café: guarda el primero y aquí aparecerá tu receta."
      : "Elige un café para ver su receta recomendada." });
    const r = buscar(base, perfil, cafe);
    const pred = prediccionReceta(base, delCafe, perfil, cafe, shots), mejor = mejorRecetaReal(base, perfil, r);
    Object.assign(salida, { prediccion: pred, mejor, coincide: coincidenRecetas(pred, mejor) });
    if (r.tipo === "datos") {
      const m = r.recetas[0];
      return Object.assign(salida, { tipo: "modelo", origen: "datos", molienda: m.molienda, dosis: m.dosis,
        peso: m.peso_medio, ratio: m.ratio_medio, tiempo: m.tiempo_medio, corte: m.corte, n: m.n,
        gusto: m.gusto_medio, confianza: m.confianza });
    }
    const est = r.estimacion, cal = calibrar(base);
    if (est && est.molienda !== null && cal && Math.abs(cal.b) > 1e-6)
      return Object.assign(salida, { tipo: "modelo", origen: "estimacion", molienda: est.molienda, dosis: est.dosis,
        peso: est.peso_esperado, ratio: est.ratio_obj, tiempo: est.t_obj, corte: est.corte, n: cal.n,
        gusto: null, confianza: "baja" });
    if (mejor) {
      const o = {};
      for (const k of ["molienda", "dosis", "peso", "ratio", "tiempo", "corte", "n", "gusto", "fecha", "noto_perfil"]) o[k] = mejor[k];
      return Object.assign(salida, { tipo: "mejor_shot" }, o, { confianza: null });
    }
    return Object.assign(salida, { tipo: "sin_datos", mensaje:
      `Aún no hay datos suficientes: ningún shot de este café salió sin defectos y con gusto ${config.GUSTO_MINIMO_RECETA} o más.` });
  }
  const CONF_DIANA = { "sin datos": "baja", baja: "baja", media: "media", alta: "alta" };
  /* v1.11 · como _prediccion() de recomendador.py: receta para dar en el centro de la diana */
  function prediccionReceta(base, delCafe, perfil, cafe, todos = null) {
    const teo = objetivos(base[base.length - 1].tueste, perfil);
    const d = dianaPara(todos !== null ? todos : delCafe, cafe || "", teo, perfil, delCafe), obj = DianaCalc.objetivoEfectivo(teo, d);
    const est = estimar(base, obj, perfil, cafe), cal = calibrar(base);
    const calibrado = !!(cal && Math.abs(cal.b) > 1e-6);
    const peso = est.peso_esperado, dosis = est.dosis;
    return { molienda: est.molienda, dosis, peso, ratio: round(peso / dosis, 2), tiempo: round(obj.t_obj, 1),
      corte: est.corte, diana: obj.personal ? "tuya" : "teorica", buenos: d.buenos, evidencia: d.evidencia,
      calibrado, n_cal: cal ? cal.n : 0, confianza: calibrado ? CONF_DIANA[d.evidencia] : "estimacion" };
  }
  /* v1.11 · como _mejor(): la de ¿Qué buscas? o, si no hay, el mejor shot limpio */
  function mejorRecetaReal(base, perfil, r) {
    if (r.tipo === "datos") {
      const m = r.recetas[0];
      return { origen: "datos", molienda: m.molienda, dosis: m.dosis, peso: m.peso_medio, ratio: m.ratio_medio,
        tiempo: m.tiempo_medio, corte: m.corte, n: m.n, gusto: m.gusto_medio, fecha: m.ultima_fecha,
        noto_perfil: true, confianza: m.confianza };
    }
    const nota = s => perfil === "Equilibrado" || notasLista(s).includes(perfil);
    // Mejor shot: más gusto, luego si se notó lo buscado y, si empatan, el más reciente
    let mejor = null, clave = null;
    base.forEach((s, i) => {
      if (!(esLimpio(s) && buenFlujo(s) && s.gusto >= config.GUSTO_MINIMO_RECETA)) return;
      const k = [s.gusto, nota(s) ? 1 : 0, i];
      if (!clave || k[0] > clave[0] || (k[0] === clave[0] && (k[1] > clave[1] || (k[1] === clave[1] && k[2] > clave[2])))) { mejor = s; clave = k; }
    });
    if (!mejor) return null;
    return { origen: "shot", molienda: mejor.molienda, dosis: mejor.dosis, peso: mejor.peso, ratio: round(ratio(mejor), 2),
      tiempo: round(mejor.tiempo), corte: mejor.corte_manual, n: 1, gusto: mejor.gusto, fecha: mejor.fecha,
      noto_perfil: nota(mejor), confianza: null };
  }
  function coincidenRecetas(p, m) {
    if (!p || !m || p.molienda === null) return false;
    return Math.abs(p.molienda - m.molienda) < 1e-6 && Math.abs(p.dosis - m.dosis) < 1e-6
      && !!p.corte === !!m.corte && Math.abs(p.peso - m.peso) <= 1;
  }

  /* =========================== v1.12 · panel común =========================== */
  /* Como panel_recetas() de recomendador.py: lo que dibujan igual Dial-in › «Receta recomendada»
     y «¿Qué buscas?». Arriba la receta ESTIMADA para el perfil; debajo, los shots de 4/5 o 5/5 del
     café de cualquier perfil («Otras recetas que funcionaron»). */
  const MAX_OTRAS = 10;
  const pesoShot = (s, edad) => (Math.trunc(+s.gusto || 0) >= 5 ? config.DIANA.PESO_GUSTO_5 : 1) * config.DIANA.DECAIMIENTO ** edad;
  const redondear = (x, paso) => paso ? round(round(x / paso) * paso, 2) : round(x, 2);

  function estimacionResultados(buenos, perfil, cafe) {
    const n = buenos.length;
    const ws = buenos.map((s, i) => pesoShot(s, n - 1 - i));
    const sw = ws.reduce((a, b) => a + b, 0);
    const wCorte = ws.reduce((a, w, i) => a + (buenos[i].corte_manual ? w : 0), 0);
    const corte = !!config.PUEDO_CORTAR && wCorte > sw / 2;
    let mismos = buenos.map((s, i) => [ws[i], s]).filter(([, s]) => !!s.corte_manual === corte);
    if (!mismos.length) mismos = buenos.map((s, i) => [ws[i], s]);
    const todos = buenos.map((s, i) => [ws[i], s]);
    const mediaP = (attr, pares) => pares.reduce((a, [w, s]) => a + w * s[attr], 0) / pares.reduce((a, [w]) => a + w, 0);
    const molienda = redondear(mediaP("molienda", todos), config.PASO_MOLIENDA);
    const dosis = redondear(mediaP("dosis", todos), config.PASO_DOSIS);
    const peso = round(mediaP("peso", mismos), 1), tiempo = round(mediaP("tiempo", mismos));
    const gusto = round(buenos.reduce((a, s) => a + s.gusto, 0) / n, 1);
    const que = perfil === "Equilibrado" ? "buscabas un shot equilibrado" : `notaste ${perfil.toLowerCase()}`;
    const explicacion = n === 1
      ? `Tu único shot de ${cafe} en el que ${que} y te gustó (4–5/5). Con un solo shot puede ser casualidad: repítela para confirmarla.`
      : `Media de tus ${n} shots de ${cafe} en los que ${que} y te gustaron (4–5/5). Pesan más los 5/5 y los más recientes.`;
    return { origen: "resultados", cafe, molienda, dosis, peso, ratio: round(peso / dosis, 2), tiempo, corte, n,
      gusto, confianza: DianaCalc.evidencia(n), explicacion, _peso_total: sw };
  }
  function estimacionModelo(delCafe, perfil, cafe, todos = null) {
    const p = prediccionReceta(delCafe, delCafe, perfil, cafe, todos);
    const molino = p.calibrado ? `tu molino calibrado (${p.n_cal} shots)` : "la molienda de tu último shot (molino aún sin calibrar)";
    const que = perfil === "Equilibrado" ? "un shot equilibrado" : perfil.toLowerCase();
    let explicacion = `Aún no tienes shots de ${cafe} con ${que} que te gustaran (4–5/5). ` +
      `Estimación con ${molino} y el objetivo para ${que}: ratio 1:${p.ratio.toFixed(2)} en unos ${round(p.tiempo)} s.`;
    if (p.corte) explicacion += " Con la dosis máxima aún saldría demasiado líquido: córtalo a mano.";
    return { origen: "modelo", cafe, molienda: p.molienda, dosis: p.dosis, peso: p.peso, ratio: p.ratio,
      tiempo: round(p.tiempo), corte: p.corte, n: 0, gusto: null, confianza: "estimacion", explicacion };
  }
  function estimacionTeorica(perfil, tueste) {
    const obj = objetivos(tueste, perfil);
    const que = perfil === "Equilibrado" ? "un shot equilibrado" : perfil.toLowerCase();
    return { origen: "teorica", cafe: null, molienda: null, dosis: null, peso: null, ratio: obj.ratio_obj, tiempo: obj.t_obj,
      corte: false, n: 0, gusto: null, confianza: "estimacion",
      explicacion: `Para ${que}, apunta a un ratio de 1:${obj.ratio_obj} en unos ${obj.t_obj} s. Elige un café con shots guardados para tener molienda y dosis concretas.` };
  }
  function panelRecetas(shots, perfil, cafe = null, tueste = null) {
    if (!(perfil in config.PERFILES)) throw new ApiError(422, `Perfil desconocido: ${perfil}`);
    const esBueno = DianaCalc.esBueno;
    const base = cafe ? shots.filter(s => s.cafe === cafe) : tueste ? shots.filter(s => s.tueste === tueste) : [...shots];
    // --- v1.13 · arriba, la PREDICCIÓN del modelo para ese café y perfil ---
    let cafePred = cafe;
    if (!cafePred && base.length) {
      const cuenta = new Map();
      for (const s of base) { const [b, n] = cuenta.get(s.cafe) || [0, 0]; cuenta.set(s.cafe, [b + (esBueno(s, perfil) ? 1 : 0), n + 1]); }
      let mejorC = null;
      for (const [c, v] of cuenta) if (!mejorC || v[0] > cuenta.get(mejorC)[0] || (v[0] === cuenta.get(mejorC)[0] && v[1] > cuenta.get(mejorC)[1])) mejorC = c;
      cafePred = mejorC;
    }
    const delCafe = cafePred ? base.filter(s => s.cafe === cafePred) : [];
    const pred = delCafe.length ? prediccionV113(shots, delCafe, perfil, cafePred) : null;
    let est, exp = null, sig = null;
    if (pred) [est, exp, sig] = pred;
    else if (delCafe.length) { est = estimacionModelo(delCafe, perfil, cafePred, shots); est.origen = "reglas"; }
    else est = estimacionTeorica(perfil, tueste || (base.length ? base[base.length - 1].tueste : "Medio"));
    // --- tu mejor receta REAL de ese perfil (referencia) ---
    let mejorReal = null, clMejor = null;
    delCafe.forEach((s, i) => {
      if (!esBueno(s, perfil)) return;
      const k = [+s.gusto || 0, i];
      if (!clMejor || k[0] > clMejor[0] || (k[0] === clMejor[0] && k[1] > clMejor[1])) { clMejor = k; mejorReal = s; }
    });
    let mejor = null;
    if (mejorReal) {
      const s = mejorReal;
      mejor = { cafe: s.cafe, fecha: s.fecha, molienda: s.molienda, dosis: s.dosis, peso: s.peso, tiempo: round(s.tiempo),
        ratio: round(ratio(s), 2), corte: !!s.corte_manual, gusto: Math.trunc(+s.gusto || 0), notas: notasLista(s),
        perfil_buscado: s.perfil, es_perfil: true };
      mejor.repite = !!(est.margen_t && est.molienda !== null && est.molienda !== undefined && !!s.corte_manual === !!est.corte
        && Math.abs(s.tiempo - est.tiempo) <= est.margen_t && Math.abs(s.peso - est.peso) <= est.margen_p);
    }
    const validos = base.map((s, i) => [i, s]).filter(([, s]) => Math.trunc(+s.gusto || 0) >= 4 && esLimpio(s) && buenFlujo(s));
    const clave = ([i, s]) => [esBueno(s, perfil) ? 1 : 0, +s.gusto || 0, i];
    validos.sort((x, y) => { const a = clave(x), b = clave(y); return (b[0] - a[0]) || (b[1] - a[1]) || (b[2] - a[2]); });
    const otras = validos.slice(0, MAX_OTRAS).map(([, s]) => ({
      cafe: s.cafe, fecha: s.fecha, molienda: s.molienda, dosis: s.dosis, peso: s.peso, tiempo: round(s.tiempo),
      ratio: round(ratio(s), 2), corte: !!s.corte_manual, gusto: Math.trunc(+s.gusto || 0), notas: notasLista(s),
      perfil_buscado: s.perfil, es_perfil: esBueno(s, perfil) }));
    return { perfil, cafe, estimacion: est, mejor_real: mejor, experimento: exp, siguiente: sig, otras, n_otras: validos.length,
      n_perfil: validos.filter(([, s]) => esBueno(s, perfil)).length };
  }

  /* v1.13 · como contexto_modelo() y _prediccion_v113() de recomendador.py (modelo en modelo-calc.js) */
  function contextoModelo(shots, delCafe, perfil, cafe) {
    const cafes = [...new Set(shots.map(s => s.cafe))], ns = shots.map(ModeloCalc.normalizar);
    const m = ModeloCalc.ajustar(ns, cafes, config.NUMERO_ALTO_ES_GRUESO);
    const teo = objetivos(delCafe[delCafe.length - 1].tueste, perfil);
    const d = dianaPara(shots, cafe, teo, perfil, delCafe), obj = DianaCalc.objetivoEfectivo(teo, d);   // v1.15
    const ctx = { cafe, perfil, nsCafe: ns.filter(x => x.cafe === cafe),
      semi: { ht: (teo.t_max - teo.t_min) / 2, hr: (teo.ratio_max - teo.ratio_min) / 2 },
      volumetrico: config.MODO_MAQUINA === "volumetrico", tgt: { t: obj.t_obj, r: obj.ratio_obj },
      molRef: +delCafe[delCafe.length - 1].molienda, paso: +config.PASO_MOLIENDA, pasoDosis: +config.PASO_DOSIS,
      cesta: config.DOSIS_CESTA.map(Number), habitual: +config.DOSIS_HABITUAL, puedeCortar: !!config.PUEDO_CORTAR };
    return [m, ctx, teo, d, obj];
  }
  const redondeoReceta = x => ({ molienda: round(x.molienda, 2), dosis: round(x.dosis, 2), peso: round(x.peso, 1),
    ratio: round(x.ratio, 2), tiempo: round(x.tiempo), corte: !!x.corte, gusto_esperado: round(x.gusto, 1), gusto_u: round(x.gusto_u, 1) });
  function prediccionV113(shots, delCafe, perfil, cafe) {
    const [m, ctx, teo, d, obj] = contextoModelo(shots, delCafe, perfil, cafe);
    if (!m.listo) return null;
    const rec = ModeloCalc.receta(m, ctx);
    if (!rec) return null;
    const a = d.actual, lejos = !!obj.personal && Math.hypot(a.u, a.v) > 1;
    let exp = ModeloCalc.experimento(m, ctx, rec, { t: teo.t_obj, r: teo.ratio_obj }, lejos);
    const que = perfil === "Equilibrado" ? "un shot equilibrado" : perfil.toLowerCase();
    const c = (x, n) => x.toFixed(n).replace(".", ",");
    const fuente = obj.personal ? `tu diana (${d.buenos} shots buenos): 1:${c(ctx.tgt.r, 2)} en ${round(ctx.tgt.t)} s`
      : `la diana teórica para ${que} (tienes ${d.buenos} de ${DianaCalc.DIANA.MIN_SHOTS} shots buenos para usar la tuya)`;
    const mt = ModeloCalc.margenT(m, cafe, rec.molienda, rec.dosis);   // v1.16: rango según el café
    const est = Object.assign(redondeoReceta(rec), { origen: "modelo", cafe, margen_t: round(mt, 1), margen_p: round(m.ep, 1),
      diana: obj.personal ? "tuya" : "teorica", buenos: d.buenos, lejos,
      confianza: d.evidencia === "sin datos" ? "baja" : d.evidencia, n: m.n,
      explicacion: `Predicción del modelo: apunta a ${fuente}. Tu molino (${m.n} shots): ${c(Math.abs(m.b), 1)} s por número; margen ± ${c(mt, 1)} s para este café.` });
    if (exp) exp = Object.assign(redondeoReceta(exp), { palanca: exp.palanca, tipo: exp.tipo,
      de: exp.de === null ? null : round(exp.de, 2), a: exp.a === null ? null : round(exp.a, 2) });
    return [est, exp, siguienteShot(m, ctx, rec, delCafe[delCafe.length - 1])];
  }
  /* v1.17 · = siguiente_shot() de recomendador.py (cálculo en modelo-calc.js: ModeloCalc.aprender) */
  function siguienteShot(m, ctx, rec, u) {
    const ultimo = { molienda: +u.molienda, dosis: +u.dosis, corteG: u.corte_manual ? +u.peso : null };
    const x = ModeloCalc.aprender(m, ctx, ultimo, null, rec);
    if (!x) return null;
    const pal = x.palanca;
    const de = { molienda: ultimo.molienda, dosis: ultimo.dosis, corte: ultimo.corteG }[pal];
    const a = { molienda: x.molienda, dosis: x.dosis, corte: x.corte_g }[pal];
    const seg = ModeloCalc.evaluar(m, ctx, rec.molienda, rec.dosis, rec.corte ? rec.peso : null);
    return Object.assign(redondeoReceta(x), { palanca: pal, de: de === null || de === undefined ? null : round(de, 2),
      a: a === null || a === undefined ? null : round(a, 2), sd_t: round(x.sd_t, 1), gusto_segura: round(seg.gusto, 1),
      ventaja: round(x.gusto - seg.gusto, 2), igual_que_prediccion: pal === "segura" });
  }

  /* =========================== 7. rutas /api =========================== */
  function aShot(body) {
    const errs = [];
    // Como ShotIn: molienda, dosis, tiempo y peso obligatorios; primeras_gotas y molienda_anterior opcionales
    for (const c of MEDIDAS) {
      const opcional = c === "primeras_gotas" || c === "molienda_anterior";
      if (opcional && (body[c] === undefined || body[c] === null)) continue;
      if (typeof body[c] !== "number" || !Number.isFinite(body[c])) errs.push(`${c}: debe ser un número`);
    }
    for (const [c, mn, mx] of [["intensidad", 0, 3], ["cuerpo", -2, 2], ["gusto", 0, 5], ...ESCALAS.map(e => [e, 0, 5])])
      if (body[c] !== undefined && !(Number.isInteger(body[c]) && body[c] >= mn && body[c] <= mx)) errs.push(`${c}: fuera de rango (${mn}-${mx})`);
    if (errs.length) throw new ApiError(422, errs);
    const vistas = [];
    for (let n of body.notas_cata || []) { n = String(n).trim(); if (n && !vistas.includes(n)) vistas.push(n); }
    const s = nuevoShot({
      cafe: body.cafe ?? "Sin nombre", origen: body.origen ?? "", tueste: body.tueste ?? "Medio", perfil: body.perfil ?? "Equilibrado",
      molienda: body.molienda, dosis: body.dosis, tiempo: body.tiempo, peso: body.peso, defecto: body.defecto ?? "Ninguno",
      intensidad: body.intensidad ?? 0, cuerpo: body.cuerpo ?? 0, gusto: body.gusto ?? 3, notas_cata: vistas.join(SEP_NOTAS),
      plano: !!body.plano, canalizacion: !!body.canalizacion, notas_esperadas: body.notas_esperadas ?? "", notas: body.notas ?? "",
      fecha: ahora(), fecha_tueste: String(body.fecha_tueste ?? "").trim(),
      corte_manual: config.MODO_MAQUINA === "volumetrico" && !!body.corte_manual,
      primeras_gotas: body.primeras_gotas??0, flujo:body.flujo||"normal", color_final:body.color_final||"marron",
      grumos:body.grumos||"algunos",transicion:!!body.transicion,purgado:!!body.purgado,
      molienda_anterior:body.molienda_anterior??0,
      // v1.14
      uid: String(body.uid ?? ""), proceso: String(body.proceso ?? ""), variedad: String(body.variedad ?? ""),
      acidez: body.acidez ?? 0, dulzor: body.dulzor ?? 0, amargor: body.amargor ?? 0, claridad: body.claridad ?? 0, balance: body.balance ?? 0,
      rec_molienda: +body.rec_molienda || 0, rec_dosis: +body.rec_dosis || 0, rec_corte: !!body.rec_corte, rec_origen: String(body.rec_origen ?? ""),
    });
    s.cafe = nombreCanonico(s.cafe) || "Sin nombre";
    const prev=deCafe(s.cafe);
    if(prev.length&&s.molienda!==prev[prev.length-1].molienda){s.molienda_anterior=prev[prev.length-1].molienda;
      if(!s.purgado)s.transicion=true;}
    if(s.purgado)s.transicion=false;
    if (s.canalizacion) s.plano = false;   // «Agrio y áspero a la vez» es un defecto propio
    normalizarIntensidad(s);               // sin defecto -> 0; con defecto -> 1..3
    // v1.14 (= _a_shot de backend/app.py)
    s.proceso = config.PROCESOS.includes(s.proceso.trim()) ? s.proceso.trim() : "";
    s.variedad = s.variedad.split(/\s+/).filter(Boolean).join(" ").slice(0, 60);
    s.uid = [...s.uid].filter(ch => /[\p{L}\p{N}-]/u.test(ch)).join("").slice(0, 40);
    if (!s.rec_dosis || s.rec_dosis <= 0) Object.assign(s, { rec_molienda: 0, rec_dosis: 0, rec_corte: false, rec_origen: "" });
    s.rec_origen = s.rec_origen.trim().slice(0, 20);
    s.receta_seguida = ModeloCalc.recetaSeguida(s);
    const e = validar(s);
    if (e.length) throw new ApiError(422, e);
    return s;
  }
  function shotDict(s, i) {
    const d = { ...s, ratio: round(ratio(s), 2), caudal: round(caudal(s), 2), dias_tueste: diasDesdeTueste(s),
      notas_cata_lista: notasLista(s), logrado: logrado(s),
      molienda_efectiva:round(moliendaEfectiva(s),2),flujo_nivel:evaluarFlujo(s).nivel,
      tipo_defecto: tipoDefecto(s), cuerpo_aceptable: cuerpoAceptable(s.cuerpo), limpio: esLimpio(s) };
    if (i !== undefined) d.id = i;
    return d;
  }
  function analisis(s) {
    const cal = calibrar(deCafe(s.cafe));
    const k = cal && cal.retencion ? cal.retencion : config.RETENCION_G_POR_G;
    const agua = s.corte_manual ? estimarAgua(cargar(), k) : null;
    const rec = diagnosticar(s, cal ? cal.s_por_paso : null, cal ? cal.retencion : null, cal ? cal.s_por_gramo : null, agua, deCafe(s.cafe), cargar());
    return { flujo:evaluarFlujo(s),shot: shotDict(s), objetivos: objetivos(s.tueste, s.perfil), diana: diana(s.cafe, s.tueste, s.perfil), recomendacion: rec, calibrado: !!(cal && cal.s_por_paso) };
  }
  /* Diana evolutiva (v1.10) de un café y «Hoy busco», como _diana() de backend/app.py */
  function diana(cafe, tueste, perfil) {
    const teo = objetivos(tueste, perfil), d = cafe ? dianaPara(cargar(), cafe, teo, perfil) : dianaPara([], "", teo, perfil);   // v1.15
    // Redondeada a 4 decimales para la respuesta, como a_dict() de core/diana.py
    const r4 = e => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, typeof v === "number" && !Number.isInteger(v) ? round(v, 4) : v]));
    return { ...d, teorica: r4(d.teorica), actual: r4(d.actual), partida: r4(d.partida), previa: d.previa ? r4(d.previa) : null, fantasmas: d.fantasmas.map(r4), estela: d.estela.map(r4),
      opacidades: config.DIANA.OPACIDADES.slice(0, d.fantasmas.length), objetivo_medida: DianaCalc.objetivoEfectivo(teo, d) };
  }

  /* Suma como sum() de Python 3.12 (compensada): evita que 2,075 salga 2,0749999 y redondee distinto */
  function sumaPy(xs) {
    let s = 0, c = 0;
    for (const x of xs) { const t = s + x; c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s; s = t; }
    return s + c;
  }
  /* Distancia al objetivo teórico de un shot: hipotenusa de los errores normalizados (0 = centro) */
  function distanciaTotal(s) {
    const d = distancias(s, objetivos(s.tueste, s.perfil));
    return round(Math.hypot(d.ratio, d.tiempo), 2);
  }
  /* Historial › vista de un shot (v1.9), como detalle_shot() de backend/app.py */
  function detalleShot(indice) {
    const shots = cargar();
    if (!(0 <= indice && indice < shots.length)) throw new ApiError(404, "Shot no encontrado");
    const s = shots[indice];
    // La valoración se recalcula con los shots ANTERIORES de ese café (como al guardarlo)
    const previos = shots.slice(0, indice).filter(x => x.cafe === s.cafe);
    const cal = calibrar(previos);
    const k = cal && cal.retencion ? cal.retencion : config.RETENCION_G_POR_G;
    const agua = s.corte_manual ? estimarAgua(shots.slice(0, indice), k) : null;
    const rec = diagnosticar(s, cal ? cal.s_por_paso : null, cal ? cal.retencion : null, cal ? cal.s_por_gramo : null, agua, previos, shots.slice(0, indice));
    const mios = shots.map((x, i) => [i, x]).filter(([, x]) => x.cafe === s.cafe);
    const puntos = mios.map(([i, x]) => ({ id: i, tiempo: x.tiempo, ratio: round(ratio(x), 2), gusto: x.gusto,
      distancia: distanciaTotal(x), limpio: esLimpio(x), actual: i === indice }));
    const dist = distanciaTotal(s), suma = f => sumaPy(puntos.map(p => p[f]));
    return {
      shot: shotDict(s, indice),
      numero: mios.findIndex(([i]) => i === indice) + 1,
      objetivos: objetivos(s.tueste, s.perfil),
      recomendacion: rec,
      distancia: dist,
      comparacion: {
        n: mios.length, puntos,
        gusto_medio: round(suma("gusto") / puntos.length, 1),
        distancia_media: round(suma("distancia") / puntos.length, 2),
        rank_gusto: 1 + puntos.filter(p => p.gusto > s.gusto).length,
        rank_distancia: 1 + puntos.filter(p => p.distancia < dist).length,
        n_todos: shots.length,
        rank_gusto_todos: 1 + shots.filter(x => x.gusto > s.gusto).length,
      },
    };
  }

  function rutas(metodo, ruta, q, body) {
    if (metodo === "GET" && ruta === "/api/meta") return {
      app: config.APP_NAME, version: config.VERSION, tuestes: Object.keys(config.TUESTES), perfiles: config.PERFILES,
      tuestes_rangos: config.TUESTES,
      notas: config.NOTAS, defectos: config.DEFECTOS, dosis_cesta: [...config.DOSIS_CESTA],
      numero_alto_es_grueso: config.NUMERO_ALTO_ES_GRUESO, paso_molienda: config.PASO_MOLIENDA, modo_maquina: config.MODO_MAQUINA,
      puedo_cortar: config.PUEDO_CORTAR, primeras_gotas_defecto: config.PRIMERAS_GOTAS_DEFECTO_S,
      primeras_gotas_min: config.PRIMERAS_GOTAS_MIN, primeras_gotas_max: config.PRIMERAS_GOTAS_MAX,
      dosis_preferida: [...config.DOSIS_PREFERIDA], dosis_habitual: config.DOSIS_HABITUAL,
      priorizar_ahorro: config.PRIORIZAR_AHORRO, preferir_mantener_molienda: config.PREFERIR_MANTENER_MOLIENDA,
      cafe_fresco_dias: config.CAFE_FRESCO_DIAS, cafe_pasado_dias: config.CAFE_PASADO_DIAS,
      procesos: config.PROCESOS, variedades: config.VARIEDADES_SUGERIDAS, escalas_sabor: config.ESCALAS_SABOR,   // v1.14
    };
    if (metodo === "GET" && ruta === "/api/receta_recomendada") {
      const c = q.get("cafe");
      const cafe = c && c.trim() ? nombreCanonico(c) : null;
      const todos = cargar(), r = recetaRecomendada(todos, q.get("perfil") ?? "Equilibrado", cafe, q.get("fecha_tueste") || "");
      r.panel = cafe ? panelRecetas(todos, r.perfil, cafe) : null;   // v1.12
      return r;
    }
    const mDet = ruta.match(/^\/api\/shots\/(-?\d+)\/detalle$/);
    if (metodo === "GET" && mDet) return detalleShot(Number(mDet[1]));
    if (metodo === "GET" && ruta === "/api/diana") {
      const t = q.get("tueste") || "Medio", p = q.get("perfil") || "Equilibrado";
      if (!(t in config.TUESTES) || !(p in config.PERFILES)) throw new ApiError(422, "Tueste o perfil desconocido");
      return diana(nombreCanonico(q.get("cafe") || ""), t, p);
    }
    if (metodo === "GET" && ruta === "/api/objetivos") {
      const t = q.get("tueste") || "Medio", p = q.get("perfil") || "Equilibrado";
      if (!(t in config.TUESTES) || !(p in config.PERFILES)) throw new ApiError(422, "Tueste o perfil desconocido");
      return objetivos(t, p);
    }
    if (metodo === "POST" && ruta === "/api/analizar") return analisis(aShot(body));
    if (metodo === "POST" && ruta === "/api/shots") {
      const s = aShot(body), r = analisis(s), todos = cargar();
      // v1.14: uid único y la predicción que había ANTES de este shot (solo con los anteriores)
      if (!s.uid || todos.some(x => x.uid === s.uid)) s.uid = ModeloCalc.nuevoUid();
      Object.assign(s, ModeloCalc.prediccionPrevia(todos, s, config.NUMERO_ALTO_ES_GRUESO));
      todos.push(s); guardarTodos(todos);
      r.shot = shotDict(s);
      return r;
    }
    if (metodo === "GET" && ruta === "/api/shots") {
      let cafe = q.get("cafe");
      if (cafe !== null) cafe = nombreCanonico(cafe);
      const todos = cargar(), dup = ModeloCalc.posiblesDuplicados(todos);   // v1.14
      return todos.map((s, i) => [s, i]).filter(([s]) => cafe === null || s.cafe === cafe)
        .map(([s, i]) => Object.assign(shotDict(s, i), { duplicado_de: i in dup ? dup[i] : null }));
    }
    const mDel = ruta.match(/^\/api\/shots\/(\d+)$/);
    if (metodo === "DELETE" && mDel) {
      const i = Number(mDel[1]), todos = cargar();
      if (i >= todos.length) throw new ApiError(404, "Shot no encontrado");
      todos.splice(i, 1); guardarTodos(todos);
      return { ok: true };
    }
    if (metodo === "GET" && ruta === "/api/cafes") return nombresCafes().map(n => {
      const ss = deCafe(n), u = ss[ss.length - 1];
      return { nombre: n, n: ss.length, origen: u.origen, tueste: u.tueste, perfil: u.perfil, notas_esperadas: u.notas_esperadas,
        fecha_tueste: u.fecha_tueste,
        // v1.14: el último que apuntaste para ese café
        proceso: (ss.slice().reverse().find(x => x.proceso) || {}).proceso || "",
        variedad: (ss.slice().reverse().find(x => x.variedad) || {}).variedad || "",
        ultimo: shotDict(u) };
    });
    if (metodo === "GET" && ruta === "/api/calibracion") {
      const cafe = nombreCanonico(q.get("cafe") || ""), ss = deCafe(cafe), m = mejorReceta(ss);
      return { cafe, n: ss.length, minimo: config.MIN_SHOTS_CALIBRACION, calibracion: calibrar(ss), mejor: m ? shotDict(m) : null,
        puntos: ss.map(s => ({ molienda: s.molienda, tiempo: s.tiempo, dosis: s.dosis, canalizacion: s.canalizacion, corte_manual: s.corte_manual })) };
    }
    if (metodo === "GET" && ruta === "/api/buscar") {
      let cafe = q.get("cafe") || null;
      if (cafe) cafe = nombreCanonico(cafe);
      const todos = cargar(), obj = q.get("objetivo") || "", t = q.get("tueste") || null;
      const r = buscar(todos, obj, cafe, t);
      r.panel = panelRecetas(todos, obj, cafe, t);   // v1.12
      return r;
    }
    if (metodo === "GET" && ruta === "/api/ajustes")
      return { equipo: ajustesActuales(), version: config.VERSION, version_instalada: config.VERSION, supervisado: false, backups: [] };
    if (metodo === "PUT" && ruta === "/api/ajustes") {
      try {
        const v = validarAjustes(body); aplicarAjustes(v);
        localStorage.setItem(CLAVE_AJUSTES, JSON.stringify(v));
        return { equipo: v };
      } catch (e) { throw new ApiError(422, e.message); }
    }
    if (metodo === "POST" && ruta === "/api/latido") return { ok: true };
    throw new ApiError(400, { mensaje: "Esta función solo está en la versión de PC.", detalle: "" });
  }

  /* Intercepta fetch("/api/...") y lo responde aquí; lo demás va a la red normal */
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (entrada, opciones = {}) => {
    const url = new URL(typeof entrada === "string" ? entrada : entrada.url, location.href);
    if (!url.pathname.includes("/api/")) return fetchOriginal(entrada, opciones);
    const ruta = url.pathname.slice(url.pathname.indexOf("/api/"));
    const metodo = (opciones.method || "GET").toUpperCase();
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
    try {
      let body = null;
      if (typeof opciones.body === "string") body = JSON.parse(opciones.body);
      return json(rutas(metodo, ruta, url.searchParams, body));
    } catch (e) {
      if (e instanceof ApiError) return json({ detail: e.detail }, e.status);
      console.error(e);
      return json({ detail: "Error interno: " + e.message }, 500);
    }
  };

  /* Para la tarjeta «Mis datos» (movil.js) */
  window.EspressoLabDatos = {
    exportarCSV: () => aCSV(cargar()),
    contar: () => cargar().length,
    importarCSV(texto, modo) {
      const nuevos = leerCSV(texto);
      if (modo === "reemplazar") { guardarTodos(nuevos); return { anadidos: nuevos.length, repetidos: 0, total: nuevos.length }; }
      const todos = cargar(), vistos = new Set(todos.map(huella)), uids = new Set(todos.map(s => s.uid));
      let anadidos = 0, repetidos = 0;
      for (const s of nuevos) {
        if (vistos.has(huella(s)) || uids.has(s.uid)) repetidos++;
        else { todos.push(s); vistos.add(huella(s)); uids.add(s.uid); anadidos++; }
      }
      guardarTodos(todos);
      return { anadidos, repetidos, total: todos.length };
    },
  };
  /* Para las pruebas automáticas (node) */
  window.EspressoLabCore = { diana, diagnosticar, calibrar, estimarAgua, buscar, objetivos, desdeFila, nuevoShot, aCSV, leerCSV, config, evaluarFlujo, moliendaEfectiva, elegirAjuste, moliendaValidada,
    validar, tipoDefecto, hayDefecto, cuerpoAceptable, esLimpio, normalizarIntensidad, recetaRecomendada, mejorReceta, panelRecetas, rutas,
    sha1, uidEstable, asignarUids, cargar };
})();
