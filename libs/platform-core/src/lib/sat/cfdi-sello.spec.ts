import { createSign, generateKeyPairSync } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';

import { cfdiDePrueba, llaveDePrueba } from '../../testing/cfdi-de-prueba';
import { cadenaOriginalCfdi40, revisarSelloCfdi } from './cfdi-sello';

/**
 * `[CSU.GL.5.2]` El sello de un CFDI 4.0, verificado con el propio comprobante. Los comprobantes son de mentira (RFC genérico y de
 * pruebas del SAT, folios inventados) y se sellan con una llave que se genera en cada corrida.
 *
 * ⭐ El testigo de la cadena no es el código: es el Anexo 20 escrito a mano en la primera prueba. El segundo testigo quedó fuera del
 * repo (prod, sólo lectura, 2026-12-17): ver el encabezado de `cfdi-sello.ts`.
 */
const leer = (xml: string): Record<string, unknown> =>
  (new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseAttributeValue: false, removeNSPrefix: true, trimValues: false })
    .parse(xml) as Record<string, Record<string, unknown>>)['Comprobante'];

/** El atributo `nombre` del primer elemento que lo trae, cambiado. ` nombre="` con el espacio: `Total` no es `TotalImpuestosTrasladados`. */
const cambiar = (xml: string, nombre: string, nuevo: (v: string) => string): string => {
  const m = new RegExp(` ${nombre}="([^"]*)"`).exec(xml);
  if (!m) throw new Error(`no está ${nombre}`);
  return xml.replace(m[0], ` ${nombre}="${nuevo(m[1])}"`);
};
const centavoMas = (v: string): string => (Number(v) + 0.01).toFixed(2);

describe('[CSU.GL.5.2] la cadena original de un CFDI 4.0 (Anexo 20)', () => {
  it('sale en el orden del Anexo, no en el del XML, y junta los espacios', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Total="13.92" Version="4.0" Serie="04UD0601" Folio="0000001" Fecha="2026-12-17T01:05:00"
  FormaPago="01" NoCertificado="00000000000000000001" SubTotal="12.00" Descuento="0.00" Moneda="MXN" TipoDeComprobante="I" Exportacion="01"
  MetodoPago="PUE" LugarExpedicion="00000" Sello="x" Certificado="y">
  <cfdi:InformacionGlobal Año="2026" Periodicidad="01" Meses="12"/>
  <cfdi:Emisor Rfc="EKU9003173C9" Nombre="EMPRESA   DE
 PRUEBA" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="XAXX010101000" Nombre="PUBLICO EN GENERAL" DomicilioFiscalReceptor="00000" RegimenFiscalReceptor="616" UsoCFDI="S01"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="01010101" NoIdentificacion="1-0000001" Cantidad="1" ClaveUnidad="ACT" Descripcion="Venta" ValorUnitario="12.00" Importe="12.00" ObjetoImp="02">
      <cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Base="12.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="1.92"/></cfdi:Traslados></cfdi:Impuestos>
    </cfdi:Concepto>
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="1.92"><cfdi:Traslados><cfdi:Traslado Base="12.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="1.92"/></cfdi:Traslados></cfdi:Impuestos>
  <cfdi:Complemento><tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="u" SelloCFD="x"/></cfdi:Complemento>
</cfdi:Comprobante>`;
    expect(cadenaOriginalCfdi40(leer(xml))).toBe(
      '||4.0|04UD0601|0000001|2026-12-17T01:05:00|01|00000000000000000001|12.00|0.00|MXN|13.92|I|01|PUE|00000'
      + '|01|12|2026'
      + '|EKU9003173C9|EMPRESA DE PRUEBA|601'
      + '|XAXX010101000|PUBLICO EN GENERAL|00000|616|S01'
      + '|01010101|1-0000001|1|ACT|Venta|12.00|12.00|02|12.00|002|Tasa|0.160000|1.92'
      // Impuestos del comprobante: retenciones, su total, traslados y su total (aquí no hay retenciones).
      + '|12.00|002|Tasa|0.160000|1.92|1.92||',
    );
  });

  it('el sello, el certificado y el timbre no entran', () => {
    const { xml, cadena } = cfdiDePrueba();
    expect(cadena).not.toContain(llaveDePrueba().certificado.slice(0, 40));
    expect(cadenaOriginalCfdi40(leer(xml))).toBe(cadena);
    expect(cadena).not.toMatch(/1C170000/);
  });
});

describe('[CSU.GL.5.2] revisar el sello de un CFDI 4.0', () => {
  it('uno bien sellado valida y dice su serie, folio, total, folio fiscal y conceptos', () => {
    const c = cfdiDePrueba({ uuid: '1c170000-0000-4000-8000-0000000003aa', importes: [1, 2, 3, 4] });
    expect(revisarSelloCfdi(c.xml)).toEqual({
      ok: true, cfdi: { serie: '04UD0601', folio: '0000314', total: c.total, uuid: '1C170000-0000-4000-8000-0000000003AA', conceptos: 4 },
    });
    // Con la marca de orden de bytes de ContPAQi, también.
    expect(revisarSelloCfdi(`\uFEFF${c.xml}`).ok).toBe(true);
  });

  it('con un descuento, también', () => {
    expect(revisarSelloCfdi(cfdiDePrueba({ descuento: 1.5 }).xml).ok).toBe(true);
  });

  it('el orden de los atributos en el XML no cambia nada', () => {
    const { xml } = cfdiDePrueba();
    const movido = xml.replace(' Version="4.0"', '').replace(' Moneda="MXN"', ' Moneda="MXN" Version="4.0"');
    expect(movido).not.toBe(xml);
    expect(revisarSelloCfdi(movido).ok).toBe(true);
  });

  it('⛔ un centavo de más en el total, en un concepto o en el IVA → el sello no valida', () => {
    const { xml } = cfdiDePrueba();
    for (const malo of [cambiar(xml, 'Total', centavoMas), cambiar(xml, 'Importe', centavoMas), cambiar(xml, 'TotalImpuestosTrasladados', centavoMas)]) {
      expect(revisarSelloCfdi(malo)).toMatchObject({ ok: false, falla: 'sello_no_valida' });
    }
  });

  it('⛔ otro folio, otra serie u otro emisor → el sello no valida', () => {
    const { xml } = cfdiDePrueba();
    for (const malo of [cambiar(xml, 'Folio', () => '0000315'), cambiar(xml, 'Serie', () => '05UD0601'), cambiar(xml, 'Rfc', () => 'XEXX010101000')]) {
      expect(revisarSelloCfdi(malo)).toMatchObject({ ok: false, falla: 'sello_no_valida' });
    }
  });

  it('⛔ sellado con otra llave → no valida, aunque traiga el mismo certificado', () => {
    const { xml, cadena } = cfdiDePrueba();
    const otra = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const sello = createSign('RSA-SHA256').update(Buffer.from(cadena, 'utf8')).sign(otra, 'base64');
    const malo = cambiar(cambiar(xml, 'Sello', () => sello), 'SelloCFD', () => sello);
    expect(revisarSelloCfdi(malo)).toMatchObject({ ok: false, falla: 'sello_no_valida' });
  });

  it('⛔ el timbre de otro sello, sin timbre o con dos → se dice cuál', () => {
    const { xml } = cfdiDePrueba();
    // Otra primera letra, siempre distinta: el sello sale de una llave nueva en cada corrida y 1 de cada 64 empieza con «A».
    const otroSello = (v: string): string => `${v.startsWith('A') ? 'B' : 'A'}${v.slice(1)}`;
    expect(otroSello('Axyz')).not.toBe('Axyz');
    expect(revisarSelloCfdi(cambiar(xml, 'SelloCFD', otroSello))).toMatchObject({ ok: false, falla: 'timbre_de_otro_sello' });
    expect(revisarSelloCfdi(xml.replace(/<cfdi:Complemento>.*<\/cfdi:Complemento>/, ''))).toMatchObject({ ok: false, falla: 'sin_timbre' });
    const dos = xml.replace(/(<tfd:TimbreFiscalDigital[^>]*\/>)/, '$1$1');
    expect(revisarSelloCfdi(dos)).toMatchObject({ ok: false, falla: 'sin_timbre' });
    expect(revisarSelloCfdi(cambiar(xml, 'UUID', () => ''))).toMatchObject({ ok: false, falla: 'sin_timbre' });
  });

  it('⛔ lo que no es un CFDI 4.0 que se pueda leer → no valida, y no truena', () => {
    const { xml } = cfdiDePrueba();
    expect(revisarSelloCfdi(cambiar(xml, 'Version', () => '3.3'))).toMatchObject({ ok: false, falla: 'no_es_4_0' });
    expect(revisarSelloCfdi(cambiar(xml, 'Certificado', () => 'bm8gZXMgdW4gY2VydGlmaWNhZG8='))).toMatchObject({ ok: false, falla: 'sin_certificado' });
    expect(revisarSelloCfdi(xml.replace(/ Sello="[^"]*"/, ''))).toMatchObject({ ok: false, falla: 'sin_certificado' });
    for (const raro of ['', '   ', 'no es xml', '<otro/>', '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><cfdi:Comprobante Version="4.0"/>', undefined as unknown as string]) {
      expect(revisarSelloCfdi(raro)).toMatchObject({ ok: false, falla: 'no_se_lee' });
    }
  });
});
