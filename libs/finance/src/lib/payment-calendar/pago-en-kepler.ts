import { cierreCompleto, esPagoConDinero, type CierreKeplerPago, type PagoKeplerDelCierre } from '@megadulces/contracts';

/**
 * `[PGP.132]` **Lo que Kepler ya pagó, pagado en la Suite.** Edgar, 2026-11-17 (reporte de Contabilidad: «los pagos se
 * están atrasando y duplicando»). Medido ese día en prod: de 95 pagos de días pasados que seguían «pendientes», **48
 * ($10.5 M) ya los había pagado Tesorería en Kepler**. La pantalla los pintaba como «pagado» (`[PGP.114]`) y el aviso
 * los separaba (`[PGP.95]`), pero su estado seguía `pending`: todo lo que cuenta por estado los veía atrasados. La
 * única vía para marcarlos pagados era el estado de cuenta (`[PGP.121]`), y no se sube desde el 10-nov.
 *
 * La regla es la del cierre de `[PGP.94]` (`cierreCompleto`): TODAS sus facturas saldadas en Kepler desde que se
 * programó, y al menos una con dinero (`estado = 'pagado'`). Un pago saldado sólo con notas o devoluciones
 * (`saldado_sin_dinero`) NO se da por pagado: no salió dinero; se queda como está (la pantalla ya lo dice).
 */
export const AUTOR_PAGO_EN_KEPLER = 'sistema:kepler';
export const EVENTO_PAGADO_EN_KEPLER = 'pagado_en_kepler';
export const EVENTO_LIGADO_A_KEPLER = 'ligado_a_kepler';

export type MetodoPago = 'transferencia' | 'cheque' | 'efectivo';

export interface DecisionKepler {
  /** El documento de Kepler al que se liga: el pago con dinero más reciente que tocó sus facturas. */
  doc: PagoKeplerDelCierre;
  /** El método que dice Kepler (si el pago no tenía uno). `null` si Kepler no lo distingue. */
  metodo: MetodoPago | null;
}

const METODO: Partial<Record<PagoKeplerDelCierre['tipo'], MetodoPago>> = {
  transferencia: 'transferencia', banco: 'transferencia', cheque: 'cheque', efectivo: 'efectivo',
};

/** ¿Kepler ya pagó este pago con dinero, entero? Si sí, con qué documento. Pura. */
export function decidirPagoEnKepler(c: CierreKeplerPago | null | undefined): DecisionKepler | null {
  if (!c || !cierreCompleto(c) || c.estado !== 'pagado') return null;
  const doc = c.pagos.find((p) => esPagoConDinero(p.tipo));
  if (!doc) return null;
  return { doc, metodo: METODO[doc.tipo] ?? null };
}

/**
 * `[PGP.264]` la llave de un documento de Kepler (`sucursal|prefijo|folio`), la misma con la que un pago queda
 * ligado. Sirve para no ligar dos pagos de la Suite al mismo documento.
 */
export function llaveDocKepler(d: { sucursal: string; doc_prefix: string; folio: string }): string {
  return `${d.sucursal}|${d.doc_prefix}|${d.folio}`;
}

/** Hasta cuánto pueden diferir el pago de la Suite y lo que el documento de Kepler aplicó a sus facturas. */
export const TOLERANCIA_LIGA_POR_IMPORTE = 1;

/**
 * `[PGP.264]` **Tesorería ya lo capturó, pero la factura sigue debiendo.** Un pago que el banco ya probó
 * (`executed`) y cuyas facturas siguen vivas en Kepler queda `en_parte` y `decidirPagoEnKepler` no lo liga, aunque
 * Tesorería haya capturado su `X-D-26` por el importe exacto. Sin liga, el escritor lo vuelve a intentar en cada pasada
 * y lo rechaza («Tesorería ya lo capturó»): es ruido, y el pago parece sin escribir. Medido el 2026-12-18 en prod: 4
 * pagos ejecutados en ese caso, cada uno con UN solo documento de Kepler por su importe exacto.
 *
 * Se liga al documento con dinero que aplicó a sus facturas lo mismo que el pago (±$1), **sólo si hay exactamente
 * uno** y nadie más lo tiene ligado. Dos candidatos, ninguno, o uno ya ligado a otro pago: no se adivina. Sólo para
 * pagos ya ejecutados: un pendiente `en_parte` no se da por pagado con esto (eso sigue siendo `decidirPagoEnKepler`).
 * Pura.
 */
export function ligarPorImporte(
  c: CierreKeplerPago | null | undefined,
  importe: number,
  yaLigados: ReadonlySet<string>,
): DecisionKepler | null {
  if (!c || c.estado !== 'en_parte' || !Number.isFinite(importe) || importe <= 0) return null;
  const candidatos = c.pagos.filter((p) => esPagoConDinero(p.tipo)
    && Math.abs(p.aplicado - importe) <= TOLERANCIA_LIGA_POR_IMPORTE && !yaLigados.has(llaveDocKepler(p)));
  if (candidatos.length !== 1) return null;
  const doc = candidatos[0];
  return { doc, metodo: METODO[doc.tipo] ?? null };
}

/**
 * Los pagos que todavía no están ligados a un documento de Kepler: los pendientes cuyo día ya llegó (para darlos por
 * pagados) y los que ya pagó el banco o el comprobante (para ligarlos a la captura de Tesorería y sacarlos de la fila
 * del escritor de `X-D-26`). Últimos 90 días. Parámetros: `[tenant, hoy, hoy]`.
 */
export const SQL_POR_LIGAR_A_KEPLER = `
SELECT a.id::text AS id, a.status, to_char(l.lot_date, 'YYYY-MM-DD') AS dia,
       to_char(a.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS alta,
       a.amount_assigned::float8 AS importe,
       (a.authorized_at IS NOT NULL OR l.status IN ('released', 'executing', 'closed')) AS autorizado
  FROM finance.payment_allocations a
  JOIN finance.payment_calendar_lots l ON l.id = a.lot_id
 WHERE a.tenant_id = ? AND a.status IN ('pending', 'executed')
   AND a.kepler_payment_folio IS NULL AND a.kepler_payment_linked_by IS NULL
   AND l.lot_date BETWEEN ?::date - 90 AND ?::date`;
