import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { ActaDeCorteDelFolio } from '@megadulces/contracts';
import { InventoryCutActComponent } from './inventory-cut-act.component';

/**
 * `[ICR.UI.J]` El acta de corte se firma IMPRESA: la pantalla lo dice junto a «Imprimir», antes de
 * que la persona lo descubra en el papel. Y lo que no se pudo leer sigue diciendo NO MEDIDO.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const ID = '22222222-2222-2222-2222-222222222222';

const acta = (extra: Partial<ActaDeCorteDelFolio> = {}): ActaDeCorteDelFolio => ({
  count_id: ID, folio: 'INV-2026-00021', warehouse_code: '04', warehouse_name: 'Padre Hidalgo',
  cut_at: '2026-12-02T06:00:00Z', corte_origen: 'corte', captain_user_id: 'u1', captain_name: 'Rocío',
  kepler_code: '04', corte: '2026-12-02 00:00', ventana_dias: 90,
  frescura: { medido: true, filas: [] },
  antes_despues: { medido: true, filas: [] },
  transito: { medido: true, filas: [] },
  tardios: { medido: false, error: 'sin lectura de Kepler' },
  ...extra,
});

describe('[ICR.UI.J] InventoryCutActComponent', () => {
  let http: HttpTestingController;
  const montar = async (a: ActaDeCorteDelFolio) => {
    await TestBed.configureTestingModule({
      imports: [InventoryCutActComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(InventoryCutActComponent);
    f.componentRef.setInput('countId', ID);
    f.detectChanges();
    http.expectOne((r) => r.url.includes(`/counts/${ID}/cut-act`)).flush(a);
    f.detectChanges();
    return f;
  };
  afterEach(() => http?.verify());

  it('⭐ junto a «Imprimir» dice que se imprime y firman capitán y encargado', async () => {
    const f = await montar(acta());
    const acciones = f.nativeElement.querySelector('.ca-acciones') as HTMLElement;
    expect(acciones.textContent).toContain('Imprimir');
    expect(acciones.textContent).toContain('Imprime y firma: capitán y encargado.');
    const boton = [...acciones.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Imprimir')) as HTMLButtonElement;
    expect(boton.getAttribute('aria-describedby')).toBe('ca-firma-papel');
  });

  it('CONTROL: lo que no se pudo leer es NO MEDIDO, no cero', async () => {
    const f = await montar(acta());
    const items = [...f.nativeElement.querySelectorAll('.ms-item')] as HTMLElement[];
    const tarde = items.find((i) => (i.textContent ?? '').includes('Capturados tarde'))!;
    expect(tarde.textContent).toContain('—');
    expect(tarde.textContent).not.toMatch(/(^|\s)0(\s|$)/);
    expect(f.nativeElement.textContent).toContain('Capitán: Rocío');
  });
});
