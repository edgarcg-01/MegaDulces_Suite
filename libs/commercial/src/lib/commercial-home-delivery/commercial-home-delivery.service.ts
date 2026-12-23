import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { TenantKnexService, TenantContextService, normalizeMxPhone, toE164Mx } from '@megadulces/platform-core';
import { CommercialCustomersService } from '../commercial-customers/commercial-customers.service';
import { CommercialOrdersService } from '../commercial-orders/commercial-orders.service';
import { frenarSiYaSeCobro } from '../commercial-orders/pedido-cobrado';
import { CommercialPaymentsService } from '../commercial-payments/commercial-payments.service';
import { AlertsService } from '../commercial-alerts/alerts.service';
import {
  DELIVERY_OUTCOMES,
  HomeDeliveryIntakeDto,
  RecordDeliveryOutcomeDto,
} from './dto/home-delivery.dto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHANNELS = ['phone', 'whatsapp', 'social', 'walk_in'];

/** Radio de validación de entrega (m). El repartidor debe estar en el domicilio. */
const GEOFENCE_RADIUS_M = 20;

/** Distancia haversine en metros entre dos coords. */
function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Fase LM.2 — intake de pedidos a domicilio (recepción por tel/WhatsApp/redes).
 *
 * Orquesta el flujo del SOP §5: resuelve el cliente (de cartera o casual con
 * alta rápida), arma el pedido con dirección ad-hoc + canal + ETA, y lo deja
 * `confirmed` (stock reservado). Reusa la secuencia probada createDraft →
 * replaceLines → place (misma que vendedor/portal); no fully-atomic entre pasos
 * (un fallo tardío deja un draft cancelable), consistente con esos flujos.
 *
 * Geocoding del domicilio (lat/lng) se difiere a LM.3: si el UI manda coords
 * en delivery_address se persisten; si no, la dirección viaja como texto.
 */
@Injectable()
export class CommercialHomeDeliveryService {
  private readonly logger = new Logger(CommercialHomeDeliveryService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly customers: CommercialCustomersService,
    private readonly orders: CommercialOrdersService,
    private readonly payments: CommercialPaymentsService,
    private readonly tenantCtx: TenantContextService,
    private readonly alerts: AlertsService,
  ) {}

  async createIntake(dto: HomeDeliveryIntakeDto) {
    if (!dto.delivery_address || !dto.delivery_address.street)
      throw new BadRequestException('delivery_address.street requerido');
    if (!CHANNELS.includes(dto.delivery_channel))
      throw new BadRequestException(`delivery_channel inválido: ${dto.delivery_channel}`);
    if (!Array.isArray(dto.lines) || dto.lines.length === 0)
      throw new BadRequestException('El pedido requiere al menos una línea');

    const customerId = await this.resolveCustomer(dto);
    const warehouseId = await this.resolveWarehouse(dto.warehouse_id);

    const draft = await this.orders.createDraft({
      customer_id: customerId,
      warehouse_id: warehouseId,
      delivery_type: 'home_delivery',
      delivery_address: dto.delivery_address,
      delivery_channel: dto.delivery_channel,
      promised_eta_min: dto.promised_eta_min,
      notes: dto.notes,
    });

    await this.orders.replaceLines(draft.id, {
      lines: dto.lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity })),
    });

    const order = await this.orders.place(draft.id);
    return order;
  }

  /**
   * Fase LM.4 — el repartidor cierra la parada.
   *
   * - `delivered`: exige evidencia (firma | foto | confirmación WhatsApp; regla
   *   dura §9), entrega+cobra (deliverAndCollect: fulfill + pago atómicos) y
   *   marca la parada `entregado` con POD/firma.
   * - incidencia (§10): marca la parada y, si el cliente RECHAZA, cancela el
   *   pedido → libera la reserva de stock. `not_located`/`wrong_address` dejan la
   *   parada `no_entregado` y el pedido vivo para reintento.
   *
   * Opera sobre commercial.home_deliveries (tabla propia de Reparto, desacoplada
   * de logística). `recipientId` = id de la parada (home_deliveries.id).
   */
  async recordDeliveryOutcome(recipientId: string, dto: RecordDeliveryOutcomeDto) {
    if (!UUID_RE.test(recipientId)) throw new BadRequestException('recipientId inválido');
    if (!DELIVERY_OUTCOMES.includes(dto?.outcome))
      throw new BadRequestException(`outcome inválido: ${dto?.outcome}`);

    const recipient = await this.tk.run((trx) =>
      trx('commercial.home_deliveries').where({ id: recipientId }).whereNull('deleted_at').first(),
    );
    if (!recipient) throw new NotFoundException(`Parada ${recipientId} no encontrada`);
    if (recipient.status === 'entregado')
      throw new ConflictException('La parada ya fue entregada');
    const orderId: string | null = recipient.order_id || null;

    if (dto.outcome === 'delivered') {
      // Firma del cliente OBLIGATORIA (§9 SOP). No es opcional ni a criterio del
      // repartidor: sin firma no hay entrega. Foto/WhatsApp son evidencia extra.
      if (!dto.signature_url)
        throw new BadRequestException('Entrega requiere la firma del cliente');

      // VALIDACIÓN DE UBICACIÓN (autoritativa en servidor). Si la parada tiene
      // coordenadas, el repartidor DEBE estar en el domicilio: distancia − precisión
      // ≤ 20 m (tolerancia por margen de error GPS, capada a 100 m). Sin ubicación
      // no se entrega. Paradas sin coordenada no se pueden geo-validar → se permite
      // solo con override manual explícito (arrived_manual).
      const target = this.parseCoords(recipient.delivery_address);
      if (target) {
        if (dto.gps_lat == null || dto.gps_lng == null)
          throw new BadRequestException('Se requiere tu ubicación GPS para validar la entrega.');
        const dist = haversineM(dto.gps_lat, dto.gps_lng, target.lat, target.lng);
        const tol = Math.min(Math.max(Number(dto.gps_accuracy) || 0, 0), 100);
        if (dist - tol > GEOFENCE_RADIUS_M)
          throw new BadRequestException(
            `Debes estar en el domicilio para entregar (estás a ~${Math.round(dist)} m).`,
          );
      } else if (!dto.arrived_manual) {
        throw new BadRequestException('Confirma que llegaste al domicilio (parada sin ubicación en mapa).');
      }

      // El MONTO lo fija el ticket, no el repartidor: se cobra exactamente
      // `amount_to_collect` de la parada. El repartidor solo captura método y
      // efectivo recibido (para el cambio); cualquier `amount` que mande se ignora.
      const lockedAmount = Number(recipient.amount_to_collect) || 0;

      let payment: any = null;
      let order: any = null;
      if (orderId) {
        // Intake propio: fulfill (consume stock) + cobro atómico contra la orden.
        const orderPayment = dto.payment
          ? { method: dto.payment.method, amount: lockedAmount, cash_received: dto.payment.cash_received, reference: dto.payment.reference, order_id: orderId }
          : undefined;
        const res = await this.payments.deliverAndCollect(orderId, { payment: orderPayment });
        order = res.order;
        payment = res.payment;
      } else if (recipient.kepler_folio && recipient.collect_on_delivery && dto.payment) {
        // Parada Kepler COD: cobro ligado al folio (sin orden; entra al arqueo).
        // Monto fijo del ticket (lockedAmount), no el que teclee el repartidor.
        payment = await this.payments.recordKeplerPayment({
          kepler_folio: recipient.kepler_folio,
          kepler_serie: recipient.kepler_serie,
          kepler_warehouse_code: recipient.kepler_warehouse_code,
          method: dto.payment.method,
          amount: lockedAmount,
          cash_received: dto.payment.cash_received,
          reference: dto.payment.reference,
        });
      }

      await this.tk.run((trx) =>
        trx('commercial.home_deliveries').where({ id: recipientId }).update({
          status: 'entregado',
          delivered_to: dto.delivered_to || recipient.customer_name || null,
          proof_photo_url: dto.proof_photo_url || null,
          signature_url: dto.signature_url || null,
          whatsapp_confirmed: !!dto.whatsapp_confirmed,
          gps_lat: dto.gps_lat ?? null,
          gps_lng: dto.gps_lng ?? null,
          incident_type: null,
          delivered_at: trx.fn.now(), // habilita KPI de tiempo de entrega (LM.8)
          updated_at: trx.fn.now(),
        }),
      );

      // Aviso in-app: entrega completada (seguimiento del encargado en tienda).
      const tenantId = this.tenantCtx.get()?.tenantId;
      if (tenantId) {
        this.alerts.emitDeliveryDelivered(tenantId, {
          delivery_id: recipientId,
          folio: recipient.folio,
          rider_user_id: recipient.rider_user_id || null,
          customer_name: recipient.customer_name || 'Cliente',
          delivered_at: new Date().toISOString(),
          collected_amount: payment ? Number(payment.amount) || null : null,
        });
      }
      return { recipient_id: recipientId, status: 'entregado', order, payment };
    }

    // ── Incidencia ──
    const rejected = dto.outcome === 'customer_rejected';
    if (rejected && !dto.incident_notes)
      throw new BadRequestException('El rechazo requiere motivo (incident_notes)');

    await this.tk.run(async (trx) => {
      // [MCP.72.1] Antes de marcar la parada: si el pedido ya no se puede cancelar, no queda «rechazado» con el pedido vivo.
      if (rejected && orderId) await frenarSiYaSeCobro(trx, orderId, 'cancelar');
      await trx('commercial.home_deliveries').where({ id: recipientId }).update({
        status: rejected ? 'rechazado' : 'no_entregado',
        incident_type: dto.outcome,
        incident_notes: dto.incident_notes || null,
        attempted_at: dto.attempted_at || trx.fn.now(),
        updated_at: trx.fn.now(),
      });
    });

    // Rechazo → cancelar el pedido libera la reserva de stock.
    if (rejected && orderId) {
      await this.orders.cancel(orderId, dto.incident_notes || 'Rechazo en entrega');
    }

    return {
      recipient_id: recipientId,
      status: rejected ? 'rechazado' : 'no_entregado',
      incident_type: dto.outcome,
      order_cancelled: rejected && !!orderId,
    };
  }

  /** Extrae {lat,lng} del delivery_address (JSONB o string). null si no hay coords válidas. */
  private parseCoords(deliveryAddress: any): { lat: number; lng: number } | null {
    if (!deliveryAddress) return null;
    const a = typeof deliveryAddress === 'string' ? JSON.parse(deliveryAddress) : deliveryAddress;
    const lat = Number(a?.lat);
    const lng = Number(a?.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }

  /** Cliente de cartera (customer_id) o casual: reusa por teléfono, o alta rápida. */
  private async resolveCustomer(dto: HomeDeliveryIntakeDto): Promise<string> {
    if (dto.customer_id) {
      if (!UUID_RE.test(dto.customer_id)) throw new BadRequestException('customer_id inválido');
      return dto.customer_id;
    }
    if (!dto.casual?.name || !dto.casual?.phone)
      throw new BadRequestException('Falta customer_id o casual {name, phone}');

    const phone = dto.casual.phone.trim();
    const canonical = normalizeMxPhone(phone);
    // Dedup por teléfono NORMALIZADO (FIQ.0 / ADR-036): matchea whatsapp o phone
    // aunque llegue en formatos distintos (521 vs 52 vs +52) — no duplica casuales.
    const existing = await this.tk.run((trx) => {
      const q = trx('commercial.customers').whereNull('deleted_at');
      if (canonical) {
        q.where((b) => {
          b.whereRaw('public.mx_normalize_phone(whatsapp) = ?', [canonical]).orWhereRaw(
            'public.mx_normalize_phone(phone) = ?',
            [canonical],
          );
        });
      } else {
        q.where({ phone });
      }
      return q.first();
    });
    if (existing) return existing.id;

    const digits = (canonical || phone.replace(/\D/g, '')).slice(-10) || 'SN';
    const base = { name: dto.casual.name.trim(), phone, is_casual: true };
    // El único de `code` es TOTAL (incluye soft-deleted): un casual borrado con el
    // mismo teléfono chocaría 23505 (el dedup solo mira no-borrados). Retry con sufijo.
    let created;
    try {
      created = await this.customers.create({ code: `CAS-${digits}`, ...base });
    } catch (e: any) {
      if (e?.code === '23505' || /unique|duplicate/i.test(e?.message || '')) {
        const suffix = Date.now().toString(36).slice(-4).toUpperCase();
        created = await this.customers.create({ code: `CAS-${digits}-${suffix}`, ...base });
      } else {
        throw e;
      }
    }
    // Guardar whatsapp E.164 canónico para que el bot reconozca al casual la próxima.
    // Defensivo contra el índice UNIQUE parcial (tenant_id, whatsapp): si colisiona, se deja null.
    if (canonical) {
      try {
        await this.tk.run((trx) =>
          trx('commercial.customers').where({ id: created.id }).update({ whatsapp: toE164Mx(canonical) }),
        );
      } catch (e: any) {
        this.logger.warn(`No se pudo setear whatsapp del casual ${created.id} (${e?.message}).`);
      }
    }
    return created.id;
  }

  /** Warehouse dado o el default del tenant (is_default, activo). */
  private async resolveWarehouse(warehouseId?: string): Promise<string> {
    if (warehouseId) {
      if (!UUID_RE.test(warehouseId)) throw new BadRequestException('warehouse_id inválido');
      return warehouseId;
    }
    const wh = await this.tk.run((trx) =>
      trx('commercial.warehouses')
        .whereNull('deleted_at')
        .where({ active: true })
        .orderBy('is_default', 'desc')
        .orderBy('name', 'asc')
        .first(),
    );
    if (!wh) throw new NotFoundException('No hay warehouse activo para la entrega');
    return wh.id;
  }
}
