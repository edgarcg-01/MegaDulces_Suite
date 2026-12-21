import { describe, expect, it } from 'vitest';
import { esAccion, seEncola, sinDobleGolpe, textoTrasTecla, type TeclaEnEspera } from './teclas-en-espera';

const t = (key: string, ms: number, mods: Partial<TeclaEnEspera> = {}): TeclaEnEspera => ({ key, ctrlKey: false, altKey: false, shiftKey: false, t: ms, ...mods });

describe('[PDV.SEG] S18 — las teclas esperan mientras la caja guarda', () => {
  it('se encolan las que la caja atiende; las modificadoras, Tab y Ctrl+letra no', () => {
    for (const k of ['7', 'a', '-', '+', '*', 'Enter', 'Escape', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'F2', 'F12'])
      expect(seEncola(t(k, 0)), k).toBe(true);
    for (const k of ['Shift', 'Control', 'Alt', 'Tab', 'ArrowLeft', 'CapsLock'])
      expect(seEncola(t(k, 0)), k).toBe(false);
    expect(seEncola(t('c', 0, { ctrlKey: true }))).toBe(false);
    expect(seEncola(t('Delete', 0, { ctrlKey: true })), 'Ctrl+Supr cancela el ticket').toBe(true);
  });

  it('esAccion: Enter y las teclas F; «-» no (tres «−» son tres piezas)', () => {
    expect(['Enter', 'F1', 'F12'].map(esAccion)).toEqual([true, true, true]);
    expect(['-', '+', '5', 'Escape', 'Fx'].map(esAccion)).toEqual([false, false, false, false, false]);
  });

  it('doble F12: el segundo, a 80 ms del primero, se descarta', () => {
    expect(sinDobleGolpe([t('F12', 1080)], { key: 'F12', t: 1000 })).toEqual([]);
  });

  it('el mismo F12 pasado el segundo sí cuenta: ya no es doble golpe', () => {
    expect(sinDobleGolpe([t('F12', 2000)], { key: 'F12', t: 1000 }).map((x) => x.key)).toEqual(['F12']);
  });

  it('F8 justo después del Enter que cobró no se tira: es otra intención', () => {
    expect(sinDobleGolpe([t('F8', 1050)], { key: 'Enter', t: 1000 }).map((x) => x.key)).toEqual(['F8']);
  });

  it('el lector justo tras cobrar con Enter: sus dígitos y su Enter pasan (el Enter no está al principio)', () => {
    const cola = [t('7', 1100), t('5', 1101), t('0', 1102), t('Enter', 1103)];
    expect(sinDobleGolpe(cola, { key: 'Enter', t: 1000 }).map((x) => x.key)).toEqual(['7', '5', '0', 'Enter']);
  });

  it('tres «−» seguidos pasan los tres: «−» no es acción', () => {
    const cola = [t('-', 10), t('-', 11)];
    expect(sinDobleGolpe(cola, { key: '-', t: 9 })).toHaveLength(2);
  });

  it('sólo se quita la racha del principio', () => {
    const cola = [t('Enter', 1010), t('Enter', 1020), t('5', 1030), t('Enter', 1040)];
    expect(sinDobleGolpe(cola, { key: 'Enter', t: 1000 }).map((x) => x.key)).toEqual(['5', 'Enter']);
  });

  it('sin acción previa, nada se quita', () => {
    expect(sinDobleGolpe([t('F12', 5)], null)).toHaveLength(1);
  });

  it('lo que no tomó la caja va a la línea de comandos: escribe o borra', () => {
    expect(textoTrasTecla('75', t('0', 0))).toBe('750');
    expect(textoTrasTecla('750', t('Backspace', 0))).toBe('75');
    expect(textoTrasTecla('750', t('Escape', 0))).toBeNull();
    expect(textoTrasTecla('750', t('v', 0, { ctrlKey: true }))).toBeNull();
  });
});
