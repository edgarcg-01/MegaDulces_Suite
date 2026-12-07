-- `[OPS.IO.3]` mart._refresh_one: de la sucursal que cambió, reescribe SÓLO los días que cambiaron.
--
-- ── QUÉ PASABA ────────────────────────────────────────────────────────────────────────────────
-- `refresh_si_cambio(7)` corre cada 2 min (`ops/vl/crontab.feeds`) y, por cada sucursal cuyo
-- marcador cambió (una venta nueva basta), `_refresh_one` borraba y volvía a insertar la ventana
-- ENTERA de 8 días (`fecha >= current_date - 7`). Una venta de hoy reescribía la semana.
-- Medido en prod (`pgvector-md`, base `kepler_consolidado`, 2026-12-07, sólo lectura):
--   · `mart.ventas`: 274.1 M inserts y 274.0 M deletes acumulados para 3.3 M filas vivas; en 7
--     días, 275.8 M de cada uno (~55 mil filas por corrida). La tabla pesa 10 GB por esa rotación.
--   · ~32 GB de WAL al día en `pgvector-md`, que van al disco de `md` (el cuello medido: PSI io
--     `full` ~8 %) y a los respaldos.
--   · La ventana de 8 días de las 8 sucursales son 145 mil filas; las de HOY, ~5 mil.
--
-- ── LO QUE SE MIDIÓ ANTES DE ESCRIBIR ESTO ───────────────────────────────────────────────────
-- Huella por (sucursal, día) calculada en la sucursal (por dblink) contra la misma huella sobre lo
-- que `mart.ventas` ya guarda (escrito por la versión anterior): **56 de 56 días pasados iguales**
-- en las 8 sucursales con venta, y los únicos distintos fueron los de HOY, donde entraron ventas
-- después del último refresco. La consulta de huellas de las 9 sucursales tardó 4.5 s.
-- O sea: la huella reproduce exacto lo que el transporte de dblink escribe, y casi todo lo que se
-- reescribía cada 2 min ya era idéntico.
--
-- ── QUÉ HACE ──────────────────────────────────────────────────────────────────────────────────
--   1. Huella por día de la ventana, en la sucursal y en `mart.ventas`, con la MISMA fórmula:
--      `count(*)` y la suma de los primeros 60 bits del md5 de cada renglón. La suma no depende del
--      orden (ni de la intercalación de cada servidor); el renglón se arma con `format('%L|…')`,
--      que usa la salida de cada tipo (lo mismo que viaja por dblink) y distingue NULL de '';
--      `convert_to(…, 'UTF8')` hace que la codificación del servidor no cambie los bytes.
--   2. Los días cuya huella difiere (o que existen de un solo lado) se borran y se vuelven a traer.
--      Los demás no se tocan: cero escritura, cero WAL.
-- El universo de la ventana (FROM/WHERE) es UNO solo para la huella y para la carga: si divergieran,
-- la huella compararía otra cosa.
--
-- ⛔ La cobertura NO cambia: cada refresco sigue verificando los 8 días contra la sucursal (una
-- corrección en un día viejo se ve igual que antes). Sólo deja de reescribir lo idéntico. Por eso
-- esto NO es un barrido nocturno ni una ventana más corta: «ningún cron» (Edgar, 2026-11-10).
-- ⚠️ Lo que NO cambia y sigue igual que antes: el marcador de `refresh_si_cambio` (conteo de
-- cabeceras) no ve una edición sin cabecera nueva; la ve la siguiente venta de esa sucursal.
--
-- Firma y retorno idénticos a la versión anterior (`(p_db text, p_days integer) → bigint`, filas
-- insertadas): `refresh_si_cambio` y `refresh-consolidado.js` no cambian. El número que reporta el
-- latido (`consolidado_refresh`, `rows`) pasa a ser lo que de verdad se reescribió.
--
-- Este archivo SÓLO define la función (sin BEGIN/COMMIT): lo incluyen `mart_refresh_si_cambio.sql`
-- (`\ir`) y `mart_refresh_one_aplicar.sql`, que es como se aplica este cambio solo, sin credenciales.

CREATE OR REPLACE FUNCTION mart._refresh_one(p_db text, p_days integer)
 RETURNS bigint
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_filas bigint; v_cut date := current_date - p_days;
  v_srv text; v_desde text; v_dias date[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM dim.sucursales WHERE db = p_db) THEN
    RAISE EXCEPTION 'sucursal desconocida: %', p_db;
  END IF;
  -- [CANON.5.11] servidor dblink_fdw con timeout/keepalives; la credencial vive en su USER MAPPING
  v_srv := 'srv_cons_' || p_db;
  -- [OPS.IO.3] el universo de la ventana, UNO para la huella y para la carga
  v_desde := format($q$
    FROM md.kdm2 d JOIN md.kdm1 h ON h.c1=d.c1 AND h.c2=d.c2 AND h.c3=d.c3 AND h.c4=d.c4 AND h.c5=d.c5 AND h.c6=d.c6
    WHERE d.c2='U' AND d.c3='D' AND h.c4 IN (8,10,12) AND h.c9 >= %L
      AND d.c8 NOT IN ('00001','00002') AND btrim(d.c8) <> '' AND btrim(d.c10) <> ''
  $q$, v_cut);

  -- [OPS.IO.3] 1. los días que difieren: huella de la sucursal contra huella local, día por día
  WITH remoto AS (
    SELECT * FROM dblink(v_srv,
      $r$SELECT h.c9::date, count(*),
             sum(('x' || substr(md5(convert_to(format('%L|%L|%L|%L|%L|%L|%L|%L|%L|%L',
                 h.c1, h.c6, h.c10, d.c8, d.c10, d.c11, d.c9::numeric, d.c12::numeric, d.c13::numeric, h.c4::int),
               'UTF8')), 1, 15))::bit(60)::bigint) $r$ || v_desde || ' GROUP BY 1')
      AS t(fecha date, n bigint, huella numeric)
  ), local_ AS (
    SELECT v.fecha, count(*) AS n,
           sum(('x' || substr(md5(convert_to(format('%L|%L|%L|%L|%L|%L|%L|%L|%L|%L',
               v.almacen, v.folio, v.forma_pago, v.sku, v.producto, v.unidad, v.cantidad, v.precio_neto, v.importe, v.doctype),
             'UTF8')), 1, 15))::bit(60)::bigint) AS huella
      FROM mart.ventas v
     WHERE v.sucursal = p_db AND v.fecha >= v_cut
     GROUP BY v.fecha
  )
  SELECT array_agg(coalesce(r.fecha, l.fecha)) INTO v_dias
    FROM remoto r FULL JOIN local_ l ON l.fecha = r.fecha
   WHERE r.n IS DISTINCT FROM l.n OR r.huella IS DISTINCT FROM l.huella;

  IF v_dias IS NULL THEN
    RETURN 0;  -- la ventana entera ya es idéntica a la sucursal: nada que escribir
  END IF;

  -- 2. sólo esos días: DELETE + INSERT (lo que antes se hacía con la ventana entera)
  DELETE FROM mart.ventas WHERE sucursal = p_db AND fecha = ANY (v_dias);
  -- Lista de columnas EXPLÍCITA (K.3): el `SELECT %L, t.*` posicional se rompía al agregar
  -- `doctype`, y peor, un día una columna nueva en otro orden lo habría desalineado en silencio.
  EXECUTE format($i$ INSERT INTO mart.ventas
      (sucursal, almacen, folio, fecha, forma_pago, sku, producto, unidad, cantidad, precio_neto, importe, doctype)
      SELECT %L, t.* FROM dblink(%L,%L) AS t(
      almacen text, folio text, fecha date, forma_pago text, sku text, producto text, unidad text,
      cantidad numeric, precio_neto numeric, importe numeric, doctype int) $i$, p_db, v_srv,
      'SELECT h.c1, h.c6, h.c9::date, h.c10, d.c8, d.c10, d.c11, d.c9::numeric, d.c12::numeric, d.c13::numeric, h.c4::int '
      || v_desde || format(' AND h.c9::date = ANY (%L::date[])', v_dias));
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  RETURN v_filas;
END; $function$;
