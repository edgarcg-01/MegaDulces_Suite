import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, throwError } from 'rxjs';
import { VisitProtocolService, seGuardaSinSenal } from './visit-protocol';
import { VendorService } from './vendor.service';
import { GeolocationService } from '../../core/services/geolocation.service';
import { OfflineDatabaseService } from '../../core/services/offline-database.service';
import { AuthService } from '../../core/services/auth.service';

/**
 * `[VTK.31]` Sin señal, la llegada y el «no pidió nada» NO se pierden: se guardan en el teléfono con la
 * hora del toque. Negativas: un error del SERVIDOR (500) no se disfraza de «guardado»; sin sesión no se
 * guarda nada a nombre de nadie.
 */
const SIN_RED = { status: 0 };

function montar(o: { checkIn?: unknown; finish?: unknown; usuario?: string | null; llegada?: { visitedAt: string } } = {}) {
  const guardadas: Array<Record<string, unknown>> = [];
  const api = {
    checkIn: vi.fn(() => (o.checkIn ? throwError(() => o.checkIn) : of({ id: 'v1', distance_m: 10 }))),
    finishVisit: vi.fn(() => (o.finish ? throwError(() => o.finish) : of({ id: 'v1' }))),
  };
  const db = {
    guardarVisitaDeRuta: vi.fn(async (v: Record<string, unknown>) => { guardadas.push(v); return v; }),
    llegadaPendiente: vi.fn(async () => o.llegada),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: VendorService, useValue: api },
      { provide: GeolocationService, useValue: { supported: false } },
      { provide: OfflineDatabaseService, useValue: db },
      { provide: AuthService, useValue: { user: () => (o.usuario === null ? null : { sub: o.usuario ?? 'u1' }) } },
    ],
  });
  return { svc: TestBed.inject(VisitProtocolService), api, db, guardadas };
}

describe('VisitProtocolService sin señal', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('con señal: registra en el servidor y no guarda nada en el teléfono', async () => {
    const { svc, guardadas } = montar();
    const r = await svc.registerArrival('c1', { lat: 20.1, lng: -102.1, at: Date.now() });
    expect(r.queued).toBeFalsy();
    expect(guardadas).toEqual([]);
  });

  it('⭐ sin señal: la llegada queda guardada con la hora del toque y el GPS', async () => {
    const { svc, guardadas } = montar({ checkIn: SIN_RED });
    const antes = Date.now();
    const r = await svc.registerArrival('c1', { lat: 20.1, lng: -102.1, at: Date.now() });
    expect(r.queued).toBe(true);
    expect(guardadas).toHaveLength(1);
    expect(guardadas[0]).toMatchObject({ userId: 'u1', customerId: 'c1', tipo: 'llegada', latitude: 20.1, longitude: -102.1 });
    expect(Date.parse(String(guardadas[0]['visitedAt']))).toBeGreaterThanOrEqual(antes - 5);
  });

  it('se agotó la espera (15 s) cuenta como sin señal', async () => {
    const { svc, guardadas } = montar({ checkIn: Object.assign(new Error('Timeout has occurred'), { name: 'TimeoutError' }) });
    expect((await svc.registerArrival('c1')).queued).toBe(true);
    expect(guardadas).toHaveLength(1);
  });

  it('NEGATIVA: un 500 del servidor NO se disfraza de «guardado»: se lanza', async () => {
    const { svc, guardadas } = montar({ checkIn: { status: 500, error: { message: 'boom' } } });
    await expect(svc.registerArrival('c1')).rejects.toMatchObject({ status: 500 });
    expect(guardadas).toEqual([]);
  });

  it('NEGATIVA: sin sesión no guarda nada a nombre de nadie', async () => {
    const { svc, guardadas } = montar({ checkIn: SIN_RED, usuario: null });
    await expect(svc.registerArrival('c1')).rejects.toBeTruthy();
    expect(guardadas).toEqual([]);
  });

  it('⭐ «no pidió nada» sin señal: se guarda y cierra LA llegada guardada (su hora)', async () => {
    const { svc, guardadas } = montar({ finish: SIN_RED, llegada: { visitedAt: '2026-11-23T16:00:00.000Z' } });
    const r = await firstValueFrom(svc.closeWithoutOrder('c1', 'cerrado', ' estaba cerrado '));
    expect(r.queued).toBe(true);
    expect(guardadas[0]).toMatchObject({
      tipo: 'cierre',
      customerId: 'c1',
      noSaleReason: 'cerrado',
      notes: 'estaba cerrado',
      visitedAt: '2026-11-23T16:00:00.000Z',
    });
    expect(typeof guardadas[0]['endedAt']).toBe('string');
  });

  it('NEGATIVA: «no pidió nada» con error del servidor se lanza (no se guarda)', async () => {
    const { svc, guardadas } = montar({ finish: { status: 400, error: { message: 'no_sale_reason inválido' } } });
    await expect(firstValueFrom(svc.closeWithoutOrder('c1', 'cerrado', ''))).rejects.toMatchObject({ status: 400 });
    expect(guardadas).toEqual([]);
  });
});

describe('seGuardaSinSenal', () => {
  it('sin red, 504 sin mensaje o espera agotada sí; un 500 o 400 no', () => {
    expect(seGuardaSinSenal({ status: 0 })).toBe(true);
    expect(seGuardaSinSenal({ status: 504 })).toBe(true);
    expect(seGuardaSinSenal({ name: 'TimeoutError' })).toBe(true);
    expect(seGuardaSinSenal({ status: 500, error: { message: 'x' } })).toBe(false);
    expect(seGuardaSinSenal({ status: 400 })).toBe(false);
  });
});
