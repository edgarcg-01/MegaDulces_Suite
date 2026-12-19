import type { EscalasRD } from '../comercial.service';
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

export function money(n: number | string | null | undefined): string {
  if (n == null) return '—';
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(Number(n));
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
