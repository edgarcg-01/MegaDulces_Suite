/**
 * `[CSU.51]` **La referencia que tecleó quien depositó, separada de lo que le pega el banco.** Pura.
 *
 * BBVA escribe el depósito de ventanilla en ancho fijo: `DEPOSITO EN EFECTIVO/` + 7 dígitos de SU folio + 8 caracteres de
 * la referencia, con ceros a la izquierda. `0021314000C2024` es el folio `0021314` y la referencia `C2024`. Leído de
 * corrido no se ve ninguna clave: `leerCodigosDeCliente` y `leerLlave` piden, con razón, que no traiga un dígito pegado.
 *
 * *Medido del 1-nov al 15-dic de 2026: 158 de 655 depósitos de ventanilla de BBVA traen referencia. De los 151 con
 * documento en Kepler, los 151 son cobro de un cliente (`U-A-7`), ninguno de tienda. 81 traen una clave `C####` que nadie
 * leía (en todos los bancos: de 66 depósitos con clave legible a 147; en los cobros de Canindo, de 10 a 44 de 411). De las
 * que se repiten, 31 de 34 son siempre el mismo cliente en el libro.*
 *
 * BANAMEX la dice con su nombre en el «Abono por cobranza»: `Referencia Alfanúmerica: C3039`.
 */
export interface ReferenciaDelDepositante {
  /** Como la guardó el banco, con sus ceros: `000C2024`, `00081120`. */
  campo: string;
  /** Sin los ceros de relleno: `C2024`. ⛔ A una `SSMMDD` le quita también su cero: para ésa, `campo`. */
  texto: string;
}

const BBVA_VENTANILLA = /^DEPOSITO EN EFECTIVO\/\d{7}(.{8})$/;
const BANAMEX_COBRANZA = /^ABONO POR COBRANZA\b.*\bREFERENCIA ALFAN.MERICA:\s*(\S+)\s+AUTORIZACI/;

export function referenciaDelDepositante(concepto: string | null | undefined): ReferenciaDelDepositante | null {
  const c = String(concepto ?? '').trim().toUpperCase();
  const campo = (BBVA_VENTANILLA.exec(c) ?? BANAMEX_COBRANZA.exec(c))?.[1];
  const texto = campo?.replace(/^0+/, '').trim();
  return campo && texto ? { campo, texto } : null;
}
