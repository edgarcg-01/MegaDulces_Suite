/**
 * `[PGP.121]` Las tres lecturas de «el banco dispara el pago» (`pago-por-el-banco.ts`). Sin tablas nuevas: los
 * pagos del Calendario, el estado de cuenta (`finance.bank_movements`, sólo cuentas de banco) y las salidas que ya
 * son la prueba de otro pago.
 */
import { sqlEsPagoDeContrato } from './comision-o-tarjeta';
import { AUTOR_PAGO_POR_EL_BANCO } from './pago-por-el-banco';
import { EVENTO_REBOTADO } from './pago-rebotado';

/** `[PGP.264]` La marca con la que el escritor de `X-D-26` reclama un pago mientras lo escribe. */
export const MARCA_ESCRIBIENDO = `${AUTOR_PAGO_POR_EL_BANCO}:escribiendo`;
/** `[PGP.264]` Minutos tras los cuales un reclamo sin soltar se da por abandonado (un intento real tarda segundos). */
export const RECLAMO_VENCIDO_MIN = 30;

/**
 * Pagos pendientes de los últimos 60 días (hasta hoy) sin prueba de banco. Parámetros: `[tenant, hoy, hoy]`.
 * `[PGP.215]` Sin las provisiones de nómina (un cargo de contrato con periodo semanal): una provisión no es un pago, sólo
 * aparta el dinero del viernes. Si el banco la «pagara» se quedaría con la salida de la nómina real (revisión del PR, 2026-12-10).
 */
export const SQL_PENDIENTES_POR_EL_BANCO = `
SELECT a.id::text AS id, to_char(l.lot_date, 'YYYY-MM-DD') AS dia, a.amount_assigned::float8 AS importe,
       a.payment_method AS metodo, a.bank_account_id::text AS cuenta_planeada, a.reference_text AS referencia,
       a.destination_account_text AS destino, ${sqlEsPagoDeContrato('a.id')} AS de_contrato
  FROM finance.payment_allocations a
  JOIN finance.payment_calendar_lots l ON l.id = a.lot_id
 WHERE a.tenant_id = ? AND a.status = 'pending' AND a.paid_bank_movement_id IS NULL
   AND l.lot_date BETWEEN ?::date - 60 AND ?::date
   AND NOT EXISTS (SELECT 1 FROM finance.payment_allocation_items i
                     JOIN finance.financial_commitments fc ON fc.id = i.obligation_id
                    WHERE i.tenant_id = a.tenant_id AND i.allocation_id = a.id AND i.obligation_source = 'financial_commitment'
                      AND fc.period ~ '^[0-9]{4}-W[0-9]{2}$')`;

/**
 * `[PGP.201]` **Una salida que el banco devolvió no es un pago.** El SPEI rechazado aparece como su salida y, el mismo día
 * o a los pocos días, su devolución por el mismo importe en la misma cuenta (`raw_type = 'DS'`, «SPEI DEVUELTO…»,
 * «DEV. DEPOSITO ELECTRONICO»). Medido el 2026-11-23: 23 salidas devueltas desde septiembre (control +$100: 0); dos de
 * ellas (CF001 y CD048) se habían leído como «pagos repetidos». Fragmento para el `WHERE` de una salida del libro con
 * alias `a`. `[PGP.260]` `de`: una devolución que se sabe de otra salida aunque nadie la haya marcado todavía (expresiones
 * SQL de texto); no da por devuelta a ninguna más.
 */
export function sqlLibroNoDevuelta(a = 'bm', de?: { devolucion: string; salida: string }): string {
  // tenant + cuenta + rango de fecha: el índice `ix_fin_mov_acct_date`. Escrito como resta de fechas recorría la tabla
  // entera dos veces (107 ms cada una, medido en prod el 2026-11-23).
  return `(NOT ${sqlRegresoConDeposito(a)} AND NOT EXISTS (SELECT 1 FROM finance.bank_movements dv
                       WHERE dv.tenant_id = ${a}.tenant_id AND dv.bank_account_id = ${a}.bank_account_id
                         AND dv.movement_date BETWEEN ${a}.movement_date AND ${a}.movement_date + 3
                         AND dv.deleted_at IS NULL AND dv.amount_in = ${a}.amount_out
                         AND (dv.raw_type = 'DS' OR dv.concept ~* '${RX_DEVOLUCION}')
                         AND ${sqlNoEsDeOtraSalida('dv', a)}${de ? `
                         AND NOT (dv.id::text = ${de.devolucion} AND ${a}.id::text <> ${de.salida})` : ''}))`;
}
/** `[PGP.260]` R1.3: la bitácora `rebotado` (alias `hd`) de una salida que regresó con un depósito elegido por una persona. */
const SQL_ES_DEPOSITO = `hd.event = '${EVENTO_REBOTADO}' AND hd.detail -> 'banco' -> 'devolucion' ->> 'tipo' = 'deposito'`;
/**
 * `[PGP.260]` R1.3 — **La salida que se mandó a otra cuenta y regresó días después como un abono cualquiera.** El banco no la
 * marca como devolución: la liga una persona al marcar el rebote. Sin plazo: esa salida no vuelve a pagar nada, aunque su
 * pago ya se haya movido (cancelado). Por el id de la salida del libro (`a`).
 */
export function sqlRegresoConDeposito(a: string): string {
  return `EXISTS (SELECT 1 FROM finance.payment_allocation_history hd
                   WHERE hd.tenant_id = ${a}.tenant_id AND ${SQL_ES_DEPOSITO}
                     AND hd.detail -> 'banco' -> 'salida' ->> 'id' = ${a}.id::text)`;
}
/**
 * `[PGP.260]` R1.3 — La misma salida, en la descarga del banco (alias `a`), que no comparte id con el libro: se reconoce por
 * cuenta, día e importe, **una línea por cada salida regresada**. Con dos transferencias iguales el mismo día y una sola
 * regresada, la otra línea sigue contando como dinero que salió. `salida`: una que se sabe regresada antes de guardarla.
 */
export function sqlDescargaRegresoConDeposito(a: string, salida?: string): string {
  const igual = (x: string) => `${x}.tenant_id = ${a}.tenant_id AND ${x}.bank_account_id = ${a}.bank_account_id
                     AND ${x}.movement_date = ${a}.movement_date AND ${x}.amount_out = ${a}.amount_out`;
  const marcadas = `FROM finance.payment_allocation_history hd
                    JOIN finance.bank_movements sm ON sm.tenant_id = hd.tenant_id AND sm.id::text = hd.detail -> 'banco' -> 'salida' ->> 'id'
                   WHERE ${SQL_ES_DEPOSITO} AND ${igual('sm')}`;
  const lugar = `(SELECT count(*) FROM finance.bank_statement_lines g WHERE ${igual('g')} AND g.id <= ${a}.id)`;
  const cuantas = `(SELECT count(DISTINCT sm.id) ${marcadas})`;
  return `(EXISTS (SELECT 1 ${marcadas} AND ${lugar} <= ${cuantas})${salida ? `
           OR EXISTS (SELECT 1 FROM finance.bank_movements sm WHERE sm.id::text = ${salida} AND ${igual('sm')}
                         AND ${lugar} <= 1 + ${cuantas})` : ''})`;
}
/**
 * `[PGP.260]` **Una devolución ya marcada es de UNA salida** (la bitácora `rebotado` guarda las dos). Sin esto, si Tesorería
 * reenviaba el mismo importe desde la misma cuenta el mismo día, la devolución del primero también daba por devuelto el
 * reenvío: «Mover» no veía que ese dinero ya había salido y el pago se podía hacer dos veces (revisión del PR, 2026-12-14).
 */
export function sqlNoEsDeOtraSalida(dv: string, salida: string): string {
  return `NOT EXISTS (SELECT 1 FROM finance.payment_allocation_history hr
                       WHERE hr.tenant_id = ${dv}.tenant_id AND hr.event = '${EVENTO_REBOTADO}'
                         AND hr.detail -> 'banco' -> 'devolucion' ->> 'id' = ${dv}.id::text
                         AND hr.detail -> 'banco' -> 'salida' ->> 'id' <> ${salida}.id::text)`;
}
/**
 * `[PGP.260]` **La misma regla que {@link sqlLibroNoDevuelta}, leída desde la devolución**: las salidas del libro que el
 * banco devolvió, de `desde` a `hasta`. Las devoluciones son pocas y las salidas muchas: medido en prod el 2026-12-14
 * (sólo lectura), el mismo conjunto que `NOT sqlLibroNoDevuelta` en dos ventanas (0 de diferencia), en 21 ms contra
 * 1,530 ms la forma de una consulta por salida. ⛔ Si cambia la regla de arriba, cambia aquí también.
 * ⛔ Es función, como la de arriba: `RX_DEVOLUCION` se declara más abajo, y una constante la leía `undefined` sin error.
 * Parámetros: `[tenant, desde, hasta]`.
 */
export function sqlSalidasDevueltas(): string {
  return `
WITH p AS (SELECT ?::uuid AS t, ?::date AS desde, ?::date AS hasta)
SELECT DISTINCT s.id::text AS id
  FROM p
  JOIN finance.bank_movements dv
    ON dv.tenant_id = p.t AND dv.deleted_at IS NULL AND dv.amount_in > 0
   AND dv.movement_date BETWEEN p.desde AND p.hasta + 3
   AND (dv.raw_type = 'DS' OR dv.concept ~* '${RX_DEVOLUCION}')
  JOIN finance.bank_movements s
    ON s.tenant_id = dv.tenant_id AND s.bank_account_id = dv.bank_account_id AND s.deleted_at IS NULL
   AND s.amount_out = dv.amount_in AND s.movement_date BETWEEN dv.movement_date - 3 AND dv.movement_date
   AND s.movement_date BETWEEN p.desde AND p.hasta
   AND ${sqlNoEsDeOtraSalida('dv', 's')}
UNION
SELECT hd.detail -> 'banco' -> 'salida' ->> 'id'
  FROM p JOIN finance.payment_allocation_history hd ON hd.tenant_id = p.t
 WHERE ${SQL_ES_DEPOSITO}`;
}
/** Lo mismo para una salida de la descarga del banco (`finance.bank_statement_lines`) con alias `a`. `salida`: ver {@link sqlDescargaRegresoConDeposito}. */
export function sqlDescargaNoDevuelta(a = 's', salida?: string): string {
  return `(NOT ${sqlDescargaRegresoConDeposito(a, salida)} AND NOT EXISTS (SELECT 1 FROM finance.bank_statement_lines dv
                       WHERE dv.tenant_id = ${a}.tenant_id AND dv.bank_account_id = ${a}.bank_account_id
                         AND dv.movement_date BETWEEN ${a}.movement_date AND ${a}.movement_date + 3
                         AND dv.amount_in = ${a}.amount_out
                         AND dv.concept ~* '${RX_DEVOLUCION}'))`;
}
/**
 * `[PGP.256]` La misma regla que `salidaAOtraCuenta` (`pago-por-el-banco.ts`), para el `WHERE` de una consulta: VERDADERO
 * cuando el concepto dice `Cuenta Beneficiario: N` y el destino del pago trae una cuenta (`cuentasDelDestino`: 10 dígitos
 * o más, sin `Ref …` ni `(alias)`, con los grupos de dígitos juntos), y ninguna está dentro de la otra. `concepto` y
 * `destino` son expresiones SQL (una columna, un parámetro). Sin uno de los dos, FALSO.
 * ⛔ Sin `?` en el texto: la guarda que la usa corre con los `?` de knex como parámetros (por eso `{0,1}` y no `?`).
 */
export function sqlSalidaAOtraCuenta(concepto: string, destino: string): string {
  const beneficiario = `substring(lower(${concepto}) FROM 'cuenta beneficiario: *([0-9]{10,})')`;
  const limpio = sqlDestinoLimpio(destino);
  return `(${beneficiario} IS NOT NULL AND ${limpio} ~ '[0-9]{10,}'
           AND NOT EXISTS (SELECT 1 FROM regexp_matches(${limpio}, '[0-9]{10,}', 'g') AS n(d)
                            WHERE strpos(${beneficiario}, (n.d)[1]) > 0 OR strpos((n.d)[1], ${beneficiario}) > 0))`;
}

/**
 * `[PGP.256]` El texto del destino como lo lee `cuentasDelDestino`, en SQL: las mismas expresiones en el mismo orden, y
 * también el texto sin juntar seguido del texto con los grupos juntos (juntar sólo agrega lecturas).
 */
function sqlDestinoLimpio(destino: string): string {
  const sinRuido = `regexp_replace(regexp_replace(coalesce(${destino}, ''),
             '(^|[^a-z])ref(erencia){0,1}([^a-z][^·(]*|$)', '\\1 ', 'gi'),
             '\\([^)]*\\)', ' ', 'g')`;
  return `(${sinRuido} || ' | ' || regexp_replace(${sinRuido}, '([0-9])[ -]+([0-9])', '\\1\\2', 'g'))`;
}

/**
 * Cómo nombra el banco la devolución de una transferencia (Santander, BBVA, Banorte).
 *
 * `[PGP.260]` Banorte escribe «DEV.SPEI» pegado a la causa («DEV.SPEICUENTA CANCELADA», «DEV.SPEIESTRUCTURA INF ADIC…»), y
 * quien captura el libro a mano, «Dev Spei Proveedor». Ninguno casaba: el 8 y el 11-dic dos SPEI devueltos el mismo día se
 * tomaron como pagos (`pagarPorElBanco`) y la Suite escribió su `X-D-26` en Kepler. Medido en prod el 2026-12-14, libro
 * desde el 1-sep: 19 → 22 devoluciones reconocidas (las tres «DEV SPEI»); en todo el libro y la descarga agrega 15 renglones,
 * todos devoluciones por su texto, y 0 salidas dicen «DEV SPEI».
 * ⛔ Sin `?` en el texto: va dentro de consultas que corren con los `?` de knex como parámetros (por eso `{1,2}`).
 */
export const RX_DEVOLUCION = 'DEVUEL|DEVOL|DEV\\. DEPOSITO|DEV[. ]{1,2}SPEI|RECHAZ';

/** `[PGP.202]` Cuántos días sin un pago de Kepler desde una cuenta sin descarga la vuelven «dormida». */
export const DIAS_CUENTA_DORMIDA = 90;

/**
 * `[PGP.202]` **Una cuenta DORMIDA no impide decir «no salió».** Un pago que nadie preparó (sin cuenta, casi todos) sólo
 * se da por «no salió» si la descarga cubre esos días en TODAS las cuentas de banco activas (`[PGP.149]`). Una cuenta
 * activa a la que nunca se le subió descarga dejaba así «sin medir» a todos los pagos para siempre: medido el
 * 2026-11-23, una sola cuenta así (sin descarga nunca, el libro parado desde agosto, CERO pagos de Kepler desde ella en
 * 2026; control, la cuenta de cheques: 226 pagos en noviembre) frenaba todas las liberaciones desde el 19-nov.
 * Dormida = sin descarga nunca Y sin un pago de Kepler (`kdxe` abono, `c22` = la cuenta) en `DIAS_CUENTA_DORMIDA` días.
 * ⛔ Sólo cuenta para los pagos SIN cuenta preparada: el que alguien preparó EN esa cuenta sigue sin poder medirse.
 * Fragmento para el SELECT agrupado por la cuenta `ba` (con el `max(f.date_to)` de sus archivos); ~20 ms en prod.
 */
export function sqlCuentaDormida(ba = 'ba', hasta = 'max(f.date_to)'): string {
  return `(${hasta} IS NULL AND NOT EXISTS (
            SELECT 1 FROM kepler_ods.kdxe k
             WHERE k.c3 = 'D' AND btrim(k.c1) = k.sucursal AND btrim(k.c22) = btrim(${ba}.account_label)
               AND k.c7 >= (now() AT TIME ZONE 'America/Mexico_City')::date - ${DIAS_CUENTA_DORMIDA}))`;
}

/**
 * Las salidas de las cuentas de banco desde 3 días antes del pago más viejo hasta hoy (una fecha futura es un
 * error de captura del estado de cuenta, no una salida). Sin las devueltas (`[PGP.201]`). El concepto viaja para
 * reconocer un pago partido en varias transferencias (`referenciaDeSalida`). Parámetros: `[tenant, desde, hoy]`.
 */
export const SQL_SALIDAS_POR_EL_BANCO = `
SELECT bm.id::text AS id, bm.bank_account_id::text AS cuenta_id, to_char(bm.movement_date, 'YYYY-MM-DD') AS fecha,
       bm.amount_out::float8 AS importe, bm.concept AS concepto
  FROM finance.bank_movements bm
  JOIN finance.bank_accounts ba ON ba.id = bm.bank_account_id AND ba.kind = 'bank'
 WHERE bm.tenant_id = ? AND bm.deleted_at IS NULL AND bm.amount_out > 0
   AND bm.movement_date BETWEEN ?::date - 3 AND ?::date
   AND ${sqlLibroNoDevuelta('bm')}`;

/**
 * Los pagos probados por el banco —o, desde `[PGP.130]`, por su comprobante— que nadie ligó a Kepler, en el ORDEN en
 * que se intentan escribir: primero los que nunca se intentaron y, dentro de cada grupo, los más nuevos (la fecha del
 * banco o, si sólo hay comprobante, el día en que quedó pagado). Parámetros: `[tenant, desde, tope]`.
 *
 * ⛔ Por fecha ascendente había HAMBRE: un rechazo que no cambia (Tesorería ya lo capturó, acreedor que no es de
 * compra) se suelta y vuelve a la fila, y los más viejos ocupaban los `tope` lugares de cada pasada. Medido en la
 * primera pasada encendida (2026-11-14): tomó los 50 más viejos (20-oct a 6-nov), los 50 rechazados, y los 29 más
 * nuevos —con los 3 escribibles del servidor 00— no se habrían intentado nunca.
 *
 * `[PGP.264]` **un reclamo que nadie soltó vuelve a la fila.** El escritor marca el pago (`MARCA_ESCRIBIENDO`)
 * antes de escribir y lo suelta o lo liga al terminar; si el proceso se reinicia a la mitad (cada push reinicia la API),
 * la marca se quedaba para siempre y el pago no lo volvía a mirar nadie. Medido el 2026-12-18: 2 pagos así desde el
 * 11 y el 14-dic, los dos ya capturados por Tesorería. Pasados `RECLAMO_VENCIDO_MIN` minutos se vuelve a intentar: es
 * seguro, porque antes de escribir se pregunta a Kepler si ya hay un documento de la Suite con esa referencia. El
 * reclamo con `kepler_incierto` (Kepler respondió con error) sigue esperando a una persona, como antes.
 *
 * `[PGP.264]` **el cargo de un contrato no va a Kepler** (`sqlEsPagoDeContrato`): no es una factura de proveedor;
 * el escritor lo rechazaba en cada pasada («renglones que no son facturas de Kepler») y llenaba la bitácora de ruido.
 */
export const SQL_PROBADOS_SIN_LIGAR = `
SELECT a.id::text AS id
  FROM finance.payment_allocations a
 WHERE a.tenant_id = ? AND a.status = 'executed'
   AND (a.paid_bank_movement_id IS NOT NULL OR a.paid_proof_id IS NOT NULL)
   AND a.kepler_payment_folio IS NULL
   AND (a.kepler_payment_linked_by IS NULL
        OR (a.kepler_payment_linked_by = '${MARCA_ESCRIBIENDO}'
            AND a.kepler_payment_linked_at < now() - interval '${RECLAMO_VENCIDO_MIN} minutes'
            AND NOT EXISTS (SELECT 1 FROM finance.payment_allocation_history hi
                             WHERE hi.tenant_id = a.tenant_id AND hi.allocation_id = a.id
                               AND hi.event = 'kepler_incierto' AND hi.created_at >= a.kepler_payment_linked_at)))
   AND NOT ${sqlEsPagoDeContrato('a.id')}
   AND coalesce(a.paid_bank_date, (a.executed_at AT TIME ZONE 'America/Mexico_City')::date) >= ?::date
 ORDER BY EXISTS (SELECT 1 FROM finance.payment_allocation_history h
                   WHERE h.tenant_id = a.tenant_id AND h.allocation_id = a.id
                     AND h.event IN ('kepler_no_escrito', 'kepler_incierto')),
          coalesce(a.paid_bank_date, (a.executed_at AT TIME ZONE 'America/Mexico_City')::date) DESC, a.id
 LIMIT ?`;

/**
 * Las salidas que ya son la prueba de un pago vigente. `[PGP.201]` También las demás salidas de un pago partido en
 * varias transferencias, que guarda su bitácora (`detail.banco.grupo`): sin esto otro pago por el importe de una de
 * ellas se la podría quedar. Parámetros: `[tenant]`.
 */
export const SQL_SALIDAS_LIGADAS = `
WITH t AS (SELECT ?::uuid AS tenant)
SELECT a.paid_bank_movement_id::text AS id
  FROM finance.payment_allocations a, t
 WHERE a.tenant_id = t.tenant AND a.paid_bank_movement_id IS NOT NULL AND a.status <> 'cancelled'
UNION
SELECT jsonb_array_elements_text(h.detail -> 'banco' -> 'grupo') AS id
  FROM finance.payment_allocation_history h
  JOIN finance.payment_allocations a ON a.id = h.allocation_id, t
 WHERE a.tenant_id = t.tenant AND a.status <> 'cancelled'
   AND h.event IN ('pagado_por_el_banco', 'confirmado_por_el_banco', 'pagado_por_contrato')
   AND jsonb_typeof(h.detail -> 'banco' -> 'grupo') = 'array'`;

/**
 * `[PGP.146]` **Lo que dice la DESCARGA del banco de un pago atrasado.** Las tres lecturas de
 * `segunLaDescarga` (`pago-por-el-banco.ts`). La descarga es el archivo del propio banco que Finanzas sube a
 * diario (`finance.bank_statement_lines`); el estado de cuenta que leen las demás consultas de este archivo
 * (`finance.bank_movements`) sólo la recibe cuando la cuenta «usa el banco», y el 2026-11-18 no la usaba
 * ninguna: el libro se quedó en el 10-nov y 23 de 71 pagos atrasados ($2,964,539) ya habían salido según la
 * descarga (placebo, los mismos pagos 20 días después: 0 de 79).
 * ⛔ **Sólo se lee**: no marca pagado, no escribe en Kepler, no compite con `pagarPorElBanco`.
 */

/**
 * Quiénes reclaman una salida: los pagos pendientes Y los ya pagados de los últimos 60 días (hasta hoy). Un pagado
 * que no guardó su salida (lo pagó Kepler, o el libro) sigue siendo dueño de ella: sin él, el pendiente de al lado
 * por el mismo importe se la quedaría. Parámetros: `[tenant, hoy, hoy]`.
 */
export const SQL_RECLAMANTES_DE_LA_DESCARGA = `
SELECT a.id::text AS id, to_char(l.lot_date, 'YYYY-MM-DD') AS dia, a.amount_assigned::float8 AS importe,
       a.payment_method AS metodo, a.bank_account_id::text AS cuenta_planeada, a.status, a.reference_text AS referencia,
       a.destination_account_text AS destino, ${sqlEsPagoDeContrato('a.id')} AS de_contrato
  FROM finance.payment_allocations a
  JOIN finance.payment_calendar_lots l ON l.id = a.lot_id
 WHERE a.tenant_id = ? AND a.status IN ('pending', 'executed')
   AND l.lot_date BETWEEN ?::date - 60 AND ?::date`;

/** Las salidas de la descarga en esos 60 días más el margen de la ventana. Parámetros: `[tenant, hoy, hoy]`. */
export const SQL_SALIDAS_DE_LA_DESCARGA = `
SELECT s.id::text AS id, s.bank_account_id::text AS cuenta_id, to_char(s.movement_date, 'YYYY-MM-DD') AS fecha,
       s.amount_out::float8 AS importe, s.concept AS concepto
  FROM finance.bank_statement_lines s
  JOIN finance.bank_accounts ba ON ba.id = s.bank_account_id AND ba.kind = 'bank'
 WHERE s.tenant_id = ? AND s.amount_out > 0
   AND s.movement_date BETWEEN ?::date - 63 AND ?::date
   AND ${sqlDescargaNoDevuelta('s')}`;

/**
 * Hasta qué día cubre la descarga cada cuenta de banco activa: el fin del periodo del archivo más nuevo, no el
 * último movimiento (un día sin movimientos también está cubierto). Null = nunca se ha subido. `[PGP.202]` `dormida`:
 * no cuenta para los pagos sin cuenta preparada (`sqlCuentaDormida`). Parámetros: `[tenant]`.
 */
export const SQL_COBERTURA_DE_LA_DESCARGA = `
SELECT ba.id::text AS cuenta_id, coalesce(nullif(btrim(ba.alias), ''), ba.bank || ' ' || ba.account_label) AS cuenta,
       to_char(max(f.date_to), 'YYYY-MM-DD') AS hasta, ${sqlCuentaDormida('ba')} AS dormida
  FROM finance.bank_accounts ba
  LEFT JOIN finance.bank_statement_files f ON f.bank_account_id = ba.id AND f.tenant_id = ba.tenant_id
 WHERE ba.tenant_id = ? AND ba.kind = 'bank' AND ba.active
 GROUP BY ba.id, ba.alias, ba.bank, ba.account_label`;
