/**
 * `[RE.35]` — **El expediente de la factura: lo que cuadra pasa solo.** (ADR-085)
 *
 * Módulo PURO, sin base de datos (mismo patrón que `receipt-match.ts`): cada veredicto tiene que
 * poder explicarse con una regla y reproducirse en un test, porque decide sobre dinero.
 *
 * Dos piezas:
 *   1. `ligarCfdi` — encuentra el CFDI de la entrada en `fiscal.cfdis` usando las LLAVES que se leen
 *      del documento subido. Regla de fuentes: **el papel identifica, el CFDI informa.**
 *   2. `veredictoExpediente` — corre los checks y pone la entrada en EXACTAMENTE un cubo.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────
 * Las reglas y los esperados están MEDIDOS en prod (sólo lectura, 2026-10-06), no supuestos.
 * Detalle en `FASE_RE` §RE.35–RE.41:
 *   · F1 receptor y F2 su régimen: 11,227 de 11,227 facturas recibidas de 2026 → el de
 *     `fiscal.issuer_config`.
 *   · F3 uso `G01`: 100% de las facturas ligadas a una entrada.
 *   · F4 régimen del emisor: 206 de 209 emisores usan uno solo; el que alterna (612/621) es
 *     legítimo → se acepta un régimen que ya usó (≥10% de su historia).
 *   · F5 método↔forma: PPD sin `99` = 0 casos; PUE con `99` = 9 facturas ($1.9M).
 *   · F6 método: 95% PPD; se exige el habitual del emisor si lo usa en ≥90%.
 *   · F7 nombre: las fallas eran tecleo en Kepler (LUCHETTI/LUCCHETTI) → vale el de Kepler O el
 *     que ese RFC usa siempre.
 *   · Con todo eso, 99.3% de las facturas ligadas pasan los checks fiscales.
 *   · Tolerancia del cuadre (decisión de Francisco): < 0.25% Y < $200.
 *   · OC obligatoria SIN excepción (decisión de Francisco): no es omisión tolerable.
 *   · `[RE.62]` La nota de crédito se liga por `CfdiRelacionados` (la llave del SAT), no por importe:
 *     el 98% de las notas de 2026 la traen. Medido 2026-11-10 en la bandeja: de 42 «nota ya
 *     aplicada» por importe, 36 usaban la nota de OTRA factura y 23 de 25 «pasa sola» pasaban así.
 * ─────────────────────────────────────────────────────────────────────────────────────────
 */
import type {
  ExpedienteCfdi, ExpedienteCheck, ExpedienteCubo, ExpedienteDocTipo, ExpedienteLiga, ExpedienteLigaMetodo,
} from '@megadulces/contracts';
import { cuadraDentroDeTolerancia, TOLERANCIA_ABS, TOLERANCIA_PCT } from '@megadulces/contracts';
// `[RE.93]` La regla del descuento al pago es UNA, la de «Costo contra la OC» (contrato compartido con la API y la pantalla).
import { descuentoQueExplicaTotal, redondear2, type DescuentoAlPago } from '@megadulces/contracts/http/application-cost';
import { folioNumero, parecidoNombre, rfcBienFormado, rfcComparable, UMBRAL_NOMBRE } from './receipt-match';

/** La regla y su versión: sello de cada veredicto (ADR-085). Cambiar un umbral = subir la versión. */
export const REGLA_EXPEDIENTE = 'R-v4';
/**
 * Cuadre: la diferencia tiene que ser MENOR a las dos (decisión de Francisco, 2026-10-06). `[RE.73]` La
 * regla vive en `@megadulces/contracts` (`tolerancia-cuadre`) para que el panel diga lo mismo.
 */
export { TOLERANCIA_ABS, TOLERANCIA_PCT };
/** Un UUID leído con hasta 3 caracteres distintos se corrige si hay UN solo candidato (medido: 22 de 22 sin ambigüedad). */
export const UUID_MAX_DIFERENCIAS = 3;
/** Ventana para buscar candidatos por llave débil (importe), en días. */
export const VENTANA_DIAS = 60;
/** Antes de esto, una factura sin CFDI se espera (ContPAQi sincroniza una vez al día); después, se revisa. */
export const DIAS_ESPERA_CFDI = 3;
/** Un régimen del emisor se acepta si ya lo usó en al menos esta fracción de su historia. */
export const MIN_REGIMEN_HISTORIA = 0.1;
/** El método habitual se exige si el emisor lo usa en al menos esta fracción (y con ≥3 facturas). */
export const MIN_METODO_HABITUAL = 0.9;
/** Parecido de nombre para decir "este proveedor sí factura en ContPAQi" (más estricto que el del cuadre). */
export const UMBRAL_NOMBRE_CONTPAQI = 0.6;
/**
 * Ventana de la nota SUGERIDA por importe alrededor de la factura (días). `[RE.62]` Sólo para notas cuyo
 * CFDI no relaciona ninguna factura; las relacionadas no necesitan ventana: la llave las liga.
 */
export const NC_DIAS_ANTES = 5;
export const NC_DIAS_DESPUES = 90;

/** Regímenes válidos por tipo de persona (RFC de 12 = moral, de 13 = física). Catálogo SAT c_RegimenFiscal. */
const REGIMEN_MORAL = new Set(['601', '603', '609', '610', '620', '622', '623', '624', '626']);
const REGIMEN_FISICA = new Set(['605', '606', '607', '608', '611', '612', '614', '615', '616', '621', '625', '626']);

const UUID_RE = /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i;

/**
 * El primer UUID con forma de UUID dentro de un texto (la lectura cruda del OCR). `[RE.95]` Uno de relleno
 * (`uuidDeRelleno`) no cuenta: es lo que el modelo escribe cuando no lee el del papel.
 */
export function extraerUuid(texto?: string | null): string | null {
  const m = (texto || '').match(UUID_RE);
  const u = m ? m[0].toUpperCase() : null;
  return u && !uuidDeRelleno(u) ? u : null;
}

/** `[RE.95]` Cuántos caracteres seguidos en escalera (`0123…9ABC…F`, con el 9→0 de vuelta) delatan un UUID inventado. */
export const RELLENO_ESCALERA = 6;
const ESCALERA = '0123456789ABCDEF';

/**
 * `[RE.95]` ¿Es un UUID de RELLENO? El modelo de la primera lectura, cuando no lee el folio fiscal de una hoja girada,
 * escribe uno «con forma» que es una escalera: medido en prod el 2026-12-02, `3C123456-7890-ABCD-EF01-234567890ABC`
 * (la entrada 00/0010370, una factura de Mondelez escaneada de lado) y `45678901-2345-6789-0123-456789012345`
 * (00/0010266); ninguno existe en `fiscal.cfdis`. Se reconoce por una racha de `RELLENO_ESCALERA` caracteres
 * consecutivos en escalera (sin guiones). En un UUID real (32 hexadecimales al azar) eso pasa con probabilidad
 * ≈ 27 × (1/16)^5 ≈ 3 en 100,000. Medido el 2026-12-02 sobre los 673 UUID leídos en 60 días: la racha más larga es
 * de 4 o menos en 671, y sólo esos dos llegan a 6 (11 y 32 caracteres).
 */
export function uuidDeRelleno(uuid: string): boolean {
  const s = uuid.toUpperCase().replace(/-/g, '');
  let racha = 1;
  for (let i = 1; i < s.length; i++) {
    const a = ESCALERA.indexOf(s[i - 1]);
    const b = ESCALERA.indexOf(s[i]);
    const sigue = a >= 0 && b >= 0 && (b === a + 1 || (a === 9 && b === 0));
    racha = sigue ? racha + 1 : 1;
    if (racha >= RELLENO_ESCALERA) return true;
  }
  return false;
}

/** Caracteres distintos entre dos UUID de 36. Mayor a 36 si no son comparables. */
export function diferenciasUuid(a: string, b: string): number {
  const A = a.toUpperCase();
  const B = b.toUpperCase();
  if (A.length !== 36 || B.length !== 36) return 99;
  let d = 0;
  for (let i = 0; i < 36; i++) if (A[i] !== B[i]) d++;
  return d;
}

const dias = (a?: string | null, b?: string | null): number | null => {
  if (!a || !b) return null;
  const x = Date.parse(a.slice(0, 10));
  const y = Date.parse(b.slice(0, 10));
  return Number.isNaN(x) || Number.isNaN(y) ? null : Math.round((x - y) / 864e5);
};
const igual = (a: number | null | undefined, b: number | null | undefined, tol = 1): boolean =>
  a != null && b != null && Math.abs(a - b) <= tol;

// ═══════════════════════════════════════ 1. La liga ═══════════════════════════════════════

/** Un CFDI candidato: lo de la tabla + su id interno. */
export interface CfdiCandidato extends ExpedienteCfdi { id: string }

/** Las llaves con que se busca. Del papel (lo leído) y de Kepler (la entrada). */
export interface LlavesLiga {
  uuidLeido: string | null;
  folioLeido: string | null;
  rfcLeido: string | null;
  totalLeido: number | null;
  fechaLeida: string | null;
  rfcKepler: string | null;
  montoEntrada: number;
  fechaEntrada: string | null;
  /** CFDI ya confirmado para esta entrada en `fiscal.cfdi_assignments`. Gana sobre todo. */
  asignadoId: string | null;
  /**
   * `[RE.58]` Nombre del proveedor en Kepler. Si se pasa, un UUID leído sólo liga cuando el emisor
   * de ese CFDI es coherente con la entrada (ver `emisorCoherente`). Sin entrada (identificar un
   * papel suelto) no se pasa y el UUID liga como antes.
   */
  nombreKepler?: string | null;
  /**
   * `[RE.101.2]` RFC del proveedor según ContPAQi (`analytics.v_supplier_rfc`, sólo cuando lo resolvió
   * por nombre). Se SUMA al de Kepler, no lo reemplaza: medido en prod el 2026-12-13, en 124 facturas
   * Kepler y ContPAQi traen RFC distintos y en algunas el bueno es el de Kepler (ContPAQi da de alta
   * con el RFC viejo). Sumar no cambió ni perdió el CFDI de ninguna entrada.
   */
  rfcContpaqi?: string | null;
}

/** Los RFC con que el proveedor de la entrada puede firmar su CFDI: el leído, el de Kepler y el de ContPAQi. */
export function rfcsDeLaEntrada(k: Pick<LlavesLiga, 'rfcLeido' | 'rfcKepler' | 'rfcContpaqi'>): string[] {
  const out: string[] = [];
  for (const r of [k.rfcLeido, k.rfcKepler, k.rfcContpaqi]) {
    if (!rfcBienFormado(r)) continue;
    const c = rfcComparable(r)!;
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

export interface ResultadoLiga {
  cfdi: CfdiCandidato | null;
  liga: ExpedienteLiga | null;
  /** Si ninguna llave dio un candidato ÚNICO, cuántos empataron en la más fuerte que pegó. */
  ambiguos: number;
}

/**
 * Busca el CFDI de la entrada, de la llave más fuerte a la más débil. Se queda con la primera que
 * da **un solo** candidato; con más de uno NO elige (elegir el primero pegaría la factura
 * equivocada del proveedor correcto: un error que se ve bien y nadie audita).
 */
export function ligarCfdi(k: LlavesLiga, candidatos: CfdiCandidato[]): ResultadoLiga {
  const sinLiga: ResultadoLiga = { cfdi: null, liga: null, ambiguos: 0 };
  let ambiguos = 0;
  const unico = (lista: CfdiCandidato[], metodo: ExpedienteLigaMetodo, exacta: boolean): ResultadoLiga | null => {
    if (lista.length === 1) return { cfdi: lista[0], liga: { metodo, exacta, candidatos: 1 }, ambiguos: 0 };
    if (lista.length > 1 && !ambiguos) ambiguos = lista.length;
    return null;
  };

  if (k.asignadoId) {
    const a = candidatos.find((c) => c.id === k.asignadoId);
    if (a) return { cfdi: a, liga: { metodo: 'asignado', exacta: true, candidatos: 1 }, ambiguos: 0 };
  }

  const rfcs = rfcsDeLaEntrada(k);
  const deRfc = (c: CfdiCandidato) => { const r = rfcComparable(c.emisor_rfc); return !!r && rfcs.includes(r); };

  if (k.uuidLeido) {
    const u = k.uuidLeido.toUpperCase();
    const suyo = (c: CfdiCandidato) => k.nombreKepler === undefined || emisorCoherente(k, c, deRfc);
    const r = unico(candidatos.filter((c) => c.uuid.toUpperCase() === u && suyo(c)), 'uuid', true);
    if (r) return r;
    const cerca = candidatos.filter((c) => diferenciasUuid(u, c.uuid) <= UUID_MAX_DIFERENCIAS && suyo(c));
    const r2 = unico(cerca, 'uuid_corregido', true);
    if (r2) return r2;
  }
  const folio = folioNumero(k.folioLeido);
  const deFolio = (c: CfdiCandidato) => !!folio && folioNumero(c.folio) === folio;
  const cercaDeEntrada = (c: CfdiCandidato) => {
    const d = dias(c.fecha, k.fechaEntrada);
    return d == null || Math.abs(d) <= VENTANA_DIAS;
  };

  if (rfcs.length && folio) {
    // Dos llaves impresas en la factura, independientes entre sí (medido: RFC+serie+folio da 25,383
    // combinaciones distintas en 26,490 facturas). Con candidato único cuentan como EXACTA.
    const r = unico(candidatos.filter((c) => deRfc(c) && deFolio(c)), 'rfc_folio', true);
    if (r) return r;
  }
  if (folio && k.totalLeido != null) {
    const r = unico(candidatos.filter((c) => deFolio(c) && igual(c.total, k.totalLeido)), 'folio_total', true);
    if (r) return r;
  }
  // Débiles: RFC + importe compara contra el monto de la MISMA entrada (casi circular) y total + fecha
  // no identifica al emisor. Las dos son SUGERENCIA: las confirma una persona.
  if (rfcs.length) {
    const r = unico(
      candidatos.filter((c) => deRfc(c) && cercaDeEntrada(c) && (igual(c.total, k.totalLeido) || igual(c.total, k.montoEntrada))),
      'rfc_importe', false);
    if (r) return r;
  }
  // `[RE.59]` Nombre + importe: para cuando el RFC no sirve en ningún lado (Kepler lo tiene mal y el
  // OCR no lo leyó). Caso: la entrada 0010028 de CEDIS, cuyo CFDI tenía su XML en ContPAQi con el total
  // de la entrada a 2 centavos y no se ligaba por ninguna llave. SUGERENCIA, igual que RFC + importe.
  if (k.nombreKepler) {
    const r = unico(
      candidatos.filter((c) => (parecidoNombre(k.nombreKepler, c.emisor_nombre) ?? 0) >= UMBRAL_NOMBRE
        && cercaDeEntrada(c) && igual(c.total, k.montoEntrada)),
      'nombre_importe', false);
    if (r) return r;
  }
  if (k.totalLeido != null && k.fechaLeida) {
    const r = unico(
      candidatos.filter((c) => igual(c.total, k.totalLeido) && (dias(c.fecha, k.fechaLeida) ?? 99) <= 3 && (dias(c.fecha, k.fechaLeida) ?? -99) >= -3),
      'total_fecha', false);
    if (r) return r;
  }
  return { ...sinLiga, ambiguos };
}

/**
 * `[RE.58]` ¿El emisor de un CFDI encontrado por UUID puede ser el proveedor de la entrada? Basta UNA:
 * RFC (del papel o de Kepler), nombre parecido, o el total igual al monto de la entrada.
 *
 * Medido en prod el 2026-11-06 (sólo lectura): el OCR devolvió en 22 entradas, de 15 proveedores,
 * el UUID que el prompt del extractor ponía de EJEMPLO, y las 22 quedaron ligadas «exactas» a la
 * factura de otro emisor. De 240 ligas por UUID, 23 legítimas tienen el RFC mal
 * leído o mal capturado en Kepler pero mismo nombre y mismo total: exigir el RFC solo las rompería.
 */
export function emisorCoherente(k: LlavesLiga, c: CfdiCandidato, deRfc: (c: CfdiCandidato) => boolean): boolean {
  return deRfc(c)
    || (parecidoNombre(k.nombreKepler, c.emisor_nombre) ?? 0) >= UMBRAL_NOMBRE
    || igual(c.total, k.montoEntrada);
}

/**
 * ⭐ `[RE.50]` Índice de candidatos para `ligarCfdi`, armado UNA vez por lote.
 *
 * `ligarCfdi` sólo puede elegir un candidato que coincida con la entrada por id asignado, por UUID
 * (exacto o casi), por RFC, por folio o por importe (±$1 contra lo leído o contra la entrada), y su
 * resultado depende de CUÁNTOS pasan cada filtro, no del orden. Darle sólo esos candidatos da lo
 * mismo que darle toda la ventana. Medido en frío contra prod el 2026-10-27: el lote del listado
 * (1,305 facturas × ~3,400 CFDI por ventana) gastaba 1.1–2.6 s de CPU recorriendo ventanas enteras.
 */
export interface IndiceCandidatos {
  porRfc: Map<string, CfdiCandidato[]>;
  porFolio: Map<string, CfdiCandidato[]>;
  /** Por importe redondeado: con ±$1 de tolerancia, la pareja cae en la cubeta de al lado a lo más. */
  porImporte: Map<number, CfdiCandidato[]>;
}

export function indexarCandidatos(cs: readonly CfdiCandidato[]): IndiceCandidatos {
  const porRfc = new Map<string, CfdiCandidato[]>();
  const porFolio = new Map<string, CfdiCandidato[]>();
  const porImporte = new Map<number, CfdiCandidato[]>();
  const poner = <K>(m: Map<K, CfdiCandidato[]>, k: K, c: CfdiCandidato) => { const l = m.get(k); if (l) l.push(c); else m.set(k, [c]); };
  for (const c of cs) {
    const r = rfcComparable(c.emisor_rfc);
    if (r) poner(porRfc, r, c);
    const f = folioNumero(c.folio);
    if (f) poner(porFolio, f, c);
    if (c.total != null && Number.isFinite(c.total)) poner(porImporte, Math.round(c.total), c);
  }
  return { porRfc, porFolio, porImporte };
}

/**
 * Los candidatos de `suyos` que alguna llave de `k` puede elegir. `ligarCfdi(k, esto)` da lo mismo
 * que `ligarCfdi(k, suyos)` (lo prueba `expediente-verdict.spec.ts` contra la lista completa).
 * `esSuyo` dice si un candidato del índice está en `suyos` (su ventana o lo que trae de fuera), y
 * `cerca` son los que ya coinciden por id asignado o UUID exacto (todos están en `suyos`).
 */
export function candidatosPosibles(
  k: LlavesLiga, suyos: readonly CfdiCandidato[], indice: IndiceCandidatos,
  esSuyo: (c: CfdiCandidato) => boolean, cerca: readonly CfdiCandidato[] = [],
): CfdiCandidato[] {
  const out = new Set<CfdiCandidato>(cerca);
  if (k.asignadoId) for (const c of suyos) if (c.id === k.asignadoId) out.add(c);
  if (k.uuidLeido) {
    // El UUID «casi igual» no se indexa: se recorre la ventana, pero sólo para quien trae UUID leído.
    const u = k.uuidLeido.toUpperCase();
    for (const c of suyos) if (c.uuid.toUpperCase() === u || diferenciasUuid(u, c.uuid) <= UUID_MAX_DIFERENCIAS) out.add(c);
  }
  const agregar = (lista: CfdiCandidato[] | undefined, pasa: (c: CfdiCandidato) => boolean = () => true) => {
    if (lista) for (const c of lista) if (esSuyo(c) && pasa(c)) out.add(c);
  };
  for (const r of rfcsDeLaEntrada(k)) agregar(indice.porRfc.get(r));
  const folio = folioNumero(k.folioLeido);
  if (folio) agregar(indice.porFolio.get(folio));
  for (const t of [k.totalLeido, k.montoEntrada]) {
    if (t == null || !Number.isFinite(t)) continue;
    const b = Math.round(t);
    for (const cub of [b - 1, b, b + 1]) agregar(indice.porImporte.get(cub), (c) => igual(c.total, t));
  }
  return [...out];
}

/**
 * `[RE.35.2]` RFC + importe pasa de sugerencia a EXACTA cuando la llave no tiene gemelos de ningún lado:
 * un solo CFDI del emisor con ese importe en la ventana, y una sola entrada del mismo proveedor con ese
 * importe. Medido sobre las 643 entradas con documento: 68 de 69 ligas por RFC + importe cumplen, y en
 * 58 la diferencia es $0. Si el proveedor entregó dos veces lo mismo, hay dos entradas y sigue sugerida.
 */
export function promoverRfcImporte(liga: ExpedienteLiga | null, entradasMismoImporte: number): ExpedienteLiga | null {
  if (!liga || liga.metodo !== 'rfc_importe' || liga.candidatos !== 1 || entradasMismoImporte !== 1) return liga;
  return { ...liga, exacta: true };
}

/**
 * `[RE.35.2]` ¿El proveedor factura en ContPAQi? Si en la ventana no hay NINGÚN CFDI suyo (por RFC de
 * Kepler o por nombre), su papel no tiene CFDI con qué compararse: se revisa como remisión (decisión de
 * Francisco, 2026-10-06). Medido: 178 de 643 entradas con documento son de proveedores así (chicos y
 * personas físicas). ⚠️ El nombre comercial puede no parecerse al fiscal (Cueritos Premium Zacapu factura
 * como su dueño): por eso, si el CFDI aparece después, la entrada vuelve sola a la vía de factura.
 */
export function proveedorEnContpaqi(
  nombre: string | null, rfcKepler: string | null, candidatos: Pick<CfdiCandidato, 'emisor_rfc' | 'emisor_nombre'>[],
  rfcContpaqi: string | null = null,
): boolean {
  // `[RE.101.2]` Por el RFC de Kepler o por el de ContPAQi: cualquiera de los dos prueba que factura.
  const rfcs = rfcsDeLaEntrada({ rfcLeido: null, rfcKepler, rfcContpaqi });
  if (rfcs.length && candidatos.some((c) => { const r = rfcComparable(c.emisor_rfc); return !!r && rfcs.includes(r); })) return true;
  // `[RE.35.5]` Se compara contra los NOMBRES DISTINTOS, no contra cada CFDI: en la ventana hay ~4 mil
  // CFDI pero unos cientos de emisores (medido: 1.1 s → la décima parte en 447 entradas).
  const nombres = new Set<string>();
  for (const c of candidatos) if (c.emisor_nombre) nombres.add(c.emisor_nombre);
  for (const n of nombres) if ((parecidoNombre(nombre, n) ?? 0) >= UMBRAL_NOMBRE_CONTPAQI) return true;
  return false;
}

/** Una nota de crédito (CFDI tipo E) del mismo emisor. */
export interface NotaCredito { uuid: string; total: number; fecha: string | null }

/**
 * `[RE.62]` Una nota de crédito vigente cuyo CFDI relaciona ESTA factura en `CfdiRelacionados`
 * (TipoRelacion 01 nota de crédito, 03 devolución). `facturas` = cuántas facturas relaciona: con más de
 * una, el CFDI no reparte el monto y la nota no se puede atribuir a una sola.
 */
export interface NotaRelacionada extends NotaCredito { facturas: number }

/** `[RE.62]` Las notas que tocaron el cuadre de la entrada. */
export interface NotasDelCuadre {
  /** Relacionan sólo esta factura: se descuentan. */
  exclusivas: NotaRelacionada[];
  /** Relacionan esta y otras facturas: se dicen, no se descuentan. */
  compartidas: NotaRelacionada[];
  /** Sin relación en su CFDI, casa por importe: se sugiere, NUNCA hace pasar. */
  sugerida: NotaCredito | null;
  /** Lo que queda por cobrarle al proveedor tras las exclusivas; null si no se puede afirmar. */
  porCobrar: number | null;
}

export const SIN_NOTAS: NotasDelCuadre = { exclusivas: [], compartidas: [], sugerida: null, porCobrar: null };

/**
 * `[RE.35.2]` Si la factura vino MAYOR que la entrada, ¿una nota de crédito del mismo emisor explica la
 * diferencia? Se queda sólo con la que hace cuadrar (factura − nota contra la entrada) y sólo si es UNA.
 *
 * ⛔ `[RE.62]` Es una coincidencia de IMPORTE: sólo SUGIERE. Se le pasan únicamente las notas cuyo CFDI no
 * relaciona ninguna factura (las demás ya dicen de quién son), y su resultado nunca hace pasar el cuadre.
 * Con proveedores que emiten una nota por factura de tamaño parecido, $200 de tolerancia casaban la nota
 * de otra factura en 36 de 42 casos (2026-11-10).
 */
export function notaQueExplica(diferencia: number | null, monto: number, fechaFactura: string | null, notas: NotaCredito[]): NotaCredito | null {
  if (diferencia == null || diferencia <= 0 || cuadra(diferencia, monto)) return null;
  const sirven = notas.filter((n) => {
    const d = dias(n.fecha, fechaFactura);
    return (d == null || (d >= -NC_DIAS_ANTES && d <= NC_DIAS_DESPUES)) && cuadra(diferencia - n.total, monto);
  });
  return sirven.length === 1 ? sirven[0] : null;
}

/** `[RE.62]` Tipos de relación que explican una diferencia contra lo recibido: 01 nota de crédito, 03 devolución. */
const TIPOS_RELACION_NOTA = new Set(['01', '03']);

/**
 * `[RE.62]` Las facturas (UUID en mayúsculas) que relaciona el trozo `CfdiRelacionados` del XML de una nota,
 * sólo en bloques TipoRelacion 01 o 03: el 04 relaciona la nota que sustituye y el 07 aplica un anticipo,
 * ninguno es una factura que la nota rebaje. Se parte por `CfdiRelacionados`: cada trozo que empieza con su
 * `TipoRelacion` lleva adentro los `CfdiRelacionado UUID` de ese bloque.
 *
 * Se parsea aquí y no en SQL por costo (medido 2026-11-10, 705 notas): el regex por fila en la base subía
 * la consulta de ~260 a ~450 ms; trayendo sólo el trozo, ~320 ms, con resultado idéntico en 26,806 notas.
 */
export function relacionadosDeXml(trozo: string | null | undefined): string[] {
  if (!trozo) return [];
  const out = new Set<string>();
  for (const seg of trozo.split('CfdiRelacionados')) {
    const tipo = /^[^>]*TipoRelacion="([0-9]{2})"/.exec(seg)?.[1];
    if (!tipo || !TIPOS_RELACION_NOTA.has(tipo)) continue;
    for (const m of seg.matchAll(/CfdiRelacionado\s[^>]*UUID="([0-9A-Fa-f-]{36})"/g)) out.add(m[1].toUpperCase());
  }
  return [...out];
}

/** `[RE.62]` El trozo relaciona algo, de cualquier tipo: si sí, la nota no puede ser la «sugerida» por importe. */
export function traeRelacion(trozo: string | null | undefined): boolean {
  return !!trozo && /CfdiRelacionado\s/.test(trozo);
}

/** `[RE.62]` Una nota de crédito como sale de `fiscal.cfdis`, con lo que relaciona su XML. */
export interface NotaConRelacion extends NotaCredito {
  emisor_rfc: string;
  /** Facturas que relaciona como TipoRelacion 01/03 (UUID). */
  relacionados: string[];
  /** Relaciona algo, de cualquier tipo. */
  trae_relacion: boolean;
}

/**
 * `[RE.62]` Qué notas tocan el cuadre de UNA factura mayor que su entrada: las que su CFDI relaciona con
 * esta factura (la llave) y, sólo si no hay ninguna, la sugerida por importe entre las del mismo emisor
 * que no relacionan nada. Una nota que relaciona OTRA factura no entra nunca, por más que su importe case:
 * así, que llegue una nota nueva de tamaño parecido no voltea el veredicto de esta.
 */
export function notasParaFactura(
  factura: { uuid: string; emisor_rfc: string; fecha: string | null }, diferencia: number, monto: number, notas: NotaConRelacion[],
): { relacionadas: NotaRelacionada[]; sugerida: NotaCredito | null } {
  const u = factura.uuid.toUpperCase();
  const relacionadas = notas.filter((n) => n.relacionados.some((r) => r.toUpperCase() === u))
    .map((n) => ({ uuid: n.uuid, total: n.total, fecha: n.fecha, facturas: n.relacionados.length }));
  if (relacionadas.length) return { relacionadas, sugerida: null };
  const rfc = factura.emisor_rfc.toUpperCase();
  const sueltas = notas.filter((n) => !n.trae_relacion && n.emisor_rfc.toUpperCase() === rfc);
  return { relacionadas, sugerida: notaQueExplica(diferencia, monto, factura.fecha, sueltas) };
}

/**
 * `[RE.63]` Una nota de Kepler aplicada a la orden de entrada: `kdxf` con cargo `55` (nota de crédito) o
 * `40` (devolución de compra) sobre el abono A·20 de la entrada, sin las canceladas (`kdm1.c43 = 'C'`).
 */
export interface NotaKepler { tipo: '55' | '40'; folio: string; aplicado: number; fecha: string | null; motivo: string | null }

/**
 * `[RE.63]` Dónde está la rebaja de la entrada. Kepler y el SAT NO registran la misma nota (Kepler captura su
 * descuento pactado, el proveedor timbra otro monto), así que se compara POR ENTRADA, no nota por nota:
 *   · `ambas`          — Kepler aplicó notas y el CFDI de la factura tiene notas que la relacionan.
 *   · `solo_cfdi`      — el proveedor timbró la nota y Kepler no la aplicó: Kepler sigue debiendo de más.
 *   · `solo_kepler`    — Kepler ya descontó y el proveedor no ha timbrado la nota: la factura sigue completa.
 *   · `ninguna`        — ni una ni otra.
 *   · `cfdi_no_medido` — Kepler aplicó notas, pero la entrada no tiene factura CFDI ligada: el lado del SAT
 *                        no se puede saber (no es «sólo Kepler»).
 * Medido 2026-11-10 (980 entradas con factura ligada desde agosto): ambas 193, sólo Kepler 147 (en 141 la
 * factura viene completa), sólo CFDI 50; con notas en los dos lados el monto coincide en 66 de 193 (placebo 0).
 */
export type LadoNotas = 'ambas' | 'solo_cfdi' | 'solo_kepler' | 'ninguna' | 'cfdi_no_medido';

export interface NotasLados {
  estado: LadoNotas;
  kepler: NotaKepler[];
  /** Notas cuyo CFDI relaciona la factura de la entrada; `null` si no hay factura ligada. */
  cfdi: NotaRelacionada[] | null;
  keplerTotal: number;
  /** Suma de las notas CFDI; las compartidas entran completas (el CFDI no reparte su monto): ver `compartida`. */
  cfdiTotal: number | null;
  /** CFDI − Kepler, sólo con notas en los dos lados. */
  diferencia: number | null;
  /** Alguna nota CFDI relaciona también otras facturas: la diferencia no es atribuible al peso. */
  compartida: boolean;
  /**
   * La consecuencia, en netos: lo que Kepler pagará (entrada − sus notas) contra lo que el proveedor factura
   * neto (factura − sus notas). Que la nota esté de un solo lado no siempre cambia lo que se paga: si Kepler
   * capturó la entrada ya con el descuento, aplicar la nota del CFDI la descontaría dos veces.
   * `null` sin factura ligada o con una nota compartida (su monto no es atribuible a esta factura).
   */
  netoKepler: number;
  netoCfdi: number | null;
  /** netoCfdi − netoKepler: > 0, el proveedor factura neto más de lo que Kepler pagará; < 0, al revés. */
  difNeta: number | null;
  netosCuadran: boolean | null;
}

const centavos = (n: number) => Math.round(n * 100) / 100;

/**
 * `[RE.63]` Clasifica dónde está la rebaja de una entrada. `cfdi = null` = sin factura ligada.
 * `montos` = total de la factura CFDI y de la entrada de Kepler, para los netos.
 */
export function notasLados(kepler: NotaKepler[], cfdi: NotaRelacionada[] | null, montos?: { factura: number | null; entrada: number }): NotasLados {
  const keplerTotal = centavos(kepler.reduce((s, n) => s + n.aplicado, 0));
  const cfdiTotal = cfdi ? centavos(cfdi.reduce((s, n) => s + n.total, 0)) : null;
  const hayK = kepler.length > 0;
  const hayC = !!cfdi && cfdi.length > 0;
  const estado: LadoNotas = cfdi === null ? (hayK ? 'cfdi_no_medido' : 'ninguna')
    : hayK && hayC ? 'ambas' : hayC ? 'solo_cfdi' : hayK ? 'solo_kepler' : 'ninguna';
  const compartida = !!cfdi && cfdi.some((n) => n.facturas > 1);
  const netoKepler = centavos((montos?.entrada ?? 0) - keplerTotal);
  const netoCfdi = cfdi && !compartida && montos?.factura != null ? centavos(montos.factura - (cfdiTotal as number)) : null;
  const difNeta = netoCfdi == null ? null : centavos(netoCfdi - netoKepler);
  return {
    estado, kepler, cfdi, keplerTotal, cfdiTotal,
    diferencia: estado === 'ambas' ? centavos((cfdiTotal as number) - keplerTotal) : null,
    compartida, netoKepler, netoCfdi, difNeta,
    netosCuadran: difNeta == null ? null : cuadra(difNeta, netoKepler),
  };
}

// ═══════════════════════════════════════ 2. El veredicto ═══════════════════════════════════════

export interface EntradaExpediente {
  monto: number;
  oc_folio: string | null;
  fecha_recepcion: string | null;
  fecha_recepcion_usuario: string | null;
  receipt_date: string | null;
  proveedor_nombre: string | null;
  /** El proveedor es la propia empresa (traspaso, o `catalog.suppliers.is_internal`). */
  interno: boolean;
}

/** Cuántas facturas anteriores (uso G01) del mismo emisor usaron cada valor. */
export interface HistorialEmisor {
  regimenes: Record<string, number>;
  metodos: Record<string, number>;
  nombres: Record<string, number>;
}

export interface ContextoFiscal {
  receptorRfc: string | null;
  receptorRegimen: string | null;
  /** Listas del SAT donde aparece el emisor (`fiscal.sat_list_rfcs`). */
  listasSat: { lista: string; situacion: string | null }[];
}

export interface EntradaVeredicto {
  docTipo: ExpedienteDocTipo;
  entrada: EntradaExpediente;
  cfdi: CfdiCandidato | null;
  liga: ExpedienteLiga | null;
  ambiguos: number;
  /** Total leído del papel: el único total disponible en una remisión. */
  totalLeido: number | null;
  /** Fecha de referencia para saber si todavía se espera el CFDI (la del papel o la de la entrada). */
  fechaDocumento: string | null;
  historial: HistorialEmisor | null;
  ctx: ContextoFiscal;
  /** `[RE.62]` Notas de crédito vigentes cuyo CFDI relaciona ESTA factura (la llave: `CfdiRelacionados`). */
  notasRelacionadas?: NotaRelacionada[];
  /** `[RE.62]` Nota sin relación en su CFDI que casaría por importe (`notaQueExplica`): sólo se sugiere. */
  notaSugerida?: NotaCredito | null;
  /** `[RE.65]` Notas y devoluciones que Kepler aplicó a la entrada (`AJUSTES_KEPLER_SQL`): para el cuadre en netos. */
  notasKepler?: NotaKepler[];
  /** `[RE.35.2]` El proveedor tiene CFDI en ContPAQi (si no, su papel se revisa como remisión). */
  proveedorEnContpaqi?: boolean;
  /**
   * `[RE.35.7]` Sello de recibido y firma de quien recibió, según el OCR del papel. Son lo que da
   * valor al papel archivado. `false` bloquea; `null`/ausente (no se distingue, o lectura anterior a
   * RE.35.7) se informa sin bloquear: castigar lo que nunca se midió dejaría todo en revisar.
   */
  sello?: boolean | null;
  firma?: boolean | null;
  selloEvidencia?: string | null;
  /**
   * `[RE.93]` Los descuentos al pago declarados para el proveedor en «Costo contra la OC» (decisión `payment_discount`):
   * si el documento viene MAYOR justo por ese factor (factura a lista, Kepler con el neto), el total cuadra.
   */
  descuentosAlPago?: readonly Pick<DescuentoAlPago, 'factor'>[];
  /** Hoy, `YYYY-MM-DD` (inyectado para que el test no dependa del reloj). */
  hoy: string;
}

export interface Veredicto {
  cubo: ExpedienteCubo;
  motivos: string[];
  checks: ExpedienteCheck[];
  diferencia: number | null;
  /** Con qué reglas se evaluó: la de factura (CFDI) o la de remisión (cuadre, OC y fecha). */
  via: 'factura' | 'remision';
  /**
   * La nota (o notas, sumadas; UUIDs unidos con « + ») que hizo cuadrar la factura. `[RE.62]` Sólo puede
   * venir de notas cuyo CFDI relaciona esta factura y sólo a ella.
   */
  notaCredito: NotaCredito | null;
  /** `[RE.62]` Todas las notas que tocaron el cuadre, aunque no lo hayan hecho pasar. */
  notas: NotasDelCuadre;
}

const total = (r: Record<string, number>) => Object.values(r).reduce((s, n) => s + n, 0);
const modal = (r: Record<string, number>): [string, number] | null => {
  const e = Object.entries(r).sort((a, b) => b[1] - a[1])[0];
  return e ? [e[0], e[1]] : null;
};
const fmt = (n: number) => '$' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ¿La diferencia cabe en la tolerancia? Las DOS condiciones. */
export function cuadra(diferencia: number, monto: number): boolean {
  return cuadraDentroDeTolerancia(diferencia, monto);
}

export function veredictoExpediente(v: EntradaVeredicto): Veredicto {
  const checks: ExpedienteCheck[] = [];
  const add = (c: Omit<ExpedienteCheck, 'nota' | 'esperado'> & { nota?: string | null; esperado?: string | null }) =>
    checks.push({ nota: null, esperado: null, ...c });

  // ── Fuera de alcance: el proveedor somos nosotros (traspaso). No genera factura de compra.
  if (v.entrada.interno) {
    return { cubo: 'fuera_de_alcance', motivos: ['El proveedor es la propia empresa: no lleva factura de compra.'], checks, diferencia: null, via: 'factura', notaCredito: null, notas: SIN_NOTAS };
  }
  if (v.docTipo === 'ninguno') {
    return { cubo: 'sin_documento', motivos: ['Todavía no se sube la factura o remisión.'], checks, diferencia: null, via: 'factura', notaCredito: null, notas: SIN_NOTAS };
  }

  // ── La vía. Una factura sin CFDI cuyo proveedor NO factura en ContPAQi se revisa como remisión
  //    (cuadre con el total del papel, OC y fecha). Si todavía está en espera, se espera primero.
  const espera = dias(v.hoy, v.fechaDocumento ?? v.entrada.receipt_date);
  const enEspera = !v.cfdi && !v.ambiguos && espera != null && espera <= DIAS_ESPERA_CFDI;
  const comoRemision = v.docTipo === 'remision'
    || (v.docTipo === 'factura' && !v.cfdi && !v.ambiguos && !enEspera && v.proveedorEnContpaqi === false);
  const via: 'factura' | 'remision' = comoRemision ? 'remision' : 'factura';

  // ── Contra la entrada (Kepler): aplica a factura y a remisión.
  const totalDoc = via === 'factura' ? (v.cfdi?.total ?? null) : v.totalLeido;
  const diferencia = totalDoc == null ? null : Math.round((totalDoc - v.entrada.monto) * 100) / 100;
  // `[RE.62]` La nota de crédito sólo vale en la vía de factura (es un CFDI), sólo si su CFDI relaciona
  // ESTA factura y a ninguna otra, y sólo si hace cuadrar. Las que relacionan varias facturas se dicen
  // (el CFDI no reparte su monto); la que casa por importe sin relación se sugiere. Ninguna de esas dos
  // puede hacer pasar el cuadre: eso es lo que hacía «pasar sola» a una factura con la nota de otra.
  const mayorBruto = diferencia != null && diferencia > 0 && !cuadra(diferencia, v.entrada.monto);
  const mayor = via === 'factura' && mayorBruto;
  const relacionadas = mayor ? (v.notasRelacionadas ?? []) : [];
  const exclusivas = relacionadas.filter((n) => n.facturas <= 1);
  const compartidas = relacionadas.filter((n) => n.facturas > 1);
  const sugerida = mayor && !relacionadas.length ? (v.notaSugerida ?? null) : null;
  const sumaExcl = Math.round(exclusivas.reduce((s, n) => s + n.total, 0) * 100) / 100;
  const resto = mayor ? Math.round(((diferencia as number) - sumaExcl) * 100) / 100 : null;
  const nota: NotaCredito | null = mayor && exclusivas.length && cuadra(resto as number, v.entrada.monto)
    ? { uuid: exclusivas.map((n) => n.uuid).join(' + '), total: sumaExcl,
        fecha: exclusivas.map((n) => n.fecha).filter((f): f is string => !!f).sort().pop() ?? null }
    : null;
  // `[RE.93]` Sin una nota que la cubra, la factura MAYOR puede ser el descuento al pago del proveedor: viene a precio
  // de lista y Kepler registró el neto (CD015, 60 días: 51 de 139 entradas, al peso). Vale en las dos vías (el total
  // del CFDI o el leído del papel). La nota que relaciona esta factura va primero: es un documento.
  const dap = mayorBruto && !nota ? descuentoQueExplicaTotal(totalDoc, v.entrada.monto, v.descuentosAlPago ?? []) : null;
  // Se afirma «cobrar nota de crédito» sólo si lo que queda es a favor del proveedor y nada que esté a la
  // vista (una nota compartida o una sugerida) podría ser la que lo cubre. `[RE.93]` Ni el descuento al pago.
  const porCobrar = mayor && !nota && !dap && !compartidas.length && !sugerida && (resto as number) > 0 && !cuadra(resto as number, v.entrada.monto)
    ? resto : null;
  // `[RE.93]` Explicada por el descuento al pago, una nota que «casaría por importe» ya no se sugiere.
  const notas: NotasDelCuadre = { exclusivas, compartidas, sugerida: dap ? null : sugerida, porCobrar };
  if (diferencia == null) {
    // Sin CFDI en la vía de factura, el motivo lo da I1 (no se repite acá).
    add({ clave: 'E1_cuadre', grupo: 'entrada', etiqueta: 'Total contra la entrada', valor: fmt(v.entrada.monto),
      estado: 'sin_medir', bloquea: true,
      nota: via === 'factura' ? null : 'No se leyó el total del papel.' });
  } else if (nota) {
    add({ clave: 'E1_cuadre', grupo: 'entrada', etiqueta: 'Total contra la entrada',
      valor: `${fmt(totalDoc as number)} − ${exclusivas.length === 1 ? 'nota' : `${exclusivas.length} notas`} ${fmt(nota.total)} contra ${fmt(v.entrada.monto)}`,
      esperado: `diferencia menor a ${(TOLERANCIA_PCT * 100).toFixed(2)}% y a ${fmt(TOLERANCIA_ABS)}`,
      estado: 'ok', bloquea: true,
      nota: `Cuadra descontando ${exclusivas.length === 1 ? 'la nota de crédito' : 'las notas de crédito'} ${nota.uuid} por ${fmt(nota.total)}: su CFDI relaciona esta factura.` });
  } else if (dap) {
    add({ clave: 'E1_cuadre', grupo: 'entrada', etiqueta: 'Total contra la entrada',
      valor: `${fmt(totalDoc as number)} − descuento al pago ${redondear2((1 - dap.factor) * 100)}% = ${fmt(dap.neto)} contra ${fmt(v.entrada.monto)}`,
      esperado: `diferencia menor a ${(TOLERANCIA_PCT * 100).toFixed(2)}% y a ${fmt(TOLERANCIA_ABS)}`,
      estado: 'ok', bloquea: true,
      nota: `Cuadra con el descuento que el proveedor toma al pagar (${redondear2((1 - dap.factor) * 100)}%): la ${via === 'factura' ? 'factura' : 'remisión'} viene a precio de lista y Kepler registró el neto. Se declaró en «Costo contra la OC».` });
  } else {
    const ok = cuadra(diferencia, v.entrada.monto);
    const partes = ok ? [] : [`La ${via === 'factura' ? 'factura' : 'remisión'} viene ${fmt(Math.abs(diferencia))} ${diferencia > 0 ? 'mayor' : 'menor'} (${(Math.abs(diferencia) / Math.max(1, Math.abs(v.entrada.monto)) * 100).toFixed(2)}%).`];
    if (exclusivas.length && resto != null) {
      partes.push(`Con ${exclusivas.length === 1 ? `su nota de crédito ${exclusivas[0].uuid}` : `sus ${exclusivas.length} notas de crédito`} (${fmt(sumaExcl)}) queda ${fmt(Math.abs(resto))} ${resto > 0 ? 'mayor' : 'menor'} que la entrada.`);
    }
    for (const n of compartidas) {
      partes.push(`La nota de crédito ${n.uuid} por ${fmt(n.total)} relaciona ${n.facturas} facturas y su CFDI no dice cuánto le toca a ésta.`);
    }
    if (sugerida) {
      partes.push(`Posible nota de crédito ${sugerida.uuid} por ${fmt(sugerida.total)}: casa por importe, pero su CFDI no relaciona ninguna factura. Confírmala.`);
    }
    add({ clave: 'E1_cuadre', grupo: 'entrada', etiqueta: 'Total contra la entrada',
      valor: `${fmt(totalDoc as number)} contra ${fmt(v.entrada.monto)}`,
      esperado: `diferencia menor a ${(TOLERANCIA_PCT * 100).toFixed(2)}% y a ${fmt(TOLERANCIA_ABS)}`,
      estado: ok ? 'ok' : 'falla', bloquea: true,
      nota: ok ? null : partes.join(' ') });
  }
  // ── `[RE.65]` R-v4: las notas de los DOS lados, en netos (entrada − notas de Kepler contra factura − notas del
  //    CFDI; `notasLados`, el mismo primitivo del panel). Asimétrico, a propósito (Edgar, 2026-11-10):
  //    · el bruto cuadra pero con las notas Kepler pagaría MÁS de lo que el proveedor factura neto → no pasa sola
  //      (dinero que se perdería; medido: 12 compras desde agosto, una de $89.8 mil);
  //    · el bruto no cuadra pero los netos sí → pasa (la factura ya venía neta y Kepler aplicó su nota; 5 compras);
  //    · Kepler pagaría MENOS (descontó y el proveedor no ha timbrado su nota; 88) → no cambia: la factura está
  //      bien y lo que falta lo pide Compras («Nota sólo en Kepler»); detenerla no consigue el CFDI.
  //    Sin factura, con nota compartida o sin notas en ningún lado, no se toca.
  // `[RE.93]` Con el descuento al pago el cuadre ya está explicado: los netos de notas no lo reabren.
  if (via === 'factura' && diferencia != null && !dap) {
    const lados = notasLados(v.notasKepler ?? [], v.notasRelacionadas ?? [], { factura: totalDoc, entrada: v.entrada.monto });
    const e1 = checks.find((c) => c.clave === 'E1_cuadre');
    const hayNotas = lados.kepler.length > 0 || (lados.cfdi?.length ?? 0) > 0;
    if (e1 && hayNotas && lados.netosCuadran != null && lados.difNeta != null && lados.netoCfdi != null) {
      if (e1.estado === 'ok' && !lados.netosCuadran && lados.difNeta < 0) {
        e1.estado = 'falla';
        e1.nota = `Con las notas, Kepler pagaría ${fmt(-lados.difNeta)} más de lo que el proveedor factura neto: entrada − notas de Kepler ${fmt(lados.netoKepler)} contra factura − notas del CFDI ${fmt(lados.netoCfdi)}.`;
      } else if (e1.estado === 'falla' && lados.netosCuadran) {
        e1.estado = 'ok';
        e1.valor = `${fmt(lados.netoCfdi)} contra ${fmt(lados.netoKepler)} (netos)`;
        e1.nota = `Cuadra en netos: factura − notas del CFDI ${fmt(lados.netoCfdi)} contra entrada − notas de Kepler ${fmt(lados.netoKepler)}.`;
      }
    }
  }
  add({ clave: 'E2_oc', grupo: 'entrada', etiqueta: 'Orden de compra', valor: v.entrada.oc_folio,
    esperado: 'obligatoria', estado: v.entrada.oc_folio ? 'ok' : 'falla', bloquea: true,
    nota: v.entrada.oc_folio ? null
      : `Entrada sin orden de compra${v.entrada.fecha_recepcion_usuario ? ` · la capturó ${v.entrada.fecha_recepcion_usuario}` : ''}.` });
  add({ clave: 'E3_recepcion', grupo: 'entrada', etiqueta: 'Fecha de recepción', valor: v.entrada.fecha_recepcion,
    estado: v.entrada.fecha_recepcion ? 'ok' : 'sin_medir', bloquea: true,
    nota: v.entrada.fecha_recepcion ? null : 'Kepler no trae la captura del vale (o es Wincaja).' });
  // `[RE.35.7]` La prueba física de la entrega: sello de recibido y firma, leídos del papel.
  add({ clave: 'E4_sello', grupo: 'entrada', etiqueta: 'Sello de recibido', valor: v.sello == null ? null : v.sello ? (v.selloEvidencia || 'Sí') : 'No',
    esperado: 'sello de recibido en el papel', estado: v.sello === true ? 'ok' : v.sello === false ? 'falla' : 'sin_medir', bloquea: v.sello === false,
    nota: v.sello === false ? 'El papel no trae el sello de recibido.' : v.sello == null ? 'No se distinguió en el escaneo (o se subió antes de leerlo).' : null });
  add({ clave: 'E5_firma', grupo: 'entrada', etiqueta: 'Firma de quien recibió', valor: v.firma == null ? null : v.firma ? 'Sí' : 'No',
    esperado: 'firma en el papel', estado: v.firma === true ? 'ok' : v.firma === false ? 'falla' : 'sin_medir', bloquea: v.firma === false,
    nota: v.firma === false ? 'El papel no trae la firma de quien recibió.' : v.firma == null ? 'No se distinguió en el escaneo (o se subió antes de leerlo).' : null });

  // ── Factura sin CFDI de un proveedor que no factura en ContPAQi: aviso (no bloquea) y vía remisión.
  if (v.docTipo === 'factura' && comoRemision) {
    add({ clave: 'I1_liga', grupo: 'identificacion', etiqueta: 'CFDI de la factura', valor: null,
      estado: 'aviso', bloquea: false,
      nota: 'Este proveedor no tiene CFDI en ContPAQi: se revisa como remisión (cuadre, OC y fecha). Avisar a contabilidad: sin CFDI la compra no es deducible.' });
  }

  // ── Factura: identificación + fiscal.
  if (via === 'factura' && v.docTipo === 'factura') {
    if (!v.cfdi) {
      add({ clave: 'I1_liga', grupo: 'identificacion', etiqueta: 'CFDI de la factura', valor: null,
        estado: enEspera ? 'sin_medir' : 'falla', bloquea: true,
        nota: v.ambiguos ? `${v.ambiguos} facturas posibles: hay que elegir la correcta.`
          : enEspera ? 'ContPAQi sincroniza una vez al día: se vuelve a buscar mañana.'
          : 'No se encontró su CFDI en ContPAQi.' });
      const cubo: ExpedienteCubo = enEspera ? 'sin_cfdi_aun' : 'revisar';
      return { cubo, motivos: motivosDe(checks), checks, diferencia, via, notaCredito: null, notas };
    }
    const c = v.cfdi;
    add({ clave: 'I1_liga', grupo: 'identificacion', etiqueta: 'CFDI de la factura', valor: c.uuid,
      estado: v.liga?.exacta ? 'ok' : 'aviso', bloquea: !v.liga?.exacta,
      nota: v.liga?.exacta ? null : 'Liga sugerida por llaves débiles: confírmala.' });

    add({ clave: 'F1_receptor', grupo: 'fiscal', etiqueta: 'RFC del receptor', valor: c.receptor_rfc, esperado: v.ctx.receptorRfc,
      estado: !v.ctx.receptorRfc ? 'sin_medir' : c.receptor_rfc?.toUpperCase() === v.ctx.receptorRfc.toUpperCase() ? 'ok' : 'falla', bloquea: true,
      nota: !v.ctx.receptorRfc ? 'No hay RFC de la empresa configurado.'
        : c.receptor_rfc?.toUpperCase() === v.ctx.receptorRfc.toUpperCase() ? null : `La factura está a nombre de ${c.receptor_rfc ?? 'otro RFC'}; se esperaba ${v.ctx.receptorRfc}.` });
    add({ clave: 'F2_regimen_receptor', grupo: 'fiscal', etiqueta: 'Régimen del receptor', valor: c.receptor_regimen, esperado: v.ctx.receptorRegimen,
      estado: !v.ctx.receptorRegimen ? 'sin_medir' : c.receptor_regimen === v.ctx.receptorRegimen ? 'ok' : 'falla', bloquea: true,
      nota: !v.ctx.receptorRegimen || c.receptor_regimen === v.ctx.receptorRegimen ? null : `Trae régimen ${c.receptor_regimen ?? '—'}; se esperaba ${v.ctx.receptorRegimen}.` });
    add({ clave: 'F3_uso', grupo: 'fiscal', etiqueta: 'Uso CFDI', valor: c.uso_cfdi, esperado: 'G01 (adquisición de mercancías)',
      estado: c.uso_cfdi === 'G01' ? 'ok' : 'falla', bloquea: true,
      nota: c.uso_cfdi === 'G01' ? null : `Trae uso ${c.uso_cfdi ?? '—'}; se esperaba G01 (adquisición de mercancías).` });

    const len = (c.emisor_rfc || '').replace(/[^A-Z0-9Ñ&]/gi, '').length;
    const coherente = (len === 12 ? REGIMEN_MORAL : len === 13 ? REGIMEN_FISICA : new Set<string>()).has(c.emisor_regimen || '');
    const nReg = v.historial ? total(v.historial.regimenes) : 0;
    const usado = !nReg || ((v.historial?.regimenes[c.emisor_regimen || ''] ?? 0) / nReg) >= MIN_REGIMEN_HISTORIA;
    add({ clave: 'F4_regimen_emisor', grupo: 'fiscal', etiqueta: 'Régimen del emisor', valor: c.emisor_regimen,
      esperado: len === 12 ? 'el de una persona moral, y el que ya usa' : 'el de una persona física, y el que ya usa',
      estado: coherente && usado ? 'ok' : 'falla', bloquea: true,
      nota: !coherente ? 'No corresponde al tipo de persona del RFC.' : !usado ? 'Este emisor no había facturado con este régimen.' : null });

    const pueMal = c.metodo_pago === 'PUE' && c.forma_pago === '99';
    const ppdMal = c.metodo_pago === 'PPD' && c.forma_pago !== '99';
    add({ clave: 'F5_metodo_forma', grupo: 'fiscal', etiqueta: 'Forma de pago', valor: c.forma_pago,
      esperado: c.metodo_pago === 'PPD' ? '99 (por definir)' : 'la forma real del pago, nunca 99',
      estado: pueMal || ppdMal ? 'falla' : 'ok', bloquea: true,
      nota: pueMal ? 'PUE con forma 99: el SAT no lo permite.' : ppdMal ? 'PPD tiene que llevar forma 99.' : null });

    const nMet = v.historial ? total(v.historial.metodos) : 0;
    const hab = v.historial ? modal(v.historial.metodos) : null;
    const habitual = nMet >= 3 && hab && hab[1] / nMet >= MIN_METODO_HABITUAL ? hab[0] : null;
    const metodoOk = habitual ? c.metodo_pago === habitual : (nMet >= 3 ? true : c.metodo_pago === 'PPD');
    add({ clave: 'F6_metodo', grupo: 'fiscal', etiqueta: 'Método de pago', valor: c.metodo_pago,
      esperado: habitual ? `${habitual} (el habitual de este emisor)` : nMet >= 3 ? 'cualquiera (este emisor usa los dos)' : 'PPD (sin historia del emisor)',
      estado: metodoOk ? 'ok' : 'falla', bloquea: true,
      nota: metodoOk ? null : `Su habitual es ${habitual ?? 'PPD'}.` });

    const parecido = parecidoNombre(v.entrada.proveedor_nombre, c.emisor_nombre);
    const nNom = v.historial ? total(v.historial.nombres) : 0;
    const nombreHabitual = nNom >= 3 && ((v.historial?.nombres[c.emisor_nombre || ''] ?? 0) / nNom) >= MIN_METODO_HABITUAL;
    const nombreOk = (parecido != null && parecido >= UMBRAL_NOMBRE) || nombreHabitual;
    add({ clave: 'F7_nombre', grupo: 'fiscal', etiqueta: 'Nombre del emisor', valor: c.emisor_nombre, esperado: v.entrada.proveedor_nombre,
      estado: nombreOk ? 'ok' : 'falla', bloquea: true,
      nota: nombreOk ? (parecido != null && parecido < UMBRAL_NOMBRE ? 'Es el nombre que este RFC usa siempre; Kepler lo tiene distinto.' : null)
        : 'El emisor del CFDI no parece el proveedor de la entrada.' });

    const est = (c.estatus_sat || '').toLowerCase();
    add({ clave: 'F8_estatus', grupo: 'fiscal', etiqueta: 'Estatus en el SAT', valor: est || null,
      estado: est === 'cancelado' ? 'falla' : est === 'vigente' ? 'ok' : 'sin_medir',
      bloquea: est === 'cancelado',
      nota: est === 'cancelado' ? 'La factura está cancelada.' : est === 'vigente' ? null : 'Sin verificar: ContPAQi no trae el estatus de cancelación.' });

    const efos = v.ctx.listasSat.find((l) => /69\s*-?\s*B/i.test(l.lista));
    const lista69 = v.ctx.listasSat.find((l) => !/69\s*-?\s*B/i.test(l.lista));
    add({ clave: 'F9_listas_sat', grupo: 'fiscal', etiqueta: 'Listas del SAT',
      valor: efos ? `69-B · ${efos.situacion ?? ''}`.trim() : lista69 ? `${lista69.lista} · ${lista69.situacion ?? ''}`.trim() : 'No aparece',
      estado: efos ? 'falla' : lista69 ? 'aviso' : 'ok', bloquea: !!efos,
      nota: efos ? 'Emisor en la lista 69-B (operaciones simuladas): no pasa sola nunca.' : lista69 ? 'Aparece en la lista 69: aviso, no bloquea.' : null });

    add({ clave: 'F10_moneda', grupo: 'fiscal', etiqueta: 'Moneda', valor: c.moneda, esperado: 'MXN',
      estado: !c.moneda || c.moneda === 'MXN' ? 'ok' : 'falla', bloquea: true,
      nota: c.moneda && c.moneda !== 'MXN' ? `En ${c.moneda}: revisar el tipo de cambio.` : null });
    add({ clave: 'F11_retenciones', grupo: 'fiscal', etiqueta: 'Retenciones', valor: c.total_retenidos == null ? null : fmt(c.total_retenidos),
      esperado: '$0.00 en mercancía', estado: (c.total_retenidos ?? 0) > 0 ? 'falla' : 'ok', bloquea: true,
      nota: (c.total_retenidos ?? 0) > 0 ? 'Una retención no es normal en una compra de mercancía.' : null });
    add({ clave: 'F12_ieps_cuota', grupo: 'fiscal', etiqueta: 'IEPS',
      valor: c.ieps_trasladado == null ? null : `${fmt(c.ieps_trasladado)}${c.ieps_por_cuota ? ' · por cuota' : ''}`,
      estado: c.ieps_por_cuota ? 'aviso' : 'ok', bloquea: false,
      nota: c.ieps_por_cuota ? 'IEPS por cuota: avisar a contabilidad, se acredita (no va al costo).' : null });
  }

  return { cubo: motivosDe(checks).length ? 'revisar' : 'auto', motivos: motivosDe(checks), checks, diferencia, via, notaCredito: nota, notas };
}

/** Los motivos de revisión: las notas de lo que bloquea y no está en `ok`. */
function motivosDe(checks: ExpedienteCheck[]): string[] {
  return checks
    .filter((c) => c.bloquea && c.estado !== 'ok' && c.estado !== 'no_aplica')
    // Un check sin nota ya está explicado por otro (p. ej. el cuadre sin CFDI lo explica I1): no se repite.
    .flatMap((c) => (c.nota ? [c.nota] : []));
}

// ═══════════════════════════════════════ 3. El hallazgo ═══════════════════════════════════════

/**
 * `[RE.35.5]` Qué hacer y con quién (el «Hallazgo» de costo por compra). Una entrada puede tener
 * varios. Se deriva del veredicto y de los ajustes de Kepler ligados a la entrada.
 *
 * ⚠️ «Entrega incompleta» contra «cobrar nota de crédito» no siempre se puede separar: distinguir
 * precio de cantidad pide el detalle por producto del CFDI, que sólo viene en el 17%. Donde Kepler
 * registró una devolución (ajuste operativo, X-D-40) es entrega incompleta; una factura mayor sin
 * devolución ni nota de crédito se trata como «cobrar nota de crédito».
 */
export type Hallazgo = 'cobrar_nc' | 'mal_emitida' | 'incompleta' | 'sin_oc' | 'nc_aplicada' | 'comercial' | 'nc_solo_cfdi' | 'nc_solo_kepler';

/**
 * `[RE.63]` `lados` (opcional): dónde está la rebaja. `solo_cfdi` → aplicar la nota en Kepler; `solo_kepler` →
 * pedirle el CFDI de la nota al proveedor. Informativo: no cambia el cubo (pasa sola / revisar).
 */
export function hallazgosDe(v: Pick<Veredicto, 'cubo' | 'checks' | 'diferencia' | 'via' | 'notaCredito' | 'notas'>, ajustes: { operativo: number; comercial: number }, lados?: NotasLados | null): Hallazgo[] {
  if (v.cubo === 'fuera_de_alcance' || v.cubo === 'sin_documento') return [];
  const falla = (clave: string) => v.checks.some((c) => c.clave === clave && c.estado === 'falla');
  const out: Hallazgo[] = [];
  if (v.checks.some((c) => c.grupo === 'fiscal' && c.bloquea && c.estado === 'falla')) out.push('mal_emitida');
  if (ajustes.operativo !== 0) out.push('incompleta');
  // `[RE.62]` Se cobra lo que queda DESPUÉS de las notas que relacionan esta factura, y sólo si el motor
  // lo pudo afirmar (`porCobrar`): con una nota compartida o sugerida a la vista, queda en revisar.
  else if (v.via === 'factura' && falla('E1_cuadre') && (v.notas?.porCobrar ?? 0) > 0) out.push('cobrar_nc');
  if (falla('E2_oc')) out.push('sin_oc');
  if (v.notaCredito) out.push('nc_aplicada');
  if (ajustes.comercial !== 0) out.push('comercial');
  if (lados?.estado === 'solo_cfdi') out.push('nc_solo_cfdi');
  if (lados?.estado === 'solo_kepler') out.push('nc_solo_kepler');
  return out;
}
