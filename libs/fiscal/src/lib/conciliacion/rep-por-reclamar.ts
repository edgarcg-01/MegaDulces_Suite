import { diasEntreFechas } from '@megadulces/platform-core';
import type { FiscalFacturaSinRepDto, FiscalProveedorRepDto, FiscalRepPorReclamarDto } from '@megadulces/contracts';
import { normaFiscalDelCfdi } from '@megadulces/contracts/finance/norma-fiscal-cfdi';

/**
 * `[PGP.259]` **REP por reclamar, por proveedor.** El contrato y las definiciones («pagada», «sin ligar»,
 * qué se suma) están en `fiscal-rep-por-reclamar.contract.ts`. Aquí, la consulta y el armado puro.
 *
 * Medido en prod el 2026-12-14, PPD recibidas de 2026 sin REP: 341 pagadas, 721 abiertas, 444 sin ligar —
 * el mismo reparto que el primer paso de `[PGP.259]`. La consulta tarda 1 a 3 s.
 */

/** Una fila de `SQL_REP_POR_RECLAMAR`. */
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
  estado: 'pagada' | 'abierta' | 'sin_ligar';
  documentos: string | null;
  ultimo_rep: string | null;
  estatus_sat: string | null;
}

/**
 * Las PPD recibidas desde `?` (fecha en hora de México) sin REP en ninguna fuente, con su estado de pago en
 * Kepler. Es un CANDIDATO (anexo NF §3.3): trae todos los estatus y la cancelada la saca `normaFiscalDelCfdi`. Una factura ligada a varios documentos está abierta si **alguno** tiene saldo.
 */
export const SQL_REP_POR_RECLAMAR = `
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
  SELECT upper(a.cfdi_uuid) AS uk, a.sucursal, a.subtipo, a.folio
    FROM analytics.mv_supplier_invoice_application a WHERE upper(a.cfdi_uuid) IN (SELECT uk FROM sin)),
abi AS (
  SELECT DISTINCT l.uk FROM lig l
    JOIN analytics.v_supplier_payables p ON p.sucursal = l.sucursal AND p.doc_sub = l.subtipo AND p.folio = l.folio AND p.pendiente > 1),
ult AS (
  SELECT e.emisor_rfc, max(e.f) AS f FROM (
    SELECT r.emisor_rfc, r.rep_timbrado AS f FROM analytics.v_rep_de_factura r WHERE r.emisor_rfc IN (SELECT emisor_rfc FROM sin)
    UNION ALL
    SELECT p.emisor_rfc::text, p.fecha AT TIME ZONE 'America/Mexico_City' FROM fiscal.cfdis p
     WHERE p.rol = 'recibidas' AND p.tipo_comprobante = 'P' AND p.emisor_rfc IN (SELECT emisor_rfc FROM sin)) e
   GROUP BY e.emisor_rfc)
SELECT s.uuid, s.estatus_sat, to_char(s.fecha AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS fecha, s.serie_folio, s.moneda,
       s.total::float8 AS total, s.iva::float8 AS iva, s.ieps::float8 AS ieps, s.emisor_rfc, s.emisor_nombre,
       CASE WHEN NOT EXISTS (SELECT 1 FROM lig WHERE lig.uk = s.uk) THEN 'sin_ligar'
            WHEN EXISTS (SELECT 1 FROM abi WHERE abi.uk = s.uk) THEN 'abierta' ELSE 'pagada' END AS estado,
       (SELECT string_agg(DISTINCT l.sucursal || '-' || l.subtipo || '-' || l.folio, ', ') FROM lig l WHERE l.uk = s.uk) AS documentos,
       to_char(ult.f, 'YYYY-MM-DD') AS ultimo_rep
  FROM sin s LEFT JOIN ult ON ult.emisor_rfc = s.emisor_rfc`;

const centavos = (v: number | string | null): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};

/** Agrupa por proveedor: facturas de la más vieja a la más nueva; el de más impuestos en juego primero. */
function porProveedor(filas: FilaSinRep[], hoy: string): FiscalProveedorRepDto[] {
  const grupos = new Map<string, FilaSinRep[]>();
  for (const f of filas) {
    const g = grupos.get(f.emisor_rfc);
    if (g) g.push(f); else grupos.set(f.emisor_rfc, [f]);
  }
  const out: FiscalProveedorRepDto[] = [];
  for (const [rfc, g] of grupos) {
    g.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.uuid.localeCompare(b.uuid));
    let total = 0, iva = 0, ieps = 0, sinDesglose = 0, fuera = 0, diasMax = 0;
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
      return {
        uuid: f.uuid, fecha: f.fecha, dias, serie_folio: f.serie_folio, moneda,
        total: t / 100, iva: i == null ? null : i / 100, ieps: e == null ? null : e / 100,
        estado: f.estado === 'sin_ligar' ? 'sin_ligar' : 'pagada', documentos: f.documentos,
      };
    });
    out.push({
      emisor_rfc: rfc, emisor_nombre: g.find((f) => f.emisor_nombre)?.emisor_nombre ?? null,
      ultimo_rep: g.reduce<string | null>((m, f) => (f.ultimo_rep && (!m || f.ultimo_rep > m) ? f.ultimo_rep : m), null),
      facturas, total: total / 100, iva: iva / 100, ieps: ieps / 100,
      sin_desglose: sinDesglose, fuera_de_suma: fuera, dias_mas_vieja: diasMax,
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
  ctx: { desde: string; hoy: string; fuentes: FiscalRepPorReclamarDto['fuentes'] },
): FiscalRepPorReclamarDto {
  const filas = todas.filter((f) => !cancelada(f, ctx.hoy));
  return {
    desde: ctx.desde,
    hoy: ctx.hoy,
    proveedores: porProveedor(filas.filter((f) => f.estado === 'pagada'), ctx.hoy),
    sin_ligar: porProveedor(filas.filter((f) => f.estado === 'sin_ligar'), ctx.hoy),
    abiertas: filas.filter((f) => f.estado === 'abierta').length,
    fuentes: ctx.fuentes,
  };
}
