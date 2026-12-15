import { NIVELES_DEL_LUGAR, type PresaleStagingSpot, type PresaleStagingTier } from '@megadulces/contracts';

/** `[MCP.54]` Un nivel del área de espera: cuántos lugares tiene, cuántos pedidos esperan y cuáles son. */
export interface NivelDeEspera {
  nivel: 1 | 2 | 3;
  tier: PresaleStagingTier;
  lugares: PresaleStagingSpot[];
  pedidos: number;
}

/**
 * `[MCP.54]` Las posiciones de espera agrupadas por nivel (N1 piso, N2 y N3 repisa), siempre los tres, aunque un
 * nivel no tenga lugares: «sin lugares» es justo lo que hay que ver para darlos de alta.
 */
export function nivelesDeEspera(spots: readonly PresaleStagingSpot[]): NivelDeEspera[] {
  return ([1, 2, 3] as const).map((nivel) => {
    const lugares = spots.filter((s) => Number(s.nivel) === nivel).sort((a, b) => a.code.localeCompare(b.code));
    const tier: PresaleStagingTier = NIVELES_DEL_LUGAR.piso.includes(nivel) ? 'piso' : 'repisa';
    return { nivel, tier, lugares, pedidos: lugares.reduce((s, l) => s + (Number(l.pedidos) || 0), 0) };
  });
}

/** `[MCP.54]` Cuántos lugares se piden dar de alta: entero de 1 a 20 (lo mismo que acepta el servidor), o `null`. */
export function cuantasValidas(texto: string): number | null {
  const t = String(texto ?? '').trim();
  if (!/^\d{1,2}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 20 ? n : null;
}
