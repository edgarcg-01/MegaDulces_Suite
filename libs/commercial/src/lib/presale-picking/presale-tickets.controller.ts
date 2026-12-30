import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAuthGuard, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { PresaleTicketReprint, PresaleTicketsResponse } from '@megadulces/contracts';
import type { TicketDetalle } from '../commercial-tickets/commercial-tickets.service';
import { PresaleTicketsService } from './presale-tickets.service';

/**
 * `[MCP.94]` Reimprimir tickets de la ruta vecinal, para la caja. Sólo lectura.
 *
 * Cuelga de `PREVENTA_GUIAS_GESTIONAR`, la clave que la caja ya tiene para Revisión y Guías, y no de
 * `COMMERCIAL_TICKETS_VER`: aquélla abre TODA la venta (mostrador, telemarketing y crédito), y aquí sólo salen los
 * tickets ligados a un pedido de preventa de su sucursal.
 */
@ApiTags('warehouse-presale-tickets')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('warehouse/presale-tickets')
export class PresaleTicketsController {
  constructor(private readonly service: PresaleTicketsService) {}

  @Get()
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiQuery({ name: 'date', required: false, description: 'AAAA-MM-DD: los cobrados ese día. Sin fecha, hoy (México).' })
  @ApiQuery({ name: 'q', required: false, description: 'Folio del ticket, PD- o cliente, en cualquier día. Con `q` no se usa `date`.' })
  @ApiOperation({ summary: '[MCP.94] Tickets de Kepler ligados a pedidos de preventa de mi sucursal: los de un día, o buscados' })
  list(@Query() query: Record<string, unknown>): Promise<PresaleTicketsResponse> {
    return this.service.list(query);
  }

  @Get(':ticket')
  @RequirePermissions(Permission.PREVENTA_GUIAS_GESTIONAR)
  @ApiOperation({ summary: '[MCP.94] El ticket completo, para reimprimirlo. 404 si no es de un pedido de preventa de mi sucursal' })
  one(@Param('ticket') ticket: string, @Query() query: Record<string, unknown>): Promise<PresaleTicketReprint<TicketDetalle>> {
    return this.service.one(ticket, query);
  }
}
