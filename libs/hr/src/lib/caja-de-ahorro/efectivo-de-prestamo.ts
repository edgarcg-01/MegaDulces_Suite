/**
 * `[CAH.1.4e]` C1 — **La caja de efectivo de la caja de ahorro: cobrar el cheque, entregar en
 * efectivo, devolver lo que sobró y arquear.** Ninguna función escribe: dicen si el acto procede.
 *
 * ── Las decisiones de Edgar que lo forman (2026-12-28) ────────────────────────────────────────
 *  · *«Deben ser cajas diferentes»*: el efectivo de la caja de ahorro NO pasa por Caja General.
 *  · La guarda y entrega **Tesorería**, con un **testigo de Servicios al Personal** en cada entrega y en
 *    cada arqueo. El testigo es otra persona y tiene la llave de testigo.
 *  · **Sin fondo fijo**: se cobra un cheque de la cuenta de la empresa sólo por préstamos ya
 *    autorizados, por exactamente lo que suman; lo que no se entrega regresa al banco, y la caja
 *    **cierra el día en cero, arqueada**. Mientras quede efectivo de otro día, o un día sin arqueo, no
 *    se cobra otro cheque.
 *  · ⭐ **Cada peso de la caja es de un préstamo**: el cheque dice para cuáles, sólo se entrega en
 *    efectivo uno cuyo cheque ya entró, y lo que regresa al banco dice de cuáles es. Así la caja tiene
 *    siempre exactamente lo que suman los préstamos que esperan su efectivo, y el arqueo lo comprueba.
 *  · En efectivo **sólo con motivo escrito**, contado por billete y moneda, y firmado por quien recibe
 *    y por el testigo (Edgar, 2026-12-24: control igual o más estricto que Caja General).
 *
 * La base vuelve a frenar lo que puede (`entrega_ck` de `cah17`, saldo no negativo del libro); el
 * dominio lo dice antes, con su frase, y revisa lo que la base no ve (la llave del testigo, el día).
 */
import { hoyMxDe } from './autorizacion-de-prestamo';
import { LARGO_MAXIMO_DE_REFERENCIA, normalizarReferencia } from './entrega-de-prestamo';

/** Lo mínimo y lo máximo que se escribe como motivo de entregar en efectivo. */
export const LARGO_MINIMO_DEL_MOTIVO = 10;
export const LARGO_MAXIMO_DEL_MOTIVO = 300;

/** Una firma trazada en pantalla, como la guarda Caja General y la del aval. */
export function esFirma(x: unknown): x is string {
  return typeof x === 'string' && x.startsWith('data:image/png;base64,') && x.length > 100;
}

/** Piezas contadas por denominación (`'1000'`, `'20m'`, …). Sólo enteros no negativos. */
export type Piezas = Readonly<Record<string, number>>;

/** El valor de cada denominación, en centavos, como lo tiene el catálogo del libro. */
export type ValorDePieza = Readonly<Record<string, number>>;

export function piezasValidas(p: unknown, valores: ValorDePieza): p is Piezas {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
  return Object.entries(p as Record<string, unknown>).every(
    ([k, v]) => k in valores && typeof v === 'number' && Number.isInteger(v) && v >= 0);
}

/** Lo que suman unas piezas, en centavos. */
export function montoDePiezas(p: Piezas, valores: ValorDePieza): bigint {
  return Object.entries(p).reduce((a, [k, n]) => a + BigInt(n) * BigInt(valores[k] ?? 0), 0n);
}

/** Las piezas sin las que van en cero (lo que se manda al libro). */
export function sinCeros(p: Piezas): Record<string, number> {
  return Object.fromEntries(Object.entries(p).filter(([, n]) => n > 0));
}

const pesos = (c: bigint): string => {
  const n = Number(c) / 100;
  return '$' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/** El testigo, como lo resolvió el servidor contra la base: quién es y si tiene la llave. */
export interface Testigo { id: string; tieneLlave: boolean }

/** El préstamo como lo ve quien entrega. */
export interface PrestamoPorEntregar {
  folio: string; estado: string; pedidoPor: string; autorizadoPor: string | null;
  venceLaAutorizacion: Date | null; principalMinor: bigint;
}

type Fallo<M extends string> = { ok: false; motivo: M; razon: string };

type MotivoDeQuienYCuando = 'no_autorizado' | 'autorizacion_vencida' | 'entrega_quien_pidio' | 'entrega_quien_autorizo';

function revisarQuienYCuando(p: PrestamoPorEntregar, quien: string, ahora: Date): Fallo<MotivoDeQuienYCuando> | null {
  if (p.estado !== 'autorizado') {
    return { ok: false, motivo: 'no_autorizado', razon: `El préstamo ${p.folio} no está autorizado para entregarse.` };
  }
  if (!p.venceLaAutorizacion || ahora.getTime() > p.venceLaAutorizacion.getTime()) {
    return { ok: false, motivo: 'autorizacion_vencida', razon: `La autorización del préstamo ${p.folio} ya venció. Márcalo vencido y que se pida otra vez.` };
  }
  if (p.pedidoPor === quien) {
    return { ok: false, motivo: 'entrega_quien_pidio', razon: `Quien pidió el préstamo ${p.folio} no lo entrega: lo entrega otra persona.` };
  }
  if (p.autorizadoPor === quien) {
    return { ok: false, motivo: 'entrega_quien_autorizo', razon: `Quien autorizó el préstamo ${p.folio} no lo entrega: lo entrega otra persona.` };
  }
  return null;
}

type MotivoDelTestigo = 'sin_testigo' | 'testigo_es_quien_entrega' | 'testigo_sin_llave' | 'sin_firma_del_testigo';

function revisarTestigo(testigo: Testigo | null, firma: unknown, quien: string, conFirma: boolean): Fallo<MotivoDelTestigo> | null {
  if (!testigo) return { ok: false, motivo: 'sin_testigo', razon: 'Escoge al testigo de Servicios al Personal.' };
  if (testigo.id === quien) {
    return { ok: false, motivo: 'testigo_es_quien_entrega', razon: 'El testigo es otra persona: quien entrega el efectivo no se atestigua a sí mismo.' };
  }
  if (!testigo.tieneLlave) {
    return { ok: false, motivo: 'testigo_sin_llave', razon: 'Esa persona no tiene la llave de testigo de la caja de ahorro.' };
  }
  if (conFirma && !esFirma(firma)) return { ok: false, motivo: 'sin_firma_del_testigo', razon: 'Falta la firma del testigo.' };
  return null;
}

// ── Entregar en efectivo ─────────────────────────────────────────────────────────────────────

export type MotivoDeNoEntregarEnEfectivo =
  | MotivoDeQuienYCuando | MotivoDelTestigo
  | 'sin_motivo' | 'motivo_largo' | 'piezas_invalidas' | 'conteo_no_cuadra' | 'faltan_piezas_en_la_caja'
  | 'sin_firma_de_quien_recibe' | 'sin_cheque' | 'importe_cambio';

// ── `[CAH.1.7]` Lo que no es un préstamo: la baja y lo de un socio en el cierre ───────────────

/**
 * La clave con que la caja reconoce una baja o lo de un socio en un cierre: va en el cheque, en el
 * depósito y en lo que está en la caja. Un préstamo se reconoce por su folio, sin prefijo.
 */
export const claveDeBaja = (folio: string): string => `baja:${folio}`;
export const claveDeCierre = (folio: string, empleado: string): string => `cierre:${folio}|${empleado}`;
export function esClaveDeLiquidacion(x: string): boolean {
  return /^(baja:[^,=|]+|cierre:[^,=|]+\|[^,=|]+)$/.test(x);
}

/** Una baja o lo de un socio en el cierre, como lo ve quien cobra el cheque. */
export interface LiquidacionPorEntregar {
  clave: string;
  /** Lo que se le entrega hoy. */
  importeMinor: bigint;
  /** ¿Su efectivo ya está en la caja? */
  yaTieneEfectivo: boolean;
  /** Por qué no se puede entregar todavía (la frase de su acto), o `null`. */
  porQueNo: string | null;
}

export type ResultadoDeEntregaEnEfectivo =
  | { ok: true; motivo: string; piezas: Record<string, number> }
  | Fallo<MotivoDeNoEntregarEnEfectivo>;

/**
 * ¿Puede `quien` entregar ahora este préstamo en efectivo, desde la caja de la caja de ahorro? El
 * orden: estado y tiempo, quién, el motivo, lo contado, lo que hay en la caja, las firmas y el testigo.
 */
export function revisarEntregaEnEfectivo(
  p: PrestamoPorEntregar,
  ctx: {
    quien: string; ahora: Date; motivo: unknown; piezas: unknown; valores: ValorDePieza;
    /** ¿El efectivo de ESTE préstamo ya entró a la caja con un cheque (y no regresó)? */
    elChequeLoIncluye: boolean; piezasEnLaCaja: Piezas; firmaDeQuienRecibe: unknown; testigo: Testigo | null; firmaDelTestigo: unknown;
  },
): ResultadoDeEntregaEnEfectivo {
  const antes = revisarQuienYCuando(p, ctx.quien, ctx.ahora);
  if (antes) return antes;
  return revisarEfectivoQueSale({
    ...ctx, de: `del préstamo ${p.folio}`, es: 'el préstamo es de', importeMinor: p.principalMinor,
    importeDelCheque: ctx.elChequeLoIncluye ? p.principalMinor : null,
  });
}

/**
 * `[CAH.1.7]` **El tramo común de toda entrega en efectivo** desde la caja de la caja de ahorro —préstamo,
 * baja o cierre—, después de que cada acto revisó su estado y quién entrega: que su efectivo esté en la
 * caja y por el mismo importe que se entrega, el motivo, lo contado, lo que hay en la caja, las firmas y
 * el testigo. `de` y `es` nombran lo que se entrega en las frases («del préstamo X», «el préstamo es de»).
 */
export function revisarEfectivoQueSale(ctx: {
  quien: string; de: string; es: string; importeMinor: bigint;
  /** Lo que el cheque cubrió para esto y sigue en la caja; `null` = su efectivo no está en la caja. */
  importeDelCheque: bigint | null;
  motivo: unknown; piezas: unknown; valores: ValorDePieza; piezasEnLaCaja: Piezas;
  firmaDeQuienRecibe: unknown; testigo: Testigo | null; firmaDelTestigo: unknown;
}): ResultadoDeEntregaEnEfectivo {
  if (ctx.importeDelCheque === null) {
    return { ok: false, motivo: 'sin_cheque', razon: `El efectivo ${ctx.de} no ha entrado a la caja: cobra el cheque por él primero.` };
  }
  if (ctx.importeDelCheque !== ctx.importeMinor) {
    return {
      ok: false, motivo: 'importe_cambio',
      razon: `El cheque cubrió ${pesos(ctx.importeDelCheque)} ${ctx.de} y hoy se entregan ${pesos(ctx.importeMinor)}: regresa ese efectivo al banco y cobra otro cheque por lo que es.`,
    };
  }
  const motivo = String(ctx.motivo ?? '').trim().replace(/\s+/g, ' ');
  if (motivo.length < LARGO_MINIMO_DEL_MOTIVO) {
    return { ok: false, motivo: 'sin_motivo', razon: 'Escribe por qué se entrega en efectivo y no por transferencia a su cuenta de nómina.' };
  }
  if (motivo.length > LARGO_MAXIMO_DEL_MOTIVO) {
    return { ok: false, motivo: 'motivo_largo', razon: `El motivo tiene ${motivo.length} caracteres; caben ${LARGO_MAXIMO_DEL_MOTIVO}.` };
  }
  if (!piezasValidas(ctx.piezas, ctx.valores)) {
    return { ok: false, motivo: 'piezas_invalidas', razon: 'Cuenta los billetes y monedas que entregas, en piezas enteras.' };
  }
  const contado = montoDePiezas(ctx.piezas, ctx.valores);
  if (contado !== ctx.importeMinor) {
    const dif = contado - ctx.importeMinor;
    return {
      ok: false, motivo: 'conteo_no_cuadra',
      razon: `Contaste ${pesos(contado)} y ${ctx.es} ${pesos(ctx.importeMinor)}: ${dif > 0n ? 'sobran' : 'faltan'} ${pesos(dif > 0n ? dif : -dif)}.`,
    };
  }
  for (const [k, n] of Object.entries(ctx.piezas)) {
    const hay = ctx.piezasEnLaCaja[k] ?? 0;
    if (n > hay) {
      return {
        ok: false, motivo: 'faltan_piezas_en_la_caja',
        razon: `En la caja hay ${hay} ${hay === 1 ? 'pieza' : 'piezas'} de ${pesos(BigInt(ctx.valores[k] ?? 0))} y quieres entregar ${n}. Cobra el cheque primero o entrega con otras piezas.`,
      };
    }
  }
  if (!esFirma(ctx.firmaDeQuienRecibe)) {
    return { ok: false, motivo: 'sin_firma_de_quien_recibe', razon: 'Falta la firma de quien recibe el efectivo.' };
  }
  const t = revisarTestigo(ctx.testigo, ctx.firmaDelTestigo, ctx.quien, true);
  if (t) return t;
  return { ok: true, motivo, piezas: sinCeros(ctx.piezas) };
}

// ── Cobrar el cheque ─────────────────────────────────────────────────────────────────────────

/** La caja como la lee el servidor del libro: lo que tiene, desde cuándo y cuándo se arqueó. */
export interface EstadoDeLaCaja {
  saldoMinor: bigint;
  /** El último asiento que movió la caja. */
  ultimoMovimientoEl: Date | null;
  /** El último arqueo de la caja. */
  ultimoArqueoEl: Date | null;
}

/** ¿Qué le falta a la caja para que se pueda cobrar otro cheque? `null` = nada. */
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** `2026-12-26` → «sábado 26 de diciembre»: así se lee un día en pantalla. */
export function diaEnPalabras(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}

/**
 * Por qué no se puede cobrar otro cheque, o `null`. No dice el importe: quien la arquea la cuenta a
 * ciegas, y la frase se pinta junto al botón de arquear.
 */
export function loQueLeFaltaALaCaja(c: EstadoDeLaCaja, ahora: Date): Fallo<'caja_sin_cerrar' | 'caja_sin_arqueo'> | null {
  if (!c.ultimoMovimientoEl) return null;
  const hoy = hoyMxDe(ahora);
  const dia = hoyMxDe(c.ultimoMovimientoEl);
  if (dia >= hoy) return null;
  if (c.saldoMinor !== 0n) {
    return {
      ok: false, motivo: 'caja_sin_cerrar',
      razon: `La caja tiene efectivo desde el ${diaEnPalabras(dia)}: regrésalo al banco y arquéala antes de cobrar otro cheque.`,
    };
  }
  if (!c.ultimoArqueoEl || c.ultimoArqueoEl.getTime() < c.ultimoMovimientoEl.getTime()) {
    return {
      ok: false, motivo: 'caja_sin_arqueo',
      razon: `La caja no se arqueó después de su último movimiento, el ${diaEnPalabras(dia)}: arquéala con testigo antes de cobrar otro cheque.`,
    };
  }
  return null;
}

export type MotivoDeNoCobrarElCheque =
  | MotivoDeQuienYCuando | 'caja_sin_cerrar' | 'caja_sin_arqueo'
  | 'sin_prestamos' | 'prestamo_repetido' | 'prestamo_no_existe' | 'ya_tiene_efectivo' | 'liquidacion_no_lista' | 'sin_importe'
  | 'cuenta_no_es_de_la_empresa' | 'sin_numero_de_cheque' | 'referencia_larga'
  | 'piezas_invalidas' | 'conteo_no_cuadra';

export type ResultadoDelCheque =
  | {
    ok: true; referencia: string; piezas: Record<string, number>; folios: string[]; totalMinor: bigint;
    /** `[CAH.1.7]` Las bajas y cierres que cubre, con su importe; sólo si hay. */
    liquidaciones?: { clave: string; importeMinor: bigint }[];
  }
  | Fallo<MotivoDeNoCobrarElCheque>;

/**
 * ¿Puede `quien` cobrar ahora un cheque por estos préstamos? El cheque es por **exactamente** lo que
 * suman los préstamos escogidos: la caja no guarda un peso de más (sin fondo fijo).
 */
export function revisarCheque(x: {
  quien: string; ahora: Date; folios: readonly unknown[]; prestamos: readonly (PrestamoPorEntregar & { yaTieneEfectivo: boolean })[];
  /** `[CAH.1.7]` Las bajas y cierres que se pueden cubrir: los `folios` que son su clave se buscan aquí. */
  liquidaciones?: readonly LiquidacionPorEntregar[];
  cuentaId: string | null; cuentasDeLaEmpresa: readonly string[]; referencia: unknown;
  piezas: unknown; valores: ValorDePieza; caja: EstadoDeLaCaja;
}): ResultadoDelCheque {
  const falta = loQueLeFaltaALaCaja(x.caja, x.ahora);
  if (falta) return falta;
  const todos = x.folios.map((f) => String(f ?? '').trim()).filter(Boolean);
  if (!todos.length) return { ok: false, motivo: 'sin_prestamos', razon: 'Escoge lo que se va a entregar en efectivo: préstamos autorizados, bajas o cierres.' };
  if (new Set(todos).size !== todos.length) {
    return { ok: false, motivo: 'prestamo_repetido', razon: 'Cada entrega va una sola vez en el cheque.' };
  }
  const folios = todos.filter((f) => !esClaveDeLiquidacion(f));
  const liquidaciones: { clave: string; importeMinor: bigint }[] = [];
  let total = 0n;
  for (const clave of todos.filter(esClaveDeLiquidacion)) {
    const l = (x.liquidaciones ?? []).find((q) => q.clave === clave);
    const nombre = clave.startsWith('baja:') ? `La baja ${clave.slice(5)}` : `Lo del cierre ${clave.slice(7).replace('|', ' de ')}`;
    if (!l) return { ok: false, motivo: 'prestamo_no_existe', razon: `${nombre} no está por entregarse.` };
    if (l.porQueNo) return { ok: false, motivo: 'liquidacion_no_lista', razon: l.porQueNo };
    if (l.yaTieneEfectivo) {
      return { ok: false, motivo: 'ya_tiene_efectivo', razon: `${nombre} ya tiene su efectivo en la caja: ya se cobró un cheque por ella.` };
    }
    if (l.importeMinor <= 0n) return { ok: false, motivo: 'sin_importe', razon: `${nombre} no entrega dinero: no va en el cheque.` };
    liquidaciones.push({ clave, importeMinor: l.importeMinor });
    total += l.importeMinor;
  }
  for (const folio of folios) {
    const p = x.prestamos.find((q) => q.folio === folio);
    if (!p) return { ok: false, motivo: 'prestamo_no_existe', razon: `No hay un préstamo ${folio}.` };
    const antes = revisarQuienYCuando(p, x.quien, x.ahora);
    if (antes) return antes;
    if (p.yaTieneEfectivo) {
      return { ok: false, motivo: 'ya_tiene_efectivo', razon: `El efectivo del préstamo ${folio} ya está en la caja: ya se cobró un cheque por él.` };
    }
    total += p.principalMinor;
  }
  if (!x.cuentaId || !x.cuentasDeLaEmpresa.includes(x.cuentaId)) {
    return { ok: false, motivo: 'cuenta_no_es_de_la_empresa', razon: 'Escoge la cuenta de la empresa contra la que se cobró el cheque.' };
  }
  const referencia = normalizarReferencia(x.referencia);
  if (referencia.length < 3) return { ok: false, motivo: 'sin_numero_de_cheque', razon: 'Escribe el número del cheque.' };
  if (referencia.length > LARGO_MAXIMO_DE_REFERENCIA) {
    return { ok: false, motivo: 'referencia_larga', razon: `El número del cheque tiene ${referencia.length} caracteres; revisa que no se haya pegado otro texto.` };
  }
  if (!piezasValidas(x.piezas, x.valores)) {
    return { ok: false, motivo: 'piezas_invalidas', razon: 'Cuenta los billetes y monedas que te dio el banco, en piezas enteras.' };
  }
  const contado = montoDePiezas(x.piezas, x.valores);
  if (contado !== total) {
    const dif = contado - total;
    const que = liquidaciones.length ? 'las entregas' : 'los préstamos';
    return {
      ok: false, motivo: 'conteo_no_cuadra',
      razon: `Contaste ${pesos(contado)} y ${que} suman ${pesos(total)}: ${dif > 0n ? 'sobran' : 'faltan'} ${pesos(dif > 0n ? dif : -dif)}. El cheque es por lo que suman.`,
    };
  }
  return {
    ok: true, referencia, piezas: sinCeros(x.piezas), folios: [...folios], totalMinor: total,
    ...(liquidaciones.length ? { liquidaciones } : {}),
  };
}

// ── Devolver lo que sobró ────────────────────────────────────────────────────────────────────

export type MotivoDeNoDevolver =
  | 'piezas_invalidas' | 'nada_que_devolver' | 'faltan_piezas_en_la_caja'
  | 'cuenta_no_es_de_la_empresa' | 'sin_ficha' | 'referencia_larga'
  | 'sin_prestamos' | 'prestamo_repetido' | 'sin_efectivo_en_la_caja' | 'conteo_no_cuadra';

export type ResultadoDeDevolucion =
  | { ok: true; referencia: string; piezas: Record<string, number>; totalMinor: bigint; folios: string[] }
  | Fallo<MotivoDeNoDevolver>;

/**
 * ¿Se puede devolver al banco este efectivo? Sale de la caja, contado, con la ficha del depósito, y dice
 * de qué préstamos es: lo contado tiene que ser exactamente lo que suman.
 */
export function revisarDevolucion(x: {
  folios: readonly unknown[]; conEfectivo: readonly { folio: string; principalMinor: bigint }[];
  piezas: unknown; valores: ValorDePieza; piezasEnLaCaja: Piezas;
  cuentaId: string | null; cuentasDeLaEmpresa: readonly string[]; referencia: unknown;
}): ResultadoDeDevolucion {
  if (!piezasValidas(x.piezas, x.valores)) {
    return { ok: false, motivo: 'piezas_invalidas', razon: 'Cuenta los billetes y monedas que regresan al banco, en piezas enteras.' };
  }
  const total = montoDePiezas(x.piezas, x.valores);
  if (total <= 0n) return { ok: false, motivo: 'nada_que_devolver', razon: 'Cuenta lo que regresa al banco: suma cero.' };
  for (const [k, n] of Object.entries(x.piezas)) {
    const hay = x.piezasEnLaCaja[k] ?? 0;
    if (n > hay) {
      return {
        ok: false, motivo: 'faltan_piezas_en_la_caja',
        razon: `En la caja hay ${hay} ${hay === 1 ? 'pieza' : 'piezas'} de ${pesos(BigInt(x.valores[k] ?? 0))} y quieres devolver ${n}.`,
      };
    }
  }
  const folios = x.folios.map((f) => String(f ?? '').trim()).filter(Boolean);
  if (!folios.length) return { ok: false, motivo: 'sin_prestamos', razon: 'Escoge de qué entregas es el efectivo que regresa al banco.' };
  if (new Set(folios).size !== folios.length) return { ok: false, motivo: 'prestamo_repetido', razon: 'Cada entrega va una sola vez en la devolución.' };
  let suma = 0n;
  for (const folio of folios) {
    const p = x.conEfectivo.find((q) => q.folio === folio);
    if (!p) return { ok: false, motivo: 'sin_efectivo_en_la_caja', razon: `El efectivo de ${folio} no está en la caja.` };
    suma += p.principalMinor;
  }
  if (total !== suma) {
    const dif = total - suma;
    return {
      ok: false, motivo: 'conteo_no_cuadra',
      razon: `Contaste ${pesos(total)} y esas entregas suman ${pesos(suma)}: ${dif > 0n ? 'sobran' : 'faltan'} ${pesos(dif > 0n ? dif : -dif)}.`,
    };
  }
  if (!x.cuentaId || !x.cuentasDeLaEmpresa.includes(x.cuentaId)) {
    return { ok: false, motivo: 'cuenta_no_es_de_la_empresa', razon: 'Escoge la cuenta de la empresa donde se depositó.' };
  }
  const referencia = normalizarReferencia(x.referencia);
  if (referencia.length < 3) return { ok: false, motivo: 'sin_ficha', razon: 'Escribe el número de la ficha del depósito.' };
  if (referencia.length > LARGO_MAXIMO_DE_REFERENCIA) {
    return { ok: false, motivo: 'referencia_larga', razon: `La ficha tiene ${referencia.length} caracteres; revisa que no se haya pegado otro texto.` };
  }
  return { ok: true, referencia, piezas: sinCeros(x.piezas), totalMinor: total, folios };
}

// ── Arquear ──────────────────────────────────────────────────────────────────────────────────

export type MotivoDeNoArquear = MotivoDelTestigo | 'piezas_invalidas';

export type ResultadoDeArqueo = { ok: true; piezas: Record<string, number> } | Fallo<MotivoDeNoArquear>;

/**
 * ¿Procede el arqueo? Lo cuenta Tesorería a ciegas (sin ver lo que la caja debería tener) y lo
 * atestigua otra persona con la llave de testigo. Una caja vacía se arquea con todas las piezas en cero.
 */
export function revisarArqueo(x: { quien: string; piezas: unknown; valores: ValorDePieza; testigo: Testigo | null }): ResultadoDeArqueo {
  if (!piezasValidas(x.piezas, x.valores)) {
    return { ok: false, motivo: 'piezas_invalidas', razon: 'Cuenta lo que hay en la caja, en piezas enteras (cero si está vacía).' };
  }
  const t = revisarTestigo(x.testigo, null, x.quien, false);
  if (t) return t;
  return { ok: true, piezas: sinCeros(x.piezas) };
}
