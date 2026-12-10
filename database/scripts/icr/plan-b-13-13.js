// `[ICR.13+13.O8]` EL PLAN B DEL 13+13: las listas de recuento dirigido, búsqueda, muestra y barrido de un folio,
// sacadas de lo que la base tiene escrito (capturas, cierres y la foto de Kepler), SIN usar el motor.
//
// Para cuándo: una pieza de los pasos 3 a 6 no pasó el ensayo, o el día 8 deja de servir (especificación §6).
// El proceso sigue siendo el 13+13; lo único que cambia es la herramienta: una lista impresa y gente.
//
// SÓLO LECTURA: una transacción READ ONLY con tiempo límite. Imprime el nombre del servidor, nunca la dirección.
//
// Uso:
//   node database/scripts/icr/plan-b-13-13.js <FOLIO> [resumen|recuento|busqueda|muestra|barrido] [opciones]
//     --clave            agrega lo contado, Kepler y el cajón. ⛔ SÓLO para quien decide con los tres testigos:
//                        quien recuenta no puede ver esa hoja (reglas 5 y 6).
//     --csv              la lista en CSV (para imprimir o abrir en una hoja de cálculo)
//     --ronda 2          la segunda ronda de la muestra (13 más, sin repetir los de la primera)
//     --persona <texto>  sólo la muestra de esa persona (parte de su nombre o de su usuario)
//     --semilla <texto>  la semilla del sorteo, si el folio no la trae (lo dice la salida)
//     --base <VARIABLE>  la variable del .env con la conexión (por omisión PROD_DB_URL)
//
// ⛔ Las reglas de aquí abajo (tolerancia, cajones, pliegue de «deshacer», sorteo) son una COPIA a propósito de
// `trece-mas-trece/reglas.ts`, `niveles-del-rack.ts` y `platform-core/estadistica/sorteo-con-semilla.ts`: si el
// motor es lo que falló, una lista que dependa de él falla igual. `plan-b.it.spec.ts` cruza cada copia con su
// original y cada lista con las tareas que el motor deja en un piso simulado. Si cambias una regla allá, cambia
// aquí: esa prueba se pone roja hasta que lo hagas.
//
// ⛔ La cantidad de una captura es `quantity_native` (lo convertido a la unidad de Kepler, que es lo que el servicio
// suma en count_1), NO `quantity` (lo tecleado, en la unidad que eligió quien contó: «7» cajas). El 2026-12-06 este
// script y el motor leían `quantity`: la paridad entre los dos pasaba y los dos estaban mal. Lo vio la corrida
// sobre el folio real de Yurécuaro, contra el count_1 que guardó el servicio.
//
// Lo que NO hace (declarado en la especificación, §10 «O8»): no recibe los recuentos hechos en papel, no decide
// con los tres testigos, no aplica los recuentos que el sistema sí registró (cada renglón dice cómo va su tarea)
// y no hace el escalamiento.
//
// `[ICR.13+13.RC]` Quien contó 26 renglones o menos va a recuento completo sólo si el folio es de la regla automática
// (versión 1) o si el supervisor lo ORDENÓ (`inventory_count_assignments.full_recount_ordered_at`); si no, lleva su
// muestra normal. Al ordenarlo, la lista trae todos sus renglones: los que ya se revisaron en la muestra lo dicen.
'use strict';
const path = require('path');

const PARAMETROS = Object.freeze({
  tolerancia_pct: 0.02,
  tolerancia_min_piezas: 1,
  muestra_por_ronda: 13,
  recuento_completo_hasta: 26,
  // `[ICR.13+13.RC]` 0 = el recuento completo de quien contó poco lo ordena el supervisor (Edgar, 2026-12-07);
  // 1 = automático, como en los folios abiertos antes (`method_params.version` 1).
  recuento_completo_automatico: 0,
  barrido_cada: 10,
});
/** El «producto» de un nivel declarado vacío: también es un renglón de quien lo declaró. */
const VACIO = '∅';
const LISTAS_13 = ['dirigido', 'tercer_conteo', 'busqueda', 'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido'];

// ── Las reglas (copias; ver el encabezado) ────────────────────────────────────────────────────────────

function tolerancia(referencia, p = PARAMETROS) {
  return Math.max(Math.abs(referencia) * p.tolerancia_pct, p.tolerancia_min_piezas);
}

function coinciden(a, b, p = PARAMETROS) {
  return Math.abs(a - b) <= tolerancia(Math.max(Math.abs(a), Math.abs(b)), p);
}

/** Paso 2: el TOTAL del producto contra Kepler. */
function clasificar(contado, kepler, todoCerrado, p = PARAMETROS) {
  if (kepler <= 0) {
    if (contado > 0) return 'sobrante_por_verificar';
    return todoCerrado ? 'cero_solo' : 'espera';
  }
  // Cero encontrado contra Kepler positivo nunca se acepta por tolerancia: espera o se busca (regla 2).
  if (contado === 0) return todoCerrado ? 'buscar' : 'espera';
  if (coinciden(contado, kepler, p)) return 'aceptado';
  if (contado > kepler) return 'recontar';
  if (!todoCerrado) return 'espera';
  return 'recontar';
}

/** El pliegue: qué capturas siguen vivas. Las filas vienen en orden `(applied_at, scan_uuid)`. */
function capturasVivas(filas) {
  const deshechas = new Map();
  for (const f of filas) {
    if (f.capture_kind !== 'undo' || !f.undoes_scan_uuid) continue;
    const quien = deshechas.get(f.undoes_scan_uuid) ?? new Set();
    quien.add(f.applied_by);
    deshechas.set(f.undoes_scan_uuid, quien);
  }
  const vivas = new Map();
  for (const f of filas) {
    if (f.capture_kind === 'undo') continue;
    if (f.quantity_native == null) continue;
    if (deshechas.get(f.scan_uuid)?.has(f.applied_by)) continue;
    const k = `${f.item_id}|${f.slot}|${f.aisle_id ?? '@sin-rack'}|${f.applied_by ?? '@sin-persona'}`;
    if (f.capture_kind === 'add') vivas.set(k, [...(vivas.get(k) ?? []), f]);
    else vivas.set(k, [f]);
  }
  return [...vivas.values()].flat();
}

function generadorConSemilla(semilla) {
  let h = 2166136261;
  for (let i = 0; i < semilla.length; i++) h = Math.imul(h ^ semilla.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sortearConSemilla(poblacion, cuantos, semilla, llave) {
  if (!Number.isInteger(cuantos) || cuantos < 0) throw new Error(`cuantos inválido: ${cuantos}`);
  const ordenada = [...poblacion].sort((a, b) => (llave(a) < llave(b) ? -1 : llave(a) > llave(b) ? 1 : 0));
  for (let i = 1; i < ordenada.length; i++) {
    if (llave(ordenada[i]) === llave(ordenada[i - 1])) throw new Error(`llave repetida en la población: ${llave(ordenada[i])}`);
  }
  const rnd = generadorConSemilla(semilla);
  for (let i = ordenada.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [ordenada[i], ordenada[j]] = [ordenada[j], ordenada[i]];
  }
  return ordenada.slice(0, Math.min(cuantos, ordenada.length));
}

// ── Las listas (puro: no toca la base) ────────────────────────────────────────────────────────────────

const ms = (v) => (v instanceof Date ? v.getTime() : new Date(v).getTime());
const num = (v) => (v == null ? null : Number(v));
const porTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Arma las cuatro listas con lo que `leer()` trajo.
 *
 * ⭐ Reparte **como al último cierre de anaquel**, igual que el método (§2, paso 2: «al cerrar cada anaquel»): una
 * captura posterior al último cierre todavía no entra (alguien está contando ahí) y la salida dice cuántas son.
 *
 * Devuelve las listas CIEGAS (sin una sola cantidad) y, aparte, `clave`: lo contado, Kepler y el cajón de cada
 * producto, para quien decide con los tres testigos.
 */
function armar(l, opciones = {}) {
  const p = { ...PARAMETROS, ...(l.folio.parametros ?? {}) };
  // ⛔ La semilla del folio MANDA: con otra, la muestra del script y la del sistema serían dos muestras distintas.
  const semilla = (l.folio.sample_seed ?? opciones.semilla ?? '').trim() || null;
  const ronda = opciones.ronda === 2 ? 2 : 1;
  const declarado = [];
  if (l.folio.sample_seed && opciones.semilla && opciones.semilla !== l.folio.sample_seed) declarado.push('Se dio una semilla por argumento y el folio ya trae la suya: se usó la del folio.');
  if (l.folio.parametros == null) declarado.push('El folio no trae los parámetros del método: se usan los de la especificación (±2 % o 1 pieza, 13 por ronda, 26 o menos se recuenta completo sólo si el supervisor lo ordena, barrido de 1 de cada 10).');
  if (!l.folio.sample_seed && opciones.semilla) declarado.push('El folio no trae semilla: se usó la que se dio por argumento. El sorteo sólo se puede repetir con esa misma.');

  // El croquis: los anaqueles de la vuelta 1 con sus niveles activos.
  const nivelesDe = new Map();
  const anaquelDeNivel = new Map();
  const codigoDeNivel = new Map();
  for (const n of l.niveles) {
    nivelesDe.set(n.aisle_id, [...(nivelesDe.get(n.aisle_id) ?? []), n.bin_id]);
    anaquelDeNivel.set(n.bin_id, n.aisle_id);
    codigoDeNivel.set(n.bin_id, n.codigo ?? null);
  }
  const codigoDeAnaquel = new Map();
  const anaqueles = [];
  let sinNiveles = 0;
  for (const r of l.racks) {
    if (!r.aisle_id) {
      declarado.push('El folio tiene un montón sin anaquel: el 13+13 cuenta por nivel y eso no entra a ninguna lista.');
      continue;
    }
    codigoDeAnaquel.set(r.aisle_id, r.codigo ?? null);
    if (!nivelesDe.get(r.aisle_id)?.length) {
      sinNiveles++;
      continue;
    }
    anaqueles.push(r);
  }
  if (sinNiveles) declarado.push(`${sinNiveles} anaquel(es) sin niveles activos en el croquis: no entran a ninguna lista.`);
  const enElCroquis = new Set(anaqueles.map((a) => a.aisle_id));
  const cerrados = anaqueles
    .filter((r) => r.status === 'done' && r.finished_at)
    .sort((a, b) => ms(a.finished_at) - ms(b.finished_at) || porTexto(a.aisle_id, b.aisle_id));
  const cerradosSinHora = anaqueles.filter((r) => r.status === 'done' && !r.finished_at).length;
  if (cerradosSinHora) declarado.push(`${cerradosSinHora} anaquel(es) cerrados sin hora: se toman como abiertos.`);
  const todoCerrado = opciones.comoSiTodoCerro === true || cerrados.length === anaqueles.length;
  /** El último cierre: hasta ahí se reparte. Sin ningún cierre, todavía no hay reparto. */
  const corte = cerrados.length ? ms(cerrados[cerrados.length - 1].finished_at) : opciones.comoSiTodoCerro ? Infinity : null;

  // Las capturas vivas del primer conteo, cada una en su nivel.
  const recontadores = new Set(l.roles.filter((x) => x.rol === 'recounter').map((x) => x.user_id));
  const renglones = new Map();
  const renglon = (anaquel, nivel, sku) => {
    const k = `${anaquel}|${nivel}|${sku}`;
    let r = renglones.get(k);
    if (!r) renglones.set(k, (r = { llave: k, anaquel, nivel, sku, hechos: [] }));
    return r;
  };
  let fuera = 0;
  let sinEquivalencia = 0;
  let deRecontador = 0;
  let despuesDelCorte = 0;
  for (const c of capturasVivas(l.capturas.filter((x) => x.slot === 'count_1'))) {
    const nivel = c.bin_id ?? null;
    const anaquel = nivel ? anaquelDeNivel.get(nivel) : undefined;
    if (!nivel || !anaquel || !enElCroquis.has(anaquel)) {
      fuera++;
      continue;
    }
    // ⛔ La CONVERTIDA a la unidad de Kepler, no la tecleada. Sin equivalencia (con unidad y sin factor) entra con el
    // número tal como se tecleó —es lo que el servicio tiene en count_1— y se declara: saldrá a recuento.
    const cantidad = num(c.quantity_native);
    if (cantidad == null) continue;
    if (c.unit && c.unit_factor === null) sinEquivalencia++;
    const por = c.applied_by ?? '—';
    // `[ICR.13+13.E13]` Igual que el motor desde el 2026-12-08: la captura vale por lo que la persona HIZO, no por el
    // papel que tiene hoy. Entra, y se declara cuántas son (esa persona no recuenta lo que contó).
    if (recontadores.has(por)) deRecontador++;
    const t = ms(c.applied_at);
    if (corte !== null && t > corte) despuesDelCorte++;
    renglon(anaquel, nivel, c.item_id).hechos.push({ por, t, cantidad });
  }
  if (fuera) declarado.push(`${fuera} captura(s) sin nivel o en un nivel fuera del croquis: NO entran a ninguna lista. Hay que verlas a mano.`);
  if (sinEquivalencia) declarado.push(`${sinEquivalencia} captura(s) sin equivalencia a la unidad de Kepler (se tecleó una unidad de la que nadie sabe cuántas piezas trae): entran con el número tal como se tecleó. Si no salen a recuento, hay que verlas a mano.`);
  if (deRecontador) declarado.push(`${deRecontador} captura(s) de primer conteo de quien también es recontador: ENTRAN (cuenta lo que hizo; esa persona no recuenta lo que contó).`);
  if (despuesDelCorte) declarado.push(`${despuesDelCorte} captura(s) posteriores al último cierre de anaquel: entran al reparto cuando cierre el siguiente.`);

  // Los niveles declarados vacíos también son renglones de quien los declaró (la muestra puede caer ahí).
  for (const v of [...l.vacios].sort((a, b) => ms(a.declared_at) - ms(b.declared_at))) {
    if (!enElCroquis.has(v.aisle_id) || anaquelDeNivel.get(v.bin_id) !== v.aisle_id) continue;
    const t = ms(v.declared_at);
    const conCaptura = [...renglones.values()].some((r) => r.anaquel === v.aisle_id && r.nivel === v.bin_id && r.sku !== VACIO && r.hechos.some((h) => h.t <= t));
    if (conCaptura) continue; // un nivel con capturas no está vacío: el motor tampoco lo toma
    const r = renglon(v.aisle_id, v.bin_id, VACIO);
    if (!r.hechos.length) r.hechos.push({ por: v.declared_by, t, cantidad: 0 });
  }

  const nombreDe = (id) => l.personas?.[id] ?? id;
  const estadoDe = new Map();
  for (const t of l.tareas ?? []) {
    let k = null;
    if (t.list === 'dirigido' || t.list === 'tercer_conteo' || t.list === 'busqueda') k = t.item_id ? `${t.list}|${t.item_id}` : null;
    else if (t.list === 'barrido') k = t.aisle_id ? `barrido|${t.aisle_id}` : null;
    else if (t.bin_id) k = `${t.list}|${anaquelDeNivel.get(t.bin_id) ?? '?'}|${t.bin_id}|${t.item_id ?? VACIO}`;
    if (!k) continue;
    const antes = estadoDe.get(k);
    // Si hay varias (una cancelada y otra viva), manda la viva; si no, la última.
    if (!antes || antes === 'cancelada' || t.status === 'pendiente' || t.status === 'tomada') estadoDe.set(k, t.status ?? '—');
  }
  const enElSistema = (...llaves) => llaves.map((k) => estadoDe.get(k)).find((x) => x) ?? 'sin tarea';

  // ── Paso 2 · Reparto, al último cierre ──
  const kepler = new Map();
  const productoDe = new Map();
  for (const i of l.items) {
    productoDe.set(i.item_id, i);
    if (i.expected_qty != null) kepler.set(i.item_id, Number(i.expected_qty));
  }
  const porSku = new Map();
  for (const r of renglones.values()) {
    if (r.sku === VACIO) continue;
    porSku.set(r.sku, [...(porSku.get(r.sku) ?? []), r]);
  }
  const alCorte = (r) => (corte === null ? [] : r.hechos.filter((h) => h.t <= corte));
  const cuenta = { aceptado: 0, recontar: 0, sobrante_por_verificar: 0, espera: 0, buscar: 0, cero_solo: 0 };
  const recuento = [];
  const busqueda = [];
  const clave = [];
  const etiqueta = (item_id) => {
    const i = productoDe.get(item_id);
    return { item_id, clave: i?.sku ?? null, nombre: i?.nombre ?? null };
  };
  if (corte !== null) {
    const skus = new Set(kepler.keys());
    for (const [sku, rs] of porSku) if (rs.some((r) => alCorte(r).length)) skus.add(sku);
    for (const sku of [...skus].sort()) {
      const suyos = (porSku.get(sku) ?? []).map((r) => ({ r, h: alCorte(r) })).filter((x) => x.h.length);
      const contado = suyos.reduce((s, x) => s + x.h.reduce((a, h) => a + h.cantidad, 0), 0);
      const y = kepler.get(sku) ?? 0;
      const cajon = clasificar(contado, y, todoCerrado, p);
      cuenta[cajon]++;
      clave.push({ ...etiqueta(sku), contado, kepler: kepler.has(sku) ? y : null, cajon });
      if (cajon === 'recontar' || cajon === 'sobrante_por_verificar') {
        const quienes = [...new Set(suyos.flatMap((x) => x.h.map((h) => h.por)))].sort();
        recuento.push({
          ...etiqueta(sku),
          donde_se_anoto: [...new Set(suyos.map((x) => x.r.anaquel))].map((a) => ({ id: a, codigo: codigoDeAnaquel.get(a) ?? null })).sort((a, b) => porTexto(a.codigo ?? a.id, b.codigo ?? b.id)),
          no_lo_recuenta: quienes.map((u) => ({ id: u, nombre: nombreDe(u) })),
          en_el_sistema: enElSistema(`dirigido|${sku}`, `tercer_conteo|${sku}`),
        });
      } else if (cajon === 'buscar') {
        busqueda.push({ ...etiqueta(sku), en_el_sistema: enElSistema(`busqueda|${sku}`) });
      }
    }
  }
  const porDonde = (x) => `${x.donde_se_anoto[0]?.codigo ?? ''}|${x.clave ?? ''}|${x.item_id}`;
  recuento.sort((a, b) => porTexto(porDonde(a), porDonde(b)));
  busqueda.sort((a, b) => porTexto(`${a.clave ?? ''}|${a.item_id}`, `${b.clave ?? ''}|${b.item_id}`));

  // ── Paso 4 · La muestra de cada contador que ya terminó ──
  // `[ICR.13+13.E13]` Contador aunque también sea recontador (igual que `armarRepeticion`).
  const contadores = new Set(l.roles.filter((x) => x.rol === 'counter').map((x) => x.user_id));
  for (const r of renglones.values()) for (const h of r.hechos) contadores.add(h.por);
  const terminoDe = new Map();
  for (const x of l.roles) if (x.rol === 'counter' && x.work_finished_at && contadores.has(x.user_id)) terminoDe.set(x.user_id, ms(x.work_finished_at));
  const muestra = [];
  for (const persona of [...contadores].sort()) {
    const propio = terminoDe.get(persona) ?? Infinity;
    const termino = Math.min(propio, todoCerrado && corte !== null ? corte : Infinity);
    const fila = { persona, nombre: nombreDe(persona), estado: 'sin_terminar', renglones_suyos: 0, ronda, renglones: [] };
    muestra.push(fila);
    if (!Number.isFinite(termino) && !(opciones.comoSiTodoCerro && todoCerrado)) continue;
    const suyos = [...renglones.values()].filter((r) => r.hechos.some((h) => h.por === persona && h.t <= termino));
    fila.renglones_suyos = suyos.length;
    if (!suyos.length) {
      fila.estado = 'sin_renglones';
      continue;
    }
    const ciego = (r) => ({
      llave: r.llave,
      anaquel: { id: r.anaquel, codigo: codigoDeAnaquel.get(r.anaquel) ?? null },
      nivel: { id: r.nivel, codigo: codigoDeNivel.get(r.nivel) ?? null },
      producto: r.sku === VACIO ? null : etiqueta(r.sku),
      no_lo_recuenta: [...new Set(r.hechos.filter((h) => h.t <= termino).map((h) => h.por))].sort().map((u) => ({ id: u, nombre: nombreDe(u) })),
    });
    const ordenado = l.roles.some((x) => x.rol === 'counter' && x.user_id === persona && x.full_recount_ordered_at);
    if (suyos.length <= p.recuento_completo_hasta && (p.recuento_completo_automatico === 1 || ordenado)) {
      fila.estado = 'recuento_completo';
      if (ordenado) fila.ordenado_por_el_supervisor = true;
      fila.renglones = suyos.map((r) => ({ ...ciego(r), en_el_sistema: enElSistema(`recuento_completo|${r.llave}`, `muestra|${r.llave}`) }));
    } else if (!semilla) {
      fila.estado = 'sin_semilla';
    } else {
      fila.estado = 'muestra';
      let candidatos = suyos;
      if (ronda === 2) {
        const primera = new Set(sortearConSemilla(suyos, p.muestra_por_ronda, `${semilla}|muestra|${persona}|1`, (r) => r.llave).map((r) => r.llave));
        candidatos = suyos.filter((r) => !primera.has(r.llave));
      }
      fila.renglones = sortearConSemilla(candidatos, p.muestra_por_ronda, `${semilla}|muestra|${persona}|${ronda}`, (r) => r.llave).map((r) => ({ ...ciego(r), en_el_sistema: enElSistema(`muestra|${r.llave}`) }));
    }
    fila.renglones.sort((a, b) => porTexto(`${a.anaquel.codigo ?? a.anaquel.id}|${a.nivel.codigo ?? a.nivel.id}|${a.llave}`, `${b.anaquel.codigo ?? b.anaquel.id}|${b.nivel.codigo ?? b.nivel.id}|${b.llave}`));
  }
  if (muestra.some((m) => m.estado === 'sin_semilla')) declarado.push('El folio no trae semilla y no se dio una: la muestra NO se sorteó. Pásala con --semilla y anótala en el acta.');

  // ── Paso 5 · El barrido: uno de cada bloque de anaqueles cerrados, en el orden en que cerraron ──
  const barrido = [];
  if (semilla) {
    const bloques = todoCerrado ? Math.ceil(cerrados.length / p.barrido_cada) : Math.floor(cerrados.length / p.barrido_cada);
    for (let b = 0; b < bloques; b++) {
      const bloque = cerrados.slice(b * p.barrido_cada, (b + 1) * p.barrido_cada);
      const [elegido] = sortearConSemilla(bloque, 1, `${semilla}|barrido|${b}`, (r) => r.aisle_id);
      if (!elegido) continue;
      const quienes = new Set();
      for (const r of renglones.values()) if (r.anaquel === elegido.aisle_id) for (const h of r.hechos) quienes.add(h.por);
      barrido.push({
        bloque: b + 1,
        anaquel: { id: elegido.aisle_id, codigo: elegido.codigo ?? null },
        niveles: (nivelesDe.get(elegido.aisle_id) ?? []).map((n) => ({ id: n, codigo: codigoDeNivel.get(n) ?? null })).sort((a, b2) => porTexto(a.codigo ?? a.id, b2.codigo ?? b2.id)),
        no_lo_barre: [...quienes].sort().map((u) => ({ id: u, nombre: nombreDe(u) })),
        en_el_sistema: enElSistema(`barrido|${elegido.aisle_id}`),
      });
    }
  } else if (cerrados.length) declarado.push('Sin semilla no hay sorteo del barrido.');

  return {
    folio: { folio: l.folio.folio, status: l.folio.status, metodo: l.folio.method ?? null },
    parametros: p,
    semilla_del_folio: !!l.folio.sample_seed,
    anaqueles: { en_el_croquis: anaqueles.length, cerrados: cerrados.length },
    todo_cerrado: todoCerrado,
    ultimo_cierre: corte === null || corte === Infinity ? null : new Date(corte).toISOString(),
    cajones: cuenta,
    recuento,
    busqueda,
    muestra,
    barrido,
    declarado,
    clave,
  };
}

// ── La lectura (lo único que toca la base) ─────────────────────────────────────────────────────────────

async function columnasDe(db, tabla) {
  const r = await db.raw(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ?`, [tabla]);
  return new Set(r.rows.map((x) => x.column_name));
}

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sólo lectura. La transacción (READ ONLY) la pone quien llama. El folio se da por su número (INV-…) o por su id. */
async function leer(db, folioTexto) {
  const cFolio = await columnasDe(db, 'inventory_counts');
  const cTareas = await columnasDe(db, 'inventory_count_recounts');
  const cRoles = await columnasDe(db, 'inventory_count_assignments');
  const conMetodo = cFolio.has('method') && cFolio.has('sample_seed');
  const f = (
    await db.raw(
      `SELECT id, folio, status, started_at, created_at${conMetodo ? ', method, method_params, sample_seed' : ''}
         FROM commercial.inventory_counts WHERE ${ES_UUID.test(folioTexto) ? 'id' : 'folio'} = ?`,
      [folioTexto],
    )
  ).rows[0];
  if (!f) throw new Error(`no hay un folio ${folioTexto}`);
  let parametros = null;
  if (f.method_params) {
    const o = typeof f.method_params === 'string' ? JSON.parse(f.method_params) : f.method_params;
    if (o && o.parametros && typeof o.parametros === 'object') parametros = o.parametros;
    // `[ICR.13+13.RC]` La versión 1 no guardaba el parámetro: su regla era la automática (igual que metodo.ts).
    if (parametros && o.version === 1 && !('recuento_completo_automatico' in parametros)) parametros = { ...parametros, recuento_completo_automatico: 1 };
  }
  const folio = { id: f.id, folio: f.folio, status: f.status, method: conMetodo ? f.method : null, sample_seed: conMetodo ? f.sample_seed : null, parametros, base_con_metodo: conMetodo };
  const id = f.id;

  const racks = (
    await db.raw(
      `SELECT s.aisle_id, s.status, s.finished_at, s.finished_by, ra.code AS codigo
         FROM commercial.inventory_count_rack_state s
         LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = s.aisle_id
        WHERE s.count_id = ? AND s.pass = 1`,
      [id],
    )
  ).rows;
  // El mismo croquis que usa la cola: el anaquel y sus niveles activos (copia de MISMO_RACK y NIVEL_ACTIVO).
  const niveles = (
    await db.raw(
      `SELECT DISTINCT s.aisle_id, b.id AS bin_id, b.code AS codigo
         FROM commercial.inventory_count_rack_state s
         JOIN commercial.warehouse_bins r ON r.id = s.aisle_id AND r.rack IS NOT NULL
         JOIN commercial.warehouse_bins b ON b.warehouse_id = r.warehouse_id
              AND b.zona IS NOT DISTINCT FROM r.zona
              AND b.pasillo IS NOT DISTINCT FROM r.pasillo
              AND b.rack = r.rack
              AND b.active = true AND COALESCE(b.estado, 'activa') <> 'baja'
        WHERE s.count_id = ? AND s.pass = 1`,
      [id],
    )
  ).rows;
  const items = (
    await db.raw(
      `SELECT i.id AS item_id, i.product_id, COALESCE(p.sku, i.product_sku) AS sku, p.nombre, i.expected_qty
         FROM commercial.inventory_count_items i
         LEFT JOIN catalog.products p ON p.id = i.product_id
        WHERE i.count_id = ?`,
      [id],
    )
  ).rows.map((r) => ({ ...r, expected_qty: num(r.expected_qty) }));
  const capturas = (
    await db.raw(
      `SELECT scan_uuid::text AS scan_uuid, item_id, slot, aisle_id, applied_by, applied_at, quantity_native, unit, unit_factor, capture_kind, undoes_scan_uuid::text AS undoes_scan_uuid, bin_id
         FROM commercial.inventory_count_scan_log
        WHERE count_id = ?
        ORDER BY applied_at, scan_uuid`,
      [id],
    )
  ).rows;
  const vacios = (
    await db.raw(`SELECT aisle_id, bin_id, declared_by, declared_at FROM commercial.inventory_count_level_state WHERE count_id = ? AND pass = 1 AND empty = true`, [id])
  ).rows;
  const roles = (
    await db.raw(
      `SELECT user_id, assignment_role AS rol${cRoles.has('work_finished_at') ? ', work_finished_at' : ', NULL::timestamptz AS work_finished_at'}${cRoles.has('full_recount_ordered_at') ? ', full_recount_ordered_at' : ', NULL::timestamptz AS full_recount_ordered_at'}
         FROM commercial.inventory_count_assignments WHERE count_id = ?`,
      [id],
    )
  ).rows;
  const tareas = cTareas.has('status')
    ? (
        await db.raw(
          `SELECT list, status, item_id, bin_id, aisle_id, reviewed_user_id, sample_round
             FROM commercial.inventory_count_recounts
            WHERE count_id = ? AND list = ANY(?)
            ORDER BY created_at, id`,
          [id, LISTAS_13],
        )
      ).rows
    : [];
  const ids = [...new Set([...roles.map((r) => r.user_id), ...capturas.map((c) => c.applied_by), ...vacios.map((v) => v.declared_by)].filter(Boolean))];
  const personas = {};
  if (ids.length) {
    for (const u of (await db.raw(`SELECT id, nombre, username FROM identity.users WHERE id = ANY(?)`, [ids])).rows) personas[u.id] = u.nombre || u.username || u.id;
  }
  return { folio, racks, niveles, items, capturas, vacios, roles, tareas, personas };
}

// ── La salida ──────────────────────────────────────────────────────────────────────────────────────────

const nombres = (xs) => (xs.length ? xs.map((x) => x.nombre).join(', ') : '—');
const csvDe = (filas) => filas.map((f) => f.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

/** Las filas de una lista, como tabla (la primera fila son los títulos). `conClave` agrega las cantidades. */
function filasDe(r, lista, o = {}) {
  const deLaClave = new Map(r.clave.map((c) => [c.item_id, c]));
  const extraT = o.conClave ? ['Contado', 'Kepler', 'Cajón'] : [];
  const extra = (item_id) => {
    if (!o.conClave) return [];
    const c = deLaClave.get(item_id);
    return c ? [c.contado, c.kepler ?? 'sin dato', c.cajon] : ['', '', ''];
  };
  if (lista === 'recuento') {
    return [
      ['Clave', 'Producto', 'Dónde se anotó', 'NO lo recuenta', 'En el sistema', 'Recuento (se anota aquí)', ...extraT],
      ...r.recuento.map((x) => [x.clave, x.nombre, x.donde_se_anoto.map((a) => a.codigo ?? a.id).join(' '), nombres(x.no_lo_recuenta), x.en_el_sistema, '', ...extra(x.item_id)]),
    ];
  }
  if (lista === 'busqueda') {
    return [['Clave', 'Producto', 'En el sistema', 'Encontrado (se anota aquí; 0 si no aparece)', ...extraT], ...r.busqueda.map((x) => [x.clave, x.nombre, x.en_el_sistema, '', ...extra(x.item_id)])];
  }
  if (lista === 'muestra') {
    const filas = [['De quién', 'Tipo', 'Anaquel', 'Nivel', 'Clave', 'Producto', 'NO lo recuenta', 'En el sistema', 'Recuento (se anota aquí)']];
    for (const m of r.muestra) {
      if (o.persona && !`${m.nombre} ${m.persona}`.toLowerCase().includes(String(o.persona).toLowerCase())) continue;
      const tipo = m.estado === 'recuento_completo' ? 'todo lo suyo' : `muestra, ronda ${m.ronda}`;
      for (const x of m.renglones) filas.push([m.nombre, tipo, x.anaquel.codigo ?? x.anaquel.id, x.nivel.codigo ?? x.nivel.id, x.producto?.clave ?? '', x.producto ? x.producto.nombre : 'NIVEL DECLARADO VACÍO: ¿está vacío?', nombres(x.no_lo_recuenta), x.en_el_sistema, '']);
    }
    return filas;
  }
  if (lista === 'barrido') {
    return [['Bloque', 'Anaquel', 'Niveles', 'NO lo barre', 'En el sistema'], ...r.barrido.map((x) => [x.bloque, x.anaquel.codigo ?? x.anaquel.id, x.niveles.map((n) => n.codigo ?? n.id).join(' '), nombres(x.no_lo_barre), x.en_el_sistema])];
  }
  throw new Error(`lista desconocida: ${lista}`);
}

function resumenDe(r) {
  const c = r.cajones;
  const m = (e) => r.muestra.filter((x) => x.estado === e).length;
  return [
    `Folio ${r.folio.folio} (${r.folio.status}${r.folio.metodo ? ', ' + r.folio.metodo : ''}) · anaqueles cerrados ${r.anaqueles.cerrados} de ${r.anaqueles.en_el_croquis}${r.todo_cerrado ? ' · TODO CERRADO' : ''}`,
    r.ultimo_cierre ? `Reparto al último cierre: ${r.ultimo_cierre}` : 'Ningún anaquel ha cerrado: todavía no hay reparto.',
    `Productos: aceptados ${c.aceptado} · por recontar ${c.recontar} · sobrantes por verificar ${c.sobrante_por_verificar} · por buscar ${c.buscar} · esperan a que cierre todo ${c.espera} · pasan a cero solos ${c.cero_solo}`,
    `Listas: recuento ${r.recuento.length} · búsqueda ${r.busqueda.length} · barrido ${r.barrido.length} anaquel(es)`,
    `Contadores: con muestra ${m('muestra')} · se recuenta todo lo suyo ${m('recuento_completo')} · sin terminar ${m('sin_terminar')} · sin renglones ${m('sin_renglones')}${m('sin_semilla') ? ` · SIN SORTEAR por falta de semilla ${m('sin_semilla')}` : ''}`,
    ...(r.declarado.length ? ['', 'DECLARADO (lo que estas listas no cubren):', ...r.declarado.map((d) => '  · ' + d)] : []),
  ].join('\n');
}

async function principal(argv) {
  const pos = [];
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--clave') o.conClave = true;
    else if (a === '--csv') o.csv = true;
    else if (a === '--como-si-todo-cerro') o.comoSiTodoCerro = true;
    else if (a === '--ronda') o.ronda = Number(argv[++i]);
    else if (a === '--persona') o.persona = argv[++i];
    else if (a === '--semilla') o.semilla = argv[++i];
    else if (a === '--base') o.base = argv[++i];
    else if (a.startsWith('--')) throw new Error(`opción desconocida: ${a}`);
    else pos.push(a);
  }
  const [folio, lista = 'resumen'] = pos;
  if (!folio) throw new Error('uso: node database/scripts/icr/plan-b-13-13.js <FOLIO> [resumen|recuento|busqueda|muestra|barrido] [--clave] [--csv] [--ronda 2] [--persona X] [--semilla X]');
  if (o.ronda != null && o.ronda !== 1 && o.ronda !== 2) throw new Error('--ronda es 1 o 2');
  const R = path.join(__dirname, '../../..');
  require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
  const variable = o.base ?? 'PROD_DB_URL';
  const url = process.env[variable];
  if (!url) throw new Error(`falta ${variable} en el .env`);
  const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
  console.error('servidor:', new URL(url).hostname, '· sólo lectura');
  try {
    let l;
    await knex.transaction(async (trx) => {
      await trx.raw('SET TRANSACTION READ ONLY');
      await trx.raw("SET LOCAL statement_timeout = '60s'");
      l = await leer(trx, folio);
    });
    const r = armar(l, o);
    if (!l.folio.base_con_metodo) r.declarado.unshift('Esta base todavía no tiene las columnas del 13+13 (método, semilla, cola de recuento): no hay tareas del sistema que comparar.');
    if (lista === 'resumen') {
      console.log(resumenDe(r));
      return;
    }
    if (o.conClave) console.error('⛔ ESTA HOJA TRAE CANTIDADES: es sólo para quien decide con los tres testigos. Quien recuenta no la ve.');
    const filas = filasDe(r, lista, o);
    if (o.csv) console.log(csvDe(filas));
    else {
      console.log(resumenDe(r) + '\n');
      const anchos = filas[0].map((_, i) => Math.min(48, Math.max(...filas.map((f) => String(f[i] ?? '').length))));
      for (const f of filas) console.log(f.map((c, i) => String(c ?? '').slice(0, 48).padEnd(anchos[i])).join(' | '));
      console.log(`\n${filas.length - 1} renglón(es)`);
    }
  } finally {
    await knex.destroy();
  }
}

module.exports = { PARAMETROS, VACIO, tolerancia, coinciden, clasificar, capturasVivas, generadorConSemilla, sortearConSemilla, armar, leer, filasDe, resumenDe, csvDe };

if (require.main === module) {
  principal(process.argv.slice(2)).catch((e) => {
    console.error('ERR', e.message);
    process.exit(1);
  });
}
