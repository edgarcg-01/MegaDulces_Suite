import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  PRODUCT_PRICE_MONEY,
  type ProductPriceChangeDetailDto,
  type ProductPriceChangePlanDto,
  type ProductPriceServerPlanDto,
  type ProductPriceServerStateDto,
  type ProductPriceStateDto,
} from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CambiosPrecioService } from '../cambios-precio.service';
import { hoyDelDescuento, notaDeTramos, porcentaje, valorDeCasilla } from '../cambios-precio';
import { ComprasCambiosPrecioComponent } from './compras-cambios-precio.component';
import { ComprasCambioPrecioNuevoComponent } from './compras-cambio-precio-nuevo.component';

/**
 * `[CPK.1.4]` Tres textos de «Cambios de costo y precio» que la mirada visual del 23-dic encontró confusos:
 *  · el tercer descuento de la lista (Kepler no lo da a leer) decía «—», que parecía un descuento vacío: ahora
 *    «Sin dato», y debajo del campo, qué pasa si se deja vacío;
 *  · los precios por volumen se movían un centavo sin que nada lo dijera: ahora una línea lo lee;
 *  · el markup derivado de un precio salía con cuatro decimales: ahora con dos.
 * El valor esperado sale de lo que se vio en pantalla y del vocabulario («—» o «Sin dato»), no del código.
 * Los datos son inventados (repo público): ninguna cifra ni nombre del negocio.
 */

const campo = (server: string, table: ProductPriceServerPlanDto['fields'][number]['table'], row_key: string, field: string, old_value: string | null, new_value: string) =>
  ({ server, table, row_key, field, old_value, new_value });

describe('[CPK.1.4] los textos del plan, puros', () => {
  it('el tercer descuento sin leer es «Sin dato»; lo demás sin dato sigue siendo «—»', () => {
    expect(valorDeCasilla({ table: 'kdpv_prov_prod', row_key: 'PR1', field: 'c7' }, null)).toBe('Sin dato');
    expect(valorDeCasilla({ table: 'kdpv_prov_prod', row_key: 'PR1', field: 'c7' }, '0')).toBe('0 %');
    // [control] el primer descuento y el historial sin dato no cambian: «—».
    expect(valorDeCasilla({ table: 'kdpv_prov_prod', row_key: 'PR1', field: 'c5' }, null)).toBe('—');
    expect(valorDeCasilla({ table: 'kdpv_bitacora_precios', row_key: 'PZA', field: 'c6' }, null)).toBe('—');
  });

  it('un porcentaje se lee con dos decimales, sin ceros de relleno', () => {
    expect(porcentaje('45.7476')).toBe('45.75 %');
    expect(porcentaje('38.26')).toBe('38.26 %');
    expect(porcentaje('12.5')).toBe('12.5 %');
    expect(porcentaje('0')).toBe('0 %');
    expect(porcentaje(null)).toBe('—');
  });

  it('debajo del tercer descuento: «sin dato» y qué pasa si se deja vacío; los otros dos, su porcentaje', () => {
    expect(hoyDelDescuento(2, null, true)).toBe('Hoy: sin dato; si lo dejas vacío, se escribe 0');
    expect(hoyDelDescuento(0, '0', true)).toBe('Hoy: 0 %');
    expect(hoyDelDescuento(1, '2.5', true)).toBe('Hoy: 2.5 %');
    // [control] con el tercero leído, se dice; sin renglón de lista no hay nada que decir de ninguno.
    expect(hoyDelDescuento(2, '5', true)).toBe('Hoy: 5 %');
    expect(hoyDelDescuento(2, null, false)).toBe('Hoy: —');
    expect(hoyDelDescuento(0, null, false)).toBe('Hoy: —');
  });

  it('los precios por volumen: conservan el markup, y cuántos tramos se mueven un centavo (una vez aunque cambien en todas)', () => {
    const dos = (fields: ReturnType<typeof campo>[]) => ['00', '01'].map((server) => ({ server, blockers: [], notices: [], fields: fields.map((f) => ({ ...f, server })) }));
    const unCentavo = dos([campo('', 'kdpv_prod_util', 'PZA|2', 'c7', '9.11', '9.10'), campo('', 'kdpv_prod_util', 'PAQ|2', 'c7', '64.00', '66.50')]);
    expect(notaDeTramos(unCentavo)).toBe('Los precios por volumen conservan el markup de su tramo; uno se mueve un centavo por redondeo.');
    const dosCentavo = dos([campo('', 'kdpv_prod_util', 'PZA|2', 'c7', '9.11', '9.10'), campo('', 'kdpv_prod_util', 'PAQ|2', 'c7', '64.46', '64.45')]);
    expect(notaDeTramos(dosCentavo)).toBe('Los precios por volumen conservan el markup de su tramo; 2 se mueven un centavo por redondeo.');
    // Dos centavos ya no es redondeo: se dice sólo que conservan el markup.
    const sinCentavo = dos([campo('', 'kdpv_prod_util', 'PZA|2', 'c7', '9.11', '9.13')]);
    expect(notaDeTramos(sinCentavo)).toBe('Los precios por volumen conservan el markup de su tramo.');
  });

  it('[control] sin precios de tramo no hay nota: ni con sólo la ficha, ni cuando lo que cambia es el markup del tramo', () => {
    const ficha = [{ server: '00', blockers: [], notices: [], fields: [campo('00', 'kdii', 'P1', 'c90', '10.00', '11.00')] }];
    expect(notaDeTramos(ficha)).toBeNull();
    const markupDelTramo = [{ server: '00', blockers: [], notices: [], fields: [campo('00', 'kdpv_prod_util', 'PZA|2', 'c6', '5', '4.5')] }];
    expect(notaDeTramos(markupDelTramo)).toBeNull();
    expect(notaDeTramos([])).toBeNull();
  });
});

// ── Montadas: lo que la persona lee en las dos pantallas ─────────────────────────────────────────────────────────

const FICHA = (server: string, descuentos: [string | null, string | null, string | null]): ProductPriceServerStateDto => ({
  server, description: 'Producto de prueba', supplier_code: 'PR1',
  units: ['PZA', null, null], factors: ['1', null, null], costs: ['8.00', null, null], markups: ['25', null, null],
  prices: ['10.00', null, null], iva: '0', ieps: '0',
  supplier_rows: [{ supplier_code: 'PR1', cost: '8.00', discounts: descuentos, totals: ['8.00', '0.00', '0.00'] }],
  tiers: [],
});

const ESTADO = (descuentos: [string | null, string | null, string | null]): ProductPriceStateDto => ({
  product_code: 'P1', description: 'Producto de prueba', money: PRODUCT_PRICE_MONEY,
  read_at: { kdii: '2026-12-22T15:00:00.000Z', kdpv_prov_prod: null, kdpv_prod_util: null },
  servers: [FICHA('00', descuentos), FICHA('01', descuentos)], missing_servers: [], mismatched_fields: [], active_change: null,
  supplier_names: { PR1: 'Proveedor de prueba' },
});

/** El plan de un precio nuevo que mueve un tramo un centavo, y el de un costo que escribe el tercer descuento. */
const CAMPOS_CON_TRAMO = (server: string) => [
  campo(server, 'kdii', 'P1', 'c90', '10.00', '11.00'),
  campo(server, 'kdpv_prod_util', 'PZA|2', 'c7', '9.11', '9.10'),
];
const CAMPOS_SIN_TRAMO = (server: string) => [campo(server, 'kdii', 'P1', 'c90', '10.00', '11.00')];
const CAMPOS_DE_COSTO = (server: string) => [
  campo(server, 'kdpv_prov_prod', 'PR1', 'c4', '8.00', '8.40'),
  campo(server, 'kdpv_prov_prod', 'PR1', 'c7', null, '0'),
];
const SERVIDORES = (campos: (s: string) => ReturnType<typeof campo>[]) =>
  ['00', '01'].map((server) => ({ server, blockers: [], notices: [], fields: campos(server) }));

const PLAN = (campos: (s: string) => ReturnType<typeof campo>[]): ProductPriceChangePlanDto => ({
  product_code: 'P1', kind: 'price', money: PRODUCT_PRICE_MONEY,
  servers: SERVIDORES(campos), missing_servers: [], mismatched_fields: [], fields_total: 2,
  can_propose: false, why_not: ['falta el motivo'], applies_without_second_signature: false,
});

const DETALLE = (campos: (s: string) => ReturnType<typeof campo>[]): ProductPriceChangeDetailDto => ({
  id: 'c1', folio: 'CPK-1', product_code: 'P1', description: 'Producto de prueba', kind: 'price', branch: null,
  status: 'proposed', reason: 'Lista nueva', proposed_by: 'Persona A', proposed_at: '2026-12-20T16:00:00.000Z',
  decided_by: null, decided_at: null, fields_total: 2, proposed_by_me: false,
  money: PRODUCT_PRICE_MONEY, proposed: {}, evidence_url: null, evidence_view_url: null,
  units: ['PZA', null, null], iva: '0', ieps: '0', supplier_names: {}, decision_note: null, planner_version: 'prueba',
  servers: SERVIDORES(campos), history: [], history_complete: true, captured_at: null, match: null,
});

function servicio(estado: ProductPriceStateDto, plan: ProductPriceChangePlanDto, detalle: ProductPriceChangeDetailDto) {
  return {
    lista: vi.fn(() => of({ items: [], total: 0, by_status: { proposed: 0, approved: 0, rejected: 0, cancelled: 0, expired: 0, captured: 0 } })),
    detalle: vi.fn(() => of(detalle)),
    estado: vi.fn(() => of(estado)),
    vistaPrevia: vi.fn(() => of(plan)),
    proponer: vi.fn(), subirEvidencia: vi.fn(), aprobar: vi.fn(), rechazar: vi.fn(), cancelar: vi.fn(),
  };
}

function configurar(svc: ReturnType<typeof servicio>) {
  const permisos = [Permission.COMMERCIAL_PRICE_CHANGE_PROPONER, Permission.COMMERCIAL_PRICE_CHANGE_APROBAR];
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]), provideLocationMocks(),
      { provide: CambiosPrecioService, useValue: svc },
      { provide: AuthService, useValue: { user: signal({ sub: 'U-YO', permissions: Object.fromEntries(permisos.map((k) => [k, true])) }) } },
      { provide: PermissionsService, useValue: { isAdmin: () => false } },
    ],
  });
}

const asentar = async <T>(fix: ComponentFixture<T>) => { fix.detectChanges(); await fix.whenStable(); fix.detectChanges(); };
const texto = (fix: ComponentFixture<unknown>, sel: string) => ((fix.nativeElement as HTMLElement).querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
const celdas = (fix: ComponentFixture<unknown>) =>
  Array.from((fix.nativeElement as HTMLElement).querySelectorAll('td[data-label]')).map((td) => (td.textContent ?? '').trim());

describe('[CPK.1.4] los textos en la captura', () => {
  afterEach(() => vi.useRealTimers());

  async function montar(estado: ProductPriceStateDto, plan: ProductPriceChangePlanDto) {
    configurar(servicio(estado, plan, DETALLE(CAMPOS_SIN_TRAMO)));
    const fix = TestBed.createComponent(ComprasCambioPrecioNuevoComponent);
    await asentar(fix);
    fix.componentInstance.sku.set('P1');
    fix.componentInstance.buscar();
    await asentar(fix);
    return fix;
  }

  it('debajo del tercer descuento sin leer: «sin dato» y qué pasa si se deja vacío', async () => {
    const fix = await montar(ESTADO(['0', '0', null]), PLAN(CAMPOS_DE_COSTO));
    expect(texto(fix, '#cpn-d2-hoy')).toBe('Hoy: sin dato; si lo dejas vacío, se escribe 0');
    expect(texto(fix, '#cpn-d0-hoy')).toBe('Hoy: 0 %');
  });

  it('[control] con el tercer descuento leído, dice su porcentaje', async () => {
    const fix = await montar(ESTADO(['0', '0', '0']), PLAN(CAMPOS_DE_COSTO));
    expect(texto(fix, '#cpn-d2-hoy')).toBe('Hoy: 0 %');
  });

  it('el plan: el tercer descuento escrito dice «Sin dato» antes; un tramo que se mueve un centavo, lo lee una línea', async () => {
    const fix = await montar(ESTADO(['0', '0', null]), PLAN(CAMPOS_DE_COSTO));
    const c = fix.componentInstance;
    vi.useFakeTimers();
    c.costo.set('8.40');
    fix.detectChanges(); vi.advanceTimersByTime(500); fix.detectChanges();
    expect(celdas(fix)).toContain('Sin dato');
    expect((fix.nativeElement as HTMLElement).querySelector('#cpn-nota-tramos')).toBeNull(); // este plan no trae tramos
  });

  it('el plan de un precio que mueve un tramo un centavo lo dice en una línea', async () => {
    const fix = await montar(ESTADO(['0', '0', '0']), PLAN(CAMPOS_CON_TRAMO));
    const c = fix.componentInstance;
    vi.useFakeTimers();
    c.cambiarTipo('price');
    c.poner(c.precios, 0, '11');
    fix.detectChanges(); vi.advanceTimersByTime(500); fix.detectChanges();
    expect(texto(fix, '#cpn-nota-tramos')).toBe('Los precios por volumen conservan el markup de su tramo; uno se mueve un centavo por redondeo.');
  });
});

describe('[CPK.1.4] los textos en el detalle de la bandeja', () => {
  async function abrir(detalle: ProductPriceChangeDetailDto) {
    configurar(servicio(ESTADO(['0', '0', '0']), PLAN(CAMPOS_SIN_TRAMO), detalle));
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix);
    fix.componentInstance.abrir('c1');
    await asentar(fix);
    return fix;
  }

  it('quien aprueba lee por qué un tramo se mueve un centavo', async () => {
    const fix = await abrir(DETALLE(CAMPOS_CON_TRAMO));
    expect(texto(fix, '#cpc-nota-tramos')).toBe('Los precios por volumen conservan el markup de su tramo; uno se mueve un centavo por redondeo.');
  });

  it('[control] sin tramos en el plan, no hay nota', async () => {
    const fix = await abrir(DETALLE(CAMPOS_SIN_TRAMO));
    expect((fix.nativeElement as HTMLElement).querySelector('#cpc-nota-tramos')).toBeNull();
  });
});
