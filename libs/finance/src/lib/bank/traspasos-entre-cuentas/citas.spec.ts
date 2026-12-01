import {
  bancosCitados, citaCuentaAjena, cuentasCitadas, esDevolucion, etiquetasCitadas, identidadDeCuenta, llavesDelRenglon, tipoDeConcepto,
} from './citas';

/**
 * `[CB.92]` Qué cuenta propia nombra un renglón y qué llave comparte. Puro.
 * ⛔ Las CLABE, números, RFC y nombres son de MENTIRA (el repo es público); conservan la FORMA medida de cada banco.
 */
// Santander «2169»: CLABE con plaza 496; el banco que manda la cita con plaza 535.
const STDR = identidadDeCuenta('stdr', 'SANTANDER 77700002169', '014496777000021695');
// Santander «1604»: su número dentro del número interno que Santander Enlace pone de contraparte.
const STDR2 = identidadDeCuenta('stdr2', 'BANCO STDER CH 88830160 MORELIA', '014496777888301604');
// BanBajío «4166»: Kepler guarda el número interno (8 dígitos), no la CLABE.
const BB = identidadDeCuenta('bb', 'BANCO BAJIO 0111141660201', '11114166');
// BanBajío «5854»: número interno en el nombre de ContPAQi, CLABE aparte.
const BB2 = identidadDeCuenta('bb2', 'BANCO DEL BAJIO CH 22225854 ZAMORA', '030229900099995854');
// BBVA «4176» y «4885»: números de 10 dígitos que sólo difieren al final.
const BBVA = identidadDeCuenta('bbva', 'BBVA BANCOMER 0999934176 MORELIA', '012496009999341767');
const BBVA2 = identidadDeCuenta('bbva2', 'BBVA BANCOMER 0999934885', '012496009999348854');
// Banorte «7744».
const BTE = identidadDeCuenta('bte', 'BANORTE SA CTA 0555517744', '072496005555177448');
const CUENTAS = [STDR, STDR2, BB, BB2, BBVA, BBVA2, BTE];

describe('citas — la identidad de una cuenta', () => {
  it('CONTROL: CLABE de Kepler + número de ContPAQi + el número dentro de la CLABE', () => {
    expect(STDR.clabe).toBe('014496777000021695');
    expect(STDR.numeros).toEqual(expect.arrayContaining(['77700002169', '77700002169']));
    expect(BTE.numeros).toEqual(expect.arrayContaining(['0555517744', '00555517744']));
  });

  it('kdb1.c3 que no es CLABE (BanBajío) es un número; «EFECTIVO» no es nada', () => {
    expect(BB.clabe).toBeNull();
    expect(BB.numeros).toEqual(expect.arrayContaining(['11114166', '0111141660201']));
    expect(identidadDeCuenta('caja', null, 'EFECTIVO')).toEqual({ id: 'caja', clabe: null, numeros: [] });
  });
});

describe('citas — qué cuenta propia nombra un renglón', () => {
  it('CONTROL: la CLABE de la contraparte (Santander, entra)', () => {
    expect(cuentasCitadas(['ABONO TRANSFERENCIA SPEI', '012496009999341767'], CUENTAS, 'stdr')).toEqual(['bbva']);
  });

  it('⭐ la misma CLABE con OTRA plaza sigue siendo la cuenta (BanBajío y Banorte mandan con 535)', () => {
    const concepto = 'SPEI Enviado: | Institucion Receptora: SANTANDER | Cuenta Beneficiario: 014535777000021695 RFC Beneficiario: ND';
    expect(cuentasCitadas([concepto], CUENTAS, 'bb')).toEqual(['stdr']);
  });

  it('⛔ otro banco con el mismo número de cuenta NO es la cuenta', () => {
    expect(cuentasCitadas(['CTA/CLABE: 072535777000021695'], CUENTAS, 'bte')).toEqual([]);
  });

  it('el número de cuenta escrito en el concepto: BBVA, Banorte, BanBajío', () => {
    expect(cuentasCitadas(['TRASPASO CUENTAS PROPIAS/ 0061110006 CUENTA: 0999934176 BNET'], CUENTAS, 'bbva2')).toEqual(['bbva']);
    expect(cuentasCitadas(['TRASPASO A CUENTA PROPIA 0027112026 IVA:00000000.00 , A LA CUENTA 0555517744 TRASPASO'], CUENTAS, 'x')).toEqual(['bte']);
    expect(cuentasCitadas(['Retiro de Recursos por (225,000.00) mxn para deposito en la cuenta 11114166 Cheqsi-1'], CUENTAS, 'bb2')).toEqual(['bb']);
    expect(cuentasCitadas(['Entrega de Recursos por 225,000.00 mxn de la cuenta 22225854 Cheqsi-1'], CUENTAS, 'bb')).toEqual(['bb2']);
  });

  it('el número interno de Santander Enlace trae adentro el de la cuenta', () => {
    expect(cuentasCitadas(['ABONO TRANSFERENCIA ENLACE', '01449677788830160496'], CUENTAS, 'stdr')).toEqual(['stdr2']);
  });

  it('⛔ BBVA 4176 y 4885 no se confunden: comparten el principio, no el número', () => {
    expect(cuentasCitadas(['CUENTA: 0999934885'], CUENTAS, 'x')).toEqual(['bbva2']);
  });

  it('⛔ la propia cuenta no se cita a sí misma, y lo corto (folios, fechas, montos) no cita a nadie', () => {
    expect(cuentasCitadas(['CUENTA: 0999934176'], CUENTAS, 'bbva')).toEqual([]);
    expect(cuentasCitadas(['SPEI 0201126 Recibo # 200000063 Ref 4176 IVA: 000000000000.00'], CUENTAS, 'x')).toEqual([]);
  });
});

describe('citas — las llaves que repite la otra pierna', () => {
  it('CONTROL: clave de rastreo, folio y referencia de Enlace', () => {
    expect(llavesDelRenglon(['SPEI ENVIADO BAJIO/0031110002 030 0231126TRASPASO A BB', '0031110002', null])).toEqual(['0031110002']);
    expect(llavesDelRenglon(['ABONO TRANSFERENCIA ENLACE', '590000J101', null])).toEqual(['590000J101']);
    expect(llavesDelRenglon(['x', null, 'BB2000000020002'])).toEqual(['BB2000000020002']);
  });

  it('⛔ fuera: CLABE, RFC, rellenos de ceros y palabras largas sin dígitos', () => {
    const concepto = 'COMPRA ORDEN DE PAGO SPEI CTA/CLABE: 014535777000021695, BENEF:PERSONA DE PRUEBA (DATO NO VERIFICADO POR ESTA '
      + 'INSTITUCION), CVE RASTREO: 7875APR2202611190000000002 RFC: XAXX010101AB1 IVA: 000000000000.00 SANTANDER';
    expect(llavesDelRenglon([concepto])).toEqual(['7875APR2202611190000000002']);
  });
});

describe('citas — qué dice el concepto', () => {
  it('CONTROL: propio, genérico o nada', () => {
    expect(tipoDeConcepto('TRASPASO CUENTAS PROPIAS/ 0061110006 CUENTA: 0999934176 BNET')).toBe('propio');
    expect(tipoDeConcepto('SPEI ENVIADO BAJIO/0031110002 030 0231126TRASPASO A BB')).toBe('propio');
    expect(tipoDeConcepto('DEPOSITO DE CUENTA PROPIA 0027112026 , DE LA CUENTA 1111137133')).toBe('propio');
    expect(tipoDeConcepto('CARGO TRANSFERENCIA ENLACE')).toBe('generico');
    expect(tipoDeConcepto('Retiro de Recursos por (225,000.00) mxn para deposito en la cuenta 11114166')).toBe('generico');
    expect(tipoDeConcepto('TRASPASO 0000261107 , DE LA CUENTA: 0400000001')).toBe('generico');
    expect(tipoDeConcepto('ABONO TRANSFERENCIA SPEI')).toBeNull();
  });

  it('⛔ «a cuenta de terceros» nunca es propio', () => {
    expect(tipoDeConcepto('TRASPASO A CUENTA DE TERCEROS 0012345678')).toBeNull();
  });

  it('⭐ el pago de un cliente del mismo banco cita una cuenta AJENA', () => {
    expect(citaCuentaAjena(['TRASPASO 0000261107 , DE LA CUENTA: 0400000001 CLIENTE'], CUENTAS)).toBe(true);
    expect(citaCuentaAjena(['Entrega de Recursos por 3,000.00 mxn de la cuenta 6900001 Cheqsi-1'], CUENTAS)).toBe(true);
    expect(citaCuentaAjena(['Retiro de Recursos para deposito en la cuenta 600001 Cheqsi-1 PAGO FACTORAJE'], CUENTAS)).toBe(true);
  });

  it('⛔ «CUENTA PROPIA <folio>» no es una cuenta ajena; la cuenta propia citada tampoco', () => {
    expect(citaCuentaAjena(['TRASPASO A CUENTA PROPIA 0027112026 IVA:00000000.00 , A LA CUENTA 0555517744 TRASPASO'], CUENTAS)).toBe(false);
    expect(citaCuentaAjena(['TRASPASO CUENTAS PROPIAS/ 0061110006 CUENTA: 0999934176 BNET'], CUENTAS)).toBe(false);
    expect(citaCuentaAjena(['CARGO TRANSFERENCIA ENLACE'], CUENTAS)).toBe(false);
  });

  it('la devolución, como la escribe cada banco', () => {
    expect(esDevolucion('Devolución de SPEI: | Institucion contraparte: SANTANDER')).toBe(true);
    expect(esDevolucion('SPEI DEVUELTOSANTANDER/0031110005 014 0011005S11')).toBe(true);
    expect(esDevolucion('SPEI ENVIADO SANTANDER/0031110005 014 0011005S11')).toBe(false);
  });
});

describe('citas — la etiqueta y el banco que escribe Tesorería (CB.99)', () => {
  const C = [
    { id: 'c4166', contpaqi: 'c4166', alias: 'BB 4166', etiqueta: '4166', nombre_contpaqi: 'BANCO BAJIO 0999941660201' },
    { id: 'c3660', contpaqi: 'c3660', alias: 'BB 3660', etiqueta: '3660', nombre_contpaqi: 'BANCO DEL BAJIO 0999993660' },
    { id: 'c506', contpaqi: 'c506', alias: 'BB 506', etiqueta: '506', nombre_contpaqi: 'BANCO DEL BAJIO 99996506' },
    { id: 'c7744', contpaqi: 'c7744', alias: 'BTE 7744', etiqueta: '7744', nombre_contpaqi: 'BANORTE 0999917744' },
  ];
  it('CONTROL: la etiqueta al final, en medio, truncada o por el final del número', () => {
    expect(etiquetasCitadas('TRASPASO A BB 4166', C, 'x')).toEqual(['c4166']);
    expect(etiquetasCitadas('TRASPASO ENTRE CTAS 4166 POLIZA 0022', C, 'x')).toEqual(['c4166']);
    expect(etiquetasCitadas('TRASPASO ENTRE CTAS 366', C, 'x')).toEqual(['c3660']);
    expect(etiquetasCitadas('TRASPASO A BB 201', C, 'x')).toEqual(['c4166']);
  });
  it('⛔ no es etiqueta: parte de un importe, de una fecha o de un número largo; ni la propia', () => {
    expect(etiquetasCitadas('Deposito por 1,506.00 mxn', C, 'x')).toEqual([]);
    expect(etiquetasCitadas('NOV 2026/11/23 16:37', C, 'x')).toEqual([]);
    expect(etiquetasCitadas('TRASPASO 0000261107', C, 'x')).toEqual([]);
    expect(etiquetasCitadas('TRASPASO A BTE 7744', C, 'c7744')).toEqual([]);
  });
  it('el banco del «TRASPASO A/DE», con erratas y pegado a la fecha', () => {
    expect(bancosCitados('TRASPASO A BB')).toEqual(['BBAJIO']);
    expect(bancosCitados('TRASPASO DE BTE')).toEqual(['BANORTE']);
    expect(bancosCitados('TRSAPASO A SNTDR')).toEqual(['SANTANDER']);
    expect(bancosCitados('SPEI ENVIADO BAJIO/0031110002 030 0231126TRASPASO A BB')).toEqual(['BBAJIO']);
    expect(bancosCitados('TRASPASO ENTRE CTAS')).toEqual([]);
    expect(bancosCitados('TRASPASO A CUENTA PROPIA 0027112026')).toEqual([]);
  });
});
