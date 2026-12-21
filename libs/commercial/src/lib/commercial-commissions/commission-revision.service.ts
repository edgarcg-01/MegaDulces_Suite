import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';

/**
 * `[RD.C1.6]` / `[RD.C2.7]` — **La revisión de Prevención.** Prevención da su visto bueno a la corrida
 * de una catorcena, o la devuelve diciendo por qué, antes de que Dirección la apruebe.
 *
 * ⛔ El candado NO vive acá: lo pone el disparador `commercial.tg_commission_run_requiere_visto_bueno`
 * (migración `20261221075833_rd_commission_revision_de_prevencion.js`), para que ningún camino que
 * escriba el estado lo salte. Este servicio sólo asienta el acto y lo lee.
 */

/** ⛔ La misma lista que `VEREDICTOS` de la migración (CHECK de la tabla); la prueba las cruza. */
export const VEREDICTOS = ['visto_bueno', 'devuelta'] as const;
export type Veredicto = typeof VEREDICTOS[number];

/** El prefijo con que el disparador marca su rechazo. El servicio de corridas lo traduce a 409. */
export const PREFIJO_RECHAZO = 'RD_REVISION:';

export interface RevisionGuardada {
  id: string;
  run_id: string;
  verdict: Veredicto;
  note: string | null;
  total_a_pagar: number | null;
  total_neto: number | null;
  created_at: string;
  created_by: string;
  created_by_name: string | null;
}

export interface RevisionDeCorrida {
  run_id: string;
  run_status: string;
  /** La última revisión de ESTA corrida, o null si nadie la ha revisado. */
  vigente: RevisionGuardada | null;
  /** Todas las de la catorcena, la más nueva primero; las de corridas anteriores dicen su `run_id`. */
  historial: RevisionGuardada[];
}

export interface GuardarRevision {
  verdict: Veredicto;
  note?: string | null;
  idempotency_key: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valida y normaliza lo que manda la pantalla. Pura, para probarla sin base. */
export function normalizarRevision(b: GuardarRevision): { verdict: Veredicto; note: string | null; idempotency_key: string } {
  const verdict = b?.verdict;
  if (!(VEREDICTOS as readonly string[]).includes(verdict as string)) {
    throw new BadRequestException('Ese veredicto no existe: es «visto bueno» o «devuelta».');
  }
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null;
  if (note && note.length > 1000) throw new BadRequestException('El motivo pasa de 1,000 letras.');
  if (verdict === 'devuelta' && (!note || note.length < 5)) {
    throw new BadRequestException('Para devolverla, escribe qué hay que revisar.');
  }
  if (typeof b.idempotency_key !== 'string' || !UUID.test(b.idempotency_key)) {
    throw new BadRequestException('El campo idempotency_key no es válido.');
  }
  return { verdict: verdict as Veredicto, note, idempotency_key: b.idempotency_key.toLowerCase() };
}

/** La revisión que vale para una corrida: la última de ESA corrida. Las de otra corrida no cuentan. */
export function revisionVigente(historial: RevisionGuardada[], runId: string): RevisionGuardada | null {
  let mejor: RevisionGuardada | null = null;
  for (const r of historial) {
    if (r.run_id !== runId) continue;
    if (!mejor || r.created_at > mejor.created_at || (r.created_at === mejor.created_at && r.id > mejor.id)) mejor = r;
  }
  return mejor;
}

/** Si el error viene del disparador, su texto sin el prefijo; si no, null. */
export function rechazoDeRevision(e: unknown): string | null {
  const msg = (e as { message?: unknown })?.message;
  if (typeof msg !== 'string') return null;
  const i = msg.indexOf(PREFIJO_RECHAZO);
  return i < 0 ? null : msg.slice(i + PREFIJO_RECHAZO.length).trim();
}

@Injectable()
export class CommissionRevisionService {
  private readonly logger = new Logger(CommissionRevisionService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  async leer(runId: string): Promise<RevisionDeCorrida> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const run = await this.corrida(trx, tenantId, runId);
      const rows = await trx.raw(
        `SELECT r.id::text id, r.run_id::text run_id, r.verdict, r.note,
                r.total_a_pagar::float8 total_a_pagar, r.total_neto::float8 total_neto,
                to_char(r.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI:SS.US') created_at,
                r.created_by::text created_by,
                coalesce(nullif(btrim(u.nombre), ''), u.username) created_by_name
           FROM commercial.commission_run_reviews r
           LEFT JOIN identity.users u ON u.id = r.created_by
          WHERE r.tenant_id = ? AND r.period_id = ?
          ORDER BY r.created_at DESC, r.id DESC`, [tenantId, run.period_id]);
      const historial = rows.rows as RevisionGuardada[];
      return { run_id: runId, run_status: run.status, vigente: revisionVigente(historial, runId), historial };
    });
  }

  async registrar(runId: string, body: GuardarRevision): Promise<RevisionDeCorrida> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId;
    if (!userId) throw new BadRequestException('Falta saber quién revisa.');
    if (!UUID.test(runId)) throw new BadRequestException('La corrida no es válida.');
    const r = normalizarRevision(body);
    await this.tk.run(async (trx) => {
      // Bloquea la fila: una revisión y un recálculo o una aprobación a la vez no se cruzan.
      const run = await trx.raw(
        `SELECT id, period_id, status, total_a_pagar, total_neto
           FROM commercial.commission_runs
          WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL
          FOR UPDATE`, [tenantId, runId]);
      const c = run.rows[0];
      if (!c) throw new NotFoundException('Esa corrida ya no existe: puede que se haya vuelto a calcular.');
      // Sólo un borrador se revisa: lo aprobado ya pasó por aquí, lo bloqueado no se aprueba y lo que
      // todavía corre cambia solo.
      if (c.status !== 'borrador') {
        throw new ConflictException(`Esta corrida está «${c.status}»: sólo se revisa una en borrador.`);
      }
      await trx.raw(
        `INSERT INTO commercial.commission_run_reviews
           (tenant_id, period_id, run_id, verdict, note, total_a_pagar, total_neto, idempotency_key, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
        [tenantId, c.period_id, runId, r.verdict, r.note, c.total_a_pagar, c.total_neto, r.idempotency_key, userId]);
    });
    this.logger.log(`[RD.C1.6] corrida ${runId}: ${r.verdict} por ${userId}`);
    return this.leer(runId);
  }

  private async corrida(trx: { raw: (q: string, b: unknown[]) => Promise<{ rows: Record<string, string>[] }> }, tenantId: string, runId: string) {
    if (!UUID.test(runId)) throw new BadRequestException('La corrida no es válida.');
    const r = await trx.raw(
      `SELECT id, period_id::text period_id, status FROM commercial.commission_runs
        WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL`, [tenantId, runId]);
    if (!r.rows[0]) throw new NotFoundException('Esa corrida ya no existe: puede que se haya vuelto a calcular.');
    return r.rows[0] as { id: string; period_id: string; status: string };
  }
}
