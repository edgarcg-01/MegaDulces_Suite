import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  PRODUCT_PRICE_MONEY,
  type ProductPriceChangeDetailDto,
  type ProductPriceChangePlanDto,
  type ProductPriceServerStateDto,
  type ProductPriceSheetDto,
  type ProductPriceUnitGapDto,
  type ProposeProductPriceChangeDto,
} from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CambiosPrecioService } from '../cambios-precio.service';
import { ComprasCambiosPrecioComponent } from './compras-cambios-precio.component';
import { ComprasCambioPrecioNuevoComponent } from './compras-cambio-precio-nuevo.component';

/**
 * `[CPK.1.9.4]` Que suelto no salga más barato que por caja, en las dos pantallas montadas. La cuenta del ejemplo, a mano:
 * la caja de 24 a $1,104.00 sale a $46.00 por pieza; con 0.5 % la pieza cuesta al menos $46.23, y redondeada, $46.50.
 * Datos inventados (repo público).
 */
const AVISO = 'Con este costo la pieza quedaría más barata que por caja';
const ESTADO = (server: string): ProductPriceServerStateDto => ({
  server, description: 'Producto de prueba', supplier_code: 'PR1', units: ['PZA', 'CJA', null], factors: ['1', '24', null], costs: ['40', '960', null],
  markups: ['21', '15', null], prices: ['48.40', '1104', null], iva: '0', ieps: '0', tiers: [],
  supplier_rows: [{ supplier_code: 'PR1', cost: '40', discounts: ['0', '0', '0'], totals: ['40', '960', '0'] }],
});
const FRENO: ProductPriceUnitGapDto = { unit: 'PZA', from: null, price: '45.00', minimum: '46.23', suggested_price: '46.50', larger_unit: 'CJA', price_by_larger: '46.00', server: null };
const HOJA = (precio: string, frenos: ProductPriceUnitGapDto[]): ProductPriceSheetDto => ({
  rule: { mode: '50_arriba', cap_pct: '2.000' }, min_unit_gap_pct: '0.500', unit_gap_brakes: frenos, also_changes: [], capture_order: [{ what: 'sheet', unit: null }],
  units: [{ unit: 'PZA', today: { markup: '21.0000', price: '48.40' }, levels: [],
    normal: { origin: 'manual', base_markup: '12.5000', exact_price: precio, markup: '12.5000', price: precio, not_rounded: null, suggested_price: null } }],
});
const CASILLAS = ['00', '01'].map((server) => ({ server, blockers: [], notices: [] as string[], fields: [{ server, table: 'kdii' as const, row_key: 'P1', field: 'c90', old_value: '48.40', new_value: '45.00' }] }));
/** El servidor de mentiras: abajo de $46.23 frena, como el de verdad. `sinLugar`: no hay precio que lo arregle. */
const PLAN = (dto: ProposeProductPriceChangeDto, otro: string[] = [], sinLugar = false): ProductPriceChangePlanDto => {
  const p = dto.sheet?.[0]?.price ?? '48.40', abajo = Number(p) < 46.23, f = sinLugar ? { ...FRENO, suggested_price: null } : FRENO;
  return { product_code: 'P1', kind: 'price_sheet', money: PRODUCT_PRICE_MONEY, servers: abajo ? [] : CASILLAS, missing_servers: [], mismatched_fields: [], fields_total: abajo ? 0 : 2,
    can_propose: false, why_not: [...(abajo ? ['pieza: el precio normal de $45.00 debe ser de al menos $46.23'] : []), ...otro, 'falta el motivo'], applies_without_second_signature: false, sheet: HOJA(p, abajo ? [f] : []) };
};

const asentar = async <T>(fix: ComponentFixture<T>) => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
const pasarLaPausa = <T>(fix: ComponentFixture<T>) => { fix.detectChanges(); vi.advanceTimersByTime(500); fix.detectChanges(); };
function configurar(svc: object, permisos: Permission[]) {
  TestBed.configureTestingModule({ providers: [
    provideRouter([]), provideLocationMocks(), { provide: CambiosPrecioService, useValue: svc },
    { provide: AuthService, useValue: { user: signal({ sub: 'U-YO', permissions: Object.fromEntries(permisos.map((k) => [k, true])) }) } },
    { provide: PermissionsService, useValue: { isAdmin: () => false } },
  ] });
}

describe('[CPK.1.9.4] quien propone', () => {
  afterEach(() => vi.useRealTimers());
  async function conPrecio(valor: string, plan = (dto: ProposeProductPriceChangeDto) => PLAN(dto)) {
    const estado = { product_code: 'P1', description: 'Producto de prueba', money: PRODUCT_PRICE_MONEY, read_at: { kdii: '2026-12-22T15:00:00.000Z', kdpv_prov_prod: null, kdpv_prod_util: null },
      servers: [ESTADO('00'), ESTADO('01')], missing_servers: [], mismatched_fields: [], active_change: null, supplier_names: { PR1: 'Proveedor de prueba' } };
    const svc = { estado: vi.fn(() => of(estado)), vistaPrevia: vi.fn((dto: ProposeProductPriceChangeDto) => of(plan(dto))), proponer: vi.fn() };
    configurar(svc, [Permission.COMMERCIAL_PRICE_CHANGE_PROPONER]);
    const fix = TestBed.createComponent(ComprasCambioPrecioNuevoComponent), c = fix.componentInstance, el = fix.nativeElement as HTMLElement;
    document.body.appendChild(el);
    await asentar(fix); c.sku.set('P1'); c.buscar(); await asentar(fix);
    vi.useFakeTimers();
    c.cambiarTipo('price_sheet'); c.motivo.set('Lista nueva');
    c.hojas.update((us) => us.map((u, i) => (i ? u : { ...u, normal: { campo: 'precio' as const, valor } })));
    pasarLaPausa(fix);
    return { fix, c, el, svc, precio: () => el.querySelector<HTMLInputElement>('#cfu-p-PZA-normal')! };
  }

  it('el precio abajo se marca en su casilla, abajo se dice una vez y el botón dice por qué no', async () => {
    const { c, el, precio } = await conPrecio('45.00');
    expect(precio().getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector('#' + precio().getAttribute('aria-describedby'))?.textContent).toContain('Debe costar al menos $46.23: por caja sale a $46.00 por pieza, más 0.5 %');
    expect(el.querySelector('#cpn-en-la-tabla')?.textContent).toContain('Hay un precio debajo de su mínimo. Corrígelo en la tabla.');
    expect(el.textContent).not.toContain('debe ser de al menos'); // la frase larga del servidor no se repite abajo
    expect(c.sePuede()).toBe(false);
    expect(c.porQueNoBoton()).toBe('Falta corregir lo marcado en la tabla.');
  });

  it('«Poner $46.50» lo deja como si se tecleara, pide el cálculo otra vez y ya se puede proponer', async () => {
    const { fix, c, el, svc, precio } = await conPrecio('45.00');
    const b = el.querySelector<HTMLButtonElement>('.cfu-poner')!;
    expect(b.textContent?.trim()).toBe('Poner $46.50');
    b.click(); pasarLaPausa(fix);
    expect(svc.vistaPrevia.mock.calls.at(-1)![0].sheet).toEqual([{ unit: 'PZA', price: '46.50' }]);
    expect(document.activeElement).toBe(precio());
    expect(precio().getAttribute('aria-invalid')).not.toBe('true');
    expect(el.querySelector('.cfu-poner')).toBeNull();
    expect(el.querySelector('#cpn-en-la-tabla')).toBeNull();
    expect(c.sePuede()).toBe(true);
  });

  it('[control] un precio arriba del mínimo no marca nada', async () => {
    const { c, el, precio } = await conPrecio('47.00');
    expect(precio().getAttribute('aria-invalid')).not.toBe('true');
    expect(el.querySelector('.cfu-poner')).toBeNull();
    expect(c.sePuede()).toBe(true);
  });

  it('sin precio que lo arregle no hay botón, y abajo se lee la salida completa', async () => {
    const { el, c } = await conPrecio('45.00', (dto) => PLAN(dto, [], true));
    expect(c.porQueNoBoton()).toBe('Falta corregir lo marcado en la tabla.');
    expect(el.querySelector('.cfu-poner')).toBeNull();
    expect(el.textContent).toContain('Debe costar al menos $46.23');
    expect(el.querySelector('#cpn-en-la-tabla')).toBeNull();
    expect(el.textContent).toContain('debe ser de al menos $46.23');
  });

  it('si además frena otra cosa, abajo se lee todo', async () => {
    const { el, c } = await conPrecio('45.00', (dto) => PLAN(dto, ['otra razón']));
    expect(el.querySelector('#cpn-en-la-tabla')).toBeNull();
    expect(el.textContent).toContain('Otra razón');
    expect(c.porQueNoBoton()).toBe('Este cambio no se puede proponer.');
  });
});

describe('[CPK.1.9.4] quien aprueba', () => {
  const detalle = (notices: string[]): ProductPriceChangeDetailDto => ({
    id: 'c1', folio: 'CPK-1', product_code: 'P1', description: 'Producto de prueba', kind: 'supplier_cost', branch: null, status: 'proposed', reason: 'Lista nueva', proposed_by: 'Persona A',
    proposed_at: '2026-12-20T16:00:00.000Z', decided_by: null, decided_at: null, fields_total: 2, proposed_by_me: false, money: PRODUCT_PRICE_MONEY, proposed: {}, evidence_url: null, evidence_view_url: null,
    units: ['PZA', 'CJA', null], iva: '0', ieps: '0', supplier_names: {}, decision_note: null, planner_version: 'prueba', servers: CASILLAS.map((s) => ({ ...s, notices })), history: [], history_complete: true, captured_at: null, match: null });
  async function abrir(notices: string[]) {
    const d = detalle(notices);
    configurar({ lista: () => of({ items: [d], total: 1, by_status: { proposed: 1, approved: 0, rejected: 0, cancelled: 0, expired: 0, captured: 0 } }), detalle: () => of(d) }, [Permission.COMMERCIAL_PRICE_CHANGE_APROBAR]);
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix); fix.componentInstance.abrir('c1'); await asentar(fix);
    return fix.nativeElement as HTMLElement;
  }
  it('un costo que deja la pieza abajo de la caja se lo dice arriba, antes de las casillas', async () => {
    const el = await abrir([AVISO]), aviso = el.querySelector('#cpc-avisos')!, tabla = el.querySelector('#cpc-plan-t')!.parentElement!.querySelector('table')!;
    expect(aviso.textContent).toContain(AVISO);
    expect(aviso.compareDocumentPosition(tabla) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('[control] sin aviso no aparece la lista', async () => {
    expect((await abrir([])).querySelector('#cpc-avisos')).toBeNull();
  });
});
