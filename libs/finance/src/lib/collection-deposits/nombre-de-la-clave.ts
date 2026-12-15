/**
 * `[ALC.10.2f]` **El nombre de una clave de Kepler: el mismo cada vez.**
 *
 * Un depósito del banco no dice de qué sucursal es, así que el nombre del cliente declarado se busca
 * por la clave sola, y la misma clave vive en varias bases. Antes era `LIMIT 1` sin orden: Postgres
 * devolvía la ficha que encontrara primero. Medido en prod el 2026-12-08: **166 claves** tienen más de
 * un nombre entre bases, así que dos consultas iguales podían mostrar dos clientes distintos.
 *
 * La regla es la de `analytics.erp_customers` (`[ALC.10.2b]`): primero la ficha con nombre que no es
 * «NO USAR», luego la que tiene RFC (vacío cuenta como sin RFC: Kepler nunca lo deja nulo, 703 de
 * 24,647 fichas lo traen vacío), luego la sucursal menor. Sucursal + clave es única en `kdud`, así que
 * el orden no empata. Las «NO USAR» no se descartan: siguen validando que la clave existe.
 */
export const nombreDeLaClaveSql = (clave: string): string => `
  SELECT NULLIF(btrim(u.c3), '') AS nombre
    FROM kepler_ods.kdud u
   WHERE btrim(u.c2) = btrim(${clave})
   ORDER BY (NULLIF(btrim(u.c3), '') IS NULL),
            (u.c3 ILIKE 'NO USAR%' OR u.c3 ILIKE 'NO USUAR%'),
            (NULLIF(btrim(u.c10::text), '') IS NOT NULL) DESC,
            u.sucursal
   LIMIT 1`;
