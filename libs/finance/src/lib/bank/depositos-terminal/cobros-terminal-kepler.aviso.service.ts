import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Knex } from 'knex';
import { KNEX_NEW_DB, MiradaAlAviso, PgListenService, TenantContextService, todayMx } from '@megadulces/platform-core';

import { CANAL_BANCOS } from '../aviso-bancos';
import { CobrosTerminalKeplerService } from './cobros-terminal-kepler.service';

/** Lo que se espera tras el primer aviso del banco antes de mirar: una carga trae varios avisos seguidos. */
const ESPERA_MS = 60_000;

/**
 * `[CB.103.1]` **Los cobros de terminal se escriben solos en Kepler, con cada carga del banco** (anexo DT §4 C2).
 *
 * ── Qué lo dispara, sin reloj ──────────────────────────────────────────────────────────────────────
 * Como los traspasos (`[CB.96]`) y Edgar pidió («ningún cron»): cada carga del estado de cuenta emite
 * `bancos_movimientos` (`aviso-bancos.ts`); al aviso, y una vez al arrancar (`NOTIFY` no se guarda), corre una pasada por
 * tenant. Idempotente: la bitácora reclama antes de escribir y el escritor busca la referencia del depósito en Kepler.
 *
 * ── Los diales ─────────────────────────────────────────────────────────────────────────────────────
 *  · `DISABLE_COBROS_TERMINAL_KEPLER=true` apaga el oyente entero (ni lee).
 *  · `KEPLER_COBRO_TERMINAL_ESCRITURA_<NN>=encendida` y `KEPLER_PUSH_URL_<NN>` encienden UNA sucursal. Con las nueve
 *    apagadas —como nacen— la pasada termina sin leer la base.
 * Sólo escucha en el worker (`WORKER=true`).
 */
@Injectable()
export class CobrosTerminalKeplerAvisoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CobrosTerminalKeplerAvisoService.name);
  private mirada: MiradaAlAviso | null = null;
  private dejarDeEscuchar: (() => void) | null = null;
  private avisos = 0;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly cobros: CobrosTerminalKeplerService,
    private readonly listen: PgListenService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_COBROS_TERMINAL_KEPLER === 'true') { this.logger.log('cobros de terminal a Kepler APAGADO (DISABLE_COBROS_TERMINAL_KEPLER)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log(`no escucho ${CANAL_BANCOS}: este proceso no es el worker (WORKER distinto de true)`); return; }
    this.mirada = new MiradaAlAviso(
      ESPERA_MS,
      async () => `${todayMx()}|${this.avisos}`,
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`cobros de terminal a Kepler: la pasada falló: ${(e as Error)?.message}`),
    );
    try {
      this.dejarDeEscuchar = this.listen.escuchar(CANAL_BANCOS, () => { this.avisos++; this.mirada?.avisar(); });
    } catch (e: unknown) {
      this.logger.error(`no se pudo escuchar ${CANAL_BANCOS}: ${(e as Error)?.message} — los cobros de terminal NO se van a escribir solos en Kepler`);
    }
    this.logger.log(`escuchando ${CANAL_BANCOS} (sin reloj): escribe en Kepler los cobros de terminal que el banco y el arqueo prueban`);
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
        const r = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.cobros.pasada());
        // [CB.103.3] El cobro doble se grita también con todo apagado: lo ya escrito sigue en Kepler.
        for (const d of r.cobros_dobles) this.logger.error(`cobros de terminal a Kepler (tenant ${tenantId}): COBRO DOBLE — ${d}`);
        // [CB.103.5] Lo que la Suite canceló del lado de la tienda: cada uno, con sus dos folios.
        for (const d of r.duplicados_cancelados) this.logger.log(`cobros de terminal a Kepler (tenant ${tenantId}): duplicado cancelado — ${d}`);
        // [CB.103.7] Lo que la Suite corrigió sola, con el cobro, los dos cortes y cuánto.
        for (const d of r.cortes_corregidos) this.logger.log(`cobros de terminal a Kepler (tenant ${tenantId}): corte corregido — ${d}`);
        // [CB.103.6] El corte cobrado de más que la Suite NO pudo corregir sola (sin plan, apagado o rechazado).
        for (const d of r.cortes_cobrados_de_mas) this.logger.warn(`cobros de terminal a Kepler (tenant ${tenantId}): CORTE COBRADO DE MÁS — ${d}`);
        for (const f of r.fallas) this.logger.warn(`cobros de terminal a Kepler (tenant ${tenantId}): ${f}`);
        if (r.apagado) {
          this.logger.log(`cobros de terminal a Kepler: escritura apagada en las nueve sucursales · ${r.vigilados} cobro(s) de la Suite vigilado(s)`);
          continue;
        }
        this.logger.log(`cobros de terminal a Kepler (${r.encendidas.join(', ')}): ${r.candidatos} candidatos · ${r.escritos} escritos`
          + ` · ${r.cedidos} cedidos a la tienda · ${r.rechazados} rechazados · ${r.en_duda} en duda · ${r.vigilados} vigilados`
          + ` · ${r.cobros_dobles.length} cobro(s) doble(s) · ${r.duplicados_cancelados.length} duplicado(s) de la tienda cancelado(s)`
          + ` · ${r.cortes_corregidos.length} corte(s) corregido(s) · ${r.cortes_cobrados_de_mas.length} corte(s) cobrado(s) de más`);
      } catch (e: unknown) {
        this.logger.error(`cobros de terminal a Kepler (tenant ${tenantId}): la pasada falló: ${(e as Error)?.message}`);
      }
    }
  }
}
