/**
 * `[CAH.1.2]` — El descuento semanal de caja de ahorro, por la API.
 *
 * Dos verbos y dos llaves (ley 8): `VER` lee lo que se asentaría y no escribe nada; `ASENTAR`
 * escribe en el libro. Se parten a propósito: con una sola clave para los dos, la de escribir
 * arrastra a la de leer y el módulo queda sin poder usarse (lo medido en `[NE.2.6]`).
 *
 * ⭐ `VER` existe antes que la pantalla y no es un lujo: es lo que permite recorrer la cifra
 * hasta su documento (ley 12) y lo que una persona mira ANTES de que el libro escriba.
 *
 * `[CAH.1.3]` agrega el acto que **deshace** una semana, en dos pasos y con dos llaves, porque
 * la base obliga a que lo firmen **dos personas distintas** (`cashbook_autoriza_quien_registra`,
 * B10/B43). Pedir no revierte nada; revertir es la firma. Leer en qué estado está el reverso usa
 * la misma llave `VER`: mirar nunca cuesta un permiso aparte.
 */
import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  AhorradorHttp,
  PadronDeAhorradoresHttp, ResultadoDeReversoHttp, ReversoDeSemanaHttp } from '@megadulces/contracts';
import { CajaDeAhorroService, type BandejaDeSemanas, type ResultadoDeSemana, type SemanaDeAhorro } from './caja-de-ahorro.service';

/** Lo mínimo que hace falta del usuario: su uuid. Lo demás no se mira. */
interface PeticionConUsuario { user?: { id?: string; sub?: string; userId?: string } }

@ApiTags('rh-caja-de-ahorro')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('rh/caja-de-ahorro')
export class CajaDeAhorroController {
  constructor(private readonly svc: CajaDeAhorroService) {}

  @Get('ahorradores')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.1] El padrón: lo que el recibo DESCONTÓ a cada persona. NO escribe. ' +
      '⛔ No es un saldo: nadie registra las entregas del fondo, y el abono al préstamo no es el adeudo.',
  })
  verPadron(): Promise<PadronDeAhorradoresHttp> {
    return this.svc.verPadron();
  }

  @Get('ahorrador/:empleado')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.1] Una persona, con cada movimiento del recibo y su documento. NO escribe.',
  })
  verAhorrador(@Param('empleado') empleado: string): Promise<AhorradorHttp> {
    return this.svc.verAhorrador(empleado);
  }
  @Get('semanas')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.2] Las semanas de la ventana y en qué estado está cada una. NO escribe. ' +
      'Trae también hasta dónde llegó el dato, para que una semana vacía no se lea como «nadie ahorró».',
  })
  verSemanas(@Query('desde') desde?: string): Promise<BandejaDeSemanas> {
    return this.svc.verSemanas(desde);
  }

  @Get('semana/:sabado')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.2] Lo que se asentaría de una semana: asientos, conflictos y totales. NO escribe. ' +
      'La semana se nombra por su SÁBADO (no por period_from, que se solapa).',
  })
  verSemana(@Param('sabado') sabado: string): Promise<SemanaDeAhorro> {
    return this.svc.verSemana(sabado);
  }

  @Post('semana/:sabado/asentar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_ASENTAR)
  @ApiOperation({
    summary: '[CAH.1.2] Asienta la semana en el libro. Entra entera o no entra; repetirlo no duplica. ' +
      'Con un solo conflicto se rechaza (422) y no escribe una sola línea.',
  })
  asentarSemana(@Param('sabado') sabado: string): Promise<ResultadoDeSemana> {
    return this.svc.asentarSemana(sabado);
  }

  @Get('semana/:sabado/reverso')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.3] En qué estado está el reverso de la semana: qué se puede deshacer, qué espera firma ' +
      'y qué ya se deshizo. NO escribe. Dice también QUIÉN pidió la reversa, porque esa persona no puede firmarla.',
  })
  verReverso(@Param('sabado') sabado: string): Promise<ReversoDeSemanaHttp> {
    return this.svc.verReverso(sabado);
  }

  @Post('semana/:sabado/reversa')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_REVERTIR)
  @ApiOperation({
    summary: '[CAH.1.3] PIDE deshacer la semana: deja una solicitud por asiento y NO revierte nada. ' +
      'Exige motivo. Pedirlo dos veces no crea dos solicitudes.',
  })
  pedirReversa(@Param('sabado') sabado: string, @Body() body: { motivo?: string }, @Req() req: PeticionConUsuario): Promise<ResultadoDeReversoHttp> {
    return this.svc.pedirReversaDeSemana(sabado, body?.motivo ?? '', this.usuario(req));
  }

  @Post('semana/:sabado/reversa/autorizar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA)
  @ApiOperation({
    summary: '[CAH.1.3] FIRMA las reversas pedidas: acá sí se escribe el asiento contrario. ' +
      'La base rechaza que firme quien pidió, y entonces no se firma ninguna.',
  })
  autorizarReversa(@Param('sabado') sabado: string, @Req() req: PeticionConUsuario): Promise<ResultadoDeReversoHttp> {
    return this.svc.autorizarReversaDeSemana(sabado, this.usuario(req));
  }

  /** El uuid de quien pide o firma. El servicio decide si alcanza; acá sólo se lee. */
  private usuario(req: PeticionConUsuario): { id?: string } {
    const u = req?.user ?? {};
    return { id: u.id ?? u.sub ?? u.userId };
  }
}
