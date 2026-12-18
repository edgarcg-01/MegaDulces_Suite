import type { FacturaAPagar } from './pago-kepler.armador';

/**
 * `[PGP.264]` R4 — **Se escribe en Kepler sólo lo que cada factura todavía debe** (Edgar, 2026-12-18: «sí, hasta el
 * saldo»). Un pago ya hecho por el banco no se escribía nunca si en Kepler alguna de sus facturas debía menos de lo que
 * el pago le aplica: porque Tesorería ya capturó una parte del mismo SPEI (otro `X-D-26`), o porque una nota de crédito
 * bajó el saldo y el banco pagó la factura entera. El escritor lo rechazaba en cada pasada y la factura que sí seguía
 * debiendo quedaba abierta en Kepler, aunque Contabilidad ya la tenía pagada.
 *
 * La regla: cada factura recibe lo que el pago le aplica, **sin pasar de su saldo de hoy**; la que ya no debe nada sale
 * del documento. Lo que queda sin aplicar es la diferencia, y va a la bitácora del pago (no se inventa un documento).
 *
 * ⛔ **El candado contra el doble pago:** lo que Kepler ya tiene de este pago (los `X-D-25`/`X-D-26` con dinero que
 * tocaron sus facturas desde que se programó) más lo que se escribiría no puede pasar del importe del pago. Caso que
 * lo exige, medido el 2026-12-18: Tesorería capturó un SPEI completo con un cheque por el mismo importe, pero aplicó
 * una parte a otra factura; la factura del pago seguía «debiendo» y escribirla otra vez habría pagado dos veces.
 * Pura.
 */
export const TOLERANCIA_HASTA_EL_SALDO = 1;
const CENTAVO = 0.01;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface DocumentoYaEnKepler { folio: string; importe: number }

export type RecorteHastaElSaldo =
  | { ok: true; facturas: FacturaAPagar[]; importe: number; recortado: number; ya_en_kepler: number; diferencia: number; nota: string }
  /** `motivo: null` = no queda nada que escribir (todas sus facturas ya están saldadas en Kepler). */
  | { ok: false; motivo: string | null };

/** ¿Hace falta recortar? Sólo si alguna factura debe menos de lo que el pago le aplica, o si Kepler ya tiene parte. */
export function pideRecorte(facturas: Pick<FacturaAPagar, 'saldo' | 'aplicado'>[], yaEnKepler: DocumentoYaEnKepler[]): boolean {
  return yaEnKepler.length > 0 || facturas.some((f) => f.aplicado > f.saldo + CENTAVO);
}

export function hastaElSaldo(facturas: FacturaAPagar[], importePago: number, yaEnKepler: DocumentoYaEnKepler[]): RecorteHastaElSaldo {
  const quedan = facturas
    .filter((f) => f.saldo > CENTAVO && f.aplicado > CENTAVO)
    .map((f) => ({ ...f, aplicado: r2(Math.min(f.aplicado, f.saldo)) }));
  if (!quedan.length) return { ok: false, motivo: null };
  const importe = r2(quedan.reduce((s, f) => s + f.aplicado, 0));
  const enKepler = r2(yaEnKepler.reduce((s, d) => s + d.importe, 0));
  const folios = yaEnKepler.map((d) => d.folio).join(', ');
  if (enKepler + importe > importePago + TOLERANCIA_HASTA_EL_SALDO) {
    return {
      ok: false,
      motivo: `Kepler ya tiene ${enKepler.toFixed(2)} de este pago (${folios}) y faltaría escribir ${importe.toFixed(2)}: sumado pasa del pago (${importePago.toFixed(2)}). `
        + 'Revisa en Kepler a qué facturas se aplicó lo capturado; no se escribe para no pagar dos veces',
    };
  }
  const recortado = r2(facturas.reduce((s, f) => s + f.aplicado, 0) - importe);
  const diferencia = r2(Math.max(0, importePago - enKepler - importe));
  const partes = [`Se escribe ${importe.toFixed(2)}: lo que sus facturas todavía deben en Kepler`];
  if (enKepler > 0) partes.push(`${enKepler.toFixed(2)} ya estaba en Kepler (${folios})`);
  if (diferencia > CENTAVO) partes.push(`${diferencia.toFixed(2)} del pago queda sin aplicar en Kepler (el banco pagó más de lo que Kepler debe: una nota o un descuento)`);
  return { ok: true, facturas: quedan, importe, recortado, ya_en_kepler: enKepler, diferencia, nota: partes.join('; ') };
}
