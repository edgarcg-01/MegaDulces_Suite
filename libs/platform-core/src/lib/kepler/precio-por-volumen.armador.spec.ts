import { armarPlanDeVolumen, normalizarVolumen, rangoEnPalabras, type NivelPropuesto, type PropuestaDeVolumen } from './precio-por-volumen.armador';
import type { EstadoDePrecioEnServidor, PlanDePrecioEnServidor, TramoKepler } from './precio-producto.armador';

// `[CPK.1.7.2]` Escenarios 43 a 58 de la ficha (§4.17 y §7). Los esperados están hechos a mano con la fórmula de Kepler
// (total de la lista × markup × impuestos incluidos) y con lo que hace la forma `pv_costos2` al guardar; no salen de
// este código. Los productos son sintéticos.

const t = (nivel: number, desde: string, hasta: string, markup: string, precio: string, unidad = 'PZA'): TramoKepler =>
  ({ unidad, nivel: String(nivel), desde, hasta, markup, precio });

/** Pieza con costo 2.50 y markup 10 → 2.75. Hoy: 3 a 5 con 5 % → 2.63 (2.625) · 6 en adelante con 3 % → 2.58 (2.575). */
function base(servidor = '01', sobre: Partial<EstadoDePrecioEnServidor['ficha']> = {}): EstadoDePrecioEnServidor {
  return {
    servidor,
    ficha: {
      clave: 'X0001', descripcion: 'PRODUCTO DE PRUEBA', proveedor: '00010', unidades: ['PZA', null, null], factores: ['1', '0', '0'],
      costos: ['2.50', '0', '0'], markups: ['10.0000', '0', '0'], precios: ['2.75', '0', '0'], iva: '0', ieps: '0', ...sobre,
    },
    lista: [{ proveedor: '00010', costo: '2.50', descuentos: ['0', '0', null], totales: ['2.50', '0', '0'] }],
    tramos: [t(0, '3.00', '5.00', '5.0000', '2.63'), t(1, '6.00', '999999.00', '3.0000', '2.58')],
  };
}
const nivel = (desde: string, hasta: string | null, markup: string | null, precio: string | null = null): NivelPropuesto => ({ desde, hasta, markup, precio });
const pedir = (niveles: NivelPropuesto[], unidad = 'PZA'): PropuestaDeVolumen => {
  const { propuesta, errores } = normalizarVolumen([{ unidad, niveles }]);
  expect(errores).toEqual([]);
  return propuesta;
};
const errores = (niveles: unknown[], unidad = 'PZA') => normalizarVolumen([{ unidad, niveles }]).errores.join(' · ');
/** El plan como se lee: «PZA|0 3 999999 5.0000 2.63». */
const escala = (p: PlanDePrecioEnServidor) => {
  const por = new Map<string, string[]>();
  for (const c of p.casillas) por.set(c.renglon, [...(por.get(c.renglon) ?? []), c.nuevo]);
  return [...por].map(([k, v]) => `${k} ${v.join(' ')}`.trim());
};
const HOY = [nivel('3', '5', '5'), nivel('6', null, '3')];

describe('la escala que se captura [CPK.1.7.2]', () => {
  it('43 · frena encimados, huecos y al revés, y dice entre cuáles', () => {
    expect(errores([nivel('3', '6', '5'), nivel('6', null, '3')])).toBe('pieza: «3 a 6» y «6 en adelante» se enciman');
    expect(errores([nivel('3', '5', '5'), nivel('8', null, '3')])).toBe('pieza: entre «3 a 5» y «8 en adelante» queda un hueco');
    expect(errores([nivel('5', '3', '5'), nivel('6', null, '3')])).toMatch(/«desde» es mayor que «hasta»/);
    expect(errores([nivel('3', null, '5'), nivel('6', null, '3')])).toMatch(/se enciman/); // sólo el último es «en adelante»
    expect(errores([nivel('3', '5', '5'), nivel('6', '9', '4'), nivel('10', null, '3')])).toBe(''); // CONTROL de la ficha
  });

  it('44 · frena el primer nivel desde 1 y el último con tope', () => {
    expect(errores([nivel('1', null, '5')])).toMatch(/empieza en 2 o más/);
    expect(errores([nivel('3', '5', '5'), nivel('6', '9', '3')])).toBe('pieza: el último nivel es «en adelante», y «6 a 9» trae un tope');
    expect(errores([nivel('2', null, '5')])).toBe('');
  });

  it('frena decimales, vacíos, markup y precio a la vez, precio en 0, cinco niveles y la unidad repetida', () => {
    expect(errores([nivel('3.5', null, '5')])).toMatch(/«desde» entero/);
    expect(errores([nivel('3', '5.5', '5'), nivel('6', null, '3')])).toMatch(/«hasta» entero/);
    expect(errores([nivel('', null, '5')])).toMatch(/«desde» entero/);
    expect(errores([nivel('3', null, null)])).toMatch(/markup o precio, uno de los dos/);
    expect(errores([nivel('3', null, '5', '2.63')])).toMatch(/markup o precio, uno de los dos/);
    expect(errores([nivel('3', null, 'abc')])).toMatch(/debe ser un número/);
    expect(errores([nivel('3', null, '-100')])).toMatch(/mayor que −100/);
    expect(errores([nivel('3', null, null, '0.001')])).toMatch(/mayor que cero/);
    expect(errores([])).toMatch(/falta al menos un nivel/);
    expect(errores([2, 3, 4, 5, 6].map((d) => nivel(String(d), d === 6 ? null : String(d), '5')))).toMatch(/hasta 4 niveles/);
    expect(errores([2, 3, 4, 5].map((d) => nivel(String(d), d === 5 ? null : String(d), '5')))).toBe('');
    expect(normalizarVolumen([{ unidad: 'PZA', niveles: HOY }, { unidad: ' pza ', niveles: HOY }]).errores).toEqual(['pieza viene dos veces']);
    for (const nada of [undefined, null, [], 'x', [null], [{ niveles: HOY }]]) expect(normalizarVolumen(nada).errores.length).toBeGreaterThan(0);
  });

  it('58 · la misma captura en otro orden y con otros ceros queda idéntica', () => {
    const a = normalizarVolumen([{ unidad: 'PZA', niveles: HOY }, { unidad: 'CJA', niveles: [nivel('2', null, null, '30')] }]);
    const b = normalizarVolumen([{ unidad: 'cja', niveles: [nivel('02', '99999.00', '', '30.00')] },
      { unidad: 'PZA', niveles: [nivel('6.00', '9999', '3.0000'), nivel('3.0', '5.00', '5.00')] }]);
    expect(b).toEqual(a);
    expect(a.errores).toEqual([]);
  });

  it('el rango se lee en palabras', () => {
    expect([rangoEnPalabras('3.00', '5.00'), rangoEnPalabras('10', '99999'), rangoEnPalabras('10', null)]).toEqual(['3 a 5', '10 en adelante', '10 en adelante']);
  });
});

describe('el plan de la escala [CPK.1.7.2]', () => {
  it('trae la escala completa, también lo que no cambia, y no toca la ficha ni la bitácora', () => {
    const [p] = armarPlanDeVolumen([base()], pedir([nivel('3', '5', '6'), nivel('6', null, '3')])); // 2.50 × 1.06 = 2.65
    expect(p.motivos).toEqual([]);
    expect(escala(p)).toEqual(['PZA|0 3 5 6.0000 2.65', 'PZA|1 6 999999 3.0000 2.58']);
    expect(p.casillas.every((c) => c.tabla === 'kdpv_prod_util')).toBe(true);
    expect(p.casillas.slice(0, 4).map((c) => [c.campo, c.anterior])).toEqual([['c4', '3.00'], ['c5', '5.00'], ['c6', '5.0000'], ['c7', '2.63']]);
  });

  it('el precio parte del total de la lista y lleva los impuestos incluidos de la ficha', () => {
    // 40 × 1.12 × 1.08 = 48.384. La ficha: 40 × 1.21 × 1.08 = 52.272.
    const e = base('01', { unidades: ['PAQ', null, null], costos: ['40', '0', '0'], markups: ['21', '0', '0'], precios: ['52.27', '0', '0'], ieps: '-8' });
    e.lista[0] = { ...e.lista[0], costo: '40', totales: ['40.00', '0', '0'] };
    e.tramos = [];
    const [p] = armarPlanDeVolumen([e], pedir([nivel('5', null, '12')], 'PAQ'));
    expect(escala(p)).toEqual(['PAQ|0 5 999999 12.0000 48.38']);
    expect(p.casillas.map((c) => c.anterior)).toEqual([null, null, null, null]); // un nivel nuevo no tenía nada
  });

  it('45 · con el precio, despeja el markup exacto; si ninguno lo da, frena y lo dice', () => {
    const [p] = armarPlanDeVolumen([base()], pedir([nivel('3', '5', null, '2.70'), nivel('6', null, '3')])); // 2.70 / 2.50 = 8 %
    expect(escala(p)[0]).toBe('PZA|0 3 5 8.0000 2.70');
    const caro = base('01', { costos: ['50000', '0', '0'], markups: ['0', '0', '0'], precios: ['50000.00', '0', '0'] });
    caro.lista[0] = { ...caro.lista[0], costo: '50000', totales: ['50000.00', '0', '0'] };
    caro.tramos = [];
    const [q] = armarPlanDeVolumen([caro], pedir([nivel('3', null, null, '50000.02')])); // un paso de markup mueve 5 centavos
    expect(q.motivos).toEqual(['ningún markup da exactamente $50000.02 por pieza, 3 en adelante: prueba con otro precio']);
    expect(q.casillas).toEqual([]);
  });

  it('45 · CONTROL: teclear el precio de hoy conserva el markup de hoy y no cambia nada', () => {
    const [p] = armarPlanDeVolumen([base()], pedir([nivel('3', '5', null, '2.63'), nivel('6', null, null, '2.58')]));
    expect(p.casillas).toEqual([]);
    expect(p.avisos).toEqual(['los precios por volumen ya están así: no hay nada que cambiar']);
  });

  it('46 · una escala guardada 1, 2, 3 queda 0, 1, 2, quita el 3 y avisa', () => {
    const e = base();
    e.tramos = [t(1, '3', '5', '5', '2.63'), t(2, '6', '9', '4', '2.60'), t(3, '10', '999999', '3', '2.58')];
    const [p] = armarPlanDeVolumen([e], pedir([nivel('3', '5', '5'), nivel('6', '9', '4'), nivel('10', null, '3')]));
    expect(escala(p)).toEqual(['PZA|0 3 5 5.0000 2.63', 'PZA|1 6 9 4.0000 2.60', 'PZA|2 10 999999 3.0000 2.58', 'PZA|3']);
    expect(p.casillas.slice(-4).map((c) => [c.anterior, c.nuevo])).toEqual([['10', ''], ['999999', ''], ['3', ''], ['2.58', '']]);
    expect(p.avisos).toEqual(['pieza: Kepler va a numerar los niveles desde 0, y la Suite puede empezar a mostrar un precio por volumen que antes no mostraba']);
  });

  it('47 · quitar un nivel: los demás se renumeran y el que sobra va vacío, en las nueve', () => {
    const planes = armarPlanDeVolumen(['00', '01', '02', '03', '04', '05', '06', '07', '08'].map((s) => base(s)), pedir([nivel('6', null, '3')]));
    expect(planes).toHaveLength(9);
    for (const p of planes) expect(escala(p)).toEqual(['PZA|0 6 999999 3.0000 2.58', 'PZA|1']);
  });

  it('48 · el nivel que se edita y hoy no sale de su fórmula no frena: se corrige', () => {
    const e = base();
    e.tramos[0] = t(0, '3', '5', '5', '2.99');
    const [p] = armarPlanDeVolumen([e], pedir(HOY));
    expect(p.motivos).toEqual([]);
    expect(p.casillas.find((c) => c.renglon === 'PZA|0' && c.campo === 'c7')).toMatchObject({ anterior: '2.99', nuevo: '2.63' });
  });

  it('49 · niveles distintos entre sucursales: cada una guarda su valor anterior y quedan iguales', () => {
    const otra = base('02');
    otra.tramos = [t(0, '4', '999999', '2', '2.55')];
    const [a, b] = armarPlanDeVolumen([base('01'), otra], pedir(HOY));
    expect(escala(b)).toEqual(escala(a)); // la 01 ya estaba así y entra igual: el testigo compara la escala completa
    expect(b.casillas.slice(0, 5).map((c) => c.anterior)).toEqual(['4', '999999', '2', '2.55', null]);
    expect(b.avisos).toContain('pieza: hoy los niveles son distintos entre sucursales, y quedan iguales en todas');
  });

  it('50 · proponer lo que ya está no cambia nada, aunque «en adelante» sea 99999 o el precio difiera un centavo', () => {
    const e = base();
    e.tramos = [t(0, '3', '5', '5', '2.62'), t(1, '6', '99999', '3', '2.58')];
    expect(armarPlanDeVolumen([e], pedir(HOY))[0].casillas).toEqual([]);
    e.tramos[0] = t(0, '3', '5', '5', '2.61'); // CONTROL: dos centavos sí es un cambio
    expect(armarPlanDeVolumen([e], pedir(HOY))[0].casillas).not.toEqual([]);
  });

  it('una unidad sin cambio no entra al plan aunque venga en la captura', () => {
    const e = base('01', { unidades: ['PZA', 'CJA', null], factores: ['1', '10', '0'], costos: ['2.50', '25', '0'], markups: ['10', '10', '0'], precios: ['2.75', '27.50', '0'] });
    e.lista[0] = { ...e.lista[0], costo: '25', totales: ['2.50', '25.00', '0'] };
    const { propuesta } = normalizarVolumen([{ unidad: 'PZA', niveles: HOY }, { unidad: 'CJA', niveles: [nivel('2', null, '6')] }]);
    expect(escala(armarPlanDeVolumen([e], propuesta)[0])).toEqual(['CJA|0 2 999999 6.0000 26.50']);
  });

  it('54 · la ficha que repite la unidad arma una sola escala; con costos distintos frena', () => {
    const e = base('01', { unidades: ['PAQ', 'PAQ', 'CJA'], factores: ['1', '1', '8'], costos: ['40', '40', '320'], markups: ['20', '20', '10'], precios: ['48.00', '48.00', '352.00'] });
    e.lista[0] = { ...e.lista[0], costo: '320', totales: ['40.00', '40.00', '320.00'] };
    e.tramos = [];
    const pide = pedir([nivel('3', null, '15')], 'PAQ');
    expect(escala(armarPlanDeVolumen([e], pide)[0])).toEqual(['PAQ|0 3 999999 15.0000 46.00']);
    e.lista[0] = { ...e.lista[0], totales: ['40.00', '41.00', '320.00'] };
    expect(armarPlanDeVolumen([e], pide)[0].motivos).toEqual(['la ficha repite paquete con costos distintos: no se sabe con cuál calcula Kepler']);
  });
});

describe('lo que avisa sin frenar (D20) [CPK.1.7.2]', () => {
  it('bajo el costo, más caro que el normal y más caro con más cantidad', () => {
    const [p] = armarPlanDeVolumen([base()], pedir([nivel('3', '5', '-2'), nivel('6', null, '12')])); // 2.45 y 2.80
    expect(p.motivos).toEqual([]);
    expect(p.avisos).toEqual([
      'pieza, 3 a 5: el precio queda bajo el costo',
      'pieza, 6 en adelante: el precio queda más caro que el precio normal',
      'pieza, 6 en adelante: cuesta más que 3 a 5, con más cantidad',
    ]);
    expect(armarPlanDeVolumen([base()], pedir([nivel('3', '5', '5'), nivel('6', null, '2')]))[0].avisos).toEqual([]); // CONTROL
  });

  it('un nivel malo de otra unidad se avisa y no se toca', () => {
    const e = base('01', { unidades: ['PZA', 'CJA', null], factores: ['1', '10', '0'], costos: ['2.50', '25', '0'], markups: ['10', '10', '0'], precios: ['2.75', '27.50', '0'] });
    e.lista[0] = { ...e.lista[0], costo: '25', totales: ['2.50', '25.00', '0'] };
    e.tramos.push(t(0, '2', '999999', '5', '29.99', 'CJA'));
    const [p] = armarPlanDeVolumen([e], pedir([nivel('3', null, '4')]));
    expect(p.motivos).toEqual([]);
    expect(p.avisos).toEqual(['también hay un precio por volumen que no sale de su costo y su markup por caja: este cambio no lo toca']);
    expect(p.casillas.some((c) => c.renglon.startsWith('CJA'))).toBe(false);
  });
});

describe('lo que frena [CPK.1.7.2]', () => {
  const pide = () => pedir([nivel('3', null, '4')]);
  it('los frenos de siempre: promoción, unidades corridas, precio que no sale, sin lista y sin costo en la lista', () => {
    const casos: Array<[EstadoDePrecioEnServidor, RegExp]> = [
      [base('01', { precios: ['0.01', '0', '0'], markups: ['-99.6', '0', '0'] }), /promoción/],
      [base('01', { unidades: ['PZA', 'CJA', null] }), /corridas/],
      [base('01', { precios: ['2.99', '0', '0'] }), /el precio de la ficha por pieza no sale/],
      [{ ...base(), lista: [] }, /no tiene proveedor en la lista/],
      [{ ...base(), lista: [{ ...base().lista[0], totales: ['0.00', '0', '0'] }] }, /no trae costo por pieza/],
    ];
    for (const [e, por] of casos) {
      const [p] = armarPlanDeVolumen([e], pide());
      expect(p.motivos.join(' ')).toMatch(por);
      expect(p.casillas).toEqual([]);
    }
    expect(armarPlanDeVolumen([base()], pide())[0].motivos).toEqual([]); // CONTROL
  });

  it('una unidad que la ficha no tiene, y dos niveles con el mismo número', () => {
    expect(armarPlanDeVolumen([base()], pedir([nivel('2', null, '4')], 'CJA'))[0].motivos).toEqual(['la ficha no tiene caja: Kepler no deja editar sus precios por volumen']);
    const e = base();
    e.tramos.push(t(1, '9', '99999', '2', '2.55'));
    expect(armarPlanDeVolumen([e], pide())[0].motivos).toEqual(['pieza tiene dos niveles con el mismo número: corrígelos en Kepler']);
  });

  it('un costo distinto en la lista de una sucursal frena: el precio no quedaría igual en todas', () => {
    const otra = base('02');
    otra.lista[0] = { ...otra.lista[0], costo: '2.60', totales: ['2.60', '0', '0'] };
    const planes = armarPlanDeVolumen([base('01'), otra], pide());
    for (const p of planes) {
      expect(p.motivos.join(' ')).toMatch(/un costo distinto por pieza entre sucursales/);
      expect(p.casillas).toEqual([]);
    }
  });

  it('si una base frena, ninguna lleva casillas', () => {
    const planes = armarPlanDeVolumen([base('01'), base('02', { precios: ['2.99', '0', '0'] })], pide());
    expect(planes.map((p) => p.casillas.length)).toEqual([0, 0]);
  });

  it('ninguna casilla sale dos veces: el registro no admite dos iguales', () => {
    const e = base();
    e.tramos = [t(1, '3', '5', '5', '2.63'), t(2, '6', '9', '4', '2.60'), t(3, '10', '999999', '3', '2.58')];
    const [p] = armarPlanDeVolumen([e], pide());
    const llaves = p.casillas.map((c) => `${c.renglon}|${c.campo}`);
    expect(new Set(llaves).size).toBe(llaves.length);
  });
});
