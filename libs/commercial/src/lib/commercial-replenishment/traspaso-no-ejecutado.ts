/**
 * `[PQ.50]` + `[PQ.198]` **EL TRASPASO APROBADO QUE NO SALIÓ A KEPLER SE CIERRA SOLO, después de
 * preguntarle a Kepler.**
 *
 * ── De dónde viene ──────────────────────────────────────────────────────────────────────────
 *
 * D29 (PM, 2026-11-04) cerraba a los 7 días el traspaso aprobado que no salió, cuando la escritura de
 * traspasos estaba apagada: 1,152 aprobados sin documento en Kepler, 867 con más de 7 días.
 *
 * DT39 (Francisco y Edgar, 2026-12-17) la cambia. Con la escritura encendida, lo que no sale es lo que
 * topó el día (148 de 159 detenidos, medido ese día) o lo que frenó un freno, y una semana con el producto
 * fuera del pedido de la sucursal es demasiado. Ahora:
 *
 *   · **el plazo** es la medianoche de México que termina el día siguiente a la aprobación (`PLAZO_SQL`).
 *     Hasta ahí lo reintenta la tarea del worker (DT38). `VENTANA_YA_PEDIDO_DIAS` no cambia: también decide
 *     qué se resta en Autoabasto y en la mesa;
 *   · **también se cierra lo que pidió la sucursal** (`requested_by_branch`). Su Autoabasto lo dice «NO
 *     SALIÓ», no «RECHAZADA»: nadie lo rechazó;
 *   · **nada se cierra sin preguntarle a Kepler** por el folio de la Suite (`kdm1.c24`). Si está, se liga;
 *     si Kepler no contesta, queda por confirmar y se vuelve a preguntar en la siguiente corrida;
 *   · **lo apartado no se toca**: un envío en curso (`kepler_push_status = 'sending'`) no se cierra. Sin
 *     esto, el cierre podía cancelar una requisición mientras se escribía en Kepler (crítica del plan del
 *     2026-12-17, comprobada en el código: `pushToKepler` suelta la transacción antes de hablar con el ERP);
 *   · **el motivo dice lo que pasó**: el último intento, y qué contestó Kepler. El de antes decía «la
 *     escritura de traspasos está apagada», que ya no era cierto.
 *
 * Módulo PURO (sin Nest): `database/tests/test-newdb-traspaso-no-ejecutado.js` lo carga con ts-node y corre
 * ESTE MISMO SQL contra una base real. Necesita la migración `20261217173320`.
 */
import type { Knex } from 'knex';
import { MOTIVO_TRASPASO_NO_EJECUTADO, warehouseName } from '@megadulces/contracts';

/** Cuántos se revisan, a lo más, por corrida. */
export const LIMITE_CIERRE_TRASPASOS = 200;

/** Inicio fijo del motivo: con él se separan los cierres automáticos de los rechazos de una persona. Vive en
 *  `contracts` porque las pantallas lo leen. */
export { MOTIVO_TRASPASO_NO_EJECUTADO };

/**
 * Un `sending` más viejo que esto es un proceso que se cayó a la mitad. Un envío normal tarda segundos
 * (cada consulta a Kepler tiene 30 s de tope y la conexión 8 s).
 */
export const APARTADO_VENCIDO_MIN = 15;

/** La medianoche de México que termina el día SIGUIENTE a la aprobación (DT39). */
export const plazoSql = (a: string): string =>
  `((((COALESCE(${a}.approved_at, ${a}.created_at) AT TIME ZONE 'America/Mexico_City')::date + 2)::timestamp) AT TIME ZONE 'America/Mexico_City')`;

/** La requisición no tiene un envío en curso: nunca se apartó, ya se soltó, o el que la apartó se cayó. */
export const libreSql = (a = ''): string => {
  const p = a ? `${a}.` : '';
  return `(${p}kepler_push_status IS DISTINCT FROM 'sending' OR ${p}kepler_push_attempt_at < now() - make_interval(mins => ${APARTADO_VENCIDO_MIN}))`;
};

/** Lo que se cierra si Kepler no lo tiene, a la fecha `?`. Comparten el universo el conteo y el cierre. */
const CANDIDATOS_SQL = `
  SELECT r.id, r.folio, r.requested_by_branch, r.kepler_error, COALESCE(r.approved_at, r.created_at) AS aprobada,
         NULLIF(btrim(sw.kepler_code), '') AS origen
    FROM commercial.purchase_requisitions r
    LEFT JOIN commercial.warehouses sw ON sw.tenant_id = r.tenant_id AND sw.id = r.source_warehouse_id
   WHERE r.tenant_id = ? AND r.estado = 'approved' AND r.source_type = 'branch'
     AND r.kepler_folio IS NULL AND r.oc_folio IS NULL
     AND ?::timestamptz >= ${plazoSql('r')}
     AND ${libreSql('r')}`;

export interface CandidatoAlCierre {
  id: string;
  folio: string;
  requested_by_branch: boolean;
  kepler_error: string | null;
  aprobada: Date;
  /** El `kepler_code` de quien surte: ahí vive el pedido. `null` = el almacén no lo tiene. */
  origen: string | null;
}

/** Lo que contestó el Kepler de quien surte por este folio. */
export type RespuestaDeKepler =
  | { tipo: 'no_esta' }
  /** La Suite no tiene conexión con ese Kepler: no pudo haber escrito ahí. */
  | { tipo: 'sin_servidor'; motivo: string }
  | { tipo: 'esta'; sucursal: string; folio: string }
  | { tipo: 'cancelado'; sucursal: string; folio: string }
  | { tipo: 'sin_respuesta'; motivo: string };

export interface ResultadoDelCierre {
  cerrados: number;
  ligados: number;
  por_confirmar: number;
  /** Cambió entre la lectura y la escritura (salió, se apartó o la cerró otro): no se tocó. */
  sin_tocar: number;
}

/** Cuántos se revisarían hoy, sin escribir (para la prueba en sólo lectura y para medir antes/después). */
export async function contarTraspasosNoEjecutados(db: Knex | Knex.Transaction, tenantId: string, ahora: Date = new Date()): Promise<number> {
  const r = await db.raw(`SELECT count(*)::int AS n FROM (${CANDIDATOS_SQL}) c`, [tenantId, ahora]);
  return Number(r.rows[0]?.n ?? 0);
}

/** Los que ya pasaron su plazo, los más viejos primero, a lo más `limite`. Sólo lee. */
export async function candidatosAlCierre(
  db: Knex | Knex.Transaction,
  tenantId: string,
  ahora: Date = new Date(),
  limite: number = LIMITE_CIERRE_TRASPASOS,
): Promise<CandidatoAlCierre[]> {
  const r = await db.raw(`${CANDIDATOS_SQL} ORDER BY COALESCE(r.approved_at, r.created_at), r.id LIMIT ?`,
    [tenantId, ahora, Math.max(0, Math.floor(limite))]);
  return (r.rows as Array<Record<string, unknown>>).map((x) => ({
    id: String(x['id']), folio: String(x['folio']), requested_by_branch: x['requested_by_branch'] === true,
    kepler_error: x['kepler_error'] == null ? null : String(x['kepler_error']),
    aprobada: x['aprobada'] instanceof Date ? x['aprobada'] : new Date(String(x['aprobada'])),
    origen: x['origen'] == null ? null : String(x['origen']),
  }));
}

const fechaMx = (d: Date): string => {
  const p = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(d);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${v('day')}-${v('month')}-${v('year')}`;
};

/**
 * El motivo del cierre, en palabras de quien lo lee (Compras o la sucursal). Empieza siempre con
 * `MOTIVO_TRASPASO_NO_EJECUTADO`. La sucursal se nombra, no se numera.
 */
export function motivoDelCierre(c: CandidatoAlCierre, r: Exclude<RespuestaDeKepler, { tipo: 'esta' } | { tipo: 'sin_respuesta' }>): string {
  const quien = c.requested_by_branch ? 'La sucursal lo pidió' : 'Compras lo aprobó';
  const surte = c.origen ? warehouseName(c.origen) : 'quien surte';
  const ultimo = c.kepler_error?.trim()
    ? `Último intento: ${c.kepler_error.trim().slice(0, 300)}`
    : 'No hubo un intento registrado';
  const kepler = r.tipo === 'no_esta'
    ? `Kepler de ${surte} confirmó que no lo tiene`
    : r.tipo === 'cancelado'
      ? `Kepler de ${surte} lo tiene cancelado (pedido ${r.folio})`
      : `${r.motivo}: no pudo salir de la Suite`;
  return `${MOTIVO_TRASPASO_NO_EJECUTADO}: ${quien} el ${fechaMx(c.aprobada)} y no salió antes de terminar el día siguiente. `
    + `${ultimo}. ${kepler}. Se cerró solo (DT39); si hace falta, se vuelve a pedir.`;
}

/**
 * Aplica lo que contestó Kepler, requisición por requisición. Cada escritura vuelve a exigir que siga
 * aprobada, sin folio, sin traspaso capturado y sin un envío en curso: si algo cambió desde la lectura,
 * no se toca.
 *   · `esta`: se liga y queda ordenada, como la deja `[PQ.26]` cuando la Suite guardó el folio;
 *   · `no_esta`, `sin_servidor`, `cancelado`: se cierra con su motivo, sin persona (`rejected_by` NULL);
 *   · `sin_respuesta`: queda por confirmar y no se cierra.
 */
export async function cerrarTraspasosNoEjecutados(
  db: Knex | Knex.Transaction,
  tenantId: string,
  candidatos: readonly CandidatoAlCierre[],
  respuestas: ReadonlyMap<string, RespuestaDeKepler>,
  ahora: Date = new Date(),
): Promise<ResultadoDelCierre> {
  const out: ResultadoDelCierre = { cerrados: 0, ligados: 0, por_confirmar: 0, sin_tocar: 0 };
  for (const c of candidatos) {
    const r = respuestas.get(c.id);
    if (!r) continue;
    const donde = (q: Knex.QueryBuilder) => q
      .where({ tenant_id: tenantId, id: c.id, estado: 'approved', source_type: 'branch' })
      .whereNull('kepler_folio').whereNull('oc_folio')
      .whereRaw(libreSql());
    let n: number;
    if (r.tipo === 'esta') {
      n = await donde(db('commercial.purchase_requisitions')).update({
        kepler_sucursal: r.sucursal, kepler_folio: r.folio, kepler_error: null, kepler_push_status: null,
        estado: 'ordered', oc_sucursal: r.sucursal, oc_folio: r.folio,
        oc_capturada_at: db.fn.now(), ordered_at: db.fn.now(), updated_at: db.fn.now(),
      });
      if (n) out.ligados++;
    } else if (r.tipo === 'sin_respuesta') {
      n = await donde(db('commercial.purchase_requisitions')).update({ kepler_push_status: 'unconfirmed', updated_at: db.fn.now() });
      if (n) out.por_confirmar++;
    } else {
      n = await donde(db('commercial.purchase_requisitions')).update({
        estado: 'cancelled', rejected_at: ahora, rejected_by: null, kepler_push_status: null,
        rejection_reason: motivoDelCierre(c, r), updated_at: db.fn.now(),
      });
      if (n) out.cerrados++;
    }
    if (!n) out.sin_tocar++;
  }
  return out;
}
