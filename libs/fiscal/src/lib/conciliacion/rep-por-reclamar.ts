import { diasEntreFechas } from '@megadulces/platform-core';
import type {
  FiscalEstadoRepDto, FiscalFacturaSinRepDto, FiscalProveedorRepDto, FiscalReclamoRepDto, FiscalRepPorReclamarDto,
} from '@megadulces/contracts';
import { limiteDelRep, normaFiscalDelCfdi } from '@megadulces/contracts/finance/norma-fiscal-cfdi';

/**
 * `[PGP.259]` **REP por reclamar, por proveedor.** El contrato y las definiciones (vencida, por vencer, sin ligar,
 * sin pago, qué se suma) están en `fiscal-rep-por-reclamar.contract.ts`. Aquí, la consulta y el armado puro.
 *
 * Medido en prod el 2026-12-14, PPD recibidas de 2026 sin REP (vigentes): 250 vencidas, 83 por vencer, 726 sin
 * pago, 439 sin ligar. La consulta tarda alrededor de 1 s. El primer corte (R1) usaba «sin saldo en Kepler» como
 * «pagada»: escondía las de pago parcial, que también deben su REP, y contaba las saldadas sólo con notas.
 */

/** Una fila de `sqlRepPorReclamar`. */
export interface FilaSinRep {
  uuid: string;
  fecha: string;
  serie_folio: string | null;
  moneda: string | null;
  total: number | string;
  iva: number | string | null;
  ieps: number | string | null;
  emisor_rfc: string;
  emisor_nombre: string | null;
  /** `con_pago`: Kepler le aplicó un pago o ContPAQi tiene su egreso; la vence o no la regla del plazo, en TS. */
  estado: 'con_pago' | 'sin_pago' | 'sin_ligar';
  primer_pago: string | null;
  /** De dónde sale `primer_pago`: Kepler manda; si no lo ve, la póliza de egreso de ContPAQi. */
  pago_fuente: 'kepler' | 'contpaqi' | null;
  documentos: string | null;
  ultimo_rep: string | null;
  estatus_sat: string | null;
}

/** Un reclamo vivo de `fiscal.rep_claims`, el más nuevo primero. */
export interface ReclamoVivo {
  id: string;
  emisor_rfc: string;
  invoice_uuids: string[];
  claimed_on: string;
  claimed_by: string | null;
}

/**
 * Las PPD recibidas desde `?` (fecha en hora de México) sin REP en ninguna fuente, con su primer pago en Kepler. Es
 * un CANDIDATO (anexo NF §3.3): trae todos los estatus y la cancelada la saca `normaFiscalDelCfdi`.
 *
 * El pago: las aplicaciones de `kdxf` (cargo `X-D-25/26/60` → abono `X-A-20`, la entrada a la que se liga la
 * factura), sin las de un pago cancelado (`kdm1.c43 = 'C'`). La liga entra por el índice de `kdxf` (sucursal,
 * almacén, acreedor).
 *
 * El segundo testigo del pago (R3, 2026-12-15): la póliza de EGRESO de ContPAQi (`tipo_pol = 2`) que trae asociado
 * el UUID de la factura. Sirve donde Kepler no ve el pago: gastos que no entran como `X-A-20`, facturas que la liga
 * no alcanza. Medido: donde hay los dos, 236 de 237 egresos caen a 7 días o menos del pago de Kepler (mediana 0).
 * Kepler manda cuando existe. El arreglo `= ANY(...)` deja que el filtro baje a los índices por UUID de la vista
 * (con `IN (SELECT ...)` tardaba 11 s; así, menos de 2).
 */
/** El egreso de ContPAQi por factura. Si la base no tiene la vista (dev, CI), se usa `EGRESOS_VACIO` y se declara. */
const EGRESOS = `eg AS (
  SELECT e.cfdi_uuid AS uk, min(e.fecha) AS primero
    FROM analytics.v_contpaqi_cfdi_poliza e
   WHERE e.tipo_pol = 2 AND e.cfdi_uuid = ANY((SELECT array_agg(uk) FROM sin)::text[])
   GROUP BY e.cfdi_uuid)`;
const EGRESOS_VACIO = `eg AS (SELECT NULL::text AS uk, NULL::date AS primero WHERE false)`;

/** La consulta, con o sin el egreso de ContPAQi como segundo testigo del pago. */
export const sqlRepPorReclamar = (conEgresos: boolean): string => SQL_BASE.replace('/*EGRESOS*/', conEgresos ? EGRESOS : EGRESOS_VACIO);

const SQL_BASE = `
WITH u AS (
  SELECT c.uuid::text AS uuid, upper(c.uuid::text) AS uk, c.fecha, c.estatus_sat, c.emisor_rfc::text AS emisor_rfc, c.emisor_nombre,
         NULLIF(concat_ws('-', NULLIF(btrim(c.serie), ''), NULLIF(btrim(c.folio), '')), '') AS serie_folio,
         c.moneda, c.total,
         (c.impuestos->>'iva_trasladado')::numeric AS iva, (c.impuestos->>'ieps_trasladado')::numeric AS ieps
    FROM fiscal.cfdis c
   WHERE c.rol = 'recibidas' AND c.tipo_comprobante = 'I' AND c.metodo_pago = 'PPD'
     AND c.fecha >= (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'),
rep AS (
  SELECT r.factura_uuid AS uk FROM analytics.v_rep_de_factura r WHERE r.cancelado_en IS NULL AND r.factura_uuid IN (SELECT uk FROM u)
  UNION
  SELECT upper(l.docto_uuid) FROM fiscal.cfdi_payment_links l WHERE upper(l.docto_uuid) IN (SELECT uk FROM u)),
sin AS (SELECT u.* FROM u WHERE NOT EXISTS (SELECT 1 FROM rep WHERE rep.uk = u.uk)),
lig AS (
  SELECT upper(a.cfdi_uuid) AS uk, a.sucursal, a.almacen, a.proveedor_code, a.subtipo, a.folio
    FROM analytics.mv_supplier_invoice_application a WHERE upper(a.cfdi_uuid) IN (SELECT uk FROM sin)),
pag AS (
  SELECT l.uk, min(x.c3)::date AS primero
    FROM lig l
    JOIN kepler_ods.kdxf x
      ON x.sucursal = l.sucursal AND x.c1 = l.almacen AND x.c2 = l.proveedor_code
     AND x.c7 = 20 AND x.c8 = l.subtipo AND btrim(x.c9) = btrim(l.folio) AND x.c4 IN (25, 26, 60)
   WHERE NOT EXISTS (
     SELECT 1 FROM kepler_ods.kdm1 m
      WHERE m.sucursal = x.sucursal AND m.c1 = x.c1 AND m.c2 = 'X' AND m.c3 = 'D'
        AND m.c4 = x.c4 AND m.c5 = x.c5 AND m.c6 = x.c6 AND m.c10 = x.c2 AND m.c43 = 'C')
   GROUP BY l.uk),
/*EGRESOS*/,
ult AS (
  SELECT e.emisor_rfc, max(e.f) AS f FROM (
    SELECT r.emisor_rfc, r.rep_timbrado AS f FROM analytics.v_rep_de_factura r WHERE r.emisor_rfc IN (SELECT emisor_rfc FROM sin)
    UNION ALL
    SELECT p.emisor_rfc::text, p.fecha AT TIME ZONE 'America/Mexico_City' FROM fiscal.cfdis p
     WHERE p.rol = 'recibidas' AND p.tipo_comprobante = 'P' AND p.emisor_rfc IN (SELECT emisor_rfc FROM sin)) e
   GROUP BY e.emisor_rfc)
SELECT s.uuid, s.estatus_sat, to_char(s.fecha AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS fecha, s.serie_folio, s.moneda,
       s.total::float8 AS total, s.iva::float8 AS iva, s.ieps::float8 AS ieps, s.emisor_rfc, s.emisor_nombre,
       CASE WHEN p.uk IS NOT NULL OR eg.uk IS NOT NULL THEN 'con_pago'
            WHEN NOT EXISTS (SELECT 1 FROM lig WHERE lig.uk = s.uk) THEN 'sin_ligar'
            ELSE 'sin_pago' END AS estado,
       to_char(COALESCE(p.primero, eg.primero), 'YYYY-MM-DD') AS primer_pago,
       CASE WHEN p.uk IS NOT NULL THEN 'kepler' WHEN eg.uk IS NOT NULL THEN 'contpaqi' END AS pago_fuente,
       (SELECT string_agg(DISTINCT l.sucursal || '-' || l.subtipo || '-' || l.folio, ', ') FROM lig l WHERE l.uk = s.uk) AS documentos,
       to_char(ult.f, 'YYYY-MM-DD') AS ultimo_rep
  FROM sin s LEFT JOIN pag p ON p.uk = s.uk LEFT JOIN eg ON eg.uk = s.uk LEFT JOIN ult ON ult.emisor_rfc = s.emisor_rfc`;

/** Los reclamos vivos del tenant (RLS), el más nuevo primero, con quién los marcó. */
export const SQL_RECLAMOS_VIVOS = `
SELECT r.id::text AS id, r.emisor_rfc, r.invoice_uuids, to_char(r.claimed_on, 'YYYY-MM-DD') AS claimed_on,
       COALESCE(NULLIF(btrim(u.nombre), ''), u.username) AS claimed_by
  FROM fiscal.rep_claims r
  LEFT JOIN identity.users u ON u.id = r.claimed_by AND u.tenant_id = r.tenant_id
 WHERE r.reversed_at IS NULL AND r.deleted_at IS NULL
 ORDER BY r.claimed_on DESC, r.claimed_at DESC`;

const centavos = (v: number | string | null): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};

/** Lo que cada factura y cada proveedor saben de los reclamos vivos. */
interface Reclamos {
  porRfc: Map<string, ReclamoVivo>;
  porUuid: Map<string, string>;
}

function indexarReclamos(reclamos: readonly ReclamoVivo[]): Reclamos {
  const porRfc = new Map<string, ReclamoVivo>();
  const porUuid = new Map<string, string>();
  for (const r of reclamos) {
    const previo = porRfc.get(r.emisor_rfc);
    if (!previo || r.claimed_on > previo.claimed_on) porRfc.set(r.emisor_rfc, r);
    for (const u of r.invoice_uuids) {
      const k = u.toUpperCase();
      const d = porUuid.get(k);
      if (!d || r.claimed_on > d) porUuid.set(k, r.claimed_on);
    }
  }
  return { porRfc, porUuid };
}

type FilaConEstado = FilaSinRep & { estadoRep: FiscalEstadoRepDto; limite: string | null };

/** Agrupa por proveedor: facturas de la más vieja a la más nueva; el de más impuestos en juego primero. */
function porProveedor(filas: FilaConEstado[], hoy: string, rec: Reclamos): FiscalProveedorRepDto[] {
  const grupos = new Map<string, FilaConEstado[]>();
  for (const f of filas) {
    const g = grupos.get(f.emisor_rfc);
    if (g) g.push(f); else grupos.set(f.emisor_rfc, [f]);
  }
  const out: FiscalProveedorRepDto[] = [];
  for (const [rfc, g] of grupos) {
    g.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.uuid.localeCompare(b.uuid));
    let total = 0, iva = 0, ieps = 0, sinDesglose = 0, fuera = 0, diasMax = 0, sinReclamar = 0;
    const facturas: FiscalFacturaSinRepDto[] = g.map((f) => {
      const moneda = (f.moneda ?? '').toUpperCase() || 'MXN';
      const t = centavos(f.total) ?? 0, i = centavos(f.iva), e = centavos(f.ieps);
      const dias = diasEntreFechas(f.fecha, hoy);
      if (dias > diasMax) diasMax = dias;
      if (moneda !== 'MXN') fuera++;
      else {
        total += t;
        if (i == null || e == null) sinDesglose++;
        else { iva += i; ieps += e; }
      }
      const reclamada = rec.porUuid.get(f.uuid.toUpperCase()) ?? null;
      if (!reclamada) sinReclamar++;
      return {
        uuid: f.uuid, fecha: f.fecha, dias, serie_folio: f.serie_folio, moneda,
        total: t / 100, iva: i == null ? null : i / 100, ieps: e == null ? null : e / 100,
        estado: f.estadoRep, documentos: f.documentos,
        primer_pago: f.primer_pago, pago_fuente: f.pago_fuente ?? null, limite_rep: f.limite, reclamada_el: reclamada,
      };
    });
    const r = rec.porRfc.get(rfc);
    const reclamo: FiscalReclamoRepDto | null = r
      ? { id: r.id, claimed_on: r.claimed_on, claimed_by: r.claimed_by, facturas: r.invoice_uuids.length }
      : null;
    out.push({
      emisor_rfc: rfc, emisor_nombre: g.find((f) => f.emisor_nombre)?.emisor_nombre ?? null,
      ultimo_rep: g.reduce<string | null>((m, f) => (f.ultimo_rep && (!m || f.ultimo_rep > m) ? f.ultimo_rep : m), null),
      facturas, total: total / 100, iva: iva / 100, ieps: ieps / 100,
      sin_desglose: sinDesglose, fuera_de_suma: fuera, dias_mas_vieja: diasMax,
      reclamo, sin_reclamar: sinReclamar,
    });
  }
  return out.sort((a, b) =>
    (b.iva + b.ieps) - (a.iva + a.ieps) || b.facturas.length - a.facturas.length || a.emisor_rfc.localeCompare(b.emisor_rfc));
}

/** Una factura que el SAT tiene cancelada no debe REP: lo decide la norma fiscal, no una comparación local. */
function cancelada(f: FilaSinRep, hoy: string): boolean {
  const n = normaFiscalDelCfdi({
    cfdi: {
      uuid: f.uuid, rol: 'recibidas', fecha: f.fecha, estatus_sat: f.estatus_sat, metodo_pago: 'PPD', forma_pago: null,
      receptor_uso_cfdi: null, receptor_regimen: null, emisor_regimen: null, emisor_rfc: f.emisor_rfc, tipo_comprobante: 'I',
    },
    uso: 'compra', fecha_operacion: hoy, hoy,
  });
  return n.motivos.some((m) => m.regla === 'cancelada');
}

export function armarRepPorReclamar(
  todas: FilaSinRep[],
  ctx: { desde: string; hoy: string; fuentes: FiscalRepPorReclamarDto['fuentes']; reclamos?: readonly ReclamoVivo[] },
): FiscalRepPorReclamarDto {
  const rec = indexarReclamos(ctx.reclamos ?? []);
  const vencidas: FilaConEstado[] = [], porVencer: FilaConEstado[] = [], sinLigar: FilaConEstado[] = [];
  let sinPago = 0;
  for (const f of todas) {
    if (cancelada(f, ctx.hoy)) continue;
    if (f.estado === 'sin_ligar') { sinLigar.push({ ...f, estadoRep: 'sin_ligar', limite: null }); continue; }
    if (f.estado === 'sin_pago' || !f.primer_pago) { sinPago++; continue; }
    const limite = limiteDelRep(f.primer_pago);
    if (ctx.hoy > limite) vencidas.push({ ...f, estadoRep: 'vencida', limite });
    else porVencer.push({ ...f, estadoRep: 'por_vencer', limite });
  }
  return {
    desde: ctx.desde,
    hoy: ctx.hoy,
    proveedores: porProveedor(vencidas, ctx.hoy, rec),
    por_vencer: porProveedor(porVencer, ctx.hoy, rec),
    sin_ligar: porProveedor(sinLigar, ctx.hoy, rec),
    sin_pago: sinPago,
    fuentes: ctx.fuentes,
  };
}
