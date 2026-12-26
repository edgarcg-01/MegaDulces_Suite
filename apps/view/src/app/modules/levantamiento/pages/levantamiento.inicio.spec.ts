import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';
import { LevantamientoService } from '../levantamiento.service';
import { LevantamientoComponent } from './levantamiento.component';

/**
 * `[NP.7.L.29]` El inicio dice cuántos productos faltan y cuáles (antes, dos cifras y ninguna lista tocable), sin nombrar una sucursal
 * (el catálogo es uno solo), y la salida se lee «Atrás». Se monta la plantilla REAL.
 */
describe('[NP.7.L.27] Levantamiento: el inicio', () => {
  async function montar(): Promise<HTMLElement> {
    const ctx = {
      branch_code: '00', branch_name: 'CEDIS', branch_source: 'perfil', universe: 425, missing: 421, ai_enabled: false,
      user: { name: 'Persona de prueba', username: 'prueba' }, week: { published: 0, in_review: 0, rank: null },
    };
    await TestBed.configureTestingModule({
      imports: [LevantamientoComponent],
      providers: [
        provideRouter([]),
        { provide: LevantamientoService, useValue: { contexto: vi.fn(() => of(ctx)), sugeridos: vi.fn(() => of({ rows: [{ sku: '1', name: 'PALETA', unit_label: 'PAQ', unit_factor: 24 }], total: 418 })), sucursales: vi.fn(() => of([])) } },
        { provide: AuthService, useValue: { user: () => ({ username: 'prueba' }) } },
        { provide: UsoService, useValue: { registrarFotoRechazada: vi.fn() } },
      ],
    }).compileComponents();
    const f = TestBed.createComponent(LevantamientoComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('la cifra es el total de la lista (418), no el conteo que incluye lo que está en revisión (421)', async () => {
    const el = await montar();
    const tx = (el.querySelector('.lv-falta')?.textContent ?? '').replace(/\s+/g, ' ');
    expect(tx).toMatch(/418\s*productos sin foto/);
    expect(el.textContent).not.toContain('421');
  });

  it('el título no nombra la sucursal', async () => {
    const el = await montar();
    expect(el.querySelector('.lv-appbar')?.textContent).not.toContain('CEDIS');
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Levantamiento de fotos');
  });

  it('la salida se lee «Atrás»', async () => {
    const el = await montar();
    expect(el.querySelector('.lv-back')?.textContent?.trim()).toBe('Atrás');
  });
});
