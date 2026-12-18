/**
 * `[PQ.196]` PDF «Repartición de la compra»: a qué sucursal le toca cada caja de una compra que llega
 * consolidada, para quien reparte en el CEDIS. Plan: `FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md` §22.
 *
 *  · D51: hoja aparte y SIN precios. El modelo no recibe ni escribe ningún importe.
 *  · D52: si la orden de Kepler no suma lo mismo, se imprime lo pedido y la nota lo dice, producto por producto.
 *    `[PQ.196.1]` Y un aviso arriba de la tabla: quien reparte lee la tabla primero, y la nota quedaba en la última hoja.
 *  · D56: cajas por sucursal y, en el renglón de total, la cantidad en la unidad de Kepler.
 *  · `[PQ.196.2]` Y una columna «Por caja» con el factor de CADA producto: el total en la unidad de Kepler se
 *    calcula con él, y sin la columna no se puede recorrer hasta su renglón (ley 12). No es uniforme: la OC
 *    0007698 llevaba 400 cj y 5,510 paq, o sea 13.775 por caja de promedio y ningún producto con ese factor.
 *  · Una orden o requisición cancelada no tiene hoja: el servidor la devuelve como `cancelada` y aquí no llega.
 *
 * El MODELO (`modeloReparticionPdf`) es puro y se prueba solo; `generarReparticionPdf` sólo dibuja.
 * ⛔ Sólo Latin-1: Helvetica de jsPDF no trae flechas ni símbolos.
 */
import type { ReparticionCompraDto, ReparticionRenglonDto } from '@megadulces/contracts';
import {
  alinearTitulos, dibujarAviso, dibujarEncabezado, dibujarFirmas, dibujarNotas, dibujarPies, fecha, fechaHoraArchivo, lastY,
  INK, loadLibs, loadLogo, tablaBase, textoParaArchivo,
} from './compras-pdf-comun';

/** Cajas en texto: sin decimales de más (`13`, `0.4`, `1,850`). */
export function cj(n: number): string {
  return (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('es-MX', { maximumFractionDigits: 3 });
}

/** La cantidad total en la unidad de Kepler, una por unidad: «1,850 pz», «1,850 pz · 75 kg». */
export function textoEnUnidad(d: Pick<ReparticionCompraDto, 'total'>): string {
  return d.total.en_unidad.map((u) => `${cj(u.cantidad)} ${u.unidad}`).join(' · ');
}

/**
 * `[PQ.196.2]` Lo que trae una caja de ESE producto: «50 pz». Sin unidad conocida va el número solo («50»), y la
 * nota del pie dice por qué no entra en el total. ⛔ Sin factor NO va vacío —se leería como cero o como «no
 * aplica»—: va «sin dato», que es lo que es (ley 12).
 */
export function textoPorCaja(r: Pick<ReparticionRenglonDto, 'factor'>): string {
  if (!r.factor) return 'sin dato';
  return r.factor.unidad ? `${cj(r.factor.unidades_por_caja)} ${r.factor.unidad}` : cj(r.factor.unidades_por_caja);
}

/**
 * `[PQ.196.2]` Cuántos productos salen con factor 1. ⛔ Un factor de 1 NO es una caja de una pieza: es que
 * Kepler no tiene capturada la caja de ese producto —la misma regla que `cajasDeRenglon` ([PQ.82])—. Medido en
 * prod el 2026-12-17: **59,488 de 111,154** renglones de orden de compra traen factor 1, o sea la mayoría.
 * ⭐ La celda igual muestra «1 pz», porque el total de D56 se suma con ese 1 y la cifra tiene que poder
 * recorrerse hasta su renglón (ley 12); lo que no puede faltar es la nota que dice qué significa ese 1.
 */
export function textoFactorUno(d: Pick<ReparticionCompraDto, 'renglones'>): string {
  const n = d.renglones.filter((r) => r.factor?.unidades_por_caja === 1).length;
  if (!n) return '';
  return `${n} ${n === 1 ? 'producto sale' : 'productos salen'} a 1 por caja: Kepler no tiene capturada su caja.`;
}

/** Lo que no entra en ese total, dicho: «3 productos sin su cantidad en la unidad de Kepler». Vacío si no hay. */
export function textoSinUnidad(d: Pick<ReparticionCompraDto, 'total'>): string {
  const n = d.total.sin_factor;
  if (!n) return '';
  return n === 1 ? '1 producto sin su cantidad en la unidad de Kepler' : `${n} productos sin su cantidad en la unidad de Kepler`;
}

/** La edición hecha desde la Suite, en una frase: «La orden se cambió el 14/12/2026: El proveedor sólo tiene 30». */
export function textoEdicion(e: { motivo: string; en: string }): string {
  return `La orden se cambió el ${fecha(new Date(e.en))}: ${e.motivo}`;
}

/** `[PQ.196.1]` Lo que hay que saber antes de repartir, en una frase. `null` = nada que revisar. */
export function avisoAntesDeRepartir(d: Pick<ReparticionCompraDto, 'renglones' | 'cuadre'>): string | null {
  const partes: string[] = [];
  if (d.cuadre.cuadra === false) {
    const n = d.renglones.filter((r) => r.aviso).length + d.cuadre.solo_en_orden.length;
    partes.push(`la orden de Kepler no suma lo mismo en ${n} ${n === 1 ? 'producto' : 'productos'} (la diferencia, al final).`);
  }
  if (d.cuadre.edicion_sin_reflejar) partes.push('la orden se cambió y Kepler aún muestra la cantidad anterior. Vuelve a sacar la hoja.');
  if (!partes.length) return null;
  const [primera, ...resto] = partes;
  return ['Revisa antes de repartir: ' + primera, ...resto.map((t) => t[0].toUpperCase() + t.slice(1)), 'Las cajas de esta hoja son las que se pidieron.'].join(' ');
}

/** De dónde sale la hoja, para el pie. */
export type OrigenReparticion = 'oc-abiertas' | 'requisicion';
const ORIGEN: Record<OrigenReparticion, string> = {
  'oc-abiertas': 'Compras > Órdenes abiertas en Kepler',
  requisicion: 'Compras > Requisiciones',
};

export interface ModeloReparticionPdf {
  titulo: string;
  orden: string;
  requisicion: string;
  recibe: string;
  head: string[];
  body: string[][];
  foot: string[];
  /** Columnas numéricas (para alinearlas a la derecha). */
  numericas: number[];
  /** Va arriba de la tabla (`[PQ.196.1]`). */
  aviso: string | null;
  notas: string[];
  archivo: string;
  horizontal: boolean;
}

/** Arma lo que va en la hoja. Sólo con `estado === 'repartida'`; si no, no hay hoja que imprimir. */
export function modeloReparticionPdf(d: ReparticionCompraDto, emitido: Date): ModeloReparticionPdf {
  const cols = d.sucursales.map((s) => (s.recibe ? `${s.nombre} (se queda)` : s.nombre));
  const llave = (code: string | null) => code ?? '';
  // «Por caja» va pegada al producto, no entre las cantidades: es un atributo suyo, y así el bloque que se
  // compara entre sí —lo pedido y lo de cada sucursal— queda junto (Gestalt).
  const head = ['Producto', 'Por caja', 'Pedido', ...cols];
  const body = d.renglones.map((r) => [
    `${r.sku} · ${r.nombre}`,
    textoPorCaja(r),
    `${cj(r.cajas)} cj`,
    ...d.sucursales.map((s) => {
      const v = r.por_sucursal[llave(s.code)];
      return v ? `${cj(v)} cj` : '';
    }),
  ]);
  const enUnidad = textoEnUnidad(d);
  const foot = [
    'Total',
    // ⛔ El total NO lleva «por caja»: no hay un factor único (la OC 0007698 da 13.775 de promedio y ningún
    // producto lo tiene). Un número ahí sería un promedio disfrazado de dato.
    '',
    `${cj(d.total.cajas)} cj${enUnidad ? '\n' + enUnidad : ''}`,
    ...d.sucursales.map((s) => `${cj(d.total.por_sucursal[llave(s.code)] ?? 0)} cj`),
  ];
  const notas: string[] = [];
  // `[PQ.196.2]` Va PRIMERO: quien reparte tiene que saber qué significa ese «1 pz» antes de contar nada.
  const factorUno = textoFactorUno(d);
  if (factorUno) notas.push(factorUno);
  const sinUnidad = textoSinUnidad(d);
  if (sinUnidad) notas.push(`El total en la unidad de Kepler no cuenta ${sinUnidad.replace(/ sin su cantidad en la unidad de Kepler$/, '')}: Kepler no dice su unidad.`);
  if (d.cuadre.cuadra === true) notas.push('Cuadra con la orden de Kepler.');
  if (d.cuadre.cuadra === false) {
    notas.push('La orden de Kepler no suma lo mismo que esta repartición. Se imprime lo que se pidió:');
    for (const r of d.renglones) if (r.aviso) notas.push(`  ${r.sku} ${r.nombre}: ${r.aviso}`);
    for (const p of d.cuadre.solo_en_orden) notas.push(`  ${p.sku}${p.nombre ? ' ' + p.nombre : ''}: la orden lo trae y no está en la repartición.`);
    if (d.cuadre.edicion) notas.push(`  ${textoEdicion(d.cuadre.edicion)}`);
  }
  // Lo que no se pudo comparar se dice siempre, también junto al aviso de que no cuadra.
  if (d.cuadre.sin_medir) notas.push(d.cuadre.medido ? d.cuadre.sin_medir : `${d.cuadre.sin_medir} No se comparó con Kepler.`);
  const orden = d.orden ? `OC ${d.orden.folio}` : 'Sin orden de compra';
  const recibe = d.requisicion?.recibe.nombre ?? '';
  return {
    titulo: 'Repartición de la compra',
    orden,
    requisicion: d.requisicion?.folio ?? '',
    recibe,
    head, body, foot,
    numericas: head.map((_, i) => i).filter((i) => i > 0),
    aviso: avisoAntesDeRepartir(d),
    notas,
    archivo: ['REPARTICION', d.orden ? `OC-${d.orden.folio}` : (d.requisicion?.folio ?? ''), textoParaArchivo(recibe, 20), fechaHoraArchivo(emitido)]
      .filter(Boolean).join('-') + '.pdf',
    horizontal: d.sucursales.length > 4,
  };
}

/** Dibuja y descarga la hoja. */
export async function generarReparticionPdf(d: ReparticionCompraDto, elaboro: string, origen: OrigenReparticion): Promise<void> {
  const emitido = new Date();
  const m = modeloReparticionPdf(d, emitido);
  const [{ jsPDF, autoTable }, logo] = await Promise.all([loadLibs(), loadLogo()]);
  const doc = new jsPDF({ orientation: m.horizontal ? 'landscape' : 'portrait', unit: 'pt', format: 'letter' });
  let y = dibujarEncabezado(doc, logo, {
    titulo: m.titulo,
    cajaTitulo: m.orden,
    cajaTitulo2: m.requisicion || undefined,
    cajaLineas: [`Llega a ${m.recibe}`, `Emitido: ${fecha(emitido)}`],
  });
  if (m.aviso) y = dibujarAviso(doc, y, m.aviso);
  autoTable(doc, {
    ...tablaBase,
    startY: y,
    head: [m.head],
    body: m.body,
    foot: [m.foot],
    showFoot: 'lastPage',
    footStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: 'bold' },
    columnStyles: Object.fromEntries(m.numericas.map((i) => [i, { halign: 'right', cellWidth: 'wrap' }])),
    didParseCell: alinearTitulos(m.numericas),
  });
  const yNotas = dibujarNotas(doc, lastY(doc, y) + 16, m.notas);
  dibujarFirmas(doc, yNotas, elaboro);
  dibujarPies(doc, `${m.orden}${m.requisicion ? ' · ' + m.requisicion : ''}`, emitido, ORIGEN[origen]);
  doc.save(m.archivo);
}
