/**
 * `[CSU.GL.2]` **Las cuentas de la pantalla «Factura global» de Kepler**, tal como las hace su programa
 * (`md_fac_glob.kpl` 9.5-1.07, función `CalcTotal`), para saber ANTES de pedirla cuánto va a sumar la factura.
 *
 * Es la aritmética del CFDI, no la del ticket: el precio del ticket ya trae los impuestos, aquí se desglosa renglón por
 * renglón y cada paso se redondea a centavos. Por eso la global no suma exactamente lo mismo que sus tickets.
 *
 * Se respeta el programa al pie de la letra, también en lo que parece un descuido suyo:
 *  · el precio se redondea a centavos ANTES de multiplicar por la cantidad, y otra vez al quitarle los impuestos;
 *  · el IEPS por renglón NO se redondea (el programa escribe `ieps==round(…)`, una comparación): se acumula completo, el
 *    IVA se calcula sobre ese valor y sólo se redondea la suma.
 *
 * Puro: sin red ni base de datos. El testigo es lo que Kepler guardó de cada global ya timbrada:
 * `database/scripts/csugl2-cuentas-global-prod.js`.
 */

/** Las tasas como vienen en el renglón del ticket: en negativo, incluidas en el precio; en positivo, aparte. */
export interface RenglonDeTicket {
  precio: number;
  cantidad: number;
  iva: number;
  ieps: number;
  /** Porcentaje de descuento del renglón (0 a 100), ya combinado con el del ticket. */
  descuento: number;
}

export interface CuentaDeRenglon {
  /** El precio de lista como queda en la pantalla: a centavos, con impuestos. */
  precio: number;
  /** Importe sin impuestos, antes del descuento (`k_monto`). */
  monto: number;
  descuento: number;
  /** Importe sin impuestos, ya con el descuento (`montoDesc`). */
  neto: number;
  /** Sin redondear: así lo acumula Kepler. */
  ieps: number;
  iva: number;
}

export interface TotalesGlobal {
  subtotal: number;
  descuento: number;
  neto: number;
  ieps: number;
  iva: number;
  total: number;
}

/** A `d` decimales, mitad hacia afuera. El ajuste evita que 1.005 (1.00499…) baje. */
export function redondear(x: number, d = 2): number {
  const p = 10 ** d;
  return (Math.sign(x) * Math.round(Math.abs(x) * p * (1 + Number.EPSILON))) / p || 0;
}

/**
 * El descuento del ticket y el del renglón en un solo porcentaje, como lo hace la ventana que escoge los tickets
 * (`md_FE4doc_prvGl.kpl`, función `Salir`): en el CFDI no hay descuentos globales, cada renglón lleva el suyo.
 */
export function descuentoCombinado(delTicket: readonly number[], delRenglon: readonly number[]): number {
  const queda = [...delTicket, ...delRenglon].reduce((f, d) => f * (1 - d / 100), 1);
  return redondear((1 - queda) * 100, 6);
}

export function cuentaDelRenglon(r: RenglonDeTicket): CuentaDeRenglon {
  const cantidad = redondear(r.cantidad, 6);
  const precio = redondear(r.precio);
  let iva = r.iva;
  let ieps = r.ieps;
  let base = precio;
  if (iva < 0) {
    iva = -iva;
    base = base / (1 + iva / 100);
  }
  if (ieps < 0) {
    ieps = -ieps;
    base = base / (1 + ieps / 100);
  }
  base = redondear(base);
  const monto = redondear(base * cantidad);
  const descuento = redondear((r.descuento / 100) * monto);
  const neto = redondear(monto - descuento);
  const impIeps = (neto * ieps) / 100;
  return { precio, monto, descuento, neto, ieps: impIeps, iva: redondear(((neto + impIeps) * iva) / 100) };
}

export function totalesDeLaGlobal(cuentas: readonly CuentaDeRenglon[]): TotalesGlobal {
  const s = { monto: 0, descuento: 0, neto: 0, ieps: 0, iva: 0 };
  for (const c of cuentas) {
    s.monto += c.monto;
    s.descuento += c.descuento;
    s.neto += c.neto;
    s.ieps += c.ieps;
    s.iva += c.iva;
  }
  return {
    subtotal: redondear(s.monto),
    descuento: redondear(s.descuento),
    neto: redondear(s.neto),
    ieps: redondear(s.ieps),
    iva: redondear(s.iva),
    total: redondear(s.neto + s.ieps + s.iva),
  };
}
