/**
 * `[ICR.Z.K]` **Clase de merma de cada causa del catálogo**: conocida, desconocida o administrativa.
 *
 * ⛔ Espejo EXACTO del seed de la migración `20261202071306_icr_k_informe_final_hallazgos_versiones_y_clase_de_merma`
 * (columna `commercial.inventory_variance_causes.clase_de_merma`). El informe lee la TABLA; esta lista
 * sólo sirve cuando la columna todavía no existe en la base (y lo declara). La prueba IT compara las dos.
 *
 * Criterio (anexo del reporte final, sección 4; Beck, RILA 2016):
 *  · **conocida** — la pérdida física tiene causa con evidencia: caducado, dañado, robo comprobado.
 *  · **desconocida** — la diferencia no se explica: no se encontró tras recuento, merma declarada,
 *    sobrante sin explicar, dentro de la tolerancia, «otro». Se declara con nombre y monto; NUNCA se
 *    reparte entre robo y error.
 *  · **administrativa** — no es mercancía perdida sino un error de papel o de sistema: documento sin
 *    capturar (recepción, traspaso, devolución), corte, unidad o costo, producto parecido, mal ubicado,
 *    error de conteo o de sistema, y el negativo que Kepler traía.
 */
import type { ClaseDeMerma } from '@megadulces/contracts';

export const CLASE_DE_MERMA_POR_CAUSA: Readonly<Record<string, ClaseDeMerma>> = {
  error_conteo: 'administrativa',
  dentro_tolerancia: 'desconocida',
  corte: 'administrativa',
  producto_parecido: 'administrativa',
  mal_ubicado: 'administrativa',
  unidad_costo: 'administrativa',
  error_sistema: 'administrativa',
  recepcion: 'administrativa',
  devolucion: 'administrativa',
  devolucion_proveedor: 'administrativa',
  transferencia: 'administrativa',
  caducado: 'conocida',
  dañado: 'conocida',
  robo: 'conocida',
  encontrado: 'desconocida',
  negativo_kepler: 'administrativa',
  no_encontrado_recuento: 'desconocida',
  merma: 'desconocida',
  otro: 'desconocida',
};

export const ROTULO_DE_CLASE: Readonly<Record<ClaseDeMerma, string>> = {
  conocida: 'Merma conocida (caducado, dañado, robo comprobado)',
  desconocida: 'Merma desconocida (no se explica)',
  administrativa: 'Error administrativo (papel o sistema, no mercancía perdida)',
};
