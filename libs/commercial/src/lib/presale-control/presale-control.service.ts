import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, ScopeService, branchKeySql, usarCodigo } from '@megadulces/platform-core';
import type {
  PresaleCandidate,
  PresaleCandidatesResponse,
  PresaleCustomerBranchKeyRequest,
  PresaleCustomerBranchKeyResponse,
  PresaleDetail,
  PresaleLink,
  PresaleLinkBlock,
  PresaleLinkResponse,
  PresaleListResponse,
  PresaleOrderRow,
} from '@megadulces/contracts';
import { relojMx } from '../warehouse-orders/warehouse-orders.engine';
import { razonDeHistoria } from '../commercial-orders/reagendar.engine';
import {
  bloqueoDeLiga,
  claveCliente,
  claveDelPedido,
  compararRenglones,
  contarPorEtapa,
  decidirClaveSucursal,
  etapaDe,
  estadoNotaCredito,
  normalizarClaveKepler,
  MAX_REINTENTOS_ENTREGA,
  entregableEnGuia,
  partesFolio,
  requiereDevolucion,
  semaforo,
  STATUS_EN_MESA,
  type RenglonDocumento,
  type RenglonPedido,
} from './presale-control.engine';
import { otrosRegistros } from './registros-cliente';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ventana de lo YA cerrado que se sigue mostrando (entregado/cancelado), en días. */
const DIAS_CERRADOS_DEFAULT = 7;
/** Tope de filas de la lista. Si se alcanza, la respuesta lo DECLARA (`truncated`). */
const MAX_FILAS = 500;
/** Cuántos documentos candidatos se devuelven como máximo. */
const MAX_CANDIDATOS = 30;
/**
 * Cuántos documentos recientes se leen ANTES de ordenar por productos en común. Más que
 * `MAX_CANDIDATOS` a propósito: un cliente frecuente de mostrador puede tener muchos tickets desde
 * la captura, y cortar antes de ordenar dejaría fuera justo el que comparte los productos.
 */
const VENTANA_CANDIDATOS = 100;
/** Hasta cuántos días atrás se cuentan los documentos POSIBLES en la lista (no en la búsqueda). */
const DIAS_POSIBLES = 60;

type Partes = { sucursal: string; doc_prefix: string; folio: string };

/**
 * `[MCP.4.1]` Sucursal de KEPLER del almacén del pedido: `warehouses.kepler_code` (el crosswalk
 * canónico, mig 20260815130000) cuando es de 2 dígitos; si no, la llave canónica (`branchKeySql`).
 * Es la que se usa para buscar tickets: Morelia Madero corre Wincaja como `32` pero cobra en
 * Kepler como `07` (confirmado por Francisco, 2026-10-08).
 */
/** `[MCP.6]` Subconsulta: el pedido `o` tiene una entrega de conformidad registrada en una guía. */
export const ENTREGADO_SQL = `SELECT 1 FROM commercial.load_guide_orders e0
                         WHERE e0.order_id = o.id AND e0.tenant_id = o.tenant_id AND e0.status = 'entregado'`;

/** `[MCP.7]` Veces que el pedido salió en una guía y volvió sin entregarse (cuenta para los reintentos). */
const FALLIDOS_SQL = `(SELECT count(*) FROM commercial.load_guide_orders f0
                          JOIN commercial.load_guides fg ON fg.id = f0.guide_id AND fg.tenant_id = f0.tenant_id
                         WHERE f0.order_id = o.id AND f0.tenant_id = o.tenant_id
                           AND f0.status IN ('regreso', 'no_entregado') AND fg.status <> 'cancelada')::int`;

/** `[MCP.3.13]` La misma sucursal Kepler, para otro alias de `commercial.warehouses`. */
export const sucursalKeplerSql = (alias: string): string =>
  `CASE WHEN ${alias}.kepler_code ~ '^[0-9]{2}$' THEN ${alias}.kepler_code ELSE ${branchKeySql(alias)} END`;
const SUCURSAL_KEPLER_SQL = sucursalKeplerSql('w');

/**
 * `[MCP.1]` / `[MCP.4]` Mesa de Control de Preventa (Fase MCP, ADR-089).
 *
 * ── Qué es "preventa" (UNA definición) ───────────────────────────────────────────────────
 * `commercial.orders` con `requested_delivery_date` y `delivery_type = 'route'`: lo que levanta el
 * vendedor en `apps/vendor` (`place()` es quien decide "no aparta stock" por tener fecha). El
 * `is_preventa` de `list()` (autor `customer_b2b`, portal) es OTRA cosa y no entra aquí.
 *
 * ── El documento de Kepler NO se copia ──────────────────────────────────────────────────
 * Se lee en vivo de `analytics.erp_sale_tickets` / `_lines` (vistas sobre `kepler_ods`). Sólo la
 * liga es dato propio (`commercial.order_kepler_documents`).
 *
 * ⚠️ Esas vistas NO tienen RLS (su migración 20260918160000: "el consumidor filtra `tenant_id`
 * explícito"). Por eso TODA lectura de ellas lleva `tenant_id = ?`: sin eso, el pedido de otro
 * tenant con la misma clave de cliente vería y podría ligar tickets de Mega Dulces.
 *
 * ⚠️ Se filtran por las PARTES del folio (sucursal, prefijo, folio), nunca por `folio_digital`,
 * que es una concatenación y no usa índice (medido: 82/436 ms contra 10/9 ms).
 *
 * ── Alcance ──────────────────────────────────────────────────────────────────────────────
 * Por SUCURSAL, no por almacén: `ScopeService.readParam(query, 'warehouse')` da las llaves de 2
 * dígitos del alcance, y se comparan contra la sucursal Kepler del almacén del pedido Y contra su
 * llave canónica. `[MCP.4.1]` Filtrar por id de almacén vivo escondía los pedidos hechos contra un
 * almacén ya dado de baja (Morelia: `MD-32` se dio de baja el 2026-09-11 y lo reemplazó `07`).
 * `null` = sin recorte, `[]` = alcance vacío. Detalle, candidatos y liga validan el mismo alcance:
 * un pedido fuera de él responde 404, no 403, para no confirmar que existe.
 *
 * ── Declarado (ADR-056) ──────────────────────────────────────────────────────────────────
 * La CANCELACIÓN de un ticket de caja en Kepler no está decodificada: en `U-D-10`, `kdm1.c43` es el
 * estado de FACTURACIÓN (F/N/R/A, medido 2026-10-08: cero `C` en 30 días), no la cancelación de
 * los otros documentos. Hasta decodificarla, un ticket cancelado puede aparecer como candidato.
 */
@Injectable()
export class PresaleControlService {
  private readonly logger = new Logger(PresaleControlService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  // ─────────────────────────────────────────────────────────────── lista ──

  async list(query: Record<string, unknown> | undefined): Promise<PresaleListResponse> {
    const hoy = relojMx(new Date()).fecha;
    const tenantId = this.tenantCtx.requireTenantId();
    const almacenes = await this.scope.readParam(query, 'warehouse', 'warehouse/presale');
    if (almacenes !== null && almacenes.length === 0) {
      return {
        data: [], count: 0, truncated: false, by_stage: contarPorEtapa([]), overdue: 0, scope: 'ninguno', today: hoy,
      };
    }
    const diasRaw = Number(query?.['closed_days']);
    const dias = Number.isFinite(diasRaw) && diasRaw >= 0 && diasRaw <= 90 ? Math.floor(diasRaw) : DIAS_CERRADOS_DEFAULT;

    return this.tk.run(async (trx) => {
      const filas = await this.leerPedidos(trx, { almacenes, diasCerrados: dias });
      const data = await this.completar(trx, tenantId, filas, hoy);
      return {
        data,
        count: data.length,
        truncated: filas.length >= MAX_FILAS,
        by_stage: contarPorEtapa(data.map((r) => r.stage)),
        overdue: data.filter((r) => r.due === 'vencido').length,
        scope: almacenes === null ? 'todos' : 'recortado',
        today: hoy,
      };
    });
  }

  // ───────────────────────────────────────────────────────────── detalle ──

  async detail(orderId: string, query?: Record<string, unknown>): Promise<PresaleDetail> {
    const hoy = relojMx(new Date()).fecha;
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const fila = await this.pedidoEnAlcance(trx, orderId, query);
      const [order] = await this.completar(trx, tenantId, [fila], hoy);

      const { rows: history } = await trx.raw(
        `SELECT h.from_status, h.to_status, h.changed_at, h.reason, h.changed_by_username, h.snapshot
           FROM commercial.order_status_history h
          WHERE h.order_id = ?
          ORDER BY h.changed_at ASC`,
        [orderId],
      );

      const { rows: links } = await trx.raw(
        `SELECT d.sucursal, d.folio_digital, d.link_source, d.linked_at, d.unlinked_at, d.unlink_reason,
                u.nombre AS linked_by_name
           FROM commercial.order_kepler_documents d
           LEFT JOIN identity.users u ON u.id = d.linked_by AND u.tenant_id = d.tenant_id
          WHERE d.order_id = ?
          ORDER BY d.linked_at DESC`,
        [orderId],
      );
      // Los datos del documento (fecha, caja, total) se leen aparte y por partes del folio.
      const docs = await this.leerDocumentos(trx, tenantId, links.map((l: { folio_digital: string }) => l.folio_digital));

      const compare = order.link ? await this.comparar(trx, tenantId, orderId, order.link.folio_digital) : [];

      return {
        order,
        history: history.map((h: Record<string, unknown>) => ({
          from_status: (h['from_status'] as string) ?? null,
          to_status: h['to_status'] as string,
          changed_at: new Date(h['changed_at'] as string).toISOString(),
          // [MCP.29] Un cambio de día no cambia de estado: el texto dice qué pasó.
          reason: razonDeHistoria({
            from_status: (h['from_status'] as string) ?? null, to_status: h['to_status'] as string,
            reason: (h['reason'] as string) ?? null, snapshot: h['snapshot'],
          }),
          changed_by_username: (h['changed_by_username'] as string) ?? null,
        })),
        compare,
        links: links.map((l: Record<string, unknown>) => ({
          ...this.mapLink({ ...l, ...(docs.get(l['folio_digital'] as string) ?? {}) }),
          unlinked_at: l['unlinked_at'] ? new Date(l['unlinked_at'] as string).toISOString() : null,
          unlink_reason: (l['unlink_reason'] as string) ?? null,
        })),
      };
    });
  }

  // ────────────────────────────────────────────────────────── candidatos ──

  /**
   * Documentos de Kepler del cliente que podrían ser el cobro del pedido: misma sucursal, misma
   * clave de cliente, desde el día de captura hasta hoy. Se ordenan por cuántos productos del
   * pedido traen (medido: el ticket correcto trae los mismos productos) y luego por fecha.
   * Los ya ligados a OTRO pedido vivo se devuelven marcados: se ven, no se eligen.
   */
  async candidates(orderId: string, query?: Record<string, unknown>): Promise<PresaleCandidatesResponse> {
    const hoy = relojMx(new Date()).fecha;
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const fila = await this.pedidoEnAlcance(trx, orderId, query);
      const desde = fila['created_date'] as string;
      const bloqueo = await this.bloqueo(trx, tenantId, fila);
      if (bloqueo) return { order_id: orderId, link_block: bloqueo, from: desde, to: hoy, data: [] };

      const data = await this.candidatosDeLaMesa(trx, tenantId, fila, desde, hoy);
      return { order_id: orderId, link_block: null, from: desde, to: hoy, data };
    });
  }

  // ─────────────────────────────────────────────────────────── ligar ──

  async link(orderId: string, folioDigital: string, query?: Record<string, unknown>): Promise<PresaleLinkResponse> {
    const folio = String(folioDigital ?? '').trim();
    const partes = partesFolio(folio);
    if (!partes) throw new BadRequestException('folio_digital inválido (ej. 04UD1003-0002097)');
    const userId = this.tenantCtx.get()?.userId || null;
    if (!userId) throw new UnauthorizedException('Sin usuario en la sesión: la liga necesita autor.');
    const tenantId = this.tenantCtx.requireTenantId();
    const hoy = relojMx(new Date()).fecha;

    return this.tk.run(async (trx) => {
      const fila = await this.pedidoEnAlcance(trx, orderId, query, true);
      await this.sinEntregaEnGuia(trx, orderId);
      const viva = await this.ligaViva(trx, orderId);
      if (viva) {
        throw new ConflictException(`El pedido ya tiene el documento ${viva}. Corrígelo primero.`);
      }
      await this.ligarDocumento(trx, { fila, folio, partes, source: 'mesa', userId, tenantId, hoy });
      return { ok: true as const, order_id: orderId, folio_digital: folio };
    });
  }

  /**
   * `[MCP.6]` Liga el documento DESDE EL CELULAR, al entregar. El llamador ya validó que el pedido va
   * en una guía de quien entrega (no se usa el alcance de la mesa). Si el pedido ya tiene ESE
   * documento ligado (lo ligó la mesa) no hace nada; si tiene OTRO, se detiene: lo corrige la caja.
   */
  async ligarDesdeCampo(trx: Knex.Transaction, orderId: string, folioDigital: string, userId: string): Promise<string> {
    const folio = String(folioDigital ?? '').trim();
    const partes = partesFolio(folio);
    if (!partes) throw new BadRequestException('folio_digital inválido (ej. 04UD1003-0002097)');
    const [fila] = await this.leerPedidos(trx, { almacenes: null, orderId });
    if (!fila) throw new NotFoundException('Pedido de preventa no encontrado.');
    if (!entregableEnGuia(fila['status'])) {
      throw new ConflictException(`El pedido está ${fila['status'] as string}: no se entrega. Regrésalo a caja.`);
    }
    const viva = await this.ligaViva(trx, orderId);
    if (viva === folio) return folio;
    if (viva) {
      throw new ConflictException(`El pedido ya tiene ligado el documento ${viva}. Si no es el que entregas, pide en caja que lo corrijan.`);
    }
    await this.ligarDocumento(trx, {
      fila, folio, partes, source: 'celular', userId,
      tenantId: this.tenantCtx.requireTenantId(), hoy: relojMx(new Date()).fecha,
    });
    return folio;
  }

  /**
   * `[MCP.40.2.2]` El pedido para cobrar en Kepler: con el alcance de la mesa y el candado del pedido (serializa dos clics
   * sobre el mismo pedido), su bloqueo de liga (cliente sin clave, de otra sucursal…) y su liga viva.
   */
  async pedidoParaCobrar(
    trx: Knex.Transaction, orderId: string, query: Record<string, unknown> | undefined,
  ): Promise<{ fila: Record<string, unknown>; bloqueo: PresaleLinkBlock | null; ligado: string | null }> {
    const fila = await this.pedidoEnAlcance(trx, orderId, query, true);
    const bloqueo = await this.bloqueo(trx, this.tenantCtx.requireTenantId(), fila);
    return { fila, bloqueo, ligado: await this.ligaViva(trx, orderId) };
  }

  /**
   * `[MCP.40.2.2]` Liga el ticket que la Suite ACABA de escribir en Kepler (D14). No pasa por los candidatos del ODS: el
   * ticket todavía no se replica, y no hace falta adivinarlo — lo escribió la Suite con la marca de este pedido. Si el pedido
   * ya tiene ese mismo documento (un reintento), no hace nada; si tiene otro, se detiene.
   */
  async ligarDesdeSuite(
    trx: Knex.Transaction, fila: Record<string, unknown>, folioDigital: string, userId: string,
    // [MCP.77] D3: con qué medio lo cobró la Suite. `null` = no se sabe (el ticket ya estaba en Kepler).
    paymentMethod: string | null = null,
  ): Promise<void> {
    const folio = String(folioDigital ?? '').trim();
    const partes = partesFolio(folio);
    if (!partes) throw new BadRequestException(`folio_digital inválido: ${folio}`);
    const viva = await this.ligaViva(trx, fila['id'] as string);
    if (viva === folio) return;
    if (viva) throw new ConflictException(`El pedido ya tiene ligado el documento ${viva}: no se liga ${folio}.`);
    try {
      await trx('commercial.order_kepler_documents').insert({
        tenant_id: this.tenantCtx.requireTenantId(),
        order_id: fila['id'] as string,
        sucursal: partes.sucursal,
        folio_digital: folio,
        link_source: 'suite',
        linked_by: userId,
        ...(paymentMethod ? { payment_method: paymentMethod } : {}),
      });
    } catch (e) {
      if (/ux_okd_|duplicate key/i.test((e as Error).message)) {
        throw new ConflictException('Ese documento o este pedido se acaban de ligar en otra pantalla.');
      }
      throw e;
    }
    this.logger.log(`[MCP.40] ${fila['code'] as string} ↔ ${folio} ligado al escribirlo la Suite, por ${userId}`);
  }

  /**
   * `[MCP.6]` Con el pedido ya entregado en su guía, la liga queda congelada: el cobro que registró
   * quien entregó es de ESE documento. Corregirla es devolución + NC en Kepler, no un cambio aquí.
   */
  private async sinEntregaEnGuia(trx: Knex.Transaction, orderId: string): Promise<void> {
    const e = await trx('commercial.load_guide_orders').where({ order_id: orderId, status: 'entregado' }).first('id');
    if (e) throw new ConflictException('El pedido ya se entregó con su documento: la liga ya no se cambia.');
  }

  private async ligaViva(trx: Knex.Transaction, orderId: string): Promise<string | null> {
    const viva = await trx('commercial.order_kepler_documents')
      .where({ order_id: orderId })
      .whereNull('unlinked_at')
      .first('folio_digital');
    return (viva?.folio_digital as string) ?? null;
  }

  /** Las validaciones de la liga, UNA sola vez para la mesa y el celular. */
  private async ligarDocumento(
    trx: Knex.Transaction,
    a: { fila: Record<string, unknown>; folio: string; partes: Partes; source: 'mesa' | 'celular'; userId: string; tenantId: string; hoy: string },
  ): Promise<void> {
    const { fila, folio, partes, source, userId, tenantId, hoy } = a;
    if (fila['status'] !== 'confirmed') {
      throw new ConflictException(`El pedido está ${fila['status'] as string}: sólo se liga un pedido confirmado.`);
    }
    const bloqueo = await this.bloqueo(trx, tenantId, fila);
    if (bloqueo) throw new ConflictException(`No se puede ligar: ${bloqueo}.`);

    // El documento tiene que ser UNO de los candidatos de este pedido: misma sucursal, mismo
    // cliente, desde la captura. Ligar un folio arbitrario cobraría el ticket de otra persona.
    // [MCP.89] En la caja también vale el ticket de OTRO registro del mismo cliente; en el celular no: lo decide la cajera.
    const cands = source === 'mesa'
      ? await this.candidatosDeLaMesa(trx, tenantId, fila, fila['created_date'] as string, hoy, partes)
      : await this.buscarCandidatos(trx, tenantId, fila, fila['created_date'] as string, hoy, partes);
    const c = cands.find((x) => x.folio_digital === folio);
    if (!c) {
      throw new BadRequestException('Ese documento no es de este cliente, de esta sucursal o es anterior al pedido.');
    }
    if (c.linked_to_order_code) {
      throw new ConflictException(`Ese documento ya está ligado al pedido ${c.linked_to_order_code}.`);
    }

    // Un documento que quedó ligado a un pedido CANCELADO se libera aquí, con autor y motivo.
    // Sin esto, una liga equivocada en un pedido que luego se canceló bloquearía el documento
    // para siempre (la llave única es sobre la liga viva, sin importar el estado del pedido).
    await trx('commercial.order_kepler_documents as d')
      .where('d.folio_digital', folio)
      .whereNull('d.unlinked_at')
      .whereExists(function () {
        this.select(trx.raw('1'))
          .from('commercial.orders as o')
          .whereRaw('o.id = d.order_id AND o.tenant_id = d.tenant_id')
          .andWhere('o.status', 'cancelled');
      })
      .update({
        unlinked_at: trx.fn.now(),
        unlinked_by: userId,
        unlink_reason: `Liberado al ligarlo a ${fila['code'] as string}: el pedido anterior está cancelado.`,
      });

    try {
      await trx('commercial.order_kepler_documents').insert({
        tenant_id: tenantId,
        order_id: fila['id'] as string,
        sucursal: c.sucursal,
        folio_digital: folio,
        link_source: source,
        linked_by: userId,
      });
    } catch (e) {
      // Carrera: otro usuario lo ligó entre la validación y el insert. La llave única lo frena.
      if (/ux_okd_|duplicate key/i.test((e as Error).message)) {
        throw new ConflictException('Ese documento o este pedido se acaban de ligar en otra pantalla.');
      }
      throw e;
    }
    this.logger.log(`[MCP.4] ${fila['code'] as string} ↔ ${folio} ligado desde ${source} por ${userId}`);
  }

  /** `[MCP.6]` Candidatos de Kepler de un pedido, para el celular (sin el alcance de la mesa). */
  async candidatosParaCampo(trx: Knex.Transaction, orderId: string): Promise<{ order: PresaleOrderRow; candidates: PresaleCandidate[] }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const hoy = relojMx(new Date()).fecha;
    const [fila] = await this.leerPedidos(trx, { almacenes: null, orderId });
    if (!fila) throw new NotFoundException('Pedido de preventa no encontrado.');
    const [order] = await this.completar(trx, tenantId, [fila], hoy);
    const candidates = order.link_block ? [] : await this.buscarCandidatos(trx, tenantId, fila, fila['created_date'] as string, hoy);
    return { order, candidates };
  }

  /**
   * Corrige una liga equivocada. Se permite en `confirmed` y en `cancelled` (para liberar el
   * documento de un pedido que no se va a entregar); en `fulfilled` no, porque esa entrega ya se
   * cerró con ese documento.
   */
  async unlink(orderId: string, reason: string, query?: Record<string, unknown>, codigo?: string): Promise<PresaleLinkResponse> {
    const motivo = String(reason ?? '').trim();
    if (motivo.length < 5) throw new BadRequestException('Escribe el motivo (mínimo 5 letras).');
    const userId = this.tenantCtx.get()?.userId || null;
    if (!userId) throw new UnauthorizedException('Sin usuario en la sesión: corregir la liga necesita autor.');

    const r = await this.tk.run(async (trx): Promise<PresaleLinkResponse | { no: string }> => {
      const fila = await this.pedidoEnAlcance(trx, orderId, query, true);
      await this.sinEntregaEnGuia(trx, orderId);
      if (fila['status'] !== 'confirmed' && fila['status'] !== 'cancelled') {
        throw new ConflictException(`El pedido está ${fila['status']}: su liga ya no se corrige aquí.`);
      }
      // [MCP.72.2] Con una devolución registrada, quitarle su ticket la dejaría sin de qué devolver.
      const dev = await trx('commercial.presale_returns').where({ order_id: orderId }).whereIn('status', ['solicitada', 'autorizada', 'cerrada']).first('number');
      if (dev) throw new ConflictException(`Este ticket tiene la devolución DEV-${dev.number as string}: su liga ya no se corrige aquí.`);
      // [MCP.72.2] DV2: el ticket que cobró la Suite sí es de este pedido; quitarlo pide el código de la encargada o la auxiliar.
      if (fila['link_source'] === 'suite') {
        if (!String(codigo ?? '').trim()) return { no: 'Este ticket lo cobró la Suite: para quitarlo hace falta el código de la encargada o la auxiliar.' };
        const uso = await usarCodigo(trx, { tenantId: this.tenantCtx.requireTenantId(), purpose: 'presale_unlink', subjectId: orderId }, userId, String(codigo));
        if (!uso.ok) return { no: uso.reason };
        this.logger.log(`[MCP.72] quitar el ticket de ${fila['code'] as string} lo autorizó ${uso.authorizedBy}`);
      }
      const n = await trx('commercial.order_kepler_documents')
        .where({ order_id: orderId })
        .whereNull('unlinked_at')
        .update({ unlinked_at: trx.fn.now(), unlinked_by: userId, unlink_reason: motivo });
      if (!n) throw new NotFoundException('El pedido no tiene documento ligado.');
      this.logger.log(`[MCP.4] ${fila['code'] as string} desligado por ${userId}: ${motivo}`);
      return { ok: true as const, order_id: orderId };
    });
    // Fuera de la transacción: el intento fallido del código tiene que quedar anotado.
    if ('no' in r) throw new ConflictException(r.no);
    return r;
  }

  // ─────────────────────────────────────── [MCP.3.13] clave por sucursal ──

  /**
   * `[MCP.3.13]` Liga la clave de Kepler de un cliente en una sucursal que no es la de origen (las claves
   * son POR sucursal). La parte de un pedido agrupado que surte esa sucursal se cobra en SU Kepler, con
   * la clave que el cliente tenga ahí; si no existía, la caja lo da de alta allá y la liga aquí.
   *
   * Se exige: sucursal del alcance, con tickets en el ODS; un pedido de preventa confirmado del cliente
   * en esa sucursal (la liga nace de la mesa); que la clave exista en ESE Kepler (catálogo
   * `analytics.v_customer_master` o sus tickets) y que no sea de otro cliente. Ligar otra da de baja la
   * anterior (`deleted_at`): nunca se pisa.
   */
  async ligarClaveSucursal(
    body: PresaleCustomerBranchKeyRequest | undefined,
    query?: Record<string, unknown>,
  ): Promise<PresaleCustomerBranchKeyResponse> {
    const customerId = String(body?.customer_id ?? '').trim();
    if (!UUID_RE.test(customerId)) throw new BadRequestException('id de cliente inválido');
    const branch = String(body?.branch ?? '').trim();
    const code = normalizarClaveKepler(body?.erp_customer_code);
    const userId = this.tenantCtx.get()?.userId || null;
    if (!userId) throw new UnauthorizedException('Sin usuario en la sesión: la liga necesita autor.');
    const tenantId = this.tenantCtx.requireTenantId();
    const almacenes = await this.scope.readParam(query, 'warehouse', 'warehouse/presale');
    if (almacenes !== null && almacenes.length === 0) throw new NotFoundException('Cliente no encontrado.');

    return this.tk.run(async (trx) => {
      // Serializa ligas del mismo cliente (dos pantallas a la vez); la llave única es la última red.
      const { rows: cli } = await trx.raw(
        `SELECT c.erp_customer_code, c.erp_source_branch FROM commercial.customers c
          WHERE c.id = ? AND c.deleted_at IS NULL FOR UPDATE OF c`,
        [customerId],
      );
      const customer = (cli[0] as { erp_customer_code: string | null; erp_source_branch: string | null } | undefined) ?? null;
      const valida = /^[0-9]{2}$/.test(branch) && !!code;

      // Los hechos se leen sólo si la petición tiene forma: no se consulta el ODS con basura.
      const pedido = valida && customer
        ? await trx.raw(
            `SELECT 1 FROM commercial.orders o
               JOIN commercial.warehouses w ON w.id = o.warehouse_id AND w.tenant_id = o.tenant_id
              WHERE o.customer_id = ? AND o.status = 'confirmed' AND o.deleted_at IS NULL
                AND o.requested_delivery_date IS NOT NULL AND o.delivery_type = 'route'
                AND (${SUCURSAL_KEPLER_SQL}) = ?
                ${almacenes !== null ? `AND ((${SUCURSAL_KEPLER_SQL}) = ANY(?::text[]) OR (${branchKeySql('w')}) = ANY(?::text[]))` : ''}
              LIMIT 1`,
            almacenes !== null ? [customerId, branch, almacenes, almacenes] : [customerId, branch],
          )
        : { rows: [] };
      const conDocs = valida ? await this.sucursalesConDocumentos(trx, tenantId, [branch]) : new Set<string>();
      let enCatalogo: { cliente_code: string; nombre: string | null } | null = null;
      let conCatalogo = false;
      let enTickets = false;
      let otro: string | null = null;
      if (valida && customer && pedido.rows.length && conDocs.has(branch)) {
        // ⚠️ El catálogo es del ODS de Mega Dulces y no trae tenant: llega aquí sólo si la sucursal
        // tiene tickets DE ESTE tenant (`sucursalesConDocumentos` filtra por tenant).
        const { rows: cat } = await trx.raw(
          `SELECT btrim(m.cliente_code) AS cliente_code, m.nombre
             FROM analytics.v_customer_master m
            WHERE m.fuente_sucursal = ? AND ltrim(btrim(m.cliente_code), '0') = ltrim(?, '0')
            LIMIT 1`,
          [branch, code],
        );
        enCatalogo = (cat[0] as { cliente_code: string; nombre: string | null } | undefined) ?? null;
        if (!enCatalogo) {
          const { rows: hay } = await trx.raw(`SELECT 1 FROM analytics.v_customer_master WHERE fuente_sucursal = ? LIMIT 1`, [branch]);
          conCatalogo = hay.length > 0;
          const { rows: tk } = await trx.raw(
            `SELECT 1 FROM analytics.erp_sale_tickets t
              WHERE t.tenant_id = ? AND t.sucursal = ? AND ltrim(btrim(t.cliente_code), '0') = ltrim(?, '0')
                AND t.fecha > current_date - 365
              LIMIT 1`,
            [tenantId, branch, code],
          );
          enTickets = tk.length > 0;
        } else {
          conCatalogo = true;
        }
        // La clave ya es de OTRO cliente en esa sucursal: como origen o como clave ligada.
        const { rows: dueno } = await trx.raw(
          `SELECT x.name FROM commercial.customers x
            WHERE x.id <> ? AND x.deleted_at IS NULL AND btrim(x.erp_source_branch) = ?
              AND ltrim(btrim(x.erp_customer_code), '0') = ltrim(?, '0')
           UNION ALL
           SELECT x.name FROM commercial.customer_branch_keys k
             JOIN commercial.customers x ON x.id = k.customer_id AND x.tenant_id = k.tenant_id
            WHERE k.customer_id <> ? AND k.deleted_at IS NULL AND k.branch = ?
              AND ltrim(btrim(k.erp_customer_code), '0') = ltrim(?, '0')
           LIMIT 1`,
          [customerId, branch, code, customerId, branch, code],
        );
        otro = (dueno[0]?.name as string) ?? null;
      }

      const d = decidirClaveSucursal({
        branch,
        branch_has_documents: conDocs.has(branch),
        customer,
        customer_has_order_in_branch: pedido.rows.length > 0,
        code,
        en_catalogo: enCatalogo,
        sucursal_con_catalogo: conCatalogo,
        en_tickets: enTickets,
        otro_cliente: otro,
      });
      if (!d.ok) {
        if (d.status === 404) throw new NotFoundException(d.message);
        if (d.status === 409) throw new ConflictException(d.message);
        throw new BadRequestException(d.message);
      }

      const viva = (await trx('commercial.customer_branch_keys')
        .where({ customer_id: customerId, branch })
        .whereNull('deleted_at')
        .first('id', 'erp_customer_code')) as { id: string; erp_customer_code: string } | undefined;
      const base = {
        ok: true as const, customer_id: customerId, branch, erp_customer_code: d.code,
        verified_by: d.verified_by, kepler_name: d.kepler_name, warning: d.warning,
      };
      if (viva && claveCliente(viva.erp_customer_code) === claveCliente(d.code)) return { ...base, replaced_code: null };
      if (viva) {
        await trx('commercial.customer_branch_keys')
          .where({ id: viva.id })
          .update({ deleted_at: trx.fn.now(), deleted_by: userId, updated_at: trx.fn.now(), updated_by: userId });
      }
      try {
        await trx('commercial.customer_branch_keys').insert({
          tenant_id: tenantId, customer_id: customerId, branch, erp_customer_code: d.code, created_by: userId, updated_by: userId,
        });
      } catch (e) {
        if (/ux_customer_branch_keys_vivo|duplicate key/i.test((e as Error).message)) {
          throw new ConflictException('Se acaba de ligar otra clave para este cliente en esa sucursal: actualiza.');
        }
        throw e;
      }
      this.logger.log(`[MCP.3.13] cliente ${customerId}: clave ${d.code} en ${branch} (${d.verified_by ?? 'sin verificar'}) por ${userId}${viva ? `, reemplaza ${viva.erp_customer_code}` : ''}`);
      return { ...base, replaced_code: viva?.erp_customer_code ?? null };
    });
  }

  // ─────────────────────────────────────────────────────────── internos ──

  /**
   * `[MCP.5]` Pedidos de preventa ya completos (etapa, documento, guía) para otros servicios del
   * mismo dominio — las guías de carga leen los pedidos por AQUÍ en vez de repetir la consulta.
   *
   *  · `soloAbiertos` — sólo `confirmed` (lo que todavía se puede cargar o entregar).
   *  · `autorId`      — sólo los que levantó ese vendedor (`orders.user_id`).
   *  · `orderIds`     — sólo esos pedidos.
   *  · `groupIds`     — `[MCP.3.13]` sólo los pedidos de esos grupos (pedido agrupado).
   *  · `conPartesDeGrupo` — `[MCP.3.13]` el alcance por sucursal suma las partes (de otra sucursal) de
   *                     los grupos cuyo pedido PRINCIPAL es del alcance: quien reparte desde la sucursal
   *                     del pedido pasa a recogerlas.
   */
  async pedidosParaGuias(
    trx: Knex.Transaction,
    f: {
      almacenes: string[] | null; autorId?: string; orderIds?: string[]; soloAbiertos?: boolean; paraPescar?: boolean;
      groupIds?: string[]; conPartesDeGrupo?: boolean; creadoEl?: string;
    },
  ): Promise<PresaleOrderRow[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    const hoy = relojMx(new Date()).fecha;
    const filas = await this.leerPedidos(trx, { ...f, diasCerrados: 0 });
    const pedidos = await this.completar(trx, tenantId, filas, hoy);
    // [MCP.7.1] Uno ya devuelto con NC en Kepler no se vuelve a llevar. (Se filtra aquí y no en el SQL:
    // la nota vive en el ODS y se lee por lote; los devueltos son pocos y no desplazan el tope de filas.)
    if (!f.paraPescar) return pedidos;
    // [MCP.95] El tope se llenó por lo cobrado y lo más nuevo; se devuelve en el orden de siempre, por día de entrega.
    // ⛔ `requested_delivery_date` es NULLABLE y llega en null: medido en prod el 2026-12-30, 37 pedidos pescables
    // sin día de entrega, y los seis almacenes que los tienen los meten dentro del tope. Leerle `.localeCompare`
    // a un null tira TypeError y se cae la lista ENTERA, no la fila. Sin fecha va al final, como hacía el ORDER BY
    // viejo (`ASC` deja los NULL al final): el pedido se ve, pero no se mete adelante de los que sí tienen día.
    const porDia = (x: string | null) => x ?? '\uffff';
    return pedidos.filter((p) => p.stage !== 'devuelto')
      .sort((a, b) => porDia(a.requested_delivery_date).localeCompare(porDia(b.requested_delivery_date))
        || +new Date(a.created_at) - +new Date(b.created_at));
  }

  /** Lee los pedidos de preventa con los hechos que necesita el motor. */
  private async leerPedidos(
    trx: Knex.Transaction,
    f: {
      almacenes: string[] | null;
      diasCerrados?: number;
      orderId?: string;
      autorId?: string;
      orderIds?: string[];
      soloAbiertos?: boolean;
      /**
       * `[MCP.5]` Sólo lo que se puede pescar: sin guía viva y con cliente dado de alta en Kepler, o ya cobrado (`[MCP.95]`:
       * a un cliente sin alta se le cobra a CONTADO, y ese pedido también se lleva).
       * Se filtra EN el SQL, antes del tope de filas: filtrarlo después dejaba que los pedidos ya
       * cargados o viejos ocuparan las 500 filas y escondieran los nuevos sin avisar.
       */
      paraPescar?: boolean;
      /** `[MCP.3.13]` Sólo los pedidos de esos grupos. */
      groupIds?: string[];
      /** `[MCP.3.13]` El alcance suma las partes de los grupos cuyo principal es del alcance. */
      conPartesDeGrupo?: boolean;
      /**
       * `[MCP.37]` Sólo los levantados ese día (`YYYY-MM-DD`, hora de México). Va EN el SQL, antes del tope de
       * filas: filtrado después, una vendedora con más de {@link MAX_FILAS} pedidos abiertos veía vacío su día
       * (medido el 2026-11-30: 554 abiertos, los de hoy en los lugares 538 a 554 del orden).
       */
      creadoEl?: string;
    },
  ): Promise<Record<string, unknown>[]> {
    const params: Knex.RawBinding[] = [];
    let donde = '';
    if (f.orderId) {
      // Por id también se filtra el estado: un borrador no es un pedido de la mesa.
      donde += ' AND o.id = ? AND o.status = ANY(?::text[])';
      params.push(f.orderId, [...STATUS_EN_MESA]);
    } else if (f.soloAbiertos) {
      // `[MCP.6]` Abierto = confirmado y SIN entrega registrada (la entrega no toca `orders.status`).
      donde += ` AND o.status = 'confirmed' AND NOT EXISTS (${ENTREGADO_SQL})`;
    } else if (f.orderIds) {
      // Los pedidos de una guía se leen en cualquier estado de la mesa (uno ya entregado sigue en ella).
      donde += ' AND o.status = ANY(?::text[])';
      params.push([...STATUS_EN_MESA]);
    } else {
      // `[MCP.6]` Un pedido entregado en la guía sigue `confirmed`: cuenta como cerrado y sale de la
      // lista igual que un `fulfilled`, pasada la ventana de cerrados.
      donde += ` AND ((o.status = 'confirmed'
                       AND NOT EXISTS (${ENTREGADO_SQL} AND e0.delivered_at < now() - (? || ' days')::interval))
                 OR (o.status IN ('fulfilled', 'cancelled')
                     AND coalesce(o.fulfilled_at, o.cancelled_at, o.updated_at) >= now() - (? || ' days')::interval))`;
      const dias = String(f.diasCerrados ?? DIAS_CERRADOS_DEFAULT);
      params.push(dias, dias);
    }
    if (f.almacenes !== null) {
      // `f.almacenes` son llaves de sucursal (2 dígitos) del alcance, no ids de almacén.
      // [MCP.3.13] Con `conPartesDeGrupo`, también la parte de otra sucursal cuyo principal es del alcance.
      const partes = f.conPartesDeGrupo
        ? ` OR (o.group_id IS NOT NULL AND o.group_id <> o.id AND EXISTS (
              SELECT 1 FROM commercial.orders gm
                JOIN commercial.warehouses gmw ON gmw.id = gm.warehouse_id AND gmw.tenant_id = gm.tenant_id
               WHERE gm.id = o.group_id AND gm.tenant_id = o.tenant_id
                 AND ((${sucursalKeplerSql('gmw')}) = ANY(?::text[]) OR (${branchKeySql('gmw')}) = ANY(?::text[]))))`
        : '';
      donde += ` AND ((${SUCURSAL_KEPLER_SQL}) = ANY(?::text[]) OR (${branchKeySql('w')}) = ANY(?::text[])${partes})`;
      params.push(f.almacenes, f.almacenes);
      if (f.conPartesDeGrupo) params.push(f.almacenes, f.almacenes);
    }
    if (f.groupIds) {
      donde += ' AND o.group_id = ANY(?::uuid[])';
      params.push(f.groupIds);
    }
    if (f.autorId) {
      donde += ' AND o.user_id = ?';
      params.push(f.autorId);
    }
    if (f.creadoEl) {
      donde += ` AND (o.created_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`;
      params.push(f.creadoEl);
    }
    if (f.orderIds) {
      donde += ' AND o.id = ANY(?::uuid[])';
      params.push(f.orderIds);
    }
    if (f.paraPescar) {
      // [MCP.3.13] Con clave: la de la sucursal del pedido si la tiene ligada, si no la de origen.
      donde += ` AND (d.order_id IS NOT NULL OR NULLIF(ltrim(btrim(coalesce(bk.erp_customer_code, c.erp_customer_code)), '0'), '') IS NOT NULL)
                 AND NOT EXISTS (SELECT 1 FROM commercial.load_guide_orders x
                                   JOIN commercial.load_guides xg ON xg.id = x.guide_id AND xg.tenant_id = x.tenant_id
                                  WHERE x.order_id = o.id AND x.tenant_id = o.tenant_id
                                    AND x.status = 'cargado' AND xg.status <> 'cancelada')
                 AND ${FALLIDOS_SQL} <= ?`;
      // [MCP.7] Agotó los reintentos (I2): ya no sale; va a devolución y NC en Kepler (D10).
      params.push(MAX_REINTENTOS_ENTREGA);
    }
    // Por ids no hay tope: son los de una guía (acotados por quien los pesca), y cortar ahí haría
    // que un pedido desapareciera de la guía y de su snapshot.
    params.push(f.orderIds ? 100000 : MAX_FILAS);
    // [MCP.95] Lo que se va a llevar: si hay más que el tope, lo que se corta es lo viejo sin cobrar, nunca lo cobrado ni lo nuevo.
    // ⛔ `NULLS LAST` es obligatorio: en Postgres un `DESC` pelón pone los NULL PRIMERO, así que los pedidos sin día
    // de entrega (37 pescables, medidos en prod el 2026-12-30) se meterían a la cabeza del tope y desplazarían a los
    // que sí tienen día. El `ASC` de la otra rama ya los deja al final por omisión; esto le da el mismo trato.
    const orden = f.paraPescar
      ? '(d.order_id IS NOT NULL) DESC, o.requested_delivery_date DESC NULLS LAST, o.created_at DESC'
      : 'o.requested_delivery_date ASC, o.created_at ASC';

    const { rows } = await trx.raw(
      `SELECT o.id, o.code, o.status, o.customer_id, o.warehouse_id, o.total,
              o.created_at,
              to_char((o.created_at AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS created_date,
              to_char(o.requested_delivery_date, 'YYYY-MM-DD') AS requested_delivery_date,
              c.name AS customer_name, c.erp_customer_code, c.erp_source_branch, c.sales_route,
              w.name AS warehouse_name, ${SUCURSAL_KEPLER_SQL} AS branch,
              u.nombre AS seller_name,
              (SELECT count(*) FROM commercial.order_lines ol WHERE ol.order_id = o.id)::int AS lines,
              (SELECT wo.stage FROM commercial.wave_orders wo
                WHERE wo.order_id = o.id ORDER BY wo.added_at DESC LIMIT 1) AS wave_stage,
              (SELECT CASE WHEN pp.finished_at IS NULL THEN 'surtiendo' ELSE 'terminado' END
                 FROM commercial.presale_picks pp WHERE pp.order_id = o.id) AS pick_state,
              d.sucursal AS link_sucursal, d.folio_digital AS link_folio, d.link_source,
              d.linked_at, lu.nombre AS linked_by_name,
              lg.id AS guide_id, lg.folio AS guide_folio, lg.status AS guide_status, lg.rider_name AS guide_rider_name,
              en.delivered_at, en.delivery_outcome, en.delivery_note, en.cash_amount, en.transfer_amount,
              en.transfer_ref, en.guide_folio AS delivery_guide_folio, en.delivered_by_name,
              en.delivered_folio_digital, en.declared_media AS delivery_declared_media,
              ${FALLIDOS_SQL} AS failed_attempts,
              bk.erp_customer_code AS branch_key_code,
              o.group_id, grp.group_code, grp.group_main_branch, grp.group_parts, grp.group_branches
         FROM commercial.orders o
         LEFT JOIN commercial.customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
         LEFT JOIN commercial.warehouses w ON w.id = o.warehouse_id AND w.tenant_id = o.tenant_id
         -- [MCP.3.13] La clave del cliente en la sucursal del pedido, si se ligó (a lo más una viva:
         -- llave ux_customer_branch_keys_vivo).
         LEFT JOIN commercial.customer_branch_keys bk
           ON bk.tenant_id = o.tenant_id AND bk.customer_id = o.customer_id
          AND bk.branch = (${SUCURSAL_KEPLER_SQL}) AND bk.deleted_at IS NULL
         -- [MCP.3.13] El grupo del pedido agrupado: principal, partes vivas y sus sucursales.
         LEFT JOIN LATERAL (
           SELECT max(gp.code) FILTER (WHERE gp.id = gp.group_id) AS group_code,
                  max(${sucursalKeplerSql('gw')}) FILTER (WHERE gp.id = gp.group_id) AS group_main_branch,
                  (count(*) FILTER (WHERE gp.status <> 'cancelled'))::int AS group_parts,
                  array_agg(DISTINCT ${sucursalKeplerSql('gw')}) FILTER (WHERE gp.status <> 'cancelled') AS group_branches
             FROM commercial.orders gp
             LEFT JOIN commercial.warehouses gw ON gw.id = gp.warehouse_id AND gw.tenant_id = gp.tenant_id
            WHERE o.group_id IS NOT NULL AND gp.tenant_id = o.tenant_id AND gp.group_id = o.group_id
              AND gp.deleted_at IS NULL
         ) grp ON true
         LEFT JOIN identity.users u ON u.id = o.user_id AND u.tenant_id = o.tenant_id
         LEFT JOIN commercial.order_kepler_documents d
           ON d.order_id = o.id AND d.tenant_id = o.tenant_id AND d.unlinked_at IS NULL
         LEFT JOIN identity.users lu ON lu.id = d.linked_by AND lu.tenant_id = d.tenant_id
         -- [MCP.5] La guía de carga en la que va cargado (a lo más una: llave ux_lgo_pedido_cargado).
         LEFT JOIN LATERAL (
           SELECT g.id, g.folio, g.status, ru.nombre AS rider_name
             FROM commercial.load_guide_orders lgo
             JOIN commercial.load_guides g ON g.id = lgo.guide_id AND g.tenant_id = lgo.tenant_id
             LEFT JOIN identity.users ru ON ru.id = g.rider_user_id AND ru.tenant_id = g.tenant_id
            WHERE lgo.order_id = o.id AND lgo.tenant_id = o.tenant_id AND lgo.status = 'cargado'
              AND g.status <> 'cancelada'
            LIMIT 1
         ) lg ON true
         -- [MCP.6] La entrega de conformidad (a lo más una: llave ux_lgo_pedido_entregado).
         LEFT JOIN LATERAL (
           SELECT e.delivered_at, e.delivery_outcome, e.delivery_note, e.cash_amount, e.transfer_amount,
                  e.transfer_ref, eg.folio AS guide_folio, eu.nombre AS delivered_by_name, e.delivered_folio_digital,
                  e.declared_media
             FROM commercial.load_guide_orders e
             JOIN commercial.load_guides eg ON eg.id = e.guide_id AND eg.tenant_id = e.tenant_id
             LEFT JOIN identity.users eu ON eu.id = e.delivered_by AND eu.tenant_id = e.tenant_id
            WHERE e.order_id = o.id AND e.tenant_id = o.tenant_id AND e.status = 'entregado'
            LIMIT 1
         ) en ON true
        WHERE o.requested_delivery_date IS NOT NULL
          AND o.delivery_type = 'route'
          AND o.deleted_at IS NULL
          ${donde}
        ORDER BY ${orden}
        LIMIT ?`,
      params,
    );
    // [MCP.3.13] Desde aquí, `erp_customer_code`/`erp_source_branch` son la clave con que se cobra
    // el pedido en SU sucursal: todo lo de abajo (bloqueo, candidatos, liga, notas) la lee de ahí.
    return (rows as Record<string, unknown>[]).map((r) => {
      const k = claveDelPedido(
        {
          customer_code: (r['erp_customer_code'] as string) ?? null,
          customer_branch: (r['erp_source_branch'] as string) ?? null,
          branch_key_code: (r['branch_key_code'] as string) ?? null,
        },
        (r['branch'] as string) ?? null,
      );
      return { ...r, erp_customer_code: k.code, erp_source_branch: k.branch, customer_key_from_branch: k.de_sucursal };
    });
  }

  /**
   * El pedido, sólo si es de preventa y está dentro del alcance. Si no, 404.
   *
   * Para escribir se valida PRIMERO el alcance y DESPUÉS se toma el candado: así quien no
   * alcanza el pedido no llega a bloquear la fila de otra sucursal.
   */
  private async pedidoEnAlcance(
    trx: Knex.Transaction,
    orderId: string,
    query: Record<string, unknown> | undefined,
    paraEscribir = false,
  ): Promise<Record<string, unknown>> {
    if (!UUID_RE.test(orderId)) throw new BadRequestException('id de pedido inválido');
    const almacenes = await this.scope.readParam(query, 'warehouse', 'warehouse/presale');
    if (almacenes !== null && almacenes.length === 0) throw new NotFoundException('Pedido no encontrado.');
    let [fila] = await this.leerPedidos(trx, { almacenes, orderId });
    if (!fila) throw new NotFoundException('Pedido de preventa no encontrado.');
    if (paraEscribir) {
      // Serializa ligar/desligar sobre el mismo pedido; se relee ya con el candado puesto.
      await trx.raw('SELECT 1 FROM commercial.orders WHERE id = ? FOR UPDATE', [orderId]);
      [fila] = await this.leerPedidos(trx, { almacenes, orderId });
      if (!fila) throw new NotFoundException('Pedido de preventa no encontrado.');
    }
    return fila;
  }

  /** Sucursales (llave de 2 dígitos) que publican tickets de Kepler en el ODS. Una consulta por sucursal. */
  private async sucursalesConDocumentos(trx: Knex.Transaction, tenantId: string, branches: string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (const b of branches) {
      const { rows } = await trx.raw(
        `SELECT 1 FROM analytics.erp_sale_tickets
          WHERE tenant_id = ? AND sucursal = ? AND fecha > current_date - 30 LIMIT 1`,
        [tenantId, b],
      );
      if (rows.length) out.add(b);
    }
    return out;
  }

  private async bloqueo(trx: Knex.Transaction, tenantId: string, fila: Record<string, unknown>): Promise<PresaleLinkBlock | null> {
    const branch = (fila['branch'] as string) ?? null;
    const conDocs = branch ? await this.sucursalesConDocumentos(trx, tenantId, [branch]) : new Set<string>();
    return bloqueoDeLiga({
      customer_erp_code: (fila['erp_customer_code'] as string) ?? null,
      customer_erp_branch: (fila['erp_source_branch'] as string) ?? null,
      branch,
      branch_has_documents: branch ? conDocs.has(branch) : false,
    });
  }

  /**
   * Lee fecha, caja y total de varios documentos, por las partes del folio (una consulta por
   * sucursal). Lo que no aparezca en el ODS simplemente no viene: el llamador lo deja en `null`.
   */
  private async leerDocumentos(
    trx: Knex.Transaction,
    tenantId: string,
    folios: string[],
  ): Promise<Map<string, { fecha: string; caja: number | null; total: string; cliente?: string | null }>> {
    const out = new Map<string, { fecha: string; caja: number | null; total: string; cliente?: string | null }>();
    const porSucursal = new Map<string, Partes[]>();
    for (const f of folios) {
      const p = partesFolio(f);
      if (p) porSucursal.set(p.sucursal, [...(porSucursal.get(p.sucursal) ?? []), p]);
    }
    for (const [suc, partes] of porSucursal) {
      const { rows } = await trx.raw(
        `SELECT t.folio_digital, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, t.caja, t.total, t.cliente_code AS cliente
           FROM analytics.erp_sale_tickets t
          WHERE t.tenant_id = ? AND t.sucursal = ?
            AND t.doc_prefix = ANY(?::text[]) AND t.folio = ANY(?::text[])`,
        [tenantId, suc, [...new Set(partes.map((p) => p.doc_prefix))], [...new Set(partes.map((p) => p.folio))]],
      );
      const pedidos = new Set(partes.map((p) => `${p.sucursal}${p.doc_prefix}-${p.folio}`));
      for (const r of rows as Array<{ folio_digital: string; fecha: string; caja: number | null; total: string }>) {
        if (pedidos.has(r.folio_digital)) out.set(r.folio_digital, r);
      }
    }
    return out;
  }

  /** Arma las filas del contrato: etapa, semáforo, bloqueo y conteo de documentos posibles. */
  private async completar(
    trx: Knex.Transaction,
    tenantId: string,
    filas: Record<string, unknown>[],
    hoy: string,
  ): Promise<PresaleOrderRow[]> {
    const branches = [...new Set(filas.map((f) => f['branch'] as string).filter(Boolean))];
    const conDocs = await this.sucursalesConDocumentos(trx, tenantId, branches);

    const base = filas.map((f) => {
      const ligado = !!f['link_folio'];
      const hechos = {
        status: f['status'] as string,
        wave_stage: (f['wave_stage'] as string) ?? null,
        pick: (f['pick_state'] as 'surtiendo' | 'terminado' | null) ?? null,
        ligado,
        customer_erp_code: claveCliente(f['erp_customer_code'] as string),
        en_guia_impresa: f['guide_status'] === 'impresa',
        entregado_en_guia: !!f['delivered_at'],
      };
      const stage = etapaDe(hechos);
      const sem = semaforo(f['requested_delivery_date'] as string, hoy, stage);
      const branch = (f['branch'] as string) ?? null;
      const link_block = bloqueoDeLiga({
        customer_erp_code: (f['erp_customer_code'] as string) ?? null,
        customer_erp_branch: (f['erp_source_branch'] as string) ?? null,
        branch,
        branch_has_documents: branch ? conDocs.has(branch) : false,
      });
      const link: PresaleLink | null = ligado
        ? this.mapLink({
            sucursal: f['link_sucursal'],
            folio_digital: f['link_folio'],
            link_source: f['link_source'],
            linked_at: f['linked_at'],
            linked_by_name: f['linked_by_name'],
          })
        : null;
      const row: PresaleOrderRow = {
        id: f['id'] as string,
        code: f['code'] as string,
        status: f['status'] as string,
        stage,
        customer_id: f['customer_id'] as string,
        customer_name: (f['customer_name'] as string) ?? null,
        customer_erp_code: claveCliente(f['erp_customer_code'] as string),
        warehouse_id: f['warehouse_id'] as string,
        warehouse_name: (f['warehouse_name'] as string) ?? null,
        branch,
        sales_route: (f['sales_route'] as string) ?? null,
        seller_name: (f['seller_name'] as string) ?? null,
        requested_delivery_date: f['requested_delivery_date'] as string,
        due: sem.due,
        days_late: sem.days_late,
        total: Number(f['total']),
        lines: Number(f['lines']),
        created_at: new Date(f['created_at'] as string).toISOString(),
        link,
        link_block,
        possible_documents: null,
        load_guide: f['guide_id']
          ? {
              id: f['guide_id'] as string,
              folio: f['guide_folio'] as string,
              status: f['guide_status'] as 'abierta' | 'impresa' | 'liquidada',
              rider_name: (f['guide_rider_name'] as string) ?? null,
            }
          : null,
        delivery: f['delivered_at']
          ? {
              delivered_at: new Date(f['delivered_at'] as string).toISOString(),
              delivered_by_name: (f['delivered_by_name'] as string) ?? null,
              outcome: f['delivery_outcome'] as 'completo' | 'con_diferencia',
              note: (f['delivery_note'] as string) ?? null,
              cash_amount: Number(f['cash_amount']),
              transfer_amount: Number(f['transfer_amount']),
              transfer_ref: (f['transfer_ref'] as string) ?? null,
              // [MCP.79] R2 Tarjeta, crédito y cheque que declaró la vendedora.
              declared_media: (f['delivery_declared_media'] as Partial<Record<'tarjeta' | 'creditos' | 'cheques', number>> | null) ?? null,
              guide_folio: f['delivery_guide_folio'] as string,
              folio_digital: f['delivered_folio_digital'] as string,
            }
          : null,
        failed_attempts: Number(f['failed_attempts'] ?? 0),
        // Sólo un pedido abierto puede necesitar devolución: uno entregado o cancelado ya cerró.
        return_required: stage !== 'entregado' && stage !== 'cancelado' && requiereDevolucion(Number(f['failed_attempts'] ?? 0)),
        credit_note: null,
        // [MCP.3.13] Pedido agrupado (null = suelto) y de dónde salió la clave del cliente.
        group_id: (f['group_id'] as string) ?? null,
        group_code: f['group_id'] ? ((f['group_code'] as string) ?? null) : null,
        group_main_branch: f['group_id'] ? ((f['group_main_branch'] as string) ?? null) : null,
        group_parts: f['group_id'] ? Number(f['group_parts'] ?? 0) : null,
        group_branches: f['group_id']
          ? ((f['group_branches'] as Array<string | null> | null) ?? []).filter((b): b is string => !!b).sort()
          : null,
        customer_key_from_branch: f['customer_key_from_branch'] === true,
      };
      return { row, hechos, created_date: f['created_date'] as string };
    });

    // Documentos posibles: sólo para lo que sigue abierto, sin liga y sin bloqueo. Una consulta por
    // sucursal con todas las claves de cliente de esa sucursal. La ventana se acota a
    // `DIAS_POSIBLES`: un pedido olvidado hace meses no debe arrastrar todo el histórico de la
    // sucursal en cada carga de la lista (la búsqueda de candidatos sí mira desde la captura).
    const tope = (() => {
      const d = new Date(`${hoy}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - DIAS_POSIBLES);
      return d.toISOString().slice(0, 10);
    })();
    const buscar = base.filter(
      (b) => !b.row.link && !b.row.link_block && b.row.status === 'confirmed' && b.row.customer_erp_code && b.row.branch,
    );
    const porBranch = new Map<string, typeof buscar>();
    for (const b of buscar) {
      const k = b.row.branch as string;
      porBranch.set(k, [...(porBranch.get(k) ?? []), b]);
    }
    for (const [branch, grupo] of porBranch) {
      const claves = [...new Set(grupo.map((g) => g.row.customer_erp_code as string))];
      const desdeGrupo = grupo.map((g) => g.created_date).sort()[0];
      const desde = desdeGrupo > tope ? desdeGrupo : tope;
      const { rows } = await trx.raw(
        `SELECT ltrim(btrim(t.cliente_code), '0') AS cliente, to_char(t.fecha, 'YYYY-MM-DD') AS fecha
           FROM analytics.erp_sale_tickets t
          WHERE t.tenant_id = ? AND t.sucursal = ?
            AND ltrim(btrim(t.cliente_code), '0') = ANY(?::text[])
            AND t.fecha >= ?::date
            AND NOT EXISTS (
                  SELECT 1 FROM commercial.order_kepler_documents d
                    JOIN commercial.orders o2 ON o2.id = d.order_id AND o2.tenant_id = d.tenant_id
                   WHERE d.tenant_id = t.tenant_id AND d.folio_digital = t.folio_digital
                     AND d.unlinked_at IS NULL AND o2.status <> 'cancelled')`,
        [tenantId, branch, claves, desde],
      );
      for (const g of grupo) {
        const desdePedido = g.created_date > tope ? g.created_date : tope;
        g.row.possible_documents = rows.filter(
          (r: { cliente: string; fecha: string }) => r.cliente === g.row.customer_erp_code && r.fecha >= desdePedido,
        ).length;
      }
    }

    // El documento ligado se lee en vivo (no se copió al ligar), por partes del folio.
    const ligados = base.filter((b) => b.row.link).map((b) => b.row.link as PresaleLink);
    const docs = await this.leerDocumentos(trx, tenantId, ligados.map((l) => l.folio_digital));
    for (const l of ligados) {
      const t = docs.get(l.folio_digital);
      if (t) {
        l.fecha = t.fecha;
        l.caja = t.caja == null ? null : Number(t.caja);
        l.total = Number(t.total);
      }
    }

    // [MCP.7.1] Notas de crédito / devoluciones que Kepler aplicó al ticket ligado (vía su factura).
    // Sólo cuentan las del MISMO cliente y posteriores al ticket. Si cubren todo el ticket el pedido
    // pasa a "devuelto" (cerrado); si cubren una parte se muestra y el pedido sigue abierto.
    const notas = await this.leerNotasCredito(trx, tenantId, ligados.map((l) => l.folio_digital));
    for (const b of base) {
      const l = b.row.link;
      if (!l || l.total == null) continue;
      const propias = (notas.get(l.folio_digital) ?? []).filter(
        // [MCP.89] El ticket pudo cargarse a otro registro del cliente: su nota va a la clave de ESE ticket.
        (n) => (claveCliente(n.cliente) === b.row.customer_erp_code
          || (!!claveCliente(n.cliente) && claveCliente(n.cliente) === claveCliente(docs.get(l.folio_digital)?.cliente))) && (!l.fecha || n.fecha >= l.fecha),
      );
      const acreditado = Math.round(propias.reduce((t, n) => t + n.importe, 0) * 100) / 100;
      const estado = estadoNotaCredito(acreditado, l.total);
      if (!estado) continue;
      b.row.credit_note = {
        status: estado,
        credited: acreditado,
        ticket_total: l.total,
        notes: propias.map((n) => ({ folio: n.nota_folio, factura: n.factura_folio, fecha: n.fecha, importe: n.importe, motivo: n.motivo })),
      };
      if (estado === 'saldado') {
        b.row.stage = etapaDe({ ...b.hechos, devuelto_nc: true });
        const sem = semaforo(b.row.requested_delivery_date, hoy, b.row.stage);
        b.row.due = sem.due;
        b.row.days_late = sem.days_late;
        if (b.row.stage === 'devuelto') b.row.return_required = false;
      }
    }
    return base.map((b) => b.row);
  }

  /**
   * `[MCP.89]` Los candidatos del registro del pedido más los de sus otros registros (mismo nombre, otra clave en la sucursal). De
   * los otros, sólo los que comparten algún producto: el nombre igual no prueba que sea la misma tienda.
   */
  private async candidatosDeLaMesa(
    trx: Knex.Transaction, tenantId: string, fila: Record<string, unknown>, desde: string, hasta: string, soloFolio?: Partes,
  ): Promise<PresaleCandidate[]> {
    const propios = await this.buscarCandidatos(trx, tenantId, fila, desde, hasta, soloFolio);
    const otros = await otrosRegistros(
      trx, tenantId, String(fila['customer_id'] ?? ''), String(fila['branch'] ?? ''), claveCliente(fila['erp_customer_code'] as string) ?? '');
    const ajenos: PresaleCandidate[] = [];
    for (const o of otros) {
      const suyos = await this.buscarCandidatos(trx, tenantId, { ...fila, erp_customer_code: o.clave }, desde, hasta, soloFolio);
      ajenos.push(...suyos.filter((c) => c.shared_products > 0).map((c) => ({ ...c, other_record_code: o.clave })));
    }
    if (!ajenos.length) return propios;
    return [...propios, ...ajenos]
      .sort((a, b) => b.shared_products - a.shared_products || (b.fecha ?? '').localeCompare(a.fecha ?? ''))
      .slice(0, MAX_CANDIDATOS);
  }

  private async buscarCandidatos(
    trx: Knex.Transaction,
    tenantId: string,
    fila: Record<string, unknown>,
    desde: string,
    hasta: string,
    soloFolio?: Partes,
  ): Promise<PresaleCandidate[]> {
    const branch = fila['branch'] as string;
    const cliente = claveCliente(fila['erp_customer_code'] as string) as string;
    const params: Knex.RawBinding[] = [tenantId, branch, cliente, desde, hasta];
    let extra = '';
    if (soloFolio) {
      extra = ' AND t.doc_prefix = ? AND t.folio = ?';
      params.push(soloFolio.doc_prefix, soloFolio.folio);
    }
    params.push(VENTANA_CANDIDATOS);
    const { rows } = await trx.raw(
      `SELECT t.folio_digital, t.sucursal, t.doc_prefix, t.folio, to_char(t.fecha, 'YYYY-MM-DD') AS fecha,
              t.caja, t.total, t.cajero_nombre,
              (SELECT o2.code
                 FROM commercial.order_kepler_documents d
                 JOIN commercial.orders o2 ON o2.id = d.order_id AND o2.tenant_id = d.tenant_id
                WHERE d.tenant_id = t.tenant_id AND d.folio_digital = t.folio_digital
                  AND d.unlinked_at IS NULL AND o2.status <> 'cancelled'
                LIMIT 1) AS linked_to_order_code
         FROM analytics.erp_sale_tickets t
        WHERE t.tenant_id = ? AND t.sucursal = ?
          AND ltrim(btrim(t.cliente_code), '0') = ?
          AND t.fecha BETWEEN ?::date AND ?::date
          ${extra}
        ORDER BY t.fecha DESC, t.folio DESC
        LIMIT ?`,
      params,
    );
    if (!rows.length) return [];

    const { rows: prodPedido } = await trx.raw(
      `SELECT DISTINCT ol.product_id::text AS product_id FROM commercial.order_lines ol WHERE ol.order_id = ?`,
      [fila['id'] as string],
    );
    const enPedido = new Set(prodPedido.map((r: { product_id: string }) => r.product_id));
    const { rows: lineas } = await trx.raw(
      `SELECT l.folio_digital, l.product_id::text AS product_id
         FROM analytics.erp_sale_ticket_lines l
        WHERE l.tenant_id = ? AND l.sucursal = ?
          AND l.doc_prefix = ANY(?::text[]) AND l.folio = ANY(?::text[])`,
      [
        tenantId,
        branch,
        [...new Set(rows.map((r: { doc_prefix: string }) => r.doc_prefix))] as string[],
        [...new Set(rows.map((r: { folio: string }) => r.folio))] as string[],
      ],
    );
    const compartidos = new Map<string, Set<string>>();
    for (const l of lineas as Array<{ folio_digital: string; product_id: string | null }>) {
      if (l.product_id && enPedido.has(l.product_id)) {
        const s = compartidos.get(l.folio_digital) ?? new Set<string>();
        s.add(l.product_id);
        compartidos.set(l.folio_digital, s);
      }
    }

    return rows
      .map((r: Record<string, unknown>) => ({
        folio_digital: r['folio_digital'] as string,
        sucursal: r['sucursal'] as string,
        fecha: r['fecha'] as string,
        caja: r['caja'] == null ? null : Number(r['caja']),
        total: Number(r['total']),
        cashier_name: (r['cajero_nombre'] as string) ?? null,
        shared_products: compartidos.get(r['folio_digital'] as string)?.size ?? 0,
        order_products: enPedido.size,
        // El ya ligado a ESTE pedido no cuenta como "de otro".
        linked_to_order_code:
          r['linked_to_order_code'] && r['linked_to_order_code'] !== fila['code']
            ? (r['linked_to_order_code'] as string)
            : null,
      }))
      .sort(
        (a: PresaleCandidate, b: PresaleCandidate) =>
          b.shared_products - a.shared_products || (b.fecha ?? '').localeCompare(a.fecha ?? ''),
      )
      .slice(0, MAX_CANDIDATOS);
  }

  /**
   * Pedido contra documento por renglón.
   *
   * ⚠️ El precio del pedido sale de `line_subtotal / quantity` (neto de descuento de renglón, sin
   * impuesto), NO de `unit_price`, que es el precio de lista: Kepler cobra el precio ya
   * descontado, y comparar contra el de lista marcaría "precio" en cada renglón con promoción.
   * El descuento a nivel canasta (`basket_discount_amount`) no se reparte por renglón: queda fuera.
   */
  private async comparar(trx: Knex.Transaction, tenantId: string, orderId: string, folio: string) {
    const p = partesFolio(folio);
    if (!p) return [];
    const { rows: ped } = await trx.raw(
      `SELECT ol.product_id::text AS product_id, p.sku, p.nombre AS description,
              ol.quantity::float8 AS quantity,
              (CASE WHEN ol.quantity > 0 AND ol.line_subtotal IS NOT NULL
                    THEN ol.line_subtotal / ol.quantity ELSE ol.unit_price END)::float8 AS unit_price
         FROM commercial.order_lines ol
         LEFT JOIN catalog.products p ON p.id = ol.product_id
        WHERE ol.order_id = ?`,
      [orderId],
    );
    const { rows: doc } = await trx.raw(
      `SELECT l.product_id::text AS product_id, l.sku, l.descripcion AS description,
              l.cantidad::float8 AS cantidad, l.unidad, l.precio_unitario::float8 AS precio_unitario
         FROM analytics.erp_sale_ticket_lines l
        WHERE l.tenant_id = ? AND l.sucursal = ? AND l.doc_prefix = ? AND l.folio = ?`,
      [tenantId, p.sucursal, p.doc_prefix, p.folio],
    );
    return compararRenglones(ped as RenglonPedido[], doc as RenglonDocumento[]);
  }

  /**
   * `[MCP.7.1]` Notas de crédito de Kepler por ticket (folio digital), leídas en vivo del ODS con
   * `analytics.erp_ticket_credit_notes` (función: recibe el lote; ver su migración). El ODS es de
   * Mega Dulces: la función devuelve ese tenant y aquí se filtra por el que pregunta.
   */
  private async leerNotasCredito(
    trx: Knex.Transaction,
    tenantId: string,
    folios: string[],
  ): Promise<Map<string, Array<{ nota_folio: string; factura_folio: string; fecha: string; cliente: string; importe: number; motivo: string | null }>>> {
    const partes = [...new Set(folios)].map((f) => ({ f, p: partesFolio(f) })).filter((x) => !!x.p);
    const out = new Map<string, Array<{ nota_folio: string; factura_folio: string; fecha: string; cliente: string; importe: number; motivo: string | null }>>();
    if (!partes.length) return out;
    const { rows } = await trx.raw(
      `SELECT sucursal, ticket_caja, ticket_folio, nota_folio, factura_folio,
              to_char(fecha, 'YYYY-MM-DD') AS fecha, cliente, importe::float8 AS importe, motivo
         FROM analytics.erp_ticket_credit_notes(?::text[], ?::int[], ?::text[])
        WHERE tenant_id = ?`,
      [
        partes.map((x) => x.p!.sucursal),
        partes.map((x) => Number(x.p!.doc_prefix.slice(4))),
        partes.map((x) => x.p!.folio),
        tenantId,
      ],
    );
    for (const r of rows as Array<Record<string, unknown>>) {
      const folio = String(r['sucursal']) + 'UD10' + String(r['ticket_caja']).padStart(2, '0') + '-' + String(r['ticket_folio']);
      out.set(folio, [...(out.get(folio) ?? []), {
        nota_folio: r['nota_folio'] as string,
        factura_folio: r['factura_folio'] as string,
        fecha: r['fecha'] as string,
        cliente: r['cliente'] as string,
        importe: Number(r['importe']),
        motivo: (r['motivo'] as string) ?? null,
      }]);
    }
    return out;
  }

  private mapLink(l: Record<string, unknown>): PresaleLink {
    return {
      folio_digital: l['folio_digital'] as string,
      sucursal: l['sucursal'] as string,
      fecha: (l['fecha'] as string) ?? null,
      caja: l['caja'] == null ? null : Number(l['caja']),
      total: l['total'] == null ? null : Number(l['total']),
      link_source: l['link_source'] as 'mesa' | 'celular' | 'suite',
      linked_at: l['linked_at'] ? new Date(l['linked_at'] as string).toISOString() : '',
      linked_by_name: (l['linked_by_name'] as string) ?? null,
    };
  }
}

