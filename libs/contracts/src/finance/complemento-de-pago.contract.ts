/**
 * `[CPAG.2]` **El complemento de pago (REP) de cada factura PPD recibida: si ya llegó, si ya se debe o si
 * todavía no.** LC §LC.CPAG, ficha del 2026-12-13; decisiones validadas por Edgar ese día.
 *
 * Cuando pagamos una factura PPD, el proveedor (C) o el acreedor (G) debe timbrar el complemento de pago a más
 * tardar el **día 5 del mes siguiente al pago**; sin él, el IVA de lo pagado no queda soportado. La vista vieja
 * (FISCAL.5.1) contaba como «sin complemento» toda PPD sin REP, pagada o no, y la daba por vencida a 40 días de la
 * factura: medido el 2026-12-13, de cada siete que marcaba faltaba de verdad una.
 *
 * - **D2** — el complemento cuenta si está en la descarga del SAT **o** en la copia de ContPAQi, y se dice de cuál.
 * - **D3** — atrasado desde el **día 6 del mes siguiente al pago**. Con varios pagos y ningún complemento, manda el
 *   PRIMERO: su complemento ya se debía (el SAT pide uno por pago).
 * - **D6** — la factura que no se liga a UN documento de Kepler (`[PGP.108]`) va aparte: no se sabe si se pagó.
 * - **D9** — un complemento que declara menos de lo pagado cuenta como complemento: la causa se mide aparte.
 *
 * Pura: la lectura (`libs/fiscal`, `complementos.sql.ts`) junta las fuentes; aquí se liga y se decide.
 */
import { buscadorDeCandidatos, cfdisDeFacturas, type CfdiRecibido, type FacturaParaCfdi } from './cfdi-factura.contract';

/** Los documentos de pago de Kepler (`kdxf.c4`) que piden complemento: cheque 25, transferencia 26 y 60. Una nota de crédito (55) o devolución (40) no. */
export const TIPOS_PAGO_CON_COMPLEMENTO = ['25', '26', '60'] as const;

/** Debajo de esto, lo pagado es redondeo, no un pago. */
const CENTAVO = 0.005;

/** De qué fuente salió el complemento (D2). */
export type FuenteComplemento = 'sat' | 'contpaqi' | 'ambas';

/**
 * La liga del CFDI con Kepler, vista desde el CFDI, con la regla uno a uno de `[PGP.108]`:
 * `ligada` = es el único candidato de UN documento; `varios` = hay varios documentos posibles o el documento
 * tiene varios CFDI posibles; `sin_documento` = ningún documento del acreedor casa; `sin_rfc` = Kepler no tiene ese RFC.
 */
export type LigaKepler = 'ligada' | 'varios' | 'sin_documento' | 'sin_rfc';

/** Lo que la lectura sabe de una factura PPD recibida, tipo I, vigente. */
export interface FacturaPpdParaComplemento {
  uuid: string;
  /** Día del CFDI (`YYYY-MM-DD`). */
  fecha: string;
  total: number;
  /** Complementos vigentes que la ligan, en la descarga del SAT (`fiscal.cfdi_payment_links`). */
  reps_sat: number;
  /** Complementos vigentes que la ligan, en la copia de ContPAQi (`analytics.v_rep_de_factura`). */
  reps_contpaqi: number;
  /** Null = no se buscó (ya tiene complemento: no hace falta saber si se pagó). */
  liga: LigaKepler | null;
  /** Sólo con `ligada`: lo pagado en Kepler con 25/26/60 vigentes (0 = sin pagar). Null = no se sabe. */
  pagado: number | null;
  /** Primer y último pago (`YYYY-MM-DD`); null sin pagos. */
  primer_pago: string | null;
  ultimo_pago: string | null;
}

export type EstadoComplemento = 'vencido' | 'en_plazo' | 'sin_pagar' | 'sin_liga' | 'con_complemento';

/** El orden en que se muestran: primero lo que espera una acción. */
export const ESTADOS_COMPLEMENTO: readonly EstadoComplemento[] = ['vencido', 'en_plazo', 'sin_pagar', 'sin_liga', 'con_complemento'];

export interface ComplementoDeLaFactura {
  estado: EstadoComplemento;
  /** De dónde salió el complemento; null si no hay. */
  fuente: FuenteComplemento | null;
  /** Último día para recibirlo (el 5 del mes siguiente al primer pago); null sin pago conocido. */
  vence: string | null;
  /** Días desde que venció; null si no está vencido. */
  dias_de_atraso: number | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta.slice(0, 10)}T12:00:00Z`) - Date.parse(`${desde.slice(0, 10)}T12:00:00Z`)) / 86_400_000);
}

/** `[CPAG.2]` D3: el complemento de un pago del `fechaPago` (`YYYY-MM-DD`) vence el día 5 del mes siguiente. */
export function venceElComplemento(fechaPago: string): string {
  const [y, m] = fechaPago.slice(0, 10).split('-').map(Number);
  return m === 12 ? `${String(y + 1)}-01-05` : `${String(y)}-${pad(m + 1)}-05`;
}

/** D2: de qué fuente salió; null si de ninguna. */
export function fuenteDelComplemento(reps_sat: number, reps_contpaqi: number): FuenteComplemento | null {
  if (reps_sat > 0 && reps_contpaqi > 0) return 'ambas';
  if (reps_sat > 0) return 'sat';
  if (reps_contpaqi > 0) return 'contpaqi';
  return null;
}

/**
 * `[CPAG.2]` **El estado del complemento de una factura, hoy** (`hoy` = día de México, `YYYY-MM-DD`). Pura.
 * El complemento manda sobre todo lo demás: si llegó, no se pide, aunque la factura no se ligue a Kepler.
 */
export function complementoDeLaFactura(f: FacturaPpdParaComplemento, hoy: string): ComplementoDeLaFactura {
  const fuente = fuenteDelComplemento(f.reps_sat, f.reps_contpaqi);
  const vence = f.liga === 'ligada' && f.primer_pago && (f.pagado ?? 0) > CENTAVO ? venceElComplemento(f.primer_pago) : null;
  if (fuente) return { estado: 'con_complemento', fuente, vence, dias_de_atraso: null };
  if (f.liga !== 'ligada') return { estado: 'sin_liga', fuente: null, vence: null, dias_de_atraso: null };
  if (!vence) return { estado: 'sin_pagar', fuente: null, vence: null, dias_de_atraso: null };
  if (hoy.slice(0, 10) > vence) return { estado: 'vencido', fuente: null, vence, dias_de_atraso: diasEntre(vence, hoy) };
  return { estado: 'en_plazo', fuente: null, vence, dias_de_atraso: null };
}

const TEXTO: Record<EstadoComplemento, string> = {
  vencido: 'Pagada y vencida: pide el complemento',
  en_plazo: 'Pagada, todavía en plazo',
  sin_pagar: 'Sin pagar: todavía no se debe',
  sin_liga: 'Sin liga a Kepler: no se sabe si se pagó',
  con_complemento: 'Con complemento',
};
export function textoEstadoComplemento(e: EstadoComplemento): string { return TEXTO[e]; }

const TEXTO_FUENTE: Record<FuenteComplemento, string> = { sat: 'Descarga del SAT', contpaqi: 'Sólo en ContPAQi', ambas: 'SAT y ContPAQi' };
export function textoFuenteComplemento(f: FuenteComplemento): string { return TEXTO_FUENTE[f]; }

// ─── Por proveedor (D1: la vista dice a quién pedírselo) ────────────────────────────────────────────

/** Una factura con su estado, como la manda el servidor. */
export interface FacturaConComplemento extends ComplementoDeLaFactura {
  uuid: string;
  emisor_rfc: string;
  emisor_nombre: string | null;
  serie_folio: string | null;
  fecha: string;
  total: number;
  /** IVA trasladado del propio CFDI (nunca se calcula); null si el CFDI no lo trae. */
  iva: number | null;
  /** Null = no se buscó: ya tiene complemento. */
  liga: LigaKepler | null;
  /** El documento de Kepler ligado (sólo con `ligada`). */
  sucursal: string | null;
  acreedor: string | null;
  documento: string | null;
  pagado: number | null;
  primer_pago: string | null;
  ultimo_pago: string | null;
}

export interface ProveedorConComplementos {
  emisor_rfc: string;
  emisor_nombre: string | null;
  /** Claves de Kepler (C… o G…) con las que se le pagó. */
  acreedores: string[];
  sucursales: string[];
  vencidas: number;
  /** Lo pagado en las vencidas. */
  pagado_vencido: number;
  /** IVA de las vencidas, en proporción a lo pagado; null si alguna no trae IVA (no se adivina). */
  iva_vencido: number | null;
  en_plazo: number;
  pagado_en_plazo: number;
  /** Los días de la vencida más vieja; null sin vencidas. */
  dias_mas_atrasada: number | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** IVA en proporción a lo pagado (lo que se acredita es el de lo efectivamente pagado). */
export function ivaDeLoPagado(f: Pick<FacturaConComplemento, 'iva' | 'total' | 'pagado'>): number | null {
  if (f.iva === null || f.pagado === null || !(f.total > 0)) return null;
  return r2(f.iva * Math.min(1, f.pagado / f.total));
}

/**
 * `[CPAG.3]` **Quién debe complementos**: sólo vencidas y en plazo (lo demás no se pide), por RFC, el que más
 * dinero tiene vencido primero; a igual dinero, el más atrasado.
 */
export function complementosPorProveedor(facturas: readonly FacturaConComplemento[]): ProveedorConComplementos[] {
  const por = new Map<string, ProveedorConComplementos & { _acr: Set<string>; _suc: Set<string> }>();
  for (const f of facturas) {
    if (f.estado !== 'vencido' && f.estado !== 'en_plazo') continue;
    const p = por.get(f.emisor_rfc) ?? {
      emisor_rfc: f.emisor_rfc, emisor_nombre: f.emisor_nombre, acreedores: [], sucursales: [],
      vencidas: 0, pagado_vencido: 0, iva_vencido: 0, en_plazo: 0, pagado_en_plazo: 0, dias_mas_atrasada: null,
      _acr: new Set<string>(), _suc: new Set<string>(),
    };
    if (f.acreedor) p._acr.add(f.acreedor);
    if (f.sucursal) p._suc.add(f.sucursal);
    if (f.estado === 'vencido') {
      p.vencidas += 1;
      p.pagado_vencido = r2(p.pagado_vencido + (f.pagado ?? 0));
      const iva = ivaDeLoPagado(f);
      p.iva_vencido = p.iva_vencido === null || iva === null ? null : r2(p.iva_vencido + iva);
      p.dias_mas_atrasada = Math.max(p.dias_mas_atrasada ?? 0, f.dias_de_atraso ?? 0);
    } else {
      p.en_plazo += 1;
      p.pagado_en_plazo = r2(p.pagado_en_plazo + (f.pagado ?? 0));
    }
    por.set(f.emisor_rfc, p);
  }
  return [...por.values()]
    .map(({ _acr, _suc, ...p }) => ({ ...p, acreedores: [..._acr].sort(), sucursales: [..._suc].sort(), iva_vencido: p.vencidas ? p.iva_vencido : null }))
    .sort((a, b) => b.pagado_vencido - a.pagado_vencido || (b.dias_mas_atrasada ?? 0) - (a.dias_mas_atrasada ?? 0) || a.emisor_rfc.localeCompare(b.emisor_rfc));
}

/** Conteo y dinero por estado: la tira de arriba de la vista. */
export interface ResumenComplementos {
  por_estado: Record<EstadoComplemento, { facturas: number; total: number; pagado: number }>;
}

export function resumenComplementos(facturas: readonly FacturaConComplemento[]): ResumenComplementos {
  const por_estado = Object.fromEntries(ESTADOS_COMPLEMENTO.map((e) => [e, { facturas: 0, total: 0, pagado: 0 }])) as ResumenComplementos['por_estado'];
  for (const f of facturas) {
    const s = por_estado[f.estado];
    s.facturas += 1;
    s.total = r2(s.total + f.total);
    s.pagado = r2(s.pagado + (f.pagado ?? 0));
  }
  return { por_estado };
}

/**
 * `[CPAG.2]` **La liga de cada CFDI con Kepler, desde el lado del CFDI**, a partir de lo que `cfdisDeFacturas`
 * (`[PGP.108]`) dijo de cada documento. Uno a uno: el CFDI queda `ligada` sólo si es el CFDI `unico` de UN documento.
 * `candidatos` = cuántos documentos lo tienen entre sus candidatos (de `candidatosCfdi`).
 */
export function ligaDelCfdi(rfcEnKepler: boolean, documentosLigados: number, candidatos: number): LigaKepler {
  if (!rfcEnKepler) return 'sin_rfc';
  if (documentosLigados === 1) return 'ligada';
  return candidatos > 0 ? 'varios' : 'sin_documento';
}

/** Un documento por pagar de Kepler (`kdxe`, naturaleza A) de un acreedor cuyo RFC se conoce. */
export interface DocumentoKepler {
  /** Llave única del documento (la arma la lectura; sólo se compara). */
  llave: string;
  sucursal: string;
  /** Clave del acreedor sin espacios (C… o G…). */
  acreedor: string;
  /** Cómo se nombra en pantalla: `X-A-20-1 12345`. */
  documento: string;
  rfc: string;
  importe: number;
  /** `YYYY-MM-DD`. */
  fecha: string;
}

export interface LigaDeLaFacturaPpd {
  liga: LigaKepler;
  /** El documento ligado; sólo con `ligada`. */
  documento: DocumentoKepler | null;
}

/**
 * `[CPAG.2]` **La liga de cada factura PPD con su documento de Kepler**, con la MISMA regla de `[PGP.108]`
 * (`cfdisDeFacturas`: RFC, total ±$1, fecha ±45 días, uno a uno), corrida por RFC sobre los documentos y TODOS los
 * CFDI tipo I vigentes de ese RFC alrededor de esas fechas (PUE incluidas: una PUE del mismo monto también le
 * quita la liga a una PPD). Pura. `rfcsEnKepler`: los RFC que Kepler conoce (`v_supplier_rfc`).
 */
export function ligasDeLasFacturasPpd(
  ppd: readonly { uuid: string; emisor_rfc: string }[],
  rfcsEnKepler: ReadonlySet<string>,
  documentos: readonly DocumentoKepler[],
  cfdis: readonly CfdiRecibido[],
): Map<string, LigaDeLaFacturaPpd> {
  const norm = (r: string) => r.trim().toUpperCase();
  // Agrupar con push, no copiando el arreglo en cada inserción: con miles de documentos por RFC eso era cuadrático.
  const agrupar = <T>(xs: readonly T[], llave: (x: T) => string): Map<string, T[]> => {
    const m = new Map<string, T[]>();
    for (const x of xs) {
      const k = llave(x);
      const g = m.get(k);
      if (g) g.push(x);
      else m.set(k, [x]);
    }
    return m;
  };
  const docsPorRfc = agrupar(documentos, (d) => norm(d.rfc));
  const cfdisPorRfc = agrupar(cfdis, (c) => norm(c.emisor_rfc));

  const ligados = new Map<string, DocumentoKepler[]>();  // uuid → documentos que lo ligan (uno a uno: 0 o 1)
  const candidatos = new Map<string, number>();          // uuid → documentos que lo tienen de candidato
  for (const [rfc, docs] of docsPorRfc) {
    const delRfc = cfdisPorRfc.get(rfc) ?? [];
    const facturas: FacturaParaCfdi[] = docs.map((d) => ({ item_id: d.llave, rfc, importe: d.importe, fecha: d.fecha }));
    const res = cfdisDeFacturas(facturas, delRfc);
    const buscar = buscadorDeCandidatos(delRfc);
    for (let i = 0; i < docs.length; i++) {
      const r = res.get(docs[i].llave);
      if (r?.estado === 'unico' && r.cfdi) ligados.set(r.cfdi.uuid, [...(ligados.get(r.cfdi.uuid) ?? []), docs[i]]);
      for (const c of buscar(facturas[i])) candidatos.set(c.uuid, (candidatos.get(c.uuid) ?? 0) + 1);
    }
  }
  const out = new Map<string, LigaDeLaFacturaPpd>();
  for (const f of ppd) {
    const docs = ligados.get(f.uuid) ?? [];
    const liga = ligaDelCfdi(rfcsEnKepler.has(norm(f.emisor_rfc)), docs.length, candidatos.get(f.uuid) ?? 0);
    out.set(f.uuid, { liga, documento: liga === 'ligada' ? docs[0] : null });
  }
  return out;
}

// ─── Lo que manda el servidor (C2) ──────────────────────────────────────────────────────────────

/** `GET fiscal/conciliacion/complementos`: las PPD recibidas del rango, con su estado, por proveedor. */
export interface ComplementosDePago {
  /** Día de México con el que se calculó el atraso. */
  hoy: string;
  desde: string;
  hasta: string;
  resumen: ResumenComplementos;
  proveedores: ProveedorConComplementos[];
  facturas: FacturaConComplemento[];
  /**
   * Hasta dónde sabe cada fuente del complemento (`YYYY-MM-DD`): el REP más nuevo de la descarga del SAT y la
   * última copia de ContPAQi. Null = esa fuente no está en esta base (NO MEDIDO, no «sin complementos»).
   */
  fuentes: { sat_hasta: string | null; contpaqi_hasta: string | null };
  /** PPD del rango en otra moneda: no entran a estas cuentas (se dicen, no se suman). */
  otra_moneda: number;
  /**
   * `[CPAG.3]` Cuándo se leyeron las fuentes y se ligó contra Kepler (instante ISO del servidor): la pantalla dice la
   * edad de lo que muestra. El estado de cada factura sí es de `hoy` (se pone al día en cada petición).
   */
  calculado_en: string;
  /** `[CPAG.3]` Lo mostrado tiene más de unos minutos y el servidor ya lo está recalculando: la pantalla vuelve a pedir. */
  recalculando: boolean;
}

/**
 * `[CPAG.3]` **Lo que se guarda de una lectura**: lo caro (las fuentes, la liga con Kepler y lo pagado), sin lo que
 * depende del día ni del filtro. Con esto la vista carga sin volver a leer (la regla de Edgar: < 500 ms al cargar) y
 * cada petición lo pone al día con {@link complementosDeLaLectura}.
 */
export interface LecturaDeComplementos {
  desde: string;
  hasta: string;
  calculado_en: string;
  /** Con su estado del día en que se leyeron; {@link complementoAlDia} los pone al día. */
  facturas: FacturaConComplemento[];
  fuentes: ComplementosDePago['fuentes'];
  /** Las PPD en otra moneda, por RFC: con el filtro de RFC se cuentan sólo las suyas. */
  otra_moneda_por_rfc: Record<string, number>;
}

/**
 * `[CPAG.3]` **La misma factura vista otro día.** Lo único de la regla que depende de `hoy` es si una pagada ya venció
 * y cuántos días lleva; lo demás (complemento, liga, pago) no cambia con la fecha. Pura.
 */
export function complementoAlDia(f: FacturaConComplemento, hoy: string): FacturaConComplemento {
  if (f.estado !== 'vencido' && f.estado !== 'en_plazo') return f;
  // Vencida o en plazo implica: sin complemento de ninguna fuente y ligada (si no, sería otro estado).
  return {
    ...f,
    ...complementoDeLaFactura({
      uuid: f.uuid, fecha: f.fecha, total: f.total, reps_sat: 0, reps_contpaqi: 0, liga: f.liga,
      pagado: f.pagado, primer_pago: f.primer_pago, ultimo_pago: f.ultimo_pago,
    }, hoy),
  };
}

/** `[CPAG.3]` La respuesta de la vista a partir de lo guardado: al día de `hoy` y, si se da, sólo de ese RFC. Pura. */
export function complementosDeLaLectura(l: LecturaDeComplementos, hoy: string, emisorRfc: string | null = null, recalculando = false): ComplementosDePago {
  const rfc = emisorRfc ? emisorRfc.trim().toUpperCase() : null;
  const facturas = l.facturas.filter((f) => !rfc || f.emisor_rfc === rfc).map((f) => complementoAlDia(f, hoy));
  const otra = Object.entries(l.otra_moneda_por_rfc).reduce((s, [r, n]) => s + (!rfc || r === rfc ? n : 0), 0);
  return {
    hoy, desde: l.desde, hasta: l.hasta,
    resumen: resumenComplementos(facturas),
    proveedores: complementosPorProveedor(facturas),
    facturas,
    fuentes: l.fuentes,
    otra_moneda: otra,
    calculado_en: l.calculado_en,
    recalculando,
  };
}
