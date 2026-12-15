/**
 * `[VTK.23]` **De la cola sin señal, sólo lo de quien tiene la sesión abierta.**
 *
 * Auditado el 2026-11-16: el teléfono guarda en Dexie visitas, pedidos, tickets de ruta y clientes
 * de quien los capturó (`userId` = `sub` del JWT), pero el sync los subía TODOS con el token de quien
 * estuviera en sesión. En un teléfono compartido, la vendedora B subía (y firmaba como suyos) los
 * pedidos que la vendedora A dejó sin señal, y el aviso de «pendientes» de B contaba los de A.
 *
 * Regla: se sube y se cuenta sólo lo que tiene el `userId` de la sesión. Lo de otra persona se queda
 * intacto en el teléfono hasta que esa persona vuelva a entrar. Sin sesión (o una fila sin `userId`),
 * no se sube nada: no hay a quién atribuirlo.
 *
 * Fuera de esta regla, a propósito: `tiendasPendientes` no guarda quién la creó (no hay con qué
 * filtrar sin cambiar el esquema) y una tienda nueva no pertenece a una persona.
 */
export function delUsuario<T extends { userId?: string | null }>(
  filas: readonly T[],
  userId: string | null | undefined,
): T[] {
  if (!userId) return [];
  return filas.filter((f) => f.userId === userId);
}

/**
 * `[VTK.26]` **Lo que el teléfono guarda sin subir de OTRA persona.** Con la regla de arriba, eso se
 * queda en el teléfono hasta que su dueña vuelva a entrar; si no vuelve, nunca llega al servidor y nadie
 * se entera. Por eso se le dice a quien sí está en sesión (decisión del 2026-11-16, opción «avisar»).
 *
 * Cuenta las filas CON dueño distinto de la sesión. Una fila sin `userId` no se cuenta: no hay a quién
 * pedirle que entre (los guardias de ruta impiden guardar sin sesión; no medido en teléfonos reales).
 */
export function deOtrasPersonas<T extends { userId?: string | null }>(
  filas: readonly T[],
  userId: string | null | undefined,
): T[] {
  if (!userId) return [];
  return filas.filter((f) => !!f.userId && f.userId !== userId);
}

export interface PendientesAjenos {
  pedidos: number;
  tickets: number;
  visitas: number;
  clientes: number;
  /** Cuántas personas distintas dejaron algo. */
  personas: number;
}

const cuantos = (n: number, uno: string, varios: string) => (n > 0 ? `${n} ${n === 1 ? uno : varios}` : '');

/** El aviso, o `null` si no hay nada de nadie más. */
export function avisoPendientesAjenos(p: PendientesAjenos): string | null {
  const partes = [
    cuantos(p.pedidos, 'pedido', 'pedidos'),
    cuantos(p.tickets, 'ticket de ruta', 'tickets de ruta'),
    cuantos(p.visitas, 'visita', 'visitas'),
    cuantos(p.clientes, 'cliente nuevo', 'clientes nuevos'),
  ].filter(Boolean);
  if (!partes.length) return null;
  const lista = partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
  const varias = p.personas > 1;
  const quien = varias ? `de otras ${p.personas} personas` : 'de otra persona';
  const cuando = varias ? 'cuando cada una entre aquí con su usuario' : 'cuando esa persona entre aquí con su usuario';
  return `En este teléfono hay ${lista} sin subir ${quien}. Se suben ${cuando}.`;
}
