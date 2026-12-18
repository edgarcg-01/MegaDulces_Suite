import {
  cajaFichaKepler, cajasDeBase, factorCoincideConFicha, factorExactoDeFicha, factorFichaKepler, frenoFichaSinCaja, uxcDeSucursales,
  frenoUnidadFueraDeFicha, rechazoDelTraspaso,
} from './ficha-kepler';

/**
 * `[PQ.112.8]` Fichas REALES de `kepler_ods.kdii` (prod, sólo lectura, 2026-12-02), tal como las da
 * Postgres. 17104 es el caso que reportó Compras: la OC 08-0000563 salió en `CJA` y su ficha es KG
 * con bulto BTO ×20. 32008 es una caja `CJA` de verdad (control).
 */
const FICHAS_REALES = {
  '17104@08': { c11: 'KG', c77: '46.55', c78: '46.55', c79: '931.00', c80: 'KG', c81: '1.00', c83: 'BTO', c84: '20.00' },
  '32008@01': { c11: 'PAQ', c77: '51.5', c78: '51.50', c79: '720.99', c80: 'PAQ', c81: '1.00', c83: 'CJA', c84: '14.00' },
  '83769@00': { c11: 'KG', c77: '28.26', c78: '565.26', c79: '0.00', c80: 'BTO', c81: '20.00', c83: '', c84: '0.00' },
  '94241@00': { c11: '250', c77: '9.79', c78: '391.56', c79: '0.00', c80: 'BTO', c81: '40.00', c83: 'PZA', c84: '0.00' },
  '18078@08': { c11: 'CJA', c77: '174.48', c78: '0.00', c79: '0.00', c80: '', c81: '0.00', c83: '', c84: '0.00' },
};

describe('[PQ.112.8] cajaFichaKepler: la caja de la ficha con su rótulo', () => {
  it('17104: KG con bulto BTO ×20 en la Unidad Tres', () => {
    expect(cajaFichaKepler(FICHAS_REALES['17104@08'])).toEqual({ unidad: 'BTO', factor: 20 });
  });
  it('32008: PAQ con CJA ×14', () => {
    expect(cajaFichaKepler(FICHAS_REALES['32008@01'])).toEqual({ unidad: 'CJA', factor: 14 });
  });
  it('83769: la caja vive en la Unidad Dos y la Tres viene vacía', () => {
    expect(cajaFichaKepler(FICHAS_REALES['83769@00'])).toEqual({ unidad: 'BTO', factor: 20 });
  });
  it('94241: la Unidad Tres rotulada sin factor ni costo no es caja; la Dos sí (BTO ×40)', () => {
    expect(cajaFichaKepler(FICHAS_REALES['94241@00'])).toEqual({ unidad: 'BTO', factor: 40 });
  });
  it('NEGATIVA: una ficha de unidad única no tiene caja', () => {
    expect(cajaFichaKepler(FICHAS_REALES['18078@08'])).toBeNull();
  });
  it('elige el MISMO factor que factorFichaKepler en las cinco fichas', () => {
    for (const f of Object.values(FICHAS_REALES)) {
      const caja = cajaFichaKepler(f);
      if (caja) expect(caja.factor).toBe(factorFichaKepler(f).factor);
    }
  });
  it('un peldaño con factor y SIN rótulo se dice «sin rótulo», no se cambia por la Unidad Dos (revisión 2026-12-02)', () => {
    const f = { c11: 'KG', c77: '46.55', c80: 'PAQ', c81: '5', c83: '', c84: '20' };
    expect(factorFichaKepler(f).factor).toBe(20);
    expect(cajaFichaKepler(f)).toEqual({ unidad: 'sin rótulo', factor: 20 });
  });
});

describe('[PQ.112.8] frenoUnidadFueraDeFicha: la unidad escrita tiene que existir en la ficha', () => {
  const ficha = new Map(Object.entries(FICHAS_REALES).map(([k, v]) => [k.split('@')[0], v]));

  it('⛔ 17104 (la OC 08-0000563): rechaza nombrando SKU, unidad base y caja real', () => {
    const r = frenoUnidadFueraDeFicha([{ sku: '17104' }], ficha, '08');
    expect(r.motivo).toContain('17104 (KG, caja BTO ×20)');
    expect(r.motivo).toContain('sucursal 08');
    expect(r.motivo).toContain('captura esta orden allá a mano');
    // ⛔ Prueba visual del 2026-12-02: el texto nombraba «Marcar como ordenada», un botón que una
    // COMPRA no tiene (`[PQ.25]`). Ninguna acción entre «» que la pantalla no ofrezca.
    expect(r.motivo).not.toMatch(/«|Marcar como ordenada/);
    expect(r.lineas).toEqual([{ sku: '17104', motivo: 'en Kepler (sucursal 08) se maneja en KG, caja BTO ×20: no tiene CJA' }]);
  });
  it('CONTROL: 32008 tiene CJA en la ficha → pasa (el freno no toca una caja de verdad)', () => {
    expect(frenoUnidadFueraDeFicha([{ sku: '32008' }], ficha, '01')).toEqual({ motivo: null, lineas: [] });
  });
  it('la regla pura: una ficha cuya unidad BASE es CJA cuenta como «tiene CJA»', () => {
    // ⚠️ En el sink esta ficha (unidad única, factor 1) va antes por el camino de [PQ.87] a unidad base
    // y no llega al freno. Lo que sí llegaría —CJA de base con una caja mayor— pasa por rótulo: es el
    // límite declarado en la función (0 renglones medidos desde el 28-oct).
    expect(frenoUnidadFueraDeFicha([{ sku: '18078' }], ficha, '08').motivo).toBeNull();
  });
  it('mezclada: sólo nombra los que no tienen CJA, y los cuenta todos', () => {
    const r = frenoUnidadFueraDeFicha([{ sku: '32008' }, { sku: '17104' }, { sku: '83769' }, { sku: '94241' }], ficha, '00');
    expect(r.lineas.map((l) => l.sku)).toEqual(['17104', '83769', '94241']);
    expect(r.motivo).toMatch(/^3 renglón\(es\) irían en CJA/);
    expect(r.motivo).toContain('94241 (250, caja BTO ×40)');
    expect(r.motivo).not.toContain('32008');
  });
  it('el rótulo se compara sin espacios ni mayúsculas, como lo guarda Kepler', () => {
    const sucia = new Map([['X1', { c11: ' pza ', c80: 'cja ', c81: '12' }]]);
    expect(frenoUnidadFueraDeFicha([{ sku: 'X1' }], sucia, '08').motivo).toBeNull();
  });
  it('un SKU sin ficha NO se juzga aquí (lo rechaza el freno de impuestos con su motivo)', () => {
    expect(frenoUnidadFueraDeFicha([{ sku: 'NOEXISTE' }], ficha, '08')).toEqual({ motivo: null, lineas: [] });
  });
  it('más de cinco: nombra cinco y dice cuántos faltan', () => {
    const muchos = new Map(Array.from({ length: 7 }, (_, i) => [`B${i}`, FICHAS_REALES['17104@08']]));
    const r = frenoUnidadFueraDeFicha([...muchos.keys()].map((sku) => ({ sku })), muchos, '08');
    expect(r.motivo).toContain('y 2 más');
    expect(r.lineas).toHaveLength(7);
  });
});

/**
 * `[AB.PM.3]` R8 (d) — las tres revisiones del traspaso, hechas AL CAPTURAR. Medido el 2026-11-26
 * (`pg-prod`, sólo lectura, SKU distintos y productos vivos): de 1,193 SKU que Morelia Madero pidió a
 * Morelia Abastos en 30 días, 1,192 pasan; el 99948 no, porque la ficha de Abastos no da su factor.
 * Los demás casos con SKU son reales (28022, 02031, 95579); los que no llevan SKU son de laboratorio.
 */
describe('[AB.PM.3] rechazoDelTraspaso: lo que el sink rechazaría, dicho al capturar', () => {
  const ficha = (unidad_base: string | null, factor: number | null) => ({ unidad_base, factor });

  it('28022: 2 cajas de 30 (60 PAQ), ficha de 08 con caja de 30 → pasa', () => {
    expect(rechazoDelTraspaso({ sku: '28022', cantidadBase: 60, piezasPorCaja: 30, ficha: ficha('PAQ', 30) })).toBeNull();
  });

  it('[PQ.147] 02031: 32 piezas de una caja de 96 (0.333 cj) vuelven a 32 → pasa', () => {
    expect(rechazoDelTraspaso({ sku: '02031', cantidadBase: 32, piezasPorCaja: 96, ficha: ficha('PZA', 96) })).toBeNull();
  });

  it('5 piezas de una caja de 7 (0.714 cj) vuelven a 5 → pasa', () => {
    expect(rechazoDelTraspaso({ sku: 'x', cantidadBase: 5, piezasPorCaja: 7, ficha: ficha('PZA', 7) })).toBeNull();
  });

  it('⛔ sin factor de caja de la Suite en el almacén que pide (nulo o cero)', () => {
    expect(rechazoDelTraspaso({ sku: 'x', cantidadBase: 10, piezasPorCaja: null, ficha: ficha('PAQ', 12) })).toBe('sin_factor_suite');
    expect(rechazoDelTraspaso({ sku: 'x', piezasPorCaja: 0, ficha: ficha('PAQ', 12) })).toBe('sin_factor_suite');
  });

  it('⛔ 99948: la ficha del origen no da factor → no coincide', () => {
    expect(rechazoDelTraspaso({ sku: '99948', cantidadBase: 6, piezasPorCaja: 6, ficha: ficha('PZA', null) })).toBe('factor_distinto');
  });

  it('⛔ factor de la Suite distinto del de la ficha (12 contra 10)', () => {
    expect(rechazoDelTraspaso({ sku: 'x', cantidadBase: 24, piezasPorCaja: 12, ficha: ficha('PAQ', 10) })).toBe('factor_distinto');
  });

  it('⛔ la ficha del origen sin unidad base, o sin ficha', () => {
    expect(rechazoDelTraspaso({ sku: 'x', cantidadBase: 12, piezasPorCaja: 12, ficha: ficha(null, 12) })).toBe('sin_ficha_origen');
    expect(rechazoDelTraspaso({ sku: 'x', cantidadBase: 12, piezasPorCaja: 12, ficha: undefined })).toBe('sin_ficha_origen');
  });

  it('⛔ unidades base que no son enteras (19.75 KG) no pasan', () => {
    expect(rechazoDelTraspaso({ sku: '95579', cantidadBase: 19.75, piezasPorCaja: 1, ficha: ficha('KG', 1) })).toBe('sin_piezas_enteras');
  });

  it('⛔ una caja tan grande que la cantidad se pierde al guardar 3 decimales (1 de 3,000) no pasa', () => {
    expect(rechazoDelTraspaso({ sku: 'x', cantidadBase: 1, piezasPorCaja: 3000, ficha: ficha('PZA', 3000) })).toBe('sin_piezas_enteras');
  });

  it('⛔ piezas enteras que NO son lo pedido: 2 de una caja de 3,000 se guardan 0.001 cj = 3 piezas', () => {
    expect(rechazoDelTraspaso({ sku: 'x', cantidadBase: 2, piezasPorCaja: 3000, ficha: ficha('PZA', 3000) })).toBe('sin_piezas_enteras');
  });

  it('el orden es el del sink: sin factor de la Suite se dice primero, aunque tampoco haya ficha', () => {
    expect(rechazoDelTraspaso({ sku: 'x', cantidadBase: 1, piezasPorCaja: null, ficha: undefined })).toBe('sin_factor_suite');
  });

  it('sin cantidad (el buscador) sólo revisa lo que no depende de ella', () => {
    expect(rechazoDelTraspaso({ sku: 'x', piezasPorCaja: 3000, ficha: ficha('PZA', 3000) })).toBeNull();
    expect(rechazoDelTraspaso({ sku: 'x', piezasPorCaja: 12, ficha: ficha('PAQ', 10) })).toBe('factor_distinto');
  });
});

describe('[PQ.19] factorCoincideConFicha y cajasDeBase', () => {
  it('coincide dentro de la tolerancia de 0.001, y no fuera de ella', () => {
    expect(factorCoincideConFicha(30, { factor: 30 })).toBe(true);
    expect(factorCoincideConFicha('30.0005', { factor: 30 })).toBe(true);
    expect(factorCoincideConFicha(30.002, { factor: 30 })).toBe(false);
  });
  it('⛔⛔ la SUITE que no da factor tampoco coincide: NaN decia que SI', () => {
    // 2026-12-02: Number(undefined) es NaN y toda comparacion con NaN es falsa, asi que
    // !(Math.abs(f - NaN) > TOL) devolvia true. «No poder desmentirlo» no es «coincide».
    expect(factorCoincideConFicha(undefined, { factor: 20 })).toBe(false);
    expect(factorCoincideConFicha(NaN, { factor: 20 })).toBe(false);
    expect(factorCoincideConFicha('ocho', { factor: 20 })).toBe(false);
    expect(factorCoincideConFicha(0, { factor: 20 })).toBe(false);
    expect(factorCoincideConFicha(-20, { factor: 20 })).toBe(false);
    expect(factorCoincideConFicha(Infinity, { factor: 20 })).toBe(false);
  });
  it('⛔ la ficha que no da factor nunca coincide', () => {
    expect(factorCoincideConFicha(30, { factor: null })).toBe(false);
    expect(factorCoincideConFicha(30, undefined)).toBe(false);
  });
  it('las cajas se guardan a 3 decimales, como la columna', () => {
    expect(cajasDeBase(36, 12)).toBe(3);
    expect(cajasDeBase(32, 96)).toBe(0.333);
  });
});

/**
 * `[PQ.19]` D24 — el factor de la ficha, con la misma regla que `analytics.v_kepler_unit_ladder`.
 * Los casos vienen de fichas reales documentadas en esa migración y en ERP_KEPLER §2.1.
 */
describe('[PQ.19] factorFichaKepler', () => {
  it('peldaño capturado: PAQ base, CJA ×12 en Unidad Dos', () => {
    expect(factorFichaKepler({ c11: 'PAQ', c80: 'CJA', c81: '12', c77: '10', c78: '120' })).toEqual({ unidad_base: 'PAQ', factor: 12 });
  });
  it('la caja es el peldaño de MAYOR factor aunque el último rotulado venga vacío (SKU 14030)', () => {
    expect(factorFichaKepler({ c11: 'PZA', c80: 'CJA', c81: '10', c83: 'PZA', c84: '0', c77: '5', c78: '50', c79: '0' }).factor).toBe(10);
  });
  it('sin factor capturado se deriva del costo (redondeado)', () => {
    expect(factorFichaKepler({ c11: 'PZA', c80: 'CJA', c81: '0', c77: '2.5', c78: '60.1' }).factor).toBe(24);
  });
  it('unidad única → factor 1', () => {
    expect(factorFichaKepler({ c11: ' kg ', c77: '30' })).toEqual({ unidad_base: 'KG', factor: 1 });
  });
  it('NEGATIVA: rotulado sin factor ni costo → null (ignorancia, no 1)', () => {
    expect(factorFichaKepler({ c11: 'PZA', c80: 'CJA', c81: '', c77: '5', c78: '' }).factor).toBeNull();
  });
  it('[PQ.87] peldaños que repiten la base (15151 Lico: PAQ ×1 al mismo costo) → unidad única, factor 1', () => {
    expect(factorFichaKepler({ c11: 'PAQ', c80: 'PAQ', c81: '1.00', c78: '30.45', c83: 'PAQ', c84: '1.00', c79: '30.45', c77: '30.45' }))
      .toEqual({ unidad_base: 'PAQ', factor: 1 });
  });
  it('[PQ.87] NEGATIVA: otro rótulo con factor 1 (PAQ / CJA ×1) sigue siendo ignorancia', () => {
    expect(factorFichaKepler({ c11: 'PAQ', c80: 'CJA', c81: '1.00', c78: '64.66', c77: '64.66' }).factor).toBeNull();
  });
  it('[PQ.87] NEGATIVA: mismo rótulo pero costo distinto de la base → no se afirma 1', () => {
    expect(factorFichaKepler({ c11: 'PAQ', c80: 'PAQ', c81: '1.00', c78: '20', c77: '30.45' }).factor).toBeNull();
  });
  it('NEGATIVA: sin unidad base → unidad_base null', () => {
    expect(factorFichaKepler({ c11: '  ' }).unidad_base).toBeNull();
  });
});

describe('[PQ.87][PQ.91] frenoFichaSinCaja', () => {
  const ficha = new Map([
    ['15151', { unidad_base: 'PAQ', factor: 1 }],
    ['32008', { unidad_base: 'PZA', factor: 14 }],
    ['99999', { unidad_base: 'PZA', factor: null }],
  ]);
  it('ficha sin caja y la Suite en cajas de 40 → rechaza nombrando SKU, unidad y caja', () => {
    const r = frenoFichaSinCaja([{ sku: '15151', piezas_por_caja: 40 }, { sku: '32008', piezas_por_caja: 14 }], ficha, '08');
    expect(r.motivo).toContain('15151 se compra por PAQ');
    expect(r.motivo).toContain('cajas de 40');
    expect(r.motivo).toContain('sucursal 08');
  });
  it('caja 1 en los dos lados → va en la unidad base de la ficha; la caja de 14 no se toca', () => {
    const r = frenoFichaSinCaja([{ sku: '15151', piezas_por_caja: 1 }, { sku: '32008', piezas_por_caja: 14 }], ficha, '08');
    expect(r.motivo).toBeNull();
    expect([...r.sinCaja]).toEqual([['15151', 'PAQ']]);
  });
  it('[PQ.91] sin factor de la Suite cuenta como 1 (antes salía en CJA, que la ficha no tiene)', () => {
    const r = frenoFichaSinCaja([{ sku: '15151', piezas_por_caja: null }, { sku: '15151b' }], ficha, '08');
    expect(r.motivo).toBeNull();
    expect(r.sinCaja.get('15151')).toBe('PAQ');
  });
  it('NEGATIVA: ficha que no dice su factor no frena ni cambia la unidad', () => {
    const r = frenoFichaSinCaja([{ sku: '99999', piezas_por_caja: 12 }], ficha, '08');
    expect(r).toEqual({ motivo: null, sinCaja: new Map() });
  });
});

/**
 * `[COT.45]` Las vistas truncan el factor (floor) y Kepler guarda decimales: fichas reales de Padre
 * Hidalgo, 2026-11-18 (95579 BTO ×19.75 · 97235 CJA ×10.80 en la Unidad Dos).
 */
describe('[COT.45] factorExactoDeFicha', () => {
  const bolsa = { u2: 'PAQ', f2: '1.00', u3: 'BTO', f3: '19.75' };
  const choco = { u2: 'CJA', f2: '10.80', u3: '', f3: '0.00' };
  it('la vista dijo 19 y la ficha 19.75 en esa presentación: 19.75', () => {
    expect(factorExactoDeFicha(19, 'BTO', bolsa)).toBe(19.75);
    expect(factorExactoDeFicha(10, 'cja', choco)).toBe(10.8);
  });
  it('si el entero no coincide, NO se mezcla con otra presentación: se queda la vista', () => {
    expect(factorExactoDeFicha(20, 'BTO', bolsa)).toBe(20);
    expect(factorExactoDeFicha(19, 'CJA', bolsa)).toBe(19);
  });
  it('factores enteros, sin ficha o sin factor: igual que antes', () => {
    expect(factorExactoDeFicha(24, 'CJA', { u2: 'PAQ', f2: '6', u3: 'CJA', f3: '24.00' })).toBe(24);
    expect(factorExactoDeFicha(19, 'BTO', null)).toBe(19);
    expect(factorExactoDeFicha(null, 'BTO', bolsa)).toBeNull();
  });
});

describe('[PQ.196.2] uxcDeSucursales — qué trae una caja cuando el pedido junta varias sucursales', () => {
  const f = (factor: number | null, unidad_base: string | null = 'PZA') => ({ factor, unidad_base });

  it('una sola sucursal, o varias que dicen lo mismo: ése es el factor', () => {
    expect(uxcDeSucursales([f(50)])).toEqual({ uxc: 50, unidad: 'PZA', varia: false });
    expect(uxcDeSucursales([f(50), f(50), f(50)])).toEqual({ uxc: 50, unidad: 'PZA', varia: false });
  });

  it('⛔ si las sucursales NO dicen lo mismo no se elige ni se promedia: se declara', () => {
    const r = uxcDeSucursales([f(50), f(36)]);
    expect(r.varia).toBe(true);
    expect(r.uxc).toBeNull();          // ⛔ ni 50, ni 36, ni 43
    expect(r.unidad).toBeNull();
    // La misma cifra con distinta unidad base tampoco es el mismo factor.
    expect(uxcDeSucursales([f(50, 'PZA'), f(50, 'KG')]).varia).toBe(true);
  });

  it('⛔ lo que no se sabe NUNCA se convierte en 1', () => {
    // Sin ninguna ficha (p. ej. el destino es una RUTA-*, que no es sucursal de Kepler).
    expect(uxcDeSucursales([])).toEqual({ uxc: null, unidad: null, varia: false });
    expect(uxcDeSucursales([undefined, undefined])).toEqual({ uxc: null, unidad: null, varia: false });
    // Ficha sin factor.
    expect(uxcDeSucursales([f(null)])).toEqual({ uxc: null, unidad: null, varia: false });
    // Y el factor 1 de Kepler no es una caja de una pieza: es que nadie capturó la caja.
    expect(uxcDeSucursales([f(1)])).toEqual({ uxc: null, unidad: null, varia: false });
    // Una sucursal con factor 1 y otra con caja real: la de 1 no cuenta, así que NO «varía».
    expect(uxcDeSucursales([f(1), f(50)])).toEqual({ uxc: 50, unidad: 'PZA', varia: false });
  });

  it('⭐ el resultado sale de factorFichaKepler, no de un número suelto', () => {
    // La ficha real del 83206 en la 00 (medida en prod el 2026-12-17): base PZA, Unidad Dos CJA ×50.
    const ficha = factorFichaKepler({ c11: 'PZA', c77: '1.00', c78: '50.00', c79: null, c80: 'CJA', c81: '50.00', c83: null, c84: '0.00' } as never);
    expect(ficha.factor).toBe(50);
    expect(uxcDeSucursales([ficha])).toEqual({ uxc: 50, unidad: 'PZA', varia: false });
  });
});
