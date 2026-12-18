import { estadoPorQue } from './porques.util';

/** `[PQ.198]` El «por qué» del estado: lo que Compras no ha aprobado no se dice como si ya lo hubiera decidido. */
describe('[PQ.198] estadoPorQue — Compras lo tiene por aprobar', () => {
  const r = { estado: 'compras_lo_planeo' as const, falta: 4, falta_neta: 4, ya_pedido: 0, en_camino: 0 };

  it('todo por aprobar: dice que Compras todavía no lo aprueba', () => {
    expect(estadoPorQue({ ...r, planeado_compras: 2, planeado_por_aprobar: 2 }))
      .toBe('Le falta, y Compras lo planeó pero todavía no lo aprueba: no es un pedido en Kepler.');
  });

  it('NEGATIVA: con una parte aprobada, o sin el dato, el texto de siempre', () => {
    const deSiempre = 'Le falta, y Compras ya lo planeó, pero todavía no es un pedido en Kepler.';
    expect(estadoPorQue({ ...r, planeado_compras: 2, planeado_por_aprobar: 1 })).toBe(deSiempre);
    expect(estadoPorQue(r)).toBe(deSiempre);
  });
});
