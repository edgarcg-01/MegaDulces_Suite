import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import type {
  PresalePickReport,
  PresaleReviewDetail,
  PresaleReviewFinishRequest,
  PresaleReviewFinishResponse,
  PresaleReviewInboxResponse,
  PresaleReviewInboxRow,
  PresaleReviewLine,
  PresaleReviewResult,
  PresaleReviewSearchResponse,
  PresaleReviewTicketLookup,
  PresaleSubstituteResponse,
  PresaleOtherUnitsResponse,
  PresaleReviewPlace,
  PresaleStagingSpot,
  PresaleStagingPlacesResponse,
} from '@megadulces/contracts';
import { DEFINICION_UMBRAL_PIEZA_POR_PIEZA, elegirLugar, folioDeLectura, lugarDelPedido, modoDeConteo, resolverDefinicion } from '@megadulces/contracts';
import { relojMx } from '../warehouse-orders/warehouse-orders.engine';
import { CommercialOrdersService } from '../commercial-orders/commercial-orders.service';
import { estadoDeProductos, type EstadoEnSucursal } from '../commercial-inventory/stock-state';
import { PresalePickingService } from './presale-picking.service';
import { RevisionInvalida, armarRenglonesRevision, buscarEnRenglones, codigosDeFicha, planearRevision, unidadDelSustituto, validarAgregados, validarSustitutos, type RenglonVivo } from './presale-review.engine';
import { unidadesDeEscalera } from './presale-substitute.engine';
import { kdiiPorSku } from '../shared/kdii-lectura';
import { DiaInvalido, diaDeConsulta } from './bandeja-dia';
import { MOTIVOS_AGREGAR_EN_CAJA, MOTIVOS_CAJA, MOTIVO_OBLIGATORIO_EN_SERVIDOR } from '@megadulces/contracts';
import type { PresaleReviewAddCandidatesResponse } from '@megadulces/contracts';
import { columnasPeticionQuitar, peticionQuitarDe, type FilaPeticionQuitar } from './peticion-quitar';
import { MotivoInvalido, armarJustificantes, conMotivosEnRevision, exigirMotivosDeRenglones, motivosPorRenglon } from '../commercial-orders/justificantes.engine';
import { historiaDeCambios } from '../commercial-orders/justificantes.lectura';
import { CambioInvalido, validarCambios, versionesActivas } from './version-activa';
import type { PresaleReviewActiveVersion } from '@megadulces/contracts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Tope de filas de la bandeja. Lo sin revisar NO tiene límite de días (decisión de David, 2026-10-29: se
 * queda hasta que alguien lo revise), así que el tope existe sólo como red: si se rebasa, la respuesta
 * lo dice (`pending` sale de un conteo aparte y `truncated`), nunca lo esconde.
 */
const TOPE = 300;
/** `[MCP.10.3]` Coincidencias que devuelve la búsqueda en los otros pedidos; si hay más, se declara. */
const TOPE_BUSQUEDA = 20;
/** Lo revisado sigue en la bandeja un día, para que la cajera vea lo que ya hizo. */
const DIAS_REVISADOS = 1;
const RUTA = 'warehouse/presale-review';

/**
 * `[MCP.10]` Revisión en caja de los pedidos de preventa surtidos.
 *
 * La revisión es el paso siguiente del mismo surtido, así que se guarda en `commercial.presale_picks`
 * (`reviewed_*`, `review`). Ajustar el pedido lo hace `CommercialOrdersService.ajustarTrasRevision`
 * en la MISMA transacción del cierre: o queda la revisión y el pedido corregido, o ninguno.
 */
@Injectable()
export class PresaleReviewService {
  private readonly logger = new Logger(PresaleReviewService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly scope: ScopeService,
    private readonly orders: CommercialOrdersService,
    private readonly picking: PresalePickingService,
  ) {}

  async inbox(query: Record<string, unknown> = {}): Promise<PresaleReviewInboxResponse> {
    const hoy = relojMx(new Date()).fecha;
    // [MCP.24] `?date=` trae lo que se SURTIÓ ese día (hora de México), revisado o no: la caja revisa el
    // mismo día que se surte (medido en prod: 451 de 467 en 30 días), no el día de entrega.
    let dia: string | null;
    try { dia = diaDeConsulta(query['date']); } catch (e) {
      if (e instanceof DiaInvalido) throw new BadRequestException(e.message);
      throw e;
    }
    const conDia = dia ? { date: dia } : {};
    const almacenes = await this.scope.warehouseIds(query, RUTA);
    if (almacenes !== null && almacenes.length === 0) return { today: hoy, pending: 0, truncated: false, data: [], scope: 'ninguno', ...conDia };
    return this.tk.run(async (trx) => {
      const filas = await this.leer(trx, dia ? { almacenes, dia } : { almacenes });
      const data = filas.map((f) => this.aRenglon(f));
      const pending = await this.contarPendientes(trx, almacenes);
      // Con un día pedido, `truncated` habla de ESE día: si se llegó al tope, la pantalla lo dice.
      const truncated = dia ? filas.length >= TOPE : pending > data.filter((d) => d.state === 'por_revisar').length;
      return { today: hoy, pending, truncated, data, scope: almacenes === null ? 'todos' : 'propios', ...conDia };
    });
  }

  /**
   * `[MCP.57]` El ticket de Kepler de un pedido, por su folio. Aparte de `detail`, que sólo abre lo confirmado: un pedido
   * ya entregado también se reimprime. Fuera del alcance contesta lo mismo que si no existiera.
   */
  async ticketOf(code: string, query: Record<string, unknown> = {}): Promise<PresaleReviewTicketLookup> {
    const folio = folioDeLectura(code);
    if (!folio) throw new BadRequestException('Eso no es el folio de un pedido.');
    const almacenes = await this.scope.warehouseIds(query, RUTA);
    if (almacenes !== null && almacenes.length === 0) throw new ForbiddenException('Tu usuario no tiene una sucursal asignada.');
    return this.tk.run(async (trx) => {
      const qb = trx('commercial.orders as o')
        .leftJoin('commercial.customers as c', function () { this.on('c.id', '=', 'o.customer_id').andOn('c.tenant_id', '=', 'o.tenant_id'); })
        .leftJoin('commercial.presale_picks as pp', function () { this.on('pp.order_id', '=', 'o.id').andOn('pp.tenant_id', '=', 'o.tenant_id'); })
        .leftJoin('commercial.order_kepler_documents as d', function () {
          this.on('d.order_id', '=', 'o.id').andOn('d.tenant_id', '=', 'o.tenant_id').andOnNull('d.unlinked_at');
        })
        .where('o.code', folio)
        .whereNotNull('o.requested_delivery_date');
      if (almacenes !== null) qb.whereIn('o.warehouse_id', almacenes);
      const f = await qb.first('o.id', 'o.code', 'c.name as customer_name', 'pp.reviewed_at', 'd.folio_digital') as
        { id: string; code: string; customer_name: string | null; reviewed_at: unknown; folio_digital: string | null } | undefined;
      if (!f) throw new NotFoundException('Pedido no encontrado en tu sucursal.');
      return { order_id: f.id, code: f.code, customer_name: f.customer_name ?? null, reviewed: !!f.reviewed_at, ticket: f.folio_digital ?? null };
    });
  }

  async detail(orderId: string, query: Record<string, unknown> = {}): Promise<PresaleReviewDetail> {
    if (!UUID_RE.test(orderId)) throw new BadRequestException('id inválido');
    const almacenes = await this.scope.warehouseIds(query, RUTA);
    return this.tk.run(async (trx) => {
      const fila = await this.enAlcance(trx, orderId, almacenes);
      const renglones = armarRenglonesRevision(await this.vivos(trx, orderId), (fila['report'] as PresalePickReport | null) ?? null);
      const ids = renglones.map((r) => r.product_id).filter((x): x is string => !!x);
      let estado: ((w: string, p: string) => EstadoEnSucursal) | null = null;
      try {
        const r = await estadoDeProductos(trx, [{ id: String(fila['warehouse_id']), code: (fila['warehouse_code'] as string) ?? null }], ids);
        estado = r.estado;
      } catch (e) {
        // La existencia es ayuda, no requisito: sin ella la caja revisa igual y se DECLARA «sin dato».
        this.logger.warn(`[MCP.10] no se pudo leer la existencia de ${fila['code']}: ${(e as Error).message}`);
      }
      // [VTK.15] El SKU de los renglones que el surtido borró sale del catálogo (ya no hay renglón).
      const sinSku = [...new Set(renglones.filter((r) => !r.sku && r.product_id).map((r) => r.product_id as string))];
      const skuDe = new Map<string, string>(
        sinSku.length
          ? ((await trx('catalog.products').whereIn('id', sinSku).select('id', 'sku')) as Array<{ id: string; sku: string | null }>)
              .filter((p) => !!p.sku).map((p) => [p.id, String(p.sku)])
          : [],
      );
      const skuDeRenglon = (r: (typeof renglones)[number]): string | null => r.sku ?? (r.product_id ? skuDe.get(r.product_id) ?? null : null);
      // [MCP.10.3] Los códigos de Kepler de la sucursal, para escanear. Ayuda, no requisito: si no se leen,
      // `codes` va ausente y la pantalla lo DECLARA (se toca en la lista). En un savepoint: una lectura que
      // falla no puede abortar la transacción de la que cuelga el resto del detalle.
      const codigos = await this.codigosDeSkus(trx, fila, renglones.map(skuDeRenglon));
      // [MCP.54] El umbral de «pieza por pieza» que contestó Dirección; sin él, todo de una pasada.
      const regla = await this.umbralPiezaPorPieza(trx);
      // [MCP.78] La versión activa de los renglones sin clave de Kepler. Ayuda, no requisito: si no se lee, la caja sigue
      // con el aviso de siempre (quitarlo o cobrar a mano).
      const versiones = await this.versionesDe(trx, renglones.filter((r) => !skuDeRenglon(r) && r.product_id).map((r) => r.product_id as string));
      const lines: PresaleReviewLine[] = renglones.map((r) => {
        let stock: PresaleReviewLine['stock'] = null;
        if (estado && r.product_id) {
          const e = estado(String(fila['warehouse_id']), r.product_id);
          stock = { state: e.state, qty: e.qty == null ? null : Math.floor((e.qty + 1e-9) / (r.factor || 1)), checked_at: e.checked_at };
        }
        const sku = skuDeRenglon(r);
        return {
          key: r.key, product_id: r.product_id, product_name: r.product_name,
          sku, unit: r.unit, factor: r.factor,
          ordered: r.ordered, picked: r.picked, restorable: r.restorable, stock,
          ...(r.substitutes_for ? { substitutes_for: r.substitutes_for } : {}),
          // [MCP.56] La petición del vendedor de quitarlo: sin esto la cajera nunca la veía.
          ...(r.removal_request ? { removal_request: r.removal_request } : {}),
          ...(codigos ? { codes: sku ? codigos.get(sku) ?? [] : [] } : {}),
          count_mode: modoDeConteo(r, regla.umbral),
          // [MCP.78] El producto es un duplicado sin clave de Kepler y tiene versión activa: la caja lo cambia por ella.
          ...(!sku && r.product_id && versiones.get(r.product_id) ? { active_version: versiones.get(r.product_id) } : {}),
        };
      });
      // [MCP.18] Por qué cambió antes de llegar a caja: lo que corrigió la vendedora y lo que quitó el surtido.
      const justifications = armarJustificantes({
        historia: (await historiaDeCambios(trx, [orderId])).get(orderId) ?? [],
        reporte: (fila['report'] as PresalePickReport | null) ?? null,
        surtio: { name: (fila['finished_by_name'] as string) ?? null, at: fila['finished_at'] as string },
      });
      return { order: this.aRenglon(fila), lines, justifications, count_rule: regla };
    });
  }

  /**
   * `[MCP.10.3]` ¿En qué pedido por revisar de mi sucursal está este producto? Por código de Kepler, SKU
   * o nombre. Para cuando la caja tiene en la mano algo que no es del pedido abierto (dos rutas o dos
   * pedidos en el mismo carrito). Los renglones que el surtido borró no se buscan (ya no están en el pedido).
   */
  async search(query: Record<string, unknown> = {}): Promise<PresaleReviewSearchResponse> {
    const q = String(query['q'] ?? '').trim().slice(0, 80);
    if (!q) return { q, data: [], truncated: false };
    const almacenes = await this.scope.warehouseIds(query, RUTA);
    if (almacenes !== null && almacenes.length === 0) return { q, data: [], truncated: false };
    return this.tk.run(async (trx) => {
      const pedidos = (await this.leer(trx, { almacenes })).filter((f) => !f['reviewed_at']);
      if (!pedidos.length) return { q, data: [], truncated: false };
      const porId = new Map(pedidos.map((f) => [String(f['id']), f]));
      const filas = (await trx('commercial.order_lines as l')
        .leftJoin('catalog.products as p', 'p.id', 'l.product_id')
        .whereIn('l.order_id', [...porId.keys()])
        .select('l.order_id', 'p.nombre as product_name', 'p.sku')) as Array<{ order_id: string; product_name: string | null; sku: string | null }>;
      const sucDe = (orderId: string): string => String(porId.get(orderId)?.['warehouse_code'] ?? '').trim();
      // Los códigos de Kepler de cada sucursal, en un savepoint: si fallan, se busca igual por SKU y nombre.
      const skusPorSuc = new Map<string, Set<string>>();
      for (const l of filas) {
        const suc = sucDe(l.order_id);
        if (suc && l.sku) skusPorSuc.set(suc, (skusPorSuc.get(suc) ?? new Set<string>()).add(l.sku));
      }
      const codigos = new Map<string, ReturnType<typeof codigosDeFicha>>();
      for (const [suc, skus] of skusPorSuc) {
        try {
          const fichas = await trx.transaction((sp) => kdiiPorSku(sp, suc, [...skus]));
          for (const f of fichas) codigos.set(`${suc}|${f.sku}`, codigosDeFicha(f));
        } catch (e) {
          this.logger.warn(`[MCP.10.3] búsqueda sin códigos de Kepler de la sucursal ${suc}: ${(e as Error).message}`);
        }
      }
      const hallados = buscarEnRenglones(q, filas.map((l) => ({
        order_id: l.order_id, product_name: l.product_name ?? 'Producto', sku: l.sku,
        codes: l.sku ? codigos.get(`${sucDe(l.order_id)}|${l.sku}`) ?? [] : [],
      })));
      const pendientes = await this.contarPendientes(trx, almacenes);
      const data = hallados.slice(0, TOPE_BUSQUEDA).map(({ r, match }) => {
        const f = porId.get(r.order_id) as Record<string, unknown>;
        return {
          order_id: r.order_id, code: String(f['code']), customer_name: (f['customer_name'] as string) ?? null,
          seller_name: (f['seller_name'] as string) ?? null, product_name: r.product_name, sku: r.sku, match,
        };
      });
      return { q, data, truncated: hallados.length > TOPE_BUSQUEDA || pendientes > pedidos.length };
    });
  }

  /**
   * `[MCP.46]` Qué poner en lugar de un faltante desde la caja: el MISMO buscador del surtidor (MCP.13) —con precio
   * en la sucursal, sin promociones, sin lo que ya está en el pedido—, con la llave de la caja.
   */
  substitutes(orderId: string, lineId: string, q: string, query: Record<string, unknown> = {}): Promise<PresaleSubstituteResponse> {
    return this.picking.substitutes(orderId, lineId, q, query);
  }

  async finish(orderId: string, dto: PresaleReviewFinishRequest, query: Record<string, unknown> = {}): Promise<PresaleReviewFinishResponse> {
    if (!UUID_RE.test(orderId)) throw new BadRequestException('id inválido');
    const { userId, nombre } = await this.picking.quien();
    const almacenes = await this.scope.warehouseIds(query, RUTA);
    return this.tk.run(async (trx) => {
      const fila = await this.enAlcance(trx, orderId, almacenes);
      const pick = await trx('commercial.presale_picks').where({ order_id: orderId }).forUpdate().first();
      if (!pick?.finished_at) throw new ConflictException('El surtidor todavía no termina este pedido.');
      if (pick.reviewed_at) {
        throw new ConflictException(`Este pedido ya lo revisó ${pick.reviewed_by_name} a las ${horaMx(pick.reviewed_at)}.`);
      }
      const renglones = armarRenglonesRevision(await this.vivos(trx, orderId), (pick.report as PresalePickReport | null) ?? null);
      // [MCP.18] El motivo de lo que la caja deja por debajo de lo surtido, validado antes de escribir.
      let motivos: ReturnType<typeof motivosPorRenglon>;
      try {
        motivos = motivosPorRenglon((dto?.lines ?? []) as unknown as Array<Record<string, unknown>>, MOTIVOS_CAJA, 'key');
      } catch (e) {
        if (e instanceof MotivoInvalido) throw new BadRequestException(e.message);
        throw e;
      }
      // [MCP.54] Pieza por pieza: el umbral vigente y qué renglones tienen código de barras en Kepler (sólo se exige
      // escanear lo que se puede escanear; si los códigos no se leen, no se exige lo que no se puede comprobar).
      const regla = await this.umbralPiezaPorPieza(trx);
      let escaneables: Set<string> | null = null;
      if (regla.umbral != null) {
        const skuDe = await this.skusDeRenglones(trx, renglones);
        const codigos = await this.codigosDeSkus(trx, fila, renglones.map(skuDe));
        if (codigos) escaneables = new Set(renglones.filter((r) => (codigos.get(skuDe(r) ?? '') ?? []).length > 0).map((r) => r.key));
      }
      let plan;
      try {
        // [MCP.67] Lo puesto en lugar de lo que faltó cuenta como contenido del pedido; que sea válido se revisa abajo.
        const puesto = (dto as { substitutes?: unknown })?.substitutes;
        plan = planearRevision(renglones, dto?.lines ?? [], { umbral: regla.umbral, escaneables, conSustituto: Array.isArray(puesto) && puesto.length > 0 });
      } catch (e) {
        if (e instanceof RevisionInvalida) throw new BadRequestException(e.message);
        throw e;
      }
      // [MCP.18] D4: lo que la caja deja por debajo de lo surtido trae su porqué, o no se escribe nada.
      if (MOTIVO_OBLIGATORIO_EN_SERVIDOR) {
        try {
          // [MCP.55] Lo que se quita del pedido lleva su porqué siempre, aunque el surtidor no hubiera dejado nada.
          exigirMotivosDeRenglones(plan.lines.filter((l) => l.final < l.picked - 1e-9 || l.removed).map((l) => ({ id: l.key, product_name: l.product_name })), motivos);
        } catch (e) {
          if (e instanceof MotivoInvalido) throw new BadRequestException(e.message);
          throw e;
        }
      }
      // [MCP.78] Los renglones duplicados que la caja cambia por su versión activa: se valida ANTES de escribir nada.
      const pedidos = (dto as { swaps?: unknown })?.swaps;
      let cambios: ReturnType<typeof validarCambios> = [];
      if (Array.isArray(pedidos) && pedidos.length) {
        const versiones = await versionesActivas(trx, renglones.filter((r) => !!r.product_id).map((r) => r.product_id as string));
        try {
          cambios = validarCambios(pedidos, renglones, versiones);
        } catch (e) {
          if (e instanceof CambioInvalido) throw new BadRequestException(e.message);
          throw e;
        }
      }
      // [MCP.46] Lo que la caja pone en lugar de un faltante: se valida ANTES de escribir nada.
      let sustitutos: ReturnType<typeof validarSustitutos>;
      try {
        sustitutos = validarSustitutos((dto as { substitutes?: Array<Record<string, unknown>> })?.substitutes, plan, renglones);
      } catch (e) {
        if (e instanceof RevisionInvalida) throw new BadRequestException(e.message);
        throw e;
      }
      // [MCP.77] D1: lo que la caja agrega sin que faltara nada, con su motivo. Se valida ANTES de escribir nada.
      let agregados: ReturnType<typeof validarAgregados>;
      try {
        agregados = validarAgregados((dto as { additions?: Array<Record<string, unknown>> })?.additions, renglones, sustitutos, MOTIVOS_AGREGAR_EN_CAJA);
      } catch (e) {
        if (e instanceof RevisionInvalida) throw new BadRequestException(e.message);
        throw e;
      }
      // [MCP.49][MCP.50] La unidad y su factor salen de la escalera de Kepler de la sucursal, no de la pantalla.
      const unidadesPuestas = await this.unidadesDeSustitutos(trx, String(fila['warehouse_id']), sustitutos, plan, renglones);
      const unidadesAgregadas = await this.unidadesDeSustitutos(trx, String(fila['warehouse_id']),
        agregados.map((a) => ({ ...a, for_key: '', for_product_name: 'lo agregado' })), plan, renglones);
      let totales = { total_before: Number(fila['total']), total_after: Number(fila['total']) };
      const ajustar = async (): Promise<void> => {
        if (plan.cambia) totales = await this.orders.ajustarTrasRevision(trx, orderId, plan, `revisión en caja: ${nombre}`);
      };
      // [MCP.67] Con sustitutos, primero entran ellos y luego se quita lo que faltó: si era lo único del pedido, quitarlo
      // antes lo dejaba sin renglones y `ajustarTrasRevision` lo rechaza (con razón). Todo va en la misma transacción.
      if (!sustitutos.length) await ajustar();
      const puestos: NonNullable<PresaleReviewResult['substitutes']> = [];
      const agregadosEscritos: NonNullable<PresaleReviewResult['added']> = [];
      if (agregados.length) {
        // [MCP.77] Entran por la misma pieza que el cambio: precio de Kepler de la sucursal; sin precio, no se escribe nada.
        const escritos = await this.orders.agregarSustitutos(trx, orderId, agregados.map((x, i) => ({
          product_id: x.product_id, quantity: x.quantity, qty_unit: unidadesAgregadas[i].unit, qty_factor: unidadesAgregadas[i].factor,
          for_product_name: '',
          notes: `Agregado en caja: ${MOTIVOS_AGREGAR_EN_CAJA.find((m) => m.key === x.reason)?.label ?? x.reason}${x.reason_note ? ` (${x.reason_note})` : ''}`,
        })));
        const nombres = new Map((await trx('catalog.products').whereIn('id', agregados.map((x) => x.product_id)).select('id', 'nombre'))
          .map((p: { id: string; nombre: string }) => [p.id, p.nombre] as const));
        agregados.forEach((x, i) => agregadosEscritos.push({
          product_id: x.product_id, product_name: nombres.get(x.product_id) ?? '', quantity: x.quantity, unit: unidadesAgregadas[i].unit,
          line_total: escritos[i]?.line_total ?? 0, reason: x.reason, ...(x.reason_note ? { reason_note: x.reason_note } : {}),
        }));
        if (!sustitutos.length) totales = { total_before: totales.total_before, total_after: await this.orders.recalcularTotalEnTrx(trx, orderId) };
      }
      if (sustitutos.length) {
        // El precio es el de Kepler de la sucursal (MCP.13): sin precio, se rechaza y no se escribe nada.
        const escritos = await this.orders.agregarSustitutos(trx, orderId, sustitutos.map((x, i) => ({
          product_id: x.product_id, quantity: x.quantity, qty_unit: unidadesPuestas[i].unit, qty_factor: unidadesPuestas[i].factor,
          for_product_name: x.for_product_name,
          notes: x.mismo
            ? `En ${unidadesPuestas[i].unit}: no llegó ${renglones.find((r) => r.key === x.for_key)?.unit ?? 'la presentación pedida'} completa (contado en caja)`
            : `En lugar de «${x.for_product_name}» (cambiado en caja)`,
        })));
        await ajustar();
        const nombres = new Map((await trx('catalog.products').whereIn('id', sustitutos.map((x) => x.product_id)).select('id', 'nombre'))
          .map((p: { id: string; nombre: string }) => [p.id, p.nombre] as const));
        sustitutos.forEach((x, i) => puestos.push({
          for_key: x.for_key, for_product_name: x.for_product_name, product_id: x.product_id,
          product_name: nombres.get(x.product_id) ?? '', quantity: x.quantity, unit: unidadesPuestas[i].unit, line_total: escritos[i]?.line_total ?? 0,
        }));
        totales = { total_before: totales.total_before, total_after: await this.orders.recalcularTotalEnTrx(trx, orderId) };
      }
      // [MCP.78] El renglón se queda con su cantidad y su precio; sólo cambia el producto por su versión activa. Lo que se
      // quitó del pedido en esta revisión ya no se cambia. Queda dicho en la nota del renglón y en la revisión guardada.
      const cambiados: NonNullable<PresaleReviewResult['swapped']> = [];
      for (const c of cambios) {
        if (!((plan.lines.find((l) => l.key === c.key)?.final ?? 0) > 1e-9)) continue;
        const n = await trx('commercial.order_lines').where({ id: c.line_id, order_id: orderId, product_id: c.from_product_id }).update({
          product_id: c.to.product_id,
          notes: trx.raw(`concat_ws(' · ', NULLIF(notes, ''), ?::text)`, [`Cambiado en caja por su versión activa (antes: ${c.from_product_name})`]),
        });
        if (n) cambiados.push({ key: c.key, from_product_id: c.from_product_id, from_product_name: c.from_product_name, product_id: c.to.product_id, product_name: c.to.product_name, sku: c.to.sku });
      }
      // [MCP.54] Dónde se deja: piso si lleva caja, bulto o cubeta; repisa si todo va en bolsa. No tumba la revisión.
      const lugar = await this.asignarLugar(trx, String(fila['warehouse_id']), [
        ...plan.lines.filter((l) => l.final > 1e-9).map((l) => l.unit), ...puestos.map((p) => p.unit), ...agregadosEscritos.map((p) => p.unit),
      ]);
      const review: PresaleReviewResult = {
        lines: conMotivosEnRevision(plan.lines, motivos), ...totales, ...(puestos.length ? { substitutes: puestos } : {}),
        ...(agregadosEscritos.length ? { added: agregadosEscritos } : {}),
        place: lugar.place,
      };
      if (cambiados.length) review.swapped = cambiados;
      await trx('commercial.presale_picks').where({ id: pick.id }).update({
        reviewed_by: userId,
        reviewed_by_name: nombre,
        reviewed_at: trx.fn.now(),
        review: JSON.stringify(review),
        ...(lugar.columnas ? {
          staging_bin_id: lugar.bin_id, staging_tier: lugar.place.tier, staging_code: lugar.place.code,
          staging_nivel: lugar.place.nivel, staging_note: lugar.place.note ?? null,
        } : {}),
        updated_at: trx.fn.now(),
      });
      if (plan.cambia || puestos.length || agregadosEscritos.length) {
        const completos = plan.lines.filter((l) => l.resolution === 'completo').length;
        const titulo = completos ? `La caja completó ${completos} ${completos === 1 ? 'producto' : 'productos'}` : 'La caja ajustó tu pedido';
        this.picking.avisarVendedora(fila, titulo, `${fila['customer_name'] ?? fila['code']} · nuevo total ${totales.total_after.toFixed(2)}`);
      }
      return { order_id: orderId, review };
    });
  }

  /**
   * `[MCP.50]` Las presentaciones más chicas del mismo producto de un renglón que quedó corto, para contarlo en
   * otra unidad desde la caja. Sólo lectura; es la misma lectura de Surtir (MCP.17) con la llave de la caja.
   */
  /** `[MCP.77]` D1: qué se puede agregar al pedido desde la caja (nombre, SKU o código), con precio y existencia. */
  addCandidates(orderId: string, q: string, query: Record<string, unknown> = {}): Promise<PresaleReviewAddCandidatesResponse> {
    return this.picking.productosParaAgregar(orderId, q, query);
  }

  otherUnits(orderId: string, lineId: string, query: Record<string, unknown> = {}): Promise<PresaleOtherUnitsResponse> {
    return this.picking.otherUnits(orderId, lineId, query);
  }

  /**
   * `[MCP.54]` Las posiciones de espera de mi sucursal con nivel (N1 piso, N2–N3 repisa) y cuántos pedidos revisados
   * esperan en cada una. Sólo lectura, con la llave de la caja.
   */
  async places(query: Record<string, unknown> = {}): Promise<PresaleStagingPlacesResponse> {
    const almacenes = await this.scope.warehouseIds(query, RUTA);
    const wh = this.almacenUnico(query, almacenes);
    return this.tk.run(async (trx) => ({ warehouse_id: wh, data: await this.posiciones(trx, wh) }));
  }

  /**
   * `[MCP.54]` Dar de alta posiciones de espera de un nivel: los siguientes códigos libres E01–E99 de la sucursal
   * (los mismos de las posiciones de embarque, GP.14). Lo hace quien administra las ubicaciones (D-54.5).
   */
  async addPlaces(dto: { nivel?: unknown; cuantas?: unknown }, query: Record<string, unknown> = {}): Promise<PresaleStagingPlacesResponse> {
    const nivel = Number(dto?.nivel);
    const cuantas = Number(dto?.cuantas);
    if (![1, 2, 3].includes(nivel)) throw new BadRequestException('El nivel es 1 (piso), 2 o 3 (repisa).');
    if (!Number.isInteger(cuantas) || cuantas < 1 || cuantas > 20) throw new BadRequestException('Se dan de alta de 1 a 20 posiciones a la vez.');
    const almacenes = await this.scope.warehouseIds(query, RUTA);
    const wh = this.almacenUnico(query, almacenes);
    const { userId } = await this.picking.quien();
    return this.tk.run(async (trx) => {
      // Un candado por sucursal: dos altas a la vez no toman el mismo código.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext('mcp54-espera:' || ?))`, [wh]);
      const usados = new Set(((await trx('commercial.warehouse_bins').where({ warehouse_id: wh }).select('code')) as Array<{ code: string }>)
        .map((b) => String(b.code).trim().toUpperCase()));
      const libres: string[] = [];
      for (let i = 1; i <= 99 && libres.length < cuantas; i++) {
        const code = `E${String(i).padStart(2, '0')}`;
        if (!usados.has(code)) libres.push(code);
      }
      if (libres.length < cuantas) throw new ConflictException(`Sólo quedan ${libres.length} códigos libres (E01–E99) en esta sucursal.`);
      await trx('commercial.warehouse_bins').insert(libres.map((code) => ({
        tenant_id: trx.raw('public.current_tenant_id()'), warehouse_id: wh, code, label: `Nivel ${nivel} · ${nivel === 1 ? 'piso' : 'repisa'}`,
        familia: 'espera', nivel, estado: 'activa', active: true, created_by: userId, updated_by: userId,
      })));
      return { warehouse_id: wh, data: await this.posiciones(trx, wh), added: libres };
    });
  }

  // ───────────────────────────── Interno ─────────────────────────────

  /** `[MCP.54]` La sucursal de la caja: la que pide (`warehouse_id`) si está en su alcance, o la única que tiene. */
  private almacenUnico(query: Record<string, unknown>, almacenes: string[] | null): string {
    const pedido = typeof query['warehouse_id'] === 'string' ? String(query['warehouse_id']) : null;
    if (pedido) {
      if (!UUID_RE.test(pedido)) throw new BadRequestException('warehouse_id inválido');
      if (almacenes && !almacenes.includes(pedido)) throw new ForbiddenException('Esa sucursal no es tuya.');
      return pedido;
    }
    if (almacenes?.length === 1) return almacenes[0];
    throw new BadRequestException('Elige la sucursal (warehouse_id).');
  }

  /** `[MCP.54]` Posiciones de espera con nivel, y cuántos pedidos revisados esperan en cada una (aún sin cargar). */
  private async posiciones(trx: Knex.Transaction, warehouseId: string): Promise<PresaleStagingSpot[]> {
    const { rows } = await trx.raw(
      `SELECT b.id, b.code, b.nivel::int AS nivel,
              (SELECT count(*)::int FROM commercial.presale_picks p
                WHERE p.staging_bin_id = b.id AND p.reviewed_at > now() - interval '2 days'
                  AND NOT EXISTS (SELECT 1 FROM commercial.load_guide_orders g
                                   WHERE g.order_id = p.order_id AND g.status <> 'quitado')) AS pedidos
         FROM commercial.warehouse_bins b
        WHERE b.warehouse_id = ? AND b.familia = 'espera' AND b.estado = 'activa' AND b.nivel BETWEEN 1 AND 3
        ORDER BY b.nivel, b.code`,
      [warehouseId],
    );
    return (rows as Array<{ id: string; code: string; nivel: number; pedidos: number }>).map((r) => ({
      id: r.id, code: r.code, nivel: Number(r.nivel), pedidos: Number(r.pedidos),
    }));
  }

  /**
   * `[MCP.54]` El lugar del pedido revisado. En un savepoint: si la base todavía no tiene las columnas (migración sin
   * aplicar) o la lectura falla, la revisión se cierra igual y el lugar lo DICE (`code: null` con su nota).
   */
  private async asignarLugar(trx: Knex.Transaction, warehouseId: string, unidades: string[]): Promise<{
    place: PresaleReviewPlace; bin_id: string | null; columnas: boolean;
  }> {
    const tier = lugarDelPedido(unidades);
    const nombre = tier === 'piso' ? 'N1 (piso)' : 'N2–N3 (repisa)';
    try {
      return await trx.transaction(async (sp) => {
        const { rows } = await sp.raw(
          `SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'presale_picks' AND column_name = 'staging_bin_id'`,
        );
        if (!rows.length) {
          return { place: { tier, code: null, nivel: null, note: 'Sin lugar asignado: déjalo donde siempre.' }, bin_id: null, columnas: false };
        }
        const spot = elegirLugar(tier, await this.posiciones(sp, warehouseId));
        if (!spot) {
          return {
            place: { tier, code: null, nivel: null, note: `No hay posiciones ${nombre} dadas de alta en esta sucursal: déjalo donde siempre.` },
            bin_id: null, columnas: true,
          };
        }
        return { place: { tier, code: spot.code, nivel: spot.nivel }, bin_id: spot.id, columnas: true };
      });
    } catch (e) {
      this.logger.warn(`[MCP.54] no se pudo asignar el lugar: ${(e as Error).message}`);
      return { place: { tier, code: null, nivel: null, note: 'No se pudo asignar el lugar; déjalo donde siempre.' }, bin_id: null, columnas: false };
    }
  }

  /**
   * `[MCP.54]` Hasta cuántos paquetes o piezas por renglón se cuentan pieza por pieza: la respuesta VIGENTE de Dirección
   * en `platform.business_definitions` (ley 5). Sin tabla, sin pregunta o sin respuesta → `umbral: null` con el motivo:
   * todo de una pasada, como antes. En un savepoint: una lectura que falla no aborta la revisión.
   */
  private async umbralPiezaPorPieza(trx: Knex.Transaction): Promise<{ umbral: number | null; motivo?: string }> {
    try {
      return await trx.transaction(async (sp) => {
        const { rows } = await sp.raw(`SELECT to_regclass('platform.business_definitions')::text AS t`);
        if (!rows[0]?.t) return { umbral: null, motivo: 'las definiciones de negocio no existen en esta base' };
        const def = (await sp('platform.business_definitions').where({ key: DEFINICION_UMBRAL_PIEZA_POR_PIEZA }).whereNull('deleted_at')
          .first('id', 'status')) as { id: string; status: 'pendiente' | 'respondida' | 'descartada' } | undefined;
        if (!def) return { umbral: null, motivo: 'falta la pregunta a Dirección' };
        const resp = (await sp('platform.business_definition_answers').where({ definition_id: def.id })
          .select('id', 'definition_id', 'value', sp.raw('valid_from::text AS valid_from'), 'note', 'answered_by', 'answered_at')) as Array<Record<string, unknown>>;
        const respuestas = resp.map((r) => ({
          id: String(r['id']), definition_id: String(r['definition_id']), value: r['value'], valid_from: String(r['valid_from']).slice(0, 10),
          note: String(r['note'] ?? ''), answered_by: String(r['answered_by']), answered_at: new Date(String(r['answered_at'])).toISOString(),
        }));
        const v = resolverDefinicion(def, respuestas, todayMx());
        if (v.estado !== 'definida') return { umbral: null, motivo: v.motivo === 'sin_respuesta' ? 'Dirección no la ha contestado' : v.motivo };
        const n = Number(v.valor);
        if (!Number.isFinite(n) || n < 1) return { umbral: null, motivo: 'la respuesta no es un número válido' };
        return { umbral: Math.floor(n) };
      });
    } catch (e) {
      this.logger.warn(`[MCP.54] no se pudo leer el umbral: ${(e as Error).message}`);
      return { umbral: null, motivo: 'no se pudo leer la regla' };
    }
  }

  /** `[MCP.78]` Versión activa de cada producto sin clave. En un savepoint: si falla, no tumba el detalle. */
  private async versionesDe(trx: Knex.Transaction, productIds: string[]): Promise<Map<string, PresaleReviewActiveVersion>> {
    if (!productIds.length) return new Map();
    try {
      return await trx.transaction((sp) => versionesActivas(sp, productIds));
    } catch (e) {
      this.logger.warn(`[MCP.78] no se pudo leer la versión activa: ${(e as Error).message}`);
      return new Map();
    }
  }

  /** `[VTK.15]` El SKU de cada renglón; el de los que el surtido borró sale del catálogo (ya no hay renglón). */
  private async skusDeRenglones(
    trx: Knex.Transaction, renglones: Array<{ sku?: string | null; product_id: string | null }>,
  ): Promise<(r: { sku?: string | null; product_id: string | null }) => string | null> {
    const sinSku = [...new Set(renglones.filter((r) => !r.sku && r.product_id).map((r) => r.product_id as string))];
    const skuDe = new Map<string, string>(
      sinSku.length
        ? ((await trx('catalog.products').whereIn('id', sinSku).select('id', 'sku')) as Array<{ id: string; sku: string | null }>)
            .filter((p) => !!p.sku).map((p) => [p.id, String(p.sku)])
        : [],
    );
    return (r) => r.sku ?? (r.product_id ? skuDe.get(r.product_id) ?? null : null);
  }

  /**
   * `[MCP.10.3]` Los códigos de Kepler de la sucursal por SKU. Ayuda, no requisito: `null` = no se pudieron leer. En un
   * savepoint: una lectura que falla no puede abortar la transacción de la que cuelga el resto.
   */
  private async codigosDeSkus(
    trx: Knex.Transaction, fila: Record<string, unknown>, skus: Array<string | null>,
  ): Promise<Map<string, PresaleReviewLine['codes']> | null> {
    const sucursal = String(fila['warehouse_code'] ?? '').trim();
    const unicos = [...new Set(skus.filter((s): s is string => !!s))];
    if (!sucursal || !unicos.length) return null;
    try {
      const fichas = await trx.transaction((sp) => kdiiPorSku(sp, sucursal, unicos));
      return new Map(fichas.map((f) => [f.sku, codigosDeFicha(f)]));
    } catch (e) {
      this.logger.warn(`[MCP.10.3] no se pudieron leer los códigos de Kepler de ${fila['code']}: ${(e as Error).message}`);
      return null;
    }
  }


  /** `[MCP.49][MCP.50]` Una unidad por sustituto, en el mismo orden, validada contra la escalera de la sucursal. */
  private async unidadesDeSustitutos(
    trx: Knex.Transaction,
    warehouseId: string,
    sustitutos: ReturnType<typeof validarSustitutos>,
    plan: { lines: Array<{ key: string; ordered: number; final: number }> },
    renglones: Array<{ key: string; unit: string; factor: number }>,
  ): Promise<Array<{ unit: string; factor: number }>> {
    if (!sustitutos.length) return [];
    const prods = (await trx('catalog.products').whereIn('id', sustitutos.map((x) => x.product_id))
      .select('id', 'sku', 'nombre')) as Array<{ id: string; sku: string | null; nombre: string | null }>;
    const porId = new Map(prods.map((p) => [p.id, p]));
    const skus = prods.map((p) => String(p.sku ?? '').trim()).filter(Boolean);
    const escaleras = await this.orders.escalerasDeAlmacen(trx, warehouseId, skus);
    try {
      return sustitutos.map((x) => {
        const p = porId.get(x.product_id);
        if (!p) throw new RevisionInvalida(`El producto puesto en lugar de «${x.for_product_name}» no existe.`);
        const unidades = unidadesDeEscalera(escaleras.get(String(p.sku ?? '').trim()));
        const r = renglones.find((y) => y.key === x.for_key);
        const l = plan.lines.find((y) => y.key === x.for_key);
        const renglon = r && l ? { unit: r.unit, factor: Number(r.factor), ordered: l.ordered, final: l.final } : undefined;
        const u = unidadDelSustituto(x, unidades, p.nombre ?? 'El producto', renglon);
        return { unit: u.unit, factor: u.factor };
      });
    } catch (e) {
      if (e instanceof RevisionInvalida) throw new BadRequestException(e.message);
      throw e;
    }
  }

  private async enAlcance(trx: Knex.Transaction, orderId: string, almacenes: string[] | null): Promise<Record<string, unknown>> {
    if (almacenes !== null && almacenes.length === 0) throw new ForbiddenException('Tu usuario no tiene una sucursal asignada.');
    const [fila] = await this.leer(trx, { almacenes, orderId });
    if (!fila) throw new NotFoundException('Pedido surtido no encontrado en tu sucursal.');
    return fila;
  }

  private async vivos(trx: Knex.Transaction, orderId: string): Promise<RenglonVivo[]> {
    const filas = await trx('commercial.order_lines as l')
      .leftJoin('catalog.products as p', 'p.id', 'l.product_id')
      .where('l.order_id', orderId)
      .orderBy('l.line_number', 'asc')
      // [MCP.56] La petición del vendedor de quitarlo, con quién la hizo.
      .leftJoin('identity.users as ru', 'ru.id', 'l.removal_requested_by')
      .select('l.id', 'l.product_id', 'l.quantity', 'l.qty_unit', 'l.qty_factor', 'p.nombre as product_name', 'p.sku',
        ...columnasPeticionQuitar(trx));
    type Fila = FilaPeticionQuitar & {
      id: string; product_id: string; quantity: string | number; qty_unit: string | null; qty_factor: string | number | null;
      product_name: string | null; sku?: string | null;
    };
    return (filas as Fila[])
      .map((l) => ({
        line_id: l.id, product_id: l.product_id, product_name: l.product_name ?? 'Producto', sku: l.sku ?? null,
        quantity: Number(l.quantity), qty_unit: l.qty_unit, qty_factor: l.qty_factor == null ? null : Number(l.qty_factor),
        removal_request: peticionQuitarDe(l),
      }));
  }

  /** Cuántos faltan por revisar, sin el tope de filas: es el número que se publica. */
  private async contarPendientes(trx: Knex.Transaction, almacenes: string[] | null): Promise<number> {
    const qb = trx('commercial.presale_picks as pp')
      .join('commercial.orders as o', function () {
        this.on('o.id', '=', 'pp.order_id').andOn('o.tenant_id', '=', 'pp.tenant_id');
      })
      .whereNotNull('pp.finished_at')
      .whereNull('pp.reviewed_at')
      .where('pp.review_required', true)
      .where('o.status', 'confirmed')
      .whereNotNull('o.requested_delivery_date');
    if (almacenes !== null) qb.whereIn('o.warehouse_id', almacenes);
    const r = await qb.count({ n: '*' }).first();
    return Number(r?.n) || 0;
  }

  /** Los pedidos de preventa surtidos: todo lo que falta por revisar (sin límite de días) y lo revisado del último día. */
  private async leer(trx: Knex.Transaction, f: { almacenes: string[] | null; orderId?: string; dia?: string }): Promise<Array<Record<string, unknown>>> {
    const qb = trx('commercial.presale_picks as pp')
      .join('commercial.orders as o', function () {
        this.on('o.id', '=', 'pp.order_id').andOn('o.tenant_id', '=', 'pp.tenant_id');
      })
      .join('commercial.warehouses as w', function () {
        this.on('w.id', '=', 'o.warehouse_id').andOn('w.tenant_id', '=', 'o.tenant_id');
      })
      .leftJoin('commercial.customers as c', function () {
        this.on('c.id', '=', 'o.customer_id').andOn('c.tenant_id', '=', 'o.tenant_id');
      })
      .leftJoin('identity.users as u', 'u.id', 'o.user_id')
      .whereNotNull('pp.finished_at')
      .where('o.status', 'confirmed')
      .whereNotNull('o.requested_delivery_date');
    if (f.almacenes !== null) qb.whereIn('o.warehouse_id', f.almacenes);
    if (f.orderId) qb.where('o.id', f.orderId);
    else if (f.dia) {
      // [MCP.24] Todo lo surtido ese día en hora de México, revisado o no.
      qb.whereRaw(`(pp.finished_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [f.dia])
        // Lo que no pide revisión no se pinta como «por revisar» (igual que la bandeja viva).
        .where(function () { this.where('pp.review_required', true).orWhereNotNull('pp.reviewed_at'); });
    } else {
      qb.where(function () {
        this.where(function () {
          // Sin límite de días: lo que no se revisó se queda hasta que alguien lo revise.
          this.whereNull('pp.reviewed_at').where('pp.review_required', true);
        }).orWhereRaw(`pp.reviewed_at >= now() - interval '${DIAS_REVISADOS} day'`);
      });
    }
    return qb
      .select(
        'o.id', 'o.code', 'o.total', 'o.warehouse_id', 'o.user_id', 'o.notes', 'w.code as warehouse_code',
        trx.raw(`to_char(o.requested_delivery_date, 'YYYY-MM-DD') AS requested_delivery_date`),
        'w.name as warehouse_name', 'c.name as customer_name',
        trx.raw(`coalesce(nullif(btrim(u.nombre), ''), u.username) AS seller_name`),
        'u.username as seller_username',
        'pp.finished_by', 'pp.finished_by_name', 'pp.finished_at', 'pp.outcome', 'pp.report',
        'pp.reviewed_by', 'pp.reviewed_by_name', 'pp.reviewed_at',
        trx.raw('(SELECT count(*) FROM commercial.order_lines ol WHERE ol.order_id = o.id)::int AS lines'),
        trx.raw(`(SELECT m.code FROM commercial.orders m WHERE m.tenant_id = o.tenant_id AND m.id = o.group_id) AS group_code`),
      )
      // Lo que falta por revisar primero, en el orden en que el surtidor lo terminó.
      .orderByRaw('(pp.reviewed_at IS NOT NULL) ASC, pp.finished_at ASC, o.code ASC')
      .limit(TOPE);
  }

  private aRenglon(f: Record<string, unknown>): PresaleReviewInboxRow {
    return {
      order_id: f['id'] as string,
      code: f['code'] as string,
      customer_name: (f['customer_name'] as string) ?? null,
      seller_name: (f['seller_name'] as string) ?? null,
      warehouse_name: (f['warehouse_name'] as string) ?? null,
      requested_delivery_date: f['requested_delivery_date'] as string,
      lines: Number(f['lines']) || 0,
      total: Number(f['total']) || 0,
      finished: { user_id: f['finished_by'] as string, name: f['finished_by_name'] as string, at: iso(f['finished_at']) as string },
      pick_outcome: f['outcome'] === 'con_faltantes' ? 'con_faltantes' : 'completo',
      state: f['reviewed_at'] ? 'revisado' : 'por_revisar',
      reviewed: f['reviewed_at']
        ? { user_id: f['reviewed_by'] as string, name: f['reviewed_by_name'] as string, at: iso(f['reviewed_at']) as string }
        : null,
      group_code: (f['group_code'] as string | null | undefined) ?? null,
      instructions: typeof f['notes'] === 'string' && f['notes'].trim() ? f['notes'].trim() : null,
    };
  }
}

function iso(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** `HH:MM` en hora de México. */
function horaMx(v: unknown): string {
  const d = v instanceof Date ? v : new Date(String(v));
  return new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}
