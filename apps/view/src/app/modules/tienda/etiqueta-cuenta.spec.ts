import type { PresentacionPrecio } from '@megadulces/contracts';
import { cuantasTrae } from './etiqueta-cuenta';

/**
 * `[ETQ-CAJA.1]` Lo que va al lado del rótulo: cuántas unidades trae, no lo que pesa.
 *
 * Los casos son reales: presentaciones de `analytics.v_label_presentations` en la tienda 01, leídas
 * en prod el 2026-12-19 (sólo lectura). `contenido` es lo que la vista manda hoy (peso derivado
 * del nombre) y lo que la etiqueta imprimía antes de este cambio.
 */
const pres = (unidad: string, factor: number, origen: PresentacionPrecio['origen'], contenido: string | null): PresentacionPrecio => ({
  unidad, factor, origen, contenido, precio_lista: 10, mayoreo_precio: null, mayoreo_desde: null, mayoreo_veredicto: 'sin_mayoreo',
});

describe('[ETQ-CAJA.1] cuantasTrae', () => {
  it('D1: base paquete → la caja dice cuántos paquetes trae, no el peso del nombre (00061 BOLIBOYS 110 GR)', () => {
    const ps = [pres('PAQ', 1, 'base', '110 g'), pres('CJA', 15, 'ranura', '1.65 kg')];
    expect(cuantasTrae(ps[1], ps)).toBe('15 paquetes');
  });

  it('D1: el peso del nombre era falso; la cuenta del ERP no (00251 SALSA CHAMOY SOBRE 10G /900 decía «Caja 90 g»)', () => {
    const ps = [pres('PAQ', 1, 'base', '10 g'), pres('CJA', 9, 'ranura', '90 g')];
    expect(cuantasTrae(ps[1], ps)).toBe('9 paquetes');
  });

  it('D1: base pieza sin paquete → la caja en piezas (00636 GELATINA NARANJA SIN AZUCAR 20GR)', () => {
    const ps = [pres('PZA', 1, 'base', '20 g'), pres('CJA', 24, 'ranura', '480 g')];
    expect(cuantasTrae(ps[1], ps)).toBe('24 piezas');
  });

  it('D1 y D2: base pieza con paquete → el paquete en piezas y la caja en paquetes (00384 CHUPA CHUPS FRIKI FRUTS)', () => {
    const ps = [pres('PZA', 1, 'base', '513 g'), pres('PAQ', 12, 'ranura', '6.156 kg'), pres('CJA', 108, 'ranura', '55.404 kg')];
    expect(cuantasTrae(ps[1], ps)).toBe('12 piezas');
    expect(cuantasTrae(ps[2], ps)).toBe('9 paquetes');
  });

  it('D2: si la caja no es múltiplo exacto del paquete, se cuenta en piezas', () => {
    const ps = [pres('PZA', 1, 'base', null), pres('PAQ', 12, 'ranura', null), pres('CJA', 100, 'ranura', null)];
    expect(cuantasTrae(ps[2], ps)).toBe('100 piezas');
  });

  it('D2: un paquete sin factor (sólo en la escalera de mayoreo) no cuenta como paquete', () => {
    const ps = [pres('PZA', 1, 'base', '121 g'), pres('PAQ', 1, 'escalera', null), pres('CJA', 16, 'ranura', '1.936 kg')];
    expect(cuantasTrae(ps[2], ps)).toBe('16 piezas');
  });

  it('D3: lo que se vende por peso se queda en peso (30540 ALMENDRA CONFITADA 10 KG, base 500 g)', () => {
    const ps = [pres('500', 1, 'base', '500 g'), pres('KG', 2, 'ranura', '1 kg'), pres('CJA', 20, 'ranura', '10 kg')];
    expect(cuantasTrae(ps[2], ps)).toBe('10 kg');
    expect(cuantasTrae(ps[1], ps)).toBe('1 kg');
  });

  it('D3: base kg → la caja en kg (00802 ROLLO GUAYABA 1KG)', () => {
    const ps = [pres('KG', 1, 'base', '1 kg'), pres('CJA', 15, 'ranura', '15 kg')];
    expect(cuantasTrae(ps[1], ps)).toBe('15 kg');
  });

  it('la presentación base conserva su contenido: es el del producto mismo', () => {
    const ps = [pres('PAQ', 1, 'base', '330 g'), pres('CJA', 10, 'ranura', '3.3 kg')];
    expect(cuantasTrae(ps[0], ps)).toBe('330 g');
  });

  it('bulto con base paquete también cuenta paquetes', () => {
    const ps = [pres('PAQ', 1, 'base', '1 kg'), pres('BTO', 10, 'ranura', '10 kg')];
    expect(cuantasTrae(ps[1], ps)).toBe('10 paquetes');
  });
});
