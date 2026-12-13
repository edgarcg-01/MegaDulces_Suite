import { BadRequestException, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  EntradasSinOcFila, EntradasSinOcResumen, ExpedienteConteos, ExpedienteCubo, ExpedienteDocTipo, ExpedienteHallazgo,
  ExpedienteLectura, ExpedienteLiga, ExpedienteResumenFila, FacturaCompartidaExpediente, IdentificacionCandidata, IdentificacionEntrada,
  IdentificarLectura, LecturaDice, MarcaSat, ReceiptExpediente, SatSinDato,
} from '@megadulces/contracts';
import { EXPEDIENTE_HALLAZGOS, lecturaDice, marcaSat, marcaSatDelPapel, satSinDatoDelPapel } from '@megadulces/contracts';
import {
  CfdiCandidato, HistorialEmisor, NotaConRelacion, NotaCredito, NotaRelacionada, REGLA_EXPEDIENTE, TOLERANCIA_ABS, TOLERANCIA_PCT, Veredicto,
  DIAS_ESPERA_CFDI, cuadra, extraerUuid, hallazgosDe, ligarCfdi, notasParaFactura, promoverRfcImporte, proveedorEnContpaqi, veredictoExpediente,
  relacionadosDeXml, traeRelacion, notasLados, type NotaKepler, type NotasLados,
  indexarCandidatos, candidatosPosibles,
  UMBRAL_NOMBRE_CONTPAQI,
} from './expediente-verdict';
import { parecidoNombre, rfcBienFormado, rfcComparable } from './receipt-match';
import { AJUSTES_KEPLER_SQL, type AjusteKeplerFila } from './ajustes-kepler';
import { hayLigaCompartida } from './liga-compartida';
import { EntradaParaIdentificar, clasificarIdentificacion } from './identificar-entrada';
// `[RE.43.1]` El mismo criterio que `matchByOcr`: el folio del proveedor va contra `referencia`.
import { folioNucleo } from './documento-duplicado';
import { llaveDelFolio, ordenarCandidatas, sqlNucleoReferencia, sqlSufijoReferencia } from './emparejar-papel';
import { descuentosDeclarados, type DecisionCostoGuardada, type DescuentoAlPago } from '@megadulces/contracts/http/application-cost';

/** `[RE.93]` Lo que se lee de una decisión «descuento al pago» para derivar su factor. */
type DecisionDescuentoFila = Pick<DecisionCostoGuardada,
  'decision' | 'superseded_at' | 'supplier_code' | 'applied_price' | 'oc_price' | 'reason' | 'created_by' | 'created_at' | 'sucursal' | 'folio'>;

/** Filas tal como las devuelven las consultas (tipadas: el boundary no admite `any`). */
interface EntradaFila {
  sucursal: string; folio: string; proveedor_code: string | null; proveedor_nombre: string | null;
  proveedor_rfc: string | null; oc_folio: string | null; receipt_date: string | null; monto: number;
  fecha_recepcion: string | null; fecha_recepcion_usuario: string | null;
}
interface ProofFila {
  sucursal: string; folio: string; status: string; files: unknown;
  ocr_folio: string | null; ocr_rfc: string | null; ocr_status: string | null;
  ocr_monto: number | null; ocr_fecha: string | null; ocr_raw: string | null;
}
type CfdiFila = Omit<CfdiCandidato, 'iva_trasladado' | 'ieps_trasladado' | 'ieps_por_cuota'>;
interface TrasladoCfdi { impuesto?: string | number; importe?: number | string; tipo_factor?: string }
interface ImpuestosCfdi { iva_trasladado?: number | string | null; ieps_trasladado?: number | string | null; traslados?: TrasladoCfdi[] }
interface HistorialFila { id: string; emisor_rfc: string; fecha: string; emisor_regimen: string | null; metodo_pago: string | null; emisor_nombre: string | null }
interface ListaSatFila { rfc: string; lista: string | number; situacion: string | null }
/** `[RE.62]` La nota con lo que relaciona su XML (`NOTAS_TROZO_RELACIONES_SQL` + `relacionadosDeXml`). */
type NotaFila = NotaConRelacion;
interface GemelaFila { proveedor_code: string; monto: number; receipt_date: string }

/**
 * `[RE.62]` Sólo el trozo `CfdiRelacionados` del XML de una nota (alias `n` de `fiscal.cfdis`): desde su
 * primera aparición hasta `<cfdi:Emisor`, que en el esquema del CFDI va justo después (si no aparece, 20,000
 * caracteres). Sin regex en la base, a propósito: lo parsea `relacionadosDeXml`. Sin `?` (knex los toma por
 * parámetros). Verificado contra prod en sólo lectura (RE.62 en el tracker): mismo resultado que parsear
 * el XML completo en las 26,806 notas recibidas.
 */
export const NOTAS_TROZO_RELACIONES_SQL = `CASE WHEN strpos(n.xml, 'CfdiRelacionados') = 0 THEN NULL
  ELSE substring(n.xml from strpos(n.xml, 'CfdiRelacionados')
    for CASE WHEN strpos(n.xml, '<cfdi:Emisor') > strpos(n.xml, 'CfdiRelacionados')
             THEN strpos(n.xml, '<cfdi:Emisor') - strpos(n.xml, 'CfdiRelacionados') ELSE 20000 END) END AS relaciones_xml`;

/** Ventana de búsqueda de CFDI alrededor de la fecha de la entrada (días). */
const VENTANA_BUSQUEDA = 60;
/** Historia del emisor que cuenta para "lo habitual". */
const HISTORIA_DIAS = 730;


const CFDI_COLS = `id, uuid, serie, folio,
  to_char(fecha, 'YYYY-MM-DD') AS fecha,
  to_char(fecha_timbrado AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS fecha_timbrado,
  emisor_rfc, emisor_nombre, emisor_regimen, receptor_rfc, receptor_regimen,
  receptor_uso_cfdi AS uso_cfdi, metodo_pago, forma_pago, moneda,
  tipo_cambio::float8 AS tipo_cambio, subtotal::float8 AS subtotal, descuento::float8 AS descuento,
  total::float8 AS total, total_trasladados::float8 AS total_trasladados, total_retenidos::float8 AS total_retenidos,
  lugar_expedicion, estatus_sat`;

/** Lo que el lote calcula para UNA entrada (el panel y la fila del listado leen lo mismo). */
export interface ExpedienteCalculado {
  entrada: EntradaFila;
  docTipo: ExpedienteDocTipo;
  lectura: ExpedienteLectura | null;
  cfdi: CfdiCandidato | null;
  liga: ExpedienteLiga | null;
  veredicto: Veredicto;
  /** `[RE.63]` Dónde está la rebaja: Kepler, CFDI, los dos o ninguno. */
  lados: NotasLados;
  hallazgos: ExpedienteHallazgo[];
  /** `[RE.86]` La factura es compartida (liga con motivo): con quién se compara en grupo. */
  compartida: FacturaCompartidaExpediente | null;
  /** `[RE.101]` La marca del SAT (`marcaSatDelPapel`); `null` = no lleva: no es factura, es interna, o su lectura dice remisión y no aparece su CFDI. */
  sat: MarcaSat | null;
  /** `[RE.101.1]` Por qué no lleva marca cuando su lectura no muestra que sea factura (`satSinDatoDelPapel`); `null` en lo demás. */
  satSinDato: SatSinDato | null;
}

export interface LlaveEntrada { sucursal: string; folio: string }

const llave = (s: string, f: string) => `${s}/${f}`;

/**
 * ⭐ `[RE.50]` `(colA, colB) IN (pares)` con DOS arreglos y `unnest`, no con una lista de tuplas.
 * Knex arma `whereIn(['sucursal','folio'], pares)` como `(a, b) IN ((?, ?), (?, ?), …)`: con el lote
 * del listado (~1,400 entradas, ~2,800 parámetros) Postgres la evalúa fila por fila. Medido contra
 * prod el 2026-10-27 en `goods_receipt_proofs`, 2,054 pares, alternado 3+3: 2,548/3,164/2,692 ms
 * → 340/336/321 ms, con el resultado idéntico (md5 de las 1,470 filas). Con `unnest` es un semi-join
 * por hash. Sin pares no trae nada, igual que `whereIn` con lista vacía.
 */
export function enPares<Q extends Knex.QueryBuilder>(qb: Q, colA: string, colB: string, pares: string[][]): Q {
  return qb.whereRaw('(??, ??) IN (SELECT * FROM unnest(?::text[], ?::text[]))',
    [colA, colB, pares.map((p) => p[0]), pares.map((p) => p[1])]) as Q;
}

/** `[RE.35.7]` La lectura cruda del OCR (JSON en `ocr_raw`); null si es texto viejo o no parsea. */
function lecturaCruda(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw !== 'string' || !raw.trim().startsWith('{')) return null;
  try { return JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
}
const sumarDias = (ymd: string, n: number) => new Date(Date.parse(ymd.slice(0, 10)) + n * 864e5).toISOString().slice(0, 10);
const difDias = (a: string, b: string) => Math.round((Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 864e5);

/**
 * `[RE.35]` — El expediente de la factura de una orden de entrada (ADR-085).
 *
 * `[RE.35.5]` Todo sale de UN cálculo por lote (\`calcularLote\`): el panel lateral pide una llave y el
 * listado pide su universo entero. Así la fila y el panel nunca se contradicen, y el listado paga
 * pocas consultas en bloque en vez de una por fila.
 *
 * Junta las piezas y le pide el veredicto al motor PURO (`expediente-verdict.ts`):
 *   · la entrada de Kepler (`analytics.erp_goods_receipts`, vista viva sobre el ODS);
 *   · el documento que subió el auxiliar (`finance.goods_receipt_proofs`): de él sólo salen las
 *     LLAVES para identificar la factura (UUID, folio, RFC, total);
 *   · el CFDI que sincroniza ContPAQi (`fiscal.cfdis`): de él sale TODO dato fiscal;
 *   · la historia del emisor, las listas del SAT, las notas de crédito y los ajustes de Kepler.
 *
 * Es de SÓLO LECTURA: no escribe la liga (eso es RE.37, con la decisión del auxiliar y en
 * `fiscal.cfdi_assignments`), no escribe a Kepler ni a ContPAQi (ADR-040).
 */
@Injectable()
export class GoodsReceiptExpedienteService {
  /** Sólo se recuerda el SÍ: si una migración se aplica con la API arriba, se ve en la siguiente consulta. */
  private readonly existe = new Set<string>();
  /**
   * `[RE.35.5]` Caché corta del resumen del listado: paginar, ordenar o buscar reusa el mismo cálculo.
   * La llave es el conjunto de entradas con documento: subir un documento lo cambia y obliga a recalcular.
   * Lo que puede quedar viejo hasta 2 minutos es un CFDI recién sincronizado (ContPAQi sincroniza diario).
   */
  private readonly cache = new Map<string, { at: number; valor: { filas: Map<string, ExpedienteResumenFila>; conteos: ExpedienteConteos } }>();
  private static readonly CACHE_MS = 120_000;

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
  ) {}

  // ─────────────────────────────── el panel: una entrada ───────────────────────────────
  async expediente(sucursal: string, folio: string): Promise<ReceiptExpediente> {
    const tenantId = this.tenantCtx.requireTenantId();
    // El alcance se resuelve FUERA de `tk.run` (ScopeService no vive dentro de la transacción con RLS),
    // igual que el detalle: la URL es adivinable y sin esto el alcance sería decorativo.
    const alcance = await this.scope.current();
    if (!this.scope.canRead(alcance, 'warehouse', sucursal)) {
      throw new BadRequestException(`la entrada ${sucursal}/${folio} no está en tu alcance`);
    }
    return this.tk.run(async (trx) => {
      const lote = await this.calcularLote(trx, tenantId, [{ sucursal, folio }]);
      const x = lote.get(llave(sucursal, folio));
      if (!x) throw new BadRequestException('entrada no encontrada');
      const cfdi = x.cfdi ? { ...x.cfdi, ...(await this.impuestos(trx, tenantId, x.cfdi.id)) } : null;
      const { id: _id, ...cfdiPublico } = cfdi ?? ({} as CfdiCandidato);
      return {
        sucursal, folio,
        doc_tipo: x.docTipo,
        cubo: x.veredicto.cubo,
        motivos: x.veredicto.motivos,
        checks: x.veredicto.checks,
        cfdi: cfdi ? cfdiPublico : null,
        liga: x.liga,
        lectura: x.lectura,
        monto_entrada: Number(x.entrada.monto),
        diferencia: x.veredicto.diferencia,
        via: x.veredicto.via,
        hallazgos: x.hallazgos,
        nota_credito: x.veredicto.notaCredito,
        notas_lados: {
          estado: x.lados.estado, kepler: x.lados.kepler, cfdi: x.lados.cfdi,
          kepler_total: x.lados.keplerTotal, cfdi_total: x.lados.cfdiTotal,
          diferencia: x.lados.diferencia, compartida: x.lados.compartida,
          neto_kepler: x.lados.netoKepler, neto_cfdi: x.lados.netoCfdi, dif_neta: x.lados.difNeta, netos_cuadran: x.lados.netosCuadran,
        },
        factura_compartida: x.compartida,
        regla: REGLA_EXPEDIENTE,
        tolerancia: { pct: TOLERANCIA_PCT, abs: TOLERANCIA_ABS },
      };
    });
  }

  // ─────────────────────────────── el listado: muchas entradas ───────────────────────────────
  /**
   * `[RE.35.5]` El veredicto compacto de cada llave + los conteos de la Bandeja y del Hallazgo.
   * Se llama DENTRO de la transacción del listado (ya con el alcance aplicado a las llaves).
   */
  async resumenLote(
    trx: Knex.Transaction, tenantId: string, keys: LlaveEntrada[],
    /** `[RE.49]` Tabla de donde leer las entradas (la temporal del listado). Default: la vista viva. */
    fuente = 'analytics.erp_goods_receipts',
  ): Promise<{ filas: Map<string, ExpedienteResumenFila>; conteos: ExpedienteConteos }> {
    const t0 = Date.now();
    const clave = tenantId + '|' + keys.map((k) => llave(k.sucursal, k.folio)).sort().join(',');
    const hit = this.cache.get(clave);
    if (hit && t0 - hit.at < GoodsReceiptExpedienteService.CACHE_MS) return { filas: hit.valor.filas, conteos: { ...hit.valor.conteos, ms: Date.now() - t0 } };
    const lote = await this.calcularLote(trx, tenantId, keys, fuente);
    const filas = new Map<string, ExpedienteResumenFila>();
    const porCubo: Record<ExpedienteCubo, number> = { auto: 0, revisar: 0, sin_cfdi_aun: 0, sin_documento: 0, fuera_de_alcance: 0 };
    const porHallazgo = Object.fromEntries(EXPEDIENTE_HALLAZGOS.map((h) => [h, 0])) as Record<ExpedienteHallazgo, number>;
    for (const [k, x] of lote) {
      filas.set(k, { cubo: x.veredicto.cubo, hallazgos: x.hallazgos, motivo: x.veredicto.motivos[0] ?? null, sat: x.sat, sat_sin_dato: x.satSinDato });
      porCubo[x.veredicto.cubo]++;
      for (const h of x.hallazgos) porHallazgo[h]++;
    }
    const valor = { filas, conteos: { por_cubo: porCubo, por_hallazgo: porHallazgo, ms: Date.now() - t0 } };
    if (this.cache.size > 50) this.cache.clear();
    this.cache.set(clave, { at: Date.now(), valor });
    return valor;
  }

  /**
   * El cálculo por lote. Pocas consultas en bloque; el motor puro corre por entrada en memoria.
   * Cada entrada ve SÓLO los CFDI de su ventana (±60 días de su fecha) más los que la nombran por
   * UUID o por asignación confirmada — exactamente lo mismo que vería sola.
   */
  async calcularLote(
    trx: Knex.Transaction, tenantId: string, keys: LlaveEntrada[],
    /**
     * `[RE.49]` De dónde salen las entradas. El listado pasa su tabla temporal (ya trae el universo):
     * pedirlas a la vista otra vez costaba ~1.2 s (media en prod). El panel y `identificar` usan la vista.
     */
    fuente = 'analytics.erp_goods_receipts',
  ): Promise<Map<string, ExpedienteCalculado>> {
    const out = new Map<string, ExpedienteCalculado>();
    if (!keys.length) return out;
    const pares = keys.map((k) => [k.sucursal, k.folio]);
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

    // 1. Entradas
    const tieneRecepcion = await this.existeColumna(trx, 'analytics', 'erp_goods_receipts', 'fecha_recepcion');
    const entradas: EntradaFila[] = await enPares(trx(fuente)
      .where({ tenant_id: tenantId }), 'sucursal', 'folio', pares)
      .select(
        'sucursal', 'folio', 'proveedor_code', 'proveedor_nombre', 'proveedor_rfc', 'oc_folio',
        trx.raw(`to_char(receipt_date, 'YYYY-MM-DD') AS receipt_date`),
        trx.raw('monto::float8 AS monto'),
        trx.raw(tieneRecepcion ? `to_char(fecha_recepcion, 'YYYY-MM-DD') AS fecha_recepcion` : 'NULL::text AS fecha_recepcion'),
        trx.raw(tieneRecepcion ? 'fecha_recepcion_usuario' : 'NULL::text AS fecha_recepcion_usuario'));
    if (!entradas.length) return out;

    // 2. Quién es la empresa (receptor) y qué proveedores son internos
    const emisora = await trx('fiscal.issuer_config')
      .where({ tenant_id: tenantId, active: true }).orderBy('is_default', 'desc').first('rfc', 'regimen_fiscal');
    const receptorRfc: string | null = emisora?.rfc ?? null;
    const internos = await this.internos(trx, tenantId, entradas.map((e) => e.proveedor_code).filter((c): c is string => !!c));

    // 3. Documentos subidos: el último que no fue devuelto (si todos, el último) + todos los roles
    const proofs: (ProofFila & { created_at: string })[] = await enPares(trx('finance.goods_receipt_proofs'), 'sucursal', 'folio', pares)
      .orderBy('created_at', 'desc')
      .select('sucursal', 'folio', 'status', 'files', 'ocr_folio', 'ocr_rfc', 'ocr_status', 'created_at',
        trx.raw('ocr_monto::float8 AS ocr_monto'), trx.raw(`to_char(ocr_fecha, 'YYYY-MM-DD') AS ocr_fecha`),
        trx.raw('ocr_raw::text AS ocr_raw'));
    const porEntrada = new Map<string, (ProofFila & { created_at: string })[]>();
    for (const p of proofs) { const k = llave(p.sucursal, p.folio); (porEntrada.get(k) ?? porEntrada.set(k, []).get(k)!).push(p); }

    // 4. Asignaciones ya confirmadas por una persona
    const asignados = new Map<string, string>();
    if (await this.existeTabla(trx, 'fiscal', 'cfdi_assignments')) {
      const rows = await enPares(trx('fiscal.cfdi_assignments')
        .where({ tenant_id: tenantId, status: 'confirmed' }), 'sucursal', 'doc_folio', pares)
        .orderBy('created_at', 'asc')
        .select('sucursal', 'doc_folio', 'cfdi_id');
      for (const r of rows as { sucursal: string; doc_folio: string; cfdi_id: string }[]) asignados.set(llave(r.sucursal, r.doc_folio), r.cfdi_id);
    }
    // `[RE.86]` Las ligas COMPARTIDAS (con motivo): esa entrada es parte de una factura que comparte con otras. Su
    // papel ES la factura original (deja de pedir remisión) y se compara EN GRUPO: todas las entradas ligadas al
    // CFDI contra su total, con todas sus notas y devoluciones de Kepler.
    const compartidas = new Map<string, string>(); // llave de la entrada → motivo
    const grupos = new Map<string, string[]>();    // cfdi_id → llaves de TODAS sus entradas ligadas
    const montoDe = new Map<string, number>();     // llave → monto (también de las del grupo que no están en el lote)
    if (asignados.size && (await hayLigaCompartida(trx))) {
      const sh = await enPares(trx('fiscal.cfdi_assignments')
        .where({ tenant_id: tenantId, status: 'confirmed' }).whereNotNull('shared_reason'), 'sucursal', 'doc_folio', pares)
        .select('sucursal', 'doc_folio', 'cfdi_id', 'shared_reason') as Array<{ sucursal: string; doc_folio: string; cfdi_id: string; shared_reason: string }>;
      for (const r of sh) compartidas.set(llave(r.sucursal, r.doc_folio), r.shared_reason);
      const ids = [...new Set(sh.map((r) => r.cfdi_id))];
      if (ids.length) {
        const miembros = await trx('fiscal.cfdi_assignments')
          .where({ tenant_id: tenantId, status: 'confirmed' }).whereIn('cfdi_id', ids)
          .orderBy('created_at', 'asc').select('cfdi_id', 'sucursal', 'doc_folio') as Array<{ cfdi_id: string; sucursal: string; doc_folio: string }>;
        for (const m of miembros) (grupos.get(m.cfdi_id) ?? grupos.set(m.cfdi_id, []).get(m.cfdi_id)!).push(llave(m.sucursal, m.doc_folio));
        const fuera = miembros.filter((m) => !entradas.some((e) => llave(e.sucursal, e.folio) === llave(m.sucursal, m.doc_folio)));
        if (fuera.length) {
          const filas = await enPares(trx('analytics.erp_goods_receipts').where({ tenant_id: tenantId }), 'sucursal', 'folio',
            fuera.map((m) => [m.sucursal, m.doc_folio])).select('sucursal', 'folio', trx.raw('monto::float8 AS monto')) as Array<{ sucursal: string; folio: string; monto: number }>;
          for (const f of filas) montoDe.set(llave(f.sucursal, f.folio), Number(f.monto));
        }
      }
    }
    for (const e of entradas) montoDe.set(llave(e.sucursal, e.folio), Number(e.monto));

    // Prepara cada entrada: tipo de documento y lectura del papel
    interface Prep {
      e: EntradaFila; k: string; docTipo: ExpedienteDocTipo; lectura: ExpedienteLectura | null; interno: boolean; pivote: string | null;
      /** `[RE.101]` Qué dice la lectura del papel que es (`lecturaDice`, RE.101.1: `nada` si no reconoció nada): decide si lleva marca del SAT. */
      lecturaDice: LecturaDice;
      /** `[RE.101.1]` Lo que el lector reconoció en el papel, para decir por qué no lleva marca. */
      tipos: string[];
    }
    const preps: Prep[] = entradas.map((e) => {
      const k = llave(e.sucursal, e.folio);
      const ps = porEntrada.get(k) ?? [];
      const proof = ps.find((p) => p.status !== 'rechazado') ?? ps[0] ?? null;
      const roles = new Set<string>();
      for (const p of ps) {
        const files: { role?: string }[] = typeof p.files === 'string' ? JSON.parse(p.files || '[]') : (Array.isArray(p.files) ? p.files : []);
        for (const f of files) if (f?.role) roles.add(String(f.role));
      }
      // Sólo cuentan los documentos DEL PROVEEDOR: una orden de entrada o un vale son hojas nuestras.
      // `[RE.86]` Con liga compartida su documento ES la factura original, aunque no haya papel subido.
      const docTipo: ExpedienteDocTipo = roles.has('factura') || compartidas.has(k) ? 'factura' : roles.has('remision') ? 'remision' : 'ninguno';
      // `[RE.35.7]` Sello y firma viven en la lectura cruda (ocr_raw); las anteriores a RE.35.7 no los traen.
      const crudo = proof ? lecturaCruda(proof.ocr_raw) : null;
      const lectura = proof ? {
        // `[RE.95]` El UUID es el campo `uuid` de la lectura, no el primer UUID del texto: tras una segunda lectura que
        // corrige, el de la primera queda en `primera_lectura` y no debe volver a ser llave. Una lectura sin la clave
        // `uuid` (anterior a RE.35.7, o texto viejo) se busca en el texto, como antes.
        uuid: crudo && 'uuid' in crudo ? extraerUuid(typeof crudo['uuid'] === 'string' ? crudo['uuid'] : null) : extraerUuid(proof.ocr_raw),
        folio: proof.ocr_folio ?? null, rfc: proof.ocr_rfc ?? null,
        total: proof.ocr_monto ?? null, fecha: proof.ocr_fecha ?? null, ocr_status: proof.ocr_status ?? null,
        sello: typeof crudo?.['sello_recibido'] === 'boolean' ? crudo['sello_recibido'] as boolean : null,
        firma: typeof crudo?.['firma_recibido'] === 'boolean' ? crudo['firma_recibido'] as boolean : null,
        sello_evidencia: typeof crudo?.['sello_evidencia'] === 'string' ? crudo['sello_evidencia'] as string : null,
      } : null;
      const interno = (!!e.proveedor_rfc && !!receptorRfc && e.proveedor_rfc.trim().toUpperCase() === receptorRfc.toUpperCase())
        || (!!e.proveedor_code && internos.has(e.proveedor_code.trim()));
      const tipos = Array.isArray(crudo?.['documents_present'])
        ? (crudo['documents_present'] as unknown[]).map((d) => String((d as { type?: unknown } | null)?.type ?? ''))
        : [];
      return { e, k, docTipo, lectura, interno, pivote: e.receipt_date ?? lectura?.fecha ?? null, lecturaDice: lecturaDice(tipos, lectura?.uuid), tipos };
    });

    // 5. Candidatos CFDI de todas las facturas, en UNA consulta
    const facturas = preps.filter((p) => p.docTipo === 'factura' && !p.interno);
    let candidatos: CfdiFila[] = [];
    if (facturas.length) {
      const fechas = facturas.map((p) => p.pivote).filter((x): x is string => !!x).sort();
      const uuids = [...new Set(facturas.map((p) => p.lectura?.uuid).filter((x): x is string => !!x))];
      const ids = [...new Set(facturas.map((p) => asignados.get(p.k)).filter((x): x is string => !!x))];
      candidatos = await trx('fiscal.cfdis')
        .where({ tenant_id: tenantId, rol: 'recibidas', tipo_comprobante: 'I' })
        .andWhere((w) => {
          if (ids.length) w.orWhereIn('id', ids);
          // UUID y RFC están en mayúsculas en fiscal.cfdis (medido: 0 de 427,792 en minúsculas).
          if (uuids.length) w.orWhereIn('uuid', uuids);
          if (fechas.length) {
            w.orWhereRaw(`(fecha >= ?::date AND fecha < ?::date)`,
              [sumarDias(fechas[0], -VENTANA_BUSQUEDA), sumarDias(fechas[fechas.length - 1], VENTANA_BUSQUEDA + 1)]);
          }
          if (!ids.length && !uuids.length && !fechas.length) w.whereRaw('false');
        })
        .select(trx.raw(CFDI_COLS));
    }
    const vistos = candidatos.map((r) => ({ ...r, iva_trasladado: null, ieps_trasladado: null, ieps_por_cuota: false }));
    // Día numérico de cada CFDI, ordenado: la ventana de cada entrada sale por búsqueda binaria en vez
    // de convertir fechas miles de veces por entrada (medido: 2.9 s de 5 s en 447 entradas).
    const diaDe = (ymd: string | null) => (ymd ? Math.round(Date.parse(ymd.slice(0, 10)) / 864e5) : NaN);
    const porDia = vistos.map((c) => ({ c, d: diaDe(c.fecha) })).filter((x) => !Number.isNaN(x.d)).sort((a, b) => a.d - b.d);
    const desdeIdx = (d: number) => { let lo = 0, hi = porDia.length; while (lo < hi) { const m = (lo + hi) >> 1; if (porDia[m].d < d) lo = m + 1; else hi = m; } return lo; };
    const enVentana = (pivote: string | null): CfdiCandidato[] => {
      const d = diaDe(pivote); if (Number.isNaN(d)) return [];
      const out: CfdiCandidato[] = [];
      for (let i = desdeIdx(d - VENTANA_BUSQUEDA); i < porDia.length && porDia[i].d <= d + VENTANA_BUSQUEDA; i++) out.push(porDia[i].c);
      return out;
    };

    // 6. Ligar cada factura con los CFDI de SU ventana
    interface Liga { cfdi: CfdiCandidato | null; liga: ExpedienteLiga | null; ambiguos: number; enContpaqi?: boolean }
    const ligas = new Map<string, Liga>();
    /*
     * `[RE.50]` Lo que una factura ve FUERA de su ventana (su CFDI asignado o el de su UUID) se busca
     * por índice. Antes `vistos.filter(...)` recorría TODOS los candidatos por factura: medido en frío
     * contra prod el 2026-10-27, 532 ms de 2.2 s del paso (1,305 facturas × 5,403 candidatos). Mismo
     * resultado: los que coinciden por id o por UUID exacto, sin los que ya están en la ventana, en el
     * orden de `vistos`.
     */
    const ordenDe = new Map(vistos.map((c, i) => [c, i] as const));
    const porId = new Map<string, typeof vistos>();
    const porUuid = new Map<string, typeof vistos>();
    for (const c of vistos) {
      (porId.get(c.id) ?? porId.set(c.id, []).get(c.id)!).push(c);
      (porUuid.get(c.uuid) ?? porUuid.set(c.uuid, []).get(c.uuid)!).push(c);
    }
    /*
     * `[RE.50]` «¿el proveedor factura en ContPAQi?» depende sólo del proveedor y de su ventana, y la
     * ventana sólo del día pivote: se memoriza por (nombre, RFC, día) cuando la factura no trae CFDI de
     * fuera de su ventana. Medido: 456 ms del paso, la misma pregunta repetida por cada factura.
     */
    const memoContpaqi = new Map<string, boolean>();
    // `[RE.101.2]` La tercera llave: el RFC de ContPAQi del proveedor (sólo se lee si hay facturas que ligar).
    const rfcCtp = facturas.length ? await this.rfcsContpaqi(trx, facturas.map((p) => p.e)) : new Map<string, string>();
    // `[RE.50]` `ligarCfdi` recibe sólo los candidatos que alguna llave puede elegir (ver
    // `candidatosPosibles`): mismo resultado que con la ventana entera, sin recorrerla en cada filtro.
    const indice = indexarCandidatos(vistos);
    const diaDeCfdi = new Map(porDia.map((x) => [x.c as CfdiCandidato, x.d] as const));
    for (const p of facturas) {
      const asig = asignados.get(p.k) ?? null;
      const ventana = enVentana(p.pivote);
      const uuidLeido = p.lectura?.uuid;
      const cerca = new Set([...(asig ? porId.get(asig) ?? [] : []), ...(uuidLeido ? porUuid.get(uuidLeido) ?? [] : [])]);
      const extra = [...cerca].filter((c) => !ventana.includes(c)).sort((a, b) => ordenDe.get(a)! - ordenDe.get(b)!);
      const suyos = extra.length ? [...ventana, ...extra] : ventana;
      const d0 = diaDe(p.pivote);
      const deFuera = new Set<CfdiCandidato>(extra);
      const esSuyo = (c: CfdiCandidato) => {
        const d = diaDeCfdi.get(c);
        return (d !== undefined && !Number.isNaN(d0) && d >= d0 - VENTANA_BUSQUEDA && d <= d0 + VENTANA_BUSQUEDA) || deFuera.has(c);
      };
      const rfcContpaqi = rfcCtp.get(llave(p.e.sucursal, (p.e.proveedor_code ?? '').trim())) ?? null;
      const llaves = {
        uuidLeido: p.lectura?.uuid ?? null, folioLeido: p.lectura?.folio ?? null, rfcLeido: p.lectura?.rfc ?? null,
        totalLeido: p.lectura?.total ?? null, fechaLeida: p.lectura?.fecha ?? null,
        rfcKepler: p.e.proveedor_rfc ?? null, montoEntrada: Number(p.e.monto), fechaEntrada: p.e.receipt_date,
        asignadoId: asig,
        // `[RE.58]` Con la entrada a la mano, un UUID leído sólo liga a un emisor coherente con ella.
        nombreKepler: p.e.proveedor_nombre ?? null,
        rfcContpaqi,
      };
      const r = ligarCfdi(llaves, candidatosPosibles(llaves, suyos, indice, esSuyo, [...cerca]));
      // Sin CFDI: ¿el proveedor factura en ContPAQi? Si no, su papel se revisa como remisión.
      let enContpaqi: boolean | undefined;
      if (!r.cfdi) {
        const clave = extra.length ? null : `${p.e.proveedor_nombre ?? ''}\u0000${p.e.proveedor_rfc ?? ''}\u0000${rfcContpaqi ?? ''}\u0000${diaDe(p.pivote)}`;
        const hit = clave === null ? undefined : memoContpaqi.get(clave);
        enContpaqi = hit ?? proveedorEnContpaqi(p.e.proveedor_nombre ?? null, p.e.proveedor_rfc ?? null, suyos, rfcContpaqi);
        if (clave !== null && hit === undefined) memoContpaqi.set(clave, enContpaqi);
      }
      ligas.set(p.k, { ...r, enContpaqi });
    }

    // 7. RFC + importe: ¿hay otra entrada del proveedor con ese importe? (una consulta)
    const porPromover = facturas.filter((p) => { const l = ligas.get(p.k); return !!l?.cfdi && l.liga?.metodo === 'rfc_importe' && l.liga.candidatos === 1 && !!p.e.proveedor_code; });
    if (porPromover.length) {
      const codes = [...new Set(porPromover.map((p) => p.e.proveedor_code as string))];
      const fs = porPromover.map((p) => ligas.get(p.k)?.cfdi?.fecha).filter((x): x is string => !!x).sort();
      const q = trx('analytics.erp_goods_receipts').where({ tenant_id: tenantId }).whereNull('dup_of_folio').whereIn('proveedor_code', codes)
        .select('proveedor_code', trx.raw('monto::float8 AS monto'), trx.raw(`to_char(receipt_date, 'YYYY-MM-DD') AS receipt_date`));
      if (fs.length) q.whereBetween('receipt_date', [sumarDias(fs[0], -VENTANA_BUSQUEDA), sumarDias(fs[fs.length - 1], VENTANA_BUSQUEDA)]);
      const gem: GemelaFila[] = await q;
      for (const p of porPromover) {
        const l = ligas.get(p.k)!; const c = l.cfdi!;
        const n = gem.filter((g) => g.proveedor_code === p.e.proveedor_code && Math.abs(Number(g.monto) - c.total) <= 1
          && (!c.fecha || Math.abs(difDias(g.receipt_date, c.fecha)) <= VENTANA_BUSQUEDA)).length;
        l.liga = promoverRfcImporte(l.liga, n);
      }
    }

    // 8-9. Notas de crédito, historia del emisor y listas del SAT (una consulta cada una)
    const ligadas = facturas.filter((p) => !!ligas.get(p.k)?.cfdi);
    const emisores = [...new Set(ligadas.map((p) => ligas.get(p.k)!.cfdi!.emisor_rfc.toUpperCase()))];
    const fechasCfdi = ligadas.map((p) => ligas.get(p.k)!.cfdi!.fecha).filter((x): x is string => !!x).sort();
    let notas: NotaFila[] = [], historia: HistorialFila[] = [], listas: ListaSatFila[] = [];
    if (emisores.length && fechasCfdi.length) {
      const lo = fechasCfdi[0], hi = fechasCfdi[fechasCfdi.length - 1];
      // `[RE.62]` La llave nota → factura es `CfdiRelacionados` del XML (98% de las notas de 2026): la base
      // trae sólo ese trozo y `relacionadosDeXml` se queda con los bloques 01/03. Sin ventana superior: la
      // relación liga aunque la nota llegue tarde. Las canceladas no cuentan.
      // `[RE.63]` Para TODAS las facturas ligadas, no sólo las mayores: «¿la nota está en el CFDI y no en
      // Kepler?» se pregunta también de la factura que cuadra.
      const filas: { uuid: string; emisor_rfc: string; total: number | string; fecha: string | null; relaciones_xml: string | null }[] =
        await trx('fiscal.cfdis as n')
          .where({ 'n.tenant_id': tenantId, 'n.rol': 'recibidas', 'n.tipo_comprobante': 'E' })
          .whereIn('n.emisor_rfc', emisores)
          .whereRaw('n.fecha >= ?::date', [sumarDias(lo, -5)])
          .whereRaw(`COALESCE(n.estatus_sat, '') NOT ILIKE 'cancel%'`)
          .select('n.uuid', 'n.emisor_rfc', trx.raw('n.total::float8 AS total'), trx.raw(`to_char(n.fecha, 'YYYY-MM-DD') AS fecha`),
            trx.raw(NOTAS_TROZO_RELACIONES_SQL));
      notas = filas.map((n) => ({ uuid: n.uuid, emisor_rfc: n.emisor_rfc, total: Number(n.total), fecha: n.fecha,
        relacionados: relacionadosDeXml(n.relaciones_xml), trae_relacion: traeRelacion(n.relaciones_xml) }));
      // ⚠️ ~190 ms por emisor en la consulta suelta: el índice por RFC lo retiró 20260928210000.
      historia = await trx('fiscal.cfdis')
        .where({ tenant_id: tenantId, rol: 'recibidas', tipo_comprobante: 'I', receptor_uso_cfdi: 'G01' })
        .whereIn('emisor_rfc', emisores)
        .whereRaw('fecha >= ?::date AND fecha < ?::date', [sumarDias(lo, -HISTORIA_DIAS), hi])
        .select('id', 'emisor_rfc', trx.raw(`to_char(fecha, 'YYYY-MM-DD') AS fecha`), 'emisor_regimen', 'metodo_pago', 'emisor_nombre');
      if (await this.existeTabla(trx, 'fiscal', 'sat_list_rfcs')) {
        listas = await trx('fiscal.sat_list_rfcs').whereRaw('upper(rfc) = ANY(?)', [emisores]).select(trx.raw('upper(rfc) AS rfc'), 'lista', 'situacion');
      }
    }

    // 10. `[RE.64]` Las notas y devoluciones que KEPLER aplicó a cada entrada (`AJUSTES_KEPLER_SQL`: kdxf 55/40 →
    //     A·20 + las que nombran su entrada en c39, sin canceladas). Un solo primitivo para el hallazgo
    //     (operativo = entrega incompleta · comercial = descuento/apoyo), para el lado Kepler de RE.63 y para la
    //     columna Ajuste/Neto de la lista: si leyeran fuentes distintas, el panel y la columna contarían distinto.
    //     (Antes: `analytics.erp_purchase_adjustments`, ligado por c39, vacío en el 100 % de las X-D-55.)
    // `[RE.86]` También las entradas de un grupo de factura compartida que no están en el lote: sus notas cuentan.
    const enLote = new Set([...preps.map((p) => p.k), ...[...grupos.values()].flat()]);
    const ajustes = new Map<string, { operativo: number; comercial: number }>();
    const notasKepler = new Map<string, NotaKepler[]>();
    const filasKepler = (await trx.raw(AJUSTES_KEPLER_SQL)).rows as AjusteKeplerFila[];
    for (const r of filasKepler) {
      const k = llave(r.sucursal, r.folio);
      // `[RE.66]` El traslado del pago al CEDIS (blanqueo de la entrada de sucursal) no es rebaja: ni lado Kepler
      // ni hallazgo. Las notas de la copia del CEDIS ya llegan con la llave de la entrada original.
      if (!enLote.has(k) || r.grupo === 'traslado') continue;
      const aplicado = Number(r.aplicado);
      (notasKepler.get(k) ?? notasKepler.set(k, []).get(k)!)
        .push({ tipo: r.tipo, folio: r.nc_folio, aplicado, fecha: r.fecha, motivo: r.motivo });
      const a = ajustes.get(k) ?? ajustes.set(k, { operativo: 0, comercial: 0 }).get(k)!;
      if (r.grupo === 'operativo') a.operativo += aplicado;
      else if (r.grupo === 'comercial') a.comercial += aplicado;
    }
    const notasPorFactura = new Map<string, NotaRelacionada[]>();
    for (const n of notas) {
      for (const u of n.relacionados) {
        (notasPorFactura.get(u) ?? notasPorFactura.set(u, []).get(u)!)
          .push({ uuid: n.uuid, total: n.total, fecha: n.fecha, facturas: n.relacionados.length });
      }
    }

    // 10b. `[RE.93]` El descuento que cada proveedor toma al pagar, si alguien lo declaró en «Costo contra la OC».
    const descuentos = await this.descuentosAlPago(trx, tenantId, preps.map((p) => p.e.proveedor_code));

    // 11. El veredicto de cada entrada (motor puro)
    for (const p of preps) {
      const l = ligas.get(p.k);
      const cfdi = l?.cfdi ?? null;
      // `[RE.86]` Factura compartida: el grupo (todas las entradas ligadas al CFDI y sus notas de Kepler) es lo que
      // se compara contra el total. Una entrada sola contra la factura entera diría «no cuadra» por definición.
      const grupo = cfdi && compartidas.has(p.k) ? (grupos.get(cfdi.id) ?? []) : [];
      const enGrupo = grupo.length > 1;
      const montoCmp = enGrupo ? grupo.reduce((s, k) => s + (montoDe.get(k) ?? 0), 0) : Number(p.e.monto);
      const notasKeplerCmp = enGrupo ? grupo.flatMap((k) => notasKepler.get(k) ?? []) : (notasKepler.get(p.k) ?? []);
      let notasRelacionadas: NotaRelacionada[] = [];
      let notaSugerida: NotaCredito | null = null;
      let historial: HistorialEmisor | null = null;
      if (cfdi) {
        const dif = cfdi.total - montoCmp;
        // `[RE.62]` La llave primero (las notas cuyo CFDI relaciona ESTA factura); el importe sólo sugiere (y sólo
        // con factura mayor: `notaQueExplica` no sugiere nada con diferencia ≤ 0). `[RE.65]` Para TODA factura
        // ligada, no sólo la mayor: el cuadre en netos (R-v4) también mira la factura que cuadra en bruto.
        const sel = notasParaFactura(cfdi, dif, montoCmp, notas);
        notasRelacionadas = sel.relacionadas;
        notaSugerida = dif > 0 && !cuadra(dif, montoCmp) ? sel.sugerida : null;
        historial = { regimenes: {}, metodos: {}, nombres: {} };
        for (const h of historia) {
          if (h.emisor_rfc.toUpperCase() !== cfdi.emisor_rfc.toUpperCase() || h.id === cfdi.id) continue;
          if (cfdi.fecha && (h.fecha >= cfdi.fecha || difDias(cfdi.fecha, h.fecha) > HISTORIA_DIAS)) continue;
          if (h.emisor_regimen) historial.regimenes[h.emisor_regimen] = (historial.regimenes[h.emisor_regimen] ?? 0) + 1;
          if (h.metodo_pago) historial.metodos[h.metodo_pago] = (historial.metodos[h.metodo_pago] ?? 0) + 1;
          if (h.emisor_nombre) historial.nombres[h.emisor_nombre] = (historial.nombres[h.emisor_nombre] ?? 0) + 1;
        }
      }
      const v = veredictoExpediente({
        docTipo: p.docTipo,
        entrada: {
          monto: montoCmp, oc_folio: p.e.oc_folio ?? null,
          fecha_recepcion: p.e.fecha_recepcion ?? null, fecha_recepcion_usuario: p.e.fecha_recepcion_usuario ?? null,
          receipt_date: p.e.receipt_date ?? null, proveedor_nombre: p.e.proveedor_nombre ?? null, interno: p.interno,
        },
        cfdi, liga: l?.liga ?? null, ambiguos: l?.ambiguos ?? 0,
        totalLeido: p.lectura?.total ?? null,
        fechaDocumento: p.lectura?.fecha ?? p.e.receipt_date ?? null,
        historial,
        ctx: {
          receptorRfc, receptorRegimen: emisora?.regimen_fiscal ?? null,
          listasSat: cfdi ? listas.filter((x) => x.rfc === cfdi.emisor_rfc.toUpperCase()).map((x) => ({ lista: String(x.lista), situacion: x.situacion ?? null })) : [],
        },
        notasRelacionadas,
        notaSugerida,
        notasKepler: notasKeplerCmp,
        proveedorEnContpaqi: l?.enContpaqi,
        sello: p.lectura?.sello ?? null, firma: p.lectura?.firma ?? null, selloEvidencia: p.lectura?.sello_evidencia ?? null,
        descuentosAlPago: descuentos.get((p.e.proveedor_code ?? '').trim()) ?? [],
        hoy,
      });
      // `[RE.63]` Sin factura CFDI ligada el lado del SAT no se mide (`null`), no es «sin notas».
      const lados = notasLados(notasKeplerCmp, cfdi ? (notasPorFactura.get(cfdi.uuid.toUpperCase()) ?? []) : null,
        { factura: cfdi?.total ?? null, entrada: montoCmp });
      // `[RE.101]` Sólo la factura de un proveedor de fuera busca su CFDI (D4: la remisión no), y sin marcar «no está»
      // la que su lectura dice remisión (`marcaSatDelPapel`) ni la que no dice nada (RE.101.1). `sin_cfdi_aun` ES la
      // espera de ContPAQi: el motor la decide con `DIAS_ESPERA_CFDI` y aquí no se vuelve a calcular.
      const esFactura = p.docTipo === 'factura' && !p.interno;
      const sat = marcaSatDelPapel({
        esFactura, lecturaDice: p.lecturaDice,
        cfdi: !!cfdi, liga: l?.liga ?? null, ambiguos: l?.ambiguos ?? 0, enEspera: v.cubo === 'sin_cfdi_aun',
      });
      out.set(p.k, {
        entrada: p.e, docTipo: p.docTipo, lectura: p.lectura, cfdi, liga: l?.liga ?? null, veredicto: v, lados,
        compartida: compartidas.has(p.k)
          ? { motivo: compartidas.get(p.k) ?? null, entradas: grupo.map((k) => { const [s, f] = k.split('/'); return { sucursal: s, folio: f, monto: montoDe.get(k) ?? null }; }), monto_grupo: montoCmp }
          : null,
        hallazgos: hallazgosDe(v, ajustes.get(p.k) ?? { operativo: 0, comercial: 0 }, lados),
        sat,
        // `[RE.101.1]` Sin marca porque su lectura no muestra que sea factura: se dice por qué.
        satSinDato: satSinDatoDelPapel({ esFactura, dice: p.lecturaDice, sat, tipos: p.tipos, ocrStatus: p.lectura?.ocr_status ?? null }),
      });
    }
    return out;
  }

  /**
   * `[RE.35.3]` Entradas sin OC por sucursal y por quién las capturó en Kepler, en el periodo.
   * Sólo las sucursales que la persona puede ver (mismo alcance que la lista de entradas).
   */
  // ─────────────────────────── [RE.35.7] captura por lote: identificar ───────────────────────────
  /**
   * ¿De qué entrada es este papel? Primero su CFDI (con `ligarCfdi`, sólo con lo leído), luego las
   * entradas que cuadran con el total del CFDI (o lo leído) y cuyo proveedor es el emisor. Sólo
   * lectura: no guarda nada. El alcance por sucursal aplica (no se propone una entrada ajena).
   */
  async identificar(l: IdentificarLectura): Promise<IdentificacionEntrada> {
    const tenantId = this.tenantCtx.requireTenantId();
    const ymd = /^\d{4}-\d{2}-\d{2}/;
    const uuidRe = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
    const uuid = typeof l?.uuid === 'string' && uuidRe.test(l.uuid.trim().toUpperCase()) ? l.uuid.trim().toUpperCase() : null;
    const rfc = rfcBienFormado(l?.rfc) ? String(l.rfc).trim().toUpperCase() : null;
    const total = typeof l?.total === 'number' && isFinite(l.total) && l.total > 0 ? l.total : null;
    const fecha = typeof l?.fecha === 'string' && ymd.test(l.fecha) ? l.fecha.slice(0, 10) : null;
    const folio = typeof l?.folio === 'string' && l.folio.trim() ? l.folio.trim().slice(0, 60) : null;
    const nombreLeido = typeof l?.proveedor === 'string' ? l.proveedor.slice(0, 200) : null;
    const alcance = await this.scope.current();
    const visibles = this.scope.intersect(alcance, 'warehouse', null);

    return this.tk.run(async (trx) => {
      // 1. El CFDI, sólo con las llaves del papel.
      let cfdi: CfdiCandidato | null = null;
      let liga: ExpedienteLiga | null = null;
      // `[RE.101]` La marca del SAT del papel. `null` = no hubo con qué buscar (ni UUID, ni RFC, ni total).
      let sat: MarcaSat | null = null;
      if (uuid || rfc || total != null) {
        const filas = (await trx('fiscal.cfdis')
          .where({ tenant_id: tenantId, rol: 'recibidas', tipo_comprobante: 'I' })
          .andWhere((w) => {
            if (uuid) w.orWhere('uuid', uuid);
            if (rfc || total != null) {
              w.orWhere((v) => {
                if (fecha) v.whereRaw('(fecha >= ?::date AND fecha < ?::date)', [sumarDias(fecha, -VENTANA_BUSQUEDA), sumarDias(fecha, VENTANA_BUSQUEDA + 1)]);
                else v.whereRaw(`fecha >= current_date - 120`);
                v.andWhere((x) => {
                  if (rfc) x.orWhere('emisor_rfc', rfc);
                  if (total != null) x.orWhereRaw('abs(total - ?) <= 1', [total]);
                });
              });
            }
          })
          .select(trx.raw(CFDI_COLS))
          .limit(500)) as CfdiFila[];
        const cands: CfdiCandidato[] = filas.map((r) => ({ ...r, iva_trasladado: null, ieps_trasladado: null, ieps_por_cuota: false }));
        const r = ligarCfdi({
          uuidLeido: uuid, folioLeido: folio, rfcLeido: rfc, totalLeido: total, fechaLeida: fecha,
          rfcKepler: null, montoEntrada: Number.NaN, fechaEntrada: fecha, asignadoId: null,
        }, cands);
        cfdi = r.cfdi; liga = r.liga;
        // La espera es la del motor (`DIAS_ESPERA_CFDI` desde la fecha del papel). Sin fecha leída no se sabe cuánto
        // lleva: se dice que se espera, que es lo que pasa (se vuelve a buscar en cada lectura).
        const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
        const espera = fecha ? difDias(hoy, fecha) : null;
        sat = marcaSat({ cfdi: !!r.cfdi, liga: r.liga, ambiguos: r.ambiguos, enEspera: espera == null || espera <= DIAS_ESPERA_CFDI });
      }

      // 2. Las entradas que cuadran con el total del CFDI (o lo leído) y son de ese emisor.
      const totalObj = cfdi?.total ?? total;
      const rfcObj = cfdi?.emisor_rfc ?? rfc;
      const nombreObj = cfdi?.emisor_nombre ?? nombreLeido;
      const fechaObj = cfdi?.fecha ?? fecha;
      let candidatas: IdentificacionCandidata[] = [];
      if (totalObj != null) {
        const inicio = await this.inicioRecepcion(trx, tenantId);
        const dep = trx('finance.goods_receipt_proofs')
          .where({ tenant_id: tenantId }).whereNot('status', 'rechazado')
          .groupBy('sucursal', 'folio').select('sucursal', 'folio').count('* as n').as('d');
        const q = trx('analytics.erp_goods_receipts as c')
          .leftJoin(dep, (j) => { j.on('c.sucursal', 'd.sucursal').andOn('c.folio', 'd.folio'); })
          .where('c.tenant_id', tenantId).whereNull('c.dup_of_folio').where('c.monto', '>', 0)
          .whereRaw('abs(c.monto - ?) < ?', [totalObj, TOLERANCIA_ABS])
          .select('c.sucursal', 'c.folio', 'c.proveedor_code', 'c.proveedor_nombre', 'c.proveedor_rfc', 'c.oc_folio',
            trx.raw(`to_char(c.receipt_date, 'YYYY-MM-DD') AS receipt_date`), trx.raw('c.monto::float8 AS monto'),
            trx.raw('COALESCE(d.n, 0)::int AS deposits'))
          .limit(50);
        if (inicio) q.where('c.receipt_date', '>=', inicio);
        // La entrada se captura alrededor de la fecha de la factura: unos días antes (llegó antes de
        // facturarse) o hasta dos meses después (factura adelantada).
        if (fechaObj) q.whereBetween('c.receipt_date', [sumarDias(fechaObj, -15), sumarDias(fechaObj, VENTANA_BUSQUEDA)]);
        else q.whereRaw(`c.receipt_date >= current_date - 120`);
        if (visibles) { if (visibles.length) q.whereIn('c.sucursal', visibles); else q.whereRaw('false'); }
        const filas = (await q) as (EntradaParaIdentificar & { proveedor_code?: string | null })[];
        const rfcCmp = rfcBienFormado(rfcObj) ? rfcComparable(rfcObj) : null;
        // `[RE.101.2]` El RFC de ContPAQi sólo SUMA: si coincide, es el proveedor; si no, decide el de Kepler, como antes.
        const rfcCtp = rfcCmp ? await this.rfcsContpaqi(trx, filas) : new Map<string, string>();
        candidatas = filas
          .map(({ proveedor_code, ...e }) => {
            const monto = Number(e.monto);
            const diferencia = Math.round((totalObj - monto) * 100) / 100;
            const ctp = rfcCtp.get(llave(e.sucursal, (proveedor_code ?? '').trim()));
            const rfcEq = rfcCmp && ctp && rfcComparable(ctp) === rfcCmp ? true
              : rfcCmp && rfcBienFormado(e.proveedor_rfc) ? rfcComparable(e.proveedor_rfc) === rfcCmp : null;
            const nom = parecidoNombre(nombreObj, e.proveedor_nombre);
            // El RFC de Kepler falta o está mal en ~60%: el nombre también confirma. Sólo se descarta
            // cuando las dos señales dicen que es OTRO proveedor.
            const proveedor_ok = rfcEq === true || (nom != null && nom >= UMBRAL_NOMBRE_CONTPAQI) ? true
              : (rfcEq === false && (nom == null || nom < 0.3)) || (rfcEq == null && nom != null && nom < 0.3) ? false
              : null;
            return { ...e, monto, diferencia, proveedor_ok, deposits: Number(e.deposits) || 0 };
          })
          // Sólo donde se puede ESCRIBIR: proponer una entrada de una sucursal que sólo se ve terminaría
          // en un 403 al guardar.
          .filter((c) => cuadra(c.diferencia, c.monto) && c.proveedor_ok !== false && this.scope.canWrite(alcance, 'warehouse', c.sucursal))
          .sort((a, b) => a.deposits - b.deposits || Math.abs(a.diferencia) - Math.abs(b.diferencia));
      }

      /**
       * `[RE.43.1]` Si NINGUNA cuadra por importe, se busca por el folio del PROVEEDOR, que Kepler
       * guarda en `referencia` (y a veces sólo su cola). Es el mismo criterio que `matchByOcr`
       * (`emparejar-papel.ts`): el importe puede no cuadrar justamente porque el OCR lo leyó mal
       * (`22.50` por `22,500`). Lo hallado así sale con `importe_ok: false` y nunca «listo».
       * Sólo donde la persona puede CAPTURAR.
       */
      const nucleo = folioNucleo(folio);
      if (!candidatas.length && nucleo && llaveDelFolio('factura', folio) === 'proveedor') {
        const inicio = await this.inicioRecepcion(trx, tenantId);
        const porRef = async (where: string, b: string[]): Promise<(EntradaParaIdentificar & { proveedor_code?: string | null })[]> => {
          const q = trx('analytics.erp_goods_receipts as c')
            .where('c.tenant_id', tenantId).whereNull('c.dup_of_folio')
            .whereRaw(where, b)
            .select('c.sucursal', 'c.folio', 'c.proveedor_code', 'c.proveedor_nombre', 'c.proveedor_rfc', 'c.oc_folio',
              trx.raw(`to_char(c.receipt_date, 'YYYY-MM-DD') AS receipt_date`), trx.raw('c.monto::float8 AS monto'),
              trx.raw(`(SELECT count(*)::int FROM finance.goods_receipt_proofs p WHERE p.tenant_id = c.tenant_id
                         AND p.sucursal = c.sucursal AND p.folio = c.folio AND p.status <> 'rechazado') AS deposits`))
            .limit(50);
          if (inicio) q.where('c.receipt_date', '>=', inicio);
          if (visibles) { if (visibles.length) q.whereIn('c.sucursal', visibles); else q.whereRaw('false'); }
          return (await q) as (EntradaParaIdentificar & { proveedor_code?: string | null })[];
        };
        let filas = await porRef(`${sqlNucleoReferencia('c.referencia')} = ?`, [nucleo]);
        if (!filas.length) filas = await porRef(sqlSufijoReferencia('c.referencia'), [nucleo, nucleo]);
        const emisora = await trx('fiscal.issuer_config')
          .where({ tenant_id: tenantId, active: true }).orderBy('is_default', 'desc').first('rfc');
        const rfcCtp = rfcBienFormado(rfcObj) ? await this.rfcsContpaqi(trx, filas) : new Map<string, string>();
        candidatas = ordenarCandidatas(
          filas.filter((e) => this.scope.canWrite(alcance, 'warehouse', e.sucursal))
            .map(({ proveedor_code, ...e }) => ({ ...e, proveedor_rfc_contpaqi: rfcCtp.get(llave(e.sucursal, (proveedor_code ?? '').trim())) ?? null })),
          { rfc: rfcObj, proveedor: nombreObj, fecha: fechaObj, total: totalObj }, emisora?.rfc ?? null,
        ).map((e) => {
          const monto = Number(e.monto);
          const diferencia = totalObj != null ? Math.round((totalObj - monto) * 100) / 100 : 0;
          return {
            sucursal: e.sucursal, folio: e.folio, receipt_date: e.receipt_date, proveedor_nombre: e.proveedor_nombre,
            proveedor_rfc: e.proveedor_rfc, oc_folio: e.oc_folio, monto, diferencia,
            proveedor_ok: e.proveedor_ok, deposits: Number(e.deposits) || 0,
            importe_ok: totalObj != null && cuadra(diferencia, monto),
          };
        });
      }

      const c = clasificarIdentificacion({
        hayLectura: !!uuid || total != null || !!cfdi, cfdi: !!cfdi, liga,
        sello: l?.sello, firma: l?.firma, candidatas, fechaDocumento: fechaObj,
      });
      return {
        cfdi: cfdi ? { uuid: cfdi.uuid, emisor_rfc: cfdi.emisor_rfc, emisor_nombre: cfdi.emisor_nombre, folio: cfdi.folio, total: cfdi.total, fecha: cfdi.fecha } : null,
        liga, candidatas, confianza: c.confianza, propuesta: c.propuesta, motivos: c.motivos, sat,
      };
    });
  }

  /** Arranque del proceso de recepción (`finance.receipt_settings`): no se liga a histórico previo. */
  private async inicioRecepcion(trx: Knex.Transaction, tenantId: string): Promise<string | null> {
    if (!(await this.existeTabla(trx, 'finance', 'receipt_settings'))) return null;
    const row = (await trx('finance.receipt_settings').where({ tenant_id: tenantId })
      .first(trx.raw(`to_char(reception_start, 'YYYY-MM-DD') AS inicio`))) as { inicio: string | null } | undefined;
    return row?.inicio ?? null;
  }

  async sinOc(desde?: string, hasta?: string): Promise<EntradasSinOcResumen> {
    const tenantId = this.tenantCtx.requireTenantId();
    const ymd = /^\d{4}-\d{2}-\d{2}$/;
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
    const h = hasta && ymd.test(hasta) ? hasta : hoy;
    const d = desde && ymd.test(desde) ? desde : new Date(Date.parse(h) - 29 * 864e5).toISOString().slice(0, 10);
    if (d > h) throw new BadRequestException('La fecha inicial es posterior a la final.');
    const alcance = await this.scope.current();
    const visibles = this.scope.intersect(alcance, 'warehouse', null);
    return this.tk.run(async (trx) => {
      const tieneUsuario = await this.existeColumna(trx, 'analytics', 'erp_goods_receipts', 'fecha_recepcion_usuario');
      const q = trx('analytics.erp_goods_receipts')
        .where({ tenant_id: tenantId })
        .whereNull('dup_of_folio')
        .where('monto', '>', 0)
        .whereBetween('receipt_date', [d, h])
        .groupBy('sucursal', 'usuario')
        .select('sucursal',
          trx.raw(tieneUsuario ? 'fecha_recepcion_usuario AS usuario' : 'NULL::text AS usuario'),
          trx.raw('count(*)::int AS entradas'),
          trx.raw(`count(*) FILTER (WHERE nullif(btrim(oc_folio), '') IS NULL)::int AS sin_oc`),
          trx.raw(`COALESCE(sum(monto) FILTER (WHERE nullif(btrim(oc_folio), '') IS NULL), 0)::float8 AS monto_sin_oc`))
        .orderBy([{ column: 'sin_oc', order: 'desc' }, { column: 'sucursal' }]);
      if (visibles) q.whereIn('sucursal', visibles);
      const filas = (await q) as EntradasSinOcFila[];
      return {
        desde: d, hasta: h,
        filas: filas.filter((f) => f.sin_oc > 0),
        total_entradas: filas.reduce((s, f) => s + f.entradas, 0),
        total_sin_oc: filas.reduce((s, f) => s + f.sin_oc, 0),
        monto_sin_oc: filas.reduce((s, f) => s + Number(f.monto_sin_oc), 0),
      };
    });
  }

  /**
   * `[RE.101.2]` El RFC con que ContPAQi tiene dado de alta a cada proveedor, por `sucursal/código` de Kepler. Sólo
   * cuando `analytics.v_supplier_rfc` lo resolvió por nombre (`fuente = 'nombre'`): es el RFC con que factura, y el
   * de Kepler está mal escrito, falta o es otro en cientos de fichas (medido en prod el 2026-12-13). Se usa como
   * TERCERA llave, sumada a la leída y a la de Kepler, nunca en su lugar. Sin la vista (una base sin ContPAQi) no
   * hay tercera llave y el motor queda como antes. Costo medido en prod: ~160 ms la página, ~210 ms el lote entero.
   */
  private async rfcsContpaqi(trx: Knex.Transaction, filas: { sucursal: string; proveedor_code?: string | null }[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const codes = [...new Set(filas.map((f) => (f.proveedor_code ?? '').trim()).filter(Boolean))];
    if (!codes.length || !(await this.existeTabla(trx, 'analytics', 'v_supplier_rfc'))) return out;
    const rows = (await trx.raw(
      `SELECT sucursal, btrim(proveedor_code) AS code, rfc FROM analytics.v_supplier_rfc
        WHERE fuente = 'nombre' AND rfc IS NOT NULL AND btrim(proveedor_code) = ANY(?::text[])
        ORDER BY sucursal, btrim(proveedor_code), rfc`, [codes])).rows as { sucursal: string; code: string; rfc: string }[];
    for (const r of rows) { const k = llave(r.sucursal, r.code); if (!out.has(k)) out.set(k, r.rfc); }
    return out;
  }

  /** Códigos de proveedor marcados como internos en el catálogo (\`is_internal\`, RE.30). */
  private async internos(trx: Knex.Transaction, tenantId: string, codes: string[]): Promise<Set<string>> {
    const set = new Set<string>();
    if (!codes.length || !(await this.existeColumna(trx, 'catalog', 'suppliers', 'is_internal'))) return set;
    const rows = await trx('catalog.suppliers')
      .where({ tenant_id: tenantId, is_internal: true })
      .whereNull('deleted_at')
      .whereRaw('btrim(code) = ANY(?)', [[...new Set(codes.map((c) => c.trim()))]])
      .select(trx.raw('btrim(code) AS code'));
    for (const r of rows as { code: string }[]) set.add(r.code);
    return set;
  }

  /**
   * Los impuestos del CFDI elegido. ContPAQi los manda ya resumidos (`iva_trasladado`,
   * `ieps_trasladado`) más el detalle `traslados[]`; la descarga masiva sólo el detalle. Se lee el
   * resumen si está y si no se suma el detalle por clave de impuesto (002 IVA, 003 IEPS).
   */
  private async impuestos(trx: Knex.Transaction, tenantId: string, id: string) {
    const row = await trx('fiscal.cfdis').where({ tenant_id: tenantId, id }).first('impuestos');
    let imp: ImpuestosCfdi | null = row?.impuestos ?? null;
    if (typeof imp === 'string') { try { imp = JSON.parse(imp) as ImpuestosCfdi; } catch { imp = null; } }
    const traslados: TrasladoCfdi[] = Array.isArray(imp?.traslados) ? imp.traslados : [];
    const suma = (clave: string) => traslados
      .filter((t) => String(t.impuesto) === clave)
      .reduce((s, t) => s + Number(t.importe || 0), 0);
    const iva = imp?.iva_trasladado != null ? Number(imp.iva_trasladado) : (traslados.length ? suma('002') : null);
    const ieps = imp?.ieps_trasladado != null ? Number(imp.ieps_trasladado) : (traslados.length ? suma('003') : null);
    const porCuota = traslados.some((t) => String(t.impuesto) === '003' && /cuota/i.test(String(t.tipo_factor || '')));
    return { iva_trasladado: iva, ieps_trasladado: ieps, ieps_por_cuota: porCuota };
  }

  /**
   * `[RE.93]` Los descuentos al pago declarados en «Costo contra la OC» (decisión viva `payment_discount`), por
   * proveedor. La consulta es la de `leerDescuentosAlPago` (`libs/commercial`, que esta librería no importa) y la regla
   * es la misma función del contrato (`descuentosDeclarados`). Sin la tabla (una base sin `[PQ.157]`), ninguno: el
   * expediente sigue como antes.
   */
  private async descuentosAlPago(trx: Knex.Transaction, tenantId: string, codes: (string | null | undefined)[]): Promise<Map<string, DescuentoAlPago[]>> {
    const out = new Map<string, DescuentoAlPago[]>();
    const codigos = [...new Set(codes.map((c) => (c ?? '').trim()).filter(Boolean))];
    if (!codigos.length || !(await this.existeTabla(trx, 'commercial', 'application_cost_decisions'))) return out;
    const { rows } = await trx.raw(
      `SELECT d.supplier_code, d.decision, d.superseded_at, d.applied_price::float8 AS applied_price, d.oc_price::float8 AS oc_price,
              d.reason, d.created_by, to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
              d.sucursal, d.folio
         FROM commercial.application_cost_decisions d
        WHERE d.tenant_id = ? AND d.superseded_at IS NULL AND d.decision = 'payment_discount' AND d.supplier_code = ANY(?)`,
      [tenantId, codigos]);
    for (const d of descuentosDeclarados(rows as DecisionDescuentoFila[])) {
      (out.get(d.supplier_code) ?? out.set(d.supplier_code, []).get(d.supplier_code)!).push(d);
    }
    return out;
  }

  private async existeTabla(trx: Knex.Transaction, schema: string, table: string): Promise<boolean> {
    const k = `t:${schema}.${table}`;
    if (this.existe.has(k)) return true;
    const { rows } = await trx.raw('SELECT to_regclass(?) IS NOT NULL AS ok', [`${schema}.${table}`]);
    if (rows[0]?.ok) this.existe.add(k);
    return !!rows[0]?.ok;
  }

  private async existeColumna(trx: Knex.Transaction, schema: string, table: string, col: string): Promise<boolean> {
    const k = `c:${schema}.${table}.${col}`;
    if (this.existe.has(k)) return true;
    const { rows } = await trx.raw(
      `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(?) AND attname = ? AND NOT attisdropped) AS ok`,
      [`${schema}.${table}`, col]);
    if (rows[0]?.ok) this.existe.add(k);
    return !!rows[0]?.ok;
  }
}
