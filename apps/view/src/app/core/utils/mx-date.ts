/**
 * Helpers de fecha en zona horaria de México (espejo del util del backend).
 *
 * Toda fecha de "día calendario" (YYYY-MM-DD) que se mande/reciba debe
 * representar el día del NEGOCIO en MX, no UTC. `new Date('2026-05-25')`
 * y `new Date().toISOString().split('T')[0]` ambos producen UTC, así que
 * en pantallas en MX vespertinas el día cambia uno hacia adelante y se
 * rompen filtros, charts y agregaciones diarias.
 */

export const MX_TZ = 'America/Mexico_City';

/**
 * [ICR.13+13.TZ] **La hora del negocio, no la del navegador.**
 *
 * Medido el 2026-12-14: `formatDate(v, 'HH:mm', 'en-US', 'America/Mexico_City')` de Angular
 * **ignora el nombre de zona IANA** y usa la zona del sistema. Con el reloj en México da 12:30 y
 * con el reloj en UTC da 18:30, con el mismo dato y el mismo codigo. Angular solo entiende un
 * desfase (`-0600`) o `UTC`; un nombre IANA cae en silencio a la hora local.
 *
 * `Intl.DateTimeFormat` si respeta el nombre IANA, y es el que usa el resto de este archivo. Por
 * eso la hora se formatea aca y no con el pipe `date` de Angular.
 *
 * ⛔ Un acta dice quien autorizo que **y a que hora**: pintarla en la zona del navegador es una
 * cifra que miente a quien abra la suite desde otra zona (ley 2, y ley 12 de [ADR-134]).
 */
function partesMx(valor: Date | string | null | undefined): Intl.DateTimeFormatPart[] | null {
  if (valor == null || valor === '') return null;
  const d = valor instanceof Date ? valor : new Date(valor);
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: MX_TZ,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
}

const de = (p: Intl.DateTimeFormatPart[], t: string) => p.find((x) => x.type === t)?.value ?? '';

/**
 * La hora en punto de México, `HH:mm`. Cadena vacia si no hay fecha o no se puede leer: nunca
 * una hora inventada.
 */
export function horaMx(valor: Date | string | null | undefined): string {
  const p = partesMx(valor);
  if (!p) return '';
  // Intl puede devolver '24' por la medianoche con hour12:false; se normaliza a '00'.
  const h = de(p, 'hour') === '24' ? '00' : de(p, 'hour');
  return h + ':' + de(p, 'minute');
}

/** La fecha y la hora de México, `dd/MM/yyyy HH:mm`. Cadena vacia si no se puede leer. */
export function fechaHoraMx(valor: Date | string | null | undefined): string {
  const p = partesMx(valor);
  if (!p) return '';
  return de(p, 'day') + '/' + de(p, 'month') + '/' + de(p, 'year') + ' ' + horaMx(valor);
}

/**
 * El dia, el mes abreviado, el anio y la hora de Mexico: `8 dic 2026, 12:30`.
 * Es el mismo texto que pintaba `| date: 'd MMM y, HH:mm'` con el locale `es-MX` de la app
 * (`app.config.ts` registra `localeEsMx` y provee `LOCALE_ID: 'es-MX'`), sin el punto que
 * `Intl` le pone al mes. Cadena vacia si no se puede leer.
 */
export function diaMesHoraMx(valor: Date | string | null | undefined): string {
  if (valor == null || valor === '') return '';
  const d = valor instanceof Date ? valor : new Date(valor);
  if (isNaN(d.getTime())) return '';
  const p = new Intl.DateTimeFormat('es-MX', {
    timeZone: MX_TZ,
    day: 'numeric', month: 'short', year: 'numeric',
  }).formatToParts(d);
  // `es-MX` escribe los meses cortos con punto ("8 dic. 2026"); Angular no lo ponia.
  const mes = de(p, 'month').replace(/\.$/, '');
  return de(p, 'day') + ' ' + mes + ' ' + de(p, 'year') + ', ' + horaMx(d);
}

/** "Hoy" en MX como `YYYY-MM-DD`. */
export function todayMx(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: MX_TZ });
}

/**
 * Devuelve `YYYY-MM-DD` correspondiente al día en MX para la fecha dada.
 * Acepta `Date`, string (ISO o `YYYY-MM-DD`), null/undefined → `''`.
 */
export function toMxDateKey(value: Date | string | null | undefined): string {
  if (value == null) return '';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return '';
    return value.toLocaleDateString('en-CA', { timeZone: MX_TZ });
  }
  return String(value).split('T')[0];
}

/**
 * `[GX.106]` El día de México (`YYYY-MM-DD`) de lo que manda el servidor: un día ya dado
 * (`2026-11-05`) se queda igual; una marca de tiempo (`2026-11-06T02:30:00.000Z`) se lleva a la
 * hora de México antes de tomar el día.
 *
 * ⚠️ Cortar en la `T` (lo que hacen `parseLocalDate` y `toMxDateKey` con un string) toma el día de
 * Greenwich: un vale mandado a las 8:30 p. m. del 5 llega como `…06T02:30Z` y se leería del 6.
 * Vacío o ilegible ⇒ `''`.
 */
export function diaMxDe(valor: string | null | undefined): string {
  if (!valor) return '';
  const s = String(valor);
  if (!s.includes('T')) return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : toMxDateKey(d);
}

/**
 * Parsea un string `YYYY-MM-DD` como fecha LOCAL (midnight en la TZ del
 * browser, no UTC). Útil para extraer día de semana / día del mes sin que
 * el TZ corra al día anterior.
 *
 * `new Date('2026-05-25')` (parser nativo) → UTC midnight → en MX cae al
 * 24 de mayo 18:00 local. Esta función devuelve `new Date(2026, 4, 25)`.
 */
export function parseLocalDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const parts = String(iso).split('T')[0].split('-');
  if (parts.length < 3) return null;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}
