'use strict';
/**
 * `[UB.PL.26]` — **el plano libre en cuadros**: la base deja de impedir tres cosas que Edgar pidió
 * el 2026-12-17 (*«que todo se pueda mover a toda posición, partir pasillos, poner cabeceras entre
 * pasillos»*) y que la rejilla de celdas no podía decir.
 *
 * ── Lo medido antes, en prod, sólo lectura (2026-12-17, system_identifier verificado) ──────────
 *  · 35 caras vivas en 22 piezas de 4 almacenes; **6 colocadas**, todas de una misma tienda, y
 *    nadie movió el croquis desde el 2026-12-04. Ninguna cara usa un rango con nones o pares,
 *    ninguna pieza pasa de 4 caras y ninguna cara pasa del renglón 4 ni de la columna 1: los tres
 *    candados nuevos admiten todo lo que ya existe.
 *
 * Los tres candados que se aflojan, y por qué (y abajo, un cuarto defecto que apareció al probarla):
 *   · `ck_faces_slot` 1–4 → **1–16**. Partir un pasillo es partir una cara en dos tramos: un
 *     anaquel de dos frentes partido en tres ya lleva seis caras.
 *   · `ck_faces_rango_entero`: un tramo de **nones** o de **pares** («los nones del 1 al 9») pasa a
 *     poderse decir. `rango` sigue exigiendo sus dos extremos; `todos` y `ninguno` siguen sin
 *     llevarlos — `todos` con extremos sería otra forma de decir `rango`, y dos formas de decir lo
 *     mismo terminan diciendo cosas distintas.
 *   · `ck_faces_colocada_entera`: la planta deja de ser 40 × 60 celdas-mueble y pasa a **120 × 120
 *     cuadros**, donde un rack ocupa un cuadro y el corredor es el espacio vacío entre muebles.
 *
 * ⭐ Sólo AFLOJA: todo lo que el código desplegado escribe hoy sigue cabiendo. Por eso puede llegar
 *    a prod antes que el código que la usa (`[UB.PL.26]` R2 y R3).
 *
 * Idempotente. No toca ninguna fila, ninguna ubicación ni ningún código.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'commercial.warehouse_fixture_faces';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ⛔ Hallazgo al probarla (2026-12-17): `mira` nació `varchar(8)` en `[UB.PL.11]`, e «izquierda»
  // tiene NUEVE letras. Ninguna cara ha podido mirar a la izquierda nunca: la base lo rechazaba con
  // un error de largo. Medido en prod ese día: 0 caras mirando a la izquierda. Girar un mueble lo
  // necesita, así que se arregla aquí. Agrandar un varchar no reescribe la tabla.
  const { rows: largo } = await knex.raw(`
    SELECT character_maximum_length AS n FROM information_schema.columns
     WHERE table_schema = 'commercial' AND table_name = 'warehouse_fixture_faces' AND column_name = 'mira'`);
  if (largo.length && Number(largo[0].n) < 9) {
    await knex.raw(`ALTER TABLE ${TABLA} ALTER COLUMN mira TYPE varchar(12)`);
  }

  await knex.raw(`
    ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ck_faces_slot;
    ALTER TABLE ${TABLA} ADD CONSTRAINT ck_faces_slot CHECK (slot BETWEEN 1 AND 16);

    ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ck_faces_rango_entero;
    ALTER TABLE ${TABLA} ADD CONSTRAINT ck_faces_rango_entero CHECK (
      (racks_modo = 'rango' AND rack_desde IS NOT NULL AND rack_hasta IS NOT NULL AND rack_desde <= rack_hasta)
      OR (racks_modo IN ('nones','pares') AND (
            (rack_desde IS NULL AND rack_hasta IS NULL)
            OR (rack_desde IS NOT NULL AND rack_hasta IS NOT NULL AND rack_desde <= rack_hasta)))
      OR (racks_modo IN ('todos','ninguno') AND rack_desde IS NULL AND rack_hasta IS NULL)
    );

    ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ck_faces_colocada_entera;
    ALTER TABLE ${TABLA} ADD CONSTRAINT ck_faces_colocada_entera CHECK (
      (fila IS NULL AND columna IS NULL AND mira IS NULL)
      OR (fila IS NOT NULL AND columna IS NOT NULL AND mira IS NOT NULL
          AND fila BETWEEN 1 AND 120 AND columna BETWEEN 1 AND 120)
    );
  `);

  // ⭐ El testigo: los tres candados, leídos de vuelta de la base. Si uno no quedó, se dice acá.
  const { rows } = await knex.raw(`
    SELECT conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
     WHERE conrelid = '${TABLA}'::regclass
       AND conname IN ('ck_faces_slot','ck_faces_rango_entero','ck_faces_colocada_entera')`);
  const def = (n) => (rows.find((r) => r.conname === n) || {}).def || '';
  if (!/16/.test(def('ck_faces_slot'))) throw new Error('[UB.PL.26] ck_faces_slot no quedó en 1–16');
  if (!/120/.test(def('ck_faces_colocada_entera'))) throw new Error('[UB.PL.26] ck_faces_colocada_entera no quedó en 120 × 120');
  if (!/pares/.test(def('ck_faces_rango_entero'))) throw new Error('[UB.PL.26] ck_faces_rango_entero no admite tramos de nones o pares');
  const { rows: ahora } = await knex.raw(`
    SELECT character_maximum_length AS n FROM information_schema.columns
     WHERE table_schema = 'commercial' AND table_name = 'warehouse_fixture_faces' AND column_name = 'mira'`);
  if (!(Number(ahora[0] && ahora[0].n) >= 9)) throw new Error('[UB.PL.26] mira sigue sin caber «izquierda»');
  console.log('[UB.PL.26] OK — hasta 16 caras por mueble, tramos de nones y de pares, plano de 120 × 120 cuadros, y una cara ya puede mirar a la izquierda.');
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`: vuelve a los candados de `[UB.PL.11]` y `[UB.PL.12]`.
 * ⚠️ Falla, a propósito, si para entonces ya hay una cara que sólo cabe en el plano nuevo: bajar el
 * candado no puede borrar el trabajo de nadie.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // Si alguna cara ya mira a la izquierda, esto falla: no se le quita su lugar a nadie.
  await knex.raw(`ALTER TABLE ${TABLA} ALTER COLUMN mira TYPE varchar(8)`);
  await knex.raw(`
    ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ck_faces_slot;
    ALTER TABLE ${TABLA} ADD CONSTRAINT ck_faces_slot CHECK (slot BETWEEN 1 AND 4);

    ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ck_faces_rango_entero;
    ALTER TABLE ${TABLA} ADD CONSTRAINT ck_faces_rango_entero CHECK (
      (racks_modo = 'rango' AND rack_desde IS NOT NULL AND rack_hasta IS NOT NULL AND rack_desde <= rack_hasta)
      OR (racks_modo <> 'rango' AND rack_desde IS NULL AND rack_hasta IS NULL)
    );

    ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ck_faces_colocada_entera;
    ALTER TABLE ${TABLA} ADD CONSTRAINT ck_faces_colocada_entera CHECK (
      (fila IS NULL AND columna IS NULL AND mira IS NULL)
      OR (fila IS NOT NULL AND columna IS NOT NULL AND mira IS NOT NULL
          AND fila BETWEEN 1 AND 40 AND columna BETWEEN 1 AND 60)
    );
  `);
};
