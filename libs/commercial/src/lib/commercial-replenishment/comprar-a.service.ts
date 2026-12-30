import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { BuyFromProduct, BuyFromQueryDto, BuyFromResponse, OpenSupplierLinesResponse } from '@megadulces/contracts';
import { ComprarAError, leerContexto, leerLineas, migracionLista, ofrecer, ponerLinea, quienesEntregan } from './comprar-a.repo';

const hoyMx = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

/** El error de las reglas, como lo entiende HTTP. Lo demás pasa igual. */
export function aHttp(e: unknown): unknown {
  if (!(e instanceof ComprarAError)) return e;
  return e.tipo === 'no_disponible' ? new ServiceUnavailableException(e.message) : new BadRequestException(e.message);
}

/** Tope de renglones por consulta: los productos de las dos líneas por las nueve sucursales caben de sobra. */
const TOPE = 5000;

/** `[PQ.203]` «Se le compra a»: lo que la mesa ofrece y la marca de las líneas. Las reglas viven en `comprar-a.ts`. */
@Injectable()
export class ComprarAService {
  private readonly logger = new Logger(ComprarAService.name);
  constructor(private readonly tk: TenantKnexService, private readonly tenantCtx: TenantContextService) {}

  async options(dto: BuyFromQueryDto): Promise<BuyFromResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    const items = Array.isArray(dto?.items) ? dto.items : [];
    if (items.length > TOPE) throw new BadRequestException(`Máximo ${TOPE} renglones por consulta`);
    return this.tk.run(async (trx) => {
      const ctx = await leerContexto(trx, tenantId, items, hoyMx());
      if (!ctx) return { enabled: false, products: [], suppliers: [] };
      return {
        enabled: true, products: items.map((i) => ofrecer(ctx, i)).filter((x): x is BuyFromProduct => !!x),
        suppliers: await quienesEntregan(trx, tenantId, ctx),
      };
    });
  }

  async lines(): Promise<OpenSupplierLinesResponse> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => ((await migracionLista(trx))
      ? { available: true, lines: await leerLineas(trx, tenantId) } : { available: false, lines: [] }));
  }

  async setLine(supplierId: string, enabled: unknown): Promise<OpenSupplierLinesResponse> {
    if (typeof enabled !== 'boolean') throw new BadRequestException('Falta enabled (true/false)');
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    await this.tk.run((trx) => ponerLinea(trx, tenantId, userId, supplierId, enabled)).catch((e: unknown) => { throw aHttp(e); });
    this.logger.log(`[PQ.203] Línea ${supplierId} ${enabled ? 'encendida' : 'apagada'} por ${userId}`);
    return this.lines();
  }
}
