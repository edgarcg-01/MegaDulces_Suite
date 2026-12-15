import { armarCobrosClientes } from './cobros-clientes.armado';
import type { HechosCobrosClientes } from './cobros-clientes.query';

const hechos = (o: Partial<HechosCobrosClientes> = {}): HechosCobrosClientes => ({
  depositos: [
    { line_key: 'L1', fecha: '2026-12-08', importe: 1500, textos: ['SPEI RECIBIDO PAGO MD06C1001'] },
    { line_key: 'L2', fecha: '2026-12-08', importe: 77, textos: ['SPEI RECIBIDO NOMINA'] },
    { line_key: 'L3', fecha: '2026-12-08', importe: 640, textos: ['SPEI RECIBIDO MD06C1001'] },
  ],
  clientes: [{ sucursal: '06', codigo: 'C1001' }],
  facturas: [
    // La persona ya la saldó el día 9: la cartera dice cero hoy, pero el día del depósito debía 1500.
    { sucursal: '06', cliente: 'C1001', folio: '0000951', doc_code: 'UD0801', importe: 1500, saldo: 0, fecha: '2026-12-01', vencimiento: null, aplicaciones: [{ fecha: '2026-12-09', monto: 1500 }] },
    { sucursal: '06', cliente: 'C1001', folio: '0000960', doc_code: 'UD0801', importe: 900, saldo: 900, fecha: '2026-12-02', vencimiento: null, aplicaciones: [] },
  ],
  cobros: [{ sucursal: '06', folio: '0000671', cliente: 'C1001', total: 1500, fecha_pago: '2026-12-09', forma_pago: '03', facturas: ['0000951'] }],
  cartera_al: '2026-12-14T08:00',
  ...o,
});

describe('armarCobrosClientes', () => {
  it('propone con el saldo que la factura tenía el día del depósito y lo atestigua con el cobro de la persona', () => {
    const r = armarCobrosClientes(hechos(), '2026-12-08', '2026-12-08');
    const l1 = r.renglones.find((x) => x.renglon_banco === 'L1');
    expect(l1).toMatchObject({ estado: 'lista', sucursal: '06', cliente: 'C1001', forma_pago: '03', testigo: 'coincide' });
    expect(l1?.factura?.folio).toBe('0000951');
    expect(l1?.cobro_kepler?.folio).toBe('0000671');
  });

  it('los sin_referencia se cuentan pero no se muestran', () => {
    const r = armarCobrosClientes(hechos(), '2026-12-08', '2026-12-08');
    expect(r.depositos).toBe(3);
    expect(r.resumen.a_mano.sin_referencia).toBe(1);
    expect(r.renglones.some((x) => x.renglon_banco === 'L2')).toBe(false);
  });

  it('el a mano con cliente reconocido se muestra con su cuenta y su motivo', () => {
    const r = armarCobrosClientes(hechos(), '2026-12-08', '2026-12-08');
    expect(r.renglones.find((x) => x.renglon_banco === 'L3')).toMatchObject({ estado: 'a_mano', motivo: 'sin_factura_exacta', sucursal: '06', cliente: 'C1001', testigo: null });
    expect(r.resumen).toMatchObject({ listas: 1, testigo: { coincide: 1, otra_factura: 0, otro_cliente: 0, sin_cobro: 0 } });
  });

  it('sin cobro en Kepler, la lista queda como lo que la Suite cobraría primero', () => {
    const r = armarCobrosClientes(hechos({ cobros: [] }), '2026-12-08', '2026-12-08');
    expect(r.renglones.find((x) => x.renglon_banco === 'L1')).toMatchObject({ testigo: 'sin_cobro', cobro_kepler: null });
  });

  it('[CAU.1.4] cada cuenta lleva el nombre de la ficha de SU sucursal; sin nombre, null (nunca el código)', () => {
    const r = armarCobrosClientes(hechos({
      clientes: [{ sucursal: '06', codigo: 'C1001', nombre: 'ABARROTES LUPITA' }, { sucursal: '08', codigo: 'C1001', nombre: 'OTRA PERSONA' }],
    }), '2026-12-08', '2026-12-08');
    const l1 = r.renglones.find((x) => x.renglon_banco === 'L1');
    expect(l1?.cliente_nombre).toBe('ABARROTES LUPITA');
    expect(l1?.cuentas).toEqual([{ sucursal: '06', cliente: 'C1001', nombre: 'ABARROTES LUPITA' }]);
    expect(r.renglones.find((x) => x.renglon_banco === 'L3')?.cliente_nombre).toBe('ABARROTES LUPITA');
    const sinNombre = armarCobrosClientes(hechos(), '2026-12-08', '2026-12-08');
    expect(sinNombre.renglones.find((x) => x.renglon_banco === 'L1')?.cliente_nombre).toBeNull();
  });

  it('una factura emitida después del depósito no se le propone', () => {
    const r = armarCobrosClientes(hechos({
      facturas: [{ sucursal: '06', cliente: 'C1001', folio: '0000999', doc_code: 'UD0801', importe: 1500, saldo: 1500, fecha: '2026-12-10', vencimiento: null, aplicaciones: [] }],
    }), '2026-12-08', '2026-12-08');
    expect(r.renglones.find((x) => x.renglon_banco === 'L1')).toMatchObject({ estado: 'a_mano', motivo: 'sin_factura_exacta' });
  });
});
