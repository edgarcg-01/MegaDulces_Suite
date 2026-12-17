import { cobroYaEnKepler } from '@megadulces/contracts';
import { armarCobrosClientes, cobroDelDepositoEnKepler, pendientesPorCliente } from './cobros-clientes.armado';
import type { HechosCobrosClientes } from './cobros-clientes.query';

/**
 * `[CAU.4.1]` El depósito a mano que Crédito ya tecleó en Kepler se dice y ya no espera a nadie.
 *
 * Medido el 2026-12-17 en la bandeja de 30 días: de 31 depósitos «sin factura exacta», 26 ya tenían en Kepler un cobro
 * de su cliente por el mismo importe; la bandeja los mostraba como pendientes. La regla es la misma que ya apagaba
 * «Repartir» (`[CAU.4.5]`): cualquiera de sus cuentas, el mismo importe al centavo, desde 3 días antes del depósito.
 */
const hechos = (cobros: HechosCobrosClientes['cobros']): HechosCobrosClientes => ({
  depositos: [{ line_key: 'M1', fecha: '2026-12-08', importe: 640, textos: ['SPEI RECIBIDO MD06C1001'] }],
  clientes: [{ sucursal: '06', codigo: 'C1001' }],
  facturas: [
    { sucursal: '06', cliente: 'C1001', folio: '0000951', doc_code: 'UD0801', importe: 1500, saldo: 1500, fecha: '2026-12-01', vencimiento: null, aplicaciones: [] },
    { sucursal: '06', cliente: 'C1001', folio: '0000960', doc_code: 'UD0801', importe: 900, saldo: 900, fecha: '2026-12-02', vencimiento: null, aplicaciones: [] },
  ],
  cobros,
  cartera_al: '2026-12-14T08:00',
});
const cobro = (o: Partial<HechosCobrosClientes['cobros'][number]> = {}) => ({
  sucursal: '06', folio: '0000700', cliente: 'C1001', total: 640, fecha_pago: '2026-12-09', forma_pago: '03', facturas: ['0000951'], ...o,
});

describe('[CAU.4.1] el depósito a mano que Kepler ya tiene', () => {
  it('se marca «coincide» con su cobro, sin contarse entre los testigos de las listas', () => {
    const r = armarCobrosClientes(hechos([cobro()]), '2026-12-08', '2026-12-08');
    const m = r.renglones.find((x) => x.renglon_banco === 'M1');
    expect(m).toMatchObject({ estado: 'a_mano', motivo: 'sin_factura_exacta', testigo: 'coincide' });
    expect(m?.cobro_kepler?.folio).toBe('0000700');
    expect(r.resumen.testigo.coincide).toBe(0);
    expect(cobroYaEnKepler(m!)).toBe(true);
  });

  it('ya no espera a Crédito: no se cuenta por repartir', () => {
    const r = armarCobrosClientes(hechos([cobro()]), '2026-12-08', '2026-12-08');
    const reparte = (x: (typeof r.renglones)[number]) => (cobroYaEnKepler(x) ? [] : [{ sucursal: '06', cliente: 'C1001', nombre: null }]);
    expect(pendientesPorCliente(r.renglones, reparte)).toEqual([]);
  });

  it('sin ese cobro sigue a mano y sin testigo: otro importe, otro cliente o de antes del depósito', () => {
    for (const k of [cobro({ total: 640.01 }), cobro({ cliente: 'C2002' }), cobro({ fecha_pago: '2026-12-04' })]) {
      const m = armarCobrosClientes(hechos([k]), '2026-12-08', '2026-12-08').renglones.find((x) => x.renglon_banco === 'M1');
      expect(m).toMatchObject({ estado: 'a_mano', testigo: null, cobro_kepler: null });
      expect(cobroYaEnKepler(m!)).toBe(false);
    }
  });

  it('el cobro de cualquiera de sus cuentas cuenta: el banco no trae sucursal', () => {
    const k = cobroDelDepositoEnKepler(
      { cuentas: [{ sucursal: '01', cliente: 'c1001 ' }, { sucursal: '06', cliente: 'C1001' }], importe: 640, fecha_banco: '2026-12-08' },
      [cobro({ sucursal: '01', folio: '0000123', fecha_pago: '2026-12-05' })],
    );
    expect(k?.folio).toBe('0000123');
  });
});
