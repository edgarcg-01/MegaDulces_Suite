import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import {
  SeguimientoService,
  type AssignFollowUpDto,
  type ConfirmUnitDto,
  type CountedFollowUpStop,
  type CountedFollowUpTask,
  type CountFollowUpStopDto,
  type CountFollowUpTaskDto,
  type FollowUpCandidate,
  type FollowUpInbox,
  type FollowUpItem,
  type FollowUpList,
  type FollowUpNegatives,
  type FollowUpNegativesSent,
  type FollowUpRecountAgain,
  type FollowUpRectification,
  type FollowUpRemoval,
  type FollowUpUnitConfirmation,
  type FollowUpPlace,
  type MyFollowUpRoute,
  type MyFollowUpTask,
  type RecountAgainDto,
  type SendNegativesDto,
  type RemoveFollowUpTaskDto,
} from './seguimiento.service';
import type { Designacion, Siembra } from './seguimiento.db';

/**
 * `[ICR.SEG.3]` La puerta de Prevención al seguimiento después del inventario (C2).
 * Ver = `COMMERCIAL_PREVENTION_VER` · sembrar, designar, rectificar (`[ICR.SEG.5]`), sacar de la lista y volver a contar = `COMMERCIAL_PREVENTION_GESTIONAR`
 * (DS5: las 2 auxiliares de Prevención). Prevención no cuenta: la captura es de la sucursal (`FollowUpTasksController`).
 */
@ApiTags('commercial-inventory')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/inventory/follow-ups')
export class SeguimientoController {
  constructor(private readonly service: SeguimientoService) {}

  @Get()
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_VER)
  @ApiOperation({ summary: 'Las listas del seguimiento y los folios cerrados que todavía no la tienen — ICR.SEG.3' })
  inbox(): Promise<FollowUpInbox> {
    return this.service.bandeja();
  }

  @Get(':countId')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_VER)
  @ApiOperation({ summary: 'La lista de un folio: cada producto con Kepler, el inventario y el recuento, en orden de prioridad — ICR.SEG.3' })
  list(@Param('countId') countId: string): Promise<FollowUpList> {
    return this.service.lista(countId);
  }

  @Get(':countId/items/:itemId')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_VER)
  @ApiOperation({ summary: 'La ficha de un producto de la lista: ubicaciones, quién contó, el recuento y su bitácora — ICR.SEG.3' })
  item(@Param('countId') countId: string, @Param('itemId') itemId: string): Promise<FollowUpItem> {
    return this.service.ficha(countId, itemId);
  }

  @Get(':countId/candidates')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'A quién se puede designar: las designadas, las de la sucursal y las del equipo del inventario primero — ICR.SEG.4' })
  candidates(@Param('countId') countId: string): Promise<FollowUpCandidate[]> {
    return this.service.candidatos(countId);
  }

  @Post(':countId/seed')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Sembrar la lista de un folio cerrado que no la tiene; repetirlo no duplica — ICR.SEG.3' })
  seed(@Param('countId') countId: string): Promise<Siembra> {
    return this.service.sembrar(countId);
  }

  @Post(':countId/assignees')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Designar a las 1 o 2 personas de la sucursal; si una se detiene, sus pendientes pasan a la otra — ICR.SEG.3' })
  assign(@Param('countId') countId: string, @Body() dto: AssignFollowUpDto): Promise<Designacion> {
    return this.service.designar(countId, dto ?? {});
  }

  @Post(':countId/tasks/:taskId/rectification')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Rectificar un producto: recuento menos Kepler al recontar va al lote del seguimiento; el doble clic no repite — ICR.SEG.5' })
  rectify(@Param('countId') countId: string, @Param('taskId') taskId: string): Promise<FollowUpRectification> {
    return this.service.rectificar(countId, taskId);
  }

  @Delete(':countId/tasks/:taskId/rectification')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Deshacer la rectificación mientras su lote no salga a Kepler — ICR.SEG.5' })
  undoRectification(@Param('countId') countId: string, @Param('taskId') taskId: string): Promise<FollowUpRectification> {
    return this.service.deshacerRectificacion(countId, taskId);
  }

  @Post(':countId/tasks/:taskId/removal')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Sacar de la lista, con su motivo, un producto sin ficha de Kepler: la sucursal no lo puede contar — ICR.SEG.27' })
  remove(@Param('countId') countId: string, @Param('taskId') taskId: string, @Body() dto: RemoveFollowUpTaskDto): Promise<FollowUpRemoval> {
    return this.service.sacarDeLaLista(countId, taskId, dto ?? {});
  }

  @Post(':countId/tasks/:taskId/recount-again')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Volver a contar, con su motivo, un producto ya contado: lo cuenta otra persona — ICR.SEG.28' })
  recountAgain(@Param('countId') countId: string, @Param('taskId') taskId: string, @Body() dto: RecountAgainDto): Promise<FollowUpRecountAgain> {
    return this.service.volverAContar(countId, taskId, dto ?? {});
  }

  @Post(':countId/tasks/:taskId/unit')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Confirmar cuánto trae la unidad en que contó la sucursal, cuando Kepler no lo sabe — ICR.SEG.32' })
  confirmUnit(@Param('countId') countId: string, @Param('taskId') taskId: string, @Body() dto: ConfirmUnitDto): Promise<FollowUpUnitConfirmation> {
    return this.service.confirmarUnidad(countId, taskId, dto ?? {});
  }

  @Get(':countId/negatives')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Cuántos productos en negativo en Kepler se mandarían a contar — ICR.SEG.29' })
  negatives(@Param('countId') countId: string, @Query('since') since?: string): Promise<FollowUpNegatives> {
    return this.service.negativosPorContar(countId, since);
  }

  @Post(':countId/negatives')
  @RequirePermissions(Permission.COMMERCIAL_PREVENTION_GESTIONAR)
  @ApiOperation({ summary: 'Mandar a contar los productos en negativo en Kepler; si la lista había terminado, se vuelve a abrir — ICR.SEG.29' })
  sendNegatives(@Param('countId') countId: string, @Body() dto: SendNegativesDto): Promise<FollowUpNegativesSent> {
    return this.service.mandarNegativos(countId, dto ?? {});
  }
}

/**
 * `[ICR.SEG.3]` La puerta de la sucursal: la persona designada ve sus tareas y captura. Sin llave nueva a propósito:
 * la llave es la designación (como en el 13+13) y el servicio sólo deja tocar la tarea que está a su nombre. Las tareas
 * no traen cantidades: el recuento es a ciegas.
 */
@ApiTags('commercial-inventory')
@ApiBearerAuth()
@Controller('commercial/inventory/follow-up-tasks')
export class FollowUpTasksController {
  constructor(private readonly service: SeguimientoService) {}

  @Get('mine')
  @ApiOperation({ summary: 'Mis tareas del seguimiento, en orden de prioridad y sin cantidades — ICR.SEG.3' })
  mine(): Promise<MyFollowUpTask[]> {
    return this.service.misTareas();
  }

  @Get('mine/route')
  @ApiOperation({ summary: 'Mi recorrido: toda la tienda y luego la bodega, pasillo por pasillo; al final lo que no tiene lugar — ICR.SEG.14' })
  myRoute(): Promise<MyFollowUpRoute> {
    return this.service.miRecorrido();
  }

  @Get(':taskId/places')
  @ApiOperation({ summary: 'Las ubicaciones de la sucursal del producto, para agregar otra donde también está — ICR.SEG.31' })
  places(@Param('taskId') taskId: string): Promise<FollowUpPlace[]> {
    return this.service.lugares(taskId);
  }

  @Post(':taskId/take')
  @ApiOperation({ summary: 'Apartar un producto antes de caminar hasta él; se suelta solo si no se cuenta — ICR.SEG.15' })
  take(@Param('taskId') taskId: string): Promise<MyFollowUpTask[]> {
    return this.service.tomar(taskId);
  }

  @Post(':taskId/stops')
  @ApiOperation({ summary: 'Contar un producto en una parada del recorrido y, si se quiere, en otras ubicaciones a la vez (also); la tarea cierra con la suma cuando todas sus ubicaciones están contadas — ICR.SEG.14' })
  countStop(@Param('taskId') taskId: string, @Body() dto: CountFollowUpStopDto): Promise<CountedFollowUpStop> {
    return this.service.contarParada(taskId, dto ?? {});
  }

  @Post(':taskId/count')
  @ApiOperation({ summary: 'Capturar el recuento: cantidad, unidad de la ficha de Kepler y, si se quiere, la ubicación. Devuelve la siguiente tarea — ICR.SEG.3' })
  count(@Param('taskId') taskId: string, @Body() dto: CountFollowUpTaskDto): Promise<CountedFollowUpTask> {
    return this.service.contar(taskId, dto ?? {});
  }
}
