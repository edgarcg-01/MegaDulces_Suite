import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  HrAsignacionCostoDto, HrCeldaCostoDto, HrCostoNominaDto, HrEtiquetaCostoDto, HrPersonasCostoDto,
} from '@megadulces/contracts';
import {
  costoDeNomina, llaveDeCelda, personasDeCelda,
  type AsignacionDeDepartamento, type ConceptoClasificado, type MovimientoConRecibo,
} from './costo-de-nomina';
import { REPO_NOMINA_VIGENTE } from './repo-de-nomina';

/**
 * `[NE.3.4]` R2 — **el costo de nómina por mes, sucursal y área**, y su recorrido hasta la persona.
 * Sólo lee. La cuenta la hace `costoDeNomina` (libs/hr, probada); aquí sólo se lee la base y se
 * traduce a centavos enteros para el contrato.
 *
 * ── De dónde sale cada cosa ─────────────────────────────────────────────────────────────────
 *  · Los importes: `contpaqi_ods.v_nomipaq_movimiento_periodo` (NomiPAQ directo, una sola copia).
 *  · El departamento de cada semana (D2) y sus recibos: `contpaqi_ods.v_nomina_pago_periodo`
 *    filtrado al repositorio vigente (`REPO_NOMINA_VIGENTE`). Sin recibo, el departamento de hoy.
 *  · La sucursal y el área: `hr.payroll_department_map`; la clase de cada cuota:
 *    `hr.payroll_cost_concepts` (las dos con RLS: se leen dentro de la transacción del tenant).
 *  · Los nombres: `analytics.v_erp_branch_catalog` (sucursales), `identity.departments` (áreas) y
 *    `contpaqi_ods.v_nomina_empleado` (personas).
 *
 * ⚠️ La vista de movimientos no tiene índice por periodo: cada lectura recorre la tabla (1–5 s,
 * medido el 2026-12-15). Por eso el tablero trae TODOS los meses en una sola lectura y la pantalla
 * filtra; el índice es deuda con nombre en el tracker.
 */
@Injectable()
export class HrNominaCostoService {
  /** D5: el costo se mira desde 2026. Antes, el puente de RH no tiene vigencia. */
  static readonly DESDE = '2026-01-01';

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private run<T>(fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(tenant, (trx) => fn(trx));
  }

  /** Un `bigint` de centavos al contrato. Revienta antes de mandar un entero que no cabe exacto. */
  static numero(c: bigint): number {
    const n = Number(c);
    if (!Number.isSafeInteger(n)) throw new InternalServerErrorException(`El importe ${c} no cabe exacto en el contrato.`);
    return n;
  }

  private static mes(m: unknown): string {
    const t = String(m ?? '').trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(t)) throw new BadRequestException('El mes va como AAAA-MM.');
    return t;
  }

  private static finDeMes(mes: string): string {
    const [a, m] = mes.split('-').map(Number);
    const d = new Date(Date.UTC(a, m, 0)).getUTCDate();
    return `${mes}-${String(d).padStart(2, '0')}`;
  }

  // ── Leer ────────────────────────────────────────────────────────────────────────────────

  private async movimientos(trx: Knex.Transaction, desde: string, hasta: string): Promise<MovimientoConRecibo[]> {
    const { rows } = await trx.raw(
      `WITH rec AS (
         SELECT btrim(employee_code) AS code, paid_on::date AS pd,
                btrim(max(department)) AS dep, array_agg(DISTINCT payroll_doc::text) AS docs
           FROM contpaqi_ods.v_nomina_pago_periodo
          WHERE source_repo = ? AND paid_on >= ?::date AND paid_on < ?::date + 1
          GROUP BY 1, 2)
       SELECT m.employee_code AS "employeeCode",
              coalesce(m.paid_on, m.period_to)::text AS fecha,
              coalesce(r.dep, btrim(m.current_department)) AS department,
              CASE WHEN r.dep IS NOT NULL THEN 'recibo' ELSE 'actual' END AS "departmentSource",
              m.concept_number AS "conceptNumber", m.concept_kind AS "conceptKind", m.concept,
              m.amount::text AS amount, coalesce(r.docs, '{}'::text[]) AS recibos
         FROM contpaqi_ods.v_nomipaq_movimiento_periodo m
         LEFT JOIN rec r ON r.code = m.employee_code AND r.pd = m.paid_on
        WHERE coalesce(m.paid_on, m.period_to) BETWEEN ?::date AND ?::date`,
      [REPO_NOMINA_VIGENTE, desde, hasta, desde, hasta],
    );
    return rows as MovimientoConRecibo[];
  }

  private async catalogo(trx: Knex.Transaction): Promise<{ asignaciones: AsignacionDeDepartamento[]; conceptos: ConceptoClasificado[] }> {
    const asignaciones = (await trx.raw(
      `SELECT department_name AS "departmentName", branch_code AS "branchCode", area_code AS "areaCode", source,
              valid_from::text AS "validFrom", valid_to::text AS "validTo"
         FROM hr.payroll_department_map WHERE deleted_at IS NULL`,
    )).rows as AsignacionDeDepartamento[];
    const conceptos = (await trx.raw(
      `SELECT concept_number AS "conceptNumber", cost_class AS "costClass", source,
              valid_from::text AS "validFrom", valid_to::text AS "validTo"
         FROM hr.payroll_cost_concepts WHERE deleted_at IS NULL`,
    )).rows as ConceptoClasificado[];
    return { asignaciones, conceptos };
  }

  private async nombres(trx: Knex.Transaction): Promise<{ sucursal: (c: string | null) => HrEtiquetaCostoDto | null; area: (c: string | null) => HrEtiquetaCostoDto | null }> {
    const suc = new Map<string, string>(
      (await trx.raw(`SELECT suc_code, nombre FROM analytics.v_erp_branch_catalog`)).rows
        .map((r: { suc_code: string; nombre: string }) => [r.suc_code, r.nombre]),
    );
    const area = new Map<string, string>(
      (await trx.raw(`SELECT code, name FROM identity.departments WHERE deleted_at IS NULL`)).rows
        .map((r: { code: string; name: string }) => [r.code, r.name]),
    );
    return {
      sucursal: (c) => (c === null ? null : { codigo: c, nombre: suc.get(c) ?? null }),
      area: (c) => (c === null ? null : { codigo: c, nombre: area.get(c) ?? null }),
    };
  }

  /** El tablero: todos los meses desde 2026 (o el rango pedido), por sucursal y área. */
  async tablero(desde?: string, hasta?: string): Promise<HrCostoNominaDto> {
    const d = desde ? HrNominaCostoService.mes(desde) : HrNominaCostoService.DESDE.slice(0, 7);
    const h = hasta ? HrNominaCostoService.mes(hasta) : '9999-12';
    if (d > h) throw new BadRequestException('El mes de inicio va antes del mes final.');
    const ini = `${d}-01` < HrNominaCostoService.DESDE ? HrNominaCostoService.DESDE : `${d}-01`;
    const fin = HrNominaCostoService.finDeMes(h);
    return this.run(async (trx) => {
      const [movs, cat, nom] = [await this.movimientos(trx, ini, fin), await this.catalogo(trx), await this.nombres(trx)];
      const r = costoDeNomina(movs, cat.asignaciones, cat.conceptos);
      const n = HrNominaCostoService.numero;
      const celdas: HrCeldaCostoDto[] = r.celdas.map((c) => ({
        mes: c.mes,
        sucursal: nom.sucursal(c.branchCode),
        area: nom.area(c.areaCode),
        asignacion: c.asignacion,
        percepcionesCentavos: n(c.percepciones),
        cuotasCentavos: n(c.cuotas),
        totalCentavos: n(c.total),
        personas: c.personas,
        departamentos: [...c.departamentos],
        personasSinRecibo: c.personasSinRecibo,
      }));
      const fechas = movs.map((m) => m.fecha).sort();
      return {
        desde: d,
        hasta: hasta ? h : (fechas.length ? fechas[fechas.length - 1].slice(0, 7) : d),
        meses: [...new Set(r.celdas.map((c) => c.mes))].sort().reverse(),
        celdas,
        totales: {
          percepcionesCentavos: n(r.percepciones),
          cuotasCentavos: n(r.cuotas),
          totalCentavos: n(r.total),
          personas: new Set(movs.map((m) => m.employeeCode)).size,
        },
        aparte: r.aparte.map((a) => ({ numero: a.conceptNumber, nombre: a.concept, clase: a.costClass, importeCentavos: n(a.importe) })),
        avisos: {
          usaPropuestas: r.usaPropuestas,
          hayConceptosSinClasificar: r.hayConceptosSinClasificar,
          sinAreaCentavos: n(r.celdas.filter((c) => c.areaCode === null).reduce((t, c) => t + c.total, 0n)),
          sinSucursalCentavos: n(r.celdas.filter((c) => c.branchCode === null).reduce((t, c) => t + c.total, 0n)),
        },
        fuentes: {
          nomipaqHasta: fechas.length ? fechas[fechas.length - 1] : null,
          repoRecibo: REPO_NOMINA_VIGENTE,
        },
      };
    });
  }

  /** Las personas de UNA celda del tablero, con sus semanas y sus recibos. */
  async personas(mes: string, sucursal: string | undefined, area: string | undefined, sinAsignar: boolean): Promise<HrPersonasCostoDto> {
    const m = HrNominaCostoService.mes(mes);
    const branch = sucursal ? String(sucursal).trim() : null;
    const areaCode = area ? String(area).trim() : null;
    if (branch !== null && !/^\d{2}$/.test(branch)) throw new BadRequestException('La sucursal va como su clave de dos dígitos.');
    return this.run(async (trx) => {
      const ini = `${m}-01` < HrNominaCostoService.DESDE ? HrNominaCostoService.DESDE : `${m}-01`;
      const [movs, cat, nom] = [await this.movimientos(trx, ini, HrNominaCostoService.finDeMes(m)), await this.catalogo(trx), await this.nombres(trx)];
      const llave = llaveDeCelda(m, branch, areaCode, sinAsignar);
      const ps = personasDeCelda(movs, cat.asignaciones, cat.conceptos, llave);
      const codigos = ps.map((p) => p.employeeCode);
      const nombres = new Map<string, string>(
        codigos.length
          ? (await trx.raw(
              `SELECT btrim(employee_code) AS code, max(full_name) AS nombre
                 FROM contpaqi_ods.v_nomina_empleado WHERE btrim(employee_code) = ANY(?::text[]) GROUP BY 1`,
              [codigos],
            )).rows.map((r: { code: string; nombre: string }) => [r.code, r.nombre])
          : [],
      );
      // La asignación de la celda: «sin asignar» o, si alguna fila es propuesta, propuesta.
      const tablero = costoDeNomina(movs, cat.asignaciones, cat.conceptos).celdas
        .find((c) => llaveDeCelda(c.mes, c.branchCode, c.areaCode, c.asignacion === 'sin_asignar') === llave);
      const asignacion: HrAsignacionCostoDto = tablero ? tablero.asignacion : sinAsignar ? 'sin_asignar' : 'propuesto';
      const n = HrNominaCostoService.numero;
      return {
        mes: m,
        sucursal: nom.sucursal(branch),
        area: nom.area(areaCode),
        asignacion,
        totalCentavos: n(ps.reduce((t, p) => t + p.total, 0n)),
        personas: ps.map((p) => ({
          codigo: p.employeeCode,
          nombre: nombres.get(p.employeeCode) ?? null,
          percepcionesCentavos: n(p.percepciones),
          cuotasCentavos: n(p.cuotas),
          totalCentavos: n(p.total),
          semanas: p.semanas.map((s) => ({
            fecha: s.fecha,
            departamento: s.department,
            origenDepartamento: s.departmentSource,
            percepcionesCentavos: n(s.percepciones),
            cuotasCentavos: n(s.cuotas),
            totalCentavos: n(s.total),
            recibos: [...s.recibos],
          })),
        })),
      };
    });
  }
}
