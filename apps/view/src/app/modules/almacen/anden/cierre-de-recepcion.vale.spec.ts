import type { CierreDeLaOcResponse, RenglonDelCierre } from '@megadulces/contracts';
import { cantidadDelRenglon, loDecideCompras, renglonesDelCierre, resumenDelCierre, textoDelVale } from './cierre-de-recepcion';

/** `[PQ.112.13]` El diálogo de cierre: lo que no cuadra primero, y las cantidades en cajas, como se cuentan en el andén. */
const caja = { unidad: 'CJA', uxc: 40 };
const r = (sku: string, recibido: number, en_vale: number | null, o: Partial<RenglonDelCierre> = {}): RenglonDelCierre => ({
  sku, nombre: sku, recibido, unidad_base: 'PZA', en_vale, unidad_vale: 'PZA', caja, cuadra: recibido === en_vale, ...o,
});
const vale = { folio: 'V-9', estado: 'N' };

describe('el cierre contra el vale', () => {
  it('⭐ la cantidad va en cajas y lo suelto; sin caja confirmada, en su unidad', () => {
    expect(cantidadDelRenglon(480, 'PZA', caja)).toBe('12 cajas');
    expect(cantidadDelRenglon(446, 'PZA', caja)).toBe('11 cajas y 6 pz');
    expect(cantidadDelRenglon(6, 'PZA', caja)).toBe('6 piezas');
    expect(cantidadDelRenglon(0, 'PZA', caja)).toBe('0 cajas');
    expect(cantidadDelRenglon(0, 'PZA', null)).toBe('0 piezas');
    expect(cantidadDelRenglon(480, 'PZA', null)).toBe('480 piezas');
    expect(cantidadDelRenglon(12.5, 'KG', null)).toBe('12.5 kg');
    expect(textoDelVale(r('A', 440, 480), true)).toBe('Vale: 12 cajas');
  });

  it('⭐ lo que no cuadra va primero, y se dice cuántos son', () => {
    const v = { vale, renglones: [r('A', 40, 40), r('B', 40, 80), r('C', 80, 80), r('D', 0, 40)] };
    expect(renglonesDelCierre(v).map((x) => x.sku)).toEqual(['B', 'D', 'A', 'C']);
    expect(resumenDelCierre(v)).toBe('2 no cuadran · 2 cuadran');
    expect(resumenDelCierre({ vale, renglones: [r('A', 40, 80)] })).toBe('1 no cuadra');
    expect(resumenDelCierre({ vale, renglones: [r('A', 40, 40)] })).toBe('Todo cuadra con el vale.');
  });

  it('⛔ sin vale no hay contra qué comparar: ni cuenta ni reordena', () => {
    const v = { vale: null, renglones: [r('A', 40, null), r('B', 40, null)] };
    expect(resumenDelCierre(v)).toBeNull();
    expect(renglonesDelCierre(v).map((x) => x.sku)).toEqual(['A', 'B']);
  });
});

describe('[PQ.112.19] lo que no cuadra lo decide Compras', () => {
  const v = (o: Partial<CierreDeLaOcResponse>): CierreDeLaOcResponse => ({
    sucursal: '01', folio: '1', cierre: null, escribe_la_suite: true, vale, vales: 1, renglones: [r('A', 1, 2)], diferencias: ['A: 1 de 2'], caducidad_mas_proxima: null, ...o,
  });
  const cierre = { estado: 'a_mano' } as CierreDeLaOcResponse['cierre'];

  it('⭐ antes de cerrar lo avisa; ya cerrada dice cuántos', () => {
    expect(loDecideCompras(v({}))).toBe('Compras decide qué hacer con lo que no cuadra.');
    expect(loDecideCompras(v({ cierre, en_compras: 1 }))).toBe('Compras decide qué hacer con el producto que no cuadró.');
    expect(loDecideCompras(v({ cierre, en_compras: 3 }))).toBe('Compras decide qué hacer con los 3 productos que no cuadraron.');
  });

  it('⛔ si no le llega nada a Compras, no lo promete', () => {
    expect(loDecideCompras(v({ diferencias: [], renglones: [r('A', 2, 2)] }))).toBeNull();
    // El vale trae el producto en dos renglones, y la suma cuadra: Recepción captura la orden, y Compras no tiene nada que decidir.
    expect(loDecideCompras(v({ diferencias: ['A: el vale lo trae en dos renglones'], renglones: [r('A', 2, 2)] }))).toBeNull();
    // Un servidor que todavía no lo manda, o que no le pasó ninguno.
    expect(loDecideCompras(v({ cierre }))).toBeNull();
    expect(loDecideCompras(v({ cierre, en_compras: 0 }))).toBeNull();
  });

  it('⭐ sin vale todavía: dice cuándo se compara, antes y después de cerrar', () => {
    const luego = 'Cuando Recepción capture el vale se compara, y lo que no cuadre lo decide Compras.';
    expect(loDecideCompras(v({ vale: null, vales: 0 }))).toBe(luego);
    expect(loDecideCompras(v({ vale: null, vales: 0, cierre, en_compras: 0 }))).toBe(luego);
    expect(loDecideCompras(v({ vale: null, vales: 2 }))).toBe('Cuando quede un solo vale se compara, y lo que no cuadre lo decide Compras.');
  });
});
