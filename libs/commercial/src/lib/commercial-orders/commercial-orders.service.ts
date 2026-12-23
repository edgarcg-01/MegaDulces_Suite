import {
  Injectable,
  Inject,
  Optional,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { TenantKnexService, applySmartSearch } from '@megadulces/platform-core';
import { BUSQUEDA_MODO, PRODUCTOS_DEL_PEDIDO_SQL, textoDeBusqueda } from '../presale-picking/buscar-pedidos';
import { TenantContextService, isPlatformAdminRole } from '@megadulces/platform-core';
import { vendorTodayRouteExistsSql } from '../shared/vendor-cartera.sql';
import { CommercialPricingService } from '../commercial-pricing/commercial-pricing.service';
import { CommercialInventoryService } from '../commercial-inventory/commercial-inventory.service';
import { AlertsService } from '../commercial-alerts/alerts.service';
import { CommercialPushService } from '../commercial-push/commercial-push.service';
import { OrderStockService } from './order-stock.service';
import { QuotePricingService, rungDeRotulo, type Ladder, type Rung } from '../commercial-quotes/quote-pricing.service';
import type { Knex } from 'knex';
import { SURTIDO_DE_RUTA } from '../presale-picking/presale-route.engine';
import { GEMELO_JOIN_SQL, revisionDeRenglones, llaveDestino, skusDeKepler, type DestinoRenglon } from '../commercial-inventory/stock-state';
import { lineasConExistencia } from './lineas-con-existencia';
import { completarRegistro, marcaDeVersion, marcarAlAgendar } from './order-stock-notices';
import type { LineStockReview, PresalePickRestore, StockState } from '@megadulces/contracts';
import { INVOICE_ISSUER_PORT, InvoiceIssuerPort, IssueInvoiceInput, IssueInvoiceResult } from '@megadulces/contracts';
import { AVISO_PANTALLA_VIEJA, MAX_CAMBIOS_PEDIDO, MOTIVOS_PEDIR_QUITAR, POLITICA_CORREGIR, etiquetaDeMotivo, motivoDeHistoria, textoDeMotivo, type OrderLineRemovalRequest, type OrderModifyChange } from '@megadulces/contracts';
import { bloqueoParaCorregir, bloqueoParaPedirQuitar, cambiosDeRenglones, type RenglonDeHistoria, type SurtidoDelPedido } from './justificantes.engine';
import { avisarSiHayTicketPosible, frenarSiYaSeCobro } from './pedido-cobrado';
import { FechaDeEntregaInvalida, fechaDeEntregaNueva, razonDeHistoria } from './reagendar.engine';
import { relojMx } from '../warehouse-orders/warehouse-orders.engine';
import type { PasoAVenta } from '@megadulces/contracts';
import { NoSePasaAVenta, VistaPreviaDeVenta, motivoParaNoPasar, renglonesParaPedido, type CotizacionParaVenta, type RenglonDeCotizacion } from './cotizacion-a-pedido.engine';

// ─────────── tipos ───────────

export type OrderStatus = 'draft' | 'pending_approval' | 'confirmed' | 'fulfilled' | 'cancelled';

export type DeliveryType = 'route' | 'long_trip' | 'home_delivery';

/** Fase LM: dirección ad-hoc del domicilio (no atada a customer.shipping_address). */
export interface DeliveryAddress {
  recipient_name?: string;
  phone?: string;
  street?: string;
  references?: string;
  lat?: number;
  lng?: number;
}

export type DeliveryChannel = 'phone' | 'whatsapp' | 'social' | 'walk_in';

export interface CreateDraftDto {
  customer_id: string;
  warehouse_id: string;
  /**
   * Integridad preventa: id local del pedido en el device (Dexie). Si viene, el
   * backend deduplica por (tenant_id, client_uuid) → un reintento de sync tras
   * respuesta perdida devuelve el MISMO pedido en vez de crear un duplicado.
   */
  client_uuid?: string;
  notes?: string;
  /**
   * J.6.6: tipo de entrega. `route` (default) = entrega por ruta regular;
   * `long_trip` = viaje largo dedicado; `home_delivery` (Fase LM) = domicilio local.
   */
  delivery_type?: DeliveryType;
  /** V.5: fecha de entrega agendada (YYYY-MM-DD) para "pedido futuro". NULL = inmediato. */
  requested_delivery_date?: string;
  /** Fase LM (solo home_delivery): domicilio ad-hoc + canal + ETA prometido. */
  delivery_address?: DeliveryAddress;
  delivery_channel?: DeliveryChannel;
  promised_eta_min?: number;
}

export interface UpdateOrderDraftDto {
  notes?: string;
  delivery_type?: DeliveryType;
  requested_delivery_date?: string | null;
  /**
   * `[DN.8]` Sólo en `place`: la versión de la app que agenda (p. ej. `vendor@2026-11-07.dn11a`). Se
   * guarda en lo registrado para Compras (`order_stock_notices.client_build`) para medir por versión:
   * la PWA vieja todavía bloquea en el teléfono y no la manda. Saneada (`marcaDeVersion`); no cambia
   * nada del pedido.
   */
  client_build?: string;
}

export interface AddLineDto {
  product_id: string;
  /**
   * La cantidad. ⚠️ Con `qty_unit` presente, va **en esa unidad** (2 = dos cajas); sin `qty_unit`
   * va como siempre, en la unidad base, y la línea queda SIN unidad declarada.
   */
  quantity: number;
  /**
   * [VU.2] En qué unidad la capturó el humano (`PZA`, `CJA`, `PAQ`…, el rótulo del ERP).
   *
   * Opcional y **aditivo**: sin él todo se comporta igual que antes. Con él, el servidor —no el
   * cliente— resuelve el factor contra `analytics.v_product_box_factor` y sella la línea. Si el
   * resolvedor no puede AFIRMAR el factor, la línea se **rechaza**: pedir "2 cajas" sin saber
   * cuántas piezas son no se resuelve multiplicando por 1.
   */
  qty_unit?: string;
  /**
   * [VU.3] El factor que usó la pantalla, como ÚLTIMO recurso. El servidor prefiere siempre el
   * suyo; éste sólo entra cuando el resolvedor no puede afirmar nada, y queda rotulado
   * `cliente_declara` para que se note que es dato de menor autoridad.
   *
   * ⚠️ Si el servidor SÍ tiene factor y el del cliente no coincide, la línea se **rechaza**: son
   * dos cifras distintas para la misma caja, y elegir en silencio cambiaría el pedido respecto de
   * lo que el humano vio en pantalla.
   */
  qty_factor?: number;
  /** Override del descuento por línea (0..1). Si no viene, 0. */
  discount_percent?: number;
  notes?: string;
  /**
   * `[MCP.3.13]` De qué sucursal de la ZONA se surte este renglón (pedido agrupado). Omitido, `null`
   * o la del pedido = la del pedido, como siempre. Otra = debe ser central, activa y de la misma
   * `purchase_zone` que la del pedido; el precio sale de ESA sucursal (se cobra en su Kepler). Sólo
   * en borrador: al mandar el pedido, los renglones de otra sucursal se mueven a su parte.
   */
  source_warehouse_id?: string | null;
  /**
   * `[MCP.41.1]` `true` = FIJAR la cantidad del renglón en vez de sumarla. Opcional y **aditivo**:
   * sin él, un producto que ya tiene renglón (misma sucursal) se suma, como siempre (el portal
   * re-agrega desde rails y quiere sumar). La app del vendedor lo manda porque su casilla dice
   * «cuánto», no «cuánto más»: con poca señal la respuesta se perdía, la app decía «No se agregó»,
   * el vendedor lo volvía a capturar y el servidor lo SUMABA — el renglón quedaba al doble.
   * Con la bandera, repetir la misma petición deja la misma cantidad.
   */
  set_quantity?: boolean;
}

/** [VU.2] Lo que el servidor sella junto a la cantidad. `null` en los tres = no se registró. */
interface SelloUnidad {
  qty_unit: string | null;
  qty_factor: number | null;
  qty_factor_source: string | null;
}

export interface UpdateLineDto {
  /**
   * La cantidad. ⚠️ Mismo contrato que `AddLineDto`: con `qty_unit` presente va **en esa
   * unidad** (2 = dos cajas); sin `qty_unit` va en unidad base y la línea queda SIN unidad
   * declarada — el sello anterior se borra, porque describía otra cifra.
   */
  quantity?: number;
  /**
   * [VU.4] En qué unidad la recapturó el humano. Sin esto, ajustar una cantidad **borraba** el
   * sello que `addLine` había puesto: en la toma de pedido del vendedor todo ajuste pasa por
   * acá (los steppers del carrito), así que el primer "+" dejaba la línea sin procedencia y el
   * protocolo de unidad no llegaba a sobrevivir a la primera interacción.
   *
   * Mismas reglas que en `addLine`: el servidor resuelve el factor contra
   * `analytics.v_product_box_factor`, rechaza el desacuerdo en vez de arbitrarlo, y rotula
   * `cliente_declara` lo que solo afirma la pantalla.
   */
  qty_unit?: string;
  /** [VU.4] El factor que mostró la pantalla, como último recurso. Ver `AddLineDto.qty_factor`. */
  qty_factor?: number;
  discount_percent?: number;
  notes?: string;
  /**
   * `[MCP.3.13]` De qué sucursal de la ZONA se surte este renglón (pedido agrupado). Omitido, `null`
   * o la del pedido = la del pedido, como siempre. Otra = debe ser central, activa y de la misma
   * `purchase_zone` que la del pedido; el precio sale de ESA sucursal (se cobra en su Kepler). Sólo
   * en borrador: al mandar el pedido, los renglones de otra sucursal se mueven a su parte.
   */
  source_warehouse_id?: string | null;
}

/** `[MCP.3.13]` Lo que la separación por sucursal y la toma en campo leen del pedido. */
export interface PedidoFila {
  id: string;
  tenant_id: string;
  code: string;
  customer_id: string;
  user_id: string | null;
  warehouse_id: string;
  price_list_id: string | null;
  route_id: string | null;
  status: OrderStatus;
  payment_method: string | null;
  delivery_type: DeliveryType;
  requested_delivery_date: string | Date | null;
  delivery_address: unknown;
  delivery_channel: string | null;
  notes: string | null;
  currency: string | null;
  group_id: string | null;
  pending_approval_at: string | Date | null;
}

/** `[MCP.21]` Un pedido recién escrito: la fila de `orders` (el agrupado dice cuántas partes tiene). */
export type PedidoEscrito = PedidoFila & { total: number | string; group_parts?: number };

/** `[MCP.21]` Un renglón recién escrito: la fila de `order_lines` con su revisión de existencia. */
export type RenglonEscrito = Record<string, unknown> & { stock_state: StockState | null; stock_review: LineStockReview | null };

/** `[MCP.3.13]` Lo que la separación lee de cada renglón. */
interface RenglonFila {
  id: string;
  line_number: number;
  source_warehouse_id: string | null;
}

export interface ReplaceLinesDto {
  lines: AddLineDto[];
}

export interface FrequentProductRow {
  product_id: string;
  product_name: string | null;
  sku: string | null;
  brand_name: string | null;
  order_count: number;
  total_qty: number;
  avg_qty: number;
  last_ordered_at: string;
}

export interface ListOrdersQuery {
  status?: OrderStatus;
  /** Multi-status CSV, ej "pending_approval,confirmed". Se suma a `status`. */
  statuses?: string;
  customer_id?: string;
  user_id?: string;
  /** Restringe a pedidos de clientes en la cartera del vendedor del JWT (vendor_sales_routes). */
  mine?: boolean;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
  /** `[MCP.30]` Texto a buscar (cada palabra, en cualquier orden): folio, cliente, productos, vendedor, ruta o monto. */
  q?: string;
  /**
   * `[MCP.3.14]` Un renglón por pedido agrupado: las partes de otra sucursal no salen solas, se
   * suman a su principal (`total`, `subtotal`, `tax_total`, `balance_due`) y viajan en
   * `group_parts` con su sucursal y su estado. Lo piden la app del vendedor y el portal; almacén,
   * mesa y caja NO, porque cada sucursal surte y cobra su parte.
   */
  group?: boolean;
  /**
   * `[MCP.40.4.4]` «Por entregar» de la app del vendedor: deja fuera lo que ya se entregó en una guía de carga y
   * trae `load_guide_folio`, `load_guide_status`, `load_guide_rider_name` y `load_guide_is_mine` de lo que va cargado
   * en una, que entrega en «Llevar» quien reparte la guía ({@link ESTADOS_EN_GUIA}). Sin la marca, la lista no cambia.
   */
  pending_delivery?: boolean;
}

/**
 * `[MCP.3.14]` Monto de un pedido agrupado = la suma de sus partes vivas (la principal incluida).
 * Una parte cancelada no suma; si TODAS están canceladas se muestra lo que fue (como un pedido
 * cancelado normal). Sin grupo, el monto del propio pedido.
 */
const grupoSumaSql = (col: 'total' | 'subtotal' | 'tax_total' | 'balance_due'): string =>
  `CASE WHEN o.group_id IS NULL THEN o.${col} ELSE (
     SELECT COALESCE(sum(g.${col}) FILTER (WHERE g.status <> 'cancelled'), sum(g.${col}))
       FROM commercial.orders g
      WHERE g.tenant_id = o.tenant_id AND g.group_id = o.group_id AND g.deleted_at IS NULL) END`;

/**
 * `[MCP.3.14]` En qué va el surtido de una parte `g` (un surtido por pedido): `por_surtir` ·
 * `surtiendo` · `completo` · `con_faltantes`. Necesita `LEFT JOIN commercial.presale_picks pp`.
 */
const PICK_DE_PARTE_SQL = `CASE WHEN pp.id IS NULL THEN 'por_surtir' WHEN pp.finished_at IS NULL THEN 'surtiendo' ELSE pp.outcome END`;

/** `[MCP.3.14]` Las partes del grupo (la principal primero), con la misma forma que `findById`. */
const GRUPO_PARTES_SQL = `CASE WHEN o.group_id IS NULL THEN NULL ELSE (
  SELECT json_agg(json_build_object(
           'id', g.id, 'code', g.code, 'status', g.status, 'total', g.total,
           'warehouse_id', g.warehouse_id, 'warehouse_short', gw.short_label, 'warehouse_name', gw.name,
           'is_main', g.id = g.group_id, 'pick', ${PICK_DE_PARTE_SQL})
         ORDER BY (g.id = g.group_id) DESC, g.code)
    FROM commercial.orders g
    LEFT JOIN commercial.warehouses gw ON gw.id = g.warehouse_id
    LEFT JOIN commercial.presale_picks pp ON pp.tenant_id = g.tenant_id AND pp.order_id = g.id
   WHERE g.tenant_id = o.tenant_id AND g.group_id = o.group_id AND g.deleted_at IS NULL) END`;

/**
 * `[MCP.40.4.4]` Un pedido va en una guía de carga cuando su renglón más reciente en una guía que no está cancelada
 * está `cargado`, y ya se entregó en ella cuando está `entregado`. `quitado`, `regreso` y `no_entregado` lo devuelven
 * a entregable. La misma regla frena «Marcar entregado» (`frenoGuiaDeCarga`) y separa «Por entregar» en la app del
 * vendedor (`list` con `pending_delivery`): la entrega en la guía no cambia el estado del pedido (`[MCP.6]`), así que
 * sin esta regla un pedido entregado en su guía seguía «Listo para entregar» (19 en prod el 2026-12-12).
 */
export const ESTADOS_EN_GUIA = ['cargado', 'entregado'] as const;

/** `[MCP.40.4.4]` La guía vigente del pedido `o` como `gv` (`status`, `folio`, `guide_status`, y quién la reparte:
 * `rider_user_id`, `rider_name`), con {@link ESTADOS_EN_GUIA}. La entrega la registra quien reparte la guía. */
const GUIA_VIGENTE_SQL = `LEFT JOIN LATERAL (
    SELECT lgo.status, g.folio, g.status AS guide_status, g.rider_user_id, ru.nombre AS rider_name
      FROM commercial.load_guide_orders lgo
      JOIN commercial.load_guides g ON g.id = lgo.guide_id AND g.tenant_id = lgo.tenant_id
      LEFT JOIN identity.users ru ON ru.id = g.rider_user_id AND ru.tenant_id = g.tenant_id
     WHERE lgo.tenant_id = o.tenant_id AND lgo.order_id = o.id
       AND lgo.status IN (${ESTADOS_EN_GUIA.map((s) => `'${s}'`).join(', ')}) AND g.status <> 'cancelada'
     ORDER BY lgo.added_at DESC
     LIMIT 1) gv ON true`;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class CommercialOrdersService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly pricing: CommercialPricingService,
    private readonly inventory: CommercialInventoryService,
    private readonly alerts: AlertsService,
    private readonly push: CommercialPushService,
    private readonly stock: OrderStockService,
    // [VTK.2] El precio del renglón sale del MISMO motor que cotizaciones (Kepler por sucursal y
    // peldaño + volumen + promociones), no de una lista propia.
    private readonly quotePricing: QuotePricingService,
    @Optional() @Inject(INVOICE_ISSUER_PORT) private readonly invoiceIssuer?: InvoiceIssuerPort,
  ) {}

  private readonly logger = new Logger(CommercialOrdersService.name);

  /**
   * `[VTK.2]` Precio de un renglón con el motor de cotizaciones: la escalera de Kepler de la
   * SUCURSAL del pedido (precio por peldaño PZA/PAQ/CJA) + precio por volumen + promociones por
   * cantidad. Es el mismo cálculo que ya usa Telemarketing; acá la venta va en firme.
   *
   * ── Las dos diferencias que esta función absorbe ─────────────────────────────────────────────
   *   · IVA: el precio del ERP YA TRAE impuestos (Σ kdm2.c13 = kdm1.c16, 99.84%). El pedido, en
   *     cambio, guarda `unit_price` SIN impuesto y suma `line_tax`. Por eso el TOTAL del renglón
   *     es el del motor y el subtotal se calcula HACIA ATRÁS con la tasa del producto. Sumarle el
   *     IVA encima cobraría el impuesto dos veces.
   *   · Unidad: el motor tarifica "N cajas a precio de caja"; el pedido guarda la cantidad en la
   *     unidad BASE. El peldaño se resuelve contra la escalera de ESE SKU (`rungDeRotulo`) y, si la
   *     cantidad base no es múltiplo exacto del peldaño (un renglón que suma cajas y piezas), se
   *     tarifica en la base: no se inventa un peldaño que la cantidad no tiene.
   *
   * Devuelve `null` cuando el motor no puede tarificar (almacén sin sucursal Kepler, SKU sin
   * escalera, peldaño sin precio): el caller cae al cálculo anterior (`resolvePriceForQty`) en vez
   * de dejar el renglón sin precio. Lo que se DECLARA y no se aplica: el regalo por cantidad
   * (`free_goods`) — el pedido no tiene todavía renglones hijos de regalo — y el descuento del
   * cliente (capa de documento, no de renglón).
   */
  private async tarificarConMotor(
    trx: Knex | Knex.Transaction,
    warehouseId: string | null | undefined,
    productId: string,
    qtyBase: number,
    qtyUnit: string | null | undefined,
    discount: number,
  ): Promise<{
    unit_price: number;
    tax_rate: number;
    line_subtotal: number;
    line_tax: number;
    line_total: number;
    /** Total de Kepler con impuestos, antes del descuento manual → `order_lines.erp_gross_total`. */
    erp_gross_total: number;
    rung: Rung;
  } | null> {
    if (!warehouseId || !(qtyBase > 0)) return null;
    const wh = await trx('commercial.warehouses').where({ id: warehouseId }).first('kepler_code');
    const branch = String(wh?.kepler_code ?? '').trim();
    if (!branch) return null;
    // [VEX.3] El legado sin sku se tarifica con el SKU de su gemelo: es el mismo artículo de Kepler.
    const sku = (await skusDeKepler(trx as Knex, [productId])).get(productId) ?? '';
    if (!sku) return null;

    const led = (await this.quotePricing.ladders(trx, branch, [sku])).get(sku);
    if (!led) return null;

    let rung: Rung = rungDeRotulo(qtyUnit ?? null, led);
    let size = rung === 'base' ? 1 : Number(led.rungs[rung]?.size ?? 0);
    let qtyRung = size > 0 ? qtyBase / size : 0;
    if (!(size > 0) || Math.abs(qtyRung - Math.round(qtyRung)) > 1e-6) {
      rung = 'base';
      size = 1;
      qtyRung = qtyBase;
    }

    const priced = await this.quotePricing.priceLine(trx, { branch, sku, quantity: qtyRung, rung });
    if (priced.line_total === null || priced.unit_price === null) return null;

    // Tasa del PRODUCTO (la misma que usaba el cálculo anterior); el motor asume 16% para todo.
    const tp = await trx('commercial.product_prices as pp')
      .join('commercial.price_lists as pl', function (this: Knex.JoinClause) {
        this.on('pl.id', '=', 'pp.price_list_id').andOn('pl.tenant_id', '=', 'pp.tenant_id');
      })
      .where('pp.product_id', productId)
      .whereNull('pp.deleted_at')
      .orderByRaw("CASE WHEN pl.code = 'BASE-MXN' THEN 0 ELSE 1 END")
      .first('pp.tax_rate');
    const taxRate = tp?.tax_rate !== undefined && tp?.tax_rate !== null ? Number(tp.tax_rate) : Number(priced.tax_rate);

    const grossTotal = Number(priced.line_total);
    const lineTotal = +(grossTotal * (1 - discount)).toFixed(2);
    const lineSubtotal = +(lineTotal / (1 + taxRate)).toFixed(2);
    const lineTax = +(lineTotal - lineSubtotal).toFixed(2);
    const unitPrice = +(grossTotal / (1 + taxRate) / qtyBase).toFixed(4);
    return {
      unit_price: unitPrice, tax_rate: taxRate, line_subtotal: lineSubtotal, line_tax: lineTax,
      line_total: lineTotal, erp_gross_total: +grossTotal.toFixed(2), rung,
    };
  }

  /**
   * `[MCP.3.13]` La sucursal de surtido de un renglón. `null` = la del pedido (todo lo de hoy).
   *
   * Otra sucursal sólo si es central, activa y de la MISMA zona (`purchase_zone`) que la del pedido:
   * David pidió vender sólo de sucursales de la zona (La Piedad = PH, LPA, 8ES, YU …). El CEDIS
   * («Corporativo») nunca entra. Se valida en el servidor: la pantalla sólo ofrece las de la zona,
   * pero no es la que decide.
   */
  private async origenDelRenglon(
    trx: Knex | Knex.Transaction,
    order: { warehouse_id: string | null },
    sourceId: string | null | undefined,
  ): Promise<string | null> {
    if (sourceId == null || sourceId === '' || sourceId === order.warehouse_id) return null;
    if (!UUID_REGEX.test(sourceId)) throw new BadRequestException('source_warehouse_id inválido');
    const [mia, otra] = await Promise.all([
      trx('commercial.warehouses').where({ id: order.warehouse_id }).first('purchase_zone'),
      trx('commercial.warehouses').where({ id: sourceId }).whereNull('deleted_at')
        .first('id', 'kind', 'active', 'purchase_zone', 'name'),
    ]) as [
      { purchase_zone: string | null } | undefined,
      { id: string; kind: string; active: boolean; purchase_zone: string | null; name: string } | undefined,
    ];
    if (!otra || otra.kind !== 'central' || !otra.active) {
      throw new BadRequestException('Esa sucursal no existe o no está activa.');
    }
    const zona = String(mia?.purchase_zone ?? '').trim();
    if (!zona || String(otra.purchase_zone ?? '').trim() !== zona) {
      throw new BadRequestException(`${otra.name} no es de la zona de tu sucursal: sólo se surte de sucursales de tu zona.`);
    }
    return sourceId;
  }

  /**
   * `[MCP.3.16]` ¿El que está armando el pedido es el VENDEDOR en su app? Sólo a él se le revisa la
   * existencia al agregar (`[DN.7]`) y sólo sus pedidos de preventa se registran al agendar
   * (`[DN.8]`). Hasta ADR-115 (2026-11-07) esta misma señal BLOQUEABA el renglón (la regla de David
   * con su PM, 2026-10-27); ahora el renglón se guarda siempre.
   *
   * La señal es la CLAVE `VENDOR_APP_ACCESS` en el rol del usuario (`identity.role_permissions`):
   * es la misma que abre la app del vendedor (catálogo, tira de la zona, cartera) y en prod la
   * tienen vendedor_ruta, promotor_ruta, supervisor_ventas, marketing y repartidor (medido
   * 2026-10-27), y NO customer_b2b (portal), telemarketing, vendedor_telemarketing, encargado_tienda,
   * crédito ni compras. El pedido no guarda de qué app vino (ni canal ni origen), así que es la
   * señal más estrecha que ya existe.
   *
   * Quedan fuera a propósito: `customer_b2b` (aunque un día le dieran la clave) y los admins de
   * plataforma, que pasan todos los permisos por rol (god-mode) y no por esta clave: un superadmin
   * en el escritorio no es un vendedor en campo. Lectura en SAVEPOINT: si falla, se responde `false`.
   */
  private async esTomaDelVendedor(trx: Knex.Transaction): Promise<boolean> {
    const rol = this.tenantCtx.get()?.roleName;
    if (!rol || rol === 'customer_b2b' || isPlatformAdminRole(rol)) return false;
    try {
      return await trx.transaction(async (sp) => {
        const { rows } = await sp.raw(
          `SELECT 1 FROM identity.role_permissions rp
            WHERE rp.role_name = ? AND rp.deleted_at IS NULL
              AND (rp.permissions ->> 'VENDOR_APP_ACCESS') = 'true'
            LIMIT 1`,
          [rol],
        );
        return (rows as unknown[]).length > 0;
      });
    } catch (e) {
      this.logger.warn(`[MCP.3.16] no se pudo leer el rol ${rol}; no se revisa ni se registra existencia: ${(e as Error).message}`);
      return false;
    }
  }

  /**
   * `[DN.7]` (ADR-115) La revisión de existencia de UN renglón que el vendedor agrega. **Ya no
   * bloquea**: antes su resultado se lanzaba como 409 `SIN_EXISTENCIA` y el renglón no se guardaba
   * (ni quedaba rastro de lo que el cliente pidió); ahora el renglón se guarda y esto viaja en la
   * respuesta. En SAVEPOINT: si la lectura falla, el renglón se guarda igual y la revisión dice
   * `sin_dato`, nunca «con existencia» (ADR-056). `null` = no se revisa (una promoción).
   */
  private async revisarRenglon(
    trx: Knex.Transaction,
    orderWarehouseId: string,
    destino: DestinoRenglon,
  ): Promise<LineStockReview | null> {
    try {
      return await trx.transaction(async (sp) =>
        (await revisionDeRenglones(sp, orderWarehouseId, [destino])).get(llaveDestino(destino)) ?? null);
    } catch (e) {
      this.logger.warn(`[DN.7] no se pudo revisar la existencia de ${destino.product_id}: ${(e as Error).message}`);
      return {
        state: 'sin_dato', qty: null, insuficiente: false, product_id: destino.product_id, product_name: '',
        warehouse_id: destino.warehouse_id, warehouse_short: '', checked_at: null, alternatives: [],
        message: 'No se pudo revisar la existencia.',
      };
    }
  }

  /** `[DN.7]` Lo que viaja con el renglón guardado: su estado de existencia (o `null` si no se revisó). */
  private conRevision<T extends object>(fila: T, revision: LineStockReview | null): T & {
    stock_state: StockState | null;
    stock_review: LineStockReview | null;
  } {
    return { ...fila, stock_state: revision?.state ?? null, stock_review: revision };
  }

  /**
   * Push fire-and-forget al cliente del pedido (Fase 3). Nunca lanza ni bloquea
   * la operación de la orden — la notificación es best-effort.
   */
  private notifyCustomer(customerId: string, orderId: string, title: string, body: string): void {
    void this.push
      .sendToCustomer(customerId, { title, body, url: `/portal/orders/${orderId}`, tag: `order-${orderId}` })
      .catch(() => void 0);
  }

  // ─────────────────────────────────────────────────────────────────
  // Crear draft
  // ─────────────────────────────────────────────────────────────────

  async createDraft(dto: CreateDraftDto) {
    if (!UUID_REGEX.test(dto.customer_id))
      throw new BadRequestException('customer_id inválido');
    if (!UUID_REGEX.test(dto.warehouse_id))
      throw new BadRequestException('warehouse_id inválido');

    if (dto.client_uuid && !UUID_REGEX.test(dto.client_uuid))
      throw new BadRequestException('client_uuid inválido');

    return this.tk.run((trx) => this.createDraftEnTrx(trx, dto));
  }

  /** `[MCP.34]` El cuerpo de `createDraft` dentro de una transacción ajena (lo usa «Pasar a venta»). Valida quien llama los ids. */
  async createDraftEnTrx(trx: Knex.Transaction, dto: CreateDraftDto): Promise<{ id: string; code: string } & Record<string, unknown>> {
    {
      const userId = this.requireUserId();

      // `[AUTHZ-HARD.1]` Un `customer_b2b` sólo puede crear pedidos a SU nombre: el customer_id se
      // resuelve del JWT, nunca se confía del body (antes podía abrir un draft bajo otro cliente y
      // quemar folio). Los internos (vendedor/admin) sí eligen el cliente.
      const ctx = this.tenantCtx.get();
      if (ctx?.roleName === 'customer_b2b') {
        const me = await this.resolveCustomerIdFromUser(trx);
        if (!me) throw new ForbiddenException('Usuario customer_b2b sin customer_id linkeado');
        dto = { ...dto, customer_id: me };
      }

      // Idempotencia (Fix #1 preventa): si el device ya creó este pedido y
      // reintenta (respuesta perdida), devolver el existente en vez de duplicar.
      // El índice único parcial (tenant_id, client_uuid) es el backstop ante la
      // carrera concurrente rara: el perdedor aborta y el device reintenta → acá
      // lo encuentra. NO se consume folio en el camino de dedup.
      if (dto.client_uuid) {
        const dup = await trx('commercial.orders')
          .where({ client_uuid: dto.client_uuid })
          .whereNull('deleted_at')
          .first();
        if (dup) return dup;
      }

      // Validar customer + warehouse activos
      const customer = await trx('commercial.customers')
        .where({ id: dto.customer_id })
        .whereNull('deleted_at')
        .first();
      if (!customer)
        throw new NotFoundException(`Customer ${dto.customer_id} no encontrado`);
      if (!customer.active)
        throw new ConflictException('Customer inactivo no puede tener pedidos');

      const warehouse = await trx('commercial.warehouses')
        .where({ id: dto.warehouse_id })
        .whereNull('deleted_at')
        .first();
      if (!warehouse)
        throw new NotFoundException(`Warehouse ${dto.warehouse_id} no encontrado`);
      if (!warehouse.active)
        throw new ConflictException('Warehouse inactivo');

      // Generar code secuencial
      const code = await this.nextCode(trx);

      // Snapshot del price_list que aplica al cliente
      const priceListId = customer.default_price_list_id || (await this.findDefaultPriceListId(trx));

      const deliveryType = dto.delivery_type ?? 'route';
      if (!['route', 'long_trip', 'home_delivery'].includes(deliveryType)) {
        throw new BadRequestException(
          `delivery_type inválido: ${deliveryType}. Debe ser 'route', 'long_trip' o 'home_delivery'.`,
        );
      }
      if (dto.delivery_channel && !['phone', 'whatsapp', 'social', 'walk_in'].includes(dto.delivery_channel)) {
        throw new BadRequestException(`delivery_channel inválido: ${dto.delivery_channel}`);
      }

      const requestedDeliveryDate = dto.requested_delivery_date || null;
      if (requestedDeliveryDate && !DATE_REGEX.test(requestedDeliveryDate)) {
        throw new BadRequestException('requested_delivery_date debe ser YYYY-MM-DD');
      }

      const [order] = await trx('commercial.orders')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          code,
          client_uuid: dto.client_uuid || null,
          customer_id: dto.customer_id,
          user_id: userId,
          warehouse_id: dto.warehouse_id,
          price_list_id: priceListId,
          // Snapshot de la ruta del cliente al draft. Si el cliente luego cambia
          // de ruta, esta orden mantiene la asignada al momento del pedido.
          route_id: customer.route_id || null,
          status: 'draft',
          payment_method: 'cash',
          delivery_type: deliveryType,
          requested_delivery_date: requestedDeliveryDate,
          // Fase LM — domicilio: dirección ad-hoc + canal + hora recepción + ETA prometido.
          delivery_address: dto.delivery_address ? JSON.stringify(dto.delivery_address) : null,
          delivery_channel: dto.delivery_channel || null,
          received_at: deliveryType === 'home_delivery' ? trx.fn.now() : null,
          promised_eta_min: dto.promised_eta_min ?? null,
          subtotal: 0,
          tax_total: 0,
          total: 0,
          paid_amount: 0,
          balance_due: 0,
          currency: 'MXN',
          notes: dto.notes || null,
          created_by: userId,
        })
        .returning('*');

      // Audit trail: creación
      await this.recordHistory(trx, order.id, null, 'draft', null);

      return order;
    }
  }

  /**
   * J.6.6 — Actualiza campos del header del order (solo en draft).
   * Por ahora limitado a `notes` + `delivery_type`. Otros campos requieren
   * lógica adicional (price_list_id cambia totales, etc.).
   */
  async updateDraft(orderId: string, dto: UpdateOrderDraftDto) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    return this.tk.run(async (trx) => {
      const order = await trx('commercial.orders').where({ id: orderId }).first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, order);
      if (order.status !== 'draft') {
        throw new ConflictException(
          `Solo se pueden editar pedidos en draft. Estado actual: '${order.status}'.`,
        );
      }

      const patch: Record<string, any> = { updated_at: trx.fn.now() };
      if (dto.notes !== undefined) patch.notes = dto.notes || null;
      if (dto.delivery_type !== undefined) {
        if (!['route', 'long_trip'].includes(dto.delivery_type)) {
          throw new BadRequestException(`delivery_type inválido: ${dto.delivery_type}`);
        }
        patch.delivery_type = dto.delivery_type;
      }
      if (dto.requested_delivery_date !== undefined) {
        const d = dto.requested_delivery_date || null;
        if (d && !DATE_REGEX.test(d)) {
          throw new BadRequestException('requested_delivery_date debe ser YYYY-MM-DD');
        }
        patch.requested_delivery_date = d;
      }

      if (Object.keys(patch).length === 1) {
        // Solo updated_at → no-op real, devolver tal cual
        return order;
      }

      const [updated] = await trx('commercial.orders')
        .where({ id: orderId })
        .update(patch)
        .returning('*');
      return updated;
    });
  }

  /**
   * Reagenda la fecha de entrega de un pedido ya `confirmed`/`pending_approval`.
   * `updateDraft` solo acepta drafts; esto permite corregir un pedido mal fechado
   * (p.ej. el default viejo del vendedor que caía en domingo) sin retomarlo. Solo
   * toca `requested_delivery_date` — preventa no reserva stock, así que no hay
   * implicación de inventario. No aplica a fulfilled/cancelled.
   */
  // [MCP.43] `reschedule` (cambiar la fecha sin motivo ni historia) se retiró el 2026-12-09:
  // `PATCH :id/delivery-date` va ahora por `modificarAgendado`, con motivo, grupo entero y la regla del surtido.

  // ─────────────────────────────────────────────────────────────────
  // Líneas (solo en draft)
  // ─────────────────────────────────────────────────────────────────

  /**
   * [VU.2] Convierte la cantidad capturada a la unidad base y **sella** con qué la convirtió.
   *
   * ── Por qué lo hace el SERVIDOR y no el cliente ─────────────────────────────────────────
   *
   * Hasta hoy la conversión vivía en el frontend: la pantalla mostraba "caja de 24", multiplicaba
   * y mandaba piezas. El servidor recibía un número pelado y lo guardaba sin saber de dónde venía.
   * Eso es dos defectos en uno — el factor lo elige un cliente que puede tener una versión vieja,
   * y la conversión no queda escrita en ningún lado (VU.0/VU.1, censo 2026-09-12).
   *
   * ⛔ **Sin afirmación no se convierte.** Si el resolvedor no puede sostener el factor —`source`
   * = `default`, o la fila marcada `is_master_suspect` (pallet/granel)— la línea se RECHAZA con el
   * motivo. Multiplicar por 1 metería una pieza donde el humano pidió una caja, y ese error es
   * silencioso: el pedido sale, el cliente recibe 1 en vez de 24, y nadie se entera hasta el
   * reclamo. Fallar acá es ruidoso y barato.
   */
  private async resolverUnidadCaptura(
    trx: any,
    productId: string,
    capturada: number,
    qtyUnit?: string,
    qtyFactorCliente?: number,
  ): Promise<{ quantity: number; sello: SelloUnidad }> {
    const u = String(qtyUnit ?? '').trim().toUpperCase();
    // Sin unidad declarada: se comporta EXACTAMENTE como antes y el sello queda en null. Un null
    // acá es honesto; un 'PZA' de relleno sería una afirmación que nadie hizo (ADR-056).
    if (!u) {
      return { quantity: capturada, sello: { qty_unit: null, qty_factor: null, qty_factor_source: null } };
    }

    const bf = await trx('analytics.v_product_box_factor')
      .where('tenant_id', trx.raw('public.current_tenant_id()'))
      .andWhere('product_id', productId)
      .first('box_factor', 'source', 'unit_base', 'is_master_suspect');

    const base = String(bf?.unit_base ?? '').trim().toUpperCase();
    // Capturó en la unidad base del ERP: no hay conversión que justificar.
    if (base && u === base) {
      return {
        quantity: capturada,
        sello: { qty_unit: u, qty_factor: 1, qty_factor_source: 'captura_directa' },
      };
    }

    // ⛔ Sólo se aceptan DOS unidades: la base declarada por el ERP (arriba) y la CAJA. Cualquier
    // otro rótulo se rechaza, y no por purismo: medido en prod, la unidad base es **PAQ en 6,595
    // productos** y PZA en sólo 1,940. Si la pantalla manda 'PZA' para un producto cuya base es
    // PAQ, el único factor que hay acá es el de la CAJA — multiplicar por él metería una caja
    // donde el humano pidió una pieza. El peldaño PZA→PAQ es otro, y `v_product_box_factor` no lo
    // publica: la escalera completa vive en `analytics.mv_kepler_unit_ladder` (ADR-063) y cablearla
    // es una decisión aparte, no algo que este método deba improvisar.
    const esCaja = u === 'CJA' || u === 'CAJA';
    const factor = Number(bf?.box_factor ?? 0);
    // El servidor sólo puede AFIRMAR el peldaño de la CAJA: es el único que este resolvedor
    // publica. Un rótulo intermedio (PAQ cuando la base es PZA) no lo sabe.
    const afirma = esCaja && !!bf && bf.source !== 'default'
      && bf.is_master_suspect !== true && factor > 1;

    const fc = Number(qtyFactorCliente);
    const clienteDeclara = Number.isFinite(fc) && fc > 0;

    // [VU.3] Las dos cifras existen y NO coinciden: se rechaza en vez de elegir en silencio.
    // Elegir la del servidor cambiaría el pedido respecto de lo que el humano vio en pantalla;
    // elegir la del cliente tiraría la evidencia del ERP. Un desacuerdo se muestra, no se arbitra
    // de contrabando dentro de un insert.
    if (afirma && clienteDeclara && Math.abs(fc - factor) > 0.0001) {
      throw new BadRequestException(
        `Desacuerdo de empaque en "${u}": la pantalla usó ${fc} y el ERP dice ${factor}. `
        + 'La línea no se guarda con ninguno de los dos: refresca el catálogo de la pantalla o '
        + 'corrige el empaque, pero que los dos digan lo mismo antes de pedir.',
      );
    }

    if (afirma) {
      return {
        quantity: capturada * factor,
        sello: { qty_unit: u, qty_factor: factor, qty_factor_source: String(bf.source) },
      };
    }

    // [VU.3] El servidor no puede afirmarlo. Si la pantalla trae SU factor, se usa y se ROTULA
    // como suyo. Medido 2026-09-14: el vendedor captura por default en PAQ y en 1,940 productos
    // ($33.7M/90d) la base es PZA — exigir el peldaño PAQ->PZA habría roto la toma de pedidos en
    // la cuarta parte del dinero, y `mv_kepler_unit_ladder` sólo lo tiene en 302 SKUs con 96
    // ambiguos. Aceptarlo rotulado es peor que tener el peldaño y mejor que no poder pedir.
    if (clienteDeclara) {
      return {
        quantity: capturada * fc,
        sello: { qty_unit: u, qty_factor: fc, qty_factor_source: 'cliente_declara' },
      };
    }

    throw new BadRequestException(
      `No se puede convertir "${u}" a la unidad base de este producto`
      + `${base ? ` (${base})` : ' (el ERP no declara su unidad base)'}: `
      + (esCaja
        ? (bf
          ? `el resolvedor no afirma el factor de caja (source=${bf.source}`
            + `${bf.is_master_suspect ? ', marcado sospechoso de pallet/granel' : ''}`
            + `, factor=${factor}). `
          : 'el producto no está en el resolvedor de unidad. ')
        : 'es un rótulo intermedio y este resolvedor sólo publica el peldaño de la caja. ')
      + 'Manda `qty_factor` con el empaque que mostró la pantalla, captura en la unidad base, o '
      + 'corrige el empaque en el catálogo — multiplicar por 1 metería una pieza donde pediste '
      + 'una caja.',
    );
  }

  async addLine(orderId: string, dto: AddLineDto) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');
    if (!UUID_REGEX.test(dto.product_id))
      throw new BadRequestException('product_id inválido');
    if (typeof dto.quantity !== 'number' || dto.quantity <= 0)
      throw new BadRequestException('quantity debe ser > 0');
    if (
      dto.discount_percent !== undefined &&
      (dto.discount_percent < 0 || dto.discount_percent > 1)
    )
      throw new BadRequestException('discount_percent debe estar en [0..1]');
    if (dto.set_quantity !== undefined && typeof dto.set_quantity !== 'boolean')
      throw new BadRequestException('set_quantity debe ser true o false');

    return this.tk.run((trx) => this.addLineEnTrx(trx, orderId, dto));
  }

  /** `[MCP.21]` El cuerpo de `addLine` dentro de una transacción ajena (lo usa `modificarAgendado`). Sin validar los ids: valida quien llama. */
  async addLineEnTrx(trx: Knex.Transaction, orderId: string, dto: AddLineDto): Promise<RenglonEscrito> {
    // Lock pesimista sobre la row del order. Serializa addLine concurrentes
    // sobre el mismo order y evita race en el MAX(line_number)+1 que
    // explotaba el UNIQUE (tenant_id, order_id, line_number). El lock dura
    // hasta el commit de esta trx.
    await trx.raw('SELECT id FROM commercial.orders WHERE id = ? FOR UPDATE', [orderId]);

    const order = await this.requireDraft(trx, orderId);
    await this.enforceOrderOwnership(trx, order);

    // [DN.7] ¿Lo agrega el vendedor desde su app? Sólo a él se le revisa la existencia (abajo): ya no
    // se le bloquea (ADR-115), el estado viaja en la respuesta.
    // Un duplicado legado se guarda con SU product_id, no con el de su gemelo: la regla 3 pide usar
    // la EXISTENCIA del gemelo (eso lo hace `revisionDeRenglones` vía `gemelosDe`), no cambiar el
    // producto. Cambiarlo rompía la pantalla: la fila del legado nunca encontraba su renglón,
    // volvía a 0 y cada «+» sumaba en silencio al renglón del gemelo.
    const esVendedor = await this.esTomaDelVendedor(trx);

    // [VU.2] La conversión va ANTES de tarificar: el tier de volumen (FIQ.3) se resuelve por
    // cantidad en la unidad BASE, así que pedir "2 cajas" tiene que consultar el precio de 116
    // piezas, no el de 2. Convertir después habría dejado el precio de pieza suelta.
    const conv = await this.resolverUnidadCaptura(
      trx, dto.product_id, dto.quantity, dto.qty_unit, dto.qty_factor);
    const qtyBase = conv.quantity;
    // [MCP.3.13] De qué sucursal se surte: el precio es el de ESA sucursal (se cobra en su Kepler).
    const origen = await this.origenDelRenglon(trx, order, dto.source_warehouse_id);
    const whPrecio = origen ?? order.warehouse_id;

    // Merge por producto: si el SKU ya tiene línea en el carrito, se INCREMENTA
    // (igual que updateLine: conserva el snapshot de precio y recalcula) en vez
    // de crear una línea duplicada. Antes addLine SIEMPRE insertaba → el mismo
    // producto aparecía como líneas separadas al re-agregarlo desde rails/sheet.
    // [MCP.3.13] Se fusiona por (producto, sucursal de surtido): el mismo producto pedido de dos
    // sucursales son dos renglones, porque se surten, se cobran y se recogen en lugares distintos.
    const existing = await trx('commercial.order_lines')
      .where({ order_id: orderId, product_id: dto.product_id })
      .whereRaw('source_warehouse_id IS NOT DISTINCT FROM ?::uuid', [origen])
      .first();
    if (existing) {
      // [MCP.41.1] Fijar: la captura nueva ES el renglón entero (cantidad y sello). Sumar: lo de antes.
      const fijar = dto.set_quantity === true;
      const newQty = fijar ? qtyBase : Number(existing.quantity) + qtyBase;
      const exDiscount = Number(existing.discount_percent) || 0;
      const mismaUnidad = fijar || String(existing.qty_unit ?? '') === String(conv.sello.qty_unit ?? '');
      // [VTK.2] Motor de cotizaciones primero (Kepler por sucursal y peldaño); si no puede,
      // el cálculo anterior. Con unidades distintas se tarifica en la base.
      const motor = await this.tarificarConMotor(
        trx, whPrecio, dto.product_id, newQty,
        mismaUnidad ? conv.sello.qty_unit : null, exDiscount);
      // FIQ.3: re-tarificar por el NUEVO total — el tier de volumen puede bajar
      // el precio/pza al acumular (pieza→caja). Fallback al snapshot si no resuelve.
      const pi = motor ? null : await this.pricing.resolvePriceForQty(dto.product_id, newQty);
      const exUnit = motor ? motor.unit_price : (pi!.price != null ? Number(pi!.price) : Number(existing.unit_price));
      const exTax = motor ? motor.tax_rate : (pi!.price != null ? Number(pi!.tax_rate) : Number(existing.tax_rate));
      const exSubtotal = motor ? motor.line_subtotal : +(newQty * exUnit * (1 - exDiscount)).toFixed(2);
      const exLineTax = motor ? motor.line_tax : +(exSubtotal * exTax).toFixed(2);
      const exTotal = motor ? motor.line_total : +(exSubtotal + exLineTax).toFixed(2);
      const [merged] = await trx('commercial.order_lines')
        .where({ id: existing.id })
        .update({
          quantity: newQty,
          // draft-only (requireDraft arriba): la cantidad pedida sigue al carrito.
          requested_quantity: newQty,
          unit_price: exUnit,
          tax_rate: exTax,
          line_subtotal: exSubtotal,
          line_tax: exLineTax,
          line_total: exTotal,
          erp_gross_total: motor ? motor.erp_gross_total : null,
          // [VU.2] Al FUSIONAR, el sello de la línea vieja ya no describe el total. Si las dos
          // capturas fueron en la misma unidad, el sello sigue siendo cierto; si no, se pone en
          // null: una línea que suma 2 cajas + 5 piezas no está "en cajas" ni "en piezas", y
          // dejar el sello viejo sería peor que no tenerlo.
          // [MCP.41.1] Al FIJAR, el sello es el de la captura nueva (null si llegó sin unidad).
          ...(fijar
            ? { ...conv.sello }
            : String(existing.qty_unit ?? '') === String(conv.sello.qty_unit ?? '')
              ? {}
              : { qty_unit: null, qty_factor: null, qty_factor_source: null }),
        })
        .returning('*');
      await this.recalcOrderTotals(trx, orderId);
      // Sumar a un renglón que ya existe no es «agregar»: no se revisa (como antes no se frenaba).
      return this.conRevision(merged, null);
    }

    const discount = dto.discount_percent ?? 0;
    // [VTK.2] Línea nueva: el motor de cotizaciones (Kepler por sucursal y peldaño + volumen +
    // promos). Kepler vende desde 1 unidad: con el motor no hay mínimo de compra.
    const motor = await this.tarificarConMotor(
      trx, whPrecio, dto.product_id, qtyBase, conv.sello.qty_unit, discount);

    let unitPrice: number;
    let taxRate: number;
    let lineSubtotal: number;
    let lineTax: number;
    let lineTotal: number;
    if (motor) {
      ({ unit_price: unitPrice, tax_rate: taxRate, line_subtotal: lineSubtotal, line_tax: lineTax, line_total: lineTotal } = motor);
    } else {
      // Cálculo anterior: precio por CANTIDAD (tier de volumen, FIQ.3) + validar MOQ.
      // El precio/pza depende de la cantidad pedida (pieza suelta vs caja).
      const priceInfo = await this.pricing.resolvePriceForQty(dto.product_id, qtyBase);
      if (priceInfo.price === null) {
        if (priceInfo.source === 'below_min') {
          throw new ConflictException(
            `Cantidad mínima ${priceInfo.min_purchase} para este producto`,
          );
        }
        throw new ConflictException(
          `Producto ${dto.product_id} sin precio configurado`,
        );
      }
      unitPrice = Number(priceInfo.price);
      taxRate = Number(priceInfo.tax_rate);
      lineSubtotal = +(qtyBase * unitPrice * (1 - discount)).toFixed(2);
      lineTax = +(lineSubtotal * taxRate).toFixed(2);
      lineTotal = +(lineSubtotal + lineTax).toFixed(2);
    }

    // line_number consecutivo (safe ahora gracias al FOR UPDATE arriba).
    const [{ next_line }] = await trx('commercial.order_lines')
      .where({ order_id: orderId })
      .max({ next_line: 'line_number' });
    const lineNumber = (Number(next_line) || 0) + 1;

    const [line] = await trx('commercial.order_lines')
      .insert({
        tenant_id: trx.raw('public.current_tenant_id()'),
        order_id: orderId,
        product_id: dto.product_id,
        line_number: lineNumber,
        quantity: qtyBase,
        requested_quantity: qtyBase,
        ...conv.sello,
        unit_price: unitPrice,
        tax_rate: taxRate,
        discount_percent: discount,
        line_subtotal: lineSubtotal,
        line_tax: lineTax,
        line_total: lineTotal,
        erp_gross_total: motor ? motor.erp_gross_total : null,
        notes: dto.notes || null,
        source_warehouse_id: origen,
      })
      .returning('*');

    await this.recalcOrderTotals(trx, orderId);
    // [DN.7] Renglón NUEVO desde la app del vendedor: se GUARDA aunque su sucursal de surtido esté
    // agotada o no lo maneje (hasta ADR-115 era un 409 y lo que el cliente pidió se perdía sin
    // rastro). Su estado viaja en la respuesta; el registro para Compras lo hace `place()` (DN.8).
    const revision = esVendedor
      ? await this.revisarRenglon(trx, order.warehouse_id, { product_id: dto.product_id, warehouse_id: whPrecio, quantity: qtyBase })
      : null;
    return this.conRevision(line, revision);
  }

  /**
   * VQ: reemplaza TODAS las líneas del draft con el set provisto, en una sola
   * transacción (un solo lock). Pensado para el "order pad" del vendedor: la UI
   * mantiene el estado completo del pedido (producto→cantidad) y al confirmar
   * manda el set entero. Dedupe por product_id (suma cantidades), clampea a
   * min_qty, y omite (sin abortar) los productos sin precio para el cliente.
   */
  async replaceLines(orderId: string, dto: ReplaceLinesDto) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    // [VU.2] El dedupe suma cantidades por producto. Si dos renglones del mismo producto vienen en
    // unidades DISTINTAS, sumarlos crudo daría un número que no está en ninguna unidad — así que
    // se marca `unidad_mixta` y más abajo esa línea se rechaza en vez de inventar un total.
    // [MCP.3.13] La llave es (producto, sucursal de surtido): el mismo producto de dos sucursales son
    // dos renglones.
    const merged = new Map<string, {
      product_id: string; source_warehouse_id: string | null;
      quantity: number; discount_percent?: number; notes?: string;
      qty_unit?: string; qty_factor?: number; unidad_mixta?: boolean;
    }>();
    for (const l of dto?.lines || []) {
      if (!l || !UUID_REGEX.test(l.product_id)) continue;
      const qty = Number(l.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const u = String(l.qty_unit ?? '').trim().toUpperCase() || undefined;
      const src = l.source_warehouse_id || null;
      const key = `${l.product_id}|${src ?? ''}`;
      const prev = merged.get(key);
      if (prev) {
        prev.quantity += qty;
        if ((prev.qty_unit ?? '') !== (u ?? '')) prev.unidad_mixta = true;
      } else {
        merged.set(key, {
          product_id: l.product_id, source_warehouse_id: src,
          quantity: qty, discount_percent: l.discount_percent, notes: l.notes,
          qty_unit: u, qty_factor: l.qty_factor,
        });
      }
    }

    return this.tk.run(async (trx) => {
      await trx.raw('SELECT id FROM commercial.orders WHERE id = ? FOR UPDATE', [orderId]);
      const order = await this.requireDraft(trx, orderId);
      await this.enforceOrderOwnership(trx, order);

      // [MCP.3.16] El lote NO revisa existencia, a propósito. Es el camino de la sincronización
      // offline (createDraft → PUT lines → place), que no lee `skipped` y coloca el pedido enseguida:
      // omitir aquí un renglón lo hacía desaparecer de un pedido ya cerrado sin que el vendedor ni el
      // cliente se enteraran. [DN.8] Lo que llegue sin existencia lo registra `place()` al agendar,
      // igual que en línea (ADR-115: ya nada bloquea). El pedido sugerido lo filtra la pantalla.
      await trx('commercial.order_lines').where({ order_id: orderId }).del();

      const skipped: { product_id: string; reason: string }[] = [];
      let lineNumber = 0;
      for (const info of merged.values()) {
        const productId = info.product_id;
        // [MCP.3.13] Sucursal de surtido validada contra la zona; si no es válida, se omite CON motivo.
        let origen: string | null;
        try {
          origen = await this.origenDelRenglon(trx, order, info.source_warehouse_id);
        } catch (e: unknown) {
          skipped.push({ product_id: productId, reason: (e as Error)?.message || 'sucursal inválida' });
          continue;
        }
        const whPrecio = origen ?? order.warehouse_id;
        // [VU.2] Dos capturas del mismo producto en unidades distintas no se suman: se declara.
        if (info.unidad_mixta) {
          skipped.push({ product_id: productId, reason: 'renglones en unidades distintas' });
          continue;
        }
        // [VU.2] Convertir ANTES de tarificar: el tier de volumen se resuelve en la unidad base.
        let conv;
        try {
          conv = await this.resolverUnidadCaptura(
            trx, productId, info.quantity, info.qty_unit, info.qty_factor);
        } catch (e: any) {
          // En el lote NO se aborta el pedido entero: el renglón se omite CON su motivo, igual que
          // los que no tienen precio. Abortar los 40 renglones por uno sin factor sería peor.
          skipped.push({ product_id: productId, reason: e?.message || 'unidad no resoluble' });
          continue;
        }
        info.quantity = conv.quantity;
        const discountMotor = info.discount_percent ?? 0;
        if (discountMotor < 0 || discountMotor > 1) {
          skipped.push({ product_id: productId, reason: 'descuento inválido' });
          continue;
        }
        // [VTK.2] Motor de cotizaciones (Kepler por sucursal y peldaño + volumen + promos). Sin
        // mínimo de compra: Kepler vende desde 1. Si no puede tarificar, el cálculo anterior.
        const motor = await this.tarificarConMotor(
          trx, whPrecio, productId, info.quantity, conv.sello.qty_unit, discountMotor);
        if (motor) {
          lineNumber += 1;
          await trx('commercial.order_lines').insert({
            tenant_id: trx.raw('public.current_tenant_id()'),
            order_id: orderId,
            product_id: productId,
            source_warehouse_id: origen,
            line_number: lineNumber,
            quantity: info.quantity,
            requested_quantity: info.quantity,
            unit_price: motor.unit_price,
            tax_rate: motor.tax_rate,
            discount_percent: discountMotor,
            line_subtotal: motor.line_subtotal,
            line_tax: motor.line_tax,
            line_total: motor.line_total,
            erp_gross_total: motor.erp_gross_total,
            notes: info.notes || null,
            ...conv.sello,
          });
          continue;
        }
        // FIQ.3: precio por CANTIDAD (tier de volumen). Resolver mínimo, bumpear qty
        // al mínimo si hace falta, y tarificar al qty efectivo (el tier puede cambiar).
        const first = await this.pricing.resolvePriceForQty(productId, info.quantity);
        if (first.min_purchase == null) {
          skipped.push({ product_id: productId, reason: 'sin precio' });
          continue;
        }
        const discount = info.discount_percent ?? 0;
        if (discount < 0 || discount > 1) {
          skipped.push({ product_id: productId, reason: 'descuento inválido' });
          continue;
        }
        const minQty = first.min_purchase || 1;
        const qty = info.quantity < minQty ? minQty : info.quantity;
        const priceInfo = qty === info.quantity ? first : await this.pricing.resolvePriceForQty(productId, qty);
        if (priceInfo.price === null) {
          skipped.push({ product_id: productId, reason: 'sin precio' });
          continue;
        }
        const unitPrice = Number(priceInfo.price);
        const taxRate = Number(priceInfo.tax_rate);
        const lineSubtotal = +(qty * unitPrice * (1 - discount)).toFixed(2);
        const lineTax = +(lineSubtotal * taxRate).toFixed(2);
        const lineTotal = +(lineSubtotal + lineTax).toFixed(2);
        lineNumber += 1;
        await trx('commercial.order_lines').insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          order_id: orderId,
          product_id: productId,
          source_warehouse_id: origen,
          line_number: lineNumber,
          quantity: qty,
          requested_quantity: qty,
          unit_price: unitPrice,
          tax_rate: taxRate,
          discount_percent: discount,
          line_subtotal: lineSubtotal,
          line_tax: lineTax,
          line_total: lineTotal,
          notes: info.notes || null,
          // [VU.2] Si el MOQ subió la cantidad, la captura original ya no describe la línea: el
          // sello se conserva sólo cuando no hubo bump.
          ...(qty === info.quantity
            ? conv.sello
            : { qty_unit: null, qty_factor: null, qty_factor_source: null }),
        });
      }

      await this.recalcOrderTotals(trx, orderId);
      return { order_id: orderId, added: lineNumber, skipped };
    });
  }

  /**
   * VQ: productos que el cliente compra habitualmente (agregado de order_lines
   * de pedidos confirmed/fulfilled en la ventana). Alimenta el order pad —
   * sección "Habituales" con cantidad sugerida = promedio histórico.
   */
  async frequentProducts(
    customerId: string,
    opts: { days?: number; limit?: number } = {},
  ): Promise<FrequentProductRow[]> {
    if (!UUID_REGEX.test(customerId))
      throw new BadRequestException('customer_id inválido');
    const days = Math.min(Math.max(opts.days ?? 120, 1), 365);
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);

    return this.tk.run(async (trx) => {
      // `[AUTHZ-HARD.1]` Ownership: es la ÚNICA lectura de este service que no pasaba por
      // enforceOrderOwnership. Un `customer_b2b` leía el mix de SKUs, volúmenes y última compra de
      // la competencia pasando otro customer_id. Para el cliente, exigimos que sea el suyo.
      const ctx = this.tenantCtx.get();
      if (ctx?.roleName === 'customer_b2b') {
        const me = await this.resolveCustomerIdFromUser(trx);
        if (!me || me !== customerId) {
          throw new ForbiddenException('No tienes acceso a la información de este cliente.');
        }
      }
      // [MCP.75.3] El frecuente es el producto que HOY se vende: un legado sin sku (el «fantasma») se ofrece como su gemelo
      // de Kepler (`GEMELO_JOIN_SQL`, la regla VEX.3 con la que el catálogo y el cobro lo resuelven) y lo desactivado no se
      // ofrece. Antes devolvía el product_id del renglón viejo: la app volvía a ofrecer el MACHINE BALL dado de baja el
      // 22-dic y el pedido se tomó con él (PD-2026-04801, 23-dic), aunque el catálogo ya no lo mostraba.
      return trx('commercial.order_lines as ol')
        .join('commercial.orders as o', 'o.id', 'ol.order_id')
        .join('catalog.products as p', 'p.id', 'ol.product_id')
        .joinRaw(GEMELO_JOIN_SQL)
        .joinRaw('JOIN public.products e ON e.id = coalesce(tw.id, p.id)')
        .leftJoin('public.brands as b', 'b.id', 'e.brand_id')
        .where('o.customer_id', customerId)
        .whereIn('o.status', ['confirmed', 'fulfilled'])
        .whereRaw(`o.created_at >= now() - (? || ' days')::interval`, [days])
        .where('e.activo', true)
        .whereNull('e.deleted_at')
        .groupBy('e.id', 'e.nombre', 'e.sku', 'b.nombre')
        .select(
          trx.raw('e.id as product_id'),
          trx.raw('e.nombre as product_name'),
          trx.raw('e.sku as sku'),
          trx.raw('b.nombre as brand_name'),
          trx.raw('count(distinct o.id)::int as order_count'),
          trx.raw('sum(ol.quantity)::numeric as total_qty'),
          trx.raw('greatest(round(avg(ol.quantity)), 1)::int as avg_qty'),
          trx.raw('max(o.created_at) as last_ordered_at'),
        )
        .orderByRaw('count(distinct o.id) desc, sum(ol.quantity) desc')
        .limit(limit) as unknown as FrequentProductRow[];
    });
  }

  async updateLine(orderId: string, lineId: string, dto: UpdateLineDto) {
    if (!UUID_REGEX.test(orderId) || !UUID_REGEX.test(lineId))
      throw new BadRequestException('id inválido');

    return this.tk.run((trx) => this.conHistoriaSiNoEsBorrador(trx, orderId, 'cambió un renglón',
      () => this.updateLineEnTrx(trx, orderId, lineId, dto)));
  }

  /**
   * `[MCP.43]` Editar o quitar un renglón de un pedido que YA NO es borrador (p. ej. Comercial ajustando uno por
   * aprobar) cambiaba el pedido sin dejar rastro: ni quién, ni qué renglón, ni de cuánto a cuánto. Ahora deja su fila
   * en la historia (`estado → estado`) con el antes/después del renglón. En borrador no: ahí se está capturando.
   */
  private async conHistoriaSiNoEsBorrador<T>(trx: Knex.Transaction, orderId: string, que: string, fn: () => Promise<T>): Promise<T> {
    const order = await trx('commercial.orders').where({ id: orderId }).first('status');
    if (!order || order.status === 'draft') return fn();
    const antes = await this.renglonesParaHistoria(trx, orderId);
    const res = await fn();
    const cambios = cambiosDeRenglones(antes, await this.renglonesParaHistoria(trx, orderId));
    // Quién lo hizo ya lo guarda `recordHistory` (changed_by / changed_by_username).
    if (cambios.length) await this.recordHistory(trx, orderId, order.status, order.status, que, { lines_changed: cambios });
    return res;
  }

  /** `[MCP.21]` El cuerpo de `updateLine` dentro de una transacción ajena (lo usa `modificarAgendado`). Sin validar los ids: valida quien llama. */
  async updateLineEnTrx(trx: Knex.Transaction, orderId: string, lineId: string, dto: UpdateLineDto): Promise<RenglonEscrito> {
    const order = await this.requireEditableForLines(trx, orderId);
    await this.enforceOrderOwnership(trx, order);

    const line = await trx('commercial.order_lines')
      .where({ id: lineId, order_id: orderId })
      .first();
    if (!line) throw new NotFoundException(`Line ${lineId} no encontrada`);

    const prevQty = Number(line.quantity);
    const requested = Number(line.requested_quantity ?? line.quantity);

    // [VU.4] Recaptura CON unidad: se convierte igual que en addLine (el servidor resuelve el
    // factor, no el cliente) y la línea queda sellada. Sin unidad se mantiene el
    // comportamiento de siempre: la cantidad llega en base.
    let quantity = dto.quantity !== undefined ? Number(dto.quantity) : prevQty;
    let selloTrasEdicion: Record<string, unknown> = {};
    if (dto.quantity !== undefined && String(dto.qty_unit ?? '').trim()) {
      const conv = await this.resolverUnidadCaptura(
        trx, line.product_id, Number(dto.quantity), dto.qty_unit, dto.qty_factor);
      quantity = conv.quantity;
      selloTrasEdicion = { ...conv.sello };
    } else if (dto.quantity !== undefined && quantity !== prevQty) {
      // [VU.2] Editar la cantidad a mano NO trae unidad: el sello anterior describia otra cifra.
      // Se borra en vez de quedar mintiendo. Volver a sellarla exige recapturarla con su unidad.
      selloTrasEdicion = { qty_unit: null, qty_factor: null, qty_factor_source: null };
    }
    const discount =
      dto.discount_percent !== undefined
        ? dto.discount_percent
        : Number(line.discount_percent);

    // [MCP.3.13] Cambiar de qué sucursal se surte: sólo en borrador (después ya es otra parte del
    // pedido) y sin chocar con otro renglón del mismo producto en esa sucursal.
    const origenAntes: string | null = line.source_warehouse_id ?? null;
    let origen = origenAntes;
    if (dto.source_warehouse_id !== undefined) {
      origen = await this.origenDelRenglon(trx, order, dto.source_warehouse_id);
      if (origen !== origenAntes) {
        if (order.status !== 'draft') {
          throw new ConflictException('La sucursal de surtido sólo se cambia mientras el pedido es borrador.');
        }
        const choca = await trx('commercial.order_lines')
          .where({ order_id: orderId, product_id: line.product_id })
          .whereNot('id', lineId)
          .whereRaw('source_warehouse_id IS NOT DISTINCT FROM ?::uuid', [origen])
          .first('id');
        if (choca) throw new ConflictException('Ya tienes ese producto pedido de esa sucursal: súmalo en ese renglón.');
      }
    }
    const cambioOrigen = origen !== origenAntes;
    const whPrecio = origen ?? order.warehouse_id;

    if (quantity <= 0) throw new BadRequestException('quantity debe ser > 0');
    if (discount < 0 || discount > 1)
      throw new BadRequestException('discount_percent en [0..1]');

    // [DN.7] Desde la app del vendedor, cambiar la sucursal de surtido (o subir un renglón que estaba
    // en 0) es AGREGAR en esa sucursal: se revisa su existencia y el estado viaja en la respuesta.
    // Hasta ADR-115 esto era un 409 y el cambio no se hacía. Ajustar la cantidad de un renglón que
    // ya tenía algo no se revisa (tampoco se frenaba).
    const revisar = (cambioOrigen || (prevQty <= 0 && quantity > 0)) && (await this.esTomaDelVendedor(trx));

    // En pending_approval el vendedor solo puede RECORTAR la cantidad: nunca
    // entregar más de lo que el cliente pidió. La cantidad pedida queda
    // congelada en `requested_quantity` al entrar a pending_approval.
    if (order.status === 'pending_approval' && quantity > requested) {
      throw new BadRequestException(
        `La cantidad aprobada (${quantity}) no puede superar la pedida por el cliente (${requested}).`,
      );
    }

    // Si el pedido ya está pending_approval, el stock está reservado.
    // Ajustar la reserva por delta: liberar exceso o reservar lo nuevo.
    if (order.status === 'pending_approval' && quantity !== prevQty) {
      const delta = quantity - prevQty;
      if (delta > 0) {
        await this.stock.reserve(trx, order.warehouse_id, line.product_id, delta, orderId);
      } else {
        await this.stock.release(trx, order.warehouse_id, line.product_id, -delta, orderId);
      }
    }

    // [VTK.2] Si cambió la cantidad (o el descuento), se vuelve a tarificar con el motor de
    // cotizaciones: el precio de Kepler depende de la cantidad (volumen, promos). Antes la
    // edición conservaba el precio viejo, que con el motor quedaría mal. Si el motor no puede,
    // se conserva el precio del renglón como siempre y se suelta el total de Kepler (ya no
    // describe la nueva cantidad).
    const unidadTrasEdicion = 'qty_unit' in selloTrasEdicion ? selloTrasEdicion.qty_unit : line.qty_unit;
    const motor = (quantity !== prevQty || discount !== Number(line.discount_percent) || cambioOrigen)
      ? await this.tarificarConMotor(trx, whPrecio, line.product_id, quantity, unidadTrasEdicion, discount)
      : null;
    const unitPrice = motor ? motor.unit_price : Number(line.unit_price);
    const taxRate = motor ? motor.tax_rate : Number(line.tax_rate);
    const lineSubtotal = motor ? motor.line_subtotal : +(quantity * unitPrice * (1 - discount)).toFixed(2);
    const lineTax = motor ? motor.line_tax : +(lineSubtotal * taxRate).toFixed(2);
    const lineTotal = motor ? motor.line_total : +(lineSubtotal + lineTax).toFixed(2);
    const sinCambioDePrecio = quantity === prevQty && discount === Number(line.discount_percent) && !cambioOrigen;

    // En draft el cliente sigue armando — `requested_quantity` se sincroniza
    // con `quantity` porque NO existe todavía una "cantidad pedida congelada".
    // En pending_approval queda intocable.
    const updatePatch: Record<string, unknown> = {
      quantity,
      discount_percent: discount,
      unit_price: unitPrice,
      tax_rate: taxRate,
      line_subtotal: lineSubtotal,
      line_tax: lineTax,
      line_total: lineTotal,
      erp_gross_total: motor ? motor.erp_gross_total : (sinCambioDePrecio ? line.erp_gross_total : null),
      notes: dto.notes !== undefined ? dto.notes : line.notes,
      ...selloTrasEdicion,
      ...(cambioOrigen ? { source_warehouse_id: origen } : {}),
    };
    if (order.status === 'draft') {
      updatePatch.requested_quantity = quantity;
    }

    const [updated] = await trx('commercial.order_lines')
      .where({ id: lineId })
      .update(updatePatch)
      .returning('*');

    await this.recalcOrderTotals(trx, orderId);
    const revision = revisar
      ? await this.revisarRenglon(trx, order.warehouse_id, {
          product_id: line.product_id as string, warehouse_id: whPrecio as string, quantity,
        })
      : null;
    return this.conRevision(updated, revision);
  }

  async removeLine(orderId: string, lineId: string) {
    if (!UUID_REGEX.test(orderId) || !UUID_REGEX.test(lineId))
      throw new BadRequestException('id inválido');

    return this.tk.run((trx) => this.conHistoriaSiNoEsBorrador(trx, orderId, 'quitó un renglón',
      () => this.removeLineEnTrx(trx, orderId, lineId)));
  }

  /** `[MCP.21]` El cuerpo de `removeLine` dentro de una transacción ajena (lo usa `modificarAgendado`). Sin validar los ids: valida quien llama. */
  async removeLineEnTrx(trx: Knex.Transaction, orderId: string, lineId: string): Promise<{ deleted: true; id: string }> {
    const order = await this.requireEditableForLines(trx, orderId);
    await this.enforceOrderOwnership(trx, order);

    const line = await trx('commercial.order_lines')
      .where({ id: lineId, order_id: orderId })
      .first();
    if (!line) throw new NotFoundException(`Line ${lineId} no encontrada`);

    // Si el pedido está pending_approval, liberar la reserva antes de borrar.
    if (order.status === 'pending_approval') {
      await this.stock.release(
        trx,
        order.warehouse_id,
        line.product_id,
        Number(line.quantity),
        orderId,
      );
    }

    await trx('commercial.order_lines').where({ id: lineId }).delete();
    await this.recalcOrderTotals(trx, orderId);
    return { deleted: true, id: lineId };
  }

  /**
   * `[MCP.3]` Lo que no hubo al surtir SE QUITA del pedido y el total se recalcula (decisión de
   * David, 2026-10-14). Corre dentro de la transacción del cierre del surtido para que el pedido y
   * el registro del surtido no puedan quedar desparejos.
   *
   * Sólo para PREVENTA confirmada: la preventa no aparta inventario (`place()` no reserva cuando
   * hay fecha de entrega), así que borrar o recortar no tiene reserva que liberar. Un pedido sin
   * fecha sí la tendría: se rechaza en vez de dejar existencia apartada colgando.
   *
   * ⚠️ Un renglón recortado se vuelve a tarificar con el motor (el precio de Kepler depende de la
   * cantidad). Si el motor no puede, se recalcula con el precio unitario y se suelta
   * `erp_gross_total`: si se conservara, `recalcOrderTotals` seguiría usando el total viejo.
   */
  async recortarTrasSurtido(
    trx: Knex.Transaction,
    orderId: string,
    plan: { quitar: string[]; recortar: Array<{ line_id: string; quantity: number }> },
    reason: string,
  ): Promise<{ total_before: number; total_after: number }> {
    const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
    if (!order) throw new NotFoundException('Pedido no encontrado');
    if (order.status !== 'confirmed') {
      throw new ConflictException(`El pedido está ${order.status}: ya no se ajusta desde el surtido.`);
    }
    if (!order.requested_delivery_date) {
      throw new ConflictException('Sólo los pedidos de preventa se ajustan desde el surtido.');
    }
    const totalBefore = Number(order.total);
    type Renglon = {
      id: string; product_id: string; quantity: string | number; qty_unit: string | null;
      unit_price: string | number; tax_rate: string | number; discount_percent: string | number;
    };
    const lines = (await trx('commercial.order_lines').where({ order_id: orderId })) as Renglon[];
    const porId = new Map<string, Renglon>(lines.map((l) => [l.id, l]));
    if (lines.length - plan.quitar.length <= 0) throw new BadRequestException('El pedido quedaría sin renglones.');

    if (plan.quitar.length) {
      for (const id of plan.quitar) {
        if (!porId.has(id)) throw new BadRequestException('Renglón ajeno al pedido.');
      }
      await trx('commercial.order_lines').where({ order_id: orderId }).whereIn('id', plan.quitar).delete();
    }
    for (const r of plan.recortar) {
      const line = porId.get(r.line_id);
      if (!line) throw new BadRequestException('Renglón ajeno al pedido.');
      const quantity = Number(r.quantity);
      if (!(quantity > 0) || quantity >= Number(line.quantity)) {
        throw new BadRequestException('El recorte tiene que dejar menos de lo pedido y más de cero.');
      }
      const discount = Number(line.discount_percent) || 0;
      const motor = await this.tarificarConMotor(trx, order.warehouse_id, line.product_id, quantity, line.qty_unit, discount);
      const unitPrice = motor ? motor.unit_price : Number(line.unit_price);
      const taxRate = motor ? motor.tax_rate : Number(line.tax_rate);
      const lineSubtotal = motor ? motor.line_subtotal : +(quantity * unitPrice * (1 - discount)).toFixed(2);
      const lineTax = motor ? motor.line_tax : +(lineSubtotal * taxRate).toFixed(2);
      const lineTotal = motor ? motor.line_total : +(lineSubtotal + lineTax).toFixed(2);
      await trx('commercial.order_lines').where({ id: line.id }).update({
        quantity,
        unit_price: unitPrice,
        tax_rate: taxRate,
        line_subtotal: lineSubtotal,
        line_tax: lineTax,
        line_total: lineTotal,
        erp_gross_total: motor ? motor.erp_gross_total : null,
      });
    }
    await this.recalcOrderTotals(trx, orderId);
    await this.recordHistory(trx, orderId, 'confirmed', 'confirmed', reason);
    const after = await trx('commercial.orders').where({ id: orderId }).first('total');
    return { total_before: totalBefore, total_after: Number(after?.total ?? 0) };
  }

  /**
   * `[MCP.10]` Deja el pedido de preventa como lo revisó la caja, en la transacción del llamador:
   * sube o baja renglones vivos (sin pasar de lo que pidió el vendedor), quita los que no hubo y
   * repone los que el surtido había borrado y la caja completó con el surtidor. Todo se reprecia con
   * el motor de cotizaciones, igual que al crear el renglón; si el motor no puede, se usa el precio
   * del renglón (o el de su copia).
   *
   * ⛔ No valida existencia (MCP.3.16): la cajera tiene la mercancía en la mano.
   */
  async ajustarTrasRevision(
    trx: Knex.Transaction,
    orderId: string,
    plan: {
      /** `[MCP.46]` `mas`: la caja se queda con lo de más (sube por arriba de lo pedido; lo pedido sube también). */
      poner: Array<{ line_id: string; quantity: number; mas?: boolean }>;
      quitar: string[];
      reponer: Array<{ restore: PresalePickRestore; quantity: number }>;
    },
    reason: string,
  ): Promise<{ total_before: number; total_after: number }> {
    const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
    if (!order) throw new NotFoundException('Pedido no encontrado');
    if (order.status !== 'confirmed') {
      throw new ConflictException(`El pedido está ${order.status}: ya no se ajusta desde la caja.`);
    }
    if (!order.requested_delivery_date) {
      throw new ConflictException('Sólo los pedidos de preventa se ajustan desde la caja.');
    }
    const totalBefore = Number(order.total);
    type Renglon = {
      id: string; product_id: string; quantity: string | number; requested_quantity: string | number | null;
      qty_unit: string | null; unit_price: string | number; tax_rate: string | number; discount_percent: string | number;
      source_warehouse_id: string | null; line_number: string | number;
    };
    const lines = (await trx('commercial.order_lines').where({ order_id: orderId })) as Renglon[];
    const porId = new Map<string, Renglon>(lines.map((l) => [l.id, l]));
    for (const id of [...plan.quitar, ...plan.poner.map((p) => p.line_id)]) {
      if (!porId.has(id)) throw new BadRequestException('Renglón ajeno al pedido.');
    }
    if (lines.length - plan.quitar.length + plan.reponer.length <= 0) {
      throw new BadRequestException('El pedido quedaría sin renglones.');
    }
    const precio = async (
      warehouseId: string, productId: string, quantity: number, qtyUnit: string | null,
      discount: number, unitPrice: number, taxRate: number,
    ) => {
      const motor = await this.tarificarConMotor(trx, warehouseId, productId, quantity, qtyUnit, discount);
      if (motor) return motor;
      const lineSubtotal = +(quantity * unitPrice * (1 - discount)).toFixed(2);
      const lineTax = +(lineSubtotal * taxRate).toFixed(2);
      return { unit_price: unitPrice, tax_rate: taxRate, line_subtotal: lineSubtotal, line_tax: lineTax, line_total: +(lineSubtotal + lineTax).toFixed(2), erp_gross_total: null };
    };

    if (plan.quitar.length) {
      await trx('commercial.order_lines').where({ order_id: orderId }).whereIn('id', plan.quitar).delete();
    }
    for (const r of plan.poner) {
      const line = porId.get(r.line_id) as Renglon;
      const quantity = Number(r.quantity);
      const tope = line.requested_quantity == null ? Number(line.quantity) : Math.max(Number(line.requested_quantity), Number(line.quantity));
      if (!(quantity > 0) || (quantity > tope + 1e-6 && !r.mas)) {
        throw new BadRequestException('La caja no puede dejar más de lo que pidió el vendedor.');
      }
      const discount = Number(line.discount_percent) || 0;
      const p = await precio(line.source_warehouse_id ?? order.warehouse_id, line.product_id, quantity, line.qty_unit, discount, Number(line.unit_price), Number(line.tax_rate));
      await trx('commercial.order_lines').where({ id: line.id }).update({
        quantity, unit_price: p.unit_price, tax_rate: p.tax_rate, line_subtotal: p.line_subtotal,
        line_tax: p.line_tax, line_total: p.line_total, erp_gross_total: p.erp_gross_total,
        // [MCP.46] Lo que el cliente se quedó de más pasa a ser lo pedido de ese renglón.
        ...(r.mas && quantity > tope + 1e-6 ? { requested_quantity: quantity } : {}),
      });
    }
    let siguiente = lines.reduce((mx, l) => Math.max(mx, Number(l.line_number) || 0), 0);
    for (const r of plan.reponer) {
      const c = r.restore;
      const quantity = Number(r.quantity);
      if (!(quantity > 0) || quantity > Number(c.quantity) + 1e-6) {
        throw new BadRequestException('La caja no puede reponer más de lo que pidió el vendedor.');
      }
      const discount = Number(c.discount_percent) || 0;
      const p = await precio(c.source_warehouse_id ?? order.warehouse_id, c.product_id, quantity, c.qty_unit, discount, Number(c.unit_price), Number(c.tax_rate));
      siguiente += 1;
      await trx('commercial.order_lines').insert({
        tenant_id: trx.raw('public.current_tenant_id()'),
        order_id: orderId,
        product_id: c.product_id,
        source_warehouse_id: c.source_warehouse_id,
        line_number: siguiente,
        quantity,
        // Lo que pidió el vendedor, no lo que se repuso: el renglón sigue describiendo el pedido.
        requested_quantity: Number(c.quantity),
        unit_price: p.unit_price,
        tax_rate: p.tax_rate,
        discount_percent: discount,
        line_subtotal: p.line_subtotal,
        line_tax: p.line_tax,
        line_total: p.line_total,
        erp_gross_total: p.erp_gross_total,
        notes: c.notes,
        qty_unit: c.qty_unit,
        qty_factor: c.qty_factor,
        qty_factor_source: c.qty_factor_source,
      });
    }
    await this.recalcOrderTotals(trx, orderId);
    await this.recordHistory(trx, orderId, 'confirmed', 'confirmed', reason);
    const after = await trx('commercial.orders').where({ id: orderId }).first('total');
    return { total_before: totalBefore, total_after: Number(after?.total ?? 0) };
  }

  /**
   * `[MCP.13]` La escalera de unidades (con precio de lista) de unos SKUs en la sucursal de un
   * almacén. Es la misma lectura con la que se tarifa: lo que ve el surtidor es lo que se cobra.
   * Sin `kepler_code` en el almacén → vacía (no se inventa sucursal).
   */
  async escalerasDeAlmacen(trx: Knex | Knex.Transaction, warehouseId: string, skus: string[]): Promise<Map<string, Ladder>> {
    const wh = await trx('commercial.warehouses').where({ id: warehouseId }).first('kepler_code');
    const branch = String(wh?.kepler_code ?? '').trim();
    if (!branch || !skus.length) return new Map();
    return this.quotePricing.ladders(trx, branch, skus);
  }

  /**
   * `[MCP.13]` Agrega al pedido de preventa los productos que el surtidor puso en lugar de lo que
   * no hubo, en la transacción del cierre del surtido. Cada uno se tarifa con el motor de Kepler de
   * la sucursal del pedido —SU precio, no el del original (decisión de David, 2026-11-04)—; si el
   * motor no puede tarificarlo, se rechaza: un renglón sin precio de Kepler no se cobra a ojo.
   *
   * No recalcula el total: lo hace quien llama al final (`recortarTrasSurtido`), una sola vez.
   */
  /** `[MCP.46]` Recalcula el total del pedido y lo devuelve (la caja lo usa después de agregar sustitutos). */
  async recalcularTotalEnTrx(trx: Knex.Transaction, orderId: string): Promise<number> {
    await this.recalcOrderTotals(trx, orderId);
    const o = await trx('commercial.orders').where({ id: orderId }).first('total');
    return Number(o?.total ?? 0);
  }

  async agregarSustitutos(
    trx: Knex.Transaction,
    orderId: string,
    // [MCP.17] `notes` propia cuando es el mismo producto en otra unidad (no es «en lugar de» otro).
    items: Array<{ product_id: string; quantity: number; qty_unit: string; qty_factor: number; for_product_name: string; notes?: string }>,
  ): Promise<Array<{ line_id: string; product_id: string; line_total: number }>> {
    if (!items.length) return [];
    const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
    if (!order) throw new NotFoundException('Pedido no encontrado');
    if (order.status !== 'confirmed' || !order.requested_delivery_date) {
      throw new ConflictException('Sólo a un pedido de preventa confirmado se le cambian productos al surtir.');
    }
    const ultimo = await trx('commercial.order_lines').where({ order_id: orderId }).max('line_number as mx').first();
    let siguiente = Number(ultimo?.mx) || 0;
    const out: Array<{ line_id: string; product_id: string; line_total: number }> = [];
    for (const it of items) {
      const quantity = +(Number(it.quantity) * Number(it.qty_factor)).toFixed(4);
      const p = await this.tarificarConMotor(trx, order.warehouse_id, it.product_id, quantity, it.qty_unit, 0);
      if (!p) {
        // [MCP.77] Lo agregado en caja no va en lugar de nada.
        throw new BadRequestException(it.for_product_name
          ? `El producto que pusiste en lugar de «${it.for_product_name}» no tiene precio en Kepler para esta sucursal: elige otro.`
          : `Un producto que agregaste no tiene precio en Kepler para esta sucursal: elige otro.`);
      }
      siguiente += 1;
      const [fila] = await trx('commercial.order_lines')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          order_id: orderId,
          product_id: it.product_id,
          source_warehouse_id: null,
          line_number: siguiente,
          quantity,
          // Lo que se puso es lo «pedido» de este renglón: la caja lo revisa contra eso.
          requested_quantity: quantity,
          unit_price: p.unit_price,
          tax_rate: p.tax_rate,
          discount_percent: 0,
          line_subtotal: p.line_subtotal,
          line_tax: p.line_tax,
          line_total: p.line_total,
          erp_gross_total: p.erp_gross_total,
          notes: (it.notes ?? `En lugar de «${it.for_product_name}» (no hubo al surtir)`).slice(0, 500),
          qty_unit: it.qty_unit,
          qty_factor: it.qty_factor,
          qty_factor_source: it.qty_factor > 1 ? 'kepler_ladder' : 'captura_directa',
        })
        .returning(['id']);
      out.push({ line_id: String((fila as { id: string }).id), product_id: it.product_id, line_total: p.line_total });
    }
    return out;
  }

  // ─────────────────────────────────────────────────────────────────
  // State machine
  // ─────────────────────────────────────────────────────────────────

  /**
   * draft → pending_approval
   * El CLIENTE confirma su pedido. Stock se reserva inmediatamente para
   * proteger inventario; el vendedor luego revisa y llama a `approve()`
   * para mover a `confirmed`.
   */
  async confirm(orderId: string) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    return this.tk.run(async (trx) => {
      const order = await this.requireDraft(trx, orderId);
      await this.enforceOrderOwnership(trx, order);

      const lines = await trx('commercial.order_lines')
        .where({ order_id: orderId })
        .orderBy('line_number');
      if (lines.length === 0)
        throw new ConflictException('Pedido sin líneas no puede confirmarse');

      // Preventa (pedido con fecha de entrega agendada): NO reservar stock — se
      // entrega después y el inventario se consume en el reparto (fulfill). Un
      // pedido sin fecha (portal/inmediato) sí reserva al confirmar.
      const isPreventa = !!order.requested_delivery_date;
      if (!isPreventa) {
        for (const line of lines) {
          await this.stock.reserve(trx, order.warehouse_id, line.product_id, Number(line.quantity), orderId);
        }
      }

      // Congelar la cantidad pedida por el cliente. A partir de acá el vendedor
      // solo puede recortar (quantity <= requested_quantity).
      await trx('commercial.order_lines')
        .where({ order_id: orderId })
        .whereNull('requested_quantity')
        .update({ requested_quantity: trx.raw('quantity') });

      const [updated] = await trx('commercial.orders')
        .where({ id: orderId })
        .update({
          status: 'pending_approval',
          pending_approval_at: trx.fn.now(),
          updated_at: trx.fn.now(),
          updated_by: this.tenantCtx.get()?.userId || null,
        })
        .returning('*');

      await this.recordHistory(trx, orderId, 'draft', 'pending_approval', null);

      // La alert "order_confirmed" la disparamos cuando el vendedor apruebe.
      // Aquí solo emitimos large_order (señal interna de monitoreo de tamaños).
      const tenantId = this.tenantCtx.requireTenantId();
      const customer = await trx('commercial.customers')
        .where({ id: order.customer_id })
        .select('name')
        .first();
      const customerName = customer?.name || order.customer_id;
      const total = Number(updated.total);

      this.alerts.emitLargeOrder(tenantId, {
        order_id: orderId,
        code: updated.code,
        customer_id: order.customer_id,
        customer_name: customerName,
        total,
      });

      this.notifyCustomer(
        order.customer_id,
        orderId,
        'Pedido recibido',
        `Recibimos tu pedido ${updated.code}. Te avisamos cuando se confirme.`,
      );

      return updated;
    });
  }

  /**
   * pending_approval → confirmed
   * El VENDEDOR aprueba el pedido del cliente. Sin cambio de inventario
   * (stock ya estaba reservado desde el confirm del cliente).
   */
  async approve(orderId: string) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    return this.tk.run(async (trx) => {
      // FOR UPDATE (Fix #4): bloqueo del pedido para serializar la transición.
      const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      if (order.status !== 'pending_approval') {
        throw new ConflictException(
          `Solo se puede aprobar desde 'pending_approval'. Estado actual: '${order.status}'`,
        );
      }

      const [updated] = await trx('commercial.orders')
        .where({ id: orderId })
        .update({
          status: 'confirmed',
          confirmed_at: trx.fn.now(),
          updated_at: trx.fn.now(),
          updated_by: this.tenantCtx.get()?.userId || null,
        })
        .returning('*');

      await this.recordHistory(trx, orderId, 'pending_approval', 'confirmed', null);

      const tenantId = this.tenantCtx.requireTenantId();
      const customer = await trx('commercial.customers')
        .where({ id: order.customer_id })
        .select('name')
        .first();
      const customerName = customer?.name || order.customer_id;
      const total = Number(updated.total);

      this.alerts.emitOrderConfirmed(tenantId, {
        order_id: orderId,
        code: updated.code,
        customer_id: order.customer_id,
        customer_name: customerName,
        total,
      });

      this.notifyCustomer(
        order.customer_id,
        orderId,
        'Pedido confirmado ✓',
        `Tu pedido ${updated.code} fue confirmado y está en proceso.`,
      );

      // [VEC.4] Y el aviso a la SUCURSAL que lo tiene que armar. Va en los DOS caminos que
      // llegan a `confirmed` (`place` del campo y `approve` del escritorio) porque los dos
      // meten el pedido al pool: avisar sólo en uno dejaría pedidos visibles para surtir que
      // nunca avisaron a nadie, y esa discrepancia no se nota hasta que falta mercancía.
      await this.avisarSucursal(trx, updated, customerName);

      return updated;
    });
  }

  /**
   * "Tomar pedido en campo" (preventa): el vendedor arma el pedido y lo deja
   * `confirmed` en UNA transacción atómica e idempotente. Equivale a
   * updateDraft(fecha) + confirm + approve, pero sin los 3 round-trips ni el
   * riesgo de quedar a medias (un fallo de red dejaba el pedido en
   * `pending_approval` y el reintento moría en "solo desde draft").
   *
   * Avanza lo que falte e ignora lo ya hecho:
   *   - draft            → confirmed (camino normal)
   *   - pending_approval → confirmed (reintento tras un place a medias)
   *   - confirmed        → no-op (reintento por red; la trx previa ya aplicó)
   *   - fulfilled/cancelled → 409
   *
   * Stock: la preventa (con fecha de entrega) NO reserva — se consume en el
   * reparto (fulfill), igual que confirm(). Sin fecha sí reserva al confirmar.
   */
  async place(orderId: string, dto: UpdateOrderDraftDto = {}) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    // [DN.8] El paso 2 del registro corre después del commit, en otra transacción: se lleva el tenant
    // explícito (no depende del contexto de la petición, que ya habrá respondido).
    const tenantId = this.tenantCtx.requireTenantId();
    // (`as`: se asigna dentro del callback y TS no sigue esa asignación; sin esto lo estrecha a `null`.)
    let registro = null as { root: string | null; marcadas: number } | null;
    const tomado = await this.tk.run(async (trx) => {
      const r = await this.placeEnTrx(trx, orderId, dto);
      registro = r.registro;
      return r.tomado;
    });
    // [DN.8] Paso 2, ya con el pedido confirmado y el candado suelto.
    if (registro?.root && registro.marcadas > 0) this.completarRegistroDespues(tenantId, registro.root);
    return tomado;
  }

  /**
   * `[MCP.34]` **Pasar a venta**: la cotización del vendedor se vuelve un pedido de preventa confirmado, en UNA
   * transacción: bloquea la cotización (`FOR UPDATE`), arma el borrador con sus renglones en la unidad cotizada
   * (el precio lo pone el motor del pedido: el de HOY, decisión de David), lo confirma con el día elegido y deja
   * la cotización `accepted` + `order_id` (el linaje que el esquema ya preveía).
   *
   * - **Idempotente:** si la cotización ya tiene pedido, devuelve ése (`ya_existia`). Dos toques, o una respuesta
   *   perdida sin señal, no hacen dos pedidos: el segundo espera el candado y encuentra el `order_id`.
   * - **`dry_run`:** hace TODO y deshace la transacción al final. Así la pantalla enseña el total REAL del pedido
   *   («cotizaste $X, hoy es $Y») sin guardar nada ni gastar folio (la secuencia también se deshace).
   */
  async pasarCotizacionAVenta(quoteId: string, body: { requested_delivery_date?: unknown; dry_run?: unknown } = {}): Promise<PasoAVenta> {
    if (!UUID_REGEX.test(quoteId)) throw new BadRequestException('quoteId inválido');
    const dryRun = body?.dry_run === true;
    let fecha: string;
    try {
      fecha = fechaDeEntregaNueva(body?.requested_delivery_date, relojMx(new Date()).fecha);
    } catch (e) {
      if (e instanceof FechaDeEntregaInvalida) throw new BadRequestException(e.message);
      throw e;
    }
    const tenantId = this.tenantCtx.requireTenantId();
    // (`as`: se asigna dentro del callback y TS no sigue esa asignación; igual que en `place`.)
    let registro = null as { root: string | null; marcadas: number } | null;
    let paso: PasoAVenta;
    try {
      paso = await this.tk.run(async (trx): Promise<PasoAVenta> => {
        const userId = this.requireUserId();
        const q = (await trx('commercial.quotes')
          .where({ id: quoteId })
          .whereNull('deleted_at')
          .forUpdate()
          .first('id', 'code', 'status', 'origin', 'user_id', 'customer_id', 'warehouse_id', 'order_id', 'total')) as
          | (CotizacionParaVenta & { total: string | number | null })
          | undefined;
        const no = motivoParaNoPasar(q ?? null, userId);
        if (no) throw httpDeNoSePasa(no);
        const cot = q as CotizacionParaVenta & { total: string | number | null };
        const totalCotizado = Number(cot.total) || 0;

        if (cot.order_id) {
          const o = (await trx('commercial.orders')
            .where({ id: cot.order_id })
            .first('code', 'total', trx.raw(`to_char(requested_delivery_date, 'YYYY-MM-DD') AS dia`))) as
            | { code: string; total: string | number; dia: string | null }
            | undefined;
          return {
            quote_id: cot.id, quote_code: cot.code, quote_total: totalCotizado,
            order_id: cot.order_id, order_code: o?.code ?? null, order_total: o ? Number(o.total) || 0 : null,
            requested_delivery_date: o?.dia ?? null, sin_producto: [], ya_existia: true, dry_run: dryRun,
          };
        }

        const ls = (await trx('commercial.quote_lines')
          .where({ quote_id: cot.id })
          .orderBy('line_number', 'asc')
          .select('product_id', 'requested_text', 'quantity', 'qty_unit', 'qty_factor', 'parent_line_number')) as Array<
          Omit<RenglonDeCotizacion, 'product_name'>
        >;
        const { renglones, sinProducto } = renglonesParaPedido(ls.map((l) => ({ ...l, product_name: null })));
        if (!renglones.length) throw new BadRequestException('La cotización no tiene productos del catálogo que se puedan pedir.');

        const draft = await this.createDraftEnTrx(trx, {
          customer_id: cot.customer_id as string,
          warehouse_id: cot.warehouse_id as string,
          delivery_type: 'route',
          requested_delivery_date: fecha,
        });
        for (const rn of renglones) await this.addLineEnTrx(trx, draft.id, rn);
        const placed = await this.placeEnTrx(trx, draft.id, { requested_delivery_date: fecha });
        const o = (await trx('commercial.orders').where({ id: draft.id }).first('code', 'total')) as { code: string; total: string | number } | undefined;
        const armado: PasoAVenta = {
          quote_id: cot.id, quote_code: cot.code, quote_total: totalCotizado,
          order_id: draft.id, order_code: o?.code ?? draft.code ?? null, order_total: Number(o?.total) || 0,
          requested_delivery_date: fecha, sin_producto: sinProducto, ya_existia: false, dry_run: dryRun,
        };
        // La vista previa deshace TODO (pedido, renglones, folio): sale por la excepción y `knex.transaction` hace rollback.
        if (dryRun) throw new VistaPreviaDeVenta(armado);

        await trx('commercial.quotes')
          .where({ id: cot.id })
          .update({ status: 'accepted', accepted_at: trx.fn.now(), order_id: draft.id, updated_at: trx.fn.now(), updated_by: userId });
        registro = placed.registro;
        return armado;
      });
    } catch (e) {
      if (e instanceof VistaPreviaDeVenta) return e.paso;
      throw e;
    }
    // [DN.8] Paso 2 del registro para Compras, ya con el candado suelto (igual que `place`).
    if (registro?.root && registro.marcadas > 0) this.completarRegistroDespues(tenantId, registro.root);
    return paso;
  }

  /**
   * `[MCP.21]` El cuerpo de `place` dentro de una transacción ajena. Devuelve también lo registrado para
   * Compras: el paso 2 (`completarRegistroDespues`) lo corre quien llama, DESPUÉS del commit.
   */
  async placeEnTrx(
    trx: Knex.Transaction,
    orderId: string,
    dto: UpdateOrderDraftDto = {},
  ): Promise<{ tomado: PedidoEscrito; registro: { root: string | null; marcadas: number } | null }> {
    let registro = null as { root: string | null; marcadas: number } | null;
    const tomado = await (async () => {
      // FOR UPDATE (Fix #4): bloqueo del pedido → evita doble reserva de stock si
      // el device reintenta place (o el vendedor da doble-tap) de forma solapada.
      const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, order);

      if (order.status === 'confirmed') return order; // idempotente: ya tomado
      if (order.status === 'fulfilled')
        throw new ConflictException('Pedido ya entregado');
      if (order.status === 'cancelled')
        throw new ConflictException('Pedido cancelado no se puede tomar');

      const userId = this.tenantCtx.get()?.userId || null;

      // Header (fecha de entrega / notes / delivery_type): solo editable en draft.
      if (order.status === 'draft') {
        const patch: Record<string, any> = {};
        // [MCP.3.15] Las indicaciones al surtidor: sólo espacios = sin indicaciones.
        if (dto.notes !== undefined) patch.notes = (typeof dto.notes === 'string' ? dto.notes.trim() : '') || null;
        if (dto.delivery_type !== undefined) {
          if (!['route', 'long_trip'].includes(dto.delivery_type))
            throw new BadRequestException(`delivery_type inválido: ${dto.delivery_type}`);
          patch.delivery_type = dto.delivery_type;
        }
        if (dto.requested_delivery_date !== undefined) {
          const d = dto.requested_delivery_date || null;
          if (d && !DATE_REGEX.test(d))
            throw new BadRequestException('requested_delivery_date debe ser YYYY-MM-DD');
          patch.requested_delivery_date = d;
        }
        if (Object.keys(patch).length) {
          await trx('commercial.orders').where({ id: orderId }).update(patch);
          Object.assign(order, patch);
        }
      }

      // [DN.8] La raíz del grupo ANTES de separar: a una parte reabierta `separarPorSucursal` le cambia
      // `group_id`, y lo registrado para Compras tiene que seguir contando en el grupo original.
      const raizAntes: string = order.group_id ?? order.id;

      // [MCP.3.13] Pedido agrupado: los renglones que se surten en OTRA sucursal de la zona se
      // mueven a su parte (otro pedido de esa sucursal, mismo grupo) y cada parte se toma igual que
      // el principal. Sólo en borrador; en el mismo lock: un reintento ya ve el pedido confirmado.
      const partes = order.status === 'draft' ? await this.separarPorSucursal(trx, order, userId) : [];

      const updated = await this.tomarEnCampo(trx, order, userId, { avisarCliente: true, partes: partes.length });
      for (const parte of partes) {
        await this.tomarEnCampo(trx, parte, userId, { avisarCliente: false, partes: 0 });
      }
      // [DN.8] Paso 1 del registro para Compras: la marca de cada renglón, en esta misma transacción.
      registro = await this.marcarParaCompras(trx, order, [order.id, ...partes.map((p) => p.id)], userId, dto.client_build, raizAntes);
      return partes.length ? { ...updated, group_parts: partes.length + 1 } : updated;
    })();
    return { tomado, registro };
  }

  /**
   * `[DN.8]` (ADR-115) Paso 1 del registro de lo que el cliente pidió y puede no haber: una marca
   * `pendiente` por renglón del grupo (principal y partes), dentro de la transacción de `place()`.
   *
   * Sólo la preventa por ruta de la app del vendedor (`esTomaDelVendedor`, con fecha de entrega y
   * `delivery_type = 'route'`), en línea o sincronizada sin conexión (el mismo `place`). La entrega a
   * domicilio, el portal, la televenta y el asistente quedan fuera (anexo A §6).
   *
   * ⛔ Nunca hace fallar el agendado: va en SAVEPOINT y su error sólo se registra en el log. Un pedido
   * sin marcas es un hueco que la métrica declara (por versión de la app), no un pedido perdido.
   */
  private async marcarParaCompras(
    trx: Knex.Transaction,
    order: PedidoFila,
    orderIds: string[],
    userId: string | null,
    clientBuild: unknown,
    raizRespaldo: string,
  ): Promise<{ root: string | null; marcadas: number } | null> {
    if (!order.requested_delivery_date || order.delivery_type !== 'route') return null;
    if (!(await this.esTomaDelVendedor(trx))) return null;
    try {
      return await trx.transaction((sp) =>
        marcarAlAgendar(sp, orderIds, { userId, clientBuild: marcaDeVersion(clientBuild), raizRespaldo }));
    } catch (e) {
      this.logger.error(`[DN.8] no se registró lo agendado en ${order.code} para Compras: ${(e as Error).message}`);
      return null;
    }
  }

  /**
   * `[DN.8]` Paso 2, sin esperar: completa la existencia de las marcas del grupo en otra transacción.
   * Si falla o el proceso muere, las marcas siguen `pendiente` y el barrido las declara `sin_dato`.
   */
  private completarRegistroDespues(tenantId: string, rootOrderId: string): void {
    // `Promise.resolve().then(…)`: ni un error síncrono de `tk.run` puede salir de aquí hacia `place()`.
    void Promise.resolve()
      .then(() => this.tk.run(tenantId, (trx) => completarRegistro(trx, rootOrderId)))
      .then((r) => {
        if (r.negadas || r.sinDato) {
          this.logger.log(`[DN.8] raíz ${rootOrderId}: ${r.negadas} sin existencia y ${r.sinDato} sin dato de ${r.completadas} renglones`);
        }
      })
      .catch((e: unknown) =>
        this.logger.warn(`[DN.8] no se completó el registro de la raíz ${rootOrderId}; el barrido lo declarará sin_dato: ${(e as Error)?.message}`));
  }

  /**
   * `[MCP.3.13]` Separa el pedido por sucursal de surtido. Devuelve las partes nuevas (en borrador).
   *
   *  · Renglones con `source_warehouse_id` de otra sucursal → una parte por sucursal: un pedido nuevo
   *    con el mismo encabezado, `warehouse_id` = esa sucursal y `group_id` = el principal. Los
   *    renglones se MUEVEN (conservan su precio, que ya era el de esa sucursal).
   *  · Si el principal se queda sin renglones propios (todo se pidió de otras sucursales), no se deja
   *    un pedido vacío: el principal toma la sucursal de la primera parte.
   *  · El principal se apunta a sí mismo (`group_id = id`) cuando tiene partes.
   */
  private async separarPorSucursal(
    trx: Knex.Transaction,
    order: PedidoFila,
    userId: string | null,
  ): Promise<PedidoFila[]> {
    const lineas = (await trx('commercial.order_lines').where({ order_id: order.id }).orderBy('line_number')) as RenglonFila[];
    const ajena = (l: RenglonFila): l is RenglonFila & { source_warehouse_id: string } =>
      !!l.source_warehouse_id && l.source_warehouse_id !== order.warehouse_id;
    const porSucursal = new Map<string, RenglonFila[]>();
    for (const l of lineas) if (ajena(l)) porSucursal.set(l.source_warehouse_id, [...(porSucursal.get(l.source_warehouse_id) ?? []), l]);
    if (!porSucursal.size) return [];

    if (!lineas.some((l) => !ajena(l))) {
      const [primera] = porSucursal.keys();
      await trx('commercial.orders').where({ id: order.id }).update({ warehouse_id: primera, updated_at: trx.fn.now(), updated_by: userId });
      order.warehouse_id = primera;
      porSucursal.delete(primera);
      if (!porSucursal.size) return [];
    }

    await trx('commercial.orders').where({ id: order.id }).update({ group_id: order.id });
    order.group_id = order.id;

    const partes: PedidoFila[] = [];
    for (const [warehouseId, ls] of porSucursal) {
      const code = await this.nextCode(trx);
      const [parte] = await trx('commercial.orders')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          code,
          group_id: order.id,
          customer_id: order.customer_id,
          user_id: order.user_id,
          warehouse_id: warehouseId,
          price_list_id: order.price_list_id,
          route_id: order.route_id,
          status: 'draft',
          payment_method: order.payment_method || 'cash',
          delivery_type: order.delivery_type,
          requested_delivery_date: order.requested_delivery_date,
          delivery_address: order.delivery_address ? JSON.stringify(order.delivery_address) : null,
          delivery_channel: order.delivery_channel || null,
          subtotal: 0,
          tax_total: 0,
          total: 0,
          paid_amount: 0,
          balance_due: 0,
          currency: order.currency || 'MXN',
          notes: order.notes || null,
          created_by: userId,
        })
        .returning('*') as PedidoFila[];
      await this.recordHistory(trx, parte.id, null, 'draft', `parte de ${order.code}`);
      let n = 0;
      for (const l of ls) {
        n += 1;
        await trx('commercial.order_lines').where({ id: l.id }).update({ order_id: parte.id, line_number: n });
      }
      await this.recalcOrderTotals(trx, parte.id);
      partes.push(parte);
    }

    // Los renglones que se quedan se renumeran 1..n (hacia abajo: nunca chocan con el UNIQUE).
    const propias = (await trx('commercial.order_lines').where({ order_id: order.id }).orderBy('line_number')) as RenglonFila[];
    for (let i = 0; i < propias.length; i++) {
      if (Number(propias[i].line_number) !== i + 1) {
        await trx('commercial.order_lines').where({ id: propias[i].id }).update({ line_number: i + 1 });
      }
    }
    await this.recalcOrderTotals(trx, order.id);
    return partes;
  }

  /**
   * Los pasos de `place()` que llevan UN pedido de borrador a confirmado (reserva si no es preventa,
   * cantidad pedida congelada, historial, señales y aviso a su sucursal). `[MCP.3.13]` Corre para el
   * principal y para cada parte; al cliente se le avisa una vez, por el principal.
   */
  private async tomarEnCampo(
    trx: Knex.Transaction,
    order: PedidoFila,
    userId: string | null,
    opts: { avisarCliente: boolean; partes: number },
  ): Promise<PedidoFila & { total: number | string }> {
      const orderId: string = order.id;
      const lines = await trx('commercial.order_lines')
        .where({ order_id: orderId })
        .orderBy('line_number');
      if (lines.length === 0)
        throw new ConflictException('Pedido sin líneas no puede confirmarse');

      const isPreventa = !!order.requested_delivery_date;

      // Paso draft → pending_approval (reserva si no es preventa, congela qty).
      // Si ya entró en pending_approval, este paso ya se hizo en el confirm previo.
      if (order.status === 'draft') {
        if (!isPreventa) {
          for (const line of lines) {
            await this.stock.reserve(trx, order.warehouse_id, line.product_id, Number(line.quantity), orderId);
          }
        }
        await trx('commercial.order_lines')
          .where({ order_id: orderId })
          .whereNull('requested_quantity')
          .update({ requested_quantity: trx.raw('quantity') });
        await this.recordHistory(trx, orderId, 'draft', 'pending_approval', null);
      }

      const [updated] = await trx('commercial.orders')
        .where({ id: orderId })
        .update({
          status: 'confirmed',
          pending_approval_at: order.pending_approval_at || trx.fn.now(),
          confirmed_at: trx.fn.now(),
          updated_at: trx.fn.now(),
          updated_by: userId,
        })
        .returning('*');

      await this.recordHistory(trx, orderId, 'pending_approval', 'confirmed', 'preventa: tomada en campo');

      // Mismas señales que confirm() + approve() juntas.
      const tenantId = this.tenantCtx.requireTenantId();
      const customer = await trx('commercial.customers')
        .where({ id: order.customer_id })
        .select('name')
        .first();
      const customerName = customer?.name || order.customer_id;
      const total = Number(updated.total);

      this.alerts.emitLargeOrder(tenantId, {
        order_id: orderId, code: updated.code, customer_id: order.customer_id, customer_name: customerName, total,
      });
      this.alerts.emitOrderConfirmed(tenantId, {
        order_id: orderId, code: updated.code, customer_id: order.customer_id, customer_name: customerName, total,
      });
      if (opts.avisarCliente) {
        this.notifyCustomer(
          order.customer_id,
          orderId,
          'Pedido confirmado ✓',
          opts.partes
            ? `Tu pedido ${updated.code} fue confirmado y está en proceso. Se surte en ${opts.partes + 1} sucursales.`
            : `Tu pedido ${updated.code} fue confirmado y está en proceso.`,
        );
      }

      // [VEC.4] Y el aviso a la SUCURSAL que lo tiene que armar. Va en los DOS caminos que
      // llegan a `confirmed` (`place` del campo y `approve` del escritorio) porque los dos
      // meten el pedido al pool: avisar sólo en uno dejaría pedidos visibles para surtir que
      // nunca avisaron a nadie, y esa discrepancia no se nota hasta que falta mercancía.
      // [MCP.3.13] Cada parte avisa a SU sucursal: es un pedido de esa sucursal.
      await this.avisarSucursal(trx, updated, customerName);

      return updated;
  }

  /**
   * `[VEC.4]` Deja constancia de que una sucursal tiene un pedido por armar, y lo empuja en
   * vivo a su gente.
   *
   * ── Por qué una fila y no sólo el WebSocket ─────────────────────────────────────────
   * `emitOrderConfirmed` va a la room `tenant:<id>`: es **efímero y para todos**. Si nadie de
   * esa sucursal tiene la pantalla abierta en ese segundo, el aviso se evapora sin dejar
   * rastro; y a Morelia le llega el pedido de La Piedad. La fila es la memoria, el `emitTo`
   * dirigido es la inmediatez: ninguna reemplaza a la otra.
   *
   * ⚠️ **Nunca tira el pedido.** Un fallo acá (la tabla todavía sin migrar, por ejemplo) no
   * puede costar una venta ya tomada en campo: se registra y se sigue. Lo que se pierde es el
   * aviso, no el pedido — y el pedido igual aparece en el pool, que se deriva del estado.
   *
   * ⚠️ El `ON CONFLICT DO NOTHING` no es decorativo: `place()` es idempotente y el device
   * reintenta sin señal. Sin él, un reintento metería el mismo pedido tres veces en la bandeja.
   */
  private async avisarSucursal(
    trx: Knex.Transaction,
    order: { id: string; tenant_id: string; code: string; warehouse_id: string | null },
    customerName: string,
  ): Promise<void> {
    if (!order?.warehouse_id) return; // sin sucursal resuelta no hay a quién avisarle
    // [MCP.3.6] Un pedido levantado con la ruta EN CURSO no se avisa: le llega al surtidor dentro del
    // pedido global cuando el vendedor finaliza. Uno levantado DESPUÉS de finalizar cae en la tanda
    // «fuera de la ruta», que ya está para surtir: ése sí se avisa, pero lleva a Surtir (la tarjeta
    // de la tanda), no al pedido suelto, que la bandeja ya no muestra. Va en SAVEPOINT: si la tabla
    // todavía no existe, falla sólo la lectura y el aviso de siempre sale igual.
    let tanda: 'ruta' | 'fuera_de_ruta' | null = null;
    // [MCP.3.15] Pedido por pedido: no se pregunta por la ruta, el aviso sale siempre al momento.
    if (SURTIDO_DE_RUTA) try {
      tanda = await trx.transaction(async (sp) => {
        const { rows } = await sp.raw(
          `SELECT rd.kind
             FROM commercial.seller_route_days rd
             JOIN commercial.orders o ON o.id = ? AND o.tenant_id = rd.tenant_id AND o.user_id = rd.user_id
            WHERE rd.deleted_at IS NULL
              AND rd.finished_at IS NULL
              AND rd.work_date = (now() AT TIME ZONE 'America/Mexico_City')::date
            ORDER BY (rd.kind = 'ruta') DESC
            LIMIT 1`,
          [order.id],
        );
        return (rows[0]?.kind as 'ruta' | 'fuera_de_ruta' | undefined) ?? null;
      });
      if (tanda === 'ruta') return;
    } catch (e) {
      this.logger.warn(`[MCP.3.6] no se pudo saber si ${order.code} va en una ruta: ${(e as Error).message}`);
    }
    try {
      await trx.raw(
        `INSERT INTO commercial.order_notifications (tenant_id, order_id, warehouse_id, created_by)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (tenant_id, order_id) DO NOTHING`,
        [order.tenant_id, order.id, order.warehouse_id, this.tenantCtx.get()?.userId || null],
      );

      // Empuje en vivo, SÓLO a quien le toca. `emitTo` (room `u:<tenant>:<username>`) ya
      // existía desde la Fase C.4 y nadie lo usaba para esto.
      const { rows: gente } = await trx.raw(
        `SELECT DISTINCT u.username
           FROM identity.users u
           JOIN identity.role_permissions rp
             ON rp.role_name = u.role_name AND rp.deleted_at IS NULL
          WHERE u.tenant_id = ? AND u.activo AND u.deleted_at IS NULL
            -- [MCP.3] También por la CLAVE de sucursal de la ficha (warehouse_code): es la que
            -- usa el alcance (ScopeService) y la que de verdad tienen llena los surtidores; con
            -- sólo warehouse_id el aviso en vivo casi no le llegaba a nadie (medido 2026-10-13).
            AND (u.warehouse_id = ?
                 OR btrim(u.warehouse_code) IN (
                   SELECT btrim(w.code) FROM commercial.warehouses w WHERE w.id = ?
                   UNION SELECT btrim(w.kepler_code) FROM commercial.warehouses w
                    WHERE w.id = ? AND w.kepler_code IS NOT NULL))
            AND (rp.permissions ->> 'COMMERCIAL_PICKING_GESTIONAR') = 'true'`,
        [order.tenant_id, order.warehouse_id, order.warehouse_id, order.warehouse_id],
      );
      for (const g of gente) {
        this.alerts.emitTo(order.tenant_id, g.username, {
          type: 'order_to_pick',
          severity: 'info',
          title: tanda === 'fuera_de_ruta' ? 'Pedido fuera de la ruta' : 'Pedido por armar',
          message: `${order.code} — ${customerName}`,
          // [MCP.3] La campana navega a `data.route`: tocar el aviso abre el pedido para surtirlo.
          // [MCP.3.1] En Surtir (la pantalla donde aterriza el surtidor), no en otra aparte.
          data: {
            order_id: order.id, code: order.code, warehouse_id: order.warehouse_id,
            route: tanda === 'fuera_de_ruta' ? '/almacen/surtir' : `/almacen/surtir?pedido=${order.id}`,
          },
        });
      }
      // ⚠️ Medido 2026-10-06: sólo 1 de los 6 `almacenista` tiene `warehouse_id`, así que este
      // empuje alcanza a poca gente HOY. NO se "arregla" cayendo a tenant-wide — eso devolvería
      // el ruido que esta fase quita. La bandeja (que recorta con `ScopeService` y muestra todo
      // a quien no tiene alcance declarado) es la red de seguridad; asignarles sucursal a esas
      // 5 personas es trabajo humano, y queda declarado en vez de disimulado.
      if (!gente.length) {
        this.logger.warn(
          `[VEC.4] ${order.code}: nadie con warehouse_id=${order.warehouse_id} y permiso de surtir. ` +
            'Queda en la bandeja; en vivo no le llegó a nadie.',
        );
      }
    } catch (e) {
      this.logger.error(
        `[VEC.4] no se pudo avisar a la sucursal de ${order.code}: ${(e as Error).message}`,
      );
    }
  }

  /**
   * confirmed → fulfilled
   * Consume reservas como `sale`. Wrapper que abre su propio trx.
   *
   * A diferencia de `fulfillInTransaction()` (idempotente para hooks), este
   * endpoint REST valida estrictamente que el order esté en `confirmed` y
   * lanza 409 si no — para no enmascarar bugs de UI/cliente que disparen
   * fulfill en estados ilegales.
   */
  async fulfill(orderId: string) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');
    const order = await this.tk.run(async (trx) => {
      // `[MCP.40]` Candado ANTES del freno de la guía: cargar en una guía toma el mismo candado
      // (`LoadGuideService.cargar`). Sin él, un «Marcar entregado» que corre mientras se carga el
      // pedido no ve el renglón de la guía y lo deja `fulfilled` y cargado a la vez.
      const o = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
      if (!o) throw new NotFoundException(`Order ${orderId} no encontrada`);
      if (o.status !== 'confirmed') {
        throw new ConflictException(
          `Solo se puede fulfillar desde 'confirmed'. Estado actual: '${o.status}'`,
        );
      }
      await this.frenoGuiaDeCarga(trx, orderId);
      return this.fulfillInTransaction(trx, orderId);
    });
    await this.tryAutoInvoice(order); // FE.5 best-effort (fuera de la trx)
    return order;
  }

  /**
   * `[MCP.40]` Un pedido que va en una guía de carga de preventa se entrega en «Llevar» (`[MCP.6]`), no
   * con «Marcar entregado» ni con la entrega inmediata. Esas dos lo pasan a `fulfilled`, consumen
   * existencias e intentan facturarlo; la guía ya no podía registrar la entrega ni liquidarse.
   * Medido en el canario del 2026-12-11: PD-2026-03546, cargado en GDC-2026-00011, se marcó
   * «Entregado» desde Pendientes antes de entregarlo en su guía.
   * `cargado` → se entrega en la guía; `entregado` → ya se entregó, no se marca otra vez.
   * Una guía `cancelada` no frena, igual que en `LoadGuideService.renglonCargado`.
   * Quien llama ya tiene el candado del pedido (`FOR UPDATE`): cargar en una guía toma el mismo.
   * El mensaje lo leen la vendedora (Pendientes), la oficina (detalle del pedido) y el repartidor.
   */
  private async frenoGuiaDeCarga(trx: Knex.Transaction, orderId: string): Promise<void> {
    const enGuia = (await trx('commercial.load_guide_orders as lgo')
      .join('commercial.load_guides as g', function () {
        this.on('g.id', '=', 'lgo.guide_id').andOn('g.tenant_id', '=', 'lgo.tenant_id');
      })
      .where('lgo.order_id', orderId)
      .whereIn('lgo.status', [...ESTADOS_EN_GUIA])
      .whereNot('g.status', 'cancelada')
      .orderBy('lgo.added_at', 'desc')
      .first('lgo.status', 'g.folio', 'g.status as guide_status')) as
      | { status: string; folio: string; guide_status: string }
      | undefined;
    if (!enGuia) return;
    if (enGuia.status === 'entregado') {
      throw new ConflictException(`Este pedido ya se entregó en la guía ${enGuia.folio}: no se marca entregado otra vez.`);
    }
    throw new ConflictException(
      enGuia.guide_status === 'abierta'
        ? `Este pedido va en la guía ${enGuia.folio}, que todavía no se imprime: si no va a salir en ella, quítalo de la guía antes de marcarlo entregado.`
        : `Este pedido va en la guía ${enGuia.folio}: su entrega la registra el repartidor en «Llevar», con el documento de Kepler y lo que cobró.`,
    );
  }

  /**
   * V.5 — Autoventa "pedido al instante": fast-forward a `fulfilled` en UNA sola
   * transacción. El vendedor arma el pedido y lo entrega en el acto (vende de la
   * mercancía del camión), sin pasar por la aprobación en 2 tiempos.
   *
   * Acepta cualquier estado previo a la entrega y avanza lo que falte:
   *   - draft           → reserva stock + congela requested_quantity + confirmed → fulfilled
   *   - pending_approval → confirmed → fulfilled (stock ya reservado en el confirm)
   *   - confirmed        → fulfilled
   * Idempotente-ish: 409 si ya está fulfilled/cancelled.
   *
   * El consumo de inventario sale del almacén central (beta); la conciliación
   * real del camión vive en los tickets de carga/venta del cierre de ruta.
   */
  async deliverNow(orderId: string) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    const fulfilled = await this.tk.run(async (trx) => {
      // FOR UPDATE (Fix #4): bloqueo del pedido para serializar reserva+consumo.
      const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, order);
      if (order.status === 'fulfilled')
        throw new ConflictException('Pedido ya entregado');
      if (order.status === 'cancelled')
        throw new ConflictException('Pedido cancelado no se puede entregar');
      await this.frenoGuiaDeCarga(trx, orderId);

      const userId = this.tenantCtx.get()?.userId || null;

      if (order.status === 'draft') {
        const lines = await trx('commercial.order_lines')
          .where({ order_id: orderId })
          .orderBy('line_number');
        if (lines.length === 0)
          throw new ConflictException('Pedido sin líneas no puede entregarse');

        for (const line of lines) {
          await this.stock.reserve(trx, order.warehouse_id, line.product_id, Number(line.quantity), orderId);
        }
        await trx('commercial.order_lines')
          .where({ order_id: orderId })
          .whereNull('requested_quantity')
          .update({ requested_quantity: trx.raw('quantity') });

        await trx('commercial.orders')
          .where({ id: orderId })
          .update({
            status: 'confirmed',
            pending_approval_at: trx.fn.now(),
            confirmed_at: trx.fn.now(),
            updated_at: trx.fn.now(),
            updated_by: userId,
          });
        await this.recordHistory(trx, orderId, 'draft', 'confirmed', 'autoventa: entrega inmediata');
      } else if (order.status === 'pending_approval') {
        await trx('commercial.orders')
          .where({ id: orderId })
          .update({
            status: 'confirmed',
            confirmed_at: trx.fn.now(),
            updated_at: trx.fn.now(),
            updated_by: userId,
          });
        await this.recordHistory(trx, orderId, 'pending_approval', 'confirmed', 'autoventa: entrega inmediata');
      }

      // Estado garantizado 'confirmed' → fulfillInTransaction consume y entrega.
      return this.fulfillInTransaction(trx, orderId);
    });
    await this.tryAutoInvoice(fulfilled); // FE.5 best-effort (fuera de la trx)
    return fulfilled;
  }

  /**
   * Fulfill ejecutado dentro de un trx EXISTENTE. Mismo efecto que `fulfill()`
   * pero reusa el trx del caller. Único uso conocido: hook
   * `LogisticsShipmentsService.close()` que dispara fulfill cuando se cierra
   * la última shipment del order (fix J.6.1 — antes hacía UPDATE pelado que
   * NO consumía stock ni registraba history ni emitía alerts).
   *
   * Validaciones: idempotente — si el order NO está `confirmed` (ej: ya estaba
   * fulfilled por otra shipment, o fue cancelado), retorna el order sin tocar.
   * Esto permite que el hook se ejecute sin romper transacciones por carrera.
   */
  async fulfillInTransaction(trx: any, orderId: string) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    // FOR UPDATE (Fix #4): bloqueo del pedido → el consumo de inventario no puede
    // ejecutarse dos veces en transacciones solapadas (doble decremento físico).
    const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
    if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);

    // Idempotencia para uso desde hooks: si no está confirmed, no-op.
    // (Llamadas directas via REST `POST /:id/fulfill` ya validaron status.)
    if (order.status !== 'confirmed') return order;

    const lines = await trx('commercial.order_lines').where({ order_id: orderId });

    const expiredHits: Array<{ product_id: string; quantity_from_expired: number }> = [];
    for (const line of lines) {
      const { expiredConsumed } = await this.stock.consume(
        trx,
        order.warehouse_id,
        line.product_id,
        Number(line.quantity),
        orderId,
      );
      if (expiredConsumed > 0)
        expiredHits.push({ product_id: line.product_id, quantity_from_expired: expiredConsumed });
    }

    const [updated] = await trx('commercial.orders')
      .where({ id: orderId })
      .update({
        status: 'fulfilled',
        fulfilled_at: trx.fn.now(),
        updated_at: trx.fn.now(),
        updated_by: this.tenantCtx.get()?.userId || null,
      })
      .returning('*');

    await this.recordHistory(trx, orderId, 'confirmed', 'fulfilled', null);

    const tenantId = this.tenantCtx.requireTenantId();
    const customer = await trx('commercial.customers')
      .where({ id: order.customer_id })
      .select('name')
      .first();
    this.alerts.emitOrderFulfilled(tenantId, {
      order_id: orderId,
      code: updated.code,
      customer_id: order.customer_id,
      customer_name: customer?.name || order.customer_id,
      total: Number(updated.total),
    });

    if (expiredHits.length) {
      this.alerts.emitSoldExpired(tenantId, {
        order_id: orderId,
        order_code: updated.code,
        customer_name: customer?.name || order.customer_id,
        items: expiredHits,
      });
    }

    return updated;
  }

  // ── FE.5: auto-factura al entregar (best-effort, idempotente por cfdi_uuid) ──
  /** Arma el CFDI nominativa desde pedido+cliente+líneas. null si el cliente no
   *  tiene datos fiscales completos (mostrador va al global de mostrador, FE.6). */
  private async buildInvoiceInput(orderId: string): Promise<IssueInvoiceInput | null> {
    return this.tk.run(async (trx) => {
      const order = await trx('commercial.orders').where({ id: orderId }).first();
      if (!order || order.status !== 'fulfilled' || order.cfdi_uuid) return null;
      const c = await trx('commercial.customers').where({ id: order.customer_id }).first();
      const cp = c?.billing_address?.zip || null;
      if (!c?.rfc || !c?.legal_name || !c?.regimen_fiscal || !c?.uso_cfdi || !cp) return null;
      const lines = await trx('commercial.order_lines as ol')
        .leftJoin('public.products as p', 'p.id', 'ol.product_id')
        .where('ol.order_id', orderId)
        .orderBy('ol.line_number')
        .select('ol.quantity', 'ol.unit_price', 'ol.tax_rate', 'p.nombre', 'p.sku');
      if (!lines.length) return null;
      const conceptos = lines.map((l: any) => {
        const tasa = Number(l.tax_rate ?? 0.16);
        return {
          descripcion: String(l.nombre || 'Producto'),
          cantidad: Number(l.quantity),
          valor_unitario: Number(l.unit_price),
          no_identificacion: l.sku || undefined,
          objeto_imp: tasa > 0 ? '02' : '01',
          tasa_iva: tasa,
        };
      });
      // FE.8 — cliente a crédito (payment_terms_days > 0) → PPD (lleva REP al cobrar);
      // contado → PUE. En PPD la forma de pago va '99' (por definir) hasta el REP.
      const isPPD = Number(c.payment_terms_days ?? 0) > 0;
      return {
        tipo: 'nominativa',
        order_id: orderId,
        forma_pago: isPPD ? '99' : (order.payment_method === 'cash' ? '01' : '99'),
        metodo_pago: isPPD ? 'PPD' : 'PUE',
        receptor: {
          rfc: c.rfc, nombre: c.legal_name, regimen_fiscal: c.regimen_fiscal,
          domicilio_cp: String(cp), uso_cfdi: c.uso_cfdi,
        },
        conceptos,
      } as IssueInvoiceInput;
    });
  }

  /**
   * Dispara la emisión del CFDI tras entregar. Best-effort: nunca rompe el fulfill.
   * FE.13 — si el cliente no tiene datos fiscales (input null) NO es error (va al
   * global de mostrador). Si el PAC falla con datos válidos, registra el error +
   * incrementa intentos en la orden (queda en la cola de contingencia).
   */
  private async tryAutoInvoice(order: any): Promise<void> {
    if (!this.invoiceIssuer || !order || order.status !== 'fulfilled' || order.cfdi_uuid) return;
    let input;
    try {
      input = await this.buildInvoiceInput(order.id);
    } catch {
      input = null;
    }
    if (!input) return; // mostrador → factura global (no es fallo)
    try {
      const tenantId = this.tenantCtx.requireTenantId();
      const res = await this.invoiceIssuer.issue(tenantId, input);
      if (res?.uuid) {
        await this.tk.run(async (trx) =>
          trx('commercial.orders').where({ id: order.id }).update({ cfdi_uuid: res.uuid, cfdi_error: null, updated_at: trx.fn.now() }));
        order.cfdi_uuid = res.uuid;
      }
    } catch (e: any) {
      const msg = String(e?.message || e).slice(0, 500);
      this.logger.warn(`Auto-factura best-effort falló (order ${order?.id}): ${msg}`);
      await this.tk.run(async (trx) =>
        trx('commercial.orders').where({ id: order.id }).update({
          cfdi_error: msg,
          cfdi_attempts: trx.raw('COALESCE(cfdi_attempts, 0) + 1'),
          cfdi_last_attempt_at: trx.fn.now(),
          updated_at: trx.fn.now(),
        })).catch(() => undefined);
    }
  }

  /**
   * FE.13 — Reintenta la auto-factura de los pedidos entregados que quedaron sin
   * CFDI pese a tener datos fiscales completos (el PAC falló, o los datos se
   * cargaron después de entregar). Idempotente (cfdi_uuid) + acotado por intentos.
   * Corre dentro de un scope de tenant (request o cron con CLS sintético).
   */
  async retryPendingInvoices(opts: { days?: number; limit?: number; maxAttempts?: number } = {}): Promise<{ attempted: number; invoiced: number; failed: number }> {
    if (!this.invoiceIssuer) return { attempted: 0, invoiced: 0, failed: 0 };
    const days = Math.min(Math.max(opts.days ?? 7, 1), 90);
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);
    const maxAttempts = Math.min(Math.max(opts.maxAttempts ?? 5, 1), 20);

    const ids: string[] = await this.tk.run(async (trx) =>
      trx('commercial.orders as o')
        .join('commercial.customers as c', 'c.id', 'o.customer_id')
        .where('o.status', 'fulfilled')
        .whereNull('o.cfdi_uuid')
        .whereRaw(`o.fulfilled_at >= now() - (? || ' days')::interval`, [days])
        .whereRaw('COALESCE(o.cfdi_attempts, 0) < ?', [maxAttempts])
        .whereNotNull('c.rfc').whereNotNull('c.legal_name')
        .whereNotNull('c.regimen_fiscal').whereNotNull('c.uso_cfdi')
        .whereRaw(`(c.billing_address->>'zip') IS NOT NULL`)
        .orderBy('o.fulfilled_at', 'asc')
        .limit(limit)
        .pluck('o.id'));

    let invoiced = 0, failed = 0;
    for (const id of ids) {
      const order = await this.tk.run(async (trx) => trx('commercial.orders').where({ id }).first());
      await this.tryAutoInvoice(order);
      if (order?.cfdi_uuid) invoiced++; else failed++;
    }
    if (ids.length) this.logger.log(`FE.13 retry: ${ids.length} intentos → ${invoiced} facturados, ${failed} pendientes`);
    return { attempted: ids.length, invoiced, failed };
  }

  /**
   * FE.13 — Reporte de contingencia: pedidos entregados SIN CFDI. Separa el "gap"
   * real (nominativa: tienen datos fiscales pero no se facturaron → revisar error)
   * del mostrador (van a la factura global del día, agrupados por día).
   */
  async invoiceReconciliation(opts: { days?: number } = {}) {
    const days = Math.min(Math.max(opts.days ?? 30, 1), 365);
    return this.tk.run(async (trx) => {
      const hasFiscal =
        `(c.rfc IS NOT NULL AND c.legal_name IS NOT NULL AND c.regimen_fiscal IS NOT NULL
          AND c.uso_cfdi IS NOT NULL AND (c.billing_address->>'zip') IS NOT NULL)`;
      const base = () =>
        trx('commercial.orders as o')
          .leftJoin('commercial.customers as c', 'c.id', 'o.customer_id')
          .where('o.status', 'fulfilled')
          .whereNull('o.cfdi_uuid')
          .whereRaw(`o.fulfilled_at >= now() - (? || ' days')::interval`, [days]);

      const pendingNominativa = await base()
        .whereRaw(hasFiscal)
        .select('o.id', 'o.code', 'o.customer_id', 'c.name as customer_name', 'o.total',
          'o.fulfilled_at', 'o.cfdi_attempts', 'o.cfdi_error', 'o.cfdi_last_attempt_at')
        .orderBy('o.fulfilled_at', 'asc')
        .limit(200);

      const pendingGlobalByDay = await base()
        .whereRaw(`NOT ${hasFiscal}`)
        .select(trx.raw(`(o.fulfilled_at AT TIME ZONE 'America/Mexico_City')::date as day`))
        .count('* as orders')
        .sum('o.total as total')
        .groupByRaw(`(o.fulfilled_at AT TIME ZONE 'America/Mexico_City')::date`)
        .orderBy('day', 'desc')
        .limit(90);

      return {
        days,
        pending_nominativa: pendingNominativa,
        pending_global_by_day: pendingGlobalByDay,
        counts: {
          nominativa: pendingNominativa.length,
          global_days: pendingGlobalByDay.length,
        },
      };
    });
  }

  /** FE.5 — emisión manual del CFDI de un pedido entregado (endpoint /:id/facturar). */
  async issueForOrder(orderId: string): Promise<IssueInvoiceResult> {
    if (!UUID_REGEX.test(orderId)) throw new BadRequestException('orderId inválido');
    if (!this.invoiceIssuer) throw new ServiceUnavailableException('Facturación no disponible (módulo fiscal apagado).');
    const order = await this.tk.run(async (trx) => trx('commercial.orders').where({ id: orderId }).first());
    if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
    if (order.status !== 'fulfilled') throw new ConflictException('Solo se factura un pedido entregado (fulfilled).');
    if (order.cfdi_uuid) throw new ConflictException(`El pedido ya tiene CFDI: ${order.cfdi_uuid}`);
    const input = await this.buildInvoiceInput(orderId);
    if (!input) throw new BadRequestException('El cliente no tiene datos fiscales completos (RFC, razón social, régimen fiscal, uso CFDI y CP en billing_address).');
    const tenantId = this.tenantCtx.requireTenantId();
    const res = await this.invoiceIssuer.issue(tenantId, input);
    if (!res?.uuid) throw new ServiceUnavailableException('El PAC no devolvió UUID.');
    await this.tk.run(async (trx) =>
      trx('commercial.orders').where({ id: orderId }).update({ cfdi_uuid: res.uuid, updated_at: trx.fn.now() }));
    return res;
  }

  // ── FE.7: self-service de facturación desde el Portal B2B ────────────────────

  /**
   * FE.7 — El CLIENTE (customer_b2b) factura SU propio pedido entregado desde el
   * portal. Ownership forzado (solo su pedido). Acepta datos fiscales opcionales
   * para capturarlos/actualizarlos sobre `commercial.customers` antes de timbrar
   * (self-service de "mis datos de facturación"). Idempotente por `cfdi_uuid`.
   *
   * Restringido a customer_b2b: los usuarios internos usan `/:id/facturar`
   * (FISCAL_FACTURAR_GESTIONAR) — así este endpoint scoped no es un bypass de ese
   * permiso administrativo.
   */
  async selfInvoiceOrder(
    orderId: string,
    fiscal?: { rfc?: string; legal_name?: string; regimen_fiscal?: string; uso_cfdi?: string; zip?: string },
  ): Promise<IssueInvoiceResult> {
    if (!UUID_REGEX.test(orderId)) throw new BadRequestException('orderId inválido');
    if (!this.invoiceIssuer) throw new ServiceUnavailableException('Facturación no disponible (módulo fiscal apagado).');
    const ctx = this.tenantCtx.get();
    if (ctx?.roleName !== 'customer_b2b') {
      throw new ForbiddenException('La auto-factura es solo para clientes del portal. Los internos usan facturación administrativa.');
    }
    if (fiscal?.rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(String(fiscal.rfc).toUpperCase())) {
      throw new BadRequestException('RFC inválido.');
    }
    if (fiscal?.zip && !/^\d{5}$/.test(String(fiscal.zip))) {
      throw new BadRequestException('CP inválido (5 dígitos).');
    }

    await this.tk.run(async (trx) => {
      const order = await trx('commercial.orders').where({ id: orderId }).first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, order);
      if (order.status !== 'fulfilled') throw new ConflictException('Solo se factura un pedido entregado (fulfilled).');
      if (order.cfdi_uuid) throw new ConflictException(`El pedido ya tiene CFDI: ${order.cfdi_uuid}`);

      if (fiscal && (fiscal.rfc || fiscal.legal_name || fiscal.regimen_fiscal || fiscal.uso_cfdi || fiscal.zip)) {
        const c = await trx('commercial.customers').where({ id: order.customer_id }).first();
        const patch: Record<string, any> = { updated_at: trx.fn.now() };
        if (fiscal.rfc) patch.rfc = String(fiscal.rfc).toUpperCase();
        if (fiscal.legal_name) patch.legal_name = String(fiscal.legal_name).trim();
        if (fiscal.regimen_fiscal) patch.regimen_fiscal = String(fiscal.regimen_fiscal).trim();
        if (fiscal.uso_cfdi) patch.uso_cfdi = String(fiscal.uso_cfdi).trim().toUpperCase();
        if (fiscal.zip) {
          const addr = c?.billing_address && typeof c.billing_address === 'object' ? c.billing_address : {};
          patch.billing_address = JSON.stringify({ ...addr, zip: String(fiscal.zip).trim() });
        }
        await trx('commercial.customers').where({ id: order.customer_id }).update(patch);
      }
    });

    const input = await this.buildInvoiceInput(orderId);
    if (!input) throw new BadRequestException('Faltan datos fiscales completos (RFC, razón social, régimen fiscal, uso CFDI y CP).');
    const tenantId = this.tenantCtx.requireTenantId();
    const res = await this.invoiceIssuer.issue(tenantId, input);
    if (!res?.uuid) throw new ServiceUnavailableException('El PAC no devolvió UUID.');
    await this.tk.run(async (trx) =>
      trx('commercial.orders').where({ id: orderId }).update({ cfdi_uuid: res.uuid, updated_at: trx.fn.now() }));
    return res;
  }

  /** FE.7 — UUID del CFDI del pedido, con ownership (customer_b2b solo el suyo). */
  private async requireOwnedCfdiUuid(orderId: string): Promise<string> {
    if (!UUID_REGEX.test(orderId)) throw new BadRequestException('orderId inválido');
    if (!this.invoiceIssuer) throw new ServiceUnavailableException('Facturación no disponible.');
    return this.tk.run(async (trx) => {
      const order = await trx('commercial.orders').where({ id: orderId }).select('customer_id', 'cfdi_uuid').first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, order);
      if (!order.cfdi_uuid) throw new NotFoundException('Este pedido no tiene CFDI emitido.');
      return order.cfdi_uuid as string;
    });
  }

  /** FE.7 — XML timbrado del pedido (descarga desde el portal). */
  async getCfdiXml(orderId: string): Promise<string> {
    const uuid = await this.requireOwnedCfdiUuid(orderId);
    const xml = await this.invoiceIssuer!.getXml(this.tenantCtx.requireTenantId(), uuid);
    if (!xml) throw new NotFoundException('XML del CFDI no disponible.');
    return xml;
  }

  /** FE.7 — PDF (base64) del pedido; el motor lo genera/cachea. */
  async getCfdiPdf(orderId: string): Promise<{ pdf_base64: string }> {
    const uuid = await this.requireOwnedCfdiUuid(orderId);
    const pdf = await this.invoiceIssuer!.getPdf(this.tenantCtx.requireTenantId(), uuid);
    if (!pdf) throw new NotFoundException('PDF del CFDI no disponible.');
    return { pdf_base64: pdf };
  }

  /**
   * FE.6 — Factura global de mostrador: agrega los pedidos ENTREGADOS de un día
   * cuyo cliente NO tiene datos fiscales completos (los nominativos ya los facturó
   * FE.5) en UN solo CFDI global (público en general). Idempotente: marca cada
   * pedido incluido con el UUID de la global (no se re-incluye). Trigger manual;
   * el cron queda diferido hasta verificar la emisión en vivo.
   */
  async issueDailyGlobal(dateStr?: string): Promise<{ issued: boolean; uuid?: string; count: number; total: number }> {
    if (!this.invoiceIssuer) throw new ServiceUnavailableException('Facturación no disponible (módulo fiscal apagado).');
    const tenantId = this.tenantCtx.requireTenantId();
    const date = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : this.mxToday();

    const { orderIds, conceptos } = await this.tk.run(async (trx) => {
      const rows = await trx('commercial.orders as o')
        .leftJoin('commercial.customers as c', 'c.id', 'o.customer_id')
        .whereRaw(`(o.fulfilled_at AT TIME ZONE 'America/Mexico_City')::date = ?`, [date])
        .where('o.status', 'fulfilled')
        .whereNull('o.cfdi_uuid')
        .where((w: any) =>
          w.whereNull('c.rfc').orWhereNull('c.legal_name').orWhereNull('c.regimen_fiscal')
            .orWhereNull('c.uso_cfdi').orWhereRaw(`(c.billing_address->>'zip') IS NULL`))
        .select('o.id');
      const ids = rows.map((r: any) => r.id);
      if (!ids.length) return { orderIds: [] as string[], conceptos: [] as any[] };
      const agg = await trx('commercial.order_lines')
        .whereIn('order_id', ids)
        .groupBy('tax_rate')
        .select('tax_rate')
        .sum('line_subtotal as base');
      const conceptos = agg
        .map((a: any) => ({ tasa: Number(a.tax_rate ?? 0), base: Number(a.base) }))
        .filter((x: any) => x.base > 0)
        .map((x: any) => ({
          descripcion: `Ventas al público en general${x.tasa > 0 ? ` (IVA ${(x.tasa * 100).toFixed(0)}%)` : ''}`,
          cantidad: 1,
          valor_unitario: Number(x.base.toFixed(2)),
          objeto_imp: x.tasa > 0 ? '02' : '01',
          tasa_iva: x.tasa,
        }));
      return { orderIds: ids, conceptos };
    });

    if (!orderIds.length || !conceptos.length) return { issued: false, count: 0, total: 0 };

    const res = await this.invoiceIssuer.issue(tenantId, {
      tipo: 'global', periodicidad: '01', forma_pago: '01', metodo_pago: 'PUE', conceptos,
    } as IssueInvoiceInput);
    if (!res?.uuid) throw new ServiceUnavailableException('El PAC no devolvió UUID para la factura global.');

    await this.tk.run(async (trx) =>
      trx('commercial.orders').whereIn('id', orderIds).update({ cfdi_uuid: res.uuid, updated_at: trx.fn.now() }));

    this.logger.log(`Factura global ${date}: ${orderIds.length} pedidos → CFDI ${res.uuid}`);
    return { issued: true, uuid: res.uuid, count: orderIds.length, total: res.total };
  }

  private mxToday(): string {
    const p: any = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date()).map((x) => [x.type, x.value]),
    );
    return `${p.year}-${p.month}-${p.day}`;
  }

  /**
   * draft/pending_approval/confirmed → cancelled
   * Si está pending_approval o confirmed, libera reservas (stock se reserva en
   * el confirm del cliente, sigue reservado hasta cancel o fulfill).
   */
  async cancel(orderId: string, reason?: string, opts: { motivoObligatorio?: boolean; ticketRevisado?: boolean } = {}): Promise<PedidoEscrito> {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    return this.tk.run(async (trx) => {
      // FOR UPDATE (Fix #4): bloqueo del pedido → la liberación de stock al cancelar
      // no compite con un confirm/fulfill solapado.
      const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, order);
      if (order.status === 'cancelled')
        throw new ConflictException('Pedido ya estaba cancelado');
      if (order.status === 'fulfilled')
        throw new ConflictException(
          'No se puede cancelar un pedido ya entregado. Generar devolución.',
        );
      // `[MCP.6]` Un pedido de preventa entregado en su guía sigue `confirmed` (no se pasa a
      // fulfilled para no facturarlo otra vez), pero ya se entregó y se cobró: cancelarlo borraría
      // ese cobro de la guía. Va por devolución + NC en Kepler (MCP.7).
      const entregadoEnGuia = await trx('commercial.load_guide_orders')
        .where({ order_id: orderId, status: 'entregado' })
        .first('id');
      if (entregadoEnGuia)
        throw new ConflictException(
          'Este pedido ya se entregó en su guía de carga: no se cancela, va por devolución y nota de crédito en Kepler.',
        );

      // [MCP.72.1] Con su ticket en Kepler no se cancela, en ningún estado ni por ningún camino.
      await frenarSiYaSeCobro(trx, orderId, 'cancelar');

      // [MCP.18] D4: la vendedora que cancela SU pedido ya agendado dice por qué; el texto fijo de antes no
      // cuenta. Fuera: el cliente del portal B2B (customer_b2b) y Comercial cancelando el de otra persona.
      const agendado = order.status === 'confirmed' || order.status === 'pending_approval';
      const ctxCancela = this.tenantCtx.get();
      const quienCancela = ctxCancela?.userId || null;
      const esSuyo = ctxCancela?.roleName !== 'customer_b2b' && !!quienCancela && order.user_id === quienCancela;
      if (opts.motivoObligatorio && agendado && !motivoDeHistoria(reason) && esSuyo) {
        throw new BadRequestException(`Elige el motivo de la cancelación. ${AVISO_PANTALLA_VIEJA}`);
      }
      // [MCP.21] Cancelar directo desde la app (sin reabrir antes) sigue D1: lo que el surtidor ya tomó no se
      // cancela desde la app; si no, el surtidor terminaría un pedido que ya no existe. Comercial no cambia.
      if (opts.motivoObligatorio && agendado && esSuyo) {
        const bloqueo = bloqueoParaCorregir(await this.surtidosDelGrupo(trx, order), POLITICA_CORREGIR, 'cancelar');
        if (bloqueo) throw new ConflictException(bloqueo);
      }
      // [MCP.72.1] DV1: sólo a quien cancela el pedido de otro (la vendedora ya no puede con el surtido empezado, y antes de
      // surtir no hay cobro). Confirmarlo es de quien lo revisó.
      if (opts.motivoObligatorio && agendado && !esSuyo && !opts.ticketRevisado) {
        await avisarSiHayTicketPosible(trx, orderId, (m) => this.logger.warn(`[MCP.72.1] ${orderId}: no se pudo buscar un ticket posible antes de cancelar: ${m}`));
      }

      if (order.status === 'confirmed' || order.status === 'pending_approval') {
        const lines = await trx('commercial.order_lines')
          .where({ order_id: orderId });
        for (const line of lines) {
          await this.stock.release(
            trx,
            order.warehouse_id,
            line.product_id,
            Number(line.quantity),
            orderId,
          );
        }
      }

      const [updated] = await trx('commercial.orders')
        .where({ id: orderId })
        .update({
          status: 'cancelled',
          cancelled_at: trx.fn.now(),
          cancellation_reason: reason || null,
          updated_at: trx.fn.now(),
          updated_by: this.tenantCtx.get()?.userId || null,
        })
        .returning('*');

      await this.recordHistory(trx, orderId, order.status, 'cancelled', reason || null);

      return updated;
    });
  }

  /**
   * Reabrir para corregir: `confirmed` → `draft`.
   *
   * El vendedor agendó y se equivocó. Hasta ahora la única salida era cancelar y
   * recapturar el pedido entero (y `commercial.orders` tiene la huella de eso).
   * Reabrir deja el pedido en el MISMO estado que cualquier borrador, así que toda
   * la edición que ya existe —líneas, cantidades, fecha— sirve tal cual, y volver a
   * agendar es el mismo `place()` de siempre, que es idempotente.
   *
   * Se reabre en vez de permitir editar líneas sobre `confirmed` a propósito: un
   * pedido que se está corrigiendo NO está listo para surtir, y el estado tiene que
   * decirlo. El folio (`code`) se conserva: es el mismo pedido, no uno nuevo.
   *
   * Lo que NO se reabre, y por qué:
   *   - `fulfilled`: ya consumió inventario y ya es venta publicada → devolución.
   *   - `cancelled`: no hay nada que corregir.
   *   - un pedido de otro vendedor (salvo rol de plataforma).
   *   - si ese cliente ya tiene otro borrador abierto del mismo vendedor: quedarían
   *     dos y `take-order` abre "el" borrador del cliente — se avisa en vez de
   *     dejar el lío armado.
   *
   * El stock se libera SÓLO por lo que este pedido apartó de verdad, leído del
   * libro de movimientos (`reserve` − `release` con este `reference_id`), no por
   * la cantidad de la línea: en preventa `place()` nunca reserva, así que restar la
   * línea le estaría soltando el apartado a OTRO pedido.
   */
  /**
   * `[MCP.21]` Modificar un pedido AGENDADO desde la tarjeta de «Pedidos»: reabre (con su motivo y la regla D1),
   * cambia o quita renglones y lo vuelve a agendar, TODO en una transacción. O pasa todo o nada: el surtidor
   * nunca ve un pedido a medias y no se queda un borrador suelto si algo falla a la mitad. Con `keepOpen`
   * se queda en borrador (mismo folio) para agregar productos en la captura, que es donde se eligen la
   * presentación y el precio; ahí se vuelve a agendar.
   */
  async modificarAgendado(
    orderId: string, reason: string, changes: unknown, keepOpen = false, nuevaEntrega?: unknown,
  ): Promise<PedidoEscrito> {
    if (!UUID_REGEX.test(orderId)) throw new BadRequestException('orderId inválido');
    const cambios = validarCambios(changes);
    // [MCP.29] El día de entrega viaja en el mismo «Guardar cambios» (D7: un guardado, un motivo).
    const quiereFecha = nuevaEntrega !== undefined && nuevaEntrega !== null && nuevaEntrega !== '';
    if (quiereFecha && keepOpen) {
      // Mover la fecha de un borrador abierto en la captura dejaría a las partes del grupo con otra fecha.
      throw new BadRequestException('Guarda primero el cambio de día de entrega; después agrega productos.');
    }
    let fecha: string | null = null;
    if (quiereFecha) {
      try {
        fecha = fechaDeEntregaNueva(nuevaEntrega, relojMx(new Date()).fecha);
      } catch (e) {
        if (e instanceof FechaDeEntregaInvalida) throw new BadRequestException(e.message);
        throw e;
      }
    }
    if (!cambios.length && !keepOpen && !fecha) throw new BadRequestException('No hay cambios que guardar.');
    const tenantId = this.tenantCtx.requireTenantId();
    let registro = null as { root: string | null; marcadas: number } | null;
    const res = await this.tk.run(async (trx) => {
      const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first('id', 'status');
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      if (order.status !== 'confirmed' && order.status !== 'pending_approval') {
        throw new ConflictException(order.status === 'draft'
          ? 'Este pedido ya está abierto para corregir: termínalo en «Tomar pedido».'
          : `Este pedido ya no se puede modificar (está «${order.status}»).`);
      }
      // [MCP.29] Sólo el día: no se reabre (el surtidor no ve el pedido salir y volver a su bandeja).
      if (!cambios.length && fecha) {
        const movido = await this.moverEntregaEnTrx(trx, orderId, fecha, reason);
        if (!movido) throw new BadRequestException('El pedido ya se entrega ese día: no hay cambios que guardar.');
        return movido;
      }
      const ids = (await trx('commercial.order_lines').where({ order_id: orderId }).pluck('id')) as string[];
      if (cambios.some((c) => !ids.includes(c.line_id))) {
        throw new ConflictException('Un producto ya no está en el pedido: vuelve a abrirlo para ver cómo quedó.');
      }
      const quedan = ids.filter((id) => !cambios.some((c) => c.line_id === id && c.remove)).length;
      if (!quedan && !keepOpen) {
        throw new BadRequestException('Quitarías todos los productos: si el cliente ya no quiere nada, cancela el pedido.');
      }
      // [MCP.43] La foto de antes, para dejar en la historia qué renglón cambió y cuánto.
      const antes = await this.renglonesParaHistoria(trx, orderId);
      // Reabrir trae sus reglas: que sea tuyo, D1 (el surtidor no lo ha tomado) y el motivo en la historia.
      await this.reopenEnTrx(trx, orderId, reason, { omitirOtroBorrador: !keepOpen });
      for (const c of cambios) {
        if (c.remove) await this.removeLineEnTrx(trx, orderId, c.line_id);
        else {
          await this.updateLineEnTrx(trx, orderId, c.line_id, {
            quantity: c.quantity as number,
            ...(c.qty_unit ? { qty_unit: c.qty_unit } : {}),
            ...(c.qty_factor ? { qty_factor: c.qty_factor } : {}),
          });
        }
      }
      await this.anotarCambiosEnHistoria(trx, orderId, antes);
      if (keepOpen) return trx('commercial.orders').where({ id: orderId }).first();
      const r = await this.placeEnTrx(trx, orderId, {});
      registro = r.registro;
      // [MCP.29] Productos Y día: ya re-agendado, se mueve el día en la MISMA transacción (pasa todo o nada).
      if (fecha) {
        const movido = await this.moverEntregaEnTrx(trx, orderId, fecha, reason);
        if (movido) return { ...r.tomado, requested_delivery_date: movido.requested_delivery_date };
      }
      return r.tomado;
    });
    if (registro?.root && registro.marcadas > 0) this.completarRegistroDespues(tenantId, registro.root);
    return res;
  }

  /**
   * `[MCP.29]` Mueve el día de entrega de un pedido AGENDADO, sin reabrirlo. Las mismas reglas que
   * modificar: que sea tuyo y D1 (ninguna parte del grupo la ha tomado el surtidor). Un pedido agrupado se
   * mueve ENTERO (decisión de David, 2026-11-20: si no, al cliente le llega la mitad un día y la mitad otro).
   * Cada pedido movido deja su fila en la historia (`confirmed → confirmed`, con las dos fechas en el
   * snapshot), que es lo que lee «Por qué cambió». `null` = ya se entregaba ese día (nada que mover).
   */
  async moverEntregaEnTrx(trx: Knex.Transaction, orderId: string, fecha: string, reason: string): Promise<PedidoEscrito | null> {
    // Uno borrado no existe para esto (si no, caería en «ya se entrega ese día», que es falso).
    const order = await trx('commercial.orders').where({ id: orderId }).whereNull('deleted_at').forUpdate().first();
    if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
    await this.enforceOrderOwnership(trx, order);
    if (order.status !== 'confirmed' && order.status !== 'pending_approval') {
      throw new ConflictException(`Este pedido ya no se puede mover (está «${order.status}»).`);
    }
    const ctx = this.tenantCtx.get();
    const userId = ctx?.userId || null;
    if (order.user_id && userId && order.user_id !== userId && !isPlatformAdminRole(ctx?.roleName)) {
      throw new ForbiddenException('Este pedido lo tomó otro vendedor');
    }
    const bloqueo = bloqueoParaCorregir(await this.surtidosDelGrupo(trx, order), POLITICA_CORREGIR);
    if (bloqueo) throw new ConflictException(bloqueo);

    // El pedido y las otras partes vivas de su grupo, con su día como texto (un `date` de pg llega como Date local).
    const filas = (await trx('commercial.orders')
      // Entre paréntesis: un OR suelto se saltaría los filtros de abajo (borrado y estado).
      .where((q: Knex.QueryBuilder) => {
        q.where('id', orderId);
        if (order.group_id) q.orWhere('group_id', order.group_id);
      })
      .whereNull('deleted_at')
      .whereIn('status', ['confirmed', 'pending_approval'])
      .forUpdate()
      .select('id', 'status', trx.raw(`to_char(requested_delivery_date, 'YYYY-MM-DD') AS dia`))) as Array<{ id: string; status: string; dia: string | null }>;
    const principal = filas.find((f) => f.id === orderId);
    if (!principal || principal.dia === fecha) return null;
    // [MCP.72.1] Lo ya cobrado en Kepler no cambia de día (anexo DV §4: «cancelarlo, reabrirlo o modificarlo»). Se mira cada
    // parte del grupo, porque el grupo se mueve entero: si una está cobrada, no se mueve ninguna.
    for (const f of filas) await frenarSiYaSeCobro(trx, f.id, 'mover');
    for (const f of filas) {
      if (f.dia === fecha) continue;
      await trx('commercial.orders').where({ id: f.id }).update({ requested_delivery_date: fecha, updated_at: trx.fn.now(), updated_by: userId });
      await this.recordHistory(trx, f.id, f.status, f.status, reason, { delivery_date: { from: f.dia, to: fecha } });
    }
    return trx('commercial.orders').where({ id: orderId }).first();
  }

  /**
   * `[MCP.56]` El vendedor PIDE quitar un renglón de un pedido que ya se está surtiendo (`motivo`) o retira
   * su petición (`motivo = null`). No cambia cantidades: la cajera la aplica en Revisión con «Quitar del
   * pedido» (MCP.55). Sólo el dueño del pedido; sólo con el surtido empezado (antes, «Modificar») y antes de
   * que la caja lo revise. Queda en la historia del pedido (quién, cuándo, por qué).
   */
  async pedirQuitarRenglon(
    orderId: string,
    lineId: string,
    motivo: { reason: string; reason_note: string | null } | null,
  ): Promise<{ line_id: string; removal_request: OrderLineRemovalRequest | null }> {
    if (!UUID_REGEX.test(orderId) || !UUID_REGEX.test(lineId)) throw new BadRequestException('Pedido o producto inválido.');
    return this.tk.run(async (trx) => {
      const order = await trx('commercial.orders').where({ id: orderId }).whereNull('deleted_at').forUpdate().first();
      if (!order) throw new NotFoundException('Pedido no encontrado.');
      await this.enforceOrderOwnership(trx, order);
      const ctx = this.tenantCtx.get();
      const userId = ctx?.userId || null;
      if (!userId) throw new ForbiddenException('Sin usuario en la sesión.');
      if (order.user_id && order.user_id !== userId && !isPlatformAdminRole(ctx?.roleName)) {
        throw new ForbiddenException('Este pedido lo tomó otro vendedor');
      }
      if (order.status !== 'confirmed') {
        throw new ConflictException(`Este pedido ya no se puede cambiar (está «${order.status}»).`);
      }
      const linea = await trx('commercial.order_lines as l')
        .leftJoin('catalog.products as p', 'p.id', 'l.product_id')
        .where({ 'l.id': lineId, 'l.order_id': orderId })
        .forUpdate('l')
        .first('l.id', 'l.removal_requested_at', 'p.nombre as product_name');
      if (!linea) throw new NotFoundException('Ese producto ya no está en el pedido.');
      const producto = String(linea.product_name ?? '').trim() || 'Producto';

      const grupo = await this.surtidosDelGrupo(trx, order);
      const propio = (grupo as Array<SurtidoDelPedido & { order_id?: string }>).find((s) => s.order_id === orderId) ?? null;
      const bloqueo = bloqueoParaPedirQuitar(grupo, propio, POLITICA_CORREGIR);
      if (bloqueo) throw new ConflictException(bloqueo);

      if (motivo === null) {
        if (!linea.removal_requested_at) return { line_id: lineId, removal_request: null }; // idempotente
        await trx('commercial.order_lines').where({ id: lineId }).update({
          removal_requested_at: null, removal_requested_by: null, removal_reason: null, removal_reason_note: null,
        });
        await this.recordHistory(trx, orderId, order.status, order.status, `Ya no pide quitar: ${producto}`, {
          removal_request: { line_id: lineId, product: producto, action: 'retirada' },
        });
        return { line_id: lineId, removal_request: null };
      }

      const [fila] = await trx('commercial.order_lines').where({ id: lineId }).update({
        removal_requested_at: trx.fn.now(), removal_requested_by: userId,
        removal_reason: motivo.reason, removal_reason_note: motivo.reason_note,
      }).returning(['removal_requested_at']);
      await this.recordHistory(trx, orderId, order.status, order.status,
        `Pide quitar ${producto}: ${textoDeMotivo(MOTIVOS_PEDIR_QUITAR, motivo.reason, motivo.reason_note)}`,
        { removal_request: { line_id: lineId, product: producto, action: 'pedida', reason: motivo.reason } });
      const at = fila?.removal_requested_at instanceof Date ? fila.removal_requested_at.toISOString() : String(fila?.removal_requested_at ?? new Date().toISOString());
      return {
        line_id: lineId,
        removal_request: {
          at, by_name: ctx?.username ?? null, reason: motivo.reason,
          reason_label: etiquetaDeMotivo(MOTIVOS_PEDIR_QUITAR, motivo.reason) ?? motivo.reason,
          reason_note: motivo.reason_note,
        },
      };
    });
  }

  async reopen(orderId: string, reason?: string, opts: { soloRevisar?: boolean } = {}): Promise<PedidoEscrito> {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    return this.tk.run((trx) => this.reopenEnTrx(trx, orderId, reason, opts));
  }

  /** `[MCP.21]` El cuerpo de `reopen` dentro de una transacción ajena (lo usa `modificarAgendado`). Sin validar los ids: valida quien llama. */
  async reopenEnTrx(
    trx: Knex.Transaction, orderId: string, reason?: string, opts: { soloRevisar?: boolean; omitirOtroBorrador?: boolean } = {},
  ): Promise<PedidoEscrito> {
    const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
    if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
    await this.enforceOrderOwnership(trx, order);

    if (order.status === 'draft') return order; // idempotente: ya editable
    if (order.status !== 'confirmed' && order.status !== 'pending_approval')
      throw new ConflictException(
        order.status === 'fulfilled'
          ? 'Pedido ya entregado: se corrige con una devolución, no reabriéndolo'
          : `Pedido en estado '${order.status}' no se puede reabrir`,
      );

    const ctx = this.tenantCtx.get();
    const userId = ctx?.userId || null;
    if (
      order.user_id &&
      userId &&
      order.user_id !== userId &&
      !isPlatformAdminRole(ctx?.roleName)
    ) {
      throw new ForbiddenException('Este pedido lo tomó otro vendedor');
    }

    await frenarSiYaSeCobro(trx, orderId, 'corregir'); // [MCP.72.1]

    // [MCP.18] D1: lo que el surtidor ya tomó no se reabre. Reabrir lo saca de su bandeja (sólo lee
    // confirmados) y `replaceLines` cambia los ids de renglón: sus marcas y su reporte quedan sueltos.
    const bloqueo = bloqueoParaCorregir(await this.surtidosDelGrupo(trx, order), POLITICA_CORREGIR);
    if (bloqueo) throw new ConflictException(bloqueo);

    const otroBorrador = await trx('commercial.orders')
      .where({ customer_id: order.customer_id, status: 'draft' })
      .modify((q: Knex.QueryBuilder) => {
        if (order.user_id) q.where('user_id', order.user_id);
      })
      .whereNot('id', orderId)
      .first();
    if (otroBorrador && !opts.omitirOtroBorrador)
      throw new ConflictException(
        `Este cliente ya tiene un pedido en curso (${otroBorrador.code}). Termínalo o cancélalo antes de corregir este.`,
      );
    // [MCP.18] «¿Se puede corregir?»: las mismas reglas, sin escribir nada.
    if (opts.soloRevisar) return order;

    // Lo efectivamente apartado por ESTE pedido, por producto.
    const apartado = await trx('commercial.stock_movements')
      .where({ reference_type: 'order', reference_id: orderId })
      .whereIn('movement_type', ['reserve', 'release'])
      .groupBy('product_id')
      .select('product_id')
      .sum({
        neto: trx.raw(
          "CASE WHEN movement_type = 'reserve' THEN quantity ELSE -quantity END",
        ),
      });
    for (const row of apartado as Array<{ product_id: string; neto: string }>) {
      const neto = Number(row.neto);
      if (neto > 0)
        await this.stock.release(trx, order.warehouse_id, row.product_id, neto, orderId);
    }

    const [updated] = await trx('commercial.orders')
      .where({ id: orderId })
      .update({
        status: 'draft',
        confirmed_at: null,
        pending_approval_at: null,
        updated_at: trx.fn.now(),
        updated_by: userId,
      })
      .returning('*');

    await this.recordHistory(
      trx,
      orderId,
      order.status,
      'draft',
      reason || 'reabierto para corregir',
      // [MCP.43] Cómo estaba el pedido al reabrirse (renglón por renglón): con esto, lo que cambie después —en
      // «Modificar» o en la captura de «Corregir»— se puede contar contra lo de antes, no sólo contra el total.
      { lines_before: await this.renglonesParaHistoria(trx, orderId) },
    );

    return updated;
  }

  /** `[MCP.43]` Los renglones del pedido como se guardan en la historia: producto, cantidad base y unidad. */
  private async renglonesParaHistoria(trx: Knex.Transaction, orderId: string): Promise<RenglonDeHistoria[]> {
    const filas = await trx('commercial.order_lines as l')
      .leftJoin('catalog.products as p', 'p.id', 'l.product_id')
      .where('l.order_id', orderId)
      .orderBy('l.line_number', 'asc')
      .select('l.id', 'l.product_id', 'p.nombre as product_name', 'l.quantity', 'l.qty_unit', 'l.qty_factor', 'l.source_warehouse_id');
    return (filas as Array<Record<string, unknown>>).map((f) => ({
      line_id: String(f['id']),
      product_id: String(f['product_id']),
      product_name: (f['product_name'] as string | null) ?? null,
      quantity: Number(f['quantity']),
      qty_unit: (f['qty_unit'] as string | null) ?? null,
      qty_factor: f['qty_factor'] == null ? null : Number(f['qty_factor']),
      source_warehouse_id: (f['source_warehouse_id'] as string | null) ?? null,
    }));
  }

  /**
   * `[MCP.43]` Anota en la fila de historia del reabrir (la última `→ draft` de este pedido) qué renglón cambió y
   * cómo: cantidad de antes y de después (0 = se quitó). Así «Modificar» deja el antes/después, no sólo el motivo y
   * el total. Corre en la misma transacción que el cambio.
   */
  private async anotarCambiosEnHistoria(trx: Knex.Transaction, orderId: string, antes: RenglonDeHistoria[]): Promise<void> {
    const despues = await this.renglonesParaHistoria(trx, orderId);
    const cambios = cambiosDeRenglones(antes, despues);
    if (!cambios.length) return;
    // La fila del REABRIR (agendado → borrador), no la de creación del borrador: en una misma transacción todas las
    // filas llevan la misma hora, así que ordenar por hora sola podía caer en la equivocada.
    const fila = await trx('commercial.order_status_history')
      .where({ order_id: orderId, to_status: 'draft' })
      .whereIn('from_status', ['confirmed', 'pending_approval'])
      .orderBy('changed_at', 'desc')
      .first('id');
    if (!fila) return;
    await trx('commercial.order_status_history')
      .where({ id: fila.id })
      .update({ snapshot: trx.raw(`COALESCE(snapshot, '{}'::jsonb) || ?::jsonb`, [JSON.stringify({ lines_changed: cambios })]) });
  }

  /**
   * `[MCP.18]` El surtido del pedido y el de las otras partes vivas de su grupo (`[MCP.3.13]`): si
   * cualquiera ya empezó, reabrir el principal movería renglones bajo la mano de un surtidor.
   */
  private async surtidosDelGrupo(trx: Knex.Transaction, order: { id: string; group_id?: string | null }): Promise<SurtidoDelPedido[]> {
    return trx('commercial.presale_picks as pp')
      .join('commercial.orders as o', function (this: Knex.JoinClause) {
        this.on('o.id', '=', 'pp.order_id').andOn('o.tenant_id', '=', 'pp.tenant_id');
      })
      .where(function (this: Knex.QueryBuilder) {
        this.where('pp.order_id', order.id);
        if (order.group_id) {
          this.orWhere(function (this: Knex.QueryBuilder) {
            this.where('o.group_id', order.group_id).whereNot('o.status', 'cancelled');
          });
        }
      })
      .select('pp.order_id', 'pp.started_at', 'pp.started_by_name', 'pp.finished_at', 'pp.finished_by_name', 'pp.reviewed_at', 'pp.reviewed_by_name');
  }

  /** Devuelve historial de cambios de status para un pedido. */
  async getHistory(orderId: string) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    return this.tk.run(async (trx) => {
      const order = await trx('commercial.orders').where({ id: orderId }).first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, order);

      const filas = await trx('commercial.order_status_history')
        .where({ order_id: orderId })
        .orderBy('changed_at', 'asc')
        .select(
          'id',
          'from_status',
          'to_status',
          'changed_by',
          'changed_by_username',
          'reason',
          'snapshot',
          'changed_at',
        );
      // [MCP.29] Un cambio de día no cambia de estado: el texto dice qué pasó (lo lee también el portal del cliente).
      return filas.map((h: { from_status: string | null; to_status: string; reason: string | null; snapshot?: unknown }) => ({ ...h, reason: razonDeHistoria(h) }));
    });
  }

  /**
   * J.10 — Tracking de embarques desde el módulo comercial.
   *
   * Devuelve los shipments asociados a un order (filtrados por tenant via RLS),
   * incluyendo timestamps de cada transición. Pensado para que el Portal B2B
   * y el módulo vendedor muestren el estado real de entrega sin requerir el
   * permiso `LOGISTICS_SHIPMENTS_VER` (este endpoint vive en commercial y
   * reusa `COMMERCIAL_ORDERS_VER`).
   *
   * customer_b2b solo puede leer shipments de SUS órdenes (ownership check).
   */
  async getShipments(orderId: string) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    return this.tk.run(async (trx) => {
      const order = await trx('commercial.orders')
        .where({ id: orderId })
        .select('id', 'customer_id')
        .first();
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, order);

      return trx('logistics.shipments as s')
        .leftJoin('logistics.vehicles as v', 'v.id', 's.vehicle_id')
        .leftJoin('logistics.routes as r', 'r.id', 's.route_id')
        .where('s.order_id', orderId)
        .whereNull('s.deleted_at')
        .orderBy('s.created_at', 'asc')
        .select(
          's.id',
          's.folio',
          's.status',
          's.type',
          's.origin',
          's.destination',
          's.shipment_date',
          's.departure_at',
          's.arrival_at',
          's.closed_at',
          's.created_at',
          'v.plate as vehicle_plate',
          'r.name as route_name',
        );
    });
  }

  /** Lista pedidos del customer del JWT actual (Portal B2B). */
  async listMyOrders(query: ListOrdersQuery & { customer_id?: string }) {
    const customerId = await this.resolveCustomerIdFromCtx();
    if (!customerId) {
      // Sin customer_id linkeado (= no es customer_b2b o user mal configurado)
      // → respuesta vacía 200 en vez de 400. El portal frontend leakea
      // refreshCart() a navegaciones admin (bug) y el 400 ensucia la consola
      // a admins legítimos. Si el user es realmente un customer_b2b sin link,
      // verá un carrito vacío que es el comportamiento esperado.
      const page = Math.max(1, Number(query.page) || 1);
      const pageSize = Math.min(200, Math.max(1, Number(query.pageSize) || 50));
      return {
        data: [],
        page,
        pageSize,
        total: 0,
        pagination: { page, pageSize, total: 0, pageCount: 0 },
      };
    }
    // [MCP.3.14] El cliente ve UN pedido aunque lo surtan varias sucursales.
    return this.list({ ...query, customer_id: customerId, group: true });
  }

  private async resolveCustomerIdFromCtx(): Promise<string | null> {
    const userId = this.tenantCtx.get()?.userId;
    if (!userId) return null;
    return this.tk.run(async (trx) => {
      const row = await trx('public.users')
        .where({ id: userId })
        .select('customer_id')
        .first();
      return row?.customer_id || null;
    });
  }

  /**
   * Variante de `resolveCustomerIdFromCtx` que usa una trx existente —
   * evita abrir un sub-trx anidado cuando ya estamos dentro de `tk.run`.
   */
  private async resolveCustomerIdFromUser(trx: any): Promise<string | null> {
    const userId = this.tenantCtx.get()?.userId;
    if (!userId) return null;
    const row = await trx('public.users')
      .where({ id: userId })
      .select('customer_id')
      .first();
    return row?.customer_id || null;
  }

  /**
   * Defense in depth: para usuarios con rol `customer_b2b`, valida que el
   * pedido pertenezca al customer linkeado al user. Sin esta validación, un
   * customer_b2b autenticado podría leer / modificar pedidos de cualquier
   * otro customer del mismo tenant (RLS no protege porque comparten tenant).
   * Admin / vendedor / supervisor pasan sin validación (su permiso ya implica
   * scope global tenant).
   */
  private async enforceOrderOwnership(trx: any, order: { customer_id: string }): Promise<void> {
    const ctx = this.tenantCtx.get();
    if (ctx?.roleName !== 'customer_b2b') return;
    const myCustomerId = await this.resolveCustomerIdFromUser(trx);
    if (!myCustomerId) {
      throw new ForbiddenException('Usuario customer_b2b sin customer_id linkeado');
    }
    if (order.customer_id !== myCustomerId) {
      throw new ForbiddenException('No tienes acceso a este pedido');
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // Reads
  // ─────────────────────────────────────────────────────────────────

  async findById(orderId: string) {
    if (!UUID_REGEX.test(orderId))
      throw new BadRequestException('orderId inválido');

    return this.tk.run(async (trx) => {
      // Ownership pre-check con query liviano antes del join completo.
      const headOnly = await trx('commercial.orders')
        .where({ id: orderId })
        .select('id', 'customer_id')
        .first();
      if (!headOnly) throw new NotFoundException(`Order ${orderId} no encontrada`);
      await this.enforceOrderOwnership(trx, headOnly);

      const order = await trx('commercial.orders as o')
        .leftJoin('commercial.customers as c', 'c.id', 'o.customer_id')
        .leftJoin('commercial.warehouses as w', 'w.id', 'o.warehouse_id')
        .leftJoin('public.users as u', 'u.id', 'o.user_id')
        .leftJoin('logistics.routes as r', 'r.id', 'o.route_id')
        .where('o.id', orderId)
        .first(
          'o.*',
          'o.code as folio',
          'c.name as customer_name',
          'w.code as warehouse_code',
          'w.name as warehouse_name',
          'u.username as user_username',
          'r.name as route_name',
        );
      if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
      // [CANON.7.4b] Existencia del ODS + apartado del libro, acotada a lo del pedido (ver lineas-con-existencia.ts).
      const lines = await lineasConExistencia(trx, orderId, order);
      // [MCP.3.13] Pedido agrupado: todas sus partes (la principal primero), para verlo como UNO.
      const group = order.group_id
        ? await trx('commercial.orders as g')
            .leftJoin('commercial.warehouses as gw', 'gw.id', 'g.warehouse_id')
            .leftJoin('commercial.presale_picks as pp', function () {
              this.on('pp.order_id', '=', 'g.id').andOn('pp.tenant_id', '=', 'g.tenant_id');
            })
            .where('g.group_id', order.group_id)
            .whereNull('g.deleted_at')
            .orderByRaw('(g.id = g.group_id) DESC, g.code')
            .select('g.id', 'g.code', 'g.status', 'g.total', 'g.warehouse_id', 'gw.name as warehouse_name', 'gw.short_label as warehouse_short',
              trx.raw('(g.id = g.group_id) AS is_main'), trx.raw(`${PICK_DE_PARTE_SQL} AS pick`))
        : [];
      return { ...order, lines, group_parts: group };
    });
  }

  async list(query: ListOrdersQuery) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(query.pageSize) || 50));
    const offset = (page - 1) * pageSize;

    return this.tk.run(async (trx) => {
      // Defense in depth: si el rol es customer_b2b, sobrescribir cualquier
      // customer_id que venga en la query con el customer del JWT. Sin esto,
      // un customer_b2b podría listar pedidos de otros customers del tenant
      // pasando `?customer_id=<otro>` (RLS no diferencia entre customers).
      const ctx = this.tenantCtx.get();
      if (ctx?.roleName === 'customer_b2b') {
        const myCustomerId = await this.resolveCustomerIdFromUser(trx);
        if (!myCustomerId) {
          throw new ForbiddenException('Usuario customer_b2b sin customer_id linkeado');
        }
        query = { ...query, customer_id: myCustomerId };
      }

      let q = trx('commercial.orders as o')
        .leftJoin('commercial.customers as c', 'c.id', 'o.customer_id')
        .leftJoin('commercial.warehouses as w', 'w.id', 'o.warehouse_id')
        .leftJoin('public.users as u', 'u.id', 'o.user_id')
        .leftJoin('logistics.routes as r', 'r.id', 'o.route_id')
        .whereNull('o.deleted_at');

      if (query.status) q = q.where('o.status', query.status);
      if (query.statuses) {
        const list = query.statuses
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (list.length) q = q.whereIn('o.status', list);
      }
      if (query.customer_id) q = q.where('o.customer_id', query.customer_id);
      if (query.user_id) q = q.where('o.user_id', query.user_id);
      if (query.mine) {
        // Cartera del vendedor: pedidos de clientes en la ruta que trade le
        // asignó para HOY (daily_assignments). Incluye preventa (customer_b2b) y
        // de campo por igual. Ver vendorTodayRouteExistsSql.
        const meId = this.tenantCtx.get()?.userId || null;
        q = q.whereRaw(vendorTodayRouteExistsSql('c'), [meId]);
      }
      if (query.from) q = q.where('o.created_at', '>=', query.from);
      if (query.to) q = q.where('o.created_at', '<=', query.to);
      // [MCP.3.14] Agrupado: sólo el principal (o el pedido sin grupo); sus partes se suman a él.
      if (query.group) q = q.where((w) => w.whereNull('o.group_id').orWhereRaw('o.group_id = o.id'));
      // [MCP.40.4.4] Lo entregado en su guía ya no está por entregar (sigue `confirmed`, MCP.6); lo cargado viaja con
      // su guía. Antes del conteo, para que `total` diga lo mismo que la lista.
      if (query.pending_delivery) {
        q = q.joinRaw(GUIA_VIGENTE_SQL).where((w) => w.whereNull('gv.status').orWhereNot('gv.status', 'entregado'));
      }
      // [MCP.30] Buscar en TODO lo que cumple los filtros, no sólo en la página: folio, cliente, su clave,
      // productos, quién lo levantó y ruta (el mismo motor que «Mis pedidos»). `total` cuenta lo encontrado.
      if (typeof query.q === 'string' && query.q.trim()) {
        const texto = textoDeBusqueda(query.q);
        q = q.joinRaw(PRODUCTOS_DEL_PEDIDO_SQL);
        applySmartSearch(q, texto, {
          ...BUSQUEDA_MODO,
          columns: ['o.code', 'c.name', 'c.erp_customer_code', 'lp.productos', 'u.nombre', 'u.username', 'r.name'],
        });
      }
      const monto =(col: 'total' | 'subtotal' | 'tax_total' | 'balance_due') =>
        query.group ? trx.raw(`${grupoSumaSql(col)} AS ${col}`) : `o.${col}`;

      const [agg] = await q
        .clone()
        .select(
          trx.raw('count(o.id)::int as count'),
          trx.raw(`coalesce(sum(${query.group ? grupoSumaSql('total') : 'o.total'}), 0)::numeric as total_amount`),
        );
      const total = Number(agg?.count) || 0;
      const totalAmount = Number(agg?.total_amount) || 0;

      const data = await q
        .select(
          'o.id',
          'o.code as folio',
          'o.code',
          'o.status',
          'o.delivery_type',
          'o.requested_delivery_date',
          'o.customer_id',
          'c.name as customer_name',
          'o.warehouse_id',
          'w.code as warehouse_code',
          'w.name as warehouse_name',
          monto('subtotal'),
          monto('tax_total'),
          monto('total'),
          monto('balance_due'),
          trx.raw(`${query.group ? GRUPO_PARTES_SQL : 'NULL'} AS group_parts`),
          'o.basket_promo_code',
          'o.basket_discount_amount',
          'o.notes',
          'o.user_id',
          'u.username as user_username',
          // Preventa = pedido originado por el propio cliente vía Portal B2B
          // (su user es customer_b2b). Campo = lo tomó un vendedor en sitio.
          trx.raw("(u.role_name = 'customer_b2b') as is_preventa"),
          'o.route_id',
          'r.name as route_name',
          'o.created_at',
          'o.pending_approval_at',
          'o.confirmed_at',
          'o.fulfilled_at',
          'o.cancelled_at',
          ...(query.pending_delivery
            ? [
                'gv.folio as load_guide_folio',
                'gv.guide_status as load_guide_status',
                'gv.rider_name as load_guide_rider_name',
                // ¿La reparte quien pregunta? Sólo entonces la pantalla lo manda a «Llevar pedidos».
                trx.raw('coalesce(gv.rider_user_id = ?::uuid, false) as load_guide_is_mine', [
                  this.tenantCtx.get()?.userId || null,
                ]),
              ]
            : []),
        )
        .orderBy('o.created_at', 'desc')
        .limit(pageSize)
        .offset(offset);

      return {
        data,
        page,
        pageSize,
        total,
        total_amount: totalAmount,
        pagination: {
          page,
          pageSize,
          total,
          pageCount: Math.ceil(total / pageSize) || 0,
        },
      };
    });
  }

  /**
   * Conteo de pedidos agrupado por status en UNA query (GROUP BY). Reemplaza el
   * N+1 del front (un listOrders por chip). Respeta los mismos filtros base que
   * list() + el scope customer_b2b. NO filtra por status: devuelve el conteo de
   * todos para que el front pinte los chips que necesite.
   */
  async countsByStatus(query: ListOrdersQuery) {
    return this.tk.run(async (trx) => {
      let q2 = query;
      const ctx = this.tenantCtx.get();
      if (ctx?.roleName === 'customer_b2b') {
        const myCustomerId = await this.resolveCustomerIdFromUser(trx);
        if (!myCustomerId) {
          throw new ForbiddenException('Usuario customer_b2b sin customer_id linkeado');
        }
        q2 = { ...query, customer_id: myCustomerId };
      }

      let q = trx('commercial.orders as o')
        .leftJoin('commercial.customers as c', 'c.id', 'o.customer_id')
        .whereNull('o.deleted_at');

      if (q2.customer_id) q = q.where('o.customer_id', q2.customer_id);
      if (q2.user_id) q = q.where('o.user_id', q2.user_id);
      if (q2.mine) {
        const meId = this.tenantCtx.get()?.userId || null;
        q = q.whereRaw(vendorTodayRouteExistsSql('c'), [meId]);
      }
      if (q2.from) q = q.where('o.created_at', '>=', q2.from);
      if (q2.to) q = q.where('o.created_at', '<=', q2.to);

      const rows = await q.select('o.status').count('o.id as count').groupBy('o.status');

      const counts: Record<string, number> = {};
      let total = 0;
      for (const r of rows as any[]) {
        const n = Number(r.count) || 0;
        counts[r.status] = n;
        total += n;
      }
      return { counts, total };
    });
  }

  /**
   * J16 — serie diaria de monto + conteo de pedidos para el sparkline del KPI hero.
   * Mismo scope/filtros que countsByStatus (incl. customer_b2b). Si no se da rango,
   * usa los últimos 30 días (la sparkline necesita una ventana acotada). Alinea a
   * todos los días del rango (0 en días sin pedidos). 1 query, sin N+1.
   */
  async dailySeries(query: ListOrdersQuery) {
    return this.tk.run(async (trx) => {
      let q2 = query;
      const ctx = this.tenantCtx.get();
      if (ctx?.roleName === 'customer_b2b') {
        const myCustomerId = await this.resolveCustomerIdFromUser(trx);
        if (!myCustomerId) {
          throw new ForbiddenException('Usuario customer_b2b sin customer_id linkeado');
        }
        q2 = { ...query, customer_id: myCustomerId };
      }

      const to = q2.to || new Date().toISOString().slice(0, 10);
      const from = q2.from || (() => { const d = new Date(to); d.setDate(d.getDate() - 29); return d.toISOString().slice(0, 10); })();
      const toTs = /^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to} 23:59:59` : to;

      let q = trx('commercial.orders as o')
        .leftJoin('commercial.customers as c', 'c.id', 'o.customer_id')
        .whereNull('o.deleted_at')
        .where('o.created_at', '>=', from)
        .where('o.created_at', '<=', toTs);

      if (q2.customer_id) q = q.where('o.customer_id', q2.customer_id);
      if (q2.user_id) q = q.where('o.user_id', q2.user_id);
      if (q2.mine) {
        const meId = this.tenantCtx.get()?.userId || null;
        q = q.whereRaw(vendorTodayRouteExistsSql('c'), [meId]);
      }

      const rows = await q
        .groupByRaw('o.created_at::date')
        .select([
          trx.raw('o.created_at::date as d'),
          trx.raw('coalesce(sum(o.total), 0)::numeric as amount'),
          trx.raw('count(o.id)::int as count'),
        ]);

      const key = (d: any) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
      const map = new Map<string, { amount: number; count: number }>();
      for (const r of rows as any[]) map.set(key(r.d), { amount: Number(r.amount), count: Number(r.count) });

      const dates: string[] = [];
      const cur = new Date(from);
      const end = new Date(to);
      let guard = 0;
      while (cur <= end && guard++ < 400) {
        dates.push(cur.toISOString().slice(0, 10));
        cur.setDate(cur.getDate() + 1);
      }

      return {
        range: { from, to },
        dates,
        amount: dates.map((d) => map.get(d)?.amount ?? 0),
        count: dates.map((d) => map.get(d)?.count ?? 0),
      };
    });
  }

  // ─────────────────────────────────────────────────────────────────
  // Helpers privados
  // ─────────────────────────────────────────────────────────────────

  private async requireDraft(trx: any, orderId: string) {
    // FOR UPDATE (Fix #4 integridad): serializa transiciones concurrentes del
    // mismo pedido (doble-tap del vendedor / reintento solapado) para que el
    // guard de estado no deje pasar dos veces → evita doble reserva de stock.
    const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
    if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
    if (order.status !== 'draft')
      throw new ConflictException(
        `Pedido en estado '${order.status}' no admite modificación de líneas`,
      );
    return order;
  }

  /**
   * Permite editar/borrar líneas mientras el pedido sea editable por alguien:
   *   - `draft`: el cliente sigue armando, stock NO reservado todavía.
   *   - `pending_approval`: el vendedor ajusta cantidades antes de aprobar;
   *     stock SÍ reservado → cualquier delta debe re-reservar/liberar.
   */
  private async requireEditableForLines(trx: any, orderId: string) {
    // FOR UPDATE (Fix #4): serializa ediciones de líneas concurrentes → sin esto
    // dos updates a líneas distintas recalculan el total con lost-update.
    const order = await trx('commercial.orders').where({ id: orderId }).forUpdate().first();
    if (!order) throw new NotFoundException(`Order ${orderId} no encontrada`);
    if (order.status !== 'draft' && order.status !== 'pending_approval')
      throw new ConflictException(
        `Pedido en estado '${order.status}' no admite modificación de líneas`,
      );
    return order;
  }

  /**
   * Inserta una fila en commercial.order_status_history. Llamado en cada
   * transición (incluyendo creación, donde from_status es null).
   */
  private async recordHistory(
    trx: any,
    orderId: string,
    fromStatus: string | null,
    toStatus: string,
    reason: string | null,
    /** `[MCP.29]` Lo que se suma al snapshot (p. ej. `delivery_date: { from, to }` al mover la entrega). */
    extra?: Record<string, unknown>,
  ): Promise<void> {
    const ctx = this.tenantCtx.get();
    // Snapshot ligero de totals para debugging futuro
    const totales = await trx('commercial.orders')
      .where({ id: orderId })
      .select('subtotal', 'tax_total', 'total', 'balance_due')
      .first();
    const order = totales || extra ? { ...(totales ?? {}), ...(extra ?? {}) } : null;

    await trx('commercial.order_status_history').insert({
      tenant_id: trx.raw('public.current_tenant_id()'),
      order_id: orderId,
      from_status: fromStatus,
      to_status: toStatus,
      changed_by: ctx?.userId || null,
      changed_by_username: ctx?.username || null,
      reason,
      snapshot: order ? JSON.stringify(order) : null,
    });
  }

  /**
   * Recalcula totals del order. Aplica promos active del tenant ANTES de sumar
   * (nxm, percent_off_product, volume_discount, bundle_fixed_price, cross_sell).
   * El basket-level (percent_off_basket) se aplica al final sobre subtotal+tax.
   *
   * Cada call es idempotente: parte siempre de `quantity * unit_price * (1 - manual_discount)`
   * (no del line_subtotal stored), y reescribe los 3 totals de la línea. Permite
   * re-correr el recalc al editar líneas sin acumular discounts.
   */
  private async recalcOrderTotals(trx: any, orderId: string): Promise<void> {
    const lines = await trx('commercial.order_lines')
      .where({ order_id: orderId })
      .orderBy('line_number');

    const promos = await this.loadActivePromotions(trx);

    // Index de qty por product_id en este order (para bundle / cross_sell).
    const qtyByProduct = new Map<string, number>();
    for (const l of lines) {
      qtyByProduct.set(l.product_id, (qtyByProduct.get(l.product_id) || 0) + Number(l.quantity));
    }

    // Pre-compute: qué lines tienen bundle aplicable (todos los items del bundle
    // cumplen qty). Marcamos line.product_id → bundle.id que la cubre.
    const bundleByLine = new Map<string, any>();
    const bundles = promos.filter((p) => p.promotion_type === 'bundle_fixed_price');
    for (const promo of bundles) {
      const items: Array<{ product_id: string; quantity: number }> = Array.isArray(promo.rules?.items)
        ? promo.rules.items
        : [];
      if (!items.length) continue;
      const fulfilled = items.every((it) => (qtyByProduct.get(it.product_id) || 0) >= Number(it.quantity || 1));
      if (!fulfilled) continue;
      for (const it of items) {
        // Solo aplicamos bundle si esta línea no fue tomada ya por otra bundle de mayor priority.
        if (!bundleByLine.has(it.product_id)) bundleByLine.set(it.product_id, promo);
      }
    }

    for (const line of lines) {
      const qty = Number(line.quantity);
      const unitPrice = Number(line.unit_price);
      const manualDiscount = Number(line.discount_percent) || 0;
      const taxRate = Number(line.tax_rate);

      const baseSubtotal = qty * unitPrice * (1 - manualDiscount);
      let lineSubtotal = baseSubtotal;
      let appliedPromoCode: string | null = null;
      let appliedPromoType: string | null = null;

      const bundle = bundleByLine.get(line.product_id);
      if (bundle) {
        const items: Array<{ product_id: string; quantity: number }> = bundle.rules.items;
        const bundlePrice = Number(bundle.rules.price);
        const bundleBaseTotal = items.reduce((acc, it) => {
          const ln = lines.find((l) => l.product_id === it.product_id);
          if (!ln) return acc;
          return acc + Number(it.quantity) * Number(ln.unit_price);
        }, 0);
        if (bundleBaseTotal > 0) {
          const lineWeight = (qty * unitPrice) / bundleBaseTotal;
          lineSubtotal = +(bundlePrice * lineWeight).toFixed(2);
          appliedPromoCode = bundle.code;
          appliedPromoType = 'bundle_fixed_price';
        }
      } else {
        for (const p of promos) {
          if (p.promotion_type === 'bundle_fixed_price' || p.promotion_type === 'percent_off_basket') continue;
          const r = p.rules || {};
          let discountAmount = 0;

          if (p.promotion_type === 'nxm' && r.product_id === line.product_id) {
            const nBuy = Math.max(1, Number(r.n_buy) || 1);
            const mPay = Math.max(1, Number(r.m_pay) || nBuy);
            if (mPay < nBuy && qty >= nBuy) {
              const groups = Math.floor(qty / nBuy);
              const freeUnits = groups * (nBuy - mPay);
              discountAmount = freeUnits * unitPrice;
            }
          } else if (p.promotion_type === 'percent_off_product' && r.product_id === line.product_id) {
            const pct = Math.min(1, Math.max(0, Number(r.percent) || 0));
            discountAmount = qty * unitPrice * pct;
          } else if (p.promotion_type === 'volume_discount' && r.product_id === line.product_id) {
            const tiers: Array<{ min_qty: number; percent: number }> = Array.isArray(r.tiers) ? r.tiers : [];
            const sorted = [...tiers].sort((a, b) => Number(b.min_qty) - Number(a.min_qty));
            const tier = sorted.find((t) => qty >= Number(t.min_qty));
            if (tier) {
              const pct = Math.min(1, Math.max(0, Number(tier.percent) || 0));
              discountAmount = qty * unitPrice * pct;
            }
          } else if (p.promotion_type === 'cross_sell_discount') {
            const trigger = qtyByProduct.get(r.trigger_product_id) || 0;
            if (trigger > 0 && r.target_product_id === line.product_id) {
              const pct = Math.min(1, Math.max(0, Number(r.percent) || 0));
              discountAmount = qty * unitPrice * pct;
            }
          }

          if (discountAmount > 0) {
            lineSubtotal = +(baseSubtotal - discountAmount).toFixed(2);
            appliedPromoCode = p.code;
            appliedPromoType = p.promotion_type;
            break;
          }
        }
      }

      lineSubtotal = Math.max(0, +lineSubtotal.toFixed(2));
      let lineTax = +(lineSubtotal * taxRate).toFixed(2);
      let lineTotal = +(lineSubtotal + lineTax).toFixed(2);
      // [VTK.2] Renglón tarificado con el motor de cotizaciones: el total es el de Kepler (con
      // impuestos) al centavo y el subtotal se calcula hacia atrás. Rehacerlo desde `unit_price`
      // (4 decimales, sin impuesto, por pieza) perdía centavos. Si además aplicó una promoción
      // propia de la Suite, manda el cálculo de arriba, como siempre.
      const precioMotor = line.erp_gross_total !== null && line.erp_gross_total !== undefined && !appliedPromoCode;
      if (precioMotor) {
        lineTotal = +(Number(line.erp_gross_total) * (1 - manualDiscount)).toFixed(2);
        lineSubtotal = +(lineTotal / (1 + taxRate)).toFixed(2);
        lineTax = +(lineTotal - lineSubtotal).toFixed(2);
      }
      // Con el precio del motor no hubo promoción de la Suite: el centavo de diferencia entre
      // `unit_price` redondeado y el subtotal real no es un descuento y no se publica como tal.
      const discountAmount = precioMotor ? 0 : +Math.max(0, baseSubtotal - lineSubtotal).toFixed(2);

      const cleanedNotes = typeof line.notes === 'string' && line.notes.startsWith('Promo aplicada:')
        ? null
        : line.notes;

      await trx('commercial.order_lines')
        .where({ id: line.id })
        .update({
          line_subtotal: lineSubtotal,
          line_tax: lineTax,
          line_total: lineTotal,
          applied_promo_code: appliedPromoCode,
          applied_promo_type: appliedPromoType,
          discount_amount: discountAmount,
          notes: cleanedNotes,
        });
    }

    // Sum lines.
    const sums = await trx('commercial.order_lines')
      .where({ order_id: orderId })
      .sum({ subtotal: 'line_subtotal', tax: 'line_tax', total: 'line_total' });
    const { subtotal, tax, total } = sums[0] as {
      subtotal: string | null;
      tax: string | null;
      total: string | null;
    };
    let s = Number(subtotal) || 0;
    let t = Number(tax) || 0;
    let g = Number(total) || 0;

    let basketPromoCode: string | null = null;
    let basketDiscountAmount = 0;
    const basketPromo = promos.find((p) => p.promotion_type === 'percent_off_basket');
    if (basketPromo) {
      const pct = Math.min(1, Math.max(0, Number(basketPromo.rules?.percent) || 0));
      const minOrder = Number(basketPromo.min_order_amount) || 0;
      if (pct > 0 && g >= minOrder) {
        const totalBefore = g;
        s = +(s * (1 - pct)).toFixed(2);
        t = +(t * (1 - pct)).toFixed(2);
        g = +(s + t).toFixed(2);
        basketPromoCode = basketPromo.code;
        basketDiscountAmount = +(totalBefore - g).toFixed(2);
      }
    }

    await trx('commercial.orders')
      .where({ id: orderId })
      .update({
        subtotal: s,
        tax_total: t,
        total: g,
        balance_due: g,
        basket_promo_code: basketPromoCode,
        basket_discount_amount: basketDiscountAmount,
        updated_at: trx.fn.now(),
      });
  }

  /**
   * Lee promociones activas del tenant ordenadas por priority (menor = más fuerte).
   * Filtra por vigencia (starts_at/ends_at) y por flag `active`.
   * Ignora `applies_to_customer_ids` por ahora (todas se asumen all_customers
   * en beta).
   */
  private async loadActivePromotions(trx: any): Promise<any[]> {
    const now = new Date();
    return trx('commercial.promotions')
      .where({ active: true })
      .whereNull('deleted_at')
      .andWhere((q: any) => {
        q.whereNull('starts_at').orWhere('starts_at', '<=', now);
      })
      .andWhere((q: any) => {
        q.whereNull('ends_at').orWhere('ends_at', '>=', now);
      })
      .orderBy('priority', 'asc')
      .orderBy('code', 'asc');
  }

  private async nextCode(trx: any): Promise<string> {
    const tenantId = this.tenantCtx.requireTenantId();
    const year = new Date().getFullYear();

    // Atomic upsert + increment
    const [{ current_value }] = await trx.raw(
      `
      INSERT INTO commercial.order_sequences (tenant_id, year, current_value)
      VALUES (?, ?, 1)
      ON CONFLICT (tenant_id, year) DO UPDATE
        SET current_value = commercial.order_sequences.current_value + 1,
            updated_at = now()
      RETURNING current_value
      `,
      [tenantId, year],
    ).then((r: any) => r.rows);

    const padded = String(current_value).padStart(5, '0');
    return `PD-${year}-${padded}`;
  }

  private async findDefaultPriceListId(trx: any): Promise<string | null> {
    const pl = await trx('commercial.price_lists')
      .where({ is_default: true, active: true })
      .whereNull('deleted_at')
      .first();
    return pl?.id || null;
  }

  private requireUserId(): string {
    const ctx = this.tenantCtx.get();
    if (!ctx?.userId) {
      throw new BadRequestException(
        'Usuario no identificado — orders requiere request autenticado',
      );
    }
    return ctx.userId;
  }
}

/**
 * `[MCP.21]` Los cambios de «Modificar pedido», validados antes de tocar nada: cada uno es quitar O una
 * cantidad > 0; sin renglones repetidos; unidad y factor, si vienen, con forma. Un error es 400.
 */
export function validarCambios(v: unknown): OrderModifyChange[] {
  if (!Array.isArray(v)) throw new BadRequestException('changes tiene que ser una lista.');
  if (v.length > MAX_CAMBIOS_PEDIDO) throw new BadRequestException(`Son más de ${MAX_CAMBIOS_PEDIDO} cambios a la vez.`);
  const vistos = new Set<string>();
  return v.map((x) => {
    const c = (x ?? {}) as Record<string, unknown>;
    const id = typeof c['line_id'] === 'string' ? c['line_id'] : '';
    if (!UUID_REGEX.test(id)) throw new BadRequestException('Un cambio no dice a qué producto del pedido.');
    if (vistos.has(id)) throw new BadRequestException('El mismo producto viene dos veces en los cambios.');
    vistos.add(id);
    if (c['remove'] === true) return { line_id: id, remove: true };
    const q = c['quantity'];
    if (typeof q !== 'number' || !Number.isFinite(q) || q <= 0) {
      throw new BadRequestException('La cantidad tiene que ser mayor que 0 (para dejarlo en 0, quítalo).');
    }
    const u = c['qty_unit'];
    const f = c['qty_factor'];
    if (u != null && (typeof u !== 'string' || !u.trim() || u.length > 20)) throw new BadRequestException('La unidad no es válida.');
    if (f != null && (typeof f !== 'number' || !Number.isFinite(f) || f <= 0)) throw new BadRequestException('El factor de la unidad no es válido.');
    return { line_id: id, quantity: q, qty_unit: (u as string | null) ?? null, qty_factor: (f as number | null) ?? null };
  });
}

/** `[MCP.34]` El motivo de no pasar a venta, como el error HTTP que entiende la app. */
function httpDeNoSePasa(e: NoSePasaAVenta): Error {
  if (e.http === 404) return new NotFoundException(e.message);
  if (e.http === 403) return new ForbiddenException(e.message);
  if (e.http === 400) return new BadRequestException(e.message);
  return new ConflictException(e.message);
}
