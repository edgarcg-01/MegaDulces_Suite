import type { PresaleReviewLine } from '@megadulces/contracts';
import {
  type Accion,
  type Identificacion,
  alEscanear,
  aplicar,
  filtraLaLista,
  cantidadTexto,
  cuerpoDeCierre,
  deshacer,
  diasSinRevisar,
  leerConteo,
  noHubo,
  pasoDe,
  progresoInicial,
  renglonActual,
  resuelto,
  resueltos,
  sanearProgreso,
  sePuedeEscanear,
  textoAtraso,
} from './revision-caja';

/**
 * `[MCP.10]` La revisión en caja del lado de la pantalla: qué producto se señala, qué hace cada botón
 * y qué se manda al terminar. Es lo que decide cuánto se cobra.
 *
 * `[MCP.42]` (David, 2026-12-09): escanear, teclear el SKU o buscar sólo IDENTIFICA; lo único que resuelve un
 * renglón es CONTARLO, y lo que se cobra es lo contado.
 */
const L = (key: string, ordered: number, picked: number, extra: Partial<PresaleReviewLine> = {}): PresaleReviewLine => ({
  key, product_id: `p-${key}`, product_name: `Producto ${key}`, unit: 'PAQ', factor: 20,
  ordered, picked, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null }, ...extra,
});
const contar = (vienen: number, por: Identificacion = 'codigo'): Accion => ({ tipo: 'contar', vienen, por });
// Paleta bien · Mazapán faltó 1 · Japonés bien
const LINEAS = [L('a', 1, 1), L('b', 3, 2), L('c', 2, 2)];

describe('el producto que se está revisando', () => {
  it('arranca en el primero; lo que el surtidor dejó corto ya viene como faltante, y nada viene contado', () => {
    const p = progresoInicial(LINEAS);
    expect(renglonActual(LINEAS, p)?.key).toBe('a');
    expect(p.marcas['b'].estado).toBe('falta');
    expect(p.marcas['a']).toMatchObject({ estado: 'por_revisar', contado: null });
  });

  it('contar lo pedido lo deja «bien» y pasa al siguiente', () => {
    const p = aplicar(progresoInicial(LINEAS), LINEAS[0], contar(1));
    expect(p.marcas['a']).toMatchObject({ estado: 'bien', contado: 1, por: 'codigo' });
    expect(renglonActual(LINEAS, p)?.key).toBe('b');
    expect(resueltos(LINEAS, p)).toBe(1);
  });

  it('«Seguir con otro» deja el faltante al final sin resolverlo', () => {
    let p = aplicar(progresoInicial(LINEAS), LINEAS[0], contar(1));
    p = aplicar(p, LINEAS[1], { tipo: 'despues' });
    expect(renglonActual(LINEAS, p)?.key).toBe('c');
    p = aplicar(p, LINEAS[2], contar(2));
    // Ya sólo queda el que se esperaba: vuelve a salir.
    expect(renglonActual(LINEAS, p)?.key).toBe('b');
    expect(p.hist).toHaveLength(2);
  });

  it('[MCP.10.2] el producto que la cajera toca pasa a revisarse, aunque no sea el siguiente', () => {
    const p = progresoInicial(LINEAS);
    expect(renglonActual(LINEAS, p, 'c')?.key).toBe('c');
    const p2 = aplicar(p, LINEAS[2], contar(2, 'busqueda'));
    expect(renglonActual(LINEAS, p2, 'c')?.key).toBe('a');
    expect(resueltos(LINEAS, p2)).toBe(1);
  });

  it('[MCP.10.2] se puede tocar el faltante que se dejó esperando al surtidor', () => {
    const p = aplicar(progresoInicial(LINEAS), LINEAS[1], { tipo: 'despues' });
    expect(renglonActual(LINEAS, p)?.key).toBe('a');
    expect(renglonActual(LINEAS, p, 'b')?.key).toBe('b');
  });

  it('[MCP.10.2] NEGATIVO: tocar uno ya resuelto o una clave que no existe no cambia nada', () => {
    const p = aplicar(progresoInicial(LINEAS), LINEAS[0], contar(1));
    expect(renglonActual(LINEAS, p, 'a')?.key).toBe('b');
    expect(renglonActual(LINEAS, p, 'no-existe')?.key).toBe('b');
  });

  it('cuando todo está contado no hay producto actual', () => {
    let p = progresoInicial(LINEAS);
    for (const l of LINEAS) p = aplicar(p, l, contar(l.ordered));
    expect(renglonActual(LINEAS, p)).toBeNull();
  });

  it('NEGATIVO [MCP.42]: un renglón «resuelto» sin conteo (progreso guardado antes del cambio) se vuelve a contar', () => {
    expect(resuelto({ estado: 'bien', vienen: 1, despues: false })).toBe(false);
    expect(resuelto({ estado: 'bien', vienen: 1, despues: false, contado: 1, por: 'codigo' })).toBe(true);
  });
});

describe('[MCP.42] escanear, escribir el SKU o buscar sólo IDENTIFICA', () => {
  // Paleta: 1 paquete · Mazapán: 3 paquetes, faltó 1 · Chicle: 1 caja (factor 400) · Salsa: sin código.
  const LS = [
    L('pal', 1, 1, { codes: [{ code: '7501001', factor: 1 }, { code: '07501001', factor: 20 }] }),
    L('maz', 3, 2, { codes: [{ code: '7502002', factor: 20 }] }),
    L('chi', 1, 1, { factor: 400, unit: 'CJA', codes: [{ code: '7503003', factor: 1 }, { code: 'C7503', factor: 400 }] }),
    L('sal', 1, 1, { codes: [] }),
  ];
  const p0 = progresoInicial(LS);

  it('⭐ escanear un renglón por revisar lo identifica y NO lo marca (antes quedaba «bien» con lo pedido)', () => {
    const r = alEscanear(LS, p0, ' 07501001 ');
    expect(r.escaneo).toMatchObject({ tipo: 'identificado', line: { key: 'pal' }, por: 'codigo' });
    expect(r.progreso).toBe(p0);
    expect(resueltos(LS, r.progreso)).toBe(0);
  });

  it('⭐ la pieza de un renglón de 12 cajas lo identifica: no da por buenas las 12 sin contarlas', () => {
    const varios = [L('gom', 12, 12, { unit: 'CJA', codes: [{ code: '7504004', factor: 1 }] })];
    const r = alEscanear(varios, progresoInicial(varios), '7504004');
    expect(r.escaneo).toMatchObject({ tipo: 'identificado', line: { key: 'gom' } });
    expect(resueltos(varios, r.progreso)).toBe(0);
  });

  it('dice cómo se identificó: código (exacto o sin ceros), SKU o búsqueda por nombre', () => {
    expect(alEscanear(LS, p0, 'c7503').escaneo).toMatchObject({ tipo: 'identificado', por: 'codigo' });
    expect(alEscanear(LS, p0, '00C7503').escaneo).toMatchObject({ tipo: 'identificado', line: { key: 'chi' }, por: 'codigo' });
    const conSku = LS.map((l) => (l.key === 'pal' ? { ...l, sku: '44340' } : l));
    expect(alEscanear(conSku, progresoInicial(conSku), '44340').escaneo).toMatchObject({ tipo: 'identificado', line: { key: 'pal' }, por: 'sku' });
    expect(alEscanear(LS, p0, 'producto  SAL').escaneo).toMatchObject({ tipo: 'identificado', line: { key: 'sal' }, por: 'busqueda' });
  });

  it('⭐ un faltante escaneado se identifica y NO se completa con lo pedido (antes cobraba lo que no llegó)', () => {
    const r = alEscanear(LS, p0, '7502002');
    expect(r.escaneo).toMatchObject({ tipo: 'identificado', line: { key: 'maz' } });
    expect(r.progreso.marcas['maz']).toMatchObject({ estado: 'falta', vienen: 2 });
    // Aunque ya esté esperando al surtidor.
    const esperando = aplicar(p0, LS[1], { tipo: 'despues' });
    expect(alEscanear(LS, esperando, '7502002').progreso).toBe(esperando);
  });

  it('⭐ escanear después de contar no pisa el conteo (antes lo subía a lo pedido)', () => {
    const contado = aplicar(p0, LS[1], contar(1));
    const r = alEscanear(LS, contado, '7502002');
    expect(r.escaneo.tipo).toBe('identificado');
    expect(r.progreso.marcas['maz']).toMatchObject({ estado: 'falta', vienen: 1, contado: 1 });
  });

  it('lo ya contado lo dice; lo que no es del pedido también', () => {
    const p = aplicar(p0, LS[0], contar(1));
    expect(alEscanear(LS, p, '07501001').escaneo.tipo).toBe('ya_revisado');
    expect(alEscanear(LS, p0, '999999').escaneo).toEqual({ tipo: 'no_es' });
    expect(alEscanear(LS, p0, '   ').escaneo.tipo).toBe('vacio');
  });

  it('sePuedeEscanear: no, si los códigos no llegaron o el producto no tiene código ni SKU', () => {
    expect(sePuedeEscanear(LS[0])).toBe(true);
    expect(sePuedeEscanear(LS[3])).toBe(false);
    expect(sePuedeEscanear({ ...LS[3], sku: '44340' })).toBe(true);
    expect(sePuedeEscanear(L('x', 1, 1))).toBe(false);
  });

  it('por nombre con varias coincidencias no adivina; lo ya contado por nombre lo dice', () => {
    expect(alEscanear(LS, p0, 'producto').escaneo).toMatchObject({ tipo: 'varios', match: 'nombre' });
    const p = aplicar(p0, LS[0], contar(1));
    expect(alEscanear(LS, p, 'producto pal').escaneo.tipo).toBe('ya_revisado');
  });

  it('lo que se va escribiendo filtra la lista, salvo la ráfaga larga de dígitos del lector', () => {
    expect(filtraLaLista('tambo')).toBe(true);
    expect(filtraLaLista('44340')).toBe(true);
    expect(filtraLaLista('7501000044340')).toBe(false);
    expect(filtraLaLista('  ')).toBe(false);
  });

  it('NEGATIVO: si dos pendientes comparten el código no adivina', () => {
    const dos = [L('x', 1, 1, { codes: [{ code: '111', factor: 20 }] }), L('y', 1, 1, { codes: [{ code: '111', factor: 20 }] })];
    const r = alEscanear(dos, progresoInicial(dos), '111');
    expect(r.escaneo.tipo).toBe('varios');
    expect(resueltos(dos, r.progreso)).toBe(0);
  });
});

describe('[MCP.42] contar: lo tecleado decide el estado', () => {
  it('menos de lo pedido = faltante; de más = devolver; justo = bien o completo', () => {
    const p0 = progresoInicial(LINEAS);
    expect(aplicar(p0, LINEAS[0], contar(0)).marcas['a'].estado).toBe('falta');
    expect(aplicar(p0, LINEAS[0], contar(3)).marcas['a'].estado).toBe('sobra');
    expect(aplicar(p0, LINEAS[0], contar(1)).marcas['a'].estado).toBe('bien');
    expect(aplicar(p0, LINEAS[1], contar(3)).marcas['b'].estado).toBe('completo');
    expect(aplicar(p0, LINEAS[1], contar(1)).marcas['b']).toMatchObject({ estado: 'falta', vienen: 1, contado: 1 });
  });

  it('nunca cuenta negativo', () => {
    expect(aplicar(progresoInicial(LINEAS), LINEAS[0], contar(-4)).marcas['a'].contado).toBe(0);
  });

  it('NEGATIVO: «No hay» y «Ya los devolví» sin contar antes no hacen nada', () => {
    const p0 = progresoInicial(LINEAS);
    expect(aplicar(p0, LINEAS[1], { tipo: 'nohay' })).toBe(p0);
    expect(aplicar(p0, LINEAS[0], { tipo: 'devuelto' })).toBe(p0);
  });

  it('un renglón que el surtido borró sin copia se cuenta contra lo surtido: lo que llegue se devuelve', () => {
    const viejo = L('x', 1, 0, { restorable: false });
    const p0 = progresoInicial([viejo]);
    expect(aplicar(p0, viejo, contar(0, 'busqueda')).marcas['x'].estado).toBe('nohay');
    expect(aplicar(p0, viejo, contar(1, 'busqueda')).marcas['x'].estado).toBe('sobra');
  });
});

describe('[MCP.42] leer lo que tecleó la cajera', () => {
  it('vacío = todavía nada; un número entero en cajas; decimales sólo en lo que se pesa', () => {
    expect(leerConteo('', 'PAQ')).toBeNull();
    expect(leerConteo('  3 ', 'PAQ')).toEqual({ n: 3 });
    expect(leerConteo('0', 'PAQ')).toEqual({ n: 0 });
    expect(leerConteo('2,5', 'KG')).toEqual({ n: 2.5 });
    expect(leerConteo('2.5', 'PAQ')).toEqual({ error: 'En PAQ va entero.' });
    expect(leerConteo('tres', 'PAQ')).toEqual({ error: 'Escribe sólo el número.' });
    expect(leerConteo('-1', 'PAQ')).toEqual({ error: 'Escribe sólo el número.' });
    expect(leerConteo('120000', 'PAQ')).toEqual({ error: 'Revisa la cantidad: es demasiado.' });
  });

  it('⭐ un código de barras en la casilla de la cantidad no es una cantidad: es el lector', () => {
    expect(leerConteo('7501000044340', 'PAQ')).toEqual({ codigo: '7501000044340' });
  });

  it('⭐ los códigos CORTOS de Kepler tampoco: con ceros a la izquierda, o un código/SKU de este pedido', () => {
    // `006001` es el código interno de la pieza del 06001 (caso de producción): antes se guardaba como 6001 piezas.
    expect(leerConteo('006001', 'PZA')).toEqual({ codigo: '006001' });
    const delPedido = (t: string): boolean => ['44340', 'C06001', '7503003'].includes(t);
    expect(leerConteo('44340', 'PAQ', delPedido)).toEqual({ codigo: '44340' });
    expect(leerConteo('7503003', 'PAQ', delPedido)).toEqual({ codigo: '7503003' });
    expect(leerConteo('C06001', 'PAQ', delPedido)).toEqual({ codigo: 'C06001' });
    // CONTROL: un conteo normal no se confunde, aunque el pedido tenga códigos.
    expect(leerConteo('12', 'PAQ', delPedido)).toEqual({ n: 12 });
    expect(leerConteo('0', 'PAQ', delPedido)).toEqual({ n: 0 });
  });

  it('lo que se pesa admite hasta 3 decimales (más, lo dice en vez de mandar algo que el servidor rechaza)', () => {
    expect(leerConteo('1.234', 'KG')).toEqual({ n: 1.234 });
    expect(leerConteo('2.0004', 'KG')).toEqual({ error: 'Hasta 3 decimales.' });
  });
});

describe('[MCP.42] el progreso guardado antes del conteo obligatorio', () => {
  it('⭐ lo «resuelto» sin conteo vuelve a como empezó (si no, su tarjeta quedaba en blanco)', () => {
    const viejo = { hist: [], marcas: {
      a: { estado: 'bien' as const, vienen: 1, despues: false },
      b: { estado: 'completo' as const, vienen: 3, despues: false },
      c: { estado: 'bien' as const, vienen: 2, despues: false, contado: 2, por: 'codigo' as const },
    } };
    const p = sanearProgreso(LINEAS, viejo);
    expect(p.marcas['a']).toMatchObject({ estado: 'por_revisar', contado: null });
    expect(p.marcas['b']).toMatchObject({ estado: 'falta', vienen: 2, contado: null });
    expect(p.marcas['c']).toMatchObject({ estado: 'bien', contado: 2 });
    expect(renglonActual(LINEAS, p)?.key).toBe('a');
    // CONTROL: uno ya contado no se toca.
    const nuevo = aplicar(progresoInicial(LINEAS), LINEAS[0], contar(1));
    expect(sanearProgreso(LINEAS, nuevo)).toBe(nuevo);
  });
});

describe('← Anterior', () => {
  it('regresa el último toque a como estaba', () => {
    let p = aplicar(progresoInicial(LINEAS), LINEAS[0], contar(1));
    p = aplicar(p, LINEAS[1], contar(2));
    p = aplicar(p, LINEAS[1], { tipo: 'nohay' });
    p = deshacer(p);
    expect(p.marcas['b']).toMatchObject({ estado: 'falta', contado: 2 });
    p = deshacer(p);
    expect(p.marcas['b']).toMatchObject({ estado: 'falta', contado: null });
    expect(renglonActual(LINEAS, p)?.key).toBe('b');
    p = deshacer(p);
    expect(p.marcas['a'].estado).toBe('por_revisar');
    // CONTROL: sin historial no pasa nada.
    expect(deshacer(p)).toBe(p);
  });
});

describe('lo que se manda al terminar', () => {
  it('⭐ se cobra lo contado: completo sube a lo pedido, «no hay» se queda con lo contado, lo de más se devuelve', () => {
    const lineas = [...LINEAS, L('d', 2, 2)];
    let p = progresoInicial(lineas);
    p = aplicar(p, lineas[0], contar(1));
    p = aplicar(p, lineas[1], contar(3, 'sku'));
    p = aplicar(p, lineas[2], contar(1));
    p = aplicar(p, lineas[2], { tipo: 'nohay' });
    p = aplicar(p, lineas[3], contar(5, 'busqueda'));
    p = aplicar(p, lineas[3], { tipo: 'devuelto' });
    expect(cuerpoDeCierre(lineas, p).lines).toEqual([
      { key: 'a', final: 1, counted: 1, identified_by: 'codigo' },
      { key: 'b', final: 3, counted: 3, identified_by: 'sku' },
      { key: 'c', final: 1, counted: 1, identified_by: 'codigo' },
      { key: 'd', final: 2, returned: 3, counted: 5, identified_by: 'busqueda' },
    ]);
    expect(noHubo(lineas, p)).toEqual([{ line: lineas[2], faltan: 1 }]);
  });

  it('⭐ el faltante con 2 de 3 contadas cobra 2, no 3', () => {
    let p = progresoInicial(LINEAS);
    p = aplicar(p, LINEAS[0], contar(1));
    p = aplicar(p, LINEAS[1], contar(2));
    p = aplicar(p, LINEAS[1], { tipo: 'nohay' });
    p = aplicar(p, LINEAS[2], contar(2));
    expect(cuerpoDeCierre(LINEAS, p).lines[1]).toEqual({ key: 'b', final: 2, counted: 2, identified_by: 'codigo' });
  });

  it('cero contado viaja como «no vino»', () => {
    let p = progresoInicial(LINEAS);
    p = aplicar(p, LINEAS[0], contar(1));
    p = aplicar(p, LINEAS[1], contar(0, 'busqueda'));
    p = aplicar(p, LINEAS[1], { tipo: 'nohay' });
    p = aplicar(p, LINEAS[2], contar(2));
    expect(cuerpoDeCierre(LINEAS, p).lines[1]).toEqual({ key: 'b', final: 0, counted: 0, identified_by: 'no_vino' });
  });

  it('NEGATIVO: no deja terminar con un producto sin contar', () => {
    const p = aplicar(progresoInicial(LINEAS), LINEAS[0], contar(1));
    expect(() => cuerpoDeCierre(LINEAS, p)).toThrow(/Falta revisar/);
  });

  it('un producto que el surtido borró sin copia: lo contado no se cobra, se devuelve', () => {
    const viejo = L('x', 1, 0, { restorable: false });
    const p0 = progresoInicial([viejo]);
    let p = aplicar(p0, viejo, contar(1, 'busqueda'));
    p = aplicar(p, viejo, { tipo: 'devuelto' });
    expect(cuerpoDeCierre([viejo], p).lines).toEqual([{ key: 'x', final: 0, returned: 1, counted: 1, identified_by: 'busqueda' }]);
  });
});

describe('textos y pasos', () => {
  it('dice la unidad en palabras y en singular cuando es una', () => {
    expect(cantidadTexto(1, 'CJA')).toBe('1 caja');
    expect(cantidadTexto(65, 'PAQ')).toBe('65 paquetes');
    expect(cantidadTexto(2, 'TIRA')).toBe('2 TIRA');
  });
  it('a granel avanza de medio en medio', () => {
    expect(pasoDe('KG')).toBe(0.5);
    expect(pasoDe('PAQ')).toBe(1);
  });
});

describe('lo que no se revisó no caduca: cuántos días lleva', () => {
  it('cuenta días en hora de México, no en UTC', () => {
    expect(diasSinRevisar('2026-10-29T05:30:00.000Z', '2026-10-29')).toBe(1);
    expect(diasSinRevisar('2026-10-29T16:00:00.000Z', '2026-10-29')).toBe(0);
    expect(diasSinRevisar('2026-10-24T16:00:00.000Z', '2026-10-29')).toBe(5);
  });
  it('lo de hoy no es atraso; lo de antes se dice', () => {
    expect(textoAtraso(0)).toBeNull();
    expect(textoAtraso(1)).toBe('Sin revisar · desde ayer');
    expect(textoAtraso(5)).toBe('Sin revisar · hace 5 días');
  });
});

describe('[MCP.46] para que la venta no se pierda: quedarse con lo de más y cambiar un faltante', () => {
  const sus = { product_id: 'p-x', product_name: 'Otro producto', sku: '55555', unit: 'PZA', factor: 1, contado: 2, por: 'sku' as const };

  it('⭐ «Se queda con lo de más» cobra todo lo contado y no devuelve nada', () => {
    let p = aplicar(progresoInicial(LINEAS), LINEAS[0], contar(3)); // se pidió 1, vinieron 3
    expect(p.marcas['a'].estado).toBe('sobra');
    p = aplicar(p, LINEAS[0], { tipo: 'quedar' });
    expect(p.marcas['a']).toMatchObject({ estado: 'vendido', contado: 3 });
    p = aplicar(p, LINEAS[1], contar(3));
    p = aplicar(p, LINEAS[2], contar(2));
    expect(cuerpoDeCierre(LINEAS, p).lines[0]).toEqual({ key: 'a', final: 3, counted: 3, identified_by: 'codigo', keep_extra: true });
  });

  it('⭐ un faltante ya contado se cambia por otro producto: el original queda en lo contado y el otro viaja aparte', () => {
    let p = aplicar(progresoInicial(LINEAS), LINEAS[0], contar(1));
    p = aplicar(p, LINEAS[1], contar(2)); // pedidos 3, llegaron 2
    p = aplicar(p, LINEAS[1], { tipo: 'sustituir', sustituto: sus });
    expect(p.marcas['b']).toMatchObject({ estado: 'nohay', contado: 2, sustituto: { product_id: 'p-x', contado: 2 } });
    p = aplicar(p, LINEAS[2], contar(2));
    const cuerpo = cuerpoDeCierre(LINEAS, p);
    expect(cuerpo.lines[1]).toEqual({ key: 'b', final: 2, counted: 2, identified_by: 'codigo' });
    expect(cuerpo.substitutes).toEqual([{ for_key: 'b', product_id: 'p-x', quantity: 2, qty_unit: 'PZA', qty_factor: 1, identified_by: 'sku' }]);
    // «Anterior» deshace el cambio entero (la marca guarda su sustituto).
    expect(deshacer(p).marcas['c'].contado).toBeNull();
  });

  it('NEGATIVO: no se queda con lo de más sin haber contado de más, ni se cambia lo que no faltó o no se contó', () => {
    const p0 = progresoInicial(LINEAS);
    expect(aplicar(p0, LINEAS[0], { tipo: 'quedar' })).toBe(p0);
    expect(aplicar(p0, LINEAS[1], { tipo: 'sustituir', sustituto: sus })).toBe(p0); // faltante sin contar
    const bien = aplicar(p0, LINEAS[0], contar(1));
    expect(aplicar(bien, LINEAS[0], { tipo: 'sustituir', sustituto: sus })).toBe(bien); // no faltó
    const borrado = L('borrado:0', 1, 0, { restorable: true });
    const pb = aplicar(progresoInicial([borrado]), borrado, contar(0));
    expect(aplicar(pb, borrado, { tipo: 'sustituir', sustituto: sus })).toBe(pb); // sin renglón vivo
  });

  it('sin cambios, el cuerpo no trae «substitutes» (lo de siempre no cambia)', () => {
    let p = progresoInicial(LINEAS);
    for (const l of LINEAS) p = aplicar(p, l, contar(l.ordered));
    expect('substitutes' in cuerpoDeCierre(LINEAS, p)).toBe(false);
  });
});
