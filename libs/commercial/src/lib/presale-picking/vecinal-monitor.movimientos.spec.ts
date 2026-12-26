import type { PresaleReviewResult } from '@megadulces/contracts';
import { movimientosDeCaja } from './vecinal-monitor.engine';

/**
 * `[MCP.77]` D2: lo que la caja cambió de un pedido, como lo lee el Monitoreo vecinal. Se prueba lo que antes se
 * confundía (quitar contra no hubo) y lo que no se veía (el cambio y lo agregado), con su motivo en palabras.
 */
const linea = (x: Partial<PresaleReviewResult['lines'][number]>): PresaleReviewResult['lines'][number] => ({
  key: 'k', product_name: 'Bol amarillo', unit: 'PZA', ordered: 10, picked: 10, final: 10, returned: 0, resolution: 'bien', ...x,
});

describe('movimientosDeCaja', () => {
  it('sin revisión o con todo bien, no hay movimientos', () => {
    expect(movimientosDeCaja(null)).toEqual([]);
    expect(movimientosDeCaja({ lines: [linea({})], total_before: 1, total_after: 1 })).toEqual([]);
  });

  it('«quitó» no se confunde con «no hubo», y el motivo sale en palabras', () => {
    const r: PresaleReviewResult = {
      total_before: 1, total_after: 1,
      lines: [
        linea({ key: 'a', final: 0, returned: 10, counted: 10, removed: true, resolution: 'devuelto', reason: 'lo_pidio_quitar' }),
        linea({ key: 'b', product_name: 'Chicle', picked: 6, final: 6, resolution: 'no_hubo', reason: 'no_venia' }),
      ],
    };
    expect(movimientosDeCaja(r)).toEqual([
      expect.objectContaining({ kind: 'quito', product_name: 'Bol amarillo', quantity: 10, reason: 'Lo pidió quitar el vendedor o el cliente' }),
      expect.objectContaining({ kind: 'no_hubo', product_name: 'Chicle', quantity: 4, reason: 'No venía en el carrito' }),
    ]);
  });

  it('completó, devolvió y se quedó con lo de más, con cuánto', () => {
    const r: PresaleReviewResult = {
      total_before: 1, total_after: 1,
      lines: [
        linea({ key: 'a', picked: 7, final: 10, resolution: 'completo' }),
        linea({ key: 'b', picked: 12, final: 10, returned: 2, resolution: 'devuelto' }),
        linea({ key: 'c', picked: 12, final: 12, resolution: 'de_mas' }),
      ],
    };
    expect(movimientosDeCaja(r).map((m) => [m.kind, m.quantity])).toEqual([['completo', 3], ['devolvio', 2], ['de_mas', 2]]);
  });

  it('el cambio (bol amarillo → bol rosa) sale como cambio con el motivo del faltante, no también como «no hubo»', () => {
    const r: PresaleReviewResult = {
      total_before: 1, total_after: 1,
      lines: [linea({ key: 'a', final: 0, resolution: 'no_hubo', reason: 'equivocado' })],
      substitutes: [{ for_key: 'a', for_product_name: 'Bol amarillo', product_id: 'p', product_name: 'Bol rosa', quantity: 10, unit: 'PZA', line_total: 50 }],
    };
    expect(movimientosDeCaja(r)).toEqual([
      { kind: 'cambio', product_name: 'Bol rosa', quantity: 10, unit: 'PZA', for_product_name: 'Bol amarillo', reason: 'Venía otro producto o presentación', reason_note: null },
    ]);
  });

  it('lo agregado sale con su motivo; un motivo desconocido se muestra tal cual, no se inventa', () => {
    const r: PresaleReviewResult = {
      total_before: 1, total_after: 1, lines: [],
      added: [
        { product_id: 'p', product_name: 'Gomita', quantity: 2, unit: 'PAQ', line_total: 30, reason: 'cliente_lo_pidio' },
        { product_id: 'q', product_name: 'Paleta', quantity: 1, unit: 'CJA', line_total: 90, reason: 'raro', reason_note: 'nota' },
      ],
    };
    expect(movimientosDeCaja(r)).toEqual([
      expect.objectContaining({ kind: 'agrego', product_name: 'Gomita', reason: 'El cliente lo pidió al recoger', reason_note: null }),
      expect.objectContaining({ kind: 'agrego', product_name: 'Paleta', reason: 'raro', reason_note: 'nota' }),
    ]);
  });

  it('una revisión vieja sin motivo dice null, no un motivo inventado', () => {
    const r: PresaleReviewResult = { total_before: 1, total_after: 1, lines: [linea({ final: 8, resolution: 'no_hubo' })] };
    expect(movimientosDeCaja(r)[0]).toMatchObject({ kind: 'no_hubo', quantity: 2, reason: null });
  });
});
