import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Knex } from 'knex';
import type { Freshness } from '@megadulces/contracts';
import { composeFreshness, evalInput, FRESHNESS_UNKNOWN, Permission, RequirePermissions, RolesGuard, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { clientesDeCaja, type ClienteDeCaja } from './pos-clientes';

/**
 * `generated_at` dice cuándo contestó el servidor; `freshness`, de cuándo es lo que viene de Kepler: las fichas de
 * `kepler_ods.kdud` (con ellas se decide en qué sucursales existe el cliente y si la clave es de otra persona).
 */
export interface ClientesDeCajaRespuesta { clientes: ClienteDeCaja[]; generated_at: string; freshness: Freshness }

/**
 * La edad de las fichas: el último empuje de `kdud` en `kepler_ods._sync_status` (el patrón de CANON.7.13). Sin renglón
 * sale `unknown`, nunca fresca. ⚠️ `last_push_at` marca el último empuje CON cambios: un maestro de clientes quieto se ve
 * viejo aunque el carril esté sano; 26 h sin un cliente nuevo o cambiado en nueve sucursales ya es raro.
 */
async function frescuraFichas(trx: Knex.Transaction): Promise<Freshness> {
  try {
    // En un SAVEPOINT: si la lectura falla, no aborta la transacción de la lista.
    const r: { rows: Array<{ last_push_at: unknown }> } = await trx.transaction((sp: Knex.Transaction) => sp.raw(
      `SELECT last_push_at FROM kepler_ods._sync_status WHERE table_name = 'kdud'`));
    return composeFreshness([evalInput('kepler_ods.kdud', 'Fichas de clientes en Kepler (ODS)', r.rows[0]?.last_push_at ?? null, 26)]);
  } catch {
    return FRESHNESS_UNKNOWN;
  }
}

@Injectable()
export class PosClientesService {
  constructor(private readonly tk: TenantKnexService, private readonly ctx: TenantContextService) {}

  async listar(): Promise<ClientesDeCajaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const { clientes, freshness } = await this.tk.run(tenantId, async (trx) => ({
      clientes: await clientesDeCaja(trx, tenantId),
      freshness: await frescuraFichas(trx),
    }));
    return { clientes, generated_at: new Date().toISOString(), freshness };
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
  @ApiOperation({ summary: 'Clientes ligados a Kepler que la caja puede poner en un ticket', description: 'Clave, nombre, nombre comercial, RFC y en qué bases de Kepler existe su ficha con el mismo RFC; con la edad de las fichas de Kepler.' })
  listar(): Promise<ClientesDeCajaRespuesta> {
    return this.service.listar();
  }
}
