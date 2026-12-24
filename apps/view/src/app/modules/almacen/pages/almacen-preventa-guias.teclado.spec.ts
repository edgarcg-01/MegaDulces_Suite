import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { AlmacenPreventaGuiasComponent } from './almacen-preventa-guias.component';

/** `[MCP.85]` En el arqueo de la liquidación, las flechas y Enter pasan de casilla. */
describe('[MCP.85] teclado del arqueo', () => {
  let c: AlmacenPreventaGuiasComponent, caja: HTMLElement;
  const el = (id: string) => document.getElementById(id) as HTMLInputElement;
  /** Aprieta la tecla en lo que tiene el foco y dice dónde quedó. */
  const tecla = (key: string, extra: KeyboardEventInit = {}) => {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
    document.activeElement?.dispatchEvent(ev);
    return { en: document.activeElement?.id, frenada: ev.defaultPrevented };
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: AlmacenPreventaService, useValue: new Proxy({}, { get: () => () => of(null) }) }] });
    c = TestBed.runInInjectionContext(() => new AlmacenPreventaGuiasComponent());
    caja = document.createElement('div');
    caja.innerHTML = `<div id="conteo"><input id="a" class="gc-den-in" type="number"><input id="b" class="gc-den-in" type="number"><input id="m" class="gc-den-in" type="text"></div>
      <textarea id="gc-liq-nota"></textarea><button id="gc-liq-ok">Liquidar</button>`;
    document.body.append(caja);
    el('conteo').addEventListener('keydown', (e) => c.moverCasilla(e));
    el('a').focus();
  });
  afterEach(() => caja.remove());

  it('↓, → y Enter avanzan; ↑ y ← regresan; de los billetes sigue a lo demás', () => {
    expect(tecla('ArrowDown')).toEqual({ en: 'b', frenada: true });
    expect(tecla('Enter').en).toBe('m');
    expect(tecla('ArrowLeft').en).toBe('b');
    expect(tecla('ArrowRight').en).toBe('m');
    expect(tecla('ArrowUp').en).toBe('b');
  });

  it('en la primera, ↑ se queda y no cambia las piezas; las demás teclas no se tocan', () => {
    expect(tecla('ArrowUp')).toEqual({ en: 'a', frenada: true });
    expect(tecla('5')).toEqual({ en: 'a', frenada: false });
    expect(tecla('Tab').frenada).toBe(false);
  });

  it('después de la última va al botón; si todavía no se puede liquidar, a la nota', () => {
    el('m').focus();
    expect(tecla('Enter').en).toBe('gc-liq-ok');
    (el('gc-liq-ok') as unknown as HTMLButtonElement).disabled = true;
    el('m').focus();
    expect(tecla('Enter').en).toBe('gc-liq-nota');
  });

  it('con Enter apretado no llega al botón ni lo acciona', () => {
    el('m').focus();
    expect(tecla('Enter', { repeat: true }).en).toBe('m');
    const ev = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true });
    c.sinRepetir(ev);
    expect(ev.defaultPrevented).toBe(true);
  });
});
