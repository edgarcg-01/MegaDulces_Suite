/**
 * `[GP.A.6b]` **La llave `FINANCE_PEDIDOS_AUTORIZAR` también a `direccion`.**
 *
 * La migración de GP.A.2 (`20261120145451`) la repartió a `credito_cobranza` (+ `superadmin`) y dejó escrito:
 * *«Dirección General recibe la suya con GP.A.6b»*. Esto es GP.A.6b.
 *
 * ── Por qué ahora (medido en prod, sólo lectura, system_identifier 7688376744939610156, 2026-12-03) ──
 *  · El panel de `/finanzas/cartera/por-autorizar` empezó a ofrecer **«Pasar a Dirección»** (`escalar`), que el
 *    servidor ya aceptaba desde GP.A.2 y la pantalla no ofrecía: **0 escaladas en 550 decisiones** del 24-nov al
 *    3-dic (527 de `perla_garcia`, 23 de `superoot`).
 *  · `direccion` tenía `FINANCE_RECEIVABLES_VER = true` y **`FINANCE_PEDIDOS_AUTORIZAR = false`**, con 3 usuarios.
 *    O sea que lo escalado caía en «Ya decididos» —que Dirección **sí** puede abrir— y **nadie ahí podía
 *    resolverlo**: un camino que termina en una lista de lectura. Regla 20: un módulo no está entregado hasta que
 *    su permiso está repartido en prod, no sólo declarado en el enum.
 *  · Decisión de Edgar, 2026-12-03, al revisar la auditoría de la pantalla (`[GP.A.5e]`).
 *
 * ⚠️ **Las personas afectadas tienen que volver a entrar**: el JWT trae los permisos y no se refresca solo.
 *
 * ⛔ El diff se hace con `permissions -> 'LLAVE'` y nunca con el operador `?` de JSONB: knex no lo escapa y lo
 * confunde con un marcador de parámetro.
 *
 * ⛔ Esta migración **no exige nada de la API desplegada**: sólo cambia un valor de `identity.role_permissions`.
 * La API vieja ignora una llave que no consulta; la nueva la lee. Se puede aplicar antes o después del despliegue.
 *
 * Idempotente: pone el valor en `true` para `direccion` lo tuviera en `false`, en `true` o no lo tuviera.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[gpa6b_llave_autorizar_pedidos_direccion]';
const LLAVE = 'FINANCE_PEDIDOS_AUTORIZAR';
const ROL = 'direccion';

exports.up = async function up(knex) {
  const { rows: [hay] } = await knex.raw(
    `SELECT count(*)::int n FROM identity.role_permissions WHERE role_name = ?::text AND deleted_at IS NULL`, [ROL]);
  if (!hay.n) {
    // La base del CI no siembra los roles de prod. Se DECLARA, no se finge (ADR-056).
    console.log(`  ${TAG} ⚠️ NO MEDIDO: esta base no tiene el rol ${ROL} — no hay a quién repartirle ${LLAVE}.`);
    return;
  }
  const antes = (await knex.raw(
    `SELECT permissions -> ?::text AS v FROM identity.role_permissions WHERE role_name = ?::text AND deleted_at IS NULL`,
    [LLAVE, ROL])).rows[0];
  const res = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, true)
      WHERE role_name = ?::text
        AND deleted_at IS NULL
        AND permissions -> ?::text IS DISTINCT FROM 'true'::jsonb`,
    [LLAVE, ROL, LLAVE]);
  const { rows } = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE permissions -> ?::text = 'true'::jsonb AND deleted_at IS NULL ORDER BY 1`, [LLAVE]);
  const quienes = rows.map((r) => r.role_name);
  // Regla 20 con prueba: si después de esto `direccion` no quedó con la llave, la migración falla en vez de
  // reportar un verde sobre nada.
  if (!quienes.includes(ROL)) throw new Error(`${TAG} ${ROL} NO quedó con ${LLAVE} (regla 20)`);
  console.log(`  ${TAG} ${LLAVE} en ${ROL}: ${JSON.stringify(antes?.v ?? null)} → true · ${res.rowCount ?? 0} fila(s) tocada(s)`);
  console.log(`  ${TAG} con la llave en true: ${quienes.join(', ')}`);
  console.log(`  ${TAG} ⚠️ los usuarios de ${ROL} tienen que volver a entrar: el JWT trae los permisos.`);
};

exports.down = async function down(knex) {
  // Vuelve a `false`, que es como estaba: quitar la llave entera la dejaría indistinguible de «nunca se repartió».
  const res = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, false)
      WHERE role_name = ?::text AND permissions -> ?::text IS NOT NULL`,
    [LLAVE, ROL, LLAVE]);
  console.log(`  ${TAG} revertida: ${LLAVE} en ${ROL} → false · ${res.rowCount ?? 0} fila(s)`);
};
