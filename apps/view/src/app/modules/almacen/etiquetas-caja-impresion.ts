import { diaMxDeInstante, type EtiquetaCaja, type EtiquetaCajaRecepcion } from '@megadulces/contracts';
import {
  CSS_ETIQUETA_CAJA, CSS_ETIQUETA_CAJA_RECEPCION, PAGINA_TSC_3X, cssEtiquetaCajaRecepcionSuelta, etiquetasCajaHtml,
  etiquetasCajaRecepcionHtml, etiquetasCajaRecepcionSueltasHtml,
} from '@megadulces/ui-web';
import { printIsolated } from '../../shared/util/print-isolated';
import { ROLLOS_AMARILLOS, paginaTscAmarilla } from './anden/etiqueta-ubicacion';
import { type RolloDeCaja, rolloDeCaja } from './shared/almacen-preferido';

/** `[PQ.199]` La hoja, el HTML y el CSS de la etiqueta de caja para el rollo de este equipo. */
export function hojaDeCaja(etiquetas: readonly EtiquetaCajaRecepcion[], rollo: RolloDeCaja = rolloDeCaja()): { page: string; html: string; css: string } {
  if (rollo === '3x') return { page: PAGINA_TSC_3X, html: etiquetasCajaRecepcionHtml(etiquetas), css: CSS_ETIQUETA_CAJA_RECEPCION };
  return { page: paginaTscAmarilla(rollo), html: etiquetasCajaRecepcionSueltasHtml(etiquetas), css: cssEtiquetaCajaRecepcionSuelta(ROLLOS_AMARILLOS[rollo]) };
}

/**
 * `[RE.ETQ.3.x]` Vía A de la etiqueta de caja: el navegador manda cada fila de 3 como una hoja de 100 × 48 mm al
 * controlador de Windows de la TSC TE200 (el mismo mecanismo de GP.4). Las etiquetas llegan YA calculadas por el
 * servidor (fecha D6 y datos congelados): aquí sólo se dibujan.
 */
export function imprimirEtiquetasCaja(etiquetas: readonly EtiquetaCaja[], onDone?: () => void): void {
  if (!etiquetas.length) {
    onDone?.();
    return;
  }
  printIsolated({
    html: etiquetasCajaHtml(etiquetas),
    page: PAGINA_TSC_3X,
    css: CSS_ETIQUETA_CAJA,
    bodyClass: 'etiquetas-caja-printing',
    fallbackClass: 'etiquetas-caja-fallback',
    onDone,
  });
}

/**
 * `[PQ.112.12]` La etiqueta horizontal de la caja con número, por el mismo camino (controlador de Windows de la TSC).
 * `[PQ.199]` En el rollo que este equipo dijo tener: filas de 3 en hojas de 100 × 48, o una por hoja en el amarillo.
 * Las etiquetas llegan armadas por el servidor.
 */
export function imprimirEtiquetasRecepcion(etiquetas: readonly EtiquetaCajaRecepcion[], onDone?: () => void): void {
  if (!etiquetas.length) {
    onDone?.();
    return;
  }
  const h = hojaDeCaja(etiquetas);
  printIsolated({
    html: h.html,
    page: h.page,
    css: h.css,
    bodyClass: 'etiquetas-caja-printing',
    fallbackClass: 'etiquetas-caja-fallback',
    onDone,
  });
}

/** La vista previa de una etiqueta horizontal, a tamaño real (una fila de la hoja). */
export function documentoVistaPreviaRecepcion(etiquetas: readonly EtiquetaCajaRecepcion[]): string {
  const h = hojaDeCaja(etiquetas);
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${h.css}html,body{margin:0;padding:0;overflow:hidden;background:white}</style></head><body>${h.html}</body></html>`;
}

/**
 * El documento de la vista previa (un `iframe` aislado, para que su CSS no toque la app). Sin margen ni
 * desplazamiento: la fila mide la hoja (100 × 48 mm) y el `iframe` también, así que con el margen de 8 px
 * que el navegador le pone al `body` la tercera etiqueta quedaba cortada detrás de una barra (visto en la
 * prueba en local del 2026-11-19).
 */
export function documentoVistaPrevia(etiquetas: readonly EtiquetaCaja[]): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${CSS_ETIQUETA_CAJA}html,body{margin:0;padding:0;overflow:hidden;background:white}</style></head><body>${etiquetasCajaHtml(etiquetas)}</body></html>`;
}

/**
 * Los consecutivos que escribió la persona para reimprimir. Liberal con la FORMA (Postel): `7`, `3-5`, `1, 4 - 6`,
 * `7 9`. Estricto con el SIGNIFICADO: un número fuera de 1..total o un rango al revés es error, no se adivina.
 * Devuelve la lista ordenada o el problema en texto.
 */
export function leerConsecutivos(texto: string, total: number): number[] | string {
  const limpio = (texto ?? '').replace(/[–—]/g, '-').replace(/\s*-\s*/g, '-').trim();
  if (!limpio) return 'Escribe qué etiquetas: por ejemplo 7, o 3-5.';
  const out = new Set<number>();
  for (const parte of limpio.split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(\d+)-(\d+)$/.exec(parte) ?? /^(\d+)$/.exec(parte);
    if (!m) return `No entendí «${parte}». Usa números y guiones: 7, o 3-5.`;
    const a = Number(m[1]);
    const b = m[2] != null ? Number(m[2]) : a;
    if (b < a) return `El rango ${a}-${b} va al revés.`;
    if (a < 1 || b > total) return `Las etiquetas de este renglón van de 1 a ${total}.`;
    for (let n = a; n <= b; n++) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}

/** Hoy y hace `dias - 1` días, en la Ciudad de México (`AAAA-MM-DD`). */
export function rangoMx(dias: number, ahora = new Date()): { date_from: string; date_to: string } {
  const hasta = diaMxDeInstante(ahora) as string;
  const [y, m, d] = hasta.split('-').map(Number);
  const desde = new Date(Date.UTC(y, m - 1, d - (dias - 1))).toISOString().slice(0, 10);
  return { date_from: desde, date_to: hasta };
}
