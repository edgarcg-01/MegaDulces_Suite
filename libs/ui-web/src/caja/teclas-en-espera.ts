/**
 * [PDV.SEG] S18 — Las teclas que llegan mientras la caja guarda en su libro ESPERAN su turno, en orden; no se tiran.
 *
 * Medido con la batería e2e (2026-12-18, `02-quitar-y-cancelar`): tres «−» sin pausa bajaban una sola pieza y dejaban
 * «--» en la línea de comandos; F8 justo después de cobrar, F3 justo después de F12 y F9 justo cuando el sensor veía
 * abrirse la gaveta se descartaban sin aviso. La guarda de `ocupado` existe por el doble F12 (cobraba dos veces), así
 * que la espera NO repite una acción: un Enter o una tecla F igual a la última que se atendió, apretada antes de un
 * segundo y sin nada en medio, es el doble golpe de siempre y se descarta.
 */

/** Una tecla guardada para después, con la hora en que se apretó (la caja mide con ella si fue el lector). */
export interface TeclaEnEspera {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** `performance.now()` al apretarla. */
  t: number;
}

/** La última acción que la caja atendió (Enter o una tecla F). */
export interface UltimaAccion {
  key: string;
  t: number;
}

/** Cuántas teclas esperan como máximo: más que eso ya no es una ráfaga, es una caja trabada. */
export const TOPE_TECLAS_EN_ESPERA = 100;

/** Un Enter o una tecla F igual a la anterior, antes de este tiempo, es un doble golpe. */
export const DOBLE_GOLPE_MS = 1_000;

const NOMBRADAS = new Set(['Enter', 'Escape', 'Delete', 'Backspace', 'ArrowUp', 'ArrowDown']);

/** Una tecla F o Enter: las que disparan algo y no se deben repetir por un doble golpe. */
export function esAccion(key: string): boolean {
  return key === 'Enter' || /^F\d+$/.test(key);
}

/**
 * ¿La caja la atiende? Las letras, números y signos que se teclean, las teclas F y las que mueven o borran en el ticket.
 * Las modificadoras solas, Tab y las flechas de lado no: no hacen nada en la caja y el navegador las maneja.
 */
export function seEncola(e: Pick<TeclaEnEspera, 'key' | 'ctrlKey' | 'altKey'>): boolean {
  if (e.key === 'Delete') return true; // Ctrl+Supr cancela el ticket.
  if (e.ctrlKey || e.altKey) return false;
  return e.key.length === 1 || NOMBRADAS.has(e.key) || /^F\d+$/.test(e.key);
}

/**
 * La acción contra la que se compara la siguiente tecla para saber si es un doble golpe. Teclear algo en medio la borra: el
 * Enter de un código no repite el Enter que cobró. Al contar piezas tampoco hay: Enter vacío es «cero de ésta», y dos
 * seguidos son dos denominaciones.
 */
export function ultimaAccionTras(key: string, t: number, contandoPiezas: boolean): UltimaAccion | null {
  return !esAccion(key) || (key === 'Enter' && contandoPiezas) ? null : { key, t };
}

/**
 * Quita del principio de la cola el doble golpe: las repeticiones de la última acción atendida, apretadas antes de
 * `DOBLE_GOLPE_MS` desde ella. Se detiene en la primera tecla distinta: lo que viene después es otra intención.
 */
export function sinDobleGolpe(cola: readonly TeclaEnEspera[], ultima: UltimaAccion | null): TeclaEnEspera[] {
  if (!ultima || !esAccion(ultima.key)) return [...cola];
  let i = 0;
  while (i < cola.length && cola[i].key === ultima.key && cola[i].t - ultima.t < DOBLE_GOLPE_MS) i++;
  return cola.slice(i);
}

/** Lo que una tecla que la caja no tomó le hace a la línea de comandos: escribe su carácter o borra el último. */
export function textoTrasTecla(texto: string, e: Pick<TeclaEnEspera, 'key' | 'ctrlKey' | 'altKey'>): string | null {
  if (e.ctrlKey || e.altKey) return null;
  if (e.key === 'Backspace') return texto.slice(0, -1);
  if (e.key.length === 1) return texto + e.key;
  return null;
}
