import { acumuladoPropio, mismaIdentidad, type CapturaPropia } from './conteo-anaquel';

/**
 * ⛔⛔ `[EA.1.7]` **«Lo anotado en este anaquel»: TODO lo del anaquel, por nivel, y dicho.**
 *
 * Edgar, 2026-12-07: *«error gravísimo fue el historial de conteo, porque se perdía lo que contaba y la
 * pantalla no daba para más, no distinguía si era el histórico de nivel o del rack»*.
 *
 * Lo que había, leído en el código:
 *  1. el historial salía de una lista de **todo el folio** cortada en **15** renglones, y DESPUÉS se
 *     filtraba al anaquel: con 15 productos más nuevos en otros anaqueles, los de éste desaparecían;
 *  2. del anaquel se pintaban **los últimos 5**, sin decir que había más ni cuántos;
 *  3. un renglón sumaba el producto de **todos los niveles** del anaquel y no decía el nivel: la persona
 *     no podía saber si miraba el nivel donde estaba o el anaquel entero.
 *
 * Lo que hace ahora: filtra al anaquel ANTES de cualquier corte (no hay corte), parte por nivel, y cada
 * grupo dice su nivel y cuántos productos lleva. El pliegue es el mismo del servidor (`acumuladoPropio`):
 * una corrección deja la identidad sólo con ésa, y lo vivo se reparte por el nivel donde se anotó.
 *
 * ⛔ `[ICR.13+13.E11]` (prueba 13+13 en Abastos, 2026-12-08) Sin anaquel —la persona ya terminó los suyos— el
 * historial es «Lo anotado en este folio» y agrupaba por nivel sin saber de qué anaquel: «Nivel ? · 6 productos»,
 * «Nivel ? · 13 productos». La captura no guardaba ni el código del anaquel ni el número del nivel, sólo sus
 * llaves. Ahora se guardan al anotar (`LugarAnotado`), el folio se agrupa por anaquel y nivel («TE04 · nivel 3»),
 * y lo que no se sabe se dice en palabras («Anaquel sin dato», «nivel sin dato»): nunca «?».
 */

/**
 * ⭐ `[ICR.13+13.E11]` Dónde se anotó, por su nombre, tal como la persona lo leyó al anotar. Atributo, no
 * identidad (igual que `bin_id`). Ausente en lo anotado antes del 2026-12-08: ahí se dice «sin dato».
 */
export interface LugarAnotado {
  /** El código del anaquel («TE04»). */
  anaquel?: string | null;
  /** El nivel por su número («3»); si el mapa no trae número, su etiqueta («TE043»). */
  nivel?: string | null;
}

/** Lo que guarda el teléfono de cada captura propia para pintar el historial. */
export type CapturaDelHistorial = CapturaPropia & LugarAnotado;

/** Un renglón: un producto en UN nivel. Mismos campos que el renglón del feed (Deshacer/Corregir lo reciben). */
export interface RenglonDelHistorial {
  /** La captura más reciente del producto en este nivel. */
  base: CapturaDelHistorial;
  /** ⭐ `[ICR.13+13.E4]` Qué producto es, como lo reconoce la persona: nombre y SKU; el código sólo si no hay más. */
  producto: ProductoDelRenglon;
  /** `null` = no queda nada vivo (todo deshecho): se tacha, no se pinta 0. */
  total: number | null;
  partes: number[];
  /** La que deshace «Deshacer»: la última viva de ESTE nivel. */
  ultima: CapturaPropia | null;
  slot: string;
  ts: Date;
  corregida: boolean;
  unidad: string | null;
  mezcla: boolean;
  /** `[ICR.R2d]` Todo lo vivo de este producto en este nivel es «No hay»: se dice así, no «0 cja». */
  noHay: boolean;
  /** El producto tiene también algo vivo en otro nivel del anaquel: «Corregir» reemplazaría los dos. */
  enOtrosNiveles: boolean;
}

export interface NivelDelHistorial {
  /** `[ICR.13+13.E11]` Llave del grupo (anaquel y nivel): única aunque dos anaqueles tengan lo anotado «sin nivel». */
  clave: string;
  /** El anaquel del grupo (`null` = el montón sin anaquel). */
  aisle_id: string | null;
  /** `null` = anotado sin nivel (el anaquel no tiene niveles, o se anotó antes de leer la etiqueta). */
  bin_id: string | null;
  /** «Nivel 2» · «Sin nivel» en un anaquel; «TE04 · nivel 3» · «Sin anaquel» en el folio. */
  rotulo: string;
  /** Es el nivel donde está parada la persona. */
  actual: boolean;
  /** El único grupo de un anaquel sin mapa: no lleva encabezado (el título ya dice el anaquel) y va abierto. */
  sinEncabezado: boolean;
  /** Productos con algo vivo en este nivel. */
  productos: number;
  /** El más reciente arriba. Sin tope. */
  renglones: RenglonDelHistorial[];
}

export interface HistorialDelAnaquel {
  niveles: NivelDelHistorial[];
  /** Productos distintos con algo vivo en el anaquel (uno en dos niveles cuenta una vez). */
  productos: number;
  /** Renglones en total (vivos y deshechos): `0` = no se pinta la sección. */
  renglones: number;
}

type RackDelHistorial = {
  aisle_id: string | null;
  pass: number;
  niveles?: readonly { bin_id: string; nivel: number | null; code: string }[] | null;
} | null | undefined;

function renglonDe(grupo: CapturaDelHistorial[], vivasDelNivel: CapturaPropia[], corregida: boolean, enOtrosNiveles: boolean): RenglonDelHistorial {
  const recientes = [...grupo].sort((a, b) => b.ts - a.ts);
  const base = recientes[0];
  const unidades = new Set(vivasDelNivel.map((v) => v.unit ?? ''));
  const partes = vivasDelNivel.map((c) => c.cantidad);
  // `[ICR.13+13.E4]` El nombre y el SKU de cualquiera de sus capturas (la más reciente que los tenga).
  const conNombre = recientes.find((x) => nombreDelProducto(x)) ?? base;
  const sku = primero(recientes.map((x) => x.sku));
  return {
    base,
    producto: productoDelRenglon({ nombre: conNombre.nombre, sku, barcode: base.barcode }),
    total: vivasDelNivel.length ? +partes.reduce((a, b) => a + b, 0).toFixed(3) : null,
    partes,
    ultima: vivasDelNivel.length ? vivasDelNivel[vivasDelNivel.length - 1] : null,
    slot: base.capture_pass === null ? 'sin_fase' : `count_${base.capture_pass}`,
    ts: new Date(base.ts),
    corregida,
    unidad: vivasDelNivel.length && unidades.size === 1 ? vivasDelNivel[0].unit : null,
    mezcla: unidades.size > 1,
    noHay: vivasDelNivel.length > 0 && vivasDelNivel.every((v) => v.noHay === true),
    enOtrosNiveles,
  };
}

/** El primer valor con texto, sin espacios sobrantes. */
function primero(xs: readonly (string | null | undefined)[]): string | null {
  for (const x of xs) {
    const t = (x ?? '').trim();
    if (t) return t;
  }
  return null;
}

/**
 * ⭐ `[ICR.13+13.E11]` El rótulo de un grupo del FOLIO (sin anaquel en pantalla): anaquel y nivel por su nombre.
 * Lo que no se guardó al anotar se dice en palabras; nunca «?».
 */
export function rotuloEnElFolio(aisleId: string | null, binId: string | null, anaquel: string | null, nivel: string | null): string {
  if (aisleId === null) return 'Sin anaquel';
  if (!anaquel) return binId !== null && nivel ? 'Anaquel sin dato · nivel ' + nivel : 'Anaquel sin dato';
  if (binId === null) return anaquel + ' · sin nivel';
  return anaquel + ' · nivel ' + (nivel ?? 'sin dato');
}

/**
 * Lo anotado por esta persona en el anaquel y la vuelta actuales, partido por nivel. Sin anaquel
 * (`rack` nulo), todo lo anotado en el folio, partido por anaquel y nivel, lo más reciente arriba.
 */
export function historialDelAnaquel(
  capturas: readonly CapturaDelHistorial[],
  rack: RackDelHistorial,
  nivelActual: string | null,
): HistorialDelAnaquel {
  const delAnaquel = rack
    ? capturas.filter((c) => (c.aisle_id ?? null) === (rack.aisle_id ?? null) && c.capture_pass === rack.pass)
    : [...capturas];

  // Una identidad (producto × anaquel × vuelta) a la vez, con el pliegue del servidor.
  const identidades: CapturaDelHistorial[][] = [];
  for (const c of delAnaquel) {
    const g = identidades.find((x) => mismaIdentidad(x[0], c));
    if (g) g.push(c); else identidades.push([c]);
  }

  type Grupo = { aisle: string | null; bin: string | null; renglones: RenglonDelHistorial[]; lugares: CapturaDelHistorial[] };
  const grupos = new Map<string, Grupo>();
  const meter = (aisle: string | null, bin: string | null, r: RenglonDelHistorial, de: CapturaDelHistorial[]) => {
    const clave = `${aisle ?? ''}|${bin ?? ''}`;
    const g = grupos.get(clave) ?? { aisle, bin, renglones: [], lugares: [] };
    g.renglones.push(r);
    g.lugares.push(...de);
    grupos.set(clave, g);
  };
  let productos = 0;
  for (const grupo of identidades) {
    const ac = acumuladoPropio(grupo, grupo[0]);
    const corregida = grupo.some((x) => x.tipo === 'replace' && !x.deshecha);
    const aisle = grupo[0].aisle_id ?? null;
    if (!ac) {
      // Todo deshecho: un renglón tachado, en el nivel de su última captura.
      const ultimaDeTodas = [...grupo].sort((a, b) => b.ts - a.ts)[0];
      meter(aisle, ultimaDeTodas.bin_id ?? null, renglonDe(grupo, [], corregida, false), grupo);
      continue;
    }
    productos += 1;
    const bins = [...new Set(ac.vivas.map((v) => v.bin_id ?? null))];
    for (const bin of bins) {
      const vivasDelNivel = ac.vivas.filter((v) => (v.bin_id ?? null) === bin);
      const delNivel = grupo.filter((x) => (x.bin_id ?? null) === bin);
      meter(aisle, bin, renglonDe(delNivel, vivasDelNivel, corregida, bins.length > 1), delNivel);
    }
  }

  const orden = (rack?.niveles ?? []).map((n) => n.bin_id);
  // Lo más reciente primero: el lugar guardado de la captura más nueva manda.
  const lugarDe = (g: Grupo) => {
    const recientes = [...g.lugares].sort((a, b) => b.ts - a.ts);
    return { anaquel: primero(recientes.map((c) => c.anaquel)), nivel: primero(recientes.map((c) => c.nivel)) };
  };
  const rotulo = (g: Grupo): string => {
    const { anaquel, nivel } = lugarDe(g);
    if (!rack) return rotuloEnElFolio(g.aisle, g.bin, anaquel, nivel);
    if (g.bin === null) return 'Sin nivel';
    const i = orden.indexOf(g.bin);
    const n = i >= 0 ? rack.niveles?.[i] : null;
    if (n) return 'Nivel ' + (n.nivel ?? i + 1);
    // El nivel ya no está en el mapa del anaquel: el que se leyó al anotar, o se dice que no se sabe.
    return 'Nivel ' + (nivel ?? 'sin dato');
  };
  const peso = (bin: string | null): number => {
    if (bin !== null && bin === nivelActual) return -1;
    const i = bin === null ? -1 : orden.indexOf(bin);
    return i >= 0 ? i : orden.length + (bin === null ? 1 : 0);
  };
  const masReciente = (g: Grupo): number => Math.max(...g.renglones.map((r) => r.ts.getTime()));

  const niveles: NivelDelHistorial[] = [...grupos.entries()]
    .sort(([, a], [, b]) => (rack ? peso(a.bin) - peso(b.bin) : masReciente(b) - masReciente(a)))
    .map(([clave, g]) => ({
      clave,
      aisle_id: g.aisle,
      bin_id: g.bin,
      rotulo: rotulo(g),
      actual: !!rack && g.bin !== null && g.bin === nivelActual,
      sinEncabezado: !!rack && g.bin === null && grupos.size === 1,
      productos: g.renglones.filter((r) => r.total !== null).length,
      renglones: g.renglones.sort((a, b) => b.ts.getTime() - a.ts.getTime()),
    }));
  return { niveles, productos, renglones: niveles.reduce((s, g) => s + g.renglones.length, 0) };
}

/** «Lo anotado en TC06 · 7 productos» (sin anaquel: «en este folio»). */
export function tituloDelHistorial(codigoAnaquel: string | null | undefined, productos: number): string {
  const donde = codigoAnaquel ? 'en ' + codigoAnaquel : 'en este folio';
  return `Lo anotado ${donde} · ${productos} ${productos === 1 ? 'producto' : 'productos'}`;
}

/** El rótulo del grupo: «Nivel 2 · aquí estás · 3 productos». */
export function rotuloDelGrupo(g: Pick<NivelDelHistorial, 'rotulo' | 'actual' | 'productos'>): string {
  return [g.rotulo, g.actual ? 'aquí estás' : null, `${g.productos} ${g.productos === 1 ? 'producto' : 'productos'}`]
    .filter(Boolean).join(' · ');
}

// ── ⭐ `[ICR.13+13.E4]` EL RENGLÓN DICE QUÉ PRODUCTO ES ──────────────────────────────────────────────────────
//
// Prueba 13+13 en Abastos (2026-12-08): «Lo anotado» mostraba el CÓDIGO DE BARRAS y la contadora no reconocía su
// historial. Al anotar sin el producto a la mano (red lenta, catálogo sin bajar) se guardaba `nombre = código`, y
// aunque después se supiera qué producto era, el renglón no cambiaba. PM: «mostremos sku y nombre».

/** Lo que guarda una captura anotada «sin nombre» (`[ICR.Z1.17]`). */
export const SIN_NOMBRE = 'Sin nombre';
const ES_CODIGO = /^\d{6,14}$/;

/**
 * El nombre que la persona reconoce, o `null` si lo guardado no es un nombre: vacío, «Sin nombre», el propio
 * código, o puros dígitos (lo anotado antes del 2026-12-08 guardaba el código como nombre).
 */
export function nombreDelProducto(c: Pick<CapturaPropia, 'nombre' | 'barcode'>): string | null {
  const n = (c.nombre ?? '').trim();
  if (!n || n === SIN_NOMBRE || ES_CODIGO.test(n)) return null;
  if (c.barcode && n === c.barcode.trim()) return null;
  return n;
}

/** Lo que pinta el renglón: el producto (nombre, o SKU, o el código rotulado como código) y debajo su SKU. */
export interface ProductoDelRenglon {
  principal: string;
  /** «SKU 10234» bajo el nombre; «Código 750…» bajo «Sin nombre». `null` = nada más que decir. */
  detalle: string | null;
}

export function productoDelRenglon(c: Pick<CapturaPropia, 'nombre' | 'sku' | 'barcode'>): ProductoDelRenglon {
  const nombre = nombreDelProducto(c);
  const sku = (c.sku ?? '').trim() || null;
  if (nombre) return { principal: nombre, detalle: sku ? 'SKU ' + sku : null };
  if (sku) return { principal: 'SKU ' + sku, detalle: null };
  const codigo = (c.barcode ?? '').trim();
  const sinNombre = (c.nombre ?? '').trim() === SIN_NOMBRE;
  if (codigo) {
    const rotulo = ES_CODIGO.test(codigo) ? 'Código ' + codigo : codigo;
    return sinNombre ? { principal: SIN_NOMBRE, detalle: rotulo } : { principal: rotulo, detalle: null };
  }
  return { principal: sinNombre ? SIN_NOMBRE : '—', detalle: null };
}

/** ¿Al renglón le falta decir qué producto es? Sin un nombre que la persona reconozca, o sin SKU. */
export function faltaIdentificar(c: Pick<CapturaPropia, 'nombre' | 'sku' | 'barcode'>): boolean {
  return !nombreDelProducto(c) || !(c.sku ?? '').trim();
}

/** ¿Es un código de barras (y no un nombre tecleado)? Sólo éstos se le preguntan al servidor. */
export function esCodigoDeBarras(codigo: string | null | undefined): boolean {
  return ES_CODIGO.test((codigo ?? '').trim());
}

/** Lo que se supo del producto de una captura (el catálogo, el servidor, el supervisor o la persona). */
export interface ProductoIdentificado {
  product_name: string | null;
  sku: string | null;
}

/**
 * ⭐ `[ICR.13+13.E4]` Completa nombre y SKU de las capturas a las que les faltan, con lo que `saber` diga de cada una.
 * Sólo RELLENA: nunca cambia un nombre o un SKU que ya había, ni el producto ni nada de la identidad (lo que suma,
 * reemplaza o deshace sigue igual). `null` = nada cambió (para no mover la señal en balde).
 */
export function completarLoAnotado<T extends CapturaPropia>(
  capturas: readonly T[],
  saber: (c: T) => ProductoIdentificado | null | undefined,
): T[] | null {
  let cambio = false;
  const out = capturas.map((c) => {
    if (!faltaIdentificar(c)) return c;
    const p = saber(c);
    if (!p) return c;
    const nombre = nombreDelProducto(c) ?? nombreDelProducto({ nombre: p.product_name, barcode: c.barcode });
    const sku = (c.sku ?? '').trim() || (p.sku ?? '').trim() || null;
    const n = { ...c, nombre: nombre ?? c.nombre, sku: sku ?? c.sku };
    if (n.nombre === c.nombre && n.sku === c.sku) return c;
    cambio = true;
    return n;
  });
  return cambio ? out : null;
}
