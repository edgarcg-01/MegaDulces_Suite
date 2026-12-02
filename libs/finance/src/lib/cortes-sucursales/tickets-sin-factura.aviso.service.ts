import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Knex } from 'knex';
import { CANAL_FUENTE_KEPLER, KNEX_NEW_DB, MiradaAlAviso, PgListenService, TenantContextService } from '@megadulces/platform-core';

import { CANAL_TICKETS_SIN_FACTURA } from './tickets-sin-factura.pasada';
import { TicketsSinFacturaService } from './tickets-sin-factura.service';

/** `YYYY-MM-DD HH` en México: la firma cambia una vez por hora. */
const horaMx = (): string => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
}).format(new Date());

/** Lo que se espera tras un aviso antes de mirar: confirmar varios días seguidos trae varios avisos. */
const ESPERA_MS = 30_000;

/**
 * `[CSU.41]` **La pasada que escribe en Kepler los tickets confirmados, sin reloj** (Edgar: «ningún cron»).
 *
 * ── Qué la dispara ─────────────────────────────────────────────────────────────────────────────────
 *  · `tickets_sin_factura`: confirmar un día avisa dentro de su transacción (`pg_notify`): corre en ~30 s.
 *  · `caja_fuente` (cada documento que llega de Kepler): la firma es `<día y hora>|<avisos propios>`, así que estos
 *    avisos corren la pasada **a lo más una vez por hora**. Es lo que retoma, sin reloj, lo que el tope del día dejó en
 *    cola, lo que estaba apagado (al encender el interruptor) y los reintentos pasajeros o en duda.
 *  · Una vez al arrancar (`NOTIFY` no se guarda).
 * Nunca dos pasadas a la vez en este proceso: si llega un aviso mientras corre, corre otra al terminar. Entre procesos
 * lo cuida la bitácora (el reclamo exige el estado y los intentos leídos).
 *
 * ── Los diales ─────────────────────────────────────────────────────────────────────────────────────
 *  · `DISABLE_TICKETS_SIN_FACTURA=true` apaga el oyente entero (ni lee).
 *  · `KEPLER_FACTURA_NO_FISCAL_ESCRITURA=encendida` + `KEPLER_PUSH_URL_NN` (en el worker) + el renglón
 *    `factura_no_fiscal` de la sucursal en `kepler_push_switch` encendido: sin ellos la pasada no reclama nada.
 * Sólo escucha en el worker (`WORKER=true`).
 */
@Injectable()
export class TicketsSinFacturaAvisoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TicketsSinFacturaAvisoService.name);
  private mirada: MiradaAlAviso | null = null;
  private dejarDeEscuchar: Array<() => void> = [];
  private avisos = 0;
  private corriendo = false;
  private otraVez = false;

  constructor(
    @Inject(KNEX_NEW_DB) private readonly knex: Knex,
    private readonly tenantCtx: TenantContextService,
    private readonly tickets: TicketsSinFacturaService,
    private readonly listen: PgListenService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_TICKETS_SIN_FACTURA === 'true') { this.logger.log('tickets sin factura → Kepler APAGADO (DISABLE_TICKETS_SIN_FACTURA)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log(`no escucho ${CANAL_TICKETS_SIN_FACTURA}: este proceso no es el worker (WORKER distinto de true)`); return; }
    this.mirada = new MiradaAlAviso(
      ESPERA_MS,
      // La HORA y no sólo el día (revisión): con el día, un reintento pasajero o el interruptor recién encendido esperaban
      // hasta el día siguiente. Cada hora con movimiento en Kepler mira la cola; sin nada que hacer, la pasada es una consulta.
      async () => `${horaMx()}|${this.avisos}`,
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`tickets sin factura → Kepler: la pasada falló: ${(e as Error)?.message}`),
    );
    for (const [canal, propio] of [[CANAL_TICKETS_SIN_FACTURA, true], [CANAL_FUENTE_KEPLER, false]] as const) {
      try {
        this.dejarDeEscuchar.push(this.listen.escuchar(canal, () => { if (propio) this.avisos++; this.mirada?.avisar(); }));
      } catch (e: unknown) {
        this.logger.error(`no se pudo escuchar ${canal}: ${(e as Error)?.message} — lo confirmado NO se va a escribir solo en Kepler`);
      }
    }
    this.logger.log(`escuchando ${CANAL_TICKETS_SIN_FACTURA} y ${CANAL_FUENTE_KEPLER} (sin reloj): escribe en Kepler las UD1201 de los días confirmados`);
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
        const r = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.tickets.pasada());
        if (!r.candidatos) continue;
        this.logger.log(`tickets sin factura → Kepler: ${r.candidatos} en cola · ${r.escritos} escritos · ${r.reintentos} a reintentar`
          + ` · ${r.rechazados} rechazados · ${r.en_duda} en duda`);
        for (const d of r.detenidas) this.logger.log(`tickets sin factura → Kepler (tenant ${tenantId}): ${d}`);
        for (const f of r.fallas) this.logger.warn(`tickets sin factura → Kepler (tenant ${tenantId}): ${f}`);
      } catch (e: unknown) {
        this.logger.error(`tickets sin factura → Kepler (tenant ${tenantId}): la pasada falló: ${(e as Error)?.message}`);
      }
    }
  }
}
