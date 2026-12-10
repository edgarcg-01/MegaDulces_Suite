/**
 * ⛔ `[ICR.PB.4]` (segunda auditoría de la cadena del preconteo) **Después de «Deshacer», el foco vuelve al campo del
 * lector ANTES de subir.** La prueba de `[ICR.MOVIL.1]` leía el fuente (que el `finally` lo tuviera) y el foco llegaba
 * después de `await flush()`: con mala señal, mientras subía, el siguiente escaneo caía en el botón y se perdía.
 *
 * Ésta ejerce el COMPORTAMIENTO: corre `deshacerUltima` con dobles y deja el `flush` colgado. Si el foco no llegó
 * mientras cuelga, falla.
 */
import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { ComercialInventoryCountComponent } from './comercial-inventory-count.component';

function armar() {
  let soltarFlush: (v: { synced: number; discarded: number; rejected: number }) => void = () => undefined;
  const orden: string[] = [];
  const fake = {
    deshaciendo: signal<string | null>(null),
    capturasPropias: signal<{ scan_uuid: string; deshecha?: boolean }[]>([{ scan_uuid: 's1' }]),
    offline: {
      quitarSiNoSubio: vi.fn(async () => false),
      queueScan: vi.fn(async () => undefined),
      newScanUuid: () => 'nuevo',
      flush: vi.fn(() => {
        orden.push('flush');
        return new Promise((r) => (soltarFlush = r));
      }),
    },
    toast: { add: vi.fn() },
    focusCode: vi.fn(() => orden.push('foco')),
    refreshProgress: vi.fn(),
    refreshDiscarded: vi.fn(),
    refrescarResumen: vi.fn(),
    refreshAmbiguos: vi.fn(),
  };
  const fila = {
    ultima: { scan_uuid: 's1', count_id: 'c1', product_id: 'p1', barcode: null, cantidad: 3, unit: 'PZA', aisle_id: 'a1', capture_pass: 1, nombre: 'Paleta', sku: 'X1' },
  };
  return { fake, fila, orden, soltar: () => soltarFlush({ synced: 1, discarded: 0, rejected: 0 }) };
}

const deshacer = (ComercialInventoryCountComponent.prototype as unknown as { deshacerUltima(this: unknown, f: unknown): Promise<void> }).deshacerUltima;

describe('⛔ [ICR.PB.4] «Deshacer» devuelve el foco antes de subir', () => {
  it('con el envío colgado (mala señal), el foco ya volvió al campo del lector', async () => {
    const { fake, fila, orden, soltar } = armar();
    const p = deshacer.call(fake, fila);
    await vi.waitFor(() => expect(fake.offline.flush).toHaveBeenCalled());
    // El flush sigue colgado: el foco tiene que haber llegado ya.
    expect(orden).toEqual(['foco', 'flush']);
    soltar();
    await p;
    expect(fake.deshaciendo()).toBeNull();
  });

  it('NEGATIVA de control: sin foco antes del envío, el orden delata la espera', async () => {
    // El mismo arnés con un método que hace lo de antes (flush, y el foco hasta el final) da el orden contrario.
    const { fake, orden, soltar } = armar();
    const antes = async function (this: typeof fake) {
      try {
        await this.offline.flush();
      } finally {
        this.focusCode();
      }
    };
    const p = antes.call(fake);
    await vi.waitFor(() => expect(fake.offline.flush).toHaveBeenCalled());
    expect(orden).toEqual(['flush']);
    soltar();
    await p;
    expect(orden).toEqual(['flush', 'foco']);
  });
});
