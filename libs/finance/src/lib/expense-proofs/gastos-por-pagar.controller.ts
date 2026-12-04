import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { GastosPorPagar, PagoDeGastoPedido, PagoDeGastoResultado } from '@megadulces/contracts';
import { GastosPorPagarService } from './gastos-por-pagar.service';
import { PagoDeGastoEnEfectivoService } from './pago-de-gasto.service';

/**
 * `[PGP.252]` **La cola del gasto aplicado que nadie pagó.** Ruta propia: `ExpenseProofsController`
 * ya tiene rutas con parámetro y un segundo controlador bajo su prefijo dependería del orden de
 * registro. Sólo lectura; la escritura del pago es `[PGP.254]` y nace apagada.
 */
@ApiTags('finance-gastos-por-pagar')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/gastos-por-pagar')
export class GastosPorPagarController {
  constructor(private readonly svc: GastosPorPagarService, private readonly pagos: PagoDeGastoEnEfectivoService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_EXPENSES_VER_ALL)
  @ApiOperation({ summary: '[PGP.252] Gastos X-A-10 vivos que ningún documento salda, con su edad, el ritmo de su sucursal y si la Suite podría escribir el pago. Sólo lectura, derivado del ODS.' })
  cola(@Query('dias') dias?: string): Promise<GastosPorPagar> {
    return this.svc.cola({ dias });
  }

  /**
   * ⭐ `[PGP.254]` **Pagar el gasto con el efectivo de la sucursal.** Devuelve 200 con `estado:
   * 'rechazado'` y su motivo en palabras cuando no se puede: un candado cerrado NO es un error del
   * cliente, y un 4xx deja a la pantalla sin el porqué.
   *
   * ⛔ El importe NO viaja en el cuerpo: se lee de Kepler al escribir.
   */
  @Post('pagar')
  @RequirePermissions(Permission.FINANCE_PAYMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PGP.254] Escribe en Kepler el X-D-26 en efectivo (cuenta 0011) de un gasto de la cola. Apagado por default: exige KEPLER_PAGO_ESCRITURA y la sucursal en KEPLER_PAGO_EFECTIVO_SUCURSALES.' })
  pagar(@Body() pedido: PagoDeGastoPedido): Promise<PagoDeGastoResultado> {
    return this.pagos.pagar(pedido);
  }
}
