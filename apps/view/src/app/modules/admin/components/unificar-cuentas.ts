import type { CuentaDuplicada } from '@megadulces/contracts';

/**
 * `[AU.42]` Qué pasa al elegir «Se queda» en un grupo de duplicados, ANTES de tocar nada.
 *
 * El orden es la regla: primero se pasan los relojes de cada cuenta que se va a la que se queda, y SÓLO
 * si todos pasaron se suspende esa cuenta. Suspender primero la saca de la asistencia (el lector sólo
 * cuenta cuentas activas o invitadas): medido el 2026-12-03, 59 de las 71 cuentas a suspender habían
 * checado ese mes. Las checadas pasadas siguen a la persona porque se leen por el enrolamiento
 * (attendance-reader.ts), no por la cuenta.
 */
export type PasoDeUnificar =
  | { tipo: 'pasar_reloj'; de: string; enrollment_id: string; plaza: string; codigo: string }
  | { tipo: 'suspender'; user_id: string; username: string };

export interface PlanDeUnificar {
  pasos: PasoDeUnificar[];
  /** Lo que NO se puede hacer desde aquí, con su motivo. Si hay algo, no se ejecuta nada. */
  bloqueos: string[];
}

/** Roles que no se suspenden desde una bandeja de duplicados: el riesgo de dejar fuera a quien administra. */
const NO_SE_SUSPENDEN = new Set(['superadmin', 'admin']);

export function planDeUnificar(cuentas: readonly CuentaDuplicada[], seQueda: string, puedePasarReloj: boolean, yo: string | null = null): PlanDeUnificar {
  const bloqueos: string[] = [];
  const queda = cuentas.find((c) => c.id === seQueda);
  if (!queda) return { pasos: [], bloqueos: ['La cuenta elegida no está en este grupo.'] };
  const pasos: PasoDeUnificar[] = [];
  for (const c of cuentas) {
    if (c.id === seQueda) continue;
    // El servidor sólo impide desactivarse con `activo=false`, no con `status`: aquí se cierra la puerta.
    if (yo && c.id === yo) {
      bloqueos.push(`@${c.username} es tu propia cuenta: tu propia cuenta la suspende otra persona.`);
      continue;
    }
    if (NO_SE_SUSPENDEN.has(String(c.role_name ?? '').toLowerCase())) {
      bloqueos.push(`@${c.username} es ${c.role_name}: una cuenta así no se suspende desde aquí.`);
      continue;
    }
    if (c.relojes.length && !puedePasarReloj) {
      bloqueos.push(`@${c.username} tiene reloj y pasarlo pide el permiso de administrar relojes.`);
      continue;
    }
    for (const r of c.relojes) {
      pasos.push({ tipo: 'pasar_reloj', de: c.id, enrollment_id: r.enrollment_id, plaza: r.site_name ?? r.site_code, codigo: r.person_code });
    }
    pasos.push({ tipo: 'suspender', user_id: c.id, username: c.username });
  }
  return bloqueos.length ? { pasos: [], bloqueos } : { pasos, bloqueos };
}

/** Para el mensaje de confirmación, que se pinta como HTML: un nombre de la base nunca entra crudo. */
export function escaparHtml(s: string | null | undefined): string {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);
}

/** Resultado de ejecutar el plan, cuenta por cuenta (una falla no deshace lo que ya se hizo bien). */
export interface ResultadoDeUnificar {
  suspendidas: string[];
  relojesPasados: number;
  fallas: string[];
}
