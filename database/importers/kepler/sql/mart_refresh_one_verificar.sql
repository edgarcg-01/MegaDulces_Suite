-- `[OPS.IO.3]` Verificación de `mart._refresh_one` contra una sucursal REAL, con un testigo que NO
-- usa la huella: después de refrescar, la ventana de `mart.ventas` se compara FILA POR FILA
-- (`EXCEPT ALL` en los dos sentidos) contra la consulta de carga ORIGINAL de la sucursal, la de la
-- versión que reescribía la ventana entera. Si la huella dejara pasar una diferencia (una columna
-- fuera de la fórmula, una representación distinta), aquí aparece.
--
-- Escribe lo mismo que un refresco normal (la sucursal queda al día): no hay nada que deshacer.
-- Reintenta hasta 3 veces porque una venta que llega entre el refresco y la comparación es una
-- diferencia legítima; si tras 3 intentos no cuadra, ERROR (y `mart_refresh_one_aplicar.sql`, que lo
-- corre dentro de su transacción, no deja la función nueva).
--
-- Sucursal: `-v suc=md_06` (por omisión md_06, réplica local en `pgvector-md`: no toca la red de
-- una tienda).

\if :{?suc}
\else
  \set suc md_06
\endif
-- De sesión (false), no de transacción: así sirve igual corrido solo que dentro de `_aplicar`.
SELECT set_config('cons.verif_suc', :'suc', false) AS sucursal_verificada;

DO $do$
DECLARE
  v_suc text := current_setting('cons.verif_suc');
  v_cut date := current_date - 7;
  v_filas bigint; v_dif bigint; v_intento int;
  v_carga text;
BEGIN
  -- La consulta de carga ORIGINAL (la de antes de [OPS.IO.3], ventana entera): el testigo.
  v_carga := format($q$
    SELECT h.c1, h.c6, h.c9::date, h.c10, d.c8, d.c10, d.c11, d.c9::numeric, d.c12::numeric, d.c13::numeric, h.c4::int
    FROM md.kdm2 d JOIN md.kdm1 h ON h.c1=d.c1 AND h.c2=d.c2 AND h.c3=d.c3 AND h.c4=d.c4 AND h.c5=d.c5 AND h.c6=d.c6
    WHERE d.c2='U' AND d.c3='D' AND h.c4 IN (8,10,12) AND h.c9 >= %L
      AND d.c8 NOT IN ('00001','00002') AND btrim(d.c8) <> '' AND btrim(d.c10) <> ''
  $q$, v_cut);
  FOR v_intento IN 1..3 LOOP
    v_filas := mart._refresh_one(v_suc, 7);
    EXECUTE format($w$
      WITH r AS (SELECT * FROM dblink(%L, %L) AS t(
                   almacen text, folio text, fecha date, forma_pago text, sku text, producto text, unidad text,
                   cantidad numeric, precio_neto numeric, importe numeric, doctype int)),
           l AS (SELECT almacen, folio, fecha, forma_pago, sku, producto, unidad, cantidad, precio_neto, importe, doctype::int
                   FROM mart.ventas WHERE sucursal = %L AND fecha >= %L)
      SELECT (SELECT count(*) FROM (SELECT * FROM r EXCEPT ALL SELECT * FROM l) a)
           + (SELECT count(*) FROM (SELECT * FROM l EXCEPT ALL SELECT * FROM r) b) $w$,
      'srv_cons_' || v_suc, v_carga, v_suc, v_cut) INTO v_dif;
    RAISE NOTICE '[OPS.IO.3] intento %: _refresh_one(%) reescribió % filas; diferencias fila por fila contra la sucursal: %',
      v_intento, v_suc, v_filas, v_dif;
    IF v_dif = 0 THEN
      v_filas := mart._refresh_one(v_suc, 7);
      RAISE NOTICE '[OPS.IO.3] cuadra. Un segundo refresco inmediato reescribió % filas (0 salvo una venta en vuelo)', v_filas;
      RETURN;
    END IF;
  END LOOP;
  RAISE EXCEPTION '[OPS.IO.3] tras 3 intentos la ventana de % NO cuadra fila por fila con la sucursal (% diferencias)', v_suc, v_dif;
END $do$;
