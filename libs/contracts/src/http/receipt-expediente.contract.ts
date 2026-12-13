/**
 * `[RE.35]` El expediente de la factura de una orden de entrada —
 * `GET /finance/goods-receipts/:sucursal/:folio/expediente`.
 *
 * Regla de fuentes (ADR-085): **el papel identifica, el CFDI informa.** Del documento que sube el
 * auxiliar (la remisión o factura del repartidor) sólo se usan las LLAVES para encontrar la factura
 * en `fiscal.cfdis` (UUID, folio, RFC, total). Todo dato fiscal (método y forma de pago, uso,
 * regímenes, impuestos) sale del CFDI que sincroniza ContPAQi, nunca del OCR.
 *
 * Producer `GoodsReceiptExpedienteService` y consumer `/compras/revision-facturas` (antes `/compras/costo-por-compra`) importan de acá
 * (ADR-052).
 */

/** El cubo en que cae la entrada. Cada entrada cae en EXACTAMENTE uno. */
export type ExpedienteCubo = 'auto' | 'revisar' | 'sin_cfdi_aun' | 'sin_documento' | 'fuera_de_alcance';

/**
 * `[RE.35.5]` Qué hacer y con quién: cobrar nota de crédito · factura mal emitida (refacturar) ·
 * entrega incompleta (devolución en Kepler) · sin orden de compra · nota de crédito ya aplicada ·
 * ajuste comercial (sólo informa). `[RE.63]` nota en CFDI que Kepler no aplicó (aplicarla en Kepler) ·
 * nota en Kepler sin CFDI del proveedor (pedírsela). Informativos: no cambian el cubo.
 */
export type ExpedienteHallazgo = 'cobrar_nc' | 'mal_emitida' | 'incompleta' | 'sin_oc' | 'nc_aplicada' | 'comercial'
  | 'nc_solo_cfdi' | 'nc_solo_kepler';

/** `[RE.63]` Todos los hallazgos, en el orden en que se ofrecen (lista blanca del filtro y conteos en cero). */
export const EXPEDIENTE_HALLAZGOS: readonly ExpedienteHallazgo[] = [
  'cobrar_nc', 'mal_emitida', 'incompleta', 'sin_oc', 'nc_aplicada', 'comercial', 'nc_solo_cfdi', 'nc_solo_kepler',
];

/**
 * `[RE.63]` Dónde está la rebaja de la entrada: en Kepler (X-D-55/40 aplicadas a la orden de entrada), en el
 * CFDI (notas que relacionan su factura), en los dos o en ninguno. Se compara POR ENTRADA: Kepler y el
 * proveedor no registran la misma nota (Kepler captura el descuento pactado; el proveedor timbra otro monto).
 * `cfdi_no_medido` = Kepler aplicó notas y la entrada no tiene factura CFDI ligada: el lado del SAT no se sabe.
 */
export type ExpedienteLadoNotas = 'ambas' | 'solo_cfdi' | 'solo_kepler' | 'ninguna' | 'cfdi_no_medido';

export interface ExpedienteNotasLados {
  estado: ExpedienteLadoNotas;
  /** `tipo` 55 = nota de crédito · 40 = devolución de compra. `aplicado` = lo aplicado a ESTA entrada. */
  kepler: { tipo: '55' | '40'; folio: string; aplicado: number; fecha: string | null; motivo: string | null }[];
  /** Notas cuyo CFDI relaciona la factura; `facturas` = cuántas relaciona. `null` sin factura ligada. */
  cfdi: { uuid: string; total: number; fecha: string | null; facturas: number }[] | null;
  kepler_total: number;
  cfdi_total: number | null;
  /** CFDI − Kepler, sólo con notas en los dos lados. */
  diferencia: number | null;
  /** Alguna nota CFDI relaciona también otras facturas: la diferencia no es atribuible al peso. */
  compartida: boolean;
  /**
   * La consecuencia: lo que Kepler pagará (entrada − sus notas) contra lo que el proveedor factura neto
   * (factura − sus notas). Una nota de un solo lado no siempre cambia lo que se paga (Kepler pudo capturar
   * la entrada ya con el descuento). `null` sin factura ligada o con nota compartida.
   */
  neto_kepler: number;
  neto_cfdi: number | null;
  /** neto_cfdi − neto_kepler: > 0, el proveedor factura neto más de lo que Kepler pagará; < 0, al revés. */
  dif_neta: number | null;
  netos_cuadran: boolean | null;
}

/** `[RE.35.5]` El veredicto compacto de una fila del listado. */
export interface ExpedienteResumenFila {
  cubo: ExpedienteCubo;
  hallazgos: ExpedienteHallazgo[];
  /** El primer motivo, para la fila (el panel trae todos). */
  motivo: string | null;
  /**
   * `[RE.101]` Qué tan ligada está la factura a su CFDI del SAT (`marcaSatDelPapel`). `null` = no lleva marca: el
   * papel no es una factura (remisión, movimiento interno), o su lectura dice remisión y no aparece su CFDI.
   * Ausente en respuestas anteriores a RE.101.
   */
  sat?: MarcaSat | null;
  /**
   * `[RE.101.1]` Cuando `sat` es `null` porque la lectura no muestra que sea factura (`satSinDatoDelPapel`): el porqué.
   * `null` en todo lo demás. Ausente en respuestas anteriores a RE.101.1.
   */
  sat_sin_dato?: SatSinDato | null;
}

/**
 * `[RE.101]` **La marca del SAT de una factura recibida** (pedido de Francisco, 2026-12-09: *«todo lo que se recibe
 * y sea factura, esté ligado a los documentos del SAT»*; D1 y D2 validadas el 2026-12-11).
 *
 *  · `ligada`        — liga segura: por UUID, por RFC y folio, por folio y total, o confirmada por una persona (D1).
 *                      «Segura» es la `exacta` del motor, la misma que ve Revisión: incluye RFC + importe cuando no
 *                      tiene gemelos de ningún lado (RE.35.2), que la medición de la tarjeta (SQL, 2026-12-09) no promovía.
 *  · `por_confirmar` — el SAT tiene una factura parecida (RFC o nombre e importe) o varias posibles: la confirma una
 *                      persona; mientras tanto NO cuenta como ligada.
 *  · `no_llega`      — ninguna, y la factura está dentro de la espera de ContPAQi (sincroniza una vez al día): se
 *                      guarda igual y se vuelve a buscar en cada lectura (D2).
 *  · `no_esta`       — ninguna, y ya pasó la espera.
 *
 * ⛔ Es UNA regla: la usan el listado (`calcularLote`) y la búsqueda al soltar el PDF (`identificar`). Si cada uno
 * decidiera por su lado qué es «ligada», la bandeja y la fila dirían cosas distintas del mismo papel.
 */
export type MarcaSat = 'ligada' | 'por_confirmar' | 'no_llega' | 'no_esta';

export function marcaSat(x: {
  /** Se encontró un CFDI (exacto o sugerido). */
  cfdi: boolean;
  liga: ExpedienteLiga | null;
  /** Cuántos CFDI cumplían la misma llave sin poder elegir uno (0 = ninguno o uno solo). */
  ambiguos: number;
  /** Sin CFDI y todavía dentro de la espera de ContPAQi. */
  enEspera: boolean;
}): MarcaSat {
  if (x.cfdi && x.liga?.exacta === true) return 'ligada';
  if (x.cfdi || x.ambiguos > 0) return 'por_confirmar';
  return x.enEspera ? 'no_llega' : 'no_esta';
}

/**
 * `[RE.101]` **El tipo con que NACE la hoja sale de su lectura** (D5, validada el 2026-12-11). Antes nacía siempre en
 * `factura` y casi nadie lo cambiaba. Arbitrado contra `pg-prod` el 2026-12-11 (sólo lectura, `system_identifier`
 * verificado) con ESTA misma función: de **2,907** hojas guardadas como factura desde el 1-ago, su lectura dice otra
 * cosa en **1,045** —874 remisiones y 171 tickets—, el 36 %. ⚠️ El universo se mueve (el 2026-12-09 eran 2,767 hojas):
 * la cifra se cita con su fecha y su universo, nunca sola. Y una remisión guardada como factura busca un CFDI que no
 * tiene: la marca del SAT saldría como faltante en papeles que no lo son.
 *
 *  · UUID leído o `factura` entre lo que reconoció → `factura` (gana sobre lo demás: un PDF combinado trae la factura
 *    y nuestra hoja, y lo que se compara es la factura).
 *  · `remision` → `remision`. ⛔ `vale` del lector también → `remision`, NUNCA `vale`: el rol `vale` es NUESTRA hoja
 *    interna y alimenta `paquete_ok` (RE.25); el lector la reconoce en 7 de 161 (RE.28), y los «vale» que sí reconoce
 *    son notas de venta y remisiones de proveedores chicos (RE.82). Ponerlo desde la lectura fingiría ese control.
 *  · `ticket` → `ticket`.
 *  · Nada reconocido → `factura`, el caso mayoritario, como antes.
 *
 * Sigue siendo el valor INICIAL: quien declara es el capturista (RE.28), y lo cambia en la misma tarjeta.
 */
export function rolDeLectura(tipos: readonly string[] | null | undefined, uuid?: string | null): 'factura' | 'remision' | 'ticket' {
  const d = lecturaDice(tipos, uuid);
  return d === 'nada' ? 'factura' : d;
}

/**
 * `[RE.101.1]` **Lo que la lectura dice que es el papel**, sin el valor inicial: `nada` cuando no leyó un folio fiscal
 * ni reconoció una factura, una remisión o un ticket. `rolDeLectura` convierte `nada` en `factura` porque el tipo tiene
 * que nacer en algo (D5); la marca del SAT, en cambio, no puede afirmar sobre una factura que nadie vio.
 */
export type LecturaDice = 'factura' | 'remision' | 'ticket' | 'nada';

export function lecturaDice(tipos: readonly string[] | null | undefined, uuid?: string | null): LecturaDice {
  const t = new Set(tipos ?? []);
  if ((uuid && uuid.trim()) || t.has('factura')) return 'factura';
  if (t.has('remision') || t.has('vale')) return 'remision';
  if (t.has('ticket')) return 'ticket';
  return 'nada';
}

/**
 * `[RE.101]` La marca de un papel ya guardado: `marcaSat` sólo si es factura (D4) y su lectura no lo contradice.
 *
 * Hasta RE.101 el tipo nacía en `factura` y casi nadie lo cambiaba, así que guardado como factura hay de todo. Medido con
 * el motor contra prod el 2026-12-11: de lo que esperaba decisión, 845 papeles cuya lectura dice remisión o ticket
 * habrían salido «No está en el SAT», que afirma una factura que no es. Si la lectura contradice al tipo y no aparece
 * su CFDI, no lleva marca; si su CFDI aparece, se dice (es factura, o una persona la declaró así).
 *
 * `[RE.101.1]` Lo mismo cuando la lectura no dice nada (`nada`): medido con el motor contra prod el 2026-12-13, de **201**
 * papeles marcados «No está en el SAT» sólo **12** traían señal de factura (folio fiscal leído o factura reconocida);
 * los otros 189 eran notas de productores chicos, sólo nuestra orden de entrada o papeles ilegibles.
 */
export function marcaSatDelPapel(x: Parameters<typeof marcaSat>[0] & {
  /** El tipo guardado es factura y la entrada no es interna. */
  esFactura: boolean;
  /** Lo que dice su lectura (`lecturaDice`; `rolDeLectura` también sirve, pero nunca da `nada`). */
  lecturaDice: LecturaDice;
}): MarcaSat | null {
  if (!x.esFactura) return null;
  return marcaSatSegunLectura(marcaSat(x), x.lecturaDice);
}

/**
 * `[RE.101.1]` «No está» y «esperando» afirman que el papel ES una factura: sólo se dicen si la lectura lo muestra. Lo
 * que ya encontró su CFDI se dice siempre. Es la misma regla para el listado (`marcaSatDelPapel`) y para la tarjeta al
 * soltar el PDF, que recibe la marca de `identificar` y conoce lo que la lectura reconoció.
 */
export function marcaSatSegunLectura(m: MarcaSat | null, dice: LecturaDice): MarcaSat | null {
  if (dice !== 'factura' && (m === 'no_esta' || m === 'no_llega')) return null;
  return m;
}

/**
 * `[RE.101.1]` Por qué un papel guardado como factura queda sin marca: no apareció su CFDI y su lectura no muestra que
 * sea factura. Se dice en vez de callarlo: «sin marca» y «sin dato» no son lo mismo para quien revisa.
 *  · `ilegible`          — el lector no pudo leer el papel, o no hubo lector (manda sobre lo demás).
 *  · `solo_nuestra_hoja` — sólo se reconoció nuestra orden de entrada o de recepción: falta el papel del proveedor.
 *  · `sin_folio_fiscal`  — se leyó algo, pero ni un folio fiscal ni una factura.
 */
export type SatSinDato = 'ilegible' | 'solo_nuestra_hoja' | 'sin_folio_fiscal';

/** Las hojas que el lector reconoce y son NUESTRAS (no del proveedor). */
const HOJAS_NUESTRAS_DEL_LECTOR = new Set(['aplica_orden_entrada', 'orden_recepcion']);

export function satSinDatoDelPapel(x: {
  esFactura: boolean;
  dice: LecturaDice;
  sat: MarcaSat | null;
  tipos: readonly string[] | null | undefined;
  /** `ocr_status` de la lectura (`ok`; `ilegible` o `sin_key` cuando no se pudo leer). */
  ocrStatus?: string | null;
}): SatSinDato | null {
  if (!x.esFactura || x.sat !== null || x.dice !== 'nada') return null;
  // No se pudo leer manda aunque el lector haya reconocido algo: lo que sigue es volver a subir el papel. Cuenta todo
  // estado que no es `ok` (`ilegible`, `sin_key` cuando no hubo lector); sin estado es una lectura vieja y sigue abajo.
  if (x.ocrStatus && x.ocrStatus !== 'ok') return 'ilegible';
  const t = (x.tipos ?? []).filter((y) => !!y);
  if (t.length && t.every((y) => HOJAS_NUESTRAS_DEL_LECTOR.has(y))) return 'solo_nuestra_hoja';
  return 'sin_folio_fiscal';
}

/** `[RE.101.1]` El porqué en palabras, en la tarjeta al soltar el PDF. */
export const TEXTO_SAT_SIN_DATO: Record<SatSinDato, string> = {
  ilegible: 'no se pudo leer el papel',
  solo_nuestra_hoja: 'sólo se leyó nuestra hoja de entrada, no el papel del proveedor',
  sin_folio_fiscal: 'no se leyó un folio fiscal',
};

/** `[RE.101.1]` El mismo porqué, corto, para la celda «Factura» del renglón (cabe en la columna angosta). */
export const ETIQUETA_SAT_SIN_DATO: Record<SatSinDato, string> = {
  ilegible: 'no se pudo leer',
  solo_nuestra_hoja: 'sólo nuestra hoja',
  sin_folio_fiscal: 'folio fiscal sin leer',
};

/** `[RE.101]` El rótulo corto de la marca: la fila de Captura y la bandeja dicen lo mismo. */
export const ETIQUETA_MARCA_SAT: Record<MarcaSat, string> = {
  ligada: 'Ligada al SAT',
  por_confirmar: 'SAT por confirmar',
  no_llega: 'Esperando su CFDI',
  no_esta: 'No está en el SAT',
};

/**
 * `[RE.35.5]` Conteos sobre el universo del listado (alcance + periodo, sin el filtro de bandeja ni
 * la búsqueda): son los números de la Bandeja y del Hallazgo.
 */
export interface ExpedienteConteos {
  por_cubo: Record<ExpedienteCubo, number>;
  por_hallazgo: Record<ExpedienteHallazgo, number>;
  /** Cuánto tardó el cálculo por lote (se declara: es lo que cuesta tener la bandeja). */
  ms: number;
}

/** Qué documento subió el auxiliar. */
export type ExpedienteDocTipo = 'factura' | 'remision' | 'ninguno';

/**
 * Cómo se encontró el CFDI de la entrada. Exactas: `asignado`, `uuid`, `uuid_corregido`, `rfc_folio` y
 * `folio_total` (dos llaves impresas e independientes, con candidato único). `rfc_importe` y
 * `total_fecha` son SUGERENCIA: las tiene que confirmar una persona.
 */
export type ExpedienteLigaMetodo =
  | 'asignado'        // ya confirmado antes en fiscal.cfdi_assignments
  | 'uuid'            // el UUID leído del documento existe tal cual
  | 'uuid_corregido'  // el UUID leído difiere en <= 3 caracteres de uno solo existente
  | 'rfc_folio'       // RFC + folio de la factura
  | 'folio_total'     // folio + total
  | 'rfc_importe'     // RFC + importe (del papel o de la entrada)
  | 'nombre_importe'  // [RE.59] nombre del emisor + importe de la entrada (el RFC no sirve en ningún lado); sugerencia
  | 'total_fecha';    // total + fecha cercana

export interface ExpedienteLiga {
  metodo: ExpedienteLigaMetodo;
  exacta: boolean;
  /** Cuántos CFDI cumplían la llave usada (1 = sin ambigüedad). */
  candidatos: number;
}

/** El estado de un check. `null` = no aplica o no se pudo medir (se DECLARA, no se dibuja como verde). */
export type ExpedienteCheckEstado = 'ok' | 'falla' | 'aviso' | 'no_aplica' | 'sin_medir';

export type ExpedienteCheckGrupo = 'identificacion' | 'fiscal' | 'entrada';

export interface ExpedienteCheck {
  /** Clave estable (`F1_receptor`, `E1_cuadre`…): la usa la bitácora de decisiones (RE.37). */
  clave: string;
  grupo: ExpedienteCheckGrupo;
  etiqueta: string;
  /** Valor mostrado (del CFDI para lo fiscal, de Kepler para lo de la entrada). */
  valor: string | null;
  /** Lo que se esperaba, en palabras. */
  esperado: string | null;
  estado: ExpedienteCheckEstado;
  nota: string | null;
  /** Si falla, ¿impide que la entrada pase sola? Los avisos no bloquean. */
  bloquea: boolean;
}

/** Los datos fiscales del CFDI, tal cual los trae ContPAQi. */
export interface ExpedienteCfdi {
  uuid: string;
  serie: string | null;
  folio: string | null;
  fecha: string | null;
  fecha_timbrado: string | null;
  emisor_rfc: string;
  emisor_nombre: string | null;
  emisor_regimen: string | null;
  receptor_rfc: string | null;
  receptor_regimen: string | null;
  uso_cfdi: string | null;
  metodo_pago: string | null;
  forma_pago: string | null;
  moneda: string | null;
  tipo_cambio: number | null;
  subtotal: number | null;
  descuento: number | null;
  total: number;
  total_trasladados: number | null;
  total_retenidos: number | null;
  iva_trasladado: number | null;
  ieps_trasladado: number | null;
  /** `true` si algún traslado de IEPS es por CUOTA (se acredita, no se va al costo). */
  ieps_por_cuota: boolean;
  lugar_expedicion: string | null;
  /** `desconocido` en lo que llega de ContPAQi: nadie verificó la cancelación. */
  estatus_sat: string;
}

/** Lo que se leyó del documento subido (sólo llaves de identificación). */
export interface ExpedienteLectura {
  uuid: string | null;
  folio: string | null;
  rfc: string | null;
  total: number | null;
  fecha: string | null;
  ocr_status: string | null;
  /**
   * `[RE.35.7]` Lo que da valor al papel: el sello de recibido y la firma de quien recibió.
   * `null` = no se distingue o la lectura es anterior a RE.35.7 (no bloquea).
   */
  sello?: boolean | null;
  firma?: boolean | null;
  sello_evidencia?: string | null;
}

/**
 * `[RE.95]` Qué dijo la SEGUNDA lectura del papel, la que corre sola cuando el total de la primera no cuadra con
 * Kepler (pedido de Francisco, 2026-12-02: *«cuando da un dato erróneo, activar una segunda lectura con IA para
 * validar el error»*). La primera es la de siempre (rápida, al subir); ésta la hace un modelo más capaz, A CIEGAS:
 * no se le dice cuánto «debería» decir el papel, para que su acuerdo con Kepler sea un testigo y no un eco.
 *
 * · `corrige`   — su total (de la factura o remisión del PROVEEDOR) cuadra con Kepler: la primera leyó mal y la
 *                 lectura guardada ya es la segunda (la primera queda en `primera_total`, como procedencia).
 * · `confirma`  — leyó lo mismo que la primera: la diferencia contra Kepler está en el papel, no en la lectura.
 * · `difiere`   — no coincide ni con la primera ni con Kepler: el total se verifica a ojo.
 * · `sin_total` — no encontró el total del documento del proveedor (o sólo vio nuestras hojas).
 */
export type ResultadoSegundaLectura = 'corrige' | 'confirma' | 'difiere' | 'sin_total';

/** `[RE.95]` Si la segunda lectura se pudo hacer. Todo lo que no es `leida` se declara con su motivo. */
export type EstadoSegundaLectura = 'leida' | 'ilegible' | 'rechazada' | 'incompleta' | 'fallida' | 'sin_archivo';

export interface SegundaLecturaResumen {
  estado: EstadoSegundaLectura;
  /** `null` cuando no hubo lectura (`estado` distinto de `leida`). */
  resultado: ResultadoSegundaLectura | null;
  /** El total que leyó la segunda lectura, con impuestos (el «Total» impreso). */
  total: number | null;
  /** El total que había leído la PRIMERA lectura (antes de corregir). */
  primera_total: number | null;
  uuid: string | null;
  /** El renglón del papel donde leyó el total, tal cual (para verificarlo a ojo). */
  evidencia: string | null;
  modelo: string;
  /** ISO del momento de la lectura. */
  at: string;
  motivo: string | null;
}

/**
 * `[RE.86]` La factura de esta entrada es COMPARTIDA: se ligó con motivo a una factura que ya citan otras entradas.
 * El expediente compara el GRUPO (todas sus entradas y sus notas de Kepler) contra el total del CFDI.
 */
export interface FacturaCompartidaExpediente {
  motivo: string | null;
  entradas: Array<{ sucursal: string; folio: string; monto: number | null }>;
  /** Lo que se comparó contra la factura: la suma de las entradas del grupo. */
  monto_grupo: number;
}

export interface ReceiptExpediente {
  sucursal: string;
  folio: string;
  doc_tipo: ExpedienteDocTipo;
  cubo: ExpedienteCubo;
  /** Por qué no pasa sola, en palabras (vacío si `cubo = 'auto'`). */
  motivos: string[];
  checks: ExpedienteCheck[];
  cfdi: ExpedienteCfdi | null;
  liga: ExpedienteLiga | null;
  lectura: ExpedienteLectura | null;
  /** Total de la entrada en Kepler (con impuestos). */
  monto_entrada: number;
  /** factura − entrada (null sin factura). */
  diferencia: number | null;
  /**
   * `[RE.35.2]` Con qué reglas se evaluó: `factura` (CFDI + fiscal) o `remision` (cuadre con el total del
   * papel, OC y fecha). Una factura cuyo proveedor no tiene CFDI en ContPAQi se evalúa como remisión.
   */
  via: 'factura' | 'remision';
  /** `[RE.35.5]` Qué hacer y con quién (mismo cálculo que la fila del listado). */
  hallazgos: ExpedienteHallazgo[];
  /**
   * `[RE.35.2]` La nota de crédito que hizo cuadrar una factura mayor que la entrada. `[RE.62]` Sólo una
   * nota cuyo CFDI relaciona ESTA factura (y a ninguna otra); si fueron varias, `total` es la suma y
   * `uuid` las une con « + ». Una nota que sólo casa por importe NO llega aquí: va como motivo de E1.
   */
  nota_credito: { uuid: string; total: number; fecha: string | null } | null;
  /** `[RE.63]` Dónde está la rebaja: Kepler, CFDI, los dos o ninguno (opcional: respuestas anteriores no lo traen). */
  notas_lados?: ExpedienteNotasLados;
  /** La regla y la versión que dieron el veredicto (sello de ADR-085). */
  regla: string;
  /** Tolerancia aplicada al cuadre. */
  tolerancia: { pct: number; abs: number };
  /** `[RE.86]` La factura es compartida con otras entradas (liga con motivo); `null`/ausente si no. */
  factura_compartida?: FacturaCompartidaExpediente | null;
}

/**
 * `[RE.35.3]` Entradas sin orden de compra, por quién las capturó en Kepler —
 * `GET /finance/goods-receipts/sin-oc`. Es el correctivo AL ORIGEN (ADR-085): la OC es obligatoria sin
 * excepción, y lo que la mejora es que la captura la registre, no aflojar la regla.
 * ⚠️ Kepler guarda quién CAPTURÓ el vale de entrada, no quién pidió la mercancía.
 */
export interface EntradasSinOcFila {
  sucursal: string;
  /** Usuario de Kepler que capturó el vale (`null` si Kepler no lo trae, p. ej. Wincaja). */
  usuario: string | null;
  entradas: number;
  sin_oc: number;
  monto_sin_oc: number;
}

export interface EntradasSinOcResumen {
  desde: string;
  hasta: string;
  filas: EntradasSinOcFila[];
  total_entradas: number;
  total_sin_oc: number;
  monto_sin_oc: number;
}

// ═══════════════════════════ [RE.35.7] Captura por lote: identificar la entrada ═══════════════════════════

/** Lo leído de UN papel escaneado (lo que manda la pantalla para identificar su entrada). */
export interface IdentificarLectura {
  uuid?: string | null;
  rfc?: string | null;
  proveedor?: string | null;
  folio?: string | null;
  total?: number | null;
  fecha?: string | null;
  sello?: boolean | null;
  firma?: boolean | null;
}

/** Una entrada de Kepler que puede ser la de ese papel. */
export interface IdentificacionCandidata {
  sucursal: string;
  folio: string;
  receipt_date: string | null;
  proveedor_nombre: string | null;
  proveedor_rfc: string | null;
  oc_folio: string | null;
  monto: number;
  /** total del documento (CFDI, o lo leído) − entrada. */
  diferencia: number;
  /** El proveedor de la entrada es el emisor (por RFC o por nombre). null = no se pudo comparar. */
  proveedor_ok: boolean | null;
  /** Documentos ya adjuntos a esa entrada. */
  deposits: number;
  /**
   * `[RE.43.1]` `false` = se halló por el folio del PROVEEDOR (`referencia` de Kepler) y su importe
   * NO cuadra con lo leído (el OCR pudo leer mal el total). Nunca sale «listo» así. Ausente = se
   * halló por importe, como siempre.
   */
  importe_ok?: boolean;
}

export type IdentificacionConfianza = 'listo' | 'revisar' | 'elegir' | 'sin_entrada';

export type IdentificacionMotivo =
  | 'todo_coincide'
  | 'sin_cfdi'
  | 'liga_sugerida'
  | 'proveedor_sin_confirmar'
  | 'sin_sello'
  | 'sin_firma'
  | 'sello_no_visible'
  | 'ya_tiene_papel'
  | 'varias_entradas'
  | 'otras_parecidas'
  | 'fecha_lejana'
  | 'sin_lectura'
  | 'sin_candidatas'
  | 'importe_no_cuadra';

/**
 * `POST /finance/goods-receipts/identificar`. El papel identifica (UUID, RFC, folio, total), el CFDI
 * de ContPAQi informa (total y emisor), y con eso se buscan las entradas de Kepler que cuadran.
 * ⛔ Nada se guarda aquí: «listo» sólo significa que la propuesta viene pre-marcada.
 */
export interface IdentificacionEntrada {
  cfdi: { uuid: string; emisor_rfc: string; emisor_nombre: string | null; folio: string | null; total: number; fecha: string | null } | null;
  liga: ExpedienteLiga | null;
  candidatas: IdentificacionCandidata[];
  confianza: IdentificacionConfianza;
  /** La entrada propuesta (null en «elegir» y «sin_entrada»). */
  propuesta: { sucursal: string; folio: string } | null;
  /** Todo lo que impide «listo», en orden. Vacío si es «listo». */
  motivos: IdentificacionMotivo[];
  /**
   * `[RE.101]` La marca del SAT del papel, sólo con lo leído (`marcaSat`). `null` = no se leyó ni UUID, ni RFC, ni
   * total: no hubo con qué buscar. Ausente en respuestas anteriores a RE.101.
   */
  sat?: MarcaSat | null;
}

/** Texto corto que explica POR QUÉ la fila quedó como quedó (pantalla y servidor dicen lo mismo). */
export function textoMotivoIdentificacion(m: IdentificacionMotivo): string {
  switch (m) {
    case 'todo_coincide': return 'CFDI exacto, una entrada que cuadra, sello y firma';
    case 'sin_cfdi': return 'Sin CFDI en ContPAQi que lo confirme';
    case 'liga_sugerida': return 'CFDI sugerido (no exacto): confírmalo';
    case 'proveedor_sin_confirmar': return 'El proveedor de la entrada no se pudo confirmar';
    case 'sin_sello': return 'El papel no trae sello de recibido';
    case 'sin_firma': return 'El papel no trae firma de quien recibió';
    case 'sello_no_visible': return 'No se distinguió el sello o la firma';
    case 'ya_tiene_papel': return 'Esa entrada ya tiene documento: confirma';
    case 'varias_entradas': return 'Varias entradas posibles: elige';
    case 'fecha_lejana': return 'La entrada está lejos de la fecha de la factura: confirma';
    case 'otras_parecidas': return 'Hay otras entradas del mismo proveedor e importe: confirma la fecha';
    case 'sin_lectura': return 'No se leyó ni el total ni el UUID';
    case 'sin_candidatas': return 'Ninguna entrada de Kepler cuadra';
    case 'importe_no_cuadra': return 'Se halló por el folio del proveedor, pero el importe no cuadra: confirma el total';
  }
}

/**
 * `[RE.85]` **La misma factura, citada por varias entradas.** Una entrada de Kepler nombra en su referencia
 * (`kdm1.c11`, «0-F-319») la factura del proveedor. Cuando OTRA entrada del mismo proveedor cita la misma, el
 * panel muestra la cadena completa: las entradas, las devoluciones y notas que Kepler les aplicó, y lo que neta
 * contra el CFDI. El caso (CEDIS, PAF, factura GDL/319): la entrada 0010129 la registra completa, la devolución
 * 0000209 descuenta una caja que faltó, y la 0010302 vuelve a cargar esa caja cuando llega, sin factura propia.
 *
 * ⛔ **Cada movimiento dice POR QUÉ se hizo** (Edgar, 2026-11-23). `motivo_origen`:
 *  · `kepler`   — el motivo que escribió quien capturó (sin la condición de pago que lo antecede);
 *  · `derivado` — Kepler no trae motivo y se dedujo del dato (lo que entró es lo que se descontó antes);
 *  · `sin_motivo` — ni lo uno ni lo otro: se DECLARA, nunca se deja en blanco.
 */
export interface MovimientoDeFactura {
  tipo: 'entrada' | 'devolucion' | 'nota';
  folio: string;
  fecha: string | null;
  /** Lo que mueve la deuda con el proveedor: + la entrada, − la devolución o nota. */
  importe: number;
  motivo: string | null;
  motivo_origen: 'kepler' | 'derivado' | 'sin_motivo';
  /** La entrada que se está viendo. */
  es_esta: boolean;
  /** Devolución o nota: la entrada a la que Kepler la aplicó. */
  aplicada_a: string | null;
}

/**
 * `[RE.86]` La liga COMPARTIDA de esta entrada (con motivo): su documento es la factura de otra entrada. `null` si
 * no tiene. Quién la ligó y por qué van siempre: sin motivo no existe (la base lo exige).
 */
export interface FacturaCompartidaLiga {
  cfdi_uuid: string;
  serie: string | null;
  folio: string | null;
  motivo: string;
  por: string | null;
  fecha: string | null;
}

/** `[RE.86]` Lo que devuelve ligar una entrada a una factura compartida. */
export interface LigaCompartidaCreada { id: string; cfdi_uuid: string; motivo: string; por: string | null }
/** `[RE.86]` Lo que devuelve deshacer esa liga. */
export interface LigaCompartidaDeshecha { desligadas: number }

/** Una entrada de Kepler con su total, para sumar las que comparten una factura. */
export interface EntradaConMonto { sucursal: string; folio: string; monto: number }

/**
 * `[RE.88]` El PDF que se quiere subir ya está en OTRA entrada del mismo proveedor, y las dos citan en Kepler la misma
 * factura (CEDIS 0010285 y 0010295 de Relámpago, `0-F-1979`). No es un error de la persona: la mercancía llegó en dos
 * entradas. Se le dice eso y lo que suman contra la factura, para que quien valida decida ligarla CON MOTIVO (RE.86).
 */
export interface MismaFacturaDuplicado {
  /** La referencia de Kepler que citan las dos («0-F-1979»). */
  referencia: string;
  /** La entrada que ya tiene el PDF. */
  hermana: EntradaConMonto;
  /** Otras entradas ya ligadas a esa factura con motivo (sin contar estas dos). */
  otras_ligadas: EntradaConMonto[];
  /** El total de Kepler de la entrada a la que se quiere subir. */
  monto_entrada: number;
  /** Esta + la hermana + las otras ligadas. */
  suma_entradas: number;
  /** El CFDI de esa factura si está en ContPAQi como recibida vigente; `null` si no. */
  cfdi_uuid: string | null;
  /** Total de la factura: del SAT, o el leído del papel si el CFDI no está. */
  factura_total: number | null;
  factura_fuente: 'sat' | 'papel' | null;
  /** `suma_entradas − factura_total`; `null` sin total. Distinto de 0 = algo de una entrada no viene en la factura. */
  diferencia: number | null;
  /** Por qué todavía NO se puede ligar (lo dice tal cual la pantalla); `null` = se puede, con permiso de validar. */
  no_se_puede: string | null;
}

export interface MismaFactura {
  /** La referencia tal como la trae Kepler («0-F-319»). */
  referencia: string;
  movimientos: MovimientoDeFactura[];
  /** Σ entradas − Σ devoluciones y notas: lo que Kepler debe por esta factura. */
  neto_kepler: number;
  /** El CFDI ligado a alguna de las entradas (el primero con liga); `null` = ninguna tiene CFDI ligado. */
  cfdi: { uuid: string; serie: string | null; folio: string | null; total: number } | null;
  /** `neto_kepler − cfdi.total`; `null` sin CFDI. */
  diferencia: number | null;
}
