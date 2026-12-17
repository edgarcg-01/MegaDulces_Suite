/**
 * `[PGP.263]` R3 (D6) — **«No era esta salida»: el pago que el banco dio por pagado con una salida que no era la suya
 * vuelve a pendiente.** R1 dejó de casar comisiones y compras con tarjeta, pero no regresa lo que ya estaba casado: esos
 * pagos seguían «pagados» sin que saliera el dinero, y su factura no se podía volver a programar. El caso que lo pidió
 * (Edgar, 2026-12-17): un gasto de la 08 marcado pagado el 7-dic con una comisión de la terminal por $0.83 menos.
 *
 * **D6 (aceptada por Francisco y validada por Edgar el 2026-12-16):** Tesorería confirma que no se pagó de otra forma, lo
 * regresa a pendiente con su motivo y queda en la bitácora; si la Suite escribió su X-D-26, se cancela primero en Kepler.
 *
 * Sólo se regresa lo que la Suite sabe que NO pudo ser la salida del pago:
 *  · que lo haya marcado una salida del banco (no el comprobante ni Kepler);
 *  · que esa salida sea una comisión o una compra con tarjeta (`claseDeCargo`, la misma regla de R1). Una transferencia
 *    sí pudo ser la suya: ésa no se regresa aquí;
 *  · que no sea el cargo de un contrato, que el banco SÍ cobra como comisión (D1);
 *  · que no haya salido en varias transferencias ni haya ejercido su partida, que la Suite no sabe regresar (como
 *    `[PGP.260]`);
 *  · y que Kepler no tenga vivo un pago de sus facturas: el que la Suite escribió, o uno capturado a mano.
 *
 * Funciones puras: la lectura es la de «Rebotó…» (`leerRebote`) y la transición vive en `PaymentCalendarService`.
 */
import type { ClaseDeCargo } from './comision-o-tarjeta';
import type { KeplerDelPago, PagoParaRebotar } from './pago-rebotado';

/** El evento de la bitácora (también lo escribió la migración `20261217132235`, que adelantó el primer caso). */
export const EVENTO_NO_ERA_ESTA_SALIDA = 'no_era_esta_salida';

/** Por qué NO se puede regresar, en palabras de Tesorería, o null si sí. Primero lo que no depende de ella; al final Kepler. */
export function motivoParaNoEraEstaSalida(pago: PagoParaRebotar, clase: ClaseDeCargo | null, kepler: KeplerDelPago): string | null {
  if (pago.status !== 'executed') return 'Sólo un pago ya pagado se regresa aquí.';
  if (!pago.probado_por_el_banco) {
    return 'A este pago no lo marcó una salida del banco (se pagó en Kepler o con su comprobante): no hay salida que quitarle.';
  }
  if (pago.de_contrato) return 'Es un cargo de contrato: el banco sí lo cobra como comisión, así que esa salida sí es la suya.';
  if (pago.partido) return 'Este pago salió en varias transferencias y aquí sólo se regresa el de una sola: pide a Sistemas que lo revise.';
  if (pago.ejercio_presupuesto) return 'Este pago ya ejerció su partida del presupuesto y la Suite todavía no sabe regresarla: pide a Sistemas que lo revise.';
  if (!clase) {
    return 'La salida que lo marcó pagado no es una comisión ni una compra con tarjeta: pudo ser la suya. Si no lo es, pide a Sistemas que lo revise.';
  }
  switch (kepler.estado) {
    case 'escribiendo':
      return 'La Suite está escribiendo este pago en Kepler o no supo si quedó: revisa Kepler y vuelve a intentar en unos minutos.';
    case 'vivo':
      return `En Kepler sigue vivo el X-D-26 ${kepler.documento}. Cancélalo primero en Kepler; la Suite lo ve en unos minutos.`;
    case 'no_se_ve':
      return `La Suite no encuentra el X-D-26 ${kepler.documento} en Kepler: no puede confirmar que esté cancelado.`;
    case 'sin_ligar':
      return `Kepler tiene vivo un pago de estas facturas: ${kepler.documento}. Si sí se pagó así, no lo regreses; si no, cancélalo primero en Kepler.`;
    case 'sin_documento':
    case 'cancelado':
      return null;
  }
}

/** Cómo se nombra la salida en el motivo que guarda la bitácora. */
export function nombreDeLaClase(clase: ClaseDeCargo): string {
  return clase === 'comision' ? 'una comisión del banco' : 'una compra con tarjeta';
}
