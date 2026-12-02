import { describe, expect, it } from 'vitest';
import { BitArray, Code128Reader } from '@zxing/library';
import type { WarehouseLocationRow } from '@megadulces/contracts';
import { esEtiquetaDelAnaquel } from '../../comercial/pages/conteo-anaquel';
import {
  PAPELES_ETIQUETA,
  anaquelesDeZona,
  anchoUtil,
  cssEtiquetasNivel,
  etiquetaDeNivel,
  etiquetasAImprimir,
  etiquetasNivelHtml,
  medidaDeRollo,
  paginaEtiquetasNivel,
  type MedidaEtiqueta,
} from './etiqueta-nivel';

/**
 * ⭐ `[ICR.Z.P2]` La etiqueta de nivel que se pega en el anaquel para el conteo de Yurécuaro.
 *
 * El árbitro de las barras NO es JsBarcode (que las dibuja): es el lector CODE128 de ZXing, el mismo motor
 * que usa la cámara de la pantalla del contador. Se decodifica el SVG que de verdad va al documento de
 * impresión — no la lista de módulos de la librería —, así que si el SVG pierde un módulo, se corta o
 * codifica otro texto, la prueba se pone roja.
 */

const fila = (code: string, extra: Partial<WarehouseLocationRow> = {}): WarehouseLocationRow => {
  const m = /^([TB])([A-Z])(\d\d)(\d{1,2})$/.exec(code);
  return {
    id: `id-${code}`, warehouse_id: 'w', warehouse_code: '08', code, label: null, familia: 'ubicacion',
    zona: (m?.[1] as 'T' | 'B') ?? null, pasillo: m?.[2] ?? null, rack: m ? Number(m[3]) : null, nivel: m ? Number(m[4]) : null,
    tipo: null, estado: 'activa', motivo_estado: null, pick_sequence: null, renglones_con_cantidad: 0, renglones_totales: 0,
    productos_asignados: 0, updated_at: '2026-12-02T00:00:00Z', ...extra,
  };
};

/** Las barras de UN svg de la etiqueta, a módulos, con 10 de zona quieta por lado. */
function moduloseDelSvg(svg: SVGSVGElement): boolean[] {
  const [, , w] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
  expect(w).toBeGreaterThan(0);
  const PX = 2; // barrasSvg dibuja a 2 px por módulo
  const total = Math.round(w / PX);
  const bits = new Array<boolean>(total).fill(false);
  svg.querySelectorAll('g rect').forEach((r) => {
    const x = Math.round(Number(r.getAttribute('x')) / PX);
    const n = Math.round(Number(r.getAttribute('width')) / PX);
    for (let i = x; i < x + n; i++) bits[i] = true;
  });
  return [...new Array(10).fill(false), ...bits, ...new Array(10).fill(false)];
}

function decodificar(bits: boolean[]): string {
  const row = new BitArray(bits.length);
  bits.forEach((b, i) => { if (b) row.set(i); });
  return new Code128Reader().decodeRow(0, row, new Map()).getText();
}

function documento(html: string): Document {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
}

const MEDIDAS: MedidaEtiqueta[] = [...Object.values(PAPELES_ETIQUETA), medidaDeRollo(80, 40) as MedidaEtiqueta];

describe('[ICR.Z.P2] etiqueta de nivel · lo que dice', () => {
  it('⭐ TC061 → «TC06 · nivel 1» y «Tienda · pasillo C»', () => {
    const e = etiquetaDeNivel(fila('TC061'));
    expect(e).toMatchObject({ code: 'TC061', anaquel: 'TC06', nivel: 1, titulo: 'TC06 · nivel 1', donde: 'Tienda · pasillo C' });
    expect(etiquetaDeNivel(fila('BA053')).donde).toBe('Bodega · pasillo A');
  });

  it('⭐ el nivel de dos dígitos (contrato de la bitácora): TC0612 = anaquel TC06, nivel 12', () => {
    expect(etiquetaDeNivel(fila('TC0612'))).toMatchObject({ anaquel: 'TC06', nivel: 12, titulo: 'TC06 · nivel 12' });
  });

  it('⭐ cruce con la pantalla del contador: lo que se imprime es etiqueta de SU anaquel y de ningún otro', () => {
    for (const code of ['TC061', 'TC062', 'TC0612', 'BA053']) {
      const e = etiquetaDeNivel(fila(code));
      expect(esEtiquetaDelAnaquel(e.code, e.anaquel)).toBe(true);
    }
    const e = etiquetaDeNivel(fila('TC061'));
    expect(esEtiquetaDelAnaquel(e.code, 'TC07')).toBe(false);
    expect(esEtiquetaDelAnaquel(e.code, 'TB06')).toBe(false);
  });

  it('⛔ NEGATIVA: un código sin la forma anaquel + nivel NO inventa nivel; el título es el código', () => {
    const e = etiquetaDeNivel(fila('RACK-7', { zona: 'B', pasillo: null }));
    expect(e).toMatchObject({ anaquel: null, nivel: null, titulo: 'RACK-7', donde: 'Bodega' });
    expect(etiquetaDeNivel(fila('TC060')).nivel).toBeNull(); // nivel 0 no existe
  });
});

describe('[ICR.Z.P2] etiqueta de nivel · las barras decodifican al code EXACTO', () => {
  const codigos = ['TC061', 'TC062', 'BA053', 'TC0612', 'TZ991'];

  describe.each(MEDIDAS.map((m) => [m.papel, m] as const))('%s', (_p, m) => {
    it('⭐ cada etiqueta: un svg, que ZXing lee como su code, con el texto de SU nivel', () => {
      const doc = documento(etiquetasNivelHtml(codigos.map((c) => etiquetaDeNivel(fila(c))), m));
      const ets = [...doc.querySelectorAll<HTMLElement>('.en')];
      expect(ets.map((x) => x.dataset['code'])).toEqual(codigos);
      for (const et of ets) {
        const code = et.dataset['code']!;
        const svg = et.querySelector<SVGSVGElement>('svg.en-bar')!;
        expect(svg).not.toBeNull();
        expect(decodificar(moduloseDelSvg(svg))).toBe(code);
        expect(et.querySelector('.en-t')!.textContent).toBe(etiquetaDeNivel(fila(code)).titulo);
        expect(et.querySelector('.en-c')!.textContent).toBe(code);
      }
    });

    it('las barras caben con su zona quieta en el ancho útil', () => {
      const doc = documento(etiquetasNivelHtml([etiquetaDeNivel(fila('TC061'))], m));
      const ancho = Number(/width:([\d.]+)mm/.exec(doc.querySelector('svg.en-bar')!.getAttribute('style') ?? '')?.[1]);
      expect(ancho).toBeGreaterThan(0);
      expect(ancho).toBeLessThanOrEqual(anchoUtil(m));
    });
  });

  it('⛔ NEGATIVA: el instrumento SÍ se pone rojo — una barra corrida ya no lee TC061', () => {
    const doc = documento(etiquetasNivelHtml([etiquetaDeNivel(fila('TC061'))], PAPELES_ETIQUETA.rollo_55x25));
    const bits = moduloseDelSvg(doc.querySelector<SVGSVGElement>('svg.en-bar')!);
    const i = bits.indexOf(true, 10 + 25); // un módulo dentro del dato, no del inicio
    bits[i] = !bits[i];
    let leido: string | null = null;
    try { leido = decodificar(bits); } catch { leido = null; }
    expect(leido).not.toBe('TC061');
  });

  it('⛔ NEGATIVA: TC061 y TC062 no producen las mismas barras', () => {
    const m = PAPELES_ETIQUETA.rollo_55x25;
    const a = moduloseDelSvg(documento(etiquetasNivelHtml([etiquetaDeNivel(fila('TC061'))], m)).querySelector<SVGSVGElement>('svg')!);
    const b = moduloseDelSvg(documento(etiquetasNivelHtml([etiquetaDeNivel(fila('TC062'))], m)).querySelector<SVGSVGElement>('svg')!);
    expect(a.join('')).not.toBe(b.join(''));
    expect(decodificar(b)).toBe('TC062');
  });
});

describe('[ICR.Z.P2] etiqueta de nivel · papel', () => {
  it('⭐ rollo: una hoja del tamaño del papel por etiqueta, dibujada 0.4 mm más baja', () => {
    const m = PAPELES_ETIQUETA.rollo_55x25;
    expect(paginaEtiquetasNivel(m)).toBe('size: 55mm 25mm; margin: 0;');
    expect(cssEtiquetasNivel(m)).toContain('width:55mm;height:24.6mm');
    expect(cssEtiquetasNivel(m)).toContain('break-after:page');
    const doc = documento(etiquetasNivelHtml(['TC061', 'TC062', 'TC063'].map((c) => etiquetaDeNivel(fila(c))), m));
    expect(doc.querySelectorAll('.en').length).toBe(3);
    expect(doc.querySelector('.en-hoja')).toBeNull();
  });

  it('⭐ carta 30: 31 etiquetas = 2 hojas (30 + 1), cuadrícula de 3 columnas en hoja carta', () => {
    const m = PAPELES_ETIQUETA.carta_30;
    const codes = Array.from({ length: 31 }, (_, i) => `TC${String(1 + Math.floor(i / 5)).padStart(2, '0')}${(i % 5) + 1}`);
    const doc = documento(etiquetasNivelHtml(codes.map((c) => etiquetaDeNivel(fila(c))), m));
    const hojas = doc.querySelectorAll('.en-hoja');
    expect(hojas.length).toBe(2);
    expect(hojas[0].querySelectorAll('.en').length).toBe(30);
    expect(hojas[1].querySelectorAll('.en').length).toBe(1);
    expect(paginaEtiquetasNivel(m)).toBe('size: letter portrait; margin: 0;');
    expect(cssEtiquetasNivel(m)).toContain('grid-template-columns:repeat(3,66.7mm)');
  });

  it('⭐ la cuadrícula cabe en la hoja carta (ancho y alto) para las dos medidas de carta', () => {
    for (const m of [PAPELES_ETIQUETA.carta_30, PAPELES_ETIQUETA.carta_10]) {
      const ancho = (m.margenIzqMm ?? 0) + m.columnas! * m.anchoMm + (m.columnas! - 1) * (m.separacionMm ?? 0);
      const alto = (m.margenSupMm ?? 0) + m.filas! * m.altoMm;
      expect(ancho).toBeLessThanOrEqual(215.9);
      expect(alto).toBeLessThanOrEqual(279);
    }
  });

  it('⭐ el contenido cabe en el alto de cada medida', () => {
    for (const m of MEDIDAS) {
      const usado = 2 * m.margenMm + m.tituloMm * 1.05 + m.dondeMm * 1.1 + m.barrasAltoMm + m.codigoMm * 1.1;
      expect(usado).toBeLessThanOrEqual(m.dibujoAltoMm);
    }
  });

  it('⛔ NEGATIVA: «otra medida» fuera de rango se rechaza con su motivo, no se imprime a ciegas', () => {
    expect(medidaDeRollo(20, 25)).toHaveProperty('error');
    expect(medidaDeRollo(55, 200)).toHaveProperty('error');
    expect(medidaDeRollo(Number.NaN, 25)).toHaveProperty('error');
    const ok = medidaDeRollo(110, 50) as MedidaEtiqueta;
    expect(ok.moduloMm).toBe(0.5); // 2 × el punto: crece en puntos enteros
    expect(paginaEtiquetasNivel(ok)).toBe('size: 110mm 50mm; margin: 0;');
  });
});

describe('[ICR.Z.P2] qué se imprime', () => {
  const ubic = [
    fila('TC062'), fila('TC061'), fila('TC071'), fila('TA011'), fila('BA011'),
    fila('TC063', { estado: 'baja' }), fila('C01', { familia: 'carreta', zona: null }),
  ];

  it('⭐ anaqueles de la zona, en orden de recorrido, sin bajas ni carretas, niveles en orden', () => {
    const as = anaquelesDeZona(ubic, 'T');
    expect(as.map((a) => a.clave)).toEqual(['TA01', 'TC06', 'TC07']);
    expect(as[1].niveles.map((n) => n.code)).toEqual(['TC061', 'TC062']);
    expect(anaquelesDeZona(ubic, 'B').map((a) => a.clave)).toEqual(['BA01']);
  });

  it('⭐ «sólo las que faltan» deja fuera lo ya impreso', () => {
    const tc06 = anaquelesDeZona(ubic, 'T').filter((a) => a.clave === 'TC06');
    expect(etiquetasAImprimir(tc06, new Set(['id-TC061']), true).map((e) => e.code)).toEqual(['TC062']);
    expect(etiquetasAImprimir(tc06, new Set(['id-TC061']), false).map((e) => e.code)).toEqual(['TC061', 'TC062']);
  });

  it('⛔ NEGATIVA: sin saber qué se imprimió, «sólo las que faltan» NO devuelve todas ni ninguna: se niega', () => {
    const as = anaquelesDeZona(ubic, 'T');
    expect(() => etiquetasAImprimir(as, null, true)).toThrow(/No se sabe/);
    expect(etiquetasAImprimir(as, null, false).length).toBe(4);
  });
});
