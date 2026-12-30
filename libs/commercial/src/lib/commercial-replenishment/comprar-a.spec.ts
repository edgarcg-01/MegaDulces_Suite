// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver requisicion-oc.spec.ts).
import {
  costoDelProveedor, costoEnCaja, costoPorCaja, documentoPareceConIva, EntradaDeProducto, mismoDueno, postores, proponerProveedor,
} from './comprar-a';

/**
 * `[PQ.203]` Los escenarios de la ficha (§23.6) que se deciden sin base. Claves, nombres y costos son de ejemplo;
 * los valores esperados se sacaron a mano.
 */
const HOY = '2026-12-24';
let n = 0;
const entrada = (x: Partial<EntradaDeProducto> = {}): EntradaDeProducto => ({
  product_id: 'P1', sucursal: '01', folio: String(++n).padStart(7, '0'), fecha: '2026-12-10', supplier_code: 'PROV1',
  supplier_name: 'PROVEEDOR UNO', nombre_hoy: 'PROVEEDOR UNO', cantidad: 10, costo_base: 100, ...x,
});
const linea = (x: Partial<EntradaDeProducto> = {}) =>
  entrada({ supplier_code: 'LINEA', supplier_name: 'LA LINEA', nombre_hoy: 'LA LINEA', ...x });

describe('[PQ.203] a quién se propone (D59)', () => {
  it('2 · la línea, si entregó en 180 días, aunque otro haya entregado después', () => {
    const p = proponerProveedor('LINEA', [entrada({ fecha: '2026-12-20' }), linea({ fecha: '2026-08-01' })], HOY);
    expect(p).toMatchObject({ supplier_code: 'LINEA', porque: 'linea' });
  });

  it('el día 180 cuenta y el 181 ya no', () => {
    const otro = entrada({ fecha: '2026-12-20' });
    expect(proponerProveedor('LINEA', [otro, linea({ fecha: '2026-06-27' })], HOY).supplier_code).toBe('LINEA');
    expect(proponerProveedor('LINEA', [otro, linea({ fecha: '2026-06-26' })], HOY).supplier_code).toBe('PROV1');
  });

  it('3 · si la línea no entrega, el último que entregó', () => {
    const p = proponerProveedor('LINEA', [
      entrada({ supplier_code: 'PROV2', supplier_name: 'DOS', nombre_hoy: 'DOS', fecha: '2026-11-01' }),
      entrada({ fecha: '2026-12-01' }),
    ], HOY);
    expect(p).toMatchObject({ supplier_code: 'PROV1', porque: 'ultimo_que_entrego' });
  });

  it('8 · sin entradas no propone', () => {
    expect(proponerProveedor('LINEA', [], HOY)).toEqual({ supplier_code: null, porque: 'sin_entradas', entrada: null });
  });

  it('no depende del orden en que llegan las entradas', () => {
    // el mismo día gana la de más cantidad, aunque su folio sea menor
    const e = [entrada({ folio: '0000009', fecha: '2026-12-01', cantidad: 5 }), entrada({ folio: '0000001', supplier_code: 'PROV2', supplier_name: 'DOS', nombre_hoy: 'DOS', fecha: '2026-12-01', cantidad: 9 })];
    expect(proponerProveedor('LINEA', e, HOY).supplier_code).toBe('PROV2');
    expect(proponerProveedor('LINEA', [...e].reverse(), HOY).supplier_code).toBe('PROV2');
  });
});

describe('[PQ.203] la clave cambió de dueño (D66)', () => {
  it('18 · no propone ni se salta al siguiente: muestra la entrada', () => {
    const reciclada = entrada({ nombre_hoy: 'OTRA EMPRESA', fecha: '2026-12-20' });
    const p = proponerProveedor('LINEA', [reciclada, entrada({ supplier_code: 'PROV2', fecha: '2026-11-01' })], HOY);
    expect(p).toEqual({ supplier_code: null, porque: 'clave_cambio_de_dueno', entrada: reciclada });
  });

  it('tampoco da costo', () => {
    expect(costoDelProveedor('P1', 'PROV1', [entrada({ nombre_hoy: 'OTRA EMPRESA' })]))
      .toMatchObject({ estado: 'por_revisar', motivo: 'clave_cambio_de_dueno' });
  });

  it('si la más reciente (sin costo) ya es de otro dueño, no usa el costo de la anterior', () => {
    expect(costoDelProveedor('P1', 'PROV1', [entrada({ fecha: '2026-12-20', costo_base: 0, supplier_name: 'OTRA', nombre_hoy: 'PROVEEDOR UNO' }), entrada({ fecha: '2026-11-01' })]))
      .toMatchObject({ estado: 'por_revisar', motivo: 'clave_cambio_de_dueno' });
  });

  it('acentos, puntos y espacios no son otro dueño; faltar un nombre o estar inhabilitado, sí frena', () => {
    expect(mismoDueno({ supplier_name: 'Plásticos S.A. de C.V.', nombre_hoy: ' PLASTICOS SA DE CV ' })).toBe(true);
    expect(mismoDueno({ supplier_name: 'UNO', nombre_hoy: null })).toBe(false);
    expect(mismoDueno({ supplier_name: null, nombre_hoy: null })).toBe(false);
    expect(mismoDueno({ supplier_name: 'UNO (NO USAR)', nombre_hoy: 'UNO (NO USAR)' })).toBe(false);
  });
});

describe('[PQ.203] con qué costo (D61)', () => {
  it('el de la última entrada del elegido, y dice si otra lo confirma', () => {
    const c = costoDelProveedor('P1', 'PROV1', [entrada({ fecha: '2026-11-20', costo_base: 95 }), entrada({ costo_base: 100 })]);
    expect(c).toMatchObject({ estado: 'ok', costo_base: 100, comprobado: false });
    const d = costoDelProveedor('P1', 'PROV1', [entrada({ fecha: '2026-11-20', costo_base: 100 }), entrada({ costo_base: 100 })]);
    expect(d).toMatchObject({ estado: 'ok', costo_base: 100, comprobado: true });
  });

  it('15 · nunca toma el costo de otro proveedor', () => {
    expect(costoDelProveedor('P1', 'PROV2', [entrada()])).toEqual({ estado: 'por_revisar', motivo: 'sin_entradas', entrada: null });
  });

  it('19 · salta la entrada con costo cero; si todas son cero, por revisar', () => {
    const cero = entrada({ fecha: '2026-12-20', costo_base: 0 });
    expect(costoDelProveedor('P1', 'PROV1', [cero, entrada({ fecha: '2026-12-01', costo_base: 88 })]))
      .toMatchObject({ estado: 'ok', costo_base: 88 });
    expect(costoDelProveedor('P1', 'PROV1', [cero])).toMatchObject({ estado: 'por_revisar', motivo: 'sin_costo' });
  });

  /** Un documento de cuatro productos; los `arriba` primeros vienen 16 % arriba de una entrada de otra sucursal. */
  const documento = (arriba: number): EntradaDeProducto[] => ['P1', 'P2', 'P3', 'P4'].flatMap((product_id, i) => [
    entrada({ product_id, sucursal: '02', folio: 'TESTIGO', fecha: '2026-12-01', costo_base: 100 }),
    entrada({ product_id, sucursal: '01', folio: 'DOC', fecha: '2026-12-09', costo_base: i < arriba ? 116 : 100 }),
  ]);

  it('5 · casi todo el documento 16 % arriba: por revisar', () => {
    const d = documento(3);
    expect(costoDelProveedor('P1', 'PROV1', d)).toMatchObject({ estado: 'por_revisar', motivo: 'parece_con_impuestos' });
    // el cuarto renglón sí coincide con otra entrada: ése está comprobado
    expect(costoDelProveedor('P4', 'PROV1', d)).toMatchObject({ estado: 'ok', costo_base: 100, comprobado: true });
  });

  it('5 · el renglón que no tiene con qué compararse también frena, por el documento en que viene', () => {
    const d = [...documento(3), entrada({ product_id: 'P5', sucursal: '01', folio: 'DOC', fecha: '2026-12-09', costo_base: 50 })];
    expect(costoDelProveedor('P5', 'PROV1', d)).toMatchObject({ estado: 'por_revisar', motivo: 'parece_con_impuestos' });
  });

  it('5 · los renglones sin con qué compararse no cuentan como limpios', () => {
    const sueltos = ['P5', 'P6', 'P7', 'P8', 'P9'].map((product_id) => entrada({ product_id, sucursal: '01', folio: 'DOC', fecha: '2026-12-09', costo_base: 50 }));
    const d = [...documento(3), ...sueltos];
    expect(documentoPareceConIva(sueltos[0], d)).toBe(true);
  });

  it('5 · control: el mismo documento sin el 16 % pasa', () => {
    const d = documento(0);
    expect(documentoPareceConIva(d[1], d)).toBe(false);
    expect(costoDelProveedor('P1', 'PROV1', d)).toMatchObject({ estado: 'ok', comprobado: true });
  });

  it('un renglón 16 % arriba en un documento limpio frena ese producto y no a los demás', () => {
    const d = [...documento(1), entrada({ product_id: 'P5', sucursal: '01', folio: 'DOC', fecha: '2026-12-09', costo_base: 50 })];
    expect(costoDelProveedor('P1', 'PROV1', d)).toMatchObject({ estado: 'por_revisar' });
    expect(costoDelProveedor('P5', 'PROV1', d)).toMatchObject({ estado: 'ok', comprobado: false });
  });

  it('20 · subió 16 % y se repite en varias entradas: es el precio nuevo', () => {
    const subio = [
      entrada({ sucursal: '02', fecha: '2026-11-25', costo_base: 100 }),
      entrada({ sucursal: '03', fecha: '2026-12-05', costo_base: 116 }),
      entrada({ sucursal: '04', fecha: '2026-12-08', costo_base: 116 }),
      entrada({ sucursal: '01', fecha: '2026-12-15', costo_base: 116 }),
    ];
    expect(costoDelProveedor('P1', 'PROV1', subio)).toMatchObject({ estado: 'ok', costo_base: 116, comprobado: true });
    // con una sola repetición todavía no se sabe
    expect(costoDelProveedor('P1', 'PROV1', subio.filter((e) => e.sucursal !== '04'))).toMatchObject({ estado: 'por_revisar' });
  });

  it('el 16 % contra una entrada de hace más de 45 días no dice nada', () => {
    expect(costoDelProveedor('P1', 'PROV1', [entrada({ fecha: '2026-10-01', costo_base: 100 }), entrada({ fecha: '2026-12-01', costo_base: 116 })]))
      .toMatchObject({ estado: 'ok', costo_base: 116, comprobado: false });
  });
});

describe('[PQ.203] el costo en otra unidad', () => {
  const con = (costo: number, ...otras: Partial<EntradaDeProducto>[]) =>
    costoDelProveedor('P1', 'PROV1', [entrada({ costo_base: costo }), ...otras.map((o) => entrada({ fecha: '2026-03-01', ...o }))]);
  const revisar = { estado: 'por_revisar', motivo: 'parece_otra_unidad' };

  it('la caja capturada como pieza, y al revés: por revisar', () => {
    expect(con(270, { costo_base: 20 })).toMatchObject(revisar);
    expect(con(9, { costo_base: 211 })).toMatchObject(revisar);
  });

  it('lo compara también contra otros proveedores', () => {
    expect(con(270, { costo_base: 20, supplier_code: 'PROV2' })).toMatchObject(revisar);
  });

  it('justo 3 veces frena; menos es un precio distinto', () => {
    expect(con(300, { costo_base: 100 })).toMatchObject(revisar);
    expect(con(299, { costo_base: 100 })).toMatchObject({ estado: 'ok', costo_base: 299 });
  });

  it('basta una entrada parecida para darlo por bueno', () => {
    expect(con(23, { costo_base: 110 }, { costo_base: 22 })).toMatchObject({ estado: 'ok', costo_base: 23 });
  });

  it('sin otra entrada, con la otra en cero o de otro producto, no se puede saber', () => {
    expect(con(270)).toMatchObject({ estado: 'ok', comprobado: false });
    expect(con(270, { costo_base: 0 })).toMatchObject({ estado: 'ok' });
    expect(con(270, { costo_base: 20, product_id: 'P2' })).toMatchObject({ estado: 'ok' });
  });
});

describe('[PQ.203] el costo en cajas, contra el de la mesa', () => {
  const uno = () => costoDelProveedor('P1', 'PROV1', [entrada({ costo_base: 211 })]);
  const dos = () => costoDelProveedor('P1', 'PROV1', [entrada({ costo_base: 211 }), entrada({ fecha: '2026-12-01', costo_base: 211 })]);

  it('una sola entrada, capturada por caja: a 3 veces o más del costo de la mesa, por revisar', () => {
    expect(costoEnCaja(uno(), 24, 216)).toMatchObject({ estado: 'por_revisar', motivo: 'parece_otra_unidad' });
    expect(costoEnCaja(uno(), 1, 633)).toMatchObject({ estado: 'por_revisar', motivo: 'parece_otra_unidad' });
    expect(costoEnCaja(uno(), 1, 632)).toMatchObject({ estado: 'ok', costo_caja: 211 });
  });

  it('si otra entrada lo confirma, manda la entrada y no la mesa', () => {
    expect(costoEnCaja(dos(), 24, 216)).toMatchObject({ estado: 'ok', costo_caja: 5064, comprobado: true });
  });

  it('sin costo en la mesa no hay con qué comparar; sin factor no hay costo', () => {
    for (const mesa of [0, null, undefined]) expect(costoEnCaja(uno(), 2, mesa)).toMatchObject({ estado: 'ok', costo_caja: 422 });
    expect(costoEnCaja(uno(), 0, 216)).toMatchObject({ estado: 'por_revisar', motivo: 'sin_factor' });
  });

  it('lo que ya venía por revisar conserva su motivo', () => {
    expect(costoEnCaja(costoDelProveedor('P1', 'PROV1', []), 12, 100)).toMatchObject({ estado: 'por_revisar', motivo: 'sin_entradas' });
  });
});

describe('[PQ.203] costo por caja y postores', () => {
  it('6 · convierte con el factor del almacén, y sin factor no inventa', () => {
    expect(costoPorCaja(12.5, 20)).toBe(250);
    for (const f of [0, null, undefined, NaN, -1]) expect(costoPorCaja(12.5, f)).toBeNull();
  });

  it('cada proveedor una vez, con su entrada más reciente', () => {
    const p = postores('P1', [
      entrada({ fecha: '2026-11-01' }), entrada({ fecha: '2026-12-01' }),
      entrada({ supplier_code: 'PROV2', fecha: '2026-11-15' }), entrada({ product_id: 'P2', supplier_code: 'PROV3' }),
    ]);
    expect(p.map((e) => [e.supplier_code, e.fecha])).toEqual([['PROV1', '2026-12-01'], ['PROV2', '2026-11-15']]);
  });
});
