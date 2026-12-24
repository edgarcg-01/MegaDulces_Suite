import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiConsumes } from '@nestjs/swagger';
import { RolesGuard, RequirePermissions, RequireAnyPermission, Permission, SkipTenantTx } from '@megadulces/platform-core';
import { MAX_ARCHIVO_MKT_BYTES } from '../commercial-promo-agreements/promo-agreements.archivo';
import { SupplierPlansService } from './supplier-plans.service';
// Sólo tipos: con emitDecoratorMetadata + isolatedModules un tipo en una firma decorada va como `import type` (TS1272).
import type { ArchivoSubidoPlan, UsuarioPlan } from './supplier-plans.service';
import type { AjusteAgregarDto } from './supplier-plans.reglas';

/** La forma del request autenticado: la misma que en Acuerdos (el id viaja en `sub`, `[MKT.59]`). */
interface AuthedRequest {
  user?: {
    permissions?: Record<string, boolean> | string[];
    sub?: string;
    id?: string;
    username?: string;
  };
}

function quien(req: AuthedRequest): UsuarioPlan {
  return { id: req?.user?.sub ?? req?.user?.id, username: req?.user?.username };
}

/** ¿Ve el dinero? Sólo quien gestiona Acuerdos (D40). El mapa viaja como objeto; se acepta también la lista. */
function verMontos(req: AuthedRequest): boolean {
  const p = req?.user?.permissions;
  if (!p) return false;
  if (Array.isArray(p)) return p.includes(Permission.MKT_AGREEMENTS_GESTIONAR);
  return p[Permission.MKT_AGREEMENTS_GESTIONAR] === true;
}

/**
 * `[PAM.1.7]` R1.3 — El plan del proveedor (ficha R1.3 de `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`).
 *
 *  · **Ver**: quien ve Acuerdos abre la bandeja y el detalle; sin la llave de gestionar recibe conteos y
 *    porcentajes, sin montos, sin la lista de acuerdos y sin la evidencia del proveedor. Eso lo decide el servicio
 *    con un booleano que sale de aquí: filtrarlo en la pantalla dejaría el monto viajando en el JSON.
 *  · **Capturar** el borrador y subir la evidencia: quien gestiona Acuerdos (las auxiliares).
 *  · **Comprometer, ajustar, cerrar y cancelar**: sólo la jefatura, con `MKT_SUPPLIER_PLANS_AUTORIZAR` (D48).
 */
@ApiTags('commercial-supplier-plans')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/supplier-plans')
export class SupplierPlansController {
  constructor(private readonly service: SupplierPlansService) {}

  // ── LECTURA ── las rutas fijas van antes de `:id`, o se leerían como un id.

  @Get()
  @RequireAnyPermission(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: '[PAM.1.7] Los planes del año (?year=2027): cada plan con su avance, la tira del año y los acuerdos del plan sin renglón',
    description: 'Con la llave de gestionar Acuerdos, el dinero en centavos antes de IVA (`money`); sin ella, conteos y porcentajes.',
  })
  listar(@Req() req: AuthedRequest, @Query('year') year: string): ReturnType<SupplierPlansService['listar']> {
    return this.service.listar(year, verMontos(req));
  }

  @Get('catalogs')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PAM.1.7] Las listas para capturar un renglón: activaciones, temporadas, campañas, canales y tipos de apoyo' })
  catalogos(): ReturnType<SupplierPlansService['catalogos']> {
    return this.service.catalogos();
  }

  @Get('files/:fileId/url')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PAM.1.7] URL firmada (10 min) para abrir una evidencia del plan' })
  urlEvidencia(@Param('fileId', ParseUUIDPipe) fileId: string): ReturnType<SupplierPlansService['urlEvidencia']> {
    return this.service.urlEvidencia(fileId);
  }

  @Get(':id')
  @RequireAnyPermission(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PAM.1.7] El plan: renglones por mes con su avance; acuerdos, montos y evidencia sólo con la llave de gestionar' })
  obtener(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string): ReturnType<SupplierPlansService['obtener']> {
    return this.service.obtener(id, verMontos(req));
  }

  // ── EL BORRADOR (quien gestiona Acuerdos) ─────────────────────────────────────────────────────

  @Post()
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({ summary: '[PAM.1.7] Abrir el plan de un proveedor para un año; si ya hay uno vigente, devuelve ése (created: false)' })
  crear(@Req() req: AuthedRequest, @Body() dto: { supplier_id?: string; plan_year?: number }): ReturnType<SupplierPlansService['crearPlan']> {
    return this.service.crearPlan(dto ?? {}, quien(req));
  }

  @Put(':id/lines')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  @ApiOperation({
    summary: '[PAM.1.7] Guardar el borrador entero: { version, lines }',
    description: 'Agrega, cambia y quita renglones de una vez. Si otra persona guardó antes, 409 «recarga»; si un renglón no pasa, no se guarda ninguno.',
  })
  guardarRenglones(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { version?: number; lines?: unknown[] },
  ): ReturnType<SupplierPlansService['guardarRenglones']> {
    return this.service.guardarRenglones(id, body ?? {}, quien(req));
  }

  @Post(':id/files')
  @RequirePermissions(Permission.MKT_AGREEMENTS_GESTIONAR)
  // La subida al almacén puede tardar: sin la transacción automática, la conexión no queda ociosa mientras sube.
  @SkipTenantTx()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ARCHIVO_MKT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: '[PAM.1.7] Subir UNA evidencia del plan (file + kind: aceptacion · ajuste, y line_id y note opcionales)' })
  subirEvidencia(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: ArchivoSubidoPlan | undefined,
    @Body() body: { kind?: string; line_id?: string; note?: string },
  ): ReturnType<SupplierPlansService['subirEvidencia']> {
    return this.service.subirEvidencia(id, file, body ?? {}, quien(req));
  }

  // ── LA JEFATURA (D48) ────────────────────────────────────────────────────────────────────────

  @Post(':id/commit')
  @RequirePermissions(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR)
  @ApiOperation({ summary: '[PAM.1.7] Marcar comprometido: con al menos un renglón y la aceptación del proveedor; repetirlo no cambia quién ni cuándo' })
  comprometer(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string): ReturnType<SupplierPlansService['comprometer']> {
    return this.service.comprometer(id, quien(req));
  }

  @Post(':id/adjustments')
  @RequirePermissions(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR)
  @ApiOperation({ summary: '[PAM.1.7] Ajuste: agregar un renglón a un plan comprometido, con motivo y llave de idempotencia (D47)' })
  agregarEnAjuste(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AjusteAgregarDto,
  ): ReturnType<SupplierPlansService['agregarEnAjuste']> {
    return this.service.agregarEnAjuste(id, body, quien(req));
  }

  @Post(':id/lines/:lineId/cancel')
  @RequirePermissions(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR)
  @ApiOperation({ summary: '[PAM.1.7] Ajuste: cancelar un renglón sin acuerdos firmados, con motivo (D47)' })
  cancelarRenglon(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() body: { reason?: string },
  ): ReturnType<SupplierPlansService['cancelarRenglon']> {
    return this.service.cancelarRenglon(id, lineId, body ?? {}, quien(req));
  }

  @Post(':id/close')
  @RequirePermissions(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR)
  @ApiOperation({ summary: '[PAM.1.7] Cerrar el plan cuando terminó su año (desde el 1 de febrero siguiente)' })
  cerrar(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string): ReturnType<SupplierPlansService['cerrar']> {
    return this.service.cerrar(id, quien(req));
  }

  @Post(':id/cancel')
  @RequirePermissions(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR)
  @ApiOperation({ summary: '[PAM.1.7] Cancelar el plan, con motivo y sin acuerdos firmados; deja libre el lugar del proveedor y el año' })
  cancelar(
    @Req() req: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { reason?: string },
  ): ReturnType<SupplierPlansService['cancelar']> {
    return this.service.cancelar(id, body ?? {}, quien(req));
  }
}
