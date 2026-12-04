/**
 * `[MKT.59]` El PDF del reporte de Promociones: dibuja lo que armó `armarReporte` (mkt-reporte.ts) con la
 * configuración de quien lo saca —secciones, orden, columnas, título, nota y orientación—, con las piezas
 * comunes de los documentos de la suite. Reemplaza al PDF del ranking ([MKT.30]/[MKT.31]) y al «Reporte para
 * proveedor» ([MKT.53]-[MKT.54]), que ahora son plantillas del armador.
 *
 * Aquí no se decide ninguna cifra: sólo se dibuja. Sólo Latin-1: Helvetica estándar no trae flechas ni símbolos.
 */
import type jsPDFType from 'jspdf';
import {
  INK, M, MUTED, dibujarEncabezado, dibujarNotas, dibujarPies, fecha, fechaHoraArchivo, lastY, loadLibs, loadLogo, tablaBase, alinearTitulos,
} from '../compras/compras-pdf-comun';
import { CANAL_VENTA, Semana, VentaSemana, canalesSinContrastar, textoSemana } from './mkt-ranking.service';
import { ReporteArmado, SeccionId } from './mkt-reporte';

/** Qué dice la portada sobre el dinero: sin contrastar se DECLARA (ADR-056). */
export function notaDinero(d: Pick<VentaSemana, 'dinero_contrastado' | 'filtro'>): string {
  const sin = canalesSinContrastar(d, d.filtro.canal);
  return sin.length
    ? `Dinero de ${sin.map((c) => CANAL_VENTA[c]).join(', ')}: todavía sin contrastar contra el total de los documentos de Kepler.`
    : 'Dinero contrastado contra el total de los documentos de Kepler.';
}

/** El recuadro del encabezado: una semana se nombra «SEMANA N»; un rango, «RANGO» (nunca una semana que no es). */
export function cajaPeriodo(s: Semana): { titulo: string; linea: string; archivo: string } {
  return s.rango
    ? { titulo: 'RANGO', linea: textoSemana(s), archivo: `${s.lunes}-AL-${s.domingo}` }
    : { titulo: `SEMANA ${s.numero}`, linea: textoSemana(s).replace(/^Semana \d+ · /, ''), archivo: `S${s.numero}` };
}

/** Las notas de cómo se calcula, sólo de lo que el reporte lleva. */
export function notasDeMetodo(r: ReporteArmado, d: VentaSemana): string[] {
  const lleva = (id: SeccionId) => r.secciones.some((s) => s.id === id);
  const notas: string[] = [];
  if (lleva('resumen') || lleva('activas')) {
    notas.push('Paquetes = veces que se aplicó el código de la promoción en Kepler. Objetivo: el que fijó Mercadotecnia o, si no fijó, el promedio de sus 4 semanas anteriores'
      + (d.semana.rango ? '; en un rango, el semanal se prorratea por días.' : '.'));
    notas.push('Avance = paquetes ÷ objetivo. Semáforo: 50 % o más del objetivo, o debajo. «% del total» = qué parte de los paquetes de la promoción vendió esa sucursal.');
  }
  if (lleva('vigentes')) notas.push('Vigente = vendió en alguna de las 4 semanas anteriores al periodo. Kepler no guarda la vigencia de sus promociones: se deduce de la venta.');
  if (lleva('no_activas')) notas.push('No activa = Kepler la marca como promoción, pero no vendió en el periodo ni en sus 4 semanas previas. «Nunca» = sin venta en lo que guarda el sistema.');
  if (lleva('vendedores') || lleva('detalle_vendedores')) {
    notas.push('Vendedores: en Sucursales, la vendedora que asignó la cajera; lo que no asignó sale a nombre del piso de la tienda (no es una persona). Ruta vecinal: quien tiene la ruta · Ruta directa: la camioneta · Telemarketing: su clave.');
  }
  if (lleva('resumen') || lleva('activas') || lleva('vendedores') || lleva('detalle_vendedores')) {
    notas.push('Dinero = lo que pagó el cliente, con impuestos, por los productos que activan la promoción en los tickets donde se aplicó. Sin producto identificado: «sin dato», no cero.');
    notas.push(notaDinero(d));
  }
  return notas;
}

function tituloSeccion(doc: jsPDFType, y: number, texto: string, sub?: string, grande = true): number {
  const H = doc.internal.pageSize.getHeight();
  if (y > H - 120) { doc.addPage(); y = M; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(grande ? 11 : 9.5); doc.setTextColor(...INK);
  doc.text(texto, M, y + 10);
  if (sub) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
    doc.text(doc.splitTextToSize(sub, doc.internal.pageSize.getWidth() - 2 * M)[0], M, y + 22);
    return y + 30;
  }
  return y + 18;
}

function parrafo(doc: jsPDFType, y: number, texto: string, tam = 9): number {
  const W = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'normal'); doc.setFontSize(tam); doc.setTextColor(...INK);
  const lineas = doc.splitTextToSize(texto, W - 2 * M) as string[];
  doc.text(lineas, M, y + 10);
  return y + 10 + lineas.length * (tam + 3);
}

/**
 * El pie lleva el título del reporte; uno largo (o la hoja vertical) lo encimaba con «Página N de M» (visto en
 * la prueba del 2026-12-02). Se recorta con «...» hasta que la línea entera quepa a la izquierda del número.
 */
function etiquetaQueCabe(doc: jsPDFType, titulo: string, pantalla: string, datosAl: Date): string {
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
  const libre = doc.internal.pageSize.getWidth() - 2 * M - doc.getTextWidth('Página 999 de 999') - 12;
  const linea = (t: string) => `MEGA DULCES DE LOS ALTOS · ${t} · Generado desde ${pantalla} · datos consultados ${fecha(datosAl)}`;
  let t = titulo;
  while (t.length > 4 && doc.getTextWidth(linea(t)) > libre) t = t.slice(0, -4).trimEnd() + '...';
  return t;
}

/** Lo que `didParseCell` necesita de la celda (subconjunto de la de jspdf-autotable). */
interface CeldaPdf { section: string; row: { index: number }; column: { index: number }; cell: { styles: { halign: string; fontStyle?: string } } }

export interface DatosPdfReporte {
  reporte: ReporteArmado;
  datos: VentaSemana;
  /** Los filtros de la pantalla en palabras («Canal: Ruta vecinal»). Vacío = todo el periodo. */
  filtros: string[];
  elaboro: string;
  notasMetodo: boolean;
}

/** El PDF del reporte armado: encabezado, la nota propia, cada sección en su orden y las notas de método. */
export async function pdfReporte(p: DatosPdfReporte): Promise<{ blob: Blob; archivo: string }> {
  const r = p.reporte;
  const d = p.datos;
  const [{ jsPDF, autoTable }, logo] = await Promise.all([loadLibs(), loadLogo()]);
  const doc = new jsPDF({ orientation: r.horizontal ? 'landscape' : 'portrait', unit: 'pt', format: 'letter' });
  const emitido = new Date();
  const caja = cajaPeriodo(d.semana);
  let y = dibujarEncabezado(doc, logo, {
    titulo: r.titulo,
    cajaTitulo: caja.titulo,
    cajaLineas: [caja.linea, `Emitido: ${fecha(emitido)}`, `Elaboró: ${p.elaboro}`],
  });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
  doc.text(p.filtros.length ? p.filtros.join('  ·  ') : 'Todas las sucursales y canales', M, y + 4);
  y += 14;
  if (r.nota) y = parrafo(doc, y, r.nota) + 8;

  for (const s of r.secciones) {
    y = tituloSeccion(doc, y + 4, s.titulo, s.sub);
    if (s.aviso) {
      doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
      doc.text(doc.splitTextToSize(s.aviso, doc.internal.pageSize.getWidth() - 2 * M), M, y + 6);
      y += s.tablas.length ? 18 : 22;
    }
    for (const t of s.tablas) {
      // Una tabla chica no se parte entre hojas (su «Total» quedaba solo en la siguiente): si no cabe, empieza hoja.
      const alto = (t.body.length + 1) * 19 + (t.titulo ? 30 : 0);
      const H = doc.internal.pageSize.getHeight();
      if (y + alto > H - 50 && alto < H - 2 * M - 40) { doc.addPage(); y = M; }
      if (t.titulo) y = tituloSeccion(doc, y, t.titulo, t.sub, false);
      const ultima = t.body.length - 1;
      autoTable(doc, {
        ...tablaBase, startY: y, head: [t.head], body: t.body,
        columnStyles: Object.fromEntries(t.head.map((_, i) => [i, t.derecha.includes(i) ? { halign: 'right' } : {}])),
        didParseCell: (h: CeldaPdf) => {
          alinearTitulos(t.derecha)(h);
          if (t.conTotal && h.section === 'body' && h.row.index === ultima) h.cell.styles.fontStyle = 'bold';
        },
        margin: { left: M, right: M, bottom: 40 },
      });
      y = lastY(doc, y) + 14;
    }
  }

  if (p.notasMetodo) dibujarNotas(doc, y + 4, notasDeMetodo(r, d));
  const pantalla = 'Mercadotecnia > Promociones';
  dibujarPies(doc, etiquetaQueCabe(doc, r.titulo, pantalla, new Date(d.consultado_at)), new Date(d.consultado_at), pantalla);
  const slug = r.titulo.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase().slice(0, 40);
  const filtrado = p.filtros.length ? '-FILTRADO' : '';
  return { blob: doc.output('blob'), archivo: `${slug || 'REPORTE-PROMOCIONES'}-${caja.archivo}${filtrado}-${fechaHoraArchivo(emitido)}.pdf` };
}
