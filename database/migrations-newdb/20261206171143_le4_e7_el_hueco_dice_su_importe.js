'use strict';
/**
 * `[LE4.E7]` — **El hallazgo de la cola decía $0.00 sobre un cobro que sí tiene importe.**
 *
 * ── Lo medido contra pg-prod, 2026-12-06 ────────────────────────────────────────────────────
 * `cashbook.vigila_hueco_externo` pasaba `0` como monto, literal. Los tres renglones que abrió en
 * prod **sí traen el importe en su payload**, y la bandeja los publicaba en cero:
 *
 * ```
 * 15926a26 | importe="6993.13"  | folio 0000023
 * 5175e081 | importe="20410.74" | folio 0000057
 * e758906d | importe="33925.23" | folio 0000050
 * ```
 *
 * Son **$61,329.10 con impuestos** —el importe cobrado al cliente, como lo manda Kepler— que la
 * bandeja dibujaba como cero. Eso es exactamente lo que la regla 11 del proyecto prohíbe: *lo que
 * no se pudo medir se DECLARA, nunca se dibuja como cero*. Acá sí se podía medir.
 *
 * ── La unidad, arbitrada y no supuesta ──────────────────────────────────────────────────────
 * `payload->>'importe'` es **texto, en PESOS con dos decimales**. El libro guarda **centavos**:
 * medido contra un cobro de la misma fuente ya asentado, `kepler:01-002|U-A-5|0000057|0011`
 * vale `amount_minor = 1020900`, o sea $10,209.00. El factor es **× 100**.
 *
 * ── Lo que NO se puede leer se declara, porque la columna no admite el hueco ─────────────────
 * `cashbook.findings.amount_minor` es **NOT NULL**, y `abrir_hallazgo` hace `coalesce(p, 0)`.
 * O sea que un importe ilegible SIEMPRE se va a guardar como 0 en la columna. Por eso el que
 * manda es el detalle: `medido: false` + `importe: 'NO MEDIDO'`. El cero de la columna no se
 * lee solo nunca.
 *
 * ── Dos trampas medidas antes de escribir esto ──────────────────────────────────────────────
 *  1. ⛔ `h.subject_ref::uuid` en el JOIN **revienta**: `subject_ref` guarda `SUSPENSO_MXN` para
 *     el detector de suspenso y cadena vacía para los 25 hallazgos de `permiso`. El planificador
 *     no garantiza filtrar por `source` antes de evaluar el cast. Se compara al revés:
 *     `q.id::text = h.subject_ref`, que nunca castea texto ajeno.
 *  2. ⛔ Un control que exija «ningún hallazgo en $0.00 con importe no nulo» **grita en falso**
 *     ante un payload cuyo `importe` es texto no numérico. El control usa la MISMA lectura que
 *     la corrección (con su `EXCEPTION`), y compara contra lo guardado.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const DETECTOR = `
-- ── D-4 · La cola de excepciones, ahora con su importe ────────────────────────────────────────
-- El monto sale del payload del renglón encolado, en pesos, y se guarda en centavos. Si no se
-- puede leer, el hallazgo lo DICE: 'medido' es false y el importe es 'NO MEDIDO'. El 0 que queda
-- en la columna no se lee solo nunca, porque la columna es NOT NULL y no tiene cómo faltar.
CREATE OR REPLACE FUNCTION cashbook.vigila_hueco_externo(p_horas integer DEFAULT 6,
  OUT universo bigint, OUT abiertos integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE v_t uuid := cashbook.current_tenant(); q record; v_minor bigint; v_detail jsonb;
BEGIN
  abiertos := 0;
  SELECT count(*) INTO universo FROM cashbook.external_queue WHERE tenant_id = v_t;

  FOR q IN
    SELECT id, source, event_ref, reason, created_at, payload,
           floor(extract(epoch FROM now() - created_at) / 3600)::bigint AS horas
      FROM cashbook.external_queue
     WHERE tenant_id = v_t AND state = 'pendiente'
       AND created_at <= now() - make_interval(hours => greatest(p_horas, 0))
  LOOP
    BEGIN
      v_minor := round((q.payload->>'importe')::numeric * 100)::bigint;
    EXCEPTION WHEN others THEN
      v_minor := NULL;
    END;

    v_detail := jsonb_build_object(
      'fuente', q.source, 'event_ref', q.event_ref, 'motivo', q.reason,
      'horas_en_cola', q.horas,
      'medido', v_minor IS NOT NULL,
      'importe', CASE WHEN v_minor IS NULL THEN 'NO MEDIDO'
                      ELSE to_char(v_minor / 100.0, 'FM999999999990.00') END,
      'impuestos', 'con impuestos (el importe cobrado, como lo manda Kepler)',
      'que', 'el libro se detuvo ante esto y la cola no tenia a quien avisarle');

    abiertos := abiertos + cashbook.abrir_hallazgo(
      'cashbook', 'hueco_externo', q.id::text, q.created_at::date, v_minor, v_detail);
  END LOOP;
END $fn$;
`;

/** Los que ya están abiertos con el cero mentiroso. */
const CORRIGE = `
DO $do$
DECLARE f record; v_minor bigint; v_n integer := 0; v_mudos integer := 0;
BEGIN
  FOR f IN
    SELECT h.id, h.amount_minor, q.payload
      FROM cashbook.findings h
      JOIN cashbook.external_queue q
        ON q.tenant_id = h.tenant_id AND q.id::text = h.subject_ref
     WHERE h.source = 'hueco_externo' AND h.state = 'abierto'
  LOOP
    BEGIN
      v_minor := round((f.payload->>'importe')::numeric * 100)::bigint;
    EXCEPTION WHEN others THEN
      v_minor := NULL;
    END;

    IF v_minor IS NULL THEN
      -- No se puede leer: NO se toca el monto, se DECLARA que no se midió.
      UPDATE cashbook.findings
         SET detail = detail || jsonb_build_object('medido', false, 'importe', 'NO MEDIDO'),
             updated_at = now()
       WHERE id = f.id AND coalesce((detail->>'medido')::boolean, true);
      v_mudos := v_mudos + 1;
      CONTINUE;
    END IF;

    CONTINUE WHEN v_minor = f.amount_minor;

    UPDATE cashbook.findings
       SET amount_minor = v_minor,
           detail = detail
                  || jsonb_build_object('medido', true)
                  || jsonb_build_object('importe', to_char(v_minor / 100.0, 'FM999999999990.00'))
                  || jsonb_build_object('impuestos', 'con impuestos (el importe cobrado, como lo manda Kepler)')
                  || jsonb_build_object('corregido', 'nacio en $0.00 por un cero literal del detector; 20261206171143'),
           updated_at = now()
     WHERE id = f.id;
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE '[LE4.E7] hallazgos de cola: % corregidos, % sin importe legible (declarados)', v_n, v_mudos;
END $do$;
`;

/**
 * ⭐ No se declara corregido: se cuenta, con la MISMA lectura que hace la corrección. Si un
 * hallazgo de cola abierto tiene un importe legible que no coincide con lo guardado, se grita.
 */
const CONTROL = `
DO $do$
DECLARE f record; v_minor bigint; v_mal integer := 0;
BEGIN
  FOR f IN
    SELECT h.id, h.amount_minor, q.payload
      FROM cashbook.findings h
      JOIN cashbook.external_queue q
        ON q.tenant_id = h.tenant_id AND q.id::text = h.subject_ref
     WHERE h.source = 'hueco_externo' AND h.state = 'abierto'
  LOOP
    BEGIN
      v_minor := round((f.payload->>'importe')::numeric * 100)::bigint;
    EXCEPTION WHEN others THEN
      v_minor := NULL;
    END;
    IF v_minor IS NOT NULL AND v_minor <> f.amount_minor THEN v_mal := v_mal + 1; END IF;
  END LOOP;
  IF v_mal > 0 THEN
    RAISE EXCEPTION '[LE4.E7] quedan % hallazgo(s) de cola cuyo monto no es el de su renglon', v_mal;
  END IF;
END $do$;
`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const { rows: [h] } = await knex.raw(
    `SELECT to_regprocedure('cashbook.vigila_hueco_externo(integer)') IS NOT NULL AS hay`);
  if (!h.hay) throw new Error('[LE4.E7] falta el detector (20261206145407): se aplica después.');

  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  await knex.raw(DETECTOR);
  await knex.raw(`REVOKE ALL ON FUNCTION cashbook.vigila_hueco_externo(integer) FROM PUBLIC`);
  await knex.raw(`RESET ROLE`);

  // La corrección se hace tenant por tenant: `findings` tiene FORCE RLS y su política exige
  // `app.tenant_id`. Que hoy el rol de la migración lo saltee es del entorno, no del diseño.
  const { rows: tenants } = await knex.raw(
    `SELECT DISTINCT tenant_id FROM cashbook.findings WHERE source = 'hueco_externo'`);
  for (const { tenant_id: t } of tenants) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
    await knex.raw(CORRIGE);
    await knex.raw(CONTROL);
  }
  await knex.raw(`SELECT set_config('app.tenant_id', '', true)`);
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  // Sólo vuelve el detector al cero literal. Los montos ya corregidos NO se vuelven a poner en
  // cero: eso sería reponer el número que miente.
  await knex.raw(DETECTOR.replace(
    "      'cashbook', 'hueco_externo', q.id::text, q.created_at::date, v_minor, v_detail);",
    "      'cashbook', 'hueco_externo', q.id::text, q.created_at::date, 0, v_detail);"));
  await knex.raw(`RESET ROLE`);
};
