import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';

/**
 * Por qué difiere un renglón. ⛔ La misma lista que `MOTIVOS` de la migración
 * `20261220185908_rd_commission_cotejo_de_solicitudes.js` (CHECK de la tabla); la prueba las cruza.
 */
export const MOTIVOS_DIFERENCIA = [
  'rounding', 'other_deduction', 'different_person', 'not_in_suite', 'typing_error', 'suite_error', 'other',
] as const;
export type MotivoDiferencia = typeof MOTIVOS_DIFERENCIA[number];

export interface ParejaGuardada {
  group_key: string;
  /** NULL = se dijo a propósito que no se compara con ninguna. */
  proof_id: string | null;
  created_at: string;
  created_by_name: string | null;
}

export interface ExplicacionGuardada {
  group_key: string;
  row_key: string;
  route_code: string | null;
  proof_id: string | null;
  line_no: number | null;
  suite_amount: number | null;
  typed_amount: number | null;
  reason_code: MotivoDiferencia | null;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
}

export interface CotejoGuardado {
  parejas: ParejaGuardada[];
  explicaciones: ExplicacionGuardada[];
}

export interface GuardarPareja {
  group_key: string;
  proof_id: string | null;
  idempotency_key: string;
}

export interface GuardarExplicacion {
  group_key: string;
  row_key: string;
  route_code?: string | null;
  proof_id?: string | null;
  line_no?: number | null;
  suite_amount?: number | null;
  typed_amount?: number | null;
  reason_code: MotivoDiferencia | null;
  note?: string | null;
  idempotency_key: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function texto(v: unknown, campo: string, min: number, max: number): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw new BadRequestException(`El campo ${campo} no es válido.`);
  return s;
}
function uuid(v: unknown, campo: string): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new BadRequestException(`El campo ${campo} no es válido.`);
  return v.toLowerCase();
}
function uuidONulo(v: unknown, campo: string): string | null {
  return v == null || v === '' ? null : uuid(v, campo);
}
function monto(v: unknown, campo: string): number | null {
  if (v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) >= 1e12) throw new BadRequestException(`El campo ${campo} no es válido.`);
  return Math.round(n * 100) / 100;
}

/** Valida y normaliza lo que manda la pantalla para explicar un renglón. Pura, para probarla sin base. */
export function normalizarExplicacion(b: GuardarExplicacion): Required<GuardarExplicacion> {
  const reason = b.reason_code ?? null;
  if (reason !== null && !(MOTIVOS_DIFERENCIA as readonly string[]).includes(reason)) {
    throw new BadRequestException('Ese motivo no existe.');
  }
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null;
  if (note && note.length > 500) throw new BadRequestException('La nota pasa de 500 letras.');
  if (reason === 'other' && (!note || note.length < 3)) {
    throw new BadRequestException('Con «otra razón», escribe cuál.');
  }
  const line = b.line_no == null ? null : Number(b.line_no);
  if (line !== null && (!Number.isInteger(line) || line < 0)) throw new BadRequestException('El renglón no es válido.');
  return {
    group_key: texto(b.group_key, 'group_key', 3, 120),
    row_key: texto(b.row_key, 'row_key', 3, 120),
    route_code: b.route_code == null || b.route_code === '' ? null : texto(b.route_code, 'route_code', 1, 20),
    proof_id: uuidONulo(b.proof_id, 'proof_id'),
    line_no: line,
    suite_amount: monto(b.suite_amount, 'suite_amount'),
    typed_amount: monto(b.typed_amount, 'typed_amount'),
    reason_code: reason,
    note,
    idempotency_key: uuid(b.idempotency_key, 'idempotency_key'),
  };
}

/**
 * `[RD.C2.5]` El cotejo de las solicitudes de una catorcena: con qué tecleada se compara cada
 * solicitud de la Suite y por qué difiere cada renglón. Sólo agrega filas (la app no tiene UPDATE ni
 * DELETE); vale la última por llave. Nada va a Kepler.
 *
 * El nombre de quien guardó sale de `identity.users.nombre` (la app la puede leer, medido el 2026-12-20).
 */
@Injectable()
export class CommissionCotejoService {
  private readonly logger = new Logger(CommissionCotejoService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  async leer(periodId: string): Promise<CotejoGuardado> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const parejas = await trx.raw(
        `SELECT DISTINCT ON (p.group_key) p.group_key, p.proof_id::text proof_id,
                to_char(p.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI:SS') created_at,
                coalesce(nullif(btrim(u.nombre), ''), u.username) created_by_name
           FROM commercial.commission_request_pairings p
           LEFT JOIN identity.users u ON u.id = p.created_by
          WHERE p.tenant_id = ? AND p.period_id = ?
          ORDER BY p.group_key, p.created_at DESC, p.id DESC`, [tenantId, periodId]);
      const notas = await trx.raw(
        `SELECT * FROM (
           SELECT DISTINCT ON (n.group_key, n.row_key) n.group_key, n.row_key, n.route_code,
                  n.proof_id::text proof_id, n.line_no, n.suite_amount::float8 suite_amount,
                  n.typed_amount::float8 typed_amount, n.reason_code, n.note,
                  to_char(n.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI:SS') created_at,
                  coalesce(nullif(btrim(u.nombre), ''), u.username) created_by_name
             FROM commercial.commission_request_explanations n
             LEFT JOIN identity.users u ON u.id = n.created_by
            WHERE n.tenant_id = ? AND n.period_id = ?
            ORDER BY n.group_key, n.row_key, n.created_at DESC, n.id DESC) x
          WHERE x.reason_code IS NOT NULL`, [tenantId, periodId]);
      return {
        parejas: parejas.rows as ParejaGuardada[],
        explicaciones: notas.rows as ExplicacionGuardada[],
      };
    });
  }

  async guardarPareja(periodId: string, body: GuardarPareja): Promise<CotejoGuardado> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.usuario();
    const group = texto(body?.group_key, 'group_key', 3, 120);
    const proof = uuidONulo(body?.proof_id, 'proof_id');
    const idem = uuid(body?.idempotency_key, 'idempotency_key');
    await this.tk.run(async (trx) => {
      await this.periodoExiste(trx, tenantId, periodId);
      // Dos personas emparejando la misma catorcena a la vez no deben dejar una tecleada en dos lados.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext('rd_cotejo:' || ?))`, [periodId]);
      if (proof) {
        const es = await trx.raw(
          `SELECT 1 FROM analytics.v_rd_commission_solicitudes_tecleadas
            WHERE tenant_id = ? AND period_id = ? AND proof_id = ? AND status <> 'rechazada' LIMIT 1`,
          [tenantId, periodId, proof]);
        if (!es.rows.length) throw new BadRequestException('Esa solicitud no es de esta catorcena o fue rechazada.');
        const otra = await trx.raw(
          `SELECT group_key FROM (
             SELECT DISTINCT ON (group_key) group_key, proof_id
               FROM commercial.commission_request_pairings
              WHERE tenant_id = ? AND period_id = ?
              ORDER BY group_key, created_at DESC, id DESC) v
            WHERE v.proof_id = ? AND v.group_key <> ?`, [tenantId, periodId, proof, group]);
        if (otra.rows.length) {
          throw new ConflictException(`Esa solicitud ya se compara con ${String(otra.rows[0].group_key).replace('|', ' · ')}.`);
        }
      }
      await trx.raw(
        `INSERT INTO commercial.commission_request_pairings
           (tenant_id, period_id, group_key, proof_id, idempotency_key, created_by)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
        [tenantId, periodId, group, proof, idem, userId]);
    });
    this.logger.log(`[RD.C2.5] pareja ${periodId} ${group} → ${proof ?? 'ninguna'} por ${userId}`);
    return this.leer(periodId);
  }

  async guardarExplicacion(periodId: string, body: GuardarExplicacion): Promise<CotejoGuardado> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.usuario();
    const e = normalizarExplicacion(body ?? ({} as GuardarExplicacion));
    await this.tk.run(async (trx) => {
      await this.periodoExiste(trx, tenantId, periodId);
      await trx.raw(
        `INSERT INTO commercial.commission_request_explanations
           (tenant_id, period_id, group_key, row_key, route_code, proof_id, line_no,
            suite_amount, typed_amount, reason_code, note, idempotency_key, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
        [tenantId, periodId, e.group_key, e.row_key, e.route_code, e.proof_id, e.line_no,
          e.suite_amount, e.typed_amount, e.reason_code, e.note, e.idempotency_key, userId]);
    });
    this.logger.log(`[RD.C2.5] explicación ${periodId} ${e.group_key} ${e.row_key} → ${e.reason_code ?? 'quitada'} por ${userId}`);
    return this.leer(periodId);
  }

  private usuario(): string {
    const id = this.tenantCtx.get()?.userId;
    if (!id) throw new BadRequestException('No se sabe quién guarda: vuelve a entrar.');
    return id;
  }

  private async periodoExiste(trx: { raw: (sql: string, b: unknown[]) => Promise<{ rows: unknown[] }> },
    tenantId: string, periodId: string): Promise<void> {
    const r = await trx.raw(
      `SELECT 1 FROM commercial.commission_periods WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL`,
      [tenantId, periodId]);
    if (!r.rows.length) throw new NotFoundException('No existe esa catorcena.');
  }
}
