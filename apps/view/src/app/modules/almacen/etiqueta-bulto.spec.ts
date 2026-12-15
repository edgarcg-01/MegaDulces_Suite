import { describe, expect, it } from 'vitest';
import type { ChecadoEtiquetaCJ, ChecadoEtiquetaP } from '@megadulces/contracts';
import { anchoBarrasMm } from '@megadulces/ui-web';
import { ROLLOS_AMARILLOS, anchoUtilMm, type RolloAmarillo } from './anden/etiqueta-ubicacion';
import { codigoEtiqueta, etiquetaDeCaja, etiquetaDeCajaP } from './checado-etiquetas';
import {
  bultoDeCajaP,
  bultoDeCerrada,
  claseNumero,
  cssEtiquetaBulto,
  esAlfanumericoQr,
  etiquetaBultoHtml,
  etiquetasBultoHtml,
  numeroGrande,
  qrBulto,
  rotuloEmpaque,
  textoQrBulto,
  type EtiquetaBulto,
} from './etiqueta-bulto';

/**
 * `[GP.ST.8]` La etiqueta del bulto en el rollo amarillo de las ubicaciones. Las medidas se comprueban en los DOS
 * rollos (la lección de `etiqueta-ubicacion.spec.ts`: una medida probada en uno es media compuerta). Que el QR de
 * 10.5 mm y las barras se LEEN se comprobó impreso a PDF y decodificado con zxing (hoja de prueba, 2026-12-13);
 * aquí se fija la geometría que hizo posible esa lectura, para que nadie la achique sin que una prueba se ponga roja.
 *
 * Desde el 2026-12-13 (tarde) habla las unidades del checado: «P3» la paquetería, «3/7» lo cerrado sobre todo el
 * pedido aunque mezcle cajas, bultos y cubetas (las únicas cerradas para el servidor). Los ejemplos de abajo son la
 * forma que manda el servidor.
 */

const ROLLOS = Object.keys(ROLLOS_AMARILLOS) as RolloAmarillo[];
const PEDIDO = 'UD4001-0002840';
const CAJA_P: ChecadoEtiquetaP = { id: 'p3', numero: 3, order_code: PEDIDO, destino: 'Abarrotes de prueba', articulos: 8, productos: 3 };
/** Un pedido que mezcla unidades: 2 cajas, 1 bulto y 1 cubeta = 4 cerradas, numeradas 1/4 … 4/4 (la bolsa va a la caja P). */
const MEZCLA: ChecadoEtiquetaCJ[] = [
  { n: 1, total: 4, sku: '1001', producto: 'Paleta de cajeta 40 pz', unidad: 'CJA' },
  { n: 2, total: 4, sku: '1001', producto: 'Paleta de cajeta 40 pz', unidad: 'CJA' },
  { n: 3, total: 4, sku: '2002', producto: 'Azúcar glass 25 kg', unidad: 'BTO' },
  { n: 4, total: 4, sku: '3003', producto: 'Chamoy 5 L', unidad: 'CUB' },
];
const BASE: EtiquetaBulto = bultoDeCajaP(CAJA_P, { parada: 2, unidad: 'U 00008' });

describe('[GP.ST.8] etiqueta del bulto · QR de 10.5 mm', () => {
  it('⭐ el QR de la caja P es alfanumérico, de 21 cuadros (versión 1) y mide 21 × 4 puntos × 0.125 = 10.5 mm', async () => {
    const t = textoQrBulto(BASE.pedido, BASE.numero);
    expect(t).toBe('UD4001-0002840/P3');
    expect(esAlfanumericoQr(t)).toBe(true);
    const qr = await qrBulto(t);
    expect(qr?.cuadros).toBe(21);
    expect(qr?.mm).toBe(10.5);
    expect(qr?.svg).toContain('viewBox="0 0 21 21"');
    expect(qr?.svg).toContain('shape-rendering="crispEdges"');
  });

  it('una caja P de dos cifras (P12) sigue cabiendo en 21 cuadros', async () => {
    expect((await qrBulto(textoQrBulto(PEDIDO, 12)))?.cuadros).toBe(21);
  });

  it('NEGATIVA: una liga web ya no cabe en 21 cuadros (por eso el QR lleva el código corto y no una URL, D-T13)', async () => {
    const qr = await qrBulto('https://example.com/c/AB12CD34');
    expect(qr?.cuadros).toBeGreaterThan(21);
    expect(qr?.mm).toBeGreaterThan(10.5);
  });

  it('un texto vacío no inventa un QR', async () => {
    expect(await qrBulto('  ')).toBeNull();
  });

  it('minúsculas del folio se suben a mayúsculas para no salir del modo alfanumérico', () => {
    expect(textoQrBulto('ud4001-0002840', 1)).toBe('UD4001-0002840/P1');
  });
});

describe('[GP.ST.8] etiqueta del bulto · las unidades del mismo pedido', () => {
  it('⭐ un pedido con cajas, bulto y cubeta: cada una con su empaque y numeradas 1/4 … 4/4', () => {
    const es = MEZCLA.map((e) => bultoDeCerrada(e, PEDIDO, 'Abarrotes de prueba'));
    expect(es.map(numeroGrande)).toEqual(['1/4', '2/4', '3/4', '4/4']);
    expect(es.map((e) => rotuloEmpaque(e.tipo, e.empaque))).toEqual(['CAJA', 'CAJA', 'BULTO', 'CUBETA']);
    const h = etiquetaBultoHtml(es[2]);
    expect(h).toContain('<span class="eb-num">3/4</span>');
    expect(h).toContain('<b>BULTO</b><span>Azúcar glass 25 kg</span>');
  });

  it('⭐ dice lo mismo que la etiqueta de hoy del checado: el mismo número grande y el mismo código de barras', () => {
    const hoyP = etiquetaDeCajaP(CAJA_P);
    expect(numeroGrande(BASE)).toBe(hoyP.grande);
    expect(BASE.codigo).toBe(hoyP.codigo);
    expect(BASE.detalle).toBe(hoyP.detalle);
    for (const e of MEZCLA) {
      const hoy = etiquetaDeCaja(e, PEDIDO, 'Abarrotes de prueba');
      const nueva = bultoDeCerrada(e, PEDIDO, 'Abarrotes de prueba');
      expect(numeroGrande(nueva)).toBe(hoy.grande);
      expect(nueva.codigo).toBe(hoy.codigo);
    }
  });

  it('una unidad que no está en la tabla sale con su clave, y sin unidad cuenta como caja (igual que el checado)', () => {
    expect(rotuloEmpaque('cerrada', 'TIRA')).toBe('TIRA');
    expect(rotuloEmpaque('cerrada', 'bto')).toBe('BULTO');
    expect(rotuloEmpaque('cerrada', 'BOL')).toBe('BOLSA'); // por si D-T16 decide que la bolsa grande lleva la suya
    expect(rotuloEmpaque('cerrada', null)).toBe('CAJA');
    expect(rotuloEmpaque('paqueteria', 'CJA')).toBe('PAQUETERÍA');
  });

  it('el número largo se achica: «3/7» completo, «12/45» mediano, «100/120» chico', () => {
    expect(claseNumero('3/7')).toBe('');
    expect(claseNumero('P12')).toBe('');
    expect(claseNumero('12/45')).toBe('eb-num-m');
    expect(claseNumero('100/120')).toBe('eb-num-s');
    expect(etiquetaBultoHtml(bultoDeCerrada({ ...MEZCLA[0], n: 12, total: 45 }, PEDIDO, null))).toContain('class="eb-num eb-num-m">12/45<');
  });

  it('sin total (un dato incompleto) sale el número solo, nunca «3/0»', () => {
    expect(numeroGrande({ tipo: 'cerrada', numero: 3, total: null })).toBe('3');
    expect(numeroGrande({ tipo: 'cerrada', numero: 3, total: 0 })).toBe('3');
  });
});

describe('[GP.ST.8] etiqueta del bulto · lo que dice', () => {
  it('⭐ la paquetería lleva QR; una unidad cerrada no, aunque se le pase uno', async () => {
    const qr = await qrBulto(textoQrBulto(BASE.pedido, BASE.numero));
    expect(etiquetaBultoHtml(BASE, qr)).toContain('class="eb-qr"');
    expect(etiquetaBultoHtml(bultoDeCerrada(MEZCLA[2], PEDIDO, null), qr)).not.toContain('class="eb-qr"');
  });

  it('número, empaque, parada y camión, en ese orden de lectura', () => {
    const h = etiquetaBultoHtml(BASE);
    expect(h).toContain('<span class="eb-num">P3</span>');
    expect(h).toContain('<b>PAQUETERÍA</b><span>8 artículos · 3 productos</span>');
    expect(h).toContain('<span class="eb-fol">UD4001-0002840 · U 00008</span>');
    expect(h).toContain('<span class="eb-par"><span>PARADA</span><b>2</b></span>');
    expect(h.indexOf('eb-cli')).toBeLessThan(h.indexOf('eb-num'));
    expect(h.indexOf('eb-num')).toBeLessThan(h.indexOf('eb-par'));
  });

  it('⭐ la parada dice «PARADA 2» y no «P2»: «P2» ya es la caja P2 en la misma etiqueta', () => {
    const h = etiquetaBultoHtml(BASE);
    expect(h).not.toContain('<b>P2</b>');
  });

  it('⭐ sin ruta ni camión sale «—» y «U —», nunca un número inventado', () => {
    const h = etiquetaBultoHtml({ ...BASE, parada: null, unidad: null });
    expect(h).toContain('<span>PARADA</span><b>—</b>');
    expect(h).toContain('UD4001-0002840 · U —');
    expect(etiquetaBultoHtml({ ...BASE, parada: 0, unidad: '  ' })).toContain('<span>PARADA</span><b>—</b>');
    expect(bultoDeCajaP(CAJA_P).parada).toBeNull();
  });

  it('el texto del cliente, del detalle y de una clave de empaque rara se escapa (no se cuela HTML al papel)', () => {
    const h = etiquetaBultoHtml({ ...BASE, cliente: '<b>X</b>', detalle: 'a & b' });
    expect(h).toContain('&lt;b&gt;X&lt;/b&gt;');
    expect(h).toContain('a &amp; b');
    expect(etiquetaBultoHtml({ ...BASE, tipo: 'cerrada', total: 2, empaque: '<i>' })).toContain('<b>&lt;I&gt;</b>');
  });

  it('las barras codifican los 12 dígitos del checado (el mismo código que ya escanea la pistola)', () => {
    expect(BASE.codigo).toBe('000284010003');
    expect(bultoDeCerrada(MEZCLA[2], PEDIDO, null).codigo).toBe(codigoEtiqueta(PEDIDO, 'C', 3));
    expect(etiquetaBultoHtml(BASE)).toContain('class="eb-bar"');
  });

  it('una hoja con la paquetería y las 4 cerradas: cinco etiquetas y un solo QR', async () => {
    const h = await etiquetasBultoHtml([BASE, ...MEZCLA.map((e) => bultoDeCerrada(e, PEDIDO, null))]);
    expect(h.match(/class="et eb /g)?.length).toBe(5);
    expect(h.match(/class="eb-qr"/g)?.length).toBe(1);
  });
});

describe.each(ROLLOS)('[GP.ST.8] etiqueta del bulto · geometría del rollo %s', (rollo) => {
  const r = ROLLOS_AMARILLOS[rollo];

  it('⭐ el renglón de abajo (barras + parada + QR) cabe en el ancho útil', () => {
    const barras = anchoBarrasMm(BASE.codigo) ?? Infinity;
    const PARADA_MIN = 11;
    const HUECOS = 2 * 1.2;
    expect(barras + PARADA_MIN + HUECOS + 10.5).toBeLessThanOrEqual(anchoUtilMm(rollo));
  });

  it('⭐ lo alto suma menos que la etiqueta (márgenes + renglón de arriba + número + el QR de 10.5)', () => {
    const css = cssEtiquetaBulto(rollo);
    const num = Number(/\.eb-num\{[^}]*font-size:([\d.]+)mm/.exec(css)?.[1]);
    const cli = Number(/\.eb-cli\{[^}]*font-size:([\d.]+)mm/.exec(css)?.[1]);
    const abajo = Math.max(r.barrasAltoMm, 10.5);
    expect(2 * r.margenMm + cli * 1.15 + num * 0.9 + abajo).toBeLessThanOrEqual(r.etiquetaAltoMm);
  });

  it('⭐ «PARADA» y su número caben en la caja negra aun sin QR (el alto de las barras)', () => {
    const css = cssEtiquetaBulto(rollo);
    const cap = Number(/\.eb-par span\{font-size:([\d.]+)mm/.exec(css)?.[1]);
    const par = Number(/\.eb-par b\{font-size:([\d.]+)mm/.exec(css)?.[1]);
    const pad = Number(/\.eb-par\{[^}]*padding:([\d.]+)mm/.exec(css)?.[1]);
    expect(pad).toBeGreaterThan(0);
    expect(cap * 1.1 + par * 1 + 2 * pad).toBeLessThanOrEqual(r.barrasAltoMm);
  });

  it('la etiqueta mide lo del rollo (24.6/28.6 de alto, no el alto exacto de la hoja)', () => {
    const css = cssEtiquetaBulto(rollo);
    expect(css).toContain(`width:${r.anchoMm}mm;height:${r.etiquetaAltoMm}mm`);
    expect(css).toContain(`.eb-bar{display:block;flex:0 0 auto;height:${r.barrasAltoMm}mm}`);
  });
});
