import { canalDelDeposito, esDepositoDeEfectivo, leerLlave, VENTANA_LLAVE_DIAS } from './efectivo-tienda.llave';

/**
 * `[CB.132.1]` La llave del efectivo de tienda (DEF1 a, D2). Los conceptos son los de la descarga real (medidos el
 * 2026-12-10, dígitos cambiados): la llave tiene que salir donde la tienda la tecleó y en ningún otro número del renglón.
 */
const SUC = new Set(['00', '01', '02', '03', '04', '05', '06', '07', '08']);

describe('[CB.132.1] leerLlave', () => {
  it('lee la llave de seis dígitos: sucursal y día de venta', () => {
    expect(leerLlave(['DEPOSITO EN EFECTIVO/061211'], '2026-12-12', SUC)).toEqual({ sucursal: '06', dia_venta: '2026-12-11', texto: '061211' });
  });

  it('la encuentra en la referencia si el concepto no la trae', () => {
    expect(leerLlave(['DEPOSITO EN EFECTIVO', '081209'], '2026-12-10', SUC)?.sucursal).toBe('08');
  });

  it('dentro del texto de cada banco: BanBajío, Banorte, Banamex y Practicaja', () => {
    expect(leerLlave(['Deposito en Efectivo por 8,923.00 mxn 031208 | Recibo # 21279038270'], '2026-12-09', SUC)?.texto).toBe('031208');
    expect(leerLlave(['DEP.EFECTIVO REF061208 NSC20261208000000006431IDND8493'], '2026-12-09', SUC)?.texto).toBe('061208');
    expect(leerLlave(['Depósito de efectivo Sucursal: 123 Referencia Númerica: 011207 Referencia Alfanúmerica: Autorización: 12345678'], '2026-12-08', SUC)?.texto).toBe('011207');
    expect(leerLlave(['DEPOSITO EFECTIVO PRACTIC/******4176 081208 6522 FOLIO:7986'], '2026-12-09', SUC)?.dia_venta).toBe('2026-12-08');
  });

  it('el día de venta puede ser el mismo día del depósito y hasta 7 días antes, no 8 ni uno futuro', () => {
    expect(VENTANA_LLAVE_DIAS).toBe(7);
    expect(leerLlave(['061212'], '2026-12-12', SUC)?.dia_venta).toBe('2026-12-12');
    expect(leerLlave(['061205'], '2026-12-12', SUC)?.dia_venta).toBe('2026-12-05');
    expect(leerLlave(['061204'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['061213'], '2026-12-12', SUC)).toBeNull();
  });

  it('cruza el año: la venta del 30 de diciembre depositada el 2 de enero', () => {
    expect(leerLlave(['051230'], '2027-01-02', SUC)?.dia_venta).toBe('2026-12-30');
  });

  it('no son llave: el código C de 4 dígitos, un dígito, once dígitos, una fecha imposible, una sucursal que no existe', () => {
    expect(leerLlave(['DEPOSITO EN EFECTIVO/1234567890C2052'], '2026-12-10', SUC)).toBeNull();
    expect(leerLlave(['DEP.EFECTIVO REF0 NSC20261208000000006431IDND8493'], '2026-12-09', SUC)).toBeNull();
    expect(leerLlave(['DEP.EFECTIVO REF06120812345 NSC1'], '2026-12-09', SUC)).toBeNull();
    expect(leerLlave(['061332'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['061131'], '2026-12-02', SUC)).toBeNull(); // 31 de noviembre
    expect(leerLlave(['091211'], '2026-12-12', SUC)).toBeNull();
  });

  it('los seis dígitos van solos: pegados a otro dígito no cuentan', () => {
    expect(leerLlave(['20612110'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['0612.11'], '2026-12-12', SUC)).toBeNull();
  });

  it('dos llaves distintas en un renglón: no elige ninguna; la misma repetida, sí', () => {
    expect(leerLlave(['061211 081211'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['061211', 'REF 061211'], '2026-12-12', SUC)?.sucursal).toBe('06');
  });

  it('las sucursales salen del dato: sin la 06 en la lista, 061211 no es llave', () => {
    expect(leerLlave(['061211'], '2026-12-12', new Set(['01']))).toBeNull();
  });
});

describe('[CB.132.1] esDepositoDeEfectivo y canalDelDeposito', () => {
  it('reconoce el efectivo de cada banco, y no el sobrante ni la devolución', () => {
    for (const c of ['DEPOSITO EN EFECTIVO', 'DEP.EFECTIVO REF0', 'Deposito en Efectivo por 1.00 mxn', 'DEPOSITO EFECTIVO PRACTIC/******4176', 'DEPOSITO EN EFECTIVO ATM']) {
      expect(esDepositoDeEfectivo(c)).toBe(true);
    }
    for (const c of ['SOBRANTE DE DEPOSITO EFECTIVO', 'DEV. DEPOSITO EN EFECTIVO', 'SPEI RECIBIDO', 'DEPOSITO CHEQUE BBVA/123', null]) {
      expect(esDepositoDeEfectivo(c)).toBe(false);
    }
  });

  it('el canal: Practicaja, cajero o ventanilla', () => {
    expect(canalDelDeposito('DEPOSITO EFECTIVO PRACTIC/******4176')).toBe('practicaja');
    expect(canalDelDeposito('DEPOSITO EN EFECTIVO ATM')).toBe('cajero');
    expect(canalDelDeposito('Deposito en efectivo en cajero Banorte.')).toBe('cajero');
    expect(canalDelDeposito('DEPOSITO EN EFECTIVO/1234567')).toBe('ventanilla');
  });
});
