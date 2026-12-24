import { nombreDeUnidad } from '@megadulces/contracts';
import { claveRenglonOc, type ErrorDeEleccion, type EstadoRenglonAviso, type RenglonDelAviso, type RenglonOcDelAviso } from '@megadulces/contracts/http/supplier-delivery-notice';

/**
 * `[PQ.112.5]` N2.4 — El vale de entrada en preguntas (anexo R): de la propuesta del servidor salen SÓLO las dudas que una
 * persona puede contestar, y cada respuesta se guarda con lo que el aviso ya sabe guardar (su renglón de orden y su
 * factor). Funciones puras: no leen la red ni el reloj.
 *
 *  · `producto`: la Suite no sabe qué producto es, o no puede llevar su unidad a la de la orden.
 *  · `orden`: se ligó a un renglón que ya no espera tanto, y otra orden del MISMO producto sí espera más.
 *  · `cantidad`: facturan más de lo que falta y ninguna otra orden lo espera. Se separa lo que su orden todavía esperaba en
 *    parte de lo que YA LLEGÓ COMPLETO: ahí recibir otra vez es lo raro (medido 2026-12-23: 56 de 63 renglones), y lo seguro
 *    va primero.
 *
 * Lo que no se pregunta, porque aquí no hay dónde guardar la respuesta, se INFORMA: el precio distinto (lo decide Compras en
 * la aplicación, DA7) y lo que ninguna orden pidió.
 */

/** Lo que la persona contestó de un concepto. */
export interface Respuesta {
  /** La llave del renglón de orden; '' = no entra al vale. */
  liga?: string;
  /** Cuántas unidades de la orden trae cada unidad facturada; `null` = lo que la Suite ya aprendió. */
  factor?: number | null;
  /** Aceptó recibir más de lo que falta en esa orden. */
  recibeDeMas?: boolean;
  /** Insistió en un empaque cuyo precio no cuadra con la orden: entra, pero su cantidad no se puede medir. */
  sinMedir?: boolean;
  /** Pidió elegir el producto de un concepto que no se preguntaba (ninguna orden abierta lo trae). */
  preguntar?: boolean;
}

export type Pregunta =
  /** `oc`: ya se sabe a qué renglón va y sólo falta cuántas unidades trae. */
  | { id: string; tipo: 'producto'; conceptos: [number]; linea: RenglonDelAviso; oc: RenglonOcDelAviso | null; aviso: string | null }
  | { id: string; tipo: 'orden'; conceptos: [number]; linea: RenglonDelAviso; actual: RenglonOcDelAviso; otra: RenglonOcDelAviso }
  | { id: string; tipo: 'cantidad'; conceptos: number[]; yaLlego: boolean; lineas: { linea: RenglonDelAviso; oc: RenglonOcDelAviso }[] };

/** La historia no lleva el código a un producto, o la unidad no se pudo llevar a la de la orden: lo dice una persona. */
const PIDE_PRODUCTO = new Set<EstadoRenglonAviso>([
  'sin_codigo', 'sin_equivalencia', 'equivalencia_inestable', 'equivalencia_posterior', 'factor_inestable',
  'sin_precio', 'otra_escala_sin_factor', 'otra_escala_ambigua',
]);
/** Está ligado, pero su precio no se pudo llevar a la unidad de la orden: el servidor lo dejaría entrar SIN cantidad. */
const PIDE_EMPAQUE = new Set<EstadoRenglonAviso>(['sin_precio', 'otra_escala_sin_factor', 'otra_escala_ambigua']);
/** La misma holgura del contrato: la cantidad se llevó por un factor y puede traer decimales de la división. */
const HOLGURA = 0.001;

export const netoDe = (l: Pick<RenglonDelAviso, 'amount_before_tax' | 'discount_before_tax'>): number =>
  Number(l.amount_before_tax) - Number(l.discount_before_tax ?? 0);

/** La decisión de un concepto como la recibe la API: lo que contestó la persona o, si no contestó, lo propuesto. */
export function decisionDe(base: RenglonDelAviso, r: Respuesta | undefined): { liga: string; factor: number | null } {
  if (r?.liga !== undefined) return { liga: r.liga, factor: r.liga ? r.factor ?? null : null };
  return { liga: base.oc_line ? claveRenglonOc(base.oc_line) : '', factor: null };
}

/**
 * ¿Trae más de lo que falta? Se mira la cantidad y no el estado: el servidor dice sólo el PRIMER problema, y un renglón
 * con precio distinto escondía que además venía de más. `null` = no se sabe (lo que falta no se pudo medir).
 */
export function vieneDeMas(l: RenglonDelAviso): boolean | null {
  if (l.oc_quantity == null || l.pending_before == null) return null;
  return l.oc_quantity > l.pending_before + HOLGURA;
}

/**
 * Cuántas unidades del renglón `b` hay en una de `a`, del MISMO producto. Con la misma unidad, 1; si una orden se hizo en cajas y
 * la otra en paquetes, lo dicen sus precios cuando dan casi un entero (3 %). `null` = no se pueden comparar.
 */
export function unidadesPorUna(a: RenglonOcDelAviso, b: RenglonOcDelAviso): number | null {
  if (a.unit === b.unit) return 1;
  const pa = Number(a.price_before_tax), pb = Number(b.price_before_tax);
  if (!(pa > 0) || !(pb > 0)) return null;
  const razon = pa / pb, n = Math.round(Math.max(razon, 1 / razon));
  if (Math.abs(Math.max(razon, 1 / razon) / n - 1) > 0.03) return null;
  return razon >= 1 ? n : 1 / n;
}

/** Otra orden del mismo producto que espera más que la ligada, en la misma unidad. La que más espera y, entre iguales, la más nueva. */
export function otraOrden(l: RenglonDelAviso, ocs: readonly RenglonOcDelAviso[]): RenglonOcDelAviso | null {
  if (!l.oc_line || !l.sku) return null;
  const clave = claveRenglonOc(l.oc_line);
  const actual = ocs.find((o) => claveRenglonOc(o) === clave);
  if (!actual) return null;
  const queda = Math.max(0, l.pending_before ?? 0);
  const otras = ocs.filter((o) => o.sku === l.sku && o !== actual)
    .map((o) => ({ o, espera: (o.pending_quantity ?? 0) * (unidadesPorUna(o, actual) ?? 0) }))
    .filter((x) => x.espera > queda + HOLGURA);
  otras.sort((a, b) => b.espera - a.espera || b.o.oc_date.localeCompare(a.o.oc_date));
  return otras[0]?.o ?? null;
}

/**
 * Las dudas sin contestar, en el orden en que se preguntan: primero qué producto es (de eso dependen las otras), luego de
 * qué orden, y al final las cantidades de más, juntas en una sola pregunta salvo que se pida una por una.
 *
 * @param actuales cada concepto como quedaría hoy (lo evaluado por el servidor o, si nada cambió, lo propuesto).
 */
export function preguntasDe(
  propuestas: readonly RenglonDelAviso[],
  actuales: ReadonlyMap<number, RenglonDelAviso>,
  errores: ReadonlyMap<number, ErrorDeEleccion>,
  ocs: readonly RenglonOcDelAviso[],
  respuestas: ReadonlyMap<number, Respuesta>,
  unaPorUna: ReadonlySet<string> = new Set(),
): Pregunta[] {
  const porClave = new Map(ocs.map((o) => [claveRenglonOc(o), o] as const));
  const producto: Pregunta[] = [];
  // Lo que se vuelve a preguntar va al final: si entrara en su lugar, cambiaría la pregunta que la persona está leyendo.
  const otraVez: Pregunta[] = [];
  const ocDe = (liga: string | undefined): RenglonOcDelAviso | null => (liga && porClave.get(liga)) || null;
  const orden: Pregunta[] = [];
  const deMas: { linea: RenglonDelAviso; oc: RenglonOcDelAviso }[] = [];
  for (const base of propuestas) {
    const c = base.concepto;
    const r = respuestas.get(c);
    if (r?.liga === '') continue;
    const rechazo = errores.get(c);
    if (rechazo) {
      const oc = rechazo.kind === 'pide_factor' || rechazo.kind === 'factor_invalido' ? ocDe(r?.liga) : null;
      otraVez.push({ id: `otra-vez:${c}`, tipo: 'producto', conceptos: [c], linea: base, oc, aviso: oc ? 'Falta decir cuántas trae cada unidad facturada.' : rechazo.message });
      continue;
    }
    if ((PIDE_PRODUCTO.has(base.state) || r?.preguntar) && r?.liga === undefined) {
      producto.push({ id: `producto:${c}`, tipo: 'producto', conceptos: [c], linea: base, oc: base.oc_line ? ocDe(claveRenglonOc(base.oc_line)) : null, aviso: null });
      continue;
    }
    const l = actuales.get(c);
    if (l?.oc_line && PIDE_EMPAQUE.has(l.state) && !r?.sinMedir) {
      otraVez.push({ id: `otra-vez:${c}`, tipo: 'producto', conceptos: [c], linea: base, oc: ocDe(claveRenglonOc(l.oc_line)),
        aviso: 'Con ese empaque el precio no cuadra con tu orden. Corrígelo o, si está bien, vuelve a usarlo: entra sin medir su cantidad.' });
      continue;
    }
    if (!l?.oc_line || r?.recibeDeMas || !vieneDeMas(l)) continue;
    const oc = porClave.get(claveRenglonOc(l.oc_line));
    if (!oc) continue;
    const otra = otraOrden(l, ocs);
    if (otra) orden.push({ id: `orden:${c}`, tipo: 'orden', conceptos: [c], linea: l, actual: oc, otra });
    else deMas.push({ linea: l, oc });
  }
  const juntas = (id: string, yaLlego: boolean): Pregunta[] => {
    const xs = deMas.filter((x) => ((x.linea.pending_before ?? 0) <= HOLGURA) === yaLlego);
    const una = (cual: string, lineas: typeof xs): Pregunta => ({ id: cual, tipo: 'cantidad', conceptos: lineas.map((x) => x.linea.concepto), yaLlego, lineas });
    return !xs.length ? [] : unaPorUna.has(id) ? xs.map((x) => una(`${id}:${x.linea.concepto}`, [x])) : [una(id, xs)];
  };
  return [...producto, ...otraVez, ...orden, ...juntas('de-mas', false), ...juntas('ya-llego', true)];
}

// ── Qué producto de la orden se parece ───────────────────────────────────────────────────────────

/** La descripción del XML como se lee: sin comillas escapadas ni la fecha del pedimento, que no es parte del nombre. */
export function descripcionLimpia(texto: string | null | undefined): string {
  return (texto ?? '').replace(/&quot;/gi, '"').replace(/&amp;/gi, '&').replace(/&apos;|&#39;/gi, "'")
    .replace(/FECHA\s+PEDIMENTO:?\s*[\d/-]*/gi, ' ').replace(/^\s*"([^"]*)"/, '$1 ').replace(/\s+/g, ' ').trim();
}

/** Palabras comparables: sin acentos, en mayúsculas, separando letras de números («38P» → «38», «P»). */
export function palabras(texto: string | null | undefined): string[] {
  return descripcionLimpia(texto).replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/([A-Z])(\d)/g, '$1 $2').replace(/(\d)([A-Z])/g, '$1 $2')
    .split(/[^A-Z0-9.]+/).map((p) => p.replace(/^\.+|\.+$/g, '')).filter((p) => p.length >= 2 || /^\d$/.test(p));
}

/** Dos palabras se parecen: son iguales, o una abrevia a la otra desde el principio («CAM» → «CAMISETA»). */
function casan(a: string, b: string): number {
  if (a === b) return 1;
  if (/\d/.test(a) || /\d/.test(b)) return 0;
  const [corta, larga] = a.length <= b.length ? [a, b] : [b, a];
  if (corta.length >= 3 && larga.startsWith(corta)) return 0.8;
  // Abreviatura sin vocales: «BLS» de «BOLSA», «CHOC» ya cayó arriba.
  if (corta.length >= 3 && !/[AEIOU]/.test(corta) && corta[0] === larga[0] && larga.replace(/[AEIOU]/g, '').startsWith(corta)) return 0.6;
  let i = 0;
  while (i < corta.length && corta[i] === larga[i]) i++;
  return i >= 5 ? 0.7 : 0;
}

export interface Candidato {
  sku: string;
  oc: RenglonOcDelAviso;
  /** De 0 a 1: qué parte de las palabras que distinguen al producto también vienen en la factura. */
  parecido: number;
}
/** Menos que esto no se enseña como parecido: sería adivinar en voz alta. */
export const PARECIDO_MIN = 0.3;

/**
 * Los productos de las órdenes abiertas, del más parecido al menos parecido por su nombre. Sólo ORDENA lo que la persona va a
 * elegir: nunca liga nada (la Suite no empareja por descripción, contrato de `[PQ.149]`). Una palabra pesa más mientras menos
 * productos la traen: el nombre de la marca, que viene en todos, no distingue a ninguno.
 */
export function candidatosDe(l: Pick<RenglonDelAviso, 'description' | 'sku'>, ocs: readonly RenglonOcDelAviso[]): Candidato[] {
  const porSku = new Map<string, RenglonOcDelAviso[]>();
  for (const o of ocs) porSku.set(o.sku, [...(porSku.get(o.sku) ?? []), o]);
  const textos = new Map([...porSku].map(([sku, os]) => [sku, [...new Set(palabras(os[0].name))]] as const));
  const enCuantos = new Map<string, number>();
  for (const ps of textos.values()) for (const p of ps) enCuantos.set(p, (enCuantos.get(p) ?? 0) + 1);
  const peso = (p: string): number => Math.log(1 + porSku.size / (enCuantos.get(p) ?? 1)) * (/^\d/.test(p) ? 0.7 : 1);
  const deFactura = [...new Set(palabras(l.description))];
  return [...porSku].map(([sku, os]) => {
    let total = 0, casa = 0;
    for (const p of textos.get(sku) ?? []) {
      const w = peso(p);
      total += w;
      casa += w * Math.max(0, ...deFactura.map((q) => casan(p, q)));
    }
    return { sku, oc: renglonQueEspera(os), parecido: sku === l.sku ? 1 : total ? casa / total : 0 };
  }).sort((a, b) => b.parecido - a.parecido || a.sku.localeCompare(b.sku));
}

/**
 * Días que pasaron entre la factura y una orden hecha DESPUÉS de ella; 0 si la orden ya existía. Es un aviso, no un filtro:
 * capturar la orden uno o dos días después de la factura es costumbre, y esconderla dejaría sin salida esos vales.
 */
export function diasDespues(factura: string, orden: string): number {
  const d = Math.round((Date.parse(`${orden}T00:00:00Z`) - Date.parse(`${factura}T00:00:00Z`)) / 86_400_000);
  return d > 0 ? d : 0;
}

/** Llegó todo lo pedido. Que no falte nada no basta: puede estar comprometido en otro vale que todavía no llega. */
export const llegoCompleta = (oc: RenglonOcDelAviso): boolean => oc.received_quantity != null && oc.received_quantity >= oc.ordered_quantity - HOLGURA;

/** De los renglones de un producto, el que todavía espera mercancía; entre varios, el de la orden más nueva. */
export function renglonQueEspera(os: readonly RenglonOcDelAviso[]): RenglonOcDelAviso {
  return [...os].sort((a, b) => Number((b.pending_quantity ?? 0) > HOLGURA) - Number((a.pending_quantity ?? 0) > HOLGURA)
    || b.oc_date.localeCompare(a.oc_date) || a.renglon - b.renglon)[0];
}

/**
 * Cuántas unidades de la orden trae cada unidad facturada, según los precios: una SUGERENCIA que la persona confirma o
 * corrige, nunca una liga. Sólo se sugiere cuando el cociente cae a menos de 12 % de un entero; si no, se deja en blanco.
 */
export function factorSugerido(l: RenglonDelAviso, oc: RenglonOcDelAviso): number | null {
  const q = Number(l.invoiced_quantity), precio = Number(oc.price_before_tax);
  if (!(q > 0) || !(precio > 0)) return null;
  const razon = netoDe(l) / q / precio;
  const n = Math.round(razon);
  return n >= 1 && Math.abs(razon / n - 1) <= 0.12 ? n : null;
}

// ── Lo que se informa ────────────────────────────────────────────────────────────────────────────

/** Cuánto de más (o de menos) cobra un concepto ligado contra el precio de su orden, SIN impuestos. `null` = no se compara. */
export function diferenciaDePrecio(l: RenglonDelAviso): number | null {
  if (!l.oc_line || l.comparison == null || l.comparison === 'igual' || !l.invoiced_price_before_tax || l.oc_price_equivalent_before_tax == null) return null;
  return netoDe(l) * (1 - l.oc_price_equivalent_before_tax / l.invoiced_price_before_tax);
}

export interface ResumenDelVale {
  conceptos: number;
  entran: number;
  /** SIN impuestos, después de descuento. */
  entra: number;
  noEntra: number;
  /** Ligados al mismo precio y sin venir de más. */
  cuadran: number;
  masCaros: { n: number; monto: number };
  masBaratos: { n: number; monto: number };
  /** Su producto se conoce y ninguna orden abierta lo pidió. */
  sinOrden: RenglonDelAviso[];
  /** Ligados cuya cantidad o cuyo faltante no se pudo medir. */
  sinMedir: number;
}

export function resumenDe(propuestas: readonly RenglonDelAviso[], actuales: ReadonlyMap<number, RenglonDelAviso>, respuestas: ReadonlyMap<number, Respuesta>): ResumenDelVale {
  const s: ResumenDelVale = { conceptos: propuestas.length, entran: 0, entra: 0, noEntra: 0, cuadran: 0,
    masCaros: { n: 0, monto: 0 }, masBaratos: { n: 0, monto: 0 }, sinOrden: [], sinMedir: 0 };
  for (const base of propuestas) {
    const l = actuales.get(base.concepto) ?? base;
    if (!decisionDe(base, respuestas.get(base.concepto)).liga) {
      s.noEntra += netoDe(base);
      if (base.state === 'sin_oc' && respuestas.get(base.concepto)?.liga === undefined) s.sinOrden.push(base);
      continue;
    }
    s.entran++;
    s.entra += netoDe(base);
    const d = diferenciaDePrecio(l), mas = vieneDeMas(l);
    if (mas == null) s.sinMedir++;
    if (d != null && d > 0) { s.masCaros.n++; s.masCaros.monto += d; }
    else if (d != null && d < 0) { s.masBaratos.n++; s.masBaratos.monto -= d; }
    else if (mas === false && l.comparison === 'igual') s.cuadran++;
  }
  return s;
}

// ── Cómo se escribe ──────────────────────────────────────────────────────────────────────────────

/** «1 caja», «25 cajas», «5 kg». Un rótulo que no es una unidad con nombre (`H87`, `500`) se dice «unidad». */
export function unidadEnPalabras(rotulo: string | null | undefined, n = 1): string {
  const nombre = nombreDeUnidad(rotulo);
  if (/^(kilos?|kgs?|kgms?|kilogramos?)$/.test(nombre)) return 'kg';
  const base = /^(ca|cajas?)$/.test(nombre) ? 'caja' : /^(pz|pzas?|piezas?)$/.test(nombre) ? 'pieza' : !nombre || /\d/.test(nombre) ? 'unidad' : nombre;
  return n === 1 ? base : base === 'unidad' ? 'unidades' : base.endsWith('s') ? base : `${base}s`;
}
export const numero = (v: number, dec = 2): string => Number(v).toLocaleString('es-MX', { maximumFractionDigits: dec });
export const cuantas = (n: number, rotulo: string | null | undefined): string => `${numero(n)} ${unidadEnPalabras(rotulo, n)}`;
export const pesos = (v: number): string => Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
