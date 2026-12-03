import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { HrDocumentoNuevo, HrExpedientePersonaDto } from '@megadulces/contracts';
import { HrExpedientePersonaService } from './expediente-persona.service';

/**
 * `[AU.45]` El expediente de una persona de la Suite, para su ficha en Personas.
 * ⛔ Datos personales: llaves PROPIAS (`HR_EXPEDIENTE_*`), no las de Personas ni las de Reclutamiento. Nacen sin
 * repartir: sólo las pasan los roles de plataforma hasta que se decida a quién.
 */
@ApiTags('hr')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('hr/people')
export class HrExpedientePersonaController {
  constructor(private readonly expediente: HrExpedientePersonaService) {}

  @Get(':userId/expediente')
  @RequireAnyPermission(Permission.HR_EXPEDIENTE_VER, Permission.HR_EXPEDIENTE_GESTIONAR)
  @ApiOperation({ summary: 'RH — [AU.45] el expediente de una persona: 12 casilleros, sus documentos (URL firmada 10 min) y lo que le falta.' })
  ver(@Param('userId', new ParseUUIDPipe()) userId: string): Promise<HrExpedientePersonaDto> {
    return this.expediente.expediente(userId);
  }

  @Post(':userId/expediente/documents')
  @RequirePermissions(Permission.HR_EXPEDIENTE_GESTIONAR)
  @ApiOperation({ summary: 'RH — [AU.45] subir un documento al expediente de una persona (bucket privado; PDF o imagen, máx. 10 MB).' })
  subir(@Param('userId', new ParseUUIDPipe()) userId: string, @Body() b: HrDocumentoNuevo): Promise<HrExpedientePersonaDto> {
    return this.expediente.subir(userId, b);
  }

  @Post(':userId/expediente/documents/retire')
  @RequirePermissions(Permission.HR_EXPEDIENTE_GESTIONAR)
  @ApiOperation({ summary: 'RH — [AU.45] retirar un documento del expediente (con motivo). No se borra.' })
  retirar(@Param('userId', new ParseUUIDPipe()) userId: string, @Body() b: { llave?: string; reason?: string }): Promise<HrExpedientePersonaDto> {
    return this.expediente.retirar(userId, b);
  }
}
