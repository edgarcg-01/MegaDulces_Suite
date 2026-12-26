/**
 * `[MCP.10]` Reglas puras de la revisión en caja de un pedido de preventa surtido. Sin base ni HTTP:
 * se prueban solas (presale-review.engine.spec.ts).
 *
 * De dónde sale cada número:
 *  · `ordered` (lo que pidió el vendedor) = el reporte del surtido, que se congeló al cerrar. Un
 *    renglón que NO está en el reporte se surtió completo: lo pedido es lo que hoy dice el pedido.
 *    ⛔ No se usa `requested_quantity` para inventar faltantes: otros caminos (mínimo de compra, la
 *    vendedora editando) también lo separan de `quantity`, y eso no es algo que faltó al surtir.
 *  · `picked` (lo que dejó el surtidor) = lo que hoy dice el pedido (el surtido ya lo recortó).
 *  · Un renglón BORRADO al surtir ya no está en `order_lines`: vive sólo en `report.removed`.
 */
import type {
  PresalePickReport,
  PresalePickReportLine,
  PresalePickRestore,
  PresaleReviewCode,
  PresaleReviewLine,
  PresaleReviewResolution,
  PresaleReviewResultLine,
} from '@megadulces/contracts';
import {
  IDENTIFICACIONES_REVISION, RANGO_COINCIDENCIA, coincidenciaDeCodigo, modoDeConteo,
  type PresaleReviewIdentifiedBy, type PresaleReviewMatch,
} from '@megadulces/contracts';
import { cantidadMostrada } from './presale-picking.engine';
import { topeEnUnidad, unidadesMasChicas } from './presale-substitute.engine';
import type { OrderLineRemovalRequest, PresaleSubstituteUnit } from '@megadulces/contracts';
import type { KdiiFila } from '../shared/kdii-codigo';
import { normalizarBusqueda, palabrasDeBusqueda } from '../commercial-products/catalogo-busqueda';

const EPS = 1e-9;
const PESABLE = /^(KG|GR|LT|LTS|L|ML)$/i;

/** Un renglón vivo del pedido, como sale de `commercial.order_lines`. Cantidad en unidad BASE. */
export interface RenglonVivo {
  line_id: string;
  product_id: string;
  product_name: string;
  /** `[VTK.15]` SKU del catálogo; opcional. */
  sku?: string | null;
  quantity: number;
  qty_unit: string | null;
  qty_factor: number | null;
  /** `[MCP.56]` El vendedor pidió quitarlo con el surtido ya empezado. Ausente o `null` = no. */
  removal_request?: OrderLineRemovalRequest | null;
}

/** Un renglón de la revisión, más lo que el servidor necesita y no viaja a la pantalla. */
export interface RenglonRevision extends Omit<PresaleReviewLine, 'stock'> {
  /** El renglón vivo; `null` = lo borró el surtido. */
  line_id: string | null;
  /** Copia para reponerlo (sólo borrados con copia). */
  restore: PresalePickRestore | null;
}

export class RevisionInvalida extends Error {}

/** ¿Este renglón del reporte es el de este `line_id`? Con `line_id` exacto; sin él (reportes viejos), por nombre y unidad únicos. */
function delReporte(linea: RenglonVivo, unidad: string, reportadas: PresalePickReportLine[]): PresalePickReportLine | null {
  const exacta = reportadas.find((r) => r.line_id === linea.line_id);
  if (exacta) return exacta;
  const candidatas = reportadas.filter((r) => !r.line_id && r.product_name === linea.product_name && r.unit === unidad);
  return candidatas.length === 1 ? candidatas[0] : null;
}

/** Los renglones que la caja revisa: los vivos del pedido y, al final, los que el surtido borró. */
export function armarRenglonesRevision(vivos: RenglonVivo[], reporte: PresalePickReport | null): RenglonRevision[] {
  const ajustados = reporte?.adjusted ?? [];
  // [MCP.13] Lo que el surtidor cambió por otro producto: el faltante del original ya está cubierto
  // (no se le pide a la caja completarlo) y el sustituto dice en lugar de qué va.
  const cubiertos = new Set((reporte?.substituted ?? []).map((x) => x.for_line_id));
  // [MCP.17] Si es el MISMO producto en otra unidad, «en lugar de» dice la unidad que no hubo completa.
  const unidadDe = new Map(
    [...(reporte?.removed ?? []), ...ajustados].filter((r) => !!r.line_id).map((r) => [r.line_id as string, r.unit]),
  );
  const enLugarDe = new Map((reporte?.substituted ?? []).map((x) => [
    x.line_id,
    x.same_product && unidadDe.get(x.for_line_id) ? `${x.for_product_name} en ${unidadDe.get(x.for_line_id)}` : x.for_product_name,
  ]));
  const out: RenglonRevision[] = vivos.map((l) => {
    const m = cantidadMostrada({ quantity: l.quantity, qty_unit: l.qty_unit, qty_factor: l.qty_factor });
    const rep = delReporte(l, m.unit, ajustados);
    return {
      key: l.line_id,
      line_id: l.line_id,
      product_id: l.product_id,
      product_name: l.product_name,
      sku: l.sku ?? null,
      unit: m.unit,
      factor: m.factor,
      ordered: rep && rep.ordered > m.qty && !cubiertos.has(l.line_id) ? rep.ordered : m.qty,
      picked: m.qty,
      // El renglón existe: se puede subir hasta lo pedido repreciándolo.
      restorable: true,
      restore: null,
      ...(enLugarDe.has(l.line_id) ? { substitutes_for: enLugarDe.get(l.line_id) } : {}),
      ...(l.removal_request ? { removal_request: l.removal_request } : {}),
    };
  });
  (reporte?.removed ?? []).forEach((r, i) => {
    if (r.line_id && cubiertos.has(r.line_id)) return;
    const restore = r.restore ?? null;
    const factor = restore && r.ordered > 0 ? restore.quantity / r.ordered : 1;
    out.push({
      key: `borrado:${i}`,
      line_id: null,
      product_id: restore?.product_id ?? null,
      product_name: r.product_name,
      // El renglón ya no existe: el SKU lo pone el servidor desde el catálogo (por `product_id`).
      sku: null,
      unit: r.unit,
      factor: Number.isFinite(factor) && factor > 0 ? factor : 1,
      ordered: r.ordered,
      picked: 0,
      restorable: !!restore,
      restore,
    });
  });
  return out;
}

/** Lo que hay que hacerle al pedido para que quede como lo dejó la caja. Cantidades en unidad BASE. */
export interface PlanRevision {
  /** Renglones vivos con cantidad nueva (subir o bajar). */
  /** `[MCP.46]` `mas` = sube por arriba de lo pedido («se queda con lo de más»): `ajustarTrasRevision` lo permite. */
  poner: Array<{ line_id: string; quantity: number; mas?: boolean }>;
  /** Renglones vivos que se quitan (la caja confirmó que no hubo nada). */
  quitar: string[];
  /** Renglones borrados que vuelven al pedido. */
  reponer: Array<{ restore: PresalePickRestore; quantity: number }>;
  lines: PresaleReviewResultLine[];
  /** ¿Cambia algo del pedido? Si no, no se toca (ni se recalcula el total). */
  cambia: boolean;
}

/** Cómo se resolvió un renglón, para el registro y para la vendedora. */
export function resolucion(ordered: number, picked: number, final: number, returned: number): PresaleReviewResolution {
  if (final > ordered + EPS) return 'de_mas';
  if (final < ordered - EPS) return 'no_hubo';
  if (picked < ordered - EPS) return 'completo';
  return returned > EPS ? 'devuelto' : 'bien';
}

/**
 * Valida lo que marcó la caja y arma el plan. Reglas:
 *  · tiene que venir CADA renglón de la revisión, una sola vez, y ninguno ajeno;
 *  · `final` va de 0 a lo pedido, entero si la unidad no es de peso — no se cobra más de lo pedido;
 *  · un renglón borrado sin copia no se puede reponer (sólo «No hay»);
 *  · el pedido no puede quedar vacío: eso se cancela, no se cobra. `[MCP.67]` Con algo puesto en lugar de lo que faltó
 *    (`conSustituto`) no queda vacío: se cobra eso. Quien llama valida después el sustituto (`validarSustitutos`);
 *  · `[MCP.42]` cada renglón trae lo que la cajera CONTÓ (`counted`) y cómo identificó el producto
 *    (`identified_by`), y lo que se cobra ES lo contado: `final = min(contado, tope)` y lo devuelto, lo que pase
 *    del tope (tope = lo pedido, o lo surtido si el renglón ya no se puede reponer). Hasta el 2026-12-09 la
 *    pantalla mandaba `final = pedido` al escanear, y escanear una de dos piezas cobraba las tres pedidas.
 *  · `[MCP.54]` con umbral DEFINIDO, un renglón corto en paquetes o piezas (`modoDeConteo`) se cuenta pieza por
 *    pieza: si el producto se puede escanear (`escaneables`), tiene que identificarse por código y los escaneos
 *    (`scans`) tienen que ser lo contado. `escaneables = null` = no se pudieron leer los códigos de Kepler: no se
 *    exige lo que no se puede comprobar (queda `count_mode` sin `scans`). Un producto sin código se teclea.
 */
export function planearRevision(
  renglones: RenglonRevision[],
  marcados: Array<{ key: string; final: number; returned?: number; counted?: number; identified_by?: string; keep_extra?: boolean; scans?: number; remove?: boolean }>,
  conteo: { umbral: number | null; escaneables: ReadonlySet<string> | null; conSustituto?: boolean } = { umbral: null, escaneables: null },
): PlanRevision {
  const porKey = new Map<string, { final: number; returned: number; counted: number; identified_by: unknown; keep_extra: boolean; scans: number; remove: boolean }>();
  for (const m of marcados ?? []) {
    if (!m || typeof m.key !== 'string') throw new RevisionInvalida('Renglón sin identificador.');
    if (porKey.has(m.key)) throw new RevisionInvalida('Un renglón viene repetido.');
    porKey.set(m.key, {
      final: Number(m.final), returned: m.returned == null ? 0 : Number(m.returned),
      counted: m.counted == null ? NaN : Number(m.counted), identified_by: m.identified_by, keep_extra: m.keep_extra === true,
      scans: m.scans == null ? NaN : Number(m.scans), remove: m.remove === true,
    });
  }
  const keys = new Set(renglones.map((r) => r.key));
  for (const k of porKey.keys()) {
    if (!keys.has(k)) throw new RevisionInvalida('Llegó un renglón que no es de este pedido.');
  }
  const plan: PlanRevision = { poner: [], quitar: [], reponer: [], lines: [], cambia: false };
  let queda = 0;
  for (const r of renglones) {
    const m = porKey.get(r.key);
    if (!m) throw new RevisionInvalida(`Falta revisar «${r.product_name}».`);
    const { final, returned } = m;
    if (!Number.isFinite(final) || final < 0) throw new RevisionInvalida(`Cantidad inválida en «${r.product_name}».`);
    if (!Number.isFinite(returned) || returned < 0) throw new RevisionInvalida(`Lo devuelto en «${r.product_name}» no es válido.`);
    // [MCP.46] «Se queda con lo de más»: sólo un renglón vivo (uno borrado sin copia no puede ni volver).
    const deMas = m.keep_extra && !!r.line_id && r.restorable;
    if (m.keep_extra && !deMas) throw new RevisionInvalida(`«${r.product_name}»: este renglón no se puede quedar con lo de más; devuélvelo.`);
    if (final > r.ordered + EPS && !deMas) {
      throw new RevisionInvalida(`«${r.product_name}»: no se cobra más de lo pedido (${r.ordered} ${r.unit}). Lo que sobra se devuelve.`);
    }
    if (!PESABLE.test(r.unit) && (Math.abs(final - Math.round(final)) > EPS || Math.abs(returned - Math.round(returned)) > EPS)) {
      throw new RevisionInvalida(`«${r.product_name}»: la cantidad en ${r.unit} va entera.`);
    }
    if (final > r.picked + EPS && !r.restorable) {
      throw new RevisionInvalida(`«${r.product_name}» se quitó del pedido antes de que la caja pudiera reponerlo: avísale a la vendedora.`);
    }
    if (m.remove && m.keep_extra) throw new RevisionInvalida(`«${r.product_name}»: o se queda con lo de más o se quita del pedido, no las dos.`);
    const counted = m.remove ? conteoQuitado(r, m.counted, m.identified_by, final, returned) : conteoRevisado(r, m.counted, m.identified_by, final, returned, deMas);
    const pieza = piezaPorPieza(r, counted, m.scans, conteo);
    if (final > EPS) queda++;
    plan.lines.push({
      key: r.key, product_name: r.product_name, unit: r.unit,
      ordered: r.ordered, picked: r.picked, final, returned, resolution: resolucion(r.ordered, r.picked, final, returned),
      // [MV.1] El SKU queda en la foto de la revisión (el monitoreo lo muestra; antes no se guardaba).
      ...(r.sku ? { sku: r.sku } : {}),
      // [MCP.42] Lo que contó la cajera y cómo identificó el producto, para auditar la revisión.
      counted: counted.cantidad, identified_by: counted.por,
      // [MCP.54] Cómo se contó, y los escaneos cuando se contó pieza por pieza.
      ...pieza,
      // [MCP.55] Llegó y se quitó: queda dicho (la resolución sigue siendo «no_hubo» para la app del vendedor).
      ...(m.remove ? { removed: true } : {}),
    });
    if (Math.abs(final - r.picked) <= EPS) continue;
    plan.cambia = true;
    const base = +(final * r.factor).toFixed(4);
    if (r.line_id) {
      if (final <= EPS) plan.quitar.push(r.line_id);
      else plan.poner.push({ line_id: r.line_id, quantity: base, ...(final > r.ordered + EPS ? { mas: true } : {}) });
    } else if (r.restore) {
      plan.reponer.push({ restore: r.restore, quantity: base });
    }
  }
  if (!queda && !conteo.conSustituto) throw new RevisionInvalida('El pedido quedaría vacío. Avísale a la vendedora para cancelarlo en lugar de cobrarlo.');
  return plan;
}

/**
 * `[MCP.54]` Pieza por pieza: lo corto en paquetes o piezas se cuenta escaneando cada una. Lo exige sólo cuando lo
 * puede comprobar (hay umbral y se sabe que el producto tiene código); si no, deja dicho el modo sin `scans`.
 */
function piezaPorPieza(
  r: RenglonRevision, counted: { cantidad: number; por: PresaleReviewIdentifiedBy }, scans: number,
  conteo: { umbral: number | null; escaneables: ReadonlySet<string> | null },
): { count_mode: ReturnType<typeof modoDeConteo>; scans?: number } {
  const count_mode = modoDeConteo(r, conteo.umbral);
  if (count_mode !== 'pieza_por_pieza' || counted.cantidad <= EPS || !conteo.escaneables?.has(r.key)) return { count_mode };
  if (counted.por !== 'codigo') {
    throw new RevisionInvalida(`«${r.product_name}»: son ${r.ordered} ${r.unit} o menos; se escanea pieza por pieza, no se teclea.`);
  }
  if (!Number.isInteger(scans) || scans !== counted.cantidad) {
    const n = Number.isFinite(scans) ? scans : 0;
    throw new RevisionInvalida(`«${r.product_name}»: contaste ${counted.cantidad} y se escanearon ${n}. Escanea cada pieza.`);
  }
  return { count_mode, scans };
}

/**
 * `[MCP.42]` El conteo de la cajera para un renglón, validado: existe, es una cantidad válida, el producto se
 * identificó (escaneo, SKU o búsqueda; `no_vino` sólo con cero) y lo cobrado y lo devuelto salen de él. Una
 * pantalla vieja que no manda el conteo recibe el porqué: así no se cierra una revisión sin contar.
 */
function conteoRevisado(
  r: RenglonRevision, counted: number, identifiedBy: unknown, final: number, returned: number, deMas = false,
): { cantidad: number; por: PresaleReviewIdentifiedBy } {
  if (!Number.isFinite(counted)) {
    throw new RevisionInvalida(`Falta lo que contaste de «${r.product_name}». Si la pantalla no te lo pide, recárgala (Ctrl+F5).`);
  }
  if (counted < 0) throw new RevisionInvalida(`Lo contado de «${r.product_name}» no es válido.`);
  if (!PESABLE.test(r.unit) && Math.abs(counted - Math.round(counted)) > EPS) {
    throw new RevisionInvalida(`«${r.product_name}»: lo contado en ${r.unit} va entero.`);
  }
  const por = IDENTIFICACIONES_REVISION.find((x) => x === identifiedBy);
  if (!por) throw new RevisionInvalida(`«${r.product_name}»: escanéalo, escribe su SKU o búscalo antes de contarlo.`);
  if (por === 'no_vino' && counted > EPS) throw new RevisionInvalida(`«${r.product_name}»: contaste ${counted}; escanéalo, escribe su SKU o búscalo.`);
  if (por !== 'no_vino' && counted <= EPS) {
    // Cero contado sin pieza que escanear es «no vino», no un escaneo: se acepta igual, pero se registra como tal.
    return { cantidad: 0, por: 'no_vino' };
  }
  // [MCP.46] Quedarse con lo de más sube el tope a lo contado: se cobra todo y no se devuelve nada.
  const tope = deMas && counted > r.ordered ? counted : r.restorable ? r.ordered : Math.min(r.ordered, r.picked);
  const cobrar = Math.min(counted, tope);
  const devolver = Math.max(0, counted - tope);
  if (Math.abs(final - cobrar) > 1e-6) {
    throw new RevisionInvalida(`«${r.product_name}»: se cobra lo que contaste (${+cobrar.toFixed(3)} ${r.unit}), no ${final}.`);
  }
  if (Math.abs(returned - devolver) > 1e-6) {
    throw new RevisionInvalida(`«${r.product_name}»: contaste ${counted} y se piden ${tope}; se devuelven ${+devolver.toFixed(3)}, no ${returned}.`);
  }
  return { cantidad: counted, por };
}

/**
 * `[MCP.55]` «Quitar del pedido»: el producto llegó (se identificó y se contó) pero ya no se quiere. No se cobra nada y
 * todo lo contado regresa al almacén. Quitar lo que no llegó no es quitar: eso es «No hay».
 */
function conteoQuitado(
  r: RenglonRevision, counted: number, identifiedBy: unknown, final: number, returned: number,
): { cantidad: number; por: PresaleReviewIdentifiedBy } {
  if (!Number.isFinite(counted) || counted <= EPS) {
    throw new RevisionInvalida(`«${r.product_name}»: para quitarlo, primero cuéntalo. Si no llegó, márcalo «No hay».`);
  }
  if (!PESABLE.test(r.unit) && Math.abs(counted - Math.round(counted)) > EPS) {
    throw new RevisionInvalida(`«${r.product_name}»: lo contado en ${r.unit} va entero.`);
  }
  const por = IDENTIFICACIONES_REVISION.find((x) => x === identifiedBy);
  if (!por || por === 'no_vino') throw new RevisionInvalida(`«${r.product_name}»: escanéalo, escribe su SKU o búscalo antes de quitarlo.`);
  if (final > EPS) throw new RevisionInvalida(`«${r.product_name}» se quita del pedido: no se cobra nada, no ${final}.`);
  if (Math.abs(returned - counted) > 1e-6) {
    throw new RevisionInvalida(`«${r.product_name}» se quita del pedido: se devuelve todo lo contado (${counted}), no ${returned}.`);
  }
  return { cantidad: counted, por };
}

/**
 * `[MCP.10.3]` Los códigos con que la caja puede escanear un producto, de su ficha de Kepler en la
 * sucursal, cada uno con las piezas base que trae (Base = 1, Dos = `c81`, Tres = `c84`, y la etiqueta
 * `C`+clave de la caja). Mismo orden y mismas casillas que el checado (`unidadDelCodigo`): si un código
 * aparece en dos peldaños gana el más chico. Factor sin capturar (0 o vacío) = `null`: el escaneo
 * señala el producto pero no confirma nada solo. Sólo coincidencia exacta (`006001` ≠ `06001`).
 */
export function codigosDeFicha(f: KdiiFila): PresaleReviewCode[] {
  const out = new Map<string, number | null>();
  const pon = (xs: Array<string | null>, factor: number | null): void => {
    for (const x of xs) {
      const c = String(x ?? '').trim().toUpperCase();
      if (c && !out.has(c)) out.set(c, factor);
    }
  };
  const f2 = Number(f.f2) > 0 ? Number(f.f2) : null;
  const f3 = Number(f.f3) > 0 ? Number(f.f3) : null;
  pon(f.base, 1);
  pon(f.dos, f2);
  pon(f.tres, f3);
  pon([`C${String(f.sku).trim()}`], f3);
  return [...out].map(([code, factor]) => ({ code, factor }));
}

/** `[MCP.10.3]` Un renglón de un pedido por revisar, como lo ve la búsqueda en los otros pedidos. */
export interface RenglonBuscable {
  order_id: string;
  product_name: string;
  sku: string | null;
  codes: PresaleReviewCode[];
}

/**
 * `[MCP.10.3]` ¿Qué renglones coinciden con lo buscado? Por código o SKU con la MISMA regla que la pantalla
 * (`coincidenciaDeCodigo`, de contracts) y, si no, por nombre: cada palabra, sin acentos, igual que el
 * buscador del catálogo. Sólo se devuelve la forma más segura que haya coincidido: si alguien escaneó un
 * código exacto, los parecidos por nombre son ruido.
 */
export function buscarEnRenglones(q: string, renglones: RenglonBuscable[]): Array<{ r: RenglonBuscable; match: PresaleReviewMatch }> {
  const texto = String(q ?? '').trim();
  if (!texto) return [];
  const palabras = palabrasDeBusqueda(texto);
  const hallados: Array<{ r: RenglonBuscable; match: PresaleReviewMatch }> = [];
  for (const r of renglones) {
    const c = coincidenciaDeCodigo(texto, r.codes, r.sku);
    if (c) { hallados.push({ r, match: c.match }); continue; }
    const pajar = normalizarBusqueda(`${r.product_name} ${r.sku ?? ''}`);
    if (palabras.length && palabras.every((p) => pajar.includes(p))) hallados.push({ r, match: 'nombre' });
  }
  if (!hallados.length) return [];
  const mejor = Math.max(...hallados.map((h) => RANGO_COINCIDENCIA[h.match]));
  return hallados.filter((h) => RANGO_COINCIDENCIA[h.match] === mejor);
}

/**
 * `[MCP.77]` D1: lo que la caja AGREGA al pedido sin que faltara nada, validado antes de escribir. Cada producto se
 * identificó, trae cantidad válida, no está ya en el pedido ni se puso en lugar de un faltante, y lleva su motivo
 * (de `MOTIVOS_AGREGAR_EN_CAJA`; con «otro», con nota). Sale en la misma forma que un sustituto, para que lo escriba
 * `agregarSustitutos` con su precio de Kepler (una sola pieza escribe renglones desde la caja, ley 9).
 */
export function validarAgregados(
  agregados: ReadonlyArray<Record<string, unknown>> | undefined,
  renglones: RenglonRevision[],
  sustitutos: ReadonlyArray<{ product_id: string }>,
  motivos: ReadonlyArray<{ key: string; label: string }>,
): Array<{ product_id: string; quantity: number; qty_unit: string; qty_factor: number; reason: string; reason_note: string | null }> {
  if (agregados == null) return [];
  if (!Array.isArray(agregados)) throw new RevisionInvalida('Lo que se agregó al pedido no llegó bien.');
  if (agregados.length + sustitutos.length > 20) throw new RevisionInvalida('Son demasiados productos agregados o cambiados en un pedido.');
  const ocupados = new Set([...renglones.map((r) => r.product_id).filter((x): x is string => !!x), ...sustitutos.map((s) => s.product_id)]);
  return agregados.map((s) => {
    const productId = typeof s['product_id'] === 'string' ? s['product_id'] : '';
    if (!/^[0-9a-f-]{36}$/i.test(productId)) throw new RevisionInvalida('Un producto agregado no es válido.');
    if (ocupados.has(productId)) throw new RevisionInvalida('Un producto agregado ya está en el pedido: cuéntalo en su renglón.');
    ocupados.add(productId);
    const qtyUnit = String(s['qty_unit'] ?? '').trim();
    const qtyFactor = Number(s['qty_factor']);
    const quantity = Number(s['quantity']);
    if (!qtyUnit || !(qtyFactor > 0)) throw new RevisionInvalida('Falta la unidad de un producto agregado.');
    if (!Number.isFinite(quantity) || quantity <= 0) throw new RevisionInvalida('Cuenta lo que agregaste al pedido.');
    if (!PESABLE.test(qtyUnit) && Math.abs(quantity - Math.round(quantity)) > EPS) {
      throw new RevisionInvalida(`Lo agregado en ${qtyUnit} va entero.`);
    }
    if (!['codigo', 'sku', 'busqueda'].includes(String(s['identified_by']))) {
      throw new RevisionInvalida('Escanea, escribe el SKU o busca lo que agregaste.');
    }
    const reason = typeof s['reason'] === 'string' ? s['reason'] : '';
    if (!motivos.some((m) => m.key === reason)) throw new RevisionInvalida('Di por qué agregas el producto.');
    const nota = typeof s['reason_note'] === 'string' ? s['reason_note'].trim().slice(0, 200) : '';
    if (reason === 'otro' && !nota) throw new RevisionInvalida('Con «Otro motivo», escribe por qué agregas el producto.');
    return { product_id: productId, quantity, qty_unit: qtyUnit, qty_factor: qtyFactor, reason, reason_note: nota || null };
  });
}

/**
 * `[MCP.46]` Lo que la caja pone EN LUGAR de un faltante, validado contra el plan: cada uno apunta a un renglón que
 * quedó corto (lo cobrado es menos que lo pedido), se identificó (escaneo, SKU o búsqueda), trae una cantidad válida
 * y no es un producto que ya está en el pedido. Devuelve lo que `agregarSustitutos` necesita.
 *
 * `[MCP.50]` La excepción: el MISMO producto del renglón, en otra unidad (no llegó la caja completa y vienen
 * paquetes), con `same_product: true` explícito. No se identifica otra vez: es el renglón que ya se contó. Sale con
 * `mismo: true`; la unidad, el factor y el tope los pone `unidadDelSustituto` con la escalera de Kepler.
 */
export function validarSustitutos(
  sustitutos: ReadonlyArray<Record<string, unknown>> | undefined,
  plan: PlanRevision,
  renglones: RenglonRevision[],
): Array<{ for_key: string; for_product_name: string; product_id: string; quantity: number; qty_unit: string; qty_factor: number; mismo?: true }> {
  if (sustitutos == null) return [];
  if (!Array.isArray(sustitutos)) throw new RevisionInvalida('Lo que se puso en lugar de un faltante no llegó bien.');
  if (sustitutos.length > 20) throw new RevisionInvalida('Son demasiados cambios de producto en un pedido.');
  const enPedido = new Set(renglones.map((r) => r.product_id).filter((x): x is string => !!x));
  const vistos = new Set<string>();
  return sustitutos.map((s) => {
    const forKey = typeof s['for_key'] === 'string' ? s['for_key'] : '';
    const linea = plan.lines.find((l) => l.key === forKey);
    if (!linea) throw new RevisionInvalida('Un cambio de producto no dice en lugar de qué renglón va.');
    if (!(linea.final < linea.ordered - EPS)) {
      throw new RevisionInvalida(`«${linea.product_name}» no quedó corto: no hay qué cambiar por otro producto.`);
    }
    const productId = typeof s['product_id'] === 'string' ? s['product_id'] : '';
    if (!/^[0-9a-f-]{36}$/i.test(productId)) throw new RevisionInvalida(`El producto puesto en lugar de «${linea.product_name}» no es válido.`);
    const propio = renglones.find((r) => r.key === forKey)?.product_id ?? null;
    const mismo = s['same_product'] === true && !!propio && propio === productId;
    if (s['same_product'] === true && !mismo) {
      throw new RevisionInvalida(`Lo contado en otra unidad tiene que ser «${linea.product_name}» mismo.`);
    }
    if (!mismo && enPedido.has(productId)) {
      throw new RevisionInvalida(`El producto puesto en lugar de «${linea.product_name}» ya está en el pedido: cuéntalo en su renglón.`);
    }
    if (vistos.has(productId)) throw new RevisionInvalida('El mismo producto se puso dos veces en lugar de un faltante.');
    vistos.add(productId);
    const qtyUnit = String(s['qty_unit'] ?? '').trim();
    const qtyFactor = Number(s['qty_factor']);
    const quantity = Number(s['quantity']);
    if (!qtyUnit || !(qtyFactor > 0)) throw new RevisionInvalida(`Falta la unidad de lo puesto en lugar de «${linea.product_name}».`);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new RevisionInvalida(`Cuenta lo que pusiste en lugar de «${linea.product_name}».`);
    if (!PESABLE.test(qtyUnit) && Math.abs(quantity - Math.round(quantity)) > EPS) {
      throw new RevisionInvalida(`Lo puesto en lugar de «${linea.product_name}» en ${qtyUnit} va entero.`);
    }
    if (!mismo && !['codigo', 'sku', 'busqueda'].includes(String(s['identified_by']))) {
      throw new RevisionInvalida(`Escanea, escribe el SKU o busca lo que pusiste en lugar de «${linea.product_name}».`);
    }
    return {
      for_key: forKey, for_product_name: linea.product_name, product_id: productId, quantity, qty_unit: qtyUnit, qty_factor: qtyFactor,
      ...(mismo ? { mismo: true as const } : {}),
    };
  });
}

/**
 * `[MCP.49][MCP.50]` La unidad de lo puesto, con el factor de la escalera de Kepler de la sucursal y NUNCA el que
 * mandó la pantalla (antes se confiaba en él: un factor alterado cobraba de menos). Si es el mismo producto del
 * renglón (`mismo`), sólo una presentación más chica que la del renglón y hasta lo que faltó, como en Surtir
 * (MCP.17, `topeEnUnidad`; D25: lo de más no entra por aquí). Devuelve el factor que se escribe.
 */
export function unidadDelSustituto(
  s: { for_product_name: string; quantity: number; qty_unit: string; mismo?: true },
  unidades: PresaleSubstituteUnit[],
  nombre: string,
  renglon?: { unit: string; factor: number; ordered: number; final: number },
): PresaleSubstituteUnit {
  const u = unidades.find((x) => x.unit === s.qty_unit.trim().toUpperCase());
  if (!u) throw new RevisionInvalida(`«${nombre}» no se vende en ${s.qty_unit} en esta sucursal.`);
  if (!s.mismo) return u;
  if (!renglon) throw new RevisionInvalida(`No se encontró el renglón de «${s.for_product_name}».`);
  const chica = unidadesMasChicas(unidades, renglon.factor, renglon.unit).find((x) => x.unit === u.unit);
  if (!chica) throw new RevisionInvalida(`«${nombre}» en ${u.unit} no es más chico que ${renglon.unit}: cuéntalo en su renglón.`);
  const tope = topeEnUnidad((renglon.ordered - renglon.final) * renglon.factor, chica);
  if (s.quantity > tope + EPS) {
    throw new RevisionInvalida(`«${nombre}»: de lo que faltó caben ${tope} ${chica.unit}; pusiste ${s.quantity}.`);
  }
  return chica;
}
