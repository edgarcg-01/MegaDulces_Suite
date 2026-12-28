/**
 * ⭐⭐ `[ICR.13+13.O6.C2]` Las acciones de RECUENTO del 13+13, y lo que el supervisor ve del motor.
 *
 * El contador no pasa por aquí: su captura y sus anaqueles siguen en `inventory-count.service.ts` y en la cola de
 * racks, y el motor (`reconciliador.ts`) corre DESPUÉS de lo suyo sin poder frenarlo. Aquí entra quien recuenta:
 * el recontador de fuera (dirigido, búsqueda, muestra, escalamiento, anaquel, barrido) y el supervisor del folio
 * (tercer conteo).
 *
 * ⭐ `[ICR.13+13.E9]` Y el CONTADOR del folio, sin cambiarle el papel (decisión del PM, 2026-12-08: *«será la misma
 * gente, que se pueda recontar pero no en el que contaron ellos»*), con dos candados que viven AQUÍ porque son de la
 * cola, no de las reglas: primero termina de contar (la cola lo dio por terminado o ya se cerraron todos los
 * anaqueles) y no trae anaquel ni niveles de ayuda abiertos (`CONTADOR_PUEDE_RECONTAR`); y nunca recibe lo que él contó
 * (regla 5: la decide el modelo, y la fila de la base —`excluded_user_ids`— la vuelve a vigilar como segundo testigo).
 * ⚠️ Quién PUEDE tomar un recuento lo sigue diciendo el modelo (`tomar`): para que el contador sin papel de recontador
 * lo tome, la configuración que arma `entradas-de-la-base.ts` tiene que contarlo también como recontador.
 *
 * ── La regla de forma ───────────────────────────────────────────────────────────────────────────────────────
 *
 * ⛔ **Cada acción pasa primero por el comando del MODELO, y sólo si el modelo la acepta se escribe.** Las reglas
 * (5: quien contó no recuenta; 6: quien vio el teórico no recuenta; el tercer conteo es de un supervisor; una
 * cantidad es un entero ≥ 0; un nivel es del anaquel) viven en `modelo.ts` y en ningún otro lado. Este servicio
 * reconstruye el folio desde la base (`reconstruir13`), le pide al modelo `tomar` / `recontar` / `buscar` /
 * `barrer`, y si el modelo dice `Rechazo`, contesta 409 con su código y no toca la base. Dos implementaciones de
 * las reglas serían dos verdades; la que escribe es la del modelo.
 *
 * ── Lo que NO devuelve ──────────────────────────────────────────────────────────────────────────────────────
 *
 * ⛔ Ninguna respuesta de recuento trae el teórico, el primer conteo, la cantidad de otro, ni de quién es la muestra:
 * quien recuenta no vio nada de eso (regla 6) y su número vale porque es independiente. Tampoco dice si el recuento
 * «coincidió»: eso también es información del primer conteo. El estado del supervisor dice cuántas tareas hay y quién
 * las tiene, sin cantidades; el teórico de un producto sólo sale por `teorico()`, que deja su huella en
 * `inventory_count_book_views` ANTES de devolverlo, porque esa huella es lo que el modelo usa para la regla 6.
 *
 * ── Concurrencia ────────────────────────────────────────────────────────────────────────────────────────────
 *
 * Todo pasa bajo el candado del folio (`candado13`, el mismo del motor). Las horas se toman con
 * `clock_timestamp()` DESPUÉS del candado: con `now()` (inicio de la transacción) una acción que esperó el candado
 * quedaría registrada antes que la que la hizo esperar (hallazgo C1-6).
 */
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, cambiarEstado } from '@megadulces/platform-core';
import { InventoryCountService, SIN_EQUIVALENCIA, TOPE_CANTIDAD_CONTADA, sinEquivalenciaPendiente } from '../inventory-count.service';
import { costosDelInventario } from '../costo-del-inventario';
import { ACCION_AJUSTA_13, ACCION_SALVEDAD_13, MODOS_DE_CIERRE, decidirAlCierre, elegirLectura, factoresDeEmpaque, type LecturaDelModelo, type ModoDeCierre } from './cierre-con-ajuste';
import { repetir } from './repeticion';
import { Rechazo, type EstadoActa, type Folio1313, type MotivoPrevencion, type TipoTarea } from './modelo';
import { MOTIVO_FOLIO_CERRADO, cancelarRecuentosVivos, candado13, diagnosticar13, reconciliar13, reconstruir13 } from './reconciliador';
import { LISTAS_13, ORIGEN_SIN_EQUIVALENCIA, armarRepeticion, excepcionesDeLaNota, llaveDeFila, notaConExcepcion, notaConSinEquivalencia, sinEquivalenciaDeLaNota, type FilaDeTarea } from './entradas-de-la-base';
import { METODO_13_13 } from './metodo';
import { cantidadesVisibles, productosDePrevencion, type DatosDelRenglon13, type Prevencion13, type TalCual13 } from './prevencion-desglose';
import { PARAMETROS_13_13 } from './reglas';
import { MISMO_RACK, NIVEL_ACTIVO } from '../niveles-del-rack';
// `[ICR.R1.1b]` La unidad del recuento: el mismo rótulo de Kepler y el mismo factor verificado que el conteo.
import { enLaUnidadDelProducto, factorVerificadoSiHayEscalera, type SelloDeUnidad } from '../presentaciones/presentaciones.lectura';
// `[ICR.UM.1]` Qué unidad lleva decimales y cuáles se ofrecen: la tabla del contrato, la misma que lee la pantalla.
import { redondearCantidad, rotuloDeKepler, UNIDADES_QUE_SE_OFRECEN } from '@megadulces/contracts';
import { cantidadInvalida } from '../presentaciones/presentaciones';
import { sembrarAlCerrar, type Siembra } from '../seguimiento/seguimiento.db';
import { elegirParaPrevencion, leerParteAPrevencion, type CandidatoAPrevencion } from './parte-a-prevencion';
import { leerEtapaDelCierre, type EtapaDelCierre } from './etapa-del-cierre';
import { apartarProducto, hayApartados, leerApartados, leerPorRevisar, type PorRevisar13 } from './por-revisar';
import { FORMA_SALIDA_Y_ENTRADA, hayFormaDelAjuste } from '../ajuste-kepler/salida-y-entrada';
import { contarSinNombre } from '../sin-nombre/sin-nombre.sql';
import { leerEquipos, pasillosDeAnaqueles } from '../equipos-por-pasillo';
import { enOrdenDeReparto, estaOcupado, type LugarDeTarea, type Piso } from './reparto-del-recuento';
import { capturasVivasConNivel } from '../niveles-del-rack';
import { MENSAJES_OTRO_PRODUCTO, destinoDelCorrecto, formaDeOtroProducto, leerCorregidos, mismaCorreccion, notaConOtroProducto, otroProductoDeLaNota, type OtroProductoDto, type ProductoCorregido } from '../otro-producto';
import { MENSAJES_FALTANTE, formaDelFaltante, leerAgregados, porQueNoSeAgrega, type AgregarFaltanteDto, type ProductoAgregado } from '../faltante-en-nivel';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Los estados en que un folio todavía se cuenta (los mismos de los guards). */
const CONTABLES = ['counting', 'review'];
/** Las tareas que una persona toma. `barrido_hallazgo` es el renglón de un barrido, no una tarea. */
const TOMABLES = LISTAS_13.filter((x) => x !== 'barrido_hallazgo') as string[];

/**
 * ⚠️ `[ICR.13+13.PRIO]` (Edgar, 2026-12-08 20:00, inventario real de La Piedad Abastos INV-2026-00027) **Sólo lo que
 * mueve el número.** Con los 92 anaqueles cerrados el folio pedía 2,103 tareas; el PM decidió terminar esa noche SÓLO los
 * terceros conteos (los 92 que deciden un número entre dos conteos que no coinciden) y dejar dirigidos, búsquedas,
 * muestras, escalamientos y anaqueles completos para estadística. Lo que alguien ya trae tomado lo termina. La cola de ESTE folio reparte sólo esas listas; las
 * demás tareas siguen en la base, intactas. ⛔ Deuda con nombre: es una lista fija por folio; lo correcto es que el
 * capitán lo decida desde el panel (y un acta «con salvedades» que declare lo que no se hizo).
 */
/**
 * ⚠️ `[ICR.13+13.TIENDA]` (Edgar, 2026-12-08 20:10, INV-2026-00027) **El tercer conteo cuenta sólo la tienda.** La bodega
 * se precapturó en cajas cerradas y es la verdad (opción B, `[ICR.PB.6]`): quien hace el tercer conteo cuenta lo de
 * tienda y el servidor le SUMA lo capturado en bodega (zona `B`, capturas vivas del primer conteo, en la unidad de
 * Kepler) antes de dárselo al modelo, que compara totales. Sin esto, contar sólo tienda borraba la bodega del final.
 * ⛔ Deuda con nombre: lista fija por folio; lo correcto es que el capitán lo elija y que la pantalla lo diga.
 */
const TERCERO_SOLO_TIENDA: ReadonlySet<string> = new Set(['f120f398-e77e-4401-b71a-22061046b4c3']);

const SOLO_LO_QUE_MUEVE_EL_NUMERO: Readonly<Record<string, readonly string[]>> = {
  'f120f398-e77e-4401-b71a-22061046b4c3': ['tercer_conteo'],
};

/**
 * ⚠️ `[ICR.13+13.O15]` Desde cuándo el servidor le suma la bodega al tercer conteo de un folio `TERCERO_SOLO_TIENDA`
 * (entre el último tercero sin la suma, 02:23:22Z, y el primero con ella, 02:24:33Z). Los tomados ANTES se releen al
 * cerrar de las dos formas y se queda la que coincide con otro testigo (`elegirLectura`). ⛔ Deuda con nombre, la
 * misma que `TERCERO_SOLO_TIENDA`: una constante por folio.
 */
const TERCERO_SUMA_BODEGA_DESDE: Readonly<Record<string, string>> = {
  'f120f398-e77e-4401-b71a-22061046b4c3': '2026-12-09T02:24:00Z',
};

/** `[ICR.13+13.O15]` Códigos estables del cierre con ajuste (los lee la pantalla). */
export const CODIGOS_CIERRE_13 = {
  sinClave: 'CIERRE_SIN_CLAVE',
  sinActa: 'CIERRE_SIN_ACTA',
  yaCerrado: 'FOLIO_YA_CERRADO',
  prueba: 'CIERRE_FOLIO_DE_PRUEBA',
  /** `[O15.3]` El modo no es uno de `MODOS_DE_CIERRE` (400). */
  modo: 'CIERRE_MODO_INVALIDO',
  /** `[O15.3]` «Tal cual» pide saber qué se vendió después del corte y no se pudo medir (409): no se adivina. */
  ventaNoMedida: 'CIERRE_VENTA_NO_MEDIDA',
} as const;

/** `[ICR.13+13.O15]` Lo que devuelve el cierre: cuántos productos mueven Kepler y cuántos quedan como salvedad. */
export interface Cierre13 {
  folio: string;
  /** `reconciled` al cerrar; `ready_to_reconcile` en una simulación (`[O15.3]`), que no cambia el folio. */
  status: 'reconciled' | 'ready_to_reconcile';
  /** Productos confirmados (A1 + B) con ajuste distinto de cero: los que mueven Kepler. */
  ajustan: number;
  /** Confirmados (A1 + B), con o sin diferencia. */
  confirmados: number;
  /** No confirmados con diferencia contra Kepler: se quedan como Kepler y se declaran. */
  salvedades: number;
  /** Productos por clase (`cierre-con-ajuste.ts`). */
  por_clase: Record<string, number>;
  /** Neto del ajuste a costo confiable, SIN IVA; los productos sin costo no se suman y se cuentan aparte. */
  neto_sin_iva: number;
  sin_costo: number;
  /** `[ICR.13+13.TIENDA]` Terceros conteos tomados antes de la suma de bodega, y cómo se leyeron. */
  terceros_releidos: { con_bodega: number; tal_cual: number; ambiguos: number };
  /** `[O15.3]` Con qué regla se cerró (o se simuló). */
  modo: ModoDeCierre;
  /** `[ICR.8E.33]` En el modo «inicial»: lo que pasa a Prevención, con qué parte del dinero se cortó y lo que va a cero. */
  inicial?: { a_prevencion: number; a_prevencion_sin_iva: number; parte: number; parte_de: 'respuesta' | 'decision'; a_cero: number };
  /** `[O15.3]` `true` = no se escribió nada: es lo que el cierre haría. */
  simulado: boolean;
  /** `[O15.3]` Lo que mueve Kepler, por clase: productos con ajuste distinto de cero y su neto a costo confiable, SIN IVA. */
  mueven_por_clase: Record<string, { productos: number; neto_sin_iva: number; sin_costo: number }>;
  /**
   * `[O15.3]` La venta después del corte (tickets de mostrador de Kepler en la sucursal del almacén), con la que «tal
   * cual» deja como Kepler lo que nadie encontró pero se vendió. `medida: false` en «sólo lo confirmado» (no se usa).
   */
  venta_tras_corte: { medida: boolean; ultimo_ticket: string | null };
  /**
   * `[ICR.SEG.2]` La lista del seguimiento que sembró el cierre, o por qué no la sembró (las reglas de Dirección sin
   * contestar, una base sin clase ABC). No viene en una simulación.
   */
  seguimiento?: Siembra;
}

/** `[ICR.13+13.O15]` El cierre como lo ve el panel. */
export interface Cierre13Estado {
  cerrado: boolean;
  puede_cerrar: boolean;
  /** Por qué quien pregunta no puede cerrar todavía; `null` si puede o si ya está cerrado. */
  motivo: string | null;
  /** `[ICR.8E.33]` ¿Ya terminó Prevención? Sin el campo: sin cerrar, o cerrado sin lista de Prevención. */
  etapa?: EtapaDelCierre;
}

/** Código estable del 409 cuando el folio no es 13+13. */
export const NO_ES_13_13 = 'NO_ES_13_13';
/** Código estable del 409 cuando el folio ya no se cuenta. */
export const FOLIO_NO_SE_CUENTA = 'FOLIO_NO_SE_CUENTA';
/** `[ICR.13+13.O6.C2]` Deuda con nombre: el barrido todavía no da de alta un producto que no está en el folio. */
export const PRODUCTO_FUERA_DEL_FOLIO = 'PRODUCTO_FUERA_DEL_FOLIO';
/**
 * `[ICR.13+13.F]` Los códigos de la firma del acta (409 salvo `NO_PUEDE_FIRMAR` y `SALVEDADES_SOLO_DIRECCION`, que son
 * 403, y `SALVEDADES_SIN_MOTIVO`, que es 400).
 */
export const CODIGOS_FIRMA_13 = {
  noPuede: 'NO_PUEDE_FIRMAR',
  noCumple: 'ACTA_NO_CUMPLE',
  motor: 'MOTOR_NO_AL_DIA',
  yaFirmada: 'ACTA_YA_FIRMADA',
  salvedadesSoloDireccion: 'SALVEDADES_SOLO_DIRECCION',
  salvedadesSinMotivo: 'SALVEDADES_SIN_MOTIVO',
} as const;

/**
 * `[ICR.13+13.F.S]` Lo mínimo que se escribe para firmar con salvedades. Es el mismo piso que exige la base
 * (`ck_inv_acts_forzada`: `length(btrim(forced_reason)) >= 10`) y el modelo (`Folio1313.firmar`): una sola regla.
 */
export const SALVEDADES_MINIMO = 10;

/**
 * `[ICR.13+13.F]` La firma del acta 13+13, como la ve el panel. `puede_firmar` lo calcula el servidor para QUIEN
 * pregunta (capitán del folio o clave de Dirección) y sólo con el folio contándose; el porqué va en `motivo`.
 */
export interface Firma13 {
  firmada: boolean;
  firmado_por: string | null;
  firmado_en: string | null;
  /** Con qué derecho firmó: `capitan` del folio o `direccion` (la clave). */
  como: 'capitan' | 'direccion' | null;
  puede_firmar: boolean;
  /** Por qué quien pregunta no puede firmar todavía (o nunca). `null` si puede o si ya está firmada. */
  motivo: string | null;
  /**
   * `[ICR.13+13.F.S]` (Edgar, 2026-12-08) Dirección puede cerrar un acta que NO cumple, escribiendo por qué: lo no
   * terminado queda declarado en el acta. Sólo con la clave de firma, con el folio contándose y el motor al día.
   */
  puede_firmar_con_salvedades: boolean;
  /** La firma se dio sin cumplir las cinco condiciones. */
  con_salvedades: boolean;
  /** Lo que escribió Dirección al firmar con salvedades; `null` si no las hubo. */
  salvedades: string | null;
  /** Quién es el capitán, para decir a quién buscar. */
  capitan: string | null;
}

/**
 * `[ICR.R2a]` Una unidad en que se puede recontar: cuántas de la nativa trae. ⭐ `[ICR.RD13]` `factor: null` = no se
 * sabe: se ofrece igual en el reconteo de diferencias (Edgar, 2026-12-21: «siempre debemos ofrecer todas las unidades de
 * medida») y lo recontado así pasa a Prevención sin convertir.
 */
export interface UnidadDeRecuento {
  unidad: string;
  factor: number | null;
}

/** ⭐ `[ICR.RD13]` Las unidades que se ofrecen SIEMPRE en el reconteo de diferencias, sepa o no el sistema su equivalencia. */
export const UNIDADES_DE_SIEMPRE = ['PZA', 'PAQ', 'CJA'] as const;

/** Lo que la pantalla del recontador muestra de una tarea. ⛔ Sin cantidades de nadie. */
export interface TareaCiega13 {
  tarea_id: string;
  tipo: TipoTarea;
  /** Qué captura pide para cerrarla. */
  pide: 'cantidad' | 'encontrado' | 'vistos';
  /**
   * `unidad` (`[ICR.13+13.O6.C3]`): la del renglón del libro, en la que se pide el número. No es un secreto —es la
   * unidad, no la cantidad— y sin ella la pantalla preguntaría «¿cuántas?» sin decir de qué.
   */
  producto: {
    item_id: string;
    product_id: string | null;
    sku: string | null;
    nombre: string | null;
    unidad: string | null;
    /**
     * ⭐ `[ICR.R2a]` Las unidades en que se puede recontar, cada una con el factor que el servidor va a aplicar (la
     * nativa primero, con 1). Sólo las que tienen factor verificado: otra unidad se rechazaría (`UNIDAD_SIN_EQUIVALENCIA`).
     * ⭐ `[ICR.RD13]` Salvo en el reconteo de diferencias: ahí van también pieza, paquete y caja (y las demás de la ficha)
     * con `factor: null`; lo recontado en una de ésas pasa a Prevención.
     * No es un secreto: es la unidad y su equivalencia, nunca una cantidad (sigue ciega).
     */
    unidades: UnidadDeRecuento[];
    /**
     * ⭐ `[ICR.UM.2]` (Edgar, 2026-12-27: «todas las unidades deben de estar disponibles») Las demás unidades de la tabla
     * (kilo, bulto, cubeta…), detrás de «Otra». Sólo en el reconteo de diferencias; en las demás tareas va vacía, porque
     * ahí una unidad sin equivalencia se rechaza. Va aparte de `unidades` para no llenar de botones un teléfono anterior.
     */
    otras_unidades: UnidadDeRecuento[];
  } | null;
  anaquel: { id: string; codigo: string | null } | null;
  nivel: { id: string; codigo: string | null } | null;
  /** Dirigido y tercer conteo: los anaqueles donde alguien anotó el producto (ahí se recuenta). */
  donde_se_anoto: { id: string; codigo: string | null }[];
  /**
   * `[ICR.13+13.O5]` (hallazgo O7-10) Los anaqueles donde un BARRIDO vio el producto y nadie lo había anotado. Sin
   * esto la tarea mandaba sólo a donde se anotó en el primer conteo: quien recontaba confirmaba esa parte y lo que
   * el barrido había visto se volvía a perder. No repite los de `donde_se_anoto`. ⛔ Sin cantidades.
   */
  donde_lo_vio_el_barrido: { id: string; codigo: string | null }[];
  /** Barrido: los niveles del anaquel, para anotar en cuál se vio cada cosa. */
  niveles: { id: string; codigo: string | null }[];
  /**
   * ⭐ `[ICR.13+13.E12]` A DÓNDE IR, en el orden en que se camina (`pick_sequence`). Es lo primero que necesita quien
   * recuenta: en la prueba de La Piedad Abastos (2026-12-08) la búsqueda decía «búscalo en toda la sucursal» con el
   * producto en el mapa en TE04 nivel 8. Un renglón (muestra, escalamiento, anaquel, recuento completo): su nivel. Un
   * barrido: el anaquel entero. Un producto (dirigido, tercer conteo, búsqueda): donde se anotó, donde lo vio un
   * barrido y donde lo tiene el mapa (`v_product_bin_location`, bodega incluida), sin repetir. ⛔ Sin cantidades.
   */
  ir_a: Parada13[];
  tomada_desde: string | null;
  /** `[ICR.FL.RD2]` Quien pregunta anotó este producto en este nivel en el primer conteo (sólo con excepción autorizada). */
  counted_by_me?: boolean;
}

/** `[ICR.13+13.E12]` Un lugar a donde ir, como lo lee quien recuenta en la etiqueta del anaquel. ⛔ Sin cantidades. */
export interface Parada13 {
  /** El anaquel por su código (`TE04`); `null` si la ubicación no cuelga de un anaquel (carreta, legado). */
  anaquel: string | null;
  /** El número de nivel (`warehouse_bins.nivel`); `null` = el anaquel entero, o la ubicación no lo trae. */
  nivel: number | null;
  /** La etiqueta de la ubicación (`TE048`), para cuando no hay anaquel o nivel que decir. `null` = el anaquel entero. */
  ubicacion: string | null;
  /** `T` tienda · `B` bodega · `null` sin zona. */
  zona: string | null;
  /** Por qué se va ahí: la tarea lo manda, ahí se anotó al contar, ahí lo vio un barrido, o ahí lo tiene el mapa. */
  por: 'tarea' | 'anotado' | 'barrido' | 'mapa';
}

/** `[ICR.13+13.O6.C3]` Un folio 13+13 donde la persona recuenta. ⛔ Sin cantidades. */
export interface FolioDondeRecuento {
  id: string;
  folio: string;
  status: string;
  /** El NOMBRE de la sucursal, nunca su código. */
  sucursal: string | null;
  es_prueba: boolean;
  /** `[ICR.13+13.E9]` `counter` sólo aparece cuando ese contador ya puede recontar (`CONTADOR_PUEDE_RECONTAR`). */
  papeles: ('recounter' | 'supervisor' | 'counter')[];
  /** `[ICR.13+13.E9]` Recuenta como contador del folio (sin papel de recontador): nunca le toca lo que él contó. */
  recuenta_como_contador: boolean;
  /** `[ICR.FL.E1]` Recuentos que ESTA persona puede hacer ahora (el suyo tomado más los pendientes que no contó). Sin cantidades. */
  recounts_ready: number;
  /** `[ICR.FL.E1]` Anaqueles del folio que siguen sin cerrar. */
  racks_open: number;
}

export interface Siguiente13 {
  estado: 'asignada' | 'ya_era_tuya' | 'sin_tareas';
  tarea: TareaCiega13 | null;
  /** Sin tareas: por qué ninguna de las pendientes puede ser tuya, en palabras. */
  motivo: string | null;
  /** Cuántas pendientes no se le dieron a esta persona, por código. `ANAQUEL_OCUPADO`: sí son para ella, pero ahí ya hay gente. */
  rechazos: Record<string, number>;
  /** `[ICR.FL.RD2]` Sin tareas, pero con anaqueles todavía por cerrar: después pueden salir más. */
  racks_open?: boolean;
}

export interface HacerRecuento13Dto {
  /** Dirigido, tercer conteo, muestra, escalamiento, anaquel, recuento completo: cuántas piezas contaste. */
  cantidad?: number;
  /** Búsqueda: cuántas encontraste (0 si no apareció). */
  encontrado?: number;
  /** Barrido: lo que viste en el anaquel, nivel por nivel. */
  vistos?: { bin_id: string; product_id: string; cantidad: number }[];
  /**
   * `[ICR.R1.1b]` En qué unidad se contó `cantidad` o `encontrado` (rótulo de Kepler: `CJA`, `PAQ`…; `CAJA` se lleva
   * a `CJA`). Sin ella, la cantidad es de la unidad del producto, como antes. Con ella, el servidor la convierte con
   * el factor VERIFICADO y guarda la unidad, el factor y su origen; sin factor verificado la rechaza
   * (`UNIDAD_SIN_EQUIVALENCIA`): un recuento alimenta al motor y no puede quedar en una unidad que nadie sabe leer.
   * No aplica al barrido (`vistos`), que se anota en la unidad del producto.
   */
  unidad?: string;
  /**
   * ⭐ `[ICR.R2d]` **«No hay»**, dicho con el botón (D16): la cantidad (o lo encontrado) es 0 y queda MARCADA
   * (`inventory_count_recounts.none_found`). Sin unidad ni número (o con 0). No aplica al barrido. Sin él, un 0
   * tecleado sigue entrando un inventario más (teléfono viejo) y se distingue solo: es el 0 sin marca.
   */
  none_found?: boolean;
  /**
   * ⭐ `[ICR.8E.19]` **«Es otro producto»**: lo anotado en ese nivel era de otro producto. Va solo (sin `cantidad` ni
   * `none_found`): el de la tarea queda en cero ahí y éste entra en el mismo nivel, en una sola transacción. Sólo en el
   * reconteo de diferencias, que es el que se hace en un nivel. Las reglas, en `otro-producto.ts`.
   */
  otro_producto?: OtroProductoDto;
}

export interface Hecho13 {
  /**
   * `repeated` ⭐ `[ICR.R4a]` = la tarea ya estaba hecha por esta misma persona con este mismo número (se cayó la red
   * después de guardar y el teléfono la reenvió): no se escribió nada otra vez. Mismo nombre que en el Seguimiento.
   */
  hecho: { tarea_id: string; tipo: TipoTarea; repeated?: boolean };
  /** ⛔ Si el motor no pudo correr después del recuento, se dice: `NO_MEDIDO`, nunca «al día». */
  motor: 'al_dia' | 'NO_MEDIDO';
  siguiente: Siguiente13;
}

/** `[ICR.8E.15]` Desde que se cuenta hasta antes de cerrar: después, lo dudoso se trabaja en Seguimiento. */
const POR_REVISAR_EN: readonly string[] = ['counting', 'review', 'ready_to_reconcile'];

export interface Estado13 {
  folio: { id: string; folio: string; status: string; sucursal: string | null; es_prueba: boolean };
  /** `[ICR.8E.15]` Lo que se mira antes de que la gente se vaya. Sin cantidades. `null` = el folio ya terminó. */
  por_revisar: PorRevisar13 | null;
  pausa: { hasta: string; motivo: string | null } | null;
  acta: EstadoActa;
  /** `[ICR.13+13.F]` La firma del acta (D-FIRMA: capitán del folio o Dirección). */
  firma: Firma13;
  /** `[ICR.13+13.O15]` El cierre con el ajuste (después de la firma). */
  cierre: Cierre13Estado;
  veredictos: { user_id: string; nombre: string | null; ronda: 1 | 2; errores: number; veredicto: string }[];
  /**
   * `[ICR.13+13.RC]` Quien contó poco y el supervisor PUEDE mandar a «Recontar todo lo suyo» (vacío en los folios con
   * el recuento automático). `renglones` es cuántos anotó; `hasta`, el tope del folio.
   */
  recuento_completo: { hasta: number; automatico: boolean; elegibles: { user_id: string; nombre: string | null; renglones: number }[] };
  /** Tareas por tipo y estado (sin `barrido_hallazgo`, que son renglones de un barrido). */
  tareas: { tipo: string; pendiente: number; tomada: number; hecha: number; cancelada: number }[];
  tomadas: { tarea_id: string; tipo: string; user_id: string; nombre: string | null; desde: string | null }[];
  /** `[ICR.FL.R7]` Escaneos con un código que nadie reconoce y siguen sin nombre; `null` = no se pudo medir. */
  sin_nombre: number | null;
  /** `renglones`: cuántos anotó en su conteo; 0 = terminó sin anotar ningún producto (`[ICR.13+13.SIM]`). */
  contadores: { user_id: string; nombre: string | null; termino: string | null; renglones: number }[];
  recontadores: { user_id: string; nombre: string | null }[];
  /** `[ICR.13+13.O6.C3]` Quién hace el tercer conteo: la pantalla ofrece «Hacer un tercer conteo» sólo a ellos. */
  supervisores: { user_id: string; nombre: string | null }[];
  /** ⭐ Lo que el modelo pide y la base no tiene (o al revés). Distinto de cero = el motor no corrió tras la última acción. */
  motor: { al_dia: boolean; faltan: number; sobran: number };
  inconsistencias: { codigo: string; motivo: string; entrada: string; ref: string | null }[];
  no_modelado: string[];
  /** ⛔ Sin cantidades: el supervisor puede hacer un tercer conteo y no debe ver el primero (regla 6). */
  capturas_vs_count_1: { renglones: number; no_cuadran: string[] };
  /**
   * ⭐ `[ICR.13+13.E14]` Recuentos pendientes que NADIE del equipo puede hacer sin romper la regla 5 (todos los que tienen el
   * papel lo contaron, o vieron el teórico). `candidatos`: quienes lo contaron y podrían hacerlo con una excepción (vacío =
   * ni así: falta gente en el equipo). `autorizados`: a quién ya se le autorizó. En el orden de la fila. ⛔ Sin cantidades.
   */
  atoradas: { tarea_id: string; tipo: string; que: string | null; candidatos: PersonaDelFolio13[]; autorizados: PersonaDelFolio13[] }[];
  /** ⭐ `[ICR.13+13.E14]` Las excepciones a la regla 5 autorizadas en el folio: quién, a quién, cuándo y por qué. Nunca se esconden. */
  excepciones: Excepcion13[];
  /** ⭐ `[ICR.13+13.E14]` Quien pregunta puede autorizarla: supervisor del folio o capitán, con el folio contándose. */
  puede_autorizar_excepcion: boolean;
  /** `[ICR.RD3b]` El conteo y reconteo de diferencias; `null` en el 13+13 de La Piedad. ⛔ Sin cantidades. */
  diferencias: Diferencias13 | null;
  /** `[ICR.8E.19]` Lo que al recontar resultó ser otro producto: cuál era, cuál es, dónde y quién lo corrigió. ⛔ Sin cantidades. */
  corregidos: ProductoCorregido[];
  /** `[ICR.8E.9]` Lo que se agregó en un nivel ya cerrado: dónde, por qué y quién. ⛔ Sin cantidades. */
  agregados: ProductoAgregado[];
}

/** `[ICR.RD3b]` Lo que el supervisor ve del reconteo de diferencias: la hora de corte, Prevención y la calidad del conteo. */
export interface Diferencias13 {
  /** Quién dio la hora de corte y cuándo; `null` si no se ha cortado. */
  corte: { en: string; user_id: string; nombre: string | null } | null;
  /** Quien pregunta puede dar la hora de corte ahora (la misma regla que la acción). */
  puede_cortar: boolean;
  /** Por qué no, en palabras; `null` si puede o si ya se cortó. */
  no_corta: string | null;
  /** Lo que pasó a Prevención hasta ahora, por motivo (D31). */
  /** `sin_equivalencia` sólo viene cuando hay alguno ([ICR.RD13]); quien lee, `?? 0`. */
  prevencion: { total: number; por_motivo: Omit<Record<MotivoPrevencion, number>, 'sin_equivalencia'> & { sin_equivalencia?: number } };
  /** La calidad del conteo por persona, de los reconteos de diferencias (D32): ubicaciones recontadas y en cuántas acertó. */
  calidad: { user_id: string; nombre: string | null; revisados: number; aciertos: number }[];
}

/** `[ICR.13+13.E14]` Una persona del folio por su nombre (el id se queda para la acción). */
export interface PersonaDelFolio13 {
  user_id: string;
  nombre: string | null;
}

/** `[ICR.13+13.E14]` Una excepción a la regla 5, como la lee el panel y como la devuelve autorizarla. */
export interface Excepcion13 {
  tarea_id: string;
  tipo: string;
  /** El producto y su ubicación (o el anaquel, en un barrido), por su nombre y su código. */
  que: string | null;
  /** El estado de la tarea hoy (pendiente, tomada, hecha, cancelada). */
  estado: string | null;
  user_id: string;
  nombre: string | null;
  por: string;
  por_nombre: string | null;
  motivo: string;
  en: string;
}

/** `[ICR.13+13.E14]` Lo que manda el panel: a quién. El motivo, si no llega, es el que pidió Edgar. */
export interface AutorizarExcepcion13Dto {
  persona?: string;
  motivo?: string;
}

/** `[ICR.13+13.E14]` El motivo de la excepción (Edgar, 2026-12-08: «si no existe más gente disponible»). */
export const MOTIVO_EXCEPCION_13 = 'Sin más gente disponible';

export interface Teorico13 {
  product_id: string;
  renglones: { item_id: string; sku: string | null; esperado: number; unidad: string | null }[];
  /** Lo que ver el teórico le cambia a quien lo vio (regla 6). */
  aviso: string;
  /** Tareas que la persona tenía tomadas de ese producto y se devolvieron a la fila. */
  soltadas: number;
}

const MENSAJES: Record<string, string> = {
  TAREA_NO_DISPONIBLE: 'Esa tarea ya la tomó alguien más.',
  NO_ES_RECONTADOR: 'No eres recontador de este inventario.',
  NO_ES_SUPERVISOR: 'El tercer conteo lo hace un supervisor del folio.',
  RECONTADOR_YA_LO_CONTO: 'Tú contaste eso: lo recuenta otra persona.',
  RECONTADOR_VIO_EL_TEORICO: 'Viste el teórico de ese producto: ya no puedes recontarlo.',
  TAREA_NO_ES_TUYA: 'Esa tarea no está tomada por ti.',
  // `[ICR.R4a]` El mismo código y la misma forma que el Seguimiento (`seguimiento.service.ts`); aquí se avisa al supervisor.
  TAREA_YA_HECHA: 'Ese recuento ya lo hiciste; lo asentado no se cambia. Avisa a tu supervisor si te equivocaste.',
  TAREA_CANCELADA: 'Esa tarea ya no hace falta: se canceló. Pide la siguiente.',
  TAREA_DE_OTRO_TIPO: 'Esa tarea pide otra captura.',
  CANTIDAD_INVALIDA: 'La cantidad tiene que ser un número entero, de 0 en adelante (en el barrido, de 1 en adelante). Sólo los kilos llevan decimales.',
  NIVEL_DESCONOCIDO: 'Ese nivel no es de este anaquel.',
  EL_MODELO_NO_LA_PIDE: 'ya no hace falta',
  // `[ICR.RP.1]` Hay recuentos para esta persona, pero en lugares donde ya hay gente: espera, no terminó.
  ANAQUEL_OCUPADO: 'Los anaqueles que faltan están ocupados. En cuanto se libere un lugar te toca un recuento.',
  // `[ICR.13+13.RC]` La orden de recontar todo lo de quien contó poco.
  NO_ES_SUPERVISOR_DEL_FOLIO: 'Eso lo decide un supervisor de este inventario.',
  RECUENTO_COMPLETO_AUTOMATICO: 'En este inventario a quien contó poco ya se le recuenta todo solo.',
  NO_HA_TERMINADO: 'Esa persona sigue contando: primero tiene que terminar.',
  SIN_RENGLONES: 'Esa persona no anotó nada.',
  CONTO_MAS_DEL_TOPE: 'Esa persona contó más renglones de los que se recuentan completos: lleva su muestra.',
  YA_SE_RECUENTA_TODO: 'Ya se ordenó recontar todo lo de esa persona.',
  YA_ESCALADO: 'Esa persona ya escaló: todo lo suyo ya se recuenta.',
  NADA_QUE_RECONTAR: 'Todo lo de esa persona ya se recontó en su muestra.',
  SIN_ASIGNACION_DE_CONTADOR: 'Esa persona contó sin estar en el equipo como contador: agrégala en «Quién cuenta» y vuelve a intentarlo.',
  // `[ICR.13+13.E9]` El contador que todavía cuenta: primero lo suyo.
  CONTADOR_SIGUE_CONTANDO: 'Primero termina de contar tus anaqueles; después te tocan recuentos.',
  // `[ICR.13+13.E14]` La excepción a la regla 5.
  MOTIVO_REQUERIDO: 'Falta el motivo de la excepción.',
  // `[ICR.RD2]` La hora de corte del reconteo de diferencias (D33).
  // `[ICR.RD3c]` En pantalla, «hora de corte» es cuando se toma lo que dice Kepler: el cierre del recuento se dice «cerrar».
  NO_ES_FLUJO_DE_DIFERENCIAS: 'Este inventario no cierra el recuento: se recuenta hasta terminar.',
  NO_PUEDE_CORTAR: 'El recuento lo cierra un supervisor de este inventario o el capitán.',
  ANAQUELES_ABIERTOS: 'Todavía hay anaqueles sin cerrar: primero se termina de contar.',
  YA_SE_CORTO: 'El recuento ya se cerró.',
  // `[ICR.8E.19]` «Es otro producto» al recontar.
  ...MENSAJES_OTRO_PRODUCTO,
  // `[ICR.8E.9]` Agregar lo que se saltaron en un nivel cerrado.
  ...MENSAJES_FALTANTE,
  PRODUCTO_DESCONOCIDO: 'Ese producto ya no está en el catálogo. Búscalo otra vez.',
};

/**
 * `[ICR.13+13.E14]` Los rechazos de la excepción, en palabras de quien la autoriza: hablan de la PERSONA que la recibiría,
 * no de quien pregunta (`NO_ES_RECONTADOR` le dice «no eres recontador» al recontador; aquí sería mentira).
 */
const MENSAJES_EXCEPCION: Record<string, string> = {
  TAREA_NO_PENDIENTE: 'Ese recuento ya no espera: alguien lo tomó o ya se hizo.',
  EL_MODELO_NO_LA_PIDE: 'Ese recuento ya no hace falta.',
  NO_PUEDE_AUTORIZAR: 'La excepción la autoriza un supervisor o el capitán de este inventario.',
  EXCEPCION_A_SI_MISMO: 'No puedes autorizarte a ti mismo: pídelo a otro supervisor o al capitán.',
  NO_ES_RECONTADOR: 'Esa persona no recuenta en este inventario.',
  NO_ES_SUPERVISOR: 'El tercer conteo lo hace un supervisor, y esa persona no lo es.',
  RECONTADOR_VIO_EL_TEORICO: 'Esa persona vio el teórico de ese producto: no puede recontarlo.',
  NO_HACE_FALTA_EXCEPCION: 'Esa persona no contó eso: lo puede recontar sin excepción.',
  EXCEPCION_YA_AUTORIZADA: 'Esa persona ya tiene la excepción para este recuento.',
  HAY_QUIEN_LA_HAGA: 'Todavía hay quien puede hacerlo sin excepción.',
};

function excepcionHttp(codigo: string, detalle?: string): Error {
  const message = MENSAJES_EXCEPCION[codigo];
  if (codigo === 'NO_PUEDE_AUTORIZAR') return new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: codigo, message });
  return message ? new ConflictException({ statusCode: 409, error: 'Conflict', code: codigo, message }) : rechazoHttp(codigo, detalle);
}

/** `[ICR.13+13.E14]` Qué se recuenta, en palabras: el producto y su ubicación (o el anaquel, en un barrido). Sin ids. */
export function queDeLaTarea(f: { producto?: string | null; sku?: string | null; nivel?: string | null; anaquel?: string | null }): string | null {
  return [f.producto ?? f.sku, f.nivel ?? f.anaquel].filter((x): x is string => !!x).join(' · ') || null;
}

/**
 * ⭐ `[ICR.13+13.E9]` ¿El CONTADOR de la asignación `a` (alias de `inventory_count_assignments`) ya puede recontar?
 * UNA sola definición: la leen «mis folios» y la cola de recuentos, para que la pantalla no ofrezca un folio donde la
 * cola no le daría nada (ni al revés).
 *
 *  · Terminó de contar: la cola lo dio por terminado (`work_finished_at`, lo escribe cuando ya no tiene anaquel ni
 *    nivel que darle) o ya se cerraron TODOS los anaqueles del folio, que es cuando el modelo termina a todos.
 *  · Y no trae nada tomado: ni un anaquel (`rack_state.holder_id`) ni niveles de ayuda abiertos (`level_owner`, la
 *    misma regla que `ayudaAbiertaDe`). Un contador terminado puede volver a tomar un anaquel que alguien soltó:
 *    mientras lo trae, primero lo termina.
 *
 * ⛔ Que pueda recontar no es que pueda recontar cualquier cosa: lo que él contó nunca (regla 5, en el modelo y en
 * `excluded_user_ids`).
 * ⚠️ Una base sin la migración de la ayuda por niveles (`20261202071719`) no tiene `level_owner`: ahí nadie puede traer
 * niveles de ayuda, así que esa parte se omite (`conAyudaPorNiveles = false`) en vez de reventar con un 500.
 */
export function contadorPuedeRecontar(conAyudaPorNiveles = true): string {
  const ayuda = conAyudaPorNiveles
    ? `
   AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_level_owner o
                     JOIN commercial.inventory_count_rack_state s
                       ON s.count_id = o.count_id AND s.aisle_id = o.aisle_id AND s.pass = o.pass AND s.status <> 'done'
                    WHERE o.count_id = a.count_id AND o.owner_user_id = a.user_id AND o.closed_at IS NULL)`
    : '';
  return `(a.assignment_role = 'counter'
   AND (a.work_finished_at IS NOT NULL
        OR (EXISTS (SELECT 1 FROM commercial.inventory_count_rack_state s
                     WHERE s.count_id = a.count_id AND s.pass = 1)
            AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_rack_state s
                             WHERE s.count_id = a.count_id AND s.pass = 1 AND s.status <> 'done')))
   AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_rack_state s
                    WHERE s.count_id = a.count_id AND s.status = 'taken' AND s.holder_id = a.user_id)${ayuda})`;
}
/** `[ICR.13+13.E9]` La regla completa (con la ayuda por niveles), como corre en producción. */
export const CONTADOR_PUEDE_RECONTAR = contadorPuedeRecontar(true);

/** `[ICR.13+13.E9]` La regla para ESTA base: sin la tabla de la ayuda por niveles, sin esa parte. */
async function reglaDelContador(trx: Knex.Transaction): Promise<string> {
  const { rows } = (await trx.raw(`SELECT to_regclass('commercial.inventory_count_level_owner') IS NOT NULL AS hay`)) as { rows?: { hay?: boolean }[] };
  return contadorPuedeRecontar(rows?.[0]?.hay === true);
}
/** Los rechazos que son un dato mal escrito (400), no un conflicto con el estado del folio (409). */
const DE_DATO = new Set(['CANTIDAD_INVALIDA', 'NIVEL_DESCONOCIDO', 'MOTIVO_REQUERIDO', 'UNIDAD_SIN_EQUIVALENCIA', 'CANTIDAD_SOBRE_EL_TOPE']);

function rechazoHttp(codigo: string, detalle?: string): Error {
  const cuerpo = { code: codigo, message: MENSAJES[codigo] ?? detalle ?? codigo };
  return DE_DATO.has(codigo)
    ? new BadRequestException({ statusCode: 400, error: 'Bad Request', ...cuerpo })
    : new ConflictException({ statusCode: 409, error: 'Conflict', ...cuerpo });
}

const iso = (v: Date | string | null | undefined): string | null => (v == null ? null : (v instanceof Date ? v : new Date(v)).toISOString());
const ms = (v: Date | string): number => (v instanceof Date ? v.getTime() : new Date(v).getTime());

@Injectable()
export class Recuento13Service {
  private readonly logger = new Logger(Recuento13Service.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    /**
     * `[ICR.13+13.O6.C3]` Sólo para la UNIDAD de la tarea, con el mismo resolvedor que el conteo (`unidadesDeConteo`:
     * la ficha de Kepler de la sucursal primero). Es la unidad del teórico y del primer conteo, o sea en la que el
     * modelo compara. `@Optional`: sin él la tarea dice `unidad: null` y la pantalla lo declara, nunca la inventa.
     */
    // ⛔ `@Inject` explícito (#414): el token no depende de `design:paramtypes`, que vitest no emite y nadie vería fallar.
    @Optional() @Inject(InventoryCountService) private readonly conteo?: InventoryCountService,
  ) {}

  private userId(): string {
    const uid = this.tenantCtx.get()?.userId;
    if (!uid) throw new ForbiddenException('Sesión sin usuario; un recuento sin quién no vale.');
    return uid;
  }

  /** El folio, si es 13+13 (y, si se pide, si todavía se cuenta). */
  private async folio13(trx: Knex.Transaction, countId: string, contable: boolean): Promise<{ id: string; folio: string; tenant_id: string; status: string; warehouse_id: string | null; paused_until: Date | null; paused_reason: string | null }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const f = await trx('commercial.inventory_counts').where({ id: countId }).first('id', 'folio', 'tenant_id', 'status', 'method', 'warehouse_id', 'paused_until', 'paused_reason');
    if (!f) throw new NotFoundException('Folio no encontrado');
    if (f.method !== METODO_13_13) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: NO_ES_13_13, message: `El folio ${f.folio} no es un inventario 13+13.` });
    if (contable && !CONTABLES.includes(f.status))
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: FOLIO_NO_SE_CUENTA, message: `El folio ${f.folio} ya no se está contando (${f.status}).` });
    return f;
  }

  /**
   * `[ICR.13+13.O6.C3]` La unidad NATIVA de un producto del folio: la del teórico y del primer conteo, o sea en la
   * que el modelo compara. Sale del mismo resolvedor que el conteo (`unidadesDeConteo`: la ficha de Kepler de la
   * sucursal primero). ⛔ `unit_label` del renglón no sirve: en un folio total se guarda NULL.
   * En su punto de guardado: si la lectura falla, la transacción de quien llama sigue viva y la unidad sale null
   * (la pantalla lo declara; nunca la inventa).
   */
  private async unidadNativa(trx: Knex.Transaction, productId: string | null, sku: string | null, warehouseId: string | null): Promise<string | null> {
    return (await this.unidadesDeLaTarea(trx, productId, sku, warehouseId, false)).nativa;
  }

  /**
   * ⭐ `[ICR.R2a]` La nativa y las unidades en que se puede recontar, con el MISMO factor que `hacer` va a aplicar
   * (`factorVerificadoSiHayEscalera`, la pieza de R1d): lo que la pantalla dice «= 48 piezas» es lo que se guarda.
   * Una unidad sin factor verificado no se ofrece. En su punto de guardado: si la lectura falla, la nativa sale null y
   * la lista vacía (la pantalla lo declara; nunca inventa una unidad).
   */
  private async unidadesDeLaTarea(
    trx: Knex.Transaction,
    productId: string | null,
    sku: string | null,
    warehouseId: string | null,
    conOtras = true,
    /** `[ICR.RD13]` También las que no tienen equivalencia (con `factor: null`): el reconteo de diferencias. */
    todas = false,
  ): Promise<{ nativa: string | null; unidades: UnidadDeRecuento[]; otras: UnidadDeRecuento[] }> {
    if (!this.conteo) return { nativa: null, unidades: [], otras: [] };
    return trx
      .transaction(async (sp) => {
        const u = await this.conteo!.unidadesDeConteo(sp as never, productId, sku, warehouseId);
        const nativa = u?.nativa?.unit ?? null;
        if (!nativa) return { nativa: null, unidades: [], otras: [] };
        const unidades: UnidadDeRecuento[] = [{ unidad: nativa, factor: 1 }];
        if (!conOtras || !productId) return { nativa, unidades, otras: [] };
        for (const o of u.opciones) {
          if (!o.unit || o.es_nativa || unidades.some((x) => x.unidad === o.unit)) continue;
          const r = await factorVerificadoSiHayEscalera(sp, productId, o.unit);
          if (r?.verificado && r.factor > 0 && r.factor !== 1) unidades.push({ unidad: o.unit, factor: r.factor });
        }
        if (todas) {
          // `[ICR.RD13]` Las demás de la ficha y las de siempre, sin equivalencia: se ofrecen, no se convierten.
          for (const o of u.opciones) if (o.unit && !unidades.some((x) => x.unidad === o.unit)) unidades.push({ unidad: o.unit, factor: null });
          for (const s of UNIDADES_DE_SIEMPRE) if (!unidades.some((x) => x.unidad === s)) unidades.push({ unidad: s, factor: null });
        }
        const otras: UnidadDeRecuento[] = [];
        if (todas) {
          // `[ICR.UM.2]` El resto de la tabla, con su factor si está verificado (lo que `hacer` va a aplicar) o sin él.
          for (const s of UNIDADES_QUE_SE_OFRECEN) {
            if (unidades.some((x) => rotuloDeKepler(x.unidad) === s)) continue;
            const r = await factorVerificadoSiHayEscalera(sp, productId, s);
            otras.push({ unidad: s, factor: r?.verificado && r.factor > 0 && r.factor !== 1 ? r.factor : null });
          }
        }
        return { nativa, unidades, otras };
      })
      .catch(() => ({ nativa: null, unidades: [], otras: [] }));
  }

  // ── Recontador y supervisor ───────────────────────────────────────────────────────────────────────────────

  /**
   * `[ICR.13+13.O6.C3]` Los folios 13+13 que todavía se cuentan y en los que la persona recuenta: recontador de fuera o
   * supervisor del folio (tercer conteo). Sin cantidades. Lo pide la pantalla «Recontar» para saber a qué folio entrar.
   *
   * ⭐ `[ICR.13+13.E9]` Y el contador del folio, en cuanto puede recontar (`CONTADOR_PUEDE_RECONTAR`): antes no. Mientras
   * cuenta, «Mi trabajo» lo manda a contar, no a «Recontar»; al terminar, ésta es su puerta.
   */
  async misFolios(): Promise<FolioDondeRecuento[]> {
    const uid = this.userId();
    return this.tk.run(async (trx: Knex.Transaction) => {
      const regla = await reglaDelContador(trx);
      const filas = (
        await trx.raw(
          `SELECT c.id, c.folio, c.status, w.name AS sucursal,
                  COALESCE((to_jsonb(c)->>'es_prueba')::boolean, false) AS es_prueba,
                  array_agg(DISTINCT a.assignment_role ORDER BY a.assignment_role) AS papeles,
                  (SELECT count(*)::int FROM commercial.inventory_count_rack_state s
                    WHERE s.count_id = c.id AND s.pass = 1 AND s.status <> 'done') AS racks_open,
                  (SELECT count(*)::int FROM commercial.inventory_count_recounts r
                    WHERE r.count_id = c.id AND r.list = ANY(?::text[])
                      AND ((r.status = 'tomada' AND r.taken_by = ?::uuid)
                           OR (r.status = 'pendiente' AND NOT (?::uuid = ANY(COALESCE(r.excluded_user_ids, '{}'::uuid[])))
                               AND CASE WHEN r.list = 'tercer_conteo' THEN 'supervisor' = ANY(array_agg(a.assignment_role::text))
                                        ELSE array_agg(a.assignment_role::text) && ARRAY['counter', 'recounter']::text[] END))) AS recounts_ready
             FROM commercial.inventory_count_assignments a
             JOIN commercial.inventory_counts c ON c.id = a.count_id
             LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id
            WHERE a.user_id = ?
              AND (a.assignment_role IN ('recounter', 'supervisor') OR ${regla})
              AND c.status IN ('counting', 'review')
              AND to_jsonb(c)->>'method' = ?
            GROUP BY c.id, c.folio, c.status, w.name, c.created_at
            ORDER BY c.created_at DESC`,
          [TOMABLES, uid, uid, uid, METODO_13_13],
        )
      ).rows as { id: string; folio: string; status: string; sucursal: string | null; es_prueba: boolean; papeles: string[]; racks_open: number; recounts_ready: number }[];
      return filas.map((f) => {
        const papeles = (f.papeles ?? []) as FolioDondeRecuento['papeles'];
        return {
          id: f.id,
          folio: f.folio,
          status: f.status,
          sucursal: f.sucursal,
          es_prueba: f.es_prueba === true,
          papeles,
          recuenta_como_contador: papeles.includes('counter') && !papeles.includes('recounter'),
          recounts_ready: Number(f.recounts_ready ?? 0),
          racks_open: Number(f.racks_open ?? 0),
        };
      });
    });
  }

  /** Dame la siguiente tarea de recuento que puedo hacer (la tomo). Si ya traigo una, me devuelve ésa. */
  async siguiente(countId: string): Promise<Siguiente13> {
    const uid = this.userId();
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      return this.siguienteEn(trx, countId, uid);
    });
  }

  private async siguienteEn(trx: Knex.Transaction, countId: string, uid: string): Promise<Siguiente13> {
    const mia = await trx('commercial.inventory_count_recounts')
      .where({ count_id: countId, status: 'tomada', taken_by: uid })
      .whereIn('list', TOMABLES)
      .orderBy([{ column: 'taken_at' }, { column: 'id' }])
      .first('id');
    if (mia) return { estado: 'ya_era_tuya', tarea: await this.describir(trx, countId, mia.id), motivo: null, rechazos: {} };

    // `[ICR.13+13.E9]` El contador que todavía cuenta no recibe recuentos (el tercer conteo, si además es supervisor, sí).
    const sigueContando = (await this.comoContador(trx, countId, uid)) === 'sigue_contando';
    const { l, a, r } = await reconstruir13(trx, countId);
    // ⭐ `[ICR.RP.1]` Nunca dos en un nivel ni tres en un anaquel: primero mi pasillo, luego el que tenga menos gente y, al
    // final, la más vieja en el orden que da la base (`orden`: con microsegundos; en JS empataban las de una misma
    // tanda y decidía el id). El modelo decide si ESTA persona puede tomarla.
    const lugarDe = (f: FilaDeTarea): LugarDeTarea => ({ anaquel: f.aisle_id ?? (f.bin_id ? a.anaquelDeNivel.get(f.bin_id) ?? null : null), nivel: f.bin_id });
    const piso: Piso = {
      recontando: l.tareas.filter((f) => f.status === 'tomada' && f.taken_by && TOMABLES.includes(f.list)).map((f) => ({ persona: f.taken_by!, ...lugarDe(f) })),
      contandose: new Set((l.racks ?? []).filter((x) => x.status === 'taken' && x.aisle_id).map((x) => x.aisle_id!)),
    };
    const soloEstas = SOLO_LO_QUE_MUEVE_EL_NUMERO[countId] ?? null;
    const sinTomar = l.tareas.filter((f) => f.status === 'pendiente' && TOMABLES.includes(f.list) && (!soloEstas || soloEstas.includes(f.list)));
    const pendientes = enOrdenDeReparto(sinTomar, lugarDe, {
      persona: uid,
      piso,
      pasilloDe: await pasillosDeAnaqueles(trx, [...new Set([...[...sinTomar.map(lugarDe), ...piso.recontando].flatMap((x) => (x.anaquel ? [x.anaquel] : [])), ...piso.contandose])]),
      equipos: await leerEquipos(trx, countId, uid),
      ultimo: ultimoLugar(l.tareas, uid, lugarDe),
      loMasCaro: await this.loMasCaro(trx, countId, l.items, r.folio, sinTomar),
    });
    const rechazos: Record<string, number> = {};
    const contar = (c: string) => (rechazos[c] = (rechazos[c] ?? 0) + 1);
    for (const f of pendientes) {
      if (sigueContando && f.list !== 'tercer_conteo') {
        contar('CONTADOR_SIGUE_CONTANDO');
        continue;
      }
      // ⛔ `[ICR.13+13.E9]` Segundo testigo de la regla 5: la fila de la base dice a quién excluye y se respeta ANTES de
      // preguntarle al modelo. Sólo puede negar, nunca dar: si el modelo y la base discrepan, gana la más estricta.
      // Con la misma gente contando y recontando (decisión del PM, 2026-12-08), dar a alguien lo suyo dejaría un
      // recuento de un solo testigo.
      if (excluidosDeLaFila(f.excluded_user_ids).includes(uid.toLowerCase())) {
        contar('RECONTADOR_YA_LO_CONTO');
        continue;
      }
      const k = llaveDeFila(f, a.anaquelDeNivel);
      const t = k ? r.folio.tareaVivaPorLlave(k) : null;
      if (!t || t.estado !== 'pendiente') {
        contar('EL_MODELO_NO_LA_PIDE');
        continue;
      }
      // `[ICR.RP.1]` Se cuenta como ocupada sólo la que esta persona SÍ podría hacer; si no puede, el modelo dice por qué.
      if (estaOcupado(lugarDe(f), uid, piso) && (r.folio.quienesPuedenTomar(t.id).includes(uid) || t.autorizados?.includes(uid))) {
        contar('ANAQUEL_OCUPADO');
        continue;
      }
      try {
        r.folio.tomar(uid, t.id);
      } catch (e) {
        if (e instanceof Rechazo) {
          contar(e.codigo);
          continue;
        }
        throw e;
      }
      const n = await trx('commercial.inventory_count_recounts')
        .where({ id: f.id, count_id: countId, status: 'pendiente' })
        .update({ status: 'tomada', taken_by: uid, taken_at: trx.raw('clock_timestamp()'), updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      // Bajo el candado nadie más la toma: si no se actualizó, la base y la lectura de hace un instante no cuadran.
      if (n !== 1) throw new Error(`[ICR.13+13] la tarea ${f.id} dejó de estar pendiente bajo el candado del folio`);
      return { estado: 'asignada', tarea: await this.describir(trx, countId, f.id), motivo: null, rechazos };
    }
    const esSupervisor = l.roles.some((x) => x.rol === 'supervisor' && x.user_id === uid);
    return { estado: 'sin_tareas', tarea: null, motivo: motivoSinTareas(pendientes.length, rechazos, esSupervisor), rechazos, racks_open: l.racks?.some((x) => x.pass === 1 && x.status !== 'done') ?? false };
  }

  /**
   * ⭐ `[ICR.8E.20]` De lo que falta recontar, los productos que juntan la mayor parte del dinero en diferencia: el mismo
   * corte que al cerrar manda lo sin confirmar a Prevención (`elegirParaPrevencion`), para que le llegue lo menos posible.
   * Se vuelve a calcular con lo que queda, así que el orden baja solo. ⛔ El dinero nunca viaja al teléfono. Si el costo no
   * se puede leer, el reparto sigue con el orden de siempre: nadie se queda sin tarea por esto.
   */
  private async loMasCaro(
    trx: Knex.Transaction,
    countId: string,
    items: readonly { item_id: string; product_id: string | null; expected_qty: number | null }[],
    modelo: Folio1313,
    tareas: readonly { item_id: string | null }[],
  ): Promise<ReadonlySet<string>> {
    const conTarea = new Set(tareas.flatMap((t) => (t.item_id ? [t.item_id] : [])));
    if (conTarea.size < 2) return new Set();
    try {
      return await trx.transaction(async (sp) => {
        const f = (await sp('commercial.inventory_counts').where({ id: countId }).first('warehouse_id')) as { warehouse_id: string | null } | undefined;
        if (!f?.warehouse_id) return new Set<string>();
        const filas = items.filter((i) => conTarea.has(i.item_id) && i.product_id);
        const costos = await this.costosDeReparto(sp, f.warehouse_id, filas.map((i) => i.product_id as string));
        const candidatos: CandidatoAPrevencion[] = filas.map((i) => {
          const costo = costos.get(i.product_id as string) ?? null;
          return { item_id: i.item_id, valor: costo === null ? null : Math.abs(modelo.contado(i.item_id) - Number(i.expected_qty ?? 0)) * costo };
        });
        return elegirParaPrevencion(candidatos, (await leerParteAPrevencion(sp)).parte);
      });
    } catch (e) {
      this.logger.warn(`[ICR.8E.20] folio ${countId}: no se pudo ordenar el recuento por dinero (${(e as Error).message}); sigue el orden de siempre.`);
      return new Set();
    }
  }

  /** El costo confiable no cambia en una noche: se lee una vez por producto cada 15 minutos, no en cada recuento. */
  private readonly costoLeido = new Map<string, { hasta: number; costos: Map<string, number | null> }>();
  private async costosDeReparto(trx: Knex.Transaction, almacen: string, productos: readonly string[]): Promise<ReadonlyMap<string, number | null>> {
    const ahora = Date.now();
    let c = this.costoLeido.get(almacen);
    if (!c || c.hasta < ahora) this.costoLeido.set(almacen, (c = { hasta: ahora + 15 * 60_000, costos: new Map() }));
    const faltan = productos.filter((p) => !c.costos.has(p));
    if (faltan.length) for (const [p, x] of await costosDelInventario(trx, almacen, faltan)) c.costos.set(p, x.usable ? x.costo : null);
    return c.costos;
  }

  /**
   * `[ICR.13+13.E9]` Qué es la persona en este folio, para la cola de recuentos: `no_cuenta` (recontador de fuera o
   * supervisor: la cola de siempre), `puede` (contador que ya terminó y no trae nada tomado) o `sigue_contando`.
   * ⛔ Quien es contador Y recontador también pasa por aquí: primero termina su anaquel. La definición es
   * `CONTADOR_PUEDE_RECONTAR` (`reglaDelContador`), la misma que usa «mis folios».
   */
  private async comoContador(trx: Knex.Transaction, countId: string, uid: string): Promise<'no_cuenta' | 'puede' | 'sigue_contando'> {
    const regla = await reglaDelContador(trx);
    const filas = (
      await trx.raw(
        `SELECT a.assignment_role AS rol, ${regla} AS puede
           FROM commercial.inventory_count_assignments a
          WHERE a.count_id = ? AND a.user_id = ? AND a.assignment_role = 'counter'`,
        [countId, uid],
      )
    ).rows as { rol: string; puede: boolean }[];
    if (!filas.length) return 'no_cuenta';
    return filas.some((x) => x.puede === true) ? 'puede' : 'sigue_contando';
  }

  /** Hice el recuento de la tarea que tengo tomada. El modelo lo acepta o lo rechaza ANTES de escribir. */
  async hacer(countId: string, tareaId: string, dto: HacerRecuento13Dto): Promise<Hecho13> {
    const uid = this.userId();
    if (!UUID.test(tareaId)) throw new BadRequestException('tarea_id inválido');
    const otro = formaDeOtroProducto(dto);
    return this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, true);
      // `[ICR.8E.19]` El producto correcto entra como captura, que toma la fila del folio: se toma aquí primero, en el mismo
      // orden que cerrar un anaquel (la fila y después el candado), para que las dos no se esperen una a la otra.
      if (otro) await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first('id');
      await candado13(trx, countId);
      const fila = await trx('commercial.inventory_count_recounts').where({ id: tareaId, count_id: countId }).first('id', 'list', 'status', 'taken_by', 'aisle_id', 'bin_id', 'item_id', 'product_id', 'recounted_by', 'quantity', 'qty_unit', 'qty_factor_source', 'note');
      if (!fila || !TOMABLES.includes(fila.list)) throw new NotFoundException('Esa tarea no existe en este folio.');
      // `[ICR.13+13.O4]` El motor puede cancelar una tarea que alguien trae tomada (el 2.º error de una muestra cancela
      // lo que faltaba de ella). Se dice con su código: la pantalla la retira y pide la siguiente. Antes contestaba
      // «no está tomada por ti» y la persona no podía ni hacerla ni soltarla. Lo encontró el simulador de piso.
      if (fila.status === 'cancelada') throw rechazoHttp('TAREA_CANCELADA');
      // ⭐ `[ICR.R4a]` (ley 6) Repetirla no duplica ni falla: si la red se cayó DESPUÉS de guardar, el teléfono reenvía lo
      // mismo y antes recibía «no está tomada por ti», sin la siguiente tarea. Con el mismo número es un «ya quedó»;
      // con otro, se rechaza: lo asentado no se cambia (ley 3). La misma regla que el Seguimiento.
      if (fila.status === 'hecha' && fila.recounted_by === uid) {
        await this.mismoRecuento(trx, countId, fila, dto);
        return this.cerrarHecho(trx, countId, tareaId, fila.list as TipoTarea, uid, true);
      }
      if (fila.status !== 'tomada' || fila.taken_by !== uid) throw rechazoHttp('TAREA_NO_ES_TUYA');

      // ⭐ `[ICR.13+13.BARRIDO]` ANTES de reconstruir: lo que el barrido vio y el folio no tiene, se da de alta.
      if (fila.list === 'barrido') await this.altaDeLoQueVioElBarrido(trx, countId, folio.warehouse_id, dto.vistos);

      const { l, a, r } = await reconstruir13(trx, countId);
      const idModelo = r.tareaDe.get(tareaId);
      if (!idModelo)
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'TAREA_SIN_TOMAR', message: 'El motor no reconoce que tomaste esa tarea. Avisa a tu supervisor (lo ve en el estado del folio).' });

      const ahora: Date = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t;
      const hecha = { status: 'hecha', recounted_by: uid, recounted_at: ahora, updated_at: ahora, updated_by: uid };
      const tipo = fila.list as TipoTarea;
      // ⭐ `[ICR.R2d]` «No hay»: la forma se valida antes de tocar el modelo; el número es 0 y la unidad no importa.
      const noHay = formaDeNoHayEnRecuento(dto, tipo);
      const marca = noHay ? { none_found: true } : {};
      if (otro && (tipo !== 'diferencia' || !fila.bin_id)) throw rechazoHttp('TAREA_DE_OTRO_TIPO');
      // ⭐ `[ICR.UM.1]` 12.5 kilos sí, 2.5 cajas no: lo dice la tabla, sobre lo TECLEADO (lo convertido puede traer fracción).
      if (!noHay && !otro && tipo !== 'barrido')
        await this.exigirDecimalesDeLaUnidad(trx, fila.item_id, fila.product_id, folio.warehouse_id, tipo === 'busqueda' ? dto.encontrado : dto.cantidad, dto.unidad);
      // ⭐ `[ICR.RD13]` Un reconteo de diferencias en una unidad sin equivalencia: se sabe antes de tocar el modelo.
      const sinEq = tipo === 'diferencia' && !noHay && !otro ? await this.sinEquivalencia(trx, fila.product_id, numero(dto.cantidad, 'cantidad'), dto.unidad) : null;
      try {
        if (otro) {
          await this.corregirProducto(trx, { countId, almacen: folio.warehouse_id, uid, fila, otro, idModelo, ahora, hecha, l, a, r });
        } else if (tipo === 'busqueda') {
          const { n, sello } = noHay
            ? await this.recontadoEnLaUnidadDelProducto(trx, fila.product_id, 0, undefined)
            : await this.recontadoEnLaUnidadDelProducto(trx, fila.product_id, numero(dto.encontrado, 'encontrado'), dto.unidad);
          r.folio.buscar(uid, idModelo, n);
          await trx('commercial.inventory_count_recounts').where({ id: tareaId }).update({ ...hecha, quantity: n, ...sello, ...marca });
        } else if (tipo === 'barrido') {
          const vistos = this.vistosDelBarrido(dto.vistos, fila.aisle_id, a.anaquelDeNivel, l.items);
          r.folio.barrer(uid, idModelo, vistos.map((v) => ({ nivel: v.bin_id, sku: v.item_id, cantidad: v.cantidad })));
          await trx('commercial.inventory_count_recounts').where({ id: tareaId }).update(hecha);
          if (vistos.length)
            await trx('commercial.inventory_count_recounts').insert(
              vistos.map((v) => ({
                tenant_id: folio.tenant_id,
                count_id: countId,
                list: 'barrido_hallazgo',
                parent_id: tareaId,
                item_id: v.item_id,
                product_id: v.product_id,
                bin_id: v.bin_id,
                aisle_id: fila.aisle_id,
                quantity: v.cantidad,
                ...hecha,
                created_by: uid,
                created_at: ahora,
              })),
            );
        } else if (sinEq) {
          // ⭐ `[ICR.RD13]` (Edgar, 2026-12-21) Recontado en una unidad sin equivalencia: no se convierte ni se inventa un
          // factor. Lo tecleado queda en la nota, la cantidad en la unidad del producto queda vacía y el producto pasa a
          // Prevención con lo de Kepler.
          const se = sinEq;
          r.folio.recontarSinEquivalencia(uid, idModelo, se.unidad, a.minuto(ahora));
          await trx('commercial.inventory_count_recounts')
            .where({ id: tareaId })
            .update({ ...hecha, quantity: null, qty_unit: se.unidad, qty_factor: null, qty_factor_source: ORIGEN_SIN_EQUIVALENCIA, note: notaConSinEquivalencia(fila.note, se) });
        } else {
          const convertida = noHay
            ? await this.recontadoEnLaUnidadDelProducto(trx, fila.product_id, 0, undefined)
            : await this.recontadoEnLaUnidadDelProducto(trx, fila.product_id, numero(dto.cantidad, 'cantidad'), dto.unidad);
          const sello = convertida.sello;
          let n = convertida.n;
          // `[ICR.13+13.TIENDA]` Lo que se anotó es la tienda; la bodega (precaptura) se suma aquí.
          if (tipo === 'tercer_conteo' && TERCERO_SOLO_TIENDA.has(countId)) {
            const tienda = n;
            const bodega = await this.bodegaDelRenglon(trx, countId, tareaId);
            n = redondearCantidad(tienda + bodega);
            this.logger.log(`[ICR.13+13.TIENDA] folio ${countId}: tercer conteo ${tareaId} = tienda ${tienda} + bodega ${bodega} = ${n}.`);
          }
          r.folio.recontar(uid, idModelo, n, a.minuto(ahora));
          // `[ICR.R2d]` En «tercero sólo tienda», «no hay» es de la tienda: la cantidad guardada lleva la bodega, y la marca
          // dice lo que la persona vio.
          await trx('commercial.inventory_count_recounts').where({ id: tareaId }).update({ ...hecha, quantity: n, ...sello, ...marca });
        }
      } catch (e) {
        if (e instanceof Rechazo) throw rechazoHttp(e.codigo, e.message);
        throw e;
      }

      return this.cerrarHecho(trx, countId, tareaId, tipo, uid, false);
    });
  }

  /**
   * ⭐⭐ `[ICR.8E.19]` «Es otro producto»: el de la tarea queda en cero en ese nivel y el correcto entra ahí, en la misma
   * transacción: o quedan los dos o no queda ninguno. A dónde va el correcto lo decide `destinoDelCorrecto`.
   */
  private async corregirProducto(
    trx: Knex.Transaction,
    p: {
      countId: string;
      almacen: string | null;
      uid: string;
      fila: { id: string; product_id: string | null; bin_id: string | null; aisle_id: string | null; note: string | null };
      otro: OtroProductoDto;
      idModelo: string;
      ahora: Date;
      hecha: Record<string, unknown>;
    } & Awaited<ReturnType<typeof reconstruir13>>,
  ): Promise<void> {
    const { countId, uid, fila, otro, ahora, l, a, r } = p;
    const nivel = fila.bin_id as string;
    const anaquel = a.anaquelDeNivel.get(nivel) ?? fila.aisle_id;
    if (!(await trx('public.products').where({ id: otro.product_id }).first('id'))) throw rechazoHttp('PRODUCTO_DESCONOCIDO');
    // Regla 6, también para el correcto: quien vio lo que dice Kepler de ese producto ya no es ciego para él.
    if (l.vistas.some((v) => v.user_id === uid && (v.product_id === null || v.product_id === otro.product_id))) throw rechazoHttp('RECONTADOR_VIO_EL_TEORICO');
    await this.exigirDecimalesDeLaUnidad(trx, null, otro.product_id, p.almacen, otro.cantidad, otro.unidad);

    const items = new Set(l.items.filter((i) => i.product_id === otro.product_id).map((i) => i.item_id));
    const viva = l.tareas.find((f) => f.list === 'diferencia' && f.bin_id === nivel && !!f.item_id && items.has(f.item_id) && (f.status === 'pendiente' || f.status === 'tomada'));
    const destino = destinoDelCorrecto({
      equivocado: fila.product_id,
      correcto: otro.product_id,
      uid,
      anotaron: capturasVivasConNivel(l.capturas.filter((c) => c.slot === 'count_1' && items.has(c.item_id)))
        .filter((c) => c.bin_id === nivel && Number(c.quantity_native) !== 0)
        .map((c) => c.applied_by),
      recuento: viva ? { id: viva.id, tomado_por: viva.status === 'tomada' ? viva.taken_by : null } : null,
    });
    if ('rechazo' in destino) throw rechazoHttp(destino.rechazo);

    // 1 · El equivocado: aquí no hay de ése.
    r.folio.recontar(uid, p.idModelo, 0, a.minuto(ahora));
    await trx('commercial.inventory_count_recounts')
      .where({ id: fila.id })
      .update({ ...p.hecha, quantity: 0, none_found: true, note: notaConOtroProducto(fila.note, { ...otro, como: destino.como }) });

    // 2 · El correcto, en el mismo nivel.
    if (destino.como === 'recuento') {
      const suya = viva as FilaDeTarea;
      const llave = llaveDeFila(suya, a.anaquelDeNivel);
      const t = llave ? r.folio.tareaVivaPorLlave(llave) : null;
      if (!t || excluidosDeLaFila(suya.excluded_user_ids).includes(uid.toLowerCase())) throw rechazoHttp('RECONTADOR_YA_LO_CONTO');
      r.folio.tomar(uid, t.id);
      // La base no deja pasar de pendiente a hecha: primero se toma, como cualquier recuento.
      await trx('commercial.inventory_count_recounts').where({ id: suya.id }).update({ status: 'tomada', taken_by: uid, taken_at: ahora, updated_at: ahora, updated_by: uid });
      const sinEq = await this.sinEquivalencia(trx, otro.product_id, otro.cantidad, otro.unidad);
      if (sinEq) {
        r.folio.recontarSinEquivalencia(uid, t.id, sinEq.unidad, a.minuto(ahora));
        await trx('commercial.inventory_count_recounts')
          .where({ id: suya.id })
          .update({ ...p.hecha, quantity: null, qty_unit: sinEq.unidad, qty_factor: null, qty_factor_source: ORIGEN_SIN_EQUIVALENCIA, note: notaConSinEquivalencia(suya.note, sinEq) });
      } else {
        const { n, sello } = await this.recontadoEnLaUnidadDelProducto(trx, otro.product_id, otro.cantidad, otro.unidad);
        r.folio.recontar(uid, t.id, n, a.minuto(ahora));
        await trx('commercial.inventory_count_recounts').where({ id: suya.id }).update({ ...p.hecha, quantity: n, ...sello });
      }
      return;
    }
    if (!this.conteo) throw new Error('[ICR.8E.19] falta el servicio del conteo: el producto correcto no se puede anotar');
    // El anaquel ya se cerró y quien corrige puede no ser contador del folio: entra igual, con las demás reglas del conteo.
    // La captura se identifica con la tarea: repetirla no la duplica.
    await this.conteo
      .enLaTransaccion(trx)
      .submitCount(
        countId,
        { product_id: otro.product_id, quantity: otro.cantidad, ...(otro.unidad ? { unit: otro.unidad } : {}), scan_uuid: fila.id, capture_pass: 1, capture_kind: 'add', bin_id: nivel, ...(anaquel ? { aisle_id: anaquel } : {}) },
        { porSupervisor: true },
      );
  }

  /**
   * Después de un recuento (o de su reenvío): el motor y la siguiente tarea.
   * El motor: lo que este recuento decidió (un tercer conteo, un escalamiento, un barrido) entra a la base ya.
   * En su propio punto de guardado: si falla, el recuento queda y se dice NO_MEDIDO; la siguiente acción lo reintenta
   * (por eso el reenvío también lo corre: si la primera vez quedó NO_MEDIDO, ésta es la siguiente acción).
   */
  private async cerrarHecho(trx: Knex.Transaction, countId: string, tareaId: string, tipo: TipoTarea, uid: string, repetido: boolean): Promise<Hecho13> {
    let motor: Hecho13['motor'] = 'al_dia';
    try {
      await trx.transaction((sp) => reconciliar13(sp, countId, uid));
    } catch (e) {
      motor = 'NO_MEDIDO';
      this.logger.error(`[ICR.13+13] NO MEDIDO: el motor falló después del recuento ${tareaId} del folio ${countId}: ${(e as Error).message}. El recuento quedó; la siguiente acción lo reintenta.`);
    }
    // ⭐ Mínimos clics: en la misma respuesta, la siguiente tarea (ya tomada a su nombre).
    const siguiente = await this.siguienteEn(trx, countId, uid);
    return { hecho: { tarea_id: tareaId, tipo, ...(repetido ? { repeated: true } : {}) }, motor, siguiente };
  }

  /**
   * ⭐ `[ICR.R4a]` ¿El reenvío trae el MISMO número que quedó asentado? Se convierte igual que la primera vez (la unidad,
   * «no hay» y, en «tercero sólo tienda», la bodega). Si no es el mismo: `TAREA_YA_HECHA`. El barrido no se compara
   * (lo visto ya entró como hallazgos): su reenvío es el del teléfono, que manda lo mismo que guardó.
   */
  private async mismoRecuento(
    trx: Knex.Transaction,
    countId: string,
    fila: { id: string; list: string; product_id: string | null; quantity: unknown; qty_factor_source?: string | null; note?: string | null },
    dto: HacerRecuento13Dto,
  ): Promise<void> {
    const tipo = fila.list as TipoTarea;
    if (tipo === 'barrido') return;
    // `[ICR.8E.19]` Una corrección sólo es la misma si trae el mismo producto, el mismo número y la misma unidad.
    const corregido = otroProductoDeLaNota(fila.note);
    const otro = formaDeOtroProducto(dto);
    if (corregido || otro) {
      if (!mismaCorreccion(corregido, otro)) throw rechazoHttp('TAREA_YA_HECHA');
      return;
    }
    const noHay = formaDeNoHayEnRecuento(dto, tipo);
    // `[ICR.RD13]` Un reenvío de un reconteo sin equivalencia es el mismo si trae el mismo número en la misma unidad.
    if (fila.qty_factor_source === ORIGEN_SIN_EQUIVALENCIA) {
      const antes = sinEquivalenciaDeLaNota(fila.note);
      const ahora = noHay ? null : await this.sinEquivalencia(trx, fila.product_id, numero(dto.cantidad, 'cantidad'), dto.unidad);
      if (!antes || !ahora || antes.cantidad !== ahora.cantidad || antes.unidad !== ahora.unidad) throw rechazoHttp('TAREA_YA_HECHA');
      return;
    }
    const campo = tipo === 'busqueda' ? 'encontrado' : 'cantidad';
    let n = noHay
      ? 0
      : (await this.recontadoEnLaUnidadDelProducto(trx, fila.product_id, numero(dto[campo], campo), dto.unidad)).n;
    if (tipo === 'tercer_conteo' && TERCERO_SOLO_TIENDA.has(countId)) n = redondearCantidad(n + (await this.bodegaDelRenglon(trx, countId, fila.id)));
    if (Number(fila.quantity) !== n) throw rechazoHttp('TAREA_YA_HECHA');
  }

  /**
   * ⭐ `[ICR.UM.1]` Una fracción sólo entra en una unidad que se mide (la tabla del contrato: hoy, el kilo). Se mira la unidad
   * en que se tecleó; sin unidad declarada, la del producto. Si no se puede leer, no se adivina que se pese: se rechaza.
   * Un entero no consulta nada.
   */
  private async exigirDecimalesDeLaUnidad(
    trx: Knex.Transaction,
    itemId: string | null,
    productId: string | null,
    warehouseId: string | null,
    tecleado: unknown,
    unidad: unknown,
  ): Promise<void> {
    if (typeof tecleado !== 'number' || !Number.isFinite(tecleado) || Number.isInteger(tecleado)) return;
    let u = rotuloDeKepler(unidad);
    if (!u && productId) {
      const item = itemId ? await trx('commercial.inventory_count_items').where({ id: itemId }).first('product_sku') : null;
      u = await this.unidadNativa(trx, productId, item?.product_sku ?? null, warehouseId);
    }
    if (cantidadInvalida(u, tecleado)) throw rechazoHttp('CANTIDAD_INVALIDA');
  }

  /**
   * ⭐ `[ICR.RD13]` Si lo tecleado viene en una unidad cuya equivalencia no se conoce, la unidad (en el rótulo de Kepler) y
   * el número tal cual; `null` si se puede convertir (o si no se declaró unidad: entonces es la del producto). La misma
   * pieza del factor verificado que convierte (`enLaUnidadDelProducto`): lo que una dice convertible, la otra lo convierte.
   */
  private async sinEquivalencia(
    trx: Knex.Transaction,
    productId: string | null | undefined,
    tecleado: number,
    unidad: unknown,
  ): Promise<{ cantidad: number; unidad: string } | null> {
    const r = await enLaUnidadDelProducto(trx, productId, tecleado, unidad);
    if (r.ok) return null;
    if (tecleado > TOPE_CANTIDAD_CONTADA) throw rechazoHttp('CANTIDAD_SOBRE_EL_TOPE', `${tecleado} pasa del tope de ${TOPE_CANTIDAD_CONTADA.toLocaleString('es-MX')}. Revisa el número.`);
    if (r.unidad.length > 12) throw rechazoHttp('UNIDAD_SIN_EQUIVALENCIA', 'Esa unidad no se reconoce. Elige pieza, paquete o caja.');
    return { cantidad: tecleado, unidad: r.unidad };
  }

  /**
   * ⭐ `[ICR.R1.1b]` Lo tecleado en un recuento, en la unidad del producto (`enLaUnidadDelProducto`, la misma pieza
   * del factor verificado que `submitCount`). Sin factor verificado se rechaza y se dice cuál unidad: un recuento
   * alimenta al motor y no puede quedar en una unidad que nadie sabe leer.
   */
  private async recontadoEnLaUnidadDelProducto(
    trx: Knex.Transaction,
    productId: string | null | undefined,
    tecleado: number,
    unidad: unknown,
  ): Promise<{ n: number; sello: SelloDeUnidad | Record<string, never> }> {
    const r = await enLaUnidadDelProducto(trx, productId, tecleado, unidad);
    if (!r.ok)
      throw rechazoHttp('UNIDAD_SIN_EQUIVALENCIA', `No se sabe cuántas piezas trae ${r.unidad} de este producto. Recuéntalo en la unidad del producto.`);
    // ⛔ `[ICR.R2a]` El tope mira lo CONVERTIDO, como en el conteo (`[ICR.M47]`): 1,000,000 cajas × 18 pasaba el tope
    // de lo tecleado y entraba 18 millones. Con unidades en el recuento, el mismo agujero se abría aquí.
    if (r.n > TOPE_CANTIDAD_CONTADA) {
      const cuenta = r.sello ? `${tecleado} ${r.sello.qty_unit} × ${r.sello.qty_factor} = ${r.n}` : String(r.n);
      throw rechazoHttp('CANTIDAD_SOBRE_EL_TOPE', `${cuenta}: pasa del tope de ${TOPE_CANTIDAD_CONTADA.toLocaleString('es-MX')}. Revisa el número.`);
    }
    return { n: r.n, sello: r.sello ?? {} };
  }

  /**
   * `[ICR.13+13.RC]` El supervisor del folio ordena recontar TODO lo de un contador que contó poco (Edgar, 2026-12-07:
   * «es decisión del supervisor»). Como cada acción: el modelo decide primero; sólo si acepta se escribe la orden
   * (quién y cuándo, en la asignación de ese contador), y el motor corre en su propio punto de guardado.
   */
  async ordenarRecuentoCompleto(countId: string, personaId: string): Promise<{ ordenado: true; user_id: string; motor: Hecho13['motor'] }> {
    const uid = this.userId();
    if (!UUID.test(personaId ?? '')) throw new BadRequestException('user_id inválido');
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      const sup = await trx('commercial.inventory_count_assignments').where({ count_id: countId, user_id: uid, assignment_role: 'supervisor' }).first('user_id');
      if (!sup) throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'NO_ES_SUPERVISOR_DEL_FOLIO', message: MENSAJES['NO_ES_SUPERVISOR_DEL_FOLIO'] });
      const { a, r } = await reconstruir13(trx, countId);
      const ahora: Date = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t;
      try {
        r.folio.ordenarRecuentoCompleto(personaId, uid, a.minuto(ahora));
      } catch (e) {
        if (e instanceof Rechazo) throw rechazoHttp(e.codigo, e.message);
        throw e;
      }
      const n = await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, user_id: personaId, assignment_role: 'counter' })
        .whereNull('full_recount_ordered_at')
        .update({ full_recount_ordered_by: uid, full_recount_ordered_at: ahora });
      if (!n) throw rechazoHttp('SIN_ASIGNACION_DE_CONTADOR');
      let motor: Hecho13['motor'] = 'al_dia';
      try {
        await trx.transaction((sp) => reconciliar13(sp, countId, uid));
      } catch (e) {
        motor = 'NO_MEDIDO';
        this.logger.error(`[ICR.13+13] NO MEDIDO: el motor falló después de ordenar el recuento completo de ${personaId} en el folio ${countId}: ${(e as Error).message}. La orden quedó; la siguiente acción lo reintenta.`);
      }
      return { ordenado: true, user_id: personaId, motor };
    });
  }

  /**
   * `[ICR.RD2]` La hora de corte del reconteo de diferencias (Edgar, 2026-12-14, D33): el supervisor del folio o el
   * capitán la da con todo contado, una sola vez. Como cada acción, el modelo decide primero (`cortarReconteo`); sólo
   * si acepta se escribe en el folio quién y cuándo, y el motor cancela con su motivo lo que no se alcanzó a recontar:
   * esos productos pasan a Prevención con nombre. ⛔ Nunca es automática.
   */
  async cortarReconteo(countId: string): Promise<{ cortado: true; en: string; motor: Hecho13['motor'] }> {
    const uid = this.userId();
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      const { l, a, r } = await reconstruir13(trx, countId);
      const puede = l.roles.some((x) => x.rol === 'supervisor' && x.user_id === uid) || (!!l.folio.captain_user_id && l.folio.captain_user_id === uid);
      if (!puede) throw rechazoHttp('NO_PUEDE_CORTAR');
      const ahora: Date = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t;
      try {
        r.folio.cortarReconteo(uid, a.minuto(ahora));
      } catch (e) {
        if (e instanceof Rechazo) throw rechazoHttp(e.codigo, e.message);
        throw e;
      }
      const n = await trx('commercial.inventory_counts')
        .where({ id: countId })
        .whereNull('recount_cutoff_at')
        .update({ recount_cutoff_at: ahora, recount_cutoff_by: uid, updated_at: ahora, updated_by: uid });
      // Bajo el candado nadie más corta: si no se escribió, la base y el modelo no cuadran.
      if (n !== 1) throw rechazoHttp('YA_SE_CORTO');
      let motor: Hecho13['motor'] = 'al_dia';
      try {
        await trx.transaction((sp) => reconciliar13(sp, countId, uid));
      } catch (e) {
        motor = 'NO_MEDIDO';
        this.logger.error(`[ICR.RD2] NO MEDIDO: el motor falló después de la hora de corte del folio ${countId}: ${(e as Error).message}. El corte quedó; la siguiente acción lo reintenta.`);
      }
      this.logger.log(`[ICR.RD2] folio ${countId}: hora de corte del reconteo, la dio ${uid}`);
      return { cortado: true, en: new Date(ahora).toISOString(), motor };
    });
  }

  /** Devolver a la fila una tarea tomada (la mía, o la de cualquiera si soy supervisor del folio). */
  async soltar(countId: string, tareaId: string): Promise<{ soltada: true; tarea_id: string }> {
    const uid = this.userId();
    if (!UUID.test(tareaId)) throw new BadRequestException('tarea_id inválido');
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      const fila = await trx('commercial.inventory_count_recounts').where({ id: tareaId, count_id: countId }).first('id', 'list', 'status', 'taken_by');
      if (!fila || !TOMABLES.includes(fila.list)) throw new NotFoundException('Esa tarea no existe en este folio.');
      if (fila.status === 'cancelada') throw rechazoHttp('TAREA_CANCELADA');
      if (fila.status !== 'tomada') throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'TAREA_NO_TOMADA', message: 'Esa tarea no está tomada por nadie.' });
      if (fila.taken_by !== uid) {
        const sup = await trx('commercial.inventory_count_assignments').where({ count_id: countId, user_id: uid, assignment_role: 'supervisor' }).first('user_id');
        if (!sup) throw rechazoHttp('TAREA_NO_ES_TUYA');
      }
      await trx('commercial.inventory_count_recounts')
        .where({ id: tareaId, status: 'tomada' })
        .update({ status: 'pendiente', taken_by: null, taken_at: null, updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      return { soltada: true, tarea_id: tareaId };
    });
  }

  /**
   * ⭐ `[ICR.13+13.E14]` La excepción a la regla 5 (Edgar, 2026-12-08: «si no existe más gente disponible, hacer la
   * excepción» y «yo autorizo la excepción»). El supervisor del folio o el capitán autoriza a UNA persona que contó eso a
   * hacer UNA tarea pendiente que nadie más del equipo puede hacer. Como cada acción, el modelo decide primero
   * (`autorizarExcepcion`); sólo si acepta se escribe: en la nota de la tarea (quién, a quién, cuándo y por qué), y la
   * persona sale de los excluidos de la fila (si no, el CHECK `ck_inv_recounts_13_ciego` le negaría tomarla). La
   * reconstrucción la lee de la nota, así que el modelo, las 8 reglas y el acta la ven. ⛔ Nunca es automática.
   * No corre el motor: la excepción no cambia qué tareas hacen falta, sólo quién puede hacer una.
   */
  async autorizarExcepcion(countId: string, tareaId: string, dto: AutorizarExcepcion13Dto): Promise<Excepcion13> {
    const uid = this.userId();
    if (!UUID.test(tareaId)) throw new BadRequestException('tarea_id inválido');
    const persona = String(dto?.persona ?? '').toLowerCase();
    if (!UUID.test(persona)) throw new BadRequestException('Falta a quién se le autoriza.');
    const motivo = (dto?.motivo ?? MOTIVO_EXCEPCION_13).trim();
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, true);
      await candado13(trx, countId);
      const { l, a, r } = await reconstruir13(trx, countId);
      const puede = l.roles.some((x) => x.rol === 'supervisor' && x.user_id === uid) || (!!l.folio.captain_user_id && l.folio.captain_user_id === uid);
      if (!puede) throw excepcionHttp('NO_PUEDE_AUTORIZAR');
      const fila = l.tareas.find((f) => f.id === tareaId);
      if (!fila || !TOMABLES.includes(fila.list)) throw new NotFoundException('Esa tarea no existe en este folio.');
      if (fila.status !== 'pendiente') throw excepcionHttp('TAREA_NO_PENDIENTE');
      const k = llaveDeFila(fila, a.anaquelDeNivel);
      const t = k ? r.folio.tareaVivaPorLlave(k) : null;
      if (!t || t.estado !== 'pendiente') throw excepcionHttp('EL_MODELO_NO_LA_PIDE');
      const ahora: Date = (await trx.raw('SELECT clock_timestamp() AS t')).rows[0].t;
      try {
        r.folio.autorizarExcepcion(t.id, persona, uid, motivo, a.minuto(ahora));
      } catch (e) {
        if (e instanceof Rechazo) throw excepcionHttp(e.codigo, e.message);
        throw e;
      }
      const en = new Date(ahora).toISOString();
      const n = await trx('commercial.inventory_count_recounts')
        .where({ id: tareaId, count_id: countId, status: 'pendiente' })
        .update({
          note: notaConExcepcion(fila.note ?? null, { persona, por: uid, motivo, en }),
          excluded_user_ids: trx.raw('array_remove(excluded_user_ids, ?::uuid)', [persona]),
          updated_at: ahora,
          updated_by: uid,
        });
      // Bajo el candado nadie más la toma: si no se actualizó, la base y la lectura de hace un instante no cuadran.
      if (n !== 1) throw new Error(`[ICR.13+13] la tarea ${tareaId} dejó de estar pendiente bajo el candado del folio`);
      this.logger.log(`[ICR.13+13.E14] folio ${countId}: excepción a la regla 5 en la tarea ${tareaId} (${fila.list}) para ${persona}, autorizada por ${uid}: ${motivo}`);
      const nombres = new Map(
        ((await trx('identity.users').whereIn('id', [persona, uid]).select('id', 'nombre', 'username')) as { id: string; nombre: string | null; username: string | null }[]).map((u) => [u.id, u.nombre ?? u.username]),
      );
      const [que] = await this.queDe(trx, countId, [tareaId]);
      return { tarea_id: tareaId, tipo: fila.list, que: que?.[1] ?? null, estado: 'pendiente', user_id: persona, nombre: nombres.get(persona) ?? null, por: uid, por_nombre: nombres.get(uid) ?? null, motivo, en };
    });
  }

  /** `[ICR.13+13.E14]` Qué recuenta cada tarea, en palabras (`queDeLaTarea`). */
  private async queDe(trx: Knex.Transaction, countId: string, ids: string[]): Promise<[string, string | null][]> {
    if (!ids.length) return [];
    const filas = (await trx('commercial.inventory_count_recounts as r')
      .leftJoin('commercial.inventory_count_items as i', 'i.id', 'r.item_id')
      .leftJoin('catalog.products as p', 'p.id', 'i.product_id')
      .leftJoin('commercial.warehouse_bins as b', 'b.id', 'r.bin_id')
      .leftJoin('commercial.v_warehouse_racks as ra', 'ra.id', 'r.aisle_id')
      .where('r.count_id', countId)
      .whereIn('r.id', ids)
      .select('r.id', 'p.nombre as producto', trx.raw('COALESCE(p.sku, i.product_sku) AS sku'), 'b.code as nivel', 'ra.code as anaquel')) as { id: string; producto: string | null; sku: string | null; nivel: string | null; anaquel: string | null }[];
    const por = new Map(filas.map((f) => [f.id, queDeLaTarea(f)]));
    return ids.map((id) => [id, por.get(id) ?? null]);
  }

  // ── Supervisor ────────────────────────────────────────────────────────────────────────────────────────────

  /** Cómo va el 13+13: veredictos, tareas, quién trae qué, acta y lo que el motor no pudo reconstruir. Sin cantidades. */
  async estado(countId: string, tieneClaveDeFirma = false, tieneClaveDeCierre = tieneClaveDeFirma): Promise<Estado13> {
    const uid = this.tenantCtx.get()?.userId ?? null;
    return this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, false);
      await candado13(trx, countId, 'compartido');
      const rec = await reconstruir13(trx, countId);
      const { l, r } = rec;
      const d = diagnosticar13(rec);
      // ⭐ `[ICR.13+13.E14]` Lo que nadie puede recontar sin romper la regla 5, y las excepciones ya autorizadas (de la nota).
      const atoradas: { fila: FilaDeTarea; candidatos: string[]; autorizados: string[] }[] = [];
      for (const f of l.tareas.filter((x) => x.status === 'pendiente' && TOMABLES.includes(x.list)).sort((x, y) => x.orden - y.orden)) {
        const k = llaveDeFila(f, rec.a.anaquelDeNivel);
        const t = k ? r.folio.tareaVivaPorLlave(k) : null;
        if (!t || t.estado !== 'pendiente' || r.folio.quienesPuedenTomar(t.id).length) continue;
        atoradas.push({ fila: f, candidatos: r.folio.candidatosDeExcepcion(t.id), autorizados: t.autorizados ?? [] });
      }
      const excepciones = l.tareas.flatMap((f) => (excepcionesDeLaNota(f.note) ?? []).map((x) => ({ fila: f, x })));
      const ids = [
        ...new Set([
          ...l.roles.map((x) => x.user_id),
          ...l.tareas.map((t) => t.taken_by).filter((x): x is string => !!x),
          ...atoradas.flatMap((x) => [...x.candidatos, ...x.autorizados]),
          ...excepciones.flatMap((x) => [x.x.persona, x.x.por]),
        ]),
      ].filter((x) => UUID.test(x));
      const ques = new Map(await this.queDe(trx, countId, [...new Set([...atoradas.map((x) => x.fila.id), ...excepciones.map((x) => x.fila.id)])]));
      const nombres = new Map<string, string | null>(
        ids.length ? ((await trx('identity.users').whereIn('id', ids).select('id', 'nombre', 'username')) as { id: string; nombre: string | null; username: string | null }[]).map((u) => [u.id, u.nombre ?? u.username]) : [],
      );
      const nombre = (id: string) => nombres.get(id) ?? null;

      const porTipo = new Map<string, Estado13['tareas'][number]>();
      for (const t of l.tareas) {
        if (!TOMABLES.includes(t.list)) continue;
        const fila = porTipo.get(t.list) ?? { tipo: t.list, pendiente: 0, tomada: 0, hecha: 0, cancelada: 0 };
        if (t.status === 'pendiente' || t.status === 'tomada' || t.status === 'hecha' || t.status === 'cancelada') fila[t.status]++;
        porTipo.set(t.list, fila);
      }
      // `[EA-C2]` El acta con el anaquel por su código y la persona por su nombre (los ids sólo viven en el modelo).
      const acta = r.folio.acta();
      const idsActa = idsDelActa(acta);
      const nombresDelActa = new Map<string, string | null>(idsActa.filter((id) => nombres.has(id)).map((id) => [id, nombre(id)]));
      const faltan = idsActa.filter((id) => !nombres.has(id));
      if (faltan.length) {
        const racks = (await trx('commercial.v_warehouse_racks').whereIn('id', faltan).select('id', 'code')) as { id: string; code: string | null }[];
        for (const x of racks) nombresDelActa.set(x.id, x.code);
        const sinRack = faltan.filter((id) => !nombresDelActa.has(id));
        if (sinRack.length) for (const u of (await trx('identity.users').whereIn('id', sinRack).select('id', 'nombre', 'username')) as { id: string; nombre: string | null; username: string | null }[]) nombresDelActa.set(u.id, u.nombre ?? u.username);
      }
      const pausada = folio.paused_until && ms(folio.paused_until) > Date.now();
      // `[ICR.13+13.O6.C3]` Para el encabezado de la pantalla: la sucursal por su nombre y si es el folio de prueba.
      const cab = (await trx('commercial.inventory_counts as c')
        .leftJoin('commercial.warehouses as w', 'w.id', 'c.warehouse_id')
        .where('c.id', countId)
        .first('w.name as sucursal', 'c.es_prueba')) as { sucursal: string | null; es_prueba: boolean | null } | undefined;
      const sinNombre = await contarSinNombre(trx, countId);
      const etapa = folio.status === 'reconciled' ? await leerEtapaDelCierre(trx, countId) : null;
      const porRevisar: PorRevisar13 | null = POR_REVISAR_EN.includes(folio.status)
        ? { ...(await leerPorRevisar(trx, countId)), apartados: await leerApartados(trx, countId) }
        : null;
      return {
        por_revisar: porRevisar,
        corregidos: await leerCorregidos(trx, countId),
        agregados: await leerAgregados(trx, countId),
        sin_nombre: sinNombre.medido ? sinNombre.datos : null,
        folio: { id: folio.id, folio: folio.folio, status: folio.status, sucursal: cab?.sucursal ?? null, es_prueba: cab?.es_prueba === true },
        pausa: pausada ? { hasta: iso(folio.paused_until)!, motivo: folio.paused_reason } : null,
        acta: actaLegible(acta, nombresDelActa),
        firma: await this.leerFirma(trx, countId, folio.status, uid, tieneClaveDeFirma, acta.cumple, d.faltan.length === 0 && d.sobran.length === 0, rec.a.cfg.parametros?.flujo_diferencias === 1),
        cierre: { ...estadoDelCierre(folio.status, cab?.es_prueba === true, tieneClaveDeCierre), ...(etapa ? { etapa } : {}) },
        veredictos: r.folio.veredictos().map((v) => ({ user_id: v.persona, nombre: nombre(v.persona), ronda: v.ronda, errores: v.errores, veredicto: v.veredicto })),
        recuento_completo: {
          hasta: rec.a.cfg.parametros!.recuento_completo_hasta,
          automatico: rec.a.cfg.parametros!.recuento_completo_automatico === 1,
          elegibles: r.folio.elegiblesParaRecuentoCompleto().map((x) => ({ user_id: x.persona, nombre: nombre(x.persona), renglones: x.renglones })),
        },
        tareas: [...porTipo.values()].sort((x, y) => (x.tipo < y.tipo ? -1 : 1)),
        tomadas: l.tareas
          .filter((t) => t.status === 'tomada' && TOMABLES.includes(t.list))
          .map((t) => ({ tarea_id: t.id, tipo: t.list, user_id: t.taken_by!, nombre: nombre(t.taken_by!), desde: iso(t.taken_at) })),
        contadores: l.roles
          .filter((x) => x.rol === 'counter')
          .map((x) => ({ user_id: x.user_id, nombre: nombre(x.user_id), termino: iso(x.work_finished_at), renglones: r.folio.renglonesDeLaPersona(x.user_id) })),
        recontadores: l.roles.filter((x) => x.rol === 'recounter').map((x) => ({ user_id: x.user_id, nombre: nombre(x.user_id) })),
        supervisores: l.roles.filter((x) => x.rol === 'supervisor').map((x) => ({ user_id: x.user_id, nombre: nombre(x.user_id) })),
        motor: { al_dia: d.faltan.length === 0 && d.sobran.length === 0, faltan: d.faltan.length, sobran: d.sobran.length },
        inconsistencias: d.inconsistencias,
        no_modelado: d.no_modelado,
        capturas_vs_count_1: { renglones: d.capturas_vs_count_1.renglones, no_cuadran: d.capturas_vs_count_1.no_cuadran.map((x) => x.item_id) },
        atoradas: atoradas.map((x) => ({
          tarea_id: x.fila.id,
          tipo: x.fila.list,
          que: ques.get(x.fila.id) ?? null,
          candidatos: x.candidatos.map((u) => ({ user_id: u, nombre: nombre(u) })),
          autorizados: x.autorizados.map((u) => ({ user_id: u, nombre: nombre(u) })),
        })),
        excepciones: excepciones.map(({ fila, x }) => ({
          tarea_id: fila.id,
          tipo: fila.list,
          que: ques.get(fila.id) ?? null,
          estado: fila.status,
          user_id: x.persona,
          nombre: nombre(x.persona),
          por: x.por,
          por_nombre: nombre(x.por),
          motivo: x.motivo,
          en: x.en,
        })),
        puede_autorizar_excepcion:
          !!uid && CONTABLES.includes(folio.status) && (l.roles.some((x) => x.rol === 'supervisor' && x.user_id === uid) || l.folio.captain_user_id === uid),
        diferencias: r.folio.esDeDiferencias() ? await this.diferenciasDelFolio(trx, r.folio, l.folio, folio.status, uid, nombres) : null,
      };
    });
  }

  /**
   * ⭐ `[ICR.RD7]` Lo que pasó a Prevención, producto por producto (Edgar, 2026-12-22). Una lectura aparte del estado: el
   * panel la pide al abrir «Pasan a Prevención», no en cada refresco. ⛔ Las cantidades, sólo con el recuento cerrado y
   * sin ninguna tarea viva (`cantidadesVisibles`): antes, quien supervisa todavía puede hacer un tercer conteo.
   */
  async prevencion(countId: string): Promise<Prevencion13> {
    return this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, false);
      await candado13(trx, countId, 'compartido');
      const { l, r } = await reconstruir13(trx, countId);
      if (!r.folio.esDeDiferencias()) return { cantidades: false, productos: [] };
      const prev = r.folio.enPrevencion();
      const cortado = !!l.folio.recount_cutoff_at && !!l.folio.recount_cutoff_by;
      const cantidades = cantidadesVisibles(cortado, l.tareas.map((t) => t.status));
      const datos = await this.datosDePrevencion(trx, countId, folio.warehouse_id ?? null, prev.map((p) => p.sku), l.tareas, cantidades);
      return { cantidades, productos: productosDePrevencion(prev, datos, cantidades) };
    });
  }

  /**
   * `[ICR.RD3b]` El bloque del reconteo de diferencias para el supervisor. Quién puede cortar lo dice el modelo
   * (`porQueNoCorta`, la misma regla que la acción); quién y cuándo cortó, el folio. Sin cantidades.
   */
  private async diferenciasDelFolio(
    trx: Knex.Transaction,
    modelo: Folio1313,
    f: { recount_cutoff_at?: Date | string | null; recount_cutoff_by?: string | null },
    status: string,
    uid: string | null,
    conocidos: ReadonlyMap<string, string | null>,
  ): Promise<Diferencias13> {
    const calidad = modelo.calidadPorContador();
    const faltan = [...new Set([...calidad.map((c) => c.persona), ...(f.recount_cutoff_by ? [f.recount_cutoff_by] : [])])].filter((id) => !conocidos.has(id) && UUID.test(id));
    const mas = new Map<string, string | null>(
      faltan.length ? ((await trx('identity.users').whereIn('id', faltan).select('id', 'nombre', 'username')) as { id: string; nombre: string | null; username: string | null }[]).map((u) => [u.id, u.nombre ?? u.username]) : [],
    );
    const nombre = (id: string) => conocidos.get(id) ?? mas.get(id) ?? null;
    const por_motivo: Diferencias13['prevencion']['por_motivo'] = { reconteo_no_cuadra: 0, no_se_encontro: 0, sobrante: 0, corte: 0 };
    const prev = modelo.enPrevencion();
    for (const p of prev) por_motivo[p.motivo] = (por_motivo[p.motivo] ?? 0) + 1;
    const no = uid ? modelo.porQueNoCorta(uid) : 'NO_PUEDE_CORTAR';
    const contandose = CONTABLES.includes(status);
    const cortado = !!f.recount_cutoff_at && !!f.recount_cutoff_by;
    return {
      corte: cortado ? { en: iso(f.recount_cutoff_at)!, user_id: f.recount_cutoff_by!, nombre: nombre(f.recount_cutoff_by!) } : null,
      puede_cortar: contandose && no === null,
      no_corta: cortado || (contandose && no === null) ? null : !contandose ? 'El folio ya no se está contando.' : MENSAJES[no!] ?? no,
      prevencion: { total: prev.length, por_motivo },
      calidad: calidad.map((c) => ({ user_id: c.persona, nombre: nombre(c.persona), revisados: c.revisados, aciertos: c.aciertos })),
    };
  }

  /**
   * ⭐ `[ICR.RD7]` Nombre, SKU y lugar de cada renglón que pasó a Prevención; con `cantidades`, además la unidad (la
   * nativa, del mismo resolvedor que el conteo) y lo recontado sin equivalencia tal cual. El lugar: donde se recontó;
   * si no hubo reconteo, donde se capturó (sin las capturas deshechas). Una sola lectura para todos los renglones.
   */
  private async datosDePrevencion(
    trx: Knex.Transaction,
    countId: string,
    warehouseId: string | null,
    itemIds: string[],
    tareas: readonly FilaDeTarea[],
    cantidades: boolean,
  ): Promise<Map<string, DatosDelRenglon13>> {
    const ids = itemIds.filter((x) => UUID.test(x));
    if (!ids.length) return new Map();
    const { rows } = (await trx.raw(
      `WITH lug AS (
         SELECT r.item_id, CASE WHEN b.nivel IS NOT NULL AND ra.code IS NOT NULL THEN ra.code || ' · nivel ' || b.nivel ELSE COALESCE(b.code, ra.code) END AS lugar, 1 AS pri
           FROM commercial.inventory_count_recounts r
           LEFT JOIN commercial.warehouse_bins b ON b.id = r.bin_id
           LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = r.aisle_id
          WHERE r.count_id = ? AND r.list = 'diferencia' AND r.item_id = ANY(?::uuid[])
         UNION
         SELECT l.item_id, CASE WHEN b.nivel IS NOT NULL AND ra.code IS NOT NULL THEN ra.code || ' · nivel ' || b.nivel ELSE COALESCE(b.code, ra.code) END, 2
           FROM commercial.inventory_count_scan_log l
           LEFT JOIN commercial.warehouse_bins b ON b.id = l.bin_id
           LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = l.aisle_id
          WHERE l.count_id = ? AND l.item_id = ANY(?::uuid[]) AND l.capture_kind IS DISTINCT FROM 'undo'
            AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log u WHERE u.count_id = l.count_id AND u.undoes_scan_uuid = l.scan_uuid)
       )
       SELECT i.id::text AS item_id, i.product_id::text AS product_id, p.nombre AS producto,
              NULLIF(btrim(COALESCE(p.sku, i.product_sku)), '') AS sku,
              COALESCE((SELECT array_agg(DISTINCT x.lugar ORDER BY x.lugar) FROM lug x
                         WHERE x.item_id = i.id AND x.lugar IS NOT NULL
                           AND x.pri = (SELECT min(y.pri) FROM lug y WHERE y.item_id = i.id AND y.lugar IS NOT NULL)), '{}') AS lugares
         FROM commercial.inventory_count_items i
         LEFT JOIN catalog.products p ON p.id = i.product_id
        WHERE i.count_id = ? AND i.id = ANY(?::uuid[])`,
      [countId, ids, countId, ids, countId, ids],
    )) as { rows: { item_id: string; product_id: string | null; producto: string | null; sku: string | null; lugares: string[] | null }[] };
    // Lo recontado sin equivalencia, de la nota de cada reconteo hecho (`[ICR.RD13]`).
    const talCual = new Map<string, TalCual13[]>();
    for (const t of tareas) {
      if (t.list !== 'diferencia' || !t.item_id || t.qty_factor_source !== ORIGEN_SIN_EQUIVALENCIA) continue;
      const x = sinEquivalenciaDeLaNota(t.note);
      if (x) talCual.set(t.item_id, [...(talCual.get(t.item_id) ?? []), x]);
    }
    const unidades = new Map<string, string | null>();
    const out = new Map<string, DatosDelRenglon13>();
    for (const x of rows) {
      let unidad: string | null = null;
      if (cantidades) {
        const k = `${x.product_id ?? ''}|${x.sku ?? ''}`;
        if (!unidades.has(k)) unidades.set(k, await this.unidadNativa(trx, x.product_id, x.sku, warehouseId));
        unidad = unidades.get(k) ?? null;
      }
      out.set(x.item_id, { producto: x.producto, sku: x.sku, lugares: x.lugares ?? [], unidad, tal_cual: talCual.get(x.item_id) ?? [] });
    }
    return out;
  }

  // ── `[ICR.13+13.F]` La firma del acta ───────────────────────────────────────────────────────────────────────

  /**
   * Quién firmó, o si quien pregunta puede firmar y por qué no. ⛔ Lee la misma tabla que el acta de cobertura del
   * total (`inventory_count_coverage_acts`, una fila por firma): un 13+13 se firma una sola vez (vuelta 1).
   */
  private async leerFirma(
    trx: Knex.Transaction,
    countId: string,
    status: string,
    uid: string | null,
    tieneClave: boolean,
    actaCumple: boolean,
    motorAlDia: boolean,
    deDiferencias: boolean,
  ): Promise<Firma13> {
    const f = (await trx('commercial.inventory_counts as c')
      .leftJoin('identity.users as u', 'u.id', 'c.captain_user_id')
      .where('c.id', countId)
      .first('c.captain_user_id', trx.raw('COALESCE(u.nombre, u.username) AS capitan'))) as { captain_user_id: string | null; capitan: string | null } | undefined;
    const capitan = f?.capitan ?? null;
    const fila = (await trx('commercial.inventory_count_coverage_acts as g')
      .leftJoin('identity.users as u', 'u.id', 'g.signed_by')
      .where('g.count_id', countId)
      .orderBy('g.signed_at', 'desc')
      .first('g.signed_at', 'g.gate', 'g.cumple', 'g.forced_reason', trx.raw('COALESCE(u.nombre, u.username, g.signed_by::text) AS firmado_por'))) as
      | { signed_at: Date | string; gate: { como?: string } | string | null; cumple: boolean | null; forced_reason: string | null; firmado_por: string }
      | undefined;
    if (fila) {
      const gate = typeof fila.gate === 'string' ? (JSON.parse(fila.gate) as { como?: string }) : fila.gate;
      const como = gate?.como === 'capitan' || gate?.como === 'direccion' ? gate.como : null;
      // `cumple = false` sólo lo escribe la firma con salvedades (la base exige su motivo: `ck_inv_acts_forzada`).
      const conSalvedades = fila.cumple === false;
      return {
        firmada: true, firmado_por: fila.firmado_por, firmado_en: iso(fila.signed_at), como, puede_firmar: false, motivo: null, capitan,
        puede_firmar_con_salvedades: false, con_salvedades: conSalvedades, salvedades: conSalvedades ? fila.forced_reason : null,
      };
    }
    const esCapitan = !!uid && f?.captain_user_id === uid;
    const contandose = CONTABLES.includes(status);
    const motivo = !esCapitan && !tieneClave
      ? `El acta la firma ${capitan ? `el capitán (${capitan})` : 'el capitán del folio'} o Dirección.`
      : !contandose
        ? `El folio ya no se está contando (${status}).`
        : !motorAlDia
          ? 'El sistema no ha terminado de repartir los recuentos: toca «Actualizar» en un minuto.'
          : !actaCumple
            ? deDiferencias
              ? 'Falta cerrar anaqueles, o terminar o cerrar el recuento.'
              : 'El acta todavía no cumple sus 5 condiciones.'
            : null;
    return {
      firmada: false, firmado_por: null, firmado_en: null, como: null, puede_firmar: motivo === null, motivo, capitan,
      // `[ICR.13+13.F.S]` Sólo Dirección (la clave), y sólo cuando lo único que falta es que el acta cumpla.
      puede_firmar_con_salvedades: tieneClave && contandose && motorAlDia && !actaCumple,
      con_salvedades: false,
      salvedades: null,
    };
  }

  /**
   * `[ICR.13+13.F]` Firmar el acta 13+13 (D-FIRMA, Edgar 2026-12-08): el capitán del folio o Dirección, una sola firma,
   * con la sesión (sin volver a pedir la contraseña).
   *
   * ⛔⛔ El acta se recalcula AQUÍ, con el folio bloqueado (candado exclusivo del 13+13 + la fila), en el instante de
   * firmar: lo que la pantalla tenía no cuenta (ICR.UI.3). Si el motor no está al día, el acta del modelo no es la
   * de la base: no se firma. Si no cumple, no se firma, salvo con salvedades.
   *
   * ⭐ `[ICR.13+13.F.S]` **Firmar con salvedades** (Edgar, 2026-12-08, al cerrar INV-2026-00027): un acta que NO cumple
   * la firma sólo Dirección (la clave; el capitán no), escribiendo por qué (`SALVEDADES_MINIMO`). Lo no terminado queda
   * declarado: el acta se guarda con sus cinco condiciones tal como estaban, `cumple = false` y el motivo en
   * `forced_reason`, que la base exige (`ck_inv_acts_forzada`). Lo mismo que ya hacía el modelo (`Folio1313.firmar`).
   *
   * Lo que hace la firma: guarda el acta tal como estaba y pasa el folio a `ready_to_reconcile` —ya no se cuenta ni
   * se recuenta—. ⛔ No ajusta ninguna existencia: el ajuste del 13+13 (O15) todavía no existe. Un folio de prueba
   * firmado se queda igual (no va a `reconciled`: `inventory-abc` lee los conciliados sin excluir la prueba y lo
   * daría por contado en el ciclo ABC); se cancela cuando ya no sirva.
   */
  async firmarActa(countId: string, tieneClaveDeFirma: boolean, salvedades?: unknown): Promise<Firma13> {
    const uid = this.userId();
    const escritas = typeof salvedades === 'string' ? salvedades.trim().slice(0, 2000) : '';
    await this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, false);
      await candado13(trx, countId, 'exclusivo');
      const f = (await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first('status', 'captain_user_id')) as { status: string; captain_user_id: string | null };
      const como: 'capitan' | 'direccion' | null = f.captain_user_id === uid ? 'capitan' : tieneClaveDeFirma ? 'direccion' : null;
      if (!como)
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: CODIGOS_FIRMA_13.noPuede, message: 'El acta la firma el capitán del folio o Dirección.' });
      const ya = await trx('commercial.inventory_count_coverage_acts').where({ count_id: countId }).first('id');
      if (ya) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_FIRMA_13.yaFirmada, message: `El acta de ${folio.folio} ya está firmada.` });
      if (!CONTABLES.includes(f.status))
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: FOLIO_NO_SE_CUENTA, message: `El folio ${folio.folio} ya no se está contando (${f.status}): el acta se firma mientras se cuenta.` });
      const rec = await reconstruir13(trx, countId);
      const d = diagnosticar13(rec);
      if (d.faltan.length || d.sobran.length)
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_FIRMA_13.motor, message: 'El sistema no ha terminado de repartir los recuentos; vuelve a intentarlo en un minuto.' });
      const acta = rec.r.folio.acta();
      let firmaComo = como;
      if (!acta.cumple) {
        const faltan = acta.condiciones.filter((c) => !c.medida || !c.cumple).map((c) => `${c.numero}. ${c.nombre}`);
        if (!escritas)
          throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_FIRMA_13.noCumple, message: `El acta no cumple: ${faltan.join('; ')}.` });
        // `[ICR.13+13.F.S]` Con salvedades firma sólo Dirección: el capitán que no tiene la clave, no.
        if (!tieneClaveDeFirma)
          throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: CODIGOS_FIRMA_13.salvedadesSoloDireccion, message: 'Un acta que no cumple sólo la firma Dirección.' });
        if (escritas.length < SALVEDADES_MINIMO)
          throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: CODIGOS_FIRMA_13.salvedadesSinMotivo, message: `Escribe por qué se cierra sin cumplir (${SALVEDADES_MINIMO} letras o más).` });
        firmaComo = 'direccion';
      }
      const conSalvedades = !acta.cumple;
      await trx('commercial.inventory_count_coverage_acts').insert({
        tenant_id: trx.raw('public.current_tenant_id()'),
        count_id: countId,
        pass: 1,
        signed_by: uid,
        read_at: trx.raw('clock_timestamp()'),
        // `[ICR.RD2]` El acta del reconteo de diferencias lo declara: la base le exige tres condiciones, no cinco.
        gate: JSON.stringify({
          metodo: METODO_13_13, como: firmaComo, acta, con_salvedades: conSalvedades, salvedades: conSalvedades ? escritas : null,
          ...(rec.a.cfg.parametros?.flujo_diferencias === 1 ? { flujo_diferencias: 1 } : {}),
        }),
        // `[ICR.13+13.F.S]` El acta en sus columnas: la base vuelve a exigir lo que el modelo decidió (ck_inv_acts_13_13,
        // ck_inv_acts_cumple y ck_inv_acts_forzada). Un acta que dice cumplir sin cumplir, o forzada sin motivo, no entra.
        method: METODO_13_13,
        cumple: acta.cumple,
        forced_reason: conSalvedades ? escritas : null,
        exactitud_inferior: acta.exactitud.inferior,
        // La misma meta con que el modelo juzgó. `[ICR.RD14]` El de diferencias no exige ninguna: se guarda 0, también en
        // los folios que se abrieron con 0.95 en sus parámetros (si no, `ck_inv_acts_cumple` rechaza la firma).
        exactitud_meta: rec.a.cfg.parametros?.flujo_diferencias === 1 ? 0 : (rec.a.cfg.parametros ?? PARAMETROS_13_13).meta_exactitud,
        exactitud_medida: acta.exactitud.medida,
        conditions: JSON.stringify(acta.condiciones),
        created_by: uid,
        updated_by: uid,
      });
      await cambiarEstado(trx, {
        machine: 'inventory_count', table: 'commercial.inventory_counts', id: countId, to: 'ready_to_reconcile', actor: uid, nombre: `El folio ${folio.folio}`,
        reason: conSalvedades ? escritas : null,
        set: { updated_at: trx.raw('clock_timestamp()'), updated_by: uid },
      });
      this.logger.log(`[ICR.13+13.F] folio ${folio.folio}: acta 13+13 firmada (${firmaComo}${conSalvedades ? ', con salvedades' : ''})`);
    });
    return (await this.estado(countId, tieneClaveDeFirma)).firma;
  }

  /**
   * ⭐⭐ `[ICR.13+13.O15]` **Cerrar el 13+13 con su ajuste** (Edgar, 2026-12-08: «sólo lo confirmado», «los negativos se
   * quedan»; 2026-12-09: «generemos el ajuste»). Con el acta firmada, fija en cada renglón lo que el ajuste a Kepler
   * (`ajuste-kepler`) ya sabe leer, y pasa el folio a `reconciled`:
   *
   *  · confirmado (A1, B): `final_qty` = el número del modelo, `adjustment_qty` = final − Kepler, acción `ajusta`;
   *  · todo lo demás: `final_qty` NULL, `adjustment_qty` 0, acción `no_ajusta_recuento` y la salvedad en la nota.
   *    ⛔ NADA pasa a cero solo: lo que nadie encontró se queda como Kepler (D1, regla 2). No se llama
   *    `cerrarNoContadosTrasActa` (está negada en el 13+13) ni el cierre del total.
   *
   * La regla por producto vive en `cierre-con-ajuste.ts` (pura). Se congela el costo confiable (`unit_cost`) y el valor
   * del ajuste en el folio. ⛔ No escribe existencia ni toca Kepler: eso lo hacen los lotes (`ajuste-kepler`), aparte.
   * Un folio de prueba no se cierra (lo leería el ciclo ABC como contado); se cancela.
   */
  async cerrarConAjuste(countId: string, tieneClave: boolean, opciones: { modo?: string | null; simular?: boolean | null } = {}): Promise<Cierre13> {
    const uid = this.userId();
    if (!tieneClave)
      throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: CODIGOS_CIERRE_13.sinClave, message: 'El folio lo cierra Dirección o quien concilia inventarios.' });
    // `[O15.3]` El modo lo dice quien cierra; sin decirlo, «sólo lo confirmado» (la regla de siempre).
    const modo = (opciones.modo ?? 'solo_confirmado') as ModoDeCierre;
    if (!MODOS_DE_CIERRE.includes(modo))
      throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: CODIGOS_CIERRE_13.modo, message: `El cierre es «${MODOS_DE_CIERRE.join('» o «')}».` });
    const simular = opciones.simular === true;
    return this.tk.run(async (trx: Knex.Transaction) => {
      await trx.raw(`SET LOCAL statement_timeout = '120s'`);
      const folio = await this.folio13(trx, countId, false);
      await candado13(trx, countId, 'exclusivo');
      const f = (await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first('status', 'warehouse_id', 'es_prueba')) as { status: string; warehouse_id: string | null; es_prueba: boolean | null };
      if (f.status === 'reconciled')
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_CIERRE_13.yaCerrado, message: `El folio ${folio.folio} ya está cerrado.` });
      const acta = await trx('commercial.inventory_count_coverage_acts').where({ count_id: countId }).first('id');
      if (f.status !== 'ready_to_reconcile' || !acta)
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_CIERRE_13.sinActa, message: `El folio ${folio.folio} se cierra después de firmar el acta.` });
      if (f.es_prueba === true)
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: CODIGOS_CIERRE_13.prueba, message: 'Un folio de prueba no se cierra: se cancela.' });

      // 1) El modelo, tal como lo ve el panel.
      const rec = await reconstruir13(trx, countId);
      const tal = lecturasDelModelo(rec.r.folio);

      // 2) `[ICR.13+13.TIENDA]` Los terceros tomados antes de que el servidor sumara la bodega, releídos con ella.
      const releidos = new Map<string, 'tal_cual' | 'con_bodega' | 'ambigua'>();
      const desde = TERCERO_SUMA_BODEGA_DESDE[countId];
      if (desde) {
        const bodega = await this.bodegaPorRenglon(trx, countId);
        const cambiados = new Set<string>();
        const tareas = rec.l.tareas.map((t) => {
          if (t.list !== 'tercer_conteo' || t.status !== 'hecha' || t.quantity == null || !t.recounted_at || !t.item_id) return t;
          if (ms(t.recounted_at) >= Date.parse(desde)) return t;
          const b = bodega.get(t.item_id) ?? 0;
          if (!b) return t;
          cambiados.add(t.item_id);
          return { ...t, quantity: Number(t.quantity) + b };
        });
        if (cambiados.size) {
          const a2 = armarRepeticion({ ...rec.l, tareas });
          const con = lecturasDelModelo(repetir(a2.cfg, a2.entradas).folio);
          for (const id of cambiados) {
            const a = tal.get(id);
            const b = con.get(id);
            if (!a || !b) continue;
            const e = elegirLectura(a, b);
            tal.set(id, e.lectura);
            releidos.set(id, e.como);
          }
        }
      }

      // 3) Lo que el modelo no sabe: el teórico, la equivalencia de unidad y los empaques (criba E25).
      const { rows: renglones } = (await trx.raw(
        `SELECT i.id::text AS item_id, i.product_id::text AS product_id, i.expected_qty,
                -- [ICR.8E.32] Antes del cierre, un final con causa sólo lo pone una corrección autorizada.
                CASE WHEN i.reason_code IS NOT NULL THEN i.final_qty END AS corregido,
                ${await hayApartados(trx) ? 'CASE WHEN i.set_aside_at IS NOT NULL THEN i.set_aside_reason END' : 'NULL::text'} AS apartado,
                NULLIF(btrim(COALESCE(p.sku, i.product_sku)), '') AS sku,
                ${sinEquivalenciaPendiente(SIN_EQUIVALENCIA)} AS sin_equivalencia,
                -- [O15.1] La misma clave que lee el ajuste (ajuste-kepler): sin ella, Kepler no recibe el renglón.
                COALESCE(btrim(COALESCE(p.sku, i.product_sku)), '') = '' AS sin_clave
           FROM commercial.inventory_count_items i
           LEFT JOIN catalog.products p ON p.id = i.product_id
          WHERE i.count_id = ?`,
        [countId],
      )) as { rows: { item_id: string; product_id: string | null; expected_qty: string | number | null; corregido: string | number | null; apartado: string | null; sku: string | null; sin_equivalencia: boolean; sin_clave: boolean }[] };
      const pids = [...new Set(renglones.map((x) => x.product_id).filter((x): x is string => !!x))];
      const empaque = new Map<string, { dos: number | null; tres: number | null }>();
      const { rows: hayVista } = (await trx.raw(`SELECT to_regclass('analytics.v_inventory_unit_cost') IS NOT NULL AS ok`)) as { rows: { ok: boolean }[] };
      if (hayVista[0]?.ok && f.warehouse_id && pids.length) {
        const { rows } = (await trx.raw(
          `SELECT product_id::text AS product_id, factor_dos::float8 AS dos, factor_tres::float8 AS tres
             FROM analytics.v_inventory_unit_cost WHERE warehouse_id = ?::uuid AND product_id = ANY(?::uuid[])`,
          [f.warehouse_id, pids],
        )) as { rows: { product_id: string; dos: number | null; tres: number | null }[] };
        for (const x of rows) empaque.set(x.product_id, { dos: x.dos, tres: x.tres });
      }
      const costos = f.warehouse_id ? await costosDelInventario(trx, f.warehouse_id, pids) : new Map();

      // 3b) `[O15.3]` «Tal cual»: lo que nadie encontró y se vendió después del corte se queda como Kepler. Sin poder
      //     medirlo, no se cierra en este modo (no se adivina; regla 11).
      let venta: { medida: boolean; ultimo_ticket: string | null; vendidos: Set<string> } = { medida: false, ultimo_ticket: null, vendidos: new Set() };
      if (modo !== 'solo_confirmado') {
        const noEncontrado = (m: LecturaDelModelo | undefined) => m?.cajon === 'buscar' || (modo === 'inicial' && m?.por === 'prevencion_no_se_encontro');
        const buscados = renglones.filter((x) => x.sku && noEncontrado(tal.get(x.item_id))).map((x) => x.sku as string);
        venta = await this.ventaTrasCorte(trx, countId, buscados);
        if (!venta.medida)
          throw new ConflictException({
            statusCode: 409, error: 'Conflict', code: CODIGOS_CIERRE_13.ventaNoMedida,
            message: `No se sabe qué se vendió después del corte: no han llegado tickets de la tienda posteriores al corte.${modo === 'tal_cual' ? ' Puedes cerrar con «Sólo lo confirmado».' : ' Inténtalo cuando la tienda haya vendido.'}`,
          });
      }

      // 3c) `[ICR.8E.33]` El corte del ajuste inicial: lo más caro sin confirmar, hasta la parte que decidió Dirección.
      const entrada = (x: (typeof renglones)[number]) => {
        const e = x.product_id ? empaque.get(x.product_id) : undefined;
        const c = x.product_id ? costos.get(x.product_id) : undefined;
        return {
          kepler: x.expected_qty == null ? null : Number(x.expected_qty), modelo: tal.get(x.item_id) ?? null,
          sin_equivalencia: x.sin_equivalencia === true, sin_clave: x.sin_clave === true,
          factores: factoresDeEmpaque(e?.dos ?? null, e?.tres ?? null),
          vendido_despues_del_corte: venta.medida && x.sku ? venta.vendidos.has(x.sku) : null,
          corregido: x.corregido == null ? null : Number(x.corregido),
          apartado: x.apartado,
          sin_costo: !c?.usable,
        };
      };
      let corte = new Set<string>();
      let inicial: Cierre13['inicial'];
      if (modo === 'inicial') {
        const parte = await leerParteAPrevencion(trx);
        const candidatos: CandidatoAPrevencion[] = [];
        for (const x of renglones) {
          const p = { ...entrada(x), a_prevencion: false };
          const clase = decidirAlCierre(p, modo).clase;
          if (clase !== 'I' && clase !== 'DV') continue;
          const c = x.product_id ? costos.get(x.product_id) : undefined;
          candidatos.push({ item_id: x.item_id, valor: c?.usable && c.costo != null && p.modelo ? Math.abs(p.modelo.contado - (p.kepler ?? 0)) * c.costo : null });
        }
        corte = elegirParaPrevencion(candidatos, parte.parte);
        const valor = candidatos.reduce((t, c) => t + (corte.has(c.item_id) ? c.valor ?? 0 : 0), 0);
        inicial = { a_prevencion: 0, a_prevencion_sin_iva: Math.round(valor * 100) / 100, parte: parte.parte, parte_de: parte.de, a_cero: 0 };
      }

      // 4) La decisión por producto.
      const porClase: Record<string, number> = {};
      // `[ICR.SEG.0.1]` La clase y lo contado según el modelo, en su columna: el seguimiento después del inventario sale de ahí.
      const filas: { id: string; final: number | null; ajuste: number; accion: string; costo: number | null; nota: string | null; clase: string; contado: number | null }[] = [];
      let ajustan = 0, confirmados = 0, salvedades = 0, neto = 0, sinCosto = 0;
      const mueven: Cierre13['mueven_por_clase'] = {};
      for (const x of renglones) {
        const kepler = x.expected_qty == null ? null : Number(x.expected_qty);
        const modelo = tal.get(x.item_id) ?? null;
        const d = decidirAlCierre({ ...entrada(x), a_prevencion: corte.has(x.item_id) }, modo);
        porClase[d.clase] = (porClase[d.clase] ?? 0) + 1;
        const c = x.product_id ? costos.get(x.product_id) : undefined;
        const costo = c?.usable ? c.costo : null;
        const conDiferencia = !!modelo && Math.abs(modelo.contado - (kepler ?? 0)) > 0.0005;
        if (d.ajusta) {
          if (d.clase !== 'I') confirmados++;
          else if (inicial && d.final === 0) inicial.a_cero++;
          if (d.ajuste !== 0) {
            ajustan++;
            const g = (mueven[d.clase] ??= { productos: 0, neto_sin_iva: 0, sin_costo: 0 });
            g.productos++;
            if (costo != null) {
              neto += d.ajuste * costo;
              g.neto_sin_iva += d.ajuste * costo;
            } else {
              sinCosto++;
              g.sin_costo++;
            }
          }
        } else if (conDiferencia || d.clase === 'D') salvedades++;
        filas.push({
          id: x.item_id,
          final: d.ajusta ? d.final : null,
          ajuste: d.ajuste,
          accion: d.ajusta ? ACCION_AJUSTA_13 : ACCION_SALVEDAD_13,
          costo,
          clase: d.clase,
          contado: modelo ? Math.round(modelo.contado * 1000) / 1000 : null,
          nota: d.clase === 'E0' || d.clase === 'X'
            ? null
            : `[13+13 · ${d.clase}] ${d.ajusta ? 'Ajusta' : 'Salvedad, queda como Kepler'}: ${d.motivo}.${releidos.has(x.item_id) ? ` Tercer conteo releído (${releidos.get(x.item_id)}).` : ''}`,
        });
      }

      for (const g of Object.values(mueven)) g.neto_sin_iva = Math.round(g.neto_sin_iva * 100) / 100;
      if (inicial) inicial.a_prevencion = porClase['P'] ?? 0;
      const cuenta = (como: string) => [...releidos.values()].filter((x) => x === como).length;
      const resumen = {
        folio: folio.folio, ajustan, confirmados, salvedades, por_clase: porClase,
        neto_sin_iva: Math.round(neto * 100) / 100, sin_costo: sinCosto,
        terceros_releidos: { con_bodega: cuenta('con_bodega'), tal_cual: cuenta('tal_cual'), ambiguos: cuenta('ambigua') },
        modo, ...(inicial ? { inicial } : {}), mueven_por_clase: mueven, venta_tras_corte: { medida: venta.medida, ultimo_ticket: venta.ultimo_ticket },
      };
      // `[O15.3]` La simulación responde lo mismo y no escribe nada: el folio sigue esperando su cierre.
      if (simular) return { ...resumen, status: 'ready_to_reconcile' as const, simulado: true };

      // 5) Una sola sentencia para los renglones (3,287 en INV-2026-00027).
      if (filas.length) {
        await trx.raw(
          `UPDATE commercial.inventory_count_items i
              SET final_qty = v.final,
                  variance = CASE WHEN v.final IS NOT NULL THEN v.ajuste ELSE i.variance END,
                  adjustment_qty = v.ajuste, adjustment_action = v.accion,
                  unit_cost = COALESCE(v.costo, i.unit_cost),
                  status = CASE WHEN v.final IS NOT NULL THEN 'resolved' ELSE i.status END,
                  notes = concat_ws(chr(10), NULLIF(i.notes, ''), v.nota),
                  close_class = v.clase, close_counted_qty = v.contado,
                  updated_at = now(), updated_by = ?
             FROM jsonb_to_recordset(?::jsonb) AS v(id uuid, final numeric, ajuste numeric, accion text, costo numeric, nota text, clase text, contado numeric)
            WHERE i.id = v.id AND i.count_id = ?`,
          [uid, JSON.stringify(filas), countId],
        );
      }
      const netoR = Math.round(neto * 100) / 100;
      const abs = filas.reduce((t, x) => t + (x.costo != null ? Math.abs(x.ajuste * x.costo) : 0), 0);
      // `[ICR.SEG.1.0]` Los recuentos que nadie hizo se cancelan con el cierre: si no, siguen vivos en un folio cerrado.
      const recuentosCancelados = await cancelarRecuentosVivos(trx, countId, MOTIVO_FOLIO_CERRADO, uid);
      // `[ICR.8E.34]` El ajuste inicial sale completo de Kepler y entra con lo contado (Edgar, 2026-12-28). Se escribe en el
      // folio: uno que ya cerró de otra forma no cambia, sus documentos ya salieron.
      const conForma = modo === 'inicial' && (await hayFormaDelAjuste(trx));
      await cambiarEstado(trx, { machine: 'inventory_count', table: 'commercial.inventory_counts', id: countId, to: 'reconciled', actor: uid, nombre: `El folio ${folio.folio}`, set: {
        reconciled_at: trx.fn.now(), reconciled_by: uid, closed_at: trx.fn.now(),
        net_variance_value: netoR, variance_value_abs: Math.round(abs * 100) / 100,
        ...(conForma ? { adjustment_form: FORMA_SALIDA_Y_ENTRADA } : {}),
        updated_at: trx.fn.now(), updated_by: uid,
      } });
      // `[ICR.SEG.2]` La lista que la sucursal busca y recuenta, sembrada con el folio ya cerrado. Si no se puede (las
      // reglas sin contestar), el cierre sigue y lo dice; la lista se siembra después.
      const seguimiento = await sembrarAlCerrar(trx, countId, uid, this.logger);
      this.logger.log(`[ICR.13+13.O15] folio ${folio.folio} cerrado con ajuste (${modo}): ${ajustan} productos mueven Kepler (neto ${netoR} sin IVA, ${sinCosto} sin costo), ${salvedades} salvedades, ${recuentosCancelados} recuentos vivos cancelados; ${JSON.stringify(porClase)}`);
      return { ...resumen, status: 'reconciled' as const, simulado: false, seguimiento };
    });
  }

  /**
   * `[ICR.13+13.O15.3]` Qué productos (de `skus`) se vendieron en mostrador DESPUÉS del corte del folio: tickets
   * `U-D-10` del kárdex de Kepler (`kepler_ods.kdij`) en la sucursal y el almacén del folio (`warehouses.kepler_code`),
   * con la hora de captura del documento (`kdm1.c69`, HH:MM). Un ticket del día del corte sin hora cuenta como
   * posterior: en la duda, el producto existe y se queda como Kepler.
   *
   * `medida` es `false` si no hay de dónde medir: sin `kepler_code`, sin las tablas del ODS, o sin NINGÚN ticket de la
   * sucursal después del corte (un ODS detenido se leería como «nadie compró nada»).
   */
  private async ventaTrasCorte(trx: Knex.Transaction, countId: string, skus: readonly string[]): Promise<{ medida: boolean; ultimo_ticket: string | null; vendidos: Set<string> }> {
    const nada = { medida: false, ultimo_ticket: null, vendidos: new Set<string>() };
    const { rows: hay } = (await trx.raw(
      `SELECT to_regclass('kepler_ods.kdij') IS NOT NULL AND to_regclass('kepler_ods.kdm1') IS NOT NULL AS ok`,
    )) as { rows: { ok: boolean }[] };
    if (!hay[0]?.ok) return nada;
    const { rows: ctx } = (await trx.raw(
      // La hora del corte como la lee el ajuste (`ajuste-kepler`): `cut_at`, o la apertura del folio si no la tiene
      // (más temprano: cuenta más venta como posterior, y en la duda el producto se queda como Kepler).
      `SELECT btrim(w.kepler_code) AS suc,
              (x.corte AT TIME ZONE 'America/Mexico_City')::date::text AS dia,
              to_char(x.corte AT TIME ZONE 'America/Mexico_City', 'HH24:MI') AS hora
         FROM commercial.inventory_counts c
         JOIN commercial.warehouses w ON w.id = c.warehouse_id
         CROSS JOIN LATERAL (SELECT COALESCE((to_jsonb(c)->>'cut_at')::timestamptz, c.created_at) AS corte) x
        WHERE c.id = ?`,
      [countId],
    )) as { rows: { suc: string | null; dia: string; hora: string }[] };
    const k = ctx[0];
    if (!k?.suc) return nada;
    // Los tickets de mostrador de la sucursal después del corte, con su hora.
    const tickets = `
      SELECT btrim(j.c3) AS sku, j.c10::date AS dia, NULLIF(btrim(m.c69), '') AS hora
        FROM kepler_ods.kdij j
        LEFT JOIN kepler_ods.kdm1 m ON m.sucursal = j.sucursal AND m.c1 = j.sucursal AND m.c2 = j.c4 AND m.c3 = j.c5
             AND btrim(m.c4::text) = btrim(j.c6::text) AND btrim(m.c5::text) = btrim(j.c7::text) AND m.c6 = j.c8
       WHERE j.sucursal = :suc AND btrim(j.c1) = :suc AND btrim(j.c4) = 'U' AND btrim(j.c5) = 'D' AND btrim(j.c6::text) = '10'
         AND j.c10 >= :dia::date`;
    const despues = `(t.dia > :dia::date OR COALESCE(t.hora, '99:99') >= :hora)`;
    const { rows: ult } = (await trx.raw(
      `SELECT max(t.dia::text || ' ' || COALESCE(t.hora, '')) AS ultimo FROM (${tickets}) t WHERE ${despues}`,
      { suc: k.suc, dia: k.dia, hora: k.hora },
    )) as { rows: { ultimo: string | null }[] };
    const ultimo = ult[0]?.ultimo ?? null;
    if (!ultimo) return nada;
    const vendidos = new Set<string>();
    if (skus.length) {
      const { rows } = (await trx.raw(
        `SELECT DISTINCT t.sku FROM (${tickets} AND btrim(j.c3) = ANY(:skus::text[])) t WHERE ${despues}`,
        { suc: k.suc, dia: k.dia, hora: k.hora, skus: [...skus] },
      )) as { rows: { sku: string }[] };
      for (const x of rows) vendidos.add(x.sku);
    }
    return { medida: true, ultimo_ticket: ultimo.trim(), vendidos };
  }

  /** `[ICR.13+13.TIENDA]` La bodega precapturada de cada renglón (la misma suma que `bodegaDelRenglon`, para todos a la vez). */
  private async bodegaPorRenglon(trx: Knex.Transaction, countId: string): Promise<Map<string, number>> {
    const { rows } = (await trx.raw(
      `SELECT l.item_id::text AS item_id, COALESCE(SUM(l.quantity_native), 0)::float8 AS bodega
         FROM commercial.inventory_count_scan_log l
         JOIN commercial.warehouse_bins b ON b.id = l.bin_id
        WHERE l.count_id = ? AND l.slot = 'count_1' AND b.zona = 'B'
          AND l.capture_kind <> 'undo' AND l.quantity_native IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log u
                           WHERE u.count_id = l.count_id AND u.undoes_scan_uuid = l.scan_uuid)
        GROUP BY 1`,
      [countId],
    )) as { rows: { item_id: string; bodega: number }[] };
    return new Map(rows.map((r) => [r.item_id, Number(r.bodega) || 0]));
  }

  /**
   * ⭐ `[ICR.8E.9]` Agregar un producto que se saltaron en un nivel YA CERRADO: entra como captura tardía, a nombre de quien la
   * agrega y con su motivo. Si no cuadra con Kepler, su recuento le toca a otra persona. Las reglas, en `faltante-en-nivel.ts`.
   */
  async agregarFaltante(countId: string, dto: AgregarFaltanteDto): Promise<{ agregados: ProductoAgregado[]; motor: 'al_dia' | 'NO_MEDIDO'; repetido: boolean }> {
    const uid = this.userId();
    const f = formaDelFaltante(dto);
    return this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, true);
      // El mismo orden que cerrar un anaquel: la fila del folio y después el candado.
      await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first('id');
      await candado13(trx, countId, 'exclusivo');
      if (await trx('commercial.inventory_count_scan_log').where({ count_id: countId, scan_uuid: f.envio }).first('scan_uuid'))
        return { agregados: await leerAgregados(trx, countId), motor: 'al_dia' as const, repetido: true };

      const { l, a } = await reconstruir13(trx, countId);
      if (a.cfg.parametros?.flujo_diferencias !== 1) throw rechazoHttp('NO_ES_FLUJO_DE_DIFERENCIAS', 'Sólo en el inventario con recuento de diferencias.');
      const bin = (await trx('commercial.warehouse_bins')
        .where({ warehouse_id: folio.warehouse_id })
        .whereRaw(`regexp_replace(upper(code), '[^A-Z0-9]', '', 'g') = ?`, [f.nivel])
        .select('id')) as { id: string }[];
      const nivel = bin.find((b) => a.anaquelDeNivel.has(b.id))?.id;
      if (!nivel) throw rechazoHttp('NIVEL_NO_EXISTE');
      const anaquel = a.anaquelDeNivel.get(nivel) as string;
      if (!(await trx('public.products').where({ id: f.product_id }).first('id'))) throw rechazoHttp('PRODUCTO_DESCONOCIDO');

      const items = new Set(l.items.filter((i) => i.product_id === f.product_id).map((i) => i.item_id));
      const no = porQueNoSeAgrega({
        conCorte: !!l.folio.cut_at,
        recuentoCerrado: !!l.folio.recount_cutoff_at,
        anaquelCerrado: l.racks.some((r) => r.aisle_id === anaquel && Number(r.pass) === 1 && r.status === 'done'),
        yaAnotado: capturasVivasConNivel(l.capturas.filter((c) => c.slot === 'count_1' && items.has(c.item_id))).some((c) => c.bin_id === nivel && Number(c.quantity_native) !== 0),
        vioElTeorico: l.vistas.some((v) => v.user_id === uid && (v.product_id === null || v.product_id === f.product_id)),
      });
      if (no) throw rechazoHttp(no);
      await this.exigirDecimalesDeLaUnidad(trx, null, f.product_id, folio.warehouse_id, f.cantidad, f.unidad ?? undefined);
      if (!this.conteo) throw new Error('[ICR.8E.9] falta el servicio del conteo: no se puede agregar');

      // Un nivel que se había declarado vacío deja de estarlo: tiene mercancía.
      await trx('commercial.inventory_count_level_state')
        .where({ count_id: countId, bin_id: nivel, pass: 1, empty: true })
        .update({ empty: false, updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      await trx('commercial.inventory_count_rack_state')
        .where({ count_id: countId, aisle_id: anaquel, pass: 1, closed_empty: true })
        .update({ closed_empty: null, closed_empty_by: null, closed_empty_at: null, updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      await this.conteo
        .enLaTransaccion(trx)
        .submitCount(
          countId,
          { product_id: f.product_id, quantity: f.cantidad, ...(f.unidad ? { unit: f.unidad } : {}), scan_uuid: f.envio, capture_pass: 1, capture_kind: 'add', bin_id: nivel, aisle_id: anaquel } as never,
          { porSupervisor: true },
        );
      await trx('commercial.inventory_count_scan_log').where({ count_id: countId, scan_uuid: f.envio }).update({ late_reason: f.motivo });

      // El motor, en su propio punto de guardado: si falla, lo agregado queda y la siguiente acción lo reintenta.
      let motor: 'al_dia' | 'NO_MEDIDO' = 'al_dia';
      try {
        await trx.transaction((sp) => reconciliar13(sp, countId, uid));
      } catch (e) {
        motor = 'NO_MEDIDO';
        this.logger.error(`[ICR.8E.9] NO MEDIDO: el motor falló después de agregar ${f.envio} en el folio ${countId}: ${(e as Error).message}.`);
      }
      this.logger.log(`[ICR.8E.9] folio ${countId}: ${uid} agregó el producto ${f.product_id} en ${f.nivel} (${f.motivo})`);
      return { agregados: await leerAgregados(trx, countId), motor, repetido: false };
    });
  }

  /** `[ICR.8E.23]` Apartar un producto que se sabe dudoso: el cierre no lo ajusta y pasa a Prevención. */
  async apartar(countId: string, dto: { product_id?: string; motivo?: string; quitar?: boolean }): Promise<PorRevisar13['apartados']> {
    const uid = this.userId();
    if (!UUID.test(dto?.product_id ?? '')) throw new BadRequestException('product_id inválido');
    return this.tk.run(async (trx: Knex.Transaction) => {
      await this.folio13(trx, countId, false);
      // El mismo candado que el cierre: o entra antes y el cierre lo ve, o el folio ya está cerrado y se rechaza.
      await candado13(trx, countId, 'exclusivo');
      const f = (await trx('commercial.inventory_counts').where({ id: countId }).first('status')) as { status: string };
      const r = await apartarProducto(trx, { countId, status: f.status, uid, productId: dto.product_id as string, motivo: dto.motivo, quitar: dto.quitar === true });
      this.logger.log(`[ICR.8E.23] folio ${countId}: ${uid} ${r.apartado ? 'apartó' : 'regresó'} el producto ${dto.product_id}`);
      return leerApartados(trx, countId);
    });
  }

  /**
   * El teórico de UN producto. ⛔ La huella va ANTES de la respuesta: quien lo ve ya no puede recontarlo (regla 6),
   * y si tenía tomada una tarea de ese producto se devuelve a la fila en la misma transacción.
   */
  async teorico(countId: string, productId: string, source?: string): Promise<Teorico13> {
    const uid = this.userId();
    if (!UUID.test(productId ?? '')) throw new BadRequestException('product_id inválido');
    const origen = (source ?? '').trim() || 'trece/teorico';
    if (origen.length < 3 || origen.length > 60) throw new BadRequestException('source: de 3 a 60 caracteres');
    return this.tk.run(async (trx: Knex.Transaction) => {
      const folio = await this.folio13(trx, countId, false);
      await candado13(trx, countId);
      // `[ICR.13+13.O4]` La clave, del catálogo (ver `describir`): el renglón de un folio total la guarda en NULL.
      const renglones = (await trx('commercial.inventory_count_items as i')
        .leftJoin('catalog.products as p', 'p.id', 'i.product_id')
        .where({ 'i.count_id': countId, 'i.product_id': productId })
        .orderBy('i.id')
        .select('i.id', trx.raw('COALESCE(p.sku, i.product_sku) AS product_sku'), 'i.expected_qty', 'i.unit_label')) as { id: string; product_sku: string | null; expected_qty: string | number; unit_label: string | null }[];
      if (!renglones.length) throw new NotFoundException('Ese producto no está en este folio.');
      await trx('commercial.inventory_count_book_views').insert({
        tenant_id: folio.tenant_id,
        count_id: countId,
        product_id: productId,
        user_id: uid,
        seen_at: trx.raw('clock_timestamp()'),
        source: origen,
        created_by: uid,
        updated_by: uid,
      });
      const soltadas = await trx('commercial.inventory_count_recounts')
        .where({ count_id: countId, status: 'tomada', taken_by: uid })
        .whereIn('item_id', renglones.map((x) => x.id))
        .update({ status: 'pendiente', taken_by: null, taken_at: null, updated_at: trx.raw('clock_timestamp()'), updated_by: uid });
      // ⛔ Una cantidad sin unidad no se puede comparar con lo que hay en el anaquel (¿24 piezas o 24 cajas?). El
      // teórico está en la unidad nativa, la misma en que se pide la tarea: se resuelve igual. Una lectura por clave.
      const unidades = new Map<string, string | null>();
      for (const x of renglones) {
        const k = x.product_sku ?? '';
        if (!unidades.has(k)) unidades.set(k, await this.unidadNativa(trx, productId, x.product_sku, folio.warehouse_id));
      }
      return {
        product_id: productId,
        renglones: renglones.map((x) => ({ item_id: x.id, sku: x.product_sku, esperado: Number(x.expected_qty), unidad: unidades.get(x.product_sku ?? '') ?? x.unit_label })),
        aviso: 'Ya viste el teórico de este producto: en este inventario ya no puedes recontarlo ni hacer su tercer conteo.',
        soltadas,
      };
    });
  }

  // ── Piezas ────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * ⛔ `[ICR.13+13.BARRIDO]` (2026-12-08, inventario real de La Piedad Abastos) **Un barrido no se rechaza entero por un
   * producto que el folio no traía.** Desde `[ICR.13+13.BUSCA]` el buscador de la pantalla ofrece también el catálogo
   * (lo movido de lugar), y el barrido mandaba ese producto: el servidor rechazaba TODO el barrido con «Ese producto no
   * está en la lista del folio», sin decir cuál, y la persona no podía cerrarlo. Igual que una captura de «Contar»
   * (`submitCount`), lo encontrado se da de alta con el teórico del LIBRO del almacén (0 si el libro no lo trae): es un
   * sobrante legítimo. Sólo productos vivos del catálogo; lo demás sigue rechazándose abajo.
   */
  private async altaDeLoQueVioElBarrido(
    trx: Knex.Transaction,
    countId: string,
    warehouseId: string | null,
    vistos: HacerRecuento13Dto['vistos'],
  ): Promise<void> {
    if (!warehouseId || !Array.isArray(vistos) || !vistos.length) return;
    const ids = [...new Set(vistos.map((v) => String(v?.product_id ?? '')).filter((p) => UUID.test(p)))];
    if (!ids.length) return;
    const ya = (await trx('commercial.inventory_count_items').where({ count_id: countId }).whereIn('product_id', ids).pluck('product_id')) as string[];
    const faltan = ids.filter((id) => !ya.includes(id));
    if (!faltan.length) return;
    const vivos = (await trx('public.products').whereIn('id', faltan).whereNull('deleted_at').pluck('id')) as string[];
    for (const pid of vivos) {
      const libro = (await trx.raw(
        'SELECT qty_stock_units FROM analytics.v_inventory_count_book WHERE warehouse_id = ? AND product_id = ? AND tenant_id = public.current_tenant_id()',
        [warehouseId, pid],
      )) as { rows?: { qty_stock_units: string | number | null }[] };
      const teorico = Number(libro.rows?.[0]?.qty_stock_units ?? 0) || 0;
      await trx.raw(
        `INSERT INTO commercial.inventory_count_items (tenant_id, count_id, product_id, aisle_id, location, expected_qty, status)
         VALUES (public.current_tenant_id(), ?, ?, NULL, NULL, ?, 'pending')
         ON CONFLICT (tenant_id, count_id, product_id) DO NOTHING`,
        [countId, pid, teorico],
      );
    }
    if (vivos.length) this.logger.log(`[ICR.13+13.BARRIDO] folio ${countId}: ${vivos.length} producto(s) que vio el barrido y el folio no traía, dados de alta.`);
  }

  /**
   * `[ICR.13+13.TIENDA]` Lo capturado en BODEGA (zona `B`) del producto de la tarea, en la unidad de Kepler: capturas
   * vivas del primer conteo (las que nadie deshizo). Es lo mismo que el modelo suma como primer conteo de esos niveles.
   */
  private async bodegaDelRenglon(trx: Knex.Transaction, countId: string, tareaId: string): Promise<number> {
    const { rows } = (await trx.raw(
      `SELECT COALESCE(SUM(l.quantity_native), 0)::float8 AS bodega
         FROM commercial.inventory_count_recounts rc
         JOIN commercial.inventory_count_scan_log l ON l.count_id = rc.count_id AND l.item_id = rc.item_id
         JOIN commercial.warehouse_bins b ON b.id = l.bin_id
        WHERE rc.id = ? AND rc.count_id = ? AND l.slot = 'count_1' AND b.zona = 'B'
          AND l.capture_kind <> 'undo' AND l.quantity_native IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log u
                           WHERE u.count_id = l.count_id AND u.undoes_scan_uuid = l.scan_uuid)`,
      [tareaId, countId],
    )) as { rows: { bodega: number }[] };
    return Number(rows[0]?.bodega ?? 0) || 0;
  }

  /** El barrido llega con `product_id` (lo que escanea la pantalla); el modelo habla de renglones del folio. */
  private vistosDelBarrido(
    vistos: HacerRecuento13Dto['vistos'],
    aisleId: string | null,
    anaquelDeNivel: ReadonlyMap<string, string>,
    items: readonly { item_id: string; product_id: string | null }[],
  ): { bin_id: string; product_id: string; item_id: string; cantidad: number }[] {
    if (!Array.isArray(vistos)) throw new BadRequestException('vistos: una lista (vacía si el anaquel no tenía nada que nadie anotara)');
    const out: { bin_id: string; product_id: string; item_id: string; cantidad: number }[] = [];
    const vistosYa = new Set<string>();
    for (const v of vistos) {
      if (!v || !UUID.test(v.bin_id ?? '') || !UUID.test(v.product_id ?? '')) throw new BadRequestException('vistos: cada renglón lleva bin_id y product_id válidos');
      if (typeof v.cantidad !== 'number') throw new BadRequestException('vistos: cada renglón lleva su cantidad');
      if (anaquelDeNivel.get(v.bin_id) !== aisleId) throw rechazoHttp('NIVEL_DESCONOCIDO');
      const k = `${v.bin_id}|${v.product_id}`;
      if (vistosYa.has(k)) throw new BadRequestException('vistos: el mismo producto en el mismo nivel va una sola vez, con la suma');
      vistosYa.add(k);
      const deProducto = items.filter((i) => i.product_id === v.product_id);
      if (deProducto.length !== 1)
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: PRODUCTO_FUERA_DEL_FOLIO,
          message: deProducto.length
            ? 'Ese producto tiene más de un renglón en el folio: avisa a tu supervisor.'
            : 'Ese producto no está en la lista del folio. El barrido todavía no lo da de alta: avisa a tu supervisor.',
        });
      out.push({ bin_id: v.bin_id, product_id: v.product_id, item_id: deProducto[0].item_id, cantidad: v.cantidad });
    }
    return out;
  }

  /**
   * Lo que la pantalla del recontador muestra de una tarea. ⛔ Sin el teórico, sin el primer conteo, sin la muestra de quién.
   * `[ICR.13+13.O4]` La clave sale del CATÁLOGO, como en el conteo (`COALESCE(p.sku, i.product_sku)`): el renglón de
   * un folio total guarda `product_sku` en NULL, y la tarea llegaba al teléfono sin clave. Lo encontró el simulador.
   */
  private async describir(trx: Knex.Transaction, countId: string, tareaId: string): Promise<TareaCiega13> {
    const f = (
      await trx.raw(
        `SELECT r.id, r.list, r.taken_at, r.item_id, r.bin_id, r.aisle_id,
                i.product_id, COALESCE(p.sku, i.product_sku) AS product_sku, p.nombre AS producto_nombre, c.warehouse_id,
                b.code AS nivel_codigo, ra.code AS anaquel_codigo,
                b.nivel AS nivel_numero, COALESCE(b.zona, rb.zona) AS zona,
                COALESCE(b.pick_sequence, rb.pick_sequence) AS orden
           FROM commercial.inventory_count_recounts r
           JOIN commercial.inventory_counts c ON c.id = r.count_id
           LEFT JOIN commercial.inventory_count_items i ON i.id = r.item_id
           LEFT JOIN catalog.products p ON p.id = i.product_id
           LEFT JOIN commercial.warehouse_bins b ON b.id = r.bin_id
           LEFT JOIN commercial.warehouse_bins rb ON rb.id = r.aisle_id
           LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = r.aisle_id
          WHERE r.id = ? AND r.count_id = ?`,
        [tareaId, countId],
      )
    ).rows[0] as Record<string, string | Date | null>;
    const tipo = f['list'] as TipoTarea;
    // `[ICR.13+13.O6.C3]` La unidad en que se pide el número: la NATIVA (la del teórico y del primer conteo), con el
    // mismo resolvedor que el conteo. `unit_label` del renglón no sirve: en un folio total se guarda NULL.
    // `[ICR.R2a]` Y las demás unidades en que se puede recontar, con el factor que `hacer` va a aplicar.
    const { nativa: unidad, unidades, otras } = f['item_id']
      ? await this.unidadesDeLaTarea(trx, (f['product_id'] as string) ?? null, (f['product_sku'] as string) ?? null, (f['warehouse_id'] as string) ?? null, true, tipo === 'diferencia')
      : { nativa: null, unidades: [] as UnidadDeRecuento[], otras: [] as UnidadDeRecuento[] };
    const porProducto = tipo === 'dirigido' || tipo === 'tercer_conteo' || tipo === 'busqueda';
    const donde =
      porProducto && f['item_id']
        ? ((
            await trx.raw(
              `SELECT DISTINCT l.aisle_id AS id, ra.code AS codigo
                 FROM commercial.inventory_count_scan_log l
                 LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = l.aisle_id
                WHERE l.count_id = ? AND l.item_id = ? AND l.slot = 'count_1' AND l.aisle_id IS NOT NULL
                ORDER BY ra.code NULLS LAST, l.aisle_id`,
              [countId, f['item_id']],
            )
          ).rows as { id: string; codigo: string | null }[])
        : [];
    // `[ICR.13+13.O5]` (O7-10) Los hallazgos de barrido YA hechos de este producto, en anaqueles donde nadie lo anotó.
    const anotados = new Set(donde.map((d) => d.id));
    const delBarrido =
      porProducto && f['item_id']
        ? (
            (
              await trx.raw(
                `SELECT DISTINCT h.aisle_id AS id, ra.code AS codigo
                   FROM commercial.inventory_count_recounts h
                   LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = h.aisle_id
                  WHERE h.count_id = ? AND h.item_id = ? AND h.list = 'barrido_hallazgo' AND h.status = 'hecha' AND h.aisle_id IS NOT NULL
                  ORDER BY ra.code NULLS LAST, h.aisle_id`,
                [countId, f['item_id']],
              )
            ).rows as { id: string; codigo: string | null }[]
          ).filter((x) => !anotados.has(x.id))
        : [];
    const niveles =
      tipo === 'barrido' && f['aisle_id']
        ? ((
            await trx.raw(
              `SELECT DISTINCT b.id, b.code AS codigo
                 FROM commercial.warehouse_bins r
                 JOIN commercial.warehouse_bins b ON ${MISMO_RACK} AND ${NIVEL_ACTIVO}
                WHERE r.id = ?
                ORDER BY b.code, b.id`,
              [f['aisle_id']],
            )
          ).rows as { id: string; codigo: string | null }[])
        : [];
    // ⭐ `[ICR.13+13.E12]` A dónde ir. El renglón y el barrido, al lugar de la tarea; el producto, a todos los suyos.
    const texto = (k: string) => (f[k] == null ? null : String(f[k]));
    const ir_a = porProducto
      ? f['item_id']
        ? paradasEnOrden(await this.lugaresDelProducto(trx, countId, String(f['item_id']), texto('product_id'), texto('warehouse_id')))
        : []
      : paradasEnOrden([
          {
            por: 'tarea',
            bin_id: texto('bin_id'),
            aisle_id: texto('aisle_id'),
            anaquel: texto('anaquel_codigo'),
            ubicacion: texto('nivel_codigo'),
            nivel: texto('nivel_numero'),
            zona: texto('zona'),
            orden: texto('orden'),
          },
        ]);
    return {
      tarea_id: String(f['id']),
      tipo,
      pide: tipo === 'busqueda' ? 'encontrado' : tipo === 'barrido' ? 'vistos' : 'cantidad',
      producto: f['item_id']
        ? {
            item_id: String(f['item_id']),
            product_id: (f['product_id'] as string) ?? null,
            sku: (f['product_sku'] as string) ?? null,
            nombre: (f['producto_nombre'] as string) ?? null,
            unidad,
            unidades,
            otras_unidades: otras,
          }
        : null,
      anaquel: f['aisle_id'] ? { id: String(f['aisle_id']), codigo: (f['anaquel_codigo'] as string) ?? null } : null,
      nivel: f['bin_id'] ? { id: String(f['bin_id']), codigo: (f['nivel_codigo'] as string) ?? null } : null,
      donde_se_anoto: donde,
      donde_lo_vio_el_barrido: delBarrido,
      niveles,
      ir_a,
      tomada_desde: iso(f['taken_at'] as Date | null),
      ...(tipo === 'diferencia' ? { counted_by_me: await this.loConto(trx, countId, texto('item_id'), texto('bin_id'), this.userId()) } : {}),
    };
  }

  /** `[ICR.FL.RD2]` ¿Esa persona anotó el producto en ese nivel en el primer conteo? */
  private async loConto(trx: Knex.Transaction, countId: string, itemId: string | null, binId: string | null, uid: string): Promise<boolean> {
    return !!(await trx('commercial.inventory_count_scan_log').where({ count_id: countId, item_id: itemId, bin_id: binId, slot: 'count_1', applied_by: uid }).first('scan_uuid'));
  }

  /**
   * ⭐ `[ICR.13+13.E12]` Todos los lugares conocidos de un producto en la sucursal del folio: donde se anotó en el
   * primer conteo, donde lo vio un barrido y donde lo tiene el mapa (`v_product_bin_location`: una fila por asignación
   * viva, tienda y bodega, sin las dadas de baja). El anaquel de una ubicación del mapa sale de `v_warehouse_racks` por
   * el mismo criterio de rack que la cola (`MISMO_RACK`), no de cortar su etiqueta. ⛔ Sin cantidades: dónde, nunca cuánto.
   */
  private async lugaresDelProducto(trx: Knex.Transaction, countId: string, itemId: string, productId: string | null, warehouseId: string | null): Promise<LugarLeido13[]> {
    return (
      await trx.raw(
        `WITH lugares AS (
           SELECT l.bin_id, l.aisle_id, 'anotado' AS por
             FROM commercial.inventory_count_scan_log l
            WHERE l.count_id = ? AND l.item_id = ? AND l.slot = 'count_1' AND l.aisle_id IS NOT NULL
           UNION
           SELECT h.bin_id, h.aisle_id, 'barrido'
             FROM commercial.inventory_count_recounts h
            WHERE h.count_id = ? AND h.item_id = ? AND h.list = 'barrido_hallazgo' AND h.status = 'hecha' AND h.aisle_id IS NOT NULL
           UNION
           SELECT v.bin_id, NULL, 'mapa'
             FROM commercial.v_product_bin_location v
            WHERE v.warehouse_id = ? AND v.product_id = ?
         )
         SELECT x.por, x.bin_id, COALESCE(x.aisle_id, rk.id) AS aisle_id,
                COALESCE(ra.code, rk.code) AS anaquel, b.code AS ubicacion, b.nivel,
                COALESCE(b.zona, rb.zona) AS zona, COALESCE(b.pick_sequence, rb.pick_sequence) AS orden
           FROM lugares x
           LEFT JOIN commercial.warehouse_bins b ON b.id = x.bin_id
           LEFT JOIN commercial.warehouse_bins rb ON rb.id = x.aisle_id
           LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = x.aisle_id
           LEFT JOIN LATERAL (
                  SELECT v.id, v.code
                    FROM commercial.warehouse_bins r
                    JOIN commercial.v_warehouse_racks v ON v.id = r.id
                   WHERE x.aisle_id IS NULL AND b.id IS NOT NULL AND ${MISMO_RACK}
                   LIMIT 1) rk ON true`,
        [countId, itemId, countId, itemId, warehouseId, productId],
      )
    ).rows as LugarLeido13[];
  }
}

/**
 * `[ICR.13+13.E9]` Los excluidos de una fila de tarea (`excluded_user_ids uuid[]`). El driver lo entrega como lista;
 * si llegara como el texto de Postgres (`{a,b}`), se lee igual. Nada = nadie excluido.
 */
export function excluidosDeLaFila(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x).toLowerCase());
  if (typeof v === 'string' && v.startsWith('{') && v.endsWith('}'))
    return v
      .slice(1, -1)
      .split(',')
      .map((x) => x.trim().replace(/^"|"$/g, '').toLowerCase())
      .filter((x) => x && x !== 'null');
  return [];
}

/**
 * ⭐ `[ICR.13+13.E12]` Una fila de lugar, como sale de la base: dónde se anotó, dónde lo vio un barrido, dónde lo tiene
 * el mapa, o dónde manda la tarea. `orden` es el `pick_sequence` de la ubicación (o del anaquel).
 */
export interface LugarLeido13 {
  por: Parada13['por'];
  bin_id: string | null;
  aisle_id: string | null;
  anaquel: string | null;
  ubicacion: string | null;
  nivel: number | string | null;
  zona: string | null;
  orden: number | string | null;
}

const PRIORIDAD_DEL_LUGAR: Record<Parada13['por'], number> = { tarea: 0, anotado: 1, barrido: 2, mapa: 3 };

/**
 * ⭐ `[ICR.13+13.E12]` Las paradas, sin repetir y en el orden del recorrido (`pick_sequence`, lo que no lo trae al
 * final, y entre iguales por la etiqueta con su número). Puro, para probarlo sin base.
 *  · Una ubicación que sale de dos fuentes (anotado y mapa) es UNA parada; se queda con la razón más fuerte.
 *  · Un anaquel entero (una captura vieja sin nivel) no se repite si ya hay una parada en un nivel de ese anaquel.
 */
export function paradasEnOrden(filas: readonly LugarLeido13[]): Parada13[] {
  const porLlave = new Map<string, LugarLeido13>();
  for (const f of filas) {
    if (!f.bin_id && !f.aisle_id && !f.anaquel && !f.ubicacion) continue;
    const k = f.bin_id ? `n:${f.bin_id}` : `a:${f.aisle_id ?? f.anaquel}`;
    const ya = porLlave.get(k);
    if (!ya || PRIORIDAD_DEL_LUGAR[f.por] < PRIORIDAD_DEL_LUGAR[ya.por]) porLlave.set(k, f);
  }
  const conNivel = new Set([...porLlave.values()].filter((f) => f.bin_id && f.aisle_id).map((f) => f.aisle_id));
  const num = (v: number | string | null): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const etiqueta = (f: LugarLeido13) => `${f.anaquel ?? ''}|${f.ubicacion ?? ''}`;
  return [...porLlave.values()]
    .filter((f) => f.bin_id || !conNivel.has(f.aisle_id))
    .sort((x, y) => {
      const ox = num(x.orden);
      const oy = num(y.orden);
      if (ox !== oy) return ox === null ? 1 : oy === null ? -1 : ox - oy;
      return etiqueta(x).localeCompare(etiqueta(y), 'es', { numeric: true }) || (num(x.nivel) ?? 0) - (num(y.nivel) ?? 0);
    })
    .map((f) => ({ anaquel: f.anaquel, nivel: num(f.nivel), ubicacion: f.bin_id ? f.ubicacion : null, zona: f.zona, por: f.por }));
}

/**
 * ⭐ `[ICR.R2d]` La forma de «No hay» en un recuento: `none_found` es sí o no; con sí, sin número distinto de 0, sin
 * unidad que convertir y nunca en el barrido (ahí se dice nivel por nivel lo que se vio). `true` = es «No hay». Pura.
 */
export function formaDeNoHayEnRecuento(dto: HacerRecuento13Dto, tipo: string): boolean {
  if (dto.none_found == null || dto.none_found === false) return false;
  if (dto.none_found !== true) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'NO_HAY_INVALIDO', message: 'none_found es sí o no.' });
  if (tipo === 'barrido') throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'NO_HAY_EN_BARRIDO', message: 'En el barrido se anota nivel por nivel lo que se vio.' });
  const otro = [dto.cantidad, dto.encontrado].find((v) => v != null && v !== 0);
  if (otro != null || dto.vistos != null)
    throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'NO_HAY_CON_CANTIDAD', message: '«No hay» va sin cantidad (o con 0).' });
  return true;
}

/** `[ICR.RP.1]` Dónde hizo esta persona su último recuento, para no cruzarla de pasillo sin razón. `null` = ninguno todavía. */
function ultimoLugar(tareas: readonly FilaDeTarea[], uid: string, lugarDe: (f: FilaDeTarea) => LugarDeTarea): LugarDeTarea | null {
  let ultima: FilaDeTarea | null = null;
  for (const f of tareas)
    if (f.status === 'hecha' && f.recounted_by === uid && f.recounted_at && (!ultima || ms(f.recounted_at) > ms(ultima.recounted_at!))) ultima = f;
  return ultima ? lugarDe(ultima) : null;
}

/** Un número que el modelo validará (entero ≥ 0); aquí sólo que venga. */
function numero(v: unknown, campo: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new BadRequestException(`${campo}: falta el número (un entero, de 0 en adelante)`);
  return v;
}

/** Por qué ninguna de las pendientes es para esta persona, en palabras. */
export function motivoSinTareas(pendientes: number, rechazos: Record<string, number>, esSupervisor = false): string {
  if (!pendientes) return 'No hay recuentos pendientes.';
  // `[ICR.13+13.E9]` Al contador que sigue contando se le dice sólo eso: lo demás le tocará al terminar.
  if (rechazos['CONTADOR_SIGUE_CONTANDO']) return MENSAJES['CONTADOR_SIGUE_CONTANDO'];
  if (rechazos['ANAQUEL_OCUPADO']) return MENSAJES['ANAQUEL_OCUPADO'];
  // `[ICR.13+13.SIM]` El supervisor del folio sólo hace terceros conteos: si lo único que queda son recuentos de los
  // recontadores, se le dice eso, no «no eres recontador» (simulacro del 7-dic: parecía que no tenía permiso).
  const codigos = Object.keys(rechazos);
  if (esSupervisor && codigos.length && codigos.every((c) => c === 'NO_ES_RECONTADOR' || c === 'EL_MODELO_NO_LA_PIDE') && rechazos['NO_ES_RECONTADOR'])
    return 'No hay terceros conteos pendientes. Los demás recuentos los hacen los recontadores.';
  const partes = Object.entries(rechazos)
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `${n}: ${(MENSAJES[c] ?? c).replace(/\.$/, '').replace(/^./, (x) => x.toLowerCase())}`);
  return `Quedan ${pendientes} recuento(s) y ninguno puede ser tuyo (${partes.join('; ')}).`;
}

// ── `[EA-C2]` El acta del panel, legible ────────────────────────────────────────────────────────────────────────
// El modelo arma el detalle de las condiciones 1 y 4 con los identificadores de anaquel y de persona (y así lo usa el
// cierre). Al supervisor se le muestra el anaquel por su código y la persona por su nombre: es lo que tiene que leer
// para saber qué detiene el acta. Lo que no tiene nombre se dice; una lista larga dice cuántos son.
const UUID_EN_TEXTO = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ES_UUID = new RegExp(UUID_EN_TEXTO.source, 'i');
const ACTA_LISTA = /^(abiertos|sin veredicto de muestra): (.+)$/;
const ACTA_MAXIMO = 6;

/** Los identificadores que traen los detalles del acta, sin repetir. */
/** `[ICR.13+13.O15]` Lo que el modelo dice de cada producto al cierre: la misma lectura que el panel (y que el rastrillo). */
export function lecturasDelModelo(folio: Folio1313): Map<string, LecturaDelModelo> {
  const pend = new Map<string, string[]>();
  for (const t of folio.pendientes()) if (t.sku) pend.set(t.sku, [...(pend.get(t.sku) ?? []), t.tipo]);
  const out = new Map<string, LecturaDelModelo>();
  for (const sku of folio.productos()) {
    const r = folio.resolucion(sku);
    out.set(sku, { cajon: folio.cajon(sku), por: r?.por ?? null, contado: folio.contado(sku), final: folio.final(sku), pendientes: pend.get(sku) ?? [] });
  }
  return out;
}

/**
 * `[ICR.13+13.O15]` Si quien pregunta puede cerrar el folio con su ajuste, y por qué no. Pura: la usan `estado` y la
 * prueba. Cierra Dirección o quien concilia inventarios (`RECONCILIAR`), con el acta firmada.
 */
export function estadoDelCierre(status: string, esPrueba: boolean, tieneClave: boolean): Cierre13Estado {
  if (status === 'reconciled') return { cerrado: true, puede_cerrar: false, motivo: null };
  const motivo = status !== 'ready_to_reconcile'
    ? 'Primero se firma el acta.'
    : esPrueba
      ? 'Un folio de prueba no se cierra: se cancela.'
      : !tieneClave
        ? 'El folio lo cierra Dirección o quien concilia inventarios.'
        : null;
  return { cerrado: false, puede_cerrar: motivo === null, motivo };
}

export function idsDelActa(acta: EstadoActa): string[] {
  return [...new Set(acta.condiciones.flatMap((c) => c.detalle.match(UUID_EN_TEXTO) ?? []))];
}

/** El acta con cada identificador cambiado por su código o nombre, en orden alfabético. No toca el acta que recibe. */
export function actaLegible(acta: EstadoActa, nombres: ReadonlyMap<string, string | null>): EstadoActa {
  const condiciones = acta.condiciones.map((c) => {
    const m = ACTA_LISTA.exec(c.detalle);
    if (!m || !ES_UUID.test(m[2])) return { ...c };
    const falta = m[1] === 'abiertos' ? '(sin código)' : '(sin nombre)';
    const nombresDe = m[2].split(', ').map((id) => nombres.get(id) || falta).sort((x, y) => x.localeCompare(y, 'es', { numeric: true }));
    const visibles = nombresDe.slice(0, ACTA_MAXIMO).join(', ');
    const resto = nombresDe.length - ACTA_MAXIMO;
    const detalle = resto > 0 ? `${m[1]} (${nombresDe.length}): ${visibles} y ${resto} más` : `${m[1]}: ${visibles}`;
    return { ...c, detalle };
  });
  return { ...acta, condiciones };
}
