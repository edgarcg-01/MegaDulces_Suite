import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequireAuthGuard, RequirePermissions, RolesGuard, SinGodMode } from '@megadulces/platform-core';
import type {
  PresaleReturnCloseRequest, PresaleReturnCode, PresaleReturnCreateRequest, PresaleReturnOk, PresaleReturnsResponse, PresaleReturnTicket,
} from '@megadulces/contracts';

import { DevolucionesService } from './devoluciones.service';

/** Lo que `RolesGuard` deja en la petición: permisos FRESCOS, no los del token. */
type ReqUsuario = { user?: { permissions?: Record<string, boolean> } };

/**
 * `[MCP.72]` Devoluciones de preventa (anexo DV). Sin god-mode: autorizar que salga dinero es de la encargada y la auxiliar, y nadie
 * lo tiene por ser administrador. Prefijo propio: `warehouse/presale` ya tiene `@Get(':id')`.
 */
@ApiTags('warehouse-presale')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@SinGodMode()
@Controller('warehouse/presale-returns')
export class PresaleReturnsController {
  constructor(private readonly svc: DevolucionesService) {}

  @Get()
  @RequireAnyPermission(Permission.PREVENTA_DEVOLUCION_REGISTRAR, Permission.PREVENTA_DEVOLUCION_AUTORIZAR)
  @ApiOperation({ summary: '[MCP.72] Devoluciones abiertas de su sucursal, la más vieja primero, y las terminadas de los últimos 15 días.' })
  lista(@Query() query: Record<string, unknown>): Promise<PresaleReturnsResponse> {
    return this.svc.lista(query);
  }

  @Get('ticket')
  @RequirePermissions(Permission.PREVENTA_DEVOLUCION_REGISTRAR)
  @ApiOperation({ summary: '[MCP.72] Busca el ticket por su folio o por el del pedido: lo que todavía se puede devolver y, si no se puede, por qué.' })
  ticket(@Query() query: Record<string, unknown>): Promise<PresaleReturnTicket> {
    return this.svc.ticket(String(query?.['folio'] ?? ''), query);
  }

  @Post()
  @RequirePermissions(Permission.PREVENTA_DEVOLUCION_REGISTRAR)
  @ApiOperation({ summary: '[MCP.72] Registra la devolución. Idempotente por `request_id`.' })
  registrar(@Body() body: PresaleReturnCreateRequest): Promise<PresaleReturnOk> {
    return this.svc.registrar(body);
  }

  @Post('unlink/:orderId/code')
  @HttpCode(200)
  @RequirePermissions(Permission.PREVENTA_DEVOLUCION_AUTORIZAR)
  @ApiOperation({ summary: '[MCP.72] Código para quitarle a un pedido el ticket que cobró la Suite.' })
  codigoParaDesligar(@Param('orderId') orderId: string): Promise<PresaleReturnCode> {
    return this.svc.generarParaDesligar(orderId);
  }

  @Post(':id/code')
  @HttpCode(200)
  @RequirePermissions(Permission.PREVENTA_DEVOLUCION_AUTORIZAR)
  @ApiOperation({ summary: '[MCP.72] Genera el código de un solo uso que autoriza ESTA devolución: 2 minutos. Anula el anterior.' })
  generar(@Param('id') id: string): Promise<PresaleReturnCode> {
    return this.svc.generar(id);
  }

  @Post(':id/authorize')
  @HttpCode(200)
  @RequirePermissions(Permission.PREVENTA_DEVOLUCION_REGISTRAR)
  @ApiOperation({ summary: '[MCP.72] Teclea el código: queda autorizada a nombre de quien lo generó.' })
  autorizar(@Param('id') id: string, @Body() body: { code?: string }): Promise<PresaleReturnOk> {
    return this.svc.autorizar(id, String(body?.code ?? ''));
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions(Permission.PREVENTA_DEVOLUCION_AUTORIZAR)
  @ApiOperation({ summary: '[MCP.72] Rechaza la devolución, con motivo.' })
  rechazar(@Param('id') id: string, @Body() body: { reason?: string }): Promise<PresaleReturnOk> {
    return this.svc.rechazar(id, String(body?.reason ?? ''));
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequireAnyPermission(Permission.PREVENTA_DEVOLUCION_REGISTRAR, Permission.PREVENTA_DEVOLUCION_AUTORIZAR)
  @ApiOperation({ summary: '[MCP.72] Cancela una devolución que todavía no tiene su nota, con motivo.' })
  cancelar(@Param('id') id: string, @Body() body: { reason?: string }): Promise<PresaleReturnOk> {
    return this.svc.cancelar(id, String(body?.reason ?? ''));
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequireAnyPermission(Permission.PREVENTA_DEVOLUCION_REGISTRAR, Permission.PREVENTA_DEVOLUCION_AUTORIZAR)
  @ApiOperation({ summary: '[MCP.72] Cierra con la nota hecha en Kepler y cómo se regresó el dinero. Con una nota de otro día pide la llave de autorizar.' })
  cerrar(@Param('id') id: string, @Body() body: PresaleReturnCloseRequest, @Req() req: ReqUsuario): Promise<PresaleReturnOk> {
    return this.svc.cerrar(id, body, req.user?.permissions?.[Permission.PREVENTA_DEVOLUCION_AUTORIZAR] === true);
  }
}
