import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { HrLoteNomipaqDto, HrPersonaLoteDto, HrRenglonLoteDto } from '@megadulces/contracts';
import { NominaPrenominaService } from '../nomina-prenomina.service';
import { RhLoteNomipaqComponent } from './rh-lote-nomipaq.component';

/**
 * `[NE.4.3]` R3b · Lote para NomiPAQ. Lo que se defiende: arriba cuánto sale listo y cuánto espera;
 * lo que espera, por motivo; cada incapacidad sin folio lleva a SU incidencia; lo listo, a un clic;
 * quien queda fuera se cuenta; y un error se dice, no se pinta como lote vacío.
 */
const r = (o: Partial<HrRenglonLoteDto> & Pick<HrRenglonLoteDto, 'fecha' | 'clave' | 'desde'>): HrRenglonLoteDto => ({
  incidencias: [], folio: null, caso: null, sinFolio: null, motivos: [], ...o,
});
const persona = (o: Partial<HrPersonaLoteDto> & Pick<HrPersonaLoteDto, 'codigo' | 'nombre'>): HrPersonaLoteDto => ({
  userId: `u-${o.codigo}`, estado: 'en_lote', motivoSinPuente: null, renglones: [], sinEquivalente: [], diasSinMedir: 0, ...o,
});

function lote(): HrLoteNomipaqDto {
  return {
    periodo: { desde: '2026-12-05', hasta: '2026-12-11' },
    semanas: ['2026-12-11', '2026-12-04'],
    nombresDeClave: [{ clave: 'ENFG', nombre: 'Enfermedad general' }, { clave: 'VAC', nombre: 'Vacaciones a pagar' }],
    nombresDeTipo: [{ tipo: 'incapacidad', nombre: 'Incapacidad' }, { tipo: 'vacaciones', nombre: 'Vacaciones' }, { tipo: 'comision', nombre: 'Comisión' }],
    resumen: {
      renglones: 3, listos: 1, detenidos: 2, porMotivo: { regla_propuesta: 1, falta_folio_imss: 1 }, sinEquivalente: 1,
      personas: { en_lote: 2, sin_puente: 4, sin_reloj: 3 }, personasDetenidas: 2, cierra: true,
    },
    mapa: { propuestos: 2, confirmados: 16 },
    plantilla: 'pendiente',
    personas: [
      persona({ codigo: '10', nombre: 'CON INCAPACIDAD', renglones: [
        r({ fecha: '2026-12-08', clave: 'ENFG', desde: 'incapacidad', incidencias: ['inc-1'], sinFolio: { id: 'inc-1', sitio: 'sucursal-ph' }, motivos: ['falta_folio_imss'] }),
        r({ fecha: '2026-12-09', clave: 'VAC', desde: 'vacaciones', motivos: ['regla_propuesta'] }),
      ], sinEquivalente: [{ fecha: '2026-12-10', tipo: 'comision' }] }),
      persona({ codigo: '11', nombre: 'TODO LISTO', renglones: [r({ fecha: '2026-12-07', clave: 'VAC', desde: 'vacaciones' })] }),
    ],
    calculadoEnMs: 10,
  };
}

describe('[NE.4.3] RhLoteNomipaqComponent', () => {
  let fix: ComponentFixture<RhLoteNomipaqComponent>;
  let svcLote: ReturnType<typeof vi.fn>;
  const el = () => fix.nativeElement as HTMLElement;
  const texto = () => el().textContent?.replace(/\s+/g, ' ') ?? '';

  async function render(respuesta: () => ReturnType<NominaPrenominaService['lote']>) {
    svcLote = vi.fn(respuesta);
    await TestBed.configureTestingModule({
      imports: [RhLoteNomipaqComponent],
      providers: [provideRouter([]), { provide: NominaPrenominaService, useValue: { lote: svcLote, mapa: vi.fn(() => of({ reglas: [], claves: [] })) } }],
    }).compileComponents();
    fix = TestBed.createComponent(RhLoteNomipaqComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('arriba cuánto sale listo y cuánto espera, y que el archivo todavía no se arma', async () => {
    await render(() => of(lote()));
    expect(svcLote).toHaveBeenCalledWith(undefined);
    expect(texto()).toContain('Del sábado 5 de diciembre al viernes 11 de diciembre');
    expect(texto()).toContain('De 3 renglones de la semana, 1 sale listo; 2 esperan.');
    expect(texto()).toContain('espera la plantilla de importación');
    expect(texto()).not.toContain('no lo uses para decidir');
  });

  it('lo que espera, por motivo: equivalencias por confirmar y tipos sin clave', async () => {
    await render(() => of(lote()));
    expect(texto()).toContain('1 renglón usa una equivalencia que RH no ha confirmado (2 de 18 sin confirmar).');
    expect(texto()).toContain('Comisión no tiene clave de NomiPAQ (1 día).');
    expect(el().querySelector('#ln-equivalencias')).not.toBeNull();
  });

  it('cada incapacidad sin folio lleva a su incidencia, en su plaza y su semana', async () => {
    await render(() => of(lote()));
    const sec = el().querySelector('section[aria-labelledby="ln-folio-t"]');
    expect(sec?.textContent).toContain('Incapacidades sin folio del IMSS (1)');
    expect(sec?.textContent).toContain('CON INCAPACIDAD');
    expect(sec?.textContent).toContain('Incapacidad · Enfermedad general');
    const a = sec?.querySelector('a') as HTMLAnchorElement;
    expect(a.textContent).toContain('Agregar folio');
    expect(a.getAttribute('href')).toBe('/rh/incidencias?desde=2026-12-08&abrir=inc-1&site=sucursal-ph');
  });

  it('lo listo queda a un clic, con su conteo', async () => {
    await render(() => of(lote()));
    expect(texto()).not.toContain('TODO LISTO');
    const b = [...el().querySelectorAll('button')].find((x) => x.textContent?.includes('Ver los 1 listos')) as HTMLButtonElement;
    b.click();
    fix.detectChanges();
    expect(texto()).toContain('TODO LISTO');
  });

  it('quien queda fuera del lote se cuenta y lleva a ligarlo', async () => {
    await render(() => of(lote()));
    expect(texto()).toContain('4 personas de NomiPAQ no tienen persona en la Suite.');
    expect(texto()).toContain('3 personas no tienen días medidos en la Suite');
    expect(texto()).toContain('Ligar en Nómina sin persona');
  });

  it('un error se dice, no se pinta como lote vacío', async () => {
    await render(() => throwError(() => new HttpErrorResponse({ status: 500, statusText: 'Error' })));
    expect(texto()).not.toContain('Nada pendiente');
    expect(texto()).not.toContain('renglones de la semana');
    expect(el().querySelector('app-load-state')?.textContent ?? '').not.toBe('');
  });
});
