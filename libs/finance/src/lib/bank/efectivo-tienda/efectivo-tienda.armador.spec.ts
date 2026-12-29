import { armarEfectivoTienda } from './efectivo-tienda.armador';
import type { CobroDeTienda, HechosEfectivoTienda, RenglonEfectivo } from './efectivo-tienda.query';

/**
 * `[CB.132.1]` La respuesta de «Efectivo de tienda». El testigo es el cobro que la tienda sigue tecleando: mientras
 * conviven, la llave tiene que decir la misma sucursal y el mismo día que ella eligió (ficha §8, pruebas).
 */
const renglon = (p: Partial<RenglonEfectivo>): RenglonEfectivo => ({
  id: 'l1', movimiento: null, banco: 'SANTANDER', cuenta: '2169', fecha: '2026-12-12', importe: 10_000, concepto: 'DEPOSITO EN EFECTIVO', referencia: '', ...p,
});
const cobro = (p: Partial<CobroDeTienda>): CobroDeTienda => ({
  sucursal: '06', folio: '0000900', cuenta: '2169', importe: 10_000, fecha: '2026-12-12', dias_venta: ['2026-12-11'], ...p,
});
const hechos = (p: Partial<HechosEfectivoTienda>): HechosEfectivoTienda => ({
  desde: '2026-12-01', hasta: '2026-12-31', descargaHasta: '2026-12-12', sucursales: new Set(['01', '06', '08']),
  renglones: [], arqueo: new Map(), cobros: [], ...p,
});

describe('[CB.132.1] armarEfectivoTienda', () => {
  it('sin llaves: todo es «sin llave», sin días y sin testigos (el estado de hoy)', () => {
    const d = armarEfectivoTienda(hechos({ renglones: [renglon({}), renglon({ id: 'l2', importe: 500 })] }));
    expect(d.resumen).toEqual({ depositos: 2, importe: 10_500, con_llave: 0, importe_con_llave: 0, dias_que_no_cuadran: 0, testigos_que_no_coinciden: 0 });
    expect(d.dias).toEqual([]);
    expect(d.depositos.every((x) => x.llave === null && x.testigo === null && x.cobros_candidatos === null)).toBe(true);
    expect(d.ventana_dias).toBe(7);
  });

  it('con llave y un solo cobro de la tienda en el mismo día: el testigo coincide', () => {
    const d = armarEfectivoTienda(hechos({
      renglones: [renglon({ concepto: 'DEPOSITO EN EFECTIVO', referencia: '0612119' })],
      arqueo: new Map([['06|2026-12-11', 10_000]]),
      cobros: [cobro({})],
    }));
    expect(d.depositos[0].llave).toEqual({ sucursal: '06', dia_venta: '2026-12-11', texto: '0612119' });
    expect(d.depositos[0].testigo).toEqual({ sucursal: '06', folio: '0000900', dias_venta: ['2026-12-11'], coincide: true });
    expect(d.dias).toEqual([{ sucursal: '06', dia_venta: '2026-12-11', depositado: 10_000, depositos: 1, efectivo_arqueo: 10_000, diferencia: 0 }]);
    expect(d.resumen.dias_que_no_cuadran).toBe(0);
  });

  it('el cobro de la tienda dice otro día: no coincide, y va primero', () => {
    const d = armarEfectivoTienda(hechos({
      renglones: [renglon({ id: 'sin', importe: 1 }), renglon({ id: 'ok', referencia: '0812115', cuenta: '506', importe: 7 }), renglon({ id: 'mal', referencia: '0612119' })],
      cobros: [cobro({ dias_venta: ['2026-12-10'] }), cobro({ sucursal: '08', folio: '1', cuenta: '506', importe: 7, dias_venta: ['2026-12-11'] })],
    }));
    expect(d.depositos.map((x) => x.renglon_banco)).toEqual(['mal', 'ok', 'sin']);
    expect(d.depositos[0].testigo?.coincide).toBe(false);
    expect(d.resumen.testigos_que_no_coinciden).toBe(1);
  });

  it('el cobro de otra cuenta, otro importe o a más de 3 días no es testigo', () => {
    const d = armarEfectivoTienda(hechos({
      renglones: [renglon({ referencia: '0612119' })],
      cobros: [cobro({ cuenta: '4176' }), cobro({ importe: 10_000.01 }), cobro({ fecha: '2026-12-16' })],
    }));
    expect(d.depositos[0].cobros_candidatos).toBe(0);
    expect(d.depositos[0].testigo).toBeNull();
  });

  it('dos cobros posibles: no elige testigo y lo dice', () => {
    const d = armarEfectivoTienda(hechos({ renglones: [renglon({ referencia: '0612119' })], cobros: [cobro({}), cobro({ folio: '0000901' })] }));
    expect(d.depositos[0].cobros_candidatos).toBe(2);
    expect(d.depositos[0].testigo).toBeNull();
  });

  it('los días: dos fichas del mismo día se suman; el que no es su arqueo o no tiene arqueo no cuadra y va primero', () => {
    const d = armarEfectivoTienda(hechos({
      renglones: [
        renglon({ id: 'a', referencia: '0612119', importe: 6_000 }), renglon({ id: 'b', referencia: '0612119', importe: 4_000 }),
        renglon({ id: 'c', referencia: '0612101', importe: 3_000 }), renglon({ id: 'd', referencia: '0112110', importe: 2_000 }),
      ],
      arqueo: new Map([['06|2026-12-11', 10_000], ['06|2026-12-10', 3_100]]),
    }));
    expect(d.dias.map((x) => [x.sucursal, x.dia_venta, x.depositado, x.efectivo_arqueo, x.diferencia])).toEqual([
      ['01', '2026-12-11', 2_000, null, null],
      ['06', '2026-12-10', 3_000, 3_100, -100],
      ['06', '2026-12-11', 10_000, 10_000, 0],
    ]);
    expect(d.resumen.dias_que_no_cuadran).toBe(2);
    expect(d.resumen.con_llave).toBe(4);
    expect(d.resumen.importe_con_llave).toBe(15_000);
  });

  it('el canal sale del concepto', () => {
    const d = armarEfectivoTienda(hechos({ renglones: [renglon({ concepto: 'DEPOSITO EFECTIVO PRACTIC/******4176' })] }));
    expect(d.depositos[0].canal).toBe('practicaja');
  });
});
