import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DIAS_DEL_CONTROL } from '@megadulces/contracts';
import { CANAL_FUENTE_KEPLER, MiradaAlAviso, PgListenService, TenantKnexService, todayMx } from '@megadulces/platform-core';

import { TIPO_INTERRUPTOR } from './orden-entrada-kepler.pasada';
import { DIAS_PARA_COMPARAR, OrdenEntradaKeplerService, TABLA_ORDEN_ENTRADA } from './orden-entrada-kepler.service';

/** Lo que se espera tras el primer aviso: la ingesta trae varios documentos seguidos. */
const ESPERA_MS = 60_000;

/**
 * La firma de lo que le importa a la pasada, por tenant: cada recepción por escribir (estado e intentos) o por comparar con
 * su vale (`[PQ.112.19]`), los vales que el ODS ya tiene de su OC y el interruptor; y cuántos documentos de compra se han cancelado donde se
 * recibe en la Suite, que es lo que detiene o suelta una orden (`[PQ.112.23]`). Si nada de eso cambió, no hay a qué conectarse. Una fila `escribiendo`
 * cambia la firma cada 10 minutos (lo que tarda en volverse retomable si el proceso murió a media escritura).
 */
const FIRMA_SQL = `
  SELECT coalesce((
    SELECT string_agg(w.id::text || ':' || w.status || ':' || w.attempts || ':' || coalesce(v.n, 0) || ':' || coalesce(v.estados, '')
             || CASE WHEN w.status = 'escribiendo' THEN ':' || floor(extract(epoch FROM now()) / 600)::text ELSE '' END,
           ',' ORDER BY w.id)
      FROM ${TABLA_ORDEN_ENTRADA} w
      LEFT JOIN LATERAL (
        SELECT count(*) AS n, string_agg(btrim(k.c43), '' ORDER BY k.c6) AS estados FROM kepler_ods.kdm1 k
         WHERE k.sucursal = w.sucursal AND k.c1 = w.sucursal AND k.c2 = 'X' AND k.c3 = 'A' AND k.c4 = 37
           AND k.c39 = w.oc_folio AND k.c37 = 35 AND k.c38 = 1) v ON true
     WHERE w.status IN ('pendiente', 'apagado', 'en_duda', 'escribiendo')
        OR (w.compared_at IS NULL AND w.status <> 'anulado' AND w.closed_at > now() - interval '${DIAS_PARA_COMPARAR} days')), '')
  || '|' || coalesce((SELECT string_agg(sucursal || ':' || encendida::text || ':' || coalesce(tope_dia, 0) || ':' || reinicia_acumulados::text, ',' ORDER BY sucursal)
                        FROM commercial.kepler_push_switch WHERE tipo = ?), '')
  || '|' || (SELECT count(*) FROM kepler_ods.kdm1 k
              WHERE k.sucursal IN (SELECT DISTINCT sucursal FROM commercial.receiving_scan_lines WHERE created_at > now() - interval '${DIAS_DEL_CONTROL} days')
                AND k.c1 = k.sucursal AND k.c2 = 'X' AND k.c3 = 'A' AND k.c4 IN (35, 37, 40) AND btrim(k.c43) = 'C' AND k.c9 >= CURRENT_DATE - ${DIAS_DEL_CONTROL}) AS firma`;

/**
 * `[PQ.112.6]` E4d — **La orden de entrada se escribe sola cuando Recepción captura el vale** (DR30, «ningún cron»).
 *
 * El cierre dispara la pasada en cuanto queda `pendiente`. Lo que falta entonces —casi siempre, que Recepción capture el
 * vale `X-A-37` en Kepler— llega por la ingesta, que avisa `caja_fuente` por cada documento de `kdm1`: al aviso, y una
 * vez al arrancar (`NOTIFY` no se guarda), se mira la firma y, si cambió, corre una pasada por tenant.
 *
 * `DISABLE_ORDEN_ENTRADA_KEPLER=true` apaga el oyente. Sólo escucha en el worker (`WORKER=true`). Lo que escribe, lo
 * decide además el interruptor `orden_entrada` de cada sucursal (apagado: la pasada no reclama nada).
 */
@Injectable()
export class OrdenEntradaKeplerAvisoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrdenEntradaKeplerAvisoService.name);
  private mirada: MiradaAlAviso | null = null;
  private dejarDeEscuchar: (() => void) | null = null;

  constructor(
    private readonly tk: TenantKnexService,
    private readonly orden: OrdenEntradaKeplerService,
    private readonly listen: PgListenService,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_ORDEN_ENTRADA_KEPLER === 'true') { this.logger.log('orden de entrada a Kepler APAGADA (DISABLE_ORDEN_ENTRADA_KEPLER)'); return; }
    if (process.env.WORKER !== 'true') { this.logger.log(`no escucho ${CANAL_FUENTE_KEPLER} para la orden de entrada: este proceso no es el worker`); return; }
    this.mirada = new MiradaAlAviso(
      ESPERA_MS,
      () => this.firma(),
      async (cambio) => { if (cambio) await this.correr(); },
      (e) => this.logger.error(`orden de entrada a Kepler: la pasada falló: ${(e as Error)?.message} — lo pendiente sigue en la bandeja`),
    );
    try {
      this.dejarDeEscuchar = this.listen.escuchar(CANAL_FUENTE_KEPLER, () => this.mirada?.avisar());
    } catch (e: unknown) {
      this.logger.error(`no se pudo escuchar ${CANAL_FUENTE_KEPLER}: ${(e as Error)?.message} — la orden de entrada sólo se escribe al cerrar`);
    }
    this.logger.log(`escuchando ${CANAL_FUENTE_KEPLER} (sin reloj): escribe la orden de entrada de las recepciones cerradas`);
    this.mirada.avisar();
  }

  onModuleDestroy(): void {
    this.dejarDeEscuchar?.();
    this.dejarDeEscuchar = null;
    this.mirada?.detener();
  }

  private async tenants(): Promise<string[]> {
    return this.tk.global('public.tenants').where({ activo: true }).pluck('id');
  }

  /** Pública para la prueba. */
  async firma(): Promise<string> {
    const partes: string[] = [todayMx()];
    for (const t of await this.tenants()) {
      const { rows } = await this.tk.run(t, (trx) => trx.raw(FIRMA_SQL, [TIPO_INTERRUPTOR]));
      partes.push(`${t}=${String(rows[0]?.firma ?? '')}`);
    }
    return partes.join('#');
  }

  /** Una pasada por tenant activo. Un tenant que falla no detiene a los demás. */
  async correr(): Promise<void> {
    for (const tenantId of await this.tenants()) {
      try {
        const r = await this.orden.pasada(tenantId);
        for (const d of r.detenidas) this.logger.log(`orden de entrada a Kepler (tenant ${tenantId}): ${d}`);
        for (const f of r.fallas) this.logger.warn(`orden de entrada a Kepler (tenant ${tenantId}): ${f}`);
      } catch (e: unknown) {
        this.logger.error(`orden de entrada a Kepler (tenant ${tenantId}): la pasada falló: ${(e as Error)?.message}`);
      }
    }
  }
}
