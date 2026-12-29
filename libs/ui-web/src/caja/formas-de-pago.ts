/**
 * `[PDV.TPV]` Las formas de pago de la caja, en un solo lugar: su tecla, su código del SAT (c_FormaPago) y si piden la
 * referencia del comprobante. Pedido de tienda (solicitud del 2026-10-05, punto 4): crédito y débito por separado y la
 * referencia, como en Kepler.
 *
 * Por qué importa: medido en `[CB.101.6]`, la cajera escoge mal crédito o débito (el depósito iguala a su columna sólo en
 * 8 %) y 7 de cada 10 días la tarjeta del POS no cuadra con el banco. La referencia es lo que liga un cobro con su abono.
 * Cuando la terminal esté conectada (`terminal-de-pago.ts`), crédito/débito y la referencia los dice ella, no la cajera.
 */

export type CodigoForma = 'efectivo' | 'tarjeta_credito' | 'tarjeta_debito' | 'transferencia';
export type EtiquetaForma = 'Efectivo' | 'Tarjeta de crédito' | 'Tarjeta de débito' | 'Transferencia';
export type TeclaForma = 'Enter' | 'F2' | 'F3' | 'F4';

export interface FormaDePago {
  codigo: CodigoForma;
  etiqueta: EtiquetaForma;
  /** Catálogo c_FormaPago del SAT: es lo que necesita la factura que haga Kepler. */
  sat: '01' | '03' | '04' | '28';
  tecla: TeclaForma;
  /** Lo que se cobra en la terminal o por el banco lleva la referencia de su comprobante. */
  pideReferencia: boolean;
  tarjeta: boolean;
}

export const FORMAS_DE_PAGO: readonly FormaDePago[] = [
  { codigo: 'efectivo', etiqueta: 'Efectivo', sat: '01', tecla: 'Enter', pideReferencia: false, tarjeta: false },
  { codigo: 'tarjeta_credito', etiqueta: 'Tarjeta de crédito', sat: '04', tecla: 'F2', pideReferencia: true, tarjeta: true },
  { codigo: 'tarjeta_debito', etiqueta: 'Tarjeta de débito', sat: '28', tecla: 'F3', pideReferencia: true, tarjeta: true },
  { codigo: 'transferencia', etiqueta: 'Transferencia', sat: '03', tecla: 'F4', pideReferencia: true, tarjeta: false },
];

export const formaPorTecla = (k: string): FormaDePago | null => FORMAS_DE_PAGO.find((f) => f.tecla === k) ?? null;
export const formaPorCodigo = (c: string): FormaDePago | null => FORMAS_DE_PAGO.find((f) => f.codigo === c) ?? null;

/** Una forma que el catálogo no conoce no se guarda con otro nombre: frena. */
export function formaPorEtiqueta(e: string): FormaDePago {
  const f = FORMAS_DE_PAGO.find((x) => x.etiqueta === e);
  if (!f) throw new Error('Forma de pago desconocida: ' + e);
  return f;
}

/**
 * La referencia como se guarda: sin espacios y en mayúsculas (liberal al recibir: «ab 12 34» y «AB1234» son la misma).
 */
export const normalizarReferencia = (t: string): string => t.replace(/\s+/g, '').toUpperCase();

/**
 * Qué está mal con la referencia tecleada, o `null` si sirve. De 4 a 30 letras, números o guiones: cabe el número de
 * autorización de la terminal (6) y la clave de rastreo de una transferencia (hasta 30).
 */
export function errorReferencia(forma: FormaDePago, texto: string): string | null {
  if (!forma.pideReferencia) return null;
  const r = normalizarReferencia(texto);
  if (!r) return 'Teclea la referencia del comprobante (' + (forma.tarjeta ? 'el número de autorización' : 'la clave de rastreo') + ').';
  if (!/^[A-Z0-9-]{4,30}$/.test(r)) return 'La referencia lleva de 4 a 30 letras o números, sin otros signos.';
  // `[PDV.SEG]` La prueba de romper del 2026-12-17 cobró con «----», «0000» y «AAAA»: un comprobante real trae números y no
  // es un solo signo repetido. No prueba que exista (eso lo dice el banco al conciliar), pero quita lo que se teclea por salir.
  if (!/\d/.test(r)) return 'La referencia del comprobante lleva números: tecléala como viene en el comprobante.';
  if (/^(.)\1+$/.test(r.replace(/-/g, '') || '-')) return 'Esa referencia no es de un comprobante: tecléala como viene en él.';
  return null;
}
