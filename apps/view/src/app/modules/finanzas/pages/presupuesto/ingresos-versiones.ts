import type { IncomeForecastDraft, IncomeUploadDay } from '@megadulces/contracts';

/** `[PU.22]` Lo que calculan las piezas de «subir el estimado», puro y probado aparte. */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** `2027-01-04` → «4-ene-2027». */
export const fechaCorta = (f: string) => `${Number(f.slice(8, 10))}-${MESES[Number(f.slice(5, 7)) - 1].slice(0, 3)}-${f.slice(0, 4)}`;
export const masDias = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const diaSemana = (f: string) => DIAS[new Date(`${f}T12:00:00Z`).getUTCDay()];

/** Un renglón de la revisión: un mes, o un día de ese mes. `total` y `tope` ya sumados para poder ordenar por ellos. */
export interface RenglonRevision { clave: string; etiqueta: string; bancos: number; caja: number; total: number; tope: number; inhabil: boolean }

const centavos = (x: number) => Math.round(x * 100);
/** La suma se hace en centavos: con pesos sueltos, 120 días dejan colas de flotante. */
export function suma(filas: RenglonRevision[]): Pick<RenglonRevision, 'bancos' | 'caja' | 'total' | 'tope'> {
  const s = (k: 'bancos' | 'caja' | 'total' | 'tope') => filas.reduce((t, f) => t + centavos(f[k]), 0) / 100;
  return { bancos: s('bancos'), caja: s('caja'), total: s('total'), tope: s('tope') };
}

const renglon = (d: IncomeUploadDay): RenglonRevision => ({
  clave: d.fecha, etiqueta: `${diaSemana(d.fecha)} ${Number(d.fecha.slice(8))}`, bancos: d.estimado.bancos, caja: d.estimado.caja_general,
  total: (centavos(d.estimado.bancos) + centavos(d.estimado.caja_general)) / 100,
  tope: (centavos(d.tope.bancos) + centavos(d.tope.caja_general)) / 100,
  inhabil: d.inhabil,
});

export function porMes(b: Pick<IncomeForecastDraft, 'dias'>): RenglonRevision[] {
  return [...new Set(b.dias.map((d) => d.fecha.slice(0, 7)))].map((mes) => ({
    clave: mes, etiqueta: `${MESES[Number(mes.slice(5)) - 1]} ${mes.slice(0, 4)}`, inhabil: false, ...suma(diasDelMes(b, mes)),
  }));
}
/** «Del 1-nov-2026 al 31-ene-2027 y del 1-mar-2027 al 30-abr-2027»: el archivo puede caer en medio de lo que se conserva. */
export function tramosEnTexto(tramos: { desde: string; hasta: string }[]): string {
  const t = tramos.map((x) => (x.desde === x.hasta ? `el ${fechaCorta(x.desde)}` : `del ${fechaCorta(x.desde)} al ${fechaCorta(x.hasta)}`)).join(' y ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export function diasDelMes(b: Pick<IncomeForecastDraft, 'dias'>, mes: string): RenglonRevision[] {
  return b.dias.filter((d) => d.fecha.startsWith(mes)).map(renglon);
}

/**
 * El periodo que propone la plantilla: desde el día siguiente al que cubre la vigente (nunca antes de hoy) hasta completar
 * cuatro meses. Sin vigente, desde hoy.
 */
export function periodoDeLaPlantilla(hastaVigente: string | null, hoy: string): { desde: string; hasta: string } {
  const sig = hastaVigente ? masDias(hastaVigente, 1) : hoy;
  const desde = sig > hoy ? sig : hoy;
  // El último día del cuarto mes = el día antes del 1.º del quinto.
  const hasta = new Date(Date.UTC(Number(desde.slice(0, 4)), Number(desde.slice(5, 7)) + 3, 0)).toISOString().slice(0, 10);
  return { desde, hasta };
}

/** Todos los días del periodo, con «Sí» en los que el banco no abre. */
export function diasDeLaPlantilla(desde: string, hasta: string, inhabiles: string[]): { fecha: string; dia: string; inhabil: string }[] {
  const out: { fecha: string; dia: string; inhabil: string }[] = [];
  for (let f = desde; f <= hasta; f = masDias(f, 1)) out.push({ fecha: f, dia: diaSemana(f), inhabil: inhabiles.includes(f) ? 'Sí' : '' });
  return out;
}
