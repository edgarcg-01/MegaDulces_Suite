import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { OfflineSyncService } from './offline-sync.service';
import {
  OfflineDatabaseService,
  type PedidoPendiente,
  type PendingCustomer,
  type RouteTicketPendiente,
  type TiendaPendiente,
  type VisitaDeRutaPendiente,
  type VisitaPendiente,
} from './offline-database.service';
import { GeoValidationService } from './geo-validation.service';
import { AuthService } from './auth.service';

/**
 * La cola sin señal de la app de vendedores contra un servidor y una Dexie de mentira: ninguna
 * petición sale de la prueba y no se toca una base.
 *
 * `[VTK.19]` Tickets de ruta guardados sin señal: van a `commercial/route-tickets` (antes a
 * `/route-tickets`, que no existe) y sólo gastan intento con una falla permanente.
 */

type Respuesta = { status?: number; body?: unknown; sinRed?: boolean };
type Servidor = (metodo: string, ruta: string, cuerpo?: unknown) => Respuesta;

const USUARIO = 'u-vendedora-1';

function ticket(over: Partial<RouteTicketPendiente> = {}): RouteTicketPendiente {
  return {
    id: 't-1',
    userId: USUARIO,
    ticketType: 'venta',
    ticketDate: '2026-11-16',
    blob: new Blob(['x'], { type: 'image/jpeg' }),
    mime: 'image/jpeg',
    sincronizado: false,
    intentos_fallidos: 0,
    ultimo_intento: '2026-11-16T10:00:00.000Z',
    createdAt: '2026-11-16T10:00:00.000Z',
    ...over,
  };
}

interface Semilla {
  tickets?: RouteTicketPendiente[];
  pedidos?: PedidoPendiente[];
  clientes?: PendingCustomer[];
  tiendas?: TiendaPendiente[];
  visitas?: VisitaPendiente[];
  deRuta?: VisitaDeRutaPendiente[];
}

/** Una Dexie de mentira con sólo lo que recorre `sincronizarTodo`. */
function dbFalsa(semilla: Semilla = {}) {
  const tickets = semilla.tickets ?? [];
  const pedidos = semilla.pedidos ?? [];
  const clientes = semilla.clientes ?? [];
  const tiendas = semilla.tiendas ?? [];
  const visitas = semilla.visitas ?? [];
  const deRuta = semilla.deRuta ?? [];
  return {
    tickets,
    pedidos,
    clientes,
    deRuta,
    visitasGuardadas: visitas,
    // [VTK.31] Visitas de ruta guardadas sin señal.
    getVisitasDeRutaPendientes: vi.fn(async () =>
      deRuta.filter((v) => !v.sincronizado).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    ),
    marcarVisitaDeRutaSincronizada: vi.fn(async (id: string) => {
      const v = deRuta.find((x) => x.id === id);
      if (v) v.sincronizado = true;
    }),
    incrementarIntentoVisitaDeRuta: vi.fn(async (id: string) => {
      const v = deRuta.find((x) => x.id === id);
      if (v) v.intentos_fallidos += 1;
    }),
    getCatalogo: vi.fn(async () => undefined),
    guardarCatalogo: vi.fn(async () => undefined),
    getTiendasPendientes: vi.fn(async () => tiendas.filter((t) => !t.sincronizado)),
    getClientesPendientes: vi.fn(async () => clientes.filter((c) => !c.sincronizado)),
    marcarClienteSincronizado: vi.fn(async (id: string) => {
      const c = clientes.find((x) => x.id === id);
      if (c) c.sincronizado = true;
    }),
    incrementarIntentoCliente: vi.fn(async () => undefined),
    getPedidosListos: vi.fn(async () => pedidos.filter((p) => !p.sincronizado && p.status === 'ready')),
    setPedidoServerOrderId: vi.fn(async (id: string, serverOrderId: string) => {
      const p = pedidos.find((x) => x.id === id);
      if (p) p.serverOrderId = serverOrderId;
    }),
    marcarPedidoSincronizado: vi.fn(async (id: string) => {
      const p = pedidos.find((x) => x.id === id);
      if (p) p.sincronizado = true;
    }),
    incrementarIntentoPedido: vi.fn(async (id: string) => {
      const p = pedidos.find((x) => x.id === id);
      if (p) p.intentos_fallidos += 1;
    }),
    getVisitasPendientes: vi.fn(async () => visitas.filter((v) => !v.sincronizado)),
    marcarVisitaSincronizada: vi.fn(async (id: string) => {
      const v = visitas.find((x) => x.id === id);
      if (v) v.sincronizado = true;
    }),
    deletePhotosByVisita: vi.fn(async () => 0),
    addSyncLog: vi.fn(async () => undefined),
    incrementarIntentoFallido: vi.fn(async () => undefined),
    visitas: { toArray: vi.fn(async () => visitas), update: vi.fn(async () => 1) },
    getRouteTicketsPendientes: vi.fn(async () => tickets.filter((t) => !t.sincronizado)),
    guardarOcrRouteTicket: vi.fn(async (id: string, ocr: unknown) => {
      const t = tickets.find((x) => x.id === id);
      if (t) t.ocr = ocr;
    }),
    incrementarIntentoRouteTicket: vi.fn(async (id: string) => {
      const t = tickets.find((x) => x.id === id);
      if (t) t.intentos_fallidos += 1;
    }),
    marcarRouteTicketSincronizado: vi.fn(async (id: string) => {
      const t = tickets.find((x) => x.id === id);
      if (t) t.sincronizado = true;
    }),
    getEstadisticasOffline: vi.fn(async () => ({
      visitasPendientes: 0, visitasMuertas: 0, pedidosPendientes: 0, pedidosMuertos: 0,
      tiendasOffline: 0, catalogosActualizados: 0, ultimoSync: null,
    })),
  };
}

function pedido(over: Partial<PedidoPendiente> = {}): PedidoPendiente {
  return {
    id: 'p-1',
    userId: USUARIO,
    customerId: 'c-1',
    customerName: 'ABARROTES DE PRUEBA',
    warehouseId: 'w-1',
    requestedDeliveryDate: '2026-11-17',
    lines: [{ product_id: 'prod-1', product_name: 'DULCE PRUEBA', quantity: 2, unit_price: 10, tax_rate: 0.16, min_qty: 1 }],
    status: 'ready',
    sincronizado: false,
    intentos_fallidos: 0,
    ultimo_intento: '2026-11-16T10:00:00.000Z',
    createdAt: '2026-11-16T10:00:00.000Z',
    ...over,
  };
}

function cliente(over: Partial<PendingCustomer> = {}): PendingCustomer {
  return {
    id: 'cl-1', userId: USUARIO, name: 'TIENDITA NUEVA', sincronizado: false,
    intentos_fallidos: 0, ultimo_intento: '2026-11-16T10:00:00.000Z', ...over,
  };
}

function tienda(over: Partial<TiendaPendiente> = {}): TiendaPendiente {
  return {
    id: 'ti-1', nombre: 'TIENDA NUEVA', latitud: 20.1, longitud: -102.1, sincronizado: false,
    intentos_fallidos: 0, ultimo_intento: '2026-11-16T10:00:00.000Z', ...over,
  };
}

function visita(over: Partial<VisitaPendiente> = {}): VisitaPendiente {
  return {
    id: '11111111-1111-4111-8111-111111111111', tiendaId: '', customerId: 'c-1', userId: USUARIO,
    fecha: '2026-11-16', horaInicio: '10:00', horaFin: '10:10', latitud: 20.1, longitud: -102.1, precision: 10,
    exhibiciones: [], stats: {}, sincronizado: false, intentos_fallidos: 0,
    ultimo_intento: '2026-11-16T10:00:00.000Z', ...over,
  };
}

function montar(db: ReturnType<typeof dbFalsa>, opciones: { periodico?: boolean; usuario?: string | null } = {}) {
  // El constructor arranca escuchas de red, el intervalo y Capacitor: aquí se llama a mano.
  const proto = OfflineSyncService.prototype as unknown as Record<
    'iniciarListenersConexion' | 'iniciarSincronizacionPeriodica' | 'iniciarListenersCapacitor',
    () => unknown
  >;
  vi.spyOn(proto, 'iniciarListenersConexion').mockImplementation(() => undefined);
  if (!opciones.periodico) vi.spyOn(proto, 'iniciarSincronizacionPeriodica').mockImplementation(() => undefined);
  vi.spyOn(proto, 'iniciarListenersCapacitor').mockResolvedValue(undefined);
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: OfflineDatabaseService, useValue: db },
      { provide: GeoValidationService, useValue: {} },
      {
        provide: AuthService,
        useValue: { user: signal(opciones.usuario === null ? null : { sub: opciones.usuario ?? USUARIO }) },
      },
    ],
  });
  return { svc: TestBed.inject(OfflineSyncService), http: TestBed.inject(HttpTestingController) };
}

/** Los catálogos contestan vacío; lo demás lo decide `servidor`. Devuelve las peticiones hechas. */
async function sincronizar(svc: OfflineSyncService, http: HttpTestingController, servidor: Servidor): Promise<string[]> {
  const hechas: string[] = [];
  let fin = false;
  const p = svc.sincronizarTodo();
  p.then(() => (fin = true), () => (fin = true));
  for (let i = 0; i < 400 && !fin; i++) {
    await new Promise<void>((r) => setTimeout(r, 0));
    for (const req of http.match(() => true)) {
      const ruta = req.request.url.replace(/^.*?\/api(?=\/)/, '');
      const metodo = req.request.method;
      if (/^\/(catalogs|planograms|scoring)\//.test(ruta)) { req.flush([]); continue; }
      hechas.push(`${metodo} ${ruta}`);
      const r = servidor(metodo, ruta, req.request.body);
      if (r.sinRed) req.error(new ProgressEvent('error'), { status: 0, statusText: '' });
      else if ((r.status ?? 200) >= 400) req.flush(r.body ?? { message: 'error de prueba' }, { status: r.status ?? 500, statusText: 'Error' });
      else req.flush(r.body ?? {});
    }
  }
  await p.catch(() => undefined);
  return hechas;
}

const OCR_OK = { route_matched: true, fields: { ticket_date: '2026-11-16', route_code: 'R12', total: 1520.5, corte_number: '88' } };

describe('OfflineSyncService · [VTK.19] tickets de ruta guardados sin señal', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('⭐ lee y guarda en commercial/route-tickets, y el ticket queda subido', async () => {
    const db = dbFalsa({ tickets: [ticket()] });
    const { svc, http } = montar(db);
    const hechas = await sincronizar(svc, http, (m, r) =>
      r === '/commercial/route-tickets/procesar' ? { body: OCR_OK } : r === '/commercial/route-tickets' ? { body: { id: 'srv-1' } } : { status: 404 },
    );
    expect(hechas).toEqual(['POST /commercial/route-tickets/procesar', 'POST /commercial/route-tickets']);
    expect(db.marcarRouteTicketSincronizado).toHaveBeenCalledWith('t-1');
    expect(db.incrementarIntentoRouteTicket).not.toHaveBeenCalled();
  });

  it('⛔ [negativa] nunca pide /route-tickets sin «commercial» (la ruta que no existe)', async () => {
    const db = dbFalsa({ tickets: [ticket()] });
    const { svc, http } = montar(db);
    const hechas = await sincronizar(svc, http, () => ({ status: 404 }));
    expect(hechas.some((h) => / \/route-tickets/.test(h))).toBe(false);
  });

  it.each([
    ['sin señal (status 0)', { sinRed: true }],
    ['504 de la pasarela', { status: 504 }],
    ['500 del servidor (como las visitas)', { status: 500 }],
    ['429: demasiadas lecturas por minuto', { status: 429 }],
  ] as const)('%s: no gasta intento y el ticket sigue en la cola', async (_n, resp) => {
    const db = dbFalsa({ tickets: [ticket()] });
    const { svc, http } = montar(db);
    await sincronizar(svc, http, () => resp);
    expect(db.incrementarIntentoRouteTicket).not.toHaveBeenCalled();
    expect(db.tickets[0].sincronizado).toBe(false);
  });

  it('401: no gasta intento, avisa que la sesión venció y no sigue con los demás', async () => {
    const db = dbFalsa({ tickets: [ticket(), ticket({ id: 't-2' })] });
    const { svc, http } = montar(db);
    const vencida = vi.fn();
    svc.sessionExpired$.subscribe(vencida);
    const hechas = await sincronizar(svc, http, () => ({ status: 401 }));
    expect(vencida).toHaveBeenCalledTimes(1);
    expect(db.incrementarIntentoRouteTicket).not.toHaveBeenCalled();
    expect(hechas).toEqual(['POST /commercial/route-tickets/procesar']);
  });

  it('⛔ [negativa] un 400 del servidor SÍ gasta intento', async () => {
    const db = dbFalsa({ tickets: [ticket()] });
    const { svc, http } = montar(db);
    await sincronizar(svc, http, () => ({ status: 400 }));
    expect(db.incrementarIntentoRouteTicket).toHaveBeenCalledTimes(1);
  });

  it('si leyó el ticket pero no lo pudo guardar, el reintento NO vuelve a subir la foto', async () => {
    const db = dbFalsa({ tickets: [ticket()] });
    const { svc, http } = montar(db);
    await sincronizar(svc, http, (m, r) => (r.endsWith('/procesar') ? { body: OCR_OK } : { status: 503 }));
    expect(db.guardarOcrRouteTicket).toHaveBeenCalledWith('t-1', OCR_OK);
    expect(db.incrementarIntentoRouteTicket).not.toHaveBeenCalled();

    const hechas = await sincronizar(svc, http, (m, r) => (r === '/commercial/route-tickets' ? { body: { id: 'srv-1' } } : { status: 404 }));
    expect(hechas).toEqual(['POST /commercial/route-tickets']);
    expect(db.tickets[0].sincronizado).toBe(true);
  });

  it('un 500 que nunca se arregla termina gastando intento (20 seguidos), no se reintenta para siempre', async () => {
    const db = dbFalsa({ tickets: [ticket()] });
    const { svc, http } = montar(db);
    for (let i = 0; i < 19; i++) await sincronizar(svc, http, () => ({ status: 500 }));
    expect(db.incrementarIntentoRouteTicket).not.toHaveBeenCalled();
    await sincronizar(svc, http, () => ({ status: 500 }));
    expect(db.incrementarIntentoRouteTicket).toHaveBeenCalledTimes(1);
  });
});

describe('OfflineSyncService · [VTK.21] el ciclo de cada minuto sube toda la cola, no sólo visitas', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    localStorage.setItem('auth_token', 'token-de-prueba');
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('auth_token');
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  /** Avanza un ciclo (60 s) y deja correr el conteo en la base. */
  async function unMinuto(): Promise<void> {
    vi.advanceTimersByTime(60_000);
    for (let i = 0; i < 5; i++) await new Promise<void>((r) => setTimeout(r, 0));
  }

  it.each([
    ['un pedido', { pedidos: [pedido()] }],
    ['un ticket de ruta', { tickets: [ticket()] }],
    ['un cliente dado de alta sin señal', { clientes: [cliente()] }],
    ['una tienda creada sin señal', { tiendas: [tienda()] }],
    ['una venta huérfana (visita ya subida)', {
      visitas: [visita({ sincronizado: true, pendingSale: {
        sale_date: '2026-11-16', route_id: null, capture_ref: 'x', ticket_photo_url: null,
        ticket_cloudinary_public_id: null, daily_capture_id: 'dc-1',
        lines: [{ sku: '00052', product_name: null, quantity: 1, confidence: 'high' }],
      } })],
    }],
    ['una visita (lo que ya funcionaba)', { visitas: [visita()] }],
  ] as const)('⭐ con %s y nada más pendiente, el ciclo sincroniza', async (_n, semilla) => {
    const { svc } = montar(dbFalsa(semilla as unknown as Semilla), { periodico: true });
    const sync = vi.spyOn(svc, 'sincronizarTodo').mockResolvedValue({ exitosas: 0, fallidas: 0, errores: [] });
    await unMinuto();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('⛔ [negativa] con la cola vacía no sincroniza', async () => {
    const { svc } = montar(dbFalsa(), { periodico: true });
    const sync = vi.spyOn(svc, 'sincronizarTodo').mockResolvedValue({ exitosas: 0, fallidas: 0, errores: [] });
    await unMinuto();
    expect(sync).not.toHaveBeenCalled();
  });

  it('⛔ [negativa] lo «muerto» (5 intentos) no dispara el ciclo: espera el «Reintentar» del usuario', async () => {
    const { svc } = montar(dbFalsa({ pedidos: [pedido({ intentos_fallidos: 5 })], tickets: [ticket({ intentos_fallidos: 5 })] }), { periodico: true });
    const sync = vi.spyOn(svc, 'sincronizarTodo').mockResolvedValue({ exitosas: 0, fallidas: 0, errores: [] });
    await unMinuto();
    expect(sync).not.toHaveBeenCalled();
  });

  it('sin sesión (sin token) no sincroniza aunque haya pendientes', async () => {
    localStorage.removeItem('auth_token');
    const { svc } = montar(dbFalsa({ pedidos: [pedido()] }), { periodico: true });
    const sync = vi.spyOn(svc, 'sincronizarTodo').mockResolvedValue({ exitosas: 0, fallidas: 0, errores: [] });
    await unMinuto();
    expect(sync).not.toHaveBeenCalled();
  });
});

describe('OfflineSyncService · [VTK.22] pedidos tomados sin señal: el 500 y el 401 no gastan intento', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  const servidorOk = (falla?: { en: 'crear' | 'lineas' | 'confirmar'; resp: Respuesta }): Servidor => (m, r) => {
    if (m === 'POST' && r === '/commercial/orders') return falla?.en === 'crear' ? falla.resp : { body: { id: 'srv-1' } };
    if (m === 'PUT' && r === '/commercial/orders/srv-1/lines') return falla?.en === 'lineas' ? falla.resp : { body: {} };
    if (m === 'POST' && r === '/commercial/orders/srv-1/place') return falla?.en === 'confirmar' ? falla.resp : { body: { code: 'PV-100' } };
    return { status: 404 };
  };

  it('⭐ con señal: crea el borrador, pone las líneas y lo confirma', async () => {
    const db = dbFalsa({ pedidos: [pedido()] });
    const { svc, http } = montar(db);
    const hechas = await sincronizar(svc, http, servidorOk());
    expect(hechas).toEqual([
      'POST /commercial/orders',
      'PUT /commercial/orders/srv-1/lines',
      'POST /commercial/orders/srv-1/place',
    ]);
    expect(db.marcarPedidoSincronizado).toHaveBeenCalledWith('p-1', 'srv-1', 'PV-100');
  });

  it('500 al confirmar: no gasta intento, conserva el borrador y el reintento no lo vuelve a crear', async () => {
    const db = dbFalsa({ pedidos: [pedido()] });
    const { svc, http } = montar(db);
    await sincronizar(svc, http, servidorOk({ en: 'confirmar', resp: { status: 500 } }));
    expect(db.incrementarIntentoPedido).not.toHaveBeenCalled();
    expect(db.pedidos[0].serverOrderId).toBe('srv-1');

    const hechas = await sincronizar(svc, http, servidorOk());
    expect(hechas).not.toContain('POST /commercial/orders');
    expect(db.pedidos[0].sincronizado).toBe(true);
  });

  it.each([
    ['sin señal (status 0)', { sinRed: true }],
    ['504 de la pasarela', { status: 504 }],
  ] as const)('%s: no gasta intento', async (_n, resp) => {
    const db = dbFalsa({ pedidos: [pedido()] });
    const { svc, http } = montar(db);
    await sincronizar(svc, http, servidorOk({ en: 'crear', resp }));
    expect(db.incrementarIntentoPedido).not.toHaveBeenCalled();
  });

  it('401: no gasta intento, avisa que la sesión venció y no sigue con el siguiente pedido', async () => {
    const db = dbFalsa({ pedidos: [pedido(), pedido({ id: 'p-2' })] });
    const { svc, http } = montar(db);
    const vencida = vi.fn();
    svc.sessionExpired$.subscribe(vencida);
    const hechas = await sincronizar(svc, http, servidorOk({ en: 'crear', resp: { status: 401 } }));
    expect(vencida).toHaveBeenCalledTimes(1);
    expect(db.incrementarIntentoPedido).not.toHaveBeenCalled();
    expect(hechas).toEqual(['POST /commercial/orders']);
  });

  it.each([400, 422])('⛔ [negativa] %i (el servidor rechaza el pedido) SÍ gasta intento', async (status) => {
    const db = dbFalsa({ pedidos: [pedido()] });
    const { svc, http } = montar(db);
    await sincronizar(svc, http, servidorOk({ en: 'confirmar', resp: { status } }));
    expect(db.incrementarIntentoPedido).toHaveBeenCalledTimes(1);
  });
});

describe('OfflineSyncService · [VTK.23] teléfono compartido: sólo se sube lo de quien tiene la sesión', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  const OTRA = 'u-vendedora-2';
  const servidor: Servidor = (m, r) => {
    if (r === '/commercial/route-tickets/procesar') return { body: OCR_OK };
    if (r === '/commercial/orders') return { body: { id: 'srv-1' } };
    if (r.startsWith('/commercial/orders/')) return { body: { code: 'PV-1' } };
    return { body: { id: 'srv-x' } };
  };

  it('⭐ con pendientes de las dos, sólo salen los de la vendedora en sesión; los de la otra quedan intactos', async () => {
    const db = dbFalsa({
      pedidos: [pedido({ id: 'p-mio' }), pedido({ id: 'p-otra', userId: OTRA })],
      tickets: [ticket({ id: 't-mio' }), ticket({ id: 't-otra', userId: OTRA })],
      clientes: [cliente({ id: 'cl-mio' }), cliente({ id: 'cl-otra', userId: OTRA })],
      visitas: [visita(), visita({ id: '22222222-2222-4222-8222-222222222222', userId: OTRA })],
    });
    const { svc, http } = montar(db);
    const hechas = await sincronizar(svc, http, servidor);

    expect(hechas.filter((h) => h === 'POST /commercial/orders')).toHaveLength(1);
    expect(db.marcarPedidoSincronizado.mock.calls.map((c) => c[0])).toEqual(['p-mio']);
    expect(db.marcarRouteTicketSincronizado.mock.calls.map((c) => c[0])).toEqual(['t-mio']);
    expect(db.marcarClienteSincronizado.mock.calls.map((c) => c[0])).toEqual(['cl-mio']);
    expect(db.marcarVisitaSincronizada.mock.calls.map((c) => c[0])).toEqual(['11111111-1111-4111-8111-111111111111']);
    expect(db.pedidos.find((p) => p.id === 'p-otra')).toMatchObject({ sincronizado: false, intentos_fallidos: 0 });
    expect(db.tickets.find((t) => t.id === 't-otra')).toMatchObject({ sincronizado: false, intentos_fallidos: 0 });
  });

  it('⛔ [negativa] sin sesión no se sube nada de nadie', async () => {
    const db = dbFalsa({ pedidos: [pedido()], tickets: [ticket()], clientes: [cliente()], visitas: [visita()] });
    const { svc, http } = montar(db, { usuario: null });
    const hechas = await sincronizar(svc, http, servidor);
    expect(hechas).toEqual([]);
  });

  it('las estadísticas y «revivir» se piden para la vendedora en sesión', async () => {
    const db = dbFalsa();
    const revivir = vi.fn(async () => 0);
    Object.assign(db, { revivirTodosMuertos: revivir });
    const { svc, http } = montar(db);
    await sincronizar(svc, http, servidor);
    expect(db.getEstadisticasOffline).toHaveBeenCalledWith(USUARIO);
    await svc.retryAllDead();
    expect(revivir).toHaveBeenCalledWith(5, USUARIO);
  });
});

describe('OfflineSyncService · [VTK.21]+[VTK.23] el ciclo no arranca por pendientes de otra persona', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    localStorage.setItem('auth_token', 'token-de-prueba');
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('auth_token');
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('⛔ [negativa] sólo hay un pedido de otra vendedora: no sincroniza', async () => {
    const { svc } = montar(dbFalsa({ pedidos: [pedido({ userId: 'u-vendedora-2' })] }), { periodico: true });
    const sync = vi.spyOn(svc, 'sincronizarTodo').mockResolvedValue({ exitosas: 0, fallidas: 0, errores: [] });
    vi.advanceTimersByTime(60_000);
    for (let i = 0; i < 5; i++) await new Promise<void>((r) => setTimeout(r, 0));
    expect(sync).not.toHaveBeenCalled();
  });
});

describe('OfflineSyncService · [VTK.26] el aviso de lo que otra persona dejó sin subir', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('⭐ pregunta con la vendedora en sesión y arma el aviso', async () => {
    const db = dbFalsa();
    const getPendientesDeOtros = vi.fn(async () => ({ pedidos: 2, tickets: 0, visitas: 0, clientes: 0, personas: 1 }));
    Object.assign(db, { getPendientesDeOtros });
    const { svc } = montar(db);
    expect(await svc.avisoDePendientesAjenos()).toBe(
      'En este teléfono hay 2 pedidos sin subir de otra persona. Se suben cuando esa persona entre aquí con su usuario.',
    );
    expect(getPendientesDeOtros).toHaveBeenCalledWith(USUARIO);
  });

  it('⛔ [negativa] sin nada de nadie más, no hay aviso', async () => {
    const db = dbFalsa();
    Object.assign(db, { getPendientesDeOtros: vi.fn(async () => ({ pedidos: 0, tickets: 0, visitas: 0, clientes: 0, personas: 0 })) });
    const { svc } = montar(db);
    expect(await svc.avisoDePendientesAjenos()).toBeNull();
  });
});

function deRuta(over: Partial<VisitaDeRutaPendiente> = {}): VisitaDeRutaPendiente {
  return {
    id: 'vr-1', userId: USUARIO, customerId: 'c-1', tipo: 'llegada', visitedAt: '2026-11-23T16:00:00.000Z',
    sincronizado: false, intentos_fallidos: 0, ultimo_intento: '2026-11-23T16:00:00.000Z',
    createdAt: '2026-11-23T16:00:00.000Z', ...over,
  };
}

describe('OfflineSyncService · [VTK.31] visitas de ruta guardadas sin señal', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('⭐ suben en orden (la llegada antes que su cierre) y con su hora real', async () => {
    const db = dbFalsa({
      deRuta: [
        deRuta({ id: 'cierre', tipo: 'cierre', endedAt: '2026-11-23T16:05:00.000Z', noSaleReason: 'cerrado', createdAt: '2026-11-23T16:05:00.000Z' }),
        deRuta({ id: 'llegada' }),
      ],
    });
    const { svc, http } = montar(db);
    const hechas = await sincronizar(svc, http, () => ({}));
    expect(hechas.filter((h) => h.includes('vendor-routes'))).toEqual([
      'POST /commercial/vendor-routes/check-in',
      'POST /commercial/vendor-routes/visits/finish',
    ]);
    expect(db.deRuta.every((v) => v.sincronizado)).toBe(true);
  });

  it('⭐ NEGATIVA: si la llegada no sube (sin red), su cierre NO se manda antes', async () => {
    const db = dbFalsa({
      deRuta: [
        deRuta({ id: 'llegada' }),
        deRuta({ id: 'cierre', tipo: 'cierre', endedAt: '2026-11-23T16:05:00.000Z', createdAt: '2026-11-23T16:05:00.000Z' }),
      ],
    });
    const { svc, http } = montar(db);
    const hechas = await sincronizar(svc, http, (_m, ruta) => (ruta.includes('check-in') ? { sinRed: true } : {}));
    expect(hechas.filter((h) => h.includes('visits/finish'))).toEqual([]);
    expect(db.deRuta.some((v) => v.sincronizado)).toBe(false);
    // Sin red es transitorio: no gasta intento.
    expect(db.deRuta[0].intentos_fallidos).toBe(0);
  });

  it('un rechazo del servidor (400: más de 72 h) gasta intento — termina «muerto», visible, no en bucle', async () => {
    const db = dbFalsa({ deRuta: [deRuta()] });
    const { svc, http } = montar(db);
    await sincronizar(svc, http, (_m, ruta) => (ruta.includes('check-in') ? { status: 400, body: { message: 'visited_at tiene más de 72 h' } } : {}));
    expect(db.deRuta[0].intentos_fallidos).toBe(1);
    expect(db.deRuta[0].sincronizado).toBe(false);
  });

  it('NEGATIVA: en un teléfono compartido no sube las visitas de otra persona', async () => {
    const db = dbFalsa({ deRuta: [deRuta({ userId: 'u-otra-persona' })] });
    const { svc, http } = montar(db);
    const hechas = await sincronizar(svc, http, () => ({}));
    expect(hechas.filter((h) => h.includes('vendor-routes'))).toEqual([]);
  });
});

describe('OfflineSyncService · [VTK.32] las indicaciones capturadas sin señal viajan con el pedido', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  async function placeDe(p: PedidoPendiente): Promise<Record<string, unknown> | undefined> {
    const db = dbFalsa({ pedidos: [p] });
    const { svc, http } = montar(db);
    let cuerpo: Record<string, unknown> | undefined;
    await sincronizar(svc, http, (metodo, ruta, body) => {
      if (metodo === 'POST' && ruta === '/commercial/orders') return { body: { id: 'srv-1' } };
      if (ruta.endsWith('/place')) cuerpo = body as Record<string, unknown>;
      return { body: { code: 'PD-1' } };
    });
    return cuerpo;
  }

  it('⭐ el `place` lleva las indicaciones del pedido armado sin señal', async () => {
    const cuerpo = await placeDe(pedido({ notes: 'Dejar en la bodega de atrás' }));
    expect(cuerpo).toMatchObject({ notes: 'Dejar en la bodega de atrás' });
  });

  it('⛔ [negativa] sin indicaciones no manda el campo (igual que con señal: vacío = sin indicaciones)', async () => {
    const cuerpo = await placeDe(pedido());
    expect(cuerpo).toBeDefined();
    expect(cuerpo!['notes']).toBeUndefined();
  });
});
