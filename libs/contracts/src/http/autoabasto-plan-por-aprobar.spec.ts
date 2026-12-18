import {
  armarRenglon, bloqueoDelRenglon, motivoNoEnviable, planTodoPorAprobar, surteDe,
  type EntradaRenglon, type EscaleraUnidades,
} from './autoabasto-pedido.contract';

/**
 * `[PQ.198]` En Autoabasto, «Compras lo planeó» juntaba lo que Compras todavía no aprueba con lo aprobado.
 * Lo por aprobar no es una decisión: se dice aparte. Lo aprobado sigue diciendo «Compras ya lo planeó».
 *
 * Prueba negativa hecha al escribirla: con `planTodoPorAprobar` devolviendo siempre `false`, «todo por
 * aprobar» se pone en rojo; con `>= plan` cambiado por `> 0`, se pone en rojo «una parte aprobada».
 */
const cajaDe12: EscaleraUnidades = { unit_base: 'PZA', u2_label: 'CJA', u3_label: null, f2: 12, f3: null, is_weight: false };
const entrada = (p: Partial<EntradaRenglon> = {}): EntradaRenglon => ({
  product_id: 'p-1', sku: '70056', nombre: 'MAZAPÁN', venta_30d: 10, existencia: 1, objetivo: 3,
  falta: 2, falta_base: 24, caja_factor: 12, costo_base: 1.5, rung_veredicto: null, posicion: 'bajo_minimo',
  viene: null, planeado_compras: 2, pedido_sucursal: 0, escalera: cajaDe12, ajuste: null,
  surte: surteDe('transfer', '01', 'prov-1', 'DULCES SA'), ...p,
});

describe('[PQ.198] Autoabasto separa lo que Compras tiene por aprobar', () => {
  it('todo el plan por aprobar: el renglón lo dice y no se puede mandar', () => {
    const { linea } = armarRenglon(entrada({ planeado_por_aprobar: 2 }));
    expect(linea).toMatchObject({ estado: 'compras_lo_planeo', planeado_compras: 2, planeado_por_aprobar: 2 });
    expect(planTodoPorAprobar(linea)).toBe(true);
    expect(motivoNoEnviable(linea)).toBe('Compras lo tiene por aprobar');
    expect(bloqueoDelRenglon(linea)?.clase).toBe('terminal');
  });

  it('NEGATIVA: una parte ya aprobada sigue diciendo «Compras ya lo planeó»', () => {
    const { linea } = armarRenglon(entrada({ planeado_por_aprobar: 1 }));
    expect(planTodoPorAprobar(linea)).toBe(false);
    expect(motivoNoEnviable(linea)).toBe('Compras ya lo planeó');
  });

  it('NEGATIVA: todo aprobado (0 por aprobar) dice «Compras ya lo planeó»', () => {
    const { linea } = armarRenglon(entrada({ planeado_por_aprobar: 0 }));
    expect(motivoNoEnviable(linea)).toBe('Compras ya lo planeó');
  });

  it('sin el dato (una respuesta anterior) se lee como antes y el renglón no inventa el campo', () => {
    const { linea } = armarRenglon(entrada());
    expect('planeado_por_aprobar' in linea).toBe(false);
    expect(planTodoPorAprobar(linea)).toBe(false);
    expect(motivoNoEnviable(linea)).toBe('Compras ya lo planeó');
  });

  it('NEGATIVA: sin plan, «por aprobar» no aplica aunque llegue el dato', () => {
    expect(planTodoPorAprobar({ planeado_compras: 0, planeado_por_aprobar: 0 })).toBe(false);
  });
});
