import { SQL_DUPLICADOS, TABLA_ALTAS } from '../../bank/cobros-clientes/registrar-cobro.bitacora';

/**
 * `[CAU.8.3]` Las tres lecturas de «Depósitos» antes de la llegada al banco (que es `SQL_LLEGADA`, de Cortes). Todas leen; ninguna
 * escribe. `kepler_ods.*` y `analytics.erp_collections` no tienen RLS: el tenant va explícito.
 *
 * Por qué en dos pasos y no `erp_collections WHERE cobro_date >= …`: la vista calcula la fecha del pago con su complemento, así
 * que ese filtro no baja a `kdm1` y recorre toda la historia (medido en prod el 2026-12-21: 350 ms fijos, sean 1,380 o 1,794
 * cobros). Con la lista exacta de llaves, el filtro baja por las columnas de su DISTINCT ON (el mismo arreglo de `[CSU.10]`):
 * 20 ms las llaves y 165 ms la vista, con los mismos 3,174 cobros.
 */

/**
 * Las llaves candidatas: cada U-A-7 de `kdm1` cuyo DOCUMENTO cae desde `piso` (con margen), y si ya tiene un renglón del banco
 * ligado por la conciliación. Parámetros: `desde` del documento (con margen), `piso` del documento (con margen), tenant.
 *  · `doc_en_rango`: el documento es del rango (o posterior): va siempre a la vista.
 *  · `ligado`: uno de antes del rango y ya ligado está en el banco y no se muestra (D22 sube sólo lo que falta), así que ni se
 *    lee. Es el mismo predicado que da `en_banco` en `SQL_LLEGADA` (pareo con un renglón vivo del banco).
 * ⛔ El «ligado» va como UN cruce contra la lista de cobros ligados, no como `EXISTS` por renglón: medido en prod el 2026-12-21,
 *    el `EXISTS` tardaba 9.7 s con 3,430 llaves.
 */
export const SQL_LLAVES = `
WITH k AS MATERIALIZED (
  SELECT btrim(m.sucursal) AS sucursal, btrim(m.c6) AS folio, bool_or(m.c9::date >= ?::date) AS doc_en_rango
    FROM kepler_ods.kdm1 m
   WHERE btrim(m.c2) = 'U' AND btrim(m.c3) = 'A' AND m.c4 = 7 AND m.c5 = 1 AND btrim(m.c1) = btrim(m.sucursal)
     AND m.c9::date >= ?::date
   GROUP BY 1, 2
),
l AS MATERIALIZED (
  SELECT DISTINCT r.kepler_sucursal AS sucursal, r.kepler_doc_folio AS folio
    FROM finance.bank_recon_matches r
    JOIN finance.bank_movements mv ON mv.id = r.bank_movement_id AND mv.deleted_at IS NULL
   WHERE r.tenant_id = ?::uuid AND r.kepler_doc_tipo = 'U-A-7'
)
SELECT k.sucursal, k.folio, k.doc_en_rango, (l.folio IS NOT NULL) AS ligado
  FROM k LEFT JOIN l ON l.sucursal = k.sucursal AND l.folio = k.folio`;

/**
 * Los cobros de esas llaves, de la vista de siempre (U-A-7 no cancelado). Parámetros: tenant, sucursales, folios, desde (piso),
 * hasta. ⚠️ Las dos listas se cruzan (sucursal × folio): puede entrar un cobro que no era candidato, y es un cobro legítimo del
 * periodo, así que no se descarta; el armado lo clasifica igual que a los demás.
 */
export const SQL_COBROS = `
SELECT e.sucursal, btrim(e.folio) AS folio, to_char(e.cobro_date, 'YYYY-MM-DD') AS fecha,
       e.cliente_code, e.cliente_nombre, e.monto, e.medio_cobro, e.cuenta_tesoreria
  FROM analytics.erp_collections e
 WHERE e.tenant_id = ?::uuid AND e.sucursal = ANY(?::text[]) AND e.doc_prefix = 'UA0701' AND e.folio = ANY(?::text[])
   AND e.cobro_date BETWEEN ?::date AND ?::date`;

/**
 * El vendedor de cada cliente en esa sucursal (`kdud.c12`) y su nombre (`kduv.c3`), como lo lee Cartera. ⚠️ El maestro de
 * clientes no está sincronizado entre bases: se lee el de la sucursal del cobro. Parámetros: sucursales y clientes, en
 * paralelo (la pareja, no el cruce).
 */
export const SQL_VENDEDORES = `
WITH p AS MATERIALIZED (SELECT DISTINCT x.sucursal, x.cliente FROM unnest(?::text[], ?::text[]) AS x(sucursal, cliente)),
d AS MATERIALIZED (
  SELECT DISTINCT ON (btrim(k.sucursal), btrim(k.c2)) btrim(k.sucursal) AS sucursal, btrim(k.c2) AS cliente,
         nullif(btrim(k.c12), '') AS vendedor
    FROM kepler_ods.kdud k
   WHERE (btrim(k.sucursal), btrim(k.c2)) IN (SELECT sucursal, cliente FROM p)
   ORDER BY btrim(k.sucursal), btrim(k.c2)
)
SELECT d.sucursal, d.cliente, d.vendedor,
       (SELECT nullif(btrim(v.c3), '') FROM kepler_ods.kduv v
         WHERE btrim(v.sucursal) = d.sucursal AND btrim(v.c2) = d.vendedor LIMIT 1) AS vendedor_nombre
  FROM d`;

/**
 * `[CAU.8.3]` Los depósitos del banco que Bancos no ligó a nada (`recon_status = 'unmatched'`, que en prod coincide uno a uno con
 * «sin renglón en la conciliación»: 6,442 de 6,442 entradas, medido el 2026-12-21), de los importes que se buscan y en las fechas.
 * Usa el índice por estado. Params: `[tenant, importes[], desde, hasta]`.
 */
export const SQL_POSIBLES = `
SELECT a.alias AS cuenta, to_char(m.movement_date, 'YYYY-MM-DD') AS fecha, m.amount_in AS monto, nullif(btrim(m.concept), '') AS concepto
  FROM finance.bank_movements m
  JOIN finance.bank_accounts a ON a.id = m.bank_account_id
 WHERE m.tenant_id = ?::uuid AND m.recon_status = 'unmatched' AND m.deleted_at IS NULL
   AND m.amount_in = ANY(?::numeric[]) AND m.movement_date BETWEEN ?::date AND ?::date
 ORDER BY m.movement_date, a.alias`;

/**
 * `[CAU.8.6]` Los cobros que la Suite escribió en Kepler (la bitácora de `[CAU.1.3]`, sólo `escrito`) en esas sucursales y desde
 * esa fecha del depósito, con el posible duplicado de cada uno (`SQL_DUPLICADOS`, la misma regla que el control de Cartera).
 * Un cobro de la respuesta que no está aquí lo capturó una persona en Kepler. Params: `[tenant, sucursales[], desde]`.
 * ⚠️ La bitácora no se copia ni se reinterpreta: es la que escribe el motor del alta, la única puerta de la Suite a `U-A-7`.
 */
export const SQL_ESCRITOS = `
SELECT w.kepler_branch AS sucursal, w.kepler_folio AS folio, ${SQL_DUPLICADOS} AS duplicados
  FROM ${TABLA_ALTAS} w
 WHERE w.tenant_id = ?::uuid AND w.status = 'escrito' AND w.kepler_folio IS NOT NULL
   AND w.kepler_branch = ANY(?::text[]) AND w.deposit_date >= ?::date - 10`;
