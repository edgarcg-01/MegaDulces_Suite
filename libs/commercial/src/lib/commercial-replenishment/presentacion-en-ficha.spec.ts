import { presentacionEnFicha, rechazoDelTraspaso } from './ficha-kepler';

/**
 * `[PQ.197]` DT31 — en qué unidad de la ficha de QUIEN SURTE cae lo que se levantó. Fichas reales de la 08
 * salvo las de laboratorio; los esperados salen de la decisión («en la unidad levantada es en la que se
 * escribe») y de lo que dice cada ficha, no del código.
 */
describe('[PQ.197] presentacionEnFicha', () => {
  const F32008 = { c11: 'PAQ', c77: '51.5', c78: '51.50', c79: '720.99', c80: 'PAQ', c81: '1.00', c83: 'CJA', c84: '14.00' };
  const F17104 = { c11: 'KG', c77: '46.55', c78: '46.55', c79: '931.00', c80: 'KG', c81: '1.00', c83: 'BTO', c84: '20.00' };
  const en = (f: Parameters<typeof presentacionEnFicha>[0], unidad: string, factor: number, ppc: number | null = null) => {
    const r = presentacionEnFicha(f, { unidad, factor }, ppc);
    return r.ok ? `${r.valor.unidad}×${r.valor.factor} sobre ${r.valor.unidad_base}` : r.motivo;
  };

  it('el rótulo y el factor coinciden: la unidad pedida', () => {
    expect(en(F32008, 'CJA', 14)).toBe('CJA×14 sobre PAQ');
    expect(en(F32008, 'paq ', 1)).toBe('PAQ×1 sobre PAQ');
    expect(en(F17104, 'BTO', 20)).toBe('BTO×20 sobre KG');
  });
  it('un rótulo repetido se decide por el factor: PAQ suelto y PAQ de 24', () => {
    const f = { c11: 'PAQ', c77: '10', c80: 'PAQ', c81: '24', c83: '', c84: '' };
    expect(en(f, 'PAQ', 1)).toBe('PAQ×1 sobre PAQ');
    expect(en(f, 'PAQ', 24)).toBe('PAQ×24 sobre PAQ');
  });
  it('otro rótulo, pero el factor es el de la caja: el rótulo de la ficha', () => {
    expect(en(F17104, 'CJA', 20)).toBe('BTO×20 sobre KG');
  });
  it('la base con otro nombre vale sólo si la caja de los dos lados es la misma', () => {
    expect(en(F32008, 'PZA', 1, 14)).toBe('PAQ×1 sobre PAQ');
    expect(en(F32008, 'PZA', 1, 12)).toBe('sin_unidad_en_ficha');
    expect(en(F32008, 'PZA', 1, null)).toBe('sin_unidad_en_ficha');
  });
  it('⛔ mismo rótulo con otro factor no es la misma unidad', () => {
    expect(en(F32008, 'CJA', 12, 12)).toBe('factor_distinto');
  });
  it('⛔ la unidad de en medio que la ficha no tiene no se aproxima', () => {
    expect(en(F17104, 'PAQ', 2, 20)).toBe('sin_unidad_en_ficha');
  });
  it('⛔ la ficha rotula la caja y no dice cuántas trae', () => {
    expect(en({ c11: 'PZA', c77: '10', c80: 'PZA', c81: '1', c83: 'CJA', c84: '0' }, 'CJA', 12, 12)).toBe('factor_distinto');
  });
  it('⛔ una caja sin rótulo en la ficha no se inventa', () => {
    expect(en({ c11: 'PZA', c77: '10', c80: '', c81: '', c83: '', c84: '12' }, 'CJA', 12, 12)).toBe('sin_unidad_en_ficha');
  });
  it('⛔ sin ficha o sin unidad base', () => {
    expect(en(undefined, 'CJA', 12)).toBe('sin_ficha_origen');
    expect(en({ c11: ' ', c83: 'CJA', c84: '12' }, 'CJA', 12)).toBe('sin_ficha_origen');
  });

  it('`rechazoDelTraspaso` revisa por unidad cuando la recibe', () => {
    const r = (cantidad: number, unidad: string, factor: number, fila: object, piezasPorCaja: number | null) =>
      rechazoDelTraspaso({ sku: 'x', piezasPorCaja, ficha: undefined, fila, levantada: { cantidad, unidad, factor } });
    expect(r(40, 'CJA', 14, F32008, 14)).toBeNull();
    // Antes no pasaba: la base (19.75 KG) no es entera, pero el bulto sí.
    expect(r(1, 'BTO', 19.75, { ...F17104, c84: '19.75' }, 19.75)).toBeNull();
    expect(r(1.5, 'BTO', 20, F17104, 20)).toBe('sin_piezas_enteras');
    expect(r(1, 'PZA', 1, { c11: 'PZA', c83: 'CJA', c84: '3000' }, 3000)).toBe('sin_piezas_enteras');
    expect(r(5, 'DSP', 2, F17104, 20)).toBe('sin_unidad_en_ficha');
    expect(r(40, 'CJA', 14, F32008, null)).toBe('sin_factor_suite');
  });
});
