import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../decorators/permissions.decorator';
import { Permission } from '../constants/permissions';
import { RolesGuard } from '../guards/roles.guard';
import { BuzonesAdminService } from './buzones-admin.service';
import type { EstadoBuzones } from './buzones-admin.service';

interface AuthedRequest { user?: { username?: string; full_name?: string } }

/**
 * `[OBS.0.5]` — Desde qué buzón sale el correo de cada quien.
 *
 * Gateado con `USUARIOS_GESTIONAR` y **no con un permiso nuevo**, por la misma razón que `[GX.16]`:
 * lo que se escribe es de quién sale un correo de la organización, y quien ya administra usuarios
 * puede cambiar el rol de una persona, que es más que eso. Un permiso nuevo exigiría migración y
 * re-login para no dar nada que no se tuviera ya (regla 20: una clave sin repartir deja el módulo
 * desplegado y sin producir una fila).
 *
 * ⚠️ Alcance medido el 2026-12-03: **28 de 60 roles** tienen `USUARIOS_GESTIONAR` y lo alcanzan
 * **141 personas** por su rol principal. Es amplio. Acotarlo es una decisión de Edgar y cuesta una
 * migración más un re-login; se deja dicho en vez de resolverlo en silencio.
 */
@ApiTags('admin-buzones')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('admin/buzones')
export class BuzonesAdminController {
  constructor(private readonly svc: BuzonesAdminService) {}

  @Get()
  @RequirePermissions(Permission.USUARIOS_GESTIONAR)
  @ApiOperation({
    summary: '[OBS.0.5] Quién puede firmar su correo y quién no: el resumen, las áreas sin buzón ordenadas por cuánta gente destraban, los buzones puestos y las direcciones disponibles para elegir.',
  })
  estado(): Promise<EstadoBuzones> {
    return this.svc.estado();
  }

  @Post()
  @RequirePermissions(Permission.USUARIOS_GESTIONAR)
  @ApiOperation({ summary: '[OBS.0.5] Asigna (o corrige) el buzón de un área, una sucursal o una persona. Idempotente: reasignar reemplaza.' })
  asignar(
    @Body() body: { scope: 'user' | 'department' | 'warehouse'; scope_key: string; email: string; display_name: string; note?: string },
    @Req() req?: AuthedRequest,
  ): Promise<{ ok: true; id: string }> {
    return this.svc.asignar(body, req?.user?.full_name || req?.user?.username);
  }

  @Delete(':id')
  @RequirePermissions(Permission.USUARIOS_GESTIONAR)
  @ApiOperation({ summary: '[OBS.0.5] Quita un buzón. No borra la fila: la apaga, para que siga explicando el correo de ayer.' })
  quitar(@Param('id') id: string, @Req() req?: AuthedRequest): Promise<{ ok: true }> {
    return this.svc.quitar(id, req?.user?.full_name || req?.user?.username);
  }
}
