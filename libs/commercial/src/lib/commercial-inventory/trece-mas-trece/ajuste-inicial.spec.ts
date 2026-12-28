/** `[ICR.8E.33]` El ajuste inicial: lo más caro sin confirmar a Prevención, lo demás se ajusta (Edgar, 2026-12-27). */
import { describe, expect, it } from 'vitest';
import { decidirAlCierre, type LecturaDelModelo, type ProductoAlCierre } from './cierre-con-ajuste';
import { elegirParaPrevencion } from './parte-a-prevencion';
import { etapaDe } from './etapa-del-cierre';

const lectura = (por: string | null, contado: number, extra: Partial<LecturaDelModelo> = {}): LecturaDelModelo => ({ cajon: 'resuelto', por, contado, final: 40, pendientes: [], ...extra });
const p = (m: LecturaDelModelo, extra: Partial<ProductoAlCierre> = {}): ProductoAlCierre =>
  ({ kepler: 40, modelo: m, sin_equivalencia: false, factores: [12], vendido_despues_del_corte: false, a_prevencion: false, ...extra });
const cierra = (x: ProductoAlCierre) => decidirAlCierre(x, 'inicial');

describe('[ICR.8E.33] qué va a Prevención', () => {
  it('lo más caro hasta juntar la parte pedida; el que cruza la raya entra', () => {
    // 60 + 30 + 10 = 100: dos tercios son 66.67 → 60 no alcanza, con 30 sí.
    const c = [{ item_id: 'barato', valor: 10 }, { item_id: 'caro', valor: 60 }, { item_id: 'medio', valor: 30 }];
    expect([...elegirParaPrevencion(c, 2 / 3)]).toEqual(['caro', 'medio']);
    expect([...elegirParaPrevencion(c, 0.6)]).toEqual(['caro']); // justo en la raya: no jala uno de más
    expect(elegirParaPrevencion(c, 1).size).toBe(3);
  });

  it('lo que no tiene costo o no tiene diferencia no compite, y sin candidatos no hay corte', () => {
    expect([...elegirParaPrevencion([{ item_id: 'x', valor: null }, { item_id: 'z', valor: 0 }, { item_id: 'y', valor: 5 }], 1)]).toEqual(['y']);
    expect(elegirParaPrevencion([], 2 / 3).size).toBe(0);
  });
});

describe('[ICR.8E.33] qué número queda', () => {
  it('fuera del corte se ajusta a lo contado, con su clase propia (no «confirmado») aunque la diferencia pase de 50 %', () => {
    expect(cierra(p(lectura('prevencion_reconteo_no_cuadra', 31)))).toMatchObject({ clase: 'I', ajusta: true, final: 31, ajuste: -9 });
    expect(cierra(p(lectura('prevencion_corte', 4)))).toMatchObject({ clase: 'I', final: 4, ajuste: -36 });
    expect(cierra(p(lectura('prevencion_sobrante', 7), { kepler: 0 }))).toMatchObject({ clase: 'I', final: 7, ajuste: 7 });
  });

  it('en el corte se queda como Kepler, y sin haber pasado por el corte también', () => {
    for (const a_prevencion of [true, undefined]) expect(cierra(p(lectura('prevencion_corte', 31), { a_prevencion }))).toMatchObject({ clase: 'P', ajusta: false, final: null, ajuste: 0 });
  });

  it('lo que nadie encontró va a cero; si se vendió después del corte existe y se queda; si no se midió la venta, no se adivina', () => {
    const m = lectura('prevencion_no_se_encontro', 0);
    expect(cierra(p(m))).toMatchObject({ clase: 'I', ajusta: true, final: 0, ajuste: -40 });
    expect(cierra(p(m, { vendido_despues_del_corte: true }))).toMatchObject({ clase: 'DV', ajusta: false });
    expect(cierra(p(m, { vendido_despues_del_corte: null }))).toMatchObject({ clase: 'D', ajusta: false });
  });

  it('⛔ lo que no se puede escribir no se escribe: sin equivalencia y unidad en duda sin costo a Prevención; sin clave, fuera', () => {
    expect(cierra(p(lectura('prevencion_sin_equivalencia', 3)))).toMatchObject({ clase: 'P', ajusta: false });
    expect(cierra(p(lectura('prevencion_corte', 3), { sin_equivalencia: true }))).toMatchObject({ clase: 'P', ajusta: false });
    expect(cierra(p(lectura('prevencion_corte', 480), { sin_costo: true }))).toMatchObject({ clase: 'P', ajusta: false }); // 480 = 40 × 12
    expect(cierra(p(lectura('prevencion_corte', 31), { sin_costo: true }))).toMatchObject({ clase: 'I', ajusta: true });
    expect(cierra(p(lectura('prevencion_corte', 31), { sin_clave: true }))).toMatchObject({ clase: 'K', ajusta: false });
  });

  it('lo confirmado y los negativos sin contar salen igual que en «sólo lo confirmado»', () => {
    for (const x of [
      p(lectura('recuento_igual_al_primero', 31, { final: 31 })),
      p(lectura(null, 40, { cajon: 'aceptado' })),
      p(lectura(null, 0, { cajon: 'cero_solo', final: 0 }), { kepler: -3 }),
      p(lectura(null, 0, { cajon: 'cero_solo', final: 0 }), { kepler: 0 }),
      p(lectura('prevencion_corte', 9), { corregido: 25 }),
    ]) expect(cierra(x)).toEqual(decidirAlCierre(x));
  });
});

describe('[ICR.8E.33] parcial, finalizado o vencido', () => {
  it('⛔ una lista que venció NO es un inventario finalizado', () => {
    expect(etapaDe({ status: 'abierta', close_reason: null, vencio: false })).toBe('parcial');
    expect(etapaDe({ status: 'terminada', close_reason: 'se_conto_todo', vencio: false })).toBe('finalizado');
    expect(etapaDe({ status: 'terminada', close_reason: 'sin_productos', vencio: false })).toBe('finalizado');
    expect(etapaDe({ status: 'terminada', close_reason: 'vencio_el_plazo', vencio: true })).toBe('vencido');
    expect(etapaDe({ status: 'abierta', close_reason: null, vencio: true })).toBe('vencido');
  });
});
