import { TestBed } from '@angular/core/testing';

import { aFecha } from '../pages/depositos/depositos.ui';
import { RangoDeLlegadaComponent, rangoDeLaUrl, type RangoDeLlegada } from './rango-de-llegada.component';

/** `[CSU.51]` R1 — **Llegaron**: el rango que se pide al servidor, con su mismo tope. */
function montar(rango: RangoDeLlegada | null = null) {
  TestBed.configureTestingModule({ imports: [RangoDeLlegadaComponent] });
  const f = TestBed.createComponent(RangoDeLlegadaComponent), c = f.componentInstance, pedidos: RangoDeLlegada[] = [];
  f.componentRef.setInput('rango', rango);
  c.cambio.subscribe((r) => pedidos.push(r));
  return { c, pedidos };
}

describe('[CSU.51] los días que llegaron', () => {
  it('caben 62 días contando los dos extremos; uno más se avisa y no se pide', () => {
    const { c, pedidos } = montar();
    c.cambiar([aFecha('2026-10-01'), aFecha('2026-12-01')]);
    expect([pedidos, c.aviso()]).toEqual([[{ desde: '2026-10-01', hasta: '2026-12-01' }], '']);
    c.cambiar([aFecha('2026-10-01'), aFecha('2026-12-02')]);
    expect([pedidos.length, c.aviso()]).toEqual([1, 'Escoge 62 días o menos.']);
  });

  it('con un solo día tocado el rango es ese día, y pedir lo mismo no recarga', () => {
    const { c, pedidos } = montar({ desde: '2026-11-20', hasta: '2026-11-20' });
    c.cambiar([aFecha('2026-11-20')]);
    c.alCerrar();
    expect(pedidos).toEqual([]);
    c.cambiar([aFecha('2026-11-21')]);
    c.alCerrar();
    expect(pedidos).toEqual([{ desde: '2026-11-21', hasta: '2026-11-21' }]);
  });

  it('de la dirección sólo se toma un rango que exista y vaya en orden', () => {
    expect(rangoDeLaUrl('2026-11-20', '2026-11-21')).toEqual({ desde: '2026-11-20', hasta: '2026-11-21' });
    expect([rangoDeLaUrl('2026-11-21', '2026-11-20'), rangoDeLaUrl('ayer', '2026-11-20'), rangoDeLaUrl('2026-13-40', '2026-13-41'), rangoDeLaUrl(null, null)]).toEqual([null, null, null, null]);
  });
});
