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
import type { MapaDelConteo } from './mapa-del-conteo';
import type { LoCuentaOtro } from './niveles-del-rack';
import type { PersonaEnEspera } from './inventory-level-help.service';
import type { FilaDelCatalogoDelTelefono } from './catalogo-del-telefono';
import type { PasarAnaquelDto } from './pasar-anaquel';
import { ContarOAsignadoGuard, PapelesDelFolio } from './contar-o-asignado.guard';
import { SupervisorOAsignadoGuard, ClavesDelPanel } from './supervisor-o-asignado.guard';
import { ContadorPuede, NoContadorDelFolioGuard, SupervisorDelFolioPuede } from './no-contador-del-folio.guard';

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
  // `[ICR.13+13.SUP]` También el supervisor ASIGNADO al folio: desde el panel suelta un anaquel
  // atascado de otro (el botón se le ofrece). El contador suelta el suyo; ninguno ve cantidades.
  @PapelesDelFolio('counter', 'supervisor')
  @ApiOperation({
    summary: 'Soltar un rack sin cerrarlo (vuelve a la cola): el mío, o cualquiera si soy supervisor del folio. NO borra lo capturado — ICR.M8',
  })
  release(
    @Param('id') id: string,
    @Body() body: { aisle_id?: string | null; pass?: number; reason?: string },
  ): Promise<SoltarRackRespuesta> {
    return this.service.release(id, body ?? {});
  }

  /** ⭐ `[ICR.PB.4c]` Reabrir un anaquel cerrado por accidente (sólo en preconteo; no borra lo capturado). */
  @SupervisorDelFolioPuede()
  @Post(':id/rack/reopen')
  @UseGuards(ContarOAsignadoGuard)
  @PapelesDelFolio('supervisor')
  @ApiOperation({ summary: 'Reabrir un anaquel cerrado por accidente, en preconteo (supervisor del folio). NO borra lo capturado — ICR.PB.4c' })
  reopen(
    @Param('id') id: string,
    @Body() body: { aisle_id?: string | null; reason?: string },
  ): Promise<{ ok: true; aisle_id: string; a_quien: string | null; capturas_conservadas: number }> {
    return this.service.reabrir(id, body ?? {});
  }

  /** ⭐ `[ICR.8E.8]` Pasar un anaquel a otra persona (`todo`) o mandarle a ayudar con la mitad de los niveles que faltan (`mitad`). */
  @SupervisorDelFolioPuede()
  @Post(':id/rack/hand-over')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Pasar un anaquel a otra persona, o mandarle a ayudar con la mitad de lo que falta (supervisor del folio). NO borra lo capturado — ICR.8E.8' })
  handOver(@Param('id') id: string, @Body() body: PasarAnaquelDto): ReturnType<InventoryRackQueueService['pasar']> {
    return this.service.pasar(id, body ?? {});
  }

  // ⭐ `[ICR.13+13.O6.C3]` El tablero no lleva cantidades: el supervisor de un 13+13 lo usa (quién tiene qué anaquel).
  // `[ICR.13+13.SUP]` Ciego: la clave pesada O ser el supervisor ASIGNADO a este folio (mismo patrón que el panel).
  @SupervisorDelFolioPuede()
  @Get(':id/rack/board')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({
    summary: 'Tablero de la cola: cada rack con su estado, quién lo tiene y hace cuánto — ICR.M8',
  })
  board(@Param('id') id: string): Promise<TableroDeRacks> {
    return this.service.board(id);
  }

  /*
    ⭐ `[ICR.Z0.8]` El conteo completa el mapa. Las tres son del SUPERVISOR (negadas al contador por
    omisión, como el tablero): leer lo que se agrega y se propone quitar, agregarlo de un toque, y
    aprobar lo que se quita de un toque por rack. Sólo en folio total y con el conteo terminado.
  */
  @Get(':id/rack/lo-cuenta-otro')
  @UseGuards(RolesGuard)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Productos que la cola dio a contar (segundo conteo) a quien ya los contó en el primero: quedan para otra persona. contado_por_otro=false = pendiente — ICR.Z1.3' })
  loCuentaOtro(@Param('id') id: string): Promise<LoCuentaOtro[]> {
    return this.service.loCuentaOtro(id);
  }

  /*
    ⭐ `[ICR.Z1.16]` Ayuda por niveles. `reparto` es del CONTADOR (sólo lee: mis niveles y quién me
    ayuda, sin cantidades); `en-espera` es del SUPERVISOR («Atiende ahora»: quién pasó a recontador).
  */
  @ContadorPuede()
  @Get(':id/rack/reparto')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'Mi anaquel y quién me ayuda (o la ayuda que estoy dando), sin tocar la cola — ICR.Z1.16' })
  reparto(@Param('id') id: string): ReturnType<InventoryRackQueueService['reparto']> {
    return this.service.reparto(id);
  }

  /*
    ⭐ `[ICR.Z1.19]` El catálogo del teléfono (red lenta): lo que la tarjeta necesita para reconocer un
    escaneo sin esperar al servidor. Del CONTADOR, como `catalog`; ciego (sin existencia ni teórico).
  */
  @ContadorPuede()
  @Get(':id/catalog/telefono')
  @UseGuards(ContarOAsignadoGuard)
  @ApiOperation({ summary: 'Catálogo del teléfono: productos del folio con códigos (también de caja), unidades con factor verificado y unidad por omisión; CIEGO — ICR.Z1.19' })
  catalogoDelTelefono(@Param('id') id: string): Promise<FilaDelCatalogoDelTelefono[]> {
    return this.service.catalogoDelTelefono(id);
  }

  @Get(':id/rack/en-espera')
  @UseGuards(RolesGuard)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Personas que ya no tenían anaquel ni niveles que repartir: pasan a recontador — ICR.Z1.16' })
  enEspera(@Param('id') id: string): Promise<PersonaEnEspera[]> {
    return this.service.enEspera(id);
  }

  @Get(':id/map')
  @UseGuards(RolesGuard)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Mapa que deja el conteo: lo encontrado donde no estaba asignado (se agrega) y lo asignado que no apareció (se propone quitar, por rack) — ICR.Z0.8' })
  mapa(@Param('id') id: string): Promise<MapaDelConteo> {
    return this.service.mapa(id);
  }

  @Post(':id/map/apply')
  @UseGuards(RolesGuard)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Agrega al mapa todo lo encontrado en el conteo donde no estaba (origen encontrado_en_conteo). Idempotente — ICR.Z0.8' })
  aplicarMapa(@Param('id') id: string): Promise<{ agregadas: number; ya_estaban: number; no_agregables: number }> {
    return this.service.aplicarMapa(id);
  }

  @Post(':id/map/remove')
  @UseGuards(RolesGuard)
  @RequirePermissions(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Aprueba quitar del mapa lo propuesto en UN rack (todo, o sólo assignment_ids). No borra: deleted_at + folio — ICR.Z0.8' })
  quitarDelMapa(
    @Param('id') id: string,
    @Body() body: { aisle_id?: string | null; assignment_ids?: string[] | null },
  ): Promise<{ quitadas: number; siguen_propuestas: number }> {
    return this.service.quitarDelMapa(id, body ?? {});
  }
}
