import { anaquelesIguales, contadoPorAnaquel, elMasParecido, nombreDeAnaquel, paresIguales, sinConfirmar } from './avisos-al-cerrar';
import { capitanEntraAContar } from './capitan-del-folio';
import { decidirAlCierre, type ProductoAlCierre } from './trece-mas-trece/cierre-con-ajuste';
import { marcasSinAparecer } from './trece-mas-trece/por-revisar';

/** Un anaquel inventado: `{a:3}` = 3 piezas del producto `a`. */
const A = (o: Record<string, number>) => new Map(Object.entries(o));

describe('[ICR.8E.13] dos anaqueles que salieron iguales', () => {
  const seis = A({ a: 3, b: 12, c: 7, d: 40, e: 5, f: 9 });

  it('iguales del todo, y el chico metido en el grande', () => {
    expect(anaquelesIguales(seis, seis)).toBe(6);
    expect(anaquelesIguales(seis, A({ a: 3, b: 12, c: 7, d: 40, e: 5, f: 9, g: 1, h: 2, i: 3, j: 4 }))).toBe(6);
    expect(anaquelesIguales(A({ a: 3, b: 12, c: 7, d: 40, e: 5, f: 1 }), seis)).toBe(5);
  });

  it('el mismo surtido con otras cantidades NO es el mismo anaquel', () => {
    expect(anaquelesIguales(seis, A({ a: 4, b: 11, c: 8, d: 39, e: 6, f: 10 }))).toBeNull();
  });

  it('pocos iguales no bastan: menos de cinco, o menos del 60 % del más chico', () => {
    expect(anaquelesIguales(A({ a: 3, b: 12, c: 7, d: 40 }), seis)).toBeNull();
    const diez = A({ a: 3, b: 12, c: 7, d: 40, e: 5, p: 1, q: 1, r: 1, s: 1, t: 1 });
    expect(anaquelesIguales(diez, A({ a: 3, b: 12, c: 7, d: 40, e: 5, v: 2, w: 2, x: 2, y: 2, z: 2 }))).toBeNull();
  });

  it('dos «no hay» no cuentan como coincidencia', () => {
    const ceros = A({ a: 0, b: 0, c: 0, d: 0, e: 0 });
    expect(anaquelesIguales(ceros, ceros)).toBeNull();
  });

  it('se queda con el que más se parece, y lista cada par una vez', () => {
    const todos = new Map([['r1', seis], ['r2', A({ a: 3, b: 12, c: 7, d: 40, e: 5 })], ['r3', seis], ['r4', A({ z: 1 })]]);
    expect(elMasParecido('r1', todos)).toEqual({ aisle_id: 'r3', iguales: 6 });
    expect(elMasParecido('r4', todos)).toBeNull();
    expect(paresIguales(todos).map((p) => `${p.a}-${p.b}`)).toEqual(['r1-r3', 'r1-r2', 'r2-r3']);
  });

  it('lo deshecho y lo corregido no cuentan: la misma lectura que el cierre', () => {
    const f = (o: object) => ({ slot: 'count_1', aisle_id: 'r1', applied_by: 'u', applied_at: '', quantity_native: 1, capture_kind: 'add', ...o }) as never;
    const m = contadoPorAnaquel([
      f({ scan_uuid: '1', item_id: 'a', quantity_native: '3.000' }), f({ scan_uuid: '2', item_id: 'a', quantity_native: '2' }),
      f({ scan_uuid: '3', item_id: 'b', quantity_native: 9 }), f({ scan_uuid: '4', item_id: 'b', capture_kind: 'undo', undoes_scan_uuid: '3', quantity_native: null }),
      f({ scan_uuid: '5', item_id: 'c', quantity_native: 7, aisle_id: null }),
    ]);
    expect([...m.get('r1')!]).toEqual([['a', 5]]);
    expect(m.size).toBe(1);
  });

  it('el nombre es el que la gente conoce, y lo ya contestado no se pregunta otra vez', () => {
    expect(nombreDeAnaquel({ code: 'BB011', zona: 'B', pasillo: 'B', rack: 1 })).toBe('BB01');
    expect(nombreDeAnaquel({ code: 'TI164', zona: 'T', pasillo: 'I', rack: 16 })).toBe('TI16');
    expect(nombreDeAnaquel({ code: 'PISO-3', zona: 'B', pasillo: 'B', rack: 1 })).toBe('PISO-3');
    const avisos = [{ clave: 'igual:x', tipo: 'igual_a_otro' as const, texto: '' }, { clave: 'vacio:y', tipo: 'nivel_vacio_con_mapa' as const, texto: '' }];
    expect(sinConfirmar(avisos, ['igual:x']).map((a) => a.clave)).toEqual(['vacio:y']);
  });
});

describe('[ICR.8E.15] marcas que no aparecieron', () => {
  it('completas desde 3 productos; casi completas desde 5 faltantes y 75 %; las que más faltan primero', () => {
    expect(marcasSinAparecer([
      { marca: 'Entera', esperados: 4, faltan: 4 }, { marca: 'Dos nada más', esperados: 2, faltan: 2 },
      { marca: 'Casi toda', esperados: 19, faltan: 18 }, { marca: 'A medias', esperados: 40, faltan: 20 },
      { marca: 'Chica casi', esperados: 5, faltan: 4 }, { marca: 'Bien', esperados: 30, faltan: 0 },
    ])).toEqual([
      { marca: 'Casi toda', esperados: 19, faltan: 18, completa: false },
      { marca: 'Entera', esperados: 4, faltan: 4, completa: true },
    ]);
  });
});

describe('[ICR.8E.7] el capitán no cuenta su folio', () => {
  it('se detecta sólo si es él quien entra', () => {
    expect(capitanEntraAContar('cap', ['a', 'cap'])).toBe(true);
    expect(capitanEntraAContar('cap', ['a'])).toBe(false);
    expect(capitanEntraAContar(null, ['a'])).toBe(false);
  });
});

describe('[ICR.8E.23] lo apartado por dudoso no se ajusta', () => {
  const confirmado: ProductoAlCierre = {
    kepler: 100, sin_equivalencia: false, factores: [], a_prevencion: false,
    modelo: { cajon: 'resuelto', por: 'recuento_igual_al_primero', contado: 200, final: 200, pendientes: [] },
  };

  it.each(['solo_confirmado', 'tal_cual', 'inicial'] as const)('en «%s»: confirmado se ajusta; apartado, pasa a Prevención', (modo) => {
    expect(decidirAlCierre(confirmado, modo)).toMatchObject({ clase: 'A1', ajusta: true, final: 200 });
    const d = decidirAlCierre({ ...confirmado, apartado: 'se contó dos veces' }, modo);
    expect(d).toMatchObject({ clase: 'P', ajusta: false, final: null, ajuste: 0 });
    expect(d.motivo).toContain('se contó dos veces');
  });

  it('una corrección autorizada después de firmar sigue mandando', () => {
    expect(decidirAlCierre({ ...confirmado, apartado: 'dudoso', corregido: 100 }, 'inicial')).toMatchObject({ clase: 'A1', final: 100 });
  });
});
