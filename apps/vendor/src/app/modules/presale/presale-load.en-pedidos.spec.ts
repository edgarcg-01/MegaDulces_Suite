import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { PresaleFieldResponse } from '@megadulces/contracts';
import { appRoutes } from '../../app.routes';
import { PresaleLoadComponent } from './presale-load.component';
import { PresaleLoadService } from './presale-load.service';

/** `[MCP.80]` «Llevar pedidos» dentro de «Pedidos»: lo cobrado a la vista, el resto plegado; el repartidor sigue igual. */
describe('[MCP.80] «Llevar pedidos» dentro de «Pedidos»', () => {
  afterEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });

  const pedido = (id: string, stage: string, requested_delivery_date: string) => ({
    id, code: `PD-${id}`, customer_name: `TIENDA ${id}`, customer_erp_code: null, sales_route: '1V001', total: 100, link: null,
    stage, due: 'hoy', requested_delivery_date, group_id: null, group_code: null,
  });
  const lista = [pedido('A', 'cobrado', '2026-12-10'), pedido('B', 'por_surtir', '2026-12-24'), pedido('C', 'cobrado', '2026-12-24')];

  async function montar(enPedidos: boolean) {
    const r = { available: lista, mine: [], source: 'propios', today: '2026-12-24' } as unknown as PresaleFieldResponse;
    const api = {
      misSucursales: vi.fn(() => of([])), miSucursalDeFicha: vi.fn(() => of(null)), campo: vi.fn(() => of(r)),
      cargar: vi.fn(() => of({ ...r, available: [] })),
    };
    await TestBed.configureTestingModule({ imports: [PresaleLoadComponent], providers: [{ provide: PresaleLoadService, useValue: api }] }).compileComponents();
    const fix = TestBed.createComponent(PresaleLoadComponent);
    fix.componentRef.setInput('enPedidos', enPedidos);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const clientes = (sel: string) => [...el.querySelectorAll(sel)].map((n) => n.textContent?.trim());
    return { fix, el, api, clientes };
  }

  it('lo cobrado va a la vista, lo más reciente arriba; lo del almacén, plegado y con su conteo', async () => {
    const t = await montar(true);
    expect(t.el.textContent).toContain('Listos para llevar · 2');
    expect(t.clientes('label.pl-card .pl-o-cli')).toEqual(['TIENDA C', 'TIENDA A', 'TIENDA B']);
    const plegado = t.el.querySelector('details.pl-alm') as HTMLDetailsElement;
    expect(plegado.open).toBe(false);
    expect(plegado.querySelector('summary')?.textContent).toContain('Todavía en el almacén · 1');
    expect(t.clientes('details.pl-alm .pl-o-cli')).toEqual(['TIENDA B']);
    expect(t.el.querySelector('h1')).toBeNull();
  });

  it('llevar manda lo marcado y avisa a «Pedidos» para que se actualice', async () => {
    const t = await montar(true);
    const aviso = vi.fn();
    t.fix.componentInstance.cambio.subscribe(aviso);
    (t.el.querySelector('label.pl-card input') as HTMLInputElement).click();
    t.fix.detectChanges();
    expect(aviso).not.toHaveBeenCalled();
    (t.el.querySelector('.pl-bar button') as HTMLButtonElement).click();
    expect(t.api.cargar).toHaveBeenCalledWith(['C'], null);
    expect(aviso).toHaveBeenCalledTimes(1);
  });

  it('el repartidor sigue con su pantalla completa, agrupada por ruta', async () => {
    const t = await montar(false);
    expect(t.el.querySelector('h1')?.textContent).toBe('Llevar pedidos');
    expect(t.el.querySelector('.pl-ruta')?.textContent).toContain('1V001');
    expect(t.el.querySelector('details.pl-alm')).toBeNull();
    expect(t.clientes('label.pl-card .pl-o-cli')).toEqual(['TIENDA A', 'TIENDA B', 'TIENDA C']);
  });

  it('los enlaces de antes caen en «Pedidos»; el del repartidor no cambia', () => {
    const hijo = (padre: string, p: string) => appRoutes.find((r) => r.path === padre)?.children?.find((h) => h.path === p);
    expect(hijo('vendor', 'llevar')?.redirectTo).toBe('mis-pedidos');
    expect(hijo('vendor', 'carga')?.redirectTo).toBe('mis-pedidos');
    expect(hijo('rider', 'llevar')?.loadComponent).toBeDefined();
  });
});
