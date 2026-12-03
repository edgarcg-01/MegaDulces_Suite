import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AnthropicService } from './anthropic.service';
import { todayMx } from '../date/mx-date';

/**
 * Campos de cabecera extraídos de un ticket de ruta (cierre de ruta).
 * `total`/`liters` numéricos o null; el resto string o null según el tipo.
 */
export interface RouteTicketFields {
  route_code: string | null;
  ticket_date: string | null; // ISO YYYY-MM-DD
  ticket_time: string | null; // hora impresa HH:MM (24h), wall-clock. null si no se ve.
  total: number | null;
  corte_number: string | null; // solo venta
  reference: string | null; // solo combustible
  liters: number | null; // solo combustible
  folio: string | null; // solo carga — identificador del ticket (ej. "T153142782")
}

/**
 * Fase CC — Campos extraídos de una FICHA/COMPROBANTE DE DEPÓSITO o transferencia
 * bancaria (para adjuntar a un cobro de Kepler). Todos null si no se ven o la
 * imagen/PDF es ilegible.
 */
export interface DepositSlipFields {
  monto: number | null;
  fecha: string | null; // ISO YYYY-MM-DD
  banco: string | null; // banco receptor (o emisor en transferencia)
  cuenta_dest: string | null; // últimos 4 / CLABE de la cuenta destino
  referencia: string | null; // clave de rastreo SPEI / folio de operación / autorización
  ordenante: string | null; // quién deposita/ordena, si aparece
  metodo: string | null; // efectivo|transferencia_spei|cheque|tarjeta|deposito_ventanilla
}

/**
 * Fase CC (extensión) — Campos extraídos de una REMISIÓN o FACTURA de proveedor
 * (para adjuntar a una orden de entrada de Kepler). Todos null si no se ven o el
 * documento es ilegible.
 */
/**
 * RE.pkt.1 — Un documento detectado dentro del paquete, ANCLADO A EVIDENCIA:
 * qué tipo, en qué página del PDF, y una prueba corta (folio/título) para que el
 * capturista pueda auditar que el OCR "sí lo vio" (no es caja negra). `page` = 1-based;
 * null si es imagen suelta o no se distingue.
 */
export interface DocPresence {
  type: string;              // aplica_orden_entrada|factura|remision|ticket|orden_recepcion|vale|otro
  page: number | null;       // página 1-based donde aparece (null si imagen suelta)
  evidence: string | null;   // prueba corta: folio, título o texto que lo identifica
}

/**
 * RE.11.0 — Un RENGLÓN de la remisión/factura, tal cual lo escribe el proveedor.
 * Es la materia prima de la conciliación por línea (remisión ↔ líneas Kepler): la
 * `descripcion` + `cantidad` + `unidad` empatan contra el SKU interno que ya registró
 * Kepler, y el resultado se aprende en `commercial.supplier_item_aliases`.
 */
export interface RemisionLine {
  descripcion: string | null;    // descripción del producto tal cual en la remisión
  cantidad: number | null;       // cantidad facturada
  unidad: string | null;         // unidad impresa (CJA/CAJA/PZA/PIEZA/PAQ/KG/DISPLAY…)
  sku_proveedor: string | null;  // código/clave interna del proveedor, si aparece
  codigo_barras: string | null;  // EAN/código de barras del renglón, si viene impreso
  precio_unitario: number | null;
  importe: number | null;        // importe del renglón (cantidad × precio unitario)
}

export interface RemisionFields {
  folio: string | null; // número de remisión/factura del proveedor
  fecha: string | null; // ISO YYYY-MM-DD
  proveedor: string | null; // razón social del EMISOR (quien vende / entrega)
  rfc: string | null; // RFC del emisor
  subtotal: number | null;
  iva: number | null;
  total: number | null; // importe total de la remisión/factura
  // RE (#4/pkt.1) — documentos que aparecen en ESTE archivo (packet-aware, con evidencia):
  // un PDF combinado puede traer varios. Alimenta el checklist de completitud por fuente
  // (Kepler/Wincaja) y muestra la página+prueba de cada uno para que sea verificable.
  documents_present: DocPresence[];
  // RE.11.0 — renglones extraídos del documento fiscal principal (para conciliación por línea).
  lines: RemisionLine[];
  /**
   * `[RE.35.7]` Folio fiscal (UUID del timbre) impreso en la factura. Es la llave que liga el papel
   * con su CFDI de ContPAQi. Opcional: lecturas anteriores no lo traen.
   */
  uuid?: string | null;
  /**
   * `[RE.35.7]` Lo que da valor al papel escaneado (Francisco, 2026-10-06): el SELLO de recibido y
   * la FIRMA de quien recibió. true = se ve; false = el documento se ve completo y no lo tiene;
   * null = no se distingue (ilegible, recortado) o lectura anterior a RE.35.7.
   */
  sello_recibido?: boolean | null;
  firma_recibido?: boolean | null;
  /** Lo que dice el sello (fecha, sucursal, leyenda), tal cual, máx ~60 caracteres. */
  sello_evidencia?: string | null;
}

/** Campos del documento "Gastos" de Kepler (XA1001) — auto-rellena la comprobación de gasto. */
export interface KeplerGastosFields {
  documento: string | null;      // folio completo "XA1001-0006569"
  folio: string | null;          // parte numérica del folio ("0006569")
  solicitante: string | null;    // campo "Solicita"
  proveedor_code: string | null; // código del proveedor ("GG015")
  proveedor: string | null;      // razón social del proveedor
  a_nombre_de: string | null;    // campo "A nombre de"
  autoriza: string | null;       // campo "Autoriza"
  departamento: string | null;   // código de departamento ("1-02-30-73")
  proyecto: string | null;       // código de proyecto ("2-73-26-02")
  cuenta: string | null;         // cuenta contable del renglón ("602-005")
  concepto: string | null;       // código de concepto del renglón ("290")
  descripcion: string | null;    // descripción del gasto
  moneda: string | null;         // "PESOS", etc.
  fecha: string | null;          // ISO YYYY-MM-DD (campo "Fecha")
  fecha_pago: string | null;     // ISO YYYY-MM-DD (campo "Fecha de pago")
  poliza: string | null;         // póliza contable ("D 21369")
  sucursal: string | null;       // "CEDIS", etc.
  comentarios: string | null;    // comentarios
  subtotal: number | null;       // SUB TOTAL
  iva: number | null;            // IVA
  ieps: number | null;           // IEPS
  otro_impuesto: number | null;  // OTRO IMPUESTO
  importe: number | null;        // IMPORTE (total del gasto)
  anticipos: number | null;      // ANTICIPOS
}

/**
 * Fase CC ext — Campos de un COMPROBANTE DE PAGO A PROVEEDOR (transferencia SPEI
 * saliente / cheque / anticipo). Semántica INVERSA al depósito: la empresa ORDENA
 * el pago a un proveedor. El `concepto` (ej. "F 451" o "F 906 907 908") es la llave
 * a la(s) factura(s) pagada(s). Todos null si no se ven / OCR sin key.
 */
export interface SupplierPaymentFields {
  monto: number | null;
  fecha: string | null; // ISO YYYY-MM-DD
  concepto: string | null; // "Concepto de pago" — folio(s) de factura ("F 451", "F 906 907 908")
  cuenta_origen: string | null; // cuenta de RETIRO (nuestra), número COMPLETO ([PC.7]: en BanBajío la cuenta vive en el centro)
  cuenta_destino: string | null; // cuenta/CLABE del proveedor, número COMPLETO
  beneficiario: string | null; // razón social del proveedor que recibe
  clave_rastreo: string | null; // clave de rastreo SPEI / folio de internet / autorización
  banco_destino: string | null; // banco receptor
  metodo: string | null; // transferencia_spei|cheque|anticipo
}

/**
 * GX.8 (validación por vision) — Campos de una FOTO/EVIDENCIA de gasto: ticket,
 * nota, recibo o comprobante que el colaborador entrega para comprobar un gasto.
 * Se usa para VALIDAR el monto contra el importe del gasto Kepler (XA1001). No es
 * un documento estructurado de la empresa — es lo que dio el comercio. Todos null
 * si es ilegible o no hay ANTHROPIC_API_KEY.
 */
export interface ExpenseReceiptFields {
  total: number | null;      // importe TOTAL pagado (lo principal a validar)
  subtotal: number | null;   // subtotal antes de impuestos, si se distingue
  iva: number | null;        // IVA, si se distingue
  fecha: string | null;      // ISO YYYY-MM-DD del ticket/recibo (nunca futura: `[PGP.122.13]`)
  /** `[PGP.122.13]` La fecha TAL CUAL está impresa (la copia el modelo; la convierte el código). `null` si no se ve. */
  fecha_impresa?: string | null;
  comercio: string | null;   // nombre del establecimiento / proveedor emisor
  rfc: string | null;        // RFC del emisor, si aparece
  folio: string | null;      // folio/ticket del comprobante, si aparece
  legible: boolean;          // false si la foto está borrosa/cortada/no es un comprobante
}

/**
 * `[PGP.122.19]` (DS65) — Lo que trae el DOCUMENTO DE PAGO DE UNA AUTORIDAD: el formato SIPARE del SUA, el acuse del SAT
 * con su línea de captura, la línea de captura de un impuesto estatal o municipal, la ficha del INFONAVIT o de FONACOT.
 * El modelo COPIA lo impreso (periodo y fecha); lo convierte y lo valida el código de quien lo use. Todo null y
 * `legible=false` si no se pudo leer, no es un documento de la autoridad o no hay ANTHROPIC_API_KEY.
 */
export interface TaxPaymentFormFields {
  autoridad: string | null;
  /** sat | imss | infonavit | fonacot | estatal | municipal | otro (lo valida quien lo usa). */
  tipo: string | null;
  /** El estado o el municipio, en un impuesto local. */
  entidad: string | null;
  periodo_impreso: string | null;
  importe_total: number | null;
  desglose: Array<{ concepto: string; importe: number }>;
  /** ISO `YYYY-MM-DD`, DÍA/MES como en México. Puede ser futura: es la fecha límite. */
  fecha_limite: string | null;
  fecha_limite_impresa: string | null;
  referencia: string | null;
  clabe: string | null;
  folio: string | null;
  registro: string | null;
  /** El documento trae más de un formato (p. ej. uno por establecimiento): se leyó el primero. */
  varios_formatos: boolean;
  /** Es el recibo o comprobante del banco (ya pagado), no el formato para pagar. */
  es_recibo_de_pago: boolean;
  legible: boolean;
  /** `[PGP.122.19]` El modelo no contestó (sin llave, falló o tardó de más): el documento NO se juzgó. */
  sin_respuesta?: boolean;
}

/**
 * Fase WMS-REC (auditor de recepción por caducidad, ADR-044) — Campos leídos de la
 * FOTO de la impresión de LOTE/CADUCIDAD en el empaque del producto. El OCR PROPONE;
 * el operador confirma y el motor de reglas decide el semáforo. Todos null si la
 * foto es ilegible o no hay ANTHROPIC_API_KEY (el operador teclea a mano).
 */
export interface ExpiryLabelFields {
  lot_code: string | null;   // lote impreso (ej. "L240815"), tal cual
  expiry_date: string | null; // ISO YYYY-MM-DD — caducidad. Si solo hay MM/AAAA, usar el último día del mes.
  confidence: number | null;  // 0..1 confianza del OCR en lo leído
}

/**
 * Wrapper de Anthropic Claude Haiku 4.5 — extracción estructurada de items
 * de producto desde texto crudo del colaborador.
 *
 * Input típico:
 *   "carlota fresa, mazapán rosa 12pz / pulparindo y vero mango chamoy"
 *
 * Output:
 *   [
 *     { raw: "carlota fresa", normalized: "carlota fresa" },
 *     { raw: "mazapán rosa 12pz", normalized: "mazapán rosa 12 piezas" },
 *     { raw: "pulparindo", normalized: "pulparindo" },
 *     { raw: "vero mango chamoy", normalized: "vero mango chamoy" }
 *   ]
 *
 * Usa Claude Haiku 4.5 con tool_use (function calling). Si el LLM falla
 * (timeout / 5xx / response inválido), cae a un splitter heurístico por
 * comas/líneas/barras — peor calidad pero el feature no muere.
 *
 * Vars necesarias en `.env`:
 *   - ANTHROPIC_API_KEY (required)
 */
/**
 * `[RE.58]` UUID que alguna vez fueron EJEMPLO en un prompt de este archivo. El modelo los copia cuando
 * no lee el del papel (22 entradas, 8-oct a 4-nov-2026), así que leído uno de éstos se descarta.
 */
export const UUIDS_DE_EJEMPLO: ReadonlySet<string> = new Set(['F32A11C2-0AE3-4DFF-9993-55E3690649E9']);

@Injectable()
export class LlmExtractorService implements OnModuleInit {
  private readonly logger = new Logger(LlmExtractorService.name);
  private readonly model = 'claude-haiku-4-5-20251001';
  private readonly apiKey = process.env.ANTHROPIC_API_KEY || '';
  private readonly timeoutMs = 15_000;

  constructor(private readonly anthropic: AnthropicService) {}

  onModuleInit(): void {
    if (!this.apiKey) {
      this.logger.warn(
        'ANTHROPIC_API_KEY no configurada. /products/match-ai degrada a fallback heurístico.',
      );
    } else {
      this.logger.log(`Claude Haiku habilitado (model=${this.model}).`);
    }
  }

  /**
   * Fase V — Extrae líneas de producto desde una FOTO de ticket de venta.
   * Usa Claude Haiku 4.5 vision (mismo modelo que el text extractor).
   *
   * @param imageBase64  Imagen en base64 puro (sin data:URL prefix).
   * @param mediaType    'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'.
   * @returns Items con `raw` (línea literal del ticket), `normalized` (nombre
   *          limpio para matchear contra catálogo) y `quantity` (default 1).
   *
   * Si la imagen es ilegible o no contiene productos, devuelve array vacío.
   */
  async extractFromTicketImage(
    imageBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
  ): Promise<{ raw: string; normalized: string; quantity: number }[]> {
    if (!this.apiKey) {
      this.logger.warn('Ticket OCR sin ANTHROPIC_API_KEY — devuelvo []');
      return [];
    }
    if (!imageBase64) return [];

    try {
      const items = await this.callClaudeVision(imageBase64, mediaType);
      return items;
    } catch (e: any) {
      this.logger.warn(`Claude vision ticket extract failed: ${e.message}`);
      return [];
    }
  }

  /**
   * "Cierre de ruta" — extrae los campos de CABECERA de un ticket de ruta
   * (venta/carga/combustible) desde la foto. NO desglosa productos: estos
   * tickets son documentos de control/totales. Reemplaza al OCR Mistral +
   * parsers regex de Automation_RD por una sola llamada Claude vision.
   *
   * @returns Campos parseados (null donde no aplica / no se detecta).
   */
  async extractRouteTicket(
    imageBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
    ticketType: 'venta' | 'carga' | 'combustible',
  ): Promise<RouteTicketFields> {
    const empty: RouteTicketFields = {
      route_code: null, ticket_date: null, ticket_time: null, total: null,
      corte_number: null, reference: null, liters: null, folio: null,
    };
    if (!this.apiKey) {
      this.logger.warn('Route ticket OCR sin ANTHROPIC_API_KEY — devuelvo campos vacíos');
      return empty;
    }
    if (!imageBase64) return empty;
    try {
      return await this.callClaudeVisionRouteTicket(imageBase64, mediaType, ticketType);
    } catch (e: any) {
      this.logger.warn(`Claude route-ticket extract failed: ${e.message}`);
      return empty;
    }
  }

  /**
   * Fase CC — Extrae los campos de una FICHA/COMPROBANTE DE DEPÓSITO o transferencia
   * bancaria (imagen O PDF) para adjuntarla a un cobro de Kepler. Soporta PDF nativo
   * (bloque `document`) e imagen (bloque `image`). Devuelve campos null si es ilegible
   * o no hay ANTHROPIC_API_KEY (el capturista teclea a mano).
   */
  async extractDepositSlip(
    fileBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf',
  ): Promise<DepositSlipFields> {
    const empty: DepositSlipFields = {
      monto: null, fecha: null, banco: null, cuenta_dest: null,
      referencia: null, ordenante: null, metodo: null,
    };
    if (!this.apiKey) {
      this.logger.warn('Deposit OCR sin ANTHROPIC_API_KEY — devuelvo campos vacíos');
      return empty;
    }
    if (!fileBase64) return empty;
    try {
      return await this.callClaudeVisionDeposit(fileBase64, mediaType);
    } catch (e: any) {
      this.logger.warn(`Claude deposit-slip extract failed: ${e.message}`);
      return empty;
    }
  }

  /**
   * Fase CC (extensión) — Extrae los campos de una REMISIÓN o FACTURA de proveedor
   * (imagen O PDF) para adjuntarla a una orden de entrada de Kepler. Soporta PDF
   * nativo (bloque `document`) e imagen (bloque `image`). Devuelve campos null si
   * es ilegible o no hay ANTHROPIC_API_KEY (el capturista teclea a mano).
   */
  async extractRemision(
    fileBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf',
  ): Promise<RemisionFields> {
    const empty: RemisionFields = {
      folio: null, fecha: null, proveedor: null, rfc: null,
      subtotal: null, iva: null, total: null, documents_present: [], lines: [],
    };
    if (!this.apiKey) {
      this.logger.warn('Remisión OCR sin ANTHROPIC_API_KEY — devuelvo campos vacíos');
      return empty;
    }
    if (!fileBase64) return empty;
    try {
      return await this.callClaudeVisionRemision(fileBase64, mediaType);
    } catch (e: any) {
      this.logger.warn(`Claude remisión extract failed: ${e.message}`);
      return empty;
    }
  }

  /**
   * Comprobación de gastos (GX.8) — Extrae los campos del documento "Gastos" de Kepler
   * (XA1001) para AUTO-RELLENAR la captura (folio, solicitante, proveedor, departamento,
   * importe, fecha, póliza). El doc es muy estructurado. Imagen o PDF. null si ilegible.
   */
  async extractKeplerGastos(
    fileBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf',
  ): Promise<KeplerGastosFields> {
    const empty: KeplerGastosFields = { documento: null, folio: null, solicitante: null, proveedor_code: null, proveedor: null, a_nombre_de: null, autoriza: null, departamento: null, proyecto: null, cuenta: null, concepto: null, descripcion: null, moneda: null, fecha: null, fecha_pago: null, poliza: null, sucursal: null, comentarios: null, subtotal: null, iva: null, ieps: null, otro_impuesto: null, importe: null, anticipos: null };
    if (!this.apiKey) { this.logger.warn('Gastos OCR sin ANTHROPIC_API_KEY — devuelvo vacío'); return empty; }
    if (!fileBase64) return empty;
    try {
      return await this.callClaudeVisionGastos(fileBase64, mediaType);
    } catch (e: any) {
      this.logger.warn(`Claude gastos extract failed: ${e.message}`);
      return empty;
    }
  }

  /**
   * GX.8 (validación por vision) — Lee una FOTO/EVIDENCIA de gasto (ticket, nota,
   * recibo) y extrae el monto para VALIDARLO contra el importe del gasto Kepler.
   * `legible=false` cuando la foto está borrosa/cortada o no parece un comprobante
   * (→ la comprobación queda "en revisión"). Imagen o PDF. null si ilegible/sin key.
   */
  async extractExpenseReceipt(
    fileBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf',
  ): Promise<ExpenseReceiptFields> {
    const empty: ExpenseReceiptFields = { total: null, subtotal: null, iva: null, fecha: null, comercio: null, rfc: null, folio: null, legible: false };
    if (!this.apiKey) { this.logger.warn('Receipt OCR sin ANTHROPIC_API_KEY — devuelvo vacío'); return empty; }
    if (!fileBase64) return empty;
    try {
      return await this.callClaudeVisionExpenseReceipt(fileBase64, mediaType);
    } catch (e: any) {
      this.logger.warn(`Claude expense-receipt extract failed: ${e.message}`);
      return empty;
    }
  }

  /**
   * `[PGP.122.19]` (DS65) — Lee el documento de pago de una autoridad (SUA, SAT, impuesto estatal o municipal, INFONAVIT,
   * FONACOT) para que Contabilidad pida el pago desde «Mis gastos» tecleando sólo la ponderación por departamento (DS66).
   * Degrada a `legible=false` sin key, ilegible o si falla: la persona captura a mano.
   */
  async extractTaxPaymentForm(
    fileBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf',
  ): Promise<TaxPaymentFormFields> {
    const empty: TaxPaymentFormFields = {
      autoridad: null, tipo: null, entidad: null, periodo_impreso: null, importe_total: null, desglose: [], fecha_limite: null,
      fecha_limite_impresa: null, referencia: null, clabe: null, folio: null, registro: null, varios_formatos: false,
      es_recibo_de_pago: false, legible: false, sin_respuesta: true,
    };
    if (!this.apiKey) { this.logger.warn('Lector de formatos de pago sin ANTHROPIC_API_KEY — devuelvo vacío'); return empty; }
    if (!fileBase64) return empty;
    try {
      return await this.callClaudeTaxPaymentForm(fileBase64, mediaType);
    } catch (e: unknown) {
      this.logger.warn(`Claude tax-payment-form extract failed: ${e instanceof Error ? e.message : String(e)}`);
      return empty;
    }
  }

  /**
   * Fase CC ext — Extrae los campos de un COMPROBANTE DE PAGO A PROVEEDOR
   * (transferencia SPEI saliente / cheque / anticipo, imagen o PDF nativo). A
   * diferencia de `extractDepositSlip` (entrada), aquí la empresa ORDENA el pago:
   * captura el `concepto` (folio de factura), la cuenta de RETIRO propia y el
   * beneficiario. Degrada a null sin key / ilegible.
   */
  async extractSupplierPayment(
    fileBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf',
  ): Promise<SupplierPaymentFields> {
    const empty: SupplierPaymentFields = {
      monto: null, fecha: null, concepto: null, cuenta_origen: null, cuenta_destino: null,
      beneficiario: null, clave_rastreo: null, banco_destino: null, metodo: null,
    };
    if (!this.apiKey) {
      this.logger.warn('Supplier-payment OCR sin ANTHROPIC_API_KEY — devuelvo campos vacíos');
      return empty;
    }
    if (!fileBase64) return empty;
    try {
      return await this.callClaudeVisionSupplierPayment(fileBase64, mediaType);
    } catch (e: any) {
      this.logger.warn(`Claude supplier-payment extract failed: ${e.message}`);
      return empty;
    }
  }

  /**
   * Fase WMS-REC (ADR-044) — Lee la FOTO de la impresión de LOTE/CADUCIDAD en el
   * empaque y devuelve {lot_code, expiry_date, confidence}. Es OCR de EVIDENCIA:
   * la foto sigue siendo la prueba primaria (se guarda aparte); esto solo la vuelve
   * dato estructurado que el operador confirma. Imagen o PDF. null si ilegible/sin key.
   */
  async extractExpiryLabel(
    fileBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf',
  ): Promise<ExpiryLabelFields> {
    const empty: ExpiryLabelFields = { lot_code: null, expiry_date: null, confidence: null };
    if (!this.apiKey) {
      this.logger.warn('Expiry-label OCR sin ANTHROPIC_API_KEY — devuelvo campos vacíos');
      return empty;
    }
    if (!fileBase64) return empty;
    try {
      return await this.callClaudeVisionExpiryLabel(fileBase64, mediaType);
    } catch (e: any) {
      this.logger.warn(`Claude expiry-label extract failed: ${e.message}`);
      return empty;
    }
  }

  private async callClaudeVisionExpiryLabel(
    fileBase64: string,
    mediaType: string,
  ): Promise<ExpiryLabelFields> {
    const fileBlock =
      mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 } }
        : { type: 'image', source: { type: 'base64', media_type: mediaType, data: fileBase64 } };

    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 300,
        toolChoice: { type: 'tool', name: 'extract_expiry_label' },
        tools: [
          {
            name: 'extract_expiry_label',
            description:
              'Lee la impresión de LOTE y FECHA DE CADUCIDAD en el empaque de un producto de consumo ' +
              '(dulce/botana). El texto suele venir como "LOTE: L240815  CAD: 15/08/2027", "V. 08/2027", ' +
              '"BEST BEFORE 2027-08-15", "CONSUMIR ANTES DE AGO 2027", impreso o grabado. NO inventes: si no ' +
              'se distingue, usa null y baja la confianza.',
            input_schema: {
              type: 'object',
              properties: {
                lot_code: { type: ['string', 'null'], description: 'Lote/batch impreso, tal cual (ej. "L240815"). null si no se ve.' },
                expiry_date: { type: ['string', 'null'], description: 'Caducidad en ISO YYYY-MM-DD. Convierte cualquier formato ("15/AGO/2027", "15-08-27" → "2027-08-15"). Si SOLO hay mes/año ("08/2027"), usa el ÚLTIMO día del mes ("2027-08-31"). null si no se ve.' },
                confidence: { type: ['number', 'null'], description: 'Confianza 0..1 de lo leído (0.96 muy claro, 0.5 borroso, <0.4 casi ilegible).' },
              },
              required: ['lot_code', 'expiry_date', 'confidence'],
            },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              fileBlock,
              { type: 'text', text: 'Esta es la foto de la impresión de lote/caducidad en el empaque de un producto recibido. Extrae el lote y la fecha de caducidad con la herramienta extract_expiry_label.' },
            ],
          },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: Record<string, unknown> }
      >;
    };

    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'extract_expiry_label',
    );
    if (!toolUse) throw new Error('Claude expiry-label no devolvió tool_use');

    const inp = toolUse.input || {};
    const PLACEHOLDERS = new Set(['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin dato']);
    const str = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : null;
    };
    const conf = typeof inp.confidence === 'number' && Number.isFinite(inp.confidence)
      ? Math.min(1, Math.max(0, inp.confidence))
      : null;
    return {
      lot_code: str(inp.lot_code),
      expiry_date: this.parseTicketDate(inp.expiry_date),
      confidence: conf,
    };
  }

  async extractProductItems(
    rawText: string,
  ): Promise<{ raw: string; normalized: string; quantity: number }[]> {
    const trimmed = rawText.trim();
    if (!trimmed) return [];

    if (!this.apiKey) {
      this.logger.warn('Fallback heurístico (sin ANTHROPIC_API_KEY)');
      return this.heuristicSplit(trimmed);
    }

    try {
      const items = await this.callClaude(trimmed);
      if (items.length === 0) return this.heuristicSplit(trimmed);
      return items;
    } catch (e: any) {
      this.logger.warn(
        `Claude extract failed (${e.message}). Fallback heurístico.`,
      );
      return this.heuristicSplit(trimmed);
    }
  }

  /**
   * Splitter heurístico — separa por saltos de línea, comas, barras y
   * conjunciones obvias ("y"). NO normaliza más allá de trim. Intenta
   * extraer un número líder ("30 mazapanes" → qty=30) o por defecto 1.
   * Solo se usa cuando Claude no responde o no hay key.
   */
  private heuristicSplit(
    text: string,
  ): { raw: string; normalized: string; quantity: number }[] {
    return text
      .split(/[\n,;/|]+|\s+y\s+/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .map((s) => {
        // Match líder: "30 mazapán", "30x mazapán", "30 pzas mazapán"
        const m = s.match(/^(\d+)\s*(?:x|pz|pzs|pza|pzas|piezas|unidades?)?\s+(.+)$/i);
        if (m) {
          const qty = parseInt(m[1], 10);
          const rest = m[2].trim();
          if (qty > 0 && rest) return { raw: s, normalized: rest, quantity: qty };
        }
        return { raw: s, normalized: s, quantity: 1 };
      });
  }

  private async callClaude(
    rawText: string,
  ): Promise<{ raw: string; normalized: string; quantity: number }[]> {
    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 1024,
        toolChoice: { type: 'tool', name: 'extract_products' },
        tools: [
            {
              name: 'extract_products',
              description:
                'Extrae cada producto mencionado en el texto como un item separado, junto con su cantidad. ' +
                'Normaliza abreviaciones (12pz → 12 piezas, gr → gramos), arregla typos obvios y ' +
                'mantiene el texto original en `raw`. ' +
                'Si el usuario menciona una cantidad explícita ("30 mazapanes", "necesito 50 pulparindos", "2 cajas de paleta payaso") ' +
                'extraela como `quantity` (entero). Si no especifica cantidad, usar 1. ' +
                'Si el texto no contiene productos, devuelve lista vacía.',
              input_schema: {
                type: 'object',
                properties: {
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        raw: {
                          type: 'string',
                          description: 'El fragmento exacto del texto original (sin el número de cantidad).',
                        },
                        normalized: {
                          type: 'string',
                          description:
                            'Versión normalizada del NOMBRE DEL PRODUCTO únicamente (sin la cantidad): lowercase, abreviaciones expandidas, espacios limpios.',
                        },
                        quantity: {
                          type: 'integer',
                          description: 'Cantidad de unidades pedidas. Default 1 si no se especifica. Mínimo 1.',
                          minimum: 1,
                        },
                      },
                      required: ['raw', 'normalized', 'quantity'],
                    },
                  },
                },
                required: ['items'],
              },
            },
          ],
        messages: [
          {
            role: 'user',
            content:
              'Texto del colaborador (lista de productos en una tienda):\n\n' +
              rawText +
              '\n\nExtrae cada producto como un item separado usando la herramienta extract_products.',
          },
        ],
      },
      { timeoutMs: this.timeoutMs },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: { items?: { raw: string; normalized: string; quantity?: number }[] } }
      >;
    };

    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'extract_products',
    );
    if (!toolUse) {
      throw new Error('Claude no devolvió tool_use con extract_products');
    }
    const items = toolUse.input.items ?? [];

    // Sanitize: cada item debe tener raw y normalized non-empty. quantity es
    // entero ≥ 1 (default 1 si Claude no la incluye o es inválida).
    return items
      .filter(
        (it) =>
          typeof it.raw === 'string' &&
          typeof it.normalized === 'string' &&
          it.raw.trim() &&
          it.normalized.trim(),
      )
      .map((it) => ({
        raw: it.raw.trim(),
        normalized: it.normalized.trim(),
        quantity: Number.isInteger(it.quantity) && (it.quantity as number) >= 1 ? (it.quantity as number) : 1,
      }));
  }

  /**
   * Variante vision del extractor. Recibe la imagen del ticket en base64 y le
   * pide a Claude Haiku que identifique las líneas de producto + cantidades.
   * Mismo tool_use schema que `callClaude` para que el output sea compatible
   * con `AiProductMatcherService.match()`.
   *
   * Timeout subido a 30s porque vision suele tardar 5-15s en tickets reales.
   */
  private async callClaudeVision(
    imageBase64: string,
    mediaType: string,
  ): Promise<{ raw: string; normalized: string; quantity: number }[]> {
    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 2048,
        toolChoice: { type: 'tool', name: 'extract_ticket_lines' },
        tools: [
            {
              name: 'extract_ticket_lines',
              description:
                'Extrae cada línea de PRODUCTO del ticket de venta de una tienda mexicana. ' +
                'Ignora: encabezado de tienda, RFC, dirección, totales, IVA, "GRACIAS POR SU COMPRA", ' +
                'forma de pago, cambio, fecha/hora, número de ticket/folio. ' +
                'Solo extrae líneas que sean PRODUCTOS REALES vendidos. ' +
                'Para cada línea: `raw` con el texto literal del ticket, `normalized` con el nombre ' +
                'del producto limpio (lowercase, sin códigos, sin precios, abreviaciones expandidas), ' +
                'y `quantity` como entero (default 1 si no es claro). ' +
                'Si el ticket está ilegible o no se distingue ningún producto, devuelve items vacíos.',
              input_schema: {
                type: 'object',
                properties: {
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        raw: { type: 'string', description: 'Línea literal tal como aparece en el ticket.' },
                        normalized: { type: 'string', description: 'Nombre del producto limpio para matchear con catálogo.' },
                        quantity: { type: 'integer', description: 'Cantidad. Default 1.', minimum: 1 },
                      },
                      required: ['raw', 'normalized', 'quantity'],
                    },
                  },
                },
                required: ['items'],
              },
            },
          ],
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: { type: 'base64', media_type: mediaType, data: imageBase64 },
              },
              {
                type: 'text',
                text:
                  'Esta es una foto de un ticket de venta de una tiendita mexicana. ' +
                  'Extrae cada línea de producto usando la herramienta extract_ticket_lines.',
              },
            ],
          },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: { items?: { raw: string; normalized: string; quantity?: number }[] } }
      >;
    };

    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'extract_ticket_lines',
    );
    if (!toolUse) throw new Error('Claude vision no devolvió tool_use');

    const items = toolUse.input.items ?? [];
    return items
      .filter(
        (it) =>
          typeof it.raw === 'string' &&
          typeof it.normalized === 'string' &&
          it.raw.trim() &&
          it.normalized.trim(),
      )
      .map((it) => ({
        raw: it.raw.trim(),
        normalized: it.normalized.trim(),
        quantity: Number.isInteger(it.quantity) && (it.quantity as number) >= 1 ? (it.quantity as number) : 1,
      }));
  }

  /**
   * HV.2 — Extrae PRODUCTOS VISIBLES desde una FOTO DE EXHIBIDOR (anaquel), para
   * pre-poblar la lista de la captura. Mismo shape que el ticket ({raw, normalized,
   * quantity}) → reusa matchExtractedItems sin cambios. `quantity` = estimado de
   * facings (cuántas piezas del mismo producto). Extracción de lo que se LEE en los
   * empaques; devuelve [] si es ilegible o no es un anaquel.
   *
   * OJO (gate HV.0): el reconocimiento foto→SKU en este catálogo (dulce a granel,
   * marcas = razones sociales) rinde ~24-29%. Por eso el resultado es SUGERENCIA a
   * confirmar, nunca marca definitiva.
   */
  async extractFromExhibitionImage(
    imageBase64: string,
    mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
  ): Promise<{
    products: { raw: string; normalized: string; quantity: number }[];
    emptySlots: string[];
  }> {
    if (!this.apiKey) {
      this.logger.error(
        '[exhibición] SIN ANTHROPIC_API_KEY — la identificación de productos NO puede correr. Setear ANTHROPIC_API_KEY en el entorno.',
      );
      return { products: [], emptySlots: [] };
    }
    if (!imageBase64) {
      this.logger.warn('[exhibición] imagen vacía — devuelvo vacío');
      return { products: [], emptySlots: [] };
    }
    try {
      const res = await this.callClaudeVisionExhibition(imageBase64, mediaType);
      this.logger.log(
        `[exhibición] Claude vision (${this.model}) devolvió ${res.products.length} producto(s) + ${res.emptySlots.length} espacio(s) vacío(s)`,
      );
      return res;
    } catch (e: any) {
      this.logger.error(`[exhibición] Claude vision FALLÓ: ${e?.message || e}`);
      return { products: [], emptySlots: [] };
    }
  }

  private async callClaudeVisionExhibition(
    imageBase64: string,
    mediaType: string,
  ): Promise<{
    products: { raw: string; normalized: string; quantity: number }[];
    emptySlots: string[];
  }> {
    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 2048,
        toolChoice: { type: 'tool', name: 'read_shelf_products' },
        tools: [
            {
              name: 'read_shelf_products',
              description:
                'Lee TODOS los productos VISIBLES en la foto de una exhibición/anaquel de dulces de una ' +
                'tienda mexicana. El surtido típico incluye: chocolates, chicles, gomitas, paletas, ' +
                'malvaviscos, tamarindos, cueritos, mazapán, obleas, cacahuates, botanas, caramelos macizos ' +
                'y dulce a granel. Un item por producto DISTINTO. ' +
                'Sé EXHAUSTIVO: lista cada producto que distingas, no solo los más grandes ni los del frente. ' +
                '\n\nMUY IMPORTANTE — el exhibidor tiene tiras/etiquetas amarillas de la DISTRIBUIDORA que ' +
                'dicen "Mega Dulces" / "De Los Altos": eso es la MARCA DE LA TIENDA, NO el nombre ni la marca ' +
                'del producto. NUNCA incluyas "Mega Dulces" ni "De Los Altos" en `raw` ni en `normalized`. ' +
                'Las etiquetas SÍ suelen nombrar el producto en el espacio (ej "Mazapán Grande", "Kisses", ' +
                '"Pulparindo", "Bon Bon", "Pelón Pelo Rico") — usa ESE nombre del producto, o la marca del ' +
                'empaque real (Snickers, Hershey\'s, Trident, Halls, Carlos V, Suizo de la Rosa). ' +
                '\n\nPara cada uno: `raw` = nombre del producto tal como se lee (SIN "Mega Dulces"); ' +
                'si NO hay marca legible (dulce a granel), describe el TIPO (ej "gomitas de oso", ' +
                '"tamarindo enchilado", "cacahuate japonés"). `normalized` = nombre limpio en minúsculas ' +
                'para matchear con catálogo (marca/tipo + variante, sin precios, códigos, ni "mega dulces"). ' +
                'NO confundas categorías: un chicle es chicle (no gomita), una paleta no es caramelo macizo. ' +
                '`quantity` = cuántas piezas/caras del MISMO producto se ven (entero, default 1). ' +
                'Reporta SOLO lo que REALMENTE se ve; no inventes ni completes de memoria. ' +
                'Si la imagen NO es un anaquel de productos (selfie, recibo, persona) o es totalmente ilegible, ' +
                'devuelve items vacíos.',
              input_schema: {
                type: 'object',
                properties: {
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        raw: { type: 'string', description: 'Texto leído del empaque (marca + producto).' },
                        normalized: { type: 'string', description: 'Nombre limpio para matchear con catálogo.' },
                        quantity: { type: 'integer', description: 'Facings/piezas del mismo producto. Default 1.', minimum: 1 },
                      },
                      required: ['raw', 'normalized', 'quantity'],
                    },
                  },
                  empty_slots: {
                    type: 'array',
                    description:
                      'ESPACIOS VACÍOS: cada charola/compartimento que tiene su ETIQUETA de anaquel (la tira ' +
                      'amarilla que nombra el producto, ej "Kisses", "Pulparindo", "Bon Bon") pero NO tiene ' +
                      'producto físico (o casi nada) en ese espacio = quiebre de stock. Pon el NOMBRE DEL ' +
                      'PRODUCTO que dice la etiqueta del espacio vacío. Solo incluye espacios claramente vacíos ' +
                      'con etiqueta legible; si dudas, no lo incluyas. Vacío si no ves ninguno.',
                    items: { type: 'string' },
                  },
                },
                required: ['items'],
              },
            },
          ],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
              {
                type: 'text',
                text:
                  'Esta es una foto de una exhibición de dulces en una tiendita mexicana (surtido de la ' +
                  'distribuidora Mega Dulces). (1) Lista TODOS los productos que se VEN —marca y tipo—, ' +
                  'incluyendo el dulce a granel sin marca (describilo por tipo). (2) Además, reporta en ' +
                  'empty_slots los ESPACIOS con etiqueta de anaquel pero SIN producto (quiebre de stock). ' +
                  'Sé exhaustivo. Usa la herramienta read_shelf_products.',
              },
            ],
          },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | {
            type: 'tool_use';
            name: string;
            input: {
              items?: { raw: string; normalized: string; quantity?: number }[];
              empty_slots?: string[];
            };
          }
      >;
    };
    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'read_shelf_products',
    );
    if (!toolUse) throw new Error('Claude vision no devolvió tool_use');
    const items = toolUse.input.items ?? [];
    const products = items
      .filter(
        (it) =>
          typeof it.raw === 'string' &&
          typeof it.normalized === 'string' &&
          it.raw.trim() &&
          it.normalized.trim(),
      )
      .map((it) => ({
        raw: it.raw.trim(),
        normalized: it.normalized.trim(),
        quantity: Number.isInteger(it.quantity) && (it.quantity as number) >= 1 ? (it.quantity as number) : 1,
      }));
    const emptySlots = Array.isArray(toolUse.input.empty_slots)
      ? toolUse.input.empty_slots
          .filter((s): s is string => typeof s === 'string' && !!s.trim())
          .map((s) => s.trim().slice(0, 80))
          .slice(0, 30)
      : [];
    return { products, emptySlots };
  }

  /**
   * Vision para tickets de ruta. Pide a Claude los campos de cabecera según el
   * tipo. `route_code` = el número que sigue a "RD" (ej. "12"). Fechas a ISO.
   */
  private async callClaudeVisionRouteTicket(
    imageBase64: string,
    mediaType: string,
    ticketType: 'venta' | 'carga' | 'combustible',
  ): Promise<RouteTicketFields> {
    // OJO route_code: algunos tickets nuevos imprimen "MOVIL:006" / "UNIDAD: 006"
    // — ese es el número de la CAMIONETA, NO la ruta. route_code SOLO sale de
    // "RD"/"Ruta N"; si únicamente hay MOVIL/UNIDAD, route_code va null (el
    // backend infiere la ruta del vendedor).
    const ROUTE_RULE =
      'route_code = el número de RUTA que aparece tras "RD" o "Ruta" (ej. "Ruta 28" → "28"). ' +
      'Si el ticket solo muestra "MOVIL:006" o "UNIDAD" (número de camioneta), eso NO es la ruta → route_code null. ';
    const perType: Record<typeof ticketType, string> = {
      venta:
        'Ticket de CORTE DE VENTA de una ruta. ' + ROUTE_RULE +
        'ticket_date. ticket_time (hora impresa). ' +
        'total = la VENTA NETA: el monto de la línea "Vtas tot - Dev (MN)" (ventas totales menos devoluciones). ' +
        'Si no está esa línea, usa "Total en caja" / "Total Disponible". Solo el número, sin símbolo ni comas. ' +
        'corte_number = el número de corte, que aparece tras "Folio de corte", "Numero de corte" o "Corte" (ej. "Folio de corte: 955" → "955"). ' +
        'reference y liters van null.',
      carga:
        'Ticket de CARGA de mercancía a un camión de ruta. ' + ROUTE_RULE +
        'ticket_date, ticket_time (hora impresa), total (valor total cargado), folio (el identificador que aparece tras "FOLIO:", ' +
        'ej. "T153142782" — cópialo TAL CUAL, incluye letras y números). corte_number, reference y liters van null.',
      combustible:
        'Ticket de COMBUSTIBLE/gasolina de una ruta. ' + ROUTE_RULE +
        'ticket_date, ticket_time (hora impresa), total (importe), liters (litros cargados), reference (folio/referencia del ticket). ' +
        'corte_number va null.',
    };

    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 512,
        toolChoice: { type: 'tool', name: 'extract_route_ticket' },
        tools: [
            {
              name: 'extract_route_ticket',
              description:
                'Extrae los campos de cabecera de un ticket de ruta. Usa null para cualquier campo ' +
                'que no aplique al tipo o que no se distinga en la imagen. Fechas siempre en formato ISO YYYY-MM-DD.',
              input_schema: {
                type: 'object',
                properties: {
                  route_code: { type: ['string', 'null'], description: 'Número de RUTA tras "RD" o "Ruta" (ej. "12"). El número tras "MOVIL:" o "UNIDAD" es la camioneta, NO la ruta — en ese caso null. null si no se ve.' },
                  ticket_date: { type: ['string', 'null'], description: 'Fecha del ticket en ISO YYYY-MM-DD. Acepta CUALQUIER formato visible y conviértelo ("23/jun/2026", "23/06/2026", "23 de junio de 2026" → "2026-06-23"). Si NO hay fecha visible, devuelve null — NUNCA inventes ni pongas "<UNKNOWN>".' },
                  ticket_time: { type: ['string', 'null'], description: 'Hora impresa en el ticket en formato 24h HH:MM (ej. "Hora: 03:33 p.m." → "15:33"). null si no se ve.' },
                  total: { type: ['number', 'null'], description: 'Monto total en pesos (sin símbolo ni comas). null si no se ve.' },
                  corte_number: { type: ['string', 'null'], description: 'Número de corte (solo venta). null en otros tipos.' },
                  reference: { type: ['string', 'null'], description: 'Folio/referencia (solo combustible). null en otros tipos.' },
                  liters: { type: ['number', 'null'], description: 'Litros (solo combustible). null en otros tipos.' },
                  folio: { type: ['string', 'null'], description: 'Folio identificador tras "FOLIO:" (solo carga), ej. "T153142782". Copiar tal cual. null en otros tipos.' },
                },
                required: ['route_code', 'ticket_date', 'ticket_time', 'total', 'corte_number', 'reference', 'liters', 'folio'],
              },
            },
        ],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
              { type: 'text', text: perType[ticketType] + ' Usa la herramienta extract_route_ticket.' },
            ],
          },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: Partial<RouteTicketFields> }
      >;
    };
    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'extract_route_ticket',
    );
    if (!toolUse) throw new Error('Claude route-ticket no devolvió tool_use');

    const inp = toolUse.input || {};
    const num = (v: unknown): number | null =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;
    // Placeholders que el LLM a veces devuelve cuando NO encuentra el dato → null.
    const PLACEHOLDERS = new Set(['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin fecha']);
    const str = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : null;
    };
    // Hora a HH:MM (24h). Acepta "15:33", "15:33:03", "3:33"; descarta basura.
    const time = (v: unknown): string | null => {
      const s = str(v);
      const m = s?.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
      if (!m) return null;
      const h = Math.min(Math.max(parseInt(m[1], 10), 0), 23);
      return `${String(h).padStart(2, '0')}:${m[2]}`;
    };
    return {
      route_code: str(inp.route_code),
      ticket_date: this.parseTicketDate(inp.ticket_date),
      ticket_time: time(inp.ticket_time),
      total: num(inp.total),
      corte_number: ticketType === 'venta' ? str(inp.corte_number) : null,
      reference: ticketType === 'combustible' ? str(inp.reference) : null,
      liters: ticketType === 'combustible' ? num(inp.liters) : null,
      folio: ticketType === 'carga' ? str((inp as any).folio) : null,
    };
  }

  /**
   * Vision/document para fichas de depósito. Arma bloque `document` (PDF nativo de
   * Claude, sin rasterizar) o `image` según el media type, y pide los campos por
   * tool_use. Reusa `parseTicketDate` para normalizar la fecha.
   */
  private async callClaudeVisionDeposit(
    fileBase64: string,
    mediaType: string,
  ): Promise<DepositSlipFields> {
    const fileBlock =
      mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 } }
        : { type: 'image', source: { type: 'base64', media_type: mediaType, data: fileBase64 } };

    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 512,
        toolChoice: { type: 'tool', name: 'extract_deposit' },
        tools: [
          {
            name: 'extract_deposit',
            description:
              'Extrae los datos de una ficha/comprobante de DEPÓSITO o TRANSFERENCIA bancaria de México ' +
              '(BBVA, Banamex, Banorte, Santander, HSBC, Banco del Bajío, BanCoppel; ficha de ventanilla, ' +
              'transferencia SPEI, o captura de app bancaria). Usa null para lo que no se distinga. NO inventes.',
            input_schema: {
              type: 'object',
              properties: {
                monto: { type: ['number', 'null'], description: 'Importe depositado/transferido en pesos (sin símbolo ni comas). El monto principal de la operación.' },
                fecha: { type: ['string', 'null'], description: 'Fecha de la operación en ISO YYYY-MM-DD. Convierte cualquier formato ("15/JUL/2026", "15-07-2026" → "2026-07-15"). null si no se ve.' },
                banco: { type: ['string', 'null'], description: 'Banco donde se depositó o banco receptor de la transferencia (ej. "BBVA", "Banorte", "Banco del Bajío"). null si no se ve.' },
                cuenta_destino: { type: ['string', 'null'], description: 'Cuenta/CLABE DESTINO a la que se depositó. Si es larga, los últimos 4 dígitos. null si no se ve.' },
                referencia: { type: ['string', 'null'], description: 'Clave de rastreo SPEI, folio de operación, número de autorización o referencia. Copiar tal cual (letras y números).' },
                ordenante: { type: ['string', 'null'], description: 'Nombre de quien deposita/ordena la transferencia, si aparece. null si no se ve.' },
                metodo: { type: ['string', 'null'], enum: ['efectivo', 'transferencia_spei', 'cheque', 'tarjeta', 'deposito_ventanilla', null], description: 'Tipo de operación según el comprobante.' },
              },
              required: ['monto', 'fecha', 'banco', 'cuenta_destino', 'referencia', 'ordenante', 'metodo'],
            },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              fileBlock,
              { type: 'text', text: 'Este es un comprobante de depósito o transferencia bancaria con el que un cliente pagó. Extrae sus datos con la herramienta extract_deposit.' },
            ],
          },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: Record<string, unknown> }
      >;
    };

    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'extract_deposit',
    );
    if (!toolUse) throw new Error('Claude deposit no devolvió tool_use');

    const inp = toolUse.input || {};
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const PLACEHOLDERS = new Set(['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin dato']);
    const str = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : null;
    };
    const METODOS = new Set(['efectivo', 'transferencia_spei', 'cheque', 'tarjeta', 'deposito_ventanilla']);
    const metodo = str(inp.metodo)?.toLowerCase() || null;
    return {
      monto: num(inp.monto),
      fecha: this.parseTicketDate(inp.fecha),
      banco: str(inp.banco),
      cuenta_dest: str(inp.cuenta_destino),
      referencia: str(inp.referencia),
      ordenante: str(inp.ordenante),
      metodo: metodo && METODOS.has(metodo) ? metodo : null,
    };
  }

  /**
   * Vision/document para una FOTO/EVIDENCIA de gasto (ticket, nota, recibo). Extrae
   * el total (lo principal a validar), subtotal, IVA, fecha, comercio, RFC y folio,
   * y marca `legible=false` si la imagen no es un comprobante legible.
   */
  private async callClaudeVisionExpenseReceipt(
    fileBase64: string,
    mediaType: string,
  ): Promise<ExpenseReceiptFields> {
    const fileBlock =
      mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 } }
        : { type: 'image', source: { type: 'base64', media_type: mediaType, data: fileBase64 } };

    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 512,
        toolChoice: { type: 'tool', name: 'extract_receipt' },
        tools: [
          {
            name: 'extract_receipt',
            description:
              'Extrae los importes de un COMPROBANTE DE GASTO de México: ticket de compra, ' +
              'nota de venta, recibo, factura simplificada o foto de un pago. Interesa sobre todo ' +
              'el TOTAL pagado. Usa null para lo que no se distinga. NO inventes cifras.',
            input_schema: {
              type: 'object',
              properties: {
                total: { type: ['number', 'null'], description: 'Importe TOTAL pagado en pesos (sin símbolo ni comas). El "Total"/"Total a pagar" del comprobante. Es el dato principal.' },
                subtotal: { type: ['number', 'null'], description: 'Subtotal antes de impuestos, si aparece. null si no.' },
                iva: { type: ['number', 'null'], description: 'IVA/impuesto, si aparece. null si no.' },
                // [PGP.122.13] La fecha se COPIA, no se convierte (la misma regla que [PGP.125]): con «convierte cualquier
                // formato», las dos primeras solicitudes de gasto de usuarios (01, 2026-11-21) traían la fecha mal y la
                // corrigieron a mano. La convierte `parseTicketDate`, DÍA/MES como se escribe en México.
                fecha: { type: ['string', 'null'], description: 'Fecha de la compra COPIADA TAL CUAL está impresa en el comprobante, sin convertirla ni reordenarla (ej. "21/11/2026", "21/11/26", "21-NOV-2026", "2026-11-21 13:05"). En México la fecha numérica es DÍA/MES/AÑO. Es la fecha de la venta o de expedición, no la de vencimiento ni la de vigencia. null si no se ve.' },
                comercio: { type: ['string', 'null'], description: 'Nombre del establecimiento o proveedor emisor. null si no se ve.' },
                rfc: { type: ['string', 'null'], description: 'RFC del emisor, si aparece. null si no.' },
                folio: { type: ['string', 'null'], description: 'Folio o número de ticket del comprobante, si aparece. null si no.' },
                legible: { type: 'boolean', description: 'true si es un comprobante legible con al menos un importe visible; false si está borroso, cortado, o no parece un comprobante de gasto.' },
              },
              required: ['total', 'subtotal', 'iva', 'fecha', 'comercio', 'rfc', 'folio', 'legible'],
            },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              fileBlock,
              { type: 'text', text: 'Esta es la foto/evidencia de un gasto que un colaborador entrega para comprobarlo. Extrae sus importes con la herramienta extract_receipt.' },
            ],
          },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: Record<string, unknown> }
      >;
    };

    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'extract_receipt',
    );
    if (!toolUse) throw new Error('Claude receipt no devolvió tool_use');

    const inp = toolUse.input || {};
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const PLACEHOLDERS = new Set(['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin dato']);
    const str = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : null;
    };
    const total = num(inp.total);
    // [PGP.122.13] Un gasto no puede ser de mañana: una fecha futura es una mala lectura y no se propone. Lo impreso
    // viaja aparte (`fecha_impresa`) para que la persona lo compare y para medir cuánto corrige.
    const fechaImpresa = str(inp.fecha);
    const fecha = this.parseTicketDate(fechaImpresa);
    return {
      total,
      subtotal: num(inp.subtotal),
      iva: num(inp.iva),
      fecha: fecha && fecha <= todayMx() ? fecha : null,
      fecha_impresa: fechaImpresa,
      comercio: str(inp.comercio),
      rfc: str(inp.rfc),
      folio: str(inp.folio),
      legible: inp.legible === true && (total != null || num(inp.subtotal) != null),
    };
  }

  /**
   * `[PGP.122.19]` Vision/document para el documento de pago de una autoridad. Como en `[PGP.122.13]`, el periodo y la
   * fecha se COPIAN tal cual: convertirlos lo hace el código (DÍA/MES de México), no el modelo.
   */
  private async callClaudeTaxPaymentForm(fileBase64: string, mediaType: string): Promise<TaxPaymentFormFields> {
    const fileBlock =
      mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 } }
        : { type: 'image', source: { type: 'base64', media_type: mediaType, data: fileBase64 } };
    const TOOL = 'extract_tax_payment_form';
    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 1024,
        toolChoice: { type: 'tool', name: TOOL },
        tools: [
          {
            name: TOOL,
            description:
              'Extrae los datos para PAGAR una obligación ante una autoridad de México: formato de pago del SUA (SIPARE), ' +
              'acuse del SAT con línea de captura, línea de captura de un impuesto estatal (p. ej. impuesto sobre nómina) o ' +
              'municipal (predial), ficha de pago del INFONAVIT o de FONACOT. Usa null para lo que no aparezca. NO inventes ' +
              'cifras, fechas ni referencias: copia lo impreso.',
            input_schema: {
              type: 'object',
              properties: {
                es_documento_de_autoridad: { type: 'boolean', description: 'true si es un formato, acuse, ficha o línea de captura emitido por una autoridad para pagar una contribución; false si es otra cosa (un ticket, una factura de un proveedor, una solicitud interna).' },
                es_recibo_de_pago: { type: 'boolean', description: 'true si es el RECIBO o comprobante del banco de un pago YA HECHO (dice «pagado», trae sello bancario o número de autorización del banco); false si es el formato para pagar.' },
                varios_formatos: { type: 'boolean', description: 'true si el documento contiene más de un formato de pago independiente (p. ej. uno por establecimiento). En ese caso lee sólo el PRIMERO.' },
                autoridad: { type: ['string', 'null'], description: 'Nombre de la autoridad que emite el documento, como viene impreso (ej. «Servicio de Administración Tributaria», «Instituto Mexicano del Seguro Social», «Secretaría de Finanzas del Estado de Guanajuato»).' },
                tipo: { type: ['string', 'null'], enum: ['sat', 'imss', 'infonavit', 'fonacot', 'estatal', 'municipal', 'otro', null], description: 'sat = impuestos federales; imss = cuotas obrero-patronales del SUA/SIPARE (aunque incluya RCV e INFONAVIT); infonavit = ficha propia del INFONAVIT; fonacot = cédula de FONACOT; estatal = impuesto de un estado (nómina, cedular); municipal = predial u otro del municipio.' },
                entidad: { type: ['string', 'null'], description: 'Sólo si es estatal o municipal: el nombre del estado o del municipio (ej. «Michoacán», «Celaya»). null en los federales.' },
                periodo: { type: ['string', 'null'], description: 'El periodo MENSUAL que se paga, COPIADO TAL CUAL está impreso (ej. «10-2026», «2026/10», «OCTUBRE 2026»). En el SUA es el «periodo de pago IMSS». Si sólo hay bimestre, cópialo con la palabra bimestre (ej. «5o bimestre 2026»). null si no aparece.' },
                importe_total: { type: ['number', 'null'], description: 'El TOTAL A PAGAR en pesos (sin símbolo ni comas). null si no aparece.' },
                desglose: {
                  type: 'array',
                  description: 'Los conceptos que suman el total, si el documento los trae (ej. IMSS, RCV, vivienda; ISR retenciones por salarios; aportación y recargos). Máximo 20. Vacío si no hay desglose.',
                  items: { type: 'object', properties: { concepto: { type: 'string' }, importe: { type: 'number' } }, required: ['concepto', 'importe'] },
                },
                fecha_limite: { type: ['string', 'null'], description: 'La FECHA LÍMITE de pago o la vigencia de la línea de captura («pagar antes de», «vigente hasta», «válido hasta»), COPIADA TAL CUAL está impresa, sin convertirla. En México la fecha numérica es DÍA/MES/AÑO. No es la fecha de emisión. null si no aparece.' },
                referencia: { type: ['string', 'null'], description: 'La LÍNEA DE CAPTURA o la referencia con que el banco recibe el pago, copiada COMPLETA y exacta (con todos sus caracteres). Si hay una línea de captura larga y una referencia corta del SPEI, la línea de captura larga. null si no aparece.' },
                clabe: { type: ['string', 'null'], description: 'La CLABE interbancaria (18 dígitos) del convenio de pago, si aparece. null si no.' },
                folio: { type: ['string', 'null'], description: 'Folio SUA, número de operación o número de declaración, si aparece. null si no.' },
                registro: { type: ['string', 'null'], description: 'Registro patronal, clave del centro de trabajo o nombre del establecimiento al que corresponde el pago, si aparece. null si no.' },
              },
              required: ['es_documento_de_autoridad', 'es_recibo_de_pago', 'varios_formatos', 'autoridad', 'tipo', 'entidad', 'periodo', 'importe_total', 'desglose', 'fecha_limite', 'referencia', 'clabe', 'folio', 'registro'],
            },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              fileBlock,
              { type: 'text', text: `Contabilidad va a pedir el pago de esta obligación. Extrae los datos para pagarla con la herramienta ${TOOL}.` },
            ],
          },
        ],
      },
      { timeoutMs: 45_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: Record<string, unknown> }
      >;
    };
    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> => c.type === 'tool_use' && c.name === TOOL,
    );
    if (!toolUse) throw new Error('Claude formato de pago no devolvió tool_use');
    const inp = toolUse.input || {};
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const PLACEHOLDERS = new Set(['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin dato']);
    const str = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : null;
    };
    const desglose = (Array.isArray(inp.desglose) ? inp.desglose : [])
      .map((d: unknown) => {
        const r = (d && typeof d === 'object' ? d : {}) as { concepto?: unknown; importe?: unknown };
        return { concepto: str(r.concepto) ?? '', importe: num(r.importe) };
      })
      .filter((d): d is { concepto: string; importe: number } => !!d.concepto && d.importe != null)
      .slice(0, 20);
    const fechaImpresa = str(inp.fecha_limite);
    const total = num(inp.importe_total);
    const referencia = str(inp.referencia);
    return {
      autoridad: str(inp.autoridad),
      tipo: str(inp.tipo),
      entidad: str(inp.entidad),
      periodo_impreso: str(inp.periodo),
      importe_total: total,
      desglose,
      // Sin el tope de «no futura» de los tickets: la fecha límite casi siempre es futura.
      fecha_limite: this.parseTicketDate(fechaImpresa),
      fecha_limite_impresa: fechaImpresa,
      referencia,
      clabe: str(inp.clabe),
      folio: str(inp.folio),
      registro: str(inp.registro),
      varios_formatos: inp.varios_formatos === true,
      es_recibo_de_pago: inp.es_recibo_de_pago === true,
      legible: inp.es_documento_de_autoridad === true && (total != null || referencia != null),
      sin_respuesta: false,
    };
  }

  /**
   * Vision/document para comprobantes de PAGO A PROVEEDOR (transferencia saliente).
   * Lee concepto (folio de factura), cuenta de retiro (origen), beneficiario y clave
   * de rastreo — datos que el OCR de depósito de entrada no captura.
   */
  private async callClaudeVisionSupplierPayment(
    fileBase64: string,
    mediaType: string,
  ): Promise<SupplierPaymentFields> {
    const fileBlock =
      mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 } }
        : { type: 'image', source: { type: 'base64', media_type: mediaType, data: fileBase64 } };

    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 512,
        toolChoice: { type: 'tool', name: 'extract_supplier_payment' },
        tools: [
          {
            name: 'extract_supplier_payment',
            description:
              'Extrae los datos de un COMPROBANTE DE PAGO A PROVEEDOR de México: transferencia SPEI ' +
              'saliente (BBVA, Banorte, Santander, Banamex, Banco del Bajío), cheque o anticipo. La empresa ' +
              'ES QUIEN PAGA (ordenante = "LOPEZ GUTIERREZ LUIS FRANCISCO" u otra cuenta propia); el ' +
              'BENEFICIARIO es el proveedor que recibe. Usa null para lo que no se distinga. NO inventes.',
            input_schema: {
              type: 'object',
              properties: {
                monto: { type: ['number', 'null'], description: 'Importe pagado en pesos (sin símbolo ni comas).' },
                // [PGP.125] La fecha se COPIA, no se convierte: «Convierte cualquier formato» leyó «09/11/2026» (9 de
                // noviembre) como 2026-09-11 (medido el 2026-11-14 con un comprobante BBVA). La convierte
                // `parseTicketDate`, que lee DÍA/MES/AÑO como se escribe en México.
                fecha: { type: ['string', 'null'], description: 'Fecha de la operación COPIADA TAL CUAL está impresa, sin convertirla ni reordenarla (ej. "09/11/2026", "06/Nov./2026", "04-Nov-2026", "12/11/2026 17:30:58", "2026-11-06 17:02:56"). En México la fecha numérica es DÍA/MES/AÑO. null si no se ve.' },
                concepto: { type: ['string', 'null'], description: 'El campo "Concepto de pago" TAL CUAL. Suele ser el/los folio(s) de factura pagados (ej. "F 451", "F 906 907 908"). Copiar literal.' },
                cuenta_origen: { type: ['string', 'null'], description: 'Cuenta de RETIRO / cargo (la nuestra, de donde SALE el dinero; campo "Cuenta Origen" o "Cuenta de cargo"). Copia el número COMPLETO tal como aparece, todos los dígitos y sin espacios; si viene enmascarado, cópialo con sus asteriscos (ej. "****1463"). NUNCA lo recortes a los últimos dígitos: en Banco del Bajío la cuenta se identifica por los dígitos del CENTRO ("245765060201" es la cuenta 6506) y los últimos 4 ("0201") se repiten en todas. null si no se ve.' },
                cuenta_destino: { type: ['string', 'null'], description: 'Cuenta o CLABE de depósito del proveedor (destino). Copia el número COMPLETO tal como aparece, sin espacios (con asteriscos si viene enmascarado); no lo recortes. null si no se ve.' },
                beneficiario: { type: ['string', 'null'], description: 'Razón social del PROVEEDOR que recibe el pago (campo "Beneficiario" o "Nombre corto"). null si no se ve.' },
                clave_rastreo: { type: ['string', 'null'], description: 'Clave de rastreo SPEI, folio de internet o número de autorización. Copiar tal cual.' },
                banco_destino: { type: ['string', 'null'], description: 'Banco receptor del proveedor (ej. "CITI MEXICO", "BBVA"). null si no se ve.' },
                metodo: { type: ['string', 'null'], enum: ['transferencia_spei', 'cheque', 'anticipo', null], description: 'Tipo de pago según el comprobante.' },
              },
              required: ['monto', 'fecha', 'concepto', 'cuenta_origen', 'cuenta_destino', 'beneficiario', 'clave_rastreo', 'banco_destino', 'metodo'],
            },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              fileBlock,
              { type: 'text', text: 'Este es un comprobante con el que la empresa PAGÓ a un proveedor. Extrae sus datos con la herramienta extract_supplier_payment.' },
            ],
          },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: Record<string, unknown> }
      >;
    };

    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'extract_supplier_payment',
    );
    if (!toolUse) throw new Error('Claude supplier-payment no devolvió tool_use');

    const inp = toolUse.input || {};
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const PLACEHOLDERS = new Set(['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin dato']);
    const str = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : null;
    };
    const METODOS = new Set(['transferencia_spei', 'cheque', 'anticipo']);
    const metodo = str(inp.metodo)?.toLowerCase() || null;
    return {
      monto: num(inp.monto),
      fecha: this.parseTicketDate(inp.fecha),
      concepto: str(inp.concepto),
      cuenta_origen: str(inp.cuenta_origen),
      cuenta_destino: str(inp.cuenta_destino),
      beneficiario: str(inp.beneficiario),
      clave_rastreo: str(inp.clave_rastreo),
      banco_destino: str(inp.banco_destino),
      metodo: metodo && METODOS.has(metodo) ? metodo : null,
    };
  }

  /**
   * Vision/document para remisiones/facturas de proveedor. Arma bloque `document`
   * (PDF nativo) o `image` según el media type, y pide los campos por tool_use.
   * Reusa `parseTicketDate` para normalizar la fecha.
   */
  private async callClaudeVisionRemision(
    fileBase64: string,
    mediaType: string,
  ): Promise<RemisionFields> {
    const fileBlock =
      mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 } }
        : { type: 'image', source: { type: 'base64', media_type: mediaType, data: fileBase64 } };

    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 4096,
        toolChoice: { type: 'tool', name: 'extract_remision' },
        tools: [
          {
            name: 'extract_remision',
            description:
              'Extrae los datos de una REMISIÓN o FACTURA de proveedor de México (el documento con el que ' +
              'un proveedor entrega/factura mercancía). El EMISOR es el PROVEEDOR (quien vende); el receptor ' +
              'es Mega Dulces / De Los Altos (NO lo confundas con el proveedor). Usa null para lo que no se ' +
              'distinga. NO inventes. El archivo puede ser un PAQUETE con varios documentos escaneados juntos ' +
              '(orden de entrada, factura, ticket de recepción…): lista TODOS los tipos en documents_present y ' +
              'extrae los campos del documento fiscal principal (factura/remisión).',
            input_schema: {
              type: 'object',
              properties: {
                folio: { type: ['string', 'null'], description: 'Folio/número de la remisión o factura (ej. "A-12345", "REM 8842"). Copiar tal cual. null si no se ve.' },
                fecha: { type: ['string', 'null'], description: 'Fecha del documento en ISO YYYY-MM-DD. Convierte cualquier formato ("15/JUL/2026" → "2026-07-15"). null si no se ve.' },
                proveedor: { type: ['string', 'null'], description: 'Razón social del EMISOR (el proveedor que vende/entrega). NO el receptor (Mega Dulces/De Los Altos). null si no se ve.' },
                rfc: { type: ['string', 'null'], description: 'RFC del EMISOR (proveedor). 12-13 caracteres. NO el RFC del receptor. null si no se ve.' },
                subtotal: { type: ['number', 'null'], description: 'Subtotal (antes de IVA) en pesos, sin símbolo ni comas. null si no se ve.' },
                iva: { type: ['number', 'null'], description: 'IVA/impuestos en pesos, sin símbolo ni comas. null si no se ve.' },
                total: { type: ['number', 'null'], description: 'TOTAL a pagar en pesos (el importe principal del documento), sin símbolo ni comas. null si no se ve.' },
                // [RE.58] Sin UUID de ejemplo: el que había aquí lo devolvió el modelo en 22 entradas
                // que no lo traían, y todas se ligaron a la factura real de otro emisor con ese UUID.
                uuid: { type: ['string', 'null'], description: 'Folio fiscal (UUID) del timbre de la factura: 36 caracteres hexadecimales con guiones en grupos de 8-4-4-4-12. Copiar EXACTO, carácter por carácter, del papel. null si no aparece o no se lee completo (las remisiones no lo traen). NUNCA inventes ni completes uno.' },
                sello_recibido: { type: ['boolean', 'null'], description: 'true si en el papel hay un SELLO de recibido de Mega Dulces / De Los Altos (sello de goma o tinta con "RECIBIDO", fecha o sucursal). false si el documento se ve completo y NO tiene sello. null si no se puede saber (hoja recortada o ilegible).' },
                firma_recibido: { type: ['boolean', 'null'], description: 'true si hay una FIRMA o rúbrica manuscrita de quien recibió la mercancía (normalmente junto al sello o en "recibí"). false si el documento se ve completo y NO tiene firma. null si no se puede saber.' },
                sello_evidencia: { type: ['string', 'null'], description: 'Lo que se lee en el sello de recibido (fecha, sucursal, leyenda), tal cual, máx ~60 caracteres. null si no hay sello o no se lee.' },
                documents_present: {
                  type: 'array',
                  description: 'TODOS los documentos que aparecen en este archivo (un PDF escaneado puede traer VARIOS documentos juntos, uno por página o varios por página). ' +
                    'Para CADA documento reconocido devuelve un objeto {type, page, evidence}. ' +
                    'Tipos: "aplica_orden_entrada" = documento interno "Aplica Orden Entrada"/orden de entrada de Kepler; ' +
                    '"factura" = factura fiscal del proveedor (con folio fiscal/UUID/timbre SAT); ' +
                    '"remision" = remisión o nota de entrega del proveedor SIN timbre fiscal; ' +
                    '"ticket" = ticket de compra/recepción de Wincaja; "orden_recepcion" = orden de recepción de Wincaja; ' +
                    '"vale" = vale de recepción interno; "otro" = cualquier otra hoja. [] si no reconoces ninguno. NO inventes documentos que no ves.',
                  items: {
                    type: 'object',
                    properties: {
                      type: { type: 'string', enum: ['aplica_orden_entrada', 'factura', 'remision', 'ticket', 'orden_recepcion', 'vale', 'otro'] },
                      page: { type: ['integer', 'null'], description: 'Número de página (1-based) donde aparece el documento. null si es una imagen suelta o no se distingue la página.' },
                      evidence: { type: ['string', 'null'], description: 'Prueba CORTA que identifica el documento: su folio, título impreso o una línea distintiva (ej. "Ticket #8842", "APLICA ORDEN ENTRADA XA2001-000123"). Copiar tal cual, máx ~60 caracteres. null si no hay.' },
                    },
                    required: ['type', 'page', 'evidence'],
                  },
                },
                lines: {
                  type: 'array',
                  description: 'TODOS los renglones de producto del documento fiscal principal (factura/remisión), en el ORDEN en que aparecen. ' +
                    'Un renglón = una línea de la tabla de productos (código/descripción/cantidad/unidad/precio/importe). ' +
                    'Copia la descripción TAL CUAL la escribe el proveedor (no la traduzcas ni la normalices). ' +
                    'Ignora renglones que NO son producto (subtotales, IVA, totales, leyendas, "GRACIAS POR SU COMPRA"). ' +
                    '[] si el documento no tiene tabla de productos legible. NO inventes renglones ni cantidades que no ves.',
                  items: {
                    type: 'object',
                    properties: {
                      descripcion: { type: ['string', 'null'], description: 'Descripción del producto tal cual (ej. "COCA COLA 600ML NR", "MAZAPAN DE LA ROSA C/30"). null si no se ve.' },
                      cantidad: { type: ['number', 'null'], description: 'Cantidad facturada del renglón, solo el número (ej. 12, 2.5). null si no se ve.' },
                      unidad: { type: ['string', 'null'], description: 'Unidad del renglón tal cual: CJA/CAJA/PZA/PIEZA/PAQ/DISPLAY/KG/BULTO… null si no se ve.' },
                      sku_proveedor: { type: ['string', 'null'], description: 'Código/clave del producto en el catálogo del PROVEEDOR, si aparece en el renglón. null si no hay.' },
                      codigo_barras: { type: ['string', 'null'], description: 'Código de barras/EAN del renglón, si viene impreso (12-14 dígitos). null si no hay.' },
                      precio_unitario: { type: ['number', 'null'], description: 'Precio unitario del renglón en pesos, sin símbolo ni comas. null si no se ve.' },
                      importe: { type: ['number', 'null'], description: 'Importe del renglón (cantidad × precio) en pesos, sin símbolo ni comas. null si no se ve.' },
                    },
                    required: ['descripcion', 'cantidad', 'unidad', 'sku_proveedor', 'codigo_barras', 'precio_unitario', 'importe'],
                  },
                },
              },
              required: ['folio', 'fecha', 'proveedor', 'rfc', 'subtotal', 'iva', 'total', 'uuid', 'sello_recibido', 'firma_recibido', 'sello_evidencia', 'documents_present', 'lines'],
            },
          },
        ],
        messages: [
          {
            role: 'user',
            content: [
              fileBlock,
              { type: 'text', text: 'Este archivo documenta la recepción de mercancía de un proveedor. Puede ser UN documento o un PAQUETE con varias hojas escaneadas juntas (orden de entrada, factura, remisión, ticket, orden de recepción). Revisa TODAS las páginas. Con extract_remision: en documents_present lista CADA documento que veas con {type, page (1-based), evidence (su folio/título)}, y extrae los campos (folio/fecha/proveedor/total…) del documento fiscal principal. Además: el folio fiscal (UUID) si es factura, y si el papel trae el SELLO de recibido y la FIRMA de quien recibió (son la prueba de la entrega).' },
            ],
          },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; name: string; input: Record<string, unknown> }
      >;
    };

    const toolUse = json.content.find(
      (c): c is Extract<typeof c, { type: 'tool_use' }> =>
        c.type === 'tool_use' && c.name === 'extract_remision',
    );
    if (!toolUse) throw new Error('Claude remisión no devolvió tool_use');

    const inp = toolUse.input || {};
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const PLACEHOLDERS = new Set(['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin dato']);
    const str = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : null;
    };
    const DOC_TYPES = new Set(['aplica_orden_entrada', 'factura', 'remision', 'ticket', 'orden_recepcion', 'vale', 'otro']);
    const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);
    // RE.pkt.1 — cada doc con evidencia. Tolera el formato viejo (array de strings) por si un
    // cliente/caché lo manda así. Dedup por (type,page) con filter+indexOf — NO Set-spread
    // (el bundle de la API downlevela `[...new Set()]` mal; ver feedback_webpack_set_spread_downlevel).
    const raw = Array.isArray(inp.documents_present) ? (inp.documents_present as unknown[]) : [];
    const docs: DocPresence[] = raw
      .map((d): DocPresence | null => {
        if (typeof d === 'string') return DOC_TYPES.has(d) ? { type: d, page: null, evidence: null } : null;
        if (d && typeof d === 'object') {
          const o = d as Record<string, unknown>;
          const type = typeof o.type === 'string' && DOC_TYPES.has(o.type) ? o.type : null;
          return type ? { type, page: intOrNull(o.page), evidence: str(o.evidence)?.slice(0, 60) ?? null } : null;
        }
        return null;
      })
      .filter((d): d is DocPresence => d !== null)
      .filter((d, i, arr) => arr.findIndex((x) => x.type === d.type && x.page === d.page) === i);
    // RE.11.0 — renglones. Descarta lo que no es producto (sin descripción legible).
    const rawLines = Array.isArray(inp.lines) ? (inp.lines as unknown[]) : [];
    const lines: RemisionLine[] = rawLines
      .map((l): RemisionLine | null => {
        if (!l || typeof l !== 'object') return null;
        const o = l as Record<string, unknown>;
        const descripcion = str(o.descripcion);
        if (!descripcion) return null; // sin descripción no sirve para conciliar
        return {
          descripcion,
          cantidad: num(o.cantidad),
          unidad: str(o.unidad)?.toUpperCase() ?? null,
          sku_proveedor: str(o.sku_proveedor),
          codigo_barras: str(o.codigo_barras),
          precio_unitario: num(o.precio_unitario),
          importe: num(o.importe),
        };
      })
      .filter((l): l is RemisionLine => l !== null);
    // [RE.35.7] El UUID sólo se acepta con su forma (8-4-4-4-12 hex): un texto cualquiera no liga nada.
    const uuidLeido = str(inp.uuid)?.toUpperCase().replace(/\s+/g, '') ?? null;
    const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
    return {
      folio: str(inp.folio),
      fecha: this.parseTicketDate(inp.fecha),
      proveedor: str(inp.proveedor),
      rfc: str(inp.rfc)?.toUpperCase() || null,
      subtotal: num(inp.subtotal),
      iva: num(inp.iva),
      total: num(inp.total),
      uuid: uuidLeido && /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(uuidLeido) && !UUIDS_DE_EJEMPLO.has(uuidLeido) ? uuidLeido : null,
      sello_recibido: bool(inp.sello_recibido),
      firma_recibido: bool(inp.firma_recibido),
      sello_evidencia: str(inp.sello_evidencia)?.slice(0, 60) ?? null,
      documents_present: docs,
      lines,
    };
  }

  private async callClaudeVisionGastos(fileBase64: string, mediaType: string): Promise<KeplerGastosFields> {
    const fileBlock =
      mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fileBase64 } }
        : { type: 'image', source: { type: 'base64', media_type: mediaType, data: fileBase64 } };
    const json = (await this.anthropic.messages(
      {
        model: this.model,
        maxTokens: 700,
        toolChoice: { type: 'tool', name: 'extract_gastos' },
        tools: [
          {
            name: 'extract_gastos',
            description:
              'Extrae los datos del documento "Gastos" de Kepler (ERP mexicano; encabezado "Gastos" con "Documento XA1001-NNNN"). ' +
              'Es un GASTO INTERNO (caja chica / viáticos / servicios), NO una factura de proveedor externo. Copia los valores tal cual. ' +
              'Usa null para lo que no se distinga. NO inventes.',
            input_schema: {
              type: 'object',
              properties: {
                documento: { type: ['string', 'null'], description: 'Folio completo del campo "Documento" (ej. "XA1001-0006569"). Copiar tal cual. null si no se ve.' },
                folio: { type: ['string', 'null'], description: 'Solo la parte numérica del folio (después del guion; de "XA1001-0006569" → "0006569"). null si no se ve.' },
                solicitante: { type: ['string', 'null'], description: 'Texto del campo "Solicita" (quién solicitó el gasto). null si no se ve.' },
                proveedor_code: { type: ['string', 'null'], description: 'Código del campo "Proveedor" (ej. "GG015"). null si no se ve.' },
                proveedor: { type: ['string', 'null'], description: 'Razón social del proveedor (junto al código, si aparece). null si no se ve.' },
                a_nombre_de: { type: ['string', 'null'], description: 'Texto del campo "A nombre de". null si no se ve.' },
                autoriza: { type: ['string', 'null'], description: 'Texto del campo "Autoriza" (ej. "FINANZAS"). null si no se ve.' },
                departamento: { type: ['string', 'null'], description: 'Código de la columna "Departamento" (ej. "1-02-30-73"). NO uses el "Proyecto". null si no se ve.' },
                proyecto: { type: ['string', 'null'], description: 'Código de la columna "Proyecto" (ej. "2-73-26-02"). null si no se ve.' },
                cuenta: { type: ['string', 'null'], description: 'Cuenta contable del renglón, columna "Cuenta" (ej. "602-005"). null si no se ve.' },
                concepto: { type: ['string', 'null'], description: 'Código de la columna "Concepto" del renglón (ej. "290"). null si no se ve.' },
                descripcion: { type: ['string', 'null'], description: 'Descripción del gasto (columna "Descripción"). null si no se ve.' },
                moneda: { type: ['string', 'null'], description: 'Campo "Moneda" (ej. "PESOS"). null si no se ve.' },
                fecha: { type: ['string', 'null'], description: 'Campo "Fecha" en ISO YYYY-MM-DD (el doc usa dd-mm-aaaa: "03-08-2026" → "2026-08-03"). null si no se ve.' },
                fecha_pago: { type: ['string', 'null'], description: 'Campo "Fecha de pago" en ISO YYYY-MM-DD. null si no se ve.' },
                poliza: { type: ['string', 'null'], description: 'Póliza contable (ej. "D 21369"). null si no se ve.' },
                sucursal: { type: ['string', 'null'], description: 'Campo "Sucursal" (ej. "CEDIS"). null si no se ve.' },
                comentarios: { type: ['string', 'null'], description: 'Texto del campo "Comentarios". null si no se ve.' },
                subtotal: { type: ['number', 'null'], description: 'SUB TOTAL en pesos, sin símbolo ni comas. null si no se ve.' },
                iva: { type: ['number', 'null'], description: 'IVA en pesos, sin símbolo ni comas. null si no se ve.' },
                ieps: { type: ['number', 'null'], description: 'IEPS en pesos, sin símbolo ni comas. null si no se ve.' },
                otro_impuesto: { type: ['number', 'null'], description: 'OTRO IMPUESTO en pesos, sin símbolo ni comas. null si no se ve.' },
                importe: { type: ['number', 'null'], description: 'IMPORTE total del gasto en pesos, sin símbolo ni comas (ej. 1000). null si no se ve.' },
                anticipos: { type: ['number', 'null'], description: 'ANTICIPOS en pesos, sin símbolo ni comas. null si no se ve.' },
              },
              required: ['documento', 'folio', 'solicitante', 'proveedor_code', 'proveedor', 'a_nombre_de', 'autoriza', 'departamento', 'proyecto', 'cuenta', 'concepto', 'descripcion', 'moneda', 'fecha', 'fecha_pago', 'poliza', 'sucursal', 'comentarios', 'subtotal', 'iva', 'ieps', 'otro_impuesto', 'importe', 'anticipos'],
            },
          },
        ],
        messages: [
          { role: 'user', content: [fileBlock, { type: 'text', text: 'Este es el documento "Gastos" (XA1001) de Kepler que ampara un gasto ejercido. Extrae sus datos con extract_gastos para auto-rellenar la comprobación.' }] },
        ],
      },
      { timeoutMs: 30_000 },
    )) as {
      content: Array<{ type: 'text'; text: string } | { type: 'tool_use'; name: string; input: Record<string, unknown> }>;
    };
    const toolUse = json.content.find((c): c is Extract<typeof c, { type: 'tool_use' }> => c.type === 'tool_use' && c.name === 'extract_gastos');
    if (!toolUse) throw new Error('Claude gastos no devolvió tool_use');
    const inp = toolUse.input || {};
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const PLACEHOLDERS = new Set(['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin dato']);
    const str = (v: unknown): string | null => { if (typeof v !== 'string') return null; const t = v.trim(); return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : null; };
    return {
      documento: str(inp.documento),
      folio: str(inp.folio),
      solicitante: str(inp.solicitante),
      proveedor_code: str(inp.proveedor_code),
      proveedor: str(inp.proveedor),
      a_nombre_de: str(inp.a_nombre_de),
      autoriza: str(inp.autoriza),
      departamento: str(inp.departamento),
      proyecto: str(inp.proyecto),
      cuenta: str(inp.cuenta),
      concepto: str(inp.concepto),
      descripcion: str(inp.descripcion),
      moneda: str(inp.moneda),
      fecha: this.parseTicketDate(inp.fecha),
      fecha_pago: this.parseTicketDate(inp.fecha_pago),
      poliza: str(inp.poliza),
      sucursal: str(inp.sucursal),
      comentarios: str(inp.comentarios),
      subtotal: num(inp.subtotal),
      iva: num(inp.iva),
      ieps: num(inp.ieps),
      otro_impuesto: num(inp.otro_impuesto),
      importe: num(inp.importe),
      anticipos: num(inp.anticipos),
    };
  }

  /**
   * Normaliza una fecha de ticket en CUALQUIER formato a ISO YYYY-MM-DD.
   * Acepta: ISO ("2026-06-23", también "2026/06/23"), numérico DD/MM/YYYY o DD-MM-YY ("23/06/2026",
   * "23-6-26"), con mes en español o inglés, abreviado o completo, antes o después del día ("23/jun/2026",
   * "23 de junio de 2026", "23 jun 26", "Jun 23, 2026"), y la fecha numérica en medio de otro texto
   * ("Fecha: 23/06/2026"). Devuelve null si no hay fecha legible (incluye placeholders tipo "<UNKNOWN>")
   * o si el día no existe en ese mes — NUNCA propaga basura como fecha.
   *
   * ⭐ La fecha numérica es DÍA/MES, como se escribe en México (`[PGP.125]`). Sólo cuando así no es fecha
   * y el segundo número no puede ser mes (más de 12) se lee MES/DÍA: «11/21/2026» sólo puede ser el 21 de
   * noviembre. Lo ambiguo («05/11/2026», los dos ≤ 12) se queda DÍA/MES.
   */
  private parseTicketDate(v: unknown): string | null {
    if (typeof v !== 'string') return null;
    const raw = v.trim();
    if (!raw || ['<unknown>', 'unknown', 'n/a', 'na', 'null', 'none', '-', '--', '?', 'desconocido', 'sin fecha'].includes(raw.toLowerCase()))
      return null;

    // `[PGP.122.13]` Además del rango, que el día exista en ese mes: «31/02/2026» antes salía «2026-02-31», que no
    // es una fecha (revienta al convertirse en `date`).
    const iso = (y: number, mo: number, d: number): string | null => {
      if (y < 100) y += 2000;
      if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
      const t = new Date(Date.UTC(y, mo - 1, d));
      if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    };
    const diaMes = (a: number, b: number, y: number): string | null => iso(y, b, a) ?? (b > 12 ? iso(y, a, b) : null);

    // 1) El año primero: ISO («2026-11-21», puede venir con hora pegada) o con / o . («2026/11/21»).
    let m = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return iso(+m[1], +m[2], +m[3]);

    // 2) Numérico DD/MM/YYYY (o - . como separador), con o sin la hora pegada («12/11/2026 17:30:58»,
    //    «09/11/2026 5:17:36 PM»: así la imprimen Santander y BBVA; `[PGP.125]`).
    m = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})(?=$|[\sT,])/);
    if (m) return diaMes(+m[1], +m[2], +m[3]);

    // 2b) La fecha numérica en medio de otro texto («Fecha: 21/11/2026», «13:05 21/11/26», «MAR 12/11/2026»): la
    //     misma regla DÍA/MES. Va ANTES que el mes en letra: «mar» de martes no es marzo.
    m = raw.match(/(?:^|[^\d/\-.])(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})(?![\d/\-.])/);
    if (m) return diaMes(+m[1], +m[2], +m[3]);

    // 3) Con el mes en letra, en español o en inglés: "23/jun/2026", "23 de junio de 2026", "21-DEC-2026".
    const MONTHS: Record<string, number> = {
      ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7,
      ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12,
    };
    const txt = raw.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); // sin acentos
    m = txt.match(/(\d{1,2})\D+([a-z]{3,})\D+(\d{2,4})/);
    if (m) {
      const mo = MONTHS[m[2].slice(0, 3)];
      if (mo) return iso(+m[3], mo, +m[1]);
    }
    // 3b) El mes en letra ANTES del día: "Nov 21, 2026", "NOV-21-26".
    m = txt.match(/([a-z]{3,})\D+(\d{1,2})\D+(\d{2,4})/);
    if (m) {
      const mo = MONTHS[m[1].slice(0, 3)];
      if (mo) return iso(+m[3], mo, +m[2]);
    }
    return null;
  }
}
