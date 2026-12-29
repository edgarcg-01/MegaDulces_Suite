/**
 * `[ICR.13+13.O2]` El modelo del Inventario 13+13: la especificación hecha programa.
 *
 * Un folio en memoria que recibe las MISMAS acciones que la gente hace en el piso (pedir anaquel, anotar,
 * declarar un nivel vacío, cerrar, recontar, buscar, barrer, firmar), rechaza las que la especificación
 * prohíbe y deja cada acción aceptada en una bitácora de eventos. Sobre esa bitácora corren las 8 reglas de
 * `invariantes.ts`.
 *
 * Para qué sirve:
 *  - **O4 (simulador):** cada escenario se corre contra este modelo y contra los servicios reales; las
 *    diferencias son defectos de uno de los dos.
 *  - **O6 (piezas del 13+13):** cada pieza nueva se prueba contra lo que este modelo dice que debe pasar.
 *  - **O8 (plan B):** los scripts arman la bitácora con las capturas reales y corren las mismas reglas.
 *
 * ⛔ No es la máquina de estados de producción (deuda con nombre, §7 de la especificación).
 * ⛔ Sin reloj ni azar propios: el tiempo llega en cada acción (`en`, minutos desde que abrió el folio) y el
 *    azar sale de la semilla registrada. Dos corridas con las mismas acciones dan lo mismo.
 */
import { intervaloWilson, sortearConSemilla } from '@megadulces/platform-core';
import {
  PARAMETROS_13_13,
  type Cajon,
  type Parametros13,
  clasificar,
  esError,
  tresTestigos,
  veredictoMuestra,
  altoTemprano,
} from './reglas';

// ── Tipos ──────────────────────────────────────────────────────────────────────────────────────

export type Persona = string;
export type Sku = string;
/** Un nivel declarado vacío entra a la muestra como renglón con este sku. */
export const VACIO = '∅';

export interface ConfiguracionFolio {
  folio: string;
  semilla: string;
  anaqueles: readonly { id: string; niveles: readonly string[] }[];
  /** Existencia de Kepler al corte, en piezas. Lo que no está aquí vale 0. */
  kepler: Readonly<Record<Sku, number>>;
  /**
   * ⭐ `[ICR.13+13.E13]` Las dos listas pueden compartir gente (Edgar, 2026-12-08: «será la misma gente, que se pueda
   * recontar pero no en el que contaron ellos»). Quien está en las dos cuenta como cualquier contador (su muestra se
   * sortea) y recuenta lo que NO contó: la regla 5 la vigila cada tarea, no el papel.
   */
  contadores: readonly Persona[];
  recontadores: readonly Persona[];
  supervisores: readonly Persona[];
  firmante: Persona;
  parametros?: Parametros13;
  /**
   * `[ICR.PB.4]` Anaqueles preconteados (cerrados antes del corte) cuyo sello nadie ha revisado. Mientras haya uno,
   * la condición 1 del acta no se cumple: lo preconteado sólo vale con el sello confirmado.
   */
  sellosPendientes?: readonly string[];
  /** `[ICR.PB.4]` Quienes contaron en el preconteo: sus veredictos no cuentan para el alto temprano del día. */
  precontadores?: readonly Persona[];
  /** `[ICR.13+13.E14]` El capitán del folio: también puede autorizar la excepción a la regla 5. */
  capitan?: Persona | null;
}

/**
 * `[ICR.RD1]` `diferencia`: el reconteo ciego de UNA ubicación (renglón) de un producto que no cuadró contra Kepler, en el
 * flujo de conteo y reconteo de diferencias. Las demás son del flujo 0 (el 13+13 de La Piedad).
 */
export type TipoTarea = 'dirigido' | 'tercer_conteo' | 'busqueda' | 'muestra' | 'recuento_completo' | 'escalamiento' | 'anaquel' | 'barrido' | 'diferencia';

export interface Tarea {
  id: string;
  tipo: TipoTarea;
  sku?: Sku;
  /** Renglón `anaquel|nivel|sku` (muestra, escalamiento, anaquel, diferencia). */
  renglon?: string;
  anaquel?: string;
  /**
   * Quiénes NO pueden hacerla: los que contaron eso (regla 5), al nacer la tarea. ⛔ `[ICR.13+13.E13]` No es la
   * compuerta entera: quien anota el producto DESPUÉS de que nació su tarea tampoco la hace (`contoLoDeLaTarea`).
   */
  excluidos: Persona[];
  estado: 'pendiente' | 'tomada' | 'hecha' | 'cancelada';
  dueno: Persona | null;
  /** Ronda de la muestra (1 o 2). */
  ronda?: 1 | 2;
  /** De quién es la muestra (para muestra/escalamiento/recuento_completo). */
  de?: Persona;
  /**
   * ⭐ `[ICR.13+13.E14]` A quiénes se les levantó la regla 5 para ESTA tarea (`autorizarExcepcion`): la contaron y no
   * quedaba nadie más que pudiera hacerla. Sólo existe si hay alguno. La regla 6 (vio el teórico) no se levanta nunca.
   */
  autorizados?: Persona[];
}

/** ⭐ `[ICR.13+13.E14]` Una excepción a la regla 5: quién la autorizó, a quién, para qué tarea, cuándo y por qué. */
export interface ExcepcionRegla5 {
  tarea: string;
  tipo: TipoTarea;
  /** La llave de contenido de la tarea (`llaveDeTarea`): dice QUÉ se recuenta sin depender del id. */
  llave: string;
  persona: Persona;
  por: Persona;
  motivo: string;
  en: number;
}

/** La bitácora: lo que pasó, en orden. Es lo que las reglas leen; nada más. */
export type Evento =
  /** `[ICR.RD1]` `flujo_diferencias` sólo aparece en el flujo de conteo y reconteo de diferencias: la regla 7 lo lee de aquí. */
  | { e: 'abrir'; folio: string; semilla: string; kepler: Record<Sku, number>; anaqueles: { id: string; niveles: string[] }[]; flujo_diferencias?: 1 }
  | { e: 'asignar_anaquel'; anaquel: string; a: Persona; en: number }
  | { e: 'ceder_nivel'; anaquel: string; nivel: string; de: Persona; a: Persona; en: number }
  | { e: 'enviar'; envio: string; por: Persona; anaquel: string; nivel: string; sku: Sku; cantidad: number }
  | { e: 'aceptar'; envio: string }
  | { e: 'rechazar'; envio: string; motivo: string }
  | { e: 'terminar_nivel'; anaquel: string; nivel: string; por: Persona }
  | { e: 'declarar_vacio'; anaquel: string; nivel: string; por: Persona; confirmado: true }
  | { e: 'cerrar_anaquel'; anaquel: string; por: Persona; por_subir: number; en: number }
  | { e: 'terminar_trabajo'; persona: Persona; en: number }
  | { e: 'ver_teorico'; por: Persona; sku: Sku }
  | { e: 'tarea'; tarea: Omit<Tarea, 'estado' | 'dueno'> }
  | { e: 'tomar'; tarea: string; por: Persona }
  | { e: 'cancelar_tarea'; tarea: string; motivo: string }
  | { e: 'recuento'; tarea: string; por: Persona; cantidad: number }
  /** `[ICR.RD13]` Un reconteo de diferencias en una unidad cuya equivalencia no se conoce: no tiene número, el producto pasa a Prevención. */
  | { e: 'recuento_sin_equivalencia'; tarea: string; por: Persona; unidad: string; en: number }
  | { e: 'busqueda'; tarea: string; por: Persona; encontrado: number }
  | { e: 'barrido'; tarea: string; por: Persona; vistos: { nivel: string; sku: Sku; cantidad: number }[] }
  | { e: 'veredicto'; persona: Persona; veredicto: 'aprobado' | 'escalado' | 'recuento_completo' }
  /** `[ICR.13+13.RC]` El supervisor ordenó recontar todo lo de una persona que contó poco. */
  | { e: 'ordenar_recuento_completo'; persona: Persona; por: Persona; en: number }
  | { e: 'alto_temprano'; hasta: number }
  /** ⭐ `[ICR.13+13.E14]` El supervisor (o el capitán) `por` levantó la regla 5 de una tarea para `persona`, que la contó. */
  | { e: 'excepcion_regla5'; tarea: string; persona: Persona; por: Persona; motivo: string; en: number }
  /** `[ICR.RD1]` (D33) La hora de corte: lo que no se alcanzó a recontar pasa a Prevención, con nombre. */
  | { e: 'cortar_reconteo'; por: Persona; en: number }
  | { e: 'firmar'; por: Persona; cumple: boolean; forzada_motivo: string | null; exactitud_inferior: number | null };

export class Rechazo extends Error {
  constructor(
    readonly codigo: string,
    mensaje: string,
  ) {
    super(`${codigo}: ${mensaje}`);
  }
}

interface Renglon {
  llave: string;
  anaquel: string;
  nivel: string;
  sku: Sku;
  capturado: number;
  contadores: Set<Persona>;
  /** Lo que dio un recuento de renglón (muestra, escalamiento, anaquel); reemplaza a lo capturado. */
  revisado: number | null;
  /** Lo agregó el barrido: nadie lo había anotado. */
  del_barrido: boolean;
  /** Orden de creación: los índices se recorren en el mismo orden que el mapa completo. */
  seq: number;
}

export interface CondicionActa {
  numero: 1 | 2 | 3 | 4 | 5;
  nombre: string;
  medida: boolean;
  cumple: boolean;
  detalle: string;
  /** `[ICR.RD14]` Es un reporte: se dice en el acta y nunca frena la firma. */
  informativa?: true;
}

export interface EstadoActa {
  cumple: boolean;
  condiciones: CondicionActa[];
  exactitud: { medida: boolean; inferior: number | null; verificados: number; sin_verificar: number; universo: number; muestra: { aciertos: number; revisados: number } };
  /** ⭐ `[ICR.13+13.E14]` Las excepciones a la regla 5 que se autorizaron: el acta las dice, nunca las esconde. */
  excepciones_regla5: ExcepcionRegla5[];
}

/**
 * `[ICR.RD1]` (D31) Por qué un producto pasa a Prevención:
 *  · `reconteo_no_cuadra` — el reconteo no dio lo del conteo ni lo de Kepler;
 *  · `no_se_encontro` — Kepler tiene y nadie encontró nada, con todo cerrado;
 *  · `sobrante` — Kepler no tiene (≤ 0) y se encontró algo;
 *  · `corte` — no se alcanzó a recontar antes de la hora de corte (D33);
 *  · `sin_equivalencia` — `[ICR.RD13]` se recontó en una unidad cuya equivalencia no se conoce (Edgar, 2026-12-21:
 *    «siempre debemos ofrecer todas las unidades de medida» y «que pase a Prevención»): no hay número que comparar.
 */
export type MotivoPrevencion = 'reconteo_no_cuadra' | 'no_se_encontro' | 'sobrante' | 'corte' | 'sin_equivalencia';

/** `[ICR.RD3b]` Por qué no se puede dar la hora de corte (los códigos de `cortarReconteo`). */
export type NoCorta = 'NO_ES_FLUJO_DE_DIFERENCIAS' | 'NO_PUEDE_CORTAR' | 'ANAQUELES_ABIERTOS' | 'YA_SE_CORTO';
const POR_QUE_NO_CORTA: Record<NoCorta, string> = {
  NO_ES_FLUJO_DE_DIFERENCIAS: 'la hora de corte es del conteo y reconteo de diferencias',
  NO_PUEDE_CORTAR: 'no es supervisor ni capitán del folio',
  ANAQUELES_ABIERTOS: 'la hora de corte es después de contar todo',
  YA_SE_CORTO: 'el reconteo ya se cortó',
};

/** `[ICR.RD1]` Un producto que pasa a Prevención: queda con lo de Kepler (no se mueve, D35) y lleva sus tres números. */
export interface ProductoEnPrevencion {
  sku: Sku;
  motivo: MotivoPrevencion;
  /** Lo contado (suma de lo capturado). */
  contado: number;
  /** Lo recontado (suma de las ubicaciones: lo recontado donde lo hay, lo capturado donde no). `null` sin reconteo. */
  recontado: number | null;
  kepler: number;
}

/** `[ICR.RD1]` (D32) La calidad del conteo de una persona: de sus ubicaciones recontadas, cuántas coincidieron. */
export interface CalidadDelContador {
  persona: Persona;
  revisados: number;
  aciertos: number;
}

const llaveRenglon = (anaquel: string, nivel: string, sku: Sku) => `${anaquel}|${nivel}|${sku}`;

/**
 * `[ICR.13+13.O6.C1]` La llave por CONTENIDO de una tarea: lo que la hace la misma tarea en el modelo y en la base,
 * sin depender del id (el modelo numera T1, T2… en el orden en que las crea; la base les da un uuid). Es la misma
 * llave que los índices únicos de tarea VIVA de la base: una sola viva por producto, por renglón o por anaquel.
 */
export function llaveDeTarea(t: Pick<Tarea, 'tipo' | 'sku' | 'renglon' | 'anaquel'>): string {
  if (t.tipo === 'dirigido' || t.tipo === 'tercer_conteo' || t.tipo === 'busqueda') return `${t.tipo}|${t.sku}`;
  if (t.tipo === 'barrido') return `barrido|${t.anaquel}`;
  return `${t.tipo}|${t.renglon}`;
}

/** Una copia de la tarea que no comparte listas con el modelo. */
function copiaDeTarea(t: Tarea): Tarea {
  return { ...t, excluidos: [...t.excluidos], ...(t.autorizados ? { autorizados: [...t.autorizados] } : {}) };
}

function agregarA<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
}

// ── El folio ───────────────────────────────────────────────────────────────────────────────────

export class Folio1313 {
  readonly bitacora: Evento[] = [];
  private readonly p: Parametros13;
  private readonly anaqueles = new Map<string, { niveles: string[]; dueno: Persona | null; cerrado: boolean; orden_cierre: number | null }>();
  private readonly niveles = new Map<string, { dueno: Persona | null; estado: 'pendiente' | 'contado' | 'vacio' }>();
  private readonly envios = new Map<string, { por: Persona; anaquel: string; nivel: string; sku: Sku; cantidad: number; estado: 'enviado' | 'aceptado' | 'rechazado' }>();
  private readonly renglones = new Map<string, Renglon>();
  private readonly tareas = new Map<string, Tarea>();
  /*
    ⭐ `[ICR.13+13.O6.C1]` Índices. Medido el 2026-12-04: con 60 anaqueles y 2,500 productos el 13+13 completo
    tardaba 42 s, porque cada paso recorría TODOS los renglones y TODAS las tareas. Los índices dan exactamente
    lo mismo (la prueba de huella compara la bitácora evento por evento contra la versión sin índices).
  */
  private readonly rPorSku = new Map<Sku, Renglon[]>();
  private readonly rPorNivel = new Map<string, Renglon[]>();
  private readonly rPorAnaquel = new Map<string, Renglon[]>();
  private readonly rPorPersona = new Map<Persona, Renglon[]>();
  private readonly tPorSku = new Map<Sku, Tarea[]>();
  private readonly tPorAnaquel = new Map<string, Tarea[]>();
  private readonly tPorRenglon = new Map<string, Tarea[]>();
  private readonly tMuestraDe = new Map<Persona, Tarea[]>();
  private readonly enVuelo = new Map<string, number>();
  private abiertos = 0;
  private skusCache: Sku[] | null = null;
  /**
   * Productos cuyo cajón o cuya tarea viva pudo cambiar desde el último reparto. Un producto que no cambió no puede
   * pedir una tarea nueva: en el reparto anterior ya la recibió o no la necesitaba. Se recorren en el mismo orden.
   */
  private readonly sucios = new Set<Sku>();
  private todosSucios = true;
  private readonly vistos = new Set<string>();
  /** Resolución a nivel PRODUCTO (dirigido, tercer conteo, búsqueda). */
  private readonly resueltos = new Map<Sku, { valor: number; por: string }>();
  private readonly recuentoDirigido = new Map<Sku, { x: number; z: number }>();
  private readonly erroresAnaquel = new Map<string, number>();
  private readonly muestras = new Map<Persona, { ronda: 1 | 2; errores: number; veredicto: 'en_curso' | 'aprobado' | 'escalado' | 'recuento_completo'; aciertos_sorteo: number; revisados_sorteo: number }>();
  private readonly veredictosEnOrden: ('aprobado' | 'escalado')[] = [];
  private altoHasta: number | null = null;
  private altoDisparado = false;
  private cierres = 0;
  private bloquesBarridos = 0;
  private terminados = new Set<Persona>();
  private firmado = false;
  private secuencia = 0;
  /** `[ICR.13+13.E14]` Las excepciones a la regla 5, en el orden en que se autorizaron. */
  private readonly excepciones: ExcepcionRegla5[] = [];
  /** `[ICR.RD1]` El folio sigue el flujo de conteo y reconteo de diferencias (`flujo_diferencias` = 1). */
  private readonly flujo: boolean;
  /** `[ICR.RD1]` Lo que pasó a Prevención, por producto. */
  private readonly prevencion = new Map<Sku, ProductoEnPrevencion>();
  /** `[ICR.RD1]` (D32) La calidad por persona: sus ubicaciones recontadas y cuántas coincidieron. */
  private readonly calidad = new Map<Persona, { revisados: number; aciertos: number }>();
  /** `[ICR.RD1]` (D32) Las ubicaciones recontadas y cuántas coincidieron con lo que se anotó (una vez por ubicación). */
  private ubicacionesRecontadas = 0;
  private ubicacionesQueCoinciden = 0;
  /** `[ICR.RD1]` (D33) Ya pasó la hora de corte: no nace ningún reconteo más. */
  private cortado = false;
  /** `[ICR.RD13]` Los productos recontados en una unidad sin equivalencia: se quedan en Prevención pase lo que pase. */
  private readonly sinEquivalencia = new Set<Sku>();

  constructor(private readonly cfg: ConfiguracionFolio) {
    this.p = cfg.parametros ?? PARAMETROS_13_13;
    this.flujo = this.p.flujo_diferencias === 1;
    const ids = new Set<string>();
    for (const a of cfg.anaqueles) {
      if (ids.has(a.id)) throw new Rechazo('ANAQUEL_REPETIDO', a.id);
      ids.add(a.id);
      if (!a.niveles.length) throw new Rechazo('ANAQUEL_SIN_NIVELES', `${a.id}: el croquis no tiene niveles`);
      this.anaqueles.set(a.id, { niveles: [...a.niveles], dueno: null, cerrado: false, orden_cierre: null });
      for (const n of a.niveles) this.niveles.set(`${a.id}|${n}`, { dueno: null, estado: 'pendiente' });
    }
    this.abiertos = this.anaqueles.size;
    // ⭐ `[ICR.13+13.E13]` Contador y recontador a la vez ya no se rechaza (antes `ROLES_CRUZADOS`): la regla 5 es
    // «quien contó ESO no lo recuenta», y la vigilan los excluidos de cada tarea y `contoLoDeLaTarea`, no el papel.
    this.registrar({ e: 'abrir', folio: cfg.folio, semilla: cfg.semilla, kepler: { ...cfg.kepler }, anaqueles: cfg.anaqueles.map((a) => ({ id: a.id, niveles: [...a.niveles] })), ...(this.flujo ? { flujo_diferencias: 1 as const } : {}) });
  }

  private registrar(ev: Evento) {
    this.bitacora.push(ev);
  }

  /** Alta de un renglón, con sus índices. */
  private nuevoRenglon(r: Omit<Renglon, 'seq'>): Renglon {
    const x: Renglon = { ...r, seq: this.renglones.size };
    this.renglones.set(x.llave, x);
    if (!this.rPorSku.has(x.sku)) this.skusCache = null;
    agregarA(this.rPorSku, x.sku, x);
    this.sucios.add(x.sku);
    agregarA(this.rPorNivel, `${x.anaquel}|${x.nivel}`, x);
    agregarA(this.rPorAnaquel, x.anaquel, x);
    if (!x.del_barrido) for (const c of x.contadores) agregarA(this.rPorPersona, c, x);
    return x;
  }

  /** Una persona más anotó en el renglón. */
  private sumarContador(r: Renglon, persona: Persona) {
    if (r.contadores.has(persona)) return;
    r.contadores.add(persona);
    if (!r.del_barrido) agregarA(this.rPorPersona, persona, r);
  }

  /** El estado de una tarea, sin copiar la cola entera. */
  estadoDe(tareaId: string): Tarea['estado'] | null {
    return this.tareas.get(tareaId)?.estado ?? null;
  }

  /** La tarea VIVA (pendiente o tomada) con esa llave de contenido (`llaveDeTarea`), o null. */
  tareaVivaPorLlave(llave: string): Tarea | null {
    const [tipo, ...resto] = llave.split('|');
    const valor = resto.join('|');
    const cand = tipo === 'dirigido' || tipo === 'tercer_conteo' || tipo === 'busqueda' ? this.tPorSku.get(valor) : tipo === 'barrido' ? this.tPorAnaquel.get(valor) : this.tPorRenglon.get(valor);
    const t = (cand ?? []).find((x) => llaveDeTarea(x) === llave && (x.estado === 'pendiente' || x.estado === 'tomada'));
    return t ? copiaDeTarea(t) : null;
  }

  /** Hasta qué minuto está pausada la asignación por el alto temprano (null: no se disparó). */
  altoTempranoHasta(): number | null {
    return this.altoHasta;
  }

  /** El veredicto de la muestra de cada contador que ya terminó. */
  veredictos(): { persona: Persona; ronda: 1 | 2; errores: number; veredicto: 'en_curso' | 'aprobado' | 'escalado' | 'recuento_completo' }[] {
    return [...this.muestras].map(([persona, m]) => ({ persona, ronda: m.ronda, errores: m.errores, veredicto: m.veredicto }));
  }

  // ── Repetición desde la base (C1) ────────────────────────────────────────────────────────────
  /*
    ⭐ `[ICR.13+13.O6.C1]` El reconciliador reconstruye el folio con lo que la base ya registró. La fase de CONTEO
    entra como hechos: no se vuelve a vigilar —lo hicieron el servicio del conteo y lo revisan las 8 reglas sobre la
    base (O8)—, sólo se aplica su efecto, el MISMO que aplican los comandos del piso. Los recuentos, en cambio, pasan
    por los comandos (tomar, recontar, buscar, barrer): ahí el modelo ES la compuerta.
    ⛔ Lo que el modelo no puede representar se rechaza igual (nivel fuera del croquis, anaquel ya cerrado): el
    reconciliador lo declara, nunca lo dibuja como si no hubiera pasado.
  */

  /** Una captura que la base ya aceptó (puede ser negativa: la deshizo quien la hizo). */
  hechoCaptura(envio: string, por: Persona, c: { anaquel: string; nivel: string; sku: Sku; cantidad: number }): void {
    this.exigir(this.niveles.has(`${c.anaquel}|${c.nivel}`), 'NIVEL_DESCONOCIDO', `${c.anaquel}-${c.nivel}: fuera del croquis`);
    this.exigir(Number.isFinite(c.cantidad), 'CANTIDAD_INVALIDA', String(c.cantidad));
    this.exigir(!this.envios.has(envio), 'ENVIO_REPETIDO', envio);
    this.envios.set(envio, { por, ...c, estado: 'aceptado' });
    this.registrar({ e: 'enviar', envio, por, ...c });
    this.aplicarCaptura(por, c.anaquel, c.nivel, c.sku, c.cantidad);
    this.registrar({ e: 'aceptar', envio });
    // `[ICR.8E.19]` Con todo cerrado ya no viene otro cierre que reparta: una captura tardía (la del producto correcto, o la
    // que el supervisor dejó entrar) pide su recuento en ese momento. Si no, sin otra acción después, nadie la recontaba.
    if (this.flujo && !this.cortado && this.todoCerrado()) this.repartir();
  }

  /** Un nivel que una persona declaró vacío (la base lo guarda con su nombre). */
  hechoVacio(persona: Persona, anaquel: string, nivel: string): void {
    const nv = this.niveles.get(`${anaquel}|${nivel}`);
    this.exigir(nv, 'NIVEL_DESCONOCIDO', `${anaquel}-${nivel}`);
    this.exigir(nv.estado !== 'vacio', 'NIVEL_CERRADO', `${anaquel}-${nivel} ya se declaró vacío`);
    this.exigir(!this.hayCaptura(anaquel, nivel), 'NIVEL_CON_CAPTURA', `${anaquel}-${nivel} tiene capturas: no está vacío`);
    this.aplicarVacio(persona, anaquel, nivel);
    this.registrar({ e: 'declarar_vacio', anaquel, nivel, por: persona, confirmado: true });
  }

  /** Un anaquel que la base ya cerró: dispara el reparto y el sorteo del barrido, como en el piso. */
  hechoCierre(persona: Persona, anaquel: string, en: number): void {
    const a = this.anaqueles.get(anaquel);
    this.exigir(a, 'ANAQUEL_DESCONOCIDO', anaquel);
    this.exigir(!a.cerrado, 'ANAQUEL_CERRADO', anaquel);
    this.aplicarCierre(anaquel);
    this.registrar({ e: 'cerrar_anaquel', anaquel, por: persona, por_subir: 0, en });
    this.repartir();
    if (!this.flujo) this.sortearBarrido(false);
    this.terminarATodosSiTodoCerro(en);
  }

  /** Un contador que la cola ya dio por terminado: se sortea su muestra. */
  hechoTermino(persona: Persona, en: number): void {
    this.exigir(this.cfg.contadores.includes(persona), 'NO_ES_CONTADOR', persona);
    if (this.terminados.has(persona)) return;
    this.registrar({ e: 'terminar_trabajo', persona, en });
    this.aplicarTermino(persona, en);
  }

  private exigir(cond: unknown, codigo: string, mensaje: string): asserts cond {
    if (!cond) throw new Rechazo(codigo, mensaje);
  }

  // ── Paso 1 · Conteo ──────────────────────────────────────────────────────────────────────────

  /** Paso 1: la cola entrega el siguiente anaquel libre. Con alto temprano activo, no entrega (D-F10). */
  pedirAnaquel(persona: Persona, en: number): string | null {
    this.exigir(this.cfg.contadores.includes(persona), 'NO_ES_CONTADOR', persona);
    this.exigir(!this.firmado, 'FOLIO_FIRMADO', 'el acta ya se firmó');
    if (this.altoHasta !== null && en < this.altoHasta) throw new Rechazo('ALTO_TEMPRANO', `asignación pausada hasta el minuto ${this.altoHasta}`);
    const propio = [...this.anaqueles].find(([, a]) => a.dueno === persona && !a.cerrado);
    this.exigir(!propio, 'YA_TIENE_ANAQUEL', `${persona} tiene ${propio?.[0]} abierto`);
    const libre = [...this.anaqueles].find(([, a]) => a.dueno === null && !a.cerrado);
    if (!libre) return null;
    const [id, a] = libre;
    a.dueno = persona;
    for (const n of a.niveles) this.niveles.get(`${id}|${n}`)!.dueno = persona;
    this.registrar({ e: 'asignar_anaquel', anaquel: id, a: persona, en });
    return id;
  }

  /**
   * Ayuda por niveles (D-F14): un nivel PENDIENTE de otro anaquel pasa a quien ayuda. Un nivel nunca tiene dos
   * dueños: se cede, no se comparte. Sólo se ofrece si al anaquel le quedan 2 o más niveles por contar.
   */
  pedirAyuda(persona: Persona, en: number): { anaquel: string; nivel: string } | null {
    this.exigir(this.cfg.contadores.includes(persona), 'NO_ES_CONTADOR', persona);
    for (const [id, a] of this.anaqueles) {
      if (a.cerrado || a.dueno === null || a.dueno === persona) continue;
      const pendientes = a.niveles.filter((n) => {
        const nv = this.niveles.get(`${id}|${n}`)!;
        return nv.estado === 'pendiente' && nv.dueno === a.dueno && !this.hayCaptura(id, n);
      });
      if (pendientes.length < 2) continue;
      const nivel = pendientes[pendientes.length - 1];
      const nv = this.niveles.get(`${id}|${nivel}`)!;
      const de = nv.dueno!;
      nv.dueno = persona;
      this.registrar({ e: 'ceder_nivel', anaquel: id, nivel, de, a: persona, en });
      return { anaquel: id, nivel };
    }
    return null;
  }

  private hayCaptura(anaquel: string, nivel: string): boolean {
    return this.rPorNivel.has(`${anaquel}|${nivel}`);
  }

  /** El teléfono manda una captura. Queda «enviada» hasta que el servidor la acepta o la rechaza con motivo. */
  enviar(persona: Persona, envio: string, c: { anaquel: string; nivel: string; sku: Sku; cantidad: number }): void {
    this.exigir(!this.envios.has(envio), 'ENVIO_REPETIDO', envio);
    this.envios.set(envio, { por: persona, ...c, estado: 'enviado' });
    this.enVuelo.set(c.anaquel, (this.enVuelo.get(c.anaquel) ?? 0) + 1);
    this.registrar({ e: 'enviar', envio, por: persona, ...c });
  }

  /** El servidor decide. ⛔ Nunca se pierde: o se acepta, o se rechaza CON motivo (regla 1). */
  recibir(envio: string): { aceptado: true } | { aceptado: false; motivo: string } {
    const s = this.envios.get(envio);
    this.exigir(s, 'ENVIO_DESCONOCIDO', envio);
    this.exigir(s.estado === 'enviado', 'ENVIO_YA_RESUELTO', envio);
    this.enVuelo.set(s.anaquel, this.enVuelo.get(s.anaquel)! - 1);
    const nv = this.niveles.get(`${s.anaquel}|${s.nivel}`);
    const motivo = !nv
      ? `el nivel ${s.anaquel}-${s.nivel} no existe en el croquis`
      : this.anaqueles.get(s.anaquel)!.cerrado
        ? `el anaquel ${s.anaquel} ya está cerrado`
        : nv.dueno !== s.por
          ? `el nivel ${s.anaquel}-${s.nivel} no es de ${s.por}`
          : nv.estado === 'vacio'
            ? `el nivel ${s.anaquel}-${s.nivel} se declaró vacío`
            : !Number.isInteger(s.cantidad) || s.cantidad < 0
              ? `cantidad inválida: ${s.cantidad}`
              : null;
    if (motivo) {
      s.estado = 'rechazado';
      this.registrar({ e: 'rechazar', envio, motivo });
      return { aceptado: false, motivo };
    }
    s.estado = 'aceptado';
    this.aplicarCaptura(s.por, s.anaquel, s.nivel, s.sku, s.cantidad);
    this.registrar({ e: 'aceptar', envio });
    return { aceptado: true };
  }

  /** El efecto de una captura aceptada. Lo comparten el piso (`recibir`) y la repetición desde la base (`hechoCaptura`). */
  private aplicarCaptura(por: Persona, anaquel: string, nivel: string, sku: Sku, cantidad: number) {
    const k = llaveRenglon(anaquel, nivel, sku);
    const r = this.renglones.get(k) ?? this.nuevoRenglon({ llave: k, anaquel, nivel, sku, capturado: 0, contadores: new Set<Persona>(), revisado: null, del_barrido: false });
    r.capturado += cantidad;
    this.sucios.add(sku);
    this.sumarContador(r, por);
    // Una captura NUEVA de un producto ya decidido (p. ej. recontado «de más» antes de que cerrara otro anaquel donde
    // también está): la decisión vieja no la cubre, así que el producto vuelve al reparto.
    if (this.resueltos.delete(sku)) this.recuentoDirigido.delete(sku);
    this.prevencion.delete(sku);
  }

  terminarNivel(persona: Persona, anaquel: string, nivel: string): void {
    const nv = this.niveles.get(`${anaquel}|${nivel}`);
    this.exigir(nv, 'NIVEL_DESCONOCIDO', `${anaquel}-${nivel}`);
    this.exigir(nv.dueno === persona, 'NIVEL_AJENO', `${anaquel}-${nivel} no es de ${persona}`);
    this.exigir(nv.estado === 'pendiente', 'NIVEL_CERRADO', `${anaquel}-${nivel}`);
    this.exigir(this.hayCaptura(anaquel, nivel), 'NIVEL_SIN_CAPTURA', `${anaquel}-${nivel}: sin captura sólo se cierra declarándolo vacío`);
    nv.estado = 'contado';
    this.registrar({ e: 'terminar_nivel', anaquel, nivel, por: persona });
  }

  /** ⛔ Un nivel es vacío sólo si una PERSONA lo declara y lo confirma (regla 3). El sistema nunca lo infiere. */
  declararVacio(persona: Persona, anaquel: string, nivel: string, confirmado: boolean): void {
    const nv = this.niveles.get(`${anaquel}|${nivel}`);
    this.exigir(nv, 'NIVEL_DESCONOCIDO', `${anaquel}-${nivel}`);
    this.exigir(nv.dueno === persona, 'NIVEL_AJENO', `${anaquel}-${nivel} no es de ${persona}`);
    this.exigir(nv.estado === 'pendiente', 'NIVEL_CERRADO', `${anaquel}-${nivel}`);
    this.exigir(!this.hayCaptura(anaquel, nivel), 'NIVEL_CON_CAPTURA', `${anaquel}-${nivel} tiene capturas: no está vacío`);
    this.exigir(confirmado === true, 'VACIO_SIN_CONFIRMAR', `${anaquel}-${nivel}`);
    this.aplicarVacio(persona, anaquel, nivel);
    this.registrar({ e: 'declarar_vacio', anaquel, nivel, por: persona, confirmado: true });
  }

  private aplicarVacio(persona: Persona, anaquel: string, nivel: string) {
    this.niveles.get(`${anaquel}|${nivel}`)!.estado = 'vacio';
    // Un nivel vacío también es un renglón de quien lo declaró: la muestra puede caer ahí (anexo, paso 4.1).
    const k = llaveRenglon(anaquel, nivel, VACIO);
    this.nuevoRenglon({ llave: k, anaquel, nivel, sku: VACIO, capturado: 0, contadores: new Set([persona]), revisado: null, del_barrido: false });
  }

  /** Paso 1: el anaquel cierra sólo con cada nivel contado o vacío confirmado, y con 0 por subir en el teléfono. */
  cerrarAnaquel(persona: Persona, anaquel: string, porSubir: number, en: number): void {
    const a = this.anaqueles.get(anaquel);
    this.exigir(a, 'ANAQUEL_DESCONOCIDO', anaquel);
    this.exigir(a.dueno === persona, 'ANAQUEL_AJENO', `${anaquel} no es de ${persona}`);
    this.exigir(!a.cerrado, 'ANAQUEL_CERRADO', anaquel);
    this.exigir(porSubir === 0, 'CAPTURAS_POR_SUBIR', `${anaquel}: el teléfono tiene ${porSubir} sin subir`);
    const enVuelo = this.enVuelo.get(anaquel) ?? 0;
    this.exigir(!enVuelo, 'CAPTURAS_SIN_RESOLVER', `${anaquel}: ${enVuelo} enviadas sin respuesta del servidor`);
    const abiertos = a.niveles.filter((n) => this.niveles.get(`${anaquel}|${n}`)!.estado === 'pendiente');
    this.exigir(!abiertos.length, 'NIVELES_SIN_DECLARAR', `${anaquel}: faltan ${abiertos.join(', ')}`);
    this.aplicarCierre(anaquel);
    this.registrar({ e: 'cerrar_anaquel', anaquel, por: persona, por_subir: porSubir, en });
    this.repartir();
    if (!this.flujo) this.sortearBarrido(false);
    this.terminarATodosSiTodoCerro(en);
  }

  /**
   * ⭐ Al cerrar el ÚLTIMO anaquel ya no queda nada que contar: quien no había terminado, terminó, y se sortea su
   * muestra. Sin esto, quien se fue a su casa sin volver a pedir anaquel se quedaba sin muestra y el acta, sin
   * poder medir la condición 4. En el orden de la configuración.
   */
  private terminarATodosSiTodoCerro(en: number) {
    if (this.abiertos !== 0) return;
    for (const c of this.cfg.contadores) {
      if (this.terminados.has(c)) continue;
      this.registrar({ e: 'terminar_trabajo', persona: c, en });
      this.aplicarTermino(c, en);
    }
  }

  private aplicarCierre(anaquel: string) {
    const a = this.anaqueles.get(anaquel)!;
    a.cerrado = true;
    this.abiertos--;
    if (this.abiertos === 0) this.todosSucios = true;
    a.orden_cierre = ++this.cierres;
  }

  /** El contador ya no pide más trabajo: se sortea su muestra (paso 4). */
  terminarTrabajo(persona: Persona, en: number): void {
    this.exigir(this.cfg.contadores.includes(persona), 'NO_ES_CONTADOR', persona);
    const abierto = [...this.anaqueles].find(([, a]) => a.dueno === persona && !a.cerrado);
    this.exigir(!abierto, 'ANAQUEL_ABIERTO', `${persona} tiene ${abierto?.[0]} sin cerrar`);
    if (this.terminados.has(persona)) return;
    this.registrar({ e: 'terminar_trabajo', persona, en });
    this.aplicarTermino(persona, en);
  }

  private aplicarTermino(persona: Persona, en: number) {
    this.terminados.add(persona);
    // `[ICR.RD1]` (D32) Sin muestra: la calidad sale de los reconteos de diferencias.
    if (this.flujo) return;
    const suyos = this.renglonesDe(persona);
    if (!suyos.length) return;
    /*
      ⭐ `[ICR.PB.6]` (Edgar, 2026-12-08, inventario de La Piedad Abastos, opción B) **Lo precapturado en bodega es la
      verdad**: cajas cerradas, contadas el día anterior y selladas; su garantía es el SELLO (lo revisa otra persona al
      cortar; roto, se borra y se cuenta otra vez), no una muestra. A quien precapturó no se le sortea muestra: queda
      aprobado sin recuentos. ⚠️ Es por PERSONA: si alguien precapturó y además cuenta piso, su piso tampoco tiene muestra
      (en Abastos los tres que precapturan quedan sólo como supervisores después del corte). Los dirigidos y las búsquedas
      por producto no cambian: comparan el total contra Kepler.
    */
    if ((this.cfg.precontadores ?? []).includes(persona)) {
      this.muestras.set(persona, { ronda: 1, errores: 0, veredicto: 'aprobado', aciertos_sorteo: 0, revisados_sorteo: 0 });
      this.registrar({ e: 'veredicto', persona, veredicto: 'aprobado' });
      return;
    }
    const v = veredictoMuestra({ renglones: suyos.length, ronda: 1, revisados_en_ronda: 0, sorteados_en_ronda: Math.min(this.p.muestra_por_ronda, suyos.length), errores_total: 0 }, this.p);
    if (v === 'recuento_completo') {
      this.muestras.set(persona, { ronda: 1, errores: 0, veredicto: 'recuento_completo', aciertos_sorteo: 0, revisados_sorteo: 0 });
      this.registrar({ e: 'veredicto', persona, veredicto: 'recuento_completo' });
      for (const r of suyos) this.nuevaTarea({ tipo: 'recuento_completo', renglon: r.llave, anaquel: r.anaquel, sku: r.sku, excluidos: [...r.contadores], de: persona });
      return;
    }
    this.muestras.set(persona, { ronda: 1, errores: 0, veredicto: 'en_curso', aciertos_sorteo: 0, revisados_sorteo: 0 });
    this.sortearRonda(persona, 1, en);
  }

  /**
   * `[ICR.13+13.RC]` Quiénes puede mandar el supervisor a «Recontar todo lo suyo»: terminaron, contaron
   * `recuento_completo_hasta` renglones o menos, y su muestra sigue en curso o salió aprobada. Con el recuento
   * automático (folios de antes) nadie: ya se les recontó todo al terminar. Tampoco quien ya tiene revisado cada
   * renglón suyo (13 o menos, con la muestra hecha): no queda nada que recontar.
   */
  /** `[ICR.13+13.SIM]` Cuántos renglones anotó una persona en su conteo (0: no anotó ningún producto). */
  renglonesDeLaPersona(persona: Persona): number {
    return this.rPorPersona.get(persona)?.length ?? 0;
  }

  elegiblesParaRecuentoCompleto(): { persona: Persona; renglones: number }[] {
    if (this.p.recuento_completo_automatico === 1) return [];
    const out: { persona: Persona; renglones: number }[] = [];
    for (const [persona, m] of this.muestras) {
      const suyos = this.rPorPersona.get(persona) ?? [];
      if (m.veredicto !== 'en_curso' && m.veredicto !== 'aprobado') continue;
      if (suyos.length > this.p.recuento_completo_hasta || !suyos.some((r) => r.revisado === null)) continue;
      out.push({ persona, renglones: suyos.length });
    }
    return out;
  }

  /**
   * `[ICR.13+13.RC]` El supervisor ordena recontar TODO lo de una persona que contó poco (Edgar, 2026-12-07: «es
   * decisión del supervisor»). Lo que quedaba de su muestra se cancela, y cada renglón suyo que nadie ha revisado
   * todavía pasa a recuento completo, con los mismos excluidos (regla 5). Lo ya revisado en la muestra no se repite:
   * ese renglón ya tiene su segundo conteo. Es lo mismo que el escalamiento, pero sin errores que lo disparen.
   * ⛔ Quién puede ordenarlo (supervisor del folio) lo vigila la ruta; aquí se registra quién fue.
   */
  ordenarRecuentoCompleto(persona: Persona, por: Persona, en: number): void {
    // `[ICR.RD1]` (D32) En el flujo de diferencias no hay muestra: la calidad sale del conteo y el reconteo.
    this.exigir(!this.flujo, 'NO_APLICA_AL_FLUJO', `${this.cfg.folio}: el conteo y reconteo de diferencias no ordena recuentos completos`);
    this.exigir(this.p.recuento_completo_automatico !== 1, 'RECUENTO_COMPLETO_AUTOMATICO', `${this.cfg.folio}: este folio recuenta solo a quien contó poco`);
    this.exigir(this.terminados.has(persona), 'NO_HA_TERMINADO', `${persona} sigue contando: su muestra no se ha sorteado`);
    const m = this.muestras.get(persona);
    this.exigir(m, 'SIN_RENGLONES', `${persona} no anotó ningún renglón`);
    const suyos = this.renglonesDe(persona);
    this.exigir(suyos.length <= this.p.recuento_completo_hasta, 'CONTO_MAS_DEL_TOPE', `${persona} contó ${suyos.length} renglones; el recuento completo es para ${this.p.recuento_completo_hasta} o menos`);
    this.exigir(m.veredicto !== 'recuento_completo', 'YA_SE_RECUENTA_TODO', `${persona}: ya se ordenó recontar todo lo suyo`);
    this.exigir(m.veredicto !== 'escalado', 'YA_ESCALADO', `${persona} ya escaló: todo lo suyo ya se recuenta`);
    this.exigir(suyos.some((r) => r.revisado === null), 'NADA_QUE_RECONTAR', `${persona}: cada renglón suyo ya tiene su segundo conteo`);
    this.registrar({ e: 'ordenar_recuento_completo', persona, por, en });
    for (const t of this.tMuestraDe.get(persona) ?? []) {
      if (t.estado === 'hecha' || t.estado === 'cancelada') continue;
      t.estado = 'cancelada';
      if (t.sku !== undefined) this.sucios.add(t.sku);
      this.registrar({ e: 'cancelar_tarea', tarea: t.id, motivo: 'el supervisor ordenó recontar todo lo de esta persona' });
    }
    m.veredicto = 'recuento_completo';
    this.registrar({ e: 'veredicto', persona, veredicto: 'recuento_completo' });
    for (const r of suyos) {
      if (r.revisado !== null) continue;
      this.nuevaTarea({ tipo: 'recuento_completo', renglon: r.llave, anaquel: r.anaquel, sku: r.sku, excluidos: [...r.contadores], de: persona });
    }
  }

  /** Los renglones que anotó la persona, en el orden en que nacieron (el sorteo depende de ese orden). */
  private renglonesDe(persona: Persona): Renglon[] {
    const l = this.rPorPersona.get(persona);
    if (!l) return [];
    for (let i = 1; i < l.length; i++) if (l[i - 1].seq > l[i].seq) return [...l].sort((x, y) => x.seq - y.seq);
    return [...l];
  }

  private sortearRonda(persona: Persona, ronda: 1 | 2, _en: number) {
    const yaSorteados = new Set((this.tMuestraDe.get(persona) ?? []).map((t) => t.renglon));
    const candidatos = this.renglonesDe(persona).filter((r) => !yaSorteados.has(r.llave));
    const elegidos = sortearConSemilla(candidatos, this.p.muestra_por_ronda, `${this.cfg.semilla}|muestra|${persona}|${ronda}`, (r) => r.llave);
    for (const r of elegidos) this.nuevaTarea({ tipo: 'muestra', renglon: r.llave, anaquel: r.anaquel, sku: r.sku, excluidos: [...r.contadores], de: persona, ronda });
  }

  // ── Paso 2 · Reparto ─────────────────────────────────────────────────────────────────────────

  private todoCerrado(): boolean {
    return this.abiertos === 0;
  }

  /** Lo contado del producto: por renglón, lo revisado si lo hay; si no, lo capturado. */
  contado(sku: Sku): number {
    let t = 0;
    for (const r of this.rPorSku.get(sku) ?? []) t += r.revisado ?? r.capturado;
    return t;
  }

  /** ⛔ Compartida: quien la recorre no la modifica. */
  private skus(): Sku[] {
    if (this.skusCache) return this.skusCache;
    const s = new Set<Sku>(Object.keys(this.cfg.kepler));
    for (const sku of this.rPorSku.keys()) if (sku !== VACIO) s.add(sku);
    this.skusCache = [...s].sort();
    return this.skusCache;
  }

  cajon(sku: Sku): Cajon | 'resuelto' {
    if (this.resueltos.has(sku)) return 'resuelto';
    return clasificar(this.contado(sku), this.cfg.kepler[sku] ?? 0, this.todoCerrado(), this.p);
  }

  private quienesContaron(sku: Sku): Persona[] {
    const s = new Set<Persona>();
    for (const r of this.rPorSku.get(sku) ?? []) for (const c of r.contadores) s.add(c);
    return [...s].sort();
  }

  private quienesContaronAnaquel(anaquel: string): Persona[] {
    const s = new Set<Persona>();
    for (const r of this.rPorAnaquel.get(anaquel) ?? []) for (const c of r.contadores) s.add(c);
    return [...s].sort();
  }

  /**
   * ⭐ `[ICR.13+13.E13]` ¿La persona contó lo que la tarea recuenta? Lo mismo que mira la regla 5 sobre la bitácora
   * (`invariantes.ts`): el renglón (muestra, escalamiento, anaquel, recuento completo), el anaquel (barrido) o el
   * producto en cualquier anaquel (dirigido, tercer conteo, búsqueda). Se pregunta al TOMAR y al HACER, no sólo al
   * nacer la tarea: desde que contador y recontador pueden ser la misma persona, alguien puede anotar el producto
   * después de que nació su dirigido, y los `excluidos` de esa tarea ya no lo nombran.
   */
  private contoLoDeLaTarea(persona: Persona, t: Tarea): boolean {
    if (t.renglon !== undefined) return this.renglones.get(t.renglon)?.contadores.has(persona) ?? false;
    if (t.tipo === 'barrido') return (this.rPorAnaquel.get(t.anaquel ?? '') ?? []).some((r) => r.contadores.has(persona));
    if (t.sku !== undefined) return (this.rPorSku.get(t.sku) ?? []).some((r) => r.contadores.has(persona));
    return false;
  }

  /** ¿Hay trabajo VIVO (pendiente o tomado) de esos tipos sobre el producto? */
  private tareaAbierta(tipos: TipoTarea[], sku: Sku): boolean {
    return (this.tPorSku.get(sku) ?? []).some((t) => tipos.includes(t.tipo) && (t.estado === 'pendiente' || t.estado === 'tomada'));
  }

  private repartir() {
    const lista = this.todosSucios ? this.skus() : [...this.sucios].filter((s) => s !== VACIO).sort();
    this.todosSucios = false;
    this.sucios.clear();
    for (const sku of lista) {
      const c = this.cajon(sku);
      if (this.flujo) {
        this.repartirDiferencia(sku, c);
        continue;
      }
      if ((c === 'recontar' || c === 'sobrante_por_verificar') && !this.tareaAbierta(['dirigido', 'tercer_conteo'], sku)) {
        this.nuevaTarea({ tipo: 'dirigido', sku, excluidos: this.quienesContaron(sku) });
      }
      // `[ICR.13+13.E13]` «Nadie lo encontró» no es «nadie lo contó»: quien lo anotó en cero lo contó, y no lo busca.
      // Con los papeles separados daba igual (el recontador nunca anotaba); con la misma gente, no.
      if (c === 'buscar' && !this.tareaAbierta(['busqueda'], sku)) this.nuevaTarea({ tipo: 'busqueda', sku, excluidos: this.quienesContaron(sku) });
    }
  }

  /**
   * `[ICR.RD1]` (D30, D31) El reparto del flujo de diferencias: lo que no cuadra se recuenta por ubicación; lo no
   * encontrado y lo sobrante van directo a Prevención. Después de la hora de corte no nace ningún reconteo.
   */
  private repartirDiferencia(sku: Sku, c: Cajon | 'resuelto') {
    // `[ICR.RD13]` Antes que todo: un reconteo sin equivalencia lo deja en Prevención, aunque llegue otra captura.
    if (this.sinEquivalencia.has(sku)) return this.aPrevencion(sku, 'sin_equivalencia', null);
    if (c === 'buscar') return this.aPrevencion(sku, 'no_se_encontro', null);
    if (c === 'sobrante_por_verificar') return this.aPrevencion(sku, 'sobrante', null);
    if (c !== 'recontar') return;
    if (this.cortado) return this.aPrevencion(sku, 'corte', null);
    let nacio = false;
    for (const r of this.rPorSku.get(sku) ?? []) {
      if (r.sku === VACIO || r.del_barrido || r.revisado !== null) continue;
      if ((this.tPorRenglon.get(r.llave) ?? []).some((x) => x.tipo === 'diferencia' && (x.estado === 'pendiente' || x.estado === 'tomada'))) continue;
      this.nuevaTarea({ tipo: 'diferencia', renglon: r.llave, anaquel: r.anaquel, sku: r.sku, excluidos: [...r.contadores] });
      nacio = true;
    }
    // Todas sus ubicaciones ya tienen reconteo y sigue sin cuadrar (p. ej. una captura nueva lo reabrió): se decide.
    if (!nacio && !this.tareaAbierta(['diferencia'], sku)) this.decidirDiferencia(sku);
  }

  /** `[ICR.RD1]` Contado (X), recontado (Z) y Kepler (Y), sin tercer conteo: si no se decide, pasa a Prevención. */
  private decidirDiferencia(sku: Sku) {
    if (this.sinEquivalencia.has(sku)) return this.aPrevencion(sku, 'sin_equivalencia', null);
    const suyos = (this.rPorSku.get(sku) ?? []).filter((r) => r.sku !== VACIO);
    const x = suyos.reduce((s, r) => s + r.capturado, 0);
    const z = suyos.reduce((s, r) => s + (r.revisado ?? r.capturado), 0);
    const y = this.cfg.kepler[sku] ?? 0;
    this.recuentoDirigido.set(sku, { x, z });
    const d = tresTestigos(x, z, y, null, this.p);
    if (d.tipo === 'decidido') this.resueltos.set(sku, { valor: d.valor, por: d.por });
    else this.aPrevencion(sku, 'reconteo_no_cuadra', z);
  }

  /** `[ICR.RD1]` (D31, D35) El producto pasa a Prevención y queda con lo de Kepler: no se mueve hasta su resultado. */
  private aPrevencion(sku: Sku, motivo: MotivoPrevencion, recontado: number | null) {
    const kepler = this.cfg.kepler[sku] ?? 0;
    const contado = (this.rPorSku.get(sku) ?? []).filter((r) => r.sku !== VACIO).reduce((s, r) => s + r.capturado, 0);
    this.prevencion.set(sku, { sku, motivo, contado, recontado, kepler });
    this.resueltos.set(sku, { valor: kepler, por: `prevencion_${motivo}` });
  }

  private nuevaTarea(t: Omit<Tarea, 'id' | 'estado' | 'dueno'>) {
    const id = `T${++this.secuencia}`;
    const tarea: Tarea = { ...t, id, estado: 'pendiente', dueno: null };
    this.tareas.set(id, tarea);
    if (tarea.sku !== undefined) agregarA(this.tPorSku, tarea.sku, tarea);
    if (tarea.anaquel !== undefined) agregarA(this.tPorAnaquel, tarea.anaquel, tarea);
    if (tarea.renglon !== undefined) agregarA(this.tPorRenglon, tarea.renglon, tarea);
    if (tarea.tipo === 'muestra' && tarea.de !== undefined) agregarA(this.tMuestraDe, tarea.de, tarea);
    const { estado: _e, dueno: _d, ...registro } = tarea;
    this.registrar({ e: 'tarea', tarea: registro });
  }

  // ── Paso 5 · Barrido ─────────────────────────────────────────────────────────────────────────

  /** Bloques de 10 cierres en orden; al cerrarse el décimo se sortea uno del bloque. Al final, el bloque parcial. */
  private sortearBarrido(_final: boolean) {
    const cerrados = [...this.anaqueles].filter(([, a]) => a.cerrado).sort((x, y) => x[1].orden_cierre! - y[1].orden_cierre!);
    const completos = Math.floor(cerrados.length / this.p.barrido_cada);
    const bloques = this.todoCerrado() ? Math.ceil(cerrados.length / this.p.barrido_cada) : completos;
    while (this.bloquesBarridos < bloques) {
      const b = this.bloquesBarridos++;
      const bloque = cerrados.slice(b * this.p.barrido_cada, (b + 1) * this.p.barrido_cada);
      const [elegido] = sortearConSemilla(bloque, 1, `${this.cfg.semilla}|barrido|${b}`, ([id]) => id);
      // ⛔ Si ya tiene barrido (lo abrió el 2.º error de su anaquel), el bloque ya está barrido: un segundo barrido
      // vivo del mismo anaquel lo niega la base (`uq_inv_recounts_13_viva_barrido`) y no aporta nada.
      if ((this.tPorAnaquel.get(elegido[0]) ?? []).some((t) => t.tipo === 'barrido')) continue;
      this.nuevaTarea({ tipo: 'barrido', anaquel: elegido[0], excluidos: this.quienesContaronAnaquel(elegido[0]) });
    }
  }

  // ── Pasos 3 a 6 · Tareas de recuento ─────────────────────────────────────────────────────────

  pendientes(): Tarea[] {
    return [...this.tareas.values()].filter((t) => t.estado === 'pendiente' || t.estado === 'tomada').map(copiaDeTarea);
  }

  todas(): Tarea[] {
    return [...this.tareas.values()].map(copiaDeTarea);
  }

  /** Un supervisor o un capitán abrió una pantalla con el teórico de ese producto (para la regla 6). */
  verTeorico(persona: Persona, sku: Sku): void {
    this.vistos.add(`${persona}|${sku}`);
    this.registrar({ e: 'ver_teorico', por: persona, sku });
  }

  tomar(persona: Persona, tareaId: string): Tarea {
    const t = this.tareas.get(tareaId);
    this.exigir(t, 'TAREA_DESCONOCIDA', tareaId);
    this.exigir(t.estado === 'pendiente', 'TAREA_NO_DISPONIBLE', `${tareaId} está ${t.estado}`);
    if (t.tipo === 'tercer_conteo') this.exigir(this.cfg.supervisores.includes(persona), 'NO_ES_SUPERVISOR', persona);
    else this.exigir(this.cfg.recontadores.includes(persona), 'NO_ES_RECONTADOR', persona);
    // `[ICR.13+13.E13]` Los excluidos son los que lo contaron al nacer la tarea; `contoLoDeLaTarea`, los de AHORA.
    // `[ICR.13+13.E14]` Salvo que el supervisor (o el capitán) le haya autorizado la excepción para ESTA tarea.
    this.exigir(!this.regla5Niega(persona, t) || this.autorizada(persona, t), 'RECONTADOR_YA_LO_CONTO', `${persona} contó eso: no lo recuenta (regla 5)`);
    if (t.sku) this.exigir(!this.vistos.has(`${persona}|${t.sku}`), 'RECONTADOR_VIO_EL_TEORICO', `${persona} vio el teórico de ${t.sku}: ya no es ciego (regla 6)`);
    t.estado = 'tomada';
    t.dueno = persona;
    this.registrar({ e: 'tomar', tarea: tareaId, por: persona });
    return copiaDeTarea(t);
  }

  private exigirDueno(persona: Persona, tareaId: string, tipos: TipoTarea[]): Tarea {
    const t = this.tareas.get(tareaId);
    this.exigir(t, 'TAREA_DESCONOCIDA', tareaId);
    this.exigir(tipos.includes(t.tipo), 'TAREA_DE_OTRO_TIPO', `${tareaId} es ${t.tipo}`);
    this.exigir(t.estado === 'tomada' && t.dueno === persona, 'TAREA_NO_ES_TUYA', `${tareaId} no la tomó ${persona}`);
    // `[ICR.13+13.E13]` Quien la tomó y DESPUÉS anotó eso en su conteo ya no la hace (la regla 5 lo revisa también aquí).
    this.exigir(!this.contoLoDeLaTarea(persona, t) || this.autorizada(persona, t), 'RECONTADOR_YA_LO_CONTO', `${persona} contó eso después de tomarla: no lo recuenta (regla 5)`);
    if (t.sku) this.exigir(!this.vistos.has(`${persona}|${t.sku}`), 'RECONTADOR_VIO_EL_TEORICO', `${persona} vio el teórico de ${t.sku}`);
    return t;
  }

  // ── `[ICR.13+13.E14]` La excepción a la regla 5 ──────────────────────────────────────────────────────────────
  /*
    ⭐ Edgar, 2026-12-08: «será la misma gente; que se pueda recontar pero no en el que contaron ellos. Si no existe más
    gente disponible, hacer la excepción» y «yo autorizo la excepción». Cuando NADIE con el papel puede tomar una tarea
    sin romper la regla 5, el supervisor del folio (o el capitán) autoriza, tarea por tarea, a una persona que la contó.
    ⛔ Nunca es automática, nunca a sí mismo, nunca levanta la regla 6 (quien vio el teórico sigue fuera), y queda en la
    bitácora (`excepcion_regla5`) y en el acta (`excepciones_regla5`).
    ⚠️ «Alguien más puede» se mide con los papeles del folio, no con quién está libre ahora: un contador que sigue
    contando cuenta como disponible (le tocará al terminar). La excepción es el último recurso, no un atajo.
  */

  /** ¿La regla 5 le niega la tarea (la contó al nacer la tarea, o después)? */
  private regla5Niega(persona: Persona, t: Tarea): boolean {
    return t.excluidos.includes(persona) || this.contoLoDeLaTarea(persona, t);
  }

  private autorizada(persona: Persona, t: Tarea): boolean {
    return t.autorizados?.includes(persona) ?? false;
  }

  /** Quiénes tienen el papel para la tarea: el tercer conteo, los supervisores; lo demás, los recontadores. */
  private papelPara(t: Tarea): readonly Persona[] {
    return t.tipo === 'tercer_conteo' ? this.cfg.supervisores : this.cfg.recontadores;
  }

  private vioElTeorico(persona: Persona, t: Tarea): boolean {
    return t.sku !== undefined && this.vistos.has(`${persona}|${t.sku}`);
  }

  /** Quiénes pueden tomar la tarea SIN excepción (papel, regla 5 y regla 6). Vacío con la tarea pendiente = atorada. */
  quienesPuedenTomar(tareaId: string): Persona[] {
    const t = this.tareas.get(tareaId);
    if (!t || t.estado !== 'pendiente') return [];
    return this.papelPara(t).filter((p) => !this.regla5Niega(p, t) && !this.vioElTeorico(p, t));
  }

  /** A quiénes se les puede autorizar la excepción: la tarea está atorada y la regla 5 es lo ÚNICO que se la niega. */
  candidatosDeExcepcion(tareaId: string): Persona[] {
    const t = this.tareas.get(tareaId);
    if (!t || t.estado !== 'pendiente' || this.quienesPuedenTomar(tareaId).length) return [];
    return this.papelPara(t).filter((p) => this.regla5Niega(p, t) && !this.vioElTeorico(p, t) && !this.autorizada(p, t));
  }

  /** El supervisor del folio (o el capitán) `por` autoriza a `persona`, que contó eso, a hacer la tarea. Sólo si nadie más puede. */
  autorizarExcepcion(tareaId: string, persona: Persona, por: Persona, motivo: string, en: number): void {
    const t = this.tareas.get(tareaId);
    this.exigir(t, 'TAREA_DESCONOCIDA', tareaId);
    this.exigir(t.estado === 'pendiente', 'TAREA_NO_PENDIENTE', `${tareaId} está ${t.estado}`);
    this.exigir(this.cfg.supervisores.includes(por) || (!!this.cfg.capitan && this.cfg.capitan === por), 'NO_PUEDE_AUTORIZAR', `${por} no es supervisor ni capitán del folio`);
    this.exigir(por !== persona, 'EXCEPCION_A_SI_MISMO', `${por} no puede autorizarse a sí mismo`);
    this.exigir(motivo.trim().length >= 3, 'MOTIVO_REQUERIDO', 'la excepción lleva su motivo');
    if (t.tipo === 'tercer_conteo') this.exigir(this.cfg.supervisores.includes(persona), 'NO_ES_SUPERVISOR', persona);
    else this.exigir(this.cfg.recontadores.includes(persona), 'NO_ES_RECONTADOR', persona);
    this.exigir(!this.vioElTeorico(persona, t), 'RECONTADOR_VIO_EL_TEORICO', `${persona} vio el teórico de ${t.sku}: la regla 6 no tiene excepción`);
    this.exigir(this.regla5Niega(persona, t), 'NO_HACE_FALTA_EXCEPCION', `${persona} no contó eso: la toma sin excepción`);
    this.exigir(!this.autorizada(persona, t), 'EXCEPCION_YA_AUTORIZADA', `${persona} ya tiene la excepción para ${tareaId}`);
    const libres = this.quienesPuedenTomar(tareaId);
    this.exigir(!libres.length, 'HAY_QUIEN_LA_HAGA', `${libres.length} persona(s) pueden hacerla sin excepción`);
    this.aplicarExcepcion(t, persona, por, motivo.trim(), en);
  }

  /**
   * La excepción que la base ya registró (repetición). ⚠️ No vuelve a medir si había alguien más ni los papeles: la
   * reconstrucción lee los papeles de HOY, y un recontador agregado después tumbaría una excepción bien dada. Eso lo
   * midió el servidor al autorizarla (`autorizarExcepcion`, con el folio bloqueado).
   */
  hechoExcepcion(tareaId: string, persona: Persona, por: Persona, motivo: string, en: number): void {
    const t = this.tareas.get(tareaId);
    this.exigir(t, 'TAREA_DESCONOCIDA', tareaId);
    this.exigir(t.estado === 'pendiente', 'TAREA_NO_PENDIENTE', `${tareaId} está ${t.estado}`);
    this.exigir(por !== persona, 'EXCEPCION_A_SI_MISMO', `${por} no puede autorizarse a sí mismo`);
    this.exigir(motivo.trim().length >= 3, 'MOTIVO_REQUERIDO', 'la excepción lleva su motivo');
    this.exigir(!this.autorizada(persona, t), 'EXCEPCION_YA_AUTORIZADA', `${persona} ya tiene la excepción para ${tareaId}`);
    this.aplicarExcepcion(t, persona, por, motivo.trim(), en);
  }

  private aplicarExcepcion(t: Tarea, persona: Persona, por: Persona, motivo: string, en: number) {
    t.autorizados = [...(t.autorizados ?? []), persona];
    this.excepciones.push({ tarea: t.id, tipo: t.tipo, llave: llaveDeTarea(t), persona, por, motivo, en });
    this.registrar({ e: 'excepcion_regla5', tarea: t.id, persona, por, motivo, en });
  }

  /** Las excepciones a la regla 5 que se autorizaron, en orden. */
  excepcionesRegla5(): ExcepcionRegla5[] {
    return this.excepciones.map((x) => ({ ...x }));
  }

  /** Recuento ciego: dirigido y tercer conteo (producto), o muestra/escalamiento/anaquel/recuento completo (renglón). */
  recontar(persona: Persona, tareaId: string, cantidad: number, en: number): void {
    // `[ICR.UM.1]` El motor no sabe de unidades: si la unidad lleva decimales ya lo decidió el servicio, con la tabla.
    this.exigir(Number.isFinite(cantidad) && cantidad >= 0, 'CANTIDAD_INVALIDA', String(cantidad));
    const t = this.exigirDueno(persona, tareaId, ['dirigido', 'tercer_conteo', 'muestra', 'escalamiento', 'anaquel', 'recuento_completo', 'diferencia']);
    t.estado = 'hecha';
    if (t.sku !== undefined) this.sucios.add(t.sku);
    this.registrar({ e: 'recuento', tarea: tareaId, por: persona, cantidad });
    if (t.tipo === 'dirigido' || t.tipo === 'tercer_conteo') this.decidirProducto(t, cantidad);
    else if (t.tipo === 'diferencia') this.revisarDiferencia(t, cantidad);
    else this.revisarRenglon(t, cantidad, en);
    this.repartir();
  }

  /**
   * ⭐ `[ICR.RD13]` (Edgar, 2026-12-21) El reconteo de una ubicación en una unidad cuya equivalencia no se conoce
   * («2 paquetes» de un producto que Kepler lleva en cajas sin factor verificado). No hay número que comparar con lo
   * contado ni con Kepler: la tarea queda hecha, el producto pasa a Prevención (queda con lo de Kepler, D35) y sus
   * otros reconteos pendientes se cancelan, porque ya no deciden nada. No cuenta para la calidad de nadie (D32): no se
   * puede decir si coincidió. Sólo en el conteo y reconteo de diferencias: en el flujo de La Piedad no hay Prevención.
   */
  recontarSinEquivalencia(persona: Persona, tareaId: string, unidad: string, en: number): void {
    this.exigir(this.flujo, 'NO_APLICA_AL_FLUJO', `${this.cfg.folio}: sólo el conteo y reconteo de diferencias manda a Prevención`);
    this.exigir(typeof unidad === 'string' && unidad.trim().length > 0, 'UNIDAD_REQUERIDA', 'el reconteo sin equivalencia dice en qué unidad se contó');
    const t = this.exigirDueno(persona, tareaId, ['diferencia']);
    t.estado = 'hecha';
    const sku = t.sku!;
    this.sucios.add(sku);
    this.registrar({ e: 'recuento_sin_equivalencia', tarea: tareaId, por: persona, unidad: unidad.trim(), en });
    this.sinEquivalencia.add(sku);
    for (const o of this.tPorSku.get(sku) ?? []) {
      if (o.tipo !== 'diferencia' || (o.estado !== 'pendiente' && o.estado !== 'tomada')) continue;
      o.estado = 'cancelada';
      this.registrar({ e: 'cancelar_tarea', tarea: o.id, motivo: 'se recontó en una unidad sin equivalencia: pasa a Prevención' });
    }
    this.aPrevencion(sku, 'sin_equivalencia', null);
    this.repartir();
  }

  private decidirProducto(t: Tarea, cantidad: number) {
    const sku = t.sku!;
    const y = this.cfg.kepler[sku] ?? 0;
    if (t.tipo === 'dirigido') {
      const x = this.contado(sku);
      this.recuentoDirigido.set(sku, { x, z: cantidad });
      const d = tresTestigos(x, cantidad, y, null, this.p);
      if (d.tipo === 'decidido') this.resueltos.set(sku, { valor: d.valor, por: d.por });
      else {
        const excl = new Set([...t.excluidos, t.dueno!]);
        this.nuevaTarea({ tipo: 'tercer_conteo', sku, excluidos: [...excl].sort() });
      }
      return;
    }
    const prev = this.recuentoDirigido.get(sku)!;
    const d = tresTestigos(prev.x, prev.z, y, cantidad, this.p);
    if (d.tipo === 'decidido') this.resueltos.set(sku, { valor: d.valor, por: d.por });
  }

  /**
   * `[ICR.RD1]` (D32) El reconteo de una ubicación: lo que dice de quien la contó (acertó si cae en la tolerancia de lo
   * que anotó) y, cuando ya no queda ninguna ubicación del producto por recontar, la decisión del producto.
   */
  private revisarDiferencia(t: Tarea, cantidad: number) {
    const r = this.renglones.get(t.renglon!)!;
    const acierto = !esError(r.capturado, cantidad, this.p);
    this.ubicacionesRecontadas++;
    if (acierto) this.ubicacionesQueCoinciden++;
    for (const c of r.contadores) {
      const q = this.calidad.get(c) ?? { revisados: 0, aciertos: 0 };
      q.revisados++;
      if (acierto) q.aciertos++;
      this.calidad.set(c, q);
    }
    r.revisado = cantidad;
    if (!this.tareaAbierta(['diferencia'], r.sku)) this.decidirDiferencia(r.sku);
  }

  /**
   * `[ICR.RD1]` (D33) La hora de corte. Con todo contado, el supervisor (o el capitán) corta: los reconteos que no se
   * hicieron se cancelan con su motivo y sus productos pasan a Prevención; desde ahí no nace ningún reconteo más.
   */
  cortarReconteo(por: Persona, en: number): void {
    const no = this.porQueNoCorta(por);
    if (no) throw new Rechazo(no, `${this.cfg.folio}: ${POR_QUE_NO_CORTA[no]}`);
    this.registrar({ e: 'cortar_reconteo', por, en });
    this.aplicarCorte();
  }

  /**
   * `[ICR.RD3b]` Si `por` puede dar la hora de corte; si no, el código con que `cortarReconteo` la rechaza. Una sola
   * regla para la acción y para la pantalla que ofrece el botón.
   */
  porQueNoCorta(por: Persona): NoCorta | null {
    if (!this.flujo) return 'NO_ES_FLUJO_DE_DIFERENCIAS';
    if (!(this.cfg.supervisores.includes(por) || (!!this.cfg.capitan && this.cfg.capitan === por))) return 'NO_PUEDE_CORTAR';
    // Sin anaqueles en el croquis (la cola aún no se siembra) no hay «todo contado»: cortar ahí mandaría a Prevención
    // lo que nadie ha contado.
    if (!this.anaqueles.size || !this.todoCerrado()) return 'ANAQUELES_ABIERTOS';
    if (this.cortado) return 'YA_SE_CORTO';
    return null;
  }

  /** `[ICR.RD3b]` El folio sigue el conteo y reconteo de diferencias (`flujo_diferencias` = 1). */
  esDeDiferencias(): boolean {
    return this.flujo;
  }

  /** `[ICR.RD1]` El corte que la base ya registró (repetición). */
  hechoCorte(por: Persona, en: number): void {
    this.exigir(this.flujo && !this.cortado, 'CORTE_INVALIDO', `${this.cfg.folio}`);
    this.registrar({ e: 'cortar_reconteo', por, en });
    this.aplicarCorte();
  }

  private aplicarCorte() {
    this.cortado = true;
    const skus = new Set<Sku>();
    for (const t of this.tareas.values()) {
      if (t.tipo !== 'diferencia' || (t.estado !== 'pendiente' && t.estado !== 'tomada')) continue;
      t.estado = 'cancelada';
      skus.add(t.sku!);
      this.registrar({ e: 'cancelar_tarea', tarea: t.id, motivo: 'hora de corte: pasa a Prevención' });
    }
    for (const sku of [...skus].sort()) this.aPrevencion(sku, 'corte', null);
  }

  private revisarRenglon(t: Tarea, cantidad: number, en: number) {
    const r = this.renglones.get(t.renglon!)!;
    const capturado = r.capturado;
    const error = esError(capturado, cantidad, this.p);
    r.revisado = cantidad;
    this.sucios.add(r.sku);
    if (error) this.erroresAnaquel.set(r.anaquel, (this.erroresAnaquel.get(r.anaquel) ?? 0) + 1);
    if (t.tipo === 'muestra') this.avanzarMuestra(t.de!, t.ronda!, error, en);
    this.revisarAnaquel(r.anaquel);
  }

  private avanzarMuestra(persona: Persona, ronda: 1 | 2, error: boolean, en: number) {
    const m = this.muestras.get(persona)!;
    if (m.veredicto !== 'en_curso') return;
    m.revisados_sorteo++;
    if (!error) m.aciertos_sorteo++;
    else m.errores++;
    const deRonda = (this.tMuestraDe.get(persona) ?? []).filter((t) => t.ronda === ronda);
    const v = veredictoMuestra(
      {
        renglones: this.rPorPersona.get(persona)?.length ?? 0,
        ronda,
        revisados_en_ronda: deRonda.filter((t) => t.estado === 'hecha').length,
        sorteados_en_ronda: deRonda.length,
        errores_total: m.errores,
      },
      this.p,
    );
    let final = v;
    if (v === 'segunda_ronda') {
      m.ronda = 2;
      this.sortearRonda(persona, 2, en);
      // `[ICR.13+13.RC]` Quien contó 13 renglones o menos ya tuvo TODO revisado en la primera ronda: la segunda no
      // tiene qué sortear y nadie la cerraría (el folio esperaría para siempre). Un error y nada más que revisar = aprobado.
      // Antes no pasaba: esa persona iba siempre a recuento completo.
      if ((this.tMuestraDe.get(persona) ?? []).some((t) => t.ronda === 2)) return;
      final = 'aprobado';
    }
    if (final === 'aprobado' || final === 'escalado') {
      const v = final;
      m.veredicto = v;
      // `[ICR.PB.4]` La muestra de quien preconteó no dice nada del arranque del día: no entra al alto temprano.
      if (!(this.cfg.precontadores ?? []).includes(persona)) this.veredictosEnOrden.push(v);
      this.registrar({ e: 'veredicto', persona, veredicto: v });
      if (v === 'escalado') {
        // Se corta en el segundo error: lo que faltaba de la muestra se cancela y TODO lo suyo se recuenta.
        for (const t of this.tMuestraDe.get(persona) ?? []) {
          if (t.estado !== 'hecha' && t.estado !== 'cancelada') {
            t.estado = 'cancelada';
            if (t.sku !== undefined) this.sucios.add(t.sku);
            this.registrar({ e: 'cancelar_tarea', tarea: t.id, motivo: 'segundo error: la persona pasa a recuento completo' });
          }
        }
        for (const r of this.renglonesDe(persona)) {
          if (r.revisado !== null) continue;
          this.nuevaTarea({ tipo: 'escalamiento', renglon: r.llave, anaquel: r.anaquel, sku: r.sku, excluidos: [...r.contadores], de: persona });
        }
      }
      if (!this.altoDisparado && altoTemprano(this.veredictosEnOrden, this.p)) {
        this.altoDisparado = true;
        this.altoHasta = en + this.p.alto_pausa_min;
        this.registrar({ e: 'alto_temprano', hasta: this.altoHasta });
      }
    }
  }

  private revisarAnaquel(anaquel: string) {
    if ((this.erroresAnaquel.get(anaquel) ?? 0) < this.p.errores_para_recontar_anaquel) return;
    const delAnaquel = () => this.tPorAnaquel.get(anaquel) ?? [];
    if (delAnaquel().some((t) => t.tipo === 'anaquel')) return;
    for (const r of [...(this.rPorAnaquel.get(anaquel) ?? [])]) {
      if (r.revisado !== null) continue;
      const yaVa = (this.tPorRenglon.get(r.llave) ?? []).some((t) => t.estado === 'pendiente' || t.estado === 'tomada');
      if (yaVa) continue;
      this.nuevaTarea({ tipo: 'anaquel', renglon: r.llave, anaquel, sku: r.sku, excluidos: [...r.contadores] });
    }
    if (!delAnaquel().some((t) => t.tipo === 'barrido')) {
      this.nuevaTarea({ tipo: 'barrido', anaquel, excluidos: this.quienesContaronAnaquel(anaquel) });
    }
  }

  /** Paso 6: lo que Kepler tiene y nadie encontró lo busca otra persona. Sólo pasa a cero si no aparece. */
  buscar(persona: Persona, tareaId: string, encontrado: number): void {
    this.exigir(Number.isFinite(encontrado) && encontrado >= 0, 'CANTIDAD_INVALIDA', String(encontrado));
    const t = this.exigirDueno(persona, tareaId, ['busqueda']);
    t.estado = 'hecha';
    this.sucios.add(t.sku!);
    this.registrar({ e: 'busqueda', tarea: tareaId, por: persona, encontrado });
    this.resueltos.set(t.sku!, { valor: encontrado, por: encontrado > 0 ? 'busqueda_encontro' : 'busqueda_no_aparece' });
  }

  /** Paso 5: quien barre anota todo lo que ve. Lo que nadie había anotado es error de completitud del anaquel. */
  barrer(persona: Persona, tareaId: string, vistos: { nivel: string; sku: Sku; cantidad: number }[]): void {
    const t = this.exigirDueno(persona, tareaId, ['barrido']);
    const a = this.anaqueles.get(t.anaquel!)!;
    for (const v of vistos) {
      this.exigir(a.niveles.includes(v.nivel), 'NIVEL_DESCONOCIDO', `${t.anaquel}-${v.nivel}`);
      this.exigir(Number.isInteger(v.cantidad) && v.cantidad > 0, 'CANTIDAD_INVALIDA', String(v.cantidad));
    }
    t.estado = 'hecha';
    this.registrar({ e: 'barrido', tarea: tareaId, por: persona, vistos: vistos.map((v) => ({ ...v })) });
    // Lo que el CONTEO anotó en el anaquel, antes de este barrido.
    const anotados = new Set((this.rPorAnaquel.get(t.anaquel!) ?? []).filter((r) => r.sku !== VACIO).map((r) => r.sku));
    // ⛔ `[ICR.13+13.O6.C2]` Lo nuevo de ESTE barrido va aparte: el mismo producto visto en dos niveles cuenta en los dos
    // (antes el segundo nivel se perdía: `anotados.add` lo saltaba). El error de completitud es uno por producto.
    const nuevos = new Set<Sku>();
    for (const v of vistos) {
      if (anotados.has(v.sku)) continue;
      const k = llaveRenglon(t.anaquel!, v.nivel, v.sku);
      const r = this.renglones.get(k) ?? this.nuevoRenglon({ llave: k, anaquel: t.anaquel!, nivel: v.nivel, sku: v.sku, capturado: 0, contadores: new Set<Persona>(), revisado: null, del_barrido: true });
      r.revisado = (r.revisado ?? 0) + v.cantidad;
      this.sucios.add(v.sku);
      if (nuevos.has(v.sku)) continue;
      nuevos.add(v.sku);
      // Apareció en un anaquel donde nadie lo anotó: lo ya decidido del producto deja de valer y se vuelve a repartir.
      if (this.resueltos.delete(v.sku)) this.recuentoDirigido.delete(v.sku);
      this.erroresAnaquel.set(t.anaquel!, (this.erroresAnaquel.get(t.anaquel!) ?? 0) + 1);
    }
    this.revisarAnaquel(t.anaquel!);
    this.repartir();
  }

  // ── Número final, exactitud y acta ───────────────────────────────────────────────────────────

  /** El número final del producto (cálculo del MODELO; la regla 7 lo recalcula por otro camino). */
  final(sku: Sku): number {
    const r = this.resueltos.get(sku);
    return r ? r.valor : this.contado(sku);
  }

  /** `[ICR.13+13.O15]` Quién resolvió el producto y con qué número; `null` si no está resuelto. */
  resolucion(sku: Sku): { valor: number; por: string } | null {
    const r = this.resueltos.get(sku);
    return r ? { valor: r.valor, por: r.por } : null;
  }

  /** `[ICR.13+13.O15]` Los productos que el modelo conoce (los del teórico y los capturados), ordenados. */
  productos(): readonly Sku[] {
    return this.skus();
  }

  finales(): Record<Sku, number> {
    const out: Record<Sku, number> = {};
    for (const s of this.skus()) out[s] = this.final(s);
    return out;
  }

  private verificado(sku: Sku): boolean {
    if (this.prevencion.has(sku)) return false;
    if (this.resueltos.has(sku)) return true;
    const suyos = this.rPorSku.get(sku) ?? [];
    return suyos.length > 0 && suyos.every((r) => r.revisado !== null);
  }

  exactitud(): EstadoActa['exactitud'] {
    if (this.flujo) return this.exactitudDiferencias();
    let verificados = 0;
    let sinVerificar = 0;
    for (const sku of this.skus()) {
      const y = this.cfg.kepler[sku] ?? 0;
      if (y <= 0 && this.contado(sku) === 0 && !this.resueltos.has(sku)) continue; // cero solo: fuera del universo
      if (this.verificado(sku)) verificados++;
      else sinVerificar++;
    }
    let aciertos = 0;
    let revisados = 0;
    for (const m of this.muestras.values()) {
      aciertos += m.aciertos_sorteo;
      revisados += m.revisados_sorteo;
    }
    const universo = verificados + sinVerificar;
    if (universo === 0) return { medida: false, inferior: null, verificados, sin_verificar: sinVerificar, universo, muestra: { aciertos, revisados } };
    if (sinVerificar === 0) return { medida: true, inferior: 1, verificados, sin_verificar: 0, universo, muestra: { aciertos, revisados } };
    const w = intervaloWilson(aciertos, revisados);
    if (!w.medido) return { medida: false, inferior: null, verificados, sin_verificar: sinVerificar, universo, muestra: { aciertos, revisados } };
    return { medida: true, inferior: (verificados + sinVerificar * w.inferior) / universo, verificados, sin_verificar: sinVerificar, universo, muestra: { aciertos, revisados } };
  }

  /** `[ICR.RD1]` Lo que pasó a Prevención, ordenado por producto. */
  enPrevencion(): ProductoEnPrevencion[] {
    return [...this.prevencion.values()].sort((a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0)).map((x) => ({ ...x }));
  }

  /** `[ICR.RD1]` (D32) La calidad del conteo por persona, sacada de los reconteos de diferencias. */
  calidadPorContador(): CalidadDelContador[] {
    return [...this.calidad].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([persona, q]) => ({ persona, ...q }));
  }

  /**
   * `[ICR.RD1]` La exactitud del flujo de diferencias, MEDIDA sin muestra: cada producto del universo está verificado si
   * dos testigos coinciden — el conteo con Kepler, o el reconteo con uno de los dos —; lo de Prevención no lo está.
   * `muestra` lleva aquí los reconteos de ubicación (aciertos de quien contó / recontadas): la calidad del conteo.
   */
  private exactitudDiferencias(): EstadoActa['exactitud'] {
    let verificados = 0;
    let sinVerificar = 0;
    for (const sku of this.skus()) {
      const y = this.cfg.kepler[sku] ?? 0;
      if (y <= 0 && this.contado(sku) === 0 && !this.resueltos.has(sku)) continue; // cero solo: fuera del universo
      const c = this.cajon(sku);
      // Con una ubicación todavía por recontar, el producto no está verificado aunque la suma parcial ya cuadre.
      if (!this.prevencion.has(sku) && !this.tareaAbierta(['diferencia'], sku) && (c === 'resuelto' || c === 'aceptado' || c === 'cero_solo')) verificados++;
      else sinVerificar++;
    }
    const aciertos = this.ubicacionesQueCoinciden;
    const revisados = this.ubicacionesRecontadas;
    const universo = verificados + sinVerificar;
    const medida = this.anaqueles.size > 0 && universo > 0 && this.todoCerrado();
    return { medida, inferior: medida ? verificados / universo : null, verificados, sin_verificar: sinVerificar, universo, muestra: { aciertos, revisados } };
  }

  /**
   * `[ICR.RD1]` El acta del flujo de diferencias: todo contado y el recuento terminado o cerrado.
   * ⭐ `[ICR.RD14]` (Edgar, 2026-12-24) *«quítalo como obligación y sólo hagámoslo como reporte de exactitud»*: la
   * tercera dice la exactitud y no la compara con ninguna meta. Lo que pasó a Prevención ya siguió su camino.
   * ⛔ Sin anaqueles en la cola nadie ha contado: «cero abiertos» no es «todos cerrados». La meta tapaba ese hueco.
   */
  private actaDiferencias(): EstadoActa {
    const empezo = this.anaqueles.size > 0;
    const abiertos = [...this.anaqueles].filter(([, a]) => !a.cerrado).map(([id]) => id);
    const sellos = [...(this.cfg.sellosPendientes ?? [])];
    const vivas = this.pendientes().filter((t) => t.tipo === 'diferencia');
    const enEspera = this.skus().filter((s) => this.cajon(s) === 'espera');
    const ex = this.exactitudDiferencias();
    const condiciones: CondicionActa[] = [
      {
        numero: 1,
        nombre: 'Todos los anaqueles cerrados',
        medida: true,
        cumple: empezo && abiertos.length === 0 && sellos.length === 0,
        detalle: [empezo ? '' : 'nadie ha empezado a contar', abiertos.length ? `abiertos: ${abiertos.join(', ')}` : '', sellos.length ? `sellos sin revisar: ${sellos.length}` : ''].filter(Boolean).join(' · ') || 'todos cerrados',
      },
      {
        numero: 2,
        nombre: 'Recuento de diferencias terminado o cerrado',
        medida: empezo && abiertos.length === 0,
        cumple: empezo && abiertos.length === 0 && vivas.length === 0 && enEspera.length === 0,
        detalle: !empezo ? 'nadie ha empezado a contar' : abiertos.length ? 'no se puede medir con anaqueles abiertos' : `${vivas.length} ubicaciones por recontar, ${enEspera.length} productos en espera, ${this.prevencion.size} productos a Prevención`,
      },
      {
        numero: 3,
        nombre: 'Exactitud del inventario',
        medida: ex.medida,
        cumple: ex.medida,
        detalle: ex.medida
          ? `${(ex.inferior! * 100).toFixed(1)} %: ${ex.verificados} de ${ex.universo} productos con conteo y Kepler iguales, o confirmados por el recuento`
          : 'no medida: falta contar',
        informativa: true,
      },
    ];
    return { cumple: condiciones.every((c) => c.medida && c.cumple), condiciones, exactitud: ex, excepciones_regla5: this.excepcionesRegla5() };
  }

  /** Paso 8: las cinco condiciones. ⛔ «Cumple» sólo si las cinco están MEDIDAS y cumplidas (regla 8). */
  acta(): EstadoActa {
    if (this.flujo) return this.actaDiferencias();
    const abiertos = [...this.anaqueles].filter(([, a]) => !a.cerrado).map(([id]) => id);
    const sellos = [...(this.cfg.sellosPendientes ?? [])];
    const pend = this.pendientes();
    const deProducto = pend.filter((t) => t.tipo === 'dirigido' || t.tipo === 'tercer_conteo' || t.tipo === 'busqueda');
    const enEspera = this.skus().filter((s) => this.cajon(s) === 'espera');
    const ex = this.exactitud();
    const conRenglones = this.cfg.contadores.filter((c) => (this.rPorPersona.get(c)?.length ?? 0) > 0);
    const sinVeredicto = conRenglones.filter((c) => {
      const m = this.muestras.get(c);
      return !m || m.veredicto === 'en_curso';
    });
    const deEscalados = pend.filter((t) => t.tipo === 'escalamiento' || t.tipo === 'recuento_completo' || t.tipo === 'anaquel');
    const barridos = [...this.tareas.values()].filter((t) => t.tipo === 'barrido');
    const condiciones: CondicionActa[] = [
      {
        numero: 1,
        nombre: 'Todos los anaqueles cerrados',
        medida: true,
        cumple: abiertos.length === 0 && sellos.length === 0,
        detalle: [abiertos.length ? `abiertos: ${abiertos.join(', ')}` : '', sellos.length ? `sellos sin revisar: ${sellos.length}` : ''].filter(Boolean).join(' · ') || 'todos cerrados',
      },
      {
        numero: 2,
        nombre: 'Recuentos, búsquedas y terceros conteos resueltos',
        medida: abiertos.length === 0,
        cumple: abiertos.length === 0 && deProducto.length === 0 && enEspera.length === 0,
        detalle: abiertos.length ? 'no se puede medir con anaqueles abiertos' : `${deProducto.length} recuentos de producto por hacer, ${enEspera.length} productos en espera`,
      },
      {
        numero: 3,
        nombre: `Exactitud del inventario, límite inferior ≥ ${(this.p.meta_exactitud * 100).toFixed(0)} %`,
        medida: ex.medida,
        cumple: ex.medida && ex.inferior !== null && ex.inferior >= this.p.meta_exactitud,
        detalle: ex.medida ? `límite inferior ${(ex.inferior! * 100).toFixed(1)} %` : 'sin muestra revisada: no medida',
      },
      {
        numero: 4,
        nombre: 'Nadie escalado con recuento pendiente',
        medida: sinVeredicto.length === 0,
        cumple: sinVeredicto.length === 0 && deEscalados.length === 0,
        detalle: sinVeredicto.length ? `sin veredicto de muestra: ${sinVeredicto.join(', ')}` : `${deEscalados.length} recuentos de escalados pendientes`,
      },
      {
        numero: 5,
        nombre: 'Barrido hecho',
        medida: abiertos.length === 0 && barridos.length > 0,
        cumple: abiertos.length === 0 && barridos.length > 0 && barridos.every((t) => t.estado === 'hecha'),
        detalle: `${barridos.filter((t) => t.estado === 'hecha').length} de ${barridos.length} barridos hechos`,
      },
    ];
    return { cumple: condiciones.every((c) => c.medida && c.cumple), condiciones, exactitud: ex, excepciones_regla5: this.excepcionesRegla5() };
  }

  /** Firma del acta: sólo el firmante; sin cumplir, sólo con motivo (y queda marcado). */
  firmar(persona: Persona, opciones: { motivo?: string } = {}): EstadoActa {
    this.exigir(persona === this.cfg.firmante, 'NO_ES_FIRMANTE', persona);
    this.exigir(!this.firmado, 'FOLIO_FIRMADO', 'el acta ya se firmó');
    const a = this.acta();
    const motivo = (opciones.motivo ?? '').trim();
    if (!a.cumple) this.exigir(motivo.length >= 10, 'ACTA_NO_CUMPLE', a.condiciones.filter((c) => !c.medida || !c.cumple).map((c) => `${c.numero}·${c.nombre}`).join('; '));
    this.firmado = true;
    this.registrar({ e: 'firmar', por: persona, cumple: a.cumple, forzada_motivo: a.cumple ? null : motivo, exactitud_inferior: a.exactitud.inferior });
    return a;
  }
}
