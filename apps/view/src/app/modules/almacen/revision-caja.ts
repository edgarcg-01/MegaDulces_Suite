/**
 * `[MCP.10]` La revisión en caja, del lado de la pantalla y sin Angular: qué producto se está
 * revisando, qué hace cada botón y qué se manda al terminar. Se prueba sola (revision-caja.spec.ts).
 *
 * Pensado para cajeras mayores (David, 2026-10-29): UN producto a la vez, resaltado; los botones son para
 * cuando algo no cuadra. `[MCP.31]` (David, 2026-11-24): lo normal ya no es un toque sino ESCANEAR el producto.
 *
 * `[MCP.42]` (David, 2026-12-09: «sin botón, no se lo pueden saltar»): escanear, teclear el SKU o buscar sólo
 * IDENTIFICA el producto; la cantidad la teclea SIEMPRE la cajera, y lo que se cobra es lo que contó. Ya no hay
 * «bien» ni «completar» de un toque. Hasta aquí un escaneo marcaba el renglón con lo PEDIDO: escanear una de las
 * dos piezas que llegaron cobraba las tres pedidas, y escanear después de contar pisaba el conteo.
 */
import type { OrderLineRemovalRequest, PresaleReviewAddCandidate, PresaleReviewFinishRequest, PresaleReviewIdentifiedBy, PresaleReviewLine, PresaleReviewMatch } from '@megadulces/contracts';
import { RANGO_COINCIDENCIA, coincidenciaDeCodigo, identificacionDe } from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';

/**
 * Estado de un renglón en la pantalla.
 *  · `por_revisar` — vino completo según el surtidor; falta que la cajera lo confirme.
 *  · `falta` — vienen menos de lo pedido: pedírselo al surtidor o confirmar que no hay.
 *  · `sobra` — vinieron de más: devolverle lo que sobra al surtidor.
 *  · `bien` / `completo` / `nohay` / `devuelto` — ya resuelto.
 *  · `vendido` — `[MCP.46]` vino de más y el cliente se lo quedó: se cobra todo lo contado.
 */
export type EstadoRenglon = 'por_revisar' | 'falta' | 'sobra' | 'bien' | 'completo' | 'nohay' | 'devuelto' | 'vendido' | 'quitado';

/** `[MCP.46]` Lo que la caja pone EN LUGAR de un faltante (identificado y contado como cualquier renglón). */
export interface SustitutoCaja {
  product_id: string;
  product_name: string;
  sku: string | null;
  unit: string;
  factor: number;
  /** Lo que contó, en `unit`. */
  contado: number;
  /** Cómo lo identificó. `null` sólo con `mismo`: es el renglón que ya se contó. */
  por: Identificacion | null;
  /** `[MCP.50]` El MISMO producto del renglón en una presentación más chica (no llegó la caja completa). */
  mismo?: true;
}

export interface MarcaRenglon {
  estado: EstadoRenglon;
  /** Cuántos vienen de verdad, en la unidad mostrada. Antes de contar, lo que dejó el surtidor. */
  vienen: number;
  /** «Seguir con otro»: se espera al surtidor y el renglón pasa al final. */
  despues: boolean;
  /** `[MCP.42]` Lo que tecleó la cajera; `null`/ausente = todavía no lo cuenta (y entonces no está resuelto). */
  contado?: number | null;
  /** `[MCP.42]` Cómo identificó el producto antes de contarlo. */
  por?: Identificacion | null;
  /** `[MCP.46]` Lo que se puso en su lugar (sólo en un faltante ya contado, que queda como «no hay»). */
  sustituto?: SustitutoCaja | null;
  /** `[MCP.54]` Pieza por pieza: cuántas veces se escaneó (cada escaneo es una pieza). Ausente = se tecleó. */
  escaneos?: number;
}

/**
 * `[MCP.54]` ¿Este renglón se cuenta escaneando pieza por pieza? Lo dice el servidor (`count_mode`, con el umbral que
 * contestó Dirección) y sólo si el producto tiene código de barras: sin código no se le pide lo imposible y se teclea.
 */
export const cuentaPiezaPorPieza = (l: PresaleReviewLine): boolean =>
  l.count_mode === 'pieza_por_pieza' && (l.codes?.length ?? 0) > 0;

/** `[MCP.42]` Cómo se identifica un producto en caja: escaneándolo, tecleando su SKU o buscándolo. */
export type Identificacion = Exclude<PresaleReviewIdentifiedBy, 'no_vino'>;

/**
 * `[MCP.42]` Hasta cuánto se puede cobrar de un renglón: lo pedido; si el surtido lo borró sin copia, sólo lo
 * surtido (no puede volver al pedido). Lo contado arriba del tope se devuelve. Misma regla que el servidor.
 */
export const topeDe = (l: PresaleReviewLine): number => (l.restorable ? l.ordered : Math.min(l.ordered, l.picked));

export interface ProgresoPedido {
  marcas: Record<string, MarcaRenglon>;
  /** Para «← Anterior»: cómo estaba cada renglón antes de cada toque. */
  hist: Array<{ key: string; antes: MarcaRenglon }>;
}

const RESUELTOS: ReadonlySet<EstadoRenglon> = new Set(['bien', 'completo', 'nohay', 'devuelto', 'vendido', 'quitado']);

/**
 * `[MCP.55]` ¿Se puede quitar del pedido? Sólo lo que llegó y ya se contó (más de 0): quitar lo que no llegó es
 * «No hay». Lo puesto en lugar de un faltante se deshace con «Anterior», no se quita aquí.
 * `[MCP.73]` También lo que llegó incompleto y todavía no se decide: el cliente puede no querer esa cantidad.
 */
export const puedeQuitarse = (m: MarcaRenglon | undefined): boolean =>
  !!m && (resuelto(m) || m.estado === 'falta') && m.estado !== 'quitado' && m.estado !== 'nohay' && (m.contado ?? 0) > 0 && !m.sustituto;

/** `[MCP.56]` La petición del vendedor, en una línea: «Pidió quitarlo Ana · Me equivoqué de producto: …». */
export function textoPideQuitar(rq: OrderLineRemovalRequest | null | undefined): string {
  if (!rq) return '';
  const quien = String(rq.by_name ?? '').trim();
  const nota = String(rq.reason_note ?? '').trim();
  return `${quien ? `Pidió quitarlo ${quien}` : 'El vendedor pidió quitarlo'} · ${rq.reason_label}${nota ? `: ${nota}` : ''}`;
}

/**
 * `[MCP.56]` El motivo con que la caja quita un renglón que el vendedor pidió quitar: «Lo pidió quitar el vendedor
 * o el cliente», con lo que dijo el vendedor como nota (recortada al tope de la nota).
 */
export function motivoAlQuitar(rq: OrderLineRemovalRequest | null | undefined, tope: number): { reason: string; note: string } {
  const nota = rq ? textoPideQuitar(rq) : '';
  return { reason: 'lo_pidio_quitar', note: nota.length > tope ? nota.slice(0, tope) : nota };
}

/** `[MCP.46]` ¿Se puede cambiar este faltante por otro producto? Ya contado, corto y con renglón vivo. */
export const puedeCambiarse = (l: PresaleReviewLine, m: MarcaRenglon | undefined): boolean =>
  !!m && m.contado != null && m.estado === 'falta' && l.restorable && !l.key.startsWith('borrado:');

/**
 * `[MCP.73]` ¿Se le pregunta al cliente si quiere esa cantidad? Se contó algo, pero menos de lo pedido (David, 2026-12-16:
 * «no se completa todo el producto, pero le vendemos lo que hay»). Con 0 no hay nada que vender: ahí va «No hay».
 */
export const preguntaCantidad = (m: MarcaRenglon | undefined): boolean => m?.estado === 'falta' && (m.contado ?? 0) > 0;

/** `[MCP.46]` ¿Puede el cliente quedarse con lo que vino de más? Ya contado, sobra y con renglón vivo. */
export const puedeQuedarse = (l: PresaleReviewLine, m: MarcaRenglon | undefined): boolean =>
  !!m && m.contado != null && m.estado === 'sobra' && l.restorable && !l.key.startsWith('borrado:');
/** `[MCP.42]` Resuelto = decidido Y contado: un renglón sin conteo (p. ej. de un progreso guardado antes) se vuelve a contar. */
export const resuelto = (m: MarcaRenglon | undefined): boolean => !!m && RESUELTOS.has(m.estado) && m.contado != null;

/** De dónde parte cada renglón: lo que dejó el surtidor contra lo pedido. */
export function estadoPorCantidad(ordered: number, vienen: number, eraFalta: boolean): EstadoRenglon {
  if (vienen < ordered) return 'falta';
  if (vienen > ordered) return 'sobra';
  return eraFalta ? 'completo' : 'bien';
}

export function progresoInicial(lines: PresaleReviewLine[]): ProgresoPedido {
  const marcas: Record<string, MarcaRenglon> = {};
  for (const l of lines) marcas[l.key] = { estado: l.picked < l.ordered ? 'falta' : 'por_revisar', vienen: l.picked, despues: false, contado: null, por: null };
  return { marcas, hist: [] };
}

/**
 * El renglón que se está revisando. `null` = todos listos.
 *
 * `[MCP.10.2]` Si la cajera TOCÓ un producto de la lista (`elegido`) y sigue sin resolver, es ése: el
 * surtidor acomoda el carrito por cómo es el producto (lo blando arriba, lo duro abajo), no en el
 * orden del pedido, y ella revisa lo que saca. Si no tocó nada, o lo que tocó ya se resolvió, el
 * primero sin resolver que no se dejó para después, como siempre.
 */
export function renglonActual(lines: PresaleReviewLine[], p: ProgresoPedido, elegido: string | null = null): PresaleReviewLine | null {
  const pendientes = lines.filter((l) => !resuelto(p.marcas[l.key]));
  const tocado = elegido === null ? undefined : pendientes.find((l) => l.key === elegido);
  return tocado ?? pendientes.find((l) => !p.marcas[l.key]?.despues) ?? pendientes[0] ?? null;
}

export const resueltos = (lines: PresaleReviewLine[], p: ProgresoPedido): number => lines.filter((l) => resuelto(p.marcas[l.key])).length;

/**
 * `[MCP.10.3]` Lo que pasó con lo que se escaneó o escribió.
 *  · `identificado` — `[MCP.42]` es un producto pendiente de este pedido: la pantalla pide cuántos vienen. Nunca
 *    marca nada solo, ni con lo pedido ni con lo surtido. `por` dice cómo se identificó (código, SKU o búsqueda).
 *  · `ya_revisado` · `varios` (más de un pendiente coincide: no se adivina) · `no_es` (no es de este pedido:
 *    la pantalla lo busca en los otros pedidos por revisar).
 */
export type Escaneo =
  | { tipo: 'vacio' }
  | { tipo: 'identificado'; line: PresaleReviewLine; por: Identificacion }
  | { tipo: 'ya_revisado'; line: PresaleReviewLine }
  | { tipo: 'varios'; lines: PresaleReviewLine[]; match: PresaleReviewMatch }
  | { tipo: 'no_es' };

/**
 * `[MCP.10.3]` Lo escaneado o escrito contra los renglones del pedido. Primero por código o SKU con la
 * regla compartida con el servidor (`coincidenciaDeCodigo`: el código exacto manda, luego el SKU, luego el
 * código sin ceros a la izquierda) y, si nada coincide, por nombre con el buscador compartido de la suite
 * (cada palabra, sin acentos). Sólo cuenta la forma más segura que haya coincidido.
 *
 * `[MCP.42]` (David, 2026-12-09) Lo escaneado o escrito SÓLO identifica: el producto pendiente que coincide se
 * devuelve como `identificado` y la pantalla pide cuántos vienen. Ya no marca «bien» ni «completo» con lo pedido
 * (eso era `[MCP.31]`, «un escaneo = todo el renglón», y cobraba lo que no llegó). El progreso no cambia aquí.
 */
export function alEscanear(
  lines: PresaleReviewLine[], p: ProgresoPedido, texto: string,
): { escaneo: Escaneo; progreso: ProgresoPedido } {
  const q = String(texto ?? '').trim();
  if (!q) return { escaneo: { tipo: 'vacio' }, progreso: p };
  type Hallado = { l: PresaleReviewLine; match: PresaleReviewMatch; factor: number | null };
  const porCodigo: Hallado[] = [];
  for (const l of lines) {
    const c = coincidenciaDeCodigo(q, l.codes ?? [], l.sku ?? null);
    if (c) porCodigo.push({ l, match: c.match, factor: c.factor });
  }
  let hallados: Hallado[];
  if (porCodigo.length) {
    const mejor = Math.max(...porCodigo.map((h) => RANGO_COINCIDENCIA[h.match]));
    hallados = porCodigo.filter((h) => RANGO_COINCIDENCIA[h.match] === mejor);
  } else {
    hallados = lines.filter((l) => coincideBusqueda(q, l.product_name, l.sku)).map((l) => ({ l, match: 'nombre' as const, factor: null }));
  }
  if (!hallados.length) return { escaneo: { tipo: 'no_es' }, progreso: p };
  const pendientes = hallados.filter((x) => !resuelto(p.marcas[x.l.key]));
  if (!pendientes.length) return { escaneo: { tipo: 'ya_revisado', line: hallados[0].l }, progreso: p };
  if (pendientes.length > 1) return { escaneo: { tipo: 'varios', lines: pendientes.map((x) => x.l), match: pendientes[0].match }, progreso: p };
  const { l, match } = pendientes[0];
  return { escaneo: { tipo: 'identificado', line: l, por: identificacionDe(match) }, progreso: p };
}

/**
 * `[MCP.77]` Lo que hace una lectura en el modo escáner. A diferencia de `alEscanear`, NO se detiene en lo ya revisado:
 * volver a escanear algo completo suma, y así se ve que sobra. Sólo el código exacto sabe cuánto trae; el SKU o el
 * código sin ceros identifican pero no suman (`no_suma`, se cuenta con − / +). Por nombre no se busca: no hay teclado.
 *  · `suma` — `n` unidades del renglón. · `no_suma` — es de este pedido pero esta lectura no cuenta (con el porqué).
 *  · `varios` — el código está en más de un renglón: no se adivina. · `no_es` — no es de este pedido.
 */
export type LecturaEscaner =
  | { tipo: 'vacio' }
  | { tipo: 'suma'; line: PresaleReviewLine; n: number }
  | { tipo: 'no_suma'; line: PresaleReviewLine; motivo: 'sin_factor' | 'unidad_suelta' | 'pieza_por_pieza'; texto: string }
  | { tipo: 'varios'; lines: PresaleReviewLine[] }
  | { tipo: 'no_es' };

export function lecturaEscaner(lines: PresaleReviewLine[], texto: string): LecturaEscaner {
  const q = String(texto ?? '').trim();
  if (!q) return { tipo: 'vacio' };
  const hallados: Array<{ l: PresaleReviewLine; match: PresaleReviewMatch; factor: number | null }> = [];
  for (const l of lines) {
    if (l.key.startsWith('borrado:') && !l.restorable) continue;
    const c = coincidenciaDeCodigo(q, l.codes ?? [], l.sku ?? null);
    if (c) hallados.push({ l, match: c.match, factor: c.factor });
  }
  if (!hallados.length) return { tipo: 'no_es' };
  const mejor = Math.max(...hallados.map((h) => RANGO_COINCIDENCIA[h.match]));
  const top = hallados.filter((h) => RANGO_COINCIDENCIA[h.match] === mejor);
  if (top.length > 1) return { tipo: 'varios', lines: top.map((h) => h.l) };
  const { l, factor, match } = top[0];
  const r = cuantoSumaLectura(l, match === 'codigo' ? factor : null);
  return 'n' in r ? { tipo: 'suma', line: l, n: r.n } : { tipo: 'no_suma', line: l, motivo: r.motivo, texto: r.texto };
}

/** `[MCP.77]` D2: lo que hace una lectura del lector mientras se agrega un producto. */
export type LecturaAgregar =
  | { tipo: 'suma'; piezas: number; unit: string; factor: number; cantidad: number }
  | { tipo: 'no_suma'; texto: string };

/**
 * `[MCP.77]` D2 («sí» de Edgar de palabra, vía el dev, 2026-12-21): en «Sólo escáner», al agregar un producto cada lectura
 * suma lo que trae su código. Se cuenta en piezas y queda en la presentación con precio más grande que cuadre exacto (D2.1);
 * un código sin factor no suma (D2.2) y uno de otro producto no se agrega (D2.3). Como en la revisión (`lecturaEscaner`),
 * sólo suma el código exacto: el SKU o el código sin ceros identifican, pero no dicen cuántas trae. Sin los códigos de
 * Kepler (`codes` ausente) no se adivina: se teclea. `piezasAntes` es lo que ya iba, en piezas.
 */
export function sumaAlAgregar(c: PresaleReviewAddCandidate, piezasAntes: number, texto: string): LecturaAgregar {
  const q = String(texto ?? '').trim();
  if (!c.codes) return { tipo: 'no_suma', texto: `No pude leer los códigos de Kepler de ${c.product_name}: teclea cuántos.` };
  const m = coincidenciaDeCodigo(q, c.codes, c.sku);
  if (!m) return { tipo: 'no_suma', texto: `«${q}» no es de ${c.product_name}: no se agregó. Agrega uno a la vez.` };
  if (m.match !== 'codigo') return { tipo: 'no_suma', texto: `Con el SKU no se sabe cuántas trae: escanea el código de barras o teclea cuántos.` };
  if (m.factor == null || !(m.factor > 0)) return { tipo: 'no_suma', texto: `Ese código de ${c.product_name} no dice cuántas piezas trae: teclea cuántos.` };
  const piezas = Math.round((Math.max(0, piezasAntes) + m.factor) * 1000) / 1000;
  const u = [...c.units].filter((x) => x.factor > 0).sort((a, b) => b.factor - a.factor)
    .find((x) => Math.abs(piezas / x.factor - Math.round(piezas / x.factor)) < 1e-9);
  if (!u) return { tipo: 'no_suma', texto: `${piezas} piezas de ${c.product_name} no cuadran en ninguna presentación con precio en esta sucursal: teclea cuántos.` };
  return { tipo: 'suma', piezas, unit: u.unit, factor: u.factor, cantidad: Math.round(piezas / u.factor) };
}

/**
 * `[MCP.31]` ¿Este renglón se puede revisar escaneándolo? No, si los códigos de Kepler no llegaron (`codes`
 * ausente: se DECLARA y no se le pide a la cajera algo imposible) o si el producto no tiene ningún código ni SKU.
 * Sólo entonces aparece el botón «a mano»: sin él ese pedido no se podría terminar nunca.
 */
export function sePuedeEscanear(l: PresaleReviewLine): boolean {
  if (l.codes === undefined) return false;
  return l.codes.length > 0 || !!String(l.sku ?? '').trim();
}

/**
 * `[MCP.10.3]` ¿Lo que se va escribiendo filtra la lista? Sí, salvo una ráfaga de dígitos larga: eso es el
 * lector a media lectura (un código de barras), y filtrar por él vaciaría la lista un instante en cada escaneo.
 */
export function filtraLaLista(texto: string): boolean {
  const t = String(texto ?? '').trim();
  return !!t && !/^\d{8,}$/.test(t);
}

/**
 * Lo que hace cada botón sobre UN renglón. Devuelve un progreso nuevo (no muta). `[MCP.42]` Ya no hay «bien» ni
 * «completar»: lo único que resuelve un renglón es CONTARLO (con cómo se identificó). «No hay» y «Ya los devolví»
 * deciden sobre un renglón YA contado; sin conteo no hacen nada.
 */
export type Accion =
  | { tipo: 'nohay' | 'devuelto' | 'despues' | 'quedar' }
  /** `escaneos`: sólo al devolver un renglón pieza por pieza a lo que ya se había escaneado («No quitar»). */
  | { tipo: 'contar'; vienen: number; por: Identificacion; escaneos?: number }
  /** `[MCP.54]` Un escaneo más del código de un renglón pieza por pieza: suma 1 a lo contado. */
  | { tipo: 'pieza' }
  /** `[MCP.55]` Llegó, pero el cliente o el vendedor ya no lo quiere: no se cobra y lo contado se devuelve. */
  | { tipo: 'quitar' }
  /**
   * `[MCP.65]` Quitar lo que el vendedor pidió quitar en cuanto se cuenta, aunque hayan llegado menos o de más. `conElConteo`:
   * contar y quitar fueron UN solo acto de la cajera, así que un solo «Anterior» deshace los dos.
   */
  | { tipo: 'quitar_pedido'; conElConteo?: boolean }
  | { tipo: 'sustituir'; sustituto: SustitutoCaja }
  /**
   * `[MCP.77]` Modo escáner: una lectura SUMA `n` unidades del renglón (las que trae el código, ver `cuantoSumaLectura`).
   * Es contar, no teclear: lo contado es la suma de lecturas y se identifica por código. `escaneos` lleva las lecturas.
   */
  | { tipo: 'leido'; n: number };

/**
 * `[MCP.77]` Cuántas unidades del renglón suma una lectura del escáner, o por qué no suma.
 *  · El código dice cuántas piezas base trae (`factor` de `coincidenciaDeCodigo`); el renglón, cuántas piezas base
 *    trae su unidad (`l.factor`). Suma `factor / l.factor`, y sólo si es entero: un paquete suelto no es «0.25 cajas».
 *  · Sin factor (SKU, código sin ceros o Kepler sin el factor capturado) no se adivina: identifica y se cuenta con − / +.
 *  · Lo que se escanea pieza por pieza (`[MCP.54]`) sólo acepta el código de UNA unidad: la caja de 24 no son 24 escaneos.
 */
export function cuantoSumaLectura(
  l: PresaleReviewLine, factorCodigo: number | null,
): { n: number } | { motivo: 'sin_factor' | 'unidad_suelta' | 'pieza_por_pieza'; texto: string } {
  const u = cantidadTexto(1, l.unit).replace(/^1 /, '');
  if (factorCodigo == null || !(factorCodigo > 0) || !(l.factor > 0)) {
    return { motivo: 'sin_factor', texto: `Ese código no dice cuántas trae: cuéntalo con − y +.` };
  }
  const n = factorCodigo / l.factor;
  const entero = Math.round(n);
  if (Math.abs(n - entero) > 1e-9 || entero < 1) {
    return { motivo: 'unidad_suelta', texto: `Es una unidad suelta; el pedido va por ${u}. Escanea la ${u} completa.` };
  }
  if (cuentaPiezaPorPieza(l) && entero !== 1) {
    return { motivo: 'pieza_por_pieza', texto: `Este producto se escanea pieza por pieza: escanea cada ${u}, no el empaque.` };
  }
  return { n: entero };
}

export function aplicar(p: ProgresoPedido, l: PresaleReviewLine, a: Accion): ProgresoPedido {
  const antes = p.marcas[l.key] ?? { estado: 'por_revisar', vienen: l.picked, despues: false, contado: null, por: null };
  let despues: MarcaRenglon;
  switch (a.tipo) {
    case 'nohay':
      if (antes.contado == null) return p;
      despues = { ...antes, estado: 'nohay', despues: false }; break;
    case 'devuelto':
      if (antes.contado == null) return p;
      despues = { ...antes, estado: 'devuelto', despues: false }; break;
    case 'quedar':
      // [MCP.46] Vino de más y el cliente se lo queda: se cobra todo lo contado.
      if (!puedeQuedarse(l, antes)) return p;
      despues = { ...antes, estado: 'vendido', despues: false }; break;
    case 'sustituir': {
      // [MCP.46] Lo que faltó se cambia por otro producto: el original queda en lo contado («no hay») y el otro se cobra.
      if (!puedeCambiarse(l, antes)) return p;
      const sus = a.sustituto;
      if (!(Number(sus.contado) > 0) || !sus.product_id || !(sus.factor > 0)) return p;
      despues = { ...antes, estado: 'nohay', despues: false, sustituto: { ...sus, contado: Number(sus.contado) } };
      break;
    }
    case 'despues':
      // No es una decisión: no entra al historial de «Anterior».
      return { ...p, marcas: { ...p.marcas, [l.key]: { ...antes, despues: true } } };
    case 'quitar':
      if (!puedeQuitarse(antes)) return p;
      despues = { ...antes, estado: 'quitado', despues: false }; break;
    case 'quitar_pedido':
      // [MCP.65] No hay que pedirle lo que falta al surtidor ni apartar lo que sobra: todo lo contado se devuelve.
      if (!l.removal_request || antes.estado === 'quitado' || antes.sustituto || !((antes.contado ?? 0) > 0)) return p;
      despues = { ...antes, estado: 'quitado', despues: false }; break;
    case 'pieza': {
      if (!cuentaPiezaPorPieza(l)) return p;
      const n = (antes.escaneos ?? 0) + 1;
      const tope = topeDe(l);
      // Lo que dejó el surtidor, no los escaneos previos: con 1 de 3 el renglón ya está en «falta» y al completar
      // saldría «completo» en vez de «bien».
      const eraFalta = l.picked !== l.ordered;
      const estado = !l.restorable && n <= tope ? 'nohay' : estadoPorCantidad(tope, n, eraFalta);
      despues = { estado, vienen: n, despues: false, contado: n, por: 'codigo', escaneos: n };
      break;
    }
    case 'leido': {
      // [MCP.77] Una lectura suma; desde un renglón ya decidido (no hay, quitado…) vuelve a ser un conteo abierto.
      if (!(Number.isInteger(a.n) && a.n > 0)) return p;
      const base = antes.por === 'codigo' && antes.contado != null && antes.estado !== 'quitado' ? antes.contado : 0;
      const n = base + a.n;
      const tope = topeDe(l);
      const estado = !l.restorable && n <= tope ? 'nohay' : estadoPorCantidad(tope, n, l.picked !== l.ordered);
      despues = { estado, vienen: n, despues: false, contado: n, por: 'codigo', escaneos: (antes.por === 'codigo' ? antes.escaneos ?? 0 : 0) + 1 };
      break;
    }
    case 'contar': {
      const vienen = Math.max(0, Number(a.vienen));
      if (!Number.isFinite(vienen)) return p;
      const eraFalta = antes.estado === 'falta' || antes.estado === 'sobra' || l.picked < l.ordered;
      // Contra el tope: un renglón borrado sin copia no puede subir, así que lo que llegue de él se devuelve, y
      // hasta el tope es «no hubo» (no «completo»: no se puede reponer lo que faltó).
      const tope = topeDe(l);
      const estado = !l.restorable && vienen <= tope ? 'nohay' : estadoPorCantidad(tope, vienen, eraFalta);
      despues = { estado, vienen, despues: false, contado: vienen, por: a.por, ...(a.escaneos != null ? { escaneos: a.escaneos } : {}) };
      break;
    }
  }
  if (a.tipo === 'quitar_pedido' && a.conElConteo && p.hist[p.hist.length - 1]?.key === l.key) {
    return { marcas: { ...p.marcas, [l.key]: despues }, hist: p.hist };
  }
  return { marcas: { ...p.marcas, [l.key]: despues }, hist: [...p.hist, { key: l.key, antes }] };
}

/** «← Anterior»: el último toque vuelve a como estaba. */
export function deshacer(p: ProgresoPedido): ProgresoPedido {
  const ultimo = p.hist[p.hist.length - 1];
  if (!ultimo) return p;
  return { marcas: { ...p.marcas, [ultimo.key]: ultimo.antes }, hist: p.hist.slice(0, -1) };
}

/**
 * Lo que se manda al terminar. `[MCP.42]` Sale del CONTEO: se cobra lo contado hasta el tope y se devuelve lo que
 * pase de él, con lo contado y cómo se identificó cada producto (el servidor lo exige y lo vuelve a calcular).
 */
export function cuerpoDeCierre(lines: PresaleReviewLine[], p: ProgresoPedido): PresaleReviewFinishRequest {
  return {
    lines: lines.map((l) => {
      const m = p.marcas[l.key];
      if (!m || !resuelto(m) || m.contado == null) throw new Error(`Falta revisar «${l.product_name}».`);
      const contado = m.contado;
      // [MCP.46] «Se queda con lo de más»: se cobra todo lo contado y no se devuelve nada.
      const tope = m.estado === 'vendido' ? contado : topeDe(l);
      const final = Math.min(contado, tope);
      const devuelto = Math.max(0, +(contado - tope).toFixed(3));
      if (contado > 0 && !m.por) throw new Error(`Falta identificar «${l.product_name}»: escanéalo, escribe su SKU o búscalo.`);
      const identified_by: PresaleReviewIdentifiedBy = contado > 0 && m.por ? m.por : 'no_vino';
      // [MCP.55] Quitado: no se cobra nada y todo lo contado regresa al almacén.
      if (m.estado === 'quitado') {
        return {
          key: l.key, final: 0, returned: contado, counted: contado, identified_by, remove: true,
          ...(cuentaPiezaPorPieza(l) && m.escaneos != null && identified_by === 'codigo' ? { scans: m.escaneos } : {}),
        };
      }
      return {
        key: l.key, final, ...(devuelto > 0 ? { returned: devuelto } : {}), counted: contado, identified_by,
        // [MCP.54] Pieza por pieza: el servidor exige que los escaneos sean lo contado.
        ...(cuentaPiezaPorPieza(l) && m.escaneos != null && identified_by === 'codigo' ? { scans: m.escaneos } : {}),
        ...(m.estado === 'vendido' ? { keep_extra: true } : {}),
      };
    }),
    // [MCP.46] Lo que se puso en lugar de un faltante.
    ...(() => {
      const substitutes = lines.flatMap((l) => {
        const sus = p.marcas[l.key]?.sustituto;
        if (!sus) return [];
        const base = { for_key: l.key, product_id: sus.product_id, quantity: sus.contado, qty_unit: sus.unit, qty_factor: sus.factor };
        // [MCP.50] El mismo producto en otra unidad no se identifica otra vez: lo dice `same_product`.
        return [sus.mismo ? { ...base, same_product: true as const } : { ...base, identified_by: sus.por ?? undefined }];
      });
      return substitutes.length ? { substitutes } : {};
    })(),
  };
}

/** Lo que no se va a cobrar, para decírselo en grande a la cajera antes de terminar. */
export function noHubo(lines: PresaleReviewLine[], p: ProgresoPedido): Array<{ line: PresaleReviewLine; faltan: number }> {
  return lines
    .filter((l) => p.marcas[l.key]?.estado === 'nohay')
    .map((l) => ({ line: l, faltan: +(l.ordered - Math.min(p.marcas[l.key].vienen, l.ordered)).toFixed(3) }))
    .filter((x) => x.faltan > 0);
}

const UNIDADES: Record<string, [string, string]> = {
  CJA: ['caja', 'cajas'], CAJ: ['caja', 'cajas'], CJ: ['caja', 'cajas'],
  PAQ: ['paquete', 'paquetes'], PQT: ['paquete', 'paquetes'],
  PZA: ['pieza', 'piezas'], PZ: ['pieza', 'piezas'],
  BTO: ['bulto', 'bultos'], CUB: ['cubeta', 'cubetas'],
  BOL: ['bolsa', 'bolsas'], BLS: ['bolsa', 'bolsas'], EXH: ['exhibidor', 'exhibidores'], DIS: ['display', 'displays'],
  KG: ['kg', 'kg'], GR: ['g', 'g'], LT: ['litro', 'litros'], L: ['litro', 'litros'],
};

/** «3 paquetes», «1 caja». Una unidad que no está en la lista se muestra tal cual (no se inventa). */
export function cantidadTexto(n: number, unidad: string): string {
  const u = UNIDADES[String(unidad ?? '').trim().toUpperCase()];
  const num = Number.isInteger(n) ? String(n) : String(+n.toFixed(3));
  if (!u) return `${num} ${unidad}`;
  return `${num} ${n === 1 ? u[0] : u[1]}`;
}

/** `YYYY-MM-DD` de un instante, en hora de México. */
export function fechaMx(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

/**
 * Días que lleva sin revisar un pedido que el surtidor terminó en `terminadoIso`, contra `hoy`
 * (`YYYY-MM-DD` del servidor, en hora de México). 0 = se surtió hoy. Lo sin revisar no caduca.
 */
export function diasSinRevisar(terminadoIso: string, hoy: string): number {
  const [a, b] = [fechaMx(terminadoIso), hoy].map((f) => { const [y, m, d] = f.split('-').map(Number); return Date.UTC(y, m - 1, d); });
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/** «Sin revisar · hace 2 días»; `null` si es de hoy (lo de hoy es trabajo normal, no un atraso). */
export function textoAtraso(dias: number): string | null {
  if (dias <= 0) return null;
  return dias === 1 ? 'Sin revisar · desde ayer' : `Sin revisar · hace ${dias} días`;
}

/** Paso del − / +: medio en lo que se pesa, uno en lo demás. */
export const pasoDe = (unidad: string): number => (/^(KG|GR|LT|LTS|L|ML)$/i.test(unidad) ? 0.5 : 1);

/** `[MCP.42]` ¿La unidad se pesa o se mide? Entonces el conteo admite decimales. Misma regla que el servidor. */
export const esPesable = (unidad: string): boolean => /^(KG|GR|LT|LTS|L|ML)$/i.test(String(unidad ?? '').trim());

/**
 * `[MCP.42]` Lo que tecleó la cajera en «¿Cuántos vienen?». `null` = todavía nada (no se puede guardar).
 * `codigo` = una ráfaga larga de dígitos: es el LECTOR, que escribió en la casilla de la cantidad el código del
 * siguiente producto; no es una cantidad (un «7501234567890» no se guarda como piezas: se trata como escaneo).
 */
export function leerConteo(
  texto: string, unidad: string, esCodigoDelPedido: (t: string) => boolean = () => false,
): { n: number } | { error: string } | { codigo: string } | null {
  const t = String(texto ?? '').trim();
  if (!t) return null;
  // Es el lector, no una cantidad: una ráfaga larga de dígitos, un número con ceros a la izquierda (`006001`, el
  // código interno de Kepler de una pieza: ninguna cantidad se escribe así), o cualquier código o SKU de este pedido
  // de 4 caracteres o más. Sin esto `006001` se guardaba como 6001 piezas y «Ya los devolví» cobraba lo pedido.
  if (/^\d{8,}$/.test(t) || /^0\d/.test(t) || (t.length >= 4 && esCodigoDelPedido(t))) return { codigo: t };
  if (!/^\d+([.,]\d+)?$/.test(t)) {
    return /[A-Za-z]/.test(t) && esCodigoDelPedido(t) ? { codigo: t } : { error: 'Escribe sólo el número.' };
  }
  const n = Number(t.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return { error: 'Escribe sólo el número.' };
  if (!esPesable(unidad) && !Number.isInteger(n)) return { error: `En ${unidad} va entero.` };
  // Hasta 3 decimales: el servidor compara lo devuelto con esa precisión (con más, «se devuelven 0, no 0»).
  if (/[.,]\d{4,}$/.test(t)) return { error: 'Hasta 3 decimales.' };
  if (n > 99999) return { error: 'Revisa la cantidad: es demasiado.' };
  return { n };
}

/**
 * `[MCP.42]` Un progreso guardado en el navegador ANTES de que el conteo fuera obligatorio trae renglones «bien»,
 * «completo», «no hay» o «devuelto» sin conteo: ya no cuentan como resueltos, pero la pantalla no tenía tarjeta para
 * ellos y se quedaban en blanco. Se regresan a como empezaron (por revisar o faltante), para contarlos.
 */
export function sanearProgreso(lines: PresaleReviewLine[], p: ProgresoPedido): ProgresoPedido {
  const inicial = progresoInicial(lines);
  let cambio = false;
  const marcas: Record<string, MarcaRenglon> = { ...p.marcas };
  for (const l of lines) {
    const m = marcas[l.key];
    if (m && RESUELTOS.has(m.estado) && m.contado == null) {
      marcas[l.key] = inicial.marcas[l.key];
      cambio = true;
    }
  }
  return cambio ? { marcas, hist: [] } : p;
}
