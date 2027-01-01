import type { EstadoDePrecioEnServidor, TramoKepler } from '@megadulces/platform-core';
import { armarPlanDeVolumen, normalizarVolumen } from '@megadulces/platform-core';
import { cambiosPublicados, conElPlan, escalasDelPlan, publicado, type FilaDelCatalogo } from './precio-publicado';
import { seAplicaSinSegundaFirma, sePuedeProponer, validarPropuesta } from './estado-de-precio';

// `[CPK.1.7.3]` Producto sintético: pieza a costo 2.50 y precio 2.75, caja de 10 a costo 25.00. Los esperados salen de
// leer la vista `analytics.product_volume_tiers`, no de este código; el `.it.spec` compara contra la vista viva.
const t = (unidad: string, nivel: number, desde: string, markup: string, precio: string): TramoKepler => ({ unidad, nivel: String(nivel), desde, hasta: '999999', markup, precio });
const e = (servidor: string, tramos: TramoKepler[]): EstadoDePrecioEnServidor => ({
  servidor,
  ficha: {
    clave: 'X0001', descripcion: 'PRODUCTO DE PRUEBA', proveedor: '00010', unidades: ['PZA', 'CJA', null], factores: ['1', '10', '0'],
    costos: ['2.50', '25.00', '0'], markups: ['10.0000', '10.0000', '0'], precios: ['2.75', '27.50', '0'], iva: '0', ieps: '0',
  },
  lista: [{ proveedor: '00010', costo: '25.00', descuentos: ['0', '0', null], totales: ['2.50', '25.00', '0'] }],
  tramos,
});
const CATALOGO: FilaDelCatalogo = { normal: '2.75' };
const nivelCero = [t('PZA', 0, '3', '5', '2.63')];
const de = (tramos: TramoKepler[], cat: FilaDelCatalogo | null = CATALOGO, cedis: TramoKepler[] = tramos) =>
  Object.fromEntries([...publicado([e('00', cedis), e('01', tramos), e('02', tramos)], cat)].map(([u, r]) => [u, r.nivel ? `${r.nivel.min_qty} ${r.nivel.price}` : r.porQueNo]));

describe('qué publica la Suite [CPK.1.7.3]', () => {
  it('sólo el nivel 0, por unidad base y a 4 decimales', () => {
    expect(de(nivelCero)).toEqual({ PZA: '3 2.6300' });
    expect(de([t('CJA', 0, '2', '4', '26.00')])).toEqual({ CJA: '20 2.6000' });
    expect(de([t('PZA', 1, '3', '5', '2.63')])).toEqual({}); // una escala 1, 2, 3 no publica nada
  });
  it('dice por qué no: bajo costo, no más barato, desde una pieza, y fuera del catálogo', () => {
    expect(de([t('PZA', 0, '3', '-2', '2.45')])).toEqual({ PZA: 'queda bajo el costo' });
    expect(de([t('PZA', 0, '3', '10', '2.75')])).toEqual({ PZA: 'no es más barato que el precio normal' });
    expect(de([t('PZA', 0, '1', '5', '2.63')])).toEqual({ PZA: 'empieza en una sola unidad' });
    expect(de(nivelCero, null)).toEqual({ PZA: 'el producto no está en el catálogo de la Suite' });
    expect(de(nivelCero, { normal: null })).toEqual({ PZA: 'el producto no tiene precio normal en el catálogo' });
  });
  it('las unidades compiten: con más cantidad tiene que ser más barato', () => {
    expect(de([...nivelCero, t('CJA', 0, '1', '8', '27.00')])).toEqual({ PZA: '3 2.6300', CJA: 'otro nivel da igual o mejor precio con menos cantidad' });
    expect(de([...nivelCero, t('CJA', 0, '1', '2', '25.50')])).toEqual({ PZA: '3 2.6300', CJA: '10 2.5500' });
    expect(de([t('PZA', 0, '10', '5', '2.63'), t('CJA', 0, '1', '2', '25.50')])).toEqual({ PZA: 'otra unidad da mejor precio desde la misma cantidad', CJA: '10 2.5500' });
  });
  it('mandan las sucursales; el CEDIS sólo si ninguna tiene el nivel', () => {
    expect(de(nivelCero, CATALOGO, [t('PZA', 0, '3', '2', '2.55')])).toEqual({ PZA: '3 2.6300' });
    expect(de([], CATALOGO, [t('PZA', 0, '3', '2', '2.55')])).toEqual({ PZA: '3 2.5500' });
  });
});

describe('antes y después de un cambio [CPK.1.7.3]', () => {
  const con = (antes: TramoKepler[], unidad: string, niveles: object[]) => {
    const estados = [e('00', antes), e('01', antes)];
    const v = normalizarVolumen([{ unidad, niveles }]);
    expect(v.errores).toEqual([]);
    const planes = armarPlanDeVolumen(estados, v.propuesta);
    expect(planes.flatMap((p) => p.motivos)).toEqual([]);
    return { planes, cambios: cambiosPublicados(estados, conElPlan(estados, planes), CATALOGO, [unidad]) };
  };
  it('55 · una escala 1, 2 que pasa a 0, 1 empieza a publicar', () => {
    const antes = [{ ...t('PZA', 1, '3', '5', '2.63'), hasta: '5' }, t('PZA', 2, '6', '3', '2.58')];
    const { cambios, planes } = con(antes, 'PZA', [{ desde: '3', hasta: '5', markup: '5' }, { desde: '6', hasta: null, markup: '3' }]);
    expect(cambios).toEqual([{ unit: 'PZA', base_unit: 'PZA', before: null, after: { min_qty: 3, price: '2.6300' }, why_not_after: null }]);
    const estados = [e('00', antes), e('01', antes)];
    expect(conElPlan(estados, planes)[0].tramos.map((x) => `${x.nivel}: ${x.desde}`).sort()).toEqual(['0: 3', '1: 6']); // el 2 pasó a ser el 1: siguen siendo dos
    expect(escalasDelPlan(planes)).toEqual([{ unit: 'PZA', removed: 0, levels: [
      { from: '3', to: '5', markup: '5.0000', price: '2.63' }, { from: '6', to: '999999', markup: '3.0000', price: '2.58' }] }]);
  });
  it('un nivel bajo el costo deja de publicarse, y lo dice', () => {
    const { cambios } = con(nivelCero, 'PZA', [{ desde: '3', hasta: null, markup: '-2' }]);
    expect(cambios).toEqual([{ unit: 'PZA', base_unit: 'PZA', before: { min_qty: 3, price: '2.6300' }, after: null, why_not_after: 'queda bajo el costo' }]);
  });
  it('dice también la otra unidad que se deja de publicar por el cambio', () => {
    const { cambios } = con([...nivelCero, t('CJA', 0, '1', '2', '25.50')], 'PZA', [{ desde: '3', hasta: null, markup: '1' }]);
    expect(cambios.map((c) => [c.unit, c.before?.price ?? null, c.after?.price ?? null])).toEqual([['PZA', '2.6300', '2.5300'], ['CJA', '2.5500', null]]);
  });
});

describe('la captura de un precio por volumen [CPK.1.7.3]', () => {
  const nivel = (from: unknown, to: unknown, markup: unknown) => ({ from, to, markup });
  const captura = (tiers: unknown, extra: object = {}) =>
    validarPropuesta({ product_code: 'X0001', kind: 'volume', reason: 'mayoreo nuevo', tiers, ...extra } as never, { exigirMotivo: true });
  it('58 · otro orden y otros decimales guardan lo mismo', () => {
    const a = captura([{ unit: 'pza', levels: [nivel('6', null, '3'), nivel('3.00', '5', '5.0000')] }]);
    const b = captura([{ unit: 'PZA', levels: [nivel('3', '5.00', '5'), nivel('6', '999999', '3')] }]);
    expect(a.ok && b.ok && a.valor.guardada).toEqual(b.ok && b.valor.guardada);
    expect(a.ok && a.valor.guardada['tiers']).toEqual([{ unit: 'PZA', levels: [
      { from: '3', to: '5', markup: '5.0000', price: null }, { from: '6', to: null, markup: '3.0000', price: null }] }]);
  });
  it('⛔ frena lo mal formado sin tronar, y lo que no es de este tipo', () => {
    for (const malo of [undefined, null, 'x', [], [null], [{ unit: 'PZA' }], [{ unit: 'PZA', levels: [null] }], [{ unit: {}, levels: 3 }]]) expect(captura(malo).ok).toBe(false);
    const bueno = [{ unit: 'PZA', levels: [nivel('3', null, '5')] }];
    expect(captura(bueno, { cost: '3' })).toEqual({ ok: false, errores: ['«cost» no va en un cambio de tipo volume'] });
    expect(validarPropuesta({ product_code: 'X0001', kind: 'markup', reason: 'mayoreo', markups: ['5', null, null], tiers: bueno } as never, { exigirMotivo: true }))
      .toEqual({ ok: false, errores: ['«tiers» no va en un cambio de tipo markup'] });
  });
  it('⛔ D19: ni con documento se aplica sin segunda firma', () => {
    expect(seAplicaSinSegundaFirma({ kind: 'volume', evidencia: 'cpk/evidencia/x.pdf' })).toBe(false);
  });
  it('si ya está así, lo dice con sus palabras', () => {
    const estados = [e('00', nivelCero), e('01', nivelCero)];
    const planes = estados.map((x) => ({ servidor: x.servidor, casillas: [], motivos: [], avisos: [] }));
    expect(sePuedeProponer({ kind: 'volume', sucursal: null, estados, planes, faltantes: [], distintos: [], motivo: 'mayoreo', activo: null }).porQueNo)
      .toEqual(['los precios por volumen ya están así: no hay nada que cambiar']);
  });
});
