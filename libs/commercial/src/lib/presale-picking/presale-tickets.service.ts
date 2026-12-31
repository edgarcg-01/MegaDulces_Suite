import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantKnexService, applySmartSearch } from '@megadulces/platform-core';
import { folioDeLectura, folioDeTicketKepler, type PresaleTicketReprint, type PresaleTicketRow, type PresaleTicketsResponse } from '@megadulces/contracts';
import { relojMx } from '../warehouse-orders/warehouse-orders.engine';
import { CommercialTicketsService, type TicketDetalle } from '../commercial-tickets/commercial-tickets.service';
import { DiaInvalido, diaDeConsulta } from './bandeja-dia';
import { BUSQUEDA_MODO, textoDeBusqueda } from './buscar-pedidos';

const RUTA = 'warehouse/presale-tickets';
/** Los tickets de un día en una sucursal caben de sobra; si no, la respuesta lo dice (`truncated`). */
const TOPE_DIA = 500;
/** Lo que devuelve la búsqueda en cualquier día. */
const TOPE_BUSQUEDA = 30;
const DIA_MX = `(d.linked_at AT TIME ZONE 'America/Mexico_City')::date`;
/** La Suite escribió el ticket en Kepler: la hora de la liga es la del cobro. En las demás ligas es la de cuando se ligó. */
const COBRADO_AQUI = `(d.link_source = 'suite' AND d.payment_method IS NOT NULL)`;

interface Liga {
  folio_digital: string;
  sucursal: string;
  cobrado_aqui: boolean;
  linked_at: Date | string;
  dia_liga: string;
  payment_method: PresaleTicketRow['payment_method'];
  code: string;
  customer_name: string | null;
}
interface Cabecera { fecha: string; total: string | null }

/**
 * `[MCP.94]` Reimprimir el ticket de un pedido de preventa, para la caja de la ruta vecinal. Sólo lee.
 *
 * El universo son las LIGAS vivas pedido–ticket (`order_kepler_documents`) de la sucursal de quien pregunta: por
 * construcción no entra una venta de mostrador ni la de otra sucursal. El total y la fecha se leen de Kepler
 * (`analytics.erp_sale_tickets`), y el papel lo arma el mismo `detalle` de Comercial › Tickets de venta.
 */
@Injectable()
export class PresaleTicketsService {
  private readonly logger = new Logger(PresaleTicketsService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly scope: ScopeService,
    private readonly tickets: CommercialTicketsService,
  ) {}

  /** Con `q`, en cualquier día; sin `q`, los cobrados el día pedido (hoy si no se pide ninguno). */
  async list(query: Record<string, unknown> = {}): Promise<PresaleTicketsResponse> {
    const hoy = relojMx(new Date()).fecha;
    const buscado = typeof query['q'] === 'string' && query['q'].trim() ? textoDeBusqueda(query['q']) : null;
    let dia: string;
    try { dia = diaDeConsulta(query['date']) ?? hoy; } catch (e) {
      if (e instanceof DiaInvalido) throw new BadRequestException(e.message);
      throw e;
    }
    const base = { today: hoy, date: buscado ? null : dia, q: buscado };
    const sucursales = await this.scope.readParam(query, 'warehouse', RUTA);
    if (sucursales !== null && !sucursales.length) return { ...base, scope: 'ninguno', truncated: false, incomplete: false, data: [] };
    return this.tk.run(async (trx) => {
      const tope = buscado ? TOPE_BUSQUEDA : TOPE_DIA;
      const ligas = buscado ? await this.buscar(trx, sucursales, buscado) : await this.delDia(trx, sucursales, dia);
      const cabeceras = await this.cabeceras(trx, ligas, buscado ? null : dia);
      const filas = ligas
        .map((l) => this.aRenglon(l, cabeceras?.get(l.folio_digital)))
        // Un ticket ligado a mano se cobró el día que dice Kepler, no el día en que alguien lo ligó.
        .filter((f) => !!buscado || f.date === dia)
        .sort(masReciente);
      return {
        ...base,
        scope: sucursales === null ? 'todos' : 'propios',
        truncated: filas.length > tope,
        incomplete: cabeceras === null,
        data: filas.slice(0, tope),
      };
    });
  }

  /** El ticket completo, para imprimirlo. Lo que no es de un pedido de preventa de su sucursal contesta 404, exista o no. */
  async one(ticket: string, query: Record<string, unknown> = {}): Promise<PresaleTicketReprint<TicketDetalle>> {
    const folio = folioDeTicketKepler(ticket);
    if (!folio) throw new BadRequestException('Eso no es el folio de un ticket.');
    const sucursales = await this.scope.readParam(query, 'warehouse', RUTA);
    if (sucursales !== null && !sucursales.length) throw new ForbiddenException('Tu usuario no tiene una sucursal asignada.');
    const liga = await this.tk.run(async (trx) => (await this.ligas(trx, sucursales).where('d.folio_digital', folio).first()) as Liga | undefined);
    if (!liga) throw new NotFoundException(`El ticket ${folio} no es de un pedido de preventa de tu sucursal.`);

    // Fuera del `run` de arriba: `detalle` abre su propia transacción.
    let doc: TicketDetalle;
    try {
      doc = await this.tickets.detalle(folio, [liga.sucursal]);
    } catch (e) {
      if (e instanceof NotFoundException) throw this.todaviaNo(folio);
      throw e;
    }
    if (!doc.lineas.length) throw this.todaviaNo(folio);
    // Sin todos sus productos el papel no explicaría el total: peor que no imprimirlo.
    if (!doc.cuadra) throw new ConflictException(`Al ticket ${folio} le faltan productos y su total no cuadra. Reimprímelo en Kepler.`);
    return { row: this.aRenglon(liga, { fecha: doc.fecha ?? '', total: String(doc.cascada.total) }), document: doc };
  }

  private todaviaNo(folio: string): ConflictException {
    return new ConflictException(`El ticket ${folio} todavía no llega de Kepler. Espera un minuto y vuelve a intentar.`);
  }

  /** La única puerta a los tickets: ligas vivas de pedidos de preventa, recortadas a las sucursales que alcanza. */
  private ligas(trx: Knex.Transaction, sucursales: string[] | null): Knex.QueryBuilder {
    const qb = trx('commercial.order_kepler_documents as d')
      .join('commercial.orders as o', function () { this.on('o.id', '=', 'd.order_id').andOn('o.tenant_id', '=', 'd.tenant_id'); })
      .leftJoin('commercial.customers as c', function () { this.on('c.id', '=', 'o.customer_id').andOn('c.tenant_id', '=', 'o.tenant_id'); })
      .whereNull('d.unlinked_at')
      .whereNull('o.deleted_at')
      .whereNotNull('o.requested_delivery_date')
      .select('d.folio_digital', 'd.sucursal', 'd.linked_at', 'd.payment_method', 'o.code', 'c.name as customer_name',
        trx.raw(`${COBRADO_AQUI} AS cobrado_aqui`), trx.raw(`to_char(${DIA_MX}, 'YYYY-MM-DD') AS dia_liga`));
    if (sucursales !== null) qb.whereIn('d.sucursal', sucursales);
    return qb;
  }

  /** Lo cobrado aquí ese día, y lo ligado a mano desde ese día (su día lo dice Kepler; nadie liga un ticket que no existe). */
  private async delDia(trx: Knex.Transaction, sucursales: string[] | null, dia: string): Promise<Liga[]> {
    return this.ligas(trx, sucursales).where((b) => {
      b.whereRaw(`${COBRADO_AQUI} AND ${DIA_MX} = ?::date`, [dia]).orWhereRaw(`NOT ${COBRADO_AQUI} AND ${DIA_MX} >= ?::date`, [dia]);
    });
  }

  private async buscar(trx: Knex.Transaction, sucursales: string[] | null, texto: string): Promise<Liga[]> {
    const qb = this.ligas(trx, sucursales);
    const pedido = folioDeLectura(texto);
    const ticket = folioDeTicketKepler(texto);
    if (pedido) qb.where('o.code', pedido);
    else if (ticket) qb.where('d.folio_digital', ticket);
    else applySmartSearch(qb, texto, { ...BUSQUEDA_MODO, numeric: [], columns: ['o.code', 'd.folio_digital', 'c.name'] });
    return qb.orderBy('d.linked_at', 'desc').limit(TOPE_BUSQUEDA + 1);
  }

  /**
   * Fecha y total de Kepler, por folio. En un SAVEPOINT: si no se puede leer, `null` y la lista lo declara (`incomplete`).
   * Filtra por día o por folio suelto, que son los caminos con índice de la vista; el folio completo se cruza aquí.
   */
  private async cabeceras(trx: Knex.Transaction, ligas: readonly Liga[], dia: string | null): Promise<Map<string, Cabecera> | null> {
    if (!ligas.length) return new Map();
    const pedidos = new Set(ligas.map((l) => l.folio_digital));
    try {
      const filas = await trx.transaction(async (sp) => {
        const qb = sp('analytics.erp_sale_tickets as t')
          .whereRaw('t.tenant_id = public.current_tenant_id()')
          .whereIn('t.sucursal', [...new Set(ligas.map((l) => l.sucursal))])
          .select('t.folio_digital', 't.total', sp.raw(`to_char(t.fecha, 'YYYY-MM-DD') AS fecha`));
        if (dia) qb.where('t.fecha', dia);
        else qb.whereIn('t.folio', [...new Set(ligas.map((l) => l.folio_digital.split('-')[1]))]);
        return qb;
      });
      return new Map((filas as Array<Cabecera & { folio_digital: string }>).filter((f) => pedidos.has(f.folio_digital)).map((f) => [f.folio_digital, f]));
    } catch (e) {
      this.logger.warn(`[MCP.94] no se pudieron leer los tickets de Kepler: ${(e as Error)?.message ?? e}`);
      return null;
    }
  }

  private aRenglon(l: Liga, k: Cabecera | undefined): PresaleTicketRow {
    return {
      ticket: l.folio_digital,
      order_code: l.code,
      customer_name: l.customer_name ?? null,
      branch: l.sucursal,
      date: l.cobrado_aqui ? l.dia_liga : k?.fecha || null,
      charged_at: l.cobrado_aqui ? new Date(l.linked_at).toISOString() : null,
      total_with_taxes: k?.total == null ? null : Number(k.total),
      payment_method: l.payment_method ?? null,
    };
  }
}

/** El más reciente arriba. Lo que no tiene hora va al final de su día. */
function masReciente(a: PresaleTicketRow, b: PresaleTicketRow): number {
  return (b.date ?? '').localeCompare(a.date ?? '')
    || (b.charged_at ?? '').localeCompare(a.charged_at ?? '')
    || b.ticket.localeCompare(a.ticket);
}
