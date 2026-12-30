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
  PadronDeAhorradoresHttp, ResultadoDeReversoHttp, ReversoDeSemanaHttp,
  PadronDelFondoHttp, ContrasteDeSemanaHttp, ResultadoDelPadronHttp, EstadoDeSocioHttp,
  LibroDeCajaDeAhorroHttp, LibroDelAhorradorHttp,
  BandejaDeEnviosHttp, ResultadoDeEnvioHttp,
  ReglasDelPrestamoHttp, ResultadoDeReglaHttp } from '@megadulces/contracts';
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

  // `[CAH.1.1b]` R1 · EL ENVÍO SEMANAL AL FONDO. La Suite propone la salida del banco y una persona
  // la confirma (D2): nunca se une sola. Deshacerla sigue el mismo carril de pedir y firmar.

  @Get('envios')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.1b] Las semanas registradas y su envío al fondo: el registrado, la salida propuesta del banco ' +
      '(importe exacto del ahorro, días después del pago) o «sin envío». Dice hasta qué día llega el estado de cuenta. NO escribe.',
  })
  verEnvios(): Promise<BandejaDeEnviosHttp> {
    return this.svc.verEnvios();
  }

  @Post('semana/:sabado/envio')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_ASENTAR)
  @ApiOperation({
    summary: '[CAH.1.1b] Registra el envío de la semana contra la salida del banco elegida: el fondo deja de deber lo ' +
      'enviado. Una salida paga UNA semana; repetirlo con el mismo movimiento no duplica. [CAH.1.4f] Si salió menos ' +
      'que el ahorro, la diferencia se descuenta de lo que el fondo le debe a la empresa (nunca más que esa deuda).',
  })
  registrarEnvio(@Param('sabado') sabado: string, @Body() body: { movimiento?: string }, @Req() req: PeticionConUsuario): Promise<ResultadoDeEnvioHttp> {
    return this.svc.registrarEnvio(sabado, body?.movimiento ?? '', this.usuario(req));
  }

  @Post('semana/:sabado/envio/sin-transferencia')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_ASENTAR)
  @ApiOperation({
    summary: '[CAH.1.4f] Registra la semana sin transferencia: lo que el fondo le debe a la empresa por préstamos ' +
      'adelantados cubre todo su ahorro, así que no sale nada del banco y todo se descuenta de esa deuda. Repetirlo no duplica.',
  })
  registrarEnvioSinTransferencia(@Param('sabado') sabado: string, @Req() req: PeticionConUsuario): Promise<ResultadoDeEnvioHttp> {
    return this.svc.registrarEnvioSinTransferencia(sabado, this.usuario(req));
  }

  @Post('semana/:sabado/envio/reversa')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_REVERTIR)
  @ApiOperation({ summary: '[CAH.1.1b] PIDE deshacer el envío de la semana. Exige motivo y NO revierte nada: espera la firma de otra persona.' })
  pedirReversaDeEnvio(@Param('sabado') sabado: string, @Body() body: { motivo?: string }, @Req() req: PeticionConUsuario): Promise<{ semana: string; pedida: boolean }> {
    return this.svc.pedirReversaDeEnvio(sabado, body?.motivo ?? '', this.usuario(req));
  }

  @Post('semana/:sabado/envio/reversa/autorizar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_AUTORIZAR_REVERSA)
  @ApiOperation({ summary: '[CAH.1.1b] FIRMA la reversa pedida del envío. La base rechaza que firme quien pidió.' })
  autorizarReversaDeEnvio(@Param('sabado') sabado: string, @Req() req: PeticionConUsuario): Promise<{ semana: string; autorizada: boolean }> {
    return this.svc.autorizarReversaDeEnvio(sabado, this.usuario(req));
  }


  // ───────────────────────────────────────────────────────────────────────────────────────────
  // `[CAH.1.0a-d]` EL PADRÓN — los cuatro actos que le faltaban al módulo
  // ───────────────────────────────────────────────────────────────────────────────────────────
  //
  // ⭐⭐ Hasta acá, los cuatro verbos que escriben eran de SEMANA: ninguno tocaba a una persona.
  // Una caja de ahorro a la que nadie puede entrar ni salir no es una caja de ahorro. Estos cinco
  // cierran el ciclo (crear, leer, cambiar, dar de baja) sobre la membresía, y ninguno mueve un peso.
  //
  // Una sola llave para los cuatro: son la misma decisión —quién es socio y con qué cuota—, y
  // partirla en cuatro dejaría a una persona sin poder corregir lo que ella misma dio de alta.

  @Get('padron')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.0a] El padrón del FONDO: quién está inscrito, con qué cuota y en qué estado. NO escribe. ' +
      '⛔ No es el mismo que /ahorradores, que sale del recibo. Dice también a cuántos les descuenta el recibo SIN estar inscritos.',
  })
  verPadronDelFondo(): Promise<PadronDelFondoHttp> {
    return this.svc.verPadronDelFondo();
  }

  @Post('padron/inscribir')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PADRON)
  @ApiOperation({
    summary: '[CAH.1.0a] Inscribe a una persona: cuota semanal, desde cuándo y quién autoriza. El número de ahorrador ' +
      'lo asigna el sistema. Abre sus dos cuentas del libro DENTRO del alta. Rechaza a quien no está en la nómina y a quien ya es socio.',
  })
  inscribir(@Body() body: { empleado?: string; desde?: string; cuotaMinor?: string; autoridad?: string }): Promise<ResultadoDelPadronHttp> {
    return this.svc.inscribir({
      empleado: body?.empleado ?? '', desde: body?.desde ?? '',
      cuotaMinor: body?.cuotaMinor ?? '', autoridad: body?.autoridad ?? '',
    });
  }

  @Post('padron/:empleado/cuota')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PADRON)
  @ApiOperation({
    summary: '[CAH.1.0b] Cambia la cuota desde una fecha. Cierra la vigente el día antes: ni hueco ni solape. ' +
      'La semana ya asentada sigue usando la cuota que regía ese día.',
  })
  cambiarCuota(@Param('empleado') empleado: string, @Body() body: { desde?: string; cuotaMinor?: string; autoridad?: string }): Promise<ResultadoDelPadronHttp> {
    return this.svc.cambiarCuotaDeSocio(empleado, {
      desde: body?.desde ?? '', cuotaMinor: body?.cuotaMinor ?? '', autoridad: body?.autoridad ?? '',
    });
  }

  @Post('padron/:empleado/estado')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PADRON)
  @ApiOperation({
    summary: '[CAH.1.0c] Suspende o reanuda. La persona sigue siendo socia y el fondo deja de esperarle descuento. ' +
      'Suspender exige motivo; una semana sin descuento dentro de una suspensión NO se marca.',
  })
  cambiarEstado(@Param('empleado') empleado: string, @Body() body: { desde?: string; estado?: EstadoDeSocioHttp; motivo?: string; autoridad?: string }): Promise<ResultadoDelPadronHttp> {
    return this.svc.cambiarEstadoDeSocio(empleado, {
      desde: body?.desde ?? '', estado: (body?.estado ?? 'activo') as EstadoDeSocioHttp,
      motivo: body?.motivo, autoridad: body?.autoridad ?? '',
    });
  }

  @Post('padron/:empleado/baja')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PADRON)
  @ApiOperation({
    summary: '[CAH.1.0c] Da de baja: cierra la membresía y sus vigencias. Exige motivo. ' +
      '[CAH.1.1c] Abre su liquidación, por entregar en Tesorería (no entrega el dinero).',
  })
  darDeBaja(
    @Param('empleado') empleado: string, @Body() body: { el?: string; motivo?: string },
    @Req() req: { user?: { id?: string; sub?: string; userId?: string } },
  ): Promise<ResultadoDelPadronHttp> {
    const u = req?.user ?? {};
    return this.svc.darDeBajaSocio(empleado, { el: body?.el ?? '', motivo: body?.motivo ?? '' }, undefined, { id: u.id ?? u.sub ?? u.userId });
  }

  @Get('padron/contraste/:sabado')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.0d] ⭐ El recibo como TESTIGO: qué descontó la nómina contra lo que el fondo dictó, esa semana. ' +
      'NO escribe. Lo que cuadra se cuenta y no se lista; lo que no, sale con los dos importes. ' +
      'La marca que más importa es la de quien NO está inscrito: hoy, asentar le abre una cuenta inmutable del libro.',
  })
  contrastarSemana(@Param('sabado') sabado: string): Promise<ContrasteDeSemanaHttp> {
    return this.svc.contrastarSemana(sabado);
  }

  // `[CAH.2.4]` Cuánto lleva cada socio en el LIBRO, con sus tres controles, y de dónde sale cada
  // peso. Sólo leen, con la misma llave `VER`: mirar nunca cuesta un permiso aparte.

  @Get('libro')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.2.4] El libro de la caja de ahorro: lo REGISTRADO de cada socio, el fondo y los tres controles ' +
      '(cuentas contra asientos, suma cero, registrado contra el recibo). NO escribe. ⛔ No es su saldo en el fondo: ' +
      'el libro todavía no ve la entrega, el rendimiento ni el otorgamiento del préstamo. Desde [CAH.1.1b] sí ve el envío al banco.',
  })
  verLibro(): Promise<LibroDeCajaDeAhorroHttp> {
    return this.svc.verLibro();
  }

  @Get('libro/:empleado')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.2.4] Los movimientos de una persona en el libro, con cómo quedó su cuenta después de cada uno, ' +
      'quién deshizo cada semana y por qué, y el recibo del que salió. NO escribe.',
  })
  verLibroDelAhorrador(@Param('empleado') empleado: string): Promise<LibroDelAhorradorHttp> {
    return this.svc.verLibroDelAhorrador(empleado);
  }

  // `[CAH.1.4r]` LAS REGLAS DEL PRÉSTAMO. Mirarlas es la llave de siempre; fijarlas es `REGLAS`,
  // otra autoridad (Dirección). Ninguno de los tres actos otorga un préstamo ni mueve dinero.

  @Get('reglas')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.4r] La tasa de cada plazo (socio y no socio) y el tope por persona, con desde cuándo rige cada una, ' +
      'quién la dictó y lo que falta para poder prestar. NO escribe.',
  })
  verReglas(): Promise<ReglasDelPrestamoHttp> {
    return this.svc.verReglasDelPrestamo();
  }

  @Post('reglas/tasa')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_REGLAS)
  @ApiOperation({
    summary: '[CAH.1.4r] Fija la tasa de un plazo desde una fecha (hoy o después). La que regía se cierra el día antes. ' +
      'Es también como se agrega un plazo. Lo ya prestado conserva su tasa.',
  })
  fijarTasa(
    @Body() body: { condicion?: string; semanas?: number; tasaPct?: string; base?: string; desde?: string; autoridad?: string; referencia?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeReglaHttp> {
    return this.svc.fijarTasaDelPrestamo({
      condicion: body?.condicion ?? '', semanas: Number(body?.semanas), tasaPct: body?.tasaPct ?? '',
      base: body?.base ?? '', desde: body?.desde ?? '', autoridad: body?.autoridad ?? '', referencia: body?.referencia ?? null,
    }, this.usuario(req));
  }

  @Post('reglas/tasa/dejar-de-ofrecer')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_REGLAS)
  @ApiOperation({ summary: '[CAH.1.4r] Deja de ofrecer un plazo desde una fecha: su tasa se cierra el día antes. No borra nada.' })
  dejarDeOfrecer(
    @Body() body: { condicion?: string; semanas?: number; desde?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeReglaHttp> {
    return this.svc.dejarDeOfrecerPlazo({
      condicion: body?.condicion ?? '', semanas: Number(body?.semanas), desde: body?.desde ?? '',
    }, this.usuario(req));
  }

  @Post('reglas/tope')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_REGLAS)
  @ApiOperation({
    summary: '[CAH.1.4r] Fija el tope por persona desde una fecha (hoy o después), en centavos: el importe que se entrega, ' +
      'sin interés ni cargos. El que regía se cierra el día antes. Sin tope vigente la base no deja prestar.',
  })
  fijarTope(
    @Body() body: { maximoMinor?: string; desde?: string; autoridad?: string; referencia?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeReglaHttp> {
    return this.svc.fijarTopeDelPrestamo({
      maximoMinor: body?.maximoMinor ?? '', desde: body?.desde ?? '', autoridad: body?.autoridad ?? '',
      referencia: body?.referencia ?? null,
    }, this.usuario(req));
  }

  @Post('reglas/cierre')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_REGLAS)
  @ApiOperation({
    summary: '[CAH.1.4p] Fija el último sábado con descuento de un ciclo (V16). Si ese año ya tenía cierre, lo corrige ' +
      'mientras ningún préstamo lo use. Ningún préstamo termina después del cierre.',
  })
  fijarCierre(
    @Body() body: { year?: number; ultimoSabado?: string; autoridad?: string; referencia?: string },
    @Req() req: PeticionConUsuario,
  ): Promise<ResultadoDeReglaHttp> {
    return this.svc.fijarCierreDelCiclo({
      year: body?.year, ultimoSabado: body?.ultimoSabado, autoridad: body?.autoridad, referencia: body?.referencia ?? null,
    }, this.usuario(req));
  }

  /** El uuid de quien pide o firma. El servicio decide si alcanza; acá sólo se lee. */
  private usuario(req: PeticionConUsuario): { id?: string } {
    const u = req?.user ?? {};
    return { id: u.id ?? u.sub ?? u.userId };
  }
}
