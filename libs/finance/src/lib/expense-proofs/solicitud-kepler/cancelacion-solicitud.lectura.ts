/**
 * `[PGP.122.23]` — **Lo que se lee de la cancelación de una solicitud**, sin inyección: lo usan «Mis gastos»
 * (`ExpenseProofsService.conCancelacion`) y el servicio que pide y decide (`CancelacionSolicitudService`). Una sola
 * lectura para las dos pantallas (ADR-056): si viviera en dos lugares, «Mis gastos» y Aprobación dirían cosas distintas
 * del mismo vale.
 *
 * El registro es `finance.proposed_actions` con `kind = cancelacion_solicitud_gasto` (el molde de la reapertura, GX.29).
 */
import type { Knex } from 'knex';
import {
  CAMINO_QUIEN_AUTORIZA, CANCELADA_POR_QUIEN_AUTORIZA, CANCELADA_POR_QUIEN_LA_PIDIO, KIND_CANCELACION_SOLICITUD, avisoAlPedirCancelacion, caminoDeCancelacion, esMotivoDeCancelacion,
  motivoSinPrefijo, type CancelacionDelVale, type IdentidadQueDecide, type MotivoSinCancelar, type ValeParaCancelar,
} from '@megadulces/contracts';

/** Los «por qué no» que se le dicen a quien pidió el gasto: los que le dicen qué hacer. */
const MOTIVOS_QUE_SE_DICEN: readonly MotivoSinCancelar[] = ['no_nacio_en_la_suite', 'reabierta'];

/** Un renglón de `finance.proposed_actions` de esta clase, tal como se lee. */
export interface RegistroCancelacion {
  id: string;
  proof_id: string;
  estado: string;
  motivo: string | null;
  pidio: string | null;
  camino: string | null;
  created_at: Date | string;
  decided_by: string | null;
  decided_at: Date | string | null;
  executed_at: Date | string | null;
  resultado: string | null;
}

/** El vale como lo necesitan las reglas, más lo que se muestra. */
export interface ValeLeidoParaCancelar extends ValeParaCancelar {
  id: string;
  sucursal: string | null;
  proveedor: string | null;
  importe: number | string | null;
  motivo_rechazo: string | null;
  validated_by: string | null;
  validated_at: Date | string | null;
  aprobado_por: string | null;
  /** `[PGP.265]` La marca de la solicitud que escribió la Suite y la póliza del gasto (`kdc22612/D/33478`): qué gasto cancelar. */
  kepler_request_mark?: string | null;
  kepler_expense_policy?: string | null;
  /** D8: lo que el gasto sumó a los cargos sin IVA del acreedor; `null` = no los sumó (los de antes de D8). */
  kepler_expense_net_amount?: number | string | null;
}

export const COLUMNAS_DEL_VALE = [
  'id', 'status', 'origen', 'folio_solicitud', 'kepler_request_status', 'created_by', 'kepler_expense_status', 'kepler_expense_folio',
  'sucursal', 'proveedor', 'importe', 'motivo_rechazo', 'validated_by', 'validated_at', 'aprobado_por', 'kepler_request_mark', 'kepler_expense_policy',
  'kepler_expense_net_amount',
] as const;

/**
 * `[PGP.265]` Una petición que sigue abierta: por decidir, o autorizada y todavía sin cerrar (se está cancelando, quedó en
 * duda o le falta el cierre). Mientras siga abierta no se pide otra ni se ofrece cancelar.
 */
export const PETICION_ABIERTA: readonly string[] = ['pending_approval', 'approved'];

const iso = (v: Date | string | null | undefined): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** Los registros de cancelación de esos vales, del más viejo al más nuevo. */
export async function registrosDeCancelacion(trx: Knex | Knex.Transaction, tenantId: string, ids: readonly string[]): Promise<RegistroCancelacion[]> {
  if (!ids.length) return [];
  const filas = await trx('finance.proposed_actions')
    .where({ tenant_id: tenantId, kind: KIND_CANCELACION_SOLICITUD })
    .whereRaw(`payload->>'proof_id' = ANY(?::text[])`, [ids as string[]])
    .orderBy('created_at', 'asc')
    .select('id', trx.raw(`payload->>'proof_id' AS proof_id`), 'estado', 'descripcion as motivo', 'created_by as pidio',
      trx.raw(`payload->>'camino' AS camino`), 'created_at', 'decided_by', 'decided_at', 'executed_at', 'resultado');
  return filas as RegistroCancelacion[];
}

/**
 * **El estado de la cancelación de UN vale** para quien lo pidió. Puro: recibe el vale y sus registros.
 * `quien` es quien mira (en «Mis gastos», la persona misma): decide si se le ofrece cancelar.
 */
export function cancelacionDelVale(v: ValeLeidoParaCancelar, registros: readonly RegistroCancelacion[], quien: IdentidadQueDecide): CancelacionDelVale {
  const mios = registros.filter((r) => r.proof_id === v.id);
  const pend = mios.filter((r) => PETICION_ABIERTA.includes(r.estado)).at(-1) ?? null;
  const hecha = mios.filter((r) => r.estado === 'executed').at(-1) ?? null;
  const ultima = mios.at(-1) ?? null;
  const negada = !pend && !hecha && ultima?.estado === 'rejected' ? ultima : null;

  let cancelada: CancelacionDelVale['cancelada'] = null;
  if (hecha) {
    cancelada = { motivo: String(hecha.motivo ?? ''), at: iso(hecha.executed_at ?? hecha.decided_at ?? hecha.created_at), automatica: hecha.camino === 'automatica',
      autorizo: hecha.camino === 'automatica' ? null : hecha.decided_by, ...(hecha.camino === CAMINO_QUIEN_AUTORIZA ? { por_quien_autoriza: true } : {}) };
  } else if (v.status === 'rechazada' && esMotivoDeCancelacion(v.motivo_rechazo)) {
    // Cancelada sin pasar por aquí (Tesorería con la F3): se dice igual, con lo que el vale guarda. ⛔ Por el motivo, no por
    // `kepler_request_status = cancelled`: el rechazo normal de una sin firmar también lo deja así (medido, 4 en prod).
    const propia = String(v.motivo_rechazo ?? '').startsWith(`${CANCELADA_POR_QUIEN_LA_PIDIO}:`);
    // DS76: la que canceló quien autoriza sin firmar, aunque su registro no se encuentre, se dice como suya.
    const deQuienAutoriza = String(v.motivo_rechazo ?? '').startsWith(`${CANCELADA_POR_QUIEN_AUTORIZA}:`);
    cancelada = { motivo: motivoSinPrefijo(v.motivo_rechazo), at: iso(v.validated_at), automatica: propia, autorizo: propia ? null : v.validated_by,
      ...(deQuienAutoriza ? { por_quien_autoriza: true } : {}) };
  }

  const ver = cancelada ? null : caminoDeCancelacion(v, quien, !!pend);
  return {
    camino: ver && ver.puede ? ver.camino : null,
    // Sólo lo que le sirve a quien lo lee: «ya está cerrada» o «no es tuyo» en cada vale sería ruido en el panel.
    porque_no: ver && !ver.puede && MOTIVOS_QUE_SE_DICEN.includes(ver.motivo) ? ver.explicacion : null,
    aviso: ver && ver.puede && ver.camino === 'autorizacion' ? avisoAlPedirCancelacion(v) : null,
    pedida: pend ? { id: pend.id, motivo: String(pend.motivo ?? ''), at: iso(pend.created_at) ?? '' } : null,
    cancelada,
    negada: negada ? { nota: negada.resultado ?? null, por: negada.decided_by ?? null, at: iso(negada.decided_at) } : null,
  };
}

/** Los vales y sus registros, de una vez (una consulta cada uno), para una página de «Mis gastos». */
export async function cancelacionesDeLosVales(trx: Knex | Knex.Transaction, tenantId: string, ids: readonly string[], quien: IdentidadQueDecide): Promise<Map<string, CancelacionDelVale>> {
  const out = new Map<string, CancelacionDelVale>();
  if (!ids.length) return out;
  const [vales, registros] = await Promise.all([
    trx('finance.expense_proofs').whereIn('id', ids as string[]).select([...COLUMNAS_DEL_VALE]) as Promise<ValeLeidoParaCancelar[]>,
    registrosDeCancelacion(trx, tenantId, ids),
  ]);
  for (const v of vales) out.set(String(v.id), cancelacionDelVale(v, registros, quien));
  return out;
}
