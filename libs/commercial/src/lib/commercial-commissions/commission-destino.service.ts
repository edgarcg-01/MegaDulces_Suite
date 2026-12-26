import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';
import { marcarProyectosDelAno, proyectoDeOtroAno } from '@megadulces/contracts';

/** El destino vigente de una solicitud de la Suite (zona|familia) para una catorcena. */
export interface DestinoVigente {
  group_key: string;
  sucursal: string;
  project_code: string;
  project_name: string | null;
  department_code: string;
  department_name: string | null;
  /** Desde qué fecha de pago vale, y de qué catorcena salió. */
  valid_from: string;
  period_no: number | null;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
  /** Si el proyecto es el presupuesto de otro año que la fecha de pago de ESTA catorcena: Kepler la rechazaría. */
  otro_ano: string | null;
}

export interface DestinosDeLaCatorcena {
  pay_date: string;
  destinos: DestinoVigente[];
  /** Nombre de cada código de proyecto y departamento que aparece en lo tecleado de la catorcena. */
  nombres: { proyectos: Record<string, string>; departamentos: Record<string, string> };
}

export interface CatalogoDeDestino {
  sucursal: string;
  pay_date: string;
  proyectos: Array<{ codigo: string; nombre: string; de_otro_ano?: string }>;
  departamentos: Array<{ codigo: string; nombre: string }>;
}

export interface GuardarDestino {
  group_key: string;
  sucursal: string;
  project_code: string;
  department_code: string;
  note?: string | null;
  idempotency_key: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function texto(v: unknown, campo: string, min: number, max: number): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw new BadRequestException(`El campo ${campo} no es válido.`);
  return s;
}

/** La sucursal de Kepler: dos dígitos. Pura, para probarla sin base. */
export function sucursalValida(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!/^[0-9]{2}$/.test(s)) throw new BadRequestException('Elige la sucursal donde se pide.');
  return s;
}

/** Valida y normaliza lo que manda la pantalla. Pura, para probarla sin base. */
export function normalizarDestino(b: GuardarDestino): Required<GuardarDestino> {
  const note = typeof b?.note === 'string' && b.note.trim() ? b.note.trim() : null;
  if (note && note.length > 500) throw new BadRequestException('La nota pasa de 500 letras.');
  if (typeof b?.idempotency_key !== 'string' || !UUID.test(b.idempotency_key)) {
    throw new BadRequestException('El campo idempotency_key no es válido.');
  }
  return {
    group_key: texto(b?.group_key, 'group_key', 3, 120),
    sucursal: sucursalValida(b?.sucursal),
    project_code: texto(b?.project_code, 'proyecto', 1, 30),
    department_code: texto(b?.department_code, 'departamento', 1, 30),
    note,
    idempotency_key: b.idempotency_key.toLowerCase(),
  };
}

/**
 * Por qué un proyecto no sirve para una catorcena que se paga en `fechaPago`, o null si sirve. Es la
 * MISMA regla con la que la solicitud de gasto de la Suite frena un presupuesto de otro año
 * (`proyectoDeOtroAno`, `[PGP.122.24]`): lo que aquí pasa, allá no se rechaza por el año.
 */
export function avisoDeAno(project: string, fechaPago: string): string | null {
  const m = proyectoDeOtroAno(project, fechaPago);
  return m ? `${m.charAt(0).toUpperCase()}${m.slice(1)}: Kepler la rechazaría` : null;
}

type Trx = { raw: (sql: string, b?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> };

/**
 * `[RD.C2.6]` A dónde va cada solicitud de comisiones: sucursal, proyecto y departamento de Kepler
 * por zona y tipo, con vigencia (ley 5). Sólo agrega filas; vale, para cada catorcena, la de
 * `valid_from` más reciente que no pase de su fecha de pago. Nada va a Kepler.
 *
 * El catálogo es el de Kepler por sucursal (`kepler_ods.kdcp` proyectos, `kdc3` departamentos), el
 * mismo que usa la solicitud de gasto.
 */
@Injectable()
export class CommissionDestinoService {
  private readonly logger = new Logger(CommissionDestinoService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  async leer(periodId: string): Promise<DestinosDeLaCatorcena> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const pago = await this.fechaDePago(trx as unknown as Trx, tenantId, periodId);
      const r = await trx.raw(
        `SELECT d.group_key, d.sucursal, d.project_code, d.department_code, d.note,
                to_char(d.valid_from, 'YYYY-MM-DD') valid_from, p.period_no,
                to_char(d.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI:SS') created_at,
                coalesce(nullif(btrim(u.nombre), ''), u.username) created_by_name,
                (SELECT btrim(c.c2) FROM kepler_ods.kdcp c WHERE c.sucursal = d.sucursal AND btrim(c.c1) = d.project_code LIMIT 1) project_name,
                (SELECT btrim(c.c2) FROM kepler_ods.kdc3 c WHERE c.sucursal = d.sucursal AND btrim(c.c1) = d.department_code LIMIT 1) department_name
           FROM (
             SELECT DISTINCT ON (group_key) *
               FROM commercial.commission_request_destinations
              WHERE tenant_id = ? AND valid_from <= ?::date
              ORDER BY group_key, valid_from DESC, created_at DESC, id DESC) d
           LEFT JOIN commercial.commission_periods p ON p.id = d.period_id
           LEFT JOIN identity.users u ON u.id = d.created_by
          ORDER BY d.group_key`, [tenantId, pago]);
      const destinos = (r.rows as unknown as DestinoVigente[]).map((d) => ({ ...d, otro_ano: avisoDeAno(d.project_code, pago) }));

      // Los nombres de lo tecleado, para decir en palabras qué presupuesto y departamento usó Prevención.
      const t = await trx.raw(
        `SELECT DISTINCT sucursal, project_code, department_code
           FROM analytics.v_rd_commission_solicitudes_tecleadas
          WHERE tenant_id = ? AND period_id = ?`, [tenantId, periodId]);
      const proyectos: Record<string, string> = {};
      const departamentos: Record<string, string> = {};
      for (const f of t.rows as Array<{ sucursal: string; project_code: string | null; department_code: string | null }>) {
        if (f.project_code && !(f.project_code in proyectos)) {
          const n = await trx.raw(`SELECT btrim(c2) n FROM kepler_ods.kdcp WHERE sucursal = ? AND btrim(c1) = ? LIMIT 1`, [f.sucursal, f.project_code]);
          if (n.rows[0]?.n) proyectos[f.project_code] = String(n.rows[0].n);
        }
        if (f.department_code && !(f.department_code in departamentos)) {
          const n = await trx.raw(`SELECT btrim(c2) n FROM kepler_ods.kdc3 WHERE sucursal = ? AND btrim(c1) = ? LIMIT 1`, [f.sucursal, f.department_code]);
          if (n.rows[0]?.n) departamentos[f.department_code] = String(n.rows[0].n);
        }
      }
      return { pay_date: pago, destinos, nombres: { proyectos, departamentos } };
    });
  }

  /** Los proyectos y departamentos de una sucursal, con cada proyecto marcado si es de otro año que el pago. */
  async catalogo(periodId: string, sucursalRaw: unknown): Promise<CatalogoDeDestino> {
    const tenantId = this.tenantCtx.requireTenantId();
    const sucursal = sucursalValida(sucursalRaw);
    return this.tk.run(async (trx) => {
      const pago = await this.fechaDePago(trx as unknown as Trx, tenantId, periodId);
      const pr = await trx.raw(
        `SELECT DISTINCT ON (btrim(c1)) btrim(c1) codigo, btrim(c2) nombre FROM kepler_ods.kdcp WHERE sucursal = ? ORDER BY btrim(c1)`, [sucursal]);
      const de = await trx.raw(
        `SELECT DISTINCT ON (btrim(c1)) btrim(c1) codigo, btrim(c2) nombre FROM kepler_ods.kdc3 WHERE sucursal = ? ORDER BY btrim(c1)`, [sucursal]);
      return {
        sucursal, pay_date: pago,
        proyectos: marcarProyectosDelAno(pr.rows as Array<{ codigo: string; nombre: string }>, pago),
        departamentos: de.rows as Array<{ codigo: string; nombre: string }>,
      };
    });
  }

  async guardar(periodId: string, body: GuardarDestino): Promise<DestinosDeLaCatorcena> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId;
    if (!userId) throw new BadRequestException('No se sabe quién guarda: vuelve a entrar.');
    const d = normalizarDestino(body);
    await this.tk.run(async (trx) => {
      const t = trx as unknown as Trx;
      const pago = await this.fechaDePago(t, tenantId, periodId);
      const pr = await t.raw(`SELECT 1 FROM kepler_ods.kdcp WHERE sucursal = ? AND btrim(c1) = ? LIMIT 1`, [d.sucursal, d.project_code]);
      if (!pr.rows.length) throw new BadRequestException(`El proyecto ${d.project_code} no está en el catálogo de Kepler de esa sucursal.`);
      const de = await t.raw(`SELECT 1 FROM kepler_ods.kdc3 WHERE sucursal = ? AND btrim(c1) = ? LIMIT 1`, [d.sucursal, d.department_code]);
      if (!de.rows.length) throw new BadRequestException(`El departamento ${d.department_code} no está en el catálogo de Kepler de esa sucursal.`);
      const ano = avisoDeAno(d.project_code, pago);
      if (ano) throw new BadRequestException(`${ano}. Elige el presupuesto del año en que se paga esta catorcena.`);
      await t.raw(
        `INSERT INTO commercial.commission_request_destinations
           (tenant_id, group_key, period_id, valid_from, sucursal, project_code, department_code, note, idempotency_key, created_by)
         VALUES (?, ?, ?, ?::date, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
        [tenantId, d.group_key, periodId, pago, d.sucursal, d.project_code, d.department_code, d.note, d.idempotency_key, userId]);
    });
    this.logger.log(`[RD.C2.6] destino ${d.group_key} → ${d.sucursal} ${d.project_code} ${d.department_code} desde ${periodId} por ${userId}`);
    return this.leer(periodId);
  }

  private async fechaDePago(trx: Trx, tenantId: string, periodId: string): Promise<string> {
    const r = await trx.raw(
      `SELECT to_char(pay_date, 'YYYY-MM-DD') pay_date FROM commercial.commission_periods
        WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL`, [tenantId, periodId]);
    if (!r.rows.length) throw new NotFoundException('No existe esa catorcena.');
    const pago = r.rows[0]['pay_date'];
    if (typeof pago !== 'string') throw new BadRequestException('Esa catorcena no tiene fecha de pago.');
    return pago;
  }
}
