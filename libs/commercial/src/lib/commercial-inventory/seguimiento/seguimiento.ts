/**
 * `[ICR.SEG.2]` **El seguimiento después del inventario** (C1): las reglas puras de la lista que recibe la sucursal.
 *
 * Después de cerrar un folio del 13+13, la sucursal busca lo que se escribió a cero y recuenta lo que se contó una sola
 * vez o se quedó como Kepler, para que Prevención rectifique con lo que encontró. Aquí vive sólo lo que no toca la
 * base:
 *  · qué entra a la lista (`elegirLaLista`), con las reglas de Dirección, nunca con números escritos en el código
 *    (ley 5: salen de `platform.business_definitions`);
 *  · en qué orden se atiende (`prioridad`: lo que no se puede medir primero, luego el valor de la diferencia);
 *  · a quién le toca cada producto (`repartir`): un solo dueño por producto, nunca quien lo contó en el inventario,
 *    y la carga pareja entre las 1 o 2 personas.
 *
 * Las tareas son recuentos (`commercial.inventory_count_recounts`) de dos listas propias; el motor del 13+13 no las
 * lee (`LISTAS_13`) y los lectores del folio las apartan (`SQL_LISTAS_SEGUIMIENTO`).
 */

export const LISTA_BUSCAR = 'seguimiento_buscar' as const;
export const LISTA_RECONTAR = 'seguimiento_recontar' as const;
export const LISTAS_SEGUIMIENTO = [LISTA_BUSCAR, LISTA_RECONTAR] as const;
export type ListaSeguimiento = (typeof LISTAS_SEGUIMIENTO)[number];

/**
 * `[ICR.SEG.14]` Lo contado en cada lugar del recorrido: fila hija de la tarea (`parent_id`), sin `item_id`. NO es una
 * tarea: no entra a `LISTAS_SEGUIMIENTO`, que decide qué se toma, se vence y se cuenta como tarea.
 */
export const LISTA_PARADA = 'seguimiento_parada' as const;

/**
 * Para apartar TODO lo del seguimiento (tareas y paradas) en un SQL del folio: `AND r.list NOT IN (${SQL_LISTAS_SEGUIMIENTO})`.
 * ⛔ Sus lectores son listas negras (la compuerta, su detalle y el informe del folio): una lista del seguimiento que no
 * esté aquí entra a ellos como si fuera un recuento del inventario.
 */
export const SQL_LISTAS_SEGUIMIENTO = [...LISTAS_SEGUIMIENTO, LISTA_PARADA].map((l) => `'${l}'`).join(', ');

/** Las tres preguntas a Dirección (`[ICR.SEG.2.1]`). */
export const DEFINICION_DIFERENCIA_MINIMA = 'inventario.seguimiento.diferencia_minima';
export const DEFINICION_CLASES_ABC = 'inventario.seguimiento.clases_abc';
export const DEFINICION_PLAZO_DIAS = 'inventario.seguimiento.plazo_dias';
export const DEFINICIONES_SEGUIMIENTO = [DEFINICION_DIFERENCIA_MINIMA, DEFINICION_CLASES_ABC, DEFINICION_PLAZO_DIAS] as const;

/** El motivo con que se cancela lo que nadie contó a tiempo. */
export const MOTIVO_VENCIO = 'venció el plazo: no se contó';

export const CLASES_ABC = ['A', 'B', 'C'] as const;

export interface ReglasDelSeguimiento {
  /** A costo y sin IVA. */
  diferencia_minima: number;
  clases: string[];
  dias: number;
  /** De qué respuesta salió cada regla: `key` → id de `business_definition_answers`. */
  respuestas: Record<string, string>;
}

/**
 * Valida los tres valores tal como los contestó Dirección. Devuelve el motivo si alguno no sirve: una respuesta que no
 * se entiende se declara, no se adivina.
 */
export function validarReglas(diferencia: unknown, clases: unknown, dias: unknown): string | null {
  if (typeof diferencia !== 'number' || !Number.isFinite(diferencia) || diferencia < 0) return 'la diferencia mínima no es un monto válido';
  if (!Array.isArray(clases) || !clases.length || clases.some((c) => !(CLASES_ABC as readonly string[]).includes(String(c))))
    return 'las clases ABC no son una lista de A, B o C';
  if (typeof dias !== 'number' || !Number.isInteger(dias) || dias < 1) return 'el plazo no es un número entero de días';
  return null;
}

/** Un renglón de `commercial.v_inventory_count_followup`, lo que la siembra necesita de él. */
export interface RenglonDelCierre {
  item_id: string;
  product_id: string | null;
  follow_up_group: string;
  abc_class: string | null;
  /** NULL = no se pudo medir (sin costo o con la unidad en duda): nunca cero. */
  variance_value: number | null;
  /** Quién lo contó en el inventario: a quién se excluye. */
  counted_by: string[] | null;
  /** `[ICR.RD3a]` Lo contado según el cierre (en la unidad base). En lo de Prevención, 0 = nadie lo encontró. */
  counted_qty?: number | string | null;
}

/** `[ICR.RD3a]` El grupo de lo que pasó a Prevención en el reconteo de diferencias (clase `P` del cierre). */
export const GRUPO_PREVENCION = 'prevencion' as const;

export interface TareaASembrar {
  item_id: string;
  product_id: string | null;
  lista: ListaSeguimiento;
  excluidos: string[];
  valor: number | null;
}

/** Lo que no se puede medir va primero (puede ser cualquier monto); luego la diferencia más grande. */
export function prioridad(a: { valor: number | null; item_id: string }, b: { valor: number | null; item_id: string }): number {
  if (a.valor === null && b.valor !== null) return -1;
  if (b.valor === null && a.valor !== null) return 1;
  if (a.valor !== null && b.valor !== null && a.valor !== b.valor) return b.valor - a.valor;
  return a.item_id < b.item_id ? -1 : a.item_id > b.item_id ? 1 : 0;
}

/**
 * **Qué entra a la lista.** Se busca lo que se escribió a cero; se recuenta lo que se contó una sola vez y lo que se
 * quedó como Kepler sin confirmar. Sólo de las clases que decidió Dirección, y sólo si la diferencia llega al mínimo o
 * no se puede medir (DS1: lo que no tiene valor medible entra).
 *
 * `[ICR.RD3a]` Lo que pasó a Prevención en el reconteo de diferencias entra SIEMPRE, sin el filtro de clase ni el
 * mínimo (Edgar, 2026-12-14, D31: «no cuadra, se queda así y se pasa a Prevención»): el inventario no lo verificó y
 * Kepler se quedó como estaba, así que sólo la bandeja lo resuelve. Se busca lo que nadie encontró (contado 0); lo
 * demás se recuenta.
 */
export function elegirLaLista(renglones: readonly RenglonDelCierre[], reglas: Pick<ReglasDelSeguimiento, 'diferencia_minima' | 'clases'>): TareaASembrar[] {
  const lista: TareaASembrar[] = [];
  for (const r of renglones) {
    const valorDe = r.variance_value === null || r.variance_value === undefined ? null : Number(r.variance_value);
    if (r.follow_up_group === GRUPO_PREVENCION) {
      const contado = r.counted_qty === null || r.counted_qty === undefined ? null : Number(r.counted_qty);
      lista.push({ item_id: r.item_id, product_id: r.product_id, lista: contado === 0 ? LISTA_BUSCAR : LISTA_RECONTAR, excluidos: [...new Set(r.counted_by ?? [])], valor: valorDe });
      continue;
    }
    const cual: ListaSeguimiento | null =
      r.follow_up_group === 'escrito_a_cero' ? LISTA_BUSCAR
        : r.follow_up_group === 'contado_una_vez' || r.follow_up_group === 'quedo_como_kepler' ? LISTA_RECONTAR
          : null;
    if (!cual) continue;
    if (!r.abc_class || !reglas.clases.includes(r.abc_class)) continue;
    const valor = r.variance_value === null || r.variance_value === undefined ? null : Number(r.variance_value);
    if (valor !== null && valor < reglas.diferencia_minima) continue;
    lista.push({ item_id: r.item_id, product_id: r.product_id, lista: cual, excluidos: [...new Set(r.counted_by ?? [])], valor });
  }
  return lista.sort(prioridad);
}

/** Redondeo de una cantidad en la unidad base: el kilo admite gramos; más decimales son ruido de la conversión. */
const redondear = (n: number): number => Math.round(n * 1000) / 1000;

export type Veredicto = 'cuadra' | 'no_cuadra';
/** Regla confirmada por Edgar el 2026-12-09. */
export type Hallazgo = 'mal_conteo' | 'diferencia';

export interface LecturaDelRecuento {
  /** `cuadra` si lo que encontró la sucursal es lo que Kepler tenía al recontar. `null`: no se ha recontado o no se midió Kepler. */
  veredicto: Veredicto | null;
  /** Lo que hay que escribir en Kepler: recuento menos Kepler al recontar, en la unidad base. `null` = no se puede decir. */
  rectificacion: number | null;
  /** `mal_conteo`: lo que encontró la sucursal no es lo que contó el inventario. `diferencia`: coinciden. */
  hallazgo: Hallazgo | null;
}

/**
 * **Cómo se lee un recuento del seguimiento** (regla confirmada el 2026-12-09). Todo en la unidad base de Kepler:
 *  · la rectificación es el recuento menos lo que Kepler tenía al recontar (no al corte: lo vendido entre el corte y el
 *    recuento ya lo movió Kepler);
 *  · el hallazgo compara el recuento con lo que contó el inventario: si coinciden, el inventario estaba bien y lo que
 *    falla es Kepler (diferencia); si no, el inventario se contó mal (mal conteo).
 * Sin el número de Kepler al recontar no hay veredicto ni rectificación: se declara, nunca se toma como cero.
 */
export function leerRecuento(recuento: number | null, keplerAlRecontar: number | null, contadoEnElInventario: number | null): LecturaDelRecuento {
  if (recuento === null || !Number.isFinite(recuento)) return { veredicto: null, rectificacion: null, hallazgo: null };
  const hallazgo: Hallazgo | null =
    contadoEnElInventario === null || !Number.isFinite(contadoEnElInventario)
      ? null
      : redondear(recuento) === redondear(contadoEnElInventario) ? 'diferencia' : 'mal_conteo';
  if (keplerAlRecontar === null || !Number.isFinite(keplerAlRecontar)) return { veredicto: null, rectificacion: null, hallazgo };
  const rectificacion = redondear(recuento - keplerAlRecontar);
  return { veredicto: rectificacion === 0 ? 'cuadra' : 'no_cuadra', rectificacion, hallazgo };
}

export interface TareaARepartir {
  id: string;
  item_id: string;
  excluidos: readonly string[];
  valor: number | null;
  /** Quién la tiene hoy (`taken_by`), o nadie. */
  dueno: string | null;
}

export interface Reparto {
  /** id de la tarea → su dueño (o `null`: se queda pendiente). Sólo las que cambian. */
  cambios: Map<string, string | null>;
  /** Tareas que ninguna de las personas puede hacer: las contaron todas en el inventario. */
  sin_quien: string[];
  /** Cuántas tareas vivas queda teniendo cada persona. */
  carga: Map<string, number>;
}

/**
 * **A quién le toca cada producto.** Un solo dueño por tarea. Quien ya la tiene y sigue en la lista la conserva; lo
 * demás va, en orden de prioridad, a la persona con menos tareas que NO lo contó en el inventario. Si todas lo
 * contaron, se queda pendiente y se dice (`sin_quien`).
 */
export function repartir(tareas: readonly TareaARepartir[], personas: readonly string[]): Reparto {
  const carga = new Map(personas.map((p) => [p, 0] as [string, number]));
  const cambios = new Map<string, string | null>();
  const sin_quien: string[] = [];
  const porRepartir: TareaARepartir[] = [];
  for (const t of tareas) {
    if (t.dueno && carga.has(t.dueno) && !t.excluidos.includes(t.dueno)) carga.set(t.dueno, (carga.get(t.dueno) ?? 0) + 1);
    else porRepartir.push(t);
  }
  for (const t of [...porRepartir].sort(prioridad)) {
    const posibles = personas.filter((p) => !t.excluidos.includes(p));
    if (!posibles.length) {
      sin_quien.push(t.id);
      if (t.dueno !== null) cambios.set(t.id, null);
      continue;
    }
    const elegida = posibles.reduce((m, p) => ((carga.get(p) ?? 0) < (carga.get(m) ?? 0) ? p : m), posibles[0]);
    carga.set(elegida, (carga.get(elegida) ?? 0) + 1);
    if (t.dueno !== elegida) cambios.set(t.id, elegida);
  }
  return { cambios, sin_quien, carga };
}
