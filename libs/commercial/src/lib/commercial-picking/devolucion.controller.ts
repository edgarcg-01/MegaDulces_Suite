import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAuthGuard, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  Devolucion,
  DevolucionAbrirDto,
  DevolucionCerrarResponse,
  DevolucionPorRegresarResponse,
  DevolucionResolverDto,
} from '@megadulces/contracts';
import { DevolucionService } from './devolucion.service';

/**
 * `[GP.16]` La devolución de un pedido cancelado a medio camino («Por regresar»). Reusa la clave del embarque,
 * `ALMACEN_EMBARQUE_GESTIONAR` (almacenista, coordinador de embarques): quien acomoda y carga es quien ve los bultos
 * que no deben salir y los regresa. Sin clave nueva (D-GP16.1). El controlador transporta; las reglas son de
 * `devolucion.reglas.ts` y el servicio escribe en una transacción.
 */
@ApiTags('almacen-devoluciones')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('almacen/devoluciones')
export class DevolucionController {
  constructor(private readonly service: DevolucionService) {}

  @Get('por-regresar')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.16] Pedidos cancelados en Kepler con trabajo en piso, y las devoluciones abiertas y cerradas hoy.' })
  porRegresar(@Query('warehouse_id') warehouseId: string): Promise<DevolucionPorRegresarResponse> {
    return this.service.porRegresar(warehouseId);
  }

  @Post()
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.16] Abre la devolución de un pedido cancelado (o devuelve la que ya tiene).' })
  abrir(@Body() body: DevolucionAbrirDto): Promise<Devolucion> {
    return this.service.abrir(body);
  }

  @Get(':id')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.16] La devolución: renglones, etiquetas por retirar y lo que falta para cerrar.' })
  detalle(@Param('id') id: string): Promise<Devolucion> {
    return this.service.detalle(id);
  }

  @Post(':id/renglones/:lineId')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.16] Un renglón regresado a su lugar, o que faltó (con nota).' })
  resolver(@Param('id') id: string, @Param('lineId') lineId: string, @Body() body: DevolucionResolverDto): Promise<Devolucion> {
    return this.service.resolver(id, lineId, body);
  }

  @Post(':id/renglones/:lineId/deshacer')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.16] Deshace un renglón marcado por error (sólo con la devolución abierta).' })
  deshacer(@Param('id') id: string, @Param('lineId') lineId: string): Promise<Devolucion> {
    return this.service.deshacer(id, lineId);
  }

  @Post(':id/todo-regresado')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.16] Marca como regresados los renglones pendientes.' })
  todoRegresado(@Param('id') id: string): Promise<Devolucion> {
    return this.service.todoRegresado(id);
  }

  @Post(':id/etiquetas')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.16] Confirma que se retiraron las etiquetas de los bultos.' })
  etiquetas(@Param('id') id: string): Promise<Devolucion> {
    return this.service.retirarEtiquetas(id);
  }

  @Post(':id/cerrar')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.16] Cierra con la firma de quien lo regresó: libera carreta y posición y lo baja de la unidad abierta.' })
  cerrar(@Param('id') id: string): Promise<DevolucionCerrarResponse> {
    return this.service.cerrar(id);
  }
}
