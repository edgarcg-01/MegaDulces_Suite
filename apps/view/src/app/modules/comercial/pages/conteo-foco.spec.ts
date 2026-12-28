/**
 * ⛔ `[ICR.UI.18]` Los tres rojos de la auditoría de «Contar» (2026-12-08), con la pantalla de piso en mente: el lector
 * es un teclado y un escaneo que no cae en el campo se pierde sin aviso.
 *
 * 1. Tras CUALQUIER toque el foco vuelve al campo (antes sólo «Deshacer» lo regresaba).
 * 2. Esperando el corte del preconteo no hay campo: el servidor rechaza esas capturas.
 * 3. Un rechazo se lee en cuanto la cola cambia, también cuando sube sola al volver la señal.
 */
import { readFileSync } from 'fs';
import { posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { debeVolverAlCampo, type EstadoDelFoco } from './conteo-foco';
import { ComercialInventoryCountComponent } from './comercial-inventory-count.component';

const C = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8')
  .split(String.fromCharCode(13)).join('');

const base: EstadoDelFoco = { tocoUnBoton: true, etiqueta: 'BUTTON', editable: false, hayVentana: false, campoVisible: true, cantidadEnPantalla: false };

describe('ICR.UI.18 · la regla del foco', () => {
  it('un botón que se queda con el foco lo devuelve al campo (si no, el Enter del lector lo vuelve a apretar)', () => {
    expect(debeVolverAlCampo(base)).toBe(true);
  });
  it('un botón que desapareció deja el foco en la página: vuelve al campo', () => {
    expect(debeVolverAlCampo({ ...base, etiqueta: null })).toBe(true);
  });
  it('no le roba el foco a una ventana encima', () => {
    expect(debeVolverAlCampo({ ...base, hayVentana: true })).toBe(false);
  });
  it('no le roba el foco a la cantidad del producto en pantalla', () => {
    expect(debeVolverAlCampo({ ...base, cantidadEnPantalla: true })).toBe(false);
  });
  it('no le roba el foco a quien escribe en otro campo', () => {
    for (const etiqueta of ['INPUT', 'TEXTAREA', 'SELECT', 'input']) expect(debeVolverAlCampo({ ...base, etiqueta })).toBe(false);
    expect(debeVolverAlCampo({ ...base, etiqueta: 'DIV', editable: true })).toBe(false);
  });
  it('un toque en espacio vacío no mueve el foco (abriría el teclado del teléfono a cada toque)', () => {
    expect(debeVolverAlCampo({ ...base, tocoUnBoton: false, etiqueta: null })).toBe(false);
  });
  it('sin campo a la vista (plegado) no hay a dónde volver', () => {
    expect(debeVolverAlCampo({ ...base, campoVisible: false })).toBe(false);
  });
});

describe('ICR.UI.18 · alTocarLaPantalla ejerce la regla', () => {
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

  function armar(opts: { cantidad?: boolean; buscador?: boolean } = {}) {
    const campo = document.createElement('input');
    Object.defineProperty(campo, 'offsetParent', { get: () => document.body });
    const boton = document.createElement('button');
    document.body.append(campo, boton);
    const fake = {
      codeInput: { nativeElement: campo },
      buscadorAbierto: signal(!!opts.buscador),
      puedeAnotar: signal(!!opts.cantidad),
    };
    const enfoco = vi.spyOn(campo, 'focus');
    return { fake, boton, enfoco };
  }
  const tocar = (fake: object, blanco: Element = document.body.querySelector('button') as Element) => {
    vi.useFakeTimers();
    (ComercialInventoryCountComponent.prototype as unknown as { alTocarLaPantalla(this: object, ev?: Event): void }).alTocarLaPantalla.call(fake, { target: blanco } as unknown as Event);
    vi.runAllTimers();
  };

  it('el foco en un botón vuelve al campo, sin desplazar la vista', () => {
    const { fake, boton, enfoco } = armar();
    boton.focus();
    tocar(fake);
    expect(enfoco).toHaveBeenCalledTimes(1);
    expect(enfoco).toHaveBeenCalledWith({ preventScroll: true });
  });
  it('un toque fuera de un botón no mueve el foco', () => {
    const { fake, boton, enfoco } = armar();
    boton.focus();
    tocar(fake, document.body);
    expect(enfoco).not.toHaveBeenCalled();
  });
  it('un botón junto a su propio campo (buscar en pendientes) se queda con su foco', () => {
    const { fake, enfoco } = armar();
    const caja = document.createElement('div');
    caja.setAttribute('data-foco-propio', '');
    const buscar = document.createElement('button');
    caja.append(buscar);
    document.body.append(caja);
    buscar.focus();
    tocar(fake, buscar);
    expect(enfoco).not.toHaveBeenCalled();
  });
  it('con el buscador abierto no se toca el foco', () => {
    const { fake, boton, enfoco } = armar({ buscador: true });
    boton.focus();
    tocar(fake);
    expect(enfoco).not.toHaveBeenCalled();
  });
  it('con un <dialog open> no se toca el foco', () => {
    const { fake, boton, enfoco } = armar();
    const d = document.createElement('dialog');
    d.setAttribute('open', '');
    document.body.append(d);
    boton.focus();
    tocar(fake);
    expect(enfoco).not.toHaveBeenCalled();
  });
  it('con la cantidad en pantalla no se toca el foco', () => {
    const { fake, boton, enfoco } = armar({ cantidad: true });
    boton.focus();
    tocar(fake);
    expect(enfoco).not.toHaveBeenCalled();
  });
});

describe('ICR.UI.18 · candados en la pantalla', () => {
  it('el toque se escucha en toda la pantalla, no botón por botón', () => {
    expect(C).toContain("host: { '(click)': 'alTocarLaPantalla($event)' },");
  });
  it('esperando el corte sin anaquel se pliegan el campo y la instrucción', () => {
    expect(C).toContain('readonly sinQueEscanear = computed(() => this.sinTrabajo13() || (this.esperaElCorte() && !this.rackActual()));');
    expect(C).toContain('@if (!resolved() && !sinNombre() && !sinQueEscanear()) {');
    expect(C).toContain('[class.ic-plegado]="!!resolved() || sinNombre() || sinQueEscanear()">Escanea un producto</label>');
    expect(C).toContain('<div class="ic-code-row" [class.ic-plegado]="!!resolved() || sinQueEscanear()">');
  });
  it('la buscada en pendientes se marca con su propio foco', () => {
    expect(C).toContain('<div class="ic-ambiguo-busca" data-foco-propio>');
  });
  it('esperar el corte no se arrastra a otro folio', () => {
    const i = C.indexOf('  onFolioChange() {');
    expect(i).toBeGreaterThan(0);
    expect(C.slice(i, i + 400)).toContain('this.esperarElCorte(null);');
  });
  it('cualquier cambio de la cola relee lo rechazado y lo que espera a una persona', () => {
    const i = C.indexOf('private readonly releerAlCambiarLaCola = effect(');
    expect(i).toBeGreaterThan(0);
    const cuerpo = C.slice(i, posicionDe(C, '\n  });\n', i));
    for (const s of ['this.offline.pending();', 'this.offline.rechazadas();', 'this.offline.reemplazadas();', 'this.offline.esperandoEleccion();', 'this.refreshDiscarded();', 'this.refreshAmbiguos();']) {
      expect(cuerpo).toContain(s);
    }
  });
});
