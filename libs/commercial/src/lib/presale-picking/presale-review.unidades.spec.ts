import type { PresaleSubstituteUnit } from '@megadulces/contracts';
import { RevisionInvalida, armarRenglonesRevision, planearRevision, unidadDelSustituto, validarSustitutos, type RenglonVivo } from './presale-review.engine';

/**
 * `[MCP.49][MCP.50]` En Revisión, la unidad de lo que se pone: el factor sale de la escalera de Kepler (no de la
 * pantalla) y el MISMO producto del renglón entra sólo en una presentación más chica y hasta lo que faltó.
 */

const PALETA = '22222222-2222-4222-8222-222222222222';
const CHICLE = '33333333-3333-4333-8333-333333333333';
const OTRO = '44444444-4444-4444-8444-444444444444';

// Se pidió 1 caja de paleta (24 piezas) y 2 paquetes de chicle; la caja de paleta no llegó completa.
const VIVOS: RenglonVivo[] = [
  { line_id: 'a', product_id: PALETA, product_name: 'PALETA PAYASO', quantity: 24, qty_unit: 'CJA', qty_factor: 24 },
  { line_id: 'b', product_id: CHICLE, product_name: 'CHICLE BOTANERO', quantity: 20, qty_unit: 'PAQ', qty_factor: 10 },
];
const R = armarRenglonesRevision(VIVOS, null);
const conteo = (key: string, n: number) => {
  const r = R.find((x) => x.key === key)!;
  return { key, final: Math.min(n, r.ordered), returned: 0, counted: n, identified_by: n > 0 ? 'codigo' : 'no_vino' };
};
// La cajera contó 0 cajas de paleta (no llegó la caja) y los 2 paquetes de chicle.
const plan = () => planearRevision(R, [conteo('a', 0), conteo('b', 2)]);

// La escalera de Kepler de la paleta en la sucursal: pieza, paquete de 6 y caja de 24.
const ESCALERA: PresaleSubstituteUnit[] = [
  { unit: 'PZA', factor: 1, price: 3 },
  { unit: 'PAQ', factor: 6, price: 17 },
  { unit: 'CJA', factor: 24, price: 66 },
];
const renglonA = { unit: 'CJA', factor: 24, ordered: 1, final: 0 };

describe('[MCP.50] validarSustitutos: el mismo producto del renglón, en otra unidad', () => {
  const mismo = (extra: Record<string, unknown> = {}) => ({
    for_key: 'a', product_id: PALETA, quantity: 3, qty_unit: 'PAQ', qty_factor: 6, same_product: true, ...extra,
  });

  it('⭐ con same_product entra sin identificarse otra vez y sale marcado como «mismo»', () => {
    expect(validarSustitutos([mismo()], plan(), R)).toEqual([
      { for_key: 'a', for_product_name: 'PALETA PAYASO', product_id: PALETA, quantity: 3, qty_unit: 'PAQ', qty_factor: 6, mismo: true },
    ]);
  });

  it('NEGATIVO: sin same_product, el mismo producto sigue rechazado como antes («ya está en el pedido»)', () => {
    expect(() => validarSustitutos([mismo({ same_product: undefined, identified_by: 'sku' })], plan(), R)).toThrow(/ya está en el pedido/);
  });

  it('NEGATIVO: same_product con el producto de OTRO renglón no pasa', () => {
    expect(() => validarSustitutos([mismo({ product_id: CHICLE })], plan(), R)).toThrow(/tiene que ser «PALETA PAYASO» mismo/);
  });

  it('NEGATIVO: un producto ajeno sigue necesitando cómo se identificó', () => {
    expect(() => validarSustitutos([{ for_key: 'a', product_id: OTRO, quantity: 1, qty_unit: 'PZA', qty_factor: 1 }], plan(), R))
      .toThrow(/Escanea, escribe el SKU o busca/);
  });
});

describe('[MCP.49][MCP.50] unidadDelSustituto: la unidad y el factor salen de la escalera de Kepler', () => {
  it('⭐ otro producto: la unidad elegida con SU factor de la escalera, aunque la pantalla mande otro', () => {
    const s = { for_product_name: 'PALETA PAYASO', quantity: 2, qty_unit: 'paq' };
    expect(unidadDelSustituto(s, ESCALERA, 'PALETA MINI')).toEqual({ unit: 'PAQ', factor: 6, price: 17 });
  });

  it('NEGATIVO: una unidad que el producto no tiene en la sucursal se rechaza', () => {
    expect(() => unidadDelSustituto({ for_product_name: 'X', quantity: 1, qty_unit: 'BOL' }, ESCALERA, 'PALETA MINI'))
      .toThrow(/no se vende en BOL en esta sucursal/);
  });

  it('⭐ mismo producto: faltó 1 CJA (24 pz) → caben 4 PAQ de 6; 4 entra, 5 no', () => {
    const s = { for_product_name: 'PALETA PAYASO', qty_unit: 'PAQ', mismo: true as const };
    expect(unidadDelSustituto({ ...s, quantity: 4 }, ESCALERA, 'PALETA PAYASO', renglonA)).toMatchObject({ unit: 'PAQ', factor: 6 });
    expect(() => unidadDelSustituto({ ...s, quantity: 5 }, ESCALERA, 'PALETA PAYASO', renglonA)).toThrow(/caben 4 PAQ; pusiste 5/);
  });

  it('NEGATIVO: mismo producto en la misma unidad del renglón (o más grande) no entra por aquí', () => {
    const s = { for_product_name: 'PALETA PAYASO', quantity: 1, qty_unit: 'CJA', mismo: true as const };
    expect(() => unidadDelSustituto(s, ESCALERA, 'PALETA PAYASO', renglonA)).toThrow(/no es más chico que CJA/);
  });

  it('NEGATIVO: mismo producto sin renglón conocido no se adivina', () => {
    const s = { for_product_name: 'PALETA PAYASO', quantity: 1, qty_unit: 'PAQ', mismo: true as const };
    expect(() => unidadDelSustituto(s, ESCALERA, 'PALETA PAYASO')).toThrow(RevisionInvalida);
  });
});
