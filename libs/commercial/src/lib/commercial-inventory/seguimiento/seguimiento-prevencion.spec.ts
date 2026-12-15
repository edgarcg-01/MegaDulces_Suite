// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
/**
 * `[ICR.RD3a]` Lo que pasó a Prevención en el reconteo de diferencias entra a la bandeja del seguimiento SIEMPRE
 * (Edgar, 2026-12-14, D31 y D34): sin el filtro de clase ABC ni el mínimo de Dirección. Se busca lo que nadie
 * encontró; lo demás se recuenta, y nunca por quien lo contó o lo recontó en el inventario.
 */
import { GRUPO_PREVENCION, LISTA_BUSCAR, LISTA_RECONTAR, elegirLaLista, type RenglonDelCierre } from './seguimiento';

const reglas = { diferencia_minima: 500, clases: ['A'] };
const r = (item_id: string, extra: Partial<RenglonDelCierre> = {}): RenglonDelCierre => ({
  item_id,
  product_id: `p-${item_id}`,
  follow_up_group: GRUPO_PREVENCION,
  abc_class: 'C',
  variance_value: 12,
  counted_by: ['ana'],
  counted_qty: 3,
  ...extra,
});

describe('[ICR.RD3a] elegirLaLista: lo de Prevención entra siempre', () => {
  it('entra aunque sea clase C y su diferencia no llegue al mínimo; la misma fila en otro grupo no entra', () => {
    expect(elegirLaLista([r('x')], reglas).map((t) => t.item_id)).toEqual(['x']);
    expect(elegirLaLista([r('x', { follow_up_group: 'quedo_como_kepler' })], reglas)).toEqual([]);
  });

  it('entra sin clase ABC y sin valor medible', () => {
    expect(elegirLaLista([r('x', { abc_class: null, variance_value: null })], reglas)).toHaveLength(1);
  });

  it('lo que nadie encontró (contado 0) se busca; lo demás se recuenta', () => {
    const l = elegirLaLista([r('cero', { counted_qty: 0 }), r('texto', { counted_qty: '0.000' }), r('tres'), r('sin', { counted_qty: null })], reglas);
    const de = (id: string) => l.find((t) => t.item_id === id)?.lista;
    expect(de('cero')).toBe(LISTA_BUSCAR);
    expect(de('texto')).toBe(LISTA_BUSCAR);
    expect(de('tres')).toBe(LISTA_RECONTAR);
    expect(de('sin')).toBe(LISTA_RECONTAR);
  });

  it('excluye a quien lo contó o lo recontó, una vez cada persona', () => {
    expect(elegirLaLista([r('x', { counted_by: ['ana', 'rita', 'ana'] })], reglas)[0].excluidos).toEqual(['ana', 'rita']);
  });

  it('va en el orden de prioridad de siempre: lo no medible primero, luego la diferencia más grande', () => {
    const l = elegirLaLista([r('chico', { variance_value: 5 }), r('grande', { variance_value: 900, abc_class: 'A' }), r('nulo', { variance_value: null })], reglas);
    expect(l.map((t) => t.item_id)).toEqual(['nulo', 'grande', 'chico']);
  });
});
