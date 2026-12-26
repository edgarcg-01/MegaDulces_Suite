import { afterEach, describe, expect, it } from 'vitest';
import { campoActivo } from './teclas-revision';

const pantalla = (html: string): HTMLElement => {
  document.body.innerHTML = `<main>${html}</main>`;
  return document.querySelector('main') as HTMLElement;
};

// [MCP.77] Mientras se agrega un producto, el lector principal sigue en pantalla. Si la cajera toca un motivo y luego
// escanea, la lectura tiene que caer en «Agregar», no en el lector del pedido (en «Sólo escáner» sumaba una pieza a un renglón).
describe('[MCP.77] el foco vuelve a «Agregar un producto», no al lector del pedido', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('buscando qué agregar: el campo de búsqueda gana al lector', () => {
    expect(campoActivo(pantalla('<input id="rv-scan-in"><input id="rv-ag-q">'))?.id).toBe('rv-ag-q');
  });

  it('contando lo agregado: el campo de cantidad gana al lector', () => {
    expect(campoActivo(pantalla('<input id="rv-scan-in"><input id="rv-ag-conteo">'))?.id).toBe('rv-ag-conteo');
  });

  it('sin «Agregar» abierto, sigue siendo el lector', () => {
    expect(campoActivo(pantalla('<input id="rv-scan-in">'))?.id).toBe('rv-scan-in');
  });
});
