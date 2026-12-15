import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAuthGuard, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  ConsolaSurtidoAlmacen,
  EmbarqueAbrirCargaDto,
  EmbarqueAcomodarDto,
  EmbarqueAcomodoResponse,
  EmbarqueAltaPosicionesDto,
  EmbarqueAltaPosicionesResult,
  EmbarqueAsignarDto,
  EmbarqueCarga,
  EmbarqueEscanearDto,
  EmbarqueEscaneoResponse,
  EmbarqueEstibasDto,
  EmbarquePedidosSinUnidadResponse,
  EmbarquePosicionesResponse,
  EmbarqueUnidadesResponse,
} from '@megadulces/contracts';
import { EmbarqueCargaService } from './embarque-carga.service';

/**
 * `[GP.14]` `[GP.15]` `[GP.ST.6]` La carga del camión por escaneo. TODO con `ALMACEN_EMBARQUE_GESTIONAR`, incluida
 * la lista de sucursales (lección de GP.3: nada depende de la clave de otra pantalla). El controlador transporta;
 * las reglas son de `embarque-carga.reglas.ts` y el servicio escribe en una transacción.
 */
@ApiTags('almacen-embarque')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('almacen/embarque')
export class EmbarqueCargaController {
  constructor(private readonly service: EmbarqueCargaService) {}

  @Get('almacenes')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: 'Sucursales donde puede cargar quien consulta (su alcance).' })
  almacenes(): Promise<ConsolaSurtidoAlmacen[]> {
    return this.service.almacenes();
  }

  @Get('unidades')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: 'Unidades activas, con su número de estibas y la carga abierta en esta sucursal.' })
  unidades(@Query('warehouse_id') warehouseId: string): Promise<EmbarqueUnidadesResponse> {
    return this.service.unidades(warehouseId);
  }

  @Put('unidades/:id/estibas')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.15.1] Cuántas estibas tiene la unidad (1–60).' })
  estibas(@Param('id') id: string, @Body() body: EmbarqueEstibasDto): Promise<{ id: string; estibas: number }> {
    return this.service.definirEstibas(id, body);
  }

  @Post('cargas')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: 'Abre la carga de una unidad (o devuelve la que ya tiene abierta).' })
  abrir(@Body() body: EmbarqueAbrirCargaDto): Promise<EmbarqueCarga> {
    return this.service.abrirCarga(body);
  }

  @Get('cargas/:id')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: 'La carga: pedidos asignados, sus bultos arriba y pendientes, y si ya se puede terminar.' })
  carga(@Param('id') id: string): Promise<EmbarqueCarga> {
    return this.service.carga(id);
  }

  @Get('cargas/:id/sin-unidad')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.15.2] Pedidos checados de la sucursal que todavía no van en ninguna unidad.' })
  sinUnidad(@Param('id') id: string): Promise<EmbarquePedidosSinUnidadResponse> {
    return this.service.pedidosSinUnidad(id);
  }

  @Post('cargas/:id/pedidos')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.15.2] Asigna un pedido checado a la unidad, antes de cargar (D19).' })
  asignar(@Param('id') id: string, @Body() body: EmbarqueAsignarDto): Promise<EmbarqueCarga> {
    return this.service.asignar(id, body);
  }

  @Post('cargas/:id/pedidos/:loadOrderId/quitar')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: 'Quita un pedido de la unidad (sólo sin bultos arriba).' })
  quitar(@Param('id') id: string, @Param('loadOrderId') loadOrderId: string): Promise<EmbarqueCarga> {
    return this.service.quitar(id, loadOrderId);
  }

  @Post('cargas/:id/escanear')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.15.3] Sube un bulto a su estiba. Sólo lo checado y asignado; dos veces no cuenta doble.' })
  escanear(@Param('id') id: string, @Body() body: EmbarqueEscanearDto): Promise<EmbarqueEscaneoResponse> {
    return this.service.escanear(id, body);
  }

  @Post('cargas/:id/escaneos/:scanId/deshacer')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: 'Baja un bulto subido por error (carga abierta).' })
  deshacer(@Param('id') id: string, @Param('scanId') scanId: string): Promise<EmbarqueCarga> {
    return this.service.deshacer(id, scanId);
  }

  @Post('cargas/:id/terminar')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.ST.6] Termina la carga: sólo con todos los bultos arriba; si no, dice cuáles faltan.' })
  terminar(@Param('id') id: string): Promise<EmbarqueCarga> {
    return this.service.terminar(id);
  }

  @Get('posiciones')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.14.1] Posiciones de embarque (E01…) con qué pedidos esperan en cada una.' })
  posiciones(@Query('warehouse_id') warehouseId: string): Promise<EmbarquePosicionesResponse> {
    return this.service.posiciones(warehouseId);
  }

  @Post('posiciones')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.14.1] Alta de posiciones por rango (E01 a E12).' })
  altaPosiciones(@Body() body: EmbarqueAltaPosicionesDto): Promise<EmbarqueAltaPosicionesResult> {
    return this.service.altaPosiciones(body);
  }

  @Post('posiciones/acomodar')
  @RequirePermissions(Permission.ALMACEN_EMBARQUE_GESTIONAR)
  @ApiOperation({ summary: '[GP.14.2] Deja un bulto checado en una posición (escaneando posición y bulto).' })
  acomodar(@Body() body: EmbarqueAcomodarDto): Promise<EmbarqueAcomodoResponse> {
    return this.service.acomodar(body);
  }
}
