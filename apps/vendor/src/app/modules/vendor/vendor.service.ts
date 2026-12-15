import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map, of, switchMap, forkJoin, from, catchError, shareReplay, throwError, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  PortalService,
  PriceRow,
  Order,
  OrderLine,
} from '../portal/portal.service';
import { AuthService } from '../../core/services/auth.service';
import type { MotivoElegido, OrderLineRemovalRequest, OrderModifyChange } from '@megadulces/contracts';
import { OfflineDatabaseService } from '../../core/services/offline-database.service';
import { VENDOR_CLIENT_BUILD } from '../../core/client-build';
import { type FallaCatalogo, type OrigenCatalogo, sirveCopia } from './catalogo-al-abrir';
import { agruparPorLista, listaDeCliente, paginasDeCartera, type ResultadoPrecarga } from './precarga-de-ruta';

/** `[VTK.11]` El catálogo con el que se abre un cliente, y de dónde salió. */
export interface CatalogoAlAbrir {
  priceListId: string;
  prices: PriceRow[];
  origen: OrigenCatalogo;
  /** Epoch ms en que se bajó del servidor. */
  at: number;
  /** `[VTK.29]` Si no llegó, por qué. Un catálogo vacío nunca se presenta como si lo estuviera de verdad. */
  falla?: FallaCatalogo;
}

/** Subconjunto de `AddressJsonb` (platform-core) que la app muestra. */
export interface VendorAddress {
  street?: string;
  exterior_number?: string;
  interior_number?: string;
  neighborhood?: string;
  city?: string;
  reference?: string;
}

export interface VendorCustomer {
  id: string;
  code: string;
  name: string;
  legal_name?: string;
  phone?: string;
  whatsapp?: string | null;
  sales_route?: string | null;
  visit_sequence?: number | null;
  /** Texto libre; el alta del vendedor guarda aquí "Dirección / referencia". */
  notes?: string | null;
  shipping_address?: VendorAddress | null;
  billing_address?: VendorAddress | null;
  credit_limit: number;
  default_price_list_id?: string | null;
  active: boolean;
}

/** Estado de carga de una línea (lo que devuelve el backend). */
export interface CargaLoadStatusRow {
  order_id: string;
  product_id: string;
  status: 'loaded' | 'not_loaded';
  reason: string | null;
  quantity: number | null;
  product_name: string | null;
  delivery_date: string | null;
}
/** Payload para marcar una línea de carga. status='pending' borra la fila. */
export interface SetCargaLoadStatus {
  order_id: string;
  product_id: string;
  status: 'loaded' | 'not_loaded' | 'pending';
  reason?: string | null;
  quantity?: number | null;
  product_name?: string | null;
  delivery_date?: string | null;
}

/** Pedido pendiente del cliente, embebido en el feed del home. */
export interface HomePendingOrder {
  id: string;
  code: string;
  status: string;
  total: number | string;
  requested_delivery_date?: string | null;
  created_at: string;
  is_preventa?: boolean;
  /** [MCP.3.14] Pedido agrupado: sus partes comparten este id (cuenta una vez). */
  group_id?: string | null;
}

// [VR.SUP.1] La forma vive en libs/contracts: la comparten el backend y esta app.
export type { DayPickOption, DayPickState } from '@megadulces/contracts';
import type { DayPickCleared, DayPickChoice, DayPickState } from '@megadulces/contracts';
import type { SimilarCustomersResponse } from '@megadulces/contracts';
import type { VendorZoneStockResponse } from '@megadulces/contracts';

/**
 * Cliente de la cartera anotado para el home "Mi ruta": cobertura + actividad
 * del día + pedidos pendientes, de un solo fetch.
 */
export interface HomeCustomer {
  id: string;
  code: string;
  name: string;
  visit_sequence?: number | null;
  sales_route?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  visited_today: boolean;
  last_visit_at?: string | null;
  ordered_today: boolean;
  pending_count: number;
  pending_total: number;
  has_preventa_pending: boolean;
  /** [MCP.21] Motivo de «no pidió» de hoy (el de la última visita cerrada sin pedido); null = no se marcó. */
  no_sale_reason_today?: string | null;
  pending_orders: HomePendingOrder[];
  /** [VK.4] 'kepler' = su ficha la gobierna el ERP (se corrige en Kepler); 'manual' = alta de la app. */
  source?: 'kepler' | 'manual';
}

/**
 * Cliente de la cartera anotado con su cobertura del día (apartado "Por visitar").
 */
export interface CoverageCustomer {
  id: string;
  code: string;
  name: string;
  visit_sequence?: number | null;
  sales_route?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  visited_today: boolean;
  last_visit_at?: string | null;
}

/** Cliente de la cartera detectado por cercanía GPS (ordenado por distancia). */
export interface NearbyCustomer {
  id: string;
  code: string;
  name: string;
  sales_route?: string | null;
  visit_sequence?: number | null;
  phone?: string | null;
  whatsapp?: string | null;
  latitude: number | string;
  longitude: number | string;
  /** [MCP.3.7] Calle y colonia de la ficha (null si no hay). */
  address?: string | null;
  distance_m: number;
}

/** Otro cliente cuyas coords colisionan con las que se intentan registrar. */
export interface LocationConflict {
  customer_id: string;
  code: string;
  name: string;
  distance_m: number;
}

/** Resultado de setear/backfillear coords (con guard anti-traslape). */
export interface SetLocationResult {
  location_set: boolean;
  conflict?: LocationConflict;
  min_separation_m?: number;
  customer_id?: string;
  latitude?: number;
  longitude?: number;
}

/** TC-V — chat del vendedor. */
export interface VendorThotToolTrace { name: string; input: any; result: any; }
export interface VendorThotChatResult {
  answer: string;
  source: 'llm' | 'no_api_key' | 'error';
  tools_used: VendorThotToolTrace[];
  iterations: number;
  log_id?: string | null;
}

/** VQ: producto que el cliente compra habitualmente (agregado de su historial). */
export interface FrequentProduct {
  product_id: string;
  product_name: string | null;
  sku: string | null;
  brand_name: string | null;
  order_count: number;
  total_qty: number;
  avg_qty: number;
  last_ordered_at: string;
}

/** Cliente due-for-reorder según el motor de inteligencia (Fase M). */
export interface NbaDue {
  customer_id: string;
  code: string | null;
  name: string | null;
  next_order_estimate: string | null;
  cadence_days: number | null;
  days_overdue: number;
  urgency: 'low' | 'medium' | 'high';
}

/**
 * Order enriquecida que devuelve el listado de pedidos para el vendedor:
 * incluye `is_preventa` (originado por el cliente vía Portal B2B) + datos
 * desnormalizados para pintar la lista sin un fetch extra por pedido.
 */
/**
 * [MCP.3.13] Lo que devuelve `place()`: el pedido principal y, si quedó en partes, CUÁNTAS
 * (un número, no la lista de `group_parts` que traen la lista y el detalle).
 */
export type PlacedOrder = Omit<VendorOrder, 'group_parts'> & { group_parts?: number };

export interface VendorOrder extends Order {
  is_preventa?: boolean;
  customer_name?: string | null;
  user_id?: string | null;
  user_username?: string | null;
  route_name?: string | null;
  folio?: string;
  requested_delivery_date?: string | null;
  /** `[MCP.40.4.4]` La guía de carga en la que va el pedido (sólo «Por entregar»); su entrega se registra en «Llevar pedidos». */
  load_guide_folio?: string | null;
  /** `[MCP.40.4.4]` `abierta` (todavía sin imprimir) o `impresa`. */
  load_guide_status?: string | null;
  /** `[MCP.40.4.4]` Quién reparte esa guía: es quien registra la entrega. */
  load_guide_rider_name?: string | null;
  /** `[MCP.40.4.4]` La guía la reparte quien está viendo la lista: sólo entonces se le manda a «Llevar pedidos». */
  load_guide_is_mine?: boolean | null;
}

// ─── Cierre de ruta ───
export type RouteTicketType = 'venta' | 'carga' | 'combustible';

export interface RouteTicketFields {
  route_code: string | null;
  ticket_date: string | null;
  ticket_time: string | null; // hora impresa HH:MM
  total: number | null;
  corte_number: string | null;
  reference: string | null;
  liters: number | null;
  folio: string | null; // solo carga
}

export interface RouteTicketLinePreview {
  raw: string;
  normalized: string;
  quantity: number;
  product_id: string | null;
  product_name: string | null;
  confidence: string;
}

export interface ProcesarRouteTicketResult {
  ticket_type: RouteTicketType;
  cloudinary_public_id: string;
  photo_url: string;
  photo_preview_url: string;
  fields: RouteTicketFields;
  /** Resolución de la ruta detectada contra el catálogo de la zona del vendedor. */
  route_matched: boolean;
  route_value: string | null; // nombre canónico, ej. "RUTA 321"
  /** true = la ruta no venía impresa (ticket formato MOVIL) y se infirió del vendedor. */
  route_inferred?: boolean;
  /** Solo carga: el folio ya existe en el historial (no reusable) → bloquea guardado. */
  folio_in_use?: boolean;
  lines?: RouteTicketLinePreview[]; // solo carga
}

export interface RouteTicket {
  id: string;
  ticket_type: RouteTicketType;
  route_code: string;
  ticket_date: string;
  total: number | null;
  corte_number: string | null;
  reference: string | null;
  liters: number | null;
  folio?: string | null; // solo carga
  photo_url?: string | null;
  created_at: string;
}

/**
 * Service del modo vendedor (colaborador). Reusa PortalService para
 * operaciones de carrito/orden — un vendedor en campo es esencialmente un
 * cliente con permisos extendidos: puede tomar pedido para CUALQUIER customer
 * (no solo el suyo).
 *
 * Diferencias vs portal:
 *  - El vendedor NO está linkeado a un customer (customer_id en su user es null).
 *  - Debe seleccionar un customer del listado del tenant antes de tomar pedido.
 *  - El draft creado lleva customer_id del cliente seleccionado + user_id del vendedor.
 *
 * Offline real (Dexie sync queue para pedidos sin conexión) está deferred —
 * por ahora todas las operaciones requieren conexión.
 */
/** `[MCP.30]` Cuántos pedidos trae «Por entregar» (el tope del servidor es 200 por página). */
export const POR_ENTREGAR_TOPE = 200;

@Injectable({ providedIn: 'root' })
export class VendorService {
  private readonly http = inject(HttpClient);
  private readonly portal = inject(PortalService);
  private readonly auth = inject(AuthService);
  private readonly offlineDb = inject(OfflineDatabaseService);
  private readonly base = environment.apiUrl + '/commercial';

  /**
   * `[VTK.11]` El último catálogo bajado en esta sesión, por lista + almacén. Al pasar de un
   * cliente a otro de la misma ruta se abre desde aquí sin tocar la red.
   */
  private readonly catalogosEnMemoria = new Map<string, { prices: PriceRow[]; at: number }>();

  /**
   * `[VTK.13]` Respuestas que son iguales para todos los clientes de la ruta (listas de precio,
   * fuentes de existencia del vendedor): se piden una vez y se reusan `ttlMs`. Una petición en
   * vuelo se comparte, y un error no se guarda (la siguiente apertura vuelve a pedir).
   */
  private readonly enSesion = new Map<string, { at: number; obs: Observable<unknown> }>();
  private deSesion<T>(clave: string, ttlMs: number, pedir: () => Observable<T>): Observable<T> {
    const hit = this.enSesion.get(clave);
    if (hit && Date.now() - hit.at < ttlMs) return hit.obs as Observable<T>;
    const obs = pedir().pipe(
      catchError((e: unknown) => {
        this.enSesion.delete(clave);
        return throwError(() => e);
      }),
      shareReplay(1),
    );
    this.enSesion.set(clave, { at: Date.now(), obs });
    return obs;
  }

  /** Listas de precio del tenant: cambian rara vez y cada apertura de cliente las pedía. */
  private listasDePrecio(): Observable<Array<{ id: string; is_default?: boolean }>> {
    return this.deSesion(`listas|${this.vendorUserId ?? ''}`, 10 * 60_000, () => this.portal.listPriceLists());
  }

  /** sub del JWT del vendedor logueado. Lo usamos para scoping de drafts / "Mi día". */
  private get vendorUserId(): string | null {
    return this.auth.user()?.sub || null;
  }

  // ─── Customers ───

  /**
   * `scope` [VS.1]: 'mine' = la cartera de hoy (misma regla que "Mi ruta"),
   * 'others' = todo el catálogo menos esa cartera, sin scope = todo el catálogo.
   */
  listCustomers(
    opts: { search?: string; pageSize?: number; scope?: 'mine' | 'others'; page?: number } = {},
  ): Observable<{
    data: VendorCustomer[];
    total: number;
  }> {
    let p = new HttpParams().set('pageSize', String(opts.pageSize ?? 50));
    if (opts.page && opts.page > 1) p = p.set('page', String(opts.page));
    if (opts.search) p = p.set('search', opts.search);
    if (opts.scope === 'mine') p = p.set('mine', 'true');
    if (opts.scope === 'others') p = p.set('exclude_mine', 'true');
    return this.http.get<{ data: VendorCustomer[]; total: number }>(
      `${this.base}/customers`,
      { params: p },
    );
  }

  /** [VS.1] Nombres de las rutas que el vendedor trabaja HOY (la escogida o su agenda). */
  myRoutes(): Observable<string[]> {
    return this.http.get<string[]>(`${this.base}/vendor-routes/my`);
  }

  getCustomer(id: string): Observable<VendorCustomer> {
    return this.http.get<VendorCustomer>(`${this.base}/customers/${id}`);
  }

  /**
   * Alta rápida de cliente desde la app (campo). El backend genera el code y
   * asigna la price list default → el cliente queda pedible de inmediato.
   * Gateado por COMMERCIAL_CARTERA_VER (el vendedor opera su cartera con ese permiso).
   */
  createCustomer(dto: {
    name: string;
    phone?: string;
    whatsapp?: string;
    rfc?: string;
    legal_name?: string;
    sales_route?: string;
    notes?: string;
    latitude?: number;
    longitude?: number;
  }): Observable<VendorCustomer> {
    return this.http.post<VendorCustomer>(
      `${this.base}/vendor-routes/customers`,
      dto,
    );
  }

  /**
   * [MCP.3.8] «¿Es este?» antes del alta: clientes de la sucursal del vendedor con nombre
   * parecido, para no dar de alta un duplicado. Mismo permiso que el alta.
   */
  similarCustomers(name: string): Observable<SimilarCustomersResponse> {
    return this.http.get<SimilarCustomersResponse>(`${this.base}/new-customers/similar`, {
      params: new HttpParams().set('name', name),
    });
  }

  /**
   * Cartera del vendedor: clientes de las rutas de venta asignadas a este user
   * (commercial.vendor_sales_routes), ya ordenados por `visit_sequence` desde el
   * backend. Es la base de "Clientes por ver" / "Pedido nuevo".
   */
  myCartera(opts: { search?: string; pageSize?: number } = {}): Observable<{
    data: VendorCustomer[];
    total: number;
  }> {
    let p = new HttpParams()
      .set('mine', 'true')
      .set('pageSize', String(opts.pageSize ?? 200));
    if (opts.search) p = p.set('search', opts.search);
    return this.http.get<{ data: VendorCustomer[]; total: number }>(
      `${this.base}/customers`,
      { params: p },
    );
  }

  // ─── Catalog scoped al customer ───

  /**
   * Devuelve productos con SU precio para el customer dado. Resuelve la
   * price list (customer default → tenant default). Devuelve [] si no hay
   * price list aplicable.
   */
  /**
   * Devuelve productos con SU precio + stock disponible para el customer y warehouse
   * dados. J.6.7: si pasás `warehouseId`, cada item incluye `stock_available`.
   *
   * Recibe el customer YA resuelto (no lo re-fetchea): el caller ya lo tiene del
   * forkJoin de carga, así evitamos pedir `getCustomer` dos veces.
   */
  catalogForCustomer(
    customer: VendorCustomer,
    warehouseId?: string,
  ): Observable<{ priceListId: string; prices: PriceRow[] }> {
    return this.listasDePrecio().pipe(
      switchMap((priceLists) => {
        const list = this.listaDelCliente(customer, priceLists);
        if (!list) return of({ priceListId: '', prices: [] as PriceRow[] });
        // priced_only: el catálogo del vendedor = solo lo pedible (con precio),
        // completo. Sin esto el backend capa a 500 productos. Devolvemos el
        // priceListId para cachearlo (dedup del catálogo offline por lista).
        // sort=sales: más vendido → menos vendido (ranking real) arriba.
        return this.portal
          // [MCP.3.16] Con `stock_state`, la copia que se guarda en el teléfono (cacheContext guarda
          // los renglones tal cual) conserva el estado y la fecha de lectura de cada producto.
          // [VEX.1] Siempre, también para la camioneta: sin él el backend lee la copia deprecada
          // `commercial.stock`. El camión no tiene saldo en Kepler y sale «sin dato», declarado.
          .listPricesForList(list.id, warehouseId, { pricedOnly: true, sort: 'sales', stockState: true, keplerPrice: true })
          .pipe(
            map((prices) => {
              // [VTK.11] Queda en memoria para el siguiente cliente de la ruta.
              this.catalogosEnMemoria.set(`${list.id}|${warehouseId || ''}`, { prices, at: Date.now() });
              return { priceListId: list.id, prices };
            }),
          );
      }),
    );
  }

  /** La lista de precios del cliente: la suya, o la de la empresa por defecto. */
  private listaDelCliente(
    customer: VendorCustomer,
    priceLists: Array<{ id: string; is_default?: boolean }>,
  ): { id: string } | undefined {
    // `[VTK.30]` La regla vive en `precarga-de-ruta.ts`: la precarga y la toma de pedido eligen la misma lista.
    return listaDeCliente(customer, priceLists);
  }

  /**
   * `[VTK.30]` Guarda en el teléfono TODA la ruta de hoy para abrir cualquier cliente sin señal: las fichas
   * (una petición por cada 200) y el catálogo de cada lista de precios (una vez por lista). Conserva los
   * habituales de quien ya estaba guardado. Lanza si no se pudo leer la cartera; lo demás se cuenta.
   */
  async precargarRuta(): Promise<ResultadoPrecarga> {
    const POR_PAGINA = 200;
    const [sources, listas] = await Promise.all([
      firstValueFrom(this.myStockSources().pipe(catchError(() => of({ sucursal: null, camioneta: null })))),
      firstValueFrom(this.listasDePrecio()),
    ]);
    const wh = sources.sucursal?.id || '';
    const primera = await firstValueFrom(this.listCustomers({ scope: 'mine', pageSize: POR_PAGINA, page: 1 }));
    const clientes = [...(primera.data ?? [])];
    const paginas = paginasDeCartera(primera.total, POR_PAGINA);
    for (let p = 2; p <= paginas; p++) {
      const r = await firstValueFrom(this.listCustomers({ scope: 'mine', pageSize: POR_PAGINA, page: p }));
      clientes.push(...(r.data ?? []));
    }
    const { porLista, sinLista } = agruparPorLista(clientes, listas);
    let guardados = 0;
    let productos = 0;
    let listasFallidas = 0;
    for (const [, grupo] of porLista) {
      try {
        const cat = await firstValueFrom(this.catalogForCustomer(grupo[0], wh || undefined));
        if (!cat.priceListId || !cat.prices.length) {
          listasFallidas++;
          continue;
        }
        const habituales = async (id: string) => (await this.offlineDb.vendorCustomerCache.get(id).catch(() => undefined))?.frequent ?? [];
        await this.offlineDb.cacheVendorContext(grupo[0].id, {
          customer: grupo[0],
          priceListId: cat.priceListId,
          warehouseId: wh,
          prices: cat.prices,
          frequent: await habituales(grupo[0].id),
        });
        for (const c of grupo.slice(1)) {
          await this.offlineDb.cacheVendorCustomer(c.id, { customer: c, priceListId: cat.priceListId, frequent: await habituales(c.id) });
        }
        guardados += grupo.length;
        productos += cat.prices.length;
      } catch {
        listasFallidas++;
      }
    }
    return {
      clientes: clientes.length,
      guardados,
      sinLista: sinLista.length,
      listasFallidas,
      productos,
      incompleta: clientes.length < primera.total,
    };
  }

  /**
   * `[VTK.11]` El catálogo para ABRIR un cliente sin esperar la descarga: primero el de esta
   * sesión, luego el guardado en el celular, y sólo si no hay copia que sirva, el servidor.
   * La copia sirve si es de la misma sucursal y tiene menos de un día (`sirveCopia`). Quien la
   * use debe refrescarla detrás (`hayQueRefrescar`) y decir su edad.
   */
  catalogInstant(customer: VendorCustomer, warehouseId?: string): Observable<CatalogoAlAbrir> {
    const wh = warehouseId || '';
    return this.listasDePrecio().pipe(
      switchMap((priceLists) => {
        const list = this.listaDelCliente(customer, priceLists);
        if (!list) return of<CatalogoAlAbrir>({ priceListId: '', prices: [], origen: 'servidor', at: Date.now(), falla: 'sin_lista' });
        const mem = this.catalogosEnMemoria.get(`${list.id}|${wh}`);
        if (mem && sirveCopia({ warehouseId: wh, at: mem.at }, wh, Date.now())) {
          return of<CatalogoAlAbrir>({ priceListId: list.id, prices: mem.prices, origen: 'memoria', at: mem.at });
        }
        return from(this.offlineDb.getVendorCatalog(list.id).catch(() => undefined)).pipe(
          switchMap((guardado) => {
            const at = guardado ? Date.parse(guardado.cachedAt) : Number.NaN;
            const prices = (guardado?.prices ?? []) as PriceRow[];
            if (guardado && prices.length && sirveCopia({ warehouseId: guardado.warehouseId, at }, wh, Date.now())) {
              this.catalogosEnMemoria.set(`${list.id}|${wh}`, { prices, at });
              return of<CatalogoAlAbrir>({ priceListId: list.id, prices, origen: 'telefono', at });
            }
            return this.catalogForCustomer(customer, warehouseId).pipe(
              map((c): CatalogoAlAbrir => ({ ...c, origen: 'servidor', at: Date.now() })),
            );
          }),
        );
      }),
    );
  }

  /** Cobertura de precio de una lista (para "N sin precio · avisar a oficina"). */
  priceCoverage(priceListId: string) {
    return this.portal.priceListCoverage(priceListId);
  }

  // ─── Take order (find-or-create draft scoped al customer) ───

  /**
   * Obtiene draft activo DE ESTE vendedor para ESTE customer, si existe.
   * Scope obligatorio por `user_id` — sin esto, dos vendedores pueden tomar
   * drafts uno del otro al elegir el mismo cliente (bug encontrado en
   * audit 2026-06-01).
   */
  draftForCustomer(customerId: string): Observable<Order | null> {
    const userId = this.vendorUserId;
    if (!userId) return of(null);
    const params = new HttpParams()
      .set('status', 'draft')
      .set('customer_id', customerId)
      .set('user_id', userId)
      .set('pageSize', '5');
    return this.http
      .get<{ data: Order[] }>(`${this.base}/orders`, { params })
      .pipe(map((r) => (r.data?.[0] || null) as Order | null));
  }

  /** Crea un draft nuevo (sin chequear si ya hay uno). Para cuando el caller ya
   *  sabe que no existe draft — evita el GET extra de `draftForCustomer`. */
  createDraftForCustomer(
    customerId: string,
    warehouseId: string,
    deliveryType: 'route' | 'long_trip' = 'route',
  ): Observable<Order> {
    return this.http.post<Order>(`${this.base}/orders`, {
      customer_id: customerId,
      warehouse_id: warehouseId,
      delivery_type: deliveryType,
    });
  }

  ensureDraftForCustomer(
    customerId: string,
    warehouseId: string,
    deliveryType: 'route' | 'long_trip' = 'route',
  ): Observable<Order> {
    return this.draftForCustomer(customerId).pipe(
      switchMap((existing) =>
        existing ? of(existing) : this.createDraftForCustomer(customerId, warehouseId, deliveryType),
      ),
    );
  }

  /**
   * ⚠️ Con `sello`, `quantity` va EN LA UNIDAD CAPTURADA (2 = dos cajas) y convierte el
   * servidor; sin `sello`, en unidad base. Ver `PortalService.addLine`.
   */
  addLine(
    orderId: string,
    productId: string,
    quantity: number,
    sello?: { qty_unit: string; qty_factor: number },
    /** [MCP.3.13] Otra sucursal de la zona de la que se surte; sin ella, la del pedido. */
    origen?: string | null,
  ): Observable<OrderLine> {
    return this.portal.addLine(orderId, productId, quantity, sello, origen);
  }

  updateLine(
    orderId: string,
    lineId: string,
    quantity: number,
    sello?: { qty_unit: string; qty_factor: number },
    /** [MCP.3.13] Mover el renglón a otra sucursal de la zona (`null` = la del pedido). Omitido = no cambia. */
    origen?: string | null,
  ): Observable<OrderLine> {
    return this.portal.updateLine(orderId, lineId, quantity, sello, origen);
  }

  removeLine(orderId: string, lineId: string) {
    return this.portal.removeLine(orderId, lineId);
  }

  confirm(orderId: string) {
    return this.portal.confirm(orderId);
  }

  /** pending_approval → confirmed. El vendedor aprueba un pedido de preventa. */
  approve(orderId: string): Observable<VendorOrder> {
    return this.http.post<VendorOrder>(`${this.base}/orders/${orderId}/approve`, {});
  }

  /**
   * Tomar pedido en campo (preventa): draft → confirmed en 1 request atómico e
   * idempotente. Reemplaza el encadenado updateDraftHeader→confirm→approve, que
   * podía quedar a medias y dejar el reintento atascado en "solo desde draft".
   *
   * `[DN.8]` Siempre lleva `client_build`: el servidor la guarda en lo que registra para Compras y
   * así la medición separa esta versión de la PWA vieja (que bloqueaba en el teléfono).
   */
  placeOrder(
    orderId: string,
    dto: { requested_delivery_date?: string; notes?: string; delivery_type?: 'route' | 'long_trip' } = {},
  ): Observable<PlacedOrder> {
    return this.http.post<PlacedOrder>(`${this.base}/orders/${orderId}/place`, { ...dto, client_build: VENDOR_CLIENT_BUILD });
  }

  /**
   * Reabrir para corregir: confirmed/pending_approval → draft, conservando el folio.
   * El pedido vuelve a ser editable con el flujo normal y se re-agenda con placeOrder.
   * El backend rechaza lo entregado, lo cancelado, lo de otro vendedor, y avisa si el
   * cliente ya tiene otro pedido en curso.
   */
  reopenOrder(orderId: string, motivo?: MotivoElegido): Observable<VendorOrder> {
    // [MCP.18] El justificante: clave del catálogo + nota. El servidor lo valida y lo guarda en la historia.
    return this.http.post<VendorOrder>(`${this.base}/orders/${orderId}/reopen`, motivo ? { reason_code: motivo.reason_code, note: motivo.note ?? null } : {});
  }

  /**
   * `[MCP.18]` ¿Se puede corregir? Las mismas reglas de «Corregir» (D1: no con el surtido empezado) sin
   * reabrir nada, para no pedirle el motivo a la vendedora y después decirle que no.
   */
  puedeCorregir(orderId: string): Observable<VendorOrder> {
    return this.http.post<VendorOrder>(`${this.base}/orders/${orderId}/reopen`, { check_only: true });
  }

  /** `[MCP.18]` Cancelar un pedido que ya estaba agendado, con su motivo. */
  /**
   * `[MCP.21]` Modificar un pedido agendado desde su tarjeta (cantidades y quitar), con UN motivo, en una sola
   * transacción del servidor. `keepOpen` lo deja abierto para agregar productos en la captura.
   * `[MCP.29]` `nuevaEntrega` (YYYY-MM-DD) mueve el día de entrega en el mismo guardado (sola o con los productos).
   */
  modificarPedido(
    orderId: string, motivo: MotivoElegido, changes: OrderModifyChange[], keepOpen = false, nuevaEntrega?: string | null,
  ): Observable<VendorOrder> {
    return this.http.post<VendorOrder>(`${this.base}/orders/${orderId}/modify`, {
      reason_code: motivo.reason_code, note: motivo.note ?? null, changes, ...(keepOpen ? { keep_open: true } : {}),
      ...(nuevaEntrega ? { requested_delivery_date: nuevaEntrega } : {}),
    });
  }

  /**
   * `[MCP.56]` Pide quitar un producto de un pedido que ya se está surtiendo (`motivo`), o retira la petición
   * (`null`). En línea, como «Corregir»: la respuesta del servidor dice si todavía se puede.
   */
  pedirQuitar(orderId: string, lineId: string, motivo: MotivoElegido | null): Observable<{ line_id: string; removal_request: OrderLineRemovalRequest | null }> {
    const url = `${this.base}/orders/${orderId}/lines/${lineId}/removal-request`;
    type R = { line_id: string; removal_request: OrderLineRemovalRequest | null };
    return motivo
      ? this.http.post<R>(url, { reason_code: motivo.reason_code, note: motivo.note ?? null })
      : this.http.delete<R>(url);
  }

  cancelarConMotivo(orderId: string, motivo: MotivoElegido): Observable<Order> {
    return this.http.post<Order>(`${this.base}/orders/${orderId}/cancel`, { reason_code: motivo.reason_code, note: motivo.note ?? null });
  }

  /** confirmed → fulfilled. El vendedor marca el pedido como entregado en campo. */
  fulfill(orderId: string): Observable<VendorOrder> {
    return this.http.post<VendorOrder>(`${this.base}/orders/${orderId}/fulfill`, {});
  }

  cancel(orderId: string, reason?: string) {
    return this.portal.cancel(orderId, reason);
  }

  orderById(id: string) {
    return this.portal.orderById(id);
  }

  /**
   * Pedidos pendientes (pending_approval/confirmed) de UN cliente — para avisar
   * en take-order y no duplicar (preventa del portal o pedido de campo ya vivo).
   */
  pendingForCustomer(customerId: string): Observable<VendorOrder[]> {
    const params = new HttpParams()
      .set('customer_id', customerId)
      .set('statuses', 'pending_approval,confirmed')
      .set('pageSize', '10');
    return this.http
      .get<{ data: VendorOrder[] }>(`${this.base}/orders`, { params })
      .pipe(map((r) => r.data || []));
  }

  /**
   * Pedidos "por entregar" de la cartera del vendedor: preventa (creada por el
   * cliente) + de campo, en estados pending_approval y confirmed. Es la base del
   * apartado "Por entregar". Ordenados por fecha desc desde el backend.
   */
  pendingDeliveries(): Observable<VendorOrder[]> {
    const params = new HttpParams()
      .set('mine', 'true')
      .set('statuses', 'pending_approval,confirmed')
      .set('pageSize', '200');
    return this.http
      .get<{ data: VendorOrder[] }>(`${this.base}/orders`, { params })
      .pipe(map((r) => r.data || []));
  }

  /**
   * `[MCP.30]` «Por entregar» con su TOTAL: la lista trae como mucho {@link POR_ENTREGAR_TOPE} (los más recientes),
   * y el total dice si hay más, para que la pantalla lo declare. Con `q`, el servidor busca en TODOS los que
   * cumplen (folio, cliente, productos, vendedor, ruta o monto), no sólo en los que caben en la lista.
   */
  pendingDeliveriesPage(q?: string): Observable<{ data: VendorOrder[]; total: number }> {
    let params = new HttpParams()
      .set('mine', 'true')
      .set('statuses', 'pending_approval,confirmed')
      // [MCP.40.4.4] Sin lo ya entregado en una guía, y con la guía de lo que va cargado en una.
      .set('pending_delivery', 'true')
      .set('pageSize', String(POR_ENTREGAR_TOPE));
    if (q?.trim()) params = params.set('q', q.trim());
    return this.http
      .get<{ data: VendorOrder[]; total?: number }>(`${this.base}/orders`, { params })
      .pipe(map((r) => ({ data: r.data || [], total: Number(r.total ?? r.data?.length ?? 0) })));
  }

  /**
   * Pedidos a CARGAR: TODO pedido confirmado que ESTE vendedor tomó (`user_id`),
   * sin importar el día que abra Carga. Antes iba por `mine=true`, que scopea a
   * la ruta asignada para HOY (ISODOW) — frágil: la carga es para un día futuro y
   * el vendedor podía abrir Carga un día sin asignación → 0 filas. La agrupación
   * y el filtro por fecha de entrega los hace el componente. Solo cabeceras; las
   * líneas se piden con `orderById` para agregar productos.
   */
  cargaOrders(): Observable<VendorOrder[]> {
    const userId = this.vendorUserId;
    if (!userId) return of([]);
    const params = new HttpParams()
      .set('user_id', userId)
      .set('statuses', 'confirmed')
      .set('pageSize', '300');
    return this.http
      .get<{ data: VendorOrder[] }>(`${this.base}/orders`, { params })
      .pipe(map((r) => r.data || []));
  }

  /**
   * Reagenda la fecha de entrega de un pedido ya `confirmed` (o `pending_approval`).
   * `updateDraft` solo acepta drafts; esto corrige un pedido mal fechado (p.ej. el
   * default viejo que caía en domingo) sin tener que retomarlo.
   */
  rescheduleOrder(orderId: string, requestedDeliveryDate: string): Observable<VendorOrder> {
    return this.http.patch<VendorOrder>(`${this.base}/orders/${orderId}/delivery-date`, {
      requested_delivery_date: requestedDeliveryDate,
    });
  }

  // ─── Carga: checklist 'sí cargamos / no cargamos' (registrado en backend) ───

  /** Estados de carga (loaded/not_loaded) de las líneas de los pedidos dados. */
  cargaLoadStatuses(orderIds: string[]): Observable<CargaLoadStatusRow[]> {
    if (!orderIds.length) return of([]);
    const params = new HttpParams().set('order_ids', orderIds.join(','));
    return this.http.get<CargaLoadStatusRow[]>(`${this.base}/carga/load-status`, { params });
  }

  /** Marca una línea: loaded / not_loaded (+motivo) / pending (borra la fila). */
  setCargaLoadStatus(dto: SetCargaLoadStatus): Observable<unknown> {
    return this.http.put(`${this.base}/carga/load-status`, dto);
  }

  /** Marca varias líneas de una (toggle por pedido o por producto). */
  setCargaLoadStatusBulk(items: SetCargaLoadStatus[]): Observable<unknown> {
    return this.http.post(`${this.base}/carga/load-status/bulk`, { items });
  }

  // ─── Home "Mi ruta": feed unificado + autoventa ───

  /**
   * Feed del home "Mi ruta": cartera anotada (cobertura + actividad + pendientes) de un fetch.
   *
   * `[VTK.24]` Salta el service worker (`ngsw-bypass`, como parámetro y no como encabezado: un
   * encabezado propio obligaría a un preflight de CORS en la app instalada). Su caché `vendor-freshness`
   * servía la respuesta guardada sin decir de cuándo era; sin señal, Mi ruta usa la copia de Dexie, que
   * sí lo dice (`mi-ruta-copia.ts`). El servidor ignora el parámetro.
   */
  home(): Observable<HomeCustomer[]> {
    return this.http.get<HomeCustomer[]>(`${this.base}/vendor-routes/home`, {
      params: { 'ngsw-bypass': 'true' },
    });
  }

  // ─── [VR.SUP.1] Ruta del día escogida por el supervisor ───

  /** ¿Puede escoger ruta? + su elección de hoy + su agenda de hoy + rutas de su equipo. */
  dayPickState(): Observable<DayPickState> {
    return this.http.get<DayPickState>(`${this.base}/vendor-routes/day-pick`);
  }

  /** Trabaja HOY esta ruta de su equipo (vale solo para hoy). */
  setDayPick(routeId: string): Observable<DayPickChoice> {
    return this.http.put<DayPickChoice>(
      `${this.base}/vendor-routes/day-pick`,
      { route_id: routeId },
    );
  }

  /** Vuelve a su agenda normal de hoy. */
  clearDayPick(): Observable<DayPickCleared> {
    return this.http.delete<DayPickCleared>(`${this.base}/vendor-routes/day-pick`);
  }

  /**
   * Clientes due-for-reorder hoy (motor de inteligencia, Fase M). Tenant-wide;
   * el home lo intersecta con la cartera. Best-effort: si el endpoint no está
   * disponible (migración sin aplicar), el caller cae a [] sin romper la ruta.
   */
  nbaDue(): Observable<NbaDue[]> {
    return this.http.get<NbaDue[]>(`${this.base}/intelligence/nba`);
  }

  /** TC-V — Copiloto conversacional del vendedor (scoped a su cartera, stock PH). */
  thotChat(history: { role: 'user' | 'assistant'; content: string }[], message: string): Observable<VendorThotChatResult> {
    return this.http.post<VendorThotChatResult>(`${this.base}/intelligence/vendor/thot/chat`, { history, message });
  }
  thotFeedback(logId: string, vote: number): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`${this.base}/intelligence/thot/feedback`, { log_id: logId, vote });
  }

  /**
   * VQ: productos habituales del cliente (order pad). Best-effort: si el endpoint
   * no está (api sin desplegar), el caller cae a [] y muestra solo el catálogo.
   */
  frequentProducts(customerId: string, days = 120, limit = 50): Observable<FrequentProduct[]> {
    const p = new HttpParams().set('days', String(days)).set('limit', String(limit));
    return this.http.get<FrequentProduct[]>(`${this.base}/orders/frequent/${customerId}`, { params: p });
  }

  /** VQ: reemplaza TODAS las líneas del draft en 1 request (order pad bulk). */
  replaceLines(
    orderId: string,
    lines: { product_id: string; quantity: number }[],
  ): Observable<{ order_id: string; added: number; skipped: { product_id: string; reason: string }[] }> {
    return this.http.put<{ order_id: string; added: number; skipped: { product_id: string; reason: string }[] }>(
      `${this.base}/orders/${orderId}/lines`,
      { lines },
    );
  }

  /** Autoventa: entrega inmediata en un paso (draft/pending/confirmed → fulfilled). */
  deliverNow(orderId: string): Observable<VendorOrder> {
    return this.http.post<VendorOrder>(`${this.base}/orders/${orderId}/deliver-now`, {});
  }

  // ─── Por visitar: cobertura del día + check-in ───

  /** Cobertura del día: la cartera del vendedor anotada con visited_today + última visita. */
  coverage(): Observable<CoverageCustomer[]> {
    return this.http.get<CoverageCustomer[]>(`${this.base}/vendor-routes/coverage`);
  }

  /**
   * Registra un check-in de visita al cliente. Si se pasan coords (GPS del
   * vendedor al llegar), el backend las guarda en la visita y —si el cliente aún
   * no tiene coords canónicas— hace backfill capture-on-visit con guard
   * anti-traslape (devuelto en `location`).
   */
  checkIn(
    customerId: string,
    opts: { notes?: string; latitude?: number; longitude?: number } = {},
  ): Observable<{ id: string; location?: SetLocationResult | null }> {
    return this.http.post<{ id: string; location?: SetLocationResult | null }>(
      `${this.base}/vendor-routes/check-in`,
      {
        customer_id: customerId,
        notes: opts.notes || undefined,
        latitude: opts.latitude,
        longitude: opts.longitude,
      },
    );
  }

  /**
   * V.7 — Cierra la visita con su resultado. `had_order`/`had_ticket` los conoce
   * el front (qué se hizo en la visita); el motivo solo cuenta si no hubo venta.
   * Reusa la visita abierta de hoy o crea una (sirve de check-in).
   */
  finishVisit(
    customerId: string,
    opts: {
      had_order?: boolean;
      had_ticket?: boolean;
      no_sale_reason?: string;
      notes?: string;
      latitude?: number;
      longitude?: number;
    } = {},
  ): Observable<{ id: string; location?: SetLocationResult | null }> {
    return this.http.post<{ id: string; location?: SetLocationResult | null }>(
      `${this.base}/vendor-routes/visits/finish`,
      { customer_id: customerId, ...opts },
    );
  }

  /** V.6 — Clientes de la cartera cerca del vendedor (GPS), ordenados por distancia. */
  nearbyCustomers(lat: number, lng: number, radius?: number): Observable<NearbyCustomer[]> {
    let p = new HttpParams().set('lat', String(lat)).set('lng', String(lng));
    if (radius != null) p = p.set('radius', String(radius));
    return this.http.get<NearbyCustomer[]>(`${this.base}/vendor-routes/nearby`, { params: p });
  }

  /** V.6 — Setea/corrige las coords del cliente. `force` confirma pese al guard anti-traslape. */
  setCustomerLocation(
    customerId: string,
    lat: number,
    lng: number,
    force = false,
  ): Observable<SetLocationResult> {
    return this.http.post<SetLocationResult>(
      `${this.base}/vendor-routes/customers/${customerId}/location`,
      { latitude: lat, longitude: lng, force },
    );
  }

  // ─── My day: pedidos tomados HOY por este vendedor ───

  myOrdersToday(): Observable<Order[]> {
    const userId = this.vendorUserId;
    if (!userId) return of([]);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const params = new HttpParams()
      .set('from', today.toISOString())
      .set('user_id', userId)
      .set('pageSize', '50')
      // [MCP.3.14] Un renglón por pedido aunque lo surtan varias sucursales.
      .set('group', '1');
    return this.http
      .get<{ data: Order[] }>(`${this.base}/orders`, { params })
      .pipe(map((r) => r.data || []));
  }

  // ─── Warehouses (para default) ───

  defaultWarehouseId(): Observable<string | null> {
    return this.portal.listWarehouses().pipe(
      map((whs) => {
        const def = whs.find((w: any) => w.is_default) || whs[0];
        return def?.id || null;
      }),
    );
  }

  /**
   * Fuentes de existencia del vendedor: su sucursal de surtido + su camioneta
   * (para el toggle "ver sucursal / ver camioneta"). `camioneta` es null si no
   * tiene camión asignado.
   */
  myStockSources(): Observable<{
    sucursal: { id: string; code: string; name: string; assigned?: boolean; source?: string } | null;
    camioneta: { id: string; code: string; name: string } | null;
  }> {
    // [VTK.13] Son las mismas para todos los clientes de la ruta: una vez cada 5 min, no por apertura.
    return this.deSesion(`fuentes|${this.vendorUserId ?? ''}`, 5 * 60_000, () =>
      this.http.get<{
        sucursal: { id: string; code: string; name: string; assigned?: boolean; source?: string } | null;
        camioneta: { id: string; code: string; name: string } | null;
      }>(`${this.base}/vendor-routes/my-stock-sources`),
    );
  }

  /**
   * `[MCP.3.12]` Existencias de las sucursales de la zona del vendedor (la tira de cada producto).
   * Una vez cada 2 min por sesión: es la misma para todos los clientes de la ruta.
   */
  myZoneStock(): Observable<VendorZoneStockResponse> {
    return this.deSesion(`zona|${this.vendorUserId ?? ''}`, 2 * 60_000, () =>
      this.http.get<VendorZoneStockResponse>(`${this.base}/vendor-routes/my-zone-stock`),
    );
  }

  /**
   * `[VTK.13]` Pide las listas de precio YA, en paralelo con el cliente, para que `catalogInstant`
   * las encuentre resueltas en vez de abrir otro salto de red después de tener al cliente.
   */
  precalentarListas(): Observable<unknown> {
    return this.listasDePrecio();
  }

  // ─── Cierre de ruta: 3 tickets (venta/carga/combustible) ───

  /** Sube la foto → OCR (Claude) → campos parseados SIN guardar (preview). */
  procesarTicket(ticketType: RouteTicketType, file: File): Observable<ProcesarRouteTicketResult> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('ticket_type', ticketType);
    // No seteamos Content-Type: HttpClient pone el boundary multipart solo.
    return this.http.post<ProcesarRouteTicketResult>(
      `${this.base}/route-tickets/procesar`,
      fd,
    );
  }

  /** Guarda el ticket revisado. */
  guardarTicket(dto: {
    ticket_type: RouteTicketType;
    route_code: string;
    ticket_date: string;
    ticket_time?: string | null;
    total?: number | null;
    corte_number?: string | null;
    reference?: string | null;
    liters?: number | null;
    folio?: string | null; // solo carga
    cloudinary_public_id?: string | null;
    photo_url?: string | null;
    photo_preview_url?: string | null;
    ocr_json?: unknown;
    lines?: { product_id: string; quantity: number }[]; // solo carga
  }): Observable<RouteTicket> {
    return this.http.post<RouteTicket>(`${this.base}/route-tickets`, dto);
  }

  /** Lista los tickets del propio vendedor. */
  listTickets(opts: { ticket_type?: RouteTicketType; pageSize?: number } = {}): Observable<{
    data: RouteTicket[];
    total: number;
  }> {
    let p = new HttpParams().set('pageSize', String(opts.pageSize ?? 30));
    if (opts.ticket_type) p = p.set('ticket_type', opts.ticket_type);
    return this.http.get<{ data: RouteTicket[]; total: number }>(
      `${this.base}/route-tickets`,
      { params: p },
    );
  }

  // ── Horus: lo que el Supervisor IA dejó para ESTE colaborador (self-scoped) ──
  private readonly supBase = environment.apiUrl + '/supervisor-ai/field';

  mySupervisorTasks(): Observable<SupervisorTask[]> {
    return this.http
      .get<{ rows: SupervisorTask[] }>(`${this.supBase}/my-tasks`)
      .pipe(map((r) => r.rows || []));
  }
  mySupervisorCoaching(): Observable<SupervisorCoaching[]> {
    return this.http
      .get<{ rows: SupervisorCoaching[] }>(`${this.supBase}/my-coaching`)
      .pipe(map((r) => r.rows || []));
  }
  ackSupervisorTask(id: string): Observable<{ id: string; status: string }> {
    return this.http.post<{ id: string; status: string }>(`${this.supBase}/tasks/${id}/ack`, {});
  }
  ackSupervisorCoaching(id: string): Observable<{ id: string; status: string }> {
    return this.http.post<{ id: string; status: string }>(`${this.supBase}/coaching/${id}/ack`, {});
  }
}

export interface SupervisorTask {
  id: string;
  task_type: 'visit' | 'recover' | 'reprioritize' | 'recapture';
  title: string;
  details?: Record<string, unknown>;
  status: string;
  due_date?: string | null;
  store_id?: string | null;
  route_id?: string | null;
  created_at: string;
}

export interface SupervisorCoaching {
  id: string;
  category: string;
  message: string;
  status: string;
  created_at: string;
}
