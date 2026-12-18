import { vi } from 'vitest';

/**
 * `[CSU.GL.5]` CANDADO de la factura global impresa. El XML es INVENTADO (el repo es público) con la forma de una global
 * real de Kepler: un concepto por ticket con `NoIdentificacion`, IEPS e IVA por concepto, `InformacionGlobal` y el timbre.
 * Corre el dibujo real (jsPDF + autoTable) y lee lo que se escribió: lo que dice el papel tiene que ser lo que dice el XML.
 */
const tablas: Record<string, unknown>[] = [];
const textos: string[] = [];

vi.mock('../compras/compras-pdf-comun', async (original) => {
  const real = await original<typeof import('../compras/compras-pdf-comun')>();
  return {
    ...real,
    loadLogo: async () => null,
    loadLibs: async () => {
      const { jsPDF, autoTable } = await real.loadLibs();
      class Espia extends (jsPDF as unknown as new (...a: unknown[]) => Record<string, (...a: unknown[]) => unknown>) {
        constructor(...a: unknown[]) {
          super(...a);
          const text = this['text'].bind(this);
          this['text'] = (t: unknown, ...rest: unknown[]) => {
            textos.push(Array.isArray(t) ? t.join(' ') : String(t));
            return text(t, ...rest);
          };
        }
      }
      return {
        jsPDF: Espia as unknown as typeof jsPDF,
        autoTable: (doc: unknown, o: Record<string, unknown>) => { tablas.push(o); autoTable(doc as never, o); },
      };
    },
  };
});

import { archivoFacturaGlobal, documentoFacturaGlobal, leerFacturaGlobal } from './factura-global-pdf';

const SELLO = 'SELLODEPRUEBA0123456789abcdefghijklmnopqrstuvwxyzSELLODEPRUEBA0123456789qwertyZZ';
const concepto = (ticket: string, importe: string, impuestos: string, descuento = '') => `
    <cfdi:Concepto ClaveProdServ="01010101" NoIdentificacion="${ticket}" Cantidad="1" ClaveUnidad="ACT" Unidad="Actividad"
      Descripcion="Venta" ValorUnitario="${importe}" Importe="${importe}"${descuento ? ` Descuento="${descuento}"` : ''} ObjetoImp="02">
      <cfdi:Impuestos><cfdi:Traslados>${impuestos}</cfdi:Traslados></cfdi:Impuestos>
    </cfdi:Concepto>`;
const traslado = (base: string, imp: string, tasa: string, importe: string) =>
  `<cfdi:Traslado Base="${base}" Impuesto="${imp}" TipoFactor="Tasa" TasaOCuota="${tasa}" Importe="${importe}"/>`;

/** 3 tickets: uno con IEPS e IVA, uno con descuento a tasa 0 y uno con IVA. Suma: 125.28 + 47.50 + 11.60 = 184.38. */
const xml = ({ conDescuento = true, conceptos = '' } = {}) => `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital"
  Version="4.0" Serie="04UD0601" Folio="0000314" Fecha="2026-12-17T01:05:10" FormaPago="01" NoCertificado="00001000000500000001"
  SubTotal="160.00"${conDescuento ? ' Descuento="2.50"' : ''} Moneda="MXN" Total="${conDescuento ? '184.38' : '186.88'}" TipoDeComprobante="I" Exportacion="01"
  MetodoPago="PUE" LugarExpedicion="00000" Sello="${SELLO}">
  <cfdi:InformacionGlobal Periodicidad="01" Meses="12" Año="2026"/>
  <cfdi:Emisor Rfc="AAA010101AAA" Nombre="EMISOR DE PRUEBA" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="XAXX010101000" Nombre="PUBLICO EN GENERAL" DomicilioFiscalReceptor="00000" RegimenFiscalReceptor="616" UsoCFDI="S01"/>
  <cfdi:Conceptos>${conceptos || [
    concepto('UD1004-0000101', '100.00', traslado('100.00', '003', '0.080000', '8.00') + traslado('108.00', '002', '0.160000', '17.28')),
    concepto('UD1004-0000102', '50.00', traslado(conDescuento ? '47.50' : '50.00', '002', '0.000000', '0.00'), conDescuento ? '2.50' : ''),
    concepto('UD1004-0000103', '10.00', traslado('10.00', '002', '0.160000', '1.60')),
  ].join('')}
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="26.88"><cfdi:Traslados>
    ${traslado('100.00', '003', '0.080000', '8.00')}${traslado('118.00', '002', '0.160000', '18.88')}${traslado(conDescuento ? '47.50' : '50.00', '002', '0.000000', '0.00')}
  </cfdi:Traslados></cfdi:Impuestos>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="1c170000-0000-4000-8000-000000000314" FechaTimbrado="2026-12-17T01:06:27"
      RfcProvCertif="PAC010101AAA" SelloCFD="${SELLO}" NoCertificadoSAT="00001000000500000002" SelloSAT="SELLODELSAT"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
const cent = (v: number) => Math.round(v * 100);

describe('[CSU.GL.5] leer la global de su XML', () => {
  it('un renglón por ticket, con su IEPS, IVA y descuento, y los renglones suman el total del XML', () => {
    const f = leerFacturaGlobal(xml())!;
    expect(f.renglones.map((r) => [r.ticket, cent(r.importe), cent(r.descuento), cent(r.ieps), cent(r.iva), cent(r.total)])).toEqual([
      ['UD1004-0000101', 10000, 0, 800, 1728, 12528],
      ['UD1004-0000102', 5000, 250, 0, 0, 4750],
      ['UD1004-0000103', 1000, 0, 0, 160, 1160],
    ]);
    expect(f.renglones.reduce((s, r) => s + cent(r.total), 0)).toBe(cent(f.total));
    expect(cent(f.subtotal) - cent(f.descuento) + f.traslados.reduce((s, t) => s + cent(t.importe), 0)).toBe(cent(f.total));
    expect(f.conDescuento).toBe(true);
  });

  it('los datos fiscales, con su clave y su nombre', () => {
    const f = leerFacturaGlobal(xml())!;
    expect([f.serie, f.folio, f.periodo, f.forma, f.metodo, f.exportacion]).toEqual(['04UD0601', '0000314', '01 Diario · Diciembre 2026', '01 Efectivo',
      'PUE Pago en una sola exhibición', '01 No aplica']);
    expect([f.receptor.regimen, f.receptor.uso, f.emisor.regimen]).toEqual(['616 Sin obligaciones fiscales', 'S01 Sin efectos fiscales', '601 General de Ley Personas Morales']);
    expect(f.traslados.map((t) => [t.impuesto, t.tasa])).toEqual([['IEPS', 0.08], ['IVA', 0.16], ['IVA', 0]]);
  });

  it('la cadena del timbre se arma con el UUID como lo trae el XML, y el QR lleva al verificador con el folio fiscal en mayúsculas', () => {
    const f = leerFacturaGlobal(xml())!;
    expect(f.cadenaTimbre).toBe(`||1.1|1c170000-0000-4000-8000-000000000314|2026-12-17T01:06:27|PAC010101AAA|${SELLO}|00001000000500000002||`);
    expect(f.timbre.uuid).toBe('1C170000-0000-4000-8000-000000000314');
    const q = new URL(f.urlSat!).searchParams;
    expect([q.get('id'), q.get('re'), q.get('rr'), q.get('tt'), q.get('fe')]).toEqual(['1C170000-0000-4000-8000-000000000314', 'AAA010101AAA', 'XAXX010101000', '184.380000', 'qwertyZZ']);
  });

  it('lo que no es un CFDI timbrado no se imprime', () => {
    expect(leerFacturaGlobal('no es xml')).toBeNull();
    expect(leerFacturaGlobal('<Otro/>')).toBeNull();
    expect(leerFacturaGlobal(xml().replace(/<cfdi:Complemento>[\s\S]*<\/cfdi:Complemento>/, ''))).toBeNull();
  });

  it('el archivo se llama por su serie y folio', () => {
    expect(archivoFacturaGlobal({ serie: '04UD0601', folio: '0000314' })).toBe('FACTURA-GLOBAL-04UD0601-0000314.pdf');
  });
});

describe('[CSU.GL.5] el papel', () => {
  beforeEach(() => { tablas.length = 0; textos.length = 0; });

  it('dice lo que dice el XML: folio, tickets, total con letra, folio fiscal, y todo en Latin-1', async () => {
    const doc = await documentoFacturaGlobal(leerFacturaGlobal(xml())!);
    const todo = textos.join('\n');
    expect(doc.getNumberOfPages()).toBe(1);
    for (const t of ['Factura global · CFDI de ingreso', '04UD0601 0000314', 'Tickets incluidos: 3', 'Ciento ochenta y cuatro pesos 38/100 M.N.',
      '1C170000-0000-4000-8000-000000000314', 'Página 1 de 1', 'Este documento es una representación impresa de un CFDI.']) {
      expect(todo).toContain(t);
    }
    expect(todo).toMatch(/\$184\.38 MXN/);
    const fueraDeLatin1 = [...todo].filter((ch) => ch.charCodeAt(0) > 0xff);
    expect(fueraDeLatin1).toEqual([]);
  });

  it('la columna de descuento sólo sale si algún ticket lo trae', async () => {
    await documentoFacturaGlobal(leerFacturaGlobal(xml())!);
    const con = tablas[0] as { head: string[][]; body: unknown[][] };
    expect(con.head[0]).toContain('Desc.');
    expect(con.body[1]).toEqual([2, 'UD1004-0000102', 1, 'ACT Actividad', '01010101 Venta', '50.00', '50.00', '2.50', '0.00', '0.00', '47.50']);
    tablas.length = 0;
    await documentoFacturaGlobal(leerFacturaGlobal(xml({ conDescuento: false }))!);
    const sin = tablas[0] as { head: string[][]; body: unknown[][] };
    expect(sin.head[0]).not.toContain('Desc.');
    expect(sin.head[0]).toHaveLength(10);
    expect(sin.body.every((r) => r.length === 10)).toBe(true);
  });

  it('un día grande se parte en hojas, cada una con su folio fiscal y su número', async () => {
    const muchos = Array.from({ length: 400 }, (_, i) => concepto(`UD1004-${String(i).padStart(7, '0')}`, '10.00', traslado('10.00', '002', '0.160000', '1.60'))).join('');
    const doc = await documentoFacturaGlobal(leerFacturaGlobal(xml({ conDescuento: false, conceptos: muchos }))!);
    const hojas = doc.getNumberOfPages();
    expect(hojas).toBeGreaterThan(3);
    expect(textos.filter((t) => t.startsWith('Folio fiscal 1C17'))).toHaveLength(hojas);
    expect(textos).toContain(`Página ${hojas} de ${hojas}`);
  });
});
