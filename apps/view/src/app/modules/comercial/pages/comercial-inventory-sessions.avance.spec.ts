import { avanceDelFolio, pctDelFolio } from './comercial-inventory-sessions.component';
import type { InventoryCount } from '../comercial.service';

/**
 * `[ICR.M23]` — **La barra de avance llegaba al 100 % con la mitad del trabajo hecho.**
 *
 * En un folio de **doble conteo ciego** el trabajo son dos vueltas sobre los mismos SKUs: el
 * avance se medía con `items_counted / items_total`, que sólo mira la primera. Terminada la
 * primera pasada de Yurécuaro (2,033 SKUs), la lista de folios decía «2,033 / 2,033 (100 %)»
 * con la mitad del conteo por delante — y esa barra es justo lo que mira quien supervisa para
 * decidir si el folio puede cerrar.
 *
 * ⭐ El control negativo está abajo y es la mitad de esta prueba: un folio de **una sola
 * vuelta** tiene que seguir dando exactamente lo de antes. Un arreglo que mueva también ese
 * caso no arregló el defecto: cambió la cifra de todos los folios.
 */

const folio = (p: Partial<InventoryCount>): InventoryCount =>
  ({
    id: 'c1',
    folio: 'INV-2026-00012',
    warehouse_id: 'w1',
    type: 'full',
    status: 'counting',
    ...p,
  }) as InventoryCount;

describe('ICR.M23 · doble conteo ciego: el trabajo son DOS vueltas', () => {
  it('con la primera vuelta completa va por la MITAD, no al 100 %', () => {
    const c = folio({ blind_double_count: true, items_total: 2033, items_counted: 2033, items_counted_2: 0 });
    expect(avanceDelFolio(c)).toEqual({ hechos: 2033, total: 4066, vueltas: 2 });
    expect(pctDelFolio(c)).toBe(50);
  });

  it('cierra en 100 % sólo cuando las DOS vueltas están completas', () => {
    const c = folio({ blind_double_count: true, items_total: 2033, items_counted: 2033, items_counted_2: 2033 });
    expect(pctDelFolio(c)).toBe(100);
  });

  it('a media primera vuelta no llega ni a la cuarta parte', () => {
    const c = folio({ blind_double_count: true, items_total: 2000, items_counted: 500, items_counted_2: 0 });
    expect(pctDelFolio(c)).toBe(12.5);
  });

  /**
   * ⚠️ Mientras la API desplegada no mande `items_counted_2`, el campo llega `undefined`. El
   * avance tiene que quedar **subestimado**, nunca inflado: un folio se ve más atrasado de lo
   * que está y nadie lo cierra a medias por creerle.
   */
  it('sin items_counted_2 (API vieja) SUBESTIMA, que es el lado seguro', () => {
    const c = folio({ blind_double_count: true, items_total: 2033, items_counted: 2033 });
    expect(pctDelFolio(c)).toBe(50);
  });
});

describe('ICR.M23 · CONTROL NEGATIVO — el folio de una sola vuelta no se movió', () => {
  it('una vuelta completa sigue siendo 100 %', () => {
    const c = folio({ blind_double_count: false, items_total: 2033, items_counted: 2033 });
    expect(avanceDelFolio(c)).toEqual({ hechos: 2033, total: 2033, vueltas: 1 });
    expect(pctDelFolio(c)).toBe(100);
  });

  it('la mitad sigue siendo 50 %', () => {
    expect(pctDelFolio(folio({ items_total: 1000, items_counted: 500 }))).toBe(50);
  });

  it('IGNORA items_counted_2 si el folio no es de doble conteo (no inventa avance)', () => {
    const c = folio({ blind_double_count: false, items_total: 1000, items_counted: 500, items_counted_2: 400 });
    expect(pctDelFolio(c)).toBe(50);
  });
});

describe('ICR.M23 · los bordes', () => {
  it('sin snapshot da 0 y NO divide por cero', () => {
    expect(pctDelFolio(folio({ items_total: 0, items_counted: 0 }))).toBe(0);
    expect(pctDelFolio(folio({}))).toBe(0);
  });

  it('se topa en 100 aunque haya más capturas que SKUs', () => {
    const c = folio({ blind_double_count: true, items_total: 10, items_counted: 10, items_counted_2: 50 });
    expect(pctDelFolio(c)).toBe(100);
  });
});
