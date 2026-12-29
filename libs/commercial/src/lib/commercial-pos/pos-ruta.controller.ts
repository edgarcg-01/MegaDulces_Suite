import { BadRequestException, Controller, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { DiasDeRutaRespuesta, EmbarquesDeRuta } from '@megadulces/contracts/pos/ruta-directa';
import {
  Permission, RequirePermissions, RolesGuard, ScopeService, TenantContextService, TenantKnexService, todayMx,
} from '@megadulces/platform-core';
import { laneAt } from '../shared/freshness';
import { diasDeRuta, embarquesPorRecibir, equipoDeRuta, rutasDeSucursal } from './pos-ruta';

@Injectable()
export class PosRutaService {
  constructor(private readonly tk: TenantKnexService, private readonly ctx: TenantContextService, private readonly scope: ScopeService) {}

  async rutas(warehouseCode: string): Promise<string[]> {
    const suc = String(warehouseCode ?? '').trim();
    await this.scope.assertCanRead('warehouse', suc);
    const tenantId = this.ctx.requireTenantId();
    return this.tk.run(tenantId, (trx) => rutasDeSucursal(trx, tenantId, suc));
  }

  /** La sucursal sale del equipo registrado y se compara con el alcance ANTES de leer el embarque. */
  async embarques(deviceId: string): Promise<EmbarquesDeRuta> {
    const tenantId = this.ctx.requireTenantId();
    const e = await this.tk.run(tenantId, (trx) => equipoDeRuta(trx, tenantId, String(deviceId ?? '')));
    await this.scope.assertCanRead('warehouse', e.warehouse_code);
    const [embarques, al] = await this.tk.run(tenantId, async (trx) => [await embarquesPorRecibir(trx, tenantId, e, todayMx()), await laneAt(trx, 'ods_live_hot')] as const);
    return { ruta: e.ruta, embarques, generated_at: new Date().toISOString(), data_as_of: al ? new Date(al).toISOString() : null };
  }

  async dias(fecha: unknown, sucursales: string[] | null): Promise<DiasDeRutaRespuesta> {
    const f = fecha === undefined || fecha === '' ? todayMx() : String(fecha);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f)) || new Date(f).toISOString().slice(0, 10) !== f) throw new BadRequestException('La fecha va como AAAA-MM-DD.');
    const tenantId = this.ctx.requireTenantId();
    const dias = await this.tk.run(tenantId, (trx) => diasDeRuta(trx, tenantId, f, sucursales));
    const llegadas = dias.flatMap((d) => (d.ultimo_recibido ? [d.ultimo_recibido] : [])).sort();
    return { fecha: f, dias, generated_at: new Date().toISOString(), data_as_of: llegadas.at(-1) ?? null };
  }
}

/**
 * `[RD.CAJA.6]` `[RD.CAJA.8]` La caja de ruta: sus rutas, los traspasos por recibir y cómo cerró el día. Sólo lectura.
 *  · las rutas de una sucursal, quien registra equipos;
 *  · los traspasos, quien sube el libro de ESE equipo;
 *  · el día de las rutas, quien supervisa los arqueos (`RECONCILIATION_VER`): lleva la diferencia del corte, que es a ciegas.
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/route')
export class PosRutaController {
  constructor(private readonly service: PosRutaService, private readonly scope: ScopeService) {}

  @Get('trucks')
  @RequirePermissions(Permission.STORE_POS_CAJA_REGISTRAR)
  @ApiOperation({ summary: 'Las rutas de Ruta Directa que carga una sucursal, para registrar su equipo' })
  rutas(@Query('warehouse_code') warehouseCode: string): Promise<string[]> {
    return this.service.rutas(warehouseCode);
  }

  @Get('loads')
  @RequirePermissions(Permission.STORE_POS_LIBRO_SUBIR)
  @ApiOperation({ summary: 'Los traspasos recientes que la ruta de este equipo no ha recibido', description: 'Sin costos. Con la nota de Kepler y si es un ajuste de inventario. La ruta sale del equipo registrado, no de quien pregunta.' })
  embarques(@Query('device_id') deviceId: string): Promise<EmbarquesDeRuta> {
    return this.service.embarques(deviceId);
  }

  @Get('days')
  @RequirePermissions(Permission.RECONCILIATION_VER)
  @ApiOperation({ summary: 'El día de cada ruta: carga, venta, regreso, corte y quién recibió', description: 'Una fecha de México (AAAA-MM-DD); sin ella, hoy. Se recorta a tu alcance de sucursales.' })
  async dias(@Query() query: Record<string, unknown>): Promise<DiasDeRutaRespuesta> {
    return this.service.dias(query['date'], await this.scope.readParam(query, 'warehouse', 'commercial/pos/route/days'));
  }
}
