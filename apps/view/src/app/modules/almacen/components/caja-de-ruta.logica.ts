/** `[MCP.71]` — La lógica pura de «Caja de la ruta» en Revisión de pedidos (anexo TK de MCP, §19). */
import type { PresaleRegisterOpenResponse, PresaleRegisterStatus } from '@megadulces/contracts';
import { motivoHttp, type ErrorHttpLike } from '../shared/http-motivo';

export interface CapturaApertura { cajera: string | null; turno: string; aviso: string; maximo: string }

/** 50000 → «50,000», que `pesosDeTexto` vuelve a leer igual. */
const conComas = (n: number | null | undefined): string =>
  n == null ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2 });

/** Lo que se propone, listo para editar. */
export function capturaDe(s: PresaleRegisterStatus): CapturaApertura {
  const p = s.proposal;
  return { cajera: p?.cashier_code ?? null, turno: p?.shift ?? '', aviso: conComas(p?.cash_warn), maximo: conComas(p?.cash_max) };
}

/**
 * Pesos tecleados: «50,000», «$50000» y «50000.50» se entienden. «50,00» no se adivina (¿cincuenta o cinco mil?): null.
 */
export function pesosDeTexto(texto: string | null | undefined): number | null {
  const s = String(texto ?? '').replace(/[$\s]/g, '');
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(s)) return null;
  return Number(s.replace(/,/g, ''));
}

/** Qué falta para poder abrir, en la voz de la pantalla. null = completo. */
export function faltaEnCaptura(c: CapturaApertura): string | null {
  if (!c.cajera) return 'Elige a la cajera que va a cobrar.';
  if (!c.turno) return 'Hoy ya hubo un turno en esta caja: elige cuál abres.';
  const aviso = pesosDeTexto(c.aviso);
  const maximo = pesosDeTexto(c.maximo);
  if (aviso == null || maximo == null) return 'Escribe los dos límites en pesos, como 50,000.';
  if (aviso > maximo) return 'El aviso de retiro no puede ser mayor que el máximo en caja.';
  return null;
}

export interface ResultadoApertura { tono: 'ok' | 'mal' | 'duda' | 'nota'; titulo: string; motivos: string[] }

export function resultadoDeAbrir(r: PresaleRegisterOpenResponse): ResultadoApertura {
  if (r.status === 'abierta') return { tono: 'ok', titulo: `Caja ${r.register} abierta: apertura ${r.opening}`, motivos: [] };
  if (r.status === 'ya_estaba') return { tono: 'ok', titulo: `La caja ${r.register} ya estaba abierta: apertura ${r.opening}`, motivos: ['Revisa abajo a nombre de quién quedó.'] };
  if (r.status === 'en_duda') return { tono: 'duda', titulo: 'No se sabe si la caja quedó abierta', motivos: r.reasons };
  return { tono: 'mal', titulo: 'La caja no se abrió', motivos: 'reasons' in r ? r.reasons : [] };
}

/** El 403 de `motivoHttp` habla del permiso de inventario: aquí es otro. */
const motivo = (e: unknown, accion: string): string => {
  const err = e as ErrorHttpLike | null;
  return err?.status === 403 ? `Tu usuario no tiene permiso para ${accion} en esta sucursal. Pídelo a un administrador.` : motivoHttp(err, accion);
};

/** Sin respuesta al abrir no se afirma que no pasó: puede que Kepler sí la haya guardado. */
export function errorDeAbrir(e: unknown): ResultadoApertura {
  const status = Number((e as ErrorHttpLike | null)?.status ?? 0);
  // Estos tres se deciden antes de escribir nada.
  if ([400, 401, 403].includes(status)) return { tono: 'mal', titulo: 'La caja no se abrió', motivos: [motivo(e, 'abrir la caja')] };
  return {
    tono: 'duda', titulo: 'No se sabe si la caja quedó abierta',
    motivos: ['No hubo una respuesta clara del servidor. Vuelve a preguntar y no la abras en Kepler todavía.'],
  };
}

/** Preguntar no escribe: aquí sí se puede decir que no pasó nada. */
export const errorDeEstado = (e: unknown): string => motivo(e, 'preguntar por la caja');
