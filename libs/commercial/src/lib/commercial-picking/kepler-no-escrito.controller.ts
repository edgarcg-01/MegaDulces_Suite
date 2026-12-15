import { Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequireAuthGuard, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { KeplerNoEscritoResponse, KeplerReintentoResponse } from '@megadulces/contracts';

import { KeplerNoEscritoService } from './kepler-no-escrito.service';

/**
 * `[GP.12.3]` La bandeja de lo que la Suite no pudo escribir en Kepler, arriba de «Por capturar en Kepler»
 * (`/almacen/pedidos-por-capturar`). Verla es `ALMACEN_PEDIDOS_VER` (la de Facturación) o la de reintentar: quien
 * reintenta tiene que ver qué. Reintentar va con su clave propia (ley 8) y nunca escribe nada nuevo.
 */
@ApiTags('reparto-surtido')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('reparto/surtido/por-capturar/no-escrito')
export class KeplerNoEscritoController {
  constructor(private readonly service: KeplerNoEscritoService) {}

  @Get()
  @RequireAnyPermission(Permission.ALMACEN_PEDIDOS_VER, Permission.ALMACEN_KEPLER_REINTENTAR)
  @ApiOperation({ summary: 'Lo que la Suite no pudo escribir en Kepler (SURTIDO, CHECADO, EMBARCADO) y sus interruptores.' })
  listar(): Promise<KeplerNoEscritoResponse> {
    return this.service.listar();
  }

  @Post(':etapa/:id/reintentar')
  @HttpCode(200)
  // [GP.12.3] Clave propia del acto (ley 8): ver es lectura; reintentar vuelve a escribir en Kepler.
  @RequirePermissions(Permission.ALMACEN_KEPLER_REINTENTAR)
  @ApiOperation({ summary: 'Vuelve a la fila un rechazado o en duda (idempotente) y dispara la pasada de su etapa.' })
  reintentar(@Param('etapa') etapa: string, @Param('id') id: string): Promise<KeplerReintentoResponse> {
    return this.service.reintentar(etapa, id);
  }
}
