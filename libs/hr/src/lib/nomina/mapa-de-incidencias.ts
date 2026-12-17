/**
 * `[NE.4.2]` R2 · C1 — **CÓMO SE DECIDE UNA EQUIVALENCIA CON NOMIPAQ**: dada la regla vigente de un
 * tipo de la Suite y la clave que RH elige, qué le pasa al mapa (`hr.payroll_incidence_map`).
 *
 * El mapa nace propuesto por la Suite (migración `20261216102147_ne42_prenomina_sombra.js`). Hasta
 * que RH lo confirma, la prenómina no puede cuadrar: compara contra una adivinanza. Esto es la
 * máquina de estados de una regla (ley 3), escrita una sola vez:
 *
 *  · **propuesta → confirmada**, con la misma clave: se firma (quién y cuándo). Conserva su fecha
 *    de inicio: las semanas pasadas se miden con la regla firmada.
 *  · **propuesta corregida**: nadie la usó todavía (nada se ha mandado a NomiPAQ), así que se
 *    retira la propuesta y la regla firmada empieza en la MISMA fecha. Si empezara hoy, las cuatro
 *    semanas que pide D1 tendrían que volver a correr desde cero.
 *  · **confirmada → otra clave**: lo firmado no se borra ni se reescribe. Se cierra su vigencia
 *    ayer, con motivo, y la nueva empieza hoy.
 *  · **sin regla** (un tipo que el mapa no conoce): se da de alta firmada, desde el inicio del mapa.
 *  · **lo mismo que ya está firmado**: no cambia nada. Repetir la decisión no duplica (ley 6).
 *
 * Puro: no lee la base ni el reloj. El servicio le pasa la regla vigente y la fecha de hoy.
 */

/** La regla de un tipo tal como está hoy en el mapa. */
export interface ReglaVigente {
  readonly id: string;
  readonly nomipaqCode: string | null;
  readonly estado: 'propuesto' | 'confirmado';
  readonly validFrom: string;
}

export type DecisionDeRegla =
  | { readonly accion: 'sin_cambio' }
  | { readonly accion: 'confirmar'; readonly id: string }
  | { readonly accion: 'corregir_propuesta'; readonly retira: string; readonly desde: string }
  | { readonly accion: 'cambiar_confirmada'; readonly cierra: string; readonly hasta: string; readonly desde: string }
  | { readonly accion: 'alta'; readonly desde: string };

/** Lo mínimo que explica un cambio. «ok» o «.» no dicen por qué, y el motivo se lee dentro de un año. */
export const NOTA_MINIMA = 4;

/** La forma de una clave de NomiPAQ (`FINJ`, `VAC`): la misma que exige la base (`payroll_incidence_map_code_ck`). */
export const FORMA_DE_CLAVE = /^[A-Z0-9]{1,8}$/;

export class ReglaRechazada extends Error {}

/** El día anterior a una fecha `YYYY-MM-DD`, sin zona: es una fecha de calendario, no un instante. */
export function diaAnterior(fecha: string): string {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d - 1)).toISOString().slice(0, 10);
}

/**
 * Qué hacer con el mapa.
 *
 * @param vigente  la regla de ese tipo vigente hoy, o `null` si el mapa no lo conoce.
 * @param clave    la clave que RH elige (`null` = ese tipo no se manda a NomiPAQ).
 * @param nota     por qué; obligatoria cuando la clave cambia.
 * @param hoy      la fecha de hoy, `YYYY-MM-DD`, en la zona del negocio.
 * @param inicioDelMapa la fecha desde la que rige el mapa (la más antigua de sus reglas).
 */
export function decidirRegla(p: {
  vigente: ReglaVigente | null;
  clave: string | null;
  nota: string;
  hoy: string;
  inicioDelMapa: string;
}): DecisionDeRegla {
  const { vigente, clave, hoy } = p;
  const nota = p.nota.trim();
  if (clave !== null && !FORMA_DE_CLAVE.test(clave)) {
    throw new ReglaRechazada(`«${clave}» no es una clave de NomiPAQ.`);
  }
  const pideNota = () => {
    if (nota.length < NOTA_MINIMA) throw new ReglaRechazada('Escribe por qué cambia la clave: el motivo queda con la regla.');
  };

  if (!vigente) {
    pideNota();
    return { accion: 'alta', desde: p.inicioDelMapa <= hoy ? p.inicioDelMapa : hoy };
  }
  if (vigente.nomipaqCode === clave) {
    return vigente.estado === 'confirmado' ? { accion: 'sin_cambio' } : { accion: 'confirmar', id: vigente.id };
  }
  pideNota();
  if (vigente.estado === 'propuesto') {
    return { accion: 'corregir_propuesta', retira: vigente.id, desde: vigente.validFrom };
  }
  if (vigente.validFrom >= hoy) {
    // Cerrarla ayer la dejaría terminando antes de empezar (`payroll_incidence_map_vigencia_ck`).
    throw new ReglaRechazada('Esta regla empezó hoy: se puede cambiar a partir de mañana.');
  }
  return { accion: 'cambiar_confirmada', cierra: vigente.id, hasta: diaAnterior(hoy), desde: hoy };
}

/**
 * Con qué mapa se calculó una semana: cuántos tipos se midieron con una regla propuesta y cuántos
 * con una firmada. Cuenta las reglas que tocan algún día de la semana (no las vigentes hoy): al
 * cambiar una regla firmada, la semana pasada se sigue midiendo con la anterior, y así lo dice.
 * Un tipo que cambió a mitad de semana cuenta como propuesto si alguno de sus tramos lo fue.
 */
export function mapaDeLaSemana(
  filas: ReadonlyArray<Record<string, unknown>>, desde: string, hasta: string,
): { propuestos: number; confirmados: number } {
  const porTipo = new Map<string, boolean>(); // tipo → ¿todo firmado?
  for (const f of filas) {
    const ini = String(f['valid_from']);
    const fin = f['valid_to'] == null ? null : String(f['valid_to']);
    if (ini > hasta || (fin !== null && fin < desde)) continue;
    const tipo = String(f['suite_kind']);
    porTipo.set(tipo, (porTipo.get(tipo) ?? true) && f['source'] === 'confirmado');
  }
  const firmados = [...porTipo.values()].filter(Boolean).length;
  return { propuestos: porTipo.size - firmados, confirmados: firmados };
}
