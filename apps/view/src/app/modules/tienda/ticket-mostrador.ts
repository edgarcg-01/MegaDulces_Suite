/**
 * `[PDV.TKT]` La opción B del ticket de mostrador (Edgar, 2026-12-18): la marca grande, los datos fiscales en letra chica,
 * cada producto con su mayoreo dicho en palabras, TOTAL y Cambio grandes, el folio en código de barras y, cuando exista la
 * página para facturar, el QR.
 *
 * Se arma en dos pasos: {@link bloquesTicketMostrador} dice QUÉ lleva el ticket, con su estilo, y {@link escPosDeBloques}
 * lo dice en las órdenes de la impresora. Lo que se usa aquí está MEDIDO en la Star BSC10 de red el 2026-12-18 (Edgar vio
 * el papel): doble ancho y alto, negritas, doble alto, centrado, letra B, la tabla PC850 para los acentos, CODE128 con su
 * texto y QR modelo 2. El doble alto quedaba pegado a sus vecinos: lleva aire arriba y abajo (`ESC J`).
 *
 * ⚠️ El QR NO se imprime mientras no haya a dónde llevarlo (`urlFactura` nula): la página para facturar es de la ficha
 * `FASE_PDV_ANEXO_FACTURA_POR_QR_2026-12-18.md`. Un QR que lleva a ningún lado afirma algo que no es.
 */
import { pesos, precioRenglon, r2, totalesCaja, type LineaCaja } from './caja-motor';
import type { DatosTicketCaja } from './caja-libro/ticket-de-caja';
import { AVANCE_ANTES_DEL_CORTE, CORTE } from './escpos-ticket';

export type EstiloTexto = 'normal' | 'negrita' | 'chico' | 'grande' | 'marca';
export type Bloque =
  | { t: 'texto'; texto: string; estilo: EstiloTexto; centro: boolean }
  | { t: 'raya' }
  | { t: 'blanco' }
  | { t: 'barras'; dato: string }
  | { t: 'qr'; dato: string };

/** Los datos fiscales de la sucursal (ley: RFC y régimen del emisor, domicilio). Hoy no hay de dónde leerlos. */
export interface DatosFiscales { razonSocial: string | null; rfc: string | null; regimen: string | null; domicilio: string | null }

export interface DatosTicketMostrador extends DatosTicketCaja {
  /** El nombre de la caja («Caja 1»), si está registrada. */
  caja: string | null;
  ahora: Date;
  /** Lo que dice arriba: «TICKET DE PRÁCTICA» mientras la caja no venda de verdad. */
  marca: string;
  pie: string | null;
  fiscal: DatosFiscales | null;
  /** La liga de la página para facturar este ticket. Nula: no hay QR. */
  urlFactura: string | null;
}

/** El pie del ticket de práctica, corto para la letra chica: el de la opción B que vio Edgar. */
export const PIE_PRACTICA_CORTO = 'Simulación: no es comprobante ni venta en Kepler.';

/** Caracteres por renglón de la letra B: 56 donde la A da 42 (hoja de datos de la BSC10). */
export const anchoChico = (ancho: number): number => Math.floor((ancho * 4) / 3);

const horaMx = (d: Date): string => {
  const p = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d).reduce<Record<string, string>>((a, x) => ({ ...a, [x.type]: x.value }), {});
  return `${p['day']}/${p['month']}/${p['year']} ${p['hour']}:${p['minute']}`;
};

/** Recorta con un punto: en el rollo el «…» no existe y «...» ocupa tres. */
const corta = (t: string, n: number): string => (t.length <= n ? t : t.slice(0, Math.max(0, n - 1)) + '.');

/** `izq ...... der` al ancho exacto. Si no cabe, se recorta primero la izquierda (texto libre), nunca el importe. */
export function fila(izq: string, der: string, ancho: number): string {
  const b = corta(der, ancho);
  const a = corta(izq, Math.max(0, ancho - b.length - 1));
  return a + ' '.repeat(Math.max(1, ancho - a.length - b.length)) + b;
}

/** Texto libre en renglones del ancho; una palabra más larga que el renglón se parte. */
export function envolver(texto: string, ancho: number): string[] {
  const out: string[] = [];
  let ln = '';
  for (const palabra of texto.split(/\s+/).filter(Boolean)) {
    if ((ln ? ln + ' ' + palabra : palabra).length > ancho) {
      if (ln) out.push(ln);
      let p = palabra;
      while (p.length > ancho) { out.push(p.slice(0, ancho)); p = p.slice(ancho); }
      ln = p;
    } else ln = ln ? ln + ' ' + palabra : palabra;
  }
  if (ln) out.push(ln);
  return out;
}

const cant = (n: number): string => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3))));

/** Dinero sin signo, para la columna del P.U. (el `$` cuesta un carácter que el renglón no tiene). */
const importeSinSigno = (v: number): string => r2(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Las columnas del renglón 2 de una partida, alineadas con su encabezado: cantidad (8), precio unitario (9, a la
 * derecha) e impuesto (11). El importe lo pone {@link fila} pegado al borde derecho.
 */
export function columnas(cantidad: string, pu: string, impuesto: string): string {
  return '  ' + cantidad.padEnd(8) + pu.padStart(9) + '  ' + impuesto.padEnd(11);
}

/** Qué impuestos lleva el producto, con su tasa: «IVA 16%», «IEPS 8%», «IVA 0%» o los dos, «IVA16 IEPS8». */
export function impuestoDe(l: Pick<LineaCaja, 'ivaPct' | 'iepsPct'>): string {
  if (l.ivaPct > 0 && l.iepsPct > 0) return `IVA${l.ivaPct} IEPS${l.iepsPct}`;
  if (l.iepsPct > 0) return `IEPS ${l.iepsPct}%`;
  return `IVA ${l.ivaPct}%`;
}

/** « 16%» si todos los productos que causan el impuesto lo llevan a la misma tasa; vacío si hay más de una. */
function tasaUnica(tasas: number[]): string {
  const t = [...new Set(tasas.filter((x) => x > 0))];
  return t.length === 1 ? ` ${t[0]}%` : '';
}

/** Qué lleva el ticket, en orden. Cada renglón cabe en su letra: `ancho` en la A, {@link anchoChico} en la B. */
export function bloquesTicketMostrador(d: DatosTicketMostrador, ancho = 42): Bloque[] {
  const chico = anchoChico(ancho);
  const out: Bloque[] = [];
  const tx = (texto: string, estilo: EstiloTexto = 'normal', centro = false) => out.push({ t: 'texto', texto, estilo, centro });
  const varios = (texto: string, estilo: EstiloTexto, centro = false) =>
    envolver(texto, estilo === 'chico' ? chico : estilo === 'marca' ? Math.floor(ancho / 2) : ancho).forEach((l) => tx(l, estilo, centro));

  // Arriba: la marca y los datos de ley. Sin el dato, se dice qué falta en vez de inventarlo.
  tx('MEGA DULCES', 'marca', true);
  const f = d.fiscal;
  varios(f?.razonSocial || '[RAZÓN SOCIAL DEL EMISOR]', 'chico', true);
  varios(`RFC ${f?.rfc || '[RFC]'} - Régimen ${f?.regimen || '[RÉGIMEN]'}`, 'chico', true);
  varios(`Sucursal ${d.sucursalNombre || d.sucursal || '[SUCURSAL]'} - ${f?.domicilio || '[DOMICILIO, CP]'}`, 'chico', true);
  out.push({ t: 'blanco' });

  if (d.marca) tx(d.marca, 'negrita', true);
  tx(fila(horaMx(d.ahora), 'Folio ' + d.folio, ancho));
  varios([d.caja, d.cajero ? 'Atendió ' + d.cajero : null].filter(Boolean).join(' - '), 'normal');
  if (d.cliente) {
    varios('Cliente: ' + (d.cliente.clave ? `${d.cliente.nombre} (${d.cliente.clave})` : d.cliente.nombre), 'normal');
    if (d.cliente.rfc) tx('RFC del cliente ' + d.cliente.rfc, 'chico');
  }
  out.push({ t: 'raya' });

  // Las partidas en columnas (Edgar, 2026-12-18: «código, descripción, P.U., importe», y cada una dice sus impuestos):
  //   renglón 1: código y descripción; renglón 2: cantidad, P.U., impuesto e importe, cada uno en su columna.
  const vivas = d.lineas.filter((x) => !x.quitado);
  tx('CÓD.  DESCRIPCIÓN', 'negrita');
  tx(fila(columnas('CANT', 'P.U.', 'IMPUESTO'), 'IMPORTE', ancho), 'negrita');
  out.push({ t: 'raya' });
  for (const l of vivas) {
    const codigo = l.codigo ? l.codigo + ' ' : '';
    envolver(codigo + (l.nombre || 'PRODUCTO'), ancho).forEach((r, i) => tx(i === 0 ? r : corta(' '.repeat(Math.min(codigo.length, 6)) + r, ancho)));
    const p = precioRenglon(l);
    tx(fila(columnas(`${cant(l.cantidad)} ${l.unidad}`, 'x ' + importeSinSigno(p.precio), impuestoDe(l)), pesos(r2(l.cantidad * p.precio)), ancho));
    if (p.escalon && p.precio < p.lista) tx(corta(`    Mayoreo desde ${cant(p.escalon.desde)}: antes ${pesos(p.lista)} c/u`, chico), 'chico');
  }
  out.push({ t: 'raya' });

  // Los totales: lo que salió de la MISMA función que pinta la pantalla. Cada impuesto con su tasa, si es una sola.
  const t = totalesCaja(d.lineas);
  tx(`${cant(t.articulos)} ${t.articulos === 1 ? 'artículo' : 'artículos'}`);
  tx(fila('Subtotal sin impuestos', pesos(r2(t.total - t.iva - t.ieps)), ancho));
  if (t.iva) tx(fila(`IVA${tasaUnica(vivas.map((l) => l.ivaPct))} incluido`, pesos(t.iva), ancho));
  if (t.ieps) tx(fila(`IEPS${tasaUnica(vivas.map((l) => l.iepsPct))} incluido`, pesos(t.ieps), ancho));
  tx(fila('TOTAL', pesos(t.total), ancho), 'grande');
  for (const p of d.pagos) tx(fila(p.referencia ? `${p.forma} ref. ${p.referencia}` : p.forma, pesos(p.recibido), ancho));
  const cambio = r2(d.pagos.reduce((a, p) => a + (p.cambio || 0), 0));
  if (cambio > 0) tx(fila('Cambio', pesos(cambio), ancho), 'grande');
  if (t.ahorro > 0) varios(`Ahorraste ${pesos(t.ahorro)} con precio de mayoreo`, 'normal', true);

  // El folio en código de barras: para encontrarlo escaneándolo.
  out.push({ t: 'barras', dato: d.folio });
  out.push({ t: 'raya' });

  tx('¿Necesitas factura?', 'negrita', true);
  if (d.urlFactura) {
    out.splice(out.length - 1, 0, { t: 'qr', dato: d.urlFactura });
    varios(`Escanea el código o pídela en caja con el folio ${d.folio}.`, 'chico', true);
  } else {
    varios(`Pídela en caja con el folio ${d.folio}.`, 'chico', true);
  }
  out.push({ t: 'blanco' });
  tx('Gracias por tu compra', 'normal', true);
  if (d.pie) varios(d.pie, 'chico', true);
  return out;
}

/** La tabla PC850 (`ESC t 2`), medida en la Star: los acentos en mayúsculas sí salen. Lo demás fuera de ASCII, sin acento o «?». */
const PC850: Record<string, number> = {
  'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9,
  'ñ': 0xa4, 'Ñ': 0xa5, 'ü': 0x81, 'Ü': 0x9a, '¿': 0xa8, '¡': 0xad, '°': 0xf8,
};

export function aPc850(texto: string): number[] {
  const out: number[] = [];
  for (const ch of texto.normalize('NFC').replace(/…/g, '.')) {
    const c = ch.codePointAt(0) ?? 0x3f;
    if (c >= 0x20 && c < 0x7f) { out.push(c); continue; }
    if (PC850[ch] !== undefined) { out.push(PC850[ch]); continue; }
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const b = base.codePointAt(0) ?? 0x3f;
    out.push(base.length === 1 && b >= 0x20 && b < 0x7f ? b : 0x3f);
  }
  return out;
}

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;
/** Aire, en puntos, arriba y abajo de un renglón de doble alto (Edgar: «un poco pegados los totales»). */
export const AIRE_GRANDE = [14, 10] as const;

/** Los bloques en las órdenes de la impresora, con su avance y su corte. */
export function escPosDeBloques(bloques: Bloque[], ancho = 42): Uint8Array {
  const o: number[] = [ESC, 0x61, 0, GS, 0x21, 0, ESC, 0x74, 2];
  const centrar = (on: boolean) => o.push(ESC, 0x61, on ? 1 : 0);
  for (const b of bloques) {
    if (b.t === 'blanco') { o.push(LF); continue; }
    if (b.t === 'raya') { o.push(...aPc850('-'.repeat(ancho)), LF); continue; }
    if (b.t === 'barras') {
      const d = aPc850('{B' + b.dato);
      centrar(true); o.push(GS, 0x68, 60, GS, 0x77, 2, GS, 0x48, 2, GS, 0x6b, 73, d.length, ...d, LF); centrar(false);
      continue;
    }
    if (b.t === 'qr') {
      const d = aPc850(b.dato); const n = d.length + 3;
      centrar(true);
      o.push(GS, 0x28, 0x6b, 4, 0, 49, 65, 50, 0, GS, 0x28, 0x6b, 3, 0, 49, 67, 6, GS, 0x28, 0x6b, 3, 0, 49, 69, 48);
      o.push(GS, 0x28, 0x6b, n & 0xff, n >> 8, 49, 80, 48, ...d, GS, 0x28, 0x6b, 3, 0, 49, 81, 48, LF);
      centrar(false);
      continue;
    }
    const txt = aPc850(b.texto);
    if (b.centro) centrar(true);
    if (b.estilo === 'negrita') o.push(ESC, 0x45, 1, ...txt, LF, ESC, 0x45, 0);
    else if (b.estilo === 'chico') o.push(ESC, 0x4d, 1, ...txt, LF, ESC, 0x4d, 0);
    else if (b.estilo === 'marca') o.push(ESC, 0x45, 1, GS, 0x21, 0x11, ...txt, LF, GS, 0x21, 0, ESC, 0x45, 0);
    else if (b.estilo === 'grande') o.push(ESC, 0x4a, AIRE_GRANDE[0], ESC, 0x45, 1, GS, 0x21, 0x01, ...txt, LF, GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x4a, AIRE_GRANDE[1]);
    else o.push(...txt, LF);
    if (b.centro) centrar(false);
  }
  for (let i = 0; i < AVANCE_ANTES_DEL_CORTE; i++) o.push(LF);
  o.push(...CORTE);
  return Uint8Array.from(o);
}
