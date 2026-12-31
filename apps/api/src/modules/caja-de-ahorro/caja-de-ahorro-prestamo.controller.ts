/**
 * `[CAH.1.4p]` — Pedir un préstamo de caja de ahorro, por la API.
 *
 * Mirar y cotizar usan la llave de siempre (`VER`): no escriben. Pedir y cancelar lo pedido son
 * `PRESTAMO_PEDIR`. Autorizar es `PRESTAMO_AUTORIZAR` (`[CAH.1.4a]`); entregar, ligar al banco y marcar
 * vencidos es `PRESTAMO_ENTREGAR` (`[CAH.1.4b]`), de una tercera persona (R2). Ver lo que se cobra por
 * nómina y dar por saldado es `PRESTAMO_COBRAR` (`[CAH.1.4d]`). La caja de efectivo de la caja de ahorro
 * (cobrar el cheque, entregar en efectivo, devolver y arquear) es también `PRESTAMO_ENTREGAR`, de Tesorería;
 * el testigo necesita `HR_CAJA_AHORRO_TESTIGO`, que revisa el servidor contra la base (`[CAH.1.4e]`).
 */
import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  BandejaDeAbonosHttp, BandejaDeEntregaHttp, BandejaDePrestamosHttp, CotizacionDePrestamoHttp, ParaPedirPrestamoHttp, ResultadoDeAutorizacionHttp,
  ResultadoDeAbonosHttp, ResultadoDeEntregaHttp, ResultadoDePrestamoHttp,
} from '@megadulces/contracts';
import { CajaDeAhorroPrestamoService } from './caja-de-ahorro-prestamo.service';
import { CajaDeAhorroPrestamoAutorizarService } from './caja-de-ahorro-prestamo-autorizar.service';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { CajaDeAhorroPrestamoEfectivoService } from './caja-de-ahorro-prestamo-efectivo.service';

interface PeticionConUsuario { user?: { id?: string; sub?: string; userId?: string } }

@ApiTags('rh-caja-de-ahorro')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('rh/caja-de-ahorro/prestamos')
export class CajaDeAhorroPrestamoController {
  constructor(
    private readonly svc: CajaDeAhorroPrestamoService,
    private readonly autorizacion: CajaDeAhorroPrestamoAutorizarService,
    private readonly entrega: CajaDeAhorroPrestamoEntregarService,
    private readonly abonos: CajaDeAhorroPrestamoAbonosService,
    private readonly efectivo: CajaDeAhorroPrestamoEfectivoService,
  ) {}

  @Get('para-pedir')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.4p] Lo que hace falta para pedir un préstamo: plazos y tasas vigentes, tope, cierre del ciclo, ' +
      'quién trabaja hoy aquí (y si es socio o ya debe) y los préstamos por autorizar. NO escribe.',
  })
  paraPedir(@Req() req: PeticionConUsuario): Promise<ParaPedirPrestamoHttp> {
    return this.svc.paraPedir(this.usuario(req));
  }

  @Post('cotizar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({ summary: '[CAH.1.4p] Lo que costaría un préstamo, o por qué no se puede pedir. NO escribe.' })
  cotizar(@Body() body: { empleado?: string; aval?: string; importeMinor?: string; semanas?: number; primerAbono?: string }): Promise<CotizacionDePrestamoHttp> {
    return this.svc.cotizar(body ?? {});
  }

  @Post()
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_PEDIR)
  @ApiOperation({
    summary: '[CAH.1.4p] Pide un préstamo: queda por autorizar, con el aval firmado. NO entrega dinero. ' +
      'Repetir con el mismo clientUuid devuelve el mismo préstamo.',
  })
  pedir(
    @Body() body: { clientUuid?: string; empleado?: string; aval?: string; importeMinor?: string; semanas?: number; primerAbono?: string; firmaAval?: string; totalAceptadoMinor?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDePrestamoHttp> {
    return this.svc.pedir(body ?? {}, this.usuario(req));
  }

  @Get('bandeja')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR)
  @ApiOperation({
    summary: '[CAH.1.4a] Lo que espera autorización (el más viejo primero), lo autorizado sin entregar (el que vence ' +
      'primero) y lo que hay en el fondo según el libro de la Suite. NO escribe.',
  })
  bandeja(@Req() req: PeticionConUsuario): Promise<BandejaDePrestamosHttp> {
    return this.autorizacion.bandeja(this.usuario(req));
  }

  @Post(':folio/autorizar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR)
  @ApiOperation({ summary: '[CAH.1.4a] Autoriza un préstamo si el fondo alcanza. Compromete el dinero hasta que vence; NO lo entrega.' })
  autorizar(@Param('folio') folio: string, @Req() req: PeticionConUsuario): Promise<ResultadoDeAutorizacionHttp> {
    return this.autorizacion.autorizar(folio, this.usuario(req));
  }

  @Post(':folio/rechazar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_AUTORIZAR)
  @ApiOperation({ summary: '[CAH.1.4a] No autoriza un préstamo, con motivo: queda cancelado. No borra nada.' })
  rechazar(
    @Param('folio') folio: string,
    @Body() body: { motivo?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeAutorizacionHttp> {
    return this.autorizacion.rechazar(folio, body?.motivo, this.usuario(req));
  }

  @Get('entregas')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({
    summary: '[CAH.1.4b] Lo autorizado por entregar (el que vence primero), lo vencido sin entregar y las transferencias ' +
      'que todavía no se ligan con el banco, con los movimientos que las pueden ser. NO escribe.',
  })
  entregas(@Req() req: PeticionConUsuario): Promise<BandejaDeEntregaHttp> {
    return this.entrega.bandeja(this.usuario(req));
  }

  @Post(':folio/entregar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.4b] Marca la transferencia de un préstamo autorizado: de qué cuenta de la empresa salió y su referencia del banco.' })
  entregar(
    @Param('folio') folio: string,
    @Body() body: { cuentaId?: string; referencia?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeEntregaHttp> {
    return this.entrega.entregar(folio, body ?? {}, this.usuario(req));
  }

  @Post(':folio/ligar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.4b] Liga la transferencia de un préstamo entregado con su movimiento del estado de cuenta. Una vez, y no cambia.' })
  ligar(
    @Param('folio') folio: string,
    @Body() body: { movimientoId?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeEntregaHttp> {
    return this.entrega.ligar(folio, body?.movimientoId, this.usuario(req));
  }

  /** `[CAH.1.8]` Ruta de dos segmentos que no choca con `:folio/ligar` (Nest resuelve en el orden en que se declaran). */
  @Post('transferencias/confirmar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.8] Liga la transferencia de una baja o de un socio en el cierre con su movimiento del estado de cuenta. Una vez, y no cambia.' })
  confirmarTransferencia(
    @Body() body: { clave?: string; movimientoId?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeEntregaHttp> {
    return this.entrega.ligarLiquidacion(body?.clave, body?.movimientoId, this.usuario(req));
  }

  @Post(':folio/vencer')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.4b] Marca vencido un préstamo cuya autorización caducó sin entregarse. No salió dinero.' })
  vencer(@Param('folio') folio: string, @Req() req: PeticionConUsuario): Promise<ResultadoDeEntregaHttp> {
    return this.entrega.vencer(folio, this.usuario(req));
  }

  @Post('efectivo/cheque')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.4e] Cobra un cheque de la cuenta de la empresa por exactamente lo que suman los préstamos escogidos; el efectivo entra a la caja de la caja de ahorro, contado por pieza.' })
  cobrarCheque(
    @Body() body: { clave?: string; folios?: string[]; cuentaId?: string; referencia?: string; piezas?: Record<string, number> },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeEntregaHttp> {
    return this.efectivo.cobrarCheque(body ?? {}, this.usuario(req));
  }

  @Post(':folio/entregar-efectivo')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.4e] Entrega un préstamo autorizado en efectivo desde la caja de la caja de ahorro: motivo, conteo por pieza, firma de quien recibe y testigo con su firma.' })
  entregarEnEfectivo(
    @Param('folio') folio: string,
    @Body() body: { motivo?: string; piezas?: Record<string, number>; firmaDeQuienRecibe?: string; testigoId?: string; firmaDelTestigo?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeEntregaHttp> {
    return this.efectivo.entregarEnEfectivo(folio, body ?? {}, this.usuario(req));
  }

  @Post('efectivo/entrega')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.7] Entrega en efectivo, desde la caja de la caja de ahorro, la liquidación de una baja o lo de un socio en el cierre: motivo, conteo por pieza, firma de quien recibe y testigo con su firma.' })
  entregarLiquidacionEnEfectivo(
    @Body() body: { clave?: string; motivo?: string; piezas?: Record<string, number>; firmaDeQuienRecibe?: string; testigoId?: string; firmaDelTestigo?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeEntregaHttp> {
    return this.efectivo.entregarLiquidacionEnEfectivo(body ?? {}, this.usuario(req));
  }

  @Post('efectivo/devolucion')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.4e] Regresa al banco el efectivo de la caja de la caja de ahorro que no se entregó, contado, con la ficha del depósito.' })
  devolverAlBanco(
    @Body() body: { clave?: string; folios?: string[]; cuentaId?: string; referencia?: string; piezas?: Record<string, number> },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeEntregaHttp> {
    return this.efectivo.devolver(body ?? {}, this.usuario(req));
  }

  @Post('efectivo/arqueo')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_ENTREGAR)
  @ApiOperation({ summary: '[CAH.1.4e] Arquea la caja de la caja de ahorro: a ciegas, con testigo. Si no cuadra, el libro abre un hallazgo.' })
  arquear(
    @Body() body: { clave?: string; piezas?: Record<string, number>; testigoId?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeEntregaHttp> {
    return this.efectivo.arquear(body ?? {}, this.usuario(req));
  }

  @Get('abonos')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_COBRAR)
  @ApiOperation({
    summary: '[CAH.1.4d] Los abonos que Nóminas captura la semana pedida (por omisión, la de hoy) y cada préstamo que se ' +
      'está cobrando contra lo que el recibo cobró, semana por semana. NO escribe.',
  })
  abonosDeLaSemana(@Query('semana') semana: string | undefined, @Req() req: PeticionConUsuario): Promise<BandejaDeAbonosHttp> {
    return this.abonos.bandeja(semana, this.usuario(req));
  }

  @Post(':folio/saldar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_COBRAR)
  @ApiOperation({ summary: '[CAH.1.4d] Da por saldado un préstamo cuyo total ya cobró el recibo. Repetirlo no cambia nada.' })
  saldar(@Param('folio') folio: string, @Req() req: PeticionConUsuario): Promise<ResultadoDeAbonosHttp> {
    return this.abonos.saldar(folio, this.usuario(req));
  }

  @Post(':folio/cancelar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PRESTAMO_PEDIR)
  @ApiOperation({ summary: '[CAH.1.4p] Cancela, con motivo, un préstamo que todavía no se autoriza. No borra nada.' })
  cancelar(
    @Param('folio') folio: string,
    @Body() body: { motivo?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDePrestamoHttp> {
    return this.svc.cancelar(folio, body?.motivo, this.usuario(req));
  }

  private usuario(req: PeticionConUsuario): { id?: string } {
    const u = req?.user ?? {};
    return { id: u.id ?? u.sub ?? u.userId };
  }
}
