import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Freshness } from '@megadulces/contracts';
import { composeFreshness, evalInput, Permission, RequirePermissions, RolesGuard, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { CelularDeCliente } from '@megadulces/contracts/pos/protocolo-caja';
import { celularesDeCaja, clientesDeCaja, type ClienteDeCaja } from './pos-clientes';

/**
 * `generated_at` dice cuándo contestó el servidor; `freshness`, de cuándo es la lista. `[PDV.AUT]` AUT.4: sale sólo de
 * Alta de clientes, una tabla de la Suite leída en esta misma consulta, así que el dato es de este momento (ya no depende
 * de cuándo empujó Kepler sus fichas).
 */
export interface ClientesDeCajaRespuesta { clientes: ClienteDeCaja[]; generated_at: string; freshness: Freshness }

/** F5 por celular: la huella de cada celular de los clientes de la caja (nunca el número), con el cliente al que pertenece. */
export interface CelularesDeCajaRespuesta { celulares: CelularDeCliente[]; generated_at: string; data_as_of: string }

@Injectable()
export class PosClientesService {
  constructor(private readonly tk: TenantKnexService, private readonly ctx: TenantContextService) {}

  async listar(): Promise<ClientesDeCajaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const clientes = await this.tk.run(tenantId, (trx) => clientesDeCaja(trx, tenantId));
    const leido = new Date().toISOString();
    return {
      clientes, generated_at: leido,
      freshness: composeFreshness([evalInput('commercial.customer_onboarding_requests', 'Clientes registrados en Alta de clientes', leido, 24)]),
    };
  }

  /** Las huellas se ligan a la MISMA lista que baja la caja, leída en la misma transacción. */
  async celulares(): Promise<CelularesDeCajaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const celulares = await this.tk.run(tenantId, async (trx) => celularesDeCaja(trx, tenantId, await clientesDeCaja(trx, tenantId)));
    const leido = new Date().toISOString();
    return { celulares, generated_at: leido, data_as_of: leido };
  }
}

/**
 * `[PDV.CLI]` — La lista de clientes registrados para la caja (sin Kepler desde AUT.4). La pide quien opera la caja (`STORE_POS_LIBRO_SUBIR`: cajera,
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
  @ApiOperation({ summary: 'Clientes registrados que la caja puede poner en un ticket', description: 'De Alta de clientes, sin Kepler: los ligados (una vez por clave) y los que esperan su clave (clave null). Identificador del alta, clave, nombre, nombre comercial y RFC.' })
  listar(): Promise<ClientesDeCajaRespuesta> {
    return this.service.listar();
  }

  @Get('phone-prints')
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'La huella de cada celular de los clientes de la caja, para buscarlos por celular (F5)', description: 'SHA-256 de «celular-v1:» + los 10 dígitos, de los teléfonos 1 a 3 de la ficha de Alta de clientes, con el id del cliente de la caja al que pertenece. Nunca el número: la cajera no ve teléfonos.' })
  celulares(): Promise<CelularesDeCajaRespuesta> {
    return this.service.celulares();
  }
}
