import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { kdiiPorCodigo } from '../shared/kdii-lectura';
import { factorDeLaLectura, renglonQueRecibe, type LecturaConFactor, type RenglonEmbarcado } from './escaneo-con-factor';
import { parseTransferRef, transferRef, type TransferKey } from './receiving-transfer';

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

export interface FilaLectura {
  id: string; line_id: string; code: string; sku: string; unidad: string | null; peldano: string | null;
  factor: string; origen: OrigenGuardado; qty_units: string; qty_line: string; line_unit: string | null;
  discrepa: boolean; created_at: Date | string; undone_at: Date | string | null;
  /** `[PQ.199]` La caja cuya etiqueta se leyó; `null` si fue por código de producto. */
  box_id?: string | null;
}

const aLectura = (f: FilaLectura, repetida: boolean): LecturaGuardada => ({
  id: f.id, line_id: f.line_id, code: f.code, sku: f.sku, unidad: f.unidad, peldano: f.peldano,
  factor: Number(f.factor), origen: f.origen, qty_units: Number(f.qty_units), qty_line: Number(f.qty_line),
  line_unit: f.line_unit, discrepa: !!f.discrepa,
  created_at: new Date(f.created_at).toISOString(), undone_at: f.undone_at ? new Date(f.undone_at).toISOString() : null,
  repetida,
});

/** `[WMS-REC.19]` La lectura que ya guardó esta llave. `null` si no existe. En una carga puede venir en partes (PQ.190): la primera. */
export async function lecturaPorLlave(trx: Knex.Transaction, clientUuid: string): Promise<LecturaGuardada | null> {
  const f = (await trx('commercial.receiving_scans').where({ client_uuid: clientUuid }).orderBy('part').first()) as FilaLectura | undefined;
  return f ? aLectura(f, true) : null;
}

/** Los renglones de uno o varios embarques, por su referencia (`transferRef`). Los `SER` no son mercancía. */
export async function renglonesDeEmbarques(
  trx: Knex.Transaction, tenantId: string | null, llaves: TransferKey[],
): Promise<Map<string, RenglonEmbarcado[]>> {
  const out = new Map<string, RenglonEmbarcado[]>(llaves.map((k) => [transferRef(k), []]));
  if (!llaves.length) return out;
  const rs: Array<{
    sucursal: string; serie: number; folio: string; sku: string; unidad: string | null; presentacion: string | null; factor_presentacion: string | null;
  }> = await trx('analytics.erp_shipment_lines')
    .where({ tenant_id: tenantId })
    .whereIn(['sucursal', 'serie', 'folio'], llaves.map((k) => [k.origen, k.serie, k.folio]))
    .whereRaw(`COALESCE(TRIM(unidad),'') <> 'SER'`)
    .select('sucursal', 'serie', 'folio', 'sku', 'unidad', 'presentacion', 'factor_presentacion');
  for (const r of rs)
    out.get(transferRef({ origen: r.sucursal, serie: r.serie, folio: r.folio }))?.push({
      sku: String(r.sku), unidad: r.unidad, presentacion: r.presentacion,
      factor: r.factor_presentacion == null ? null : Number(r.factor_presentacion),
    });
  return out;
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
export interface PlanDeLectura {
  sku: string; peldano: string | null; unidad: string | null; factor: number; origen: OrigenGuardado;
  qtyUnits: number; lineUnit: string | null; discrepa: boolean; sobrante: boolean;
}

export function planDe(r: LecturaConFactor, p: Pick<PedidoDeLectura, 'barcode' | 'qty' | 'lineQty'>, origen: string): PlanDeLectura {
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
export async function recalcularRenglon(trx: Knex.Transaction, lineId: string, ctx: ContextoDeLectura, extra: Record<string, unknown> = {}): Promise<void> {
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

/** El renglón de un producto que el embarque no trae: lo esperado es cero. Lleva el nombre de la ficha, que es lo que se ve. */
export async function abrirRenglonSobrante(
  trx: Knex.Transaction, sesionId: string, r: { sku: string; nombre: string | null; productId: string | null },
): Promise<string> {
  const [nuevo] = await trx('commercial.receiving_lines')
    .insert({
      tenant_id: trx.raw('public.current_tenant_id()'),
      session_id: sesionId,
      product_id: r.productId,
      expected_sku: r.sku,
      expected_name: r.nombre,
      expected_qty: 0,
      received_qty: 0,
      discrepancy_kind: 'sobrante',
    })
    .returning('id');
  return String(nuevo.id ?? nuevo);
}

/** Escribe la fila de una lectura. No recalcula el renglón: lo hace quien llama, una vez por renglón. */
export async function insertarLectura(
  trx: Knex.Transaction,
  l: {
    sesionId: string; lineId: string; codigo: string; plan: PlanDeLectura; clientUuid: string | null; userId: string | null;
    /** `[PQ.190]` Parte de la lectura cuando se reparte entre embarques. Sin ella es la 1. */
    parte?: number;
    /** `[PQ.190]` La fila a la que sustituye al cambiar de embarque: conserva cuándo se leyó, hasta el microsegundo. */
    enLugarDe?: string;
    /** `[PQ.199]` La caja cuya etiqueta se leyó (DT40). */
    cajaId?: string | null;
  },
): Promise<FilaLectura> {
  const [fila] = (await trx('commercial.receiving_scans')
    .insert({
      tenant_id: trx.raw('public.current_tenant_id()'),
      session_id: l.sesionId,
      line_id: l.lineId,
      code: l.codigo.slice(0, 64),
      sku: l.plan.sku,
      unidad: l.plan.unidad,
      peldano: l.plan.peldano,
      factor: l.plan.factor,
      origen: l.plan.origen,
      qty_units: l.plan.qtyUnits,
      qty_line: trx.raw('round(?::numeric * ?::numeric, 3)', [l.plan.qtyUnits, l.plan.factor]),
      line_unit: l.plan.lineUnit,
      discrepa: l.plan.discrepa,
      ...(l.clientUuid ? { client_uuid: l.clientUuid } : {}),
      ...(l.parte && l.parte > 1 ? { part: l.parte } : {}),
      ...(l.cajaId ? { box_id: l.cajaId } : {}),
      ...(l.enLugarDe ? { created_at: trx.raw('(SELECT o.created_at FROM commercial.receiving_scans o WHERE o.id = ?)', [l.enLugarDe]) } : {}),
      created_by: l.userId,
    })
    .returning('*')) as FilaLectura[];
  return fila;
}

/**
 * `[PQ.190]` Lo recibido escribiendo la cantidad en el renglón se vuelve una lectura a mano, antes de la primera lectura.
 * Sin esto se perdía: el renglón vale la suma de sus lecturas. No lleva llave ni persona (el renglón no guarda quién lo
 * escribió). Quien llama ya tiene el candado de los renglones. Los que no traen SKU no se cuentan por lecturas: no se tocan.
 */
export async function guardarLoEscrito(
  trx: Knex.Transaction, tenantId: string | null,
  renglones: Array<{ id: string; session_id: string; expected_sku: string | null; received_qty: string; llave: TransferKey }>,
): Promise<void> {
  const escritos = renglones.filter((r) => Number(r.received_qty) > 0 && r.expected_sku?.trim());
  if (!escritos.length) return;
  const leidos: Array<{ line_id: string }> = await trx('commercial.receiving_scans')
    .whereIn('line_id', escritos.map((r) => r.id)).whereNull('undone_at').distinct('line_id');
  const conLecturas = new Set(leidos.map((x) => x.line_id));
  const faltan = escritos.filter((r) => !conLecturas.has(r.id));
  if (!faltan.length) return;
  const embarcado = await renglonesDeEmbarques(trx, tenantId, faltan.map((r) => r.llave));
  for (const r of faltan) {
    const sku = String(r.expected_sku).trim();
    const suyos = (embarcado.get(transferRef(r.llave)) ?? []).filter((x) => x.sku.trim().toUpperCase() === sku.toUpperCase());
    const unidades = new Set(suyos.map((x) => x.unidad?.trim()).filter(Boolean));
    const unidad = unidades.size === 1 ? String([...unidades][0]) : null;
    await insertarLectura(trx, {
      sesionId: r.session_id, lineId: r.id, codigo: sku, clientUuid: null, userId: null,
      plan: { sku, peldano: null, unidad, factor: 1, origen: 'a_mano', qtyUnits: Number(r.received_qty), lineUnit: unidad, discrepa: false, sobrante: false },
    });
  }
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
  const renglones = (await renglonesDeEmbarques(trx, ctx.tenantId, [k])).get(transferRef(k)) ?? [];
  const filas = await kdiiPorCodigo(trx, k.origen, codigo);
  const plan = planDe(factorDeLaLectura(codigo, filas, renglones), p, k.origen);

  // El renglón: el que más le falta entre los de ese SKU; un sobrante usa (o abre) el suyo.
  const suyos: Array<{ id: string; session_id: string; expected_sku: string | null; expected_qty: string; received_qty: string; product_id: string | null }> =
    await trx('commercial.receiving_lines')
      .where({ session_id: sesion.id })
      .whereRaw('UPPER(TRIM(expected_sku)) = UPPER(TRIM(?))', [plan.sku])
      .orderBy('created_at')
      .orderBy('id')
      .forUpdate()
      .select('id', 'session_id', 'expected_sku', 'expected_qty', 'received_qty', 'product_id');
  await guardarLoEscrito(trx, ctx.tenantId, suyos.map((l) => ({ ...l, llave: k })));
  const productId = suyos.find((l) => l.product_id)?.product_id ?? (await ctx.productoDe(plan.sku));
  let lineId = plan.sobrante ? (suyos[0]?.id ?? null) : renglonQueRecibe(suyos);
  if (!lineId)
    lineId = await abrirRenglonSobrante(trx, sesion.id, {
      sku: plan.sku, nombre: filas.find((f) => f.sku.trim() === plan.sku)?.nombre ?? null, productId,
    });
  const fila = await insertarLectura(trx, { sesionId: sesion.id, lineId, codigo, plan, clientUuid: p.clientUuid, userId: ctx.userId });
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
