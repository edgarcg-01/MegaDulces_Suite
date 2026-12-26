/**
 * `[PDV.SIM]` Quién vende en esta caja (reglas de Edgar, 2026-12-24). La caja se usa como en la operación real:
 *  · una caja sin registrar no vende: lo que cobre no quedaría en ningún libro;
 *  · vende quien trabaja en la sucursal y tiene el permiso; los demás entran a ver;
 *  · el turno es de quien lo abrió: para que venda otra persona, primero se hace el corte.
 *
 * Quién CONFIRMA el fondo y el corte no se decide aquí: es la autorización de la encargada (`autorizacion-caja.ts`).
 */

/** La sucursal que se eligió en este equipo, para no pedirla en cada recarga (sólo si la persona no trae la suya). */
export const CLAVE_SUCURSAL_DE_LA_CAJA = 'md.caja.sucursal';

export type ClaveBloqueo = 'leyendo' | 'sin_registrar' | 'otra_sucursal' | 'solo_ver' | 'turno_ajeno';
export interface BloqueoCaja { clave: ClaveBloqueo; titulo: string; texto: string }

export interface DatosDeLaCaja {
  sucursal: string | null;
  /** La sucursal de la persona, en su ficha. */
  sucursalPropia: string | null;
  puedeVender: boolean;
  puedeRegistrar: boolean;
  /** Lo que este equipo sabe de sí mismo; `null` mientras se lee. */
  identidad: { registrada?: boolean; warehouse_code?: string | null } | null;
  /** Quién abrió el turno que está abierto, si hay. */
  turnoDe: string | null;
  yo: string;
  nombre: (codigo: string) => string;
}

/** Por qué no se vende en esta pantalla, o `null` si se puede. Sin sucursal elegida no hay nada que decir todavía. */
export function bloqueoDeLaCaja(d: DatosDeLaCaja): BloqueoCaja | null {
  if (!d.sucursal) return null;
  const aqui = d.nombre(d.sucursal), id = d.identidad;
  if (!id) return { clave: 'leyendo', titulo: 'Abriendo la caja', texto: 'Leyendo lo guardado en este equipo.' };
  if (!id.registrada || !id.warehouse_code) {
    return {
      clave: 'sin_registrar', titulo: 'Esta caja no está registrada',
      texto: d.puedeRegistrar
        ? 'Sin registro no se vende: lo cobrado no quedaría guardado. Regístrala en ' + aqui + ' para empezar.'
        : 'Sin registro no se vende: lo cobrado no quedaría guardado. Pide a la encargada que entre en este equipo y la registre.',
    };
  }
  if (id.warehouse_code !== d.sucursal) {
    return { clave: 'otra_sucursal', titulo: 'Esta caja es de ' + d.nombre(id.warehouse_code), texto: 'Está registrada en otra sucursal: aquí no se vende como ' + aqui + '.' };
  }
  if (!d.puedeVender || d.sucursalPropia !== d.sucursal) {
    return { clave: 'solo_ver', titulo: 'Con tu usuario sólo se ve la caja', texto: 'Vende quien trabaja en ' + aqui + ' y tiene permiso de caja. Aquí puedes verificar precios.' };
  }
  if (d.turnoDe && d.turnoDe !== d.yo) {
    return { clave: 'turno_ajeno', titulo: 'El turno abierto es de ' + d.turnoDe, texto: 'Para vender con tu usuario, primero se hace el corte de ese turno (F7) con quien autoriza. Después abres el tuyo.' };
  }
  return null;
}
