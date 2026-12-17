import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RolesGuard, isPlatformAdminRole } from '@megadulces/platform-core';
import type {
  ClienteDeKepler, DepositosIdentificadosDto, DepositosPorIdentificarDto, DepositosPorImporteDto, DeshacerIdentificacionDto, IdentificarDepositosDto, PasarDepositosDto,
  ResultadoDeDeshacerDto, ResultadoDeIdentificarDto,
} from '@megadulces/contracts';

import { colasDe } from './depositos-por-identificar.armador';
import { DepositosPorIdentificarService, type Quien } from './depositos-por-identificar.service';

const { FINANCE_BANK_IDENTIFICAR_TIENDAS: TIENDAS, FINANCE_BANK_IDENTIFICAR_CLIENTES: CLIENTES, FINANCE_BANK_IDENTIFICAR_RESTO: RESTO } = Permission;

interface Peticion {
  user?: { id?: string; sub?: string; full_name?: string; username?: string; permissions?: Record<string, boolean>; roles_frescos?: string[] };
}
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** De la sesión ya revisada por `RolesGuard` (permisos y roles frescos), no de lo que mande la pantalla. */
export function quienEs(req: Peticion): Quien {
  const u = req.user ?? {};
  const admin = (u.roles_frescos ?? []).some((r) => isPlatformAdminRole(r));
  const tiene = (p: Permission): boolean => admin || u.permissions?.[p] === true;
  const id = u.id ?? u.sub ?? '';
  return {
    id: UUID.test(id) ? id : null, nombre: u.full_name || u.username || 'Sin nombre',
    colas: colasDe({ tiendas: tiene(TIENDAS), clientes: tiene(CLIENTES), resto: tiene(RESTO) }),
  };
}

/**
 * `[CSU.51]` R1 — **Depósitos por identificar** (`finance/bank/deposit-identification`). Una llave por lista (D10): la gestora,
 * las sucursales; telemarketing y Crédito, los clientes; Tesorería, todas. ⛔ Nadie ve aquí el saldo de una cuenta, y nada se
 * escribe en Kepler.
 */
@ApiTags('finance-bank')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@RequireAnyPermission(TIENDAS, CLIENTES, RESTO)
@Controller('finance/bank/deposit-identification')
export class DepositosPorIdentificarController {
  constructor(private readonly svc: DepositosPorIdentificarService) {}

  @Get()
  @ApiOperation({ summary: '[CSU.51] Los depósitos del banco que nadie ha identificado, de una de las listas de quien pregunta.' })
  lista(@Req() req: Peticion, @Query('queue') cola?: string, @Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<DepositosPorIdentificarDto> {
    return this.svc.lista(quienEs(req), { cola, desde, hasta });
  }

  @Get('identified')
  @ApiOperation({ summary: '[CSU.51] Los depósitos ya identificados de sus listas: de quién son, cómo se supo y si Kepler dice lo mismo.' })
  identificados(@Req() req: Peticion, @Query('date_from') desde?: string, @Query('date_to') hasta?: string): Promise<DepositosIdentificadosDto> {
    return this.svc.identificados(quienEs(req), { desde, hasta });
  }

  @Get('search')
  @RequireAnyPermission(CLIENTES, RESTO)
  @ApiOperation({ summary: '[CSU.51] Los depósitos sin identificar con ese importe exacto que están en otra lista.' })
  porImporte(@Req() req: Peticion, @Query('amount') importe?: string): Promise<DepositosPorImporteDto> {
    return this.svc.porImporte(quienEs(req), importe);
  }

  @Get('customers')
  @RequireAnyPermission(CLIENTES, RESTO)
  @ApiOperation({ summary: '[CSU.51] Clientes de Kepler por nombre o clave, en todas las sucursales (hasta 20).' })
  clientes(@Query('q') q?: string): Promise<ClienteDeKepler[]> {
    return this.svc.clientes(q);
  }

  @Post('identify')
  @HttpCode(200)
  @ApiOperation({ summary: '[CSU.51] Dice de quién son uno o varios depósitos, o corrige uno. Contesta cuáles se guardaron y cuáles no, con su razón.' })
  identificar(@Req() req: Peticion, @Body() dto: IdentificarDepositosDto): Promise<ResultadoDeIdentificarDto> {
    return this.svc.identificar(quienEs(req), dto);
  }

  @Post('pass')
  @HttpCode(200)
  @ApiOperation({ summary: '[CSU.51] Pasa depósitos a la lista de otra área, con una nota.' })
  pasar(@Req() req: Peticion, @Body() dto: PasarDepositosDto): Promise<ResultadoDeIdentificarDto> {
    return this.svc.pasar(quienEs(req), dto);
  }

  @Post('undo')
  @HttpCode(200)
  @ApiOperation({ summary: '[CSU.51] Deshace un clic completo, o sólo algunos de sus depósitos.' })
  deshacer(@Req() req: Peticion, @Body() dto: DeshacerIdentificacionDto): Promise<ResultadoDeDeshacerDto> {
    return this.svc.deshacer(quienEs(req), dto);
  }
}
