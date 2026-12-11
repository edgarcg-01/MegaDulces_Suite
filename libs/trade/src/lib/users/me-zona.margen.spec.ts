import { margenDelBloque, type Medida } from './me-zona';

/**
 * `[AUD-DAT.41]` El margen de un bloque de «Mi trabajo» se calcula sobre la venta QUE TIENE COSTO en
 * las unidades del costo, y la cobertura en las unidades de `monto`. En rutas difieren: el costo
 * estándar no lleva impuestos y `monto` es la venta con impuestos.
 */
const m = (x: Partial<Medida>): Medida => ({ monto: null, comparado: null, ultima: null, ...x });

describe('[AUD-DAT.41] margenDelBloque', () => {
  it('tiendas, sin venta_cc_monto: margen y cobertura salen de la misma venta, como antes', () => {
    const r = margenDelBloque([m({ costo: 80, venta_con_costo: 100 }), m({ costo: 20, venta_con_costo: 25 })], 250);
    expect(r.margen_pct).toBeCloseTo((125 - 100) / 125, 10);
    expect(r.margen_cobertura).toBeCloseTo(125 / 250, 10);
  });

  it('rutas: el margen sobre el subtotal sin impuestos, la cobertura sobre la venta con impuestos', () => {
    // Un día: subtotal 100, venta con IVA 16 % = 116, costo 82; monto del bloque 232 (dos días, uno sin costo).
    const r = margenDelBloque([m({ costo: 82, venta_con_costo: 100, venta_cc_monto: 116 })], 232);
    expect(r.margen_pct).toBeCloseTo(0.18, 10); // contra la venta con impuestos habría dado 29.3 %
    expect(r.margen_cobertura).toBeCloseTo(0.5, 10); // contra el subtotal habría dado 43.1 %
  });

  it('una ruta sin costo usable no tira las que sí traen: se suma lo medido', () => {
    const r = margenDelBloque(
      [m({ costo: 82, venta_con_costo: 100, venta_cc_monto: 116 }), m({ costo: null, venta_con_costo: null, venta_cc_monto: null })],
      232,
    );
    expect(r.margen_pct).toBeCloseTo(0.18, 10);
    expect(r.margen_cobertura).toBeCloseTo(0.5, 10);
  });

  it('sin costo en ninguna fila: null, nunca 100 % ni 0', () => {
    const r = margenDelBloque([m({ costo: null, venta_con_costo: null, venta_cc_monto: null })], 232);
    expect(r.margen_pct).toBeNull();
    expect(r.margen_cobertura).toBeNull();
  });

  it('sin monto medido: la cobertura es null, el margen se publica', () => {
    const r = margenDelBloque([m({ costo: 82, venta_con_costo: 100, venta_cc_monto: 116 })], null);
    expect(r.margen_pct).toBeCloseTo(0.18, 10);
    expect(r.margen_cobertura).toBeNull();
  });
});
