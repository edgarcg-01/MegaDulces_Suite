import { detalleDelCorteDeMas } from './cobros-terminal.motor';
import {
  cortesCobradosDeMas, type AplicacionLeida, type CobroDobleTerminal, type CorteLeido, type DepositoLeido, type EscritoDeLaSuite,
} from './depositos-terminal.query';

/**
 * `[CB.103.6]` El corte cobrado de más por la tarjeta que la Suite ya cobró. El caso es el de la 06 del 2-dic (medido el
 * 2026-12-09, después de cancelar sus cobros dobles): la tienda aplicó su depósito de efectivo al corte completo de las
 * cajas 1 y 2 —tarjeta incluida— encima de la tarjeta que la Suite ya les había aplicado, y mandó la tarjeta a la caja 3.
 */
const suite = (folio: string, aplicado: number): AplicacionLeida =>
  ({ doc: 'U-A-5', folio, clave: '4885', capturista: 'SUITE', referencia: `SUITE-DT-${folio}`, aplicado });
const tienda = (folio: string, aplicado: number, referencia = 'EFECTIVO'): AplicacionLeida =>
  ({ doc: 'U-A-5', folio, clave: '7133', capturista: '50LGVO', referencia, aplicado });
const corte = (folio: string, referencia: string, importe: number, aplicaciones: AplicacionLeida[], estatus = 'N'): CorteLeido =>
  ({ sucursal: '06', folio, referencia, importe, estatus, aplicaciones });

// Los tres cortes del 2-dic, tal como quedaron tras la cancelación.
const C210 = corte('0000210', 'Caja 2-113', 63523.26, [suite('0000547', 1712.31), tienda('0000550', 700), tienda('0000551', 960), tienda('0000552', 27790), tienda('0000553', 34073.26)]);
const C211 = corte('0000211', 'Caja 1-107', 105773.9, [suite('0000547', 19233.65), tienda('0000553', 105773.9)]);
const C212 = corte('0000212', 'Caja 3-104', 84602.04, [suite('0000545', 11375.03), suite('0000546', 2159.01), suite('0000547', 26103.55), tienda('0000553', 1472.84), tienda('0000554', 320), tienda('0000555', 1400.5)]);
const escritos: EscritoDeLaSuite[] = ['0000545', '0000546', '0000547'].map((folio) => ({ deposito: `d${folio}`, sucursal: '06', folio, diaVenta: '2026-12-02' }));

const doble = (folioTienda: string, folioSuite: string): CobroDobleTerminal => ({
  deposito: { id: `d${folioSuite}`, cuenta: '4885', fecha: '2026-12-03', importe: 1, terminal: 't', clase: 'CREDITO', movimiento: null } as DepositoLeido,
  sucursal: '06', diaVenta: '2026-12-02', folioSuite, cobrosTienda: [{ sucursal: '06', folio: folioTienda, importe: 1 }], regla: 'mismo_importe',
});

describe('[CB.103.6] cortesCobradosDeMas', () => {
  it('CONTROL: el caso de la 06 nombra las cajas 1 y 2, cada una por exactamente la tarjeta de la Suite; la 3 debe, no avisa', () => {
    const r = cortesCobradosDeMas({ cortes: [C210, C211, C212] }, escritos, []);
    expect(r.map((x) => [x.corte, x.deMas, x.tarjetaSuite])).toEqual([['0000210', 1712.31, 1712.31], ['0000211', 19233.65, 19233.65]]);
    expect(r[1]).toMatchObject({ referencia: 'Caja 1-107', importe: 105773.9, aplicado: 125007.55, foliosSuite: ['0000547'] });
    expect(r[1].deLaTienda).toEqual([{ doc: 'U-A-5', folio: '0000553', aplicado: 105773.9, referencia: 'EFECTIVO' }]);
  });

  it('el detalle dice cuánto, quién aplicó qué y qué hacer', () => {
    const [, x] = cortesCobradosDeMas({ cortes: [C210, C211] }, escritos, []);
    expect(detalleDelCorteDeMas(x)).toBe(
      'El corte 0000211 (Caja 1-107) de la 06 quedó cobrado de más por $19233.65: la Suite le aplicó $19233.65 de tarjeta '
      + '(U-A-5 0000547) y la tienda le aplicó U-A-5 0000553 por $105773.90, sobre un corte de $105773.90. '
      + 'Ahí la tienda debe aplicar sólo el efectivo, y lo que sobra, a la caja que quedó debiendo.');
  });

  it('lo de más se cuenta hasta la tarjeta de la Suite: lo que pase de eso no es de la tarjeta', () => {
    const c = corte('0000300', 'Caja 1-1', 1000, [suite('0000547', 100), tienda('0000900', 1500)]);
    expect(cortesCobradosDeMas({ cortes: [c] }, escritos, [])[0]).toMatchObject({ deMas: 100, aplicado: 1600 });
  });

  it('NEGATIVA: un corte en negativo SIN tarjeta de la Suite no es de este aviso', () => {
    const c = corte('0000301', 'Caja 1-2', 1000, [tienda('0000901', 1200)]);
    expect(cortesCobradosDeMas({ cortes: [c] }, escritos, [])).toEqual([]);
  });

  it('NEGATIVA: un corte que la Suite cobró y que no pasa de su importe no avisa (ni con un peso de redondeo)', () => {
    const justo = corte('0000302', 'Caja 1-3', 1000, [suite('0000547', 400), tienda('0000902', 600)]);
    const peso = corte('0000303', 'Caja 1-4', 1000, [suite('0000547', 400), tienda('0000903', 601)]);
    expect(cortesCobradosDeMas({ cortes: [justo, peso] }, escritos, [])).toEqual([]);
    const pesoYCentavo = corte('0000304', 'Caja 1-5', 1000, [suite('0000547', 400), tienda('0000904', 601.01)]);
    expect(cortesCobradosDeMas({ cortes: [pesoYCentavo] }, escritos, [])).toHaveLength(1);
  });

  it('un corte que ya explica un cobro doble del vigía no se repite aquí (lo arregla el cancelador)', () => {
    const conDoble = corte('0000212', 'Caja 3-104', 84602.04, [...C212.aplicaciones, tienda('0000557', 47049.51, 'TARJETA'), tienda('0000556', 2159.01), tienda('0000558', 11375.03)]);
    expect(cortesCobradosDeMas({ cortes: [conDoble] }, escritos, [])).toHaveLength(1);
    expect(cortesCobradosDeMas({ cortes: [conDoble] }, escritos, [doble('0000557', '0000547')])).toEqual([]);
  });

  it('lo de la Suite se reconoce también por su folio en la bitácora (sin la firma SUITE)', () => {
    const sinFirma = corte('0000305', 'Caja 1-6', 1000, [{ ...suite('0000547', 300), capturista: 'OTRO' }, tienda('0000905', 1000)]);
    expect(cortesCobradosDeMas({ cortes: [sinFirma] }, escritos, [])[0]).toMatchObject({ deMas: 300 });
    expect(cortesCobradosDeMas({ cortes: [sinFirma] }, [], [])).toEqual([]);
  });

  it('un corte cancelado no avisa', () => {
    const c = corte('0000306', 'Caja 1-7', 1000, [suite('0000547', 300), tienda('0000906', 1000)], 'C');
    expect(cortesCobradosDeMas({ cortes: [c] }, escritos, [])).toEqual([]);
  });
});
