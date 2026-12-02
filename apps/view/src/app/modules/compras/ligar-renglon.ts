import type { ReconcileResult, ReconciledLine } from './entradas.service';

/**
 * `[RE.92]` **Ligar a mano un renglón de la factura con su producto de Kepler** (Francisco, 2026-12-01): en
 * «Productos · factura vs Kepler», lo que el motor dejó en «Revisar» se confirma con ✓ o se rechaza con ✗ y
 * se elige el bueno; lo que quedó «Sin match» se elige de los renglones de Kepler que no ligaron. Lo elegido
 * se APRENDE (`POST /finance/goods-receipts/confirm-line` → `commercial.supplier_item_aliases`, el mismo
 * UPSERT que aprende al dar la factura por buena, `[RE.53]`): la próxima factura del proveedor lo resuelve sola.
 *
 * ⛔ Lo que `[RE.52]` quitó y por qué no vuelve: un botón «Aprender» en CADA renglón (14 botones naranjas) y uno
 * que, sobre un par cruzado, guardaba el error para siempre. Aquí: (1) sólo los renglones que PIDEN una
 * decisión llevan acción —«Cuadra» y «Agrupado» no—; (2) lo aprendido se puede CORREGIR con la misma ✗ (el
 * UPSERT reescribe el SKU de la equivalencia por código o por descripción); (3) nunca se confirma solo.
 *
 * Funciones puras: las ejerce `ligar-renglon.spec.ts`.
 */
export type AccionRenglon = 'confirmar' | 'cambiar' | 'elegir';

/** Qué se le ofrece a un renglón de la conciliación. */
export function accionesDeRenglon(l: Pick<ReconciledLine, 'status' | 'resolved_sku' | 'alias_hit' | 'kepler'>): AccionRenglon[] {
  // Sin producto de Kepler en ESTA entrada (también un alias que apunta a un SKU que la entrada no trae).
  if (l.status === 'sin_match' || !l.resolved_sku || !l.kepler) return ['elegir'];
  if (l.status === 'cuadra' || l.status === 'agrupado') return [];
  // Lo que ya aprendió una persona no se re-confirma: se corrige si está mal.
  if (l.alias_hit) return ['cambiar'];
  if (l.status === 'revisar') return ['confirmar', 'cambiar'];
  // «Difiere cantidad/precio» con un par propuesto por el motor: el producto casi siempre es el bueno y lo
  // que difiere es la cifra; no se ofrece cambiarlo para no sembrar botones (RE.52).
  return [];
}

export interface CandidatoKepler {
  linea: string;
  sku: string;
  nombre: string | null;
  cantidad: number;
  unidad: string | null;
  /** Descripción del renglón de la factura con que ya ligó (`null` = libre). */
  ligadoA: string | null;
}

/**
 * Los renglones de Kepler para elegir: primero los LIBRES (los que no ligaron con nada, «En Kepler sin renglón
 * en la remisión»), después los ya ligados a otro renglón (por si el motor cruzó dos), cada uno diciendo con
 * cuál. Nunca el renglón de Kepler con que ya está ligado éste (eso es lo que se rechazó) ni uno sin SKU.
 */
export function candidatosKepler(r: Pick<ReconcileResult, 'lines' | 'kepler_orphans'>, l: Pick<ReconciledLine, 'idx' | 'kepler'>): { libres: CandidatoKepler[]; ligados: CandidatoKepler[] } {
  const propia = l.kepler?.linea ?? null;
  const libres: CandidatoKepler[] = (r.kepler_orphans || [])
    .filter((o) => !!o.sku && o.linea !== propia)
    .map((o) => ({ linea: o.linea, sku: o.sku as string, nombre: o.nombre, cantidad: Number(o.cantidad) || 0, unidad: o.unidad, ligadoA: null }));
  const porLinea = new Map<string, CandidatoKepler>();
  for (const x of r.lines || []) {
    const k = x.kepler;
    if (!k || !k.sku || x.idx === l.idx || k.linea === propia) continue;
    const desc = x.remision?.descripcion || 'otro renglón';
    const ya = porLinea.get(k.linea);
    if (ya) { if (!(ya.ligadoA ?? '').includes(desc)) ya.ligadoA = `${ya.ligadoA} · ${desc}`; continue; }
    porLinea.set(k.linea, { linea: k.linea, sku: k.sku, nombre: k.nombre, cantidad: Number(k.cantidad) || 0, unidad: k.unidad, ligadoA: desc });
  }
  const orden = (a: CandidatoKepler, b: CandidatoKepler) => (Number(a.linea) || 0) - (Number(b.linea) || 0);
  return { libres: libres.sort(orden), ligados: [...porLinea.values()].sort(orden) };
}

/** Lo que manda la pantalla a `confirm-line` (el cuerpo que lee `confirmLineMatch`). */
export interface ConfirmarRenglonDto {
  proveedor_rfc: string;
  descripcion: string;
  sku: string;
  nombre_interno: string | null;
  unidad_proveedor: string | null;
  codigo_proveedor: string | null;
}

/** El mismo piso que `normCodigo` de la API (`CODIGO_MIN_LEN`): un código de 1–2 letras no identifica. */
const CODIGO_MIN = 3;
const normCodigo = (s: string | null | undefined): string | null => {
  const t = String(s ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  return t.length >= CODIGO_MIN ? t : null;
};

/**
 * El código del proveedor de este renglón, sólo si es ÚNICO en la factura: la misma guarda que `aprendibles`
 * (`[PQ.148]`) — un código que la factura repite en dos renglones no identifica a ninguno de los dos.
 */
export function codigoUnico(r: Pick<ReconcileResult, 'lines'>, l: Pick<ReconciledLine, 'remision'>): string | null {
  const k = normCodigo(l.remision?.sku_proveedor);
  if (!k) return null;
  const n = (r.lines || []).filter((x) => normCodigo(x.remision?.sku_proveedor) === k).length;
  return n === 1 ? k : null;
}

/**
 * El cuerpo para aprender «este renglón de la factura ES este producto», o por qué no se puede. Se aprende
 * bajo el RFC con que se concilió (el de la factura ligada o el de Kepler, `[PQ.150]`).
 */
export function payloadLigar(
  r: Pick<ReconcileResult, 'lines' | 'proveedor_rfc'>,
  l: Pick<ReconciledLine, 'remision'>,
  destino: { sku: string; nombre: string | null },
): { dto: ConfirmarRenglonDto; motivo?: undefined } | { dto?: undefined; motivo: string } {
  const rfc = (r.proveedor_rfc || '').trim().toUpperCase();
  if (!rfc) return { motivo: 'No se sabe el RFC del proveedor (Kepler no lo trae y no hay factura ligada): no hay bajo qué guardar lo aprendido.' };
  const descripcion = (l.remision?.descripcion || '').trim();
  if (!descripcion) return { motivo: 'El renglón de la factura no trae descripción: no hay qué aprender.' };
  const sku = (destino.sku || '').trim();
  if (!sku) return { motivo: 'Ese renglón de Kepler no tiene producto.' };
  return {
    dto: {
      proveedor_rfc: rfc,
      descripcion,
      sku,
      nombre_interno: destino.nombre ?? null,
      unidad_proveedor: (l.remision?.unidad || '').trim().toUpperCase() || null,
      codigo_proveedor: codigoUnico(r, l),
    },
  };
}
