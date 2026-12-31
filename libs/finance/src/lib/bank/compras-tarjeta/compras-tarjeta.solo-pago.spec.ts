import { marcaDeLaCompra, pagoDelCargo, proponerCompra, votos, type CompraTarjeta, type FacturaRecibida } from './compras-tarjeta.armador';
import { gastoPorPagar, QUIEN_SOLO_PAGO, type UsoDeFactura } from './compras-tarjeta.facturas';
import { antesDeEscribir, porQueNoSeEscribeSola, type FilaCompraKepler } from './compras-tarjeta.motor';
import type { CompraPropuesta } from './compras-tarjeta.query';

/** `[CB.116]` El gasto ya está en Kepler y sólo le falta el pago. Datos inventados: el repo es público. */
const UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001';
const MIA = marcaDeLaCompra('l1');
const compra = (o: Partial<CompraTarjeta> = {}): CompraTarjeta => ({
  id: 'l1', cuenta: '4166', fechaBanco: '2026-11-11', fechaCompra: '2026-11-10', fechaDe: 'concepto', importe: 500, rfc: 'GDC010101AB1', tarjeta: '1234', comercio: 'GASOLINERA DEL CENTRO', ...o,
});
const uso = (o: Partial<UsoDeFactura> = {}): UsoDeFactura => ({ via: 'suite', sucursal: '06', gasto: '0000100', solicitud: '0000200', importe: 500, acreedor: 'G0042', marca: null, pago: null, ...o });
const factura = (o: Partial<FacturaRecibida> = {}): FacturaRecibida => ({ uuid: UUID, rfc: 'GDC010101AB1', total: 500, fecha: '2026-11-10', serie: 'B', folio: '1001', forma_pago: '28', usos: [uso()], ...o });

describe('[CB.116] ¿a esta compra sólo le falta el pago?', () => {
  it('⭐ sí: un gasto vivo, del mismo acreedor, por el mismo importe y sin abonos', () => {
    expect(gastoPorPagar(compra(), 'G0042', factura(), MIA)).toEqual({ sucursal: '06', solicitud: '0000200', gasto: '0000100' });
  });
  it('⛔ no se paga solo si no es seguro que sea el suyo', () => {
    const casos: [string, FacturaRecibida, string | null][] = [
      ['otro importe (el IVA sumado dos veces)', factura({ usos: [uso({ importe: 580 })] }), 'G0042'],
      ['ya pagado', factura({ usos: [uso({ pago: '0000300', abonos: [{ importe: 500, suite: false }] })] }), 'G0042'],
      ['con un abono', factura({ usos: [uso({ abonos: [{ importe: 100, suite: false }] })] }), 'G0042'],
      ['lo escribió la tarjeta para otra compra', factura({ usos: [uso({ de_tarjeta: true })] }), 'G0042'],
      ['todavía sin gasto', factura({ usos: [uso({ gasto: null })] }), 'G0042'],
      ['sin su solicitud', factura({ usos: [uso({ solicitud: null })] }), 'G0042'],
      ['de otro acreedor', factura({ usos: [uso({ acreedor: 'G0099' })] }), 'G0042'],
      ['sin saber el acreedor', factura(), null],
      ['dos gastos por la misma factura', factura({ usos: [uso(), uso({ gasto: '0000101', solicitud: '0000201' })] }), 'G0042'],
      ['ningún gasto', factura({ usos: [] }), 'G0042'],
    ];
    expect(casos.filter(([, f, a]) => gastoPorPagar(compra(), a, f, MIA)).map(([n]) => n)).toEqual([]);
  });

  describe('las casetas: un gasto por la factura entera, un pago por cruce', () => {
    const L = { caseta: 'LAS LOMAS', dia: '2026-11-10', importe: 116 };
    const cruces = [L, L, { caseta: 'EL LLANO', dia: '2026-11-12', importe: 232 }];
    const c = compra({ comercio: 'PZA COBRO LAS LOMAS', importe: 116 });
    const con = (abonos: UsoDeFactura['abonos'], total = 464): FacturaRecibida => factura({ total, cruces, usos: [uso({ importe: 464, abonos })] });
    it('⭐ se abona el cruce de la compra, haya o no otros cruces pagados', () => {
      expect(gastoPorPagar(c, 'G0042', con([]), MIA)).toMatchObject({ gasto: '0000100' });
      expect(gastoPorPagar(c, 'G0042', con([{ importe: 232, suite: false }]), MIA)).toMatchObject({ gasto: '0000100' });
    });
    it('⛔ si una persona ya abonó ese importe, puede ser el de este cruce: no se paga otra vez', () => {
      expect(gastoPorPagar(c, 'G0042', con([{ importe: 116, suite: false }]), MIA)).toBeNull();
    });
    it('el que registró la Suite es de otra compra: el segundo cruce igual sí se paga, el tercero no existe', () => {
      expect(gastoPorPagar(c, 'G0042', con([{ importe: 116, suite: true }]), MIA)).toMatchObject({ gasto: '0000100' });
      expect(gastoPorPagar(c, 'G0042', con([{ importe: 116, suite: true }, { importe: 116, suite: true }]), MIA)).toBeNull();
    });
    it('⛔ sin saldo que alcance, o si el gasto no es por la factura entera, no', () => {
      expect(gastoPorPagar(c, 'G0042', con([{ importe: 400, suite: false }]), MIA)).toBeNull();
      expect(gastoPorPagar(c, 'G0042', con([], 500), MIA)).toBeNull();
    });
  });
});

describe('[CB.116] la propuesta, el pago y la pasada', () => {
  const proponer = (f: FacturaRecibida) => proponerCompra(compra(), {
    sucursalDeTarjeta: votos([{ llave: '1234', valor: '00' }]), acreedorDeRfc: votos([{ llave: 'GDC010101AB1', valor: 'G0042' }]), factura: { estado: 'una', factura: f }, anteriores: [],
  });
  it('la propuesta lleva el gasto que se va a pagar, y sigue diciendo que ya existe', () => {
    const p = proponer(factura());
    expect(p.pago_de_gasto).toEqual({ sucursal: '06', solicitud: '0000200', gasto: '0000100' });
    expect(p.gasto_previo).toMatch(/ya está en Kepler con el gasto 06-0000100/);
    expect(proponer(factura({ usos: [] })).pago_de_gasto ?? null).toBeNull();
  });
  it('el pago es el del banco: su día, su importe, su cuenta', () => {
    expect(pagoDelCargo(compra(), 'BANBAJIO')).toMatchObject({ fecha: '2026-11-11', referencia: 'TARJETA', importe: 500, banco: 'BANBAJIO', cuenta: '4166' });
  });

  const cp = (o: Partial<CompraPropuesta> = {}): CompraPropuesta => ({
    id: 'l1', cuenta: '4166', banco: 'BANBAJIO', fecha_banco: '2026-11-11', importe: 500, estado: 'por_confirmar', motivo: null, kepler_pago: null, compra: compra(), propuesta: proponer(factura()), ...o,
  } as CompraPropuesta);
  const fila = (o: Partial<FilaCompraKepler> = {}): FilaCompraKepler => ({
    id: 'f1', statement_line_id: 'l1', status: 'confirmada', kepler_branch: '06', amount: 500, kepler_solicitud: '0000200', kepler_gasto: '0000100', kepler_pagos: [], confirmed_by_name: QUIEN_SOLO_PAGO, ...o,
  } as unknown as FilaCompraKepler);
  it('⛔ si alguien ya registró el pago, se cede: no se paga dos veces ni queda «en duda»', () => {
    expect(antesDeEscribir(fila(), cp())).toBeNull();
    expect(antesDeEscribir(fila(), cp({ estado: 'ya_en_kepler', motivo: 'pago 0000300' }))).toMatchObject({ estado: 'cedido' });
    // CONTROL: la que escribió su propio gasto sigue siendo una duda.
    expect(antesDeEscribir(fila({ confirmed_by_name: 'persona-de-finanzas' } as Partial<FilaCompraKepler>), cp({ estado: 'ya_en_kepler', motivo: 'pago 0000300' }))).toMatchObject({ estado: 'en_duda' });
  });

  type Ctx = Parameters<typeof porQueNoSeEscribeSola>[2];
  const ctx = (o: Partial<Ctx> = {}): Ctx => ({ automatico: true, interruptores: new Map([['06', { encendida: true, tope_dia: 10 }]]), cuentas: new Map([['4166', '2026-11-01']]), hoy: '2026-12-31', ...o } as Ctx);
  it('manda el interruptor de la sucursal donde está el gasto, no el de la tarjeta', () => {
    expect(porQueNoSeEscribeSola(cp(), factura(), ctx())).toBeNull();
    expect(porQueNoSeEscribeSola(cp(), factura(), ctx({ interruptores: new Map([['00', { encendida: true, tope_dia: 10 }]]) } as Partial<Ctx>))).toBe('sucursal_apagada');
  });
  it('⛔ y no se registra solo con lo automático apagado, si es vieja, sin factura o con la factura frenada', () => {
    expect(porQueNoSeEscribeSola(cp(), factura(), ctx({ automatico: false }))).toBe('apagada');
    expect(porQueNoSeEscribeSola(cp(), factura(), ctx({ hoy: '2027-03-31' }))).toBe('vieja');
    expect(porQueNoSeEscribeSola(cp(), null, ctx())).toBe('no_pasa');
    expect(porQueNoSeEscribeSola(cp(), factura({ freno: 'Es S01, sin efectos fiscales' }), ctx())).toBe('factura_frenada');
  });
});
