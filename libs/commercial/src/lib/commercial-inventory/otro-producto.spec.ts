import { destinoDelCorrecto, formaDeOtroProducto, mismaCorreccion, notaConOtroProducto, otroProductoDeLaNota } from './otro-producto';

/** `[ICR.8E.19]` «Es otro producto» al recontar: qué se hace con el correcto, y su rastro. */
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const base = { equivocado: A, correcto: B, uid: 'yo', anotaron: [] as string[], recuento: null };

describe('[ICR.8E.19] destinoDelCorrecto', () => {
  it('nadie lo anotó ahí: entra como captura', () => expect(destinoDelCorrecto(base)).toEqual({ como: 'captura' }));
  it('otra persona lo anotó y espera recuento: cuenta como su recuento', () =>
    expect(destinoDelCorrecto({ ...base, anotaron: ['otra'], recuento: { id: 't', tomado_por: null } })).toEqual({ como: 'recuento', tarea_id: 't' }));
  it('⛔ lo anotó quien corrige: no se recuenta a sí mismo, aunque el recuento esté libre', () =>
    expect(destinoDelCorrecto({ ...base, anotaron: ['otra', 'yo'], recuento: { id: 't', tomado_por: null } })).toEqual({ rechazo: 'YA_LO_ANOTASTE_AQUI' }));
  it('⛔ otra persona lo está recontando', () =>
    expect(destinoDelCorrecto({ ...base, anotaron: ['otra'], recuento: { id: 't', tomado_por: 'x' } })).toEqual({ rechazo: 'OTRO_LO_RECUENTA_AQUI' }));
  it('⛔ ya está anotado y nadie pide recontarlo: no se suma dos veces', () =>
    expect(destinoDelCorrecto({ ...base, anotaron: ['otra'] })).toEqual({ rechazo: 'YA_ESTA_ANOTADO_AQUI' }));
  it('⛔ el mismo producto', () => expect(destinoDelCorrecto({ ...base, correcto: A })).toEqual({ rechazo: 'ES_EL_MISMO_PRODUCTO' }));
});

describe('[ICR.8E.19] forma y rastro', () => {
  it('sin otro_producto no es una corrección', () => expect(formaDeOtroProducto({ cantidad: 3 })).toBeNull());
  it.each([
    ['sin cantidad', { otro_producto: { product_id: B } }],
    ['en cero', { otro_producto: { product_id: B, cantidad: 0 } }],
    ['sin producto', { otro_producto: { cantidad: 3 } }],
    ['junto con «No hay»', { otro_producto: { product_id: B, cantidad: 3 }, none_found: true }],
    ['junto con otra cantidad', { otro_producto: { product_id: B, cantidad: 3 }, cantidad: 3 }],
  ])('⛔ %s se rechaza', (_n, dto) => expect(() => formaDeOtroProducto(dto)).toThrow());

  it('la nota conserva la excepción que ya traía y se lee de vuelta', () => {
    const previa = JSON.stringify({ excepcion_regla5: [{ persona: 'p', por: 's', motivo: 'm', en: '2026-12-28T00:00:00Z' }] });
    const nota = notaConOtroProducto(previa, { product_id: B, cantidad: 6, unidad: 'CAJA', como: 'captura' });
    expect(JSON.parse(nota).excepcion_regla5).toHaveLength(1);
    expect(otroProductoDeLaNota(nota)).toEqual({ product_id: B, cantidad: 6, unidad: 'CJA', como: 'captura' });
    expect(otroProductoDeLaNota(previa)).toBeNull();
    expect(otroProductoDeLaNota('texto libre')).toBeNull();
  });

  it('el reenvío igual se reconoce; con otro número o producto, no', () => {
    const antes = otroProductoDeLaNota(notaConOtroProducto(null, { product_id: B, cantidad: 6, unidad: 'CJA', como: 'recuento' }));
    expect(mismaCorreccion(antes, { product_id: B, cantidad: 6, unidad: 'CAJA' })).toBe(true);
    expect(mismaCorreccion(antes, { product_id: B, cantidad: 7, unidad: 'CJA' })).toBe(false);
    expect(mismaCorreccion(antes, { product_id: A, cantidad: 6, unidad: 'CJA' })).toBe(false);
    expect(mismaCorreccion(antes, null)).toBe(false);
    expect(mismaCorreccion(null, { product_id: B, cantidad: 6 })).toBe(false);
  });
});
