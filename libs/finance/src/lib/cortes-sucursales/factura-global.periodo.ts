/**
 * `[CSU.GL.6.1]` **El periodo de una factura global**: el día, o la semana de lunes a domingo cortada al fin de mes (D15). Puro y sin
 * dependencias, para que lo carguen igual el armador, la regla de la pestaña y el control (`csugl1`). `[CSU.GL.6.3]` Vivía en
 * `factura-global-docnew.armador.ts`, que lo sigue exportando.
 */

/** Cada cuánto se timbra la global de una sucursal. */
export type Periodicidad = 'diaria' | 'semanal';

/** Los días de venta que cubre una global, ambos incluidos, `AAAA-MM-DD`. Nunca cruza de un mes a otro. */
export interface PeriodoGlobal {
  desde: string;
  hasta: string;
  periodicidad: Periodicidad;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const masDias = (dia: string, n: number): string => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * El pedazo de semana que contiene ese día: de lunes a domingo, cortado al fin de mes (D15). La semana del 29 de marzo al 4 de abril
 * de 2027 son dos: del 29 al 31 y del 1 al 4. Un pedazo de un solo día sigue siendo semanal.
 */
export function periodoSemanal(dia: string): PeriodoGlobal {
  if (!FECHA.test(dia)) throw new Error(`fecha inválida «${dia}»`);
  const semana = (new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
  const lunes = masDias(dia, -semana);
  const domingo = masDias(lunes, 6);
  const primero = `${dia.slice(0, 7)}-01`;
  const ultimo = masDias(`${masDias(primero, 31).slice(0, 7)}-01`, -1);
  return { desde: lunes > primero ? lunes : primero, hasta: domingo < ultimo ? domingo : ultimo, periodicidad: 'semanal' };
}
