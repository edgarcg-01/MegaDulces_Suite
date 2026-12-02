/**
 * `[ICR.Z1]` Las reglas puras del cuadre a cero (sin base). La integración contra Postgres está en
 * `inventory-count.cuadre-a-cero.it.spec.ts`; ésta corre en el CI de unidad, que es el que bloquea.
 */
import {
  esCuadreACero, ajusteContraLaFoto, ajusteAplicado, accionAjusta, necesitaSegundaFirma, firmaDelAjuste,
  causaValida, CAUSAS_DE_DIFERENCIA, CAUSAS_RAIZ, ACCIONES_DE_CAUSA, calificarRenglon, esSobranteSobreLibroNoPositivo,
} from './cuadre-a-cero';

describe('[ICR.Z1.1] a quién aplica', () => {
  it('todo folio full, sea cual sea el ritmo (decisión del PM, 2-dic); cíclico y nulo conservan la regla vieja', () => {
    for (const f of [{ type: 'full', ritmo: 'trimestral' }, { type: 'full', ritmo: 'adhoc' }, { type: 'full', ritmo: null }])
      expect(esCuadreACero(f)).toBe(true);
    for (const f of [{ type: 'cycle', ritmo: 'trimestral' }, { type: 'cycle', ritmo: 'adhoc' }, { type: null, ritmo: 'trimestral' }, null, undefined])
      expect(esCuadreACero(f)).toBe(false);
  });
});

describe('[ICR.Z1.9] el ajuste contra la foto', () => {
  it('negativo contado en 5 con foto −3 → +8; no contado (0) → +3; positivo no contado → −4', () => {
    expect(ajusteContraLaFoto(5, -3)).toBe(8);
    expect(ajusteContraLaFoto(0, -3)).toBe(3);
    expect(ajusteContraLaFoto(0, 4)).toBe(-4);
    expect(ajusteContraLaFoto(0.1 + 0.2, 0.3)).toBe(0); // tres decimales, sin basura de coma flotante
  });
});

describe('[ICR.Z1.8] la acción de la causa', () => {
  it('no ajustan: documento en Kepler y recuento; ajustan las demás', () => {
    expect(ajusteAplicado(-4, 'capturar_documento')).toBe(0);
    expect(ajusteAplicado(-1, 'no_ajusta_recuento')).toBe(0);
    for (const a of ['ajusta', 'ajusta_e_investiga', 'ajusta_y_corrige_factor'] as const) expect(ajusteAplicado(-3, a)).toBe(-3);
    expect(accionAjusta(null)).toBe(true);
  });
  it('el catálogo: códigos únicos, cada acción conocida, `otro` no vale en total y sí fuera', () => {
    const codes = CAUSAS_DE_DIFERENCIA.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of CAUSAS_DE_DIFERENCIA) expect(ACCIONES_DE_CAUSA).toContain(c.accion);
    expect(causaValida('otro', true)).toBe(false);
    expect(causaValida('otro', false)).toBe(true);
    expect(causaValida('se_lo_comio_el_perro', false)).toBe(false);
    expect(causaValida(null, false)).toBe(false);
    expect([...CAUSAS_RAIZ].sort()).toEqual(['DC', 'DP', 'EA', 'EC', 'ER', 'MR', 'PNI', 'TR', 'UB']);
    // Decisión del PM (2-dic): las cuatro que fijó.
    const accion = (code: string) => CAUSAS_DE_DIFERENCIA.find((c) => c.code === code)?.accion;
    expect(accion('merma')).toBe('ajusta_e_investiga');
    expect(accion('transferencia')).toBe('capturar_documento');
    expect(accion('recepcion')).toBe('capturar_documento');
    expect(accion('unidad_costo')).toBe('ajusta_y_corrige_factor');
    expect(accion('error_conteo')).toBe('no_ajusta_recuento');
    expect(accion('dentro_tolerancia')).toBe('ajusta');
    expect(accion('negativo_kepler')).toBe('ajusta');
  });
});

describe('[ICR.Z1.8] calificar con libro ≤ 0 (decisión del PM)', () => {
  it('full: libro ≤ 0 y contado > 0 → por verificar (aunque el umbral lo resolvería); contado 0 → negativo a lo contado', () => {
    expect(calificarRenglon({ type: 'full', libro: 0, contado: 4, umbralPct: 0 })).toMatchObject({ status: 'discrepancy', variance: 4 });
    expect(calificarRenglon({ type: 'full', libro: -2, contado: 3, umbralPct: 50 })).toMatchObject({ status: 'discrepancy', variance: 5 });
    expect(calificarRenglon({ type: 'full', libro: -3, contado: 0, umbralPct: 5 })).toEqual({
      status: 'resolved', final_qty: 0, variance: 3, reason_code: 'negativo_kepler', nota: expect.stringMatching(/Negativo de Kepler/) });
    expect(calificarRenglon({ type: 'full', libro: 0, contado: 0, umbralPct: 5 })).toMatchObject({ status: 'resolved', reason_code: null, variance: 0 });
  });
  it('CONTROL: cíclico y libro > 0 siguen la regla de siempre (count-back por umbral)', () => {
    expect(calificarRenglon({ type: 'cycle', libro: 0, contado: 4, umbralPct: 0 })).toMatchObject({ status: 'resolved', final_qty: 4 });
    expect(calificarRenglon({ type: 'full', libro: 10, contado: 8, umbralPct: 10 })).toMatchObject({ status: 'discrepancy' });
    expect(calificarRenglon({ type: 'full', libro: 10, contado: 9, umbralPct: 10 })).toMatchObject({ status: 'resolved', final_qty: 9 });
    expect(esSobranteSobreLibroNoPositivo('full', -1, 1)).toBe(true);
    expect(esSobranteSobreLibroNoPositivo('cycle', -1, 1)).toBe(false);
    expect(esSobranteSobreLibroNoPositivo('full', 1, 5)).toBe(false);
  });

  it('⭐ (integración) un total que se resuelve solo DENTRO de la tolerancia ya trae la causa `dentro_tolerancia`', () => {
    // La simulación: P8 libro 100, contado 102, tolerancia 5 % → +2 se resuelve solo y con su causa.
    expect(calificarRenglon({ type: 'full', libro: 100, contado: 102, umbralPct: 5 })).toMatchObject({
      status: 'resolved', final_qty: 102, variance: 2, reason_code: 'dentro_tolerancia',
    });
    expect(calificarRenglon({ type: 'full', libro: 10, contado: 9, umbralPct: 10 })).toMatchObject({ reason_code: 'dentro_tolerancia' });
  });

  it('⛔ NEGATIVA: sin diferencia, con umbral 0 (no hay tolerancia que invocar) o en un cíclico, NO se inventa la causa', () => {
    expect(calificarRenglon({ type: 'full', libro: 10, contado: 10, umbralPct: 5 })).toMatchObject({ status: 'resolved', reason_code: null });
    expect(calificarRenglon({ type: 'full', libro: 10, contado: 3, umbralPct: 0 })).toMatchObject({ status: 'resolved', reason_code: null });
    expect(calificarRenglon({ type: 'cycle', libro: 10, contado: 9, umbralPct: 10 })).toMatchObject({ status: 'resolved', reason_code: null });
    // Fuera de tolerancia sigue en discrepancia (recuento), sin causa.
    expect(calificarRenglon({ type: 'full', libro: 100, contado: 110, umbralPct: 5 })).toMatchObject({ status: 'discrepancy' });
  });
});

describe('[ICR.Z1.10] la segunda firma', () => {
  const sinDef = { estado: 'sin_definir', valor: 0, motivo: 'x' } as const;
  it('sin definir: todo ajuste con valor pide firma; sin ajuste no', () => {
    expect(necesitaSegundaFirma({ valor_abs: 0.01, sin_costo_con_ajuste: 0 }, sinDef)).toBe(true);
    expect(necesitaSegundaFirma({ valor_abs: 0, sin_costo_con_ajuste: 0 }, sinDef)).toBe(false);
  });
  it('⛔ un ajuste sin costo pide firma aunque el valor conocido esté debajo del umbral', () => {
    const u = { estado: 'definida', valor: 5000 } as const;
    expect(necesitaSegundaFirma({ valor_abs: 10, sin_costo_con_ajuste: 1 }, u)).toBe(true);
    expect(necesitaSegundaFirma({ valor_abs: 10, sin_costo_con_ajuste: 0 }, u)).toBe(false);
    expect(necesitaSegundaFirma({ valor_abs: 5000.01, sin_costo_con_ajuste: 0 }, u)).toBe(true);
  });
  it('la huella: no depende del orden, sí de la cantidad y de la causa', () => {
    const a = { id: 'a', final_qty: 5, expected_qty: -3, reason_code: 'encontrado' };
    const b = { id: 'b', final_qty: '0.000', expected_qty: 4, reason_code: 'no_encontrado_recuento' };
    expect(firmaDelAjuste([a, b])).toBe(firmaDelAjuste([b, a]));
    expect(firmaDelAjuste([a, { ...b, final_qty: 0 }])).toBe(firmaDelAjuste([a, b])); // '0.000' = 0
    expect(firmaDelAjuste([{ ...a, final_qty: 6 }, b])).not.toBe(firmaDelAjuste([a, b]));
    expect(firmaDelAjuste([{ ...a, reason_code: 'robo' }, b])).not.toBe(firmaDelAjuste([a, b]));
  });
});
