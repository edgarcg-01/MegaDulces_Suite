'use strict';
/**
 * `[LE4.E7]` — **Los cinco controles que ya existían, con destinatario.**
 *
 * El módulo de caja no sufre de falta de controles: sufre de controles cuyo rojo no le llega a
 * nadie. Esta migración no inventa detectores nuevos; le pone **dueño derivado y bandeja** a los
 * que ya estaban construidos, y agrega lo único que faltaba de estructura para que un hallazgo no
 * se duplique cada vez que se mira.
 *
 * ── Lo medido antes, sólo lectura contra pg-prod, 2026-12-06 ────────────────────────────────
 *  · `cashbook.verify_chain()` EXISTE, la cadena está **íntegra (0 problemas en 960 asientos)** y
 *    **ningún código de producción la llama**. Es la primera vez que se corre.
 *  · `cashbook.findings`: **25 abiertos, los 25 sin dueño** (`owner_user` nulo en 25 de 25), todos
 *    de `source = 'permiso'`. Por eso el índice de unicidad de abajo se limita a los que traen
 *    `subject_ref`: sobre los 25 de hoy chocaría, y **no se les inventa una identidad** que nadie
 *    midió.
 *  · `cashbook.external_queue`: **3 renglones `pendiente` desde el 5-dic** (cobros con fecha
 *    futura). Están en la cola correcta y **nadie los está mirando**.
 *  · `cashbook.business_days`: **1 fila**, la del 27-oct, `abierta` desde hace 40 días.
 *  · El ruteo no hay que inventarlo: `identity.position_responsibilities` ya declara
 *    `finanzas.hallazgos` (principal `jefe_finanzas`, 3 usuarios vivos) y `finanzas.caja`
 *    (principal `tesoreria`). El dueño se **deriva** de ahí, no se asigna a mano.
 *
 * ── Qué NO hace, a propósito ────────────────────────────────────────────────────────────────
 * ⛔ **No pone ningún disparador sobre `cashbook.entries`.** Ése es el camino caliente del libro de
 *    efectivo de la empresa, y meterle un detector sin haberlo podido ejercer contra una base real
 *    desde esta máquina sería cambiar el riesgo de lugar, no reducirlo. Los detectores se enganchan
 *    a `close_day` —un acto deliberado, que ya exige dos personas— y a la cola de excepciones, y
 *    quedan llamables con `cashbook.vigilar()`. Engancharlos a cada asiento es el paso siguiente,
 *    cuando E1 haga que la jornada cierre todos los días.
 * ⛔ No crea crons. La detección viaja con el hecho (anexo §4.4).
 *
 * ── El universo, y por qué cada detector lo reporta ──────────────────────────────────────────
 * ⭐ `cashbook.vigilar()` devuelve, por detector, **cuántas filas miró** además de cuántos hallazgos
 *    abrió. Un detector que mira 0 filas **no está diciendo que todo está bien**: está diciendo que
 *    no vio nada. Cero por defecto y cero medido se ven igual, y ésa es la trampa que esta fase ya
 *    pagó una vez.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE_HALLAZGOS = 'finanzas.hallazgos';
const CLAVE_CAJA = 'finanzas.caja';

/** Los cinco detectores, como DATO. El catálogo es la tabla, no un `switch` (ADR-056). */
const RUTEO = [
  { scope: 'cashbook', source: 'cadena_rota', owner_role: CLAVE_HALLAZGOS, sla_days: 0 },
  { scope: 'cashbook', source: 'sin_autorizacion', owner_role: CLAVE_HALLAZGOS, sla_days: 1 },
  { scope: 'cashbook', source: 'reverso_de_jornada_cerrada', owner_role: CLAVE_HALLAZGOS, sla_days: 2 },
  { scope: 'cashbook', source: 'hueco_externo', owner_role: CLAVE_CAJA, sla_days: 1 },
  { scope: 'cashbook', source: 'suspenso_con_saldo', owner_role: CLAVE_CAJA, sla_days: 3 },
];

const ESTRUCTURA = `
-- ── La bandeja: alcance y sujeto, para que un hallazgo tenga identidad ────────────────────────
ALTER TABLE cashbook.findings
  ADD COLUMN IF NOT EXISTS scope       text NOT NULL DEFAULT 'cashbook',
  ADD COLUMN IF NOT EXISTS subject_ref text;

-- ⭐ Sólo sobre los que traen sujeto: los 25 hallazgos de permiso que ya existen no lo tienen, y
--    inventárselo sería afirmar algo que nadie midió.
CREATE UNIQUE INDEX IF NOT EXISTS ux_cashbook_hallazgo_vivo
  ON cashbook.findings (tenant_id, scope, source, subject_ref)
  WHERE state = 'abierto' AND subject_ref IS NOT NULL;

-- ── El ruteo: un ROL, nunca una persona. La gente rota; un hallazgo huérfano por una baja es
--    exactamente el fallo que se quiere evitar. ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cashbook.finding_routing (
  tenant_id   uuid NOT NULL,
  scope       text NOT NULL,
  source      text NOT NULL,
  owner_role  text NOT NULL,
  sla_days    integer NOT NULL DEFAULT 3 CHECK (sla_days >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid,
  PRIMARY KEY (tenant_id, scope, source)
);
`;

/**
 * ⛔ `dueno_de` va APARTE y **no** bajo `SET LOCAL ROLE cashbook_owner`, a propósito.
 *
 * Medido contra pg-prod el 2026-12-06:
 *   has_table_privilege('cashbook_owner','identity.users','SELECT')                   → **false**
 *   has_table_privilege('cashbook_owner','identity.position_responsibilities','SELECT') → **false**
 *
 * Una SECURITY DEFINER de `cashbook_owner` que leyera `identity` daría `permission denied` —y como
 * la cadena es `close_day → vigilar → abrir_hallazgo → dueno_de`, **la jornada no se podría
 * cerrar**. El módulo ya resolvió esto antes: `cashbook._firma_de_caja` y `_firma_del_puesto` son
 * las dos únicas SECURITY DEFINER de `cashbook` que leen `identity`, y las dos tienen
 * `owner = postgres`. Ésta sigue ese mismo camino.
 *
 * Por correr con el rol de la migración, **se salta RLS**: por eso filtra `tenant_id` a mano en
 * las tres tablas, y no acepta nada que no sean dos textos comparados en un `WHERE`.
 */
const DUENO_DE = `
-- Del ruteo sale una responsabilidad (p. ej. 'finanzas.hallazgos'); de ahí, el puesto principal;
-- de ahí, un usuario VIVO. Los filtros de vida son los mismos que ya usa cashbook._firma_de_caja:
-- sin ellos se le rutearía un hallazgo a alguien dado de baja o a un usuario externo.
CREATE OR REPLACE FUNCTION cashbook.dueno_de(p_scope text, p_source text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE v_t uuid := cashbook.current_tenant(); v_role text; v_user uuid;
BEGIN
  SELECT owner_role INTO v_role FROM cashbook.finding_routing
   WHERE tenant_id = v_t AND scope = p_scope AND source = p_source;
  IF v_role IS NULL THEN RETURN NULL; END IF;

  SELECT u.id INTO v_user
    FROM identity.position_responsibilities pr
    JOIN identity.users u ON u.tenant_id = pr.tenant_id AND u.position_code = pr.position_code
   WHERE pr.tenant_id = v_t AND pr.responsibility_key = v_role AND pr.deleted_at IS NULL
     AND u.deleted_at IS NULL AND coalesce(u.activo, false)
     AND coalesce(u.kind, 'interno') = 'interno'
   ORDER BY pr.es_principal DESC, u.id
   LIMIT 1;
  RETURN v_user;
END $fn$;
`;
const FUNCIONES = `
-- ── El dueño se DERIVA ────────────────────────────────────────────────────────────────────────

-- ── Abrir un hallazgo: una sola puerta, con dueño derivado e idempotencia real ────────────────
-- Devuelve 1 si lo abrió, 0 si ya estaba vivo. El ON CONFLICT descansa en el índice de arriba:
-- la idempotencia es del índice, no de un SELECT previo que dos sesiones pueden ganar a la vez.
CREATE OR REPLACE FUNCTION cashbook.abrir_hallazgo(
  p_scope text, p_source text, p_subject text, p_date date, p_amount_minor bigint,
  p_detail jsonb, p_account uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE v_t uuid := cashbook.current_tenant(); v_owner uuid; v_n integer; v_detail jsonb;
BEGIN
  IF p_subject IS NULL OR btrim(p_subject) = '' THEN
    PERFORM cashbook._falla('cashbook_hallazgo_sin_sujeto', 'un hallazgo sin sujeto no se puede cerrar ni repetir');
  END IF;
  -- Un detector sin renglón en el catálogo es un error de programación, no un hallazgo: se grita.
  IF NOT EXISTS (SELECT 1 FROM cashbook.finding_routing
                  WHERE tenant_id = v_t AND scope = p_scope AND source = p_source) THEN
    PERFORM cashbook._falla('cashbook_detector_sin_ruteo', p_scope || '/' || p_source);
  END IF;
  v_owner := cashbook.dueno_de(p_scope, p_source);
  v_detail := coalesce(p_detail, '{}'::jsonb);
  -- ⭐ Hay ruteo pero no resuelve a nadie vivo: el hallazgo se abre IGUAL y lo dice. Es la falla
  --    que esta fase existe para arreglar (25 de 25 hallazgos de hoy están sin dueño); dejarla
  --    pasar en silencio sería reproducirla con código nuevo.
  IF v_owner IS NULL THEN
    v_detail := v_detail || jsonb_build_object('sin_destinatario', true, 'ruteo', p_scope || '/' || p_source);
  END IF;

  INSERT INTO cashbook.findings (tenant_id, scope, source, subject_ref, account_id, business_date,
                                 amount_minor, detail, owner_user, state, created_by)
  VALUES (v_t, p_scope, p_source, p_subject, p_account, p_date,
          coalesce(p_amount_minor, 0), v_detail, v_owner, 'abierto', v_owner)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $fn$;

-- ── D-1 · La cadena de hashes ─────────────────────────────────────────────────────────────────
-- Existía y nadie la corría. Reescribir un asiento rompe el eslabón; esto lo convierte en bandeja.
CREATE OR REPLACE FUNCTION cashbook.vigila_cadena(OUT universo bigint, OUT abiertos integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE v_t uuid := cashbook.current_tenant(); p record;
BEGIN
  abiertos := 0;
  SELECT count(*) INTO universo FROM cashbook.entries WHERE tenant_id = v_t;
  FOR p IN SELECT seq, problema FROM cashbook.verify_chain() LOOP
    abiertos := abiertos + cashbook.abrir_hallazgo(
      'cashbook', 'cadena_rota', coalesce(p.seq::text, 'sin-seq'), current_date, 0,
      jsonb_build_object('seq', p.seq, 'problema', p.problema,
                         'que', 'el libro no coincide con su propia cadena de hashes'));
  END LOOP;
END $fn$;

-- ── D-2 · Autorizado por alguien distinto, cuando la regla lo pide ────────────────────────────
-- El CHECK ya impide que quien crea autorice. Lo que faltaba es ver lo que DEBIÓ autorizarse y no
-- se autorizó: un asiento por encima del umbral de su tipo, sin firma.
CREATE OR REPLACE FUNCTION cashbook.vigila_autorizacion(OUT universo bigint, OUT abiertos integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE v_t uuid := cashbook.current_tenant(); e record;
BEGIN
  abiertos := 0;
  SELECT count(*) INTO universo
    FROM cashbook.entries en JOIN cashbook.authorization_rules r
      ON r.tenant_id = en.tenant_id AND r.event_kind = en.event_kind
   WHERE en.tenant_id = v_t;

  FOR e IN
    SELECT en.id, en.seq, en.business_date, en.event_kind, r.threshold_minor,
           (SELECT max(abs(l.amount_minor)) FROM cashbook.entry_lines l WHERE l.entry_id = en.id) AS bruto
      FROM cashbook.entries en JOIN cashbook.authorization_rules r
        ON r.tenant_id = en.tenant_id AND r.event_kind = en.event_kind
     WHERE en.tenant_id = v_t AND en.authorized_by IS NULL AND en.reverses_entry_id IS NULL
  LOOP
    CONTINUE WHEN e.bruto IS NULL OR e.bruto < e.threshold_minor;
    abiertos := abiertos + cashbook.abrir_hallazgo(
      'cashbook', 'sin_autorizacion', e.seq::text, e.business_date, e.bruto,
      jsonb_build_object('seq', e.seq, 'event_kind', e.event_kind,
                         'umbral_minor', e.threshold_minor::text, 'bruto_minor', e.bruto::text,
                         'que', 'pasó el umbral de su tipo y nadie lo autorizó'));
  END LOOP;
END $fn$;

-- ── D-3 · Un reverso sobre una jornada ya cerrada ─────────────────────────────────────────────
-- El reverso es la forma correcta de corregir (nunca se borra). Lo que no es normal es reversar
-- algo de un día que ya se selló: eso cambia un número que alguien ya firmó.
CREATE OR REPLACE FUNCTION cashbook.vigila_reverso(OUT universo bigint, OUT abiertos integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE v_t uuid := cashbook.current_tenant(); e record;
BEGIN
  abiertos := 0;
  SELECT count(*) INTO universo FROM cashbook.entries
   WHERE tenant_id = v_t AND reverses_entry_id IS NOT NULL;

  FOR e IN
    SELECT r.seq, r.business_date, o.seq AS seq_original, o.business_date AS fecha_original,
           (SELECT max(abs(l.amount_minor)) FROM cashbook.entry_lines l WHERE l.entry_id = r.id) AS bruto
      FROM cashbook.entries r
      JOIN cashbook.entries o ON o.id = r.reverses_entry_id AND o.tenant_id = r.tenant_id
      JOIN cashbook.business_days d ON d.tenant_id = r.tenant_id AND d.business_date = o.business_date
     WHERE r.tenant_id = v_t AND r.reverses_entry_id IS NOT NULL AND d.state = 'cerrada'
  LOOP
    abiertos := abiertos + cashbook.abrir_hallazgo(
      'cashbook', 'reverso_de_jornada_cerrada', e.seq::text, e.business_date, coalesce(e.bruto, 0),
      jsonb_build_object('seq', e.seq, 'seq_original', e.seq_original,
                         'fecha_original', e.fecha_original,
                         'que', 'reversa un asiento de una jornada ya sellada'));
  END LOOP;
END $fn$;

-- ── D-4 · Lo que quedó en la cola de excepciones ──────────────────────────────────────────────
-- El carril ya detiene el libro ante un hueco y lo encola. Lo que faltaba es que la cola tuviera
-- destinatario: medido hoy, 3 renglones llevan ahí desde el 5-dic sin que nadie los mire.
CREATE OR REPLACE FUNCTION cashbook.vigila_hueco_externo(p_horas integer DEFAULT 6,
  OUT universo bigint, OUT abiertos integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE v_t uuid := cashbook.current_tenant(); q record;
BEGIN
  abiertos := 0;
  SELECT count(*) INTO universo FROM cashbook.external_queue WHERE tenant_id = v_t;

  FOR q IN
    SELECT id, source, event_ref, reason, created_at,
           floor(extract(epoch FROM now() - created_at) / 3600)::bigint AS horas
      FROM cashbook.external_queue
     WHERE tenant_id = v_t AND state = 'pendiente'
       AND created_at <= now() - make_interval(hours => greatest(p_horas, 0))
  LOOP
    abiertos := abiertos + cashbook.abrir_hallazgo(
      'cashbook', 'hueco_externo', q.id::text, q.created_at::date, 0,
      jsonb_build_object('fuente', q.source, 'event_ref', q.event_ref, 'motivo', q.reason,
                         'horas_en_cola', q.horas,
                         'que', 'el libro se detuvo ante esto y la cola no tenía a quién avisarle'));
  END LOOP;
END $fn$;

-- ── D-5 · Suspenso: no el saldo, los DÍAS ─────────────────────────────────────────────────────
-- Suspenso es, literalmente, dinero que salió y nadie dijo a dónde. Un saldo no alarma a nadie;
-- un saldo con edad sí.
CREATE OR REPLACE FUNCTION cashbook.vigila_suspenso(p_dias integer DEFAULT 1,
  OUT universo bigint, OUT abiertos integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE v_t uuid := cashbook.current_tenant(); s record;
BEGIN
  abiertos := 0;
  SELECT count(*) INTO universo FROM cashbook.v_saldos
   WHERE tenant_id = v_t AND code LIKE 'SUSPENSO%';

  -- ⛔ desde NO es el primer movimiento de la historia de la cuenta. Si lo fuera, una cuenta que
  --    ya se limpió y se volvió a ensuciar seguiría contando días desde el primer asiento de su
  --    vida, y publicaríamos una edad falsa. Es el primer movimiento DESPUÉS de la última vez que
  --    el saldo acumulado pasó por cero — la edad real de este saldo.
  FOR s IN
    WITH acum AS (
      SELECT l.account_id, en.business_date, en.seq,
             sum(l.amount_minor) OVER (PARTITION BY l.account_id ORDER BY en.seq) AS saldo
        FROM cashbook.entry_lines l
        JOIN cashbook.entries en ON en.id = l.entry_id
        JOIN cashbook.v_saldos v2 ON v2.account_id = l.account_id
       WHERE v2.tenant_id = v_t AND v2.code LIKE 'SUSPENSO%'
    ), limpia AS (
      SELECT account_id, max(seq) AS seq_cero FROM acum WHERE saldo = 0 GROUP BY account_id
    )
    SELECT v.account_id, v.code, v.balance_minor,
           (SELECT min(a.business_date) FROM acum a
             WHERE a.account_id = v.account_id
               AND a.seq > coalesce((SELECT c.seq_cero FROM limpia c
                                      WHERE c.account_id = v.account_id), 0)) AS desde
      FROM cashbook.v_saldos v
     WHERE v.tenant_id = v_t AND v.code LIKE 'SUSPENSO%' AND v.balance_minor <> 0
  LOOP
    CONTINUE WHEN s.desde IS NULL OR (current_date - s.desde) < greatest(p_dias, 0);
    abiertos := abiertos + cashbook.abrir_hallazgo(
      'cashbook', 'suspenso_con_saldo', s.code, s.desde, abs(s.balance_minor),
      jsonb_build_object('cuenta', s.code, 'saldo_minor', s.balance_minor::text,
                         'desde', s.desde, 'dias', current_date - s.desde,
                         'desde_que', 'el primer movimiento después de la última vez que la cuenta quedó en cero',
                         'que', 'salió dinero y nadie dijo a dónde'),
      s.account_id);
  END LOOP;
END $fn$;

-- ── El pase completo ──────────────────────────────────────────────────────────────────────────
-- ⭐ Devuelve el UNIVERSO además de los hallazgos: un detector que miró 0 filas no está diciendo
--    que todo esté bien, está diciendo que no vio nada. La compuerta lee justamente esto.
CREATE OR REPLACE FUNCTION cashbook.vigilar()
RETURNS TABLE (detector text, universo bigint, abiertos integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM cashbook.vigila_cadena();
  detector := 'cadena_rota'; universo := r.universo; abiertos := r.abiertos; RETURN NEXT;
  SELECT * INTO r FROM cashbook.vigila_autorizacion();
  detector := 'sin_autorizacion'; universo := r.universo; abiertos := r.abiertos; RETURN NEXT;
  SELECT * INTO r FROM cashbook.vigila_reverso();
  detector := 'reverso_de_jornada_cerrada'; universo := r.universo; abiertos := r.abiertos; RETURN NEXT;
  SELECT * INTO r FROM cashbook.vigila_hueco_externo();
  detector := 'hueco_externo'; universo := r.universo; abiertos := r.abiertos; RETURN NEXT;
  SELECT * INTO r FROM cashbook.vigila_suspenso();
  detector := 'suspenso_con_saldo'; universo := r.universo; abiertos := r.abiertos; RETURN NEXT;
END $fn$;
`;

/**
 * `close_day` con la vigilancia adentro. El pase viaja **dentro de la transacción del cierre**:
 * un vigilante que pasa cada hora deja 59 minutos de hueco; una invariante evaluada en el acto no
 * deja ninguno. Y no hay cron que mantener.
 *
 * ⚠️ Se reescribe **entera** porque `CREATE OR REPLACE` no sabe parchar: el cuerpo de abajo es el
 * vigente (20261027120749) más la última línea.
 */
const CLOSE_DAY = `
CREATE OR REPLACE FUNCTION cashbook.close_day(p_date date, p_user uuid, p_employee uuid, p_auth uuid, p_auth_employee uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cashbook, pg_temp AS $fn$
DECLARE v_t uuid := cashbook._tenant(); c record;
BEGIN
  IF p_user IS NULL OR p_auth IS NULL THEN PERFORM cashbook._falla('cashbook_cierre_completo', 'cierra una persona y autoriza otra'); END IF;
  INSERT INTO cashbook.seq_counters (tenant_id) VALUES (v_t) ON CONFLICT (tenant_id) DO NOTHING;
  SELECT last_seq, last_hash INTO c FROM cashbook.seq_counters WHERE tenant_id = v_t FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM cashbook.business_days WHERE tenant_id = v_t AND business_date = p_date AND state = 'abierta') THEN
    PERFORM cashbook._falla('cashbook_sin_jornada_abierta', p_date || ' no es la jornada abierta');
  END IF;
  UPDATE cashbook.business_days
     SET state = 'cerrada', closed_at = clock_timestamp(), closed_by = p_user, closed_by_employee = p_employee,
         authorized_by = p_auth, authorized_by_employee = p_auth_employee, closing_seq = c.last_seq,
         closing_hash = c.last_hash, updated_at = clock_timestamp(), updated_by = p_user
   WHERE tenant_id = v_t AND business_date = p_date;
  -- [LE4.E7] El cierre mira los cinco controles antes de soltar la transacción.
  PERFORM 1 FROM cashbook.vigilar();
END $fn$;
`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const { rows: [h] } = await knex.raw(
    `SELECT to_regprocedure('cashbook.verify_chain()') IS NOT NULL AS hay`);
  if (!h.hay) throw new Error('[LE4.E7] falta el libro (20261027111930): se aplica después.');

  // ⭐ La prueba negativa de la precondición de arriba: `dueno_de` deriva el destinatario de
  //    `identity`, y si el rol que aplica esta migración no puede leerla, la función nacería rota
  //    y el rojo saldría recién adentro de `close_day` —con la jornada trabada—. Se para acá.
  const { rows: [idn] } = await knex.raw(
    `SELECT has_table_privilege(current_user, 'identity.position_responsibilities', 'SELECT')
        AND has_table_privilege(current_user, 'identity.users', 'SELECT') AS hay`);
  if (!idn.hay) {
    throw new Error('[LE4.E7] el rol que aplica la migración no puede leer identity.users ni '
      + 'identity.position_responsibilities, y cashbook.dueno_de las necesita para derivar a quién '
      + 'avisarle. Aplicala con el rol que ya posee cashbook._firma_del_puesto (postgres).');
  }

  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  await knex.raw(ESTRUCTURA);
  await knex.raw(`RESET ROLE`);
  await knex.raw(DUENO_DE); // ← con el rol de la migración: es la única que lee `identity`
  await knex.raw(`SET LOCAL ROLE cashbook_owner`);

  await knex.raw(`ALTER TABLE cashbook.finding_routing ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE cashbook.finding_routing FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON cashbook.finding_routing`);
  await knex.raw(`CREATE POLICY tenant_isolation ON cashbook.finding_routing
    USING (tenant_id = cashbook.current_tenant()) WITH CHECK (tenant_id = cashbook.current_tenant())`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_cashbook_sin_truncate ON cashbook.finding_routing`);
  await knex.raw(`CREATE TRIGGER trg_cashbook_sin_truncate BEFORE TRUNCATE ON cashbook.finding_routing
    FOR EACH STATEMENT EXECUTE FUNCTION cashbook.sin_truncate()`);

  await knex.raw(FUNCIONES);
  await knex.raw(CLOSE_DAY);
  await knex.raw(`RESET ROLE`);

  // El catálogo de los cinco, para cada tenant que ya tenga libro. Esta consulta SÍ tiene que
  // ver todos los tenants, así que corre con el rol de la migración, a propósito. Lista vacía
  // = todavía no hay libro en esta base (legítimo en el CI), no = la siembra falló: lo que
  // distingue los dos casos es el conteo de abajo.
  const { rows: tenants } = await knex.raw(
    `SELECT DISTINCT tenant_id FROM cashbook.accounts`);
  // ⛔ `finding_routing` tiene FORCE ROW LEVEL SECURITY y su política exige
  //    `tenant_id = cashbook.current_tenant()`. Medido el 2026-12-06: sin fijar `app.tenant_id`,
  //    `current_tenant()` devuelve **NULL**, y la siembra no entra. Que hoy entre igual porque la
  //    migración corre con un rol que se salta RLS es una coincidencia del entorno, no un diseño:
  //    en el CI, o con otro rol, quedaría una tabla vacía y cinco detectores sin destinatario.
  for (const { tenant_id: t } of tenants) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
    for (const r of RUTEO) {
      await knex.raw(
        `INSERT INTO cashbook.finding_routing (tenant_id, scope, source, owner_role, sla_days)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, scope, source) DO UPDATE
            SET owner_role = EXCLUDED.owner_role, sla_days = EXCLUDED.sla_days, updated_at = now()`,
        [t, r.scope, r.source, r.owner_role, r.sla_days]);
    }
  }
  await knex.raw(`SELECT set_config('app.tenant_id', '', true)`);

  // La siembra no se declara hecha: se cuenta.
  const { rows: [sem] } = await knex.raw(
    `SELECT count(*)::int AS n FROM cashbook.finding_routing`);
  const esperados = tenants.length * RUTEO.length;
  if (sem.n < esperados) {
    throw new Error(`[LE4.E7] el catálogo quedó corto: ${sem.n} de ${esperados} renglones. `
      + 'Cinco detectores sin destinatario es exactamente lo que esta migración viene a arreglar.');
  }

  await knex.raw(`REVOKE ALL ON cashbook.finding_routing FROM PUBLIC`);
  await knex.raw(`REVOKE ALL ON cashbook.finding_routing FROM app_runtime`);
  await knex.raw(`GRANT SELECT ON cashbook.finding_routing TO app_runtime`);
  for (const f of ['vigilar()', 'dueno_de(text, text)']) {
    await knex.raw(`REVOKE ALL ON FUNCTION cashbook.${f} FROM PUBLIC`);
    await knex.raw(`GRANT EXECUTE ON FUNCTION cashbook.${f} TO app_runtime`);
  }
  // `abrir_hallazgo` es de `cashbook_owner` y llama a `dueno_de`, que ya no lo es: sin este
  // GRANT, el REVOKE de arriba deja a los cinco detectores sin poder derivar destinatario.
  await knex.raw(`GRANT EXECUTE ON FUNCTION cashbook.dueno_de(text, text) TO cashbook_owner`);
  // `abrir_hallazgo` y los cinco detectores NO se le dan a la app: se llegan por `vigilar()`.
  for (const f of ['abrir_hallazgo(text, text, text, date, bigint, jsonb, uuid)',
    'vigila_cadena()', 'vigila_autorizacion()', 'vigila_reverso()',
    'vigila_hueco_externo(integer)', 'vigila_suspenso(integer)']) {
    await knex.raw(`REVOKE ALL ON FUNCTION cashbook.${f} FROM PUBLIC`);
  }

  const { rows: [ro] } = await knex.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') AS hay`);
  if (ro.hay) await knex.raw(`GRANT SELECT ON cashbook.finding_routing TO dev_ro`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  for (const f of ['cashbook.vigilar()', 'cashbook.vigila_cadena()', 'cashbook.vigila_autorizacion()',
    'cashbook.vigila_reverso()', 'cashbook.vigila_hueco_externo(integer)',
    'cashbook.vigila_suspenso(integer)',
    'cashbook.abrir_hallazgo(text, text, text, date, bigint, jsonb, uuid)']) {
    await knex.raw(`DROP FUNCTION IF EXISTS ${f}`);
  }
  // `close_day` vuelve a su cuerpo anterior: sin la línea de vigilancia.
  await knex.raw(CLOSE_DAY.replace(
    '  -- [LE4.E7] El cierre mira los cinco controles antes de soltar la transacción.\n  PERFORM 1 FROM cashbook.vigilar();\n', ''));
  await knex.raw(`DROP TABLE IF EXISTS cashbook.finding_routing`);
  await knex.raw(`RESET ROLE`); // `dueno_de` es del rol de la migración, no de cashbook_owner
  await knex.raw(`DROP FUNCTION IF EXISTS cashbook.dueno_de(text, text)`);
  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  await knex.raw(`DROP INDEX IF EXISTS cashbook.ux_cashbook_hallazgo_vivo`);
  await knex.raw(`ALTER TABLE cashbook.findings DROP COLUMN IF EXISTS subject_ref`);
  await knex.raw(`ALTER TABLE cashbook.findings DROP COLUMN IF EXISTS scope`);
  await knex.raw(`RESET ROLE`);
};
