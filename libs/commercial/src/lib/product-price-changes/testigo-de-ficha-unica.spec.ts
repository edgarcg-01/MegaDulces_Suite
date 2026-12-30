import type { EstadoDePrecioEnServidor } from '@megadulces/platform-core';
import { ESPERA_MS, type CasillaDelTestigo } from './testigo-de-kepler';
import { avanceDeLaCaptura, compararFichaUnicaConKepler } from './testigo-de-ficha-unica';
import type { Limpieza } from './testigo-de-volumen';

// `[CPK.1.8.4]` Escenarios 70, 71, 76 y 77 de la ficha. Producto sintético: la pieza baja de $48.00 a $44.50 y sus dos
// niveles bajan con ella; la caja no se toca, pero Kepler recalcula su precio y su nivel al guardar la ficha.
const T0 = new Date('2027-01-08T16:00:00Z'), ANTES = new Date(T0.getTime() - ESPERA_MS - 60_000), DESPUES = new Date(T0.getTime() - 60_000);
type Valores = Record<string, string>;
const FICHA_HOY: Valores = { 'kdii||c87': '20', 'kdii||c90': '48', 'kdii||c91': '900' };
const FICHA: Valores = { 'kdii||c87': '11.2500', 'kdii||c90': '44.50', 'kdii||c91': '905.00' };
const NIVELES_HOY: Valores = {
  'kdpv_prod_util|PZA|0|c4': '3', 'kdpv_prod_util|PZA|0|c5': '5', 'kdpv_prod_util|PZA|0|c6': '15', 'kdpv_prod_util|PZA|0|c7': '46',
  'kdpv_prod_util|PZA|1|c4': '6', 'kdpv_prod_util|PZA|1|c5': '9999', 'kdpv_prod_util|PZA|1|c6': '12', 'kdpv_prod_util|PZA|1|c7': '44.80' };
const NIVELES: Valores = {
  'kdpv_prod_util|PZA|0|c4': '3', 'kdpv_prod_util|PZA|0|c5': '5', 'kdpv_prod_util|PZA|0|c6': '6.2500', 'kdpv_prod_util|PZA|0|c7': '42.50',
  'kdpv_prod_util|PZA|1|c4': '6', 'kdpv_prod_util|PZA|1|c5': '999999', 'kdpv_prod_util|PZA|1|c6': '3.7500', 'kdpv_prod_util|PZA|1|c7': '41.50' };
const CAJA_HOY: Valores = { 'kdpv_prod_util|CJA|0|c4': '2', 'kdpv_prod_util|CJA|0|c5': '999999', 'kdpv_prod_util|CJA|0|c6': '8', 'kdpv_prod_util|CJA|0|c7': '890' };
const CAJA: Valores = { 'kdpv_prod_util|CJA|0|c7': '895.00' };
const HOY = { ...FICHA_HOY, ...NIVELES_HOY, ...CAJA_HOY };
const S = ['01', '02'];

const casillas = (plan: Valores = { ...FICHA, ...NIVELES, ...CAJA }, hoy: Valores = HOY, servidores = S): CasillaDelTestigo[] => servidores.flatMap((server) =>
  Object.entries(plan).map(([llave, planned_value]) => {
    const [tabla, ...r] = llave.split('|'), field = r.pop() as string;
    return { id: `${server}|${llave}`, server, kepler_table: tabla as CasillaDelTestigo['kepler_table'], row_key: r.join('|'), field, old_value: hoy[llave] ?? null, planned_value, observed_value: null, observed_at: null, result: 'pending' as const };
  }));
/** Una sucursal de Kepler con esos valores. */
const kepler = (servidor: string, v: Valores): EstadoDePrecioEnServidor => ({
  servidor, lista: [],
  ficha: { unidades: ['PZA', 'CJA', null], markups: [v['kdii||c87'], '25', null], precios: [v['kdii||c90'], v['kdii||c91'], null], costos: ['40', v['kdii||c78'] ?? '720', null] },
  tramos: [...new Set(Object.keys(v).filter((k) => k.startsWith('kdpv')).map((k) => k.split('|').slice(1, 3).join('|')))].map((r) => ({
    unidad: r.split('|')[0], nivel: r.split('|')[1], desde: v[`kdpv_prod_util|${r}|c4`], hasta: v[`kdpv_prod_util|${r}|c5`], markup: v[`kdpv_prod_util|${r}|c6`], precio: v[`kdpv_prod_util|${r}|c7`] })),
}) as unknown as EstadoDePrecioEnServidor;
const SIN: Limpieza = { empezoAl: null, revisadaAl: {} }, LIMPIA: Limpieza = { empezoAl: DESPUES, revisadaAl: { '01': DESPUES, '02': DESPUES } };
const guardar = (cs: CasillaDelTestigo[], r: ReturnType<typeof compararFichaUnicaConKepler>, en: Date) => cs.map((c) => {
  const v = r.observaciones.find((x) => x.id === c.id) ?? expect.fail(c.id);
  return { ...c, result: v.result, observed_value: v.observed_value, observed_at: v.result === 'pending' ? null : en };
});
/** Una corrida y, si `asentado`, otra dos horas después con lo que guardó la primera. */
const ver = (cs: CasillaDelTestigo[], por: Record<string, Valores>, o: { asentado?: boolean; limpieza?: Limpieza } = {}) => {
  const correr = (x: CasillaDelTestigo[], ahora: Date) => compararFichaUnicaConKepler({
    casillas: x, estados: Object.entries(por).map(([s, v]) => kepler(s, v)), historial: [], ingestaAl: [DESPUES], limpieza: o.limpieza ?? LIMPIA, ahora });
  if (!o.asentado) return correr(cs, T0);
  const segunda = correr(guardar(cs, correr(cs, ANTES), ANTES), T0);
  expect(segunda.observaciones.some((x) => x.cambia)).toBe(false); // repetir no escribe nada (ley 6)
  return segunda;
};
const deLasDos = (v: Valores) => ({ '01': v, '02': v });
/** Kepler al guardar la ficha: pone el markup nuevo y recalcula los niveles viejos con SU markup de antes. */
const SOLO_FICHA: Valores = { ...HOY, ...FICHA, ...CAJA, 'kdpv_prod_util|PZA|0|c7': '46.00' };
const SOLO_NIVELES: Valores = { ...HOY, ...NIVELES };
const TODO: Valores = { ...HOY, ...FICHA, ...NIVELES, ...CAJA };

describe('el testigo de la ficha única [CPK.1.8.4]', () => {
  it('todo como se aprobó, en todas: cierra al momento', () => {
    expect(ver(casillas(), deLasDos(HOY)).desenlace).toEqual({ tipo: 'nada' });
    expect(ver(casillas(), deLasDos(TODO)).desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
  });

  it('⛔ 70 · una captura sí y la otra no, en cualquier orden: a medias; ni cierra ni vence', () => {
    for (const v of [SOLO_FICHA, SOLO_NIVELES]) {
      const r = ver(casillas(), deLasDos(v), { asentado: true });
      expect(r.sucursales).toEqual({ '01': 'a_medias', '02': 'a_medias' });
      expect(r.desenlace).toMatchObject({ tipo: 'en_curso', capturadas: [], faltan: S });
    }
    // También en una sola sucursal, con la otra completa.
    expect(ver(casillas(), { '01': TODO, '02': SOLO_FICHA }, { asentado: true }).desenlace).toMatchObject({ tipo: 'en_curso', capturadas: ['01'], faltan: ['02'] });
  });

  it('⛔ 71 · que Kepler recalcule precios no es una captura ni otro valor', () => {
    const recalculado = { ...HOY, 'kdii||c90': '49', 'kdii||c91': '910', 'kdpv_prod_util|PZA|0|c7': '46.90', 'kdpv_prod_util|PZA|1|c7': '45.70', 'kdpv_prod_util|CJA|0|c7': '899' };
    expect(ver(casillas(), deLasDos(recalculado)).desenlace).toEqual({ tipo: 'nada' });
    // Ni entre las dos capturas: los niveles viejos recalculados siguen siendo los de antes.
    expect(ver(casillas(), deLasDos({ ...SOLO_FICHA, 'kdpv_prod_util|PZA|1|c7': '44.79' }), { asentado: true }).sucursales['01']).toBe('a_medias');
    // La caja se movió de paso: no se espera, pero si no dio lo aprobado se dice al cerrar.
    const v = deLasDos({ ...TODO, 'kdpv_prod_util|CJA|0|c7': '890' });
    expect(ver(casillas(), v).desenlace.tipo).toBe('en_curso');
    expect(ver(casillas(), v, { asentado: true }).desenlace).toMatchObject({ tipo: 'capturado', match: 'mismatch', distintas: 2 });
  });

  it('otro valor en lo que se teclea: vence, en la ficha o en un nivel; ⛔ con algo a medias en otra sucursal, no', () => {
    for (const otro of [{ ...TODO, 'kdii||c87': '12' }, { ...TODO, 'kdpv_prod_util|PZA|0|c6': '7' }, { ...HOY, 'kdii||c87': '12' }]) {
      expect(ver(casillas(), deLasDos(otro)).desenlace.tipo).toBe('en_curso');
      expect(ver(casillas(), deLasDos(otro), { asentado: true }).desenlace).toMatchObject({ tipo: 'vencido', otras: S });
      const r = ver(casillas(), { '01': otro, '02': SOLO_FICHA }, { asentado: true });
      expect(r.sucursales).toEqual({ '01': 'otra', '02': 'a_medias' });
      expect(r.desenlace).toMatchObject({ tipo: 'en_curso', otras: ['01'] }); // se ve el valor ajeno, y no vence
    }
    // En la misma sucursal: la ficha quedó, la pieza trae otro valor y los niveles de la caja siguen sin capturar.
    const caja = { 'kdpv_prod_util|CJA|0|c4': '3', 'kdpv_prod_util|CJA|0|c5': '999999', 'kdpv_prod_util|CJA|0|c6': '8', 'kdpv_prod_util|CJA|0|c7': '895.00' };
    const r = ver(casillas({ ...FICHA, ...NIVELES, ...caja }), deLasDos({ ...TODO, 'kdpv_prod_util|PZA|0|c6': '7' }), { asentado: true });
    expect(r.sucursales['01']).toBe('a_medias');
    expect(r.desenlace.tipo).toBe('en_curso');
  });

  it('77 · sólo cambian los niveles, o el producto no tiene: cierra sin esperar la otra captura', () => {
    expect(ver(casillas(NIVELES), deLasDos(SOLO_NIVELES)).desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
    expect(ver(casillas(FICHA), deLasDos({ ...FICHA_HOY, ...FICHA })).desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
    // Los niveles conservan cantidad y markup, y sólo cambia su precio: la ficha ya lo recalcula.
    const mismos = { ...FICHA, ...NIVELES_HOY, 'kdpv_prod_util|PZA|0|c7': '46.10' };
    expect(ver(casillas(mismos), deLasDos({ ...HOY, ...FICHA }), { asentado: true }).desenlace).toMatchObject({ tipo: 'capturado', match: 'mismatch', distintas: 2 });
    // La ficha se guarda para poner al día su precio, con el markup de siempre.
    const alDia = { 'kdii||c90': '48.50' };
    expect(ver(casillas(alDia), deLasDos(HOY)).desenlace).toEqual({ tipo: 'nada' });
    expect(ver(casillas(alDia), deLasDos({ ...HOY, ...alDia })).desenlace.tipo).toBe('capturado');
  });

  it('una sucursal que ya estaba así no abre la captura ni la detiene; una que el espejo no trae no cierra', () => {
    const cs = [...casillas(undefined, TODO, ['01']), ...casillas(undefined, HOY, ['02'])];
    expect(ver(cs, { '01': TODO, '02': HOY }).desenlace).toEqual({ tipo: 'nada' });
    expect(ver(cs, deLasDos(TODO)).desenlace.tipo).toBe('capturado');
    // Ahí sólo cambiaba un precio que Kepler recalcula: no se espera, y al cerrar se compara.
    const depaso = [...casillas(CAJA, HOY, ['01']), ...casillas(undefined, HOY, ['02'])];
    expect(ver(depaso, deLasDos(HOY)).desenlace).toEqual({ tipo: 'nada' });
    expect(ver(depaso, deLasDos(TODO)).desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
    expect(ver(depaso, { '01': { ...TODO, 'kdpv_prod_util|CJA|0|c7': '890' }, '02': TODO }, { asentado: true }).desenlace).toMatchObject({ tipo: 'capturado', match: 'mismatch', distintas: 1 });
    const r = ver(casillas(), { '01': TODO }, { asentado: true });
    expect(r.sucursales['02']).toBe('sin_ver');
    expect(r.desenlace.tipo).toBe('en_curso');
  });

  it('⛔ un nivel viejo de más sin prueba de la limpieza no cierra ni vence; con ella, vence', () => {
    const hoy = { ...HOY, 'kdpv_prod_util|PZA|2|c4': '20', 'kdpv_prod_util|PZA|2|c5': '999999', 'kdpv_prod_util|PZA|2|c6': '10', 'kdpv_prod_util|PZA|2|c7': '44' };
    const plan = { ...FICHA, ...NIVELES, ...CAJA, ...Object.fromEntries(['c4', 'c5', 'c6', 'c7'].map((f) => [`kdpv_prod_util|PZA|2|${f}`, ''])) };
    const v = deLasDos({ ...hoy, ...TODO });
    expect(ver(casillas(plan, hoy), v, { asentado: true, limpieza: SIN }).sucursales['01']).toBe('de_sobra');
    expect(ver(casillas(plan, hoy), v, { asentado: true, limpieza: SIN }).desenlace.tipo).toBe('en_curso');
    expect(ver(casillas(plan, hoy), v, { asentado: true }).desenlace.tipo).toBe('vencido');
    expect(ver(casillas(plan, hoy), deLasDos(TODO)).desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
  });

  it('⛔ 70 y 76 · dice qué captura falta y dónde, y marca el nivel que quedó más caro que el normal', () => {
    const fichas = S.map((servidor) => ({ servidor, unidades: ['PZA', 'CJA', null], precios: ['48', '900', null] }));
    const avance = (por: Record<string, Valores>) => { const cs = casillas(); return avanceDeLaCaptura(guardar(cs, ver(cs, por), T0), fichas); };
    const pasos = (a: ReturnType<typeof avance>) => a.steps.map((p) => [p.what, p.unit, ...p.servers.map((x) => x.state)]);
    expect(avanceDeLaCaptura(casillas(), fichas)).toMatchObject({ dearer: [] });
    expect(pasos(avance(deLasDos(HOY)))).toEqual([['sheet', null, 'missing', 'missing'], ['levels', 'PZA', 'missing', 'missing']]);
    const a = avance({ '01': TODO, '02': SOLO_FICHA });
    expect(pasos(a)).toEqual([['sheet', null, 'seen', 'seen'], ['levels', 'PZA', 'seen', 'missing']]);
    // El normal ya es 44.50 y los niveles siguen en 46.00 y 44.80.
    expect(a.dearer).toEqual([
      { server: '02', unit: 'PZA', from: '3', level_price: '46.00', normal_price: '44.50' },
      { server: '02', unit: 'PZA', from: '6', level_price: '44.80', normal_price: '44.50' }]);
    expect(avance({ '01': TODO, '02': SOLO_NIVELES }).dearer).toEqual([]);
    // Completa no se marca: un nivel más caro que se aprobó así ya se avisó al proponer.
    const caro = casillas({ ...FICHA, ...NIVELES, 'kdpv_prod_util|PZA|0|c7': '45.00' }), hecho = { ...TODO, 'kdpv_prod_util|PZA|0|c7': '45.00' };
    expect(avanceDeLaCaptura(guardar(caro, ver(caro, deLasDos(hecho)), T0), fichas).dearer).toEqual([]);
    const sinUltimo = Object.fromEntries(Object.entries(TODO).filter(([k]) => !k.includes('PZA|1')));
    expect(pasos(avance({ '01': { ...TODO, 'kdii||c87': '12' }, '02': sinUltimo })))
      .toEqual([['sheet', null, 'other', 'seen'], ['levels', 'PZA', 'seen', 'incomplete']]);
    expect(pasos(avance({ '01': TODO }))).toEqual([['sheet', null, 'seen', 'no_data'], ['levels', 'PZA', 'seen', 'no_data']]);
  });
});
