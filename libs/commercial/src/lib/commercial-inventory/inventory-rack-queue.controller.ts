import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, Permission } from '@megadulces/platform-core';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import type {
  TomarSiguienteRespuesta,
  CerrarRackRespuesta,
  CerrarRackPedido,
  UnirseRespuesta,
  SoltarRackRespuesta,
  TableroDeRacks,
} from './inventory-rack-queue.service';
import { ContarOAsignadoGuard } from './contar-o-asignado.guard';
import { ContadorPuede, NoContadorDelFolioGuard } from './no-contador-del-folio.guard';

/**
 * ⭐⭐ `[ICR.M8b]` — **La puerta de la cola de racks.** Edgar, 2026-11-30: *«debemos asignar todo
 * automáticamente para dejar lo menos posible al error humano»*.
 *
 * `InventoryRackQueueService` estaba escrito entero desde el 2026-11-27 —757 líneas, con su
 * prueba de integración y su tabla ya aplicada en producción— y **no tenía un solo endpoint**.
 * Medido ese día: cero consumidores en todo el repo, y `commercial.inventory_count_rack_state`
 * con **0 filas**. Se había construido el mecanismo y nunca se le abrió la puerta, así que el
 * contador seguía eligiendo su rack a mano en un desplegable.
 *
 * ── Qué cambia para la persona ──────────────────────────────────────────────────────────────
 *
 * Antes: entra, **elige** un rack de una lista (y en Yurécuaro la lista salía vacía), cuenta, y
 * cuando termina **elige otro** — con nada que impida que dos personas elijan el mismo.
 *
 * Ahora: entra, el sistema **le entrega** el siguiente rack libre en orden de recorrido y se lo
 * bloquea; cuenta; dice «terminé» y **en la misma respuesta** le llega el siguiente. La única
 * decisión que queda en manos humanas es cuántas piezas hay, que es la que no se puede
 * automatizar.
 *
 * ── Los permisos, y por qué estos ───────────────────────────────────────────────────────────
 *
 * Las cuatro acciones del contador van con `ContarOAsignadoGuard`, **el mismo guard que ya
 * protege `POST :id/count`**: quien puede capturar en un folio es exactamente quien puede tomar
 * un rack de ese folio. Partirlo en dos claves distintas crearía el caso de alguien que toma
 * racks y no puede contar, o al revés — el defecto `[IC.23]`, que ya costó una pantalla caída.
 *
 * El tablero (`board`) es del supervisor y va con `SUPERVISAR`: muestra quién tiene cada rack y
 * cuánto lleva, que es información sobre personas.
 */
@ApiTags('commercial-inventory-rack-queue')
@ApiBearerAuth()
/*
  `[ICR.M52]` La cola de anaqueles estaba ENTERA fuera del guard: sus cinco rutas. Pedir
  anaquel, cerrarlo, sumarse o soltarlo SÍ es trabajo de quien cuenta —y ninguna de esas
  respuestas trae el teórico—, así que van marcadas; el TABLERO de la cola es vista de
  supervisor y queda negado por omisión.
*/
@UseGuards(NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class InventoryRackQueueController {
  constructor(private readonly service: InventoryRackQueueService) {}

  @ContadorPuede()
  @Post(':id/rack/next')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({
    summary:
      'Dame el siguiente rack libre (lo bloquea a mi nombre). Si ya traigo uno, devuelve ése — ICR.M8',
  })
  next(@Param('id') id: string): Promise<TomarSiguienteRespuesta> {
    return this.service.takeNext(id);
  }

  @ContadorPuede()
  @Post(':id/rack/finish')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({
    summary:
      'Terminé mi rack: lo cierra y entrega el siguiente en la misma respuesta — ICR.M8. ' +
      'Con `vacio: true` lo cierra VACÍO a propósito; 409 RACK_VACIO_CON_CAPTURAS si ya tiene capturas — ICR.Z1.2',
  })
  finish(
    @Param('id') id: string,
    @Body() body: CerrarRackPedido,
  ): Promise<CerrarRackRespuesta> {
    return this.service.finish(id, body ?? {});
  }

  @ContadorPuede()
  @Post(':id/rack/join')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({
    summary:
      'Unirme a un rack que otra persona está contando. Explícito y sólo cuando la cola no tiene libres — ICR.M8',
  })
  join(
    @Param('id') id: string,
    @Body() body: { aisle_id?: string | null },
  ): Promise<UnirseRespuesta> {
    return this.service.join(id, body ?? {});
  }

  @ContadorPuede()
  @Post(':id/rack/release')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({
    summary: 'Soltar mi rack sin cerrarlo (vuelve a la cola). NO borra lo capturado — ICR.M8',
  })
  release(
    @Param('id') id: string,
    @Body() body: { aisle_id?: string | null; pass?: number; reason?: string },
  ): Promise<SoltarRackRespuesta> {
    return this.service.release(id, body ?? {});
  }

  @Get(':id/rack/board')
  @UseGuards(RolesGuard)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary: 'Tablero de la cola: cada rack con su estado, quién lo tiene y hace cuánto — ICR.M8',
  })
  board(@Param('id') id: string): Promise<TableroDeRacks> {
    return this.service.board(id);
  }
}
