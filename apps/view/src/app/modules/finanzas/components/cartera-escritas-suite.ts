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
      if (x.cancelado) return { tono: 'info', estado: 'Cancelado', detalle: `Se canceló en Kepler (${x.folio ?? 'sin folio'}): el depósito ya no tiene este cobro y sus facturas vuelven a quedar por pagar. Revisa que se haya registrado de otra forma.` };
      if (x.duplicados?.length) return { tono: 'mal', estado: 'Duplicado en Kepler', detalle: detalleDuplicado(x) };
      if (x.timbrado) return { tono: 'ok', estado: 'Timbrado', detalle: `Ya está en Kepler (${x.folio}) y timbrado: no lo captures otra vez.` };
      const horas = (ahora.getTime() - Date.parse(x.registrado_en)) / HORA;
      return horas >= desdeHoras
        ? { tono: 'mal', estado: 'Sin timbre', detalle: `Registrado en Kepler (${x.folio}) y sin timbre después de ${desdeHoras} h: se cancela en Kepler y se registra a mano.` }
        : { tono: 'espera', estado: 'Por timbrar', detalle: `Registrado en Kepler (${x.folio}); el timbre se confirma en unas horas.` };
    }
  }
}

/** `YYYY-MM-DD` → «22 dic». */
function diaCorto(iso: string | null): string {
  if (!iso) return 'sin fecha';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');
}

/**
 * `[CAU.1.9]` Qué dice un posible duplicado: el folio que la Suite registró, el otro folio de Kepler, cuándo se capturó
 * y qué hacer. Un solo depósito en el banco con dos cobros timbrados son dos CFDI de pago: uno se cancela en Kepler.
 */
export function detalleDuplicado(x: CobroEscritoPorSuiteDto): string {
  const otros = (x.duplicados ?? []).map((d) =>
    `${d.folio}${d.cliente !== x.cliente ? ` de ${d.cliente_nombre ?? `cliente ${d.cliente}`}` : ''}, capturado el ${diaCorto(d.capturado ?? d.fecha)}`);
  const uno = otros.length === 1;
  return `La Suite ya lo había registrado (${x.folio}) y Kepler tiene ${uno ? 'otro cobro' : `otros ${otros.length} cobros`} por el `
    + `mismo importe y fechas cercanas: ${otros.join('; ')}. Si es el mismo depósito, cancela en Kepler el que se capturó a mano.`;
}

/** `[CAU.8.6]` Días hacia atrás que lee el control. Cobros de clientes lo usa para no repetir lo que ya sale aquí. */
export const DIAS_DEL_CONTROL = 30;

/** Cuántos días se ven abiertos los que quedaron bien: lo reciente es lo que alguien podría teclear otra vez. */
export const DIAS_A_LA_VISTA = 7;

/**
 * `[CAU.1.9]` Lo que se ve sin abrir nada. Lo que pide una mano o va en camino, siempre; y también lo que la Suite ya
 * registró en los últimos 7 días (`DIAS_A_LA_VISTA`), para que nadie lo capture otra vez (medido el 2026-12-22: la banda
 * escondía los timbrados y Crédito repitió uno). Lo más viejo que quedó bien, a un clic.
 */
export function aLaVista(x: CobroEscritoPorSuiteDto, ahora: Date, desdeHoras: number): boolean {
  const tono = escritaEnPalabras(x, ahora, desdeHoras).tono;
  if (tono === 'mal' || tono === 'espera') return true;
  if (tono !== 'ok') return false;
  return ahora.getTime() - Date.parse(x.registrado_en) <= DIAS_A_LA_VISTA * 24 * HORA;
}

/**
 * `[CAU.1.9]` Un cobro que la Suite registró y alguien canceló en Kepler en los últimos 7 días (`DIAS_A_LA_VISTA`) también
 * se ve: es trabajo de la Suite deshecho, y el depósito puede quedar sin cobro. Medido el 2026-12-22: Crédito canceló los
 * dos repartos de Canindo (0001126 y 0001127) sin volver a capturarlos, y la banda los escondía.
 */
export function canceladoReciente(x: CobroEscritoPorSuiteDto, ahora: Date): boolean {
  return x.estado === 'escrito' && x.cancelado && ahora.getTime() - Date.parse(x.registrado_en) <= DIAS_A_LA_VISTA * 24 * HORA;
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
