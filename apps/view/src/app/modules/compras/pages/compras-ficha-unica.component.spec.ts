import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import {
  PRODUCT_PRICE_MONEY, type ProductPriceChangeDetailDto, type ProductPriceChangePlanDto, type ProductPriceChangeSummaryDto, type ProductPriceSheetDto,
  type ProductPriceStateDto, type ProposeProductPriceChangeDto,
} from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CambiosPrecioService } from '../cambios-precio.service';
import { ComprasCambiosPrecioComponent } from './compras-cambios-precio.component';
import { ComprasCambioPrecioNuevoComponent } from './compras-cambio-precio-nuevo.component';

/** `[CPK.1.8.5]` La ficha única montada: proponer, decidir y capturar. Ejemplo de §4.18; datos inventados (repo público). */

const ESTADO: ProductPriceStateDto = {
  product_code: 'P1', description: 'Producto de prueba', money: PRODUCT_PRICE_MONEY,
  read_at: { kdii: null, kdpv_prov_prod: null, kdpv_prod_util: null }, missing_servers: [], mismatched_fields: [], active_change: null, supplier_names: {},
  servers: ['00', '01'].map((server) => ({
    server, description: 'Producto de prueba', supplier_code: 'PR1', units: ['PZA', 'CJA', null], factors: ['1', '24', null], costs: ['40', '960', null],
    markups: ['21', '15', null], prices: ['48.40', '1104', null], iva: '0', ieps: '0', supplier_rows: [],
    tiers: [{ unit: 'PZA', level: '0', from: '3', to: '999999', markup: '15', price: '46.00' }],
  })),
};
const SHEET: ProductPriceSheetDto = {
  rule: { mode: '50_arriba', cap_pct: '2.000' },
  units: [{ unit: 'PZA', today: { markup: '21.0000', price: '48.40' },
    normal: { origin: 'suggested', base_markup: '18.0000', exact_price: '47.20', markup: '18.7500', price: '47.50', not_rounded: null, suggested_price: null },
    levels: [{ origin: 'suggested', base_markup: '12.0000', exact_price: '44.80', markup: '12.5000', price: '45.00', not_rounded: null, suggested_price: null, from: '3', to: null, today: { markup: '15', price: '46.00' } }] }],
  also_changes: [], capture_order: [{ what: 'levels', unit: 'PZA' }, { what: 'sheet', unit: null }],
};
const VOLUMEN = { scales: [{ unit: 'PZA', removed: 0, levels: [{ from: '3', to: '999999', markup: '12.5000', price: '45.00' }] }], published: [] };
const SERVERS = ['00', '01'].map((server) => ({ server, blockers: [], notices: ['caja: sale a $46.00 por pieza'],
  fields: [{ server, table: 'kdii' as const, row_key: '', field: 'c90', old_value: '48.40', new_value: '47.50' }] }));
const PLAN: ProductPriceChangePlanDto = {
  product_code: 'P1', kind: 'price_sheet', money: PRODUCT_PRICE_MONEY, missing_servers: [], mismatched_fields: [], fields_total: 2, servers: SERVERS,
  can_propose: false, why_not: ['falta el motivo'], applies_without_second_signature: false, volume: VOLUMEN, sheet: SHEET, fingerprint: 'huella-1',
};
const DETALLE = (o: Partial<ProductPriceChangeDetailDto> = {}): ProductPriceChangeDetailDto => ({
  id: 'c1', folio: 'CPK-1', product_code: 'P1', description: 'Producto de prueba', kind: 'price_sheet', branch: null, status: 'proposed', reason: 'Lista nueva',
  proposed_by: 'Persona A', proposed_at: '2026-12-20T16:00:00.000Z', decided_by: null, decided_at: null, fields_total: 2, proposed_by_me: false,
  money: PRODUCT_PRICE_MONEY, proposed: {}, evidence_url: null, evidence_view_url: null, units: ['PZA', 'CJA', null], iva: '0', ieps: '0', supplier_names: {},
  decision_note: null, planner_version: 'prueba', servers: SERVERS, history: [], history_complete: true, captured_at: null, match: null, volume: VOLUMEN, sheet: SHEET, capture: null, ...o,
});

function preparar(detalle: ProductPriceChangeDetailDto, params: Record<string, string>, items: ProductPriceChangeSummaryDto[] = []) {
  const svc = {
    lista: vi.fn(() => of({ items, total: items.length, by_status: { proposed: 0, approved: items.length, rejected: 0, cancelled: 0, expired: 0, captured: 0 } })),
    detalle: vi.fn(() => of(detalle)), estado: vi.fn(() => of(ESTADO)), vistaPrevia: vi.fn((_d: ProposeProductPriceChangeDto) => of(PLAN)),
    proponer: vi.fn(), subirEvidencia: vi.fn(), aprobar: vi.fn(), rechazar: vi.fn(), cancelar: vi.fn(),
  };
  const permisos = [Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR];
  TestBed.configureTestingModule({ providers: [
    provideRouter([]), provideLocationMocks(),
    { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(params) } } },
    { provide: CambiosPrecioService, useValue: svc },
    { provide: AuthService, useValue: { user: signal({ sub: 'U-YO', permissions: Object.fromEntries(permisos.map((k) => [k, true])) }) } },
    { provide: PermissionsService, useValue: { isAdmin: () => false } },
  ] });
  return svc;
}
const asentar = async <T>(fix: ComponentFixture<T>) => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
const el = (fix: ComponentFixture<unknown>, sel: string) => (fix.nativeElement as HTMLElement).querySelector<HTMLElement>(sel);
const campo = (fix: ComponentFixture<unknown>, id: string) => (fix.nativeElement as HTMLElement).querySelector(`[id="${id}"]`) as HTMLInputElement;
const texto = (fix: ComponentFixture<unknown>, sel: string) => (el(fix, sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
const pon = (fix: ComponentFixture<unknown>, id: string, v: string) => { const i = campo(fix, id); i.dispatchEvent(new Event('focus')); i.value = v; i.dispatchEvent(new Event('input')); };
const salir = (fix: ComponentFixture<unknown>, id: string) => campo(fix, id).dispatchEvent(new Event('blur'));
const boton = (fix: ComponentFixture<unknown>, t: string) => [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement;
const NORMAL = 'cfu-m-PZA-normal';

describe('[CPK.1.8.5] proponer markup y precios', () => {
  afterEach(() => vi.useRealTimers());
  async function montar(params: Record<string, string> = { sku: 'P1', cambia: 'precio' }) {
    const svc = preparar(DETALLE(), params);
    const fix = TestBed.createComponent(ComprasCambioPrecioNuevoComponent);
    await asentar(fix); await asentar(fix);
    vi.useFakeTimers();
    const pausa = async () => { fix.detectChanges(); vi.advanceTimersByTime(500); await vi.advanceTimersByTimeAsync(1); fix.detectChanges(); await vi.advanceTimersByTimeAsync(1); fix.detectChanges(); };
    return { fix, svc, c: fix.componentInstance, pausa };
  }

  it('son tres opciones; la liga vieja de «Precio por volumen» abre ésta; hoy viene puesto y sin tocar no pide nada', async () => {
    const { fix, svc, c, pausa } = await montar({ sku: 'P1', cambia: 'volumen' });
    await pausa();
    expect(c.tipos.map((t) => t.label)).toEqual(['Costo del proveedor', 'Costo de una sucursal', 'Markup y precios']);
    expect(c.kind()).toBe('price_sheet');
    expect([campo(fix, NORMAL).value, campo(fix, 'cfu-p-PZA-normal').value, campo(fix, 'cfu-d0').value]).toEqual(['21', '48.40', '3']);
    expect(svc.vistaPrevia).not.toHaveBeenCalled();
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('⛔ se teclea 18: mientras se escribe se ve 18; al salir, el markup que queda y la línea que lo dice', async () => {
    const { fix, svc, pausa } = await montar();
    pon(fix, NORMAL, '18'); await pausa();
    expect(svc.vistaPrevia.mock.calls[0][0]).toMatchObject({ kind: 'price_sheet', sheet: [{ unit: 'PZA', markup: '18' }] });
    expect(campo(fix, NORMAL).value).toBe('18');
    salir(fix, NORMAL); await pausa();
    expect([campo(fix, NORMAL).value, campo(fix, 'cfu-p-PZA-normal').value, campo(fix, 'cfu-p-PZA-n0').value]).toEqual(['18.75', '47.50', '45.00']);
    expect(texto(fix, '.cfu-linea')).toBe('Tecleaste 18 %. Con el precio en $47.50 queda en 18.75 %.');
    expect(texto(fix, '.surf-page')).toContain('En todas las sucursales: caja: sale a $46.00 por pieza');
    // Las casillas de Kepler, a un clic.
    expect(texto(fix, '.surf-page')).not.toContain('Precio · pieza');
    el(fix, '#cpn-detalle')?.click(); fix.detectChanges();
    expect(texto(fix, '.surf-page')).toContain('Precio · pieza');
  });

  it('⛔ dos campos tecleados sin que la pantalla se redibuje entre ellos: no se pierde el primero', async () => {
    const { fix, c } = await montar();
    pon(fix, 'cfu-d0', '6'); pon(fix, 'cfu-m-PZA-n0', '10');
    expect(c.hojas()[0].niveles[0]).toMatchObject({ desde: '6', tecleado: { campo: 'markup', valor: '10' } });
  });

  it('«Volver» quita lo puesto a mano; vaciar el campo también; «Dejar como hoy» regresa la unidad entera', async () => {
    const { fix, c, pausa } = await montar();
    pon(fix, 'cfu-p-PZA-n0', '44'); await pausa();
    expect(c.hojas()[0].niveles[0].tecleado).toEqual({ campo: 'precio', valor: '44' });
    boton(fix, 'Volver').click(); fix.detectChanges();
    expect(c.hojas()[0].niveles[0].tecleado).toBeNull();
    pon(fix, NORMAL, '18'); pon(fix, NORMAL, ''); fix.detectChanges();
    expect(c.hojas()[0].normal).toBeNull();
    boton(fix, 'Agregar nivel').click(); fix.detectChanges();
    expect(c.porQueNoBoton()).toBe('Falta completar un nivel de pieza.');
    boton(fix, 'Dejar como hoy').click(); fix.detectChanges();
    expect(c.hasUnsavedChanges()).toBe(false);
  });

  it('teclear un precio reemplaza al redondeo: al vaciarlo la unidad queda como hoy', async () => {
    const { fix, c } = await montar();
    el(fix, '#cpn-redondear')?.click(); fix.detectChanges();
    expect(c.hojas()[0].redondear).toBe(true);
    pon(fix, NORMAL, '18'); pon(fix, NORMAL, ''); fix.detectChanges();
    expect(c.hojas()[0]).toMatchObject({ normal: null, redondear: false });
  });

  it('⛔ no deja quitar el último nivel de una unidad que hoy los tiene; el nivel nuevo toma el foco', async () => {
    const { fix, c } = await montar();
    const quitar = () => [...fix.nativeElement.querySelectorAll('button[aria-label^="Quitar nivel"]')] as HTMLButtonElement[];
    while (c.hojas()[0].niveles.length > 1) { quitar()[0].click(); fix.detectChanges(); }
    expect(quitar()).toHaveLength(0);
    document.body.appendChild(fix.nativeElement);
    boton(fix, 'Agregar nivel').click(); fix.detectChanges(); await fix.whenStable();
    expect(document.activeElement?.id).toBe('cfu-d' + c.hojas()[0].niveles.at(-1)?.clave);
    expect(quitar()).toHaveLength(2);
  });

  it('⛔ si a un costo lo frena un precio por volumen, ofrece corregir los precios ahí mismo', async () => {
    const { fix, svc, c, pausa } = await montar({ sku: 'P1' });
    svc.vistaPrevia.mockReturnValue(of({ ...PLAN, kind: 'supplier_cost', sheet: null, volume: null, why_not: ['un precio por volumen no sale de su costo y su markup'] } as typeof PLAN));
    c.cambiarTipo('supplier_cost'); fix.detectChanges();
    pon(fix, 'cpn-costo', '1000'); await pausa();
    el(fix, '#cpn-a-volumen')?.click(); fix.detectChanges();
    expect(c.kind()).toBe('price_sheet');
    expect(el(fix, '#cpn-a-volumen')).toBeNull();
  });

  it('«Redondear precios» pide todas las unidades, y respeta el precio que ya se tecleó', async () => {
    const { fix, svc, pausa } = await montar();
    pon(fix, NORMAL, '18'); el(fix, '#cpn-redondear')?.click(); await pausa();
    expect(svc.vistaPrevia.mock.calls[0][0].sheet).toEqual([{ unit: 'PZA', markup: '18' }, { unit: 'CJA', round: true }]);
    expect(el(fix, '#cpn-apagado')).toBeNull();
    svc.vistaPrevia.mockReturnValue(of({ ...PLAN, sheet: { ...SHEET, rule: null } }));
    pon(fix, NORMAL, '19'); await pausa();
    expect(texto(fix, '#cpn-apagado')).toBe('El redondeo está apagado: los precios quedan como están.');
  });

  it('⛔ propone con la huella de lo que se vio; si los precios cambiaron, los pide otra vez y no pierde lo tecleado', async () => {
    const { fix, svc, c, pausa } = await montar();
    pon(fix, NORMAL, '18'); c.motivo.set('Baja de markup'); await pausa();
    expect(c.sePuede()).toBe(true);
    svc.vistaPrevia.mockReturnValue(of({ ...PLAN, fingerprint: 'huella-2' }));
    svc.proponer.mockReturnValueOnce(throwError(() => ({ status: 409, error: { code: 'VISTA_PREVIA_VIEJA', message: 'Los precios cambiaron' } })));
    c.proponer(); await pausa();
    expect(svc.proponer.mock.calls[0][0]).toMatchObject({ kind: 'price_sheet', fingerprint: 'huella-1', reason: 'Baja de markup' });
    expect(svc.vistaPrevia).toHaveBeenCalledTimes(2);
    expect(c.hojas()[0].normal?.valor).toBe('18');
    svc.proponer.mockReturnValue(of({ id: 'c1', folio: 'CPK-1', status: 'proposed', outcome: 'done', message: '' }));
    c.proponer();
    expect(svc.proponer.mock.calls[1][0].fingerprint).toBe('huella-2');
  });

  it('⛔ si Kepler cambió, la columna «Hoy» también se lee otra vez; si no se puede leer, se recalcula', async () => {
    const { fix, svc, c, pausa } = await montar();
    pon(fix, NORMAL, '18'); c.motivo.set('Baja de markup'); await pausa();
    const viejo = () => throwError(() => ({ status: 409, error: { code: 'VISTA_PREVIA_VIEJA', message: 'Los precios cambiaron' } }));
    svc.estado.mockReturnValueOnce(of({ ...ESTADO, servers: ESTADO.servers.map((s) => ({ ...s, markups: ['24', '15', null] as typeof s.markups, prices: ['49.60', '1104', null] as typeof s.prices })) }));
    svc.proponer.mockReturnValueOnce(viejo());
    c.proponer(); await pausa();
    expect(texto(fix, '.cfu')).toContain('$49.60');
    expect(texto(fix, '.cfu')).not.toContain('$48.40');
    expect([c.deHoy()[0].hoy.markup, c.estado()?.servers[0].markups[0]]).toEqual(['24', '24']);
    expect(c.hojas()[0].normal?.valor).toBe('18');
    svc.estado.mockReturnValueOnce(throwError(() => ({ status: 500 })));
    svc.proponer.mockReturnValueOnce(viejo());
    c.proponer(); await pausa();
    expect(svc.vistaPrevia).toHaveBeenCalledTimes(3);
    expect(c.sePuede()).toBe(true);
  });
});

describe('[CPK.1.8.5] decidir y capturar', () => {
  async function abrir(d: ProductPriceChangeDetailDto) {
    preparar(d, {});
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix); fix.componentInstance.abrir('c1'); await asentar(fix);
    return fix;
  }

  it('⛔ si en Kepler quedó otro precio en un nivel, lo dice con el precio que quedó', async () => {
    const f = (field: string, new_value: string, observed_value: string) =>
      ({ server: '00', table: 'kdpv_prod_util' as const, row_key: 'PZA|0', field, old_value: '1', new_value, observed_value, result: Number(new_value) === Number(observed_value) ? 'equal' as const : 'different' as const });
    const servers = [{ server: '00', blockers: [], notices: [], fields: [f('c4', '3', '3'), f('c5', '999999', '999999'), f('c6', '12.5', '12.5'), f('c7', '45.00', '0')] }];
    const fix = await abrir(DETALLE({ status: 'captured', match: 'mismatch', servers }));
    expect(texto(fix, '#cpc-otro-precio')).toContain('En Kepler quedó otro precio: pieza, $0.00 en lugar de $45.00');
  });

  it('quien aprueba ve la misma tabla con los avisos antes, sin campos y sin casillas; no hay pasos hasta aprobar', async () => {
    const fix = await abrir(DETALLE());
    const tabla = el(fix, 'app-compras-ficha-precios') as HTMLElement, avisos = el(fix, '#cpc-avisos') as HTMLElement;
    expect(tabla.textContent).toContain('$47.50');
    expect(tabla.querySelector('input')).toBeNull();
    expect(avisos.compareDocumentPosition(tabla) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(texto(fix, '.cpc-peek')).not.toContain('Precio · pieza');
    el(fix, '#cpc-detalle')?.click(); fix.detectChanges();
    expect(texto(fix, '.cpc-peek')).toContain('Precio · pieza');
    expect(el(fix, '#cpc-pasos')).toBeNull();
  });

  it('⛔ aprobado: los pasos en orden, con la espera sólo mientras el primero no está en todas', async () => {
    const paso = (a: 'seen' | 'missing', b: 'seen' | 'missing') => ({ dearer: [], steps: [
      { what: 'levels' as const, unit: 'PZA', servers: [{ server: '00', state: a }, { server: '01', state: 'seen' as const }] },
      { what: 'sheet' as const, unit: null, servers: [{ server: '00', state: b }, { server: '01', state: b }] }] });
    let fix = await abrir(DETALLE({ status: 'approved', capture: paso('missing', 'missing') }));
    expect([...(fix.nativeElement as HTMLElement).querySelectorAll('#cpc-pasos h3')].map((x) => x.textContent?.trim())).toEqual(['Precio por volumen · pieza', 'Ficha del producto']);
    expect(texto(fix, '#cpc-pasos')).toContain('Antes de seguir, espera a verlo en las 2.');
    expect(el(fix, '#cpc-teclear')).toBeNull(); // la lista del tipo viejo no se repite
    fix.componentInstance.pedirNota('cancelar'); fix.detectChanges();
    expect(texto(fix, '#cpc-no-regresa')).toContain('no se regresa');
    TestBed.resetTestingModule();
    fix = await abrir(DETALLE({ status: 'approved', capture: paso('seen', 'missing') }));
    expect(texto(fix, '#cpc-pasos')).toContain('Visto en las 2');
    expect(texto(fix, '#cpc-pasos')).not.toContain('Antes de seguir');
  });

  it('un costo ya visto en Kepler lleva a revisar los precios de ese producto', async () => {
    const fix = await abrir(DETALLE({ kind: 'supplier_cost', status: 'captured', sheet: null, volume: null }));
    expect(el(fix, '#cpc-a-precios')?.getAttribute('href')).toBe('/compras/catalogo/cambios/nuevo?sku=P1&cambia=precio');
  });

  it('la lista marca lo que lleva más de un día a medias', async () => {
    const fila = { ...DETALLE({ status: 'approved' }), half_captured_since: new Date(Date.now() - 3 * 86_400_000).toISOString() };
    preparar(DETALLE(), { estado: 'approved' }, [fila, { ...fila, id: 'c2', folio: 'CPK-2', half_captured_since: null }]);
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix);
    expect([...(fix.nativeElement as HTMLElement).querySelectorAll('.cpc-medias')].map((x) => x.textContent?.trim())).toEqual(['A medias en Kepler desde hace 3 días']);
  });
});
