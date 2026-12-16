import type { KdiiFila } from '../shared/kdii-codigo';
import { resolverLecturaEnLaOc, type LigaViva } from './recepcion-por-oc.lectura';

// `[PQ.112.13]` Qué es lo escaneado dentro de la OC. Cada regla con un caso que la cumple y otro que la rompe.

const fila = (sku: string, o: Partial<KdiiFila> = {}): KdiiFila => ({
  sku, nombre: `Producto ${sku}`, u1: 'PZA', u2: 'PAQ', f2: 10, u3: 'CJA', f3: 40,
  base: [`750${sku}`], dos: [], tres: [], ...o,
});
const OC = new Set(['70106', '33252']);
const sinLigas: LigaViva[] = [];

describe('resolverLecturaEnLaOc', () => {
  it('⭐ el código de la pieza de un producto de la OC es ese producto, dentro de la OC', () => {
    expect(resolverLecturaEnLaOc('75070106', [fila('70106')], OC, sinLigas))
      .toEqual({ tipo: 'producto', sku: '70106', nombre: 'Producto 70106', liga_pendiente: false, fuera_de_oc: false });
  });

  it('⭐ DR26: un producto que existe pero no viene en la OC se reconoce y se marca, no se rechaza', () => {
    const r = resolverLecturaEnLaOc('75099999', [fila('99999')], OC, sinLigas);
    expect(r).toMatchObject({ tipo: 'producto', sku: '99999', fuera_de_oc: true });
  });

  it('M7: un código en dos productos lo desempata la OC', () => {
    const filas = [fila('70106', { base: ['111'] }), fila('55555', { base: ['111'] })];
    expect(resolverLecturaEnLaOc('111', filas, OC, sinLigas)).toMatchObject({ tipo: 'producto', sku: '70106', fuera_de_oc: false });
  });

  it('⛔ si la OC no desempata, la persona escoge entre los candidatos (no se adivina)', () => {
    const filas = [fila('70106', { base: ['111'] }), fila('33252', { base: ['111'] })];
    const r = resolverLecturaEnLaOc('111', filas, OC, sinLigas);
    expect(r.tipo).toBe('ambiguo');
    if (r.tipo === 'ambiguo') expect(r.candidatos.map((x) => x.sku).sort()).toEqual(['33252', '70106']);
  });

  it('⭐ DR20: un código que Kepler no conoce, ligado en el andén, ya sirve aunque Compras no lo confirme', () => {
    const ligas: LigaViva[] = [{ barcode: '17501234567897', sku: '70106', estado: 'pendiente' }];
    expect(resolverLecturaEnLaOc('17501234567897', [], OC, ligas))
      .toEqual({ tipo: 'producto', sku: '70106', nombre: null, liga_pendiente: true, fuera_de_oc: false });
  });

  it('una liga confirmada ya no dice pendiente', () => {
    const ligas: LigaViva[] = [{ barcode: '17501234567897', sku: '70106', estado: 'confirmado' }];
    expect(resolverLecturaEnLaOc('17501234567897', [], OC, ligas)).toMatchObject({ liga_pendiente: false });
  });

  it('⛔ la ficha gana sobre la liga: si Compras ya lo dio de alta en Kepler, manda Kepler', () => {
    const ligas: LigaViva[] = [{ barcode: '75070106', sku: '33252', estado: 'pendiente' }];
    expect(resolverLecturaEnLaOc('75070106', [fila('70106')], OC, ligas)).toMatchObject({ sku: '70106', liga_pendiente: false });
  });

  it('⛔ nada lo conoce: desconocido, con el código para ligarlo', () => {
    expect(resolverLecturaEnLaOc(' 17509999999990 ', [], OC, sinLigas)).toEqual({ tipo: 'desconocido', codigo: '17509999999990' });
  });

  it('⛔ el número de una caja con etiqueta de la Suite no es un producto nuevo', () => {
    expect(resolverLecturaEnLaOc('4000000123', [fila('70106', { base: ['4000000123'] })], OC, sinLigas))
      .toEqual({ tipo: 'caja_etiquetada', numero: '4000000123' });
  });

  it('CONTROL: un número de 10 dígitos que no empieza con 4 sigue el camino normal', () => {
    expect(resolverLecturaEnLaOc('7000000123', [fila('70106', { base: ['7000000123'] })], OC, sinLigas)).toMatchObject({ tipo: 'producto', sku: '70106' });
  });
});
