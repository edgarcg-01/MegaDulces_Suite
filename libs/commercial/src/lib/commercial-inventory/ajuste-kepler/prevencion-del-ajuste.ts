/**
 * `[ICR.8E.34]` **Qué contó Prevención y qué se movió en Kepler entre el corte y su conteo.** Sólo lectura; la cuenta la hace
 * `salida-y-entrada.ts`.
 *
 * Lo movido sale del kárdex del ODS (`kepler_ods.kdij`): `c11` es la cantidad en la unidad base y `c5` el signo (`A` entra,
 * `D` sale), con la hora del documento (`kdm1.c68` + `c69`). Testigo, medido en INV-2026-00027 el 2026-12-28: la foto más esos
 * movimientos da la existencia de hoy en sus 3,287 productos, sin una excepción.
 *
 * ⛔ Los documentos de inventario físico (`N-A-30`, `N-D-30`) NO se cuentan: son los nuestros. Y su hora no dice cuándo se
 * capturaron: los de ese folio quedaron en Kepler con la hora del corte.
 */
import type { Knex } from 'knex';
import { LISTAS_SEGUIMIENTO } from '../seguimiento/seguimiento';
import { unidadBaseDeLaFicha } from './unidad-de-la-ficha';
import type { ProductoDePrevencion } from './salida-y-entrada';
import { leerLugaresSinVisitar, type LoDelPrimerConteo } from './lugares-sin-visitar';

/** Una tienda vende todos los días: sin movimientos en este rato antes del último conteo, el ODS está detenido. */
export const ODS_DETENIDO_H = 12;

export interface PrevencionDelAjuste {
  productos: Map<string, ProductoDePrevencion>;
  /** Por qué no se pudo medir lo movido; `null` si se midió. */
  sin_medir: string | null;
  /** No se leyó ni una ficha de Kepler de la sucursal: no se sabe si a algún producto le falta la suya. */
  fichas_sin_leer: boolean;
}

/**
 * `[ICR.SEG.29]` **Cuándo salió a Kepler la rectificación de Prevención**, o `null`. Una lista ya rectificada se puede volver a
 * abrir (negativos que se mandan a contar después): lo que nazca desde entonces no es de esos documentos, que ya están en
 * Kepler. Sin este corte, su cálculo cambiaría y el ajuste pediría un contraajuste que no toca.
 */
export async function cuandoSalioLaRectificacion(trx: Knex.Transaction, countId: string): Promise<string | null> {
  const l = (await trx('commercial.inventory_adjustment_batches').where({ count_id: countId, seccion: 'prevencion' })
    .whereNull('contraajuste_de').whereNotIn('estado', ['generado', 'contraajustado'])
    .first(trx.raw('max(exportado_at)::text AS salio'))) as unknown as { salio: string | null } | undefined;
  return l?.salio ?? null;
}

/** ¿Ese recuento va en la rectificación del inventario? Si ya salió, lo que nació después se rectifica producto por producto. */
export async function anteLaRectificacion(trx: Knex.Transaction, countId: string, recountId: string): Promise<'no_ha_salido' | 'salio_con_ella' | 'es_posterior'> {
  const salio = await cuandoSalioLaRectificacion(trx, countId);
  if (!salio) return 'no_ha_salido';
  const posterior = await trx('commercial.inventory_count_recounts').where({ id: recountId, count_id: countId }).whereRaw('created_at > ?::timestamptz', [salio]).first('id');
  return posterior ? 'es_posterior' : 'salio_con_ella';
}

export async function leerPrevencionDelAjuste(
  trx: Knex.Transaction, f: { id: string; kepler_code: string | null; fecha_corte: string }, salio: string | null = null,
): Promise<PrevencionDelAjuste> {
  const { rows } = (await trx.raw(
    `SELECT btrim(COALESCE(p.sku, i.product_sku)) AS sku, r.id::text AS recount_id, r.quantity::float8 AS recuento, r.book_qty::float8 AS kepler,
            i.close_counted_qty::float8 AS contado_al_cierre, i.close_class IS DISTINCT FROM 'P' AS lo_fijo_el_cierre,
            to_char(r.recounted_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS contado_en
       FROM commercial.inventory_count_items i
       LEFT JOIN catalog.products p ON p.id = i.product_id
       LEFT JOIN LATERAL (
         SELECT x.* FROM commercial.inventory_count_recounts x
          WHERE x.count_id = i.count_id AND x.item_id = i.id AND x.list = ANY(?::text[]) AND x.status = 'hecha' AND x.quantity IS NOT NULL
            AND x.created_at <= COALESCE(?::timestamptz, 'infinity')
          ORDER BY x.recounted_at DESC LIMIT 1) r ON true
      WHERE i.count_id = ?
        -- La lista de Prevención puede traer un producto que el cierre ya había decidido: lo que cuenten también llega a Kepler.
        AND (i.close_class = 'P' OR EXISTS (
          SELECT 1 FROM commercial.inventory_count_recounts t
           WHERE t.count_id = i.count_id AND t.item_id = i.id AND t.list = ANY(?::text[]) AND t.status <> 'cancelada'
             AND t.created_at <= COALESCE(?::timestamptz, 'infinity')))`,
    [[...LISTAS_SEGUIMIENTO], salio, f.id, [...LISTAS_SEGUIMIENTO], salio],
  )) as { rows: { sku: string; recount_id: string | null; recuento: number | null; kepler: number | null; contado_al_cierre: number | null; lo_fijo_el_cierre: boolean; contado_en: string | null }[] };
  // Si no se leyó ninguna ficha de la sucursal, de ningún producto se dice que le falte la suya.
  const fichas = await unidadBaseDeLaFicha(trx, rows.map((x) => x.sku), f.kepler_code);
  const contados = rows.filter((x) => x.recount_id != null);
  const { movido, sin_medir } = contados.length ? await leerMovido(trx, f, contados.map((x) => ({ sku: x.sku, hasta: x.contado_en as string }))) : { movido: new Map<string, number>(), sin_medir: null };
  const lugares = await leerLugaresSinVisitar(trx, f.id, contados.map((x) => x.recount_id as string));
  const productos = new Map<string, ProductoDePrevencion>();
  for (const x of rows) {
    const contado = x.recount_id != null;
    productos.set(x.sku, {
      sku: x.sku, recount_id: x.recount_id, contado, recuento: x.recuento, kepler_al_recontar: x.kepler,
      sin_visitar: contado ? sinVisitarDe(lugares.get(x.recount_id as string), x.contado_al_cierre) : 0,
      contado_al_cierre: x.contado_al_cierre, lo_fijo_el_cierre: x.lo_fijo_el_cierre, sin_ficha: fichas.size > 0 && !fichas.has(x.sku),
      movido: !contado || sin_medir ? null : movido.get(x.sku) ?? 0,
    });
  }
  return { productos, sin_medir, fichas_sin_leer: rows.length > 0 && !fichas.size };
}

/** Lo que no se visitó sólo se da por bueno si lo contado por lugar suma lo del cierre (ley 4); si no, `null`. */
function sinVisitarDe(l: LoDelPrimerConteo | undefined, alCierre: number | null): number | null {
  if (!l || l.sin_visitar <= 0) return 0;
  return Math.abs(l.en_todos - (alCierre ?? 0)) < 0.01 ? l.sin_visitar : null;
}

/** Lo que entró menos lo que salió de cada producto, del corte a la hora en que se contó. */
async function leerMovido(
  trx: Knex.Transaction, f: { kepler_code: string | null; fecha_corte: string }, contados: readonly { sku: string; hasta: string }[],
): Promise<{ movido: Map<string, number>; sin_medir: string | null }> {
  const nada = (sin_medir: string) => ({ movido: new Map<string, number>(), sin_medir });
  const { rows: hay } = (await trx.raw(
    `SELECT to_regclass('kepler_ods.kdij') IS NOT NULL AND to_regclass('kepler_ods.kdm1') IS NOT NULL AS ok`)) as { rows: { ok: boolean }[] };
  const suc = f.kepler_code?.trim();
  if (!hay[0]?.ok || !suc) return nada('no hay kárdex de Kepler de esta sucursal');
  // El documento guarda su hora al minuto: el corte también se compara al minuto.
  const { rows } = (await trx.raw(
    `WITH corte AS (SELECT date_trunc('minute', :corte::timestamptz AT TIME ZONE 'America/Mexico_City') AS t),
     m AS (
       SELECT btrim(j.c3) AS sku, (CASE btrim(j.c5) WHEN 'A' THEN 1 ELSE -1 END) * j.c11 AS q,
              COALESCE(CASE WHEN k.c68 IS NOT NULL AND btrim(k.c69) ~ '^[0-9]{1,2}:[0-5][0-9]'
                            THEN k.c68::date + substring(btrim(k.c69) FROM '^[0-9]+:[0-9]+')::time END, j.c10) AS en,
              btrim(j.c4) = 'N' AND btrim(j.c6::text) = '30' AS inventario
         FROM kepler_ods.kdij j
         LEFT JOIN kepler_ods.kdm1 k ON k.sucursal = j.sucursal AND k.c1 = j.sucursal AND k.c2 = j.c4 AND k.c3 = j.c5
              AND btrim(k.c4::text) = btrim(j.c6::text) AND btrim(k.c5::text) = btrim(j.c7::text) AND k.c6 = j.c8
        WHERE j.sucursal = :suc AND btrim(j.c1) = :suc AND j.c10 >= (SELECT t::date FROM corte)),
     c AS (SELECT * FROM jsonb_to_recordset(:contados::jsonb) AS x(sku text, hasta timestamp))
     SELECT c.sku, COALESCE(sum(m.q), 0)::float8 AS movido,
            (SELECT max(en) FROM m WHERE NOT inventario) >= (SELECT max(hasta) FROM c) - make_interval(hours => :horas) AS al_dia
       FROM c LEFT JOIN m ON m.sku = c.sku AND NOT m.inventario AND m.en >= (SELECT t FROM corte) AND m.en <= c.hasta
      GROUP BY c.sku`,
    { corte: f.fecha_corte, suc, contados: JSON.stringify(contados), horas: ODS_DETENIDO_H },
  )) as { rows: { sku: string; movido: number; al_dia: boolean | null }[] };
  if (!rows[0]?.al_dia) return nada(`no han llegado movimientos de Kepler de las últimas ${ODS_DETENIDO_H} horas antes del último conteo`);
  return { movido: new Map(rows.map((r) => [r.sku, Math.round(Number(r.movido) * 1e4) / 1e4])), sin_medir: null };
}
