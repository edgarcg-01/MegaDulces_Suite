import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { CANAL_FUENTE_KEPLER, KNEX_NEW_DB, MiradaAlAviso, PgListenService, TenantContextService, latirCron } from '@megadulces/platform-core';

import { CANAL_BANCOS } from '../bank/aviso-bancos';
import { CustomerDepositsService } from './customer-deposits.service';
import { FICHAS_AVISO_MARGEN_MS } from './fichas-aviso-banco.service';

export const JOB_FICHAS_LIGA_AUTOMATICA = 'fichas_clientes_liga_automatica';

/**
 * `[CAU.1.9]` **La ficha del cliente se liga sola a su cobro**, sin botón y sin reloj (Edgar, 2026-12-16: «la liga se
 * tiene que hacer en auto»).
 *
 * Una ficha se puede ligar cuando la conciliación bancaria ya ligó su abono a un cobro de Kepler del mismo cliente. La
 * conciliación corre en el worker a los `BANK_RECON_AVISO_QUIET_S` (60 s) del primer aviso de los MISMOS dos canales: la
 * carga del banco (`bancos_movimientos`) y la ingesta de Kepler (`caja_fuente`, que trae el cobro que Crédito tecleó).
 * Aquí se escuchan los dos y se mira después de esa espera más un margen (el mismo de `FichasAvisoBancoService`).
 *
 *  · Lo que se mira: sólo las fichas por revisar; la decisión es `seLigaSola` (la del botón «Ligar las N que el banco
 *    confirma») y la liga es el mismo `ligar`, firmada `suite:automatica`.
 *  · Cada aviso es una mirada (colapsada: `caja_fuente` suena ~15 veces cada 90 s en horario hábil, así que mira a lo
 *    más una vez cada ~90 s). Sin fichas por revisar no cruza nada con el banco.
 *  · ⚠️ Si la conciliación tarda más que el margen, la ficha se liga en la siguiente mirada (el siguiente aviso). Lo
 *    que llega de noche sin más avisos espera a la primera ingesta de Kepler de la mañana; el botón sigue ahí.
 *  · Una vez al arrancar (`NOTIFY` no se guarda). Sólo en el worker. `DISABLE_FICHAS_LIGA_AUTOMATICA=true` la apaga.
 *  · Late en `analytics.cron_runs`.
 */
@Injectable()
export class FichasLigaAutomaticaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FichasLigaAutomaticaService.name);
  private mirada: MiradaAlAviso | null = null;
  private bajas: Array<() => void> = [];
  private avisos = 0;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly fichas: CustomerDepositsService,
    private readonly listen: PgListenService,
  ) {}

  /** La espera de la conciliación más el margen: se mira cuando la conciliación ya debió ligar el abono a su cobro. */
  get esperaMs(): number {
    const v = Number(String(process.env.BANK_RECON_AVISO_QUIET_S ?? '').trim());
    const quiet = Number.isFinite(v) && v > 0 ? Math.min(v, 600) * 1000 : 60_000;
    return quiet + FICHAS_AVISO_MARGEN_MS;
  }

  onModuleInit(): void {
    if (process.env.DISABLE_FICHAS_LIGA_AUTOMATICA === 'true') { this.logger.log('liga automática de fichas APAGADA (DISABLE_FICHAS_LIGA_AUTOMATICA)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log('no escucho: la liga automática de fichas corre en el worker'); return; }
    this.mirada = new MiradaAlAviso(
      this.esperaMs,
      async () => String(++this.avisos),
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`liga automática de fichas: la mirada falló: ${(e as Error)?.message}`),
    );
    try {
      this.bajas = [
        this.listen.escuchar(CANAL_BANCOS, () => this.mirada?.avisar()),
        this.listen.escuchar(CANAL_FUENTE_KEPLER, () => this.mirada?.avisar()),
      ];
      this.logger.log(`escuchando ${CANAL_BANCOS} y ${CANAL_FUENTE_KEPLER} (sin reloj): liga sola la ficha que el banco y Kepler confirman`);
    } catch (e: unknown) {
      this.logger.error(`no se pudo escuchar: ${(e as Error)?.message} — las fichas NO se ligan solas (el botón sigue)`);
    }
    this.mirada.avisar();
  }

  onModuleDestroy(): void {
    for (const b of this.bajas) b();
    this.bajas = [];
    this.mirada?.detener();
  }

  /** Una pasada por tenant activo. Un tenant que falla no detiene a los demás. */
  async correr(): Promise<void> {
    const tenants: string[] = await this.knex('public.tenants').where({ activo: true }).pluck('id');
    for (const tenantId of tenants) {
      const t0 = Date.now();
      try {
        const r = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.fichas.ligarConfirmadas());
        const nota = `${r.revisadas} por revisar · ${r.ligadas.length} ligadas solas · ${r.fallaron.length} fallaron`
          + (r.fallaron.length ? ` (${r.fallaron.map((x) => x.motivo).join('; ').slice(0, 300)})` : '');
        if (r.ligadas.length || r.fallaron.length) this.logger.log(`fichas de clientes: ${nota}`);
        await latirCron(this.knex, {
          jobKey: JOB_FICHAS_LIGA_AUTOMATICA,
          label: 'Fichas de clientes: la Suite liga sola las que el banco y Kepler confirman',
          tenantId,
          rowsAffected: r.ligadas.length,
          durationMs: Date.now() - t0,
          note: nota,
          ceroEsOk: 'ninguna ficha por revisar que el banco y Kepler confirmen: se quedan por revisar',
          host: 'worker',
        });
      } catch (e: unknown) {
        this.logger.error(`liga automática de fichas (tenant ${tenantId}): falló: ${(e as Error)?.message}`);
      }
    }
  }
}
