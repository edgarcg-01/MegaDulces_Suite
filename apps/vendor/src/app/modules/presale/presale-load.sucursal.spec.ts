import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject, of, throwError } from 'rxjs';
import type { PresaleFieldResponse } from '@megadulces/contracts';
import { PresaleLoadComponent, SUCURSAL_GUARDADA } from './presale-load.component';
import { PresaleLoadService, type SucursalDeReparto } from './presale-load.service';

/**
 * `[MCP.40.4.7]` «Llevar pedidos»: quien reparte para varias sucursales (el CEDIS) elige a cuál da servicio y ve los
 * pedidos de ésa. Regla de Francisco (2026-12-13): el repartidor lleva los pedidos de todos los vendedores de su
 * sucursal; el del CEDIS elige la sucursal; el vendedor que reparte, sólo los suyos.
 *
 * Medido en prod (sólo lectura) el 2026-12-13: el rol de repartidor tiene alcance de todas las sucursales, así que el
 * de Padre Hidalgo veía en una sola lista los pedidos de las nueve.
 */
describe('[MCP.40.4.7] «Llevar pedidos»: la sucursal a la que da servicio', () => {
  afterEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });

  const PH: SucursalDeReparto = { value: '01', label: 'Padre Hidalgo' };
  const MM: SucursalDeReparto = { value: '07', label: 'Morelia Madero' };
  const pedido = (id: string, customer_name: string) => ({
    id, code: `PD-2026-${id}`, customer_name, customer_erp_code: null, sales_route: '1V001', total: 100, link: null,
    stage: 'por_surtir', due: 'hoy', requested_delivery_date: '2026-12-14', group_id: null, group_code: null,
  });
  const respuesta = (available: unknown[], source: 'sucursal' | 'propios' = 'sucursal', mine: unknown[] = []) =>
    ({ available, mine, source, today: '2026-12-13' }) as unknown as PresaleFieldResponse;

  async function montar(o: {
    sucursales: SucursalDeReparto[] | 'falla';
    campo?: (s?: string | null) => unknown;
    guardada?: string;
    ficha?: string | null | 'falla';
  }) {
    if (o.guardada) localStorage.setItem(SUCURSAL_GUARDADA, o.guardada);
    const api = {
      misSucursales: vi.fn(() => (o.sucursales === 'falla' ? throwError(() => new Error('sin señal')) : of(o.sucursales))),
      miSucursalDeFicha: vi.fn(() => (o.ficha === 'falla' ? throwError(() => new Error('sin señal')) : of(o.ficha ?? null))),
      campo: vi.fn(o.campo ?? (() => of(respuesta([pedido('1', 'ABARROTES UNO')])))),
      cargar: vi.fn(() => of(respuesta([]))),
      quitar: vi.fn(),
      detalle: vi.fn(),
      entregar: vi.fn(),
      noEntregado: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [PresaleLoadComponent],
      providers: [{ provide: PresaleLoadService, useValue: api }],
    }).compileComponents();
    const fix = TestBed.createComponent(PresaleLoadComponent);
    fix.detectChanges();
    await fix.whenStable();
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const texto = (n: Element | null = el) => n?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const fuente = () => texto(el.querySelector('.pl-src'));
    const tarjetas = () => [...el.querySelectorAll('label.pl-card')].map((c) => texto(c.querySelector('.pl-o-cli')));
    const selector = () => fix.debugElement.query(By.css('p-select'));
    const elegir = (valor: string) => { selector().triggerEventHandler('ngModelChange', valor); fix.detectChanges(); };
    return { fix, el, texto, fuente, tarjetas, selector, elegir, api };
  }

  it('con una sola sucursal no hay nada que elegir: dice cuál es y pide la lista sin sucursal', async () => {
    const t = await montar({ sucursales: [PH] });
    expect(t.selector()).toBeNull();
    expect(t.fuente()).toBe('Pedidos de Padre Hidalgo.');
    expect(t.api.campo).toHaveBeenCalledWith(null);
    expect(t.tarjetas()).toEqual(['ABARROTES UNO']);
  });

  it('con varias y sin elegir: pide la sucursal y no muestra pedidos de ninguna', async () => {
    const t = await montar({ sucursales: [PH, MM] });
    expect(t.selector()).not.toBeNull();
    expect(t.texto(t.el.querySelector('label[for="pl-suc"]'))).toBe('Sucursal a la que das servicio');
    expect(t.texto()).toContain('Elige la sucursal a la que vas a dar servicio.');
    expect(t.tarjetas()).toEqual([]);
    expect(t.el.querySelector('.pl-bar')).toBeNull();
  });

  it('al elegir: pide la lista de ésa, la recuerda en el teléfono y la nombra', async () => {
    const t = await montar({ sucursales: [PH, MM], campo: (s) => of(respuesta(s === '07' ? [pedido('7', 'TIENDA MORELIA')] : [pedido('1', 'ABARROTES UNO')])) });
    t.elegir('07');
    expect(t.api.campo).toHaveBeenLastCalledWith('07');
    expect(localStorage.getItem(SUCURSAL_GUARDADA)).toBe('07');
    expect(t.fuente()).toBe('Pedidos de Morelia Madero.');
    expect(t.tarjetas()).toEqual(['TIENDA MORELIA']);
  });

  it('mientras llega la lista de la sucursal nueva no se ve la de la anterior, ni lo que había elegido', async () => {
    const nueva = new Subject<PresaleFieldResponse>();
    const t = await montar({ sucursales: [PH, MM], guardada: '01', campo: (s) => (s === '07' ? nueva : of(respuesta([pedido('1', 'ABARROTES UNO')]))) });
    expect(t.tarjetas()).toEqual(['ABARROTES UNO']);
    (t.el.querySelector('label.pl-card input') as HTMLInputElement).click();
    t.fix.detectChanges();
    expect(t.el.querySelector('.pl-bar')).not.toBeNull();
    t.elegir('07');
    expect(t.tarjetas()).toEqual([]);
    expect(t.el.querySelector('.pl-skel')).not.toBeNull();
    expect(t.el.querySelector('.pl-bar')).toBeNull();
    nueva.next(respuesta([pedido('7', 'TIENDA MORELIA')]));
    t.fix.detectChanges();
    expect(t.tarjetas()).toEqual(['TIENDA MORELIA']);
  });

  it('sin haber elegido nunca, se le propone la de su ficha: la lista sale de ésa y el selector la muestra', async () => {
    const t = await montar({ sucursales: [PH, MM], ficha: '01' });
    expect(t.api.campo).toHaveBeenCalledTimes(1);
    expect(t.api.campo).toHaveBeenCalledWith('01');
    // Lo que se lee en el selector, no sólo su modelo.
    expect(t.texto(t.selector().nativeElement)).toContain('Padre Hidalgo');
    expect(t.fuente()).toBe('Pedidos de Padre Hidalgo.');
    expect(t.tarjetas()).toEqual(['ABARROTES UNO']);
    // Proponerla no es elegirla: no se guarda en el teléfono.
    expect(localStorage.getItem(SUCURSAL_GUARDADA)).toBeNull();
  });

  it('lo que eligió gana a su ficha; una ficha fuera de su alcance (el CEDIS) no se propone', async () => {
    const t = await montar({ sucursales: [PH, MM], ficha: '01', guardada: '07' });
    expect(t.api.campo).toHaveBeenCalledWith('07');
    TestBed.resetTestingModule();
    localStorage.clear();
    const u = await montar({ sucursales: [PH, MM], ficha: '00' });
    expect(u.api.campo).toHaveBeenCalledWith(null);
    expect(u.texto()).toContain('Elige la sucursal a la que vas a dar servicio.');
  });

  it('si la ficha no se puede leer, no se pierde lo demás: se pide elegir', async () => {
    const t = await montar({ sucursales: [PH, MM], ficha: 'falla' });
    expect(t.selector()).not.toBeNull();
    expect(t.api.campo).toHaveBeenCalledWith(null);
    expect(t.texto()).toContain('Elige la sucursal a la que vas a dar servicio.');
  });

  it('la sucursal recordada se usa desde la primera lista; una que ya no le toca, no', async () => {
    const t = await montar({ sucursales: [PH, MM], guardada: '07' });
    expect(t.api.campo).toHaveBeenCalledTimes(1);
    expect(t.api.campo).toHaveBeenCalledWith('07');
    TestBed.resetTestingModule();
    localStorage.clear();
    const u = await montar({ sucursales: [PH, MM], guardada: '05' });
    expect(u.api.campo).toHaveBeenCalledWith(null);
    expect(u.texto()).toContain('Elige la sucursal a la que vas a dar servicio.');
  });

  it('llevar manda la sucursal elegida: la lista que regresa sigue siendo de ésa', async () => {
    const t = await montar({ sucursales: [PH, MM], guardada: '07', campo: () => of(respuesta([pedido('7', 'TIENDA MORELIA')])) });
    (t.el.querySelector('label.pl-card input') as HTMLInputElement).click();
    t.fix.detectChanges();
    (t.el.querySelector('.pl-bar .pl-go') as HTMLButtonElement).click();
    expect(t.api.cargar).toHaveBeenCalledWith(['7'], '07');
  });

  it('el vendedor que reparte ve sólo lo suyo: sin selector aunque su alcance tenga varias', async () => {
    const t = await montar({ sucursales: [PH, MM], campo: () => of(respuesta([pedido('1', 'MI CLIENTE')], 'propios')) });
    expect(t.selector()).toBeNull();
    expect(t.fuente()).toBe('Pedidos que tú levantaste.');
    expect(t.tarjetas()).toEqual(['MI CLIENTE']);
  });

  it('si no se pueden leer sus sucursales, la lista sale como antes (el servidor la recorta a su alcance)', async () => {
    const t = await montar({ sucursales: 'falla' });
    expect(t.selector()).toBeNull();
    expect(t.fuente()).toBe('Pedidos de las sucursales que te tocan.');
    expect(t.api.campo).toHaveBeenCalledWith(null);
    expect(t.tarjetas()).toEqual(['ABARROTES UNO']);
  });

  it('sin ninguna sucursal asignada lo dice, en vez de una lista vacía sin explicación', async () => {
    const t = await montar({ sucursales: [], campo: () => of(respuesta([])) });
    expect(t.fuente()).toBe('No tienes sucursal asignada: pide en oficina que te la asignen.');
  });

  it('la guía nombra su sucursal, nunca el número', async () => {
    const guia = { id: 'g1', folio: 'GDC-2026-00011', sales_route: '1V001', branch: '01', status: 'abierta', total: 100, orders: [], liquidation: null };
    const t = await montar({ sucursales: [PH], campo: () => of(respuesta([], 'sucursal', [guia])) });
    const cabeza = t.texto(t.el.querySelector('.pl-guia-h'));
    expect(cabeza).toContain('Padre Hidalgo');
    expect(cabeza).not.toMatch(/·\s*01\b/);
  });
});
