/**
 * ⭐⭐ `[ICR.13+13.O4]` **El simulador de piso: el 13+13 de punta a punta contra los SERVICIOS REALES.**
 *
 * Arma un almacén con su verdad (`piso.ts`), lo da de alta en una base desechable, abre un folio 13+13 por el
 * mismo camino que la pantalla y pone a trabajar a la gente con los métodos que llaman los controladores y el
 * payload de la pantalla:
 *
 *   contadores    «Dame el siguiente» → capturar nivel por nivel → «Terminé» (con los niveles vacíos) → …
 *   recontadores  «Recontar»: siguiente → hacer (dirigido, muestra, escalamiento, anaquel, barrido, búsqueda)
 *   supervisores  el tercer conteo, por la misma ruta
 *
 * Decisiones (especificación del 13+13, §10 «O4 · diseño»):
 *  S1 · cada acción es UNA transacción confirmada, abierta por el `TenantKnexService` real (la base guarda la
 *       hora en que empieza la transacción: en una sola, todo empata y el motor reconstruye en otro orden);
 *  S2 · corre en una base desechable (`base-desechable.arnes-it.ts`), que se borra al terminar;
 *  S3 · ningún identificador sale al azar: los del almacén salen de la semilla y los del sistema de una secuencia;
 *  S4 · la gente actúa por turnos fijos; en cada turno cada persona hace UNA cosa;
 *  S5 · quien recuenta contesta con lo que la TAREA le dice (código de anaquel, de nivel, SKU) contra la verdad;
 *  S6 · la pausa del alto temprano dura `turnosDePausa` turnos; después el simulador adelanta el reloj;
 *  S7 · el veredicto se lee de la BASE: el folio se reconstruye con la función del motor (`reconstruir13`).
 *
 * ⚠️ Lo que NO se ejerce (declarado): los guards de las rutas y RLS (se llama al servicio con la sesión de cada
 * persona, como superusuario), dos acciones a la vez, el teléfono sin red, la firma del acta y el ajuste en Kepler.
 * ⛔ No es código de producción: sólo lo importan specs `*.it.spec.ts`.
 */
import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import { generadorConSemilla, TenantKnexService } from '@megadulces/platform-core';
import { InventoryCountService } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { capturasVivasConNivel } from '../niveles-del-rack';
import { fijarEscenario } from './base-desechable.arnes-it';
import { verificarReglas, type Violacion } from './invariantes';
import { VACIO, type EstadoActa, type Persona, type Sku } from './modelo';
import type { Almacen, Conducta, ConductaDeRecuento } from './piso';
import { diagnosticar13, reconstruir13 } from './reconciliador';
import { Recuento13Service, PRODUCTO_FUERA_DEL_FOLIO, type Estado13, type HacerRecuento13Dto, type TareaCiega13 } from './recuento13.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const TENANT = '00000000-0000-0000-0000-00000000d01c';
/** Anaqueles por pasillo al dar de alta el almacén (TA01…TA05, TB01…). */
const POR_PASILLO = 5;
const UUID_EN_TEXTO = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const PAR_DE_UUIDS = new RegExp(`(${UUID_EN_TEXTO.source})[|-](${UUID_EN_TEXTO.source})`, 'gi');
/** Las reglas que SÍ se pueden revisar sobre la bitácora reconstruida (la 1 se mide con los envíos; la 3 y la 4, en la base). */
const REGLAS_DE_LA_RECONSTRUCCION: ReadonlySet<Violacion['regla']> = new Set<Violacion['regla']>([2, 5, 6, 7, 8]);
const msDe = (v: Date | string) => (v instanceof Date ? v.getTime() : new Date(v).getTime());

export const codigoDeAnaquel = (i: number) => `T${String.fromCharCode(65 + Math.floor(i / POR_PASILLO))}${String((i % POR_PASILLO) + 1).padStart(2, '0')}`;

/** Un uuid que sale del texto (S3): el mismo texto da el mismo id en cada corrida. */
export function uuidDe(texto: string): string {
  const h = createHash('md5').update(texto).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface Escenario {
  /** Nombre del escenario (K1, K2…). Con la semilla, decide todos los identificadores. */
  id: string;
  semilla: string;
  almacen: Almacen;
  contadores: number;
  recontadores: number;
  /** 1 si falta. */
  supervisores?: number;
  conducta?: Conducta;
  recuento?: ConductaDeRecuento;
  /** Quién va más despacio: actúa sólo cada N turnos (1 si falta). Rompe el paso parejo de los turnos. */
  lentos?: Record<Persona, number>;
  /** Cuántos turnos dura la pausa del alto temprano en el reloj del simulador (3 si falta). */
  turnosDePausa?: number;
  /** Tope de turnos: si se alcanza, el piso «no terminó» y se dice. */
  maxTurnos?: number;
  /** `[ICR.13+13.O7]` Fallas sembradas a propósito (el catálogo de escenarios). Sin esto, nadie hace nada raro. */
  fallas?: Fallas;
  /**
   * `[ICR.13+13.O8]` Los contadores teclean en CAJAS de N piezas cuando la cantidad es múltiplo de N, declarando
   * las piezas por caja (`[ICR.M44]`): la captura sube como «7 CJA de 10», no como 70. Lo físico es lo mismo, así
   * que el reparto tiene que ser EL MISMO que contando en piezas. Sin esto, todo se teclea en la unidad de Kepler.
   */
  enCajasDe?: number;
  /**
   * `[ICR.R6b]` Lugar (`anaquel|nivel|sku`) → piezas por caja: en ESOS renglones se teclea en cajas declarando las
   * piezas por caja, igual que `enCajasDe` pero renglón por renglón (en La Piedad, el 8-dic, fueron 188 renglones en
   * una unidad distinta de la pieza y el resto en piezas). Manda sobre `enCajasDe`. Si la cantidad no es múltiplo, va
   * en piezas.
   */
  enCajasEn?: Record<string, number>;
  /**
   * `[ICR.13+13.RC]` Desde el 2026-12-07 el recuento completo de quien contó poco lo ORDENA el supervisor (un folio
   * nuevo nace con `recuento_completo_automatico: 0`). Los escenarios y sus respuestas se escribieron con la regla
   * vieja (automática), así que el simulador abre con ella salvo que el escenario pida la nueva con `false`. La regla
   * nueva la prueban `recuento-completo.it.spec.ts`, `modelo.spec.ts` y `plan-b.spec.ts`. ⛔ Deuda con nombre:
   * `[ICR.13+13.RC.2]` pasar las respuestas del catálogo a la regla nueva.
   */
  recuentoCompletoAutomatico?: boolean;
}

/** Lo que mandó un teléfono (regla 1: lo enviado = lo aceptado + lo rechazado con su motivo). */
/**
 * `[ICR.13+13.O7]` **Las fallas que el catálogo siembra.** Cada una vive en un LUGAR (`anaquel|nivel|sku`), en una
 * persona o en una tarea (su llave con nombres), y es función pura del escenario: la cola decide qué anaquel le
 * toca a quién, así que una falla atada al orden no se repetiría (E4).
 *
 * ⛔ Lo que aquí se intenta y el sistema debe FRENAR no es un tropiezo: queda en `intentos`, con el código con el
 * que contestó el servicio (`null` si lo aceptó), y la prueba exige ese código (E5).
 */
export interface Fallas {
  /** Quien cuente este anaquel mira OTRO: teclea, nivel por nivel, lo que hay en el segundo (Yurécuaro F1). */
  anaquelEquivocado?: Record<string, string>;
  /**
   * `[ICR.R6b]` Lugares donde quien cuenta tiene PAQUETES y los declara como CAJAS (Yurécuaro §2, «unidad
   * equivocada»: 19 paquetes de Milky Way anotados como cajas, unas 3,600 piezas de más). Lo tecleado y el factor
   * los pone el escenario (`conducta.fijo` y `enCajasEn`); esto sólo deja el intento, para probar que llegó al piso.
   */
  cajaContraPaquete?: string[];
  /**
   * `[ICR.R6b]` Nivel (`anaquel|nivel`) → productos que quien cuenta ese nivel anota AHÍ aunque no estén ahí, con la
   * cantidad que tiene en su lugar (Yurécuaro §2: «Halls, Clorets y Trident en su anaquel y otra vez en otro», 84).
   */
  tambienEn?: Record<string, { sku: string; cantidad: number }[]>;
  /** Lugar → cuántas veces MÁS se captura, cada una como captura nueva (captura doble: Yurécuaro F2 y F3). */
  repetidas?: Record<string, number>;
  /** Lugar → cuántas veces más el teléfono REENVÍA la misma captura (el mismo `scan_uuid`: un reintento de red). */
  reenviadas?: Record<string, number>;
  /** Lugares cuya captura se queda en el teléfono y sube DESPUÉS de cerrar el anaquel (Yurécuaro F7, G7). */
  tardias?: string[];
  /** Anaqueles donde quien cierra intenta «Terminé» SIN declarar sus niveles vacíos, antes de hacerlo bien. */
  cierraConHueco?: string[];
  /** Contador → cuántos niveles cuenta antes de irse con el anaquel tomado. */
  seVa?: Record<Persona, number>;
  /** Turnos que el supervisor espera para soltar el anaquel de quien se fue. Si falta, nadie lo suelta. */
  supervisorSueltaAnaquelTras?: number;
  /** Contadores que, mientras cuentan lo suyo, intentan capturar en el anaquel que tiene OTRA persona. */
  seMeteEnOtro?: Persona[];
  /** Recontador → se va con su N-ésima tarea tomada: ni la hace ni la suelta. */
  recontadorSeVa?: Record<Persona, number>;
  /** Turnos que el supervisor espera para soltar la tarea de quien se fue. Si falta, nadie la suelta. */
  supervisorSueltaTareaTras?: number;
  /** Llaves de tarea cuyo recuento el teléfono manda DOS veces (`'*'` = todas). */
  recuentoReenviado?: string[];
  /** Llaves de tarea que otra persona intenta hacer mientras alguien la trae tomada (`'*'` = todas). */
  otroIntenta?: string[];
  /** El motor falla UNA vez: al escribir su primera tanda de tareas, o la que sale al cerrar el último anaquel. */
  motorFalla?: 'primera_tanda' | 'ultimo_cierre';
  /** Contadores que se intenta dar de alta también como recontadores, al armar el equipo. */
  contadorComoRecontador?: Persona[];
  /**
   * Quien retoma un anaquel que otro dejó a medias NO mira la tira de niveles y recuenta todo. Sin esta falla el
   * simulador hace lo que la pantalla enseña: los niveles «contado» no se vuelven a contar (§4.6).
   */
  recuentaLoYaContado?: boolean;
  /**
   * ⭐ `[ICR.R2d]` (D16) El teléfono nuevo: un 0 se dice con «No hay». Cada captura en 0 viaja con `none_found`, y
   * cada recuento que contesta 0 (cantidad o encontrado) manda sólo la marca. Lo que se teclea no cambia.
   */
  noHayConBoton?: boolean;
}

/** Algo que el escenario INTENTÓ a propósito y cómo contestó el servicio. `codigo` es `null` si lo aceptó. */
export interface Intento {
  turno: number;
  por: Persona;
  /** Con nombres: `captura tardía|A001|1|P00003`, `cerrar con hueco|A002`, `hacer la tarea de r1|dirigido|P00007`… */
  que: string;
  status: number | null;
  codigo: string | null;
  mensaje: string | null;
  /** Lo que el servicio dijo al aceptar (p. ej. `duplicate`), si importa. */
  detalle?: string;
}

export interface Envio {
  scan_uuid: string;
  por: Persona;
  anaquel: string;
  nivel: string;
  sku: Sku;
  cantidad: number;
  rechazo: { codigo: string; mensaje: string } | null;
}

export interface TareaLeida {
  /** `dirigido|P00001`, `muestra|A001|1|P00001`, `barrido|A001`, `barrido_hallazgo|A001|1|P00001`. */
  llave: string;
  tipo: string;
  estado: string | null;
  por: Persona | null;
  cantidad: number | null;
  ronda: number | null;
  de: Persona | null;
  motivo: string | null;
}

/** Con qué se vuelve a leer la base (para romperla a propósito y ver que el veredicto cambia). */
export interface ContextoDelPiso {
  folio: string;
  usuario: Record<Persona, string>;
  /** sku del modelo → `catalog.products.id`. */
  productoDe: Record<Sku, string>;
  /** `anaquel|nivel` → `warehouse_bins.id`. */
  nivelDe: Record<string, string>;
  /** anaquel → su `aisle_id`. */
  anaquelDe: Record<string, string>;
  prefijoSku: string;
  envios: Envio[];
}

export interface Lectura {
  finales: Record<Sku, number>;
  /** Renglones del folio cuyo producto no es del escenario (no debería haber). */
  ajenos: string[];
  acta: EstadoActa;
  veredictos: Record<Persona, { ronda: 1 | 2; errores: number; veredicto: string }>;
  tareas: TareaLeida[];
  capturas: string[];
  /** `[ICR.R2d]` Lo que quedó marcado «No hay» en la base: `captura|A001|2|P00010` y `busqueda|P00007`. */
  no_hay: string[];
  vacios: string[];
  cierres: string[];
  terminos: string[];
  pausado: boolean;
  salud: {
    motor: { faltan: string[]; sobran: string[] };
    inconsistencias: string[];
    no_modelado: string[];
    no_cuadran: string[];
    /** Reglas 2, 5, 6, 7 y 8, sobre la bitácora que el motor reconstruye de la base. */
    violaciones: Violacion[];
    /**
     * Reglas 3 y 4, medidas en la BASE por un camino propio. La bitácora reconstruida no sirve para éstas: el
     * conteo entra al modelo como hechos, sin dueños de nivel ni «terminé el nivel» (`repeticion.ts`).
     */
    reglas3y4: Violacion[];
    /** Regla 1, con lo que el simulador mandó: lo que no está ni aceptado ni rechazado, o lo que está de más. */
    regla1: string[];
    vivas: string[];
    sin_terminar: Persona[];
  };
}

export interface ResultadoDelPiso extends Lectura {
  escenario: string;
  contexto: ContextoDelPiso;
  verdad: Record<Sku, number>;
  kepler: Record<Sku, number>;
  /** Todo lo que pasó, en orden y con nombres: `turno|persona|acción → resultado`. */
  guion: string[];
  /** Llamadas a un servicio que fallaron sin que el guion lo esperara. Un escenario sano no tiene. */
  tropiezos: string[];
  /** Lo que los servicios registraron como error (p. ej. el motor que no pudo correr: NO MEDIDO). */
  errores_del_sistema: string[];
  /** Productos que un barrido vio y el folio no tiene como renglón (deuda declarada de C2). */
  fuera_del_folio: string[];
  /**
   * `[ICR.13+13.O7]` Recuentos dirigidos y terceros conteos cuya tarea no traía NINGÚN lugar (nadie anotó el producto
   * en el primer conteo). La pantalla dice «búscalo en toda la sucursal» y eso hizo la persona. Es el hallazgo O7-10.
   */
  recuentos_sin_lugar: string[];
  /** Lo que el servicio le contesta al supervisor (`GET estado`), al final. */
  estado: Estado13 | null;
  /** El alto temprano, si se disparó: en qué momento del conteo llegó. */
  alto: {
    turno: number;
    anaqueles: number;
    anaqueles_cerrados: number;
    /** Los que todavía NO tenía nadie: lo único que la pausa puede dejar de repartir (además de la ayuda). */
    anaqueles_libres: number;
    anaqueles_tomados: number;
    contadores_contando: number;
    /** ¿A alguien le tocó esperar? (la cola le contestó «pausado») */
    alguien_espero: boolean;
  } | null;
  /** Tareas que el motor canceló mientras alguien las traía tomada (pasa al 2.º error de una muestra). */
  canceladas_en_la_mano: string[];
  /** `[ICR.13+13.O7]` Lo que el escenario intentó a propósito (sus fallas) y cómo contestó el servicio. */
  intentos: Intento[];
  /** `[ICR.13+13.O7]` Quién se fue a media tarea, con qué en la mano, y si alguien se lo soltó. */
  idos: { persona: Persona; con: string; turno: number; soltado_en: number | null }[];
  tiempos: Record<string, { n: number; total_ms: number; max_ms: number }>;
  turnos: number;
  llamadas: number;
  ms: number;
  /** Lo que quedó y lo que pasó, con nombres: la misma semilla da la misma huella. */
  huella: string[];
}

interface RechazoDeServicio {
  status: number;
  codigo: string;
  mensaje: string;
}
async function intentar<T>(p: Promise<T>): Promise<{ ok: T; error: null } | { ok: null; error: RechazoDeServicio }> {
  try {
    return { ok: await p, error: null };
  } catch (e) {
    const x = e as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
    const body = typeof x.getResponse === 'function' ? (x.getResponse() as any) : null;
    return {
      ok: null,
      error: { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, codigo: typeof body?.code === 'string' ? body.code : 'SIN_CODIGO', mensaje: String(body?.message ?? x.message ?? e) },
    };
  }
}

/** Lo que una persona teclea para un producto: función pura de la semilla y del lugar, no del orden. */
export function loQueTeclea(semilla: string, persona: Persona, anaquel: string, nivel: string, sku: Sku, real: number, c: Conducta = {}): number | null {
  const fijo = c.fijo?.[`${anaquel}|${nivel}|${sku}`];
  if (fijo !== undefined) return fijo;
  const rnd = generadorConSemilla(`${semilla}|${persona}|${anaquel}|${nivel}|${sku}`);
  if (rnd() < (c.omision ?? 0)) return null;
  const pe = c.errorPorContador?.[persona] ?? c.errorBase ?? 0;
  if (rnd() < pe) return Math.max(0, real + (rnd() < 0.5 ? -1 : 1) * (2 + Math.floor(rnd() * 8)));
  return real;
}

const TROZO = 400;
async function insertarEnTrozos(trx: Knex.Transaction, tabla: string, filas: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < filas.length; i += TROZO) await trx(tabla).insert(filas.slice(i, i + TROZO));
}

/**
 * Corre un escenario completo en la base desechable `knex` (cada acción, su transacción) y devuelve lo que quedó
 * escrito, leído de la base.
 */
export async function correrEscenario(knex: Knex, esc: Escenario): Promise<ResultadoDelPiso> {
  const base = (await knex.raw('SELECT current_database() AS d')).rows[0].d as string;
  if (!base.startsWith('sim13_')) throw new Error(`⛔ el simulador sólo corre en una base desechable (sim13_…), no en «${base}»`);
  const t0 = Date.now();
  const { almacen } = esc;
  const conducta = esc.conducta ?? {};
  const fallas: Fallas = esc.fallas ?? {};
  const clave = `${esc.id}|${esc.semilla}`;
  const id = (que: string) => uuidDe(`sim13|${clave}|${que}`);
  const marca = createHash('md5').update(clave).digest('hex').slice(0, 6).toUpperCase();
  const prefijoSku = `S${marca}`;
  const skuReal = (s: Sku) => `${prefijoSku}${s}`;
  const kc = `Z${marca.slice(0, 5)}`;
  await fijarEscenario(knex, clave);

  const tropiezos: string[] = [];
  const errores_del_sistema: string[] = [];
  const guion: string[] = [];
  const fuera_del_folio: string[] = [];
  const recuentos_sin_lugar: string[] = [];
  const canceladas_en_la_mano: string[] = [];
  const intentos: Intento[] = [];
  const idos: ResultadoDelPiso['idos'] = [];
  const tiempos: ResultadoDelPiso['tiempos'] = {};
  let llamadas = 0;
  let turno = 0;
  const anota = (quien: string, que: string) => guion.push(`${turno}|${quien}|${que}`);
  /** E5 · Lo que se intenta a propósito: se registra cómo contestó el servicio, y no cuenta como tropiezo. */
  const intento = (por: Persona, que: string, r: { ok: unknown; error: RechazoDeServicio | null }, detalle?: string) => {
    intentos.push({ turno, por, que, status: r.error?.status ?? null, codigo: r.error ? r.error.codigo : null, mensaje: r.error?.mensaje ?? null, ...(detalle ? { detalle } : {}) });
    anota(por, `intentó ${que} → ${r.error ? `${r.error.status} ${r.error.codigo}` : `aceptado${detalle ? ` (${detalle})` : ''}`}`);
  };
  async function llamar<T>(tipo: string, p: () => Promise<T>) {
    llamadas++;
    const a = Date.now();
    const r = await intentar(p());
    const ms = Date.now() - a;
    const t = (tiempos[tipo] ??= { n: 0, total_ms: 0, max_ms: 0 });
    t.n++;
    t.total_ms += ms;
    if (ms > t.max_ms) t.max_ms = ms;
    return r;
  }

  // ── Personas ──
  const contadores: Persona[] = Array.from({ length: esc.contadores }, (_, i) => `c${i + 1}`);
  const recontadores: Persona[] = Array.from({ length: esc.recontadores }, (_, i) => `r${i + 1}`);
  const supervisores: Persona[] = Array.from({ length: esc.supervisores ?? 1 }, (_, i) => `sup${i + 1}`);
  const todos = ['cap', 'edgar', ...supervisores, ...contadores, ...recontadores];
  const usuario = {} as Record<Persona, string>;
  for (const p of todos) usuario[p] = id(`persona|${p}`);

  // ── La verdad física, por nivel, por anaquel y por producto ──
  const verdadNivel = new Map<string, Record<Sku, number>>();
  const verdad: Record<Sku, number> = {};
  const verdadEnAnaquel = new Map<string, number>();
  for (const a of almacen.anaqueles)
    for (const n of a.niveles) {
      verdadNivel.set(`${a.id}|${n.nivel}`, n.productos);
      for (const [s, q] of Object.entries(n.productos)) {
        verdad[s] = (verdad[s] ?? 0) + q;
        verdadEnAnaquel.set(`${a.id}|${s}`, (verdadEnAnaquel.get(`${a.id}|${s}`) ?? 0) + q);
      }
    }
  const skus = [...new Set([...Object.keys(verdad), ...Object.keys(almacen.kepler)])].sort();
  const productoDe: Record<Sku, string> = {};
  for (const s of skus) productoDe[s] = id(`producto|${s}`);

  // ── Alta del almacén (una transacción; lo único, con el reloj de la pausa, que no pasa por un servicio) ──
  const wh = id('almacen');
  const nivelDe: Record<string, string> = {};
  const codigoDe = new Map<string, string>(); // anaquel del escenario → código en la base (TA01)
  const anaquelDeCodigo = new Map<string, string>();
  const nivelDeCodigo = new Map<string, { anaquel: string; nivel: string }>();
  await knex.transaction(async (trx) => {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    await insertarEnTrozos(
      trx,
      'identity.users',
      todos.map((p) => ({ id: usuario[p], tenant_id: TENANT, username: `sim13_${p}_${marca.toLowerCase()}`, nombre: `SIM ${p}`, password_hash: 'x', role_name: 'admin', activo: true })),
    );
    await trx('commercial.warehouses').insert({ id: wh, tenant_id: TENANT, code: `S13-${marca}`, name: `Almacén 13+13 ${esc.id}`, kepler_code: kc });
    const bins: Record<string, unknown>[] = [];
    for (const [i, a] of almacen.anaqueles.entries()) {
      const code = codigoDeAnaquel(i);
      codigoDe.set(a.id, code);
      anaquelDeCodigo.set(code, a.id);
      for (const nv of a.niveles) {
        const bid = id(`nivel|${a.id}|${nv.nivel}`);
        nivelDe[`${a.id}|${nv.nivel}`] = bid;
        nivelDeCodigo.set(`${code}${nv.nivel}`, { anaquel: a.id, nivel: nv.nivel });
        bins.push({
          id: bid, tenant_id: TENANT, warehouse_id: wh, code: `${code}${nv.nivel}`, familia: 'ubicacion', zona: 'T', pasillo: code[1],
          rack: Number(code.slice(2)), nivel: Number(nv.nivel), estado: 'activa', pick_sequence: i * 10 + Number(nv.nivel),
        });
      }
    }
    await insertarEnTrozos(trx, 'commercial.warehouse_bins', bins);
    const brand = id('marca');
    await trx('catalog.brands').insert({ id: brand, tenant_id: TENANT, nombre: `SIM 13+13 ${marca}` });
    const costo = (s: Sku) => 10 + (Number(s.slice(1)) % 90);
    await insertarEnTrozos(trx, 'catalog.products', skus.map((s) => ({ id: productoDe[s], tenant_id: TENANT, brand_id: brand, nombre: `SIM ${s}`, sku: skuReal(s), unit_sale: 'PZA', cost_base: costo(s) })));
    const ahora = trx.fn.now();
    await insertarEnTrozos(trx, 'kepler_ods.kdil', skus.filter((s) => almacen.kepler[s] != null).map((s) => ({ sucursal: kc, c1: kc, c2: 0, c3: skuReal(s), c4: almacen.kepler[s], c8: 0, c9: 0, c6: ahora, c7: ahora })));
    await insertarEnTrozos(trx, 'kepler_ods.kdik', skus.map((s) => ({ sucursal: kc, c1: kc, c2: skuReal(s), c16: costo(s) })));
    await insertarEnTrozos(trx, 'kepler_ods.kdii', skus.map((s) => ({ sucursal: kc, c1: skuReal(s), c2: `SIM ${s}`, c11: 'PZA', c77: String(costo(s)) })));
  });
  const anaquelDe: Record<string, string> = {};
  const anaquelDeAisle = new Map<string, string>();
  await knex.transaction(async (trx) => {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: wh }).select('id', 'code')) as { id: string; code: string }[]) {
      const a = anaquelDeCodigo.get(r.code);
      if (!a) continue;
      anaquelDe[a] = r.id;
      anaquelDeAisle.set(r.id, a);
    }
  });
  const nivelesDe = (anaquel: string) => almacen.anaqueles.find((x) => x.id === anaquel)!.niveles.map((n) => n.nivel);
  const nivelDeBin = new Map<string, { anaquel: string; nivel: string }>();
  for (const [k, bid] of Object.entries(nivelDe)) {
    const [anaquel, nivel] = k.split('|');
    nivelDeBin.set(bid, { anaquel, nivel });
  }

  // ── Los servicios reales, con la sesión de cada persona y la envoltura de transacciones real (S1) ──
  const ctx = (p: Persona) => ({ requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId: usuario[p], username: `sim13_${p}` }) });
  const tk = (p: Persona) => new TenantKnexService(knex as never, ctx(p) as never);
  const conteo = (p: Persona) => new InventoryCountService(tk(p) as never, ctx(p) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (p: Persona) => new InventoryRackQueueService(tk(p) as never, ctx(p) as never);
  const rec = (p: Persona) => new Recuento13Service(tk(p) as never, ctx(p) as never, conteo(p));

  // Lo que los servicios registran como error o aviso se recoge (el motor que no corre se dice ahí), y no ensucia la salida.
  const original = { error: Logger.prototype.error, warn: Logger.prototype.warn, log: Logger.prototype.log };
  Logger.prototype.error = function (m: unknown) {
    errores_del_sistema.push(String(m));
  } as never;
  Logger.prototype.warn = function () {
    /* los avisos del motor llegan por `salud` */
  } as never;
  Logger.prototype.log = function () {
    /* silencio */
  } as never;

  let folio = '';
  let alto: ResultadoDelPiso['alto'] = null;
  const envios: Envio[] = [];
  try {
    // ── El folio: 13+13, por el mismo camino que la pantalla ──
    const abierto = await llamar('abrir', () =>
      conteo('cap').openCount({ warehouse_id: wh, recount_threshold_pct: 0, recount_threshold_ack: true, method: 'trece_mas_trece', signer_user_id: usuario['edgar'], sample_seed: esc.semilla } as never),
    );
    if (abierto.error) throw new Error(`no se pudo abrir el folio 13+13: ${abierto.error.status} ${abierto.error.codigo} ${abierto.error.mensaje}`);
    folio = (abierto.ok as any).id as string;
    if (esc.recuentoCompletoAutomatico !== false) {
      await knex.raw(`UPDATE commercial.inventory_counts SET method_params = jsonb_set(method_params::jsonb, '{parametros,recuento_completo_automatico}', '1') WHERE id = ?`, [folio]);
    }
    for (const [rol, ps] of [['counter', contadores], ['recounter', recontadores], ['supervisor', supervisores]] as const) {
      const r = await llamar('equipo', () => conteo('cap').setAssignments(folio, rol, ps.map((p) => usuario[p])));
      if (r.error) throw new Error(`no se pudo asignar ${rol}: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
    }
    if (fallas.contadorComoRecontador?.length) {
      // Regla 5 desde el equipo: nadie es contador y recontador del mismo folio. Se intenta, y después se deja bien.
      const mezcla = [...recontadores, ...fallas.contadorComoRecontador];
      intento('cap', `equipo: ${fallas.contadorComoRecontador.join(',')} como contador y recontador`, await llamar('equipo', () => conteo('cap').setAssignments(folio, 'recounter', mezcla.map((p) => usuario[p]))));
      const r = await llamar('equipo', () => conteo('cap').setAssignments(folio, 'recounter', recontadores.map((p) => usuario[p])));
      if (r.error) throw new Error(`no se pudo dejar bien a los recontadores: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
    }
    // El motor que falla UNA vez: un disparador de la base desechable que revienta la primera tarea pendiente que
    // se escriba desde que se arma. La secuencia no se revierte con la transacción: por eso falla una sola vez.
    const armarFallaDelMotor = async () => {
      await knex.raw(`CREATE SEQUENCE IF NOT EXISTS sim13.motor_seq`);
      await knex.raw(`ALTER SEQUENCE sim13.motor_seq RESTART`);
      await knex.raw(`CREATE OR REPLACE FUNCTION sim13.motor_falla() RETURNS trigger LANGUAGE plpgsql AS $f$
        BEGIN
          IF nextval('sim13.motor_seq') = 1 THEN RAISE EXCEPTION 'sim13: el motor falla a propósito'; END IF;
          RETURN NEW;
        END $f$`);
      await knex.raw(`DROP TRIGGER IF EXISTS sim13_motor_falla ON commercial.inventory_count_recounts`);
      await knex.raw(`CREATE TRIGGER sim13_motor_falla BEFORE INSERT ON commercial.inventory_count_recounts FOR EACH ROW WHEN (NEW.status = 'pendiente') EXECUTE FUNCTION sim13.motor_falla()`);
      anota('falla', 'el motor va a fallar en su próxima tanda de tareas');
    };
    if (fallas.motorFalla === 'primera_tanda') await armarFallaDelMotor();

    // ── El piso ──
    interface Trabajo {
      aisle: string;
      anaquel: string;
      pass: number;
      niveles: string[];
      hechos: Set<string>;
      conCaptura: Set<string>;
      ayuda: boolean;
      /** Niveles que llegaron «contado»: los contó quien tuvo el anaquel antes. */
      ajenos: Set<string>;
    }
    const trabajo = new Map<Persona, Trabajo | null>();
    const contando = new Set<Persona>(contadores);
    const enPausa = new Set<Persona>();
    const refrescar = new Set<string>(); // anaqueles cuyo dueño tiene que volver a mirar su tira (alguien le ayuda)
    const tarea = new Map<Persona, TareaCiega13 | null>();
    /** Sube cuando pasa algo que puede crear tareas. Quien no encontró tarea no vuelve a preguntar hasta que suba. */
    let version = 0;
    const vistaSinTareas = new Map<Persona, number>();
    let pausaDesde: number | null = null;
    let pausaLevantada = false;
    let nScan = 0;
    // `[ICR.13+13.O8]` Lo que sube el teléfono para una cantidad: en piezas, o en cajas declarando las piezas por caja.
    const porCaja = esc.enCajasDe ?? 0;
    // `[ICR.R6b]` …o renglón por renglón (`enCajasEn`), que manda.
    const comoSeTeclea = (q: number, e: Pick<Envio, 'anaquel' | 'nivel' | 'sku'>) => {
      const f = esc.enCajasEn?.[`${e.anaquel}|${e.nivel}|${e.sku}`] ?? porCaja;
      return f > 1 && q > 0 && q % f === 0 ? { quantity: q / f, unit: 'CJA', unit_factor: f } : { quantity: q };
    };
    const cajaContraPaquete = new Set(fallas.cajaContraPaquete ?? []);
    // ── `[ICR.13+13.O7]` El estado de las fallas sembradas ──
    const tardias = new Set(fallas.tardias ?? []);
    const porSubir = new Map<Persona, { envio: Envio; aisle: string; pass: number; bin: string }[]>();
    const huecoIntentado = new Set<string>();
    const cierreFrenado = new Set<string>();
    const seMetio = new Set<Persona>();
    const contadorIdo = new Map<Persona, { aisle: string; anaquel: string; pass: number; turno: number; suelto: boolean }>();
    const recontadorIdo = new Map<Persona, { tarea_id: string; llave: string; turno: number; suelto: boolean }>();
    const tomadasPor = new Map<Persona, number>();
    const otroYaIntento = new Set<string>();
    let anaquelesCerrados = 0;
    let motorArmadoAlFinal = false;

    const recibir = (p: Persona, r: any) => {
      if (!r) return;
      if ((r.estado === 'asignado' || r.estado === 'ya_era_tuyo') && r.rack?.aisle_id) {
        const anaquel = anaquelDeAisle.get(r.rack.aisle_id);
        if (!anaquel) {
          tropiezos.push(`${p}: la cola entregó un anaquel que no es del escenario (${r.rack.aisle_id})`);
          contando.delete(p);
          return;
        }
        enPausa.delete(p);
        // `[ICR.13+13.O7]` Un anaquel que alguien dejó a medias llega con su tira de niveles: los «contado» no se
        // vuelven a contar (§4.6: «para continuar y no recomenzar»). Quien no mira la tira recuenta todo.
        const nivelDelBin = new Map(nivelesDe(anaquel).map((nv) => [nivelDe[`${anaquel}|${nv}`], nv]));
        const ajenos = ((r.rack.niveles ?? []) as { bin_id: string; estado: string }[]).filter((x) => x.estado === 'contado').map((x) => nivelDelBin.get(String(x.bin_id))).filter((x): x is string => x !== undefined);
        const salta = fallas.recuentaLoYaContado ? [] : ajenos;
        trabajo.set(p, { aisle: r.rack.aisle_id, anaquel, pass: Number(r.rack.pass), niveles: nivelesDe(anaquel), hechos: new Set(salta), conCaptura: new Set(salta), ayuda: false, ajenos: new Set(ajenos) });
        anota(p, `anaquel ${anaquel}${ajenos.length ? ` (llegó con niveles ya contados: ${ajenos.join(',')}${salta.length ? '' : '; no mira la tira'})` : ''}`);
      } else if (r.estado === 'ayuda' && r.ayuda) {
        const anaquel = anaquelDeAisle.get(r.ayuda.aisle_id)!;
        const mios = new Set<string>((r.ayuda.mis_niveles ?? []).map((x: any) => String(x.bin_id)));
        const niveles = nivelesDe(anaquel).filter((nv) => mios.has(nivelDe[`${anaquel}|${nv}`]));
        enPausa.delete(p);
        trabajo.set(p, { aisle: r.ayuda.aisle_id, anaquel, pass: Number(r.ayuda.pass), niveles, hechos: new Set(), conCaptura: new Set(), ayuda: true, ajenos: new Set() });
        refrescar.add(anaquel);
        anota(p, `ayuda en ${anaquel} niveles ${niveles.join(',')}`);
      } else if (r.estado === 'pausado') {
        trabajo.set(p, null);
        if (!enPausa.has(p)) anota(p, 'en pausa (alto temprano)');
        enPausa.add(p);
        if (pausaDesde === null) pausaDesde = turno;
        if (alto) alto.alguien_espero = true;
      } else if (r.estado === 'terminado') {
        trabajo.set(p, null);
        contando.delete(p);
        enPausa.delete(p);
        version++;
        anota(p, 'terminó');
      } else {
        trabajo.set(p, null);
        contando.delete(p);
        tropiezos.push(`${p}: la cola contestó «${String(r.estado)}», que un contador de un 13+13 no espera (${String(r.motivo ?? '')})`);
      }
    };

    /** S5 · Lo que contesta quien recuenta: va al lugar que la tarea dice y cuenta lo que hay. */
    const llaveDeLaTarea = (t: TareaCiega13): string | null => {
      const s = t.producto?.sku ? (t.producto.sku.startsWith(prefijoSku) ? t.producto.sku.slice(prefijoSku.length) : null) : null;
      if (t.tipo === 'dirigido' || t.tipo === 'tercer_conteo' || t.tipo === 'busqueda') return s ? `${t.tipo}|${s}` : null;
      if (t.tipo === 'barrido') {
        const a = t.anaquel?.codigo ? anaquelDeCodigo.get(t.anaquel.codigo) : undefined;
        return a ? `barrido|${a}` : null;
      }
      const n = t.nivel?.codigo ? nivelDeCodigo.get(t.nivel.codigo) : undefined;
      if (!n || (t.producto && !s)) return null;
      return `${t.tipo}|${n.anaquel}|${n.nivel}|${s ?? VACIO}`;
    };
    /** `[ICR.13+13.O7]` Quien recuenta se equivoca con una tasa: funcion pura de la semilla y de la tarea. */
    const yerra = (llave: string, real: number, tasa: number | undefined): number => {
      if (!tasa) return real;
      const rnd = generadorConSemilla(`${esc.semilla}|recuento|${llave}`);
      if (rnd() >= tasa) return real;
      return Math.max(0, real + (rnd() < 0.5 ? -1 : 1) * (2 + Math.floor(rnd() * 8)));
    };
    const contestar = (t: TareaCiega13, llave: string): HacerRecuento13Dto | null => {
      const partes = llave.split('|');
      const miente = esc.recuento?.miente?.[llave];
      if (t.tipo === 'busqueda') return { encontrado: miente ?? verdad[partes[1]] ?? 0 };
      if (t.tipo === 'dirigido' || t.tipo === 'tercer_conteo') {
        if (miente !== undefined) return { cantidad: miente };
        let q = 0;
        // `[ICR.13+13.O5]` (O7-10) La tarea dice dónde se anotó y dónde lo vio un barrido: la persona va a los dos.
        const lugares = [...t.donde_se_anoto, ...(t.donde_lo_vio_el_barrido ?? [])];
        if (!lugares.length) {
          // `[ICR.13+13.O7]` La tarea no trae NINGÚN lugar. La pantalla dice «No se sabe dónde se anotó: búscalo en toda
          // la sucursal», y eso hace la persona: cuenta lo que hay en todo el piso. ⛔ Antes este caso contestaba CERO
          // sin decir nada (el ciclo de abajo no daba ninguna vuelta): un cero por defecto, que en la repetición de
          // Yurécuaro dejó en cero 76 productos que la búsqueda había encontrado y el barrido había vuelto a ver.
          if (!recuentos_sin_lugar.includes(llave)) recuentos_sin_lugar.push(llave);
          q = verdad[partes[1]] ?? 0;
        }
        for (const d of lugares) {
          const a = d.codigo ? anaquelDeCodigo.get(d.codigo) : undefined;
          if (!a) return null; // la tarea no dice dónde: la persona no puede hacerla
          q += verdadEnAnaquel.get(`${a}|${partes[1]}`) ?? 0;
        }
        return { cantidad: yerra(llave, q, t.tipo === 'tercer_conteo' ? esc.recuento?.errorDelSupervisor : esc.recuento?.error) };
      }
      if (t.tipo === 'barrido') {
        const vistos: NonNullable<HacerRecuento13Dto['vistos']> = [];
        for (const nv of t.niveles) {
          const n = nv.codigo ? nivelDeCodigo.get(nv.codigo) : undefined;
          if (!n) return null;
          for (const [s, q] of Object.entries(verdadNivel.get(`${n.anaquel}|${n.nivel}`) ?? {}).sort()) if (q > 0) vistos.push({ bin_id: nv.id, product_id: productoDe[s], cantidad: q });
        }
        return { vistos };
      }
      if (miente !== undefined) return { cantidad: miente };
      const [, anaquel, nivel, s] = partes;
      const delNivel = verdadNivel.get(`${anaquel}|${nivel}`) ?? {};
      // Un renglón «nivel vacío»: cuántas piezas hay en ese nivel (0 si de verdad estaba vacío).
      return { cantidad: yerra(llave, s === VACIO ? Object.values(delNivel).reduce((x, y) => x + y, 0) : (delNivel[s] ?? 0), esc.recuento?.error) };
    };
    /** Registra que alguien tomo una tarea; si le toca irse con ella en la mano, se va (ni la hace ni la suelta). */
    const tomo = (p: Persona, tt: TareaCiega13) => {
      const n = (tomadasPor.get(p) ?? 0) + 1;
      tomadasPor.set(p, n);
      const llave = llaveDeLaTarea(tt) ?? `?${tt.tipo}`;
      anota(p, `tomó ${llave}`);
      if (fallas.recontadorSeVa?.[p] === n) {
        recontadorIdo.set(p, { tarea_id: tt.tarea_id, llave, turno, suelto: false });
        idos.push({ persona: p, con: `tarea ${llave}`, turno, soltado_en: null });
        anota(p, `se fue con ${llave} tomada`);
      }
    };

    const max = esc.maxTurnos ?? 20_000;
    const turnosDePausa = esc.turnosDePausa ?? 3;
    let quietos = 0;
    const leToca = (p: Persona) => turno % Math.max(1, esc.lentos?.[p] ?? 1) === 0;
    for (turno = 1; turno <= max; turno++) {
      let actividad = false;
      /** Alguien lento tiene trabajo y este turno no le tocó: el piso no está quieto. */
      let alguienVaLento = false;

      // Contadores: en cada turno, UNA cosa.
      for (const p of contadores) {
        if (!contando.has(p)) continue;
        if (!leToca(p)) {
          alguienVaLento = true;
          continue;
        }
        const t = trabajo.get(p) ?? null;
        if (!t) {
          if (enPausa.has(p) && !pausaLevantada) continue; // espera el aviso de su supervisor
          const r = await llamar('contar.siguiente', () => cola(p).takeNext(folio));
          actividad = true;
          if (r.error) {
            tropiezos.push(`${p} «Dame el siguiente»: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
            contando.delete(p);
          } else recibir(p, r.ok);
          continue;
        }
        // `[ICR.13+13.O7]` Se va a media cuenta, con el anaquel tomado.
        if (!t.ayuda && fallas.seVa?.[p] !== undefined && !contadorIdo.has(p) && t.hechos.size >= fallas.seVa[p]) {
          contadorIdo.set(p, { aisle: t.aisle, anaquel: t.anaquel, pass: t.pass, turno, suelto: false });
          idos.push({ persona: p, con: `anaquel ${t.anaquel}`, turno, soltado_en: null });
          contando.delete(p);
          actividad = true;
          anota(p, `se fue con ${t.anaquel} tomado (${t.hechos.size} nivel(es) contados)`);
          continue;
        }
        // El dueño vuelve a mirar su tira si alguien le ayuda (la pantalla lo anuncia): sus niveles son los del reparto.
        if (!t.ayuda && refrescar.has(t.anaquel)) {
          const r: any = await llamar('contar.siguiente', () => cola(p).takeNext(folio));
          const reparto = r.ok?.rack?.reparto;
          if (reparto?.partido) {
            const mios = new Set<string>(reparto.mis_niveles.map(String));
            t.niveles = t.niveles.filter((nv) => mios.has(nivelDe[`${t.anaquel}|${nv}`]) || t.hechos.has(nv));
          }
          refrescar.delete(t.anaquel);
        }
        const nivel = t.niveles.find((nv) => !t.hechos.has(nv));
        if (nivel !== undefined) {
          actividad = true;
          // `[ICR.13+13.O7]` El anaquel equivocado: está parado frente a OTRO y teclea lo que ve ahí.
          const mirado = fallas.anaquelEquivocado?.[t.anaquel] ?? t.anaquel;
          const productos = verdadNivel.get(`${mirado}|${nivel}`) ?? {};
          const bin = nivelDe[`${t.anaquel}|${nivel}`];
          const mandar = (envio: Envio) =>
            llamar('contar.capturar', () =>
              conteo(p).submitCount(folio, {
                product_id: productoDe[envio.sku], ...comoSeTeclea(envio.cantidad, envio), ...(fallas.noHayConBoton && envio.cantidad === 0 ? { none_found: true } : {}), scan_uuid: envio.scan_uuid, capture_pass: t.pass, aisle_id: t.aisle, capture_kind: 'add', bin_id: bin,
              } as never),
            );
          for (const s of Object.keys(productos).sort()) {
            const q = loQueTeclea(esc.semilla, p, mirado, nivel, s, productos[s], conducta);
            if (q === null) continue;
            const lugar = `${t.anaquel}|${nivel}|${s}`;
            const nuevo = (): Envio => ({ scan_uuid: id(`scan|${++nScan}`), por: p, anaquel: t.anaquel, nivel, sku: s, cantidad: q, rechazo: null });
            const envio = nuevo();
            if (tardias.has(lugar)) {
              // Se queda en el teléfono: sube después de «Terminé» (Yurécuaro F7, G7).
              porSubir.set(p, [...(porSubir.get(p) ?? []), { envio, aisle: t.aisle, pass: t.pass, bin }]);
              anota(p, `dejó sin subir ${lugar}`);
              continue;
            }
            envios.push(envio);
            const r = await mandar(envio);
            // `[ICR.13+13.O7]` Recaptura en un nivel que ya había contado quien tuvo el anaquel antes.
            const recaptura = t.ajenos.has(nivel);
            if (recaptura) intento(p, `recaptura de lo ya contado|${lugar}`, r);
            if (r.error) {
              envio.rechazo = { codigo: r.error.codigo, mensaje: r.error.mensaje };
              if (recaptura) continue;
              if (r.error.codigo === 'NIVEL_DE_OTRO') {
                // El nivel se lo dieron a quien ayuda: deja de ser mío (no es un tropiezo).
                t.niveles = t.niveles.filter((x) => x !== nivel);
                break;
              }
              tropiezos.push(`${p} capturar ${s} en ${t.anaquel}-${nivel}: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
              continue;
            }
            t.conCaptura.add(nivel);
            // `[ICR.R6b]` Lo que subió en cajas renglón por renglón (`enCajasEn`), y los paquetes declarados como cajas:
            // los dos quedan como intento aceptado, para que la prueba cuente cuántos llegaron al piso.
            if (esc.enCajasEn?.[lugar] && 'unit' in comoSeTeclea(q, envio)) intento(p, `en cajas|${lugar}`, r);
            if (cajaContraPaquete.has(lugar)) intento(p, `caja contra paquete|${lugar}`, r);
            // La captura doble: otra captura nueva del mismo producto en el mismo lugar.
            for (let k = 0; k < (fallas.repetidas?.[lugar] ?? 0); k++) {
              const otra = nuevo();
              envios.push(otra);
              const rr = await mandar(otra);
              if (rr.error) otra.rechazo = { codigo: rr.error.codigo, mensaje: rr.error.mensaje };
              intento(p, `captura repetida|${lugar}`, rr);
            }
            // El reintento de red: la MISMA captura (el mismo scan_uuid) otra vez.
            for (let k = 0; k < (fallas.reenviadas?.[lugar] ?? 0); k++) {
              const rr = await mandar(envio);
              intento(p, `reenvío de la misma captura|${lugar}`, rr, rr.ok && (rr.ok as any).duplicate ? 'duplicate' : undefined);
            }
          }
          // `[ICR.R6b]` Anota aquí productos que no están aquí (el mismo producto en dos anaqueles, Yurécuaro §2).
          // Sólo si su anaquel no es el equivocado: ahí ya teclea lo de otro.
          if (!fallas.anaquelEquivocado?.[t.anaquel])
            for (const x of fallas.tambienEn?.[`${t.anaquel}|${nivel}`] ?? []) {
              const envio: Envio = { scan_uuid: id(`scan|${++nScan}`), por: p, anaquel: t.anaquel, nivel, sku: x.sku, cantidad: x.cantidad, rechazo: null };
              envios.push(envio);
              const rr = await mandar(envio);
              if (rr.error) envio.rechazo = { codigo: rr.error.codigo, mensaje: rr.error.mensaje };
              else t.conCaptura.add(nivel);
              intento(p, `anotado también en|${t.anaquel}|${nivel}|${x.sku}`, rr);
            }
          // Se mete en el anaquel que tiene OTRA persona (una sola vez, cuando haya alguien más contando).
          if (fallas.seMeteEnOtro?.includes(p) && !seMetio.has(p)) {
            const otro = contadores.map((c) => ({ c, w: trabajo.get(c) ?? null })).find((x) => x.c !== p && contando.has(x.c) && x.w && !x.w.ayuda && x.w.anaquel !== t.anaquel);
            const w = otro?.w;
            if (otro && w) {
              const nv = w.niveles[0];
              const s = Object.keys(verdadNivel.get(`${w.anaquel}|${nv}`) ?? {}).sort()[0] ?? Object.keys(productos).sort()[0] ?? skus[0];
              const envio: Envio = { scan_uuid: id(`scan|${++nScan}`), por: p, anaquel: w.anaquel, nivel: nv, sku: s, cantidad: 1, rechazo: null };
              envios.push(envio);
              const rr = await llamar('contar.capturar', () =>
                conteo(p).submitCount(folio, {
                  product_id: productoDe[s], quantity: 1, scan_uuid: envio.scan_uuid, capture_pass: w.pass, aisle_id: w.aisle, capture_kind: 'add', bin_id: nivelDe[`${w.anaquel}|${nv}`],
                } as never),
              );
              if (rr.error) envio.rechazo = { codigo: rr.error.codigo, mensaje: rr.error.mensaje };
              intento(p, `captura en el anaquel de ${otro.c}|${w.anaquel}|${nv}|${s}`, rr);
              seMetio.add(p);
            }
          }
          t.hechos.add(nivel);
          continue;
        }
        // «Terminé»: los niveles míos sin captura se declaran vacíos (la pantalla pregunta uno por uno).
        actividad = true;
        const vacios = t.niveles.filter((nv) => !t.conCaptura.has(nv)).map((nv) => nivelDe[`${t.anaquel}|${nv}`]);
        if (fallas.cierraConHueco?.includes(t.anaquel) && vacios.length && !huecoIntentado.has(`${p}|${t.anaquel}`)) {
          // `[ICR.13+13.O7]` Quiere cerrar sin declarar vacíos sus niveles sin captura (Yurécuaro, causa 3).
          huecoIntentado.add(`${p}|${t.anaquel}`);
          const rh = await llamar('contar.terminar', () => cola(p).finish(folio, { aisle_id: t.aisle, niveles_vacios: [], por_subir: 0 } as never));
          intento(p, `cerrar con hueco|${t.anaquel}`, rh);
          if (rh.error) continue; // lo frenó: en su siguiente turno declara sus vacíos y cierra bien
          // No lo frenó: el anaquel quedó cerrado con un nivel sin captura ni «vacío» (lo dirá la regla 3).
          version++;
          if (!t.ayuda) anaquelesCerrados++;
          trabajo.set(p, null);
          recibir(p, (rh.ok as any).siguiente);
          continue;
        }
        if (fallas.motorFalla === 'ultimo_cierre' && !motorArmadoAlFinal && !t.ayuda && anaquelesCerrados === almacen.anaqueles.length - 1) {
          motorArmadoAlFinal = true;
          await armarFallaDelMotor();
        }
        const r = await llamar('contar.terminar', () => cola(p).finish(folio, { aisle_id: t.aisle, niveles_vacios: vacios, por_subir: 0 } as never));
        if (r.error?.codigo === 'NIVEL_DE_OTRO' && !t.ayuda && !cierreFrenado.has(`${p}|${t.anaquel}`)) {
          // `[ICR.13+13.O7]` La cola le dio a quien ayuda un nivel que el dueño ya había revisado sin capturar nada
          // (estaba vacío), y el dueño no alcanzó a ver el aviso: el servidor no le deja declararlo. No es un tropiezo,
          // es un freno. Vuelve a leer su tira y en su siguiente turno cierra con los niveles que sí son suyos.
          cierreFrenado.add(`${p}|${t.anaquel}`);
          intento(p, `declarar vacío un nivel que ya es de quien ayuda|${t.anaquel}`, r);
          const rr: any = await llamar('contar.siguiente', () => cola(p).takeNext(folio));
          const reparto = rr.ok?.rack?.reparto;
          if (reparto?.partido) {
            const mios = new Set<string>(reparto.mis_niveles.map(String));
            t.niveles = t.niveles.filter((nv) => mios.has(nivelDe[`${t.anaquel}|${nv}`]) || t.conCaptura.has(nv));
          }
          continue;
        }
        if (r.error) {
          tropiezos.push(`${p} «Terminé» ${t.anaquel}: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
          contando.delete(p);
          trabajo.set(p, null);
        } else {
          version++;
          if (!t.ayuda) anaquelesCerrados++;
          // Lo que se quedó en el teléfono sube ahora, con el anaquel ya cerrado.
          for (const x of porSubir.get(p) ?? []) {
            envios.push(x.envio);
            const rt = await llamar('contar.capturar', () =>
              conteo(p).submitCount(folio, {
                product_id: productoDe[x.envio.sku], ...comoSeTeclea(x.envio.cantidad, x.envio), ...(fallas.noHayConBoton && x.envio.cantidad === 0 ? { none_found: true } : {}), scan_uuid: x.envio.scan_uuid, capture_pass: x.pass, aisle_id: x.aisle, capture_kind: 'add', bin_id: x.bin,
              } as never),
            );
            if (rt.error) x.envio.rechazo = { codigo: rt.error.codigo, mensaje: rt.error.mensaje };
            intento(p, `captura tardía|${x.envio.anaquel}|${x.envio.nivel}|${x.envio.sku}`, rt);
          }
          porSubir.delete(p);
          anota(p, `cerró ${t.ayuda ? 'su ayuda en ' : ''}${t.anaquel}${vacios.length ? ` (vacíos: ${t.niveles.filter((nv) => !t.conCaptura.has(nv)).join(',')})` : ''}`);
          trabajo.set(p, null);
          recibir(p, (r.ok as any).siguiente);
        }
      }

      // `[ICR.13+13.O7]` El supervisor suelta el anaquel de quien se fue (en su tablero: tomado desde hace rato).
      for (const [p, ido] of contadorIdo) {
        if (ido.suelto || fallas.supervisorSueltaAnaquelTras === undefined || turno - ido.turno < fallas.supervisorSueltaAnaquelTras) continue;
        const sup = supervisores[0] ?? 'cap';
        const r = await llamar('supervisor.soltar_anaquel', () => cola(sup).release(folio, { aisle_id: ido.aisle, pass: ido.pass, reason: `${p} se fue` }));
        actividad = true;
        ido.suelto = true;
        if (r.error) {
          tropiezos.push(`${sup} soltar ${ido.anaquel}: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
          continue;
        }
        const reg = idos.find((x) => x.persona === p && x.soltado_en === null);
        if (reg) reg.soltado_en = turno;
        version++;
        anota(sup, `soltó ${ido.anaquel}, que tenía ${p}`);
        // Alguien tiene que terminarlo: el supervisor se lo pide a quien ya había terminado («Dame el siguiente»).
        for (const c of contadores)
          if (c !== p && !contadorIdo.has(c) && !contando.has(c)) {
            contando.add(c);
            trabajo.set(c, null);
            anota(c, 'vuelve a pedir anaquel (se lo pidió el supervisor)');
          }
      }

      // Recontadores y supervisores: tomar una tarea, o hacer la que traen.
      for (const p of [...recontadores, ...supervisores]) {
        if (recontadorIdo.has(p)) continue; // se fue con una tarea en la mano
        const t = tarea.get(p) ?? null;
        if (!t) {
          if (vistaSinTareas.get(p) === version) continue; // no ha pasado nada desde que no encontró tarea
          const r = await llamar('recontar.siguiente', () => rec(p).siguiente(folio));
          if (r.error) {
            tropiezos.push(`${p} «siguiente»: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
            vistaSinTareas.set(p, version);
            continue;
          }
          if (r.ok.tarea) {
            actividad = true;
            tarea.set(p, r.ok.tarea);
            tomo(p, r.ok.tarea);
          } else vistaSinTareas.set(p, version);
          continue;
        }
        actividad = true;
        const llave = llaveDeLaTarea(t);
        let dto = llave ? contestar(t, llave) : null;
        // `[ICR.R2d]` Con el teléfono nuevo, un recuento en 0 se dice con «No hay».
        if (dto && fallas.noHayConBoton && !dto.vistos && (dto.cantidad === 0 || dto.encontrado === 0)) dto = { none_found: true };
        if (!llave || !dto) {
          tropiezos.push(`${p}: la tarea ${t.tipo} no dice dónde o de qué (${JSON.stringify({ producto: t.producto?.sku, anaquel: t.anaquel?.codigo, nivel: t.nivel?.codigo, donde: t.donde_se_anoto.map((d) => d.codigo) })})`);
          await llamar('recontar.soltar', () => rec(p).soltar(folio, t.tarea_id));
          tarea.set(p, null);
          vistaSinTareas.set(p, version);
          continue;
        }
        if ((fallas.otroIntenta?.includes(llave) || fallas.otroIntenta?.includes('*')) && !otroYaIntento.has(llave)) {
          // `[ICR.13+13.O7]` Otra persona quiere hacer la tarea que éste trae tomada.
          otroYaIntento.add(llave);
          const otro = [...recontadores, ...supervisores].find((x) => x !== p && !recontadorIdo.has(x));
          const suDto = dto;
          if (otro) intento(otro, `hacer la tarea de ${p}|${llave}`, await llamar('recontar.hacer_ajena', () => rec(otro).hacer(folio, t.tarea_id, suDto)));
        }
        let r = await llamar(`recontar.hacer.${t.tipo}`, () => rec(p).hacer(folio, t.tarea_id, dto!));
        if (r.error?.codigo === PRODUCTO_FUERA_DEL_FOLIO && dto.vistos) {
          // Deuda declarada de C2: el barrido no da de alta un producto que no es renglón del folio. La persona lo
          // reporta y anota lo demás; aquí queda en `fuera_del_folio`.
          const renglones = new Set(((await knex('commercial.inventory_count_items').where({ count_id: folio }).select('product_id')) as { product_id: string }[]).map((x) => x.product_id));
          const fuera = dto.vistos.filter((v) => !renglones.has(v.product_id));
          for (const v of fuera) fuera_del_folio.push(`${llave}: ${skus.find((s) => productoDe[s] === v.product_id) ?? v.product_id} ×${v.cantidad}`);
          dto = { vistos: dto.vistos.filter((v) => renglones.has(v.product_id)) };
          r = await llamar(`recontar.hacer.${t.tipo}`, () => rec(p).hacer(folio, t.tarea_id, dto!));
        }
        if (r.error?.codigo === 'TAREA_CANCELADA') {
          // El motor la canceló mientras la traía (p. ej. el 2.º error de esa muestra): la pantalla pide la siguiente.
          canceladas_en_la_mano.push(`${p}: ${llave}`);
          anota(p, `su tarea ${llave} se canceló`);
          tarea.set(p, null);
          continue;
        }
        if (r.error) {
          tropiezos.push(`${p} hacer ${llave}: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
          await llamar('recontar.soltar', () => rec(p).soltar(folio, t.tarea_id));
          tarea.set(p, null);
          vistaSinTareas.set(p, version);
          continue;
        }
        version++;
        const dicho = dto.vistos ? `${dto.vistos.length} vistos` : String(dto.cantidad ?? dto.encontrado);
        anota(p, `hizo ${llave} → ${dicho}`);
        if (r.ok.motor !== 'al_dia') {
          if (fallas.motorFalla) anota('motor', `quedó ${r.ok.motor} después de ${llave}`);
          else tropiezos.push(`${p} hizo ${llave} y el motor quedó ${r.ok.motor}`);
        }
        if (fallas.recuentoReenviado?.includes(llave) || fallas.recuentoReenviado?.includes('*')) {
          // `[ICR.13+13.O7]` El teléfono manda dos veces el mismo recuento (reintento de red).
          const suDto = dto;
          intento(p, `reenvío del recuento|${llave}`, await llamar('recontar.reenviar', () => rec(p).hacer(folio, t.tarea_id, suDto)));
        }
        const sig = r.ok.siguiente?.tarea ?? null;
        tarea.set(p, sig);
        if (sig) tomo(p, sig);
        else vistaSinTareas.set(p, version);
      }

      // `[ICR.13+13.O7]` El supervisor suelta la tarea de quien se fue.
      for (const [p, ido] of recontadorIdo) {
        if (ido.suelto || fallas.supervisorSueltaTareaTras === undefined || turno - ido.turno < fallas.supervisorSueltaTareaTras) continue;
        const sup = supervisores[0] ?? 'cap';
        const r = await llamar('supervisor.soltar_tarea', () => rec(sup).soltar(folio, ido.tarea_id));
        actividad = true;
        ido.suelto = true;
        if (r.error) {
          tropiezos.push(`${sup} soltar la tarea ${ido.llave}: ${r.error.status} ${r.error.codigo} ${r.error.mensaje}`);
          continue;
        }
        const reg = idos.find((x) => x.persona === p && x.soltado_en === null);
        if (reg) reg.soltado_en = turno;
        version++;
        anota(sup, `soltó la tarea ${ido.llave}, que tenía ${p}`);
      }

      // El alto temprano: ¿se escribió la pausa? Se anota en qué momento del conteo llegó.
      if (!alto) {
        const f = await knex('commercial.inventory_counts').where({ id: folio }).first('paused_until');
        if (f?.paused_until) {
          const porEstado = (await knex('commercial.inventory_count_rack_state').where({ count_id: folio, pass: 1 }).whereNotNull('aisle_id').groupBy('status').select('status').count('* as n')) as unknown as { status: string; n: string }[];
          const cuantos = (s: string) => Number(porEstado.find((x) => x.status === s)?.n ?? 0);
          alto = {
            turno, anaqueles: almacen.anaqueles.length, anaqueles_cerrados: cuantos('done'), anaqueles_libres: cuantos('free'), anaqueles_tomados: cuantos('taken'),
            contadores_contando: contando.size, alguien_espero: false,
          };
          anota('motor', `ALTO TEMPRANO: ${alto.anaqueles_cerrados} de ${alto.anaqueles} anaqueles cerrados, ${alto.anaqueles_libres} libres, ${alto.anaqueles_tomados} tomados; ${contando.size} contadores contando`);
        }
      }
      // S6 · El reloj del simulador: pasados los turnos de la pausa, «ya pasaron los 15 minutos».
      if (pausaDesde !== null && !pausaLevantada && turno - pausaDesde >= turnosDePausa) {
        await knex('commercial.inventory_counts').where({ id: folio }).update({ paused_until: knex.raw(`clock_timestamp() - interval '1 second'`) });
        pausaLevantada = true;
        actividad = true;
        anota('reloj', 'pasaron los 15 minutos de la pausa');
      }

      // Mientras el supervisor tenga algo que soltar más adelante, el piso no está quieto.
      const esperaAlSupervisor =
        (fallas.supervisorSueltaAnaquelTras !== undefined && [...contadorIdo.values()].some((x) => !x.suelto)) ||
        (fallas.supervisorSueltaTareaTras !== undefined && [...recontadorIdo.values()].some((x) => !x.suelto));
      if (actividad || alguienVaLento || esperaAlSupervisor) quietos = 0;
      else if (++quietos >= 2) break;
    }
    if (turno > max) tropiezos.push(`el piso no terminó en ${max} turnos: siguen contando ${[...contando].join(', ') || 'nadie'}`);
    for (const p of contando) if (enPausa.has(p)) tropiezos.push(`${p} se quedó esperando la pausa`);
  } finally {
    if (fallas.motorFalla) await knex.raw('DROP TRIGGER IF EXISTS sim13_motor_falla ON commercial.inventory_count_recounts').catch(() => undefined);
    Logger.prototype.error = original.error;
    Logger.prototype.warn = original.warn;
    Logger.prototype.log = original.log;
  }

  const contexto: ContextoDelPiso = { folio, usuario, productoDe, nivelDe, anaquelDe, prefijoSku, envios };
  const lectura = await leerElPiso(knex, contexto);
  const estado = await intentar(rec(supervisores[0] ?? 'cap').estado(folio));
  if (estado.error) tropiezos.push(`el estado del supervisor: ${estado.error.status} ${estado.error.codigo} ${estado.error.mensaje}`);
  const r: ResultadoDelPiso = {
    ...lectura,
    escenario: clave,
    contexto,
    verdad,
    kepler: { ...almacen.kepler },
    guion,
    tropiezos,
    errores_del_sistema,
    fuera_del_folio,
    recuentos_sin_lugar,
    canceladas_en_la_mano,
    intentos,
    idos,
    estado: estado.ok,
    alto,
    tiempos,
    turnos: turno,
    llamadas,
    ms: Date.now() - t0,
    huella: [],
  };
  r.huella = huellaDe(r);
  return r;
}

/**
 * S7 · Lo que quedó escrito, leído de la base y con nombres. Sólo lee: se puede llamar dentro de una transacción
 * que después se revierte (para romper la base a propósito y ver que el veredicto cambia).
 */
export async function leerElPiso(db: Knex | Knex.Transaction, c: ContextoDelPiso): Promise<Lectura> {
  const rec = await reconstruir13(db as Knex.Transaction, c.folio);
  const d = diagnosticar13(rec);
  const { l, r } = rec;

  const persona = new Map(Object.entries(c.usuario).map(([p, uid]) => [uid, p]));
  const anaquel = new Map(Object.entries(c.anaquelDe).map(([a, aisle]) => [aisle, a]));
  const nivel = new Map(Object.entries(c.nivelDe).map(([k, bin]) => [bin, k]));
  const skuDeProducto = new Map(Object.entries(c.productoDe).map(([s, pid]) => [pid, s]));
  const skuDeItem = new Map<string, Sku>();
  const ajenos: string[] = [];
  for (const i of l.items) {
    const s = i.product_id ? skuDeProducto.get(i.product_id) : undefined;
    if (s) skuDeItem.set(i.item_id, s);
    else ajenos.push(i.item_id);
  }
  const P = (uid: string | null) => (uid ? (persona.get(uid) ?? `uid:${uid.slice(0, 8)}`) : null);
  const A = (aisle: string | null) => (aisle ? (anaquel.get(aisle) ?? `anaquel:${aisle.slice(0, 8)}`) : '—');
  const N = (bin: string | null) => (bin ? (nivel.get(bin) ?? `nivel:${bin.slice(0, 8)}`) : '—');
  const S = (item: string | null) => (item ? (skuDeItem.get(item) ?? `renglon:${item.slice(0, 8)}`) : VACIO);
  /** En un texto libre (los detalles del acta): cada uuid conocido, por su nombre. */
  const nombrar = (texto: string) =>
    texto
      // `anaquel|nivel` (así nombra el modelo un nivel): el id del anaquel es también el de uno de sus niveles,
      // así que el par se nombra junto y primero.
      .replace(PAR_DE_UUIDS, (m, a: string, n: string) => (anaquel.has(a) && nivel.has(n) ? (nivel.get(n) as string) : m))
      .replace(UUID_EN_TEXTO, (u) => persona.get(u) ?? skuDeItem.get(u) ?? anaquel.get(u) ?? nivel.get(u) ?? `?${u.slice(0, 8)}`);
  const llaveNombrada = (f: { list: string; item_id: string | null; bin_id: string | null; aisle_id: string | null }): string => {
    if (f.list === 'dirigido' || f.list === 'tercer_conteo' || f.list === 'busqueda') return `${f.list}|${S(f.item_id)}`;
    if (f.list === 'barrido') return `barrido|${A(f.aisle_id)}`;
    return `${f.list}|${N(f.bin_id)}|${S(f.item_id)}`;
  };
  /** La llave del modelo (`tipo|ids…`), con nombres. */
  const nombrarLlave = (k: string): string => {
    const [tipo, ...resto] = k.split('|');
    if (tipo === 'dirigido' || tipo === 'tercer_conteo' || tipo === 'busqueda') return `${tipo}|${S(resto[0])}`;
    if (tipo === 'barrido') return `barrido|${A(resto[0])}`;
    return `${tipo}|${N(resto[1])}|${resto[2] === VACIO ? VACIO : S(resto[2])}`;
  };

  const finalesPorItem = r.folio.finales();
  const finales: Record<Sku, number> = {};
  for (const [item, q] of Object.entries(finalesPorItem)) {
    const s = skuDeItem.get(item);
    if (s) finales[s] = q;
  }
  const acta = r.folio.acta();
  const actaConNombres: EstadoActa = { ...acta, condiciones: acta.condiciones.map((x) => ({ ...x, detalle: nombrar(x.detalle) })) };
  const veredictos: Lectura['veredictos'] = {};
  for (const v of r.folio.veredictos()) veredictos[P(v.persona) ?? v.persona] = { ronda: v.ronda, errores: v.errores, veredicto: v.veredicto };

  const tareas: TareaLeida[] = l.tareas
    .map((f) => ({
      llave: llaveNombrada(f),
      tipo: f.list,
      estado: f.status,
      por: P(f.recounted_by ?? f.taken_by),
      cantidad: f.quantity,
      ronda: f.sample_round,
      de: P(f.reviewed_user_id),
      motivo: f.cancel_reason,
    }))
    .sort((x, y) => (x.llave + x.estado < y.llave + y.estado ? -1 : 1));

  // Regla 1, con lo que el simulador mandó: cada envío está aceptado (en la base, con su cantidad) o rechazado con motivo.
  const enLaBase = new Map(l.capturas.filter((x) => x.slot === 'count_1').map((x) => [x.scan_uuid, x]));
  const regla1: string[] = [];
  const enviados = new Set<string>();
  for (const e of c.envios) {
    enviados.add(e.scan_uuid);
    const b = enLaBase.get(e.scan_uuid);
    const donde = `${e.por} ${e.anaquel}-${e.nivel} ${e.sku} ×${e.cantidad}`;
    if (e.rechazo) {
      if (b) regla1.push(`${donde}: se rechazó (${e.rechazo.codigo}) y aun así está en la base`);
      if (!e.rechazo.codigo || e.rechazo.codigo === 'SIN_CODIGO') regla1.push(`${donde}: rechazado sin código`);
    } else if (!b) regla1.push(`${donde}: se aceptó y no está en la base`);
    // La cantidad es la CONVERTIDA a la unidad de Kepler (`quantity_native`): `quantity` es lo tecleado, en la unidad que se eligió.
    else if (Number(b.quantity_native) !== e.cantidad) regla1.push(`${donde}: en la base quedó ${String(b.quantity_native)}`);
  }
  for (const [u, b] of enLaBase) if (!enviados.has(u)) regla1.push(`captura ${P(b.applied_by ?? null) ?? '?'} ${N(b.bin_id ?? null)} ${S(b.item_id)}: está en la base y ningún teléfono la mandó`);

  // ── Reglas 3 y 4, en la BASE y por un camino propio ──
  // 3 · cada nivel cerrado tiene captura o un «vacío» declarado por una persona (y nada entra a un anaquel cerrado).
  // 4 · un nivel tiene un solo dueño: lo contó UNA persona, y es a quien la cola se lo cedió o quien tuvo el anaquel.
  const duenos = (await db('commercial.inventory_count_level_owner').where({ count_id: c.folio, pass: 1 }).select('bin_id', 'owner_user_id')) as { bin_id: string; owner_user_id: string }[];
  const tenencia = (await db('commercial.inventory_count_rack_state').where({ count_id: c.folio, pass: 1 }).select('aisle_id', 'held_by')) as { aisle_id: string | null; held_by: string[] | null }[];
  const reglas3y4: Violacion[] = [];
  const quienCapturo = new Map<string, Set<string>>();
  for (const x of capturasVivasConNivel(l.capturas.filter((y) => y.slot === 'count_1'))) {
    if (!x.bin_id) continue;
    const s = quienCapturo.get(x.bin_id) ?? new Set<string>();
    s.add(x.applied_by ?? '');
    quienCapturo.set(x.bin_id, s);
  }
  const vacioDe = new Map(l.vacios.map((v) => [v.bin_id, v.declared_by]));
  const cierreDe = new Map(l.racks.filter((x) => x.pass === 1 && x.status === 'done' && x.aisle_id).map((x) => [x.aisle_id as string, x]));
  const cedidoA = new Map(duenos.map((o) => [o.bin_id, o.owner_user_id]));
  const tuvieron = new Map(tenencia.filter((t) => t.aisle_id).map((t) => [t.aisle_id as string, new Set(t.held_by ?? [])]));
  for (const n of l.niveles) {
    const cap = quienCapturo.get(n.bin_id);
    const vac = vacioDe.get(n.bin_id);
    if (cierreDe.has(n.aisle_id) && !cap?.size && !vac) reglas3y4.push({ regla: 3, detalle: `${N(n.bin_id)} está en un anaquel cerrado, sin captura ni «vacío» declarado` });
    if (cap?.size && vac) reglas3y4.push({ regla: 3, detalle: `${N(n.bin_id)} se declaró vacío (${P(vac)}) y tiene capturas vivas` });
    const gente = new Set([...(cap ?? []), ...(vac ? [vac] : [])]);
    if (gente.size > 1) reglas3y4.push({ regla: 4, detalle: `${N(n.bin_id)} lo contaron ${[...gente].map((g) => P(g)).sort().join(' y ')}` });
    const dueno = cedidoA.get(n.bin_id);
    for (const g of gente) {
      if (dueno ? g !== dueno : !tuvieron.get(n.aisle_id)?.has(g))
        reglas3y4.push({ regla: 4, detalle: `${N(n.bin_id)}: ${P(g)} contó ahí y ${dueno ? `la cola se lo cedió a ${P(dueno)}` : 'nunca tuvo ese anaquel'}` });
    }
  }
  for (const x of l.capturas) {
    if (x.slot !== 'count_1' || !x.aisle_id) continue;
    const cierre = cierreDe.get(x.aisle_id);
    if (cierre?.finished_at && msDe(x.applied_at) > msDe(cierre.finished_at)) reglas3y4.push({ regla: 3, detalle: `captura de ${P(x.applied_by ?? null)} en ${N(x.bin_id ?? null)} después de que cerró su anaquel` });
  }

  const contadores = l.roles.filter((x) => x.rol === 'counter');
  const pide = r.folio.pendientes();
  // `[ICR.R2d]` La marca «No hay», leída de la base por su lado (la bitácora reconstruida no la trae).
  const marcadas = await db.raw(
    `SELECT 'captura' AS de, l.item_id, l.bin_id, NULL::text AS list, NULL::uuid AS aisle_id FROM commercial.inventory_count_scan_log l WHERE l.count_id = ? AND l.none_found
     UNION ALL SELECT 'recuento', r.item_id, r.bin_id, r.list, r.aisle_id FROM commercial.inventory_count_recounts r WHERE r.count_id = ? AND r.none_found`,
    [c.folio, c.folio],
  );
  const no_hay = (marcadas.rows as { de: string; item_id: string | null; bin_id: string | null; list: string | null; aisle_id: string | null }[])
    .map((m) => (m.de === 'captura' ? `captura|${N(m.bin_id)}|${S(m.item_id)}` : llaveNombrada({ list: m.list ?? '', item_id: m.item_id, bin_id: m.bin_id, aisle_id: m.aisle_id })))
    .sort();
  return {
    finales,
    ajenos,
    acta: actaConNombres,
    veredictos,
    tareas,
    no_hay,
    capturas: l.capturas.map((x) => `${P(x.applied_by ?? null)}|${N(x.bin_id ?? null)}|${S(x.item_id)}|${String(Number(x.quantity_native))}|${x.slot}|${String(x.capture_kind ?? '')}`).sort(),
    vacios: l.vacios.map((v) => `${N(v.bin_id)}|${P(v.declared_by)}`).sort(),
    cierres: l.racks.filter((x) => x.pass === 1 && x.status === 'done').map((x) => `${A(x.aisle_id)}|${P(x.finished_by)}`).sort(),
    terminos: contadores.filter((x) => x.work_finished_at).map((x) => P(x.user_id) ?? x.user_id).sort(),
    pausado: l.folio.paused_until != null,
    salud: {
      motor: { faltan: d.faltan.map(([k]) => nombrarLlave(k)).sort(), sobran: d.sobran.map(([k]) => nombrarLlave(k)).sort() },
      inconsistencias: d.inconsistencias.map((x) => `${x.codigo} · ${x.entrada}${x.ref ? ` ${x.ref}` : ''} · ${nombrar(x.motivo)}`),
      no_modelado: d.no_modelado.map(nombrar),
      no_cuadran: d.capturas_vs_count_1.no_cuadran.map((x) => `${S(x.item_id)}: capturas ${x.modelo}, count_1 ${String(x.servicio)}`),
      violaciones: verificarReglas(r.folio.bitacora, { finales: finalesPorItem, exactitud_inferior: acta.exactitud.inferior })
        .filter((v) => REGLAS_DE_LA_RECONSTRUCCION.has(v.regla))
        .map((v) => ({ regla: v.regla, detalle: nombrar(v.detalle) })),
      reglas3y4,
      regla1,
      vivas: pide.map((t) => `${t.tipo}:${t.estado}`).sort(),
      sin_terminar: contadores.filter((x) => !x.work_finished_at).map((x) => P(x.user_id) ?? x.user_id).sort(),
    },
  };
}

/** Por qué un piso NO está sano. Vacío = sano: nada tropezó, nada quedó a medias y las 8 reglas están intactas. */
export function porQueNoEstaSano(r: Lectura & Partial<Pick<ResultadoDelPiso, 'tropiezos' | 'errores_del_sistema'>>): string[] {
  const m: string[] = [];
  for (const t of r.tropiezos ?? []) m.push(`tropiezo: ${t}`);
  for (const t of r.errores_del_sistema ?? []) m.push(`error del sistema: ${t}`);
  for (const k of r.salud.motor.faltan) m.push(`motor: falta la tarea ${k}`);
  for (const k of r.salud.motor.sobran) m.push(`motor: sobra la tarea ${k}`);
  for (const x of r.salud.inconsistencias) m.push(`inconsistencia: ${x}`);
  for (const x of r.salud.no_modelado) m.push(`no modelado: ${x}`);
  for (const x of r.salud.no_cuadran) m.push(`capturas contra count_1: ${x}`);
  for (const v of r.salud.violaciones) m.push(`regla ${v.regla}: ${v.detalle}`);
  for (const v of r.salud.reglas3y4) m.push(`regla ${v.regla} (en la base): ${v.detalle}`);
  for (const x of r.salud.regla1) m.push(`regla 1: ${x}`);
  for (const x of r.salud.vivas) m.push(`tarea viva al terminar: ${x}`);
  for (const p of r.salud.sin_terminar) m.push(`contador sin terminar: ${p}`);
  for (const x of r.ajenos) m.push(`renglón ajeno al escenario: ${x}`);
  return m;
}

/** Los productos cuyo número final NO es la verdad física. */
export function contraLaVerdad(r: Pick<ResultadoDelPiso, 'finales' | 'verdad' | 'kepler'>): { sku: Sku; final: number | null; verdad: number; kepler: number | null }[] {
  const out: { sku: Sku; final: number | null; verdad: number; kepler: number | null }[] = [];
  for (const s of [...new Set([...Object.keys(r.verdad), ...Object.keys(r.kepler), ...Object.keys(r.finales)])].sort()) {
    const f = r.finales[s] ?? null;
    const v = r.verdad[s] ?? 0;
    if (f !== v) out.push({ sku: s, final: f, verdad: v, kepler: r.kepler[s] ?? null });
  }
  return out;
}

/** Lo que quedó y lo que pasó, con nombres y sin horas ni identificadores. */
function huellaDe(r: ResultadoDelPiso): string[] {
  const h: string[] = [];
  for (const g of r.guion) h.push(`guion|${g}`);
  for (const [s, q] of Object.entries(r.finales).sort()) h.push(`final|${s}|${q}`);
  for (const t of r.tareas) h.push(`tarea|${t.llave}|${String(t.estado)}|${String(t.por)}|${String(t.cantidad)}|${String(t.ronda)}|${String(t.de)}|${String(t.motivo)}`);
  for (const [p, v] of Object.entries(r.veredictos).sort()) h.push(`veredicto|${p}|${v.ronda}|${v.errores}|${v.veredicto}`);
  for (const x of r.acta.condiciones) h.push(`acta|${x.numero}|${String(x.medida)}|${String(x.cumple)}|${x.detalle}`);
  h.push(`acta|cumple|${String(r.acta.cumple)}`);
  h.push(`exactitud|${JSON.stringify(r.acta.exactitud)}`);
  for (const x of r.capturas) h.push(`captura|${x}`);
  for (const x of r.vacios) h.push(`vacio|${x}`);
  for (const x of r.cierres) h.push(`cierre|${x}`);
  for (const x of r.terminos) h.push(`termino|${x}`);
  h.push(`pausado|${String(r.pausado)}`);
  for (const x of porQueNoEstaSano(r)) h.push(`no sano|${x}`);
  return h;
}
