import type { HrLoteNomipaqDto, HrMotivoDetenidoLote, HrPersonaLoteDto } from '@megadulces/contracts';

/**
 * `[NE.4.3]` R3b — cómo se dice en pantalla el lote de la semana para NomiPAQ. Puro: lo prueba
 * `lote-nomipaq-formato.spec.ts`. Los nombres de clave y de tipo los manda el servidor; aquí no se
 * escribe ninguna clave de NomiPAQ.
 */

export interface FilaDelLote {
  codigo: string;
  nombre: string;
  fecha: string;
  clave: string;
  nombreClave: string;
  tipo: string;
  motivos: HrMotivoDetenidoLote[];
  folio: string | null;
  /** A dónde ir a agregar el folio: la incidencia y su plaza. */
  sinFolio: { id: string; sitio: string | null } | null;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** La respuesta de la pantalla en una línea: cuánto sale listo y cuánto espera. */
export function lecturaDelLote(r: HrLoteNomipaqDto['resumen'] | null | undefined): string {
  if (!r) return '';
  if (r.renglones === 0) return 'La Suite no tiene incidencias que mandar a NomiPAQ esta semana.';
  const listos = r.listos === 0 ? 'ninguno sale listo' : r.listos === r.renglones ? 'todos salen listos' : r.listos === 1 ? '1 sale listo' : `${r.listos} salen listos`;
  const esperan = r.detenidos === 0 ? '' : r.detenidos === 1 ? '; 1 espera' : `; ${r.detenidos} esperan`;
  return `De ${plural(r.renglones, 'renglón', 'renglones')} de la semana, ${listos}${esperan}.`;
}

/** Todos los renglones de las personas del lote, con el nombre de su clave y de su tipo. */
export function filasDelLote(
  personas: readonly HrPersonaLoteDto[],
  nombresDeClave: ReadonlyMap<string, string>,
  nombresDeTipo: ReadonlyMap<string, string>,
): FilaDelLote[] {
  const out: FilaDelLote[] = [];
  for (const p of personas) {
    for (const r of p.renglones) {
      out.push({
        codigo: p.codigo, nombre: p.nombre, fecha: r.fecha, clave: r.clave,
        nombreClave: nombresDeClave.get(r.clave) ?? r.clave,
        tipo: nombresDeTipo.get(r.desde) ?? r.desde,
        motivos: [...r.motivos], folio: r.folio, sinFolio: r.sinFolio,
      });
    }
  }
  return out.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
}

export const sinFolio = (filas: readonly FilaDelLote[]) => filas.filter((f) => f.motivos.includes('falta_folio_imss'));
export const listos = (filas: readonly FilaDelLote[]) => filas.filter((f) => f.motivos.length === 0);

/** Los tipos de la Suite sin equivalente en NomiPAQ, con cuántos días los traen. */
export function tiposSinEquivalente(
  personas: readonly HrPersonaLoteDto[],
  nombresDeTipo: ReadonlyMap<string, string>,
): Array<{ tipo: string; nombre: string; dias: number }> {
  const n = new Map<string, number>();
  for (const p of personas) for (const s of p.sinEquivalente) n.set(s.tipo, (n.get(s.tipo) ?? 0) + 1);
  return [...n.entries()]
    .map(([tipo, dias]) => ({ tipo, nombre: nombresDeTipo.get(tipo) ?? tipo, dias }))
    .sort((a, b) => b.dias - a.dias || a.nombre.localeCompare(b.nombre, 'es'));
}

