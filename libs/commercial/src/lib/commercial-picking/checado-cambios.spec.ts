import { armarCambios, errorDeRevision, leerCambios, noCuadran, sinConfirmar, type FilaCambio } from './checado-cambios';
import { cantidadEnUnidad, cuadraChecado } from './checado.service';

/** `[GP.ST.5]` La regla pura del checado con cambios: qué es un cambio, cómo se lee y qué revisión vale. */
const R = { cuadra: cuadraChecado, enUnidad: cantidadEnUnidad };
const fila = (o: Partial<FilaCambio>): FilaCambio => ({
  product_id: 'p1', sku: '10001', nombre: 'Paleta', qty_unit: 'PZA', requested: 48, allocated: 48, qty_presentacion: 2, unidad_presentacion: 'CJA',
  reason_code: null, note: null, verdict: null, review_reason: null, review_note: null, reviewed_at: null, ...o,
});

describe('[GP.ST.5] armarCambios — pedido → surtido → motivo', () => {
  it('lo surtido igual a lo pedido NO es cambio (lo que no cambió se checa como hoy)', () => {
    expect(armarCambios([fila({})], R)).toEqual([]);
  });

  it('caja por piezas: 2 CJA → 1 CJA + 6 PZA, con el motivo del surtidor', () => {
    const [c] = armarCambios([fila({ allocated: 30, reason_code: 'presentacion' })], R);
    expect(c).toMatchObject({ pedido_texto: '2 CJA', surtido_texto: '1 CJA + 6 PZA', motivo_texto: 'No había en la presentación que pidió (caja, paquete, pieza)', revision: null });
  });

  it('«no había»: allocated null (sin reparto) cuenta 0; sin motivo se dice «Sin motivo registrado», nunca se inventa', () => {
    const [c] = armarCambios([fila({ allocated: null })], R);
    expect(c).toMatchObject({ surtido_texto: '0 CJA', motivo_texto: 'Sin motivo registrado' });
  });

  it('«Otro motivo» lleva la nota del surtidor', () => {
    const [c] = armarCambios([fila({ allocated: 24, reason_code: 'otro', note: 'se rompió la caja' })], R);
    expect(c.motivo_texto).toBe('Otro motivo: se rompió la caja');
  });

  it('en kilos, la holgura de la báscula NO es cambio; una diferencia real sí', () => {
    const kg = { qty_unit: 'KG', qty_presentacion: null, unidad_presentacion: null };
    expect(armarCambios([fila({ ...kg, requested: 10, allocated: 10.03 })], R)).toEqual([]);
    expect(armarCambios([fila({ ...kg, requested: 10, allocated: 8 })], R)).toHaveLength(1);
  });

  it('la revisión «No cuadra» se lee con el catálogo de la caja; «Cuadra» no lleva motivo', () => {
    const [a, b] = armarCambios([
      fila({ product_id: 'a', allocated: 0, verdict: 'no_cuadra', review_reason: 'no_venia', reviewed_at: new Date('2026-12-14T10:00:00Z') }),
      fila({ product_id: 'b', allocated: 0, verdict: 'cuadra', review_reason: 'no_venia', reviewed_at: '2026-12-14T10:01:00Z' }),
    ], R);
    expect(a.revision).toEqual({ verdict: 'no_cuadra', reason_code: 'no_venia', motivo_texto: 'No venía en el carrito', revisado_at: '2026-12-14T10:00:00.000Z' });
    expect(b.revision).toEqual({ verdict: 'cuadra', reason_code: null, motivo_texto: null, revisado_at: '2026-12-14T10:01:00Z' });
  });

  it('un veredicto que no es del dominio se trata como sin confirmar', () => {
    const [c] = armarCambios([fila({ allocated: 0, verdict: 'tal_vez' })], R);
    expect(c.revision).toBeNull();
  });
});

describe('[GP.ST.5] sinConfirmar / noCuadran', () => {
  const cs = armarCambios([
    fila({ product_id: 'a', allocated: 0 }),
    fila({ product_id: 'b', allocated: 0, verdict: 'cuadra', reviewed_at: 'x' }),
    fila({ product_id: 'c', allocated: 0, verdict: 'no_cuadra', review_reason: 'danado', reviewed_at: 'x' }),
  ], R);
  it('cuenta lo que falta por confirmar; sin cambios (o sin medir) no frena', () => {
    expect(sinConfirmar(cs)).toBe(1);
    expect(sinConfirmar([])).toBe(0);
    expect(sinConfirmar(undefined)).toBe(0);
  });
  it('sólo «No cuadra» es diferencia', () => {
    expect(noCuadran(cs).map((c) => c.product_id)).toEqual(['c']);
    expect(noCuadran(undefined)).toEqual([]);
  });
});

describe('[GP.ST.5] errorDeRevision — la revisión que manda la pantalla', () => {
  it.each([
    [{ verdict: 'cuadra' }, null],
    [{ verdict: 'cuadra', reason_code: 'no_venia' }, null],
    [{ verdict: 'no_cuadra', reason_code: 'no_venia' }, null],
    [{ verdict: 'no_cuadra', reason_code: 'otro', note: 'faltó una bolsa' }, null],
  ])('válida: %j', (dto, esperado) => {
    expect(errorDeRevision(dto as never)).toBe(esperado);
  });
  it.each([
    [{}, 'Elige «Cuadra» o «No cuadra».'],
    [{ verdict: 'tal_vez' }, 'Elige «Cuadra» o «No cuadra».'],
    [{ verdict: 'no_cuadra' }, 'Elige el motivo.'],
    [{ verdict: 'no_cuadra', reason_code: 'sin_existencia' }, 'El motivo «sin_existencia» no está en la lista.'],
    [{ verdict: 'no_cuadra', reason_code: 'otro' }, 'Con «Otro motivo» escribe cuál fue.'],
  ])('NEGATIVA: %j → %s', (dto, esperado) => {
    expect(errorDeRevision(dto as never)).toBe(esperado);
  });
  it('NEGATIVA: null', () => {
    expect(errorDeRevision(null)).toBe('Elige «Cuadra» o «No cuadra».');
  });
});

describe('[GP.ST.5] leerCambios — a quién aplica', () => {
  /** Un trx de mentira: la primera consulta es `to_regclass`, la segunda los renglones. */
  const trx = (hay: boolean, filas: Array<Partial<FilaCambio> & { origen: string | null }>) => {
    let n = 0;
    return { raw: async () => (n++ === 0 ? { rows: [{ hay }] } : { rows: filas.map((f) => ({ ...fila(f), origen: f.origen })) }) } as never;
  };
  it('Telemarketing con un cambio → lo devuelve', async () => {
    expect(await leerCambios(trx(true, [{ origen: 'TELEMARK', allocated: 0 }]), 'chk', R)).toHaveLength(1);
  });
  it('Telemarketing sin cambios → [] (se checa como hoy)', async () => {
    expect(await leerCambios(trx(true, [{ origen: 'TELEMARK' }]), 'chk', R)).toEqual([]);
  });
  it('NEGATIVA: Sucursal (D1) → undefined: no se piden confirmaciones', async () => {
    expect(await leerCambios(trx(true, [{ origen: 'SUCURSAL', allocated: 0 }]), 'chk', R)).toBeUndefined();
  });
  it('NEGATIVA: sin la migración → undefined, no truena el checado', async () => {
    expect(await leerCambios(trx(false, [{ origen: 'TELEMARK', allocated: 0 }]), 'chk', R)).toBeUndefined();
  });
});
