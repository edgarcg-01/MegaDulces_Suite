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
  const lista = [pedido('A', 'cobrado', '2026-12-23'), pedido('B', 'por_surtir', '2026-12-24'), pedido('C', 'cobrado', '2026-12-24')];

  async function montar(enPedidos: boolean, mine: unknown[] = []) {
    const r = { available: lista, mine, source: 'propios', today: '2026-12-24' } as unknown as PresaleFieldResponse;
    const api = {
      misSucursales: vi.fn(() => of([])), miSucursalDeFicha: vi.fn(() => of(null)), campo: vi.fn(() => of(r)),
      cargar: vi.fn(() => of({ ...r, available: [] })), entregar: vi.fn(() => of(r)),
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

  it('lo cobrado va marcado de entrada; lo que ella quita no se vuelve a marcar al actualizar; el almacén nunca', async () => {
    const t = await montar(true);
    const aviso = vi.fn();
    t.fix.componentInstance.cambio.subscribe(aviso);
    const boton = () => t.el.querySelector('.pl-bar button') as HTMLButtonElement;
    expect(boton().textContent).toContain('Generar guía · 2 pedidos · $200.00');
    (t.el.querySelector('label.pl-card input') as HTMLInputElement).click();
    t.fix.componentInstance.actualizar();
    t.fix.detectChanges();
    expect(boton().textContent).toContain('1 pedido · $100.00');
    boton().click();
    expect(t.api.cargar).toHaveBeenCalledWith(['A'], null);
    expect(aviso).toHaveBeenCalledTimes(1);
  });

  const guia = (o: object) => ({ id: 'g', folio: 'GDC-1', status: 'impresa', sales_route: '1V001', branch: '01', total: 90, liquidation: null, orders: [{
    order_id: 'x', code: 'PD-X', customer_name: 'TIENDA X', status: 'cargado', total: 90, document_total: 88.5, folio_digital: '01UD1004-0000001', order_cancelled: false, cash_amount: null, transfer_amount: null, ...o }] });

  it('entregado en efectivo: confirma ahí mismo y manda el total del ticket, no el del pedido', async () => {
    const t = await montar(true, [guia({})]);
    const boton = (s: string) => [...t.el.querySelectorAll('button')].find((b) => b.textContent?.includes(s)) as HTMLButtonElement;
    boton('Entregado · cobré $88.50').click();
    t.fix.detectChanges();
    expect(t.api.entregar).not.toHaveBeenCalled();
    boton('Sí, entregado').click();
    expect(t.api.entregar).toHaveBeenCalledWith({ order_id: 'x', folio_digital: '01UD1004-0000001', outcome: 'completo', cash_amount: 88.5, transfer_amount: 0 }, null);
  });

  it('primero lo que puede llevar y luego sus guías; sin nada por llevar, suben las guías; el repartidor igual que antes', async () => {
    const titulos = (el: HTMLElement) => [...el.querySelectorAll('h2.pl-h2')].map((n) => n.textContent?.trim());
    const t = await montar(true, [guia({})]);
    expect(titulos(t.el)).toEqual(['Llevar pedidos', 'Mis guías de hoy']);
    t.fix.componentInstance.data.update((d) => d && { ...d, available: [] });
    t.fix.detectChanges();
    expect(titulos(t.el)).toEqual(['Mis guías de hoy', 'Llevar pedidos']);
    TestBed.resetTestingModule();
    expect(titulos((await montar(false, [guia({})])).el)).toEqual(['Mis guías de hoy', 'Para llevar']);
  });

  it('sin el total del ticket no ofrece el atajo: se entrega por el camino completo', async () => {
    const t = await montar(true, [guia({ document_total: null })]);
    expect(t.el.querySelector('.pl-dir')).toBeNull();
    expect(t.el.querySelector('.pl-entregar')?.textContent).toBe('Entregar');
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
