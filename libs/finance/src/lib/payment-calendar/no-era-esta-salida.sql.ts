/**
 * `[PGP.263]` R3 (D6) — la lectura y la transición de «No era esta salida» (`no-era-esta-salida.ts` decide).
 * La lectura es la MISMA de «Rebotó…» (`leerRebote`: la salida, si salió partido, si es de contrato o ejerció su partida,
 * y lo que Kepler tiene del pago); aquí sólo se agrega qué clase de salida es (`claseDeCargo`, la regla de R1).
 */
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { PaymentCalendarNoEraEstaSalida } from '@megadulces/contracts';
import { todayMx } from '@megadulces/platform-core';
import { claseDeCargo, conceptoSinTarjeta, type ClaseDeCargo } from './comision-o-tarjeta';
import { EVENTO_NO_ERA_ESTA_SALIDA, motivoParaNoEraEstaSalida, nombreDeLaClase } from './no-era-esta-salida';
import { leerRebote, type DocumentoDePago, type LecturaDelRebote, type PagoQueRebota } from './pago-rebotado.sql';
import { recalcularObligacion, type ObligationSource } from './recalcular-obligacion';

export interface LecturaNoEraEstaSalida {
  rebote: LecturaDelRebote;
  clase: ClaseDeCargo | null;
  /** Por qué no, en palabras de Tesorería; null = se puede. */
  motivo: string | null;
}

/**
 * Lee lo que se necesita para decidir. Sólo lee. `hoy` es el que pide `leerRebote` desde `[PGP.260]` R1.1 (busca si la
 * salida volvió a salir tras una devolución); esta decisión no usa ese dato, así que basta la fecha de México.
 */
export async function leerNoEraEstaSalida(
  trx: Knex | Knex.Transaction, tenantId: string, a: PagoQueRebota, sinLigar: () => Promise<DocumentoDePago | null>,
  hoy: string = todayMx(),
): Promise<LecturaNoEraEstaSalida> {
  const rebote = await leerRebote(trx, tenantId, a, sinLigar, hoy);
  // La salida que «Rebotó…» encuentra por el comprobante no marcó pagado a nadie: aquí no cuenta.
  const clase = rebote.salida && !rebote.salida_por_comprobante ? claseDeCargo(rebote.salida.concepto) : null;
  const motivo = motivoParaNoEraEstaSalida(
    { status: a.status, probado_por_el_banco: !!a.paid_bank_movement_id, partido: rebote.partido, de_contrato: rebote.de_contrato, ejercio_presupuesto: rebote.ejercio_presupuesto },
    clase, rebote.kepler,
  );
  return { rebote, clase, motivo };
}

/** La lectura, en el contrato de la pantalla. */
export function noEraEstaSalidaParaLaPantalla(l: LecturaNoEraEstaSalida): PaymentCalendarNoEraEstaSalida {
  const s = l.rebote.salida_por_comprobante ? null : l.rebote.salida;
  const documento = 'documento' in l.rebote.kepler ? l.rebote.kepler.documento : null;
  return {
    puede: !l.motivo,
    motivo_no: l.motivo,
    salida: s ? { fecha: s.fecha, importe: s.importe, concepto: conceptoSinTarjeta(s.concepto), clase: l.clase } : null,
    kepler: { estado: l.rebote.kepler.estado, documento },
  };
}

/** Lo que se necesita de la fila del pago (ya bloqueada con `forUpdate`). */
export interface PagoQueRegresa extends PagoQueRebota {
  executed_at: Date | string | null;
  paid_bank_date: Date | string | null;
  paid_bank_amount: number | string | null;
  paid_validated_at: Date | string | null;
  kepler_payment_linked_at: Date | string | null;
}

/**
 * `executed` → `pending`, sin la salida que no era suya, sin el documento de Kepler (cancelado o nunca escrito) y con su
 * fila en la bitácora, que guarda lo que había. La salida NO se toca: su conciliación es de ella (p. ej. la comisión con
 * su propio X-D-26). R1 ya no la vuelve a casar con ningún pago. Exige motivo.
 */
export async function regresarPorNoEraEstaSalida(
  trx: Knex.Transaction, tenantId: string, a: PagoQueRegresa, motivoDeLaPersona: string | undefined, username: string,
  sinLigar: () => Promise<DocumentoDePago | null>,
): Promise<Record<string, unknown>> {
  const motivo = motivoDeLaPersona?.trim();
  if (!motivo) throw new BadRequestException('Di por qué no era esta salida (por ejemplo, que no se pagó de otra forma): queda en la bitácora del pago.');
  const lectura = await leerNoEraEstaSalida(trx, tenantId, a, sinLigar);
  if (lectura.motivo || !lectura.clase) throw new ConflictException(lectura.motivo ?? 'La salida no es una comisión ni una compra con tarjeta.');
  const [updated] = await trx('finance.payment_allocations').where({ tenant_id: tenantId, id: a.id, status: 'executed' }).update({
    status: 'pending',
    executed_at: null,
    paid_bank_movement_id: null,
    paid_bank_date: null,
    paid_bank_amount: null,
    paid_validated_at: null,
    kepler_payment_sucursal: null,
    kepler_payment_doc_prefix: null,
    kepler_payment_folio: null,
    kepler_payment_linked_at: null,
    kepler_payment_linked_by: null,
    updated_by: username,
    updated_at: trx.fn.now(),
  }).returning('*');
  if (!updated) throw new ConflictException('El pago cambió mientras se revisaba: vuelve a abrirlo.');
  await trx('finance.payment_allocation_history').insert({
    tenant_id: tenantId, allocation_id: a.id, event: EVENTO_NO_ERA_ESTA_SALIDA, status_from: 'executed', status_to: 'pending', created_by: username,
    detail: JSON.stringify({
      regla: 'PGP.263 R3 (D6)',
      motivo: `No era esta salida: es ${nombreDeLaClase(lectura.clase)}. ${motivo}`,
      motivo_de_la_persona: motivo,
      banco: lectura.rebote.salida ? { ...lectura.rebote.salida, clase: lectura.clase } : null,
      kepler: lectura.rebote.kepler,
      antes: {
        executed_at: a.executed_at, paid_bank_movement_id: a.paid_bank_movement_id, paid_bank_date: a.paid_bank_date,
        paid_bank_amount: a.paid_bank_amount, paid_validated_at: a.paid_validated_at,
        kepler_payment: a.kepler_payment_folio ? `${a.kepler_payment_sucursal ?? '?'} ${a.kepler_payment_doc_prefix ?? '?'}-${a.kepler_payment_folio}` : null,
        kepler_payment_linked_at: a.kepler_payment_linked_at, kepler_payment_linked_by: a.kepler_payment_linked_by,
      },
    }),
  });
  const items = await trx('finance.payment_allocation_items').where({ tenant_id: tenantId, allocation_id: a.id });
  for (const it of items as { obligation_source: ObligationSource; obligation_id: string }[]) await recalcularObligacion(trx, it.obligation_source, it.obligation_id);
  return updated;
}
