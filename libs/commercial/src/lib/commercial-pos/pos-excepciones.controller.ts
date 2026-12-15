import { BadRequestException, Controller, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { EXCEPCIONES_CAJA_TOPE, type ExcepcionesCajaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';
import {
  CANONICAL_PARAM, composeFreshness, evalInput, Permission, RequirePermissions, RolesGuard, ScopeService,
  TenantContextService, TenantKnexService, todayMx,
} from '@megadulces/platform-core';
import { actosDeExcepcion, excepcionesDeCaja } from './pos-excepciones';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Un periodo más largo ya no es revisar a una cajera, es auditar: que se pida por partes. */
export const DIAS_MAX_EXCEPCIONES = 93;

/** Valida el periodo: fechas `YYYY-MM-DD` reales, `desde <= hasta`, a lo más {@link DIAS_MAX_EXCEPCIONES} días. Sin fechas, hoy. */
export function periodoDeExcepciones(desde: unknown, hasta: unknown, hoy: string): { desde: string; hasta: string } {
  const d = (typeof desde === 'string' && desde) || hoy;
  const h = (typeof hasta === 'string' && hasta) || d;
  for (const x of [d, h]) {
    if (!FECHA.test(x) || Number.isNaN(Date.parse(x + 'T00:00:00Z')) || new Date(x + 'T00:00:00Z').toISOString().slice(0, 10) !== x) {
      throw new BadRequestException(`Fecha inválida: ${x}. Usa AAAA-MM-DD.`);
    }
  }
  if (d > h) throw new BadRequestException('«Desde» va después de «hasta».');
  const dias = (Date.parse(h + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86_400_000 + 1;
  if (dias > DIAS_MAX_EXCEPCIONES) throw new BadRequestException(`Pide a lo más ${DIAS_MAX_EXCEPCIONES} días.`);
  return { desde: d, hasta: h };
}

@Injectable()
export class PosExcepcionesService {
  constructor(private readonly tk: TenantKnexService, private readonly ctx: TenantContextService) {}

  async listar(periodo: { desde: string; hasta: string }, warehouse_codes: string[] | null): Promise<ExcepcionesCajaRespuesta> {
    const tenantId = this.ctx.requireTenantId();
    const filtro = { ...periodo, warehouse_codes };
    const { cajeras, ultimo_recibido, excepciones, completas } = await this.tk.run(tenantId, async (trx) => ({
      ...(await excepcionesDeCaja(trx, tenantId, filtro)),
      ...(await actosDeExcepcion(trx, tenantId, filtro, EXCEPCIONES_CAJA_TOPE)),
    }));
    return {
      ...periodo,
      cajeras,
      excepciones,
      excepciones_completas: completas,
      generated_at: new Date().toISOString(),
      // La edad del libro: el último evento que llegó a la central de esas sucursales. Una caja sin red sube después; sin
      // eventos en el periodo no hay edad que dar (`unknown`), no «fresco».
      freshness: composeFreshness([evalInput('commercial.pos_events', 'Libro de las cajas de la Suite', ultimo_recibido, 24)]),
    };
  }
}

/**
 * `[PDV.VAL]` V1 — Las excepciones de la caja de la Suite por cajera: renglones quitados, tickets cancelados, gaveta
 * abierta sin orden y retiros. Sólo del libro de la caja, sin Kepler. Para quien supervisa los arqueos
 * (`RECONCILIATION_VER`, la misma llave de la pestaña «Por cajera»); se recorta al alcance de sucursales.
 */
@ApiTags('commercial-pos')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/pos/exceptions')
export class PosExcepcionesController {
  constructor(private readonly service: PosExcepcionesService, private readonly scope: ScopeService) {}

  @Get()
  @RequirePermissions(Permission.RECONCILIATION_VER)
  @ApiQuery({ name: CANONICAL_PARAM.warehouse, required: false, description: 'Sucursal o CSV. Se recorta a tu alcance.' })
  @ApiQuery({ name: 'from', required: false, description: "Desde (AAAA-MM-DD, México). Sin él, hoy." })
  @ApiQuery({ name: 'to', required: false, description: "Hasta (AAAA-MM-DD, inclusive). Sin él, el mismo día." })
  @ApiOperation({ summary: 'Excepciones de la caja de la Suite por cajera (quitados, cancelados, gaveta sin orden, retiros), del libro de la caja.' })
  async listar(@Query() query: Record<string, unknown>): Promise<ExcepcionesCajaRespuesta> {
    const periodo = periodoDeExcepciones(query['from'], query['to'], todayMx());
    const warehouse_codes = await this.scope.readParam(query, 'warehouse', 'commercial/pos/exceptions');
    return this.service.listar(periodo, warehouse_codes);
  }
}
