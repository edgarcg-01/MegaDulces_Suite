/**
 * ⭐⭐ `[ICR.Z1.3]` — **El conteo es por rack, y el contador dice en qué NIVEL está.** Las reglas de la
 * pantalla, sin Angular (la pantalla arrastra `@zxing/browser` y Capacitor y no se monta en una
 * prueba): así se prueban de verdad.
 *
 * Edgar, 2026-12-02: *«el inventario sí por rack, pero que el contador nos diga en qué nivel está:
 * primero se lee la etiqueta del rack con nivel, cuenta, termina y lee la etiqueta del nivel 2, y
 * cuenta, y así hasta terminar los niveles del rack»*.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas antes de la plantilla ─────────────────
 *  1. **Qué ve y en qué orden:** dónde está parado —«TC06 · nivel 2 de 5», grande— y la tira de
 *     niveles del rack (contado · vacío · pendiente); después, el producto en la mano.
 *  2. **Qué no ve:** cantidades de nadie más ni el teórico (el conteo es ciego); un desplegable para
 *     elegir nivel (se escanea).
 *  3. **Accesibilidad:** cambiar de nivel cuesta CERO toques (se escanea la etiqueta del nivel); sin
 *     etiqueta legible, UN toque en la tira. El estado del nivel se dice con icono y texto, no sólo
 *     con color.
 *  4. **Ligas:** la cola entrega el rack con su mapa de niveles (`warehouse_bins`); «Terminé» exige
 *     cada nivel contado o declarado vacío; lo contado por nivel completa el mapa de UB (`[ICR.Z0.8]`).
 *  5. **¿Le toca a esta pantalla?** Sí: es la del contador. Aprobar el mapa es del supervisor.
 *
 * ⛔ La etiqueta de un nivel NUNCA se toma como producto: el campo del código la intercepta antes.
 */
import { unidadDeMedida } from '@megadulces/contracts';
import { esEtiquetaDelAnaquel } from './conteo-anaquel';

/** Un nivel del rack como lo publica la cola (`RackDeLaCola.niveles`). */
export interface NivelDeLaCola {
  bin_id: string;
  code: string;
  nivel: number | null;
  estado: 'contado' | 'vacio' | 'pendiente';
}

/** Lo que la tira necesita de una captura propia. */
export interface CapturaConNivelLocal {
  count_id: string;
  aisle_id: string | null;
  capture_pass: number | null;
  bin_id?: string | null;
  deshecha: boolean;
}

/** Mayúsculas y sin espacios, guiones ni puntos (lo mismo que `conteo-anaquel`). */
function normal(codigo: string): string {
  return codigo.toUpperCase().replace(/[\s\-_.·]/g, '');
}

/**
 * Qué es lo escaneado respecto del anaquel actual:
 *  · `{ tipo: 'nivel', nivel }` — la etiqueta de uno de sus niveles (`TC062`);
 *  · `{ tipo: 'anaquel' }` — el código del anaquel solo (`TC06`): es la ubicación, no un producto;
 *  · `{ tipo: 'nivel_desconocido', codigo }` — tiene la forma de una etiqueta de este anaquel pero
 *    el mapa no tiene ese nivel (`TC069`): tampoco es un producto;
 *  · `null` — no es una etiqueta de este anaquel (puede ser un producto).
 */
export function leerEtiqueta(
  codigo: string,
  anaquel: { code: string; niveles?: readonly NivelDeLaCola[] | null } | null | undefined,
): { tipo: 'nivel'; nivel: NivelDeLaCola } | { tipo: 'anaquel' } | { tipo: 'nivel_desconocido'; codigo: string } | null {
  if (!anaquel || !esEtiquetaDelAnaquel(codigo, anaquel.code)) return null;
  const c = normal(codigo);
  if (c === normal(anaquel.code)) return { tipo: 'anaquel' };
  const nivel = (anaquel.niveles ?? []).find((n) => normal(n.code) === c);
  return nivel ? { tipo: 'nivel', nivel } : { tipo: 'nivel_desconocido', codigo: c };
}

/** Un nivel de la tira, con lo que la pantalla sabe además de lo que dijo el servidor. */
export interface NivelDeLaTira extends NivelDeLaCola {
  /** Es donde la persona está contando ahora. */
  actual: boolean;
}

/**
 * La tira: el estado del servidor (al entregar el rack) más lo que esta persona capturó después en
 * este teléfono (una captura viva con ese nivel lo vuelve `contado`). Un nivel que el servidor dio
 * por contado sigue contado aunque aquí no haya captura (pudo contarlo quien se unió al rack).
 */
export function tiraDeNiveles(
  rack: { aisle_id: string | null; pass: number; niveles?: readonly NivelDeLaCola[] | null } | null | undefined,
  capturas: readonly CapturaConNivelLocal[],
  countId: string | null,
  nivelActual: string | null,
): NivelDeLaTira[] {
  if (!rack?.niveles?.length) return [];
  const contadosAqui = new Set(
    capturas
      .filter((c) => !c.deshecha && c.count_id === countId && (c.aisle_id ?? null) === (rack.aisle_id ?? null) && c.capture_pass === rack.pass && !!c.bin_id)
      .map((c) => c.bin_id as string),
  );
  return rack.niveles.map((n) => ({
    ...n,
    estado: contadosAqui.has(n.bin_id) ? 'contado' : n.estado,
    actual: n.bin_id === nivelActual,
  }));
}

/** Los niveles que «Terminé» tiene que preguntar: los pendientes de la tira. */
export function nivelesSinVisitar(tira: readonly NivelDeLaTira[]): NivelDeLaTira[] {
  return tira.filter((n) => n.estado === 'pendiente');
}

/** Con qué nivel arranca un rack recién confirmado sin etiqueta: el primero pendiente, o el primero. */
export function nivelInicial(tira: readonly NivelDeLaCola[]): NivelDeLaCola | null {
  return tira.find((n) => n.estado === 'pendiente') ?? tira[0] ?? null;
}

/** «nivel 2 de 5». Sin niveles en el mapa, nada (no se inventa un nivel). */
export function rotuloDelNivel(tira: readonly NivelDeLaCola[], binId: string | null): string | null {
  if (!tira.length) return null;
  const i = tira.findIndex((n) => n.bin_id === binId);
  // (auditoría visual del PM, 11) Antes de la etiqueta se dice QUÉ hacer, no «elige el nivel (5)».
  if (i < 0) return 'Escanea la etiqueta de un nivel';
  const n = tira[i];
  return `nivel ${n.nivel ?? i + 1} de ${tira.length}`;
}

/** Lo que el texto accesible dice de cada nivel (el color nunca es el único portador). */
export function textoDelEstado(estado: NivelDeLaCola['estado']): string {
  return estado === 'contado' ? 'contado' : estado === 'vacio' ? 'vacío' : 'pendiente';
}

/** Una respuesta de la ventana de niveles sin visitar. */
export type RespuestaDeNivel = 'vacio' | 'falta';

/**
 * La ventana de «Terminé»: con cada nivel contestado `vacio`, se cierra el rack mandando esos niveles.
 * Si alguno es `falta`, no se cierra: la persona vuelve a ese nivel. `null` = falta contestar alguno.
 */
export function decisionDeCierre(
  preguntados: readonly { bin_id: string }[],
  respuestas: Readonly<Record<string, RespuestaDeNivel | undefined>>,
): { cerrar: true; niveles_vacios: string[] } | { cerrar: false; volver_a: string } | null {
  const falta = preguntados.find((n) => respuestas[n.bin_id] === 'falta');
  if (falta) return { cerrar: false, volver_a: falta.bin_id };
  if (preguntados.some((n) => respuestas[n.bin_id] !== 'vacio')) return null;
  return { cerrar: true, niveles_vacios: preguntados.map((n) => n.bin_id) };
}

/** `[ICR.Z1.3]` El vocabulario del piso: la vuelta se dice «primer conteo», nunca «vuelta 1» ni «fase». */
export function nombreDeVuelta(pass: number | null | undefined): string {
  return pass === 1 ? 'primer conteo' : pass === 2 ? 'segundo conteo' : pass === 3 ? 'reconteo' : 'conteo';
}

/**
 * ⭐ `[ICR.Z1.3]` **Qué hacer ahora, en una línea** (criterio de Edgar, 2026-12-02: usuarios sin
 * capacitación). Sale del estado, no se escribe a mano en cada rama de la plantilla.
 */
export function instruccionDelContador(e: {
  anaquel: string | null;
  porConfirmar: boolean;
  tira: readonly NivelDeLaTira[];
  nivelActual: string | null;
  productoEnPantalla: string | null;
  preguntandoNiveles: boolean;
}): string {
  if (!e.anaquel) return 'Escanea un producto';
  if (e.porConfirmar) return `Ve al anaquel ${e.anaquel} y escanea la etiqueta de su nivel 1`;
  if (e.preguntandoNiveles) return `Contesta por cada nivel de ${e.anaquel} que no contaste`;
  // (auditoría visual del PM, 14) En palabras del piso: «escribe» y el botón que se toca.
  if (e.productoEnPantalla) return 'Escribe cuántas hay y toca Anotar';
  if (!e.tira.length) return `Escanea un producto del anaquel ${e.anaquel}`;
  const i = e.tira.findIndex((n) => n.bin_id === e.nivelActual);
  if (i < 0) return `Escanea la etiqueta del nivel ${e.tira[0].nivel ?? 1} de ${e.anaquel}`;
  const n = e.tira[i];
  const num = n.nivel ?? i + 1;
  if (n.estado !== 'contado') return `Escanea un producto del nivel ${num}`;
  const siguiente = e.tira.slice(i + 1).find((x) => x.estado === 'pendiente') ?? e.tira.find((x) => x.estado === 'pendiente' && x.bin_id !== n.bin_id);
  return siguiente
    ? `¿Terminaste el nivel ${num}? Escanea la etiqueta del nivel ${siguiente.nivel ?? ''}`.trim()
    : `¿Terminaste el nivel ${num}? Toca «Terminé»`;
}

/** Ventana entre teclas por debajo de la cual es un lector, no una persona (un lector teclea a < 10 ms). */
export const MS_ENTRE_TECLAS_DEL_LECTOR = 35;

/**
 * ⛔ `[ICR.Z1.3]` **El Enter del lector nunca confirma una cantidad.** `tiempos` son los instantes de
 * las teclas de dígito tecleadas en la cantidad desde la última pausa. TRES o más a ritmo de lector
 * (caso medido: `00203` cayó como cantidad 203, `[IC.F7]`), o una cantidad de 8 dígitos enteros o
 * más, es un código de barras que cayó en la cantidad. ⚠️ Los 35 ms son NO MEDIDOS con el lector real
 * de las sucursales: se calibran con la bitácora del primer conteo.
 */
export function pareceEscaneoEnCantidad(tiempos: readonly number[], cantidad: number | null | undefined): boolean {
  if (cantidad != null && Math.trunc(Math.abs(cantidad)).toString().length >= 8) return true;
  if (tiempos.length < 3) return false;
  for (let i = 1; i < tiempos.length; i++) if (tiempos[i] - tiempos[i - 1] > MS_ENTRE_TECLAS_DEL_LECTOR) return false;
  return true;
}

/**
 * ⭐ `[ICR.8E.14]` Desde cuánto se pregunta «¿Seguro que son 1,200 piezas?». Medido en los inventarios 13+13 reales: lo
 * bien contado nunca pasó de 500 en una captura, y los dos errores del 27-dic eran claves de producto tecleadas como
 * cantidad (de cinco cifras). ⛔ Es fijo a propósito: compararlo con lo esperado le diría a quien cuenta qué dice Kepler.
 */
export const CANTIDAD_QUE_SE_PREGUNTA = 1000;

/** La cantidad que hay que confirmar antes de anotar, o `null`. En una captura mixta se mira cada parte, no la suma. */
export function cantidadQueSePregunta<T extends { cantidad: number | null | undefined }>(partes: readonly T[]): T | null {
  return partes.find((p) => Number(p.cantidad ?? 0) >= CANTIDAD_QUE_SE_PREGUNTA) ?? null;
}

/*
  ⛔ `[ICR.13+13.O5]` (D4) **Un nivel es vacío sólo si alguien lo confirma.**

  Aquí vivía la regla del 2026-12-02: un nivel cuya etiqueta se escaneó —o se tocó en la tira— y que no tenía
  captura se declaraba vacío SOLO, sin preguntar (un toque menos por nivel). Dejaba pasar el caso que más cuesta:
  escanear la etiqueta, distraerse y tocar «Terminé». Ese nivel quedaba en la base como «vacío, confirmado por
  Fulano» sin que Fulano hubiera dicho nada, y el método 13+13 lo lee como un hecho. Se retira: «Terminé» pregunta
  por TODO nivel sin captura (`nivelesSinVisitar`), sin excepción.

  Y «Todos están vacíos» deja de cerrar: MARCA cada nivel a la vista, y el cierre lo pide otro botón, que nombra
  los niveles que se van a guardar como vacíos.
*/

/** «Todos están vacíos»: la respuesta «vacío» para cada nivel preguntado. ⛔ Marcar no es cerrar. */
export function marcarTodosVacios(preguntados: readonly { bin_id: string }[]): Record<string, RespuestaDeNivel> {
  const r: Record<string, RespuestaDeNivel> = {};
  for (const n of preguntados) r[n.bin_id] = 'vacio';
  return r;
}

/** ¿Cada nivel preguntado está marcado «vacío»? Sin niveles preguntados, no: no hay nada que confirmar. */
export function todosMarcadosVacios(
  preguntados: readonly { bin_id: string }[],
  respuestas: Readonly<Record<string, RespuestaDeNivel | undefined>>,
): boolean {
  return preguntados.length > 0 && preguntados.every((n) => respuestas[n.bin_id] === 'vacio');
}

/**
 * Una respuesta en la ventana de niveles: las respuestas como quedan y, si con ESTA respuesta se decide algo, la
 * decisión (`decisionDeCierre`).
 *
 * ⛔ Volver a tocar «Vacío» en un nivel que ya estaba marcado no decide nada. Después de «Todos están vacíos»
 * todos están marcados, y ese toque cerraría el anaquel por la puerta de atrás: ahí cierra sólo el botón que
 * nombra los niveles. Contestar «Vacío» nivel por nivel sí cierra al contestar el último: cada nivel tuvo su toque.
 */
export function responderUnNivel(
  preguntados: readonly { bin_id: string }[],
  respuestas: Readonly<Record<string, RespuestaDeNivel | undefined>>,
  binId: string,
  respuesta: RespuestaDeNivel,
): { respuestas: Record<string, RespuestaDeNivel>; decision: ReturnType<typeof decisionDeCierre> } {
  const yaEstabaVacio = respuesta === 'vacio' && respuestas[binId] === 'vacio';
  const nuevas: Record<string, RespuestaDeNivel> = {};
  for (const [k, v] of Object.entries(respuestas)) if (v) nuevas[k] = v;
  nuevas[binId] = respuesta;
  return { respuestas: nuevas, decision: yaEstabaVacio ? null : decisionDeCierre(preguntados, nuevas) };
}

/**
 * El texto del botón que confirma los vacíos: NOMBRA los niveles, para que quien lo toca lea lo que va a guardar.
 * «Confirmar vacío: nivel 4» · «Confirmar vacíos: niveles 3, 4 y 5». Sin número de nivel, su código.
 */
export function textoConfirmarVacios(niveles: readonly { nivel: number | null; code: string }[]): string {
  const nombres = niveles.map((n) => String(n.nivel ?? n.code));
  if (!nombres.length) return '';
  if (nombres.length === 1) return `Confirmar vacío: nivel ${nombres[0]}`;
  return `Confirmar vacíos: niveles ${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

/**
 * ⛔ `[ICR.13+13.O5]` (D5) **El anaquel no se cierra con capturas por subir.** Lo que se le dice a quien tocó
 * «Terminé»; `null` = no falta nada, se puede cerrar.
 *
 * ⛔ Un número que no se pudo leer NO es cero: si la base del teléfono no dejó contar, se dice y no se cierra.
 */
export function avisoPorSubir(porSubir: number | null | undefined, boton = 'Terminé'): string | null {
  // (revisión a ciegas, H10) `boton` = el que la persona tocó: «Sí, está vacío» pasa por la misma compuerta.
  if (typeof porSubir !== 'number' || !Number.isInteger(porSubir) || porSubir < 0) return `No se pudo revisar si todo subió. Toca «${boton}» otra vez.`;
  if (porSubir === 0) return null;
  return porSubir === 1 ? `Falta 1 captura por subir. Toca «${boton}» cuando suba.` : `Faltan ${porSubir} capturas por subir. Toca «${boton}» cuando suban.`;
}

/**
 * ⛔ `[ICR.13+13.O5]` (revisión a ciegas, H1) **Un nivel con una captura que no ha entrado NO se pregunta «¿vacío?».**
 *
 * La tira del teléfono da por contado un nivel en cuanto tiene una captura local, haya subido o no. Si esa captura
 * se quedó en el teléfono (espera a que la persona diga el producto o la unidad, o el servidor la rechazó), el
 * servidor ve el nivel sin contar y se niega a cerrar. La pantalla contestaba preguntando «Nivel 3: ¿vacío?» por un
 * nivel que la persona SÍ contó: un toque en «Vacío» lo declaraba vacío con su nombre y con mercancía.
 *
 * De los niveles que se iban a preguntar, devuelve los que tienen en este teléfono una captura de ESTE anaquel y
 * ESTA vuelta que el servidor no tiene. `sinEntrar` = las capturas del folio sin subir ni descartar (sin los deshacer).
 */
export function nivelesConCapturaSinEntrar<T extends { bin_id: string }>(
  preguntados: readonly T[],
  sinEntrar: readonly { bin_id?: string | null; aisle_id?: string | null; capture_pass?: number | null }[],
  rack: { aisle_id: string | null; pass: number },
): T[] {
  const niveles = new Set(
    sinEntrar
      .filter((c) => !!c.bin_id && (c.aisle_id ?? null) === (rack.aisle_id ?? null) && c.capture_pass === rack.pass)
      .map((c) => c.bin_id as string),
  );
  return preguntados.filter((n) => niveles.has(n.bin_id));
}

/** `[ICR.13+13.O5]` (H1) Lo que se dice en lugar de preguntar «¿vacío?». `null` = ningún nivel en ese caso. */
export function avisoCapturaSinEntrar(niveles: readonly { nivel: number | null; code: string }[]): string | null {
  const nombres = niveles.map((n) => String(n.nivel ?? n.code));
  if (!nombres.length) return null;
  // (segunda revisión a ciegas) Decía «Revisa los avisos de arriba»: están plegados bajo el chip «Falta que hagas
  // algo», y un escaneo «sin nombre» lo destraba el supervisor (o la persona, si sabe qué producto es). Se dice
  // dónde y a quién.
  if (nombres.length === 1) return `El nivel ${nombres[0]} tiene una captura que no ha entrado al folio. ${COMO_SE_DESTRABA.una} Luego toca «Terminé».`;
  return `Los niveles ${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]} tienen capturas que no han entrado al folio. ${COMO_SE_DESTRABA.varias} Luego toca «Terminé».`;
}

// (tercera revisión a ciegas) «Si no sube sola»: en un folio de dos vueltas la captura puede estar sólo esperando
// señal, y entonces no hay nada que resolver ni chip que abrir. La frase vale para los dos casos.
const COMO_SE_DESTRABA = {
  una: 'Si no sube sola, resuélvela en «Falta que hagas algo» o avisa a tu supervisor.',
  varias: 'Si no suben solas, resuélvelas en «Falta que hagas algo» o avisa a tu supervisor.',
} as const;

/**
 * ⛔ `[ICR.13+13.O5]` (segunda revisión a ciegas, H-F) Cuántas capturas de ESTE anaquel y ESTA vuelta tiene el
 * teléfono que el servidor no tiene, con nivel o sin él. Con una sola, el anaquel no se puede declarar vacío: el
 * servidor no la ve —por eso no lo impide— y la lista local con la que la pantalla ofrece «vacío» puede faltar.
 */
export function capturasSinEntrarDelAnaquel(
  sinEntrar: readonly { aisle_id?: string | null; capture_pass?: number | null }[],
  rack: { aisle_id: string | null; pass: number },
): number {
  return sinEntrar.filter((c) => (c.aisle_id ?? null) === (rack.aisle_id ?? null) && c.capture_pass === rack.pass).length;
}

/** `[ICR.13+13.O5]` (H-F) Lo que se dice en lugar de cerrar el anaquel como vacío. `null` = no hay ninguna. */
export function avisoAnaquelConCapturaSinEntrar(n: number): string | null {
  if (!(n > 0)) return null;
  return n === 1
    ? `Este anaquel no está vacío: tiene una captura que no ha entrado al folio. ${COMO_SE_DESTRABA.una}`
    : `Este anaquel no está vacío: tiene ${n} capturas que no han entrado al folio. ${COMO_SE_DESTRABA.varias}`;
}

/** `[ICR.13+13.O5]` (H-F) La cola del teléfono no se pudo leer: ni se pregunta «¿vacío?» ni se cierra a ciegas. */
export function avisoColaSinLeer(boton = 'Terminé'): string {
  return `No se pudo revisar lo que este teléfono tiene sin subir. Toca «${boton}» otra vez.`;
}

/**
 * `[ICR.13+13.O5]` (segunda revisión a ciegas, H-H) El servidor dice que este anaquel ya no lo tiene esta persona
 * (lo cerró un intento que el teléfono dio por perdido, o lo soltó el supervisor). ⚠️ Se reconoce por la FRASE: el
 * servidor no manda un código propio para este rechazo. Si la frase cambia, la pantalla vuelve a lo de antes: se
 * queda en ese anaquel hasta recargar.
 */
export function esRackNoTomado(e: unknown): boolean {
  const x = e as { status?: unknown; error?: { message?: unknown } } | null | undefined;
  return x?.status === 409 && typeof x?.error?.message === 'string' && /No tienes ese rack tomado/.test(x.error.message);
}

/**
 * ⭐ `[ICR.FL.C5]` La unidad junto a un número, con su NOMBRE: «3 cajas», «1 pieza», «2 paquetes», «5 kilos».
 * Edgar, 2026-12-24: palabras completas en Contar y Recontar. Reemplaza su criterio del 2-dic («podemos abreviar a
 * pza, cja, paq»). La sigla sale de la ficha de Kepler de la sucursal (`unidadesDeConteo`).
 * ⛔ Sin unidad NO se rellena «piezas» (decía «2 piezas» de un producto que Kepler lleva en paquetes): devuelve ''
 * y el número va solo. Sin cantidad, en plural; para nombrar una sola («Caja de 24 piezas») se pide con 1.
 */
export function palabraDeUnidad(unidad: string | null | undefined, cantidad?: number | null): string {
  return nombreDeUnidad(unidad, cantidad);
}

/** «3 cajas» · «12» (sin unidad conocida, el número solo: nunca un «piezas» inventado). Puro. */
export function cantidadConUnidad(cantidad: number | string | null | undefined, unidad: string | null | undefined): string {
  const palabra = palabraDeUnidad(unidad, Number(cantidad));
  return palabra ? `${cantidad} ${palabra}` : String(cantidad ?? '');
}

/**
 * La unidad con su NOMBRE, para frases sin número («¿La caja trae 24?»). Sin unidad → ''.
 */
export function nombreDeUnidad(unidad: string | null | undefined, cantidad?: number | null): string {
  const u = String(unidad ?? '').trim().toUpperCase();
  const uno = cantidad === 1;
  // `[ICR.UM.1]` Las de Kepler se nombran como en la tabla del contrato; aquí sólo quedan otras formas de escribirlas.
  const m = unidadDeMedida(u);
  if (m) return uno ? m.singular : m.plural;
  const tabla: Record<string, [string, string]> = {
    PIEZA: ['pieza', 'piezas'], PIEZAS: ['pieza', 'piezas'], CJ: ['caja', 'cajas'], KILO: ['kilo', 'kilos'],
    DIS: ['exhibidor', 'exhibidores'], DSP: ['exhibidor', 'exhibidores'], BOL: ['bolsa', 'bolsas'], BOLSA: ['bolsa', 'bolsas'],
    BULTO: ['bulto', 'bultos'], CUBETA: ['cubeta', 'cubetas'],
  };
  const p = tabla[u];
  return p ? p[uno ? 0 : 1] : u.toLowerCase();
}


/** La tarjeta «Anotado» (contrato de pantalla §3): qué, cuánto en su unidad, dónde y lo que lleva. */
export interface Anotado {
  scan_uuid: string;
  /** `[ICR.R2d]` Se anotó con el botón «No hay» (D16): la tarjeta lo dice con esas palabras, no «0 piezas». */
  noHay?: boolean;
  nombre: string;
  cantidad: number;
  unidad: string | null;
  /** Piezas equivalentes; `null` = la unidad es la pieza o no se sabe (ver `sinEquivalencia`). */
  piezas: number | null;
  /** `[ICR.Z1.23]` La unidad base de la ficha de Kepler, para decir el equivalente («= 24 piezas»). */
  unidadBase?: string | null;
  sinEquivalencia: boolean;
  anaquel: string | null;
  nivel: string | null;
  /** Lo que lleva de ese producto en ese anaquel (en la unidad de la captura si todas coinciden). */
  llevas: number | null;
  sumo: boolean;
  sinSenal: boolean;
  /** ⭐ `[ICR.Z1.4]` Captura mixta: «3 cajas + 7 piezas» (manda sobre cantidad y unidad al decir cuánto). */
  partesTexto?: string | null;
  /** ⭐ `[ICR.Z1.17]` Anotado sin nombre (código que nadie conoce): lo nombra el supervisor. */
  sinNombre?: boolean;
}

/** Las líneas de la tarjeta «Anotado», en palabras. Puro. */
export function lineasDeAnotado(a: Anotado): { titulo: string; cuanto: string; llevas: string | null; senal: string | null } {
  const cuanto = a.partesTexto ? a.partesTexto : cantidadConUnidad(a.cantidad, a.unidad);
  const extra = a.sinEquivalencia
    ? ' (falta saber cuánto trae: avisa al supervisor)'
    : a.piezas != null ? ` (= ${cantidadConUnidad(a.piezas, a.unidadBase)})` : '';
  const donde = a.anaquel ? ` en ${a.anaquel}${a.nivel ? ` · ${a.nivel}` : ''}` : '';
  // ⭐ `[ICR.R2d]` «Anotado: Kinder · No hay en TC06 · nivel 2».
  if (a.noHay)
    return { titulo: `Anotado: ${a.nombre}`, cuanto: `No hay${donde}`, llevas: null, senal: a.sinSenal ? 'Se sube cuando vuelva la señal' : null };
  // `[ICR.Z1.17]` «Anotado sin nombre: 12 piezas en TC06 · nivel 2. El supervisor le pone nombre.»
  if (a.sinNombre)
    return {
      titulo: 'Anotado sin nombre',
      cuanto: `${cuanto}${donde}. El supervisor le pone nombre.`,
      llevas: null,
      senal: a.sinSenal ? 'Se sube cuando vuelva la señal' : null,
    };
  return {
    titulo: `Anotado: ${a.nombre}`,
    cuanto: (a.sumo ? `Sumaste ${cuanto}` : cuanto) + extra + donde,
    llevas: a.llevas != null && a.sumo ? `Llevas aquí: ${cantidadConUnidad(a.llevas, a.unidad)}` : null,
    senal: a.sinSenal ? 'Se sube cuando vuelva la señal' : null,
  };
}

/** Un botón de unidad del segmentado. */
/**
 * Un botón de unidad. `etiqueta` es lo que se ve; `completa` lo que se lee (aria-label) y lo que se ve
 * cuando cabe. (Auditoría visual del PM, ronda 3, pm-64) Con TRES unidades más «Otra», «Paquetes de 10»
 * y «Cajas de 24» se partían en dos renglones a 390 px y empujaban «Anotar» bajo el teclado: entonces
 * se ve sólo la unidad («Paquetes», «Cajas») y el factor lo dice la cuenta de abajo («¿La caja trae 24?»).
 */
export interface BotonDeUnidad { unit: string; etiqueta: string; completa: string }

const mayuscula = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * ⭐ `[ICR.Z1.3]` Contrato de pantalla §2 fila 5: **la unidad como botones**, no como menú:
 * `Pieza · Caja de 24 piezas · Paquete de 6 piezas`. Más de 3 → las 3 más usadas con ESTE producto en este
 * teléfono (`usadas`, la más reciente primero) y lo demás detrás de «Otra». Sin uso, la nativa
 * primero y luego de menor a mayor. Una unidad sin factor conocido lo DICE: «Caja (no sé cuánto trae)».
 */
export function botonesDeUnidad(
  unidades: readonly { unit: string; factor: number | null; es_nativa?: boolean }[],
  usadas: readonly string[] = [],
  /** `[ICR.RD13]` Cuántos botones caben. Contar deja 3 y su «Otra»; Recontar los muestra todos (no tiene «Otra»). */
  maximo = 3,
): { botones: BotonDeUnidad[]; hayMas: boolean } {
  const usos = new Map<string, number>();
  for (const u of usadas) usos.set(u.toUpperCase(), (usos.get(u.toUpperCase()) ?? 0) + 1);
  const orden = [...unidades].sort((a, b) =>
    (usos.get(b.unit.toUpperCase()) ?? 0) - (usos.get(a.unit.toUpperCase()) ?? 0)
    || Number(!!b.es_nativa) - Number(!!a.es_nativa)
    || (a.factor ?? Number.MAX_SAFE_INTEGER) - (b.factor ?? Number.MAX_SAFE_INTEGER));
  const nativa = unidades.find((u) => u.es_nativa)?.unit ?? null;
  const elegidas = orden.slice(0, maximo);
  const cabeLaLarga = elegidas.length < 3;
  const botones = elegidas.map((u) => {
    const una = mayuscula(palabraDeUnidad(u.unit, 1));
    const completa = u.es_nativa || u.factor === 1
      ? una
      : u.factor != null ? `${una} de ${cantidadConUnidad(u.factor, nativa)}` : `${una} (no sé cuánto trae)`;
    return { unit: u.unit, etiqueta: cabeLaLarga ? completa : una, completa };
  });
  return { botones, hayMas: unidades.length > maximo };
}

/**
 * (Auditoría visual del PM, ronda 3) La verificación del factor en UNA línea, como pregunta que se
 * contesta mirando la caja: «¿La caja trae 24? Si no, toca otra unidad.» Antes eran dos renglones
 * («Verifica que 1 caja traiga 24 piezas. Si no, toca otra unidad y avisa al supervisor.»).
 */
export function preguntaDelFactor(unidad: string | null | undefined, factor: number): string {
  const una = nombreDeUnidad(unidad, 1);
  const femeninas = new Set(['caja', 'bolsa', 'pieza']);
  const articulo = femeninas.has(una) ? 'La' : 'El';
  const n = Number.isInteger(factor) ? String(factor) : String(+factor.toFixed(3));
  return `¿${articulo} ${una} trae ${n}? Si no, toca otra unidad.`;
}
