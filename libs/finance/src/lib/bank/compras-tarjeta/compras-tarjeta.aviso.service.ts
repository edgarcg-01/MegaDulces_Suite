import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Knex } from 'knex';
import { KNEX_NEW_DB, MiradaAlAviso, PgListenService, TenantContextService, latirCron, todayMx } from '@megadulces/platform-core';

import { CANAL_BANCOS } from '../aviso-bancos';
import { CANAL_COMPRAS_TARJETA } from './compras-tarjeta.motor';
import { ComprasTarjetaEscritorService } from './compras-tarjeta.escritor.service';

/** Lo que se espera tras el primer aviso antes de mirar: una carga del banco trae varios avisos seguidos. */
const ESPERA_MS = 30_000;
export const JOB_COMPRAS_TARJETA = 'compras_tarjeta_kepler_auto';

/**
 * `[CB.112]` **Las compras con tarjeta confirmadas se escriben solas en Kepler**, sin botón y sin reloj (D6).
 *
 * ── Qué lo dispara ─────────────────────────────────────────────────────────────────────────────────────────────
 *  · cada carga del estado de cuenta (`bancos_movimientos`, como los traspasos de `[CB.96]`): lo que Finanzas capturó
 *    mientras tanto se cede, y lo que quedó con cita se retoma;
 *  · ⭐ cada **confirmación** (`compras_tarjeta`, que `confirmar` emite dentro de su transacción): la persona confirma
 *    y la compra se escribe en el minuto, no en la siguiente descarga del banco;
 *  · una vez al arrancar (`NOTIFY` no se guarda).
 * Todo es idempotente: la bitácora reclama antes, y cada escritor relee el Kepler vivo.
 *
 * ── Los diales ─────────────────────────────────────────────────────────────────────────────────────────────────
 *  · `DISABLE_COMPRAS_TARJETA_KEPLER=true` apaga el oyente entero.
 *  · `KEPLER_COMPRAS_TARJETA=encendida` enciende la escritura: sin él la pasada termina ANTES de leer nada. Más los
 *    tres de los escritores, el interruptor por sucursal y la fecha por cuenta (ver `compras-tarjeta.motor.ts`).
 * Sólo escucha en el worker (`WORKER=true`). ⭐ Late en `analytics.cron_runs` con su nota: un motor callado es
 * indistinguible de uno roto.
 */
@Injectable()
export class ComprasTarjetaAvisoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ComprasTarjetaAvisoService.name);
  private mirada: MiradaAlAviso | null = null;
  private readonly bajas: (() => void)[] = [];
  private avisos = 0;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly escritor: ComprasTarjetaEscritorService,
    private readonly listen: PgListenService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_COMPRAS_TARJETA_KEPLER === 'true') { this.logger.log('compras con tarjeta a Kepler APAGADO (DISABLE_COMPRAS_TARJETA_KEPLER)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log(`no escucho ${CANAL_BANCOS} ni ${CANAL_COMPRAS_TARJETA}: este proceso no es el worker`); return; }
    this.mirada = new MiradaAlAviso(
      ESPERA_MS,
      async () => `${todayMx()}|${this.avisos}`,
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`compras con tarjeta a Kepler: la pasada falló: ${(e as Error)?.message}`),
    );
    for (const canal of [CANAL_BANCOS, CANAL_COMPRAS_TARJETA]) {
      try {
        this.bajas.push(this.listen.escuchar(canal, () => { this.avisos++; this.mirada?.avisar(); }));
      } catch (e: unknown) {
        this.logger.error(`no se pudo escuchar ${canal}: ${(e as Error)?.message} — las compras confirmadas NO se van a escribir solas`);
      }
    }
    this.logger.log(`escuchando ${CANAL_BANCOS} y ${CANAL_COMPRAS_TARJETA} (sin reloj): escribe en Kepler las compras con tarjeta confirmadas`);
    this.mirada.avisar();
  }

  onModuleDestroy(): void {
    for (const baja of this.bajas.splice(0)) baja();
    this.mirada?.detener();
  }

  /** Una pasada por tenant activo. Un tenant que falla no detiene a los demás. */
  async correr(): Promise<void> {
    const tenants: string[] = await this.knex('public.tenants').where({ activo: true }).pluck('id');
    for (const tenantId of tenants) {
      const t0 = Date.now();
      try {
        const r = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.escritor.pasada());
        const nota = r.apagado
          ? `apagada: ${r.motivos.join(' · ')}`
          : `${r.escritos}/${r.candidatos} escritas · ${r.automaticas} confirmadas solas · ${r.esperan_persona} esperan a una persona · ${r.cedidos} cedidas · ${r.rechazados} rechazadas · ${r.en_duda} en duda · ${r.esperando} esperando un dial · ${r.declarados} declaradas`;
        this.logger.log(`compras con tarjeta a Kepler: ${nota}`);
        for (const f of r.fallas) this.logger.warn(`compras con tarjeta a Kepler (tenant ${tenantId}): ${f}`);
        await latirCron(this.knex, {
          jobKey: JOB_COMPRAS_TARJETA,
          label: 'Compras con tarjeta: la Suite escribe en Kepler lo que una persona confirmó',
          tenantId,
          rowsAffected: r.escritos,
          durationMs: Date.now() - t0,
          note: nota,
          ceroEsOk: 'ninguna compra confirmada por escribir, o la escritura está apagada: la nota dice cuál',
        });
      } catch (e: unknown) {
        this.logger.error(`compras con tarjeta a Kepler (tenant ${tenantId}): la pasada falló: ${(e as Error)?.message}`);
      }
    }
  }
}
