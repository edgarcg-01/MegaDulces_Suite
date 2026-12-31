import {
  armarPlanDeFichaUnica, leerMinimoEntreUnidades, leerReglaDeRedondeo, type NivelDeFicha, normalizarFichaUnica, type PlanDeFichaUnica, redondearPrecio, type ReglaDeRedondeo,
} from './ficha-unica.armador';
import type { EstadoDePrecioEnServidor, TramoKepler } from './precio-producto.armador';

// `[CPK.1.8.2]` Escenarios 59 a 67, 73 y 74 de la ficha (§4.18 y §7). Los esperados están hechos a mano con la fórmula de
// Kepler (costo × markup × impuestos incluidos) y con D22–D27; no salen de este código. Los productos son sintéticos.

const REGLA: ReglaDeRedondeo = { modo: '50_arriba', topePct: '2.000' };
const t = (nivel: number, desde: string, hasta: string, markup: string, precio: string, unidad = 'PZA'): TramoKepler =>
  ({ unidad, nivel: String(nivel), desde, hasta, markup, precio });

/** Pieza con costo 40 y markup 20 → 48.00. Niveles: 3 a 5 con 15 % → 46.00 · 6 en adelante con 12 % → 44.80. */
function base(servidor = '01', ficha: Partial<EstadoDePrecioEnServidor['ficha']> = {}, tramos?: TramoKepler[], totales: [string, string, string] = ['40.00', '0', '0']): EstadoDePrecioEnServidor {
  return {
    servidor,
    ficha: {
      clave: 'X0001', descripcion: 'PRODUCTO DE PRUEBA', proveedor: '00010', unidades: ['PZA', null, null], factores: ['1', '0', '0'],
      costos: ['40.00', '0', '0'], markups: ['20.0000', '0', '0'], precios: ['48.00', '0', '0'], iva: '0', ieps: '0', ...ficha,
    },
    lista: [{ proveedor: '00010', costo: totales[2] === '0' ? totales[0] : totales[2], descuentos: ['0', '0', null], totales }],
    tramos: tramos ?? [t(0, '3.00', '5.00', '15.0000', '46.00'), t(1, '6.00', '999999.00', '12.0000', '44.80')],
  };
}
/** La misma pieza y su caja de 10: costo 400 y markup 10 → 440.00; por caja, 2 en adelante con 8 % → 432.00. */
const conCaja = (markup = '10.0000', precio = '440.00', totalCaja = '400.00', servidor = '01') =>
  base(servidor, { unidades: ['PZA', 'PZA', 'CJA'], factores: ['1', '1', '10'], costos: ['40.00', '40.00', '400.00'], markups: ['20.0000', '20.0000', markup], precios: ['48.00', '48.00', precio] },
    [...base().tramos, t(0, '2.00', '999999.00', '8.0000', '432.00', 'CJA')], ['40.00', '40.00', totalCaja]);

const nivel = (desde: string, hasta: string | null, sobre: Partial<NivelDeFicha> = {}): NivelDeFicha => ({ desde, hasta, markup: null, precio: null, desdeHoy: null, ...sobre });
function plan(estados: EstadoDePrecioEnServidor[], captura: unknown, regla: ReglaDeRedondeo = REGLA): PlanDeFichaUnica {
  const { unidades, errores } = normalizarFichaUnica(Array.isArray(captura) ? captura : [captura]);
  expect(errores).toEqual([]);
  const r = armarPlanDeFichaUnica(estados, unidades, regla, 'prueba');
  // Ningún campo sale dos veces: la propuesta guarda una casilla por campo.
  const llaves = r.planes.flatMap((p) => p.casillas.map((c) => [c.servidor, c.tabla, c.renglon, c.campo].join('|')));
  expect(new Set(llaves).size).toBe(llaves.length);
  return r;
}
const PZA = (sobre: Record<string, unknown>) => ({ unidad: 'PZA', ...sobre });
/** «precio markup», del normal al último nivel, de la primera unidad. */
const precios = (r: PlanDeFichaUnica, i = 0) => [r.unidades[i].normal, ...r.unidades[i].niveles].map((x) => `${x.precio} ${x.markup}`);
const motivos = (r: PlanDeFichaUnica) => r.planes.flatMap((p) => p.motivos).join(' · ');
const avisos = (r: PlanDeFichaUnica) => r.planes[0].avisos.join(' · ');
const casilla = (r: PlanDeFichaUnica, renglon: string, campo: string, i = 0) => r.planes[i].casillas.find((c) => c.renglon === renglon && c.campo === campo)?.nuevo;
const tablas = (r: PlanDeFichaUnica) => [...new Set(r.planes.flatMap((p) => p.casillas.map((c) => c.tabla)))].sort();

describe('lo que la Suite sugiere [CPK.1.8.2]', () => {
  it('59 · el markup baja 3 puntos: los niveles bajan 3 y los tres precios suben a .00 o .50', () => {
    const r = plan([base()], PZA({ markup: '17' })); // exactos: 46.80 · 44.80 · 43.60
    expect(precios(r)).toEqual(['47.00 17.5000', '45.00 12.5000', '44.00 10.0000']);
    expect(r.unidades[0].niveles.map((v) => [v.markupBase, v.exacto])).toEqual([['12.0000', '44.80'], ['9.0000', '43.60']]);
    expect(motivos(r)).toBe('');
    expect([casilla(r, '', 'c87'), casilla(r, '', 'c90'), casilla(r, 'PZA|0', 'c6'), casilla(r, 'PZA|0', 'c7'), casilla(r, 'PZA|1', 'c7')]).toEqual(['17.5000', '47.00', '12.5000', '45.00', '44.00']);
  });

  it('60 · el exacto que ya termina en .50 no se mueve', () => {
    const r = plan([base()], PZA({ markup: '18.75' })); // 47.50
    expect(precios(r)[0]).toBe('47.50 18.7500');
    expect(r.unidades[0].normal.sinRedondear).toBeNull();
  });

  it('61 · si redondear sube más del tope se queda el exacto; con el tope justo, redondea', () => {
    const barato = base('01', { costos: ['2.50', '0', '0'], markups: ['10.0000', '0', '0'], precios: ['2.75', '0', '0'] }, [], ['2.50', '0', '0']);
    const r = plan([barato], PZA({ markup: '12' })); // 2.80 → 3.00 sería 7 %
    expect(precios(r)).toEqual(['2.80 12.0000']);
    expect(r.unidades[0].normal.sinRedondear).toBe('tope');
    expect(redondearPrecio('6.25', { modo: '50_arriba', topePct: '4' })).toEqual({ precio: '6.50', tope: false }); // 4 % justo
    expect(redondearPrecio('6.25', { modo: '50_arriba', topePct: '3.999' })).toEqual({ precio: '6.25', tope: true });
    expect(redondearPrecio('655.78', REGLA)).toEqual({ precio: '656.00', tope: false });
  });

  it('62 · dos niveles que quedarían iguales: el de más cantidad se queda con su exacto', () => {
    const e = base('01', {}, [t(0, '3', '5', '19.5000', '47.80'), t(1, '6', '999999', '19.0000', '47.60')]);
    const r = plan([e], PZA({ markup: '17' })); // exactos: 46.80 · 46.60 · 46.40
    expect(precios(r)).toEqual(['47.00 17.5000', '46.60 16.5000', '46.50 16.2500']);
    expect(r.unidades[0].niveles.map((v) => v.sinRedondear)).toEqual(['empate', null]);
  });

  it('63 · el nivel a mano no se mueve ni se redondea; los demás sí', () => {
    const r = plan([base()], PZA({ markup: '17', niveles: [nivel('3', '5', { markup: '14' }), nivel('6', null)] }));
    expect(precios(r)).toEqual(['47.00 17.5000', '45.60 14.0000', '44.00 10.0000']);
    expect(r.unidades[0].niveles.map((v) => [v.origen, v.sugerido])).toEqual([['a_mano', '45.00'], ['sugerido', null]]);
  });

  it('el precio normal a mano no se redondea, y los niveles guardan su distancia contra él', () => {
    const r = plan([base()], PZA({ precio: '47.25' })); // 18.125 %; niveles 13.125 → 45.25 y 10.125 → 44.05
    expect(precios(r)).toEqual(['47.25 18.1250', '45.50 13.7500', '44.50 11.2500']);
  });

  it('66 · sin regla de redondeo calcula los niveles y deja los precios exactos', () => {
    expect(precios(plan([base()], PZA({ markup: '17' }), null))).toEqual(['46.80 17.0000', '44.80 12.0000', '43.60 9.0000']);
  });

  it('«redondear» parte del markup de hoy: sólo sube lo que no termina en .00 ni .50', () => {
    expect(precios(plan([base()], PZA({ redondear: true })))).toEqual(['48.00 20.0000', '46.00 15.0000', '45.00 12.5000']);
  });

  it('con impuestos, el markup capturado da el precio redondo con ellos incluidos', () => {
    // 33 × 1.25 × 1.08 = 44.55 → 45.00 (26.2626 %) · 33 × 1.16 × 1.08 = 41.34 → 41.50 (16.4422 %)
    const e = base('01', { unidades: ['PZA', 'PZA', null], factores: ['1', '1', '0'], costos: ['33.00', '33.00', '0'], markups: ['25.0000', '25.0000', '0'], precios: ['44.55', '44.55', '0'], ieps: '-8' },
      [t(0, '3', '999999', '16.0000', '41.34')], ['33.00', '33.00', '0']);
    const r = plan([e], PZA({ redondear: true }));
    expect(precios(r)).toEqual(['45.00 26.2626', '41.50 16.4422']);
    // La ficha repite la pieza: los dos lugares quedan iguales y el historial lleva un renglón.
    expect([casilla(r, '', 'c90'), casilla(r, '', 'c91'), casilla(r, '', 'c87'), casilla(r, '', 'c88')]).toEqual(['45.00', '45.00', '26.2626', '26.2626']);
    expect(r.planes[0].casillas.filter((c) => c.tabla === 'kdpv_bitacora_precios')).toHaveLength(4);
  });

  it('un nivel al que se le cambia la cantidad conserva su distancia; uno nuevo pide su valor', () => {
    const r = plan([base()], PZA({ markup: '17', niveles: [nivel('4', '5', { desdeHoy: '3' }), nivel('6', null)] }));
    expect(precios(r)).toEqual(['47.00 17.5000', '45.00 12.5000', '44.00 10.0000']);
    expect(motivos(plan([base()], PZA({ markup: '17', niveles: [nivel('4', '5'), nivel('6', null)] })))).toMatch(/4 a 5: es un nivel nuevo/);
  });
});

describe('los avisos de la ficha única [CPK.1.8.2]', () => {
  it('64 · la pieza baja y la caja deja de convenir; si ya era así, lo dice', () => {
    expect(avisos(plan([conCaja()], PZA({ markup: '17' })))).toMatch(/caja: sale a \$44\.00 por pieza, y pieza desde 6 cuesta \$44\.00: comprar por caja deja de convenir/);
    expect(avisos(plan([conCaja('15.0000', '460.00')], PZA({ markup: '17' })))).toMatch(/hoy tampoco conviene comprar por caja/);
    const r = plan([conCaja()], PZA({ markup: '19' })); // niveles 46.00 y 44.50: la caja sigue en 44.00
    expect(avisos(r)).not.toMatch(/conven|convien/);
    expect(casilla(r, '', 'c92')).toBeUndefined(); // la caja no se mueve
  });

  it('65 · el markup baja y el redondeo sube el precio', () => {
    const e = base('01', { markups: ['19.5000', '0', '0'], precios: ['47.80', '0', '0'] }, []);
    expect(avisos(plan([e], PZA({ markup: '19.4' })))).toMatch(/el markup baja y aun así el precio sube, de \$47\.80 a \$48\.00/); // 47.76
    expect(avisos(plan([e], PZA({ markup: '17' })))).not.toMatch(/aun así/);
  });

  it('73 · dos niveles iguales al centavo, o uno a mano más barato que el siguiente: avisa y no inventa', () => {
    const iguales = base('01', {}, [t(0, '3', '5', '15.0000', '46.00'), t(1, '6', '999999', '15.0000', '46.00')]);
    const r = plan([iguales], PZA({ markup: '22.5' })); // 49.00 · 47.00 · 47.00
    expect(precios(r)).toEqual(['49.00 22.5000', '47.00 17.5000', '47.00 17.5000']);
    expect(avisos(r)).toMatch(/6 en adelante: cuesta lo mismo que 3 a 5/);
    const aMano = plan([base()], PZA({ markup: '17', niveles: [nivel('3', '5', { precio: '43' }), nivel('6', null)] }));
    expect(precios(aMano)).toEqual(['47.00 17.5000', '43.00 7.5000', '43.60 9.0000']);
    expect(avisos(aMano)).toMatch(/6 en adelante: cuesta más que 3 a 5, con más cantidad/);
  });

  it('compara los niveles contra el precio normal NUEVO, y avisa bajo el costo', () => {
    const r = plan([base()], PZA({ markup: '10', niveles: [nivel('3', '5', { markup: '15' }), nivel('6', null, { markup: '12' })] })); // normal 44.00
    expect(avisos(r)).toMatch(/3 a 5: el precio queda más caro que el precio normal/);
    expect(avisos(plan([base()], PZA({ markup: '-5' })))).toMatch(/pieza: el precio normal queda bajo el costo/);
  });
});

describe('un solo plan [CPK.1.8.2]', () => {
  it('lleva la ficha, su historial y la escala completa, y dice en qué orden se captura', () => {
    const baja = plan([base()], PZA({ markup: '17' }));
    expect(tablas(baja)).toEqual(['kdii', 'kdpv_bitacora_precios', 'kdpv_prod_util']);
    expect(baja.planes[0].casillas.filter((c) => c.tabla === 'kdpv_prod_util')).toHaveLength(8);
    expect(baja.captura).toEqual([{ que: 'niveles', unidad: 'PZA' }, { que: 'ficha' }]);
    expect(plan([base()], PZA({ markup: '25' })).captura).toEqual([{ que: 'ficha' }, { que: 'niveles', unidad: 'PZA' }]);
  });

  it('sólo los niveles: la ficha no se guarda; y un producto sin niveles sólo lleva la ficha', () => {
    const r = plan([base()], PZA({ niveles: [nivel('3', '5', { precio: '45.50' }), nivel('6', null)] }));
    expect(tablas(r)).toEqual(['kdpv_prod_util']);
    expect(precios(r)).toEqual(['48.00 20.0000', '45.50 13.7500', '44.80 12.0000']); // lo que no se tocó no se redondea
    expect(r.captura).toEqual([{ que: 'niveles', unidad: 'PZA' }]);
    const sin = plan([base('01', {}, [])], PZA({ markup: '17' }));
    expect(tablas(sin)).toEqual(['kdii', 'kdpv_bitacora_precios']);
    expect(sin.captura).toEqual([{ que: 'ficha' }]);
  });

  it('67 · un nivel fuera de su fórmula se corrige en la unidad que se edita, y frena en otra', () => {
    const e = conCaja();
    e.tramos[0].precio = '50.00';
    expect(motivos(plan([e], PZA({ markup: '17' })))).toBe('');
    expect(motivos(plan([e], { unidad: 'CJA', markup: '9' }))).toMatch(/un precio por volumen no sale de su costo y su markup/);
    expect(plan([e], { unidad: 'CJA', markup: '9' }).planes[0].casillas).toEqual([]);
  });

  it('74 · la caja con otro costo en la lista sale como «también cambia», con su precio y su nivel', () => {
    const e = conCaja('10.0000', '440.00', '410.00');
    const r = plan([e], PZA({ markup: '17' })); // 410 × 1.10 = 451.00 · 410 × 1.08 = 442.80
    expect(motivos(r)).toBe('');
    expect(r.dePaso).toEqual([
      { unidad: 'CJA', rango: null, antes: '440.00', despues: '451.00' },
      { unidad: 'CJA', rango: '2 en adelante', antes: '432.00', despues: '442.80' },
    ]);
    expect(casilla(r, '', 'c92')).toBe('451.00');
    expect(plan([conCaja()], PZA({ markup: '17' })).dePaso).toEqual([]);
  });

  it('dos unidades a la vez, cada una con sus niveles', () => {
    const r = plan([conCaja()], [PZA({ markup: '17' }), { unidad: 'CJA', markup: '9' }]); // caja 436.00 · 7 % → 428.00
    expect(precios(r, 0)).toEqual(['436.00 9.0000', '428.00 7.0000']);
    expect(precios(r, 1)).toEqual(['47.00 17.5000', '45.00 12.5000', '44.00 10.0000']);
    expect(r.captura).toEqual([{ que: 'niveles', unidad: 'CJA' }, { que: 'niveles', unidad: 'PZA' }, { que: 'ficha' }]);
  });

  it('sin un cambio tecleado no propone nada, aunque una sucursal tenga otra escala', () => {
    const otra = base('02', {}, [t(0, '3', '5', '14.0000', '45.60'), t(1, '6', '999999', '12.0000', '44.80')]);
    const r = plan([base('01'), otra, base('03')], PZA({ niveles: [nivel('3', '5'), nivel('6', null)] }));
    expect(r.planes.flatMap((p) => p.casillas)).toEqual([]);
    expect(avisos(r)).toMatch(/no hay nada que cambiar/);
    // Con el markup tecleado, la distancia sale de la escala que tienen más sucursales y queda una para todas.
    const u = plan([otra, base('01'), base('03')], PZA({ markup: '17' }));
    expect(precios(u)[1]).toBe('45.00 12.5000');
    expect([0, 1, 2].map((i) => casilla(u, 'PZA|0', 'c7', i))).toEqual(['45.00', '45.00', '45.00']);
    expect(avisos(u)).toMatch(/hoy los niveles son distintos entre sucursales/);
  });

  it('la ficha que repite la pieza con dos markups: tecleado queda uno solo; para redondear, lo pide', () => {
    const e = conCaja();
    e.ficha.markups[1] = '25.0000'; e.ficha.precios[1] = '50.00';
    const r = plan([e], PZA({ markup: '17' }));
    expect([casilla(r, '', 'c87'), casilla(r, '', 'c88'), casilla(r, '', 'c91')]).toEqual(['17.5000', '17.5000', '47.00']);
    expect(avisos(r)).toMatch(/queda uno solo/);
    expect(motivos(plan([e], PZA({ redondear: true })))).toMatch(/teclea el que debe quedar/);
  });

  it('el mismo markup con otro costo en la lista sí mueve la ficha', () => {
    const e = base('01', {}, [], ['41.00', '0', '0']); // 41 × 1.20 = 49.20 → 49.50 (20.7317 %) · sin regla, 49.20
    expect(precios(plan([e], PZA({ redondear: true })))).toEqual(['49.50 20.7317']);
    expect(casilla(plan([e], PZA({ redondear: true }), null), '', 'c90')).toBe('49.20');
  });

  it('frena a toda la red si una sucursal tiene otro costo, otro impuesto o una ficha que no cuadra', () => {
    const vacio = (r: PlanDeFichaUnica) => r.planes.every((p) => !p.casillas.length);
    const caro = base('02', { costos: ['41.00', '0', '0'], precios: ['49.20', '0', '0'] }, [], ['41.00', '0', '0']);
    for (const [malo, dice] of [
      [caro, /son distintos entre sucursales/],
      [base('02', { precios: ['50.00', '0', '0'] }), /no sale de su costo y su markup/],
      [{ ...base('02'), lista: [] }, /no tiene proveedor/],
      [base('02', {}, undefined, ['0', '0', '0']), /no trae costo/],
    ] as Array<[EstadoDePrecioEnServidor, RegExp]>) {
      const r = plan([base('01'), malo], PZA({ markup: '17' }));
      expect(motivos(r)).toMatch(dice);
      expect(vacio(r)).toBe(true);
    }
    expect(motivos(plan([base()], { unidad: 'KG', markup: '17' }))).toMatch(/la ficha no tiene/);
  });
});

describe('lo que se teclea [CPK.1.8.2]', () => {
  const errores = (x: unknown) => normalizarFichaUnica(x).errores.join(' · ');
  it('la misma captura en otro orden, con otros ceros o con una unidad sin tocar, es la misma', () => {
    const a = normalizarFichaUnica([PZA({ markup: '17', niveles: [nivel('3', '5'), nivel('6', null, { markup: '9' })] }), { unidad: 'CJA', precio: '436' }]);
    const b = normalizarFichaUnica([{ unidad: 'cja', precio: '436.00' }, { unidad: 'PAQ' }, PZA({ markup: '17.0', niveles: [nivel('6.00', '999999', { markup: '9.00' }), nivel('3.0', '5', { desdeHoy: '3.00' })] })]);
    expect(b).toEqual(a);
    expect(a.errores).toEqual([]);
  });

  it('frena lo que no se entiende', () => {
    expect(errores([])).toMatch(/falta la unidad/);
    expect(errores([PZA({})])).toMatch(/no hay ningún cambio/);
    expect(errores([PZA({ markup: '17', precio: '47' })])).toMatch(/uno solo/);
    expect(errores([PZA({ markup: '-100' })])).toMatch(/mayor que −100/);
    expect(errores([PZA({ precio: '0' })])).toMatch(/mayor que cero/);
    expect(errores([PZA({ markup: '17' }), { unidad: ' pza ', markup: '18' }])).toMatch(/viene dos veces/);
    expect(errores([PZA({ markup: '17', niveles: [nivel('3', '6'), nivel('6', null)] })])).toMatch(/se enciman/);
    expect(motivos(plan([base()], PZA({ markup: '17', niveles: [] })))).toMatch(/quitar todos/);
  });

  it('la regla guardada: vacía, con su tope, u otra que no se usa aquí', () => {
    expect(leerReglaDeRedondeo(null, null)).toBeNull();
    expect(leerReglaDeRedondeo('50_arriba', '2.000')).toEqual(REGLA);
    expect(() => leerReglaDeRedondeo('50_arriba', null)).toThrow(/tope/);
    expect(() => leerReglaDeRedondeo('99', '2')).toThrow(/no se usa/);
  });
});

// `[CPK.1.9.2]` Escenarios 97 a 106 de la ficha (§4.19 y §7). La pieza a $48.00 y su caja de 10 a $440.00: por caja sale a
// $44.00, y con 0.5 % la pieza no puede costar menos de $44.22. Los esperados están hechos a mano.
describe('que comprar suelto no salga más barato que por caja [CPK.1.9.2]', () => {
  const con = (estados: EstadoDePrecioEnServidor[], captura: unknown, regla: ReglaDeRedondeo = REGLA, minimo: string | null = '0.500') => {
    const { unidades, errores } = normalizarFichaUnica(Array.isArray(captura) ? captura : [captura]);
    expect(errores).toEqual([]);
    return armarPlanDeFichaUnica(estados, unidades, regla, 'prueba', minimo);
  };
  const CJA = (sobre: Record<string, unknown>) => ({ unidad: 'CJA', ...sobre });
  const de = (r: PlanDeFichaUnica, unidad: string) => precios(r, r.unidades.findIndex((x) => x.unidad === unidad));
  const vacio = (r: PlanDeFichaUnica) => r.planes.every((p) => !p.casillas.length) && !r.captura.length;
  const sinNiveles = (e: EstadoDePrecioEnServidor, unidad: string) => ({ ...e, tramos: e.tramos.filter((x) => x.unidad !== unidad) });
  const conTramos = (e: EstadoDePrecioEnServidor, pza: TramoKepler[]) => ({ ...e, tramos: [...pza, ...e.tramos.filter((x) => x.unidad !== 'PZA')] });

  it('97 · el nivel sugerido que queda abajo sube al mínimo y al siguiente .50, y lo dice', () => {
    const r = con([conCaja()], PZA({ markup: '17' })); // sin el mínimo, el último quedaría en 44.00
    expect(precios(r)).toEqual(['47.00 17.5000', '45.00 12.5000', '44.50 11.2500']);
    expect(r.unidades[0].niveles.map((v) => v.corregido)).toEqual([undefined, { antes: '44.00', minimo: '44.22' }]);
    expect([casilla(r, 'PZA|1', 'c6'), casilla(r, 'PZA|1', 'c7'), casilla(r, '', 'c92')]).toEqual(['11.2500', '44.50', undefined]);
    expect(avisos(r)).not.toMatch(/conven|convien/);
    // Sin redondeo queda el mínimo exacto.
    expect(precios(con([conCaja()], PZA({ markup: '17' }), null))).toEqual(['46.80 17.0000', '44.80 12.0000', '44.22 10.5500']);
  });

  it('98 · el mismo precio tecleado a mano no se cambia: frena y dice con cuál se arregla', () => {
    const a = (precio: string) => con([conCaja()], PZA({ markup: '17', niveles: [nivel('3', '5'), nivel('6', null, { precio })] }));
    const r = a('44.00');
    expect(motivos(r)).toBe('pieza, 6 en adelante: el precio de $44.00 debe ser de al menos $44.22, porque por caja sale a $44.00 por pieza');
    expect(r.entreUnidades).toEqual([{ unidad: 'PZA', desde: '6', precio: '44.00', minimo: '44.22', sugerido: '44.50', mayor: 'CJA', porMayor: '44.00', servidor: null }]);
    expect(precios(r)[2]).toBe('44.00 10.0000');
    expect(vacio(r)).toBe(true);
    expect(motivos(a('44.21'))).toMatch(/al menos \$44\.22/);
    for (const bueno of ['44.22', '44.50']) expect([motivos(a(bueno)), vacio(a(bueno)), a(bueno).entreUnidades]).toEqual(['', false, undefined]);
    // Lo que la Suite dice que sugería también respeta el mínimo.
    expect(a('44.75').unidades[0].niveles[1].sugerido).toBe('44.50');
  });

  it('99 · tres unidades: corregir el paquete mueve el mínimo de la pieza, y ningún par queda cruzado', () => {
    // Caja de 50 a 550.00 → 110.00 por paquete, mínimo 110.55. Paquete de 10 en 110.20 → 111.00 → 11.10 por pieza, mínimo 11.16.
    const e = base('01', { unidades: ['PZA', 'PAQ', 'CJA'], factores: ['1', '10', '50'], costos: ['10.00', '100.00', '500.00'], markups: ['20.0000', '10.2000', '9.0000'], precios: ['12.00', '110.20', '545.00'] },
      [t(0, '5', '999999', '11.0000', '11.10')], ['10.00', '100.00', '500.00']);
    const r = con([e], CJA({ markup: '10' }));
    expect(motivos(r)).toBe('');
    expect([de(r, 'CJA'), de(r, 'PAQ'), de(r, 'PZA')]).toEqual([['550.00 10.0000'], ['111.00 11.0000'], ['12.00 20.0000', '11.16 11.6000']]);
    expect(casilla(r, 'PZA|0', 'c7')).toBe('11.16');
  });

  it('100 · dos niveles abajo del mínimo: frena, y cada salida que nombra funciona', () => {
    const e = conTramos(conCaja(), [t(0, '3', '5', '10.0000', '44.00'), t(1, '6', '999999', '8.7500', '43.50')]);
    const r = con([e], PZA({ redondear: true }));
    expect(r.entreUnidades?.map((f) => [f.desde, f.sugerido])).toEqual([['3', null], ['6', null]]);
    expect(motivos(r)).toMatch(/deja uno solo, tecléalos o baja el precio de caja/);
    expect(precios(con([e], PZA({ redondear: true, niveles: [nivel('3', null)] })))).toEqual(['48.00 20.0000', '44.50 11.2500']);
    expect(motivos(con([e], PZA({ redondear: true, niveles: [nivel('3', '5', { precio: '45' }), nivel('6', null, { precio: '44.50' })] })))).toBe('');
    expect(motivos(con([e], [PZA({ redondear: true }), CJA({ precio: '430' })]))).toBe(''); // 43.00 → mínimo 43.22
  });

  it('101 · si redondeado alcanza al normal, queda el mínimo exacto; si ni así cabe, frena sin ofrecer un precio', () => {
    const uno = conTramos(conCaja(), [t(0, '3', '999999', '10.0000', '44.00')]);
    const r = con([uno], PZA({ precio: '44.50', niveles: [nivel('3', null)] }));
    expect(precios(r)).toEqual(['44.50 11.2500', '44.22 10.5500']);
    expect(r.unidades[0].niveles[0].sinRedondear).toBe('empate');
    const no = con([uno], PZA({ precio: '44.22' }));
    expect(motivos(no)).toMatch(/No cabe debajo del precio normal, de \$44\.22/);
    expect(motivos(no)).toMatch(/sube el precio normal o baja el precio de caja/);
    expect(motivos(no)).not.toMatch(/quita ese nivel/); // es el único: quitarlo no se hace desde aquí
    expect(no.entreUnidades?.[0].sugerido).toBeNull();
  });

  it('102 · el porcentaje va antes de redondear: $101 entre 3 más 0.5 % es $33.84, ni un centavo menos', () => {
    const e = base('01', { unidades: ['PZA', 'CJA', null], factores: ['1', '3', '0'], costos: ['30.00', '90.00', '0'], markups: ['12.0000', '12.2222', '0'], precios: ['33.60', '101.00', '0'] }, [], ['30.00', '90.00', '0']);
    expect(de(con([e], PZA({ redondear: true }), null), 'PZA')).toEqual(['33.84 12.8000']);
    expect(motivos(con([e], PZA({ precio: '33.83' }), null))).toMatch(/precio normal de \$33\.83 debe ser de al menos \$33\.84/);
    expect(motivos(con([e], PZA({ precio: '33.84' }), null))).toBe('');
  });

  it('103 · si ningún markup de 4 decimales da el mínimo, toma el primero hacia arriba que sí', () => {
    // Caja de 2 a 66,990.00 → mínimo 33,662.48. Con costo 30,000 el markup brinca de 3 en 3 centavos: .46 y .49.
    const e = base('01', { unidades: ['PZA', 'CJA', null], factores: ['1', '2', '0'], costos: ['30000.00', '60000.00', '0'], markups: ['12.0000', '11.6500', '0'], precios: ['33600.00', '66990.00', '0'] }, [], ['30000.00', '60000.00', '0']);
    const r = con([e], PZA({ redondear: true }));
    expect(de(r, 'PZA')).toEqual(['33662.49 12.2083']);
    expect(r.unidades[0].normal.sinRedondear).toBe('sin_markup');
  });

  it('104 · una sucursal trae la caja más cara: manda su mínimo, y dice cuál es', () => {
    const red = [conCaja(), conCaja('11.0000', '444.00', '400.00', '03')]; // 44.40 por pieza → 44.63
    expect(precios(con(red, PZA({ markup: '17' })))).toEqual(['47.00 17.5000', '45.00 12.5000', '44.63 11.5750']);
    expect(precios(con([...red, conCaja('10.0000', '440.00', '400.00', '05')], PZA({ markup: '17' })))[2]).toBe('44.63 11.5750'); // no la última: la más alta
    const r = con(red, PZA({ markup: '17', niveles: [nivel('3', '5'), nivel('6', null, { precio: '44.50' })] }));
    expect(r.entreUnidades?.[0]).toMatchObject({ minimo: '44.63', porMayor: '44.40', servidor: '03' });
    expect(r.planes[0].motivos[0]).toMatch(/por caja sale a \$44\.40 por pieza en (?!03)\S+/);
  });

  it('una sucursal con otros precios por volumen queda abajo aunque la mayoría no: frena, y teclearlo la empareja', () => {
    const baja = conTramos(conCaja('10.0000', '440.00', '400.00', '05'), [t(0, '3', '5', '15.0000', '46.00'), t(1, '6', '999999', '9.0000', '43.60')]);
    const red = [conCaja(), conCaja('10.0000', '440.00', '400.00', '03'), baja];
    const r = con(red, CJA({ niveles: [nivel('2', null, { precio: '431' })] }));
    expect(motivos(r)).toMatch(/pieza desde 6 cuesta \$43\.60 en .+ y debe costar al menos \$44\.22: teclea su precio/);
    expect(vacio(r)).toBe(true);
    const listo = con(red, [CJA({ niveles: [nivel('2', null, { precio: '431' })] }), PZA({ niveles: [nivel('3', '5'), nivel('6', null, { precio: '45' })] })]);
    expect([motivos(listo), casilla(listo, 'PZA|1', 'c7', 2)]).toEqual(['', '45.00']);
  });

  it('105 · un nivel en $0 no cuenta y se avisa; el que empieza en más piezas que la caja sí cuenta', () => {
    const cero = conTramos(conCaja(), [t(0, '3', '999999', '15.0000', '0')]);
    const r = con([cero], CJA({ niveles: [nivel('2', null, { precio: '431' })] }));
    expect(motivos(r)).toBe('');
    expect(r.unidades.map((x) => x.unidad)).toEqual(['CJA']);
    expect(avisos(r)).toMatch(/pieza, 3 en adelante: está en \$0\.00 en Kepler/);
    // Y no estorba para corregir el que sigue: al guardar la escala queda con el precio que da su markup.
    const mixto = conTramos(conCaja(), [t(0, '3', '5', '15.0000', '0'), t(1, '6', '999999', '9.0000', '43.60')]);
    expect(de(con([mixto], CJA({ niveles: [nivel('2', null, { precio: '431' })] })), 'PZA')).toEqual(['48.00 20.0000', '46.00 15.0000', '44.50 11.2500']);
    expect(motivos(con([mixto], CJA({ markup: '10.5' })))).toMatch(/no sale de su costo y su markup/); // freno de antes, igual
    // El precio normal en $0 ya frenaba solo.
    const normal = { ...conCaja(), ficha: { ...conCaja().ficha, precios: ['0', '440.00', '0'] as [string, string, string] } };
    expect(motivos(con([normal], PZA({ niveles: [nivel('3', null, { precio: '45' })] })))).toMatch(/no sale de su costo y su markup/);
    const lejos = conTramos(conCaja(), [t(0, '24', '999999', '10.0000', '44.00')]);
    expect(precios(con([lejos], PZA({ redondear: true })))).toEqual(['48.00 20.0000', '44.50 11.2500']);
  });

  it('106 · ya venía cruzado y sólo se toca la caja: la pieza se corrige, sale en la tabla y se firma con el resto', () => {
    const e = conTramos(conCaja(), [t(0, '3', '5', '15.0000', '46.00'), t(1, '6', '999999', '9.0000', '43.60')]);
    const r = con([e], CJA({ markup: '10.5' })); // 442.00 → 44.20 → mínimo 44.43
    expect(de(r, 'PZA')).toEqual(['48.00 20.0000', '46.00 15.0000', '44.50 11.2500']);
    expect(de(r, 'CJA')[0]).toBe('442.00 10.5000');
    expect([casilla(r, 'PZA|1', 'c7'), casilla(r, '', 'c92'), casilla(r, '', 'c90')]).toEqual(['44.50', '442.00', undefined]);
    // El mismo precio, con la caja igual que hoy: también se corrige.
    expect(de(con([e], PZA({ redondear: true })), 'PZA')[2]).toBe('44.50 11.2500');
  });

  it('la caja sube por arriba de la pieza: sin precio por volumen la pieza sube; con él, decide la persona', () => {
    const sube = CJA({ markup: '25' }); // 500.00 → 50.00 → mínimo 50.25
    expect(de(con([sinNiveles(conCaja(), 'PZA')], sube), 'PZA')).toEqual(['50.50 26.2500']);
    const r = con([conCaja()], sube);
    expect(motivos(r)).toMatch(/pieza: el precio normal de \$48\.00 debe ser de al menos \$50\.25.*con lugar para su precio por volumen/);
    expect(r.entreUnidades).toMatchObject([{ desde: null, sugerido: null }]);
    expect(motivos(con([conCaja()], [sube, PZA({ markup: '32' })]))).toBe('');
  });

  it('apagado, o sin nada cruzado, el plan es el mismo de siempre', () => {
    expect(con([conCaja()], PZA({ markup: '17' }), REGLA, null)).toEqual(plan([conCaja()], PZA({ markup: '17' })));
    expect(avisos(con([conCaja()], PZA({ markup: '17' }), REGLA, null))).toMatch(/comprar por caja deja de convenir/);
    expect(con([conCaja()], PZA({ markup: '19' }))).toEqual(plan([conCaja()], PZA({ markup: '19' })));
    expect(con([base()], PZA({ markup: '17' }))).toEqual(plan([base()], PZA({ markup: '17' }))); // una sola unidad
  });

  it('lee el mínimo como está guardado', () => {
    expect([null, undefined, '', '0.500', '100'].map(leerMinimoEntreUnidades)).toEqual([null, null, null, '0.500', '100']);
    for (const malo of ['0', '-1', '100.001', 'x']) expect(() => leerMinimoEntreUnidades(malo)).toThrow(/no sirve/);
  });
});
