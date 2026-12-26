import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { isPlatformAdminRole, Permission, RequireAnyPermission, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type {
  BuscarProductoParaSalidaResponse,
  CajasEnBodegaResponse,
  CancelarSalidaDeBodegaRequest,
  RegistrarSalidaDeBodegaRequest,
  RegistrarSalidaDeBodegaResponse,
  RegistrarSalidaDeCajaRequest,
  SalidaDeBodega,
  SalidasDelDiaResponse,
  SucursalesDeSalidaResponse,
} from '@megadulces/contracts';
import { SalidasDeBodegaService } from './salidas-de-bodega.service';

/** El request ya pasó por el RolesGuard, que deja los permisos FRESCOS de la base (no los del token). */
interface ConPermisos {
  user?: { roles_frescos?: string[]; permissions?: Record<string, boolean> };
}

/**
 * `[SDB.1]` Salidas de bodega (fase SDB): el almacenista registra lo que saca de la bodega para
 * surtir el piso y el gerente lo consulta. Dos llaves (D3): registrar (y cancelar) y ver. Sólo control: nada de
 * esto mueve existencia ni escribe en Kepler. El alcance por sucursal lo aplica el servicio.
 */
@ApiTags('commercial-bodega-exits')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/bodega-exits')
export class SalidasDeBodegaController {
  constructor(private readonly service: SalidasDeBodegaService) {}

  @Get('branches')
  @RequireAnyPermission(Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR, Permission.ALMACEN_SALIDAS_BODEGA_VER)
  @ApiOperation({ summary: 'Las sucursales donde la persona puede ver las salidas de bodega, y si además puede registrarlas.' })
  sucursales(@Req() req: ConPermisos): Promise<SucursalesDeSalidaResponse> {
    const registra = (req?.user?.roles_frescos ?? []).some((r) => isPlatformAdminRole(r)) || req?.user?.permissions?.[Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR] === true;
    return this.service.sucursales(registra);
  }

  @Get('products')
  @RequirePermissions(Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR)
  @ApiOperation({ summary: 'Busca un producto de la sucursal por código escaneado, SKU o nombre, con las unidades en que se puede sacar.' })
  productos(@Query('sucursal') sucursal: string, @Query('q') q: string): Promise<BuscarProductoParaSalidaResponse> {
    return this.service.buscarProducto(sucursal, q);
  }

  @Get('boxes')
  @RequireAnyPermission(Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR, Permission.ALMACEN_SALIDAS_BODEGA_VER)
  @ApiOperation({ summary: '[SDB.5] Las cajas con etiqueta de un producto que siguen en la bodega, juntas por caducidad (la más vieja primero).' })
  enBodega(@Query('sucursal') sucursal: string, @Query('sku') sku: string): Promise<CajasEnBodegaResponse> {
    return this.service.enBodega(sucursal, sku);
  }

  @Get()
  @RequireAnyPermission(Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR, Permission.ALMACEN_SALIDAS_BODEGA_VER)
  @ApiOperation({ summary: 'Lo que salió de la bodega ese día en la sucursal, lo más reciente primero. Con tope.' })
  delDia(@Query('sucursal') sucursal: string, @Query('dia') dia?: string): Promise<SalidasDelDiaResponse> {
    return this.service.delDia(sucursal, dia);
  }

  @Post()
  @HttpCode(200)
  @RequirePermissions(Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR)
  @ApiOperation({ summary: 'Registra una salida de bodega. Repetir el envío con la misma llave no duplica.' })
  registrar(@Body() body: RegistrarSalidaDeBodegaRequest): Promise<RegistrarSalidaDeBodegaResponse> {
    return this.service.registrar(body);
  }

  @Post('box')
  @HttpCode(200)
  @RequirePermissions(Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR)
  @ApiOperation({ summary: '[SDB.4] Registra la salida de UNA caja por el número de su etiqueta; la caducidad y las piezas salen de la caja. Una caja sale una vez. [SDB.5] Si en bodega hay una más vieja del mismo producto, contesta 409 HAY_UNA_MAS_VIEJA salvo con skip_older.' })
  registrarCaja(@Body() body: RegistrarSalidaDeCajaRequest): Promise<RegistrarSalidaDeBodegaResponse> {
    return this.service.registrarCaja(body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions(Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR)
  @ApiOperation({ summary: 'Cancela una salida registrada por error, con su motivo. No se borra.' })
  cancelar(@Param('id') id: string, @Body() body: CancelarSalidaDeBodegaRequest): Promise<SalidaDeBodega> {
    return this.service.cancelar(id, body?.motivo);
  }
}
