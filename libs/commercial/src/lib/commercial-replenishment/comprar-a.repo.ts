/**
 * `[PQ.203]` «Se le compra a» contra la base: qué se ofrece en la mesa, qué se acepta al generar y cuál es el costo
 * de hoy de lo ya elegido. Las reglas son de `comprar-a.ts`; aquí se leen los datos y se frena (D57–D66).
 *
 * Sin Nest a propósito: `database/tests/test-newdb-comprar-a.js` corre ESTE código contra una base real.
 *
 * ⚠️ El código llega a prod antes que su migración: sin la tabla (`migracionLista`) nada de esto actúa y todo sale
 * como siempre. Lo mismo si la línea del producto no está encendida.
 */
import type { Knex } from 'knex';
import type {
  BuyFromCaptured, BuyFromCost, BuyFromCostIssue, BuyFromCostSource, BuyFromLineSupplier, BuyFromProduct, BuyFromReason, BuyFromReceipt, OpenSupplierLine,
} from '@megadulces/contracts';
import {
  CostoDelProveedor, costoDelProveedor, costoEnCaja, costoPorCaja, EntradaDeProducto, mismoNombre, MotivoPorRevisarEnCaja, postores, Propuesta, proponerProveedor,
} from './comprar-a';
import { entradasDeLineas, lineasEncendidas } from './comprar-a.lectura';
import { factoresDeCaja } from './factor-de-caja';
import { proveedorEsPedible } from './proveedor-no-pedible';

type Db = Knex | Knex.Transaction;
const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const esUuid = (x: unknown): x is string => typeof x === 'string' && UUID_RX.test(x);

export class ComprarAError extends Error {
  constructor(readonly tipo: 'invalida' | 'no_disponible', mensaje: string) { super(mensaje); }
}

/** Sólo se recuerda el SÍ: la migración puede llegar con el proceso ya corriendo. */
let lista = false;
export async function migracionLista(db: Db): Promise<boolean> {
  if (lista) return true;
  const r = await db.raw(
    `SELECT to_regclass('commercial.purchase_open_supplier_lines') IS NOT NULL AND EXISTS (
        SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial'
           AND table_name = 'purchase_requisition_lines' AND column_name = 'line_supplier_id') AS si`);
  return (lista = r?.rows?.[0]?.si === true);
}

interface ProductoDeLinea { id: string; sku: string; line: { supplier_id: string; code: string; name: string } }

export interface ContextoComprarA {
  /** Sólo los productos cuya línea está encendida. */
  productos: Map<string, ProductoDeLinea>;
  entradas: EntradaDeProducto[];
  /** Por `almacén|producto`. */
  factor: Map<string, number>;
  costoMesa: Map<string, number>;
  /** Fichas vivas de la Suite por clave de Kepler. */
  fichas: Map<string, { id: string; name: string }>;
  /** Lo último que se capturó, por producto. */
  capturados: Map<string, CostoRecordado[]>;
  hoy: string;
}

export interface CostoRecordado extends BuyFromCaptured { by_id: string | null }
/** Cuánto se sigue proponiendo un costo capturado, desde el día en que se tecleó (Edgar, 2026-12-29). */
export const DIAS_CAPTURADO = 30;

export interface ParProducto { product_id: string; warehouse_id: string }

async function leerProductos(db: Db, tenantId: string, ids: string[], lineas: string[]): Promise<ProductoDeLinea[]> {
  const { rows } = await db.raw(
    `SELECT p.id, btrim(p.sku) AS sku, s.id AS supplier_id, btrim(s.code) AS code, s.name
       FROM catalog.products p JOIN catalog.suppliers s ON s.tenant_id = p.tenant_id AND s.id = p.supplier_id
      WHERE p.tenant_id = ? AND p.id = ANY(?::uuid[]) AND p.supplier_id = ANY(?::uuid[])`, [tenantId, ids, lineas]);
  return (rows as Array<{ id: string; sku: string; supplier_id: string; code: string; name: string }>)
    .map((r) => ({ id: r.id, sku: r.sku, line: { supplier_id: r.supplier_id, code: r.code, name: r.name } }));
}

const mediana = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)];

/**
 * El factor de caja y el costo de la mesa por almacén. Donde la mesa no trae costo se usa el de las otras sucursales
 * (la mediana, llevada a la caja de aquí): sin eso, una entrada capturada por caja pasaba 24 veces arriba en 5 de 9.
 */
async function leerCostos(db: Db, tenantId: string, pares: readonly ParProducto[]): Promise<Pick<ContextoComprarA, 'factor' | 'costoMesa'>> {
  const plan = (await db('analytics.replenishment_plan').where({ tenant_id: tenantId })
    .whereIn('product_id', [...new Set(pares.map((p) => p.product_id))]).where('caja_cost', '>', 0)
    .select('warehouse_id', 'product_id', 'caja_cost')) as Array<ParProducto & { caja_cost: string | number }>;
  const factor = await factoresDeCaja(db, tenantId, [...pares, ...plan]);
  const costoMesa = new Map(plan.map((r) => [`${r.warehouse_id}|${r.product_id}`, Number(r.caja_cost)]));
  const porUnidad = new Map<string, number[]>();
  for (const r of plan) {
    const caja = factor.get(`${r.warehouse_id}|${r.product_id}`);
    if (caja) porUnidad.set(r.product_id, [...(porUnidad.get(r.product_id) ?? []), Number(r.caja_cost) / caja]);
  }
  for (const p of pares) {
    const llave = `${p.warehouse_id}|${p.product_id}`, otras = porUnidad.get(p.product_id), caja = factor.get(llave);
    if (!costoMesa.has(llave) && otras && caja) costoMesa.set(llave, mediana(otras) * caja);
  }
  return { factor, costoMesa };
}

/**
 * El último costo capturado de cada producto y proveedor, si se TECLEÓ hace 30 días o menos. ⛔ La fecha es la de la
 * captura original (`supplier_choice.captured`): confirmarlo otra vez no lo rejuvenece, o un precio viejo viviría para
 * siempre. Lo de una requisición cancelada no cuenta.
 */
async function leerCapturados(db: Db, tenantId: string, productIds: string[], hoy: string): Promise<Map<string, CostoRecordado[]>> {
  const { rows } = await db.raw(
    `SELECT x.product_id, x.supplier_id, x.unit_cost, x.dia, x.by_id, COALESCE(NULLIF(btrim(u.nombre), ''), u.username) AS quien
       FROM (SELECT DISTINCT ON (l.product_id, l.supplier_id) l.product_id, l.supplier_id, l.unit_cost,
                    COALESCE(l.supplier_choice #>> '{captured,on}', to_char(r.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD')) AS dia,
                    COALESCE((l.supplier_choice #>> '{captured,by}')::uuid, r.created_by) AS by_id
               FROM commercial.purchase_requisition_lines l
               JOIN commercial.purchase_requisitions r ON r.tenant_id = l.tenant_id AND r.id = l.requisition_id
              WHERE l.tenant_id = ? AND l.product_id = ANY(?::uuid[]) AND l.supplier_cost_source = 'captured'
                AND l.supplier_id IS NOT NULL AND l.unit_cost > 0 AND r.estado <> 'cancelled'
              ORDER BY l.product_id, l.supplier_id, r.created_at DESC, r.folio DESC, l.id) x
       LEFT JOIN identity.users u ON u.id = x.by_id
      WHERE x.dia::date >= ?::date - ?::int`, [tenantId, productIds, hoy, DIAS_CAPTURADO]);
  const out = new Map<string, CostoRecordado[]>();
  for (const r of rows as Array<{ product_id: string; supplier_id: string; unit_cost: string; dia: string; by_id: string | null; quien: string | null }>) {
    out.set(r.product_id, [...(out.get(r.product_id) ?? []),
      { supplier_id: r.supplier_id, box_cost: Number(r.unit_cost), date: r.dia, by: r.quien, by_id: r.by_id }]);
  }
  return out;
}

/** Todo lo que hace falta para decidir, leído UNA vez por lote. `null` = nada que elegir: sale como siempre. */
export async function leerContexto(db: Db, tenantId: string, pares: readonly ParProducto[], hoy: string): Promise<ContextoComprarA | null> {
  const ok = pares.filter((p) => esUuid(p.product_id) && esUuid(p.warehouse_id));
  if (!ok.length || !(await migracionLista(db))) return null;
  const encendidas = await lineasEncendidas(db, tenantId);
  if (!encendidas.length) return null;
  const prods = await leerProductos(db, tenantId, [...new Set(ok.map((p) => p.product_id))], encendidas);
  if (!prods.length) return null;
  const productos = new Map(prods.map((p) => [p.id, p]));
  const entradas = await entradasDeLineas(db, tenantId, [...new Set(prods.map((p) => p.line.supplier_id))], hoy);
  const { rows } = await db.raw(
    `SELECT DISTINCT ON (btrim(code)) btrim(code) AS code, id, name FROM catalog.suppliers
      WHERE tenant_id = ? AND deleted_at IS NULL AND btrim(code) = ANY(?) ORDER BY btrim(code), updated_at DESC`,
    [tenantId, [...new Set(entradas.map((e) => e.supplier_code))]]);
  return {
    productos, entradas, hoy, capturados: await leerCapturados(db, tenantId, [...productos.keys()], hoy), ...(await leerCostos(db, tenantId, ok.filter((p) => productos.has(p.product_id)))),
    fichas: new Map((rows as Array<{ code: string; id: string; name: string }>).map((r) => [r.code, { id: r.id, name: r.name }])),
  };
}

const RAZON: Record<Propuesta['porque'], BuyFromReason> = {
  linea: 'line', ultimo_que_entrego: 'last_supplier', sin_entradas: 'no_receipts', clave_cambio_de_dueno: 'code_changed_owner',
};
const MOTIVO: Record<MotivoPorRevisarEnCaja, BuyFromCostIssue> = {
  sin_entradas: 'no_receipts', sin_costo: 'no_cost', parece_con_impuestos: 'looks_taxed', parece_otra_unidad: 'looks_other_unit',
  clave_cambio_de_dueno: 'code_changed_owner', sin_factor: 'no_box_factor',
};
const EN_PALABRAS: Record<BuyFromCostIssue, string> = {
  no_receipts: 'no ha entregado este producto en 12 meses', no_cost: 'sus entradas no traen costo',
  looks_taxed: 'su última entrada parece traer impuestos en el costo', looks_other_unit: 'su última entrada parece estar en otra unidad',
  code_changed_owner: 'su clave cambió de dueño en Kepler', no_box_factor: 'el producto no dice cuántas unidades trae la caja',
};
const recibo = (e: EntradaDeProducto): BuyFromReceipt => ({ branch: e.sucursal, folio: e.folio, date: e.fecha });

/**
 * El costo base no depende del almacén: se calcula una vez por producto y proveedor (2.6 s → 0.2 s con las dos líneas
 * en las 9 sucursales). ⛔ Siempre con TODAS las entradas: el documento se juzga completo, y con sólo las del producto
 * dejan de verse los impuestos.
 */
const costosBase = new WeakMap<EntradaDeProducto[], Map<string, CostoDelProveedor>>();
function costoBaseDe(entradas: EntradaDeProducto[], productId: string, supplierCode: string): CostoDelProveedor {
  let m = costosBase.get(entradas);
  if (!m) costosBase.set(entradas, m = new Map());
  const llave = `${productId}|${supplierCode}`;
  let c = m.get(llave);
  if (!c) m.set(llave, c = costoDelProveedor(productId, supplierCode, entradas));
  return c;
}

/** El costo por caja de ESE proveedor en ESE almacén, o por qué hay que revisarlo. */
export function costoDe(
  ctx: Pick<ContextoComprarA, 'entradas' | 'factor' | 'costoMesa'>, productId: string, warehouseId: string, supplierCode: string,
): BuyFromCost {
  const llave = `${warehouseId}|${productId}`;
  const c = costoEnCaja(costoBaseDe(ctx.entradas, productId, supplierCode), ctx.factor.get(llave), ctx.costoMesa.get(llave));
  return c.estado === 'ok'
    ? { status: 'ok', box_cost: c.costo_caja, base_cost: c.costo_base, verified: c.comprobado, receipt: recibo(c.entrada) }
    : { status: 'review', issue: MOTIVO[c.motivo], receipt: c.entrada ? recibo(c.entrada) : null,
      // Sólo cuando parece traer impuestos: en otra unidad, o de otra empresa, el número no sirve ni de referencia.
      last_box_cost: c.motivo === 'parece_con_impuestos' && c.entrada?.costo_base ? costoPorCaja(c.entrada.costo_base, ctx.factor.get(llave)) : null };
}

/** Lo que la mesa ofrece para un renglón. */
export function ofrecer(ctx: ContextoComprarA, par: ParProducto): BuyFromProduct | null {
  const p = ctx.productos.get(par.product_id);
  if (!p) return null;
  const suyas = ctx.entradas.filter((e) => e.product_id === p.id);
  const prop = proponerProveedor(p.line.code, suyas, ctx.hoy);
  return {
    product_id: p.id, warehouse_id: par.warehouse_id, line: p.line,
    proposed: { code: prop.supplier_code, reason: RAZON[prop.porque], receipt: prop.entrada ? recibo(prop.entrada) : null },
    options: postores(p.id, suyas).map((e) => ({
      supplier_id: ctx.fichas.get(e.supplier_code)?.id ?? null, code: e.supplier_code, name: e.nombre_hoy ?? e.supplier_name,
      last_receipt: recibo(e), cost: costoDe(ctx, p.id, par.warehouse_id, e.supplier_code),
    })),
    captured: (ctx.capturados.get(p.id) ?? []).map(({ supplier_id, box_cost, date, by }) => ({ supplier_id, box_cost, date, by })),
  };
}

/** Los proveedores con ficha que han entregado algo de cada línea, por nombre. */
export async function quienesEntregan(db: Db, tenantId: string, ctx: ContextoComprarA): Promise<BuyFromLineSupplier[]> {
  const { rows } = await db.raw('SELECT id, supplier_id FROM catalog.products WHERE tenant_id = ? AND id = ANY(?::uuid[])',
    [tenantId, [...new Set(ctx.entradas.map((e) => e.product_id))]]);
  const linea = new Map((rows as Array<{ id: string; supplier_id: string }>).map((r) => [r.id, r.supplier_id]));
  const out = new Map<string, BuyFromLineSupplier>();
  for (const e of ctx.entradas) {
    const l = linea.get(e.product_id), f = ctx.fichas.get(e.supplier_code);
    if (l && f) out.set(`${l}|${f.id}`, { line_supplier_id: l, supplier_id: f.id, name: f.name });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/** Un renglón de compra tal como lo manda la pantalla. */
export interface RenglonComprado {
  product_id: string;
  supplier_id?: string | null;
  destination_warehouse_id?: string | null;
  unit_cost?: number;
  supplier_cost_source?: BuyFromCostSource | null;
}
/** Lo que se guarda con el renglón. `null` = su línea no está encendida: se guarda como siempre. */
export type EleccionGuardada = {
  unit_cost: number;
  columnas: { line_supplier_id: string; supplier_cost_source: BuyFromCostSource; supplier_choice: string };
} | null;

interface Elegido { id: string; code: string; name: string }

/** Las tres razones por las que a ese proveedor no se le puede pedir en esa sucursal. */
async function revisarElegido(db: Db, tenantId: string, supplierId: string, warehouseId: string): Promise<Elegido> {
  const s = (await db.raw(
    `SELECT s.id, btrim(s.code) AS code, s.name, COALESCE(s.is_internal, false) AS interno, s.deleted_at IS NOT NULL AS borrado,
            w.kepler_code AS sucursal, w.name AS almacen,
            (SELECT NULLIF(btrim(k.c3), '') FROM kepler_ods.kdxd k
              WHERE k.sucursal = w.kepler_code AND btrim(k.c2) = btrim(s.code) ORDER BY k.c1 LIMIT 1) AS nombre_alla,
            EXISTS (SELECT 1 FROM kepler_ods.kdxd k WHERE k.sucursal = w.kepler_code
                       AND upper(btrim(k.c3)) = upper(btrim(s.name))) AS por_nombre,
            EXISTS (SELECT 1 FROM kepler_ods.kdxd k JOIN fiscal.issuer_config i ON i.tenant_id = s.tenant_id AND i.active
                     WHERE btrim(k.c2) = btrim(s.code) AND upper(btrim(k.c10)) = upper(btrim(i.rfc))) AS propio
       FROM catalog.suppliers s JOIN commercial.warehouses w ON w.tenant_id = s.tenant_id AND w.id = ?
      WHERE s.tenant_id = ? AND s.id = ?`, [warehouseId, tenantId, supplierId])).rows[0] as undefined | {
    id: string; code: string; name: string; interno: boolean; borrado: boolean; sucursal: string | null; almacen: string;
    nombre_alla: string | null; por_nombre: boolean; propio: boolean };
  if (!s || s.borrado || !s.code) throw new ComprarAError('invalida', 'El proveedor elegido no existe en el catálogo.');
  if (s.interno || s.propio) throw new ComprarAError('invalida', `${s.name} es la propia empresa: no se le puede comprar.`);
  if (!proveedorEsPedible(s.name)) throw new ComprarAError('invalida', `${s.name} está marcado en Kepler para no usarse: elige otro proveedor.`);
  // El envío a Kepler busca la clave y, si no está, el mismo nombre (`kepler-requisition-sink.adapter.ts`).
  if (!s.nombre_alla && !s.por_nombre) {
    throw new ComprarAError('invalida', `${s.name} (${s.code}) no está dado de alta en Kepler de ${s.almacen}: dalo de alta ahí o elige otro proveedor.`);
  }
  if (s.nombre_alla && !mismoNombre(s.nombre_alla, s.name)) {
    throw new ComprarAError('invalida', `En Kepler de ${s.almacen} la clave ${s.code} es de ${s.nombre_alla}, no de ${s.name}: la orden saldría a otra empresa.`);
  }
  return { id: s.id, code: s.code, name: s.name };
}

const CERCA = 0.01;

/**
 * Al generar: revisa la elección de cada renglón y dice qué costo y qué rastro se guardan. ⛔ El costo de una entrada
 * lo pone el SERVIDOR: lo que mandó la pantalla sólo se compara, y si ya no coincide no se genera.
 *
 * Un solo proveedor por requisición ya lo exige `insertRequisition`; aquí además el del encabezado tiene que ser el
 * mismo, porque es el que se escribe en Kepler.
 */
export async function revisarEleccion(
  db: Db, tenantId: string, ctx: ContextoComprarA | null,
  req: { warehouse_id: string; supplier_id?: string | null; lines: readonly RenglonComprado[] },
  userId: string | null = null,
): Promise<EleccionGuardada[]> {
  const abiertos = ctx ? req.lines.filter((l) => ctx.productos.has(l.product_id)) : [];
  // Trae elección y su línea ya no está encendida (se apagó con la pantalla abierta): guardarla callado mentiría.
  if (req.lines.some((l) => l.supplier_cost_source != null && !abiertos.includes(l))) {
    throw new ComprarAError('invalida', 'La elección de proveedor se apagó para esta línea. Recarga la pantalla y vuelve a generar el pedido.');
  }
  if (!ctx || !abiertos.length) return req.lines.map(() => null);
  const sku = (l: RenglonComprado) => ctx.productos.get(l.product_id)?.sku ?? l.product_id;
  const lista3 = (xs: string[]) => `${xs.slice(0, 5).join('; ')}${xs.length > 5 ? `; y ${xs.length - 5} más` : ''}`;

  if (abiertos.some((l) => l.supplier_cost_source == null)) {
    throw new ComprarAError('invalida', 'En esta línea hay que elegir a quién se le compra. Si tenías la pantalla abierta desde antes, recárgala y vuelve a generar el pedido.');
  }
  if (abiertos.some((l) => l.supplier_cost_source !== 'last_receipt' && l.supplier_cost_source !== 'captured')) {
    throw new ComprarAError('invalida', 'supplier_cost_source debe ser last_receipt o captured.');
  }
  const sinElegir = abiertos.filter((l) => !esUuid(l.supplier_id));
  if (sinElegir.length) throw new ComprarAError('invalida', `Falta elegir proveedor en: ${lista3(sinElegir.map(sku))}.`);
  if (!esUuid(req.supplier_id) || abiertos.some((l) => l.supplier_id !== req.supplier_id)) {
    throw new ComprarAError('invalida', 'El proveedor de la requisición no es el elegido en sus renglones.');
  }
  const elegido = await revisarElegido(db, tenantId, req.supplier_id, req.warehouse_id);

  const no: string[] = [];
  const out = req.lines.map((l): EleccionGuardada => {
    const p = ctx.productos.get(l.product_id);
    if (!p) return null;
    const wh = esUuid(l.destination_warehouse_id) ? l.destination_warehouse_id : req.warehouse_id;
    const costo = costoDe(ctx, p.id, wh, elegido.code);
    const mandado = Number(l.unit_cost);
    const fuente: BuyFromCostSource = l.supplier_cost_source === 'last_receipt' ? 'last_receipt' : 'captured';
    if (fuente === 'last_receipt') {
      if (costo.status === 'review') { no.push(`${p.sku}: falta capturar el costo (${EN_PALABRAS[costo.issue]})`); return null; }
      if (!(Math.abs(mandado / costo.box_cost - 1) <= CERCA)) { no.push(`${p.sku}: el costo cambió desde que abriste la pantalla`); return null; }
    } else {
      // D61: capturar es la salida de «por revisar», no una forma de cambiar un costo que sí se conoce.
      if (costo.status === 'ok') { no.push(`${p.sku}: ya hay un costo de su última entrada, no se captura`); return null; }
      if (!Number.isFinite(mandado) || mandado <= 0) { no.push(`${p.sku}: el costo capturado debe ser mayor que cero`); return null; }
    }
    const oferta = ofrecer(ctx, { product_id: p.id, warehouse_id: wh });
    // El mismo costo que se le propuso conserva su fecha y a quien lo tecleó; uno distinto empieza de nuevo.
    const antes = ctx.capturados.get(p.id)?.find((c) => c.supplier_id === elegido.id && Math.abs(c.box_cost - mandado) < 0.0001);
    return {
      unit_cost: costo.status === 'ok' ? costo.box_cost : mandado,
      columnas: {
        line_supplier_id: p.line.supplier_id, supplier_cost_source: fuente,
        // D58: qué eligió, qué se le propuso y qué opciones había, con sus costos de ese momento.
        supplier_choice: JSON.stringify({
          chosen: { code: elegido.code, name: elegido.name, cost: costo }, line_code: p.line.code,
          proposed: oferta?.proposed ?? null, options: oferta?.options ?? [],
          ...(fuente === 'captured' ? { captured: antes ? { on: antes.date, by: antes.by_id } : { on: ctx.hoy, by: esUuid(userId) ? userId : null } } : {}),
        }),
      },
    };
  });
  if (no.length) throw new ComprarAError('invalida', `No se generó el pedido a ${elegido.name}. ${lista3(no)}.`);
  return out;
}

/**
 * El costo de HOY de los renglones que se compraron con elección: el del proveedor ELEGIDO, no el de la línea.
 * `null` = no se compara (lo capturó el comprador, o hoy está por revisar): se deja el guardado. Los renglones sin
 * elección no salen y siguen contra el plan.
 */
export async function costosDeHoyElegidos(db: Db, tenantId: string, requisitionIds: readonly string[], hoy: string): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  if (!requisitionIds.length || !(await migracionLista(db))) return out;
  const { rows } = await db.raw(
    `SELECT l.id, l.product_id, l.line_supplier_id, l.supplier_cost_source AS fuente, btrim(s.code) AS code,
            COALESCE(l.destination_warehouse_id, r.warehouse_id) AS warehouse_id
       FROM commercial.purchase_requisition_lines l
       JOIN commercial.purchase_requisitions r ON r.tenant_id = l.tenant_id AND r.id = l.requisition_id
       JOIN catalog.suppliers s ON s.tenant_id = l.tenant_id AND s.id = l.supplier_id
      WHERE l.tenant_id = ? AND l.requisition_id = ANY(?::uuid[]) AND l.line_supplier_id IS NOT NULL`, [tenantId, [...requisitionIds]]);
  const filas = rows as Array<{ id: string; product_id: string; line_supplier_id: string; fuente: string; code: string; warehouse_id: string }>;
  for (const f of filas) out.set(f.id, null);
  const deEntrada = filas.filter((f) => f.fuente === 'last_receipt');
  if (!deEntrada.length) return out;
  const ctx = {
    entradas: await entradasDeLineas(db, tenantId, [...new Set(deEntrada.map((f) => f.line_supplier_id))], hoy),
    ...(await leerCostos(db, tenantId, deEntrada)),
  };
  for (const f of deEntrada) {
    const c = costoDe(ctx, f.product_id, f.warehouse_id, f.code);
    if (c.status === 'ok') out.set(f.id, c.box_cost);
  }
  return out;
}

/** El mapa anterior como parámetro `jsonb` para `jsonb_to_recordset(…) AS e(line_id uuid, costo numeric)`. */
export const comoRecordset = (m: ReadonlyMap<string, number | null>): string =>
  JSON.stringify([...m].map(([line_id, costo]) => ({ line_id, costo })));

/** Las líneas encendidas, con quién y cuándo (D60). */
export async function leerLineas(db: Db, tenantId: string): Promise<OpenSupplierLine[]> {
  const { rows } = await db.raw(
    `SELECT o.supplier_id, btrim(s.code) AS code, s.name, o.enabled_at, u.nombre AS enabled_by
       FROM commercial.purchase_open_supplier_lines o
       JOIN catalog.suppliers s ON s.tenant_id = o.tenant_id AND s.id = o.supplier_id
       LEFT JOIN identity.users u ON u.id = o.enabled_by
      WHERE o.tenant_id = ? AND o.disabled_at IS NULL ORDER BY s.name`, [tenantId]);
  return (rows as Array<Omit<OpenSupplierLine, 'enabled_at'> & { enabled_at: Date | string }>)
    .map((r) => ({ ...r, enabled_at: new Date(r.enabled_at).toISOString() }));
}

/** Enciende o apaga una línea (D60). Repetirlo no cambia nada: conserva a quien la encendió primero. */
export async function ponerLinea(db: Db, tenantId: string, userId: string | null, supplierId: string, encendida: boolean): Promise<void> {
  if (!(await migracionLista(db))) throw new ComprarAError('no_disponible', 'Falta aplicar la migración 20261224123413: todavía no se puede encender ninguna línea.');
  if (!esUuid(supplierId)) throw new ComprarAError('invalida', 'supplier_id inválido');
  if (!esUuid(userId)) throw new ComprarAError('invalida', 'La marca guarda quién la pone: hace falta un usuario.');
  if (!encendida) {
    await db('commercial.purchase_open_supplier_lines').where({ tenant_id: tenantId, supplier_id: supplierId }).whereNull('disabled_at')
      .update({ disabled_at: db.fn.now(), disabled_by: userId, updated_at: db.fn.now(), updated_by: userId });
    return;
  }
  const existe = await db('catalog.suppliers').where({ tenant_id: tenantId, id: supplierId }).whereNull('deleted_at').first('id');
  if (!existe) throw new ComprarAError('invalida', 'Esa línea no existe en el catálogo.');
  await db.raw(
    `INSERT INTO commercial.purchase_open_supplier_lines (tenant_id, supplier_id, enabled_by, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT (tenant_id, supplier_id) WHERE disabled_at IS NULL DO NOTHING`,
    [tenantId, supplierId, userId, userId, userId]);
}
