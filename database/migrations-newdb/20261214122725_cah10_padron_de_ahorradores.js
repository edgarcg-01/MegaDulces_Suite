'use strict';
/**
 * `[CAH.1.0a/b/c]` — **El padrón: la caja de ahorro deja de derivarse del recibo.** Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_RH_FRENTE_CAH_CAJA_DE_AHORRO.md` §7 (C0) y §1.12 (hechos 111–120).
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * Hoy la caja de ahorro **no puede dar de alta ni de baja a nadie**, y eso no es un item que
 * faltó: es la premisa. Medido en prod el 2026-12-14 (system_identifier 7688376744939610156):
 *  · el módulo publica **8 endpoints**; los **4** que escriben son de SEMANA — ninguno toca a una persona;
 *  · tablas de padrón o membresía en toda la base: **0**;
 *  · cuentas de `cashbook` con `holder_kind='empleado'`: **0** — las abre `asentarSemana` como
 *    efecto colateral, y una cuenta del libro es **inmutable**;
 *  · el padrón de hoy ES el recibo: `verPadron` lee `contpaqi_ods.v_nomina_detalle_concepto`.
 * O sea: nómina decide quién ahorra y cuánto, y el fondo se entera después. Un fondo hace lo
 * contrario — inscribe, dicta la cuota, y usa el recibo como **testigo**. Estas tres tablas son
 * donde esa decisión pasa a vivir.
 *
 * ⭐ El Excel que se reemplaza SÍ tenía padrón, con su columna `No.` y su `ESTATUS`
 * (`SI AHORRA`, `NO AHORRA`, `INACTIVO POR INCAPACIDAD`, `FUERA DE CAJA`). El reemplazo no puede
 * hacer menos que lo reemplazado.
 *
 * ── La forma, y por qué son TRES tablas y no una ────────────────────────────────────────────
 *  · `savings_members` — **quién es socio**: su número de ahorrador, desde cuándo y quién lo
 *    autorizó. La baja es `left_on`, nunca un DELETE (ley 3).
 *  · `savings_member_quotas` — **cuánto ahorra**, con vigencia. Separada porque cambiar la cuota
 *    es otro acto, con otra autoridad, y porque la semana asentada necesita la cuota **de esa
 *    semana**, no la de hoy.
 *  · `savings_member_periods` — **en qué estado está**, con vigencia: `activo` | `suspendido`.
 *    Separada de la cuota porque una incapacidad no borra la cuota: la pausa. Una suspensión con
 *    cuota en 0 perdería la diferencia entre «no le toca descontar» y «ahorra cero».
 *
 * ── Lo medido antes, en prod, sólo lectura (2026-12-14) ─────────────────────────────────────
 *  · `hr` tiene **30** tablas; ninguna se llama `savings_member*`: el nombre está libre (ley 9).
 *  · `hr` nombra a la persona de dos maneras: `person_code` (asistencia) y **`employee_code`**
 *    (`hr.employees`, `payroll_cheque_*`). El código de caja de ahorro ya usa `employee_code`:
 *    se mantiene, para no abrir una tercera convención.
 *  · **No existe** ninguna columna de número de socio en toda la base: el número de ahorrador es
 *    nuevo de verdad (las dos coincidencias, `b10_socios` y `canasta_socios`, son de analytics y
 *    no tienen que ver).
 *  · ⭐ En `hr` los privilegios POR DEFECTO dan **sólo SELECT a `dev_ro`** — a diferencia de
 *    `commercial`/`logistics`/`budget`, acá una tabla nueva **no** nace editable por la app.
 *    Aun así los permisos se escriben explícitos, para no depender de esa diferencia.
 *  · El dinero en esta base se nombra **`amount_minor bigint` + `currency char(3)`**
 *    (`cashbook.entry_lines`, `drawer_limits`, `findings`): se copia, no se inventa otra.
 *  · `btree_gist` ya quedó instalado por `CAH.0.4`.
 *
 * ── Los invariantes, los tres probados acá mismo ────────────────────────────────────────────
 *  1. **Dos socios no pueden tomar el mismo número** (único parcial).
 *  2. **Dos cuotas no pueden valer a la vez** para la misma persona (EXCLUDE).
 *  3. **Dos estados no pueden valer a la vez** para la misma persona (EXCLUDE).
 * Al final se intentan los tres a propósito dentro de savepoints: si la base aceptara cualquiera,
 * la migración falla y no se aplica. Un candado sin su prueba negativa es una intención (ley 16).
 *
 * ⚠️ Deuda con nombre, declarada y no frenada por la base: **un tramo de estado no puede pasarse
 * de la fecha de baja**. Eso exigiría un disparador; hoy lo garantiza el acto (C1/C2), que cierra
 * el tramo y pone `left_on` en la misma transacción. Si aparece un tramo abierto con `left_on`
 * puesto, es un defecto del acto, no de los datos.
 *
 * ⚠️ Lo que NO entra: las cuentas de `cashbook` del socio. Abrirlas es parte del ACTO de alta
 * (C2), no de la estructura — y es justo lo que hoy pasa mal, como efecto colateral de asentar.
 *
 * Nacen vacías. Idempotente. No toca ninguna tabla existente. No escribe en Kepler ni en ContPAQi.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[cah10_padron_de_ahorradores]';
const M = 'savings_members';
const Q = 'savings_member_quotas';
const P = 'savings_member_periods';
const ESTADOS = ['activo', 'suspendido'];
const lista = (xs) => xs.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(',');

/** Las seis columnas de auditoría que lleva toda tabla de esta base (ley 8). */
const auditoria = (t, knex) => {
  t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('created_by');
  t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('updated_by');
  t.timestamp('deleted_at', { useTz: true });
  t.uuid('deleted_by');
};

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  const ck = async (tabla, nombre, def) => {
    await knex.raw(`ALTER TABLE hr.${tabla} DROP CONSTRAINT IF EXISTS ${tabla}_${nombre}`);
    await knex.raw(`ALTER TABLE hr.${tabla} ADD CONSTRAINT ${tabla}_${nombre} CHECK (${def})`);
  };

  // ── 1. QUIÉN es socio ───────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(M))) {
    await knex.schema.withSchema('hr').createTable(M, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('employee_code').notNullable();      // la convención de hr.employees
      t.integer('member_no').notNullable();       // el `No.` del libro; no se reutiliza
      t.date('joined_on').notNullable();          // desde cuándo es socio
      t.date('left_on');                          // NULL = sigue siendo socio
      t.text('left_reason');                      // por qué salió; obligatorio si hay left_on
      t.text('authority').notNullable();          // quién autorizó el alta (ley 5)
      t.text('decision_ref');
      t.text('notes');
      auditoria(t, knex);
    });
  }
  await ck(M, 'member_no_ck', 'member_no > 0');
  await ck(M, 'baja_ck', "left_on IS NULL OR (left_on >= joined_on AND left_reason IS NOT NULL AND btrim(left_reason) <> '')");
  await ck(M, 'employee_code_ck', "btrim(employee_code) <> ''");

  // ⭐ INVARIANTE 1: el número de ahorrador no se repite NI se reutiliza. Sin `left_on IS NULL`
  //    a propósito: quien se fue conserva su número para siempre, porque su historia lo nombra.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${M}_numero
                    ON hr.${M} (tenant_id, member_no) WHERE deleted_at IS NULL`);
  // Y una persona no puede estar inscrita dos veces A LA VEZ. Reingresar después de una baja sí
  // se puede: es una fila nueva, con número nuevo, y la historia anterior queda intacta.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${M}_persona_abierta
                    ON hr.${M} (tenant_id, employee_code) WHERE deleted_at IS NULL AND left_on IS NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${M}_persona
                    ON hr.${M} (tenant_id, employee_code) WHERE deleted_at IS NULL`);

  // ── 2. CUÁNTO ahorra, con vigencia ──────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(Q))) {
    await knex.schema.withSchema('hr').createTable(Q, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('member_id').notNullable().references('id').inTable('hr.savings_members');
      t.bigInteger('weekly_amount_minor').notNullable();   // centavos, como cashbook
      t.specificType('currency', 'char(3)').notNullable().defaultTo('MXN');
      t.date('valid_from').notNullable();
      t.date('valid_to');                                   // NULL = sigue vigente
      t.text('authority').notNullable();
      t.text('decision_ref');
      t.text('notes');
      auditoria(t, knex);
    });
  }
  await ck(Q, 'monto_ck', 'weekly_amount_minor > 0');
  await ck(Q, 'moneda_ck', "currency = 'MXN'");
  await ck(Q, 'vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');

  // Ley 2: toda magnitud dice QUÉ ES, y el comentario viaja con el dato, no con el archivo.
  await knex.raw(`COMMENT ON COLUMN hr.${Q}.weekly_amount_minor IS
    'Cuota semanal de ahorro, en centavos de MXN. Es una RETENCIÓN NETA del recibo: no lleva impuestos ni los causa. Es lo que el fondo DICTA; lo que el recibo descontó se compara contra esto (CAH.1.0d).'`);

  // ⭐ INVARIANTE 2: dos cuotas no pueden valer a la vez para la misma persona.
  await knex.raw(`ALTER TABLE hr.${Q} DROP CONSTRAINT IF EXISTS ${Q}_sin_solape`);
  await knex.raw(`
    ALTER TABLE hr.${Q} ADD CONSTRAINT ${Q}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        member_id WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${Q}_vigente
                    ON hr.${Q} (tenant_id, member_id, valid_from DESC) WHERE deleted_at IS NULL`);

  // ── 3. EN QUÉ ESTADO está, con vigencia ─────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(P))) {
    await knex.schema.withSchema('hr').createTable(P, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('member_id').notNullable().references('id').inTable('hr.savings_members');
      t.text('status').notNullable();            // activo | suspendido
      t.text('reason');                          // por qué; obligatorio al suspender
      t.date('valid_from').notNullable();
      t.date('valid_to');
      t.text('authority').notNullable();
      t.text('notes');
      auditoria(t, knex);
    });
  }
  await ck(P, 'status_ck', `status IN (${lista(ESTADOS)})`);
  await ck(P, 'vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');
  await ck(P, 'motivo_ck', "status <> 'suspendido' OR (reason IS NOT NULL AND btrim(reason) <> '')");

  // ⭐ INVARIANTE 3: dos estados no pueden valer a la vez para la misma persona.
  await knex.raw(`ALTER TABLE hr.${P} DROP CONSTRAINT IF EXISTS ${P}_sin_solape`);
  await knex.raw(`
    ALTER TABLE hr.${P} ADD CONSTRAINT ${P}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        member_id WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${P}_vigente
                    ON hr.${P} (tenant_id, member_id, valid_from DESC) WHERE deleted_at IS NULL`);

  // ── 4. Nacen vacías (se mide sobre TODOS los tenants: corre como postgres, que salta RLS) ──
  for (const t of [M, Q, P]) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n !== 0) throw new Error(`${TAG} hr.${t} nace con ${c.n} fila(s) y se esperaban 0`);
  }

  // ── 5. Aislamiento por tenant (ley 8) ───────────────────────────────────────────────────
  for (const t of [M, Q, P]) {
    await knex.raw(`ALTER TABLE hr.${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE hr.${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS ${t}_tenant ON hr.${t}`);
    await knex.raw(`CREATE POLICY ${t}_tenant ON hr.${t}
                      USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
    // INSERT y UPDATE porque los actos (inscribir, cambiar cuota, suspender, dar de baja) entran
    // con C2 y sólo AGREGAN filas o CIERRAN una vigencia. ⛔ DELETE no: una membresía no se borra,
    // se da de baja (ley 3). Se revoca explícito para no depender del default del esquema.
    await knex.raw(`GRANT SELECT, INSERT, UPDATE ON hr.${t} TO app_runtime`);
    await knex.raw(`REVOKE DELETE, TRUNCATE ON hr.${t} FROM app_runtime`);
    await knex.raw(`GRANT SELECT ON hr.${t} TO dev_ro`);
  }

  // ── 6. LAS TRES PRUEBAS NEGATIVAS, contra esta misma base ───────────────────────────────
  // Leer un candado no es ejercerlo.
  const T = '00000000-0000-0000-0000-00000000d01c';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT pruebas_del_padron');

  /** Corre `fn` esperando que la base la RECHACE; devuelve el error o null. */
  const debeRechazar = async (fn) => {
    await knex.raw('SAVEPOINT intento');
    try {
      await fn();
      await knex.raw('ROLLBACK TO SAVEPOINT intento');
      return null;
    } catch (e) {
      await knex.raw('ROLLBACK TO SAVEPOINT intento');
      return e;
    }
  };

  const socio = async (code, no) => {
    const { rows: [r] } = await knex.raw(
      `INSERT INTO hr.${M} (tenant_id, employee_code, member_no, joined_on, authority, decision_ref)
       VALUES (?, ?, ?, '2026-01-03'::date, 'prueba de la migración', 'CAH.1.0a') RETURNING id`,
      [T, code, no]);
    return r.id;
  };
  const cuota = (mid, desde, hasta) => knex.raw(
    `INSERT INTO hr.${Q} (tenant_id, member_id, weekly_amount_minor, valid_from, valid_to, authority)
     VALUES (?, ?, 50000, ?::date, ?::date, 'prueba de la migración')`, [T, mid, desde, hasta]);
  const tramo = (mid, st, desde, hasta) => knex.raw(
    `INSERT INTO hr.${P} (tenant_id, member_id, status, reason, valid_from, valid_to, authority)
     VALUES (?, ?, ?, 'prueba', ?::date, ?::date, 'prueba de la migración')`, [T, mid, st, desde, hasta]);

  const id = await socio('PRUEBA-CAH-1', 999001);

  const fallas = [];
  /**
   * ⛔⛔ Cómo se LEE el rechazo, y por qué no por su texto.
   *
   * El `message` de knex es `<SQL> - <error de pg>`, así que con un INSERT de varias líneas la
   * PRIMERA LÍNEA NO TRAE EL ERROR — está vacía. Medido el 2026-12-14 contra esta misma base:
   * una primera versión de esta prueba miraba `message.split(un salto de linea)[0]` y leyó los cuatro
   * rechazos como «rechazado, pero por otra cosa», con lo que la migración se negó a aplicarse.
   * Los candados estaban bien; ciego estaba el instrumento que los medía.
   *
   * Lo que se mira ahora es lo que Postgres informa como DATO, no como prosa: `e.code` (la clase
   * del rechazo) y `e.constraint` (el nombre exacto del candado). Es más estricto que antes:
   * un rechazo del candado equivocado ya no pasaría.
   */
  const probar = async (nombre, esperado, fn) => {
    const e = await debeRechazar(fn);
    if (!e) { fallas.push(`${nombre}: la base lo ACEPTÓ`); return; }
    const code = e.code ?? null;
    const candado = e.constraint ?? null;
    const detalle = `code=${code} constraint=${candado}`;
    if (code !== esperado.code) {
      fallas.push(`${nombre}: se esperaba ${esperado.code} y vino ${detalle} — ${String(e.message).replace(/\s+/g, ' ').trim().slice(0, 140)}`);
      return;
    }
    // ⚠️ Dos de los cinco candados son ÍNDICES únicos parciales, no restricciones (una restricción
    //    no admite `WHERE`). Postgres informa el nombre del índice en `constraint`, pero eso no se
    //    pudo ejercer desde esta sesión —el rol de la laptop es de sólo lectura—, así que el nombre
    //    también se busca en el mensaje: si `constraint` viniera vacío, la prueba sigue exigiendo
    //    que el rechazo NOMBRE a ese candado y no a otro. No se afloja cuál, sólo de dónde se lee.
    const nombraElCandado = candado === esperado.candado
      || (candado === null && new RegExp(`\\b${esperado.candado}\\b`).test(String(e.message)));
    if (!nombraElCandado) {
      fallas.push(`${nombre}: lo rechazó OTRO candado — se esperaba ${esperado.candado} y vino ${detalle}`);
      return;
    }
    console.log(`${TAG}   ✓ ${nombre} — ${detalle}`);
  };

  await probar('1. número repetido', { code: '23505', candado: `ux_${M}_numero` },
    () => socio('PRUEBA-CAH-2', 999001));
  await probar('1b. persona inscrita dos veces a la vez', { code: '23505', candado: `ux_${M}_persona_abierta` },
    () => socio('PRUEBA-CAH-1', 999002));

  await cuota(id, '2026-01-03', null);
  await probar('2. dos cuotas vigentes a la vez', { code: '23P01', candado: `${Q}_sin_solape` },
    () => cuota(id, '2026-06-01', null));

  await tramo(id, 'activo', '2026-01-03', null);
  await probar('3. dos estados vigentes a la vez', { code: '23P01', candado: `${P}_sin_solape` },
    () => tramo(id, 'suspendido', '2026-06-01', null));

  // Y un control que NO es de solape: una baja sin motivo no se puede registrar.
  await probar('4. baja sin motivo', { code: '23514', candado: `${M}_baja_ck` },
    () => knex.raw(`UPDATE hr.${M} SET left_on = '2026-12-01'::date WHERE id = ?`, [id]));

  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_del_padron');

  if (fallas.length) throw new Error(`${TAG} ⛔ ${fallas.length} candado(s) no sirven:\n  · ${fallas.join('\n  · ')}`);

  for (const t of [M, Q, P]) {
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n !== 0) throw new Error(`${TAG} la prueba dejó ${c.n} fila(s) en hr.${t}: el rollback no limpió`);
  }

  console.log(`${TAG} hr.${M} + hr.${Q} + hr.${P} creadas vacías · 5 candados probados en rojo por su código de pg y su nombre · el alta la trae CAH.1.0a (C2)`);
};

exports.down = async function down(knex) {
  // Corre como `postgres`, que salta RLS: el conteo ve TODOS los tenants.
  for (const t of [P, Q, M]) {
    if (!(await knex.schema.withSchema('hr').hasTable(t))) continue;
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t}`);
    if (c.n > 0) throw new Error(`${TAG} hr.${t} tiene ${c.n} fila(s): un padrón no se borra, se da de baja`);
  }
  await knex.raw(`DROP TABLE IF EXISTS hr.${P}`);
  await knex.raw(`DROP TABLE IF EXISTS hr.${Q}`);
  await knex.raw(`DROP TABLE IF EXISTS hr.${M}`);
  // btree_gist NO se desinstala: lo pidió antes CAH.0.4.
};
