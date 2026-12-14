import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { clientesDeCaja, type ClienteDeCaja } from './pos-clientes';

export interface ClientesDeCajaRespuesta { clientes: ClienteDeCaja[]; generated_at: string }

@Injectable()
export class PosClientesService {
  constructor(private readonly tk: TenantKnexService, private readonly ctx: TenantContextService) {}

  async listar(): Promise<ClientesDeCajaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const clientes = await this.tk.run(tenantId, (trx) => clientesDeCaja(trx, tenantId));
    return { clientes, generated_at: new Date().toISOString() };
  }
}

/**
 * `[PDV.CLI]` — La lista de clientes registrados para la caja. La pide quien opera la caja (`STORE_POS_LIBRO_SUBIR`: cajera,
 * auxiliar, piso, encargada), no la llave de Alta de clientes: ésa abre la bandeja entera, con dirección, teléfono y
 * crédito. Todos los clientes, de todas las sucursales: un cliente compra donde le queda (decisión de Edgar). La caja la
 * guarda para vender sin red.
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/customers')
export class PosClientesController {
  constructor(private readonly service: PosClientesService) {}

  @Get()
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'Clientes ligados a Kepler que la caja puede poner en un ticket', description: 'Clave, nombre, nombre comercial, RFC y en qué bases de Kepler existe su ficha con el mismo RFC.' })
  listar(): Promise<ClientesDeCajaRespuesta> {
    return this.service.listar();
  }
}
