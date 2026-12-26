/** ⛔ `[ICR.FL.E4]` Un escaneo con el foco fuera del campo no se pierde (PDA, 2026-12-26). */
import { signal } from '@angular/core';
import { afterEach, describe, expect, it } from 'vitest';
import { ComercialInventoryCountComponent } from './comercial-inventory-count.component';
import { teclaSinCampo, type TeclaSuelta } from './conteo-foco';

const base: TeclaSuelta = { tecla: '7', conModificador: false, etiqueta: null, editable: false };

describe('ICR.FL.E4 · qué tecla se perdería', () => {
  it('un dígito o una letra con el foco en la página o en un botón', () => {
    expect(teclaSinCampo(base)).toBe(true);
    expect(teclaSinCampo({ ...base, tecla: 'P' })).toBe(true);
    expect(teclaSinCampo({ ...base, etiqueta: 'BUTTON' })).toBe(true);
  });
  it('NEGATIVA: no toca a quien ya escribe, ni atajos, ni Enter, ni el espacio', () => {
    for (const etiqueta of ['INPUT', 'TEXTAREA', 'SELECT']) expect(teclaSinCampo({ ...base, etiqueta })).toBe(false);
    expect(teclaSinCampo({ ...base, etiqueta: 'DIV', editable: true })).toBe(false);
    expect(teclaSinCampo({ ...base, conModificador: true })).toBe(false);
    for (const tecla of ['Enter', 'Tab', 'Unidentified', 'Shift', ' ']) expect(teclaSinCampo({ ...base, tecla })).toBe(false);
  });
});

describe('ICR.FL.E4 · alTeclearSinCampo lleva la tecla a su campo', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  const P = ComercialInventoryCountComponent.prototype as unknown as { alTeclearSinCampo(ev: KeyboardEvent): void; campoDelLector(c: HTMLInputElement | null): HTMLInputElement | null };

  function armar(conCantidad: boolean) {
    document.body.innerHTML = '<input id="codigo"><div id="pieza"><input id="cantidad"></div>';
    const codigo = document.getElementById('codigo') as HTMLInputElement;
    const pieza = document.getElementById('pieza') as HTMLElement;
    const cantidad = document.getElementById('cantidad') as HTMLInputElement;
    for (const el of [codigo, cantidad]) Object.defineProperty(el, 'offsetParent', { get: () => document.body });
    const fake = {
      codeInput: { nativeElement: codigo }, qtyInput: { nativeElement: pieza }, puedeAnotar: signal(conCantidad),
      teclasEnCantidad: [] as number[], campoDelLector: P.campoDelLector,
    };
    const teclear = (key: string) => P.alTeclearSinCampo.call(fake, new KeyboardEvent('keydown', { key }));
    return { fake, codigo, cantidad, teclear };
  }

  it('esperando un producto, va al código', () => {
    const { codigo, teclear } = armar(false);
    expect(document.activeElement).toBe(document.body);
    teclear('7');
    expect(document.activeElement).toBe(codigo);
  });
  it('con un producto en pantalla, va a la cantidad y cuenta esa primera tecla', () => {
    const { fake, cantidad, teclear } = armar(true);
    teclear('7');
    expect(document.activeElement).toBe(cantidad);
    expect(fake.teclasEnCantidad.length).toBe(1);
  });
  it('con una ventana abierta, va al campo de esa ventana', () => {
    const { teclear } = armar(false);
    document.body.insertAdjacentHTML('beforeend', '<dialog open><input id="etiqueta"></dialog>');
    teclear('T');
    expect(document.activeElement?.id).toBe('etiqueta');
  });
  it('NEGATIVA: el Enter solo no mueve nada', () => {
    const { teclear } = armar(false);
    teclear('Enter');
    expect(document.activeElement).toBe(document.body);
  });
});
