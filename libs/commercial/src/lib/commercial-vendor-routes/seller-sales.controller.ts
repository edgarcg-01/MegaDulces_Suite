import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permission, RequireAuthGuard, RequirePermissions, RolesGuard } from '@megadulces/platform-core';
import type { SellerSalesProductsResponse, SellerSalesResponse } from '@megadulces/contracts';
import { SellerSalesService } from './seller-sales.service';

/** `[MCP.92]` «Mi venta»: sólo la de quien está en sesión. `period` con nombre, o `custom` con `from` y `to`. */
@ApiTags('vendor-my-sales')
@ApiBearerAuth()
@UseGuards(RequireAuthGuard, RolesGuard)
@Controller('vendor/my-sales')
export class SellerSalesController {
  constructor(private readonly service: SellerSalesService) {}

  @Get()
  @RequirePermissions(Permission.VENDOR_APP_ACCESS)
  @ApiOperation({ summary: 'Mi venta: lo cobrado en Kepler, contra la meta y contra lo que levanté' })
  sales(@Query('period') period?: string, @Query('from') from?: string, @Query('to') to?: string): Promise<SellerSalesResponse> {
    return this.service.sales(period, from, to);
  }

  @Get('products')
  @RequirePermissions(Permission.VENDOR_APP_ACCESS)
  @ApiOperation({ summary: 'Mi venta por producto' })
  products(@Query('period') period?: string, @Query('from') from?: string, @Query('to') to?: string): Promise<SellerSalesProductsResponse> {
    return this.service.products(period, from, to);
  }
}
