/**
 * ⭐⭐ `[ICR.Z1.C]` + `[ICR.Z1.12]` — **La compuerta del cuadre a cero**, como primitivo puro.
 *
 * Contesta la pregunta de la mesa de control (F4 del anexo de la capa 4):
 * **«¿Qué falta para poder aplicar el cero?»**. Recibe lo que se leyó de la base (lo arma
 * `compuerta.sql.ts`) y devuelve `puede_aplicar_cero` más una entrada por condición, con su cifra,
 * su lista acotada de lo que falta y el texto literal para la pantalla.
 *
 * ── Las cinco condiciones (plan `FASE_ICR_PLAN_CUADRE_A_CERO.md`, etapa 5 y §17) ──────────────
 *  1. **Ubicaciones cerradas** — 100 % de las ubicaciones del mapa cerradas. ⛔ Una ubicación
 *     cerrada sin una sola captura NO cuenta: sólo vale si se cerró **vacía a propósito**.
 *     No capturar no es cero (regla madre del conteo).
 *  2. **Pasan a cero recontados** — cada producto con existencia > 0 en la foto del corte y sin
 *     captura (o capturado en 0) se recuenta por **persona distinta de quien lo contó**. Y, en la
 *     MISMA condición, la lista de `[ICR.Z1.12]` «faltó en una de sus ubicaciones» (ver abajo).
 *  3. **Sobrantes revisados** — cada producto con foto ≤ 0 y captura > 0 tiene su revisión.
 *  4. **Fuera de recorrido declarado** — tránsito, camionetas de ruta y mercancía de terceros,
 *     cada uno declarado (aunque sea «no hay»).
 *  5. **Muestra por zona aprobada** — cada zona del mapa con su muestra en dos sentidos aprobada
 *     (`ICR.UI.7`). Una zona que falla se recuenta entera, por otro equipo.
 *
 * ── `[ICR.Z1.12]` va DENTRO de la condición 2, como segunda lista, y por qué ──────────────────
 * «Faltó en una de sus ubicaciones» = un producto asignado a una ubicación que se cerró SIN
 * capturarlo, con diferencia negativa (contado < foto) → se recuenta EN ESA ubicación. Se decidió
 * meterla en la condición 2 y no hacer una sexta condición porque:
 *  · **Pide el mismo acto**: un recuento dirigido por persona distinta (la misma tarea P1-rec, el
 *    mismo reparto automático, el mismo estado «encontrado / no está»). Una sexta condición le
 *    pondría a la mesa dos casillas para una sola cola de trabajo.
 *  · **Protege lo mismo**: que el cero no borre mercancía que existe. «Pasa a cero» es el producto
 *    entero que se va a borrar; Z1.12 es el pedazo de un producto (su bodega, su otra repisa) que
 *    se va a borrar en silencio. Para quien decide, los dos son «recuentos antes del cero».
 *  · **No cambia el titular** de F4 («N de 5»), que es lo que la capa 4 y el §17 fijaron.
 * Se conserva el grano distinto: la lista de Z1.12 es por (producto × ubicación), y cada renglón
 * lleva `lista` para que la pantalla los distinga y el recuento sepa ADÓNDE ir.
 *
 * ── Lo no medido se DECLARA (regla 11, `ICR.UI.3`) ───────────────────────────────────────────
 *  · Una lectura fallida, vieja (más de `vigencia_seg`, 60 s por defecto) o sin hora **nunca** da
 *    `puede_aplicar_cero: true`, y una condición no medida **nunca** se pinta como cumplida.
 *  · Cada pieza de la entrada es `Medicion<T>`: `{ medido: false, motivo }` cuando el modelo de
 *    hoy no la tiene. Eso apaga su condición con estado `'no_medida'` y el motivo dicho.
 *  · Una lista vacía sólo cumple si su universo se MIDIÓ y no está vacío por defecto: un folio sin
 *    renglones es «no hay foto», no «nada que recontar» (un cero redondo se audita).
 *
 * Función pura: no lee reloj ni base. La hora la da quien llama (`opciones.ahora`).
 */

// `[ICR.Z1.17]` Los textos del bloqueo «productos sin nombre» (una sola redacción, puros).
import { BLOQUEO_SIN_NOMBRE_NO_MEDIDO, bloqueoSinNombre } from '../sin-nombre/sin-nombre';

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Entrada
// ═══════════════════════════════════════════════════════════════════════════════════════════

/** Una pieza de la entrada: o se midió, o se dice por qué no. Nunca un valor por defecto. */
export type Medicion<T> = { medido: true; datos: T } | { medido: false; motivo: string };

/** El folio sobre el que se evalúa. */
export interface FolioDeLaCompuerta {
  id: string;
  folio: string;
  /** `full` = total (el único al que aplica el cuadre a cero, principio 4 del §14.1). */
  tipo: string;
  status: string;
  warehouse_id: string;
}

/** Cómo está una ubicación del mapa en este folio. */
export type EstadoDeUbicacion = 'nunca_entregada' | 'libre' | 'tomada' | 'cerrada';

/** Una ubicación del mapa (hoy, un rack de `v_warehouse_racks`: es lo que se cierra). */
export interface UbicacionDelMapa {
  id: string;
  codigo: string;
  /** `T` tienda · `B` bodega · `null` sin zona. Es la «zona» de la muestra. */
  zona: string | null;
  /** Orden de recorrido (`walk_sequence`); `null` va al final. */
  orden: number | null;
  estado: EstadoDeUbicacion;
  /** Nombre de quien la tiene (sólo si `tomada`). */
  tomada_por: string | null;
  tomada_desde: string | null;
  /** Productos distintos con captura viva > 0 en esta ubicación (todas las vueltas). */
  productos_capturados: number;
  /**
   * `true` = se cerró vacía A PROPÓSITO · `false` = se declaró que no lo está · `null` = el modelo
   * no lo sabe (hoy, siempre: la pieza no existe). Sólo importa si se cerró sin capturas.
   */
  vacia_a_proposito: boolean | null;
  /**
   * `[ICR.Z1.2]` Se cerró «vacía» en una vuelta que SÍ tiene capturas vivas: el cierre contradice
   * lo capturado (la cola no lo impide con candado). Mientras exista, la ubicación NO cuenta como
   * cerrada — ni por sus capturas ni por el «vacía» — y se dice. Ausente/`null` = sin contradicción.
   */
  contradiccion?: string | null;
  /**
   * ⭐ `[ICR.Z1.3]` (integración) Los niveles de esta ubicación que NO están cubiertos en la vuelta que
   * se evalúa: cubierto = captura viva en ese nivel, o un «lo cuenta otro» en ese nivel, o declarado
   * vacío (`inventory_count_level_state.empty`). Si la ubicación se cerró vacía a propósito, todos
   * cuentan. `undefined` = el modelo no tiene niveles (sin la migración 20261202005143) o la ubicación
   * no tiene niveles: rige la regla de siempre. `[]` = todos cubiertos.
   */
  niveles_sin_cubrir?: string[];
  /**
   * ⛔ `[ICR.Z1.3]` Productos que la cola dejó «para otra persona» en esta ubicación y vuelta, y que
   * nadie ha contado todavía (`contado_por_otro = false`). Mientras haya uno, la ubicación no está
   * cerrada: ese producto no tiene conteo en esta vuelta.
   */
  lo_cuenta_otro?: { item_id: string; product_id: string | null; producto: string; nivel: string | null; dejado_por: string | null }[];
}

/** El mapa: el universo de la condición 1. */
export interface MapaDeLaCompuerta {
  ubicaciones: UbicacionDelMapa[];
  /** El montón «sin rack» de la cola: no es del mapa, pero abierto también bloquea. `null` = no existe. */
  sin_rack: { estado: EstadoDeUbicacion; tomada_por: string | null } | null;
  /** Cuándo se aprobó (congeló) el mapa. `null` = no hay mapa congelado (hoy: F2 no existe). */
  congelado_en: string | null;
  /** Ubicaciones activas SIN rack (carretas, espera, legado): fuera del universo, se declaran. */
  fuera_del_universo: number;
  /** `[ICR.Z.PRUEBA]` `true` = folio de prueba: el universo son sólo los anaqueles elegidos. */
  solo_prueba?: boolean;
}

/** Una ubicación conocida de un producto (por su asignación) y si se le capturó ahí. */
export interface UbicacionDelProducto {
  ubicacion_id: string;
  codigo: string;
  /** Hay una captura viva > 0 de ESTE producto en ESTA ubicación. */
  capturado_aqui: boolean;
}

/** Un renglón del folio con lo que la compuerta necesita saber. ⛔ Sin cantidades hacia la pantalla. */
export interface ProductoDeLaFoto {
  product_id: string;
  item_id: string;
  sku: string | null;
  nombre: string | null;
  /** Existencia en la foto del corte (unidad nativa). `null` = sin foto: no se puede clasificar. */
  foto: number | null;
  /** Lo contado hoy (unidad nativa). `null` = nadie lo capturó. */
  contado: number | null;
  /** Quiénes «lo contaron»: autores de sus capturas + quienes tuvieron los racks donde vive. */
  contaron: string[];
  /** Se vendió después del último inventario físico. `null` = no se pudo medir. */
  vendio_desde_ultimo_conteo: boolean | null;
  /** Sólo para ORDENAR la lista (nunca se publica). `null` = sin costo, va al final de su grupo. */
  valor: number | null;
  ubicaciones: UbicacionDelProducto[];
}

/** Un recuento dirigido. `ubicacion_id: null` = se buscó en toda la tienda. */
export interface Recuento {
  product_id: string;
  ubicacion_id: string | null;
  por: string;
  resultado: 'encontrado' | 'no_esta';
  en: string;
}

/** La revisión de un sobrante (alguien fue y confirmó o corrigió). */
export interface RevisionDeSobrante {
  product_id: string;
  por: string;
  en: string;
}

export type TipoFueraDeRecorrido = 'transito' | 'camionetas' | 'terceros';

/** La declaración de lo que está fuera del recorrido (puede ser «no hay», con nota). */
export interface DeclaracionFueraDeRecorrido {
  tipo: TipoFueraDeRecorrido;
  declarado_por: string;
  en: string;
  nota: string;
  /** Folios o documentos que la respaldan («T-1180»…). Vacío si es «no hay». */
  evidencia: string[];
}

/** El resultado de la muestra en dos sentidos de una zona. */
export interface ResultadoDeMuestra {
  zona: string;
  resultado: 'aprobada' | 'fallo' | 'pendiente';
  revisadas: number;
  de: number;
}

/** Cómo salió la lectura. Una lectura fallida apaga la compuerta entera. */
export type Lectura = { ok: true; leida_en: string } | { ok: false; error: string; leida_en: string | null };

export interface EntradaCompuerta {
  lectura: Lectura;
  folio: FolioDeLaCompuerta | null;
  mapa: Medicion<MapaDeLaCompuerta>;
  productos: Medicion<ProductoDeLaFoto[]>;
  recuentos: Medicion<Recuento[]>;
  revisiones_de_sobrante: Medicion<RevisionDeSobrante[]>;
  fuera_de_recorrido: Medicion<DeclaracionFueraDeRecorrido[]>;
  muestra_por_zona: Medicion<ResultadoDeMuestra[]>;
  /**
   * ⭐ `[ICR.Z1.17]` Escaneos con código desconocido que nadie ha identificado, en TODO el folio.
   * Más de cero bloquea la firma; no medido también (lo que no se anota con su producto pasa a cero).
   * Opcional sólo por los llamadores viejos: `leerCompuertaConDetalle` siempre lo trae.
   */
  sin_nombre?: Medicion<number>;
}

export interface OpcionesCompuerta {
  /** La hora contra la que se juzga la frescura. Default: `new Date()` (único reloj, y es de quien llama). */
  ahora?: Date;
  /** Segundos que vale una lectura (`staleAfterSec` de F4). Default 60. */
  vigencia_seg?: number;
  /** Renglones por lista (F4 muestra 25). Default 25. */
  limite?: number;
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Salida
// ═══════════════════════════════════════════════════════════════════════════════════════════

export type ClaveDeCondicion =
  | 'ubicaciones_cerradas'
  | 'pasan_a_cero_recontados'
  | 'sobrantes_revisados'
  | 'fuera_de_recorrido'
  | 'muestra_por_zona';

export type EstadoDeCondicion = 'cumplida' | 'falta' | 'no_medida';

/** Un renglón de la lista de lo que falta. Sin cantidades: la mesa no las necesita (F4 §1.1). */
export interface Pendiente {
  /** Llave estable (ubicación, producto, `producto:ubicación`, tipo, zona). */
  clave: string;
  rotulo: string;
  detalle: string;
  estado: string;
  /** Sólo condición 2: de qué lista sale. */
  lista?: 'pasan_a_cero' | 'falto_en_una_ubicacion' | 'negativo_sin_contar';
  product_id?: string;
  ubicacion_id?: string;
  vendio_desde_ultimo_conteo?: boolean | null;
  ubicaciones_posibles?: number;
  /** `[ICR.Z1.3]` Sólo «lo cuenta otro»: el renglón, para asignarle quién lo cuenta. */
  item_id?: string;
}

export interface ListaAcotada<T> {
  total: number;
  mostrados: number;
  items: T[];
}

export interface CondicionEvaluada {
  numero: 1 | 2 | 3 | 4 | 5;
  clave: ClaveDeCondicion;
  /** Texto literal del nombre («Ubicaciones cerradas»). */
  nombre: string;
  estado: EstadoDeCondicion;
  cumplida: boolean;
  /** «Hecho» · «Falta» · «Sin medir». */
  estado_texto: string;
  cifra: { hechas: number | null; de: number | null; texto: string };
  /** El universo, dicho («De las 56 ubicaciones del mapa…»). */
  universo: string;
  faltan: ListaAcotada<Pendiente>;
  /** La frase para la pantalla, tal cual. */
  texto: string;
  /** El trabajo que falta, corto, para el veredicto («2 ubicaciones abiertas»). `null` si cumplida. */
  trabajo: string | null;
  /** Por qué no se pudo medir (vacío si se midió). */
  no_medido: string[];
}

export interface ResultadoCompuerta {
  puede_aplicar_cero: boolean;
  veredicto: { cumplidas: number; de: 5; titular: string; texto: string };
  frescura: { estado: 'fresca' | 'vieja' | 'fallida'; edad_seg: number | null; texto: string };
  /** Lo que apaga la compuerta antes de mirar las condiciones (lectura, frescura, tipo de folio). */
  bloqueos: string[];
  condiciones: CondicionEvaluada[];
  /**
   * ⭐ `[ICR.Z1.25]` Las condiciones INFORMATIVAS que no se cumplieron (o no se midieron) al momento de
   * leer: no impiden firmar, pero se DECLARAN (regla 11) y quedan escritas en el acta.
   */
  pendientes_informativos: string[];
}

/**
 * ⭐⭐ `[ICR.Z1.25]` Edgar, prueba de campo 2-dic: *«agilicemos el proceso, hoy ni siquiera se puede
 * cerrar un folio porque los pasos del supervisor o no se pueden completar o son complejos»*.
 * Para firmar el acta BLOQUEAN sólo: los anaqueles cerrados (`ubicaciones`) y lo anotado sin nombre
 * (en `bloqueos`). Recuentos, sobrantes, fuera de recorrido y muestra pasan a INFORMATIVAS: se
 * calculan y se muestran con su estado, no frenan, y lo que quedó sin hacer se declara en el acta.
 */
export const CONDICIONES_QUE_BLOQUEAN: readonly ClaveDeCondicion[] = ['ubicaciones_cerradas'];

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Textos (los literales de F4; un solo lugar)
// ═══════════════════════════════════════════════════════════════════════════════════════════

export const NOMBRES: Readonly<Record<ClaveDeCondicion, string>> = {
  ubicaciones_cerradas: 'Ubicaciones cerradas',
  pasan_a_cero_recontados: 'Pasan a cero recontados',
  sobrantes_revisados: 'Sobrantes revisados',
  fuera_de_recorrido: 'Fuera de recorrido declarado',
  muestra_por_zona: 'Muestra por zona aprobada',
};

const ESTADO_TEXTO: Readonly<Record<EstadoDeCondicion, string>> = {
  cumplida: 'Hecho',
  falta: 'Falta',
  no_medida: 'Sin medir',
};

const TIPOS_FUERA: readonly TipoFueraDeRecorrido[] = ['transito', 'camionetas', 'terceros'];
const ROTULO_FUERA: Readonly<Record<TipoFueraDeRecorrido, string>> = {
  transito: 'Tránsito',
  camionetas: 'Camionetas de ruta',
  terceros: 'Mercancía de terceros',
};

const ROTULO_ZONA = (z: string): string => (z === 'T' ? 'Tienda' : z === 'B' ? 'Bodega' : z === '-' ? 'Sin zona' : z);

/** «1 ubicación» / «2 ubicaciones». */
function plural(n: number, uno: string, varios: string): string {
  return `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;
}

/** «Falta 1 ubicación abierta» · «Faltan 2 …» · «Faltan 1 … y 3 …». */
function faltan(trabajo: string): string {
  const uno = /^1 /.test(trabajo) && !trabajo.includes(' y ') && !trabajo.includes(', ');
  return `${uno ? 'Falta' : 'Faltan'} ${trabajo}`;
}

function edadTexto(seg: number): string {
  if (seg < 60) return `hace ${Math.max(0, Math.round(seg))} s`;
  const min = Math.round(seg / 60);
  return `hace ${min} min`;
}

function acotar<T>(items: T[], limite: number): ListaAcotada<T> {
  const lim = Math.max(0, Math.floor(limite));
  return { total: items.length, mostrados: Math.min(lim, items.length), items: items.slice(0, lim) };
}

function noMedida(
  numero: CondicionEvaluada['numero'],
  clave: ClaveDeCondicion,
  motivos: string[],
  universo = '—',
): CondicionEvaluada {
  return {
    numero,
    clave,
    nombre: NOMBRES[clave],
    estado: 'no_medida',
    cumplida: false,
    estado_texto: ESTADO_TEXTO.no_medida,
    cifra: { hechas: null, de: null, texto: '—' },
    universo,
    faltan: { total: 0, mostrados: 0, items: [] },
    texto: `No se pudo medir: ${motivos.join(' · ')}`,
    trabajo: null,
    no_medido: motivos,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Orden de las listas de productos (§17, ICR.UI.5): primero lo que SÍ se vendió, luego por valor
// ═══════════════════════════════════════════════════════════════════════════════════════════

/** Se vendió → primero (estuvo en la tienda hace poco); no se sabe → en medio; no se vendió → al final. */
function rangoVenta(v: boolean | null | undefined): number {
  return v === true ? 0 : v === false ? 2 : 1;
}

export function compararPrioridad(a: ProductoDeLaFoto, b: ProductoDeLaFoto): number {
  const r = rangoVenta(a.vendio_desde_ultimo_conteo) - rangoVenta(b.vendio_desde_ultimo_conteo);
  if (r !== 0) return r;
  const va = a.valor;
  const vb = b.valor;
  if (va !== vb) {
    if (va === null) return 1;
    if (vb === null) return -1;
    if (vb !== va) return vb - va;
  }
  return (a.nombre ?? a.sku ?? a.product_id).localeCompare(b.nombre ?? b.sku ?? b.product_id, 'es');
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Condición 1 · Ubicaciones cerradas
// ═══════════════════════════════════════════════════════════════════════════════════════════

/**
 * Una ubicación cerrada POR SÍ MISMA: se cerró vacía a propósito, o con todos sus niveles cubiertos
 * (`[ICR.Z1.3]`), o —sin niveles en el modelo— con capturas. Sin contar «lo cuenta otro».
 */
function cerradaPorSiMisma(u: UbicacionDelMapa): boolean {
  if (u.contradiccion) return false;
  if (u.estado !== 'cerrada') return false;
  if (u.vacia_a_proposito === true) return true;
  if (u.niveles_sin_cubrir !== undefined) return u.niveles_sin_cubrir.length === 0;
  return u.productos_capturados > 0;
}

/** Una ubicación cuenta como cerrada si lo está por sí misma y no le queda un «lo cuenta otro» sin contar. */
export function ubicacionCuentaComoCerrada(u: UbicacionDelMapa): boolean {
  return cerradaPorSiMisma(u) && !(u.lo_cuenta_otro?.length);
}

function condicionUbicaciones(mapa: Medicion<MapaDeLaCompuerta>, limite: number): CondicionEvaluada {
  if (!mapa.medido) return noMedida(1, 'ubicaciones_cerradas', [mapa.motivo]);
  const m = mapa.datos;
  const total = m.ubicaciones.length;
  const universoBase = m.solo_prueba
    ? `De ${plural(total, 'anaquel elegido', 'anaqueles elegidos')} para este folio de PRUEBA (el resto del mapa no es de este folio).`
    : m.congelado_en
      ? `De las ${plural(total, 'ubicación', 'ubicaciones')} del mapa aprobado el ${m.congelado_en}.`
      : `De las ${plural(total, 'ubicación', 'ubicaciones')} del mapa vigente (todavía no hay mapa aprobado).`;
  const vaciasAProposito = m.ubicaciones.filter((u) => u.estado === 'cerrada' && u.productos_capturados === 0 && u.vacia_a_proposito === true).length;
  const universo =
    universoBase +
    (vaciasAProposito ? ` ${plural(vaciasAProposito, 'se cerró vacía', 'se cerraron vacías')} a propósito.` : '') +
    (m.fuera_del_universo ? ` ${plural(m.fuera_del_universo, 'ubicación sin rack (carreta, espera) queda', 'ubicaciones sin rack (carretas, espera) quedan')} fuera.` : '');

  // ⛔ Un mapa vacío no es «todo cerrado»: no hay universo contra el cual decir cobertura.
  if (total === 0) {
    return noMedida(1, 'ubicaciones_cerradas', ['el almacén no tiene ubicaciones en el mapa: no hay contra qué medir la cobertura'], universo);
  }

  const orden = (u: UbicacionDelMapa): number =>
    u.estado === 'nunca_entregada' ? 0 : u.estado === 'tomada' ? 1 : u.estado === 'libre' ? 2 : 3;
  const pendientes = m.ubicaciones
    .filter((u) => !cerradaPorSiMisma(u))
    .sort((a, b) => orden(a) - orden(b) || (a.orden ?? Number.MAX_SAFE_INTEGER) - (b.orden ?? Number.MAX_SAFE_INTEGER) || a.codigo.localeCompare(b.codigo))
    .map((u): Pendiente => {
      let estado: string;
      let detalle: string;
      if (u.estado === 'nunca_entregada') {
        estado = 'nunca_entregada';
        detalle = 'Nunca entregada: no entró a la cola del conteo.';
      } else if (u.estado === 'tomada') {
        estado = 'abierta';
        detalle = `Abierta · la tiene ${u.tomada_por ?? 'alguien sin nombre'}${u.tomada_desde ? ` desde ${u.tomada_desde}` : ''}.`;
      } else if (u.estado === 'libre') {
        estado = 'abierta';
        detalle = 'Abierta · nadie la ha tomado.';
      } else if (u.contradiccion) {
        estado = 'contradiccion';
        detalle = u.contradiccion;
      } else if (u.niveles_sin_cubrir?.length) {
        estado = 'niveles_sin_cubrir';
        detalle = `Niveles sin contar ni declarar vacíos en esta vuelta: ${u.niveles_sin_cubrir.join(', ')}.`;
      } else if (u.vacia_a_proposito === false) {
        estado = 'cerrada_sin_capturas';
        detalle = 'Se cerró sin capturar nada y se declaró que no está vacía: hay que contarla.';
      } else {
        estado = 'cerrada_sin_capturas';
        detalle =
          u.vacia_a_proposito === null
            ? 'Se cerró sin capturar nada. No capturar no es cero: si está vacía, ciérrala vacía a propósito; si no, cuéntala.'
            : 'Se cerró sin capturar nada.';
      }
      return { clave: u.id, rotulo: u.codigo, detalle, estado, ubicacion_id: u.id };
    });

  // ⛔ `[ICR.Z1.3]` «Lo cuenta otro» sin contar: un pendiente por producto, en su ubicación.
  for (const u of m.ubicaciones)
    for (const o of u.lo_cuenta_otro ?? [])
      pendientes.push({
        clave: `otro:${o.item_id}:${u.id}`,
        rotulo: o.producto,
        detalle: `En ${u.codigo}${o.nivel ? ` (nivel ${o.nivel})` : ''}: lo dejó ${o.dejado_por ?? 'un contador'} para otra persona y nadie lo ha contado en esta vuelta.`,
        estado: 'lo_cuenta_otro',
        ubicacion_id: u.id,
        item_id: o.item_id,
        ...(o.product_id ? { product_id: o.product_id } : {}),
      });

  const sinRackAbierto = m.sin_rack && m.sin_rack.estado !== 'cerrada';
  if (sinRackAbierto && m.sin_rack) {
    pendientes.push({
      clave: 'sin-rack',
      rotulo: 'Sin rack',
      detalle: `El montón «sin rack» sigue abierto${m.sin_rack.tomada_por ? ` · lo tiene ${m.sin_rack.tomada_por}` : ''}.`,
      estado: 'abierta',
    });
  }

  // Las cerradas se cuentan por UBICACIÓN (una ubicación puede tener varios «lo cuenta otro»).
  const cerradas = m.ubicaciones.filter(ubicacionCuentaComoCerrada).length;
  const cumplida = pendientes.length === 0;
  // ⛔ (integración, 2-dic) La cifra y el texto cuentan el MISMO universo: el montón «sin rack» no es
  // del mapa (no cambia el «de N»), así que tampoco se suma a «N ubicaciones abiertas» — se nombra
  // aparte. Antes el texto decía «8 abiertas» junto a la cifra «0 de 7».
  const abiertas = pendientes.filter((p) => p.clave !== 'sin-rack' && (p.estado === 'abierta' || p.estado === 'nunca_entregada')).length;
  const sinCapturas = pendientes.filter((p) => p.estado === 'cerrada_sin_capturas').length;
  const contradichas = pendientes.filter((p) => p.estado === 'contradiccion').length;
  const nivelesSinCubrir = pendientes.filter((p) => p.estado === 'niveles_sin_cubrir').length;
  const otros = pendientes.filter((p) => p.estado === 'lo_cuenta_otro').length;
  const partes: string[] = [];
  if (abiertas) partes.push(plural(abiertas, 'ubicación abierta', 'ubicaciones abiertas'));
  if (sinRackAbierto) partes.push('el montón «sin rack» abierto');
  if (nivelesSinCubrir) partes.push(plural(nivelesSinCubrir, 'ubicación con niveles sin contar ni declarar vacíos', 'ubicaciones con niveles sin contar ni declarar vacíos'));
  if (otros) partes.push(plural(otros, 'producto que dejaron para otra persona sin contar', 'productos que dejaron para otra persona sin contar'));
  if (sinCapturas) partes.push(plural(sinCapturas, 'ubicación cerrada sin capturas', 'ubicaciones cerradas sin capturas'));
  if (contradichas) partes.push(plural(contradichas, 'ubicación cerrada vacía con capturas', 'ubicaciones cerradas vacías con capturas'));
  const trabajo = cumplida ? null : partes.join(' y ');
  return {
    numero: 1,
    clave: 'ubicaciones_cerradas',
    nombre: NOMBRES.ubicaciones_cerradas,
    estado: cumplida ? 'cumplida' : 'falta',
    cumplida,
    estado_texto: ESTADO_TEXTO[cumplida ? 'cumplida' : 'falta'],
    cifra: { hechas: cerradas, de: total, texto: `${cerradas.toLocaleString('es-MX')} de ${total.toLocaleString('es-MX')}` },
    universo,
    faltan: acotar(pendientes, limite),
    texto: cumplida
      ? `Las ${plural(total, 'ubicación del mapa está cerrada', 'ubicaciones del mapa están cerradas')}.`
      : `${faltan(trabajo ?? '')}.`,
    trabajo,
    no_medido: [],
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Condición 2 · Pasan a cero recontados (+ ICR.Z1.12)
// ═══════════════════════════════════════════════════════════════════════════════════════════

/** Pasa a cero: existencia > 0 en la foto y sin captura, o capturado en 0. */
export function pasaACero(p: ProductoDeLaFoto): boolean {
  return p.foto !== null && p.foto > 0 && (p.contado === null || p.contado <= 0);
}

/**
 * ⛔ `[ICR.Z1.6]` Negativo sin contar: la foto lo tenía en NEGATIVO y nadie lo capturó. El cero lo
 * subiría a 0 sin que nadie lo buscara — y subir es una ENTRADA de dinero. Se recuenta como un
 * «pasa a cero» (si está, se captura; si no, 0 a propósito), con su propio rótulo y al final.
 * Un 0 capturado SÍ es un conteo (alguien lo buscó): no entra.
 */
export function negativoSinContar(p: ProductoDeLaFoto): boolean {
  return p.foto !== null && p.foto < 0 && p.contado === null;
}

/** Sobrante: la foto no lo tenía (≤ 0) y se capturó > 0. */
export function esSobrante(p: ProductoDeLaFoto): boolean {
  return p.foto !== null && p.foto <= 0 && p.contado !== null && p.contado > 0;
}

/** `[ICR.Z1.12]` Las ubicaciones cerradas donde faltó: contado > 0, menor que la foto, y sin captura ahí. */
export function faltoEnUbicaciones(p: ProductoDeLaFoto, cerradas: ReadonlySet<string>): UbicacionDelProducto[] {
  if (p.foto === null || p.contado === null || !(p.contado > 0) || !(p.contado < p.foto)) return [];
  return p.ubicaciones.filter((u) => !u.capturado_aqui && cerradas.has(u.ubicacion_id));
}

/** Un recuento vale si lo hizo alguien que NO contó ese producto. */
function recuentoValido(r: Recuento, p: ProductoDeLaFoto): boolean {
  return r.product_id === p.product_id && !p.contaron.includes(r.por);
}

/**
 * Un «pasa a cero» está recontado si una persona distinta: lo encontró (donde sea), o buscó en toda
 * la tienda, o dijo «no está» en CADA una de sus ubicaciones conocidas. Sin ubicaciones conocidas
 * sólo vale buscar en toda la tienda (el recuento tiene que buscar, no ir a un lugar).
 */
export function pasaACeroRecontado(p: ProductoDeLaFoto, recuentos: readonly Recuento[]): boolean {
  const validos = recuentos.filter((r) => recuentoValido(r, p));
  if (validos.some((r) => r.resultado === 'encontrado' || r.ubicacion_id === null)) return true;
  if (p.ubicaciones.length === 0) return false;
  return p.ubicaciones.every((u) => validos.some((r) => r.ubicacion_id === u.ubicacion_id));
}

/** `[ICR.Z1.12]` El faltante en una ubicación está recontado si una persona distinta fue A ESA ubicación (o a toda la tienda). */
export function ubicacionRecontada(p: ProductoDeLaFoto, ubicacionId: string, recuentos: readonly Recuento[]): boolean {
  return recuentos.some((r) => recuentoValido(r, p) && (r.ubicacion_id === ubicacionId || r.ubicacion_id === null));
}

function ventaTexto(v: boolean | null): string {
  return v === true ? 'Vendió desde el último conteo' : v === false ? 'No vendió desde el último conteo' : 'Venta desde el último conteo sin medir';
}

function condicionRecuentos(
  productos: Medicion<ProductoDeLaFoto[]>,
  mapa: Medicion<MapaDeLaCompuerta>,
  recuentos: Medicion<Recuento[]>,
  limite: number,
): CondicionEvaluada {
  if (!productos.medido) return noMedida(2, 'pasan_a_cero_recontados', [productos.motivo]);
  const ps = productos.datos;
  // ⛔ Un folio sin renglones no es «nada que recontar»: no hay foto (cero redondo).
  if (ps.length === 0) return noMedida(2, 'pasan_a_cero_recontados', ['el folio no tiene renglones: no hay foto del corte']);
  const sinFoto = ps.filter((p) => p.foto === null).length;
  if (sinFoto) {
    return noMedida(2, 'pasan_a_cero_recontados', [`${plural(sinFoto, 'producto no tiene', 'productos no tienen')} foto del corte: no se puede saber si pasan a cero`]);
  }
  // Z1.12 necesita saber qué ubicaciones se cerraron; sin mapa, esa lista no se puede armar.
  const motivos: string[] = [];
  const cerradas = new Set<string>();
  if (mapa.medido) {
    for (const u of mapa.datos.ubicaciones) if (u.estado === 'cerrada') cerradas.add(u.id);
  } else {
    motivos.push(`la lista «faltó en una de sus ubicaciones» no se puede armar sin el mapa (${mapa.motivo})`);
  }

  const aCero = ps.filter(pasaACero).sort(compararPrioridad);
  const falto = ps
    .filter((p) => !pasaACero(p))
    .sort(compararPrioridad)
    .flatMap((p) => faltoEnUbicaciones(p, cerradas).map((u) => ({ p, u })));

  const rs = recuentos.medido ? recuentos.datos : [];
  const pendientes: Pendiente[] = [];
  const pendientesNegativos: Pendiente[] = [];
  let hechas = 0;
  for (const p of aCero) {
    if (recuentos.medido && pasaACeroRecontado(p, rs)) {
      hechas++;
      continue;
    }
    pendientes.push({
      clave: p.product_id,
      rotulo: p.nombre ?? p.sku ?? p.product_id,
      detalle: `${ventaTexto(p.vendio_desde_ultimo_conteo)} · ${plural(p.ubicaciones.length, 'ubicación posible', 'ubicaciones posibles')} · ${
        recuentos.medido ? 'Sin recuento de otra persona' : 'Recuento sin medir'
      }`,
      estado: recuentos.medido ? 'sin_recuento' : 'recuento_no_medido',
      lista: 'pasan_a_cero',
      product_id: p.product_id,
      vendio_desde_ultimo_conteo: p.vendio_desde_ultimo_conteo,
      ubicaciones_posibles: p.ubicaciones.length,
    });
  }
  // Los negativos sin contar, al final y con su rótulo (mismo orden interno: lo que vendió primero).
  const negativos = ps.filter(negativoSinContar).sort(compararPrioridad);
  for (const p of negativos) {
    if (recuentos.medido && pasaACeroRecontado(p, rs)) {
      hechas++;
      continue;
    }
    pendientesNegativos.push({
      clave: p.product_id,
      rotulo: p.nombre ?? p.sku ?? p.product_id,
      detalle: `Negativo sin contar: nadie lo capturó y el cero lo subiría a 0 sin buscarlo · ${ventaTexto(p.vendio_desde_ultimo_conteo)} · ${plural(p.ubicaciones.length, 'ubicación posible', 'ubicaciones posibles')} · ${
        recuentos.medido ? 'Sin recuento de otra persona' : 'Recuento sin medir'
      }`,
      estado: recuentos.medido ? 'sin_recuento' : 'recuento_no_medido',
      lista: 'negativo_sin_contar',
      product_id: p.product_id,
      vendio_desde_ultimo_conteo: p.vendio_desde_ultimo_conteo,
      ubicaciones_posibles: p.ubicaciones.length,
    });
  }
  for (const { p, u } of falto) {
    if (recuentos.medido && ubicacionRecontada(p, u.ubicacion_id, rs)) {
      hechas++;
      continue;
    }
    pendientes.push({
      clave: `${p.product_id}:${u.ubicacion_id}`,
      rotulo: p.nombre ?? p.sku ?? p.product_id,
      detalle: `Faltó en ${u.codigo}: se cerró sin capturarlo y el producto sale con menos de lo que había · ${ventaTexto(p.vendio_desde_ultimo_conteo)} · recontar EN ${u.codigo}`,
      estado: recuentos.medido ? 'sin_recuento' : 'recuento_no_medido',
      lista: 'falto_en_una_ubicacion',
      product_id: p.product_id,
      ubicacion_id: u.ubicacion_id,
      vendio_desde_ultimo_conteo: p.vendio_desde_ultimo_conteo,
      ubicaciones_posibles: p.ubicaciones.length,
    });
  }

  pendientes.push(...pendientesNegativos);
  const de = aCero.length + falto.length + negativos.length;
  const universo =
    `${plural(aCero.length, 'producto pasa', 'productos pasan')} a cero (había existencia en la foto y nadie lo encontró)` +
    `, ${plural(falto.length, 'producto faltó', 'productos faltaron')} en una de sus ubicaciones` +
    ` y ${plural(negativos.length, 'negativo no se contó', 'negativos no se contaron')}.`;

  if (!recuentos.medido && de > 0) motivos.push(recuentos.motivo);
  const pendientesPorProducto = new Set(pendientes.map((x) => x.product_id)).size;
  const cumplida = motivos.length === 0 && pendientes.length === 0;
  const estado: EstadoDeCondicion = cumplida ? 'cumplida' : motivos.length ? 'no_medida' : 'falta';
  const trabajo = cumplida ? null : `${plural(pendientesPorProducto, 'producto', 'productos')} por recontar`;
  return {
    numero: 2,
    clave: 'pasan_a_cero_recontados',
    nombre: NOMBRES.pasan_a_cero_recontados,
    estado,
    cumplida,
    estado_texto: ESTADO_TEXTO[estado],
    cifra: { hechas, de, texto: `${hechas.toLocaleString('es-MX')} de ${de.toLocaleString('es-MX')} recontados` },
    universo,
    faltan: acotar(pendientes, limite),
    texto: cumplida
      ? de === 0
        ? 'Ningún producto pasa a cero: todo lo que había en la foto se encontró.'
        : `Los ${plural(de, 'recuento', 'recuentos')} antes del cero ya se hicieron.`
      : estado === 'no_medida'
        ? `No se pudo medir: ${motivos.join(' · ')}`
        : `${faltan(trabajo ?? '')}.`,
    trabajo,
    no_medido: motivos,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Condición 3 · Sobrantes revisados
// ═══════════════════════════════════════════════════════════════════════════════════════════

function condicionSobrantes(
  productos: Medicion<ProductoDeLaFoto[]>,
  revisiones: Medicion<RevisionDeSobrante[]>,
  limite: number,
): CondicionEvaluada {
  if (!productos.medido) return noMedida(3, 'sobrantes_revisados', [productos.motivo]);
  const ps = productos.datos;
  if (ps.length === 0) return noMedida(3, 'sobrantes_revisados', ['el folio no tiene renglones: no hay foto del corte']);
  const sinFoto = ps.filter((p) => p.foto === null).length;
  if (sinFoto) {
    return noMedida(3, 'sobrantes_revisados', [`${plural(sinFoto, 'producto no tiene', 'productos no tienen')} foto del corte: no se puede saber si sobra`]);
  }
  const sobrantes = ps.filter(esSobrante).sort(compararPrioridad);
  const revisados = new Set(revisiones.medido ? revisiones.datos.map((r) => r.product_id) : []);
  const pendientes: Pendiente[] = sobrantes
    .filter((p) => !(revisiones.medido && revisados.has(p.product_id)))
    .map((p) => ({
      clave: p.product_id,
      rotulo: p.nombre ?? p.sku ?? p.product_id,
      detalle: `Se encontró y el sistema no lo tenía · ${revisiones.medido ? 'Sin revisar' : 'Revisión sin medir'}`,
      estado: revisiones.medido ? 'sin_revisar' : 'revision_no_medida',
      product_id: p.product_id,
      vendio_desde_ultimo_conteo: p.vendio_desde_ultimo_conteo,
      ubicaciones_posibles: p.ubicaciones.length,
    }));
  const motivos = !revisiones.medido && sobrantes.length > 0 ? [revisiones.motivo] : [];
  const hechas = sobrantes.length - pendientes.length;
  const cumplida = motivos.length === 0 && pendientes.length === 0;
  const estado: EstadoDeCondicion = cumplida ? 'cumplida' : motivos.length ? 'no_medida' : 'falta';
  const trabajo = cumplida ? null : `${plural(pendientes.length, 'sobrante', 'sobrantes')} por revisar`;
  return {
    numero: 3,
    clave: 'sobrantes_revisados',
    nombre: NOMBRES.sobrantes_revisados,
    estado,
    cumplida,
    estado_texto: ESTADO_TEXTO[estado],
    cifra: { hechas, de: sobrantes.length, texto: `${hechas.toLocaleString('es-MX')} de ${sobrantes.length.toLocaleString('es-MX')}` },
    universo: `${plural(sobrantes.length, 'producto se encontró', 'productos se encontraron')} sin existencia en la foto (o en negativo).`,
    faltan: acotar(pendientes, limite),
    texto: cumplida
      ? sobrantes.length === 0
        ? 'No apareció ningún sobrante.'
        : `Los ${plural(sobrantes.length, 'sobrante ya se revisó', 'sobrantes ya se revisaron')}.`
      : estado === 'no_medida'
        ? `No se pudo medir: ${motivos.join(' · ')}`
        : `${faltan(trabajo ?? '')}.`,
    trabajo,
    no_medido: motivos,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Condición 4 · Fuera de recorrido declarado
// ═══════════════════════════════════════════════════════════════════════════════════════════

function condicionFuera(fuera: Medicion<DeclaracionFueraDeRecorrido[]>, limite: number): CondicionEvaluada {
  if (!fuera.medido) return noMedida(4, 'fuera_de_recorrido', [fuera.motivo], 'Tránsito, camionetas de ruta y mercancía de terceros.');
  const declarados = new Map<TipoFueraDeRecorrido, DeclaracionFueraDeRecorrido>();
  for (const d of fuera.datos) if (!declarados.has(d.tipo)) declarados.set(d.tipo, d);
  const pendientes: Pendiente[] = TIPOS_FUERA.filter((t) => !declarados.has(t)).map((t) => ({
    clave: t,
    rotulo: ROTULO_FUERA[t],
    detalle: t === 'terceros' ? '¿Qué mercancía de terceros hay en la tienda y dónde?' : 'Sin declarar.',
    estado: 'sin_declarar',
  }));
  const hechas = TIPOS_FUERA.length - pendientes.length;
  const cumplida = pendientes.length === 0;
  const trabajo = cumplida ? null : `${pendientes.map((p) => p.rotulo.toLowerCase()).join(', ')} por declarar`;
  return {
    numero: 4,
    clave: 'fuera_de_recorrido',
    nombre: NOMBRES.fuera_de_recorrido,
    estado: cumplida ? 'cumplida' : 'falta',
    cumplida,
    estado_texto: ESTADO_TEXTO[cumplida ? 'cumplida' : 'falta'],
    cifra: { hechas, de: TIPOS_FUERA.length, texto: `${hechas} de ${TIPOS_FUERA.length}` },
    universo: 'Tránsito, camionetas de ruta y mercancía de terceros: cada uno se declara, aunque sea «no hay».',
    faltan: acotar(pendientes, limite),
    texto: cumplida ? 'Lo que está fuera del recorrido ya se declaró.' : `Falta declarar: ${pendientes.map((p) => p.rotulo).join(', ')}.`,
    trabajo,
    no_medido: [],
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// Condición 5 · Muestra por zona aprobada
// ═══════════════════════════════════════════════════════════════════════════════════════════

function condicionMuestra(
  mapa: Medicion<MapaDeLaCompuerta>,
  muestra: Medicion<ResultadoDeMuestra[]>,
  limite: number,
): CondicionEvaluada {
  if (!mapa.medido) return noMedida(5, 'muestra_por_zona', [`sin mapa no se saben las zonas (${mapa.motivo})`]);
  const zonas = [...new Set(mapa.datos.ubicaciones.map((u) => u.zona ?? '-'))].sort();
  if (zonas.length === 0) return noMedida(5, 'muestra_por_zona', ['el mapa no tiene ubicaciones: no hay zonas que muestrear']);
  const universo = `${plural(zonas.length, 'zona', 'zonas')} del mapa: ${zonas.map(ROTULO_ZONA).join(', ')}.`;
  if (!muestra.medido) return noMedida(5, 'muestra_por_zona', [muestra.motivo], universo);

  const porZona = new Map<string, ResultadoDeMuestra>();
  for (const r of muestra.datos) porZona.set(r.zona, r);
  const pendientes: Pendiente[] = [];
  for (const z of zonas) {
    const r = porZona.get(z);
    if (r?.resultado === 'aprobada') continue;
    pendientes.push({
      clave: z,
      rotulo: ROTULO_ZONA(z),
      detalle: !r
        ? 'Sin muestra.'
        : r.resultado === 'fallo'
          ? `Falló la muestra (${r.revisadas} de ${r.de} revisadas): la zona se recuenta entera, por otro equipo.`
          : `Muestra en curso: ${r.revisadas} de ${r.de} revisadas.`,
      estado: !r ? 'sin_muestra' : r.resultado === 'fallo' ? 'fallo' : 'pendiente',
    });
  }
  // Las que fallaron primero: son trabajo grande (recuento de la zona entera).
  pendientes.sort((a, b) => (a.estado === 'fallo' ? 0 : 1) - (b.estado === 'fallo' ? 0 : 1));
  const hechas = zonas.length - pendientes.length;
  const cumplida = pendientes.length === 0;
  const fallaron = pendientes.filter((p) => p.estado === 'fallo').length;
  const trabajo = cumplida
    ? null
    : fallaron
      ? `${plural(fallaron, 'zona falló', 'zonas fallaron')} la muestra`
      : `${plural(pendientes.length, 'zona', 'zonas')} sin muestra aprobada`;
  return {
    numero: 5,
    clave: 'muestra_por_zona',
    nombre: NOMBRES.muestra_por_zona,
    estado: cumplida ? 'cumplida' : 'falta',
    cumplida,
    estado_texto: ESTADO_TEXTO[cumplida ? 'cumplida' : 'falta'],
    cifra: { hechas, de: zonas.length, texto: `${hechas} de ${zonas.length}` },
    universo,
    faltan: acotar(pendientes, limite),
    texto: cumplida ? 'La muestra de cada zona está aprobada.' : `Falta: ${trabajo}.`,
    trabajo,
    no_medido: [],
  };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════
// La compuerta
// ═══════════════════════════════════════════════════════════════════════════════════════════

/** El veredicto dice el trabajo: «Faltan 37 productos por recontar y 2 ubicaciones abiertas.» */
function unir(partes: string[]): string {
  if (partes.length <= 1) return partes.join('');
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

export function evaluarCompuerta(entrada: EntradaCompuerta, opciones: OpcionesCompuerta = {}): ResultadoCompuerta {
  const ahora = opciones.ahora ?? new Date();
  const vigencia = opciones.vigencia_seg ?? 60;
  const limite = opciones.limite ?? 25;
  const bloqueos: string[] = [];

  // ── La lectura y su frescura (ICR.UI.3) ──────────────────────────────────────────────────
  const leidaEn = entrada.lectura.leida_en ? Date.parse(entrada.lectura.leida_en) : Number.NaN;
  const edad = Number.isFinite(leidaEn) ? (ahora.getTime() - leidaEn) / 1000 : null;
  let frescura: ResultadoCompuerta['frescura'];
  if (!entrada.lectura.ok) {
    const hace = edad !== null ? ` Lo que ves es de ${edadTexto(edad)} y` : ' Lo que ves';
    frescura = {
      estado: 'fallida',
      edad_seg: edad,
      texto: `No se pudo leer la compuerta.${hace} no sirve para generar el acta.`,
    };
    bloqueos.push(`No se pudo leer la compuerta: ${entrada.lectura.error}`);
  } else if (edad === null) {
    frescura = { estado: 'vieja', edad_seg: null, texto: 'No se sabe cuándo se leyó: no sirve para generar el acta.' };
    bloqueos.push('La lectura no trae hora.');
  } else if (edad < -5) {
    frescura = { estado: 'vieja', edad_seg: edad, texto: 'La hora de la lectura es posterior a la de ahora: no se puede fiar.' };
    bloqueos.push('La hora de la lectura es posterior a la de ahora.');
  } else if (edad > vigencia) {
    frescura = { estado: 'vieja', edad_seg: edad, texto: `Sin actualizar desde ${edadTexto(edad)}.` };
    bloqueos.push(`La lectura tiene más de ${vigencia} s.`);
  } else {
    frescura = { estado: 'fresca', edad_seg: edad, texto: `Actualizado ${edadTexto(edad)}.` };
  }

  // ── El folio ─────────────────────────────────────────────────────────────────────────────
  const f = entrada.folio;
  if (!f) bloqueos.push('No hay folio que revisar.');
  else {
    if (f.tipo !== 'full') bloqueos.push(`El folio ${f.folio} es cíclico: el cuadre a cero sólo aplica a folios totales.`);
    if (f.status === 'cancelled') bloqueos.push(`El folio ${f.folio} está cancelado.`);
    if (f.status === 'reconciled') bloqueos.push(`El folio ${f.folio} ya se reconcilió.`);
  }

  // ── `[ICR.Z1.17]` Lo anotado sin nombre pasaría a cero: no se firma mientras quede alguno. ─────
  if (entrada.sin_nombre) {
    if (!entrada.sin_nombre.medido) bloqueos.push(BLOQUEO_SIN_NOMBRE_NO_MEDIDO);
    else if (entrada.sin_nombre.datos > 0) bloqueos.push(bloqueoSinNombre(entrada.sin_nombre.datos));
  }

  // ── Las condiciones. Con la lectura fallida NINGUNA se pinta: ni ✓ ni 0 (F4 «Falló»). ────
  const condiciones: CondicionEvaluada[] = !entrada.lectura.ok
    ? (Object.keys(NOMBRES) as ClaveDeCondicion[]).map((c, i) =>
        noMedida((i + 1) as CondicionEvaluada['numero'], c, ['no se pudo leer la compuerta']),
      )
    : [
        condicionUbicaciones(entrada.mapa, limite),
        condicionRecuentos(entrada.productos, entrada.mapa, entrada.recuentos, limite),
        condicionSobrantes(entrada.productos, entrada.revisiones_de_sobrante, limite),
        condicionFuera(entrada.fuera_de_recorrido, limite),
        condicionMuestra(entrada.mapa, entrada.muestra_por_zona, limite),
      ];

  const cumplidas = condiciones.filter((c) => c.cumplida).length;
  const queBloquean = condiciones.filter((c) => CONDICIONES_QUE_BLOQUEAN.includes(c.clave));
  const informativas = condiciones.filter((c) => !CONDICIONES_QUE_BLOQUEAN.includes(c.clave));
  const pendientesInformativos = informativas
    .filter((c) => c.estado !== 'cumplida')
    .map((c) => (c.estado === 'no_medida' ? `${c.nombre} (sin medir)` : c.nombre));
  const puede = bloqueos.length === 0 && queBloquean.length > 0 && queBloquean.every((c) => c.estado === 'cumplida');

  let texto: string;
  if (puede)
    texto = pendientesInformativos.length
      ? `Ya puedes generar el acta de cobertura. Quedará escrito que no se hizo: ${unir(pendientesInformativos)}.`
      : 'Ya puedes generar el acta de cobertura.';
  else if (!entrada.lectura.ok) texto = frescura.texto;
  else {
    const trabajo = queBloquean.map((c) => c.trabajo).filter((t): t is string => !!t);
    const sinMedir = queBloquean.filter((c) => c.estado === 'no_medida').map((c) => c.nombre);
    const partes = [
      'Todavía no puedes aplicar el cero.',
      trabajo.length ? `${faltan(unir(trabajo))}.` : '',
      sinMedir.length ? `Sin medir: ${unir(sinMedir)}.` : '',
      ...bloqueos,
    ].filter(Boolean);
    texto = partes.join(' ');
  }

  return {
    puede_aplicar_cero: puede,
    veredicto: { cumplidas, de: 5, titular: `${cumplidas} de 5`, texto },
    frescura,
    bloqueos,
    condiciones,
    pendientes_informativos: pendientesInformativos,
  };
}
