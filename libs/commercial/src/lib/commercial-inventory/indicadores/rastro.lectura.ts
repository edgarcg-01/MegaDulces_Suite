/**
 * `[ICR.Z.A3]` **El rastro de un renglón: «de dónde viene» su diferencia** —
 * `GET commercial/inventory/counts/:id/items/:itemId/trail`.
 *
 * Libro al corte → capturas vivas de cada vuelta (cantidad, quién, dónde) → recuento → cantidad
 * fijada a mano → documentos de Kepler alrededor del corte y tránsito → venta desde el último conteo,
 * y «qué se hace» con la diferencia (la MISMA regla que el reporte, `queSeHace`).
 *
 * Sólo LEE; cada pieza en su savepoint, y una que falla sale NO MEDIDA con su motivo. Nunca lanza.
 * Fuentes: la captura viva es la identidad de `[ICR.M3]` (la más reciente por vuelta, rack y
 * persona), la misma que la compuerta; los documentos, `analytics.v_inventory_cut_documents` (el acta
 * de corte) con sus renglones de `kepler_ods.kdm2` deduplicados; la venta, la regla de [A3].
 * ⛔ Quien llama pasa la conexión con el tenant ya puesto (`tk.run`).
 */
import type { Knex } from 'knex';
import type {
  CapturaDelRastro,
  DocumentoDelRastro,
  FijadoAMano,
  IndicadorICR,
  RastroDelRenglon,
  RecuentoDelRastro,
  VentaDesdeElUltimoConteo,
} from '@megadulces/contracts';
import { RESUELTO_POR_PERSONA, SIN_EQUIVALENCIA, sinEquivalenciaPendiente } from '../inventory-count.service';
import { CAUSAS_DE_DIFERENCIA, esCuadreACero } from '../cuadre-a-cero';
import { queSeHace } from './indicadores';
import { notaLegible } from '../trece-mas-trece/entradas-de-la-base';

/** Ventana de documentos «alrededor del corte», en días de calendario (fecha del documento). */
export const DIAS_ANTES_DEL_CORTE = 2;
export const DIAS_DESPUES_DEL_CORTE = 1;
/** Un traspaso hacia esta sucursal enviado hasta tantos días antes del corte, sin recibir al corte, está en tránsito. */
export const DIAS_DE_TRANSITO = 30;
const TIMEOUT_KEPLER = '8s';

/** knex antepone el SQL al mensaje de Postgres («<sql> - <mensaje>»): la persona necesita el mensaje. */
export const mensajeDeError = (e: unknown): string =>
  e instanceof Error ? (e.message.split(' - ').pop() ?? e.message).slice(0, 300) : String(e);

const ROTULO_DE_CAUSA = new Map(CAUSAS_DE_DIFERENCIA.map((c) => [c.code, c.label] as const));
const num = (v: unknown): number | null => (v == null ? null : Number(v));
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));

type Leido<T> = { ok: true; datos: T } | { ok: false; error: string };

async function pieza<T>(t: Knex.Transaction, leer: (sp: Knex.Transaction) => Promise<T>): Promise<Leido<T>> {
  try {
    return { ok: true, datos: await t.transaction(async (sp) => leer(sp)) };
  } catch (e) {
    return { ok: false, error: mensajeDeError(e) };
  }
}

const aIndicador = <T>(p: Leido<T>, universo: string): IndicadorICR<T> =>
  p.ok ? { medido: true, valor: p.datos, universo } : { medido: false, motivo: p.error, universo, parcial: null };

async function existe(t: Knex, rel: string): Promise<boolean> {
  const { rows } = (await t.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [rel])) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

async function conTimeout<T>(sp: Knex.Transaction, f: () => Promise<T>): Promise<T> {
  const { rows } = (await sp.raw(`SELECT current_setting('statement_timeout') AS v`)) as { rows: { v: string }[] };
  await sp.raw(`SET LOCAL statement_timeout = '${TIMEOUT_KEPLER}'`);
  const r = await f();
  await sp.raw(`SELECT set_config('statement_timeout', ?, true)`, [rows[0]?.v ?? '0']);
  return r;
}

interface FilaItem {
  count_id: string;
  tipo: string;
  ritmo: string | null;
  tolerancia_pct: string | number | null;
  warehouse_id: string;
  kepler_code: string | null;
  abierto_en: Date | string | null;
  cut_at: Date | string | null;
  id: string;
  sku: string | null;
  nombre: string | null;
  unidad: string | null;
  foto: number;
  contado: number | null;
  estado: string;
  causa_code: string | null;
  causa_tabla: string | null;
  notas: string | null;
  final_qty: number | null;
  fijado: boolean;
  fijado_por: string | null;
  no_comparable: boolean;
}

export async function leerRastro(db: Knex, countId: string, itemId: string, reloj: () => Date = () => new Date()): Promise<RastroDelRenglon> {
  const vacio = (error: string): RastroDelRenglon => {
    const nm = { medido: false as const, motivo: error, universo: '', parcial: null };
    return {
      lectura: { ok: false, error },
      item: null,
      corte_en: null,
      corte_origen: 'sin_dato',
      vueltas: nm,
      recuentos: nm,
      fijado_a_mano: nm,
      documentos_kepler: nm,
      venta_desde_ultimo_conteo: nm,
      que_se_hace: null,
    };
  };
  try {
    return await db.transaction(async (t) => {
      const conCorte = !!(
        (await t.raw(
          `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'inventory_counts' AND column_name = 'cut_at') AS ok`,
        )) as { rows: { ok: boolean }[] }
      ).rows[0]?.ok;
      const conCausas = await existe(t, 'commercial.inventory_variance_causes');
      const { rows } = (await t.raw(
        `SELECT c.id::text AS count_id, c.type AS tipo, c.ritmo, c.recount_threshold_pct AS tolerancia_pct, c.warehouse_id::text AS warehouse_id,
                w.kepler_code, COALESCE(c.started_at, c.created_at) AS abierto_en,
                ${conCorte ? 'c.cut_at' : 'NULL::timestamptz'} AS cut_at,
                i.id::text AS id, COALESCE(p.sku, i.product_sku) AS sku, p.nombre, i.unit_label AS unidad,
                i.expected_qty::float8 AS foto, COALESCE(i.final_qty, i.count_3, i.count_2, i.count_1)::float8 AS contado,
                i.status AS estado, NULLIF(btrim(i.reason_code), '') AS causa_code,
                ${conCausas ? 'vc.label' : 'NULL::text'} AS causa_tabla, i.notes AS notas,
                i.final_qty::float8 AS final_qty, ${RESUELTO_POR_PERSONA} AS fijado,
                COALESCE(ur.nombre, ur.username) AS fijado_por,
                ${sinEquivalenciaPendiente(SIN_EQUIVALENCIA)} AS no_comparable
           FROM commercial.inventory_count_items i
           JOIN commercial.inventory_counts c ON c.id = i.count_id AND c.tenant_id = i.tenant_id
           LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id AND w.tenant_id = c.tenant_id
           LEFT JOIN catalog.products p ON p.id = i.product_id
           LEFT JOIN identity.users ur ON ur.id = i.resolved_by
           ${conCausas ? 'LEFT JOIN commercial.inventory_variance_causes vc ON vc.tenant_id = i.tenant_id AND vc.code = i.reason_code' : ''}
          WHERE i.count_id = ? AND i.id = ?`,
        [countId, itemId],
      )) as { rows: FilaItem[] };
      const it = rows[0];
      if (!it) return vacio('el renglón no existe en este folio (o no es de este tenant)');

      const cuadre = esCuadreACero({ type: it.tipo, ritmo: it.ritmo });
      const foto = Number(it.foto);
      const contado = num(it.contado);
      const diferencia = it.no_comparable ? null : contado == null ? (cuadre ? -foto : null) : contado - foto;
      const causa = it.causa_code ? (conCausas ? it.causa_tabla ?? it.causa_code : ROTULO_DE_CAUSA.get(it.causa_code) ?? it.causa_code) : null;
      const corteEn = iso(it.cut_at) ?? iso(it.abierto_en);
      const corteOrigen: RastroDelRenglon['corte_origen'] = it.cut_at ? 'corte' : it.abierto_en ? 'apertura' : 'sin_dato';

      // ── Las capturas vivas de cada vuelta ─────────────────────────────────────────────────
      // ⭐ [ICR.Z1.14] TODAS las capturas del renglón, cada una con su clase (add suma, replace/NULL
      // reemplaza, undo deshace) y si sigue VIVA con el MISMO pliegue que `SIN_EQUIVALENCIA` y
      // `capturasVivas()`: no deshecha (por la misma persona) y sin un reemplazo posterior no deshecho
      // de su identidad (vuelta, rack, persona). Las no vivas se muestran: son el rastro.
      const vueltas = await pieza<CapturaDelRastro[]>(t, async (sp) => {
        const { rows: rs } = (await sp.raw(
          `SELECT NULLIF(regexp_replace(coalesce(l.slot, ''), '[^0-9]', '', 'g'), '')::int AS vuelta,
                  l.quantity_native::float8 AS cantidad, l.unit AS unidad, l.unit_factor::float8 AS factor,
                  COALESCE(u.nombre, u.username) AS persona, COALESCE(r.code, b.code) AS ubicacion, l.applied_at AS en,
                  nb.code AS nivel,
                  l.capture_kind AS clase,
                  (l.capture_kind IS DISTINCT FROM 'undo'
                   AND NOT EXISTS (
                     SELECT 1 FROM commercial.inventory_count_scan_log x
                      WHERE x.tenant_id = l.tenant_id AND x.count_id = l.count_id AND x.capture_kind = 'undo'
                        AND x.undoes_scan_uuid = l.scan_uuid AND x.applied_by IS NOT DISTINCT FROM l.applied_by)
                   AND NOT EXISTS (
                     SELECT 1 FROM commercial.inventory_count_scan_log y
                      WHERE y.tenant_id = l.tenant_id AND y.count_id = l.count_id AND y.item_id = l.item_id
                        AND y.slot = l.slot AND y.aisle_id IS NOT DISTINCT FROM l.aisle_id
                        AND y.applied_by IS NOT DISTINCT FROM l.applied_by AND y.quantity_native IS NOT NULL
                        AND y.capture_kind IS DISTINCT FROM 'add' AND y.capture_kind IS DISTINCT FROM 'undo'
                        AND (y.applied_at, y.scan_uuid) > (l.applied_at, l.scan_uuid)
                        AND NOT EXISTS (
                          SELECT 1 FROM commercial.inventory_count_scan_log z
                           WHERE z.tenant_id = y.tenant_id AND z.count_id = y.count_id AND z.capture_kind = 'undo'
                             AND z.undoes_scan_uuid = y.scan_uuid AND z.applied_by IS NOT DISTINCT FROM y.applied_by))) AS viva
             FROM commercial.inventory_count_scan_log l
             LEFT JOIN identity.users u ON u.id = l.applied_by
             LEFT JOIN commercial.v_warehouse_racks r ON r.id = l.aisle_id
             LEFT JOIN commercial.warehouse_bins b ON b.id = l.aisle_id
             -- [ICR.Z1.3] El nivel de la captura; to_jsonb: funciona con y sin la columna de H.
             LEFT JOIN commercial.warehouse_bins nb ON nb.id = (to_jsonb(l)->>'bin_id')::uuid
            WHERE l.count_id = ? AND l.item_id = ?
              AND (l.quantity_native IS NOT NULL OR l.capture_kind = 'undo')
            ORDER BY l.slot, l.applied_at, l.scan_uuid`,
          [countId, itemId],
        )) as { rows: { vuelta: number | null; cantidad: number | null; unidad: string | null; factor: number | null; persona: string | null; ubicacion: string | null; en: Date | string; clase: string | null; viva: boolean; nivel: string | null }[] };
        return rs.map((r) => ({
          vuelta: Number(r.vuelta ?? 0),
          cantidad: num(r.cantidad),
          unidad: r.unidad,
          factor: num(r.factor),
          persona: r.persona,
          ubicacion: r.ubicacion,
          nivel: r.nivel ?? null,
          en: iso(r.en) ?? '',
          clase: r.clase === 'add' || r.clase === 'undo' ? r.clase : 'replace',
          viva: r.viva === true,
        }));
      });

      // ── Recuentos (tabla nueva: si no existe, NO MEDIDO) ───────────────────────────────────
      const recuentos = await pieza<RecuentoDelRastro[]>(t, async (sp) => {
        if (!(await existe(sp, 'commercial.inventory_count_recounts')))
          throw new Error('la tabla commercial.inventory_count_recounts todavía no existe en esta base');
        const { rows: rs } = (await sp.raw(
          `SELECT x.list AS lista, x.result AS resultado, COALESCE(u.nombre, u.username) AS persona,
                  COALESCE(r.code, b.code) AS ubicacion, x.recounted_at AS en, x.note AS nota
             FROM commercial.inventory_count_recounts x
             LEFT JOIN identity.users u ON u.id = x.recounted_by
             LEFT JOIN commercial.v_warehouse_racks r ON r.id = x.bin_id
             LEFT JOIN commercial.warehouse_bins b ON b.id = x.bin_id
            WHERE x.count_id = ? AND x.item_id = ?
            ORDER BY x.recounted_at`,
          [countId, itemId],
        )) as { rows: { lista: string; resultado: string; persona: string | null; ubicacion: string | null; en: Date | string; nota: string | null }[] };
        // `[ICR.13+13.E14]` La nota de una tarea del 13+13 puede guardar la excepción a la regla 5: se dice en palabras.
        return rs.map((r) => ({ ...r, nota: notaLegible(r.nota), ubicacion: r.ubicacion ?? 'toda la tienda', en: iso(r.en) ?? '' }));
      });

      const fijado: FijadoAMano | null = it.fijado
        ? { cantidad: Number(it.final_qty), persona: it.fijado_por, causa, notas: it.notas }
        : null;

      // ── Documentos de Kepler alrededor del corte, y tránsito hacia esta sucursal ─────────────
      const documentos = await pieza<DocumentoDelRastro[]>(t, async (sp) => {
        if (!(await existe(sp, 'analytics.v_inventory_cut_documents')))
          throw new Error('la vista analytics.v_inventory_cut_documents todavía no existe en esta base');
        if (!corteEn) throw new Error('el folio no tiene hora de corte ni de apertura');
        if (!it.sku) throw new Error('el renglón no tiene SKU con qué buscarlo en Kepler');
        if (!it.kepler_code) throw new Error('el almacén no tiene clave de sucursal de Kepler');
        // Los renglones de cada documento, por la llave primaria de kdm2. `k.c6 = d.folio` sin btrim:
        // medido en prod (2026-12-02), 0 de 59,958 folios de kdm1 (04 y 08, desde oct) traen espacios,
        // y con btrim la búsqueda tardaba 28 s contra 96 ms.
        const lineas = `JOIN LATERAL (
                 SELECT DISTINCT ON (k.c7) k.c9::numeric AS qty, btrim(k.c11) AS uni
                   FROM kepler_ods.kdm2 k
                  WHERE k.sucursal = d.kepler_code AND k.c1 = d.kepler_code AND k.c2 = d.doc_genre AND k.c3 = d.doc_nature
                    AND k.c4 = d.doc_group AND k.c5 = d.serie AND k.c6 = d.folio AND btrim(k.c8) = :sku
                  ORDER BY k.c7) l ON true`;
        const cabeza = `WITH corte AS (SELECT (CAST(:corte AS timestamptz) AT TIME ZONE 'America/Mexico_City') AS t_local)`;
        const cola = `SELECT d.doc_label, d.doc_class, d.direction AS direccion, to_char(d.document_date, 'YYYY-MM-DD') AS fecha,
                    to_char(d.captured_at, 'YYYY-MM-DD HH24:MI') AS capturado_en,
                    d.lado, sum(l.qty)::float8 AS cantidad, min(l.uni) AS unidad
               FROM docs d ${lineas}
              GROUP BY 1, 2, 3, 4, 5, 6`;
        type Fila = { doc_label: string; doc_class: string | null; direccion: string; fecha: Date | string; capturado_en: Date | string | null; lado: DocumentoDelRastro['lado']; cantidad: number; unidad: string | null };
        const b = { corte: corteEn, wh: it.warehouse_id, suc: it.kepler_code, sku: it.sku };
        return conTimeout(sp, async () => {
          // 1) Los de ESTA sucursal alrededor del corte (por clave de sucursal: usa el índice de kdm1).
          const { rows: aqui } = (await sp.raw(
            `${cabeza},
             docs AS (
               SELECT v.*, CASE WHEN v.captured_at IS NULL THEN 'sin_hora'
                                WHEN v.captured_at <= (SELECT t_local FROM corte) THEN 'antes' ELSE 'despues' END AS lado
                 FROM analytics.v_inventory_cut_documents v
                WHERE v.kepler_code = :suc AND v.warehouse_id = :wh
                  AND v.document_date BETWEEN (SELECT t_local FROM corte)::date - ${DIAS_ANTES_DEL_CORTE}
                                          AND (SELECT t_local FROM corte)::date + ${DIAS_DESPUES_DEL_CORTE})
             ${cola}`,
            b,
          )) as { rows: Fila[] };
          // 2) Tránsito: traspasos HACIA esta sucursal enviados antes del corte y sin recibir al corte.
          // ⭐ El filtro va ANTES de la vista: primero los embarques U-D-41 de otras sucursales en la
          // ventana que traen ESTE producto (kdm1 por fecha → kdm2 por su llave), y sólo esos pasan por
          // la vista, que sigue decidiendo clase, destino y recepción (no se copia su lógica).
          // Medido en prod (sólo lectura, 2026-12-02, corte de INV-2026-00017, SKU 83803/60003/27031):
          // ~0.9–1.0 s filtrando la vista entera → 129–182 ms así, con resultado idéntico.
          const { rows: transito } = (await sp.raw(
            `${cabeza},
             lt AS (
               SELECT DISTINCT ON (k.sucursal, k.c5, k.c6, k.c7) k.sucursal, k.c5, k.c6, k.c9::numeric AS qty, btrim(k.c11) AS uni
                 FROM kepler_ods.kdm1 m
                 JOIN kepler_ods.kdm2 k ON k.sucursal = m.sucursal AND k.c1 = m.c1 AND k.c2 = m.c2 AND k.c3 = m.c3
                                       AND k.c4 = m.c4 AND k.c5 = m.c5 AND k.c6 = m.c6
                WHERE m.c2 = 'U' AND m.c3 = 'D' AND m.c4 = 41 AND m.c1 = m.sucursal AND m.sucursal <> :suc
                  AND m.c9 >= (SELECT t_local FROM corte)::date - ${DIAS_DE_TRANSITO} AND m.c9 < (SELECT t_local FROM corte)::date + 1
                  AND btrim(k.c8) = :sku
                ORDER BY k.sucursal, k.c5, k.c6, k.c7),
             d AS (
               SELECT v.*, 'transito'::text AS lado
                 FROM analytics.v_inventory_cut_documents v
                WHERE (v.kepler_code, v.serie, v.folio) IN (SELECT DISTINCT lt.sucursal, lt.c5::int, lt.c6 FROM lt)
                  AND v.doc_genre = 'U' AND v.doc_nature = 'D' AND v.doc_group = 41
                  AND v.doc_class = 'traspaso_salida' AND v.counterpart_kepler_code = :suc
                  AND v.document_date BETWEEN (SELECT t_local FROM corte)::date - ${DIAS_DE_TRANSITO} AND (SELECT t_local FROM corte)::date
                  AND (v.captured_at IS NULL OR v.captured_at <= (SELECT t_local FROM corte))
                  AND (v.first_receipt_captured_at IS NULL OR v.first_receipt_captured_at > (SELECT t_local FROM corte)))
             SELECT d.doc_label, d.doc_class, d.direction AS direccion, to_char(d.document_date, 'YYYY-MM-DD') AS fecha,
                    to_char(d.captured_at, 'YYYY-MM-DD HH24:MI') AS capturado_en, d.lado, sum(lt.qty)::float8 AS cantidad, min(lt.uni) AS unidad
               FROM d JOIN lt ON lt.sucursal = d.kepler_code AND lt.c5 = d.serie AND lt.c6 = d.folio
              GROUP BY 1, 2, 3, 4, 5, 6`,
            b,
          )) as { rows: Fila[] };
          return [...aqui, ...transito]
            .map((r) => ({
              doc_label: r.doc_label,
              doc_class: r.doc_class,
              direccion: r.direccion,
              fecha: String(r.fecha),
              capturado_en: r.capturado_en == null ? null : String(r.capturado_en),
              cantidad: Number(r.cantidad),
              unidad: r.unidad,
              lado: r.lado,
            }))
            .sort((x, y) => String(x.capturado_en ?? x.fecha).localeCompare(String(y.capturado_en ?? y.fecha)));
        });
      });

      // ── Venta desde el último conteo: la regla de [A3] (kdil.c7 contra el último acta N-A-45) ─
      const venta = await pieza<VentaDesdeElUltimoConteo>(t, async (sp) => {
        if (!it.kepler_code) throw new Error('el almacén no tiene clave de sucursal de Kepler');
        if (!it.sku) throw new Error('el renglón no tiene SKU');
        return conTimeout(sp, async () => {
          const { rows: rs } = (await sp.raw(
            `WITH ult AS (
               SELECT max(m.c9::date) AS fecha FROM kepler_ods.kdm1 m
                WHERE m.sucursal = :suc AND m.c1 = m.sucursal AND m.c2 = 'N' AND m.c3 = 'A' AND m.c4 = 45 AND m.c43 = 'N'
                  AND m.c9::date <= (CAST(:corte AS timestamptz) AT TIME ZONE 'America/Mexico_City')::date)
             SELECT ult.fecha AS ultimo_acta, max(l.c7::date) AS ultima_venta, count(l.c3)::int AS en_libro
               FROM ult LEFT JOIN kepler_ods.kdil l ON l.sucursal = :suc AND l.c1 = l.sucursal AND btrim(l.c3) = :sku
              GROUP BY ult.fecha`,
            { suc: it.kepler_code, sku: it.sku, corte: corteEn ?? reloj().toISOString() },
          )) as { rows: { ultimo_acta: Date | string | null; ultima_venta: Date | string | null; en_libro: number }[] };
          const r = rs[0];
          const acta = iso(r?.ultimo_acta)?.slice(0, 10) ?? null;
          const ultima = iso(r?.ultima_venta)?.slice(0, 10) ?? null;
          const vendio = !acta || !r || r.en_libro === 0 ? null : ultima != null && ultima >= acta;
          return { vendio, ultima_venta: ultima, ultimo_acta: acta };
        });
      });

      return {
        lectura: { ok: true, leido_en: reloj().toISOString() },
        item: {
          id: it.id,
          sku: it.sku,
          nombre: it.nombre,
          unidad: it.unidad,
          libro_al_corte: foto,
          contado,
          diferencia,
          causa_code: it.causa_code,
          causa,
          estado: it.estado,
        },
        corte_en: corteEn,
        corte_origen: corteOrigen,
        vueltas: aIndicador(vueltas, 'Todas las capturas del renglón, cada una con su clase (suma, reemplaza, deshace) y si sigue viva (la regla de [ICR.Z1.14], la misma del servicio). Cantidad en la unidad nativa.'),
        recuentos: aIndicador(recuentos, 'Recuentos dirigidos de este renglón (pasan a cero, faltó en una ubicación, sobrante), por OTRA persona.'),
        fijado_a_mano: { medido: true, valor: fijado, universo: 'Cantidad final fijada por una persona, con su causa y notas.' },
        documentos_kepler: aIndicador(
          documentos,
          `Documentos de Kepler de este producto en esta sucursal del día ${DIAS_ANTES_DEL_CORTE} antes al ${DIAS_DESPUES_DEL_CORTE} después del corte (antes/después por hora de captura), ` +
            `y traspasos hacia esta sucursal de los últimos ${DIAS_DE_TRANSITO} días sin recibir al corte. Cantidad en la unidad del renglón de Kepler.`,
        ),
        venta_desde_ultimo_conteo: aIndicador(venta, 'Última venta del libro de Kepler (kdil.c7) contra el último acta de inventario N-A-45 antes del corte.'),
        que_se_hace:
          diferencia == null || diferencia === 0
            ? null
            : queSeHace({ foto, contado, causa_code: it.causa_code, unidad: it.unidad }, diferencia, Number(it.tolerancia_pct ?? 0)),
      };
    });
  } catch (e) {
    return vacio(mensajeDeError(e));
  }
}
