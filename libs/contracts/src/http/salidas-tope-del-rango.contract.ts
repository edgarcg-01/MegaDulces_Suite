/**
 * [SAL] El tope del rango de «Salidas», y por qué existe.
 *
 * ⛔ CIFRA: el 2026-12-29 una sola petición a `GET /api/commercial/analytics/salidas` hizo crecer
 * el proceso **463 MB** y lo dejó en 996 MB de un techo de 1536, durante 18.8 s. Ese día la API
 * murió entera dos veces (12:10 y 14:23), con gente contando inventario en Padre Hidalgo.
 *
 * El modo RANGO lee `analytics.sales_daily`, que en prod tiene **5,499,780 filas y 3,420 MB**
 * (medido el 29-dic). Un año de esa tabla son **3,027,838 filas**; un mes, **300,503**. El modo
 * rango además calcula la ventana ANTERIOR para la tendencia, así que duplica el trabajo.
 * Hasta hoy ese rango no tenía ningún límite: «Personalizado» aceptaba cualquier par de fechas.
 *
 * ⭐ El modo AÑO no entra acá y no se topa: lee `analytics.sales_boxes_monthly` (803,523 filas,
 * 286 MB), que ya viene agregada por mes. Para períodos largos ésa es la vía, y es la que se le
 * ofrece a quien choca con el tope.
 *
 * El número sale de lo que la propia pantalla ofrece: sus presets son 7, 15 y 21 días. 93 días
 * es un trimestre — 4.4 veces el preset más largo — así que cubre comparar trimestres y corta
 * los rangos de años, que son los que revientan la memoria.
 */

/** Días que abarca el rango, ambos extremos incluidos. `from` y `to` en ISO `YYYY-MM-DD`. */
export function diasDelRangoSalidas(from: string, toIncl: string): number {
  const DIA = 86400000;
  const a = new Date(`${from}T00:00:00Z`).getTime();
  const b = new Date(`${toIncl}T00:00:00Z`).getTime();
  return Math.round((b - a) / DIA) + 1;
}

/** Tope en días del modo RANGO. Un trimestre. */
export const SALIDAS_MAX_DIAS_RANGO = 93;

/**
 * `null` = el rango cabe. Si no, el texto que se le muestra a la persona: dice **cuánto pidió**,
 * **cuánto cabe** y **qué hacer** — nunca un «error» pelado que la deje sin salida.
 */
export function revisaRangoDeSalidas(from: string, toIncl: string): string | null {
  const dias = diasDelRangoSalidas(from, toIncl);
  if (dias <= SALIDAS_MAX_DIAS_RANGO) return null;
  return (
    `El rango pedido abarca ${dias} días y el máximo son ${SALIDAS_MAX_DIAS_RANGO} ` +
    `(un trimestre). Reduce las fechas, o usa el modo «Año», que lee el resumen mensual ` +
    `y sí cubre períodos largos.`
  );
}
