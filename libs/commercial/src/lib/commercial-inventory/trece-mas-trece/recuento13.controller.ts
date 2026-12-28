import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { Permission } from '@megadulces/platform-core';
import type { AgregarFaltanteDto } from '../faltante-en-nivel';
import { Recuento13Service } from './recuento13.service';
import type { AutorizarExcepcion13Dto, Cierre13, Estado13, Excepcion13, Firma13, FolioDondeRecuento, Hecho13, HacerRecuento13Dto, Siguiente13, Teorico13 } from './recuento13.service';
import type { Prevencion13 } from './prevencion-desglose';
import type { PorRevisar13 } from './por-revisar';
import { ContarOAsignadoGuard, PapelesDelFolio } from '../contar-o-asignado.guard';
import { SupervisorOAsignadoGuard, ClavesDelPanel } from '../supervisor-o-asignado.guard';
import { ContadorPuede, NoContadorDelFolioGuard, SupervisorDelFolioPuede } from '../no-contador-del-folio.guard';

/**
 * ⭐⭐ `[ICR.13+13.O6.C2]` La puerta del recuento 13+13.
 *
 * ── Las dos clases de ruta ───────────────────────────────────────────────────────────────────────────────────
 *
 *  · **Recuento** (`siguiente`, `hacer`, `soltar`): las usa quien recuenta —el recontador de fuera y, para el
 *    tercer conteo, el supervisor del folio—. Van `@ContadorPuede()` porque NO devuelven el teórico ni el primer
 *    conteo (el guard de ceguera, que ahora también cierra al recontador, las deja pasar), y con
 *    `ContarOAsignadoGuard` + `@PapelesDelFolio('recounter', 'supervisor', 'counter')`: la llave es la asignación en
 *    el equipo del folio, como la del contador. ⭐ `[ICR.13+13.E9]` `counter` porque el contador del folio también
 *    recuenta lo que NO contó (decisión del PM, 2026-12-08), sin cambiarle el papel; sin él, la promotora que cuenta
 *    sin la clave CONTAR se quedaba en un 403. ⛔ Abrir la ruta no es dejar hacer: si el contador ya terminó lo suyo
 *    lo decide el servicio (`CONTADOR_PUEDE_RECONTAR`) y qué tarea puede tomar cada quien, el modelo antes de escribir.
 *  · **Supervisor** (`estado`, `teorico`): `SUPERVISAR`, y el guard de ceguera de la clase las niega a quien cuenta
 *    o recuenta ESE folio (no están marcadas). `teorico` deja huella antes de responder (regla 6).
 */
/** Lo que `SupervisorOAsignadoGuard` (como `RolesGuard`) deja en el request: el mapa de claves FRESCO de la base (no el del JWT). */
type ConClaves = { user?: { permissions?: Record<string, boolean> } };
/** `[ICR.13+13.F]` ¿Trae la clave de Dirección para firmar? (El capitán lo decide el servicio con el folio.) */
const tieneClaveDeFirma = (req: ConClaves): boolean => req?.user?.permissions?.[Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA] === true;
/** `[ICR.13+13.O15]` ¿Puede cerrar el folio con su ajuste? Dirección o quien concilia inventarios (`RECONCILIAR`). */
const tieneClaveDeCierre = (req: ConClaves): boolean =>
  tieneClaveDeFirma(req) || req?.user?.permissions?.[Permission.COMMERCIAL_INVENTORY_RECONCILIAR] === true;

@UseGuards(NoContadorDelFolioGuard)
@Controller('commercial/inventory/counts')
export class Recuento13Controller {
  constructor(private readonly service: Recuento13Service) {}

  /*
    `[ICR.13+13.O6.C3]` Los folios 13+13 en los que la persona recuenta (recontador de fuera o supervisor del folio;
    `[ICR.13+13.E9]` y el contador que ya terminó lo suyo). La pantalla «Recontar» y su puerta en «Mi trabajo» los
    piden. Sin `:id`: `trece/mios` no choca con ninguna ruta `:id/<algo>` en GET.
    ⭐ Sin `ContarOAsignadoGuard` a propósito: la consulta sólo lee las asignaciones de QUIEN pregunta (sin
    cantidades), así que no tiene nada que proteger de esa persona, y el JWT global sigue exigiendo sesión. Con el
    guard, a quien no tiene folio se le contesta 403 y se anota un «Bloqueo 403 al contar» en la bitácora del
    servidor; «Mi trabajo» lo pregunta por CADA persona que entra a la Suite, y casi nadie tiene un 13+13. Sin el
    guard, a esa persona se le contesta lo que es cierto: una lista vacía.
  */
  @ContadorPuede()
  @Get('trece/mios')
  @ApiOperation({ summary: 'Folios 13+13 donde recuento (recontador de fuera, supervisor del folio o contador que ya terminó) — ICR.13+13' })
  mios(): Promise<FolioDondeRecuento[]> {
    return this.service.misFolios();
  }

  @ContadorPuede()
  @Post(':id/trece/recuento/siguiente')
  @UseGuards(ContarOAsignadoGuard)
  @PapelesDelFolio('recounter', 'supervisor', 'counter')
  @ApiOperation({ summary: 'Dame el siguiente recuento que puedo hacer (lo toma a mi nombre). Sin teórico ni primer conteo — ICR.13+13' })
  siguiente(@Param('id') id: string): Promise<Siguiente13> {
    return this.service.siguiente(id);
  }

  @ContadorPuede()
  @Post(':id/trece/recuento/:tareaId/hacer')
  @UseGuards(ContarOAsignadoGuard)
  @PapelesDelFolio('recounter', 'supervisor', 'counter')
  @ApiOperation({
    summary:
      'Hice el recuento de mi tarea: `cantidad` (recuentos), `encontrado` (búsqueda) o `vistos` (barrido). ' +
      'El modelo lo acepta o contesta 409 con su código; en la misma respuesta llega la siguiente tarea — ICR.13+13',
  })
  hacer(@Param('id') id: string, @Param('tareaId') tareaId: string, @Body() dto: HacerRecuento13Dto): Promise<Hecho13> {
    return this.service.hacer(id, tareaId, dto ?? {});
  }

  @ContadorPuede()
  @Post(':id/trece/recuento/:tareaId/soltar')
  @UseGuards(ContarOAsignadoGuard)
  @PapelesDelFolio('recounter', 'supervisor', 'counter')
  @ApiOperation({ summary: 'Devolver a la fila una tarea tomada (la mía, o cualquiera si soy supervisor del folio) — ICR.13+13' })
  soltar(@Param('id') id: string, @Param('tareaId') tareaId: string): Promise<{ soltada: true; tarea_id: string }> {
    return this.service.soltar(id, tareaId);
  }

  // `[ICR.13+13.O6.C3]` Sin cantidades: es LA pantalla del supervisor del folio, que en las demás rutas del folio es ciego.
  // ⭐ `[ICR.13+13.F]` También la abre `FIRMAR_ACTA` (Dirección): sin cantidades, y es donde se firma el acta.
  @SupervisorDelFolioPuede()
  @Get(':id/trece/estado')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)
  @ApiOperation({ summary: 'Cómo va el 13+13: veredictos, tareas, quién trae qué, acta, su firma y lo que el motor no reconstruyó. Sin cantidades — ICR.13+13' })
  estado(@Param('id') id: string, @Req() req: ConClaves): Promise<Estado13> {
    return this.service.estado(id, tieneClaveDeFirma(req), tieneClaveDeCierre(req));
  }

  // ⭐ `[ICR.RD7]` Lo que pasó a Prevención, producto por producto: la misma puerta que `estado`. Las cantidades salen
  // sólo cuando ya nadie puede contar (recuento cerrado, ninguna tarea viva); antes, nombre, SKU y lugar.
  @SupervisorDelFolioPuede()
  @Get(':id/trece/prevencion')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)
  @ApiOperation({ summary: 'Lo que pasó a Prevención en el recuento de diferencias, producto por producto; cantidades sólo con el recuento cerrado — ICR.RD7' })
  prevencion(@Param('id') id: string): Promise<Prevencion13> {
    return this.service.prevencion(id);
  }

  /*
    ⭐ `[ICR.13+13.O15]` Cerrar el 13+13 con su ajuste (Edgar, 2026-12-08: «sólo lo confirmado»). Con el acta firmada:
    lo confirmado queda como número final y lo demás como Kepler, con su salvedad; el folio pasa a `reconciled` y sus
    lotes para Kepler se generan aparte (`ajuste-kepler`). Dirección o `RECONCILIAR`; el servicio lo vuelve a exigir.
    Responde sólo totales (sin la cantidad de ningún producto).
    `[O15.3]` `modo`: `solo_confirmado` (default) o `tal_cual` (Edgar, 2026-12-09); `[ICR.8E.33]` `inicial`: lo
    más caro sin confirmar pasa a Prevención y lo demás se ajusta (Edgar, 2026-12-27). `simular: true` responde lo mismo sin escribir.
  */
  @SupervisorDelFolioPuede()
  @Post(':id/trece/cerrar')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_RECONCILIAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)
  @ApiOperation({ summary: 'Cerrar el 13+13 con su ajuste: sólo lo confirmado, tal cual salió el inventario o el ajuste inicial (modo); simular no escribe — ICR.13+13.O15' })
  cerrar(@Param('id') id: string, @Req() req: ConClaves, @Body() dto: { modo?: string; simular?: boolean }): Promise<Cierre13> {
    return this.service.cerrarConAjuste(id, tieneClaveDeCierre(req), { modo: dto?.modo, simular: dto?.simular === true });
  }

  /*
    `[ICR.13+13.F]` Firmar el acta (D-FIRMA, Edgar 2026-12-08): el capitán del folio o Dirección (`FIRMAR_ACTA`), con la
    sesión. La ruta la abre cualquiera de las dos claves; QUIÉN firma lo decide el servicio (capitán o clave), que además
    recalcula el acta con el folio bloqueado. Marcada `SupervisorDelFolioPuede`: el capitán suele ser supervisor del folio.
  */
  @SupervisorDelFolioPuede()
  @Post(':id/trece/acta/firmar')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)
  @ApiOperation({ summary: 'Firmar el acta 13+13 (capitán del folio o Dirección; con salvedades, sólo Dirección). Cierra el conteo; no ajusta existencia — ICR.13+13.F' })
  firmarActa(@Param('id') id: string, @Req() req: ConClaves, @Body() dto: { salvedades?: string }): Promise<Firma13> {
    // `[ICR.13+13.F.S]` Sin `salvedades` es la firma de siempre; con ellas, el servicio exige la clave y el motivo.
    return this.service.firmarActa(id, tieneClaveDeFirma(req), dto?.salvedades);
  }

  /*
    `[ICR.13+13.RC]` Recontar TODO lo de un contador que contó poco: lo decide el supervisor del folio (Edgar,
    2026-12-07). Sin cantidades en la respuesta. El servicio exige además la asignación de supervisor en ESE folio,
    y el modelo decide si la persona califica antes de escribir.
  */
  @SupervisorDelFolioPuede()
  @Post(':id/trece/recuento-completo')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'El supervisor ordena recontar todo lo de un contador que contó pocos renglones (en vez de su muestra) — ICR.13+13' })
  recuentoCompleto(@Param('id') id: string, @Body() dto: { user_id: string }): Promise<{ ordenado: true; user_id: string; motor: 'al_dia' | 'NO_MEDIDO' }> {
    return this.service.ordenarRecuentoCompleto(id, dto?.user_id);
  }

  /*
    `[ICR.RD2]` La hora de corte del reconteo de diferencias (Edgar, 2026-12-14, D33): lo que no se alcanzó a recontar
    pasa a Prevención con su nombre. Las claves abren la ruta como la excepción (el capitán puede no ser supervisor);
    QUIÉN corta (supervisor del folio o capitán), si todo está contado y si ya se cortó lo decide el servicio con el folio
    bloqueado, y el modelo antes de escribir. Sin cantidades en la respuesta.
  */
  @SupervisorDelFolioPuede()
  @Post(':id/trece/reconteo/corte')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)
  @ApiOperation({ summary: 'Hora de corte del reconteo de diferencias: lo no recontado pasa a Prevención — supervisor del folio o capitán; 409 si no aplica — ICR.RD2' })
  cortarReconteo(@Param('id') id: string): Promise<{ cortado: true; en: string; motor: 'al_dia' | 'NO_MEDIDO' }> {
    return this.service.cortarReconteo(id);
  }

  /*
    ⭐ `[ICR.13+13.E14]` La excepción a la regla 5 (Edgar, 2026-12-08: «si no existe más gente disponible, hacer la
    excepción … yo autorizo la excepción»): el supervisor del folio o el capitán autoriza a una persona que contó eso a
    hacer UNA tarea que nadie más puede hacer. Las claves abren la ruta como la de la firma (el capitán puede no ser
    supervisor); QUIÉN autoriza (supervisor del folio o capitán) y si de verdad no hay nadie más lo decide el servicio con
    el folio bloqueado, y el modelo antes de escribir. Sin cantidades en la respuesta.
  */
  @SupervisorDelFolioPuede()
  @Post(':id/trece/recuento/:tareaId/excepcion')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)
  @ApiOperation({
    summary:
      'Autorizar que una persona que contó algo haga SU recuento porque nadie más del equipo puede (excepción a la regla 5). ' +
      'Supervisor del folio o capitán; 409 si la tarea no está pendiente o si todavía hay quien la haga sin excepción — ICR.13+13',
  })
  autorizarExcepcion(@Param('id') id: string, @Param('tareaId') tareaId: string, @Body() dto: AutorizarExcepcion13Dto): Promise<Excepcion13> {
    return this.service.autorizarExcepcion(id, tareaId, dto ?? {});
  }

  // `[ICR.8E.9]` No revela nada: agrega lo que se saltaron en un nivel cerrado, con motivo.
  @SupervisorDelFolioPuede()
  @Post(':id/trece/faltante')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'Agregar un producto que se saltaron en un nivel ya cerrado, con motivo. Si no cuadra, lo recuenta otra persona — ICR.8E.9' })
  agregarFaltante(@Param('id') id: string, @Body() dto: AgregarFaltanteDto): ReturnType<Recuento13Service['agregarFaltante']> {
    return this.service.agregarFaltante(id, dto ?? {});
  }

  // `[ICR.8E.23]` No revela nada: marca un producto con motivo. Hasta que el folio se cierra.
  @SupervisorDelFolioPuede()
  @Post(':id/trece/apartar')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR, Permission.COMMERCIAL_INVENTORY_FIRMAR_ACTA)
  @ApiOperation({ summary: 'Apartar un producto dudoso con motivo (o regresarlo con quitar): el cierre no lo ajusta y pasa a Prevención — ICR.8E.23' })
  apartar(@Param('id') id: string, @Body() dto: { product_id?: string; motivo?: string; quitar?: boolean }): Promise<PorRevisar13['apartados']> {
    return this.service.apartar(id, dto ?? {});
  }

  // `[ICR.13+13.O6.C3]` El supervisor del folio sí puede pedirlo: deja huella, y con ella el modelo ya no le da ese recuento.
  @SupervisorDelFolioPuede()
  @Post(':id/trece/teorico')
  @UseGuards(SupervisorOAsignadoGuard)
  @ClavesDelPanel(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)
  @ApiOperation({ summary: 'El teórico de UN producto. Deja huella antes de responder: quien lo ve ya no lo recuenta (regla 6) — ICR.13+13' })
  teorico(@Param('id') id: string, @Body() dto: { product_id: string; source?: string }): Promise<Teorico13> {
    return this.service.teorico(id, dto?.product_id, dto?.source);
  }
}
