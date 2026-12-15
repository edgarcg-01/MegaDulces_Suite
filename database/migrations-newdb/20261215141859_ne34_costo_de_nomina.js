'use strict';
/**
 * `[NE.3.4]` R1 · C0 — **el costo de nómina por sucursal y área**: de dónde sale cada peso y a
 * qué sucursal y área se carga. Ficha aprobada por Edgar el 2026-12-15 («si, arranca R1»): D1 el
 * costo es percepciones + cuotas patronales; D2 la persona cuenta donde dice el recibo de esa
 * semana; D3 el puente departamento → sucursal/área es de RH, con vigencia; D4 lo ven Dirección y
 * RH; D5 desde 2026.
 *
 * ── Lo medido antes (2026-12-15, prod en sólo lectura, clúster 7688376744939610156) ──────────
 *  · La fuente es **NomiPAQ directo** (`contpaqi_nom.nom_nom10007`, los movimientos de cada
 *    periodo): una sola copia, 0 duplicados (persona, concepto, periodo) en 2026. No arrastra los
 *    tres `_repo` del recibo timbrado (AUD-DAT.39) ni la semana repetida (AUD-DAT.41).
 *  · **Testigo: el recibo timbrado.** 2026: 10,442 de 10,484 (persona, semana) cuadran AL CENTAVO
 *    en neto; las 42 que no son finiquitos (NomiPAQ los lleva en la semana; el SAT los timbra en un
 *    recibo ordinario y uno extraordinario).
 *  · Ningún importe de 2026 trae más de dos decimales (370 mil movimientos): `round(…, 2)` no mueve
 *    un centavo, medido en cada tipo de concepto.
 *  · Las **cuotas patronales** son los conceptos de tipo «O». El 96 «I.M.S.S. empresa» es, por su
 *    fórmula, la SUMA de 5 + 6 + 7: contarlo además duplica el IMSS. ⚠️ Y su valor guardado sólo
 *    coincide con esa suma en 615 de 11,090 (persona, periodo) de 2026 — queda abajo. Por qué, NO
 *    MEDIDO: se cuadra contra lo pagado al IMSS en otra rebanada. El costo usa 5, 6 y 7.
 *  · **La sucursal y el área no existen en NomiPAQ**: el departamento del recibo mezcla las dos
 *    («Tlmkt Morelia», «RD Padre Hidalgo», «Finanzas») y cambió de escritura en el año («Canindo
 *    Tlmkt» → «Tlmkt Canindo»). Tampoco se puede derivar de dónde checa la gente: el padrón del
 *    reloj y el de NomiPAQ no comparten llave (`hr.person_aliases` tiene 0 filas). Por eso la Suite
 *    PROPONE por el nombre y RH CONFIRMA (D3). El registro patronal del recibo respalda la sucursal
 *    propuesta donde el nombre no la dice (Dámaso → Zamora).
 *
 * ── Las dos tablas (ley 5: una regla de negocio es un dato con dueño y vigencia) ─────────────
 *  1. `hr.payroll_department_map` — el departamento del recibo, tal cual lo escribe NomiPAQ →
 *     sucursal del ERP (`branch_code`, el `suc_code` de `analytics.v_erp_branch_catalog`) y área
 *     (`area_code`, el `code` de `identity.departments`). NULL = no se sabe; se declara, no se
 *     adivina. Nace `propuesto`; RH lo pasa a `confirmado` con quién y cuándo. Cambiar la
 *     asignación no edita: se CIERRA la vigencia (`valid_to` + `ended_note`) y se abre otra.
 *  2. `hr.payroll_cost_concepts` — qué hace con el costo cada concepto patronal de NomiPAQ:
 *     `cuota_patronal` (suma), `subtotal` (no suma: ya está en sus partes) o `no_es_costo`.
 *     Las percepciones (tipo «P») son costo por definición (D1) y no necesitan fila.
 *
 * ── La vista ───────────────────────────────────────────────────────────────────────────────
 *  `contpaqi_ods.v_nomipaq_movimiento_periodo` publica los movimientos de percepción y de
 *  obligación de los periodos AFECTADOS, con su persona, su periodo y su concepto. Sin
 *  `security_invoker`, como sus hermanas (`20261210141228_nomina_detalle_por_concepto_ods.js`
 *  §3): publica un recorte de un schema que `app_runtime` no lee. ⭐ A propósito NO se llama
 *  `v_nomina_*`: esa familia trae la nómina repetida en tres `_repo` y la vigila
 *  `scripts/check-nomina-repo.js`; ésta sale de una sola copia y no tiene `_repo`.
 *  ⚠️ `nom_nom10007` no tiene índice por `idperiodo`: un año entero tarda ~5 s. El índice es un
 *  `CREATE INDEX CONCURRENTLY` sobre una tabla replicada y no entra en una migración (skill
 *  `entrega` §5): queda como deuda con nombre en el tracker.
 *
 * Las pruebas negativas corren aquí mismo, contra esta base, y se deshacen. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[ne34_costo_de_nomina]';
const MAPA = 'payroll_department_map';
const CONC = 'payroll_cost_concepts';
const VISTA = 'contpaqi_ods.v_nomipaq_movimiento_periodo';
const T = '00000000-0000-0000-0000-00000000d01c';

/**
 * La propuesta de los 41 departamentos que aparecen en los recibos de 2026 (repo vigente),
 * leída del nombre y respaldada por el registro patronal. [nombre, sucursal, área, nota].
 * ⛔ Es una PROPUESTA: nace `propuesto` y RH la confirma o la corrige (D3).
 */
const PROPUESTA = [
  ['8 Esquinas', '03', null, 'El nombre sólo dice la sucursal; el área la dice RH.'],
  ['Canindo', '06', null, 'El nombre sólo dice la sucursal; el área la dice RH.'],
  ['Canindo Sfaff', '06', 'administracion', '«Sfaff» se lee como «Staff».'],
  ['Canindo Tlmkt', '06', 'telemarketing', null],
  ['Cedis', '00', 'almacen', null],
  ['Compras', '00', 'compras', 'Oficinas: corporativo, sin repartir entre sucursales.'],
  ['Contabilidad', '00', 'contabilidad', 'Oficinas: corporativo, sin repartir entre sucursales.'],
  ['Damaso', '05', null, 'Registro patronal de Zamora y distinto de Canindo: se propone Zamora Centro.'],
  ['Deliciate', null, null, 'No es una sucursal del ERP: RH dice a dónde se carga.'],
  ['Finanzas', '00', 'finanzas', 'Oficinas: corporativo, sin repartir entre sucursales.'],
  ['La Piedad Abastos', '02', null, 'El nombre sólo dice la sucursal; el área la dice RH.'],
  ['Logística', '00', 'logistica', null],
  ['Mantenimiento', '00', null, 'Ninguna de las 22 áreas es mantenimiento: RH dice cuál.'],
  ['Mercadotecnia', '00', 'mercadotecnia', 'Oficinas: corporativo, sin repartir entre sucursales.'],
  ['Morelia Abastos', '08', null, 'El nombre sólo dice la sucursal; el área la dice RH.'],
  ['Morelia Madero', '07', null, 'El nombre sólo dice la sucursal; el área la dice RH.'],
  ['Morelia Staff', '08', 'administracion', '«Morelia» sin decir cuál: se propone Abastos.'],
  ['Morelia Tlmkt', '08', 'telemarketing', '«Morelia» sin decir cuál: se propone Abastos.'],
  ['Padre Hidalgo', '01', null, 'El nombre sólo dice la sucursal; el área la dice RH.'],
  ['Padre Hidalgo Staff', '01', 'administracion', null],
  ['Padre Hidalgo Tlmkt', '01', 'telemarketing', null],
  ['Promotoras Canindo', '06', 'promotoria_marca', null],
  ['Promotoras Morelia', '08', 'promotoria_marca', '«Morelia» sin decir cuál: se propone Abastos.'],
  ['Promotoras Santa Ana', '01', 'promotoria_marca', 'Santa Ana no es sucursal; el registro patronal es el de Padre Hidalgo.'],
  ['RD', '01', 'ruta_directa', 'Sin sucursal en el nombre; el registro patronal es el de Padre Hidalgo.'],
  ['RD Canindo', '06', 'ruta_directa', null],
  ['RD Padre Hidalgo', '01', 'ruta_directa', null],
  ['RRHH', '00', 'rh', 'Oficinas: corporativo, sin repartir entre sucursales.'],
  ['Ruta Vecinal Morelia', '08', 'ruta_vecinal', '«Morelia» sin decir cuál: se propone Abastos.'],
  ['Rutas Morelia', '08', 'ruta_directa', '«Rutas» sin decir cuál; la vecinal de Morelia tiene su propio departamento.'],
  ['Rutas Vecinales', '01', 'ruta_vecinal', 'Sin sucursal en el nombre; el registro patronal es el de Padre Hidalgo.'],
  ['RV Padre Hidalgo', '01', 'ruta_vecinal', null],
  ['Sfaff Canindo', '06', 'administracion', '«Sfaff» se lee como «Staff».'],
  ['Sistemas', '00', 'sistemas', 'Oficinas: corporativo, sin repartir entre sucursales.'],
  ['Staff Morelia', '08', 'administracion', '«Morelia» sin decir cuál: se propone Abastos.'],
  ['Staff Padre Hidalgo', '01', 'administracion', null],
  ['Tlmkt Canindo', '06', 'telemarketing', null],
  ['Tlmkt Morelia', '08', 'telemarketing', '«Morelia» sin decir cuál: se propone Abastos.'],
  ['Tlmkt Padre Hidalgo', '01', 'telemarketing', null],
  ['Yurécuaro', '04', null, 'El nombre sólo dice la sucursal; el área la dice RH.'],
];

/** Los conceptos patronales de NomiPAQ. [número, nombre, clase, nota]. */
const CONCEPTOS = [
  [5, 'Invalidez y Vida', 'cuota_patronal', null],
  [6, 'Cesantia y Vejez', 'cuota_patronal', null],
  [7, 'Enf. y Mat. Patron', 'cuota_patronal', null],
  [89, '2% Fondo retiro SAR (8)', 'cuota_patronal', null],
  [90, '2% Impuesto estatal', 'cuota_patronal', 'Impuesto sobre nómina del estado: lo paga la empresa.'],
  [93, 'Riesgo de trabajo (9)', 'cuota_patronal', null],
  [95, '1% Educación empresa', 'cuota_patronal', 'Sin fórmula; en 2026 no trae importe.'],
  [96, 'I.M.S.S. empresa', 'subtotal', 'Su fórmula es la suma de 5 + 6 + 7: sumarlo duplica el IMSS.'],
  [97, 'Infonavit empresa', 'cuota_patronal', null],
  [98, 'Guarderia I.M.S.S. (7)', 'cuota_patronal', null],
];

const auditoria = (knex, t) => {
  t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('created_by');
  t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('updated_by');
  t.timestamp('deleted_at', { useTz: true });
  t.uuid('deleted_by');
};

/** Lo que cambia al confirmar una propuesta o al cerrar una vigencia. Nada más. */
const COLUMNAS_QUE_CAMBIAN = ['source', 'confirmed_by', 'confirmed_at', 'valid_to', 'ended_note', 'updated_at', 'updated_by'];

async function aislar(knex, tabla) {
  await knex.raw(`ALTER TABLE hr.${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE hr.${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${tabla}_tenant ON hr.${tabla}`);
  await knex.raw(`CREATE POLICY ${tabla}_tenant ON hr.${tabla}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON hr.${tabla} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON hr.${tabla} TO app_runtime`);
  await knex.raw(`GRANT UPDATE (${COLUMNAS_QUE_CAMBIAN.join(', ')}) ON hr.${tabla} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON hr.${tabla} TO dev_ro`);
}

async function restricciones(knex, tabla, llave) {
  const ck = async (nombre, def) => {
    await knex.raw(`ALTER TABLE hr.${tabla} DROP CONSTRAINT IF EXISTS ${tabla}_${nombre}`);
    await knex.raw(`ALTER TABLE hr.${tabla} ADD CONSTRAINT ${tabla}_${nombre} CHECK (${def})`);
  };
  await ck('source_ck', `source IN ('propuesto','confirmado')`);
  // Confirmar es completo o no es: quién y cuándo, juntos.
  await ck('confirmado_ck', `(source = 'propuesto' AND confirmed_by IS NULL AND confirmed_at IS NULL)
                             OR (source = 'confirmado' AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)`);
  await ck('vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');
  await ck('cierre_ck', `valid_to IS NULL OR btrim(coalesce(ended_note,'')) <> ''`);
  await knex.raw(`ALTER TABLE hr.${tabla} DROP CONSTRAINT IF EXISTS ${tabla}_sin_solape`);
  await knex.raw(`
    ALTER TABLE hr.${tabla} ADD CONSTRAINT ${tabla}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        ${llave} WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  // ── 1. El puente departamento → sucursal y área ─────────────────────────────────────────
  const nuevaMapa = !(await knex.schema.withSchema('hr').hasTable(MAPA));
  if (nuevaMapa) {
    await knex.schema.withSchema('hr').createTable(MAPA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('department_name').notNullable();   // tal cual lo escribe el recibo de NomiPAQ
      t.text('branch_code');                     // suc_code del ERP ('00'..'08'); NULL = no se sabe
      t.text('area_code');                       // code de identity.departments; NULL = no se sabe
      t.text('source').notNullable();            // propuesto | confirmado
      t.text('note');
      t.date('valid_from').notNullable();
      t.date('valid_to');
      t.text('ended_note');
      t.uuid('confirmed_by');
      t.timestamp('confirmed_at', { useTz: true });
      auditoria(knex, t);
    });
  }
  await restricciones(knex, MAPA, 'department_name');
  await knex.raw(`ALTER TABLE hr.${MAPA} DROP CONSTRAINT IF EXISTS ${MAPA}_branch_ck`);
  await knex.raw(`ALTER TABLE hr.${MAPA} ADD CONSTRAINT ${MAPA}_branch_ck CHECK (branch_code IS NULL OR branch_code ~ '^[0-9]{2}$')`);
  await knex.raw(`ALTER TABLE hr.${MAPA} DROP CONSTRAINT IF EXISTS ${MAPA}_name_ck`);
  await knex.raw(`ALTER TABLE hr.${MAPA} ADD CONSTRAINT ${MAPA}_name_ck CHECK (btrim(department_name) <> '' AND department_name = btrim(department_name))`);

  // ── 2. Qué hace con el costo cada concepto patronal ─────────────────────────────────────
  const nuevaConc = !(await knex.schema.withSchema('hr').hasTable(CONC));
  if (nuevaConc) {
    await knex.schema.withSchema('hr').createTable(CONC, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.integer('concept_number').notNullable(); // numeroconcepto de NomiPAQ, tipo «O»
      t.text('concept_name').notNullable();      // como lo nombra NomiPAQ al registrarlo
      t.text('cost_class').notNullable();        // cuota_patronal | subtotal | no_es_costo
      t.text('source').notNullable();
      t.text('note');
      t.date('valid_from').notNullable();
      t.date('valid_to');
      t.text('ended_note');
      t.uuid('confirmed_by');
      t.timestamp('confirmed_at', { useTz: true });
      auditoria(knex, t);
    });
  }
  await restricciones(knex, CONC, 'concept_number');
  await knex.raw(`ALTER TABLE hr.${CONC} DROP CONSTRAINT IF EXISTS ${CONC}_class_ck`);
  await knex.raw(`ALTER TABLE hr.${CONC} ADD CONSTRAINT ${CONC}_class_ck CHECK (cost_class IN ('cuota_patronal','subtotal','no_es_costo'))`);

  await knex.raw(`COMMENT ON TABLE hr.${MAPA} IS '[NE.3.4] A qué sucursal del ERP (branch_code) y área (identity.departments.code) se carga cada departamento del recibo de NomiPAQ. Nace propuesto; RH lo confirma. Cambiar = cerrar la vigencia y abrir otra. NULL = no se sabe.'`);
  await knex.raw(`COMMENT ON TABLE hr.${CONC} IS '[NE.3.4] Qué hace con el costo de nómina cada concepto patronal (tipo O) de NomiPAQ. Las percepciones son costo por definición (D1) y no llevan fila.'`);

  // ── 3. La propuesta: sólo al crear, para no pisar lo que RH ya haya decidido ────────────
  if (nuevaMapa) {
    for (const [nombre, suc, area, nota] of PROPUESTA) {
      await knex.raw(
        `INSERT INTO hr.${MAPA} (tenant_id, department_name, branch_code, area_code, source, note, valid_from)
         VALUES (?, ?, ?, ?, 'propuesto', ?, '2026-01-01')`,
        [T, nombre, suc, area, nota],
      );
    }
  }
  if (nuevaConc) {
    for (const [num, nombre, clase, nota] of CONCEPTOS) {
      await knex.raw(
        `INSERT INTO hr.${CONC} (tenant_id, concept_number, concept_name, cost_class, source, note, valid_from)
         VALUES (?, ?, ?, ?, 'propuesto', ?, '2026-01-01')`,
        [T, num, nombre, clase, nota],
      );
    }
  }
  const { rows: [nm] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${MAPA}`);
  const { rows: [nc] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${CONC}`);
  if (nuevaMapa && nm.n !== PROPUESTA.length) throw new Error(`${TAG} hr.${MAPA}: ${nm.n} filas, se esperaban ${PROPUESTA.length}`);
  if (nuevaConc && nc.n !== CONCEPTOS.length) throw new Error(`${TAG} hr.${CONC}: ${nc.n} filas, se esperaban ${CONCEPTOS.length}`);

  // ── 4. Aislamiento y permisos (ley 8) ───────────────────────────────────────────────────
  await aislar(knex, MAPA);
  await aislar(knex, CONC);

  // ── 5. La vista de movimientos de NomiPAQ ───────────────────────────────────────────────
  const { rows: [h] } = await knex.raw(`
    SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'contpaqi_nom'
       AND c.relname IN ('nom_nom10001','nom_nom10002','nom_nom10003','nom_nom10004','nom_nom10007')`);
  if (h.n < 5) {
    console.log(`${TAG} contpaqi_nom no está completo en esta base (${h.n} de 5 tablas): ${VISTA} NO se crea`);
  } else {
    await knex.raw(`
      CREATE OR REPLACE VIEW ${VISTA} AS
      SELECT p.idperiodo                                        AS period_id,
             p.idtipoperiodo                                    AS period_type,
             p.ejercicio                                        AS fiscal_year,
             p.numeroperiodo                                    AS period_number,
             p.fechainicio::date                                AS period_from,
             p.fechafin::date                                   AS period_to,
             -- NomiPAQ guarda «sin fecha» como 1899-12-30: se publica NULL, no una fecha falsa.
             CASE WHEN p.fechapago > date '1900-01-01' THEN p.fechapago::date END AS paid_on,
             btrim(e.codigoempleado)                            AS employee_code,
             d.descripcion                                      AS current_department,
             c.numeroconcepto                                   AS concept_number,
             c.tipoconcepto                                     AS concept_kind,
             c.descripcion                                      AS concept,
             -- MXN. La nómina no lleva IVA. Medido: ningún importe de 2026 trae más de 2 decimales.
             round(m.importetotal::numeric, 2)                  AS amount
        FROM contpaqi_nom.nom_nom10007 m
        JOIN contpaqi_nom.nom_nom10002 p ON p.idperiodo = m.idperiodo AND p.afectado
        JOIN contpaqi_nom.nom_nom10004 c ON c.idconcepto = m.idconcepto
        JOIN contpaqi_nom.nom_nom10001 e ON e.idempleado = m.idempleado
        LEFT JOIN contpaqi_nom.nom_nom10003 d ON d.iddepartamento = e.iddepartamento
       WHERE c.tipoconcepto IN ('P','O')
         AND m.importetotal <> 0`);
    await knex.raw(`COMMENT ON VIEW ${VISTA} IS '[NE.3.4] Movimientos de percepción (P) y obligación patronal (O) de los periodos afectados de NomiPAQ. Una sola copia: no tiene _repo. Importes en MXN, sin IVA. current_department es el de HOY; el de cada semana sale del recibo.'`);
    for (const rol of ['app_runtime', 'dev_ro']) {
      const { rows } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = ?`, [rol]);
      if (rows.length) await knex.raw(`GRANT SELECT ON ${VISTA} TO ${rol}`);
    }
    console.log(`${TAG} ${VISTA} creada`);
  }

  // ── 6. Pruebas negativas contra esta misma base, y se deshacen ──────────────────────────
  const U = '00000000-0000-0000-0000-000000000001';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT pruebas_ne34');
  const debeFallar = async (nombre, sql, params, patron) => {
    await knex.raw(`SAVEPOINT ${nombre}`);
    let err = null;
    try { await knex.raw(sql, params); } catch (e) { err = e; }
    await knex.raw(`ROLLBACK TO SAVEPOINT ${nombre}`);
    if (!err) throw new Error(`${TAG} ⛔ la base ACEPTÓ ${nombre}`);
    if (!patron.test(String(err.message))) throw new Error(`${TAG} ⛔ ${nombre} falló por otra cosa: ${String(err.message).split('\n')[0]}`);
    return `${nombre}: ${String(err.message).split('\n')[0].slice(0, 60)}`;
  };
  const ins = `INSERT INTO hr.${MAPA} (tenant_id, department_name, branch_code, area_code, source, valid_from) VALUES (?, ?, ?, ?, 'propuesto', ?)`;
  await knex.raw(ins, [T, 'PRUEBA NE34', '01', null, '2030-01-01']);
  const r = [];
  r.push(await debeFallar('solape', ins, [T, 'PRUEBA NE34', '02', null, '2030-06-01'], /sin_solape|exclusion constraint/i));
  r.push(await debeFallar('sucursal_invalida', ins, [T, 'PRUEBA NE34 B', 'PH', null, '2030-01-01'], /branch_ck/i));
  r.push(await debeFallar('nombre_con_espacios', ins, [T, ' PRUEBA NE34 C', '01', null, '2030-01-01'], /name_ck/i));
  r.push(await debeFallar('confirmado_sin_quien',
    `UPDATE hr.${MAPA} SET source = 'confirmado' WHERE department_name = 'PRUEBA NE34'`, [], /confirmado_ck/i));
  r.push(await debeFallar('cierre_sin_motivo',
    `UPDATE hr.${MAPA} SET valid_to = '2030-12-31' WHERE department_name = 'PRUEBA NE34'`, [], /cierre_ck/i));
  r.push(await debeFallar('clase_invalida',
    `INSERT INTO hr.${CONC} (tenant_id, concept_number, concept_name, cost_class, source, valid_from) VALUES (?, 9999, 'x', 'otra', 'propuesto', '2030-01-01')`, [T], /class_ck/i));
  // Control: confirmar completo SÍ se acepta, y cerrar con motivo libera la fecha para otra vigencia.
  await knex.raw(`UPDATE hr.${MAPA} SET source = 'confirmado', confirmed_by = ?, confirmed_at = now() WHERE department_name = 'PRUEBA NE34'`, [U]);
  await knex.raw(`UPDATE hr.${MAPA} SET valid_to = '2030-03-31', ended_note = 'prueba' WHERE department_name = 'PRUEBA NE34'`);
  await knex.raw(ins, [T, 'PRUEBA NE34', '02', null, '2030-04-01']);
  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_ne34');
  const { rows: [quedo] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${MAPA} WHERE department_name LIKE 'PRUEBA NE34%' OR department_name LIKE ' PRUEBA%'`);
  if (quedo.n !== 0) throw new Error(`${TAG} las pruebas dejaron ${quedo.n} fila(s) en hr.${MAPA}`);

  console.log(`${TAG} hr.${MAPA} (${nm.n} propuestas) y hr.${CONC} (${nc.n} conceptos) · ${r.length} rechazos probados en rojo:`);
  for (const x of r) console.log(`${TAG}   ✓ ${x}`);
  console.log(`${TAG}   ✓ control: confirmar completo y cerrar con motivo se aceptan, y la fecha queda libre`);
};

/** Deshace lo que hizo el `up`, y sólo si nadie confirmó nada todavía. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
  for (const t of [CONC, MAPA]) {
    if (!(await knex.schema.withSchema('hr').hasTable(t))) continue;
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t} WHERE source <> 'propuesto' OR valid_to IS NOT NULL OR updated_by IS NOT NULL`);
    if (c.n > 0) throw new Error(`${TAG} hr.${t} tiene ${c.n} fila(s) que decidió una persona: no se borran`);
    await knex.raw(`DROP TABLE IF EXISTS hr.${t}`);
  }
};
