import type { LocationZone, MapReviewRack, MapReviewSummary, MapReviewVerdict } from '@megadulces/contracts';

/**
 * `[ICR.Z0.2]` Lo que decide la pantalla de revisión del mapa, sin Angular (se prueba solo).
 */

export interface Avance {
  revisados: number;
  total: number;
  pendientesPorZona: Record<LocationZone, number>;
  totalPorZona: Record<LocationZone, number>;
}

export function avance(anaqueles: readonly MapReviewRack[]): Avance {
  const pendientesPorZona: Record<LocationZone, number> = { T: 0, B: 0 };
  const totalPorZona: Record<LocationZone, number> = { T: 0, B: 0 };
  let revisados = 0;
  for (const a of anaqueles) {
    totalPorZona[a.zona]++;
    if (a.veredicto) revisados++;
    else pendientesPorZona[a.zona]++;
  }
  return { revisados, total: anaqueles.length, pendientesPorZona, totalPorZona };
}

/** La zona con la que abre: la que tiene pendientes (tienda primero); si no hay, tienda. */
export function zonaInicial(a: Avance): LocationZone {
  if (a.pendientesPorZona.T > 0) return 'T';
  if (a.pendientesPorZona.B > 0) return 'B';
  return a.totalPorZona.T > 0 || a.totalPorZona.B === 0 ? 'T' : 'B';
}

/** El siguiente anaquel por revisar de la zona, en orden de recorrido (la lista ya viene así). */
export function siguientePendiente(anaqueles: readonly MapReviewRack[], zona: LocationZone): string | null {
  return anaqueles.find((a) => a.zona === zona && !a.veredicto)?.code ?? null;
}

export function textoVeredicto(v: MapReviewVerdict, niveles: readonly number[] = []): string {
  if (v === 'ok') return 'Existe y tiene etiqueta en cada nivel';
  if (v === 'no_existe') return 'No existe en el piso';
  return niveles.length === 1 ? `Falta la etiqueta del nivel ${niveles[0]}` : `Faltan las etiquetas de los niveles ${enLista(niveles)}`;
}

export function enLista(n: readonly (number | string)[]): string {
  if (n.length <= 1) return n.join('');
  return `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** El resumen en una frase: «Mapa revisado: 56 de 56 anaqueles, 3 con etiquetas por imprimir, 1 que no existe». */
export function fraseDelResumen(r: MapReviewSummary): string {
  const partes = [`Mapa revisado: ${r.racks_total} de ${r.racks_total} ${r.racks_total === 1 ? 'anaquel' : 'anaqueles'}`];
  partes.push(r.racks_faltan_etiquetas ? `${plural(r.racks_faltan_etiquetas, 'con etiquetas', 'con etiquetas')} por imprimir` : 'ninguno con etiquetas por imprimir');
  if (r.racks_no_existe) partes.push(`${plural(r.racks_no_existe, 'que no existe', 'que no existen')}${r.racks_dados_de_baja ? ` (${r.racks_dados_de_baja} dado${r.racks_dados_de_baja === 1 ? '' : 's'} de baja)` : ''}`);
  if (r.fuera_del_mapa) partes.push(`${plural(r.fuera_del_mapa, 'anaquel en el piso que falta en el mapa', 'anaqueles en el piso que faltan en el mapa')}`);
  return partes.join(', ') + '.';
}

/** Los anaqueles con etiquetas por imprimir, con sus códigos de nivel (para la lista y la impresión). */
export function etiquetasPorImprimir(anaqueles: readonly MapReviewRack[]): Array<{ rack: string; codigos: string[] }> {
  return anaqueles
    .filter((a) => a.veredicto?.verdict === 'faltan_etiquetas')
    .map((a) => ({
      rack: a.code,
      codigos: (a.veredicto?.niveles_sin_etiqueta ?? []).map((n) => a.niveles.find((x) => x.nivel === n)?.code ?? `${a.code}${n}`),
    }));
}

/** Lo que pide el formulario de terminar antes de mandar: número entero ≥ 0, y dónde si es > 0. */
export function errorAlTerminar(fuera: number | null, nota: string): string | null {
  if (fuera == null || !Number.isInteger(fuera) || fuera < 0) return 'Escribe cuántos anaqueles hay en el piso fuera de esta lista (0 si ninguno).';
  if (fuera > 0 && !nota.trim()) return 'Escribe dónde están, para darlos de alta.';
  return null;
}
