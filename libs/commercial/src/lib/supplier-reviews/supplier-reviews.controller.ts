import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FichaDeVenta, FichaRevision, FijarPeriodicidadDto, ListaRevision, PeriodicidadGuardada } from '@megadulces/contracts';
import { Permission, RequireAnyPermission, RequirePermissions } from '@megadulces/platform-core';
import { quien, type Sesion } from '../supplier-meetings/supplier-meetings.controller';
import { SupplierReviewsService } from './supplier-reviews.service';

/**
 * `[PQ.3.9]` Compras › Proveedores › Revisión (anexo C §10.21). Sin llaves nuevas: leer con las de Citas (DC41; agendar
 * la revisión ES agendar una cita); fijar la periodicidad con la del ciclo del Calendario (DC10: la gerencia de compras).
 */
@ApiTags('compras-revision')
@Controller('compras/proveedores/revision')
export class SupplierReviewsController {
  constructor(private readonly service: SupplierReviewsService) {}

  @Get()
  @RequireAnyPermission(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.9: los proveedores con su periodicidad y cómo van en su periodo (lo que falta primero)' })
  lista(): Promise<ListaRevision> {
    return this.service.lista();
  }

  @Get(':codigo')
  @RequireAnyPermission(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.9: la ficha del lado proveedor (compra, reuniones, acuerdos, plazo, cartera, surtido); lo no medido, declarado' })
  ficha(@Param('codigo') codigo: string): Promise<FichaRevision> {
    return this.service.ficha(codigo);
  }

  @Get(':codigo/venta')
  @RequireAnyPermission(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.30: la ficha del lado venta (venta y margen por categoría, share y pisos, sin el U-D-12; canal y clientes declarados)' })
  venta(@Param('codigo') codigo: string): Promise<FichaDeVenta> {
    return this.service.venta(codigo);
  }

  @Put(':codigo/periodicidad')
  @RequirePermissions(Permission.COMPRAS_CALENDARIO_CICLO)
  @ApiOperation({ summary: 'PQ.3.9: fijar la periodicidad de la revisión de negocio de un proveedor (null = vuelve a mandar el peso)' })
  fijar(@Param('codigo') codigo: string, @Body() dto: FijarPeriodicidadDto, @Req() req: Sesion): Promise<PeriodicidadGuardada> {
    return this.service.fijar(quien(req), codigo, dto);
  }
}
