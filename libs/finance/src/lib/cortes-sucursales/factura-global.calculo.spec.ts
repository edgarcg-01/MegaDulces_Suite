/**
 * `[CSU.GL.2]` Las cuentas de la pantalla «Factura global». Lo esperado de los dos primeros bloques es lo que Kepler guardó en
 * renglones de globales ya timbradas, no lo que dice este código; contra todas se corre `csugl2-cuentas-global-prod.js`.
 */
import { cuentaDelRenglon, descuentoCombinado, redondear, totalesDeLaGlobal } from './factura-global.calculo';

const r = (precio: number, cantidad: number, iva = 0, ieps = 0, descuento = 0) => cuentaDelRenglon({ precio, cantidad, iva, ieps, descuento });

describe('cuentaDelRenglon', () => {
  it.each([
    // precio, cantidad, IVA, IEPS → el importe sin impuestos que guardó Kepler (`kdm2.c13` de la global)
    [78.39, 3, 0, -8, 217.74],
    [27.8, 3, 0, -8, 77.22],
    [14.46, 3, 0, 0, 43.38],
  ])('%d × %d con IVA %d e IEPS %d suma %d sin impuestos', (precio, cantidad, iva, ieps, monto) => {
    expect(r(precio, cantidad, iva, ieps).monto).toBe(monto);
  });

  it('el precio sin impuestos se redondea ANTES de multiplicar: por eso la global no suma igual que el ticket', () => {
    // 78.39 / 1.08 = 72.5833 → 72.58 × 3 = 217.74. Redondeando al final serían 217.75.
    const x = r(78.39, 3, 0, -8);
    expect(x.monto + redondear(x.ieps)).not.toBe(redondear(78.39 * 3));
  });

  it('un precio con más de dos decimales entra redondeado, aunque la cantidad sea grande', () => {
    const x = r(0.126, 100);
    expect([x.precio, x.monto]).toEqual([0.13, 13]);
  });

  it('el IEPS del renglón se acumula sin redondear y sólo se redondea la suma, como lo hace el programa', () => {
    // 10.08 de IEPS 8 % → 0.8064 por renglón. Tres: 2.4192 → 2.42; redondeando cada uno serían 2.43.
    const tres = [1, 2, 3].map(() => r(10.89, 1, 0, -8));
    expect(tres[0].ieps).toBeCloseTo(0.8064, 10);
    expect(totalesDeLaGlobal(tres).ieps).toBe(2.42);
  });

  it('el IVA sí se redondea en cada renglón, y se calcula sobre el importe con su IEPS', () => {
    // 1.03 / 1.16 → 0.89 de importe y 0.1424 de IVA. Tres: 0.42; redondeando sólo la suma serían 0.43.
    expect(totalesDeLaGlobal([1, 2, 3].map(() => r(1.03, 1, -16))).iva).toBe(0.42);
    const dos = r(125.28, 1, -16, -8);
    expect([dos.monto, dos.ieps, dos.iva]).toEqual([100, 8, 17.28]);
  });

  it('una tasa positiva no viene en el precio: se suma aparte', () => {
    const x = r(100, 1, 16);
    expect([x.monto, x.iva]).toEqual([100, 16]);
  });

  it('el descuento baja el importe y sus impuestos, no el precio', () => {
    const x = r(116, 2, -16, 0, 10);
    expect([x.precio, x.monto, x.descuento, x.neto, x.iva]).toEqual([116, 200, 20, 180, 28.8]);
  });
});

describe('descuentoCombinado', () => {
  it('el del ticket y el del renglón se aplican uno sobre otro, no se suman', () => {
    expect(descuentoCombinado([10, 0, 0], [20, 0, 0])).toBe(28);
    expect(descuentoCombinado([0, 0, 0], [0, 0, 0])).toBe(0);
  });
});

describe('redondear', () => {
  it('mitad hacia afuera, también cuando el número no se puede escribir exacto', () => {
    expect([redondear(1.005), redondear(-1.005), redondear(2.675), redondear(0)]).toEqual([1.01, -1.01, 2.68, 0]);
  });
});
