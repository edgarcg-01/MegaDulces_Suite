import type { ProductPriceFieldPlanDto, ProductPriceServerPlanDto, ProductPriceTierDto } from '@megadulces/contracts';
import { warehouseName } from '@megadulces/contracts';
import { rotuloDeCasilla, valorDeCasilla } from './cambios-precio';
import {
  agruparNiveles, avanceDeVolumen, escalasDeHoy, escalasPorProponer, hastaDe, markupPorTeclear, publicadoTexto, rangoTexto, valorDelCampo,
  type EscalaTecleada,
} from './precio-por-volumen';

/** `[CPK.1.7.5]` Lo esperado sale de la ficha (§4.17) y del vocabulario, no del código. Datos inventados (repo público). */

const tramo = (unit: string, level: string, from: string, to: string, markup: string, price: string): ProductPriceTierDto => ({ unit, level, from, to, markup, price });
const HOY = [tramo('PZA', '2', '6.00', '9999.00', '3.0000', '2.58'), tramo('PZA', '1', '3.00', '5.00', '5.0000', '2.63')];
const escalas = () => escalasDeHoy(HOY, ['PZA', 'PAQ', 'PAQ']);
const mover = (es: EscalaTecleada[], fn: (e: EscalaTecleada) => EscalaTecleada) => es.map((e, i) => (i === 0 ? fn({ ...e, tocada: true }) : e));

describe('[CPK.1.7.5] lo que se teclea', () => {
  it('la escala de hoy viene puesta, de menor a mayor; una unidad repetida sale una vez', () => {
    const es = escalas();
    expect(es.map((e) => [e.unidad, e.niveles.length, e.tocada])).toEqual([['PZA', 2, false], ['PAQ', 0, false]]);
    expect(es[0].niveles.map((x) => [x.desde, x.valor, x.hoy?.rango, x.hoy?.precio])).toEqual([['3', '5', '3 a 5', '2.63'], ['6', '3', '6 en adelante', '2.58']]);
    expect(escalasPorProponer(es)).toEqual({ tiers: null, falta: null }); // sin tocar no hay nada que proponer
  });

  it('«hasta» sale del siguiente nivel, aunque se tecleen en otro orden; el último es «en adelante»', () => {
    const es = mover(escalas(), (e) => ({ ...e, niveles: [...e.niveles, { clave: 9, desde: '4', campo: 'precio', valor: '$2.60', hoy: null }] }));
    expect(es[0].niveles.map((x) => hastaDe(es[0].niveles, x))).toEqual([3, null, 5]);
    expect(escalasPorProponer(es).tiers).toEqual([{ unit: 'PZA', levels: [
      { from: '3', to: '3', markup: '5' }, { from: '6', to: null, markup: '3' }, { from: '4', to: '5', price: '2.60' },
    ] }]); // la unidad que no se tocó no viaja
  });

  it('⛔ un nivel a medias no pide plan y dice de qué unidad es', () => {
    for (const malo of [{ desde: '' }, { desde: '3.5' }, { valor: '' }, { valor: 'cinco' }]) {
      const es = mover(escalas(), (e) => ({ ...e, niveles: [{ ...e.niveles[0], ...malo }, e.niveles[1]] }));
      expect(escalasPorProponer(es)).toEqual({ tiers: null, falta: 'Falta completar un nivel de pieza.' });
    }
  });

  it('el campo que no se tecleó lo llena el servidor; sin respuesta, queda vacío y no con el precio viejo', () => {
    const [x] = escalas()[0].niveles;
    const calculadas = [{ unit: 'PZA', removed: 0, levels: [{ from: '3', to: '5', markup: '4.0000', price: '2.6' }] }];
    expect(valorDelCampo('PZA', x, 'precio', null)).toBe('2.63'); // sin mover: el de hoy
    const movido = { ...x, valor: '4' };
    expect(valorDelCampo('PZA', movido, 'markup', calculadas)).toBe('4');
    expect(valorDelCampo('PZA', movido, 'precio', calculadas)).toBe('2.60');
    expect(valorDelCampo('PZA', movido, 'precio', null)).toBe('');
    expect(valorDelCampo('PZA', { ...x, campo: 'precio', valor: '2.6' }, 'markup', calculadas)).toBe('4');
  });
});

// ── Cómo se lee ─────────────────────────────────────────────────────────────────────────────────────
type Cuatro = [string | null, string | null, string | null, string | null];
type R = NonNullable<ProductPriceFieldPlanDto['result']>;
const nivel = (server: string, llave: string, antes: Cuatro, nuevo: Cuatro, visto?: { r: R | R[]; v?: Cuatro }): ProductPriceFieldPlanDto[] =>
  ['c4', 'c5', 'c6', 'c7'].map((field, i) => ({
    server, table: 'kdpv_prod_util', row_key: llave, field, old_value: antes[i], new_value: nuevo[i] ?? '',
    ...(visto ? { result: Array.isArray(visto.r) ? visto.r[i] : visto.r, observed_value: visto.v?.[i] ?? null } : {}),
  }));
const NADA: Cuatro = [null, null, null, null], QUITA: Cuatro = ['', '', '', ''];
const A: Cuatro = ['3', '5', '5', '2.63'], B: Cuatro = ['3', '9', '4.0000', '2.60'], C: Cuatro = ['6', '9999', '3', '2.58'], C2: Cuatro = ['6', '999999', '3.0000', '2.58'];
const suc = (server: string, ...fields: ProductPriceFieldPlanDto[][]): ProductPriceServerPlanDto => ({ server, fields: fields.flat(), blockers: [], notices: [] });

describe('[CPK.1.7.5] el plan se lee por nivel', () => {
  it('un renglón por nivel: cambia, nace o se quita; lo que queda igual que hoy no se repite', () => {
    const r = agruparNiveles(['00', '01'].map((s) => suc(s, nivel(s, 'PZA|0', NADA, B), nivel(s, 'PZA|1', A, QUITA), nivel(s, 'PZA|2', C, C2))));
    expect(r.map((x) => [x.rotulo, x.antes, x.despues, x.sucursales.length])).toEqual([
      ['Pieza', '3 a 5 · 5 % · $2.63', '3 a 9 · 4 % · $2.60', 2],
    ]);
  });

  it('⛔ Kepler renumera desde 0: cada nivel se compara con el que ocupaba su lugar, no con el de su número', () => {
    const D: Cuatro = ['10', '999999', '2.0000', '2.55'];
    const ver = (...n: ProductPriceFieldPlanDto[][]) => agruparNiveles([suc('00', ...n)]).map((x) => [x.antes, x.despues, x.kepler]);
    // Hoy 1 y 2; quedan 0 y 1.
    expect(ver(nivel('00', 'PZA|2', C, QUITA), nivel('00', 'PZA|1', A, D), nivel('00', 'PZA|0', NADA, B))).toEqual([
      ['3 a 5 · 5 % · $2.63', '3 a 9 · 4 % · $2.60', null], ['6 en adelante · 3 % · $2.58', '10 en adelante · 2 % · $2.55', null]]);
    // Un nivel menos: se quita el último, con lo que se ve de él en Kepler; uno más: nace.
    expect(ver(nivel('00', 'PZA|0', A, C2, { r: 'equal', v: C2 }), nivel('00', 'PZA|1', C, QUITA, { r: 'not_seen', v: C }))).toEqual([
      ['3 a 5 · 5 % · $2.63', '6 en adelante · 3 % · $2.58', 'Igual'], ['6 en adelante · 3 % · $2.58', 'Se quita', 'Todavía aparece']]);
    expect(ver(nivel('00', 'PZA|0', C, B), nivel('00', 'PZA|1', NADA, D))[1]).toEqual(['Sin nivel', '10 en adelante · 2 % · $2.55', null]);
    // Sólo cambia el número: se dice, en vez de una lista vacía.
    expect(ver(nivel('00', 'PZA|0', NADA, C2), nivel('00', 'PZA|1', C, QUITA))).toEqual([['6 en adelante · 3 % · $2.58', 'Igual; Kepler lo renumera', null]]);
  });

  it('contra Kepler: igual, falta, no está, todavía aparece o distinto con lo que hay', () => {
    const r = agruparNiveles([
      suc('00', nivel('00', 'PZA|0', A, B, { r: 'equal', v: B })),
      suc('01', nivel('01', 'PZA|0', A, B, { r: 'pending' })),
      suc('02', nivel('02', 'PZA|0', A, B, { r: 'different' })),
      suc('03', nivel('03', 'PZA|0', A, B, { r: ['equal', 'different', 'equal', 'equal'], v: ['3', '8', '4', '2.60'] })),
      suc('04', nivel('04', 'PZA|1', A, QUITA, { r: 'not_seen', v: A })),
      suc('05', nivel('05', 'PZA|0', A, B, { r: 'not_seen' })),
    ]);
    expect(r.map((x) => x.kepler)).toEqual(['Igual', 'Falta', 'No está', 'Distinto: 3 a 8 · 4 % · $2.60', 'Todavía aparece', 'Sin dato']);
  });

  it('⛔ una escala incompleta dice en qué sucursal y qué hacer; con varias unidades, también cuál', () => {
    const una = [
      suc('01', nivel('01', 'PZA|0', A, B, { r: 'equal', v: B })),
      suc('02', nivel('02', 'PZA|0', A, B, { r: 'different' })),
      suc('03', nivel('03', 'PZA|0', A, B, { r: 'pending' })),
    ];
    expect(avanceDeVolumen(una)).toBe(`En Kepler: igual en ${warehouseName('01')} · incompleto en ${warehouseName('02')} · falta en ${warehouseName('03')}. Donde está incompleto, vuelve a guardar todos los niveles de esa unidad.`);
    const dos = [suc('01', nivel('01', 'PZA|0', A, B, { r: 'equal', v: B }), nivel('01', 'CJA|0', A, B, { r: 'pending' }))];
    expect(avanceDeVolumen(dos)).toBe(`En Kepler: igual en ${warehouseName('01')} (pieza) · falta en ${warehouseName('01')} (caja).`);
    // Una sucursal con sus dos unidades igual se nombra una sola vez.
    const par = (c: string, r: R) => suc(c, nivel(c, 'PZA|0', A, B, { r, v: r === 'equal' ? B : undefined }), nivel(c, 'CJA|0', A, B, { r, v: r === 'equal' ? B : undefined }));
    expect(avanceDeVolumen([par('01', 'equal'), par('02', 'pending')])).toBe(`En Kepler: igual en ${warehouseName('01')} · falta en ${warehouseName('02')}.`);
    expect(avanceDeVolumen([suc('01', nivel('01', 'PZA|0', A, B, { r: 'pending' }))])).toBeNull();
  });

  it('las cantidades no se leen como pesos, y ningún nivel deja ver la columna de Kepler', () => {
    expect(valorDeCasilla({ table: 'kdpv_prod_util', row_key: 'PZA|1', field: 'c4' }, '3.000000')).toBe('3');
    expect(rotuloDeCasilla({ table: 'kdpv_prod_util', row_key: 'PZA|1', field: 'c5' }, ['PZA', null, null])).toBe('Tramo 1 · pieza · hasta');
  });

  it('el porcentaje para Kepler lleva sus cuatro decimales; «en adelante» no importa cómo lo guardó Kepler', () => {
    expect(markupPorTeclear('4')).toBe('4.0000');
    expect(rangoTexto('6', '9999')).toBe('6 en adelante');
    expect(rangoTexto('6', '999999')).toBe('6 en adelante');
  });

  it('lo que se ve en catálogo y pedidos: cambia, aparece, deja de aparecer con su motivo o sigue', () => {
    const antes = { min_qty: 24, price: '2.6300' }, despues = { min_qty: 36, price: '2.6000' };
    const p = (o: object) => ({ unit: 'CJA', base_unit: 'PZA', before: antes, after: despues, why_not_after: null, ...o });
    expect(publicadoTexto(p({}))).toBe('Caja: $2.60 por pieza desde 36 piezas (antes, $2.63 por pieza desde 24 piezas)');
    expect(publicadoTexto(p({ before: null }))).toBe('Caja: $2.60 por pieza desde 36 piezas (antes no aparecía)');
    expect(publicadoTexto(p({ after: null, why_not_after: 'queda bajo el costo' }))).toBe('Caja: deja de aparecer: queda bajo el costo (antes, $2.63 por pieza desde 24 piezas)');
    expect(publicadoTexto(p({ after: antes }))).toBe('Caja: sigue en $2.63 por pieza desde 24 piezas');
  });
});
