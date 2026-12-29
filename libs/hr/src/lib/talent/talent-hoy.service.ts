import { Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { HrHoyCandidatoDto, HrHoyDto } from '@megadulces/contracts';
import { SQL_ES_POSTULACION, etapaDe } from './logic/etapas';
import { faltantes, type EntradaDocumento } from './logic/expediente';
import { revisarAvance } from './logic/avance';
import {
  CUOTA_DIA, DIAS_APARTADO, DIAS_LIGA_VIGENTE, NOTA_LIGA_APTITUDES, NOTA_NO_CONTESTO, armarHoy, type FilaHoy,
} from './logic/hoy';

/** La fila tal como sale de la base, más lo que la regla necesita. */
interface FilaBase extends FilaHoy {
  full_name: string | null; phone: string | null; position_interest: string | null; city_branch: string | null; origin: string | null;
  availability: string | null; commute_time: string | null; desired_salary: string | null; rehire_note: string | null;
  intentos: number;
  faltan: string[];
  /** [RH.27.1] Lo mínimo que le falta para avanzar (la regla que frena el cambio de etapa). */
  sinMinimos: string[];
}

const iso = (x: Date | string | null): string | null => (x == null ? null : x instanceof Date ? x.toISOString() : new Date(x).toISOString());

/**
 * Fase RH · `[RH.17.1]` — «Hoy» de Reclutamiento: SÓLO LECTURA. Lee los postulados activos (sin spam ni papelera, sin
 * contratados ni rechazados), con las señales que la regla de `logic/hoy.ts` necesita, y devuelve cada pendiente con su
 * total y la cuota del día. Las acciones de la pantalla usan los endpoints que ya existen (eventos y etapa).
 *
 * El universo es el mismo de la lista «Postulados» (`SQL_ES_POSTULACION`), para que «Hoy» y «Todos los candidatos»
 * hablen de la misma gente.
 */
@Injectable()
export class HrTalentHoyService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  async hoy(): Promise<HrHoyDto> {
    const ahora = new Date();
    return this.tk.run(this.tenantCtx.requireTenantId(), async (trx) => {
      const activos = (): Knex.QueryBuilder => trx('talent.candidates as c')
        .whereNull('c.deleted_at').where('c.is_spam', false).whereRaw(SQL_ES_POSTULACION)
        .where((w) => { w.whereNull('c.stage').orWhereNotIn('c.stage', ['contratado', 'rechazado']); });
      const desde = 'coalesce(c.last_activity_at, c.created_at)';

      // Los apartados sólo se cuentan: no se trabajan hoy y no hace falta traerlos.
      const [{ n }] = await activos().whereRaw(`${desde} <= now() - make_interval(days => ?)`, [DIAS_APARTADO])
        .count<{ n: string }[]>('* as n');

      const crudas = await activos().whereRaw(`${desde} > now() - make_interval(days => ?)`, [DIAS_APARTADO]).select(
        'c.id', 'c.full_name', 'c.phone', 'c.position_interest', 'c.city_branch', 'c.stage', 'c.created_at', 'c.last_activity_at',
        'c.origin', 'c.availability', 'c.commute_time', 'c.desired_salary', 'c.rehire_note', 'c.cv_url', 'c.documents', 'c.bot_state',
        // [RH.27.1] Sólo el dictamen del bot (sus banderas graves), no todo portal_data.
        trx.raw("c.portal_data -> 'dictamen' AS dictamen"),
        trx.raw('(c.aptitude_eval IS NOT NULL) AS tiene_eval'),
        // «Le habló alguien de RH»: un contacto o una entrevista con usuario. Las notas del bot y del sistema no cuentan.
        trx.raw(`EXISTS (SELECT 1 FROM talent.candidate_events e WHERE e.candidate_id = c.id AND e.actor_id IS NOT NULL
                   AND e.event_type IN ('contacto', 'entrevista')) AS contactado`),
        trx.raw(`EXISTS (SELECT 1 FROM talent.candidate_events e WHERE e.candidate_id = c.id AND e.note LIKE ?
                   AND e.occurred_at > now() - make_interval(days => ?)) AS liga_aptitudes_vigente`, [`${NOTA_LIGA_APTITUDES}%`, DIAS_LIGA_VIGENTE]),
        // Los «No contestó» desde su último cambio de etapa (o desde el alta).
        trx.raw(`(SELECT count(*)::int FROM talent.candidate_events e WHERE e.candidate_id = c.id AND e.note = ?
                   AND e.occurred_at >= coalesce((SELECT max(t.changed_at) FROM talent.candidate_stage_transitions t WHERE t.candidate_id = c.id), c.created_at)
                 ) AS intentos`, [NOTA_NO_CONTESTO]),
      ) as Array<Record<string, unknown>>;

      const filas: FilaBase[] = crudas.map((r) => {
        const faltan = faltantes(Array.isArray(r['documents']) ? r['documents'] as EntradaDocumento[] : [], !!(r['cv_url'] && String(r['cv_url']).trim()));
        return {
          id: String(r['id']), stage: (r['stage'] as string | null) ?? null, created_at: r['created_at'] as Date, last_activity_at: (r['last_activity_at'] as Date | null) ?? null,
          contactado: !!r['contactado'], faltantes: faltan.length, faltan, tiene_eval: !!r['tiene_eval'], liga_aptitudes_vigente: !!r['liga_aptitudes_vigente'],
          full_name: (r['full_name'] as string | null) ?? null, phone: (r['phone'] as string | null) ?? null,
          position_interest: (r['position_interest'] as string | null) ?? null, city_branch: (r['city_branch'] as string | null) ?? null,
          origin: (r['origin'] as string | null) ?? null, availability: (r['availability'] as string | null) ?? null,
          commute_time: (r['commute_time'] as string | null) ?? null, desired_salary: (r['desired_salary'] as string | null) ?? null,
          rehire_note: (r['rehire_note'] as string | null) ?? null, intentos: Number(r['intentos']) || 0,
          sinMinimos: revisarAvance({ stage: (r['stage'] as string | null) ?? null, cv_url: r['cv_url'] as string | null, documents: r['documents'],
            bot_state: (r['bot_state'] as string | null) ?? null, portal_data: r['dictamen'] ? { dictamen: r['dictamen'] } : null }).motivos,
        };
      });

      const armado = armarHoy(filas, ahora, CUOTA_DIA);
      const ultimos = await this.ultimos(trx, armado.pendientes.flatMap((p) => p.filas.map((f) => f.id)));

      return {
        generado_en: ahora.toISOString(),
        cuota: CUOTA_DIA,
        apartados: Number(n) + armado.apartados,
        dias_apartado: DIAS_APARTADO,
        pendientes: armado.pendientes.map((p) => ({
          id: p.id, total: p.total,
          candidatos: p.filas.map((f): HrHoyCandidatoDto => ({
            id: f.id, full_name: f.full_name, phone: f.phone, position_interest: f.position_interest, city_branch: f.city_branch,
            stage: etapaDe(f.stage), created_at: iso(f.created_at) as string, last_activity_at: iso(f.last_activity_at), origin: f.origin,
            availability: f.availability, commute_time: f.commute_time, desired_salary: f.desired_salary, rehire_note: f.rehire_note,
            intentos_sin_respuesta: f.intentos, documentos_faltantes: f.faltan, faltan_para_avanzar: f.sinMinimos, ultimos: ultimos.get(f.id) ?? [],
          })),
        })),
      };
    });
  }

  /**
   * Lo último que pasó con cada candidato de la cuota (hasta 3): eventos y cambios de etapa, juntos.
   *
   * R1 · B1 (`[RH.17.1]`): antes traía TODOS los eventos y cambios de etapa de hasta 80 candidatos, sin tope, para
   * quedarse con 3 en memoria. Ahora la base corta a 3 por candidato (`row_number`), con el mismo orden: del más
   * reciente al más viejo y, si empatan, el evento antes que el cambio de etapa. La forma del DTO no cambia.
   * Usa los índices `(tenant_id, candidate_id, occurred_at|changed_at)`; el tenant lo pone RLS, como antes.
   */
  private async ultimos(trx: Knex.Transaction, ids: string[]): Promise<Map<string, HrHoyCandidatoDto['ultimos']>> {
    const mapa = new Map<string, HrHoyCandidatoDto['ultimos']>();
    if (!ids.length) return mapa;
    const { rows } = await trx.raw(`
      SELECT candidate_id, cuando, quien, origen, event_type, channel, note, stage_from, stage_to FROM (
        SELECT x.*, row_number() OVER (PARTITION BY x.candidate_id ORDER BY x.cuando DESC, x.origen) AS n FROM (
          SELECT e.candidate_id, e.occurred_at AS cuando, e.actor_name AS quien, 0 AS origen,
                 e.event_type, e.channel, e.note, NULL::text AS stage_from, NULL::text AS stage_to
            FROM talent.candidate_events e WHERE e.candidate_id = ANY(?::uuid[])
          UNION ALL
          SELECT t.candidate_id, t.changed_at, t.changed_by_name, 1,
                 NULL::text, NULL::text, NULL::text, t.stage_from, t.stage_to
            FROM talent.candidate_stage_transitions t WHERE t.candidate_id = ANY(?::uuid[])
        ) x
      ) y WHERE n <= 3
      ORDER BY candidate_id, cuando DESC, origen`, [ids, ids]) as { rows: Array<Record<string, unknown>> };
    for (const r of rows) {
      const id = String(r['candidate_id']);
      const texto = Number(r['origen']) === 0
        ? [String(r['event_type']), r['channel'], r['note']].filter(Boolean).join(' · ')
        : `Cambio de etapa: ${etapaDe(r['stage_from'] as string | null)} → ${etapaDe(r['stage_to'] as string | null)}`;
      const l = mapa.get(id) ?? [];
      l.push({ cuando: iso(r['cuando'] as Date) as string, texto, quien: (r['quien'] as string | null) ?? null });
      mapa.set(id, l);
    }
    return mapa;
  }
}
