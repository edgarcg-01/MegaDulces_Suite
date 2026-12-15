import type { ChecadoEtiquetaCJ, ChecadoEtiquetaP } from '@megadulces/contracts';
import { anchoBarrasMm, barrasSvg, escHtml } from '@megadulces/ui-web';
import { printIsolated } from '../../shared/util/print-isolated';
import { ROLLOS_AMARILLOS, paginaTscAmarilla, type RolloAmarillo } from './anden/etiqueta-ubicacion';
import { codigoEtiqueta } from './checado-etiquetas';

/**
 * `[GP.ST.8]` La **etiqueta del bulto** que sale cuando la checadora cierra una paquetería o cuenta una unidad
 * cerrada (pedido de Telemarketing, 2026-12-12). Va en el **mismo rollo amarillo de las ubicaciones** (55 × 25 o
 * 60 × 29, `ROLLOS_AMARILLOS`) y en la misma TSC TE200, por el navegador (`printIsolated`), sin TSPL.
 *
 * ⚠️ **Todavía no la llama nadie.** El checado (`almacen-checar.component.ts`) imprime hoy la suya en el rollo de 3
 * (`checado-etiquetas.ts`, GP.4). Cambiarla por ésta es GP.ST.9 y espera el «sí» de Edgar (§9 del anexo GP
 * Telemarketing). Esto es la pieza de papel, probada sola, para que el día que el checado la pida el formato ya
 * esté medido en la impresora.
 *
 * ⭐ **Habla igual que el checado**, con las unidades que use el pedido (David, 2026-12-13): la paquetería es «P1, P2…»
 * y lo cerrado es «1/7 … 7/7» sobre TODO el pedido aunque mezcle cajas, bultos y cubetas; el código de barras
 * es el mismo `codigoEtiqueta` que ya escanea la pistola. Los adaptadores `bultoDeCajaP` y `bultoDeCerrada` toman lo
 * que el servidor ya manda (`ChecadoEtiquetaP`, `ChecadoEtiquetaCJ`): no hace falta un dato nuevo, salvo la parada
 * y el camión (GP.ST.10), que mientras no existan salen en blanco.
 *
 * El dibujo, de arriba abajo:
 *   · cliente (negritas, se corta con «…»), folio del pedido y camión;
 *   · el NÚMERO en grande («P2» o «3/7»), el empaque (PAQUETERÍA, CAJA, BULTO…) y qué lleva;
 *   · las barras (CODE128 de 12 dígitos, 2 puntos por módulo), la caja negra con la PARADA y —sólo en paquetería—
 *     un QR para ver qué se empacó. La parada dice «PARADA» y no «P»: «P2» ya es la caja P2.
 *
 * ⭐ El QR mide **10.5 mm** porque cada cuadro cae en 4 puntos enteros de la impresora (203 dpi, 0.125 mm por
 * punto): 21 cuadros × 4 × 0.125. A 3 puntos (7.9 mm) la lectura fue dudosa en la hoja de prueba; a 2, no leyó.
 * Por eso el QR lleva SÓLO el código corto (`UD4001-0002840/P3`, modo alfanumérico, versión 1): una liga web es
 * versión 3 (29 cuadros) y pediría ≥ 11 mm, que no cabe junto a las barras en 52 mm útiles (D-T13).
 *
 * Deuda con nombre (ley 9): es el tercer QR de la Suite (`libs/ui-web/src/qr/qr-svg.ts` con zxing, que mete su
 * propio margen y no deja fijar el cuadro en puntos; y `rh/firma/firma-qr.ts`, que lo dibuja para PDF). Éste fija
 * el cuadro en puntos de impresora; cuando se libere el barril de `ui-web`, los tres se juntan ahí.
 * Colores con palabra (black/white): papel térmico, no suma a la deuda de hex.
 */

/**
 * Los dos tipos de bulto del checado (`checado.service.ts`), con su misma numeración:
 *   · **paquetería** (la caja P): sueltos de varios productos empacados juntos. Se numera aparte: «P1», «P2»…
 *   · **cerrada**: lo que va en su empaque (caja, bulto o cubeta). Se numera sobre TODO el pedido, mezclando
 *     unidades: «1/7 … 7/7» aunque sean 4 cajas, 2 bultos y 1 cubeta (`etiquetasCJ`, decisión del 2026-10-08).
 *     Para el servidor sólo CJA, BTO y CUB son cerradas (`UNIDADES_CERRADAS` en `libs/commercial/src/lib/shared/kdii-codigo.ts`):
 *     una bolsa (BOL) o un paquete (PAQ) van a la paquetería y no llevan etiqueta propia. Si una bolsa grande debe
 *     llevarla es D-T16 del anexo; la tabla de abajo ya sabe nombrarla.
 */
export type TipoBulto = 'paqueteria' | 'cerrada';

/** El nombre del empaque en el papel. Las claves son las que manda el checado (`check_scans.unidad`). */
export const EMPAQUE_ROTULO: Readonly<Record<string, string>> = {
  CJA: 'CAJA', BTO: 'BULTO', CUB: 'CUBETA', BOL: 'BOLSA', PAQ: 'PAQUETE', EXH: 'EXHIBIDOR', PZA: 'PIEZA',
};

/** «CAJA», «BULTO»…; una unidad que no está en la tabla sale con su clave tal cual (nunca se adivina el nombre). */
export function rotuloEmpaque(tipo: TipoBulto, empaque: string | null): string {
  if (tipo === 'paqueteria') return 'PAQUETERÍA';
  const u = String(empaque ?? '').trim().toUpperCase();
  // Sin unidad, el checado la cuenta como caja (`cerradasTexto`, `?? 'CJA'`): aquí igual, para que digan lo mismo.
  if (!u) return 'CAJA';
  return EMPAQUE_ROTULO[u] ?? u;
}

export interface EtiquetaBulto {
  /** Cliente o destino como lo trae el pedido (`destino` del checado); `null` sale en blanco, nunca inventado. */
  cliente: string | null;
  /** El pedido como lo lee la persona: `UD4001-0002840`. */
  pedido: string;
  tipo: TipoBulto;
  /** El 3 de «P3» (paquetería) o de «3/7» (cerrada). */
  numero: number;
  /** Cerrada: cuántas unidades cerradas lleva el pedido (el 7 de «3/7»). Paquetería: `null`. */
  total: number | null;
  /**
   * `[GP.ST.14]` Paquetería: su lugar entre TODOS los bultos del pedido («11/12»). Con él, el número grande es «11/12»
   * y el rótulo dice «PAQUETERÍA P1». Sin él (o en lo cerrado), como siempre.
   */
  lugar?: { n: number; total: number } | null;
  /** Cerrada: la clave de su empaque (hoy CJA, BTO o CUB). Paquetería: `null`. */
  empaque: string | null;
  /** Qué lleva, en una línea: el producto (cerrada) o «12 artículos · 4 productos» (paquetería). */
  detalle: string;
  /** Lo que codifican las barras (`codigoEtiqueta` de `checado-etiquetas.ts`: 12 dígitos, el mismo de hoy). */
  codigo: string;
  /** Parada de entrega (1 = la primera). `null` = todavía no hay ruta: sale «—», no un número inventado. */
  parada: number | null;
  /** La unidad de reparto (el camión, `U 00008`). `null` = no asignada: sale «U —». */
  unidad: string | null;
}

/** Parada y camión del pedido. Hoy no hay vista que los dé antes de embarcar (GP.ST.10): van en blanco. */
export interface RutaDelBulto {
  parada: number | null;
  unidad: string | null;
}
export const SIN_RUTA: RutaDelBulto = { parada: null, unidad: null };

const plural = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

/** La caja P que el checado cierra (`ChecadoEtiquetaP`), como etiqueta amarilla. */
export function bultoDeCajaP(e: ChecadoEtiquetaP, ruta: RutaDelBulto = SIN_RUTA): EtiquetaBulto {
  return {
    cliente: e.destino,
    pedido: e.order_code,
    tipo: 'paqueteria',
    numero: e.numero,
    total: null,
    lugar: e.n != null && e.total != null && e.total > 0 ? { n: e.n, total: e.total } : null,
    empaque: null,
    detalle: `${plural(e.articulos, 'artículo', 'artículos')} · ${plural(e.productos, 'producto', 'productos')}`,
    codigo: codigoEtiqueta(e.order_code, 'P', e.numero),
    parada: ruta.parada,
    unidad: ruta.unidad,
  };
}

/** Una unidad cerrada del pedido (`ChecadoEtiquetaCJ`, «3/7»), como etiqueta amarilla. */
export function bultoDeCerrada(e: ChecadoEtiquetaCJ, orderCode: string, destino: string | null, ruta: RutaDelBulto = SIN_RUTA): EtiquetaBulto {
  return {
    cliente: destino,
    pedido: orderCode,
    tipo: 'cerrada',
    numero: e.n,
    total: e.total,
    empaque: e.unidad,
    detalle: e.producto ?? e.sku ?? '',
    codigo: codigoEtiqueta(orderCode, 'C', e.n),
    parada: ruta.parada,
    unidad: ruta.unidad,
  };
}

/** El rótulo del empaque; la paquetería con lugar dice cuál caja P es («PAQUETERÍA P1»), porque el número grande ya no. */
export function rotuloDe(e: Pick<EtiquetaBulto, 'tipo' | 'empaque' | 'numero' | 'lugar'>): string {
  const r = rotuloEmpaque(e.tipo, e.empaque);
  return e.tipo === 'paqueteria' && e.lugar ? `${r} P${Math.max(0, Math.trunc(e.numero))}` : r;
}

/** Lo que se lee de lejos: «P3» o «3/7»; la paquetería con su lugar en el pedido, «11/12» (`[GP.ST.14]`). */
export function numeroGrande(e: Pick<EtiquetaBulto, 'tipo' | 'numero' | 'total' | 'lugar'>): string {
  const n = Math.max(0, Math.trunc(e.numero));
  if (e.tipo === 'paqueteria' && e.lugar) return `${Math.trunc(e.lugar.n)}/${Math.trunc(e.lugar.total)}`;
  if (e.tipo === 'paqueteria') return `P${n}`;
  return e.total != null && e.total > 0 ? `${n}/${Math.trunc(e.total)}` : String(n);
}

/** «3/7» va a tamaño completo; «12/45» y «100/120» se achican para no comerse el rótulo del empaque. */
export function claseNumero(t: string): '' | 'eb-num-m' | 'eb-num-s' {
  if (t.length <= 3) return '';
  return t.length <= 5 ? 'eb-num-m' : 'eb-num-s';
}

/** Puntos de impresora por cuadro del QR, y mm por punto a 203 dpi. */
export const QR_PUNTOS_POR_CUADRO = 4;
export const MM_POR_PUNTO = 0.125;

/** Tamaños de letra por rollo, en mm. Las medidas de la hoja vienen de `ROLLOS_AMARILLOS` (no se copian). */
const LETRA: Record<RolloAmarillo, { cli: number; fol: number; num: number; tipo: number; det: number; par: number; cap: number }> = {
  '55x25': { cli: 2.6, fol: 2.0, num: 8, tipo: 2.6, det: 2.0, par: 4.6, cap: 1.4 },
  '60x29': { cli: 2.9, fol: 2.2, num: 10, tipo: 2.9, det: 2.2, par: 5.6, cap: 1.6 },
};

/** El texto del QR: el pedido y la caja P. En mayúsculas para que entre en modo alfanumérico (más chico). */
export function textoQrBulto(pedido: string, numero: number): string {
  return `${String(pedido ?? '').trim().toUpperCase()}/P${Math.max(0, Math.trunc(numero))}`;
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

/** La etiqueta en HTML. `qr` sólo se pinta si el bulto es de paquetería (los cerrados no lo necesitan). */
export function etiquetaBultoHtml(e: EtiquetaBulto, qr: QrDibujado | null = null): string {
  const parada = e.parada != null && e.parada > 0 ? String(Math.trunc(e.parada)) : '—';
  const unidad = e.unidad?.trim() ? e.unidad.trim() : 'U —';
  const grande = numeroGrande(e);
  const clase = claseNumero(grande);
  const conQr = e.tipo === 'paqueteria' && qr;
  return `
          <div class="et eb eb-${e.tipo}">
            <div class="eb-top"><span class="eb-cli">${escHtml(e.cliente ?? '')}</span><span class="eb-fol">${escHtml(e.pedido)} · ${escHtml(unidad)}</span></div>
            <div class="eb-mid"><span class="eb-num${clase ? ' ' + clase : ''}">${grande}</span><span class="eb-tipo"><b>${escHtml(rotuloDe(e))}</b><span>${escHtml(e.detalle)}</span></span></div>
            <div class="eb-bot">${barrasSvg(e.codigo, 'eb-bar', anchoBarrasMm(e.codigo))}<span class="eb-par"><span>PARADA</span><b>${parada}</b></span>${conQr ? `<span class="eb-qr" style="width:${qr.mm}mm;height:${qr.mm}mm">${qr.svg}</span>` : ''}</div>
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
    `.eb-num{font-weight:900;font-size:${l.num}mm;line-height:.9;min-width:6mm;white-space:nowrap}`,
    `.eb-num-m{font-size:${Math.round(l.num * 0.75 * 100) / 100}mm}`,
    `.eb-num-s{font-size:${Math.round(l.num * 0.6 * 100) / 100}mm}`,
    '.eb-tipo{flex:1;display:flex;flex-direction:column;min-width:0}',
    `.eb-tipo b{font-size:${l.tipo}mm}`,
    `.eb-tipo span{font-size:${l.det}mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`,
    '.eb-bot{display:flex;align-items:flex-end;gap:1.2mm}',
    `.eb-bar{display:block;flex:0 0 auto;height:${r.barrasAltoMm}mm}`,
    '.eb-par{align-self:stretch;display:flex;flex-direction:column;align-items:center;justify-content:center;background:black;color:white;',
    'padding:.2mm 1mm;border-radius:.6mm;min-width:11mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    `.eb-par span{font-size:${l.cap}mm;font-weight:700;line-height:1.1;letter-spacing:.1mm}`,
    `.eb-par b{font-size:${l.par}mm;line-height:1}`,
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
