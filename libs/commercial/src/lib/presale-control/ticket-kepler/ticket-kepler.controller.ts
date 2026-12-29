import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAuthGuard, RequirePermissions, RolesGuard, SinGodMode } from '@megadulces/platform-core';
import type { PresaleKeplerTicketPreview, PresaleKeplerTicketRequest, PresaleKeplerTicketResponse } from '@megadulces/contracts';

import { TicketKeplerService } from './ticket-kepler.service';

/**
 * `[MCP.40.2.2]` Cobrar la preventa en Kepler (anexo TK, ADR-132). Clase aparte del controlador de la Mesa: su constructor no
 * cambia (la familia del incidente de arranque de #414). La llave es de ACCIÓN y propia (D15): nace sin repartir.
 *
 * ⭐ **Sin god-mode** (`@SinGodMode`, como el ajuste de inventario a Kepler, `[ICR.M27]`): escribir en el ERP sólo lo hace
 * quien tiene la clave. Sin esto, cualquier admin/superadmin podría cobrar en cuanto se encendiera la 01, y «nace sin
 * repartir» no sería verdad. `superoot`, la llave de emergencia, conserva el atajo.
 */
@ApiTags('warehouse-presale')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@SinGodMode()
@Controller('warehouse/presale')
export class PresaleKeplerTicketController {
  constructor(private readonly svc: TicketKeplerService) {}

  @Get(':id/kepler-ticket')
  @RequirePermissions(Permission.PREVENTA_COBRAR_EN_KEPLER)
  @ApiOperation({
    summary:
      '[MCP.40] Vista previa de «Cobrar en Kepler»: si la compuerta deja escribir el ticket del pedido revisado, todos los motivos si no, la apertura de la caja y los renglones con su importe con impuestos. No escribe nada.',
  })
  preview(@Param('id') id: string, @Query() query: Record<string, unknown>): Promise<PresaleKeplerTicketPreview> {
    return this.svc.vistaPrevia(id, query);
  }

  @Post(':id/kepler-ticket')
  @RequirePermissions(Permission.PREVENTA_COBRAR_EN_KEPLER)
  @ApiOperation({
    summary:
      '[MCP.40] Escribe en Kepler el ticket de caja del pedido de preventa revisado y su factura no fiscal, en una transacción, y lo liga al pedido. Idempotente por la marca del pedido. Sin la compuerta (caja abierta hoy, revisión, interruptor, tope…) no escribe y devuelve los motivos.',
  })
  cobrar(
    @Param('id') id: string, @Query() query: Record<string, unknown>, @Body() body: Record<string, unknown>,
  ): Promise<PresaleKeplerTicketResponse> {
    // [MCP.40.3.1b] El cuerpo trae el peso real del granel (`weights`); sin granel va vacío.
    return this.svc.cobrar(id, query, {
      weights: body?.['weights'] as PresaleKeplerTicketRequest['weights'],
      // [MCP.74] Se pasa tal cual: el servicio lo lee y rechaza lo que no es uno de los cuatro medios.
      payment_method: body?.['payment_method'] as PresaleKeplerTicketRequest['payment_method'],
      // [MCP.89] El servicio comprueba que sea un registro de este cliente.
      customer_code: body?.['customer_code'] as PresaleKeplerTicketRequest['customer_code'],
    });
  }
}
