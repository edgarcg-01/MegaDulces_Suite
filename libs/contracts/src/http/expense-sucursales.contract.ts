/**
 * `[GZ.3b]` Sucursales presentes en egresos — el selector del reporte de Gastos
 * (`GET /analytics/expenses/sucursales`, pantalla `/finanzas/gastos-tablero`).
 *
 * ADR-052: el tipo del boundary vive UNA vez acá y lo importan los dos lados. Antes existía
 * dos veces y en ninguna estaba declarado: el servicio no decía qué devuelve, y la pantalla
 * lo volvía a escribir a mano en su `http.get<...>`.
 *
 * ⛔ La lista que este endpoint devuelve está acotada por el ALCANCE de gastos de quien
 * pregunta (`[GZ.3b]`): ofrece sólo las sucursales que esa persona puede ver en la lista.
 * Ofrecer una que devuelve cero filas se leería como «no hubo gastos», que es dibujar un
 * cero (ADR-056).
 */

/** Una sucursal con egresos. `name` es nulo cuando el almacén no está en el catálogo. */
export interface ExpenseSucursalRow {
  /** Código de la sucursal, tal como lo guarda `analytics.expense_entries.sucursal`. */
  code: string;
  /** Nombre del almacén en `commercial.warehouses`, o `null` si no hay ficha. */
  name: string | null;
}
