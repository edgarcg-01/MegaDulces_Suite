import Dexie, { Table } from 'dexie';
import { Injectable } from '@angular/core';
import { type PendientesAjenos, delUsuario, deOtrasPersonas } from './cola-del-usuario';

// Interfaces basadas en tu modelo existente
export interface TiendaOffline {
  id: string;
  nombre: string;
  lat: number;
  lng: number;
  direccion?: string;
  zona?: string;
  ultima_sincronizacion: string;
}

/**
 * Breadcrumb GPS (Fase 2 tiempos muertos). Ping periódico de posición que se
 * encola offline y se sincroniza en bulk a POST /reports/route-pings. `id` =
 * client_uuid (dedup idempotente server-side). `sincronizado=false` hasta que
 * el sync confirme.
 */
export interface RoutePing {
  id: string; // client_uuid (UUID v4 local)
  userId: string;
  routeId: string | null;
  capturedAt: string; // ISO del fix GPS
  lat: number;
  lng: number;
  accuracyM?: number;
  speedMps?: number;
  source: 'foreground' | 'background';
  sincronizado: boolean;
  intentos_fallidos: number;
}

export interface VisitaPendiente {
  id: string; // UUID v4 generado localmente
  tiendaId: string;
  userId: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  latitud: number;
  longitud: number;
  precision: number;
  exhibiciones: any[]; // Tus exhibiciones existentes
  stats: any; // Stats del daily-capture
  sincronizado: boolean;
  intentos_fallidos: number;
  ultimo_intento: string;
  flag_fraude?: boolean; // Detectado en frontend
  // Fase V offline: foto del ticket guardada sin red. El OCR (`/ai/ticket/extract`)
  // se difiere al sync — ahí se llenan los productosMarcados de la exhibición.
  ticketPhotoBlobId?: string; // FK a photos.id (tabla de blobs Dexie v2)
  ticketPendingAnalysis?: boolean;
  // v4: venta del vendor-capture pendiente de POST a /commercial/vendor-sales.
  // El sync la postea DESPUÉS del POST exitoso a /daily-captures (necesita el
  // daily_capture_id devuelto por server para linkear). Si deferredFromTicket
  // y lines está vacío, el sync construye las líneas desde el OCR diferido.
  pendingSale?: PendingVendorSale;
  // Captura del vendedor anclada al cliente comercial (customer-driven): el sync
  // manda customer_id y el server deriva store_id; tiendaId queda vacío.
  customerId?: string;
}

export interface PendingVendorSale {
  customer_id?: string; // cliente comercial — ancla principal (customer-driven)
  store_id?: string; // legacy/derivado server-side (puede faltar)
  sale_date: string;
  route_id: string | null;
  capture_ref: string;
  ticket_photo_url: string | null;
  ticket_cloudinary_public_id: string | null;
  lines: Array<{
    sku: string;
    product_name: string | null;
    quantity: number;
    confidence: string;
  }>;
  deferredFromTicket?: boolean;
  // Populado tras sync exitoso de la visita (response.id de /daily-captures).
  // Permite reintentar la venta sola si el POST de /commercial/vendor-sales
  // falla pero la visita ya quedó persistida en el server.
  daily_capture_id?: string;
}

export interface CatalogoOffline {
  id: string;
  tipo: 'ubicaciones' | 'conceptos' | 'niveles' | 'scoring' | 'planograma' | 'stores' | 'daily-captures-today' | 'daily-assignment-today' | 'frecuentes'
    // `[VTK.17]` La copia de precios del checador, por sucursal (`verificador-precios:NN`).
    | 'verificador-precios'
    // `[VTK.24]` La copia de «Mi ruta», por vendedor (`mi-ruta:<userId>`).
    | 'mi-ruta';
  datos: any;
  version: string;
  ultima_sincronizacion: string;
}

export interface SyncLog {
  id: string;
  tipo: 'visita' | 'catalogo';
  entidad_id: string;
  estado: 'pendiente' | 'exitoso' | 'error';
  mensaje: string;
  fecha: string;
}

/**
 * v2: tabla `photos` separada. Las fotos se guardan como Blob (binario crudo)
 * en lugar de base64 dentro de `visitas.exhibiciones[].fotoBase64`. Beneficios:
 *
 * - **~25% menos storage** (base64 expande binario ~33%; Blob no).
 * - **Menos memory pressure**: no serializamos el blob al leer la visita.
 * - **Quota-safe**: Dexie maneja blobs grandes mejor que cadenas largas.
 *
 * Cada exhibición ahora referencia su foto con `_photoBlobId` (UUID).
 * Backward-compat: si una visita legacy todavía tiene `fotoBase64`, el sync
 * code la procesa igual (fallback path en `offline-sync.service.ts`).
 */
export interface PhotoBlob {
  id: string;       // UUID v4
  visitaId: string; // FK lógica a visitas.id (para limpieza en cascada)
  blob: Blob;
  mime: string;
  createdAt: string;
}

/**
 * v3: tiendas creadas offline pendientes de sincronización.
 * Al volver online, el sync POST /stores las crea en backend, recibe el ID
 * real, lo guarda en `serverId`, y vuelve a procesar visitas pendientes
 * que apuntaban al `id` local para remappearlas al serverId.
 */
export interface TiendaPendiente {
  id: string;           // UUID v4 generado localmente
  nombre: string;
  latitud: number;
  longitud: number;
  serverId?: string;    // Asignado tras POST exitoso
  sincronizado: boolean;
  intentos_fallidos: number;
  ultimo_intento: string;
}

/**
 * v6: clientes creados offline (alta del vendedor sin red). El sync los POSTea a
 * /commercial/vendor-routes/customers al volver online. NO se pueden operar
 * (pedido/captura) hasta sincronizar — no existen aún en el catálogo backend.
 */
export interface PendingCustomer {
  id: string;           // UUID v4 local
  userId: string;
  name: string;
  phone?: string;
  whatsapp?: string;
  rfc?: string;
  notes?: string;
  latitude?: number;
  longitude?: number;
  serverId?: string;    // customer.id real tras POST exitoso
  sincronizado: boolean;
  intentos_fallidos: number;
  ultimo_intento: string;
}

/**
 * v7: tickets de ruta capturados sin red (cierre de ruta: corte/carga/combustible).
 * Guardamos la FOTO (blob) + tipo; el OCR corre en el server, así que se DIFIERE
 * al sync: al reconectar → POST /commercial/route-tickets/procesar (OCR) → si la ruta matchea,
 * POST /commercial/route-tickets (guarda). Si el OCR no matchea la ruta, reintenta hasta el cap
 * (queda como "muerto" para acción manual, igual que las visitas).
 */
export interface RouteTicketPendiente {
  id: string;               // UUID v4 local
  userId: string;
  ticketType: 'venta' | 'carga' | 'combustible';
  ticketDate: string;       // fecha local fallback (YYYY-MM-DD) si el OCR no la detecta
  blob: Blob;               // foto comprimida del ticket
  mime: string;
  sincronizado: boolean;
  intentos_fallidos: number;
  ultimo_intento: string;
  createdAt: string;
  /**
   * `[VTK.19]` La respuesta del OCR ya leída (ruta reconocida). Si después falla el guardado, el
   * reintento la reusa en vez de volver a subir la foto. Sin índice: no cambia el esquema de Dexie.
   */
  ocr?: unknown;
}

/**
 * `[VTK.31]` v9: la llegada al cliente y el «no pidió nada» registrados SIN señal. Medido el 2026-11-23 en
 * el emulador sin red: «No se pudo registrar la visita» y la visita se perdía. Se guardan aquí con su hora
 * REAL y suben en orden (la llegada antes que su cierre) a los mismos endpoints, mandando esa hora
 * (`visited_at` / `ended_at`): la API la usa y reconoce el reintento por la hora exacta. No es la tabla
 * `visitas`: ésa es la captura de exhibición de Trade, con otro endpoint y otro conteo.
 */
export interface VisitaDeRutaPendiente {
  id: string; // UUID v4 local
  userId: string;
  customerId: string;
  tipo: 'llegada' | 'cierre';
  /** Hora real de la llegada (ISO). En un cierre, la de la llegada que cierra, si se guardó aquí. */
  visitedAt?: string;
  /** Hora real del cierre (ISO). Sólo en `cierre`. */
  endedAt?: string;
  latitude?: number;
  longitude?: number;
  noSaleReason?: string;
  notes?: string;
  hadOrder?: boolean;
  hadTicket?: boolean;
  sincronizado: boolean;
  intentos_fallidos: number;
  ultimo_intento: string;
  createdAt: string;
}

/**
 * v8: caché del catálogo por price-list (compartido entre clientes con la misma
 * lista → dedup). Permite ABRIR el take-order sin red. Se rellena al cargar un
 * cliente online. `prices`/`warehouseId` son lo que necesita la pantalla.
 */
export interface VendorCatalogCache {
  id: string; // priceListId
  warehouseId: string;
  prices: any[]; // PriceRow[] (tipo del front; evitamos acoplar la lib offline)
  cachedAt: string;
}

/**
 * v8: contexto del cliente para take-order offline. Liviano: apunta al
 * priceListId (catálogo en VendorCatalogCache) + sus habituales. Se rellena al
 * abrir el cliente online.
 */
export interface VendorCustomerCache {
  id: string; // customerId
  customer: any; // VendorCustomer
  priceListId: string;
  frequent: any[]; // FrequentProduct[]
  cachedAt: string;
}

/** Línea de un pedido armado offline (snapshot de precio para totales locales). */
export interface OfflinePedidoLine {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  tax_rate: number;
  min_qty: number;
}

/**
 * v8: pedido armado SIN red. `status='building'` mientras el vendedor lo arma;
 * `'ready'` cuando lo confirma (entra a la cola de sync). El replay hace
 * createDraft → replaceLines → place. `serverOrderId` se llena tras crear el
 * draft real → idempotencia: si el replay reintenta, no recrea el pedido.
 */
export interface PedidoPendiente {
  id: string; // UUID v4 local (sync_uuid)
  userId: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  requestedDeliveryDate: string;
  lines: OfflinePedidoLine[];
  status: 'building' | 'ready';
  /**
   * `[VTK.32]` Indicaciones para el surtidor capturadas sin señal. Viajan en el mismo `place` que con señal.
   * Sin índice: no cambia el esquema de Dexie (no hace falta versión nueva).
   */
  notes?: string;
  serverOrderId?: string; // order.id real tras createDraft (guard de idempotencia)
  serverCode?: string; // folio real tras sync
  sincronizado: boolean;
  intentos_fallidos: number;
  ultimo_intento: string;
  createdAt: string;
}

@Injectable({ providedIn: 'root' })
export class OfflineDatabaseService extends Dexie {
  tiendas!: Table<TiendaOffline, string>;
  visitas!: Table<VisitaPendiente, string>;
  catalogos!: Table<CatalogoOffline, string>;
  syncLogs!: Table<SyncLog, string>;
  photos!: Table<PhotoBlob, string>;
  tiendasPendientes!: Table<TiendaPendiente, string>;
  routePings!: Table<RoutePing, string>;
  clientesPendientes!: Table<PendingCustomer, string>;
  routeTicketsPendientes!: Table<RouteTicketPendiente, string>;
  vendorCatalogCache!: Table<VendorCatalogCache, string>;
  vendorCustomerCache!: Table<VendorCustomerCache, string>;
  pedidosPendientes!: Table<PedidoPendiente, string>;
  visitasDeRuta!: Table<VisitaDeRutaPendiente, string>;

  constructor() {
    super('TradeMarketingOfflineDB');

    this.version(1).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha'
    });

    // v2: tabla photos separada para Blobs. Migración no-destructiva: las
    // visitas v1 con fotoBase64 siguen funcionando vía fallback en el sync.
    this.version(2).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha',
      photos: 'id, visitaId, createdAt',
    });

    // v3: tabla tiendasPendientes para crear tiendas offline.
    // El sync las POSTea primero y luego remappea visitas pendientes que
    // apuntaban al ID local hacia el serverId recibido.
    this.version(3).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha',
      photos: 'id, visitaId, createdAt',
      tiendasPendientes: 'id, nombre, sincronizado, intentos_fallidos',
    });

    // v4: campo pendingSale en visitas (sin index — propiedad libre).
    // Misma definición de stores que v3; Dexie sube versión sin re-indexar.
    this.version(4).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha',
      photos: 'id, visitaId, createdAt',
      tiendasPendientes: 'id, nombre, sincronizado, intentos_fallidos',
    });

    // v5: tabla routePings (breadcrumbs GPS, Fase 2 tiempos muertos). `id` =
    // client_uuid. Index sincronizado para drenar la cola; capturedAt para orden.
    this.version(5).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha',
      photos: 'id, visitaId, createdAt',
      tiendasPendientes: 'id, nombre, sincronizado, intentos_fallidos',
      routePings: 'id, userId, sincronizado, capturedAt, intentos_fallidos',
    });

    // v6: tabla clientesPendientes (alta de cliente offline).
    this.version(6).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha',
      photos: 'id, visitaId, createdAt',
      tiendasPendientes: 'id, nombre, sincronizado, intentos_fallidos',
      routePings: 'id, userId, sincronizado, capturedAt, intentos_fallidos',
      clientesPendientes: 'id, userId, sincronizado, intentos_fallidos',
    });

    // v7: tabla routeTicketsPendientes (cierre de ruta offline — OCR diferido).
    this.version(7).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha',
      photos: 'id, visitaId, createdAt',
      tiendasPendientes: 'id, nombre, sincronizado, intentos_fallidos',
      routePings: 'id, userId, sincronizado, capturedAt, intentos_fallidos',
      clientesPendientes: 'id, userId, sincronizado, intentos_fallidos',
      routeTicketsPendientes: 'id, userId, sincronizado, ticketType, intentos_fallidos',
    });

    // v8: take-order offline — caché de catálogo/cliente (abrir sin red) +
    // pedidosPendientes (armar/confirmar sin red, replay al reconectar).
    this.version(8).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha',
      photos: 'id, visitaId, createdAt',
      tiendasPendientes: 'id, nombre, sincronizado, intentos_fallidos',
      routePings: 'id, userId, sincronizado, capturedAt, intentos_fallidos',
      clientesPendientes: 'id, userId, sincronizado, intentos_fallidos',
      routeTicketsPendientes: 'id, userId, sincronizado, ticketType, intentos_fallidos',
      vendorCatalogCache: 'id, cachedAt',
      vendorCustomerCache: 'id, cachedAt',
      pedidosPendientes: 'id, userId, customerId, sincronizado, status, intentos_fallidos',
    });

    // [VTK.31] v9: visitas de ruta (llegada / no pidió nada) registradas sin señal. Sólo AGREGA una tabla:
    // las de v8 se repiten tal cual (Dexie pide el esquema completo por versión) y no hay upgrade().
    this.version(9).stores({
      tiendas: 'id, nombre, zona, ultima_sincronizacion',
      visitas: 'id, tiendaId, userId, sincronizado, fecha, intentos_fallidos',
      catalogos: 'id, tipo, version, ultima_sincronizacion',
      syncLogs: 'id, tipo, entidad_id, estado, fecha',
      photos: 'id, visitaId, createdAt',
      tiendasPendientes: 'id, nombre, sincronizado, intentos_fallidos',
      routePings: 'id, userId, sincronizado, capturedAt, intentos_fallidos',
      clientesPendientes: 'id, userId, sincronizado, intentos_fallidos',
      routeTicketsPendientes: 'id, userId, sincronizado, ticketType, intentos_fallidos',
      vendorCatalogCache: 'id, cachedAt',
      vendorCustomerCache: 'id, cachedAt',
      pedidosPendientes: 'id, userId, customerId, sincronizado, status, intentos_fallidos',
      visitasDeRuta: 'id, userId, customerId, sincronizado, intentos_fallidos',
    });

    // Hooks para auditoría
    this.visitas.hook('creating', (primKey, obj, trans) => {
      console.log(`[OfflineDB] Creando visita: ${obj.id}`);
    });

    this.visitas.hook('updating', (modifications, primKey, obj, trans) => {
      console.log(`[OfflineDB] Actualizando visita: ${primKey}`, modifications);
    });

    this.requestPersistentStorage();
  }

  /**
   * Pide al browser que marque este origen como "persistente" — sin esto
   * Chrome/Safari pueden evictar IndexedDB bajo presión de almacenamiento
   * (visitas pendientes desaparecen silenciosamente). Idempotente:
   * llamarlo varias veces es seguro. Best-effort: si el browser no lo
   * soporta o el usuario lo rechaza, seguimos funcionando igual.
   */
  private async requestPersistentStorage(): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
      const already = await navigator.storage.persisted?.().catch(() => false);
      if (already) return;
      const granted = await navigator.storage.persist();
      console.log(`[OfflineDB] storage.persist() → ${granted ? 'concedido' : 'denegado'}`);
      if (navigator.storage.estimate) {
        const est = await navigator.storage.estimate().catch(() => null);
        if (est?.quota && est?.usage) {
          const pct = Math.round((est.usage / est.quota) * 100);
          console.log(`[OfflineDB] Storage: ${(est.usage / 1024 / 1024).toFixed(1)}MB / ${(est.quota / 1024 / 1024).toFixed(0)}MB (${pct}%)`);
        }
      }
    } catch (err) {
      console.warn('[OfflineDB] requestPersistentStorage falló (no crítico):', err);
    }
  }

  // --- Tiendas ---
  async guardarTiendas(tiendas: TiendaOffline[]) {
    await this.transaction('rw', this.tiendas, async () => {
      await this.tiendas.clear();
      await this.tiendas.bulkPut(tiendas.map(tienda => ({
        ...tienda,
        ultima_sincronizacion: new Date().toISOString()
      })));
    });
    console.log(`[OfflineDB] Guardadas ${tiendas.length} tiendas`);
  }

  async getTiendas(): Promise<TiendaOffline[]> {
    return await this.tiendas.toArray();
  }

  // --- Clientes pendientes (alta offline) ---
  async guardarClientePendiente(
    c: Omit<PendingCustomer, 'id' | 'sincronizado' | 'intentos_fallidos' | 'ultimo_intento'>,
  ): Promise<string> {
    const id = crypto.randomUUID();
    await this.clientesPendientes.add({
      ...c,
      id,
      sincronizado: false,
      intentos_fallidos: 0,
      ultimo_intento: new Date().toISOString(),
    });
    console.log(`[OfflineDB] Cliente guardado localmente: ${id}`);
    return id;
  }

  async getClientesPendientes(): Promise<PendingCustomer[]> {
    const todos = await this.clientesPendientes.toArray();
    return todos.filter((c) => c.sincronizado === false);
  }

  async marcarClienteSincronizado(id: string, serverId?: string): Promise<void> {
    await this.clientesPendientes.update(id, { sincronizado: true, serverId });
  }

  async incrementarIntentoCliente(id: string): Promise<void> {
    const c = await this.clientesPendientes.get(id);
    if (c) {
      await this.clientesPendientes.update(id, {
        intentos_fallidos: (c.intentos_fallidos || 0) + 1,
        ultimo_intento: new Date().toISOString(),
      });
    }
  }

  async getTiendaById(id: string | null): Promise<TiendaOffline | undefined> {
    if (!id) return undefined;
    return await this.tiendas.get(id);
  }

  // --- [VTK.31] Visitas de ruta registradas sin señal (llegada / no pidió nada) ---
  async guardarVisitaDeRuta(
    v: Omit<VisitaDeRutaPendiente, 'id' | 'sincronizado' | 'intentos_fallidos' | 'ultimo_intento' | 'createdAt'>,
  ): Promise<VisitaDeRutaPendiente> {
    const now = new Date().toISOString();
    const fila: VisitaDeRutaPendiente = { ...v, id: crypto.randomUUID(), sincronizado: false, intentos_fallidos: 0, ultimo_intento: now, createdAt: now };
    await this.visitasDeRuta.add(fila);
    return fila;
  }

  /** Las que faltan por subir, en el orden en que se registraron (la llegada antes que su cierre). */
  async getVisitasDeRutaPendientes(): Promise<VisitaDeRutaPendiente[]> {
    const todas = await this.visitasDeRuta.toArray();
    return todas.filter((v) => !v.sincronizado).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** La llegada sin subir de esta persona a este cliente (para que su cierre cierre ÉSA). */
  async llegadaPendiente(userId: string, customerId: string): Promise<VisitaDeRutaPendiente | undefined> {
    const todas = await this.getVisitasDeRutaPendientes();
    return todas.filter((v) => v.userId === userId && v.customerId === customerId && v.tipo === 'llegada').pop();
  }

  async marcarVisitaDeRutaSincronizada(id: string): Promise<void> {
    await this.visitasDeRuta.update(id, { sincronizado: true, ultimo_intento: new Date().toISOString() });
  }

  async incrementarIntentoVisitaDeRuta(id: string, error: string): Promise<void> {
    const v = await this.visitasDeRuta.get(id);
    if (!v) return;
    await this.visitasDeRuta.update(id, { intentos_fallidos: (v.intentos_fallidos || 0) + 1, ultimo_intento: new Date().toISOString() });
    await this.addSyncLog({ tipo: 'visita', entidad_id: id, estado: 'error', mensaje: `visita-de-ruta: ${error}`, fecha: new Date().toISOString() });
  }

  // --- Route tickets pendientes (cierre de ruta offline) ---
  async guardarRouteTicketPendiente(
    t: Omit<RouteTicketPendiente, 'id' | 'sincronizado' | 'intentos_fallidos' | 'ultimo_intento' | 'createdAt'>,
  ): Promise<string> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await this.routeTicketsPendientes.add({
      ...t,
      id,
      sincronizado: false,
      intentos_fallidos: 0,
      ultimo_intento: now,
      createdAt: now,
    });
    console.log(`[OfflineDB] Ticket de ruta guardado localmente: ${id} (${t.ticketType})`);
    return id;
  }

  async getRouteTicketsPendientes(): Promise<RouteTicketPendiente[]> {
    const todos = await this.routeTicketsPendientes.toArray();
    return todos.filter((t) => t.sincronizado === false);
  }

  /** `[VTK.23]` Los de esa persona: en un teléfono compartido no se cuentan los tickets de otra. */
  async contarRouteTicketsPendientes(userId: string | null | undefined): Promise<number> {
    return delUsuario(await this.getRouteTicketsPendientes(), userId).length;
  }

  /**
   * `[VTK.26]` Lo que el teléfono guarda sin subir de OTRA(S) persona(s): visitas, pedidos confirmados,
   * tickets de ruta y clientes nuevos (vivos o al tope de intentos: sólo su dueña los puede subir).
   */
  async getPendientesDeOtros(userId: string | null | undefined): Promise<PendientesAjenos> {
    const [visitas, pedidos, tickets, clientes] = await Promise.all([
      this.visitas.toArray(),
      this.pedidosPendientes.toArray(),
      this.routeTicketsPendientes.toArray(),
      this.clientesPendientes.toArray(),
    ]);
    const v = deOtrasPersonas(visitas.filter((x) => x.sincronizado === false), userId);
    const p = deOtrasPersonas(pedidos.filter((x) => !x.sincronizado && x.status === 'ready'), userId);
    const t = deOtrasPersonas(tickets.filter((x) => x.sincronizado === false), userId);
    const c = deOtrasPersonas(clientes.filter((x) => x.sincronizado === false), userId);
    const personas = new Set([...v, ...p, ...t, ...c].map((x) => x.userId)).size;
    return { pedidos: p.length, tickets: t.length, visitas: v.length, clientes: c.length, personas };
  }

  /** `[VTK.19]` Guarda la lectura del OCR para que un reintento del guardado no la repita. */
  async guardarOcrRouteTicket(id: string, ocr: unknown): Promise<void> {
    await this.routeTicketsPendientes.update(id, { ocr });
  }

  async marcarRouteTicketSincronizado(id: string): Promise<void> {
    await this.routeTicketsPendientes.update(id, {
      sincronizado: true,
      ultimo_intento: new Date().toISOString(),
    });
  }

  async incrementarIntentoRouteTicket(id: string, error: string): Promise<void> {
    const t = await this.routeTicketsPendientes.get(id);
    if (!t) return;
    await this.routeTicketsPendientes.update(id, {
      intentos_fallidos: (t.intentos_fallidos || 0) + 1,
      ultimo_intento: new Date().toISOString(),
    });
    await this.addSyncLog({
      tipo: 'visita',
      entidad_id: id,
      estado: 'error',
      mensaje: `route-ticket: ${error}`,
      fecha: new Date().toISOString(),
    });
  }

  // --- Visitas Pendientes ---
  /**
   * @param idOverride si se pasa, se usa como `visita.id` en lugar de generar
   *   un UUID v4 nuevo. CRÍTICO para idempotencia: cuando el online falla
   *   tras commit en server, el catchError debe pasar el mismo syncUuid que
   *   se envió en el POST para que el sync background dedup contra ese mismo
   *   valor en lugar de crear duplicado con UUID nuevo.
   */
  async guardarVisitaPendiente(
    visita: Omit<VisitaPendiente, 'id' | 'sincronizado' | 'intentos_fallidos' | 'ultimo_intento'>,
    idOverride?: string,
  ): Promise<string> {
    const id = idOverride || crypto.randomUUID();
    const visitaCompleta: VisitaPendiente = {
      ...visita,
      id,
      sincronizado: false,
      intentos_fallidos: 0,
      ultimo_intento: new Date().toISOString()
    };

    // ON CONFLICT defensa: si por alguna razón llega 2 veces el mismo
    // idOverride (ej. user hace doble click + 2 catchErrors), no creamos
    // duplicado en Dexie. Usar `put` en vez de `add` cuando hay override.
    if (idOverride) {
      await this.visitas.put(visitaCompleta);
    } else {
      await this.visitas.add(visitaCompleta);
    }
    console.log(`[OfflineDB] Visita guardada localmente: ${id} (override=${!!idOverride})`);
    return id;
  }

  async getVisitasPendientes(): Promise<VisitaPendiente[]> {
    // Dexie con boolean usa 0/1 internamente, usamos filtro manual
    const todas = await this.visitas.toArray();
    return todas.filter(v => v.sincronizado === false);
  }

  async getVisitasPendientesPorUsuario(userId: string): Promise<VisitaPendiente[]> {
    const todas = await this.visitas.toArray();
    return todas.filter(visita => visita.sincronizado === false && visita.userId === userId);
  }

  async marcarVisitaSincronizada(visitaId: string): Promise<void> {
    const visita = await this.visitas.get(visitaId);
    if (!visita) {
      console.warn(`[OfflineDB] Visita no encontrada: ${visitaId}`);
      return;
    }

    await this.visitas.update(visitaId, { 
      sincronizado: true,
      ultimo_intento: new Date().toISOString()
    });
    console.log(`[OfflineDB] Visita marcada como sincronizada: ${visitaId}`);
  }

  /**
   * Actualiza el `tiendaId` de una visita pendiente. Se usa en el flujo de
   * sync para reparar retroactivamente visitas guardadas con el placeholder
   * legacy 'default' (antes del fix de offline stores).
   */
  async actualizarTiendaIdVisita(visitaId: string, tiendaId: string): Promise<void> {
    await this.visitas.update(visitaId, { tiendaId });
    console.log(`[OfflineDB] tiendaId reparado en visita ${visitaId} -> ${tiendaId}`);
  }

  async incrementarIntentoFallido(visitaId: string, error: string): Promise<void> {
    const visita = await this.visitas.get(visitaId);
    if (visita) {
      await this.visitas.update(visitaId, {
        intentos_fallidos: visita.intentos_fallidos + 1,
        ultimo_intento: new Date().toISOString()
      });
      
      // Log del error
      await this.addSyncLog({
        tipo: 'visita',
        entidad_id: visitaId,
        estado: 'error',
        mensaje: error,
        fecha: new Date().toISOString()
      });
    }
  }

  async limpiarVisitasSincronizadas(diasAntiguedad: number = 7): Promise<number> {
    const fechaLimite = new Date();
    fechaLimite.setDate(fechaLimite.getDate() - diasAntiguedad);
    
    // Obtener IDs de visitas sincronizadas antiguas
    const todas = await this.visitas.toArray();
    const aEliminar = todas
      .filter(visita => visita.sincronizado === true && new Date(visita.ultimo_intento) < fechaLimite)
      .map(v => v.id);
    
    // Eliminar en lotes
    await this.visitas.bulkDelete(aEliminar);
    
    console.log(`[OfflineDB] Eliminadas ${aEliminar.length} visitas sincronizadas antiguas`);
    return aEliminar.length;
  }

  // --- Catálogos ---
  async guardarCatalogo(tipo: string, datos: any, version: string): Promise<void> {
    // Use tipo as the document ID so put() always replaces the same entry
    const catalogo: CatalogoOffline = {
      id: tipo,
      tipo: tipo as any,
      datos,
      version,
      ultima_sincronizacion: new Date().toISOString()
    };

    await this.catalogos.put(catalogo);
    console.log(`[OfflineDB] Catálogo guardado: ${tipo} v${version}`);
  }

  async getCatalogo(tipo: string): Promise<CatalogoOffline | undefined> {
    return await this.catalogos.where('tipo').equals(tipo as any).first();
  }

  async getCatalogos(): Promise<CatalogoOffline[]> {
    return await this.catalogos.toArray();
  }

  // --- `[VTK.17]` Copia de precios del checador (una por sucursal) ---
  // Misma forma que la del verificador de la tienda (`apps/view`): la llave es
  // `verificador-precios:NN` y se lee con `get(id)`, no por índice de `tipo` — `where('tipo').first()`
  // devolvería una sucursal cualquiera. Sin versión nueva de Dexie: `catalogos` ya existe con `id`
  // como llave y `tipo` como índice, y un valor nuevo de `tipo` no cambia el esquema.

  private static copiaPreciosId(sucursal: string): string {
    return `verificador-precios:${sucursal}`;
  }

  /** Guarda (reemplaza) la copia de precios de UNA sucursal. `ultima_sincronizacion` = cuándo se bajó. */
  async guardarCopiaPrecios(sucursal: string, datos: unknown, version: string): Promise<void> {
    await this.catalogos.put({
      id: OfflineDatabaseService.copiaPreciosId(sucursal),
      tipo: 'verificador-precios',
      datos,
      version,
      ultima_sincronizacion: new Date().toISOString(),
    });
  }

  /** La copia de esa sucursal, o `undefined` si nunca se bajó. */
  async getCopiaPrecios(sucursal: string): Promise<CatalogoOffline | undefined> {
    return await this.catalogos.get(OfflineDatabaseService.copiaPreciosId(sucursal));
  }

  /** La copia bajada más recientemente (de cualquier sucursal): sin señal no se sabe la sucursal del día. */
  async ultimaCopiaPrecios(): Promise<CatalogoOffline | undefined> {
    const todas = await this.catalogos.where('tipo').equals('verificador-precios').toArray();
    return todas.sort((a, b) => String(b.ultima_sincronizacion).localeCompare(String(a.ultima_sincronizacion)))[0];
  }

  // --- `[VTK.24]` Copia de «Mi ruta» (una por vendedor) ---
  // La llave lleva el `userId`: en un teléfono compartido cada quien lee SÓLO la suya. Misma tabla que la
  // copia de precios (`catalogos`, llave `id`): un valor nuevo de `tipo` no cambia el esquema de Dexie.

  private static copiaMiRutaId(userId: string): string {
    return `mi-ruta:${userId}`;
  }

  /** Guarda (reemplaza) la copia de «Mi ruta» de esa persona. `ultima_sincronizacion` = cuándo se leyó. */
  async guardarCopiaMiRuta(userId: string, datos: unknown): Promise<void> {
    const ahora = new Date().toISOString();
    await this.catalogos.put({
      id: OfflineDatabaseService.copiaMiRutaId(userId),
      tipo: 'mi-ruta',
      datos,
      version: ahora,
      ultima_sincronizacion: ahora,
    });
  }

  /** La copia de «Mi ruta» de esa persona, o `undefined` si nunca se guardó. */
  async getCopiaMiRuta(userId: string): Promise<CatalogoOffline | undefined> {
    return await this.catalogos.get(OfflineDatabaseService.copiaMiRutaId(userId));
  }

  // --- Sync Logs ---
  async addSyncLog(log: Omit<SyncLog, 'id'>): Promise<void> {
    await this.syncLogs.add({
      ...log,
      id: crypto.randomUUID()
    });
  }

  async getSyncLogs(limit: number = 50): Promise<SyncLog[]> {
    return await this.syncLogs
      .orderBy('fecha')
      .reverse()
      .limit(limit)
      .toArray();
  }

  async limpiarLogsAntiguos(diasAntiguedad: number = 30): Promise<number> {
    const fechaLimite = new Date();
    fechaLimite.setDate(fechaLimite.getDate() - diasAntiguedad);
    
    return await this.syncLogs
      .where('fecha').below(fechaLimite.toISOString())
      .delete();
  }

  // --- Utilidades ---
  /**
   * Estadísticas para la UI (`[VTK.23]` sólo de `userId`: en un teléfono compartido no se
   * cuentan las de otra persona; sin sesión, todo en cero):
   *   - `visitasPendientes` = ACTIVAS (intentos < MAX_RETRY_ATTEMPTS=5). Estas
   *     sí se reintentan en cada ciclo de sync.
   *   - `visitasMuertas` = visitas que llegaron al cap de reintentos y NO se
   *     sincronizan más. Antes se mezclaban en `pendientes` → la UI decía
   *     "5 visitas pendientes" eternamente sin que el usuario supiera que
   *     ninguna era recuperable. Ahora separadas para acción manual.
   */
  async getEstadisticasOffline(userId: string | null | undefined): Promise<{
    visitasPendientes: number;
    visitasMuertas: number;
    pedidosPendientes: number;
    pedidosMuertos: number;
    tiendasOffline: number;
    catalogosActualizados: number;
    ultimoSync: string | null;
  }> {
    const MAX_RETRIES = 5;
    const [todas, tiendas, catalogos, pedidos] = await Promise.all([
      this.getVisitasPendientes().then((f) => delUsuario(f, userId)),
      this.getTiendas(),
      this.getCatalogos(),
      this.pedidosPendientes.toArray().then((f) => delUsuario(f, userId)),
    ]);

    const activas = todas.filter((v) => (v.intentos_fallidos || 0) < MAX_RETRIES).length;
    const muertas = todas.length - activas;

    // Fix #3 integridad: los pedidos confirmados offline sin sincronizar también
    // cuentan para el badge. Un pedido "muerto" (5 fallos) es dinero real que
    // necesita acción manual y antes quedaba invisible.
    const pedidosSinSync = pedidos.filter((p) => !p.sincronizado && p.status === 'ready');
    const pedidosPendientes = pedidosSinSync.filter((p) => (p.intentos_fallidos || 0) < MAX_RETRIES).length;
    const pedidosMuertos = pedidosSinSync.length - pedidosPendientes;

    const ultimoSync = await this.syncLogs
      .orderBy('fecha')
      .reverse()
      .first();

    return {
      visitasPendientes: activas,
      visitasMuertas: muertas,
      pedidosPendientes,
      pedidosMuertos,
      tiendasOffline: tiendas.length,
      catalogosActualizados: catalogos.length,
      ultimoSync: ultimoSync?.fecha || null,
    };
  }

  /** Visitas pendientes que llegaron al cap de reintentos (necesitan acción manual). */
  async getVisitasMuertas(maxRetries = 5): Promise<VisitaPendiente[]> {
    const todas = await this.visitas.toArray();
    return todas.filter(
      (v) => v.sincronizado === false && (v.intentos_fallidos || 0) >= maxRetries,
    );
  }

  /** Resetea el contador de intentos de una visita muerta → vuelve a la cola activa. */
  async reintentarVisitaMuerta(visitaId: string): Promise<void> {
    await this.visitas.update(visitaId, {
      intentos_fallidos: 0,
    });
    console.log(`[OfflineDB] Visita ${visitaId} reseteada para nuevo intento`);
  }

  async limpiarDatosAntiguos(): Promise<void> {
    await Promise.all([
      this.limpiarVisitasSincronizadas(7),
      this.limpiarLogsAntiguos(30),
      this.limpiarPhotosHuerfanas(),
    ]);
    console.log('[OfflineDB] Limpieza de datos antiguos completada');
  }

  // --- Photos (Blob storage) ---

  /**
   * Guarda una foto como Blob asociada a una visita. Devuelve el photoId
   * que la exhibición debe almacenar como `_photoBlobId` para luego
   * recuperar el Blob al sincronizar.
   *
   * @param visitaId ID de la visita dueña (para limpieza en cascada).
   * @param input Puede ser un Blob directo o un data URL base64.
   */
  async savePhoto(visitaId: string, input: Blob | string, mime = 'image/jpeg'): Promise<string> {
    const id = crypto.randomUUID();
    let blob: Blob;
    if (input instanceof Blob) {
      blob = input;
    } else {
      // base64 / data URL — decodificar a binario para evitar overhead.
      const cleaned = (input as string).replace(/^data:image\/\w+;base64,/, '');
      const byteString = atob(cleaned);
      const bytes = new Uint8Array(byteString.length);
      for (let i = 0; i < byteString.length; i++) bytes[i] = byteString.charCodeAt(i);
      blob = new Blob([bytes], { type: mime });
    }
    await this.photos.add({
      id,
      visitaId,
      blob,
      mime: blob.type || mime,
      createdAt: new Date().toISOString(),
    });
    return id;
  }

  async getPhoto(photoId: string): Promise<PhotoBlob | undefined> {
    return this.photos.get(photoId);
  }

  async getPhotosByVisita(visitaId: string): Promise<PhotoBlob[]> {
    return this.photos.where('visitaId').equals(visitaId).toArray();
  }

  /** Borra todas las fotos asociadas a una visita (post-sync exitoso). */
  async deletePhotosByVisita(visitaId: string): Promise<number> {
    return this.photos.where('visitaId').equals(visitaId).delete();
  }

  // --- Tiendas Pendientes (offline create queue) ---

  /**
   * Crea una tienda local con ID temporal y la encola para sync.
   * También la agrega a la tabla `tiendas` para que detectarTiendaCercana
   * (Haversine) la encuentre inmediatamente, sin esperar al POST.
   */
  async guardarTiendaPendiente(nombre: string, latitud: number, longitud: number): Promise<string> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    await this.transaction('rw', this.tiendasPendientes, this.tiendas, async () => {
      await this.tiendasPendientes.add({
        id,
        nombre,
        latitud,
        longitud,
        sincronizado: false,
        intentos_fallidos: 0,
        ultimo_intento: now,
      });
      // También insertar en tabla `tiendas` para que detectarTiendaCercana
      // la encuentre durante la captura actual y futuras antes del sync.
      await this.tiendas.put({
        id,
        nombre,
        lat: latitud,
        lng: longitud,
        ultima_sincronizacion: now,
      });
    });

    console.log(`[OfflineDB] Tienda pendiente creada localmente: ${id} - "${nombre}"`);
    return id;
  }

  async getTiendasPendientes(): Promise<TiendaPendiente[]> {
    const todas = await this.tiendasPendientes.toArray();
    return todas.filter((t) => !t.sincronizado);
  }

  /**
   * Marca tienda pendiente como sincronizada y guarda el `serverId`
   * recibido. Atómica con el remap de la fila en `tiendas` (cambia su id
   * local por el del server) — pero como Dexie no permite cambiar PK,
   * insertamos la fila con server id y eliminamos la antigua.
   */
  async marcarTiendaSincronizada(localId: string, serverId: string): Promise<void> {
    await this.transaction('rw', this.tiendasPendientes, this.tiendas, async () => {
      const pending = await this.tiendasPendientes.get(localId);
      if (!pending) return;
      await this.tiendasPendientes.update(localId, {
        sincronizado: true,
        serverId,
        ultimo_intento: new Date().toISOString(),
      });

      // Reemplazar en la tabla `tiendas`: insertar fila con serverId, borrar antigua.
      const localRow = await this.tiendas.get(localId);
      if (localRow) {
        await this.tiendas.put({
          ...localRow,
          id: serverId,
          ultima_sincronizacion: new Date().toISOString(),
        });
        await this.tiendas.delete(localId);
      }
    });
    console.log(`[OfflineDB] Tienda pendiente ${localId} sincronizada → server ${serverId}`);
  }

  async incrementarIntentoTiendaFallido(localId: string, error: string): Promise<void> {
    const tienda = await this.tiendasPendientes.get(localId);
    if (!tienda) return;
    await this.tiendasPendientes.update(localId, {
      intentos_fallidos: tienda.intentos_fallidos + 1,
      ultimo_intento: new Date().toISOString(),
    });
    await this.addSyncLog({
      tipo: 'visita',
      entidad_id: localId,
      estado: 'error',
      mensaje: `tienda pending: ${error}`,
      fecha: new Date().toISOString(),
    });
  }

  // --- Take-order offline: caché de contexto (abrir sin red) ---

  /**
   * Cachea el contexto de take-order de un cliente: el catálogo se guarda por
   * price-list (compartido/dedup) y el cliente apunta a esa lista + sus
   * habituales. Idempotente (put). Se llama al cargar el cliente ONLINE.
   */
  async cacheVendorContext(
    customerId: string,
    ctx: { customer: any; priceListId: string; warehouseId: string; prices: any[]; frequent: any[] },
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.transaction('rw', this.vendorCatalogCache, this.vendorCustomerCache, async () => {
      await this.vendorCatalogCache.put({
        id: ctx.priceListId,
        warehouseId: ctx.warehouseId,
        prices: ctx.prices,
        cachedAt: now,
      });
      await this.vendorCustomerCache.put({
        id: customerId,
        customer: ctx.customer,
        priceListId: ctx.priceListId,
        frequent: ctx.frequent,
        cachedAt: now,
      });
    });
  }

  /**
   * `[VTK.11]` El catálogo guardado de una lista, para ABRIR con red sin esperar la descarga
   * (se muestra y se refresca detrás). Undefined si nunca se guardó.
   */
  getVendorCatalog(priceListId: string): Promise<VendorCatalogCache | undefined> {
    return this.vendorCatalogCache.get(priceListId);
  }

  /**
   * `[VTK.11]` Guarda SÓLO el contexto del cliente (lista + habituales), sin reescribir el
   * catálogo: cuando se abrió con la copia guardada, volver a escribir ~10 MB idénticos en cada
   * cliente sería trabajo de más en el celular.
   */
  async cacheVendorCustomer(
    customerId: string,
    ctx: Pick<VendorCustomerCache, 'customer' | 'priceListId' | 'frequent'>,
  ): Promise<void> {
    await this.vendorCustomerCache.put({
      id: customerId,
      customer: ctx.customer,
      priceListId: ctx.priceListId,
      frequent: ctx.frequent,
      cachedAt: new Date().toISOString(),
    });
  }

  /** Lee el contexto cacheado para abrir el take-order sin red. Null si falta. */
  async getVendorContext(customerId: string): Promise<{
    customer: any;
    warehouseId: string;
    prices: any[];
    frequent: any[];
  } | null> {
    const cust = await this.vendorCustomerCache.get(customerId);
    if (!cust) return null;
    const cat = await this.vendorCatalogCache.get(cust.priceListId);
    if (!cat) return null;
    return {
      customer: cust.customer,
      warehouseId: cat.warehouseId,
      prices: cat.prices || [],
      frequent: cust.frequent || [],
    };
  }

  // --- Take-order offline: pedidos pendientes (armar/confirmar sin red) ---

  /** Draft local "building" abierto de este vendedor para este cliente (o undefined). */
  async getOpenPedido(userId: string, customerId: string): Promise<PedidoPendiente | undefined> {
    const todos = await this.pedidosPendientes.toArray();
    return todos.find(
      (p) => !p.sincronizado && p.status === 'building' && p.userId === userId && p.customerId === customerId,
    );
  }

  async getPedidoById(id: string): Promise<PedidoPendiente | undefined> {
    return this.pedidosPendientes.get(id);
  }

  /** Crea o reemplaza un pedido pendiente (put). */
  async savePedido(p: PedidoPendiente): Promise<void> {
    await this.pedidosPendientes.put(p);
  }

  /** Reemplaza las líneas de un draft local. */
  async updatePedidoLines(id: string, lines: OfflinePedidoLine[]): Promise<void> {
    await this.pedidosPendientes.update(id, { lines });
  }

  /** Marca el draft local como confirmado (entra a la cola de sync). */
  async setPedidoReady(id: string, requestedDeliveryDate: string, notes?: string): Promise<void> {
    // [VTK.32] Las indicaciones se guardan con el pedido (vacío = sin indicaciones, como con señal).
    await this.pedidosPendientes.update(id, { status: 'ready', requestedDeliveryDate, notes: notes?.trim() || undefined });
  }

  /** Borra un draft local (cancelado por el vendedor). */
  async deletePedido(id: string): Promise<void> {
    await this.pedidosPendientes.delete(id);
  }

  /** Pedidos confirmados offline (ready) pendientes de sync, dentro del cap de reintentos. */
  async getPedidosListos(): Promise<PedidoPendiente[]> {
    const todos = await this.pedidosPendientes.toArray();
    return todos.filter((p) => !p.sincronizado && p.status === 'ready');
  }

  /** Cuenta pedidos sin sincronizar (building + ready) de un vendedor — para el badge. */
  async contarPedidosPendientes(userId: string): Promise<number> {
    const todos = await this.pedidosPendientes.toArray();
    return todos.filter((p) => !p.sincronizado && p.userId === userId && p.status === 'ready').length;
  }

  /** Guarda el order.id real tras crear el draft en server (idempotencia del replay). */
  async setPedidoServerOrderId(id: string, serverOrderId: string): Promise<void> {
    await this.pedidosPendientes.update(id, { serverOrderId });
  }

  async marcarPedidoSincronizado(id: string, serverOrderId: string, serverCode?: string): Promise<void> {
    await this.pedidosPendientes.update(id, {
      sincronizado: true,
      serverOrderId,
      serverCode,
      ultimo_intento: new Date().toISOString(),
    });
  }

  async incrementarIntentoPedido(id: string, error: string): Promise<void> {
    const p = await this.pedidosPendientes.get(id);
    if (!p) return;
    await this.pedidosPendientes.update(id, {
      intentos_fallidos: (p.intentos_fallidos || 0) + 1,
      ultimo_intento: new Date().toISOString(),
    });
    await this.addSyncLog({
      tipo: 'visita',
      entidad_id: id,
      estado: 'error',
      mensaje: `pedido offline: ${error}`,
      fecha: new Date().toISOString(),
    });
  }

  /** Resetea los intentos de un pedido "muerto" → vuelve a la cola activa de sync. */
  async reintentarPedidoMuerto(id: string): Promise<void> {
    await this.pedidosPendientes.update(id, { intentos_fallidos: 0 });
  }

  /**
   * Revive TODOS los ítems muertos (visitas + pedidos que llegaron al cap de
   * reintentos) → vuelven a la cola activa. Para el botón "Reintentar" del banner:
   * lo que estaba invisible (5 fallos, dinero/visita real) vuelve a intentarse.
   * Devuelve cuántos revivió.
   */
  async revivirTodosMuertos(maxRetries: number, userId: string | null | undefined): Promise<number> {
    const [visitas, pedidos] = await Promise.all([
      this.visitas.toArray().then((f) => delUsuario(f, userId)),
      this.pedidosPendientes.toArray().then((f) => delUsuario(f, userId)),
    ]);
    const visitasMuertas = visitas.filter(
      (v) => v.sincronizado === false && (v.intentos_fallidos || 0) >= maxRetries,
    );
    const pedidosMuertos = pedidos.filter(
      (p) => !p.sincronizado && p.status === 'ready' && (p.intentos_fallidos || 0) >= maxRetries,
    );
    await Promise.all([
      ...visitasMuertas.map((v) => this.visitas.update(v.id, { intentos_fallidos: 0 })),
      ...pedidosMuertos.map((p) => this.pedidosPendientes.update(p.id, { intentos_fallidos: 0 })),
    ]);
    return visitasMuertas.length + pedidosMuertos.length;
  }

  /**
   * Limpieza de fotos cuyas visitas ya no existen (defensa contra leaks
   * por crashes mid-flow). Se corre como parte de limpiarDatosAntiguos.
   */
  async limpiarPhotosHuerfanas(): Promise<number> {
    const todasFotos = await this.photos.toArray();
    const visitaIdsPresentes = new Set((await this.visitas.toArray()).map(v => v.id));
    const huerfanas = todasFotos.filter(p => !visitaIdsPresentes.has(p.visitaId));
    if (huerfanas.length === 0) return 0;
    await this.photos.bulkDelete(huerfanas.map(p => p.id));
    console.log(`[OfflineDB] Eliminadas ${huerfanas.length} fotos huérfanas`);
    return huerfanas.length;
  }
}
