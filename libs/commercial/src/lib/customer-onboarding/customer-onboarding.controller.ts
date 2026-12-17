import { Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Permission,
  RequireAnyPermission,
  RequireAuthGuard,
  RequirePermissions,
  RolesGuard,
  TenantContextService,
  isPlatformAdminRole,
} from '@megadulces/platform-core';
import type {
  BandejaAlta,
  CatalogosAlta,
  CodigoPostalAlta,
  BandejaDivergencia,
  BandejaDuplicados,
  ClaveDuplicada,
  CrearSolicitudRespuesta,
  DecidirCreditoBody,
  DecidirDuplicadoBody,
  DecisionDuplicado,
  DocumentoDeSolicitud,
  FijarEscrituraAltaBody,
  LeerDocumentosBody,
  LeerDocumentosRespuesta,
  LigarSolicitudBody,
  PlanAltaKepler,
  RevisionAlta,
  SolicitudAlta,
  SolicitudAltaBody,
  SubirConstanciaBody,
  SubirConstanciaRespuesta,
  TableroEscrituraAlta,
} from '@megadulces/contracts';
import { CustomerOnboardingService, type ActorAlta } from './customer-onboarding.service';

interface UsuarioDeLaPeticion {
  permissions?: Record<string, boolean>;
  roles_frescos?: string[];
  role_name?: string;
}

/**
 * `[ALC.2]` Alta de clientes — `/commercial/customer-onboarding`.
 *
 * Dos llaves (decisión de Francisco, 2026-11-04): `COMMERCIAL_ALTA_CLIENTES` captura, ve y liga;
 * `COMMERCIAL_ALTA_CLIENTES_CREDITO` decide crédito, plazo y descuento. Quien sólo decide crédito
 * también ve la bandeja. Una tercera, `COMMERCIAL_ALTA_CLIENTES_VER` `[ALC.0.6]` (Francisco,
 * 2026-11-06), es sólo consulta: abre las cuatro lecturas (`VER_BANDEJA`) y ninguna escritura —
 * lo fija `customer-onboarding.controller.spec.ts`. El alcance por sucursal lo pone `ScopeService`
 * en el servicio. Una cuarta, `COMMERCIAL_ALTA_CLIENTES_KEPLER` `[ALC.2.8]` (Francisco, 2026-11-07:
 * «ahora no permitimos que todos los usuarios den de alta clientes»), es la ÚNICA que escribe en Kepler.
 */
const VER_BANDEJA = [
  Permission.COMMERCIAL_ALTA_CLIENTES,
  Permission.COMMERCIAL_ALTA_CLIENTES_CREDITO,
  Permission.COMMERCIAL_ALTA_CLIENTES_VER,
] as const;

@ApiTags('commercial-customer-onboarding')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('commercial/customer-onboarding')
export class CustomerOnboardingController {
  constructor(
    private readonly service: CustomerOnboardingService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private actor(req: { user?: UsuarioDeLaPeticion }): ActorAlta {
    const u = req?.user;
    const ctx = this.tenantCtx.get();
    const esAdmin = (u?.roles_frescos ?? []).some((r) => isPlatformAdminRole(r));
    return {
      userId: ctx?.userId ?? null,
      roleName: ctx?.roleName ?? u?.role_name ?? null,
      puedeCredito: esAdmin || u?.permissions?.[Permission.COMMERCIAL_ALTA_CLIENTES_CREDITO] === true,
      puedeKepler: esAdmin || u?.permissions?.[Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER] === true,
      puedeAlta: esAdmin || u?.permissions?.[Permission.COMMERCIAL_ALTA_CLIENTES] === true,
    };
  }

  @Get('catalogs')
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: 'Sucursales de tu alcance y, de la elegida, vendedores, grupos y zonas de Kepler; régimen fiscal del SAT' })
  catalogs(@Query('branch') branch: string, @Query() query: Record<string, unknown>): Promise<CatalogosAlta> {
    return this.service.catalogos(branch, query);
  }

  /**
   * `[ALC.7.3]` Los clientes cuya ficha no dice lo mismo en todas las sucursales. Sólo lee.
   *
   * Pide la llave de escritura en Kepler (`_KEPLER`) porque el trabajo que abre es el dictamen de
   * Crédito y Cobranza: decidir cuál de dos nombres o dos RFC es el bueno. Medido en prod el
   * 2026-12-09: la tienen 9 personas, en los puestos `credito_cobranza` y `superadmin`.
   */
  @Get('divergencia')
  @RequireAnyPermission(Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER)
  @ApiOperation({ summary: 'ALC.7.3 — clientes cuya ficha difiere entre las bases de Kepler, casilla por casilla y con qué sucursal dice cada valor. Derivado del ODS; no escribe nada.' })
  divergenciaDeKepler(@Req() req: { user?: UsuarioDeLaPeticion }): Promise<BandejaDivergencia> {
    return this.service.divergenciaDeKepler(this.actor(req));
  }

  /** `[ALC.6.2]` Los clientes que ya están duplicados en Kepler, derivados del ODS. No fusiona nada. */
  @Get('duplicados')
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: 'ALC.6.2 — grupos de claves de Kepler que comparten un RFC propio, con su saldo y la decisión tomada. Derivado del ODS; no fusiona ni da de baja.' })
  duplicadosDeKepler(@Req() req: { user?: UsuarioDeLaPeticion }): Promise<BandejaDuplicados> {
    return this.service.duplicadosDeKepler(this.actor(req));
  }

  /** `[ALC.6.2]` El movimiento de un grupo, aparte: cuesta ~1.1 s y la lista abre sin él. */
  @Get('duplicados/movimiento')
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: 'ALC.6.2 — última venta y documentos de hasta 10 claves (2 años). Separado de la bandeja porque cuesta ~1.1 s.' })
  movimientoDeGrupo(@Query('claves') claves: string): Promise<ClaveDuplicada[]> {
    return this.service.movimientoDeGrupo(String(claves ?? '').split(',').filter(Boolean));
  }

  /** `[ALC.6.2]` La decisión sobre un grupo: qué clave se conserva y por qué. No toca Kepler. */
  @Put('duplicados')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES)
  @ApiOperation({ summary: 'ALC.6.2 — registra la decisión sobre un grupo de duplicados (revisado / no es duplicado) con la clave que se conserva. NO escribe en Kepler: la baja la hace una persona allá.' })
  decidirDuplicado(@Body() dto: DecidirDuplicadoBody, @Req() req: { user?: UsuarioDeLaPeticion }): Promise<DecisionDuplicado> {
    return this.service.decidirDuplicado(dto, this.actor(req));
  }

  /**
   * `[ALC.5]` El interruptor de la escritura a Kepler, agrupado por zona. Leerlo lo puede quien ve
   * la bandeja (para entender por qué «Dar de alta en Kepler» no se puede); cambiarlo, sólo la
   * llave que escribe.
   */
  @Get('kepler-escritura')
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: 'ALC.5 — qué sucursales escriben clientes en Kepler, por zona (encendida, tope, altas de hoy y qué falta).' })
  tableroEscritura(@Req() req: { user?: UsuarioDeLaPeticion }, @Query() query: Record<string, unknown>): Promise<TableroEscrituraAlta> {
    return this.service.tableroEscritura(this.actor(req), query);
  }

  /** `[ALC.5]` Encender/apagar por zona o por sucursal. Vale en la siguiente alta, sin desplegar. */
  @Put('kepler-escritura')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER)
  @ApiOperation({ summary: 'ALC.5 — enciende o apaga la escritura de clientes a Kepler por zona, por sucursal o por varias. Body: { zonas?, sucursales?, encendida, tope_dia?, nota? }.' })
  fijarEscritura(
    @Body() dto: FijarEscrituraAltaBody,
    @Req() req: { user?: UsuarioDeLaPeticion },
    @Query() query: Record<string, unknown>,
  ): Promise<TableroEscrituraAlta> {
    return this.service.fijarEscritura(dto, this.actor(req), query);
  }

  @Get('postal-code/:cp')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES)
  @ApiOperation({ summary: 'De un código postal: el estado (catálogo del SAT) y cómo escribe Kepler el renglón 2 (sugerencias)' })
  postalCode(@Param('cp') cp: string): Promise<CodigoPostalAlta> {
    return this.service.codigoPostal(cp);
  }

  @Post('constancia')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES)
  @ApiOperation({ summary: 'Lee la Constancia de Situación Fiscal (PDF del SAT), la guarda y prellena la ficha. No crea nada.' })
  constancia(@Body() body: SubirConstanciaBody, @Query() query: Record<string, unknown>): Promise<SubirConstanciaRespuesta> {
    return this.service.subirConstancia(body, query);
  }

  @Post('documentos')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES)
  @ApiOperation({ summary: '[ALC.4] Lee de 1 a 4 archivos del cliente (PDF del SAT sin IA; fotos y capturas con IA si está encendida) y prellena. No crea nada.' })
  leerDocumentos(@Body() body: LeerDocumentosBody, @Query() query: Record<string, unknown>): Promise<LeerDocumentosRespuesta> {
    return this.service.leerDocumentos(body, query);
  }

  @Post('validate')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES)
  @ApiOperation({ summary: 'Revisa una solicitud sin guardarla: hallazgos, duplicados en Kepler y casillas que no caben' })
  validate(@Body() body: SolicitudAltaBody, @Query() query: Record<string, unknown>): Promise<RevisionAlta> {
    return this.service.revisar(body, query);
  }

  @Post()
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES)
  @ApiOperation({ summary: 'Crea la solicitud de alta (de contado → lista para Kepler; con crédito → a Crédito y Cobranza)' })
  create(@Body() body: SolicitudAltaBody, @Query() query: Record<string, unknown>): Promise<CrearSolicitudRespuesta> {
    return this.service.crear(body, query);
  }

  @Get()
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: 'Bandeja de solicitudes de tu alcance, con las fichas de Kepler que ya tienen su RFC' })
  inbox(@Query() query: Record<string, unknown>, @Req() req: { user?: UsuarioDeLaPeticion }): Promise<BandejaAlta> {
    return this.service.bandeja(query, this.actor(req));
  }

  @Get(':id')
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: 'Una solicitud de alta' })
  one(@Param('id') id: string, @Query() query: Record<string, unknown>): Promise<SolicitudAlta> {
    return this.service.una(id, query);
  }

  @Get(':id/constancia')
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: 'Liga temporal (10 min) para ver la constancia guardada' })
  constanciaUrl(@Param('id') id: string, @Query() query: Record<string, unknown>): Promise<{ url: string }> {
    return this.service.urlConstancia(id, query);
  }

  @Get(':id/documentos')
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: '[ALC.4] Ligas temporales (10 min) a los archivos de los que salió la solicitud' })
  documentos(@Param('id') id: string, @Query() query: Record<string, unknown>): Promise<DocumentoDeSolicitud[]> {
    return this.service.documentos(id, query);
  }

  @Post(':id/credit')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES_CREDITO)
  @ApiOperation({ summary: 'Crédito y Cobranza decide crédito, plazo y descuento, con motivo' })
  credit(
    @Param('id') id: string,
    @Body() body: DecidirCreditoBody,
    @Query() query: Record<string, unknown>,
    @Req() req: { user?: UsuarioDeLaPeticion },
  ): Promise<SolicitudAlta> {
    return this.service.decidirCredito(id, body, this.actor(req), query);
  }

  @Get(':id/kepler')
  @RequireAnyPermission(...VER_BANDEJA)
  @ApiOperation({ summary: 'Lo que se escribiría en Kepler (kdud + kdfedir), la clave que seguiría y por qué no se puede escribir todavía. No escribe.' })
  planKepler(@Param('id') id: string, @Query() query: Record<string, unknown>, @Req() req: { user?: UsuarioDeLaPeticion }): Promise<PlanAltaKepler> {
    return this.service.planKepler(id, this.actor(req), query);
  }

  @Post(':id/kepler')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER)
  @ApiOperation({ summary: 'Da de alta al cliente en Kepler: kdud + kdfedir en las 9 sucursales y el concentrador (apagado por default)' })
  writeKepler(@Param('id') id: string, @Query() query: Record<string, unknown>, @Req() req: { user?: UsuarioDeLaPeticion }): Promise<SolicitudAlta> {
    return this.service.escribirEnKepler(id, this.actor(req), query);
  }

  @Post(':id/link')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES)
  @ApiOperation({ summary: 'Liga la solicitud con la clave que le dio Kepler (verifica que exista y que el RFC coincida)' })
  link(@Param('id') id: string, @Body() body: LigarSolicitudBody, @Query() query: Record<string, unknown>): Promise<SolicitudAlta> {
    return this.service.ligar(id, body, query);
  }

  @Post(':id/cancel')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES)
  @ApiOperation({ summary: 'Cancela una solicitud que no se va a dar de alta (con motivo)' })
  cancel(@Param('id') id: string, @Body() body: { motivo?: string }, @Query() query: Record<string, unknown>): Promise<SolicitudAlta> {
    return this.service.cancelar(id, body?.motivo, query);
  }
}
