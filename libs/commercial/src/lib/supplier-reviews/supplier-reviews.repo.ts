import { Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  PERIODOS_REVISION, SITUACIONES_REVISION, UMBRAL_COMPRA_REVISION_PCT,
  type BloqueNoMedido, type CompraDeLaFicha, type CondicionDeLaFicha, type FichaDeVenta, type FichaRevision, type FilaRevision, type ListaRevision,
  type PeriodicidadGuardada, type PeriodoConFecha, type PeriodoEnCurso, type PeriodoRevision, type ReunionDeRevisionBreve,
  type SituacionRevision, type SurtidoDeLaFicha, type TipoReunion,
} from '@megadulces/contracts';
import { losPrimerosQueJuntan } from '../purchase-calendar/purchase-calendar.domain';
import { leerCompraDoceMeses } from '../purchase-calendar/purchase-calendar.repo';
import { situacion as situacionDeReunion } from '../supplier-meetings/supplier-meetings.domain';
import { relojMx, type Quien } from '../supplier-meetings/supplier-meetings.repo';
import {
  diasQueQuedan, historiaSinHuecos, notaDeTendencia, ordenarRevision, periodicidadQueManda, periodoQueContiene, RevisionError,
  situacionEnElPeriodo, ultimaHecha, validarPeriodicidad, type ReunionDeRevision,
} from './supplier-reviews.domain';
import {
  armarVenta, NOTA_CANALES, NOTA_CLIENTES, NOTA_VENTA, ventanaDeVenta, type RenglonDeVenta, type TotalDeCategoria,
} from './supplier-reviews.venta.domain';

/**
 * `[PQ.3.9]` Compras › Proveedores › Revisión — el acceso a la base (C2). Cada función recibe la transacción con el tenant
 * ya puesto (`TenantKnexService.run`): la RLS de producción aplica aquí igual que en la prueba
 * `database/tests/test-newdb-pq3-9-revision-api.js`, que carga ESTE archivo con ts-node como `app_runtime`.
 *
 * Nada se copia (ADR-056): la revisión es una reunión de Citas (`kind = 'business_review'`); la compra sale de
 * `analytics.erp_purchase_orders` con la MISMA consulta y la MISMA regla del 80 % que el embudo del Calendario; la
 * periodicidad propia vive en `commercial.supplier_review_cadence` (migración 20261129193857) sólo como excepción.
 * Lo que no se pudo leer se declara (`measured: false`), nunca en cero.
 */

const CADENCE = 'commercial.supplier_review_cadence';
const MEETINGS = 'commercial.supplier_meetings';
const AGREEMENTS = 'commercial.supplier_agreements';
const ISO = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const CLAVE = /^\S{1,20}$/;
const CON_FECHA: readonly PeriodoConFecha[] = ['quarter', 'semester', 'year'];
const NO_MEDIDO = (note: string): BloqueNoMedido => ({ measured: false, note });

interface ReunionLeida extends ReunionDeRevision {
  readonly supplier_code: string;
  readonly kind: TipoReunion;
}

const log = new Logger('SupplierReviewsRepo');

/**
 * El motivo de una consulta que falló, en palabras de la persona. ⛔ Nunca el mensaje crudo de Postgres: trae el SQL y el
 * nombre de las tablas (la prueba visual lo encontró pintado en la ficha). El crudo va al registro del servidor.
 */
export function motivoDeFalla(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  const motivo = code === '42P01' || code === '42703' ? 'su fuente no está disponible en esta base'
    : code === '57014' ? 'la consulta tardó demasiado'
      : code === '42501' ? 'no hay permiso para leer su fuente'
        : 'la consulta falló';
  return `${motivo}. El detalle quedó en el registro del servidor.`;
}

/** Una consulta en su propio SAVEPOINT: si falla, la transacción sigue y quien llama lo declara no medido. */
async function aparte<T>(trx: Knex.Transaction, que: string, fn: (sp: Knex.Transaction) => Promise<T>): Promise<{ ok: true; v: T } | { ok: false; error: string }> {
  try {
    return { ok: true, v: await trx.transaction((sp) => fn(sp)) };
  } catch (e) {
    log.warn(`ficha de revisión · ${que}: ${(e as Error).message}`);
    return { ok: false, error: motivoDeFalla(e) };
  }
}

/** Una reunión en corto, con la situación de Citas. `[PQ.3.11]` La usa también el plan de trabajo. */
export const breve = (r: ReunionDeRevision, ahora: string): ReunionDeRevisionBreve => ({ id: r.id, starts_at: r.starts_at, situacion: situacionDeReunion(r, ahora) });

/** Todo lo que la lista necesita, del universo completo (el 80 % se mide contra TODA la compra, no contra un proveedor). */
/**
 * El universo de la Revisión (el del Calendario más las claves con periodicidad fijada), sus nombres y el peso de cada
 * clave en la compra de 12 meses: la MISMA compra y la MISMA regla del 80 % que el embudo (DC10). `[PQ.3.11]` El plan de
 * trabajo la usa tal cual para saber a quién se le debe (DC53): un solo cálculo del 80 %, no dos.
 */
export interface UniversoConPeso {
  readonly codes: readonly string[];
  readonly fija: ReadonlyMap<string, { supplier_code: string; period: PeriodoRevision; note: string | null }>;
  readonly nombres: ReadonlyMap<string, string>;
  /** Las claves del 80 %; `null` = la compra no se pudo medir. */
  readonly pesan: ReadonlySet<string> | null;
  readonly pct: (code: string) => number | null;
  readonly peso: ListaRevision['peso'];
}

async function armar(trx: Knex.Transaction, tenant: string): Promise<{ hoy: string; ahora: string; lista: ListaRevision; reuniones: ReunionLeida[] }> {
  const { hoy, ahora } = await relojMx(trx);
  const { codes, fija, nombres, pesan, pct, peso } = await universoConPeso(trx, tenant, hoy);
  return armarCon(trx, tenant, hoy, ahora, { codes, fija, nombres, pesan, pct, peso });
}

export async function universoConPeso(trx: Knex.Transaction, tenant: string, hoy: string): Promise<UniversoConPeso> {
  // El universo del Calendario (la vista PQ.3.1) y las periodicidades fijadas (también de claves fuera de él).
  const universo = (await trx.raw(
    `SELECT supplier_code FROM commercial.v_purchase_calendar_proposal WHERE tenant_id = ?`, [tenant])).rows as { supplier_code: string }[];
  const fijadas = (await trx(CADENCE).where({ tenant_id: tenant }).whereNull('deleted_at')
    .select('supplier_code', 'period', 'note')) as { supplier_code: string; period: PeriodoRevision; note: string | null }[];
  const fija = new Map(fijadas.map((f) => [f.supplier_code, f]));
  const codes = [...new Set([...universo.map((u) => u.supplier_code), ...fija.keys()])];

  // Bindings con nombre, como el Calendario: un arreglo en `?` posicional knex lo expande a una lista.
  const nombres = new Map(((await trx.raw(`
    SELECT DISTINCT ON (x.code) x.code, x.name FROM catalog.suppliers x
     WHERE x.tenant_id = :t AND x.code = ANY(:codes::text[])
     ORDER BY x.code, (x.deleted_at IS NULL) DESC, x.updated_at DESC`, { t: tenant, codes })).rows as { code: string; name: string }[])
    .map((r) => [r.code, r.name]));

  // El peso: la MISMA compra y la MISMA regla que el embudo (DC10). Si no se puede leer, se declara.
  let errorCompra = '';
  const compra = await leerCompraDoceMeses(trx, hoy, codes, (e) => { errorCompra = (e as Error).message; });
  const total = compra ? [...compra.values()].reduce((a, c) => a + Math.max(0, c.monto), 0) : 0;
  const pesan = compra
    ? losPrimerosQueJuntan(codes, (c) => c, (c) => Math.max(0, compra.get(c)?.monto ?? 0), UMBRAL_COMPRA_REVISION_PCT)
    : null;
  const pct = (c: string): number | null =>
    !compra ? null : total > 0 ? Math.round((1000 * Math.max(0, compra.get(c)?.monto ?? 0)) / total) / 10 : 0;
  return {
    codes, fija, nombres, pesan, pct,
    peso: {
      measured: !!compra,
      note: compra ? null : `No se pudo leer la compra de 12 meses (${errorCompra || 'sin detalle'}): la regla del 80 % no se aplicó y sólo cuentan las periodicidades fijadas.`,
      umbral_pct: UMBRAL_COMPRA_REVISION_PCT,
    },
  };
}

async function armarCon(
  trx: Knex.Transaction, tenant: string, hoy: string, ahora: string, u: UniversoConPeso,
): Promise<{ hoy: string; ahora: string; lista: ListaRevision; reuniones: ReunionLeida[] }> {
  const { codes, fija, nombres, pesan, pct, peso } = u;
  const reuniones = (await trx.raw(`
    SELECT id::text AS id, supplier_code, kind, status, ${ISO('starts_at')} AS starts_at, ${ISO('ends_at')} AS ends_at
      FROM ${MEETINGS} WHERE tenant_id = ? ORDER BY starts_at`, [tenant])).rows as ReunionLeida[];
  const revisiones = new Map<string, ReunionLeida[]>();
  for (const r of reuniones) {
    if (r.kind !== 'business_review') continue;
    const suyas = revisiones.get(r.supplier_code) ?? [];
    suyas.push(r);
    revisiones.set(r.supplier_code, suyas);
  }

  const abiertos = new Map(((await trx.raw(`
    SELECT m.supplier_code, count(*)::int AS n
      FROM ${AGREEMENTS} a JOIN ${MEETINGS} m ON m.tenant_id = a.tenant_id AND m.id = a.meeting_id
     WHERE a.tenant_id = ? AND a.status IN ('pending', 'in_progress')
     GROUP BY 1`, [tenant])).rows as { supplier_code: string; n: number }[]).map((r) => [r.supplier_code, Number(r.n)]));

  const periodos = Object.fromEntries(CON_FECHA.map((p) => {
    const x = periodoQueContiene(p, hoy);
    return [p, { ...x, dias_restantes: diasQueQuedan(hoy, x.hasta) } satisfies PeriodoEnCurso];
  })) as Record<PeriodoConFecha, PeriodoEnCurso>;

  const filas: FilaRevision[] = codes.map((code) => {
    const f = fija.get(code) ?? null;
    const { periodo, origen } = periodicidadQueManda(f?.period ?? null, pesan ? pesan.has(code) : null);
    const suyas = revisiones.get(code) ?? [];
    const conFecha = periodo && periodo !== 'on_request' ? periodos[periodo] : null;
    const sit = conFecha ? situacionEnElPeriodo(suyas, conFecha, ahora) : null;
    const ultima = ultimaHecha(suyas);
    const proxima = suyas
      .filter((r) => (r.status === 'scheduled' || r.status === 'to_confirm') && Date.parse(r.ends_at) > Date.parse(ahora))
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0] ?? null;
    return {
      supplier_code: code,
      supplier_name: nombres.get(code) ?? null,
      compra_pct: pct(code),
      periodo,
      origen,
      nota: f?.note ?? null,
      situacion: sit?.situacion ?? null,
      reunion: sit?.reunion ? breve(sit.reunion, ahora) : null,
      ultima_hecha: ultima?.starts_at ?? null,
      proxima: proxima ? breve(proxima, ahora) : null,
      acuerdos_abiertos: abiertos.get(code) ?? 0,
    };
  });

  const conteos = Object.fromEntries(SITUACIONES_REVISION.map((s) => [s, filas.filter((x) => x.situacion === s).length])) as Record<SituacionRevision, number>;
  return {
    hoy, ahora, reuniones,
    lista: {
      hoy,
      periodos,
      peso,
      conteos: {
        ...conteos,
        a_pedido: filas.filter((x) => x.periodo === 'on_request').length,
        no_medido: filas.filter((x) => x.periodo === null).length,
      },
      // Los que tienen periodo, con lo que falta primero; los que no (a pedido, no medido), al final y por peso.
      proveedores: [
        ...ordenarRevision(filas.filter((x): x is FilaRevision & { situacion: SituacionRevision } => x.situacion !== null)),
        ...filas.filter((x) => x.situacion === null)
          .sort((a, b) => (b.compra_pct ?? -1) - (a.compra_pct ?? -1) || a.supplier_code.localeCompare(b.supplier_code)),
      ],
    },
  };
}

/** `GET /compras/proveedores/revision` — los proveedores con su periodicidad y cómo van en su periodo (DC10, DC47). */
export async function leerLista(trx: Knex.Transaction, tenant: string): Promise<ListaRevision> {
  return (await armar(trx, tenant)).lista;
}

/** Valida la forma de la clave (la de Kepler); su existencia la mira quien la usa. */
function clave(codigo: string): string {
  const c = (codigo ?? '').trim();
  if (!CLAVE.test(c)) throw new RevisionError('invalida', 'La clave del proveedor no es válida.');
  return c;
}

/**
 * `GET /compras/proveedores/revision/:codigo` — la ficha del lado proveedor (§10.21). La cartera la pone el servicio
 * (viene de Finanzas por el puerto, fuera de esta transacción). Cada bloque en su SAVEPOINT: el que falla se declara.
 */
export async function leerFicha(trx: Knex.Transaction, tenant: string, codigo: string): Promise<Omit<FichaRevision, 'cartera'>> {
  const code = clave(codigo);
  const { hoy, ahora, lista, reuniones } = await armar(trx, tenant);
  const proveedor = lista.proveedores.find((p) => p.supplier_code === code);
  if (!proveedor) {
    const hay = await trx('catalog.suppliers').where({ tenant_id: tenant, code }).first('id');
    if (!hay) throw new RevisionError('no_encontrada', `La clave ${code} no está en el catálogo de proveedores.`);
  }
  const fila: FilaRevision = proveedor ?? {
    supplier_code: code, supplier_name: null, compra_pct: lista.peso.measured ? 0 : null, periodo: null, origen: 'no_medido',
    nota: null, situacion: null, reunion: null, ultima_hecha: null, proxima: null, acuerdos_abiertos: 0,
  };

  // La compra mes a mes y la historia sin huecos (de TODA la compra: es la cobertura de la copia, no del proveedor).
  const compraR = await aparte(trx, 'compra', async (sp) => {
    const meses = (await sp.raw(`
      SELECT to_char(date_trunc('month', o.doc_date), 'YYYY-MM') AS mes,
             COALESCE(sum(o.monto) FILTER (WHERE o.estatus <> 'C'), 0)::float8 AS monto,
             count(DISTINCT (o.sucursal, o.folio)) FILTER (WHERE o.estatus <> 'C')::int AS ocs,
             count(DISTINCT o.sucursal) FILTER (WHERE o.estatus <> 'C')::int AS sucursales
        FROM analytics.erp_purchase_orders o
       WHERE o.tenant_id = ? AND o.proveedor_code = ? AND o.doc_date > (?::date - 365) AND o.doc_date <= ?::date
       GROUP BY 1 ORDER BY 1`, [tenant, code, hoy, hoy])).rows as { mes: string; monto: number; ocs: number; sucursales: number }[];
    const cobertura = (await sp.raw(`
      SELECT sucursal, to_char(date_trunc('month', doc_date), 'YYYY-MM') AS mes, count(DISTINCT folio)::int AS ocs
        FROM analytics.erp_purchase_orders WHERE tenant_id = ? AND doc_date <= ?::date GROUP BY 1, 2`, [tenant, hoy])).rows as { sucursal: string; mes: string; ocs: number }[];
    return { meses, historia: historiaSinHuecos(cobertura.map((c) => ({ ...c, ocs: Number(c.ocs) })), hoy.slice(0, 7)) };
  });
  const compra: CompraDeLaFicha | BloqueNoMedido = compraR.ok
    ? {
      measured: true, base: 'con_impuestos',
      monto_12m: Math.round(100 * compraR.v.meses.reduce((a, m) => a + Number(m.monto), 0)) / 100,
      ocs_12m: compraR.v.meses.reduce((a, m) => a + Number(m.ocs), 0),
      por_mes: compraR.v.meses.map((m) => ({ mes: m.mes, monto: Math.round(100 * Number(m.monto)) / 100, ocs: Number(m.ocs), sucursales: Number(m.sucursales) })),
      historia: compraR.v.historia,
      note: 'Órdenes de compra de Kepler vivas (sin canceladas), por la fecha de la orden. Un mes flojo puede ser una sucursal que la copia todavía no traía: ver desde cuándo hay historia de cada una.',
    }
    : NO_MEDIDO(`No se pudo leer la compra de este proveedor: ${compraR.error}`);
  const tendencia = NO_MEDIDO(compraR.ok ? notaDeTendencia(compraR.v.historia, hoy) : 'Sin la compra no se puede hablar de tendencia.');

  const suyas = reuniones.filter((r) => r.supplier_code === code)
    .sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at)).slice(0, 10)
    .map((r) => ({ ...breve(r, ahora), kind: r.kind }));

  const acu = (await trx.raw(`
    SELECT count(*)::int AS abiertos, count(*) FILTER (WHERE a.due_date < ?::date)::int AS vencidos
      FROM ${AGREEMENTS} a JOIN ${MEETINGS} m ON m.tenant_id = a.tenant_id AND m.id = a.meeting_id
     WHERE a.tenant_id = ? AND m.supplier_code = ? AND a.status IN ('pending', 'in_progress')`, [hoy, tenant, code])).rows[0];

  const reglasR = await aparte(trx, 'reglas del Calendario', async (sp) => Number((await sp('commercial.purchase_review_rules')
    .where({ tenant_id: tenant, supplier_code: code }).whereNull('deleted_at').count<{ n: string }[]>({ n: '*' }))[0]?.n) || 0);

  // La condición pactada, con la misma clasificación que Parámetros › plazos (RE.30).
  const condR = await aparte(trx, 'plazo pactado', async (sp) => (await sp.raw(`
    SELECT credit_days, credit_term_base, credit_terms_updated_at IS NOT NULL AS confirmado, is_internal
      FROM catalog.suppliers WHERE tenant_id = ? AND code = ? AND deleted_at IS NULL
     ORDER BY updated_at DESC LIMIT 1`, [tenant, code])).rows[0] as { credit_days: number | string | null; credit_term_base: string | null; confirmado: boolean; is_internal: boolean } | undefined);
  const condicion: CondicionDeLaFicha | BloqueNoMedido = !condR.ok
    ? NO_MEDIDO(`No se pudo leer el plazo pactado: ${condR.error}`)
    : !condR.v
      ? { measured: true, plazo_dias: null, base_plazo: null, estado: 'sin_ficha' }
      : {
        measured: true,
        plazo_dias: condR.v.credit_days == null ? null : Number(condR.v.credit_days),
        base_plazo: condR.v.credit_term_base ?? null,
        estado: condR.v.is_internal ? 'interno' : condR.v.credit_days == null ? 'sin_plazo' : condR.v.confirmado ? 'confirmado' : 'sin_confirmar',
      };

  // El cumplimiento de surtido: la matvista de RA-DYN.U5, con SU fecha (no se refresca sola). El proveedor sale ahí por
  // NOMBRE → ficha; se suman las fichas de la clave y el % se recalcula ponderado por dinero.
  const surR = await aparte(trx, 'surtido', async (sp) => {
    const s = (await sp.raw(`
      SELECT sum(v.renglones)::int AS renglones, sum(v.completos)::int AS completos,
             sum(v.importe_pedido)::float8 AS pedido, sum(v.importe_no_surtido)::float8 AS no_surtido, sum(v.ordenes)::int AS ordenes
        FROM analytics.v_supplier_fill_rate v
       WHERE v.tenant_id = ? AND v.supplier_id IN (SELECT id FROM catalog.suppliers WHERE tenant_id = ? AND code = ?)`, [tenant, tenant, code])).rows[0];
    const al = (await sp.raw(`SELECT to_char(max(calculado_al) AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS al FROM analytics.mv_supplier_fill_rate WHERE tenant_id = ?`, [tenant])).rows[0]?.al as string | null;
    return { s, al };
  });
  let surtido: SurtidoDeLaFicha | BloqueNoMedido;
  if (!surR.ok) surtido = NO_MEDIDO(`No se pudo leer el cumplimiento de surtido: ${surR.error}`);
  else if (!surR.v.al) surtido = NO_MEDIDO('El cumplimiento de surtido nunca se ha calculado en esta base.');
  else if (!Number(surR.v.s?.renglones)) surtido = NO_MEDIDO(`Sin renglones de orden de compra de este proveedor en el cálculo del ${surR.v.al} (ahí el proveedor sale por su NOMBRE en Kepler: si cambió, no se ligó a su ficha).`);
  else {
    const pedido = Number(surR.v.s.pedido) || 0;
    const renglones = Number(surR.v.s.renglones);
    surtido = {
      measured: true, base: 'sin_impuestos',
      fill_rate_pct: pedido > 0 ? Math.round((1000 * (pedido - (Number(surR.v.s.no_surtido) || 0))) / pedido) / 10 : null,
      pct_completos: Math.round((1000 * (Number(surR.v.s.completos) || 0)) / renglones) / 10,
      ordenes: Number(surR.v.s.ordenes) || 0,
      renglones,
      muestra_chica: renglones < 25,
      calculado_al: surR.v.al,
      note: `Calculado el ${surR.v.al} sobre los 365 días anteriores; no se refresca solo. No separa lo que Compras canceló de lo que el proveedor no surtió, y deja fuera la compra sin orden.`,
    };
  }

  // Mercadotecnia: los MKTN001 de este proveedor y cuántos hay en toda la Suite, sin los borrados. Suyo = su clave del
  // catálogo es la del proveedor O cumple un acuerdo de una reunión con él (`[PQ.3.10.2]`: el alta de MKT.1 guarda el
  // proveedor sólo como texto, así que sin la liga ninguno contaba).
  const mktR = await aparte(trx, 'Mercadotecnia', async (sp) => (await sp.raw(`
    SELECT count(*) FILTER (
             WHERE p.supplier_id IN (SELECT id FROM catalog.suppliers WHERE tenant_id = :t AND code = :c)
                OR p.id IN (SELECT a.promo_agreement_id FROM commercial.supplier_agreements a
                              JOIN commercial.supplier_meetings m ON m.tenant_id = a.tenant_id AND m.id = a.meeting_id
                             WHERE a.tenant_id = :t AND m.supplier_code = :c AND a.promo_agreement_id IS NOT NULL))::int AS suyos,
           count(*)::int AS todos
      FROM commercial.promo_agreements p WHERE p.tenant_id = :t AND p.deleted_at IS NULL`, { t: tenant, c: code })).rows[0] as { suyos: number; todos: number });
  const mercadotecnia = mktR.ok
    ? { measured: true as const, acuerdos: Number(mktR.v.suyos), en_la_suite: Number(mktR.v.todos) }
    : NO_MEDIDO(`No se pudieron leer los acuerdos de Mercadotecnia: ${mktR.error}`);

  return {
    hoy,
    proveedor: fila,
    compra,
    tendencia,
    reuniones: suyas,
    acuerdos: { abiertos: Number(acu?.abiertos) || 0, vencidos: Number(acu?.vencidos) || 0 },
    calendario: reglasR.ok ? { measured: true, reglas_vivas: reglasR.v } : NO_MEDIDO(`No se pudieron leer las reglas del Calendario: ${reglasR.error}`),
    condicion,
    surtido,
    mercadotecnia,
    tiempo_entrega: NO_MEDIDO('No se mide todavía: en Kepler la mayoría de las órdenes se capturan el mismo día que la entrada, así que su diferencia no es el tiempo real. Es PQ.3.27.'),
  };
}

// ── `[PQ.3.30]` La ficha del lado VENTA (anexo C §10.22; DC48, DC50, DC51, DC52) ───────────────────────────────────────
//
// Las tres fuentes ya existen y se leen como están (ADR-056, regla 1: nada se copia):
//  - `analytics.v_margin_standard_daily` — venta neta SIN impuestos y su costo, por almacén × producto × día × documento
//    (VERDAD §16; nunca `mv_sales_blended`, que repite el markup). Medido el 2026-11-30: el 100 % de la venta de oct–nov trae
//    costo. El `U-D-12` (doctype 12) se deja fuera y se suma aparte (DC51): mezcla la re-factura vecinal con venta real.
//  - `analytics.v_product_taxonomy` — el tipo y el grupo de Kepler por SKU (DC50; `catalog.products.category_id` no sirve).
//  - `analytics.v_branch_erp_cutover` — desde cuándo vende cada sucursal en Kepler (DC52, VERDAD §5).
const MARGEN = 'analytics.v_margin_standard_daily';
const TAXONOMIA = 'analytics.v_product_taxonomy';
const CORTE = 'analytics.v_branch_erp_cutover';

/**
 * `GET /compras/proveedores/revision/:codigo/venta` — la venta de la línea del proveedor en el catálogo (DC48), en la
 * ventana de DC52: total, margen, por categoría con su share y por piso. Canal y clientes, declarados (DC51, PQ.3.31). Lo
 * que no se pudo leer se declara; una clave que no está en el catálogo es 404.
 */
export async function leerVenta(trx: Knex.Transaction, tenant: string, codigo: string): Promise<FichaDeVenta> {
  const code = clave(codigo);
  const hay = await trx('catalog.suppliers').where({ tenant_id: tenant, code }).first('id');
  if (!hay) throw new RevisionError('no_encontrada', `La clave ${code} no está en el catálogo de proveedores.`);
  const { hoy } = await relojMx(trx);
  const con = (venta: FichaDeVenta['venta']): FichaDeVenta => ({
    supplier_code: code, venta, canales: NO_MEDIDO(NOTA_CANALES), clientes: NO_MEDIDO(NOTA_CLIENTES),
  });

  // La última sucursal en cambiarse a Kepler decide qué trimestre está completo. `-infinity` = vendió siempre en Kepler.
  const corteR = await aparte(trx, 'cambio a Kepler', async (sp) => (await sp.raw(`
    SELECT count(*)::int AS n, max(cutover_date) FILTER (WHERE cutover_date > '-infinity'::date)::text AS desde
      FROM ${CORTE} WHERE tenant_id = ?`, [tenant])).rows[0] as { n: number; desde: string | null });
  if (!corteR.ok) return con(NO_MEDIDO(`No se pudo leer desde cuándo vende cada sucursal en Kepler: ${corteR.error}`));
  if (!Number(corteR.v?.n)) {
    return con(NO_MEDIDO('No hay registro de cuándo empezó cada sucursal a vender en Kepler: sin eso no se sabe qué periodo está completo.'));
  }
  const ventana = ventanaDeVenta(hoy, corteR.v.desde ?? null);
  if ('sin' in ventana) return con(NO_MEDIDO(ventana.sin));

  const ventaR = await aparte(trx, 'venta', async (sp) => {
    const renglones = ((await sp.raw(`
      SELECT t.tipo_code, t.tipo_nombre AS tipo, t.grupo_code, t.grupo_nombre AS grupo,
             w.code AS almacen, w.name AS almacen_nombre, m.es_ruta,
             COALESCE(sum(m.venta_neta) FILTER (WHERE m.doctype <> 12), 0)::float8 AS venta,
             COALESCE(sum(m.venta_neta_costeada) FILTER (WHERE m.doctype <> 12), 0)::float8 AS costeada,
             (sum(m.cogs) FILTER (WHERE m.doctype <> 12))::float8 AS cogs,
             COALESCE(sum(m.venta_neta) FILTER (WHERE m.doctype = 12), 0)::float8 AS ud12,
             (max(m.sale_date) FILTER (WHERE m.doctype <> 12))::text AS al
        FROM ${MARGEN} m
        JOIN catalog.products p ON p.id = m.product_id
        JOIN catalog.suppliers s ON s.id = p.supplier_id
        JOIN commercial.warehouses w ON w.id = m.warehouse_id
        LEFT JOIN ${TAXONOMIA} t ON t.sku = m.sku
       WHERE m.tenant_id = ? AND s.tenant_id = ? AND s.code = ? AND m.sale_date BETWEEN ?::date AND ?::date
       GROUP BY 1, 2, 3, 4, 5, 6, 7`, [tenant, tenant, code, ventana.desde, ventana.hasta])).rows as RenglonDeVenta[])
      .map((r) => ({ ...r, es_ruta: Boolean(r.es_ruta) }));
    // La venta de TODA la categoría (de cualquier proveedor), sólo de las categorías donde vendió la línea.
    const pares = [...new Set(renglones.filter((r) => r.tipo_code && r.grupo_code && Number(r.venta) !== 0)
      .map((r) => `${r.tipo_code}|${r.grupo_code}`))];
    const totales = pares.length ? ((await sp.raw(`
      SELECT t.tipo_code, t.grupo_code, COALESCE(sum(m.venta_neta), 0)::float8 AS venta
        FROM ${MARGEN} m JOIN ${TAXONOMIA} t ON t.sku = m.sku
       WHERE m.tenant_id = ? AND m.sale_date BETWEEN ?::date AND ?::date AND m.doctype <> 12
         AND t.tipo_code || '|' || t.grupo_code = ANY(?::text[])
       GROUP BY 1, 2`, [tenant, ventana.desde, ventana.hasta, pares])).rows as TotalDeCategoria[]) : [];
    return armarVenta(renglones, totales);
  });
  if (!ventaR.ok) return con(NO_MEDIDO(`No se pudo leer la venta de este proveedor: ${ventaR.error}`));
  return con({ measured: true, base: 'sin_impuestos', ventana, ...ventaR.v, note: NOTA_VENTA });
}

/**
 * `PUT /compras/proveedores/revision/:codigo/periodicidad` — fijar (o quitar con `period: null`) la periodicidad. Una
 * viva por proveedor: cambiarla la actualiza; quitarla la FECHA (nunca DELETE). La clave tiene que estar en el catálogo
 * (cualquier ficha, también borrada, como Citas).
 */
export async function fijarPeriodicidad(
  trx: Knex.Transaction, tenant: string, quien: Quien, codigo: string, dto: unknown,
): Promise<PeriodicidadGuardada> {
  const code = clave(codigo);
  const v = validarPeriodicidad(dto);
  const hay = await trx('catalog.suppliers').where({ tenant_id: tenant, code }).first('id');
  if (!hay) throw new RevisionError('no_encontrada', `La clave ${code} no está en el catálogo de proveedores.`);
  const viva = (await trx(CADENCE).where({ tenant_id: tenant, supplier_code: code }).whereNull('deleted_at').forUpdate()
    .first('id', 'period', 'note')) as { id: string; period: PeriodoRevision; note: string | null } | undefined;
  if (v.period === null) {
    if (viva) {
      await trx(CADENCE).where({ tenant_id: tenant, id: viva.id })
        .update({ deleted_at: trx.fn.now(), deleted_by: quien.userId, updated_by: quien.userId, updated_at: trx.fn.now() });
    }
    return { supplier_code: code, fijada: null, nota: null };
  }
  if (!(PERIODOS_REVISION as readonly string[]).includes(v.period)) throw new RevisionError('invalida', 'Periodicidad desconocida.');
  if (viva) {
    await trx(CADENCE).where({ tenant_id: tenant, id: viva.id })
      .update({ period: v.period, note: v.note, updated_by: quien.userId, updated_at: trx.fn.now() });
  } else {
    await trx(CADENCE).insert({ tenant_id: tenant, supplier_code: code, period: v.period, note: v.note, created_by: quien.userId, updated_by: quien.userId });
  }
  return { supplier_code: code, fijada: v.period, nota: v.note };
}
