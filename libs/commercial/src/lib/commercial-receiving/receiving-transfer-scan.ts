import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { kdiiPorCodigo } from '../shared/kdii-lectura';
import { factorDeLaLectura, renglonQueRecibe, type LecturaConFactor, type RenglonEmbarcado } from './escaneo-con-factor';
import { parseTransferRef } from './receiving-transfer';

/**
 * `[PQ.193]` R2 — **Guardar una lectura del vale de traspaso y sumarla a su renglón** (anexo T §10.8, DT17–DT22).
 *
 * Cada lectura se resuelve con la regla de `escaneo-con-factor.ts` contra la ficha de Kepler del ORIGEN (DT17) y los
 * renglones del embarque (`analytics.erp_shipment_lines`, con `presentacion`/`factor_presentacion`), se guarda en
 * `commercial.receiving_scans` (DT22) y el renglón del vale queda con la SUMA de sus lecturas vivas (ley 12): no se le
 * suma encima, se recalcula. Todo en la transacción del que llama.
 *
 * Lo que no suma no escribe nada y se contesta con un error que la pantalla sabe leer:
 *  · `codigo_desconocido` (404): el código no está en la ficha del origen.
 *  · `codigo_ambiguo` (409): es de varios productos y el embarque no desempata (DT21); se escanea otra etiqueta.
 *  · `contar_a_mano` (409): no hay factor con que pasarlo a la unidad del renglón (DT19); la pantalla pide la cantidad
 *    en `unidad_del_renglon` y la manda como `line_qty`.
 */

export type OrigenGuardado = 'embarque' | 'unidad_del_renglon' | 'ficha' | 'a_mano' | 'sobrante';

/** Una lectura como quedó guardada. */
export interface LecturaGuardada {
  id: string;
  line_id: string;
  code: string;
  sku: string;
  unidad: string | null;
  peldano: string | null;
  factor: number;
  origen: OrigenGuardado;
  qty_units: number;
  /** El equivalente en la unidad del renglón: lo que sumó. */
  qty_line: number;
  line_unit: string | null;
  discrepa: boolean;
  created_at: string;
  undone_at: string | null;
  /** `true` si la llave ya existía: es un reintento y no sumó otra vez. */
  repetida: boolean;
}

export interface PedidoDeLectura {
  barcode: string;
  /** Cuántas de lo escaneado (1 por omisión). */
  qty: number;
  /** DT19: la cantidad en la unidad del renglón, dada a mano. */
  lineQty: number | null;
  clientUuid: string | null;
}

export interface ContextoDeLectura {
  userId: string | null;
  tenantId: string | null;
  /** El producto del catálogo de un SKU, para ligar el renglón (sin él la mercancía no entra al cerrar). */
  productoDe: (sku: string) => Promise<string | null>;
  /** La regla de discrepancia del vale (`ReceivingSessionService.discrepancyFor`). */
  discrepancia: (esperado: number, recibido: number, previa?: string) => string;
}

interface FilaLectura {
  id: string; line_id: string; code: string; sku: string; unidad: string | null; peldano: string | null;
  factor: string; origen: OrigenGuardado; qty_units: string; qty_line: string; line_unit: string | null;
  discrepa: boolean; created_at: Date | string; undone_at: Date | string | null;
}

const aLectura = (f: FilaLectura, repetida: boolean): LecturaGuardada => ({
  id: f.id, line_id: f.line_id, code: f.code, sku: f.sku, unidad: f.unidad, peldano: f.peldano,
  factor: Number(f.factor), origen: f.origen, qty_units: Number(f.qty_units), qty_line: Number(f.qty_line),
  line_unit: f.line_unit, discrepa: !!f.discrepa,
  created_at: new Date(f.created_at).toISOString(), undone_at: f.undone_at ? new Date(f.undone_at).toISOString() : null,
  repetida,
});

/** `[WMS-REC.19]` La lectura que ya guardó esta llave. `null` si no existe. */
export async function lecturaPorLlave(trx: Knex.Transaction, clientUuid: string): Promise<LecturaGuardada | null> {
  const f = (await trx('commercial.receiving_scans').where({ client_uuid: clientUuid }).first()) as FilaLectura | undefined;
  return f ? aLectura(f, true) : null;
}

async function renglonesDelEmbarque(
  trx: Knex.Transaction, tenantId: string | null, k: { origen: string; serie: number; folio: string },
): Promise<RenglonEmbarcado[]> {
  const rs: Array<{ sku: string; unidad: string | null; presentacion: string | null; factor_presentacion: string | null }> =
    await trx('analytics.erp_shipment_lines')
      .where({ tenant_id: tenantId, sucursal: k.origen, serie: k.serie, folio: k.folio })
      .whereRaw(`COALESCE(TRIM(unidad),'') <> 'SER'`)
      .select('sku', 'unidad', 'presentacion', 'factor_presentacion');
  return rs.map((r) => ({
    sku: String(r.sku), unidad: r.unidad, presentacion: r.presentacion,
    factor: r.factor_presentacion == null ? null : Number(r.factor_presentacion),
  }));
}

const aMano = (r: Extract<LecturaConFactor, { sku: string }>, motivo: string, unidadDelRenglon: string | null): ConflictException =>
  new ConflictException({
    statusCode: 409,
    error: 'contar_a_mano',
    motivo,
    sku: r.sku,
    unidad: r.unidad,
    unidad_del_renglon: unidadDelRenglon,
    message: unidadDelRenglon
      ? `No sé cuántas ${unidadDelRenglon} trae ${r.unidad ?? 'eso'} de ${r.sku}: escribe la cantidad en ${unidadDelRenglon}.`
      : `${r.sku} viene en el embarque con dos unidades distintas: cuéntalo en el renglón.`,
  });

/** Lo que se va a guardar, decidido antes de tocar el renglón. */
interface Plan {
  sku: string; peldano: string | null; unidad: string | null; factor: number; origen: OrigenGuardado;
  qtyUnits: number; lineUnit: string | null; discrepa: boolean; sobrante: boolean;
}

function planDe(r: LecturaConFactor, p: PedidoDeLectura, origen: string): Plan {
  if (r.tipo === 'desconocido')
    throw new NotFoundException({
      statusCode: 404, error: 'codigo_desconocido',
      message: `El código ${p.barcode} no está en la ficha de Kepler de la sucursal ${origen}, que embarcó.`,
    });
  if (r.tipo === 'ambiguo')
    throw new ConflictException({
      statusCode: 409, error: 'codigo_ambiguo', candidatos: r.candidatos,
      message: 'Ese código es de varios productos y el embarque no dice cuál: escanea otra etiqueta.',
    });
  const unidadDelRenglon = r.tipo === 'fuera_del_embarque' ? r.unidadBase : r.unidadDelRenglon;
  const sobrante = r.tipo === 'fuera_del_embarque';

  // DT19: la cantidad a mano, en la unidad del renglón.
  if (p.lineQty != null) {
    if (!unidadDelRenglon) throw aMano(r, r.tipo === 'a_mano' ? r.motivo : 'sin_unidad', null);
    return {
      sku: r.sku, peldano: r.peldano, unidad: unidadDelRenglon, factor: 1, origen: 'a_mano', qtyUnits: p.lineQty,
      lineUnit: unidadDelRenglon, discrepa: r.tipo === 'suma' ? r.discrepa : false, sobrante,
    };
  }
  if (r.tipo === 'a_mano') throw aMano(r, r.motivo, r.unidadDelRenglon);
  if (r.tipo === 'fuera_del_embarque') {
    if (r.factorFicha == null) throw aMano(r, 'sin_factor', r.unidadBase);
    return {
      sku: r.sku, peldano: r.peldano, unidad: r.unidad, factor: r.factorFicha, origen: 'sobrante', qtyUnits: p.qty,
      lineUnit: r.unidadBase, discrepa: false, sobrante: true,
    };
  }
  return {
    sku: r.sku, peldano: r.peldano, unidad: r.unidad, factor: r.factor, origen: r.origen, qtyUnits: p.qty,
    lineUnit: r.unidadDelRenglon, discrepa: r.discrepa, sobrante: false,
  };
}

/** El renglón recibido = la suma de sus lecturas vivas (ley 12), con su discrepancia. */
async function recalcularRenglon(trx: Knex.Transaction, lineId: string, ctx: ContextoDeLectura, extra: Record<string, unknown> = {}): Promise<void> {
  const l = await trx('commercial.receiving_lines').where({ id: lineId }).first('expected_qty', 'discrepancy_kind');
  const { rows } = await trx.raw(
    `SELECT coalesce(sum(qty_line), 0)::text AS s FROM commercial.receiving_scans WHERE line_id = ? AND undone_at IS NULL`,
    [lineId],
  );
  const recibido = Number(rows[0].s);
  await trx('commercial.receiving_lines').where({ id: lineId }).update({
    ...extra,
    received_qty: recibido,
    discrepancy_kind: ctx.discrepancia(Number(l.expected_qty), recibido, l.discrepancy_kind),
    updated_at: trx.fn.now(),
  });
}

/**
 * Guarda una lectura del vale de traspaso `sesion` y recalcula su renglón. Lanza (sin escribir) cuando no suma.
 * El que llama ya comprobó que el vale existe, está abierto y es `erp_transfer`.
 */
export async function registrarLectura(
  trx: Knex.Transaction,
  sesion: { id: string; source_ref: string | null },
  p: PedidoDeLectura,
  ctx: ContextoDeLectura,
): Promise<LecturaGuardada> {
  const k = parseTransferRef(sesion.source_ref);
  if (!k) throw new BadRequestException('El vale no es de un traspaso');
  if (p.clientUuid) {
    const ya = await lecturaPorLlave(trx, p.clientUuid);
    if (ya) return ya;
  }
  const codigo = p.barcode.trim();
  const renglones = await renglonesDelEmbarque(trx, ctx.tenantId, k);
  const filas = await kdiiPorCodigo(trx, k.origen, codigo);
  const plan = planDe(factorDeLaLectura(codigo, filas, renglones), p, k.origen);

  // El renglón: el que más le falta entre los de ese SKU; un sobrante usa (o abre) el suyo.
  const suyos: Array<{ id: string; expected_qty: string; received_qty: string; product_id: string | null }> =
    await trx('commercial.receiving_lines')
      .where({ session_id: sesion.id })
      .whereRaw('UPPER(TRIM(expected_sku)) = UPPER(TRIM(?))', [plan.sku])
      .orderBy('created_at')
      .orderBy('id')
      .forUpdate()
      .select('id', 'expected_qty', 'received_qty', 'product_id');
  const productId = suyos.find((l) => l.product_id)?.product_id ?? (await ctx.productoDe(plan.sku));
  let lineId = plan.sobrante ? (suyos[0]?.id ?? null) : renglonQueRecibe(suyos);
  if (!lineId) {
    const [nuevo] = await trx('commercial.receiving_lines')
      .insert({
        tenant_id: trx.raw('public.current_tenant_id()'),
        session_id: sesion.id,
        product_id: productId,
        expected_sku: plan.sku,
        expected_qty: 0,
        received_qty: 0,
        discrepancy_kind: 'sobrante',
      })
      .returning('id');
    lineId = String(nuevo.id ?? nuevo);
  }

  const [fila] = (await trx('commercial.receiving_scans')
    .insert({
      tenant_id: trx.raw('public.current_tenant_id()'),
      session_id: sesion.id,
      line_id: lineId,
      code: codigo.slice(0, 64),
      sku: plan.sku,
      unidad: plan.unidad,
      peldano: plan.peldano,
      factor: plan.factor,
      origen: plan.origen,
      qty_units: plan.qtyUnits,
      qty_line: trx.raw('round(?::numeric * ?::numeric, 3)', [plan.qtyUnits, plan.factor]),
      line_unit: plan.lineUnit,
      discrepa: plan.discrepa,
      ...(p.clientUuid ? { client_uuid: p.clientUuid } : {}),
      created_by: ctx.userId,
    })
    .returning('*')) as FilaLectura[];

  await recalcularRenglon(trx, lineId, ctx, { product_id: productId, barcode_scanned: codigo.slice(0, 80) });
  return aLectura(fila, false);
}

/** Deshace una lectura: queda marcada con quién y cuándo, y su renglón se recalcula. No se borra. */
export async function deshacerLectura(
  trx: Knex.Transaction, sesionId: string, scanId: string, ctx: ContextoDeLectura,
): Promise<LecturaGuardada> {
  const previa = await trx('commercial.receiving_scans').where({ id: scanId, session_id: sesionId }).first('line_id');
  if (!previa) throw new NotFoundException('Esa lectura no es de este vale');
  // El mismo orden de candados que al registrar: primero el renglón, luego la lectura.
  await trx('commercial.receiving_lines').where({ id: previa.line_id }).forUpdate().first('id');
  const f = (await trx('commercial.receiving_scans').where({ id: scanId }).forUpdate().first()) as FilaLectura;
  if (f.undone_at) throw new ConflictException('Esa lectura ya se deshizo.');
  const [hecha] = (await trx('commercial.receiving_scans')
    .where({ id: scanId })
    .update({ undone_at: trx.fn.now(), undone_by: ctx.userId })
    .returning('*')) as FilaLectura[];
  await recalcularRenglon(trx, f.line_id, ctx);
  return aLectura(hecha, false);
}

/** ¿El renglón ya se cuenta por lecturas? Entonces un ajuste a mano del total se perdería en la siguiente lectura. */
export async function renglonConLecturas(trx: Knex.Transaction, lineId: string): Promise<boolean> {
  const f = await trx('commercial.receiving_scans').where({ line_id: lineId }).whereNull('undone_at').first('id');
  return !!f;
}
