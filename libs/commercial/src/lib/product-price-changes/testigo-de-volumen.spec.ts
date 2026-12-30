import type { EstadoDePrecioEnServidor, TramoKepler } from '@megadulces/platform-core';
import { ESPERA_MS, type CasillaDelTestigo } from './testigo-de-kepler';
import { compararEscalasConKepler, type Limpieza } from './testigo-de-volumen';

// `[CPK.1.7.4]` Escenarios 52, 55 y 56 de la ficha. Hoy: 1 «3 a 5» y 2 «6 en adelante». Aprobado: 0 «3 a 9» y 1 «10 en
// adelante»; el 2 se quita. Producto sintético.
const T0 = new Date('2027-01-08T16:00:00Z'), ANTES = new Date(T0.getTime() - ESPERA_MS - 60_000), DESPUES = new Date(T0.getTime() - 60_000);
type Nivel = [string, string, string, string];
const HOY: Record<string, Nivel> = { 1: ['3', '5', '5', '2.63'], 2: ['6', '999999', '3', '2.58'] };
const PLAN: Record<string, Nivel> = { 0: ['3', '9', '4.0000', '2.60'], 1: ['10', '999999', '2.0000', '2.55'] };
const S = ['01', '02'];
const casillas = (o: { hoy?: Record<string, Nivel>; unidad?: string; servidores?: string[]; plan?: Record<string, Nivel> } = {}): CasillaDelTestigo[] => {
  const hoy = o.hoy ?? HOY, plan = o.plan ?? PLAN;
  return (o.servidores ?? S).flatMap((server) => [...new Set([...Object.keys(plan), ...Object.keys(hoy)])].flatMap((nivel) => ['c4', 'c5', 'c6', 'c7'].map((field, i) => ({
    id: `${server}|${o.unidad ?? 'PZA'}|${nivel}|${field}`, server, kepler_table: 'kdpv_prod_util' as const, row_key: `${o.unidad ?? 'PZA'}|${nivel}`, field,
    old_value: hoy[nivel]?.[i] ?? null, planned_value: plan[nivel]?.[i] ?? '', observed_value: null, observed_at: null, result: 'pending' as const,
  }))));
};
const tramos = (v: Record<string, Nivel>, unidad = 'PZA'): TramoKepler[] => Object.entries(v).map(([nivel, x]) => ({ unidad, nivel, desde: x[0], hasta: x[1], markup: x[2], precio: x[3] }));
const red = (por: Record<string, TramoKepler[]>) => Object.entries(por).map(([servidor, t]) => ({ servidor, tramos: t }) as unknown as EstadoDePrecioEnServidor);
const LIMPIA: Limpieza = { empezoAl: DESPUES, revisadaAl: { '01': DESPUES, '02': DESPUES } };
const SIN: Limpieza = { empezoAl: null, revisadaAl: {} };
/** Una corrida, y si `asentado`, otra dos horas después con lo que guardó la primera. */
const ver = (cs: CasillaDelTestigo[], por: Record<string, TramoKepler[]>, o: { asentado?: boolean; limpieza?: Limpieza } = {}) => {
  const correr = (x: CasillaDelTestigo[], ahora: Date) => compararEscalasConKepler({ casillas: x, estados: red(por), ingestaAl: [DESPUES], limpieza: o.limpieza ?? SIN, ahora });
  if (!o.asentado) return correr(cs, T0);
  const r = correr(cs, ANTES);
  const segunda = correr(cs.map((c) => { const v = r.observaciones.find((x) => x.id === c.id) ?? expect.fail(c.id); return { ...c, result: v.result, observed_value: v.observed_value, observed_at: v.result === 'pending' ? null : ANTES }; }), T0);
  expect(segunda.observaciones.some((x) => x.cambia)).toBe(false); // repetir no escribe nada (ley 6)
  return segunda;
};
const deLasDos = (t: TramoKepler[]) => ({ '01': t, '02': t });

describe('el testigo de un precio por volumen [CPK.1.7.4]', () => {
  it('sin capturar no dice nada, aunque Kepler recalcule el precio de los niveles viejos', () => {
    expect(ver(casillas(), deLasDos(tramos(HOY))).desenlace).toEqual({ tipo: 'nada' });
    expect(ver(casillas(), deLasDos(tramos({ 1: ['3', '5', '5', '2.70'], 2: HOY[2] }))).desenlace).toEqual({ tipo: 'nada' });
  });
  it('capturada: mismos niveles, rangos y markups; se cierra al momento, y 9999 también es «en adelante»', () => {
    expect(ver(casillas(), deLasDos(tramos(PLAN))).desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
    expect(ver(casillas(), deLasDos(tramos({ ...PLAN, 1: ['10.00', '9999', '2', '2.55'] }))).desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
  });
  it('lo tecleado igual y el precio distinto: espera, y cierra «con casillas distintas»', () => {
    const v = deLasDos(tramos({ ...PLAN, 0: ['3', '9', '4', '2.65'] }));
    expect(ver(casillas(), v).desenlace.tipo).toBe('en_curso');
    expect(ver(casillas(), v, { asentado: true }).desenlace).toMatchObject({ tipo: 'capturado', match: 'mismatch', distintas: 2 });
  });
  it('⛔ otro rango u otro markup: espera y vence', () => {
    for (const otro of [{ ...PLAN, 0: ['3', '8', '4', '2.60'] as Nivel }, { ...PLAN, 1: ['10', '999999', '2.5', '2.56'] as Nivel }]) {
      expect(ver(casillas(), deLasDos(tramos(otro))).desenlace.tipo).toBe('en_curso');
      expect(ver(casillas(), deLasDos(tramos(otro)), { asentado: true }).desenlace.tipo).toBe('vencido');
    }
  });
  it('52 y 56 · ⛔ niveles viejos y nuevos juntos: sin prueba de la limpieza no cierra ni vence', () => {
    const v = deLasDos(tramos({ ...PLAN, 2: HOY[2] }));
    for (const limpieza of [SIN, { ...LIMPIA, empezoAl: null }, { ...LIMPIA, empezoAl: ANTES }, { ...LIMPIA, revisadaAl: {} }]) {
      const r = ver(casillas(), v, { asentado: true, limpieza });
      expect(r.desenlace.tipo).toBe('en_curso');
      expect(r.sucursales['01']).toBe('de_sobra');
      expect(r.observaciones.find((x) => x.id === '01|PZA|2|c4')).toMatchObject({ result: 'not_seen', observed_value: '6' });
    }
    expect(ver(casillas(), v, { limpieza: LIMPIA }).desenlace.tipo).toBe('en_curso'); // recién vista, tampoco
    expect(ver(casillas(), v, { asentado: true, limpieza: LIMPIA }).desenlace.tipo).toBe('vencido'); // CONTROL: con la prueba, sí es otro valor
    // Una sucursal sin revisar no se da por mala; la otra sí.
    expect(ver(casillas(), v, { asentado: true, limpieza: { ...LIMPIA, revisadaAl: { '01': DESPUES } } }).sucursales).toEqual({ '01': 'otra', '02': 'de_sobra' });
  });
  it('55 · ⛔ una sucursal sin niveles, o incompleta, queda a medias: ni cierra ni vence', () => {
    for (const roto of [[], tramos({ 0: PLAN[0] })]) {
      const r = ver(casillas(), { '01': tramos(PLAN), '02': roto }, { asentado: true, limpieza: LIMPIA });
      expect(r.sucursales).toEqual({ '01': 'capturada', '02': 'a_medias' });
      expect(r.desenlace).toMatchObject({ tipo: 'en_curso', faltan: ['02'] });
      expect(r.observaciones.find((x) => x.id === '02|PZA|1|c4')).toMatchObject({ result: 'different', observed_value: null });
    }
    // ⛔ tampoco vence porque en otra sucursal haya quedado otro valor: primero hay que reparar la incompleta.
    expect(ver(casillas(), { '01': tramos({ ...PLAN, 0: ['3', '9', '7', '2.68'] }), '02': [] }, { asentado: true, limpieza: LIMPIA }).desenlace.tipo).toBe('en_curso');
  });
  it('dos unidades: con una guardada y otra no, queda a medias', () => {
    const cs = [...casillas(), ...casillas({ unidad: 'CJA' })];
    expect(ver(cs, deLasDos([...tramos(PLAN), ...tramos(HOY, 'CJA')]), { asentado: true }).sucursales).toEqual({ '01': 'a_medias', '02': 'a_medias' });
    expect(ver(cs, deLasDos([...tramos(PLAN), ...tramos(PLAN, 'CJA')])).desenlace.tipo).toBe('capturado');
  });
  it('49 · una sucursal que ya estaba como lo aprobado no abre la captura, y no la detiene', () => {
    const cs = [...casillas({ servidores: ['01'], hoy: PLAN }), ...casillas({ servidores: ['02'] })];
    expect(ver(cs, { '01': tramos(PLAN), '02': tramos(HOY) }).desenlace).toEqual({ tipo: 'nada' });
    expect(ver(cs, { '01': tramos(PLAN), '02': tramos(PLAN) }).desenlace).toMatchObject({ tipo: 'capturado', match: 'match' });
  });
  it('si sólo cambia el precio, se ve capturada cuando el precio llega', () => {
    const viejo: Record<string, Nivel> = { 0: ['3', '9', '4', '2.50'], 1: PLAN[1] };
    expect(ver(casillas({ hoy: viejo }), deLasDos(tramos(viejo))).desenlace).toEqual({ tipo: 'nada' });
    expect(ver(casillas({ hoy: viejo }), deLasDos(tramos(PLAN))).desenlace.tipo).toBe('capturado');
  });
  it('una sucursal que el espejo no trae queda sin ver y no cierra', () => {
    const r = ver(casillas(), { '01': tramos(PLAN) }, { asentado: true });
    expect(r.sucursales['02']).toBe('sin_ver');
    expect(r.desenlace.tipo).toBe('en_curso');
  });
});
