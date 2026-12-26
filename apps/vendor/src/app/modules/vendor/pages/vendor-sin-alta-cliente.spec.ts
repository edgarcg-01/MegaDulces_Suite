import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { VendorCustomersComponent } from './vendor-customers.component';
import { VendorService } from '../vendor.service';
import { OfflineSyncService } from '../../../core/services/offline-sync.service';
import { AuthService } from '../../../core/services/auth.service';

/** `[MCP.87]` El vendedor no da de alta clientes: pasa los datos al encargado en turno y luego lo busca. */
describe('VendorCustomersComponent · el vendedor no da de alta (MCP.87)', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function montar(search: string): Promise<{ texto: string; botones: string[] }> {
    await TestBed.configureTestingModule({
      imports: [VendorCustomersComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
        { provide: VendorService, useValue: { listCustomers: vi.fn(() => of({ data: [], total: 0 })), myRoutes: vi.fn(() => of(['R-02'])) } },
        { provide: OfflineSyncService, useValue: {} },
        { provide: AuthService, useValue: { user: () => ({ sub: 'yo' }) } },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(VendorCustomersComponent);
    fix.componentInstance.search = search;
    fix.detectChanges();
    await new Promise((r) => setTimeout(r, 300)); // el buscador espera 250 ms
    fix.changeDetectorRef.markForCheck();
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    return {
      texto: el.textContent?.replace(/\s+/g, ' ') ?? '',
      botones: Array.from(el.querySelectorAll('button, a')).map((b) => (b.textContent ?? '').trim()),
    };
  }

  it('⭐ no ofrece dar de alta, ni al buscar a alguien que no aparece', async () => {
    const { texto, botones } = await montar('Abarrotes Nuevos');
    expect(texto).toContain('Sin resultados para "Abarrotes Nuevos"');
    expect(botones.filter((b) => /nuevo|crear|alta/i.test(b))).toEqual([]);
  });

  it('dice qué hacer con un cliente nuevo', async () => {
    const { texto } = await montar('Abarrotes Nuevos');
    expect(texto).toContain('Pasa sus datos al encargado en turno');
  });
});
