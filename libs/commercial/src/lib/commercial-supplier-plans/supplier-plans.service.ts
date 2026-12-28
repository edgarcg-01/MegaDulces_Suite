import { Injectable, BadRequestException, NotFoundException, ConflictException, ServiceUnavailableException, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  DINERO_DEL_PLAN,
  pesosACentavos,
  type AcuerdoLigadoAlPlan,
  type AcuerdoSinRenglonDelAnio,
  type AjusteAgregado,
  type ApoyoRenglonPlan,
  type AvancePlanProveedor,
  type BandejaDePlanes,
  type BorradorGuardado,
  type CambioDeEstadoDelPlan,
  type CanalRenglonPlan,
  type CatalogosDelPlan,
  type CifrasDelPlan,
  type ConteosDelPlan,
  type DetalleDelPlan,
  type EvidenciaDelPlan,
  type EvidenciaPlanTipo,
  type PlanAbierto,
  type RenglonCancelado,
  type RenglonDelPlan,
  type TotalesDePlanes,
} from '@megadulces/contracts';
import { TenantKnexService, TenantContextService, ObjectStorageService, todayMx, cambiarEstado, historialDeEstados } from '@megadulces/platform-core';
import { revisarArchivoMkt } from '../commercial-promo-agreements/promo-agreements.archivo';
import type { AgreementStatus } from '../commercial-promo-agreements/promo-agreements.mapper';
import {
  ANIO_MAXIMO,
  ANIO_MINIMO,
  CANALES,
  ESTADOS_QUE_IMPIDEN_CANCELAR,
  TIPOS_DE_APOYO,
  nombreDelMes,
  revisarAgregarEnAjuste,
  revisarCancelarPlan,
  revisarCancelarRenglon,
  revisarCerrarPlan,
  revisarComprometer,
  revisarCrearPlan,
  revisarGuardarRenglones,
  type AjusteAgregarDto,
  type CatalogosRenglon,
  type EstadoPlan,
  type EstadoRenglon,
  type PlanEnRegla,
  type RenglonGuardado,
} from './supplier-plans.reglas';
import { calcularAvance, sumarAvances, type AcuerdoParaAvance, type AvancePlan, type Cifras, type RenglonParaAvance, type TotalesDelAnio } from './supplier-plans.avance';
import { revisarSubidaEvidencia } from './supplier-plans.evidencia';
import { tomarCandadosDelPlan } from './supplier-plans.candado';

/**
 * `[PAM.1.7]` R1.3 · C2a — El plan del proveedor: abrirlo, capturar sus renglones, comprometerlo, ajustarlo, cerrarlo
 * o cancelarlo, su evidencia y su avance. Ficha R1.3 de `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`.
 *
 *  · Las reglas son puras (`supplier-plans.reglas`, `supplier-plans.evidencia`) y la cuenta del avance también
 *    (`supplier-plans.avance`, la misma que la vista). Aquí sólo se lee, se bloquea y se escribe.
 *  · Todo camino que escribe toma primero el candado por proveedor y año, y después el plan: el orden es candado →
 *    plan → renglón → acuerdo (ficha, «Por dónde pasa cada camino que escribe»). La liga del acuerdo (C2b) toma el
 *    mismo candado.
 *  · El estado del plan y del renglón pasa por `cambiarEstado` (la máquina compartida): quién y por qué quedan en
 *    `analytics.state_transitions`.
 *  · El dinero viaja en centavos enteros como texto, con su moneda y su base dichas (`money`), y sólo a quien tiene
 *    la llave de gestionar Acuerdos; quien sólo ve recibe conteos y porcentajes, sin montos ni evidencia (D40).
 */

const PLAN = 'commercial.mkt_supplier_plans';
const RENGLON = 'commercial.mkt_supplier_plan_lines';
const EVIDENCIA = 'commercial.mkt_supplier_plan_files';
const ACUERDO = 'commercial.promo_agreements';

/** Lo que multer entrega (sin depender de `Express.Multer`). */
export interface ArchivoSubidoPlan {
  buffer: Buffer;
  size: number;
  originalname?: string;
  mimetype?: string;
}

export interface UsuarioPlan {
  id?: string;
  username?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Un id que no es UUID no se manda a Postgres (daría 500 por el tipo): para la regla, no existe. */
const comoUuid = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v.trim()) ? v.trim().toLowerCase() : null);

/** Lo que es choque con el estado de la base (409); lo demás es un dato mal mandado (400). */
const CONFLICTOS = new Set([
  'estado', 'version', 'renglon_no_es_del_plan', 'sin_renglones', 'sin_evidencia', 'con_firmados', 'ultimo_renglon',
  'antes_del_fin', 'ajuste_sin_comprometer', 'llave_de_otro_plan',
]);

/** Un rechazo de la regla se vuelve 409 o 400 con la frase que ve la persona, y el renglón si lo dice. */
function rechazar(v: { codigo: string; motivo: string; indice?: number }): never {
  const cuerpo = { codigo: v.codigo, message: v.motivo, ...(v.indice === undefined ? {} : { indice: v.indice }) };
  if (CONFLICTOS.has(v.codigo)) throw new ConflictException({ statusCode: 409, ...cuerpo });
  throw new BadRequestException({ statusCode: 400, ...cuerpo });
}

/** Quien compromete, cierra o cancela queda escrito; sin su id la base no lo acepta. */
function exigirQuien(u: UsuarioPlan): string {
  const id = comoUuid(u?.id);
  if (!id) throw new BadRequestException({ statusCode: 400, codigo: 'sin_usuario', message: 'No se sabe quién eres: vuelve a entrar.' });
  return id;
}

const texto = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
const centavos = (v: unknown): string => pesosACentavos(String(v)).toString();
/** Una marca de tiempo de la base, como texto ISO: el JSON dice lo mismo que el contrato. */
const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? null : String(v));
const textoONulo = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
/**
 * Una columna `date`, como texto `YYYY-MM-DD` desde Postgres. Si llegara como `Date`, node-pg la arma a la medianoche
 * del proceso, y el día que sale depende de la zona con la que corre (en UTC, el 1 de marzo se leía 28 de febrero).
 */
const fechaSql = (trx: Knex.Transaction, columna: string, alias: string): Knex.Raw => trx.raw(`to_char(??, 'YYYY-MM-DD') AS ??`, [columna, alias]);

function evidenciaJson(f: Record<string, unknown>): EvidenciaDelPlan {
  return {
    id: String(f['id']),
    line_id: textoONulo(f['line_id']),
    kind: f['kind'] as EvidenciaPlanTipo,
    file_name: String(f['file_name']),
    mime_type: String(f['mime_type']),
    size_bytes: Number(f['size_bytes']),
    note: textoONulo(f['note']),
    uploaded_by_username: textoONulo(f['uploaded_by_username']),
    uploaded_at: iso(f['uploaded_at']),
  };
}

interface PlanFila extends PlanEnRegla {
  id: string;
  supplier_id: string;
}

// ── Cómo se escribe el avance en el JSON ──────────────────────────────────────────────────────────

/** Con montos: los nombres de los conteos y porcentajes son los de la vista `v_mkt_supplier_plan_progress`. */
function cifrasConMontos(c: Cifras): CifrasDelPlan {
  return {
    committed_cents: c.comprometido === null ? null : c.comprometido.toString(),
    signed_cents: c.firmado.toString(),
    fulfilled_cents: c.cumplido.toString(),
    not_fulfilled_cents: c.no_cumplio.toString(),
    agreements_signed: c.acuerdos_firmados,
    agreements_signed_without_amount: c.firmados_sin_monto,
    agreements_fulfilled: c.acuerdos_cumplidos,
    agreements_fulfilled_without_amount: c.cumplidos_sin_monto,
    agreements_not_fulfilled: c.acuerdos_no_cumplidos,
    agreements_not_fulfilled_without_amount: c.no_cumplidos_sin_monto,
    signed_pct: c.porcentaje_firmado,
    fulfilled_pct: c.porcentaje_cumplido,
  };
}

/** Sin montos (D40): conteos y porcentajes. Ninguna clave de dinero viaja, ni en `null`. */
function cifrasSinMontos(c: Cifras): ConteosDelPlan {
  return {
    agreements_signed: c.acuerdos_firmados,
    agreements_signed_without_amount: c.firmados_sin_monto,
    agreements_fulfilled: c.acuerdos_cumplidos,
    agreements_not_fulfilled: c.acuerdos_no_cumplidos,
    signed_pct: c.porcentaje_firmado,
    fulfilled_pct: c.porcentaje_cumplido,
  };
}

function avanceDelPlan(a: AvancePlan, verMontos: boolean): AvancePlanProveedor {
  return verMontos
    ? { ...cifrasConMontos(a), pending_commit_cents: a.por_comprometer === null ? null : a.por_comprometer.toString(), lines_active: a.renglones_activos }
    : { ...cifrasSinMontos(a), lines_active: a.renglones_activos };
}

function totalesDelAnio(t: TotalesDelAnio, verMontos: boolean): TotalesDePlanes {
  const planes = { plans_committed: t.planes_comprometidos, plans_closed: t.planes_cerrados, plans_draft: t.planes_en_borrador };
  return verMontos
    ? { ...cifrasConMontos(t), pending_commit_cents: t.por_comprometer.toString(), ...planes }
    : { ...cifrasSinMontos(t), ...planes };
}

@Injectable()
export class SupplierPlansService {
  private readonly logger = new Logger(SupplierPlansService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    /** La evidencia del plan va al mismo almacén privado que la de Acuerdos (URL firmada al abrir). */
    private readonly storage: ObjectStorageService,
  ) {}

  // ───────────────────────────────────────────────────────────────────────────────────────────────
  // LECTURA
  // ───────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * La bandeja del año: cada plan con su avance, la tira del año y cuántos acuerdos del plan no tienen renglón.
   * Los planes cancelados vienen con su estado y no suman a la tira.
   */
  async listar(year: unknown, verMontos: boolean): Promise<BandejaDePlanes> {
    const anio = Number(year);
    if (!Number.isInteger(anio) || anio < ANIO_MINIMO || anio > ANIO_MAXIMO) {
      rechazar({ codigo: 'anio_invalido', motivo: 'Elige el año del plan.' });
    }
    return this.tk.run(async (trx) => {
      const planes = (await trx(`${PLAN} as p`)
        .join('catalog.suppliers as s', function (this: Knex.JoinClause) {
          this.on('s.tenant_id', 'p.tenant_id').andOn('s.id', 'p.supplier_id');
        })
        .select('p.id', 'p.supplier_id', 's.code as supplier_code', 's.name as supplier_name', 'p.plan_year', 'p.status',
          'p.version', 'p.committed_at', 'p.committed_by_username', 'p.updated_at')
        .where('p.plan_year', anio)
        .whereNull('p.deleted_at')
        .orderBy([{ column: 's.name' }, { column: 'p.id' }])) as Array<Record<string, unknown>>;

      const renglones = (await trx(`${RENGLON} as l`)
        .join(`${PLAN} as p`, function (this: Knex.JoinClause) {
          this.on('p.tenant_id', 'l.tenant_id').andOn('p.id', 'l.plan_id');
        })
        .select('l.id', 'l.plan_id', 'l.status', 'l.amount_mxn_before_vat')
        .where('p.plan_year', anio)
        .whereNull('p.deleted_at')
        .whereNull('l.deleted_at')) as Array<{ id: string; plan_id: string; status: EstadoRenglon; amount_mxn_before_vat: string }>;

      const acuerdos = (await trx(`${ACUERDO} as a`)
        .join(`${RENGLON} as l`, function (this: Knex.JoinClause) {
          this.on('l.tenant_id', 'a.tenant_id').andOn('l.id', 'a.supplier_plan_line_id');
        })
        .join(`${PLAN} as p`, function (this: Knex.JoinClause) {
          this.on('p.tenant_id', 'l.tenant_id').andOn('p.id', 'l.plan_id');
        })
        .select('a.id', 'a.supplier_plan_line_id', 'a.status', 'a.monto', 'l.plan_id')
        .where('p.plan_year', anio)
        .whereNull('p.deleted_at')
        .whereNull('a.deleted_at')) as Array<{ id: string; supplier_plan_line_id: string; status: AgreementStatus; monto: unknown; plan_id: string }>;

      // [PAM.1.7] C3: la cifra «acuerdos del plan sin renglón» se abre a sus acuerdos (la lista y el conteo salen del
      // mismo filtro). A quien sólo ve Acuerdos, el conteo: la lista de acuerdos es de quien gestiona (D40).
      const listaSinRenglon = verMontos ? await this.acuerdosSinRenglonDelAnio(trx, anio) : null;
      const sinRenglon = listaSinRenglon ? listaSinRenglon.length : await this.contarSinRenglon(trx, anio, null);

      const renglonesDe = agrupar(renglones, (r) => r.plan_id);
      const acuerdosDe = agrupar(acuerdos, (a) => a.plan_id);
      const avances = planes.map((p) =>
        calcularAvance(
          { status: p['status'] as EstadoPlan },
          (renglonesDe.get(String(p['id'])) ?? []).map(paraAvance),
          (acuerdosDe.get(String(p['id'])) ?? []).map(acuerdoParaAvance),
        ),
      );

      return {
        year: anio,
        money: verMontos ? DINERO_DEL_PLAN : null,
        totals: totalesDelAnio(sumarAvances(avances), verMontos),
        agreements_without_line: sinRenglon,
        agreements_without_line_list: listaSinRenglon,
        plans: planes.map((p, i) => ({
          id: String(p['id']),
          supplier: { id: String(p['supplier_id']), code: String(p['supplier_code']), name: String(p['supplier_name']) },
          plan_year: Number(p['plan_year']),
          status: p['status'] as EstadoPlan,
          version: Number(p['version']),
          committed_at: iso(p['committed_at']),
          committed_by_username: textoONulo(p['committed_by_username']),
          updated_at: iso(p['updated_at']),
          progress: avanceDelPlan(avances[i], verMontos),
        })),
      };
    });
  }

  /** El plan con sus renglones por mes, su avance y, a quien gestiona Acuerdos, los acuerdos, montos y evidencia. */
  async obtener(id: string, verMontos: boolean): Promise<DetalleDelPlan> {
    return this.tk.run((trx) => this.leerDetalle(trx, id, verMontos));
  }

  private async leerDetalle(trx: Knex.Transaction, id: string, verMontos: boolean): Promise<DetalleDelPlan> {
    const pid = comoUuid(id);
    if (!pid) throw new NotFoundException('Plan no encontrado');
    const tenantId = this.tenantCtx.requireTenantId();
    const p = (await trx(`${PLAN} as p`)
      .join('catalog.suppliers as s', function (this: Knex.JoinClause) {
        this.on('s.tenant_id', 'p.tenant_id').andOn('s.id', 'p.supplier_id');
      })
      .select('p.*', 's.code as supplier_code', 's.name as supplier_name')
      .where('p.id', pid)
      .whereNull('p.deleted_at')
      .first()) as Record<string, unknown> | undefined;
    if (!p) throw new NotFoundException('Plan no encontrado');
    const anio = Number(p['plan_year']);
    const estado = p['status'] as EstadoPlan;

    const renglones = (await trx(`${RENGLON} as l`)
      .leftJoin('commercial.mkt_activities as act', function (this: Knex.JoinClause) {
        this.on('act.tenant_id', 'l.tenant_id').andOn('act.id', 'l.activity_id');
      })
      .leftJoin('catalog.seasons as t', function (this: Knex.JoinClause) {
        this.on('t.tenant_id', 'l.tenant_id').andOn('t.id', 'l.season_id');
      })
      .leftJoin('budget.v_campaign_options as c', function (this: Knex.JoinClause) {
        this.on('c.tenant_id', 'l.tenant_id').andOn('c.id', 'l.campaign_id');
      })
      .select('l.id', fechaSql(trx, 'l.month', 'month'), 'l.season_id', 't.name as season_name', 'l.campaign_id', 'c.name as campaign_name',
        'l.activity_id', 'act.label as activity_label', 'l.channel', 'l.support_type', 'l.description',
        'l.amount_mxn_before_vat', 'l.status', 'l.adjust_reason', 'l.cancel_reason', 'l.cancelled_at',
        'l.cancelled_by_username', 'l.created_at')
      .where('l.plan_id', pid)
      .whereNull('l.deleted_at')
      .orderBy([{ column: 'l.month' }, { column: 'l.created_at' }, { column: 'l.id' }])) as Array<Record<string, unknown>>;

    const acuerdos = (await trx(`${ACUERDO} as a`)
      .join(`${RENGLON} as l`, function (this: Knex.JoinClause) {
        this.on('l.tenant_id', 'a.tenant_id').andOn('l.id', 'a.supplier_plan_line_id');
      })
      .select('a.id', 'a.folio', 'a.status', fechaSql(trx, 'a.vigencia_desde', 'vigencia_desde'), 'a.mecanica',
        'a.monto', 'a.supplier_plan_line_id')
      .where('l.plan_id', pid)
      .whereNull('a.deleted_at')
      .orderBy([{ column: 'a.vigencia_desde' }, { column: 'a.id' }])) as Array<Record<string, unknown>>;

    const avance = calcularAvance(
      { status: estado },
      renglones.map((r) => paraAvance({ id: String(r['id']), status: r['status'] as EstadoRenglon, amount_mxn_before_vat: String(r['amount_mxn_before_vat']) })),
      acuerdos.map((a) => acuerdoParaAvance({ id: String(a['id']), supplier_plan_line_id: String(a['supplier_plan_line_id']), status: a['status'] as AgreementStatus, monto: a['monto'] })),
    );
    const avanceDe = new Map(avance.renglones.map((r) => [r.id, r]));
    const acuerdosDe = agrupar(acuerdos, (a) => String(a['supplier_plan_line_id']));

    const sinRenglon = (await trx(ACUERDO)
      .select('id', 'folio', 'status', fechaSql(trx, 'vigencia_desde', 'vigencia_desde'), 'mecanica', 'monto')
      .where({ origin: 'plan_proveedor', supplier_id: p['supplier_id'] })
      .whereNull('supplier_plan_line_id')
      .whereNot('status', 'cancelado')
      .whereNull('deleted_at')
      .whereRaw('commercial.mkt_plan_year(vigencia_desde) = ?', [anio])
      .orderBy([{ column: 'vigencia_desde' }, { column: 'id' }])) as Array<Record<string, unknown>>;

    const archivos = verMontos
      ? ((await trx(EVIDENCIA)
          .select('id', 'line_id', 'kind', 'file_name', 'mime_type', 'size_bytes', 'note', 'uploaded_by_username', 'uploaded_at')
          .where('plan_id', pid)
          .whereNull('deleted_at')
          .orderBy([{ column: 'uploaded_at' }, { column: 'id' }])) as Array<Record<string, unknown>>)
      : null;

    const historial = await historialDeEstados(trx, { tenantId, table: PLAN, id: pid });

    const acuerdoJson = (a: Record<string, unknown>): AcuerdoLigadoAlPlan => ({
      id: String(a['id']),
      folio: (a['folio'] as string | null) ?? null,
      status: a['status'] as AgreementStatus,
      vigencia_desde: textoONulo(a['vigencia_desde']),
      mecanica: (a['mecanica'] as string | null) ?? null,
      amount_cents: a['monto'] === null || a['monto'] === undefined ? null : centavos(a['monto']),
    });

    return {
      id: pid,
      supplier: { id: String(p['supplier_id']), code: String(p['supplier_code']), name: String(p['supplier_name']) },
      plan_year: anio,
      status: estado,
      version: Number(p['version']),
      committed_at: iso(p['committed_at']),
      committed_by_username: textoONulo(p['committed_by_username']),
      closed_at: iso(p['closed_at']),
      closed_by_username: textoONulo(p['closed_by_username']),
      cancelled_at: iso(p['cancelled_at']),
      cancelled_by_username: textoONulo(p['cancelled_by_username']),
      cancel_reason: textoONulo(p['cancel_reason']),
      money: verMontos ? DINERO_DEL_PLAN : null,
      progress: avanceDelPlan(avance, verMontos),
      lines: renglones.map((r): RenglonDelPlan => {
        const mes = textoONulo(r['month']) ?? '';
        const cifras = avanceDe.get(String(r['id']));
        const base: RenglonDelPlan = {
          id: String(r['id']),
          month: mes,
          month_label: mes ? nombreDelMes(mes) : '',
          season_id: (r['season_id'] as string | null) ?? null,
          season_name: (r['season_name'] as string | null) ?? null,
          campaign_id: (r['campaign_id'] as string | null) ?? null,
          campaign_name: (r['campaign_name'] as string | null) ?? null,
          activity_id: String(r['activity_id']),
          activity_label: (r['activity_label'] as string | null) ?? null,
          channel: r['channel'] as CanalRenglonPlan,
          support_type: r['support_type'] as ApoyoRenglonPlan,
          description: (r['description'] as string | null) ?? null,
          status: r['status'] as EstadoRenglon,
          adjust_reason: (r['adjust_reason'] as string | null) ?? null,
          cancel_reason: (r['cancel_reason'] as string | null) ?? null,
          cancelled_at: iso(r['cancelled_at']),
          cancelled_by_username: (r['cancelled_by_username'] as string | null) ?? null,
        };
        if (!cifras) return base;
        return verMontos
          ? {
              ...base,
              amount_cents: centavos(r['amount_mxn_before_vat']),
              progress: cifrasConMontos(cifras),
              agreements: (acuerdosDe.get(String(r['id'])) ?? []).map(acuerdoJson),
            }
          : { ...base, progress: cifrasSinMontos(cifras) };
      }),
      // Los acuerdos del plan que no tienen renglón: el folio y el monto, sólo a quien gestiona Acuerdos.
      agreements_without_line_count: sinRenglon.length,
      agreements_without_line: verMontos ? sinRenglon.map(acuerdoJson) : null,
      files: archivos ? archivos.map(evidenciaJson) : null,
      history: historial,
    };
  }

  /** Las listas para capturar un renglón: activaciones y temporadas activas, campañas no cerradas, canales y apoyos. */
  async catalogos(): Promise<CatalogosDelPlan> {
    return this.tk.run(async (trx) => {
      // Una tras otra: en una transacción hay una sola conexión, y `pg` desaprueba encimar consultas en ella.
      const activities = await trx('commercial.mkt_activities').select('id', 'code', 'label').whereNull('deleted_at').where('active', true)
        .orderBy([{ column: 'sort_order' }, { column: 'label' }]);
      const seasons = await trx('catalog.seasons').select('id', 'key', 'name').whereNull('deleted_at').where('active', true)
        .orderBy([{ column: 'sort_order' }, { column: 'name' }]);
      const campaigns = await trx('budget.v_campaign_options')
        .select('id', 'name', 'campaign_type', fechaSql(trx, 'start_date', 'start_date'), fechaSql(trx, 'end_date', 'end_date'), 'status')
        .whereNot('status', 'cerrada')
        .orderBy([{ column: 'start_date', nulls: 'last' }, { column: 'name' }]);
      return {
        activities: (activities as Array<Record<string, unknown>>).map((x) => ({ id: String(x['id']), code: String(x['code']), label: String(x['label']) })),
        seasons: (seasons as Array<Record<string, unknown>>).map((x) => ({ id: String(x['id']), key: String(x['key']), name: String(x['name']) })),
        campaigns: (campaigns as Array<Record<string, unknown>>).map((x) => ({
          id: String(x['id']),
          name: String(x['name']),
          campaign_type: String(x['campaign_type']),
          start_date: textoONulo(x['start_date']),
          end_date: textoONulo(x['end_date']),
          status: String(x['status']),
        })),
        channels: [...CANALES],
        support_types: [...TIPOS_DE_APOYO],
      };
    });
  }

  /** URL firmada (10 min) para abrir una evidencia del plan. */
  async urlEvidencia(fileId: string): Promise<{ url: string; expira_en_s: number }> {
    const fid = comoUuid(fileId);
    if (!fid) throw new NotFoundException('Archivo no encontrado');
    const f = (await this.tk.run((trx) =>
      trx(EVIDENCIA).select('storage_key').where('id', fid).whereNull('deleted_at').first(),
    )) as { storage_key: string } | undefined;
    if (!f) throw new NotFoundException('Archivo no encontrado');
    const url = await this.storage.signedUrl(f.storage_key, 600);
    if (!url) throw new ServiceUnavailableException('El almacén de archivos no está configurado: el archivo existe pero no se puede abrir.');
    return { url, expira_en_s: 600 };
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────
  // ESCRITURA — el borrador (quien gestiona Acuerdos)
  // ───────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Abre el borrador del plan. Si ya hay uno vigente para ese proveedor y año, devuelve ése (`created: false`):
   * con el candado, dos personas que lo abren a la vez reciben el mismo plan.
   */
  async crearPlan(dto: { supplier_id?: unknown; plan_year?: unknown }, usuario: UsuarioPlan): Promise<PlanAbierto> {
    const v = revisarCrearPlan({ supplier_id: dto?.supplier_id, plan_year: dto?.plan_year });
    if (!v.ok) rechazar(v);
    const proveedor = comoUuid(texto(dto.supplier_id)) as string;
    const anio = Number(dto.plan_year);
    const tenantId = this.tenantCtx.requireTenantId();
    const uid = comoUuid(usuario?.id);
    return this.tk.run(async (trx) => {
      await this.candado(trx, proveedor, anio);
      const existe = await trx('catalog.suppliers').select('id').where('id', proveedor).whereNull('deleted_at').first();
      if (!existe) rechazar({ codigo: 'sin_proveedor', motivo: 'Ese proveedor no está en el catálogo.' });
      const vigente = (await trx(PLAN).select('id')
        .where({ supplier_id: proveedor, plan_year: anio })
        .whereNot('status', 'cancelado')
        .whereNull('deleted_at')
        .first()) as { id: string } | undefined;
      if (vigente) return { id: String(vigente.id), created: false };
      const [fila] = (await trx(PLAN)
        .insert({ tenant_id: tenantId, supplier_id: proveedor, plan_year: anio, created_by: uid, updated_by: uid })
        .returning('id')) as Array<{ id: string }>;
      this.logger.log(`[PAM.1.7] Plan ${anio} abierto · proveedor ${proveedor} · ${fila.id}`);
      return { id: String(fila.id), created: true };
    });
  }

  /**
   * Guarda el borrador entero de una vez: agrega, cambia y quita renglones en una transacción. Si otra persona
   * guardó antes (la versión no es la que vio), 409 «recarga». Si un renglón no pasa, no se guarda ninguno.
   */
  async guardarRenglones(id: string, body: { version?: unknown; lines?: unknown }, usuario: UsuarioPlan): Promise<BorradorGuardado> {
    const tenantId = this.tenantCtx.requireTenantId();
    const uid = comoUuid(usuario?.id);
    return this.tk.run(async (trx) => {
      const plan = await this.bloquearPlan(trx, id);
      const guardados = (await trx(RENGLON).select('id', 'activity_id', 'season_id', 'campaign_id')
        .where('plan_id', plan.id)
        .whereNull('deleted_at')) as Array<RenglonGuardado & { id: string }>;
      const v = revisarGuardarRenglones(plan, body?.version, body?.lines, {
        catalogos: await this.catalogosRenglon(trx),
        guardados: new Map(guardados.map((g) => [String(g.id), g])),
      });
      if (!v.ok) rechazar(v);

      const quedan = new Set(v.valor.map((r) => r.id).filter((x): x is string => !!x));
      const quitar = guardados.map((g) => String(g.id)).filter((g) => !quedan.has(g));
      if (quitar.length) await trx(RENGLON).whereIn('id', quitar).del();
      let agregados = 0;
      let cambiados = 0;
      for (const r of v.valor) {
        const fila = {
          month: r.month, season_id: r.season_id, campaign_id: r.campaign_id, activity_id: r.activity_id,
          channel: r.channel, support_type: r.support_type, description: r.description,
          amount_mxn_before_vat: r.amount_mxn_before_vat,
        };
        if (r.id) {
          await trx(RENGLON).where('id', r.id).update({ ...fila, updated_by: uid, updated_at: trx.fn.now() });
          cambiados += 1;
        } else {
          await trx(RENGLON).insert({ ...fila, tenant_id: tenantId, plan_id: plan.id, plan_year: plan.plan_year, created_by: uid, updated_by: uid });
          agregados += 1;
        }
      }
      await trx(PLAN).where('id', plan.id).update({ version: plan.version + 1, updated_by: uid, updated_at: trx.fn.now() });
      return { id: plan.id, version: plan.version + 1, lines_added: agregados, lines_updated: cambiados, lines_removed: quitar.length };
    });
  }

  /**
   * La evidencia del plan: la aceptación del proveedor (para comprometerlo) o el respaldo de un ajuste. Mismo orden
   * que los archivos de Acuerdos, para no dejar basura ni una transacción ociosa (el controller va con `@SkipTenantTx`):
   * se revisa el archivo por contenido y la regla, se sube fuera de transacción, y se registra en una transacción
   * corta que vuelve a revisar con el candado puesto. Si ahí falla, se borra el objeto subido.
   */
  async subirEvidencia(id: string, file: ArchivoSubidoPlan | undefined, body: { kind?: unknown; line_id?: unknown; note?: unknown }, usuario: UsuarioPlan): Promise<EvidenciaDelPlan> {
    const pid = comoUuid(id);
    if (!pid) throw new NotFoundException('Plan no encontrado');
    if (!file?.buffer?.length) throw new BadRequestException({ statusCode: 400, codigo: 'sin_archivo', message: 'Falta el archivo.' });
    const revision = revisarArchivoMkt(file.originalname, file.buffer);
    if (!revision.ok) throw new BadRequestException({ statusCode: 400, codigo: revision.error, message: revision.detalle });
    const pideRenglon = texto(body?.line_id) !== '';
    const lineId = comoUuid(texto(body?.line_id));
    const tenantId = this.tenantCtx.requireTenantId();

    const revisar = async (trx: Knex.Transaction, plan: { id: string; status: EstadoPlan }) => {
      const delPlan = lineId ? !!(await trx(RENGLON).select('id').where({ id: lineId, plan_id: plan.id }).whereNull('deleted_at').first()) : false;
      const r = revisarSubidaEvidencia({
        plan_status: plan.status,
        kind: body?.kind,
        // Un renglón que no es UUID se revisa como uno que no es del plan.
        line_id: pideRenglon ? (lineId ?? texto(body?.line_id)) : null,
        renglonDelPlan: delPlan,
        note: body?.note,
      });
      if (!r.ok) rechazar(r);
      return r;
    };

    await this.tk.run(async (trx) => revisar(trx, await this.leerPlan(trx, pid)));
    const { key } = await this.storage.putBuffer(file.buffer, revision.contentType, `mkt/planes/${pid}`, revision.nombre);
    try {
      return await this.tk.run(async (trx) => {
        const plan = await this.bloquearPlan(trx, pid);
        const r = await revisar(trx, plan);
        const [fila] = (await trx(EVIDENCIA)
          .insert({
            tenant_id: tenantId,
            plan_id: plan.id,
            line_id: pideRenglon ? lineId : null,
            kind: r.kind,
            file_name: revision.nombre,
            storage_key: key,
            mime_type: revision.contentType,
            size_bytes: revision.sizeBytes,
            note: r.note,
            uploaded_by: comoUuid(usuario?.id),
            uploaded_by_username: usuario?.username ?? null,
          })
          .returning(['id', 'line_id', 'kind', 'file_name', 'mime_type', 'size_bytes', 'note', 'uploaded_by_username', 'uploaded_at'])) as Array<Record<string, unknown>>;
        this.logger.log(`[PAM.1.7] Evidencia ${r.kind} del plan ${plan.id} · ${revision.nombre} (${revision.contentType}, ${revision.sizeBytes} B)`);
        return evidenciaJson(fila);
      });
    } catch (e) {
      await this.storage.remove(key).catch((err: unknown) =>
        this.logger.warn(`[PAM.1.7] No se pudo borrar el objeto huérfano ${key}: ${String(err)}`),
      );
      throw e;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────
  // ESCRITURA — la jefatura (`MKT_SUPPLIER_PLANS_AUTORIZAR`, D48)
  // ───────────────────────────────────────────────────────────────────────────────────────────────

  /** De borrador a comprometido: con al menos un renglón y la aceptación del proveedor. Repetirlo no cambia quién ni cuándo. */
  async comprometer(id: string, usuario: UsuarioPlan): Promise<CambioDeEstadoDelPlan> {
    const uid = exigirQuien(usuario);
    return this.tk.run(async (trx) => {
      const plan = await this.bloquearPlan(trx, id);
      const v = revisarComprometer(plan, {
        renglones_activos: await this.contar(trx(RENGLON).where({ plan_id: plan.id, status: 'activo' }).whereNull('deleted_at')),
        evidencias_aceptacion: await this.contar(trx(EVIDENCIA).where({ plan_id: plan.id, kind: 'aceptacion' }).whereNull('deleted_at')),
      });
      if (!v.ok) rechazar(v);
      if (v.yaEstaba) return { id: plan.id, status: plan.status, version: plan.version, changed: false };
      await cambiarEstado(trx, {
        machine: 'mkt_supplier_plan', table: PLAN, id: plan.id, to: 'comprometido', actor: uid, nombre: 'El plan',
        set: {
          committed_by: uid, committed_by_username: usuario.username ?? null, committed_at: trx.fn.now(),
          version: plan.version + 1, updated_by: uid, updated_at: trx.fn.now(),
        },
      });
      return { id: plan.id, status: 'comprometido' as const, version: plan.version + 1, changed: true };
    });
  }

  /**
   * Ajustar un plan comprometido agregando un renglón, con motivo y llave de idempotencia (D47): repetir la misma
   * llave devuelve el renglón que ya se agregó; la misma llave en otro plan es un choque.
   */
  async agregarEnAjuste(id: string, body: AjusteAgregarDto, usuario: UsuarioPlan): Promise<AjusteAgregado> {
    const uid = exigirQuien(usuario);
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const plan = await this.bloquearPlan(trx, id);
      const llave = comoUuid(texto(body?.idempotency_key));
      if (llave) {
        const ya = (await trx(RENGLON).select('id', 'plan_id').where('idempotency_key', llave).first()) as { id: string; plan_id: string } | undefined;
        if (ya && String(ya.plan_id) !== plan.id) {
          rechazar({ codigo: 'llave_de_otro_plan', motivo: 'Esa llave ya se usó en otro plan: recarga y vuelve a intentarlo.' });
        }
        if (ya) return { id: plan.id, line_id: String(ya.id), version: plan.version, created: false };
      }
      const v = revisarAgregarEnAjuste(plan, body ?? ({} as AjusteAgregarDto), await this.catalogosRenglon(trx));
      if (!v.ok) rechazar(v);
      const r = v.valor;
      const [fila] = (await trx(RENGLON)
        .insert({
          tenant_id: tenantId, plan_id: plan.id, plan_year: plan.plan_year, month: r.month, season_id: r.season_id,
          campaign_id: r.campaign_id, activity_id: r.activity_id, channel: r.channel, support_type: r.support_type,
          description: r.description, amount_mxn_before_vat: r.amount_mxn_before_vat, adjust_reason: r.adjust_reason,
          idempotency_key: r.idempotency_key, created_by: uid, updated_by: uid,
        })
        .returning('id')) as Array<{ id: string }>;
      await trx(PLAN).where('id', plan.id).update({ version: plan.version + 1, updated_by: uid, updated_at: trx.fn.now() });
      return { id: plan.id, line_id: String(fila.id), version: plan.version + 1, created: true };
    });
  }

  /** Cancelar un renglón de un plan comprometido, con motivo y sólo sin acuerdos firmados (D47). */
  async cancelarRenglon(id: string, lineId: string, body: { reason?: unknown }, usuario: UsuarioPlan): Promise<RenglonCancelado> {
    const uid = exigirQuien(usuario);
    return this.tk.run(async (trx) => {
      const plan = await this.bloquearPlan(trx, id);
      const lid = comoUuid(lineId);
      const renglon = lid
        ? ((await trx(RENGLON).select('id', 'status').where({ id: lid, plan_id: plan.id }).whereNull('deleted_at').forUpdate().first()) as
            | { id: string; status: EstadoRenglon }
            | undefined)
        : undefined;
      if (!renglon || !lid) throw new NotFoundException('Ese renglón no es de este plan.');
      const v = revisarCancelarRenglon(plan, renglon, {
        firmados: await this.contar(trx(ACUERDO).where('supplier_plan_line_id', lid).whereIn('status', [...ESTADOS_QUE_IMPIDEN_CANCELAR]).whereNull('deleted_at')),
        renglones_activos: await this.contar(trx(RENGLON).where({ plan_id: plan.id, status: 'activo' }).whereNull('deleted_at')),
        motivo: body?.reason,
      });
      if (!v.ok) rechazar(v);
      if (v.yaEstaba) return { id: plan.id, line_id: lid, status: 'cancelado' as const, version: plan.version, changed: false };
      const motivo = texto(body?.reason);
      await cambiarEstado(trx, {
        machine: 'mkt_supplier_plan_line', table: RENGLON, id: lid, to: 'cancelado', actor: uid, reason: motivo, nombre: 'El renglón',
        set: {
          cancelled_by: uid, cancelled_by_username: usuario.username ?? null, cancelled_at: trx.fn.now(), cancel_reason: motivo,
          updated_by: uid, updated_at: trx.fn.now(),
        },
      });
      await trx(PLAN).where('id', plan.id).update({ version: plan.version + 1, updated_by: uid, updated_at: trx.fn.now() });
      return { id: plan.id, line_id: lid, status: 'cancelado' as const, version: plan.version + 1, changed: true };
    });
  }

  /** Cerrar el plan cuando terminó su año (a partir del 1 de febrero siguiente). Conserva su comprometido. */
  async cerrar(id: string, usuario: UsuarioPlan): Promise<CambioDeEstadoDelPlan> {
    const uid = exigirQuien(usuario);
    return this.tk.run(async (trx) => {
      const plan = await this.bloquearPlan(trx, id);
      const v = revisarCerrarPlan(plan, todayMx());
      if (!v.ok) rechazar(v);
      if (v.yaEstaba) return { id: plan.id, status: plan.status, version: plan.version, changed: false };
      await cambiarEstado(trx, {
        machine: 'mkt_supplier_plan', table: PLAN, id: plan.id, to: 'cerrado', actor: uid, nombre: 'El plan',
        set: {
          closed_by: uid, closed_by_username: usuario.username ?? null, closed_at: trx.fn.now(),
          version: plan.version + 1, updated_by: uid, updated_at: trx.fn.now(),
        },
      });
      return { id: plan.id, status: 'cerrado' as const, version: plan.version + 1, changed: true };
    });
  }

  /** Cancelar el plan, con motivo y sólo si ningún acuerdo firmado va contra sus renglones. Deja el lugar libre. */
  async cancelar(id: string, body: { reason?: unknown }, usuario: UsuarioPlan): Promise<CambioDeEstadoDelPlan> {
    const uid = exigirQuien(usuario);
    return this.tk.run(async (trx) => {
      const plan = await this.bloquearPlan(trx, id);
      const firmados = await this.contar(
        trx(`${ACUERDO} as a`)
          .join(`${RENGLON} as l`, function (this: Knex.JoinClause) {
            this.on('l.tenant_id', 'a.tenant_id').andOn('l.id', 'a.supplier_plan_line_id');
          })
          .where('l.plan_id', plan.id)
          .whereIn('a.status', [...ESTADOS_QUE_IMPIDEN_CANCELAR])
          .whereNull('a.deleted_at'),
      );
      const v = revisarCancelarPlan(plan, { firmados, motivo: body?.reason });
      if (!v.ok) rechazar(v);
      if (v.yaEstaba) return { id: plan.id, status: plan.status, version: plan.version, changed: false };
      const motivo = texto(body?.reason);
      await cambiarEstado(trx, {
        machine: 'mkt_supplier_plan', table: PLAN, id: plan.id, to: 'cancelado', actor: uid, reason: motivo, nombre: 'El plan',
        set: {
          cancelled_by: uid, cancelled_by_username: usuario.username ?? null, cancelled_at: trx.fn.now(), cancel_reason: motivo,
          version: plan.version + 1, updated_by: uid, updated_at: trx.fn.now(),
        },
      });
      return { id: plan.id, status: 'cancelado' as const, version: plan.version + 1, changed: true };
    });
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────────
  // PIEZAS
  // ───────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * El candado por proveedor y año (ficha: el primero del orden candado → plan → renglón → acuerdo). Sirve aunque el
   * plan todavía no exista, y lo toma también la liga del acuerdo.
   */
  private async candado(trx: Knex.Transaction, proveedor: string, anio: number): Promise<void> {
    await tomarCandadosDelPlan(trx, this.tenantCtx.requireTenantId(), [{ proveedor, anio }]);
  }

  private async leerPlan(trx: Knex.Transaction, id: string, bloquear = false): Promise<PlanFila> {
    const pid = comoUuid(id);
    if (!pid) throw new NotFoundException('Plan no encontrado');
    let q = trx(PLAN).select('id', 'supplier_id', 'plan_year', 'status', 'version').where('id', pid).whereNull('deleted_at');
    if (bloquear) q = q.forUpdate();
    const p = (await q.first()) as Record<string, unknown> | undefined;
    if (!p) throw new NotFoundException('Plan no encontrado');
    return {
      id: String(p['id']),
      supplier_id: String(p['supplier_id']),
      plan_year: Number(p['plan_year']),
      status: p['status'] as EstadoPlan,
      version: Number(p['version']),
    };
  }

  /** Candado y después el plan. El proveedor y el año de un plan no cambian (la base lo frena), así que se leen antes. */
  private async bloquearPlan(trx: Knex.Transaction, id: string): Promise<PlanFila> {
    const antes = await this.leerPlan(trx, id);
    await this.candado(trx, antes.supplier_id, antes.plan_year);
    return this.leerPlan(trx, antes.id, true);
  }

  /** Lo que la base dice de las activaciones, temporadas y campañas, para revisar un renglón. */
  private async catalogosRenglon(trx: Knex.Transaction): Promise<CatalogosRenglon> {
    const actividades = await trx('commercial.mkt_activities').select('id', 'active').whereNull('deleted_at');
    const temporadas = await trx('catalog.seasons').select('id', 'active').whereNull('deleted_at');
    const campanas = await trx('budget.v_campaign_options').select('id', 'status');
    return {
      actividades: new Map((actividades as Array<{ id: string; active: boolean }>).map((x) => [String(x.id), { active: x.active === true }])),
      temporadas: new Map((temporadas as Array<{ id: string; active: boolean }>).map((x) => [String(x.id), { active: x.active === true }])),
      campanas: new Map((campanas as Array<{ id: string; status: string }>).map((x) => [String(x.id), { status: String(x.status) }])),
    };
  }

  /**
   * Los acuerdos que nacen del plan, de ese año, y todavía no tienen renglón (cancelados y descartados no cuentan). Un
   * solo filtro para el conteo y para la lista de la bandeja.
   */
  private consultaSinRenglon(trx: Knex.Transaction, anio: number, proveedor: string | null): Knex.QueryBuilder {
    let q = trx(`${ACUERDO} as a`)
      .where('a.origin', 'plan_proveedor')
      .whereNull('a.supplier_plan_line_id')
      .whereNot('a.status', 'cancelado')
      .whereNull('a.deleted_at')
      .whereRaw('commercial.mkt_plan_year(a.vigencia_desde) = ?', [anio]);
    if (proveedor) q = q.where('a.supplier_id', proveedor);
    return q;
  }

  private async contarSinRenglon(trx: Knex.Transaction, anio: number, proveedor: string | null): Promise<number> {
    return this.contar(this.consultaSinRenglon(trx, anio, proveedor));
  }

  /**
   * `[PAM.1.7]` C3 — Los acuerdos del plan sin renglón de un año, con su proveedor y el plan vigente de ese proveedor si
   * tiene uno (para llevar a ligarlos). Un acuerdo sin proveedor del catálogo (capturado antes de D50) trae el nombre
   * que se escribió y ningún plan.
   */
  private async acuerdosSinRenglonDelAnio(trx: Knex.Transaction, anio: number): Promise<AcuerdoSinRenglonDelAnio[]> {
    const filas = (await this.consultaSinRenglon(trx, anio, null)
      .leftJoin('catalog.suppliers as s', function (this: Knex.JoinClause) {
        this.on('s.tenant_id', 'a.tenant_id').andOn('s.id', 'a.supplier_id');
      })
      .leftJoin(`${PLAN} as p`, function (this: Knex.JoinClause) {
        this.on('p.tenant_id', 'a.tenant_id')
          .andOn('p.supplier_id', 'a.supplier_id')
          .andOnVal('p.plan_year', '=', anio)
          .andOnVal('p.status', '<>', 'cancelado')
          .andOnNull('p.deleted_at');
      })
      .select('a.id', 'a.folio', 'a.status', fechaSql(trx, 'a.vigencia_desde', 'vigencia_desde'), 'a.mecanica', 'a.monto',
        'a.supplier_id', 'a.proveedor', 's.name as supplier_name', 'p.id as plan_id')
      .orderBy([{ column: 'a.vigencia_desde' }, { column: 'a.id' }])) as Array<Record<string, unknown>>;
    return filas.map((a) => ({
      id: String(a['id']),
      folio: textoONulo(a['folio']),
      status: String(a['status']),
      vigencia_desde: textoONulo(a['vigencia_desde']),
      mecanica: textoONulo(a['mecanica']),
      amount_cents: a['monto'] === null || a['monto'] === undefined ? null : centavos(a['monto']),
      supplier_id: textoONulo(a['supplier_id']),
      supplier_name: String(a['supplier_name'] ?? a['proveedor'] ?? ''),
      plan_id: textoONulo(a['plan_id']),
    }));
  }

  private async contar(q: Knex.QueryBuilder): Promise<number> {
    const fila = (await q.clearSelect().count({ n: '*' }).first()) as { n: string | number } | undefined;
    return Number(fila?.n ?? 0);
  }
}

function agrupar<T>(filas: readonly T[], llave: (f: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) {
    const k = llave(f);
    const lista = m.get(k);
    if (lista) lista.push(f);
    else m.set(k, [f]);
  }
  return m;
}

const paraAvance = (r: { id: string; status: EstadoRenglon; amount_mxn_before_vat: unknown }): RenglonParaAvance => ({
  id: String(r.id),
  status: r.status,
  amount_mxn_before_vat: String(r.amount_mxn_before_vat),
});

const acuerdoParaAvance = (a: { id: string; supplier_plan_line_id: string; status: AgreementStatus; monto: unknown }): AcuerdoParaAvance => ({
  id: String(a.id),
  supplier_plan_line_id: String(a.supplier_plan_line_id),
  status: a.status,
  monto: a.monto === null || a.monto === undefined ? null : String(a.monto),
});
