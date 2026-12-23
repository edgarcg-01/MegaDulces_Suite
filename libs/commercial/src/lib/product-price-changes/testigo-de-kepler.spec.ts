import { armarPlanDePrecio, type EstadoDePrecioEnServidor, type PropuestaDePrecio } from '@megadulces/platform-core';
import { warehouseName } from '@megadulces/contracts';
import { armarEstados, casillasAFilas, type FilaFicha, type FilaLista, type FilaTramo } from './estado-de-precio';
import {
  ESPERA_MS,
  casillasQueIdentifican,
  compararConKepler,
  type CasillaDelTestigo,
  type Observacion,
  type RenglonDeHistorial,
} from './testigo-de-kepler';

// `[CPK.1.6]` El testigo, sin base. Lo esperado sale de las reglas de la ficha (§4.15) y del escenario 29 de §7: la
// captura se reconoce por lo que se teclea, igual a lo aprobado; otro valor vence lo aprobado; lo que no sale igual
// espera a que el ODS se asiente. Kepler «después de capturar» se arma aplicando el plan del armador (el Concentrador
// calculando igual que la Suite) y luego se le cambia lo que cada caso necesita. Productos sintéticos: repo público.

const MOTIVO = 'lista de precios del proveedor';
const AHORA = new Date('2026-12-23T18:00:00.000Z');
const DESPUES = new Date(AHORA.getTime() + ESPERA_MS + 60_000);
const INGESTA_VIEJA = [new Date(AHORA.getTime() - 60_000)];
const INGESTA_NUEVA = [new Date(AHORA.getTime() + 60 * 60_000)];

function ficha(s: string): FilaFicha {
  return {
    s, k: 'X0001', descripcion: 'PRODUCTO DE PRUEBA', prov: '00010',
    u1: 'PZA', u2: null, u3: null, f2: '0.000000', f3: '0.000000',
    k1: '2.50', k2: '0.000000', k3: '0.000000', m1: '10.000000', m2: '0.000000', m3: '0.000000',
    p1: '2.750000', p2: '0.000000', p3: '0.000000', iva: '0.000000', ieps: '0.000000',
  };
}
const renglon = (s: string): FilaLista => ({ s, prov: '00010', costo: '2.500000', d1: '0.000000', d2: '0.000000', t1: '2.500000', t2: '0.000000', t3: '0.000000' });
const tramo = (s: string): FilaTramo => ({ s, u: 'PZA', n: '0', desde: '12.000000', hasta: '0.000000', m: '5.000000', p: '2.630000' });
const red = (servidores = ['01', '02']): EstadoDePrecioEnServidor[] =>
  armarEstados(servidores.map(ficha), servidores.map(renglon), servidores.map(tramo));

const MARKUP: PropuestaDePrecio = { kind: 'markup', markups: ['12', null, null] };
const COSTO: PropuestaDePrecio = { kind: 'supplier_cost', proveedor: '00010', costo: '2.60', descuentos: ['0', '0', '0'] };

/** El plan guardado al proponer, casilla por casilla, todavía sin observar. */
function plan(propuesta: PropuestaDePrecio, estados = red()): CasillaDelTestigo[] {
  const planes = armarPlanDePrecio(estados, propuesta, MOTIVO);
  expect(planes.every((p) => p.motivos.length === 0)).toBe(true);
  return casillasAFilas(planes).map((f, i) => ({ id: `c${i}`, ...f, observed_value: null, observed_at: null, result: 'pending' as const }));
}

/** Kepler después de que el Concentrador guarda: el plan aplicado en `soloEn` (todas por omisión), con su historial. */
function capturar(estados: EstadoDePrecioEnServidor[], cs: CasillaDelTestigo[], soloEn?: string[], motivo = MOTIVO): { estados: EstadoDePrecioEnServidor[]; historial: RenglonDeHistorial[] } {
  const out = JSON.parse(JSON.stringify(estados)) as EstadoDePrecioEnServidor[];
  const historial = new Map<string, RenglonDeHistorial>();
  for (const c of cs) {
    if (soloEn && !soloEn.includes(c.server)) continue;
    const e = out.find((x) => x.servidor === c.server);
    if (!e) continue;
    const v = c.planned_value;
    if (c.kepler_table === 'kdii') {
      const i = { c77: 0, c78: 1, c79: 2, c87: 0, c88: 1, c89: 2, c90: 0, c91: 1, c92: 2 }[c.field as 'c77'];
      if (c.field === 'c8') e.ficha.proveedor = v;
      else if (['c77', 'c78', 'c79'].includes(c.field)) e.ficha.costos[i] = v;
      else if (['c87', 'c88', 'c89'].includes(c.field)) e.ficha.markups[i] = v;
      else e.ficha.precios[i] = v;
    } else if (c.kepler_table === 'kdpv_prov_prod') {
      const r = e.lista.find((x) => x.proveedor === c.row_key);
      if (!r) continue;
      if (c.field === 'c4') r.costo = v;
      else if (c.field === 'c5') r.descuentos[0] = v;
      else if (c.field === 'c6') r.descuentos[1] = v;
      else if (c.field === 'c7') continue; // el ODS no lo trae
      else r.totales[{ c8: 0, c9: 1, c10: 2 }[c.field as 'c8']] = v;
    } else if (c.kepler_table === 'kdpv_prod_util') {
      const t = e.tramos.find((x) => `${x.unidad}|${x.nivel}` === c.row_key);
      if (t && c.field === 'c6') t.markup = v;
      if (t && c.field === 'c7') t.precio = v;
    } else {
      const k = `${c.server}|${c.row_key}`;
      const h = historial.get(k) ?? { s: c.server, unidad: c.row_key, en: '2026-12-23T12:10:00.000000', c6: null, c7: null, c8: null, c9: null };
      h[c.field as 'c6'] = c.field === 'c9' ? motivo : v;
      historial.set(k, h);
    }
  }
  return { estados: out, historial: [...historial.values()] };
}

/** Lo que el servicio guardaría: las observaciones escritas, con su hora. */
function guardar(cs: CasillaDelTestigo[], obs: Observacion[], en: Date): CasillaDelTestigo[] {
  return cs.map((c) => {
    const o = obs.find((x) => x.id === c.id) as Observacion;
    if (!o.cambia) return c;
    return { ...c, observed_value: o.observed_value, result: o.result, observed_at: o.result === 'pending' ? null : en };
  });
}

const de = (cs: CasillaDelTestigo[], tabla: string, campo: string, server = '01') =>
  cs.find((c) => c.server === server && c.kepler_table === tabla && c.field === campo) as CasillaDelTestigo;

describe('el testigo: reconocer en Kepler lo aprobado [CPK.1.6]', () => {
  it('nada capturado: no escribe nada y el cambio sigue aprobado', () => {
    const cs = plan(MARKUP);
    const r = compararConKepler({ kind: 'markup', casillas: cs, estados: red(), historial: [], ingestaAl: INGESTA_NUEVA, ahora: AHORA });
    expect(r.desenlace).toEqual({ tipo: 'nada' });
    expect(r.observaciones.every((o) => o.result === 'pending' && !o.cambia)).toBe(true);
    expect(Object.values(r.sucursales)).toEqual(['sin_tocar', 'sin_tocar']);
  });

  it('capturado igual en todas las sucursales: se ve al momento, igual a lo aprobado, sin esperar', () => {
    const cs = plan(MARKUP);
    const k = capturar(red(), cs);
    const r = compararConKepler({ kind: 'markup', casillas: cs, ...k, ingestaAl: INGESTA_VIEJA, ahora: AHORA });
    expect(r.estable).toBe(false);
    expect(r.desenlace).toMatchObject({ tipo: 'capturado', match: 'match', distintas: 0, sinVer: 0, vistoDesde: AHORA });
    expect((r.desenlace as { motivo: string }).motivo).toBe('Visto en Kepler en las 2 sucursales: igual a lo aprobado');
    expect(r.observaciones.every((o) => o.result === 'equal' && o.cambia)).toBe(true);
    // El historial de precios se reconoce y se compara (precio anterior, nuevo y diferencia).
    expect(cs.some((c) => c.kepler_table === 'kdpv_bitacora_precios')).toBe(true);
  });

  it('costo de la lista: el tercer descuento no se ve y no cuenta; los totales sí se comparan', () => {
    const cs = plan(COSTO);
    const c7 = de(cs, 'kdpv_prov_prod', 'c7');
    expect(c7.old_value).toBeNull();
    const r = compararConKepler({ kind: 'supplier_cost', casillas: cs, ...capturar(red(), cs), ingestaAl: INGESTA_VIEJA, ahora: AHORA });
    expect(r.desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
    expect(r.observaciones.find((o) => o.id === c7.id)?.result).toBe('not_seen');
    expect(r.observaciones.find((o) => o.id === de(cs, 'kdpv_prov_prod', 'c8').id)?.result).toBe('equal');
  });

  it('capturado a medias: sigue aprobado, guarda lo visto en la que ya está y dice cuál falta', () => {
    const cs = plan(MARKUP);
    const r = compararConKepler({ kind: 'markup', casillas: cs, ...capturar(red(), cs, ['01']), ingestaAl: INGESTA_NUEVA, ahora: DESPUES });
    expect(r.desenlace).toEqual({ tipo: 'en_curso', capturadas: ['01'], faltan: ['02'], otras: [] });
    expect(r.observaciones.filter((o) => cs.find((c) => c.id === o.id)?.server === '01').every((o) => o.result === 'equal')).toBe(true);
    expect(r.observaciones.filter((o) => cs.find((c) => c.id === o.id)?.server === '02').every((o) => o.result === 'pending' && !o.cambia)).toBe(true);
  });

  it('lo tecleado igual pero una cifra calculada distinta: espera a que se asiente y entonces se ve «distinto»', () => {
    const cs = plan(COSTO);
    const k = capturar(red(), cs);
    k.estados[1].tramos[0].precio = '2.74'; // el Concentrador llegó a otro centavo en un tramo de la segunda sucursal
    const r1 = compararConKepler({ kind: 'supplier_cost', casillas: cs, ...k, ingestaAl: INGESTA_NUEVA, ahora: AHORA });
    expect(r1.desenlace).toMatchObject({ tipo: 'en_curso', capturadas: ['01', '02'] });
    const guardadas = guardar(cs, r1.observaciones, AHORA);
    const r2 = compararConKepler({ kind: 'supplier_cost', casillas: guardadas, ...k, ingestaAl: INGESTA_NUEVA, ahora: DESPUES });
    expect(r2.estable).toBe(true);
    expect(r2.observaciones.every((o) => !o.cambia)).toBe(true); // repetir no escribe (ley 6)
    expect(r2.desenlace).toMatchObject({ tipo: 'capturado', match: 'mismatch', distintas: 1, vistoDesde: AHORA });
    expect((r2.desenlace as { motivo: string }).motivo).toBe('Visto en Kepler en las 2 sucursales; una casilla quedó distinta de lo aprobado');
  });

  it('⛔ la lista llega antes que la ficha: no se lee «distinto» mientras el ODS no se asienta', () => {
    const cs = plan(COSTO);
    const k = capturar(red(), cs);
    k.estados = red(); // la ficha y los tramos siguen como antes…
    k.estados.forEach((e) => { e.lista[0].costo = '2.60'; e.lista[0].totales[0] = '2.60'; }); // …y la lista ya llegó
    const r = compararConKepler({ kind: 'supplier_cost', casillas: cs, ...k, ingestaAl: INGESTA_NUEVA, ahora: AHORA });
    expect(r.desenlace.tipo).toBe('en_curso');
    // Pasada la espera, pero sin una ingesta posterior al último cambio visto, tampoco se cierra.
    const r2 = compararConKepler({ kind: 'supplier_cost', casillas: guardar(cs, r.observaciones, AHORA), ...k, ingestaAl: INGESTA_VIEJA, ahora: DESPUES });
    expect(r2.estable).toBe(false);
    expect(r2.desenlace.tipo).toBe('en_curso');
  });

  it('⛔ otro valor en lo que se teclea no es esta captura: se asienta y vence lo aprobado (escenario 29)', () => {
    const cs = plan(MARKUP);
    const k = capturar(red(), cs);
    k.estados.forEach((e) => { e.ficha.markups[0] = '15.0000'; });
    const r1 = compararConKepler({ kind: 'markup', casillas: cs, ...k, ingestaAl: INGESTA_NUEVA, ahora: AHORA });
    expect(r1.sucursales).toEqual({ '01': 'otra', '02': 'otra' });
    expect(r1.desenlace.tipo).toBe('en_curso');
    const r2 = compararConKepler({ kind: 'markup', casillas: guardar(cs, r1.observaciones, AHORA), ...k, ingestaAl: INGESTA_NUEVA, ahora: DESPUES });
    expect(r2.desenlace).toMatchObject({ tipo: 'vencido', otras: ['01', '02'] });
    expect((r2.desenlace as { motivo: string }).motivo).toBe('En Kepler quedó otro valor en las 2 sucursales: lo aprobado ya no corresponde');
    expect(r2.desenlace.tipo).not.toBe('capturado');
  });

  it('⛔ capturar sólo una de las casillas que se teclean no es captura: espera, y si así se queda, vence', () => {
    const conDescuento: PropuestaDePrecio = { kind: 'supplier_cost', proveedor: '00010', costo: '2.60', descuentos: ['5', '0', '0'] };
    const cs = plan(conDescuento);
    expect(de(cs, 'kdpv_prov_prod', 'c5').planned_value).not.toBe(de(cs, 'kdpv_prov_prod', 'c5').old_value);
    const k = capturar(red(), cs);
    // Se tecleó el costo nuevo y el descuento se quedó como estaba.
    k.estados.forEach((e) => { e.lista[0].descuentos[0] = '0.000000'; });
    const r1 = compararConKepler({ kind: 'supplier_cost', casillas: cs, ...k, ingestaAl: INGESTA_NUEVA, ahora: AHORA });
    expect(r1.sucursales).toEqual({ '01': 'otra', '02': 'otra' });
    expect(r1.desenlace.tipo).toBe('en_curso');
    const r2 = compararConKepler({ kind: 'supplier_cost', casillas: guardar(cs, r1.observaciones, AHORA), ...k, ingestaAl: INGESTA_NUEVA, ahora: DESPUES });
    expect(r2.desenlace).toMatchObject({ tipo: 'vencido', otras: ['01', '02'] });
  });

  it('⛔ un tramo que se movió solo (cualquier guardado lo recalcula) no cuenta como captura', () => {
    const cs = plan(COSTO);
    const estados = red();
    estados.forEach((e) => { e.tramos[0].precio = '2.73'; });
    const r = compararConKepler({ kind: 'supplier_cost', casillas: cs, estados, historial: [], ingestaAl: INGESTA_NUEVA, ahora: DESPUES });
    expect(r.desenlace).toEqual({ tipo: 'nada' });
  });

  it('el historial: cuenta el renglón que dejó el precio de hoy, y su motivo no cambia el veredicto', () => {
    const cs = plan(MARKUP);
    const k = capturar(red(), cs, undefined, 'otro motivo escrito en el Concentrador');
    // Ruido de Kepler: un renglón posterior que no deja el precio de hoy no se toma.
    k.historial.push({ s: '01', unidad: 'PZA', en: '2026-12-23T12:20:00.000000', c6: '2.8000', c7: '2.8050', c8: '0.0050', c9: 'x' });
    const r = compararConKepler({ kind: 'markup', casillas: cs, ...k, ingestaAl: INGESTA_VIEJA, ahora: AHORA });
    expect(r.desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
    const c9 = de(cs, 'kdpv_bitacora_precios', 'c9');
    expect(r.observaciones.find((o) => o.id === c9.id)).toMatchObject({ result: 'different', observed_value: 'otro motivo escrito en el Concentrador' });
    expect(r.observaciones.find((o) => o.id === de(cs, 'kdpv_bitacora_precios', 'c7').id)?.result).toBe('equal');
  });

  it('sin el renglón del historial: espera, y asentado se ve «sin ver»', () => {
    const cs = plan(MARKUP);
    const k = capturar(red(), cs);
    const r1 = compararConKepler({ kind: 'markup', casillas: cs, estados: k.estados, historial: [], ingestaAl: INGESTA_NUEVA, ahora: AHORA });
    expect(r1.desenlace.tipo).toBe('en_curso');
    const r2 = compararConKepler({ kind: 'markup', casillas: guardar(cs, r1.observaciones, AHORA), estados: k.estados, historial: [], ingestaAl: INGESTA_NUEVA, ahora: DESPUES });
    expect(r2.desenlace).toMatchObject({ tipo: 'capturado', match: 'partial', distintas: 0, sinVer: 6 });
  });

  it('una sucursal sin la ficha en el ODS queda sin ver y el cambio no se cierra', () => {
    const cs = plan(MARKUP);
    const k = capturar(red(), cs);
    const r = compararConKepler({ kind: 'markup', casillas: cs, estados: k.estados.filter((e) => e.servidor === '01'), historial: k.historial, ingestaAl: INGESTA_NUEVA, ahora: DESPUES });
    expect(r.sucursales['02']).toBe('sin_ver');
    expect(r.desenlace).toMatchObject({ tipo: 'en_curso', faltan: ['02'] });
    expect(r.observaciones.filter((o) => cs.find((c) => c.id === o.id)?.server === '02').every((o) => o.result === 'not_seen')).toBe(true);
  });

  it('sólo cambia el tercer descuento: lo identifican los totales del renglón', () => {
    const estados = red();
    const cs = plan({ kind: 'supplier_cost', proveedor: '00010', costo: '2.50', descuentos: ['0', '0', '4'] }, estados);
    expect(cs.some((c) => c.kepler_table === 'kdpv_prov_prod' && ['c4', 'c5', 'c6'].includes(c.field))).toBe(false);
    expect(casillasQueIdentifican('supplier_cost', cs.filter((c) => c.server === '01')).map((c) => c.field)).toEqual(['c8']);
    const r = compararConKepler({ kind: 'supplier_cost', casillas: cs, ...capturar(estados, cs), ingestaAl: INGESTA_VIEJA, ahora: AHORA });
    expect(r.desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
  });

  it('si Kepler vuelve a lo de antes, lo observado regresa a «por comparar»', () => {
    const cs = plan(MARKUP);
    const r1 = compararConKepler({ kind: 'markup', casillas: cs, ...capturar(red(), cs, ['01']), ingestaAl: INGESTA_NUEVA, ahora: AHORA });
    const guardadas = guardar(cs, r1.observaciones, AHORA);
    const r2 = compararConKepler({ kind: 'markup', casillas: guardadas, estados: red(), historial: [], ingestaAl: INGESTA_NUEVA, ahora: DESPUES });
    expect(r2.desenlace).toEqual({ tipo: 'nada' });
    const de01 = r2.observaciones.filter((o) => cs.find((c) => c.id === o.id)?.server === '01');
    expect(de01.every((o) => o.result === 'pending' && o.observed_value === null && o.cambia)).toBe(true);
  });

  it('un costo de una sola sucursal se dice con su nombre', () => {
    const estados = red();
    const cs = plan({ kind: 'branch_cost', servidor: '02', proveedor: '00010', costo: '2.40', descuentos: ['0', '0', '0'] }, estados);
    expect(new Set(cs.map((c) => c.server))).toEqual(new Set(['02']));
    const r = compararConKepler({ kind: 'branch_cost', casillas: cs, ...capturar(estados, cs), ingestaAl: INGESTA_VIEJA, ahora: AHORA });
    expect(r.desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
    expect((r.desenlace as { motivo: string }).motivo).toBe(`Visto en Kepler en ${warehouseName('02')}: igual a lo aprobado`);
  });
});
