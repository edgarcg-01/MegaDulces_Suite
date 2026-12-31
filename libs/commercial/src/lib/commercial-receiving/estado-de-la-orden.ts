import { DIAS_DE_LAS_CERRADAS, ESTADOS_DE_LA_ORDEN, type CuentaPorEstado, type EstadoDeLaOrden, type EstadoDelCierre, type MotivoDeLaOrden } from '@megadulces/contracts';

/**
 * `[PQ.112.23]` **En qué va una orden de compra**, para quien recibe (DR45, Edgar 2026-12-30). Una orden está en UN estado,
 * y el orden de las reglas es el que decide: primero lo que se quedó escaneado aquí sin cerrar, después lo que ya pasó en
 * Kepler, después el cierre de la Suite y al final el vale.
 *
 *  · ⛔ Escaneada y sin cerrar NUNCA es «Completada», aunque Kepler ya tenga su orden de entrada (DR46, Edgar 2026-12-31: «si falta
 *    cerrarla, no está completada»). Medido el 2026-12-30: pasaba con 4 de 177.
 *  · ⛔ `cerrada` de `analytics.erp_purchase_orders` no sirve aquí: dice que HUBO una orden de entrada, aunque se haya
 *    cancelado. Medido el 2026-12-30 en 120 días: 16 en Padre Hidalgo y 44 en las otras ocho.
 *  · Un vale reciente es una compra que se está recibiendo: 660 de 680 vales de Padre Hidalgo tienen su orden de entrada el
 *    mismo día y 16 al siguiente. Pasado `DIAS_CON_VALE`, algo la frena.
 */
export interface HechosDeLaOrden {
  /** El estatus de la compra en Kepler (`C` = cancelada). */
  estatus: string;
  /** Tiene al menos una orden de entrada sin cancelar. */
  entrada_viva: boolean;
  /** Tuvo alguna orden de entrada, cancelada o no. */
  hubo_entrada: boolean;
  /** Tiene al menos un vale sin cancelar. */
  con_vale: boolean;
  /** Hace cuántos días se capturó su vale más reciente. */
  dias_del_vale: number | null;
  /** Renglones vigentes registrados en la Suite. */
  renglones: number;
  /** Hace cuántos días fue el último. */
  dias_del_escaneo: number | null;
  /** El cierre de la recepción en la Suite, si se cerró. */
  cierre: EstadoDelCierre | null;
  /** Lo suyo parece haber entrado ya con otras órdenes (`ya-entro-con-otra.ts`). */
  ya_entro?: boolean;
  /** Comparte productos escaneados con una detenida por eso mismo. */
  espera_a_otra?: boolean;
  /** Todo lo que se espera está escaneado. */
  todo_escaneado?: boolean;
}

/** Con el vale de hoy o de ayer, la compra se está recibiendo. */
export const DIAS_CON_VALE = 1;

export function estadoDeLaOrden(h: HechosDeLaOrden): { estado: EstadoDeLaOrden; motivo: MotivoDeLaOrden | null } {
  const sinCerrar = h.renglones > 0 && h.cierre == null;
  if (h.estatus.trim().toUpperCase() === 'C' && !h.entrada_viva) return { estado: 'cancelada', motivo: null };
  if (sinCerrar && h.entrada_viva) return { estado: 'recibiendo', motivo: queFaltaAlEscaneo(h) };
  // Recién escrita por la Suite, la orden de entrada tarda en verse de vuelta desde Kepler: ya está completada.
  if (h.entrada_viva || (h.cierre === 'escrito' && !h.hubo_entrada)) return { estado: 'completada', motivo: null };
  const reciente = (dias: number | null): boolean => dias != null && dias <= DIAS_CON_VALE;
  if (h.hubo_entrada) {
    // Se canceló su orden de entrada. Si no se había cerrado aquí y hay escaneo o vale de hoy, se está recibiendo otra vez.
    if (sinCerrar && reciente(h.dias_del_escaneo)) return { estado: 'recibiendo', motivo: queFaltaAlEscaneo(h) };
    if (h.cierre == null && h.con_vale && reciente(h.dias_del_vale)) return { estado: 'recibiendo', motivo: 'con_vale' };
    return { estado: 'detenida', motivo: h.ya_entro ? 'entro_con_otra' : 'entrada_cancelada' };
  }
  if (h.cierre) return { estado: 'detenida', motivo: h.ya_entro ? 'entro_con_otra' : h.con_vale ? QUE_FALTA_AL_CIERRE[h.cierre] : 'sin_vale' };
  if (sinCerrar) return { estado: 'recibiendo', motivo: queFaltaAlEscaneo(h) };
  if (h.con_vale) return reciente(h.dias_del_vale) ? { estado: 'recibiendo', motivo: 'con_vale' } : { estado: 'detenida', motivo: 'vale_sin_entrada' };
  return { estado: 'por_llegar', motivo: null };
}

/** Escaneada y sin cerrar: qué falta para terminarla. `null`: seguir escaneando, y lo que falte de su vale. */
function queFaltaAlEscaneo(h: HechosDeLaOrden): MotivoDeLaOrden | null {
  if (h.espera_a_otra) return 'espera_a_otra';
  if (h.ya_entro) return 'cambiar_de_orden';
  if (h.todo_escaneado) return 'falta_cerrar';
  return h.entrada_viva ? 'falta_escanear' : null;
}

/** A quién le toca, por lo que la detiene. En las que se reciben, a quien la escaneó (`null`). */
export const LE_TOCA: Record<MotivoDeLaOrden, 'compras' | 'recepcion' | 'suite' | null> = {
  sin_vale: 'compras', vale_sin_entrada: 'compras', entrada_cancelada: 'compras', entro_con_otra: 'compras', espera_a_otra: 'compras',
  a_mano: 'recepcion', con_vale: 'recepcion', por_escribir: 'suite', cambiar_de_orden: null, falta_escanear: null, falta_cerrar: null,
};

/**
 * Cerrada en la Suite y con vale: quién sigue. Los que la pasada reintenta sola esperan; los que ya no, los captura una persona
 * (`orden-entrada-kepler.pasada.ts`). Es un `Record`: un estado nuevo del cierre no compila hasta decir aquí qué le falta.
 */
const QUE_FALTA_AL_CIERRE: Record<EstadoDelCierre, MotivoDeLaOrden> = {
  pendiente: 'por_escribir', escribiendo: 'por_escribir', en_duda: 'por_escribir', apagado: 'por_escribir', escrito: 'por_escribir',
  rechazado: 'a_mano', a_mano: 'a_mano',
};

/** Una completada se cuenta por el día en que entró; una cancelada, por el día en que se pidió (Kepler no dice cuándo se canceló). */
export const dentroDeLosDias = (o: { estado: EstadoDeLaOrden; dias: number; dias_de_la_entrada: number | null }): boolean =>
  (o.estado !== 'completada' && o.estado !== 'cancelada') || (o.dias_de_la_entrada ?? o.dias) <= DIAS_DE_LAS_CERRADAS;

export function cuentaPorEstado(ordenes: ReadonlyArray<{ estado: EstadoDeLaOrden; dias: number; dias_de_la_entrada: number | null }>): CuentaPorEstado {
  const n = Object.fromEntries(ESTADOS_DE_LA_ORDEN.map((e) => [e, 0])) as CuentaPorEstado;
  for (const o of ordenes) if (dentroDeLosDias(o)) n[o.estado] += 1;
  return n;
}

/** Sin acentos ni mayúsculas, como compara el buscador de la pantalla. */
export const sinAcentos = (s: string | null | undefined): string =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Cada palabra de lo buscado está en alguno de los textos. */
export function coincideTodo(q: string, textos: ReadonlyArray<string | null | undefined>): boolean {
  const palabras = sinAcentos(q).split(/\s+/).filter(Boolean);
  const donde = textos.map(sinAcentos).join(' ');
  return palabras.length > 0 && palabras.every((p) => donde.includes(p));
}
