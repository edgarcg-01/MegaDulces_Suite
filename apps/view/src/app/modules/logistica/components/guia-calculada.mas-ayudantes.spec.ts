import { TestBed } from '@angular/core/testing';
import { viaticosDeLaGuia } from '@megadulces/contracts';
import { GuiaCalculadaComponent, PersonaDeLaGuia } from './guia-calculada.component';

/**
 * `[EMB.MAS-AYUDANTES]` La tabla de comisión y viáticos calculados con más de dos ayudantes: cada ayudante del 3
 * en adelante lleva su fila, igual que el 1 y el 2, y los totales los suman. Lo que no se puede calcular sale
 * «—»: ni un $0 ni un total a medias.
 *
 * Personas y tarifas inventadas. Esperados de la regla, calculados aparte: comisión chofer $120 + cuatro
 * ayudantes × $80 = $440; viático café $50 + desayuno $100 + comida $100 = $250 por persona, × 5 = $1,250.
 */

const TARIFAS = { cafe: 50, desayuno: 100, comida: 100, cena: 100 };
const HORARIO = { salida: '05:30', llegada: '16:00', duerme_fuera: false };
const VAN = { driver: true, helper1: true, helper2: true };
const COMISIONES = { driver_commission: 120, helper1_commission: 80, helper2_commission: 80 };
const CINCO: PersonaDeLaGuia[] = [
  { key: 'driver', rol: 'Chofer', nombre: 'CHOFER PRUEBA' },
  { key: 'helper1', rol: 'Ayudante 1', nombre: 'Persona Dos' },
  { key: 'helper2', rol: 'Ayudante 2', nombre: 'Persona Tres' },
  { key: 'helper3', rol: 'Ayudante 3', nombre: 'Persona Cuatro' },
  { key: 'helper4', rol: 'Ayudante 4', nombre: 'Persona Cinco' },
];

function pintar(inputs: Record<string, unknown>) {
  TestBed.configureTestingModule({ imports: [GuiaCalculadaComponent] });
  const f = TestBed.createComponent(GuiaCalculadaComponent);
  for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const filas = [...el.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim()));
  const pie = [...el.querySelectorAll('tfoot th, tfoot td')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim());
  return { el, filas, pie };
}

describe('[EMB.MAS-AYUDANTES] GuiaCalculadaComponent con ayudantes extra', () => {
  it('una fila por ayudante extra, con su comisión, sus comidas y su viático; los totales los suman', () => {
    const { filas, pie } = pintar({
      personas: CINCO, tarifas: TARIFAS, comisiones: COMISIONES, comisionesExtra: [80, 80],
      viaticos: viaticosDeLaGuia(HORARIO, TARIFAS, VAN, 2),
    });
    expect(filas.slice(3)).toEqual([
      ['Ayudante 3 Persona Cuatro', '$80.00', 'Sí', 'Sí', 'Sí', '—No', '$250.00'],
      ['Ayudante 4 Persona Cinco', '$80.00', 'Sí', 'Sí', 'Sí', '—No', '$250.00'],
    ]);
    expect(pie).toEqual(['Total', '$440.00', '', '$1,250.00']);
  });

  it('NEGATIVA: sin la comisión de los extras, su fila dice «—» y el total también (no se suma a medias)', () => {
    const { filas, pie } = pintar({
      personas: CINCO, tarifas: TARIFAS, comisiones: COMISIONES, comisionesExtra: null,
      viaticos: viaticosDeLaGuia(HORARIO, TARIFAS, VAN, 2),
    });
    expect(filas[0][1]).toBe('$120.00');
    expect(filas[3][1]).toBe('—');
    expect(filas[4][1]).toBe('—');
    expect(pie[1]).toBe('—');
    expect(pie.join(' ')).not.toContain('$280.00');
  });

  it('NEGATIVA: si el viático no trae a un extra, su fila dice «—» en vez de tronar o pintar $0', () => {
    const { filas } = pintar({
      personas: CINCO.slice(0, 4), tarifas: TARIFAS, comisiones: COMISIONES, comisionesExtra: [80],
      viaticos: viaticosDeLaGuia(HORARIO, TARIFAS, VAN, 0),
    });
    expect(filas[3]).toEqual(['Ayudante 3 Persona Cuatro', '$80.00', '—', '—', '—', '—', '—']);
  });

  it('CONTROL: sin extras la tabla y sus totales son los de siempre', () => {
    const { filas, pie } = pintar({
      personas: CINCO.slice(0, 3), tarifas: TARIFAS, comisiones: COMISIONES,
      viaticos: viaticosDeLaGuia(HORARIO, TARIFAS, VAN),
    });
    expect(filas).toHaveLength(3);
    expect(pie).toEqual(['Total', '$280.00', '', '$750.00']);
  });
});
