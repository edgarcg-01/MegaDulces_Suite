import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { HrIncidenciaDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { RhService } from '../rh.service';
import { SITIOS, asistencia, authCon, incidencia, permisos } from '../../../../testing/rh.fixture';
import { RhIncidenciasComponent } from './rh-incidencias.component';

/**
 * `[NE.4.3]` R3b — desde el lote para NomiPAQ, «Agregar folio» abre Incidencias en la incidencia que lo
 * pide (`?abrir=`). Lo del lote ya cuenta, así que la lista se pide con lo que cuenta, no con lo que falta
 * calificar; y se abre una sola vez.
 */
describe('[NE.4.3] RhIncidenciasComponent · abrir una incidencia desde el lote', () => {
  let fix: ComponentFixture<RhIncidenciasComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const texto = () => (fix.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';

  async function render(lista: HrIncidenciaDto[], query: Record<string, string>) {
    api = {
      sitios: vi.fn(() => of(SITIOS)),
      tiposIncidencia: vi.fn(() => of([{ tipo: 'incapacidad', etiqueta: 'Incapacidad', codigo: 'INC', excusaFalta: true }])),
      incidencias: vi.fn(() => of(lista)),
      cierres: vi.fn(() => of([])),
      bitacora: vi.fn(() => of([])),
      asistencia: vi.fn(() => of(asistencia([]))),
      estadoRelojes: vi.fn(() => of([])),
      bancoHorasExtra: vi.fn(() => of({ personas: [] })),
      nombresPorConfirmar: vi.fn(() => of({ filas: [], total: 0 })),
      posiblesBajas: vi.fn(() => of({ site_code: '', dias: 31, filas: [], explicadas: [] })),
      fichaPersona: vi.fn(() => of(null)),
      catalogosFicha: vi.fn(() => of({ departamentos: [], puestos: [], sucursales: [] })),
      estadoCierre: vi.fn(() => of([])),
      directorio: vi.fn(() => of([])),
    };
    const claves = [Permission.HR_INCIDENTS_CAPTURAR, Permission.HR_INCIDENTS_CALIFICAR];
    await TestBed.configureTestingModule({
      imports: [RhIncidenciasComponent],
      providers: [
        provideRouter([]),
        { provide: RhService, useValue: api },
        { provide: PermissionsService, useValue: permisos(...claves) },
        { provide: AuthService, useValue: authCon(...claves) },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      ],
    }).compileComponents();
    fix = TestBed.createComponent(RhIncidenciasComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-07T18:00:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); });

  const INCAPACIDAD = incidencia({ id: 'inc-9', incident_type: 'incapacidad', date_from: '2026-10-05', date_to: '2026-10-05', status: 'calificada' });

  it('pide lo que cuenta en la plaza y la semana de la liga, y abre la incidencia pedida', async () => {
    await render([incidencia(), INCAPACIDAD], { abrir: 'inc-9', desde: '2026-10-05', site: 'PH' });
    expect(api['incidencias']).toHaveBeenCalledWith({ site_code: 'PH', date_from: '2026-10-01', date_to: '2026-10-07', statuses: 'calificada,cerrada,auditada' });
    expect(texto()).toContain('Falta para mandarla a NomiPAQ');
    expect(texto()).toContain('Agregar folio');
  });

  it('sin la liga no abre nada y sigue en lo que falta calificar', async () => {
    await render([INCAPACIDAD], {});
    expect(api['incidencias']).toHaveBeenCalledWith(expect.objectContaining({ statuses: 'capturada' }));
    expect(texto()).not.toContain('Falta para mandarla a NomiPAQ');
  });
});
