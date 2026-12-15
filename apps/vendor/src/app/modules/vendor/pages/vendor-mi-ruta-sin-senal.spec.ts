// `[VTK.24]` «Mi ruta» sin señal: la copia del teléfono, diciendo de qué hora es.
//
// Lo que importa: (1) con señal se guarda la copia (cartera + pedidos de hoy, los dos o ninguno), con
// la llave de la vendedora en sesión; (2) sin señal y con copia de hoy, se ve la lista y la hora de la
// copia; (3) sin copia, o con una de otro día, el error de siempre (y de cuál día es); (4) un error del
// servidor que NO es falta de señal no se tapa con la copia.
import { TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { ConnectivityService } from '../../../core/services/connectivity.service';
import { MessageService } from 'primeng/api';
import { of, throwError, type Observable } from 'rxjs';
import { VendorService } from '../vendor.service';
import { RouteDayService, horaMx } from '../route-day.service';
import { AuthService } from '../../../core/services/auth.service';
import { GeolocationService } from '../../../core/services/geolocation.service';
import { OfflineDatabaseService } from '../../../core/services/offline-database.service';
import { VendorRouteHomeComponent } from './vendor-route-home.component';
import { fechaCorta } from '../mi-ruta-copia';

const CARTERA = [{ id: 'c1', code: 'C1', name: 'ABARROTES DEMO', visited_today: false, pending_count: 0 }];
const SIN_SENAL = { status: 0 };

async function montar(opc: {
  home?: () => Observable<unknown>;
  hoy?: () => Observable<unknown>;
  copia?: { datos: unknown; ultima_sincronizacion: string } | undefined;
  /** `[VTK.32]` Un ConnectivityService de mentira (señales que la prueba mueve). */
  conn?: unknown;
}) {
  const vendor = {
    home: vi.fn(opc.home ?? (() => of(CARTERA))),
    myOrdersToday: vi.fn(opc.hoy ?? (() => of([]))),
    dayPickState: vi.fn(() => of(null)),
    nearbyCustomers: vi.fn(() => of([])),
  };
  const db = {
    guardarCopiaMiRuta: vi.fn(async () => undefined),
    getCopiaMiRuta: vi.fn(async () => opc.copia),
  };
  await TestBed.configureTestingModule({
    imports: [VendorRouteHomeComponent],
    providers: [
      provideRouter([]),
      MessageService,
      { provide: VendorService, useValue: vendor },
      { provide: RouteDayService, useValue: { today: vi.fn(() => of(null)) } },
      { provide: GeolocationService, useValue: { supported: false } },
      { provide: AuthService, useValue: { user: () => ({ sub: 'u1', username: 'Rosa' }) } },
      { provide: OfflineDatabaseService, useValue: db },
      ...(opc.conn ? [{ provide: ConnectivityService, useValue: opc.conn }] : []),
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(VendorRouteHomeComponent);
  fix.detectChanges();
  for (let i = 0; i < 4; i++) {
    await new Promise<void>((r) => setTimeout(r, 0));
    fix.detectChanges();
  }
  const el = fix.nativeElement as HTMLElement;
  const texto = () => el.textContent?.replace(/\s+/g, ' ') ?? '';
  return { fix, el, texto, vendor, db };
}

describe('Mi ruta · [VTK.24] sin señal usa la copia del teléfono y dice de cuándo es', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ con señal: guarda la copia (cartera y pedidos de hoy) con la llave de la vendedora', async () => {
    const pedidos = [{ id: 'o1', customer_id: 'c1' }];
    const { db, texto } = await montar({ hoy: () => of(pedidos) });
    expect(db.guardarCopiaMiRuta).toHaveBeenCalledWith('u1', { home: CARTERA, today: pedidos });
    expect(texto()).not.toContain('Sin señal');
  });

  it('⛔ [negativa] con señal pero sin poder leer los pedidos de hoy: NO guarda copia (sería afirmar «sin pedidos»)', async () => {
    const { db } = await montar({ hoy: () => throwError(() => ({ status: 500 })) });
    expect(db.guardarCopiaMiRuta).not.toHaveBeenCalled();
  });

  it('⭐ sin señal y con copia de hoy: se ve la lista y la hora de la copia, sin error', async () => {
    const al = new Date(Date.now() - 60_000).toISOString();
    const { texto, db } = await montar({
      home: () => throwError(() => SIN_SENAL),
      copia: { datos: { home: CARTERA, today: [] }, ultima_sincronizacion: al },
    });
    expect(db.getCopiaMiRuta).toHaveBeenCalledWith('u1');
    expect(texto()).toContain(`Sin señal: es tu ruta como estaba a las ${horaMx(al)}`);
    expect(texto()).toContain('ABARROTES DEMO');
    expect(texto()).not.toContain('No se pudo cargar tu ruta');
  });

  it('⛔ [negativa] sin señal y sin copia: el error de siempre', async () => {
    const { texto } = await montar({ home: () => throwError(() => SIN_SENAL), copia: undefined });
    expect(texto()).toContain('No se pudo cargar tu ruta');
    expect(texto()).not.toContain('ABARROTES DEMO');
  });

  it('⭐ sin señal y copia de otro día: no es la ruta de hoy, se ve SÓLO como historial (nada se toca)', async () => {
    const ayer = new Date(Date.now() - 36 * 3600_000).toISOString();
    const { texto, el } = await montar({
      home: () => throwError(() => SIN_SENAL),
      copia: { datos: { home: CARTERA, today: [] }, ultima_sincronizacion: ayer },
    });
    expect(texto()).toContain('No se pudo cargar tu ruta');
    expect(texto()).toContain(`Historial: tu ruta del ${fechaCorta(ayer)}, guardada a las ${horaMx(ayer)}`);
    const historial = el.querySelector('section.hist') as HTMLElement;
    expect(historial.textContent).toContain('ABARROTES DEMO');
    // De sólo lectura: el cliente no es un botón en ningún lado de la pantalla, ni hay controles en el historial.
    const botones = Array.from(el.querySelectorAll('button')).map((b) => b.textContent ?? '');
    expect(botones.some((t) => t.includes('ABARROTES DEMO'))).toBe(false);
    expect(historial.querySelectorAll('button, a, input').length).toBe(0);
    // No se hace pasar por la ruta de hoy: no aparece el aviso de la copia de hoy.
    expect(texto()).not.toContain('Sin señal: es tu ruta como estaba');
  });

  it('⛔ [negativa] con la copia de HOY no hay historial (es la ruta, con su hora)', async () => {
    const { el } = await montar({
      home: () => throwError(() => SIN_SENAL),
      copia: { datos: { home: CARTERA, today: [] }, ultima_sincronizacion: new Date().toISOString() },
    });
    expect(el.querySelector('section.hist')).toBeNull();
  });

  it('al volver la señal y recargar, el historial se va y queda la ruta de hoy', async () => {
    const ayer = new Date(Date.now() - 36 * 3600_000).toISOString();
    let conSenal = false;
    const { fix, el, texto } = await montar({
      home: () => (conSenal ? of(CARTERA) : throwError(() => SIN_SENAL)),
      copia: { datos: { home: CARTERA, today: [] }, ultima_sincronizacion: ayer },
    });
    expect(el.querySelector('section.hist')).not.toBeNull();
    conSenal = true;
    fix.componentInstance.load();
    for (let i = 0; i < 4; i++) {
      await new Promise<void>((r) => setTimeout(r, 0));
      fix.detectChanges();
    }
    expect(el.querySelector('section.hist')).toBeNull();
    expect(texto()).not.toContain('No se pudo cargar tu ruta');
  });

  it('⛔ [negativa] con señal no hay historial', async () => {
    const { el } = await montar({});
    expect(el.querySelector('section.hist')).toBeNull();
  });

  it('⛔ [negativa] un error del servidor (500) no se tapa con la copia', async () => {
    const { texto, db } = await montar({
      home: () => throwError(() => ({ status: 500, error: { message: 'boom' } })),
      copia: { datos: { home: CARTERA, today: [] }, ultima_sincronizacion: new Date().toISOString() },
    });
    expect(db.getCopiaMiRuta).not.toHaveBeenCalled();
    expect(texto()).toContain('No se pudo cargar tu ruta');
  });
});

describe('Mi ruta · [VTK.32] se pone al corriente sola al volver la señal', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** Un ConnectivityService de mentira cuyas señales mueve la prueba. */
  function conexion(enLinea: boolean) {
    const online = signal(enLinea);
    const ultimaSubida = signal(0);
    return { online, ultimaSubida, offline: computed(() => !online()), isOnline: () => online(), marcarSubida: () => ultimaSubida.set(Date.now()) };
  }
  async function asentar(fix: { detectChanges: () => void }, ms = 0) {
    for (let i = 0; i < 4; i++) {
      fix.detectChanges();
      await new Promise<void>((r) => setTimeout(r, i === 0 ? ms : 0));
    }
    fix.detectChanges();
  }

  it('⭐ de sin señal a con señal: se refresca sola, y una vez más al terminar la subida — sin bucle', async () => {
    const conn = conexion(false);
    let sinRed = true;
    const al = new Date(Date.now() - 60_000).toISOString();
    const { fix, vendor, texto } = await montar({
      home: () => (sinRed ? throwError(() => SIN_SENAL) : of(CARTERA)),
      copia: { datos: { home: CARTERA, today: [] }, ultima_sincronizacion: al },
      conn,
    });
    expect(texto()).toContain('Sin señal: es tu ruta como estaba');
    const antes = vendor.home.mock.calls.length;

    sinRed = false;
    conn.online.set(true);
    await asentar(fix, 3_200); // la recarga espera 3 s a que la cola arranque
    expect(vendor.home.mock.calls.length).toBe(antes + 1);
    expect(texto()).not.toContain('Sin señal: es tu ruta como estaba');

    conn.ultimaSubida.set(Date.now()); // la cola terminó de subir
    await asentar(fix);
    expect(vendor.home.mock.calls.length).toBe(antes + 2);

    conn.ultimaSubida.set(Date.now() + 1); // otro ciclo de la cola: ya NO recarga
    await asentar(fix);
    expect(vendor.home.mock.calls.length).toBe(antes + 2);
  }, 15_000);

  it('⛔ [negativa] con señal todo el tiempo: terminar una subida no recarga la pantalla', async () => {
    const conn = conexion(true);
    const { fix, vendor } = await montar({ conn });
    const antes = vendor.home.mock.calls.length;
    conn.ultimaSubida.set(Date.now());
    await asentar(fix);
    expect(vendor.home.mock.calls.length).toBe(antes);
  });
});
