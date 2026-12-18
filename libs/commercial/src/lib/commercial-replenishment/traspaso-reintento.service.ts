import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { KEPLER_REQUISITION_SINK_PORT, type KeplerRequisitionSinkPort } from '@megadulces/contracts';

import { CommercialReplenishmentService } from './commercial-replenishment.service';
import {
  candidatosAlCierre, cerrarTraspasosNoEjecutados, libreSql, plazoSql,
  type CandidatoAlCierre, type RespuestaDeKepler, type ResultadoDelCierre,
} from './traspaso-no-ejecutado';

/** Cuántos traspasos se reintentan, a lo más, por corrida. Lo demás, en la siguiente. */
export const REINTENTOS_POR_CORRIDA = 20;

/**
 * Lo que se reintenta: traspaso aprobado, sin folio de Kepler ni capturado, dentro de su plazo (DT39), sin un
 * envío en curso, y con la unidad en que se levantó guardada en todos sus renglones (`[PQ.197]`). Los anteriores
 * a esa migración no se reintentan: saldrían en la unidad suelta (DT37). El que menos recientemente se intentó,
 * primero: así un freno que no cede no le quita el turno a los demás.
 */
export const REINTENTO_SQL = `
  SELECT r.id, r.folio, NULLIF(btrim(sw.kepler_code), '') AS origen
    FROM commercial.purchase_requisitions r
    LEFT JOIN commercial.warehouses sw ON sw.tenant_id = r.tenant_id AND sw.id = r.source_warehouse_id
   WHERE r.tenant_id = ? AND r.estado = 'approved' AND r.source_type = 'branch'
     AND r.kepler_folio IS NULL AND r.oc_folio IS NULL
     AND now() < ${plazoSql('r')}
     AND ${libreSql('r')}
     AND EXISTS (SELECT 1 FROM commercial.purchase_requisition_lines l
                  WHERE l.tenant_id = r.tenant_id AND l.requisition_id = r.id AND l.final_qty > 0)
     AND NOT EXISTS (SELECT 1 FROM commercial.purchase_requisition_lines l
                      WHERE l.tenant_id = r.tenant_id AND l.requisition_id = r.id AND l.final_qty > 0 AND l.order_uom IS NULL)
   ORDER BY r.kepler_push_attempt_at NULLS FIRST, COALESCE(r.approved_at, r.created_at), r.id
   LIMIT ?`;

/** Un motivo que dice que esa sucursal no va a escribir más en esta corrida: se salta lo que queda de ella. */
export const detieneLaSucursal = (motivo: string): boolean =>
  /Tope diario del servidor|no contestó|está apagada desde la Suite/.test(motivo);

export interface ResultadoDeLaCorrida {
  cierre: ResultadoDelCierre;
  intentados: number;
  salieron: number;
  ya_estaban: number;
  no_salieron: number;
  /** Sucursales que dejaron de intentarse en esta corrida, con por qué. */
  detenidas: string[];
}

/**
 * `[PQ.198]` DT38 + DT39 — **El traspaso aprobado sale, o se cierra diciendo por qué.**
 *
 * Medido el 2026-12-17: de 230 traspasos aprobados del 14 al 17-dic salieron 79. Los demás se quedaban
 * aprobados: el reintento sólo tomaba compras, y sólo corría cuando alguien abría Requisiciones. A los 7 días se
 * cerraban solos con un motivo que ya no era cierto.
 *
 * Cada 30 minutos, en el worker:
 *   1. **cierra** lo que pasó su plazo (la medianoche que termina el día siguiente a la aprobación), después de
 *      preguntarle a Kepler de quien surte por su folio: si lo tiene, se liga; si no contesta, queda por
 *      confirmar (`traspaso-no-ejecutado.ts`);
 *   2. **reintenta** lo que sigue en plazo, a lo más `REINTENTOS_POR_CORRIDA`, por el mismo `pushToKepler` que el
 *      botón: aparta, busca el folio, frena lo que ya se pidió (desde el segundo intento), cuenta el tope y
 *      escribe. Una sucursal que topó, que no contestó o que está apagada se deja para la siguiente corrida.
 *
 * ⚠️ **Una corrida a la vez.** El worker es uno (`replicas: 1`) y `corriendo` evita que se encime consigo mismo.
 * El candado de transacción de `cron-single-flight` no alcanza aquí: la corrida habla con Kepler FUERA de toda
 * transacción, y el candado se suelta al terminar la suya. Lo que de verdad impide escribir dos veces es el
 * apartado por requisición (`kepler_push_status`), que respetan también el botón y el envío al aprobar.
 */
@Injectable()
export class TraspasoReintentoService {
  private readonly logger = new Logger(TraspasoReintentoService.name);
  private corriendo = false;

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly motor: CommercialReplenishmentService,
    @Optional() @Inject(KEPLER_REQUISITION_SINK_PORT) private readonly sink?: KeplerRequisitionSinkPort,
  ) {}

  @Cron('0 7,37 * * * *', { timeZone: 'America/Mexico_City' })
  async programado(): Promise<void> {
    if (process.env.DISABLE_CRONS === 'true' || process.env.ENABLE_TRASPASO_REINTENTO === 'false') return;
    if (this.corriendo) { this.logger.warn('[PQ.198] Skip: la corrida anterior de traspasos sigue'); return; }
    this.corriendo = true;
    try {
      const tenants = (await this.tk.global('public.tenants').where({ activo: true }).select('id')) as Array<{ id: string }>;
      for (const t of tenants) {
        await this.corrida(t.id).catch((e: unknown) => this.logger.error(`[PQ.198] corrida de traspasos (${t.id}): ${(e as Error)?.message}`));
      }
    } finally {
      this.corriendo = false;
    }
  }

  /** Una corrida para un tenant. Pública para la prueba. */
  async corrida(tenantId: string, ahora: Date = new Date()): Promise<ResultadoDeLaCorrida> {
    const r: ResultadoDeLaCorrida = {
      cierre: { cerrados: 0, ligados: 0, por_confirmar: 0, sin_tocar: 0 },
      intentados: 0, salieron: 0, ya_estaban: 0, no_salieron: 0, detenidas: [],
    };
    const lista = await this.tk.run(tenantId, (trx) => this.motor.envioColLista(trx));
    if (!lista) return r;

    // 1. Cierre, preguntándole antes a Kepler.
    const candidatos = await this.tk.run(tenantId, (trx) => candidatosAlCierre(trx, tenantId, ahora));
    if (candidatos.length) {
      const respuestas = await this.preguntarAKepler(candidatos);
      r.cierre = await this.tk.run(tenantId, (trx) => cerrarTraspasosNoEjecutados(trx, tenantId, candidatos, respuestas, ahora));
    }

    // 2. Reintento de lo que sigue en plazo.
    const filas = (await this.tk.run(tenantId, async (trx) => (await trx.raw(REINTENTO_SQL, [tenantId, REINTENTOS_POR_CORRIDA])).rows)) as
      Array<{ id: string; folio: string; origen: string | null }>;
    const detenida = new Set<string>();
    for (const f of filas) {
      const suc = f.origen ?? '';
      if (detenida.has(suc)) continue;
      r.intentados++;
      try {
        const res = await this.tenantCtx.run({ tenantId, roleName: 'system' }, () => this.motor.pushToKepler(f.id));
        if (res.ya_estaba) r.ya_estaban++; else r.salieron++;
      } catch (e: unknown) {
        r.no_salieron++;
        const motivo = String((e as { message?: string })?.message ?? '');
        if (detieneLaSucursal(motivo)) { detenida.add(suc); r.detenidas.push(`${suc || 'sin clave'}: ${motivo.slice(0, 160)}`); }
      }
    }

    const c = r.cierre;
    if (candidatos.length || r.intentados) {
      this.logger.log(`[PQ.198] traspasos: cierre ${c.cerrados} cerrados · ${c.ligados} ligados · ${c.por_confirmar} por confirmar`
        + ` · ${c.sin_tocar} sin tocar | reintento ${r.intentados} intentados · ${r.salieron} salieron · ${r.ya_estaban} ya estaban`
        + ` · ${r.no_salieron} no salieron${r.detenidas.length ? ` · detenidas: ${r.detenidas.join(' | ')}` : ''}`);
    }
    return r;
  }

  /** Pregunta a cada Kepler de quien surte por los folios de sus candidatos, una consulta por servidor. */
  private async preguntarAKepler(candidatos: readonly CandidatoAlCierre[]): Promise<Map<string, RespuestaDeKepler>> {
    const out = new Map<string, RespuestaDeKepler>();
    const porOrigen = new Map<string, CandidatoAlCierre[]>();
    for (const c of candidatos) {
      if (!c.origen) { out.set(c.id, { tipo: 'sin_servidor', motivo: 'El almacén que surte no tiene clave de Kepler' }); continue; }
      porOrigen.set(c.origen, [...(porOrigen.get(c.origen) ?? []), c]);
    }
    for (const [origen, lista] of porOrigen) {
      if (!this.sink?.buscarTraspasos) {
        for (const c of lista) out.set(c.id, { tipo: 'sin_respuesta', motivo: 'La búsqueda en Kepler no está disponible en este despliegue' });
        continue;
      }
      const k = await this.sink.buscarTraspasos(origen, lista.map((c) => c.folio));
      for (const c of lista) {
        if (k.estado === 'sin_respuesta') { out.set(c.id, { tipo: 'sin_respuesta', motivo: k.motivo }); continue; }
        if (k.estado === 'sin_servidor') { out.set(c.id, { tipo: 'sin_servidor', motivo: k.motivo }); continue; }
        const hay = k.encontrados.get(c.folio);
        out.set(c.id, !hay ? { tipo: 'no_esta' }
          : hay.cancelado ? { tipo: 'cancelado', sucursal: origen, folio: hay.folio }
            : { tipo: 'esta', sucursal: origen, folio: hay.folio });
      }
    }
    return out;
  }
}
