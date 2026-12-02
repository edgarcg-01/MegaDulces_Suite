/**
 * ⭐ `[ICR.Z0.4]` — **El acta de corte, como primitivo** (ADR-056: lo que se usa en dos lugares
 * vive en `libs/`, no copiado).
 *
 * La consulta nació en `database/scripts/icr/acta-de-corte.js` (la corrió el PM contra prod para
 * Yurécuaro el 2026-12-01). Ahora vive AQUÍ y la usan los dos: el endpoint
 * `GET commercial/inventory/counts/:id/cut-act` (`InventoryCutActService`) y el script, que la
 * importa con `ts-node` en vez de tener su copia. Si cambia una regla del acta, cambia en un lugar.
 *
 * Para la hora de corte dada, y por tipo de documento que mueve inventario, dice:
 *   · el ÚLTIMO documento capturado ANTES del corte y el PRIMERO capturado DESPUÉS (por caja/serie);
 *   · el TRÁNSITO al corte, entrante y saliente (no cuenta en ninguna tienda hasta que se recibe);
 *   · los documentos con FECHA anterior al día del corte que se CAPTURARON después (etapa 6: no
 *     mueven la existencia contada, sólo explican una diferencia);
 *   · qué tan fresco está el ODS de la sucursal.
 *
 * Fuente única: `analytics.v_inventory_cut_documents` (derive-no-copy sobre `kepler_ods.kdm1`, mig
 * `20261201213233`). La vista es `security_invoker`: quien llama pasa la conexión con el tenant
 * puesto (`tk.run`, o `app.tenant_id` en el script).
 *
 * Límites, declarados (regla 11):
 *  · La captura tiene precisión de MINUTO (`kdm1.c69` es HH:MM). Un documento capturado en el mismo
 *    minuto del corte cuenta como «después» (`captured_at >= corte`) y el acta lo marca en
 *    `en_el_minuto_del_corte`: se decide con el folio en la mano.
 *  · Sólo el almacén PRINCIPAL (`kdm1.c1 = sucursal`), el mismo universo que la foto del folio
 *    (`v_inventory_count_book`). Lo que la tienda carga a ruta sí está (`carga_ruta`).
 *  · Ventana de 90 días hacia atrás. Un tipo sin documento en esa ventana no aparece (no es cero).
 *  · El ODS llega con retraso respecto a Kepler: generada con la tienda todavía cerrada, «primero
 *    después» sale vacío porque aún no existe. La sección de frescura lo dice.
 *  · El tránsito dice que existe un embarque sin recepción viva; no afirma que la mercancía llegó
 *    ni cuántas piezas trae (la vista no lee `kdm2`).
 *
 * Fechas y horas se devuelven como TEXTO desde SQL (`to_char`): `captured_at` es hora LOCAL sin
 * zona, y `node-pg` la convertiría con la zona de la máquina.
 */
import type { Knex } from 'knex';
import type {
  ActaDeCorte,
  AntesDespuesActa,
  FrescuraActa,
  SeccionActa,
  TardioActa,
  TransitoActa,
} from '@megadulces/contracts';

/** Ventana hacia atrás, en días. Filtrar SIEMPRE por sucursal y cota de fecha: sin cota la vista recorre toda la historia. */
export const VENTANA_ACTA_DIAS = 90;

/** `YYYY-MM-DD HH:MM` (hora local de la sucursal, la misma en que Kepler guarda la captura). */
export const FORMATO_CORTE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

const VENTANA = `d.document_date >= CAST(:corte AS timestamp)::date - ${VENTANA_ACTA_DIAS}`;
const HM = (c: string) => `to_char(${c}, 'YYYY-MM-DD HH24:MI')`;
const D = (c: string) => `to_char(${c}, 'YYYY-MM-DD')`;

export const SQL_ACTA_ANTES_DESPUES = `
  WITH antes AS (
    SELECT DISTINCT ON (doc_class, doc_type, serie) doc_class, doc_type, serie, doc_label, folio, document_date, captured_at
      FROM analytics.v_inventory_cut_documents d
     WHERE d.kepler_code = :suc AND ${VENTANA} AND d.captured_at < CAST(:corte AS timestamp)
     ORDER BY doc_class, doc_type, serie, captured_at DESC, folio DESC),
  despues AS (
    SELECT DISTINCT ON (doc_class, doc_type, serie) doc_class, doc_type, serie, doc_label, folio, document_date, captured_at
      FROM analytics.v_inventory_cut_documents d
     WHERE d.kepler_code = :suc AND ${VENTANA} AND d.captured_at >= CAST(:corte AS timestamp)
     ORDER BY doc_class, doc_type, serie, captured_at ASC, folio ASC),
  mismo_minuto AS (
    SELECT doc_class, doc_type, serie, count(*)::int AS n
      FROM analytics.v_inventory_cut_documents d
     WHERE d.kepler_code = :suc AND ${VENTANA}
       AND d.captured_at = date_trunc('minute', CAST(:corte AS timestamp))
     GROUP BY 1, 2, 3)
  SELECT coalesce(a.doc_class, p.doc_class) AS doc_class, coalesce(a.doc_type, p.doc_type) AS doc_type,
         coalesce(a.serie, p.serie) AS serie,
         a.doc_label AS antes_doc, ${D('a.document_date')} AS antes_fecha, ${HM('a.captured_at')} AS antes_captura,
         p.doc_label AS despues_doc, ${D('p.document_date')} AS despues_fecha, ${HM('p.captured_at')} AS despues_captura,
         coalesce(mm.n, 0) AS en_el_minuto_del_corte
    FROM antes a
    FULL JOIN despues p ON p.doc_class = a.doc_class AND p.doc_type = a.doc_type AND p.serie = a.serie
    LEFT JOIN mismo_minuto mm ON mm.doc_class = coalesce(a.doc_class, p.doc_class)
                             AND mm.doc_type = coalesce(a.doc_type, p.doc_type) AND mm.serie = coalesce(a.serie, p.serie)
   ORDER BY 2, 3`;

// Los ejes crudos (doc_genre/nature/group) dejan al planeador usar el índice: 54 ms contra 1,855 ms
// sin ellos (medido en la migración 20261201213233).
export const SQL_ACTA_TRANSITO = `
  SELECT CASE WHEN d.counterpart_kepler_code = :suc THEN 'entrante' ELSE 'saliente' END AS sentido,
         d.kepler_code AS origen, d.counterpart_kepler_code AS destino, d.doc_label AS embarque,
         ${D('d.document_date')} AS fecha_doc, ${HM('d.captured_at')} AS capturado,
         d.receipt_count AS recepciones_vivas, d.first_receipt_folio AS recepcion_folio,
         ${HM('d.first_receipt_captured_at')} AS recepcion_capturada
    FROM analytics.v_inventory_cut_documents d
   WHERE d.doc_genre = 'U' AND d.doc_nature = 'D' AND d.doc_group = 41
     AND d.doc_class = 'traspaso_salida' AND (d.counterpart_kepler_code = :suc OR d.kepler_code = :suc)
     AND ${VENTANA} AND d.captured_at < CAST(:corte AS timestamp)
     AND (d.first_receipt_captured_at IS NULL OR d.first_receipt_captured_at >= CAST(:corte AS timestamp))
   ORDER BY 1, d.captured_at`;

export const SQL_ACTA_TARDIOS = `
  SELECT d.doc_class, d.doc_label, ${D('d.document_date')} AS fecha_doc, ${HM('d.captured_at')} AS capturado, d.direction
    FROM analytics.v_inventory_cut_documents d
   WHERE d.kepler_code = :suc AND ${VENTANA}
     AND d.captured_at >= CAST(:corte AS timestamp) AND d.document_date < CAST(:corte AS timestamp)::date
   ORDER BY d.captured_at, d.doc_label`;

export const SQL_ACTA_FRESCURA = `
  SELECT ${HM('max(d.captured_at)')} AS ultima_captura_vista,
         ${HM("max(d.captured_at) FILTER (WHERE d.doc_class = 'venta')")} AS ultima_venta_vista,
         count(*) FILTER (WHERE d.captured_at >= CAST(:corte AS timestamp))::int AS documentos_despues_del_corte
    FROM analytics.v_inventory_cut_documents d
   WHERE d.kepler_code = :suc AND d.document_date >= CAST(:corte AS timestamp)::date - 3`;

/** Corre una sección en su propio SAVEPOINT: si falla, el acta dice «NO MEDIDO» y las demás siguen. */
async function seccion<T>(trx: Knex.Transaction, sql: string, p: { suc: string; corte: string }): Promise<SeccionActa<T>> {
  try {
    const filas = await trx.transaction(async (sp) => {
      const r = (await sp.raw(sql, p)) as { rows: T[] };
      return r.rows;
    });
    return { medido: true, filas };
  } catch (e) {
    return { medido: false, error: String((e as Error)?.message ?? e).slice(-250) };
  }
}

/**
 * Lee el acta de corte de una sucursal a una hora. `trx` debe ser una TRANSACCIÓN con el tenant
 * puesto (cada sección abre un savepoint). No escribe nada.
 */
export async function leerActaDeCorte(
  trx: Knex.Transaction,
  args: { kepler_code: string; corte: string },
): Promise<ActaDeCorte> {
  if (!/^[0-9A-Za-z-]{1,16}$/.test(args.kepler_code)) throw new Error(`kepler_code inválido: ${args.kepler_code}`);
  if (!FORMATO_CORTE.test(args.corte)) throw new Error(`corte inválido (se espera YYYY-MM-DD HH:MM): ${args.corte}`);
  const p = { suc: args.kepler_code, corte: args.corte };

  const frescura = await seccion<FrescuraActa>(trx, SQL_ACTA_FRESCURA, p);
  const antesDespues = await seccion<AntesDespuesActa>(trx, SQL_ACTA_ANTES_DESPUES, p);
  const transito = await seccion<TransitoActa>(trx, SQL_ACTA_TRANSITO, p);
  const tardios = await seccion<TardioActa>(trx, SQL_ACTA_TARDIOS, p);

  return {
    kepler_code: args.kepler_code,
    corte: args.corte,
    ventana_dias: VENTANA_ACTA_DIAS,
    frescura,
    antes_despues: normalizarSerie(antesDespues),
    transito,
    tardios,
  };
}

/** `serie` sale de SQL como `int`, pero `node-pg` puede devolver numéricos como texto: se fija número. */
function normalizarSerie(s: SeccionActa<AntesDespuesActa>): SeccionActa<AntesDespuesActa> {
  if (!s.medido) return s;
  return {
    medido: true,
    filas: s.filas.map((f) => ({ ...f, serie: Number(f.serie), en_el_minuto_del_corte: Number(f.en_el_minuto_del_corte) })),
  };
}
