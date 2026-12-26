import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import type { PresaleFieldResponse } from '@megadulces/contracts';
import { PresaleLoadComponent } from './presale-load.component';
import { PresaleLoadService } from './presale-load.service';

/** `[MCP.84]` En «Pedidos», la vendedora busca en sus guías de cualquier día. */
describe('[MCP.84] buscar mis guías', () => {
  afterEach(() => { vi.useRealTimers(); TestBed.resetTestingModule(); localStorage.clear(); });

  const guia = (id: string, business_date: string) => ({ id, folio: 'GDC-' + id, status: 'liquidada', sales_route: 'R', branch: '01', total: 90, business_date,
    liquidation: { id: 'l', folio: 'LQP-1' }, orders: [{ order_id: 'o' + id, code: 'PD-' + id, customer_name: 'TIENDA ' + id, status: 'entregado', total: 90,
      document_total: 90, folio_digital: 'F', order_cancelled: false, cash_amount: 90, transfer_amount: 0 }] });

  async function montar(enPedidos = true) {
    const r = { available: [], mine: [guia('HOY', '2026-12-24')], source: 'propios', today: '2026-12-24' } as unknown as PresaleFieldResponse;
    const api = { misSucursales: () => of([]), miSucursalDeFicha: () => of(null), campo: () => of(r),
      buscarGuias: vi.fn((_q: string): unknown => of({ data: [guia('VIEJA', '2026-11-05')], limit: 20, truncated: false })) };
    await TestBed.configureTestingModule({ imports: [PresaleLoadComponent], providers: [{ provide: PresaleLoadService, useValue: api }] }).compileComponents();
    vi.useFakeTimers();
    const fix = TestBed.createComponent(PresaleLoadComponent);
    fix.componentRef.setInput('enPedidos', enPedidos);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const escribir = (q: string, ms = 300) => { fix.componentInstance.buscarGuia(q); vi.advanceTimersByTime(ms); fix.detectChanges(); };
    return { fix, el, api, escribir };
  }

  it('espera a que termine de escribir, pregunta una vez y cambia las de hoy por lo encontrado', async () => {
    const t = await montar();
    t.escribir('tien', 100);
    expect(t.el.textContent).toContain('Buscando…');
    t.escribir('tienda vieja ');
    expect(t.api.buscarGuias.mock.calls).toEqual([['tienda vieja']]);
    expect(t.el.querySelector('details.pl-hallada summary')?.textContent).toContain('05/11/2026');
    expect(t.el.querySelector('details.pl-hallada')?.textContent).toContain('Liquidada en caja (LQP-1)');
    expect(t.el.textContent).not.toContain('GDC-HOY');
    t.escribir('');
    expect(t.el.textContent).toContain('GDC-HOY');
    expect(t.el.querySelector('details.pl-hallada')).toBeNull();
  });

  it('una letra no busca; sin resultados y sin señal se dicen distinto', async () => {
    const t = await montar();
    t.escribir('v');
    expect(t.api.buscarGuias).not.toHaveBeenCalled();
    t.api.buscarGuias.mockReturnValue(of({ data: [], limit: 20, truncated: false }));
    t.escribir('nada');
    expect(t.el.textContent).toContain('Ninguna guía tuya tiene «nada»');
    t.api.buscarGuias.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    t.escribir('otra');
    expect(t.el.textContent).toContain('Para buscar guías necesitas señal.');
  });

  it('el repartidor no cambia: no lleva este buscador', async () => {
    const t = await montar(false);
    expect(t.el.querySelector('input[placeholder^="Buscar guía"]')).toBeNull();
    expect(t.el.textContent).toContain('GDC-HOY');
  });
});
