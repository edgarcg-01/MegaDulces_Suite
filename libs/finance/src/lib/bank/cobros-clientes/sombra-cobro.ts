/**
 * `[CAU.1.5]` — **La sombra: la propuesta contra lo que la persona tecleó en Kepler.** Puro, sin base.
 *
 * Dos piezas, las mismas de la sombra retroactiva medida el 2026-12-12 (9 de 9 coincidieron):
 * - `saldoAlDia`: el saldo que tenía la factura cuando llegó el depósito. La cartera trae el saldo de HOY; si la persona
 *   ya cobró, la factura está en cero y la propuesta nunca la encontraría. Se le suma lo aplicado desde 3 días antes
 *   del depósito (la persona a veces aplica con la fecha del día anterior).
 * - `testigoDeKepler`: qué cobro de Kepler corresponde a la propuesta, dentro de ±5 días del depósito y por importe exacto.
 */

/** Un cobro U-A-7 de Kepler, como lo lee la consulta. */
export interface CobroKepler {
  sucursal: string;
  folio: string;
  cliente: string;
  total: number;
  fecha_pago: string;
  forma_pago: string | null;
  facturas: readonly string[];
}

export type TestigoKepler = 'coincide' | 'otra_factura' | 'otro_cliente' | 'otra_forma_de_pago' | 'sin_cobro';

/** Una aplicación de la factura (`aplicaciones` de la cartera). */
export interface AplicacionFactura {
  fecha?: string | null;
  monto?: number | string | null;
}

const CENTAVO = 0.005;
const DIAS_ANTES_DE_APLICAR = 3;
const DIAS_DE_TESTIGO = 5;

const sumarDias = (dia: string, n: number): string => {
  const x = new Date(`${dia}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const redondear = (n: number): number => Math.round(n * 100) / 100;

/**
 * El saldo de la factura el día del depósito: el de hoy más lo aplicado desde 3 días antes. Una factura emitida después
 * del depósito no existía: `null`.
 */
export function saldoAlDia(
  factura: { fecha: string; saldo: number; aplicaciones?: readonly AplicacionFactura[] | null },
  diaDeposito: string,
): number | null {
  if (factura.fecha > diaDeposito) return null;
  const corte = sumarDias(diaDeposito, -DIAS_ANTES_DE_APLICAR);
  const despues = (factura.aplicaciones ?? [])
    .filter((a) => typeof a.fecha === 'string' && a.fecha.slice(0, 10) >= corte)
    .reduce((t, a) => t + (Number(a.monto) || 0), 0);
  return redondear(Number(factura.saldo) + despues);
}

/**
 * El cobro de Kepler que atestigua una propuesta. Primero el de ese cliente con esa factura (`coincide`); si no, el de
 * ese cliente con otra (`otra_factura`); si no, uno de ese importe a otro cliente (`otro_cliente`); si no, `sin_cobro`.
 * Un cobro ya usado como testigo de otra propuesta no se reusa: dos depósitos iguales no se atestiguan con un solo cobro.
 * `[CAU.1.5]` Si cliente y factura coinciden pero Kepler dice otra forma de pago, es `otra_forma_de_pago`: el
 * complemento declara la forma, y una distinta no coincide. Sin forma en alguno de los dos lados no se compara.
 */
export function testigoDeKepler(
  propuesta: { sucursal: string; cliente: string; factura: string; importe: number; dia: string; forma_pago?: string | null },
  cobros: readonly CobroKepler[],
  usados: Set<string> = new Set(),
): { testigo: TestigoKepler; cobro: CobroKepler | null } {
  const desde = sumarDias(propuesta.dia, -DIAS_DE_TESTIGO);
  const hasta = sumarDias(propuesta.dia, DIAS_DE_TESTIGO);
  const llave = (k: CobroKepler) => `${k.sucursal}|${k.folio}`;
  const cerca = cobros.filter((k) => !usados.has(llave(k)) && Math.abs(k.total - propuesta.importe) <= CENTAVO
    && k.fecha_pago.slice(0, 10) >= desde && k.fecha_pago.slice(0, 10) <= hasta);
  const suyos = cerca.filter((k) => k.sucursal === propuesta.sucursal && k.cliente === propuesta.cliente);
  const elegir = (testigo: TestigoKepler, cobro: CobroKepler) => { usados.add(llave(cobro)); return { testigo, cobro }; };
  const bueno = suyos.find((k) => k.facturas.includes(propuesta.factura));
  if (bueno) {
    const suya = (bueno.forma_pago ?? '').trim();
    const otra = !!propuesta.forma_pago && !!suya && suya !== propuesta.forma_pago;
    return elegir(otra ? 'otra_forma_de_pago' : 'coincide', bueno);
  }
  if (suyos[0]) return elegir('otra_factura', suyos[0]);
  if (cerca[0]) return { testigo: 'otro_cliente', cobro: cerca[0] };
  return { testigo: 'sin_cobro', cobro: null };
}
