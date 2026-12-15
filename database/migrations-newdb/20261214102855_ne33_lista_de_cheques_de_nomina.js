'use strict';
/**
 * `[NE.3.3]` / `[PGP.172]` R1 · C0 — **la lista de cheques de nómina**: quién cobra por cheque, por
 * qué y desde cuándo (lo lleva RH), y lo que RH decidió en cada semana de pago.
 *
 * ── Lo medido antes (2026-12-14, prod en sólo lectura, clúster 7688376744939610156) ──────────
 *  · Quién cobra por cheque NO es una lista fija: altas recientes sin cuenta, bajas y un grupo
 *    chico permanente. El banco no dice de quién es cada cheque y ningún sistema sabe quién tiene
 *    cuenta (NomiPAQ no la guarda). Por eso la Suite PROPONE y RH CONFIRMA (D6 (a), Edgar):
 *    un cheque a quien también va en la dispersión es un pago doble.
 *  · `hr` tiene privilegios por omisión sólo de lectura (`dev_ro=r`); igual se hace REVOKE
 *    explícito y se otorga columna por columna lo que cada acto necesita.
 *
 * ── Las dos tablas ──────────────────────────────────────────────────────────────────────────
 *  1. `hr.payroll_cheque_payees` — la LISTA. Una vigencia por persona y motivo
 *     (`alta_sin_cuenta` | `permanente`). No se edita: se CIERRA poniendo `valid_to` y por qué
 *     (`ended_note`). Dos vigencias de la misma persona no pueden tocarse (EXCLUDE).
 *  2. `hr.payroll_cheque_decisions` — lo que RH decidió de cada persona en cada semana
 *     (`confirmada` | `descartada`), con el neto y el documento del recibo COPIADOS por el
 *     servidor en el momento (nunca los manda la pantalla). Una sola decisión viva por persona y
 *     semana; deshacerla no la borra: se marca revertida con quién, cuándo y por qué.
 *
 * Las pruebas negativas corren aquí mismo, contra esta base, y se deshacen.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[ne33_lista_de_cheques_de_nomina]';
const LISTA = 'payroll_cheque_payees';
const DECIS = 'payroll_cheque_decisions';

const auditoria = (knex, t) => {
  t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('created_by');
  t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('updated_by');
  t.timestamp('deleted_at', { useTz: true });
  t.uuid('deleted_by');
};

async function aislar(knex, tabla, columnasQueCambian) {
  await knex.raw(`ALTER TABLE hr.${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE hr.${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${tabla}_tenant ON hr.${tabla}`);
  await knex.raw(`CREATE POLICY ${tabla}_tenant ON hr.${tabla}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  // Sólo lo que el acto necesita: agregar, y cambiar las columnas que cierran o revierten.
  await knex.raw(`REVOKE ALL ON hr.${tabla} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON hr.${tabla} TO app_runtime`);
  await knex.raw(`GRANT UPDATE (${columnasQueCambian.join(', ')}) ON hr.${tabla} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON hr.${tabla} TO dev_ro`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  // ── 1. La lista ─────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(LISTA))) {
    await knex.schema.withSchema('hr').createTable(LISTA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('employee_code').notNullable();        // el código de NomiPAQ
      t.text('reason').notNullable();               // alta_sin_cuenta | permanente
      t.date('valid_from').notNullable();
      t.date('valid_to');                           // NULL = sigue en la lista
      t.text('note');                               // por qué entró
      t.text('ended_note');                         // por qué salió (p. ej. «ya tiene cuenta»)
      auditoria(knex, t);
    });
  }
  const ck = async (tabla, nombre, def) => {
    await knex.raw(`ALTER TABLE hr.${tabla} DROP CONSTRAINT IF EXISTS ${tabla}_${nombre}`);
    await knex.raw(`ALTER TABLE hr.${tabla} ADD CONSTRAINT ${tabla}_${nombre} CHECK (${def})`);
  };
  await ck(LISTA, 'reason_ck', `reason IN ('alta_sin_cuenta','permanente')`);
  await ck(LISTA, 'vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');
  await ck(LISTA, 'cierre_ck', 'valid_to IS NULL OR ended_note IS NOT NULL');
  await ck(LISTA, 'code_ck', `btrim(employee_code) <> ''`);
  await knex.raw(`ALTER TABLE hr.${LISTA} DROP CONSTRAINT IF EXISTS ${LISTA}_sin_solape`);
  await knex.raw(`
    ALTER TABLE hr.${LISTA} ADD CONSTRAINT ${LISTA}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        employee_code WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${LISTA}_vigente
                    ON hr.${LISTA} (tenant_id, employee_code, valid_from DESC) WHERE deleted_at IS NULL`);

  // ── 2. Las decisiones de cada semana ────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(DECIS))) {
    await knex.schema.withSchema('hr').createTable(DECIS, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.date('paid_on').notNullable();              // el viernes de pago
      t.text('employee_code').notNullable();
      t.text('decision').notNullable();             // confirmada | descartada
      t.text('reason').notNullable();               // en_lista | alta_reciente | baja
      t.bigInteger('net_cents');                    // neto del recibo, centavos de MXN
      t.text('payroll_doc');                        // guiddocument del recibo
      t.text('source_repo');                        // de qué repositorio de ContPAQi salió
      t.text('note');
      t.uuid('decided_by').notNullable();
      t.timestamp('decided_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('reversed_by');
      t.timestamp('reversed_at', { useTz: true });
      t.text('reverse_note');
      auditoria(knex, t);
    });
  }
  await ck(DECIS, 'decision_ck', `decision IN ('confirmada','descartada')`);
  await ck(DECIS, 'reason_ck', `reason IN ('en_lista','alta_reciente','baja')`);
  // Un cheque confirmado SIEMPRE trae su importe y su recibo: es lo que se va a imprimir.
  await ck(DECIS, 'confirmada_ck', `decision <> 'confirmada' OR (net_cents IS NOT NULL AND net_cents > 0 AND payroll_doc IS NOT NULL AND source_repo IS NOT NULL)`);
  // Revertir es completo o no es: quién, cuándo y por qué, juntos.
  await ck(DECIS, 'reverso_ck', `(reversed_at IS NULL AND reversed_by IS NULL AND reverse_note IS NULL)
                                 OR (reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND btrim(coalesce(reverse_note,'')) <> '')`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${DECIS}_viva
                    ON hr.${DECIS} (tenant_id, paid_on, employee_code)
                    WHERE reversed_at IS NULL AND deleted_at IS NULL`);

  await knex.raw(`COMMENT ON TABLE hr.${LISTA} IS '[NE.3.3] Quién cobra la nómina por cheque, por qué y desde cuándo. La lleva RH. Una vigencia se cierra con valid_to y ended_note; nunca se edita ni se borra.'`);
  await knex.raw(`COMMENT ON TABLE hr.${DECIS} IS '[NE.3.3] Lo que RH decidió de cada persona en cada semana de pago. El neto y el recibo los copia el servidor del recibo timbrado. Deshacer = revertir con quién, cuándo y por qué.'`);
  await knex.raw(`COMMENT ON COLUMN hr.${DECIS}.net_cents IS 'Neto pagado del recibo de nómina timbrado, en centavos de MXN. Ya trae descontados ISR e IMSS: no lleva impuestos que agregar.'`);

  // El «nace vacía» corre como postgres: ve todos los tenants.
  for (const t of [LISTA, DECIS]) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n !== 0) throw new Error(`${TAG} hr.${t} nace con ${c.n} fila(s) y se esperaban 0`);
  }

  // ── 3. Aislamiento y permisos (ley 8) ───────────────────────────────────────────────────
  await aislar(knex, LISTA, ['valid_to', 'ended_note', 'updated_at', 'updated_by']);
  await aislar(knex, DECIS, ['reversed_by', 'reversed_at', 'reverse_note', 'updated_at', 'updated_by']);

  // ── 3b. La vista de recibos expone el documento del recibo ──────────────────────────────
  // El cheque guarda de qué recibo sale su importe (ley 12: toda cifra se recorre hasta su
  // documento), y `v_nomina_pago_periodo` no lo exponía. Se agrega AL FINAL, como `source_repo`
  // en `20261214092837_aud_dat39_pago_periodo_expone_repo.js`; sus consumidores no leen por
  // posición. Si la vista no existe (base de pruebas) o ya lo trae, no se toca.
  const VISTA = 'contpaqi_ods.v_nomina_pago_periodo';
  const { rows: [v] } = await knex.raw(`SELECT to_regclass(?) IS NOT NULL AS hay`, [VISTA]);
  const cols = v.hay ? (await knex.raw(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'contpaqi_ods' AND table_name = 'v_nomina_pago_periodo'`,
  )).rows.map((r) => r.column_name) : [];
  if (v.hay && cols.includes('source_repo') && !cols.includes('payroll_doc')) {
    await knex.raw(`
      CREATE OR REPLACE VIEW ${VISTA} AS
      SELECT numempleadorec AS employee_code,
        md5(upper(btrim(curpreceptor))) AS curp_hash,
        fechainicialpago AS period_from,
        fechafinalpago AS period_to,
        fechapago AS paid_on,
        numdiaspagados AS days_paid,
        tiponomina AS payroll_type,
        periodicidadpago AS periodicity,
        totalpercepciones AS gross_pay,
        totalotrospagos AS other_pay,
        totaldeducciones AS deductions,
        COALESCE(totalpagado, COALESCE(totalpercepciones, 0::numeric) + COALESCE(totalotrospagos, 0::numeric) - COALESCE(totaldeducciones, 0::numeric)) AS net_paid,
        departamentorec AS department,
        puestorec AS "position",
        n._repo AS source_repo,
        n.guiddocument AS payroll_doc
      FROM contpaqi_nom.add_nomina n`);
    for (const rol of ['app_runtime', 'dev_ro']) {
      const { rows } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = ?`, [rol]);
      if (rows.length) await knex.raw(`GRANT SELECT ON ${VISTA} TO ${rol}`);
    }
    console.log(`${TAG} ${VISTA} expone payroll_doc`);
  } else if (v.hay && !cols.includes('source_repo')) {
    // Sin source_repo no se puede saber qué repositorio se lee: la vista no se toca a ciegas.
    throw new Error(`${TAG} ${VISTA} no trae source_repo: falta aplicar 20261214092837_aud_dat39_pago_periodo_expone_repo.js`);
  } else {
    console.log(`${TAG} ${VISTA}: ${v.hay ? 'ya expone payroll_doc' : 'no existe en esta base'}; no se toca`);
  }

  // ── 4. Pruebas negativas contra esta misma base, y se deshacen ──────────────────────────
  const T = '00000000-0000-0000-0000-00000000d01c';
  const U = '00000000-0000-0000-0000-000000000001';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT pruebas_ne33');
  const debeFallar = async (nombre, sql, params, patron) => {
    await knex.raw(`SAVEPOINT ${nombre}`);
    let err = null;
    try { await knex.raw(sql, params); } catch (e) { err = e; }
    await knex.raw(`ROLLBACK TO SAVEPOINT ${nombre}`);
    if (!err) throw new Error(`${TAG} ⛔ la base ACEPTÓ ${nombre}`);
    if (!patron.test(String(err.message))) throw new Error(`${TAG} ⛔ ${nombre} falló por otra cosa: ${String(err.message).split('\n')[0]}`);
    return String(err.message).split('\n')[0].slice(0, 60);
  };

  await knex.raw(`INSERT INTO hr.${LISTA} (tenant_id, employee_code, reason, valid_from, note) VALUES (?, 'PRUEBA', 'permanente', '2027-01-01', 'prueba')`, [T]);
  const r1 = await debeFallar('solape',
    `INSERT INTO hr.${LISTA} (tenant_id, employee_code, reason, valid_from, note) VALUES (?, 'PRUEBA', 'alta_sin_cuenta', '2027-03-01', 'prueba')`, [T],
    /sin_solape|exclusion constraint/i);
  const r2 = await debeFallar('cierre_sin_motivo',
    `UPDATE hr.${LISTA} SET valid_to = '2027-02-01' WHERE employee_code = 'PRUEBA'`, [],
    /cierre_ck/i);

  await knex.raw(`INSERT INTO hr.${DECIS} (tenant_id, paid_on, employee_code, decision, reason, net_cents, payroll_doc, source_repo, decided_by)
                  VALUES (?, '2027-01-08', 'PRUEBA', 'confirmada', 'en_lista', 100, 'doc', 'repo', ?)`, [T, U]);
  const r3 = await debeFallar('dos_decisiones_vivas',
    `INSERT INTO hr.${DECIS} (tenant_id, paid_on, employee_code, decision, reason, decided_by) VALUES (?, '2027-01-08', 'PRUEBA', 'descartada', 'en_lista', ?)`, [T, U],
    /ux_payroll_cheque_decisions_viva|duplicate key/i);
  const r4 = await debeFallar('confirmada_sin_importe',
    `INSERT INTO hr.${DECIS} (tenant_id, paid_on, employee_code, decision, reason, decided_by) VALUES (?, '2027-01-15', 'PRUEBA', 'confirmada', 'en_lista', ?)`, [T, U],
    /confirmada_ck/i);
  const r5 = await debeFallar('reverso_sin_motivo',
    `UPDATE hr.${DECIS} SET reversed_at = now(), reversed_by = ? WHERE employee_code = 'PRUEBA'`, [U],
    /reverso_ck/i);
  // Control: revertir completo SÍ se acepta, y libera la semana para otra decisión.
  await knex.raw(`UPDATE hr.${DECIS} SET reversed_at = now(), reversed_by = ?, reverse_note = 'prueba' WHERE employee_code = 'PRUEBA'`, [U]);
  await knex.raw(`INSERT INTO hr.${DECIS} (tenant_id, paid_on, employee_code, decision, reason, decided_by) VALUES (?, '2027-01-08', 'PRUEBA', 'descartada', 'en_lista', ?)`, [T, U]);

  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_ne33');
  for (const t of [LISTA, DECIS]) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n !== 0) throw new Error(`${TAG} las pruebas dejaron ${c.n} fila(s) en hr.${t}`);
  }

  console.log(`${TAG} hr.${LISTA} y hr.${DECIS} creadas vacías · 5 rechazos probados en rojo:`);
  for (const r of [r1, r2, r3, r4, r5]) console.log(`${TAG}   ✓ ${r}`);
  console.log(`${TAG}   ✓ control: revertir completo se acepta y libera la semana`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, y sólo si nadie escribió todavía. */
exports.down = async function down(knex) {
  for (const t of [DECIS, LISTA]) {
    if (!(await knex.schema.withSchema('hr').hasTable(t))) continue;
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n > 0) throw new Error(`${TAG} hr.${t} tiene ${c.n} fila(s): lo que RH decidió no se borra`);
    await knex.raw(`DROP TABLE IF EXISTS hr.${t}`);
  }
  // La vista vuelve a como la dejó AUD-DAT.39: con source_repo y sin payroll_doc. Quitar una
  // columna exige recrearla, y las ACL no sobreviven al DROP: se devuelven.
  const { rows: [c] } = await knex.raw(
    `SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'contpaqi_ods' AND table_name = 'v_nomina_pago_periodo' AND column_name = 'payroll_doc'`);
  if (c.n > 0) {
    await knex.raw(`DROP VIEW contpaqi_ods.v_nomina_pago_periodo`);
    await knex.raw(`
      CREATE VIEW contpaqi_ods.v_nomina_pago_periodo AS
      SELECT numempleadorec AS employee_code, md5(upper(btrim(curpreceptor))) AS curp_hash,
        fechainicialpago AS period_from, fechafinalpago AS period_to, fechapago AS paid_on,
        numdiaspagados AS days_paid, tiponomina AS payroll_type, periodicidadpago AS periodicity,
        totalpercepciones AS gross_pay, totalotrospagos AS other_pay, totaldeducciones AS deductions,
        COALESCE(totalpagado, COALESCE(totalpercepciones, 0::numeric) + COALESCE(totalotrospagos, 0::numeric) - COALESCE(totaldeducciones, 0::numeric)) AS net_paid,
        departamentorec AS department, puestorec AS "position", n._repo AS source_repo
      FROM contpaqi_nom.add_nomina n`);
    for (const rol of ['app_runtime', 'dev_ro']) {
      const { rows } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = ?`, [rol]);
      if (rows.length) await knex.raw(`GRANT SELECT ON contpaqi_ods.v_nomina_pago_periodo TO ${rol}`);
    }
  }
};
