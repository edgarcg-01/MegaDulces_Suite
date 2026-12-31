import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AlmacenSeguimientoComponent } from './almacen-seguimiento.component';
import type { FollowUpInbox, FollowUpList, FollowUpListSummary, FollowUpRow } from '../seguimiento/seguimiento.api';

/**
 * `[ICR.SEG.17]` **DS22 y DS23 en la pantalla de Prevención.**
 *
 * ⛔ El caso que las pidió: la lista de La Piedad venció con 135 productos y CERO capturas. Al vencer, el
 * sistema la cerraba sola y los 135 desaparecían de la pantalla; la encargada entró cinco días seguidos
 * sin hacer clic y nadie tenía dónde verlo. Ahora la lista vencida sigue abierta, el aviso lo dice en rojo
 * y nombra a quien responde.
 */
const VERONICA = { user_id: 'u-vero', name: 'Veronica Magana Corona' };
const fila = (id: string, o: Partial<FollowUpRow> = {}): FollowUpRow => ({
  task_id: id, item_id: `i${id}`, product_id: 'p', sku: `1000${id}`, name: `Producto ${id}`, abc_class: 'A', kind: 'recontar', close_class: null,
  follow_up_group: 'A', unit_base: 'PZA', units: [{ unit: 'PZA', factor: 1, native: true }], expected_qty: 48, counted_qty: 40, counted_source: null,
  variance_qty: -8, unit_cost: 10, variance_value: -80, final_qty: 40, status: 'pendiente', owner: null, map_bins: [], counted_bins: [], recount: null,
  verdict: null, rectification: null, rectification_value: null, finding: null, cancel_reason: null, ...o,
});
const resumen = (o: Partial<FollowUpListSummary> = {}): FollowUpListSummary => ({
  followup_id: 'f', count_id: 'c1', folio: 'INV-2026-00027', warehouse_id: 'w', warehouse: 'La Piedad Abastos', status: 'abierta',
  close_reason: null, due_at: '2026-12-16T12:00:00Z', expired: true, assignees: [], products: { search: 0, recount: 3 },
  tasks: { pending: 3, taken: 0, done: 0, cancelled: 0 }, done: { matches: 0, mismatches: 0, not_measured: 0 },
  owners: [VERONICA], captured: 0, pulse: 'vencida_sin_empezar', days_overdue: 3, ...o,
});

describe('[ICR.SEG.17] el pulso de la lista en la pantalla de Prevención', () => {
  let http: HttpTestingController;
  const montar = async () => {
    await TestBed.configureTestingModule({
      imports: [AlmacenSeguimientoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PermissionsService, useValue: { has: (p: string) => [Permission.COMMERCIAL_PREVENTION_VER, Permission.COMMERCIAL_PREVENTION_GESTIONAR].includes(p as never) } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(AlmacenSeguimientoComponent);
    f.detectChanges();
    return f;
  };
  const cargar = (f: { detectChanges: () => void }, list: FollowUpListSummary) => {
    const bandeja: FollowUpInbox = { lists: [list], unseeded: [] };
    const lista: FollowUpList = { list, rows: [fila('1'), fila('2'), fila('3')] };
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups')).flush(bandeja);
    http.expectOne((r) => r.url.endsWith('/commercial/inventory/follow-ups/c1')).flush(lista);
    f.detectChanges();
  };
  const texto = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

  afterEach(() => {
    http?.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });

  it('⛔ venció sin que nadie contara: el aviso sale en ROJO, con los días y con quién responde', async () => {
    const f = await montar();
    cargar(f, resumen());
    const p = (f.nativeElement as HTMLElement).querySelector('.sg-pulso');
    expect(p).not.toBeNull();
    expect(p!.classList.contains('sg-pulso--rojo')).toBe(true);
    expect(texto(p)).toContain('Venció hace 3 días');
    expect(texto(p)).toContain('nadie ha contado un solo producto');
    expect(texto(p)).toContain('Responde Veronica Magana Corona.');
  });

  it('⭐ y los 3 productos SIGUEN en la tabla: vencer ya no borra el trabajo (DS23)', async () => {
    const f = await montar();
    cargar(f, resumen());
    const filas = (f.nativeElement as HTMLElement).querySelectorAll('tbody tr');
    expect(filas.length).toBe(3);
  });

  it('en curso: no hay aviso, no se inventa alarma', async () => {
    const f = await montar();
    cargar(f, resumen({ expired: false, pulse: 'en_curso', captured: 2, days_overdue: null, due_at: '2027-01-30T12:00:00Z' }));
    expect((f.nativeElement as HTMLElement).querySelector('.sg-pulso')).toBeNull();
  });

  it('⚠️ con una API vieja que no manda el pulso, NO se pinta un aviso falso', async () => {
    const f = await montar();
    const sinPulso = resumen();
    delete (sinPulso as Partial<FollowUpListSummary>).pulse;
    delete (sinPulso as Partial<FollowUpListSummary>).days_overdue;
    cargar(f, sinPulso);
    expect((f.nativeElement as HTMLElement).querySelector('.sg-pulso')).toBeNull();
  });
});
