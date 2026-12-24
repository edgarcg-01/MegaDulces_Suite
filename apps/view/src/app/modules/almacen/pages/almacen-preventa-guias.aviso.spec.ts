import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { LoadGuide } from '@megadulces/contracts';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { AlmacenPreventaGuiasComponent } from './almacen-preventa-guias.component';

/** `[MCP.82]` A la cajera le llega la guía nueva sin actualizar, y nunca mientras cuenta dinero. */
describe('[MCP.82] aviso de guía nueva en la caja', () => {
  // jsdom no trae scrollIntoView.
  beforeAll(() => { Element.prototype.scrollIntoView ??= () => undefined; });

  const guia = (id: string, status = 'abierta') => ({
    id, folio: 'GDC-' + id, status, rider_user_id: 'v1', rider_name: 'Vendedora ' + id, branch: '01', branch_name: null, sales_route: 'R1',
    business_date: '2026-12-24', orders: [], total: 0, liquidation: null, print_count: 0, printed_at: null, printed_by_name: null,
  }) as unknown as LoadGuide;

  function montar() {
    let lista = [guia('A')];
    const api = {
      listGuides: vi.fn(() => of({ data: lista, date: '2026-12-24', scope: 'recortado' })),
      listLiquidations: vi.fn(() => of({ data: [], date: '2026-12-24' })),
    };
    TestBed.configureTestingModule({ imports: [AlmacenPreventaGuiasComponent], providers: [{ provide: AlmacenPreventaService, useValue: api }] });
    const fix = TestBed.createComponent(AlmacenPreventaGuiasComponent);
    fix.detectChanges();
    return { fix, api, c: fix.componentInstance, el: fix.nativeElement as HTMLElement, poner: (g: LoadGuide[]) => { lista = g; } };
  }

  it('avisa de la que llegó, no de las que ya estaban; «Ver» la quita', () => {
    const t = montar();
    t.c.revisarNuevas();
    t.fix.detectChanges();
    expect(t.el.querySelector('.gc-nueva')).toBeNull();
    t.poner([guia('A'), guia('B')]);
    t.c.revisarNuevas();
    t.fix.detectChanges();
    expect(t.el.querySelector('.gc-nueva')?.textContent).toContain('Nueva guía por imprimir: Vendedora B · 0 pedidos');
    (t.el.querySelector('.gc-nueva button') as HTMLButtonElement).click();
    t.fix.detectChanges();
    expect(t.el.querySelector('.gc-nueva')).toBeNull();
  });

  it('mientras cuenta una liquidación, o en otro día, no toca nada', () => {
    const t = montar();
    const n = t.api.listGuides.mock.calls.length;
    t.c.liqKey.set('v1|01');
    t.c.revisarNuevas();
    t.c.liqKey.set(null);
    t.c.fecha.set('2020-01-01');
    t.c.revisarNuevas();
    expect(t.api.listGuides.mock.calls.length).toBe(n);
  });

  it('al imprimirse, el aviso se va solo', () => {
    const t = montar();
    t.poner([guia('A'), guia('B')]);
    t.c.revisarNuevas();
    t.poner([guia('A'), guia('B', 'impresa')]);
    t.c.revisarNuevas();
    expect(t.c.nuevas()).toEqual([]);
  });
});
