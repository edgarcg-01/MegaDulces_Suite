import type { CruceDeCarga, DiferenciaDeCarga, LecturaEnCarga, ProductoEnCarga, ResultadoDeCarga } from '@megadulces/contracts';
import { pasoDeIguales } from '../../shared/cuantas-iguales.component';
import {
  type OpLeer, cantidad, contado, contadoContra, cuantoDifiere, embarques, enSuEmbarque, equivale, leerCantidad, leerGuardado, porCuantas,
  porResolver, restar, resumen, sumar, totalDe,
} from './conteo-de-carga';

const lectura = (x: Partial<LecturaEnCarga> = {}): LecturaEnCarga => ({
  client_uuid: 'u1', barcode: '750', sku: 'A1', name: 'Paleta', qty: 1, unit: 'CJA', line_qty: 22, line_unit: 'PAQ',
  by_hand: false, repeated: false, ...x,
});
const op: OpLeer = { tipo: 'leer', uuid: 'u1', ids: ['s1'], de: 'Morelia Abastos', intentos: 0, barcode: '750', qty: 1 };

describe('[PQ.190] el conteo de la carga', () => {
  it('suma por unidad leída y por la del renglón, y sube lo último a la primera fila', () => {
    let ps: ProductoEnCarga[] = [];
    ps = sumar(ps, lectura(), 't1');
    ps = sumar(ps, lectura({ sku: 'B2', name: 'Chicle', unit: 'PAQ', line_qty: 1 }), 't2');
    ps = sumar(ps, lectura({ qty: 2, line_qty: 44 }), 't3');
    ps = sumar(ps, lectura({ unit: 'PAQ', qty: 2, line_qty: 2 }), 't4');
    expect(ps.map((p) => p.sku)).toEqual(['A1', 'B2']);
    expect(ps[0]).toEqual({
      sku: 'A1', name: 'Paleta', line_qty: 68, line_unit: 'PAQ', last_at: 't4',
      by_unit: [{ unit: 'CJA', qty: 3 }, { unit: 'PAQ', qty: 2 }],
    });
  });

  it('restar es lo contrario de sumar, y el producto en cero sale de la lista', () => {
    const uno = sumar([], lectura(), 't1');
    const dos = sumar(uno, lectura({ unit: 'PAQ', qty: 2, line_qty: 2 }), 't2');
    expect(restar(dos, lectura())).toEqual([{ ...dos[0], by_unit: [{ unit: 'PAQ', qty: 2 }], line_qty: 2 }]);
    expect(restar(uno, lectura())).toEqual([]);
  });

  it('con decimales no deja residuo', () => {
    const kg = lectura({ unit: 'KG', line_unit: 'KG', qty: 0.1, line_qty: 0.1 });
    let ps = sumar(sumar(sumar([], kg, 't'), kg, 't'), kg, 't');
    expect(ps[0].line_qty).toBe(0.3);
    ps = restar(restar(restar(ps, kg), kg), kg);
    expect(ps).toEqual([]);
  });

  it('dice la cantidad con su unidad, y la equivalencia sólo si es otra cosa', () => {
    expect(cantidad(1, 'CJA')).toBe('1 caja');
    expect(cantidad(3, 'BTO')).toBe('3 bultos');
    expect(cantidad(4, null)).toBe('4');
    expect(equivale(lectura())).toBe('22 paquetes');
    expect(equivale(lectura({ unit: 'PAQ', line_qty: 1 }))).toBeNull();
    // La misma unidad con otro factor SÍ se dice: «1 caja = 2 cajas» es un dato que alguien tiene que ver.
    expect(equivale(lectura({ line_unit: 'CJA', line_qty: 2 }))).toBe('2 cajas');
  });

  it('el renglón del producto: lo leído, y el total sólo si agrega algo', () => {
    const [p] = sumar(sumar([], lectura(), 't'), lectura({ unit: 'PAQ', qty: 2, line_qty: 2 }), 't');
    expect(contado(p)).toBe('1 caja y 2 paquetes');
    expect(totalDe(p)).toBe('24 paquetes');
    const [q] = sumar([], lectura({ unit: 'PAQ', qty: 2, line_qty: 2 }), 't');
    expect(totalDe(q)).toBeNull();
  });
});

describe('[PQ.190] por qué una lectura no sumó', () => {
  const de = (error: unknown, status = 409) => porResolver(op, { status, error });

  it('cada código del servidor tiene su frase, y ninguna nombra la sucursal por número', () => {
    const desconocido = de({ error: 'codigo_desconocido', message: 'El código no está en la ficha de la 08' }, 404);
    expect(desconocido.razon).toBe('desconocido');
    expect(desconocido.texto).not.toMatch(/08/);
    expect(de({ error: 'codigo_ambiguo' }).razon).toBe('ambiguo');
    expect(de({ error: 'carga_cerrada' }).razon).toBe('cerrada');
  });

  it('a mano: pide la cantidad en la unidad que dijo el servidor, y sin unidad no la pide', () => {
    expect(de({ error: 'contar_a_mano', name: 'Cacahuate', unidad_del_renglon: 'KG' })).toMatchObject({ razon: 'a_mano', unit: 'KG', name: 'Cacahuate' });
    expect(de({ error: 'contar_a_mano', name: 'Cacahuate', unidad_del_renglon: null })).toMatchObject({ razon: 'otra', unit: null });
  });

  it('lo demás dice qué pasó, nunca «Error»', () => {
    expect(de(null, 500).texto).toContain('500');
  });
});

describe('[PQ.190] lo guardado en el equipo', () => {
  it('lo dañado o ajeno se ignora sin tronar', () => {
    const vacio = { carga: null, cola: [], porResolver: [] };
    for (const t of [null, '', '{', 'null', '[]', '{"cola":3,"carga":{}}']) expect(leerGuardado(t)).toEqual(vacio);
    expect(leerGuardado(JSON.stringify({ cola: [op, { uuid: 'x' }, null] })).cola).toEqual([op]);
  });

  it('ida y vuelta', () => {
    const g = {
      carga: { session_ids: ['s1'], warehouse: '07', origin: '08', origin_name: 'Morelia Abastos' },
      cola: [op], porResolver: [porResolver(op, { status: 409, error: { error: 'codigo_ambiguo' } })],
    };
    expect(leerGuardado(JSON.stringify(g))).toEqual(g);
  });
});

describe('[PQ.190] como suma el servidor', () => {
  it('los miles llevan coma', () => {
    expect([cantidad(1080, 'PZA'), cantidad(1250.5, 'KG'), cantidad(1, 'CJA'), cantidad(10_800, null)]).toEqual(['1,080 piezas', '1,250.5 kg', '1 caja', '10,800']);
  });

  it('el mismo producto en dos unidades del vale son dos renglones, y deshacer toca sólo el suyo', () => {
    const suelta = lectura({ unit: 'PZA', line_qty: 1, line_unit: 'PZA' });
    const ps = sumar(sumar([], lectura(), 't1'), suelta, 't2');
    expect(ps.map((p) => [p.line_unit, p.line_qty])).toEqual([['PZA', 1], ['PAQ', 22]]);
    expect(restar(ps, suelta).map((p) => p.line_unit)).toEqual(['PAQ']);
  });

  it('«eran 20»: la misma lectura con su equivalente; sin lectura no se inventa', () => {
    expect(porCuantas(lectura({ qty: 2, line_qty: 44 }), 20)).toMatchObject({ qty: 20, line_qty: 440, unit: 'CJA' });
    expect(porCuantas(null, 20)).toBeNull();
  });
});

describe('[PQ.190] lo que dicen las diferencias', () => {
  const dif = (x: Partial<DiferenciaDeCarga>): DiferenciaDeCarga => ({
    sku: 'A1', name: 'Paleta', kind: 'faltante', unit: 'PAQ', expected: 110, counted: 44, pack: { unit: 'CJA', factor: 22 }, factor_mismatch: false, shipments: ['0001870'], ...x,
  });

  it('en cajas si salen enteras; si no, en la unidad en que se cuenta', () => {
    const d = dif({});
    expect([cuantoDifiere(d), contadoContra(d)]).toEqual(['3 cajas', 'Contaste 2 cajas, venían 5 cajas']);
    const suelto = dif({ counted: 45, pack: null });
    expect([cuantoDifiere(suelto), contadoContra(suelto)]).toEqual(['65 paquetes', 'Contaste 45 paquetes, venían 110 paquetes']);
  });

  it('sin nada contado, con una sola y con lo que nadie mandó', () => {
    expect(contadoContra(dif({ counted: 0 }))).toBe('No contaste, venían 5 cajas');
    expect(contadoContra(dif({ counted: 0, expected: 22 }))).toBe('No contaste, venía 1 caja');
    const sobra = dif({ kind: 'sobrante', expected: 22, counted: 44 });
    expect([cuantoDifiere(sobra), contadoContra(sobra)]).toEqual(['1 caja', 'Contaste 2 cajas, venía 1 caja']);
    const ajeno = dif({ kind: 'sobrante', expected: 0, counted: 20, pack: null, shipments: [] });
    expect([cuantoDifiere(ajeno), contadoContra(ajeno)]).toEqual(['20 paquetes', 'No venía en ningún embarque']);
  });

  it('los embarques, como en el papel', () => {
    expect([embarques([]), embarques(['1']), embarques(['1', '2']), embarques(['1', '2', '3'])]).toEqual(['', 'Embarque 1', 'Embarques 1 y 2', 'Embarques 1, 2 y 3']);
    expect(embarques(['1', '2', '3', '4', '5'])).toBe('5 embarques');
  });

  it('repartido distinto: a uno le sobra y al otro le falta', () => {
    const c: CruceDeCarga = { sku: 'A1', name: 'Paleta', unit: 'PZA', shipments: [{ shipment: '1', expected: 20, counted: 27 }, { shipment: '2', expected: 16, counted: 9 }, { shipment: '3', expected: 2, counted: 1 }] };
    expect(c.shipments.map((e) => enSuEmbarque(c, e))).toEqual(['7 piezas de más', 'faltan 7 piezas', 'falta 1 pieza']);
  });

  it('⭐ un producto repartido distinto no se cuenta como que cuadra, ni dos veces si además difiere', () => {
    const cruce = (sku: string): CruceDeCarga => ({ sku, name: null, unit: 'PAQ', shipments: [] });
    const r = (x: Partial<ResultadoDeCarga>): ResultadoDeCarga => ({ revision: 'r', matched: 10, differences: [], crossed: [], arrived: [], not_arrived: [], ...x });
    expect(resumen(r({}))).toEqual({ porRevisar: 0, cuadran: 10 });
    expect(resumen(r({ crossed: [cruce('B2')] }))).toEqual({ porRevisar: 1, cuadran: 9 });
    expect(resumen(r({ differences: [dif({})], crossed: [cruce('A1'), cruce('B2')] }))).toEqual({ porRevisar: 2, cuadran: 9 });
  });
});

describe('[PQ.190] cantidades escritas a mano', () => {
  it('se lee como se escribe en México, y un código del lector no es una cantidad', () => {
    const casos: Array<[string, number | null]> = [
      ['12', 12], ['12.5', 12.5], ['12,5', 12.5], ['1,250', 1250], ['1,250.5', 1250.5], [' 3 ', 3], ['.5', 0.5], ['5.', 5],
      ['0', null], ['', null], ['-3', null], ['doce', null], ['12.5.1', null], ['7501234567890', null], ['1234567', null],
      ['9999', 9999], ['9,999', 9999], ['10000', null], ['10,000', null], ['0750', null], ['012', null], ['0.5', 0.5],
    ];
    for (const [v, n] of casos) expect([v, leerCantidad(v)]).toEqual([v, n]);
  });

  it('+5 y +10 desde el 1 inicial dan 5 y 10; nunca menos de 1 ni más del tope', () => {
    expect(pasoDeIguales(1, 10)).toBe(10);
    expect(pasoDeIguales(10, 10)).toBe(20);
    expect(pasoDeIguales(1, 1)).toBe(2);
    expect(pasoDeIguales(1, -1)).toBe(1);
    expect(pasoDeIguales(998, 10)).toBe(999);
    expect(pasoDeIguales(9_998, 10, 9_999)).toBe(9_999);
  });
});
