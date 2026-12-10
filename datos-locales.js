/* =========================================================================
   Espresso Lab móvil — «servidor» dentro del teléfono
   -------------------------------------------------------------------------
   La versión de PC tiene un servidor en Python (core/ + backend/app.py).
   En el móvil no hay servidor: este archivo hace lo mismo en JavaScript y
   guarda los datos en el propio teléfono (localStorage).

   Cómo funciona: intercepta las llamadas fetch("/api/...") que hace app.js
   (la misma interfaz que en el PC) y las responde aquí. Por eso app.js,
   index.html y styles.css son prácticamente los del PC.

   Secciones (equivalen a los archivos de Python):
     1. config.py       valores por defecto y «Mi equipo»
     2. models.py       el shot, migración de datos antiguos
     3. storage.py      guardar / leer, nombres de café, CSV
     4. rules.py        diagnóstico y recomendación
     5. calibration.py  aprendizaje del molino
     6. recomendador.py pestaña «¿Qué buscas?»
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
  const plus = x => (x >= 0 ? "+" : "") + (Number.isInteger(x) ? x.toFixed(1) : String(x)); // f"{x:+}"
  const media = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
  const pyStr = v => typeof v === "boolean" ? (v ? "True" : "False")
    : typeof v === "number" ? (Number.isInteger(v) ? v.toFixed(1) : String(v)) : String(v ?? "");
  class ApiError extends Error { constructor(status, detail) { super("api"); this.status = status; this.detail = detail; } }

  /* =========================== 1. config =========================== */
  const config = {
    APP_NAME: "Espresso Lab",
    VERSION: "1.5.1-movil",
    NUMERO_ALTO_ES_GRUESO: true,
    PASO_MOLIENDA: 1,
    MAX_PASOS_POR_CAMBIO: 4,
    MODO_MAQUINA: "volumetrico",
    RETENCION_G_POR_G: 1.5,
    PASO_DOSIS: 0.5,
    MAX_CAMBIO_DOSIS_G: 1.0,
    SEGUNDOS_POR_GRAMO_DOSIS: 2,
    DOSIS_CESTA: [16, 22],
    CAFE_FRESCO_DIAS: 4,
    CAFE_PASADO_DIAS: 35,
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
  };
  const CLAVE_SHOTS = "espressoLab.shots", CLAVE_AJUSTES = "espressoLab.ajustes";

  const ajustesActuales = () => ({
    modo_maquina: config.MODO_MAQUINA, numero_alto_es_grueso: config.NUMERO_ALTO_ES_GRUESO,
    paso_molienda: config.PASO_MOLIENDA, dosis_cesta: [...config.DOSIS_CESTA],
  });
  function validarAjustes(datos) {
    const base = { ...ajustesActuales() };
    for (const k of Object.keys(base)) if (datos && k in datos) base[k] = datos[k];
    if (!["volumetrico", "manual"].includes(base.modo_maquina)) throw new Error("Modo de máquina no válido.");
    if (typeof base.numero_alto_es_grueso !== "boolean") throw new Error("Dirección del molino no válida.");
    const paso = Number(base.paso_molienda), dMin = Number(base.dosis_cesta?.[0]), dMax = Number(base.dosis_cesta?.[1]);
    if (![paso, dMin, dMax].every(Number.isFinite)) throw new Error("Paso de molienda y dosis de la cesta deben ser números.");
    if (paso < 0.1 || paso > 5) throw new Error("El paso de molienda debe estar entre 0,1 y 5.");
    const [lo, hi] = config.LIMITES.dosis;
    if (!(lo <= dMin && dMin < dMax && dMax <= hi)) throw new Error(`La dosis de la cesta debe cumplir ${lo} ≤ mínimo < máximo ≤ ${hi} g.`);
    return { modo_maquina: base.modo_maquina, numero_alto_es_grueso: base.numero_alto_es_grueso, paso_molienda: paso, dosis_cesta: [dMin, dMax] };
  }
  function aplicarAjustes(v) {
    config.MODO_MAQUINA = v.modo_maquina; config.NUMERO_ALTO_ES_GRUESO = v.numero_alto_es_grueso;
    config.PASO_MOLIENDA = v.paso_molienda; config.DOSIS_CESTA = [...v.dosis_cesta];
  }
  try { const a = JSON.parse(localStorage.getItem(CLAVE_AJUSTES) || "null"); if (a) aplicarAjustes(validarAjustes(a)); } catch { /* por defecto */ }

  /* =========================== 2. models =========================== */
  const CAMPOS = ["cafe", "origen", "tueste", "perfil", "molienda", "dosis", "tiempo", "peso", "defecto", "intensidad",
    "cuerpo", "gusto", "notas_cata", "plano", "canalizacion", "notas_esperadas", "notas", "fecha", "fecha_tueste"];
  const FLOATS = ["molienda", "dosis", "tiempo", "peso"], INTS = { intensidad: 1, cuerpo: 0, gusto: 3 };
  const BOOLS = ["plano", "canalizacion"];
  const SEP_NOTAS = " | ";

  function nuevoShot(d) {
    return {
      cafe: d.cafe ?? "", origen: d.origen ?? "", tueste: d.tueste, perfil: d.perfil,
      molienda: d.molienda, dosis: d.dosis, tiempo: d.tiempo, peso: d.peso,
      defecto: d.defecto ?? "Ninguno", intensidad: d.intensidad ?? 1, cuerpo: d.cuerpo ?? 0, gusto: d.gusto ?? 3,
      notas_cata: d.notas_cata ?? "", plano: !!d.plano, canalizacion: !!d.canalizacion,
      notas_esperadas: d.notas_esperadas ?? "", notas: d.notas ?? "", fecha: d.fecha ?? "", fecha_tueste: d.fecha_tueste ?? "",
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

  /* Convierte una fila (de CSV o de versiones antiguas) en shot, igual que Shot.from_row */
  function desdeFila(row) {
    row = { ...row };
    if ("balance" in row && !row.defecto) {
      const b = Math.trunc(parseFloat(row.balance || 0));
      row.defecto = b < 0 ? "Agrio" : b > 0 ? "Áspero / astringente" : "Ninguno";
      row.intensidad = Math.abs(b) >= 2 ? "3" : "1";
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
    return nuevoShot(d);
  }

  /* =========================== 3. storage =========================== */
  function cargar() {
    try { return (JSON.parse(localStorage.getItem(CLAVE_SHOTS) || "[]")).map(desdeFila); } catch { return []; }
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
    const q = v => { const s = pyStr(v); return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return "\uFEFF" + [CAMPOS.join(";"), ...shots.map(s => CAMPOS.map(c => q(s[c])).join(";"))].join("\r\n") + "\r\n";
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
    return filas.slice(1).map(f => desdeFila(Object.fromEntries(cab.map((h, i) => [h, f[i] ?? ""]))));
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
    if (!(s.intensidad in config.SEGUNDOS_POR_INTENSIDAD)) e.push(`Intensidad ${s.intensidad} fuera de rango (1-3)`);
    if (!config.DEFECTOS.includes(s.defecto)) e.push(`Defecto desconocido: ${s.defecto}`);
    if (s.fecha_tueste) {
      const d = diasDesdeTueste(s);
      if (d === null) e.push(`Fecha de tueste no válida: ${s.fecha_tueste}`);
      else if (d < 0) e.push("La fecha de tueste es posterior a la del shot");
      else if (d > 365) e.push("La fecha de tueste tiene más de un año: revísala");
    }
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

  function diagnosticar(shot, sPorPaso = null, retencion = null, sPorGramo = null) {
    const obj = objetivos(shot.tueste, shot.perfil), dist = distancias(shot, obj);
    const eR = dist.ratio, eT = dist.tiempo;
    const mol = shot.molienda, dosis = shot.dosis, peso = shot.peso, tiempo = shot.tiempo, r = ratio(shot);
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
    const vol = config.MODO_MAQUINA === "volumetrico";
    const k = retencion ? retencion : config.RETENCION_G_POR_G;
    const segG = sPorGramo && sPorGramo > 0 ? sPorGramo : config.SEGUNDOS_POR_GRAMO_DOSIS;
    const agua = peso + k * dosis;
    const pesoPrevisto = d => vol ? agua - k * d : d * r;
    const redDosis = x => round(x / config.PASO_DOSIS) * config.PASO_DOSIS;
    const receta = (m = mol, d = dosis, p = peso, t = tiempo) => ({ molienda: round(m, 2), dosis: round(d, 1), peso: round(p, 1), tiempo_objetivo: round(t) });
    const rec = (diagnostico, accion, motivo, siguiente) => ({ diagnostico, accion, motivo, siguiente, distancias: dist, avisos });

    const cambiarDosisParaRatio = (nuevoRatio, diag, motivo) => {
      const ideal = agua / (nuevoRatio + k);
      const cambio = Math.max(-config.MAX_CAMBIO_DOSIS_G, Math.min(config.MAX_CAMBIO_DOSIS_G, ideal - dosis));
      let nueva = redDosis(dosis + cambio);
      if (nueva === dosis) nueva = dosis + (ideal > dosis ? config.PASO_DOSIS : -config.PASO_DOSIS);
      if (dMin <= dosis && dosis <= dMax) nueva = Math.min(Math.max(nueva, dMin), dMax);
      if (nueva === dosis) {
        const sentido = nuevoRatio > r ? "más" : "menos";
        return rec(diag + " (dosis en el límite)",
          `La dosis ya está en el límite de la cesta. Para sacar ${sentido} líquido, reprograma el volumen del botón de doble en tu Sage.`,
          "Con la máquina en automático, el ratio solo se mueve con la dosis o con el volumen programado.", receta());
      }
      const pN = pesoPrevisto(nueva), tN = tiempo + segG * (nueva - dosis);
      const verbo = nueva < dosis ? "Baja" : "Sube";
      const efecto = nueva < dosis ? "menos café → sale algo más de líquido y el ratio sube" : "más café → sale algo menos de líquido y el ratio baja";
      return rec(diag, `${verbo} la dosis: ${g(dosis)} g → ${g(nueva)} g (misma molienda).`,
        `${motivo} Tu máquina para sola: ${efecto} (≈ ${round(pN).toFixed(0)} g).`, receta(mol, nueva, pN, tN));
    };
    const cambiarPeso = (nuevoRatio, diag, motivo) => {
      if (vol) return cambiarDosisParaRatio(nuevoRatio, diag, motivo);
      const nuevo = round(dosis * nuevoRatio, 1);
      const verbo = nuevo > peso ? "Alarga" : "Acorta";
      return rec(diag, `${verbo} el shot: ${g(peso)} g → ${g(nuevo)} g (misma molienda y dosis).`, motivo, receta(mol, dosis, nuevo, tiempo * nuevo / peso));
    };
    const cambiarMolienda = (dir, diag, motivo) => {
      const seg = config.SEGUNDOS_POR_INTENSIDAD[shot.intensidad] ?? 3;
      const delta = cambioMolienda(dir, seg, sPorPaso);
      const tN = dir === "fino" ? tiempo + seg : tiempo - seg;
      return rec(diag, `Molienda ${dir === "fino" ? "más fina" : "más gruesa"}: ${g(mol)} → ${g(mol + delta)}.`, motivo, receta(mol + delta, dosis, peso, tN));
    };

    if (shot.canalizacion)
      return rec("Extracción desigual (canalización)", "Mantén la receta y mejora la preparación: distribución (WDT), tamper nivelado, cesta limpia y seca.",
        "Agrio y áspero a la vez: el agua pasa por caminos preferentes.", receta());
    if (shot.defecto === "Agrio") {
      if (eR < -config.CERCA && Math.abs(eR) >= Math.abs(eT))
        return cambiarPeso(pasoRatio(r, obj.ratio_obj), "Subextraído: el ratio es lo que más se aleja", `Ratio ${dist.estado_ratio} (${plus(eR)}): hay que subirlo.`);
      if (eT >= config.CERCA)
        return cambiarPeso(r + config.AJUSTE_RATIO, "Subextraído con tiempo ya largo", "Moler más fino alargaría aún más el tiempo; mejor subir el ratio.");
      return cambiarMolienda("fino", "Subextraído (agrio)", "Más fino = más contacto con el agua = más extracción.");
    }
    if (shot.defecto === "Áspero / astringente") {
      if (eR > config.CERCA && Math.abs(eR) >= Math.abs(eT))
        return cambiarPeso(pasoRatio(r, obj.ratio_obj), "Sobreextraído: el ratio es lo que más se aleja", `Ratio ${dist.estado_ratio} (${plus(eR)}): hay que bajarlo.`);
      if (eT <= -config.CERCA)
        return cambiarPeso(r - config.AJUSTE_RATIO, "Sobreextraído con tiempo ya corto", "Moler más grueso acortaría aún más; mejor bajar el ratio.");
      return cambiarMolienda("grueso", "Sobreextraído (áspero)", "Más grueso = el agua pasa más rápido = menos aspereza.");
    }
    const ok = logrado(shot), buscado = shot.perfil.toLowerCase();
    const otras = notasLista(shot).filter(n => n !== shot.perfil).map(n => n.toLowerCase());
    if (shot.gusto >= 4 && ok && shot.cuerpo >= 0 && !shot.plano) {
      const fuera = ["ratio", "tiempo"].filter(x => dist["estado_" + x] !== "en rango");
      const extra = fuera.length ? ` Está fuera del rango típico (${fuera.join(", ")}), pero el sabor manda.` : "";
      const seNota = shot.perfil !== "Equilibrado" ? ` y se nota ${buscado}` : "";
      return rec("Shot conseguido", "Mantén esta receta.", `Sin defectos, te ha gustado${seNota}.` + extra, receta());
    }
    if (shot.cuerpo <= -1) {
      if (eR > 0) return cambiarPeso(pasoRatio(r, obj.ratio_min), "Poco cuerpo (ratio alto)", "Menos agua por gramo de café = bebida más concentrada.");
      const nueva = dosis + config.AJUSTE_DOSIS_G;
      return rec("Poco cuerpo", `Sube la dosis: ${g(dosis)} g → ${g(nueva)} g${vol ? "" : " manteniendo el ratio"}.`,
        "Más café = más sólidos disueltos y más textura.", receta(mol, nueva, pesoPrevisto(nueva), tiempo + segG * config.AJUSTE_DOSIS_G));
    }
    if (shot.plano) {
      if (shot.cuerpo >= 1 || eR < -config.CERCA)
        return cambiarPeso(r + config.AJUSTE_RATIO, "Denso pero apagado", "Un ratio muy corto concentra pero tapa las notas aromáticas.");
      const accion = dias !== null && dias > config.CAFE_PASADO_DIAS
        ? `El café tiene ${dias} días: probablemente sea eso. Si quieres probar algo, molienda un paso más gruesa.`
        : dias !== null ? `El café es reciente (${dias} días): prueba molienda un paso más gruesa.`
          : "Revisa la fecha de tueste; si es fresco, prueba molienda un paso más gruesa.";
      return rec("Plano (sin defectos)", accion, "Café con más de 4-5 semanas o extracción alta apagan los matices.", receta(mol + cambioMolienda("grueso", 3, sPorPaso)));
    }
    const sesgo = config.PERFILES[shot.perfil] ?? 0;
    if (sesgo !== 0) {
      let diag, base;
      if (!ok && otras.length) { diag = `Sale ${otras.join(", ")}, no ${buscado}`; base = `Notaste ${otras.join(", ")} y buscabas ${buscado}. Es una nota del café, no un defecto.`; }
      else if (!ok) { diag = `No se nota ${buscado}`; base = `No notaste ${buscado}.`; }
      else { diag = `Se nota ${buscado}, pero puede ir a más`; base = `Se nota ${buscado}, pero no te ha convencido del todo.`; }
      if (sesgo > 0) return cambiarPeso(r + config.AJUSTE_RATIO, diag, base + " Un ratio más largo abre acidez y fruta.");
      return cambiarPeso(r - config.AJUSTE_RATIO, diag, base + " Un ratio más corto concentra dulzor y notas de cacao.");
    }
    if (Math.abs(eR) > config.CERCA)
      return cambiarPeso(pasoRatio(r, obj.ratio_obj), "Sin defectos, ratio alejado", "Acercar el ratio al objetivo suele dar más equilibrio.");
    const nueva = dosis + config.AJUSTE_DOSIS_G;
    return rec("Sin defectos, poco expresivo", `Sube la dosis: ${g(dosis)} g → ${g(nueva)} g.`, "Más dosis suele dar más intensidad.",
      receta(mol, nueva, pesoPrevisto(nueva), tiempo + segG * config.AJUSTE_DOSIS_G));
  }

  /* =========================== 5. calibration =========================== */
  function ajuste(gs, ds, ys) {
    const mg = media(gs), md = media(ds), my = media(ys);
    const gc = gs.map(x => x - mg), dc = ds.map(x => x - md), yc = ys.map(x => x - my);
    const sum = (a, b) => a.reduce((t, x, i) => t + x * b[i], 0);
    const sgg = sum(gc, gc), sdd = sum(dc, dc), sgd = sum(gc, dc), sgy = sum(gc, yc), sdy = sum(dc, yc);
    if (sgg === 0 && sdd === 0) return null;
    const det = sgg * sdd - sgd ** 2;
    let b, c;
    if (sgg > 1e-9 && sdd > 1e-9 && Math.abs(det) > 1e-9) { b = (sgy * sdd - sdy * sgd) / det; c = (sdy * sgg - sgy * sgd) / det; }
    else if (sgg > 1e-9) { b = sgy / sgg; c = 0; }
    else { b = 0; c = sdy / sdd; }
    const a = my - b * mg - c * md;
    const ssRes = ys.reduce((t, y, i) => t + (y - (a + b * gs[i] + c * ds[i])) ** 2, 0), ssTot = sum(yc, yc);
    return [a, b, c, ssTot ? 1 - ssRes / ssTot : 0];
  }
  function calibrar(shots) {
    shots = shots.filter(s => !s.canalizacion);
    if (shots.length < config.MIN_SHOTS_CALIBRACION) return null;
    const gs = shots.map(s => s.molienda), ds = shots.map(s => s.dosis);
    if (new Set(gs).size < 2) return null;
    const [a, b, c, r2] = ajuste(gs, ds, shots.map(s => s.tiempo));
    const sPorPaso = (config.NUMERO_ALTO_ES_GRUESO ? -b : b) * config.PASO_MOLIENDA;
    let retencion = null;
    if (new Set(ds).size >= 2) {
      const [, , cp, r2p] = ajuste(gs, ds, shots.map(s => s.peso));
      if (-cp >= 0.3 && -cp <= 4 && r2p >= 0.3) retencion = round(-cp, 2);
    }
    return { n: shots.length, s_por_paso: sPorPaso > 0 ? round(sPorPaso, 2) : null, s_por_gramo: round(c, 2), r2: round(r2, 2), retencion, a, b, c, dosis_media: media(ds) };
  }
  function mejorReceta(shots) {
    const buenos = shots.filter(s => s.defecto === "Ninguno" && !s.canalizacion);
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
    const limpios = base.filter(s => s.defecto === "Ninguno" && !s.canalizacion);
    const logra = s => objetivo === "Equilibrado" || notasLista(s).includes(objetivo);
    const grupos = new Map();
    limpios.forEach((s, i) => {
      if (logra(s) && s.gusto >= config.GUSTO_MINIMO_RECETA) {
        const k = JSON.stringify([s.cafe, s.molienda, s.dosis]);
        if (!grupos.has(k)) grupos.set(k, []);
        grupos.get(k).push([i, s]);
      }
    });
    const recetas = [...grupos.values()].map(lista => {
      const ss = lista.map(x => x[1]), gustos = ss.map(s => s.gusto), n = ss.length;
      return {
        cafe: ss[0].cafe, molienda: ss[0].molienda, dosis: ss[0].dosis, n,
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
    const est = { cafe, molienda: null, dosis: null, peso_esperado: null, ratio_obj: obj.ratio_obj, t_obj: obj.t_obj, explicacion: "" };
    if (!base.length) {
      est.explicacion = `Para ${objetivo.toLowerCase()}, apunta a un ratio de 1:${obj.ratio_obj} en unos ${obj.t_obj} s. Elige un café con shots guardados para tener molienda y dosis concretas.`;
      return est;
    }
    const u = base[base.length - 1], cal = calibrar(base);
    const k = cal && cal.retencion ? cal.retencion : config.RETENCION_G_POR_G;
    const [dMin, dMax] = config.DOSIS_CESTA;
    let d, peso;
    if (config.MODO_MAQUINA === "volumetrico") {
      const agua = u.peso + k * u.dosis;
      d = round(agua / (obj.ratio_obj + k) / config.PASO_DOSIS) * config.PASO_DOSIS;
      d = Math.min(Math.max(d, dMin), dMax); peso = agua - k * d;
    } else { d = u.dosis; peso = d * obj.ratio_obj; }
    let mol = u.molienda;
    const calOk = cal && Math.abs(cal.b) > 1e-6;
    if (calOk) {
      const gg = round((obj.t_obj - cal.a - cal.c * d) / cal.b / config.PASO_MOLIENDA) * config.PASO_MOLIENDA;
      const lim = 3 * config.PASO_MOLIENDA;
      mol = Math.min(Math.max(gg, u.molienda - lim), u.molienda + lim);
    }
    Object.assign(est, { molienda: round(mol, 2), dosis: round(d, 1), peso_esperado: round(peso, 1) });
    const fuente = calOk ? "la calibración de tu molino" : "tu último shot (molino aún sin calibrar)";
    est.explicacion = `Estimación a partir de ${fuente} y del objetivo para ${objetivo.toLowerCase()}: ratio 1:${obj.ratio_obj} en unos ${obj.t_obj} s.`;
    return est;
  }

  /* =========================== 7. rutas /api =========================== */
  function aShot(body) {
    const errs = [];
    for (const c of FLOATS) if (typeof body[c] !== "number" || !Number.isFinite(body[c])) errs.push(`${c}: debe ser un número`);
    for (const [c, mn, mx] of [["intensidad", 1, 3], ["cuerpo", -2, 2], ["gusto", 0, 5]])
      if (body[c] !== undefined && !(Number.isInteger(body[c]) && body[c] >= mn && body[c] <= mx)) errs.push(`${c}: fuera de rango (${mn}-${mx})`);
    if (errs.length) throw new ApiError(422, errs);
    const vistas = [];
    for (let n of body.notas_cata || []) { n = String(n).trim(); if (n && !vistas.includes(n)) vistas.push(n); }
    const s = nuevoShot({
      cafe: body.cafe ?? "Sin nombre", origen: body.origen ?? "", tueste: body.tueste ?? "Medio", perfil: body.perfil ?? "Equilibrado",
      molienda: body.molienda, dosis: body.dosis, tiempo: body.tiempo, peso: body.peso, defecto: body.defecto ?? "Ninguno",
      intensidad: body.intensidad ?? 1, cuerpo: body.cuerpo ?? 0, gusto: body.gusto ?? 3, notas_cata: vistas.join(SEP_NOTAS),
      plano: !!body.plano, canalizacion: !!body.canalizacion, notas_esperadas: body.notas_esperadas ?? "", notas: body.notas ?? "",
      fecha: ahora(), fecha_tueste: String(body.fecha_tueste ?? "").trim(),
    });
    s.cafe = nombreCanonico(s.cafe) || "Sin nombre";
    const e = validar(s);
    if (e.length) throw new ApiError(422, e);
    return s;
  }
  function shotDict(s, i) {
    const d = { ...s, ratio: round(ratio(s), 2), caudal: round(caudal(s), 2), dias_tueste: diasDesdeTueste(s),
      notas_cata_lista: notasLista(s), logrado: logrado(s) };
    if (i !== undefined) d.id = i;
    return d;
  }
  function analisis(s) {
    const cal = calibrar(deCafe(s.cafe));
    const rec = diagnosticar(s, cal ? cal.s_por_paso : null, cal ? cal.retencion : null, cal ? cal.s_por_gramo : null);
    return { shot: shotDict(s), objetivos: objetivos(s.tueste, s.perfil), recomendacion: rec, calibrado: !!(cal && cal.s_por_paso) };
  }

  function rutas(metodo, ruta, q, body) {
    if (metodo === "GET" && ruta === "/api/meta") return {
      app: config.APP_NAME, version: config.VERSION, tuestes: Object.keys(config.TUESTES), perfiles: config.PERFILES,
      notas: config.NOTAS, defectos: config.DEFECTOS, dosis_cesta: [...config.DOSIS_CESTA],
      numero_alto_es_grueso: config.NUMERO_ALTO_ES_GRUESO, paso_molienda: config.PASO_MOLIENDA, modo_maquina: config.MODO_MAQUINA,
      cafe_fresco_dias: config.CAFE_FRESCO_DIAS, cafe_pasado_dias: config.CAFE_PASADO_DIAS,
    };
    if (metodo === "GET" && ruta === "/api/objetivos") {
      const t = q.get("tueste") || "Medio", p = q.get("perfil") || "Equilibrado";
      if (!(t in config.TUESTES) || !(p in config.PERFILES)) throw new ApiError(422, "Tueste o perfil desconocido");
      return objetivos(t, p);
    }
    if (metodo === "POST" && ruta === "/api/analizar") return analisis(aShot(body));
    if (metodo === "POST" && ruta === "/api/shots") {
      const s = aShot(body), r = analisis(s), todos = cargar();
      todos.push(s); guardarTodos(todos);
      return r;
    }
    if (metodo === "GET" && ruta === "/api/shots") {
      let cafe = q.get("cafe");
      if (cafe !== null) cafe = nombreCanonico(cafe);
      return cargar().map((s, i) => [s, i]).filter(([s]) => cafe === null || s.cafe === cafe).map(([s, i]) => shotDict(s, i));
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
        fecha_tueste: u.fecha_tueste, ultimo: shotDict(u) };
    });
    if (metodo === "GET" && ruta === "/api/calibracion") {
      const cafe = nombreCanonico(q.get("cafe") || ""), ss = deCafe(cafe), m = mejorReceta(ss);
      return { cafe, n: ss.length, minimo: config.MIN_SHOTS_CALIBRACION, calibracion: calibrar(ss), mejor: m ? shotDict(m) : null,
        puntos: ss.map(s => ({ molienda: s.molienda, tiempo: s.tiempo, dosis: s.dosis, canalizacion: s.canalizacion })) };
    }
    if (metodo === "GET" && ruta === "/api/buscar") {
      let cafe = q.get("cafe") || null;
      if (cafe) cafe = nombreCanonico(cafe);
      return buscar(cargar(), q.get("objetivo") || "", cafe, q.get("tueste") || null);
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
      const todos = cargar(), vistos = new Set(todos.map(huella));
      let anadidos = 0, repetidos = 0;
      for (const s of nuevos) { if (vistos.has(huella(s))) repetidos++; else { todos.push(s); vistos.add(huella(s)); anadidos++; } }
      guardarTodos(todos);
      return { anadidos, repetidos, total: todos.length };
    },
  };
  /* Para las pruebas automáticas (node) */
  window.EspressoLabCore = { diagnosticar, calibrar, buscar, objetivos, desdeFila, nuevoShot, aCSV, leerCSV, config };
})();
