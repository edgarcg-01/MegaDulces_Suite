import type { Knex } from 'knex';
import {
  avisoPasaSolo, claveRenglonOc, confirmarAviso, DIAS_FACTURAS_DEL_PROVEEDOR, evaluarElecciones, MAX_FACTURAS_DEL_PROVEEDOR,
  normalizarCodigoProveedor, pendienteDeLaOc, precioOcEquivalente, proponerAviso,
  type AvisoEntrega, type ConceptoXml, type ConfirmarAvisoEntregaDto, type EquivalenciaAprendida, type EstadoAviso,
  type EstadoRenglonAviso, type EvaluacionAvisoEntrega, type FacturaDelAviso, type FacturaDelProveedor, type FacturasDelProveedor,
  type LadoEscala, type LigadoPor, type OcLineRef, type PropuestaAvisoEntrega,
  type ProveedorPosible, type RenglonConfirmado, type RenglonDelAviso, type RenglonOcAbierto, type RenglonOcDelAviso, type RenglonPropuesto,
  type ValeRecibido,
  DIAS_AVISOS_CONFIRMADOS, MAX_BANDEJA_VALE,
  type AvisoConfirmadoEnBandeja, type FacturaPorRegistrar,
} from '@megadulces/contracts/http/supplier-delivery-notice';

/**
 * `[PQ.149]` C2 — lecturas y escrituras del aviso de entrega. Cada función recibe la transacción con el tenant ya puesto
 * (`TenantKnexService.run`): la RLS de producción aplica igual aquí que en la prueba contra base real.
 *
 * El repo CARGA; las decisiones son del contrato (`proponerAviso`, `confirmarAviso`, `pendienteDeLaOc`): la misma regla
 * que se midió contra prod en los tramos 1 y 2 (anexo P §3 puntos 13 y 14). Al confirmar, todo se vuelve a leer: el
 * servidor no le cree a la pantalla ni lo pendiente ni la equivalencia.
 */

export class AvisoEntregaError extends Error {
  constructor(readonly tipo: 'no_encontrado' | 'invalida' | 'conflicto', mensaje: string) {
    super(mensaje);
  }
}

export interface Quien {
  userId: string;
  username: string | null;
}

const N = 'commercial.supplier_delivery_notices';
const L = 'commercial.supplier_delivery_notice_lines';
const V = 'commercial.v_supplier_delivery_in_transit';
/** Las OC que pueden recibir un aviso: las mismas 120 días que `/compras/oc-abiertas`. */
const DIAS_OC = 120;

/** Una lista como un solo parámetro (`IN (SELECT jsonb_array_elements_text(?::jsonb))`): no depende de cómo knex expande arreglos. */
const lista = (xs: readonly string[]) => JSON.stringify([...new Set(xs)]);

/**
 * Una OC que espera mercancía: `X-A-35` de la sucursal, viva y no terminada — N nueva, A autorizada o R parcial
 * (anexo de menú de Compras: N · A · R · F terminada · C cancelada). No se usa `analytics.erp_purchase_orders.cerrada`:
 * ahí una OC con un solo vale ya convertido en orden de entrada cuenta como cerrada, y una R todavía espera renglones.
 */
const OC_ABIERTA = `h.c2 = 'X' AND h.c3 = 'A' AND h.c4 = 35 AND h.sucursal = ? AND btrim(h.c1) = h.sucursal
  AND COALESCE(NULLIF(btrim(h.c43), ''), 'N') NOT IN ('F', 'C') AND h.c9::date >= current_date - ${DIAS_OC}`;

/** El RFC como lo compara la liga de `[PQ.150]`: sólo letras y dígitos, en mayúsculas, con O·I·L·S·B·Z·G leídas como dígitos. */
const RFC_NORMAL = (x: string) => `NULLIF(translate(regexp_replace(upper(coalesce(${x}, '')), '[^A-Z0-9]', '', 'g'), 'OILSBZG', '0115826'), '')`;

/** Un atributo del concepto, des-escapado: la MISMA lectura que la historia de `[PQ.148]` (`xpath()` devuelve `&amp;`). */
const ATR = (a: string) => `replace(replace(replace(replace(replace((xpath('/*/@${a}', k.x))[1]::text,
      '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&apos;', ''''), '&amp;', '&')`;
const NUM = (x: string) => `nullif(regexp_replace((${x})::text, '[^0-9.-]', '', 'g'), '')::numeric`;

interface FacturaFila extends FacturaDelAviso {
  tipo_comprobante: string | null;
  rol: string | null;
  moneda: string;
  emisor_rfc_crudo: string | null;
}

interface ConceptoFila extends ConceptoXml {
  unidad: string | null;
}

interface RenglonOcFila extends RenglonOcAbierto {
  name: string | null;
  unit: string | null;
  ordered: number;
  received: number | null;
  inTransit: number | null;
}

/** La factura por su UUID, de las recibidas (el SAT la manda en mayúsculas; se acepta cualquiera). */
async function leerFactura(trx: Knex.Transaction, tenant: string, uuid: string): Promise<FacturaFila | null> {
  const { rows } = await trx.raw(
    `SELECT c.id::text AS cfdi_id, c.uuid, NULLIF(btrim(c.serie), '') AS serie, NULLIF(btrim(c.folio), '') AS folio,
            to_char((c.fecha AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS invoice_date,
            upper(btrim(c.emisor_rfc)) AS issuer_rfc, c.emisor_rfc AS emisor_rfc_crudo, NULLIF(btrim(c.emisor_nombre), '') AS issuer_name,
            c.total::float8 AS total_with_tax, coalesce(c.estatus_sat, 'desconocido') AS sat_status,
            c.tipo_comprobante, c.rol, upper(coalesce(NULLIF(btrim(c.moneda), ''), 'MXN')) AS moneda
       FROM fiscal.cfdis c
      WHERE c.tenant_id = ? AND c.uuid IN (?, ?)`,
    [tenant, uuid.toLowerCase(), uuid.toUpperCase()],
  );
  return (rows[0] as FacturaFila | undefined) ?? null;
}

/** La factura de un aviso, por su id (la llave foránea garantiza que exista). */
async function leerFacturaPorId(trx: Knex.Transaction, tenant: string, cfdiId: string): Promise<FacturaFila> {
  const { rows: [r] } = await trx.raw(`SELECT uuid FROM fiscal.cfdis WHERE tenant_id = ? AND id = ?`, [tenant, cfdiId]);
  return (await leerFactura(trx, tenant, String(r.uuid))) as FacturaFila;
}

/** Los conceptos del XML, con su posición: la misma lectura (`xpath`, `WITH ORDINALITY`) con que aprendió `[PQ.148]`. */
async function leerConceptos(trx: Knex.Transaction, tenant: string, cfdiId: string): Promise<ConceptoFila[]> {
  const { rows } = await trx.raw(
    `SELECT k.ord::int AS concepto,
            NULLIF(btrim(${ATR('NoIdentificacion')}), '') AS codigo,
            NULLIF(btrim(${ATR('Descripcion')}), '') AS descripcion,
            coalesce(${NUM(ATR('Cantidad'))}, 0)::float8 AS cantidad,
            coalesce(${NUM(ATR('Importe'))}, 0)::float8 AS importe,
            coalesce(${NUM(ATR('Descuento'))}, 0)::float8 AS descuento,
            NULLIF(btrim(coalesce(${ATR('Unidad')}, ${ATR('ClaveUnidad')})), '') AS unidad
       FROM fiscal.cfdis c
       CROSS JOIN LATERAL unnest(xpath(
         '/*[local-name()="Comprobante"]/*[local-name()="Conceptos"]/*[local-name()="Concepto"]',
         CASE WHEN xml_is_well_formed_document(ltrim(c.xml, chr(65279))) THEN ltrim(c.xml, chr(65279))::xml END)) WITH ORDINALITY AS k(x, ord)
      WHERE c.tenant_id = ? AND c.id = ?
      ORDER BY k.ord`,
    [tenant, cfdiId],
  );
  return rows as ConceptoFila[];
}

/** ¿La liga aprendida de `[PQ.150]` está calculada en esta base? En prod se refresca cada hora. */
async function historiaLista(trx: Knex.Transaction): Promise<boolean> {
  const { rows: [r] } = await trx.raw(
    `SELECT coalesce((SELECT relispopulated FROM pg_class WHERE oid = to_regclass('analytics.mv_supplier_invoice_application')), false) AS ok`);
  return !!r.ok;
}

/**
 * Los proveedores de Kepler a los que lleva el RFC de la factura: el RFC del acreedor (`kdxd.c10`) y la liga ya
 * aprendida factura ↔ aplicación de `[PQ.150]` (Kepler no tiene RFC en el 59 % de las aplicaciones). Medido el
 * 2026-12-01 en 1,232 facturas de 30 días: 578 llevan a UN proveedor con OC en 90 días y 27 a dos (anexo P §3 punto 16).
 */
async function proveedoresPosibles(trx: Knex.Transaction, tenant: string, rfc: string, sucursal: string, conHistoria: boolean): Promise<ProveedorPosible[]> {
  const historia = conHistoria
    ? `UNION SELECT btrim(m.proveedor_code) FROM analytics.mv_supplier_invoice_application m, r
        WHERE m.tenant_id = ? AND ${RFC_NORMAL('m.proveedor_rfc')} = r.rfc AND btrim(coalesce(m.proveedor_code, '')) <> ''`
    : '';
  const { rows } = await trx.raw(
    `WITH r AS (SELECT ${RFC_NORMAL('?::text')} AS rfc),
     cand AS (
       -- DISTINCT: kdxd trae un renglón por sucursal de cada acreedor. Sin la historia (sin el UNION que deduplica)
       -- el mismo proveedor salía una vez por sucursal y nunca se elegía solo (revisión independiente del PR).
       SELECT DISTINCT btrim(d.c2) AS code FROM kepler_ods.kdxd d, r
        WHERE ${RFC_NORMAL('d.c10')} = r.rfc AND btrim(coalesce(d.c2, '')) <> ''
       ${historia})
     SELECT cand.code AS supplier_code,
            (SELECT NULLIF(btrim(max(h.c32)), '') FROM kepler_ods.kdm1 h
              WHERE h.c2 = 'X' AND h.c3 = 'A' AND h.c4 = 35 AND h.sucursal = ? AND btrim(h.c10) = cand.code) AS name,
            EXISTS (SELECT 1 FROM kepler_ods.kdm1 h WHERE ${OC_ABIERTA} AND btrim(h.c10) = cand.code) AS has_open_oc
       FROM cand ORDER BY 1`,
    conHistoria ? [rfc, tenant, sucursal, sucursal] : [rfc, sucursal, sucursal],
  );
  return rows as ProveedorPosible[];
}

async function tieneOcAbiertas(trx: Knex.Transaction, sucursal: string, proveedor: string): Promise<boolean> {
  const { rows: [r] } = await trx.raw(`SELECT EXISTS (SELECT 1 FROM kepler_ods.kdm1 h WHERE ${OC_ABIERTA} AND btrim(h.c10) = ?) AS ok`, [sucursal, proveedor]);
  return !!r.ok;
}

/**
 * Los renglones de las OC abiertas del proveedor en la sucursal, con lo que falta por llegar EN SU UNIDAD:
 * lo pedido − cada vale vivo llevado a la unidad de la OC con su propia escala (`pendienteDeLaOc`, tramo 2) − lo que
 * ya comprometieron otros avisos confirmados (`v_supplier_delivery_in_transit`). Lo que no se puede medir queda `null`.
 */
async function renglonesAbiertos(trx: Knex.Transaction, tenant: string, sucursal: string, proveedor: string): Promise<RenglonOcFila[]> {
  const { rows: ocs } = await trx.raw(
    `SELECT o.c5::text AS subtipo, btrim(o.c6) AS folio, o.c7::int AS renglon, btrim(o.c8) AS sku,
            NULLIF(btrim(o.c10), '') AS name, NULLIF(btrim(o.c11), '') AS unit,
            to_char(h.c9::date, 'YYYY-MM-DD') AS "fechaOc", coalesce(o.c9, 0)::float8 AS ordered, coalesce(o.c12, 0)::float8 AS precio
       FROM kepler_ods.kdm1 h
       JOIN kepler_ods.kdm2 o ON o.sucursal = h.sucursal AND o.c1 = h.c1 AND o.c2 = 'X' AND o.c3 = 'A' AND o.c4 = 35
                              AND o.c5 = h.c5 AND o.c6 = h.c6
      WHERE ${OC_ABIERTA} AND btrim(h.c10) = ?
      ORDER BY h.c9, h.c6, o.c7`,
    [sucursal, proveedor],
  );
  const renglones = ocs as Array<Omit<RenglonOcFila, 'ficha' | 'pendiente' | 'received' | 'inTransit'>>;
  if (!renglones.length) return [];
  const folios = lista(renglones.map((r) => r.folio));

  const { rows: vales } = await trx.raw(
    `SELECT v.c21::text AS subtipo, btrim(v.c22) AS folio, v.c23::int AS renglon, coalesce(v.c9, 0)::float8 AS cantidad, coalesce(v.c12, 0)::float8 AS precio
       FROM kepler_ods.kdm2 v
       JOIN kepler_ods.kdm1 vh ON vh.sucursal = v.sucursal AND vh.c1 = v.c1 AND vh.c2 = 'X' AND vh.c3 = 'A' AND vh.c4 = 37
                              AND vh.c5 = v.c5 AND vh.c6 = v.c6
      WHERE v.sucursal = ? AND btrim(v.c1) = v.sucursal AND v.c2 = 'X' AND v.c3 = 'A' AND v.c4 = 37 AND v.c20 = 35
        AND btrim(v.c22) IN (SELECT jsonb_array_elements_text(?::jsonb))
        AND COALESCE(NULLIF(btrim(vh.c43), ''), 'N') <> 'C'`,
    [sucursal, folios],
  );
  const porRenglon = new Map<string, ValeRecibido[]>();
  for (const v of vales as Array<OcLineRef & ValeRecibido>) {
    const k = claveRenglonOc(v);
    porRenglon.set(k, [...(porRenglon.get(k) ?? []), { cantidad: v.cantidad, precio: v.precio }]);
  }

  const { rows: fichas } = await trx.raw(
    `SELECT btrim(c1) AS sku, c81::float8 AS c81, c84::float8 AS c84 FROM kepler_ods.kdii
      WHERE sucursal = ? AND btrim(c1) IN (SELECT jsonb_array_elements_text(?::jsonb))`,
    [sucursal, lista(renglones.map((r) => r.sku))],
  );
  const ficha = new Map((fichas as Array<{ sku: string; c81: number | null; c84: number | null }>).map((f) => [f.sku, { c81: f.c81, c84: f.c84 }]));

  const { rows: camino } = await trx.raw(
    `SELECT oc_subtipo AS subtipo, oc_folio AS folio, oc_renglon AS renglon, in_transit_quantity::float8 AS q, unmeasured_lines AS sin
       FROM ${V} WHERE tenant_id = ? AND sucursal = ? AND oc_folio IN (SELECT jsonb_array_elements_text(?::jsonb))`,
    [tenant, sucursal, folios],
  );
  const enCamino = new Map((camino as Array<OcLineRef & { q: number | null; sin: number }>).map((t) => [claveRenglonOc(t), t.sin > 0 ? null : t.q]));

  return renglones.map((r) => {
    const f = ficha.get(r.sku) ?? { c81: null, c84: null };
    const p = pendienteDeLaOc(r.ordered, r.precio, f, porRenglon.get(claveRenglonOc(r)) ?? []);
    const received = 'problema' in p ? null : p.recibido;
    const k = claveRenglonOc(r);
    const inTransit = enCamino.has(k) ? (enCamino.get(k) as number | null) : 0;
    const pendiente = 'problema' in p || inTransit == null ? null : p.pendiente - inTransit;
    return { ...r, ficha: f, received, inTransit, pendiente };
  });
}

/** Lo aprendido de la historia (`[PQ.148]`) para los códigos de esta factura, bajo el RFC con que factura el proveedor. */
async function leerEquivalencias(
  trx: Knex.Transaction, tenant: string, rfcCrudo: string | null, conceptos: readonly ConceptoXml[], conHistoria: boolean,
): Promise<Map<string, EquivalenciaAprendida>> {
  const codigos = conceptos.map((c) => normalizarCodigoProveedor(c.codigo)).filter((c): c is string => !!c);
  // La historia de [PQ.148] lee la matvista de [PQ.150]: sin calcular, la consulta truena («has not been populated»).
  if (!conHistoria || !rfcCrudo || !codigos.length) return new Map();
  const { rows } = await trx.raw(
    `SELECT codigo_proveedor, sku, estable, factor_kepler::float8 AS factor, factores_distintos::int AS distintos,
            to_char(primera_vez, 'YYYY-MM-DD') AS primera
       FROM commercial.v_supplier_item_code_history
      WHERE tenant_id = ? AND proveedor_rfc = ? AND codigo_proveedor IN (SELECT jsonb_array_elements_text(?::jsonb))`,
    [tenant, rfcCrudo, lista(codigos)],
  );
  return new Map((rows as Array<{ codigo_proveedor: string; sku: string; estable: boolean; factor: number | null; distintos: number; primera: string }>)
    .map((h) => [h.codigo_proveedor, { sku: h.sku, estable: h.estable, factorKepler: h.factor, factoresDistintos: h.distintos, primeraVez: h.primera }]));
}

async function avisoVivoDe(trx: Knex.Transaction, tenant: string, cfdiId: string): Promise<string | null> {
  const { rows: [r] } = await trx.raw(`SELECT id::text AS id FROM ${N} WHERE tenant_id = ? AND cfdi_id = ? AND status = 'confirmado'`, [tenant, cfdiId]);
  return r?.id ?? null;
}

/** La factura sirve para un aviso: de ingreso, recibida, en pesos, no cancelada en el SAT, con conceptos y fecha. */
function exigirFacturaUtil(f: FacturaFila | null, uuid: string): FacturaFila {
  if (!f) throw new AvisoEntregaError('no_encontrado', `No encontré la factura ${uuid} entre las que tiene la Suite.`);
  if (f.rol !== 'recibidas') throw new AvisoEntregaError('invalida', 'Esa factura no es una recibida de un proveedor.');
  if (f.tipo_comprobante !== 'I') throw new AvisoEntregaError('invalida', `Esa factura no es de ingreso (es tipo ${f.tipo_comprobante ?? '?'}).`);
  if (f.moneda !== 'MXN') throw new AvisoEntregaError('invalida', `La factura viene en ${f.moneda} y las OC están en pesos: no se compara.`);
  if (/^cancel/i.test(f.sat_status)) throw new AvisoEntregaError('invalida', 'El SAT tiene esa factura cancelada.');
  if (!f.invoice_date) throw new AvisoEntregaError('invalida', 'La factura no trae fecha de emisión.');
  return f;
}

interface Contexto {
  factura: FacturaFila;
  conceptos: ConceptoFila[];
  proveedor: string | null;
  posibles: ProveedorPosible[];
  renglones: RenglonOcFila[];
  equivalencias: Map<string, EquivalenciaAprendida>;
  avisoVivo: string | null;
  notas: string[];
}

/**
 * Todo lo que la propuesta y la confirmación necesitan, leído una sola vez. El proveedor: el que pidió la persona (si
 * es uno de los posibles, o si el RFC no lleva a ninguno y él tiene OC abiertas en la sucursal), o el único posible
 * con OC abiertas en la sucursal. Si no se puede decidir, `null` y se dice por qué.
 */
async function contexto(trx: Knex.Transaction, tenant: string, uuid: string, sucursal: string, pedido: string | null): Promise<Contexto> {
  const factura = exigirFacturaUtil(await leerFactura(trx, tenant, uuid), uuid);
  const conceptos = await leerConceptos(trx, tenant, factura.cfdi_id);
  if (!conceptos.length) throw new AvisoEntregaError('invalida', 'No se pudieron leer los conceptos del XML de esa factura.');
  const notas: string[] = [];
  if (factura.sat_status !== 'vigente') notas.push(`El SAT no ha confirmado que la factura siga vigente (estatus: ${factura.sat_status}).`);
  const conHistoria = await historiaLista(trx);
  if (!conHistoria) {
    notas.push('La liga aprendida factura ↔ aplicación no está calculada en esta base: el proveedor sólo se buscó por el RFC de Kepler y no hay equivalencias aprendidas (cada concepto se liga a mano, con su factor).');
  }
  const posibles = await proveedoresPosibles(trx, tenant, factura.issuer_rfc, sucursal, conHistoria);

  let proveedor: string | null = null;
  if (pedido) {
    const esPosible = posibles.some((p) => p.supplier_code === pedido);
    if (!esPosible && posibles.length) {
      throw new AvisoEntregaError('invalida', `El RFC de la factura no lleva al proveedor ${pedido} (lleva a ${posibles.map((p) => p.supplier_code).join(', ')}).`);
    }
    if (!(await tieneOcAbiertas(trx, sucursal, pedido))) {
      throw new AvisoEntregaError('invalida', `El proveedor ${pedido} no tiene OC abiertas en la sucursal ${sucursal}.`);
    }
    if (!esPosible) notas.push(`El RFC de la factura no lleva a ningún proveedor de Kepler: se compara contra las OC de ${pedido}, como se pidió.`);
    proveedor = pedido;
  } else {
    const conOc = posibles.filter((p) => p.has_open_oc);
    if (conOc.length === 1) proveedor = conOc[0].supplier_code;
    else if (conOc.length > 1) notas.push(`El RFC de la factura lleva a ${conOc.length} proveedores con OC abiertas en la sucursal ${sucursal}: elige uno.`);
    else if (posibles.length) notas.push(`Ningún proveedor al que lleva el RFC de la factura tiene OC abiertas en la sucursal ${sucursal} (de ${DIAS_OC} días).`);
    else notas.push('El RFC de la factura no lleva a ningún proveedor de Kepler: elige contra qué proveedor comparar.');
  }

  const renglones = proveedor ? await renglonesAbiertos(trx, tenant, sucursal, proveedor) : [];
  const sinMedir = renglones.filter((r) => r.pendiente == null).length;
  if (sinMedir) notas.push(`Lo pendiente de ${sinMedir} renglón(es) de OC no se pudo medir (un vale sin escala que decidir, o un aviso sin cantidad): ahí nada pasa solo.`);
  const equivalencias = await leerEquivalencias(trx, tenant, factura.emisor_rfc_crudo, conceptos, conHistoria);
  return { factura, conceptos, proveedor, posibles, renglones, equivalencias, avisoVivo: await avisoVivoDe(trx, tenant, factura.cfdi_id), notas };
}

const facturaPublica = (f: FacturaFila): FacturaDelAviso => ({
  cfdi_id: f.cfdi_id, uuid: f.uuid, serie: f.serie, folio: f.folio, invoice_date: f.invoice_date, issuer_rfc: f.issuer_rfc,
  issuer_name: f.issuer_name, total_with_tax: f.total_with_tax, sat_status: f.sat_status,
});

const renglonOcPublico = (r: RenglonOcFila): RenglonOcDelAviso => ({
  subtipo: r.subtipo, folio: r.folio, renglon: r.renglon, sku: r.sku, name: r.name, unit: r.unit, oc_date: r.fechaOc,
  ordered_quantity: r.ordered, price_before_tax: r.precio, received_quantity: r.received, in_transit_quantity: r.inTransit,
  pending_quantity: r.pendiente,
});

const delConcepto = (c: ConceptoFila) => ({
  concepto: c.concepto, supplier_item_code: normalizarCodigoProveedor(c.codigo) ?? c.codigo ?? null, description: c.descripcion,
  invoiced_quantity: c.cantidad, invoiced_unit: c.unidad, amount_before_tax: c.importe, discount_before_tax: Number(c.descuento ?? 0),
});

/** `GET compras/avisos-entrega/propuesta` — lo que la Suite propone para una factura. No escribe. */
export async function armarPropuesta(trx: Knex.Transaction, tenant: string, uuid: string, sucursal: string, proveedor: string | null): Promise<PropuestaAvisoEntrega> {
  const ctx = await contexto(trx, tenant, uuid, sucursal, proveedor);
  const propuestos = proponerAviso(ctx.conceptos, ctx.equivalencias, ctx.renglones, ctx.factura.invoice_date);
  const porConcepto = new Map(ctx.conceptos.map((c) => [c.concepto, c] as const));
  const lines: RenglonDelAviso[] = propuestos.map((p: RenglonPropuesto) => {
    const c = porConcepto.get(p.concepto) as ConceptoFila;
    const codigo = normalizarCodigoProveedor(c.codigo);
    const eq = codigo ? ctx.equivalencias.get(codigo) : undefined;
    return {
      ...delConcepto(c), state: p.estado, sku: p.sku, kepler_factor: eq?.factorKepler ?? null, oc_line: p.liga, oc_quantity: p.cantidadOc,
      invoiced_price_before_tax: p.precioKepler, oc_price_equivalent_before_tax: p.precioOcEquivalente,
      scale: p.escala ? { side: p.escala.lado, factor: p.escala.factor } : null, comparison: p.comparacion, pending_before: p.pendienteOc,
    };
  });
  if (ctx.avisoVivo) ctx.notas.unshift('Esta factura ya tiene un aviso confirmado: para cambiarlo, cancélalo primero.');
  return {
    sucursal, invoice: facturaPublica(ctx.factura), supplier_code: ctx.proveedor, supplier_candidates: ctx.posibles,
    live_notice_id: ctx.avisoVivo, oc_lines: ctx.renglones.map(renglonOcPublico), lines,
    passes_alone: !!ctx.proveedor && avisoPasaSolo(propuestos), notes: ctx.notas,
  };
}

/** Un concepto evaluado (por `evaluar`), en la forma de la API: lo que guardaría confirmar, sin guardarlo. */
const renglonEvaluado = (c: ConceptoFila, x: RenglonConfirmado): RenglonDelAviso => ({
  ...delConcepto(c), state: x.estado, sku: x.sku, kepler_factor: x.liga ? x.factor : null, oc_line: x.liga, oc_quantity: x.cantidadOc,
  invoiced_price_before_tax: x.precioKepler, oc_price_equivalent_before_tax: x.precioOcEquivalente,
  scale: x.escala ? { side: x.escala.lado, factor: x.escala.factor } : null, comparison: x.comparacion,
  pending_before: x.liga ? x.pendienteOc : null, linked_by: x.ligadoPor,
});

/**
 * `[PQ.151]` `POST compras/avisos-entrega/evaluar` — lo que daría confirmar con estas decisiones, SIN guardar ni tomar el
 * candado: la misma lectura y la misma regla (`evaluarElecciones`) que confirmar. Sirve para que la pantalla muestre,
 * antes de confirmar, la cantidad y el precio que salen de un factor escrito a mano.
 */
export async function evaluar(trx: Knex.Transaction, tenant: string, dto: ConfirmarAvisoEntregaDto): Promise<EvaluacionAvisoEntrega> {
  const ctx = await contexto(trx, tenant, dto.uuid, dto.sucursal, dto.supplier_code);
  if (ctx.avisoVivo) throw new AvisoEntregaError('conflicto', 'Esa factura ya tiene un aviso confirmado: cancélalo antes de armar otro.');
  const r = evaluarElecciones(ctx.conceptos, ctx.equivalencias, ctx.renglones, ctx.factura.invoice_date,
    dto.lines.map((l) => ({ concepto: l.concepto, liga: l.oc_line, factor: l.kepler_factor ?? null })));
  const porConcepto = new Map(ctx.conceptos.map((c) => [c.concepto, c] as const));
  return {
    lines: r.renglones.map((x) => renglonEvaluado(porConcepto.get(x.concepto) as ConceptoFila, x)),
    errors: r.errores.map((e) => ({ concepto: e.concepto, kind: e.tipo, message: e.mensaje })),
    passes_alone: !r.errores.length && avisoPasaSolo(r.renglones),
  };
}

interface FacturaDelProveedorFila {
  uuid: string;
  issuer_rfc: string;
  rfc_norm: string | null;
  serie: string | null;
  folio: string | null;
  invoice_date: string;
  total_with_tax: number | null;
  sat_status: string;
  concept_count: number | null;
  notice_id: string | null;
  notice_sucursal: string | null;
  notice_by: string | null;
  notice_at: string | null;
  ap_sucursal: string | null;
  ap_folio: string | null;
  ap_fecha: string | null;
}

/**
 * `[PQ.151]` `GET compras/avisos-entrega/facturas` — las facturas recibidas del proveedor de una OC, de los últimos
 * `DIAS_FACTURAS_DEL_PROVEEDOR` días por fecha de emisión, la más nueva primero: con su aviso vivo (si ya se emparejó,
 * en la sucursal que sea) y con su aplicación en Kepler (si ya la aplicó, liga de `[PQ.150]`).
 *
 * Por qué no se filtra por sucursal: la factura no dice a qué sucursal va, y su proveedor casi siempre tiene OC en
 * varias (anexo P §4b punto 3: 1,777 de 1,931 pares de 30 días). Quien la abre desde la OC sabe de cuál es.
 * El RFC del proveedor sale de Kepler (`kdxd.c10`, en cualquier sucursal) y de la liga aprendida de `[PQ.150]`.
 */
export async function facturasDelProveedor(trx: Knex.Transaction, tenant: string, sucursal: string, proveedor: string): Promise<FacturasDelProveedor> {
  const conHistoria = await historiaLista(trx);
  const notas: string[] = [];
  if (!conHistoria) {
    notas.push('La liga factura ↔ aplicación no está calculada en esta base: no se sabe cuáles ya aplicó Kepler, y el RFC del proveedor sólo se tomó de Kepler.');
  }
  const { rfcs, deKepler } = await rfcsDelProveedor(trx, tenant, proveedor, conHistoria);
  if (!(await tieneOcAbiertas(trx, sucursal, proveedor))) {
    notas.push(`El proveedor ${proveedor} no tiene OC abiertas en la sucursal ${sucursal} (de ${DIAS_OC} días): no hay contra qué emparejar.`);
  }
  const base = { sucursal, supplier_code: proveedor, window_days: DIAS_FACTURAS_DEL_PROVEEDOR, applied_measured: conHistoria };
  if (!rfcs.length) {
    notas.push(`Kepler no tiene el RFC del proveedor ${proveedor} y la Suite no lo ha aprendido de sus facturas: no se pueden buscar sus facturas.`);
    return { ...base, invoices: [], truncated: false, notes: notas };
  }
  const { rows } = await trx.raw(
    `SELECT c.uuid, NULLIF(btrim(c.serie), '') AS serie, NULLIF(btrim(c.folio), '') AS folio,
            to_char((c.fecha AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS invoice_date,
            upper(btrim(c.emisor_rfc)) AS issuer_rfc, ${RFC_NORMAL('c.emisor_rfc')} AS rfc_norm,
            c.total::float8 AS total_with_tax, coalesce(c.estatus_sat, 'desconocido') AS sat_status, c.conceptos_count AS concept_count,
            n.id::text AS notice_id, n.sucursal AS notice_sucursal, n.created_by AS notice_by, ${ISO('n.created_at')} AS notice_at,
            ${conHistoria ? `ap.sucursal AS ap_sucursal, ap.folio AS ap_folio, to_char(ap.fecha_aplicacion, 'YYYY-MM-DD') AS ap_fecha`
                          : `NULL::text AS ap_sucursal, NULL::text AS ap_folio, NULL::text AS ap_fecha`}
       FROM fiscal.cfdis c
       LEFT JOIN ${N} n ON n.tenant_id = c.tenant_id AND n.cfdi_id = c.id AND n.status = 'confirmado'
       ${conHistoria ? `LEFT JOIN LATERAL (
          SELECT m.sucursal, m.folio, m.fecha_aplicacion FROM analytics.mv_supplier_invoice_application m
           WHERE m.tenant_id = c.tenant_id AND m.cfdi_id = c.id ORDER BY m.fecha_aplicacion, m.folio LIMIT 1) ap ON true` : ''}
      WHERE c.tenant_id = ? AND c.rol = 'recibidas' AND c.tipo_comprobante = 'I'
        AND upper(coalesce(NULLIF(btrim(c.moneda), ''), 'MXN')) = 'MXN' AND coalesce(c.estatus_sat, '') NOT ILIKE 'cancel%'
        AND (c.fecha AT TIME ZONE 'America/Mexico_City')::date >= (now() AT TIME ZONE 'America/Mexico_City')::date - ?::int
        AND ${RFC_NORMAL('c.emisor_rfc')} IN (SELECT jsonb_array_elements_text(?::jsonb))
      ORDER BY c.fecha DESC, c.uuid
      LIMIT ?`,
    [tenant, DIAS_FACTURAS_DEL_PROVEEDOR, lista(rfcs), MAX_FACTURAS_DEL_PROVEEDOR + 1],
  );
  const filas = rows as FacturaDelProveedorFila[];
  const truncated = filas.length > MAX_FACTURAS_DEL_PROVEEDOR;
  if (truncated) notas.push(`Hay más de ${MAX_FACTURAS_DEL_PROVEEDOR} facturas de ${DIAS_FACTURAS_DEL_PROVEEDOR} días: se muestran las ${MAX_FACTURAS_DEL_PROVEEDOR} más nuevas.`);
  const invoices: FacturaDelProveedor[] = filas.slice(0, MAX_FACTURAS_DEL_PROVEEDOR).map((f) => ({
    uuid: f.uuid, serie: f.serie, folio: f.folio, invoice_date: f.invoice_date, total_with_tax: f.total_with_tax,
    sat_status: f.sat_status, issuer_rfc: f.issuer_rfc, issuer_rfc_in_kepler: deKepler.size ? deKepler.has(String(f.rfc_norm)) : null,
    concept_count: f.concept_count == null ? null : Number(f.concept_count),
    notice: f.notice_id ? { id: f.notice_id, sucursal: String(f.notice_sucursal), created_by: String(f.notice_by), created_at: String(f.notice_at) } : null,
    applied: f.ap_folio ? { sucursal: String(f.ap_sucursal), folio: f.ap_folio, date: String(f.ap_fecha) } : null,
  }));
  return { ...base, invoices, truncated, notes: notas };
}

/**
 * Los RFC del proveedor, comparables: el de Kepler (`kdxd.c10`, en cualquier sucursal) y los que aprendió la liga de
 * `[PQ.150]`. `deKepler` son sólo los primeros: una factura emitida con otro se DICE en la lista (revisión del PR).
 */
async function rfcsDelProveedor(trx: Knex.Transaction, tenant: string, proveedor: string, conHistoria: boolean): Promise<{ rfcs: string[]; deKepler: Set<string> }> {
  const { rows } = await trx.raw(
    `SELECT rfc, bool_or(de_kepler) AS de_kepler FROM (
       SELECT ${RFC_NORMAL('d.c10')} AS rfc, true AS de_kepler FROM kepler_ods.kdxd d WHERE btrim(d.c2) = ?
       ${conHistoria ? `UNION ALL SELECT ${RFC_NORMAL('m.proveedor_rfc')}, false FROM analytics.mv_supplier_invoice_application m
                         WHERE m.tenant_id = ? AND btrim(coalesce(m.proveedor_code, '')) = ?` : ''}
     ) x WHERE rfc IS NOT NULL GROUP BY rfc`,
    conHistoria ? [proveedor, tenant, proveedor] : [proveedor],
  );
  const filas = rows as Array<{ rfc: string; de_kepler: boolean }>;
  return { rfcs: filas.map((r) => r.rfc), deKepler: new Set(filas.filter((r) => r.de_kepler).map((r) => r.rfc)) };
}

/**
 * `[PQ.151]` El XML de una factura recibida de ingreso (la Suite no tiene su PDF: de 1,278 de 30 días, ninguno). Sólo de
 * las facturas DEL PROVEEDOR con que se empareja (las que lista `facturasDelProveedor`): con la llave de avisos no se baja
 * el XML de cualquier factura del tenant, que es lo que pide `FISCAL_CFDI_VER` (revisión independiente del PR).
 */
export async function xmlDeFactura(trx: Knex.Transaction, tenant: string, uuid: string, proveedor: string): Promise<{ nombre: string; xml: string }> {
  const { rfcs } = await rfcsDelProveedor(trx, tenant, proveedor, await historiaLista(trx));
  const { rows: [f] } = rfcs.length ? await trx.raw(
    `SELECT c.uuid, c.xml, NULLIF(btrim(c.serie), '') AS serie, NULLIF(btrim(c.folio), '') AS folio, upper(btrim(c.emisor_rfc)) AS rfc
       FROM fiscal.cfdis c
      WHERE c.tenant_id = ? AND c.uuid IN (?, ?) AND c.rol = 'recibidas' AND c.tipo_comprobante = 'I'
        AND ${RFC_NORMAL('c.emisor_rfc')} IN (SELECT jsonb_array_elements_text(?::jsonb))`,
    [tenant, uuid.toLowerCase(), uuid.toUpperCase(), lista(rfcs)],
  ) : { rows: [] };
  if (!f) throw new AvisoEntregaError('no_encontrado', `No encontré la factura ${uuid} entre las recibidas del proveedor ${proveedor}.`);
  if (!f.xml) throw new AvisoEntregaError('no_encontrado', 'La Suite tiene esa factura pero no su XML.');
  const nombre = [f.rfc, `${f.serie ?? ''}${f.folio ?? ''}`, f.uuid].filter(Boolean).join('_').replace(/[^0-9A-Za-z_-]/g, '') + '.xml';
  return { nombre, xml: String(f.xml) };
}

/**
 * `POST compras/avisos-entrega` — confirma el aviso. Se serializa por proveedor y sucursal (dos avisos a la vez no
 * comprometen el mismo pendiente dos veces) y todo se vuelve a leer dentro del candado. Dos personas con la MISMA
 * factura: la segunda choca con el índice único de la factura viva y recibe un conflicto.
 */
export async function confirmar(trx: Knex.Transaction, tenant: string, quien: Quien, dto: ConfirmarAvisoEntregaDto): Promise<AvisoEntrega> {
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`pq149|${tenant}|${dto.sucursal}|${dto.supplier_code}`]);
  const ctx = await contexto(trx, tenant, dto.uuid, dto.sucursal, dto.supplier_code);
  if (ctx.avisoVivo) throw new AvisoEntregaError('conflicto', 'Esa factura ya tiene un aviso confirmado: cancélalo antes de confirmar otro.');
  const r = confirmarAviso(ctx.conceptos, ctx.equivalencias, ctx.renglones, ctx.factura.invoice_date,
    dto.lines.map((l) => ({ concepto: l.concepto, liga: l.oc_line, factor: l.kepler_factor ?? null })));
  if ('errores' in r) throw new AvisoEntregaError('invalida', r.errores.join(' '));

  const autor = (quien.username ?? '').trim() || quien.userId;
  try {
    const [nuevo] = await trx(N).insert({
      tenant_id: tenant, sucursal: dto.sucursal, supplier_code: dto.supplier_code, cfdi_id: ctx.factura.cfdi_id,
      created_by: autor, updated_by: autor,
    }).returning('id');
    await trx(L).insert(r.renglones.map((x) => ({
      tenant_id: tenant, notice_id: nuevo.id, concept_index: x.concepto, sku: x.sku,
      kepler_factor: x.liga ? x.factor : null,
      oc_subtipo: x.liga?.subtipo ?? null, oc_folio: x.liga?.folio ?? null, oc_renglon: x.liga?.renglon ?? null,
      oc_price: x.liga ? x.precioOc : null, oc_quantity: x.cantidadOc, oc_pending_before: x.liga ? x.pendienteOc : null,
      scale_side: x.escala?.lado ?? null, scale_factor: x.escala?.factor ?? null, price_comparison: x.comparacion,
      line_state: x.estado, linked_by: x.ligadoPor, created_by: autor,
    })));
    return await leerAviso(trx, tenant, String(nuevo.id));
  } catch (e) {
    const codigo = (e as { code?: string })?.code;
    if (codigo === '23505') throw new AvisoEntregaError('conflicto', 'Otra persona acaba de confirmar un aviso con esta factura: vuelve a abrirla.');
    // Red de seguridad: si la base rechaza un renglón por una regla que el contrato no vio, es un 400 con su motivo, no un 500.
    // 22003 = un número que no cabe en su columna.
    if (codigo === '23514' || codigo === '23502' || codigo === '22003') {
      throw new AvisoEntregaError('invalida', 'La base no aceptó el aviso: algún renglón no es coherente (cantidad, escala o liga).');
    }
    throw e;
  }
}

interface RenglonGuardado {
  concept_index: number;
  sku: string | null;
  kepler_factor: number | null;
  oc_subtipo: string | null;
  oc_folio: string | null;
  oc_renglon: number | null;
  oc_price: number | null;
  oc_quantity: number | null;
  oc_pending_before: number | null;
  scale_side: LadoEscala | null;
  scale_factor: number | null;
  price_comparison: RenglonDelAviso['comparison'];
  line_state: EstadoRenglonAviso;
  linked_by: LigadoPor;
}

const ISO = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** `GET compras/avisos-entrega/:id` — el aviso con su factura y cada concepto, leído del XML. */
export async function leerAviso(trx: Knex.Transaction, tenant: string, id: string): Promise<AvisoEntrega> {
  const { rows: [a] } = await trx.raw(
    `SELECT id::text AS id, sucursal, supplier_code, cfdi_id::text AS cfdi_id, status, created_by, ${ISO('created_at')} AS created_at,
            cancel_reason, cancelled_by, ${ISO('cancelled_at')} AS cancelled_at
       FROM ${N} WHERE tenant_id = ? AND id = ?`,
    [tenant, id],
  );
  if (!a) throw new AvisoEntregaError('no_encontrado', 'No existe ese aviso.');
  const { rows } = await trx.raw(
    `SELECT concept_index, sku, kepler_factor::float8 AS kepler_factor, oc_subtipo, oc_folio, oc_renglon,
            oc_price::float8 AS oc_price, oc_quantity::float8 AS oc_quantity, oc_pending_before::float8 AS oc_pending_before,
            scale_side, scale_factor::float8 AS scale_factor, price_comparison, line_state, linked_by
       FROM ${L} WHERE tenant_id = ? AND notice_id = ? ORDER BY concept_index`,
    [tenant, id],
  );
  const factura = await leerFacturaPorId(trx, tenant, a.cfdi_id);
  const conceptos = new Map((await leerConceptos(trx, tenant, a.cfdi_id)).map((c) => [c.concepto, c] as const));
  const guardados = rows as RenglonGuardado[];
  // [PQ.151] El producto y la unidad de cada renglón de OC ligado, de Kepler (no se copian al aviso: se leen).
  const folios = guardados.map((g) => g.oc_folio).filter((x): x is string => !!x);
  const { rows: ocRows } = folios.length ? await trx.raw(
    `SELECT o.c5::text AS subtipo, btrim(o.c6) AS folio, o.c7::int AS renglon, NULLIF(btrim(o.c10), '') AS name, NULLIF(btrim(o.c11), '') AS unit
       FROM kepler_ods.kdm2 o
      WHERE o.sucursal = ? AND btrim(o.c1) = o.sucursal AND o.c2 = 'X' AND o.c3 = 'A' AND o.c4 = 35
        AND btrim(o.c6) IN (SELECT jsonb_array_elements_text(?::jsonb))`,
    [a.sucursal, lista(folios)],
  ) : { rows: [] };
  const delRenglon = new Map((ocRows as Array<OcLineRef & { name: string | null; unit: string | null }>).map((o) => [claveRenglonOc(o), o] as const));
  const lines: RenglonDelAviso[] = guardados.map((g) => {
    const c = conceptos.get(g.concept_index);
    const neto = c ? c.importe - Number(c.descuento ?? 0) : null;
    const kepler = c && g.kepler_factor ? c.cantidad * g.kepler_factor : null;
    const escala = g.scale_side ? { lado: g.scale_side, factor: Number(g.scale_factor) } : null;
    return {
      ...(c ? delConcepto(c) : { concepto: g.concept_index, supplier_item_code: null, description: null, invoiced_quantity: 0,
        invoiced_unit: null, amount_before_tax: 0, discount_before_tax: 0 }),
      state: g.line_state, sku: g.sku, kepler_factor: g.kepler_factor,
      oc_line: g.oc_folio ? { subtipo: String(g.oc_subtipo), folio: g.oc_folio, renglon: Number(g.oc_renglon) } : null,
      oc_quantity: g.oc_quantity,
      invoiced_price_before_tax: neto != null && kepler ? neto / kepler : null,
      oc_price_equivalent_before_tax: g.oc_price && escala ? precioOcEquivalente(g.oc_price, escala) : null,
      scale: escala ? { side: escala.lado, factor: escala.factor } : null, comparison: g.price_comparison,
      pending_before: g.oc_pending_before, linked_by: g.linked_by,
      ...(g.oc_folio ? (() => {
        const o = delRenglon.get(claveRenglonOc({ subtipo: String(g.oc_subtipo), folio: g.oc_folio, renglon: Number(g.oc_renglon) }));
        return { oc_name: o?.name ?? null, oc_unit: o?.unit ?? null };
      })() : {}),
    };
  });
  return {
    id: a.id, sucursal: a.sucursal, supplier_code: a.supplier_code, status: a.status as EstadoAviso, invoice: facturaPublica(factura), lines,
    passes_alone: avisoPasaSolo(guardados.map((g) => ({ estado: g.line_state, pendienteOc: g.oc_pending_before }))),
    created_by: a.created_by, created_at: a.created_at, cancel_reason: a.cancel_reason, cancelled_by: a.cancelled_by, cancelled_at: a.cancelled_at,
  };
}

/** La sucursal de un aviso (para preguntar el alcance antes de leerlo o cancelarlo). */
export async function sucursalDelAviso(trx: Knex.Transaction, tenant: string, id: string): Promise<string> {
  const { rows: [a] } = await trx.raw(`SELECT sucursal FROM ${N} WHERE tenant_id = ? AND id = ?`, [tenant, id]);
  if (!a) throw new AvisoEntregaError('no_encontrado', 'No existe ese aviso.');
  return a.sucursal as string;
}

/** `POST compras/avisos-entrega/:id/cancelar` — cancelar no borra: estado, motivo, quién y cuándo. Libera la factura. */
export async function cancelar(trx: Knex.Transaction, tenant: string, quien: Quien, id: string, motivo: string): Promise<AvisoEntrega> {
  const autor = (quien.username ?? '').trim() || quien.userId;
  let hecho: number;
  try {
    hecho = await trx(N)
      .where({ tenant_id: tenant, id, status: 'confirmado' })
      .update({ status: 'cancelado', cancel_reason: motivo, cancelled_at: trx.fn.now(), cancelled_by: autor, updated_at: trx.fn.now(), updated_by: autor });
  } catch (e) {
    // Red de seguridad: un motivo que la base rechaza (el CHECK de 10 caracteres) es un 400, no un 500.
    if ((e as { code?: string })?.code === '23514') throw new AvisoEntregaError('invalida', 'La base no aceptó el motivo: escribe por qué se cancela (al menos 10 letras).');
    throw e;
  }
  if (!hecho) {
    await sucursalDelAviso(trx, tenant, id);   // 404 si no existe
    throw new AvisoEntregaError('conflicto', 'Ese aviso ya estaba cancelado.');
  }
  return leerAviso(trx, tenant, id);
}

// ── `[PQ.112.5]` N2 · La bandeja del apartado «Vale de entrada» ───────────────────────────────────────────────────

/** Lo que el repo entrega a la bandeja; el servicio agrega lo que depende de la persona (`can_confirm`, las sucursales que ve). */
export interface BandejaLeida {
  pending: Array<Omit<FacturaPorRegistrar, 'destinations'> & { destinations: Array<{ sucursal: string; supplier_code: string; supplier_name: string | null; open_oc: number }> }>;
  pending_truncated: boolean;
  confirmed: AvisoConfirmadoEnBandeja[];
  confirmed_truncated: boolean;
  applied_measured: boolean;
}

/** Desde la medianoche de México de hace `n` días, como RANGO sobre la columna: así usa su índice (anexo R, M22: 1.1 s → 0.1–0.35 s). */
const DESDE_DIAS_MX = `((now() AT TIME ZONE 'America/Mexico_City')::date - ?::int)::timestamp AT TIME ZONE 'America/Mexico_City'`;

/**
 * El desglose del CFDI como un ticket (Edgar, 2026-12-20): SubTotal (sin impuestos, antes del descuento), descuento e
 * impuestos (trasladados menos retenidos). Sin ningún dato de impuestos sale `null`, no cero: no se pinta lo no medido.
 */
const DESGLOSE_CFDI = (c: string) => `${c}.subtotal::float8 AS subtotal_before_tax,
              CASE WHEN ${c}.subtotal IS NULL THEN NULL ELSE coalesce(${c}.descuento, 0)::float8 END AS discount_before_tax,
              CASE WHEN ${c}.total_trasladados IS NULL AND ${c}.total_retenidos IS NULL THEN NULL
                   ELSE (coalesce(${c}.total_trasladados, 0) - coalesce(${c}.total_retenidos, 0))::float8 END AS taxes`;

/**
 * `[PQ.112.5]` La bandeja: las facturas recibidas de la ventana que esperan su vale, cada una con las sucursales donde su
 * proveedor tiene OC abiertas, y los avisos confirmados. `sucursales` = las que la persona ve (`null` = toda la red);
 * una factura sin ninguna sucursal visible no sale. No arma la propuesta (6 minutos para la red, anexo R M20).
 *
 * El universo es el de M19 (facturas recibidas de ingreso, en pesos, no canceladas ante el SAT, sin aplicar en Kepler)
 * menos las que ya tienen aviso confirmado, y el proveedor sale de los mismos RFC que `facturasDelProveedor`.
 */
export async function bandejaValeEntrada(trx: Knex.Transaction, tenant: string, sucursales: readonly string[] | null): Promise<BandejaLeida> {
  const conHistoria = await historiaLista(trx);
  const enSucursal = sucursales ? `AND h.sucursal IN (SELECT jsonb_array_elements_text(?::jsonb))` : '';
  const { rows: pend } = await trx.raw(
    `WITH f AS MATERIALIZED (
       SELECT c.id, c.uuid, c.fecha, NULLIF(btrim(c.serie), '') AS serie, NULLIF(btrim(c.folio), '') AS folio,
              upper(btrim(c.emisor_rfc)) AS issuer_rfc, NULLIF(btrim(c.emisor_nombre), '') AS issuer_name,
              c.total::float8 AS total_with_tax, coalesce(c.estatus_sat, 'desconocido') AS sat_status, c.conceptos_count AS concept_count,
              ${DESGLOSE_CFDI('c')},
              ${RFC_NORMAL('c.emisor_rfc')} AS rfc
         FROM fiscal.cfdis c
        WHERE c.tenant_id = ? AND c.rol = 'recibidas' AND c.tipo_comprobante = 'I'
          AND upper(coalesce(NULLIF(btrim(c.moneda), ''), 'MXN')) = 'MXN' AND coalesce(c.estatus_sat, '') NOT ILIKE 'cancel%'
          AND c.fecha >= ${DESDE_DIAS_MX}
          AND NOT EXISTS (SELECT 1 FROM ${N} n WHERE n.tenant_id = c.tenant_id AND n.cfdi_id = c.id AND n.status = 'confirmado')
          ${conHistoria ? `AND NOT EXISTS (SELECT 1 FROM analytics.mv_supplier_invoice_application m WHERE m.tenant_id = c.tenant_id AND m.cfdi_id = c.id)` : ''}),
     prov AS MATERIALIZED (
       SELECT ${RFC_NORMAL('d.c10')} AS rfc, btrim(d.c2) AS code FROM kepler_ods.kdxd d
        WHERE btrim(coalesce(d.c2, '')) <> '' AND ${RFC_NORMAL('d.c10')} IN (SELECT rfc FROM f)
       ${conHistoria ? `UNION SELECT ${RFC_NORMAL('m.proveedor_rfc')}, btrim(m.proveedor_code) FROM analytics.mv_supplier_invoice_application m
        WHERE m.tenant_id = ? AND btrim(coalesce(m.proveedor_code, '')) <> '' AND ${RFC_NORMAL('m.proveedor_rfc')} IN (SELECT rfc FROM f)` : ''}),
     oc AS (
       SELECT h.sucursal, btrim(h.c10) AS code, count(DISTINCT btrim(h.c6))::int AS n, NULLIF(btrim(max(h.c32)), '') AS name
         FROM kepler_ods.kdm1 h
        WHERE h.c2 = 'X' AND h.c3 = 'A' AND h.c4 = 35 AND btrim(h.c1) = h.sucursal
          AND COALESCE(NULLIF(btrim(h.c43), ''), 'N') NOT IN ('F', 'C') AND h.c9::date >= current_date - ${DIAS_OC}
          AND btrim(h.c10) IN (SELECT code FROM prov) ${enSucursal}
        GROUP BY 1, 2)
     SELECT f.uuid, f.serie, f.folio, to_char((f.fecha AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS invoice_date,
            f.issuer_rfc, f.issuer_name, f.subtotal_before_tax, f.discount_before_tax, f.taxes, f.total_with_tax, f.sat_status, f.concept_count,
            jsonb_agg(jsonb_build_object('sucursal', oc.sucursal, 'supplier_code', oc.code, 'supplier_name', oc.name, 'open_oc', oc.n)
                      ORDER BY oc.sucursal, oc.code) AS destinations
       FROM f JOIN (SELECT DISTINCT rfc, code FROM prov) p ON p.rfc = f.rfc JOIN oc ON oc.code = p.code
      GROUP BY f.id, f.uuid, f.fecha, f.serie, f.folio, f.issuer_rfc, f.issuer_name, f.subtotal_before_tax, f.discount_before_tax, f.taxes, f.total_with_tax, f.sat_status, f.concept_count
      ORDER BY f.fecha DESC, f.uuid
      LIMIT ?`,
    [tenant, DIAS_FACTURAS_DEL_PROVEEDOR, ...(conHistoria ? [tenant] : []), ...(sucursales ? [lista(sucursales)] : []), MAX_BANDEJA_VALE + 1],
  );
  const enAvisos = sucursales ? `AND n.sucursal IN (SELECT jsonb_array_elements_text(?::jsonb))` : '';
  const { rows: conf } = await trx.raw(
    `SELECT n.id::text AS id, n.sucursal, n.supplier_code, n.created_by, ${ISO('n.created_at')} AS created_at,
            c.uuid, NULLIF(btrim(c.serie), '') AS serie, NULLIF(btrim(c.folio), '') AS folio,
            to_char((c.fecha AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS invoice_date,
            NULLIF(btrim(c.emisor_nombre), '') AS issuer_name, c.total::float8 AS total_with_tax, ${DESGLOSE_CFDI('c')},
            (SELECT count(*)::int FROM ${L} l WHERE l.tenant_id = n.tenant_id AND l.notice_id = n.id) AS lines,
            (SELECT count(l.oc_folio)::int FROM ${L} l WHERE l.tenant_id = n.tenant_id AND l.notice_id = n.id) AS linked_lines,
            ${conHistoria ? `ap.sucursal AS ap_sucursal, ap.folio AS ap_folio, to_char(ap.fecha_aplicacion, 'YYYY-MM-DD') AS ap_fecha`
                          : `NULL::text AS ap_sucursal, NULL::text AS ap_folio, NULL::text AS ap_fecha`}
       FROM ${N} n
       JOIN fiscal.cfdis c ON c.tenant_id = n.tenant_id AND c.id = n.cfdi_id
       ${conHistoria ? `LEFT JOIN LATERAL (
          SELECT m.sucursal, m.folio, m.fecha_aplicacion FROM analytics.mv_supplier_invoice_application m
           WHERE m.tenant_id = n.tenant_id AND m.cfdi_id = n.cfdi_id ORDER BY m.fecha_aplicacion, m.folio LIMIT 1) ap ON true` : ''}
      WHERE n.tenant_id = ? AND n.status = 'confirmado' AND n.created_at >= ${DESDE_DIAS_MX} ${enAvisos}
      ORDER BY n.created_at DESC, n.id
      LIMIT ?`,
    [tenant, DIAS_AVISOS_CONFIRMADOS, ...(sucursales ? [lista(sucursales)] : []), MAX_BANDEJA_VALE + 1],
  );
  type FilaConfirmada = Omit<AvisoConfirmadoEnBandeja, 'applied'> & { ap_sucursal: string | null; ap_folio: string | null; ap_fecha: string | null };
  return {
    pending: (pend as BandejaLeida['pending']).slice(0, MAX_BANDEJA_VALE).map((f) => ({
      ...f, concept_count: f.concept_count == null ? null : Number(f.concept_count),
      destinations: f.destinations.map((d) => ({ ...d, open_oc: Number(d.open_oc) })),
    })),
    pending_truncated: pend.length > MAX_BANDEJA_VALE,
    confirmed: (conf as FilaConfirmada[]).slice(0, MAX_BANDEJA_VALE).map(({ ap_sucursal, ap_folio, ap_fecha, ...a }) => ({
      ...a, applied: ap_folio ? { sucursal: String(ap_sucursal), folio: ap_folio, date: String(ap_fecha) } : null,
    })),
    confirmed_truncated: conf.length > MAX_BANDEJA_VALE,
    applied_measured: conHistoria,
  };
}
