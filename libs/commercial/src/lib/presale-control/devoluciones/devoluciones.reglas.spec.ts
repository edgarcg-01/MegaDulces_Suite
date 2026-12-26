import { armarRenglones, comoSeCobro, dineroARegresar, folioDeNota, importeDe, motivosParaCerrar, renglonesDisponibles, repartirDescuento, repartirNotas, type RenglonTicket } from './devoluciones.reglas';

/** `[MCP.72]` Las reglas de la devolución, con números hechos a mano. */
const r = (linea: number, cantidad: number, importe: number, unidad = 'PZA'): RenglonTicket => ({ linea, sku: `S${linea}`, descripcion: `P${linea}`, unidad, cantidad, importe });

describe('[MCP.72] el importe sale de lo que de verdad pagó', () => {
  it('reparte el descuento de cabecera: 100 + 50 cobrados en 135 son 90 y 45, no 100 y 50', () => {
    expect(repartirDescuento([r(1, 10, 100), r(2, 5, 50)], 135)?.map((l) => l.neto)).toEqual([90, 45]);
  });

  it('los centavos que sobran no se pierden: tres de 10.00 cobrados en 29.99', () => {
    const n = repartirDescuento([r(1, 1, 10), r(2, 1, 10), r(3, 1, 10)], 29.99)?.map((l) => l.neto) ?? [];
    expect(n).toEqual([10, 10, 9.99]);
  });

  it('un total por ARRIBA de sus renglones no se reparte', () => {
    expect(repartirDescuento([r(1, 1, 10)], 12)).toBeNull();
    expect(repartirDescuento([], 12)).toBeNull();
  });

  it('devolver 3 piezas de una en una da lo mismo que las 3 juntas', () => {
    const l = { neto: 10, cantidad: 3 };
    expect([0, 1, 2].map((ya) => importeDe(l, ya, 1))).toEqual([3.33, 3.34, 3.33]);
    expect(importeDe(l, 0, 3)).toBe(10);
  });

  it('granel: medio kilo de 1.25 kg que costaron 100', () => {
    expect(importeDe({ neto: 100, cantidad: 1.25 }, 0, 0.5)).toBe(40);
  });

  it('lo que queda descuenta lo ya devuelto', () => {
    expect(renglonesDisponibles(repartirDescuento([r(1, 10, 100)], 100) ?? [], new Map([[1, 4]]))[0]).toMatchObject({ sold: 10, returned: 4, available: 6, available_amount: 60 });
  });
});

describe('[MCP.72] qué se puede registrar', () => {
  const netos = repartirDescuento([r(1, 10, 100), r(2, 1.5, 30, 'KGS')], 130) ?? [];
  const pide = (lines: unknown, ya = new Map<number, number>()) => armarRenglones(lines as never, netos, ya);

  it('un producto se parte entre venta y merma, y suma', () => {
    const x = pide([{ ticket_line: 1, quantity: 2, destination: 'venta' }, { ticket_line: 1, quantity: 1, destination: 'merma' }]);
    expect(x.motivos).toEqual([]);
    expect(x.total).toBe(30);
  });

  it.each([
    ['nada', [], 'Elige al menos un producto'],
    ['de otro ticket', [{ ticket_line: 9, quantity: 1, destination: 'venta' }], 'no es de este ticket'],
    ['cero', [{ ticket_line: 1, quantity: 0, destination: 'venta' }], 'mayor que cero'],
    ['negativo', [{ ticket_line: 1, quantity: -1, destination: 'venta' }], 'mayor que cero'],
    ['texto', [{ ticket_line: 1, quantity: 'x', destination: 'venta' }], 'mayor que cero'],
    ['media pieza', [{ ticket_line: 1, quantity: 0.5, destination: 'venta' }], 'piezas enteras'],
    ['sin destino', [{ ticket_line: 1, quantity: 1 }], 'a merma'],
    ['de más', [{ ticket_line: 1, quantity: 11, destination: 'venta' }], 'se vendieron 10'],
    ['de más partido en dos', [{ ticket_line: 1, quantity: 6, destination: 'venta' }, { ticket_line: 1, quantity: 5, destination: 'merma' }], 'se vendieron 10'],
    ['repetido', [{ ticket_line: 1, quantity: 1, destination: 'venta' }, { ticket_line: 1, quantity: 1, destination: 'venta' }], 'dos veces'],
  ])('%s: no', (_n, lines, motivo) => {
    expect(pide(lines).motivos.join(' ')).toContain(motivo);
  });

  it('cuenta lo de devoluciones anteriores', () => {
    expect(pide([{ ticket_line: 1, quantity: 3, destination: 'venta' }], new Map([[1, 8]])).motivos.join()).toContain('ya se devolvieron 8');
  });

  it('el granel sí acepta fracciones', () => {
    expect(pide([{ ticket_line: 2, quantity: 0.75, destination: 'venta' }])).toMatchObject({ motivos: [], total: 15 });
  });
});

describe('[MCP.72] cuánto dinero se regresa', () => {
  const p = { ticket: 100, nota: 30, notasAntes: 0, regresadoAntes: 0 };
  it('pagó todo: se regresa la nota completa', () => expect(dineroARegresar({ ...p, cobrado: 100 })).toBe(30));
  it('en la puerta pagó sólo lo que se quedó: hay nota y no hay dinero', () => expect(dineroARegresar({ ...p, cobrado: 70 })).toBe(0));
  it('pagó una parte: sólo lo que pagó de más', () => expect(dineroARegresar({ ...p, cobrado: 85 })).toBe(15));
  it('no se entregó: no hay dinero', () => expect(dineroARegresar({ ...p, cobrado: 0, nota: 100 })).toBe(0));
  it('la segunda parcial no regresa lo de la primera', () => expect(dineroARegresar({ ...p, cobrado: 100, notasAntes: 70, regresadoAntes: 70 })).toBe(30));
  it('sin registro del cobro no se inventa un cero', () => expect(dineroARegresar({ ...p, cobrado: null })).toBeNull());
  it('cómo se cobró', () => {
    expect(comoSeCobro({ entregado: true, enGuia: true, efectivo: 50, transferencia: 0 })).toEqual({ medio: 'efectivo', cobrado: 50 });
    expect(comoSeCobro({ entregado: true, enGuia: true, efectivo: 50, transferencia: 5 })).toEqual({ medio: 'mixto', cobrado: 55 });
    expect(comoSeCobro({ entregado: false, enGuia: true, efectivo: null, transferencia: null })).toEqual({ medio: 'sin_cobrar', cobrado: 0 });
    expect(comoSeCobro({ entregado: false, enGuia: false, efectivo: null, transferencia: null })).toEqual({ medio: 'sin_dato', cobrado: null });
  });
});

describe('[MCP.72] qué nota es de cada devolución', () => {
  const n = (folio: string, importe: number, fecha = '2026-12-17') => ({ folio, importe, fecha });
  const a = (id: string, amount: number, desde = '2026-12-17') => ({ id, amount, desde });
  it('dos parciales: cada una con la de su importe, aunque lleguen al revés', () => {
    const x = repartirNotas([a('A', 30), a('B', 20)], [n('UA2501-0001', 20), n('UA2501-0002', 30)], new Set());
    expect([x.de.get('A')?.folio, x.de.get('B')?.folio, x.sueltas]).toEqual(['UA2501-0002', 'UA2501-0001', []]);
  });
  it('dos del mismo importe no comparten nota', () => {
    const x = repartirNotas([a('A', 30), a('B', 30)], [n('UA2501-0001', 30)], new Set());
    expect([x.de.get('A')?.folio, x.de.has('B')]).toEqual(['UA2501-0001', false]);
  });
  it('por otro importe sólo se propone si no hay duda', () => {
    expect(repartirNotas([a('A', 30)], [n('UA2501-0001', 25)], new Set()).de.get('A')?.folio).toBe('UA2501-0001');
    expect(repartirNotas([a('A', 30), a('B', 10)], [n('UA2501-0001', 25)], new Set()).de.size).toBe(0);
  });
  it('una usada o anterior a la devolución no es suya', () => {
    expect(repartirNotas([a('A', 30)], [n('UA2501-0001', 30)], new Set(['UA2501-0001'])).de.size).toBe(0);
    const x = repartirNotas([a('A', 30)], [n('UA2501-0001', 30, '2026-12-01')], new Set());
    expect([x.de.size, x.sueltas.length]).toEqual([0, 1]);
  });
});

describe('[MCP.72] con qué se puede cerrar', () => {
  const base = {
    autorizado: 30, nota: { folio: 'UA2501-0000001', fecha: '2026-12-17', importe: 30 }, ligada: true, hoy: '2026-12-17', fechaTicket: '2026-12-16',
    motivo: '', medio: 'efectivo', cobro: 'efectivo' as const, regresa: 30 as number | null, puedeOtroDia: false,
  };
  it('lo normal cierra sin explicar nada', () => expect(motivosParaCerrar(base)).toEqual([]));
  it.each([
    ['por más de lo autorizado', { nota: { ...base.nota, importe: 31 }, motivo: 'porque sí' }, 'por más'],
    ['por menos sin explicar', { nota: { ...base.nota, importe: 20 } }, 'por menos'],
    ['sin liga y sin explicar', { ligada: false }, 'no está ligada'],
    ['anterior al ticket', { nota: { ...base.nota, fecha: '2026-12-01' }, motivo: 'porque sí', puedeOtroDia: true }, 'anterior al ticket'],
    ['transferencia', { medio: 'transferencia' }, 'efectivo'],
    ['se cobró por transferencia', { cobro: 'transferencia' }, 'efectivo'],
    ['ya pagó y dicen que no hay dinero', { medio: 'sin_dinero' }, 'falta regresarle'],
    ['no pagó y quieren darle dinero', { regresa: 0 }, 'no hay dinero'],
    ['otro día, la cajera', { nota: { ...base.nota, fecha: '2026-12-16' }, motivo: 'ayer no vino' }, 'encargada'],
    ['otro día, la encargada sin explicar', { nota: { ...base.nota, fecha: '2026-12-16' }, puedeOtroDia: true }, 'de dónde sale'],
  ])('%s: no', (_n, mas, motivo) => {
    expect(motivosParaCerrar({ ...base, ...(mas as object) }).join(' ')).toContain(motivo);
  });
  it('otro día, la encargada con su razón: sí', () => {
    expect(motivosParaCerrar({ ...base, nota: { ...base.nota, fecha: '2026-12-16' }, puedeOtroDia: true, motivo: 'sale del fondo de hoy' })).toEqual([]);
  });
  it('sin dinero que mover, el día no importa', () => {
    expect(motivosParaCerrar({ ...base, nota: { ...base.nota, fecha: '2026-12-16' }, regresa: 0, medio: 'sin_dinero' })).toEqual([]);
  });
  it('folios', () => {
    expect(['UA2501-0000106', '01ua2101-0000106', 'UD1004-0000106', 'UA2501', ''].map(folioDeNota)).toEqual(['UA2501-0000106', 'UA2101-0000106', null, null, null]);
  });
});
