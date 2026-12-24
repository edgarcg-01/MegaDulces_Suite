import type { EscalasRD } from '../comercial.service';
import { isoLocalDate } from '../../../shared/util/date-presets.util';
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';

/**
 * El motivo de un error del servidor, en palabras de comisiones (regla 20 de la hoja). Delega en
 * `motivoHttp` salvo en los tres casos donde ése habla de la bodega: sin respuesta («el WiFi de la
 * bodega»), 403 («el permiso de inventario») y 404 («almacén o ubicación»). Lo cazó la revisión del
 * corte `[RD.C3.1]`: las cuatro pantallas de comisiones iban a decir eso.
 */
export function motivoComisiones(e: ErrorHttpLike | null | undefined, accion: string): string {
  const status = Number(e?.status ?? 0);
  if (!status) return `No hubo respuesta del servidor al ${accion}. Revisa la conexión y vuelve a intentar.`;
  if (status === 403) return `Tu usuario no tiene permiso para ${accion}. Pídelo a quien administra los accesos de Comisiones.`;
  if (status === 404) return `No se encontró lo necesario para ${accion}. Recarga la pantalla.`;
  return motivoHttp(e, accion);
}

/**
 * `[RD.C3.1]` El formato que comparten las pantallas de Comisiones RD (quincena, quién cobra, bonos
 * y tabulador). Vivía como métodos de `comercial-comisiones.component.ts`; al partirla por acto, una
 * sola copia aquí y no una por pantalla (ley 9).
 */

export const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** `[RD.103.2]` Un código vecinal de Kepler (`2V001`): obliga a decir con qué tabulador cobra. */
export const CODIGO_VECINAL = /^[0-9]V[0-9]/i;

/** La zona como se dice en todas las pantallas de comisiones: sin el estado, que es el mismo en todas. */
export const zonaCorta = (z: string | null | undefined): string => (z ?? '').replace(/, Michoacán$/i, '').trim() || 'sin zona';

export function money(n: number | string | null | undefined): string {
  if (n == null) return '—';
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n));
}

/**
 * `[RD.C3.1]` El orden de las tablas de comisiones. PrimeNG compara texto con `localeCompare` sin
 * `numeric`, así que la ruta 10 quedaba antes que la 2. Aquí: números como números, texto con
 * orden natural (`2V001` antes que `10`), y lo vacío siempre al final, sea cual sea la dirección.
 */
export function compararParaOrden(a: unknown, b: unknown): number {
  const vacioA = a == null || a === '';
  const vacioB = b == null || b === '';
  if (vacioA || vacioB) return vacioA === vacioB ? 0 : vacioA ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });
}

/** Para `(sortFunction)` de un `p-table` con `[customSort]="true"`: ordena `data` en su lugar. */
export function ordenarFilas(e: { data?: unknown[]; field?: string; order?: number }): void {
  const campo = e.field;
  if (!e.data || !campo) return;
  const dir = e.order === -1 ? -1 : 1;
  e.data.sort((x, y) => {
    const a = (x as Record<string, unknown>)[campo];
    const b = (y as Record<string, unknown>)[campo];
    const vacioA = a == null || a === '';
    const vacioB = b == null || b === '';
    if (vacioA || vacioB) return compararParaOrden(a, b);
    return dir * compararParaOrden(a, b);
  });
}

/** La suma de un campo de dinero, en centavos para que no arrastre el error de coma flotante. */
export function sumaEnCentavos<T>(filas: readonly T[], campo: (f: T) => number | string | null | undefined): number {
  let c = 0;
  for (const f of filas) c += Math.round(Number(campo(f) ?? 0) * 100);
  return c / 100;
}

export function pct(n: number | null | undefined): string {
  if (n == null) return '—';
  return String(Math.round(Number(n) * 1000) / 1000);
}

/**
 * ⚠️ Corta la cadena, NO construye un `Date`: un `date` de pg llega a medianoche UTC y en hora de
 * México eso es el día ANTERIOR (`[LC.16]`).
 */
export function dia(iso: string | null): string {
  if (!iso) return '—';
  const d = Number(iso.slice(8, 10));
  const m = MESES[Number(iso.slice(5, 7)) - 1] ?? '';
  return `${d} ${m}`;
}

/**
 * La parte del supervisor de RUTA DIRECTA en el tabulador vigente. ⛔ `[RD.103.5]` Filtra por
 * familia: con la versión vecinal en la lista, «la vigente» a secas podía ser la vecinal. Sin
 * `familia` (una API anterior) la versión es de Ruta Directa: es lo único que existía.
 */
export function pctSupervisorVigente(escalas: EscalasRD | null): number | null {
  const v = (escalas?.escalas ?? []).find((e) => (e.familia ?? 'ruta_directa') === 'ruta_directa' && e.vigente);
  return v ? Number(v.share_supervisor_pct) : null;
}

/**
 * Lo que entrega `p-datepicker` (Date) al texto `YYYY-MM-DD` que guarda el servidor, con el día LOCAL.
 * `toISOString()` lo pasaría a Greenwich y por la tarde guardaría el día siguiente. Vacío o a medio
 * teclear da `null`.
 */
export function aIso(v: unknown): string | null {
  return v instanceof Date && !Number.isNaN(v.getTime()) ? isoLocalDate(v) : null;
}
