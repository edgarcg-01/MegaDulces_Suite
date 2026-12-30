import type { EstadoDePrecioEnServidor, PlanDePrecioEnServidor } from '@megadulces/platform-core';
import { huellaDeEstados, huellaDeFichaUnica, seAplicaSinSegundaFirma, validarPropuesta } from './estado-de-precio';
import { conElPlan, escalasDelPlan, normalDespues } from './precio-publicado';

// `[CPK.1.8.3]` La parte pura de la ficha única: qué se acepta, qué entra a la huella y qué se publica después.

const dto = (extra: Record<string, unknown> = {}) => ({ product_code: 'X1', kind: 'price_sheet' as const, sheet: [{ unit: 'PZA', markup: '17' }], reason: 'baja de markup', ...extra });
const errores = (x: Record<string, unknown>) => { const v = validarPropuesta(x as never, { exigirMotivo: true }); return v.ok ? '' : v.errores.join(' · '); };
const estado = (markup = '20.0000'): EstadoDePrecioEnServidor => ({
  servidor: '01',
  ficha: { clave: 'X1', descripcion: '', proveedor: '00010', unidades: ['PZA', null, null], factores: ['1', null, null], costos: ['40', null, null], markups: [markup, null, null], precios: ['48.00', null, null], iva: '0', ieps: '0' },
  lista: [], tramos: [{ unidad: 'PZA', nivel: '0', desde: '3', hasta: '999999', markup: '15', precio: '46.00' }],
});

describe('la ficha única en la API [CPK.1.8.3]', () => {
  it('acepta sólo sus campos, y los demás tipos no aceptan los suyos', () => {
    expect(errores(dto())).toBe('');
    expect(errores(dto({ markups: ['17', null, null] }))).toMatch(/«markups» no va/);
    expect(errores(dto({ tiers: [] }))).toMatch(/«tiers» no va/);
    expect(errores(dto({ branch: '03' }))).toMatch(/«branch» no va/);
    expect(errores(dto({ sheet: undefined }))).toMatch(/falta la unidad/);
    expect(errores(dto({ sheet: [null, { unit: 'PZA', levels: [null] }] }))).not.toBe('');
    expect(errores(dto({ kind: 'markup', sheet: undefined, markups: ['17', null, null], fingerprint: 'x' }))).toMatch(/«fingerprint» no va/);
    expect(errores(dto({ reason: '' }))).toMatch(/motivo es obligatorio/);
  });

  it('nunca se aplica sin segunda firma, ni con documento', () => {
    expect(seAplicaSinSegundaFirma({ kind: 'price_sheet', evidencia: 'https://ejemplo.invalid/a.pdf' })).toBe(false);
  });

  it('la huella cambia con Kepler, con la regla y con su tope, y no con los ceros', () => {
    const R = { modo: '50_arriba' as const, topePct: '2.000' };
    const base = huellaDeFichaUnica([estado()], R);
    expect(huellaDeFichaUnica([estado('20')], { ...R, topePct: '2' })).toBe(base);
    for (const otra of [huellaDeFichaUnica([estado('21')], R), huellaDeFichaUnica([estado()], null), huellaDeFichaUnica([estado()], { ...R, topePct: '3' }), huellaDeEstados([estado()])])
      expect(otra).not.toBe(base);
  });

  it('el «después» mueve la ficha y el precio normal; una escala que sólo cambia de paso no se teclea', () => {
    const c = (tabla: 'kdii' | 'kdpv_prod_util', renglon: string, campo: string, nuevo: string) => ({ servidor: '01', tabla, renglon, campo, anterior: null, nuevo });
    const plan: PlanDePrecioEnServidor[] = [{ servidor: '01', motivos: [], avisos: [], casillas: [c('kdii', '', 'c87', '17.5000'), c('kdii', '', 'c90', '47.00'), c('kdpv_prod_util', 'PZA|0', 'c7', '45.00')] }];
    const antes = [estado()], despues = conElPlan(antes, plan);
    expect([despues[0].ficha.precios[0], despues[0].ficha.markups[0], despues[0].tramos[0].precio]).toEqual(['47.00', '17.5000', '45.00']);
    expect(antes[0].ficha.precios[0]).toBe('48.00');
    expect(normalDespues(antes, despues, { normal: '48' })).toEqual({ normal: '47' });
    expect(normalDespues(antes, antes, { normal: '48.10' })).toEqual({ normal: '48.10' });
    expect(normalDespues(antes, despues, null)).toBeNull();
    expect(escalasDelPlan(plan)).toEqual([]);
  });
});
