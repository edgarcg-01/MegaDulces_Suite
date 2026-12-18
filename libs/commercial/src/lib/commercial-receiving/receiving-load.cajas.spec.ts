import { describe, expect, it } from 'vitest';
import { llaveDeEtiquetasDeCarga } from '@megadulces/contracts';
import { caducidadesPedidas, lasCajas } from './receiving-load.service';

// `[PQ.199]` Anexo T.8: qué cajas de la carga hay que etiquetar al cerrar, y las caducidades que se piden para eso.
const fila = (sku: string, peldano: string, qty: number, mas: { box_id?: string | null; session_id?: string; nombre?: string | null } = {}) =>
  ({ session_id: 'v1', sku, peldano, qty_units: String(qty), box_id: null, nombre: null, ...mas }) as never;

describe('[PQ.199] lasCajas', () => {
  it('la caja contada por el código de su producto se etiqueta; la que trae etiqueta y la pieza suelta no', () => {
    const r = lasCajas([
      fila('98a025', 'tres', 1, { nombre: 'PALETA' }),
      fila('98A025 ', 'tres', 2),
      fila('98B705', 'tres', 1, { box_id: 'b1' }),
      fila('98B705', 'tres', 1, { box_id: 'b2' }),
      fila('77C001', 'uno', 30),
    ]);
    expect(r).toEqual({ to_label: [{ sku: '98A025', name: 'PALETA', boxes: 3 }], labeled_boxes: 2 });
  });

  it('menos de una caja entera no pide etiqueta', () => {
    expect(lasCajas([fila('98A025', 'tres', 0.5)]).to_label).toEqual([]);
  });

  it('⛔ lo que ya se etiquetó al cerrar su vale no se vuelve a pedir; el mismo producto en otro vale, sí', () => {
    const ya = new Set([llaveDeEtiquetasDeCarga('v1', '98A025')]);
    const r = lasCajas([fila('98A025', 'tres', 2), fila('98A025', 'tres', 1, { session_id: 'v2' })], ya);
    expect(r.to_label).toEqual([{ sku: '98A025', name: null, boxes: 1 }]);
  });
});

describe('[PQ.199] caducidadesPedidas', () => {
  const hoy = '2026-12-17';
  const por = [{ sku: '98A025', name: 'PALETA', boxes: 3 }];

  it('cada producto trae su caducidad, o «no caduca»', () => {
    expect(caducidadesPedidas([{ sku: ' 98a025', expiry: '2027-08-01' }], por, hoy)).toEqual(new Map([['98A025', '2027-08-01']]));
    expect(caducidadesPedidas([{ sku: '98A025', expiry: null }], por, hoy)).toEqual(new Map([['98A025', null]]));
  });

  it('⛔ sin la caducidad de un producto por etiquetar no se cierra, y dice cuál', () => {
    expect(() => caducidadesPedidas([], por, hoy)).toThrow(/PALETA/);
    expect(() => caducidadesPedidas(undefined, por, hoy)).toThrow();
  });

  it('⛔ una fecha que no es fecha, o de un mes ya pasado, se rechaza; el mes en curso vale', () => {
    expect(() => caducidadesPedidas([{ sku: '98A025', expiry: '01/08/2027' }], por, hoy)).toThrow(/no es una fecha/);
    expect(() => caducidadesPedidas([{ sku: '98A025', expiry: '2026-11-30' }], por, hoy)).toThrow(/ya pasó/);
    expect(caducidadesPedidas([{ sku: '98A025', expiry: '2026-12-01' }], por, hoy).get('98A025')).toBe('2026-12-01');
  });

  it('sin nada por etiquetar no pide nada', () => {
    expect(caducidadesPedidas(undefined, [], hoy).size).toBe(0);
  });
});
