/**
 * `[CPK.1.3]` Lo que hay hoy de UN producto en cada base de Kepler, leído del ODS (regla principal: nada se copia).
 * Las tres consultas reciben la clave exacta del producto: en prod las claves no traen espacios (medido el 2026-12-21:
 * 0 de 86,893 fichas, 0 de 88,181 renglones de lista, 0 de 357,734 tramos), así que se compara sin `btrim` y la
 * consulta usa la llave primaria. Medido ese día: ficha 0.2 ms, tramos 0.2 ms, lista 14 ms.
 *
 * Columnas (ficha `FASE_CPK` §2.9, decodificadas de las formas de Kepler):
 *  · `kdii`: c2 descripción · c8 proveedor de la ficha · c11/c80/c83 unidades · c81/c84 factores · c77/c78/c79 costos
 *    (c77 es TEXTO en el espejo) · c87/c88/c89 markups · c90/c91/c92 precios · c18 IVA · c19 IEPS (negativo = incluido).
 *  · `kdpv_prov_prod`: c1 proveedor · c2 producto · c4 costo de la unidad mayor · c5/c6 descuentos (c7, el tercero, no
 *    está en el ODS) · c8/c9/c10 totales por unidad.
 *  · `kdpv_prod_util`: c1 producto · c2 unidad · c3 nivel · c4 desde · c5 hasta · c6 markup · c7 precio.
 *
 * Todo sale como texto: el dinero viaja como decimal en texto hasta el armador (ley 2).
 * (Sin acentos graves aquí adentro: cierran el template literal.)
 */

export const FICHAS_DEL_PRODUCTO_SQL = `
SELECT i.sucursal AS s, i.c1 AS k, btrim(coalesce(i.c2, '')) AS descripcion, btrim(coalesce(i.c8, '')) AS prov,
       nullif(upper(btrim(i.c11)), '') AS u1, nullif(upper(btrim(i.c80)), '') AS u2, nullif(upper(btrim(i.c83)), '') AS u3,
       i.c81::text AS f2, i.c84::text AS f3,
       nullif(btrim(i.c77::text), '') AS k1, i.c78::text AS k2, i.c79::text AS k3,
       i.c87::text AS m1, i.c88::text AS m2, i.c89::text AS m3,
       i.c90::text AS p1, i.c91::text AS p2, i.c92::text AS p3,
       i.c18::text AS iva, i.c19::text AS ieps
  FROM kepler_ods.kdii i
 WHERE i.c1 = ?
 ORDER BY i.sucursal
`;

export const LISTA_DEL_PRODUCTO_SQL = `
SELECT p.sucursal AS s, btrim(p.c1) AS prov, p.c4::text AS costo, p.c5::text AS d1, p.c6::text AS d2,
       p.c8::text AS t1, p.c9::text AS t2, p.c10::text AS t3
  FROM kepler_ods.kdpv_prov_prod p
 WHERE p.c2 = ?
 ORDER BY p.sucursal, p.c1
`;

export const TRAMOS_DEL_PRODUCTO_SQL = `
SELECT t.sucursal AS s, upper(btrim(t.c2)) AS u, t.c3::text AS n, t.c4::text AS desde, t.c5::text AS hasta,
       t.c6::text AS m, t.c7::text AS p
  FROM kepler_ods.kdpv_prod_util t
 WHERE t.c1 = ?
 ORDER BY t.sucursal, upper(btrim(t.c2)), t.c3
`;

/** Las bases que deberían tener la ficha: un almacén vivo con código de dos dígitos (00 a 08, medido el 2026-12-21). */
export const SERVIDORES_ESPERADOS_SQL = `
SELECT DISTINCT w.kepler_code AS s
  FROM commercial.warehouses w
 WHERE w.deleted_at IS NULL AND w.kepler_code ~ '^[0-9]{2}$'
 ORDER BY 1
`;

/**
 * `[CPK.1.6]` El historial de precios de Kepler de UN producto en las bases del plan, posterior a un momento (la
 * propuesta), sólo los renglones que mueven el precio al centavo (la misma condición que la ficha de sucursales y el
 * índice parcial de la bitácora). La fecha (c1, a medianoche) y la hora (c2, texto) son hora local de México. Una hora
 * mal escrita no truena la consulta: el CASE la deja fuera antes de convertirla. Entra por la llave primaria
 * (sucursal, c1, c2, c3, c4): medido el 2026-12-23, 9 búsquedas y 43 ms sobre tres días.
 * Parámetros: las bases separadas por coma, la clave del producto y el momento dos veces (timestamptz). Sin signos de
 * interrogación en la expresión regular: knex los tomaría por parámetros.
 */
export const HISTORIAL_DEL_PRODUCTO_SQL = `
SELECT h.s, h.unidad, to_char(h.momento, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS en, h.c6, h.c7, h.c8, h.c9
  FROM (
    SELECT b.sucursal AS s, upper(btrim(b.c4)) AS unidad, b.c6::text AS c6, b.c7::text AS c7, b.c8::text AS c8, b.c9 AS c9,
           CASE WHEN btrim(b.c2) ~ '^[0-9]{1,2}:[0-9]{2}(:[0-9]{2}([.][0-9]+){0,1}){0,1}$'
                THEN b.c1::date + btrim(b.c2)::time END AS momento
      FROM kepler_ods.kdpv_bitacora_precios b
     WHERE b.sucursal = ANY(string_to_array(?, ','))
       AND b.c3 = ?
       AND b.c1 >= (?::timestamptz AT TIME ZONE 'America/Mexico_City')::date
       AND round(b.c6, 2) IS DISTINCT FROM round(b.c7, 2)
  ) h
 WHERE h.momento > (?::timestamptz AT TIME ZONE 'America/Mexico_City')
 ORDER BY 1, 2, 3
`;
