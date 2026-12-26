import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { CantidadContadaComponent } from './cantidad-contada.component';
import type { UnidadContable } from './cantidad-contada.logic';

/**
 * ⭐ `[ICR.R2b]` La pieza de cantidad, montada como la usa Contar: menos y más (D21), el teclado de la app, «Otra» en la
 * fila de unidades, la cuenta del contrato (D22), el aviso de un número que no se guarda y cada tecla hacia el lector.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
@Component({
  standalone: true,
  imports: [CantidadContadaComponent],
  template: `
    <app-cantidad-contada etiqueta="¿Cuántas hay?" idDelCampo="ic-qty" [unidades]="unidades" [conBotones]="true" [conOtra]="true"
      [avisaNoValido]="true" [tecladoDelSistema]="sistema" [marcarBoton]="marcar" [cantidad]="texto" (cantidadChange)="texto = $event"
      [unidad]="unidad" (unidadChange)="unidad = $event" (unidadTocada)="toques.push($event)" (tecla)="teclas.push($event.key)">
      <button ccOtra type="button" class="otra">Otra</button>
      <span class="extra">debajo</span>
    </app-cantidad-contada>
  `,
})
class AnfitrionComponent {
  unidades: UnidadContable[] = [
    { unidad: 'PZA', factor: 1, nativa: true },
    { unidad: 'CJA', factor: 24, nativa: false },
  ];
  sistema = true;
  marcar = true;
  texto = '';
  unidad: string | null = 'PZA';
  teclas: string[] = [];
  toques: string[] = [];
}

describe('[ICR.R2b] la pieza de cantidad, como la usa Contar', () => {
  let f: ComponentFixture<AnfitrionComponent>;
  const el = () => f.nativeElement as HTMLElement;
  const campo = () => el().querySelector('#ic-qty') as HTMLInputElement;
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const boton = (aria: string) => el().querySelector(`button[aria-label="${aria}"]`) as HTMLButtonElement;
  const teclear = async (v: string) => {
    await f.whenStable();
    campo().value = v;
    campo().dispatchEvent(new Event('input'));
    f.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AnfitrionComponent] }).compileComponents();
    f = TestBed.createComponent(AnfitrionComponent);
    f.detectChanges();
  });
  afterEach(() => TestBed.resetTestingModule());

  it('D21: menos y más sobre lo escrito, nunca abajo de cero', () => {
    boton('Sumar 1').click(); boton('Sumar 1').click(); f.detectChanges();
    expect(f.componentInstance.texto).toBe('2');
    boton('Restar 1').click(); boton('Restar 1').click(); boton('Restar 1').click(); f.detectChanges();
    expect(f.componentInstance.texto).toBe('0');
  });

  it('⛔ (auditoría) tras sumar, el foco vuelve al campo: el siguiente escaneo no cae en el botón', () => {
    boton('Sumar 1').click(); f.detectChanges();
    expect(document.activeElement).toBe(campo());
    expect(boton('Sumar 1').getAttribute('tabindex')).toBe('-1');
  });

  it('⛔ (auditoría) tocar la unidad ya elegida también avisa (Contar cierra «Otra» con ese toque)', () => {
    boton('Pieza').click(); boton('Pieza').click(); f.detectChanges();
    expect(f.componentInstance.toques).toEqual(['PZA', 'PZA']);
  });

  it('[ICR.Z1.21] con el teclado de la app el campo no abre el del teléfono; sin él, el numérico', () => {
    expect(campo().getAttribute('inputmode')).toBe('numeric');
    f.componentInstance.sistema = false; f.detectChanges();
    expect(campo().getAttribute('inputmode')).toBe('none');
  });

  it('«Otra» de la pantalla va en la fila de unidades; lo demás que proyecta, debajo', () => {
    const fila = el().querySelector('.cc-unidades') as HTMLElement;
    expect(fila.querySelector('.otra')).not.toBeNull();
    expect(fila.querySelector('.extra')).toBeNull();
    expect(el().querySelector('.extra')).not.toBeNull();
  });

  it('D22: en cajas, la cuenta del contrato y la pregunta, y el lector la lee como descripción del campo', async () => {
    boton('Caja de 24 piezas').click(); f.detectChanges();
    expect(f.componentInstance.unidad).toBe('CJA');
    expect(texto()).toContain('1 caja = 24 piezas');
    await teclear('3');
    expect(texto()).toContain('3 cajas × 24 = 72 piezas');
    expect(texto()).toContain('¿La caja trae 24? Si no, toca otra unidad.');
    const cuenta = el().querySelector('.cc-cuenta') as HTMLElement;
    expect(campo().getAttribute('aria-describedby')).toContain(cuenta.id);
  });

  it('⛔ un número que no se guarda (2.5 piezas) no tiene cuenta: lo dice y marca el campo', async () => {
    await teclear('2.5');
    expect(texto()).toContain('Teclea un número entero.');
    expect(campo().getAttribute('aria-invalid')).toBe('true');
  });

  it('[ICR.Z1.3] cada tecla llega a la pantalla (el lector se distingue por su ritmo)', () => {
    campo().dispatchEvent(new KeyboardEvent('keydown', { key: '7' }));
    campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(f.componentInstance.teclas).toEqual(['7', 'Enter']);
  });

  it('con el selector completo abierto ningún botón queda marcado', () => {
    expect(boton('Pieza').getAttribute('aria-pressed')).toBe('true');
    f.componentInstance.marcar = false; f.detectChanges();
    expect(boton('Pieza').getAttribute('aria-pressed')).toBe('false');
  });
});
