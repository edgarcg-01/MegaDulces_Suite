/**
 * `[GX.115]` **Borrar un vale repetido, y restaurarlo.**
 *
 * Pedido del usuario (2026-12-10), con el «sí» de Edgar: hay vales que «salen duplicados» y rechazarlos no sirve,
 * porque se quedan a la vista como «Rechazado». Lo que se pidió es que **desaparezcan de todos lados** y que quede
 * **un historial de lo borrado**, que se pueda **restaurar**, y que lo vean el dueño y quien aprueba.
 *
 * ⛔ **No se borra la fila** (ley 3: lo asentado no se borra). Un vale borrado es un vale **muerto como el rechazado**
 * (`status = 'rechazada'`) **más** quién, cuándo y por qué se borró (`deleted_at / deleted_by / delete_reason`).
 *
 * Por qué no un estado nuevo `borrada` (medido el 2026-12-10, inventario de quién lee la tabla): 28 lugares preguntan
 * «lo que no está rechazado» para decidir qué está vivo (el folio ocupado, la factura usada, el pago de viaje, la
 * Ventanilla, Caja), 20 archivos traen mapas de estados y Caja General lee los vales sin filtrar su estado. Un estado
 * nuevo se colaba como VIVO en todos ellos. Como `rechazada`, todos lo tratan ya como muerto; lo único que falta es
 * **esconderlo** de las listas que mostrarían un rechazo, y que nada lo pueda aprobar desde ahí.
 *
 * **Cuándo se puede**, y por qué cada candado:
 *  · sólo en `recibida`: nadie ha decidido sobre él. Uno aprobado ya movió algo (dinero, Kepler); ése se rechaza;
 *  · nunca un vale que nació como solicitud en la Suite (`origen = 'solicitud'`, PGP.122): se escribe en Kepler y
 *    tiene su propio camino para cancelarse; los repetidos vienen de la captura por folio;
 *  · nunca si su gasto ya se escribe o se escribió en Kepler;
 *  · nunca si un pago de viaje lo usa (Logística);
 *  · con su porqué, en una frase.
 *
 * Restaurar lo devuelve a `recibida` (el único estado del que pudo salir), salvo que mientras tanto se haya capturado
 * otro vale vivo de la misma solicitud: entonces serían dos, que es justo lo que se quería quitar.
 *
 * Sin dependencias: lo leen el servidor (que valida) y la pantalla (que ofrece el botón).
 */

/** El único estado desde el que se borra (y al que vuelve al restaurar). */
export const ESTADO_QUE_SE_BORRA = 'recibida';

/** El estado en que queda un vale borrado: muerto, como el rechazado. Lo que lo distingue es `deleted_at`. */
export const ESTADO_DEL_BORRADO = 'rechazada';

/** Lo que se antepone al motivo en `motivo_rechazo`: si un rincón muestra el vale como rechazado, dice que se borró. */
export const PREFIJO_MOTIVO_BORRADO = 'Borrado: ';

/** El porqué del borrado, en una frase: la misma vara que la evidencia adicional y la reapertura. */
export const MOTIVO_BORRADO_MINIMO = 10;

/** Las escrituras a Kepler que impiden borrar: en curso, en duda o hechas. */
const ESCRITURA_KEPLER_VIVA: readonly string[] = ['writing', 'in_doubt', 'written', 'seen_in_ods'];

/** ¿Este vale está borrado? */
export function esValeBorrado(v: { deleted_at?: string | Date | null } | null | undefined): boolean {
  return v?.deleted_at != null && String(v.deleted_at).trim() !== '';
}

/** Lo que el servidor sabe del vale para decidir si se borra. */
export interface ValeQueSeBorra {
  status: string | null;
  deleted_at?: string | Date | null;
  origen?: string | null;
  kepler_expense_status?: string | null;
  /** ¿Un pago de viaje de Logística lo usa? Lo averigua el servidor. */
  ligado_a_pago_de_viaje?: boolean;
}

/**
 * Lo que impide borrar este vale por su estado, en palabras para la persona. `null` = se puede.
 * No mira quién pide ni el motivo: eso va aparte ({@link faltaMotivoDeBorrado}), para que la pantalla decida si
 * ofrece el botón sin tener el motivo todavía.
 */
export function porQueNoSeBorra(v: ValeQueSeBorra | null | undefined): string | null {
  if (!v) return 'No encuentro ese vale.';
  if (esValeBorrado(v)) return 'Este vale ya está borrado.';
  if (String(v.status ?? '').trim() !== ESTADO_QUE_SE_BORRA) {
    return 'Sólo se borra un vale que nadie ha revisado todavía. Si ya se revisó, se rechaza con su motivo.';
  }
  if (String(v.origen ?? '').trim() === 'solicitud') {
    return 'Esta solicitud nació en la Suite y se escribe en Kepler: no se borra, se rechaza o se cancela.';
  }
  if (ESCRITURA_KEPLER_VIVA.includes(String(v.kepler_expense_status ?? '').trim())) {
    return 'Su gasto ya está en Kepler (o se está escribiendo): cancélalo allá primero.';
  }
  if (v.ligado_a_pago_de_viaje) return 'Un pago de viaje de Logística usa este vale: no se puede borrar.';
  return null;
}

/** ¿El botón «Borrar» se ofrece para este vale? Mismo juicio que el servidor, sin el motivo. */
export function sePuedeBorrar(v: ValeQueSeBorra | null | undefined): boolean {
  return porQueNoSeBorra(v) === null;
}

/** Espacios colapsados: el motivo se guarda como se lee. */
export function normalizarMotivo(motivo: string | null | undefined): string {
  return String(motivo ?? '').trim().replace(/\s+/g, ' ');
}

/** El motivo, normalizado y juzgado. `null` = alcanza. */
export function faltaMotivoDeBorrado(motivo: string | null | undefined): string | null {
  return normalizarMotivo(motivo).length < MOTIVO_BORRADO_MINIMO
    ? `Escribe en una frase por qué lo borras (al menos ${MOTIVO_BORRADO_MINIMO} letras): lo lee quien revise el historial.`
    : null;
}

/** Lo que impide restaurar, en palabras. `null` = se puede. `otroVivo` lo averigua el servidor. */
export function porQueNoSeRestaura(v: { deleted_at?: string | Date | null } | null | undefined, otroVivo: boolean): string | null {
  if (!v) return 'No encuentro ese vale.';
  if (!esValeBorrado(v)) return 'Este vale no está borrado.';
  if (otroVivo) return 'Ya hay otro vale vivo de esta solicitud: restaurarlo la dejaría repetida otra vez.';
  return null;
}

/** Una línea del historial de un vale borrado (lo que ve la ventana «Vales borrados»). */
export interface ValeBorrado {
  id: string;
  folio_solicitud: string | null;
  sucursal: string | null;
  solicitante: string | null;
  proveedor: string | null;
  importe: number | string | null;
  fecha_gasto: string | null;
  created_by: string | null;
  created_at: string | null;
  deleted_by: string | null;
  deleted_at: string;
  delete_reason: string | null;
}

/** `POST /finance/expenses/proofs/:id/borrar` y `/restaurar` devuelven el estado nuevo. */
export interface ResultadoDeBorrado {
  id: string;
  status: string;
}
