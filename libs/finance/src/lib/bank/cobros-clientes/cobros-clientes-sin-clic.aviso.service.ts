import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Knex } from 'knex';
import { KNEX_NEW_DB, MiradaAlAviso, PgListenService, TenantContextService, latirCron, todayMx } from '@megadulces/platform-core';

import { CANAL_COBROS_CLIENTES } from './aviso-cobros-clientes';
import { CobrosClientesService } from './cobros-clientes.service';

/** Lo que se espera tras el primer aviso antes de mirar: una mañana se suben varias cuentas seguidas. */
const ESPERA_MS = 30_000;
export const JOB_COBROS_CLIENTES_SIN_CLIC = 'cobros_clientes_sin_clic';

/**
 * `[CAU.1.7]` **Los cobros de clientes listos se registran solos en Kepler**, sin botón y sin reloj, donde la sucursal
 * tiene encendido `KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_<NN>` (además del de escritura).
 *
 *  · Lo dispara la subida del estado de cuenta (`cobros_clientes_banco`, que `confirmar` emite dentro de su transacción
 *    cuando entran abonos) y una vez al arrancar (`NOTIFY` no se guarda).
 *  · La pasada es idempotente: la bitácora reclama antes, el motor relee Kepler, y lo rechazado o en duda no se repite.
 *  · `DISABLE_COBROS_CLIENTES_SIN_CLIC=true` apaga el oyente entero. Sólo escucha en el worker (`WORKER=true`).
 *  · Late en `analytics.cron_runs` con su nota: un motor callado es indistinguible de uno roto.
 */
@Injectable()
export class CobrosClientesSinClicAvisoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CobrosClientesSinClicAvisoService.name);
  private mirada: MiradaAlAviso | null = null;
  private baja: (() => void) | null = null;
  private avisos = 0;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly cobros: CobrosClientesService,
    private readonly listen: PgListenService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_COBROS_CLIENTES_SIN_CLIC === 'true') { this.logger.log('cobros de clientes sin clic APAGADO (DISABLE_COBROS_CLIENTES_SIN_CLIC)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log(`no escucho ${CANAL_COBROS_CLIENTES}: este proceso no es el worker`); return; }
    this.mirada = new MiradaAlAviso(
      ESPERA_MS,
      async () => `${todayMx()}|${this.avisos}`,
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`cobros de clientes sin clic: la pasada falló: ${(e as Error)?.message}`),
    );
    try {
      this.baja = this.listen.escuchar(CANAL_COBROS_CLIENTES, () => { this.avisos++; this.mirada?.avisar(); });
      this.logger.log(`escuchando ${CANAL_COBROS_CLIENTES} (sin reloj): registra sin clic los cobros de clientes listos`);
    } catch (e: unknown) {
      this.logger.error(`no se pudo escuchar ${CANAL_COBROS_CLIENTES}: ${(e as Error)?.message} — los cobros NO se registran solos`);
    }
    this.mirada.avisar();
  }

  onModuleDestroy(): void {
    this.baja?.();
    this.mirada?.detener();
  }

  /** Una pasada por tenant activo. Un tenant que falla no detiene a los demás. */
  async correr(): Promise<void> {
    const tenants: string[] = await this.knex('public.tenants').where({ activo: true }).pluck('id');
    for (const tenantId of tenants) {
      const t0 = Date.now();
      try {
        const r = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.cobros.pasadaSinClic());
        const nota = r.apagado
          ? 'apagado: ninguna sucursal tiene encendido el registro sin clic'
          : `${r.candidatos} listos sin intentar · ${Object.entries(r.cuenta).map(([k, n]) => `${n} ${k}`).join(' · ') || 'ninguno'}`;
        this.logger.log(`cobros de clientes sin clic: ${nota}`);
        await latirCron(this.knex, {
          jobKey: JOB_COBROS_CLIENTES_SIN_CLIC,
          label: 'Cobros de clientes: la Suite registra sin clic en Kepler los depósitos listos',
          tenantId,
          rowsAffected: r.cuenta['escrito'] ?? 0,
          durationMs: Date.now() - t0,
          note: nota,
          ceroEsOk: 'ningún depósito listo sin intentar, o el registro sin clic está apagado: la nota dice cuál',
          // Sólo corre en el worker (onModuleInit): sin esto el latido decía «api» por defecto.
          host: 'worker',
        });
      } catch (e: unknown) {
        this.logger.error(`cobros de clientes sin clic (tenant ${tenantId}): la pasada falló: ${(e as Error)?.message}`);
      }
    }
  }
}
