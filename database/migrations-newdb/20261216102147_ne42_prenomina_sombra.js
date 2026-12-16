'use strict';
/**
 * `[NE.4.2]` R2 · C0 — **la prenómina en sombra**: el testigo (lo que RH tecleó en NomiPAQ) y el
 * mapa de claves (qué clave de NomiPAQ le toca a cada incidencia de la Suite).
 *
 * Ficha firmada por Edgar el 2026-12-16 («sí, firmo, arranca R1 y R2 en sombra»). En sombra: la
 * Suite calcula qué mandaría y lo compara; no escribe nada en NomiPAQ.
 *
 * ── Lo medido antes (sólo lectura, pg-prod, 2026-12-16) ───────────────────────────────────────
 *  · La tarjeta de incidencias de NomiPAQ es `contpaqi_nom.nom_nom10009` (periodos afectados; el
 *    periodo abierto vive en `nom_nom10010`): un renglón por persona, día y tipo, `valor` = 1 en
 *    los 1,927 renglones desde septiembre, sin un solo duplicado de (persona, periodo, día, tipo).
 *  · Desde 2025 RH usa 11 de los 24 tipos: FINJ, VAC, ENFG, SRDN, MAT, PSS, ATRB, AUS, CAST, PCS
 *    y PAT. Horas extra y retardos (HE1..HE5, RET) nunca: las horas se pagan en efectivo.
 *  · La semana de NomiPAQ es sábado a viernes (`idtipoperiodo` 5), igual que el recibo.
 *  · `contpaqi_nom` no lo lee `app_runtime` (CURP, RFC, NSS, sueldos). Esta vista publica sólo el
 *    código de empleado, la fecha y la clave: sin `security_invoker`, como sus hermanas
 *    (`v_nomipaq_movimiento_periodo`, migración `20261215141859_ne34_costo_de_nomina.js`).
 *
 * ── El mapa (ley 5: una regla es un dato con dueño y vigencia) ─────────────────────────────────
 * `hr.payroll_incidence_map`: tipo de la Suite → clave de NomiPAQ. Nace `propuesto`; RH lo
 * confirma o lo corrige. `nomipaq_code` NULL = «no va a NomiPAQ» (un descanso, un horario
 * distinto). Un tipo SIN renglón (amonestación, otros) no se adivina: la sombra lo declara.
 * `falta_reloj` es el día laboral sin checada y sin justificante.
 *
 * Las pruebas negativas corren aquí mismo y se deshacen. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[ne42_prenomina_sombra]';
const MAPA = 'payroll_incidence_map';
const VISTA = 'contpaqi_ods.v_nomipaq_incidencia';
const T = '00000000-0000-0000-0000-00000000d01c';

/** [tipo de la Suite, clave de NomiPAQ o null, nota]. ⛔ Una PROPUESTA: la confirma RH. */
const PROPUESTA = [
  ['falta_reloj', 'FINJ', 'Día laboral sin checada y sin justificante.'],
  ['falta_injustificada', 'FINJ', null],
  ['vacaciones', 'VAC', null],
  ['incapacidad', 'ENFG', 'La Suite no dice de qué tipo es la incapacidad; NomiPAQ usa ENFG en la mayoría. RH confirma.'],
  ['maternidad', 'MAT', null],
  ['paternidad', 'PAT', null],
  ['riesgo_trabajo', 'ATRB', 'NomiPAQ separa accidente de trabajo (ATRB) y de trayecto (ATRY); la Suite no.'],
  ['permiso_sin_goce', 'PSS', null],
  ['permiso_con_goce', 'PCS', null],
  ['semana_reducida', 'SRDN', null],
  ['descanso', null, 'Descanso: no es ausencia.'],
  ['cambio_descanso', null, 'Mueve el descanso: no es ausencia.'],
  ['horario_distinto', null, 'Trabajó con otro horario: no es ausencia.'],
  ['desayuno_distinto', null, 'No es ausencia.'],
  ['comida_distinta', null, 'No es ausencia.'],
  ['visita_fuera', null, 'Trabajó fuera de su plaza: no es ausencia.'],
  ['horas_extra', null, 'Uso del banco de horas: NomiPAQ no recibe horas.'],
  ['pago_horas_extra', null, 'Las horas extra se pagan en efectivo, fuera de NomiPAQ.'],
];

const COLUMNAS_QUE_CAMBIAN = ['source', 'confirmed_by', 'confirmed_at', 'valid_to', 'ended_note', 'updated_at', 'updated_by'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  // ── 1. El mapa ────────────────────────────────────────────────────────────────────────
  const nueva = !(await knex.schema.withSchema('hr').hasTable(MAPA));
  if (nueva) {
    await knex.schema.withSchema('hr').createTable(MAPA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('suite_kind').notNullable();   // tipo de incidencia de la Suite, o falta_reloj
      t.text('nomipaq_code');               // mnemónico de NomiPAQ; NULL = no se manda
      t.text('source').notNullable();       // propuesto | confirmado
      t.text('note');
      t.date('valid_from').notNullable();
      t.date('valid_to');
      t.text('ended_note');
      t.uuid('confirmed_by');
      t.timestamp('confirmed_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.timestamp('deleted_at', { useTz: true });
      t.uuid('deleted_by');
    });
  }
  const ck = async (nombre, def) => {
    await knex.raw(`ALTER TABLE hr.${MAPA} DROP CONSTRAINT IF EXISTS ${MAPA}_${nombre}`);
    await knex.raw(`ALTER TABLE hr.${MAPA} ADD CONSTRAINT ${MAPA}_${nombre} CHECK (${def})`);
  };
  await ck('source_ck', `source IN ('propuesto','confirmado')`);
  await ck('confirmado_ck', `(source = 'propuesto' AND confirmed_by IS NULL AND confirmed_at IS NULL)
                             OR (source = 'confirmado' AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)`);
  await ck('vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');
  await ck('cierre_ck', `valid_to IS NULL OR btrim(coalesce(ended_note,'')) <> ''`);
  await ck('kind_ck', `suite_kind ~ '^[a-z_]+$'`);
  await ck('code_ck', `nomipaq_code IS NULL OR nomipaq_code ~ '^[A-Z0-9]{1,8}$'`);
  await knex.raw(`ALTER TABLE hr.${MAPA} DROP CONSTRAINT IF EXISTS ${MAPA}_sin_solape`);
  await knex.raw(`
    ALTER TABLE hr.${MAPA} ADD CONSTRAINT ${MAPA}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        suite_kind WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);
  await knex.raw(`COMMENT ON TABLE hr.${MAPA} IS '[NE.4.2] Qué clave de incidencia de NomiPAQ le toca a cada tipo de la Suite (falta_reloj = día laboral sin checada ni justificante). nomipaq_code NULL = no se manda. Nace propuesto; RH confirma. Cambiar = cerrar la vigencia y abrir otra.'`);

  if (nueva) {
    for (const [tipo, clave, nota] of PROPUESTA) {
      await knex.raw(
        `INSERT INTO hr.${MAPA} (tenant_id, suite_kind, nomipaq_code, source, note, valid_from)
         VALUES (?, ?, ?, 'propuesto', ?, '2026-01-01')`,
        [T, tipo, clave, nota],
      );
    }
  }
  const { rows: [nm] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${MAPA}`);
  if (nueva && nm.n !== PROPUESTA.length) throw new Error(`${TAG} hr.${MAPA}: ${nm.n} filas, se esperaban ${PROPUESTA.length}`);

  // ── 2. Aislamiento y permisos (ley 8) ─────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE hr.${MAPA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE hr.${MAPA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${MAPA}_tenant ON hr.${MAPA}`);
  await knex.raw(`CREATE POLICY ${MAPA}_tenant ON hr.${MAPA}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  for (const rol of ['app_runtime', 'dev_ro']) {
    const { rows } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = ?`, [rol]);
    if (!rows.length) continue;
    await knex.raw(`REVOKE ALL ON hr.${MAPA} FROM ${rol}`);
    if (rol === 'app_runtime') {
      await knex.raw(`GRANT SELECT, INSERT ON hr.${MAPA} TO app_runtime`);
      await knex.raw(`GRANT UPDATE (${COLUMNAS_QUE_CAMBIAN.join(', ')}) ON hr.${MAPA} TO app_runtime`);
    } else {
      await knex.raw(`GRANT SELECT ON hr.${MAPA} TO dev_ro`);
    }
  }

  // ── 3. El testigo: la tarjeta de incidencias de NomiPAQ ───────────────────────────────
  const { rows: [h] } = await knex.raw(`
    SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'contpaqi_nom' AND c.relname IN ('nom_nom10001','nom_nom10002','nom_nom10009','nom_nom10022')`);
  if (h.n < 4) {
    console.log(`${TAG} contpaqi_nom no está completo en esta base (${h.n} de 4 tablas): ${VISTA} NO se crea`);
  } else {
    await knex.raw(`
      CREATE OR REPLACE VIEW ${VISTA} AS
      SELECT p.idperiodo               AS period_id,
             p.idtipoperiodo           AS period_type,
             p.fechainicio::date       AS period_from,
             p.fechafin::date          AS period_to,
             btrim(e.codigoempleado)   AS employee_code,
             i.fecha::date             AS incidence_date,
             btrim(t.mnemonico)        AS incidence_code,
             t.descripcion             AS incidence,
             i.valor::numeric          AS value
        FROM contpaqi_nom.nom_nom10009 i
        JOIN contpaqi_nom.nom_nom10002 p ON p.idperiodo = i.idperiodo
        JOIN contpaqi_nom.nom_nom10022 t ON t.idtipoincidencia = i.idtipoincidencia
        JOIN contpaqi_nom.nom_nom10001 e ON e.idempleado = i.idempleado`);
    await knex.raw(`COMMENT ON VIEW ${VISTA} IS '[NE.4.2] La tarjeta de incidencias de NomiPAQ de los periodos afectados (lo que RH capturo): un renglon por persona, dia y clave. Testigo de la prenomina en sombra. Sin datos personales: codigo de empleado, fecha y clave.'`);
    for (const rol of ['app_runtime', 'dev_ro']) {
      const { rows } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = ?`, [rol]);
      if (rows.length) await knex.raw(`GRANT SELECT ON ${VISTA} TO ${rol}`);
    }
    const { rows: [v] } = await knex.raw(`SELECT count(*)::int AS n, max(period_to)::text AS ultimo FROM ${VISTA} WHERE period_to >= date '2026-09-01'`);
    console.log(`${TAG} ${VISTA} creada · ${v.n} renglones desde septiembre, último periodo ${v.ultimo}`);
  }

  // ── 4. Pruebas negativas contra esta base, y se deshacen ──────────────────────────────
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT pruebas_ne42');
  const debeFallar = async (nombre, sql, params, patron) => {
    await knex.raw(`SAVEPOINT ${nombre}`);
    let err = null;
    try { await knex.raw(sql, params); } catch (e) { err = e; }
    await knex.raw(`ROLLBACK TO SAVEPOINT ${nombre}`);
    if (!err) throw new Error(`${TAG} ⛔ la base ACEPTÓ ${nombre}`);
    if (!patron.test(String(err.message))) throw new Error(`${TAG} ⛔ ${nombre} falló por otra cosa: ${String(err.message).split('\n')[0]}`);
    return nombre;
  };
  const ins = `INSERT INTO hr.${MAPA} (tenant_id, suite_kind, nomipaq_code, source, valid_from) VALUES (?, ?, ?, 'propuesto', ?)`;
  await knex.raw(ins, [T, 'prueba_ne_cuarenta', 'FINJ', '2030-01-01']);
  const r = [];
  r.push(await debeFallar('solape', ins, [T, 'prueba_ne_cuarenta', 'VAC', '2030-06-01'], /sin_solape|exclusion constraint/i));
  r.push(await debeFallar('clave_invalida', ins, [T, 'prueba_ne_cuarenta_b', 'finj ', '2030-01-01'], /code_ck/i));
  r.push(await debeFallar('tipo_invalido', ins, [T, 'Prueba NE', 'FINJ', '2030-01-01'], /kind_ck/i));
  r.push(await debeFallar('confirmado_sin_quien',
    `UPDATE hr.${MAPA} SET source = 'confirmado' WHERE suite_kind = 'prueba_ne_cuarenta'`, [], /confirmado_ck/i));
  r.push(await debeFallar('cierre_sin_motivo',
    `UPDATE hr.${MAPA} SET valid_to = '2030-12-31' WHERE suite_kind = 'prueba_ne_cuarenta'`, [], /cierre_ck/i));
  // Control: cerrar con motivo se acepta y deja la fecha libre para otra vigencia.
  await knex.raw(`UPDATE hr.${MAPA} SET valid_to = '2030-03-31', ended_note = 'prueba' WHERE suite_kind = 'prueba_ne_cuarenta'`);
  await knex.raw(ins, [T, 'prueba_ne_cuarenta', 'VAC', '2030-04-01']);
  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_ne42');
  const { rows: [quedo] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${MAPA} WHERE suite_kind LIKE 'prueba_ne%'`);
  if (quedo.n !== 0) throw new Error(`${TAG} las pruebas dejaron ${quedo.n} fila(s) en hr.${MAPA}`);

  console.log(`${TAG} hr.${MAPA} (${nm.n} propuestas) · ${r.length} rechazos probados en rojo: ${r.join(', ')}`);
  console.log(`${TAG}   ✓ control: cerrar con motivo se acepta y la fecha queda libre`);
};

/** Deshace lo que hizo el `up`, y sólo si nadie decidió nada todavía. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
  if (!(await knex.schema.withSchema('hr').hasTable(MAPA))) return;
  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${MAPA} WHERE source <> 'propuesto' OR valid_to IS NOT NULL OR updated_by IS NOT NULL`);
  if (c.n > 0) throw new Error(`${TAG} hr.${MAPA} tiene ${c.n} fila(s) que decidió una persona: no se borran`);
  await knex.raw(`DROP TABLE IF EXISTS hr.${MAPA}`);
};
