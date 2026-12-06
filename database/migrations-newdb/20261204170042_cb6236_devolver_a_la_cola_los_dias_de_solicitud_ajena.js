'use strict';
/**
 * `[CB.62.36]` — **Devuelve a la cola los días que estaban esperando a una solicitud de FINANZAS.**
 *
 * Hasta hoy, un día cuya solicitud la había capturado Finanzas se **adoptaba** (`[CB.62.25]`): la Suite se
 * saltaba el paso 1 y le escribía el gasto a ese documento ajeno. Con **D1 y D2 firmadas por Edgar el
 * 2026-12-04** la Suite escribe **la suya**, así que la causa de esos días desaparece — pero su renglón en
 * la bitácora ya quedó con 57–61 intentos, y con el freno de `[CB.62.35]` se declara y **no vuelve solo**.
 *
 * ⭐ Por eso esto es un acto de UNA vez: les quita los intentos para que el motor los retome con el código
 * nuevo. No cambia ninguna regla; sólo deshace el castigo de una causa que ya no existe.
 *
 * ── Lo medido antes (prod, sólo lectura, `system_identifier 7688376744939610156`, 2026-12-04) ───────────
 *  · De los **4** días detenidos, **3** esperan a una solicitud que **no es nuestra** (`kdm1.c26` sin la
 *    marca `SUITE SG-`): `0000233` de la 01, `0000208` de la 07 y `0000156` de la 04 — **$872.83**.
 *    El cuarto, `0000128` de la 05, **sí es de la Suite** y espera al GRANT de Kepler (E3, Sistemas):
 *    ése NO se toca, porque su causa sigue viva.
 *  · ⭐ **Control de que el criterio discrimina**: desde el 31-oct hay **238** solicitudes `X-A-15` con la
 *    marca de la Suite contra **1,286** sin ella, en las 9 sucursales. El `c26` separa, no dice que sí a todo.
 *
 * ⚠️ **No crea objetos de esquema**, así que la compuerta del despliegue la clasifica `NO_MEDIDO` y frena:
 *    se aplica **antes de soltar**, como todas. Da igual si el código nuevo todavía no está desplegado: el
 *    peor caso es que esos días vuelvan a fallar como ya fallan hoy, y les quedan 6 intentos de margen.
 *
 * Idempotente: sólo toca renglones que todavía traen la marca de Finanzas en su solicitud, y la segunda
 * corrida encuentra 0 porque la primera les borró el `solicitud_folio`.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'finance.bank_commission_kepler_days';

/** Los días cuya solicitud en la bitácora NO lleva la marca de la Suite: ésos esperaban a Finanzas. */
const DE_FINANZAS = `
  b.solicitud_folio IS NOT NULL
  AND b.gasto_folio IS NULL
  AND EXISTS (
    SELECT 1 FROM kepler_ods.kdm1 m
     WHERE m.sucursal = b.sucursal
       AND btrim(m.c6) = btrim(b.solicitud_folio)
       AND m.c4 = 15
       AND coalesce(btrim(m.c26), '') NOT ILIKE 'SUITE SG-%'
  )`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const guarda = await knex.raw(
    `SELECT to_regclass(?) AS bitacora, to_regclass('kepler_ods.kdm1') AS kdm1`, [TABLA]);
  const g = guarda.rows[0];
  if (!g.bitacora) { console.log(`[CB.62.36] ${TABLA} no existe en esta base: nada que hacer`); return; }
  if (!g.kdm1) { console.log('[CB.62.36] kepler_ods.kdm1 no existe en esta base: no se puede distinguir una solicitud de Finanzas de una nuestra. NO se toca nada.'); return; }

  const antes = await knex.raw(
    `SELECT count(*)::int AS n, coalesce(sum(total), 0)::numeric AS monto
       FROM ${TABLA} b
      WHERE b.estado IN ('pendiente', 'reintento', 'rechazado', 'declarado') AND ${DE_FINANZAS}`);
  const a = antes.rows[0];

  // Control: cuántos días detenidos NO son de Finanzas. Si fuera 0, el criterio no estaría discriminando.
  const ctrl = await knex.raw(
    `SELECT count(*)::int AS n FROM ${TABLA} b
      WHERE b.estado IN ('pendiente', 'reintento', 'rechazado', 'declarado') AND NOT (${DE_FINANZAS})`);
  console.log(`[CB.62.36] detenidos que esperaban a FINANZAS: ${a.n} ($${Number(a.monto).toFixed(2)}) · que NO: ${ctrl.rows[0].n} (control: el criterio separa)`);

  if (!a.n) { console.log('[CB.62.36] ninguno: nada que devolver'); return; }

  // El contador previo se guarda en la nota, para que el `down` lo pueda restaurar al número exacto.
  const r = await knex.raw(
    `UPDATE ${TABLA} b
        SET estado = 'pendiente', intentos = 0, next_at = NULL, solicitud_folio = NULL,
            nota = concat('[CB.62.36] devuelto a la cola: esperaba la solicitud ', btrim(b.solicitud_folio),
                          ' de Finanzas, que la Suite ya no adopta (D1/D2) · venía de ', b.intentos, ' intentos'),
            updated_at = now()
      WHERE b.estado IN ('pendiente', 'reintento', 'rechazado', 'declarado') AND ${DE_FINANZAS}`);
  console.log(`[CB.62.36] devueltos a la cola: ${r.rowCount} día(s) · esperado ${a.n}`);
  if (r.rowCount !== a.n) throw new Error(`[CB.62.36] movió ${r.rowCount} y la medición decía ${a.n}: no cuadra, se revierte`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: devuelve cada día a `reintento` con los intentos que traía. */
exports.down = async function down(knex) {
  const existe = await knex.raw(`SELECT to_regclass(?) AS t`, [TABLA]);
  if (!existe.rows[0].t) return;
  const r = await knex.raw(
    `UPDATE ${TABLA}
        SET estado = 'reintento',
            intentos = coalesce(nullif(substring(nota from 'venía de ([0-9]+) intentos'), '')::int, 0),
            solicitud_folio = nullif(substring(nota from 'esperaba la solicitud ([0-9A-Za-z-]+) de Finanzas'), ''),
            updated_at = now()
      WHERE nota LIKE '[CB.62.36] devuelto a la cola:%'`);
  console.log(`[CB.62.36] down: ${r.rowCount} día(s) devueltos a reintento con sus intentos originales`);
};
