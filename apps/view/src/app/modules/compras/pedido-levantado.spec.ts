import { escaleraUnidades, rechazoUnidadLevantada } from '@megadulces/contracts';
import { levantadaEnMesa, unidadesDelPlan } from './pedido-levantado';
import { basePorPaquete, porCaja } from './pedido-redondeo';

/** `[PQ.197]` Los esperados salen de DT31/DT32 y de la cuenta a mano de cada caso. */
describe('[PQ.197] en qué se levantó un traspaso de la mesa', () => {
  const esc = escaleraUnidades({ u1: 'PAQ', u2: 'DSP', u3: 'CJA', f2: 6, f3: 24, uxc: 24 });
  const igual = { mayor: 24, cajaDestino: 24 };

  it('⭐ 9 cajas son 9 CJA, no 216 paquetes', () => {
    expect(levantadaEnMesa(9, 24, esc, igual)).toEqual({ cantidad: 9, unidad: 'CJA', factor: 24 });
  });
  it('24 tecleado en paquetes sigue siendo 24 PAQ aunque complete la caja', () => {
    expect(levantadaEnMesa(1, 1, esc, igual)).toEqual({ cantidad: 24, unidad: 'PAQ', factor: 1 });
  });
  it('3 displays de 6 son 3 DSP', () => {
    expect(levantadaEnMesa(0.75, 6, esc, igual)).toEqual({ cantidad: 3, unidad: 'DSP', factor: 6 });
  });
  it('todo entero tecleado vuelve entero: de 1 a 200 en cajas de 7, 12, 24 y 96', () => {
    for (const uxc of [7, 12, 24, 96]) {
      const e = escaleraUnidades({ u1: 'PZA', u3: 'CJA', f3: uxc, uxc });
      for (let n = 1; n <= 200; n++) {
        expect(levantadaEnMesa(n / porCaja(1, { mayor: uxc, cajaDestino: uxc }), 1, e, { mayor: uxc, cajaDestino: uxc }).cantidad).toBe(n);
      }
    }
  });
  it('⛔ media caja sigue siendo fracción: no se redondea ni se cambia de unidad sola (DT32)', () => {
    const u = levantadaEnMesa(1.5, 24, esc, igual);
    expect(u).toEqual({ cantidad: 1.5, unidad: 'CJA', factor: 24 });
    expect(rechazoUnidadLevantada(u)).toBe('fraccion');
  });

  describe('la caja de la red es de 24 y la de la sucursal, de 12', () => {
    const c = { mayor: 24, cajaDestino: 12 };
    it('en cajas: 5 son 5, y la caja es la suya', () => {
      expect(porCaja(24, c)).toBe(1);
      expect(levantadaEnMesa(5, 24, esc, c)).toEqual({ cantidad: 5, unidad: 'CJA', factor: 12 });
    });
    it('⭐ en paquetes: 24 tecleados son DOS cajas suyas, y salen 24', () => {
      const cajas = 24 / porCaja(1, c);
      expect(cajas).toBe(2);
      const u = levantadaEnMesa(cajas, 1, esc, c);
      expect(u).toEqual({ cantidad: 24, unidad: 'PAQ', factor: 1 });
      expect(rechazoUnidadLevantada(u, { cajas, piezasPorCaja: 12 })).toBeNull();
    });
  });

  it('el paquete de la tabla de traspasos: 4 por caja de 16 son de 4', () => {
    expect(basePorPaquete(16, 4)).toBe(4);
    expect(basePorPaquete(16, null)).toBe(16);
  });
  it('kilos: 2.5 KG vale', () => {
    const e = escaleraUnidades({ u1: 'KG', u3: 'BTO', f3: 20, uxc: 20 });
    const c = { mayor: 20, cajaDestino: 20 };
    const u = levantadaEnMesa(2.5 / porCaja(1, c), 1, e, c);
    expect(u).toEqual({ cantidad: 2.5, unidad: 'KG', factor: 1 });
    expect(rechazoUnidadLevantada(u)).toBeNull();
  });
  it('un artículo de una sola unidad va en ella', () => {
    expect(levantadaEnMesa(7, 1, escaleraUnidades({ u1: 'PZA', uxc: 1 }), { mayor: 1, cajaDestino: 1 })).toEqual({ cantidad: 7, unidad: 'PZA', factor: 1 });
  });
  it('sin rótulo en Kepler no se manda vacío', () => {
    const e = escaleraUnidades({ uxc: 24 });
    expect(levantadaEnMesa(2, 24, e, igual).unidad).toBe('CJA');
    expect(levantadaEnMesa(2, 1, e, igual).unidad).toBe('PZ');
    expect(levantadaEnMesa(2, 6, e, igual).unidad).toBe('PAQ');
  });
});

describe('[PQ.197] el plan dice en qué unidad salen los traspasos', () => {
  it('de más a menos, con la abreviatura de la pantalla', () => {
    expect(unidadesDelPlan(['PAQ', 'CJA', 'CJA', 'CJA', null])).toBe('3 en cj · 1 en paq');
  });
  it('sin ninguna, nada que decir', () => expect(unidadesDelPlan([undefined, null])).toBe(''));
});
