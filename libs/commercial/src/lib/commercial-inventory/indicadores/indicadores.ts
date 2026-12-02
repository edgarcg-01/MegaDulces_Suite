/**
 * `[ICR.Z.A3]` **Los indicadores del inventario — la aritmética, pura.**
 *
 * Recibe lo que `indicadores.lectura.ts` leyó (cada pieza con `ok` o su error) y devuelve
 * `IndicadoresDelInventario`. No toca la base: así se prueba con casos de respuesta conocida.
 *
 * Reglas que valen para todos:
 *  - ⛔ Cada indicador lleva su UNIVERSO escrito: qué entró y qué quedó fuera.
 *  - ⛔ Lo que no se pudo medir sale `medido: false` con su motivo; la parte medida va en
 *    `parcial`. Un costo que falta NUNCA vale $0 (el defecto del IRA: «toma $0 cuando falta»).
 *  - «Contado» = `COALESCE(final_qty, count_3, count_2, count_1)`, la misma regla que la compuerta.
 *  - Un renglón contado en caja o paquete sin equivalencia (`no_comparable`, la definición única
 *    `SIN_EQUIVALENCIA` del servicio) no se compara contra el teórico: se cuenta aparte.
 *  - Tolerancia = la del folio (`recount_threshold_pct`), con la regla del servicio:
 *    fuera si |contado − teórico| > |teórico| × tolerancia / 100.
 *  - En un folio TOTAL (`type = 'full'`) rige el cuadre a cero: lo no contado pasa a cero «si se
 *    cerrara ahora». En uno cíclico, lo no contado queda fuera del universo.
 */
import type {
  CambioEntreVueltas,
  CoberturaDeUbicaciones,
  CuadrillaRecomendada,
  DiferenciaSinIva,
  ExactitudDelFolio,
  IndicadorICR,
  IndicadoresDelInventario,
  IntervencionesDelSupervisor,
  LineaBaseExactitud,
  CascadaDelLibroAlConteo,
  DiferenciaDeProducto,
  DiferenciasPorProducto,
  QueSeHace,
  DiferenciaGrande,
  EncabezadoDelReporte,
  PasoDeLaCascada,
  ReporteDelInventario,
  PasanACero,
  RitmoDeLaCuadrilla,
  TiempoPorUbicacion,
} from '@megadulces/contracts';
import { ACCION_CAUSA_CAPTURAR_DOCUMENTO } from '@megadulces/contracts';
import { CAUSA_NEGATIVO_KEPLER, CAUSAS_DE_DIFERENCIA, esCuadreACero } from '../cuadre-a-cero';
import { MIN_CAPTURAS_PARA_RITMO, MIN_CAPTURAS_POR_RAFAGA, HUECO_MAXIMO_MIN } from './indicadores.consultas';

export type Pieza<T> = { readonly ok: true; readonly datos: T } | { readonly ok: false; readonly error: string };

export interface FolioLeido {
  readonly id: string;
  readonly folio: string;
  readonly tipo: string;
  /** `trimestral`, `adhoc`…: con `full` decide si rige el cuadre a cero (`esCuadreACero`). */
  readonly ritmo?: string | null;
  readonly status: string;
  readonly sucursal: string | null;
  readonly tolerancia_pct: number;
  readonly vuelta_actual: number;
  readonly almacen?: string | null;
  readonly cut_at?: string | null;
  readonly abierto_en?: string | null;
  readonly cerrado_en?: string | null;
}

export interface RenglonLeido {
  readonly foto: number;
  readonly contado: number | null;
  readonly count_1: number | null;
  readonly count_2: number | null;
  /** Costo unitario sin IVA (resolvedor KE.3). `null` = no se sabe. */
  readonly costo: number | null;
  readonly no_comparable: boolean;
  readonly fijado_a_mano: boolean;
  readonly item_id?: string;
  readonly unidad?: string | null;
  readonly sku?: string | null;
  readonly nombre?: string | null;
  readonly causa_code?: string | null;
  /** Rótulo de la causa (catálogo), o el código si el catálogo no existe. */
  readonly causa?: string | null;
  /** `[ICR.Z1.9]` El ajuste que dejó el cierre (`adjustment_qty`, agente D). `null` = sin cerrar o sin la columna. */
  readonly ajuste?: number | null;
}

export interface PersonaLeida {
  readonly capturas: number;
  readonly min_activos: number | null;
  readonly min_presente: number | null;
}

export interface UbicacionTerminada {
  readonly zona: string;
  readonly vuelta: number;
  readonly minutos: number;
  readonly liberada: boolean;
}

export type EstadoDeRack = 'cerrada' | 'tomada' | 'libre' | 'nunca_entregada';

export interface MapaLeido {
  /** Un estado por ubicación (rack) del mapa, mirando TODAS sus vueltas. */
  readonly estados: readonly EstadoDeRack[];
  /** Ubicaciones del mapa con su vuelta 1 cerrada. */
  readonly vuelta1_cerradas: number;
  /** `[ICR.Z1.3]` Niveles declarados vacíos al cerrar (todas las vueltas). Ausente = el modelo no tiene niveles. */
  readonly niveles_vacios?: number;
}

export interface LineaBaseFila {
  readonly suc: string;
  readonly fecha: string;
  readonly contados: number;
  readonly tipo: string;
  readonly exactitud_pct: number | null;
}

export interface EntradaIndicadores {
  readonly lectura: { readonly ok: true; readonly leido_en: string } | { readonly ok: false; readonly error: string };
  readonly folio: FolioLeido | null;
  readonly renglones: Pieza<readonly RenglonLeido[]>;
  readonly personas: Pieza<readonly PersonaLeida[]>;
  readonly ubicaciones_terminadas: Pieza<readonly UbicacionTerminada[]>;
  readonly rafagas: Pieza<{ readonly capturas_en_rafaga: number; readonly capturas_total: number }>;
  readonly resumen: Pieza<{ readonly capturas_vuelta_1: number; readonly capturas?: number; readonly personas?: number; readonly horas?: number | null }>;
  readonly mapa: Pieza<MapaLeido>;
  readonly liberaciones: Pieza<number>;
  readonly linea_base: Pieza<readonly LineaBaseFila[]>;
  /** Las piezas del reporte final que dependen de tablas nuevas: una tabla que no existe = pieza fallida con motivo. */
  readonly recuentos?: Pieza<{ readonly no_esta: number }>;
  readonly muestras?: Pieza<{ readonly revisadas: number; readonly fallas: number; readonly zonas: number }>;
  readonly firmas?: Pieza<{ readonly firmas: number; readonly ultima_en: string | null }>;
  /** `null` = el folio no está reconciliado. */
  readonly segregacion?: Pieza<{ readonly reconcilio_quien_conto: boolean } | null>;
  /** De dónde salen los rótulos de causa. */
  readonly causas_desde?: 'tabla' | 'codigo';
}

export interface OpcionesIndicadores {
  /** Horas en que se quiere terminar UNA vuelta (cuadrilla recomendada). */
  readonly horas_objetivo: number;
}

export const HORAS_OBJETIVO_POR_DEFECTO = 8;

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────

/** Redondeo decimal sin el error binario (83.75 → 83.8, como `round(numeric, 1)` de Postgres). */
export function redondear(x: number, decimales: number): number {
  const s = Math.sign(x);
  return s * Number(`${Math.round(Number(`${Math.abs(x)}e${decimales}`))}e-${decimales}`);
}

/** `percentile_cont` de Postgres: interpolación lineal entre los dos vecinos. `null` sin valores. */
export function percentil(valores: readonly number[], p: number): number | null {
  if (!valores.length) return null;
  const v = [...valores].sort((a, b) => a - b);
  const pos = p * (v.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}

const pct = (n: number, d: number): number => redondear((100 * n) / d, 1);
const plural = (n: number, uno: string, varios: string): string => `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;

const noMedido = <T>(motivo: string, universo: string, parcial: T | null = null): IndicadorICR<T> => ({
  medido: false,
  motivo,
  universo,
  parcial,
});
const medido = <T>(valor: T, universo: string): IndicadorICR<T> => ({ medido: true, valor, universo });
const noLeido = <T>(p: { ok: false; error: string }, universo: string): IndicadorICR<T> =>
  noMedido<T>(`no se pudo leer: ${p.error}`, universo);

/** La tolerancia del servicio: dentro si |contado − teórico| ≤ |teórico| × tol / 100. */
export function dentroDeTolerancia(contado: number, foto: number, toleranciaPct: number): boolean {
  return Math.abs(contado - foto) <= (Math.abs(foto) * toleranciaPct) / 100;
}

// ── Cada indicador ─────────────────────────────────────────────────────────────────────────

export function calcularExactitud(rs: readonly RenglonLeido[], toleranciaPct: number): IndicadorICR<ExactitudDelFolio> {
  const comparables = rs.filter((r) => r.contado != null && !r.no_comparable);
  const fuera = rs.filter((r) => r.contado != null && r.no_comparable).length;
  const sinContar = rs.filter((r) => r.contado == null).length;
  const universo =
    `${plural(comparables.length, 'renglón contado', 'renglones contados')} y comparables contra el teórico; ` +
    `fuera: ${plural(sinContar, 'sin contar', 'sin contar')} y ${plural(fuera, 'contado en caja o paquete sin equivalencia', 'contados en caja o paquete sin equivalencia')}. ` +
    `Tolerancia del folio: ${toleranciaPct} %.`;
  if (!comparables.length) return noMedido('todavía no hay renglones contados que se puedan comparar', universo);
  const dentro = comparables.filter((r) => dentroDeTolerancia(r.contado as number, r.foto, toleranciaPct)).length;
  const exactos = comparables.filter((r) => r.contado === r.foto).length;
  return medido(
    {
      pct: pct(dentro, comparables.length),
      dentro,
      contados: comparables.length,
      tolerancia_pct: toleranciaPct,
      exacta_pct: pct(exactos, comparables.length),
      exactos,
    },
    universo,
  );
}

/**
 * La línea base: el último inventario TOTAL de Kepler de esa sucursal que fue conteo (no carga
 * inicial). «Total» = contó al menos la mitad de productos que su inventario más grande: Kepler
 * también guarda actas de 3 o 9 productos (medido en la 02, nov-2025), y una de ésas no es línea base.
 */
export const FRACCION_MINIMA_DE_UN_TOTAL = 0.5;

export function calcularLineaBase(filas: readonly LineaBaseFila[], sucursal: string | null): IndicadorICR<LineaBaseExactitud> {
  const universo =
    'Último inventario físico TOTAL de esa sucursal en Kepler antes de abrir el folio (acta N-A-45; total = contó al menos la ' +
    'mitad de productos que su inventario más grande): productos contados que no generaron ajuste / productos contados. ' +
    'Sin tolerancia: se compara con la exactitud «sin diferencia» del folio.';
  if (!sucursal) return noMedido('el almacén del folio no tiene clave de sucursal de Kepler', universo);
  const mayor = filas.filter((f) => f.tipo === 'conteo').reduce((m, f) => Math.max(m, f.contados), 0);
  const conteos = filas
    .filter((f) => f.tipo === 'conteo' && f.exactitud_pct != null && f.contados > 0 && f.contados >= mayor * FRACCION_MINIMA_DE_UN_TOTAL)
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
  const u = conteos[0];
  if (!u) return noMedido(`Kepler no tiene un inventario físico de la sucursal ${sucursal} antes de este folio`, universo);
  return medido({ pct: Number(u.exactitud_pct), fecha: u.fecha, contados: u.contados, sucursal }, universo);
}

export function calcularCobertura(m: MapaLeido): IndicadorICR<CoberturaDeUbicaciones> {
  const total = m.estados.length;
  const cuenta = (e: EstadoDeRack): number => m.estados.filter((x) => x === e).length;
  const universo =
    `Ubicaciones (racks) del mapa vigente de la sucursal: ${plural(total, 'ubicación', 'ubicaciones')}. ` +
    'Cerrada = todas sus vueltas terminadas. Las ubicaciones sin rack (carretas, montones) no entran.';
  if (!total) return noMedido('la sucursal no tiene mapa de ubicaciones: no hay universo contra qué medir', universo);
  const cerradas = cuenta('cerrada');
  return medido(
    {
      pct: pct(cerradas, total),
      cerradas,
      total,
      tomadas: cuenta('tomada'),
      libres: cuenta('libre'),
      nunca_entregadas: cuenta('nunca_entregada'),
      ...(m.niveles_vacios === undefined ? {} : { niveles_declarados_vacios: m.niveles_vacios }),
    },
    universo + (m.niveles_vacios === undefined ? '' : ` Niveles declarados vacíos al cerrar (todas las vueltas): ${m.niveles_vacios}.`),
  );
}

const pasaACero = (r: RenglonLeido, total: boolean): boolean =>
  r.foto > 0 && (r.contado === 0 || (total && r.contado == null));

export function calcularPasanACero(rs: readonly RenglonLeido[], cuadreACero: boolean): IndicadorICR<PasanACero> {
  const total = cuadreACero;
  const lista = rs.filter((r) => pasaACero(r, total));
  const sinCosto = lista.filter((r) => r.costo == null).length;
  const valor = redondear(lista.reduce((s, r) => s + (r.costo == null ? 0 : r.foto * r.costo), 0), 2);
  const universo = total
    ? 'Renglones con teórico mayor a cero que siguen sin contar o se contaron en cero, si se cerrara ahora (cuadre a cero). Valor = teórico × costo, sin IVA.'
    : 'Folio sin cuadre a cero (sólo lo lleva el inventario total): sólo los renglones con teórico mayor a cero contados en cero (lo no contado no pasa a cero). Valor = teórico × costo, sin IVA.';
  if (!rs.length) return noMedido('el folio no tiene renglones', universo);
  const v: PasanACero = { renglones: lista.length, valor_sin_iva: valor, sin_costo: sinCosto };
  if (sinCosto > 0)
    return noMedido(
      `${plural(sinCosto, 'renglón no tiene', 'renglones no tienen')} costo: el valor de abajo es sólo de los que sí, y le falta lo de esos`,
      universo,
      v,
    );
  return medido(v, universo);
}

export function calcularDiferencia(
  rs: readonly RenglonLeido[],
  cuadreACero: boolean,
  /**
   * ⭐ (integración, 2-dic) `true` = total ya reconciliado: neta y bruta salen del AJUSTE del cierre
   * (`adjustment_qty`, la única fuente — decisión 16), y lo que no ajusta (capturar el documento,
   * error de conteo) va aparte. Antes sumaba contado − foto en todo y metía los +$320 de un traspaso
   * por capturar en el neto (lo encontró la simulación). Sin cerrar, la cifra se rotula «estimado».
   */
  reconciliado = false,
): IndicadorICR<DiferenciaSinIva> {
  const total = cuadreACero;
  const delCierre = total && reconciliado;
  let neta = 0;
  let bruta = 0;
  let aparte = 0;
  let renglonesAparte = 0;
  let inventario = 0;
  let inventarioIncompleto = 0;
  let conDiferencia = 0;
  let sinCosto = 0;
  let noComparables = 0;
  let fueraPorSinContar = 0;
  for (const r of rs) {
    if (r.foto > 0) {
      if (r.costo == null) inventarioIncompleto++;
      else inventario += r.foto * r.costo;
    }
    if (r.no_comparable) {
      noComparables++;
      continue;
    }
    if (r.contado == null && !total) {
      fueraPorSinContar++;
      continue;
    }
    const dif = (r.contado ?? 0) - r.foto;
    // Del cierre: el ajuste que va a Kepler. Un renglón cerrado sin `adjustment_qty` (columna ausente)
    // cae a la diferencia: es lo que el cierre habría ajustado sin causa que lo impida.
    const d = delCierre && r.ajuste != null ? r.ajuste : dif;
    if (dif === 0) continue;
    conDiferencia++;
    if (r.costo == null) {
      sinCosto++;
      continue;
    }
    if (delCierre && d === 0) {
      aparte += dif * r.costo;
      renglonesAparte++;
      continue;
    }
    neta += d * r.costo;
    bruta += Math.abs(d) * r.costo;
  }
  const universo =
    (total
      ? 'Todos los renglones del folio; lo no contado entra como cero (cuadre a cero, si se cerrara ahora). '
      : `Renglones contados (el folio no lleva cuadre a cero); fuera: ${plural(fueraPorSinContar, 'sin contar', 'sin contar')}. `) +
    (delCierre
      ? 'Del cierre: el ajuste que va a Kepler (adjustment_qty); lo que se resuelve capturando el documento o no ajusta va aparte. '
      : 'ESTIMADO: contado − foto, antes de cerrar (las causas todavía pueden sacar renglones del ajuste). ') +
    'A costo, sin IVA. Neta = sobrantes menos faltantes; bruta = cada diferencia en valor absoluto. ' +
    `% del inventario = bruta / (teórico × costo)${inventarioIncompleto ? `, que no se publica: ${plural(inventarioIncompleto, 'renglón con teórico no tiene', 'renglones con teórico no tienen')} costo` : ''}.`;
  if (!rs.length) return noMedido('el folio no tiene renglones', universo);
  const v: DiferenciaSinIva = {
    neta_sin_iva: redondear(neta, 2),
    bruta_sin_iva: redondear(bruta, 2),
    inventario_teorico_sin_iva: redondear(inventario, 2),
    bruta_pct_del_inventario: inventarioIncompleto === 0 && inventario > 0 ? redondear((100 * bruta) / inventario, 2) : null,
    renglones_con_diferencia: conDiferencia,
    renglones_sin_costo: sinCosto,
    base: delCierre ? 'ajuste_del_cierre' : 'estimado',
    ...(delCierre ? { aparte_sin_iva: redondear(aparte, 2), renglones_aparte: renglonesAparte } : {}),
  };
  const faltas: string[] = [];
  if (sinCosto) faltas.push(`${plural(sinCosto, 'renglón con diferencia no tiene', 'renglones con diferencia no tienen')} costo`);
  if (noComparables) faltas.push(`${plural(noComparables, 'renglón se contó', 'renglones se contaron')} en caja o paquete sin equivalencia`);
  if (faltas.length) return noMedido(`${faltas.join(' y ')}: las cifras de abajo son sólo lo que sí se pudo valuar`, universo, v);
  return medido(v, universo);
}

export function calcularCambioEntreVueltas(rs: readonly RenglonLeido[]): IndicadorICR<CambioEntreVueltas> {
  const dos = rs.filter((r) => !r.no_comparable && r.count_1 != null && r.count_2 != null);
  const universo =
    'Renglones con cantidad en la vuelta 1 y en la vuelta 2 (y comparables); cambió = las dos cantidades son distintas. ' +
    'Decide si el segundo conteo debe ser total o dirigido.';
  if (!dos.length) return noMedido('todavía no hay renglones con segunda vuelta', universo);
  const cambiaron = dos.filter((r) => r.count_1 !== r.count_2).length;
  return medido({ pct: pct(cambiaron, dos.length), cambiaron, con_dos_vueltas: dos.length }, universo);
}

export function calcularRitmo(
  ps: readonly PersonaLeida[],
  rafagas: { capturas_en_rafaga: number; capturas_total: number } | null,
): IndicadorICR<RitmoDeLaCuadrilla> {
  const elegibles = ps.filter((p) => p.capturas >= MIN_CAPTURAS_PARA_RITMO);
  const ritmos = elegibles
    .filter((p) => p.min_activos != null && p.min_activos > 0)
    .map((p) => (60 * p.capturas) / (p.min_activos as number));
  const activos = elegibles.reduce((s, p) => s + (p.min_activos ?? 0), 0);
  const presente = elegibles.reduce((s, p) => s + (p.min_presente ?? 0), 0);
  const enRafaga = rafagas?.capturas_en_rafaga ?? 0;
  const capturas = rafagas?.capturas_total ?? ps.reduce((s, p) => s + p.capturas, 0);
  const universo =
    `Personas con ${MIN_CAPTURAS_PARA_RITMO} o más capturas (${elegibles.length} de ${ps.length}); capturas por hora ACTIVA ` +
    `(un hueco de más de ${HUECO_MAXIMO_MIN} min no cuenta). La hora es la de SUBIDA al servidor: ` +
    (rafagas
      ? `${plural(enRafaga, 'captura subió', 'capturas subieron')} en ráfaga (${MIN_CAPTURAS_POR_RAFAGA}+ en el mismo segundo, cola sin red) de ${capturas.toLocaleString('es-MX')}; si son muchas, el ritmo real es mayor.`
      : 'las ráfagas sin red NO se pudieron medir.');
  const p25 = percentil(ritmos, 0.25);
  const p50 = percentil(ritmos, 0.5);
  const p75 = percentil(ritmos, 0.75);
  if (p25 == null || p50 == null || p75 == null)
    return noMedido(`ninguna persona lleva ${MIN_CAPTURAS_PARA_RITMO} capturas con tiempo activo`, universo);
  return medido(
    {
      mediana: redondear(p50, 1),
      p25: redondear(p25, 1),
      p75: redondear(p75, 1),
      personas: elegibles.length,
      utilizacion_pct: presente > 0 ? redondear((100 * activos) / presente, 1) : null,
      capturas,
      capturas_en_rafaga: enRafaga,
    },
    universo,
  );
}

export function calcularTiempoPorUbicacion(us: readonly UbicacionTerminada[]): IndicadorICR<TiempoPorUbicacion> {
  const universo = 'Ubicaciones terminadas (tomadas y cerradas), todas las vueltas: minutos de tomarla a terminarla.';
  const m = us.map((u) => u.minutos);
  const p50 = percentil(m, 0.5);
  const p90 = percentil(m, 0.9);
  if (p50 == null || p90 == null) return noMedido('todavía no hay ubicaciones terminadas', universo);
  return medido({ mediana_min: redondear(p50, 1), p90_min: redondear(p90, 1), ubicaciones: us.length }, universo);
}

export function calcularIntervenciones(
  liberaciones: Pieza<number>,
  renglones: Pieza<readonly RenglonLeido[]>,
): IndicadorICR<IntervencionesDelSupervisor> {
  const universo =
    'Ubicaciones que el supervisor liberó (se la quitó a quien la tenía) y renglones cuya cantidad final fijó una persona con motivo.';
  if (!liberaciones.ok) return noLeido(liberaciones, universo);
  if (!renglones.ok) return noLeido(renglones, universo);
  return medido(
    { liberaciones: liberaciones.datos, cantidades_fijadas_a_mano: renglones.datos.filter((r) => r.fijado_a_mano).length },
    universo,
  );
}

export function calcularCuadrilla(
  ritmo: IndicadorICR<RitmoDeLaCuadrilla>,
  tiempo: IndicadorICR<TiempoPorUbicacion>,
  capturasVuelta1: number | null,
  mapa: MapaLeido | null,
  horas: number,
): IndicadorICR<CuadrillaRecomendada> {
  const universo =
    `Personas para terminar UNA vuelta en ${horas} h: capturas de la vuelta 1 de este folio / ritmo mediano / utilización. ` +
    'Segundo testigo: ubicaciones del mapa × minutos medianos por ubicación, una persona por ubicación. Si discrepan mucho, ninguno se cree solo.';
  if (!ritmo.medido) return noMedido(`sin ritmo medido: ${ritmo.motivo}`, universo);
  const util = ritmo.valor.utilizacion_pct;
  if (util == null || util <= 0) return noMedido('sin utilización medida (nadie tiene tiempo presente)', universo);
  if (capturasVuelta1 == null || capturasVuelta1 <= 0) return noMedido('la vuelta 1 no tiene capturas', universo);
  const horasPersona = capturasVuelta1 / ritmo.valor.mediana / (util / 100);
  const porUbicaciones =
    tiempo.medido && mapa && mapa.estados.length > 0
      ? Math.ceil((mapa.estados.length * tiempo.valor.mediana_min) / 60 / horas)
      : null;
  const v: CuadrillaRecomendada = {
    horas,
    personas: Math.ceil(horasPersona / horas),
    horas_persona: redondear(horasPersona, 1),
    personas_por_ubicaciones: porUbicaciones,
  };
  if (!mapa) return noMedido('no se pudo leer el mapa: no se sabe si la vuelta 1 terminó', universo, v);
  if (mapa.estados.length === 0) return noMedido('la sucursal no tiene mapa: no se sabe si la vuelta 1 terminó', universo, v);
  if (mapa.vuelta1_cerradas < mapa.estados.length)
    return noMedido(
      `la vuelta 1 no ha terminado (${mapa.vuelta1_cerradas} de ${mapa.estados.length} ubicaciones): con lo capturado hasta ahora, la cuadrilla de abajo es un MÍNIMO`,
      universo,
      v,
    );
  return medido(v, universo);
}

// ── El reporte final ───────────────────────────────────────────────────────────────────────

/** Diferencia de un renglón valuable; `null` = no entra (no comparable, o sin contar en un cíclico). */
function diferenciaDe(r: RenglonLeido, total: boolean): number | null {
  if (r.no_comparable) return null;
  if (r.contado == null && !total) return null;
  return (r.contado ?? 0) - r.foto;
}

export function calcularNegativos(rs: readonly RenglonLeido[], cuadreACero: boolean): IndicadorICR<{ renglones: number }> {
  const total = cuadreACero;
  const universo = total
    ? 'Renglones con existencia NEGATIVA en el libro al corte: con cuadre a cero quedan en lo contado (cero si nadie los encontró).'
    : 'Folio sin cuadre a cero: renglones con existencia negativa en el libro que sí se contaron.';
  if (!rs.length) return noMedido('el folio no tiene renglones', universo);
  return medido({ renglones: rs.filter((r) => r.foto < 0 && (total || r.contado != null)).length }, universo);
}

export function calcularCascada(rs: readonly RenglonLeido[], cuadreACero: boolean): IndicadorICR<CascadaDelLibroAlConteo> {
  const total = cuadreACero;
  const universo =
    'Del libro (teórico al corte × costo) a lo contado, por CAUSA de cada diferencia. A costo, sin IVA. ' +
    'Sólo renglones con costo y comparables; una diferencia sin causa asignada sale «sin causa», no se reparte.';
  if (!rs.length) return noMedido('el folio no tiene renglones', universo);
  let libro = 0;
  let sinCosto = 0;
  let noComparables = 0;
  const pasos = new Map<string, { tipo: 'faltante' | 'sobrante'; causa_code: string | null; causa: string | null; renglones: number; valor: number }>();
  for (const r of rs) {
    if (r.no_comparable) {
      noComparables++;
      continue;
    }
    if (r.costo == null) {
      if (r.foto !== 0 || (r.contado ?? 0) !== 0) sinCosto++;
      continue;
    }
    libro += r.foto * r.costo;
    const d = diferenciaDe(r, total);
    if (d == null || d === 0) continue;
    const t: 'faltante' | 'sobrante' = d < 0 ? 'faltante' : 'sobrante';
    const k = `${t}|${r.causa_code ?? ''}`;
    const p = pasos.get(k) ?? { tipo: t, causa_code: r.causa_code ?? null, causa: r.causa ?? null, renglones: 0, valor: 0 };
    p.renglones++;
    p.valor += d * r.costo;
    pasos.set(k, p);
  }
  const lista: PasoDeLaCascada[] = [...pasos.values()]
    .map((p) => ({ tipo: p.tipo, causa_code: p.causa_code, causa: p.causa, renglones: p.renglones, valor_sin_iva: redondear(p.valor, 2) }))
    // Faltantes primero (del más grande al más chico), luego sobrantes.
    .sort((a, b) => (a.tipo === b.tipo ? Math.abs(b.valor_sin_iva) - Math.abs(a.valor_sin_iva) : a.tipo === 'faltante' ? -1 : 1));
  const neto = lista.reduce((s, p) => s + p.valor_sin_iva, 0);
  const v: CascadaDelLibroAlConteo = {
    libro_sin_iva: redondear(libro, 2),
    contado_sin_iva: redondear(libro + neto, 2),
    pasos: lista,
  };
  const faltas: string[] = [];
  if (sinCosto) faltas.push(`${plural(sinCosto, 'renglón no tiene', 'renglones no tienen')} costo (su cantidad sí se ajusta, pero no entra a los pesos)`);
  if (noComparables) faltas.push(`${plural(noComparables, 'renglón se contó', 'renglones se contaron')} en caja o paquete sin equivalencia`);
  if (faltas.length) return noMedido(faltas.join(' y '), universo, v);
  return medido(v, universo);
}

export function calcularMayoresDiferencias(rs: readonly RenglonLeido[], cuadreACero: boolean, n = 5): IndicadorICR<readonly DiferenciaGrande[]> {
  const total = cuadreACero;
  const universo = `Las ${n} diferencias de mayor valor absoluto a costo, sin IVA, con su causa. Un renglón sin costo no puede competir aquí: se declara en «No medido».`;
  if (!rs.length) return noMedido('el folio no tiene renglones', universo);
  const lista: DiferenciaGrande[] = [];
  for (const r of rs) {
    const d = diferenciaDe(r, total);
    if (d == null || d === 0 || r.costo == null) continue;
    lista.push({ sku: r.sku ?? null, nombre: r.nombre ?? null, causa: r.causa ?? null, diferencia: d, valor_sin_iva: redondear(d * r.costo, 2) });
  }
  lista.sort((a, b) => Math.abs(b.valor_sin_iva) - Math.abs(a.valor_sin_iva));
  return medido(lista.slice(0, n), universo);
}

export function calcularConCausa(rs: readonly RenglonLeido[], cuadreACero: boolean): IndicadorICR<{ pct: number; con_causa: number; con_diferencia: number }> {
  const total = cuadreACero;
  const universo = 'Renglones con diferencia (comparables) que tienen causa asignada / renglones con diferencia.';
  const con = rs.filter((r) => {
    const d = diferenciaDe(r, total);
    return d != null && d !== 0;
  });
  if (!con.length) return noMedido('no hay renglones con diferencia todavía', universo);
  const conCausa = con.filter((r) => !!r.causa_code).length;
  return medido({ pct: pct(conCausa, con.length), con_causa: conCausa, con_diferencia: con.length }, universo);
}

// ── «Qué se hace» con cada diferencia (decisión del PM, 2026-12-02) ────────────────────────────
//
// ⛔ UNA fuente: la ACCIÓN de cada causa vive en el catálogo `CAUSAS_DE_DIFERENCIA`
// (`cuadre-a-cero.ts`, `[ICR.Z1.8]`), la misma que decide el ajuste al reconciliar. Aquí sólo se
// redacta para la persona; nunca se decide otra cosa que lo que el cierre va a hacer.

const ACCION_POR_CAUSA = new Map<string, string>(CAUSAS_DE_DIFERENCIA.map((c) => [c.code, c.accion] as const));

const fmtCant = (n: number, u: string | null | undefined): string =>
  `${Math.abs(n).toLocaleString('es-MX', { maximumFractionDigits: 3 })}${u ? ` ${u}` : ''}`;

/**
 * Lo que se hace con UNA diferencia. La causa del renglón manda (su acción en el catálogo). Sin
 * causa, se aplica la que el sistema pondría: negativo de Kepler → `negativo_kepler`; dentro de la
 * tolerancia del folio → `dentro_tolerancia`; si no, «sin causa: investigar antes de cerrar».
 */
export function queSeHace(
  r: Pick<RenglonLeido, 'foto' | 'contado' | 'causa_code' | 'unidad'>,
  diferencia: number,
  toleranciaPct: number,
): QueSeHace {
  const doc: 'N-A-30' | 'N-D-30' = diferencia > 0 ? 'N-A-30' : 'N-D-30';
  const mov = `${diferencia > 0 ? 'Entrada N-A-30' : 'Salida N-D-30'} por ${fmtCant(diferencia, r.unidad)}`;
  let c = r.causa_code ?? null;
  if (!c && r.foto < 0) c = CAUSA_NEGATIVO_KEPLER;
  if (!c && toleranciaPct > 0 && r.contado != null && dentroDeTolerancia(r.contado, r.foto, toleranciaPct)) c = 'dentro_tolerancia';
  if (!c) return { codigo: 'sin_causa', texto: 'Sin causa asignada: hay que investigarla antes de cerrar.', documento: doc, investigar: true };
  const accion = ACCION_POR_CAUSA.get(c);
  if (!accion)
    return { codigo: 'asignar_causa', texto: `La causa «${c}» no está en el catálogo: hay que asignar una del catálogo.`, documento: doc, investigar: true };
  if (c === 'otro')
    return { codigo: 'asignar_causa', texto: '«Otro» no vale en un inventario total: hay que asignar una causa del catálogo.', documento: doc, investigar: true };
  switch (accion) {
    case ACCION_CAUSA_CAPTURAR_DOCUMENTO:
      return {
        codigo: 'capturar_documento',
        texto: 'No se ajusta: se captura el documento en Kepler con fecha anterior al corte. Ajustar además lo contaría dos veces.',
        documento: null,
        investigar: false,
      };
    case 'no_ajusta_recuento':
      return { codigo: 'sin_ajuste_recuento', texto: 'No se ajusta por esta causa: el recuento resolvió el error de conteo.', documento: null, investigar: false };
    case 'ajusta_e_investiga':
      return { codigo: 'salida_e_investigacion', texto: `${mov}. Investigación abierta.`, documento: doc, investigar: true };
    case 'ajusta_y_corrige_factor':
      return { codigo: 'ajuste_y_factor', texto: `${mov}. Catálogo: se corrige el factor de la presentación para que no vuelva a pasar.`, documento: doc, investigar: false };
    case 'ajusta':
      if (c === CAUSA_NEGATIVO_KEPLER)
        return { codigo: 'entrada_negativo', texto: `${mov} para llevar el negativo de Kepler a lo contado.`, documento: doc, investigar: false };
      if (c === 'dentro_tolerancia')
        return { codigo: 'ajuste_sin_investigacion', texto: `${mov}. Dentro de la tolerancia: no requiere investigación.`, documento: doc, investigar: false };
      if (c === 'caducado' || c === 'dañado')
        return { codigo: 'ajuste_merma_conocida', texto: `${mov}. Va al reporte de merma conocida.`, documento: doc, investigar: false };
      return { codigo: 'ajuste', texto: `${mov}.`, documento: doc, investigar: false };
    default:
      // Una acción nueva del catálogo que esta redacción no conoce: se dice, no se adivina.
      return { codigo: 'asignar_causa', texto: `La acción «${accion}» de la causa «${c}» no tiene redacción aquí: revisar el catálogo.`, documento: doc, investigar: true };
  }
}

export function calcularDiferenciasPorProducto(
  rs: readonly RenglonLeido[],
  cuadreACero: boolean,
  toleranciaPct: number,
  catalogo: 'tabla' | 'codigo',
): IndicadorICR<DiferenciasPorProducto> {
  const universo =
    'Cada renglón con diferencia contra el libro al corte (comparable), de mayor a menor valor a costo sin IVA; los sin costo al final. ' +
    (cuadreACero ? 'Lo no contado entra como cero.' : 'Lo no contado queda fuera.') +
    (catalogo === 'codigo' ? ' Los rótulos de causa salen del espejo en código del catálogo: la tabla de causas todavía no existe en esta base.' : '');
  if (!rs.length) return noMedido('el folio no tiene renglones', universo);
  const lista: DiferenciaDeProducto[] = [];
  let noComparables = 0;
  for (const r of rs) {
    if (r.no_comparable) {
      noComparables++;
      continue;
    }
    const d = diferenciaDe(r, cuadreACero);
    if (d == null || d === 0) continue;
    lista.push({
      item_id: r.item_id ?? '',
      sku: r.sku ?? null,
      nombre: r.nombre ?? null,
      unidad: r.unidad ?? null,
      causa_code: r.causa_code ?? null,
      causa: r.causa ?? null,
      libro: r.foto,
      contado: r.contado,
      diferencia: d,
      costo_unitario_sin_iva: r.costo,
      valor_sin_iva: r.costo == null ? null : redondear(d * r.costo, 2),
      que_se_hace: queSeHace(r, d, toleranciaPct),
    });
  }
  lista.sort((a, b) =>
    a.valor_sin_iva == null ? (b.valor_sin_iva == null ? 0 : 1) : b.valor_sin_iva == null ? -1 : Math.abs(b.valor_sin_iva) - Math.abs(a.valor_sin_iva),
  );
  const v: DiferenciasPorProducto = { catalogo_de_causas: catalogo, renglones: lista };
  if (noComparables)
    return noMedido(
      `${plural(noComparables, 'renglón se contó', 'renglones se contaron')} en caja o paquete sin equivalencia: su diferencia no se puede calcular y no está en la lista`,
      universo,
      v,
    );
  return medido(v, universo);
}

function desdePieza<T, U>(p: Pieza<T> | undefined, universo: string, f: (d: T) => IndicadorICR<U>): IndicadorICR<U> {
  if (!p) return noMedido('no se leyó', universo);
  if (!p.ok) return noMedido(p.error, universo);
  return f(p.datos);
}

export function calcularReporte(e: EntradaIndicadores, f: FolioLeido): ReporteDelInventario {
  const cuadre = esCuadreACero({ type: f.tipo, ritmo: f.ritmo ?? null });
  const R = e.renglones;
  const rs = R.ok ? R.datos : null;
  const conRs = <T>(universo: string, fn: (rs: readonly RenglonLeido[]) => IndicadorICR<T>): IndicadorICR<T> =>
    rs ? fn(rs) : noLeido<T>(R as { ok: false; error: string }, universo);
  const corteOrigen: EncabezadoDelReporte['corte_origen'] = f.cut_at ? 'corte' : f.abierto_en ? 'apertura' : 'sin_dato';
  return {
    encabezado: {
      almacen: f.almacen ?? null,
      sucursal: f.sucursal,
      corte_en: f.cut_at ?? f.abierto_en ?? null,
      corte_origen: corteOrigen,
      cerrado_en: f.cerrado_en ?? null,
    },
    diferencias_por_producto: conRs('Faltantes y sobrantes por producto.', (x) =>
      calcularDiferenciasPorProducto(x, cuadre, f.tolerancia_pct, e.causas_desde ?? 'codigo'),
    ),
    negativos_a_lo_contado: conRs('Negativos del libro.', (x) => calcularNegativos(x, cuadre)),
    cascada: conRs('Del libro al conteo, por causa.', (x) => calcularCascada(x, cuadre)),
    mayores_diferencias: conRs('Diferencias más grandes.', (x) => calcularMayoresDiferencias(x, cuadre)),
    conteo: e.resumen.ok
      ? e.resumen.datos.personas == null
        ? noMedido('no se leyó el resumen del evento', 'Personas y horas del conteo.')
        : medido(
            { personas: e.resumen.datos.personas, horas: e.resumen.datos.horas ?? null, capturas: e.resumen.datos.capturas ?? 0 },
            'Personas que capturaron en el folio y horas de la primera a la última captura (hora de SUBIDA al servidor).',
          )
      : noLeido(e.resumen, 'Personas y horas del conteo.'),
    pasados_a_cero_tras_recuento: desdePieza(
      e.recuentos,
      'Renglones de «pasan a cero» que OTRA persona recontó y no encontró (recuento dirigido).',
      (d) => medido({ renglones: d.no_esta }, 'Renglones de «pasan a cero» que OTRA persona recontó y no encontró (recuento dirigido).'),
    ),
    controles: {
      con_causa: conRs('Diferencias con causa.', (x) => calcularConCausa(x, cuadre)),
      muestras: desdePieza(e.muestras, 'Muestra en dos sentidos por zona.', (d) =>
        d.revisadas > 0
          ? medido(d, 'Muestra en dos sentidos por zona: revisiones registradas y cuántas fallaron.')
          : noMedido('no hay muestras registradas en este folio', 'Muestra en dos sentidos por zona.'),
      ),
      actas_firmadas: desdePieza(e.firmas, 'Actas de cobertura firmadas (la compuerta).', (d) =>
        d.firmas > 0
          ? medido(d, 'Actas de cobertura firmadas (la compuerta).')
          : noMedido('nadie ha firmado el acta de cobertura de este folio', 'Actas de cobertura firmadas (la compuerta).'),
      ),
      segregacion: desdePieza(e.segregacion, 'Quien reconcilió no contó ni capturó en el folio.', (d) =>
        d == null
          ? noMedido('el folio no está reconciliado', 'Quien reconcilió no contó ni capturó en el folio.')
          : medido(d, 'Quien reconcilió no contó ni capturó en el folio.'),
      ),
    },
  };
}

// ── Todo junto ─────────────────────────────────────────────────────────────────────────────

export function calcularIndicadores(e: EntradaIndicadores, o: OpcionesIndicadores): IndicadoresDelInventario {
  const f = e.folio;
  const lectura = e.lectura;
  const sinFolio = (u: string) => noMedido<never>(lectura.ok ? 'el folio no existe' : `no se pudo leer: ${lectura.error}`, u);
  if (!f) {
    return {
      lectura,
      reporte: null,
      folio: null,
      exactitud: sinFolio(''),
      linea_base: sinFolio(''),
      cobertura: sinFolio(''),
      pasan_a_cero: sinFolio(''),
      diferencia: sinFolio(''),
      cambio_entre_vueltas: sinFolio(''),
      ritmo: sinFolio(''),
      tiempo_por_ubicacion: sinFolio(''),
      intervenciones: sinFolio(''),
      cuadrilla: sinFolio(''),
    };
  }
  const R = e.renglones;
  const ritmo = e.personas.ok
    ? calcularRitmo(e.personas.datos, e.rafagas.ok ? e.rafagas.datos : null)
    : noLeido<RitmoDeLaCuadrilla>(e.personas, 'Ritmo de captura por persona.');
  const tiempo = e.ubicaciones_terminadas.ok
    ? calcularTiempoPorUbicacion(e.ubicaciones_terminadas.datos)
    : noLeido<TiempoPorUbicacion>(e.ubicaciones_terminadas, 'Minutos por ubicación terminada.');
  return {
    lectura,
    reporte: calcularReporte(e, f),
    folio: {
      id: f.id,
      folio: f.folio,
      tipo: f.tipo,
      status: f.status,
      sucursal: f.sucursal,
      tolerancia_pct: f.tolerancia_pct,
      vuelta_actual: f.vuelta_actual,
    },
    exactitud: R.ok ? calcularExactitud(R.datos, f.tolerancia_pct) : noLeido(R, 'Exactitud por renglón.'),
    linea_base: e.linea_base.ok
      ? calcularLineaBase(e.linea_base.datos, f.sucursal)
      : noLeido(e.linea_base, 'Último inventario físico de esa sucursal en Kepler.'),
    cobertura: e.mapa.ok ? calcularCobertura(e.mapa.datos) : noLeido(e.mapa, 'Ubicaciones del mapa.'),
    pasan_a_cero: R.ok ? calcularPasanACero(R.datos, esCuadreACero({ type: f.tipo, ritmo: f.ritmo ?? null })) : noLeido(R, 'Renglones que pasan a cero.'),
    diferencia: R.ok
      ? calcularDiferencia(R.datos, esCuadreACero({ type: f.tipo, ritmo: f.ritmo ?? null }), f.status === 'reconciled')
      : noLeido(R, 'Diferencia a costo, sin IVA.'),
    cambio_entre_vueltas: R.ok ? calcularCambioEntreVueltas(R.datos) : noLeido(R, 'Renglones con dos vueltas.'),
    ritmo,
    tiempo_por_ubicacion: tiempo,
    intervenciones: calcularIntervenciones(e.liberaciones, R),
    cuadrilla: calcularCuadrilla(
      ritmo,
      tiempo,
      e.resumen.ok ? e.resumen.datos.capturas_vuelta_1 : null,
      e.mapa.ok ? e.mapa.datos : null,
      o.horas_objetivo,
    ),
  };
}
