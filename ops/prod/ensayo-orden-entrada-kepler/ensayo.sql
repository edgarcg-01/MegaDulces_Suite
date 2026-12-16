-- [PQ.112.6] Ensayo de la orden de entrada X-A-40 contra el Kepler vivo de la 01, con ROLLBACK.
-- Convierte el vale X-A-37-1 :vale como lo hace Kepler (anexo R §3b, testigo vale 0001206 -> orden 0001068):
--   cabecera: c4 40 · c6 folio · c31 'Ord' · c37 37 · c39 folio del vale · c63 'XA4001-' · c69 hora; nace c43 N, c42 = c16
--   renglón:  c4 40 · c6 folio · c19 'A' · c20 37 · c21 serie del vale · c22 folio del vale · c23 renglón del vale · c24 = c9 · c26 = c13
--   kardex:   42 columnas del renglón y su cabecera; c17 = existencia antes (kdil c4 + c8 - c9); c30 'E'
--   el vale:  c43 F, c42 0, renglones c24 0
-- existencia y costo (anexo R §3g, sin reinicio): kdil c8 += cantidad, c6 = fecha; kdik c5 += cantidad, c8 += importe a costo, c16 = costo de esta entrada, c14 = fecha.
-- Si el último movimiento es de otro mes avisa REINICIO POSIBLE (regla NO MEDIDA). Controles negativos: kdik.c15 y kdil.c4 rebotan.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $ensayo$
DECLARE
  v_folio_vale text := '0001208';
  v record;
  n_ren int;
  antes text; maximo int; folio int; folio_txt text;
  cols text; vals text;
  r record;
  ins int;
  exist_prev double precision;
  neg text;
  il record; ik record; il2 record; ik2 record;
  upd int;
BEGIN
  -- 1. el vale, tomado
  SELECT * INTO v FROM md.kdm1
   WHERE c1 = '01' AND c2 = 'X' AND c3 = 'A' AND c4 = 37 AND c5 = 1 AND c6 = v_folio_vale FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'El vale % no existe en la 01', v_folio_vale; END IF;
  IF v.c43 NOT IN ('N') THEN RAISE EXCEPTION 'El vale % ya no está abierto (c43=%): alguien lo convirtió', v_folio_vale, v.c43; END IF;
  SELECT count(*) INTO n_ren FROM md.kdm2 WHERE c1 = '01' AND c2 = 'X' AND c3 = 'A' AND c4 = 37 AND c5 = 1 AND c6 = v_folio_vale;
  RAISE NOTICE 'VALE % · estado % · importe % · renglones % · proveedor % · concepto %', v.c6, v.c43, v.c16, n_ren, v.c10, v.c12;

  -- 2. el folio, del contador
  SELECT c4 INTO antes FROM md.sqliov WHERE c1 = 'KFXA4001.01' AND c2 = 0 AND c3 = 0 FOR UPDATE NOWAIT;
  IF antes IS NULL THEN RAISE EXCEPTION 'Sin contador KFXA4001.01 en sqliov'; END IF;
  SELECT coalesce(max(c6::int), 0) INTO maximo FROM md.kdm1
   WHERE c1 = '01' AND c2 = 'X' AND c3 = 'A' AND c4 = 40 AND c5 = 1 AND c6 ~ '^[0-9]+$';
  folio := greatest(btrim(antes)::int, maximo + 1);
  folio_txt := lpad(folio::text, 7, '0');
  UPDATE md.sqliov SET c4 = (folio + 1)::text WHERE c1 = 'KFXA4001.01' AND c2 = 0 AND c3 = 0;
  RAISE NOTICE 'FOLIO contador % · último % · folio % · contador nuevo %', antes, maximo, folio_txt, folio + 1;

  -- 3. la cabecera: copia del vale con las 7 columnas del testigo
  SELECT string_agg(quote_ident(a.attname), ',' ORDER BY a.attnum),
         string_agg(CASE a.attname
             WHEN 'c4'  THEN '40'
             WHEN 'c6'  THEN quote_literal(folio_txt)
             WHEN 'c31' THEN quote_literal('Ord')
             WHEN 'c36' THEN quote_literal('A')
             WHEN 'c37' THEN '37'
             WHEN 'c38' THEN 'v.c5'
             WHEN 'c39' THEN 'v.c6'
             WHEN 'c63' THEN quote_literal('XA4001-')
             WHEN 'c43' THEN quote_literal('N')
             WHEN 'c42' THEN 'v.c16'
             WHEN 'c68' THEN 'current_date'
             WHEN 'c69' THEN 'to_char(clock_timestamp(), ''HH24:MI'')'
             ELSE 'v.' || quote_ident(a.attname) END || '::' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum)
    INTO cols, vals
    FROM pg_attribute a WHERE a.attrelid = 'md.kdm1'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  EXECUTE format('INSERT INTO md.kdm1 (%s) SELECT %s FROM md.kdm1 v WHERE v.c1=''01'' AND v.c2=''X'' AND v.c3=''A'' AND v.c4=37 AND v.c5=1 AND v.c6=%L', cols, vals, v_folio_vale);
  GET DIAGNOSTICS ins = ROW_COUNT;
  RAISE NOTICE 'KDM1 insertadas %', ins;

  -- 4. los renglones
  SELECT string_agg(quote_ident(a.attname), ',' ORDER BY a.attnum),
         string_agg(CASE a.attname
             WHEN 'c4'  THEN '40'
             WHEN 'c6'  THEN quote_literal(folio_txt)
             WHEN 'c19' THEN quote_literal('A')
             WHEN 'c20' THEN '37'
             WHEN 'c21' THEN 'l.c5'
             WHEN 'c22' THEN 'l.c6'
             WHEN 'c23' THEN 'l.c7'
             WHEN 'c24' THEN 'l.c9'
             WHEN 'c26' THEN 'l.c13'
             ELSE 'l.' || quote_ident(a.attname) END || '::' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum)
    INTO cols, vals
    FROM pg_attribute a WHERE a.attrelid = 'md.kdm2'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  EXECUTE format('INSERT INTO md.kdm2 (%s) SELECT %s FROM md.kdm2 l WHERE l.c1=''01'' AND l.c2=''X'' AND l.c3=''A'' AND l.c4=37 AND l.c5=1 AND l.c6=%L', cols, vals, v_folio_vale);
  GET DIAGNOSTICS ins = ROW_COUNT;
  RAISE NOTICE 'KDM2 insertados %', ins;

  -- 5. el kardex, un renglón por renglón
  FOR r IN SELECT l.*, h.c9 AS h_fecha, h.c10 AS h_prov, h.c12 AS h_concepto
             FROM md.kdm2 l JOIN md.kdm1 h ON h.c1=l.c1 AND h.c2=l.c2 AND h.c3=l.c3 AND h.c4=l.c4 AND h.c5=l.c5 AND h.c6=l.c6
            WHERE l.c1='01' AND l.c2='X' AND l.c3='A' AND l.c4=40 AND l.c5=1 AND l.c6=folio_txt ORDER BY l.c7 LOOP
    SELECT coalesce(c4,0) + coalesce(c8,0) - coalesce(c9,0) INTO exist_prev
      FROM md.kdil WHERE btrim(c1::text) IN (r.c29::text, lpad(r.c29::text, 2, '0')) AND c3 = r.c8 LIMIT 1;
    INSERT INTO md.kdij (c1,c2,c3,c4,c5,c6,c7,c8,c9,c10,c11,c12,c13,c14,c15,c16,c17,c18,c19,c20,c21,c22,c23,c24,c25,c26,c27,c28,c29,c30,
                         c31,c32,c33,c34,c35,c36,c37,c38,c39,c40,c41)
    VALUES (r.c1, r.c29, r.c8, 'X', 'A', 40, 1, folio_txt, r.c7, r.h_fecha, r.c9, r.c11, r.c13, r.c13, r.h_prov, r.h_concepto,
            coalesce(exist_prev, 0), 0, r.c28, r.c36, r.c26, r.c26, '', '', 0, 0, 0, '', left(r.c7::text, 1), 'E',
            '', '', '', '', '', '', 'A', 37, r.c21, r.c22, r.c23);
    RAISE NOTICE 'KDIJ renglón % · sku % · % % · importe % · existencia antes % (kdil %)', r.c7, r.c8, r.c9, r.c11, r.c13, exist_prev,
      CASE WHEN exist_prev IS NULL THEN 'NO HALLADA' ELSE 'ok' END;

    -- 5b. existencia y costo (anexo R §3g, sin reinicio): acumulados crudos, costo de esta entrada, fecha de la última entrada
    SELECT * INTO il FROM md.kdil WHERE c3 = r.c8 AND c2 = r.c29 AND btrim(c1::text) IN (r.c29::text, lpad(r.c29::text, 2, '0'), r.c1::text);
    GET DIAGNOSTICS upd = ROW_COUNT;
    IF upd <> 1 THEN RAISE EXCEPTION 'kdil del sku % en el almacén %: % filas (se esperaba 1)', r.c8, r.c29, upd; END IF;
    SELECT * INTO ik FROM md.kdik WHERE c2 = r.c8 AND btrim(c1::text) = btrim(il.c1::text);
    GET DIAGNOSTICS upd = ROW_COUNT;
    IF upd <> 1 THEN RAISE EXCEPTION 'kdik del sku % (%): % filas (se esperaba 1)', r.c8, il.c1, upd; END IF;
    IF date_trunc('month', greatest(il.c6, il.c7, ik.c14)) <> date_trunc('month', r.h_fecha) THEN
      RAISE NOTICE 'REINICIO POSIBLE sku %: último movimiento % y la orden es del %: si Kepler reinicia los acumulados con el primer movimiento del periodo, esto NO lo reproduce (regla NO MEDIDA)', r.c8, greatest(il.c6, il.c7, ik.c14)::date, r.h_fecha::date;
    END IF;
    UPDATE md.kdil SET c8 = coalesce(c8, 0) + r.c9, c6 = r.h_fecha
     WHERE c3 = r.c8 AND c2 = il.c2 AND c1 = il.c1;
    UPDATE md.kdik SET c5 = coalesce(c5, 0) + r.c9, c8 = coalesce(c8, 0) + r.c26, c16 = r.c26 / nullif(r.c9, 0), c14 = r.h_fecha
     WHERE c2 = r.c8 AND c1 = ik.c1;
    SELECT * INTO il2 FROM md.kdil WHERE c3 = r.c8 AND c2 = il.c2 AND c1 = il.c1;
    SELECT * INTO ik2 FROM md.kdik WHERE c2 = r.c8 AND c1 = ik.c1;
    RAISE NOTICE 'EXISTENCIA sku % · antes % · después % · subió % (esperado %) · %', r.c8,
      il.c4 + il.c8 - il.c9, il2.c4 + il2.c8 - il2.c9, (il2.c4 + il2.c8 - il2.c9) - (il.c4 + il.c8 - il.c9), r.c9,
      CASE WHEN (il2.c4 + il2.c8 - il2.c9) - (il.c4 + il.c8 - il.c9) = r.c9 THEN 'cuadra' ELSE 'NO CUADRA' END;
    RAISE NOTICE 'COSTO sku % · entradas % -> % · valor entradas % -> % · costo % -> % · última entrada % -> %', r.c8,
      ik.c5, ik2.c5, ik.c8, ik2.c8, round(ik.c16::numeric, 4), round(ik2.c16::numeric, 4), ik.c14::date, ik2.c14::date;
  END LOOP;

  -- 6. el vale queda saldado
  UPDATE md.kdm1 SET c43 = 'F', c42 = 0 WHERE c1='01' AND c2='X' AND c3='A' AND c4=37 AND c5=1 AND c6=v_folio_vale;
  UPDATE md.kdm2 SET c24 = 0 WHERE c1='01' AND c2='X' AND c3='A' AND c4=37 AND c5=1 AND c6=v_folio_vale;

  -- 7. lectura de vuelta, dentro de la transacción
  FOR r IN SELECT c4, c6, c31, c36, c37, c38, c39, c43, c42, c16, c63, c68, c69 FROM md.kdm1
            WHERE c1='01' AND c2='X' AND c3='A' AND c5=1 AND ((c4=40 AND c6=folio_txt) OR (c4=37 AND c6=v_folio_vale)) LOOP
    RAISE NOTICE 'LEIDO kdm1 tipo % folio % · % · liga %-%-%-% · estado % · saldo % · importe % · % · % %', r.c4, r.c6, r.c31, r.c36, r.c37, r.c38, r.c39, r.c43, r.c42, r.c16, r.c63, r.c68, r.c69;
  END LOOP;
  SELECT count(*) INTO ins FROM md.kdij WHERE c4='X' AND c5='A' AND c6=40 AND c7=1 AND c8=folio_txt;
  RAISE NOTICE 'LEIDO kdij del folio %: %', folio_txt, ins;

  -- 8. controles negativos: lo que NO se dio tiene que rebotar por permiso
  --    (kdik.c15: no es la fecha de la última entrada; kdil.c4: el inicial, que sólo toca el reinicio)
  BEGIN
    UPDATE md.kdik SET c15 = c15 WHERE false;
    neg := 'PASÓ (el permiso SÍ existe)';
  EXCEPTION WHEN insufficient_privilege THEN neg := 'rebotó por permiso (esperado)';
  END;
  RAISE NOTICE 'CONTROL NEGATIVO kdik.c15: %', neg;
  BEGIN
    UPDATE md.kdil SET c4 = c4 WHERE false;
    neg := 'PASÓ (el permiso SÍ existe)';
  EXCEPTION WHEN insufficient_privilege THEN neg := 'rebotó por permiso (esperado)';
  END;
  RAISE NOTICE 'CONTROL NEGATIVO kdil.c4: %', neg;
  RAISE NOTICE 'FOLIO_ENSAYO=%', folio_txt;
END
$ensayo$;

ROLLBACK;
