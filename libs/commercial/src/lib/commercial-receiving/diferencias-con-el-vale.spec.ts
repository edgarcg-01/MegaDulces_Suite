import { decisionesPara, estadoDeLaDecision, textoDeCumplido } from '@megadulces/contracts';
import { costoConImpuestos, diferenciasPorProducto } from './diferencias-con-el-vale';
import { queNoCuadro } from './aviso-a-compras.service';

const r = (renglon: number, sku: string | null, cantidad: number) => ({ renglon, sku, cantidad, unidad: 'PZA', almacen: '1' }) as never;

describe('[PQ.112.19] Lo que no cuadra con el vale, por producto', () => {
  it('faltó, sobró, no llegó y no viene en el vale; lo que cuadra no sale', () => {
    expect(diferenciasPorProducto(
      [r(1, 'A1', 30), r(2, 'A2', 12.5), r(3, 'A3', 10), r(4, 'A4', 6)],
      [{ sku: 'A1', cantidad: 24 }, { sku: 'A2', cantidad: 12.5 }, { sku: 'A4', cantidad: 9 }, { sku: 'Z9', cantidad: 3 }],
    )).toEqual([
      { sku: 'A1', kind: 'faltante', en_vale: 30, recibido: 24, cuanto: 6 },
      { sku: 'A3', kind: 'faltante', en_vale: 10, recibido: 0, cuanto: 10 },
      { sku: 'A4', kind: 'sobrante', en_vale: 6, recibido: 9, cuanto: 3 },
      { sku: 'Z9', kind: 'sobrante', en_vale: 0, recibido: 3, cuanto: 3 },
    ]);
  });

  it('un producto en dos renglones se compara por su suma; un renglón en cero o sin producto no es diferencia', () => {
    expect(diferenciasPorProducto([r(1, 'a1 ', 20), r(2, 'A1', 10), r(3, 'A5', 0), r(4, null, 0)], [{ sku: 'A1', cantidad: 30 }])).toEqual([]);
  });

  it('⛔ los decimales de Kepler no inventan una diferencia', () => {
    expect(diferenciasPorProducto([r(1, 'K', 40.32)], [{ sku: 'K', cantidad: 13.44 * 3 }])).toEqual([]);
  });

  it('el costo lleva los impuestos del vale, y sin costo no hay cero', () => {
    // 24 PZA por 100.00 con IVA 16 % e IEPS 8 % (Kepler los guarda en negativo): 124.00 / 24.
    const c = costoConImpuestos([
      { sku: 'A1', cantidad: 24, importe: 100, iva: '-16', ieps: '-8' },
      { sku: 'A2', cantidad: 10, importe: 50, iva: null, ieps: null },
      { sku: 'A3', cantidad: 10, importe: 0, iva: '-16', ieps: null },
    ]);
    expect(c.get('A1')).toBeCloseTo(124 / 24, 6);
    expect(c.get('A2')).toBe(5);
    expect(c.has('A3')).toBe(false);
  });

  it('el aviso lo dice en palabras', () => {
    expect(queNoCuadro({ faltan: 1, sobran: 0 })).toBe('falta 1 producto');
    expect(queNoCuadro({ faltan: 2, sobran: 1 })).toBe('faltan 2 productos y 1 llegó de más');
    expect(queNoCuadro({ faltan: 0, sobran: 3 })).toBe('3 llegaron de más');
  });
});

describe('[PQ.112.19] Lo que Compras puede decidir', () => {
  it('por lo que faltó se pide nota o se espera; lo que sobró se devuelve o se queda; el vale puede estar mal en los dos', () => {
    expect(decisionesPara('faltante')).toEqual(['nota_credito', 'entrega_pendiente', 'vale_mal']);
    expect(decisionesPara('sobrante')).toEqual(['devolucion', 'aceptar_sobrante', 'vale_mal']);
    expect(decisionesPara('otra cosa')).toEqual([]);
  });

  it('lo que queda por cumplir sigue abierto; «el vale está mal» no le cuenta en contra al proveedor', () => {
    expect((['nota_credito', 'devolucion', 'entrega_pendiente'] as const).map(estadoDeLaDecision)).toEqual(['claimed', 'claimed', 'claimed']);
    expect(estadoDeLaDecision('aceptar_sobrante')).toBe('accepted');
    expect(estadoDeLaDecision('vale_mal')).toBe('discarded');
    expect(textoDeCumplido('nota_credito')).toBe('Ya llegó la nota');
  });
});
