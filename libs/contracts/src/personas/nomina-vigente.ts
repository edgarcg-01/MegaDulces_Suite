/**
 * `[CAH.1.0e]` Quién trabaja hoy aquí según la nómina: `contpaqi_ods.v_nomina_empleado.status` (`estadoempleado` de
 * ContPAQi) en **A** (activo) o **R** (reingreso). **B** es baja.
 *
 * ⛔⛔ No se lee por `terminated_at IS NULL`: medido en prod el 2026-12-23, esa columna viene llena en las 1,750 filas,
 * también en las 230 vigentes, así que el filtro da cero personas sin error. Ese día, las 95 personas a las que el recibo
 * les descontó caja de ahorro en las últimas cuatro semanas estaban todas en A (79) o R (16).
 *
 * Vivía en `libs/hr`; se movió aquí el 2026-12-31 (`[CB.118]`) porque Finanzas también elige personas de la nómina y un
 * dominio no importa a otro.
 */
export const ESTADOS_VIGENTES_DE_NOMINA: readonly string[] = ['A', 'R'];
