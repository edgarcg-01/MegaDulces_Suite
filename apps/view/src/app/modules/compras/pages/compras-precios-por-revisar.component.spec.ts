import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { ProductPriceReviewItemDto, ProductPriceReviewListDto } from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import * as xlsx from '../../../shared/export/xlsx-export';
import { CambiosPrecioService } from '../cambios-precio.service';
import { ComprasCambioPrecioNuevoComponent } from './compras-cambio-precio-nuevo.component';
import { ComprasPreciosPorRevisarComponent } from './compras-precios-por-revisar.component';

vi.mock('../../../shared/export/xlsx-export', () => ({ exportXlsx: vi.fn().mockResolvedValue(undefined) }));

/**
 * `[CPK.1.9.5]` «Precios por revisar», montada. Lo que cuida: que diga el precio, su mínimo y dónde; que «Corregir» lleve el producto
 * puesto, sólo a quien propone; y que una regla apagada, una lectura atrasada o sin hora NUNCA se lean como «nada por revisar».
 * Los datos son inventados (repo público).
 */
const PROPONE = Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, APRUEBA = Permission.COMMERCIAL_PRICE_CHANGE_APROBAR;
const UNO = (p: Partial<ProductPriceReviewItemDto> = {}): ProductPriceReviewItemDto => ({
  product_code: 'P1', description: 'Producto uno', reasons: ['unit_gap'], sales_30d: '1000.10', unit: 'PZA', from: '6', price: '43.00', minimum: '44.22',
  larger_unit: 'CJA', price_by_larger: '44.00', prices_below: 2, servers: ['00', '01'], cost_seen_at: null, active_change: null, ...p,
});
const COSTO = UNO({ product_code: 'P2', description: 'Producto dos', reasons: ['new_cost'], sales_30d: '500.20', unit: null, from: null, price: null, minimum: null, larger_unit: null, price_by_larger: null, prices_below: 0, servers: [], cost_seen_at: new Date(Date.now() - 2 * 86400e3).toISOString() });
const LISTA = (items: ProductPriceReviewItemDto[], p: Partial<ProductPriceReviewListDto> = {}): ProductPriceReviewListDto => ({
  items, total: items.length, by_reason: { unit_gap: items.filter((i) => i.reasons.includes('unit_gap')).length, new_cost: items.filter((i) => i.reasons.includes('new_cost')).length },
  min_unit_gap_pct: '0.500', rounding_on: true, servers_total: 2, read_at: new Date().toISOString(), ...p,
});

describe('[CPK.1.9.5] precios por revisar', () => {
  async function montar(respuesta: unknown, permisos: Permission[] = [PROPONE], query: Record<string, string> = {}) {
    const svc = { porRevisar: vi.fn(() => respuesta) };
    TestBed.configureTestingModule({
      imports: [ComprasPreciosPorRevisarComponent],
      providers: [provideRouter([]), provideLocationMocks(), { provide: CambiosPrecioService, useValue: svc },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: AuthService, useValue: { user: signal({ sub: 'U', permissions: Object.fromEntries(permisos.map((k) => [k, true])) }) } },
        { provide: PermissionsService, useValue: { isAdmin: () => false } }],
    });
    const fix = TestBed.createComponent(ComprasPreciosPorRevisarComponent);
    const asentar = async () => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
    await asentar();
    const el = fix.nativeElement as HTMLElement;
    return { fix, svc, el, asentar, c: fix.componentInstance, texto: () => (el.textContent ?? '').replace(/\s+/g, ' '), filas: () => [...el.querySelectorAll('tbody tr')].map((t) => (t.textContent ?? '').replace(/\s+/g, ' ')) };
  }
  const ligas = (el: HTMLElement) => [...el.querySelectorAll('tbody a')].map((a) => a.getAttribute('href'));

  it('dice qué precio, cuánto debe costar, dónde y el total de la venta; primero lo que más se vende', async () => {
    const m = await montar(of(LISTA([COSTO, UNO()])));
    const [a, b] = m.filas();
    expect(a).toMatch(/Producto uno.*SKU P1.*Pieza desde 6.*Por caja sale a \$44\.00; debe costar 0\.5 % más · 1 precio más igual.*\$43\.00.*\$44\.22.*\$1\.22 más.*Las 2.*\$1,000\.10/);
    expect(b).toMatch(/Producto dos.*Costo nuevo.*El costo cambió hace 2 días.*Las 2.*\$500\.20/);
    expect(b).not.toContain('$0.00');
    expect(m.el.querySelector('tfoot')?.textContent).toMatch(/2 productos.*\$1,500\.30/);
  });

  it('en una sola sucursal la dice por nombre, y el precio normal no dice «desde»', async () => {
    const m = await montar(of(LISTA([UNO({ servers: ['01'], from: null, prices_below: 1 })])));
    expect(m.filas()[0]).toContain('Padre Hidalgo');
    expect(m.filas()[0]).not.toMatch(/desde|igual/);
  });

  it('«Corregir» lleva el producto puesto, sólo a quien propone; con un cambio en camino abre ése', async () => {
    const con = UNO({ product_code: 'P3', active_change: { id: 'c9', folio: 'CPK-9', status: 'approved' } });
    const m = await montar(of(LISTA([UNO(), con])));
    expect(ligas(m.el)).toEqual(['/compras/catalogo/cambios/nuevo?sku=P1&cambia=precio&sugerir=1', '/compras/catalogo/cambios?estado=approved&cambio=c9']);
    expect(m.texto()).toContain('1 más con un cambio en camino');
    expect(m.c.kpis()[0].value).toBe(1);
    TestBed.resetTestingModule();
    expect(ligas((await montar(of(LISTA([UNO(), con])), [APRUEBA])).el)).toEqual(['/compras/catalogo/cambios?estado=approved&cambio=c9']);
  });

  it('filtra por motivo y por producto, lo suma y lo deja en la dirección', async () => {
    const m = await montar(of(LISTA([UNO(), COSTO])));
    m.c.filtrar('new_cost'); await m.asentar();
    expect(m.filas()).toHaveLength(1);
    expect(m.texto()).toContain('1 de 2');
    expect(m.el.querySelector('tfoot')?.textContent).toMatch(/1 producto.*\$500\.20/);
    m.c.buscar('dos');
    expect(TestBed.inject(Location).path()).toMatch(/motivo=new_cost&q=dos/);
    TestBed.resetTestingModule();
    const otra = await montar(of(LISTA([UNO(), COSTO])), [PROPONE], { motivo: 'unit_gap', q: 'p1' });
    expect(otra.filas()).toHaveLength(1);
    expect(otra.filas()[0]).toContain('Producto uno');
  });

  it('⛔ una regla apagada no se lee como «nada por revisar»; con las dos encendidas y vacía, sí', async () => {
    expect((await montar(of(LISTA([])))).texto()).toContain('Nada por revisar');
    TestBed.resetTestingModule();
    const dos = (await montar(of(LISTA([], { min_unit_gap_pct: null, rounding_on: false })))).texto();
    expect(dos).toContain('La revisión de precios está apagada');
    expect(dos).not.toContain('Nada por revisar');
    TestBed.resetTestingModule();
    expect((await montar(of(LISTA([], { min_unit_gap_pct: null })))).texto()).toContain('Falta encender el mínimo entre unidades');
    TestBed.resetTestingModule();
    expect((await montar(of(LISTA([UNO()], { rounding_on: false })))).texto()).toContain('Falta encender el redondeo');
  });

  it('⛔ la lectura atrasada, sin hora o la lista topada se dicen; CONTROL: al día no avisa', async () => {
    expect((await montar(of(LISTA([UNO()])))).el.querySelectorAll('.ppr-aviso')).toHaveLength(0);
    TestBed.resetTestingModule();
    expect((await montar(of(LISTA([UNO()], { read_at: new Date(Date.now() - 5 * 3600e3).toISOString() })))).texto()).toContain('Los precios están atrasados: lo que ya corregiste en Kepler puede seguir aquí');
    TestBed.resetTestingModule();
    expect((await montar(of(LISTA([UNO()], { read_at: null })))).texto()).toContain('No se sabe de cuándo son estos precios');
    TestBed.resetTestingModule();
    expect((await montar(of(LISTA([UNO()], { total: 4000 })))).texto()).toContain('Se ven los 1 que más se venden de 4000');
  });

  it('si no se pudo leer, lo dice y se reintenta; mientras carga no dice que no hay nada', async () => {
    const s = new Subject();
    expect((await montar(s)).texto()).not.toContain('Nada por revisar');
    TestBed.resetTestingModule();
    const m = await montar(throwError(() => ({ status: 0 })));
    expect(m.texto()).toContain('No hubo respuesta del servidor');
    m.c.cargar();
    expect(m.svc.porRevisar).toHaveBeenCalledTimes(2);
  });

  it('exporta lo que se ve', async () => {
    const m = await montar(of(LISTA([UNO(), COSTO])));
    m.c.filtrar('unit_gap');
    await m.c.exportar();
    const [nombre, hojas] = vi.mocked(xlsx.exportXlsx).mock.calls.at(-1)!;
    expect(nombre).toBe('precios-por-revisar.xlsx');
    expect(hojas[0].rows.map((r) => r.product_code)).toEqual(['P1']);
    expect(hojas[0].cols.map((c) => c.get(hojas[0].rows[0]))).toEqual(['P1', 'Producto uno', 'Pieza desde 6', 'Por caja sale a $44.00; debe costar 0.5 % más · 1 precio más igual', 43, '44.22', 'Las 2', 1000.1, '']);
  });
});

/** «Corregir» abre la ficha con la sugerencia puesta (D27), y salir sin tocarla no pregunta: nadie tecleó nada. */
describe('[CPK.1.9.5] la propuesta que se abre desde la lista', () => {
  async function abrir(query: Record<string, string>) {
    const servidor = { server: '00', description: 'Producto', supplier_code: '', units: ['PZA', 'CJA', null], factors: ['1', '24', null], costs: ['40', '960', null], markups: ['21', '15', null], prices: ['48.40', '1104', null], iva: '0', ieps: '0', tiers: [], supplier_rows: [] };
    const svc = { estado: vi.fn((codigo: string) => of({ product_code: codigo, description: 'Producto', read_at: {}, servers: [servidor], missing_servers: [], mismatched_fields: [], active_change: null, supplier_names: {} })), vistaPrevia: vi.fn(() => new Subject()) };
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideLocationMocks(), { provide: CambiosPrecioService, useValue: svc },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      { provide: AuthService, useValue: { user: signal({ sub: 'U', permissions: { [PROPONE]: true } }) } }, { provide: PermissionsService, useValue: { isAdmin: () => false } }] });
    const fix = TestBed.createComponent(ComprasCambioPrecioNuevoComponent);
    fix.detectChanges(); await fix.whenStable(); fix.detectChanges();
    return { c: fix.componentInstance, el: fix.nativeElement as HTMLElement };
  }

  it('llega con las unidades por redondear y con el regreso a la lista; tocar algo ya cuenta como trabajo', async () => {
    const { c, el } = await abrir({ sku: 'P1', cambia: 'precio', sugerir: '1' });
    expect(c.hojas().map((u) => u.redondear)).toEqual([true, true]);
    expect(el.querySelector('header a')?.getAttribute('href')).toBe('/compras/catalogo/cambios/por-revisar');
    expect(c.hasUnsavedChanges()).toBe(false);
    c.hojas.update((us) => us.map((u, i) => (i ? u : { ...u, normal: { campo: 'precio' as const, valor: '50' } })));
    expect(c.hasUnsavedChanges()).toBe(true);
  });

  it('CONTROL: sin venir de la lista no sugiere nada; y el segundo producto tampoco', async () => {
    const solo = await abrir({ sku: 'P1', cambia: 'precio' });
    expect(solo.c.hojas().some((u) => u.redondear)).toBe(false);
    expect(solo.el.querySelector('header a')?.getAttribute('href')).toBe('/compras/catalogo/cambios');
    TestBed.resetTestingModule();
    const { c } = await abrir({ sku: 'P1', cambia: 'precio', sugerir: '1' });
    c.sku.set('P2'); c.buscar();
    expect(c.hojas().some((u) => u.redondear)).toBe(false);
  });
});
