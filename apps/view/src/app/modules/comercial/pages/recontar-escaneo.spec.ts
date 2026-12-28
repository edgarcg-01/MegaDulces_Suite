import type { BuscadorProducto } from '../comercial.service';
import type { TareaCiega13 } from '../components/trece-mas-trece.api';
import { agregarTecla, codigoEnLaCantidad, etiquetaDeLaTarea, revisionDeEtiqueta, revisionDelProducto, type Tecla } from './recontar-escaneo';

/** `[ICR.8E.22]` Un código leído en Recontar: qué es y qué se dice. Sin `import` de vitest: el runner inyecta los globales. */
const teclear = (texto: string, cada: number, desde = 0, antes: readonly Tecla[] = []): Tecla[] =>
  [...texto].reduce<Tecla[]>((ts, c, i) => agregarTecla(ts, { c, t: desde + i * cada }), [...antes]);

const p = (id: string, extra: Partial<BuscadorProducto> = {}): BuscadorProducto => ({
  product_id: id, nombre: `Producto ${id}`, marca: null, sku: '10012', barcode: null, presentaciones: [], en_este_anaquel: false, por: 'codigo', ...extra,
});
const tarea = (extra: Partial<TareaCiega13> = {}): TareaCiega13 => ({
  tarea_id: 't1', tipo: 'diferencia', pide: 'cantidad', producto: { item_id: 'i1', product_id: 'p1', sku: '10012', nombre: 'Chocolate', unidad: 'PZA' },
  anaquel: { id: 'a1', codigo: 'TE04' }, nivel: { id: 'n3', codigo: 'TE043' }, donde_se_anoto: [], niveles: [],
  ir_a: [{ anaquel: 'TE04', nivel: 3, ubicacion: 'TE043', zona: 'T', por: 'tarea' }], tomada_desde: null, ...extra,
});
const CHOCOLATE = { product_id: 'p1', nombre: 'Chocolate' };

describe('[ICR.8E.22] el código que cae en la cantidad', () => {
  it('a ritmo de lector es un código, aunque sea corto; a ritmo de persona es una cantidad', () => {
    expect(codigoEnLaCantidad(teclear('10012', 8), '10012')).toEqual({ codigo: '10012', antes: '' });
    expect(codigoEnLaCantidad(teclear('10012', 120), '10012')).toBeNull();
    expect(codigoEnLaCantidad(teclear('144', 90), '144')).toBeNull();
  });

  it('lo que la persona ya había escrito se aparta del código', () => {
    const ts = teclear('7501000111', 8, 300, teclear('3', 1));
    expect(codigoEnLaCantidad(ts, '37501000111')).toEqual({ codigo: '7501000111', antes: '3' });
  });

  it('un lector que pega el texto de golpe: 8 dígitos o más son un código; menos, no se adivina', () => {
    expect(codigoEnLaCantidad([], '7501000111')).toEqual({ codigo: '7501000111', antes: '' });
    expect(codigoEnLaCantidad([], '1500')).toBeNull();
    expect(codigoEnLaCantidad([], '')).toBeNull();
  });

  it('un decimal tecleado rápido es una cantidad, y el código que se lee después se aparta', () => {
    expect(codigoEnLaCantidad(teclear('2.5', 1), '2.5')).toBeNull();
    const ts = teclear('7501000111', 8, 300, teclear('2.5', 1));
    expect(codigoEnLaCantidad(ts, '2.57501000111')).toEqual({ codigo: '7501000111', antes: '2.5' });
  });

  it('una pausa larga empieza de nuevo: el ritmo de antes ya no cuenta', () => {
    expect(agregarTecla(teclear('750', 8), { c: '3', t: 2000 })).toEqual([{ c: '3', t: 2000 }]);
  });
});

describe('[ICR.8E.22] la etiqueta de un lugar', () => {
  it('la del nivel de la tarea, la del anaquel y la de otro lugar se dicen distinto', () => {
    const t = tarea();
    const di = (c: string) => revisionDeEtiqueta(etiquetaDeLaTarea(c, t)!, c, t);
    expect(di('te043')).toEqual({ estado: 'bien', texto: 'Estás en el lugar correcto.' });
    expect(di('TE04')).toEqual({ estado: 'bien', texto: 'Es el anaquel correcto. Ve a TE04 · nivel 3.' });
    expect(di('TC061')).toEqual({ estado: 'mal', texto: 'Esa etiqueta es de TC061. Este recuento es en TE04 · nivel 3.' });
  });

  it('en un barrido dice cuál de sus niveles es; un código de producto no es etiqueta', () => {
    const t = tarea({ pide: 'vistos', tipo: 'barrido', producto: null, nivel: null, niveles: [{ id: 'n1', codigo: 'TE041' }, { id: 'n2', codigo: 'TE042' }] });
    expect(etiquetaDeLaTarea('TE042', t)).toEqual({ tipo: 'nivel', id: 'n2' });
    expect(etiquetaDeLaTarea('7501000111', t)).toBeNull();
    expect(etiquetaDeLaTarea('10012', t)).toBeNull();
  });
});

describe('[ICR.8E.22] ¿el código es del producto que se recuenta?', () => {
  it('es el suyo, es de otro (y se ofrece corregir) o el sistema no lo conoce', () => {
    expect(revisionDelProducto('7501000111', CHOCOLATE, [p('p1')], true).estado).toBe('bien');
    const otro = p('p2', { nombre: 'Paleta' });
    expect(revisionDelProducto('7501000112', CHOCOLATE, [otro], true)).toEqual({ estado: 'mal', texto: 'Ese código es de Paleta, no de Chocolate.', otro });
    expect(revisionDelProducto('7501000113', CHOCOLATE, [], true).texto).toBe('El sistema no conoce ese código. Revisa que sea Chocolate.');
  });

  it('donde no se puede corregir el producto, no se ofrece: se dice qué hacer', () => {
    const v = revisionDelProducto('7501000112', CHOCOLATE, [p('p2', { nombre: 'Paleta' })], false);
    expect(v.otro).toBeUndefined();
    expect(v.texto).toContain('Busca el correcto antes de contar.');
  });

  it('un código de varios productos no se da por bueno ni por malo', () => {
    expect(revisionDelProducto('7501000111', CHOCOLATE, [p('p2'), p('p1')], true).estado).toBe('duda');
    expect(revisionDelProducto('7501000111', CHOCOLATE, [p('p2'), p('p3')], true).otro).toBeUndefined();
  });

  it('⛔ lo que sólo se parece no cuenta: ni por nombre, ni una clave que empieza igual', () => {
    expect(revisionDelProducto('chocolate', CHOCOLATE, [p('p1', { por: 'nombre' })], true).estado).toBe('duda');
    expect(revisionDelProducto('1001', CHOCOLATE, [p('p1', { sku: '10012' })], true).estado).toBe('duda');
    expect(revisionDelProducto('10012', CHOCOLATE, [p('p1', { sku: '10012' }), p('p9', { sku: '100123' })], true).estado).toBe('bien');
  });

  it('sin saber qué producto es el de la tarea, no se afirma nada', () => {
    expect(revisionDelProducto('7501000111', { product_id: null, nombre: null }, [p('p2')], true).estado).toBe('duda');
  });
});
