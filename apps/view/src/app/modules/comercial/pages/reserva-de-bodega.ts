/**
 * `[ICR.PB.2]` **La bodega reservada**, del lado de la pantalla «Quién cuenta». Puro: lo prueba
 * `reserva-de-bodega.spec.ts`. Anexo: `FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §3b, pieza A.
 *
 * El servidor guarda por contador una lista de tipos de ubicación reservados (`reserved_classes`). Esta pantalla
 * sólo maneja `bodega`: elige QUIÉNES de los contadores cuentan la bodega. Si alguien trae además otro tipo
 * reservado (andén, dañado), se le conserva: aquí sólo se pone o se quita `bodega`.
 */

export const BODEGA = 'bodega';

export interface AsignacionConReserva {
  user_id: string;
  assignment_role: string;
  reserved_classes?: readonly string[] | null;
}

/** Quiénes tienen la bodega reservada en lo que contestó el servidor. */
export function reservadosDeBodega(asignados: readonly AsignacionConReserva[]): string[] {
  return asignados
    .filter((a) => a.assignment_role === 'counter' && (a.reserved_classes ?? []).includes(BODEGA))
    .map((a) => a.user_id);
}

/** Los tipos reservados de cada contador, tal como vinieron. */
export function reservasPorPersona(asignados: readonly AsignacionConReserva[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const a of asignados) if (a.assignment_role === 'counter' && a.reserved_classes?.length) m.set(a.user_id, [...a.reserved_classes]);
  return m;
}

/** Lo elegido que sigue siendo contador: quien sale de «Contadores» no puede quedar con la bodega. */
export function reservaVigente(elegidos: readonly string[], contadores: readonly string[]): string[] {
  return elegidos.filter((u) => contadores.includes(u));
}

/**
 * Qué mandar al servidor al guardar: a cada persona cuya reserva de bodega cambió, su lista COMPLETA de tipos
 * (la ruta reemplaza la lista). Quien dejó de ser contador no se manda: su fila ya no existe.
 */
export function cambiosDeReserva(
  base: readonly string[],
  elegidos: readonly string[],
  contadores: readonly string[],
  previas: ReadonlyMap<string, readonly string[]>,
): { user_id: string; classes: string[] }[] {
  const vigente = reservaVigente(elegidos, contadores);
  const out: { user_id: string; classes: string[] }[] = [];
  for (const u of vigente)
    if (!base.includes(u)) out.push({ user_id: u, classes: [...new Set([...(previas.get(u) ?? []), BODEGA])].sort() });
  for (const u of base)
    if (!vigente.includes(u) && contadores.includes(u)) out.push({ user_id: u, classes: (previas.get(u) ?? []).filter((c) => c !== BODEGA) });
  return out;
}

/** El aviso bajo el campo: qué hace la reserva, en una línea. */
export function textoDeReserva(n: number): string {
  if (n === 0) return 'Sin reserva: la bodega le puede tocar a cualquier contador.';
  return n === 1
    ? 'Sólo esta persona recibe los anaqueles de bodega, y los recibe primero.'
    : `Sólo estas ${n} personas reciben los anaqueles de bodega, y los reciben primero.`;
}

/**
 * «Quitar reserva» del panel del supervisor: a cada contador con la bodega, su lista sin `bodega` (conserva lo demás).
 * Lo que se manda es lo mismo que guardar «Quién cuenta» con el campo vacío.
 */
export function quitarLaBodega(asignados: readonly AsignacionConReserva[]): { user_id: string; classes: string[] }[] {
  const contadores = asignados.filter((a) => a.assignment_role === 'counter').map((a) => a.user_id);
  return cambiosDeReserva(reservadosDeBodega(asignados), [], contadores, reservasPorPersona(asignados));
}
