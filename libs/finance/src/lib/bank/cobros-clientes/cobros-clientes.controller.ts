import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard, todayMx } from '@megadulces/platform-core';
import type {
  CobroAllocationDto, CobrosClientesDto, CobrosDeClienteDto, CuentaCobrosDeCreditoDto, DepositosSinClienteDto, MarcaCobrosDeCreditoDto, PagosPendientesDto, CobrosEscritosPorSuiteDto,
  CobrosSinTimbreDto, RegistroCobroClienteDto,
} from '@megadulces/contracts';

import { CobrosClientesService } from './cobros-clientes.service';
import type { EleccionDeReparto } from './propuesta-cobro';

/** `[CAU.4.5]` La forma del reparto que manda la pantalla; el fondo (cuenta, facturas, saldos, suma) lo decide `repartirCobro`. */
function leerReparto(a: unknown): EleccionDeReparto | null {
  if (a === undefined || a === null) return null;
  const x = a as Partial<CobroAllocationDto>;
  if (typeof x.branch !== 'string' || typeof x.customer !== 'string' || !Array.isArray(x.invoices) || x.invoices.length > 100
    || !x.invoices.every((i) => i && typeof i.docto === 'string' && typeof i.amount === 'number')) {
    throw new BadRequestException('El reparto viene incompleto: sucursal, cliente y, por factura, su folio y su monto');
  }
  return { sucursal: x.branch, cliente: x.customer, facturas: x.invoices.map((i) => ({ docto: i.docto, monto: i.amount })) };
}

/** `[CAU.8.12]` «Sin cliente» mira un mes atrás: Crédito captura en Kepler, en la mitad de los casos, a los dos días. */
const haceUnMes = (hoy: string): string => {
  const x = new Date(`${hoy}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() - 30);
  return x.toISOString().slice(0, 10);
};

const haceUnaSemana = (hoy: string): string => {
  const x = new Date(`${hoy}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() - 7);
  return x.toISOString().slice(0, 10);
};

/**
 * `[CAU.1.4]` — **Los cobros de clientes que el banco prueba** (`finance/bank/cobros-clientes`). Sólo lee: es la semana
 * en sombra (CAU.1.5). Ver = `FINANCE_BANK_VER`, como los demás de Bancos.
 * `[CAU.1.3]` Registrar = `FINANCE_BANK_COBRO_CLIENTE_REGISTRAR` (D4 de CC.38) y el interruptor de la sucursal, que
 * nace apagado. ⛔ `ensayo` habla con el puerto 1801 de la sucursal: sólo fuera de horario.
 * `[CAU.1.6]` Los cobros sin timbre = `FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE` (Crédito y Tesorería).
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('finance/bank/cobros-clientes')
export class CobrosClientesController {
  constructor(private readonly svc: CobrosClientesService) {}

  @Get()
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CAU.1.4] Los depósitos del rango con su propuesta de cobro (cliente, factura exacta, forma de pago) o por qué van a mano, y lo que la persona ya tecleó en Kepler. Sólo lee.' })
  bandeja(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<CobrosClientesDto> {
    const hoy = todayMx();
    return this.svc.bandeja(desde || haceUnaSemana(hoy), hasta || hoy);
  }

  @Get('sin-timbre')
  @RequirePermissions(Permission.FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE)
  @ApiOperation({ summary: '[CAU.1.6] Los cobros que la Suite registró en Kepler y que, a las 48 h, Kepler sigue sin timbrar (ni los canceló). Sólo lee: lo cuenta la campana de Crédito y Tesorería.' })
  sinTimbre(): Promise<CobrosSinTimbreDto> {
    return this.svc.sinTimbre();
  }

  @Get('escritas')
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CAU.1.8] «Escritas por la Suite»: lo que la Suite intentó registrar en Kepler en los últimos días (sola o con clic), con su folio, si Kepler lo timbró o lo canceló, y el tope de hoy. Sólo lee.' })
  escritas(@Query('dias') dias?: string): Promise<CobrosEscritosPorSuiteDto> {
    return this.svc.escritas(dias ? Number(dias) : 30);
  }

  @Get('pendientes')
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CAU.1.7] Los clientes con pagos del banco que Kepler no tiene igual (últimos 30 días), contados por cliente: la lista de Crédito. Sólo lee.' })
  pendientes(): Promise<PagosPendientesDto> {
    return this.svc.pendientes();
  }

  @Get('cliente/:sucursal/:cliente')
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CAU.1.7] Los pagos del banco de UN cliente (últimos 30 días) con la misma propuesta, testigo y registro que la bandeja: el detalle del cliente en Crédito. Sólo lee.' })
  delCliente(@Param('sucursal') sucursal: string, @Param('cliente') cliente: string): Promise<CobrosDeClienteDto> {
    return this.svc.delCliente(sucursal, cliente);
  }

  @Get('sin-cliente')
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CAU.8.12] «Sin cliente»: los depósitos sin clave ni RFC de las cuentas que reciben cobros de crédito, sin ligar ni registrar, con la factura que cuadra por importe y los cobros iguales de Kepler. Sólo lee.' })
  sinCliente(@Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<DepositosSinClienteDto> {
    const hoy = todayMx();
    return this.svc.sinCliente(desde || haceUnMes(hoy), hasta || hoy);
  }

  @Get('cuentas')
  @RequirePermissions(Permission.FINANCE_BANK_VER)
  @ApiOperation({ summary: '[CAU.8.12] Las cuentas del banco con su marca «recibe cobros de crédito» (D-A4), quién la puso y cuándo. Sólo lee.' })
  cuentas(): Promise<CuentaCobrosDeCreditoDto[]> {
    return this.svc.cuentasCobrosDeCredito();
  }

  @Put('cuentas/:id/cobros-de-credito')
  @RequirePermissions(Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR)
  @ApiOperation({ summary: '[CAU.8.12] Crédito pone ({ since: YYYY-MM-DD }) o quita ({ since: null }) la marca «recibe cobros de crédito» de una cuenta (D-A4). Repetirlo deja lo mismo.' })
  marcarCuenta(@Param('id') id: string, @Body() body?: MarcaCobrosDeCreditoDto): Promise<CuentaCobrosDeCreditoDto> {
    if (!body || !('since' in body) || (body.since !== null && typeof body.since !== 'string')) throw new BadRequestException('Falta since: YYYY-MM-DD, o null para quitar la marca');
    return this.svc.marcarCobrosDeCredito(id, body.since);
  }

  @Post(':lineKey/registrar')
  @HttpCode(200)
  @RequirePermissions(Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR)
  @ApiOperation({ summary: '[CAU.1.3] Registra en Kepler el cobro CFDI del depósito (Kepler lo timbra). La propuesta la recalcula el servidor; repetirlo no duplica. Con { ensayo: true } corre los pasos previos sin DocNew. [CAU.4.5] Con { allocation } registra el reparto entre facturas que escogió la persona. [CAU.8.12] En un depósito sin cliente, allocation lleva el cliente que asignó Crédito.' })
  registrar(@Param('lineKey') lineKey: string, @Body() body?: { ensayo?: boolean; allocation?: CobroAllocationDto }): Promise<RegistroCobroClienteDto> {
    return this.svc.registrar(lineKey, body?.ensayo === true, 'clic', leerReparto(body?.allocation));
  }
}
