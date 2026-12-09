import type { TomarSiguienteRackRespuesta } from '../comercial.service';

/**
 * ⭐⭐ `[ICR.13+13.FLUIDO]` / `[ICR.13+13.E10]` **De contar a recontar, con un toque.**
 *
 * Prueba 13+13 en Abastos (2026-12-08):
 *  - E10: al recontador, «Contar» le pintaba el motivo de la cola («En este inventario eres recontador: tu trabajo es
 *    la lista de recuentos…») SIN botón para ir, y debajo seguía «Escanea un producto».
 *  - PM: *«¿cómo será el proceso de pasar de contador a recontador? necesito que sea fluido»*. Desde hoy el contador
 *    de un 13+13 también recuenta lo que NO contó; cuando la cola le dice que ya no queda anaquel para él, la pantalla
 *    se lo dice en una línea y le deja «Recontar» como botón principal, con el foco. No navega sola: la persona ve qué
 *    cambió y da el toque.
 *
 * ⛔ El aviso no repite el motivo del servidor («…Avisa a tu supervisor»): contradecía el botón. Lo que sí se lee del
 * motivo es si contó algo («Terminaste…»); a quien no contó nada no se le dice «Terminaste» (simulacro del 7-dic).
 */

/** La pantalla «Recontar»; acepta `?folio=<id>` y abre ése si es de la persona. */
export const RUTA_RECONTAR = '/almacen/inventory/recuento';

export interface PasoARecontar {
  /** Una línea: qué pasó y qué sigue. */
  aviso: string;
  /** El botón principal. */
  boton: string;
}

/**
 * Lo que «Contar» ofrece cuando la cola de un 13+13 ya no tiene anaquel para la persona. `null` = no aplica
 * (otro estado de la cola, o un inventario que no es 13+13: ahí recontar no existe).
 */
export function pasoARecontar(
  esTrece: boolean,
  estado: TomarSiguienteRackRespuesta['estado'] | null,
  motivo: string | null,
): PasoARecontar | null {
  if (!esTrece) return null;
  if (estado === 'recontador') return { aviso: 'En este inventario eres recontador.', boton: 'Ir a mis recuentos' };
  if (estado === 'terminado') {
    const conto = /^\s*terminaste/i.test(motivo ?? '');
    return {
      aviso: conto ? 'Terminaste tus anaqueles. Sigue con los recuentos.' : 'Ya no queda anaquel para ti. Sigue con los recuentos.',
      boton: 'Recontar',
    };
  }
  return null;
}
