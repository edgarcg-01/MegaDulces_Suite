import { canalDelDeposito, digitoVerificador, esDepositoDeEfectivo, leerLlave, referenciaDeTienda, VENTANA_LLAVE_DIAS } from './efectivo-tienda.llave';

/**
 * `[CB.132.1]` La llave del efectivo de tienda (DEF1 a, D2, y **D7** firmada el 2026-12-26: siete dígitos `SSMMDDV`).
 * Los conceptos son los de la descarga real (medidos el 2026-12-10 y el 2026-12-26, dígitos cambiados): la llave tiene
 * que salir donde la tienda la tecleó y en ningún otro número del renglón.
 */
const SUC = new Set(['00', '01', '02', '03', '04', '05', '06', '07', '08']);

describe('[CB.132.1] digitoVerificador y referenciaDeTienda', () => {
  it('arma la referencia de siete dígitos que la tienda teclea', () => {
    expect(referenciaDeTienda('06', '2026-12-11')).toBe('0612119');
    expect(referenciaDeTienda('01', '2026-12-11')).toBe('0112110');
    expect(referenciaDeTienda('08', '2026-12-11')).toBe('0812115');
    expect(referenciaDeTienda('06', '2027-01-05')).toBe('0601054');
  });

  it('lo que arma, se lee: las ocho tiendas, ida y vuelta', () => {
    for (const suc of ['01', '02', '03', '04', '05', '06', '07', '08']) {
      const ref = referenciaDeTienda(suc, '2026-12-11');
      expect(ref).toHaveLength(7);
      expect(leerLlave([ref], '2026-12-12', SUC)).toEqual({ sucursal: suc, dia_venta: '2026-12-11', texto: ref });
    }
  });

  it('⛔ prueba negativa del verificador: ningún dedazo de un dígito, ni transposición de vecinos, es llave', () => {
    const base = '061211';
    const v = digitoVerificador(base);
    let probados = 0;
    for (let i = 0; i < 6; i++) {
      for (let d = 0; d <= 9; d++) {
        if (Number(base[i]) === d) continue;
        probados++;
        expect(digitoVerificador(base.slice(0, i) + d + base.slice(i + 1))).not.toBe(v);
      }
    }
    expect(probados).toBe(54); // que la prueba no se salte sola
    let transpuestas = 0;
    for (let i = 0; i < 5; i++) {
      if (base[i] === base[i + 1]) continue;
      transpuestas++;
      expect(digitoVerificador(base.slice(0, i) + base[i + 1] + base[i] + base.slice(i + 2))).not.toBe(v);
    }
    expect(transpuestas).toBe(4);
  });

  it('⛔ y el dedazo tampoco pasa por el lector: 0612119 es la venta del 11, y el 12 tecleado mal no es llave', () => {
    expect(leerLlave(['0612119'], '2026-12-12', SUC)?.dia_venta).toBe('2026-12-11');
    expect(leerLlave(['0612129'], '2026-12-12', SUC)).toBeNull(); // quiso decir 0612127
    expect(leerLlave(['0612110'], '2026-12-12', SUC)).toBeNull(); // verificador cambiado
  });
});

describe('[CB.132.1] leerLlave', () => {
  it('lee la llave de siete dígitos: sucursal y día de venta', () => {
    expect(leerLlave(['DEPOSITO EN EFECTIVO/0612119'], '2026-12-12', SUC)).toEqual({ sucursal: '06', dia_venta: '2026-12-11', texto: '0612119' });
  });

  it('la encuentra en la referencia si el concepto no la trae', () => {
    expect(leerLlave(['DEPOSITO EN EFECTIVO', '0812099'], '2026-12-10', SUC)?.sucursal).toBe('08');
  });

  it('dentro del texto de cada banco: BanBajío, Banorte, Banamex y Practicaja', () => {
    expect(leerLlave(['Deposito en Efectivo por 8,923.00 mxn 0312082 | Recibo # 21279038270'], '2026-12-09', SUC)?.texto).toBe('0312082');
    expect(leerLlave(['DEP.EFECTIVO REF0612085 NSC20261208000000006431IDND8493'], '2026-12-09', SUC)?.texto).toBe('0612085');
    expect(leerLlave(['Depósito de efectivo Sucursal: 123 Referencia Númerica: 0112078 Referencia Alfanúmerica: Autorización: 12345678'], '2026-12-08', SUC)?.texto).toBe('0112078');
    expect(leerLlave(['DEPOSITO EFECTIVO PRACTIC/******4176 0812081 6522 FOLIO:7986'], '2026-12-09', SUC)?.dia_venta).toBe('2026-12-08');
  });

  it('el día de venta puede ser el mismo día del depósito y hasta 7 días antes, no 8 ni uno futuro', () => {
    expect(VENTANA_LLAVE_DIAS).toBe(7);
    expect(leerLlave(['0612127'], '2026-12-12', SUC)?.dia_venta).toBe('2026-12-12');
    expect(leerLlave(['0612051'], '2026-12-12', SUC)?.dia_venta).toBe('2026-12-05');
    expect(leerLlave(['0612044'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['0612135'], '2026-12-12', SUC)).toBeNull();
  });

  it('cruza el año: la venta del 30 de diciembre depositada el 2 de enero', () => {
    expect(leerLlave(['0512301'], '2027-01-02', SUC)?.dia_venta).toBe('2026-12-30');
  });

  it('no son llave: el código C de 4 dígitos, el REF0 de Banorte, una fecha imposible, una sucursal que no existe', () => {
    expect(leerLlave(['DEPOSITO EN EFECTIVO/1234567890C2052'], '2026-12-10', SUC)).toBeNull();
    expect(leerLlave(['DEP.EFECTIVO REF0 NSC20261208000000006431IDND8493'], '2026-12-09', SUC)).toBeNull();
    expect(leerLlave(['DEP.EFECTIVO REF061208512345 NSC1'], '2026-12-09', SUC)).toBeNull();
    expect(leerLlave(['0613323'], '2026-12-12', SUC)).toBeNull(); // mes 13
    expect(leerLlave(['0611319'], '2026-12-02', SUC)).toBeNull(); // 31 de noviembre
    expect(leerLlave(['0912113'], '2026-12-12', SUC)).toBeNull(); // la 09 no existe
  });

  it('⛔ la llave vieja de SEIS dígitos ya no vale: hay que teclear el verificador', () => {
    expect(leerLlave(['061211'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['DEPOSITO EN EFECTIVO/061211'], '2026-12-12', SUC)).toBeNull();
  });

  it('los siete dígitos van solos: pegados a otro dígito no cuentan', () => {
    expect(leerLlave(['20612119'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['06121190'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['06121.19'], '2026-12-12', SUC)).toBeNull();
  });

  it('dos llaves distintas en un renglón: no elige ninguna; la misma repetida, sí', () => {
    expect(leerLlave(['0612119 0812115'], '2026-12-12', SUC)).toBeNull();
    expect(leerLlave(['0612119', 'REF 0612119'], '2026-12-12', SUC)?.sucursal).toBe('06');
  });

  it('las sucursales salen del dato: sin la 06 en la lista, 0612119 no es llave', () => {
    expect(leerLlave(['0612119'], '2026-12-12', new Set(['01']))).toBeNull();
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
