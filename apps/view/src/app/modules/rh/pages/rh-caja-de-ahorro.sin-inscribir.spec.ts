import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { of } from 'rxjs';
import type { SemanaDeAhorroHttp, SemanaEnLaBandejaHttp } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { RhCajaDeAhorroComponent } from './rh-caja-de-ahorro.component';

/**
 * `[CAH.1.2b]` **La semana dice a quién falta inscribir, y no deja registrarla.**
 *
 * Lo que puede estar mal sin que se vea: que el botón siga encendido con alguien sin inscribir (el
 * servidor la rechazaría y la persona no sabría por qué), que la lista no diga el nombre, o que no
 * haya cómo llegar a Socios desde aquí.
 */
const fila: SemanaEnLaBandejaHttp = {
  semana: '2026-12-05', personas: 2, ahorro: '40000', prestamo: '0',
  conflictos: 0, sinInscribir: 1, asentados: 0, deberia: 2, estado: 'detenida',
};

const asiento = (employeeCode: string, nombre: string) => ({
  employeeCode, nombre, semana: '2026-12-05', concepto: '056' as const, centavos: '20000',
  periodFrom: '2026-12-05', periodTo: '2026-12-11', paidOn: '2026-12-11', documentos: ['d'],
});

const detalle = (x: Partial<SemanaDeAhorroHttp> = {}): SemanaDeAhorroHttp => ({
  semana: '2026-12-05',
  asientos: [asiento('A', 'Ana López'), asiento('B', 'Beto Ruiz')],
  conflictos: [], copiasDescartadas: 0, puedeAsentarse: false,
  totales: { ahorro: '40000', prestamo: '0' }, renglonesLeidos: 2,
  sinInscribir: [{ employeeCode: 'B', nombre: 'Beto Ruiz', centavos: '20000', paidOn: '2026-12-11' }],
  ...x,
});

async function montar(det: SemanaDeAhorroHttp) {
  const registrar = vi.fn(() => of({ semana: '2026-12-05', asentados: 2, yaEstaban: 0, entradas: [] }));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RhCajaDeAhorroComponent],
    providers: [
      provideRouter([]),
      { provide: CajaDeAhorroService, useValue: {
        bandeja: () => of({ semanas: [fila], desde: '2026-06-13', ultimaSemanaConDato: '2026-12-05', datoRecibidoEl: '2026-12-12T15:00:00.000Z' }),
        semana: () => of(det), registrar,
      } },
      { provide: PermissionsService, useValue: { has: (p: string) => p === Permission.HR_CAJA_AHORRO_ASENTAR } },
    ],
  });
  TestBed.overrideComponent(RhCajaDeAhorroComponent, { set: { providers: [ConfirmationService, MessageService] } });
  await TestBed.compileComponents();
  const fix = TestBed.createComponent(RhCajaDeAhorroComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.componentInstance.abrir(fila);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  return { fix, el: fix.nativeElement as HTMLElement, registrar };
}

const boton = (el: HTMLElement) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Registrar la semana')) as HTMLButtonElement | undefined;

describe('[CAH.1.2b] la semana con alguien sin inscribir', () => {
  it('dice a quién falta inscribir, por su nombre y con lo que se le descontó', async () => {
    const { el } = await montar(detalle());
    const bloque = el.querySelector('.ca-sin-inscribir');
    expect(bloque?.textContent).toContain('Falta inscribir');
    expect(bloque?.textContent).toContain('Beto Ruiz');
    expect(bloque?.textContent).toContain('$200.00');
    expect(bloque?.textContent).not.toContain('Ana López');      // ella sí está inscrita
  });

  it('lleva a Socios desde ahí mismo', async () => {
    const { el } = await montar(detalle());
    const liga = el.querySelector('.ca-sin-inscribir a') as HTMLAnchorElement | null;
    expect(liga?.textContent?.trim()).toBe('Ir a Socios');
    expect(liga?.getAttribute('href')).toBe('/rh/caja-de-ahorro/socios');
  });

  it('⛔ el porqué y la liga van ANTES de la lista: con cien personas no se baja hasta el final para saber qué hacer', async () => {
    const muchas = Array.from({ length: 100 }, (_, i) => ({ employeeCode: `E${i}`, nombre: `Persona ${i}`, centavos: '20000', paidOn: '2026-12-11' }));
    const { el } = await montar(detalle({ sinInscribir: muchas }));
    const liga = el.querySelector('.ca-sin-inscribir a') as HTMLElement;
    const lista = el.querySelector('.ca-sin-inscribir ul') as HTMLElement;
    expect(liga.compareDocumentPosition(lista) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(el.querySelector('.ca-sin-inscribir h3')?.textContent).toContain('100 personas');
    // la explicación se dice UNA vez, no en cada renglón
    expect((el.querySelector('.ca-sin-inscribir')?.textContent?.match(/día del pago/g) ?? []).length).toBe(1);
  });

  it('⛔ el botón de registrar está apagado y dice por qué', async () => {
    const { el } = await montar(detalle());
    expect(boton(el)?.disabled).toBe(true);
    expect(el.querySelector('.ca-porque')?.textContent).toContain('Primero hay que inscribirlas en Socios.');
  });

  it('con todos inscritos no aparece el bloque y el botón se enciende', async () => {
    const { el } = await montar(detalle({ sinInscribir: [], puedeAsentarse: true }));
    expect(el.querySelector('.ca-sin-inscribir')).toBeNull();
    expect(boton(el)?.disabled).toBe(false);
  });
});
