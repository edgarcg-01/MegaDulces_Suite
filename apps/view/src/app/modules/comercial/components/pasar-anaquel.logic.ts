import { type AnaquelConDueno, type EnLaMano } from '../pages/trece-panel.logic';

/** `[ICR.8E.8]` A quién se le puede pasar un anaquel, con lo que está haciendo ahora. */
export interface QuienPuedeRecibir {
  user_id: string;
  /** «Rosa · libre», «Beto · ya terminó». */
  texto: string;
}

/**
 * Los contadores que no tienen anaquel, ni ayudan en otro, ni recuentan. Es la misma regla del servidor, que es quien decide;
 * aquí sólo evita ofrecer a quien va a rechazar. `conTerminados`: en el inventario con recuento de diferencias, a quien ya
 * terminó se le vuelve a dar trabajo. Sin tablero no se ofrece a nadie. Pura.
 */
export function quienPuedeRecibir(
  contadores: readonly { user_id: string; nombre: string | null; termino: string | null }[],
  racks: readonly AnaquelConDueno[] | null,
  mano: EnLaMano | null,
  conTerminados: boolean,
): QuienPuedeRecibir[] {
  if (!racks) return [];
  const ocupados = new Set([
    ...racks.map((r) => r.holder?.user_id),
    ...(mano?.niveles ?? []).map((n) => n.user_id),
    ...(mano?.recuentos ?? []).filter((r) => r.tomados > 0).map((r) => r.user_id),
  ]);
  return contadores
    .filter((c) => !ocupados.has(c.user_id) && (conTerminados || !c.termino))
    .sort((a, b) => Number(!!a.termino) - Number(!!b.termino) || (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es'))
    .map((c) => ({ user_id: c.user_id, texto: `${c.nombre || 'Sin nombre'} · ${c.termino ? 'ya terminó' : 'libre'}` }));
}
