import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Knex } from 'knex';
import { KNEX_NEW_DB, MiradaAlAviso, PgListenService, TenantContextService, todayMx } from '@megadulces/platform-core';

import { CANAL_BANCOS } from '../aviso-bancos';
import { TraspasosKeplerService } from './traspasos-kepler.service';

/** Lo que se espera tras el primer aviso del banco antes de mirar: una carga trae varios avisos seguidos. */
const ESPERA_MS = 60_000;

/**
 * `[CB.96]` **Los traspasos entre cuentas propias se escriben solos en Kepler, con cada carga del banco** (DTR1,
 * Francisco 2026-12-01: «se escriba sola»).
 *
 * ── Qué lo dispara, sin reloj ──────────────────────────────────────────────────────────────────────
 * Como los cargos del banco (`[PGP.213]`) y Edgar pidió («ningún cron»): cada carga del estado de cuenta —la descarga o
 * el libro— emite `bancos_movimientos` (`aviso-bancos.ts`); al aviso, y una vez al arrancar (`NOTIFY` no se guarda),
 * corre una pasada por tenant (`TraspasosKeplerService.pasada`). Todo es idempotente: dos avisos seguidos no escriben dos
 * veces (la bitácora reclama antes, y el escritor busca la marca en el Kepler vivo).
 *
 * ── Los diales ─────────────────────────────────────────────────────────────────────────────────────
 *  · `DISABLE_TRASPASOS_KEPLER=true` apaga el oyente entero (ni lee).
 *  · `KEPLER_TRASPASO_ESCRITURA=encendida`, `KEPLER_PUSH_URL_00` y `KEPLER_TRASPASO_TEMPLATE_FOLIO_00` encienden la
 *    escritura: sin ellos la pasada termina antes de reclamar nada y la pantalla dice qué falta.
 * Sólo escucha en el worker (`WORKER=true`).
 */
@Injectable()
export class TraspasosKeplerAvisoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TraspasosKeplerAvisoService.name);
  private mirada: MiradaAlAviso | null = null;
  private dejarDeEscuchar: (() => void) | null = null;
  private avisos = 0;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly traspasos: TraspasosKeplerService,
    private readonly listen: PgListenService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_TRASPASOS_KEPLER === 'true') { this.logger.log('traspasos a Kepler APAGADO (DISABLE_TRASPASOS_KEPLER)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log(`no escucho ${CANAL_BANCOS}: este proceso no es el worker (WORKER distinto de true)`); return; }
    this.mirada = new MiradaAlAviso(
      ESPERA_MS,
      async () => `${todayMx()}|${this.avisos}`,
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`traspasos a Kepler: la pasada falló: ${(e as Error)?.message}`),
    );
    try {
      this.dejarDeEscuchar = this.listen.escuchar(CANAL_BANCOS, () => { this.avisos++; this.mirada?.avisar(); });
    } catch (e: unknown) {
      this.logger.error(`no se pudo escuchar ${CANAL_BANCOS}: ${(e as Error)?.message} — los traspasos NO se van a escribir solos en Kepler`);
    }
    this.logger.log(`escuchando ${CANAL_BANCOS} (sin reloj): escribe en Kepler los traspasos entre cuentas propias que el banco ya movió`);
    this.mirada.avisar();
  }

  onModuleDestroy(): void {
    this.dejarDeEscuchar?.();
    this.dejarDeEscuchar = null;
    this.mirada?.detener();
  }

  /** Una pasada por tenant activo. Un tenant que falla no detiene a los demás. */
  async correr(): Promise<void> {
    const tenants: string[] = await this.knex('public.tenants').where({ activo: true }).pluck('id');
    for (const tenantId of tenants) {
      try {
        const r = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.traspasos.pasada());
        if (r.apagado) { this.logger.log(`traspasos a Kepler: escritura apagada (${r.motivos.join(' · ')})`); continue; }
        this.logger.log(`traspasos a Kepler: ${r.candidatos} candidatos · ${r.escritos} escritos · ${r.ligados} ligados (Kepler ya los tenía)`
          + ` · ${r.rechazados} rechazados · ${r.en_duda} en duda`);
        for (const f of r.fallas) this.logger.warn(`traspasos a Kepler (tenant ${tenantId}): ${f}`);
      } catch (e: unknown) {
        this.logger.error(`traspasos a Kepler (tenant ${tenantId}): la pasada falló: ${(e as Error)?.message}`);
      }
    }
  }
}
