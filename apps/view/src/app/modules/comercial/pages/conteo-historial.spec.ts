import { describe, expect, it } from 'vitest';
import type { CapturaPropia } from './conteo-anaquel';
import {
  completarLoAnotado, faltaIdentificar, historialDelAnaquel, productoDelRenglon, rotuloDelGrupo, rotuloEnElFolio, tituloDelHistorial,
  type CapturaDelHistorial,
} from './conteo-historial';

/**
 * ⛔⛔ `[EA.1.7]` «Lo anotado en este anaquel» perdía lo contado y no decía de qué nivel era (Edgar, 2026-12-07).
 * Cada caso lleva su CONTROL: el algoritmo de antes (tope de 15 del folio, filtro, últimos 5, sin nivel)
 * corrido sobre los mismos datos, para que se vea que la prueba distingue.
 */

let reloj = 0;
const cap = (x: Partial<CapturaPropia>): CapturaPropia =>
  ({ scan_uuid: 's' + ++reloj, count_id: 'f', product_id: 'p1', barcode: null, sku: null, nombre: null, aisle_id: 'TC06', capture_pass: 1,
    cantidad: 1, unit: 'PZA', tipo: 'add', deshecha: false, ts: ++reloj, bin_id: null, ...x }) as CapturaPropia;

const rack = {
  aisle_id: 'TC06', pass: 1,
  niveles: [
    { bin_id: 'b1', nivel: 1, code: 'TC061' },
    { bin_id: 'b2', nivel: 2, code: 'TC062' },
    { bin_id: 'b3', nivel: 3, code: 'TC063' },
  ],
};

/** El de antes, tal cual: una fila por identidad del folio, máx. 15, luego el anaquel, luego 5. */
function historialDeAntes(cs: CapturaPropia[]): string[] {
  const vistas: CapturaPropia[] = [];
  const filas: CapturaPropia[] = [];
  for (const c of [...cs].sort((a, b) => b.ts - a.ts)) {
    if (vistas.some((v) => v.aisle_id === c.aisle_id && v.capture_pass === c.capture_pass && v.product_id === c.product_id)) continue;
    vistas.push(c);
    filas.push(c);
    if (filas.length >= 15) break;
  }
  return filas.filter((c) => c.aisle_id === rack.aisle_id && c.capture_pass === rack.pass).slice(0, 5).map((c) => c.product_id ?? '');
}

const productosDe = (h: ReturnType<typeof historialDelAnaquel>) => h.niveles.flatMap((g) => g.renglones.map((r) => r.base.product_id));

describe('[EA.1.7] el historial no pierde lo contado', () => {
  it('⛔ 3 productos en el anaquel y 15 más nuevos en otros anaqueles: se ven los 3', () => {
    const aqui = ['a', 'b', 'c'].map((p) => cap({ product_id: p, bin_id: 'b1' }));
    const otros = Array.from({ length: 15 }, (_, i) => cap({ product_id: 'o' + i, aisle_id: 'TD0' + (i % 3) }));
    const cs = [...aqui, ...otros];
    // CONTROL: el de antes no mostraba ninguno.
    expect(historialDeAntes(cs)).toEqual([]);
    const h = historialDelAnaquel(cs, rack, 'b1');
    expect(productosDe(h).sort()).toEqual(['a', 'b', 'c']);
    expect(h.productos).toBe(3);
  });

  it('⛔ 8 productos en el anaquel: se ven los 8, no los últimos 5', () => {
    const cs = Array.from({ length: 8 }, (_, i) => cap({ product_id: 'p' + i, bin_id: 'b2' }));
    expect(historialDeAntes(cs)).toHaveLength(5); // CONTROL
    const h = historialDelAnaquel(cs, rack, 'b2');
    expect(h.renglones).toBe(8);
    expect(h.niveles[0].renglones[0].base.product_id).toBe('p7'); // el más reciente arriba
  });

  it('lo de otra vuelta del mismo anaquel no se mezcla', () => {
    const h = historialDelAnaquel([cap({ product_id: 'x', capture_pass: 2 }), cap({ product_id: 'y' })], rack, null);
    expect(productosDe(h)).toEqual(['y']);
  });
});

describe('[EA.1.7] cada renglón dice de qué nivel es', () => {
  it('⛔ el mismo producto en dos niveles: dos renglones con SU cantidad, y cuenta una vez', () => {
    const cs = [cap({ product_id: 'g', bin_id: 'b1', cantidad: 12 }), cap({ product_id: 'g', bin_id: 'b2', cantidad: 6 })];
    const h = historialDelAnaquel(cs, rack, 'b2');
    expect(h.niveles.map((g) => [g.rotulo, g.renglones[0].total])).toEqual([['Nivel 2', 6], ['Nivel 1', 12]]);
    expect(h.niveles.every((g) => g.renglones[0].enOtrosNiveles)).toBe(true);
    expect(h.productos).toBe(1);
  });

  it('el nivel donde está la persona va primero y lo dice; los demás, en el orden del mapa', () => {
    const cs = [cap({ product_id: 'a', bin_id: 'b1' }), cap({ product_id: 'b', bin_id: 'b3' }), cap({ product_id: 'c', bin_id: 'b2' }), cap({ product_id: 'd', bin_id: null })];
    const h = historialDelAnaquel(cs, rack, 'b3');
    expect(h.niveles.map((g) => g.rotulo)).toEqual(['Nivel 3', 'Nivel 1', 'Nivel 2', 'Sin nivel']);
    expect(h.niveles.map((g) => g.actual)).toEqual([true, false, false, false]);
    expect(rotuloDelGrupo(h.niveles[0])).toBe('Nivel 3 · aquí estás · 1 producto');
    expect(rotuloDelGrupo(h.niveles[1])).toBe('Nivel 1 · 1 producto');
  });

  it('«Deshacer» de un nivel deshace la última de ESE nivel, no la del otro', () => {
    const n1 = cap({ product_id: 'g', bin_id: 'b1', cantidad: 12 });
    const n2 = cap({ product_id: 'g', bin_id: 'b2', cantidad: 6 });
    const h = historialDelAnaquel([n1, n2], rack, 'b2');
    expect(h.niveles.find((g) => g.bin_id === 'b1')?.renglones[0].ultima?.scan_uuid).toBe(n1.scan_uuid);
    expect(h.niveles.find((g) => g.bin_id === 'b2')?.renglones[0].ultima?.scan_uuid).toBe(n2.scan_uuid);
  });

  it('una corrección deja la identidad sólo con ésa (el pliegue del servidor), en su nivel', () => {
    const cs = [cap({ product_id: 'g', bin_id: 'b1', cantidad: 12 }), cap({ product_id: 'g', bin_id: 'b2', cantidad: 9, tipo: 'replace' })];
    const h = historialDelAnaquel(cs, rack, null);
    expect(h.niveles).toHaveLength(1);
    expect(h.niveles[0]).toMatchObject({ bin_id: 'b2', productos: 1 });
    expect(h.niveles[0].renglones[0]).toMatchObject({ total: 9, corregida: true, enOtrosNiveles: false });
  });

  it('lo deshecho se tacha (total null) y no cuenta como producto', () => {
    const h = historialDelAnaquel([cap({ product_id: 'g', bin_id: 'b1', deshecha: true })], rack, 'b1');
    expect(h.renglones).toBe(1);
    expect(h.productos).toBe(0);
    expect(h.niveles[0].renglones[0].total).toBeNull();
  });

  it('suma las partes del nivel: 12 + 6 en el nivel 1 = 18', () => {
    const h = historialDelAnaquel([cap({ product_id: 'g', bin_id: 'b1', cantidad: 12 }), cap({ product_id: 'g', bin_id: 'b1', cantidad: 6 })], rack, 'b1');
    expect(h.niveles[0].renglones[0]).toMatchObject({ total: 18, partes: [12, 6], enOtrosNiveles: false });
  });
});

describe('[EA.1.7] el título dice el alcance y el tamaño', () => {
  it('anaquel y cuántos productos; sin anaquel, «en este folio»', () => {
    expect(tituloDelHistorial('TC06', 7)).toBe('Lo anotado en TC06 · 7 productos');
    expect(tituloDelHistorial('TC06', 1)).toBe('Lo anotado en TC06 · 1 producto');
    expect(tituloDelHistorial(null, 0)).toBe('Lo anotado en este folio · 0 productos');
  });
});

// ── ⛔ [ICR.13+13.E11] «Lo anotado en este folio» decía «Nivel ? · 6 productos» (prueba 13+13 en Abastos, 2026-12-08) ──

/** El rótulo de antes, tal cual: sin anaquel no hay mapa de niveles y todo nivel salía «Nivel ?». */
function rotuloDeAntes(bin: string | null, niveles: { bin_id: string; nivel: number | null }[] = []): string {
  if (bin === null) return 'Sin nivel';
  const i = niveles.findIndex((n) => n.bin_id === bin);
  return 'Nivel ' + (i >= 0 ? niveles[i].nivel ?? i + 1 : '?');
}

const capL = (x: Partial<CapturaDelHistorial>): CapturaDelHistorial => cap(x) as CapturaDelHistorial;

describe('[ICR.13+13.E11] sin anaquel, cada grupo dice anaquel y nivel', () => {
  it('⛔ «TE04 · nivel 3», no «Nivel ?»', () => {
    const cs = [capL({ product_id: 'a', aisle_id: 'r4', bin_id: 'b43', anaquel: 'TE04', nivel: '3' })];
    expect(rotuloDeAntes('b43')).toBe('Nivel ?'); // CONTROL: lo que se veía
    const h = historialDelAnaquel(cs, null, null);
    expect(h.niveles.map((g) => g.rotulo)).toEqual(['TE04 · nivel 3']);
    expect(rotuloDelGrupo(h.niveles[0])).toBe('TE04 · nivel 3 · 1 producto');
  });

  it('⛔ dos anaqueles con lo suyo «sin nivel» son dos grupos, cada uno con su anaquel (antes se juntaban)', () => {
    const cs = [
      capL({ product_id: 'a', aisle_id: 'r4', bin_id: null, anaquel: 'TE04' }),
      capL({ product_id: 'b', aisle_id: 'r5', bin_id: null, anaquel: 'TE05' }),
    ];
    const h = historialDelAnaquel(cs, null, null);
    expect(h.niveles.map((g) => g.rotulo).sort()).toEqual(['TE04 · sin nivel', 'TE05 · sin nivel']);
    expect(new Set(h.niveles.map((g) => g.clave)).size).toBe(2);
  });

  it('lo anotado antes de guardar el lugar se dice en palabras, nunca «?»', () => {
    const cs = [capL({ product_id: 'a', aisle_id: 'r4', bin_id: 'b43' }), capL({ product_id: 'b', aisle_id: null, bin_id: null })];
    const rotulos = historialDelAnaquel(cs, null, null).niveles.map((g) => g.rotulo);
    expect(rotulos.sort()).toEqual(['Anaquel sin dato', 'Sin anaquel']);
    expect(rotulos.join(' ')).not.toContain('?');
  });

  it('las combinaciones del rótulo del folio', () => {
    expect(rotuloEnElFolio(null, null, null, null)).toBe('Sin anaquel');
    expect(rotuloEnElFolio('r4', null, 'TE04', null)).toBe('TE04 · sin nivel');
    expect(rotuloEnElFolio('r4', 'b43', 'TE04', null)).toBe('TE04 · nivel sin dato');
    expect(rotuloEnElFolio('r4', 'b43', 'TE04', '3')).toBe('TE04 · nivel 3');
    expect(rotuloEnElFolio('r4', 'b43', null, null)).toBe('Anaquel sin dato');
  });

  it('en el folio, lo más reciente arriba; cada grupo con encabezado (no hay anaquel en el título)', () => {
    const cs = [
      capL({ product_id: 'a', aisle_id: 'r4', bin_id: 'b41', anaquel: 'TE04', nivel: '1', ts: 10 }),
      capL({ product_id: 'b', aisle_id: 'r5', bin_id: null, anaquel: 'TE05', ts: 20 }),
    ];
    const h = historialDelAnaquel(cs, null, null);
    expect(h.niveles.map((g) => g.rotulo)).toEqual(['TE05 · sin nivel', 'TE04 · nivel 1']);
    expect(h.niveles.every((g) => !g.sinEncabezado && !g.actual)).toBe(true);
  });

  it('en un anaquel sin mapa, su único grupo «sin nivel» no lleva encabezado (el título ya dice el anaquel)', () => {
    const h = historialDelAnaquel([cap({ product_id: 'a', bin_id: null })], { aisle_id: 'TC06', pass: 1, niveles: [] }, null);
    expect(h.niveles[0]).toMatchObject({ rotulo: 'Sin nivel', sinEncabezado: true });
  });

  it('en el anaquel, un nivel que ya no está en el mapa usa el que se leyó al anotar; sin él, «Nivel sin dato»', () => {
    const conNivel = historialDelAnaquel([capL({ product_id: 'a', bin_id: 'b9', nivel: '4' })], rack, null);
    expect(conNivel.niveles[0].rotulo).toBe('Nivel 4');
    const sinNada = historialDelAnaquel([cap({ product_id: 'a', bin_id: 'b9' })], rack, null);
    expect(rotuloDeAntes('b9', rack.niveles)).toBe('Nivel ?'); // CONTROL
    expect(sinNada.niveles[0].rotulo).toBe('Nivel sin dato');
  });
});

// ── ⛔ [ICR.13+13.E4] el renglón mostraba el CÓDIGO DE BARRAS en vez del producto (prueba 13+13 en Abastos, 2026-12-08) ──

/** Lo que pintaba el renglón antes, tal cual (`e.base.nombre || e.base.sku || '—'`). */
const renglonDeAntes = (c: CapturaPropia) => c.nombre || c.sku || '—';

describe('[ICR.13+13.E4] cada renglón: nombre y SKU; el código sólo si no hay más, y dicho «Código»', () => {
  it('nombre y SKU', () => {
    expect(productoDelRenglon({ nombre: 'Mazapán de la Rosa 30p', sku: '10234', barcode: '7501024512345' }))
      .toEqual({ principal: 'Mazapán de la Rosa 30p', detalle: 'SKU 10234' });
  });

  it('⛔ lo guardado antes con el código como nombre: «Código …», no el número suelto', () => {
    const c = cap({ product_id: null, barcode: '7501024512345', nombre: '7501024512345' });
    expect(renglonDeAntes(c)).toBe('7501024512345'); // CONTROL: lo que veía la contadora
    expect(productoDelRenglon(c)).toEqual({ principal: 'Código 7501024512345', detalle: null });
  });

  it('sin nombre pero con SKU: el SKU; «sin nombre» dice además su código; sin nada, «—»', () => {
    expect(productoDelRenglon({ nombre: null, sku: '10234', barcode: '7501024512345' })).toEqual({ principal: 'SKU 10234', detalle: null });
    expect(productoDelRenglon({ nombre: 'Sin nombre', sku: null, barcode: '7501024512345' }))
      .toEqual({ principal: 'Sin nombre', detalle: 'Código 7501024512345' });
    expect(productoDelRenglon({ nombre: null, sku: null, barcode: null })).toEqual({ principal: '—', detalle: null });
  });

  it('⛔ cuando se sabe qué producto es, el renglón toma nombre y SKU (antes se quedaba con el código)', () => {
    const anotada = capL({ product_id: null, barcode: '7501024512345', nombre: '7501024512345', sku: null, bin_id: 'b1' });
    expect(historialDelAnaquel([anotada], rack, 'b1').niveles[0].renglones[0].producto.principal).toBe('Código 7501024512345');
    const completas = completarLoAnotado([anotada], (c) => (c.barcode === '7501024512345' ? { product_name: 'Mazapán de la Rosa 30p', sku: '10234' } : null));
    expect(completas).not.toBeNull();
    expect(historialDelAnaquel(completas ?? [], rack, 'b1').niveles[0].renglones[0].producto)
      .toEqual({ principal: 'Mazapán de la Rosa 30p', detalle: 'SKU 10234' });
  });

  it('⛔ completar sólo RELLENA: no toca la identidad, la cantidad ni un nombre que ya había', () => {
    const anotada = capL({ product_id: null, barcode: '7501024512345', nombre: null, sku: null, cantidad: 7, aisle_id: 'TC06' });
    const [hecha] = completarLoAnotado([anotada], () => ({ product_name: 'Mazapán', sku: '10234' })) ?? [];
    expect(hecha).toMatchObject({ product_id: null, barcode: '7501024512345', cantidad: 7, aisle_id: 'TC06', scan_uuid: anotada.scan_uuid, nombre: 'Mazapán', sku: '10234' });
    const conNombre = capL({ nombre: 'Gomitas', sku: null });
    expect(completarLoAnotado([conNombre], () => ({ product_name: 'Otra cosa', sku: '9' }))?.[0]).toMatchObject({ nombre: 'Gomitas', sku: '9' });
  });

  it('nada que completar = `null` (la señal no se mueve); lo identificado ya no falta', () => {
    const completa = capL({ nombre: 'Gomitas', sku: '9' });
    expect(faltaIdentificar(completa)).toBe(false);
    expect(completarLoAnotado([completa], () => ({ product_name: 'x', sku: 'y' }))).toBeNull();
    expect(completarLoAnotado([capL({ nombre: null, sku: null, barcode: '7501024512345' })], () => null)).toBeNull();
    // Un nombre que es un código no cuenta como nombre.
    expect(completarLoAnotado([capL({ nombre: null, sku: null, barcode: '1' })], () => ({ product_name: '7501024512345', sku: null }))).toBeNull();
  });

  it('un «sin nombre» que nombró el supervisor toma su nombre', () => {
    const sinNombre = capL({ product_id: null, barcode: '7501024512345', nombre: 'Sin nombre', sku: null });
    expect(completarLoAnotado([sinNombre], () => ({ product_name: 'Paleta Payaso', sku: null }))?.[0].nombre).toBe('Paleta Payaso');
  });
});
