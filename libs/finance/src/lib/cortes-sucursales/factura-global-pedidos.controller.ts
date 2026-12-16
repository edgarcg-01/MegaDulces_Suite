import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  BusquedaPedidoFacturaGlobalDto, DescartarPedidoFacturaGlobalBody, DescartarPedidoFacturaGlobalDto, PedidosFacturaGlobalDto,
  PedirFacturaGlobalBody, PedirFacturaGlobalDto,
} from '@megadulces/contracts';

import type { Quien } from './factura-global.bitacora';
import { FacturaGlobalPedidosService } from './factura-global.pedidos.service';

interface AuthedRequest { user?: { id?: string; sub?: string; username?: string; permissions?: Record<string, boolean> } }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function quien(req: AuthedRequest): Quien {
  const id = req.user?.id ?? req.user?.sub ?? null;
  return { id: id && UUID.test(id) ? id : null, nombre: req.user?.username || 'sin usuario' };
}

/**
 * ⛔ Sólo quien lleva la llave: Contabilidad (D4) y, a su nombre, `superoot` y `superuser` (2026-12-16; los reparte la migración
 * `20261215220801`). `RolesGuard` deja pasar al acceso total sin ella: aquí se exige la de la persona, que él acaba de leer de la base.
 */
function quienTimbra(req: AuthedRequest): Quien {
  if (req.user?.permissions?.[Permission.FINANCE_CORTES_TIMBRAR_GLOBAL] !== true) {
    throw new ForbiddenException('Tu cuenta no tiene permiso para timbrar la factura global. La timbra Contabilidad.');
  }
  return quien(req);
}

/**
 * `[CSU.GL.4]` — **Pedirle a Kepler la factura global de un día** (`finance/cortes-sucursales/factura-global/pedidos`).
 * Ver cómo va: `FINANCE_CORTES_VER`. Pedirla, buscarla y descartarla: `FINANCE_CORTES_TIMBRAR_GLOBAL`, que es sólo de
 * Contabilidad (D4) y ni el acceso total la salta, con alcance de escritura en la sucursal.
 *
 * ⛔ Pedirla sólo la guarda: la manda el worker, y sólo en una sucursal encendida. El cuerpo dice qué día y lo que la persona
 * vio, no qué tickets: los vuelve a sacar el servidor.
 */
@ApiTags('finance-cortes-sucursales')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/cortes-sucursales/factura-global/pedidos')
export class FacturaGlobalPedidosController {
  constructor(private readonly svc: FacturaGlobalPedidosService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_CORTES_VER)
  @ApiOperation({ summary: '[CSU.GL.4] En qué sucursales se puede pedir hoy la factura global desde la Suite, desde qué día de venta, y el último pedido de cada sucursal y día del periodo con su estado. Sólo lee. Filtros: from, to (AAAA-MM-DD).' })
  lista(@Query('from') from?: string, @Query('to') to?: string): Promise<PedidosFacturaGlobalDto> {
    return this.svc.lista({ from, to });
  }

  @Post()
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_CORTES_TIMBRAR_GLOBAL)
  @ApiOperation({ summary: '[CSU.GL.4] Pide la factura global de contado de una sucursal y día: la guarda y el worker la manda a Kepler, que la TIMBRA ante el SAT. Si el día cambió desde que la persona lo vio, no la pide y dice qué cambió.' })
  pedir(@Body() body: PedirFacturaGlobalBody, @Req() req: AuthedRequest): Promise<PedirFacturaGlobalDto> {
    return this.svc.pedir(body, quienTimbra(req));
  }

  @Post(':id/buscar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_CORTES_TIMBRAR_GLOBAL)
  @ApiOperation({ summary: '[CSU.GL.4] Busca en Kepler un pedido que quedó por confirmar. Si está, lo da por hecho; si no, dice si ya se puede descartar. No escribe en Kepler.' })
  buscar(@Param('id') id: string, @Req() req: AuthedRequest): Promise<BusquedaPedidoFacturaGlobalDto> {
    return this.svc.buscar(id, quienTimbra(req));
  }

  @Post(':id/descartar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_CORTES_TIMBRAR_GLOBAL)
  @ApiOperation({ summary: '[CSU.GL.4] Cierra, con su motivo, un pedido que todavía no se manda o uno por confirmar que Kepler dice no tener. No escribe en Kepler.' })
  descartar(@Param('id') id: string, @Body() body: DescartarPedidoFacturaGlobalBody, @Req() req: AuthedRequest): Promise<DescartarPedidoFacturaGlobalDto> {
    return this.svc.descartar(id, body?.motivo, quienTimbra(req));
  }
}
