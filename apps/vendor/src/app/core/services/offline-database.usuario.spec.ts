import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OfflineDatabaseService, type PedidoPendiente, type VisitaPendiente } from './offline-database.service';
import { OfflineOrderService } from './offline-order.service';
import { OfflineSyncService } from './offline-sync.service';
import { AuthService } from './auth.service';

/**
 * `[VTK.23]` Lo que el vendedor VE de la cola sin señal también es sólo suyo: el aviso de pendientes,
 * «Reintentar todo», el contador de tickets de Cierre de ruta y la lista de pedidos sin subir.
 *
 * La Dexie se arma sin abrir IndexedDB: el objeto toma los métodos reales del servicio y las tablas
 * son de mentira.
 */

const YO = 'u-vendedora-1';
const OTRA = 'u-vendedora-2';

const visita = (id: string, userId: string, intentos = 0) =>
  ({ id, userId, sincronizado: false, intentos_fallidos: intentos }) as unknown as VisitaPendiente;
const pedido = (id: string, userId: string, intentos = 0) =>
  ({
    id, userId, status: 'ready', sincronizado: false, intentos_fallidos: intentos, customerName: id,
    lines: [{ quantity: 1, unit_price: 10, tax_rate: 0 }], createdAt: '2026-11-16T10:00:00.000Z',
  }) as unknown as PedidoPendiente;

function dbDe(datos: { visitas?: VisitaPendiente[]; pedidos?: PedidoPendiente[]; tickets?: unknown[]; clientes?: unknown[] }) {
  const tabla = (filas: unknown[]) => ({ toArray: async () => filas, update: vi.fn(async () => 1) });
  const db = Object.create(OfflineDatabaseService.prototype) as OfflineDatabaseService;
  Object.assign(db, {
    visitas: tabla(datos.visitas ?? []),
    pedidosPendientes: tabla(datos.pedidos ?? []),
    routeTicketsPendientes: tabla(datos.tickets ?? []),
    clientesPendientes: tabla(datos.clientes ?? []),
    tiendas: tabla([]),
    catalogos: tabla([]),
    syncLogs: { orderBy: () => ({ reverse: () => ({ first: async () => undefined }) }) },
  });
  return db;
}

describe('[VTK.23] OfflineDatabaseService · lo que se cuenta es de quien tiene la sesión', () => {
  const datos = {
    visitas: [visita('v1', YO), visita('v2', OTRA), visita('v3', OTRA, 5)],
    pedidos: [pedido('p1', YO, 5), pedido('p2', OTRA), pedido('p3', OTRA, 5)],
    tickets: [
      { id: 't1', userId: YO, sincronizado: false },
      { id: 't2', userId: OTRA, sincronizado: false },
      { id: 't3', userId: OTRA, sincronizado: false },
    ],
  };

  it('⭐ el aviso de pendientes cuenta sólo lo mío', async () => {
    const e = await dbDe(datos).getEstadisticasOffline(YO);
    expect(e).toMatchObject({ visitasPendientes: 1, visitasMuertas: 0, pedidosPendientes: 0, pedidosMuertos: 1 });
  });

  it('⛔ [negativa] sin sesión, todo en cero (no se cuenta lo de otra persona)', async () => {
    const e = await dbDe(datos).getEstadisticasOffline(null);
    expect(e).toMatchObject({ visitasPendientes: 0, visitasMuertas: 0, pedidosPendientes: 0, pedidosMuertos: 0 });
  });

  it('«Reintentar todo» revive sólo lo mío', async () => {
    const db = dbDe(datos);
    const n = await db.revivirTodosMuertos(5, YO);
    expect(n).toBe(1);
    const update = (db as unknown as { pedidosPendientes: { update: ReturnType<typeof vi.fn> } }).pedidosPendientes.update;
    expect(update).toHaveBeenCalledWith('p1', { intentos_fallidos: 0 });
    expect(update).not.toHaveBeenCalledWith('p3', expect.anything());
  });

  it('Cierre de ruta: el contador de tickets sin subir es sólo mío', async () => {
    expect(await dbDe(datos).contarRouteTicketsPendientes(YO)).toBe(1);
    expect(await dbDe(datos).contarRouteTicketsPendientes(OTRA)).toBe(2);
  });
});

describe('[VTK.26] OfflineDatabaseService · lo que otras personas dejaron sin subir', () => {
  const TERCERA = 'u-vendedora-3';
  const datos = {
    visitas: [visita('v1', YO), visita('v2', OTRA), { ...visita('v3', OTRA), sincronizado: true } as VisitaPendiente],
    pedidos: [
      pedido('p1', OTRA),
      pedido('p2', OTRA, 5), // al tope de intentos: también es suyo y sólo ella lo puede subir
      { ...pedido('p3', OTRA), status: 'building' } as PedidoPendiente, // a medio armar: no es «sin subir»
      pedido('p4', YO),
    ],
    tickets: [
      { id: 't1', userId: TERCERA, sincronizado: false },
      { id: 't2', userId: '', sincronizado: false },
    ],
    clientes: [{ id: 'c1', userId: OTRA, sincronizado: true }],
  };

  it('⭐ cuenta por cola lo pendiente de las demás, y cuántas personas son', async () => {
    expect(await dbDe(datos).getPendientesDeOtros(YO)).toEqual({ pedidos: 2, tickets: 1, visitas: 1, clientes: 0, personas: 2 });
  });

  it('⛔ [negativa] lo mío no cuenta como ajeno (visto desde la otra vendedora, lo ajeno es lo mío)', async () => {
    expect(await dbDe(datos).getPendientesDeOtros(OTRA)).toEqual({ pedidos: 1, tickets: 1, visitas: 1, clientes: 0, personas: 2 });
  });

  it('⛔ [negativa] sin sesión no se cuenta nada', async () => {
    expect(await dbDe(datos).getPendientesDeOtros(null)).toEqual({ pedidos: 0, tickets: 0, visitas: 0, clientes: 0, personas: 0 });
  });
});

describe('[VTK.23] OfflineOrderService · la lista de pedidos sin subir es sólo mía', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('⭐ no muestra los pedidos que dejó otra vendedora en el mismo teléfono', async () => {
    const db = { getPedidosListos: vi.fn(async () => [pedido('p1', YO), pedido('p2', OTRA)]) };
    TestBed.configureTestingModule({
      providers: [
        { provide: OfflineDatabaseService, useValue: db },
        { provide: OfflineSyncService, useValue: {} },
        { provide: AuthService, useValue: { user: signal({ sub: YO }) } },
      ],
    });
    const lista = await TestBed.inject(OfflineOrderService).pendingSummaries();
    expect(lista.map((p) => p.id)).toEqual(['p1']);
  });
});
