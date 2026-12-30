import type { ProductoParaCaja } from '@megadulces/contracts';
import type { RenglonDelVale } from './kepler-orden-entrada';
import { conteoDelEnvio, enConflictoConElVale, porContar, productosDelVale } from './vale-de-la-oc';

/** `[PQ.112.13]` DR39: la cantidad que se propone sale del vale. Los valores esperados se sacaron a mano. */
const ficha = (sku: string, unidad_base: string, uxc: number | null): ProductoParaCaja =>
  ({ sku, nombre: sku, unidad_base, caja: uxc ? { unidad: 'CJA', uxc } : null, sin_caja: uxc ? null : 'sin caja' });
const renglon = (sku: string, cantidad: number, unidad = 'CJA', n = 1): RenglonDelVale => ({ renglon: n, sku, cantidad, unidad, almacen: '1' });

describe('porContar', () => {
  it('⭐ en cajas de la ficha, y lo que no llena una caja, suelto', () => {
    expect(porContar(240, ficha('A', 'PAQ', 20))).toEqual({ cajas: 12, sueltas: 0, kilos: null, base: 240 });
    expect(porContar(43, ficha('A', 'PAQ', 20))).toEqual({ cajas: 2, sueltas: 3, kilos: null, base: 43 });
    expect(porContar(0, ficha('A', 'PAQ', 20))).toEqual({ cajas: 0, sueltas: 0, kilos: null, base: 0 });
  });
  it('sin caja en la ficha, todo suelto', () => {
    expect(porContar(24, ficha('B', 'PZA', null))).toEqual({ cajas: 0, sueltas: 24, kilos: null, base: 24 });
  });
  it('⭐ por kilo sólo si la unidad base es el kilo, con sus decimales', () => {
    expect(porContar(40.32, ficha('K', 'KG', null))).toEqual({ cajas: 0, sueltas: 0, kilos: 40.32, base: 40.32 });
    expect(porContar(7, ficha('K', 'KG', 15))).toEqual({ cajas: 0, sueltas: 0, kilos: 7, base: 7 });
  });
  it('⛔ paquetes con decimales no se proponen: no se sabe cómo contarlos', () => {
    expect(porContar(12.5, ficha('A', 'PAQ', 20))).toBeNull();
    expect(porContar(NaN, ficha('A', 'PAQ', 20))).toBeNull();
  });
});

describe('productosDelVale', () => {
  const fichas = [ficha('A1', 'PAQ', 20), ficha('B2', 'PZA', null)];
  it('⭐ lo que falta es lo que trae menos lo recibido, en unidad base; la etiqueta del vale no cambia la cuenta', () => {
    const m = productosDelVale([renglon('A1', 240, 'CJA'), renglon('B2', 24, 'KG', 2)], new Map([['A1', 160]]), fichas);
    expect(m.get('A1')).toEqual({ trae: { cajas: 12, sueltas: 0, kilos: null, base: 240 }, falta: { cajas: 4, sueltas: 0, kilos: null, base: 80 } });
    expect(m.get('B2')?.falta).toEqual({ cajas: 0, sueltas: 24, kilos: null, base: 24 });
  });
  it('un producto en dos renglones se suma; lo recibido de más no deja faltante negativo', () => {
    const m = productosDelVale([renglon('A1', 40), renglon(' a1 ', 20, 'CJA', 2)], new Map([['A1', 100]]), fichas);
    expect(m.get('A1')?.trae.cajas).toBe(3);
    expect(m.get('A1')?.falta).toEqual({ cajas: 0, sueltas: 0, kilos: null, base: 0 });
  });
  it('⛔ sin ficha no se propone nada', () => {
    expect(productosDelVale([renglon('ZZ', 40)], new Map(), fichas).size).toBe(0);
  });
});

describe('enConflictoConElVale', () => {
  const f = ficha('A1', 'PAQ', 20);
  const hoy = (falta: number, folio = '0001') => ({ folio, trae: porContar(240, f)!, falta: porContar(falta, f)! });
  it('la pantalla ya vio lo que falta: se guarda, aunque sea de más', () => {
    expect(enConflictoConElVale({ folio: '0001', falta: 240 }, hoy(240), 240, f)).toBeNull();
    expect(enConflictoConElVale({ folio: '0001', falta: 240 }, hoy(240), 260, f)).toBeNull();
    expect(enConflictoConElVale({ folio: '0001', falta: 0 }, hoy(0), 20, f)).toBeNull();
  });
  it('⭐ otra persona registró entre tanto y ya no cabe: se frena y dice cuánto falta', () => {
    expect(enConflictoConElVale({ folio: '0001', falta: 240 }, hoy(80), 240, f)).toMatch(/faltan 4 cajas/);
    // Guardar otra vez no lo resuelve (la cantidad se vacía): se dice qué hacer.
    expect(enConflictoConElVale({ folio: '0001', falta: 240 }, hoy(0), 240, f)).toBe('Este producto ya se registró completo: está en «Lo recibido». Si de verdad llegaron más, escribe cuántas.');
  });
  it('otra persona registró, pero lo contado todavía cabe: no estorba', () => {
    expect(enConflictoConElVale({ folio: '0001', falta: 240 }, hoy(80), 60, f)).toBeNull();
  });
  it('⭐ cambió el vale: se frena si ya no cabe, y dice cuál es', () => {
    expect(enConflictoConElVale({ folio: '0001', falta: 240 }, hoy(200, '0002'), 240, f)).toMatch(/ahora es el 0002 y faltan 10 cajas/);
  });
  it('⭐ Recepción capturó el vale mientras se contaba: se frena si no cabe', () => {
    expect(enConflictoConElVale(null, hoy(80), 240, f)).toMatch(/ya capturó el vale 0001: faltan 4 cajas/);
    expect(enConflictoConElVale(null, hoy(80), 60, f)).toBeNull();
    expect(enConflictoConElVale(null, hoy(0), 20, f)).toMatch(/ya se registró completo/);
  });
  it('⛔ el vale con que se llenó la cantidad ya no trae el producto: se cuenta', () => {
    expect(enConflictoConElVale({ folio: '0001', falta: 240 }, null, 240, f)).toMatch(/El vale 0001 ya no trae este producto/);
    // Hay otro abierto: no se dice que éste ya no lo trae, porque sí lo trae.
    expect(enConflictoConElVale({ folio: '0001', falta: 240 }, null, 240, f, 2)).toBe('Esta compra tiene 2 vales en Kepler. Cuenta lo que llegó y guarda otra vez.');
    // Ya estaba completo (lo de más se cuenta), o nunca hubo vale: la cantidad no salió de ahí.
    expect(enConflictoConElVale({ folio: '0001', falta: 0 }, null, 20, f)).toBeNull();
    expect(enConflictoConElVale(null, null, 240, f)).toBeNull();
  });
});

describe('conteoDelEnvio', () => {
  const f = ficha('A1', 'PAQ', 20);
  const hoy = (falta: number) => ({ trae: porContar(20_000, f)!, falta: porContar(falta, f)! });
  it('⭐ «vale» sólo si se guarda lo que faltaba', () => {
    expect(conteoDelEnvio('vale', 12, 240, hoy(240))).toBe('vale');
    expect(conteoDelEnvio('vale', 11, 220, hoy(240))).toBe('tecleado');
    expect(conteoDelEnvio('vale', 12, 240, null)).toBe('tecleado');
    expect(conteoDelEnvio('escaneado', 12, 240, hoy(240))).toBe('escaneado');
  });
  it('un vale más grande que un envío se acepta por partes de 500 cajas', () => {
    expect(conteoDelEnvio('vale', 500, 10_000, hoy(20_000))).toBe('vale');
  });
});
