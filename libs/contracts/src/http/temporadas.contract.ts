/**
 * `[PQ.94]` Compras › Temporadas — el contrato entre la API (`/compras/temporadas`) y la pantalla.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md` §19.8–§19.11. Las tablas viven en
 * `catalog.seasons` · `catalog.season_dates` · `catalog.season_products` (migración 20261110010537).
 *
 * ⛔ Una sola puerta de escritura (§19.8): sólo estos endpoints escriben la temporada de un producto.
 * ⛔ ADR-056: lo PROPUESTO (fechas o productos) no frena ni etiqueta nada; sólo lo confirmado.
 *
 * Sólo tipos y funciones puras: no pega al bundle.
 */

export type EstadoFechasTemporada = 'propuesta' | 'confirmada';
/** Dónde está HOY cada temporada-año respecto de su ventana de venta (hora de México). */
export type MomentoTemporada = 'por_iniciar' | 'en_venta' | 'terminada';
export type DecisionTemporada = 'confirmada' | 'descartada';
/** Si el producto vuelve cada año a esa temporada, o fue de un solo año. */
export type RecurrenciaTemporada = 'anual' | 'solo_un_anio';
/** `compra_unica`: no se repone (lo que sobra es remate). `hasta_corte`: se repone hasta la fecha de corte. */
export type ReposicionTemporada = 'compra_unica' | 'hasta_corte';
export type OrigenDecisionTemporada = 'propuesta_del_sistema' | 'manual';

export interface FechasTemporada {
  readonly id: string;
  readonly year: number;
  /** `YYYY-MM-DD`. Ventana de VENTA DEL MAYORISTA (va adelantada a la del consumidor, §19.11). */
  readonly sale_from: string;
  readonly sale_to: string;
  /** `null` = nadie la definió (no se inventa). */
  readonly buy_by: string | null;
  readonly cutoff: string | null;
  readonly clearance_from: string | null;
  readonly status: EstadoFechasTemporada;
  /** De dónde salió la propuesta (para que nadie la tome por dato). */
  readonly proposal_source: string | null;
  readonly confirmed_by_name: string | null;
  readonly confirmed_at: string | null;
  readonly momento: MomentoTemporada;
}

export interface TemporadaResumen {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly date_rule: 'fija' | 'movil';
  /** Del año más reciente al más viejo. */
  readonly fechas: readonly FechasTemporada[];
  /** Decisiones vigentes de las áreas (no cuenta candidatos: eso es por temporada-año). */
  readonly productos: { readonly confirmados: number; readonly descartados: number };
}

export interface TemporadasVista {
  /** `YYYY-MM-DD`, hoy en México: contra esto se calcula `momento`. */
  readonly hoy: string;
  /** Ordenadas: la que está en venta, después las por iniciar (la más cercana primero), al final las terminadas. */
  readonly temporadas: readonly TemporadaResumen[];
}

export interface CandidatoTemporada {
  readonly sku: string;
  readonly nombre: string;
  /** Pesos netos, sell-out canónico (Wincaja + Kepler), meses de la ventana. */
  readonly venta_temporada: number;
  readonly venta_12m: number;
  /** 0..1: qué parte de su venta de 12 meses cayó en la ventana. */
  readonly concentracion: number;
  readonly venta_mes_siguiente: number;
  /** `null` = el mes siguiente no ha cerrado: no se puede decir si se desplomó. */
  readonly cayo_despues: boolean | null;
  readonly por_nombre: boolean;
  readonly decision: DecisionTemporada | null;
  readonly decidido_at: string | null;
}

/**
 * `[PQ.99.1]` Por qué un producto NO entra a la propuesta de este año: la primera regla de la propuesta que no
 * cumple, en el orden en que se revisan (`catalog.v_season_product_sales`).
 *   sin_venta    · no vendió en los meses de la ventana
 *   venta_baja   · vendió menos de $5,000 en la ventana
 *   sin_base     · su venta de 12 meses suma cero: no se puede decir qué parte cayó en la ventana
 *   todo_el_anio · menos del 60 % de su año cayó en la ventana
 *   sin_senal    · ni su nombre es de la temporada ni se desplomó el mes siguiente (o ese mes no ha cerrado)
 */
export type MotivoFueraDePropuesta = 'sin_venta' | 'venta_baja' | 'sin_base' | 'todo_el_anio' | 'sin_senal';

/** Una decisión vigente de la temporada que NO salió en la propuesta de este año (manual u otro año). */
export interface DecisionFueraDePropuesta {
  readonly sku: string;
  readonly nombre: string | null;
  readonly decision: DecisionTemporada;
  readonly origin: OrigenDecisionTemporada;
  // ── [PQ.99.1] Su venta en la misma ventana y el motivo. Opcionales: una API anterior no los manda, y
  //    `null` = no se pudo medir (la vista de la venta no está en esa base). Nunca se pintan como cero.
  readonly decidido_at?: string | null;
  /** Pesos netos en los meses de la ventana. 0 = se midió y no vendió (`motivo` = 'sin_venta'). */
  readonly venta_temporada?: number | null;
  readonly venta_12m?: number | null;
  /** 0..1. `null` = no se puede calcular (no vendió, o su año suma cero). */
  readonly concentracion?: number | null;
  readonly venta_mes_siguiente?: number | null;
  readonly cayo_despues?: boolean | null;
  readonly por_nombre?: boolean | null;
  readonly motivo?: MotivoFueraDePropuesta | null;
}

export interface CandidatosTemporada {
  readonly season_date_id: string;
  readonly season_id: string;
  readonly temporada: string;
  readonly year: number;
  readonly sale_from: string;
  readonly sale_to: string;
  readonly fechas_status: EstadoFechasTemporada;
  /** Meses que contaron como ventana (`fn_season_window_months`): un mes entra si la ventana cubre la mitad de sus días. */
  readonly meses: { readonly desde: string; readonly hasta: string };
  /** `false` = la ventana o su mes siguiente no han cerrado: la propuesta todavía puede cambiar y «cayó después» sale sin medir. */
  readonly ventana_cerrada: boolean;
  /**
   * Con cuántos meses de venta se calculó el «% de su año» (12 = completo). Menos de 12 pasa en las temporadas de
   * 2025: antes de 2025 no hay historia, así que el porcentaje sale INFLADO y la pantalla lo tiene que decir.
   */
  readonly base: { readonly meses: number; readonly completa: boolean };
  /** Cuándo se calculó (la API lo guarda: una temporada pasada no cambia). */
  readonly calculado_at: string;
  /**
   * `[PQ.99.1]` La edad de la VENTA con que se calculó: el sello del último refresco de `mv_sellout_monthly`,
   * leído ANTES de calcular y guardado junto con las filas (puede decir «un poco más vieja», nunca «más nueva»).
   * `null` = no se pudo medir. Opcional: una API anterior no lo manda.
   */
  readonly venta_al?: string | null;
  readonly candidatos: readonly CandidatoTemporada[];
  readonly fuera_de_propuesta: readonly DecisionFueraDePropuesta[];
  readonly resumen: {
    readonly propuestos: number;
    readonly confirmados: number;
    readonly descartados: number;
    readonly por_decidir: number;
  };
}

export interface DecisionProductoTemporadaDto {
  readonly sku: string;
  readonly decision: DecisionTemporada;
  readonly recurrence?: RecurrenciaTemporada | null;
  readonly only_year?: number | null;
  readonly replenishment?: ReposicionTemporada | null;
  readonly reason?: string | null;
  readonly origin: OrigenDecisionTemporada;
  /** Lo que vio el patrón al decidir (venta, concentración, desplome, año). Se guarda tal cual. */
  readonly evidence?: Record<string, unknown> | null;
}

export interface DecisionesTemporadaDto {
  readonly decisiones: readonly DecisionProductoTemporadaDto[];
}

/** Un lote nunca se reporta como «todo falló» por uno: dice cuántos entraron y cuáles no, con su motivo. */
export interface DecisionesTemporadaRespuesta {
  readonly guardadas: number;
  readonly fallidas: ReadonlyArray<{ readonly sku: string; readonly motivo: string }>;
}

export interface ConfirmarFechasTemporadaDto {
  readonly sale_from: string;
  readonly sale_to: string;
  readonly buy_by?: string | null;
  readonly cutoff?: string | null;
  readonly clearance_from?: string | null;
}

export interface ConfirmarFechasTemporadaRespuesta {
  readonly id: string;
  readonly status: 'confirmada';
}

/** Tope de un lote: más que el mayor universo medido (Navidad 2025, 140 propuestas). */
export const TEMPORADAS_LOTE_MAX = 300;

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
/** `YYYY-MM-DD` que EXISTE: `2026-02-30` no pasa (V8 lo acepta en `Date.parse`; Postgres lo rechaza con 22008). */
const esFecha = (v: unknown): v is string => {
  const m = typeof v === 'string' ? FECHA.exec(v) : null;
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(Date.UTC(y, mo - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === mo - 1 && f.getUTCDate() === d;
};

/**
 * La misma regla que los CHECK de `catalog.season_products`, para decirla ANTES de enviar y en la API.
 * Devuelve el motivo en llano, o `null` si la decisión es válida.
 */
export function validarDecisionTemporada(d: Partial<DecisionProductoTemporadaDto> | null | undefined): string | null {
  const sku = typeof d?.sku === 'string' ? d.sku : '';
  if (!sku || sku !== sku.trim() || sku.length > 20) return 'La clave del producto no es válida.';
  if (d?.origin !== 'propuesta_del_sistema' && d?.origin !== 'manual') return 'Falta decir si el producto vino de la propuesta o se agregó a mano.';
  if (d?.decision === 'descartada') {
    if (!String(d.reason ?? '').trim()) return 'Para descartar hay que decir por qué (así la propuesta no vuelve sin explicación).';
    return null;
  }
  if (d?.decision !== 'confirmada') return 'La decisión es confirmar o descartar.';
  if (d.recurrence !== 'anual' && d.recurrence !== 'solo_un_anio') return 'Falta decir si el producto vuelve cada año o fue de un solo año.';
  if (d.recurrence === 'solo_un_anio' && !(Number.isInteger(d.only_year) && Number(d.only_year) >= 2020 && Number(d.only_year) <= 2100)) {
    return 'Si fue de un solo año, falta decir de cuál.';
  }
  if (d.recurrence === 'anual' && d.only_year != null) return 'Un producto anual no lleva año.';
  if (d.replenishment !== 'compra_unica' && d.replenishment !== 'hasta_corte') return 'Falta decir si es compra única o se repone hasta el corte.';
  return null;
}

/**
 * La misma regla que los CHECK de `catalog.season_dates`. Motivo en llano, o `null`. Con `year`, además, la venta
 * tiene que EMPEZAR en ese año (la temporada-año se nombra por el año en que empieza su venta: Reyes 2026 empieza
 * el 26-dic-2026 y termina en enero de 2027).
 */
export function validarFechasTemporada(f: Partial<ConfirmarFechasTemporadaDto> | null | undefined, year?: number): string | null {
  if (!esFecha(f?.sale_from) || !esFecha(f?.sale_to)) return 'Faltan las fechas de venta (desde y hasta).';
  if (year != null && Number(f.sale_from.slice(0, 4)) !== year) return `La venta de la temporada ${year} tiene que empezar en ${year}.`;
  if (f.sale_to < f.sale_from) return 'La venta no puede terminar antes de empezar.';
  if (f.buy_by != null && (!esFecha(f.buy_by) || f.buy_by > f.sale_from)) return 'La compra tiene que ser antes de que empiece la venta.';
  if (f.cutoff != null && (!esFecha(f.cutoff) || f.cutoff < f.sale_from || f.cutoff > f.sale_to)) return 'El corte de reposición tiene que caer dentro de la venta.';
  if (f.clearance_from != null && (!esFecha(f.clearance_from) || f.clearance_from <= f.sale_to)) return 'El remate empieza después de que termina la venta.';
  return null;
}

// ── [PQ.99.2] Proponer el año siguiente ──────────────────────────────────────────────────────────────────────────
//
// Ficha «Temporadas: proponer el año siguiente» (firmada el 2026-12-19). La copia vive AQUÍ, pura, para que el
// diálogo muestre exactamente lo que la API guarda: las dos llaman a `planDePropuesta` / `proponerFechasTemporada`.
// ⛔ Lo propuesto no frena ni marca nada (ADR-056): sólo «Confirmar fechas» lo vuelve confirmado.

/** Las cinco fechas de una temporada-año, `YYYY-MM-DD`; `null` = nadie la definió y se queda vacía (D3). */
export interface FechasPropuestas {
  readonly sale_from: string;
  readonly sale_to: string;
  readonly buy_by: string | null;
  readonly cutoff: string | null;
  readonly clearance_from: string | null;
}

export interface ProponerAnioTemporadasDto {
  readonly year: number;
}

/**
 * Lo que pasó con UNA temporada al proponer el año:
 *  · `creada`            · se creó la fila del año, como propuesta, copiada de `desde_anio`
 *  · `ya_existia`        · ya había fila de ese año (la creó otra persona, antes o al mismo tiempo): no se toca
 *  · `sin_anio_anterior` · la temporada no tiene ningún año anterior de dónde copiar
 *  · `invalida`          · la copia no cumple las reglas de la tabla (`motivo`), y no se creó
 */
export type ResultadoPropuestaTemporada = 'creada' | 'ya_existia' | 'sin_anio_anterior' | 'invalida';

export interface PropuestaDeTemporada {
  readonly season_id: string;
  readonly temporada: string;
  readonly resultado: ResultadoPropuestaTemporada;
  /** De qué año se copió; `null` si no hubo de dónde. */
  readonly desde_anio: number | null;
  /** Las fechas copiadas (las guardadas, si `creada`); `null` si no se calcularon. */
  readonly fechas: FechasPropuestas | null;
  readonly motivo: string | null;
}

/** La respuesta separa lo creado, lo que ya existía y lo que no se pudo, temporada por temporada. */
export interface ProponerAnioTemporadasRespuesta {
  readonly year: number;
  readonly temporadas: readonly PropuestaDeTemporada[];
}

const DIA_MS = 86_400_000;
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const ORDINALES = ['primer', 'segundo', 'tercer', 'cuarto', 'último'];

const aUtc = (s: string): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const deUtc = (f: Date): string => f.toISOString().slice(0, 10);
const diasEntre = (a: string, b: string): number => Math.round((aUtc(b).getTime() - aUtc(a).getTime()) / DIA_MS);
const masDias = (s: string, n: number): string => deUtc(new Date(aUtc(s).getTime() + n * DIA_MS));

/** Fecha fija: la misma fecha `k` años después, desde SU propio año (una venta que cruza diciembre conserva el cruce). El 29-feb pasa al 28-feb. */
function enAnios(s: string, k: number): string {
  const [y, m, d] = s.split('-').map(Number);
  const y2 = y + k;
  const ultimo = new Date(Date.UTC(y2, m, 0)).getUTCDate();
  return `${y2}-${String(m).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

/** Qué número de su día de la semana es una fecha dentro de su mes (1-5). */
const ordinalEnElMes = (s: string): number => Math.ceil(Number(s.slice(8, 10)) / 7);

/** El `n`-ésimo `diaSemana` (0 = domingo) de un mes; si no existe (un quinto), el último del mes. */
function nEsimoDelMes(year: number, mes: number, diaSemana: number, n: number): string {
  const primero = new Date(Date.UTC(year, mes - 1, 1)).getUTCDay();
  let dia = 1 + ((diaSemana - primero + 7) % 7) + (n - 1) * 7;
  const ultimo = new Date(Date.UTC(year, mes, 0)).getUTCDate();
  while (dia > ultimo) dia -= 7;
  return `${year}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/**
 * De qué fila se copia el año `year`: la del último año ANTERIOR que exista, propuesta o confirmada (D2). Si faltó
 * un año intermedio, se copia del último que haya. `null` = no hay año anterior.
 */
export function fechasParaCopiar<T extends FechasPropuestas & { readonly year: number }>(fechas: readonly T[], year: number): T | null {
  return fechas.filter((f) => f.year < year).sort((a, b) => b.year - a.year)[0] ?? null;
}

/**
 * Las fechas de `year` copiadas de las de otro año anterior, con la regla de la temporada (D2 y D3):
 *  · fija  · cada fecha avanza los mismos años desde su propio año; el 29-feb pasa al 28-feb.
 *  · móvil · manda el fin de la venta: cae en el mismo día de la semana y el mismo número dentro de su mes (el
 *            Día del Padre: tercer domingo de junio; si alguien lo corrigió, se copia la corrección). Las demás
 *            fechas conservan su distancia en días. Si ese número no existe ese año (un quinto), el último del mes.
 * Copia todo lo que traiga el año anterior; lo vacío se queda vacío (D3). Si la copia no cumple las reglas de la
 * tabla, devuelve el motivo en llano y no se crea.
 */
export function proponerFechasTemporada(
  desde: FechasPropuestas & { readonly year: number },
  regla: 'fija' | 'movil',
  year: number,
): { readonly ok: true; readonly fechas: FechasPropuestas } | { readonly ok: false; readonly motivo: string } {
  if (!Number.isInteger(year) || year <= desde.year) return { ok: false, motivo: `Se copia de un año anterior a ${year}.` };
  let mover: (s: string) => string;
  if (regla === 'movil') {
    const ancla = desde.sale_to;
    // El ancla avanza desde SU propio año: un fin de venta en enero del año siguiente sigue en enero del siguiente.
    const anioAncla = Number(ancla.slice(0, 4)) + (year - desde.year);
    const nueva = nEsimoDelMes(anioAncla, Number(ancla.slice(5, 7)), aUtc(ancla).getUTCDay(), ordinalEnElMes(ancla));
    mover = (s) => masDias(nueva, diasEntre(ancla, s));
  } else {
    const k = year - desde.year;
    mover = (s) => enAnios(s, k);
  }
  const opc = (s: string | null): string | null => (s ? mover(s) : null);
  const fechas: FechasPropuestas = {
    sale_from: mover(desde.sale_from), sale_to: mover(desde.sale_to),
    buy_by: opc(desde.buy_by), cutoff: opc(desde.cutoff), clearance_from: opc(desde.clearance_from),
  };
  const motivo = validarFechasTemporada(fechas, year);
  return motivo ? { ok: false, motivo } : { ok: true, fechas };
}

/**
 * «De dónde salen las fechas» de una fila creada al proponer: se guarda en `proposal_source` y la pantalla lo
 * muestra, para que nadie tome la copia por un dato medido.
 */
export function fuenteDePropuesta(desde: { readonly year: number; readonly sale_to: string }, regla: 'fija' | 'movil', year: number): string {
  const base = `copiadas de ${desde.year} con «Proponer ${year}»`;
  if (regla === 'fija') {
    const k = year - desde.year;
    return `${base}: cada fecha, ${k === 1 ? 'un año' : `${k} años`} después`;
  }
  const n = ordinalEnElMes(desde.sale_to);
  const cual = ORDINALES[Math.min(n, 5) - 1];
  return `${base}: la venta termina el ${cual} ${DIAS_SEMANA[aUtc(desde.sale_to).getUTCDay()]} de ${MESES_LARGOS[Number(desde.sale_to.slice(5, 7)) - 1]}, y las demás fechas guardan su distancia`;
}

/** Lo que se propondría en UNA temporada que no tiene el año. */
export interface PropuestaPlaneada {
  readonly season_id: string;
  readonly temporada: string;
  readonly date_rule: 'fija' | 'movil';
  readonly desde_anio: number | null;
  readonly fechas: FechasPropuestas | null;
  /** Por qué no se puede proponer (sin año anterior o la copia no cumple las reglas); `null` si se puede. */
  readonly motivo: string | null;
}

export interface PlanDePropuesta {
  readonly year: number;
  /** Sólo las temporadas que NO tienen ese año, en el orden del calendario. */
  readonly temporadas: readonly PropuestaPlaneada[];
}

/** Los años que se pueden proponer hoy: el año en curso y el siguiente (hora de México). */
export function aniosQueSePuedenProponer(hoy: string): readonly [number, number] {
  const y = Number(hoy.slice(0, 4));
  return [y, y + 1];
}

/**
 * El año que falta proponer HOY y lo que se propondría, con TODAS las fechas de cada temporada (no sólo la que
 * muestra su fila). `null` = no falta nada que avisar.
 *  · Si alguna temporada no tiene el año en curso, ese es el que falta (ya va tarde).
 *  · Si no, el siguiente, pero sólo cuando alguna temporada ya no tiene fechas por delante (ninguna por iniciar ni
 *    en venta): es cuando el calendario deja de poder decir qué sigue. Antes, el aviso sería ruido.
 *  · Un año sólo «falta» si al menos una temporada se puede proponer: una temporada sin ningún año (o cuya copia no
 *    cumple las reglas) no ata el aviso al año en curso ni deja fuera a las que sí necesitan el siguiente.
 */
export function planDePropuesta(vista: Pick<TemporadasVista, 'hoy' | 'temporadas'>): PlanDePropuesta | null {
  const [actual, siguiente] = aniosQueSePuedenProponer(vista.hoy);
  const plan = (year: number): PlanDePropuesta | null => {
    const temporadas = vista.temporadas.filter((t) => !t.fechas.some((f) => f.year === year)).map((t) => lineaDePropuesta(t, year));
    return temporadas.some((t) => t.fechas) ? { year, temporadas } : null;
  };
  const enCurso = plan(actual);
  if (enCurso) return enCurso;
  const sinNadaDelante = vista.temporadas.some(
    (t) => t.fechas.length > 0 && !t.fechas.some((f) => f.momento === 'por_iniciar' || f.momento === 'en_venta'),
  );
  return sinNadaDelante ? plan(siguiente) : null;
}

function lineaDePropuesta(t: TemporadaResumen, year: number): PropuestaPlaneada {
  const desde = fechasParaCopiar(t.fechas, year);
  if (!desde) {
    return { season_id: t.id, temporada: t.name, date_rule: t.date_rule, desde_anio: null, fechas: null, motivo: 'No tiene un año anterior de dónde copiar.' };
  }
  const p = proponerFechasTemporada(desde, t.date_rule, year);
  return p.ok
    ? { season_id: t.id, temporada: t.name, date_rule: t.date_rule, desde_anio: desde.year, fechas: p.fechas, motivo: null }
    : { season_id: t.id, temporada: t.name, date_rule: t.date_rule, desde_anio: desde.year, fechas: null, motivo: p.motivo };
}

/**
 * El último día de la cola (lo que se sigue vendiendo después del cierre, ya en remate). D14 (firmada el 23-dic): el
 * mismo plazo con el que `catalog.v_product_season_status` da por viva una temporada (`clearance_from` o el día después
 * del cierre, más 59 días). El Excel de Navidad 2026 contaba la cola sólo hasta el 2-feb. Volverla una fecha de cada
 * temporada, que Compras confirma en el calendario, va en R2: este es el único lugar que cambia (el
 * servidor y el calendario de la pantalla leen éste).
 */
export function finDeLaCola(f: { readonly sale_to: string; readonly clearance_from: string | null }): string {
  const DIA = 86_400_000;
  const inicio = f.clearance_from ? Date.parse(`${f.clearance_from}T00:00:00Z`) : Date.parse(`${f.sale_to}T00:00:00Z`) + DIA;
  return new Date(inicio + 59 * DIA).toISOString().slice(0, 10);
}

// ── `[PQ.97]` «En curso»: las luces de la temporada que se está vendiendo ─────────────────────────────────────────────
//
// `GET /compras/temporadas/fechas/:id/en-curso`. Ficha «Temporadas: el semáforo de la temporada en curso y el remate»
// (D1–D14). Sólo lee. Las cantidades van en la unidad base del producto (pieza o kilo; `unidad_mezclada` avisa cuando
// el producto se vendió en las dos y se suman tal cual). El dinero va en pesos (MXN): la FALTA a precio de venta con
// impuestos (la base de Kepler; la venta de Wincaja se lleva a esa base con su IVA e IEPS) y la SOBRA, el REMATE y
// lo MOVIBLE a costo neto del ERP. Lo que no se pudo medir llega `null`, nunca 0 (ADR-056).

/** `listo` trae luces · `sin_corte` = ninguna sucursal vendió en 14 días · `terminada` = ya pasó su cola. */
export type EstadoEnCurso = 'listo' | 'sin_corte' | 'terminada';
/** El CEDIS es el almacén que no vende al público; las demás son tiendas (una ruta suma a la sucursal que la surte). */
export type TipoAlmacenEnCurso = 'tienda' | 'cedis';
/** `confirmado` = está en la temporada este año · `por_decidir` = la venta lo propone y nadie lo ha decidido. */
export type GrupoEnCurso = 'confirmado' | 'por_decidir';
/** Por qué un producto no tiene luces: sin año anterior con qué medir el ritmo, o sin existencia leída en ningún almacén. */
export type MotivoSinLuz = 'sin_factor' | 'sin_existencia';
/** La unidad base de las cantidades de un producto: la pantalla dice «pz» o «kg». */
export type UnidadEnCurso = 'pieza' | 'kilo';

export interface VentanaEnCurso {
  readonly desde: string;
  readonly hasta: string;
}

export interface LuzSucursalEnCurso {
  /** Código del almacén: la pantalla lo nombra (`| sucursal`), nunca lo muestra crudo. */
  readonly almacen: string;
  readonly tipo: TipoAlmacenEnCurso;
  /** `null` = no hay existencia leída en ese almacén. */
  readonly existencia: number | null;
  readonly en_camino: number;
  /** De aquí a `del_cedis`: `null` cuando el producto no se pudo medir (`medido: false`), nunca 0. */
  readonly demanda_resto: number | null;
  readonly falta: number | null;
  readonly sobra: number | null;
  readonly remate: number | null;
  /** Lo que esta tienda manda a otras tiendas y lo que recibe de ellas (Movible). */
  readonly envia: number | null;
  readonly recibe: number | null;
  /** Lo que el CEDIS le surte a esta tienda (D4: después de lo que sobra en otras tiendas). */
  readonly del_cedis: number | null;
  /**
   * El dinero de cada luz aquí, con la base del producto (la falta a precio; lo demás a costo). Por producto suman a su
   * `falta_dinero`, `sobra_dinero`, `remate_dinero` y `movible_dinero` (lo que manda). `null` = sin precio o costo, o
   * sin medir. La pantalla filtra por sucursal con esto: no valora por su cuenta.
   */
  readonly falta_dinero: number | null;
  readonly sobra_dinero: number | null;
  readonly remate_dinero: number | null;
  readonly envia_dinero: number | null;
}

export interface LuzEnCurso {
  readonly sku: string;
  /** `''` = el producto no está en el catálogo de la Suite. */
  readonly nombre: string;
  readonly grupo: GrupoEnCurso;
  /** `false` = no hay con qué calcular sus luces; `motivo` dice por qué. */
  readonly medido: boolean;
  readonly motivo: MotivoSinLuz | null;
  /** `null` = vendió y ningún almacén tiene renglón de existencia (motivo `sin_existencia`). */
  readonly existencia: number | null;
  readonly en_camino: number;
  /** Lo que vendió en los 14 días que terminan en el corte. */
  readonly venta_u14: number;
  /** Lo que se espera vender, desde `hoy` (D15), en lo que falta de la venta y en la cola (`null` = sin factor). */
  readonly demanda_resto: number | null;
  readonly demanda_cola: number | null;
  /** Precio de venta por unidad (14 días o la temporada) y costo por unidad; `null` = sin dato. */
  readonly precio: number | null;
  readonly costo: number | null;
  /** D6: el costo salió de lo que viene en camino porque el producto no tiene costo propio. */
  readonly costo_de_lo_que_viene: boolean;
  readonly falta: number | null;
  readonly sobra: number | null;
  readonly remate: number | null;
  readonly movible: number | null;
  readonly falta_dinero: number | null;
  readonly sobra_dinero: number | null;
  readonly remate_dinero: number | null;
  readonly movible_dinero: number | null;
  /** La existencia valorada a costo (lo que pesa un «Por decidir»). */
  readonly existencia_dinero: number | null;
  /** D12: el producto se cuenta en otra temporada viva; aquí se muestra con esa nota y no suma. */
  readonly se_cuenta_en: { readonly season_date_id: string; readonly temporada: string; readonly year: number | null } | null;
  readonly unidad_mezclada: boolean;
  /** La unidad de sus cantidades. `null` = se vendió en pieza y en kilo (`unidad_mezclada`) o la venta no la trae. */
  readonly unidad: UnidadEnCurso | null;
  readonly sucursales: readonly LuzSucursalEnCurso[];
}

export interface TotalesEnCurso {
  readonly confirmados: number;
  readonly no_medidos: number;
  /** El dinero de las luces: `null` cuando ningún confirmado se pudo medir (o no hay confirmados), nunca $0. */
  readonly falta_dinero: number | null;
  /** D7: la falta sin las de menos de una pieza (lo que se ve sin abrir «menores»). */
  readonly falta_dinero_desde_una_pieza: number | null;
  readonly sobra_dinero: number | null;
  readonly remate_dinero: number | null;
  readonly movible_dinero: number | null;
  /** Productos con luz y sin costo (D6): su dinero no está en los totales; sus piezas sí. */
  readonly sin_costo: number;
  readonly por_decidir: number;
  /** La existencia a costo de los «Por decidir» con valor; `null` = ninguno lo tiene. */
  readonly por_decidir_existencia_dinero: number | null;
  /** «Por decidir» sin valor (sin costo o sin renglón de existencia): no están en la suma de arriba. */
  readonly por_decidir_sin_valor: number;
}

export interface EnCursoTemporada {
  readonly season_date_id: string;
  readonly season_id: string;
  readonly temporada: string;
  readonly year: number;
  /** Hoy en México, `YYYY-MM-DD`. */
  readonly hoy: string;
  readonly sale_from: string;
  readonly sale_to: string;
  readonly clearance_from: string | null;
  /** Hasta cuándo cuenta la cola (D14): 60 días desde que empieza el remate, el plazo de `v_product_season_status`. */
  readonly cola_hasta: string;
  readonly estado: EstadoEnCurso;
  /** El último día COMPLETO de venta en toda la red; `null` si no hay corte. */
  readonly corte: string | null;
  /** La sucursal más atrasada, la que fija el corte. */
  readonly corte_lo_fija: string | null;
  /** `false` = no hay fechas del año anterior: no hay factores y las luces salen sin medir. */
  readonly con_anterior: boolean;
  /**
   * Qué parte de la venta de los últimos 14 días falta por venderse, desde `hoy`, en la temporada y en la cola (año
   * anterior). Desde `hoy` y no desde el corte (D15): la existencia es la de hoy.
   */
  readonly factores: { readonly resto: number | null; readonly cola: number | null };
  /** Las ventanas con que se midieron los factores (este año y el anterior). `null` si no hubo corte. */
  readonly ventanas: {
    readonly u14: VentanaEnCurso;
    readonly u14_anterior: VentanaEnCurso;
    readonly resto_anterior: VentanaEnCurso | null;
    readonly cola_anterior: VentanaEnCurso | null;
  } | null;
  /** D5: las sucursales que vendieron la temporada los dos años; sólo con ellas se compara contra el anterior. */
  readonly mismas_sucursales: readonly string[];
  /** `null` mientras `estado` no sea `listo`. */
  readonly totales: TotalesEnCurso | null;
  readonly productos: readonly LuzEnCurso[];
  /** Cuándo se calculó (D10: la API lo guarda unos minutos) y cuánto tardó el cálculo. */
  readonly calculado_at: string;
  readonly calculo_ms: number;
}
