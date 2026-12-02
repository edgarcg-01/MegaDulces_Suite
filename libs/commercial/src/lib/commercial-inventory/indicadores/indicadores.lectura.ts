/**
 * `[ICR.Z.A3]` **Lo que los indicadores leen de la base**, armado como `EntradaIndicadores`.
 *
 * Sólo LEE. Cada pieza en su propio savepoint: una que falla (una tabla que todavía no existe, un
 * timeout de Kepler) sale `{ ok: false, error }` y su indicador queda NO MEDIDO; las demás siguen.
 * Nunca lanza.
 *
 * Fuentes (nada se copia, regla 1):
 *  - Cuadrilla, ritmo, ubicaciones terminadas, ráfagas: `indicadores.consultas.ts` (las mismas del script).
 *  - Mapa y «cerrada»: `v_warehouse_racks` + `inventory_count_rack_state`, con `estadoDeFilas` de la compuerta.
 *  - Renglones: «contado», `SIN_EQUIVALENCIA` y `RESUELTO_POR_PERSONA` del servicio; costo = resolvedor KE.3.
 *  - Línea base: la [A1] del análisis filtrada a la sucursal, con su propio `statement_timeout`.
 *
 * ⛔ Quien llama pasa la conexión con el tenant ya puesto (`tk.run`): RLS forzado.
 */
import type { Knex } from 'knex';
import { RESUELTO_POR_PERSONA, SIN_EQUIVALENCIA, sinEquivalenciaPendiente } from '../inventory-count.service';
import { estadoDeFilas } from '../compuerta/compuerta.sql';
import { mensajeDeError } from './rastro.lectura';
import { CAUSAS_DE_DIFERENCIA } from '../cuadre-a-cero';
import { joinCostoConfiable, vistaDeCostoLista } from '../costo-del-inventario';
import {
  SQL_LIBERACIONES,
  SQL_LINEA_BASE_SUCURSAL,
  HORA_DEL_TELEFONO,
  sqlPersonas,
  SQL_RAFAGAS,
  SQL_RESUMEN_DEL_EVENTO,
  SQL_UBICACIONES_TERMINADAS,
} from './indicadores.consultas';
import type {
  EntradaIndicadores,
  EstadoDeRack,
  FolioLeido,
  LineaBaseFila,
  MapaLeido,
  PersonaLeida,
  Pieza,
  RenglonLeido,
  UbicacionTerminada,
} from './indicadores';

/** La línea base lee Kepler (`kdm1`×`kdm2` de una sucursal): si tarda más, sale NO MEDIDA. */
const TIMEOUT_LINEA_BASE = '8s';

/** El espejo en código del catálogo de causas (`cuadre-a-cero.ts`), para cuando la tabla aún no existe. */
const ROTULO_DE_CAUSA = new Map(CAUSAS_DE_DIFERENCIA.map((c) => [c.code, c.label] as const));

const num = (v: unknown): number | null => (v == null ? null : Number(v));
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const fecha = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

async function pieza<T>(t: Knex.Transaction, leer: (sp: Knex.Transaction) => Promise<T>): Promise<Pieza<T>> {
  try {
    const datos = await t.transaction(async (sp) => leer(sp));
    return { ok: true, datos };
  } catch (e) {
    return { ok: false, error: mensajeDeError(e) };
  }
}

async function existe(t: Knex, rel: string): Promise<boolean> {
  const { rows } = (await t.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [rel])) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

async function tieneColumna(t: Knex, schema: string, tabla: string, col: string): Promise<boolean> {
  const { rows } = (await t.raw(
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?) AS ok`,
    [schema, tabla, col],
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

const tablaQueFalta = (rel: string): Error => new Error(`la tabla ${rel} todavía no existe en esta base`);

interface FilaFolio {
  id: string;
  folio: string;
  tipo: string;
  ritmo: string | null;
  status: string;
  warehouse_id: string;
  kepler_code: string | null;
  almacen: string | null;
  tolerancia_pct: string | number | null;
  vuelta_actual: number | null;
  abierto_en: Date | string | null;
  cerrado_en: Date | string | null;
  cut_at: Date | string | null;
  hasta_linea_base: Date | string | null;
  reconciled_by: string | null;
}

export async function leerIndicadores(db: Knex, countId: string, reloj: () => Date = () => new Date()): Promise<EntradaIndicadores> {
  const fallida = (error: string): EntradaIndicadores => {
    const p = { ok: false as const, error };
    return {
      lectura: { ok: false, error },
      folio: null,
      renglones: p,
      personas: p,
      ubicaciones_terminadas: p,
      rafagas: p,
      resumen: p,
      mapa: p,
      liberaciones: p,
      linea_base: p,
    };
  };
  try {
    return await db.transaction(async (t) => {
      const conCorte = await tieneColumna(t, 'commercial', 'inventory_counts', 'cut_at');
      const { rows } = (await t.raw(
        `SELECT c.id, c.folio, c.type AS tipo, c.ritmo, c.status, c.warehouse_id, w.kepler_code,
                COALESCE(w.name, w.code) AS almacen,
                c.recount_threshold_pct AS tolerancia_pct, c.current_pass::int AS vuelta_actual,
                COALESCE(c.started_at, c.created_at) AS abierto_en,
                COALESCE(c.reconciled_at, c.closed_at) AS cerrado_en,
                ${conCorte ? 'c.cut_at' : 'NULL::timestamptz'} AS cut_at,
                to_char((COALESCE(${conCorte ? 'c.cut_at, ' : ''}c.started_at, c.created_at) AT TIME ZONE 'America/Mexico_City')::date - 1, 'YYYY-MM-DD') AS hasta_linea_base,
                c.reconciled_by::text AS reconciled_by
           FROM commercial.inventory_counts c
           LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id AND w.tenant_id = c.tenant_id
          WHERE c.id = ?`,
        [countId],
      )) as { rows: FilaFolio[] };
      const fo = rows[0];
      if (!fo) return fallida('el folio no existe (o no es de este tenant)');
      const folio: FolioLeido = {
        id: fo.id,
        folio: fo.folio,
        tipo: fo.tipo,
        ritmo: fo.ritmo,
        status: fo.status,
        sucursal: fo.kepler_code,
        tolerancia_pct: Number(fo.tolerancia_pct ?? 0),
        vuelta_actual: Number(fo.vuelta_actual ?? 1),
        almacen: fo.almacen,
        cut_at: iso(fo.cut_at),
        abierto_en: iso(fo.abierto_en),
        cerrado_en: iso(fo.cerrado_en),
      };
      const b = { count_id: countId };

      // ── Renglones ─────────────────────────────────────────────────────────────────────────
      // `[ICR.Z0.5]` (integración) El costo CONFIABLE (sólo `usable`): lo demás sale «sin costo», nunca $0.
      const conCosto = await vistaDeCostoLista(t);
      const conCausas = await existe(t, 'commercial.inventory_variance_causes');
      const renglones = await pieza<RenglonLeido[]>(t, async (sp) => {
        const { rows: rs } = (await sp.raw(
          `SELECT i.id::text AS item_id, i.unit_label AS unidad, i.expected_qty::float8 AS foto,
                  COALESCE(i.final_qty, i.count_3, i.count_2, i.count_1)::float8 AS contado,
                  i.count_1::float8 AS count_1, i.count_2::float8 AS count_2,
                  ${conCosto ? 'COALESCE(i.unit_cost, uc.costo_unitario)' : 'i.unit_cost'}::float8 AS costo,
                  ${sinEquivalenciaPendiente('eq.sin_equivalencia')} AS no_comparable,
                  ${RESUELTO_POR_PERSONA} AS fijado_a_mano,
                  COALESCE(p.sku, i.product_sku) AS sku, p.nombre,
                  NULLIF(btrim(i.reason_code), '') AS causa_code,
                  (to_jsonb(i)->>'adjustment_qty')::float8 AS ajuste,
                  ${conCausas ? 'COALESCE(vc.label, NULLIF(btrim(i.reason_code), \'\'))' : "NULLIF(btrim(i.reason_code), '')"} AS causa
             FROM commercial.inventory_count_items i
             CROSS JOIN LATERAL (SELECT ${SIN_EQUIVALENCIA} AS sin_equivalencia) eq
             LEFT JOIN catalog.products p ON p.id = i.product_id
             ${conCosto ? joinCostoConfiable('uc', 'i.tenant_id', 'i.product_id') : ''}
             ${conCausas ? 'LEFT JOIN commercial.inventory_variance_causes vc ON vc.tenant_id = i.tenant_id AND vc.code = i.reason_code' : ''}
            WHERE i.count_id = ?`,
          conCosto ? [fo.warehouse_id, countId] : [countId],
        )) as { rows: { item_id: string; unidad: string | null; foto: number; contado: number | null; count_1: number | null; count_2: number | null; costo: number | null; no_comparable: boolean; fijado_a_mano: boolean; sku: string | null; nombre: string | null; causa_code: string | null; causa: string | null; ajuste: number | null }[] };
        return rs.map((r) => ({
          item_id: r.item_id,
          unidad: r.unidad,
          foto: Number(r.foto),
          contado: num(r.contado),
          count_1: num(r.count_1),
          count_2: num(r.count_2),
          costo: num(r.costo),
          no_comparable: r.no_comparable === true,
          fijado_a_mano: r.fijado_a_mano === true,
          sku: r.sku,
          nombre: r.nombre,
          causa_code: r.causa_code,
          causa: conCausas ? r.causa : r.causa_code ? (ROTULO_DE_CAUSA.get(r.causa_code) ?? r.causa_code) : null,
          ajuste: num(r.ajuste),
        }));
      });

      // ── Cuadrilla (las consultas del script) ──────────────────────────────────────────────
      const personas = await pieza<PersonaLeida[]>(t, async (sp) => {
        // `[ICR.Z1.3]` El ritmo con la hora del teléfono cuando la bitácora la trae (columna de H).
        const conHoraTel = (await sp.raw(
          `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'client_captured_at' AND NOT attisdropped) AS ok`,
        )).rows[0]?.ok === true;
        const { rows: rs } = (await sp.raw(sqlPersonas(conHoraTel ? HORA_DEL_TELEFONO : undefined), b)) as { rows: { capturas: number; min_activos: number | null; min_presente: number | null }[] };
        return rs.map((r) => ({ capturas: Number(r.capturas), min_activos: num(r.min_activos), min_presente: num(r.min_presente) }));
      });
      const ubicaciones_terminadas = await pieza<UbicacionTerminada[]>(t, async (sp) => {
        const { rows: rs } = (await sp.raw(SQL_UBICACIONES_TERMINADAS, b)) as { rows: { zona: string; vuelta: number; minutos: number; liberada: boolean }[] };
        return rs.map((r) => ({ zona: r.zona, vuelta: Number(r.vuelta), minutos: Number(r.minutos), liberada: r.liberada === true }));
      });
      const rafagas = await pieza(t, async (sp) => {
        const { rows: rs } = (await sp.raw(SQL_RAFAGAS, b)) as { rows: { capturas_en_rafaga: string | number; capturas_total: string | number }[] };
        return { capturas_en_rafaga: Number(rs[0]?.capturas_en_rafaga ?? 0), capturas_total: Number(rs[0]?.capturas_total ?? 0) };
      });
      const resumen = await pieza(t, async (sp) => {
        const { rows: rs } = (await sp.raw(SQL_RESUMEN_DEL_EVENTO, b)) as {
          rows: { vuelta_1: string | number; capturas: string | number; personas: string | number; horas_de_principio_a_fin: string | number | null }[];
        };
        const r = rs[0];
        return {
          capturas_vuelta_1: Number(r?.vuelta_1 ?? 0),
          capturas: Number(r?.capturas ?? 0),
          personas: Number(r?.personas ?? 0),
          horas: num(r?.horas_de_principio_a_fin),
        };
      });
      const liberaciones = await pieza(t, async (sp) => {
        const { rows: rs } = (await sp.raw(SQL_LIBERACIONES, b)) as { rows: { liberaciones: number }[] };
        return Number(rs[0]?.liberaciones ?? 0);
      });

      // ── Mapa: la misma definición de «rack» y de «cerrada» que la compuerta ──────────────────
      const mapa = await pieza<MapaLeido>(t, async (sp) => {
        const { rows: racks } = (await sp.raw(
          `SELECT r.id::text AS id FROM commercial.v_warehouse_racks r WHERE r.warehouse_id = ? AND r.active`,
          [fo.warehouse_id],
        )) as { rows: { id: string }[] };
        const { rows: est } = (await sp.raw(
          `SELECT s.aisle_id::text AS aisle_id, s.pass::int AS pass, s.status FROM commercial.inventory_count_rack_state s WHERE s.count_id = ?`,
          [countId],
        )) as { rows: { aisle_id: string | null; pass: number; status: string }[] };
        const porRack = new Map<string, { pass: number; status: string }[]>();
        for (const e of est) {
          if (!e.aisle_id) continue;
          const l = porRack.get(e.aisle_id) ?? [];
          l.push(e);
          porRack.set(e.aisle_id, l);
        }
        const estados: EstadoDeRack[] = racks.map((r) => estadoDeFilas(porRack.get(r.id) ?? []));
        const vuelta1_cerradas = racks.filter((r) => (porRack.get(r.id) ?? []).some((x) => x.pass === 1 && x.status === 'done')).length;
        // `[ICR.Z1.3]` Niveles declarados vacíos (por vuelta). Sin la tabla de H: no se dice nada (undefined).
        const conNiveles = await existe(sp, 'commercial.inventory_count_level_state');
        const niveles_vacios = conNiveles
          ? Number((await sp('commercial.inventory_count_level_state').where({ count_id: countId, empty: true }).count<{ n: string }[]>('* as n'))[0]?.n ?? 0)
          : undefined;
        return { estados, vuelta1_cerradas, ...(niveles_vacios === undefined ? {} : { niveles_vacios }) };
      });

      // ── Línea base de Kepler ([A1] de esa sucursal), con su propio límite de tiempo ─────────
      const linea_base = fo.kepler_code
        ? await pieza<LineaBaseFila[]>(t, async (sp) => {
            const { rows: antes } = (await sp.raw(`SELECT current_setting('statement_timeout') AS v`)) as { rows: { v: string }[] };
            await sp.raw(`SET LOCAL statement_timeout = '${TIMEOUT_LINEA_BASE}'`);
            const { rows: rs } = (await sp.raw(`SELECT x.suc, to_char(x.fecha, 'YYYY-MM-DD') AS fecha, x.contados, x.tipo, x.exactitud_pct FROM (${SQL_LINEA_BASE_SUCURSAL}) x`, {
              sucursal: fo.kepler_code,
              hasta: fecha(fo.hasta_linea_base),
            })) as { rows: { suc: string; fecha: Date | string; contados: string | number; tipo: string; exactitud_pct: string | number | null }[] };
            // SET LOCAL sobrevive al RELEASE del savepoint: se devuelve el que estaba.
            await sp.raw(`SELECT set_config('statement_timeout', ?, true)`, [antes[0]?.v ?? '0']);
            return rs.map((r) => ({ suc: r.suc, fecha: fecha(r.fecha), contados: Number(r.contados), tipo: r.tipo, exactitud_pct: num(r.exactitud_pct) }));
          })
        : ({ ok: true, datos: [] } as Pieza<LineaBaseFila[]>);

      // ── Piezas del reporte que viven en tablas nuevas (si la tabla no existe: NO MEDIDO) ──────
      const recuentos = await pieza(t, async (sp) => {
        if (!(await existe(sp, 'commercial.inventory_count_recounts'))) throw tablaQueFalta('commercial.inventory_count_recounts');
        const { rows: rs } = (await sp.raw(
          `SELECT count(DISTINCT item_id)::int AS n FROM commercial.inventory_count_recounts
            WHERE count_id = ? AND list = 'pasan_a_cero' AND result = 'no_esta'`,
          [countId],
        )) as { rows: { n: number }[] };
        return { no_esta: Number(rs[0]?.n ?? 0) };
      });
      const muestras = await pieza(t, async (sp) => {
        if (!(await existe(sp, 'commercial.inventory_count_samples'))) throw tablaQueFalta('commercial.inventory_count_samples');
        const { rows: rs } = (await sp.raw(
          `SELECT count(*)::int AS revisadas, count(*) FILTER (WHERE NOT matches)::int AS fallas, count(DISTINCT zona)::int AS zonas
             FROM commercial.inventory_count_samples WHERE count_id = ?`,
          [countId],
        )) as { rows: { revisadas: number; fallas: number; zonas: number }[] };
        return { revisadas: Number(rs[0]?.revisadas ?? 0), fallas: Number(rs[0]?.fallas ?? 0), zonas: Number(rs[0]?.zonas ?? 0) };
      });
      const firmas = await pieza(t, async (sp) => {
        if (!(await existe(sp, 'commercial.inventory_count_coverage_acts'))) throw tablaQueFalta('commercial.inventory_count_coverage_acts');
        const { rows: rs } = (await sp.raw(
          `SELECT count(*)::int AS firmas, max(signed_at) AS ultima_en FROM commercial.inventory_count_coverage_acts WHERE count_id = ?`,
          [countId],
        )) as { rows: { firmas: number; ultima_en: Date | string | null }[] };
        return { firmas: Number(rs[0]?.firmas ?? 0), ultima_en: iso(rs[0]?.ultima_en) };
      });
      const segregacion = await pieza(t, async (sp) => {
        if (!fo.reconciled_by) return null;
        const { rows: rs } = (await sp.raw(
          `SELECT EXISTS (
             SELECT 1 FROM commercial.inventory_count_items i
              WHERE i.count_id = :count_id AND :quien IN (i.counted_by_1, i.counted_by_2, i.counted_by_3)
             UNION ALL
             SELECT 1 FROM commercial.inventory_count_scan_log l WHERE l.count_id = :count_id AND l.applied_by = :quien
           ) AS conto`,
          { count_id: countId, quien: fo.reconciled_by },
        )) as { rows: { conto: boolean }[] };
        return { reconcilio_quien_conto: rs[0]?.conto === true };
      });

      return {
        lectura: { ok: true, leido_en: reloj().toISOString() },
        folio,
        renglones,
        personas,
        ubicaciones_terminadas,
        rafagas,
        resumen,
        mapa,
        liberaciones,
        linea_base,
        recuentos,
        muestras,
        firmas,
        segregacion,
        causas_desde: conCausas ? 'tabla' : 'codigo',
      };
    });
  } catch (e) {
    return fallida(mensajeDeError(e));
  }
}
