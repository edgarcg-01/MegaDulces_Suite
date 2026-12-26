/**
 * `[PQ.149]` El aviso de entrega — las reglas PURAS para llevar un renglón de la factura del proveedor a la unidad
 * de su OC, y decir si la factura pasa sola.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_PROVEEDOR_AVISO_DE_ENTREGA.md` §4 (DP6, DP8: cada factura es un
 * vale; la cita es el camión) y `FASE_PQ_ANEXO_RECEPCION_EN_KEPLER.md` (la regla del 100 %, medida el 2026-12-01).
 *
 * La cadena, sin adivinar unidades (regla 10):
 *   1. el código del proveedor (`NoIdentificacion`) → el SKU, por la equivalencia APRENDIDA de su historia (`[PQ.148]`,
 *      `commercial.v_supplier_item_code_history`), nunca por la descripción;
 *   2. la cantidad facturada × `factor_kepler` (cuántas unidades de Kepler por unidad facturada, aprendido de la
 *      misma historia) → la cantidad en la unidad en que Kepler aplica;
 *   3. la ESCALA contra el precio de la OC → la cantidad y el precio en la unidad de la OC. Es la regla de
 *      `[PQ.157]` (vista `commercial.v_application_line_cost`): si los precios están a menos de 2× es la misma
 *      escala; si no, el factor sale de la ficha de la sucursal (`kdii.c81`, `kdii.c84`, `c84/c81`), el candidato
 *      más cercano dentro de la banda; si ninguno casa o dos casan casi igual, NO se decide. Nunca se redondea un
 *      cociente a entero: haría circular el veredicto.
 *
 * ⛔ `elegirEscala` es la SEGUNDA copia de una regla que vive en SQL (la vista de PQ.157). La prueba de la medición
 * C0 compara las dos sobre todos los renglones de 60 días; si alguien cambia una, esa prueba se pone roja.
 *
 * Los precios son SIN impuestos en las tres puntas: `ValorUnitario` del CFDI (antes de traslados), `kdm2.c12` de la
 * OC y de la aplicación. No lee el reloj ni la base.
 */
import { CENTAVO_COSTO, TOL_COSTO } from './application-cost.contract';

/** Fuera de esta banda (×2) los precios no están en la misma unidad. Igual que la vista de PQ.157. */
export const BANDA_ESCALA = 2;
/** Dos factores de la ficha «casan casi igual» si el segundo está a menos de 2× la distancia del primero… */
export const AMBIGUO_ESCALA = 2;
/** …salvo que el primero sea prácticamente exacto (a 0.5 % en escala logarítmica). */
export const EXACTO_ESCALA = 0.005;

/** El código del proveedor como lo compara PQ.148: recortado, en mayúsculas, espacios colapsados; menos de 3 = sin código. */
export function normalizarCodigoProveedor(codigo: string | null | undefined): string | null {
  if (codigo == null) return null;
  const n = codigo.trim().replace(/\s+/g, ' ').toUpperCase();
  return n.length >= 3 ? n : null;
}

/**
 * De qué lado está la unidad grande. `aplicacion` = la unidad en que Kepler aplica (la de `factor_kepler`).
 * Las listas son la fuente de los tipos y de los CHECK de `commercial.supplier_delivery_notice_lines`: la prueba de
 * base (`test-newdb-pq149-aviso.js`) las compara contra la tabla.
 */
export const LADOS_ESCALA = ['misma', 'oc_en_unidad_mayor', 'aplicacion_en_unidad_mayor'] as const;
export type LadoEscala = (typeof LADOS_ESCALA)[number];
export const PROBLEMAS_ESCALA = ['sin_precio', 'otra_escala_sin_factor', 'otra_escala_ambigua'] as const;
export type ProblemaEscala = (typeof PROBLEMAS_ESCALA)[number];
export type ResultadoEscala = { lado: LadoEscala; factor: number } | { problema: ProblemaEscala };
export const COMPARACIONES_OC = ['igual', 'sube', 'baja'] as const;
export type ComparacionOc = (typeof COMPARACIONES_OC)[number];

/**
 * La escala entre el precio de la OC y otro precio del mismo producto (el aplicado, o el facturado ya llevado a la
 * unidad de Kepler), con los factores de la ficha de esa sucursal. Port exacto de la vista de PQ.157.
 */
export function elegirEscala(
  precioOc: number | null | undefined,
  precioOtro: number | null | undefined,
  ficha: { c81: number | null | undefined; c84: number | null | undefined },
): ResultadoEscala {
  if (!(Number(precioOc) > 0) || !(Number(precioOtro) > 0)) return { problema: 'sin_precio' };
  const oc = Number(precioOc), otro = Number(precioOtro);
  const cociente = Math.max(oc, otro) / Math.min(oc, otro);
  if (cociente < BANDA_ESCALA) return { lado: 'misma', factor: 1 };
  const f2 = ficha.c81 == null ? null : Number(ficha.c81);
  const f3 = ficha.c84 == null ? null : Number(ficha.c84);
  const crudos = [f2, f3, f2 && f3 != null ? f3 / f2 : null];
  const vistos = new Set<number>();
  const candidatos: { k: number; d: number }[] = [];
  for (const k of crudos) {
    if (k == null || !Number.isFinite(k) || !(k > 1.0001) || vistos.has(k)) continue;
    vistos.add(k);
    const q = cociente / k;
    if (q > 1 / BANDA_ESCALA && q < BANDA_ESCALA) candidatos.push({ k, d: Math.abs(Math.log(q)) });
  }
  candidatos.sort((a, b) => a.d - b.d);
  if (!candidatos.length) return { problema: 'otra_escala_sin_factor' };
  const [primero, segundo] = candidatos;
  if (segundo && segundo.d < AMBIGUO_ESCALA * primero.d && primero.d > EXACTO_ESCALA) return { problema: 'otra_escala_ambigua' };
  return { lado: oc > otro ? 'oc_en_unidad_mayor' : 'aplicacion_en_unidad_mayor', factor: primero.k };
}

/** El precio de la OC llevado a la unidad del otro precio, con la escala ya elegida (como `precio_oc_equivalente`). */
export function precioOcEquivalente(precioOc: number, escala: { lado: LadoEscala; factor: number }): number {
  if (escala.lado === 'misma') return precioOc;
  return escala.lado === 'oc_en_unidad_mayor' ? precioOc / escala.factor : precioOc * escala.factor;
}

/** Igual, sube o baja contra la OC: a un centavo o 0.5 % es igual (el corte de PQ.157). */
export function compararConOc(precio: number, precioOcEq: number): ComparacionOc {
  if (Math.abs(precio - precioOcEq) <= CENTAVO_COSTO || Math.abs(precio / precioOcEq - 1) <= TOL_COSTO) return 'igual';
  return precio > precioOcEq ? 'sube' : 'baja';
}

/** Un renglón de vale vivo (`X-A-37`, no cancelado) ligado al renglón de OC: su cantidad y su precio, tal como Kepler los guarda. */
export interface ValeRecibido {
  cantidad: number;
  precio: number;
}

export type PendienteOc =
  | { pendiente: number; recibido: number; cambioDeEscala: boolean }
  | { problema: ProblemaEscala };

/**
 * Lo que falta por llegar de un renglón de OC, EN LA UNIDAD DE LA OC: lo pedido (`kdm2.c9`) menos lo que trae cada vale
 * vivo ligado a él, cada uno llevado a la unidad de la OC con su propia escala (su precio contra el de la OC y la ficha).
 *
 * Por qué no el `c24` de Kepler: lo resta crudo, sin convertir. Medido el 2026-12-01 (anexo P §3.14): la etiqueta del
 * vale copia la de la OC, pero el 29 % de los renglones de vale de la 08 se captura en otra escala (la OC en caja, el
 * vale por pieza), y ahí el `c24` queda negativo. Si un vale no tiene escala que decidir, el pendiente NO se sabe: se
 * dice, no se inventa. Puede salir negativo: es mercancía recibida de más, no un error (se comprobó por el precio).
 */
export function pendienteDeLaOc(
  pedido: number,
  precioOc: number,
  ficha: { c81: number | null | undefined; c84: number | null | undefined },
  vales: readonly ValeRecibido[],
): PendienteOc {
  let recibido = 0;
  let cambioDeEscala = false;
  for (const v of vales) {
    const e = elegirEscala(precioOc, v.precio, ficha);
    if ('problema' in e) return { problema: e.problema };
    if (e.lado !== 'misma') cambioDeEscala = true;
    recibido += e.lado === 'misma' ? v.cantidad : e.lado === 'oc_en_unidad_mayor' ? v.cantidad / e.factor : v.cantidad * e.factor;
  }
  return { pendiente: Number(pedido) - recibido, recibido, cambioDeEscala };
}

/** Un concepto del CFDI, como viene en el XML. Montos SIN impuestos. */
export interface ConceptoFactura {
  codigo: string | null;
  descripcion: string | null;
  cantidad: number;
  /** `Importe` del concepto (cantidad × valor unitario). */
  importe: number;
  /** `Descuento` del concepto, si trae. */
  descuento?: number | null;
  unidadSat?: string | null;
}

/** Lo aprendido de la historia para ese código del proveedor (`[PQ.148]`). */
export interface EquivalenciaAprendida {
  sku: string;
  /** Siempre cayó en el mismo SKU. */
  estable: boolean;
  /** Cantidad de Kepler por unidad facturada (la moda). */
  factorKepler: number | null;
  /** Cuántos factores distintos vio: más de 1 = la cantidad no se puede llevar sola. */
  factoresDistintos: number;
  /** Primera factura de la que se aprendió (ISO). Aprendida DESPUÉS de esta factura no cuenta para pasar sola. */
  primeraVez: string;
}

/** El renglón de la OC contra el que se compara (`kdm2` del `X-A-35`), con la ficha de la sucursal. */
export interface RenglonOcParaAviso {
  sku: string;
  /** Precio pactado por la unidad de la OC, SIN impuestos (`kdm2.c12`). */
  precio: number;
  /** Lo que falta por llegar, en la unidad de la OC; `null` = no se conoce (no se compromete nada). */
  pendiente: number | null;
  ficha: { c81: number | null; c84: number | null };
}

/**
 * El estado de un renglón del aviso, en tres grupos que la tabla hace cumplir (CHECK de coherencia):
 *  · LIGADOS: tienen renglón de OC, producto, escala y la cantidad que comprometen en la unidad de la OC;
 *  · SIN CANTIDAD (los problemas de escala): tienen renglón de OC, pero la cantidad en su unidad NO se sabe, así que
 *    no comprometen nada y lo en camino de ese renglón se declara no medido;
 *  · SIN LIGA: no van contra ninguna OC (lo que la factura trae y la OC no, DP2; o lo que no se pudo emparejar).
 */
export const ESTADOS_RENGLON_LIGADO = ['cuadra', 'precio_distinto', 'excede_pendiente'] as const;
export const ESTADOS_RENGLON_SIN_LIGA = [
  'sin_codigo', 'sin_equivalencia', 'equivalencia_inestable', 'equivalencia_posterior', 'factor_inestable', 'sin_oc',
] as const;
export const ESTADOS_RENGLON_AVISO = [...ESTADOS_RENGLON_LIGADO, ...PROBLEMAS_ESCALA, ...ESTADOS_RENGLON_SIN_LIGA] as const;
export type EstadoRenglonAviso = (typeof ESTADOS_RENGLON_AVISO)[number];

/** El aviso vive confirmado hasta que se cancela; cancelar no borra (`commercial.supplier_delivery_notices.status`). */
export const ESTADOS_AVISO = ['confirmado', 'cancelado'] as const;
export type EstadoAviso = (typeof ESTADOS_AVISO)[number];

/** Quién puso la liga del renglón: se aceptó la propuesta tal cual, o la persona la cambió (la medida de `[PQ.151]`). */
export const LIGADO_POR = ['propuesta', 'persona'] as const;
export type LigadoPor = (typeof LIGADO_POR)[number];

export interface RenglonAviso {
  estado: EstadoRenglonAviso;
  codigo: string | null;
  sku: string | null;
  /** Cantidad en la unidad en que Kepler aplica (cantidad facturada × factor). */
  cantidadKepler: number | null;
  /** Cantidad en la unidad de la OC. */
  cantidadOc: number | null;
  /** Precio neto facturado por unidad de Kepler, sin impuestos. */
  precioKepler: number | null;
  /** Precio de la OC llevado a la unidad de Kepler. */
  precioOcEquivalente: number | null;
  escala: { lado: LadoEscala; factor: number } | null;
  comparacion: ComparacionOc | null;
}

const vacio = (estado: EstadoRenglonAviso, codigo: string | null, sku: string | null = null): RenglonAviso => ({
  estado, codigo, sku, cantidadKepler: null, cantidadOc: null, precioKepler: null, precioOcEquivalente: null, escala: null, comparacion: null,
});

/**
 * Lleva un concepto de la factura a la unidad de su renglón de OC. El primer problema que encuentra es su estado:
 * el orden es el de la regla del 100 % (código → equivalencia → OC → escala → precio → cantidad).
 *
 * @param fechaFactura ISO de la factura: la equivalencia aprendida DESPUÉS no cuenta (no se aprende de sí misma).
 * @param ligaManual la persona liga el concepto con SU factor: la equivalencia es la suya y no una aprendida del
 *   código, así que un concepto sin código (el atributo es opcional en el CFDI 4.0) también se puede ligar.
 */
export function llevarALaOc(
  concepto: ConceptoFactura,
  equivalencia: EquivalenciaAprendida | null,
  renglonOc: RenglonOcParaAviso | null,
  fechaFactura: string,
  ligaManual = false,
): RenglonAviso {
  const codigo = normalizarCodigoProveedor(concepto.codigo);
  if (!codigo && !ligaManual) return vacio('sin_codigo', null);
  if (!equivalencia) return vacio('sin_equivalencia', codigo);
  if (!equivalencia.estable) return vacio('equivalencia_inestable', codigo, equivalencia.sku);
  if (!(equivalencia.primeraVez < fechaFactura)) return vacio('equivalencia_posterior', codigo, equivalencia.sku);
  const factor = equivalencia.factorKepler == null ? null : Number(equivalencia.factorKepler);
  if (!(factor != null && factor > 0) || equivalencia.factoresDistintos > 1) return vacio('factor_inestable', codigo, equivalencia.sku);
  if (!renglonOc || renglonOc.sku !== equivalencia.sku) return vacio('sin_oc', codigo, equivalencia.sku);

  const cantidad = Number(concepto.cantidad);
  const neto = Number(concepto.importe) - Number(concepto.descuento ?? 0);
  const cantidadKepler = cantidad * factor;
  const precioKepler = cantidadKepler > 0 ? neto / cantidadKepler : null;
  const escala = elegirEscala(renglonOc.precio, precioKepler, renglonOc.ficha);
  if ('problema' in escala) return { ...vacio(escala.problema, codigo, equivalencia.sku), cantidadKepler, precioKepler };

  const cantidadOc = escala.lado === 'misma' ? cantidadKepler
    : escala.lado === 'oc_en_unidad_mayor' ? cantidadKepler / escala.factor : cantidadKepler * escala.factor;
  const precioEq = precioOcEquivalente(renglonOc.precio, escala);
  const comparacion = compararConOc(precioKepler as number, precioEq);
  const base: RenglonAviso = {
    estado: 'cuadra', codigo, sku: equivalencia.sku, cantidadKepler, cantidadOc, precioKepler, precioOcEquivalente: precioEq, escala, comparacion,
  };
  if (comparacion !== 'igual') return { ...base, estado: 'precio_distinto' };
  // Una milésima de holgura: la cantidad se llevó por un factor y puede traer decimales de la división.
  if (renglonOc.pendiente != null && cantidadOc > renglonOc.pendiente + 0.001) return { ...base, estado: 'excede_pendiente' };
  return base;
}

/** La factura pasa sola sólo si TODOS sus renglones cuadran (regla del 100 %); uno que no, y va entera a revisión. */
export function pasaSola(renglones: readonly Pick<RenglonAviso, 'estado'>[]): boolean {
  return renglones.length > 0 && renglones.every((r) => r.estado === 'cuadra');
}

// ── Proponer y confirmar un aviso (tramo 4, la API) ─────────────────────────────────────────────────────────────

/** Un renglón de OC por su llave de Kepler (`kdm2` del `X-A-35`); la sucursal es la del aviso. */
export interface OcLineRef {
  subtipo: string;
  folio: string;
  renglon: number;
}

export const claveRenglonOc = (r: OcLineRef): string => `${String(r.subtipo).trim()}|${String(r.folio).trim()}|${Number(r.renglon)}`;

/** Un concepto del XML con su posición en la factura (desde 1, como la lee `[PQ.148]`). Montos SIN impuestos. */
export interface ConceptoXml extends ConceptoFactura {
  concepto: number;
}

/** Un renglón de una OC abierta del proveedor en la sucursal, listo para comparar. */
export interface RenglonOcAbierto extends OcLineRef {
  sku: string;
  /** Fecha de la OC (ISO): entre renglones igual de buenos gana la OC más vieja. */
  fechaOc: string;
  /** Precio pactado por la unidad de la OC, SIN impuestos (`kdm2.c12`). */
  precio: number;
  ficha: { c81: number | null; c84: number | null };
  /** Lo que falta por llegar, en la unidad de la OC, YA SIN lo en camino de otros avisos. `null` = no medido. */
  pendiente: number | null;
}

export interface RenglonPropuesto extends RenglonAviso {
  concepto: number;
  liga: OcLineRef | null;
  /** Lo pendiente del renglón de OC contra el que se comparó, antes de este concepto. `null` = no medido o sin liga. */
  pendienteOc: number | null;
}

/** Del mejor al peor, para elegir entre renglones de OC del mismo producto. Los demás estados no ligan. */
const RANGO_PROPUESTA: Partial<Record<EstadoRenglonAviso, number>> = {
  cuadra: 0, excede_pendiente: 1, precio_distinto: 2, sin_precio: 3, otra_escala_sin_factor: 3, otra_escala_ambigua: 3,
};
const liga = (e: EstadoRenglonAviso): boolean => RANGO_PROPUESTA[e] != null;

const evaluarContra = (c: ConceptoXml, eq: EquivalenciaAprendida | null, r: RenglonOcAbierto, pendiente: number | null, fecha: string, ligaManual = false) =>
  llevarALaOc(c, eq, { sku: r.sku, precio: r.precio, pendiente, ficha: r.ficha }, fecha, ligaManual);

/** Lo que un concepto compromete se le resta al renglón; si no se sabe cuánto, lo que queda tampoco se sabe. */
function descontar(restante: Map<string, number | null>, r: OcLineRef, cantidadOc: number | null): void {
  const k = claveRenglonOc(r);
  const antes = restante.get(k) ?? null;
  restante.set(k, antes == null || cantidadOc == null ? null : antes - cantidadOc);
}

const porPosicion = (xs: readonly ConceptoXml[]) => [...xs].sort((a, b) => a.concepto - b.concepto);
const refDe = (r: OcLineRef): OcLineRef => ({ subtipo: String(r.subtipo).trim(), folio: String(r.folio).trim(), renglon: Number(r.renglon) });

/**
 * La propuesta de la Suite para una factura, concepto por concepto y en su orden:
 *  1. la equivalencia aprendida de su código (`[PQ.148]`, por el código normalizado);
 *  2. los renglones abiertos de ESE producto, cada uno evaluado con lo que le queda pendiente (ya descontado lo que
 *     tomaron los conceptos anteriores de la misma factura). Gana el mejor estado —cuadra, excede lo pendiente, precio
 *     distinto, sin cantidad— y, entre iguales, la OC más vieja;
 *  3. sin equivalencia que deje ligar, o sin renglón de ese producto, el concepto va sin liga con su motivo.
 * Un concepto va contra UN renglón (no se reparte entre dos OC: anexo P §3 punto 15 b).
 */
export function proponerAviso(
  conceptos: readonly ConceptoXml[],
  equivalencias: ReadonlyMap<string, EquivalenciaAprendida>,
  renglones: readonly RenglonOcAbierto[],
  fechaFactura: string,
): RenglonPropuesto[] {
  const restante = new Map(renglones.map((r) => [claveRenglonOc(r), r.pendiente] as const));
  const orden = [...renglones].sort((a, b) => a.fechaOc.localeCompare(b.fechaOc) || a.folio.localeCompare(b.folio) || a.renglon - b.renglon);
  return porPosicion(conceptos).map((c) => {
    const codigo = normalizarCodigoProveedor(c.codigo);
    const eq = codigo ? equivalencias.get(codigo) ?? null : null;
    let mejor: { r: RenglonOcAbierto; res: RenglonAviso; pendiente: number | null } | null = null;
    for (const r of eq ? orden.filter((x) => x.sku === eq.sku) : []) {
      const pendiente = restante.get(claveRenglonOc(r)) ?? null;
      const res = evaluarContra(c, eq, r, pendiente, fechaFactura);
      if (!liga(res.estado)) continue;
      if (!mejor || (RANGO_PROPUESTA[res.estado] as number) < (RANGO_PROPUESTA[mejor.res.estado] as number)) mejor = { r, res, pendiente };
    }
    if (!mejor) return { ...llevarALaOc(c, eq, null, fechaFactura), concepto: c.concepto, liga: null, pendienteOc: null };
    descontar(restante, mejor.r, mejor.res.cantidadOc);
    return { ...mejor.res, concepto: c.concepto, liga: refDe(mejor.r), pendienteOc: mejor.pendiente };
  });
}

/**
 * Pasa sola: todo cuadra Y lo pendiente de cada renglón ligado se pudo medir. Si lo pendiente no se sabe, «cuadra»
 * sólo dice que el precio y la escala casan, no que la cantidad quepa: va a revisión (regla 11).
 */
export function avisoPasaSolo(renglones: readonly Pick<RenglonPropuesto, 'estado' | 'pendienteOc'>[]): boolean {
  return pasaSola(renglones) && renglones.every((r) => r.pendienteOc != null);
}

/**
 * El factor que la persona escribe a mano (unidades de Kepler por unidad facturada), del 1/10,000 al 100,000. Fuera
 * de ahí no es un factor sino un dedazo, y desde 10^12 ni cabe en `kepler_factor numeric(18,6)`: la base lo rechaza
 * con un 500 (lo encontró la revisión independiente del PR con 1e13).
 */
export const FACTOR_MANUAL_MIN = 0.0001;
export const FACTOR_MANUAL_MAX = 100000;
export const factorManualValido = (f: unknown): boolean =>
  typeof f === 'number' && Number.isFinite(f) && f >= FACTOR_MANUAL_MIN && f <= FACTOR_MANUAL_MAX;

/** Lo que la persona decide de un concepto: su renglón de OC (o ninguno) y, si lo liga ella, el factor. */
export interface EleccionConcepto {
  concepto: number;
  liga: OcLineRef | null;
  /** Unidades de Kepler por unidad facturada. Sólo cuando la persona liga un concepto que la historia no sabe llevar. */
  factor?: number | null;
}

export interface RenglonConfirmado extends RenglonPropuesto {
  /** El factor con que se llevó (aprendido o el de la persona); `null` si va sin liga. */
  factor: number | null;
  /** El precio de la OC por su unidad, SIN impuestos; `null` sin liga o si la OC no trae precio. */
  precioOc: number | null;
  ligadoPor: LigadoPor;
}

/**
 * Confirmar: la decisión de la persona sobre CADA concepto, evaluada otra vez con lo pendiente de hoy (el servidor no
 * le cree a la pantalla). Errores, si:
 *  · falta un concepto, sobra uno o viene repetido;
 *  · el renglón de OC no es de las OC abiertas de ese proveedor en esa sucursal;
 *  · la persona liga un concepto que la historia no lleva a ESE producto (o lo lleva con un factor dudoso) y no dice
 *    el factor; con el factor, la liga es suya (`persona`).
 * `propuesta` = la persona dejó la liga que propuso la Suite (la medida de `[PQ.151]`); cualquier cambio es `persona`.
 */
export function confirmarAviso(
  conceptos: readonly ConceptoXml[],
  equivalencias: ReadonlyMap<string, EquivalenciaAprendida>,
  renglones: readonly RenglonOcAbierto[],
  fechaFactura: string,
  elecciones: readonly EleccionConcepto[],
): { renglones: RenglonConfirmado[] } | { errores: string[] } {
  const r = evaluarElecciones(conceptos, equivalencias, renglones, fechaFactura, elecciones);
  return r.errores.length ? { errores: r.errores.map((e) => e.mensaje) } : { renglones: r.renglones };
}

/**
 * `[PQ.151]` Por qué una elección no se puede confirmar, con su concepto: la pantalla lo pone en la fila de ese concepto
 * y, si es `pide_factor`, pregunta el factor ahí mismo. `concepto` es `null` en lo que no es de un concepto de la factura.
 */
export const TIPOS_ERROR_ELECCION = [
  'concepto_ajeno', 'concepto_repetido', 'concepto_faltante', 'factor_invalido', 'factor_sin_liga', 'renglon_ajeno', 'pide_factor',
] as const;
export type TipoErrorEleccion = (typeof TIPOS_ERROR_ELECCION)[number];
export interface ErrorEleccion {
  concepto: number;
  tipo: TipoErrorEleccion;
  mensaje: string;
}

/**
 * Evaluar las decisiones de la persona SIN guardar (`[PQ.151]`, `POST compras/avisos-entrega/evaluar`) — y lo mismo que
 * confirmar evalúa antes de guardar: `confirmarAviso` es esta función con los errores en palabras. Con un error de forma
 * (falta un concepto, sobra o se repite) no se evalúa nada; con errores de un concepto, los demás sí se evalúan, para
 * que la pantalla muestre el resultado de cada fila mientras la persona corrige la que falla.
 */
export function evaluarElecciones(
  conceptos: readonly ConceptoXml[],
  equivalencias: ReadonlyMap<string, EquivalenciaAprendida>,
  renglones: readonly RenglonOcAbierto[],
  fechaFactura: string,
  elecciones: readonly EleccionConcepto[],
): { renglones: RenglonConfirmado[]; errores: ErrorEleccion[] } {
  const propuesta = new Map(proponerAviso(conceptos, equivalencias, renglones, fechaFactura).map((p) => [p.concepto, p] as const));
  const errores: ErrorEleccion[] = [];
  const error = (concepto: number, tipo: TipoErrorEleccion, mensaje: string) => errores.push({ concepto, tipo, mensaje });
  const porConcepto = new Map<number, EleccionConcepto>();
  for (const e of elecciones) {
    if (!propuesta.has(e.concepto)) error(e.concepto, 'concepto_ajeno', `El concepto ${e.concepto} no está en la factura.`);
    else if (porConcepto.has(e.concepto)) error(e.concepto, 'concepto_repetido', `El concepto ${e.concepto} viene dos veces.`);
    else porConcepto.set(e.concepto, e);
  }
  for (const c of conceptos) if (!porConcepto.has(c.concepto)) error(c.concepto, 'concepto_faltante', `Falta decir qué pasa con el concepto ${c.concepto}.`);
  if (errores.length) return { renglones: [], errores };

  const abiertos = new Map(renglones.map((r) => [claveRenglonOc(r), r] as const));
  const restante = new Map(renglones.map((r) => [claveRenglonOc(r), r.pendiente] as const));
  const salida: RenglonConfirmado[] = [];
  for (const c of porPosicion(conceptos)) {
    const e = porConcepto.get(c.concepto) as EleccionConcepto;
    const p = propuesta.get(c.concepto) as RenglonPropuesto;
    const codigo = normalizarCodigoProveedor(c.codigo);
    const aprendida = codigo ? equivalencias.get(codigo) ?? null : null;
    const manual = e.factor != null;
    if (manual && !factorManualValido(Number(e.factor))) {
      error(c.concepto, 'factor_invalido', `Concepto ${c.concepto}: el factor tiene que ser un número mayor que cero, de ${FACTOR_MANUAL_MIN} a ${FACTOR_MANUAL_MAX.toLocaleString('en-US')} unidades de Kepler por unidad facturada.`);
      continue;
    }
    if (!e.liga) {
      if (manual) { error(c.concepto, 'factor_sin_liga', `Concepto ${c.concepto}: el factor sólo sirve para ligarlo a un renglón de OC.`); continue; }
      salida.push({ ...llevarALaOc(c, aprendida, null, fechaFactura), concepto: c.concepto, liga: null, pendienteOc: null,
        factor: null, precioOc: null, ligadoPor: p.liga ? 'persona' : 'propuesta' });
      continue;
    }
    const r = abiertos.get(claveRenglonOc(e.liga));
    if (!r) {
      error(c.concepto, 'renglon_ajeno', `Concepto ${c.concepto}: el renglón ${e.liga.renglon} de la OC ${e.liga.folio} no es de las OC abiertas de este proveedor en esta sucursal.`);
      continue;
    }
    const eq: EquivalenciaAprendida | null = manual
      ? { sku: r.sku, estable: true, factorKepler: Number(e.factor), factoresDistintos: 1, primeraVez: '0000-01-01' }
      : aprendida;
    const pendiente = restante.get(claveRenglonOc(r)) ?? null;
    const res = eq && eq.sku === r.sku ? evaluarContra(c, eq, r, pendiente, fechaFactura, manual) : null;
    if (!res || !liga(res.estado)) {
      error(c.concepto, 'pide_factor', `Concepto ${c.concepto}: lo aprendido de su código no lo lleva solo al producto ${r.sku}; di cuántas unidades de Kepler trae cada unidad facturada.`);
      continue;
    }
    descontar(restante, r, res.cantidadOc);
    const igualALaPropuesta = !manual && p.liga != null && claveRenglonOc(p.liga) === claveRenglonOc(r);
    salida.push({ ...res, concepto: c.concepto, liga: refDe(r), pendienteOc: pendiente, factor: (eq as EquivalenciaAprendida).factorKepler,
      precioOc: r.precio > 0 ? r.precio : null, ligadoPor: igualALaPropuesta ? 'propuesta' : 'persona' });
  }
  return { renglones: salida, errores };
}

// ── Las formas de la API (`compras/avisos-entrega`) ─────────────────────────────────────────────────────────────

/** La factura del aviso, leída de `fiscal.cfdis` (no se copia). */
export interface FacturaDelAviso {
  cfdi_id: string;
  uuid: string;
  serie: string | null;
  folio: string | null;
  /** Fecha de emisión en México (ISO). */
  invoice_date: string;
  issuer_rfc: string;
  issuer_name: string | null;
  /** Total del CFDI, CON impuestos. */
  total_with_tax: number | null;
  /** `vigente`, `cancelado` o `desconocido` (el SAT no lo ha confirmado: se dice, no se supone vigente). */
  sat_status: string;
}

/** Un proveedor de Kepler al que lleva el RFC de la factura (por `kdxd` o por la liga aprendida de `[PQ.150]`). */
export interface ProveedorPosible {
  supplier_code: string;
  name: string | null;
  /** Tiene OC abiertas en la sucursal del aviso. */
  has_open_oc: boolean;
}

/** Un renglón de OC abierta, con lo que falta por llegar EN SU UNIDAD. */
export interface RenglonOcDelAviso extends OcLineRef {
  sku: string;
  name: string | null;
  unit: string | null;
  oc_date: string;
  ordered_quantity: number;
  price_before_tax: number;
  /** Lo recibido en vales vivos, en la unidad de la OC; `null` = no medido (un vale sin escala que decidir). */
  received_quantity: number | null;
  /** Lo comprometido por otros avisos confirmados; `null` = no medido. */
  in_transit_quantity: number | null;
  /** Pedido − recibido − en camino; `null` = no medido. Negativo = llegó de más. */
  pending_quantity: number | null;
}

/** Un concepto de la factura con lo que la Suite propone (o lo que se confirmó). Montos SIN impuestos. */
export interface RenglonDelAviso {
  concepto: number;
  supplier_item_code: string | null;
  description: string | null;
  invoiced_quantity: number;
  invoiced_unit: string | null;
  amount_before_tax: number;
  discount_before_tax: number;
  state: EstadoRenglonAviso;
  sku: string | null;
  kepler_factor: number | null;
  oc_line: OcLineRef | null;
  /** Lo que compromete, en la unidad de la OC. */
  oc_quantity: number | null;
  /** Precio neto facturado por unidad de Kepler, SIN impuestos. */
  invoiced_price_before_tax: number | null;
  /** Precio de la OC llevado a la unidad de Kepler, SIN impuestos. */
  oc_price_equivalent_before_tax: number | null;
  scale: { side: LadoEscala; factor: number } | null;
  comparison: ComparacionOc | null;
  /** Lo pendiente del renglón de OC antes de este concepto; `null` = no medido o sin liga. */
  pending_before: number | null;
  /** Sólo en un aviso confirmado. */
  linked_by?: LigadoPor;
  /** `[PQ.151]` Sólo en un aviso guardado: el producto y la unidad del renglón de OC (en la propuesta van en `oc_lines`). */
  oc_name?: string | null;
  oc_unit?: string | null;
}

/** `GET compras/avisos-entrega/propuesta?uuid=&sucursal=[&proveedor=]` */
export interface PropuestaAvisoEntrega {
  sucursal: string;
  invoice: FacturaDelAviso;
  /** El proveedor contra cuyas OC se compara; `null` = no se pudo decidir (ver `supplier_candidates`). */
  supplier_code: string | null;
  supplier_candidates: ProveedorPosible[];
  /** Si la factura ya tiene un aviso vivo, cuál (no se puede confirmar otro). */
  live_notice_id: string | null;
  oc_lines: RenglonOcDelAviso[];
  lines: RenglonDelAviso[];
  passes_alone: boolean;
  /** Lo que no se pudo medir o decidir, en palabras. */
  notes: string[];
}

/** `POST compras/avisos-entrega` — la persona confirma: CADA concepto, con su renglón de OC o ninguno. */
export interface ConfirmarAvisoEntregaDto {
  uuid: string;
  sucursal: string;
  supplier_code: string;
  lines: { concepto: number; oc_line: OcLineRef | null; kepler_factor?: number | null }[];
}

/** `POST compras/avisos-entrega/:id/cancelar` */
export interface CancelarAvisoEntregaDto {
  reason: string;
}

/** Un aviso guardado (`GET compras/avisos-entrega/:id`, y lo que devuelven confirmar y cancelar). */
export interface AvisoEntrega {
  id: string;
  sucursal: string;
  supplier_code: string;
  status: EstadoAviso;
  invoice: FacturaDelAviso;
  lines: RenglonDelAviso[];
  passes_alone: boolean;
  created_by: string;
  created_at: string;
  cancel_reason: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
}

// ── `[PQ.151]` La pantalla: las facturas de la OC y evaluar sin guardar ──────────────────────────────────────────

/**
 * Hasta cuántos días atrás (por fecha de emisión) lista las facturas del proveedor el detalle de una OC. Medido el
 * 2026-12-02 (anexo P §4b): de la llegada a la Suite a su aplicación en Kepler pasan 0 días de mediana y 4.9 de p90, y
 * de 982 facturas aplicadas sólo 5 tardaron más de 15.
 */
export const DIAS_FACTURAS_DEL_PROVEEDOR = 15;
/** Tope de la lista. El máximo medido (15 días, con las ya aplicadas) fue 44; si se alcanza, se dice (`truncated`). */
export const MAX_FACTURAS_DEL_PROVEEDOR = 200;

/** Una factura recibida del proveedor (`GET compras/avisos-entrega/facturas`). Montos CON impuestos. */
export interface FacturaDelProveedor {
  uuid: string;
  serie: string | null;
  folio: string | null;
  /** Fecha de emisión en México (ISO). */
  invoice_date: string;
  /** Total del CFDI, CON impuestos. */
  total_with_tax: number | null;
  sat_status: string;
  /** El RFC con que se emitió. */
  issuer_rfc: string;
  /**
   * ¿Es el RFC que Kepler tiene para este proveedor (`kdxd.c10`)? `false` = entró por un RFC que la Suite aprendió de la
   * liga «folio + total» de `[PQ.150]` (otra razón social del proveedor, o una liga equivocada: no se sabe); medido el
   * 2026-12-02, 33 de 295 facturas de 15 días. `null` = Kepler no tiene RFC de este proveedor.
   */
  issuer_rfc_in_kepler: boolean | null;
  /** Cuántos conceptos trae (del timbre; `null` si la Suite no lo guardó). */
  concept_count: number | null;
  /** El aviso vivo de esta factura (en la sucursal que sea): ya está emparejada. */
  notice: { id: string; sucursal: string; created_by: string; created_at: string } | null;
  /** Kepler ya la aplicó (`X-A-20`, la liga de `[PQ.150]`): no hay nada que emparejar. `null` también si no se midió. */
  applied: { sucursal: string; folio: string; date: string } | null;
}

/** `GET compras/avisos-entrega/facturas?sucursal=&proveedor=` — las facturas del proveedor de una OC, la más nueva primero. */
export interface FacturasDelProveedor {
  sucursal: string;
  supplier_code: string;
  window_days: number;
  invoices: FacturaDelProveedor[];
  /** La lista llegó al tope (`MAX_FACTURAS_DEL_PROVEEDOR`): hay más que no vinieron. */
  truncated: boolean;
  /** Si la liga factura ↔ aplicación de `[PQ.150]` está calculada; si no, `applied` no se sabe y se dice en `notes`. */
  applied_measured: boolean;
  notes: string[];
}

/** Un error de una elección, con su concepto (`ErrorEleccion` en inglés, para la API). */
export interface ErrorDeEleccion {
  concepto: number;
  kind: TipoErrorEleccion;
  message: string;
}

/**
 * `POST compras/avisos-entrega/evaluar` (mismo cuerpo que confirmar) — lo que daría confirmar, sin guardar nada: cada
 * concepto que se pudo evaluar con su estado, su cantidad en la unidad de la OC y su precio contra el de la OC; y por
 * qué no los demás. Es lo que deja ver, ANTES de confirmar, que un factor escrito a mano da un precio que no es el de la OC.
 */
export interface EvaluacionAvisoEntrega {
  lines: RenglonDelAviso[];
  errors: ErrorDeEleccion[];
  /** Pasaría solo con estas decisiones (todo cuadra y lo pendiente se midió). `false` si hay errores. */
  passes_alone: boolean;
}

// ── `[PQ.112.5]` N2 · La bandeja del apartado «Vale de entrada» (anexo R, ficha N2) ─────────────────────────────

/**
 * Hasta cuántos días atrás (por fecha de creación) lista la bandeja los avisos confirmados. Los por registrar usan la
 * ventana de la factura, `DIAS_FACTURAS_DEL_PROVEEDOR`.
 */
export const DIAS_AVISOS_CONFIRMADOS = 30;
/**
 * Tope de cada lista de la bandeja. Medido el 2026-12-18 (anexo R, M19): 93 facturas por registrar en toda la red; en
 * toda la historia, 4 avisos confirmados. Si se alcanza, se dice (`truncated`).
 */
export const MAX_BANDEJA_VALE = 300;

/**
 * Una sucursal a la que puede ir la factura: el proveedor de Kepler al que lleva su RFC (`kdxd.c10` o la liga aprendida
 * de `[PQ.150]`) tiene ahí OC abiertas de 120 días. La factura no dice a qué sucursal va (anexo R, M21: cada una cae en
 * unas 4), así que la bandeja da todas y la persona elige. No dice si «pasa sola»: armarla para toda la red tarda
 * 6 minutos (M20), y se arma al abrir una (`GET propuesta`).
 */
export interface DestinoDelVale {
  sucursal: string;
  supplier_code: string;
  /** El nombre del proveedor en sus OC de esa sucursal (`kdm1.c32`). */
  supplier_name: string | null;
  /** Cuántas OC abiertas tiene el proveedor en esa sucursal. */
  open_oc: number;
  /** La persona puede confirmar el aviso en esa sucursal (su alcance de escritura en Almacén). */
  can_confirm: boolean;
}

/** Una factura recibida que espera su vale: de la ventana, vigente o sin confirmar ante el SAT, sin aviso confirmado y sin aplicar en Kepler. */
export interface FacturaPorRegistrar {
  uuid: string;
  serie: string | null;
  folio: string | null;
  /** Fecha de emisión en México (ISO). */
  invoice_date: string;
  issuer_rfc: string;
  issuer_name: string | null;
  /**
   * El desglose del CFDI, como un ticket (Edgar, 2026-12-20: en compras el monto va con Subtotal, Impuestos y Total).
   * `subtotal_before_tax` es el SubTotal del CFDI: SIN impuestos y ANTES del descuento. `taxes` = trasladados menos
   * retenidos. Subtotal − descuento + impuestos da el total al centavo salvo en unas pocas (medido 2026-12-20);
   * la pantalla dice cuando no cuadra.
   */
  subtotal_before_tax: number | null;
  discount_before_tax: number | null;
  taxes: number | null;
  /** Total del CFDI, CON impuestos. */
  total_with_tax: number | null;
  sat_status: string;
  concept_count: number | null;
  /** Al menos uno; ordenados por sucursal. */
  destinations: DestinoDelVale[];
}

/** Un aviso confirmado. Mientras no se encienda el escritor del vale (R3), el vale NO está en Kepler: la pantalla no lo dice «registrado». */
export interface AvisoConfirmadoEnBandeja {
  id: string;
  sucursal: string;
  supplier_code: string;
  uuid: string;
  serie: string | null;
  folio: string | null;
  invoice_date: string;
  issuer_name: string | null;
  /** El desglose del CFDI, como un ticket: ver `FacturaPorRegistrar`. */
  subtotal_before_tax: number | null;
  discount_before_tax: number | null;
  taxes: number | null;
  /** Total del CFDI, CON impuestos. */
  total_with_tax: number | null;
  /** Conceptos de la factura guardados en el aviso, y cuántos quedaron ligados a un renglón de OC. */
  lines: number;
  linked_lines: number;
  created_by: string;
  created_at: string;
  /** Kepler ya aplicó la factura (`X-A-20`, la liga de `[PQ.150]`). `null` también si no se midió (`applied_measured`). */
  applied: { sucursal: string; folio: string; date: string } | null;
}

/** `GET compras/avisos-entrega/bandeja` — el apartado «Vale de entrada»: lo que espera su vale y lo ya confirmado, de las sucursales que la persona ve. */
export interface BandejaValeEntrada {
  window_days: number;
  confirmed_window_days: number;
  /** Las sucursales que la persona ve; `null` = toda la red. */
  visible_sucursales: string[] | null;
  pending: FacturaPorRegistrar[];
  pending_truncated: boolean;
  confirmed: AvisoConfirmadoEnBandeja[];
  confirmed_truncated: boolean;
  /** Se pudo descontar lo que Kepler ya aplicó. `false`: la liga de `[PQ.150]` no está calculada y en «por registrar» puede haber facturas ya aplicadas. */
  applied_measured: boolean;
  notes: string[];
}

/**
 * Cuántas facturas por registrar puede llevar cada sucursal. Una factura cuenta UNA vez por sucursal aunque dos
 * proveedores suyos tengan OC ahí. La suma de las sucursales es mayor que el número de facturas: cada factura cae en
 * varias (M21), y por eso la pantalla nunca suma estas cifras para dar un total.
 */
export function facturasPorSucursal(pendientes: readonly Pick<FacturaPorRegistrar, 'destinations'>[]): Record<string, number> {
  const cuenta: Record<string, number> = {};
  for (const f of pendientes) {
    for (const s of new Set(f.destinations.map((d) => d.sucursal))) cuenta[s] = (cuenta[s] ?? 0) + 1;
  }
  return cuenta;
}
