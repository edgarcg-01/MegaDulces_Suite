import { diaDeVentaDelTexto } from '../bank/comisiones-kepler/comisiones-kepler.armador';
import {
  ABONO, CAPTURISTA_SUITE, CUENTA_BANCOS, CUENTA_CLIENTES, REFERENCIA_MAX,
  armarCobro, conceptoDeTerminal, referenciaDeCobroTerminal, tablaDePoliza, type FacturaDelCobro, type PeticionCobro,
} from './cobro.armador';

/**
 * `[CC.33]` Lo que decide un cobro antes de tocar Kepler. **Cada guarda con su prueba negativa** (regla 12): la
 * que impide el error y el control que demuestra que la guarda no está siempre en rojo.
 *
 * El caso de arriba es el real: el depósito de $15,539.63 del 2026-11-23 que paga, al centavo, la factura
 * `8-1-0001446` del cliente `C3065` en Canindo — el que se escribió a mano como `06/U-A-7/0000900`.
 */
const F = (folio: string, monto: number, saldo = monto) => ({ tipo: 8, serie: 1, folio, monto, saldo });
const P = (over: Partial<PeticionCobro> = {}): PeticionCobro => ({
  sucursal: '06', cliente: 'C3065', nombre: 'CLIENTE DE PRUEBA', referencia: 'SUITE-CC-abc123',
  fecha: '2026-11-23', hora: '09:00', caja: '30004', facturas: [F('0001446', 15539.63)], ...over,
});

describe('[CC.33] armarCobro', () => {
  it('el caso real: una factura al centavo', () => {
    const r = armarCobro(P());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.total).toBe(15539.63);
    expect(r.valor.facturas).toBe(1);
    expect(r.valor.kdm1['c67']).toBe(CAPTURISTA_SUITE);
    expect(r.valor.kdue['c29']).toBe(ABONO);
    expect(r.valor.kdm5).toHaveLength(1);
  });

  it('⭐ la fecha es la del DEPÓSITO, y la póliza es la de ESE mes', () => {
    const r = armarCobro(P({ fecha: '2026-11-23' }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.kdm1['c9']).toBe('2026-11-23');   // no la de hoy
    expect(r.valor.tablaPoliza).toBe('kdc22611');
    expect(tablaDePoliza('2027-01-05')).toBe('kdc22701');  // el control: otro mes, otra tabla
  });

  it('⭐ la póliza CUADRA: el mismo total a bancos y a clientes, uno cargo y otro abono', () => {
    const r = armarCobro(P());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [cliente, banco] = r.valor.poliza;
    expect(banco.cuenta).toBe(CUENTA_BANCOS);
    expect(cliente.cuenta).toBe(CUENTA_CLIENTES);
    expect(banco.campos['c5']).toBe(cliente.campos['c5']);
    expect(banco.campos['c4']).not.toBe(cliente.campos['c4']);
  });

  it('varias facturas: suma, numera y conserva cada monto', () => {
    const r = armarCobro(P({ facturas: [F('A', 300), F('B', 200.5)] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.total).toBe(500.5);
    expect(r.valor.kdm5.map((x) => x['c7'])).toEqual([1, 2]);
    expect(r.valor.kdm5.map((x) => x['c12'])).toEqual([300, 200.5]);
    expect(r.valor.poliza[2].campos['c5']).toBe(500.5);
  });

  it('⛔ NUNCA abona más de lo que la factura debe hoy', () => {
    const de_mas = armarCobro(P({ facturas: [F('0001446', 200, 150)] }));
    expect(de_mas.ok).toBe(false);
    if (!de_mas.ok) expect(de_mas.motivo).toContain('no deja saldo a favor');
    expect(armarCobro(P({ facturas: [F('0001446', 150, 150)] })).ok).toBe(true);   // el control: justo, sí
  });

  it('⛔ la misma factura dos veces se rechaza', () => {
    const r = armarCobro(P({ facturas: [F('X', 100), F('X', 50)] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('dos veces');
    expect(armarCobro(P({ facturas: [F('X', 100), F('Y', 50)] })).ok).toBe(true);  // el control
  });

  it('⛔ sin caja NO se inventa una', () => {
    const r = armarCobro(P({ caja: '   ' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('no se inventa');
    expect(armarCobro(P({ caja: '30004' })).ok).toBe(true);                        // el control
  });

  it('⛔ la referencia tiene que caber en kdm1.c11', () => {
    expect(armarCobro(P({ referencia: 'x'.repeat(REFERENCIA_MAX + 1) })).ok).toBe(false);
    expect(armarCobro(P({ referencia: 'x'.repeat(REFERENCIA_MAX) })).ok).toBe(true);   // el control
    expect(armarCobro(P({ referencia: '  ' })).ok).toBe(false);
  });

  it('⛔ fecha y hora mal formadas se rechazan', () => {
    expect(armarCobro(P({ fecha: '23/11/2026' })).ok).toBe(false);
    expect(armarCobro(P({ hora: '9:00' })).ok).toBe(false);
    expect(armarCobro(P({ fecha: '2026-11-23', hora: '09:00' })).ok).toBe(true);   // el control
  });

  it('⛔ sin facturas, o con montos que no son números, no arma nada', () => {
    expect(armarCobro(P({ facturas: [] })).ok).toBe(false);
    expect(armarCobro(P({ facturas: [F('X', 0, 100)] })).ok).toBe(false);
    expect(armarCobro(P({ facturas: [F('X', Number.NaN, 100)] })).ok).toBe(false);
    expect(armarCobro(P({ facturas: [F('X', -5, 100)] })).ok).toBe(false);
  });

  it('⛔⛔ el plan DICE que no timbra, para que nadie lo suponga', () => {
    const r = armarCobro(P());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.timbra).toBe(false);
  });

  it('el concepto de la póliza se corta, no truena', () => {
    const r = armarCobro(P({ nombre: 'N'.repeat(120) }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.poliza.map((x) => String(x.campos['c6']).length)).toEqual([40, 40]);
  });
});

/**
 * `[CC.35]` La quinta tabla: la ficha del CFDI que a nuestro cobro le faltaba y por la que Kepler se negaba
 * a abrirlo. ⛔ Lo que estas pruebas defienden es que **nunca escribamos un dato fiscal que no es nuestro**.
 */
describe('[CC.35] la ficha del CFDI', () => {
  const F = (folio: string, monto: number, saldo = monto) => ({ tipo: 8, serie: 1, folio, monto, saldo });
  const P = (over = {}) => ({
    sucursal: '06', cliente: 'C3065', nombre: 'CLIENTE', referencia: 'SUITE-CC-abc',
    fecha: '2026-11-23', hora: '09:00', caja: '30004', facturas: [F('0001446', 100)], ...over,
  });

  it('con ficha previa del cliente: nace CREADA y en versión 4.0', () => {
    const r = armarCobro(P({ hayFichaPrevia: true }));
    expect(r.ok).toBe(true);
    if (!r.ok || !r.valor.cfdi) throw new Error('debía traer ficha');
    expect(r.valor.cfdi.campos['c15']).toBe('4.0');
    expect(r.valor.cfdi.campos['c4']).toBe(1);     // creada
    expect(r.valor.cfdi.campos['c5']).toBe(0);     // sin timbrar
    expect(r.valor.cfdi.campos['c6']).toBe('2026-11-23');
  });

  it('⛔ sin ficha previa NO se inventa una: los datos fiscales del cliente no salen de otro', () => {
    expect(armarCobro(P({ hayFichaPrevia: false })).ok && armarCobro(P({ hayFichaPrevia: false })).ok).toBe(true);
    const r = armarCobro(P({ hayFichaPrevia: false }));
    if (!r.ok) throw new Error('el cobro igual se arma');
    expect(r.valor.cfdi).toBeNull();
    const sin = armarCobro(P());
    if (!sin.ok) throw new Error('sin la bandera tampoco');
    expect(sin.valor.cfdi).toBeNull();            // el control: por omisión, no hay ficha
  });

  it('⛔⛔ el folio fiscal y los sellos SIEMPRE se vacían: eso lo pone el PAC', () => {
    const r = armarCobro(P({ hayFichaPrevia: true }));
    if (!r.ok || !r.valor.cfdi) throw new Error('debía traer ficha');
    for (const col of ['c54', 'c46', 'c47', 'c51', 'c66']) {
      expect(r.valor.cfdi.vaciar).toContain(col);
    }
    // Y ninguna de esas columnas se escribe con valor desde el armador (el control).
    for (const col of r.valor.cfdi.vaciar) {
      expect(r.valor.cfdi.campos[col]).toBeUndefined();
    }
  });
});

/**
 * `[CC.37]` La póliza de un cobro, como la deja Kepler: **un abono `115` por documento** y el cargo `102` con la
 * referencia del cobro. Medido en noviembre: 1,023 de 1,023 `U-A-7` (405 con varias facturas) y 1,876 de 1,876 `U-A-5`.
 */
describe('[CC.37] un abono 115 por documento', () => {
  it('varias facturas: un cargo por el total y un abono por factura, con su monto', () => {
    const r = armarCobro(P({ facturas: [F('A', 300), F('B', 200.5)] }));
    if (!r.ok) throw new Error(r.motivo);
    expect(r.valor.poliza.map((x) => [x.cuenta, x.campos['c4'], x.campos['c5']])).toEqual([
      [CUENTA_CLIENTES, 'A', 300], [CUENTA_CLIENTES, 'A', 200.5], [CUENTA_BANCOS, 'C', 500.5],
    ]);
    // El multiconjunto de abonos es el de kdm5.c12: es lo que se midió en Kepler.
    expect(r.valor.poliza.slice(0, -1).map((x) => x.campos['c5'])).toEqual(r.valor.kdm5.map((x) => x['c12']));
  });

  it('el control: una factura, dos renglones', () => {
    const r = armarCobro(P());
    if (!r.ok) throw new Error(r.motivo);
    expect(r.valor.poliza).toHaveLength(2);
  });

  /**
   * `[CB.103]` Medido en noviembre (los dos tipos, 100 %): los abonos son los renglones 1…n en el orden de `kdm5` y el
   * cargo el n+1; `c9` repite el importe de `c5`. Clonados sin fijarlos, salían con los de la plantilla.
   */
  it('⭐ el renglón (c10) y el importe repetido (c9), como los deja Kepler', () => {
    const r = armarCobro(P({ facturas: [F('A', 300), F('B', 200.5), F('C', 10)] }));
    if (!r.ok) throw new Error(r.motivo);
    expect(r.valor.poliza.map((x) => [x.campos['c10'], x.cuenta, x.campos['c9']])).toEqual([
      [1, CUENTA_CLIENTES, 300], [2, CUENTA_CLIENTES, 200.5], [3, CUENTA_CLIENTES, 10], [4, CUENTA_BANCOS, 510.5],
    ]);
    expect(r.valor.poliza.every((x) => x.campos['c9'] === x.campos['c5'])).toBe(true);
    // El abono del renglón k es la aplicación k (kdm5.c7 = k), con su importe.
    expect(r.valor.kdm5.map((x) => [x['c7'], x['c12']])).toEqual(r.valor.poliza.slice(0, -1).map((x) => [x.campos['c10'], x.campos['c5']]));
  });

  it('⭐ c7: el cargo lleva la referencia del cobro; en el U-A-7, los abonos el folio', () => {
    const r = armarCobro(P({ facturas: [F('A', 300), F('B', 200.5)] }));
    if (!r.ok) throw new Error(r.motivo);
    expect(r.valor.poliza.map((x) => x.c7)).toEqual(['folio', 'folio', 'referencia']);
    expect(r.valor.poliza.every((x) => x.campos['c23'] === undefined)).toBe(true);   // el U-A-7 no decide c23
  });
});

/** `[CC.36]` Kepler no tiene disparadores: lo que la póliza suma a `kdc126` lo escribe quien escribe la póliza. */
describe('[CC.36] los movimientos de kdc126', () => {
  it('U-A-7: la 102 sube su cargo y la 115 su abono, por el total, en el mes del depósito', () => {
    const r = armarCobro(P({ facturas: [F('A', 300), F('B', 200.5)] }));
    if (!r.ok) throw new Error(r.motivo);
    expect(r.valor.kdc126).toEqual({
      mes: 11,
      movimientos: [{ cuenta: '102', cargo: 500.5, abono: 0 }, { cuenta: '115', cargo: 0, abono: 500.5 }],
    });
  });

  it('el control: otro mes, otras columnas', () => {
    const r = armarCobro(P({ fecha: '2027-01-05' }));
    if (!r.ok) throw new Error(r.motivo);
    expect(r.valor.kdc126.mes).toBe(1);
  });
});

/**
 * `[CB.102.1]` El cobro de la venta con tarjeta (`U-A-5`), con el mismo armador. Datos inventados: la terminal, la
 * cuenta, la caja y los cortes no son de ninguna sucursal real.
 */
describe('[CB.102.1] el cobro de terminal U-A-5', () => {
  const C = (folio: string, ref: string, monto: number, saldo = monto): FacturaDelCobro =>
    ({ tipo: 23, serie: 1, folio, monto, saldo, referencia: ref });
  const T = (over: Partial<PeticionCobro> = {}): PeticionCobro => ({
    tipo: 5, sucursal: '01', cliente: 'CONTADO', nombre: 'CLIENTE CONTADO', referencia: 'SUITE-DT-abc123',
    fecha: '2026-11-16', hora: '10:15', caja: '20003', cuenta: '9001', diaVenta: '2026-11-14',
    facturas: [C('0000050', 'Caja 1-50', 900.25), C('0000051', 'Caja 2-51', 600.25, 800)], ...over,
  });

  it('CONTROL: un depósito que cobra dos cortes del día', () => {
    const r = armarCobro(T());
    if (!r.ok) throw new Error(r.motivo);
    const v = r.valor;
    expect(v.tipo).toBe(5);
    expect(v.total).toBe(1500.5);
    expect(v.kdm1).toMatchObject({ c9: '2026-11-16', c10: 'CONTADO', c11: 'SUITE-DT-abc123', c12: '20003', c24: 'VTA DEL 14-11-26', c45: '9001' });
    expect(v.kdue).toMatchObject({ c18: '20003', c22: '9001', c11: 1500.5, c17: 1500.5, c29: ABONO });
    expect(v.kdm5.map((x) => [x['c9'], x['c10'], x['c11'], x['c12'], x['c14']])).toEqual([
      [23, 1, '0000050', 900.25, 'Caja 1-50'], [23, 1, '0000051', 600.25, 'Caja 2-51'],
    ]);
    expect(v.poliza.map((x) => [x.cuenta, x.campos['c4'], x.campos['c5'], x.c7, x.campos['c23']])).toEqual([
      ['115', 'A', 900.25, 'referencia', 'S'], ['115', 'A', 600.25, 'referencia', 'S'], ['102', 'C', 1500.5, 'referencia', 'S'],
    ]);
    expect(v.kdc126.movimientos).toEqual([{ cuenta: '102', cargo: 1500.5, abono: 0 }, { cuenta: '115', cargo: 0, abono: 1500.5 }]);
    expect(v.cfdi).toBeNull();
    expect(v.tablaPoliza).toBe('kdc22611');
  });

  it('⭐⭐ la frontera con [CB.62]: el concepto que escribimos, su lector lo fecha en el día de venta', () => {
    for (const [fecha, diaVenta] of [['2026-11-16', '2026-11-14'], ['2026-12-01', '2026-11-28'], ['2027-01-02', '2026-12-31']]) {
      const r = armarCobro(T({ fecha, diaVenta }));
      if (!r.ok) throw new Error(r.motivo);
      expect(diaDeVentaDelTexto(String(r.valor.kdm1['c24']), fecha)).toBe(diaVenta);
    }
    expect(conceptoDeTerminal('2026-12-31')).toBe('VTA DEL 31-12-26');
  });

  it('⛔ un día de venta fuera de la ventana de [CB.62] (1 a 7 días) se niega: la comisión no lo leería', () => {
    expect(armarCobro(T({ diaVenta: '2026-11-16' })).ok).toBe(false);   // el mismo día del depósito
    expect(armarCobro(T({ diaVenta: '2026-11-08' })).ok).toBe(false);   // 8 días antes
    expect(armarCobro(T({ diaVenta: '2026-11-09' })).ok).toBe(true);    // el control: 7 días
    expect(armarCobro(T({ diaVenta: '2026-11-15' })).ok).toBe(true);    // el control: 1 día
    expect(armarCobro(T({ diaVenta: '14/11/2026' })).ok).toBe(false);
    expect(armarCobro(T({ diaVenta: undefined })).ok).toBe(false);
  });

  it('⛔ sin la cuenta de la terminal NO se inventa una', () => {
    const r = armarCobro(T({ cuenta: '  ' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toContain('no se inventa');
    expect(armarCobro(T({ cuenta: '9001' })).ok).toBe(true);           // el control
  });

  it('⛔ sólo se aplica a cortes D-23-1, y cada corte trae su referencia', () => {
    expect(armarCobro(T({ facturas: [{ tipo: 8, serie: 1, folio: 'X', monto: 10, saldo: 10, referencia: 'Caja 1-1' }] })).ok).toBe(false);
    expect(armarCobro(T({ facturas: [{ tipo: 23, serie: 2, folio: 'X', monto: 10, saldo: 10, referencia: 'Caja 1-1' }] })).ok).toBe(false);
    expect(armarCobro(T({ facturas: [C('X', '  ', 10)] })).ok).toBe(false);
    expect(armarCobro(T({ facturas: [C('X', 'C'.repeat(REFERENCIA_MAX + 1), 10)] })).ok).toBe(false);
    expect(armarCobro(T({ facturas: [C('X', 'Caja 1-1', 10)] })).ok).toBe(true);   // el control
  });

  it('⛔ a un corte no se le abona más de lo que debe hoy', () => {
    expect(armarCobro(T({ facturas: [C('X', 'Caja 1-1', 100.01, 100)] })).ok).toBe(false);
    expect(armarCobro(T({ facturas: [C('X', 'Caja 1-1', 100, 100)] })).ok).toBe(true);   // el control
  });

  it('⛔ un U-A-5 no lleva CFDI: con ficha previa se niega en vez de clonarla', () => {
    expect(armarCobro(T({ hayFichaPrevia: true })).ok).toBe(false);
    expect(armarCobro(T({ hayFichaPrevia: false })).ok).toBe(true);     // el control
  });

  it('el U-A-7 queda como estaba: sin concepto, cuenta, ni c23, y c14 es la referencia del cobro', () => {
    const r = armarCobro(P());
    if (!r.ok) throw new Error(r.motivo);
    expect(r.valor.tipo).toBe(7);
    expect(r.valor.kdm1['c24']).toBeUndefined();
    expect(r.valor.kdm1['c45']).toBeUndefined();
    expect(r.valor.kdue['c18']).toBeUndefined();
    expect(r.valor.kdm5[0]['c14']).toBe('SUITE-CC-abc123');
  });

  it('⛔ un tipo que no se sabe armar se niega', () => {
    expect(armarCobro(T({ tipo: 6 as unknown as 5 })).ok).toBe(false);
  });

  it('el día de captura va a kdm1.c68; de omisión, el del depósito', () => {
    const con = armarCobro(T({ capturado: '2026-11-19' }));
    const sin = armarCobro(T());
    if (!con.ok || !sin.ok) throw new Error('debían armarse');
    expect(con.valor.kdm1['c68']).toBe('2026-11-19');
    expect(sin.valor.kdm1['c68']).toBe('2026-11-16');
    expect(armarCobro(T({ capturado: '19/11/2026' })).ok).toBe(false);
  });
});

/** `[CB.103]` Lo que el escritor del cobro de terminal le pide al armador. */
describe('[CB.103] la referencia del U-A-5 y el año de kdc126', () => {
  it('la referencia sale del renglón del banco: cabe en kdm1.c11, es estable y distingue', () => {
    const a = referenciaDeCobroTerminal('renglon-1');
    expect(a).toMatch(/^SUITE-DT-[0-9a-f]{11}$/);
    expect(a.length).toBeLessThanOrEqual(REFERENCIA_MAX);
    expect(referenciaDeCobroTerminal('renglon-1')).toBe(a);              // un reintento encuentra lo escrito
    expect(referenciaDeCobroTerminal('renglon-2')).not.toBe(a);          // el control: otro renglón, otra
  });

  it('⛔ un cobro de otro año no se escribe: kdc126 acumula el año en curso', () => {
    expect(armarCobro(P({ fecha: '2026-12-30', capturado: '2027-01-02' })).ok).toBe(false);
    expect(armarCobro(P({ fecha: '2026-12-30', capturado: '2026-12-31' })).ok).toBe(true);   // el control
  });
});
