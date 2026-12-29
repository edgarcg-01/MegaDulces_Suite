/**
 * `[PGP.260]` R1 — las lecturas de «el pago ya pagado rebotó» (`pago-rebotado.ts` decide). Sólo leen.
 * ⛔ Sin `?` fuera de los parámetros: corren con los `?` de knex.
 */
import type { Knex } from 'knex';
import { warehouseName, type PaymentCalendarRebote } from '@megadulces/contracts';
import { RX_DEVOLUCION } from './pago-por-el-banco.sql';
import {
  devolucionDelPago, devolucionPorDeposito, DIAS_DEL_DEPOSITO, esCuentaCancelada, EVENTO_REBOTADO, motivoParaNoRebotar, tipoYSerieDelPrefijo,
  type DepositoCandidato, type DevolucionCandidata, type DevolucionDelPago, type KeplerDelPago, type MovimientoDelBanco,
} from './pago-rebotado';
import { buscarSalidaDelComprobante, motivoSinSalidaDelComprobante } from './salida-del-comprobante';
import { motivoAunqueSalioValido, SQL_REENVIO_DEL_DEVUELTO, type SalidaQueLoPago } from './salio-antes-de-cambiar';

/** La salida que probó el pago (`paid_bank_movement_id`). Parámetros: `[tenant, movimiento]`. */
export const SQL_SALIDA_DEL_PAGO = `
SELECT s.id::text AS id, to_char(s.movement_date, 'YYYY-MM-DD') AS fecha, s.amount_out::float8 AS importe, s.concept AS concepto
  FROM finance.bank_movements s
 WHERE s.tenant_id = ? AND s.id = ?::uuid AND s.deleted_at IS NULL AND s.amount_out > 0`;

/**
 * Las devoluciones candidatas de esa salida: misma cuenta, mismo importe, de 0 a 3 días después, con el patrón del
 * Calendario (`RX_DEVOLUCION`, `raw_type = 'DS'`), y el pago que ya la usó. Parámetros: `[tenant, movimiento]`.
 */
export const SQL_DEVOLUCIONES_DE_LA_SALIDA = `
SELECT dv.id::text AS id, to_char(dv.movement_date, 'YYYY-MM-DD') AS fecha, dv.amount_in::float8 AS importe, dv.concept AS concepto,
       (SELECT h.allocation_id::text FROM finance.payment_allocation_history h
         WHERE h.tenant_id = s.tenant_id AND h.event = '${EVENTO_REBOTADO}'
           AND h.detail -> 'banco' -> 'devolucion' ->> 'id' = dv.id::text
         ORDER BY h.created_at LIMIT 1) AS reclamada_por
  FROM finance.bank_movements s
  JOIN finance.bank_movements dv
    ON dv.tenant_id = s.tenant_id AND dv.bank_account_id = s.bank_account_id AND dv.deleted_at IS NULL
   AND dv.amount_in = s.amount_out AND dv.movement_date BETWEEN s.movement_date AND s.movement_date + 3
   AND (dv.raw_type = 'DS' OR dv.concept ~* '${RX_DEVOLUCION}')
 WHERE s.tenant_id = ? AND s.id = ?::uuid
 ORDER BY dv.movement_date, dv.id`;

/**
 * R1.3 — Los abonos que pueden ser el dinero que regresó: misma cuenta, importe exacto, del día de la salida a
 * `DIAS_DEL_DEPOSITO` después y no más allá de hoy. Sin los que el banco sí marca como devolución (ésos los decide la regla
 * de arriba), sin los que ya son el pago declarado de un cliente y sin los que ya usó otro pago. Parámetros: `[hoy, tenant, movimiento]`.
 */
export const SQL_DEPOSITOS_DEL_IMPORTE = `
SELECT dv.id::text AS id, to_char(dv.movement_date, 'YYYY-MM-DD') AS fecha, dv.amount_in::float8 AS importe, dv.concept AS concepto,
       (SELECT string_agg(DISTINCT btrim(l.counterparty_name), ' / ') FROM finance.bank_statement_lines l
         WHERE l.tenant_id = dv.tenant_id AND l.bank_account_id = dv.bank_account_id AND l.movement_date = dv.movement_date
           AND l.amount_in = dv.amount_in AND btrim(l.counterparty_name) <> '') AS contraparte
  FROM finance.bank_movements s
  JOIN finance.bank_movements dv
    ON dv.tenant_id = s.tenant_id AND dv.bank_account_id = s.bank_account_id AND dv.deleted_at IS NULL
   AND dv.amount_in = s.amount_out
   AND dv.movement_date BETWEEN s.movement_date AND least(s.movement_date + ${DIAS_DEL_DEPOSITO}, ?::date)
   AND dv.raw_type IS DISTINCT FROM 'DS' AND coalesce(dv.concept, '') !~* '${RX_DEVOLUCION}'
   AND dv.customer_code IS NULL
 WHERE s.tenant_id = ? AND s.id = ?::uuid AND s.deleted_at IS NULL AND s.amount_out > 0
   AND NOT EXISTS (SELECT 1 FROM finance.payment_allocation_history h
                    WHERE h.tenant_id = dv.tenant_id AND h.event = '${EVENTO_REBOTADO}'
                      AND h.detail -> 'banco' -> 'devolucion' ->> 'id' = dv.id::text)
 ORDER BY dv.movement_date, dv.id`;

/**
 * R1.3 — Una devolución es de UN solo pago, también si dos personas marcan a la vez dos pagos distintos (cada una bloquea
 * su fila, no la devolución): los rebotes de la misma cuenta y el mismo importe van en fila. Se suelta con la transacción.
 * Parámetros: `[tenant, movimiento]`.
 */
export const SQL_EN_FILA_POR_LA_DEVOLUCION = `
SELECT pg_advisory_xact_lock(hashtextextended('PGP.260|' || s.bank_account_id::text || '|' || trim_scale(s.amount_out)::text, 0))
  FROM finance.bank_movements s WHERE s.tenant_id = ? AND s.id = ?::uuid`;

/** Las salidas de esa cuenta por ese importe, de 3 días antes a 3 días después (ella incluida). Parámetros: `[tenant, movimiento]`. */
export const SQL_SALIDAS_DEL_MISMO_IMPORTE = `
SELECT o.id::text AS id, to_char(o.movement_date, 'YYYY-MM-DD') AS fecha, o.amount_out::float8 AS importe, o.concept AS concepto
  FROM finance.bank_movements s
  JOIN finance.bank_movements o
    ON o.tenant_id = s.tenant_id AND o.bank_account_id = s.bank_account_id AND o.deleted_at IS NULL
   AND o.amount_out = s.amount_out AND o.movement_date BETWEEN s.movement_date - 3 AND s.movement_date + 3
 WHERE s.tenant_id = ? AND s.id = ?::uuid`;

/** ¿Salió en varias transferencias? (`[PGP.201]` guarda el grupo en su bitácora). Parámetros: `[tenant, pago]`. */
export const SQL_PAGO_PARTIDO = `
SELECT EXISTS (
  SELECT 1 FROM finance.payment_allocation_history h
   WHERE h.tenant_id = ? AND h.allocation_id = ?::uuid
     AND h.event IN ('pagado_por_el_banco', 'confirmado_por_el_banco', 'pagado_por_contrato')
     AND jsonb_typeof(h.detail -> 'banco' -> 'grupo') = 'array'
     AND jsonb_array_length(h.detail -> 'banco' -> 'grupo') > 1) AS partido`;

/** Lo que al pagar movió algo que la Suite todavía no sabe regresar. Parámetros: `[tenant, pago, tenant, pago]`. */
export const SQL_LO_QUE_NO_SE_REGRESA = `
SELECT EXISTS (
  SELECT 1 FROM finance.payment_allocation_items i
    JOIN finance.financial_commitments fc ON fc.tenant_id = i.tenant_id AND fc.id = i.obligation_id
   WHERE i.tenant_id = ? AND i.allocation_id = ?::uuid AND i.obligation_source = 'financial_commitment' AND fc.contract_line_id IS NOT NULL) AS de_contrato,
       EXISTS (
  SELECT 1 FROM finance.payment_allocation_items i
    JOIN budget.expense_obligations o ON o.tenant_id = i.tenant_id AND o.id = i.obligation_id
   WHERE i.tenant_id = ? AND i.allocation_id = ?::uuid AND i.obligation_source = 'budget_expense' AND o.budget_line_id IS NOT NULL) AS ejercio_presupuesto`;

/**
 * Los demás `X-D-26` del pago: uno con facturas de conceptos distintos se escribe en varios (P7) y el pago sólo guarda el
 * primero; todos quedan en su bitácora (`escrito_en_kepler`). Parámetros: `[tenant, pago]`.
 */
export const SQL_DOCUMENTOS_ESCRITOS = `
SELECT DISTINCT h.detail ->> 'sucursal' AS sucursal, h.detail ->> 'prefijo' AS prefijo, f.folio
  FROM finance.payment_allocation_history h
 CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(h.detail -> 'folios') = 'array' THEN h.detail -> 'folios' ELSE '[]'::jsonb END) AS f(folio)
 WHERE h.tenant_id = ? AND h.allocation_id = ?::uuid AND h.event = 'escrito_en_kepler'`;

/**
 * El estado de un documento de pago en Kepler (`kdm1.c43`: `C` cancelado), por sucursal, tipo, serie y folio sin ceros a
 * la izquierda. Parámetros: `[sucursal, tipo, serie, folio]`.
 */
export const SQL_DOCUMENTO_DE_PAGO_EN_KEPLER = `
SELECT btrim(m.c43) AS estado
  FROM kepler_ods.kdm1 m
 WHERE m.sucursal = ? AND btrim(m.c1) = m.sucursal AND m.c2 = 'X' AND m.c3 = 'D'
   AND m.c4 = ? AND m.c5 = ? AND ltrim(btrim(m.c6), '0') = ltrim(btrim(?), '0')`;

/** Lo que se necesita del pago (una fila de `finance.payment_allocations`). */
export interface PagoQueRebota {
  amount_assigned: string | number;
  destination_account_text?: string | null;
  lot_id: string;
  created_at: Date | string;
  id: string;
  status: string;
  paid_bank_movement_id: string | null;
  /** R1.4: con qué se busca la salida del que se marcó pagado con su comprobante. */
  paid_proof_id?: string | null;
  bank_account_id?: string | null;
  kepler_payment_sucursal: string | null;
  kepler_payment_doc_prefix: string | null;
  kepler_payment_folio: string | null;
  kepler_payment_linked_by: string | null;
}

/** Todo lo que se vio para decidir: va a la pantalla (`GET`) y a la bitácora (`POST fallo`). */
export interface LecturaDelRebote {
  salida: MovimientoDelBanco | null;
  /** R1.4: la salida no estaba ligada, se encontró por su comprobante (al marcarlo se liga). */
  salida_por_comprobante: boolean;
  devolucion: DevolucionDelPago;
  kepler: KeplerDelPago;
  partido: boolean;
  de_contrato: boolean;
  ejercio_presupuesto: boolean;
  /** R1.1: el mismo importe volvió a salir del banco y no regresó (el reenvío, o la salida de otro pago). */
  otra_salida: SalidaQueLoPago | null;
  /** Por qué no, en palabras de Tesorería; null = se puede. */
  motivo: string | null;
  /** La devolución dice CUENTA CANCELADA: moverlo a la misma cuenta volvería a rebotar. */
  cuenta_cancelada: boolean;
  /** R1.3: los abonos que una persona puede señalar como el dinero que regresó (sólo si el banco no marcó la devolución). */
  depositos: DepositoCandidato[];
  /** R1.3: por qué no se podría marcar ni señalando uno; null = se puede, o no hay ninguno que ofrecer. */
  motivo_deposito: string | null;
  /** R1.3: la devolución es el abono que señaló una persona. */
  por_deposito: boolean;
}

/** Un documento de pago de Kepler, como lo guarda la Suite. */
export interface DocumentoDePago { sucursal: string | null; prefijo: string | null; folio: string }

/** La sucursal se nombra, no se numera: «XD2601-0000001 de Morelia Madero». */
export function nombreDelDocumento(d: DocumentoDePago): string {
  const suc = warehouseName(d.sucursal);
  return `${d.prefijo ?? '?'}-${d.folio}${suc ? ` de ${suc}` : ''}`;
}

/**
 * Lo que Kepler tiene de los documentos que la Suite escribió o ligó: cancelado sólo si lo están TODOS. Con uno vivo se
 * dice cuál, para que Tesorería cancele ése y no el que ya canceló. `sinLigar`: el pago vivo de sus facturas cuando la
 * Suite no ligó ninguno (lo lee el servicio, con la regla del cierre de `[PGP.94]`).
 */
async function keplerDelPago(
  trx: Knex | Knex.Transaction, tenantId: string, a: PagoQueRebota, sinLigar: () => Promise<DocumentoDePago | null>,
): Promise<KeplerDelPago> {
  const folio = a.kepler_payment_folio?.trim();
  if (!folio && a.kepler_payment_linked_by) return { estado: 'escribiendo' };
  const escritos = (await trx.raw(SQL_DOCUMENTOS_ESCRITOS, [tenantId, a.id])).rows as DocumentoDePago[];
  const docs = new Map<string, DocumentoDePago>();
  for (const d of [...(folio ? [{ sucursal: a.kepler_payment_sucursal, prefijo: a.kepler_payment_doc_prefix, folio }] : []), ...escritos]) {
    const llave = `${d.sucursal ?? ''}|${d.prefijo ?? ''}|${d.folio.trim().replace(/^0+/, '')}`;
    if (!docs.has(llave)) docs.set(llave, { ...d, folio: d.folio.trim() });
  }
  if (!docs.size) {
    const vivo = await sinLigar();
    return vivo ? { estado: 'sin_ligar', documento: nombreDelDocumento(vivo) } : { estado: 'sin_documento' };
  }
  const vivos: string[] = [], ocultos: string[] = [];
  for (const d of docs.values()) {
    const ts = tipoYSerieDelPrefijo(d.prefijo);
    const filas = ts && d.sucursal
      ? (await trx.raw(SQL_DOCUMENTO_DE_PAGO_EN_KEPLER, [d.sucursal, ts.tipo, ts.serie, d.folio])).rows as { estado: string | null }[]
      : [];
    if (!filas.length) ocultos.push(nombreDelDocumento(d));
    else if (!filas.every((f) => f.estado === 'C')) vivos.push(nombreDelDocumento(d));
  }
  if (vivos.length) return { estado: 'vivo', documento: vivos.join(' y ') };
  if (ocultos.length) return { estado: 'no_se_ve', documento: ocultos.join(' y ') };
  return { estado: 'cancelado', documento: [...docs.values()].map(nombreDelDocumento).join(' y ') };
}

/** R1.1 — La otra salida de ese importe, desde 3 días antes del día del pago hasta hoy, en cualquier cuenta (la ventana de «Mover»). */
async function reenvioDelDevuelto(trx: Knex | Knex.Transaction, tenantId: string, a: PagoQueRebota, salidaId: string, devolucionId: string, hoy: string): Promise<SalidaQueLoPago | null> {
  const lote = (await trx.raw("SELECT to_char(lot_date, 'YYYY-MM-DD') AS dia FROM finance.payment_calendar_lots WHERE tenant_id = ? AND id = ?::uuid", [tenantId, a.lot_id])).rows[0] as { dia: string } | undefined;
  if (!lote) return null;
  return ((await trx.raw(SQL_REENVIO_DEL_DEVUELTO, [tenantId, Number(a.amount_assigned), lote.dia, hoy, a.id, a.destination_account_text ?? null,
    devolucionId, salidaId])).rows as SalidaQueLoPago[])[0] ?? null;
}

/**
 * Lee la salida, sus devoluciones, las salidas vecinas, el reenvío y Kepler, y decide (`motivoParaNoRebotar`). Sólo lee.
 * `aunqueSalio`: por qué la otra salida es de otro pago (la regla de `[PGP.199]`, 10 letras o más); con él, no detiene.
 */
export async function leerRebote(
  trx: Knex | Knex.Transaction, tenantId: string, a: PagoQueRebota, sinLigar: () => Promise<DocumentoDePago | null>,
  hoy: string, aunqueSalio?: string, depositoId?: string,
): Promise<LecturaDelRebote> {
  // R1.4: el que se marcó con su comprobante no tiene salida ligada: se busca, y con ella se pide todo lo demás igual.
  const buscada = !a.paid_bank_movement_id && a.paid_proof_id && a.status === 'executed' ? await buscarSalidaDelComprobante(trx, tenantId, a, hoy) : null;
  const mov = a.paid_bank_movement_id ?? (buscada?.estado === 'encontrada' ? buscada.salida.id : null);
  const salida = mov ? ((await trx.raw(SQL_SALIDA_DEL_PAGO, [tenantId, mov])).rows as MovimientoDelBanco[])[0] ?? null : null;
  const devoluciones = salida ? (await trx.raw(SQL_DEVOLUCIONES_DE_LA_SALIDA, [tenantId, mov])).rows as DevolucionCandidata[] : [];
  const vecinas = salida ? (await trx.raw(SQL_SALIDAS_DEL_MISMO_IMPORTE, [tenantId, mov])).rows as MovimientoDelBanco[] : [];
  const automatica: DevolucionDelPago = salida ? devolucionDelPago(salida, devoluciones, vecinas) : { estado: 'sin_devolucion' };
  const depositos = salida && automatica.estado === 'sin_devolucion'
    ? (await trx.raw(SQL_DEPOSITOS_DEL_IMPORTE, [hoy, tenantId, mov])).rows as DepositoCandidato[] : [];
  const elegida = depositoId ? devolucionPorDeposito(automatica, depositos, depositoId) : null;
  const devolucion = elegida ?? automatica;
  const partido = !!((await trx.raw(SQL_PAGO_PARTIDO, [tenantId, a.id])).rows as { partido: boolean }[])[0]?.partido;
  const { de_contrato, ejercio_presupuesto } = ((await trx.raw(SQL_LO_QUE_NO_SE_REGRESA, [tenantId, a.id, tenantId, a.id])).rows as { de_contrato: boolean; ejercio_presupuesto: boolean }[])[0];
  const kepler = await keplerDelPago(trx, tenantId, a, sinLigar);
  // R1.3: con abonos que ofrecer, lo demás se pregunta igual (reenvío y Kepler): la persona sabe antes de elegir si se podrá.
  const supuesta = devolucion.estado === 'devuelta' ? devolucion : depositos.length ? devolucionPorDeposito(automatica, depositos, depositos[0].id) : null;
  const otra_salida = mov && supuesta?.estado === 'devuelta' ? await reenvioDelDevuelto(trx, tenantId, a, mov, supuesta.devolucion.id, hoy) : null;
  const pago = { status: a.status, probado_por_el_banco: !!mov, partido, de_contrato, ejercio_presupuesto,
    sin_salida_del_comprobante: buscada ? motivoSinSalidaDelComprobante(buscada) : null };
  const otra = motivoAunqueSalioValido(aunqueSalio) ? null : otra_salida;
  const motivo = depositoId && !elegida
    ? 'Ese depósito ya no se puede usar para este pago: lo tomó otro, o cambió el estado de cuenta. Revisa otra vez.'
    : motivoParaNoRebotar(pago, devolucion, kepler, otra);
  return {
    salida, salida_por_comprobante: buscada?.estado === 'encontrada', devolucion, kepler, partido, de_contrato, ejercio_presupuesto, otra_salida, motivo,
    depositos, por_deposito: !!elegida, motivo_deposito: supuesta && depositos.length ? motivoParaNoRebotar(pago, supuesta, kepler, otra) : null,
    cuenta_cancelada: devolucion.estado === 'devuelta' && esCuentaCancelada(devolucion.devolucion.concepto),
  };
}

/** La lectura, en el contrato de la pantalla. */
export function reboteParaLaPantalla(l: LecturaDelRebote): PaymentCalendarRebote {
  const d = l.devolucion;
  const devolucion = d.estado === 'sin_devolucion' ? null : {
    fecha: d.devolucion.fecha, importe: d.devolucion.importe, concepto: d.devolucion.concepto,
    referencia: d.estado === 'devuelta' || d.estado === 'de_otra_salida' ? d.referencia : null,
    causa: d.estado === 'devuelta' ? d.causa : null,
  };
  const documento = 'documento' in l.kepler ? l.kepler.documento : null;
  return {
    puede: !l.motivo, motivo_no: l.motivo, devolucion,
    salida_del_comprobante: l.salida_por_comprobante && l.salida ? { fecha: l.salida.fecha, importe: l.salida.importe, concepto: l.salida.concepto } : null,
    kepler: { estado: l.kepler.estado, documento }, cuenta_cancelada: l.cuenta_cancelada,
    deposito: l.depositos.length ? { puede: !l.motivo_deposito, motivo_no: l.motivo_deposito, opciones: l.depositos } : null,
  };
}
