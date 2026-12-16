import { TestBed } from '@angular/core/testing';
import { posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { HttpClient } from '@angular/common/http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InventoryOfflineService, type CapturaEnCola } from './inventory-offline.service';
import { OfflineDatabaseService, type InventoryScanPending } from './offline-database.service';

/**
 * ⭐ `[ICR.R2d]` (D16) **«No hay» sin red llega marcado.** La captura se guarda en el teléfono con su marca y, al subir,
 * el servidor la recibe (`none_found: true`). Sin la marca, al subir sería un 0 más: lo que D16 quiere dejar atrás.
 *
 * Y la conexión con Contar, leída del fuente (la pantalla entera no se monta en una prueba): el botón de la pieza llama
 * a `anotarNoHay`, que pasa por el mismo `queueScan` con la marca, y un 0 tecleado se frena antes de la cola.
 */

/** Un Dexie mínimo: lo que `queueScan` y `flush` usan. */
function dobleDeDexie() {
  const tabla = new Map<string, InventoryScanPending>();
  const porLlave = () => [...tabla.values()].sort((a, b) => (a.scan_uuid < b.scan_uuid ? -1 : 1));
  const inventoryScans = {
    toArray: async () => porLlave().map((f) => ({ ...f })),
    get: async (k: string) => { const f = tabla.get(k); return f ? { ...f } : undefined; },
    update: async (k: string, c: Partial<InventoryScanPending>) => { const f = tabla.get(k); if (!f) return 0; tabla.set(k, { ...f, ...c }); return 1; },
    put: async (f: InventoryScanPending) => { tabla.set(f.scan_uuid, { ...f }); return f.scan_uuid; },
    delete: async (k: string) => { tabla.delete(k); },
    bulkDelete: async (ks: string[]) => { ks.forEach((k) => tabla.delete(k)); },
    clear: async () => { tabla.clear(); },
    where: () => ({ equals: (v: string) => ({ toArray: async () => porLlave().filter((f) => f.count_id === v), delete: async () => undefined }) }),
  };
  const inventoryCatalog = { where: () => ({ equals: () => ({ toArray: async () => [] }) }) };
  const transaction = async <T>(_m: string, _t: unknown, fn: () => Promise<T>): Promise<T> => fn();
  return { db: { inventoryScans, inventoryCatalog, transaction }, tabla };
}

describe('[ICR.R2d] la cola sin conexión lleva «No hay» marcado', () => {
  beforeEach(() => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  const montar = () => {
    const doble = dobleDeDexie();
    const post = vi.fn((_url: string, _body: Record<string, unknown>) => of({}));
    TestBed.configureTestingModule({ providers: [{ provide: OfflineDatabaseService, useValue: doble.db }, { provide: HttpClient, useValue: { post } }] });
    return { svc: TestBed.inject(InventoryOfflineService), doble, post };
  };

  it('«No hay» se guarda marcado y sube con la marca; un 0 sin marca sube sin ella', async () => {
    const { svc, doble, post } = montar();
    await svc.queueScan({ scan_uuid: 'a', count_id: 'folio-1', product_id: 'p-1', quantity: 0, capture_pass: 1, capture_kind: 'add', none_found: true });
    await svc.queueScan({ scan_uuid: 'b', count_id: 'folio-1', product_id: 'p-2', quantity: 0, capture_pass: 1, capture_kind: 'add' });
    expect((doble.tabla.get('a') as CapturaEnCola).none_found).toBe(true);
    expect((doble.tabla.get('b') as CapturaEnCola).none_found).toBeUndefined();
    await svc.flush();
    const cuerpos = post.mock.calls.map((c) => c[1] as Record<string, unknown>);
    expect(cuerpos.find((b) => b['scan_uuid'] === 'a')).toMatchObject({ quantity: 0, capture_kind: 'add', none_found: true, product_id: 'p-1' });
    expect(cuerpos.find((b) => b['scan_uuid'] === 'b')).not.toHaveProperty('none_found');
  });
});

describe('[ICR.R2d] Contar conecta «No hay» (fuente)', () => {
  const fuente = readFileSync(join(__dirname, '../../modules/comercial/pages/comercial-inventory-count.component.ts'), 'utf8');
  const submit = fuente.slice(posicionDe(fuente, '  async submit() {'), posicionDe(fuente, '  async submit() {') + 9000);

  it('el botón de la pieza llama a anotarNoHay, que no corre con «Corregir» ni a media mixta', () => {
    expect(fuente).toContain('(noHay)="anotarNoHay()"');
    expect(fuente).toMatch(/anotarNoHay\(\): void \{\n\s+if \(this\.submitting\(\) \|\| this\.corrigiendo\(\) \|\| this\.partesAnteriores\(\)\.length\) return;/);
  });

  it('submit lee el pedido antes de cualquier salida, manda 0 con la marca y frena el 0 tecleado', () => {
    expect(submit.indexOf('const noHay = this.noHayPedido;')).toBeLessThan(submit.indexOf('if (this.anaquelPorConfirmar()'));
    expect(submit).toContain('const quantity = noHay ? 0 :');
    expect(submit).toContain('...(noHay ? { none_found: true } : {}),');
    expect(submit).toMatch(/if \(!noHay && !cuerpoMixta && quantity === 0 && !this\.corrigiendo\(\)\) \{/);
    // El freno del 0 va ANTES de la cola: un 0 tecleado nunca llega a queueScan.
    expect(submit.indexOf('quantity === 0 && !this.corrigiendo()')).toBeLessThan(submit.indexOf('await this.offline.queueScan('));
  });
});
