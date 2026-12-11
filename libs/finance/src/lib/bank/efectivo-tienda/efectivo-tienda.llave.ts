import type { CanalEfectivoDto, LlaveEfectivoDto } from '@megadulces/contracts';

/**
 * `[CB.132.1]` — **La llave del efectivo de tienda: leerla de un renglón del banco.** Puro, sin base.
 *
 * DEF1 (a), firmada por Edgar el 2026-12-10: la tienda deposita el efectivo de su venta con la referencia de seis dígitos
 * `SSMMDD` —clave de sucursal, mes y día **de la venta**—. Anexo CB-EF §5 y §7.
 *
 * ⛔ **Por qué es tan estricto.** Los renglones del banco ya traen números de seis dígitos que no son llave (la referencia
 * del propio banco en Banorte, folios de Practicaja). La llave vale sólo si los seis dígitos van solos (sin otro dígito
 * pegado), la sucursal existe, la fecha existe y cae de 0 a `VENTANA_LLAVE_DIAS` días antes del depósito. Control negativo
 * medido el 2026-12-10: en los 2,198 renglones de depósito en efectivo del 1-oct al 10-dic, **cero** dan una llave por
 * casualidad. Si un renglón trae dos llaves distintas, no se elige ninguna.
 */

/**
 * D2, firmada por Edgar el 2026-12-10: el día de venta va de 0 a 7 días antes del depósito. Medido en noviembre: el
 * depósito llega de 1 a 4 días después de la venta.
 */
export const VENTANA_LLAVE_DIAS = 7;

const SEIS_DIGITOS = /(?<!\d)(\d{6})(?!\d)/g;

const diasEntre = (a: string, b: string): number =>
  Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

/** El día de venta de `MMDD` respecto a la fecha del depósito: su mismo año, o el anterior si cae después (dic → ene). */
function diaDeVenta(mm: number, dd: number, fechaDeposito: string): string | null {
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const anio = Number(fechaDeposito.slice(0, 4));
  const md = `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  for (const y of [anio, anio - 1]) {
    const dia = `${y}-${md}`;
    const real = new Date(`${dia}T12:00:00Z`);
    if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== dia) return null; // 31 de noviembre, 29 de febrero
    if (diasEntre(fechaDeposito, dia) >= 0) return dia;
  }
  return null;
}

/**
 * La llave de un renglón. `textos` = el concepto y la referencia del renglón (la descarga pone lo tecleado en uno u otro,
 * según el banco). `sucursales` = las claves que existen. `null` si no hay una sola llave válida.
 */
export function leerLlave(textos: readonly (string | null | undefined)[], fechaDeposito: string, sucursales: ReadonlySet<string>): LlaveEfectivoDto | null {
  const halladas = new Map<string, LlaveEfectivoDto>();
  for (const texto of textos) {
    for (const m of String(texto ?? '').matchAll(SEIS_DIGITOS)) {
      const seis = m[1];
      const sucursal = seis.slice(0, 2);
      if (!sucursales.has(sucursal)) continue;
      const dia = diaDeVenta(Number(seis.slice(2, 4)), Number(seis.slice(4, 6)), fechaDeposito);
      if (!dia) continue;
      const atras = diasEntre(fechaDeposito, dia);
      if (atras < 0 || atras > VENTANA_LLAVE_DIAS) continue;
      halladas.set(`${sucursal}|${dia}`, { sucursal, dia_venta: dia, texto: seis });
    }
  }
  return halladas.size === 1 ? [...halladas.values()][0] : null;
}

/** ¿El renglón es un depósito en efectivo? Por su concepto; el sobrante y la devolución no son la venta de una tienda. */
export function esDepositoDeEfectivo(concepto: string | null | undefined): boolean {
  const u = String(concepto ?? '').toUpperCase();
  return /EFECTIVO|EFVO|PRACTIC/.test(u) && !/SOBRANTE|\bDEV[.\s]/.test(u);
}

/** Por dónde entró el efectivo: Practicaja, cajero o ventanilla. */
export function canalDelDeposito(concepto: string | null | undefined): CanalEfectivoDto {
  const u = String(concepto ?? '').toUpperCase();
  if (/PRACTIC/.test(u)) return 'practicaja';
  if (/\bATM\b|CAJERO/.test(u)) return 'cajero';
  return 'ventanilla';
}
