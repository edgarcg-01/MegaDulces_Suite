import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAnyPermission, RequirePermissions, RolesGuard, SinGodMode, SkipTenantTx } from '@megadulces/platform-core';
import { PRODUCT_PRICE_EVIDENCE_MAX_BYTES } from '@megadulces/contracts';
import { ProductPriceChangesService, type ArchivoDeEvidencia } from './product-price-changes.service';
// Sólo tipos: con emitDecoratorMetadata + isolatedModules un tipo en una firma decorada va como `import type` (TS1272).
import type {
  DecideProductPriceChangeDto,
  ProductPriceChangeActionResultDto,
  ProductPriceChangeDetailDto,
  ProductPriceChangeListDto,
  ProductPriceChangeListQuery,
  ProductPriceChangePlanDto,
  ProductPriceEvidenceDto,
  ProductPriceReviewListDto,
  ProductPriceStateDto,
  ProposeProductPriceChangeDto,
} from '@megadulces/contracts';

interface ConPermisos {
  user?: { permissions?: Record<string, boolean> | string[] };
}

/** El mapa de permisos fresco que deja `RolesGuard` en el request (objeto `{CLAVE: true}` o, por si acaso, lista). */
function tiene(req: ConPermisos, clave: Permission): boolean {
  const p = req?.user?.permissions;
  if (!p) return false;
  return Array.isArray(p) ? p.includes(clave) : p[clave] === true;
}

/**
 * `[CPK.1.3]` — Proponer y decidir el cambio de costo o precio de un producto (R1 C2). Ver el servicio.
 *
 * ⭐ Las escrituras van con `@SinGodMode()` (precedente `[ICR.M27]`): el god-mode de plataforma deja pasar a los 7
 * `superadmin` (medido en prod el 2026-12-21: sistemas y jefaturas de zona) y D4 nombra quién propone (Compras) y
 * quién aprueba (Jefe de Compras, Dirección, Jefe de Mercadotecnia). Aquí manda la clave repartida; sólo `superoot`, la
 * llave de emergencia, conserva el atajo. Leer sí entra por god-mode: Sistemas necesita ver para dar soporte.
 */
@ApiTags('commercial-product-price-changes')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/product-price-changes')
export class ProductPriceChangesController {
  constructor(private readonly service: ProductPriceChangesService) {}

  @Get()
  @RequireAnyPermission(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)
  @ApiOperation({ summary: 'La cola de cambios de costo y precio, con el conteo real por estado' })
  listar(@Query() q: ProductPriceChangeListQuery): Promise<ProductPriceChangeListDto> {
    return this.service.listar(q);
  }

  // Va ANTES de `@Get(':id')`: Nest registra en orden y `product` se leería como un id.
  @Get('product/:code')
  @RequireAnyPermission(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)
  @ApiOperation({
    summary: 'La ficha, la lista y los tramos del producto en cada base de Kepler (ODS), para proponer',
    description: 'Dice qué bases faltan, qué casillas no coinciden entre bases y si ya hay un cambio activo.',
  })
  estado(@Param('code') code: string): Promise<ProductPriceStateDto> {
    return this.service.estado(code);
  }

  // También antes de `@Get(':id')`.
  @Get('review')
  @RequireAnyPermission(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)
  @ApiOperation({ summary: 'Precios por revisar: suelto más barato que por la unidad mayor, o sin redondeo por un costo nuevo' })
  porRevisar(): Promise<ProductPriceReviewListDto> {
    return this.service.porRevisar();
  }

  @Post('preview')
  @RequireAnyPermission(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)
  @ApiOperation({ summary: 'El plan casilla por casilla, sin guardar nada, y si se puede proponer (y por qué no)' })
  vistaPrevia(@Body() dto: ProposeProductPriceChangeDto): Promise<ProductPriceChangePlanDto> {
    return this.service.vistaPrevia(dto);
  }

  @Post()
  @SinGodMode()
  @RequirePermissions(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER)
  @ApiOperation({
    summary: 'Proponer un cambio de costo, o de markup y precios',
    description: 'Proponer dos veces lo mismo devuelve el que ya estaba. La ficha única (price_sheet) pide la huella de su vista previa. Markup, precio y volumen por separado ya no se proponen. Un costo de lista con su evidencia se aplica sin segunda firma (D4). En R1 no escribe en Kepler.',
  })
  proponer(@Body() dto: ProposeProductPriceChangeDto): Promise<ProductPriceChangeActionResultDto> {
    return this.service.proponer(dto);
  }

  /**
   * `[CPK.1.4]` La lista o la factura del proveedor, antes de proponer. Sin la transacción automática: la subida al
   * almacenamiento puede tardar y no toca la base (patrón de `[MKT.38]`). El límite del interceptor deja pasar un poco
   * más que el del servicio, para que el rechazo llegue con su mensaje y no como un 413 sin palabras.
   */
  @Post('evidence')
  @SinGodMode()
  @RequirePermissions(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER)
  @SkipTenantTx()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PRODUCT_PRICE_EVIDENCE_MAX_BYTES + 1, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Subir la lista o la factura del proveedor (PDF o imagen, hasta 10 MB); devuelve la llave para proponer' })
  subirEvidencia(@UploadedFile() file: ArchivoDeEvidencia | undefined): Promise<ProductPriceEvidenceDto> {
    return this.service.subirEvidencia(file);
  }

  @Get(':id')
  @RequireAnyPermission(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)
  @ApiOperation({ summary: 'El cambio con su plan por base y su historia (quién, cuándo y por qué)' })
  detalle(@Param('id', ParseUUIDPipe) id: string): Promise<ProductPriceChangeDetailDto> {
    return this.service.detalle(id);
  }

  @Post(':id/approve')
  @SinGodMode()
  @RequirePermissions(Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)
  @ApiOperation({ summary: 'Aprobar (otra persona que la que propuso). Si Kepler cambió desde que se propuso, se vence' })
  aprobar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideProductPriceChangeDto): Promise<ProductPriceChangeActionResultDto> {
    return this.service.aprobar(id, dto);
  }

  @Post(':id/reject')
  @SinGodMode()
  @RequirePermissions(Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)
  @ApiOperation({ summary: 'Rechazar con motivo (otra persona que la que propuso)' })
  rechazar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideProductPriceChangeDto): Promise<ProductPriceChangeActionResultDto> {
    return this.service.rechazar(id, dto);
  }

  @Post(':id/cancel')
  @SinGodMode()
  @RequireAnyPermission(Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR)
  @ApiOperation({ summary: 'Cancelar con motivo: quien lo propuso, o quien puede aprobar' })
  cancelar(@Req() req: ConPermisos, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideProductPriceChangeDto): Promise<ProductPriceChangeActionResultDto> {
    return this.service.cancelar(id, dto, tiene(req, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR));
  }
}
