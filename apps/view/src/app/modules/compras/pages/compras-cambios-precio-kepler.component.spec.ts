import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  PRODUCT_PRICE_MONEY,
  warehouseName,
  type ProductPriceChangeDetailDto,
  type ProductPriceChangePlanDto,
  type ProductPriceFieldPlanDto,
  type ProductPriceServerPlanDto,
  type ProductPriceStateDto,
} from '@megadulces/contracts';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { CambiosPrecioService } from '../cambios-precio.service';
import { agruparPlan, avanceEnKepler, comparacionTexto, enKeplerTexto, queSigue, seComparaConKepler } from '../cambios-precio';
import { ComprasCambiosPrecioComponent } from './compras-cambios-precio.component';
import { ComprasCambioPrecioNuevoComponent } from './compras-cambio-precio-nuevo.component';

/**
 * `[CPK.1.6]` Lo que la bandeja dice de lo que la Suite ve en Kepler:
 *  · cada casilla del plan, junto a lo aprobado: «Igual», «Distinto: $X», «Sin dato» o «Falta» (vocabulario: «Sin dato»
 *    para lo que no se pudo ver);
 *  · visto en Kepler, cómo quedó en una línea; aprobado a medias, dónde está igual, dónde distinto y dónde falta, por
 *    nombre de sucursal (nunca por número);
 *  · aprobado ya no dice que sólo se libera cancelando: se cierra solo al verse en Kepler.
 * Lo esperado sale de la ficha (§4.15) y del vocabulario, no del código. Datos inventados (repo público).
 */

type Resultado = NonNullable<ProductPriceFieldPlanDto['result']>;
const precio = (server: string, result?: Resultado, observed_value?: string | null): ProductPriceFieldPlanDto =>
  ({ server, table: 'kdii', row_key: '', field: 'c90', old_value: '10.00', new_value: '11.00', ...(result ? { result, observed_value: observed_value ?? null } : {}) });
const sucursal = (server: string, fields: ProductPriceFieldPlanDto[]): ProductPriceServerPlanDto => ({ server, fields, blockers: [], notices: [] });
const UNIDADES: [string, null, null] = ['PZA', null, null];

describe('[CPK.1.6] lo visto en Kepler, en palabras', () => {
  it('cada casilla: igual, distinto con su valor, sin dato o falta; sin comparar, nada', () => {
    expect(enKeplerTexto(precio('00', 'equal', '11.00'))).toBe('Igual');
    expect(enKeplerTexto(precio('00', 'different', '11.50'))).toBe('Distinto: $11.50');
    expect(enKeplerTexto(precio('00', 'not_seen'))).toBe('Sin dato');
    expect(enKeplerTexto(precio('00', 'pending'))).toBe('Falta');
    expect(enKeplerTexto(precio('00'))).toBeNull();
  });

  it('la columna aparece en cuanto se ve algo; con todo por comparar, no', () => {
    expect(seComparaConKepler([sucursal('00', [precio('00', 'pending')]), sucursal('01', [precio('01', 'equal', '11.00')])])).toBe(true);
    expect(seComparaConKepler([sucursal('00', [precio('00', 'pending')])])).toBe(false);
    expect(seComparaConKepler([sucursal('00', [precio('00')])])).toBe(false);
  });

  it('visto en Kepler, cómo quedó', () => {
    expect(comparacionTexto('match')).toBe('Igual a lo aprobado');
    expect(comparacionTexto('mismatch')).toBe('Con casillas distintas de lo aprobado');
    expect(comparacionTexto('partial')).toBe('Con casillas sin dato en Kepler');
    expect(comparacionTexto(null)).toBeNull();
  });

  it('aprobado a medias: dónde está igual, dónde distinto y dónde falta, por nombre', () => {
    const servers = [
      sucursal('00', [precio('00', 'equal', '11.00')]),
      sucursal('01', [precio('01', 'different', '11.50')]),
      sucursal('02', [precio('02', 'pending')]),
    ];
    expect(avanceEnKepler(servers)).toBe(`En Kepler: igual en ${warehouseName('00')} · distinto en ${warehouseName('01')} · falta en ${warehouseName('02')}`);
    expect(avanceEnKepler(servers.map((s) => sucursal(s.server, [precio(s.server, 'equal', '11.00')])))).toBe('En Kepler: igual en las 3');
    expect(avanceEnKepler([sucursal('00', [precio('00', 'pending')])])).toBeNull();
  });

  it('una sucursal que no se pudo ver dice «sin dato», nunca «igual»; el tercer descuento sin ver no cuenta', () => {
    const costo = (server: string, field: string, result: Resultado, observed_value: string | null): ProductPriceFieldPlanDto =>
      ({ server, table: 'kdpv_prov_prod', row_key: 'PR1', field, old_value: '8.00', new_value: '8.40', result, observed_value });
    const servers = [
      sucursal('00', [costo('00', 'c4', 'equal', '8.40'), costo('00', 'c7', 'not_seen', null)]),
      sucursal('01', [costo('01', 'c4', 'not_seen', null), costo('01', 'c7', 'not_seen', null)]),
    ];
    expect(avanceEnKepler(servers)).toBe(`En Kepler: igual en ${warehouseName('00')} · sin dato en ${warehouseName('01')}`);
  });

  it('el plan se parte donde Kepler no quedó igual en todas las sucursales', () => {
    const r = agruparPlan([sucursal('00', [precio('00', 'equal', '11.00')]), sucursal('01', [precio('01', 'equal', '11.00')]), sucursal('02', [precio('02', 'different', '11.50')])], UNIDADES);
    expect(r.map((x) => [x.kepler, x.sucursales])).toEqual([['Igual', ['00', '01']], ['Distinto: $11.50', ['02']]]);
  });

  it('aprobado: se captura en el Concentrador y se cierra solo; vencido: Kepler quedó distinto', () => {
    expect(queSigue('approved')).toBe('Captúralo en el Concentrador de Kepler. Al verlo allá, se cierra solo.');
    expect(queSigue('expired')).toBe('Kepler quedó distinto de lo propuesto. Propónlo de nuevo con lo que hay hoy.');
  });
});

// ── Montadas ─────────────────────────────────────────────────────────────────────────────────

const DETALLE = (status: ProductPriceChangeDetailDto['status'], servers: ProductPriceServerPlanDto[], match: ProductPriceChangeDetailDto['match'] = null): ProductPriceChangeDetailDto => ({
  id: 'c1', folio: 'CPK-1', product_code: 'P1', description: 'Producto de prueba', kind: 'price', branch: null,
  status, reason: 'Lista nueva', proposed_by: 'Persona A', proposed_at: '2026-12-20T16:00:00.000Z',
  decided_by: 'Persona B', decided_at: '2026-12-20T17:00:00.000Z', fields_total: servers.length, proposed_by_me: false,
  money: PRODUCT_PRICE_MONEY, proposed: {}, evidence_url: null, evidence_view_url: null,
  units: UNIDADES, iva: '0', ieps: '0', supplier_names: {}, decision_note: null, planner_version: 'prueba',
  servers, history: [], history_complete: true, captured_at: match ? '2026-12-21T16:10:00.000Z' : null, match,
});

const ESTADO_ACTIVO: ProductPriceStateDto = {
  product_code: 'P1', description: 'Producto de prueba', money: PRODUCT_PRICE_MONEY,
  read_at: { kdii: '2026-12-22T15:00:00.000Z', kdpv_prov_prod: null, kdpv_prod_util: null },
  servers: [], missing_servers: [], mismatched_fields: [],
  active_change: { id: 'c1', folio: 'CPK-1', status: 'approved', kind: 'price', proposed_by: 'Persona A' },
  supplier_names: {},
};

function servicio(detalle: ProductPriceChangeDetailDto) {
  return {
    lista: vi.fn(() => of({ items: [], total: 0, by_status: { proposed: 0, approved: 0, rejected: 0, cancelled: 0, expired: 0, captured: 0 } })),
    detalle: vi.fn(() => of(detalle)),
    estado: vi.fn(() => of(ESTADO_ACTIVO)),
    vistaPrevia: vi.fn(() => of({} as ProductPriceChangePlanDto)),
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
const enKepler = (fix: ComponentFixture<unknown>) =>
  Array.from((fix.nativeElement as HTMLElement).querySelectorAll('td[data-label="En Kepler"]')).map((td) => (td.textContent ?? '').trim());
const encabezados = (fix: ComponentFixture<unknown>) =>
  Array.from((fix.nativeElement as HTMLElement).querySelectorAll('th')).map((th) => (th.textContent ?? '').trim());

describe('[CPK.1.6] el detalle de la bandeja con lo visto en Kepler', () => {
  async function abrir(detalle: ProductPriceChangeDetailDto) {
    configurar(servicio(detalle));
    const fix = TestBed.createComponent(ComprasCambiosPrecioComponent);
    await asentar(fix);
    fix.componentInstance.abrir('c1');
    await asentar(fix);
    return fix;
  }

  it('visto en Kepler con una casilla distinta: lo dice arriba y en la columna «En Kepler»', async () => {
    const fix = await abrir(DETALLE('captured', [sucursal('00', [precio('00', 'equal', '11.00')]), sucursal('01', [precio('01', 'different', '11.50')])], 'mismatch'));
    expect(texto(fix, '#cpc-comparacion')).toMatch(/^Con casillas distintas de lo aprobado · desde /);
    expect(encabezados(fix)).toContain('En Kepler');
    expect(enKepler(fix)).toEqual(['Igual', 'Distinto: $11.50']);
    expect((fix.nativeElement as HTMLElement).querySelector('#cpc-avance')).toBeNull();
  });

  it('aprobado a medias: dónde está y dónde falta, por nombre de sucursal', async () => {
    const fix = await abrir(DETALLE('approved', [sucursal('00', [precio('00', 'equal', '11.00')]), sucursal('01', [precio('01', 'pending')])]));
    expect(texto(fix, '#cpc-avance')).toBe(`En Kepler: igual en ${warehouseName('00')} · falta en ${warehouseName('01')}`);
    expect(enKepler(fix)).toEqual(['Igual', 'Falta']);
    expect((fix.nativeElement as HTMLElement).querySelector('#cpc-comparacion')).toBeNull();
  });

  it('[control] aprobado sin nada visto: ni columna ni avance', async () => {
    const fix = await abrir(DETALLE('approved', [sucursal('00', [precio('00', 'pending')]), sucursal('01', [precio('01', 'pending')])]));
    expect(encabezados(fix)).not.toContain('En Kepler');
    expect((fix.nativeElement as HTMLElement).querySelector('#cpc-avance')).toBeNull();
    expect(texto(fix, '.cpc-estado')).toContain('Al verlo allá, se cierra solo.');
  });
});

describe('[CPK.1.6] la captura con un cambio aprobado abierto', () => {
  it('dice que se libera solo al verse en Kepler, o si se cancela', async () => {
    configurar(servicio(DETALLE('approved', [])));
    const fix = TestBed.createComponent(ComprasCambioPrecioNuevoComponent);
    await asentar(fix);
    fix.componentInstance.sku.set('P1');
    fix.componentInstance.buscar();
    await asentar(fix);
    const todo = ((fix.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
    expect(todo).toContain('Ya tiene el cambio CPK-1 aprobado: se libera solo cuando se vea en Kepler, o si se cancela.');
    expect(todo).not.toContain('mientras no se cancele');
  });
});
