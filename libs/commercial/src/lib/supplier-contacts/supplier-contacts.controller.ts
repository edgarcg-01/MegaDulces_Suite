import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ContactosDelProveedor, GuardarContactoDto } from '@megadulces/contracts';
import { Permission, RequireAnyPermission, RequirePermissions } from '@megadulces/platform-core';
import { quien, type Sesion } from '../supplier-meetings/supplier-meetings.controller';
import { SupplierContactsService } from './supplier-contacts.service';

/**
 * `[PQ.3.32]` Compras › Proveedores › la ficha del proveedor: sus contactos por papel (anexo C §10.27). Sin llaves nuevas
 * (DC67): leer con las de Citas, como la ficha de Revisión; corregir con `COMPRAS_CITAS_AGENDAR`. Finanzas sigue
 * corrigiendo la cobranza desde el aviso de pago (`FINANCE_PAYMENTS_GESTIONAR`), que escribe en el mismo directorio.
 */
@ApiTags('compras-contactos-proveedor')
@Controller('compras/proveedores/contactos')
export class SupplierContactsController {
  constructor(private readonly service: SupplierContactsService) {}

  @Get(':codigo')
  @RequireAnyPermission(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.32: los contactos del proveedor por papel (ejecutivo, cobranza, Mercadotecnia, gerente) y lo que trae Kepler' })
  leer(@Param('codigo') codigo: string): Promise<ContactosDelProveedor> {
    return this.service.leer(codigo);
  }

  @Put(':codigo/:papel')
  @RequirePermissions(Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.32: corregir el contacto de un papel (nombre, correo, WhatsApp; los tres vacíos lo quitan)' })
  guardar(@Param('codigo') codigo: string, @Param('papel') papel: string, @Body() dto: GuardarContactoDto, @Req() req: Sesion): Promise<ContactosDelProveedor> {
    return this.service.guardar(quien(req), codigo, papel, dto);
  }
}
