import { MOTIVOS_AGREGAR_EN_CAJA } from '@megadulces/contracts';
import { RevisionInvalida, validarAgregados, type RenglonRevision } from './presale-review.engine';

/**
 * `[MCP.77]` D1: lo que la caja agrega al pedido sin que faltara nada. Se valida antes de escribir: identificado,
 * contado, que no esté ya en el pedido ni puesto como cambio, y con su motivo.
 */
const P1 = '11111111-1111-1111-1111-111111111111';
const P2 = '22222222-2222-2222-2222-222222222222';
const EN_PEDIDO = '33333333-3333-3333-3333-333333333333';
const renglones = [{ key: 'a', product_id: EN_PEDIDO } as RenglonRevision];
const ok = { product_id: P1, quantity: 2, qty_unit: 'PAQ', qty_factor: 6, identified_by: 'codigo', reason: 'cliente_lo_pidio' };
const v = (xs: unknown, subs: Array<{ product_id: string }> = []) =>
  validarAgregados(xs as Array<Record<string, unknown>> | undefined, renglones, subs, MOTIVOS_AGREGAR_EN_CAJA);

describe('validarAgregados', () => {
  it('sin nada que agregar no hace nada', () => {
    expect(v(undefined)).toEqual([]);
    expect(v([])).toEqual([]);
  });

  it('lo válido sale listo para escribirse, con su motivo', () => {
    expect(v([ok])).toEqual([{ product_id: P1, quantity: 2, qty_unit: 'PAQ', qty_factor: 6, reason: 'cliente_lo_pidio', reason_note: null }]);
  });

  it('sin motivo, o «otro» sin nota, no se escribe', () => {
    expect(() => v([{ ...ok, reason: '' }])).toThrow(RevisionInvalida);
    expect(() => v([{ ...ok, reason: 'inventado' }])).toThrow(/por qué/);
    expect(() => v([{ ...ok, reason: 'otro' }])).toThrow(/Otro motivo/);
    expect(v([{ ...ok, reason: 'otro', reason_note: '  lo vio en el mostrador ' }])[0].reason_note).toBe('lo vio en el mostrador');
  });

  it('lo que ya está en el pedido, lo puesto como cambio o repetido, no se agrega', () => {
    expect(() => v([{ ...ok, product_id: EN_PEDIDO }])).toThrow(/ya está en el pedido/);
    expect(() => v([ok], [{ product_id: P1 }])).toThrow(/ya está en el pedido/);
    expect(() => v([ok, { ...ok }])).toThrow(/ya está en el pedido/);
    expect(v([ok, { ...ok, product_id: P2 }])).toHaveLength(2);
  });

  it('sin identificar, sin cantidad, con fracción en piezas o sin unidad, no', () => {
    expect(() => v([{ ...ok, identified_by: 'no_vino' }])).toThrow(/Escanea/);
    expect(() => v([{ ...ok, quantity: 0 }])).toThrow(/Cuenta/);
    expect(() => v([{ ...ok, quantity: 1.5 }])).toThrow(/entero/);
    expect(v([{ ...ok, qty_unit: 'KG', quantity: 1.5 }])[0].quantity).toBe(1.5);
    expect(() => v([{ ...ok, qty_unit: '' }])).toThrow(/unidad/);
    expect(() => v([{ ...ok, product_id: 'x' }])).toThrow(/no es válido/);
  });

  it('el tope de 20 cuenta lo agregado y lo cambiado juntos', () => {
    const veinte = Array.from({ length: 20 }, (_, i) => ({ ...ok, product_id: `${String(i).padStart(8, '0')}-1111-1111-1111-111111111111` }));
    expect(v(veinte)).toHaveLength(20);
    expect(() => v(veinte, [{ product_id: P2 }])).toThrow(/demasiados/);
  });
});
