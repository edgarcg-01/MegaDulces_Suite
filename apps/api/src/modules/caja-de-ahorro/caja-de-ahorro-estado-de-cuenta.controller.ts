/**
 * `[CAH.1.6]` El estado de cuenta del ahorrador: lo que ve Servicios al Personal (con sesión) y lo que
 * abre el socio en su teléfono (la liga, sin sesión).
 */
import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Permission, Public, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { EstadoDeCuentaHttp, EstadoDeCuentaRhHttp, LigaDelEstadoDeCuentaHttp } from '@megadulces/contracts';
import { CajaDeAhorroEstadoDeCuentaService } from './caja-de-ahorro-estado-de-cuenta.service';

interface PeticionConUsuario { user?: { id?: string; sub?: string; userId?: string }; headers?: Record<string, string | string[] | undefined> }

@ApiTags('rh-caja-de-ahorro')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('rh/caja-de-ahorro/estado-de-cuenta')
export class CajaDeAhorroEstadoDeCuentaController {
  constructor(private readonly svc: CajaDeAhorroEstadoDeCuentaService) {}

  @Get(':empleado')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({ summary: '[CAH.1.6] El estado de cuenta de un socio (ahorro, préstamos y de quién es aval) y su liga viva. NO escribe.' })
  ver(@Param('empleado') empleado: string): Promise<EstadoDeCuentaRhHttp> {
    return this.svc.ver(empleado);
  }

  @Post(':empleado/liga')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PADRON)
  @ApiOperation({ summary: '[CAH.1.6] Genera la liga personal del estado de cuenta (30 días) y revoca la anterior. El token se ve una sola vez.' })
  generar(@Param('empleado') empleado: string, @Req() req: PeticionConUsuario): Promise<LigaDelEstadoDeCuentaHttp> {
    const o = req?.headers?.['origin'];
    return this.svc.generarLiga(empleado, this.usuario(req), Array.isArray(o) ? o[0] : o);
  }

  @Post(':empleado/liga/revocar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_PADRON)
  @ApiOperation({ summary: '[CAH.1.6] Revoca la liga viva del socio, con motivo.' })
  revocar(@Param('empleado') empleado: string, @Body() body: { motivo?: string }, @Req() req: PeticionConUsuario): Promise<{ hecho: true }> {
    return this.svc.revocarLiga(empleado, body?.motivo, this.usuario(req));
  }

  private usuario(req: PeticionConUsuario): { id?: string } {
    const u = req?.user ?? {};
    return { id: u.id ?? u.sub ?? u.userId };
  }
}

/**
 * La página PÚBLICA del estado de cuenta: sin sesión, la autoriza sólo el token de la liga. Límite por IP
 * holgado (una tienda entera comparte una IP), como «Mi semana». La pantalla (`/mi-caja-de-ahorro/:token`)
 * está en `RUTAS_PUBLICAS`: el `authInterceptor` no le pega sesión.
 */
@ApiTags('rh-caja-de-ahorro-public')
@Controller('caja-de-ahorro/estado-de-cuenta')
export class CajaDeAhorroEstadoDeCuentaPublicoController {
  constructor(private readonly svc: CajaDeAhorroEstadoDeCuentaService) {}

  @Public()
  @Throttle({ medium: { limit: 30, ttl: 10_000 }, long: { limit: 300, ttl: 600_000 } })
  @Get(':token')
  @HttpCode(200)
  @ApiOperation({ summary: '[CAH.1.6] El estado de cuenta del socio por su liga. Sólo lectura (cuenta las veces que se abre).' })
  publico(@Param('token') token: string): Promise<EstadoDeCuentaHttp> {
    return this.svc.publico(token);
  }
}
