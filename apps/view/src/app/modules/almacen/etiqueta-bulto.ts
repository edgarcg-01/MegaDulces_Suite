import { anchoBarrasMm, barrasSvg, escHtml } from '@megadulces/ui-web';
import { printIsolated } from '../../shared/util/print-isolated';
import { ROLLOS_AMARILLOS, paginaTscAmarilla, type RolloAmarillo } from './anden/etiqueta-ubicacion';

/**
 * `[GP.ST.8]` La **etiqueta del bulto** que sale cuando la checadora cierra una bolsa, una paquetería o un bulto
 * (pedido de Telemarketing, 2026-12-12). Va en el **mismo rollo amarillo de las ubicaciones** (55 × 25 o 60 × 29,
 * `ROLLOS_AMARILLOS`) y en la misma TSC TE200, por el navegador (`printIsolated`), sin TSPL.
 *
 * ⚠️ **Todavía no la llama nadie.** El checado (`checado.service.ts`) sólo recibe olas surtidas en la Suite y la
 * unidad y la parada de un pedido abierto no tienen vista (D1–D3 del anexo GP Telemarketing). Esto es la pieza
 * de papel, probada sola, para que el día que el checado la pida el formato ya esté medido en la impresora.
 *
 * El dibujo, de arriba abajo (hoja de prueba impresa y leída el 2026-12-13, los dos rollos):
 *   · cliente (negritas, se corta con «…») y folio del pedido;
 *   · el NÚMERO del bulto en grande, su tipo y qué lleva;
 *   · las barras (CODE128 de 12 dígitos, 2 puntos por módulo), la caja negra con la PARADA y la unidad, y —sólo en
 *     paquetería— un QR para ver qué se empacó.
 *
 * ⭐ El QR mide **10.5 mm** porque cada cuadro cae en 4 puntos enteros de la impresora (203 dpi, 0.125 mm por
 * punto): 21 cuadros × 4 × 0.125. A 3 puntos (7.9 mm) la lectura fue dudosa en la hoja de prueba; a 2, no leyó.
 * Por eso el QR lleva SÓLO el código corto del bulto (`UD4001-0002840/3`, modo alfanumérico, versión 1): una liga
 * web es versión 3 (29 cuadros) y pediría ≥ 11 mm, que no cabe junto a las barras en 52 mm útiles (D5).
 *
 * Deuda con nombre (ley 9): es el tercer QR de la Suite (`libs/ui-web/src/qr/qr-svg.ts` con zxing, que mete su
 * propio margen y no deja fijar el cuadro en puntos; y `rh/firma/firma-qr.ts`, que lo dibuja para PDF). Éste fija
 * el cuadro en puntos de impresora; cuando se libere el barril de `ui-web`, los tres se juntan ahí.
 * Colores con palabra (black/white): papel térmico, no suma a la deuda de hex.
 */
export type TipoBulto = 'bulto' | 'paqueteria' | 'bolsa';

export const TIPO_BULTO_ROTULO: Record<TipoBulto, string> = { bulto: 'BULTO', paqueteria: 'PAQUETERÍA', bolsa: 'BOLSA' };

export interface EtiquetaBulto {
  /** Nombre del cliente; `null` sale en blanco (nunca un nombre inventado). */
  cliente: string | null;
  /** El pedido como lo lee la persona: `UD4001-0002840`. */
  pedido: string;
  /** El número del bulto dentro del pedido (1, 2, 3…): lo que se lee de lejos. */
  numero: number;
  tipo: TipoBulto;
  /** Qué lleva, en una línea: «Paleta de cajeta · 1 caja», «8 paquetes · 3 productos». */
  detalle: string;
  /** Lo que codifican las barras (`codigoEtiqueta` de `checado-etiquetas.ts`: 12 dígitos). */
  codigo: string;
  /** Parada de entrega (1 = la primera). `null` = todavía no hay ruta: sale «P —», no un número inventado. */
  parada: number | null;
  /** La unidad (`U 00008`). `null` = no asignada: sale «U —». */
  unidad: string | null;
}

/** Puntos de impresora por cuadro del QR, y mm por punto a 203 dpi. */
export const QR_PUNTOS_POR_CUADRO = 4;
export const MM_POR_PUNTO = 0.125;

/** Tamaños de letra por rollo, en mm. Las medidas de la hoja vienen de `ROLLOS_AMARILLOS` (no se copian). */
const LETRA: Record<RolloAmarillo, { cli: number; fol: number; num: number; tipo: number; det: number; par: number }> = {
  '55x25': { cli: 2.6, fol: 2.0, num: 8, tipo: 2.6, det: 2.0, par: 5 },
  '60x29': { cli: 2.9, fol: 2.2, num: 10, tipo: 2.9, det: 2.2, par: 6 },
};

/** El texto del QR: el pedido y el número del bulto. En mayúsculas para que entre en modo alfanumérico (más chico). */
export function textoQrBulto(pedido: string, numero: number): string {
  return `${String(pedido ?? '').trim().toUpperCase()}/${Math.max(0, Math.trunc(numero))}`;
}

/** ¿Cabe en el modo alfanumérico del QR? (0–9, A–Z, espacio y $ % * + - . / :) */
export const esAlfanumericoQr = (t: string): boolean => /^[0-9A-Z $%*+\-./:]+$/.test(t);

export interface QrDibujado {
  /** Cuadros por lado (21 en la versión 1). */
  cuadros: number;
  /** Lado impreso en mm: cuadros × puntos por cuadro × mm por punto. */
  mm: number;
  svg: string;
}

/**
 * El QR como SVG en texto, un cuadro = 4 puntos de impresora. `null` si el texto está vacío o el codificador
 * falla: la etiqueta sale sin QR y se sigue leyendo por las barras y el texto.
 * El codificador (`qrcode-generator`, ya en `package.json`) se carga sólo la primera vez que se pide un QR.
 */
export async function qrBulto(texto: string): Promise<QrDibujado | null> {
  const t = String(texto ?? '').trim();
  if (!t) return null;
  try {
    const { default: qrcode } = await import('qrcode-generator');
    const q = qrcode(0, 'M');
    q.addData(t, esAlfanumericoQr(t) ? 'Alphanumeric' : 'Byte');
    q.make();
    const n = q.getModuleCount();
    const partes: string[] = [];
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (!q.isDark(r, c)) { c++; continue; }
        const ini = c;
        while (c < n && q.isDark(r, c)) c++;
        partes.push(`M${ini} ${r}h${c - ini}v1h-${c - ini}z`);
      }
    }
    const mm = Math.round(n * QR_PUNTOS_POR_CUADRO * MM_POR_PUNTO * 100) / 100;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="eb-qrsvg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR del bulto"><path d="${partes.join('')}" fill="black"/></svg>`;
    return { cuadros: n, mm, svg };
  } catch {
    return null;
  }
}

/** La etiqueta en HTML. `qr` sólo se pinta si el bulto es de paquetería (los demás no lo necesitan). */
export function etiquetaBultoHtml(e: EtiquetaBulto, qr: QrDibujado | null = null): string {
  const parada = e.parada != null && e.parada > 0 ? `P${Math.trunc(e.parada)}` : 'P —';
  const unidad = e.unidad?.trim() ? e.unidad.trim() : 'U —';
  const conQr = e.tipo === 'paqueteria' && qr;
  return `
          <div class="et eb eb-${e.tipo}">
            <div class="eb-top"><span class="eb-cli">${escHtml(e.cliente ?? '')}</span><span class="eb-fol">${escHtml(e.pedido)}</span></div>
            <div class="eb-mid"><span class="eb-num">${Math.max(0, Math.trunc(e.numero))}</span><span class="eb-tipo"><b>${TIPO_BULTO_ROTULO[e.tipo]}</b><span>${escHtml(e.detalle)}</span></span></div>
            <div class="eb-bot">${barrasSvg(e.codigo, 'eb-bar', anchoBarrasMm(e.codigo))}<span class="eb-par"><b>${parada}</b><span>${escHtml(unidad)}</span></span>${conQr ? `<span class="eb-qr" style="width:${qr.mm}mm;height:${qr.mm}mm">${qr.svg}</span>` : ''}</div>
          </div>`;
}

/**
 * La hoja: una etiqueta por página, como sale el rollo. Alto 24.6 (o 28.6) y no 25: con la etiqueta exacta a la
 * hoja, el redondeo del navegador mete una hoja en blanco (la lección de la etiqueta de ubicación).
 */
export function cssEtiquetaBulto(rollo: RolloAmarillo): string {
  const r = ROLLOS_AMARILLOS[rollo];
  const l = LETRA[rollo];
  return [
    'body{margin:0}',
    `.et{box-sizing:border-box;width:${r.anchoMm}mm;height:${r.etiquetaAltoMm}mm;padding:${r.margenMm}mm;display:flex;flex-direction:column;justify-content:space-between;`,
    'color:black;font-family:Arial,Helvetica,sans-serif;overflow:hidden;break-after:page;page-break-after:always}',
    '.et:last-child{break-after:auto;page-break-after:auto}',
    '.eb-top{display:flex;justify-content:space-between;align-items:baseline;gap:1mm;white-space:nowrap}',
    `.eb-cli{font-weight:700;font-size:${l.cli}mm;overflow:hidden;text-overflow:ellipsis;min-width:0}`,
    `.eb-fol{font-size:${l.fol}mm;flex:0 0 auto}`,
    '.eb-mid{display:flex;align-items:center;gap:1.5mm}',
    `.eb-num{font-weight:900;font-size:${l.num}mm;line-height:.9;min-width:6mm}`,
    '.eb-tipo{flex:1;display:flex;flex-direction:column;min-width:0}',
    `.eb-tipo b{font-size:${l.tipo}mm}`,
    `.eb-tipo span{font-size:${l.det}mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`,
    '.eb-bot{display:flex;align-items:flex-end;gap:1.2mm}',
    `.eb-bar{display:block;flex:0 0 auto;height:${r.barrasAltoMm}mm}`,
    '.eb-par{align-self:stretch;display:flex;flex-direction:column;align-items:center;justify-content:center;background:black;color:white;',
    'padding:.4mm 1mm;border-radius:.6mm;min-width:11mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    `.eb-par b{font-size:${l.par}mm;line-height:1}`,
    `.eb-par span{font-size:${l.det}mm;font-weight:700}`,
    '.eb-qr{display:block;flex:0 0 auto;margin-left:auto}',
    '.eb-qr svg{display:block;width:100%;height:100%}',
  ].join('');
}

/** Todas las etiquetas, una por hoja. Los QR de paquetería se dibujan antes (el codificador es diferido). */
export async function etiquetasBultoHtml(es: readonly EtiquetaBulto[]): Promise<string> {
  const qrs = await Promise.all(es.map((e) => (e.tipo === 'paqueteria' ? qrBulto(textoQrBulto(e.pedido, e.numero)) : Promise.resolve(null))));
  return es.map((e, i) => etiquetaBultoHtml(e, qrs[i])).join('');
}

/** Manda las etiquetas a imprimir en el rollo amarillo elegido. */
export async function imprimirEtiquetasBulto(es: readonly EtiquetaBulto[], rollo: RolloAmarillo, onDone?: () => void): Promise<void> {
  printIsolated({
    html: await etiquetasBultoHtml(es),
    page: paginaTscAmarilla(rollo),
    css: cssEtiquetaBulto(rollo),
    bodyClass: 'etiqueta-bulto-printing',
    fallbackClass: 'etiqueta-bulto-fallback',
    onDone,
  });
}
