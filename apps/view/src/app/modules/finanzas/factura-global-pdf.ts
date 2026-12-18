/**
 * `[CSU.GL.5]` R5a — **La factura global de contado impresa**, leída de su XML (anexo TF §8i, R5). Diseño aprobado por
 * Francisco el 2026-12-17 con una muestra hecha de globales reales; D8 y D9 firmadas por Edgar ese día.
 *
 * El PDF de Kepler pesa decenas de MB y corta en el borde los sellos y la cadena original; éste pesa ~100 KB por cada 200
 * tickets y los parte por ancho real. Un renglón por ticket (un concepto del CFDI), con su IEPS e IVA; la columna de
 * descuento sólo sale si algún ticket lo trae. El total, los impuestos y el timbre van juntos: si no caben, a una hoja nueva.
 *
 * Se imprime lo que el XML DICE, sin recalcular: lo único que se suma es el total de cada renglón (importe − descuento +
 * IEPS + IVA), y los impuestos de un renglón en millonésimas para no arrastrar el error del punto flotante.
 * Sólo Latin-1: las fuentes estándar de jsPDF no traen el guion largo ni flechas.
 */
import type jsPDFType from 'jspdf';
import { importeConLetra } from '@megadulces/contracts';
import { SAT_REGIMENES, SAT_USOS_CFDI, type SatCatItem } from '../../shared/constants/sat-catalogs';
import { leerCfdiXml, urlVerificadorSat } from '../../shared/components/cfdi-visor/cfdi-xml';
import { ACTION, INK, M, MUTED, RULE, TH, ZEBRA, loadLibs, loadLogo, textoParaArchivo } from '../compras/compras-pdf-comun';

export interface RenglonFacturaGlobal {
  /** El ticket, como lo escribe Kepler en `NoIdentificacion`. */
  ticket: string;
  cantidad: number;
  unidad: string;
  /** Clave SAT y descripción. */
  concepto: string;
  precio: number;
  importe: number;
  descuento: number;
  ieps: number;
  iva: number;
  /** Importe − descuento + IEPS + IVA. */
  total: number;
}

export interface TrasladoFacturaGlobal { impuesto: string; tasa: number; base: number; importe: number }

export interface FacturaGlobalLeida {
  emisor: { nombre: string; rfc: string; regimen: string };
  receptor: { nombre: string; rfc: string; regimen: string; cp: string; uso: string };
  serie: string;
  folio: string;
  fecha: string;
  /** «01 Diario · Diciembre 2026», o vacío si el XML no trae `InformacionGlobal`. */
  periodo: string;
  forma: string;
  metodo: string;
  lugar: string;
  moneda: string;
  exportacion: string;
  renglones: RenglonFacturaGlobal[];
  conDescuento: boolean;
  subtotal: number;
  descuento: number;
  total: number;
  traslados: TrasladoFacturaGlobal[];
  certificadoEmisor: string;
  timbre: { uuid: string; fecha: string; pac: string; selloCfd: string; selloSat: string; certificadoSat: string };
  /** La cadena original del complemento de certificación digital del SAT, armada de su timbre. */
  cadenaTimbre: string;
  /** El verificador del SAT (lo que lleva el QR). `null` si al XML le falta un dato para armarlo. */
  urlSat: string | null;
}

const IMPUESTO: Record<string, string> = { '001': 'ISR', '002': 'IVA', '003': 'IEPS' };
const FORMA: Record<string, string> = {
  '01': 'Efectivo', '02': 'Cheque nominativo', '03': 'Transferencia electrónica', '04': 'Tarjeta de crédito', '28': 'Tarjeta de débito', '99': 'Por definir',
};
const METODO: Record<string, string> = { PUE: 'Pago en una sola exhibición', PPD: 'Pago en parcialidades o diferido' };
const PERIODICIDAD: Record<string, string> = { '01': 'Diario', '02': 'Semanal', '03': 'Quincenal', '04': 'Mensual', '05': 'Bimestral' };
const MES = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

const hijos = (el: Element | null, nombre: string): Element[] => (el ? Array.from(el.children).filter((c) => c.localName === nombre) : []);
const hijo = (el: Element | null, nombre: string): Element | null => hijos(el, nombre)[0] ?? null;
const at = (el: Element | null, nombre: string): string => el?.getAttribute(nombre) ?? '';
const numero = (v: string): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const traslados = (el: Element | null): Element[] => hijos(hijo(hijo(el, 'Impuestos'), 'Traslados'), 'Traslado');
/** La suma de un impuesto de un renglón, en millonésimas: el XML los trae con hasta 6 decimales. */
const impuesto = (el: Element, clave: string): number =>
  traslados(el).filter((t) => at(t, 'Impuesto') === clave).reduce((s, t) => s + Math.round(numero(at(t, 'Importe')) * 1e6), 0) / 1e6;
const clave = (lista: SatCatItem[], c: string): string => {
  const x = lista.find((i) => i.code === c);
  return x ? `${c} ${x.label}` : c;
};

/** null si el texto no es un CFDI timbrado: no se imprime un documento a medias. */
export function leerFacturaGlobal(xml: string, parser: DOMParser = new DOMParser()): FacturaGlobalLeida | null {
  const limpio = xml.replace(/^\uFEFF/, '');
  const doc = parser.parseFromString(limpio, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  const c = doc.documentElement;
  if (!c || c.localName !== 'Comprobante') return null;
  const tfd = hijo(hijo(c, 'Complemento'), 'TimbreFiscalDigital');
  if (!tfd || !at(tfd, 'UUID')) return null;
  const emisor = hijo(c, 'Emisor');
  const receptor = hijo(c, 'Receptor');
  const global = hijo(c, 'InformacionGlobal');
  const conceptos = hijos(hijo(c, 'Conceptos'), 'Concepto');
  const renglones = conceptos.map((k): RenglonFacturaGlobal => {
    const importe = numero(at(k, 'Importe'));
    const descuento = numero(at(k, 'Descuento'));
    const ieps = impuesto(k, '003');
    const iva = impuesto(k, '002');
    return {
      ticket: at(k, 'NoIdentificacion'), cantidad: numero(at(k, 'Cantidad')), unidad: `${at(k, 'ClaveUnidad')} ${at(k, 'Unidad')}`.trim(),
      concepto: `${at(k, 'ClaveProdServ')} ${at(k, 'Descripcion')}`.trim(), precio: numero(at(k, 'ValorUnitario')), importe, descuento, ieps, iva,
      total: importe - descuento + ieps + iva,
    };
  });
  const mes = global ? Number(at(global, 'Meses')) : 0;
  const cfdi = leerCfdiXml(limpio, parser);
  const timbre = {
    uuid: at(tfd, 'UUID').toUpperCase(), fecha: at(tfd, 'FechaTimbrado'), pac: at(tfd, 'RfcProvCertif'), selloCfd: at(tfd, 'SelloCFD'),
    selloSat: at(tfd, 'SelloSAT'), certificadoSat: at(tfd, 'NoCertificadoSAT'),
  };
  const leyenda = at(tfd, 'Leyenda');
  return {
    emisor: { nombre: at(emisor, 'Nombre'), rfc: at(emisor, 'Rfc'), regimen: clave(SAT_REGIMENES, at(emisor, 'RegimenFiscal')) },
    receptor: {
      nombre: at(receptor, 'Nombre'), rfc: at(receptor, 'Rfc'), regimen: clave(SAT_REGIMENES, at(receptor, 'RegimenFiscalReceptor')),
      cp: at(receptor, 'DomicilioFiscalReceptor'), uso: clave(SAT_USOS_CFDI, at(receptor, 'UsoCFDI')),
    },
    serie: at(c, 'Serie'), folio: at(c, 'Folio'), fecha: at(c, 'Fecha'),
    periodo: global
      ? `${at(global, 'Periodicidad')} ${PERIODICIDAD[at(global, 'Periodicidad')] ?? ''} · ${MES[mes] ?? at(global, 'Meses')} ${at(global, 'Año')}`.replace(/\s+/g, ' ').trim()
      : '',
    forma: `${at(c, 'FormaPago')} ${FORMA[at(c, 'FormaPago')] ?? ''}`.trim(),
    metodo: `${at(c, 'MetodoPago')} ${METODO[at(c, 'MetodoPago')] ?? ''}`.trim(),
    lugar: at(c, 'LugarExpedicion'), moneda: at(c, 'Moneda'), exportacion: `${at(c, 'Exportacion')}${at(c, 'Exportacion') === '01' ? ' No aplica' : ''}`,
    renglones, conDescuento: renglones.some((r) => r.descuento > 0),
    subtotal: numero(at(c, 'SubTotal')), descuento: numero(at(c, 'Descuento')), total: numero(at(c, 'Total')),
    traslados: traslados(c).map((t) => ({
      impuesto: IMPUESTO[at(t, 'Impuesto')] ?? at(t, 'Impuesto'), tasa: numero(at(t, 'TasaOCuota')), base: numero(at(t, 'Base')), importe: numero(at(t, 'Importe')),
    })),
    certificadoEmisor: at(c, 'NoCertificado'),
    timbre,
    cadenaTimbre: `||${[at(tfd, 'Version'), at(tfd, 'UUID'), timbre.fecha, timbre.pac, ...(leyenda ? [leyenda] : []), timbre.selloCfd, timbre.certificadoSat].join('|')}||`,
    urlSat: cfdi ? urlVerificadorSat(cfdi) : null,
  };
}

/** `FACTURA-GLOBAL-04UD0601-0000314.pdf`. */
export function archivoFacturaGlobal(f: Pick<FacturaGlobalLeida, 'serie' | 'folio'>): string {
  return `FACTURA-GLOBAL-${textoParaArchivo(`${f.serie}-${f.folio}`, 60) || 'SIN-FOLIO'}.pdf`;
}

const pesos = (v: number) => v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const dos = (v: number) => v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tasa = (t: number) => `${(t * 100).toFixed(2).replace(/\.?0+$/, '')} %`;

/** Arma el PDF y lo regresa sin guardarlo (lo prueba la batería). */
export async function documentoFacturaGlobal(f: FacturaGlobalLeida): Promise<jsPDFType> {
  const [{ jsPDF, autoTable }, logo, qrcode] = await Promise.all([loadLibs(), loadLogo(), import('qrcode-generator').then((m) => m.default)]);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter', compress: true });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const letra = (s: number, negrita: boolean, color: [number, number, number]) => {
    doc.setFont('helvetica', negrita ? 'bold' : 'normal'); doc.setFontSize(s); doc.setTextColor(...color);
  };

  // Encabezado: quién la emite y qué es.
  if (logo) doc.addImage(logo, 'PNG', M, 30, 44, 44);
  const cajaAncho = 212;
  const cajaX = W - M - cajaAncho;
  letra(11, true, INK); doc.text(doc.splitTextToSize(f.emisor.nombre, cajaX - M - 64), M + 54, 42);
  letra(8, false, MUTED); doc.text(`RFC ${f.emisor.rfc}`, M + 54, 55);
  doc.text(doc.splitTextToSize(`Régimen ${f.emisor.regimen}`, cajaX - M - 64), M + 54, 66);
  doc.setDrawColor(...RULE); doc.setFillColor(...ZEBRA); doc.roundedRect(cajaX, 28, cajaAncho, 54, 4, 4, 'FD');
  letra(10, true, INK); doc.text('Factura global · CFDI de ingreso', cajaX + 10, 42);
  letra(12, true, INK); doc.text(`${f.serie} ${f.folio}`, cajaX + 10, 58);
  letra(8, false, MUTED); doc.text(`Emitida ${f.fecha.replace('T', ' ')}`, cajaX + 10, 72);
  doc.setDrawColor(...ACTION); doc.setLineWidth(1); doc.line(M, 90, W - M, 90); doc.setLineWidth(0.5);

  // Los datos fiscales, en tres columnas.
  const dato = (x: number, y: number, ancho: number, titulo: string, valor: string) => {
    letra(7, false, MUTED); doc.text(titulo, x, y);
    letra(8.5, false, INK); const l = doc.splitTextToSize(valor || 'Sin dato', ancho) as string[]; doc.text(l, x, y + 10);
    return y + 10 + l.length * 10 + 4;
  };
  const col = (W - 2 * M - 24) / 3;
  const [x1, x2, x3] = [M, M + col + 12, M + 2 * (col + 12)];
  let y1 = dato(x1, 106, col, 'Cliente', `${f.receptor.nombre} · RFC ${f.receptor.rfc}`);
  y1 = dato(x1, y1, col, 'Régimen y código postal del cliente', `${f.receptor.regimen} · CP ${f.receptor.cp}`);
  let y2 = dato(x2, 106, col, 'Periodo de la venta', f.periodo);
  y2 = dato(x2, y2, col, 'Uso del CFDI', f.receptor.uso);
  let y3 = dato(x3, 106, col, 'Forma y método de pago', `${f.forma} · ${f.metodo}`);
  y3 = dato(x3, y3, col, 'Lugar de expedición, moneda y exportación', `CP ${f.lugar} · ${f.moneda} · ${f.exportacion}`);
  let y = Math.max(y1, y2, y3) + 2;

  // Los tickets.
  letra(9, true, INK); doc.text(`Tickets incluidos: ${f.renglones.length}`, M, y + 8); y += 14;
  const d = f.conDescuento;
  const derecha = [0, 2, 5, 6, 7, 8, 9, ...(d ? [10] : [])];
  const anchos: (number | 'auto')[] = d ? [22, 84, 28, 62, 'auto', 46, 46, 40, 40, 40, 54] : [24, 92, 30, 66, 'auto', 50, 50, 42, 42, 54];
  autoTable(doc, {
    startY: y, margin: { left: M, right: M, top: M + 16, bottom: 40 }, theme: 'plain',
    styles: { fontSize: 7.5, cellPadding: { top: 1.9, bottom: 1.9, left: 3, right: 3 }, textColor: INK, lineColor: RULE, lineWidth: { bottom: 0.4 } },
    headStyles: { fillColor: TH, textColor: INK, fontStyle: 'bold', fontSize: 7.5, cellPadding: 3 },
    head: [['#', 'Ticket', 'Cant.', 'Unidad', 'Clave SAT y concepto', 'Precio', 'Importe', ...(d ? ['Desc.'] : []), 'IEPS', 'IVA', 'Total']],
    body: f.renglones.map((r, i) => [i + 1, r.ticket, r.cantidad, r.unidad, r.concepto, dos(r.precio), dos(r.importe), ...(d ? [dos(r.descuento)] : []),
      dos(r.ieps), dos(r.iva), dos(r.total)]),
    rowPageBreak: 'avoid',
    columnStyles: Object.fromEntries(anchos.map((w, k) => [k, {
      cellWidth: w, ...(derecha.includes(k) ? { halign: 'right' } : {}), ...(k === anchos.length - 1 ? { fontStyle: 'bold' } : {}),
    }])),
    didParseCell: (c: { section: string; column: { index: number }; cell: { styles: { halign: string } } }) => {
      if (c.section === 'head' && derecha.includes(c.column.index)) c.cell.styles.halign = 'right';
    },
  });
  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 12;

  // El cierre: impuestos, total y timbre van juntos; si no caben, a una hoja nueva.
  const partir = (t: string, ancho: number): string[] => {
    const out: string[] = [];
    let s = '';
    for (const ch of t) { if (doc.getTextWidth(s + ch) > ancho) { out.push(s); s = ''; } s += ch; }
    if (s) out.push(s);
    return out;
  };
  const lado = 118;
  const tx = M + lado + 16;
  const tw = W - M - tx;
  doc.setFont('courier', 'normal'); doc.setFontSize(6.2);
  const bloques: [string, string[]][] = [
    ['Sello digital del emisor', partir(f.timbre.selloCfd, tw)],
    ['Sello digital del SAT', partir(f.timbre.selloSat, tw)],
    ['Cadena original del complemento de certificación digital del SAT', partir(f.cadenaTimbre, tw)],
  ];
  const altoImpuestos = 22 + Math.max(f.traslados.length + 1, 5) * 12.5;
  const altoTimbre = bloques.reduce((s, b) => s + 11 + b[1].length * 7 + 5, 0) + 46;
  if (y + altoImpuestos + Math.max(altoTimbre, lado + 34) + 20 > H - 40) { doc.addPage(); y = M + 16; }

  const lw = 268;
  letra(8, true, INK); doc.text('Impuestos trasladados', M, y + 8);
  let yi = y + 21;
  letra(7, false, MUTED); doc.text('Impuesto', M, yi); doc.text('Base', M + 168, yi, { align: 'right' }); doc.text('Importe', M + lw, yi, { align: 'right' });
  yi += 3; doc.setDrawColor(...RULE); doc.line(M, yi, M + lw, yi); yi += 10;
  for (const t of f.traslados) {
    letra(8, false, INK); doc.text(`${t.impuesto} ${tasa(t.tasa)}`, M, yi);
    doc.text(dos(t.base), M + 168, yi, { align: 'right' }); doc.text(dos(t.importe), M + lw, yi, { align: 'right' }); yi += 12.5;
  }
  const rx = W - M - 210;
  let yt = y + 8;
  const renglon = (t: string, v: string, fuerte = false) => {
    letra(fuerte ? 11 : 8.5, fuerte, INK); doc.text(t, rx, yt); doc.text(v, W - M, yt, { align: 'right' }); yt += fuerte ? 14 : 12.5;
  };
  const suma = (imp: string) => f.traslados.filter((t) => t.impuesto === imp).reduce((s, t) => s + t.importe, 0);
  renglon('Subtotal', pesos(f.subtotal));
  if (f.descuento) renglon('Descuento', `-${pesos(f.descuento)}`);
  renglon('IEPS', pesos(suma('IEPS')));
  renglon('IVA', pesos(suma('IVA')));
  doc.setDrawColor(...INK); doc.line(rx, yt - 6, W - M, yt - 6); yt += 6;
  renglon('Total', `${pesos(f.total)} ${f.moneda}`, true);
  const conLetra = importeConLetra(Math.round(f.total * 100));
  letra(8, false, MUTED); const lc = doc.splitTextToSize(conLetra.charAt(0).toUpperCase() + conLetra.slice(1), 210) as string[]; doc.text(lc, rx, yt); yt += lc.length * 9;
  y = Math.max(yi, yt) + 10; doc.setDrawColor(...RULE); doc.line(M, y, W - M, y); y += 12;

  // El timbre: el QR lleva al verificador del SAT.
  if (f.urlSat) {
    const q = qrcode(0, 'M'); q.addData(f.urlSat, 'Byte'); q.make();
    const n = q.getModuleCount();
    const cel = lado / (n + 4);
    doc.setFillColor(0, 0, 0);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n;) {
        if (!q.isDark(r, c)) { c++; continue; }
        const i = c; while (c < n && q.isDark(r, c)) c++;
        doc.rect(M + (i + 2) * cel, y + (r + 2) * cel, (c - i) * cel, cel, 'F');
      }
    }
    letra(7, false, MUTED); doc.text('Escanéalo para verla en el SAT', M + lado / 2, y + lado + 8, { align: 'center' });
  } else {
    letra(7, false, MUTED); doc.text(doc.splitTextToSize('Sin código QR: al XML le falta un dato del verificador del SAT.', lado), M, y + 10);
  }
  letra(7, false, MUTED); doc.text('Folio fiscal (UUID)', tx, y + 4);
  letra(9, true, INK); doc.text(f.timbre.uuid, tx, y + 15);
  letra(7.5, false, INK);
  doc.text(`Certificada ${f.timbre.fecha.replace('T', ' ')} · PAC ${f.timbre.pac}`, tx, y + 26);
  doc.text(`Certificado del emisor ${f.certificadoEmisor} · del SAT ${f.timbre.certificadoSat}`, tx, y + 36);
  let ys = y + 49;
  for (const [titulo, lineas] of bloques) {
    letra(7, false, MUTED); doc.text(titulo, tx, ys); ys += 8;
    doc.setFont('courier', 'normal'); doc.setFontSize(6.2); doc.setTextColor(...INK);
    for (const l of lineas) { doc.text(l, tx, ys); ys += 7; }
    ys += 5;
  }
  ys = Math.max(ys, y + lado + 20);
  letra(8, true, INK); doc.text('Este documento es una representación impresa de un CFDI.', M, ys + 6);

  // Pie de cada hoja, y el encabezado corto de la segunda en adelante.
  const hojas = doc.getNumberOfPages();
  for (let i = 1; i <= hojas; i++) {
    doc.setPage(i); letra(7, false, MUTED);
    if (i > 1) doc.text(`${f.emisor.nombre} · Factura global ${f.serie} ${f.folio}`, M, M);
    doc.text(`Folio fiscal ${f.timbre.uuid}`, M, H - 18);
    doc.text(`Página ${i} de ${hojas}`, W - M, H - 18, { align: 'right' });
  }
  return doc;
}

/** Lee el XML, arma el PDF y lo descarga. `false` si el XML no es un CFDI timbrado: no se baja un documento vacío. */
export async function pdfFacturaGlobal(xml: string): Promise<boolean> {
  const f = leerFacturaGlobal(xml);
  if (!f) return false;
  (await documentoFacturaGlobal(f)).save(archivoFacturaGlobal(f));
  return true;
}
