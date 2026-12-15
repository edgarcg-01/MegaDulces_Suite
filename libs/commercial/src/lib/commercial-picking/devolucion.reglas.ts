import type { DevolucionBloqueo, DevolucionRenglonOrigen } from '@megadulces/contracts';

/**
 * `[GP.16]` Las reglas de la devolución de un pedido cancelado a medio camino (FASE_GP D25), puras (sin base): el
 * servicio lee los hechos, llama aquí y escribe lo decidido en UNA transacción. Cada una con su prueba en
 * `devolucion.reglas.spec.ts`.
 */

export type Decision = { ok: true } | { ok: false; status: 400 | 404 | 409; motivo: string };

/** El estatus vigente de Kepler de un pedido cancelado (lo devuelve `estatusVigenteSql`, GP.10.0). */
export const CANCELADO = 'CANCELADO';

// ─── Por regresar ─────────────────────────────────────────────────────────────────────────────

export interface HechosBloqueo {
  /** Estado de la ola del pedido (`en_surtido`, `surtida`, `cancelada`…) o null. */
  olaStatus: string | null;
  /** Estado del checado vivo (`en_checado`, `checado`) o null. */
  checadoStatus: string | null;
  /** Quién lo está checando (nombre), si aplica. */
  checadoPor: string | null;
}

/**
 * Lo que impide ABRIR la devolución todavía. Conservador: la devolución no le quita el trabajo a nadie que lo esté
 * haciendo; quien surte o checa lo suelta por el camino que ya existe (Fila de surtido · «Soltar» del checado).
 */
export function bloqueoDe(h: HechosBloqueo): { bloqueo: DevolucionBloqueo | null; texto: string | null } {
  if (h.olaStatus === 'en_surtido') {
    return { bloqueo: 'ola_en_surtido', texto: 'La ola sigue en surtido: quien coordina la cancela en la Fila de surtido y luego se regresa lo levantado.' };
  }
  if (h.checadoStatus === 'en_checado') {
    const quien = h.checadoPor ? `${h.checadoPor} lo está checando` : 'Alguien lo está checando';
    return { bloqueo: 'en_checado', texto: `${quien}: que lo suelte o lo termine antes de regresarlo.` };
  }
  return { bloqueo: null, texto: null };
}

export interface HechosAbrir {
  /** Estatus vigente en Kepler (null = el ODS no trae la cabecera). */
  estatusKepler: string | null;
  /** Si el pedido tiene algo en el piso (ola levantada, carreta, checado, posición o unidad). */
  enPiso: boolean;
  bloqueo: { bloqueo: DevolucionBloqueo | null; texto: string | null };
  /** La devolución que ya tiene el pedido (abierta o cerrada). */
  existente: { id: string } | null;
  /** La unidad en una carga TERMINADA en la que ya salió el pedido (eso ya no es devolución de piso). */
  salioEn: string | null;
}

export function decidirAbrir(h: HechosAbrir): (Decision & { accion?: 'abrir' }) | { ok: true; accion: 'ya_estaba'; id: string } {
  if (h.existente) return { ok: true, accion: 'ya_estaba', id: h.existente.id };
  if (h.estatusKepler == null) return { ok: false, status: 409, motivo: 'Kepler no trae ese pedido todavía: no se puede saber si está cancelado.' };
  if (h.estatusKepler !== CANCELADO) {
    return { ok: false, status: 409, motivo: `En Kepler ese pedido está ${h.estatusKepler}, no cancelado: no se regresa.` };
  }
  if (h.salioEn) return { ok: false, status: 409, motivo: `Ese pedido ya salió en la unidad ${h.salioEn}: no es una devolución de piso.` };
  if (!h.enPiso) return { ok: false, status: 409, motivo: 'Ese pedido no tiene nada en el piso: no hay qué regresar.' };
  if (h.bloqueo.bloqueo) return { ok: false, status: 409, motivo: h.bloqueo.texto ?? 'Todavía no se puede regresar.' };
  return { ok: true, accion: 'abrir' };
}

// ─── Los renglones, congelados al abrir ───────────────────────────────────────────────────────

/** Un producto del pedido con todo lo que el piso registró de él. Cantidades en la unidad base del surtido. */
export interface FilaPiso {
  product_id: string;
  sku: string | null;
  producto: string | null;
  unidad: string | null;
  lugar: string | null;
  /** Lo checado (en sus bultos) si hay checado; null si no se checó. */
  checado: number | null;
  /** Lo que el reparto de la ola le dio a ESTE pedido (sólo con la ola surtida). */
  asignado: number | null;
  /** Lo levantado del producto en la ola (de todos sus pedidos). */
  levantado: number | null;
}

export interface ContextoRenglones {
  hayChecado: boolean;
  olaSurtida: boolean;
  /** Cuántos pedidos trae la ola: con uno, lo levantado es todo de este pedido. */
  pedidosEnOla: number;
}

export interface RenglonNuevo {
  product_id: string;
  sku: string | null;
  producto: string | null;
  cantidad: number | null;
  unidad: string | null;
  lugar: string | null;
  origen: DevolucionRenglonOrigen;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const positivo = (v: number | null): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v) > 0 ? r3(Number(v)) : 0);

/**
 * Qué hay que regresar de cada producto. Kepler borró los renglones al cancelar, así que sale de lo que registró
 * el piso, de lo más cercano a la mercancía a lo más lejano:
 *  1. checado → lo que quedó en los bultos (`qty_checked`);
 *  2. ola surtida → lo que el reparto le dio a este pedido (`qty_allocated`);
 *  3. ola de UN pedido (cancelada o surtiéndose) → lo levantado del producto (`qty_picked`);
 *  4. ola de varios pedidos sin reparto → NO MEDIDO (`cantidad: null`, origen `sin_reparto`): se regresa lo que haya.
 * Lo que da 0 no es renglón (no hay nada que regresar). Ordenado por lugar y luego por clave, como se camina.
 */
export function renglonesDeDevolucion(filas: readonly FilaPiso[], c: ContextoRenglones): RenglonNuevo[] {
  const out: RenglonNuevo[] = [];
  for (const f of filas) {
    let cantidad: number | null;
    let origen: DevolucionRenglonOrigen;
    if (c.hayChecado) {
      cantidad = positivo(f.checado ?? 0);
      origen = 'checado';
    } else if (c.olaSurtida) {
      cantidad = positivo(f.asignado ?? 0);
      origen = 'surtido';
    } else if (c.pedidosEnOla === 1) {
      cantidad = positivo(f.levantado ?? 0);
      origen = 'levantado';
    } else {
      // Tanda sin reparto: si del producto no se levantó nada, no hay renglón; si sí, no se sabe cuánto es de éste.
      if (!(Number(f.levantado) > 0)) continue;
      cantidad = null;
      origen = 'sin_reparto';
    }
    if (cantidad === 0) continue;
    out.push({ product_id: f.product_id, sku: f.sku, producto: f.producto, cantidad, unidad: f.unidad, lugar: f.lugar, origen });
  }
  return out.sort((a, b) => (a.lugar ?? '￿').localeCompare(b.lugar ?? '￿') || (a.sku ?? '').localeCompare(b.sku ?? ''));
}

// ─── Resolver un renglón ──────────────────────────────────────────────────────────────────────

export interface HechosResolver {
  abierta: boolean;
  renglon: { resultado: 'regresado' | 'faltante' | null } | null;
  resultado: unknown;
  nota: unknown;
}

export type DecisionResolver =
  | { ok: true; accion: 'resolver' | 'ya_estaba'; resultado: 'regresado' | 'faltante'; nota: string | null }
  | { ok: false; status: 400 | 404 | 409; motivo: string };

export function decidirResolver(h: HechosResolver): DecisionResolver {
  if (!h.abierta) return { ok: false, status: 409, motivo: 'La devolución ya se cerró: no se cambia.' };
  if (!h.renglon) return { ok: false, status: 404, motivo: 'Ese renglón no es de esta devolución.' };
  if (h.resultado !== 'regresado' && h.resultado !== 'faltante') return { ok: false, status: 400, motivo: 'Di si se regresó o si faltó.' };
  const nota = typeof h.nota === 'string' && h.nota.trim() ? h.nota.trim().slice(0, 300) : null;
  if (h.resultado === 'faltante' && (!nota || nota.length < 3)) {
    return { ok: false, status: 400, motivo: 'Si faltó, escribe qué pasó (por ejemplo, «no estaba en la carreta»).' };
  }
  if (h.renglon.resultado === h.resultado) return { ok: true, accion: 'ya_estaba', resultado: h.resultado, nota };
  if (h.renglon.resultado) {
    return { ok: false, status: 409, motivo: `Ese renglón ya está marcado como ${h.renglon.resultado}: deshazlo primero.` };
  }
  return { ok: true, accion: 'resolver', resultado: h.resultado, nota };
}

export function decidirDeshacer(abierta: boolean, renglon: { resultado: string | null } | null): Decision & { accion?: 'deshacer' | 'ya_estaba' } {
  if (!abierta) return { ok: false, status: 409, motivo: 'La devolución ya se cerró: no se cambia.' };
  if (!renglon) return { ok: false, status: 404, motivo: 'Ese renglón no es de esta devolución.' };
  return { ok: true, accion: renglon.resultado ? 'deshacer' : 'ya_estaba' };
}

// ─── Etiquetas y cierre ───────────────────────────────────────────────────────────────────────

export function decidirEtiquetas(abierta: boolean, etiquetas: number, yaRetiradas: boolean): Decision & { accion?: 'retirar' | 'ya_estaba' } {
  if (!abierta) return { ok: false, status: 409, motivo: 'La devolución ya se cerró.' };
  if (etiquetas <= 0) return { ok: false, status: 409, motivo: 'Este pedido no se etiquetó: no hay etiquetas que retirar.' };
  return { ok: true, accion: yaRetiradas ? 'ya_estaba' : 'retirar' };
}

export interface HechosCierre {
  renglones: ReadonlyArray<{ producto: string | null; sku: string | null; resultado: 'regresado' | 'faltante' | null }>;
  etiquetas: number;
  etiquetasRetiradas: boolean;
}

/** Lo que falta para poder cerrar, en palabras. Vacío = se puede. */
export function faltanParaCerrar(h: HechosCierre): string[] {
  const faltan: string[] = [];
  const pendientes = h.renglones.filter((r) => !r.resultado);
  if (pendientes.length) {
    const nombres = pendientes.slice(0, 3).map((r) => r.producto ?? r.sku ?? 'producto').join(', ');
    faltan.push(`${pendientes.length === 1 ? 'Falta regresar 1 producto' : `Faltan regresar ${pendientes.length} productos`}: ${nombres}${pendientes.length > 3 ? '…' : ''}`);
  }
  if (h.etiquetas > 0 && !h.etiquetasRetiradas) {
    faltan.push(`Falta retirar ${h.etiquetas === 1 ? 'la etiqueta' : `las ${h.etiquetas} etiquetas`} de los bultos.`);
  }
  return faltan;
}

export function decidirCerrar(status: 'abierta' | 'cerrada', h: HechosCierre): Decision & { accion?: 'cerrar' | 'ya_estaba' } {
  if (status === 'cerrada') return { ok: true, accion: 'ya_estaba' };
  const faltan = faltanParaCerrar(h);
  if (faltan.length) return { ok: false, status: 409, motivo: faltan.join(' ') };
  return { ok: true, accion: 'cerrar' };
}

// ─── La guarda de la carga (GP.15): un pedido cancelado no se embarca ─────────────────────────

/**
 * «Terminar carga» (y asignar a una unidad) NO con un pedido cancelado en Kepler o en devolución: esos bultos se
 * regresan, no se embarcan. Dice cuáles, para que los quiten (o terminen su devolución).
 */
export function decidirSinCancelados(cancelados: readonly string[]): Decision {
  if (!cancelados.length) return { ok: true };
  const lista = [...new Set(cancelados)].join(', ');
  return {
    ok: false,
    status: 409,
    motivo: `${cancelados.length === 1 ? `${lista} está cancelado en Kepler` : `${lista} están cancelados en Kepler`}: sus bultos se regresan (Por regresar), no se embarcan. Bájalos y quítalos de la unidad.`,
  };
}
