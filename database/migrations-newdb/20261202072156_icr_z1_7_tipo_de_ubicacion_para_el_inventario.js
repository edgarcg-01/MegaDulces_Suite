'use strict';
/**
 * `[ICR.Z0.2]` + `[ICR.Z1.7]` — **Cada ubicación dice qué es su mercancía PARA EL INVENTARIO.**
 *
 * El cuadre a cero borra lo que nadie cuenta y se queda con lo contado. Eso sólo es verdad si lo
 * contado es NUESTRO y VENDIBLE. Lo que no lo es tiene que vivir en su ubicación y decirlo:
 *
 *   venta · bodega · anden        → existencia vendible normal
 *   devolucion · danado · no_vendible → se cuenta; es MERMA CONOCIDA con su causa, va al reporte
 *                                     aparte (nunca a la diferencia desconocida)
 *   ajeno                          → consignación / terceros: se cuenta y se EXCLUYE del ajuste
 *   transito                       → se declara aparte y no se ajusta
 *
 * El efecto de cada tipo vive en UN lugar: `efectoDeUbicacion()` en
 * `libs/commercial/src/lib/commercial-inventory/efecto-de-ubicacion.ts`. Esta columna sólo guarda
 * el TIPO; el efecto no se copia a la base.
 *
 * ── Por qué una columna NUEVA y no la `tipo` que ya existe ──────────────────────────────────
 * `warehouse_bins.tipo` (`[UB.1]`) es el USO para surtir (surtido, reserva, tienda_piso, cabecera…).
 * Es otra pregunta: una cabecera de tienda es `tienda_cabecera` para surtir y `venta` para el
 * inventario; una reserva de bodega es `reserva` para surtir y `bodega` para el inventario. Medido
 * en prod (sólo lectura, 2026-12-02, system_identifier 7688376744939610156): 800 filas; `tipo` usa
 * tienda_piso 562, tienda_cabecera 196, surtido 38, carreta 3, NULL 1 — **ninguna** recepcion,
 * cuarentena ni merma. Reusar `tipo` habría obligado a escoger entre las dos preguntas.
 *
 * ── Lo que agrega (aditivo) ─────────────────────────────────────────────────────────────────
 *  1. `inventory_class varchar(20) NOT NULL DEFAULT 'venta'` + CHECK de los 8 valores. Con default
 *     constante, Postgres ≥ 11 NO reescribe la tabla.
 *  2. `inventory_class_set_by uuid NULL`, `inventory_class_set_at timestamptz NULL`: quién y cuándo
 *     cambió el tipo (el tipo decide qué entra al ajuste: es un dato de control, no de decoración).
 *     NULL = nadie lo ha tocado (es el valor de nacimiento).
 *  3. Relleno de nacimiento, SÓLO al crear la columna: zona `B` → `bodega`; `tipo` recepcion →
 *     `anden`, merma → `danado`, cuarentena → `no_vendible`. En prod hoy mueve 38 filas (las de
 *     zona B de la 04); las tres de `tipo` no tienen filas.
 *  4. Disparador BEFORE INSERT: una ubicación nueva de zona `B` nace `bodega` si nadie dijo otra
 *     cosa. Así los 5 caminos que insertan en `warehouse_bins` (alta, captura masiva, croquis,
 *     carretas, WMS-REC) quedan bien SIN tocarlos (regla 14) y sin que el código dependa de esta
 *     migración. ⚠️ Lo que cuesta: un INSERT que mande `venta` explícito en zona B queda `bodega`
 *     (ninguno lo manda hoy; el tipo se cambia con UPDATE, al que el disparador no toca).
 *
 * ── Qué se rompe sin ella ───────────────────────────────────────────────────────────────────
 * Nada de lo que ya corre: el código nuevo pregunta si la columna existe y, sin ella, publica el
 * tipo como NO MEDIDO (`inventory_class: null`) y el desglose del cierre como `medido: false`.
 * Lo único que da error es GUARDAR un tipo: 409 `TIPO_DE_UBICACION_SIN_MIGRACION`.
 *
 * Idempotente. `warehouse_bins` ya tiene tenant_id, auditoría y RLS forzado.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.warehouse_bins';
const CLASES = ['venta', 'bodega', 'anden', 'devolucion', 'danado', 'no_vendible', 'ajeno', 'transito'];

async function existeConstraint(knex, nombre) {
  const { rows } = await knex.raw(`SELECT 1 FROM pg_constraint WHERE conname = ? AND conrelid = ?::regclass`, [nombre, T]);
  return rows.length > 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const nueva = !(await knex.schema.withSchema('commercial').hasColumn('warehouse_bins', 'inventory_class'));
  if (nueva) {
    await knex.raw(`ALTER TABLE ${T} ADD COLUMN inventory_class varchar(20) NOT NULL DEFAULT 'venta'`);
    // ⛔ `COMMENT ON` pide un literal sin comillas simples adentro.
    await knex.raw(`COMMENT ON COLUMN ${T}.inventory_class IS 'ICR.Z1.7 Que es la mercancia de esta ubicacion para el inventario: venta, bodega, anden (vendible) · devolucion, danado, no_vendible (merma conocida con causa) · ajeno (no es nuestro: fuera del ajuste) · transito (aparte, no se ajusta). El efecto vive en efectoDeUbicacion(), no aqui.'`);
  }
  for (const [col, tipo, nota] of [
    ['inventory_class_set_by', 'uuid', 'ICR.Z1.7 Quien cambio el tipo de inventario por ultima vez. NULL = valor de nacimiento.'],
    ['inventory_class_set_at', 'timestamptz', 'ICR.Z1.7 Cuando se cambio el tipo de inventario por ultima vez. NULL = valor de nacimiento.'],
  ]) {
    if (!(await knex.schema.withSchema('commercial').hasColumn('warehouse_bins', col))) {
      await knex.raw(`ALTER TABLE ${T} ADD COLUMN ${col} ${tipo}`);
      await knex.raw(`COMMENT ON COLUMN ${T}.${col} IS '${nota}'`);
    }
  }

  if (!(await existeConstraint(knex, 'ck_wh_bins_inventory_class'))) {
    await knex.raw(
      `ALTER TABLE ${T} ADD CONSTRAINT ck_wh_bins_inventory_class CHECK (inventory_class IN (${CLASES.map((c) => `'${c}'`).join(',')}))`,
    );
  }

  // El relleno de nacimiento corre UNA vez: sólo si la columna acaba de nacer. Re-correr la
  // migración no puede pisar un tipo que alguien ya eligió.
  if (nueva) {
    const r = await knex.raw(`
      UPDATE ${T} SET inventory_class = CASE
               WHEN tipo = 'recepcion'  THEN 'anden'
               WHEN tipo = 'merma'      THEN 'danado'
               WHEN tipo = 'cuarentena' THEN 'no_vendible'
               WHEN zona = 'B'          THEN 'bodega'
             END
       WHERE tipo IN ('recepcion','merma','cuarentena') OR zona = 'B'`);
    console.log(`[ICR.Z1.7] relleno de nacimiento: ${r.rowCount} ubicacion(es) dejaron de ser «venta».`);
  }

  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.fn_wh_bins_inventory_class_de_nacimiento()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.zona = 'B' AND NEW.inventory_class = 'venta' THEN
        NEW.inventory_class := 'bodega';
      END IF;
      RETURN NEW;
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_wh_bins_inventory_class_de_nacimiento ON ${T}`);
  await knex.raw(`
    CREATE TRIGGER trg_wh_bins_inventory_class_de_nacimiento
      BEFORE INSERT ON ${T}
      FOR EACH ROW EXECUTE FUNCTION commercial.fn_wh_bins_inventory_class_de_nacimiento()`);

  // El testigo: se pregunta a la base cómo quedó.
  const { rows } = await knex.raw(
    `SELECT inventory_class, count(*)::int AS n FROM ${T} GROUP BY 1 ORDER BY 1`,
  );
  console.log(`[ICR.Z1.7] ubicaciones por tipo de inventario: ${rows.map((x) => `${x.inventory_class} ${x.n}`).join(' · ') || 'ninguna'}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. ⛔ Borra el tipo elegido: sólo en una base de pruebas. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_wh_bins_inventory_class_de_nacimiento ON ${T}`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.fn_wh_bins_inventory_class_de_nacimiento()`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_wh_bins_inventory_class`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS inventory_class_set_at`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS inventory_class_set_by`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS inventory_class`);
};
