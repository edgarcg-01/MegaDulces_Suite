import type { FollowUpRouteStep, MyFollowUpRoute, MyFollowUpTask } from './seguimiento.api';

/**
 * ⭐ `[ICR.SEG.14]` El recorrido en el teléfono (DS13–DS15): qué lugar sigue y qué producto se cuenta ahí. El orden lo
 * decide el servidor (toda la tienda, luego la bodega, pasillo por pasillo, y al final «Lo que no tiene lugar»); la
 * pantalla toma lo primero que falta y no reordena nada.
 */

/** El último paso: los productos sin ubicación en el mapa. Con más de un folio, la llave lleva el folio delante. */
export function esSinLugar(p: Pick<FollowUpRouteStep, 'key'>): boolean {
  return p.key === 'SIN-LUGAR' || p.key.endsWith(':SIN-LUGAR');
}

export function nombreDeZona(zone: string | null): string {
  const z = (zone ?? '').trim().toUpperCase();
  return z === 'T' ? 'Tienda' : z === 'B' ? 'Bodega' : z ? `Zona ${z}` : 'Sin zona';
}

/** «Tienda · pasillo A», «Bodega · pasillo C», «Lo que no tiene lugar». La zona se nombra, nunca se dice con su letra. */
export function nombreDelPaso(p: Pick<FollowUpRouteStep, 'key' | 'zone' | 'aisle'>): string {
  if (esSinLugar(p)) return 'Lo que no tiene lugar';
  const zona = nombreDeZona(p.zone);
  const pasillo = (p.aisle ?? '').trim();
  return pasillo ? `${zona} · pasillo ${pasillo}` : zona;
}

export interface LoQueSigue {
  paso: FollowUpRouteStep;
  /** El nombre del paso, para el encabezado y para anunciar el cambio. */
  donde: string;
  /** La ubicación donde se cuenta; `null` en «Lo que no tiene lugar». */
  bin: string | null;
  tarea: MyFollowUpTask;
  /** Cuántos productos quedan por contar en este paso, contando éste. */
  enEstePaso: number;
  /** El paso que viene después, para que la persona sepa a dónde camina; `null` si éste es el último. */
  despues: string | null;
}

/**
 * Lo primero que falta del recorrido: el primer producto del primer lugar del primer paso. Un `task_id` que no está
 * entre las tareas (dejó de ser de la persona) se salta; si no queda ninguno, `null`.
 */
export function loQueSigue(r: MyFollowUpRoute | null): LoQueSigue | null {
  if (!r) return null;
  const porId = new Map(r.tasks.map((t) => [t.task_id, t]));
  for (const [i, paso] of r.steps.entries()) {
    for (const s of paso.stops) {
      for (const id of s.task_ids) {
        const tarea = porId.get(id);
        if (!tarea) continue;
        const sig = r.steps[i + 1];
        return {
          paso,
          donde: nombreDelPaso(paso),
          bin: s.bin_code,
          tarea,
          enEstePaso: paso.stops.reduce((n, x) => n + x.task_ids.filter((t) => porId.has(t)).length, 0),
          despues: sig ? nombreDelPaso(sig) : null,
        };
      }
    }
  }
  return null;
}

/**
 * Lo que dice «Listo: …» al guardar: «Paleta, 3 cajas en TA0301» · «Paleta, no hay en TA0301» · y con otras ubicaciones,
 * «Paleta, 3 cajas en TA0301 y 40 piezas en BF031».
 */
export function dichoDeLaParada(nombre: string, dicho: string | null, bin: string | null, otras: readonly { bin: string; dicho: string }[] = []): string {
  const lugar = bin ? ` en ${bin}` : '';
  // Sin lugar en el mapa y encontrado en otra ubicación, «no hay» no dice nada: sólo se nombra dónde apareció.
  const aqui = dicho === null && !bin && otras.length ? [] : [`${dicho ?? 'no hay'}${lugar}`];
  const todo = [...aqui, ...otras.map((o) => `${o.dicho} en ${o.bin}`)];
  return `${nombre}, ${todo.length > 1 ? `${todo.slice(0, -1).join(', ')} y ${todo[todo.length - 1]}` : todo[0]}`;
}
