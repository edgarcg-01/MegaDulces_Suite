'use strict';
/**
 * `[CAH.0.4]` — **La regla del préstamo deja de ser un número en una celda.** Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_RH_FRENTE_CAH_CAJA_DE_AHORRO.md` §7 (C0) y §5 (D3).
 *
 * ── Por qué existe ───────────────────────────────────────────────────────────────────────────
 * Ley 5: «una regla de negocio es un dato con dueño y vigencia, nunca un número escrito en el
 * código». En el libro de Excel la tasa del préstamo vive en fórmulas que apuntan a celdas
 * vacías (hecho 2 del plan), así que hoy **no se puede leer cuál rige**. Esta tabla es donde va
 * a vivir, con desde cuándo, hasta cuándo y quién la dictó.
 *
 * ── Nace VACÍA, y eso es lo correcto ────────────────────────────────────────────────────────
 * Los valores son **D3**, que Dirección todavía no firmó. Lo que no depende de D3 es la forma y
 * el invariante, y es lo que entra acá. Cuando D3 llegue, son filas, no una migración de
 * estructura.
 *
 * ── Lo medido antes, en prod, sólo lectura (system_identifier 7688376744939610156, 2026-12-11) ──
 *  · **Nueve** tablas ya llevan vigencia, con **tres** convenciones de nombre distintas
 *    (`valid_from/valid_to` ×6, `starts_on/ends_on` ×2, `vigente_desde/vigente_hasta` ×1).
 *    No hay primitivo compartido: cada una inventó el suyo (ley 9, deuda con nombre).
 *  · ⛔ **Ninguna de las nueve impide que dos reglas valgan a la vez**: `EXCLUDE` en toda la
 *    base = **0**. Las dos que tienen un único con fecha lo tienen sobre `(tenant, code,
 *    valid_from)`, que NO impide el solape: dos filas con distinto `valid_from` y sin fin
 *    conviven sin que nada diga cuál rige.
 *  · `btree_gist` está **disponible en la imagen y sin instalar** (1.8, PostgreSQL 18.7).
 *  · El esquema `hr` tiene 26 tablas, **todas** con `tenant_id` y `FORCE ROW LEVEL SECURITY`.
 *
 * ── La forma, y de dónde sale cada campo ────────────────────────────────────────────────────
 *  · `weeks`: el plazo. El libro vigente trae 10/15/20/25 semanas con tasas distintas.
 *  · `rate_pct` + `rate_basis`: ley 2 — **toda magnitud dice qué es**. Una tasa sin su base no
 *    es un dato: 3 % del plazo, 3 % semanal y 3 % anual son tres reglas distintas. Por eso la
 *    base es obligatoria y acotada, y D3 elige cuál.
 *  · `authority` + `decision_ref`: ley 5 — la regla tiene **dueño** y dice dónde está escrita.
 *
 * ── El invariante, probado acá mismo ────────────────────────────────────────────────────────
 * `EXCLUDE` con `btree_gist`: para un mismo plazo no pueden convivir dos reglas cuyas vigencias
 * se toquen. Al final la migración **lo intenta a propósito** dentro de un savepoint: si la base
 * aceptara el solape, la migración falla y no se aplica. Un candado sin su prueba negativa es
 * una intención (ley 16).
 *
 * ⚠️ Lo que NO entra, y por qué:
 *  · **La cuota semanal** es del ahorrador, no del fondo: cambia persona por persona y es un acto
 *    de `CAH.1.1`, no una regla con vigencia.
 *  · **El interés de cierre de ciclo** («interés proporcional» en el libro): su FORMA es
 *    desconocida — puede no ser una tasa sino un reparto. No se adivina: espera a D3.
 *
 * Idempotente. No toca ninguna tabla existente. No escribe en Kepler ni en ContPAQi.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[cah04_reglas_caja_de_ahorro]';
const TABLA = 'savings_loan_terms';
const BASES = ['del_plazo', 'semanal', 'anual'];
const lista = (xs) => xs.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(',');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. Lo que el EXCLUDE necesita ───────────────────────────────────────────────────────
  // `btree_gist` deja mezclar `=` sobre uuid/int con `&&` sobre un rango en el mismo índice.
  // Es contrib estándar, viene en la imagen, no bloquea nada y se revierte con DROP EXTENSION.
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  // ── 2. La tabla ─────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(TABLA))) {
    await knex.schema.withSchema('hr').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.integer('weeks').notNullable();              // el plazo, en semanas
      t.decimal('rate_pct', 7, 4).notNullable();     // la tasa, en por ciento
      t.text('rate_basis').notNullable();            // del_plazo | semanal | anual
      t.date('valid_from').notNullable();
      t.date('valid_to');                            // NULL = sigue vigente
      t.text('authority').notNullable();             // quién la dictó
      t.text('decision_ref');                        // dónde está escrita (p. ej. «D3»)
      t.text('notes');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.timestamp('deleted_at', { useTz: true });
      t.uuid('deleted_by');
    });
  }

  const ck = async (nombre, def) => {
    await knex.raw(`ALTER TABLE hr.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_${nombre}`);
    await knex.raw(`ALTER TABLE hr.${TABLA} ADD CONSTRAINT ${TABLA}_${nombre} CHECK (${def})`);
  };
  await ck('weeks_ck', 'weeks > 0 AND weeks <= 520');
  await ck('rate_ck', 'rate_pct >= 0');
  await ck('basis_ck', `rate_basis IN (${lista(BASES)})`);
  await ck('vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');

  // ⭐ EL invariante: para un mismo plazo, dos reglas no pueden valer a la vez.
  //    Es lo que a las nueve tablas con vigencia de esta base les falta.
  await knex.raw(`ALTER TABLE hr.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_sin_solape`);
  await knex.raw(`
    ALTER TABLE hr.${TABLA} ADD CONSTRAINT ${TABLA}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        weeks WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);

  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_vigente
                    ON hr.${TABLA} (tenant_id, weeks, valid_from DESC) WHERE deleted_at IS NULL`);

  // El «nace vacía» se mide sobre TODOS los tenants, no sobre uno.
  // ⚠️ Medido en prod el 2026-12-11, porque la primera versión de este comentario decía lo
  //    contrario: `FORCE ROW LEVEL SECURITY` **no alcanza a un superusuario**. La migración corre
  //    como `postgres`, así que acá el conteo ve las filas de cualquier tenant —comprobado con una
  //    fila de otro tenant, dio 1 con RLS forzado y 1 sin forzar—. `FORCE` sólo somete al DUEÑO
  //    cuando el dueño NO es superusuario. Quien copie esto con un rol común sí contaría a ciegas.
  const { rows: [antes] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${TABLA}`);
  if (antes.n !== 0) throw new Error(`${TAG} la tabla nace con ${antes.n} fila(s) y se esperaban 0: alguien ya escribió acá`);

  // ── 3. Aislamiento por tenant (ley 8) ───────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE hr.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE hr.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON hr.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON hr.${TABLA}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  // Sólo lectura por ahora: todavía NO existe el acto que da de alta una regla (ley 8, la llave
  // se reparte cuando el acto existe). El INSERT entra con `CAH.2.x`, no antes.
  await knex.raw(`GRANT SELECT ON hr.${TABLA} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON hr.${TABLA} TO dev_ro`);

  // ── 4. La PRUEBA NEGATIVA, contra esta misma base ───────────────────────────────────────
  // Leer un EXCLUDE no es ejercerlo. Se intenta el solape de verdad y se deshace.
  const T = '00000000-0000-0000-0000-00000000d01c';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT prueba_del_solape');
  const meter = (desde, hasta) => knex.raw(
    `INSERT INTO hr.${TABLA} (tenant_id, weeks, rate_pct, rate_basis, valid_from, valid_to, authority, decision_ref)
     VALUES (?, 10, 1.0, 'del_plazo', ?::date, ?::date, 'prueba de la migración', 'CAH.0.4')`,
    [T, desde, hasta]);
  await meter('2027-01-01', null);
  let rechazo = null;
  try {
    await knex.raw('SAVEPOINT intento_solapado');
    await meter('2027-06-01', null);                       // mismo plazo, vigencias que se tocan
    await knex.raw('ROLLBACK TO SAVEPOINT intento_solapado');
  } catch (e) {
    rechazo = e;
    await knex.raw('ROLLBACK TO SAVEPOINT intento_solapado');
  }
  await knex.raw('ROLLBACK TO SAVEPOINT prueba_del_solape');

  if (!rechazo) throw new Error(`${TAG} ⛔ la base ACEPTÓ dos reglas vigentes a la vez para el mismo plazo: el EXCLUDE no está sirviendo`);
  if (!/sin_solape|exclusion constraint/i.test(String(rechazo.message))) {
    throw new Error(`${TAG} ⛔ el rechazo no vino del EXCLUDE sino de otra cosa: ${String(rechazo.message).split('\n')[0]}`);
  }

  const { rows: [fin] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${TABLA}`);
  if (fin.n !== 0) throw new Error(`${TAG} la prueba dejó ${fin.n} fila(s): el rollback no limpió`);

  console.log(`${TAG} hr.${TABLA} creada vacía · EXCLUDE probado en rojo (${String(rechazo.message).split('\n')[0].slice(0, 70)}) · esperando D3`);
};

exports.down = async function down(knex) {
  if (!(await knex.schema.withSchema('hr').hasTable(TABLA))) return;
  // Corre como `postgres`, que salta RLS: el conteo ve TODOS los tenants (medido, ver up()).
  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${TABLA}`);
  if (c.n > 0) throw new Error(`${TAG} hr.${TABLA} tiene ${c.n} regla(s): una regla vigente no se borra, se cierra con valid_to`);
  await knex.raw(`DROP TABLE IF EXISTS hr.${TABLA}`);
  // btree_gist NO se desinstala: puede haberlo pedido otro objeto después.
};
