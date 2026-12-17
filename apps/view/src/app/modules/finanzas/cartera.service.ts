import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type { Freshness, CerrarRestosBody, ResultadoAjusteAbono } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** CXC (ADR-048) — cliente de Cartera de clientes / Partidas vivas (CxC). */

export interface AgingBucket { por_vencer: number; d0_30: number; d31_60: number; d61_90: number; d90_plus: number }

/**
 * ⭐ `[CXC.25]` **A quién le estás cobrando.** De los $57,780,190.86 que la pantalla publica,
 * **$26,583,657.82 (46.0%) son ocho cuentas que no son clientes** — `30-73 TLMKT Morelia
 * Abastos`, `10-00 P.V. Padre Hidalgo Piso`… Plaza contra plaza. Eso no se cobra por teléfono, y
 * contabilidad no lo reconoce como cartera: su balanza dice $9.1M.
 */
export type CuentaKind = 'cliente_final' | 'interno' | 'ruta';
/** Qué señal decidió: el código lo afirmó, el nombre lo rescató, o nadie dijo nada. */
export type CuentaKindSource = 'codigo' | 'nombre' | 'ninguno';
export interface CuentaOpt { code: CuentaKind; label: string }
export type PorTipoCuenta = Record<CuentaKind, { saldo: number; vencido: number; clientes: number }>;

export interface CarteraCliente {
  sucursal: string; cliente_code: string; cliente_nombre: string; rfc: string | null; vendedor: string | null;
  cuenta_kind: CuentaKind; cuenta_kind_source: CuentaKindSource;
  /** `[CXC.20]` Nombre del vendedor resuelto por (sucursal, código) contra `kduv`. */
  vendedor_nombre: string | null;
  grupo: string | null; zona: string | null; telefono: string | null;
  limite_credito: number | null; dias_credito: number | null; uso_linea: number | null; sobre_linea: boolean;
  saldo: number; vencido: number; n_partidas: number; n_saldadas: number; aging: AgingBucket;
  /** Parte del saldo que ningún documento explica (kdm5 aplicó más de lo que kdue justifica). */
  sin_documento: number;
  /** Saldo a favor del cliente (pagó de más / anticipo sin aplicar). */
  saldo_a_favor: number;
  /** Días promedio que tarda en pagar, medido sobre sus facturas ya saldadas. */
  dias_pago_prom: number | null; n_pagos: number;
  /**
   * `[CXC.43]` El último contacto de cobranza en 30 días (`null` = ninguno). Opcional mientras
   * convive con una API anterior; si `CarteraResp.contactos_medidos` es false, no se afirma nada.
   */
  ultimo_contacto?: UltimoContacto | null;
  /**
   * `[GP.R.1]` Cuánto de lo vivo es resto de centavos de facturas ya cobradas, y si TODO lo vencido es
   * eso. Aditivo: `vencido` y `saldo` no cambian. Opcionales mientras convive con una API anterior.
   */
  resto_redondeo?: number; n_restos?: number; solo_resto_vencido?: boolean;
}
/** `[CXC.43]` Por dónde se contactó a la cuenta: lo registra el acto en la ficha. */
export type CanalContacto = 'telefono' | 'whatsapp' | 'estado_cuenta_pdf';
/** `correo` lo deja sólo el recordatorio automático (`[CAU.5]`), no un acto en la ficha. */
export interface UltimoContacto { at: string; canal: CanalContacto | 'correo'; por: string | null }
/**
 * ⭐ `[CXC.20]` Opciones de filtro **derivadas del servidor**. La pantalla ya NO trae su propia
 * lista de sucursales: la que tenía se quedó en `01`..`06` y dejaba fuera de todo filtro la `00`
 * ($44.4M), la `07` y la `08` — el 78.5% de la cartera, sólo alcanzable eligiendo «Todas».
 */
export interface SucursalOpt {
  code: string;
  /** `código · nombre`, con el nombre de `commercial.warehouses`. */
  label: string;
  /**
   * `[CXC.26]` El nombre SOLO, para cuando hay que mostrar «La Piedad» y no «01 · La Piedad».
   * Partir el `label` por el «·» sería resolver un nombre parseando una etiqueta de presentación.
   * `null` = el código no está en el catálogo de almacenes.
   */
  nombre: string | null;
  /** El código existe en la cartera pero no en el catálogo de almacenes: se muestra pelado. */
  sin_catalogo: boolean;
}
export interface VendedorOpt { code: string; sucursal: string; label: string }
export interface CarteraFiltros { sucursales: SucursalOpt[]; grupos: string[]; zonas: string[]; vendedores: VendedorOpt[]; cuentas: CuentaOpt[] }

/** Lo que el desglose por documento no alcanza a explicar. Ver `CarteraResumen.sin_documento`. */
export interface SinDocumento { monto: number; clientes: number }

export interface CarteraResumen {
  hoy: string; saldo_total: number; vencido_total: number; pct_vencido: number; dso: number | null; ventas_periodo: number; n_clientes: number;
  /** `[CXC.53]` El periodo al que siguen la venta, el DSO y el pago; lo demás es foto de hoy. */
  periodo: { desde: string; hasta: string; dias: number };
  pago: { n: number; promedio: number; mediana: number; tarde_30d: number } | null;
  concentracion: { top10_pct: number; top10: { cliente_code: string; saldo: number }[] };
  proyeccion: { vencido: number; d0_7: number; d8_15: number; d16_30: number; d30_plus: number; sin_fecha: number };
  por_vendedor: { sucursal: string; vendedor: string; vendedor_nombre: string | null; saldo: number; vencido: number; n_clientes: number }[];
  por_zona: { zona: string; saldo: number; vencido: number }[];
  /** Los dos rollups reparten por DOCUMENTO: suman `saldo_total − sin_documento`, no `saldo_total`. */
  base_rollups: 'documento';
  sin_documento: SinDocumento;
}
/** `[CXC.52]` La venta por vendedor de un periodo (`GET /finance/receivables/venta-vendedor`). */
export interface VentaVendedorResp {
  date_from: string; date_to: string; hoy: string;
  /** Sólo las claves que vendieron: la que no está, no vendió con esa clave en el periodo (no es cero). */
  filas: { sucursal: string; vendedor: string; venta: number }[];
  total: number;
}
export interface CarteraTendencia { fecha: string; saldo_total: number; vencido_total: number; n_clientes: number; pct_vencido: number }
export interface CarteraResp {
  hoy: string;
  /** Edad real del dato (carriles del ODS), no la hora en que respondió el servidor. ADR-056. */
  freshness: Freshness;
  kpi: {
    total_saldo: number; total_vencido: number; n_clientes: number; n_partidas: number;
    n_sobre_linea: number; total_a_favor: number; n_a_favor: number; aging: AgingBucket;
    sin_documento: SinDocumento;
    /** `[CXC.25]` El total partido por a quién le cobrás. Suma EXACTO `total_saldo`. */
    por_tipo: PorTipoCuenta;
    /**
     * `[CXC.41]` El mismo reparto SIN el filtro de tipo de cuenta: con «Cliente» elegido sigue
     * diciendo cuánto hay en cuentas internas y rutas. Opcional mientras convive con una API
     * anterior al cambio.
     */
    por_tipo_universo?: PorTipoCuenta;
  };
  clientes: CarteraCliente[]; total_clientes: number;
  /** `[CXC.43]` false si el registro de contactos todavía no existe en la base (migración pendiente). */
  contactos_medidos?: boolean;
  /** `[CXC.20]` Viajan en la MISMA respuesta: una sola pasada, imposible que se contradigan. */
  resumen: CarteraResumen;
  filtros: CarteraFiltros;
}

/* ── `[CXC.26]` Cartera por DÍA — la agenda de cobranza ──────────────────────────────────── */

export interface PorDiaQuery {
  sucursal?: string; vendedor?: string; grupo?: string; zona?: string; cuenta?: string; search?: string;
}

/**
 * Tres estados, no un booleano `vencido`. «Vence hoy» no es ni una cosa ni la otra, y es
 * justamente el día que la cobranza tiene que mirar primero.
 */
export type DiaEstado = 'vencido' | 'hoy' | 'futuro';

export interface DiaCartera {
  fecha: string;
  /** ⭐ Lo emite el SERVIDOR. La pantalla NO vuelve a restar fechas: un `new Date()` local le
   *  cambiaría el día al equipo que esté en otra zona horaria. */
  estado: DiaEstado;
  /** Negativo = venció hace N días · 0 = hoy · positivo = vence en N días. */
  dias_offset: number;
  monto: number; docs: number; clientes: number;
}

/**
 * ⭐ Una FACTURA viva. El renglón del cliente se deriva sumando éstas, nunca al revés: «qué
 * facturas tiene vencidas» es la pregunta del que sale a cobrar, y un agregado no se desarma.
 *
 * Lleva sólo lo PROPIO de la factura; quién la debe está en `DiaClienteRef`, unido por `k`.
 */
export interface DiaDocumento {
  /** El vencimiento — el eje de la pantalla. */
  fecha: string;
  /** Negativo = venció hace N días · 0 = hoy · positivo = vence en N. Lo emite el SERVIDOR. */
  dias_offset: number;
  estado: DiaEstado;
  /** `sucursal|cliente_code`. La arma el servidor: si cada lado la construyera, el join
   *  fallaría en silencio el día que una cambie de forma. */
  k: string;
  folio_digital: string; doc_label: string;
  /** Fecha de emisión, para leer «se facturó el X y vencía el Y». */
  fecha_doc: string | null;
  importe: number;
  /** Lo que queda por cobrar de ESTA factura. Es lo que suma la agenda. */
  saldo: number;
}

/**
 * El cliente, UNA vez. Con los nombres repetidos en cada una de las 6,913 facturas la respuesta
 * pesaba 205 KB gzipeados; así son 131 KB — y el nombre vive en un solo lugar.
 */
export interface DiaClienteRef {
  k: string;
  sucursal: string;
  /** El NOMBRE de la plaza, no su número. `null` = el código no está en el catálogo de almacenes
   *  y la pantalla muestra el número: ocultarlo escondería dinero. */
  sucursal_nombre: string | null;
  cliente_code: string; cliente_nombre: string;
  telefono: string | null;
  /** Código de Kepler + nombre contra `kduk`. `zona: null` = el cliente no tiene zona asignada. */
  zona: string | null; zona_nombre: string | null;
  vendedor: string | null; vendedor_nombre: string | null;
  cuenta_kind: CuentaKind; dias_credito: number | null;
}

export interface ZonaCatalogo { code: string; nombre: string; ambigua: boolean }

/** Lo que la pantalla arma en memoria: un cliente con SUS facturas de un día. */
export interface ClienteDelDia {
  ref: DiaClienteRef;
  docs: DiaDocumento[];
  /** Suma de `docs` — o sea, la suma de sus propias facturas. No puede discrepar del desglose. */
  monto: number;
  /** Lo que el mismo cliente debe en OTROS días, para no llamarlo dos veces. */
  otros_dias_monto: number;
  otros_dias_docs: number;
}

/**
 * ⭐ Lo que el calendario NO puede mostrar, con su monto. El eje es `vencimiento`, que sólo
 * existe a nivel documento; el saldo canónico es el de `kdue` por cliente. La resta no tiene
 * fecha y **se declara, no se reparte a dedo** (ADR-056).
 */
export interface PorDiaCobertura {
  canonico: number; repartible: number; sin_documento: number; sin_vencimiento: number; clientes: number;
}

/**
 * ⚠️ **Viene la agenda COMPLETA, sin ventana.** Medido en prod: 292 días, 6,913 facturas y 1,307
 * clientes = 1,448 KB crudos = **131 KB gzipeados**, y pedir todo cuesta lo mismo que pedir un mes
 * (2.5 s, que es la pirámide de CTEs). Una ventana sólo habría comprado un botón de «ampliá para
 * ver el resto» sobre la mitad del dinero. Todos los drills son locales.
 */
export interface PorDiaResp {
  hoy: string;
  freshness: Freshness;
  dias: DiaCartera[];
  /** Las facturas, no un agregado. */
  documentos: DiaDocumento[];
  /** Los clientes, una vez cada uno; las facturas los referencian por `k`. */
  clientes: DiaClienteRef[];
  totales: {
    vencido: number; hoy: number; futuro: number;
    dias_vencidos: number; dias_futuros: number;
  };
  cobertura: PorDiaCobertura;
  filtros: CarteraFiltros;
  catalogos: { zonas: ZonaCatalogo[] };
}

export interface Aplicacion { tipo: string; label: string; folio: string; fecha: string | null; monto: number }
export interface Partida {
  doc_tipo: string; doc_label: string; doc_code: string; folio: string; folio_digital: string;
  fecha: string | null; vencimiento: string | null; importe: number; saldo_documento: number;
  /** Lo que dicen las aplicaciones de kdm5; difiere de `saldo_documento` si hubo abono sin ubicar. */
  saldo_kdm5: number;
  dias_vencido: number | null; vencida: boolean; estatus: string | null;
  /** Saldada = ya cobrada por completo; `pagada_el` = fecha de la última aplicación. */
  saldada: boolean; pagada_el: string | null; dias_pago: number | null;
  aplicaciones: Aplicacion[];
}
/** `[CC.20]` Una ficha que el cliente subió desde su enlace, vista desde Cartera. */
export interface DepositoReportado {
  id: string; status: 'recibido' | 'validado' | 'rechazado'; folio: string | null; motivo_rechazo: string | null;
  monto: number | null; fecha: string | null; banco: string | null; reportado: string;
}

export interface CarteraDetalle {
  hoy: string;
  freshness: Freshness;
  cliente: { sucursal: string; cliente_code: string; cliente_nombre: string; rfc: string | null; vendedor: string | null; vendedor_nombre: string | null; grupo: string | null; zona: string | null; telefono: string | null; limite_credito: number | null; dias_credito: number | null };
  saldo: number; vencido: number;
  saldo_a_favor: number; sin_documento: number; dias_pago_prom: number | null; n_pagos: number;
  partidas: Partida[]; pagadas: number; importe_pagado: number;
  abonos: { doc_label: string; folio: string; fecha: string | null; importe: number }[];
  cobranza: { n: number; monto: number; ultimo: string | null; con_ficha: number; validados: number } | null;
  compromisos: Compromiso[];
  /**
   * `[CC.20]` Las fichas de depósito que el CLIENTE subió desde su enlace. `null` = no se puede saber (sin la
   * migración de CC.20), que no es lo mismo que «ninguna».
   */
  depositos_reportados?: DepositoReportado[] | null;
}
/** `[CXC.48]` Los teléfonos de una cuenta: el del cliente en cada sucursal de Kepler y el del vendedor (en la Suite). */
export interface TelefonosCuenta {
  cliente_code: string;
  sucursales: { sucursal: string; telefono: string | null }[];
  escritura: { posible: boolean; motivo: string | null };
  vendedor: { sucursal: string; code: string; nombre: string | null; telefono: string | null } | null;
  ultimo_cambio: { telefono_nuevo: string; estado: string; created_by: string | null; created_at: string } | null;
}
export interface CambioTelefonoCliente {
  estado: 'escrito' | 'parcial' | 'rechazado';
  /** `omitida` = no se intentó (el concentrador, sin conexión): no es una falla. */
  servidores: { servidor: string; estado: 'escrita' | 'ya_estaba' | 'no_esta' | 'rechazada' | 'omitida'; anterior: string | null; motivo: string | null }[];
}
export interface Compromiso { id: string; monto_prometido: number; fecha_promesa: string; estado: string; nota: string | null; created_by: string | null; created_at: string }

export interface CarteraQuery {
  sucursal?: string; cliente?: string; vendedor?: string; grupo?: string; zona?: string; cuenta?: string; from?: string; to?: string;
  incluir_saldados?: string; search?: string; sort?: 'saldo' | 'vencido'; limit?: number;
  /** `[CXC.53]` El periodo del Resumen (venta, DSO, pago); sin ellos, el servidor usa 90 días. */
  period_from?: string; period_to?: string;
}

/** `[CXC.SKU.1]` Un renglón de documento que tocó el producto buscado. */
export interface RenglonProducto {
  folio_digital: string; sucursal: string; folio: string; doc_prefix: string;
  linea: number; sku: string; descripcion: string | null; unidad: string | null;
  cantidad: number; importe: number;
  /** `cargo` = factura · `abono` = nota de crédito o devolución. */
  naturaleza: 'cargo' | 'abono';
  fecha: string | null;
}

export interface BusquedaProducto {
  texto: string;
  skus: string[];
  renglones: RenglonProducto[];
  /** Se cortó en el límite: hay más, no es que no haya. */
  truncado: boolean;
  /** Lo que la búsqueda NO cubre. La pantalla DEBE decirlo. */
  excluye: { doctypes: string[]; motivo: string };
}

@Injectable({ providedIn: 'root' })
export class CarteraService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/receivables`;

  cartera(q: CarteraQuery = {}): Observable<CarteraResp> {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v != null && v !== '') p.set(k, String(v));
    const qs = p.toString();
    return this.http.get<CarteraResp>(`${this.base}${qs ? '?' + qs : ''}`);
  }
  filtros(): Observable<CarteraFiltros> {
    return this.http.get<CarteraFiltros>(`${this.base}/filtros`);
  }
  resumen(q: { sucursal?: string; grupo?: string; zona?: string; vendedor?: string; search?: string } = {}): Observable<CarteraResumen> {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v) p.set(k, String(v));
    const qs = p.toString();
    return this.http.get<CarteraResumen>(`${this.base}/resumen${qs ? '?' + qs : ''}`);
  }
  /**
   * `[CXC.26]` La cartera con el DÍA como eje. Una sola llamada trae la agenda completa: los
   * días con su monto **y** los clientes de cada día dentro de la ventana, así que abrir un día
   * no dispara otro request.
   */
  porDia(q: PorDiaQuery = {}): Observable<PorDiaResp> {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v != null && v !== '') p.set(k, String(v));
    const qs = p.toString();
    return this.http.get<PorDiaResp>(`${this.base}/por-dia${qs ? '?' + qs : ''}`);
  }
  tendencia(q: { sucursal?: string; dias?: number } = {}): Observable<CarteraTendencia[]> {
    const p = new URLSearchParams();
    if (q.sucursal) p.set('sucursal', q.sucursal);
    if (q.dias) p.set('dias', String(q.dias));
    const qs = p.toString();
    return this.http.get<CarteraTendencia[]>(`${this.base}/tendencia${qs ? '?' + qs : ''}`);
  }
  /** `[CXC.52]` Lo facturado en Kepler por (sucursal, vendedor) en el periodo; sin fechas, los últimos 30 días. */
  ventaVendedor(q: { date_from?: string; date_to?: string } = {}): Observable<VentaVendedorResp> {
    const p = new URLSearchParams();
    if (q.date_from) p.set('date_from', q.date_from);
    if (q.date_to) p.set('date_to', q.date_to);
    const qs = p.toString();
    return this.http.get<VentaVendedorResp>(`${this.base}/venta-vendedor${qs ? '?' + qs : ''}`);
  }
  detalle(sucursal: string, cliente: string): Observable<CarteraDetalle> {
    return this.http.get<CarteraDetalle>(`${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(cliente)}`);
  }
  /** `[CXC.40]` El estado de cuenta en PDF. Blob y no URL: el endpoint pide JWT. */
  /** `[CXC.47]` `dateFrom`: desde cuándo salen las pagadas (AAAA-MM-DD o «todo»); sin él, el servidor pone 3 meses. */
  estadoCuentaPdf(sucursal: string, cliente: string, dateFrom?: string): Observable<Blob> {
    const params = dateFrom ? { date_from: dateFrom } : undefined;
    return this.http.get(`${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(cliente)}/estado-de-cuenta.pdf`, { responseType: 'blob', params });
  }
  createPromise(sucursal: string, cliente: string, body: { monto: number; fecha: string; nota?: string }): Observable<{ id: string; estado: string }> {
    return this.http.post<{ id: string; estado: string }>(`${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(cliente)}/promise`, body);
  }
  /**
   * `[CXC.SKU.1]` Documentos que tocaron un producto: facturas Y notas de crédito o
   * devoluciones. `excluye` viaja a propósito — la pantalla tiene que DECIR que los
   * tickets de mostrador quedan fuera, o un resultado vacío se lee como "no se vendió".
   */
  buscarProducto(q: string, limit = 200): Observable<BusquedaProducto> {
    const params = new HttpParams().set('q', q).set('limit', String(limit));
    return this.http.get<BusquedaProducto>(`${this.base}/producto`, { params });
  }

  resolvePromise(id: string, estado: 'cumplida' | 'incumplida' | 'cancelada'): Observable<{ id: string; estado: string }> {
    return this.http.post<{ id: string; estado: string }>(`${this.base}/promise/${encodeURIComponent(id)}/resolve`, { estado });
  }
  /** `[CXC.43]` Deja constancia del contacto (llamar, WhatsApp, PDF). */
  /** `[CC.20]` La URL del enlace personal de la cuenta para subir su ficha de depósito (no escribe nada). */
  // ── `[CXC.48]` Teléfonos de la cartera ──────────────────────────────────────────────────────────
  telefonos(sucursal: string, cliente: string, vendedor?: string | null): Observable<TelefonosCuenta> {
    const params = vendedor ? { vendedor } : undefined;
    return this.http.get<TelefonosCuenta>(`${environment.apiUrl}/finance/cartera-telefonos/${encodeURIComponent(sucursal)}/${encodeURIComponent(cliente)}`, { params });
  }
  cambiarTelefonoCliente(sucursal: string, cliente: string, telefono: string): Observable<CambioTelefonoCliente> {
    return this.http.post<CambioTelefonoCliente>(
      `${environment.apiUrl}/finance/cartera-telefonos/${encodeURIComponent(sucursal)}/${encodeURIComponent(cliente)}/telefono`, { telefono });
  }
  cambiarTelefonoVendedor(sucursal: string, vendedor: string, telefono: string): Observable<{ sucursal: string; code: string; telefono: string }> {
    return this.http.put<{ sucursal: string; code: string; telefono: string }>(
      `${environment.apiUrl}/finance/cartera-telefonos/vendedor/${encodeURIComponent(sucursal)}/${encodeURIComponent(vendedor)}/telefono`, { telefono });
  }
  enlaceDeposito(sucursal: string, cliente: string): Observable<{ url: string | null }> {
    return this.http.post<{ url: string | null }>(`${environment.apiUrl}/finance/collections/clientes/enlace`, { sucursal, cliente });
  }
  // ── `[GP.R.4]` Cerrar el resto de centavos de un cliente (Ajuste Abono `U-A-30` en Kepler) ──────
  /**
   * Si en esta sucursal se puede cerrar un resto desde la Suite. Se pregunta ANTES de ofrecer el acto: hoy el
   * interruptor está encendido en **una** sucursal, y un botón que va a fallar es el error como primer recurso.
   */
  ajusteHabilitado(sucursal: string): Observable<{ habilitado: boolean; motivo?: string }> {
    return this.http.get<{ habilitado: boolean; motivo?: string }>(
      `${environment.apiUrl}/finance/ajuste-abono/${encodeURIComponent(sucursal)}`);
  }

  /**
   * ⛔ **Escribe en Kepler.** Cierra de una vez los restos elegidos de UN cliente con un solo Ajuste Abono.
   * La respuesta trae `cfdi_insoluto`: lo que las facturas **siguen debiendo ante el SAT**, porque el ajuste no
   * timbra. `null` = no se pudo medir, que **no es cero**.
   */
  cerrarRestos(sucursal: string, body: CerrarRestosBody): Observable<ResultadoAjusteAbono> {
    return this.http.post<ResultadoAjusteAbono>(
      `${environment.apiUrl}/finance/ajuste-abono/${encodeURIComponent(sucursal)}`, body);
  }
  registrarContacto(sucursal: string, cliente: string, canal: CanalContacto): Observable<{ id: string; canal: CanalContacto; contacted_at: string }> {
    return this.http.post<{ id: string; canal: CanalContacto; contacted_at: string }>(
      `${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(cliente)}/contact`, { canal });
  }
}
