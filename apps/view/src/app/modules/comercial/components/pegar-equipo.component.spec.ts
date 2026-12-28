/** `[ICR.8E.11]` La pieza montada: lo que se ve al pegar y lo que entrega. Nombres inventados. */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { PegarEquipoComponent } from './pegar-equipo.component';

const CUENTAS = [
  { id: '1', username: 'ana_robles', nombre: 'Ana Robles Peña', role_name: 'x', warehouse_code: '03', folio_vivo: null },
  { id: '2', username: 'beto_solis', nombre: 'Alberto Solís Ibáñez', role_name: 'x', warehouse_code: null, folio_vivo: 'INV-OTRO' },
  { id: '3', username: 'carla_nava', nombre: 'Carla Nava Ruiz', role_name: 'x', warehouse_code: '03', folio_vivo: 'INV-ESTE' },
];

describe('[ICR.8E.11] pegar la lista del equipo', () => {
  let f: ComponentFixture<PegarEquipoComponent>;
  let dados: string[][];
  const ver = () => { f.detectChanges(); return f.nativeElement as HTMLElement; };
  const texto = () => ver().textContent ?? '';
  const boton = (t: RegExp) => [...ver().querySelectorAll('button')].find((b) => t.test(b.textContent ?? '')) as HTMLButtonElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PegarEquipoComponent] });
    f = TestBed.createComponent(PegarEquipoComponent);
    f.componentRef.setInput('cuentas', CUENTAS);
    f.componentRef.setInput('folio', 'INV-ESTE');
    dados = [];
    f.componentInstance.agregar.subscribe((ids) => dados.push(ids));
    ver();
  });

  it('⭐ encontradas entran con un botón, lo parecido se confirma, y se nombra a quien no tiene cuenta', () => {
    f.componentInstance.cambiar('Ana Robles Peña\nCarla Nava\nPedro Paz Gil');
    expect(texto()).toContain('3 nombres: 1 con cuenta · 1 por confirmar · 1 sin cuenta');
    expect(texto()).toContain('Pedro Paz Gil');
    expect(boton(/^\s*Agregar/).textContent).toContain('Agregar 1 a Contadores');
    const carla = boton(/Carla Nava Ruiz/);
    expect(carla.getAttribute('aria-pressed')).toBe('false');
    carla.click();
    expect(boton(/Carla Nava Ruiz/).getAttribute('aria-pressed')).toBe('true');
    boton(/Agregar 2 a Contadores/).click();
    expect(dados).toEqual([['1', '3']]);
  });

  it('los que ya estaban no se agregan otra vez, y se dice que falta guardar', () => {
    f.componentRef.setInput('contadores', ['1']);
    f.componentInstance.cambiar('Ana Robles Peña');
    expect(boton(/Ya está en Contadores/).disabled).toBe(true);
    expect(texto()).toContain('Falta guardar');
  });

  it('avisa de quien ya cuenta en OTRO inventario, no en éste', () => {
    f.componentInstance.cambiar('Alberto Solis Ibañez\ncarla_nava');
    expect(texto()).toContain('Ya están en otro inventario abierto: Alberto Solís Ibáñez (INV-OTRO).');
    expect(texto()).not.toContain('INV-ESTE');
  });

  it('cambiar la lista olvida lo confirmado', () => {
    f.componentInstance.cambiar('Carla Nava');
    boton(/Carla Nava Ruiz/).click();
    f.componentInstance.cambiar('Carla Nava\nAna Robles Peña');
    expect(boton(/Carla Nava Ruiz/).getAttribute('aria-pressed')).toBe('false');
  });
});
