import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  CancelarOfertaDto, ContactoVisita, CrearOfertaVisitaDto, ElegirHorarioDto, GuardarHorarioDto, HorarioVisitas, HuecosVisita, ListaVisitas,
  OfertaVisita, ReunionGuardada,
} from '@megadulces/contracts';
import { Permission, RequireAnyPermission, RequirePermissions } from '@megadulces/platform-core';
import { quien, type Sesion } from '../supplier-meetings/supplier-meetings.controller';
import { SupplierVisitsService } from './supplier-visits.service';

/**
 * `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp (anexo C §10.25). Con las llaves de Citas, sin llaves
 * nuevas (DC41/DC44): leer con cualquiera de las dos; guardar el horario, ofrecer horarios, marcar el elegido y cancelar,
 * sólo con `COMPRAS_CITAS_AGENDAR`.
 */
@ApiTags('compras-visitas')
@Controller('compras/proveedores/visitas')
export class SupplierVisitsController {
  constructor(private readonly service: SupplierVisitsService) {}

  @Get()
  @RequireAnyPermission(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.13: las ofertas de horarios que esperan respuesta, las últimas cerradas y mi horario de visitas' })
  lista(@Req() req: Sesion): Promise<ListaVisitas> {
    return this.service.lista(quien(req));
  }

  @Get('horario')
  @RequireAnyPermission(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.13: el horario de visitas de una persona (sin user_id, el mío)' })
  horario(@Req() req: Sesion, @Query('user_id') userId?: string): Promise<HorarioVisitas> {
    return this.service.horario(quien(req), userId ?? null);
  }

  @Post('horario')
  @RequirePermissions(Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.13: guardar MI horario de visitas (la lista completa; reemplaza el anterior)' })
  guardarHorario(@Body() dto: GuardarHorarioDto, @Req() req: Sesion): Promise<HorarioVisitas> {
    return this.service.guardarHorario(quien(req), dto);
  }

  @Get('huecos')
  @RequireAnyPermission(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.13: los tres primeros huecos libres de quien recibe, para el tipo de visita' })
  huecos(@Req() req: Sesion, @Query('host') host?: string, @Query('kind') kind?: string): Promise<HuecosVisita> {
    return this.service.huecos(quien(req), host, kind);
  }

  @Get('ejecutivo/:codigo')
  @RequireAnyPermission(Permission.COMPRAS_CITAS_VER, Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.13: el ejecutivo guardado del proveedor y los teléfonos de su ficha en Kepler' })
  contacto(@Param('codigo') codigo: string): Promise<ContactoVisita> {
    return this.service.contacto(codigo);
  }

  @Post()
  @RequirePermissions(Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.13: ofrecer horarios (pidió el proveedor) o pedir visita (Mega Dulces, con motivo)' })
  ofrecer(@Body() dto: CrearOfertaVisitaDto, @Req() req: Sesion): Promise<OfertaVisita> {
    return this.service.ofrecer(quien(req), dto);
  }

  @Post(':id/elegir')
  @RequirePermissions(Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.13: el horario que eligió el ejecutivo; la visita queda agendada en Citas' })
  elegir(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ElegirHorarioDto, @Req() req: Sesion): Promise<ReunionGuardada & { oferta: OfertaVisita }> {
    return this.service.elegir(quien(req), id, dto);
  }

  @Post(':id/cancelar')
  @RequirePermissions(Permission.COMPRAS_CITAS_AGENDAR)
  @ApiOperation({ summary: 'PQ.3.13: la oferta ya no procede, con nota (libera sus horarios)' })
  cancelar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelarOfertaDto, @Req() req: Sesion): Promise<OfertaVisita> {
    return this.service.cancelar(quien(req), id, dto);
  }
}
