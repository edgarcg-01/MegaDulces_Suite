import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InventoryOfflineService, type CapturaEnCola } from './inventory-offline.service';
import { OfflineDatabaseService, type InventoryScanPending } from './offline-database.service';
import { AuthService } from './auth.service';

/**
 * ⛔ `[ICR.R4b]` (D37, D38) **La cola con dueño.** En un teléfono compartido, las capturas sin subir de una persona
 * se subían con la sesión de la siguiente, y el servidor se las atribuía a ella (atribuye a quien manda la petición).
 *
 * - D37: una captura con dueño sólo sube con la sesión de su dueño; mientras, se cuenta aparte y no en lo de quien
 *   tiene la sesión.
 * - D38: una captura de antes, sin dueño, sube como siempre con la sesión abierta.
 *
 * El valor esperado sale de las decisiones firmadas (D37/D38, 2026-12-15), no del código.
 */

function dobleDeDexie(filas: InventoryScanPending[]) {
  const tabla = new Map(filas.map((f) => [f.scan_uuid, { ...f }]));
  const porLlave = () => [...tabla.values()].sort((a, b) => (a.scan_uuid < b.scan_uuid ? -1 : a.scan_uuid > b.scan_uuid ? 1 : 0));
  const inventoryScans = {
    toArray: async () => porLlave().map((f) => ({ ...f })),
    get: async (k: string) => { const f = tabla.get(k); return f ? { ...f } : undefined; },
    update: async (k: string, cambios: Partial<InventoryScanPending>) => {
      const f = tabla.get(k);
      if (!f) return 0;
      tabla.set(k, { ...f, ...cambios });
      return 1;
    },
    put: async (f: InventoryScanPending) => { tabla.set(f.scan_uuid, { ...f }); return f.scan_uuid; },
    delete: async (k: string) => { tabla.delete(k); },
    where: (_campo: string) => ({
      equals: (v: string) => ({ toArray: async () => porLlave().filter((f) => f.count_id === v).map((f) => ({ ...f })) }),
    }),
  };
  const inventoryCatalog = {
    where: (_campo: string) => ({ equals: (_v: string) => ({ toArray: async () => [] }) }),
  };
  const transaction = async <T>(_modo: string, _tabla: unknown, fn: () => Promise<T>): Promise<T> => fn();
  return { db: { inventoryScans, inventoryCatalog, transaction }, tabla };
}

const captura = (scan_uuid: string, extra: Partial<CapturaEnCola> = {}): CapturaEnCola => ({
  scan_uuid, count_id: 'folio-1', product_id: 'p-1', barcode: null, quantity: 8,
  capture_pass: 1, client_ts: '2026-12-15T10:00:00Z', sincronizado: false,
  intentos_fallidos: 0, ultimo_intento: '', estado: 'pendiente', capture_kind: 'add', ...extra,
});

function montar(filas: InventoryScanPending[], sesion: string | null) {
  const doble = dobleDeDexie(filas);
  const post = vi.fn((_url: string, _body: { scan_uuid: string }) => of({}));
  const user = signal<{ sub: string } | null>(sesion ? { sub: sesion } : null);
  TestBed.configureTestingModule({
    providers: [
      { provide: OfflineDatabaseService, useValue: doble.db },
      { provide: HttpClient, useValue: { post } },
      { provide: AuthService, useValue: { user } },
    ],
  });
  const svc = TestBed.inject(InventoryOfflineService);
  const enviadas = () => post.mock.calls.map((c) => (c[1] as { scan_uuid: string }).scan_uuid);
  return { svc, doble, post, user, enviadas };
}

afterEach(() => TestBed.resetTestingModule());

describe('[ICR.R4b] la cola con dueño (D37, D38)', () => {
  it('la captura guarda a su dueño: el `sub` de la sesión que la anotó', async () => {
    const { svc, doble } = montar([], 'persona-b');
    await svc.queueScan({ scan_uuid: 'nueva', count_id: 'folio-1', product_id: 'p-1', quantity: 3, capture_pass: 1, capture_kind: 'add' });
    expect((doble.tabla.get('nueva') as CapturaEnCola).owner_id).toBe('persona-b');
  });

  it('⛔ D37: con la sesión de B, sube lo de B y NO lo de A; lo de A se cuenta aparte y no en lo de B', async () => {
    const { svc, doble, enviadas } = montar([
      captura('de-a', { owner_id: 'persona-a' }),
      captura('de-b', { owner_id: 'persona-b' }),
    ], 'persona-b');
    await svc.flush();
    expect(enviadas()).toEqual(['de-b']);
    expect(doble.tabla.get('de-a')!.sincronizado, 'la de A sigue en el teléfono').toBe(false);
    expect(doble.tabla.get('de-b')!.sincronizado).toBe(true);
    expect(svc.deOtraPersona()).toBe(1);
    expect(svc.pending(), 'la de A no es «sin subir» de B: no va a subir con su sesión').toBe(0);
    // Las listas del folio son de quien tiene la sesión.
    expect((await svc.sinEntrarFor('folio-1')).map((s) => s.scan_uuid)).toEqual([]);
    expect((await svc.resumenDelFolio('folio-1')).total).toBe(1);
  });

  it('D37: cuando A vuelve a entrar en ese teléfono, su captura sube con su sesión', async () => {
    const { svc, doble, user, enviadas } = montar([captura('de-a', { owner_id: 'persona-a' })], 'persona-b');
    await svc.flush();
    expect(enviadas()).toEqual([]);
    user.set({ sub: 'persona-a' });
    await svc.flush();
    expect(enviadas()).toEqual(['de-a']);
    expect(doble.tabla.get('de-a')!.sincronizado).toBe(true);
    expect(svc.deOtraPersona()).toBe(0);
  });

  it('CONTROL — D38: una captura de antes, sin dueño, sube como siempre con la sesión abierta (igual que en main)', async () => {
    const { svc, enviadas } = montar([captura('vieja')], 'persona-b');
    await svc.flush();
    expect(enviadas()).toEqual(['vieja']);
  });

  it('⛔ D37: la consulta de «¿ya le puso nombre el supervisor?» tampoco reenvía un escaneo de otra persona', async () => {
    const { svc, enviadas } = montar([
      captura('ambiguo-a', { owner_id: 'persona-a', estado: 'ambiguo', product_id: null, barcode: '7501' }),
      captura('ambiguo-b', { owner_id: 'persona-b', estado: 'ambiguo', product_id: null, barcode: '7502' }),
    ], 'persona-b');
    await svc.consultarNombradasPorElSupervisor('folio-1');
    expect(enviadas()).toEqual(['ambiguo-b']);
  });

  it('sin sesión (o sin AuthService), lo que tiene dueño no sale y lo de antes sigue como siempre', async () => {
    const { svc, enviadas } = montar([captura('de-a', { owner_id: 'persona-a' }), captura('vieja')], null);
    await svc.flush();
    expect(enviadas()).toEqual(['vieja']);
    expect(svc.deOtraPersona()).toBe(1);
  });
});
