import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RequireAuthGuard, RolesGuard } from '@megadulces/platform-core';
import type { IdentityProgress } from '@megadulces/contracts';
import { IdentityProgressService } from './identity-progress.service';

/**
 * `[ALC.10.4.1]` La identidad del catálogo de clientes — `/commercial/customer-identity`.
 *
 * Pide la misma llave que «Fichas que no coinciden» (`[ALC.7.3]`): el avance es la portada de ese
 * trabajo, y lo que abre es el dictamen de Crédito y Cobranza, no una consulta de mostrador.
 */
@ApiTags('commercial-customer-identity')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('commercial/customer-identity')
export class IdentityProgressController {
  constructor(private readonly service: IdentityProgressService) {}

  @Get('progress')
  @RequirePermissions(Permission.COMMERCIAL_ALTA_CLIENTES_KEPLER)
  @ApiOperation({ summary: 'ALC.10.4.1 — claves de cliente activas (90 días) ya resueltas y pendientes, por grupo y contra la meta vigente. Derivado; no escribe nada.' })
  progress(): Promise<IdentityProgress> {
    return this.service.progress();
  }
}
