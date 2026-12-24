import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  CandidatosTemporada, ConfirmarFechasTemporadaDto, ConfirmarFechasTemporadaRespuesta, DecisionesTemporadaDto,
  DecisionesTemporadaRespuesta, EnCursoTemporada, ProponerAnioTemporadasDto, ProponerAnioTemporadasRespuesta, TemporadasVista,
} from '@megadulces/contracts';
import { Permission, RequireAnyPermission, RequirePermissions } from '@megadulces/platform-core';
import { TemporadasService } from './temporadas.service';

interface Sesion {
  user?: { sub?: string; username?: string };
}

/**
 * `[PQ.94]` Compras › Temporadas. Plan `FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md` §19.8–§19.11.
 * Leer con `COMPRAS_TEMPORADAS_VER` o `_GESTIONAR` (quien decide también lee: la ruta de la pantalla acepta
 * las dos, `landing-guards.spec` NO REBOTE); proponer o confirmar fechas y decidir productos sólo con
 * `COMPRAS_TEMPORADAS_GESTIONAR` (D35: Compras, Mercadotecnia y Dirección). Es la ÚNICA puerta que escribe la
 * temporada de un producto.
 */
@ApiTags('compras-temporadas')
@Controller('compras/temporadas')
export class TemporadasController {
  constructor(private readonly service: TemporadasService) {}

  @Get()
  @RequireAnyPermission(Permission.COMPRAS_TEMPORADAS_VER, Permission.COMPRAS_TEMPORADAS_GESTIONAR)
  @ApiOperation({ summary: 'PQ.94: calendario de temporadas (fechas por año, propuesta o confirmada, y cuántos productos lleva cada una)' })
  temporadas(): Promise<TemporadasVista> {
    return this.service.temporadas();
  }

  @Get('fechas/:id/candidatos')
  @RequireAnyPermission(Permission.COMPRAS_TEMPORADAS_VER, Permission.COMPRAS_TEMPORADAS_GESTIONAR)
  @ApiOperation({ summary: 'PQ.94: productos que la venta propone para una temporada-año, con la decisión vigente de cada uno' })
  candidatos(@Param('id', ParseUUIDPipe) id: string): Promise<CandidatosTemporada> {
    return this.service.candidatos(id);
  }

  @Get('fechas/:id/en-curso')
  @RequireAnyPermission(Permission.COMPRAS_TEMPORADAS_VER, Permission.COMPRAS_TEMPORADAS_GESTIONAR)
  @ApiOperation({ summary: 'PQ.97: «En curso» — las luces de la temporada que se está vendiendo (falta, sobra, remate, movible y por decidir), por producto y sucursal; sólo lee, se guarda 10 min' })
  enCurso(@Param('id', ParseUUIDPipe) id: string): Promise<EnCursoTemporada> {
    return this.service.enCurso(id);
  }

  @Post('proponer')
  @RequirePermissions(Permission.COMPRAS_TEMPORADAS_GESTIONAR)
  @ApiOperation({ summary: 'PQ.99.2: proponer las fechas de un año (el en curso o el siguiente) copiando las del último año anterior de cada temporada; repetir no duplica' })
  proponer(@Body() dto: ProponerAnioTemporadasDto, @Req() req: Sesion): Promise<ProponerAnioTemporadasRespuesta> {
    return this.service.proponerAnio({ userId: String(req?.user?.sub ?? ''), username: req?.user?.username ?? null }, dto);
  }

  @Post(':id/decisiones')
  @RequirePermissions(Permission.COMPRAS_TEMPORADAS_GESTIONAR)
  @ApiOperation({ summary: 'PQ.94: confirmar o descartar productos de una temporada, por lote (respuesta parcial: guardadas y fallidas con motivo)' })
  decidir(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionesTemporadaDto, @Req() req: Sesion): Promise<DecisionesTemporadaRespuesta> {
    return this.service.decidir({ userId: String(req?.user?.sub ?? ''), username: req?.user?.username ?? null }, id, dto);
  }

  @Post('fechas/:id/confirmar')
  @RequirePermissions(Permission.COMPRAS_TEMPORADAS_GESTIONAR)
  @ApiOperation({ summary: 'PQ.94: confirmar (y ajustar) las fechas de una temporada-año' })
  confirmarFechas(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmarFechasTemporadaDto, @Req() req: Sesion): Promise<ConfirmarFechasTemporadaRespuesta> {
    return this.service.confirmarFechas({ userId: String(req?.user?.sub ?? ''), username: req?.user?.username ?? null }, id, dto);
  }
}
