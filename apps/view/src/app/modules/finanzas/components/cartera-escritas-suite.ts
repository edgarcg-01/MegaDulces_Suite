import type { CobroEscritoPorSuiteDto, CobrosEscritosPorSuiteDto } from '@megadulces/contracts';

/**
 * `[CAU.1.8]` «Escritas por la Suite», en palabras: qué pasó con cada cobro que la Suite registró (o intentó) en Kepler.
 * Pura, para probarla sin pantalla. Lo que pide una mano va primero.
 */

/** `mal`: alguien tiene que hacer algo · `espera`: va en camino · `ok`: quedó · `info`: no pide nada. */
export type TonoEscrita = 'mal' | 'espera' | 'ok' | 'info';

export interface EscritaEnPalabras {
  tono: TonoEscrita;
  /** Corto, para la pastilla. */
  estado: string;
  /** Qué significa y qué hacer, para la fila. */
  detalle: string;
}

const HORA = 3_600_000;

export function escritaEnPalabras(x: CobroEscritoPorSuiteDto, ahora: Date, desdeHoras: number): EscritaEnPalabras {
  switch (x.estado) {
    case 'rechazado':
      return { tono: 'mal', estado: 'No entró', detalle: `Kepler no lo aceptó${x.nota ? `: ${x.nota}` : ''}. Se registra con el botón o a mano.` };
    case 'en_duda':
      return { tono: 'mal', estado: 'En duda', detalle: 'Se mandó a Kepler y no se supo si entró. Revisa en Kepler antes de repetirlo.' };
    case 'escribiendo':
      return { tono: 'espera', estado: 'Registrando', detalle: 'Kepler lo está registrando.' };
    case 'apagado':
      return { tono: 'info', estado: 'Apagado', detalle: 'La sucursal no registra desde la Suite.' };
    case 'cedido':
      return { tono: 'ok', estado: 'Ya estaba', detalle: `Kepler ya lo tenía${x.folio ? ` (${x.folio})` : ''}: lo tecleó una persona.` };
    case 'escrito': {
      if (x.cancelado) return { tono: 'info', estado: 'Cancelado', detalle: `Se canceló en Kepler (${x.folio ?? 'sin folio'}).` };
      if (x.timbrado) return { tono: 'ok', estado: 'Timbrado', detalle: `Registrado en Kepler (${x.folio}) y timbrado.` };
      const horas = (ahora.getTime() - Date.parse(x.registrado_en)) / HORA;
      return horas >= desdeHoras
        ? { tono: 'mal', estado: 'Sin timbre', detalle: `Registrado en Kepler (${x.folio}) y sin timbre después de ${desdeHoras} h: se cancela en Kepler y se registra a mano.` }
        : { tono: 'espera', estado: 'Por timbrar', detalle: `Registrado en Kepler (${x.folio}); el timbre se confirma en unas horas.` };
    }
  }
}

const PESO: Record<TonoEscrita, number> = { mal: 0, espera: 1, ok: 2, info: 3 };

/** Lo que pide una mano primero; dentro de cada grupo, lo más nuevo arriba. */
export function ordenEscritas(xs: readonly CobroEscritoPorSuiteDto[], ahora: Date, desdeHoras: number): CobroEscritoPorSuiteDto[] {
  return [...xs].sort((a, b) =>
    PESO[escritaEnPalabras(a, ahora, desdeHoras).tono] - PESO[escritaEnPalabras(b, ahora, desdeHoras).tono]
    || (a.registrado_en < b.registrado_en ? 1 : a.registrado_en > b.registrado_en ? -1 : 0));
}

/** La línea del encabezado: cuántos, cuántos solos, el tope de hoy y cuántos piden una mano. */
export function resumenEscritas(d: CobrosEscritosPorSuiteDto, ahora: Date): { total: number; solos: number; problemas: number; tope: string } {
  const problemas = d.cobros.filter((x) => escritaEnPalabras(x, ahora, d.desde_horas).tono === 'mal').length;
  return {
    total: d.cobros.length,
    solos: d.cobros.filter((x) => x.origen === 'sola').length,
    problemas,
    tope: d.hoy.tope > 0 ? `hoy ${d.hoy.usados} de ${d.hoy.tope} automáticos` : 'el registro automático está apagado',
  };
}

/** Quién lo registró, para la fila. */
export function quienEnPalabras(x: CobroEscritoPorSuiteDto): string {
  return x.origen === 'sola' ? 'La Suite, sola' : (x.quien ?? 'Una persona');
}
