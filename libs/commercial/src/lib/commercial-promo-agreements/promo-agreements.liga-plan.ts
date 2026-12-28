import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { AvisoDeLigaAlPlan, LigaDelAcuerdoAlPlan, EstadoPlanProveedor, EstadoRenglonPlan } from '@megadulces/contracts';
import { anioDelPlan, nombreDelMes, type EstadoPlan, type EstadoRenglon } from '../commercial-supplier-plans/supplier-plans.reglas';
import type { AvisoLiga, ContextoLiga, RenglonParaLiga } from '../commercial-supplier-plans/supplier-plans.liga';
import { tomarCandadosDelPlan } from '../commercial-supplier-plans/supplier-plans.candado';

/**
 * `[PAM.1.7]` R1.3 · C2b — Lo que la liga de un acuerdo a su renglón del plan necesita de la base.
 *
 * La regla es pura y vive en `supplier-plans.liga.ts` (C1); aquí sólo se toma el candado, se lee el plan y el renglón y
 * se escribe con quién y por qué. Los caminos que la usan están en `promo-agreements.service.ts`: alta, edición del
 * borrador, autorizar, clasificar, «ligar al plan» y «corregir la liga». Ficha R1.3 de
 * `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, «Por dónde pasa cada camino que escribe».
 *
 *  · El orden de bloqueo es candado → plan → renglón → acuerdo: quien llama toma el candado ANTES de bloquear el
 *    acuerdo. El plan y el renglón se leen sin `FOR UPDATE`, porque todo el que los escribe toma el mismo candado.
 *  · Los ids se comparan en minúsculas: la base los devuelve así, y una pantalla puede mandarlos en mayúsculas.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Un id que no es UUID no se manda a Postgres (daría 500 por el tipo): para la regla, no existe. */
export const uuidONulo = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v.trim()) ? v.trim().toLowerCase() : null);

const PLAN = 'commercial.mkt_supplier_plans';
const RENGLON = 'commercial.mkt_supplier_plan_lines';

/** Lo que de un acuerdo decide a qué plan iría: de dónde nace, su proveedor y su fecha de inicio (`YYYY-MM-DD`). */
export interface LlaveDeLiga {
  origin: unknown;
  supplier_id: unknown;
  vigencia_desde: unknown;
}

/** El proveedor y el año del plan al que iría el acuerdo; `null` si no nace del plan o le falta proveedor o fecha. */
export function parDelPlan(a: LlaveDeLiga): { proveedor: string; anio: number } | null {
  if (a.origin !== 'plan_proveedor') return null;
  const proveedor = uuidONulo(a.supplier_id);
  const anio = anioDelPlan(typeof a.vigencia_desde === 'string' ? a.vigencia_desde : null);
  return proveedor && anio !== null ? { proveedor, anio } : null;
}

/** Toma el candado de cada plan al que el acuerdo va o iría (antes y después de una edición), en orden fijo. */
export async function candadosDeLiga(trx: Knex, tenantId: string, ...acuerdos: LlaveDeLiga[]): Promise<void> {
  const pares = acuerdos.map(parDelPlan).filter((p): p is { proveedor: string; anio: number } => p !== null);
  if (pares.length) await tomarCandadosDelPlan(trx, tenantId, pares);
}

/** ¿Cambió lo que decide el candado entre la lectura sin bloquear y la bloqueada? Entonces otra persona lo editó. */
export function cambioLaLlave(antes: LlaveDeLiga, ahora: LlaveDeLiga): boolean {
  const k = (a: LlaveDeLiga) => `${String(a.origin ?? '')}|${uuidONulo(a.supplier_id) ?? ''}|${String(a.vigencia_desde ?? '')}`;
  return k(antes) !== k(ahora);
}

/** El renglón pedido con su plan, o `null` si no existe para este tenant. */
export async function leerRenglonParaLiga(trx: Knex, tenantId: string, lineId: unknown): Promise<RenglonParaLiga | null> {
  const id = uuidONulo(lineId);
  if (!id) return null;
  const r = (await trx(`${RENGLON} as l`)
    .join(`${PLAN} as p`, function (this: Knex.JoinClause) {
      this.on('p.tenant_id', 'l.tenant_id').andOn('p.id', 'l.plan_id');
    })
    .select(
      'l.id', 'l.status', trx.raw(`to_char(l.month, 'YYYY-MM-DD') AS month`), 'l.plan_id', 'p.plan_year',
      trx.raw('p.status AS plan_status'), trx.raw('p.supplier_id::text AS supplier_id'),
    )
    .where({ 'l.tenant_id': tenantId, 'l.id': id })
    .whereNull('l.deleted_at')
    .whereNull('p.deleted_at')
    .first()) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r['id']).toLowerCase(),
    status: r['status'] as EstadoRenglon,
    month: String(r['month']),
    plan_id: String(r['plan_id']),
    plan_year: Number(r['plan_year']),
    plan_status: r['plan_status'] as EstadoPlan,
    supplier_id: String(r['supplier_id']).toLowerCase(),
  };
}

/** El plan vigente del proveedor para el año del acuerdo y el renglón pedido: lo que la regla pura necesita saber. */
export async function leerContextoDeLiga(
  trx: Knex,
  tenantId: string,
  acuerdo: LlaveDeLiga,
  lineId: unknown,
): Promise<Pick<ContextoLiga, 'planDelAnio' | 'renglon'>> {
  const par = parDelPlan(acuerdo);
  const plan = par
    ? ((await trx(PLAN)
        .select('id', 'status')
        .where({ tenant_id: tenantId, supplier_id: par.proveedor, plan_year: par.anio })
        .whereNot('status', 'cancelado')
        .whereNull('deleted_at')
        .first()) as { id: string; status: EstadoPlan } | undefined)
    : undefined;
  return {
    planDelAnio: plan ? { id: String(plan.id), status: plan.status } : null,
    renglon: await leerRenglonParaLiga(trx, tenantId, lineId),
  };
}

/** Lo que es choque con lo que ya está en la base (409); lo demás es un dato mal mandado (400). */
const CONFLICTOS_DE_LIGA = new Set(['renglon_cancelado', 'plan_sin_comprometer', 'ya_ligado', 'sin_liga', 'estado', 'recarga']);
/** En «ligar» y «corregir» el acuerdo ya está guardado: que no nazca del plan o no tenga proveedor es su estado, no el pedido. */
const DEL_ACUERDO_GUARDADO = new Set(['liga_sin_plan', 'sin_proveedor', 'sin_fecha']);

/**
 * Un rechazo de la liga, con la frase que ve la persona. `donde`: `pedido` si el cuerpo trae los datos del acuerdo
 * (alta, edición, clasificar), `guardado` si se actúa sobre lo que ya está (ligar, corregir) y `autorizar`, donde todo
 * lo que falta es una condición para firmar (409, como la aprobación del proveedor).
 */
export function rechazarLiga(v: { codigo: string; motivo: string }, donde: 'pedido' | 'guardado' | 'autorizar'): never {
  const cuerpo = { codigo: v.codigo, message: v.motivo };
  const choque =
    donde === 'autorizar' || CONFLICTOS_DE_LIGA.has(v.codigo) || (donde === 'guardado' && DEL_ACUERDO_GUARDADO.has(v.codigo));
  if (choque) throw new ConflictException({ statusCode: 409, ...cuerpo });
  throw new BadRequestException({ statusCode: 400, ...cuerpo });
}

/** Los avisos de la regla, como los recibe la pantalla. */
export const avisosDeLiga = (avisos: readonly AvisoLiga[]): AvisoDeLigaAlPlan[] =>
  avisos.map((a) => ({ code: a.codigo, message: a.mensaje }));

/**
 * Escribe la liga con `app.actor` y `app.reason` puestos sólo durante esa sentencia: el disparador
 * `trg_promo_agreements_plan_link_log` los anota en el historial de la liga, y el guardián exige el motivo cuando cambia
 * un renglón que ya estaba. Después los devuelve a como estaban, igual que `cambiarEstado`. Sin try/finally a
 * propósito: si la sentencia falla, la transacción queda abortada y restaurar taparía el error real.
 */
export async function conQuienYPorQue<T>(trx: Knex, actor: string, motivo: string | null, escribir: () => Promise<T>): Promise<T> {
  const antes = (
    await trx.raw(`SELECT current_setting('app.actor', true) AS actor, current_setting('app.reason', true) AS reason`)
  ).rows[0] as { actor: string | null; reason: string | null };
  await trx.raw(`SELECT set_config('app.actor', ?, true), set_config('app.reason', ?, true)`, [actor, (motivo ?? '').trim()]);
  const r = await escribir();
  await trx.raw(`SELECT set_config('app.actor', ?, true), set_config('app.reason', ?, true)`, [antes.actor ?? '', antes.reason ?? '']);
  return r;
}

/** «A cuenta de su plan»: el renglón al que va el acuerdo, para el expediente. Sin montos. */
export async function leerLigaDelExpediente(trx: Knex, tenantId: string, lineId: unknown): Promise<LigaDelAcuerdoAlPlan | null> {
  const id = uuidONulo(lineId);
  if (!id) return null;
  const r = (await trx(`${RENGLON} as l`)
    .join(`${PLAN} as p`, function (this: Knex.JoinClause) {
      this.on('p.tenant_id', 'l.tenant_id').andOn('p.id', 'l.plan_id');
    })
    .leftJoin('commercial.mkt_activities as act', function (this: Knex.JoinClause) {
      this.on('act.tenant_id', 'l.tenant_id').andOn('act.id', 'l.activity_id');
    })
    .select(
      'l.id', 'l.plan_id', 'p.plan_year', trx.raw('p.status AS plan_status'), trx.raw(`to_char(l.month, 'YYYY-MM-DD') AS month`),
      trx.raw('act.label AS activity_label'), 'l.description', trx.raw('l.status AS line_status'),
    )
    .where({ 'l.tenant_id': tenantId, 'l.id': id })
    .first()) as Record<string, unknown> | undefined;
  if (!r) return null;
  const month = String(r['month']);
  return {
    line_id: String(r['id']),
    plan_id: String(r['plan_id']),
    plan_year: Number(r['plan_year']),
    plan_status: r['plan_status'] as EstadoPlanProveedor,
    month,
    month_label: nombreDelMes(month),
    activity_label: r['activity_label'] === null || r['activity_label'] === undefined ? null : String(r['activity_label']),
    description: r['description'] === null || r['description'] === undefined ? null : String(r['description']),
    line_status: r['line_status'] as EstadoRenglonPlan,
  };
}
