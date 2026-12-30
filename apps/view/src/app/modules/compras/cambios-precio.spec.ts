import type { ProductPriceServerPlanDto } from '@megadulces/contracts';
import {
  agruparPlan,
  armarPropuesta,
  avisosDelPlan,
  motivoDelCambio,
  resumenDelPlan,
  impuestosDelPrecio,
  motivoValido,
  normalizarDecimal,
  queCambia,
  rotuloDeCasilla,
  sucursalesTexto,
  unidadTexto,
  valorDeCasilla,
  type CapturaDeCambio,
} from './cambios-precio';

/**
 * `[CPK.1.4]` Lo que la pantalla dice en palabras. El valor esperado sale de las reglas de la hoja y del vocabulario
 * (ninguna columna de Kepler en pantalla, una sucursal se nombra, lo no leído es «—»), no del código que se prueba.
 */

const UNIDADES: [string, string, string] = ['PZA', 'PAQ', 'CJA'];

describe('[CPK.1.4] cada casilla de Kepler se dice en palabras', () => {
  it('ficha: costo, markup y precio por unidad; el proveedor de la ficha', () => {
    expect(rotuloDeCasilla({ table: 'kdii', row_key: '', field: 'c92' }, UNIDADES)).toBe('Precio · caja');
    expect(rotuloDeCasilla({ table: 'kdii', row_key: '', field: 'c87' }, UNIDADES)).toBe('Markup · pieza');
    expect(rotuloDeCasilla({ table: 'kdii', row_key: '', field: 'c78' }, UNIDADES)).toBe('Costo · paquete');
    expect(rotuloDeCasilla({ table: 'kdii', row_key: '', field: 'c8' }, UNIDADES)).toBe('Proveedor de la ficha');
  });

  it('lista del proveedor por su nombre del catálogo; sin nombre, la clave', () => {
    const nombres = { '00010': 'DULCES DEL NORTE' };
    expect(rotuloDeCasilla({ table: 'kdpv_prov_prod', row_key: '00010', field: 'c5' }, UNIDADES, nombres)).toBe('Lista de DULCES DEL NORTE (00010) · descuento 1');
    expect(rotuloDeCasilla({ table: 'kdpv_prov_prod', row_key: '00020', field: 'c10' }, UNIDADES, nombres)).toBe('Lista de Proveedor 00020 · total por caja');
  });

  it('tramos e historial de precios', () => {
    expect(rotuloDeCasilla({ table: 'kdpv_prod_util', row_key: 'CJA|2', field: 'c7' }, UNIDADES)).toBe('Tramo 2 · caja · precio');
    expect(rotuloDeCasilla({ table: 'kdpv_bitacora_precios', row_key: 'PZA', field: 'c7' }, UNIDADES)).toBe('Historial de precios · pieza · precio nuevo');
  });

  it('⛔ ningún rótulo deja ver la columna de Kepler', () => {
    const casillas = ['c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c77', 'c78', 'c79', 'c87', 'c88', 'c89', 'c90', 'c91', 'c92'];
    for (const table of ['kdii', 'kdpv_prov_prod', 'kdpv_prod_util', 'kdpv_bitacora_precios'] as const) {
      for (const field of casillas) {
        expect(rotuloDeCasilla({ table, row_key: table === 'kdpv_prod_util' ? 'PZA|1' : 'PZA', field }, UNIDADES)).not.toMatch(/\bc\d+\b|kdii|kdpv/);
      }
    }
  });

  it('el valor: pesos, porcentaje o texto; lo no leído es «—», nunca cero', () => {
    expect(valorDeCasilla({ table: 'kdii', row_key: '', field: 'c90' }, '2.8')).toBe('$2.80');
    expect(valorDeCasilla({ table: 'kdii', row_key: '', field: 'c87' }, '12.5')).toBe('12.5 %');
    expect(valorDeCasilla({ table: 'kdpv_bitacora_precios', row_key: 'PZA', field: 'c6' }, null)).toBe('—');
    expect(valorDeCasilla({ table: 'kdii', row_key: '', field: 'c8' }, '00010', { '00010': 'DULCES DEL NORTE' })).toBe('DULCES DEL NORTE (00010)');
  });
});

describe('[CPK.1.4] el plan se dice una vez por casilla', () => {
  const plan = (server: string, nuevo = '2.80'): ProductPriceServerPlanDto => ({
    server, blockers: [], notices: [],
    fields: [{ server, table: 'kdii', row_key: '', field: 'c90', old_value: '2.75', new_value: nuevo }],
  });

  it('igual en todas las sucursales → un renglón con las nueve', () => {
    const r = agruparPlan(['00', '01', '02'].map((s) => plan(s)), UNIDADES);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ rotulo: 'Precio · pieza', antes: '$2.75', despues: '$2.80', sucursales: ['00', '01', '02'] });
    expect(sucursalesTexto(r[0].sucursales, 3)).toBe('Las 3');
  });

  it('distinto en una sucursal → su propio renglón, con su nombre (nunca su número)', () => {
    const r = agruparPlan([plan('00'), plan('01'), plan('07', '2.90')], UNIDADES);
    expect(r).toHaveLength(2);
    const texto = sucursalesTexto(r[1].sucursales, 3);
    expect(texto).not.toMatch(/^\d+$/);
    expect(texto).not.toBe('07');
  });
});

describe('[CPK.1.4] el plan para decidir de un vistazo', () => {
  const campo = (server: string, table: ProductPriceServerPlanDto['fields'][number]['table'], field: string, old_value: string | null, new_value: string, row_key = '') =>
    ({ server, table, row_key, field, old_value, new_value });

  it('el historial dice el motivo que se está escribiendo, no un marcador; y va marcado para plegarse', () => {
    const servers: ProductPriceServerPlanDto[] = [{
      server: '00', blockers: [], notices: [],
      fields: [campo('00', 'kdii', 'c90', '10', '11'), campo('00', 'kdpv_bitacora_precios', 'c9', null, '(motivo por capturar)', 'PZA')],
    }];
    const r = agruparPlan(servers, UNIDADES, {}, '  Lista de enero ');
    expect(r.map((x) => x.historial)).toEqual([false, true]);
    expect(r[1].despues).toBe('Lista de enero');
    expect(agruparPlan(servers, UNIDADES, {}, '')[1].despues).toBe('—');
  });

  it('resumen: sólo la ficha, en su orden, con cuánto se mueve el dinero (el markup no lleva porcentaje de cambio)', () => {
    const servers: ProductPriceServerPlanDto[] = ['00', '01'].map((server) => ({
      server, blockers: [], notices: [],
      fields: [
        campo(server, 'kdii', 'c92', '100', '90'),
        campo(server, 'kdii', 'c87', '10', '12'),
        campo(server, 'kdii', 'c90', '10', '11'),
        campo(server, 'kdpv_prov_prod', 'c4', '5', '6', '00010'),
      ],
    }));
    const r = resumenDelPlan(servers, UNIDADES);
    expect(r.map((l) => l.rotulo)).toEqual(['Markup · pieza', 'Precio · pieza', 'Precio · caja']);
    expect(r[0].cambio).toBeNull();
    expect(r[1]).toMatchObject({ antes: '$10.00', despues: '$11.00', cambio: '+10 %' });
    expect(r[2].cambio).toBe('−10 %');
  });

  it('un aviso igual en todas se dice una vez; si es de algunas, con sus nombres (nunca su número)', () => {
    const conAviso = (server: string, n: string[]): ProductPriceServerPlanDto => ({ server, blockers: [], notices: n, fields: [] });
    expect(avisosDelPlan([conAviso('00', ['A']), conAviso('01', ['A'])])).toEqual(['En todas las sucursales: A']);
    const parcial = avisosDelPlan([conAviso('00', ['A']), conAviso('07', ['B']), conAviso('01', [])]);
    expect(parcial).toHaveLength(2);
    expect(parcial.join(' ')).not.toMatch(/\b0\d\b/);
  });
});

describe('[CPK.1.4] los errores con palabras de Compras', () => {
  it('un 403 con su porqué se respeta; sin porqué, se dice qué llave falta', () => {
    expect(motivoDelCambio({ status: 403, error: { message: 'Quien propone no aprueba su propio cambio.' } }, 'aprobar cambios de precio'))
      .toBe('Quien propone no aprueba su propio cambio.');
    expect(motivoDelCambio({ status: 403, error: { message: 'Forbidden resource' } }, 'aprobar cambios de precio'))
      .toBe('Tu usuario no tiene la llave para aprobar cambios de precio. Pídela a quien reparte los permisos.');
  });

  it('⛔ ningún error habla de la bodega, el inventario o la ubicación', () => {
    for (const status of [0, 403, 404, 500]) {
      expect(motivoDelCambio({ status, error: null }, 'proponer cambios de precio')).not.toMatch(/bodega|inventario|ubicaci|almac/i);
    }
  });
});

describe('[CPK.1.4] lo que se teclea', () => {
  const vacia = (o: Partial<CapturaDeCambio> = {}): CapturaDeCambio => ({
    product_code: 'X1', kind: 'price_sheet', supplier_code: '', cost: '', discounts: ['', '', ''],
    branch: '', reason: '', evidence_key: null, ...o,
  });

  it('Postel: acepta pesos y porcentajes con adornos; no adivina lo que no es número', () => {
    expect(normalizarDecimal('$1,250.50')).toBe('1250.50');
    expect(normalizarDecimal(' 12 % ')).toBe('12');
    expect(normalizarDecimal('doce')).toBeNull();
    expect(normalizarDecimal('1.2.3')).toBeNull();
    expect(normalizarDecimal('')).toBeNull();
  });

  it('markup y precios: viaja lo que se tocó; sin nada, no hay plan que pedir', () => {
    expect(armarPropuesta(vacia())).toBeNull();
    expect(armarPropuesta(vacia({ sheet: [{ unit: 'PZA', markup: '15' }] }))).toEqual({ product_code: 'X1', kind: 'price_sheet', reason: '', sheet: [{ unit: 'PZA', markup: '15' }] });
    expect(armarPropuesta(vacia({ kind: 'markup', sheet: [{ unit: 'PZA', markup: '15' }] }))).toBeNull(); // el tipo viejo ya no se propone
  });

  it('costo del proveedor: costo y proveedor obligatorios; descuento vacío es cero; la evidencia viaja', () => {
    const c = vacia({ kind: 'supplier_cost', supplier_code: '00010', cost: '$2.60', discounts: ['5', '', ''], evidence_key: 'cpk/evidencia/x.pdf' });
    expect(armarPropuesta(c)).toEqual({ product_code: 'X1', kind: 'supplier_cost', supplier_code: '00010', cost: '2.60', discounts: ['5', '0', '0'], reason: '', evidence_url: 'cpk/evidencia/x.pdf' });
    expect(armarPropuesta({ ...c, cost: '' })).toBeNull();
    expect(armarPropuesta({ ...c, supplier_code: '' })).toBeNull();
  });

  it('costo de una sucursal: sin sucursal no hay plan', () => {
    const c = vacia({ kind: 'branch_cost', supplier_code: '00010', cost: '2.60' });
    expect(armarPropuesta(c)).toBeNull();
    expect(armarPropuesta({ ...c, branch: '07' })).toMatchObject({ kind: 'branch_cost', branch: '07' });
  });

  it('el motivo: de 3 a 80 letras', () => {
    expect(motivoValido('ok')).toBe(false);
    expect(motivoValido('lista nueva')).toBe(true);
    expect(motivoValido('x'.repeat(81))).toBe(false);
  });
});

describe('[CPK.1.4] palabras del vocabulario', () => {
  it('impuestos del precio: «con impuestos» sólo si lleva IVA e IEPS', () => {
    expect(impuestosDelPrecio('-16', '-8')).toBe('con impuestos');
    expect(impuestosDelPrecio('-16', '0')).toBe('con IVA');
    expect(impuestosDelPrecio('16', '0')).toBe('sin impuestos');
    expect(impuestosDelPrecio(null, null)).toBe('sin impuestos');
  });

  it('unidades y sucursal por nombre', () => {
    expect(unidadTexto('CJA')).toBe('caja');
    expect(unidadTexto(null)).toBe('—');
    expect(queCambia('branch_cost', '07')).not.toContain('07');
    expect(queCambia('markup', null)).toBe('Markup');
  });
});

describe('[CPK.1.4] fechas', () => {
  it('hace cuánto, en palabras; sin fecha, «—»', async () => {
    const { haceCuanto, fechaMx } = await import('./cambios-precio');
    const ahora = Date.parse('2026-12-22T18:00:00Z');
    expect(haceCuanto('2026-12-22T17:55:00Z', ahora)).toBe('hace 5 min');
    expect(haceCuanto('2026-12-22T15:00:00Z', ahora)).toBe('hace 3 h');
    expect(haceCuanto('2026-12-20T18:00:00Z', ahora)).toBe('hace 2 días');
    expect(haceCuanto(null, ahora)).toBe('—');
    // 02:30 UTC del 23 es el 22 por la noche en México: la fecha es la de México
    expect(fechaMx('2026-12-23T02:30:00Z')).toMatch(/22/);
  });
});
