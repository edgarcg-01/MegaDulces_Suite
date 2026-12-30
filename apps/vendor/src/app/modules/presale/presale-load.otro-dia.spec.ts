import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { PresaleFieldResponse } from '@megadulces/contracts';
import { PresaleLoadComponent } from './presale-load.component';
import { PresaleLoadService } from './presale-load.service';

/** `[MCP.91]` Lo cobrado de cualquier día se puede llevar en una guía viendo ese día. */
describe('[MCP.91] Guía de lo cobrado de días pasados', () => {
  afterEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });

  const pedido = (id: string, stage: string, created_at: string, extra: object = {}) => ({
    id, code: `PD-${id}`, customer_name: `TIENDA ${id}`, customer_erp_code: '1', sales_route: '1V001', total: 100, link: null,
    stage, due: 'vencido', created_at, requested_delivery_date: created_at.slice(0, 10), group_id: null, group_code: null, ...extra,
  });
  const lista = [
    pedido('VIEJO', 'cobrado', '2026-12-10T18:00:00.000Z'),
    pedido('AYER1', 'cobrado', '2026-12-29T16:00:00.000Z'),
    // 30-dic 02:00 UTC = 29-dic 20:00 en México: es de ayer.
    pedido('AYER2', 'cobrado', '2026-12-30T02:00:00.000Z'),
    pedido('AYERSIN', 'en_caja', '2026-12-29T17:00:00.000Z'),
    pedido('HOY', 'cobrado', '2026-12-30T15:00:00.000Z'),
  ];

  async function montar(dia: string | null, available: unknown[] = lista) {
    const r = { available, mine: [], source: 'propios', today: '2026-12-30' } as unknown as PresaleFieldResponse;
    const api = {
      misSucursales: vi.fn(() => of([])), miSucursalDeFicha: vi.fn(() => of(null)), campo: vi.fn(() => of(r)),
      cargar: vi.fn((ids: string[]) => of({ ...r, available: r.available.filter((p) => !ids.includes(p.id)) })),
    };
    await TestBed.configureTestingModule({ imports: [PresaleLoadComponent], providers: [{ provide: PresaleLoadService, useValue: api }] }).compileComponents();
    const fix = TestBed.createComponent(PresaleLoadComponent);
    fix.componentRef.setInput('enPedidos', true);
    fix.componentRef.setInput('dia', dia);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const clientes = () => [...el.querySelectorAll('label.pl-card .pl-o-cli')].map((n) => n.textContent?.trim()).sort();
    const boton = () => el.querySelector('.pl-bar button') as HTMLButtonElement | null;
    return { fix, el, api, clientes, boton };
  }

  it('ayer: sólo lo cobrado que se levantó ayer (hora de México), marcado, y con él se genera la guía', async () => {
    const t = await montar('2026-12-29');
    expect(t.clientes()).toEqual(['TIENDA AYER1', 'TIENDA AYER2']);
    expect(t.el.textContent).toContain('Cobrados sin guía · 2');
    expect(t.boton()?.textContent).toContain('Generar guía · 2 pedidos · $200.00');
    t.boton()?.click();
    t.fix.detectChanges();
    expect([...t.api.cargar.mock.calls[0][0]].sort()).toEqual(['AYER1', 'AYER2']);
    expect(t.el.textContent).toContain('2 pedidos quedaron en tu guía');
    expect(t.clientes()).toEqual([]);
    expect(t.boton()).toBeNull();
  });

  it('uno de hace 20 días también se lleva', async () => {
    const t = await montar('2026-12-10');
    expect(t.clientes()).toEqual(['TIENDA VIEJO']);
    t.boton()?.click();
    expect(t.api.cargar).toHaveBeenCalledWith(['VIEJO'], null);
  });

  it('lo que quita no va en la guía, se puede volver a marcar, y no cambia lo marcado en «Hoy»', async () => {
    const t = await montar('2026-12-29');
    const casilla = () => t.el.querySelector('[aria-label="Llevar PD-AYER1"]') as HTMLInputElement;
    casilla().click();
    t.fix.detectChanges();
    expect(t.boton()?.textContent).toContain('1 pedido · $100.00');
    casilla().click();
    t.fix.detectChanges();
    expect(t.boton()?.textContent).toContain('2 pedidos');
    casilla().click();
    t.fix.componentRef.setInput('dia', null);
    t.fix.detectChanges();
    expect(t.boton()?.textContent).toContain('Generar guía · 3 pedidos · $300.00');
  });

  it('las partes de un pedido agrupado se quitan juntas', async () => {
    const g = { group_id: 'P1', group_code: 'PD-P1', group_parts: 2, group_main_branch: '01', group_branches: ['01', '07'] };
    const t = await montar('2026-12-29', [pedido('P1', 'cobrado', '2026-12-29T16:00:00.000Z', g), pedido('P2', 'cobrado', '2026-12-29T16:00:00.000Z', g)]);
    (t.el.querySelector('[aria-label="Llevar PD-P1"]') as HTMLInputElement).click();
    t.fix.detectChanges();
    expect(t.boton()).toBeNull();
  });

  it('un día sin nada cobrado por llevar no pinta la sección ni el botón', async () => {
    const t = await montar('2026-12-20');
    expect(t.el.querySelector('h2')).toBeNull();
    expect(t.boton()).toBeNull();
  });

  it('en «Hoy» sigue la pantalla de siempre', async () => {
    const t = await montar(null);
    expect([...t.el.querySelectorAll('h2.pl-h2')].map((n) => n.textContent?.trim())).toEqual(['Llevar pedidos', 'Mis guías de hoy']);
  });
});
