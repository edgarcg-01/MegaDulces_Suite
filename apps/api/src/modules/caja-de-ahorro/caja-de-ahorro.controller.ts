/**
 * `[CAH.1.2]` — El descuento semanal de caja de ahorro, por la API.
 *
 * Dos verbos y dos llaves (ley 8): `VER` lee lo que se asentaría y no escribe nada; `ASENTAR`
 * escribe en el libro. Se parten a propósito: con una sola clave para los dos, la de escribir
 * arrastra a la de leer y el módulo queda sin poder usarse (lo medido en `[NE.2.6]`).
 *
 * ⭐ `VER` existe antes que la pantalla y no es un lujo: es lo que permite recorrer la cifra
 * hasta su documento (ley 12) y lo que una persona mira ANTES de que el libro escriba.
 */
import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import { CajaDeAhorroService, type ResultadoDeSemana, type SemanaDeAhorro } from './caja-de-ahorro.service';

@ApiTags('rh-caja-de-ahorro')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('rh/caja-de-ahorro')
export class CajaDeAhorroController {
  constructor(private readonly svc: CajaDeAhorroService) {}

  @Get('semana/:sabado')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_VER)
  @ApiOperation({
    summary: '[CAH.1.2] Lo que se asentaría de una semana: asientos, conflictos y totales. NO escribe. ' +
      'La semana se nombra por su SÁBADO (no por period_from, que se solapa).',
  })
  verSemana(@Param('sabado') sabado: string): Promise<SemanaDeAhorro> {
    return this.svc.verSemana(sabado);
  }

  @Post('semana/:sabado/asentar')
  @RequirePermissions(Permission.HR_CAJA_AHORRO_ASENTAR)
  @ApiOperation({
    summary: '[CAH.1.2] Asienta la semana en el libro. Entra entera o no entra; repetirlo no duplica. ' +
      'Con un solo conflicto se rechaza (422) y no escribe una sola línea.',
  })
  asentarSemana(@Param('sabado') sabado: string): Promise<ResultadoDeSemana> {
    return this.svc.asentarSemana(sabado);
  }
}
