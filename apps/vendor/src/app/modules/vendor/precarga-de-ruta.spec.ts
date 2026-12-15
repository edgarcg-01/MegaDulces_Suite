import {
  MAX_PAGINAS_CARTERA,
  agruparPorLista,
  estadoDePrecarga,
  listaDeCliente,
  paginasDeCartera,
  precargoHoy,
  type ResultadoPrecarga,
} from './precarga-de-ruta';

/**
 * `[VTK.30]` La regla de la precarga de la ruta.
 * Negativas: un cliente sin lista NO se cuenta como guardado; «ruta guardada» NO se dice si faltó algo;
 * las páginas NO crecen sin tope.
 */
const LISTAS = [
  { id: 'L-default', is_default: true },
  { id: 'L-mayoreo' },
];

describe('listaDeCliente', () => {
  it('la suya si existe; si no, la de default', () => {
    expect(listaDeCliente({ default_price_list_id: 'L-mayoreo' }, LISTAS)?.id).toBe('L-mayoreo');
    expect(listaDeCliente({ default_price_list_id: null }, LISTAS)?.id).toBe('L-default');
    expect(listaDeCliente({ default_price_list_id: 'L-borrada' }, LISTAS)?.id).toBe('L-default');
  });

  it('NEGATIVA: sin la suya y sin default, no hay lista', () => {
    expect(listaDeCliente({ default_price_list_id: 'L-borrada' }, [{ id: 'L-mayoreo' }])).toBeUndefined();
  });
});

describe('agruparPorLista', () => {
  it('un grupo por lista: un catálogo por grupo, no uno por cliente', () => {
    const clientes = [
      { id: 'a', default_price_list_id: null },
      { id: 'b', default_price_list_id: 'L-mayoreo' },
      { id: 'c', default_price_list_id: null },
    ];
    const { porLista, sinLista } = agruparPorLista(clientes, LISTAS);
    expect(porLista.size).toBe(2);
    expect(porLista.get('L-default')!.map((c) => c.id)).toEqual(['a', 'c']);
    expect(porLista.get('L-mayoreo')!.map((c) => c.id)).toEqual(['b']);
    expect(sinLista).toEqual([]);
  });

  it('NEGATIVA: el cliente sin lista queda aparte, no en un grupo', () => {
    const { porLista, sinLista } = agruparPorLista([{ id: 'x', default_price_list_id: 'L-borrada' }], [{ id: 'L-mayoreo' }]);
    expect(porLista.size).toBe(0);
    expect(sinLista.map((c) => c.id)).toEqual(['x']);
  });
});

describe('paginasDeCartera', () => {
  it('174 clientes de 200 en 200 = 1 página; 450 = 3', () => {
    expect(paginasDeCartera(174, 200)).toBe(1);
    expect(paginasDeCartera(450, 200)).toBe(3);
  });

  it(`NEGATIVA: nunca más de ${MAX_PAGINAS_CARTERA} páginas, ni menos de 1`, () => {
    expect(paginasDeCartera(1_000_000, 200)).toBe(MAX_PAGINAS_CARTERA);
    expect(paginasDeCartera(0, 200)).toBe(1);
    expect(paginasDeCartera(Number.NaN, 200)).toBe(1);
  });
});

describe('estadoDePrecarga', () => {
  const base: ResultadoPrecarga = { clientes: 174, guardados: 174, sinLista: 0, listasFallidas: 0, productos: 9429, incompleta: false };

  it('todo guardado: lo dice con número', () => {
    const e = estadoDePrecarga(base, '13:20');
    expect(e.estado).toBe('ok');
    expect(e.estado !== 'guardando' && e.texto).toContain('174 clientes');
    expect(e.estado !== 'guardando' && e.texto).toContain('9,429 productos');
  });

  it('NEGATIVA: si faltó algo NO dice «ruta guardada»: dice cuántos y por qué', () => {
    const e = estadoDePrecarga({ ...base, guardados: 170, sinLista: 4 }, '13:20');
    expect(e.estado).toBe('parcial');
    const t = e.estado !== 'guardando' ? e.texto : '';
    expect(t).toContain('170 de 174');
    expect(t).toContain('4 sin lista de precios');
    expect(t).not.toMatch(/Ruta guardada/);
  });

  it('NEGATIVA: la ruta que trae más clientes de los que se pidieron es parcial aunque cuadren', () => {
    expect(estadoDePrecarga({ ...base, incompleta: true }, '13:20').estado).toBe('parcial');
  });

  it('NEGATIVA: un resultado sin números (respuesta rara) es falla, no «ruta guardada»', () => {
    expect(estadoDePrecarga({} as ResultadoPrecarga, '13:20').estado).toBe('fallo');
    expect(estadoDePrecarga({ ...base, productos: undefined as unknown as number }, '13:20').estado).toBe('fallo');
  });

  it('sin resultado o sin nada guardado = falla', () => {
    expect(estadoDePrecarga(null, '13:20').estado).toBe('fallo');
    expect(estadoDePrecarga({ ...base, guardados: 0, listasFallidas: 1 }, '13:20').estado).toBe('fallo');
    const vacia = estadoDePrecarga({ ...base, clientes: 0, guardados: 0 }, '13:20');
    expect(vacia.estado !== 'guardando' && vacia.texto).toContain('no trae clientes');
  });
});

describe('precargoHoy', () => {
  it('sólo si la última precarga es de hoy', () => {
    expect(precargoHoy('2026-11-23', '2026-11-23')).toBe(true);
    expect(precargoHoy('2026-11-22', '2026-11-23')).toBe(false);
    expect(precargoHoy(null, '2026-11-23')).toBe(false);
  });
});
