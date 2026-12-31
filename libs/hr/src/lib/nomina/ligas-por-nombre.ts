import type { HrConflictoAliasDto, HrConteoPorNombreDto, HrEmpatePuenteDto } from '@megadulces/contracts';

/**
 * `[NE.5.1]` D31 (firmada por Edgar el 2026-12-29) — **si cada liga por nombre ya está guardada**.
 *
 * El puente liga por nombre en cada lectura, pero para pagar sólo cuenta la liga **guardada** en
 * `hr.person_aliases` (plan de R1): un nombre que cambia en cualquiera de los dos padrones no puede
 * mover a quién se le paga. Esta pieza compara lo que el nombre dice con lo que está guardado.
 *
 * Tres estados, y ninguno se queda fuera (`guardadas + sinGuardar + otraPersona === empates`):
 *  · `guardada`: hay liga vigente y apunta a la misma persona.
 *  · `sin-guardar`: no hay liga vigente para ese código.
 *  · `otra-persona`: hay liga vigente y apunta a otra persona. ⛔ Manda la guardada: el puente no
 *    la pisa (`[NE.2.3]` regla 2), así que también sale como conflicto.
 */
export interface LigasClasificadas {
  readonly empates: HrEmpatePuenteDto[];
  readonly porNombre: HrConteoPorNombreDto;
  readonly conflictos: HrConflictoAliasDto[];
}

export function clasificaLigas(
  empates: ReadonlyArray<{ readonly codigo: string; readonly userId: string }>,
  guardadas: ReadonlyMap<string, string>,
): LigasClasificadas {
  const out: HrEmpatePuenteDto[] = [];
  const conflictos: HrConflictoAliasDto[] = [];
  const porNombre: HrConteoPorNombreDto = { guardadas: 0, sinGuardar: 0, otraPersona: 0 };
  for (const e of empates) {
    const guardada = guardadas.get(e.codigo);
    if (guardada === undefined) {
      porNombre.sinGuardar++;
      out.push({ codigo: e.codigo, userId: e.userId, estado: 'sin-guardar' });
    } else if (guardada === e.userId) {
      porNombre.guardadas++;
      out.push({ codigo: e.codigo, userId: e.userId, estado: 'guardada' });
    } else {
      porNombre.otraPersona++;
      out.push({ codigo: e.codigo, userId: e.userId, estado: 'otra-persona' });
      conflictos.push({ codigo: e.codigo, userIdRegistrado: guardada, userIdCalculado: e.userId });
    }
  }
  return { empates: out, porNombre, conflictos };
}

/**
 * `[NE.5.1]` Lo que la pantalla dice como «por qué» de una liga que guardó «Guardar ligas»
 * (`matched_by = 'nombre'`). La nota que queda en la base (`notaDelAlias`) es para auditarla y lleva
 * el item, la tabla y el nivel del empate: eso no se pinta. Una liga a mano lleva la nota de quien firmó.
 */
export const POR_QUE_LIGA_POR_NOMBRE = 'Mismo nombre en la nómina y en la Suite';

/** El «por qué» de una liga vigente, como lo lee RH. */
export function porQueDeLaLiga(matchedBy: string | null | undefined, nota: string | null): string | null {
  return matchedBy === 'nombre' ? POR_QUE_LIGA_POR_NOMBRE : nota;
}
