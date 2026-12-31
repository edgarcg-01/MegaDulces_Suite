import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { SwPush } from '@angular/service-worker';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AvisosTelefonoService } from './avisos-telefono.service';

/** `[PDV.DIS]` El permiso de los avisos en este teléfono: cada estado, y que sólo dice «prendidos» si la central lo guardó. */
const SUB = { toJSON: () => ({ endpoint: 'e' }) };
let registrados: unknown[];
function servicio(o: { permiso?: NotificationPermission; sub?: unknown; enabled?: boolean; pide?: () => Promise<unknown>; ua?: string } = {}) {
  registrados = [];
  vi.stubGlobal('Notification', { permission: o.permiso ?? 'default' });
  if (o.ua) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(o.ua);
  TestBed.configureTestingModule({ providers: [
    { provide: SwPush, useValue: { isEnabled: true, subscription: of(o.sub ?? null), requestSubscription: o.pide ?? (async () => SUB) } },
    { provide: HttpClient, useValue: { get: () => of({ publicKey: 'k', enabled: o.enabled ?? true }), post: (_: string, b: unknown) => { registrados.push(b); return of({ ok: true }); } } },
  ] });
  return TestBed.inject(AvisosTelefonoService);
}
afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('[PDV.DIS] avisos en este teléfono', () => {
  it('ya prendidos: los registra otra vez a nombre de quien entró', async () => {
    const s = servicio({ permiso: 'granted', sub: SUB }); await s.revisar();
    expect(s.estado()).toBe('prendidos'); expect(registrados).toEqual([{ subscription: { endpoint: 'e' } }]);
  });
  it('apagados, bloqueados y iPhone sin instalar se dicen distinto', async () => {
    let s = servicio(); await s.revisar(); expect(s.estado()).toBe('apagados'); expect(registrados).toEqual([]);
    TestBed.resetTestingModule(); s = servicio({ permiso: 'denied' }); await s.revisar(); expect(s.estado()).toBe('bloqueados');
    TestBed.resetTestingModule(); s = servicio({ ua: 'Mozilla/5.0 (iPhone)' }); await s.revisar(); expect(s.estado()).toBe('instalar');
  });
  it('prenderlos los registra; NEGATIVA: si la central los tiene apagados o el navegador falla, no dice que quedaron', async () => {
    let s = servicio(); await s.revisar(); await s.prender(); expect([s.estado(), registrados.length]).toEqual(['prendidos', 1]);
    TestBed.resetTestingModule(); s = servicio({ enabled: false }); await expect(s.prender()).rejects.toThrow(); expect(s.estado()).not.toBe('prendidos');
    TestBed.resetTestingModule(); s = servicio({ pide: async () => { throw new Error('x'); } }); await expect(s.prender()).rejects.toThrow(); expect(registrados).toEqual([]);
  });
});
