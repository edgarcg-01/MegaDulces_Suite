/**
 * `[CSU.GL.5.2]` **Un CFDI 4.0 de mentira, sellado de verdad**, para las pruebas. Sólo lo importan los `*.spec.ts`: no está en el
 * barril de `platform-core` ni llega a la API.
 *
 * ⛔ Nada aquí es real: RFC genérico, nombres inventados, folios fiscales inventados. La llave y su certificado se GENERAN en cada
 * corrida (como el `JWT_SECRET` de las pruebas, `[GX.32]`): no hay una llave escrita que el escaneo de secretos tenga que cantar ni
 * que alguien pueda copiar. El certificado es autofirmado y se arma a mano en DER, con lo mínimo que `X509Certificate` lee.
 */
import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';

import { cadenaOriginalCfdi40 } from '../lib/sat/cfdi-sello';

/** Un elemento: nombre, atributos en orden e hijos. Es la misma forma que tiene un nodo de la respuesta de Kepler. */
export interface NodoXml {
  nombre: string;
  atributos: [string, string][];
  hijos: NodoXml[];
}

// ── el certificado ────────────────────────────────────────────────────────────────────────

const largo = (n: number): Buffer => (n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]));
const tlv = (etiqueta: number, ...partes: Buffer[]): Buffer => {
  const v = Buffer.concat(partes);
  return Buffer.concat([Buffer.from([etiqueta]), largo(v.length), v]);
};
const secuencia = (...p: Buffer[]): Buffer => tlv(0x30, ...p);
const oid = (bytes: number[]): Buffer => tlv(0x06, Buffer.from(bytes));
/** sha256WithRSAEncryption (1.2.840.113549.1.1.11). */
const RSA_SHA256 = secuencia(oid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]), Buffer.from([0x05, 0x00]));
/** commonName (2.5.4.3). */
const nombreX509 = (cn: string): Buffer => secuencia(tlv(0x31, secuencia(oid([0x55, 0x04, 0x03]), tlv(0x0c, Buffer.from(cn, 'utf8')))));
const hora = (d: Date): Buffer => tlv(0x17, Buffer.from(`${d.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`));

export interface LlaveDePrueba { privada: KeyObject; certificado: string }

let llaveHecha: LlaveDePrueba | undefined;

/** Una llave RSA y su certificado autofirmado, en base64 como lo lleva un CFDI. Una por corrida: generarla tarda. */
export function llaveDePrueba(): LlaveDePrueba {
  if (llaveHecha) return llaveHecha;
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sujeto = nombreX509('PRUEBA SINTETICA NO ES DEL SAT');
  const tbs = secuencia(
    tlv(0xa0, tlv(0x02, Buffer.from([0x02]))), tlv(0x02, Buffer.from([0x01])), RSA_SHA256, sujeto,
    secuencia(hora(new Date('2026-01-01T00:00:00Z')), hora(new Date('2036-01-01T00:00:00Z'))), sujeto,
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const firma = createSign('RSA-SHA256').update(tbs).sign(privateKey);
  const der = secuencia(tbs, RSA_SHA256, tlv(0x03, Buffer.concat([Buffer.from([0x00]), firma])));
  llaveHecha = { privada: privateKey, certificado: der.toString('base64') };
  return llaveHecha;
}

// ── el comprobante ────────────────────────────────────────────────────────────────────────

const escapar = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** El XML de un nodo, sin declaración. Escrito aparte del que arma el código que se prueba, para que uno atestigüe al otro. */
export function escribirXml(n: NodoXml): string {
  const atributos = n.atributos.map(([k, v]) => ` ${k}="${escapar(v)}"`).join('');
  return n.hijos.length ? `<${n.nombre}${atributos}>${n.hijos.map(escribirXml).join('')}</${n.nombre}>` : `<${n.nombre}${atributos}/>`;
}

const DECLARACION = '<?xml version="1.0" encoding="UTF-8"?>';
const lector = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseAttributeValue: false, removeNSPrefix: true, trimValues: false, processEntities: true });
const nodo = (nombre: string, atributos: [string, string][], hijos: NodoXml[] = []): NodoXml => ({ nombre, atributos, hijos });

export interface OpcionesCfdiDePrueba {
  serie?: string;
  folio?: string;
  /** Folio fiscal del timbre. */
  uuid?: string;
  /** Un importe por ticket, sin impuestos. Con IVA de 16 %. */
  importes?: number[];
  /** Un descuento en el primer concepto. */
  descuento?: number;
  /** El nombre del emisor: para probar lo que hay que escapar en XML. */
  nombreEmisor?: string;
}

export interface CfdiDePrueba {
  xml: string;
  /** El `cfdi:Comprobante` como árbol, con el sello y el timbre: lo que trae la respuesta de Kepler. */
  arbol: NodoXml;
  /** La cadena original con que se selló. */
  cadena: string;
  total: string;
}

const dinero = (n: number): string => n.toFixed(2);

/** Una factura global de contado de mentira, sellada con la llave de prueba y con su timbre. */
export function cfdiDePrueba(o: OpcionesCfdiDePrueba = {}): CfdiDePrueba {
  const { privada, certificado } = llaveDePrueba();
  const importes = o.importes ?? [10, 0.17, 250.5];
  const descuento = o.descuento ?? 0;
  const conceptos = importes.map((imp, i) => {
    const base = i === 0 ? imp - descuento : imp;
    return nodo('cfdi:Concepto', [
      ['ClaveProdServ', '01010101'], ['NoIdentificacion', `1-${String(i + 1).padStart(7, '0')}`], ['Cantidad', '1'], ['ClaveUnidad', 'ACT'],
      ['Descripcion', 'Venta'], ['ValorUnitario', dinero(imp)], ['Importe', dinero(imp)], ...(i === 0 && descuento ? [['Descuento', dinero(descuento)] as [string, string]] : []),
      ['ObjetoImp', '02'],
    ], [nodo('cfdi:Impuestos', [], [nodo('cfdi:Traslados', [], [nodo('cfdi:Traslado', [
      ['Base', dinero(base)], ['Impuesto', '002'], ['TipoFactor', 'Tasa'], ['TasaOCuota', '0.160000'], ['Importe', dinero(base * 0.16)],
    ])])])]);
  });
  const subtotal = importes.reduce((s, x) => s + x, 0);
  const base = subtotal - descuento;
  const iva = Number(importes.reduce((s, x, i) => s + Number(dinero((i === 0 ? x - descuento : x) * 0.16)), 0).toFixed(2));
  const total = dinero(base + iva);
  const comprobante = nodo('cfdi:Comprobante', [
    ['xmlns:cfdi', 'http://www.sat.gob.mx/cfd/4'], ['xmlns:xsi', 'http://www.w3.org/2001/XMLSchema-instance'],
    ['xsi:schemaLocation', 'http://www.sat.gob.mx/cfd/4 http://www.sat.gob.mx/sitio_internet/cfd/4/cfdv40.xsd'],
    ['Version', '4.0'], ['Serie', o.serie ?? '04UD0601'], ['Folio', o.folio ?? '0000314'], ['Fecha', '2026-12-17T01:05:00'], ['FormaPago', '01'],
    ['NoCertificado', '00000000000000000001'], ['SubTotal', dinero(subtotal)], ...(descuento ? [['Descuento', dinero(descuento)] as [string, string]] : []),
    ['Moneda', 'MXN'], ['Total', total], ['TipoDeComprobante', 'I'], ['Exportacion', '01'], ['MetodoPago', 'PUE'], ['LugarExpedicion', '00000'],
  ], [
    nodo('cfdi:InformacionGlobal', [['Periodicidad', '01'], ['Meses', '12'], ['Año', '2026']]),
    nodo('cfdi:Emisor', [['Rfc', 'EKU9003173C9'], ['Nombre', o.nombreEmisor ?? 'EMPRESA DE PRUEBA'], ['RegimenFiscal', '601']]),
    nodo('cfdi:Receptor', [['Rfc', 'XAXX010101000'], ['Nombre', 'PUBLICO EN GENERAL'], ['DomicilioFiscalReceptor', '00000'], ['RegimenFiscalReceptor', '616'], ['UsoCFDI', 'S01']]),
    nodo('cfdi:Conceptos', [], conceptos),
    nodo('cfdi:Impuestos', [['TotalImpuestosTrasladados', dinero(iva)]], [nodo('cfdi:Traslados', [], [nodo('cfdi:Traslado', [
      ['Base', dinero(base)], ['Impuesto', '002'], ['TipoFactor', 'Tasa'], ['TasaOCuota', '0.160000'], ['Importe', dinero(iva)],
    ])])]),
  ]);
  const cadena = cadenaOriginalCfdi40((lector.parse(escribirXml(comprobante)) as Record<string, Record<string, unknown>>)['Comprobante']);
  const sello = createSign('RSA-SHA256').update(Buffer.from(cadena, 'utf8')).sign(privada, 'base64');
  comprobante.atributos.push(['Sello', sello], ['Certificado', certificado], ['xmlns:tfd', 'http://www.sat.gob.mx/TimbreFiscalDigital']);
  comprobante.hijos.push(nodo('cfdi:Complemento', [], [nodo('tfd:TimbreFiscalDigital', [
    ['Version', '1.1'], ['UUID', o.uuid ?? '1C170000-0000-4000-8000-000000000314'], ['FechaTimbrado', '2026-12-17T01:06:00'],
    ['RfcProvCertif', 'SAT970701NN3'], ['SelloCFD', sello], ['NoCertificadoSAT', '00000000000000000002'], ['SelloSAT', 'U0FUIGRlIHBydWViYQ=='],
  ])]));
  return { xml: DECLARACION + escribirXml(comprobante), arbol: comprobante, cadena, total };
}
