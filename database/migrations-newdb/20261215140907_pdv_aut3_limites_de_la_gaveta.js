'use strict';
/**
 * `[PDV.AUT]` AUT.3 R1 — **Los límites de la gaveta dejan de estar escritos en el código.** Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_PDV_PUNTO_DE_VENTA.md` §0.1f, ficha con el «sí» de Edgar a DL1–DL4 (2026-12-15).
 *
 * ── Por qué existe ───────────────────────────────────────────────────────────────────────────
 * Ley 5: una regla de negocio es un dato con dueño y vigencia. La caja de la Suite traía el aviso y el máximo de
 * efectivo en la gaveta como dos constantes (las de una sola sucursal) para todas las cajas. Y Kepler no es la fuente
 * que la reemplace (decisión DI: la caja no depende de Kepler): ahí el aviso y el máximo se TECLEAN en cada apertura
 * de turno.
 *
 * ── Lo medido antes (prod, sólo lectura, system_identifier 7688376744939610156, 2026-12-15) ─────
 *  · `analytics.cash_cuts` (los turnos de Kepler, 90 días): una misma caja llegó a tener 15 parejas distintas de
 *    aviso y máximo; hay turnos con los dos en cero, con el aviso por encima del máximo y con cifras diez veces
 *    arriba de las de su caja. Lo más repetido sí es estable por sucursal, y en las dos tiendas grandes cambia por
 *    caja. Por eso: una regla por sucursal y, cuando haga falta, una distinta para un equipo (DL1).
 *  · Ninguna cifra del negocio va en este archivo: el repo es público. Los valores los captura quien tiene la llave
 *    (R2), no una migración.
 *
 * ── La forma ─────────────────────────────────────────────────────────────────────────────────
 *  · `device_id` NULL = la regla de toda la sucursal; con valor, la de ese equipo, que gana sobre la de la sucursal.
 *  · `warn_at` / `max_at`: efectivo físico en la gaveta, en pesos (`currency` = MXN). El aviso pide un retiro; el
 *    máximo frena el siguiente ticket hasta que se haga. El aviso es MENOR que el máximo, y los dos mayores que cero:
 *    lo que Kepler aceptaba (ceros, aviso arriba del máximo) aquí no entra.
 *  · `valid_from` inclusive, `valid_to` EXCLUSIVO (el primer día que ya no rige); NULL = sigue vigente.
 *  · Dueño (DL2): `set_by` y `reason` son obligatorios. Cerrar una regla dice quién y cuándo (`closed_by`/`closed_at`).
 *
 * ── El invariante, probado aquí mismo ────────────────────────────────────────────────────────
 * `EXCLUDE` con `btree_gist`: para la misma sucursal y el mismo alcance (la sucursal entera, o un equipo) no pueden
 * convivir dos reglas cuyas vigencias se toquen. La migración lo INTENTA a propósito dentro de un savepoint; si la base
 * aceptara el solape, la migración falla y no se registra (ley 16: un candado sin su prueba negativa es una intención).
 *
 * ── Permisos de la app ───────────────────────────────────────────────────────────────────────
 * R1 sólo LEE (la caja baja su límite). El esquema `commercial` regala UPDATE y DELETE a `app_runtime` en toda tabla
 * nueva (default privileges de `20260526100001`): se revocan explícitamente y se verifica. El alta y el cierre de una
 * regla entran con R2, junto con su llave.
 *
 * Idempotente. Tabla nueva, vacía: no toca ninguna tabla existente. No escribe en Kepler.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_aut3_limites_de_la_gaveta]';
const TABLA = 'pos_cash_limits';
const SIN_EQUIPO = '00000000-0000-0000-0000-000000000000';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // `btree_gist` ya lo instaló `cah04` (2026-12-11); IF NOT EXISTS por si esta base no lo tiene.
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.raw(`
      CREATE TABLE commercial.${TABLA} (
        tenant_id       uuid          NOT NULL,
        id              uuid          NOT NULL DEFAULT gen_random_uuid(),
        warehouse_code  varchar(10)   NOT NULL,
        -- NULL: la regla de toda la sucursal. Con valor: la de ese equipo, que gana sobre la de la sucursal.
        device_id       uuid,
        -- Efectivo físico en la gaveta, en pesos.
        warn_at         numeric(12,2) NOT NULL,
        max_at          numeric(12,2) NOT NULL,
        currency        char(3)       NOT NULL DEFAULT 'MXN',
        -- valid_from inclusive; valid_to EXCLUSIVO (primer día que ya no rige); NULL = sigue vigente.
        valid_from      date          NOT NULL,
        valid_to        date,
        set_by          varchar(80)   NOT NULL,
        reason          text          NOT NULL,
        closed_by       varchar(80),
        closed_at       timestamptz,
        created_at      timestamptz   NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT ${TABLA}_warehouse_chk CHECK (btrim(warehouse_code) <> ''),
        CONSTRAINT ${TABLA}_montos_chk CHECK (warn_at > 0 AND max_at > warn_at),
        CONSTRAINT ${TABLA}_moneda_chk CHECK (currency = 'MXN'),
        CONSTRAINT ${TABLA}_vigencia_chk CHECK (valid_to IS NULL OR valid_to > valid_from),
        CONSTRAINT ${TABLA}_dueno_chk CHECK (btrim(set_by) <> '' AND btrim(reason) <> ''),
        CONSTRAINT ${TABLA}_cierre_chk CHECK ((closed_at IS NULL) = (closed_by IS NULL)),
        CONSTRAINT fk_${TABLA}_tenant
          FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT,
        CONSTRAINT fk_${TABLA}_device
          FOREIGN KEY (tenant_id, device_id) REFERENCES commercial.pos_devices (tenant_id, id) ON DELETE RESTRICT
      )`);
    await knex.raw(`
      COMMENT ON TABLE commercial.${TABLA} IS
        '[PDV.AUT] AUT.3 Aviso y maximo de efectivo en la gaveta de las cajas de la Suite, por sucursal o por equipo, con vigencia y dueno. Sin solape (EXCLUDE).'`);
  }

  // ⭐ EL invariante: mismo tenant, misma sucursal, mismo alcance → vigencias que no se tocan.
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_sin_solape`);
  await knex.raw(`
    ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        warehouse_code WITH =,
        (COALESCE(device_id, '${SIN_EQUIPO}'::uuid)) WITH =,
        daterange(valid_from, valid_to, '[)') WITH &&
      )`);

  const { rows: [antes] } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${TABLA}`);
  if (antes.n !== 0) throw new Error(`${TAG} la tabla nace con ${antes.n} fila(s) y se esperaban 0`);

  // ── Aislamiento por tenant (ley 8) ────────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON commercial.${TABLA}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON commercial.${TABLA}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);

  // ── R1 sólo lee ───────────────────────────────────────────────────────────────────────────
  await knex.raw(`REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT ON commercial.${TABLA} TO app_runtime`);
  const { rows: [p] } = await knex.raw(`
    SELECT has_table_privilege('app_runtime', 'commercial.${TABLA}', 'SELECT') AS sel,
           has_table_privilege('app_runtime', 'commercial.${TABLA}', 'INSERT') AS ins,
           has_table_privilege('app_runtime', 'commercial.${TABLA}', 'UPDATE') AS upd,
           has_table_privilege('app_runtime', 'commercial.${TABLA}', 'DELETE') AS del`);
  if (!p.sel || p.ins || p.upd || p.del) throw new Error(`${TAG} los permisos de app_runtime no quedaron en sólo lectura: ${JSON.stringify(p)}`);

  // ── La PRUEBA NEGATIVA, contra esta misma base ────────────────────────────────────────────
  const T = '00000000-0000-0000-0000-00000000d01c';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT prueba_de_limites');
  const meter = (desde, hasta, aviso = 100, maximo = 200) => knex.raw(
    `INSERT INTO commercial.${TABLA} (tenant_id, warehouse_code, warn_at, max_at, valid_from, valid_to, set_by, reason)
     VALUES (?, 'ZZPRUEBA', ?, ?, ?::date, ?::date, 'prueba de la migración', 'AUT.3')`,
    [T, aviso, maximo, desde, hasta]);
  const rechaza = async (fn) => {
    await knex.raw('SAVEPOINT intento');
    // Se lee el código y la restricción que da Postgres, no el texto: knex antepone el SQL (de varias líneas) al
    // mensaje, y la primera línea del texto es el INSERT, nunca el error (medido al aplicarla en prod, 2026-12-15).
    try { await fn(); } catch (e) { await knex.raw('ROLLBACK TO SAVEPOINT intento'); return `${e.code} ${e.constraint || '(sin restricción)'}`; }
    await knex.raw('ROLLBACK TO SAVEPOINT intento');
    return null;
  };
  await meter('2027-01-01', '2027-02-01');
  const solape = await rechaza(() => meter('2027-01-15', null));
  // El que empieza el día en que el otro deja de regir NO se toca: valid_to es exclusivo.
  const contiguo = await rechaza(() => meter('2027-02-01', null));
  const avisoArriba = await rechaza(() => meter('2028-01-01', null, 300, 200));
  const enCero = await rechaza(() => meter('2029-01-01', null, 0, 0));
  await knex.raw('ROLLBACK TO SAVEPOINT prueba_de_limites');

  if (!solape || !/^23P01 pos_cash_limits_sin_solape$/.test(solape)) {
    throw new Error(`${TAG} ⛔ la base aceptó dos límites vigentes a la vez para la misma sucursal: ${solape}`);
  }
  if (contiguo) throw new Error(`${TAG} ⛔ la base rechazó un límite que empieza justo cuando el otro deja de regir: ${contiguo}`);
  if (!avisoArriba || !/^23514 pos_cash_limits_montos_chk$/.test(avisoArriba)) throw new Error(`${TAG} ⛔ la base aceptó un aviso arriba del máximo: ${avisoArriba}`);
  if (!enCero || !/^23514 pos_cash_limits_montos_chk$/.test(enCero)) throw new Error(`${TAG} ⛔ la base aceptó límites en cero: ${enCero}`);

  const { rows: [fin] } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${TABLA}`);
  if (fin.n !== 0) throw new Error(`${TAG} la prueba dejó ${fin.n} fila(s): el rollback no limpió`);

  console.log(`${TAG} commercial.${TABLA} creada vacía · solape, aviso arriba y ceros rechazados; contiguo aceptado · app_runtime sólo lee`);
};

/** Deshace lo que hizo el `up`. Con reglas dentro no se borra (una regla se cierra con valid_to). */
exports.down = async function down(knex) {
  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) return;
  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${TABLA}`);
  if (c.n > 0) throw new Error(`${TAG} commercial.${TABLA} tiene ${c.n} regla(s): no se borra`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.${TABLA}`);
};
