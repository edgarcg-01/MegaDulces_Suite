// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver la nota de `allocation.spec.ts`).
import { crucesDeCarga, diferenciasDeCarga, type RenglonContado } from './receiving-load';

/**
 * `[PQ.190]` R3 — Un producto que le sobra a un embarque y le falta a otro (anexo T §10.9, límite 2 de R1). Las diferencias
 * suman por producto y dicen que cuadra; el cierre es por vale y reclama lo que le falta al segundo.
 */
const r = (o: Partial<RenglonContado>): RenglonContado => ({
  sku: 'X', nombre: 'PALETA X', unidad: 'PZA', esperado: 0, recibido: 0, empaques: [], discrepa: false, embarque: '0000001', ...o,
});
const otro = (o: Partial<RenglonContado>): RenglonContado => r({ embarque: '0000002', ...o });

describe('crucesDeCarga', () => {
  it('⭐ el total cuadra y aun así a un embarque le sobra lo que al otro le falta', () => {
    const renglones = [r({ esperado: 20, recibido: 27 }), otro({ esperado: 16, recibido: 9 })];
    expect(diferenciasDeCarga(renglones)).toEqual({ diferencias: [], iguales: 1 });
    expect(crucesDeCarga(renglones)).toEqual([{
      sku: 'X', nombre: 'PALETA X', unidad: 'PZA',
      embarques: [{ embarque: '0000001', esperado: 20, contado: 27 }, { embarque: '0000002', esperado: 16, contado: 9 }],
    }]);
  });

  it('también cuando el total no cuadra: la diferencia dice 1 y el reclamo sería de 8', () => {
    const renglones = [r({ esperado: 20, recibido: 27 }), otro({ esperado: 16, recibido: 8 })];
    expect(diferenciasDeCarga(renglones).diferencias).toMatchObject([{ tipo: 'faltante', esperado: 36, contado: 35 }]);
    expect(crucesDeCarga(renglones)).toHaveLength(1);
  });

  it('si a los dos les falta, o a los dos les sobra, no hay cruce: ya lo dice la diferencia', () => {
    expect(crucesDeCarga([r({ esperado: 20, recibido: 10 }), otro({ esperado: 16, recibido: 9 })])).toEqual([]);
    expect(crucesDeCarga([r({ esperado: 20, recibido: 21 }), otro({ esperado: 16, recibido: 17 })])).toEqual([]);
    expect(crucesDeCarga([r({ esperado: 20, recibido: 27 }), otro({ esperado: 16, recibido: 16 })])).toEqual([]);
  });

  it('dos renglones del mismo producto en el MISMO embarque se suman antes de comparar', () => {
    expect(crucesDeCarga([r({ esperado: 12, recibido: 20 }), r({ esperado: 20, recibido: 12 })])).toEqual([]);
    const c = crucesDeCarga([r({ esperado: 12, recibido: 20 }), r({ esperado: 20, recibido: 19 }), otro({ esperado: 16, recibido: 9 })]);
    expect(c[0].embarques).toEqual([{ embarque: '0000001', esperado: 32, contado: 39 }, { embarque: '0000002', esperado: 16, contado: 9 }]);
  });

  it('lo que sobra de un producto no tapa lo que falta de otro, ni se mezclan unidades', () => {
    expect(crucesDeCarga([r({ esperado: 20, recibido: 27 }), otro({ sku: 'Y', esperado: 16, recibido: 9 })])).toEqual([]);
    expect(crucesDeCarga([r({ esperado: 20, recibido: 27 }), otro({ unidad: 'PAQ', esperado: 16, recibido: 9 })])).toEqual([]);
  });

  it('sólo nombra los embarques que no cuadran, y ordena por nombre', () => {
    const c = crucesDeCarga([
      r({ esperado: 20, recibido: 27 }), otro({ esperado: 16, recibido: 9 }), r({ embarque: '0000003', esperado: 5, recibido: 5 }),
      r({ sku: 'A', nombre: 'ARBOLITO', esperado: 1, recibido: 2 }), otro({ sku: 'A', nombre: null, esperado: 2, recibido: 1 }),
    ]);
    expect(c.map((x) => x.nombre)).toEqual(['ARBOLITO', 'PALETA X']);
    expect(c[1].embarques.map((e) => e.embarque)).toEqual(['0000001', '0000002']);
  });
});
