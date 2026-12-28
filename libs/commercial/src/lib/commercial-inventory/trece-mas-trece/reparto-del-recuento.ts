/**
 * ⭐ `[ICR.RP.1]` **El reparto de Recontar.** Edgar, 2026-12-27: «nunca poner dos personas en un nivel, nunca más de dos
 * personas en un rack, generar equipos para evitar el amontonamiento». Contar ya lo cumplía; Recontar entregaba la tarea
 * más vieja sin mirar quién estaba ahí, y como las de un anaquel nacen juntas mandaba a todos al mismo lugar.
 * *Cifra: en La Piedad Abastos (INV-2026-00027) hubo hasta 11 personas con tarea en el mismo anaquel y 5 en el mismo nivel.*
 *
 * Dos cosas distintas:
 *  · `estaOcupado` es un CANDADO: en un nivel, una persona; en un anaquel, dos; en uno que alguien está contando, nadie.
 *  · `enOrdenDeReparto` es un ORDEN: lo que más dinero mueve, mi pasillo, el pasillo con menos gente, seguir donde estoy, y
 *    al final la más vieja.
 *
 * ⛔ Una tarea tomada ocupa su lugar hasta que se hace o se suelta: no caduca sola, porque la persona puede seguir ahí. Si
 * alguien se fue con una, el panel del supervisor la muestra a los 15 minutos con «Soltar».
 * ⚠️ Las tareas de PRODUCTO (dirigido, tercer conteo, búsqueda) no traen lugar —se caminan varios anaqueles— y no ocupan
 * ni esperan. Sólo nacen en el 13+13 anterior; el conteo y reconteo de diferencias recuenta siempre un nivel.
 *
 * Puro, sin base: lo lee `Recuento13Service.siguienteEn`, bajo el candado del folio.
 */

/** Cuántas personas caben a la vez en un anaquel. La misma regla que Contar (el dueño y UN ayudante, `[ICR.13+13.DOS]`). */
export const PERSONAS_POR_ANAQUEL = 2;

/** Dónde se hace una tarea. `nivel: null` = el anaquel entero (un barrido). `anaquel: null` = no tiene un solo lugar. */
export interface LugarDeTarea {
  anaquel: string | null;
  nivel: string | null;
}

export interface EnElPiso extends LugarDeTarea {
  persona: string;
}

export interface Piso {
  /** Las tareas de recuento tomadas ahora, con su lugar. */
  recontando: readonly EnElPiso[];
  /** Los anaqueles que alguien está contando ahora. */
  contandose: ReadonlySet<string>;
}

/** ¿Mandar a `persona` a ese lugar pondría a dos en un nivel, a tres en un anaquel, o a alguien donde se está contando? */
export function estaOcupado(lugar: LugarDeTarea, persona: string, piso: Piso): boolean {
  if (!lugar.anaquel) return false;
  if (piso.contandose.has(lugar.anaquel)) return true;
  const ahi = piso.recontando.filter((x) => x.anaquel === lugar.anaquel && x.persona !== persona);
  if (new Set(ahi.map((x) => x.persona)).size >= PERSONAS_POR_ANAQUEL) return true;
  return ahi.some((x) => lugar.nivel === null || x.nivel === null || x.nivel === lugar.nivel);
}

export interface CriterioDeReparto {
  persona: string;
  piso: Piso;
  /** El pasillo de un anaquel (zona + pasillo, «TA»); sin entrada = no se sabe. */
  pasilloDe: ReadonlyMap<string, string>;
  equipos: { mios: readonly string[]; deOtros: readonly string[] };
  /** Dónde hizo esta persona su última tarea, para no cruzarla de pasillo sin razón. */
  ultimo: LugarDeTarea | null;
  /**
   * ⭐ `[ICR.8E.20]` Los productos que juntan la mayor parte del dinero en diferencia: van antes que todo lo demás, aunque
   * haya que cruzar de pasillo. A la hora de corte, lo que falte debe ser lo de menor valor.
   * *Cifra: en 8 Esquinas quedaron 537 productos sin recontar, sin orden de importancia.* Sin él, el orden de siempre.
   */
  loMasCaro?: ReadonlySet<string>;
}

/** Las tareas en el orden en que se le ofrecen a esta persona. No quita ninguna: qué está ocupado lo dice `estaOcupado`. */
export function enOrdenDeReparto<T extends { orden: number; item_id?: string | null }>(tareas: readonly T[], lugarDe: (t: T) => LugarDeTarea, c: CriterioDeReparto): T[] {
  const pasillo = (anaquel: string | null) => (anaquel ? c.pasilloDe.get(anaquel) ?? null : null);
  const genteEnPasillo = new Map<string, number>();
  const sumar = (p: string | null, n: number) => p && genteEnPasillo.set(p, (genteEnPasillo.get(p) ?? 0) + n);
  for (const a of c.piso.contandose) sumar(pasillo(a), 1);
  const vistos = new Set<string>();
  const genteEnAnaquel = new Map<string, number>();
  for (const x of c.piso.recontando) {
    if (x.persona === c.persona || !x.anaquel || vistos.has(`${x.persona}|${x.anaquel}`)) continue;
    vistos.add(`${x.persona}|${x.anaquel}`);
    sumar(pasillo(x.anaquel), 1);
    genteEnAnaquel.set(x.anaquel, (genteEnAnaquel.get(x.anaquel) ?? 0) + 1);
  }
  const deQuien = (p: string | null) => (p && c.equipos.mios.includes(p) ? 0 : p && c.equipos.deOtros.includes(p) ? 2 : 1);
  const miPasillo = pasillo(c.ultimo?.anaquel ?? null);
  const llave = (t: T): number[] => {
    const l = lugarDe(t);
    const p = pasillo(l.anaquel);
    return [
      t.item_id && c.loMasCaro?.has(t.item_id) ? 0 : 1,
      deQuien(p),
      p ? genteEnPasillo.get(p) ?? 0 : 0,
      p && p === miPasillo ? 0 : 1,
      l.anaquel ? genteEnAnaquel.get(l.anaquel) ?? 0 : 0,
      l.anaquel && l.anaquel === c.ultimo?.anaquel ? 0 : 1,
      t.orden,
    ];
  };
  return tareas
    .map((t) => ({ t, k: llave(t) }))
    .sort((a, b) => {
      for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] - b.k[i];
      return 0;
    })
    .map((x) => x.t);
}
