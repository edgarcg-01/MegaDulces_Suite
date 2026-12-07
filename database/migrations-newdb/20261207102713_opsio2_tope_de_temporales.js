'use strict';
/**
 * `[OPS.IO.2]` — Tope de archivos temporales por proceso: `ALTER DATABASE <esta base> SET temp_file_limit = '10GB'`.
 * Hoy es `-1` (sin límite): una consulta desbocada (un JOIN sin condición, un orden de una tabla entera) escribe
 * temporales hasta llenar el disco, y en `md` el disco lleno NO es una consulta que falla: es el kubelet desalojando
 * `pg-prod` por DiskPressure (ya pasó dos veces, VL.9.10b y OPS.DISCO.3). Con el tope, esa consulta muere sola con
 * `temporary file size exceeds temp_file_limit` y el resto de prod sigue.
 *
 * ── Lo medido antes (sólo lectura, prod `md`, 2026-12-07) ──────────────────────────────────
 *  · `temp_file_limit = -1` (default) en `pg-prod`; 337 GB de temporales acumulados (`pg_stat_database`).
 *  · El que más escribe por llamada (`pg_stat_statements` desde el 2026-11-30): `REFRESH … mv_new_products`, 134 GB en
 *    333 llamadas = **~400 MB de media**; `stg_rplan` ~60 MB; `drenar_existencia()` ~9 MB.
 *  · ⚠️ El PICO por llamada está NO MEDIDO: `pg_stat_statements` sólo da totales y el log del pod (que registra cada
 *    temporal, `log_temp_files = 0`) guarda ~1 h: ahí el mayor fue 108 MB en 10 archivos.
 *  · Margen del disco antes del desalojo: ~70 GB (`vigia-disco`, 2026-12-07).
 *
 * ── Por qué 10 GB ───────────────────────────────────────────────────────────────────────────
 * 25× la media más alta medida, para no tirar un trabajo legítimo; y el tope es POR PROCESO, así que una consulta con
 * 2 obreros en paralelo llega a 30 GB como máximo: queda debajo del margen. Si un trabajo legítimo choca, el error lo
 * dice textual y se le sube a ESE rol (`ALTER ROLE … SET temp_file_limit`), no a toda la base.
 *
 * ── Por qué en la BASE y no en el manifiesto ────────────────────────────────────────────────
 * Los demás parámetros de `pg-prod` van como `-c` en `ops/k3s/52-pg-prod.deployment.yaml`, pero cambiar ese
 * manifiesto RECREA el pod (reinicia prod). `ALTER DATABASE … SET` no reinicia nada y cubre a todos los roles
 * (`app_runtime`, `postgres`, los `dev_ro`); ninguno tiene un `temp_file_limit` propio que lo pise.
 * Aplica a cada sesión NUEVA: las conexiones que los pools ya tienen abiertas lo toman al reciclarse o al siguiente
 * despliegue. Es parámetro de superusuario: sin superusuario la migración se NIEGA (en prod y en el CI corre como
 * `postgres`).
 *
 * ⚠️ No crea objetos de esquema: la compuerta del despliegue la clasifica NO_MEDIDO y frena hasta que se aplique.
 *    Se aplica en cuanto llega a `origin/main`.
 *
 * Idempotente (`ALTER DATABASE … SET` reescribe el mismo valor).
 *
 * @param { import("knex").Knex } knex
 */

const VALOR = '10GB';

const leer = async (knex) => (await knex.raw(`
  SELECT s.setconfig::text AS cfg FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase
   WHERE d.datname = current_database() AND s.setrole = 0`)).rows[0]?.cfg ?? '(sin ajustes)';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const su = (await knex.raw(`SELECT rolsuper FROM pg_roles WHERE rolname = current_user`)).rows[0]?.rolsuper;
  if (!su) throw new Error('[OPS.IO.2] temp_file_limit es parámetro de superusuario: aplica esta migración como postgres');
  await knex.raw(`DO $$ BEGIN EXECUTE format('ALTER DATABASE %I SET temp_file_limit = %L', current_database(), '${VALOR}'); END $$`);
  const cfg = await leer(knex);
  if (!cfg.includes(`temp_file_limit=${VALOR}`)) throw new Error(`[OPS.IO.2] el ajuste no quedó: ${cfg}`);
  console.log(`  ✓ [OPS.IO.2] ${cfg}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: quita sólo `temp_file_limit` de la base; los demás ajustes se quedan. */
exports.down = async function down(knex) {
  await knex.raw(`DO $$ BEGIN EXECUTE format('ALTER DATABASE %I RESET temp_file_limit', current_database()); END $$`);
  console.log(`  [OPS.IO.2] ${await leer(knex)}`);
};
