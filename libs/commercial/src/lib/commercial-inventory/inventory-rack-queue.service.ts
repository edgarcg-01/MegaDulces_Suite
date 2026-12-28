import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';
import {
  faltaParaCerrar,
  leerLoCuentaOtro,
  type LoCuentaOtro,
  nivelesConEstado,
  nivelesDeclaradosVacios,
  nivelesDelRack,
  nivelesVisitados,
  NIVELES_SIN_DECLARAR,
  NIVEL_VACIO_CON_CAPTURAS,
  type NivelDelRack,
} from './niveles-del-rack';
import { avisosAlCerrar, CONFIRMA_EL_CIERRE, sinConfirmar } from './avisos-al-cerrar';
import {
  aplicarEncontrados,
  leerMapaDelConteo,
  quitarPropuestasDelRack,
  type MapaDelConteo,
} from './mapa-del-conteo';
import {
  asignarAyudaPorNiveles,
  ayudaAbiertaDe,
  ayudaPorNivelesLista,
  cerrarMiParte,
  personasEnEspera,
  repartoDelAnaquel,
  type AyudaPorNiveles,
  type CierreDeMiParte,
  type PersonaEnEspera,
  type RepartoDelAnaquel,
} from './inventory-level-help.service';
import { catalogoDelTelefono, type FilaDelCatalogoDelTelefono } from './catalogo-del-telefono';
import { condicionDeReserva, leerReserva, prohibidasPara, primeroLoReservado } from './reserva-por-tipo';
import { leerEquipos, primeroMiPasillo } from './equipos-por-pasillo';
import { formaDePasar, pasarAnaquel, type AnaquelPasado, type PasarAnaquelDto } from './pasar-anaquel';
import { condicionDePreconteo, enPreconteo, MOTIVO_SIN_PRECONTEO } from './preconteo';
import { selloExiste } from './trece-mas-trece/entradas-de-la-base';
import { leerParametrosDelMetodo, METODO_13_13 } from './trece-mas-trece/metodo';
import { reconciliar13, type ResultadoReconciliacion } from './trece-mas-trece/reconciliador';

/**
 * ⭐⭐ `[ICR.M8]` — **UN RACK TIENE UN SOLO DUEÑO A LA VEZ.**
 *
 * La cola de toma de rack del conteo físico, acordada con Edgar el 2026-11-27
 * (`FASE_ICR_ANEXO_CONTEO_TRIMESTRAL_2026-11-27.md` §4). El contador entra, el sistema le entrega
 * **el siguiente rack libre en orden de recorrido** y se lo bloquea; cuenta; marca «terminé este
 * rack»; el sistema le entrega el siguiente.
 *
 * **No hay duplicados por construcción**: tomar un rack es exclusivo. **No hay racks olvidados**:
 * todos están en la cola, incluido el montón «sin rack». **Nadie pregunta qué sigue.** Y el que
 * es rápido toma más, así que la carga se empareja sola.
 *
 * ── Por qué una cola y no un reparto ────────────────────────────────────────────────────────
 *
 * El reparto por pasillo **ya existe entero** (`inventory-team.service.ts`, PA.3: equipos parejos
 * por pasillo en `commercial.inventory_count_assignments.aisle_id`) y este servicio **no lo
 * reemplaza**. Lo que faltaba no era el reparto: era el **estado** (libre / tomado por quién /
 * terminado) y el **orden**. Un reparto estático le da a cada quien lo mismo aunque uno termine
 * en una hora y otro en seis; la cola lo empareja sola y, sobre todo, **dice cuándo un rack ya se
 * contó**, que es lo que distingue «no está» de «nadie llegó» (F32).
 *
 * ── Dónde vive la exclusividad: en la base ──────────────────────────────────────────────────
 *
 * Tomar un rack es una **carrera**: dos personas pueden apretar «dame el siguiente» en el mismo
 * milisegundo. Eso NO se resuelve con un `if` en JavaScript —entre el `SELECT` que ve «libre» y
 * el `UPDATE` que lo toma cabe la petición de la otra persona—. Se resuelve con:
 *
 *  1. una **fila única** por `(folio, rack, vuelta)` (`commercial_inv_rack_state_unica`, con
 *     `NULLS NOT DISTINCT` para que el montón «sin rack» sea UNA fila y no una por pedido), y
 *  2. **`FOR UPDATE ... SKIP LOCKED`** sobre esa fila: el segundo que llega no espera al primero,
 *     se lleva la siguiente libre.
 *
 * El `CHECK ck_rack_state_dueno_coherente` cierra el resto: `taken` sin dueño no se puede
 * escribir.
 *
 * ── Las tres reglas que el código NO puede relajar ──────────────────────────────────────────
 *
 *  · **La segunda vuelta nunca cae en quien hizo la primera** de ESE rack (§4.6). No previene una
 *    confusión: previene que el doble conteo ciego sea teatro. Con una sola persona no hay dos
 *    testigos, hay uno escribiendo dos veces. Vale también para `unirse`.
 *  · **Liberar no borra lo capturado** (§4.6). Las capturas viven en
 *    `commercial.inventory_count_scan_log` y este servicio no las toca nunca; quien tome el rack
 *    después **ve qué productos** ya se contaron ahí, para continuar y no recomenzar.
 *  · **Unirse es explícito, nunca automático** (§4.6). Sólo cuando la cola no tiene nada libre
 *    para esa persona.
 *
 * ── ⚠️ Lo que este servicio da por cierto, y hay que enganchar ───────────────────────────────
 *
 *  · La captura sigue yendo por `submitCount`, que recibe `aisle_id` = **dónde está parada la
 *    persona** (`[ICR.M3]`). El rack que entrega esta cola es exactamente ese `aisle_id`.
 *  · `submitCount` elige la vuelta con `capture_pass ?? inventory_counts.current_pass`, que es
 *    **del folio**. La cola lleva la vuelta **por rack** (§4.6: un rack pasa a su segunda en
 *    cuanto cierra la primera, sin esperar al folio). Por eso `takeNext` devuelve `pass`: la
 *    pantalla tiene que mandarlo como `capture_pass`, o las capturas de la segunda vuelta de un
 *    rack caerán en `count_1` mientras el folio siga en la vuelta 1.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo que se le muestra a la persona cuando no hay rack: el montón es un rack más, sin código. */
export const SIN_RACK = 'Sin rack';

export interface RackDeLaCola {
  /** `null` = el montón «sin rack», que es un rack más y va el último de la cola. */
  aisle_id: string | null;
  code: string;
  name: string | null;
  /** La vuelta DE ESTE RACK, no la del folio. Se manda como `capture_pass` al capturar. */
  pass: number;
  walk_sequence: number | null;
  taken_at: string | null;
  /** Qué productos ya se contaron en este rack en esta vuelta (sin cantidades: el conteo es ciego). */
  ya_contado?: { product_id: string | null; product_sku: string | null; name: string | null }[];
  /**
   * ⭐ `[ICR.Z1.3]` Los niveles del rack (sus `warehouse_bins` activos, en orden) y el estado de
   * cada uno en ESTA vuelta: `contado` · `vacio` (declarado al cerrar) · `pendiente`. Vacío en el
   * montón «sin rack». Es la tira «TC06 · nivel 2 de 5» de la pantalla. Sin cantidades.
   */
  niveles?: NivelDelRack[];
  /**
   * ⭐ `[ICR.Z1.16]` Si el anaquel se partió para dar ayuda: qué niveles son míos y quién más cuenta
   * aquí (con los suyos). Es el aviso «Te ayuda Pedro con los niveles 4 y 5». Ausente = sin partir.
   */
  reparto?: RepartoDelAnaquel;
}

export interface TomarSiguienteRespuesta {
  /**
   * `ayuda` (`[ICR.Z1.16]`) = no había anaquel libre: la cola te dio niveles de un anaquel tomado
   * (`ayuda`). `recontador` = tampoco había qué partir: ve con tu supervisor por la lista de recuento.
   * `sin_libres`/`terminado` sólo salen sin la migración `20261202071719` (comportamiento anterior).
   *
   * ⭐ `[ICR.13+13.O6.C1]` En un folio 13+13: `terminado` = la cola no tiene nada para ti y tu trabajo de
   * conteo quedó cerrado (de ahí se sortea tu muestra); `pausado` = alto temprano (D-F10), la cola no entrega
   * anaqueles hasta `pausa.hasta`; un recontador de fuera recibe `recontador` (no cuenta anaqueles).
   */
  estado: 'asignado' | 'ya_era_tuyo' | 'sin_libres' | 'terminado' | 'ayuda' | 'recontador' | 'pausado' | 'preconteo';
  /** `[ICR.13+13.O6.C1]` Sólo en `pausado`: hasta cuándo y por qué. */
  pausa?: { hasta: string; motivo: string | null };
  /** `[ICR.Z1.16]` Sólo en `ayuda`: el anaquel, mis niveles, de quién salieron y los que él sigue contando. */
  ayuda?: AyudaPorNiveles;
  rack: RackDeLaCola | null;
  /** Racks libres que quedan en la cola para CUALQUIERA (no sólo para quien pregunta). */
  libres: number;
  /** Sólo en `sin_libres`: a cuáles te podés unir, y quién los tiene (§4.6). */
  puedes_unirte: { aisle_id: string | null; code: string; holder: string | null; desde: string | null }[];
  motivo?: string;
}

/** El folio, con lo único que esta cola le lee. */
interface FolioDeConteo {
  method_params?: unknown;
  id: string;
  folio: string;
  warehouse_id: string;
  status: string;
  /** `full` = conteo total (la cola reparte TODO el mapa, `[ICR.Z1.15]`); `cycle`/`adhoc` = por producto. */
  type: string | null;
  current_pass: number | string | null;
  blind_double_count: boolean | null;
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles (`undefined` sin la migración 20261202105205). */
  es_prueba?: boolean | null;
  /** `[ICR.13+13.O6]` `trece_mas_trece` o `dos_vueltas` (`undefined` sin la migración 20261204163437). */
  method?: string | null;
  /** `[ICR.PB.4]` La hora de corte; `null` en preconteo. */
  cut_at?: string | Date | null;
}

/** Lo que devuelve el `RETURNING` de tomar un rack, y lo que `rackDe` lee de la fila. */
interface FilaDeRack {
  aisle_id: string | null;
  pass: number | string;
  taken_at: string | null;
}

/** Lo mismo, cuando la consulta además devuelve quién lo tiene (`join`). */
interface FilaDeRackConDueno extends FilaDeRack {
  holder_id: string | null;
}

/** Un renglón del tablero, ya decorado por la consulta de `board`. */
interface FilaDelTablero extends FilaDeRack {
  status: string;
  finished_at: string | null;
  released_at: string | null;
  release_reason: string | null;
  held_by: string[] | null;
  code: string | null;
  name: string | null;
  walk_sequence: number | string | null;
  holder_id: string | null;
  holder_nombre: string | null;
  holder_username: string | null;
  productos_capturados: number | string | null;
  closed_empty: boolean | null;
}

/** Un rack ocupado al que alguien se puede unir. */
interface FilaOcupada extends FilaDeRack {
  code: string | null;
  name: string | null;
  holder_nombre: string | null;
  holder_username: string | null;
}

export interface CerrarRackRespuesta {
  ok: true;
  cerrado: {
    aisle_id: string | null;
    pass: number;
    /**
     * ⭐ `[ICR.M20]` Cuántos productos que el catálogo ubica en este rack **no** tienen captura
     * tuya en esta vuelta. `null` = el montón «sin rack» o un rack sin catálogo: entonces no se
     * sabe y **no se afirma nada** (regla 11). ⛔ Sin cantidades: el conteo sigue ciego.
     */
    faltan_del_catalogo: number | null;
    /** `[ICR.Z1.2]` `true` = se cerró declarándolo VACÍO a propósito (`closed_empty`). */
    vacio: boolean;
    /**
     * ⭐ `[ICR.Z1.3]` Los niveles del rack al cerrarlo: cuántos hay, cuántos se contaron y cuántos se
     * declararon vacíos. `null` = el rack no tiene niveles en el mapa (o es el montón) o se cerró vacío entero.
     */
    niveles: { total: number; contados: number; vacios: number } | null;
    /**
     * ⭐ `[ICR.Z1.16]` El anaquel está partido y quedan niveles de otra persona: se cerraron sólo LOS
     * MÍOS (`niveles` habla de ellos) y el anaquel sigue abierto. `paso_a` = a quién pasó, si yo lo
     * tenía. Ausente = el anaquel se cerró entero, como siempre.
     */
    mi_parte?: CierreDeMiParte;
  };
  siguiente: TomarSiguienteRespuesta;
}

/** `[ICR.Z1.2]` El cuerpo de «Terminé este rack». */
export interface CerrarRackPedido {
  /** El rack que se cierra; `null` = el montón «sin rack»; ausente = el que la persona trae. */
  aisle_id?: string | null;
  /**
   * `true` = «aquí no hay nada»: se cierra VACÍO a propósito. Se rechaza con 409
   * `RACK_VACIO_CON_CAPTURAS` si el rack ya tiene capturas vivas en esa vuelta.
   */
  vacio?: boolean;
  /**
   * ⭐ `[ICR.Z1.3]` Los niveles (`warehouse_bins.id`) que la persona declaró VACÍOS en la ventana de
   * «Terminé» («Nivel 4: ¿vacío?» → «Vacío»). Mandarlo —aunque sea `[]`— dice que la pantalla
   * cuenta por nivel: entonces ⛔ el rack no se cierra con un nivel sin captura viva y sin declarar
   * (409 `NIVELES_SIN_DECLARAR`, con la lista). También se exige si el rack ya tiene alguna captura
   * con nivel en esta vuelta. Ausente y sin capturas con nivel = la pantalla vieja: cierra como hoy.
   */
  niveles_vacios?: string[];
  /**
   * ⛔ `[ICR.13+13.O5]` (D2, G7) Cuántas capturas tiene el teléfono SIN SUBIR al momento de cerrar. En un folio
   * 13+13 es obligatorio y tiene que ser 0: el servidor no puede ver la cola del teléfono, pero sí puede negarse a
   * cerrar si el teléfono no declara que está vacía (409 `CIERRE_SIN_POR_SUBIR` sin el dato, `CAPTURAS_POR_SUBIR`
   * con pendientes). Una pantalla vieja no lo manda y no puede cerrar: tiene que actualizarse. En los demás
   * folios se ignora.
   */
  por_subir?: number;
  /**
   * `[ICR.8E.13]` `[ICR.8E.17]` Las claves de las preguntas del cierre que la persona ya contestó que sí
   * (`avisos-al-cerrar.ts`). Mandarlo —aunque sea `[]`— dice que la pantalla sabe preguntar: entonces, si el anaquel
   * salió igual a otro o un nivel vacío tiene productos en el mapa, 409 `CONFIRMA_EL_CIERRE` con las preguntas y el
   * anaquel sigue siendo de quien lo tiene. Ausente = pantalla anterior: cierra como siempre.
   */
  confirmados?: string[];
}

/** `[ICR.13+13.O5]` Llaves de los dos 409 del cierre con capturas por subir. */
export const CIERRE_SIN_POR_SUBIR = 'CIERRE_SIN_POR_SUBIR';
export const CAPTURAS_POR_SUBIR = 'CAPTURAS_POR_SUBIR';

/** `[ICR.Z1.2]` Llave estable del 409 de «cerrar vacío» con capturas: la pantalla la distingue de los demás 409. */
export const RACK_VACIO_CON_CAPTURAS = 'RACK_VACIO_CON_CAPTURAS';

/** `[ICR.13+13.O6.C1]` Llave del 409 de «unirse» en un folio 13+13 (regla 4: un nivel, un dueño). */
export const TRECE_UN_NIVEL_UN_DUENO = 'TRECE_UN_NIVEL_UN_DUENO';

/** `[ICR.13+13.O6.C1]` Lo que lee el contador 13+13 cuando la cola ya no tiene nada para él. */
export const TERMINADO_13 = 'Terminaste: ya no queda anaquel ni nivel para ti. Avisa a tu supervisor.';
/** `[ICR.PB.2]` Lo mismo, cuando en el folio hay tipos de ubicación reservados a otras personas. */
export const TERMINADO_13_CON_RESERVA = `${TERMINADO_13} Lo que quede sin contar está reservado a otras personas.`;
/**
 * `[ICR.PB.7]` (Edgar, 2026-12-24: quien termina la bodega «se divide» por los pasillos.) En un folio de recuento de
 * diferencias, quien acabó la bodega antes del corte NO terminó: espera el corte y sigue con el piso. El teléfono vuelve a
 * pedir solo mientras el estado sea 'preconteo'.
 */
export const BODEGA_LISTA_ESPERA_CORTE =
  'Ya no queda bodega para ti. Cuando tu supervisor haga el corte, aquí mismo te toca tu siguiente anaquel.';
/**
 * `[ICR.13+13.SIM]` Lo mismo, a quien se quedó sin anaquel SIN haber contado nada (simulacro del 7-dic: a quien llegó
 * tarde le decía «Terminaste» y no había contado un solo producto). Para el modelo terminó igual: su muestra queda vacía.
 */
export const SIN_ANAQUEL_13 = 'No quedó anaquel ni nivel para ti: ya los tienen otras personas. Avisa a tu supervisor.';

export interface UnirseRespuesta {
  ok: true;
  rack: RackDeLaCola;
  /** `true` cuando la persona ya era dueña del rack y sólo lo retomó. */
  retomado: boolean;
  soy_el_dueno: boolean;
}

export interface SoltarRackRespuesta {
  ok: true;
  rack: RackDeLaCola;
  /** ⭐ Soltar NO borra lo capturado: esto dice cuántas capturas siguen vivas. */
  capturas_conservadas: number;
}

export interface TableroDeRacks {
  folio: string;
  status: string;
  current_pass: number;
  blind_double_count: boolean;
  /** Se publica a propósito: sin orden de recorrido capturado, la cola entrega en un orden estable que NO es el del almacén. */
  sin_orden_de_recorrido: boolean;
  racks: {
    aisle_id: string | null;
    code: string;
    name: string | null;
    pass: number;
    status: string;
    walk_sequence: number | null;
    holder: { user_id: string; name: string } | null;
    taken_at: string | null;
    minutos_tomado: number | null;
    finished_at: string | null;
    released_at: string | null;
    release_reason: string | null;
    personas: number;
    productos_capturados: number;
    /** `[ICR.M54]` Cuándo entró la última captura de este anaquel en esta vuelta. */
    ultima_captura: string | null;
    /** `[ICR.M54]` Minutos de silencio: lo que distingue «contando» de «detenido». */
    minutos_sin_capturar: number | null;
    /**
     * `[ICR.Z1.2]` `true` = se cerró VACÍO a propósito; `false` = se cerró normal; `null` = no se
     * dijo (no está cerrado, o se cerró antes de que existiera la columna).
     */
    closed_empty: boolean | null;
    /** `[ICR.PB.4]` true = cerrado en el preconteo (antes del corte). */
    precontado: boolean;
    /** `[ICR.PB.4]` El sello: `null` = sin revisar (o sin columna), `intacto`, `roto`. */
    sello: 'intacto' | 'roto' | null;
    /**
     * `[ICR.PB.4]` true = quien mira el tablero contó este anaquel en el preconteo (lo tomó, lo cerró o capturó en
     * él). Es la misma regla que `SELLO_PROPIO`: la pantalla dice «Lo contaste tú» en vez de ofrecer el sello.
     */
    contado_por_mi: boolean;
    /**
     * `[ICR.PB.4]` true = anaquel de la bodega que se precuenta: todos sus niveles activos son de un tipo reservado a
     * alguien del folio (la misma regla con que la cola lo reparte en preconteo). Sin reservas, false en todos.
     */
    de_la_reserva: boolean;
  }[];
  /** `vacios` (`[ICR.Z1.2]`) = cuántos de los `terminados` se cerraron declarados vacíos. */
  resumen: { libres: number; tomados: number; terminados: number; vacios: number };
  /** `[ICR.PB.4]` true = el folio está en preconteo (sin corte). */
  preconteo?: boolean;
  /** `[ICR.PB.4]` La hora de corte (ISO), o `null` sin corte. */
  cut_at?: string | null;
  /** `[ICR.PB.4]` Los tipos reservados a alguien del folio. `medida: false` = la base todavía no guarda reservas. */
  reserva?: { medida: boolean; tipos: string[] };
  /**
   * ⭐ `[ICR.13+13.E8]` `[ICR.13+13.COMIDA]` Lo que cada persona trae en la mano FUERA del anaquel que tiene tomado
   * (`racks[].holder`), y cuándo cerró algo por última vez. Con esto el panel dice «ayudando en TE04 · nivel 3» en vez de
   * «sin anaquel», y sabe quién está libre para ir a comer (nada tomado: ni anaquel, ni nivel, ni recuento).
   * ⛔ Una base sin la tabla de niveles o sin la columna `taken_by` da su lista vacía: sin ellas la cola no parte
   * anaqueles ni reparte recuentos, así que nadie puede tenerlos.
   */
  en_la_mano: EnLaManoDelTablero;
}

/** `[ICR.13+13.E8]` `[ICR.13+13.COMIDA]` Ver `TableroDeRacks.en_la_mano`. Sin cantidades: el conteo sigue ciego. */
export interface EnLaManoDelTablero {
  /**
   * Los niveles VIVOS de un anaquel partido: dueño sin `closed_at`, en un anaquel que no se ha cerrado (la misma regla
   * que `personasEnEspera` y `ayudaAbiertaDe`). `code` = el anaquel (`TE04`); `bin_code` = la etiqueta del nivel.
   */
  niveles: { user_id: string; aisle_id: string; code: string; pass: number; bin_id: string; bin_code: string; nivel: number | null; desde: string }[];
  /** Los recuentos tomados (`inventory_count_recounts.status = 'tomada'`), por persona. */
  recuentos: { user_id: string; tomados: number }[];
  /** La última vez que cada persona cerró algo: un anaquel entero, sus niveles o un recuento. Sin renglón = nunca. */
  cierres: { user_id: string; ultimo: string }[];
}

@Injectable()
export class InventoryRackQueueService {
  private readonly logger = new Logger(InventoryRackQueueService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private userId(): string {
    const uid = this.tenantCtx.get()?.userId;
    // Fail-closed, igual que `submitCount`: sin usuario no se puede atribuir un rack, y un rack
    // sin dueño atribuible rompe la segregación del doble conteo aguas abajo.
    if (!uid) throw new ForbiddenException('Sesión sin usuario; no se puede tomar un rack.');
    return uid;
  }

  private async folioOrThrow(trx: Knex.Transaction, countId: string): Promise<FolioDeConteo> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const folio = await trx('commercial.inventory_counts').where('id', countId).first();
    if (!folio) throw new NotFoundException('Folio no encontrado');
    if (folio.status === 'reconciled' || folio.status === 'cancelled')
      throw new ConflictException(`El folio está en '${folio.status}'; su cola ya no se reparte.`);
    return folio;
  }

  /**
   * Crea las filas de cola que falten para la **primera vuelta**: una por rack activo del almacén
   * del folio, más la del montón «sin rack».
   *
   * ⭐ Se llama en CADA `takeNext` y es idempotente (`ON CONFLICT DO NOTHING` contra el índice
   * único). No es un lujo: **Yurécuaro tenía 0 racks el 2026-11-27 y los da de alta el lunes 30**,
   * y el folio del martes puede abrirse antes o después de eso. Si la cola se armara una sola vez
   * al abrir el folio, los racks dados de alta a media mañana quedarían fuera y **nadie se
   * enteraría**: no saldrían en la cola ni como pendientes.
   *
   * ⚠️ Con el catálogo vacío queda **una sola fila**: el montón. Ya no es el caso de Yurécuaro
   * —`[ICR.M8b]`, 2026-11-30: la cola pasó a `commercial.v_warehouse_racks`, derivada de las
   * ubicaciones que la gente sí captura, y ahí Yurécuaro tiene **56 racks** y Padre Hidalgo
   * **93**—, pero una sucursal sin capturar sigue siendo posible y el sistema tiene que
   * comportarse, no quedarse sin cola.
   */
  private async ensureQueue(
    trx: Knex.Transaction,
    folio: { id: string; warehouse_id: string; type?: string | null; es_prueba?: boolean | null; method?: string | null },
    uid: string,
  ): Promise<void> {
    // ⭐⭐ `[ICR.Z1.15]` En un folio TOTAL la cola reparte **todo el mapa**. Va por su propio camino.
    if (folio.type === 'full') return this.ensureQueueTotal(trx, folio, uid);
    /*
      ⭐ `[ICR.M29]` **Se siembra UNA vez por folio, no en cada petición.**

      Esto corría entero en cada «dame el siguiente rack» y en cada carga del tablero del
      supervisor: la consulta de abajo más un `INSERT … ON CONFLICT DO NOTHING` que no insertaba
      nada. Medido contra prod (folio total de Yurécuaro, 2,033 renglones, 48 racks): **23 ms**
      la siembra contra **3 ms** esta comprobación.

      ⛔ Y lo que de verdad importa no son los 20 ms: es que ese INSERT toma candados sobre
      `inventory_count_rack_state`, que es **la misma tabla en la que los contadores compiten**
      con `FOR UPDATE … SKIP LOCKED`. Un supervisor con el tablero abierto refrescando le mete
      escrituras inútiles a la tabla caliente justo mientras la gente pide racks.

      La segunda vuelta no depende de esto: cada rack la crea al cerrarse su primera (ver
      `finish`), así que una fila `free` de la vuelta 2 nunca aparece antes de tiempo.
    */
    const [{ sembrado }] = (
      await trx.raw(
        `SELECT EXISTS (
           SELECT 1 FROM commercial.inventory_count_rack_state WHERE count_id = ?
         ) AS sembrado`,
        [folio.id],
      )
    ).rows;
    if (sembrado) return;

    // ⭐⭐ `[ICR.M24]` **Sólo entran a la cola los racks que tienen algo DE ESTE FOLIO** — en los
    // folios por producto (`cycle`/`adhoc`). El folio total (`full`) ya no pasa por acá: ver
    // `ensureQueueTotal` (`[ICR.Z1.15]`).
    //
    // Esto sembraba todos los racks activos del almacén, mirara o no el folio lo que hay en
    // ellos. En un conteo total da igual —el folio trae todos los productos—, pero en uno
    // cíclico es un reparto de trabajo inexistente: medido en Yurécuaro el 2026-12-01, un folio
    // de 20 SKUs sobre 3 racks habría repartido **los 56 racks de la sucursal**, y 53 personas-
    // turno se habrían ido a pararse frente a un anaquel que este conteo no mira, con un
    // «Terminé» por cada uno.
    //
    // ⚠️ Lo que esto DEJA FUERA, dicho y no escondido: los racks sin un solo producto asignado
    // en el catálogo de ubicaciones (8 de los 56 de Yurécuaro). No se pierden las piezas que
    // haya ahí — lo que se escanee sin rack cae en el montón «sin rack», que se siembra siempre
    // y se recorre al final. Lo que se pierde es que alguien pase a MIRARLOS, y por eso el
    // conteo de excluidos se registra abajo en vez de quedar en silencio.
    // ⚠️ Va contra `warehouse_bins` y NO contra `v_warehouse_racks`, aunque la vista diga
    // exactamente esto: la vista hace `DISTINCT ON` y dos funciones de ventana sobre la tabla
    // entera antes de que el filtro por sucursal pueda aplicarse, y eso acá se paga caro.
    // Medido contra prod el 2026-12-01 con el folio total de Yurécuaro: **463 ms** con la vista
    // contra **15 ms** sin ella, misma respuesta (48 racks de 56).
    //
    // ⛔ El precio es que el `DISTINCT ON ... ORDER BY` de abajo **tiene que ser idéntico al de
    // `v_warehouse_racks`**, o la cola guardaría un `aisle_id` que la vista no reconoce y el
    // rack se quedaría sin rótulo. El control está en la prueba y se corrió contra prod: los 48
    // ids elegidos existen los 48 en la vista, cero huérfanos. Si tocás la vista, tocá esto.
    //
    // ⛔ `[ICR.T1.D5]` «Tiene producto» sale de `v_product_bin_location`, NO de
    // `bin_assignments` crudo: la unión a mano no miraba `deleted_at`, y un rack cuya ÚNICA
    // asignación se había dado de baja entraba a la cola — alguien se iba a parar frente a un
    // anaquel que este folio no mira. Esa vista no es la de racks: es una unión simple sin
    // ventanas, así que lo del párrafo anterior no aplica (los racks siguen saliendo de la tabla).
    const { rowCount: sembrados } = await trx.raw(
      `WITH bins AS (
         SELECT b.id, b.warehouse_id, b.zona, b.pasillo, b.rack, b.nivel, b.code
           FROM commercial.warehouse_bins b
          WHERE b.warehouse_id = ? AND b.active = true AND b.rack IS NOT NULL
       ),
       con_producto AS (
         SELECT DISTINCT bb.zona, bb.pasillo, bb.rack
           FROM bins bb
           JOIN commercial.v_product_bin_location asg ON asg.bin_id = bb.id
           JOIN commercial.inventory_count_items it
             ON it.product_id = asg.product_id AND it.count_id = ?
       ),
       elegidos AS (
         SELECT DISTINCT ON (b.warehouse_id, b.zona, b.pasillo, b.rack) b.id
           FROM bins b
           JOIN con_producto cp ON cp.zona    IS NOT DISTINCT FROM b.zona
                               AND cp.pasillo IS NOT DISTINCT FROM b.pasillo
                               AND cp.rack    IS NOT DISTINCT FROM b.rack
          ORDER BY b.warehouse_id, b.zona, b.pasillo, b.rack, b.nivel NULLS LAST, b.code
       )
       INSERT INTO commercial.inventory_count_rack_state
         (tenant_id, count_id, aisle_id, pass, status, created_by, updated_by)
       SELECT public.current_tenant_id(), ?, e.id, 1, 'free', ?, ?
         FROM elegidos e
       ON CONFLICT DO NOTHING`,
      [folio.warehouse_id, folio.id, folio.id, uid, uid],
    );
    if (sembrados) {
      const { rows } = await trx.raw(
        `SELECT count(*)::int AS n FROM commercial.v_warehouse_racks
          WHERE warehouse_id = ? AND active = true`,
        [folio.warehouse_id],
      );
      const enLaSucursal = Number(rows?.[0]?.n ?? 0);
      this.logger.log(
        `[ICR.M24] folio ${folio.id}: ${sembrados} rack(s) a la cola de ${enLaSucursal} de la ` +
          `sucursal; ${enLaSucursal - sembrados} quedan fuera por no tener producto de este folio`,
      );
    }
    // El montón «sin rack», siempre. Va aparte porque no sale de ninguna fila del catálogo.
    await trx.raw(
      `INSERT INTO commercial.inventory_count_rack_state
         (tenant_id, count_id, aisle_id, pass, status, created_by, updated_by)
       VALUES (public.current_tenant_id(), ?, NULL, 1, 'free', ?, ?)
       ON CONFLICT DO NOTHING`,
      [folio.id, uid, uid],
    );
  }

  /**
   * ⭐⭐ `[ICR.Z1.15]` **La cola de un folio TOTAL es el mapa entero**: todos los racks activos de
   * `commercial.warehouse_bins` del almacén, tengan o no un producto asignado, más el montón.
   *
   * Por qué: `[ICR.M24]` sembraba sólo los racks con algún producto del folio en el catálogo de
   * ubicaciones. En un cíclico es lo correcto; en el cuadre a cero es justo el hueco que el cuadre
   * existe para cerrar — **un rack que nadie visita es lo no contado**, y lo que haya ahí es
   * sobrante que nadie ve. Medido en pg-prod (sólo lectura) el 2026-12-01/02: en Yurécuaro **8 de
   * 56** racks quedaban fuera (BA02–BA04, TB15, TC06–TC09); con esto entran los **56**, y los 56 ids
   * elegidos existen en `v_warehouse_racks` (cero huérfanos). Edgar: *«lo importante es que todo
   * sea escaneado, no dónde se encuentre»*. Un rack que de verdad está vacío se cierra «vacío a
   * propósito» (`finish` con `vacio: true`, `[ICR.Z1.2]`).
   *
   * ⭐ **Y no se siembra una sola vez**: en cada llamada se buscan los racks del mapa que todavía
   * no están en la cola (una LECTURA, 6–20 ms medidos en prod con los 56 de Yurécuaro) y sólo si
   * falta alguno se escribe. Así un rack dado de alta a media mañana entra a la cola sin que nadie
   * tenga que acordarse — `[ICR.M29]` cuidaba no escribir en la tabla caliente en cada petición, y
   * eso se conserva: el INSERT sólo ocurre cuando hay algo nuevo.
   *
   * ⛔ «Ya está en la cola» se compara por el rack FÍSICO (zona, pasillo, rack), no por el id: el id
   * de un rack es su ubicación de menor nivel, y dar de alta un nivel más bajo cambiaría el id
   * elegido; comparar por id sembraría el mismo rack físico dos veces.
   *
   * ⛔ El `DISTINCT ON ... ORDER BY` es idéntico al de `v_warehouse_racks` (ver la nota de
   * `ensureQueue`): si tocás la vista, tocá esto.
   */
  private async ensureQueueTotal(
    trx: Knex.Transaction,
    folio: { id: string; warehouse_id: string; es_prueba?: boolean | null; method?: string | null },
    uid: string,
  ): Promise<void> {
    // ⭐ `[ICR.Z.PRUEBA]` Un folio de prueba reparte SÓLO sus anaqueles (`test_aisle_ids`), con todos
    // sus niveles: el rack físico (zona, pasillo, rack) de cada id elegido. Lo demás —el montón, el
    // alta a media cuenta— es igual. El filtro sólo se escribe en un folio de prueba: un folio real
    // no nombra la columna (no depende de la migración 20261202105205).
    const soloPrueba = folio.es_prueba === true;
    const { rows: faltan } = (await trx.raw(
      `WITH elegidos AS (
         SELECT DISTINCT ON (b.warehouse_id, b.zona, b.pasillo, b.rack) b.id, b.zona, b.pasillo, b.rack
           FROM commercial.warehouse_bins b
          WHERE b.warehouse_id = ? AND b.active = true AND b.rack IS NOT NULL
          ${soloPrueba
            ? `AND EXISTS (SELECT 1 FROM commercial.inventory_counts c
                             JOIN commercial.warehouse_bins t ON t.id = ANY(c.test_aisle_ids)
                            WHERE c.id = ?
                              AND t.zona    IS NOT DISTINCT FROM b.zona
                              AND t.pasillo IS NOT DISTINCT FROM b.pasillo
                              AND t.rack    IS NOT DISTINCT FROM b.rack)`
            : ''}
          ORDER BY b.warehouse_id, b.zona, b.pasillo, b.rack, b.nivel NULLS LAST, b.code
       )
       SELECT e.id
         FROM elegidos e
        WHERE NOT EXISTS (
                SELECT 1
                  FROM commercial.inventory_count_rack_state s
                  JOIN commercial.warehouse_bins q ON q.id = s.aisle_id
                 WHERE s.count_id = ?
                   AND q.zona    IS NOT DISTINCT FROM e.zona
                   AND q.pasillo IS NOT DISTINCT FROM e.pasillo
                   AND q.rack    IS NOT DISTINCT FROM e.rack)`,
      soloPrueba ? [folio.warehouse_id, folio.id, folio.id] : [folio.warehouse_id, folio.id],
    )) as { rows: { id: string }[] };

    const [{ hay_monton: hayMonton }] = (
      await trx.raw(
        `SELECT EXISTS (SELECT 1 FROM commercial.inventory_count_rack_state
                         WHERE count_id = ? AND aisle_id IS NULL) AS hay_monton`,
        [folio.id],
      )
    ).rows as { hay_monton: boolean }[];
    /*
      ⛔ `[ICR.13+13.O6.C1]` **Un folio 13+13 no tiene montón.** El 13+13 cuenta por NIVEL del croquis (§2 paso 0:
      croquis con anaqueles y niveles), y el motor no puede representar lo contado fuera de un nivel: lo declara
      «no modelado». Con el montón en la cola, a quien cierra su anaquel le tocaba el montón en vez de terminar
      (su muestra no se sorteaba), y el acta habría dicho «todos los anaqueles cerrados» con el montón abierto.
      Lo que esté fuera de los anaqueles (piso, andén) tiene que estar en el croquis como un nivel más.
      Lo encontró `trece-mas-trece/enganches.it.spec.ts` con los servicios reales.
    */
    const sinMonton = folio.method === METODO_13_13;
    if (!faltan.length && (hayMonton || sinMonton)) return;

    if (faltan.length) {
      const { rowCount } = await trx.raw(
        `INSERT INTO commercial.inventory_count_rack_state
           (tenant_id, count_id, aisle_id, pass, status, created_by, updated_by)
         SELECT public.current_tenant_id(), ?, x.id, 1, 'free', ?, ?
           FROM unnest(?::uuid[]) AS x(id)
         ON CONFLICT DO NOTHING`,
        [folio.id, uid, uid, faltan.map((f) => f.id)],
      );
      this.logger.log(
        `[ICR.Z1.15] folio ${folio.id} (total): ${rowCount ?? 0} rack(s) del mapa entran a la cola ` +
          `(${hayMonton ? 'alta a media cuenta' : 'siembra inicial'}); ` +
          (soloPrueba
            ? 'folio de PRUEBA: sólo sus anaqueles elegidos ([ICR.Z.PRUEBA])'
            : 'el folio total reparte TODO el mapa, tenga o no producto asignado'),
      );
    }
    if (!hayMonton && !sinMonton)
      await trx.raw(
        `INSERT INTO commercial.inventory_count_rack_state
           (tenant_id, count_id, aisle_id, pass, status, created_by, updated_by)
         VALUES (public.current_tenant_id(), ?, NULL, 1, 'free', ?, ?)
         ON CONFLICT DO NOTHING`,
        [folio.id, uid, uid],
      );
  }

  /** El rótulo con el que la persona reconoce su rack. El montón tiene nombre propio. */
  private static rotulo(aisleId: string | null, code: string | null, name: string | null): RackDeLaCola['code'] {
    if (!aisleId) return SIN_RACK;
    return code || name || '—';
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // 1. «Dame el siguiente»
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * `[ICR.M8]` Entrega **el siguiente rack libre en orden de recorrido**, bloqueado a nombre de
   * quien pregunta. Si ya trae uno, le devuelve ése: una persona, un rack, y cerrar la app no le
   * hace perder su trabajo.
   *
   * El orden de la cola: **primero la vuelta 1 de todos los racks**, después la 2; dentro de cada
   * vuelta, por `walk_sequence` (el recorrido del almacén), y el montón «sin rack» **al final**.
   *
   * ⭐ `[ICR.M8b]` (2026-11-30) ese orden **ya es el recorrido real**: `walk_sequence` sale de
   * `min(pick_sequence)` de las ubicaciones del rack, que es lo que la captura numeró caminando
   * el pasillo. Antes salía de `warehouse_aisles`, cuyas 4 filas tenían `grid_row = grid_col = 0`
   * —o sea ningún orden—. El desempate explícito por `code` e `id` se conserva para una sucursal
   * cuyas ubicaciones aún no tengan `pick_sequence`.
   */
  async takeNext(countId: string): Promise<TomarSiguienteRespuesta> {
    const uid = this.userId();
    // `[ICR.13+13.O6.C1]` true = esta petición cerró el trabajo de un contador 13+13: corre el motor al final.
    let recienTermino = false;
    const respuesta = await this.tk.run(async (trx): Promise<TomarSiguienteRespuesta> => {
      const folio = await this.folioOrThrow(trx, countId);

      // ⚠️ Candado por persona, como en `[GP.3]`: dos peticiones del mismo contador (dos
      // pestañas, un reintento de la red) veían las dos «no traigo ninguno» y se llevaban DOS
      // racks. Con el candado la segunda espera y ve el que ya tiene.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`icr-m8-rack:${countId}:${uid}`]);

      // ⭐ `[ICR.13+13.O6.C1]` En un 13+13 el recontador de fuera no cuenta anaqueles, y el contador que la cola ya
      // dio por terminado no recibe más (su muestra ya se sorteó sobre lo que contó).
      const es13 = folio.method === METODO_13_13;
      if (es13) {
        const yo = await this.rolEn13(trx, countId, uid);
        if (yo.recontador)
          return {
            estado: 'recontador',
            rack: null,
            libres: await this.libres(trx, countId),
            puedes_unirte: [],
            motivo: 'En este inventario eres recontador: tu trabajo es la lista de recuentos, no contar anaqueles.',
          };
        if (yo.terminado)
          return { estado: 'terminado', rack: null, libres: await this.libres(trx, countId), puedes_unirte: [], motivo: (await this.contoAlgo13(trx, countId, uid)) ? TERMINADO_13 : SIN_ANAQUEL_13 };
      }

      await this.ensureQueue(trx, folio, uid);
      // `[ICR.Z1.16]` Sin la migración de la ayuda por niveles, la cola se comporta como antes.
      const ayudaLista = await ayudaPorNivelesLista(trx);
      if (!ayudaLista) this.logger.warn(`[ICR.Z1.16] NO MEDIDO: falta la migración 20261202071719; la ayuda por niveles no se reparte.`);

      const mio = await this.rackDe(trx, countId, uid);
      if (mio) {
        mio.ya_contado = await this.yaContadoEn(trx, countId, mio.aisle_id, mio.pass);
        // ⭐ `[ICR.Z1.3]` La tira de niveles: el mapa del rack y el estado de cada nivel en esta vuelta.
        mio.niveles = await nivelesConEstado(trx, countId, mio.aisle_id, mio.pass);
        // ⭐ `[ICR.Z1.16]` Si alguien me ayuda en este anaquel, la pantalla lo anuncia con ventana.
        const reparto = ayudaLista ? await repartoDelAnaquel(trx, countId, mio.aisle_id, mio.pass, uid) : null;
        if (reparto?.partido) mio.reparto = reparto;
        return { estado: 'ya_era_tuyo', rack: mio, libres: await this.libres(trx, countId), puedes_unirte: [] };
      }

      // ⭐ `[ICR.Z1.16]` Quien está ayudando con niveles de otro anaquel sigue ahí hasta cerrarlos:
      // no se le entrega un anaquel libre encima (una persona, un trabajo).
      const ayudaAbierta = ayudaLista ? await ayudaAbiertaDe(trx, countId, uid) : null;
      if (ayudaAbierta)
        return { estado: 'ayuda', ayuda: ayudaAbierta, rack: null, libres: await this.libres(trx, countId), puedes_unirte: [] };

      // ⭐ `[ICR.13+13.O6.C1]` Alto temprano (D-F10): se pausa la ASIGNACIÓN —anaqueles y ayuda—, no a quien ya
      // tiene uno (arriba) ni los recuentos. La pausa la escribe el motor; aquí sólo se respeta.
      if (es13) {
        const pausa = await this.pausa13(trx, countId);
        if (pausa)
          return {
            estado: 'pausado',
            rack: null,
            pausa,
            libres: await this.libres(trx, countId),
            puedes_unirte: [],
            motivo: 'Pausa de la cola: tu supervisor está repasando los errores más frecuentes. Espera su aviso.',
          };
      }

      // ⭐⭐ LA CARRERA SE RESUELVE ACÁ, EN LA BASE.
      //
      // `FOR UPDATE OF r SKIP LOCKED`: si dos personas piden a la vez, la fila que uno tiene
      // bloqueada el otro NO la espera — se lleva la siguiente. Sin `SKIP LOCKED` la cola se
      // serializa; sin `FOR UPDATE` los dos se llevarían el mismo rack.
      //
      // ⛔ `FOR UPDATE OF r` y no `FOR UPDATE` a secas: `v_warehouse_racks` entra por LEFT JOIN
      // (el montón «sin rack» no tiene fila ahí) y Postgres rechaza bloquear el lado nulo de un
      // outer join.
      //
      // Las dos exclusiones de la persona:
      //   · `NOT (uid = ANY(r.held_by))` — no le volvemos a dar un rack en el que ya estuvo en
      //     esta misma vuelta (p. ej. uno que el supervisor le liberó).
      //   · el `NOT EXISTS` sobre una vuelta ANTERIOR del MISMO rack — §4.6: la segunda vuelta
      //     nunca cae en quien hizo la primera. Es la única negación que se conserva.
      //
      // ⭐ `[ICR.PB.2]` La reserva por tipo de ubicación: un anaquel con un nivel reservado a OTRA persona no se
      // entrega, y a quien tiene reserva se le entrega primero lo suyo. Sin reservas en el folio, `true` y `0`.
      const reserva = await leerReserva(trx, countId, uid);
      // ⭐ `[ICR.PB.4]` En preconteo sólo cuenta quien tiene reserva, y sólo anaqueles de PURA reserva suya.
      const precontando = enPreconteo(folio);
      if (precontando && !reserva.mias.length)
        return { estado: 'preconteo', rack: null, libres: await this.libres(trx, countId), puedes_unirte: [], motivo: MOTIVO_SIN_PRECONTEO };
      const soloLaBodega = precontando ? condicionDePreconteo('wb', reserva.mias) : { sql: 'true', bindings: [] as string[][] };
      const soloSiNoEsAjeno = condicionDeReserva('wb', reserva);
      const loMioPrimero = primeroLoReservado('wb', reserva);
      // ⭐ `[ICR.PB.8]` Equipos por pasillo: primero los míos, luego los que no tienen equipo, al final los de otros.
      const miPasillo = primeroMiPasillo('wb', await leerEquipos(trx, countId, uid));
      const { rows } = await trx.raw(
        `UPDATE commercial.inventory_count_rack_state s
            SET status = 'taken',
                holder_id = ?::uuid,
                taken_at = now(),
                held_by = CASE WHEN ?::uuid = ANY(s.held_by)
                               THEN s.held_by ELSE array_append(s.held_by, ?::uuid) END,
                updated_at = now(),
                updated_by = ?::uuid
          WHERE s.id = (
            SELECT r.id
              FROM commercial.inventory_count_rack_state r
              LEFT JOIN commercial.v_warehouse_racks a ON a.id = r.aisle_id
              LEFT JOIN commercial.warehouse_bins wb ON wb.id = r.aisle_id
             WHERE r.count_id = ?
               AND r.status = 'free'
               AND NOT (?::uuid = ANY(r.held_by))
               AND NOT EXISTS (
                     SELECT 1 FROM commercial.inventory_count_rack_state p
                      WHERE p.count_id = r.count_id
                        AND p.aisle_id IS NOT DISTINCT FROM r.aisle_id
                        AND p.pass < r.pass
                        AND ?::uuid = ANY(p.held_by))
               AND ${soloSiNoEsAjeno.sql}
               AND ${soloLaBodega.sql}
             ORDER BY r.pass ASC,
                      (r.aisle_id IS NULL) ASC,
                      ${loMioPrimero.sql} ASC,
                      ${miPasillo.sql} ASC,
                      -- ⭐ [ICR.Z1.28] Edgar, inventario de Yurécuaro 2-dic: la cola mandaba a TODOS al pasillo A
                      -- (14 de 14 en TA01–TA14) y los supervisores de B, C, D/E y bodega no tenían a nadie. Gana
                      -- el pasillo (zona + pasillo) con MENOS gente contando ahora; dentro, el orden del recorrido.
                      (SELECT count(*) FROM commercial.inventory_count_rack_state t
                         JOIN commercial.warehouse_bins tb ON tb.id = t.aisle_id
                        WHERE t.count_id = r.count_id AND t.pass = r.pass AND t.status = 'taken'
                          AND tb.zona IS NOT DISTINCT FROM wb.zona AND tb.pasillo IS NOT DISTINCT FROM wb.pasillo) ASC,
                      a.walk_sequence ASC NULLS LAST,
                      a.code ASC,
                      r.aisle_id ASC
             LIMIT 1
             FOR UPDATE OF r SKIP LOCKED)
        RETURNING s.aisle_id, s.pass, s.taken_at`,
        [uid, uid, uid, uid, countId, uid, uid, ...soloSiNoEsAjeno.bindings, ...soloLaBodega.bindings, ...loMioPrimero.bindings, ...miPasillo.bindings],
      );

      const tomado = (rows as FilaDeRack[])[0];
      if (tomado) {
        const rack = await this.decorar(trx, tomado.aisle_id, tomado.pass, tomado.taken_at);
        rack.ya_contado = await this.yaContadoEn(trx, countId, rack.aisle_id, rack.pass);
        rack.niveles = await nivelesConEstado(trx, countId, rack.aisle_id, rack.pass);
        this.logger.log(`[ICR.M8] folio ${folio.folio}: rack ${rack.code} (vuelta ${rack.pass}) → ${uid}`);
        return { estado: 'asignado', rack, libres: await this.libres(trx, countId), puedes_unirte: [] };
      }

      /*
        ⭐⭐ `[ICR.Z1.16]` No quedó nada libre PARA ESTA PERSONA (decisión 22). Antes se le ofrecía
        «unirse» al anaquel entero —que la pantalla nunca mostró— y se quedaba parada. Ahora la cola
        le asigna sola la mitad superior de los niveles pendientes del anaquel tomado con más niveles
        por contar; si no hay qué partir, pasa a recontador y el supervisor la ve en «Atiende ahora».
      */
      if (ayudaLista) {
        const r = await asignarAyudaPorNiveles(trx, countId, uid);
        if (r.estado === 'ayuda') {
          this.logger.log(
            `[ICR.Z1.16] folio ${folio.folio}: ${uid} ayuda en ${r.ayuda.code} (vuelta ${r.ayuda.pass}) con ` +
              `${r.ayuda.mis_niveles.map((n) => n.code).join(', ')} de ${r.ayuda.dueno.nombre}`,
          );
          return { estado: 'ayuda', ayuda: r.ayuda, rack: null, libres: await this.libres(trx, countId), puedes_unirte: [] };
        }
        // ⭐ `[ICR.13+13.O6.C1]` En un 13+13 quien se queda sin nada TERMINÓ (paso 4: se sortea su muestra); no pasa a
        // recontar, porque recontar es de los recontadores de fuera. ⚠️ `asignarAyudaPorNiveles` ya lo anotó en
        // «Atiende ahora»: la pantalla del supervisor 13+13 (C3) lo tiene que mostrar como «terminó».
        // ⭐ `[ICR.PB.7]` Acabó la bodega y falta el corte: espera, no termina. Sólo en el flujo de diferencias; el 13+13
        // de La Piedad conserva D-PB7 (quien preconteó queda terminado y no cuenta el día).
        if (es13 && precontando && leerParametrosDelMetodo(folio.method_params).parametros.flujo_diferencias === 1)
          return { estado: 'preconteo', rack: null, libres: await this.libres(trx, countId), puedes_unirte: [], motivo: BODEGA_LISTA_ESPERA_CORTE };
        if (es13) {
          recienTermino = await this.terminar13(trx, countId, uid, folio.folio);
          const motivo = !(await this.contoAlgo13(trx, countId, uid)) ? SIN_ANAQUEL_13 : prohibidasPara(reserva).length ? TERMINADO_13_CON_RESERVA : TERMINADO_13;
          return { estado: 'terminado', rack: null, libres: await this.libres(trx, countId), puedes_unirte: [], motivo };
        }
        return { estado: 'recontador', rack: null, libres: await this.libres(trx, countId), puedes_unirte: [], motivo: r.motivo };
      }

      // Sin la migración: el comportamiento anterior. Dos casos muy distintos, y se distinguen.
      const ocupados = await this.ocupadosParaUnirse(trx, countId, uid);
      if (ocupados.length) {
        return {
          estado: 'sin_libres',
          rack: null,
          libres: await this.libres(trx, countId),
          puedes_unirte: ocupados,
          motivo: 'No quedan racks libres. Puedes unirte a uno que alguien esté contando: repártanse el rack y la pantalla avisa si se pisan.',
        };
      }
      return {
        estado: 'terminado',
        rack: null,
        libres: 0,
        puedes_unirte: [],
        motivo: 'No queda nada por contar que te toque a ti.',
      };
    });
    if (recienTermino) await this.motor13(countId, 'terminó su trabajo');
    return respuesta;
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // 1b. El 13+13 en la cola (`[ICR.13+13.O6.C1]`)
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /** Qué es la persona en este folio 13+13. Recontador gana: no puede ser las dos cosas (igual que el motor). */
  private async rolEn13(trx: Knex.Transaction, countId: string, uid: string): Promise<{ recontador: boolean; terminado: boolean }> {
    const filas = (await trx('commercial.inventory_count_assignments')
      .where({ count_id: countId, user_id: uid })
      .select('assignment_role', 'work_finished_at')) as { assignment_role: string; work_finished_at: Date | string | null }[];
    return {
      recontador: filas.some((f) => f.assignment_role === 'recounter'),
      terminado: filas.some((f) => f.assignment_role === 'counter' && f.work_finished_at != null),
    };
  }

  /** La pausa vigente del folio (la hora la compara la base, no el reloj de este proceso). `null` = sin pausa. */
  private async pausa13(trx: Knex.Transaction, countId: string): Promise<{ hasta: string; motivo: string | null } | null> {
    const { rows } = await trx.raw(
      `SELECT paused_until, paused_reason FROM commercial.inventory_counts WHERE id = ? AND paused_until > now()`,
      [countId],
    );
    const f = rows?.[0];
    return f ? { hasta: new Date(f.paused_until).toISOString(), motivo: f.paused_reason ?? null } : null;
  }

  /**
   * El contador terminó: se escribe `work_finished_at`, que es de donde el motor saca CUÁNDO sortear su muestra.
   * ⚠️ Quien contó sin estar asignado como contador no tiene fila que marcar: su muestra sale al cerrar el último
   * anaquel (el motor termina a todos ahí). Se registra, no se calla.
   */
  /**
   * `[ICR.13+13.SIM]` ¿Esta persona contó algo en el folio? Una captura con cantidad o un anaquel que cerró (un anaquel
   * vacío cerrado también es trabajo). Sólo decide el texto que lee: «Terminaste» o «No quedó anaquel para ti».
   */
  private async contoAlgo13(trx: Knex.Transaction, countId: string, uid: string): Promise<boolean> {
    const { rows } = await trx.raw(
      `SELECT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log WHERE count_id = ? AND applied_by = ? AND quantity_native IS NOT NULL)
           OR EXISTS (SELECT 1 FROM commercial.inventory_count_rack_state WHERE count_id = ? AND finished_by = ?) AS conto`,
      [countId, uid, countId, uid],
    );
    return rows?.[0]?.conto === true;
  }

  private async terminar13(trx: Knex.Transaction, countId: string, uid: string, folio: string): Promise<boolean> {
    const n = await trx('commercial.inventory_count_assignments')
      .where({ count_id: countId, user_id: uid, assignment_role: 'counter' })
      .whereNull('work_finished_at')
      .update({ work_finished_at: trx.fn.now() });
    if (n) this.logger.log(`[ICR.13+13] folio ${folio}: ${uid} terminó su conteo; se sortea su muestra.`);
    else
      this.logger.warn(
        `[ICR.13+13] folio ${folio}: ${uid} se quedó sin anaquel y no está asignado como contador: su muestra se sortea al cerrar el último anaquel.`,
      );
    return n > 0;
  }

  /**
   * ⭐⭐ El motor del 13+13 (`reconciliar13`), DESPUÉS de que la acción del piso ya se confirmó y en su propia
   * transacción: no alarga los candados de la tabla caliente, y un fallo del motor no revierte un cierre.
   * ⛔ Nunca frena el conteo: si falla, se registra NO MEDIDO y la siguiente acción lo reintenta (compara estado
   * deseado contra real, así que no se pierde nada). ⛔ Al contador no se le devuelve nada del motor: veredictos,
   * pausa y acta son del supervisor, y el conteo es ciego.
   */
  private async motor13(countId: string, origen: string): Promise<ResultadoReconciliacion | null> {
    try {
      const r = await this.tk.run((trx) => reconciliar13(trx, countId, this.tenantCtx.get()?.userId ?? null));
      this.logger.log(
        `[ICR.13+13] folio ${countId} (${origen}): ${r.insertadas} tarea(s) nueva(s), ${r.canceladas} cancelada(s)` +
          `${r.pausa?.nueva ? `, PAUSA hasta ${r.pausa.hasta}` : ''} · ${r.ms} ms`,
      );
      if (r.inconsistencias.length || r.capturas_vs_count_1.no_cuadran.length || r.no_modelado.length)
        this.logger.warn(
          `[ICR.13+13] folio ${countId}: ${r.inconsistencias.length} inconsistencia(s), ${r.no_modelado.length} hecho(s) sin modelar ` +
            `y ${r.capturas_vs_count_1.no_cuadran.length} renglón(es) cuyo count_1 no cuadra con sus capturas.`,
        );
      return r;
    } catch (e) {
      this.logger.error(
        `[ICR.13+13] NO MEDIDO: el motor falló tras «${origen}» en el folio ${countId}: ${(e as Error)?.message ?? e}. ` +
          'El conteo sigue; la siguiente acción lo reintenta.',
      );
      return null;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // 2. «Terminé este rack»
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * `[ICR.M8]` Cierra el rack que la persona tiene y, si el folio corre con doble conteo ciego,
   * **abre su segunda vuelta** en la cola — para alguien que no sea quien acaba de contarlo.
   *
   * ⚠️ Cerrar un rack **no afirma que lo que hay ahí esté completo**: por eso no toca ni un
   * renglón del folio. La regla de cierre por rack (que lo no contado en un rack cerrado valga
   * como faltante) está declarada FUERA del martes (§6 del anexo); esto es el «terminé mi rack»
   * informativo, que es lo que le deja ver el avance al supervisor.
   *
   * ⭐ `[ICR.Z1.2]` **`vacio: true` = «aquí no hay nada»**, dicho por una persona con nombre. En el
   * cuadre a cero la cola reparte también los racks sin producto asignado (`[ICR.Z1.15]`), y un
   * rack cerrado sin capturas tiene que distinguir «miré y está vacío» de «nadie llegó»: queda en
   * `closed_empty` (+ quién y cuándo) y lo lee la compuerta de cobertura. La segunda vuelta nace
   * igual y la hace otra persona: un «vacío» también se confirma a ciegas.
   * ⛔ Se rechaza con 409 `RACK_VACIO_CON_CAPTURAS` si el rack ya tiene capturas vivas en esa
   * vuelta —de quien sea, no sólo de quien cierra: un rack con mercancía capturada no está vacío
   * aunque la haya capturado otro—. La decisión y la escritura van en la misma transacción: si se
   * rechaza, el rack sigue tomado tal como estaba.
   */
  async finish(countId: string, dto: CerrarRackPedido): Promise<CerrarRackRespuesta> {
    const uid = this.userId();
    const pedido = dto?.aisle_id ? String(dto.aisle_id).trim() : null;
    if (pedido && !UUID.test(pedido)) throw new BadRequestException('aisle_id inválido');
    if (dto?.vacio !== undefined && dto.vacio !== null && typeof dto.vacio !== 'boolean')
      throw new BadRequestException('vacio debe ser true o false');
    const vacio = dto?.vacio === true;
    // ⭐ `[ICR.Z1.3]` La lista de niveles declarados vacíos: `undefined` = pantalla vieja.
    let declaradosAhora: Set<string> | undefined;
    if (dto?.niveles_vacios !== undefined && dto.niveles_vacios !== null) {
      if (!Array.isArray(dto.niveles_vacios) || dto.niveles_vacios.some((b) => typeof b !== 'string' || !UUID.test(b)))
        throw new BadRequestException('niveles_vacios debe ser una lista de bin_id');
      declaradosAhora = new Set(dto.niveles_vacios.map((b) => b.toLowerCase()));
    }
    // `[ICR.8E.13]` `undefined` = la pantalla no sabe preguntar.
    let confirmados: string[] | undefined;
    if (dto?.confirmados !== undefined && dto.confirmados !== null) {
      if (!Array.isArray(dto.confirmados) || dto.confirmados.some((c) => typeof c !== 'string'))
        throw new BadRequestException('confirmados debe ser una lista de claves');
      confirmados = dto.confirmados;
    }

    let es13 = false;
    const cerrado = await this.tk.run(async (trx): Promise<CerrarRackRespuesta['cerrado']> => {
      const folio = await this.folioOrThrow(trx, countId);
      es13 = folio.method === METODO_13_13;

      // ⛔ `[ICR.13+13.O5]` (D2c, G7) El anaquel no se cierra —ni mi parte— con capturas sin subir, y el teléfono
      // lo tiene que DECIR. Va antes de tocar nada: si se rechaza, el anaquel sigue siendo de quien lo tiene.
      if (es13) {
        const porSubir = dto?.por_subir;
        if (typeof porSubir !== 'number' || !Number.isInteger(porSubir) || porSubir < 0)
          throw new ConflictException({
            statusCode: 409, error: 'Conflict', code: CIERRE_SIN_POR_SUBIR,
            message: 'Tu aplicación no dijo cuántas capturas le faltan por subir. Actualízala (cierra y vuelve a abrir) y toca «Terminé» otra vez.',
          });
        if (porSubir > 0)
          throw new ConflictException({
            statusCode: 409, error: 'Conflict', code: CAPTURAS_POR_SUBIR, por_subir: porSubir,
            message: `Faltan ${porSubir} captura(s) por subir. Espera a que suban y toca «Terminé» otra vez.`,
          });
      }

      // ⭐ `[ICR.Z1.16]` Anaquel partido: cada dueño cierra SUS niveles; el anaquel se cierra entero
      // (abajo, por el camino de siempre) sólo cuando ya no quedan niveles de otra persona.
      const parte = await cerrarMiParte(trx, {
        countId,
        uid,
        aisleId: pedido,
        declaradosAhora,
        vacio,
      });
      if (!parte.sigue) {
        this.logger.log(
          `[ICR.Z1.16] folio ${countId}: ${uid} cerró sus niveles de ${parte.cerrado.aisle_id} (vuelta ${parte.cerrado.pass}); ` +
            `siguen ${parte.cerrado.sigue_contando.map((s) => s.nombre).join(', ') || 'nadie'}` +
            (parte.cerrado.paso_a ? `; el anaquel pasa a ${parte.cerrado.paso_a.nombre}` : ''),
        );
        return {
          aisle_id: parte.cerrado.aisle_id,
          pass: parte.cerrado.pass,
          faltan_del_catalogo: null,
          vacio: false,
          niveles: parte.cerrado.niveles,
          mi_parte: parte.cerrado,
        };
      }

      let q = trx('commercial.inventory_count_rack_state')
        .where({ count_id: countId, holder_id: uid, status: 'taken' });
      // Sin `aisle_id` se cierra el que la persona trae (sólo puede traer uno). Con él, se exige
      // que coincida: cerrar «el que sea» desde una pantalla vieja cerraría el equivocado.
      q = pedido ? q.andWhere('aisle_id', pedido) : q.whereRaw('true');
      if (!pedido && dto && Object.prototype.hasOwnProperty.call(dto, 'aisle_id') && dto.aisle_id === null)
        q = q.whereNull('aisle_id');

      const [fila] = await q
        .update({
          status: 'done',
          holder_id: null,
          finished_at: trx.fn.now(),
          finished_by: uid,
          // `[ICR.Z1.2]` false = cerrado normal; true = vacío a propósito, con autor y hora (el
          // CHECK `ck_rack_state_vacio_con_autor` no deja escribir un vacío sin ellos).
          closed_empty: vacio,
          closed_empty_by: vacio ? uid : null,
          closed_empty_at: vacio ? trx.fn.now() : null,
          updated_at: trx.fn.now(),
          updated_by: uid,
        })
        .returning(['aisle_id', 'pass']);
      if (!fila)
        throw new ConflictException('No tienes ese rack tomado. Toca «Dame el siguiente».');

      // ⛔ `[ICR.Z1.2]` Un vacío con capturas vivas en esa vuelta es una contradicción: se rechaza
      // y, al lanzar dentro de la transacción, el UPDATE de arriba se revierte (el rack sigue tuyo).
      if (vacio) {
        const { rows: cap } = await trx.raw(
          `SELECT count(*)::int AS capturas, count(DISTINCT l.item_id)::int AS productos
             FROM commercial.inventory_count_scan_log l
            WHERE l.count_id = ?
              AND l.aisle_id IS NOT DISTINCT FROM ?::uuid
              AND l.slot = ?
              AND l.quantity_native IS NOT NULL`,
          [countId, fila.aisle_id, `count_${Number(fila.pass)}`],
        );
        const capturas = Number(cap?.[0]?.capturas ?? 0);
        if (capturas > 0) {
          const productos = Number(cap?.[0]?.productos ?? 0);
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            /** Llave estable para que la pantalla lo distinga de los demás 409. */
            code: RACK_VACIO_CON_CAPTURAS,
            message:
              `No se puede cerrar vacío: en este rack ya hay ${productos} producto(s) capturado(s) ` +
              'en esta vuelta. Ciérralo con «Terminé».',
            aisle_id: fila.aisle_id ?? null,
            pass: Number(fila.pass),
            capturas,
            productos,
          });
        }
      }

      /*
        ⛔ `[ICR.13+13.O5]` (D2b, regla 3) En un 13+13, «Está vacío» para el anaquel entero se guarda como un vacío
        POR NIVEL con el nombre de quien lo confirmó. El motor lee los vacíos por nivel: un anaquel cerrado vacío
        sin ellos quedaba con niveles sin captura ni declaración, y la muestra no podía caer ahí.
      */
      let vaciosDelAnaquel: CerrarRackRespuesta['cerrado']['niveles'] = null;
      if (vacio && es13 && fila.aisle_id) {
        const niveles = await nivelesDelRack(trx, fila.aisle_id);
        const yaVacios = await nivelesDeclaradosVacios(trx, countId, fila.aisle_id, Number(fila.pass));
        for (const n of niveles) {
          if (yaVacios.has(n.bin_id)) continue; // quien lo declaró primero sigue siendo su autor
          await trx.raw(
            `INSERT INTO commercial.inventory_count_level_state
               (tenant_id, count_id, aisle_id, pass, bin_id, empty, declared_by, declared_at, created_by, updated_by)
             VALUES (public.current_tenant_id(), ?, ?::uuid, ?, ?::uuid, true, ?::uuid, now(), ?::uuid, ?::uuid)
             ON CONFLICT (tenant_id, count_id, bin_id, pass)
             DO UPDATE SET empty = true, declared_by = EXCLUDED.declared_by, declared_at = now(),
                           updated_at = now(), updated_by = EXCLUDED.updated_by`,
            [countId, fila.aisle_id, Number(fila.pass), n.bin_id, uid, uid, uid],
          );
        }
        if (niveles.length) vaciosDelAnaquel = { total: niveles.length, contados: 0, vacios: niveles.length };
      }

      /*
        ⭐⭐ `[ICR.Z1.3]` **Un rack no se cierra con un nivel sin visitar y sin declarar.** Edgar,
        2026-12-02: el contador lee la etiqueta de cada nivel y cuenta, «y así hasta terminar los
        niveles del rack». Al tocar «Terminé», la pantalla pregunta por cada nivel sin captura
        («Nivel 4: ¿vacío?») y manda los vacíos aquí. Un nivel queda cubierto si tiene una captura
        VIVA en esta vuelta (el pliegue de `[ICR.Z1.14]`: deshacer la saca), si ya estaba declarado
        vacío, o si viene declarado ahora. Lo que falte → 409 con la lista y, como la decisión va en
        la misma transacción que el UPDATE, el rack sigue siendo tuyo.
        Se exige cuando la pantalla cuenta por nivel (manda `niveles_vacios`) o el rack ya tiene
        alguna captura con nivel. La pantalla vieja (sin la lista y sin niveles) cierra como hoy.
      */
      let resumenNiveles: CerrarRackRespuesta['cerrado']['niveles'] = vaciosDelAnaquel;
      if (!vacio && fila.aisle_id) {
        const niveles = await nivelesDelRack(trx, fila.aisle_id);
        const pase = Number(fila.pass);
        const visitados = await nivelesVisitados(trx, countId, fila.aisle_id, pase);
        // ⛔ `[ICR.13+13.O5]` (D2a, G1) En un 13+13 se exige SIEMPRE: un anaquel sin capturas, cerrado desde una
        // pantalla que no manda la lista, cerraba con todos sus niveles sin visitar.
        const exigir = es13 || declaradosAhora !== undefined || visitados.size > 0;
        if (exigir && niveles.length) {
          const yaVacios = await nivelesDeclaradosVacios(trx, countId, fila.aisle_id, pase);
          const ahora = declaradosAhora ?? new Set<string>();
          const { pendientes, contradicen, ajenos } = faltaParaCerrar(niveles, visitados, yaVacios, ahora);
          if (ajenos.length) throw new BadRequestException('niveles_vacios trae ubicaciones que no son niveles de este rack.');
          if (contradicen.length)
            throw new ConflictException({
              statusCode: 409, error: 'Conflict', code: NIVEL_VACIO_CON_CAPTURAS,
              message: `${contradicen.map((n) => n.code).join(', ')} ya tiene capturas en esta vuelta: no está vacío.`,
              aisle_id: fila.aisle_id, pass: pase, niveles: contradicen,
            });
          if (pendientes.length)
            throw new ConflictException({
              statusCode: 409, error: 'Conflict', code: NIVELES_SIN_DECLARAR,
              message: `Faltan niveles por contar o declarar vacíos: ${pendientes.map((n) => n.code).join(', ')}.`,
              aisle_id: fila.aisle_id, pass: pase, niveles: pendientes,
            });
          for (const binId of ahora) {
            if (yaVacios.has(binId)) continue;
            await trx.raw(
              `INSERT INTO commercial.inventory_count_level_state
                 (tenant_id, count_id, aisle_id, pass, bin_id, empty, declared_by, declared_at, created_by, updated_by)
               VALUES (public.current_tenant_id(), ?, ?::uuid, ?, ?::uuid, true, ?::uuid, now(), ?::uuid, ?::uuid)
               ON CONFLICT (tenant_id, count_id, bin_id, pass)
               DO UPDATE SET empty = true, declared_by = EXCLUDED.declared_by, declared_at = now(),
                             updated_at = now(), updated_by = EXCLUDED.updated_by`,
              [countId, fila.aisle_id, pase, binId, uid, uid, uid],
            );
          }
          const vaciosFinal = new Set([...yaVacios, ...ahora]);
          resumenNiveles = {
            total: niveles.length,
            contados: niveles.filter((n) => visitados.has(n.bin_id)).length,
            vacios: niveles.filter((n) => !visitados.has(n.bin_id) && vaciosFinal.has(n.bin_id)).length,
          };
        }
      }

      /*
        ⭐⭐ `[ICR.8E.13]` `[ICR.8E.17]` Lo que se pregunta antes de cerrar: ¿es otra mercancía?, ¿de verdad está vacío?
        Dentro de la misma transacción: si falta contestar, el cierre de arriba se revierte y el anaquel sigue tuyo.
      */
      if (confirmados !== undefined && fila.aisle_id) {
        const pase = Number(fila.pass);
        const declarados = await nivelesDeclaradosVacios(trx, countId, fila.aisle_id, pase);
        const vacios = declarados.size ? (await nivelesDelRack(trx, fila.aisle_id)).filter((n) => declarados.has(n.bin_id)) : [];
        const avisos = await avisosAlCerrar(trx, { countId, aisleId: fila.aisle_id, pass: pase, vacios });
        const faltan = sinConfirmar(avisos, confirmados);
        if (faltan.length)
          throw new ConflictException({
            statusCode: 409, error: 'Conflict', code: CONFIRMA_EL_CIERRE,
            message: faltan.map((a) => a.texto).join(' '),
            aisle_id: fila.aisle_id, pass: pase, avisos: faltan,
          });
        // Queda dicho quién contestó que sí: un anaquel repetido confirmado es lo primero que se va a preguntar después.
        if (avisos.length) this.logger.log(`[ICR.8E.13] folio ${countId}: ${uid} confirmó al cerrar ${fila.aisle_id}: ${avisos.map((a) => a.clave).join(', ')}`);
      }

      // La segunda vuelta de ESTE rack nace libre, y nace acá y no al abrir el folio: una fila
      // `free` que todavía no se puede trabajar se vería igual que una que sí, y alguien la
      // tomaría para encontrarse con que nadie hizo la primera.
      if (folio.blind_double_count && Number(fila.pass) === 1) {
        await trx.raw(
          `INSERT INTO commercial.inventory_count_rack_state
             (tenant_id, count_id, aisle_id, pass, status, created_by, updated_by)
           VALUES (public.current_tenant_id(), ?, ?::uuid, 2, 'free', ?, ?)
           ON CONFLICT DO NOTHING`,
          [countId, fila.aisle_id, uid, uid],
        );
      }
      /*
        ⭐⭐ `[ICR.M20]` **El control de que el rack se cerró COMPLETO.** Edgar, 2026-11-30:
        «dejar lo menos posible al error humano».

        El error más caro del conteo no es escanear mal: es **cerrar un rack habiéndose saltado
        una repisa**. Nadie lo nota, y seis productos sin contar se vuelven un faltante fantasma
        que en la reconciliación parece robo. El sistema sí lo puede saber: el catálogo de
        ubicaciones dice qué productos viven en este rack.

        Medido en Yurécuaro el 2026-11-30: **33 racks con catálogo**, con un promedio de **38.9
        productos** cada uno (de 1 a 69). En los 23 racks sin catálogo esto devuelve 0 y la
        pantalla no afirma nada — regla 11: lo que no se puede medir se declara, no se dibuja.

        ⛔ **Esto NO rompe el conteo ciego.** El ciego es sobre CANTIDADES: acá no viaja ni una.
        Sólo se dice cuántos productos de los que el catálogo ubica en este rack no tienen
        captura tuya en esta vuelta — y la persona los está viendo con sus propios ojos.
        ⛔ Y **no bloquea**: «no negarlo, sólo advertirlo» (§4.4). El rack ya quedó cerrado
        cuando esto se calcula.
      */
      // ⛔ `[ICR.T1.D5]` «Lo que el catálogo ubica en este rack» = las asignaciones VIVAS
      // (`v_product_bin_location`). Con `bin_assignments` crudo, un producto desasignado seguía
      // contando como «falta» y el aviso le pedía a la persona buscar algo que ya no vive ahí.
      let faltanDelCatalogo: number | null = null;
      if (fila.aisle_id) {
        const { rows } = await trx.raw(
          `SELECT count(*)::int AS n
             FROM (
               SELECT DISTINCT v.product_id
                 FROM commercial.v_product_bin_location v
                WHERE (v.warehouse_id, v.zona, v.pasillo, v.rack) = (
                        SELECT r.warehouse_id, r.zona, r.pasillo, r.rack
                          FROM commercial.warehouse_bins r WHERE r.id = ?::uuid)
             ) esperados
            WHERE NOT EXISTS (
                    SELECT 1
                      FROM commercial.inventory_count_scan_log l
                      JOIN commercial.inventory_count_items it ON it.id = l.item_id
                     WHERE l.count_id = ?
                       AND l.aisle_id = ?::uuid
                       AND l.slot = ?
                       AND it.product_id = esperados.product_id)`,
          [fila.aisle_id, countId, fila.aisle_id, `count_${Number(fila.pass)}`],
        );
        faltanDelCatalogo = Number(rows?.[0]?.n ?? 0);
      }

      return {
        aisle_id: fila.aisle_id as string | null,
        pass: Number(fila.pass),
        faltan_del_catalogo: faltanDelCatalogo,
        vacio,
        niveles: resumenNiveles,
      };
    });
    if (vacio) this.logger.log(`[ICR.Z1.2] folio ${countId}: rack ${cerrado.aisle_id ?? SIN_RACK} (vuelta ${cerrado.pass}) cerrado VACÍO por ${uid}`);

    // ⭐ `[ICR.13+13.O6.C1]` Cerrar un anaquel dispara el reparto (paso 2) y el sorteo del barrido (paso 5). Sólo
    // si se cerró ENTERO: cerrar mi parte de un anaquel partido no cierra el anaquel.
    if (es13 && !cerrado.mi_parte) await this.motor13(countId, 'cerró un anaquel');

    // Paso 4 de la regla madre: «el sistema le entrega el siguiente libre». Va en su propia
    // transacción porque `takeNext` toma su propio candado por persona.
    const siguiente = await this.takeNext(countId);
    return { ok: true, cerrado, siguiente };
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // 3. Unirse a un rack ocupado (§4.6) — explícito, nunca automático
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * `[ICR.M8]` Cuando la cola se vacía y alguien sigue contando, el que quedó libre **puede
   * unirse** a un rack ocupado. Lo que lo vuelve seguro es el aviso que ya existe del lado del
   * servidor: al escanear algo ya contado en ese rack, la respuesta lo dice (§4.3, `[ICR.M3]`).
   * Se reparten el rack físicamente —«vos las de arriba, yo las de abajo»— y si se pisan se
   * enteran al instante, no al final.
   *
   * ⛔ Unirse **no cambia de dueño**: el rack sigue siendo de quien lo tomó. Lo que hace es
   * anotar al que llega en `held_by`, que es lo que después impide que la segunda vuelta de ese
   * rack le toque a él.
   *
   * ⭐ **Y el mismo botón sirve para RETOMAR.** El caso sale de combinar §4.6 con §4.6: dos
   * personas en un rack y al dueño se le muere el teléfono. El supervisor libera; el que se había
   * unido **sigue parado ahí, a media repisa**, y por `takeNext` no lo puede recuperar —ya está en
   * `held_by`, que es justo lo que impide que la cola repita un rack—. Sin esto quedaría encerrado
   * fuera de su propio trabajo y la mercancía ya contada ahí se volvería a contar desde cero.
   * Retomar sólo vale sobre un rack **libre** en el que esa persona ya estuvo, **en esa misma
   * vuelta**.
   *
   * ⛔ Lo que NO se relaja en ninguno de los dos caminos: no se puede unir ni retomar un rack cuya
   * vuelta anterior contó esa misma persona. Es la única negación que se conserva (§4.4).
   */
  async join(countId: string, dto: { aisle_id?: string | null }): Promise<UnirseRespuesta> {
    const uid = this.userId();
    const pedido = dto?.aisle_id ? String(dto.aisle_id).trim() : null;
    if (pedido && !UUID.test(pedido)) throw new BadRequestException('aisle_id inválido');

    return this.tk.run(async (trx) => {
      const folio = await this.folioOrThrow(trx, countId);
      // ⛔ `[ICR.13+13.O6.C1]` Regla 4: un nivel tiene un solo dueño a la vez. Unirse a un anaquel ENTERO pone a dos
      // personas sobre los mismos niveles; en el 13+13 la ayuda es sólo por niveles, y la reparte la cola.
      if (folio.method === METODO_13_13)
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: TRECE_UN_NIVEL_UN_DUENO,
          message: 'En este inventario nadie se une a un anaquel entero: la ayuda es por niveles y la reparte «Dame el siguiente».',
        });
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`icr-m8-rack:${countId}:${uid}`]);

      const mio = await this.rackDe(trx, countId, uid);
      if (mio) throw new ConflictException(`Todavía tienes el rack ${mio.code}. Termínalo antes de unirte a otro.`);

      // Un solo UPDATE para los dos caminos, y los dos se deciden en el WHERE —nunca en un `if`
      // que mire antes y escriba después—:
      //   · `taken` y yo NO estoy en `held_by`  → me UNO (el dueño no cambia);
      //   · `free`  y yo SÍ estoy en `held_by`  → lo RETOMO (paso a ser el dueño).
      // El segundo caso es un compare-and-swap sobre la fila única: si dos ex-ocupantes aprietan a
      // la vez, el segundo re-evalúa el `status` ya con el candado y ve `taken`, así que no entra.
      const { rows } = await trx.raw(
        `UPDATE commercial.inventory_count_rack_state s
            SET held_by  = CASE WHEN ?::uuid = ANY(s.held_by)
                                THEN s.held_by ELSE array_append(s.held_by, ?::uuid) END,
                status   = CASE WHEN s.status = 'free' THEN 'taken' ELSE s.status END,
                holder_id = CASE WHEN s.status = 'free' THEN ?::uuid ELSE s.holder_id END,
                taken_at = CASE WHEN s.status = 'free' THEN now() ELSE s.taken_at END,
                updated_at = now(), updated_by = ?::uuid
          WHERE s.count_id = ?
            AND s.aisle_id IS NOT DISTINCT FROM ?::uuid
            AND (   (s.status = 'taken' AND NOT (?::uuid = ANY(s.held_by)))
                 OR (s.status = 'free'  AND      ?::uuid = ANY(s.held_by)))
            AND NOT EXISTS (
                  SELECT 1 FROM commercial.inventory_count_rack_state p
                   WHERE p.count_id = s.count_id
                     AND p.aisle_id IS NOT DISTINCT FROM s.aisle_id
                     AND p.pass < s.pass
                     AND ?::uuid = ANY(p.held_by))
        RETURNING s.aisle_id, s.pass, s.taken_at, s.holder_id`,
        [uid, uid, uid, uid, countId, pedido, uid, uid, uid],
      );
      const fila = (rows as FilaDeRackConDueno[])[0];
      if (!fila) {
        // Se distingue cada «no» de los otros, porque la persona hace cosas distintas con cada uno.
        const estado = await trx('commercial.inventory_count_rack_state')
          .where({ count_id: countId })
          .andWhere((b: Knex.QueryBuilder) => (pedido ? b.where('aisle_id', pedido) : b.whereNull('aisle_id')))
          .orderBy('pass', 'desc')
          .first('status', 'pass');
        if (!estado) throw new NotFoundException('Ese rack no está en la cola de este folio.');
        if (estado.status === 'done')
          throw new ConflictException('Ese rack ya se cerró. Toca «Dame el siguiente».');
        if (estado.status === 'free')
          throw new ConflictException('Ese rack está libre y no lo has contado. Toca «Dame el siguiente».');
        throw new ConflictException(
          'No puedes unirte a este rack: tú hiciste su primera vuelta y el segundo conteo lo tiene que hacer otra persona.',
        );
      }

      const rack = await this.decorar(trx, fila.aisle_id, fila.pass, fila.taken_at);
      rack.ya_contado = await this.yaContadoEn(trx, countId, rack.aisle_id, rack.pass);
      rack.niveles = await nivelesConEstado(trx, countId, rack.aisle_id, rack.pass);
      const retomado = fila.holder_id === uid;
      this.logger.log(
        `[ICR.M8] folio ${countId}: ${uid} ${retomado ? 'RETOMÓ el' : 'se UNIÓ al'} rack ${rack.code} (vuelta ${rack.pass})`,
      );
      return { ok: true, rack, retomado, soy_el_dueno: retomado };
    });
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // 4. Liberar (supervisor) — §4.6
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * `[ICR.M8]` El caso que va a pasar: alguien se va, se le muere el teléfono, o le tocó un rack
   * enorme y no avanza. Su rack queda bloqueado a su nombre y nadie más lo puede tomar.
   *
   * ⭐⭐ **Lo ya capturado se queda.** Este método no toca ni una fila de
   * `commercial.inventory_count_scan_log`: es mercancía contada de verdad. Quien tome el rack
   * después **ve qué se contó ahí** (`ya_contado`), para continuar y no recomenzar.
   *
   * ⚠️ `held_by` **no se limpia**: la persona liberada sigue contando como «ya estuvo acá», así
   * que la cola no se lo vuelve a dar y la segunda vuelta no le va a tocar. Si volvió y quiere
   * seguir en ese rack, el camino es `join` —explícito—, no que la cola se lo devuelva sola.
   */
  async release(countId: string, dto: { aisle_id?: string | null; pass?: number; reason?: string }): Promise<SoltarRackRespuesta> {
    const uid = this.userId();
    const pedido = dto?.aisle_id ? String(dto.aisle_id).trim() : null;
    if (pedido && !UUID.test(pedido)) throw new BadRequestException('aisle_id inválido');
    const motivo = String(dto?.reason ?? '').trim() || null;

    return this.tk.run(async (trx) => {
      await this.folioOrThrow(trx, countId);
      let q = trx('commercial.inventory_count_rack_state')
        .where({ count_id: countId, status: 'taken' })
        .andWhere((b: Knex.QueryBuilder) => (pedido ? b.where('aisle_id', pedido) : b.whereNull('aisle_id')));
      if (dto?.pass) q = q.andWhere('pass', Number(dto.pass));

      const [fila] = await q
        .update({
          status: 'free',
          holder_id: null,
          taken_at: null,
          released_at: trx.fn.now(),
          released_by: uid,
          release_reason: motivo,
          updated_at: trx.fn.now(),
          updated_by: uid,
        })
        .returning(['aisle_id', 'pass', 'held_by']);
      if (!fila) throw new ConflictException('Ese rack no lo tiene nadie tomado.');

      const rack = await this.decorar(trx, fila.aisle_id, fila.pass, null);
      const capturas = await this.contarCapturas(trx, countId, fila.aisle_id, Number(fila.pass));
      this.logger.log(
        `[ICR.M8] folio ${countId}: rack ${rack.code} LIBERADO por ${uid}` +
          `${motivo ? ` (${motivo})` : ''}; ${capturas} captura(s) se conservan.`,
      );
      return { ok: true, rack, capturas_conservadas: capturas };
    });
  }

  /**
   * ⭐ `[ICR.8E.8]` El supervisor pasa un anaquel a una persona, o le manda a ayudar con la mitad de lo que falta. Las reglas
   * y la escritura viven en `pasar-anaquel.ts`. Lo contado no se toca.
   */
  async pasar(countId: string, dto: PasarAnaquelDto): Promise<{ ok: true; rack: RackDeLaCola; capturas_conservadas: number } & AnaquelPasado> {
    const uid = this.userId();
    const f = formaDePasar(dto);
    return this.tk.run(async (trx) => {
      const folio = await this.folioOrThrow(trx, countId);
      const es13 = folio.method === METODO_13_13;
      const r = await pasarAnaquel(trx, {
        countId,
        uid,
        ...f,
        precontando: enPreconteo(folio),
        flujoDiferencias: es13 && leerParametrosDelMetodo(folio.method_params).parametros.flujo_diferencias === 1,
      });
      const rack = await this.decorar(trx, f.aisleId, f.pass, null);
      const capturas = await this.contarCapturas(trx, countId, f.aisleId, f.pass);
      this.logger.log(`[ICR.8E.8] folio ${countId}: ${uid} pasó ${f.parte === 'mitad' ? `niveles ${r.niveles?.join(', ')} de` : ''} ${rack.code} de ${r.de ?? 'la cola'} a ${r.a.user_id} (${f.motivo}); ${capturas} captura(s) se conservan.`);
      return { ok: true as const, rack, capturas_conservadas: capturas, ...r };
    });
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // 5. El tablero del supervisor
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * ⭐ `[ICR.PB.4c]` (2026-12-08, preconteo real de La Piedad Abastos) **Reabrir un anaquel que se cerró por accidente.**
   * Un contador tocó «Terminé» sin haber terminado y no había vuelta atrás: el anaquel quedaba sellado con la mitad
   * contada. Sólo en PRECONTEO (el motor no ha repartido nada: reabrir no deja muestras ni recuentos colgando). Nada de
   * lo capturado se borra. El anaquel vuelve a quien lo cerró si no trae otro en la mano; si trae otro, queda libre en
   * la cola y lo retoma él (`join`) o quien tenga la bodega.
   */
  async reabrir(countId: string, dto: { aisle_id?: string | null; reason?: string }): Promise<{ ok: true; aisle_id: string; a_quien: string | null; capturas_conservadas: number }> {
    const uid = this.userId();
    const pedido = dto?.aisle_id ? String(dto.aisle_id).trim() : '';
    if (!UUID.test(pedido)) throw new BadRequestException('aisle_id inválido');
    const motivo = String(dto?.reason ?? '').trim() || 'Cerrado por accidente: se reabre';
    return this.tk.run(async (trx) => {
      const folio = await this.folioOrThrow(trx, countId);
      if (!enPreconteo(folio))
        throw new ConflictException('Sólo se reabre un anaquel en el preconteo: después del corte el motor ya cuenta con su cierre.');
      const fila = await trx('commercial.inventory_count_rack_state')
        .where({ count_id: countId, aisle_id: pedido, pass: 1, status: 'done' })
        .forUpdate()
        .first('id', 'finished_by');
      if (!fila) throw new ConflictException('Ese anaquel no está cerrado.');
      const quien: string | null = fila.finished_by ?? null;
      const trae = quien
        ? await trx('commercial.inventory_count_rack_state').where({ count_id: countId, holder_id: quien, status: 'taken' }).first('id')
        : null;
      const devolver = !!quien && !trae;
      await trx('commercial.inventory_count_rack_state')
        .where({ id: fila.id })
        .update({
          status: devolver ? 'taken' : 'free',
          holder_id: devolver ? quien : null,
          taken_at: devolver ? trx.fn.now() : null,
          finished_at: null,
          finished_by: null,
          closed_empty: null,
          closed_empty_by: null,
          closed_empty_at: null,
          released_at: trx.fn.now(),
          released_by: uid,
          release_reason: motivo,
          updated_at: trx.fn.now(),
          updated_by: uid,
        });
      const capturas = await this.contarCapturas(trx, countId, pedido, 1);
      this.logger.log(`[ICR.PB.4c] folio ${countId}: anaquel ${pedido} REABIERTO por ${uid} (${motivo}); ${devolver ? `vuelve a ${quien}` : 'queda libre en la cola'}; ${capturas} captura(s) se conservan.`);
      return { ok: true as const, aisle_id: pedido, a_quien: devolver ? quien : null, capturas_conservadas: capturas };
    });
  }

  /**
   * `[ICR.M8]` **El supervisor ve qué rack tiene cada quién y desde hace cuánto.** Eso le dice a
   * quién ir a ayudar y qué rack liberar, sin preguntarle a nadie (§4.6).
   *
   * Incluye los racks que **todavía nadie tomó**: ésa es la mitad que hoy no existe y la que
   * distingue «acá no hay nada» de «nadie llegó».
   */
  async board(countId: string): Promise<TableroDeRacks> {
    const uid = this.tenantCtx.get()?.userId ?? null;
    return this.tk.run(async (trx) => {
      const folio = await this.folioOrThrow(trx, countId);
      if (uid) await this.ensureQueue(trx, folio, uid);
      // `[ICR.PB.4]` El sello sólo se lee si la base ya lo guarda.
      const conSello = await selloExiste(trx);
      const corte = folio.cut_at ? new Date(folio.cut_at as unknown as string).getTime() : null;
      // `[ICR.PB.4]` Qué anaqueles son de la bodega que se precuenta: la MISMA condición con que la cola los reparte
      // en preconteo (`condicionDePreconteo`: todos sus niveles de un tipo reservado), con los tipos reservados a
      // cualquiera del folio. Sin reservas, ninguno: y entonces nadie puede precontar, y la pantalla lo dice.
      const reserva = await leerReserva(trx, countId, uid ?? '');
      const deLaReserva = condicionDePreconteo('wb', reserva.medida ? reserva.reservadas : []);

      const { rows } = await trx.raw(
        `SELECT s.aisle_id, s.pass, s.status, s.taken_at, s.finished_at, s.released_at,
                s.release_reason, s.held_by, s.closed_empty, ${conSello ? 's.seal_status' : 'NULL::text AS seal_status'},
                s.finished_by,
                ${deLaReserva.sql} AS de_la_reserva,
                -- [ICR.PB.4] Si quien mira capturó en este anaquel. Con lo de abajo, es la MISMA regla que
                --    usa el sello (SELLO_PROPIO): la pantalla no le ofrece revisar lo que contó. (Sin signos
                --    de interrogación aquí: knex los cuenta como parámetros.)
                EXISTS (SELECT 1
                          FROM commercial.inventory_count_scan_log l
                         WHERE l.count_id = s.count_id
                           AND l.aisle_id IS NOT DISTINCT FROM s.aisle_id
                           AND l.slot = 'count_1'
                           AND l.applied_by = ?::uuid) AS capturo_quien_mira,
                a.code, a.name, a.walk_sequence,
                u.nombre AS holder_nombre, u.username AS holder_username, s.holder_id,
                (SELECT count(DISTINCT l.item_id)
                   FROM commercial.inventory_count_scan_log l
                  WHERE l.count_id = s.count_id
                    AND l.aisle_id IS NOT DISTINCT FROM s.aisle_id
                    AND l.slot = 'count_' || s.pass
                    AND l.quantity_native IS NOT NULL)::int AS productos_capturados,
                -- [ICR.M54] CUANDO entro la última captura de este anaquel. Es lo que
                --    distingue "esta contando" de "esta detenido": el tiempo que lleva tomado
                --    sube igual en los dos casos, y es el unico que se publicaba.
                (SELECT max(l.applied_at)
                   FROM commercial.inventory_count_scan_log l
                  WHERE l.count_id = s.count_id
                    AND l.aisle_id IS NOT DISTINCT FROM s.aisle_id
                    AND l.slot = 'count_' || s.pass) AS ultima_captura
           FROM commercial.inventory_count_rack_state s
           LEFT JOIN commercial.v_warehouse_racks a ON a.id = s.aisle_id
           LEFT JOIN commercial.warehouse_bins wb ON wb.id = s.aisle_id
           LEFT JOIN identity.users u ON u.id = s.holder_id
          WHERE s.count_id = ?
          ORDER BY s.pass ASC, (s.aisle_id IS NULL) ASC,
                   a.walk_sequence ASC NULLS LAST, a.code ASC, s.aisle_id ASC`,
        [...deLaReserva.bindings, uid, countId],
      );

      const racks = (rows as FilaDelTablero[]).map((r) => {
        const precontado =
          Number(r.pass) === 1 &&
          ((r as unknown as { seal_status?: string | null }).seal_status != null ||
            (r.status === 'done' && corte !== null && !!r.finished_at && new Date(r.finished_at).getTime() < corte));
        const extra = r as unknown as { finished_by?: string | null; capturo_quien_mira?: boolean | null };
        const contadoPorMi =
          precontado && !!uid && ((r.held_by ?? []).includes(uid) || extra.finished_by === uid || extra.capturo_quien_mira === true);
        return {
        aisle_id: r.aisle_id as string | null,
        code: InventoryRackQueueService.rotulo(r.aisle_id, r.code, r.name),
        name: r.name as string | null,
        pass: Number(r.pass),
        status: r.status as string,
        walk_sequence: r.walk_sequence === null ? null : Number(r.walk_sequence),
        holder: r.holder_id ? { user_id: r.holder_id, name: r.holder_nombre || r.holder_username || '—' } : null,
        taken_at: r.taken_at,
        /** Minutos que lleva tomado. Es lo que dice a quién ir a ayudar. */
        minutos_tomado: r.taken_at ? Math.round((Date.now() - new Date(r.taken_at).getTime()) / 60000) : null,
        finished_at: r.finished_at,
        released_at: r.released_at,
        release_reason: r.release_reason,
        personas: Array.isArray(r.held_by) ? r.held_by.length : 0,
        productos_capturados: Number(r.productos_capturados) || 0,
        /** `[ICR.M54]` Cuándo entró la última captura de este anaquel en esta vuelta. */
        ultima_captura: (r as unknown as { ultima_captura?: string | null }).ultima_captura ?? null,
        /**
         * ⭐ `[ICR.M54]` Minutos de SILENCIO. `null` = nunca se capturó nada acá.
         *
         * El supervisor no necesita saber quién tiene un anaquel: necesita saber **quién
         * está detenido**. Un anaquel tomado hace 40 minutos con la última captura hace 25
         * es alguien a quien hay que ir a ver; uno tomado hace 40 con captura hace 1 va bien.
         * `minutos_tomado` sube igual en los dos casos, y era lo único que se publicaba.
         */
        minutos_sin_capturar: (r as unknown as { ultima_captura?: string | null }).ultima_captura
          ? Math.round((Date.now() - new Date((r as unknown as { ultima_captura: string }).ultima_captura).getTime()) / 60000)
          : null,
        /** `[ICR.Z1.2]` true = cerrado VACÍO a propósito; false = cerrado normal; null = no se dijo. */
        closed_empty: r.closed_empty === null || r.closed_empty === undefined ? null : r.closed_empty === true,
        precontado,
        sello: ((r as unknown as { seal_status?: string | null }).seal_status ?? null) as 'intacto' | 'roto' | null,
        contado_por_mi: contadoPorMi,
        de_la_reserva: (r as unknown as { de_la_reserva?: boolean | null }).de_la_reserva === true,
        };
      });

      return {
        folio: folio.folio,
        status: folio.status,
        current_pass: Number(folio.current_pass) || 1,
        blind_double_count: !!folio.blind_double_count,
        // ⚠️ `sin_orden_de_recorrido` se publica a propósito: con el catálogo sin capturar, la
        // cola entrega en un orden estable pero que NO es el del almacén. Eso se DECLARA, no se
        // dibuja como si estuviera bien.
        sin_orden_de_recorrido: racks.some((r) => r.aisle_id && r.walk_sequence === null),
        racks,
        resumen: {
          libres: racks.filter((r) => r.status === 'free').length,
          tomados: racks.filter((r) => r.status === 'taken').length,
          terminados: racks.filter((r) => r.status === 'done').length,
          vacios: racks.filter((r) => r.closed_empty === true).length,
        },
        preconteo: enPreconteo(folio),
        cut_at: corte === null ? null : new Date(corte).toISOString(),
        reserva: { medida: reserva.medida, tipos: reserva.reservadas },
        en_la_mano: await this.enLaMano(trx, countId),
      };
    });
  }

  /**
   * ⭐ `[ICR.13+13.E8]` `[ICR.13+13.COMIDA]` Lo que cada quien trae en la mano fuera de su anaquel (ver
   * `EnLaManoDelTablero`). Va en la MISMA transacción que el tablero: «está libre» sale de una sola foto, no de dos
   * lecturas que se cruzan. Sólo lee; sin cantidades.
   */
  private async enLaMano(trx: Knex.Transaction, countId: string): Promise<EnLaManoDelTablero> {
    // Una base sin la migración de la ayuda por niveles (`20261202071719`) o sin la del 13+13 (`20261204163437`) no
    // puede tener niveles partidos ni recuentos tomados: se leen sólo si existen (nunca un 500 en el tablero).
    const { rows: hay } = await trx.raw(
      `SELECT to_regclass('commercial.inventory_count_level_owner') IS NOT NULL AS niveles,
              EXISTS (SELECT 1 FROM pg_attribute
                       WHERE attrelid = to_regclass('commercial.inventory_count_recounts')
                         AND attname = 'taken_by' AND NOT attisdropped) AS tomados,
              EXISTS (SELECT 1 FROM pg_attribute
                       WHERE attrelid = to_regclass('commercial.inventory_count_recounts')
                         AND attname = 'recounted_by' AND NOT attisdropped) AS recontados`,
    );
    const existe = (hay as { niveles: boolean; tomados: boolean; recontados: boolean }[])[0];
    const iso = (v: string | Date) => new Date(v).toISOString();

    // E8: los niveles vivos. La misma regla que `personasEnEspera` (`inventory-level-help.service.ts`): la fila sin
    // cerrar, en un anaquel que no se ha cerrado. Un anaquel cerrado no deja a nadie «ayudando».
    const niveles: EnLaManoDelTablero['niveles'] = [];
    if (existe?.niveles) {
      const { rows } = await trx.raw(
        `SELECT o.owner_user_id AS user_id, o.aisle_id, o.pass, o.bin_id, o.since,
                a.code AS rack_code, a.name AS rack_name, b.code AS bin_code, b.nivel
           FROM commercial.inventory_count_level_owner o
           JOIN commercial.inventory_count_rack_state s
             ON s.count_id = o.count_id AND s.aisle_id = o.aisle_id AND s.pass = o.pass AND s.status <> 'done'
           LEFT JOIN commercial.v_warehouse_racks a ON a.id = o.aisle_id
           LEFT JOIN commercial.warehouse_bins b ON b.id = o.bin_id
          WHERE o.count_id = ? AND o.closed_at IS NULL
          ORDER BY o.owner_user_id, a.code, b.nivel NULLS LAST, b.code`,
        [countId],
      );
      for (const r of rows as {
        user_id: string; aisle_id: string; pass: number | string; bin_id: string; since: string | Date;
        rack_code: string | null; rack_name: string | null; bin_code: string | null; nivel: number | string | null;
      }[]) {
        niveles.push({
          user_id: r.user_id,
          aisle_id: r.aisle_id,
          code: InventoryRackQueueService.rotulo(r.aisle_id, r.rack_code, r.rack_name),
          pass: Number(r.pass),
          bin_id: r.bin_id,
          bin_code: r.bin_code ?? '—',
          nivel: r.nivel == null ? null : Number(r.nivel),
          desde: iso(r.since),
        });
      }
    }

    // COMIDA: los recuentos que cada quien tiene tomados. Con uno tomado nadie está libre: lo deja bloqueado.
    const recuentos: EnLaManoDelTablero['recuentos'] = [];
    if (existe?.tomados) {
      const { rows } = await trx.raw(
        `SELECT taken_by AS user_id, count(*)::int AS tomados
           FROM commercial.inventory_count_recounts
          WHERE count_id = ? AND status = 'tomada' AND taken_by IS NOT NULL
          GROUP BY taken_by`,
        [countId],
      );
      for (const r of rows as { user_id: string; tomados: number | string }[]) recuentos.push({ user_id: r.user_id, tomados: Number(r.tomados) });
    }

    // COMIDA: la última vez que cada quien cerró algo. Sin esto, al arrancar el conteo (nadie ha pedido anaquel) el
    // panel diría que todos pueden ir a comer.
    const fuentes = [
      `SELECT finished_by AS user_id, finished_at AS en FROM commercial.inventory_count_rack_state
        WHERE count_id = ? AND finished_by IS NOT NULL AND finished_at IS NOT NULL`,
    ];
    if (existe?.niveles) {
      fuentes.push(`SELECT closed_by, closed_at FROM commercial.inventory_count_level_owner
                     WHERE count_id = ? AND closed_by IS NOT NULL AND closed_at IS NOT NULL`);
    }
    if (existe?.recontados) {
      fuentes.push(`SELECT recounted_by, recounted_at FROM commercial.inventory_count_recounts
                     WHERE count_id = ? AND recounted_by IS NOT NULL AND recounted_at IS NOT NULL`);
    }
    const { rows: ultimos } = await trx.raw(
      `SELECT user_id, max(en) AS ultimo FROM (${fuentes.join(' UNION ALL ')}) x GROUP BY user_id`,
      fuentes.map(() => countId),
    );
    const cierres = (ultimos as { user_id: string; ultimo: string | Date }[]).map((r) => ({ user_id: r.user_id, ultimo: iso(r.ultimo) }));

    return { niveles, recuentos, cierres };
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // 6. `[ICR.Z0.8]` El conteo completa el mapa (supervisor)
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /**
   * ⭐ `[ICR.Z1.3]` `GET :id/rack/lo-cuenta-otro` — los pares (producto, anaquel, vuelta) que la cola le
   * dio a quien ya los contó en el primer conteo y quedaron para otra persona. Pendiente =
   * `contado_por_otro: false`. Lo leen la compuerta (C) y «Atiende ahora» del supervisor.
   */
  async loCuentaOtro(countId: string): Promise<LoCuentaOtro[]> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run((trx) => leerLoCuentaOtro(trx, countId));
  }

  /**
   * ⭐ `[ICR.Z1.16]` `GET :id/rack/reparto` — sólo lee. Lo que la pantalla del contador consulta cada
   * tanto para enterarse, sin tocar la cola, de que alguien le ayuda («Te ayuda Pedro con los niveles
   * 4 y 5») o de que ya no le queda nada en el anaquel. Sin la migración: `{ lista: false }`.
   */
  async reparto(countId: string): Promise<{ lista: boolean; rack: RackDeLaCola | null; reparto: RepartoDelAnaquel | null; ayuda: AyudaPorNiveles | null }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    return this.tk.run(async (trx) => {
      if (!(await ayudaPorNivelesLista(trx))) return { lista: false, rack: null, reparto: null, ayuda: null };
      const mio = await this.rackDe(trx, countId, uid);
      if (mio) {
        const r = await repartoDelAnaquel(trx, countId, mio.aisle_id, mio.pass, uid);
        return { lista: true, rack: mio, reparto: r.partido ? r : null, ayuda: null };
      }
      return { lista: true, rack: null, reparto: null, ayuda: await ayudaAbiertaDe(trx, countId, uid) };
    });
  }

  /**
   * ⭐ `[ICR.Z1.19]` `GET :id/catalog/telefono` — el catálogo con el que el teléfono RECONOCE sin
   * esperar al servidor (red lenta en las tiendas). CIEGO: ver `catalogo-del-telefono.ts`.
   */
  async catalogoDelTelefono(countId: string): Promise<FilaDelCatalogoDelTelefono[]> {
    return this.tk.run(async (trx) => {
      const folio = (await this.folioOrThrow(trx, countId)) as FolioDeConteo & { stock_source?: string | null };
      return catalogoDelTelefono(trx, { id: folio.id, warehouse_id: folio.warehouse_id, stock_source: folio.stock_source ?? null });
    });
  }

  /** `[ICR.Z1.16]` `GET :id/rack/en-espera` — quiénes pasaron a recontador y siguen sin trabajo (supervisor, «Atiende ahora»). */
  async enEspera(countId: string): Promise<PersonaEnEspera[]> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => ((await ayudaPorNivelesLista(trx)) ? personasEnEspera(trx, countId) : []));
  }

  /** `GET :id/map` — lo que el conteo agrega al mapa y lo que propone quitar, por rack. Sólo lee. */
  async mapa(countId: string): Promise<MapaDelConteo> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run((trx) => leerMapaDelConteo(trx, countId));
  }

  /** `POST :id/map/apply` — agrega todo lo encontrado donde no estaba (idempotente). */
  async aplicarMapa(countId: string): Promise<{ agregadas: number; ya_estaban: number; no_agregables: number }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    const r = await this.tk.run((trx) => aplicarEncontrados(trx, countId, uid));
    this.logger.log(`[ICR.Z0.8] folio ${countId}: ${r.agregadas} asignación(es) encontradas en el conteo agregadas al mapa por ${uid}`);
    return r;
  }

  /** `POST :id/map/remove` — aprueba quitar lo propuesto en UN rack (todas, o sólo `assignment_ids`). */
  async quitarDelMapa(countId: string, dto: { aisle_id?: string | null; assignment_ids?: string[] | null }): Promise<{ quitadas: number; siguen_propuestas: number }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const rack = String(dto?.aisle_id ?? '').trim();
    if (!UUID.test(rack)) throw new BadRequestException('aisle_id inválido');
    const ids = dto?.assignment_ids;
    if (ids != null && (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' || !UUID.test(x))))
      throw new BadRequestException('assignment_ids debe ser una lista de ids');
    const uid = this.userId();
    const r = await this.tk.run((trx) => quitarPropuestasDelRack(trx, countId, uid, rack, ids ?? null));
    this.logger.log(`[ICR.Z0.8] folio ${countId}: ${r.quitadas} asignación(es) del rack ${rack} quitadas del mapa por ${uid}`);
    return r;
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // Auxiliares
  // ───────────────────────────────────────────────────────────────────────────────────────────

  /** El rack que esta persona tiene tomado ahora, si tiene alguno. */
  private async rackDe(trx: Knex.Transaction, countId: string, uid: string): Promise<RackDeLaCola | null> {
    const fila = await trx('commercial.inventory_count_rack_state')
      .where({ count_id: countId, holder_id: uid, status: 'taken' })
      .first('aisle_id', 'pass', 'taken_at');
    if (!fila) return null;
    return this.decorar(trx, fila.aisle_id, fila.pass, fila.taken_at);
  }

  private async decorar(
    trx: Knex.Transaction,
    aisleId: string | null,
    pass: number | string,
    takenAt: string | null,
  ): Promise<RackDeLaCola> {
    const a = aisleId
      ? await trx('commercial.v_warehouse_racks').where('id', aisleId).first('code', 'name', 'walk_sequence')
      : null;
    return {
      aisle_id: aisleId,
      code: InventoryRackQueueService.rotulo(aisleId, a?.code ?? null, a?.name ?? null),
      name: a?.name ?? null,
      pass: Number(pass),
      walk_sequence: a?.walk_sequence === null || a?.walk_sequence === undefined ? null : Number(a.walk_sequence),
      taken_at: takenAt,
    };
  }

  private async libres(trx: Knex.Transaction, countId: string): Promise<number> {
    const r = await trx('commercial.inventory_count_rack_state')
      .where({ count_id: countId, status: 'free' })
      .count('* as n')
      .first();
    return Number(r?.n) || 0;
  }

  /** Los racks ocupados a los que ESTA persona se podría unir (§4.6). */
  private async ocupadosParaUnirse(trx: Knex.Transaction, countId: string, uid: string): Promise<TomarSiguienteRespuesta['puedes_unirte']> {
    const { rows } = await trx.raw(
      `SELECT s.aisle_id, s.pass, s.taken_at, a.code, a.name,
              u.nombre AS holder_nombre, u.username AS holder_username
         FROM commercial.inventory_count_rack_state s
         LEFT JOIN commercial.v_warehouse_racks a ON a.id = s.aisle_id
         LEFT JOIN identity.users u ON u.id = s.holder_id
        WHERE s.count_id = ?
          AND s.status = 'taken'
          AND NOT (?::uuid = ANY(s.held_by))
          AND NOT EXISTS (
                SELECT 1 FROM commercial.inventory_count_rack_state p
                 WHERE p.count_id = s.count_id
                   AND p.aisle_id IS NOT DISTINCT FROM s.aisle_id
                   AND p.pass < s.pass
                   AND ?::uuid = ANY(p.held_by))
        ORDER BY s.taken_at ASC`,
      [countId, uid, uid],
    );
    return (rows as FilaOcupada[]).map((r) => ({
      aisle_id: r.aisle_id as string | null,
      code: InventoryRackQueueService.rotulo(r.aisle_id, r.code, r.name),
      holder: (r.holder_nombre || r.holder_username || null) as string | null,
      desde: r.taken_at as string | null,
    }));
  }

  /**
   * ⭐ **Qué se contó ya en este rack, SIN las cantidades.**
   *
   * §4.6 pide que quien tome un rack relevado «vea lo que ya se contó ahí, para continuar y no
   * recomenzar». §4.3 prohíbe mostrarle la cantidad ajena: el conteo es ciego y decirle «ya hay
   * 24» le da un número al que anclarse. Las dos cosas se cumplen mostrando **qué productos**, no
   * **cuántos** — que además es lo único que hace falta para no recontar.
   */
  private async yaContadoEn(trx: Knex.Transaction, countId: string, aisleId: string | null, pass: number): Promise<NonNullable<RackDeLaCola['ya_contado']>> {
    const { rows } = await trx.raw(
      `SELECT DISTINCT i.product_id, i.product_sku, p.nombre AS name
         FROM commercial.inventory_count_scan_log l
         JOIN commercial.inventory_count_items i ON i.id = l.item_id
         LEFT JOIN public.products p ON p.id = i.product_id
        WHERE l.count_id = ?
          AND l.aisle_id IS NOT DISTINCT FROM ?::uuid
          AND l.slot = ?
          AND l.quantity_native IS NOT NULL
        ORDER BY p.nombre NULLS LAST
        LIMIT 500`,
      [countId, aisleId, `count_${pass}`],
    );
    return (rows as { product_id: string | null; product_sku: string | null; name: string | null }[]).map((r) => ({
      product_id: r.product_id ?? null,
      product_sku: r.product_sku ?? null,
      name: r.name ?? null,
    }));
  }

  private async contarCapturas(trx: Knex.Transaction, countId: string, aisleId: string | null, pass: number): Promise<number> {
    const { rows } = await trx.raw(
      `SELECT count(*)::int AS n
         FROM commercial.inventory_count_scan_log l
        WHERE l.count_id = ?
          AND l.aisle_id IS NOT DISTINCT FROM ?::uuid
          AND l.slot = ?
          AND l.quantity_native IS NOT NULL`,
      [countId, aisleId, `count_${pass}`],
    );
    return Number((rows as { n: number | string }[])[0]?.n) || 0;
  }
}
