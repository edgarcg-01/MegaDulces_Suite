
import { diferenciasConElVale, reinicioPosible, selectConCambios, type RenglonDelVale } from './kepler-orden-entrada';

/** `[PQ.112.6]` Las reglas puras del escritor de la orden de entrada (E4a, anexo R §9b). */
const VALE: RenglonDelVale[] = [
  { renglon: 1, sku: '75086', cantidad: 1470, unidad: 'PAQ', almacen: '1' },
  { renglon: 2, sku: '83006', cantidad: 12.5, unidad: 'KG', almacen: '1' },
];

describe('diferenciasConElVale (DR31: sólo se escribe lo que cuadra con el vale)', () => {
  it('cuadra: lo recibido es lo del vale, renglón por renglón', () => {
    expect(diferenciasConElVale(VALE, [{ renglon: 2, cantidad: 12.5 }, { renglon: 1, cantidad: 1470 }])).toEqual([]);
  });

  it('cuadra con la holgura del double de Kepler, y no más allá', () => {
    expect(diferenciasConElVale(VALE, [{ renglon: 1, cantidad: 1470 }, { renglon: 2, cantidad: 12.5000000001 }])).toEqual([]);
    expect(diferenciasConElVale(VALE, [{ renglon: 1, cantidad: 1470 }, { renglon: 2, cantidad: 12.501 }])).toHaveLength(1);
  });

  it('de menos: lo dice con el producto, lo del vale y lo recibido', () => {
    expect(diferenciasConElVale(VALE, [{ renglon: 1, cantidad: 1400 }, { renglon: 2, cantidad: 12.5 }]))
      .toEqual(['75086: el vale trae 1470 PAQ y se recibieron 1400']);
  });

  it('de más también es diferencia', () => {
    expect(diferenciasConElVale(VALE, [{ renglon: 1, cantidad: 1471 }, { renglon: 2, cantidad: 12.5 }])).toHaveLength(1);
  });

  it('un renglón del vale sin recibir', () => {
    expect(diferenciasConElVale(VALE, [{ renglon: 1, cantidad: 1470 }])).toEqual(['83006: el vale trae 12.5 KG y no se recibió']);
  });

  it('un renglón que el vale no trae, uno repetido y una cantidad ilegible', () => {
    const d = diferenciasConElVale(VALE, [
      { renglon: 1, cantidad: 1470 }, { renglon: 1, cantidad: 1470 }, { renglon: 2, cantidad: Number.NaN }, { renglon: 3, cantidad: 5 },
    ]);
    expect(d).toContain('el renglón 1 viene dos veces en lo recibido');
    expect(d).toContain('renglón 2: cantidad ilegible (NaN)');
    expect(d).toContain('el renglón 3 no está en el vale');
  });

  it('un renglón en cero sin recibir no es diferencia; recibir algo de él sí', () => {
    const vale = [...VALE, { renglon: 3, sku: '59082', cantidad: 0, unidad: 'PZA', almacen: '1' }, { renglon: 4, sku: '', cantidad: 0, unidad: '', almacen: '0' }];
    const completo = [{ renglon: 1, cantidad: 1470 }, { renglon: 2, cantidad: 12.5 }];
    expect(diferenciasConElVale(vale, completo)).toEqual([]);
    expect(diferenciasConElVale(vale, [...completo, { renglon: 3, cantidad: 4 }])).toEqual(['59082: el vale trae 0 PZA y se recibieron 4']);
  });

  it('nada recibido contra un vale con renglones: no cuadra', () => {
    expect(diferenciasConElVale(VALE, [])).toHaveLength(2);
  });
});

describe('reinicioPosible (§3g: si el último movimiento es de otro mes, no se escribe)', () => {
  it('todo en el mes de la orden: no hay reinicio', () => {
    expect(reinicioPosible(['2026-12-02', '2026-12-15', '2026-12-01'], '2026-12-16')).toBe(false);
  });

  it('el último movimiento es de noviembre y la orden de diciembre: posible reinicio (el caso del ensayo, 75086)', () => {
    expect(reinicioPosible(['2026-09-07', '2026-11-28', '2026-09-07'], '2026-12-16')).toBe(true);
  });

  it('manda el MÁS reciente de los tres, no el primero', () => {
    expect(reinicioPosible(['2026-09-07', '2026-12-10', null], '2026-12-16')).toBe(false);
  });

  it('la fecha vacía de Kepler (1800-01-01) no cuenta como movimiento', () => {
    expect(reinicioPosible(['1800-01-01', '2026-12-03', '1800-01-01'], '2026-12-16')).toBe(false);
    expect(reinicioPosible(['1800-01-01', null, '1800-01-01'], '2026-12-16')).toBe(false);
  });

  it('cambio de año también es otro mes', () => {
    expect(reinicioPosible(['2026-12-31'], '2027-01-02')).toBe(true);
  });
});

describe('selectConCambios (la copia del vale con las columnas que cambian)', () => {
  const COLS = [
    { nombre: 'c1', tipo: 'character varying(2)' },
    { nombre: 'c4', tipo: 'numeric(2,0)' },
    { nombre: 'c6', tipo: 'character varying(7)' },
  ];

  it('copia lo que no cambia y pone el cast de cada columna', () => {
    expect(selectConCambios(COLS, 'v', { c4: '40', c6: '$4' })).toEqual({
      lista: 'c1,c4,c6',
      valores: '(v.c1)::character varying(2),(40)::numeric(2,0),($4)::character varying(7)',
    });
  });

  it('un cambio a una columna que no existe se rechaza, no se ignora', () => {
    expect(() => selectConCambios(COLS, 'v', { c99: '1' })).toThrow(/c99 no existe/);
  });

  it('un nombre o un tipo raro del catálogo frena antes de armar SQL', () => {
    expect(() => selectConCambios([{ nombre: 'c1; drop', tipo: 'text' }], 'v', {})).toThrow(/nombre inesperado/);
    expect(() => selectConCambios([{ nombre: 'c1', tipo: "text'); --" }], 'v', {})).toThrow(/tipo inesperado/);
    expect(() => selectConCambios(COLS, 'v x', {})).toThrow(/alias/);
  });
});
