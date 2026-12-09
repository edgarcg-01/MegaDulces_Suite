import type { TurnoArqueo } from './detector';
import { cortesCobradosDeMas, type AplicacionLeida, type CorteLeido, type EscritoDeLaSuite } from './depositos-terminal.query';
import { detalleDeLaReasignacion, planDeReasignacion } from './reasignar-corte-de-mas';

/**
 * `[CB.103.7]` El plan de la corrección del corte cobrado de más. Los cortes son los de la 06 del 2 y 3 de diciembre, tal
 * como quedaron tras cancelar sus cobros dobles (medido en prod, sólo lectura, 2026-12-09). Cada regla con su CONTROL y
 * su NEGATIVA.
 */
const suite = (folio: string, aplicado: number): AplicacionLeida =>
  ({ doc: 'U-A-5', folio, clave: '4885', capturista: 'SUITE', referencia: `SUITE-DT-${folio}`, aplicado });
const tienda = (folio: string, aplicado: number, doc = 'U-A-5'): AplicacionLeida =>
  ({ doc, folio, clave: '7133', capturista: '50LGVO', referencia: 'EFECTIVO', aplicado });
const corte = (folio: string, referencia: string, importe: number, aplicaciones: AplicacionLeida[], estatus = 'N'): CorteLeido =>
  ({ sucursal: '06', folio, referencia, importe, estatus, aplicaciones });
const turno = (dia: string, caja: string, folio: string): TurnoArqueo => ({ sucursal: '06', dia, caja, folio, tarjeta: 1, cerrado: true });

const D2 = '2026-12-02';
const D3 = '2026-12-03';
const C210 = corte('0000210', 'Caja 2-113', 63523.26, [suite('0000547', 1712.31), tienda('0000550', 700), tienda('0000551', 960), tienda('0000552', 27790), tienda('0000553', 34073.26)]);
const C211 = corte('0000211', 'Caja 1-107', 105773.9, [suite('0000547', 19233.65), tienda('0000553', 105773.9)]);
const C212 = corte('0000212', 'Caja 3-104', 84602.04, [suite('0000545', 11375.03), suite('0000546', 2159.01), suite('0000547', 26103.55), tienda('0000553', 1472.84), tienda('0000554', 320), tienda('0000555', 1400.5)]);
const C213 = corte('0000213', 'Caja 2-114', 86350.48, [suite('0000549', 3965.35), tienda('0000559', 3060), tienda('0000560', 83290.48)]);
const C214 = corte('0000214', 'Caja 1-108', 86274.61, [suite('0000548', 6063.6), suite('0000549', 19779.05), tienda('0000560', 4982.91), tienda('0000561', 1200), tienda('0000562', 38710), tienda('0000563', 2934)]);
const C215 = corte('0000215', 'Caja 3-105', 43826.61, [suite('0000549', 2932.25), tienda('0000560', 43826.61)]);
const TURNOS = [turno(D2, '2', '113'), turno(D2, '1', '107'), turno(D2, '3', '104'), turno(D3, '2', '114'), turno(D3, '1', '108'), turno(D3, '3', '105')];
const ESCRITOS: EscritoDeLaSuite[] = ['0000545', '0000546', '0000547', '0000548', '0000549'].map((folio) => ({ deposito: `d${folio}`, sucursal: '06', folio, diaVenta: D2 }));

const plan = (cortes: CorteLeido[], turnos = TURNOS) => planDeReasignacion(cortesCobradosDeMas({ cortes }, ESCRITOS, []), { cortes, turnos });

describe('[CB.103.7] planDeReasignacion: lo que sobra va a la caja del mismo día que debe, con el MISMO cobro de la tienda', () => {
  it('CONTROL: los cuatro cortes de la 06 se corrigen; los dos del 2-dic van a la 3-104 y los dos del 3-dic a la 1-108', () => {
    const r = plan([C210, C211, C212, C213, C214, C215]);
    expect(r.sinPlan).toEqual([]);
    expect(r.reasignar.map((x) => [x.desde.corte, x.folioTienda, x.monto, x.hacia.corte, x.diaVenta])).toEqual([
      ['0000210', '0000553', 1712.31, '0000212', D2],
      ['0000211', '0000553', 19233.65, '0000212', D2],
      ['0000213', '0000560', 3965.35, '0000214', D3],
      ['0000215', '0000560', 2932.25, '0000214', D3],
    ]);
  });

  it('cada plan parte de lo que dejó el anterior: el segundo del 2-dic encuentra la 3-104 con lo que ya le movió el primero', () => {
    const [a, b] = plan([C210, C211, C212]).reasignar;
    expect(a.desde).toEqual({ corte: '0000210', referencia: 'Caja 2-113', aplicado: 34073.26 });
    expect(a.hacia).toEqual({ corte: '0000212', referencia: 'Caja 3-104', aplicado: 1472.84 });
    expect(b.desde).toEqual({ corte: '0000211', referencia: 'Caja 1-107', aplicado: 105773.9 });
    expect(b.hacia.aplicado).toBe(3185.15); // 1,472.84 + 1,712.31
  });

  it('el detalle dice cuánto, de qué cobro, a qué caja y cómo quedaron las dos aplicaciones', () => {
    const [, b] = plan([C210, C211, C212]).reasignar;
    expect(detalleDeLaReasignacion(b)).toBe(
      'Corte 0000211 (Caja 1-107) de la 06: la Suite movió $19233.65 del U-A-5 0000553 de la tienda a la caja Caja 3-104 '
      + '(corte 0000212) del 2026-12-02, que quedó debiendo (aplicado $105773.90→$86540.25 y $3185.15→$22418.80).');
  });

  it('NEGATIVA: si la caja que debe NO tiene aplicado el mismo cobro, no se le inventa una aplicación', () => {
    const sin553 = corte('0000212', 'Caja 3-104', 84602.04, [suite('0000545', 11375.03), tienda('0000554', 320)]);
    const r = plan([C211, sin553]);
    expect(r.reasignar).toEqual([]);
    expect(r.sinPlan).toEqual([{ sucursal: '06', corte: '0000211', motivo: 'ninguna caja de ese día que deba lo que sobra tiene aplicado el mismo cobro de la tienda' }]);
  });

  it('NEGATIVA: si la caja destino debe menos de lo que sobra, no se corrige a medias', () => {
    const debePoco = corte('0000212', 'Caja 3-104', 20000, [suite('0000545', 11375.03), tienda('0000553', 1472.84)]); // debe 7,152.13
    expect(plan([C211, debePoco]).reasignar).toEqual([]);
  });

  it('NEGATIVA: dos cajas posibles del mismo día con el mismo cobro: no se adivina', () => {
    const otra = corte('0000216', 'Caja 4-1', 50000, [tienda('0000553', 100)]);
    const r = plan([C211, C212, otra], [...TURNOS, turno(D2, '4', '1')]);
    expect(r.reasignar).toEqual([]);
    expect(r.sinPlan[0].motivo).toBe('2 cajas de ese día podrían recibir lo que sobra: no se adivina cuál');
  });

  it('NEGATIVA: una caja de OTRO día, aunque deba y tenga el mismo cobro, no recibe nada', () => {
    const r = plan([C211, C212], [turno(D2, '1', '107'), turno(D3, '3', '104')]);
    expect(r.reasignar).toEqual([]);
  });

  it('NEGATIVA: una caja cancelada no recibe nada', () => {
    const cancelada = { ...C212, estatus: 'C' };
    expect(plan([C211, cancelada]).reasignar).toEqual([]);
  });

  it('NEGATIVA: si el cobro de la tienda tiene aplicado al corte de más menos de lo que sobra, no se mueve', () => {
    const poco = corte('0000211', 'Caja 1-107', 105773.9, [suite('0000547', 19233.65), tienda('0000553', 1000), tienda('0000570', 104773.9)]);
    expect(plan([poco, C212]).reasignar).toEqual([]);
  });

  it('NEGATIVA: sin el día del corte en el arqueo, no se corrige', () => {
    const r = plan([C211, C212], [turno(D2, '3', '104')]);
    expect(r.sinPlan).toEqual([{ sucursal: '06', corte: '0000211', motivo: 'el arqueo no dice de qué día es el corte' }]);
  });
});
