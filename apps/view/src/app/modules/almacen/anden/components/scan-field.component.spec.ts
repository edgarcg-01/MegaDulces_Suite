import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ScanFieldComponent } from './scan-field.component';

/** `[PQ.112.13]` El campo del lector en el equipo de mano: la pistola escribe sin que salga el teclado de Android. */
describe('el campo de escaneo', () => {
  let fixture: ComponentFixture<ScanFieldComponent>;
  let leidos: string[];
  const campo = () => (fixture.nativeElement as HTMLElement).querySelector('input')!;
  const boton = (t: string) => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => b.textContent?.trim() === t);
  const enter = (abajo = true) => {
    if (abajo) campo().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    campo().dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
  };
  const armar = (o: Record<string, unknown>) => {
    fixture = TestBed.createComponent(ScanFieldComponent);
    leidos = [];
    for (const [k, v] of Object.entries({ valor: '', ...o })) fixture.componentRef.setInput(k, v);
    fixture.componentInstance.enter.subscribe(() => leidos.push(campo().value));
    fixture.detectChanges();
  };
  beforeEach(async () => { await TestBed.configureTestingModule({ imports: [ScanFieldComponent] }).compileComponents(); });
  afterEach(() => fixture.destroy());

  it('⭐ compacto: sin teclado hasta pedirlo con «Escribir», y Enter lo vuelve a quitar', () => {
    armar({ compacto: true });
    expect(campo().getAttribute('inputmode')).toBe('none');
    boton('Escribir')!.click();
    fixture.detectChanges();
    expect(campo().getAttribute('inputmode')).toBe('text');
    campo().value = 'chicle';
    campo().dispatchEvent(new Event('input'));
    enter();
    expect(leidos).toHaveLength(1);
    expect(campo().getAttribute('inputmode')).toBe('none');
  });

  it('⛔ en compacto, sin foco no dice «Escanea»: la pistola no escribiría en ningún lado', () => {
    armar({ compacto: true, placeholder: 'Escanea una caja' });
    campo().dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(campo().placeholder).toBe('Toca aquí para activar la pistola');
    campo().dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(campo().placeholder).toBe('Escanea una caja');
  });

  it('⛔ un Enter vacío que empezó en otro campo no cuenta: no guarda lo que nadie pidió', () => {
    armar({ soloLector: true });
    enter(false);
    expect(leidos).toHaveLength(0);
    enter();
    expect(leidos).toHaveLength(1);
  });

  it('donde ya se usaba, sigue igual: teclado de texto y su «Escribir código»', () => {
    armar({});
    expect(campo().getAttribute('inputmode')).toBe('text');
    expect(boton('Escribir')).toBeUndefined();
  });
});
