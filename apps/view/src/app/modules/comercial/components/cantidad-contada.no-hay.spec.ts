import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { CantidadContadaComponent } from './cantidad-contada.component';
import { esCeroTecleado, SI_NO_HAY, type UnidadContable } from './cantidad-contada.logic';
import { lineasDeAnotado, type Anotado } from '../pages/conteo-niveles';

/**
 * ⭐ `[ICR.R2d]` (D16) **«No hay» se dice con un botón.** La pieza lo ofrece y avisa; un 0 tecleado no tiene cuenta y la
 * pieza dice cómo se dice «no hay». La tarjeta «Anotado» lo dice con esas palabras, no «0 pza».
 *
 * Medido en prod el 2026-12-11: 93 capturas y 14 recuentos en 0, ninguno distinguible de un dedo que se resbaló.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
@Component({
  standalone: true,
  imports: [CantidadContadaComponent],
  template: `
    <app-cantidad-contada etiqueta="¿Cuántas hay?" idDelCampo="ic-qty" [unidades]="unidades" [conNoHay]="conNoHay" [noHayDeshabilitado]="deshabilitado"
      [cantidad]="texto" (cantidadChange)="texto = $event" [unidad]="unidad" (unidadChange)="unidad = $event" (noHay)="toques = toques + 1" />
  `,
})
class AnfitrionComponent {
  unidades: UnidadContable[] = [
    { unidad: 'PZA', factor: 1, nativa: true },
    { unidad: 'CJA', factor: 24, nativa: false },
  ];
  conNoHay = true;
  deshabilitado = false;
  texto = '';
  unidad: string | null = 'CJA';
  toques = 0;
}

describe('[ICR.R2d] «No hay» en la pieza de cantidad', () => {
  let f: ComponentFixture<AnfitrionComponent>;
  const el = () => f.nativeElement as HTMLElement;
  const campo = () => el().querySelector('#ic-qty') as HTMLInputElement;
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const noHay = () => [...el().querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === 'No hay') as HTMLButtonElement | undefined;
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

  it('el botón «No hay» avisa a la pantalla; la pieza no manda nada', () => {
    noHay()!.click();
    f.detectChanges();
    expect(f.componentInstance.toques).toBe(1);
    expect(f.componentInstance.texto).toBe('');
  });

  it('⛔ deshabilitado (enviando, «Corregir»), no avisa', () => {
    f.componentInstance.deshabilitado = true;
    f.detectChanges();
    expect(noHay()!.disabled).toBe(true);
    noHay()!.click();
    expect(f.componentInstance.toques).toBe(0);
  });

  it('⛔ un 0 tecleado no tiene cuenta, se marca inválido y dice cómo se dice «no hay»', async () => {
    await teclear('0');
    expect(texto()).toContain(SI_NO_HAY);
    expect(texto()).not.toContain('× 24 =');
    expect(campo().getAttribute('aria-invalid')).toBe('true');
    expect(el().querySelector('.cc-aviso')?.getAttribute('role')).toBe('status');
  });

  it('[ICR.FL.E2] con una cantidad escrita «No hay» se quita; al borrarla o con un 0, vuelve', async () => {
    expect(noHay(), 'CONTROL: con el campo vacío se ofrece').toBeTruthy();
    await teclear('3');
    expect(noHay()).toBeUndefined();
    await teclear('');
    expect(noHay()).toBeTruthy();
    await teclear('0');
    expect(noHay()).toBeTruthy();
  });

  it('CONTROL: un número que no es 0 sí tiene cuenta, sin aviso', async () => {
    await teclear('3');
    expect(texto()).toContain('3 cajas × 24 = 72 piezas');
    expect(texto()).not.toContain(SI_NO_HAY);
    expect(campo().getAttribute('aria-invalid')).toBeNull();
  });

  it('CONTROL: sin «No hay» (la bandeja del supervisor), la pieza no ofrece el botón ni frena el 0', async () => {
    f.componentInstance.conNoHay = false;
    f.detectChanges();
    expect(noHay()).toBeUndefined();
    await teclear('0');
    expect(texto()).not.toContain(SI_NO_HAY);
  });
});

describe('[ICR.R2d] las reglas puras', () => {
  it('esCeroTecleado: 0, 00 y 0.0 en kilos sí; vacío, 3 y un texto no', () => {
    expect(esCeroTecleado('0', false)).toBe(true);
    expect(esCeroTecleado(' 00 ', false)).toBe(true);
    expect(esCeroTecleado('0.0', true)).toBe(true);
    expect(esCeroTecleado('', false)).toBe(false);
    expect(esCeroTecleado('3', false)).toBe(false);
    expect(esCeroTecleado('abc', false)).toBe(false);
  });

  it('la tarjeta «Anotado» dice «No hay» con el lugar, no «0 pza»', () => {
    const a: Anotado = {
      scan_uuid: 'u1', nombre: 'Kinder Delice', cantidad: 0, unidad: null, piezas: null, sinEquivalencia: false,
      anaquel: 'TC06', nivel: 'nivel 2', llevas: null, sumo: false, sinSenal: true, noHay: true,
    } as Anotado;
    const l = lineasDeAnotado(a);
    expect(l.titulo).toBe('Anotado: Kinder Delice');
    expect(l.cuanto).toBe('No hay en TC06 · nivel 2');
    expect(l.senal).toBe('Se sube cuando vuelva la señal');
    // CONTROL: la misma captura sin la marca dice el número.
    expect(lineasDeAnotado({ ...a, noHay: undefined }).cuanto).not.toContain('No hay');
  });
});
