import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Subject, of, throwError } from 'rxjs';
import type { WarehouseOrdersAtorados, WarehouseOrdersResponse } from '@megadulces/contracts';
import { AlmacenPedidosComponent } from './almacen-pedidos.component';
import { AlmacenPedidosService } from '../almacen-pedidos.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { PickingService } from '../../reparto/picking.service';

/**
 * `[GP.3]` La puerta a Surtir desde el tablero. `/almacen/surtir` es pantalla de FOCO: su entrada
 * en `almacen-tabs` sólo decide a dónde cae quien abre el área, no pinta ningún botón. Quien ve el
 * tablero y además surte se quedaba sin cómo llegar (lo encontró Francisco en prod, 2026-10-08).
 */
describe('AlmacenPedidosComponent · botón Surtir (GP.3)', () => {
  async function montar(permisos: Record<string, boolean>, rol = 'almacenista'): Promise<HTMLElement> {
    const perms = new PermissionsService();
    perms.load(permisos, rol);
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: AlmacenPedidosService, useValue: { list: () => NEVER, detail: () => NEVER, atorados: () => NEVER } },
        { provide: PermissionsService, useValue: perms },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    return fix.nativeElement as HTMLElement;
  }

  const surtir = (el: HTMLElement): HTMLAnchorElement | undefined =>
    Array.from(el.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Surtir') as HTMLAnchorElement | undefined;

  it('⭐ quien ve el tablero y surte tiene el botón, y lleva a /almacen/surtir', async () => {
    const el = await montar({ [Permission.ALMACEN_PEDIDOS_VER]: true, [Permission.COMMERCIAL_PICKING_GESTIONAR]: true });
    const a = surtir(el);
    expect(a).toBeDefined();
    expect(a?.getAttribute('href')).toBe('/almacen/surtir');
  });

  it('prueba negativa: quien sólo ve el tablero no lo tiene (tomar trabajo escribe)', async () => {
    const el = await montar({ [Permission.ALMACEN_PEDIDOS_VER]: true, [Permission.COMMERCIAL_PICKING_VER]: true });
    expect(surtir(el)).toBeUndefined();
  });

  it('un rol de plataforma lo tiene', async () => {
    const el = await montar({}, 'superadmin');
    expect(surtir(el)).toBeDefined();
  });
});

/**
 * `[MCP.3.2]` El surtidor ve el tablero reducido a la lista: sólo Pedido y Cliente / destino, de lo
 * autorizado por surtir. Lo pidió David (2026-10-19) quitando a mano cada pieza del tablero.
 */
describe('AlmacenPedidosComponent · vista del surtidor (MCP.3.2)', () => {
  const RESP = (): WarehouseOrdersResponse => ({
    periodo: { from: '2026-09-19', to: '2026-10-19' },
    alcance: { todas: false, sucursales: [{ codigo: '02', nombre: 'La Piedad Abastos' }] },
    filtros: { estatus: ['AUTORIZADO'], etapa: [], origen: null, sucursal: null, q: null, preventa: false },
    conteos: [{ estatus: 'AUTORIZADO', pedidos: 1, renglones: 3, mas_antiguo_horas: 2 }],
    conteos_etapa: [{ etapa: 'autorizado', pedidos: 1, con_desfase: 0 }],
    totales: { pedidos: 1, renglones: 3, importe: null },
    items: [{
      clave: '02-1-0000900', sucursal: '02', sucursal_nombre: 'La Piedad Abastos', serie: 1, folio: '0000900',
      documento: 'UD4001-0000900', fecha: '2026-10-19', hora: '10:00', origen: 'TELEMARK', estatus: 'AUTORIZADO',
      estatus_kepler: 'AUTORIZADO', cliente_code: 'C001', destino_nombre: 'SUCURSAL ZAMORA CANINDO', destino_ciudad: 'ZAMORA', vendedor_code: null,
      vendedor_nombre: null, renglones: 3, volumen: [], importe: null, guia: null, transporte: null, chofer: null,
      resp_surtido: null, resp_checado: null, resp_embarque: null, horas_abierto: 2,
      etapa: 'autorizado', etapa_fuente: 'kepler', desfase: null, order_id: null, carretas: [],
    }],
    truncado: false,
    generado_en: '2026-10-19T16:53:00.000Z',
  });

  async function montar(permisos: Record<string, boolean>) {
    const perms = new PermissionsService();
    perms.load(permisos, 'surtidor');
    const list = vi.fn(() => of(RESP()));
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: AlmacenPedidosService, useValue: { list, detail: vi.fn(() => NEVER), atorados: vi.fn(() => NEVER) } },
        { provide: PermissionsService, useValue: perms },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const texto = (): string => el.textContent?.replace(/\s+/g, ' ') ?? '';
    const columnas = (): string[] => Array.from(el.querySelectorAll('th')).map((t) => t.textContent?.trim() ?? '');
    return { fix, el, list, texto, columnas };
  }
  const SURTIDOR = { [Permission.COMMERCIAL_PICKING_GESTIONAR]: true, [Permission.COMMERCIAL_PICKING_VER]: true };

  it('⭐ el surtidor ve sólo Pedido y Cliente / destino', async () => {
    const { columnas, texto } = await montar(SURTIDOR);
    expect(columnas()).toEqual(['Pedido', 'Cliente / destino']);
    expect(texto()).toContain('UD4001-0000900');
    expect(texto()).toContain('SUCURSAL ZAMORA CANINDO');
    expect(texto()).toContain('Pedidos por surtir');
  });

  it('⭐ sin estatus, periodos, rango, filtros, Surtir/Checar ni totales', async () => {
    const { el, texto } = await montar(SURTIDOR);
    expect(el.querySelector('.gp-chips')).toBeNull();
    expect(el.querySelector('.gp-actions')).toBeNull();
    expect(el.querySelector('.gp-filters')).toBeNull();
    expect(el.querySelector('.gp-foot')).toBeNull();
    expect(el.querySelector('p-datepicker')).toBeNull();
    for (const t of ['Mes en curso', 'Sólo autorizados', 'Todos los orígenes', 'Kepler leído', 'renglones', 'Importe', 'Estatus', 'Etapa', 'Guía']) {
      expect(texto()).not.toContain(t);
    }
  });

  it('pide lo AUTORIZADO de los últimos 30 días, sin filtros del tablero', async () => {
    const { list } = await montar(SURTIDOR);
    const f = (list.mock.calls[0] as unknown as [{ estatus: string[]; from: string; to: string; month?: string }])[0];
    expect(f.estatus).toEqual(['AUTORIZADO']);
    expect(f.month).toBeUndefined();
    const dias = (new Date(f.to).getTime() - new Date(f.from).getTime()) / 86400000;
    expect(dias).toBe(30);
  });

  it('tocar un renglón no abre el detalle (es del tablero; el surtidor no tiene esa clave)', async () => {
    const { fix } = await montar(SURTIDOR);
    const c = fix.componentInstance;
    c.pick(RESP().items[0]);
    expect(c.sel()).toBeNull();
  });

  it('prueba negativa: quien SÍ ve el tablero lo sigue viendo completo', async () => {
    const { el, columnas } = await montar({ [Permission.ALMACEN_PEDIDOS_VER]: true });
    expect(columnas()).toContain('Importe');
    expect(columnas()).toContain('Etapa'); // [GP.10.4a] antes «Estatus» (de Kepler)
    expect(el.querySelector('.gp-chips')).not.toBeNull();
    expect(el.querySelector('.gp-foot')).not.toBeNull();
  });
});

/**
 * `[GP.10.0]` Kepler cancela con `c43 = 'C'` y conserva el `c11` viejo; el servidor lo manda como
 * CANCELADO, fuera de la lista y los totales de «Todos». El botón «Todos» tiene que contar lo mismo
 * que lista: si sumara los cancelados, diría 6 y mostraría 3.
 */
describe('AlmacenPedidosComponent · cancelados (GP.10.0)', () => {
  const RESP = (): WarehouseOrdersResponse => ({
    periodo: { from: '2026-11-01', to: '2026-11-30' },
    alcance: { todas: true, sucursales: [] },
    filtros: { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: false },
    conteos: [
      { estatus: 'CREADO', pedidos: 0, renglones: 0, mas_antiguo_horas: null },
      { estatus: 'AUTORIZADO', pedidos: 2, renglones: 20, mas_antiguo_horas: 30 },
      { estatus: 'SURTIDO', pedidos: 1, renglones: 12, mas_antiguo_horas: 40 },
      { estatus: 'CHECADO', pedidos: 0, renglones: 0, mas_antiguo_horas: null },
      { estatus: 'EMBARCADO', pedidos: 0, renglones: 0, mas_antiguo_horas: null },
      { estatus: 'CANCELADO', pedidos: 3, renglones: 0, mas_antiguo_horas: null },
    ],
    // [GP.10.4a] Los botones salen de aquí (etapa), no de `conteos` (estatus de Kepler).
    conteos_etapa: [
      { etapa: 'creado', pedidos: 0, con_desfase: 0 },
      { etapa: 'autorizado', pedidos: 2, con_desfase: 0 },
      { etapa: 'surtido', pedidos: 1, con_desfase: 0 },
      { etapa: 'cancelado', pedidos: 3, con_desfase: 0 },
    ],
    totales: { pedidos: 3, renglones: 32, importe: 9000 },
    items: [],
    truncado: false,
    generado_en: '2026-11-13T22:00:00.000Z',
  });

  async function montar() {
    const perms = new PermissionsService();
    perms.load({ [Permission.ALMACEN_PEDIDOS_VER]: true }, 'almacenista');
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: AlmacenPedidosService, useValue: { list: vi.fn(() => of(RESP())), detail: vi.fn(() => NEVER), atorados: vi.fn(() => NEVER) } },
        { provide: PermissionsService, useValue: perms },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const chips = (): string[] =>
      Array.from((fix.nativeElement as HTMLElement).querySelectorAll('.gp-chip')).map((b) => b.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    return { fix, chips };
  }

  it('⭐ «Todos» cuenta los vivos (3), igual que la lista y los totales', async () => {
    const { chips } = await montar();
    // [GP.RF.22] «Por hacer» va primero (autorizado 2 + surtido 1); «Todos», segundo.
    expect(chips().slice(0, 2)).toEqual(['Por hacer 3', 'Todos 3']);
  });

  it('NEGATIVA: «Todos» NO suma los cancelados (no dice 6)', async () => {
    const { fix } = await montar();
    expect(fix.componentInstance.totalConteos(RESP())).toBe(3);
  });

  it('los cancelados tienen su botón, con su nombre y no su código', async () => {
    const { chips } = await montar();
    expect(chips()).toContain('Cancelado 3');
    expect(chips().some((c) => c.startsWith('CANCELADO'))).toBe(false);
  });
});

/**
 * `[GP.10.4a]` D1: la preventa (`PD-`) entra al Tablero. Los botones pasan a ETAPA de almacén, porque
 * un `PD-` no tiene estatus de Kepler y «Todos» dejaría de cuadrar con la lista. El `PD-` abre su
 * resumen y lleva a la Mesa de Control para el documento y el cobro (no se copian aquí).
 */
describe('AlmacenPedidosComponent · preventa y etapa (GP.10.4a)', () => {
  type Fila = WarehouseOrdersResponse['items'][number];
  const KEPLER = (extra: Partial<Fila> = {}): Fila => ({
    clave: '01-1-0000500', sucursal: '01', sucursal_nombre: 'Padre Hidalgo', serie: 1, folio: '0000500',
    documento: 'UD4001-0000500', fecha: '2026-11-13', hora: '09:00', origen: 'TELEMARK', estatus: 'AUTORIZADO',
    estatus_kepler: 'AUTORIZADO', cliente_code: 'C9', destino_nombre: 'ABARROTES LUPITA', destino_ciudad: 'ZAMORA',
    vendedor_code: null, vendedor_nombre: null, renglones: 4, volumen: [], importe: 1200, guia: null, transporte: null,
    chofer: null, resp_surtido: null, resp_checado: null, resp_embarque: null, horas_abierto: 5,
    etapa: 'autorizado', etapa_fuente: 'kepler', desfase: null, order_id: null, carretas: [], ...extra,
  });
  const PD: Fila = {
    clave: '01-PD-PD-000123', sucursal: '01', sucursal_nombre: 'Padre Hidalgo', serie: 0, folio: 'PD-000123',
    documento: 'PD-000123', fecha: '2026-11-14', hora: null, origen: 'PREVENTA', estatus: null, estatus_kepler: null,
    cliente_code: 'C77', destino_nombre: 'TIENDA LA ESQUINA', destino_ciudad: null, vendedor_code: null,
    vendedor_nombre: 'Juan Vendedor', renglones: 6, volumen: [], importe: 850.5, guia: null, transporte: null, chofer: null,
    resp_surtido: null, resp_checado: null, resp_embarque: null, horas_abierto: null,
    etapa: 'surtiendo', etapa_fuente: 'piso', desfase: null, order_id: '6f1c0f7e-0000-4000-8000-000000000123', carretas: [],
  };
  const DESFASADO = KEPLER({ clave: '01-1-0000501', folio: '0000501', documento: 'UD4001-0000501', etapa: 'surtido', etapa_fuente: 'piso', desfase: 'piso_adelante' });
  const RESP = (): WarehouseOrdersResponse => ({
    periodo: { from: '2026-11-01', to: '2026-11-30' },
    alcance: { todas: false, sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] },
    filtros: { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: true },
    conteos: [{ estatus: 'AUTORIZADO', pedidos: 2, renglones: 8, mas_antiguo_horas: 5 }],
    conteos_etapa: [
      { etapa: 'creado', pedidos: 0, con_desfase: 0 },
      { etapa: 'autorizado', pedidos: 1, con_desfase: 0 },
      { etapa: 'en_cola', pedidos: 0, con_desfase: 0 },
      { etapa: 'surtiendo', pedidos: 1, con_desfase: 0 },
      { etapa: 'surtido', pedidos: 1, con_desfase: 1 },
    ],
    totales: { pedidos: 3, renglones: 14, importe: 3250.5 },
    items: [KEPLER(), PD, DESFASADO],
    truncado: false,
    generado_en: '2026-11-14T16:00:00.000Z',
  });

  async function montar() {
    const perms = new PermissionsService();
    perms.load({ [Permission.ALMACEN_PEDIDOS_VER]: true }, 'coordinador_embarques');
    const list = vi.fn(() => of(RESP()));
    const detail = vi.fn(() => NEVER);
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: AlmacenPedidosService, useValue: { list, detail, atorados: vi.fn(() => NEVER) } },
        { provide: PermissionsService, useValue: perms },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const texto = (): string => el.textContent?.replace(/\s+/g, ' ') ?? '';
    const chips = (): string[] => Array.from(el.querySelectorAll('.gp-chip')).map((b) => b.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    const ultimoFiltro = () => (list.mock.calls.at(-1) as unknown as [Record<string, unknown>])[0];
    return { fix, el, list, detail, texto, chips, ultimoFiltro };
  }

  it('⭐ pide la preventa del periodo y lista el PD- junto a los de Kepler', async () => {
    const { ultimoFiltro, texto } = await montar();
    expect(ultimoFiltro()['preventa']).toBe(true);
    expect(texto()).toContain('PD-000123');
    expect(texto()).toContain('UD4001-0000500');
    expect(texto()).toContain('Preventa');
  });

  it('⭐ los botones son por etapa y «Todos» cuadra con la lista (incluye el PD-)', async () => {
    const { chips } = await montar();
    expect(chips()).toEqual(['Por hacer 3', 'Todos 3', 'Autorizado 1', 'Surtiendo 1', 'Surtido 1']);
  });

  it('NEGATIVA: no hay botón para una etapa sin pedidos (Creado 0, En cola 0)', async () => {
    const { chips } = await montar();
    expect(chips().some((c) => c.startsWith('Creado') || c.startsWith('En cola'))).toBe(false);
  });

  it('elegir una etapa filtra por etapa (stage), no por estatus de Kepler', async () => {
    const { fix, ultimoFiltro } = await montar();
    fix.componentInstance.pickEtapa('surtido');
    expect(ultimoFiltro()['etapa']).toEqual(['surtido']);
    expect(ultimoFiltro()['estatus']).toBeUndefined();
  });

  // [GP.RF.22] El Tablero abre en «Por hacer» (decisión de Edgar, 2026-11-17); sustituye a la casilla
  // «Sólo autorizados en adelante».
  it('⭐ al entrar pide «Por hacer»: de autorizado a checado, sin creado ni embarcado', async () => {
    const { el, ultimoFiltro } = await montar();
    // [GP.14.2] (ley 16: cambio pedido por David, 2026-12-15) «Por hacer» suma «En posición» y «Cargado»: lo acomodado
    // o subido a la unidad sigue por hacer hasta que Kepler lo embarque; si no, desaparecería de la vista al acomodarlo.
    expect(ultimoFiltro()['etapa']).toEqual(['autorizado', 'en_cola', 'surtiendo', 'surtido', 'checando', 'checado', 'en_posicion', 'cargado']);
    expect(el.querySelector('.gp-chip.on')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Por hacer 3');
    expect(el.querySelector('p-checkbox')).toBeNull();
  });

  it('NEGATIVA: «Todos» no manda etapas (incluye creado y embarcado), y tocar el botón elegido no vuelve a pedir', async () => {
    const { fix, list, ultimoFiltro } = await montar();
    fix.componentInstance.pickEtapa(null);
    expect(ultimoFiltro()['etapa']).toEqual([]);
    const n = list.mock.calls.length;
    fix.componentInstance.pickEtapa(null);
    expect(list.mock.calls.length).toBe(n);
  });

  it('«Quitar filtros» regresa a «Por hacer», que no cuenta como filtro', async () => {
    const { fix, ultimoFiltro } = await montar();
    const c = fix.componentInstance;
    expect(c.hayFiltros()).toBe(false);
    c.pickEtapa('surtido');
    expect(c.hayFiltros()).toBe(true);
    c.limpiar();
    expect(c.etapa()).toBe('por_hacer');
    expect(ultimoFiltro()['etapa']).toHaveLength(8); // [GP.14.2] +en_posicion +cargado (ley 16, pedido por David)
  });

  it('⭐ si la Suite va adelante, la fila dice lo que Kepler aún tiene', async () => {
    const { texto } = await montar();
    expect(texto()).toContain('Kepler aún dice autorizado');
  });

  it('NEGATIVA: sin desfase, la fila no agrega aviso', async () => {
    const { fix } = await montar();
    expect(fix.componentInstance.desfaseTexto(KEPLER())).toBeNull();
    expect(fix.componentInstance.desfaseTexto(PD)).toBeNull();
  });

  it('⭐ un PD- abre su resumen sin pedir el detalle de Kepler, y lleva a la Mesa con el pedido', async () => {
    const { fix, detail } = await montar();
    fix.componentInstance.pick(PD);
    fix.detectChanges();
    expect(detail).not.toHaveBeenCalled();
    expect(fix.componentInstance.preventaSel()?.documento).toBe('PD-000123');
    const a = Array.from(document.querySelectorAll('a')).find((x) => x.textContent?.includes('Documento, cobro y recorrido'));
    expect(a?.getAttribute('href')).toBe('/almacen/pedidos/preventa?pedido=6f1c0f7e-0000-4000-8000-000000000123');
  });

  it('NEGATIVA: un pedido de Kepler sí pide su detalle y no muestra la liga a la Mesa', async () => {
    const { fix, detail } = await montar();
    fix.componentInstance.pick(KEPLER());
    fix.detectChanges();
    expect(detail).toHaveBeenCalledWith('01', 1, '0000500');
    expect(fix.componentInstance.preventaSel()).toBeNull();
  });
});

/**
 * `[GP.10.4b]` D2: la Consola de surtido es la segunda vista del Tablero (`?vista=fila`), sólo para
 * quien coordina (`ALMACEN_SURTIDO_COORDINAR`). En esa vista la lista no se pide: no se ve.
 */
describe('AlmacenPedidosComponent · vista «Fila de surtido» (GP.10.4b)', () => {
  const VACIA = (): WarehouseOrdersResponse => ({
    periodo: { from: '2026-11-01', to: '2026-11-30' },
    alcance: { todas: true, sucursales: [] },
    filtros: { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: true },
    conteos: [], conteos_etapa: [], totales: { pedidos: 0, renglones: 0, importe: 0 },
    items: [], truncado: false, generado_en: '2026-11-14T16:00:00.000Z',
  });

  async function abrir(url: string, permisos: Record<string, boolean>, resp: WarehouseOrdersResponse = VACIA()) {
    const perms = new PermissionsService();
    perms.load(permisos, 'encargado_tienda');
    const list = vi.fn(() => of(resp));
    const consolaAlmacenes = vi.fn(() => NEVER);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'almacen/pedidos', component: AlmacenPedidosComponent }]),
        { provide: AlmacenPedidosService, useValue: { list, detail: vi.fn(() => NEVER), atorados: vi.fn(() => NEVER) } },
        { provide: PermissionsService, useValue: perms },
        { provide: PickingService, useValue: { consolaAlmacenes } },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, AlmacenPedidosComponent);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const el = harness.routeNativeElement as HTMLElement;
    const vistas = (): string[] => Array.from(el.querySelectorAll('.gp-vista')).map((a) => `${a.textContent?.trim()}${a.getAttribute('aria-current') ? '*' : ''}`);
    return { harness, el, list, consolaAlmacenes, vistas };
  }
  const COORD = { [Permission.ALMACEN_PEDIDOS_VER]: true, [Permission.ALMACEN_SURTIDO_COORDINAR]: true };

  it('⭐ quien coordina ve las dos vistas; «Pedidos» abre por defecto y pide la lista', async () => {
    const { vistas, list, el } = await abrir('/almacen/pedidos', COORD);
    expect(vistas()).toEqual(['Pedidos*', 'Fila de surtido']);
    expect(list).toHaveBeenCalledTimes(1);
    expect(el.querySelector('app-almacen-surtido-consola')).toBeNull();
  });

  it('⭐ con ?vista=fila muestra la consola embebida (sin su título) y NO pide la lista', async () => {
    const { vistas, list, consolaAlmacenes, el } = await abrir('/almacen/pedidos?vista=fila', COORD);
    expect(vistas()).toEqual(['Pedidos', 'Fila de surtido*']);
    expect(list).not.toHaveBeenCalled();
    expect(el.querySelector('app-almacen-surtido-consola')).not.toBeNull();
    expect(consolaAlmacenes).toHaveBeenCalled();
    const h1 = Array.from(el.querySelectorAll('h1')).map((h) => h.textContent?.trim());
    expect(h1).toEqual(['Pedidos']);
    // En la fila no hay periodo: la fila es «hoy, por almacén».
    expect(el.querySelector('p-select.gp-periodo')).toBeNull();
  });

  it('[GP.RF.20] ⭐ el cambio de vista vive en la cabecera, junto al periodo, y no en un renglón propio', async () => {
    const { el } = await abrir('/almacen/pedidos', COORD);
    expect(el.querySelectorAll('nav.gp-vistas')).toHaveLength(1);
    const acciones = el.querySelector('header .gp-actions');
    expect(acciones?.querySelector('nav.gp-vistas')).not.toBeNull();
    expect(acciones?.querySelector('p-select.gp-periodo')).not.toBeNull();
  });

  it('[GP.RF.20] quien surte y coordina SIN ver el Tablero conserva el cambio de vista (y nada más del Tablero)', async () => {
    const { vistas, el } = await abrir('/almacen/pedidos', { [Permission.COMMERCIAL_PICKING_GESTIONAR]: true, [Permission.ALMACEN_SURTIDO_COORDINAR]: true });
    expect(vistas()).toEqual(['Pedidos*', 'Fila de surtido']);
    expect(el.querySelector('p-select.gp-periodo')).toBeNull();
    expect(el.querySelector('a.gp-surtir')).toBeNull();
  });

  it('[GP.RF.20] NEGATIVA: el surtidor que no coordina sigue sin cabecera de acciones', async () => {
    const { vistas, el } = await abrir('/almacen/pedidos', { [Permission.COMMERCIAL_PICKING_GESTIONAR]: true });
    expect(vistas()).toEqual([]);
    expect(el.querySelector('.gp-actions')).toBeNull();
  });

  it('volver a «Pedidos» pide la lista una vez', async () => {
    const { harness, list } = await abrir('/almacen/pedidos?vista=fila', COORD);
    await harness.navigateByUrl('/almacen/pedidos', AlmacenPedidosComponent);
    harness.detectChanges();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('[GP.10.4c] quien SÓLO coordina (sin tablero ni surtido; hoy nadie) cae directo en la fila, sin vistas ni lista', async () => {
    const { vistas, list, el } = await abrir('/almacen/pedidos', { [Permission.ALMACEN_SURTIDO_COORDINAR]: true });
    expect(vistas()).toEqual([]);
    expect(list).not.toHaveBeenCalled();
    expect(el.querySelector('app-almacen-surtido-consola')).not.toBeNull();
    expect(Array.from(el.querySelectorAll('h1')).map((h) => h.textContent?.trim())).toEqual(['Pedidos']);
  });

  it('[GP.10.4c] ⭐ ?origen=PREVENTA (de la ruta vieja de la Mesa) llega con el filtro puesto', async () => {
    const { list, harness } = await abrir('/almacen/pedidos?origen=PREVENTA', { [Permission.ALMACEN_PEDIDOS_VER]: true });
    expect(list).toHaveBeenCalledTimes(1);
    expect((list.mock.calls[0] as unknown as [{ origen: string | null }])[0].origen).toBe('PREVENTA');
    expect((harness.routeDebugElement?.componentInstance as AlmacenPedidosComponent).origen()).toBe('PREVENTA');
  });

  it('[GP.10.4c] NEGATIVA: un origen desconocido en la dirección no se aplica', async () => {
    const { list } = await abrir('/almacen/pedidos?origen=toString', { [Permission.ALMACEN_PEDIDOS_VER]: true });
    expect((list.mock.calls[0] as unknown as [{ origen: string | null }])[0].origen).toBeNull();
  });

  // [GP.RF.15] La liga «velos en el Tablero» de los atorados de la fila.
  type Filtro = { estatus?: string[]; etapa?: string[]; sucursal?: string | null; from?: string; to?: string; month?: string; origen?: string | null };
  const LIGA = '/almacen/pedidos?kepler_status=AUTORIZADO&branch=06&date_from=2026-08-15&date_to=2026-11-09';

  it('[GP.RF.15] ⭐ la liga de los atorados llega con el filtro de KEPLER, la sucursal y el rango puestos', async () => {
    const { list, el } = await abrir(LIGA, { [Permission.ALMACEN_PEDIDOS_VER]: true });
    expect(list).toHaveBeenCalledTimes(1);
    const f = (list.mock.calls[0] as unknown as [Filtro])[0];
    expect(f.estatus).toEqual(['AUTORIZADO']);
    expect(f.etapa).toEqual([]);
    expect(f.sucursal).toBe('06');
    expect([f.from, f.to, f.month]).toEqual(['2026-08-15', '2026-11-09', undefined]);
    expect(f.origen).toBeNull();
    // Dice qué filtro trae y se puede quitar.
    expect(el.textContent).toContain('Kepler sigue teniendo como autorizados');
    expect(el.querySelector('.gp-note button.gp-link')?.textContent?.trim()).toBe('Quitar este filtro');
  });

  // Lo encontró el recorrido en prod (2026-11-17): la lista pintaba 58 y la nota decía 1,885, porque
  // sumaba los conteos de los botones de etapa, que a propósito NO llevan el filtro de estatus.
  it('[GP.RF.15] NEGATIVA: la nota dice cuántos pedidos trae la lista (58), no los conteos de los botones (1,885)', async () => {
    const resp: WarehouseOrdersResponse = {
      ...VACIA(),
      totales: { pedidos: 58, renglones: 300, importe: 1000 },
      conteos_etapa: [{ etapa: 'autorizado', pedidos: 1500, con_desfase: 0 }, { etapa: 'embarcado', pedidos: 385, con_desfase: 0 }],
    };
    const { el } = await abrir(LIGA, { [Permission.ALMACEN_PEDIDOS_VER]: true }, resp);
    const nota = el.querySelector('.gp-note')?.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(nota).toContain(': 58.');
    expect(nota).not.toContain('1885');
    expect(nota).not.toContain('1,885');
  });

  it('[GP.RF.15] «Quitar este filtro» vuelve a pedir sin el estatus de Kepler', async () => {
    const { list, harness, el } = await abrir(LIGA, { [Permission.ALMACEN_PEDIDOS_VER]: true });
    (el.querySelector('.gp-note button.gp-link') as HTMLButtonElement).click();
    harness.detectChanges();
    expect(list).toHaveBeenCalledTimes(2);
    expect((list.mock.calls[1] as unknown as [Filtro])[0].estatus).toBeUndefined();
    expect(el.textContent).not.toContain('Kepler sigue teniendo como autorizados');
  });

  it.each([
    ['un estatus que la liga no manda', '/almacen/pedidos?kepler_status=CANCELADO&branch=06&date_from=2026-08-15&date_to=2026-11-09'],
    ['fechas invertidas', '/almacen/pedidos?kepler_status=AUTORIZADO&branch=06&date_from=2026-11-09&date_to=2026-08-15'],
    ['una fecha que no es fecha', '/almacen/pedidos?kepler_status=AUTORIZADO&branch=06&date_from=ayer&date_to=2026-11-09'],
    ['una sucursal mal escrita', '/almacen/pedidos?kepler_status=AUTORIZADO&branch=6x&date_from=2026-08-15&date_to=2026-11-09'],
  ])('[GP.RF.15] NEGATIVA: con %s no se aplica NADA de la liga (ni a medias)', async (_caso, url) => {
    const { list, el } = await abrir(url, { [Permission.ALMACEN_PEDIDOS_VER]: true });
    const f = (list.mock.calls[0] as unknown as [Filtro])[0];
    expect(f.estatus).toBeUndefined();
    expect(f.sucursal).toBeNull();
    expect(f.from).toBeUndefined();
    expect(el.textContent).not.toContain('Kepler sigue teniendo como autorizados');
  });

  it('NEGATIVA: sin la clave de coordinar no hay vistas, y ?vista=fila cae en «Pedidos»', async () => {
    const { vistas, list, consolaAlmacenes, el } = await abrir('/almacen/pedidos?vista=fila', { [Permission.ALMACEN_PEDIDOS_VER]: true });
    expect(vistas()).toEqual([]);
    expect(list).toHaveBeenCalledTimes(1);
    expect(el.querySelector('app-almacen-surtido-consola')).toBeNull();
    expect(consolaAlmacenes).not.toHaveBeenCalled();
  });
});

/**
 * `[GP.10.5]` La lista por páginas. Medido en prod el 2026-11-17: el mes en curso tenía 2,348 pedidos
 * y la respuesta se topaba en 2,000 (1.40 MB); 348 de preventa no se podían ver. Ahora viaja sólo la
 * página que se ve y el paginador llega a todos.
 */
describe('AlmacenPedidosComponent · lista por páginas (GP.10.5)', () => {
  type Fila = WarehouseOrdersResponse['items'][number];
  const FILA = (folio: string, extra: Partial<Fila> = {}): Fila => ({
    clave: `01-1-${folio}`, sucursal: '01', sucursal_nombre: 'Padre Hidalgo', serie: 1, folio,
    documento: `UD4001-${folio}`, fecha: '2026-11-17', hora: '09:00', origen: 'TELEMARK', estatus: 'AUTORIZADO',
    estatus_kepler: 'AUTORIZADO', cliente_code: 'C9', destino_nombre: 'ABARROTES LUPITA', destino_ciudad: 'ZAMORA',
    vendedor_code: null, vendedor_nombre: null, renglones: 4, volumen: [], importe: 1200, guia: null, transporte: null,
    chofer: null, resp_surtido: null, resp_checado: null, resp_embarque: null, horas_abierto: 5,
    etapa: 'autorizado', etapa_fuente: 'kepler', desfase: null, order_id: null, carretas: [], ...extra,
  });
  const RESP = (offset: number, extra: Partial<WarehouseOrdersResponse> = {}): WarehouseOrdersResponse => ({
    periodo: { from: '2026-11-01', to: '2026-11-30' },
    alcance: { todas: true, sucursales: [] },
    filtros: { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: true },
    conteos: [{ estatus: 'AUTORIZADO', pedidos: 2348, renglones: 9000, mas_antiguo_horas: 390 }],
    conteos_etapa: [{ etapa: 'autorizado', pedidos: 2348, con_desfase: 0 }],
    totales: { pedidos: 2348, renglones: 9000, importe: 100000, mas_antiguo_horas: 390 },
    items: [FILA(String(offset + 1).padStart(7, '0')), FILA(String(offset + 2).padStart(7, '0'))],
    truncado: false,
    pagina: { offset, limit: 200, total: 2348 },
    sucursales_periodo: [{ codigo: '01', nombre: 'Padre Hidalgo' }, { codigo: '08', nombre: 'Morelia Madero' }],
    generado_en: '2026-11-17T20:00:00.000Z',
    ...extra,
  });
  type Filtro = { limit?: number; offset?: number; etapa?: string[] };

  async function montar(list = vi.fn((f: Filtro) => of(RESP(f.offset ?? 0)))) {
    const perms = new PermissionsService();
    perms.load({ [Permission.ALMACEN_PEDIDOS_VER]: true }, 'coordinador_embarques');
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: AlmacenPedidosService, useValue: { list, detail: vi.fn(() => NEVER), atorados: vi.fn(() => NEVER) } },
        { provide: PermissionsService, useValue: perms },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const ultimo = () => (list.mock.calls.at(-1) as unknown as [Filtro])[0];
    return { fix, el, list, ultimo, c: fix.componentInstance };
  }

  it('⭐ pide la primera página de 200 y el paginador cuenta TODOS los del periodo, sin aviso de tope', async () => {
    const { el, ultimo, fix } = await montar();
    expect(ultimo()).toMatchObject({ limit: 200, offset: 0 });
    fix.detectChanges();
    expect(el.querySelector('.p-paginator')).not.toBeNull();
    expect(el.textContent).toContain('de 2348');
    expect(el.textContent).not.toContain('Se muestran los primeros');
  });

  it('otra página pide ese tramo y deja abierto el pedido del panel', async () => {
    const { c, ultimo, list } = await montar();
    const abierto = RESP(0).items[0];
    c.sel.set(abierto);
    c.onPagina({ first: 200, rows: 200 });
    expect(ultimo()).toMatchObject({ limit: 200, offset: 200 });
    expect(c.data()?.items[0].folio).toBe('0000201');
    expect(c.sel()).toBe(abierto);
    // La tabla avisa la página en que ya está (al nacer): no se vuelve a pedir.
    const n = list.mock.calls.length;
    c.onPagina({ first: 200, rows: 200 });
    expect(list.mock.calls.length).toBe(n);
  });

  it('NEGATIVA: cambiar un filtro regresa a la primera página (la 3 de otro filtro sería otra cosa)', async () => {
    const { c, ultimo } = await montar();
    c.onPagina({ first: 400, rows: 200 });
    expect(ultimo().offset).toBe(400);
    c.pickEtapa('autorizado');
    expect(ultimo()).toMatchObject({ offset: 0, etapa: ['autorizado'] });
  });

  it('«Actualizar» se queda en la misma página', async () => {
    const { c, ultimo } = await montar();
    c.onPagina({ first: 400, rows: 200 });
    c.refrescar();
    expect(ultimo().offset).toBe(400);
  });

  it('el más antiguo sin embarcar es el de TODO el filtro (del servidor), no el de la página', async () => {
    const { c } = await montar();
    expect(c.masAntiguo()).toBe(390);
  });

  it('NEGATIVA: con una API sin el campo, sale de lo que llegó (no de un cero inventado)', async () => {
    const { c } = await montar(vi.fn(() => of(RESP(0, { totales: { pedidos: 2, renglones: 8, importe: 2400 }, pagina: undefined }))));
    expect(c.masAntiguo()).toBe(5);
    expect(c.totalLista(c.data()!)).toBe(2);
  });

  it('las sucursales del selector son las del periodo, no sólo las de la página', async () => {
    const { c } = await montar();
    expect(c.sucursalOpts().map((o) => o.value)).toEqual([null, '01', '08']);
  });

  it('NEGATIVA: una respuesta vieja no pisa a la nueva', async () => {
    const pendientes: Array<Subject<WarehouseOrdersResponse>> = [];
    const list = vi.fn(() => { const s = new Subject<WarehouseOrdersResponse>(); pendientes.push(s); return s.asObservable(); });
    const { c } = await montar(list);
    c.onPagina({ first: 200, rows: 200 });
    pendientes[1].next(RESP(200));
    pendientes[0].next(RESP(0)); // la de la página 1 llega tarde
    expect(c.data()?.pagina?.offset).toBe(200);
  });
});

/** `[GP.10.5]` D4 en el pie y la leyenda del volumen. */
describe('AlmacenPedidosComponent · importe por destino y leyenda (GP.10.5)', () => {
  type Fila = WarehouseOrdersResponse['items'][number];
  const FILA = (folio: string, volumen: Fila['volumen']): Fila => ({
    clave: `01-1-${folio}`, sucursal: '01', sucursal_nombre: 'Padre Hidalgo', serie: 1, folio,
    documento: `UD4001-${folio}`, fecha: '2026-11-17', hora: '09:00', origen: 'SUCURSAL', estatus: 'AUTORIZADO',
    estatus_kepler: 'AUTORIZADO', cliente_code: 'TI004', destino_nombre: 'TRASPASO MORELIA ABASTOS', destino_ciudad: null,
    vendedor_code: null, vendedor_nombre: null, renglones: 4, volumen, importe: 1200, guia: null, transporte: null,
    chofer: null, resp_surtido: null, resp_checado: null, resp_embarque: null, horas_abierto: 5,
    etapa: 'autorizado', etapa_fuente: 'kepler', desfase: null, order_id: null, carretas: [],
  });
  const RESP = (totales: WarehouseOrdersResponse['totales'], items: Fila[]): WarehouseOrdersResponse => ({
    periodo: { from: '2026-11-01', to: '2026-11-30' },
    alcance: { todas: false, sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] },
    filtros: { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: true },
    conteos: [], conteos_etapa: [{ etapa: 'autorizado', pedidos: items.length, con_desfase: 0 }],
    totales, items, truncado: false, pagina: { offset: 0, limit: 200, total: items.length },
    generado_en: '2026-11-17T20:00:00.000Z',
  });
  async function montar(resp: WarehouseOrdersResponse) {
    const perms = new PermissionsService();
    perms.load({ [Permission.ALMACEN_PEDIDOS_VER]: true }, 'coordinador_embarques');
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: AlmacenPedidosService, useValue: { list: vi.fn(() => of(resp)), detail: vi.fn(() => NEVER), atorados: vi.fn(() => NEVER) } },
        { provide: PermissionsService, useValue: perms },
      ],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    return { el, pie: () => el.querySelector('.gp-foot')?.textContent?.replace(/\s+/g, ' ').trim() ?? '', c: fix.componentInstance };
  }
  const VOL: Fila['volumen'] = [{ unidad: 'CJA', cantidad: 16 }, { unidad: '500', cantidad: 6 }, { unidad: 'PAQ', cantidad: 58 }];

  it('⭐ D4: el pie separa lo que va a clientes, el traspaso a sucursales y la carga a ruta', async () => {
    const { pie } = await montar(RESP({ pedidos: 3, renglones: 12, importe: 35300000, importe_por_destino: { clientes: 11150000, traspaso_sucursal: 22100000, carga_ruta: 2050000 } }, [FILA('0000001', VOL)]));
    expect(pie()).toContain('a clientes');
    expect(pie()).toContain('traspaso a sucursales');
    expect(pie()).toContain('carga a ruta');
    // El total junto ya no aparece como una sola cifra (35.3 M «de venta»).
    expect(pie()).not.toMatch(/35,300,000/);
  });

  it('una parte en cero no se pinta', async () => {
    const { pie } = await montar(RESP({ pedidos: 1, renglones: 4, importe: 500, importe_por_destino: { clientes: 500, traspaso_sucursal: 0, carga_ruta: 0 } }, [FILA('0000001', VOL)]));
    expect(pie()).toContain('a clientes');
    expect(pie()).not.toContain('traspaso a sucursales');
  });

  it('NEGATIVA: con una API sin las partes, el pie sigue con el total de siempre', async () => {
    const { pie } = await montar(RESP({ pedidos: 1, renglones: 4, importe: 500 }, [FILA('0000001', VOL)]));
    expect(pie()).not.toContain('a clientes');
    expect(pie()).toContain('500');
  });

  // [GP.RF.22] La leyenda deja de ser un renglón bajo la lista: va al «?» de la cabecera (tema
  // `almacen-pedidos` del diccionario), con las etapas, las columnas y el importe.
  it('⭐ el gramaje no se lee como número, y cantidad y unidad no se parten al bajar de renglón', async () => {
    const { el, c } = await montar(RESP({ pedidos: 1, renglones: 4, importe: 500 }, [FILA('0000001', VOL)]));
    expect(c.volumenTexto(VOL)).toBe('16 CJA · 58 PAQ · 6 de 500');
    expect(el.querySelector('.gp-leyenda')).toBeNull();
    expect(el.querySelector('app-context-help[topic="almacen-pedidos"]')).not.toBeNull();
  });

  it('NEGATIVA: el volumen ya no lleva la clase que le impedía partirse (y lo encimaba sobre la etapa)', async () => {
    const { el } = await montar(RESP({ pedidos: 1, renglones: 4, importe: 500 }, [FILA('0000001', VOL)]));
    const vol = el.querySelector('.gp-vol');
    expect(vol).not.toBeNull();
    expect(vol?.classList.contains('num')).toBe(false);
  });

  it('las columnas son 6 (Abierto va bajo la fecha y la guía bajo la etapa)', async () => {
    const fila = { ...FILA('0000001', VOL), guia: '0002066' };
    const { el } = await montar(RESP({ pedidos: 1, renglones: 4, importe: 500 }, [fila]));
    expect(Array.from(el.querySelectorAll('th')).map((t) => t.textContent?.trim())).toEqual(['Pedido', 'Fecha', 'Cliente / destino', 'Reng. · volumen', 'Etapa', 'Importe']);
    const texto = el.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(texto).toContain('hace 5 h');
    expect(texto).toContain('guía 0002066');
  });

  it('[GP.11.5] la carreta del pedido va bajo la etapa, como la guía (sin columna nueva)', async () => {
    const fila = { ...FILA('0000001', VOL), carretas: ['C07'] };
    const { el } = await montar(RESP({ pedidos: 1, renglones: 4, importe: 500 }, [fila]));
    expect(el.textContent?.replace(/s+/g, ' ')).toContain('carreta C07');
    expect(el.querySelectorAll('th')).toHaveLength(6);
  });

  it('NEGATIVA: sin carreta la fila no dice «carreta»', async () => {
    const { el } = await montar(RESP({ pedidos: 1, renglones: 4, importe: 500 }, [FILA('0000001', VOL)]));
    expect(el.textContent).not.toContain('carreta');
  });
});

/** `[GP.RF.22]` El tema del «?» existe y dice lo que la pantalla hace. */
describe('AlmacenPedidosComponent · ayuda «almacen-pedidos» (GP.RF.22)', () => {
  it('existe, con las etapas, las unidades y las tres partes del importe', async () => {
    const { CONTEXT_HELP } = await import('../../../shared/context-help/context-help.dictionary');
    const t = CONTEXT_HELP['almacen-pedidos'];
    expect(t).toBeDefined();
    const terminos = (t.groups ?? []).flatMap((g) => g.entries.map((e) => e.term));
    for (const x of ['Por hacer', 'Todos', 'CJA, BTO, CUB, PAQ, PZA, KG', '«de 500», «de 250»', 'A clientes', 'Traspaso a sucursales', 'Carga a ruta']) {
      expect(terminos).toContain(x);
    }
    expect(new Set(terminos).size).toBe(terminos.length);
    expect(t.intro).toMatch(/sólo lectura/);
  });
});

describe('[GP.RF.16] El Tablero dice cuántos pedidos nadie va a surtir', () => {
  const RESP = (): WarehouseOrdersResponse => ({
    periodo: { from: '2026-11-01', to: '2026-11-30' },
    alcance: { todas: true, sucursales: [] },
    filtros: { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: false },
    conteos: [],
    conteos_etapa: [],
    totales: { pedidos: 0, renglones: 0, importe: 0 },
    items: [],
    truncado: false,
    generado_en: '2026-11-18T20:00:00.000Z',
  });
  const ATORADOS = (p: Partial<WarehouseOrdersAtorados> = {}): WarehouseOrdersAtorados => ({
    ventana_desde: '2026-11-11', hasta: '2026-11-10', pedidos: 396, desde: '2025-11-29',
    sucursales: [{ codigo: '05', nombre: 'Zamora Centro', pedidos: 288, desde: '2026-03-19' }, { codigo: '02', nombre: 'Canindo', pedidos: 108, desde: '2025-11-29' }],
    ...p,
  });

  async function montar(atorados: () => unknown, permisos: Record<string, boolean> = { [Permission.ALMACEN_PEDIDOS_VER]: true }) {
    const perms = new PermissionsService();
    perms.load(permisos, 'almacenista');
    const api = { list: vi.fn(() => of(RESP())), detail: vi.fn(() => NEVER), atorados: vi.fn(atorados) };
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [provideRouter([]), { provide: AlmacenPedidosService, useValue: api }, { provide: PermissionsService, useValue: perms }],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    return { fix, el, api, texto: () => el.textContent?.replace(/\s+/g, ' ') ?? '' };
  }

  it('⭐ el aviso dice cuántos, desde cuándo y dónde se concentran; «Velos» lleva a la lista con la misma frontera', async () => {
    const { el, texto } = await montar(() => of(ATORADOS()));
    expect(texto()).toContain('396 pedidos siguen autorizados en Kepler desde el 29/11/2025');
    expect(texto()).toContain('en 2 sucursales (288 en Zamora Centro)');
    const liga = Array.from(el.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Velos') as HTMLAnchorElement;
    expect(liga).toBeTruthy();
    expect(liga.getAttribute('href')).toContain('kepler_status=AUTORIZADO');
    expect(liga.getAttribute('href')).toContain('date_from=2025-11-29');
    expect(liga.getAttribute('href')).toContain('date_to=2026-11-10');
  });

  it('con una sola sucursal, la liga la fija', async () => {
    const { el } = await montar(() => of(ATORADOS({ pedidos: 26, desde: '2026-09-21', sucursales: [{ codigo: '08', nombre: 'Morelia Abastos', pedidos: 26, desde: '2026-09-21' }] })));
    const liga = Array.from(el.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Velos') as HTMLAnchorElement;
    expect(liga.getAttribute('href')).toContain('branch=08');
  });

  it('NEGATIVA: sin atorados no hay aviso', async () => {
    const { texto } = await montar(() => of(ATORADOS({ pedidos: 0, desde: null, sucursales: [] })));
    expect(texto()).not.toContain('siguen autorizados');
  });

  it('NEGATIVA: si no se pudo contar, lo dice (no se dibuja como cero)', async () => {
    const { texto } = await montar(() => throwError(() => ({ status: 500 })));
    expect(texto()).toContain('No se pudo contar los pedidos que siguen autorizados en Kepler');
  });

  it('quien sólo surte no lo pide', async () => {
    const { api } = await montar(() => of(ATORADOS()), { [Permission.COMMERCIAL_PICKING_GESTIONAR]: true });
    expect(api.atorados).not.toHaveBeenCalled();
  });
});

describe('[GP.RF.21] La preventa a un toque, con su número', () => {
  const RESP = (conteos_origen?: Array<{ origen: string; pedidos: number }>): WarehouseOrdersResponse => ({
    periodo: { from: '2026-11-01', to: '2026-11-30' },
    alcance: { todas: true, sucursales: [] },
    filtros: { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: true },
    conteos: [], conteos_etapa: [], conteos_origen,
    totales: { pedidos: 0, renglones: 0, importe: 0 },
    items: [], truncado: false, generado_en: '2026-11-18T20:00:00.000Z',
  });
  async function montar(resp: WarehouseOrdersResponse) {
    const perms = new PermissionsService();
    perms.load({ [Permission.ALMACEN_PEDIDOS_VER]: true }, 'almacenista');
    const api = { list: vi.fn(() => of(resp)), detail: vi.fn(() => NEVER), atorados: vi.fn(() => NEVER) };
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [provideRouter([]), { provide: AlmacenPedidosService, useValue: api }, { provide: PermissionsService, useValue: perms }],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const chip = () => Array.from(el.querySelectorAll('button.gp-chip')).find((b) => /^Preventa/.test(b.textContent?.trim() ?? '')) as HTMLButtonElement | undefined;
    return { fix, api, chip };
  }

  it('⭐ el botón dice cuántos hay y, al tocarlo, la lista pide sólo la preventa', async () => {
    const { fix, api, chip } = await montar(RESP([{ origen: 'PREVENTA', pedidos: 37 }, { origen: 'TELEMARK', pedidos: 12 }]));
    expect(chip()?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Preventa 37');
    chip()!.click();
    fix.detectChanges();
    const ult = api.list.mock.calls.at(-1)![0] as { origen?: string | null };
    expect(ult.origen).toBe('PREVENTA');
    expect(chip()?.getAttribute('aria-pressed')).toBe('true');
  });

  it('NEGATIVA: con una API anterior (sin conteos_origen) no se pinta un número inventado', async () => {
    const { chip } = await montar(RESP(undefined));
    expect(chip()).toBeUndefined();
  });
});

/**
 * `[MCP.39]` La caja de la ruta vecinal ve el Tablero recortado a su preventa (`ALMACEN_PEDIDOS_PREVENTA_VER`
 * sin `ALMACEN_PEDIDOS_VER`). El recorte lo hace el servidor; la pantalla quita lo que con un solo origen no
 * decide nada, no pide los atorados de Kepler y DICE que está viendo sólo la preventa.
 */
describe('[MCP.39] El Tablero sólo de preventa', () => {
  const RESP = (): WarehouseOrdersResponse => ({
    periodo: { from: '2026-12-01', to: '2026-12-31' },
    alcance: { todas: false, sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] },
    filtros: { estatus: [], etapa: [], origen: 'PREVENTA', sucursal: null, q: null, preventa: true },
    conteos: [], conteos_etapa: [], conteos_origen: [{ origen: 'PREVENTA', pedidos: 12 }],
    totales: { pedidos: 0, renglones: 0, importe: 0 },
    items: [], truncado: false, generado_en: '2026-12-05T20:00:00.000Z',
  });
  const VECINAL = { [Permission.ALMACEN_PEDIDOS_PREVENTA_VER]: true, [Permission.PREVENTA_GUIAS_GESTIONAR]: true };

  async function montar(permisos: Record<string, boolean>, rol = 'cajero') {
    const perms = new PermissionsService();
    perms.load(permisos, rol);
    const api = { list: vi.fn(() => of(RESP())), detail: vi.fn(() => NEVER), atorados: vi.fn(() => NEVER) };
    await TestBed.configureTestingModule({
      imports: [AlmacenPedidosComponent],
      providers: [provideRouter([]), { provide: AlmacenPedidosService, useValue: api }, { provide: PermissionsService, useValue: perms }],
    }).compileComponents();
    const fix = TestBed.createComponent(AlmacenPedidosComponent);
    fix.detectChanges();
    const el = fix.nativeElement as HTMLElement;
    const chipPreventa = () => Array.from(el.querySelectorAll('button.gp-chip')).find((b) => /^Preventa/.test(b.textContent?.trim() ?? ''));
    return { el, api, chipPreventa, texto: () => el.textContent?.replace(/\s+/g, ' ') ?? '' };
  }

  it('⭐ ve el Tablero (no la vista del surtidor): etapas, búsqueda e importe, y dice que es sólo la preventa de su sucursal', async () => {
    const { el, api, texto } = await montar(VECINAL);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(Array.from(el.querySelectorAll('h1')).map((h) => h.textContent?.trim())).toEqual(['Pedidos']);
    expect(el.querySelector('input.gp-q')).not.toBeNull();
    expect(texto()).toContain('Viendo sólo la preventa de tu sucursal:');
    expect(texto()).toContain('Padre Hidalgo');
    expect(texto()).toContain('Importe');
  });

  it('sin selector ni chip de origen, sin «Kepler leído» y sin pedir los atorados de Kepler', async () => {
    const { el, api, chipPreventa, texto } = await montar(VECINAL);
    expect(el.querySelector('p-select[ariaLabel="Origen"]')).toBeNull();
    expect(chipPreventa()).toBeUndefined();
    expect(texto()).not.toContain('Kepler leído');
    expect(api.atorados).not.toHaveBeenCalled();
  });

  it('NEGATIVA: con la clave del Tablero completo manda ésa — vuelven el origen, «Kepler leído» y los atorados', async () => {
    const { el, api, chipPreventa, texto } = await montar({ ...VECINAL, [Permission.ALMACEN_PEDIDOS_VER]: true }, 'encargado_tienda');
    expect(el.querySelector('p-select[ariaLabel="Origen"]')).not.toBeNull();
    expect(chipPreventa()).toBeDefined();
    expect(texto()).toContain('Kepler leído');
    expect(texto()).not.toContain('Viendo sólo la preventa');
    expect(api.atorados).toHaveBeenCalledTimes(1);
  });
});
