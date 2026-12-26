import type { MyFollowUpTask } from './seguimiento.api';
import { agregarParte, cuentaDeLasPartes, lineaDeHistoria, rotuloCorto, siguienteUnidad, textoDePartes } from './seguimiento.logic';

/**
 * `[ICR.SEG.13]` Varias unidades en una captura (pedido de Edgar, 2026-12-18: «puede haber una caja y 2 paquetes»): las
 * reglas de las partes. Vivían en la prueba de la pantalla de uno por uno; se mudaron aquí, sin cambio, al retirarla
 * (`[ICR.SEG.14]`, Edgar 18-dic). El producto es el de su foto: CHOC OSCURO PREMIUM /16 LA ROSA, pieza, paquete de 16 y
 * caja de 320. A mano: 1 caja + 2 paquetes = 320 + 32 = 352 piezas.
 */
const CHOC: MyFollowUpTask = {
  task_id: 't1', count_id: 'c1', folio: 'INV-2026-00027', warehouse: 'La Piedad Abastos', kind: 'recontar', sku: '70972', name: 'CHOC OSCURO PREMIUM /16 LA ROSA',
  map_bins: ['TA033', 'TF123'], unit_base: 'PZA',
  units: [{ unit: 'PZA', factor: 1, native: true }, { unit: 'PAQ', factor: 16, native: false }, { unit: 'CJA', factor: 320, native: false }],
  due_at: '2026-12-23T12:00:00Z',
};

describe('[ICR.SEG.13] las partes, en palabras', () => {
  it('suma con los factores de la ficha y dice el total en la unidad base', () => {
    const p = agregarParte(agregarParte([], 'CJA', 1), 'PAQ', 2);
    expect(textoDePartes(p)).toBe('1 caja + 2 paquetes');
    expect(cuentaDeLasPartes(p, CHOC)).toBe('1 caja + 2 paquetes = 352 piezas');
  });

  it('la misma unidad dos veces se suma a la que ya estaba; sin número no agrega nada', () => {
    expect(agregarParte([{ unit: 'PAQ', quantity: 2 }], 'PAQ', 1)).toEqual([{ unit: 'PAQ', quantity: 3 }]);
    expect(agregarParte([{ unit: 'PAQ', quantity: 2 }], 'CJA', null)).toEqual([{ unit: 'PAQ', quantity: 2 }]);
    expect(agregarParte([], 'CJA', 0)).toEqual([]);
  });

  it('⛔ una unidad que la ficha no tiene no se suma con un factor inventado', () => {
    expect(cuentaDeLasPartes([{ unit: 'CJA', quantity: 1 }, { unit: 'BOLSA', quantity: 2 }], CHOC)).toBe('1 caja + 2 bolsa');
  });

  it('la unidad que sigue es la primera de la ficha sin usar', () => {
    const ops = [{ unit: 'PZA' }, { unit: 'PAQ' }, { unit: 'CJA' }];
    expect(siguienteUnidad(ops, [{ unit: 'CJA', quantity: 1 }])).toBe('PZA');
    expect(siguienteUnidad(ops, [{ unit: 'PZA', quantity: 1 }, { unit: 'PAQ', quantity: 1 }, { unit: 'CJA', quantity: 1 }])).toBeNull();
  });

  it('el botón dice sólo el código: PZA, PAQ, CJA; el medio kilo, ½ KG (su código se leía como unidades)', () => {
    expect(['PZA', 'paq ', 'CJA'].map(rotuloCorto)).toEqual(['PZA', 'PAQ', 'CJA']);
    expect(rotuloCorto('500')).toBe('½ KG');
    expect(rotuloCorto(null)).toBe('');
  });

  it('Prevención lee la nota con varias unidades sin el identificador de quién', () => {
    expect(lineaDeHistoria('2026-12-18 contó 1 CJA + 2 PAQ (352 PZA) en TA033, por 6feb133b-617f-42d5-b41a-81b4733c52d1')).toBe('18 dic: contó 1 cj + 2 paq (352 pz) en TA033');
    // La de una sola unidad, como antes.
    expect(lineaDeHistoria('2026-12-14 contó 2 CJA (640 PZA) en TA033, por 6feb133b-617f-42d5-b41a-81b4733c52d1')).toBe('14 dic: contó 2 cj (640 pz) en TA033');
  });
});
