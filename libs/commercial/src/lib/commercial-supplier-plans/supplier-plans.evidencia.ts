/**
 * `[PAM.1.7]` R1.3 — Qué evidencia recibe un plan, PURA.
 *
 *  · `aceptacion`: que el proveedor aceptó el plan (su correo). Es del plan entero, no de un renglón; hace falta
 *    para marcarlo comprometido, así que se sube en borrador (y se puede sumar otra ya comprometido).
 *  · `ajuste`: el respaldo de un ajuste de un plan comprometido (D47). Es opcional (D52) y puede nombrar el
 *    renglón que ajusta.
 *
 * Un plan cerrado o cancelado ya no recibe evidencia. El archivo en sí (qué tipo es por su contenido, cuánto pesa)
 * lo revisa `revisarArchivoMkt`, la misma validación que los archivos de Acuerdos.
 */
import { LARGO_MAXIMO_TEXTO, type EstadoPlan, type No } from './supplier-plans.reglas';

/** Lista igual a `EVIDENCIAS` de la migración. */
export type TipoEvidencia = 'aceptacion' | 'ajuste';
export const TIPOS_DE_EVIDENCIA: readonly TipoEvidencia[] = ['aceptacion', 'ajuste'];

export type MotivoEvidencia =
  | 'tipo_invalido'
  | 'estado'
  | 'aceptacion_con_renglon'
  | 'ajuste_sin_comprometer'
  | 'renglon_no_es_del_plan'
  | 'nota_larga';

export type ResultadoEvidencia = { ok: true; kind: TipoEvidencia; note: string | null } | No<MotivoEvidencia>;

const NO = (codigo: MotivoEvidencia, motivo: string): No<MotivoEvidencia> => ({ ok: false, codigo, motivo });

export function revisarSubidaEvidencia(x: {
  plan_status: EstadoPlan;
  kind: unknown;
  /** El renglón que nombra la subida, si nombra uno. */
  line_id: string | null;
  /** ¿Ese renglón es de este plan? Lo dice la base. */
  renglonDelPlan: boolean;
  note?: unknown;
}): ResultadoEvidencia {
  const kind = String(x.kind ?? '').trim() as TipoEvidencia;
  if (!TIPOS_DE_EVIDENCIA.includes(kind)) {
    return NO('tipo_invalido', 'Di qué es el archivo: la aceptación del proveedor o el respaldo de un ajuste.');
  }
  if (x.plan_status === 'cerrado' || x.plan_status === 'cancelado') {
    return NO('estado', `El plan está ${x.plan_status}: ya no recibe evidencia.`);
  }
  if (kind === 'aceptacion' && x.line_id) {
    return NO('aceptacion_con_renglon', 'La aceptación es del plan entero, no de un renglón.');
  }
  if (kind === 'ajuste' && x.plan_status !== 'comprometido') {
    return NO('ajuste_sin_comprometer', 'El plan sigue en borrador: el respaldo de un ajuste va cuando ya está comprometido.');
  }
  if (x.line_id && !x.renglonDelPlan) return NO('renglon_no_es_del_plan', 'Ese renglón no es de este plan.');
  const note = x.note === null || x.note === undefined ? null : String(x.note).trim() || null;
  if (note && note.length > LARGO_MAXIMO_TEXTO) return NO('nota_larga', `La nota cabe en ${LARGO_MAXIMO_TEXTO} letras.`);
  return { ok: true, kind, note };
}
