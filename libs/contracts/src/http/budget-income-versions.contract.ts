import type { IncomeChannel } from './budget-income-forecast.contract';

/**
 * `[PU.22]` **Subir el estimado de ingresos y ponerlo vigente** — `finance/budget/income-forecast/…`.
 *
 * Finanzas sube un Excel y queda como BORRADOR: no mueve nada. Dirección lo revisa y lo pone vigente; desde ahí lo leen
 * la pantalla de Ingresos, el tope del Calendario de pagos y los depósitos de terminal. Lo real nunca sale del archivo.
 *
 * Cada día trae dos números por canal: lo ESTIMADO (el presupuesto) y el TOPE, la parte baja del rango, que es con lo
 * que trabaja el tope de pago (decisión de Edgar, 2026-12-15).
 */

/** Las columnas del archivo, tal como las pide la pantalla y las escribe la plantilla. */
export const COLUMNAS_DEL_ESTIMADO = {
  fecha: 'Fecha',
  bancos: 'Bancos',
  caja_general: 'Caja general',
  tope_bancos: 'Tope bancos',
  tope_caja_general: 'Tope caja general',
  inhabil: 'Inhábil',
} as const;

/** El archivo viaja en base64 dentro del JSON, cuyo límite global es de 2 MB. */
export const MAX_BYTES_ESTIMADO = 1_400_000;

export type IncomeForecastStatus = 'draft' | 'active' | 'replaced' | 'discarded';

/** Pesos por canal. */
export type IncomeByChannel = Record<IncomeChannel, number>;

export interface IncomeUploadDay {
  /** `YYYY-MM-DD`. */
  fecha: string;
  inhabil: boolean;
  estimado: IncomeByChannel;
  tope: IncomeByChannel;
}

export interface IncomeForecastVersionRow {
  id: string;
  nombre: string;
  status: IncomeForecastStatus;
  /** Todo lo que cubre la versión, con los días que conserva de la anterior. */
  desde: string;
  hasta: string;
  /** El archivo del que salió y los días que traía. `null` = entró por migración, antes de `[PU.22]`. */
  archivo: { nombre: string; desde: string; hasta: string } | null;
  /** Lo estimado en los días del archivo (o en todos, si no salió de un archivo). */
  total: number;
  /** Con cuánto de eso trabaja el tope. Igual a `total` si la versión no trae parte baja. */
  total_tope: number;
  created_by: string | null;
  created_at: string;
  /** El último cambio de estado: quién, cuándo y por qué. */
  ultimo_cambio: { by: string | null; at: string; note: string | null } | null;
}

export interface IncomeForecastDraft extends IncomeForecastVersionRow {
  metodo: string;
  dias: IncomeUploadDay[];
  /** Los días que NO trae el archivo y se conservan de la versión vigente. `null` = no conserva ninguno. */
  conserva: { version: string; dias: number; tramos: { desde: string; hasta: string }[] } | null;
  avisos: string[];
  /** Por qué ya no se puede poner vigente, en llano. `null` = se puede. */
  bloqueado_porque: string | null;
  /** Quien pregunta es quien lo subió: lo pone vigente otra persona. */
  lo_subiste_tu: boolean;
}

export interface IncomeForecastVersionsResponse {
  borrador: IncomeForecastDraft | null;
  /** La vigente y las anteriores, de la más nueva a la más vieja. Los descartados no se listan. */
  versiones: IncomeForecastVersionRow[];
  /** El último borrador descartado, si fue después de poner la vigente: quien lo subió lee aquí el porqué. */
  ultimo_descarte: { archivo: string; by: string | null; at: string; note: string | null } | null;
  /** Los días hábiles que la vigente cubre, de hoy en adelante, y que todavía no tienen tope de pago. `null` = ninguno. */
  sin_tope: { dias: number; desde: string; hasta: string } | null;
}

export interface IncomeUploadProblem {
  /** Renglón del archivo, el mismo número que muestra Excel. `null` = es del archivo entero. */
  fila: number | null;
  motivo: string;
}

/** `409`/`400` de la subida: `message` en llano y, si el archivo tiene errores, cada uno con su renglón. */
export interface IncomeUploadRejected {
  message: string;
  problemas?: IncomeUploadProblem[];
}

export interface IncomeUploadResult {
  borrador: IncomeForecastDraft;
  /** `true` = ese mismo archivo ya era el borrador (doble clic): no se duplicó. */
  ya_existia: boolean;
}

export interface IncomeForecastActivated {
  version: IncomeForecastVersionRow;
  /** `true` = ya era la vigente: no cambió nada. */
  ya_estaba: boolean;
  /** La que dejó de ser vigente, si había. */
  reemplazo_a: string | null;
}
