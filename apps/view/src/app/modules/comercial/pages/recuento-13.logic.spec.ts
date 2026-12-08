import type { TareaCiega13 } from '../components/trece-mas-trece.api';
import {
  agregarVisto, avisoDeUnidad, cantidadEnPalabras, donde, instruccion, leerCantidad, pregunta, preguntaDelVisto, quitarVisto, rotuloDeTarea, tareaRetirada, textoDeError, vistosParaEnviar,
  type VistoEnPantalla,
} from './recuento-13.logic';

/**
 * `[ICR.13+13.O6.C3]` Las reglas de «Recontar», sin DOM. Lo que se prueba es lo que la persona lee en el piso: qué
 * tarea es, qué se le pide y en qué unidad, y que ningún texto revele el teórico ni si el recuento «coincidió».
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const tarea = (extra: Partial<TareaCiega13> = {}): TareaCiega13 => ({
  tarea_id: 't1',
  tipo: 'dirigido',
  pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate', unidad: 'PZA' },
  anaquel: null,
  nivel: null,
  donde_se_anoto: [{ id: 'b1', codigo: 'BR01' }, { id: 'b2', codigo: 'BR02' }],
  niveles: [],
  tomada_desde: null,
  ...extra,
});

describe('[ICR.13+13.O6.C3] Recontar · qué tarea es y qué se pide', () => {
  it('las de renglón (muestra, escalamiento, anaquel, recuento completo) se dicen igual: a quien recuenta no le toca saber por qué', () => {
    for (const t of ['muestra', 'escalamiento', 'anaquel', 'recuento_completo'] as const) expect(rotuloDeTarea(t)).toBe('Recuento en un nivel');
    expect(rotuloDeTarea('dirigido')).toBe('Recuento del producto');
    expect(rotuloDeTarea('tercer_conteo')).toBe('Tercer conteo');
    expect(rotuloDeTarea('busqueda')).toBe('Búsqueda');
    expect(rotuloDeTarea('barrido')).toBe('Barrido del anaquel');
  });

  it('la pregunta lleva la unidad nativa; sin unidad, no se inventa una y se dice que falta', () => {
    expect(pregunta(tarea())).toBe('¿Cuántas piezas hay?');
    expect(avisoDeUnidad(tarea())).toBeNull();
    const sin = tarea({ producto: { item_id: 'i1', product_id: 'p1', sku: null, nombre: 'X', unidad: null } });
    expect(pregunta(sin)).toBe('¿Cuántas hay?');
    expect(avisoDeUnidad(sin)).toMatch(/No se pudo leer la unidad/);
    // Una búsqueda pregunta lo que se ENCONTRÓ; un nivel vacío pide piezas y acepta 0.
    expect(pregunta(tarea({ tipo: 'busqueda', pide: 'encontrado' }))).toBe('¿Cuántas piezas encontraste?');
    expect(pregunta(tarea({ tipo: 'anaquel', producto: null }))).toMatch(/0 si está vacío/);
    // El barrido no pregunta una unidad (cada producto trae la suya).
    expect(avisoDeUnidad(tarea({ tipo: 'barrido', pide: 'vistos', producto: null }))).toBeNull();
  });

  it('⛔ [SIM] la unidad se dice en palabras y con su género, nunca la sigla («¿Cuántas PAQ hay?» del simulacro)', () => {
    const con = (unidad: string) => pregunta(tarea({ producto: { item_id: 'i1', product_id: 'p1', sku: null, nombre: 'X', unidad } }));
    expect(con('PAQ')).toBe('¿Cuántos paquetes hay?');
    expect(con('CJA')).toBe('¿Cuántas cajas hay?');
    expect(con('KGS')).toBe('¿Cuántos kilos hay?');
    expect(preguntaDelVisto('BA091', 'PAQ')).toBe('¿Cuántos paquetes hay en BA091?');
    expect(preguntaDelVisto('BA091', null)).toBe('¿Cuántas hay en BA091?');
    expect([cantidadEnPalabras(1, 'CJA'), cantidadEnPalabras(3, 'CJA'), cantidadEnPalabras(2, null)]).toEqual(['1 caja', '3 cajas', '2']);
    for (const u of ['PAQ', 'CJA', 'PZA', 'KGS']) expect(con(u)).not.toContain(u);
  });

  it('dónde ir: el recuento del producto nombra TODOS los lugares donde se anotó; la búsqueda, ninguno', () => {
    expect(donde(tarea())).toBe('Se anotó en: BR01 · BR02');
    expect(donde(tarea({ donde_se_anoto: [] }))).toMatch(/búscalo en toda la sucursal/);
    // `[ICR.13+13.O5]` (O7-10) Lo que un barrido vio se dice aparte, sin repetir lo ya anotado, y solo si nadie lo anotó.
    expect(donde(tarea({ donde_lo_vio_el_barrido: [{ id: 'b7', codigo: 'BR07' }, { id: 'b1', codigo: 'BR01' }] }))).toBe('Se anotó en: BR01 · BR02. Un barrido lo vio en: BR07');
    expect(donde(tarea({ donde_se_anoto: [], donde_lo_vio_el_barrido: [{ id: 'b7', codigo: 'BR07' }] }))).toBe('Un barrido lo vio en: BR07');
    expect(donde(tarea({ donde_se_anoto: [], donde_lo_vio_el_barrido: [] }))).toMatch(/búscalo en toda la sucursal/);
    expect(donde(tarea({ tipo: 'busqueda' }))).toBeNull();
    expect(donde(tarea({ tipo: 'muestra', anaquel: { id: 'a', codigo: 'BR01' }, nivel: { id: 'n', codigo: 'BR012' } }))).toBe('Anaquel BR01 · nivel BR012');
    expect(donde(tarea({ tipo: 'barrido', pide: 'vistos', anaquel: { id: 'a', codigo: 'BR01' } }))).toBe('Anaquel BR01');
  });

  it('la instrucción del producto pide contarlo TODO; la del nivel, sólo ese nivel', () => {
    expect(instruccion(tarea())).toMatch(/TODO/);
    expect(instruccion(tarea({ tipo: 'muestra' }))).toMatch(/sólo en este nivel/);
    expect(instruccion(tarea({ tipo: 'barrido', pide: 'vistos', producto: null }))).toMatch(/nivel por nivel/);
  });

  it('⛔ ningún texto de una tarea revela el teórico, el primer conteo ni si coincidió', () => {
    const textos: string[] = [];
    for (const tipo of ['dirigido', 'tercer_conteo', 'busqueda', 'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido'] as const) {
      const t = tarea({ tipo, pide: tipo === 'barrido' ? 'vistos' : tipo === 'busqueda' ? 'encontrado' : 'cantidad' });
      textos.push(rotuloDeTarea(tipo), instruccion(t), pregunta(t), donde(t) ?? '', avisoDeUnidad(t) ?? '');
    }
    const todo = textos.join(' | ').toLowerCase();
    for (const prohibida of ['teórico', 'teorico', 'esperad', 'kepler', 'coincid', 'diferencia', 'escal', 'muestra', 'primer conteo']) {
      expect(todo).not.toContain(prohibida);
    }
  });
});

describe('[ICR.13+13.O6.C3] Recontar · la cantidad tecleada', () => {
  it('liberal en la forma, estricta en el significado', () => {
    expect(leerCantidad('12')).toEqual({ valor: 12, error: null });
    expect(leerCantidad(' 1,200 ')).toEqual({ valor: 1200, error: null });
    expect(leerCantidad('0')).toEqual({ valor: 0, error: null });
    expect(leerCantidad('')).toEqual({ valor: null, error: null });
    expect(leerCantidad(null)).toEqual({ valor: null, error: null });
  });
  it('⛔ un decimal, un negativo o una letra se rechazan con la razón; nada se redondea', () => {
    for (const malo of ['2.5', '-3', '12a', '1,2']) {
      const r = leerCantidad(malo);
      expect(r.valor).toBeNull();
      expect(r.error).toMatch(/entero/);
    }
    expect(leerCantidad('9'.repeat(20)).error).toMatch(/demasiado grande/);
  });
});

describe('[ICR.13+13.O6.C3] Recontar · lo anotado en el barrido', () => {
  const v = (bin: string, prod: string, cantidad: number): VistoEnPantalla => ({ bin_id: bin, product_id: prod, cantidad, nombre: prod, nivel: bin });
  it('el mismo producto en el mismo nivel se SUMA (el servidor niega dos renglones iguales); en otro nivel, queda aparte', () => {
    let l = agregarVisto([], v('n1', 'p1', 3));
    l = agregarVisto(l, v('n1', 'p1', 2));
    l = agregarVisto(l, v('n2', 'p1', 4));
    expect(l.map((x) => [x.bin_id, x.product_id, x.cantidad])).toEqual([['n1', 'p1', 5], ['n2', 'p1', 4]]);
    expect(quitarVisto(l, 'n1', 'p1').map((x) => x.bin_id)).toEqual(['n2']);
  });
  it('al servidor viajan sólo nivel, producto y cantidad', () => {
    expect(vistosParaEnviar([v('n1', 'p1', 5)])).toEqual([{ bin_id: 'n1', product_id: 'p1', cantidad: 5 }]);
  });
});

describe('[ICR.13+13.O6.C3] Recontar · los errores', () => {
  it('⛔ sin red no se pierde lo escrito: se dice que sigue ahí', () => {
    expect(textoDeError({ status: 0 })).toMatch(/sigue aquí/);
    expect(textoDeError(null)).toMatch(/sigue aquí/);
    expect(textoDeError({ status: 503 })).toMatch(/sigue aquí/);
  });
  it('⛔ `[ICR.13+13.O4]` una tarea que ya no es de la persona se RETIRA (cancelada por el motor, o devuelta a la fila); cualquier otro error, no', () => {
    expect(tareaRetirada({ status: 409, error: { code: 'TAREA_CANCELADA', message: 'x' } })).toMatch(/ya no hacía falta/);
    expect(tareaRetirada({ status: 409, error: { code: 'TAREA_NO_ES_TUYA', message: 'x' } })).toMatch(/ya no la tienes tú/);
    expect(tareaRetirada({ status: 409, error: { code: 'TAREA_NO_TOMADA', message: 'x' } })).toMatch(/ya no la tienes tú/);
    // Lo que NO retira la tarea: un dato mal escrito, la regla 6, sin red, un 500.
    expect(tareaRetirada({ status: 400, error: { code: 'CANTIDAD_INVALIDA', message: 'x' } })).toBeNull();
    expect(tareaRetirada({ status: 409, error: { code: 'RECONTADOR_VIO_EL_TEORICO', message: 'x' } })).toBeNull();
    expect(tareaRetirada({ status: 409, error: { message: 'sin código' } })).toBeNull();
    expect(tareaRetirada({ status: 0 })).toBeNull();
    expect(tareaRetirada({ status: 500 })).toBeNull();
    expect(tareaRetirada(null)).toBeNull();
  });
  it('el mensaje del servidor se dice tal cual (también si viene en lista)', () => {
    expect(textoDeError({ status: 409, error: { message: 'Esa tarea ya la tomó otra persona.' } })).toBe('Esa tarea ya la tomó otra persona.');
    expect(textoDeError({ status: 400, error: { message: ['a', 'b'] } })).toBe('a b');
    expect(textoDeError({ status: 400, error: {} })).toBe('No se pudo.');
  });
});
