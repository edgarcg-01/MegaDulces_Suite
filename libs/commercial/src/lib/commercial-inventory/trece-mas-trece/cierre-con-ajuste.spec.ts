import { CLASES_QUE_AJUSTAN, TOPE_SIN_CONFIRMAR, decidirAlCierre, diferenciaRelativa, elegirLectura, factoresDeEmpaque, unidadSospechosa, type LecturaDelModelo } from './cierre-con-ajuste';

/** `[ICR.13+13.O15]` La regla del cierre: sólo lo confirmado mueve Kepler (Edgar, 2026-12-08). */
const m = (o: Partial<LecturaDelModelo>): LecturaDelModelo => ({ cajon: 'aceptado', por: null, contado: 10, final: 10, pendientes: [], ...o });
const p = (kepler: number | null, modelo: LecturaDelModelo | null, extra: { sin_equivalencia?: boolean; factores?: number[] } = {}) => ({
  kepler, modelo, sin_equivalencia: extra.sin_equivalencia ?? false, factores: extra.factores ?? [],
});

describe('[ICR.13+13.O15] decidirAlCierre', () => {
  it('sólo A1 y B ajustan', () => {
    expect([...CLASES_QUE_AJUSTAN].sort()).toEqual(['A1', 'B']);
  });

  it('A1: un recuento ciego confirma y el ajuste es final − Kepler', () => {
    const d = decidirAlCierre(p(10, m({ cajon: 'resuelto', por: 'recuento_igual_al_primero', contado: 14, final: 14 })));
    expect(d).toEqual({ clase: 'A1', ajusta: true, final: 14, ajuste: 4, motivo: 'Recuento ciego igual al primer conteo' });
  });

  it('A1: la búsqueda que no lo encontró lo lleva a cero (lo decidió otra persona)', () => {
    expect(decidirAlCierre(p(7, m({ cajon: 'resuelto', por: 'busqueda_no_aparece', contado: 0, final: 0 })))).toMatchObject({ clase: 'A1', final: 0, ajuste: -7 });
  });

  it('B: igual a Kepler dentro de la tolerancia ajusta la pequeña diferencia', () => {
    expect(decidirAlCierre(p(100, m({ cajon: 'aceptado', contado: 99, final: 99 })))).toMatchObject({ clase: 'B', ajusta: true, ajuste: -1 });
  });

  // ⛔ El control negativo: lo que el cuadre a cero sí movería, aquí NO se mueve.
  it('D: Kepler lo tiene y nadie lo encontró → NO pasa a cero', () => {
    expect(decidirAlCierre(p(9, m({ cajon: 'buscar', contado: 0, final: 0, pendientes: ['busqueda'] })))).toEqual({
      clase: 'D', ajusta: false, final: null, ajuste: 0, motivo: 'Kepler lo tiene y nadie lo encontró (búsqueda pendiente)',
    });
  });

  it('C0/C1/C2 y A2 no ajustan', () => {
    expect(decidirAlCierre(p(10, m({ cajon: 'recontar', contado: 4, final: 4 })))).toMatchObject({ clase: 'C0', ajusta: false, ajuste: 0 });
    expect(decidirAlCierre(p(10, m({ cajon: 'recontar', contado: 4, final: 4, pendientes: ['tercer_conteo'] })))).toMatchObject({ clase: 'C1', ajusta: false });
    expect(decidirAlCierre(p(0, m({ cajon: 'sobrante_por_verificar', contado: 6, final: 6 })))).toMatchObject({ clase: 'C2', ajusta: false });
    expect(decidirAlCierre(p(10, m({ cajon: 'resuelto', por: 'tercero_sin_mayoria', contado: 4, final: 6 })))).toMatchObject({ clase: 'A2', ajusta: false });
    expect(decidirAlCierre(p(10, m({ cajon: 'espera', contado: 4, final: 4 })))).toMatchObject({ ajusta: false });
  });

  it('E1: el negativo de Kepler se queda; E0 no mueve nada', () => {
    expect(decidirAlCierre(p(-5, m({ cajon: 'cero_solo', contado: 0, final: 0 })))).toMatchObject({ clase: 'E1', ajusta: false, final: null });
    expect(decidirAlCierre(p(0, m({ cajon: 'cero_solo', contado: 0, final: 0 })))).toMatchObject({ clase: 'E0', ajusta: false });
  });

  it('N: sin equivalencia de unidad no se compara, aunque esté resuelto', () => {
    expect(decidirAlCierre(p(10, m({ cajon: 'resuelto', por: 'mayoria', contado: 1, final: 1 }), { sin_equivalencia: true }))).toMatchObject({ clase: 'N', ajusta: false });
  });

  it('X: fuera del modelo no se toca', () => {
    expect(decidirAlCierre(p(3, null))).toMatchObject({ clase: 'X', ajusta: false });
  });

  it('⛔ K [O15.1]: sin clave de Kepler no ajusta aunque esté confirmado (el jamoncillo de INV-2026-00027)', () => {
    const confirmado = m({ cajon: 'resuelto', por: 'recuento_igual_al_primero', contado: 1, final: 1 });
    expect(decidirAlCierre({ ...p(0, confirmado), sin_clave: true })).toEqual({
      clase: 'K', ajusta: false, final: null, ajuste: 0, motivo: 'Sin clave de Kepler: Kepler no lo puede recibir',
    });
    // Control: el mismo producto CON clave sí ajusta.
    expect(decidirAlCierre(p(0, confirmado))).toMatchObject({ clase: 'A1', ajusta: true, ajuste: 1 });
  });

  it('U: un resuelto que es Kepler por un empaque no ajusta (E25)', () => {
    const d = decidirAlCierre(p(240, m({ cajon: 'resuelto', por: 'mayoria', contado: 10, final: 10 }), { factores: [24] }));
    expect(d).toMatchObject({ clase: 'U', ajusta: false, ajuste: 0 });
    expect(d.motivo).toContain('×24');
  });

  it('un resuelto que coincide con Kepler no es sospechoso aunque haya factores', () => {
    expect(decidirAlCierre(p(24, m({ cajon: 'resuelto', por: 'mayoria', contado: 24, final: 24 }), { factores: [24] }))).toMatchObject({ clase: 'A1', ajuste: 0 });
  });

  it('redondea a 3 decimales', () => {
    expect(decidirAlCierre(p(1.0004, m({ cajon: 'resuelto', por: 'mayoria', contado: 3.33333, final: 3.33333 })))).toMatchObject({ final: 3.333, ajuste: 2.333 });
  });
});

describe('[ICR.13+13.O15] factores y sospecha de unidad', () => {
  // `[ICR.R1.1c]` Cambiada con el sí de Edgar (ley 16, 2026-12-10): antes leía también la descripción («16P», «/40»).
  it('lee sólo la escalera de Kepler: la descripción ya no es una fuente de factor', () => {
    expect(factoresDeEmpaque(12, null)).toEqual([12]);
    expect(factoresDeEmpaque(24, 12)).toEqual([12, 24]);
    expect(factoresDeEmpaque(1, null)).toEqual([]);
    expect(factoresDeEmpaque(null, null)).toEqual([]);
  });

  it('marca sólo números positivos que son otro por un factor', () => {
    expect(unidadSospechosa([12], 2, 24)).toBe(12);
    expect(unidadSospechosa([12], 2, 30)).toBeNull();
    expect(unidadSospechosa([12], 0, 24)).toBeNull();
  });
});

describe('[ICR.13+13.TIENDA] elegirLectura', () => {
  const tal = m({ cajon: 'resuelto', por: 'mayoria', final: 5 });
  const con = m({ cajon: 'resuelto', por: 'mayoria', final: 9 });
  const sin = m({ cajon: 'resuelto', por: 'tercero_sin_mayoria', final: 9 });
  it('se queda la lectura que coincide con otro testigo', () => {
    expect(elegirLectura(sin, con)).toMatchObject({ como: 'con_bodega', lectura: { final: 9 } });
    expect(elegirLectura(tal, sin)).toMatchObject({ como: 'tal_cual', lectura: { final: 5 } });
  });
  it('si las dos o ninguna coinciden, es ambigua y no ajusta', () => {
    const e = elegirLectura(tal, con);
    expect(e.como).toBe('ambigua');
    expect(decidirAlCierre(p(5, e.lectura))).toMatchObject({ clase: 'A2', ajusta: false });
  });
});

/** `[ICR.13+13.O15.3]` El modo «tal cual» (Edgar, 2026-12-09): lo contado se escribe salvo diferencia de más de 50 %; lo no encontrado, a cero salvo lo vendido. */
describe('[ICR.13+13.O15.3] decidirAlCierre en modo «tal cual»', () => {
  const buscar = m({ cajon: 'buscar', contado: 0, final: 0, pendientes: ['busqueda'] });

  it('el tope es 50 % del mayor de los dos números', () => {
    expect(TOPE_SIN_CONFIRMAR).toBe(0.5);
    expect(diferenciaRelativa(10, 5)).toBe(0.5);
    expect(diferenciaRelativa(0, 6)).toBe(1);
    expect(diferenciaRelativa(0, 0)).toBe(0);
  });

  it('D sin venta después del corte → a cero', () => {
    expect(decidirAlCierre({ ...p(9, buscar), vendido_despues_del_corte: false }, 'tal_cual')).toMatchObject({ clase: 'D', ajusta: true, final: 0, ajuste: -9 });
  });

  it('⛔ D vendido después del corte → DV, se queda como Kepler (existe)', () => {
    expect(decidirAlCierre({ ...p(9, buscar), vendido_despues_del_corte: true }, 'tal_cual')).toMatchObject({ clase: 'DV', ajusta: false, final: null, ajuste: 0 });
  });

  it('⛔ D sin medir la venta → se queda como Kepler (no adivina)', () => {
    expect(decidirAlCierre(p(9, buscar), 'tal_cual')).toMatchObject({ clase: 'D', ajusta: false, final: null });
    expect(decidirAlCierre({ ...p(9, buscar), vendido_despues_del_corte: null }, 'tal_cual')).toMatchObject({ clase: 'D', ajusta: false });
  });

  it('C0/C1/A2 con diferencia de 50 % o menos → a lo contado', () => {
    expect(decidirAlCierre(p(10, m({ cajon: 'recontar', contado: 6, final: 6 })), 'tal_cual')).toMatchObject({ clase: 'C0', ajusta: true, final: 6, ajuste: -4 });
    expect(decidirAlCierre(p(10, m({ cajon: 'recontar', contado: 5, final: 5 })), 'tal_cual')).toMatchObject({ clase: 'C0', ajusta: true, final: 5 }); // justo 50 %: se escribe
    expect(decidirAlCierre(p(10, m({ cajon: 'recontar', contado: 13, final: 13, pendientes: ['tercer_conteo'] })), 'tal_cual')).toMatchObject({ clase: 'C1', ajusta: true, final: 13, ajuste: 3 });
    expect(decidirAlCierre(p(10, m({ cajon: 'resuelto', por: 'tercero_sin_mayoria', contado: 7, final: 7 })), 'tal_cual')).toMatchObject({ clase: 'A2', ajusta: true, final: 7 });
  });

  it('⛔ diferencia de más de 50 % → CX, se queda como Kepler', () => {
    expect(decidirAlCierre(p(10, m({ cajon: 'recontar', contado: 4, final: 4 })), 'tal_cual')).toMatchObject({ clase: 'CX', ajusta: false, final: null, ajuste: 0 });
    // Un sobrante de lo que Kepler tenía en cero es 100 %: se queda.
    expect(decidirAlCierre(p(0, m({ cajon: 'sobrante_por_verificar', contado: 6, final: 6 })), 'tal_cual')).toMatchObject({ clase: 'CX', ajusta: false });
    expect(decidirAlCierre(p(-2, m({ cajon: 'sobrante_por_verificar', contado: 6, final: 6 })), 'tal_cual')).toMatchObject({ clase: 'CX', ajusta: false });
  });

  it('⛔ la criba de unidades también frena lo contado una vez (×2 es justo 50 %)', () => {
    expect(decidirAlCierre(p(24, m({ cajon: 'recontar', contado: 12, final: 12 }), { factores: [2] }), 'tal_cual')).toMatchObject({ clase: 'U', ajusta: false });
    // Control: sin ese empaque, la misma diferencia (50 %) sí se escribe.
    expect(decidirAlCierre(p(24, m({ cajon: 'recontar', contado: 12, final: 12 })), 'tal_cual')).toMatchObject({ clase: 'C0', ajusta: true, final: 12 });
  });

  it('E1, N, X, K y lo confirmado se deciden igual que en «sólo lo confirmado»', () => {
    for (const x of [
      p(-5, m({ cajon: 'cero_solo', contado: 0, final: 0 })),
      p(10, m({ cajon: 'resuelto', por: 'mayoria', contado: 1, final: 1 }), { sin_equivalencia: true }),
      p(3, null),
      { ...p(0, m({ cajon: 'resuelto', por: 'recuento_igual_al_primero', contado: 1, final: 1 })), sin_clave: true },
      p(10, m({ cajon: 'resuelto', por: 'recuento_igual_al_primero', contado: 14, final: 14 })),
      p(100, m({ cajon: 'aceptado', contado: 99, final: 99 })),
    ]) expect(decidirAlCierre(x, 'tal_cual')).toEqual(decidirAlCierre(x));
  });

  it('⛔ sin decir el modo, nada sin confirmar se mueve (el default no cambió)', () => {
    expect(decidirAlCierre({ ...p(9, buscar), vendido_despues_del_corte: false })).toMatchObject({ clase: 'D', ajusta: false });
    expect(decidirAlCierre(p(10, m({ cajon: 'recontar', contado: 6, final: 6 })))).toMatchObject({ clase: 'C0', ajusta: false });
  });
});
