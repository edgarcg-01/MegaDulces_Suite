import { describe, expect, it } from 'vitest';
import { sinDobleGolpe, ultimaAccionTras, type TeclaEnEspera } from './teclas-en-espera';

const t = (key: string, ms: number): TeclaEnEspera => ({ key, ctrlKey: false, altKey: false, shiftKey: false, t: ms });

describe('[PDV.SEG] al contar la gaveta, cada Enter es una denominación', () => {
  it('dos Enter seguidos contando pasan los dos', () => {
    expect(sinDobleGolpe([t('Enter', 1080)], ultimaAccionTras('Enter', 1000, true))).toHaveLength(1);
  });
  it('fuera del conteo, y al confirmarlo, el doble Enter se sigue descartando', () => {
    expect(sinDobleGolpe([t('Enter', 1080)], ultimaAccionTras('Enter', 1000, false))).toEqual([]);
  });
  it('teclear algo entre dos Enter: el segundo cuenta (el lector justo después de cobrar con Enter)', () => {
    expect(ultimaAccionTras('7', 1010, false)).toBeNull();
    expect(sinDobleGolpe([t('Enter', 1080)], ultimaAccionTras('7', 1010, false))).toHaveLength(1);
  });
  it('una tecla F repetida se descarta aunque se esté contando', () => {
    expect(sinDobleGolpe([t('F8', 1080)], ultimaAccionTras('F8', 1000, true))).toEqual([]);
  });
});
