import type { EtiquetaCajaRecepcion } from '@megadulces/contracts';
import { CSS_FILA_TSC_3X, MM_POR_MODULO_3P, anchoBarrasMm, barrasSvg, escHtml, filasHtml } from './etiquetera';

/**
 * `[PQ.112.12]` La etiqueta HORIZONTAL de la recepción por escaneo (DR18, DR21–DR23; maqueta aprobada por Edgar el
 * 2026-12-15). Mismo rollo y misma TSC TE200 que la de RE.ETQ: celdas de 32 × 47.6 mm, tres por fila. El contenido se
 * dibuja en una caja de 47.6 × 32 mm girada 90° dentro de la celda, así que al pegarla se lee a lo largo.
 *
 *  · La barra es el NÚMERO de la caja (10 dígitos, CODE128C, 90 módulos) a **3 puntos por módulo**: 33.75 mm.
 *  · «CAD» en negativo, porque es lo que se busca de lejos; sin caducidad no se imprime el bloque.
 *  · «REC» en recuadro: el mes de recepción, que es el del color del rollo.
 *
 * El contenido lo arma `etiquetaDeCaja` (contrato) con lo que el servidor guardó: esta plantilla sólo dibuja.
 *
 * ⛔ NO MEDIDO en la impresora: la prueba física es `[RE.ETQ.3.5]` en CEDIS (que el lector lea la barra a 3 puntos y
 * que el giro salga del lado correcto del rollo).
 */

/**
 * El nombre completo cabe en los ~7.4 mm que quedan achicando la letra; nunca se corta. Cortes medidos en Chrome con
 * la plantilla real (2026-12-15): hasta 40 caracteres a 2.8 mm, hasta 52 a 2.4 mm (2 renglones), hasta 90 a 2 mm y
 * más a 1.7 mm (3 renglones); 52 etiquetas con cuatro vocabularios y de 38 a 140 caracteres, ninguna recortada. Dónde
 * cae el corte de palabra decide: con 50 caracteres a 2.8 mm, uno de los vocabularios ya pedía un tercer renglón.
 * ⛔ NO MEDIDO: que 1.7 mm (unos 10 puntos de alto) se lea en el papel térmico; va en la prueba de `[RE.ETQ.3.5]`.
 */
export function tamanoNombreH(nombre: string): '' | 'ecr-n-m' | 'ecr-n-s' | 'ecr-n-xs' {
  const n = nombre.trim().length;
  if (n <= 40) return '';
  if (n <= 52) return 'ecr-n-m';
  return n <= 90 ? 'ecr-n-s' : 'ecr-n-xs';
}

/**
 * El consecutivo junto al bloque CAD, sin encimarse. Medido en Chrome con la plantilla real: clave + CAD + separaciones
 * dejan ~6 mm; `4` cabe a 5.5 mm, `12` a 4.4 mm y `120` a 3 mm (el dígito en negritas mide 0.67 em).
 */
export function tamanoConsecutivoH(c: string): '' | 'ecr-c-m' | 'ecr-c-s' {
  if (c.length <= 1) return '';
  return c.length === 2 ? 'ecr-c-m' : 'ecr-c-s';
}

/**
 * «UXC 15 PAQ» en la etiqueta girada de 3 al paso, en UN renglón junto a REC y la fecha. Medido en Chrome con la plantilla
 * real (2026-12-24): a 3.4 mm no cabe y se partía en dos; a 3 mm sobran 2.1 mm con 10 letras y 0.8 mm con 11; de 12 en
 * adelante («UXC 12.125 KG»), a 2.4 mm. En los rollos amarillos cabe a su tamaño.
 */
export function tamanoUxcH(contenido: string): 'ecr-u-m' | 'ecr-u-s' {
  return contenido.length <= 11 ? 'ecr-u-m' : 'ecr-u-s';
}

export function etiquetaCajaRecepcionHtml(e: EtiquetaCajaRecepcion): string {
  const cad = e.caducidad
    ? `<span class="ecr-cad"><span class="ecr-cad-r">CAD</span><span class="ecr-cad-v">${escHtml(e.caducidad)}</span></span>`
    : '<span class="ecr-cad-no"></span>';
  return `
          <div class="et ecr">
            <div class="ecr-in">
              <div class="ecr-top"><span class="ecr-clave">${escHtml(e.clave)}</span>${cad}<span class="ecr-cons ${tamanoConsecutivoH(e.consecutivo)}">${escHtml(e.consecutivo)}</span></div>
              ${barrasSvg(e.numero, 'ecr-bar', anchoBarrasMm(e.numero, MM_POR_MODULO_3P))}
              <div class="ecr-num"><span class="ecr-numero">${escHtml(e.numero)}</span><span>${escHtml(e.origen)}</span></div>
              <div class="ecr-uxc"><span class="${tamanoUxcH(e.contenido)}">${escHtml(e.contenido)}</span><span class="ecr-der"><span class="ecr-rec"><span class="ecr-rec-r">REC</span><span>${escHtml(e.recepcion)}</span></span><span class="ecr-fecha">${escHtml(e.fecha)}</span></span></div>
              <div class="ecr-nombre ${tamanoNombreH(e.nombre)}">${escHtml(e.nombre)}</div>
            </div>
          </div>`;
}

/** Las etiquetas en filas de 3, como sale el rollo. */
export function etiquetasCajaRecepcionHtml(etiquetas: readonly EtiquetaCajaRecepcion[]): string {
  return filasHtml(etiquetas, etiquetaCajaRecepcionHtml);
}

/**
 * Colores con palabra (black/white): es papel térmico y el color lo pone el rollo. Medidas en mm, las de la maqueta
 * aprobada (dibujada a escala ×6). La celda es la del rollo (32 × 47.6); `.ecr-in` es la etiqueta ya girada.
 */
/**
 * `[PQ.199]` Lo de adentro de la etiqueta (renglones, letra, barra), igual en las dos formas: la girada de 3 al paso
 * y la de una por hoja del rollo amarillo (`cssEtiquetaCajaRecepcionSuelta`).
 */
export const CSS_CONTENIDO_CAJA_RECEPCION = [
  '.ecr-top{display:flex;justify-content:space-between;align-items:center;gap:1mm;line-height:1}',
  '.ecr-clave{font-size:3.8mm;font-weight:700}',
  '.ecr-cad{display:flex;align-items:baseline;gap:0.6mm;background:black;color:white;padding:0.3mm 0.8mm;white-space:nowrap}',
  '.ecr-cad-r{font-size:2.2mm;font-weight:700}',
  '.ecr-cad-v{font-size:4mm;font-weight:900}',
  '.ecr-cons{flex:none;font-size:5.5mm;font-weight:900}',
  '.ecr-c-m{font-size:4.4mm}',
  '.ecr-c-s{font-size:3mm}',
  '.ecr-bar{display:block;flex:none;height:8mm;margin:0.8mm auto 0}',
  '.ecr-num{display:flex;justify-content:space-between;gap:1mm;font-size:2mm;line-height:1.1;margin-top:0.2mm;white-space:nowrap;overflow:hidden}',
  '.ecr-uxc{display:flex;justify-content:space-between;align-items:baseline;font-size:3.4mm;font-weight:700;line-height:1.1;margin-top:0.6mm}',
  '.ecr-der{display:flex;align-items:baseline;gap:0.8mm;white-space:nowrap}',
  '.ecr-rec{display:flex;align-items:baseline;gap:0.6mm;border:0.35mm solid black;padding:0 0.6mm}',
  '.ecr-rec-r{font-size:2mm}',
  '.ecr-fecha{font-size:2.2mm;font-weight:400}',
  '.ecr-nombre{font-size:2.8mm;line-height:1.15;margin-top:0.4mm;overflow:hidden;overflow-wrap:anywhere}',
  '.ecr-n-m{font-size:2.4mm}',
  '.ecr-n-s{font-size:2mm;line-height:1.1}',
  '.ecr-n-xs{font-size:1.7mm;line-height:1.1}',
].join('');

export const CSS_ETIQUETA_CAJA_RECEPCION = [
  CSS_FILA_TSC_3X,
  '.ecr{position:relative;box-sizing:border-box;width:32mm;height:100%;overflow:hidden;background:white}',
  '.ecr-in{position:absolute;top:0;left:32mm;width:47.6mm;height:32mm;box-sizing:border-box;padding:1.5mm;',
  'transform:rotate(90deg);transform-origin:top left;display:flex;flex-direction:column;',
  'color:black;font-family:Arial,Helvetica,sans-serif;overflow:hidden}',
  CSS_CONTENIDO_CAJA_RECEPCION,
  '.ecr-u-m,.ecr-u-s{white-space:nowrap}.ecr-u-m{font-size:3mm}.ecr-u-s{font-size:2.4mm}',
].join('');

/** Las medidas de un rollo de UNA etiqueta a lo ancho, en mm (las da el catálogo de rollos de quien imprime). */
export interface RolloSuelto {
  anchoMm: number;
  /** El alto de la etiqueta, 0.4 mm menos que el del rollo: exacto a la hoja, el navegador mete una hoja en blanco. */
  etiquetaAltoMm: number;
  margenMm: number;
}

/**
 * `[PQ.199]` La misma etiqueta en un rollo de UNA a lo ancho (el amarillo de 60 × 29 o de 55 × 25): una por hoja y SIN
 * girar, porque ese rollo ya es horizontal. Tiene unos 3 mm menos de alto que la celda girada: la barra baja y el
 * nombre se reparte en dos renglones; en el de 55 × 25 todo baja un escalón.
 * ⛔ NO MEDIDO en la impresora: que el lector lea la barra a ese alto y que 1.4–1.7 mm de letra se lean en térmico.
 */
export function cssEtiquetaCajaRecepcionSuelta(r: RolloSuelto): string {
  const chico = r.anchoMm < 58;
  return [
    'body{margin:0}',
    `.ecr{position:relative;box-sizing:border-box;width:${r.anchoMm}mm;height:${r.etiquetaAltoMm}mm;overflow:hidden;background:white;break-after:page;page-break-after:always}`,
    '.ecr:last-child{break-after:auto;page-break-after:auto}',
    `.ecr-in{width:100%;height:100%;box-sizing:border-box;padding:${r.margenMm}mm;display:flex;flex-direction:column;`,
    'color:black;font-family:Arial,Helvetica,sans-serif;overflow:hidden}',
    CSS_CONTENIDO_CAJA_RECEPCION,
    chico
      ? [
          '.ecr-clave{font-size:3.4mm}', '.ecr-cad-v{font-size:3.6mm}', '.ecr-cons{font-size:4.6mm}', '.ecr-c-m{font-size:3.8mm}', '.ecr-c-s{font-size:2.8mm}',
          '.ecr-bar{height:5.5mm;margin-top:0.6mm}', '.ecr-uxc{font-size:3mm;margin-top:0.4mm}', '.ecr-nombre{font-size:2.4mm;margin-top:0.3mm}',
          '.ecr-n-m{font-size:2mm;line-height:1.1}', '.ecr-n-s{font-size:2mm;line-height:1.1}', '.ecr-n-xs{font-size:1.4mm;line-height:1.05}',
        ].join('')
      : [
          '.ecr-bar{height:6.5mm}', '.ecr-nombre{font-size:2.8mm}',
          '.ecr-n-m{font-size:2.4mm;line-height:1.1}', '.ecr-n-s{font-size:2.2mm;line-height:1.1}', '.ecr-n-xs{font-size:1.7mm;line-height:1.05}',
        ].join(''),
  ].join('');
}

/** Una etiqueta por hoja, como sale el rollo de una a lo ancho. */
export function etiquetasCajaRecepcionSueltasHtml(etiquetas: readonly EtiquetaCajaRecepcion[]): string {
  return etiquetas.map(etiquetaCajaRecepcionHtml).join('');
}
