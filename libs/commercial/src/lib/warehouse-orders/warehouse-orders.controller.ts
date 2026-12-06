import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  RequireAuthGuard, RolesGuard, RequireAnyPermission, RequirePermissions, Permission,
} from '@megadulces/platform-core';
import type { WarehouseOrderDetail, WarehouseOrdersAtorados, WarehouseOrdersResponse } from '@megadulces/contracts';
import { WarehouseOrdersService } from './warehouse-orders.service';
import { sinImportes } from './warehouse-orders.engine';

/** Lo que `RolesGuard` deja en la petición: los permisos FRESCOS (no los del token). */
type ReqUsuario = { user?: { permissions?: Record<string, boolean> } };

/**
 * `[MCP.39]` Qué Tablero le toca a quien consulta, por sus permisos:
 *  · `ALMACEN_PEDIDOS_VER` → el completo, con importes (manda sobre las otras dos).
 *  · `ALMACEN_PEDIDOS_PREVENTA_VER` → sólo la preventa, con importes.
 *  · sólo `COMMERCIAL_PICKING_GESTIONAR` → la lista del surtidor, sin importes.
 * Decide el MAPA de permisos, no el rol: el modo god pasa el guard pero no llena el mapa. `superadmin`
 * tiene `ALMACEN_PEDIDOS_VER` en su mapa (medido en prod el 2026-12-05), así que sigue viendo todo.
 */
export function vistaDelTablero(perms: Record<string, boolean> | undefined): { soloPreventa: boolean; conImportes: boolean } {
  const todo = perms?.[Permission.ALMACEN_PEDIDOS_VER] === true;
  const preventa = perms?.[Permission.ALMACEN_PEDIDOS_PREVENTA_VER] === true;
  return { soloPreventa: !todo && preventa, conImportes: todo || preventa };
}

/**
 * `[GP.1]` Tablero de pedidos del almacén (`/almacen/pedidos`): pedidos Kepler `U-D-40`
 * (telemarketing y sucursal) por estatus y periodo. Sólo lectura sobre el ODS (ADR-086).
 *
 * Permiso propio `ALMACEN_PEDIDOS_VER` (repartido por la migración 20261006200000). No es el de
 * surtido: el tablero lo ven telemarketing y facturación, y con aquél se les abría Reparto › Surtido.
 */
@ApiTags('warehouse-orders')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
// URL y parámetros en inglés (convención de CLAUDE.md); la pantalla sigue en /almacen/pedidos.
@Controller('warehouse/orders')
export class WarehouseOrdersController {
  constructor(private readonly svc: WarehouseOrdersService) {}

  /**
   * `[MCP.3.2]` El surtidor (`COMMERCIAL_PICKING_GESTIONAR`) también lo lee, para su lista de
   * pedidos con folio y cliente; a él se le responde SIN importes. El detalle sigue siendo sólo del
   * tablero.
   *
   * `[MCP.39]` Y quien tiene `ALMACEN_PEDIDOS_PREVENTA_VER` sin la del tablero: la respuesta sale
   * recortada a la preventa (`PD-`) de su alcance, CON importes (es la caja que los cobra).
   */
  @Get()
  @RequireAnyPermission(Permission.ALMACEN_PEDIDOS_VER, Permission.COMMERCIAL_PICKING_GESTIONAR, Permission.ALMACEN_PEDIDOS_PREVENTA_VER)
  @ApiOperation({
    summary:
      'Pedidos Kepler U-D-40 del periodo (y de preventa PD- con presale=1). Filtros: month (AAAA-MM, default mes en curso) o from+to; status (estatus Kepler, separados por coma), stage (etapa de almacén, separadas por coma), origin (TELEMARK|SUCURSAL|PREVENTA), branch (sucursal, 2 dígitos), q, presale (1 = incluir preventa); limit (1-500) + offset = una página, sin tope (pagina.total); sin limit, hasta 2000 con truncado.',
  })
  list(
    @Query('month') month?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
    @Query('origin') origin?: string,
    @Query('branch') branch?: string,
    @Query('q') q?: string,
    @Req() req?: ReqUsuario,
    @Query('stage') stage?: string,
    @Query('presale') presale?: string,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ): Promise<WarehouseOrdersResponse> {
    const { soloPreventa, conImportes } = vistaDelTablero(req?.user?.permissions);
    return this.svc
      .list({ month, from, to, estatus: status, etapa: stage, origen: origin, sucursal: branch, q, preventa: presale, offset, limit }, { soloPreventa })
      .then((r) => (conImportes ? r : sinImportes(r)));
  }

  /**
   * `[GP.RF.16]` Cuántos pedidos siguen autorizados en Kepler fuera de la ventana de la fila (nadie los
   * va a surtir), por sucursal del alcance. Para el aviso del Tablero; sólo quien ve el Tablero.
   */
  @Get('atorados')
  @RequirePermissions(Permission.ALMACEN_PEDIDOS_VER)
  @ApiOperation({ summary: 'Pedidos U-D-40 que siguen AUTORIZADO en Kepler con fecha anterior a la ventana de la fila de surtido (7 días), por sucursal del alcance.' })
  atorados(): Promise<WarehouseOrdersAtorados> {
    return this.svc.atorados();
  }

  @Get(':branch/:serie/:folio')
  @RequirePermissions(Permission.ALMACEN_PEDIDOS_VER)
  @ApiOperation({ summary: 'Un pedido con sus renglones (cantidades y ubicación por etapa) y sus embarques U-D-41.' })
  detail(
    @Param('branch') branch: string,
    @Param('serie') serie: string,
    @Param('folio') folio: string,
  ): Promise<WarehouseOrderDetail> {
    return this.svc.detail(branch, serie, folio);
  }
}
