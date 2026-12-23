// ── [CML.P1] Recolección con su documento ──────────────────────────────────────────────────────
// Autorizado por Edgar (2026-12-18, ficha «qué le falta al calculador», P1). En las hojas de nov-2026,
// hubo recolecciones y compras pagadas sin ningún documento. Una recolección sólo se paga si
// trae su comprobante y una tarifa fijada; si no, se RETIENE (no se descarta): queda a la vista hasta
// que alguien la complete o la libere con motivo. Regla pura: la usan el servidor y la app del chofer.

/** Lo que el chofer trae de la recolección. */
export type TipoComprobanteRecoleccion = 'factura' | 'ticket' | 'sin_documento';

export const TIPO_COMPROBANTE_LABEL: Record<TipoComprobanteRecoleccion, string> = {
  factura: 'Factura (folio fiscal)',
  ticket: 'Ticket de compra',
  sin_documento: 'No traje documento',
};

/** La tarifa de la recolección en `config_finance` (dueño y vigencia: `tarifas-fijas.logic`). */
export const TARIFA_RECOLECCION_KEY = 'tarifa_recoleccion';

/** Días que se espera a que la factura aparezca en `fiscal.cfdis` (la descarga del SAT llega tarde). */
export const DIAS_ESPERA_CFDI = 5;

/** Días de diferencia aceptados entre la fecha de la factura y la de la recolección. */
export const DIAS_TOLERANCIA_FECHA_CFDI = 3;

export type MotivoRecoleccionRetenida =
  | 'sin_documento' | 'sin_foto' | 'folio_invalido' | 'folio_repetido' | 'sin_orden_de_compra'
  | 'factura_no_llega' | 'esperando_factura' | 'factura_de_otro' | 'fecha_no_coincide' | 'tarifa_sin_fijar'
  | 'ticket_incompleto' | 'ticket_repetido' | 'orden_repetida';

export const MOTIVO_RECOLECCION_LABEL: Record<MotivoRecoleccionRetenida, string> = {
  sin_documento: 'Sin documento',
  sin_foto: 'Falta la foto del comprobante',
  folio_invalido: 'El folio fiscal no es válido',
  folio_repetido: 'El folio fiscal ya se usó en otra recolección',
  sin_orden_de_compra: 'El ticket no está ligado a una orden de compra',
  factura_no_llega: 'La factura no llegó del SAT',
  esperando_factura: 'Esperando la factura del SAT',
  factura_de_otro: 'La factura no es a nombre de la empresa',
  fecha_no_coincide: 'La fecha de la factura no coincide',
  tarifa_sin_fijar: 'La tarifa de recolección no está fijada',
  ticket_incompleto: 'Al ticket le falta el folio o el total',
  ticket_repetido: 'Ese ticket ya está en otra recolección',
  orden_repetida: 'Esa orden de compra ya está en otra recolección',
};

/** Lo capturado de una recolección. Fechas `YYYY-MM-DD`. */
export interface RecoleccionCapturada {
  fecha: string;
  tipo: TipoComprobanteRecoleccion;
  /** Folio fiscal (UUID del timbre), sólo en factura. */
  cfdi_uuid?: string | null;
  /** La llave del archivo de la foto en el almacenamiento; `null` = no se subió. */
  foto?: string | null;
  /** Folio de la orden de compra; obligatorio en ticket. */
  orden_compra?: string | null;
  /**
   * Lo que dice el ticket: lo PROPONE el OCR (`extractExpenseReceipt`) y la persona lo confirma o corrige.
   * Con esto se arma la llave que impide cobrar el mismo ticket dos veces (`llaveDeTicket`).
   */
  ticket?: { rfc?: string | null; comercio?: string | null; folio?: string | null; total?: number | null } | null;
}

/**
 * Lo que ya está en OTRAS recolecciones, normalizado: folios fiscales (`normalizarFolioFiscal`),
 * llaves de ticket (`llaveDeTicket`) y órdenes de compra (`normalizarOrdenDeCompra`).
 */
export interface YaRegistrados {
  folios_fiscales: ReadonlySet<string>;
  tickets: ReadonlySet<string>;
  ordenes_compra: ReadonlySet<string>;
}

const texto = (s: string | null | undefined): string =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** La orden de compra como se compara: sólo letras y números, en mayúsculas. `null` si viene vacía. */
export function normalizarOrdenDeCompra(s: string | null | undefined): string | null {
  return texto(s) || null;
}

/**
 * `[CML.P1]` La llave de un ticket: quién lo emite (RFC o, si no se lee, el comercio) + folio + fecha + total
 * al centavo. `null` si falta el folio, el total o quién lo emite: sin llave no se puede saber si se repite.
 */
export function llaveDeTicket(r: Pick<RecoleccionCapturada, 'fecha' | 'ticket'>): string | null {
  const emisor = texto(r.ticket?.rfc) || texto(r.ticket?.comercio);
  const folio = texto(r.ticket?.folio);
  const total = Number(r.ticket?.total);
  if (!emisor || !folio || !Number.isFinite(total) || !(total > 0)) return null;
  return `${emisor}|${folio}|${r.fecha}|${Math.round(total * 100)}`;
}

/** La factura tal como está en `fiscal.cfdis`; `null` = todavía no está. */
export interface CfdiEncontrado {
  fecha: string;
  /** El receptor es la empresa (RFC del tenant). */
  receptor_es_nuestro: boolean;
}

export interface DictamenDeRecoleccion {
  /** `true` = entra a la catorcena con `importe`. */
  se_paga: boolean;
  importe: number;
  retencion: { motivo: MotivoRecoleccionRetenida; detalle: string; en_bandeja: boolean } | null;
}

const UUID_CFDI = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;

/** El folio fiscal como se compara: sin espacios y en mayúsculas. `null` si no tiene forma de UUID. */
export function normalizarFolioFiscal(s: string | null | undefined): string | null {
  const t = String(s ?? '').replace(/\s+/g, '').toUpperCase();
  return UUID_CFDI.test(t) ? t : null;
}

const diasEntre = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/**
 * `[CML.P1]` La regla, en un solo lugar: ¿se paga esta recolección?
 *
 * - `ya`: lo que ya está en OTRAS recolecciones (folios fiscales, tickets y órdenes de compra).
 *   ⛔ El OCR sólo propone los datos (ADR-016): un folio fiscal inventado por el modelo (`[RE.58]`) no existe en
 *   `fiscal.cfdis` y se retiene; el control de repetidos se hace aquí, con datos confirmados.
 * - `cfdi`: lo que dice `fiscal.cfdis` de ese folio, o `null` si no está.
 * - `tarifa`: la vigente el día de la recolección; `null` o 0 = sin fijar (no se inventa un monto).
 * - `hoy`: `YYYY-MM-DD`, para medir la espera de la factura.
 */
export function dictamenDeRecoleccion(
  r: RecoleccionCapturada, ya: YaRegistrados, cfdi: CfdiEncontrado | null, tarifa: number | null, hoy: string,
): DictamenDeRecoleccion {
  const retiene = (motivo: MotivoRecoleccionRetenida, detalle: string, en_bandeja = true): DictamenDeRecoleccion =>
    ({ se_paga: false, importe: 0, retencion: { motivo, detalle, en_bandeja } });

  if (r.tipo === 'sin_documento') return retiene('sin_documento', 'No trae factura ni ticket: no se paga hasta que alguien la libere con motivo.');
  if (!r.foto) return retiene('sin_foto', 'Sube la foto del comprobante.');

  if (r.tipo === 'ticket') {
    const oc = normalizarOrdenDeCompra(r.orden_compra);
    if (!oc) return retiene('sin_orden_de_compra', 'Un ticket se paga ligado a la orden de compra que lo pidió.');
    const llave = llaveDeTicket(r);
    if (!llave) return retiene('ticket_incompleto', 'Captura el folio, el total y quién emite el ticket (si el OCR no los leyó).');
    if (ya.tickets.has(llave)) return retiene('ticket_repetido', 'Ese ticket (mismo emisor, folio, fecha y total) ya está en otra recolección.');
    if (ya.ordenes_compra.has(oc)) return retiene('orden_repetida', `La orden de compra ${r.orden_compra?.trim()} ya está en otra recolección.`);
  } else {
    const folio = normalizarFolioFiscal(r.cfdi_uuid);
    if (!folio) return retiene('folio_invalido', 'El folio fiscal tiene 36 caracteres con guiones (8-4-4-4-12).');
    if (ya.folios_fiscales.has(folio)) return retiene('folio_repetido', `El folio ${folio} ya está en otra recolección.`);
    if (!cfdi) {
      const dias = diasEntre(r.fecha, hoy);
      return dias > DIAS_ESPERA_CFDI
        ? retiene('factura_no_llega', `El folio ${folio} no aparece en las facturas recibidas después de ${DIAS_ESPERA_CFDI} días.`)
        : retiene('esperando_factura', `Esperando que la factura llegue del SAT (día ${Math.max(dias, 0)} de ${DIAS_ESPERA_CFDI}).`, false);
    }
    if (!cfdi.receptor_es_nuestro) return retiene('factura_de_otro', `La factura ${folio} no es a nombre de la empresa.`);
    if (Math.abs(diasEntre(cfdi.fecha.slice(0, 10), r.fecha)) > DIAS_TOLERANCIA_FECHA_CFDI) {
      return retiene('fecha_no_coincide', `La factura es del ${cfdi.fecha.slice(0, 10)} y la recolección del ${r.fecha}.`);
    }
  }

  if (tarifa == null || !(tarifa > 0)) return retiene('tarifa_sin_fijar', 'Falta que se autorice la tarifa de recolección.');
  return { se_paga: true, importe: Math.round(tarifa * 100) / 100, retencion: null };
}
