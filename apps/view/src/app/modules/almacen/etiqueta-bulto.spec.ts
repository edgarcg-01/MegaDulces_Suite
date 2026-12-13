import { describe, expect, it } from 'vitest';
import { anchoBarrasMm } from '@megadulces/ui-web';
import { ROLLOS_AMARILLOS, anchoUtilMm, type RolloAmarillo } from './anden/etiqueta-ubicacion';
import { codigoEtiqueta } from './checado-etiquetas';
import {
  cssEtiquetaBulto,
  esAlfanumericoQr,
  etiquetaBultoHtml,
  etiquetasBultoHtml,
  qrBulto,
  textoQrBulto,
  type EtiquetaBulto,
} from './etiqueta-bulto';

/**
 * `[GP.ST.8]` La etiqueta del bulto en el rollo amarillo de las ubicaciones. Las medidas se comprueban en los DOS
 * rollos (la lección de `etiqueta-ubicacion.spec.ts`: una medida probada en uno es media compuerta). Que el QR de
 * 10.5 mm y las barras se LEEN se comprobó impreso a PDF y decodificado con zxing (hoja de prueba, 2026-12-13);
 * aquí se fija la geometría que hizo posible esa lectura, para que nadie la achique sin que una prueba se ponga roja.
 */

const ROLLOS = Object.keys(ROLLOS_AMARILLOS) as RolloAmarillo[];
const BASE: EtiquetaBulto = {
  cliente: 'Abarrotes de prueba',
  pedido: 'UD4001-0002840',
  numero: 3,
  tipo: 'paqueteria',
  detalle: '8 paquetes · 3 productos',
  codigo: codigoEtiqueta('UD4001-0002840', 'P', 3),
  parada: 2,
  unidad: 'U 00008',
};

describe('[GP.ST.8] etiqueta del bulto · QR de 10.5 mm', () => {
  it('⭐ el QR del bulto es alfanumérico, de 21 cuadros (versión 1) y mide 21 × 4 puntos × 0.125 = 10.5 mm', async () => {
    const t = textoQrBulto(BASE.pedido, BASE.numero);
    expect(t).toBe('UD4001-0002840/3');
    expect(esAlfanumericoQr(t)).toBe(true);
    const qr = await qrBulto(t);
    expect(qr?.cuadros).toBe(21);
    expect(qr?.mm).toBe(10.5);
    expect(qr?.svg).toContain('viewBox="0 0 21 21"');
    expect(qr?.svg).toContain('shape-rendering="crispEdges"');
  });

  it('NEGATIVA: una liga web ya no cabe en 21 cuadros (por eso el QR lleva el código corto y no una URL, D5)', async () => {
    const qr = await qrBulto('https://example.com/c/AB12CD34');
    expect(qr?.cuadros).toBeGreaterThan(21);
    expect(qr?.mm).toBeGreaterThan(10.5);
  });

  it('un texto vacío no inventa un QR', async () => {
    expect(await qrBulto('  ')).toBeNull();
  });

  it('minúsculas del folio se suben a mayúsculas para no salir del modo alfanumérico', () => {
    expect(textoQrBulto('ud4001-0002840', 1)).toBe('UD4001-0002840/1');
  });
});

describe('[GP.ST.8] etiqueta del bulto · lo que dice', () => {
  it('⭐ paquetería lleva QR; un bulto y una bolsa no, aunque se les pase uno', async () => {
    const qr = await qrBulto(textoQrBulto(BASE.pedido, BASE.numero));
    expect(etiquetaBultoHtml(BASE, qr)).toContain('class="eb-qr"');
    expect(etiquetaBultoHtml({ ...BASE, tipo: 'bulto' }, qr)).not.toContain('class="eb-qr"');
    expect(etiquetaBultoHtml({ ...BASE, tipo: 'bolsa' }, qr)).not.toContain('class="eb-qr"');
  });

  it('número, tipo, parada y unidad, en ese orden de lectura', () => {
    const h = etiquetaBultoHtml(BASE);
    expect(h).toContain('<span class="eb-num">3</span>');
    expect(h).toContain('<b>PAQUETERÍA</b>');
    expect(h).toContain('<b>P2</b><span>U 00008</span>');
    expect(h.indexOf('eb-cli')).toBeLessThan(h.indexOf('eb-num'));
    expect(h.indexOf('eb-num')).toBeLessThan(h.indexOf('eb-par'));
  });

  it('⭐ sin ruta ni unidad sale «P —» y «U —», nunca un número inventado', () => {
    const h = etiquetaBultoHtml({ ...BASE, parada: null, unidad: null });
    expect(h).toContain('<b>P —</b><span>U —</span>');
    expect(etiquetaBultoHtml({ ...BASE, parada: 0, unidad: '  ' })).toContain('<b>P —</b><span>U —</span>');
  });

  it('el texto del cliente y del detalle se escapa (no se cuela HTML al papel)', () => {
    const h = etiquetaBultoHtml({ ...BASE, cliente: '<b>X</b>', detalle: 'a & b' });
    expect(h).toContain('&lt;b&gt;X&lt;/b&gt;');
    expect(h).toContain('a &amp; b');
  });

  it('las barras codifican los 12 dígitos del checado (el mismo código que ya escanea la pistola)', () => {
    expect(BASE.codigo).toBe('000284010003');
    expect(etiquetaBultoHtml(BASE)).toContain('class="eb-bar"');
  });

  it('una hoja con tres bultos: tres etiquetas y un solo QR (el de la paquetería)', async () => {
    const h = await etiquetasBultoHtml([{ ...BASE, tipo: 'bulto', numero: 1 }, BASE, { ...BASE, tipo: 'bolsa', numero: 2 }]);
    expect(h.match(/class="et eb /g)?.length).toBe(3);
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

  it('la etiqueta mide lo del rollo (24.6/28.6 de alto, no el alto exacto de la hoja)', () => {
    const css = cssEtiquetaBulto(rollo);
    expect(css).toContain(`width:${r.anchoMm}mm;height:${r.etiquetaAltoMm}mm`);
    expect(css).toContain(`.eb-bar{display:block;flex:0 0 auto;height:${r.barrasAltoMm}mm}`);
  });
});
