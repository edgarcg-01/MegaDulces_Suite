import {
  armarPlanDeFichaUnica, leerReglaDeRedondeo, type NivelDeFicha, normalizarFichaUnica, type PlanDeFichaUnica, redondearPrecio, type ReglaDeRedondeo,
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
