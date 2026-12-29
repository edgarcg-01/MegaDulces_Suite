import { BadRequestException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  ESTADOS_TICKET, type DetalleTicket, type DetalleTurno, type FiltroEstadoTicket, type PanelBase, type PanelResumen, type PanelTickets,
  type PanelTurnos, type PanelVentas,
} from '@megadulces/contracts/pos/panel-caja';
import {
  CANONICAL_PARAM, composeFreshness, evalInput, Permission, RequirePermissions, RolesGuard, ScopeService,
  TenantContextService, TenantKnexService, todayMx,
} from '@megadulces/platform-core';
import type { Knex } from 'knex';
import { periodoDeExcepciones } from './pos-excepciones.controller';
import {
  detalleDeTicket, detalleDeTurno, resumenDelPanel, soloHaySimulacion, sucursalesConCaja, ticketsDelPanel, turnosDelPanel, ultimoRecibido, ventasDelPanel,
  type FiltroPanel, type FiltroTickets,
} from './pos-panel';

/** Lo que se pide: el periodo, las sucursales elegidas y todas las que alcanza quien pregunta. */
export interface Pedido { desde: string; hasta: string; sucs: string[] | null; alcance: string[] | null }
type Query_ = Record<string, unknown>;

/** Un entero de la URL dentro de su rango; vacío = sin filtro. */
export function enteroDe(v: unknown, nombre: string, max: number): number | undefined {
  if (v === undefined || v === '') return undefined;
  const n = typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : NaN;
  if (!(n <= max)) throw new BadRequestException(`«${nombre}» no es válido.`);
  return n;
}

/** Los filtros de la lista de tickets, validados: un valor raro es 400, no una lista que ignoró el filtro. */
export function filtroDeTickets(q: Query_): FiltroTickets {
  const texto = (k: string, max: number) => {
    const v = q[k];
    if (v === undefined || v === '') return undefined;
    if (typeof v !== 'string' || v.length > max) throw new BadRequestException(`«${k}» no es válido.`);
    return v;
  };
  const estado = texto('status', 20), forma = texto('method', 40);
  if (estado && !ESTADOS_TICKET.includes(estado as FiltroEstadoTicket)) throw new BadRequestException('«status» no es válido.');
  if (forma && !/^[a-z_]+$/.test(forma)) throw new BadRequestException('«method» no es válido.');
  return {
    q: texto('q', 80), producto: texto('product', 40), forma, estado: estado as FiltroEstadoTicket | undefined, hora: enteroDe(q['hour'], 'hour', 23), offset: enteroDe(q['offset'], 'offset', 1_000_000) ?? 0,
  };
}

@Injectable()
export class PosPanelService {
  constructor(private readonly tk: TenantKnexService, private readonly ctx: TenantContextService) {}

  private yo(): { tenantId: string; yo: string } {
    const yo = this.ctx.get()?.username?.trim().toUpperCase();
    // Sin saber quién pregunta no se puede tapar su propio turno: se niega, no se enseña.
    if (!yo) throw new ForbiddenException('La sesión no dice quién eres: vuelve a entrar.');
    return { tenantId: this.ctx.requireTenantId(), yo };
  }

  private async conBase<T>({ desde, hasta, sucs, alcance }: Pedido, leer: (trx: Knex.Transaction, f: FiltroPanel) => Promise<T>): Promise<T & PanelBase> {
    const q = this.yo();
    return this.tk.run(q.tenantId, async (trx) => {
      const f: FiltroPanel = { ...q, desde, hasta, sucs, practica: await soloHaySimulacion(trx, q.tenantId) };
      const datos = await leer(trx, f);
      return {
        ...datos, desde, hasta, practica: f.practica, sucursales: await sucursalesConCaja(trx, q.tenantId, alcance), generated_at: new Date().toISOString(),
        freshness: composeFreshness([evalInput('commercial.pos_events', 'Libro de las cajas de la Suite', await ultimoRecibido(trx, f), 24)]),
      };
    });
  }

  resumen(p: Pedido): Promise<PanelResumen> { return this.conBase(p, resumenDelPanel); }
  tickets(p: Pedido, x: FiltroTickets): Promise<PanelTickets> { return this.conBase(p, (trx, f) => ticketsDelPanel(trx, f, x)); }
  turnos(p: Pedido, x: { solo_diferencia?: boolean; offset?: number }): Promise<PanelTurnos> { return this.conBase(p, (trx, f) => turnosDelPanel(trx, f, x)); }
  ventas(p: Pedido): Promise<PanelVentas> { return this.conBase(p, ventasDelPanel); }

  async ticket(sucs: string[] | null, device: string, ticket: string): Promise<DetalleTicket> {
    const { tenantId } = this.yo();
    const r = await this.tk.run(tenantId, (trx) => detalleDeTicket(trx, { tenantId, sucs }, device, ticket));
    if (!r) throw new NotFoundException('Ese ticket no se ha cobrado o no es de tus sucursales.');
    return r;
  }

  async turno(sucs: string[] | null, device: string, seq: number): Promise<DetalleTurno> {
    const q = this.yo();
    const r = await this.tk.run(q.tenantId, (trx) => detalleDeTurno(trx, { ...q, sucs }, device, seq));
    if (!r) throw new NotFoundException('Ese turno no existe o no es de tus sucursales.');
    return r;
  }
}

/**
 * `[PDV.PV]` DM — «Punto de venta»: ventas, tickets, turnos y efectivo de las cajas de la Suite. Sólo del libro de la caja,
 * sin Kepler, y recortado al alcance de sucursales. Llave propia (`STORE_POS_PANEL_VER`): enseña cuánto debe haber en la
 * gaveta, así que la cajera no la tiene.
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/panel')
export class PosPanelController {
  constructor(private readonly service: PosPanelService, private readonly scope: ScopeService) {}

  private sucs(query: Query_): Promise<string[] | null> { return this.scope.readParam(query, 'warehouse', 'commercial/pos/panel'); }
  private async pedido(query: Query_): Promise<Pedido> {
    return { ...periodoDeExcepciones(query['from'], query['to'], todayMx()), sucs: await this.sucs(query), alcance: await this.sucs({}) };
  }

  @Get('summary')
  @RequirePermissions(Permission.STORE_POS_PANEL_VER)
  @ApiQuery({ name: CANONICAL_PARAM.warehouse, required: false, description: 'Sucursal o CSV. Se recorta a tu alcance.' })
  @ApiQuery({ name: 'from', required: false, description: 'Desde (AAAA-MM-DD, México). Sin él, hoy.' })
  @ApiQuery({ name: 'to', required: false, description: 'Hasta (AAAA-MM-DD, inclusive). Sin él, el mismo día.' })
  @ApiOperation({ summary: 'Vendido, turnos abiertos, cortes con diferencia y actos por revisar de las cajas de la Suite.' })
  async resumen(@Query() query: Query_): Promise<PanelResumen> {
    return this.service.resumen(await this.pedido(query));
  }

  @Get('tickets')
  @RequirePermissions(Permission.STORE_POS_PANEL_VER)
  @ApiQuery({ name: 'q', required: false, description: 'Folio, producto (código o nombre) o cajera.' })
  @ApiQuery({ name: 'product', required: false, description: 'Código exacto de un producto del ticket.' })
  @ApiQuery({ name: 'method', required: false, description: 'Forma de pago.' })
  @ApiQuery({ name: 'status', required: false, enum: ESTADOS_TICKET })
  @ApiQuery({ name: 'hour', required: false, description: 'Hora de México, 0 a 23.' })
  @ApiQuery({ name: 'offset', required: false })
  @ApiOperation({ summary: 'Tickets de las cajas de la Suite, el más nuevo primero, de 50 en 50 con su total.' })
  async tickets(@Query() query: Query_): Promise<PanelTickets> {
    return this.service.tickets(await this.pedido(query), filtroDeTickets(query));
  }

  @Get('tickets/:device/:ticket')
  @RequirePermissions(Permission.STORE_POS_PANEL_VER)
  @ApiOperation({ summary: 'Un ticket con sus productos, pagos y lo que le pasó.' })
  async ticket(@Param('device', ParseUUIDPipe) device: string, @Param('ticket') ticket: string): Promise<DetalleTicket> {
    return this.service.ticket(await this.sucs({}), device, ticket);
  }

  @Get('shifts')
  @RequirePermissions(Permission.STORE_POS_PANEL_VER)
  @ApiQuery({ name: 'only_diff', required: false, description: 'true: sólo los cortes que no cuadraron.' })
  @ApiQuery({ name: 'offset', required: false })
  @ApiOperation({ summary: 'Turnos que tocaron el periodo, con su efectivo: fondo + cobrado − devuelto − retirado contra lo contado.' })
  async turnos(@Query() query: Query_): Promise<PanelTurnos> {
    return this.service.turnos(await this.pedido(query),
      { solo_diferencia: query['only_diff'] === 'true', offset: enteroDe(query['offset'], 'offset', 1_000_000) ?? 0 });
  }

  @Get('shifts/:device/:seq')
  @RequirePermissions(Permission.STORE_POS_PANEL_VER)
  @ApiOperation({ summary: 'El turno en que cayó ese movimiento de la caja, con sus retiros y quién autorizó.' })
  async turno(@Param('device', ParseUUIDPipe) device: string, @Param('seq', ParseIntPipe) seq: number): Promise<DetalleTurno> {
    return this.service.turno(await this.sucs({}), device, seq);
  }

  @Get('sales')
  @RequirePermissions(Permission.STORE_POS_PANEL_VER)
  @ApiOperation({ summary: 'Lo vendido por hora, por producto y por forma de pago.' })
  async ventas(@Query() query: Query_): Promise<PanelVentas> {
    return this.service.ventas(await this.pedido(query));
  }
}
