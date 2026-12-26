import type {
  CandidatosTemporada, DecisionTemporada, MotivoFueraDePropuesta, OrigenDecisionTemporada,
} from '@megadulces/contracts';

/**
 * `[PQ.99.1]` Compras › Temporadas: los productos de una temporada-año en UNA tabla (ficha PQ.99.1, D1–D3).
 *
 * Antes eran dos: la propuesta de este año, con su venta, y «fuera de la propuesta», sin venta. La tira contaba
 * sólo la primera, así que decía muchos menos confirmados de los que Pedido marca. Ahora cada producto decidido
 * que aplica a este año es una fila, con su venta, cómo llegó y, si no lo propone la venta, por qué.
 *
 * Puro (sin Angular) para probarlo solo: `temporadas-productos.spec.ts`.
 */

/** Cómo llegó un producto a la temporada-año. */
export type LlegoTemporada = 'propuesta' | 'antes' | 'manual';

export interface FilaProductoTemporada {
  readonly sku: string;
  readonly nombre: string;
  /** Pesos en los meses de la ventana. `null` = sin dato (nunca se pinta como cero). */
  readonly venta_temporada: number | null;
  readonly concentracion: number | null;
  readonly cayo_despues: boolean | null;
  readonly por_nombre: boolean | null;
  readonly decision: DecisionTemporada | null;
  readonly llego: LlegoTemporada;
  /** El origen guardado; al volver a decidir se conserva (una decisión «a mano» no se vuelve «propuesta»). */
  readonly origin: OrigenDecisionTemporada;
  /** Por qué no lo propone la venta. `null` en lo propuesto, o si no se pudo medir. */
  readonly motivo: MotivoFueraDePropuesta | null;
  /** Para ordenar por decisión: por decidir (0) → confirmado (1) → descartado (2). */
  readonly orden_decision: number;
}

const ORDEN_DECISION = (d: DecisionTemporada | null): number => (d === null ? 0 : d === 'confirmada' ? 1 : 2);

/**
 * Las filas, en el orden de la bandeja: primero lo que espera decisión, después del que más vendió al que menos
 * (sin dato al final), y a igual venta por SKU.
 */
export function filasDeProductos(c: CandidatosTemporada | null): FilaProductoTemporada[] {
  if (!c) return [];
  const propuestas: FilaProductoTemporada[] = c.candidatos.map((x) => ({
    sku: x.sku, nombre: x.nombre, venta_temporada: Number(x.venta_temporada), concentracion: Number(x.concentracion),
    cayo_despues: x.cayo_despues, por_nombre: x.por_nombre, decision: x.decision,
    llego: 'propuesta', origin: 'propuesta_del_sistema', motivo: null, orden_decision: ORDEN_DECISION(x.decision),
  }));
  const fuera: FilaProductoTemporada[] = c.fuera_de_propuesta.map((x) => ({
    sku: x.sku, nombre: x.nombre ?? '',
    venta_temporada: x.venta_temporada == null ? null : Number(x.venta_temporada),
    concentracion: x.concentracion == null ? null : Number(x.concentracion),
    cayo_despues: x.cayo_despues ?? null, por_nombre: x.por_nombre ?? null, decision: x.decision,
    llego: x.origin === 'manual' ? 'manual' : 'antes', origin: x.origin, motivo: x.motivo ?? null,
    orden_decision: ORDEN_DECISION(x.decision),
  }));
  return [...propuestas, ...fuera].sort((a, b) =>
    a.orden_decision - b.orden_decision
    || (b.venta_temporada ?? -Infinity) - (a.venta_temporada ?? -Infinity)
    || a.sku.localeCompare(b.sku));
}

export interface CuentasProductos {
  /** Lo que propone la venta de este año. */
  readonly propuestos: number;
  /** Por decidir: sólo existe en la propuesta (lo de fuera ya tiene decisión). */
  readonly porDecidir: number;
  /** Confirmados que aplican a este año: es lo que marca Pedido cuando las fechas están confirmadas (D1). */
  readonly confirmados: number;
  readonly confirmadosPropuesta: number;
  readonly confirmadosFuera: number;
  readonly descartados: number;
  readonly descartadosPropuesta: number;
  readonly descartadosFuera: number;
}

/** La tira (D1): cuenta TODAS las decisiones que aplican a la temporada-año, no sólo las de la propuesta. */
export function cuentasDeProductos(filas: readonly FilaProductoTemporada[]): CuentasProductos {
  const de = (llego: (l: LlegoTemporada) => boolean, d: DecisionTemporada | null) =>
    filas.filter((f) => llego(f.llego) && f.decision === d).length;
  const prop = (l: LlegoTemporada) => l === 'propuesta';
  const fuera = (l: LlegoTemporada) => l !== 'propuesta';
  const confirmadosPropuesta = de(prop, 'confirmada');
  const confirmadosFuera = de(fuera, 'confirmada');
  const descartadosPropuesta = de(prop, 'descartada');
  const descartadosFuera = de(fuera, 'descartada');
  return {
    propuestos: filas.filter((f) => prop(f.llego)).length,
    porDecidir: de(prop, null),
    confirmados: confirmadosPropuesta + confirmadosFuera, confirmadosPropuesta, confirmadosFuera,
    descartados: descartadosPropuesta + descartadosFuera, descartadosPropuesta, descartadosFuera,
  };
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Cuándo se puede decir si «cayó después»: el día 1 del segundo mes después del último de la ventana (el mes
 * siguiente ya cerró). `hasta` = `YYYY-MM`. Navidad (nov–dic) → «1 feb».
 */
export function seMideEl(hasta: string | null | undefined): string {
  if (!hasta) return '—';
  const [y, m] = hasta.split('-').map(Number);
  if (!y || !m) return '—';
  const mes = (m - 1 + 2) % 12;
  return `1 ${MESES[mes]}`;
}

/** «Cayó después», en la celda: Sí, No, o cuándo se mide. Nunca «sin medir». */
export function textoCayo(v: boolean | null, hasta: string | null | undefined): string {
  return v === null ? `Se mide el ${seMideEl(hasta)}` : v ? 'Sí' : 'No';
}

/** Cómo llegó, en palabras. */
export function textoLlego(l: LlegoTemporada): string {
  return l === 'propuesta' ? 'Lo propone la venta' : l === 'manual' ? 'Agregado a mano' : 'Decidido antes';
}

/**
 * Por qué lo propone la venta (fila propuesta) o por qué no (fila de fuera), en una línea (D3). La de fuera abre con
 * «no propuesto:» para que no se lea como la razón de su decisión (confirmado por otra cosa, no por esto).
 * «Cayó después» tiene su columna: aquí no se repite cuándo se mide.
 */
export function textoPorque(f: FilaProductoTemporada): string {
  if (f.llego === 'propuesta') {
    if (f.por_nombre && f.cayo_despues) return 'por su nombre y cayó después';
    return f.por_nombre ? 'por su nombre' : 'cayó después';
  }
  switch (f.motivo) {
    case 'sin_venta': return 'no propuesto: sin venta en los meses de la temporada';
    case 'venta_baja': return 'no propuesto: vendió menos de $5,000';
    case 'sin_base': return 'no propuesto: sin venta en sus 12 meses';
    case 'todo_el_anio': return 'no propuesto: se vende todo el año';
    case 'sin_senal':
      return f.cayo_despues === false
        ? 'no propuesto: sin palabra de la temporada y no cayó después'
        : 'no propuesto: sin palabra de la temporada';
    default: return '—';
  }
}

/** El filtro de «Cómo llegó» (segmentado). `antes` agrupa lo decidido antes y lo agregado a mano. */
export type FiltroLlego = 'todos' | 'propuesta' | 'antes';

export function esFiltroLlego(v: string | null | undefined): v is FiltroLlego {
  return v === 'todos' || v === 'propuesta' || v === 'antes';
}

export function filtrarFilas(
  filas: readonly FilaProductoTemporada[], filtro: FiltroLlego, coincide: (f: FilaProductoTemporada) => boolean,
): FilaProductoTemporada[] {
  return filas.filter((f) =>
    (filtro === 'todos' || (filtro === 'propuesta' ? f.llego === 'propuesta' : f.llego !== 'propuesta')) && coincide(f));
}

/**
 * Lo que viaja al decidir una fila: su origen GUARDADO (lo agregado a mano sigue «a mano»; antes todo se mandaba
 * como «propuesta del sistema») y lo que la fila mostró, con `null` donde no hubo dato (no un cero).
 */
export function baseDeDecision(f: FilaProductoTemporada, year: number | null): {
  readonly sku: string; readonly origin: OrigenDecisionTemporada; readonly evidence: Record<string, unknown>;
} {
  return {
    sku: f.sku,
    origin: f.origin,
    evidence: {
      venta_temporada: f.venta_temporada, concentracion: f.concentracion, cayo_despues: f.cayo_despues,
      por_nombre: f.por_nombre, motivo: f.motivo, year,
    },
  };
}

/**
 * El total al pie (contrato T.2): suma lo que se ve, en centavos; lo que no tiene dato se cuenta aparte. Si
 * ninguna fila tiene dato, el total es `null` («—»), nunca $0 (regla 19).
 */
export function totalVenta(filas: readonly FilaProductoTemporada[]): { readonly total: number | null; readonly sinDato: number } {
  let centavos = 0;
  let sinDato = 0;
  for (const f of filas) {
    if (f.venta_temporada === null) sinDato += 1;
    else centavos += Math.round(f.venta_temporada * 100);
  }
  return { total: sinDato === filas.length ? null : centavos / 100, sinDato };
}

/**
 * Lo seleccionado que se ve: el lote actúa sólo sobre esto. Lo que el filtro o la búsqueda esconden sigue
 * marcado (vuelve a verse al quitar el filtro), pero no viaja.
 */
export function seleccionQueSeVe(
  seleccion: readonly FilaProductoTemporada[], visibles: readonly FilaProductoTemporada[],
): FilaProductoTemporada[] {
  const ve = new Set(visibles.map((f) => f.sku));
  return seleccion.filter((f) => ve.has(f.sku));
}

/**
 * Cuántos de lo seleccionado ya tienen decisión. La decisión es de la temporada, no del año: confirmar o descartar
 * otra vez la pisa, y el diálogo lo dice antes de enviar (ley 13).
 */
export function decididosEn(seleccion: readonly FilaProductoTemporada[]): { readonly confirmados: number; readonly descartados: number } {
  return {
    confirmados: seleccion.filter((f) => f.decision === 'confirmada').length,
    descartados: seleccion.filter((f) => f.decision === 'descartada').length,
  };
}

type Decididos = { readonly confirmados: number; readonly descartados: number };

/** Lo que el diálogo de confirmar avisa antes de pisar decisiones, en singular o plural. */
export function avisosAlConfirmar(d: Decididos): string[] {
  const r: string[] = [];
  if (d.confirmados) r.push(d.confirmados === 1
    ? '1 ya estaba confirmado: toma la recurrencia y la reposición que elijas aquí.'
    : `${d.confirmados} ya estaban confirmados: toman la recurrencia y la reposición que elijas aquí.`);
  if (d.descartados) r.push(d.descartados === 1
    ? '1 estaba descartado: pasa a confirmado y se borra su motivo.'
    : `${d.descartados} estaban descartados: pasan a confirmados y se borra su motivo.`);
  return r;
}

/** Lo que el diálogo de descartar avisa antes de pisar decisiones, en singular o plural. */
export function avisosAlDescartar(d: Decididos): string[] {
  const r: string[] = [];
  if (d.confirmados) r.push(d.confirmados === 1
    ? '1 estaba confirmado: Pedido deja de marcarlo en todos los años.'
    : `${d.confirmados} estaban confirmados: Pedido deja de marcarlos en todos los años.`);
  if (d.descartados) r.push(d.descartados === 1
    ? '1 ya estaba descartado: su motivo cambia por el de aquí.'
    : `${d.descartados} ya estaban descartados: su motivo cambia por el de aquí.`);
  return r;
}
