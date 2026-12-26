import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

/**
 * `[RD.C1.7]` El recibo de la corrida que ampara cada solicitud de comisiones: el documento que hoy Prevención
 * adjunta en PDF a mano. Una página carta por zona y tipo, con un renglón por chofer y quién revisó y autorizó.
 */
export interface DatosDelRecibo {
  folio: string;
  zona: string;
  tipo: string;
  periodo: string;
  del: string;
  al: string;
  pago: string;
  renglones: Array<{ route_code: string; persona: string; importe: number }>;
  total: number;
  reviso: string;
  autorizo: string;
  autorizado_el: string;
}

/** Las fuentes estándar de PDF sólo dibujan Latin-1: lo demás se cambia, nunca se deja que reviente. */
export function textoSeguro(s: unknown): string {
  return String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

const pesos = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function reciboDeComisionPdf(d: DatosDelRecibo): Promise<string> {
  const doc = await PDFDocument.create();
  doc.setTitle(textoSeguro(`Recibo de comisiones ${d.folio}`));
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = doc.addPage([612, 792]);
  let y = 740;
  const gris = rgb(0.35, 0.35, 0.4);
  const t = (s: string, x: number, size = 10, font: PDFFont = normal, color = rgb(0.1, 0.1, 0.12)) =>
    page.drawText(textoSeguro(s), { x, y, size, font, color });
  const derecha = (s: string, xFin: number, size = 10, font: PDFFont = normal) =>
    page.drawText(textoSeguro(s), { x: xFin - font.widthOfTextAtSize(textoSeguro(s), size), y, size, font });

  t('Recibo de comisiones de ruta', 50, 16, negrita); y -= 22;
  t(`${d.zona} - ${d.tipo} - catorcena ${d.periodo}`, 50, 11); y -= 16;
  t(`Del ${d.del} al ${d.al}. Se paga el ${d.pago}. Folio ${d.folio}.`, 50, 10, normal, gris); y -= 28;

  t('Ruta', 50, 10, negrita); t('Persona', 130, 10, negrita); derecha('Importe sin impuestos', 562, 10, negrita); y -= 6;
  page.drawLine({ start: { x: 50, y }, end: { x: 562, y }, thickness: 0.6, color: gris }); y -= 14;
  for (const r of d.renglones) {
    if (y < 120) { page = doc.addPage([612, 792]); y = 740; }
    t(r.route_code, 50); t(r.persona.slice(0, 60), 130); derecha(pesos(r.importe), 562); y -= 15;
  }
  page.drawLine({ start: { x: 50, y: y + 6 }, end: { x: 562, y: y + 6 }, thickness: 0.6, color: gris }); y -= 8;
  t(`Total (${d.renglones.length} renglones)`, 50, 11, negrita); derecha(pesos(d.total), 562, 11, negrita); y -= 18;
  t('Las comisiones no llevan impuestos: el total es lo que se paga.', 50, 9, normal, gris); y -= 36;

  t(`Revisó (Prevención): ${d.reviso}`, 50); y -= 15;
  t(`Autorizó (Dirección): ${d.autorizo}, el ${d.autorizado_el}`, 50); y -= 15;
  t('Generado por la Suite al autorizar la catorcena. La autorización es la firma de esta solicitud.', 50, 9, normal, gris);

  return `data:application/pdf;base64,${Buffer.from(await doc.save()).toString('base64')}`;
}
