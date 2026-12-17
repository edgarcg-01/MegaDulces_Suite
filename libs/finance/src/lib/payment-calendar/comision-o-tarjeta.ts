/**
 * `[PGP.263]` **Una comisión del banco o una compra con tarjeta no marca pagado a un proveedor** (D1, Edgar 2026-12-16),
 * salvo el cargo de un contrato, que sí se cobra así (la afiliación de la terminal, la banca electrónica).
 *
 * El carril del banco reconoce la salida por importe (±$1) y fecha (±3 días). Los importes chicos y redondos se repiten, y
 * una comisión de la terminal o la gasolina pagada con tarjeta quedaba como la prueba de un pago que seguía sin hacerse.
 * Medido en prod el 2026-12-16 (sólo lectura): de los 526 pagos casados por el banco, la regla toca 7: los 5 que estaban
 * mal y 2 de contrato, que se conservan.
 *
 * **No son lo mismo para los candados que protegen** (liberar a la semana, «ya salió», ajustar al saldo):
 *  · una COMISIÓN nunca es la salida de un proveedor: no cuenta;
 *  · una COMPRA CON TARJETA a veces sí lo es (medido ese día: un recibo de televisión por cable, pagado con tarjeta en la
 *    página de su proveedor). Sola no prueba el pago, pero tampoco se puede afirmar que no salió: ahí sigue contando,
 *    porque el ruido sólo conserva (`[PGP.149]`). Quitarla devolvía su factura a «por pagar».
 *
 * Se decide por el CONCEPTO, no por la categoría de Bancos: la descarga no trae categoría, y en el libro la de comisiones
 * incluye una prima de seguro y los cobros de un crédito. **Anclada al principio**: sin ancla, la palabra «IVA:» que
 * Banorte escribe dentro del concepto de una transferencia («TRASPASO A CUENTA DE TERCEROS … IVA: …») dejaba fuera pagos
 * reales. El recibo de luz empieza con «COMISION FEDERA…» y sí es un pago.
 *
 * ⛔ Las expresiones corren en JS y en Postgres (`~*`), con los `?` de knex como parámetros: sin `?` (por eso `{0,1}`) y
 * sin `\s` ni `\b`, que no significan lo mismo en los dos.
 */
export const RX_COMISION = '^ *"{0,1}(comisi[oó]n|com[.]{0,1} (vta|serv|membres)|apli tasa de des|cobro por tasa de descuento'
  + '|serv banca intern|cuota afiliaci|membres[ií]a|renta (de ){0,1}(terminal|tpv)|iva (com|tasa|por)|iva *$|i v a por com|cobro iva)';
/** La Comisión Federal de Electricidad: un recibo, no una comisión. */
export const RX_RECIBO_DE_LUZ = '^ *"{0,1}comisi[oó]n federa';
/** BanBajío: «Compra - Disposicion por POS por (…) mxn en <comercio> | … Tarjeta …». */
export const RX_COMPRA_CON_TARJETA = '^ *"{0,1}compra - disposici[oó]n por pos';

const COMISION = new RegExp(RX_COMISION, 'i');
const RECIBO_DE_LUZ = new RegExp(RX_RECIBO_DE_LUZ, 'i');
const COMPRA_CON_TARJETA = new RegExp(RX_COMPRA_CON_TARJETA, 'i');

/** Qué es la salida, si no es una transferencia a alguien. */
export type ClaseDeCargo = 'comision' | 'tarjeta';

/** ¿El concepto es de una comisión del banco (o su IVA) o de una compra con tarjeta? Sin concepto no se afirma: null. Pura. */
export function claseDeCargo(concepto: string | null | undefined): ClaseDeCargo | null {
  const c = String(concepto ?? '');
  if (COMISION.test(c) && !RECIBO_DE_LUZ.test(c)) return 'comision';
  return COMPRA_CON_TARJETA.test(c) ? 'tarjeta' : null;
}

/**
 * La comisión, para el `WHERE` de una consulta. ⛔ Con `coalesce`: un concepto nulo hacía nula la condición, y un
 * `AND NOT` nulo quita la salida (el libro tiene salidas sin concepto). `concepto` es una expresión SQL.
 */
export function sqlEsComision(concepto: string): string {
  return `(coalesce(${concepto}, '') ~* '${RX_COMISION}' AND coalesce(${concepto}, '') !~* '${RX_RECIBO_DE_LUZ}')`;
}

/**
 * ¿El pago es el cargo de un contrato? Por su liga (`financial_commitments.contract_line_id`), no por el método: medido el
 * 2026-12-16, 2 de los 10 pendientes de contrato dicen `transferencia`. `pago` es una expresión SQL con el id del pago.
 */
export function sqlEsPagoDeContrato(pago: string): string {
  return `EXISTS (SELECT 1 FROM finance.payment_allocation_items ic
                    JOIN finance.financial_commitments fcc ON fcc.id = ic.obligation_id AND fcc.contract_line_id IS NOT NULL
                   WHERE ic.allocation_id = ${pago} AND ic.obligation_source = 'financial_commitment')`;
}

/**
 * Para los candados que protegen: esta salida ¿pudo ser la de ESTE pago? Todas menos las comisiones, y las comisiones
 * también si el pago es el cargo de un contrato. La compra con tarjeta sí pudo serlo.
 */
export function sqlPudoSerSuSalida(concepto: string, pago: string): string {
  return `(NOT ${sqlEsComision(concepto)} OR ${sqlEsPagoDeContrato(pago)})`;
}

/**
 * `[PGP.263]` R3: el concepto de una compra con tarjeta trae el número completo de la tarjeta («… Tarjeta 5161…0867 | …»).
 * A la pantalla va con sus últimos cuatro dígitos (`···0867`), como las cuentas del aviso de pago; los demás números del
 * concepto (el recibo, la terminal) no son de una tarjeta y se quedan.
 */
export function conceptoSinTarjeta(concepto: string | null | undefined): string {
  return String(concepto ?? '').replace(/(tarjeta *(?:no\.? *|#)? *)(\d(?:[ -]?\d){11,18})/gi,
    (_m, rotulo: string, numero: string) => `${rotulo}···${numero.replace(/\D/g, '').slice(-4)}`);
}
