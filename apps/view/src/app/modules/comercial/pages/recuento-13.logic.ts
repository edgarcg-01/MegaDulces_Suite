import type { HacerRecuento13, Parada13, Siguiente13, TareaCiega13, TipoTarea13, VistoDelBarrido } from '../components/trece-mas-trece.api';
import { decimalesDeUnidad } from '@megadulces/contracts';
import { avisoDeLaCantidad, numeroDeLaCantidad } from '../components/cantidad-contada.logic';
import { nombreDeUnidad } from './conteo-niveles';

/**
 * ⭐ `[ICR.13+13.O6.C3]` Las reglas y los textos de «Recontar» (el teléfono del recontador de fuera y del supervisor en
 * su tercer conteo), aparte del componente para probarlos sin DOM.
 *
 * ⛔ Nada de aquí sabe el teórico ni el primer conteo, y ningún texto dice si un recuento «coincidió»: la persona
 * recuenta a ciegas (regla 6). Tampoco se nombra de quién es una muestra ni que un contador «escaló».
 */

/** El nombre de la tarea en el piso. Las de renglón (muestra, escalamiento, anaquel, recuento completo) se dicen igual: a quien recuenta no le toca saber por qué. */
export function rotuloDeTarea(tipo: TipoTarea13): string {
  switch (tipo) {
    case 'dirigido':
      return 'Recuento del producto';
    case 'tercer_conteo':
      return 'Tercer conteo';
    case 'busqueda':
      return 'Búsqueda';
    case 'barrido':
      return 'Barrido del anaquel';
    default:
      return 'Recuento en un nivel';
  }
}

const porProducto = (t: Pick<TareaCiega13, 'tipo'>) => t.tipo === 'dirigido' || t.tipo === 'tercer_conteo';

/**
 * Qué hacer, en una línea. `[ICR.13+13.E12]` La búsqueda con lugares conocidos manda primero ahí («ahí» es la lista de
 * «Ve a», que va arriba); sin lugares, a toda la sucursal.
 */
export function instruccion(t: TareaCiega13): string {
  if (t.tipo === 'barrido') return 'Anota todo producto que veas en el anaquel, nivel por nivel, con cuántas hay.';
  if (t.tipo === 'busqueda')
    return paradas(t).length
      ? 'Nadie lo encontró al contar. Búscalo primero ahí y después en toda la sucursal.'
      : 'Nadie lo encontró al contar. Búscalo en toda la sucursal y cuenta lo que encuentres.';
  if (porProducto(t)) return 'Cuenta todo lo que haya de este producto, esté donde esté.';
  if (!t.producto) return 'Este nivel se declaró vacío. Revisa si de verdad no hay nada.';
  return 'Cuenta este producto sólo en este nivel.';
}

/**
 * `[ICR.FL.RD2]` La práctica de Padre Hidalgo (2026-12-24): la fila se niega por producto y nivel, no por anaquel, así que
 * a quien contó otro nivel la manda a «su» anaquel, y eso se leyó como un error. Se dice sólo si el servidor lo confirma.
 */
export function noEsRepetido(t: Pick<TareaCiega13, 'tipo' | 'producto' | 'counted_by_me'>): string | null {
  return t.tipo === 'diferencia' && t.producto && t.counted_by_me === false
    ? 'No es repetido: este producto no lo contaste tú en este nivel, aunque ya hayas estado en este anaquel.'
    : null;
}

/** La sigla de la unidad, limpia; sin unidad no se inventa una. */
export function palabraDeUnidad(unidad: string | null | undefined): string | null {
  const u = (unidad ?? '').trim();
  return u ? u : null;
}

/** Las unidades que se cuentan en masculino («¿Cuántos paquetes…?»). */
const MASCULINAS = new Set(['paquetes', 'kilos', 'bultos', 'exhibidores']);

/**
 * `[ICR.13+13.SIM]` «¿Cuántas cajas…?», no «¿Cuántas CJA…?»: el piso no lee siglas (el simulacro preguntó «PAQ»).
 * Sin unidad, la pregunta va sin ella.
 */
function cuantas(unidad: string | null | undefined): string {
  const u = palabraDeUnidad(unidad);
  if (!u) return '¿Cuántas';
  const plural = nombreDeUnidad(u, null);
  return `${MASCULINAS.has(plural) ? '¿Cuántos' : '¿Cuántas'} ${plural}`;
}

/** La pregunta del campo de captura; `[ICR.R2a]` en la unidad elegida, si la persona eligió otra. */
export function pregunta(t: TareaCiega13, unidad?: string | null): string {
  if (!t.producto) return '¿Cuántas piezas hay en el nivel? Si está vacío, toca «No hay».';
  const verbo = t.pide === 'encontrado' ? 'encontraste' : 'hay';
  return `${cuantas(unidad ?? t.producto.unidad)} ${verbo}?`;
}

/**
 * `[ICR.R2a]` Las unidades en que se puede recontar la tarea, la nativa primero. Un servidor anterior no manda la
 * lista: entonces sólo la nativa (sin botones). Sin nativa, ninguna (el aviso de unidad lo dice). Puro.
 *
 * `[ICR.RD13]` Ninguna se repite (sin distinguir mayúsculas): el servidor manda la nativa en su lista.
 * ⭐ `[ICR.RD13]` Las de `factor: null` también van (el reconteo de diferencias ofrece todas): se cuenta en ellas y el
 * producto pasa a Prevención.
 */
export function unidadesDeLaTarea(t: TareaCiega13 | null): { unidad: string; factor: number | null }[] {
  return unidadesSinRepetir(t?.producto?.unidad, t?.producto?.unidades);
}

function unidadesSinRepetir(deKepler: string | null | undefined, todas: readonly { unidad: string; factor: number | null }[] | undefined): { unidad: string; factor: number | null }[] {
  const nativa = palabraDeUnidad(deKepler);
  if (!nativa) return [];
  const vistas = new Set([nativa.toUpperCase()]);
  const otras = (todas ?? []).filter((u) => {
    const palabra = palabraDeUnidad(u.unidad)?.toUpperCase();
    if (!palabra || vistas.has(palabra) || (u.factor != null && !(u.factor > 0))) return false;
    vistas.add(palabra);
    return true;
  });
  return [{ unidad: nativa, factor: 1 }, ...otras];
}

/** `[ICR.UM.2]` Las demás unidades, para la lista de «Otra»: las que manda el servidor y no tienen ya su botón. Puro. */
export function otrasUnidadesDeLaTarea(t: TareaCiega13 | null): { unidad: string; factor: number | null }[] {
  const conBoton = new Set(unidadesDeLaTarea(t).map((u) => nombreDeUnidad(u.unidad)));
  return conBoton.size ? (t?.producto?.otras_unidades ?? []).filter((u) => palabraDeUnidad(u.unidad) && !conBoton.has(nombreDeUnidad(u.unidad))) : [];
}

/** `[ICR.UM.1]` ¿La unidad en que se está recontando lleva decimales? La elegida o, sin elegir, la del producto. Puro. */
export function recuentaConDecimales(t: TareaCiega13 | null, elegida: string | null): boolean {
  return decimalesDeUnidad(elegida ?? t?.producto?.unidad) > 0;
}

/** Las unidades que se nombran en masculino («un paquete», «cuántos paquetes»). */
const EN_MASCULINO = new Set(['paquete', 'kilo', 'exhibidor', 'bulto']);
/** De la más chica a la más grande; una unidad fuera de la lista no se ordena. */
const TAMANO: Record<string, number> = { pieza: 1, paquete: 2, caja: 3 };

/**
 * `[ICR.RD13]` Lo que se dice bajo el campo si la unidad elegida no tiene equivalencia conocida con la del producto;
 * `null` si la tiene. Nombra las dos unidades: «No sabemos cuántas piezas trae una caja de este producto». Puro.
 */
export function avisoSinEquivalencia(unidades: readonly { unidad: string; factor: number | null }[], elegida: string | null, nativa: string | null | undefined): string | null {
  const u = elegida ? unidades.find((x) => x.unidad === elegida) : null;
  if (!u || u.factor != null) return null;
  const cierre = ' Cuéntalo así: este producto lo revisa Prevención.';
  const a = nombreDeUnidad(u.unidad, 1);
  const b = nombreDeUnidad(nativa, 1);
  if (!b || a === b) return `No sabemos a cuántas piezas equivale ${EN_MASCULINO.has(a) ? 'un' : 'una'} ${a} de este producto.${cierre}`;
  const [chica, grande] = (TAMANO[a] ?? 0) <= (TAMANO[b] ?? 0) ? [a, b] : [b, a];
  if (TAMANO[a] && TAMANO[b]) {
    const plural = nombreDeUnidad(chica === a ? u.unidad : nativa, null);
    return `No sabemos ${EN_MASCULINO.has(chica) ? 'cuántos' : 'cuántas'} ${plural} trae ${EN_MASCULINO.has(grande) ? 'un' : 'una'} ${grande} de este producto.${cierre}`;
  }
  return `No sabemos cuánto equivale ${EN_MASCULINO.has(a) ? 'un' : 'una'} ${a} en ${nombreDeUnidad(nativa, null)} de este producto.${cierre}`;
}

/** `[ICR.13+13.SIM]` Lo anotado en el barrido, con la unidad en palabras («3 cajas», «1 caja»). */
export function cantidadEnPalabras(cantidad: number, unidad: string | null | undefined): string {
  const u = palabraDeUnidad(unidad);
  return u ? `${cantidad} ${nombreDeUnidad(u, cantidad)}` : String(cantidad);
}

/**
 * `[EA.1.5]` La unidad en que se cuenta un producto del barrido: la nativa de Kepler, que es en la que el servidor guarda
 * el número tal cual (no convierte). Sin presentación nativa, `null`: no se inventa una.
 */
export function unidadNativa(p: { presentaciones?: readonly { unidad: string; es_nativa: boolean }[] } | null | undefined): string | null {
  return palabraDeUnidad(p?.presentaciones?.find((x) => x.es_nativa)?.unidad);
}

/** `[EA.1.5]` La pregunta del barrido: en qué nivel y en qué unidad. */
export function preguntaDelVisto(nivel: string, unidad: string | null): string {
  return `${cuantas(unidad)} hay en ${nivel}?`;
}

/** ⛔ Si el servidor no pudo leer la unidad se DICE, para que nadie cuente cajas creyendo que son piezas. */
export function avisoDeUnidad(t: TareaCiega13): string | null {
  if (!t.producto || t.pide === 'vistos') return null;
  return palabraDeUnidad(t.producto.unidad) ? null : 'No se pudo leer la unidad de este producto: pregúntale a tu supervisor antes de contar.';
}

/**
 * `[ICR.13+13.E12]` Una parada como se lee en el piso: «TE04 · nivel 8», «BB02 · nivel 3 (bodega)», «TE04» (el anaquel
 * entero) o la etiqueta de la ubicación si no cuelga de un anaquel. Los códigos son los del cartel; nunca se inventa uno.
 */
export function textoDeParada(p: Parada13): string | null {
  const lugar = p.nivel != null ? (p.anaquel ?? p.ubicacion) : (p.ubicacion ?? p.anaquel);
  if (!lugar) return null;
  return `${lugar}${p.nivel != null ? ` · nivel ${p.nivel}` : ''}${p.zona === 'B' ? ' (bodega)' : ''}`;
}

/**
 * ⭐ `[ICR.13+13.E12]` A dónde ir, en el orden en que se camina, sin repetir. Es lo primero que la persona necesita:
 * en la prueba de La Piedad Abastos la búsqueda decía «búscalo en toda la sucursal» con el producto en el mapa en TE04
 * nivel 8. Con un servidor anterior (sin `ir_a`) cae a lo que sí traía: donde se anotó, donde lo vio un barrido, y el
 * anaquel y nivel de la tarea. Vacío = no hay ubicación conocida (la pantalla lo dice; no inventa una).
 */
export function paradas(t: TareaCiega13): string[] {
  const sinRepetir = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
  if (t.ir_a) return sinRepetir(t.ir_a.map(textoDeParada));
  if (t.tipo === 'busqueda') return [];
  // `[ICR.13+13.O5]` (O7-10) Donde un barrido lo vio también se cuenta: si no se dice, esa parte se vuelve a perder.
  if (porProducto(t)) return sinRepetir([...t.donde_se_anoto, ...(t.donde_lo_vio_el_barrido ?? [])].map((x) => x.codigo));
  if (t.tipo === 'barrido') return sinRepetir([t.anaquel?.codigo]);
  const lugar = [t.anaquel?.codigo, t.nivel?.codigo].filter(Boolean).join(' · ');
  return lugar ? [lugar] : [];
}

/**
 * La cantidad tecleada. Liberal en la FORMA (espacios, separador de miles con coma), estricta en el SIGNIFICADO:
 * entero de 0 en adelante. `2.5` no se redondea: se rechaza y se dice por qué (Postel, sin adivinar).
 * `[ICR.UM.1]` Con `decimales` (kilos), la regla es la de Contar: hasta tres, con punto.
 */
export function leerCantidad(texto: string | number | null | undefined, decimales = false): { valor: number | null; error: string | null } {
  if (texto === null || texto === undefined || String(texto).trim() === '') return { valor: null, error: null };
  if (decimales) {
    const n = numeroDeLaCantidad(String(texto), true);
    if (n !== null && n > Number.MAX_SAFE_INTEGER) return { valor: null, error: 'Ese número es demasiado grande.' };
    return { valor: n, error: avisoDeLaCantidad(String(texto), true) };
  }
  const limpio = String(texto).trim().replace(/\s+/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  if (!/^\d+$/.test(limpio)) return { valor: null, error: 'Escribe un número entero, de 0 en adelante.' };
  const n = Number(limpio);
  if (!Number.isSafeInteger(n)) return { valor: null, error: 'Ese número es demasiado grande.' };
  return { valor: n, error: null };
}

/** Un renglón de lo anotado en el barrido, con lo que la pantalla necesita para mostrarlo. */
export interface VistoEnPantalla extends VistoDelBarrido {
  nombre: string;
  nivel: string;
  /** `[EA.1.5]` La unidad en que se contó (la nativa); sólo para pintarla, no viaja al servidor. */
  unidad?: string | null;
}

/**
 * Agregar a lo anotado: el mismo producto en el mismo nivel se SUMA (el servidor niega dos renglones iguales), y en otro
 * nivel queda aparte (C2-3: cuentan los dos niveles).
 */
export function agregarVisto(lista: readonly VistoEnPantalla[], v: VistoEnPantalla): VistoEnPantalla[] {
  const i = lista.findIndex((x) => x.bin_id === v.bin_id && x.product_id === v.product_id);
  if (i < 0) return [...lista, v];
  const out = [...lista];
  out[i] = { ...out[i], cantidad: out[i].cantidad + v.cantidad };
  return out;
}

export function quitarVisto(lista: readonly VistoEnPantalla[], binId: string, productId: string): VistoEnPantalla[] {
  return lista.filter((x) => !(x.bin_id === binId && x.product_id === productId));
}

/** Lo que viaja al servidor: sólo nivel, producto y cantidad. */
export function vistosParaEnviar(lista: readonly VistoEnPantalla[]): VistoDelBarrido[] {
  return lista.map((x) => ({ bin_id: x.bin_id, product_id: x.product_id, cantidad: x.cantidad }));
}

/**
 * `[ICR.13+13.O4]` La tarea que está en pantalla dejó de ser de la persona: el motor la canceló (el 2.º error de una
 * muestra cancela lo que faltaba de ella) o alguien la devolvió a la fila. Con ella ya no hay nada que hacer —ni
 * «Listo» ni «Soltar» la aceptan—: la pantalla la retira y pide la siguiente. Devuelve el aviso, o `null` si el
 * error es otro. Lo encontró el simulador de piso: antes la persona se quedaba con una tarea que no podía cerrar.
 */
export function tareaRetirada(e: unknown): string | null {
  const codigo = (e as { error?: { code?: unknown } } | null)?.error?.code;
  if (codigo === 'TAREA_CANCELADA') return 'Esa tarea ya no hacía falta. Va la siguiente.';
  if (codigo === 'TAREA_NO_ES_TUYA' || codigo === 'TAREA_NO_TOMADA') return 'Esa tarea ya no la tienes tú. Va la siguiente.';
  // `[ICR.R4a]` La reenviaste con otro número y ya estaba guardada: lo guardado se queda. Sin esto, la persona se
  // quedaba en la tarea con el error en rojo y sin cómo avanzar (el mismo defecto que tuvo el Seguimiento, SEG.12).
  if (codigo === 'TAREA_YA_HECHA') return 'Esa tarea ya estaba guardada. Si te equivocaste, avisa a tu supervisor. Va la siguiente.';
  return null;
}

/** El error de una acción, en palabras. ⛔ Sin red no se pierde lo escrito: se dice que sigue ahí. */
export function textoDeError(e: unknown): string {
  const x = e as { status?: number; error?: { message?: string | string[] } } | null;
  if (!x || x.status === 0) return 'Sin conexión. Lo que escribiste sigue aquí: vuelve a intentar.';
  // `[ICR.R4c]` Un 5xx trae el texto del servidor en inglés («Internal server error»): a la persona se le dice el nuestro.
  if (x.status && x.status >= 500) return 'El servidor falló. Lo que escribiste sigue aquí: vuelve a intentar.';
  const m = x.error?.message;
  if (Array.isArray(m)) return m.join(' ');
  if (typeof m === 'string' && m.trim()) return m;
  return 'No se pudo.';
}

/**
 * ⭐ `[ICR.R4c]` (D39) **¿La respuesta se guarda y se reintenta sola?** Sí cuando el envío no tuvo una respuesta que
 * decida: sin red, se agotó el tiempo, mucho tráfico o el servidor falló. Reintentarla es seguro: desde `[ICR.R4a]` el
 * mismo número reenviado por quien lo hizo contesta «ya quedó». Un rechazo con motivo (4xx) no se reintenta: lo
 * escrito se queda y la persona lee por qué.
 */
export function seGuardaYSeReintenta(e: unknown): boolean {
  const s = (e as { status?: unknown } | null)?.status;
  if (typeof s !== 'number') return true;
  return s === 0 || s === 408 || s === 429 || s >= 500;
}

/**
 * ⭐ `[ICR.R4c]` (D39) La respuesta de la tarea que la persona trae en la mano, guardada en ESTE teléfono hasta que el
 * servidor la reciba. Sólo una por persona y folio: sin red no se puede tomar otra tarea (las reparte el servidor).
 */
export interface RespuestaGuardada {
  folio_id: string;
  tarea_id: string;
  dto: HacerRecuento13;
  /** La tarea tal como se veía, para volver a mostrarla al abrir la pantalla sin red. */
  sig: Siguiente13;
  guardada_en: string;
  /** `[ICR.8E.19]` El nombre del producto que sí está, si la respuesta es una corrección. */
  otro?: OtroEnPantalla;
}

/** `[ICR.R4c]` La llave lleva a la persona (otra persona en el mismo teléfono no la ve ni la envía, como D37) y el folio. */
export const PREFIJO_RESPUESTA_GUARDADA = 'ic-recontar:';
export function llaveDeRespuesta(uid: string, folioId: string): string {
  return `${PREFIJO_RESPUESTA_GUARDADA}${uid}:${folioId}`;
}

function almacen(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Devuelve `false` si no se pudo guardar (sin almacenamiento, lleno, modo privado): la pantalla no promete lo que no hizo. */
export function guardarRespuesta(uid: string, r: RespuestaGuardada): boolean {
  try { almacen()?.setItem(llaveDeRespuesta(uid, r.folio_id), JSON.stringify(r)); return !!almacen(); } catch { return false; }
}

export function leerRespuesta(uid: string, folioId: string): RespuestaGuardada | null {
  try {
    const t = almacen()?.getItem(llaveDeRespuesta(uid, folioId));
    if (!t) return null;
    const r = JSON.parse(t) as RespuestaGuardada;
    return r && r.tarea_id && r.dto && r.folio_id === folioId ? r : null;
  } catch { return null; }
}

export function borrarRespuesta(uid: string, folioId: string): void {
  try { almacen()?.removeItem(llaveDeRespuesta(uid, folioId)); } catch { /* nada que borrar */ }
}

// ── `[ICR.8E.19]` «Es otro producto» ────────────────────────────────────────────────────────────────────────────────

/** El producto que sí está, para decirlo en palabras (la respuesta sólo lleva su id). */
export interface OtroEnPantalla {
  nombre: string;
  unidad: string | null;
}

type ConPresentaciones = { presentaciones?: readonly { unidad: string; factor: number | null; es_nativa: boolean }[] };

/** Sólo al recontar un producto en un nivel: ahí se sabe qué se anotó y dónde entra el correcto. Pura. */
export function puedeSerOtro(t: Pick<TareaCiega13, 'tipo' | 'producto' | 'nivel'> | null): boolean {
  return t?.tipo === 'diferencia' && !!t.producto?.product_id && !!t.nivel;
}

/** Las unidades en que se cuenta el producto elegido, la suya primero; sin unidad conocida, ninguna. Pura. */
export function unidadesDelElegido(p: ConPresentaciones | null): { unidad: string; factor: number | null }[] {
  return unidadesSinRepetir(unidadNativa(p), p?.presentaciones?.map(({ unidad, factor }) => ({ unidad, factor })));
}

/** «¿Cuántas cajas hay de ese producto?» Pura. */
export function preguntaDelOtro(unidad: string | null): string {
  return `${cuantas(unidad)} hay de ese producto?`;
}

/** Lo que se va a mandar, para confirmarlo antes: un recuento enviado ya no se cambia. Pura. */
export function correccionEnPalabras(t: TareaCiega13, otro: OtroEnPantalla, cantidad: number, unidad: string | null): { lugar: string; antes: string; cuanto: string; ahora: string } {
  return {
    lugar: paradas(t)[0] ?? 'este nivel',
    antes: t.producto?.nombre || 'el producto anotado',
    cuanto: `${cantidad.toLocaleString('es-MX')} ${nombreDeUnidad(unidad ?? otro.unidad, cantidad)}`.trim(),
    ahora: otro.nombre,
  };
}

/** `[ICR.R4c]` Lo que se guardó, en palabras («12 pza», «No hay», «2 productos anotados»). */
export function textoDeLaGuardada(r: RespuestaGuardada): string {
  const d = r.dto;
  if (d.otro_producto) return `es otro producto: ${loDelOtro(d.otro_producto, r.otro)}`;
  if (d.none_found) return 'No hay';
  if (d.vistos) return d.vistos.length ? `${d.vistos.length} ${d.vistos.length === 1 ? 'producto anotado' : 'productos anotados'}` : 'No vi nada';
  const n = d.cantidad ?? d.encontrado;
  if (n === undefined) return 'tu respuesta';
  return cantidadEnPalabras(n, d.unidad ?? r.sig.tarea?.producto?.unidad ?? null);
}

// ── `[ICR.RD2]`…`[ICR.RD4]` del anexo (Edgar, 2026-12-21: «aplícalas») ─────────────────────────────────────────────

/**
 * `[ICR.RD.M2]` Lo que se mandó, en palabras y con su lugar: «2 cajas en TE04 · nivel 3», «no había en BB02 · nivel 1»,
 * «3 productos anotados en BA09». La persona confirma lo que mandó sin volver atrás. Pura.
 */
export function textoDeHecho(t: TareaCiega13, dto: HacerRecuento13, otro?: OtroEnPantalla | null): string {
  const lugar = paradas(t)[0] ?? null;
  const en = lugar ? ` en ${lugar}` : '';
  if (dto.otro_producto) return `era otro producto, ${loDelOtro(dto.otro_producto, otro)}${en}`;
  if (dto.none_found) return `no había${en}`;
  if (dto.vistos) {
    const n = dto.vistos.length;
    return n ? `${n} ${n === 1 ? 'producto anotado' : 'productos anotados'}${en}` : `nada que anotar${en}`;
  }
  const valor = dto.cantidad ?? dto.encontrado;
  if (valor == null) return rotuloDeTarea(t.tipo);
  return `${cantidadEnPalabras(valor, dto.unidad ?? t.producto?.unidad)}${en}`;
}

/** `[ICR.8E.19]` «4 cajas de Paleta». */
function loDelOtro(d: { cantidad: number; unidad?: string }, otro?: OtroEnPantalla | null): string {
  return `${cantidadEnPalabras(d.cantidad, d.unidad ?? otro?.unidad)}${otro ? ` de ${otro.nombre}` : ''}`;
}

/** Por qué no le toca, dicho de los recuentos que quedan («de lo que tú contaste»), en singular y en plural. */
const POR_QUE_NO_TE_TOCA: Record<string, [string, string]> = {
  RECONTADOR_YA_LO_CONTO: ['de lo que tú contaste: lo hace otra persona', 'de lo que tú contaste: los hace otra persona'],
  RECONTADOR_VIO_EL_TEORICO: ['de un producto cuyo teórico viste: lo hace otra persona', 'de productos cuyo teórico viste: los hace otra persona'],
  NO_ES_RECONTADOR: ['que hacen los recontadores', 'que hacen los recontadores'],
  NO_ES_SUPERVISOR: ['de tercer conteo: lo hace un supervisor', 'de tercer conteo: los hace un supervisor'],
  EL_MODELO_NO_LA_PIDE: ['que ya no hace falta', 'que ya no hacen falta'],
  TAREA_NO_DISPONIBLE: ['que ya tomó otra persona', 'que ya tomaron otras personas'],
};

/** `[ICR.RP.1]` Hay recuentos para esta persona, pero en anaqueles donde ya no cabe: espera un lugar, no ha terminado. Pura. */
export function esperaLugar(s: Pick<Siguiente13, 'rechazos'> | null | undefined): boolean {
  return (s?.rechazos?.['ANAQUEL_OCUPADO'] ?? 0) > 0 && !s?.rechazos?.['CONTADOR_SIGUE_CONTANDO'];
}

/**
 * `[ICR.RD.M4]` Sin tareas, en palabras de quien recuenta: sin códigos, sin «regla 5» y sin paréntesis anidados, y con lo
 * que sigue. Se arma de los motivos que el servidor ya manda contados (`rechazos`); sin ellos, el texto del servidor.
 * Pura.
 */
export function sinTareasEnPalabras(s: Pick<Siguiente13, 'motivo' | 'rechazos' | 'racks_open'>): { titulo: string; detalle: string | null; sigue: string | null } {
  const r = s.rechazos ?? {};
  if (r['CONTADOR_SIGUE_CONTANDO']) return { titulo: 'Primero termina de contar tus anaqueles', detalle: 'Después te tocan recuentos.', sigue: null };
  if (esperaLugar(s)) {
    const n = r['ANAQUEL_OCUPADO'];
    return {
      titulo: 'Espera: los anaqueles están ocupados',
      detalle: n === 1 ? 'Hay 1 recuento para ti, pero ahí ya hay gente trabajando.' : `Hay ${n} recuentos para ti, pero ahí ya hay gente trabajando.`,
      sigue: 'Deja abierta esta pantalla: en cuanto se libere un lugar te llega solo.',
    };
  }
  // `[ICR.FL.RD2]` Con anaqueles por cerrar todavía pueden salir recuentos: decir «ya no hay, avisa que terminaste» sería falso.
  if (s.racks_open)
    return { titulo: 'Por ahora no hay recuentos para ti', detalle: 'Todavía hay anaqueles por cerrar. Cuando se cierren pueden salir más.', sigue: 'Espera un momento y toca «Buscar otra vez».' };
  const partes = Object.entries(r).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const total = partes.reduce((acc, [, n]) => acc + n, 0);
  const sigue = 'Avísale a tu supervisor que terminaste.';
  if (!total) return { titulo: 'No hay más recuentos para ti', detalle: s.motivo ?? null, sigue };
  const frase = (c: string, n: number) => (POR_QUE_NO_TE_TOCA[c] ?? ['que no te toca', 'que no te tocan'])[n === 1 ? 0 : 1];
  const queda = (n: number) => `${n === 1 ? 'Queda' : 'Quedan'} ${n} ${n === 1 ? 'recuento' : 'recuentos'}`;
  if (partes.length === 1) return { titulo: 'No hay más recuentos para ti', detalle: `${queda(total)} ${frase(partes[0][0], total)}.`, sigue };
  const lista = partes.map(([c, n]) => `${n} ${frase(c, n).split(':')[0]}`);
  return { titulo: 'No hay más recuentos para ti', detalle: `${queda(total)} y ninguno te toca: ${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}.`, sigue };
}
