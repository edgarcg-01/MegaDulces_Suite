import { ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  PresaleKeplerTicketLine, PresaleKeplerTicketPreview, PresaleKeplerTicketRequest, PresaleKeplerTicketResponse, PresaleLinkBlock,
} from '@megadulces/contracts';

import { skusDeKepler } from '../../commercial-inventory/stock-state';
import { relojMx } from '../../warehouse-orders/warehouse-orders.engine';
import { PresaleControlService } from '../presale-control.service';
import { detalleDeRegistros, elegirRegistro, opcionesDeRegistro, otrosRegistros, type EleccionRegistro, type OtroRegistro } from '../registros-cliente';
import { KeplerTicketPreventaSinkAdapter } from './kepler-ticket-preventa-sink.adapter';
import { medioDelCobro, motivoDelRenglonSinKepler, type LineaPedidoTicket } from './ticket-kepler.armador';
import { motivosParaCobrar, type EstadoParaCobrar, type TicketAMano } from './ticket-kepler.compuerta';
import { aplicarPesos, esGranel, leerPesos } from './ticket-kepler.peso';

/**
 * `[MCP.40.2.2]` — **Cobrar la preventa en Kepler, desde Revisión de pedidos.** Anexo TK, D2/D8/D14; ADR-132.
 *
 * Reúne el estado del pedido en la Suite (revisión, liga, cliente, vendedor de la ruta, interruptor y tope) y el de la caja en
 * Kepler (apertura y marca), pasa la compuerta (`motivosParaCobrar`) y, si deja, el escritor escribe ticket + factura en
 * Kepler y aquí se liga al pedido con origen `suite`.
 *
 * ⭐ Idempotente por la marca: si Kepler ya tiene el ticket de este pedido (un COMMIT cuya respuesta se perdió, dos clics) se
 * liga ése y no se escribe otro. La liga en la Suite va DESPUÉS de escribir en Kepler (son dos bases): si la Suite fallara en
 * ese instante, el siguiente intento encuentra la marca y liga.
 */

const TIPO_INTERRUPTOR = 'ticket_preventa';
const BLOQUEO: Record<PresaleLinkBlock, string> = {
  cliente_sin_clave: 'El cliente no tiene clave de Kepler (esperando alta)',
  cliente_de_otra_sucursal: 'El cliente es de otra sucursal: falta ligar su clave en la sucursal del pedido',
  sucursal_sin_documentos: 'La sucursal del pedido no publica documentos de Kepler',
};
const t = (v: unknown): string => String(v ?? '').trim();
/** El total del ticket, con impuestos: la suma de los renglones, en centavos. */
const totalDe = (r: { lineas: { importe: number }[] }): number => Math.round(r.lineas.reduce((s, l) => s + Math.round(l.importe * 100), 0)) / 100;

interface Reunido {
  fila: Record<string, unknown>;
  bloqueo: PresaleLinkBlock | null;
  ligado: string | null;
  sucursal: string;
  caja: number | null;
  cliente: string | null;
  /** `[MCP.89]` La clave del pedido, antes de que la cajera elija otro registro, y los demás registros del cliente. */
  clientePropio?: string;
  otros?: OtroRegistro[];
  registro?: EleccionRegistro;
  vendedor: string | null;
  revisadoEn: string | null;
  /** `id` = `order_lines.id`; `cantidadPedida` sólo en el granel ya pesado (`[MCP.40.3.1b]`). */
  lineas: (LineaPedidoTicket & { id: string; descripcion: string | null; cantidadPedida?: number })[];
  /** Lo que no se entendió o no se aceptó de los pesos capturados: frena, no se ignora. */
  motivosPeso: string[];
  descuentoCanasta: number;
  interruptor: EstadoParaCobrar['interruptor'];
  escritosHoy: number;
  hoy: string;
  /** `YYYY-MM-DD`: la captura del pedido. Desde ahí se buscan tickets a mano del cliente (`[TK.UI.1]`). */
  desde: string;
}

@Injectable()
export class TicketKeplerService {
  private readonly logger = new Logger(TicketKeplerService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly mesa: PresaleControlService,
    private readonly kepler: KeplerTicketPreventaSinkAdapter,
  ) {}

  /** Lo que la Suite sabe del pedido, con el candado del pedido puesto (lo toma `pedidoParaCobrar`). */
  private async reunir(trx: Knex.Transaction, orderId: string, query: Record<string, unknown> | undefined, pesosCrudos?: unknown, registroElegido?: unknown): Promise<Reunido> {
    const tenantId = this.tenantCtx.requireTenantId();
    const hoy = relojMx(new Date()).fecha;
    const { fila, bloqueo, ligado } = await this.mesa.pedidoParaCobrar(trx, orderId, query);
    const sucursal = t(fila['branch']);
    const clave = t(fila['branch_key_code']) || (t(fila['erp_source_branch']) === sucursal ? t(fila['erp_customer_code']) : '');
    // [MCP.89] El mismo cliente dado de alta dos veces en esa sucursal: la cajera elige a cuál se carga.
    // Sin clave en la sucursal no hay nada que elegir: la compuerta lo dice como siempre.
    const otros = clave ? await otrosRegistros(trx, tenantId, t(fila['customer_id']), sucursal, clave) : [];
    const registro = clave ? elegirRegistro(clave, otros, registroElegido) : undefined;
    const extra = (await trx.raw(
      `SELECT coalesce(o.basket_discount_amount, 0)::float8 AS canasta, c.erp_vendor_code AS vendedor, c.erp_source_branch AS ruta_sucursal,
              (SELECT to_char(pp.reviewed_at, 'YYYY-MM-DD"T"HH24:MI:SS') FROM commercial.presale_picks pp WHERE pp.order_id = o.id) AS revisado,
              (SELECT to_char((pp.reviewed_at AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD')
                 FROM commercial.presale_picks pp WHERE pp.order_id = o.id) AS revisado_dia
         FROM commercial.orders o
         LEFT JOIN identity.users u ON u.id = o.user_id
         LEFT JOIN trade.catalogs c ON c.tenant_id = o.tenant_id AND c.id = u.route_id
        WHERE o.id = ?`, [orderId])).rows[0] ?? {};
    const lineas = (await trx.raw(
      `SELECT ol.id::text AS id, ol.product_id::text AS product_id, btrim(p.sku) AS sku, p.nombre AS descripcion, ol.quantity::float8 AS cantidad,
              nullif(btrim(ol.qty_unit), '') AS presentacion, ol.qty_factor::float8 AS factor, ol.line_total::float8 AS importe
         FROM commercial.order_lines ol
         LEFT JOIN catalog.products p ON p.id = ol.product_id
        WHERE ol.order_id = ? AND ol.quantity > 0
        ORDER BY ol.line_number`, [orderId])).rows as Array<{ id: string; product_id: string | null; sku: string; descripcion: string | null; cantidad: number; presentacion: string | null; factor: number | null; importe: number }>;
    // [MCP.75.1] D10: el renglón de un legado sin sku (el «fantasma» que el vendedor eligió) se cobra con el sku de su gemelo,
    // la MISMA regla (VEX.3) con la que el catálogo y el motor del pedido le pusieron precio: lo que se vendió es lo que se cobra.
    // Se resuelve aparte y no con un JOIN: dos productos vivos con el mismo sku duplicarían el renglón. Sin gemelo sigue sin
    // clave y la vista previa lo nombra, como antes. (PD-2026-04341, 2026-12-18: un renglón así frenaba el pedido entero.)
    const sinClave = lineas.filter((l) => !t(l.sku) && l.product_id).map((l) => String(l.product_id));
    const gemelos = sinClave.length ? await skusDeKepler(trx, sinClave) : new Map<string, string>();
    for (const l of lineas) if (!t(l.sku) && l.product_id) l.sku = gemelos.get(String(l.product_id)) ?? l.sku;
    // [MCP.90] Un renglón que llegó SIN unidad se cobra en la unidad base de su ficha de Kepler: así lo arma el escritor
    // (`resolverRenglon`). Si esa base es el kilo, es granel y hay que pesarlo. Antes sólo el escritor lo sabía: la vista previa
    // no pedía el peso, la cajera cobraba y Kepler lo rechazaba con «falta confirmar el peso real» sin casilla donde
    // escribirlo (PD-2026-05287, 29-dic). Si Kepler no contesta, el renglón queda como venía y el escritor lo sigue frenando.
    const sinUnidad = lineas.filter((l) => !l.presentacion && t(l.sku) && (l.factor == null || Number(l.factor) === 1));
    if (sucursal && sinUnidad.length) {
      try {
        const bases = await this.kepler.unidadesBase(sucursal, sinUnidad.map((l) => t(l.sku)));
        for (const l of sinUnidad) if (bases.get(t(l.sku)) === 'KG') l.presentacion = 'KG';
      } catch (err) {
        this.logger.warn(`No se pudo leer en Kepler ${sucursal} la unidad de los renglones sin unidad: ${(err as Error).message}`);
      }
    }
    const sw = sucursal ? (await trx.raw(
      `SELECT encendida, tope_dia, caja FROM commercial.kepler_push_switch WHERE tenant_id = ? AND sucursal = ? AND tipo = ?`,
      [tenantId, sucursal, TIPO_INTERRUPTOR])).rows[0] as { encendida: boolean; tope_dia: number | null; caja: number | null } | undefined : undefined;
    const escritosHoy = sucursal ? Number((await trx.raw(
      `SELECT count(*)::int AS n FROM commercial.order_kepler_documents
        WHERE tenant_id = ? AND sucursal = ? AND link_source = 'suite'
          AND (linked_at AT TIME ZONE 'America/Mexico_City')::date = ?::date`, [tenantId, sucursal, hoy])).rows[0].n) : 0;
    // [MCP.40.3.1b] D10: el granel se cobra por lo que pesó, al precio por kg del pedido (D3).
    const capturado = leerPesos(pesosCrudos);
    const pesado = aplicarPesos(lineas.map((l) => ({
      id: t(l.id), sku: t(l.sku), descripcion: l.descripcion, cantidad: Number(l.cantidad), presentacion: l.presentacion,
      factor: l.factor == null ? null : Number(l.factor), importe: Number(l.importe),
    })), capturado.pesos);
    return {
      fila, bloqueo, ligado, sucursal,
      motivosPeso: [...capturado.motivos, ...pesado.motivos],
      // [MCP.64] La caja de la ruta es un dato de la sucursal (ley 5), no una constante del código.
      caja: sw?.caja == null ? null : Number(sw.caja),
      cliente: registro?.cliente ?? (clave || null),
      clientePropio: clave, otros, registro,
      vendedor: extra.vendedor && t(extra.ruta_sucursal) === sucursal ? t(extra.vendedor) : null,
      revisadoEn: extra.revisado ?? null,
      lineas: pesado.lineas,
      descuentoCanasta: Number(extra.canasta ?? 0),
      interruptor: sw ? { encendida: !!sw.encendida, tope: sw.tope_dia == null ? null : Number(sw.tope_dia), escritosHoy } : null,
      escritosHoy,
      hoy,
      // [TK.UI.1] Los tickets a mano se buscan desde el día en que se REVISÓ el pedido, no desde su captura: se revisa y se
      // cobra uno por uno, y lo tecleado antes son ventas pasadas del cliente (PD-2026-01220, prod 2026-12-15: dos tickets
      // del 23-nov y 1-dic frenaban el cobro de un pedido revisado hoy). Sin revisión, la compuerta ya frena.
      desde: t(extra.revisado_dia) || hoy,
    };
  }

  /**
   * `[TK.UI.1]` De los tickets a mano del cliente, cuáles ya están ligados a OTRO pedido vivo en la Suite: ésos son el cobro de
   * otro pedido y no frenan éste.
   */
  private async ligadosAOtros(orderId: string, tickets: readonly TicketAMano[]): Promise<string[]> {
    if (!tickets.length) return [];
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => (await trx.raw(
      `SELECT DISTINCT d.folio_digital FROM commercial.order_kepler_documents d
         JOIN commercial.orders o ON o.id = d.order_id AND o.tenant_id = d.tenant_id
        WHERE d.tenant_id = ? AND d.folio_digital = ANY(?::text[]) AND d.unlinked_at IS NULL
          AND o.status <> 'cancelled' AND d.order_id <> ?`,
      [tenantId, tickets.map((x) => x.folioDigital), orderId])).rows.map((f: { folio_digital: string }) => f.folio_digital));
  }

  /** La compuerta: lo de la Suite + lo que se pregunta a Kepler (la caja, la marca y los tickets a mano del cliente). */
  private async evaluar(r: Reunido): Promise<{
    motivos: string[]; apertura: { number: number; opened_on: string } | null; marcaEnKepler: string | null; ajenos: string[];
  }> {
    const motivos: string[] = [];
    // Del bloqueo de la Mesa sólo cuenta el del cliente de otra sucursal (el «sin clave» lo dice la compuerta). El de la
    // sucursal sin documentos en el ODS es de LIGAR un documento leído de la réplica; aquí la Suite escribe directo en Kepler.
    if (r.bloqueo === 'cliente_de_otra_sucursal') motivos.push(BLOQUEO[r.bloqueo]);
    // [MCP.40.2.2] Se nombra cuál: «1 renglón sin clave» no le dice a la cajera qué buscar (prod, 2026-12-15).
    const sinSku = r.lineas.filter((l) => !l.sku);
    if (sinSku.length) {
      const nombres = sinSku.map((l) => `«${l.descripcion?.trim() || 'sin nombre'}»`).join(', ');
      motivos.push(`${sinSku.length} renglón(es) sin clave de producto en Kepler: ${nombres}. Cobra este pedido a mano en Kepler y lígalo en Pedidos › Preventa, o pide que le den clave en el catálogo`);
    }
    if (!r.lineas.length) motivos.push('El pedido no tiene renglones con cantidad');
    motivos.push(...r.motivosPeso);
    if (r.registro?.motivo) motivos.push(r.registro.motivo);
    // [MCP.70] D-70.3: lo que Kepler rechazaría después de confirmar y se sabe desde aquí. El granel sin peso lo dice la compuerta.
    for (const l of r.lineas) {
      if (!l.sku || (esGranel(l) && !l.pesoConfirmado)) continue;
      const m = motivoDelRenglonSinKepler(l.sku, l.cantidad, l.importe);
      if (m) motivos.push(`«${l.descripcion?.trim() || l.sku}» ${m}. Corrige el precio del pedido o cóbralo en Kepler y lígalo en Pedidos › Preventa`);
    }
    const kepler = r.caja == null ? null : await this.kepler.estadoParaCobrar(
      r.sucursal, r.caja, t(r.fila['code']), r.cliente ? {
        cliente: r.cliente, desde: r.desde,
        ...(r.registro?.otrasClaves.length ? { otrosRegistros: { claves: r.registro.otrasClaves, total: totalDe(r) } } : {}),
      } : undefined,
    );
    // [TK.UI.1] Lo tecleado a mano que ya es el cobro de otro pedido no frena éste.
    const ajenos = await this.ligadosAOtros(t(r.fila['id']), kepler?.ticketsAMano ?? []);
    const ticketsAMano = kepler?.ticketsAMano?.filter((x) => !ajenos.includes(x.folioDigital));
    const estado: EstadoParaCobrar = {
      pedido: { folio: t(r.fila['code']), estado: t(r.fila['status']), sucursal: r.sucursal, revisadoEn: r.revisadoEn },
      ligado: r.ligado,
      marcaEnKepler: kepler?.marcaEnKepler ?? null,
      ...(ticketsAMano ? { ticketsAMano } : {}),
      clienteKepler: r.cliente,
      vendedorKepler: r.vendedor,
      motivoCuenta: kepler?.motivoCuenta ?? null,
      caja: {
        numero: r.caja,
        apertura: kepler?.caja?.apertura ?? null,
        abierta: !!kepler?.caja,
        abiertaEl: kepler?.caja?.abiertaEl ?? null,
        sinRespuesta: r.caja != null && !kepler,
      },
      hoy: r.hoy,
      // D10: el kg suelto se pesa y se captura en «Cobrar en Kepler»; sin su peso se dice aquí y el armador lo frena.
      granelSinPeso: r.lineas.filter((l) => esGranel(l) && !l.pesoConfirmado).map((l) => l.sku),
      interruptor: r.interruptor,
      configuracion: r.sucursal ? this.kepler.configuracion(r.sucursal) : { encendida: false, motivos: ['El pedido no tiene sucursal de Kepler'] },
    };
    motivos.push(...motivosParaCobrar(estado));
    return {
      motivos,
      apertura: kepler?.caja ? { number: kepler.caja.apertura, opened_on: kepler.caja.abiertaEl } : null,
      marcaEnKepler: kepler?.marcaEnKepler ?? null,
      ajenos,
    };
  }

  /**
   * `[MCP.68]` Los productos que harían rechazar el ticket por su costo, dichos ANTES de confirmar y con su nombre. Es ayuda, no
   * el candado: si no se puede leer, no frena y queda en el registro; `escribir` lo revisa siempre antes de guardar nada.
   */
  private async motivosDeCosto(r: Reunido): Promise<string[]> {
    const skus = r.lineas.map((l) => l.sku).filter(Boolean);
    if (!skus.length) return [];
    try {
      const nombres = new Map(r.lineas.map((l) => [l.sku, l.descripcion?.trim() ?? '']));
      return (await this.kepler.productosSinCosto(r.sucursal, skus)).map((x) =>
        `${nombres.get(x.sku) ? `«${nombres.get(x.sku)}» ` : ''}${x.motivo}. Cobra este pedido en Kepler y lígalo en Pedidos › Preventa`);
    } catch (err) {
      this.logger.warn(`[MCP.68] ${t(r.fila['code'])}: no se pudo adelantar el costo de los productos: ${(err as Error).message}`);
      return [];
    }
  }

  async vistaPrevia(orderId: string, query: Record<string, unknown> | undefined): Promise<PresaleKeplerTicketPreview> {
    // [MCP.40.3.1b] La vista previa lleva los pesos en `?weights=<renglón>:<kg>,…` y devuelve el importe ya recalculado.
    const r = await this.tk.run((trx) => this.reunir(trx, orderId, query, query?.['weights']));
    const e = await this.evaluar(r);
    // Sólo si lo demás deja cobrar: una sucursal apagada o un pedido ya cobrado no necesitan esta lectura.
    if (!e.motivos.length) e.motivos.push(...await this.motivosDeCosto(r));
    const registros = await this.registrosParaElegir(r);
    const lines: PresaleKeplerTicketLine[] = r.lineas.map((l) => ({
      line_id: l.id, sku: l.sku, description: l.descripcion, quantity: l.cantidad, unit: l.presentacion, unit_factor: l.factor,
      amount_with_taxes: l.importe, needs_weight: esGranel(l), ordered_quantity: l.cantidadPedida ?? null,
    }));
    return {
      order_id: orderId,
      order_code: t(r.fila['code']),
      can_write: e.motivos.length === 0,
      reasons: e.motivos,
      branch: r.sucursal || null,
      register: r.caja,
      opening: e.apertura,
      linked_document: r.ligado,
      // [MCP.70] D-70.2: el motivo dice «se liga»; esto le da el botón para hacerlo.
      ticket_to_link: !r.ligado && e.marcaEnKepler ? e.marcaEnKepler : null,
      lines,
      total_with_taxes: totalDe(r),
      ...(registros.length ? { customer_records: registros } : {}),
    };
  }

  /** `[MCP.89]` Los registros del cliente con lo que los distingue. Vacío = uno solo. */
  private async registrosParaElegir(r: Reunido): Promise<NonNullable<PresaleKeplerTicketPreview['customer_records']>> {
    const { otros = [], clientePropio = r.cliente ?? '' } = r;
    if (!otros.some((o) => o.activo)) return [];
    const claves = [clientePropio, ...otros.map((o) => o.clave)];
    const detalle = await this.tk.run((trx) => detalleDeRegistros(trx, this.tenantCtx.requireTenantId(), r.sucursal, claves,
      (m) => this.logger.warn(`[MCP.89] ${t(r.fila['code'])}: no se pudo leer el detalle de sus registros: ${m}`)));
    return opcionesDeRegistro(clientePropio, t(r.fila['customer_name']), otros[0]?.telefono_pedido ?? null, otros, detalle);
  }

  async cobrar(orderId: string, query: Record<string, unknown> | undefined, body?: PresaleKeplerTicketRequest): Promise<PresaleKeplerTicketResponse> {
    const userId = this.tenantCtx.get()?.userId || null;
    if (!userId) throw new UnauthorizedException('Sin usuario en la sesión: cobrar en Kepler necesita autor.');
    const r = await this.tk.run((trx) => this.reunir(trx, orderId, query, body?.weights, body?.customer_code));
    const e = await this.evaluar(r);

    // Kepler ya tiene el ticket de este pedido y la Suite no lo ligó: se liga, no se escribe otro (D8).
    if (e.marcaEnKepler && !r.ligado) {
      await this.ligarLoDeKepler(orderId, query, e.marcaEnKepler, userId, t(r.fila['code']));
      return { status: 'ya_estaba', order_id: orderId, folio_digital: e.marcaEnKepler };
    }
    if (e.motivos.length) return { status: 'rechazado', order_id: orderId, reasons: e.motivos };
    // [MCP.89] Con dos registros nadie elige por la cajera: ni la Suite ni una pantalla vieja que no lo pregunta.
    if (r.registro?.falta) return { status: 'rechazado', order_id: orderId, reasons: ['Este cliente tiene más de un registro en Kepler: elige a cuál se le carga. Si no ves la pregunta, recarga la página'] };
    // [MCP.74] D-74.3: la pantalla no deja cobrar sin elegir el medio. Aquí, uno que no es de los cuatro se rechaza; sin
    // ninguno se cobra en efectivo, como antes de MCP.74, porque exigirlo cambiaría 15 llamadas de pruebas que ya existían
    // (ley 16): esa decisión es de Edgar (D-74.5). Ligar (arriba) no lo pide.
    const medio = body?.payment_method === undefined ? 'cash' : medioDelCobro(body.payment_method);
    if (!medio) return { status: 'rechazado', order_id: orderId, reasons: ['Ese medio de pago no se puede cobrar en Kepler. Elige otro.'] };

    const w = await this.kepler.escribir({
      sucursal: r.sucursal, caja: r.caja as number, marca: t(r.fila['code']), vendedor: r.vendedor as string, cliente: r.cliente as string,
      lineas: r.lineas.map((l) => ({
        sku: l.sku, cantidad: l.cantidad, presentacion: l.presentacion, factor: l.factor, importe: l.importe, pesoConfirmado: l.pesoConfirmado,
      })),
      descuentoCanasta: r.descuentoCanasta,
      // La compuerta contó las ligas de hoy; el escritor vuelve a contar en Kepler bajo el candado de la apertura, que es lo
      // único que frena a dos clics de pedidos distintos en el mismo segundo (la transacción de `reunir` ya terminó).
      tope: r.interruptor?.tope ?? null,
      // [TK.UI.1] Y otra vez, bajo el candado de la apertura, lo tecleado a mano mientras tanto.
      aMano: { desde: r.desde, ignorar: e.ajenos, ...(r.registro?.otrasClaves.length ? { otrosRegistros: r.registro.otrasClaves } : {}) },
      // [MCP.74] Sólo si la pantalla lo mandó; sin él el armador cobra en efectivo, como antes.
      ...(body?.payment_method !== undefined ? { medio } : {}),
    });
    if (w.estado === 'apagado') return { status: 'apagado', order_id: orderId, reasons: [w.motivo] };
    if (w.estado === 'rechazado') return { status: 'rechazado', order_id: orderId, reasons: w.motivos };
    if (w.estado === 'ya_estaba') {
      await this.ligarLoDeKepler(orderId, query, w.folioDigital, userId, t(r.fila['code']));
      return { status: 'ya_estaba', order_id: orderId, folio_digital: w.folioDigital };
    }
    // [MCP.77] D3: sólo lo que la Suite escribió sabe con qué medio se cobró (sin medio en la petición, Kepler lo cobró en efectivo).
    await this.ligarLoDeKepler(orderId, query, w.kepler.folioDigital, userId, t(r.fila['code']), medio);
    const pesados = r.lineas.filter((l) => l.cantidadPedida != null).map((l) => `${l.sku} ${l.cantidadPedida}→${l.cantidad} kg`);
    this.logger.log(`[MCP.40] ${t(r.fila['code'])}: ${w.kepler.folioDigital} + UD1201-${w.kepler.factura} escritos y ligados por ${userId} · pago: ${medio}${r.otros?.length ? ` · registro elegido ${r.cliente} (el pedido trae ${r.clientePropio})` : ''}${pesados.length ? ` · granel pesado: ${pesados.join(', ')}` : ''}`);
    return {
      status: 'escrito', order_id: orderId, folio_digital: w.kepler.folioDigital, invoice: `UD1201-${w.kepler.factura}`,
      total_with_taxes: w.kepler.total,
      ...(w.kepler.iva != null && w.kepler.ieps != null ? { vat_total: w.kepler.iva, excise_total: w.kepler.ieps } : {}),
      journal_entry: w.kepler.poliza, journal_table: w.kepler.tablaPoliza,
    };
  }

  /**
   * La liga DESPUÉS de que Kepler ya tiene el ticket. Si falla (otra liga entró en ese segundo, la base de la Suite no
   * contestó), el ticket existe igual en Kepler: se dice con su folio —en el registro y en la respuesta— para que nadie lo
   * dé por no cobrado. Un nuevo intento no escribe otro: encuentra la marca y vuelve a intentar sólo la liga.
   */
  private async ligarLoDeKepler(
    orderId: string, query: Record<string, unknown> | undefined, folio: string, userId: string, marca: string, medio: string | null = null,
  ): Promise<void> {
    let estado: string;
    try {
      estado = await this.ligar(orderId, query, folio, userId, medio);
    } catch (err) {
      const motivo = (err as Error).message;
      this.logger.error(`[MCP.40] ${marca}: Kepler YA tiene el ticket ${folio}, pero la Suite no lo pudo ligar: ${motivo}`);
      throw new ConflictException(`Kepler ya tiene el ticket ${folio} de este pedido, pero la Suite no lo pudo ligar: ${motivo}. No se escribió otro; avisa a Sistemas para revisar la liga.`);
    }
    // [MCP.72.1] El candado mira la liga, y mientras se escribe en Kepler todavía no hay. La liga se queda: es la verdad.
    if (estado === 'cancelled') {
      this.logger.error(`[MCP.72.1] ${marca}: se canceló mientras se cobraba; el ticket ${folio} quedó ligado a un pedido cancelado`);
      throw new ConflictException(`El pedido ${marca} se canceló mientras se cobraba y Kepler ya tiene el ticket ${folio}. No entregues la mercancía y avisa a la encargada: ese ticket va por devolución.`);
    }
  }

  private async ligar(orderId: string, query: Record<string, unknown> | undefined, folio: string, userId: string, medio: string | null): Promise<string> {
    return this.tk.run(async (trx) => {
      const { fila } = await this.mesa.pedidoParaCobrar(trx, orderId, query);
      await this.mesa.ligarDesdeSuite(trx, fila, folio, userId, medio);
      return t(fila['status']);
    });
  }
}
