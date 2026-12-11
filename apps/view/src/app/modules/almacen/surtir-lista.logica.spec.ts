import type { SurtidorListaPedido } from '@megadulces/contracts';
import {
  diasConPendiente, fechaDeIso, fechaLarga, gruposDelDia, gruposPorTomar, horaCorta, isoDeCelda, isoDeFecha, resumenDelDia,
  sePuedeTomar, textoDeAccion, textoDeEstado, tomadosDelDia, tuyos,
} from './surtir-lista.logica';

/**
 * `[GP.ST.1]` La lista del surtidor: qué día se ve, cómo se agrupa y qué dice cada pedido. Si dijera
 * «Surtir» en uno que surte otra persona, el surtidor camina para nada; si escondiera lo de ayer, se
 * queda sin surtir (la regla de MCP.24: lo atrasado se separa pero a la vista).
 */

const p = (folio: string, x: Partial<SurtidorListaPedido> = {}): SurtidorListaPedido => ({
  id: `id-${folio}`,
  sucursal: '01',
  serie: 1,
  folio,
  code: `UD4001-${folio}`,
  fecha: '2026-12-09',
  hora: '10:00',
  origen: 'TELEMARK',
  cliente_code: 'C1',
  customer_name: 'Cliente de ejemplo',
  vendedor_code: 'V1',
  vendedor_nombre: 'Vendedora A',
  lines: 3,
  total: 100,
  estado: 'libre',
  sin_catalogo: 0,
  wave_id: null,
  wave_code: null,
  tomado_por: null,
  tomado_desde: null,
  pedidos_en_ola: 0,
  ...x,
});

describe('sólo hoy, y lo atrasado a la vista', () => {
  const HOY = '2026-12-09';
  const filas = [
    p('1', { estado: 'libre' }),
    p('2', { estado: 'tomado', tomado_por: 'Otra persona', hora: '09:15' }),
    p('3', { estado: 'en_tanda', pedidos_en_ola: 2 }),
    p('4', { estado: 'sin_catalogo', sin_catalogo: 1 }),
    p('5', { estado: 'tuyo', fecha: '2026-12-08' }),
    p('6', { estado: 'libre', fecha: '2026-12-08' }),
    p('7', { estado: 'tomado', fecha: '2026-12-07' }),
    p('8', { estado: 'libre', fecha: '2026-12-05' }),
    p('9', { estado: 'sin_catalogo', fecha: '2026-12-05' }),
  ];

  it('los días anteriores con algo SIN SURTIR, el más reciente primero; lo que alguien trae no cuenta', () => {
    expect(diasConPendiente(filas, HOY)).toEqual([
      { fecha: '2026-12-08', n: 1 },
      { fecha: '2026-12-05', n: 2 },
    ]);
  });

  it('las cifras del día: por tomar (libre y en tanda) y los que ya surte otra persona', () => {
    expect(resumenDelDia(filas, HOY)).toEqual({ porTomar: 2, surtiendo: 1 });
    expect(resumenDelDia(filas, '2026-12-08')).toEqual({ porTomar: 1, surtiendo: 0 });
  });

  it('la tabla del día deja fuera lo que surte otra persona y lo tuyo; esos van aparte', () => {
    expect(gruposPorTomar(filas, HOY).flatMap((g) => g.pedidos.map((x) => x.folio))).toEqual(['1', '3', '4']);
    expect(gruposPorTomar(filas, '2026-12-08').flatMap((g) => g.pedidos.map((x) => x.folio))).toEqual(['6']);
    expect(tomadosDelDia(filas, HOY).map((x) => x.folio)).toEqual(['2']);
    expect(tuyos(filas).map((x) => x.folio)).toEqual(['5']);
  });

  it('la fecha se dice entera: hoy, ayer o el día', () => {
    expect(fechaLarga(HOY, HOY)).toBe('Hoy · miércoles 9 dic');
    expect(fechaLarga('2026-12-08', HOY)).toBe('Ayer · martes 8 dic');
    expect(fechaLarga('2026-12-07', HOY)).toBe('lunes 7 dic');
  });

  it('el calendario y el YYYY-MM-DD van y vienen sin correrse un día por la zona horaria', () => {
    expect(isoDeCelda({ year: 2026, month: 11, day: 8 })).toBe('2026-12-08');
    expect(isoDeFecha(fechaDeIso('2026-12-01'))).toBe('2026-12-01');
    expect(isoDeFecha(fechaDeIso('2026-01-31'))).toBe('2026-01-31');
  });
});

describe('gruposDelDia', () => {
  it('sólo el día pedido, por vendedora, y dentro el más temprano primero', () => {
    const g = gruposDelDia(
      [
        p('1', { vendedor_nombre: 'Vendedora B', hora: '09:00' }),
        p('2', { vendedor_nombre: 'Vendedora A', hora: '11:00' }),
        p('3', { vendedor_nombre: 'Vendedora A', hora: '08:30' }),
        p('4', { fecha: '2026-12-08' }),
      ],
      '2026-12-09',
    );
    expect(g.map((x) => [x.vendedor, x.pedidos.map((y) => y.folio)])).toEqual([
      ['Vendedora A', ['3', '2']],
      ['Vendedora B', ['1']],
    ]);
  });

  it('sin vendedora va al final como «Sin vendedor»', () => {
    const g = gruposDelDia([p('1', { vendedor_nombre: null }), p('2')], '2026-12-09');
    expect(g.map((x) => x.vendedor)).toEqual(['Vendedora A', 'Sin vendedor']);
  });
});

describe('qué dice cada pedido', () => {
  it('libre, en tanda y tuyo se pueden tomar; tomado y sin catálogo no', () => {
    expect(['libre', 'en_tanda', 'tuyo', 'tomado', 'sin_catalogo'].map((e) => sePuedeTomar({ estado: e as SurtidorListaPedido['estado'] })))
      .toEqual([true, true, true, false, false]);
  });

  it('tomado dice quién y desde cuándo; sin dueño, que se surte desde Reparto', () => {
    expect(textoDeEstado(p('1', { estado: 'tomado', tomado_por: 'Otra persona', tomado_desde: '2026-12-09T16:40:00Z' })))
      .toBe('Lo surte Otra persona desde las 10:40');
    expect(textoDeEstado(p('1', { estado: 'tomado' }))).toBe('Se está surtiendo desde Reparto');
  });

  it('una tanda dice con cuántos pedidos más va', () => {
    expect(textoDeEstado(p('1', { estado: 'en_tanda', pedidos_en_ola: 3 }))).toBe('Va junto con 2 pedidos más: se surten juntos');
    expect(textoDeEstado(p('1', { estado: 'en_tanda', pedidos_en_ola: 2 }))).toBe('Va junto con 1 pedido más: se surten juntos');
  });

  it('sin catálogo dice cuántos productos', () => {
    expect(textoDeEstado(p('1', { estado: 'sin_catalogo', sin_catalogo: 1 }))).toBe('1 producto no está en el catálogo: no se puede surtir aquí');
  });

  it('el botón dice «Tomar»; «Seguir surtiendo» si ya es tuyo', () => {
    expect(textoDeAccion({ estado: 'tuyo' })).toBe('Seguir surtiendo');
    expect(textoDeAccion({ estado: 'libre' })).toBe('Tomar');
  });

  it('horaCorta: hora de México, vacío si no hay fecha', () => {
    expect(horaCorta('2026-12-09T23:05:00Z')).toBe('17:05');
    expect(horaCorta(null)).toBe('');
    expect(horaCorta('no es fecha')).toBe('');
  });
});
