import { Controller, Get, Injectable, NotFoundException, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { warehouseName } from '@megadulces/contracts';
import type { FacturaPorQrTicket } from '@megadulces/contracts/pos/protocolo-caja';
import { Public, TenantKnexService } from '@megadulces/platform-core';
import { esCodigoFactura, huellaDeCodigo, MENSAJE_SIN_TICKET, ticketPorHuella } from './pos-factura-publica';

/** El tenant de Mega Dulces: el sitio público de la Suite es de un solo tenant. */
const MEGA_DULCES = '00000000-0000-0000-0000-00000000d01c';

/**
 * S6: el tenant lo fija el SERVIDOR, nunca la petición. Mismo criterio que los demás procesos sin sesión (la tienda, el
 * reclutamiento, las checadas): su variable propia, luego `DEFAULT_TENANT_ID`, luego Mega Dulces.
 */
export function tenantDeLaFacturaPublica(env: Record<string, string | undefined> = process.env): string {
  return env['FACTURA_PUBLICA_TENANT_ID'] || env['DEFAULT_TENANT_ID'] || MEGA_DULCES;
}

/**
 * `[PDV.VAL]` R1b — La consulta pública del ticket por el código de su QR. Sin sesión ni llave: el código es la
 * autorización (128 bits al azar que sólo tiene quien tiene el papel).
 */
@Injectable()
export class PosFacturaPublicaService {
  constructor(private readonly tk: TenantKnexService) {}

  async consultar(codigo: string): Promise<FacturaPorQrTicket> {
    // S2: la huella se calcula siempre, también para una forma inválida, y las dos fallas dan la misma respuesta.
    const huella = huellaDeCodigo(String(codigo ?? ''));
    if (!esCodigoFactura(codigo)) throw new NotFoundException(MENSAJE_SIN_TICKET);
    const tenantId = tenantDeLaFacturaPublica();
    const t = await this.tk.run(tenantId, (trx) => ticketPorHuella(trx, tenantId, huella));
    if (!t) throw new NotFoundException(MENSAJE_SIN_TICKET);
    return {
      sucursal: warehouseName(t.warehouse_code),
      fecha: t.fecha,
      total_con_impuestos: t.total_con_impuestos,
      estado: t.practica ? 'practica' : 'por_confirmar',
    };
  }
}

/**
 * S3: límite propio, más apretado que el global, como la liga de depósitos (`/finance/deposito`): es una puerta sin
 * sesión. El límite por ticket (3 RFC distintos) entra con el pedido (R1c).
 */
@ApiTags('commercial-factura-publica')
@Controller('commercial/factura')
export class PosFacturaPublicaController {
  constructor(private readonly svc: PosFacturaPublicaService) {}

  @Public()
  @Throttle({ medium: { limit: 10, ttl: 60_000 } })
  @Get(':codigo')
  @ApiOperation({ summary: 'Lo que trae el papel de un ticket (sucursal, fecha, total) por el código de su QR. Sin sesión.' })
  consultar(@Param('codigo') codigo: string): Promise<FacturaPorQrTicket> {
    return this.svc.consultar(codigo);
  }
}
