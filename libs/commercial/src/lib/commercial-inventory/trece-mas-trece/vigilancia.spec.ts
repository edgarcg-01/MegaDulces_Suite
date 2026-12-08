/**
 * `[ICR.13+13.O8]` La vigilancia del 13+13, SIN base: las tres listas de pistas que la especificación (§7) promete
 * para lo que quedó fuera de alcance el 8 (`database/scripts/icr/vigilancia-13-13.js`).
 *
 * Cada lista tiene aquí su caso conocido de Yurécuaro con la FORMA real (el Milky Way de 19 paquetes guardados como
 * cajas; el anaquel TA13 contado con los productos de TA01) y sus controles: el caso que NO debe salir, y el umbral
 * torcido que lo hace salir. La corrida sobre el folio real está en la especificación, §10 «O8 · La vigilancia».
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/scripts/icr/vigilancia-13-13.js')) as any;

const renglon = (contado: number, kepler: number, factores: number[], sku = 'S1') => ({ item_id: 'i-' + sku, sku, nombre: 'Producto ' + sku, contado, kepler, factores, donde: ['TA011'], quienes: ['Ana'] });

describe('[ICR.13+13.O8] vigilancia · la unidad: la diferencia cuadra con otra presentación', () => {
  it('⭐ el caso conocido: 19 paquetes de 6 guardados como cajas de 192 (3,650 contra un Kepler de 125)', () => {
    const [x, ...resto] = V.unidadSospechosa([renglon(3650, 125, [192, 6])]);
    expect(resto).toEqual([]);
    expect(x.se_conto_por).toBe(6);
    expect(x.se_guardo_por).toBe(192);
    expect(x.seria).toBeCloseTo(114.063, 2);
    expect(x.sentido).toBe('anotado de más');
  });

  it('⛔ control: sin la presentación de 6 (la que el folio no vio) ese mismo renglón NO sale — por eso se lee la escalera', () => {
    expect(V.unidadSospechosa([renglon(3650, 125, [192])])).toEqual([]);
  });

  it('una caja tecleada como pieza sale «de menos»', () => {
    const [x] = V.unidadSospechosa([renglon(12, 180, [15])]);
    expect([x.se_conto_por, x.se_guardo_por, x.sentido, x.seria]).toEqual([15, 1, 'anotado de menos', 180]);
  });

  it('no sale lo que ya coincide, lo anotado en cero, ni Kepler en cero o negativo', () => {
    // Cada uno tiene una presentación que lo «explicaría» (100 × 101 / 100 = 101; 12 / 12 = 1 contra 0): lo frena la guarda, no la aritmética.
    expect(V.unidadSospechosa([renglon(100, 101, [100, 101]), renglon(0, 120, [12]), renglon(12, 0, [12]), renglon(12, -1, [12])])).toEqual([]);
  });

  it('no sale si la hipótesis no borra casi toda la diferencia (100 contra 1,000 con cajas de 12 deja 200)', () => {
    const r = [renglon(100, 1000, [12])];
    expect(V.unidadSospechosa(r)).toEqual([]);
    // El umbral es lo que lo frena: torcido, sale.
    expect(V.unidadSospechosa(r, undefined, { ...V.UMBRALES, unidad_max_parte_de_la_diferencia: 1, unidad_max_parte_de_kepler: 1 })).toHaveLength(1);
  });

  it('no sale si lo que queda sigue lejos de Kepler, aunque sea poco frente a la diferencia (10,000 contra 100 con cajas de 80 deja 25)', () => {
    const r = [renglon(10000, 100, [80])];
    expect(V.unidadSospechosa(r)).toEqual([]);
    expect(V.unidadSospechosa(r, undefined, { ...V.UMBRALES, unidad_max_parte_de_kepler: 0.3 })).toHaveLength(1);
  });

  it('con cantidades chicas no basta la pieza de tolerancia: 3 contra 1 con unidad de 2 no sale; con unidad de 3, sí', () => {
    expect(V.unidadSospechosa([renglon(3, 1, [2])])).toEqual([]);
    expect(V.unidadSospechosa([renglon(3, 1, [3])])).toHaveLength(1);
  });

  it('entre dos hipótesis elige la que deja menos diferencia, y ordena por la diferencia más grande', () => {
    const r = V.unidadSospechosa([renglon(12, 180, [14, 15], 'A'), renglon(3650, 125, [192, 6], 'B')]);
    expect(r.map((x: any) => x.sku)).toEqual(['B', 'A']);
    expect(r[1].se_conto_por).toBe(15);
  });

  it('un factor repetido, nulo o no positivo no rompe nada', () => {
    expect(V.unidadSospechosa([renglon(12, 180, [15, 15, 0, -3, Number.NaN])])).toHaveLength(1);
  });
});

const anaquel = (codigo: string, productos: string[], personas = ['Ana']) => ({ aisle_id: 'a-' + codigo, codigo, productos: new Set(productos), personas: new Set(personas) });
const serie = (prefijo: string, n: number) => Array.from({ length: n }, (_, i) => `${prefijo}${i}`);

describe('[ICR.13+13.O8] vigilancia · anaqueles que repiten a otro', () => {
  it('⭐ el caso conocido: TA13 con 47 productos, 46 de ellos también en TA01 (57 productos)', () => {
    const ta01 = anaquel('TA01', [...serie('p', 46), ...serie('solo01-', 11)]);
    const ta13 = anaquel('TA13', [...serie('p', 46), 'solo13'], ['Beto']);
    const [x, ...resto] = V.anaquelesQueRepiten([ta13, ta01, anaquel('TB02', serie('otro', 40))]);
    expect(resto).toEqual([]);
    expect([x.a.codigo, x.b.codigo, x.comunes, x.chico]).toEqual(['TA01', 'TA13', 46, 'TA13']);
    expect(x.parte).toBeCloseTo(46 / 47, 6);
  });

  it('⛔ controles: 4 productos en común no alcanzan; 5 de 12 (42 %) tampoco; 6 de 12, sí', () => {
    const base = serie('p', 12);
    const con = (n: number) => V.anaquelesQueRepiten([anaquel('A', base), anaquel('B', [...base.slice(0, n), ...serie('q', 12 - n)])]);
    expect(con(4)).toEqual([]);
    expect(con(5)).toEqual([]);
    expect(con(6)).toHaveLength(1);
    // 4 productos, TODOS dentro del otro (100 %): la parte alcanza, el mínimo de productos no.
    expect(V.anaquelesQueRepiten([anaquel('A', serie('p', 30)), anaquel('B', serie('p', 4))])).toEqual([]);
    // Con el mínimo de productos torcido a 4 y la parte a 30 %, el de 4 sale: los umbrales son lo que frena.
    expect(V.anaquelesQueRepiten([anaquel('A', base), anaquel('B', [...base.slice(0, 4), ...serie('q', 8)])], { ...V.UMBRALES, repiten_min_comunes: 4, repiten_min_parte: 0.3 })).toHaveLength(1);
  });

  it('la parte se mide sobre el anaquel más chico: 10 productos, todos dentro de uno de 100', () => {
    const [x] = V.anaquelesQueRepiten([anaquel('GRANDE', serie('p', 100)), anaquel('CHICO', serie('p', 10))]);
    expect([x.comunes, x.parte, x.chico]).toEqual([10, 1, 'CHICO']);
  });

  it('cada par sale una vez y ningún anaquel contra sí mismo; primero el que más repite', () => {
    const r = V.anaquelesQueRepiten([anaquel('A', serie('p', 10)), anaquel('B', serie('p', 10)), anaquel('C', [...serie('p', 6), ...serie('c', 4)])]);
    expect(r.map((x: any) => `${x.a.codigo}-${x.b.codigo}`)).toEqual(['A-B', 'A-C', 'B-C']);
    expect(r[0].parte).toBe(1);
  });
});

describe('[ICR.13+13.O8] vigilancia · niveles declarados vacíos, por persona', () => {
  const vacio = (bin: string, quien: string) => ({ bin_id: bin, declared_by: quien });

  it('señala a quien declara vacíos 3 o más niveles que son 30 % o más de los que trabajó', () => {
    const conCaptura = new Map([
      ['ana', new Set(['n1', 'n2'])],
      ['zoe', new Set(serie('z', 17))],
    ]);
    const r = V.vaciosPorPersona(
      [vacio('v1', 'ana'), vacio('v2', 'ana'), vacio('v3', 'ana'), vacio('w1', 'beto'), vacio('w2', 'beto'), vacio('x1', 'zoe'), vacio('x2', 'zoe'), vacio('x3', 'zoe')],
      conCaptura,
    );
    const de = (p: string) => r.find((x: any) => x.persona === p);
    expect([de('ana').vacios, de('ana').niveles_trabajados, de('ana').senalada]).toEqual([3, 5, true]);
    // 2 de 2 es el 100 %, pero dos niveles no alcanzan para señalar a nadie.
    expect([de('beto').vacios, de('beto').parte, de('beto').senalada]).toEqual([2, 1, false]);
    // 3 de 20 es el 15 %.
    expect([de('zoe').vacios, de('zoe').niveles_trabajados, de('zoe').senalada]).toEqual([3, 20, false]);
    expect(r[0].persona).toBe('ana');
  });

  it('un nivel declarado vacío donde esa misma persona sí anotó algo se cuenta aparte, y el nivel no se cuenta dos veces', () => {
    const [x] = V.vaciosPorPersona([vacio('n1', 'ana'), vacio('v2', 'ana')], new Map([['ana', new Set(['n1', 'n2'])]]));
    expect([x.vacios, x.vacios_con_captura, x.niveles_trabajados]).toEqual([2, 1, 3]);
  });
});

describe('[ICR.13+13.O8] vigilancia · armar con lo leído', () => {
  let n = 0;
  const captura = (o: Record<string, unknown>) => ({
    scan_uuid: `s${String(++n).padStart(4, '0')}`,
    slot: 'count_1',
    applied_at: new Date(Date.UTC(2026, 11, 8, 15, 0, n)).toISOString(),
    capture_kind: 'add',
    undoes_scan_uuid: null as string | null,
    unit: 'PZA',
    unit_factor: 1,
    ...o,
  });
  const lectura = () => {
    n = 0;
    const items = [
      { item_id: 'milky', sku: '06002', nombre: 'Choc de 6', expected_qty: 125, unit_factor: 192, factor_de_la_vuelta: null },
      { item_id: 'sano', sku: 'S2', nombre: 'Sano', expected_qty: 10, unit_factor: 1, factor_de_la_vuelta: null },
      ...serie('p', 6).map((p) => ({ item_id: p, sku: p, nombre: p, expected_qty: 5, unit_factor: 1, factor_de_la_vuelta: null })),
    ];
    const mal = captura({ item_id: 'milky', aisle_id: 'r1', bin_id: 'b11', applied_by: 'ana', quantity: 5000, quantity_native: 5000 });
    const capturas = [
      // ⛔ Se guardó `quantity` (lo tecleado, 19) y `quantity_native` (lo convertido, 3,648): la lista usa lo convertido.
      captura({ item_id: 'milky', aisle_id: 'r1', bin_id: 'b11', applied_by: 'ana', quantity: 19, quantity_native: 3648, unit: 'CJA', unit_factor: 192 }),
      captura({ item_id: 'milky', aisle_id: 'r2', bin_id: 'b21', applied_by: 'beto', quantity: 2, quantity_native: 2 }),
      mal,
      captura({ item_id: 'milky', aisle_id: 'r1', bin_id: 'b11', applied_by: 'ana', capture_kind: 'undo', undoes_scan_uuid: mal.scan_uuid, quantity_native: null }),
      captura({ item_id: 'sano', aisle_id: 'r1', bin_id: 'b11', applied_by: 'ana', quantity_native: 10 }),
      // El mismo surtido en dos anaqueles: r1 (Ana) y r2 (Beto).
      ...serie('p', 6).flatMap((p) => [
        captura({ item_id: p, aisle_id: 'r1', bin_id: 'b12', applied_by: 'ana', quantity_native: 5 }),
        captura({ item_id: p, aisle_id: 'r2', bin_id: 'b21', applied_by: 'beto', quantity_native: 5 }),
      ]),
      captura({ item_id: 'p0', aisle_id: null, bin_id: null, applied_by: 'ana', quantity_native: 1 }),
      captura({ item_id: 'p1', aisle_id: 'r1', bin_id: 'b12', applied_by: 'ana', quantity: 3, quantity_native: 3, unit: 'BOLSA', unit_factor: null }),
    ];
    return {
      folio: { id: 'f', folio: 'INV-X', status: 'in_progress' },
      vuelta: 1,
      racks: [
        { aisle_id: 'r1', codigo: 'TA01' },
        { aisle_id: 'r2', codigo: 'TA13' },
      ],
      items,
      capturas,
      vacios: [
        { aisle_id: 'r1', bin_id: 'b13', declared_by: 'ana', declared_at: '2026-12-08T16:00:00Z' },
        { aisle_id: 'r1', bin_id: 'b14', declared_by: 'ana', declared_at: '2026-12-08T16:00:00Z' },
        { aisle_id: 'r1', bin_id: 'b15', declared_by: 'ana', declared_at: '2026-12-08T16:00:00Z' },
      ],
      niveles: [
        { bin_id: 'b11', codigo: 'TA011' },
        { bin_id: 'b12', codigo: 'TA012' },
        { bin_id: 'b21', codigo: 'TA131' },
      ],
      personas: new Map([
        ['ana', 'Ana'],
        ['beto', 'Beto'],
      ]),
      escalera: new Map([['06002', [6, 192]]]),
      hay_escalera: true,
      parametros: null,
    };
  };

  it('las tres listas salen de las capturas VIVAS, en la cantidad convertida, y con la escalera de Kepler', () => {
    const r = V.armar(lectura());
    // La unidad: el caso conocido, con lo convertido (3,648 + 2), no con lo tecleado (19 + 2), y sin las 5,000 que su dueña deshizo.
    expect(r.unidad.map((x: any) => [x.sku, x.contado, x.se_conto_por, x.se_guardo_por])).toEqual([['06002', 3650, 6, 192]]);
    expect(r.unidad[0].donde).toEqual(['TA011', 'TA131']);
    expect(r.unidad[0].quienes).toEqual(['Ana', 'Beto']);
    // «Sano» coincide con Kepler (10 contra 10): no es pista.
    expect(r.unidad.some((x: any) => x.sku === 'S2')).toBe(false);
    // Los anaqueles: TA13 repite a TA01 (los 6 productos y el de la unidad).
    expect(r.repiten.map((x: any) => [x.a.codigo, x.b.codigo, x.comunes])).toEqual([['TA01', 'TA13', 7]]);
    // Los vacíos: Ana declaró 3 de los 5 niveles que trabajó.
    expect(r.vacios.map((x: any) => [x.nombre, x.vacios, x.niveles_trabajados, x.senalada])).toEqual([['Ana', 3, 5, true]]);
    expect(r.niveles_vacios).toBe(3);
    expect(r.productos_anotados).toBe(8);
    expect(r.anaqueles_con_captura).toBe(2);
  });

  it('lo que no puede ver, lo declara: capturas sin equivalencia, sin anaquel, y una base sin escalera', () => {
    const l = lectura();
    expect(V.armar(l).declarado.join('\n')).toMatch(/1 captura\(s\) sin equivalencia/);
    expect(V.armar(l).declarado.join('\n')).toMatch(/1 captura\(s\) viva\(s\) sin anaquel/);
    expect(V.armar(l).declarado.join('\n')).not.toMatch(/no tiene la escalera/);
    const sin = { ...l, escalera: new Map(), hay_escalera: false };
    expect(V.armar(sin).declarado.join('\n')).toMatch(/no tiene la escalera/);
    // Sin la escalera el caso conocido deja de verse: es lo que la declaración avisa.
    expect(V.armar(sin).unidad).toEqual([]);
  });

  it('las hojas y el resumen: un renglón por pista, y una lista que no existe revienta', () => {
    const r = V.armar(lectura());
    expect(V.filasDe(r, 'unidad')).toHaveLength(2);
    expect(V.filasDe(r, 'unidad')[0]).toEqual(['sku', 'producto', 'dónde se anotó', 'quién', 'anotado', 'Kepler', 'sería', 'pista']);
    expect(V.filasDe(r, 'unidad')[1][7]).toBe('anotado de más: cuadra si se contó en unidad de 6 y se guardó como unidad de 192');
    expect(V.filasDe(r, 'repiten')[1].slice(-2)).toEqual([7, '100 % de TA13']);
    expect(V.filasDe(r, 'vacios')[1]).toEqual(['Ana', 3, 5, '60 %', 0, 'SÍ']);
    expect(() => V.filasDe(r, 'otra')).toThrow(/lista desconocida/);
    const resumen = V.resumenDe(r);
    expect(resumen).toMatch(/unidad\s+1\s/);
    expect(resumen).toMatch(/repiten\s+1\s/);
    expect(resumen).toMatch(/vacios\s+3\s.*1 persona\(s\) señalada\(s\)/);
    expect(resumen).toMatch(/ninguna es un veredicto/);
  });
});
