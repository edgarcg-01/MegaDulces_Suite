/**
 * `[PGP.122.24]` — **Por qué no se pudo**, en las acciones de Finanzas sobre una solicitud de gasto (corregir el
 * proyecto; antes, las cancelaciones de `[PGP.122.23]`).
 *
 * `motivoHttp` es de bodega: a TODO 403 le pone «el permiso de inventario (asignar layout o recibir)», que aquí es falso
 * y además tapa la regla que explicó el servidor («no la puedes autorizar tú»). Hallado al probar DS76 (2026-12-08). El
 * 403 del candado de permisos (`roles.guard`) no explica nada útil y se dice en llano; el de la regla, se dice tal cual.
 * Lo demás, `motivoHttp`.
 *
 * ⚠️ Deuda con nombre (ADR-056): `cancelacion-solicitud.ayudas.ts` (`[PGP.122.23]`, PR #727) trae la misma función.
 * Vive aquí para que «Corregir proyecto» no dependa de ese PR; cuando entren los dos, aquélla re-exporta ésta.
 */
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';

export function motivoDeFalla(e: unknown, accion: string): string {
  const x = e as ErrorHttpLike | null | undefined;
  if (Number(x?.status) === 403) {
    const err = x?.error;
    const m = typeof err === 'string' ? (err.trim().startsWith('<') ? '' : err.trim())
      : String((Array.isArray(err?.message) ? err?.message.join(' · ') : err?.message) ?? '').trim();
    if (m && !/permisos dinámicos/i.test(m)) return m.slice(0, 300);
    return `Tu usuario no tiene permiso para ${accion}. Pídeselo a un administrador.`;
  }
  return motivoHttp(x, accion);
}
