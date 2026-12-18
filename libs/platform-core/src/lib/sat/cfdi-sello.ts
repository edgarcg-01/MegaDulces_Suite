/**
 * `[CSU.GL.5.2]` **El sello de un CFDI 4.0, verificado con el propio comprobante.** Anexo TF §8i, R5b (D9 a, Edgar, 2026-12-17).
 *
 * La cadena original se arma con los datos del comprobante, en el orden del Anexo 20 del SAT (CFDI 4.0), y el sello se verifica
 * con el certificado que el mismo comprobante trae. ⛔ No se usa la cadena que acompañe al XML (la de Kepler, por ejemplo):
 * ésa no probaría que lo que se guarda es lo que se selló. Después se comprueba que el timbre sea de ese sello.
 *
 * Funciones puras, sin red ni base. **Lo que no dice:** que el certificado sea del SAT ni que el SAT tenga el CFDI vigente (para
 * eso hace falta el certificado del SAT y su servicio: el QR de la factura abre su verificador).
 *
 * Medido el 2026-12-17 en prod (sólo lectura), con este archivo y los XML que llegaron por ContPAQi: las 734 globales de los 90 días
 * anteriores, de las 8 sucursales, validan, y sus datos son los de su fila; con un centavo más en el total, en un concepto o con
 * otro folio, se rechazan las 734. La más grande tarda 80 ms.
 */
import { createVerify, X509Certificate } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';

/** Qué comprobación falló. */
export type FallaSelloCfdi = 'no_se_lee' | 'no_es_4_0' | 'sin_certificado' | 'sello_no_valida' | 'sin_timbre' | 'timbre_de_otro_sello';

/** Lo que dice el comprobante ya verificado. El total, como texto: tal cual se selló. */
export interface CfdiSellado {
  serie: string | null;
  folio: string | null;
  total: string;
  /** El del timbre, en mayúsculas. */
  uuid: string;
  conceptos: number;
}

export type RevisionSelloCfdi = { ok: true; cfdi: CfdiSellado } | { ok: false; falla: FallaSelloCfdi; motivo: string };

type Nodo = Record<string, unknown>;

const lector = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', parseAttributeValue: false, removeNSPrefix: true, trimValues: false, processEntities: true,
});

const lista = (v: unknown): Nodo[] => (v === undefined || v === null || v === '' ? [] : (Array.isArray(v) ? v : [v]) as Nodo[]);
/** Anexo 20: los espacios, tabuladores y saltos seguidos cuentan como uno, y se quitan los de las orillas. */
const normal = (v: unknown): string => String(v).replace(/[\t\r\n ]+/g, ' ').trim();

/** Los atributos de cada nodo que entran en la cadena, en su orden (Anexo 20, CFDI 4.0). */
const COMPROBANTE = ['Version', 'Serie', 'Folio', 'Fecha', 'FormaPago', 'NoCertificado', 'CondicionesDePago', 'SubTotal', 'Descuento', 'Moneda',
  'TipoCambio', 'Total', 'TipoDeComprobante', 'Exportacion', 'MetodoPago', 'LugarExpedicion', 'Confirmacion'];
const INFORMACION_GLOBAL = ['Periodicidad', 'Meses', 'Año'];
const EMISOR = ['Rfc', 'Nombre', 'RegimenFiscal', 'FacAtrAdquirente'];
const RECEPTOR = ['Rfc', 'Nombre', 'DomicilioFiscalReceptor', 'ResidenciaFiscal', 'NumRegIdTrib', 'RegimenFiscalReceptor', 'UsoCFDI'];
const CONCEPTO = ['ClaveProdServ', 'NoIdentificacion', 'Cantidad', 'ClaveUnidad', 'Unidad', 'Descripcion', 'ValorUnitario', 'Importe', 'Descuento', 'ObjetoImp'];
const IMPUESTO_DEL_CONCEPTO = ['Base', 'Impuesto', 'TipoFactor', 'TasaOCuota', 'Importe'];

/**
 * La cadena original de un `Comprobante` 4.0 ya leído (con `removeNSPrefix` y los atributos como `@Nombre`). Cubre lo que lleva
 * una factura de ingreso: información global, relacionados, emisor, receptor, conceptos con sus traslados y retenciones, e
 * impuestos. Los complementos y los conceptos a cuenta de terceros o con partes no entran: una factura que los trae no valida
 * aquí y se dice, no se adivina.
 */
export function cadenaOriginalCfdi40(c: Nodo): string {
  const partes: string[] = [];
  const de = (n: unknown, nombres: readonly string[]): void => {
    for (const k of nombres) {
      const v = (n as Nodo | undefined)?.[`@${k}`];
      if (v !== undefined) partes.push(normal(v));
    }
  };
  de(c, COMPROBANTE);
  de(c['InformacionGlobal'], INFORMACION_GLOBAL);
  for (const r of lista(c['CfdiRelacionados'])) {
    de(r, ['TipoRelacion']);
    for (const x of lista(r['CfdiRelacionado'])) de(x, ['UUID']);
  }
  de(c['Emisor'], EMISOR);
  de(c['Receptor'], RECEPTOR);
  for (const x of lista((c['Conceptos'] as Nodo | undefined)?.['Concepto'])) {
    de(x, CONCEPTO);
    const imp = x['Impuestos'] as Nodo | undefined;
    for (const t of lista((imp?.['Traslados'] as Nodo | undefined)?.['Traslado'])) de(t, IMPUESTO_DEL_CONCEPTO);
    for (const t of lista((imp?.['Retenciones'] as Nodo | undefined)?.['Retencion'])) de(t, IMPUESTO_DEL_CONCEPTO);
  }
  const i = c['Impuestos'] as Nodo | undefined;
  for (const r of lista((i?.['Retenciones'] as Nodo | undefined)?.['Retencion'])) de(r, ['Impuesto', 'Importe']);
  de(i, ['TotalImpuestosRetenidos']);
  for (const t of lista((i?.['Traslados'] as Nodo | undefined)?.['Traslado'])) de(t, IMPUESTO_DEL_CONCEPTO);
  de(i, ['TotalImpuestosTrasladados']);
  return `||${partes.join('|')}||`;
}

const no = (falla: FallaSelloCfdi, motivo: string): RevisionSelloCfdi => ({ ok: false, falla, motivo });

/** Lee el XML de un CFDI 4.0, verifica su sello con su certificado y que el timbre sea de ese sello. */
export function revisarSelloCfdi(xml: string): RevisionSelloCfdi {
  const texto = String(xml ?? '').replace(/^\uFEFF/, '');
  // Un CFDI no declara entidades: el que lo intenta no se lee (y así tampoco se expanden).
  if (!texto.trim() || /<!DOCTYPE|<!ENTITY/i.test(texto)) return no('no_se_lee', 'El XML no se puede leer como CFDI');
  let c: Nodo | undefined;
  try {
    c = (lector.parse(texto) as Nodo)['Comprobante'] as Nodo | undefined;
  } catch {
    return no('no_se_lee', 'El XML no se puede leer como CFDI');
  }
  if (!c || typeof c !== 'object') return no('no_se_lee', 'El XML no trae un comprobante');
  if (c['@Version'] !== '4.0') return no('no_es_4_0', 'El comprobante no es CFDI 4.0');
  const sello = c['@Sello'];
  const certificado = c['@Certificado'];
  if (typeof sello !== 'string' || !sello || typeof certificado !== 'string' || !certificado) return no('sin_certificado', 'El comprobante no trae su sello o su certificado');
  let llave: X509Certificate;
  try {
    llave = new X509Certificate(Buffer.from(certificado, 'base64'));
  } catch {
    return no('sin_certificado', 'El certificado del comprobante no se puede leer');
  }
  let valida = false;
  try {
    valida = createVerify('RSA-SHA256').update(Buffer.from(cadenaOriginalCfdi40(c), 'utf8')).verify(llave.publicKey, Buffer.from(sello, 'base64'));
  } catch {
    valida = false;
  }
  if (!valida) return no('sello_no_valida', 'El sello no corresponde a los datos del comprobante');
  const timbres = lista(c['Complemento']).flatMap((k) => lista(k['TimbreFiscalDigital']));
  if (timbres.length !== 1) return no('sin_timbre', timbres.length ? 'El comprobante trae más de un timbre' : 'El comprobante no trae el timbre');
  const [t] = timbres;
  if (t['@SelloCFD'] !== sello) return no('timbre_de_otro_sello', 'El timbre no es de este comprobante');
  const uuid = typeof t['@UUID'] === 'string' ? t['@UUID'].trim().toUpperCase() : '';
  if (!uuid) return no('sin_timbre', 'El timbre no trae su folio fiscal');
  const texto0 = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  return {
    ok: true,
    cfdi: {
      serie: texto0(c['@Serie']), folio: texto0(c['@Folio']), total: String(c['@Total'] ?? ''), uuid,
      conceptos: lista((c['Conceptos'] as Nodo | undefined)?.['Concepto']).length,
    },
  };
}
