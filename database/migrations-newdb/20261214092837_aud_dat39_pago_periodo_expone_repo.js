'use strict';
/**
 * `[AUD-DAT.39]` — `contpaqi_ods.v_nomina_pago_periodo` expone `source_repo`, para que una suma de
 * dinero pueda declarar qué repositorio de ContPAQi cubre.
 *
 * El ODS trae la misma nómina en tres repositorios (`12677b5d`, `1c7bf869` y `d112b0ed`), y esta
 * vista los mezclaba sin forma de separarlos: sumar `net_paid` contaba cada peso dos o tres veces.
 * Es el mismo arreglo que `v_nomina_detalle_concepto` ya trae de nacimiento
 * (`20261210141228_nomina_detalle_por_concepto_ods.js`).
 *
 * ── Lo medido antes (sólo lectura, pg-prod, clúster 7688376744939610156, 2026-12-14) ──────────
 *  · La vista lee `contpaqi_nom.add_nomina`, que lleva `_repo` en su clave primaria: tres repos.
 *  · ⛔ La vista hermana `v_nomina_empleado` NO tiene este defecto: lee `contpaqi_nom.nom_nom10001`,
 *    el padrón de la empresa en NomiPAQ, que es UNA sola fuente y no tiene `_repo`. AUD-DAT.39 la
 *    acusaba junto con ésta; medido, no se toca.
 *  · Consumidores de esta vista: `nomina-cola.service.ts`, `nomina-puente.service.ts` y
 *    `nomina-periodos.service.ts`. Ninguno nombra columnas por posición ni hace `select *`: una
 *    columna agregada AL FINAL no les cambia nada.
 *  · ACL antes: `postgres=arwdDxtm, app_runtime=r, dev_ro=r`. `CREATE OR REPLACE VIEW` la conserva;
 *    igual se vuelve a otorgar, por si una base de pruebas la creó sin ella.
 *
 * ⚠️ Postgres sólo deja AGREGAR columnas al final con `CREATE OR REPLACE VIEW`; por eso
 *    `source_repo` va última y el resto de la definición se copia tal cual está en prod.
 *
 * Idempotente: si la columna ya está, no hace nada.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'contpaqi_ods.v_nomina_pago_periodo';

const CUERPO = `
    numempleadorec AS employee_code,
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
    puestorec AS "position"`;

async function existeVista(knex) {
  const r = await knex.raw(`select to_regclass(?) is not null as hay`, [VISTA]);
  return r.rows[0].hay === true;
}

async function tieneColumna(knex) {
  const r = await knex.raw(
    `select 1 from information_schema.columns
      where table_schema = 'contpaqi_ods' and table_name = 'v_nomina_pago_periodo' and column_name = 'source_repo'`,
  );
  return r.rows.length > 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // El ODS de nómina puede no estar en una base de pruebas: se dice y no se finge que corrió.
  if (!(await existeVista(knex))) {
    console.log(`[AUD-DAT.39] ${VISTA} no existe en esta base: nada que cambiar`);
    return;
  }
  if (await tieneColumna(knex)) {
    console.log(`[AUD-DAT.39] ${VISTA} ya expone source_repo: nada que cambiar`);
    return;
  }

  await knex.raw(`
    CREATE OR REPLACE VIEW ${VISTA} AS
    SELECT ${CUERPO},
    n._repo AS source_repo
    FROM contpaqi_nom.add_nomina n`);

  await knex.raw(`comment on view ${VISTA} is
    '[AUD-DAT.39] Un renglon por recibo de nomina timbrado. El ODS trae la misma nomina en mas de un repositorio de ContPAQi: toda SUMA filtra por source_repo (ver libs/hr/src/lib/nomina/repo-de-nomina.ts) y deduplica por (persona, semana), porque dentro de un mismo repositorio hay recibos cargados dos veces (AUD-DAT.41). Importes en MXN.'`);

  for (const rol of ['app_runtime', 'dev_ro']) {
    const existe = await knex.raw(`select 1 from pg_roles where rolname = ?`, [rol]);
    if (existe.rows.length) await knex.raw(`grant select on ${VISTA} to ${rol}`);
    else console.log(`[AUD-DAT.39] el rol ${rol} no existe en esta base: GRANT omitido`);
  }

  // Lo que la vista dice ahora, acotado a un mes para no recorrerla entera en horario hábil.
  const r = await knex.raw(`
    select source_repo, count(*)::int recibos, max(paid_on)::date::text ultimo
      from ${VISTA}
     where paid_on >= date '2026-11-01'
     group by 1 order by 1`);
  for (const f of r.rows) {
    console.log(`[AUD-DAT.39] ${f.source_repo}: ${f.recibos} recibos desde nov-2026, ultimo pago ${f.ultimo}`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la vista vuelve a su forma sin `source_repo`. */
exports.down = async function down(knex) {
  if (!(await existeVista(knex)) || !(await tieneColumna(knex))) return;
  // Quitar una columna exige recrear la vista; las ACL no sobreviven al DROP y se devuelven.
  await knex.raw(`DROP VIEW ${VISTA}`);
  await knex.raw(`CREATE VIEW ${VISTA} AS SELECT ${CUERPO} FROM contpaqi_nom.add_nomina n`);
  for (const rol of ['app_runtime', 'dev_ro']) {
    const existe = await knex.raw(`select 1 from pg_roles where rolname = ?`, [rol]);
    if (existe.rows.length) await knex.raw(`grant select on ${VISTA} to ${rol}`);
  }
};
