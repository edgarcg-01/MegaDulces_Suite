import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  PRODUCT_PRICE_MONEY, type ProductPriceChangeDetailDto, type ProductPriceChangePlanDto, type ProductPriceFieldPlanDto,
  type ProductPriceStateDto, type ProposeProductPriceChangeDto,
} from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CambiosPrecioService } from '../cambios-precio.service';
import { ComprasCambiosPrecioComponent } from './compras-cambios-precio.component';
import { ComprasCambioPrecioNuevoComponent } from './compras-cambio-precio-nuevo.component';

/** `[CPK.1.7.5]` Proponer y capturar un precio por volumen, montado. Datos inventados (repo público). */

const ESTADO: ProductPriceStateDto = {
  product_code: 'P1', description: 'Producto de prueba', money: PRODUCT_PRICE_MONEY,
  read_at: { kdii: null, kdpv_prov_prod: null, kdpv_prod_util: null }, missing_servers: [], mismatched_fields: [], active_change: null, supplier_names: {},
  servers: ['00', '01'].map((server) => ({
    server, description: 'Producto de prueba', supplier_code: 'PR1', units: ['PZA', 'CJA', null], factors: ['1', '12', null], costs: ['2.50', '30', null],
    markups: ['10', '8', null], prices: ['2.75', '32.40', null], iva: '-16', ieps: '-8', supplier_rows: [],
    tiers: [{ unit: 'PZA', level: '1', from: '3', to: '9999', markup: '5.0000', price: '2.63' }],
  })),
};
const campos = (server: string, extra: object = {}): ProductPriceFieldPlanDto[] =>
  ([['c4', '3', '3'], ['c5', '9999', '999999'], ['c6', '5', '4.0000'], ['c7', '2.63', '2.60']] as const)
    .map(([field, old_value, new_value]) => ({ server, table: 'kdpv_prod_util', row_key: 'PZA|0', field, old_value, new_value, ...extra }));
const VOLUMEN = {
  scales: [{ unit: 'PZA', removed: 1, levels: [{ from: '3', to: '999999', markup: '4', price: '2.60' }] }],
  published: [{ unit: 'PZA', base_unit: 'PZA', before: null, after: { min_qty: 3, price: '2.6000' }, why_not_after: null }],
};
const PLAN: ProductPriceChangePlanDto = {
  product_code: 'P1', kind: 'volume', money: PRODUCT_PRICE_MONEY, missing_servers: [], mismatched_fields: [], fields_total: 8,
  servers: ['00', '01'].map((s) => ({ server: s, fields: campos(s), blockers: [], notices: ['pieza, 3 en adelante: el precio queda bajo el costo'] })),
  can_propose: false, why_not: ['falta el motivo'], applies_without_second_signature: false, volume: VOLUMEN,
};
const DETALLE = (o: Partial<ProductPriceChangeDetailDto> = {}): ProductPriceChangeDetailDto => ({
  id: 'c1', folio: 'CPK-1', product_code: 'P1', description: 'Producto de prueba', kind: 'volume', branch: null, status: 'approved', reason: 'Lista nueva',
  proposed_by: 'Persona A', proposed_at: '2026-12-20T16:00:00.000Z', decided_by: 'Persona B', decided_at: '2026-12-20T17:00:00.000Z', fields_total: 8,
  proposed_by_me: false, money: PRODUCT_PRICE_MONEY, proposed: {}, evidence_url: null, evidence_view_url: null, units: ['PZA', 'CJA', null], iva: '-16',
  ieps: '-8', supplier_names: {}, decision_note: null, planner_version: 'prueba', servers: PLAN.servers, history: [], history_complete: true,
  captured_at: null, match: null, volume: VOLUMEN, ...o,
});

function preparar(detalle = DETALLE(), plan = PLAN, params: Record<string, string> = {}) {
  const svc = {
    lista: vi.fn(() => of({ items: [], total: 0, by_status: { proposed: 0, approved: 0, rejected: 0, cancelled: 0, expired: 0, captured: 0 } })),
    detalle: vi.fn(() => of(detalle)), estado: vi.fn(() => of(ESTADO)), vistaPrevia: vi.fn<(d: ProposeProductPriceChangeDto) => ReturnType<typeof of<typeof PLAN>>>(() => of(plan)),
    proponer: vi.fn(() => of({ id: 'c1', folio: 'CPK-1', status: 'proposed', outcome: 'done', message: '' })),
    subirEvidencia: vi.fn(), aprobar: vi.fn(), rechazar: vi.fn(), cancelar: vi.fn(),
  };
  const permisos = [Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR];
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]), provideLocationMocks(),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(params) } } },
      { provide: CambiosPrecioService, useValue: svc },
      { provide: AuthService, useValue: { user: signal({ sub: 'U-YO', permissions: Object.fromEntries(permisos.map((k) => [k, true])) }) } },
      { provide: PermissionsService, useValue: { isAdmin: () => false } },
    ],
  });
  return svc;
}
const asentar = async <T>(fix: ComponentFixture<T>) => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
const el = (fix: ComponentFixture<unknown>, sel: string) => (fix.nativeElement as HTMLElement).querySelector<HTMLElement>(sel);
const texto = (fix: ComponentFixture<unknown>, sel: string) => (el(fix, sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
const teclear = (fix: ComponentFixture<unknown>, sel: string, v: string) => {
  const i = el(fix, sel) as HTMLInputElement;
  i.value = v; i.dispatchEvent(new Event('input')); fix.detectChanges();
};

describe('[CPK.1.7.5] la captura', () => {
  afterEach(() => vi.useRealTimers());
  async function montar(plan = PLAN, params: Record<string, string> = { sku: 'P1', cambia: 'volumen' }) {
    const svc = preparar(DETALLE(), plan, params);
    const fix = TestBed.createComponent(ComprasCambioPrecioNuevoComponent);
    await asentar(fix); await asentar(fix);
    vi.useFakeTimers();
    return { fix, svc, plazo: () => { fix.detectChanges(); vi.advanceTimersByTime(500); fix.detectChanges(); } };
  }

  it('abre en «Precio por volumen» con la escala de hoy; sin tocar nada no pide plan ni deja proponer', async () => {
    const { fix, svc, plazo } = await montar();
    plazo();
    expect((el(fix, '#cpv-d0') as HTMLInputElement).value).toBe('3');
    expect((el(fix, '#cpv-m0') as HTMLInputElement).value).toBe('5');
    expect(svc.vistaPrevia).not.toHaveBeenCalled();
    expect(fix.componentInstance.hasUnsavedChanges()).toBe(false);
    expect(texto(fix, '.cpn-pie')).toContain('Falta capturar el cambio.');
  });

  it('al teclear el markup pide el plan, llena el precio y dice qué queda en el catálogo; se propone con su motivo', async () => {
    const { fix, svc, plazo } = await montar();
    teclear(fix, '#cpv-m0', '4');
    expect(fix.componentInstance.hasUnsavedChanges()).toBe(true);
    plazo(); await vi.advanceTimersByTimeAsync(1); fix.detectChanges();
    expect(svc.vistaPrevia.mock.calls[0][0]).toMatchObject({ kind: 'volume', tiers: [{ unit: 'PZA', levels: [{ from: '3', to: null, markup: '4' }] }] });
    expect(fix.componentInstance.lasQueCambian().map((r) => [r.antes, r.despues])).toEqual([['3 en adelante · 5 % · $2.63', '3 en adelante · 4 % · $2.60']]);
    expect((el(fix, '#cpv-p0') as HTMLInputElement).value).toBe('2.60');
    expect(texto(fix, '#cpn-publicado')).toBe('Pieza: $2.60 por pieza desde 3 piezas (antes no aparecía)');
    expect(texto(fix, '#cpn-motivo-cuenta')).toBe('0 de 80'); // ⛔ Kepler no guarda este motivo
    expect(texto(fix, '.surf-page')).toContain('En todas las sucursales: pieza, 3 en adelante: el precio queda bajo el costo');
    fix.componentInstance.motivo.set('Lista nueva');
    fix.detectChanges();
    fix.componentInstance.proponer();
    expect(svc.proponer).toHaveBeenCalledWith(expect.objectContaining({ kind: 'volume', reason: 'Lista nueva' }));
  });

  it('un nivel nuevo sin llenar dice qué falta; «Dejar como hoy» lo regresa y ya no hay nada sin guardar', async () => {
    const { fix, svc, plazo } = await montar();
    const boton = (t: string) => [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement;
    boton('Agregar nivel').click(); plazo();
    expect(texto(fix, '.cpn-pie')).toContain('Falta completar un nivel de pieza.');
    expect(svc.vistaPrevia).not.toHaveBeenCalled();
    boton('Dejar como hoy').click(); fix.detectChanges();
    expect(fix.componentInstance.hasUnsavedChanges()).toBe(false);
    expect(el(fix, '#cpv-d1')).toBeNull();
  });

  it('⛔ si a otro cambio lo frena un precio por volumen, ofrece corregirlo ahí mismo', async () => {
    const { fix, plazo } = await montar({ ...PLAN, kind: 'markup', volume: null, why_not: ['un precio por volumen no sale de su costo y su markup'] }, { sku: 'P1' });
    fix.componentInstance.cambiarTipo('markup');
    fix.componentInstance.poner(fix.componentInstance.markups, 0, '12');
    plazo();
    el(fix, '#cpn-a-volumen')?.click(); fix.detectChanges();
    expect(fix.componentInstance.kind()).toBe('volume');
    expect(el(fix, '#cpn-a-volumen')).toBeNull();
  });
});

describe('[CPK.1.7.5] el detalle', () => {
  async function abrir(d: ProductPriceChangeDetailDto) {
    preparar(d);
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix); fix.componentInstance.abrir('c1'); await asentar(fix);
    return fix;
  }

  it('aprobado: la escala como se teclea, con cuatro decimales, y que el porcentaje se vuelve a teclear', async () => {
    const fix = await abrir(DETALLE());
    const t = texto(fix, '#cpc-teclear');
    expect(t).toContain('Teclea el porcentaje en cada renglón, aunque no cambie');
    expect(t).toContain('se quita 1 nivel: deja sólo éstos');
    expect([...(el(fix, '#cpc-teclear')?.querySelectorAll('dd') ?? [])].map((x) => x.textContent?.trim())).toEqual(['3', '999999', '4.0000', '$2.60']);
    expect(texto(fix, '#cpc-avisos')).toContain('el precio queda bajo el costo');
  });

  it('[control] por aprobar todavía no se captura: no dice cómo teclearlo, pero sí qué queda a la vista', async () => {
    const fix = await abrir(DETALLE({ status: 'proposed', decided_at: null }));
    expect(el(fix, '#cpc-teclear')).toBeNull();
    expect(texto(fix, '#cpc-publicado')).toContain('Pieza: $2.60 por pieza desde 3 piezas');
  });

  it('a medias en Kepler: dice dónde está incompleto; al cancelar, que Kepler no se regresa', async () => {
    const fix = await abrir(DETALLE({ servers: [
      { server: '00', blockers: [], notices: [], fields: campos('00', { result: 'equal', observed_value: '3' }) },
      { server: '01', blockers: [], notices: [], fields: campos('01', { result: 'different', observed_value: null }) },
    ] }));
    expect(texto(fix, '#cpc-avance')).toMatch(/incompleto en .+ vuelve a guardar todos los niveles/);
    fix.componentInstance.pedirNota('cancelar'); fix.detectChanges();
    expect(texto(fix, '#cpc-no-regresa')).toBe('Lo que ya se guardó en Kepler no se regresa al cancelar.');
  });
});
