import { type EntradaCitada, entradasDeOtro } from './flujo-compras';

/** `[PQ.203]` §23.6, escenario 14. La orden: pedida a UNO el 10, con A, B y C. */
const ORDEN = new Set(['A', 'B', 'C']);
const e = (p: Partial<EntradaCitada> = {}): EntradaCitada =>
  ({ folio: '1', fecha: '2026-12-12', monto: 100, proveedor_code: 'DOS', proveedor_nombre: 'PROVEEDOR DOS', skus: new Set(['A', 'B']), ...p });
const de = (...xs: EntradaCitada[]) => entradasDeOtro('UNO', '2026-12-10', ORDEN, xs);

describe('[PQ.203] la entrada llega de otro proveedor', () => {
  it('avisa quién, cuántas, desde cuándo y por cuánto', () => {
    expect(de(e({ fecha: '2026-12-13', monto: 50.105 }), e({ folio: '2' }), e({ folio: '3', proveedor_code: 'TRES', proveedor_nombre: null }))).toEqual({
      proveedores: ['PROVEEDOR DOS', 'TRES'], n: 3, primera_fecha: '2026-12-12', monto: 250.11 });
  });
  it('la del proveedor pedido no es de otro, aunque la clave venga con espacios o minúsculas', () => {
    expect(de(e({ proveedor_code: ' uno ' }))).toBeNull();
  });
  it('⛔ mismo folio y otros productos: es una liga equivocada de Kepler, no se avisa', () => {
    expect(de(e({ skus: new Set(['X', 'Y']) }))).toBeNull();
    expect(de(e({ skus: new Set(['A', 'X', 'Y']) }))).toBeNull();
    expect(de(e({ skus: new Set(['A', 'X']) }))).not.toBeNull();   // la mitad exacta sí
  });
  it('⛔ sin productos, sin proveedor o anterior a la orden no se puede afirmar', () => {
    expect(de(e({ skus: new Set() }), e({ proveedor_code: null }), e({ fecha: '2026-12-09' }))).toBeNull();
    expect(entradasDeOtro(null, '2026-12-10', ORDEN, [e()])).toBeNull();
    expect(de(e({ fecha: '2026-12-10' }))).not.toBeNull();         // control: el mismo día sí
  });
});
