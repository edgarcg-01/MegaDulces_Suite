import type { Resolucion } from '@megadulces/platform-core';

import { diferenciasConElVale, renglonesConCantidad, type RecibidoDelVale, type RenglonDelVale, type ResultadoOrden } from './kepler-orden-entrada';

/**
 * `[PQ.112.6]` — **Las reglas de la bandeja de la orden de entrada, puras** (E4b, anexo R §9b, ficha de E4).
 *
 * «Cerrar recepción» (DR30) encola UNA fila por OC en `commercial.purchase_entry_kepler_writes`, en la misma transacción,
 * con lo recibido por producto en unidad base. La pasada del worker la toma, busca el vale `X-A-37` de esa OC en Kepler,
 * lo cuadra contra lo recibido (DR31) y escribe la orden con `escribirOrdenEntrada`. Lo que decide aquí: cuánto se
 * recibió de cada producto, si cuadra con el vale, qué toma la pasada y qué estado deja cada resultado. El servicio sólo
 * lee, llama y guarda. Modelo: `recepcion-traspaso-kepler.pasada.ts` (PQ.189), con los mismos estados más `a_mano`.
 *
 * ── Qué se reintenta ────────────────────────────────────────────────────────────────────────────────────────
 *  · `pendiente` y `apagado`: sí. `en_duda` (el escritor lanzó o se perdió la respuesta): sí, hasta `MAX_EN_DUDA`; el
 *    escritor es idempotente por el vale (`ordenDelVale`), así que repetirlo no escribe dos órdenes.
 *  · `escribiendo` que lleva más de `MINUTOS_ESCRIBIENDO` sin cambiar: el proceso murió a media escritura.
 *  · `rechazado` y `a_mano`: no, lo ve una persona. `escrito` no se toca más.
 *  · Sin vale capturado: se queda `pendiente` sin gastar intentos (la Suite lo dice y espera).
 */

export const TIPO_INTERRUPTOR = 'orden_entrada';
export const ESTADOS = ['pendiente', 'escribiendo', 'escrito', 'rechazado', 'en_duda', 'apagado', 'a_mano'] as const;
export type EstadoOrdenKepler = (typeof ESTADOS)[number];
export const MAX_INTENTOS = 5;
export const MAX_EN_DUDA = 10;
export const MINUTOS_ESCRIBIENDO = 10;

// ── 1. Lo recibido, al cerrar ──────────────────────────────────────────────────────────────────────────────

/** Un renglón vigente de lo recibido de la OC (`receiving_scan_lines`), con las piezas de sus cajas vigentes. */
export interface RenglonRecibidoDeLaOc {
  sku: string;
  sueltas: string | number;
  kilos: string | number | null;
  /** Σ `uxc` de sus cajas vigentes (`receiving_boxes`), en unidad base. */
  piezasEnCajas: string | number;
}

/** Lo recibido de un producto en unidad base: lo que va en `received` de la bandeja. */
export interface RecibidoDelProducto {
  sku: string;
  cantidad: number;
}

const clave = (s: string): string => String(s ?? '').trim().toUpperCase();
/** Milésimas: las columnas de origen son `numeric(…,3)`; sumar en enteros no arrastra el error del double. */
const aMilesimas = (x: string | number | null): number | null => {
  if (x == null || x === '') return 0;
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : null;
};

/** Suma lo recibido por producto. Un renglón ilegible frena el cierre (no se manda a Kepler una cantidad adivinada). */
export function recibidoPorProducto(filas: readonly RenglonRecibidoDeLaOc[]): Resolucion<RecibidoDelProducto[]> {
  const total = new Map<string, number>();
  for (const f of filas) {
    const k = clave(f.sku);
    if (!k) return { ok: false, motivo: 'Un renglón recibido no trae producto' };
    const partes = [f.sueltas, f.kilos, f.piezasEnCajas].map(aMilesimas);
    if (partes.some((p) => p == null)) return { ok: false, motivo: `Lo recibido de ${k} trae una cantidad ilegible` };
    total.set(k, (total.get(k) ?? 0) + (partes as number[]).reduce((a, b) => a + b, 0));
  }
  const out = [...total].filter(([, m]) => m > 0).map(([sku, m]) => ({ sku, cantidad: m / 1000 })).sort((a, b) => a.sku.localeCompare(b.sku));
  if (!out.length) return { ok: false, motivo: 'No hay nada recibido en esta OC: no hay orden de entrada que escribir' };
  return { ok: true, valor: out };
}

/** DR15: la caducidad más próxima de las cajas (`YYYY-MM-DD`), o `null` si ninguna trae. */
export function caducidadMasProxima(fechas: ReadonlyArray<string | null | undefined>): string | null {
  const validas = fechas.filter((f): f is string => !!f && /^\d{4}-\d{2}-\d{2}$/.test(f));
  return validas.length ? validas.reduce((a, b) => (a < b ? a : b)) : null;
}

// ── 2. Contra el vale ──────────────────────────────────────────────────────────────────────────────────────

/**
 * DR31: lo recibido por producto, puesto en los renglones del vale; o las diferencias en llano. Un producto que el vale
 * trae en dos renglones no se reparte (no se sabe cómo lo haría Kepler): es diferencia y se captura a mano. Los renglones
 * en cero del vale no cuentan: Kepler tampoco los pasa a la orden.
 */
export function cuadrarConElVale(delVale: readonly RenglonDelVale[], recibido: readonly RecibidoDelProducto[]): { ok: true; valor: RecibidoDelVale[] } | { ok: false; diferencias: string[] } {
  const vale = renglonesConCantidad(delVale);
  const diferencias: string[] = [];
  const renglonDe = new Map<string, number>();
  for (const r of vale) {
    const k = clave(r.sku);
    if (renglonDe.has(k)) diferencias.push(`${k}: el vale lo trae en dos renglones`);
    else renglonDe.set(k, r.renglon);
  }
  const puestos: RecibidoDelVale[] = [];
  for (const p of recibido) {
    const renglon = renglonDe.get(clave(p.sku));
    if (renglon == null) diferencias.push(`${clave(p.sku)}: se recibieron ${p.cantidad} y el vale no lo trae`);
    else puestos.push({ renglon, cantidad: p.cantidad });
  }
  diferencias.push(...diferenciasConElVale(vale, puestos));
  return diferencias.length ? { ok: false, diferencias } : { ok: true, valor: puestos.sort((a, b) => a.renglon - b.renglon) };
}

// ── 3. Qué toma la pasada y qué estado deja ───────────────────────────────────────────────────────────────

export interface FilaOrdenKepler {
  id: string;
  status: EstadoOrdenKepler;
  attempts: number;
  /** ISO. */
  updated_at: string;
  /** ISO: cuándo se cerró la recepción (el orden de la pasada). */
  closed_at: string;
}

const minutosEntre = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 60_000;

export function retomable(f: Pick<FilaOrdenKepler, 'status' | 'updated_at' | 'attempts'>, ahora: string): boolean {
  switch (f.status) {
    case 'pendiente': case 'apagado': return true;
    case 'en_duda': return f.attempts < MAX_EN_DUDA;
    case 'escribiendo': return minutosEntre(f.updated_at, ahora) > MINUTOS_ESCRIBIENDO;
    default: return false;
  }
}

/** Lo que toma la pasada, de la recepción cerrada más vieja a la más nueva. */
export function candidatosDeLaPasada<T extends FilaOrdenKepler>(filas: readonly T[], ahora: string): T[] {
  return filas.filter((f) => retomable(f, ahora)).sort((a, b) => a.closed_at.localeCompare(b.closed_at) || a.id.localeCompare(b.id));
}

/** Los vales `X-A-37` de la OC en Kepler, con su estado (`kdm1.c43`). */
export interface ValeDeLaOc { serie: number; folio: string; estado: string }

/**
 * ¿Contra qué vale se escribe? Uno abierto (`N`): ése. Ninguno: se espera a que Recepción lo capture. Más de uno abierto:
 * la Suite no elige, a mano. Sólo cerrados: ya se convirtió (el escritor lo reconoce por `ordenDelVale` si es éste). Un vale
 * cancelado (`C`) no cuenta: en la 01 son 123 de los 776 vales de 120 días, y si es el único se espera a que capturen otro.
 */
export function valeParaEscribir(todos: readonly ValeDeLaOc[]): { estado: 'vale'; vale: ValeDeLaOc } | { estado: 'esperar' | 'a_mano'; motivo: string } {
  const vales = todos.filter((v) => v.estado !== 'C');
  if (!vales.length) return { estado: 'esperar', motivo: 'Recepción todavía no captura el vale de esta OC en Kepler: se escribe cuando esté' };
  const abiertos = vales.filter((v) => v.estado === 'N');
  if (abiertos.length === 1) return { estado: 'vale', vale: abiertos[0] };
  if (abiertos.length > 1) return { estado: 'a_mano', motivo: `La OC tiene ${abiertos.length} vales abiertos (${abiertos.map((v) => v.folio).join(', ')}): la Suite no elige, se captura a mano` };
  if (vales.length === 1) return { estado: 'vale', vale: vales[0] };
  return { estado: 'a_mano', motivo: `La OC tiene ${vales.length} vales y ninguno abierto: se revisa a mano` };
}

/** Los campos que el servicio escribe en la fila. Lo que no viene, no cambia. */
export interface CamposDelResultado {
  status: EstadoOrdenKepler;
  note: string;
  attempts?: number;
  voucher_series?: number;
  voucher_folio?: string;
  entry_folio?: string;
  entry_captured_by?: string;
  entry_written_at?: string;
}

/**
 * El estado que deja un intento. `lanzo`: el escritor lanzó (la transacción se deshizo, o se perdió la respuesta del
 * COMMIT): `en_duda`, y la siguiente pasada lo repite sin riesgo porque el escritor busca primero la orden del vale.
 */
export function camposDelResultado(
  vale: ValeDeLaOc, res: ResultadoOrden | { lanzo: string }, intento: number, ahora: string,
): CamposDelResultado {
  const delVale = { voucher_series: vale.serie, voucher_folio: vale.folio };
  if ('lanzo' in res) {
    return { status: 'en_duda', attempts: intento, ...delVale, note: `Kepler no completó la orden (${res.lanzo}): se vuelve a intentar; si ya llegó, se reconoce por el vale` };
  }
  if (res.ok) {
    const quien = res.capturo === 'SUITE' ? 'la Suite' : `${res.capturo || 'alguien'} en Kepler`;
    return {
      status: 'escrito', attempts: intento, ...delVale, entry_folio: res.folio, entry_captured_by: res.capturo || 'desconocido', entry_written_at: ahora,
      note: res.yaExistia ? `El vale ${vale.folio} ya tenía la orden XA40-${res.folio}, capturada por ${quien}` : `Orden de entrada XA40-${res.folio} escrita contra el vale ${vale.folio}`,
    };
  }
  if (!res.reintentable) return { status: 'a_mano', attempts: intento, ...delVale, note: res.motivo };
  if (intento < MAX_INTENTOS) return { status: 'pendiente', attempts: intento, ...delVale, note: `${res.motivo} (intento ${intento} de ${MAX_INTENTOS})` };
  return { status: 'rechazado', attempts: intento, ...delVale, note: res.motivo };
}

// ── 4. Un intento entero de la pasada (E4d) ───────────────────────────────────────────────────────────────

/**
 * Lo que devuelve el adaptador al Kepler vivo: no llegó a un vale (esperar a que Recepción lo capture, o varios vales:
 * a mano), no se conectó, o llegó a un vale y el escritor contestó (o lanzó). `noCuadra`: los renglones del vale VIVO contra los
 * que lo recibido no cuadró; con ellos la diferencia se pasa a Compras (`[PQ.112.19]`).
 */
export type IntentoDeOrden =
  | { tipo: 'sin_vale'; caso: 'esperar' | 'a_mano'; motivo: string }
  | { tipo: 'no_conecta'; motivo: string; reintentable: boolean }
  | { tipo: 'vale'; vale: ValeDeLaOc; res: ResultadoOrden | { lanzo: string }; noCuadra?: RenglonDelVale[] };

/**
 * El estado que deja un intento. Esperar el vale NO gasta intentos (`attempts` vuelve al de antes del reclamo): la
 * Suite espera a Recepción sin acercarse al tope de intentos. Kepler que no contesta sí los gasta, hasta `MAX_INTENTOS`.
 */
export function camposDelIntento(i: IntentoDeOrden, intento: number, intentosAntes: number, ahora: string): CamposDelResultado {
  switch (i.tipo) {
    case 'vale':
      return camposDelResultado(i.vale, i.res, intento, ahora);
    case 'sin_vale':
      return i.caso === 'esperar'
        ? { status: 'pendiente', attempts: intentosAntes, note: i.motivo }
        : { status: 'a_mano', attempts: intento, note: i.motivo };
    case 'no_conecta':
      if (!i.reintentable) return { status: 'rechazado', attempts: intento, note: i.motivo };
      return intento < MAX_INTENTOS
        ? { status: 'pendiente', attempts: intento, note: `${i.motivo} (intento ${intento} de ${MAX_INTENTOS})` }
        : { status: 'rechazado', attempts: intento, note: i.motivo };
  }
}

/** Cuántas órdenes puede escribir hoy la sucursal: `null` = sin tope. */
export function disponiblesHoy(tope: number | null, escritasHoy: number): number {
  return tope == null ? Number.POSITIVE_INFINITY : Math.max(0, tope - escritasHoy);
}

/** Un producto de lo recibido con su acumulado de entradas en Kepler (`kdik.c5`, `null` sin ficha) y la suma de su kardex. */
export interface AcumuladoDelProducto { sku: string; acumulado: number | null; kardex: number }

/**
 * Los productos cuyo acumulado de entradas ya no es la suma de su kardex (anexo R §3g). En una sucursal medida sin
 * reinicio (`reinicia_acumulados = false`) esto es la red: si Kepler empezara a reiniciar, el primer producto reiniciado
 * deja de cuadrar y la OC se va a mano en vez de escribir encima. Sin ficha también se va a mano.
 */
export function acumuladosQueNoCuadran(productos: readonly AcumuladoDelProducto[]): string[] {
  const fuera: string[] = [];
  for (const p of productos) {
    if (p.acumulado == null || !Number.isFinite(p.acumulado)) fuera.push(`${p.sku}: sin ficha de costo en Kepler`);
    else if (!Number.isFinite(p.kardex) || Math.abs(p.acumulado - p.kardex) >= 0.001) fuera.push(`${p.sku}: sus entradas acumuladas no son la suma de su kardex`);
  }
  return fuera;
}
