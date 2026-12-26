/**
 * `[PQ.70]` + `[PQ.174]` **¿KEPLER YA TIENE ESTA COMPRA?** El freno contra el duplicado y su salida.
 *
 * ── El freno (`[PQ.70]`, sin cambios de fondo) ───────────────────────────────────────────────
 *
 * Un `X-A-30`/`X-A-35` del mismo proveedor (por clave o por nombre), en la misma sucursal, que trae
 * **alguno de los productos** de la requisición, y que además:
 *  · se capturó desde la aprobación (la gente la hizo a mano porque la Suite no la mandaba), o
 *  · sigue **abierto** (`c42` = saldo pendiente) y es de hasta 7 días antes de crearla.
 * Medido el 2026-11-04 sobre 76 compras: 2 repetían una requisición abierta hecha a mano
 * (RQ-2026-01760 y -01762 → Morelia Abastos 0000013, $9,450).
 *
 * ── Lo que cambia con `[PQ.174]` (2026-12-08) ───────────────────────────────────────────────
 *
 * 1. **El freno tiene salida.** El aviso decía «si es la misma compra, no hay que hacer nada más», y
 *    la requisición se quedaba aprobada, en rojo y sin seguimiento para siempre. Medido ese día por la
 *    API de prod: RQ-2026-04230 frenada por tres OC capturadas a mano el 7-dic. Ahora la persona la
 *    **liga** a la OC (`ligarAOcDeKepler`) y queda ordenada, igual que si la Suite la hubiera escrito.
 * 2. **Lo que ya es de OTRA requisición de la Suite no frena por la rama «abierta».** RQ-2026-04220
 *    se detuvo contra 00/0007573, la OC que la propia Suite mandó el 2-dic con la RQ-2026-04045: no es
 *    una captura a mano de ésta, que es lo que esa rama busca (`[PQ.70]`: RQ-2026-01760 repetía una
 *    requisición abierta HECHA A MANO). «De otra» = ligada a otra (`oc_folio`), convertida por Kepler
 *    de la X-A-30 de otra (`c36/c37/c39`, la llave de `[PQ.25]`), escrita por la Suite para otra
 *    (`kepler_folio`) o firmada `SUITE` con otra RQ de referencia. ⚠️ Una OC capturada a mano y
 *    recibida a medias **sigue frenando**: es justo la compra repetida (revisión del PR, 2026-12-08;
 *    la primera versión soltaba toda `R` y habría escrito ese duplicado). La rama «desde la
 *    aprobación» no cambia. El mismo dueño sale en `ligada_a`: lo de otra requisición no se liga.
 * 3. **Un documento cancelado en Kepler (`c43 = 'C'`) no frena.** El aviso promete «cancela aquélla en
 *    Kepler y reintenta»; sin esto, la rama «desde la aprobación» la seguía viendo.
 *
 * Los documentos salen **uno por uno** (`json_agg`), no como un texto: la ficha los necesita para
 * ofrecer la liga, y el texto de `kepler_error` se arma aquí con el mismo formato de antes (lo lee
 * «Lo pedido» con una expresión regular).
 *
 * Módulo PURO (sin Nest): `database/tests/test-newdb-ya-en-kepler.js` corre ESTE SQL contra una
 * base real.
 */
import type { Knex } from 'knex';
import {
  causaSinSalir, MARCA_RECHAZO_PREVIO, MOTIVO_YA_EN_KEPLER, rechazoPrevio, warehouseName, type RequisicionDocYaEnKeplerDto,
} from '@megadulces/contracts';

type Db = Knex | Knex.Transaction;

/**
 * Subconsulta: los documentos que frenan, como `json`, o NULL si ninguno. Pide `r` (la
 * requisición), `w` (su almacén) y `s` (su proveedor).
 */
export function docsYaEnKeplerSql(): string {
  return `(SELECT json_agg(json_build_object(
                    'tipo', CASE btrim(k.c4::text) WHEN '35' THEN 'oc' ELSE 'requisicion' END,
                    'sucursal', k.sucursal,
                    'folio', btrim(k.c6),
                    'fecha', to_char(k.c9::date, 'YYYY-MM-DD'),
                    'suite', upper(btrim(COALESCE(k.c67, ''))) = 'SUITE',
                    'referencia', NULLIF(btrim(COALESCE(k.c11, '')), ''),
                    'estado', NULLIF(btrim(COALESCE(k.c43::text, '')), ''),
                    'total_ci', round(NULLIF(k.c16, 0)::numeric, 2),
                    'en_comun', (SELECT count(DISTINCT btrim(kl.c8))
                                   FROM kepler_ods.kdm2 kl
                                  WHERE kl.sucursal = k.sucursal AND kl.c1 = k.c1 AND kl.c2 = k.c2 AND kl.c3 = k.c3
                                    AND kl.c4 = k.c4 AND kl.c6 = k.c6
                                    AND btrim(kl.c8) IN (SELECT btrim(p.sku)
                                                           FROM commercial.purchase_requisition_lines rl
                                                           JOIN catalog.products p ON p.tenant_id = rl.tenant_id AND p.id = rl.product_id
                                                          WHERE rl.tenant_id = r.tenant_id AND rl.requisition_id = r.id
                                                            AND COALESCE(rl.final_qty, 0) > 0)),
                    'ligada_a', own.duena
                  ) ORDER BY btrim(k.c6))
             FROM kepler_ods.kdm1 k
             -- De qué OTRA requisición de la Suite ya es este documento (NULL = de ninguna).
             CROSS JOIN LATERAL (SELECT COALESCE(
                    -- la OC ya ligada a otra (a mano, por [PQ.69] o [PQ.174], o la que escribió la Suite)
                    (SELECT o.folio FROM commercial.purchase_requisitions o
                      WHERE btrim(k.c4::text) = '35' AND o.tenant_id = r.tenant_id AND o.id <> r.id
                        AND o.oc_sucursal = k.sucursal AND o.oc_folio = btrim(k.c6) LIMIT 1),
                    -- la OC que Kepler convirtió de la X-A-30 de otra: [PQ.25] se la asocia sola, y si
                    -- otra la tuviera, su UPDATE chocaría con el índice único en cada corrida
                    (SELECT o.folio FROM commercial.purchase_requisitions o
                      WHERE btrim(k.c4::text) = '35' AND k.c36 = 'A' AND btrim(k.c37::text) = '30'
                        AND o.tenant_id = r.tenant_id AND o.id <> r.id AND o.kepler_sucursal = k.sucursal
                        AND o.kepler_folio IS NOT NULL AND k.c39 IN (o.kepler_folio, ltrim(o.kepler_folio, '0')) LIMIT 1),
                    -- la X-A-30 que la Suite escribió para otra
                    (SELECT o.folio FROM commercial.purchase_requisitions o
                      WHERE btrim(k.c4::text) = '30' AND o.tenant_id = r.tenant_id AND o.id <> r.id
                        AND o.kepler_sucursal = k.sucursal AND o.kepler_folio = btrim(k.c6) LIMIT 1),
                    -- la mandó la Suite con otra requisición, aunque aquí no haya quedado anotado
                    CASE WHEN upper(btrim(COALESCE(k.c67, ''))) = 'SUITE' AND btrim(COALESCE(k.c11, '')) LIKE 'RQ-%'
                           AND btrim(k.c11) <> r.folio THEN btrim(k.c11) END) AS duena) own
            WHERE k.sucursal = w.kepler_code AND k.c2 = 'X' AND k.c3 = 'A' AND btrim(k.c4::text) IN ('30', '35')
              AND COALESCE(btrim(k.c43::text), '') <> 'C'
              AND (k.c9::date >= r.approved_at::date
                   OR (COALESCE(k.c42, 0) > 0 AND k.c9::date >= r.created_at::date - 7 AND own.duena IS NULL))
              AND (btrim(k.c10) = s.code OR upper(btrim(k.c32)) = upper(s.name)
                   -- [PQ.203] …o a nombre de la LÍNEA, si se eligió comprarle a otro: es la misma compra. Por
                   -- to_jsonb porque la columna llega con su migración, después que este código. Como arreglo se
                   -- lee una vez por requisición y no una por documento de Kepler.
                   OR btrim(k.c10) = ANY(ARRAY(SELECT btrim(ls.code)
                               FROM commercial.purchase_requisition_lines lx
                               JOIN catalog.suppliers ls ON ls.tenant_id = lx.tenant_id
                                AND ls.id = (to_jsonb(lx) ->> 'line_supplier_id')::uuid
                              WHERE lx.tenant_id = r.tenant_id AND lx.requisition_id = r.id AND COALESCE(lx.final_qty, 0) > 0))
                   OR upper(btrim(k.c32)) = ANY(ARRAY(SELECT upper(btrim(ls.name))
                               FROM commercial.purchase_requisition_lines lx
                               JOIN catalog.suppliers ls ON ls.tenant_id = lx.tenant_id
                                AND ls.id = (to_jsonb(lx) ->> 'line_supplier_id')::uuid
                              WHERE lx.tenant_id = r.tenant_id AND lx.requisition_id = r.id AND COALESCE(lx.final_qty, 0) > 0)))
              AND EXISTS (SELECT 1
                            FROM kepler_ods.kdm2 kl
                            JOIN commercial.purchase_requisition_lines rl
                              ON rl.tenant_id = r.tenant_id AND rl.requisition_id = r.id AND COALESCE(rl.final_qty, 0) > 0
                            JOIN catalog.products p ON p.tenant_id = rl.tenant_id AND p.id = rl.product_id
                           WHERE kl.sucursal = k.sucursal AND kl.c1 = k.c1 AND kl.c2 = k.c2 AND kl.c3 = k.c3
                             AND kl.c4 = k.c4 AND kl.c6 = k.c6 AND btrim(kl.c8) = btrim(p.sku)))`;
}

/** Normaliza lo que devuelve Postgres (el `json` llega como objeto o como texto según el driver). */
export function docsDeFila(v: unknown): RequisicionDocYaEnKeplerDto[] {
  if (v == null) return [];
  const arr = typeof v === 'string' ? (JSON.parse(v) as unknown) : v;
  if (!Array.isArray(arr)) return [];
  return arr.map((d: Record<string, unknown>) => ({
    tipo: d['tipo'] === 'oc' ? 'oc' : 'requisicion',
    sucursal: String(d['sucursal'] ?? '').trim(),
    folio: String(d['folio'] ?? '').trim(),
    fecha: String(d['fecha'] ?? ''),
    suite: d['suite'] === true,
    referencia: d['referencia'] == null ? null : String(d['referencia']),
    estado: d['estado'] == null ? null : String(d['estado']),
    total_ci: d['total_ci'] == null ? null : Number(d['total_ci']),
    en_comun: Number(d['en_comun'] ?? 0) || 0,
    ligada_a: d['ligada_a'] == null ? null : String(d['ligada_a']),
  }));
}

/**
 * Los documentos que frenan UNA requisición. Vacío si no es una compra aprobada que espera su
 * documento (traspaso, otro estado, ya escrita por la Suite o ya ligada a una OC).
 */
export async function docsYaEnKepler(db: Db, tenantId: string, id: string): Promise<RequisicionDocYaEnKeplerDto[]> {
  const fila = (await db.raw(
    `SELECT ${docsYaEnKeplerSql()} AS docs
       FROM commercial.purchase_requisitions r
       JOIN commercial.warehouses w ON w.tenant_id = r.tenant_id AND w.id = r.warehouse_id
       LEFT JOIN catalog.suppliers s ON s.tenant_id = r.tenant_id AND s.id = r.supplier_id
      WHERE r.tenant_id = ? AND r.id = ? AND r.source_type = 'supplier' AND r.estado = 'approved'
        AND r.kepler_folio IS NULL AND r.oc_folio IS NULL`,
    [tenantId, id])).rows?.[0] as { docs: unknown } | undefined;
  return docsDeFila(fila?.docs);
}

/** «OC 0001197 del 07-12 (capturada en Kepler)»: el formato de `[PQ.83]`, el que lee «Lo pedido». */
export function textoDocs(docs: RequisicionDocYaEnKeplerDto[]): string {
  return docs.map((d) => {
    const dm = /^\d{4}-(\d{2})-(\d{2})$/.exec(d.fecha);
    const cuando = dm ? `${dm[2]}-${dm[1]}` : d.fecha;
    const quien = d.suite ? ` (la mandó la Suite${d.referencia ? ` con la ${d.referencia}` : ''})` : ' (capturada en Kepler)';
    return `${d.tipo === 'oc' ? 'OC ' : 'requisición '}${d.folio} del ${cuando}${quien}`;
  }).join(', ');
}

/** Las OC a las que se puede ligar la requisición: las que nadie más tiene ligadas. */
export function ocsLigables(docs: RequisicionDocYaEnKeplerDto[]): RequisicionDocYaEnKeplerDto[] {
  return docs.filter((d) => d.tipo === 'oc' && !d.ligada_a);
}

/**
 * Lo que queda escrito en `kepler_error` cuando el freno detiene el envío. ⚠️ El principio
 * («No se envió: Kepler ya tiene …, del mismo proveedor») lo lee «Lo pedido»: no se cambia.
 */
export function motivoYaEnKepler(docs: RequisicionDocYaEnKeplerDto[]): string {
  return `No se envió: Kepler ya tiene ${textoDocs(docs)}, del mismo proveedor en esta sucursal y con productos de esta requisición. ${salidaDelFreno(docs)} Si ésta la reemplaza, cancela aquélla en Kepler y reintenta desde la ficha.`;
}

/**
 * `[PQ.202]` **El aviso del duplicado no borra el rechazo que ya había.** Medido el 2026-12-23: la
 * RQ-2026-05245 fue rechazada dos veces por la ficha de un producto, y al mandarse después otra compra
 * del mismo proveedor el freno escribió encima. La pantalla sólo decía «duplicada», y mandarla de todos
 * modos habría vuelto a fallar por lo que ya nadie podía leer.
 *
 * El rechazo va AL FINAL: el principio lo leen las pantallas. Repetirlo no lo duplica. Lo pasajero (no
 * contestó, apagada, tope diario, por confirmar) no se conserva: al reintentar puede ya no ser cierto.
 */
export function conRechazoPrevio(motivo: string, anterior: string | null | undefined): string {
  const a = (anterior ?? '').trim();
  const rechazo = a.startsWith(MOTIVO_YA_EN_KEPLER) ? rechazoPrevio(a) : a;
  if (!rechazo || causaSinSalir(rechazo) !== 'error' || rechazo.startsWith(MOTIVO_FALLO_ENVIO)) return motivo;
  return `${motivo}${MARCA_RECHAZO_PREVIO}${rechazo}`;
}

/** Inicio del motivo de un envío que se cayó sin respuesta de Kepler (`motivoSinRespuesta`): es pasajero. */
export const MOTIVO_FALLO_ENVIO = 'Falló el envío al Kepler de';

/**
 * La salida que se ofrece, en el mismo orden que la ficha: ligar a una OC libre; si sólo hay una
 * requisición capturada a mano, esperar a que sea OC; y si todo ya es de otra requisición de la
 * Suite, no hay a qué ligarla — si es la misma compra que ésa, ésta sobra.
 */
export function salidaDelFreno(docs: RequisicionDocYaEnKeplerDto[]): string {
  if (ocsLigables(docs).length) return 'Si es la misma compra, lígala a esa OC desde la ficha.';
  if (docs.some((d) => d.tipo === 'requisicion' && !d.ligada_a)) {
    return 'Si es la misma compra, espera a que en Kepler sea una OC y lígala desde la ficha.';
  }
  const duena = docs.find((d) => d.ligada_a)?.ligada_a;
  return duena ? `Si es la misma compra que la ${duena}, cancela ésta desde la ficha.` : 'Revisa en la ficha qué la frena.';
}

export type LigarOcResultado =
  | { ok: true; id: string; folio: string; oc_sucursal: string; oc_folio: string }
  | { ok: false; codigo: 'no_existe' | 'no_aplica' | 'no_candidata' | 'ligada'; mensaje: string };

const ESTADO_TXT: Record<string, string> = {
  draft: 'Borrador', pending_approval: 'Por aprobar', approved: 'Aprobada', ordered: 'Ordenada',
  received: 'Recibida', cancelled: 'Cancelada', rejected: 'Rechazada',
};

/**
 * `[PQ.174]` **Liga la requisición a una OC que ya está en Kepler.** Sólo a una de las que el freno
 * encontró (se vuelve a buscar aquí: la pantalla no se cree), y sólo si ninguna otra requisición la
 * tiene. Queda `ordered` con la OC, quién y cuándo, y sin el aviso: igual que si la Suite la hubiera
 * escrito. La recepción la marca después `[PQ.26]` cuando Kepler cierra la OC.
 *
 * Va dentro de la transacción de quien llama; la requisición se bloquea (`FOR UPDATE`) para que dos
 * clics no la liguen a dos OC. Si otra requisición gana la misma OC entre la búsqueda y el
 * `UPDATE`, el índice único `purchase_req_oc_unica` lanza 23505: quien llama lo traduce.
 */
export async function ligarAOcDeKepler(
  db: Db,
  tenantId: string,
  id: string,
  oc: { sucursal: string; folio: string },
  userId: string | null,
): Promise<LigarOcResultado> {
  const sucursal = String(oc.sucursal ?? '').trim();
  const folio = String(oc.folio ?? '').trim();
  const r = (await db.raw(
    `SELECT id, folio, estado, source_type, kepler_folio, oc_sucursal, oc_folio
       FROM commercial.purchase_requisitions
      WHERE tenant_id = ? AND id = ?
      FOR UPDATE`,
    [tenantId, id])).rows?.[0] as {
      id: string; folio: string; estado: string; source_type: string | null;
      kepler_folio: string | null; oc_sucursal: string | null; oc_folio: string | null;
    } | undefined;
  if (!r) return { ok: false, codigo: 'no_existe', mensaje: 'Requisición no encontrada.' };
  if (r.source_type !== 'supplier') {
    return { ok: false, codigo: 'no_aplica', mensaje: 'Sólo una compra a proveedor se liga a una orden de compra de Kepler.' };
  }
  if (r.oc_folio) {
    return { ok: false, codigo: 'no_aplica', mensaje: `La ${r.folio} ya está ligada a la OC ${r.oc_folio} de ${warehouseName(r.oc_sucursal)}.` };
  }
  if (r.kepler_folio) {
    return { ok: false, codigo: 'no_aplica', mensaje: `La Suite ya escribió la ${r.folio} en Kepler (folio ${r.kepler_folio}): no se liga a otra OC.` };
  }
  if (r.estado !== 'approved') {
    return { ok: false, codigo: 'no_aplica', mensaje: `La ${r.folio} está «${ESTADO_TXT[r.estado] ?? r.estado}»: sólo una requisición aprobada se liga a una OC.` };
  }
  if (!sucursal || !folio) {
    return { ok: false, codigo: 'no_candidata', mensaje: 'Falta decir qué OC: sucursal y folio de Kepler.' };
  }
  const doc = (await docsYaEnKepler(db, tenantId, id))
    .find((d) => d.tipo === 'oc' && d.sucursal === sucursal && d.folio === folio);
  if (!doc) {
    return { ok: false, codigo: 'no_candidata',
      mensaje: `La OC ${folio} de ${warehouseName(sucursal)} no es una de las que detienen el envío de la ${r.folio}: sólo se liga a una de ésas.` };
  }
  if (doc.ligada_a) {
    return { ok: false, codigo: 'ligada', mensaje: `La OC ${folio} ya es de la ${doc.ligada_a}: una OC se liga a una sola requisición.` };
  }
  const n = await db('commercial.purchase_requisitions')
    .where({ tenant_id: tenantId, id, estado: 'approved' })
    .whereNull('kepler_folio').whereNull('oc_folio')
    .update({
      estado: 'ordered', oc_sucursal: sucursal, oc_folio: folio,
      oc_capturada_por: userId, oc_capturada_at: db.fn.now(),
      ordered_by: userId, ordered_at: db.fn.now(),
      kepler_error: null, updated_at: db.fn.now(),
    });
  if (!n) return { ok: false, codigo: 'no_aplica', mensaje: `La ${r.folio} cambió mientras se ligaba: vuelve a abrirla.` };
  return { ok: true, id, folio: r.folio, oc_sucursal: sucursal, oc_folio: folio };
}
