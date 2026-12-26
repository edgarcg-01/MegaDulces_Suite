import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAuthGuard, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  PresaleReviewDetail,
  PresaleReviewFinishRequest,
  PresaleReviewFinishResponse,
  PresaleReviewInboxResponse,
  PresaleReviewSearchResponse,
  PresaleReviewTicketLookup,
  PresaleSubstituteResponse,
  PresaleOtherUnitsResponse,
  PresaleReviewAddCandidatesResponse,
  PresaleStagingPlacesResponse,
} from '@megadulces/contracts';
import { PresaleReviewService } from './presale-review.service';

/**
 * `[MCP.10]` Revisión en caja de los pedidos de preventa surtidos. Cuelga de
 * `PREVENTA_GUIAS_GESTIONAR`: es el permiso de la caja sobre la preventa (las guías de carga) y ya
 * está repartido a `cajero` y `encargado_tienda` en prod (medido 2026-10-29), así que la revisión no
 * nace con un permiso declarado y sin repartir (regla 20). El alcance por sucursal lo pone `ScopeService`.
 */
@ApiTags('warehouse-presale-review')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('warehouse/presale-review')
export class PresaleReviewController {
  constructor(private readonly service: PresaleReviewService) {}

  @Get()
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: 'Pedidos de preventa surtidos de mi sucursal: por revisar y lo revisado hoy' })
  inbox(@Query() query: Record<string, unknown>): Promise<PresaleReviewInboxResponse> {
    return this.service.inbox(query);
  }

  /** `[MCP.54]` Las posiciones de espera con nivel (N1 piso, N2–N3 repisa) y cuántos pedidos esperan en cada una. Va antes de `:id`. */
  @Get('places')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: '[MCP.54] Posiciones de espera de mi sucursal por nivel, con los pedidos revisados que esperan' })
  places(@Query() query: Record<string, unknown>): Promise<PresaleStagingPlacesResponse> {
    return this.service.places(query);
  }

  /** `[MCP.54]` Dar de alta posiciones de un nivel: lo hace quien administra las ubicaciones (D-54.5), no la caja. */
  @Post('places')
  @RequirePermissions(Permission.ALMACEN_UBICACIONES_GESTIONAR)
  @ApiOperation({ summary: '[MCP.54] Dar de alta posiciones de espera de un nivel (E01–E99, los siguientes libres)' })
  addPlaces(@Body() body: { nivel?: unknown; cuantas?: unknown }, @Query() query: Record<string, unknown>): Promise<PresaleStagingPlacesResponse> {
    return this.service.addPlaces(body, query);
  }

  /** `[MCP.10.3]` Va ANTES de `:id`: si no, `search` se tomaría como un id de pedido. */
  @Get('search')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: '¿En qué pedido por revisar de mi sucursal está este producto? Por código, SKU o nombre' })
  search(@Query() query: Record<string, unknown>): Promise<PresaleReviewSearchResponse> {
    return this.service.search(query);
  }

  /** `[MCP.57]` El QR del pedido → su ticket, para reimprimirlo. */
  @Get('ticket/:code')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: '[MCP.57] El ticket de Kepler ligado a un pedido de preventa de mi sucursal, por su folio PD-, de cualquier día. Sólo lee.' })
  ticketOf(@Param('code') code: string, @Query() query: Record<string, unknown>): Promise<PresaleReviewTicketLookup> {
    return this.service.ticketOf(code, query);
  }

  @Get(':id')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: 'Un pedido surtido para revisar: lo pedido, lo surtido y la existencia de Kepler' })
  detail(@Param('id') id: string, @Query() query: Record<string, unknown>): Promise<PresaleReviewDetail> {
    return this.service.detail(id, query);
  }

  @Get(':id/lines/:lineId/substitutes')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: '[MCP.46] Qué poner en lugar de un faltante desde la caja: el mismo buscador del surtidor (nombre, SKU o código)' })
  substitutes(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Query('q') q: string,
    @Query() query: Record<string, unknown>,
  ): Promise<PresaleSubstituteResponse> {
    return this.service.substitutes(id, lineId, q, query);
  }

  @Get(':id/add-candidates')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: '[MCP.77] Qué se puede agregar al pedido desde la caja, aunque no falte nada: por nombre, SKU o código. Sólo lee.' })
  addCandidates(
    @Param('id') id: string,
    @Query('q') q: string,
    @Query() query: Record<string, unknown>,
  ): Promise<PresaleReviewAddCandidatesResponse> {
    return this.service.addCandidates(id, q, query);
  }

  @Get(':id/lines/:lineId/other-units')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: '[MCP.50] Las presentaciones más chicas del mismo producto, para contar en otra unidad lo que no llegó completo' })
  otherUnits(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Query() query: Record<string, unknown>,
  ): Promise<PresaleOtherUnitsResponse> {
    return this.service.otherUnits(id, lineId, query);
  }

  @Post(':id/finish')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: 'Cerrar la revisión: el pedido queda con lo que se va a cobrar' })
  finish(
    @Param('id') id: string,
    @Body() body: PresaleReviewFinishRequest,
    @Query() query: Record<string, unknown>,
  ): Promise<PresaleReviewFinishResponse> {
    return this.service.finish(id, body, query);
  }
}
