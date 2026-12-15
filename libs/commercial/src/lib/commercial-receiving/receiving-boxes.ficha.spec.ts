import { describe, expect, it } from 'vitest';
import { productoDeLaFicha, type FilaDeFicha } from './receiving-boxes.service';

/**
 * `[PQ.112.12]` La caja de la etiqueta sale de la ficha de la sucursal y la confirma el costo de cada peldaño: la
 * pantalla ya no manda cuántas piezas trae. Las fichas de abajo se escribieron a mano (el testigo es la ficha, no el
 * código): el factor capturado contra el costo de la caja entre el de la pieza.
 */
const ficha = (o: Partial<FilaDeFicha>): FilaDeFicha => ({
  sku: '06001', nombre: 'PALETA DE CAJETA 40 PZ', sucursal: '00',
  u1_label: 'PZA', u2_label: null, u3_label: null, f2_cap: null, f3_cap: null, f2_costo: null, f3_costo: null,
  ...o,
});

describe('productoDeLaFicha [PQ.112.12]', () => {
  it('CONTROL: la caja de 40 que el costo confirma (40 × $5 = $200) es la de la etiqueta', () => {
    const p = productoDeLaFicha(ficha({ u3_label: 'CJA', f3_cap: 40, f3_costo: 40 }));
    expect(p.caja).toEqual({ unidad: 'CJA', uxc: 40 });
    expect(p.sin_caja).toBeNull();
    expect(p.unidad_base).toBe('PZA');
    expect(p.nombre).toBe('PALETA DE CAJETA 40 PZ');
  });

  it('con paquete y caja, la etiqueta es la del peldaño MAYOR', () => {
    const p = productoDeLaFicha(ficha({ u2_label: 'PAQ', f2_cap: 10, f2_costo: 10, u3_label: 'CJA', f3_cap: 100, f3_costo: 100 }));
    expect(p.caja).toEqual({ unidad: 'CJA', uxc: 100 });
  });

  it('lo que llega por kilo en bulto: el bulto de 25 kg', () => {
    const p = productoDeLaFicha(ficha({ u1_label: 'KG', u3_label: 'BTO', f3_cap: 25, f3_costo: 25 }));
    expect(p.caja).toEqual({ unidad: 'BTO', uxc: 25 });
    expect(p.unidad_base).toBe('KG');
  });

  it('⛔ [negativa] el capturado dice 40 y el costo dice 24: no hay caja, y se dice que la ficha se contradice', () => {
    const p = productoDeLaFicha(ficha({ u3_label: 'CJA', f3_cap: 40, f3_costo: 24 }));
    expect(p.caja).toBeNull();
    expect(p.sin_caja).toMatch(/dos cosas/);
  });

  it('⛔ [negativa] el capturado sin costo de la caja que lo confirme: no se adivina', () => {
    const p = productoDeLaFicha(ficha({ u3_label: 'CJA', f3_cap: 40, f3_costo: null }));
    expect(p.caja).toBeNull();
    expect(p.sin_caja).toMatch(/no confirma/);
  });

  it('⛔ [negativa] el factor de la caja en cero (como viene en muchas fichas): no hay caja', () => {
    const p = productoDeLaFicha(ficha({ u3_label: 'CJA', f3_cap: 0, f3_costo: 40 }));
    expect(p.caja).toBeNull();
    expect(p.sin_caja).toMatch(/no confirma/);
  });

  it('⛔ [negativa] un producto que sólo se maneja por pieza no tiene caja', () => {
    const p = productoDeLaFicha(ficha({}));
    expect(p.caja).toBeNull();
    expect(p.sin_caja).toMatch(/no tiene caja/);
  });

  it('⛔ [negativa] los peldaños que repiten la base (PAQ · PAQ ×1) no son una caja', () => {
    const p = productoDeLaFicha(ficha({ u1_label: 'PAQ', u2_label: 'PAQ', f2_cap: 1, u3_label: 'PAQ', f3_cap: 1 }));
    expect(p.caja).toBeNull();
  });

  it('sin nombre en la ficha, el nombre es null (la etiqueta pone la clave)', () => {
    expect(productoDeLaFicha(ficha({ nombre: '  ', u3_label: 'CJA', f3_cap: 40, f3_costo: 40 })).nombre).toBeNull();
  });
});
