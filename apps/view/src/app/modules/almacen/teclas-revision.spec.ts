import { afterEach, describe, expect, it } from 'vitest';
import { botonDe, campoActivo, escribeFueraDelCampo, moverCon, teclaDe } from './teclas-revision';

const ev = (key: string, mas: Partial<KeyboardEvent> = {}) =>
  ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, ...mas }) as KeyboardEvent;
const pantalla = (html: string): HTMLElement => {
  document.body.innerHTML = `<main>${html}</main>`;
  return document.querySelector('main') as HTMLElement;
};
const id = (r: HTMLElement, i: string) => r.querySelector<HTMLElement>(`#${i}`) as HTMLElement;

describe('[MCP.57] teclado de la Revisión', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('reconoce los atajos y nada más', () => {
    expect(teclaDe(ev('F4'))).toBe('F4');
    expect(teclaDe(ev('F10'))).toBe('F10');
    expect(teclaDe(ev('g', { altKey: true }))).toBe('Alt+G');
    expect(teclaDe(ev('ArrowLeft', { altKey: true }))).toBe('Alt+←');
    // Las del navegador, lo que escribe el lector, la tecla dejada apretada y Ctrl no son atajos.
    for (const e of [ev('F5'), ev('F12'), ev('F1'), ev('7'), ev('g'), ev('F4', { repeat: true }), ev('c', { ctrlKey: true }), ev('F4', { altKey: true })]) {
      expect(teclaDe(e)).toBeNull();
    }
  });

  it('aprieta el primer botón encendido de esa tecla; apagado no', () => {
    const r = pantalla('<button id="a" data-tecla="F4" disabled></button><button id="b" data-tecla="F4"></button><button data-tecla="F8" disabled></button>');
    expect(botonDe(r, 'F4')?.id).toBe('b');
    expect(botonDe(r, 'F8')).toBeNull();
  });

  it('↓ baja del campo a la lista y ↑ desde el primero regresa al campo', () => {
    const r = pantalla('<input id="rv-scan-in" class="rv-scan-in"><button id="x" class="rv-item-tocar"></button><button id="y" class="rv-item-tocar"></button><button id="z"></button>');
    expect(moverCon(r, id(r, 'rv-scan-in'), true)?.id).toBe('x');
    expect(moverCon(r, id(r, 'x'), true)?.id).toBe('y');
    expect(moverCon(r, id(r, 'y'), true)).toBeNull();
    expect(moverCon(r, id(r, 'x'), false)?.id).toBe('rv-scan-in');
    expect(moverCon(r, id(r, 'z'), true)).toBeNull();
  });

  it('vuelve al campo donde se escribe la cantidad antes que al de escanear', () => {
    expect(campoActivo(pantalla('<input id="rv-scan-in"><input id="rv-conteo">'))?.id).toBe('rv-conteo');
  });

  it('lo que el lector escribe con el foco en un botón se manda al campo; lo de otro campo no', () => {
    const r = pantalla('<button id="b"></button><input id="i">');
    expect(escribeFueraDelCampo(ev('7'), id(r, 'b'))).toBe(true);
    expect(escribeFueraDelCampo(ev('7'), id(r, 'i'))).toBe(false);
    expect(escribeFueraDelCampo(ev('Enter'), id(r, 'b'))).toBe(false);
    expect(escribeFueraDelCampo(ev(' '), id(r, 'b'))).toBe(false);
  });
});
