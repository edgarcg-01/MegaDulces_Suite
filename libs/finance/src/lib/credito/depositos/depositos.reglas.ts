/**
 * `[CAU.8.3]` Las reglas de «Depósitos», en un solo lugar. Las firmó Edgar el 2026-12-21 (FASE_CAU §8.7, D21 y D22) o salen
 * de una medición escrita al lado. ⬜ Ley 5: todavía no son un dato con dueño en la base; si una cambia, cambia aquí y en la
 * ficha, y la pantalla las recibe en la respuesta (no las repite).
 */

/** D22: el rango por omisión son los últimos 60 días. */
export const VENTANA_DIAS = 60;

/** D22: lo que no está en el banco y tiene más de 30 días va arriba siempre, aunque quede fuera del rango. */
export const DIAS_VIEJO = 30;

/**
 * D21 (el «tercer día hábil»): una cuenta cuyo libro en Bancos lleva MÁS de 3 días hábiles sin movimientos sale en el aviso de
 * cuentas sin descarga. Medido el 2026-12-20: las cuentas al día llegan con 1 a 3 días hábiles de atraso; la BB 3660, con su
 * último movimiento el 31 de agosto.
 */
export const DIAS_HABILES_SIN_DESCARGA = 3;

/**
 * Desde qué día Bancos concilia los cobros de crédito (U-A-7). Antes no se puede decir si un cobro llegó, y la pantalla no lo
 * mira. Medido en prod el 2026-12-21 (cobros ligados / cobros del mes): enero a mayo 0 %, julio 2 % (4 de 186), agosto 96 %
 * (274 de 284), y de 82 % a 95 % de septiembre a diciembre.
 */
export const CONCILIACION_DE_COBROS_DESDE = '2026-08-01';

/**
 * El prefiltro de llaves lee `kdm1` por la fecha del DOCUMENTO (con índice) y la vista decide por la fecha del PAGO. Medido el
 * 2026-12-21 en 3,364 cobros: la fecha del documento menos la del pago va de −1 a 110 días. Con 7 días de margen el prefiltro
 * nunca deja fuera un cobro del rango.
 */
export const MARGEN_FECHA_DOCUMENTO = 7;

/**
 * `[CAU.8.3]` Cuántos días antes o después de la fecha del pago se busca un depósito sin ligar del mismo importe para llamarlo
 * «posible». Medido en prod el 2026-12-21: de 93 cobros que Bancos no ligó, 43 tenían a 10 días o menos un depósito del mismo
 * importe que Bancos tampoco ligó a nada (13 en otra cuenta). Es un posible, no una prueba: el importe solo no identifica.
 */
export const DIAS_POSIBLE = 10;
