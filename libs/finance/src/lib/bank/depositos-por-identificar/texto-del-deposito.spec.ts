
import { nombreDelBanco, textoDelDeposito } from './texto-del-deposito';

/**
 * `[CSU.51]` R1 — El renglón del banco dicho como lo busca una persona. Las formas son las de los seis bancos (nov-dic de
 * 2026); los folios, nombres y cuentas son inventados: el repositorio es público.
 */
const lee = (concepto: string, referencia?: string, contraparte?: string) => {
  const r = textoDelDeposito(concepto, referencia, contraparte);
  return [r.como_entro, r.referencia, r.dice];
};

describe('BBVA', () => {
  it('efectivo en ventanilla: el folio de la ficha son los primeros siete dígitos', () => {
    expect(lee('DEPOSITO EN EFECTIVO/0001234')).toEqual(['Efectivo en ventanilla', '0001234', null]);
  });
  it('lo que el cliente dictó en la ventanilla viene pegado al folio', () => {
    expect(lee('DEPOSITO EN EFECTIVO/0001234000C9999')).toEqual(['Efectivo en ventanilla', '0001234', 'C9999']);
  });
  it('cajero: la fecha y el número del cajero no son algo que alguien escribió', () => {
    expect(lee('DEPOSITO EFECTIVO PRACTIC/******0000 NOV16 13:06 PRAC D893 FOLIO:7378')).toEqual(['Efectivo en cajero', '7378', null]);
    expect(lee('DEPOSITO EFECTIVO PRACTIC/******0000 TIENDITA LUZ 6596 FOLIO:0105')).toEqual(['Efectivo en cajero', '0105', 'TIENDITA LUZ']);
  });
  it('transferencia de otro banco: banco, folio y concepto', () => {
    expect(lee('SPEI RECIBIDOBANORTE/0123456789 072 0000001PAGO FAC 1398')).toEqual(['Transferencia de Banorte', '0123456789', 'PAGO FAC 1398']);
    expect(lee('SPEI DEVUELTOSANTANDER/0012345678 014 0261126TRASPASO')).toEqual(['SPEI devuelto de Santander', '0012345678', 'TRASPASO']);
  });
  it('transferencia sin concepto: si el banco dice quién la mandó, es lo que hay', () => {
    expect(lee('SPEI RECIBIDOSTP/0193818113 646 0261106')).toEqual(['Transferencia de STP', '0193818113', null]);
    expect(lee('SPEI RECIBIDOSTP/0193818113 646 0261106', undefined, 'COMERCIAL EJEMPLO SA')).toEqual(['Transferencia de STP', '0193818113', 'COMERCIAL EJEMPLO SA']);
  });
  it('entre cuentas de BBVA y cheques', () => {
    expect(lee('PAGO CUENTA DE TERCERO/ 0029633878 BNET 0400000000 Pago factura')).toEqual(['Transferencia de BBVA', '0029633878', 'Pago factura']);
    expect(lee('TRASPASO CUENTAS PROPIAS/ 0038048012 CUENTA: 0400000000 BNET')).toEqual(['Traspaso entre cuentas', '0038048012', 'Cuenta 0400000000']);
    expect(lee('DEPOSITO CHEQUE BBVA/0020937')).toEqual(['Cheque', '0020937', null]);
    expect(lee('DEP.CHEQUES DE OTRO BANCO/0006022 NOV27 12:49 MEXICO')).toEqual(['Cheque', '0006022', null]);
  });
});

describe('los otros bancos', () => {
  it('Banorte: el folio de la ficha va al final de la clave', () => {
    expect(lee('DEP.EFECTIVO REF0 NSC20261119000000006542IDND8493')).toEqual(['Efectivo en ventanilla', '6542', null]);
    expect(lee('DEPOSITO DE CUENTA DE TERCEROS0000001113 DE LA CUENTA 0800000000 FACTURA 12')).toEqual(['Transferencia de Banorte', '1113', 'FACTURA 12']);
    expect(lee('CPO194740248088 SPEI RECIBIDO, BCO:0722 Mercado Pago W HR LIQ: 14:31:31 DEL CLIENTE PERSONA EJEMPLO DE LA CLABE 722 CONCEPTO: C9999, REFERENCIA: 1')[0]).toBe('Transferencia de Mercado Pago');
  });
  it('BanBajío: el recibo', () => {
    expect(lee('Deposito en Efectivo por 1,000.00 mxn C9999 | Recibo # 43107037111')).toEqual(['Efectivo', '43107037111', 'C9999']);
    expect(lee('SPEI Recibido: | Institucion contraparte: BANORTE Ordenante: PERSONA EJEMPLO Cuenta Ordenante: 072 | RFC Ordenante: X | Hora: 10:00:00 | Clave de Rastreo: 1 Concepto del Pago: ABONO | Recibo # 285789036'))
      .toEqual(['Transferencia de Banorte', '285789036', 'ABONO']);
  });
  it('Banamex: la autorización', () => {
    expect(lee('Abono por cobranza Sucursal: 154 Referencia Númerica: Referencia Alfanúmerica: C9999 Autorización: 00849988')).toEqual(['Efectivo en ventanilla', '00849988', 'C9999']);
    expect(lee('Depósito de efectivo Sucursal: 7003 Referencia Númerica: Referencia Alfanúmerica: Autorización: 00535074')).toEqual(['Efectivo en ventanilla', '00535074', null]);
  });
  it('Santander: la referencia viene en su propia columna; en ceros no es una referencia', () => {
    expect(lee('DEPOSITO EN EFECTIVO', '00012345')).toEqual(['Efectivo en ventanilla', '00012345', null]);
    expect(lee('DEPOSITO EN EFECTIVO ATM', '0000000')).toEqual(['Efectivo en cajero', null, null]);
  });
});

describe('lo que no se reconoce', () => {
  it('sale con el texto completo y sin folio: no se inventa', () => {
    expect(lee('VENTAS  DEL   DIA 12')).toEqual(['Otro abono', null, 'VENTAS DEL DIA 12']);
    expect(lee('DEPOSITO DE PRESTAMO/9999999999')).toEqual(['Préstamo', null, 'DEPOSITO DE PRESTAMO/9999999999']);
    expect(textoDelDeposito(null)).toEqual({ como_entro: 'Otro abono', referencia: null, dice: null });
  });
  it('los bancos se nombran como los dice la gente', () => {
    expect(['BBVA MEXICO', 'BAJIO', 'Mercado Pago W', 'CAJA POP MEX', ''].map(nombreDelBanco)).toEqual(['BBVA', 'BanBajío', 'Mercado Pago', 'Caja Pop Mex', null]);
  });
});
