import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { HrPersonaPrenominaDto, HrPrenominaSombraDto } from '@megadulces/contracts';
import { NominaPrenominaService } from '../nomina-prenomina.service';
import { RhPrenominaComponent } from './rh-prenomina.component';

/**
 * `[NE.4.2]` Prenómina contra NomiPAQ. Lo que se defiende: arriba la lectura de la semana (cuánto
 * coincide de lo tecleado); primero quien más se contradice; cada cifra y cada tipo de incidencia
 * se abren a sus personas; los días de una persona dicen de qué lado está cada incidencia; quien no
 * tiene persona lleva a ligarla; y un error se dice, no se pinta como semana vacía.
 */
const r = (fecha: string, clave: string, resultado: 'coincide' | 'solo_suite' | 'solo_nomipaq', desde: string | null = null, sinMedir = false) =>
  ({ fecha, clave, resultado, desde, sinMedir });

const persona = (o: Partial<HrPersonaPrenominaDto> & Pick<HrPersonaPrenominaDto, 'codigo' | 'nombre' | 'estado'>): HrPersonaPrenominaDto => ({
  liga: o.estado === 'sin_puente' ? null : 'nombre', motivoSinPuente: o.estado === 'sin_puente' ? 'sin-candidato' : null,
  userId: o.estado === 'sin_puente' ? null : `u-${o.codigo}`, plazas: ['sucursal-ph'], renglones: [], sinMapa: [], diasSinMedir: 0, ...o,
});

function semana(): HrPrenominaSombraDto {
  const personas = [
    persona({ codigo: '10', nombre: 'HUECO SOLO', estado: 'difiere', renglones: [r('2026-12-07', 'FINJ', 'solo_nomipaq', null, true)], diasSinMedir: 1 }),
    persona({ codigo: '11', nombre: 'CONTRADICE MUCHO', estado: 'difiere', renglones: [
      r('2026-12-07', 'FINJ', 'solo_suite', 'falta_reloj'), r('2026-12-08', 'VAC', 'solo_nomipaq'), r('2026-12-09', 'FINJ', 'coincide', 'falta_injustificada'),
    ], sinMapa: [{ fecha: '2026-12-10', tipo: 'amonestacion' }] }),
    persona({ codigo: '12', nombre: 'SIN RELOJ', estado: 'sin_reloj', plazas: [], renglones: [r('2026-12-08', 'VAC', 'solo_nomipaq', null, true)] }),
    persona({ codigo: '13', nombre: 'SIN PUENTE', estado: 'sin_puente', plazas: [] }),
    persona({ codigo: '14', nombre: 'CUADRA', estado: 'cuadra' }),
  ];
  return {
    periodo: { desde: '2026-12-05', hasta: '2026-12-11' },
    semanas: ['2026-12-11', '2026-12-04'],
    nombresDeClave: [{ clave: 'FINJ', nombre: 'Faltas injustificadas' }, { clave: 'VAC', nombre: 'Vacaciones a pagar' }],
    nombresDePlaza: [{ plaza: 'sucursal-ph', nombre: 'Sucursal PH' }],
    nombresDeTipo: [{ tipo: 'falta_reloj', nombre: 'Día sin checar' }, { tipo: 'falta_injustificada', nombre: 'Falta injustificada' }, { tipo: 'amonestacion', nombre: 'Amonestación' }],
    resumen: {
      personas: 5, cuadran: 1, difieren: 2, sinPuente: 1, sinReloj: 1, testigo: 4, coincide: 1, soloSuite: 1, soloNomipaq: 3,
      soloNomipaqSinMedir: 2, cierra: true, plazas: 11, sinMapa: [{ tipo: 'amonestacion', dias: 1 }],
      porClave: [{ clave: 'FINJ', coincide: 1, soloSuite: 1, soloNomipaq: 1 }, { clave: 'VAC', coincide: 0, soloSuite: 0, soloNomipaq: 2 }],
    },
    mapa: { propuestos: 18, confirmados: 0 },
    personas,
    calculadoEnMs: 10,
  };
}

describe('[NE.4.2] RhPrenominaComponent', () => {
  let fix: ComponentFixture<RhPrenominaComponent>;
  let sombra: ReturnType<typeof vi.fn>;
  const el = () => fix.nativeElement as HTMLElement;
  const texto = () => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const filasPersonas = () => [...el().querySelectorAll('section[aria-labelledby="pn-personas-t"] tbody tr')]
    .map((tr) => tr.textContent?.replace(/\s+/g, ' ').trim() ?? '');

  async function render(respuesta: () => ReturnType<NominaPrenominaService['sombra']>) {
    sombra = vi.fn(respuesta);
    await TestBed.configureTestingModule({
      imports: [RhPrenominaComponent],
      providers: [provideRouter([]), { provide: NominaPrenominaService, useValue: { sombra } }],
    }).compileComponents();
    fix = TestBed.createComponent(RhPrenominaComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('arriba la lectura de la semana y lo que todavía no está confirmado', async () => {
    await render(() => of(semana()));
    expect(sombra).toHaveBeenCalledWith(undefined);
    expect(texto()).toContain('Del sábado 5 de diciembre al viernes 11 de diciembre');
    expect(texto()).toContain('De 4 incidencias tecleadas en NomiPAQ, la Suite coincide en 1. De las 3 que sólo tiene NomiPAQ, 2 caen en días que la Suite no midió.');
    expect(texto()).toContain('Equivalencias con NomiPAQ sin confirmar por RH: 18 de 18.');
    expect(texto()).not.toContain('Faltan incidencias de NomiPAQ');
    expect(texto()).toContain('Sin equivalente en NomiPAQ: Amonestación (1 día)');
  });

  it('por defecto, quien difiere, primero quien se contradice en un día medido', async () => {
    await render(() => of(semana()));
    const filas = filasPersonas();
    expect(filas[0]).toContain('CONTRADICE MUCHO');
    expect(filas[1]).toContain('HUECO SOLO');
    expect(filas.some((f) => f.includes('CUADRA'))).toBe(false);
    expect(filas[0]).toContain('Sucursal PH');
  });

  it('una cifra de arriba abre a sus personas, y quien no tiene persona lleva a ligarla', async () => {
    await render(() => of(semana()));
    fix.componentInstance.elegirVista('sin_puente', true);
    fix.detectChanges();
    expect(filasPersonas()).toHaveLength(1);
    expect(filasPersonas()[0]).toContain('Nadie se llama así en la Suite');
    (el().querySelector('#pn-ver-13') as HTMLButtonElement).click();
    fix.detectChanges();
    await fix.whenStable();
    const liga = [...document.querySelectorAll('a')].find((a) => a.textContent?.includes('Ligar en Nómina sin persona')) as HTMLAnchorElement;
    expect(liga).toBeTruthy();
    expect(liga.getAttribute('href')).toBe('/rh/nomina-sin-persona?q=13');
  });

  it('un tipo de incidencia abre a todas las personas que lo tienen', async () => {
    await render(() => of(semana()));
    fix.componentInstance.elegirClave('VAC');
    fix.detectChanges();
    const filas = filasPersonas();
    expect(filas.map((f) => f.match(/Código de nómina (\d+)/)?.[1])).toEqual(['11', '12']);
    expect(texto()).toContain('Sólo quien tiene Vacaciones a pagar algún día.');
  });

  it('los días de una persona dicen de qué lado está cada incidencia', async () => {
    await render(() => of(semana()));
    (el().querySelector('#pn-ver-11') as HTMLButtonElement).click();
    fix.detectChanges();
    await fix.whenStable();
    const peek = document.body.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(peek).toContain('lunes 7 de diciembre');
    expect(peek).toContain('Sólo en la Suite');
    expect(peek).toContain('En la Suite: Día sin checar');
    expect(peek).toContain('Sólo en NomiPAQ');
    expect(peek).toContain('Sin equivalente en NomiPAQ: Amonestación el jueves 10 de diciembre');
  });

  it('⛔ un error se dice, no se pinta como una semana vacía', async () => {
    await render(() => throwError(() => new HttpErrorResponse({ status: 503, error: { statusCode: 503 } })));
    expect(texto()).not.toContain('Nadie difiere esta semana');
    expect(texto()).not.toContain('la Suite coincide en');
    expect(el().querySelector('app-load-state')?.textContent ?? '').toMatch(/comparar la semana con NomiPAQ|No se pudo/);
  });
});
