import type { Diferencias13 } from '../components/trece-mas-trece.api';
import { MOTIVOS_DE_PREVENCION, renglonesDePrevencion, seOfreceCerrarReconteo, textoDeCalidad } from './reconteo-diferencias.logic';
import { lineasDeTareas, veredictoDelActa } from './trece-panel.logic';

/**
 * `[ICR.RD3c]` Lo que el supervisor del 13+13 ve del reconteo de diferencias. El estado de partida es el que el servidor
 * contesta en `diferencias-cierre.it.spec.ts` (prueba 6): reconteo cerrado, 1 no encontrado y 1 por el cierre.
 */
const base = (o: Partial<Diferencias13> = {}): Diferencias13 => ({
  corte: null,
  puede_cortar: false,
  no_corta: null,
  prevencion: { total: 0, por_motivo: { reconteo_no_cuadra: 0, no_se_encontro: 0, sobrante: 0, corte: 0 } },
  calidad: [],
  ...o,
});

describe('[ICR.RD3c] reconteo de diferencias en el panel del supervisor', () => {
  it('Prevención: sólo los motivos con productos, en su orden, y suman el total', () => {
    const d = base({ prevencion: { total: 2, por_motivo: { reconteo_no_cuadra: 0, no_se_encontro: 1, sobrante: 0, corte: 1 } } });
    const r = renglonesDePrevencion(d);
    expect(r).toEqual([
      { motivo: 'no_se_encontro', texto: 'Kepler lo tiene y nadie lo encontró', productos: 1 },
      { motivo: 'corte', texto: 'No se recontó antes de cerrar el recuento', productos: 1 },
    ]);
    expect(r.reduce((s, x) => s + x.productos, 0)).toBe(d.prevencion.total);
    expect(renglonesDePrevencion(base())).toEqual([]);
    expect(renglonesDePrevencion(null)).toEqual([]);
  });

  it('ningún texto dice «hora de corte»: en esta app es cuando se toma Kepler', () => {
    for (const m of MOTIVOS_DE_PREVENCION) expect(m.texto).not.toMatch(/hora de corte/i);
    expect(MOTIVOS_DE_PREVENCION.map((m) => m.motivo).sort()).toEqual(['corte', 'no_se_encontro', 'reconteo_no_cuadra', 'sin_equivalencia', 'sobrante']);
  });

  it('calidad: en palabras, y nada sin reconteo (ni «0 de 0» ni 100 %)', () => {
    const d = base({ calidad: [{ user_id: 'a', nombre: 'Ana', revisados: 4, aciertos: 3 }, { user_id: 'b', nombre: 'Beto', revisados: 1, aciertos: 0 }, { user_id: 'c', nombre: 'Cris', revisados: 0, aciertos: 0 }] });
    expect(textoDeCalidad(d, 'a')).toBe('Recuento: coincidió en 3 de 4 ubicaciones');
    expect(textoDeCalidad(d, 'b')).toBe('Recuento: coincidió en 0 de 1 ubicación');
    expect(textoDeCalidad(d, 'c')).toBeNull();
    expect(textoDeCalidad(d, 'z')).toBeNull();
    expect(textoDeCalidad(null, 'a')).toBeNull();
  });

  it('«Cerrar recuento» sólo si el servidor deja, sin cerrar antes y con el acta que todavía no cumple', () => {
    expect(seOfreceCerrarReconteo(base({ puede_cortar: true }), false, false)).toBe(true);
    expect(seOfreceCerrarReconteo(base({ puede_cortar: false }), false, false)).toBe(false);
    expect(seOfreceCerrarReconteo(base({ puede_cortar: true, corte: { en: 'x', user_id: 'u', nombre: null } }), false, false)).toBe(false);
    expect(seOfreceCerrarReconteo(base({ puede_cortar: true }), true, false)).toBe(false);
    expect(seOfreceCerrarReconteo(base({ puede_cortar: true }), false, true)).toBe(false);
    expect(seOfreceCerrarReconteo(null, false, false)).toBe(false);
  });

  it('el veredicto cuenta las condiciones que publica el servidor: 3 en el flujo de diferencias', () => {
    const c = (numero: number) => ({ numero, nombre: 'c' + numero, medida: true, cumple: true, detalle: '' });
    const acta = (n: number) => ({ cumple: true, condiciones: Array.from({ length: n }, (_, k) => c(k + 1)), exactitud: { medida: true, inferior: 1, verificados: 1, sin_verificar: 0, universo: 1, muestra: { aciertos: 0, revisados: 0 } } });
    expect(veredictoDelActa(acta(3)).titulo).toBe('El acta cumple sus 3 condiciones.');
    expect(veredictoDelActa(acta(5)).titulo).toBe('El acta cumple sus 5 condiciones.');
  });

  it('«Lo que espera» nombra el recuento de diferencias (no el código) y lo pone primero', () => {
    const l = lineasDeTareas([
      { tipo: 'busqueda', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
      { tipo: 'diferencia', pendiente: 2, tomada: 1, hecha: 0, cancelada: 0 },
    ]);
    expect(l.map((x) => x.nombre)).toEqual(['Recuentos de diferencias', 'Búsquedas']);
  });
});
