import { describe, expect, it } from 'vitest';
import { lineaDeHistoria, vacioDeLaLista, yaEstabaGuardado } from './seguimiento.logic';

// [ICR.SEG.11] Los renglones vienen de las notas reales de prod (commercial.inventory_count_items.notes, 2026-12-14)
// y de la nota que escribe contar() del servidor (seguimiento.service.ts).
describe('[ICR.SEG.11] «Qué pasó» sin la clave interna del cierre', () => {
  it('quita la clave del 13+13 y deja la frase', () => {
    expect(lineaDeHistoria('[13+13 · CX] Salvedad, queda como Kepler: diferencia de 57 %, muy alta: se queda como Kepler.'))
      .toBe('Salvedad, queda como Kepler: diferencia de 57 %, muy alta: se queda como Kepler.');
    expect(lineaDeHistoria('[13+13 · A2] Ajusta: Tercer conteo releído (ambigua).')).toBe('Ajusta: Tercer conteo releído (ambigua).');
    expect(lineaDeHistoria('[13+13 · E1] Ajusta: Conteo igual a Kepler.')).toBe('Ajusta: Conteo igual a Kepler.');
  });
  it('no toca las notas que ya dicen con palabras lo que pasó', () => {
    expect(lineaDeHistoria('[Cuadre a cero] No se encontró.')).toBe('[Cuadre a cero] No se encontró.');
    expect(lineaDeHistoria('Se recontó en TA033.')).toBe('Se recontó en TA033.');
  });
  it('control: una clave en medio del renglón no se quita', () => {
    expect(lineaDeHistoria('Ver [13+13 · B] arriba')).toBe('Ver [13+13 · B] arriba');
  });
});

describe('[ICR.SEG.12] la nota del recuento, en palabras y sin el uuid', () => {
  it('día corto, unidad del vocabulario y la equivalencia; sin «por <uuid>»', () => {
    const l = lineaDeHistoria('2026-12-14 contó 2 CJA (640 PZA) en TA033, por f09edbce-a190-429d-a3aa-14a23f4e76f6');
    expect(l).toBe('14 dic: contó 2 cj (640 pz) en TA033');
    expect(l).not.toMatch(/f09edbce|PZA|CJA|2026-12-14/);
  });
  it('en su unidad base no repite la equivalencia; sin ubicación no inventa una', () => {
    expect(lineaDeHistoria('2026-12-14 contó 7 KG (7 KG), por f09edbce-a190-429d-a3aa-14a23f4e76f6')).toBe('14 dic: contó 7 kg');
  });
  it('control: una nota que no es del recuento queda igual', () => {
    expect(lineaDeHistoria('2026-12-14 algo distinto, por alguien')).toBe('2026-12-14 algo distinto, por alguien');
  });
});

describe('[ICR.SEG.12] la pantalla vacía dice por qué', () => {
  it('si la lista terminó sin ella, no dice «no tienes productos»', () => {
    // [ICR.SEG.20] Con DS20 ya nadie «asigna»: la lista es de la sucursal entera.
    expect(vacioDeLaLista(false, true)).toEqual({ titulo: 'La lista terminó.', pista: 'Lo que no se contó lo revisa Prevención.' });
    expect(vacioDeLaLista(true, false).titulo).toBe('No queda nada por contar.');
    expect(vacioDeLaLista(false, false).titulo).toBe('No hay productos por contar.');
    expect(vacioDeLaLista(false, false).pista).not.toContain('te los asigna');
  });
  it('ya estaba guardado: lo dice con el nombre', () => {
    expect(yaEstabaGuardado('Paleta de fresa')).toBe('Paleta de fresa ya estaba guardado; si te equivocaste, avisa a Prevención');
  });
});
