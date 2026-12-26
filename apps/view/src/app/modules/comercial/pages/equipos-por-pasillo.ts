/**
 * `[ICR.PB.8]` **Equipos por pasillo**, del lado de la pantalla «Quién cuenta». Puro: lo prueba
 * `equipos-por-pasillo.spec.ts`. La pantalla pregunta por PASILLO («¿quién cuenta TA?»); el servidor guarda por
 * PERSONA (`assigned_aisles`). Una persona puede llevar varios pasillos.
 */

export interface AsignacionConPasillos {
  user_id: string;
  assignment_role: string;
  assigned_aisles?: readonly string[] | null;
}

/** pasillo → personas. */
export type EquiposPorPasillo = Readonly<Record<string, readonly string[]>>;

/** Lo que contestó el servidor, visto por pasillo. */
export function equiposDe(asignados: readonly AsignacionConPasillos[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const a of asignados)
    if (a.assignment_role === 'counter') for (const p of a.assigned_aisles ?? []) (out[p] ??= []).push(a.user_id);
  return out;
}

/** Lo elegido que sigue siendo contador: quien sale de «Contadores» no puede quedar en un pasillo. */
export function equiposVigentes(e: EquiposPorPasillo, contadores: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [p, us] of Object.entries(e)) {
    const siguen = us.filter((u) => contadores.includes(u));
    if (siguen.length) out[p] = siguen;
  }
  return out;
}

/** La lista completa para el servidor: cada persona con sus pasillos. Quien no viene queda sin pasillo. */
export function equiposParaGuardar(e: EquiposPorPasillo, contadores: readonly string[]): { user_id: string; aisles: string[] }[] {
  const vigentes = equiposVigentes(e, contadores);
  return contadores
    .map((u) => ({ user_id: u, aisles: Object.keys(vigentes).filter((p) => vigentes[p].includes(u)).sort() }))
    .filter((x) => x.aisles.length);
}

/** ¿Cambió algo? Compara lo que se mandaría, sin importar el orden en que se eligió. */
export function cambiaronLosEquipos(base: EquiposPorPasillo, ahora: EquiposPorPasillo, contadores: readonly string[]): boolean {
  const huella = (e: EquiposPorPasillo) =>
    equiposParaGuardar(e, contadores).map((x) => `${x.user_id}:${x.aisles.join(',')}`).sort().join('|');
  return huella(base) !== huella(ahora);
}

/** El aviso bajo la lista, en una línea. */
export function textoDeEquipos(e: EquiposPorPasillo, contadores: readonly string[]): string {
  const con = equiposParaGuardar(e, contadores).length;
  if (!con) return 'Sin equipos: la app reparte a la gente entre los pasillos.';
  const sin = contadores.length - con;
  const resto = sin ? ` ${sin === 1 ? 'Queda 1 contador sin pasillo: empieza' : `Quedan ${sin} contadores sin pasillo: empiezan`} por los que no tienen equipo.` : '';
  return `Cada quien recibe primero su pasillo; al acabarlo, ayuda en los demás.${resto}`;
}
