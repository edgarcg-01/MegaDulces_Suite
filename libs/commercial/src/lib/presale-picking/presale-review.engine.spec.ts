import type { PresalePickReport, PresalePickRestore } from '@megadulces/contracts';
import {
  RevisionInvalida,
  armarRenglonesRevision,
  buscarEnRenglones,
  codigosDeFicha,
  planearRevision,
  resolucion,
  validarSustitutos,
  type RenglonVivo,
} from './presale-review.engine';

/**
 * `[MCP.10]` La revisión en caja, sin base. Lo que se prueba es lo que cambia el dinero del pedido:
 * de dónde sale «lo pedido», qué se repone, qué se quita y qué NO se deja cobrar.
 */

// El caso de Padre Hidalgo: el mazapán se pidió 3 y el surtidor dejó 2; la salsa no hubo nada.
const VIVOS: RenglonVivo[] = [
  { line_id: 'a', product_id: 'p-a', product_name: 'PALETA PAYASO', quantity: 24, qty_unit: 'CJA', qty_factor: 24 },
  { line_id: 'b', product_id: 'p-b', product_name: 'MAZAPAN GIGANTE', quantity: 40, qty_unit: 'PAQ', qty_factor: 20 },
];
const RESTORE: PresalePickRestore = {
  product_id: 'p-c', quantity: 12, qty_unit: 'CJA', qty_factor: 12, qty_factor_source: 'kepler',
  discount_percent: 0, unit_price: 18.5, tax_rate: 0, source_warehouse_id: null, line_number: 3, notes: null,
};
const REPORTE: PresalePickReport = {
  adjusted: [{ product_name: 'MAZAPAN GIGANTE', unit: 'PAQ', ordered: 3, picked: 2, line_id: 'b' }],
  removed: [{ product_name: 'SALSA MAGA', unit: 'CJA', ordered: 1, picked: 0, line_id: 'c', restore: RESTORE }],
  total_before: 500,
  total_after: 380,
};

describe('armarRenglonesRevision', () => {
  it('lo pedido sale del reporte del surtido y lo surtido de lo que hoy dice el pedido', () => {
    const r = armarRenglonesRevision(VIVOS, REPORTE);
    expect(r.map((x) => [x.key, x.ordered, x.picked, x.unit])).toEqual([
      ['a', 1, 1, 'CJA'],
      ['b', 3, 2, 'PAQ'],
      ['borrado:0', 1, 0, 'CJA'],
    ]);
  });

  it('el renglón borrado vuelve con su copia y su factor; sin copia no se puede reponer', () => {
    const [, , conCopia] = armarRenglonesRevision(VIVOS, REPORTE);
    expect(conCopia).toMatchObject({ line_id: null, product_id: 'p-c', factor: 12, restorable: true });
    const viejo: PresalePickReport = { ...REPORTE, removed: [{ product_name: 'SALSA MAGA', unit: 'CJA', ordered: 1, picked: 0 }] };
    const [, , sinCopia] = armarRenglonesRevision(VIVOS, viejo);
    expect(sinCopia).toMatchObject({ product_id: null, restorable: false });
  });

  it('sin reporte (surtido completo) nada aparece como faltante', () => {
    const r = armarRenglonesRevision(VIVOS, null);
    expect(r.every((x) => x.ordered === x.picked)).toBe(true);
    expect(r).toHaveLength(2);
  });

  it('un reporte viejo sin line_id empata por nombre y unidad sólo si es único', () => {
    const viejo: PresalePickReport = { ...REPORTE, adjusted: [{ product_name: 'MAZAPAN GIGANTE', unit: 'PAQ', ordered: 3, picked: 2 }], removed: [] };
    expect(armarRenglonesRevision(VIVOS, viejo)[1].ordered).toBe(3);
    const ambiguo: PresalePickReport = { ...viejo, adjusted: [...viejo.adjusted, ...viejo.adjusted] };
    // CONTROL: con dos candidatos no se adivina; se queda con lo que dice el pedido.
    expect(armarRenglonesRevision(VIVOS, ambiguo)[1].ordered).toBe(2);
  });
});

describe('planearRevision', () => {
  const R = armarRenglonesRevision(VIVOS, REPORTE);
  // [MCP.42] Lo que manda la pantalla: lo contado, cómo se identificó, y lo cobrado/devuelto que salen de ahí.
  type Marca = { key: string; final: number; returned?: number; counted?: number; identified_by?: string };
  const conteo = (r: (typeof R)[number], n: number, por = 'codigo'): Marca => {
    const tope = r.restorable ? r.ordered : Math.min(r.ordered, r.picked);
    return { key: r.key, final: Math.min(n, tope), returned: Math.max(0, n - tope), counted: n, identified_by: n > 0 ? por : 'no_vino' };
  };
  const todoBien = (rs = R): Marca[] => rs.map((x) => conteo(x, x.picked));

  it('si todo está bien, el pedido no se toca', () => {
    const p = planearRevision(R, todoBien());
    expect(p.cambia).toBe(false);
    expect(p.poner).toEqual([]);
    expect(p.quitar).toEqual([]);
    expect(p.reponer).toEqual([]);
    expect(p.lines.map((l) => l.resolution)).toEqual(['bien', 'no_hubo', 'no_hubo']);
  });

  it('[MCP.42] la foto de la revisión guarda lo contado y cómo se identificó', () => {
    const m = todoBien();
    m[0] = conteo(R[0], 1, 'sku');
    const p = planearRevision(R, m);
    expect(p.lines.map((l) => [l.counted, l.identified_by])).toEqual([[1, 'sku'], [2, 'codigo'], [0, 'no_vino']]);
  });

  it('completar (contar lo que trajo el surtidor) sube el renglón a lo pedido, en unidad BASE', () => {
    const m = todoBien();
    m[1] = conteo(R[1], 3);
    const p = planearRevision(R, m);
    expect(p.poner).toEqual([{ line_id: 'b', quantity: 60 }]);
    expect(p.lines[1].resolution).toBe('completo');
  });

  it('el renglón borrado que se completa se REPONE con su copia', () => {
    const m = todoBien();
    m[2] = conteo(R[2], 1, 'busqueda');
    const p = planearRevision(R, m);
    expect(p.reponer).toEqual([{ restore: RESTORE, quantity: 12 }]);
    expect(p.lines[2].resolution).toBe('completo');
  });

  it('contar menos de lo que dio el surtidor lo recorta o lo quita', () => {
    const m = todoBien();
    m[0] = conteo(R[0], 0);
    expect(planearRevision(R, m).quitar).toEqual(['a']);
    const m2 = todoBien();
    m2[1] = conteo(R[1], 1);
    expect(planearRevision(R, m2).poner).toEqual([{ line_id: 'b', quantity: 20 }]);
  });

  it('lo que vino de más se devuelve y no se cobra', () => {
    const m = todoBien();
    m[0] = conteo(R[0], 3);
    const p = planearRevision(R, m);
    expect(p.cambia).toBe(false);
    expect(p.lines[0]).toMatchObject({ final: 1, returned: 2, resolution: 'devuelto', counted: 3 });
  });

  it('cero contado con un escaneo se registra como «no vino» (no hay pieza que escanear)', () => {
    const m = todoBien();
    m[1] = { ...conteo(R[1], 0), identified_by: 'codigo' };
    expect(planearRevision(R, m).lines[1]).toMatchObject({ counted: 0, identified_by: 'no_vino', final: 0 });
  });

  it('NEGATIVO [MCP.42]: sin lo contado no se cierra (una pantalla vieja recibe el porqué)', () => {
    const m = todoBien().map(({ counted: _c, identified_by: _i, ...x }) => x);
    expect(() => planearRevision(R, m)).toThrow(/Falta lo que contaste/);
  });

  it('NEGATIVO [MCP.42]: sin identificar el producto no se cierra', () => {
    const m = todoBien();
    m[0] = { ...conteo(R[0], 1), identified_by: undefined };
    expect(() => planearRevision(R, m)).toThrow(/escanéalo, escribe su SKU o búscalo/);
    m[0] = { ...conteo(R[0], 1), identified_by: 'boton_verde' };
    expect(() => planearRevision(R, m)).toThrow(/escanéalo, escribe su SKU o búscalo/);
  });

  it('NEGATIVO [MCP.42]: «no vino» con piezas contadas no se acepta', () => {
    const m = todoBien();
    m[0] = { ...conteo(R[0], 1), identified_by: 'no_vino' };
    expect(() => planearRevision(R, m)).toThrow(/contaste 1/);
  });

  it('⭐ NEGATIVO [MCP.42]: no se cobra lo pedido si se contó menos (el escaneo que cobraba lo que no llegó)', () => {
    // Se pidieron 3, el surtidor dejó 2 y la cajera contó 2: la pantalla vieja mandaba final = 3.
    const m = todoBien();
    m[1] = { ...conteo(R[1], 2), final: 3 };
    expect(() => planearRevision(R, m)).toThrow(/se cobra lo que contaste \(2 PAQ\), no 3/);
  });

  it('NEGATIVO [MCP.42]: lo devuelto tiene que ser lo que pasa de lo pedido', () => {
    const m = todoBien();
    m[0] = { ...conteo(R[0], 3), returned: 0 };
    expect(() => planearRevision(R, m)).toThrow(/se devuelven 2, no 0/);
  });

  it('NEGATIVO [MCP.42]: lo contado en cajas va entero', () => {
    const m = todoBien();
    m[1] = { ...conteo(R[1], 1.5) };
    expect(() => planearRevision(R, m)).toThrow(/va entera|va entero/);
  });

  it('NEGATIVO: no deja cobrar más de lo pedido', () => {
    const m = todoBien();
    m[0] = { ...conteo(R[0], 2), final: 2, returned: 0 };
    expect(() => planearRevision(R, m)).toThrow(/no se cobra más de lo pedido/);
  });

  it('NEGATIVO: un borrado sin copia no se puede reponer', () => {
    const viejo = armarRenglonesRevision(VIVOS, { ...REPORTE, removed: [{ product_name: 'SALSA MAGA', unit: 'CJA', ordered: 1, picked: 0 }] });
    const m = todoBien(viejo);
    m[2] = { key: viejo[2].key, final: 1, returned: 0, counted: 1, identified_by: 'busqueda' };
    expect(() => planearRevision(viejo, m)).toThrow(/avísale a la vendedora/);
    // Y contado bien (lo que llegó se devuelve: no se puede volver a poner), sí cierra.
    m[2] = conteo(viejo[2], 1, 'busqueda');
    expect(planearRevision(viejo, m).lines[2]).toMatchObject({ final: 0, returned: 1 });
  });

  it('NEGATIVO: falta un renglón, viene repetido, es ajeno o la cantidad es rara', () => {
    expect(() => planearRevision(R, todoBien().slice(1))).toThrow(RevisionInvalida);
    expect(() => planearRevision(R, [...todoBien(), todoBien()[0]])).toThrow(/repetido/);
    expect(() => planearRevision(R, [...todoBien(), { key: 'zzz', final: 1, counted: 1, identified_by: 'codigo' }])).toThrow(/no es de este pedido/);
    const fraccion = todoBien();
    fraccion[1] = { ...fraccion[1], final: 2.5 };
    expect(() => planearRevision(R, fraccion)).toThrow(/va entera/);
    const negativo = todoBien();
    negativo[1] = { ...negativo[1], final: -1 };
    expect(() => planearRevision(R, negativo)).toThrow(/inválida/);
  });

  it('NEGATIVO: el pedido no puede quedar vacío', () => {
    expect(() => planearRevision(R, R.map((x) => conteo(x, 0)))).toThrow(/quedaría vacío/);
  });
});

describe('[MCP.46] la caja se queda con lo de más y cambia faltantes por otro producto', () => {
  const R = armarRenglonesRevision(VIVOS, REPORTE);
  const c = (r: (typeof R)[number], n: number, extra: Record<string, unknown> = {}) => {
    const tope = r.restorable ? r.ordered : Math.min(r.ordered, r.picked);
    return { key: r.key, final: Math.min(n, tope), returned: Math.max(0, n - tope), counted: n, identified_by: n > 0 ? 'codigo' : 'no_vino', ...extra };
  };
  const base = () => R.map((x) => c(x, x.picked));

  it('⭐ «se queda con lo de más»: se cobra lo contado aunque pase de lo pedido, y el renglón sube con «mas»', () => {
    const m = base();
    m[0] = { ...c(R[0], 3), final: 3, returned: 0, keep_extra: true };
    const p = planearRevision(R, m);
    expect(p.lines[0]).toMatchObject({ final: 3, returned: 0, resolution: 'de_mas', counted: 3 });
    expect(p.poner).toEqual([{ line_id: 'a', quantity: 72, mas: true }]);
  });

  it('NEGATIVO: sin la bandera, cobrar de más sigue prohibido', () => {
    const m = base();
    m[0] = { ...c(R[0], 3), final: 3, returned: 0 };
    expect(() => planearRevision(R, m)).toThrow(/no se cobra más de lo pedido/);
  });

  it('NEGATIVO: con la bandera, lo cobrado tiene que ser TODO lo contado (no a medias)', () => {
    const m = base();
    m[0] = { ...c(R[0], 3), final: 2, returned: 0, keep_extra: true };
    expect(() => planearRevision(R, m)).toThrow(/se cobra lo que contaste/);
  });

  it('NEGATIVO: un renglón borrado no se puede quedar con lo de más', () => {
    const m = base();
    m[2] = { ...c(R[2], 2), final: 2, returned: 0, keep_extra: true };
    expect(() => planearRevision(R, m)).toThrow(/no se puede quedar con lo de más/);
  });

  const conFalta = () => { const m = base(); m[1] = c(R[1], 2); return planearRevision(R, m); }; // mazapán: 3 pedidos, 2 contados
  const sus = (extra: Record<string, unknown> = {}) => ({
    for_key: 'b', product_id: '11111111-1111-4111-8111-111111111111', quantity: 1, qty_unit: 'PAQ', qty_factor: 20, identified_by: 'sku', ...extra,
  });

  it('⭐ un faltante se cambia por otro producto: queda listo para agregarse con su unidad', () => {
    expect(validarSustitutos([sus()], conFalta(), R)).toEqual([
      { for_key: 'b', for_product_name: 'MAZAPAN GIGANTE', product_id: '11111111-1111-4111-8111-111111111111', quantity: 1, qty_unit: 'PAQ', qty_factor: 20 },
    ]);
    expect(validarSustitutos(undefined, conFalta(), R)).toEqual([]);
  });

  it('NEGATIVO: sólo en lugar de algo que quedó corto, identificado, contado y que no esté ya en el pedido', () => {
    const plan = conFalta();
    expect(() => validarSustitutos([sus({ for_key: 'a' })], plan, R)).toThrow(/no quedó corto/);
    expect(() => validarSustitutos([sus({ product_id: 'p-a' })], plan, R)).toThrow(/no es válido|ya está en el pedido/);
    expect(() => validarSustitutos([sus({ identified_by: 'no_vino' })], plan, R)).toThrow(/Escanea, escribe el SKU o busca/);
    expect(() => validarSustitutos([sus({ quantity: 0 })], plan, R)).toThrow(/Cuenta lo que pusiste/);
    expect(() => validarSustitutos([sus({ quantity: 1.5 })], plan, R)).toThrow(/va entero/);
    expect(() => validarSustitutos([sus(), sus()], plan, R)).toThrow(/dos veces/);
  });
});

describe('resolucion', () => {
  it('distingue bien, completo, no hubo y devuelto', () => {
    expect(resolucion(3, 3, 3, 0)).toBe('bien');
    expect(resolucion(3, 2, 3, 0)).toBe('completo');
    expect(resolucion(3, 2, 2, 0)).toBe('no_hubo');
    expect(resolucion(3, 3, 3, 1)).toBe('devuelto');
  });
});

describe('[MCP.10.3] los códigos para escanear, de la ficha de Kepler', () => {
  const ficha = {
    sku: '06001', nombre: 'MAZAPAN', u1: 'PZA', u2: 'PAQ', f2: 20, u3: 'CJA', f3: 400,
    base: ['006001', ' 7501000110 ', null], dos: ['06001', null, null], tres: ['17501000110'],
  };

  it('cada código con las piezas que trae: pieza 1, paquete 20, caja 400 y la etiqueta C+clave', () => {
    expect(codigosDeFicha(ficha)).toEqual([
      { code: '006001', factor: 1 }, { code: '7501000110', factor: 1 },
      { code: '06001', factor: 20 }, { code: '17501000110', factor: 400 }, { code: 'C06001', factor: 400 },
    ]);
  });

  it('NEGATIVO: sin quitar ceros (006001 de la pieza no es 06001 del paquete) y el factor sin capturar es null, no 1', () => {
    const sinFactor = codigosDeFicha({ ...ficha, f2: 0, f3: null });
    expect(sinFactor.find((c) => c.code === '06001')?.factor).toBeNull();
    expect(sinFactor.find((c) => c.code === 'C06001')?.factor).toBeNull();
    expect(sinFactor.find((c) => c.code === '006001')?.factor).toBe(1);
  });

  it('[MCP.10.3] buscar: sólo cuenta la forma más segura (un código exacto deja fuera los parecidos por nombre)', () => {
    const R = [
      { order_id: 'o1', product_name: 'MAZAPAN GIGANTE', sku: '06001', codes: codigosDeFicha(ficha) },
      { order_id: 'o2', product_name: 'MAZAPAN 06001 MINI', sku: '99999', codes: [] },
    ];
    expect(buscarEnRenglones('06001', R).map((h) => [h.r.order_id, h.match])).toEqual([['o1', 'codigo']]);
    expect(buscarEnRenglones('mazapán', R).map((h) => h.r.order_id)).toEqual(['o1', 'o2']);
    expect(buscarEnRenglones('mazapan mini', R).map((h) => h.r.order_id)).toEqual(['o2']);
    expect(buscarEnRenglones('  ', R)).toEqual([]);
    expect(buscarEnRenglones('chicle', R)).toEqual([]);
  });

  it('un código repetido en dos peldaños se queda con el más chico (como el checado)', () => {
    const repetido = codigosDeFicha({ ...ficha, dos: ['006001', null, null] });
    expect(repetido.filter((c) => c.code === '006001')).toEqual([{ code: '006001', factor: 1 }]);
  });
});
