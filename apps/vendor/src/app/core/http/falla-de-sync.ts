/**
 * `[VTK.19]` `[VTK.22]` **¿Una falla al subir algo de la cola sin señal debe gastar un intento?**
 *
 * Cada cosa guardada en el teléfono (pedido, ticket de ruta) tiene 5 intentos; al quinto queda
 * «muerta» y ya no se sube sola. Gastar un intento sólo tiene sentido cuando el dato no se va a poder
 * subir así como está (el servidor lo rechazó). Si la petición no llegó, o el servidor no pudo en ese
 * momento, el dato está bien: reintentar en el siguiente ciclo es lo correcto.
 *
 * Auditado el 2026-11-16 sobre `apps/vendor`: las visitas ya separaban las fallas así, pero los
 * tickets de ruta gastaban intento con CUALQUIER falla (sin señal incluida) y los pedidos trataban el
 * 500 como definitivo y no reconocían el 401. Esta es la regla de las visitas, en un solo lugar.
 *
 * Se clasifica:
 *  · `sesion`: 401. La sesión venció; el dato está bien. No gasta intento y se avisa para volver a
 *    entrar (`sessionExpired$`).
 *  · `transitoria`: sin respuesta HTTP (red caída, `timeout` de rxjs), `0` (no salió), `408`, `429`
 *    (demasiadas en poco tiempo: el OCR de tickets acepta 15 por minuto), `500` (como las visitas: un
 *    despliegue o un candado de la base) y los `5xx` de pasarela (`502 503 504 522 524`). No gasta intento.
 *  · `permanente`: cualquier otro estado (400, 403, 404, 409, 422…). Gasta intento.
 *
 * ⚠️ Un `500` que se repite siempre es un error del servidor, no un parpadeo: quien llama cuenta las
 * transitorias seguidas y al llegar a su tope las trata como permanentes (lo hace `OfflineSyncService`).
 */
export type FallaDeSync = 'sesion' | 'transitoria' | 'permanente';

/** Estados que dicen «no llegó» o «el servidor no pudo ahora». */
export const ESTADOS_TRANSITORIOS: ReadonlySet<number> = new Set([0, 408, 429, 500, 502, 503, 504, 522, 524]);

export function clasificarFallaDeSync(err: unknown): FallaDeSync {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  if (status === 401) return 'sesion';
  if (typeof status !== 'number') return 'transitoria';
  return ESTADOS_TRANSITORIOS.has(status) ? 'transitoria' : 'permanente';
}
