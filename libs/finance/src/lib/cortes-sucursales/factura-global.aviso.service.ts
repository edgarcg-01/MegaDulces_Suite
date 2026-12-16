import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Knex } from 'knex';
import { CANAL_FUENTE_KEPLER, KNEX_NEW_DB, MiradaAlAviso, PgListenService, TenantContextService } from '@megadulces/platform-core';

import { CANAL_FACTURA_GLOBAL } from './factura-global.pedido';
import { FacturaGlobalPedidosService } from './factura-global.pedidos.service';

/** Hay una persona esperando, y el aviso llega cuando su pedido ya está guardado. */
const ESPERA_MS = 2_000;
/** Con los documentos que llegan de Kepler, a lo más una mirada cada 10 minutos: es lo que busca las que quedaron en duda. */
const CADA_MS = 600_000;

/**
 * `[CSU.GL.3.2]` **El oyente del worker que manda a Kepler las facturas globales pedidas, sin reloj.** Lo dispara el aviso de
 * quien la pide; los documentos que llegan de Kepler y el arranque retoman lo que quedó a medias. Mismo patrón que
 * `TicketsSinFacturaAvisoService`. `DISABLE_FACTURA_GLOBAL=true` lo apaga entero. Sólo escucha con `WORKER=true`.
 */
@Injectable()
export class FacturaGlobalAvisoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FacturaGlobalAvisoService.name);
  private mirada: MiradaAlAviso | null = null;
  private dejarDeEscuchar: Array<() => void> = [];
  private avisos = 0;
  private corriendo = false;
  private otraVez = false;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly pedidos: FacturaGlobalPedidosService,
    private readonly listen: PgListenService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_FACTURA_GLOBAL === 'true') { this.logger.log('factura global → Kepler APAGADA (DISABLE_FACTURA_GLOBAL)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log(`no escucho ${CANAL_FACTURA_GLOBAL}: este proceso no es el worker`); return; }
    this.mirada = new MiradaAlAviso(
      ESPERA_MS,
      async () => `${Math.floor(Date.now() / CADA_MS)}|${this.avisos}`,
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`factura global → Kepler: la pasada falló: ${(e as Error)?.message}`),
    );
    for (const [canal, propio] of [[CANAL_FACTURA_GLOBAL, true], [CANAL_FUENTE_KEPLER, false]] as const) {
      try {
        this.dejarDeEscuchar.push(this.listen.escuchar(canal, () => { if (propio) this.avisos++; this.mirada?.avisar(); }));
      } catch (e: unknown) {
        this.logger.error(`no se pudo escuchar ${canal}: ${(e as Error)?.message} — lo pedido NO se va a mandar solo a Kepler`);
      }
    }
    this.logger.log(`escuchando ${CANAL_FACTURA_GLOBAL} y ${CANAL_FUENTE_KEPLER} (sin reloj): pide a Kepler las facturas globales`);
    this.mirada.avisar();
  }

  onModuleDestroy(): void {
    for (const f of this.dejarDeEscuchar) f();
    this.dejarDeEscuchar = [];
    this.mirada?.detener();
  }

  /** Una pasada por tenant activo; si llega un aviso mientras corre, otra al terminar. */
  async correr(): Promise<void> {
    if (this.corriendo) { this.otraVez = true; return; }
    this.corriendo = true;
    try {
      do {
        this.otraVez = false;
        await this.unaVuelta();
      } while (this.otraVez);
    } finally {
      this.corriendo = false;
    }
  }

  private async unaVuelta(): Promise<void> {
    const tenants: string[] = await this.knex('public.tenants').where({ activo: true }).pluck('id');
    for (const tenantId of tenants) {
      try {
        const r = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.pedidos.pasada());
        for (const n of r.notas) this.logger.log(`factura global → Kepler: ${n}`);
      } catch (e: unknown) {
        this.logger.error(`factura global → Kepler (tenant ${tenantId}): la pasada falló: ${(e as Error)?.message}`);
      }
    }
  }
}
