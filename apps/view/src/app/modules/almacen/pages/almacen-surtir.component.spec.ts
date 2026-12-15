import { AlertsSocketService } from '../../dashboard/command-center/alerts-socket.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, input, output, type OnInit } from '@angular/core';
import { SurtirCarretaComponent } from '../components/surtir-carreta.component';
import { ActivatedRoute, convertToParamMap, provideRouter, Router, UrlTree, type ParamMap } from '@angular/router';
import { Location } from '@angular/common';
import { BehaviorSubject, NEVER, of, Subject, throwError } from 'rxjs';
import { MessageService } from 'primeng/api';
import type {
  PickerTakeNextResponse, PickerWave, PickerWaveLine, PresalePickDetail, PresalePickInboxResponse, PresalePickInboxRow,
} from '@megadulces/contracts';
import { AlmacenSurtirComponent } from './almacen-surtir.component';

/** [GP.11.5] Lo que contesta el paso de la carreta: por omisión, que la ola ya tiene carreta. */
let carretaLista = true;
@Component({ selector: 'app-surtir-carreta', standalone: true, template: '<p class="sc-sustituta">paso de la carreta</p>' })
class CarretaSustituta implements OnInit {
  readonly warehouseId = input<string>('');
  readonly waveId = input<string>('');
  readonly pedido = input<string>('');
  readonly listo = output<boolean>();
  ngOnInit(): void { this.listo.emit(carretaLista); }
}
import { PickingService } from '../../reparto/picking.service';
import { PresalePickingService } from '../presale-picking.service';
import { AuthService } from '../../../core/services/auth.service';
import { UsoService } from '../../../core/services/uso.service';
import { EtiquetaPedidoService } from '../etiqueta-pedido.service';
/** `[MCP.36]` La impresión pasa por el servicio que pone la liga en el QR. */
const etq = { imprimir: vi.fn((_d: unknown, _done?: () => void) => Promise.resolve<'con_liga' | 'sin_liga'>('con_liga')) };

// [MCP.32] La impresión real abre el diálogo del navegador: aquí sólo se mira con qué datos se pide.
vi.mock('../pedido-etiqueta-impresion', async (orig) => ({
  ...(await orig<typeof import('../pedido-etiqueta-impresion')>()),
  imprimirTicketPedido: vi.fn(() => Promise.resolve()),
}));
import { ClientesNuevosService } from '../clientes-nuevos.service';
import { sumarDiasIso } from '../pedidos-por-dia';
import { todayMx } from '../../../core/utils/mx-date';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/** [MCP.3.1] Un pedido de Sucursal (app de vendor) en la lista del surtidor. */
const PV = (p: Partial<PresalePickInboxRow> = {}): PresalePickInboxRow => ({
  order_id: 'o-rosy', code: 'PD-2026-00082', customer_name: 'ABARROTES ROSY', seller_name: 'Vendedora Prueba',
  warehouse_id: 'w-ph', warehouse_name: 'Padre Hidalgo', requested_delivery_date: '2026-10-19',
  bucket: 'hoy', days_late: 0, arrived_at: '2026-10-19T19:12:00.000Z', lines: 2, total: 475.44,
  state: 'nuevo', started: null, finished: null, unseen: true, ...p,
});

const BANDEJA = (data: PresalePickInboxRow[] = [
  PV(),
  // [MCP.24] Atrasado de verdad: se prometió para el sábado 17 y hoy es lunes 19.
  PV({ order_id: 'o-vero', code: 'PD-2026-00070', customer_name: 'VERO VASCO', days_late: 2, requested_delivery_date: '2026-10-17' }),
  PV({ order_id: 'o-esc', code: 'PD-2026-00083', customer_name: 'ESCUELA AMARILLA', bucket: 'manana', requested_delivery_date: '2026-10-20' }),
  PV({ order_id: 'o-otra', code: 'PD-2026-00090', customer_name: 'DE OTRA SUCURSAL', warehouse_id: 'w-lp' }),
  PV({ order_id: 'o-hecho', code: 'PD-2026-00060', customer_name: 'YA SURTIDO', state: 'completo' }),
]): PresalePickInboxResponse => ({ today: '2026-10-19', counts: { hoy: 2, manana: 1, proximos: 0 }, scope: 'propios', data });

const DETALLE = (): PresalePickDetail => ({
  order: PV({ state: 'surtiendo', started: { user_id: 'yo', name: 'Ángel Cisneros', at: '2026-10-19T19:30:00.000Z' } }),
  lines: [
    { line_id: 'pl1', product_id: 'p1', sku: '70012', barcode: '7500000000012', product_name: 'BOMBON GRANDE', qty: 5, unit: 'PAQ', factor: 1, picked: null },
    { line_id: 'pl2', product_id: 'p2', sku: '99124', barcode: null, product_name: 'SALSA MAGA', qty: 2, unit: 'CJA', factor: 12, picked: null },
  ],
});

/**
 * `[GP.3b]` La pantalla del surtidor, montada de verdad (plantilla + signals) con el servidor
 * simulado. Recorre lo que hace una persona con el celular en la mano: retomar, tomar, marcar
 * Completo / Faltante / No había, corregir, cerrar, quedarse sin trabajo y los errores.
 *
 * Se prueba por la PANTALLA (botones, textos, deshabilitados) y no sólo por los métodos: un
 * botón que se pinta pero no hace nada, o que queda habilitado cuando no debe, es justo el tipo
 * de defecto que `tsc` no ve.
 */

/** Lo que devuelve GET /reparto/surtido/almacenes: sólo sucursales de 2 dígitos del alcance. */
const ALMACENES = [
  { id: 'w-ph', code: '01', nombre: 'Padre Hidalgo' },
  { id: 'w-lp', code: '02', nombre: 'La Piedad Abastos' },
];

const L = (p: Partial<PickerWaveLine> = {}): PickerWaveLine => ({
  id: 'l1',
  product_id: 'p1',
  product_name: 'CHOC RANITA CROA',
  sku: '70034',
  barcode: '7501234567890',
  qty_requested: 75,
  qty_unit: 'KG',
  unidad_mixta: false,
  qty_presentacion: 3,
  unidad_presentacion: 'BTO',
  qty_picked: null,
  status: 'pendiente',
  bin_code: null,
  note: null,
  existencia: 300,
  existencia_unidad: 'KG',
  aviso_caja: null,
  ...p,
});

const OLA = (lines: PickerWaveLine[] = [L()]): PickerWave => ({
  id: 'ola-1',
  code: 'W-2026-00001',
  warehouse_id: 'w-ph',
  status: 'en_surtido',
  notes: null,
  started_at: '2026-10-08T15:00:00.000Z',
  pedidos: ['UD4001-0002840'],
  existencia_al: new Date(Date.now() - 42 * 60000).toISOString(),
  lines,
});

/** [GP.ST.1] Lo que devuelve la lista del surtidor: uno libre y otro de otra persona, los dos de hoy. */
const LISTA = () => {
  const hoy = todayMx();
  const base = { sucursal: '01', serie: 1, origen: 'TELEMARK', cliente_code: 'C', vendedor_code: 'V', vendedor_nombre: 'Vendedora de prueba',
    lines: 3, total: 100, sin_catalogo: 0, wave_id: null, wave_code: null, tomado_por: null, tomado_desde: null, pedidos_en_ola: 0 };
  return {
    sucursal: '01', desde: hoy, atorados: { count: 0, desde: null },
    data: [
      { ...base, id: 'p1', folio: '0099777', code: 'UD4001-0099777', fecha: hoy, hora: '09:00', customer_name: 'Abarrotes de prueba', estado: 'libre' },
      { ...base, id: 'p2', folio: '0099778', code: 'UD4001-0099778', fecha: hoy, hora: '09:30', customer_name: 'Tienda de prueba', estado: 'tomado',
        tomado_por: 'Otra persona', tomado_desde: new Date().toISOString(), wave_id: 'w9', pedidos_en_ola: 1 },
    ],
  };
};

const ASIGNADA = (ola: PickerWave = OLA(), extra: Partial<PickerTakeNextResponse> = {}): PickerTakeNextResponse =>
  ({ estado: 'asignada', ya_era_tuya: false, ola, atoradas: [], ...extra }) as PickerTakeNextResponse;

describe('AlmacenSurtirComponent · la pantalla del surtidor (GP.3b)', () => {
  let fix: ComponentFixture<AlmacenSurtirComponent>;
  let c: AlmacenSurtirComponent;
  let api: {
    misOlas: ReturnType<typeof vi.fn>;
    tomarSiguiente: ReturnType<typeof vi.fn>;
    listaSurtidor: ReturnType<typeof vi.fn>;
    tomarPedido: ReturnType<typeof vi.fn>;
    pick: ReturnType<typeof vi.fn>;
    finish: ReturnType<typeof vi.fn>;
    almacenesSurtido: ReturnType<typeof vi.fn>;
  };
  let user: { warehouse_code?: string; sub?: string } | null;
  // [GP.RF.23] el canal de incidentes: un cierre rechazado deja su motivo.
  let uso: { reportarIncidente: ReturnType<typeof vi.fn> };
  let pv: Record<'inbox' | 'detail' | 'start' | 'finish' | 'routes' | 'routeStart' | 'otherUnits' | 'substitutes' | 'reportEmpty', ReturnType<typeof vi.fn>>;
  /** [MCP.3.8] El aviso de clientes nuevos sin clave de Kepler. */
  let cn: { resumen: ReturnType<typeof vi.fn> };
  let qp$: BehaviorSubject<ParamMap>;

  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  /** La cantidad como la oyen y la leen: número y unidad van en piezas separadas para verse grandes. */
  const cantidades = (): string[] =>
    Array.from(el().querySelectorAll('.sr-cant')).map((n) => n.getAttribute('aria-label') ?? '');
  const boton =(t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t)) as
      | HTMLButtonElement
      | undefined;
  const clic = (t: string): void => {
    const b = boton(t);
    if (!b) throw new Error(`no hay botón «${t}»`);
    b.click();
    fix.detectChanges();
  };

  /**
   * `origen`: la pantalla SIEMPRE abre en Sucursal ([MCP.3.6]). Las pruebas del surtido de olas
   * (Telemarketing) lo eligen como lo haría el surtidor; `'abre'` deja la pestaña con la que abre.
   */
  async function montar(query: Record<string, string> = {}, origen: 'TELEMARK' | 'abre' = 'TELEMARK'): Promise<void> {
    // [GP.RF.38] El historial: `qp$.next(...)` hace lo que el router cuando el celular va «atrás».
    qp$ = new BehaviorSubject<ParamMap>(convertToParamMap(query));
    uso = { reportarIncidente: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [AlmacenSurtirComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) }, queryParamMap: qp$ } },
        { provide: PickingService, useValue: api },
        { provide: PresalePickingService, useValue: pv },
        { provide: AuthService, useValue: { user: () => user } },
        { provide: ClientesNuevosService, useValue: cn },
        { provide: UsoService, useValue: uso },
        { provide: EtiquetaPedidoService, useValue: etq },
        { provide: AlertsSocketService, useValue: { connect: () => undefined, alert$: new Subject<{ type: string }>() } },
      ],
    })
      .overrideComponent(AlmacenSurtirComponent, { remove: { imports: [SurtirCarretaComponent] }, add: { imports: [CarretaSustituta] } })
      .compileComponents();
    fix = TestBed.createComponent(AlmacenSurtirComponent);
    c = fix.componentInstance;
    fix.detectChanges();
    if (origen === 'TELEMARK' && !query['pedido']) {
      c.elegirOrigen('TELEMARK');
      fix.detectChanges();
    }
  }

  beforeEach(() => {
    try {
      localStorage.clear();
    } catch {
      /* sin almacenamiento */
    }
    user = { warehouse_code: '01', sub: 'yo' };
    carretaLista = true;
    cn = { resumen: vi.fn(() => of({ scope: 'propios', customers: 0, order_ids: [] })) };
    pv = {
      inbox: vi.fn(() => of(BANDEJA())),
      // [MCP.3.6] Sin rutas hoy, salvo que la prueba diga otra cosa.
      routes: vi.fn(() => of({ today: '2026-10-19', data: [], scope: 'propios' })),
      routeStart: vi.fn(() => of({})),
      detail: vi.fn(() => of(DETALLE())),
      otherUnits: vi.fn(() => of({ for_line_id: '', product_id: '', product_name: '', ordered: 0, unit: 'PZA', factor: 1, units: [] })),
      substitutes: vi.fn(() => of({ for_line_id: '', for_product_name: '', missing: 0, unit: 'PZA', data: [] })),
      // [MCP.27] El aviso «no hubo nada»: el pedido queda por cancelar.
      reportEmpty: vi.fn(() => of(PV({ state: 'por_cancelar' }))),
      start: vi.fn(() => of(DETALLE().order)),
      finish: vi.fn(() => of({
        order_id: 'o-rosy', outcome: 'con_faltantes',
        report: { removed: [{ product_name: 'SALSA MAGA', unit: 'CJA', ordered: 2, picked: 0 }], adjusted: [], total_before: 475.44, total_after: 161.4 },
      })),
    };
    api = {
      misOlas: vi.fn(() => of([])),
      tomarSiguiente: vi.fn(() => of(ASIGNADA())),
      // [GP.ST.1] La lista del surtidor: dos pedidos de hoy, uno libre y otro que surte otra persona.
      listaSurtidor: vi.fn(() => of(LISTA())),
      tomarPedido: vi.fn(() => of(ASIGNADA())),
      pick: vi.fn((_w: string, lineId: string, dto: { qty_picked: number; status?: string }) => {
        const st = dto.status ?? (dto.qty_picked === 0 ? 'agotado' : dto.qty_picked < 75 ? 'faltante' : 'surtido');
        return of({ id: lineId, qty_picked: dto.qty_picked, status: st });
      }),
      finish: vi.fn(() => of({ id: 'ola-1', status: 'surtida', cambios_en_kepler: [] })),
      almacenesSurtido: vi.fn(() => of(ALMACENES)),
    };
  });

  afterEach(() => TestBed.resetTestingModule());

  // ── Arranque ────────────────────────────────────────────────────────────────────────────

  it('monta, y sin ola pendiente queda lista para tomar trabajo', async () => {
    await montar();
    expect(c.fase()).toBe('listo');
    expect(boton('Tomar el que más urge')).toBeTruthy();
  });

  it('sólo ofrece sucursales Kepler (código de 2 dígitos): ni camiones ni sub-almacenes de ruta', async () => {
    await montar();
    expect(c.almacenes().map((a) => a.code)).toEqual(['01', '02']);
  });

  it('el almacén por omisión es el de la ficha del usuario', async () => {
    await montar();
    expect(c.almacenId()).toBe('w-ph');
    expect(texto()).toContain('Padre Hidalgo');
  });

  it('[GP.ST.1] sin almacén en la ficha ni guardado, no hay botón apagado: dice que elija su almacén (prueba negativa)', async () => {
    user = {};
    await montar();
    expect(c.almacenId()).toBe('');
    expect(boton('Tomar')).toBeUndefined();
    expect(api.listaSurtidor).not.toHaveBeenCalled();
    expect(texto()).toContain('Elige tu almacén para ver los pedidos que te tocan');
  });

  // Con UN solo almacén no hay selector: pedir «Elige tu almacén» dejaba al surtidor sin salida (simulador, 2026-12-13).
  it.each([
    ['sin almacén en la ficha', {}],
    ['con un almacén en la ficha que no es el que le toca', { warehouse_code: '02' }],
  ])('⭐ con un solo almacén y %s, toma ése y muestra sus pedidos (no «Elige tu almacén» sin con qué elegir)', async (_c, u) => {
    user = u;
    api.almacenesSurtido = vi.fn(() => of([ALMACENES[0]]));
    await montar();
    expect(c.almacenId()).toBe('w-ph');
    expect(el().querySelector('#sr-alm')).toBeNull();
    expect(texto()).not.toContain('Elige tu almacén');
    expect(api.listaSurtidor).toHaveBeenCalled();
    expect(texto()).toContain('Padre Hidalgo');
  });

  // [GP.RF.27] Decisión de Edgar (2026-11-17): lo de Telemarketing a medias se AVISA, no se retoma solo.
  // Antes abrir la pantalla escribía (`waves/next`, hasta 21 s) y la lista de preventa esperaba detrás.
  it('⭐ si ya traía una ola, NO la retoma sola: avisa, y «Continuar» la retoma con tomarSiguiente (que la arranca)', async () => {
    api.misOlas = vi.fn(() => of([OLA()]));
    api.tomarSiguiente = vi.fn(() => of(ASIGNADA(OLA(), { ya_era_tuya: true })));
    await montar();
    expect(api.tomarSiguiente).not.toHaveBeenCalled();
    expect(c.fase()).toBe('listo');
    // [GP.RF.35] En un renglón: el folio y cuántos pedidos, no la lista de folios (medido: 12 folios, ~240 px).
    expect(el().querySelector('.sr-medias')?.textContent?.replace(/\s+/g, ' ')).toMatch(/Telemarketing a medias: \S+ · \d+ pedidos?/);
    clic('Continuar');
    expect(api.tomarSiguiente).toHaveBeenCalledWith({ warehouse_id: 'w-ph', origen: 'TELEMARK' });
    expect(c.fase()).toBe('surtiendo');
  });

  it('[GP.RF.27] NEGATIVA: la lista de preventa no espera a «mis surtidos» de Telemarketing', async () => {
    api.misOlas = vi.fn(() => NEVER);
    await montar();
    expect(c.fase()).toBe('listo');
    expect(pv.inbox).toHaveBeenCalled();
    expect(api.tomarSiguiente).not.toHaveBeenCalled();
  });

  it('⭐ si al RETOMAR falla la red, no se queda cargando para siempre: vuelve a "listo" con el error', async () => {
    api.misOlas = vi.fn(() => of([OLA()]));
    api.tomarSiguiente = vi.fn(() => throwError(() => ({ status: 0, error: { message: 'sin conexión' } })));
    await montar();
    clic('Continuar');
    expect(c.fase()).toBe('listo');
    expect(texto()).not.toContain('Cargando');
    expect(texto()).toContain('sin conexión');
    expect(boton('Reintentar')).toBeTruthy();
  });

  it('⭐ pide los almacenes al módulo de surtido (con el permiso de surtir) y elige el de la persona', async () => {
    await montar();
    expect(api.almacenesSurtido).toHaveBeenCalled();
    expect(c.almacenId()).toBe('w-ph');
    // [GP.RF.28] La sucursal por su nombre, nunca «01 · Padre Hidalgo».
    expect(texto()).toContain('Padre Hidalgo');
    expect(texto()).not.toContain('01 · ');
  });

  it('si no puede leer los almacenes, lo dice y ofrece reintentar', async () => {
    api.almacenesSurtido = vi.fn(() => throwError(() => new Error('red')));
    await montar();
    expect(texto()).toContain('No se pudo leer la lista de almacenes');
    expect(boton('Reintentar')).toBeTruthy();
  });

  // ── Tomar trabajo ───────────────────────────────────────────────────────────────────────

  it('tomar manda el almacén y el origen elegido', async () => {
    await montar();
    clic('Telemarketing');
    clic('Tomar el que más urge');
    expect(api.tomarSiguiente).toHaveBeenCalledWith({ warehouse_id: 'w-ph', origen: 'TELEMARK' });
  });

  it('[MCP.3.6] siempre abre en Sucursal, aunque la última vez se haya elegido Telemarketing', async () => {
    await montar({}, 'abre');
    clic('Telemarketing');
    expect(c.origen()).toBe('TELEMARK');
    TestBed.resetTestingModule();
    await montar({}, 'abre');
    expect(c.origen()).toBe('SUCURSAL');
  });

  // ── [MCP.3.1] Sucursal: los pedidos de la app, en esta misma pantalla ─────────────────

  it('⭐ sólo dos orígenes, Preventa primero (ya no hay "Todos", que mezclaba)', async () => {
    await montar();
    // [GP.RF.35] «Sucursal» pasó a «Preventa»: es lo que levantan vendedoras y preventa.
    const chips = Array.from(el().querySelectorAll('.sr-origen .sr-chip')).map((b) => b.textContent?.trim());
    expect(chips).toEqual(['Preventa', 'Telemarketing']);
  });

  it('[GP.ST.1] en Telemarketing la pantalla ES la lista: «Tomar» toma ése y abre su surtido', async () => {
    await montar();
    expect(api.listaSurtidor).toHaveBeenCalledWith('w-ph', 'TELEMARK');
    const filas = Array.from(el().querySelectorAll('.sl-fila'));
    expect(filas.length).toBe(1);
    expect(texto()).toContain('Hoy ·');
    const libre = filas.find((f) => f.textContent?.includes('Abarrotes de prueba')) as HTMLElement;
    (libre.querySelector('.sl-tomar') as HTMLButtonElement).click();
    fix.detectChanges();
    expect(api.tomarPedido).toHaveBeenCalledWith({ warehouse_id: 'w-ph', sucursal: '01', serie: 1, folio: '0099777', origen: 'TELEMARK' });
    expect(c.fase()).toBe('surtiendo');
  });

  it('[GP.ST.1] NEGATIVA: el pedido que surte otra persona sale de la tabla, sin botón, y dice quién lo trae', async () => {
    await montar();
    expect(Array.from(el().querySelectorAll('.sl-fila')).some((f) => f.textContent?.includes('Tienda de prueba'))).toBe(false);
    const tomado = Array.from(el().querySelectorAll('.sl-otro')).find((f) => f.textContent?.includes('Tienda de prueba')) as HTMLElement;
    expect(tomado.querySelector('button')).toBeNull();
    expect(tomado.textContent).toContain('Lo surte Otra persona');
    expect(el().querySelector('.sl-otros summary')?.textContent).toContain('Ya se están surtiendo · 1');
  });

  it('[GP.ST.1] sólo se ve HOY: lo de ayer sin surtir no entra a la tabla, se avisa y «Ver ese día» lo abre', async () => {
    const ayer = sumarDiasIso(todayMx(), -1);
    const l = LISTA();
    l.data.push({ ...l.data[0], id: 'p3', folio: '0099779', code: 'UD4001-0099779', fecha: ayer, hora: '17:50', customer_name: 'Pendiente de ayer' });
    api.listaSurtidor = vi.fn(() => of(l));
    await montar();
    expect(Array.from(el().querySelectorAll('.sl-fila')).map((f) => f.textContent?.includes('Pendiente de ayer'))).toEqual([false]);
    expect(el().querySelector('.sl-atras')?.textContent?.replace(/\s+/g, ' ')).toContain('1 pedido quedó sin surtir ayer');
    clic('Ver ese día');
    const filas = Array.from(el().querySelectorAll('.sl-fila'));
    expect(filas.map((f) => f.textContent?.includes('Pendiente de ayer'))).toEqual([true]);
    expect(texto()).toContain('Estás viendo un día anterior');
    clic('Volver a hoy');
    expect(Array.from(el().querySelectorAll('.sl-fila')).some((f) => f.textContent?.includes('Pendiente de ayer'))).toBe(false);
  });

  it('[GP.ST.1] el calendario se cierra con Escape y al tocar fuera; tocar dentro NO lo cierra (negativa)', async () => {
    await montar();
    const abrir = (): void => { (el().querySelector('.sl-fecha') as HTMLButtonElement).click(); fix.detectChanges(); };
    abrir();
    expect(el().querySelector('.sl-cal')).not.toBeNull();
    (el().querySelector('.sl-cal-ley') as HTMLElement).click();
    fix.detectChanges();
    expect(el().querySelector('.sl-cal')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fix.detectChanges();
    expect(el().querySelector('.sl-cal')).toBeNull();
    abrir();
    (el().querySelector('.sl-t') as HTMLElement).click();
    fix.detectChanges();
    expect(el().querySelector('.sl-cal')).toBeNull();
  });

  it('[GP.ST.1] NEGATIVA: sin pendientes de días anteriores no hay aviso de atrasados', async () => {
    await montar();
    expect(el().querySelector('.sl-atras')).toBeNull();
  });

  it('[GP.ST.1] si ya traes uno, va arriba con «Seguir surtiendo» y los demás esperan (no ofrece «Tomar»)', async () => {
    const l = LISTA();
    l.data.push({ ...l.data[0], id: 'p4', folio: '0099780', code: 'UD4001-0099780', customer_name: 'El mío', estado: 'tuyo', wave_id: 'w1', pedidos_en_ola: 1 });
    api.listaSurtidor = vi.fn(() => of(l));
    api.misOlas = vi.fn(() => of([OLA()]));
    await montar();
    expect(el().querySelector('.sl-tuyo')?.textContent).toContain('Estás surtiendo El mío');
    expect(el().querySelector('.sr-medias')).toBeNull();
    expect(el().querySelector('.sl-tomar')).toBeNull();
    expect(texto()).toContain('al terminar el tuyo');
    expect(boton('Tomar el que más urge')).toBeUndefined();
    clic('Seguir surtiendo');
    expect(api.tomarPedido).toHaveBeenCalledWith(expect.objectContaining({ folio: '0099780' }));
  });

  it('[MCP.3.6] lo guardado de antes (Telemarketing o el viejo "Todos") ya no decide: abre en Sucursal', async () => {
    localStorage.setItem('gp.surtir.origen.v1', 'TELEMARK');
    await montar({}, 'abre');
    expect(c.origen()).toBe('SUCURSAL');
    localStorage.setItem('gp.surtir.origen.v1', '');
    TestBed.resetTestingModule();
    await montar({}, 'abre');
    expect(c.origen()).toBe('SUCURSAL');
  });

  it('prueba negativa: "Tomar siguiente" sólo pide Telemarketing, nunca todo mezclado', async () => {
    await montar();
    clic('Tomar el que más urge');
    for (const [arg] of api.tomarSiguiente.mock.calls) expect(arg.origen).toBe('TELEMARK');
  });

  it('⭐ Sucursal lista AQUÍ los pedidos de la app de hoy, sin "Tomar siguiente" ni otra pantalla', async () => {
    await montar();
    clic('Preventa');
    expect(pv.inbox).toHaveBeenCalled();
    expect(boton('Tomar el que más urge')).toBeFalsy();
    expect(texto()).toContain('ABARROTES ROSY');
    expect(texto()).toContain('Vendedora Prueba');
    expect(texto()).not.toContain('ESCUELA AMARILLA'); // es de mañana
  });

  it('⭐ [MCP.24] Hoy no mezcla lo atrasado: va en un aviso, por día, y tocar el día lo abre', async () => {
    await montar();
    clic('Preventa');
    expect(texto()).toContain('Hoy · 1');
    expect(texto()).not.toContain('VERO VASCO');
    expect(texto()).toContain('1 pedido pendiente de días anteriores');
    clic('sáb 17 oct · 1');
    expect(texto()).toContain('VERO VASCO');
    expect(texto()).toContain('Atrasado 2 días');
    expect(texto()).not.toContain('ABARROTES ROSY');
    // Con el día atrasado abierto, el aviso ya no se repite; una pestaña regresa a lo de hoy.
    expect(texto()).not.toContain('pendiente de días anteriores');
    clic('Hoy · 1');
    expect(texto()).toContain('ABARROTES ROSY');
    expect(texto()).not.toContain('VERO VASCO');
  });

  it('[MCP.24] prueba negativa: abrir un día atrasado muestra SÓLO los de ese día', async () => {
    pv['inbox'].mockReturnValue(of(BANDEJA([
      PV(),
      PV({ order_id: 'o-vero', code: 'PD-2026-00070', customer_name: 'VERO VASCO', days_late: 2, requested_delivery_date: '2026-10-17' }),
      PV({ order_id: 'o-ayer', code: 'PD-2026-00072', customer_name: 'DE AYER', days_late: 1, requested_delivery_date: '2026-10-18' }),
    ])));
    await montar();
    clic('Preventa');
    expect(texto()).toContain('2 pedidos pendientes de días anteriores');
    const dias = Array.from(el().querySelectorAll('.sr-atras .sr-chip')).map((n) => (n.textContent ?? '').trim());
    expect(dias).toEqual(['Ayer · 1', 'sáb 17 oct · 1']); // el más reciente primero
    clic('Ayer · 1');
    expect(texto()).toContain('DE AYER');
    expect(texto()).not.toContain('VERO VASCO');
  });

  it('[MCP.24] lo atrasado que YO empecé se queda en Hoy, arriba, y no se cuenta en el aviso', async () => {
    pv['inbox'].mockReturnValue(of(BANDEJA([
      PV(),
      PV({ order_id: 'o-mio', code: 'PD-2026-00071', customer_name: 'ATRASADO MIO', days_late: 1, requested_delivery_date: '2026-10-18',
        state: 'surtiendo', started: { user_id: 'yo', name: 'Surtidor Prueba', at: '2026-10-19T15:00:00.000Z' } }),
      PV({ order_id: 'o-vero', code: 'PD-2026-00070', customer_name: 'VERO VASCO', days_late: 2, requested_delivery_date: '2026-10-17' }),
    ])));
    await montar();
    clic('Preventa');
    const grupos = Array.from(el().querySelectorAll('.sr-grupo')).map((n) => (n.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(grupos[0]).toBe('Los que estás surtiendo · 1 pedido');
    expect(texto()).toContain('ATRASADO MIO');
    expect(texto()).toContain('Hoy · 2');
    // Prueba negativa: el aviso cuenta sólo el de VERO (el mío no se cuenta dos veces).
    expect(texto()).toContain('1 pedido pendiente de días anteriores');
    expect(boton('Ayer · ')).toBeFalsy();
  });

  it('⭐ [MCP.24] dos vendedores: los chips dicen cuántos, elegir uno deja sólo los suyos y «Todos» los regresa', async () => {
    pv['inbox'].mockReturnValue(of(BANDEJA([
      PV({ order_id: 'u1', code: 'PD-2026-00101', customer_name: 'CLIENTE U1', seller_name: 'Vendedor Uno', arrived_at: '2026-10-19T14:00:00.000Z' }),
      PV({ order_id: 'd1', code: 'PD-2026-00102', customer_name: 'CLIENTE D1', seller_name: 'Vendedora Dos', arrived_at: '2026-10-19T14:30:00.000Z' }),
      PV({ order_id: 'u2', code: 'PD-2026-00103', customer_name: 'CLIENTE U2', seller_name: 'Vendedor Uno', arrived_at: '2026-10-19T15:00:00.000Z' }),
      PV({ order_id: 'mio', code: 'PD-2026-00104', customer_name: 'CLIENTE MIO', seller_name: 'Vendedora Dos', state: 'surtiendo',
        started: { user_id: 'yo', name: 'Surtidor Prueba', at: '2026-10-19T16:00:00.000Z' } }),
      PV({ order_id: 'm1', code: 'PD-2026-00110', customer_name: 'CLIENTE MANANA', seller_name: 'Vendedora Dos', bucket: 'manana', requested_delivery_date: '2026-10-20' }),
    ])));
    await montar();
    clic('Preventa');
    const chips = Array.from(el().querySelectorAll('[aria-label="Vendedor"] .sr-chip')).map((n) => (n.textContent ?? '').trim());
    expect(chips).toEqual(['Todos · 4', 'Vendedor Uno · 2', 'Vendedora Dos · 2']);
    clic('Vendedora Dos · 2');
    const clientes = (): Array<string | undefined> => Array.from(el().querySelectorAll('.sr-ped-cli')).map((n) => n.textContent?.trim());
    // Lo que dice el chip es lo que se ve: el que estoy surtiendo de Dos (arriba) y su otro pedido.
    expect(clientes()).toEqual(['CLIENTE MIO', 'CLIENTE D1']);
    clic('Vendedor Uno · 2');
    expect(clientes()).toEqual(['CLIENTE U1', 'CLIENTE U2']);
    clic('Todos · 4');
    expect(el().querySelectorAll('.sr-ped').length).toBe(4);
    // Prueba negativa: en Mañana Uno no tiene pedidos; el vendedor elegido no deja la lista vacía: regresa a todos.
    clic('Vendedor Uno · 2');
    clic('Mañana · 1');
    expect(texto()).toContain('CLIENTE MANANA');
    expect(el().querySelector('[aria-label="Vendedor"]')).toBeNull(); // un solo vendedor ese día: sin chips
  });

  it('[MCP.24] prueba negativa: con un solo vendedor en el día no hay chips de vendedor', async () => {
    await montar();
    clic('Preventa');
    expect(el().querySelector('[aria-label="Vendedor"]')).toBeNull();
  });

  it('[MCP.3.8] avisa de los clientes nuevos sin clave de Kepler y marca SÓLO sus pedidos', async () => {
    cn.resumen.mockReturnValue(of({ scope: 'propios', customers: 2, order_ids: ['o-vero'] }));
    await montar();
    clic('Preventa');
    expect(texto()).toContain('2 clientes nuevos sin clave de Kepler');
    expect(texto()).toContain('1 pedido suyo espera');
    const tarjetas = (): string[] => Array.from(el().querySelectorAll('.sr-ped')).map((n) => (n.textContent ?? '').replace(/\s+/g, ' '));
    // Prueba negativa: un pedido de cliente con clave no se marca.
    expect(tarjetas().find((t) => t.includes('ABARROTES ROSY'))).not.toContain('sin clave de Kepler');
    clic('sáb 17 oct · 1'); // [MCP.24] VERO VASCO está atrasado: se abre su día
    expect(tarjetas().find((t) => t.includes('VERO VASCO'))).toContain('Cliente nuevo · sin clave de Kepler');
  });

  it('[MCP.3.8] sin clientes por ligar no hay aviso; si no se pudo revisar, lo dice (error ≠ vacío)', async () => {
    await montar();
    expect(texto()).not.toContain('sin clave de Kepler');
    TestBed.resetTestingModule();
    cn.resumen.mockReturnValue(throwError(() => new Error('red')));
    await montar();
    expect(texto()).toContain('No se pudo revisar si hay clientes nuevos sin clave de Kepler');
  });

  it('[MCP.3.13] la parte de un pedido agrupado se rotula; el pedido suelto no', async () => {
    pv['inbox'].mockReturnValue(of(BANDEJA([
      PV({ group_code: 'P-10482', group_parts: 2, group_other_warehouses: ['LPA'] }),
      PV({ order_id: 'o-vero', code: 'P-10482', customer_name: 'VERO VASCO', group_code: 'P-10482', group_parts: 2, group_other_warehouses: ['LPA'] }),
      PV({ order_id: 'o-suelto', code: 'PD-2026-00091', customer_name: 'SUELTO', group_code: null, group_parts: null, group_other_warehouses: [] }),
    ])));
    await montar();
    clic('Preventa');
    const tarjetas = Array.from(el().querySelectorAll('.sr-ped')).map((n) => (n.textContent ?? '').replace(/\s+/g, ' '));
    expect(tarjetas.find((t) => t.includes('ABARROTES ROSY'))).toContain('Parte de P-10482 · también surte LPA');
    // El principal del grupo no dice «Parte de» sí mismo.
    expect(tarjetas.find((t) => t.includes('VERO VASCO'))).toContain('Pedido agrupado · también surte LPA');
    // Prueba negativa: un pedido suelto no lleva rótulo.
    const suelto = tarjetas.find((t) => t.includes('SUELTO')) ?? '';
    expect(suelto).not.toContain('Parte de');
    expect(suelto).not.toContain('Pedido agrupado');
  });

  it('separa Hoy / Mañana / Próximos y cuenta sólo lo pendiente de MI almacén', async () => {
    await montar();
    clic('Preventa');
    expect(texto()).toContain('Hoy · 1'); // ni el de otra sucursal, ni el ya surtido, ni el atrasado ([MCP.24])
    expect(texto()).toContain('Mañana · 1');
    expect(texto()).toContain('Próximos · 0');
    expect(texto()).not.toContain('DE OTRA SUCURSAL');
    expect(texto()).not.toContain('YA SURTIDO');
    clic('Mañana');
    expect(texto()).toContain('ESCUELA AMARILLA');
    expect(texto()).not.toContain('ABARROTES ROSY');
  });

  it('[MCP.14] separa los pedidos por vendedor y en orden de folio; lo que yo empecé va primero y aparte', async () => {
    pv['inbox'].mockReturnValue(of(BANDEJA([
      PV({ order_id: 'a2', code: 'PD-2026-00095', customer_name: 'CLIENTE A2', seller_name: 'Vendedor A', arrived_at: '2026-10-19T15:00:00.000Z' }),
      PV({ order_id: 'b1', code: 'PD-2026-00091', customer_name: 'CLIENTE B1', seller_name: 'Vendedor B', arrived_at: '2026-10-19T16:00:00.000Z' }),
      PV({ order_id: 'a1', code: 'PD-2026-00093', customer_name: 'CLIENTE A1', seller_name: 'Vendedor A', arrived_at: '2026-10-19T17:00:00.000Z' }),
      PV({ order_id: 'sv', code: 'PD-2026-00080', customer_name: 'CLIENTE SV', seller_name: null }),
      PV({ order_id: 'mio', code: 'PD-2026-00099', customer_name: 'CLIENTE MIO', seller_name: 'Vendedor B', state: 'surtiendo',
        started: { user_id: 'yo', name: 'Surtidor Prueba', at: '2026-10-19T18:00:00.000Z' } }),
    ])));
    await montar();
    clic('Preventa');
    const grupos = Array.from(el().querySelectorAll('.sr-grupo')).map((n) => (n.textContent ?? '').replace(/\s+/g, ' ').trim());
    expect(grupos).toEqual(['Los que estás surtiendo · 1 pedido', 'Vendedor A · 2 pedidos', 'Vendedor B · 1 pedido', 'Sin vendedor · 1 pedido']);
    const clientes = Array.from(el().querySelectorAll('.sr-ped-cli')).map((n) => n.textContent?.trim());
    // A llegó primero (15:00) y dentro va por folio: 00093 antes que 00095. Sin vendedor, al final.
    expect(clientes).toEqual(['CLIENTE MIO', 'CLIENTE A1', 'CLIENTE A2', 'CLIENTE B1', 'CLIENTE SV']);
    // Dentro de su grupo la tarjeta no repite el vendedor; en «Los que estás surtiendo» sí, porque ahí se mezclan.
    const tarjetas = Array.from(el().querySelectorAll('.sr-ped')).map((n) => (n.textContent ?? '').replace(/\s+/g, ' '));
    expect(tarjetas.find((t) => t.includes('CLIENTE MIO'))).toContain('Vendedor B');
    expect(tarjetas.find((t) => t.includes('CLIENTE A1'))).not.toContain('Vendedor A');
    // Prueba negativa: ningún pedido se pierde ni se duplica al agrupar.
    expect(el().querySelectorAll('.sr-ped').length).toBe(5);
  });

  it('⭐ "Surtir este" empieza el pedido (queda quién y a qué hora) y lo abre con los MISMOS renglones', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este'); // [MCP.24] el único de hoy: ABARROTES ROSY (VERO VASCO está atrasado, en su aviso)
    expect(pv.start).toHaveBeenCalledWith('o-rosy');
    expect(pv.detail).toHaveBeenCalledWith('o-rosy');
    expect(c.fase()).toBe('surtiendo');
    expect(texto()).toContain('BOMBON GRANDE');
    expect(cantidades()).toContain('Surtir 5 PAQ');
    expect(cantidades()).toContain('Surtir 2 CJA');
    expect(boton('Completo')).toBeTruthy();
    expect(boton('Faltó')).toBeTruthy();
    // No es una ola: no se guarda renglón por renglón en el servidor de olas.
    expect(texto()).not.toContain('Existencia');
  });

  it('el escáner encuentra el renglón del pedido de sucursal por su código de barras', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    c.busqueda.set('7500000000012');
    fix.detectChanges();
    expect(c.visibles().map((l) => l.product_name)).toEqual(['BOMBON GRANDE']);
  });

  // ── [MCP.23] La existencia del sistema por renglón, también en esta puerta ─────────────
  const conExistencia = (): PresalePickDetail => {
    const d = DETALLE();
    d.lines[0].stock = { state: 'con_existencia', qty: 15, checked_at: '2026-10-19T19:50:00.000Z' };
    d.lines[1].stock = { state: 'agotado', qty: 0, checked_at: '2026-10-19T19:40:00.000Z' };
    return d;
  };

  it('⭐ [MCP.23] al surtir un pedido de Sucursal, cada renglón dice lo que tiene el sistema', async () => {
    pv.detail = vi.fn(() => of(conExistencia()));
    await montar();
    clic('Preventa');
    clic('Surtir este');
    const sistema = Array.from(el().querySelectorAll('.sr-sistema')).map((n) => n.textContent?.trim());
    expect(sistema).toEqual(['Sistema: hay 15 PAQ', 'Sistema: no hay']);
    expect(el().querySelector('.sr-sistema-no')?.textContent).toContain('no hay');
    // Arriba del pedido no van notas de explicación (las quitó David, 2026-11-13): sólo el cliente y el vendedor.
    expect(el().querySelector('.sr-ola')).toBeNull();
    const arriba = el().querySelector('.sr-top')?.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(arriba).toContain('ABARROTES ROSY');
    expect(arriba).toContain('· Vendedora Prueba');
    expect(arriba).not.toContain('celular');
    expect(arriba).not.toContain('«Sistema»');
  });

  it('⭐ [MCP.23] faltante de algo que el sistema dice que hay: pide buscarlo en bodega, sin bloquear', async () => {
    pv.detail = vi.fn(() => of(conExistencia()));
    await montar();
    clic('Preventa');
    clic('Surtir este');
    clic('Faltó'); // BOMBON GRANDE: 5 PAQ, el sistema dice 15
    expect(texto()).toContain('El sistema dice que hay 15 PAQ: búscalo en bodega antes de quitarlo.');
    c.borrador.set(5);
    fix.detectChanges();
    expect(texto()).not.toContain('búscalo en bodega'); // completo: no hay nada que buscar
    c.borrador.set(2);
    fix.detectChanges();
    expect(texto()).toContain('búscalo en bodega');
    expect(boton('Guardar')?.disabled).toBe(false); // avisa, no bloquea
    clic('Guardar');
    // Ya marcado con faltante, el aviso sigue a la vista para corregir.
    expect(texto()).toContain('El sistema dice que hay 15 PAQ: búscalo en bodega antes de quitarlo.');
    // Prueba negativa: lo que el sistema dice que NO hay no pide buscar.
    c.noHabia(c.pendientes()[0]); // SALSA MAGA, agotado
    fix.detectChanges();
    expect(texto().match(/búscalo en bodega/g)?.length).toBe(1);
  });

  // ── [GP.RF.44] Un pedido ya surtido no se vuelve a cerrar, y un cierre «rechazado» puede estar guardado ──
  // Medido en prod el 2026-11-19: de los 3 primeros rechazos registrados, ninguno era real (un 504 medio
  // segundo después de guardarse el cierre; dos 409 de un pedido reabierto 15 min después de cerrarlo).
  describe('[GP.RF.44] lo que ya está surtido', () => {
    const SURTIDO = (user_id: string, name: string): PresalePickDetail => {
      const d = DETALLE();
      return { ...d, order: { ...d.order, state: 'completo', finished: { user_id, name, at: '2026-11-19T19:41:25.000Z' } } };
    };
    const avisos = (): { severity?: string; detail?: string }[] =>
      (vi.mocked(fix.debugElement.injector.get(MessageService).add).mock.calls as unknown as [{ severity?: string; detail?: string }][]).map((x) => x[0]);
    const espiarAvisos = (): void => {
      vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
    };
    /** Abre el pedido de Preventa, marca todo y toca «Terminé de surtir». */
    const cerrarPreventa = (): void => {
      clic('Preventa');
      clic('Surtir este');
      clic('Completo');
      c.noHabia(c.pendientes()[0]);
      fix.detectChanges();
      clic('Terminé de surtir');
      fix.detectChanges();
    };

    it('con ?pedido= de un pedido que ya cerré, no lo abre en curso: borra mis marcas y lo dice', async () => {
      localStorage.setItem('gp.surtir.preventa.v1.o-rosy', JSON.stringify({ pl1: 5, pl2: 0 }));
      pv.detail = vi.fn(() => of(SURTIDO('yo', 'Ángel Cisneros')));
      await montar({ pedido: 'o-rosy' });
      expect(c.fase()).toBe('listo');
      expect(c.ola()).toBeNull();
      expect(boton('Terminé de surtir')).toBeFalsy();
      expect(localStorage.getItem('gp.surtir.preventa.v1.o-rosy') ?? '').toBe('');
    });

    it('el aviso dice quién lo cerró y a qué hora', async () => {
      pv.detail = vi.fn(() => of(SURTIDO('otra', 'Rosa Pérez')));
      await montar({}, 'abre');
      espiarAvisos();
      c.surtirPedido('o-rosy');
      fix.detectChanges();
      expect(c.fase()).toBe('listo');
      expect(avisos()).toEqual([expect.objectContaining({ severity: 'info', detail: expect.stringMatching(/ya está surtido: lo cerró Rosa Pérez a las 13:41/) })]);
    });

    it('NEGATIVA: un pedido en curso sí se abre', async () => {
      await montar({ pedido: 'o-rosy' });
      expect(c.fase()).toBe('surtiendo');
      expect(boton('Terminé de surtir')).toBeTruthy();
    });

    it('un 504 cuyo cierre sí se guardó queda cerrado, con el aviso y el incidente marcado ya_guardado', async () => {
      pv.finish = vi.fn(() => throwError(() => ({ status: 504, error: null })));
      await montar();
      espiarAvisos();
      pv.detail = vi.fn()
        .mockReturnValueOnce(of(DETALLE()))
        .mockReturnValueOnce(of(SURTIDO('yo', 'Ángel Cisneros')));
      cerrarPreventa();
      expect(pv.detail).toHaveBeenCalledTimes(2);
      expect(c.fase()).toBe('cerrada');
      expect(c.reporte()).toBeNull();
      expect(avisos()).toEqual([expect.objectContaining({ severity: 'info', detail: 'El cierre sí se guardó a las 13:41.' })]);
      expect(uso.reportarIncidente).toHaveBeenCalledTimes(1);
      expect(uso.reportarIncidente.mock.calls[0][1]).toMatchObject({ accion: 'cerrar_preventa', status: 504, ya_guardado: true });
    });

    it('un 409 de un pedido que cerró otra persona regresa a la lista y dice quién', async () => {
      pv.finish = vi.fn(() => throwError(() => ({ status: 409, error: { message: 'Este pedido ya se terminó de surtir.' } })));
      await montar();
      espiarAvisos();
      pv.detail = vi.fn()
        .mockReturnValueOnce(of(DETALLE()))
        .mockReturnValueOnce(of(SURTIDO('otra', 'Rosa Pérez')));
      cerrarPreventa();
      expect(c.fase()).toBe('listo');
      expect(c.ola()).toBeNull();
      expect(avisos().map((a) => a.severity)).toEqual(['info']);
      expect(avisos()[0].detail).toContain('lo cerró Rosa Pérez');
      expect(uso.reportarIncidente.mock.calls[0][1]).toMatchObject({ status: 409, ya_guardado: true });
    });

    it('NEGATIVA: un 504 que NO se guardó sigue surtiendo, con el error y ya_guardado false — después de releer ~12 s', async () => {
      vi.useFakeTimers();
      try {
        pv.finish = vi.fn(() => throwError(() => ({ status: 504, error: null })));
        await montar();
        espiarAvisos();
        cerrarPreventa();
        // [GP.RF.45] La primera relectura no basta: 4 más, cada 3 s.
        expect(c.cerrando()).toBe(true);
        for (let i = 0; i < 4; i++) { vi.advanceTimersByTime(3000); fix.detectChanges(); }
        expect(pv.detail).toHaveBeenCalledTimes(6);
        expect(c.fase()).toBe('surtiendo');
        expect(c.cerrando()).toBe(false);
        expect(avisos().map((a) => a.severity)).toEqual(['info', 'error']);
        expect(uso.reportarIncidente.mock.calls[0][1]).toMatchObject({ status: 504, ya_guardado: false });
      } finally {
        vi.useRealTimers();
      }
    });

    it('⭐ [GP.RF.45] el caso de prod: el 504 llega ANTES de que el servidor termine; a la segunda relectura ya está cerrado', async () => {
      vi.useFakeTimers();
      try {
        pv.finish = vi.fn(() => throwError(() => ({ status: 504, error: null })));
        await montar();
        espiarAvisos();
        let lecturas = 0;
        pv.detail = vi.fn(() => {
          lecturas++;
          // 1ª: abrir el pedido; 2ª: la relectura inmediata (todavía no); 3ª en adelante: ya se guardó.
          const d = DETALLE();
          return of(lecturas >= 3 ? { ...d, order: { ...d.order, state: 'completo', finished: { user_id: 'yo', name: 'Ángel Cisneros', at: '2026-11-20T18:54:28.000Z' } } } : d);
        });
        cerrarPreventa();
        expect(c.fase()).toBe('surtiendo');
        vi.advanceTimersByTime(3000);
        fix.detectChanges();
        expect(c.fase()).not.toBe('surtiendo');
        expect(avisos().map((a) => a.detail).join(' | ')).toContain('El cierre sí se guardó');
        expect(uso.reportarIncidente.mock.calls[0][1]).toMatchObject({ status: 504, ya_guardado: true });
      } finally {
        vi.useRealTimers();
      }
    });

    it('NEGATIVA: un 422 no relee el pedido y el incidente no dice ya_guardado', async () => {
      pv.finish = vi.fn(() => throwError(() => ({ status: 422, error: { message: 'Falta el motivo' } })));
      await montar();
      espiarAvisos();
      cerrarPreventa();
      expect(pv.detail).toHaveBeenCalledTimes(1);
      expect(c.fase()).toBe('surtiendo');
      expect(uso.reportarIncidente.mock.calls[0][1]).not.toHaveProperty('ya_guardado');
    });
  });

  it('[MCP.23] prueba negativa: sin existencia del servidor no pinta nada; si no se pudo leer dice «sin dato», nunca cero', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este'); // DETALLE sin `stock`: servidor anterior
    expect(el().querySelector('.sr-sistema')).toBeNull();
    expect(texto()).not.toContain('«Sistema»');
    TestBed.resetTestingModule();
    const d = DETALLE();
    d.lines[0].stock = null;
    pv.detail = vi.fn(() => of(d));
    await montar();
    clic('Preventa');
    clic('Surtir este');
    expect(el().querySelector('.sr-sistema')?.textContent).toContain('Sistema: sin dato');
  });

  it('⭐ marcar en Sucursal NO llama al guardado de olas; se cierra con lo que hubo y muestra el reporte', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    clic('Completo'); // BOMBON GRANDE
    c.noHabia(c.pendientes()[0]); // SALSA MAGA
    fix.detectChanges();
    expect(api.pick).not.toHaveBeenCalled();
    clic('Terminé de surtir');
    // [MCP.18] El faltante viaja con su motivo: sin tocar, el de por omisión («No había en la sucursal»).
    expect(pv.finish).toHaveBeenCalledWith('o-rosy', { lines: [{ line_id: 'pl1', picked: 5 }, { line_id: 'pl2', picked: 0, reason: 'sin_existencia' }] });
    expect(api.finish).not.toHaveBeenCalled();
    expect(c.fase()).toBe('cerrada');
    expect(texto()).toContain('Se quitó SALSA MAGA');
    expect(texto()).toContain('ya se le avisó a la vendedora');
    expect(boton('Ver pedidos')).toBeTruthy();
    expect(boton('Tomar el que más urge')).toBeFalsy();
  });

  it('[MCP.32] al terminar un pedido de preventa se ofrece su etiqueta (QR + barras) en la impresora de tickets', async () => {
    etq.imprimir.mockClear();
    await montar();
    clic('Preventa');
    clic('Surtir este');
    clic('Completo');
    c.noHabia(c.pendientes()[0]);
    fix.detectChanges();
    clic('Terminé de surtir');
    expect(texto()).toContain('Sale en la impresora de tickets la etiqueta de PD-2026-00082');
    clic('Imprimir etiqueta del pedido');
    expect(etq.imprimir).toHaveBeenCalledWith(
      { folio: 'PD-2026-00082', cliente: 'ABARROTES ROSY', vendedor: 'Vendedora Prueba', entrega: '2026-10-19', productos: 2 },
      expect.any(Function),
    );
  });

  it('[MCP.36] si la liga no llega, la etiqueta sale igual con el folio y se DICE que el celular no la abrirá', async () => {
    etq.imprimir.mockClear();
    etq.imprimir.mockResolvedValueOnce('sin_liga');
    await montar();
    const add = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
    clic('Preventa');
    clic('Surtir este');
    clic('Completo');
    c.noHabia(c.pendientes()[0]);
    fix.detectChanges();
    clic('Terminé de surtir');
    clic('Imprimir etiqueta del pedido');
    await Promise.resolve();
    await Promise.resolve();
    expect(etq.imprimir).toHaveBeenCalledTimes(1);
    const avisos = (add.mock.calls as unknown as [{ detail?: string }][]).map((x) => x[0].detail ?? '');
    expect(avisos.some((t) => t.includes('salió sin la liga') && t.includes('la pistola sí'))).toBe(true);
  });

  it('[MCP.33] la etiqueta escaneada en la lista: abre el que se puede surtir, dice lo ya surtido y lo que no está', async () => {
    etq.imprimir.mockClear();
    await montar();
    clic('Preventa');
    const campo = el().querySelector('#sr-etq-in') as HTMLInputElement;
    expect(campo).not.toBeNull();
    const leer = (t: string): void => { campo.value = t; campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); fix.detectChanges(); };
    leer('gomitas');
    expect(texto()).toContain('«gomitas» no es la etiqueta de un pedido');
    leer('992026000999');
    expect(texto()).toContain('PD-2026-00999 no está en los pedidos de preventa de tu almacén');
    // Ya surtido: se dice de quién es y se puede reimprimir su etiqueta.
    leer('992026000060');
    expect(texto()).toContain('PD-2026-00060 (YA SURTIDO · Vendedora Prueba): ya se surtió.');
    clic('Reimprimir etiqueta');
    expect(etq.imprimir).toHaveBeenCalledWith(expect.objectContaining({ folio: 'PD-2026-00060', cliente: 'YA SURTIDO' }), expect.any(Function));
    expect(campo.value).toBe('');
    // Uno nuevo se abre para surtirlo, igual que tocar su tarjeta.
    leer('PD-2026-00082');
    expect(pv.start).toHaveBeenCalledWith('o-rosy');
  });

  // ── [MCP.17] Pidieron CJA y no hubo caja completa: el mismo producto en otra unidad ──────
  /** SALSA MAGA pide 2 CJA de 12: Kepler la vende también en PZA y en PAQ de 6. */
  const UNIDADES = () => ({
    for_line_id: 'pl2', product_id: 'p2', product_name: 'SALSA MAGA', ordered: 2, unit: 'CJA', factor: 12,
    units: [{ unit: 'PZA', factor: 1, price: 5 }, { unit: 'PAQ', factor: 6, price: 28 }],
  });
  const sinSalsa = async (): Promise<void> => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    clic('Completo'); // BOMBON GRANDE
    c.noHabia(c.pendientes()[0]); // SALSA MAGA: no hubo las 2 CJA
    fix.detectChanges();
  };

  describe('[MCP.18] el porqué de lo que faltó (Sucursal)', () => {
    const radio = (t: string): HTMLButtonElement =>
      Array.from((fix.nativeElement as HTMLElement).querySelectorAll('[role="radio"]')).find((b) => (b.textContent ?? '').includes(t)) as HTMLButtonElement;

    it('el renglón sin existencia pregunta «¿Por qué?» con «No había en la sucursal» marcado; el completo no', async () => {
      await sinSalsa();
      expect((fix.nativeElement as HTMLElement).querySelectorAll('app-motivo-chips').length).toBe(1);
      expect(radio('No había en la sucursal').getAttribute('aria-checked')).toBe('true');
    });

    it('elegir «Dañado o caducado» viaja al cerrar, y se guarda en el celular hasta cerrar', async () => {
      await sinSalsa();
      radio('Dañado o caducado').click();
      fix.detectChanges();
      expect(JSON.parse(localStorage.getItem('gp.surtir.preventa.motivo.v1.o-rosy') || '{}')).toEqual({ pl2: { reason: 'danado', note: '' } });
      clic('Terminé de surtir');
      expect(pv.finish.mock.calls[0][1].lines[1]).toEqual({ line_id: 'pl2', picked: 0, reason: 'danado' });
      expect(localStorage.getItem('gp.surtir.preventa.motivo.v1.o-rosy') || '').toBe('');
    });

    it('negativa: «Otro motivo» sin escribir detiene «Terminé de surtir» y lo dice', async () => {
      await sinSalsa();
      radio('Otro motivo').click();
      fix.detectChanges();
      expect(texto()).toContain('Escribe cuál fue el «Otro motivo»');
      expect(boton('Terminé de surtir')?.disabled).toBe(true);
      boton('Terminé de surtir')?.click();
      expect(pv.finish).not.toHaveBeenCalled();
    });

    it('D5: el surtidor ve todo el porqué del pedido al abrirlo (la vendedora y lo que ya se quitó)', async () => {
      pv.detail = vi.fn(() => of({ ...DETALLE(), justifications: [
        { actor: 'seller', action: 'reopened', by_name: 'Vendedora Prueba', at: '2026-11-10T15:00:00.000Z', product_name: null, detail: null, reason: 'El cliente quiere agregar productos' },
        // D5 (David, 2026-11-11): los tres roles ven todo; antes al surtir sólo se veía lo de la vendedora.
        { actor: 'picker', action: 'removed', by_name: 'Otro Surtidor', at: '2026-11-10T15:30:00.000Z', product_name: 'CHICLE', detail: '1 PAQ', reason: null },
      ] }));
      await montar();
      clic('Preventa');
      clic('Surtir este');
      expect(texto()).toContain('Por qué cambió este pedido');
      expect(texto()).toContain('Corrigió el pedido. Motivo: El cliente quiere agregar productos');
      expect(texto()).toContain('Quitó CHICLE');
    });
  });

  it('⭐ [MCP.17] lo que faltó se surte en PAQ del mismo producto y viaja al cerrar como cambio con su mismo producto', async () => {
    pv['otherUnits'] = vi.fn(() => of(UNIDADES()));
    await sinSalsa();
    clic('Surtir en otra unidad');
    expect(pv['otherUnits']).toHaveBeenCalledWith('o-rosy', 'pl2');
    // Elige sola la más grande de las chicas (de una caja salen paquetes), y dice cuántos caben: 2 CJA × 12 / 6 = 4.
    expect(c.otraElegida()).toBe('PAQ');
    expect(texto()).toContain('No hubo CJA completa');
    expect(texto()).toContain('Caben hasta 4');
    c.otraCant.set(3);
    fix.detectChanges();
    clic('Poner');
    expect(texto()).toContain('Van 3 PAQ en otra unidad');
    clic('Terminé de surtir');
    expect(pv.finish).toHaveBeenCalledWith('o-rosy', { lines: [
      { line_id: 'pl1', picked: 5 },
      { line_id: 'pl2', picked: 0, substitute: { product_id: 'p2', unit: 'PAQ', quantity: 3 }, reason: 'sin_existencia' },
    ] });
  });

  it('[MCP.17] prueba negativa: más de lo que faltó no se puede poner, y lo dice', async () => {
    pv['otherUnits'] = vi.fn(() => of(UNIDADES()));
    await sinSalsa();
    clic('Surtir en otra unidad');
    c.otraCant.set(5); // caben 4 PAQ
    fix.detectChanges();
    expect(boton('Poner')?.disabled).toBe(true);
    expect(texto()).toContain('no se surte más de lo que faltó');
    // En piezas caben 24.
    c.otraElegida.set('PZA');
    c.otraCant.set(24);
    fix.detectChanges();
    expect(boton('Poner')?.disabled).toBe(false);
  });

  it('[MCP.17] si Kepler no tiene nada más chico lo dice; si cambia lo surtido, lo de otra unidad se quita', async () => {
    pv['otherUnits'] = vi.fn(() => of({ ...UNIDADES(), units: [] }));
    await sinSalsa();
    clic('Surtir en otra unidad');
    expect(texto()).toContain('Kepler no tiene una presentación más chica que CJA');
    expect(boton('Poner')?.disabled).toBe(true);
    // Con presentaciones: se pone, y luego se corrige el renglón a «Completo».
    pv['otherUnits'] = vi.fn(() => of(UNIDADES()));
    clic('Cancelar');
    clic('Surtir en otra unidad');
    c.otraCant.set(2);
    fix.detectChanges();
    clic('Poner');
    c.completo(c.ola()!.lines.find((l) => l.id === 'pl2')!);
    fix.detectChanges();
    expect(texto()).not.toContain('en otra unidad');
    expect(c.anuncio()).toContain('Lo de otra unidad se quitó');
    clic('Terminé de surtir');
    expect(pv.finish).toHaveBeenCalledWith('o-rosy', { lines: [{ line_id: 'pl1', picked: 5 }, { line_id: 'pl2', picked: 2 }] });
  });

  it('[MCP.17] prueba negativa: en Telemarketing (olas de Kepler) no se ofrece', async () => {
    await montar();
    clic('Tomar el que más urge');
    c.noHabia(c.pendientes()[0]);
    fix.detectChanges();
    expect(boton('Surtir en otra unidad')).toBeFalsy();
    expect(boton('Cambiar por otro producto')).toBeFalsy();
  });

  // ── [GP.RF.33][GP.RF.34] Escanear marca Completo; ubicación y recorrido (decisión de Edgar, 2026-11-17) ──
  const CON_APOYO = (): PresalePickDetail => {
    const d = DETALLE();
    d.lines[0] = { ...d.lines[0], presentaciones: [{ unit: 'PAQ', codigos: ['7500000000012'] }, { unit: 'CJA', codigos: ['C70012'] }], ubicacion: { code: 'BC011', orden: 30 } };
    d.lines[1] = { ...d.lines[1], presentaciones: [{ unit: 'CJA', codigos: ['C99124'] }], ubicacion: { code: 'BA053', orden: 5 } };
    return d;
  };
  const escanear = (codigo: string): void => {
    const i = el().querySelector('#sr-buscar') as HTMLInputElement;
    i.value = codigo;
    i.dispatchEvent(new Event('input'));
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fix.detectChanges();
  };

  it('[GP.RF.33] ⭐ escanear el paquete de un renglón pedido en paquetes lo marca Completo y deja el campo listo', async () => {
    pv.detail = vi.fn(() => of(CON_APOYO()));
    await montar();
    clic('Preventa');
    clic('Surtir este');
    escanear('7500000000012');
    const bombon = c.ola()!.lines.find((l) => l.id === 'pl1')!;
    expect(bombon.status).toBe('surtido');
    expect(c.busqueda()).toBe('');
  });

  it('[GP.RF.33] NEGATIVA: escanear la caja de un renglón pedido en paquetes avisa y no marca', async () => {
    pv.detail = vi.fn(() => of(CON_APOYO()));
    await montar();
    clic('Preventa');
    clic('Surtir este');
    escanear('C70012');
    expect(c.ola()!.lines.find((l) => l.id === 'pl1')!.status).toBe('pendiente');
    expect(texto()).toContain('Escaneaste CJA; el pedido pide PAQ');
  });

  it('[GP.RF.34] ⭐ cada renglón dice su ubicación y van en el orden del recorrido', async () => {
    pv.detail = vi.fn(() => of(CON_APOYO()));
    await montar();
    clic('Preventa');
    clic('Surtir este');
    expect(c.ola()!.lines.map((l) => l.id)).toEqual(['pl2', 'pl1']);
    expect(texto()).toContain('Ubicación BA053');
    expect(texto()).toContain('Ubicación BC011');
  });

  it('[GP.RF.34] NEGATIVA: si el servidor no mandó el dato, no se afirma «sin ubicación»', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    expect(texto()).not.toContain('Sin ubicación dada de alta');
    expect(texto()).not.toContain('Ubicación ');
  });

  // ── [GP.RF.35] Surtir rehecho: la lista y el pedido (maqueta aprobada por Edgar, 2026-11-17) ──────────

  it('[GP.RF.35] ⭐ cada pedido es UNA tarjeta que se toca entera, sin un botón naranja adentro', async () => {
    await montar();
    clic('Preventa');
    const tarjetas = Array.from(el().querySelectorAll('button.sr-ped')) as HTMLButtonElement[];
    expect(tarjetas.length).toBeGreaterThan(0);
    expect(el().querySelectorAll('.sr-btn-ped, button.sr-ped button').length).toBe(0);
    for (const t of tarjetas) expect(t.querySelectorAll('.sr-ped-go').length).toBe(1);
    const rosy = tarjetas.find((t) => t.textContent?.includes('ABARROTES ROSY'))!;
    expect(rosy.textContent).toContain('Surtir este');
    rosy.click();
    fix.detectChanges();
    expect(pv.start).toHaveBeenCalledWith('o-rosy');
  });

  it('[GP.RF.35] NEGATIVA: el pedido que surte otra persona no se puede tocar: dice quién', async () => {
    pv.inbox = vi.fn(() => of(BANDEJA([PV({ state: 'surtiendo', started: { user_id: 'otro', name: 'Félix Herrera', at: '2026-10-19T19:00:00.000Z' } })])));
    await montar();
    clic('Preventa');
    expect(el().querySelectorAll('button.sr-ped').length).toBe(0);
    expect(el().querySelector('.sr-ped-otro')?.textContent).toContain('Lo está surtiendo Félix Herrera');
  });

  it('[GP.RF.35] ⭐ «← Pedidos» regresa a la lista SIN cerrar el pedido, y lo marcado sigue al reabrirlo', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    expect(boton('Salir')).toBeUndefined();
    clic('Completo');
    const marcado = c.ola()!.lines.find((l) => l.status !== 'pendiente')!.id;
    clic('Pedidos');
    expect(c.fase()).toBe('listo');
    expect(c.ola()).toBeNull();
    expect(pv.finish).not.toHaveBeenCalled();
    expect(boton('Salir')).toBeTruthy();
    clic('Surtir este');
    expect(c.ola()!.lines.find((l) => l.id === marcado)!.status).toBe('surtido');
  });

  // ── [GP.RF.38] Re-auditoría con Modern Web Guidance: historial, foco y encabezados ──────────

  it('[GP.RF.38] ⭐ el gesto «atrás» del celular regresa a la lista sin cerrar el pedido (antes: salía de Surtir)', async () => {
    await montar();
    clic('Preventa');
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    clic('Surtir este');
    // Abierto desde la lista, deja su entrada en el historial (la misma URL que abre la campana).
    expect(nav).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { pedido: 'o-rosy' }, queryParamsHandling: 'merge' }));
    clic('Completo');
    qp$.next(convertToParamMap({})); // lo que hace el router al ir «atrás»: la URL ya no trae ?pedido=
    fix.detectChanges();
    expect(c.fase()).toBe('listo');
    expect(c.ola()).toBeNull();
    expect(pv.finish).not.toHaveBeenCalled();
  });

  it('[GP.RF.38] «← Pedidos» saca su entrada del historial (back), para que el siguiente «atrás» no reabra el pedido', async () => {
    await montar();
    clic('Preventa');
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const back = vi.spyOn(TestBed.inject(Location), 'back').mockImplementation(() => undefined);
    clic('Surtir este');
    clic('Pedidos');
    expect(back).toHaveBeenCalledTimes(1);
    expect(c.fase()).toBe('listo');
  });

  it('[GP.RF.38] NEGATIVA: abierto desde la campana (?pedido=) no se empuja otra entrada; «← Pedidos» sólo limpia la URL', async () => {
    await montar({ pedido: 'o-rosy' });
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const back = vi.spyOn(TestBed.inject(Location), 'back').mockImplementation(() => undefined);
    expect(c.fase()).toBe('surtiendo');
    clic('Pedidos');
    expect(back).not.toHaveBeenCalled();
    expect(nav).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { pedido: null }, replaceUrl: true }));
  });

  it('[GP.RF.38] NEGATIVA: un «atrás» sin pedido abierto no toca nada', async () => {
    await montar();
    clic('Preventa');
    const recargas = pv.inbox.mock.calls.length;
    qp$.next(convertToParamMap({}));
    fix.detectChanges();
    expect(c.fase()).toBe('listo');
    expect(pv.inbox.mock.calls.length).toBe(recargas);
  });

  it('[GP.RF.38] ⭐ el foco va al pedido al abrirlo (su h1, no <body>) y regresa a su tarjeta al volver', async () => {
    await montar();
    clic('Preventa');
    expect(el().querySelectorAll('h1').length).toBe(1);
    expect(el().querySelector('h1')?.textContent?.trim()).toBe('Surtir');
    clic('Surtir este');
    await new Promise((r) => setTimeout(r, 0));
    expect(el().querySelectorAll('h1').length).toBe(1);
    expect(document.activeElement?.id).toBe('sr-titulo');
    expect(document.activeElement?.textContent).toContain('ABARROTES ROSY');
    clic('Pedidos');
    await new Promise((r) => setTimeout(r, 0));
    expect((document.activeElement as HTMLElement | null)?.getAttribute('data-pedido')).toBe('o-rosy');
  });

  it('[GP.RF.35] la tarjeta del producto empieza por DÓNDE está; nombre y cantidad van en un renglón', async () => {
    pv.detail = vi.fn(() => of(CON_APOYO()));
    await montar();
    clic('Preventa');
    clic('Surtir este');
    const ren = el().querySelector('.sr-ren')!;
    expect(ren.firstElementChild?.classList.contains('sr-lugar')).toBe(true);
    expect(ren.querySelector('.sr-lugar-code')?.textContent?.trim()).toBe('BA053');
    expect(ren.querySelector('.sr-ren-cab .sr-ren-prod + .sr-cant')).toBeTruthy();
  });

  it('[GP.RF.35] el aviso de clientes nuevos va DESPUÉS de los pedidos, y la lista dice cuándo se cargó', async () => {
    await montar();
    clic('Preventa');
    const aviso = el().querySelector('app-clientes-nuevos-aviso')!;
    const pedido = el().querySelector('.sr-ped')!;
    expect(pedido.compareDocumentPosition(aviso) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(c.sucursalAl()).not.toBeNull();
    expect(el().querySelector('.sr-dias app-freshness-pill')).toBeTruthy();
  });

  it('[GP.RF.29] ⭐ con la lista de clientes nuevos topada, el aviso dice «Más de 500», no un 500 que parece exacto', async () => {
    cn.resumen = vi.fn(() => of({ scope: 'propios', customers: 500, order_ids: [], truncated: true }));
    await montar();
    expect(texto()).toContain('Más de 500 clientes nuevos sin clave de Kepler');
  });

  it('[GP.RF.29] NEGATIVA: sin tope (o servidor anterior, sin el campo) dice la cifra tal cual', async () => {
    cn.resumen = vi.fn(() => of({ scope: 'propios', customers: 12, order_ids: [] }));
    await montar();
    expect(texto()).toContain('12 clientes nuevos sin clave de Kepler');
    expect(texto()).not.toContain('Más de');
  });

  it('[GP.RF.35] NEGATIVA: el escáner ya no comparte clase con la nota «búscalo en bodega» (le ponía borde ámbar)', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    const buscar = el().querySelectorAll('.sr-buscar');
    expect(buscar.length).toBe(1);
    expect(buscar[0].querySelector('#sr-buscar')).toBeTruthy();
    expect(buscar[0].closest('.sr-fijo')).toBeTruthy();
  });

  // ── [GP.RF.31] Cambiar lo que faltó por otro producto (decisión de Edgar, 2026-11-17) ──────────
  const VALENTINA = () => ({
    for_line_id: 'pl2', for_product_name: 'SALSA MAGA', missing: 2, unit: 'CJA',
    data: [{ product_id: 'p9', sku: 'SV1', product_name: 'SALSA VALENTINA', units: [{ unit: 'CJA', factor: 12, price: 200 }], stock_qty: 48, stock_state: 'con_existencia' as const, match: 'nombre' as const }],
  });
  const botonQueDice = (t: string): HTMLButtonElement | undefined =>
    Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.includes(t)) as HTMLButtonElement | undefined;

  it('[GP.RF.31] ⭐ lo que faltó se cambia por otro producto, y al servidor viajan sólo producto, unidad y cantidad', async () => {
    pv['substitutes'] = vi.fn(() => of(VALENTINA()));
    await sinSalsa();
    clic('Cambiar por otro producto');
    expect(pv['substitutes']).toHaveBeenCalledWith('o-rosy', 'pl2', '');
    expect(texto()).toContain('Faltan 2 CJA');
    botonQueDice('SALSA VALENTINA')!.click();
    fix.detectChanges();
    // Misma unidad que el renglón: propone lo que faltó.
    expect(c.cambioCant()).toBe(2);
    clic('Poner');
    expect(texto()).toContain('En su lugar: 2 CJA de SALSA VALENTINA');
    clic('Terminé de surtir');
    expect(pv.finish).toHaveBeenCalledWith('o-rosy', { lines: [
      { line_id: 'pl1', picked: 5 },
      { line_id: 'pl2', picked: 0, substitute: { product_id: 'p9', unit: 'CJA', quantity: 2 }, reason: 'sin_existencia' },
    ] });
  });

  it('[GP.RF.31] NEGATIVA: un producto que ya va en otro renglón se ofrece apagado (el servidor rechazaría el cierre)', async () => {
    pv['substitutes'] = vi.fn(() => of(VALENTINA()));
    await sinSalsa();
    c.otraUnidad.set({ 'pl-otro': { product_id: 'p9', unit: 'CJA', quantity: 1, otro: true, product_name: 'SALSA VALENTINA' } });
    clic('Cambiar por otro producto');
    const b = botonQueDice('SALSA VALENTINA')!;
    expect(b.disabled).toBe(true);
    expect(b.textContent).toContain('ya va en otro renglón');
    c.elegirCambio(c.ola()!.lines.find((l) => l.id === 'pl2')!, VALENTINA().data[0]);
    expect(c.cambioElegido()).toBeNull();
  });

  it('[GP.RF.31] NEGATIVA: sin elegir producto o con cantidad 0, «Poner» queda apagado', async () => {
    pv['substitutes'] = vi.fn(() => of(VALENTINA()));
    await sinSalsa();
    clic('Cambiar por otro producto');
    expect(boton('Poner')?.disabled).toBe(true);
    botonQueDice('SALSA VALENTINA')!.click();
    c.cambioCant.set(0);
    fix.detectChanges();
    expect(boton('Poner')?.disabled).toBe(true);
  });

  // ── [MCP.3.15] Indicaciones del vendedor ───────────────────────────────────────────────
  const IND = 'Las Sabritas con caducidad de diciembre en adelante. Bajar por la puerta de atrás.';
  const conIndicaciones = (): void => {
    pv['inbox'].mockReturnValue(of(BANDEJA([PV({ instructions: IND }), PV({ order_id: 'o-vero', code: 'PD-2026-00070', customer_name: 'VERO VASCO' })])));
    pv['detail'].mockReturnValue(of({ ...DETALLE(), order: { ...DETALLE().order, instructions: IND } }));
  };

  it('[MCP.3.15] en la bandeja, el pedido con indicaciones lo dice; el que no trae, no', async () => {
    conIndicaciones();
    await montar();
    clic('Preventa');
    const tarjetas = Array.from(el().querySelectorAll('.sr-ped')).map((n) => (n.textContent ?? '').replace(/\s+/g, ' '));
    expect(tarjetas.find((t) => t.includes('ABARROTES ROSY'))).toContain('Con indicaciones del vendedor');
    expect(tarjetas.find((t) => t.includes('VERO VASCO'))).not.toContain('Con indicaciones');
  });

  it('[MCP.3.15] al surtir, las indicaciones salen completas en el recuadro de arriba de la lista', async () => {
    conIndicaciones();
    await montar();
    clic('Preventa');
    clic('Surtir este');
    const caja = el().querySelector('.sr-ind');
    expect(caja).toBeTruthy();
    expect(caja?.getAttribute('role')).toBe('note');
    expect(caja?.querySelector('.sr-ind-txt')?.textContent).toBe(IND);
    // Va antes que los renglones: lo primero que lee el surtidor.
    const primerRenglon = el().querySelector('.sr-cant');
    expect(caja && primerRenglon && (caja.compareDocumentPosition(primerRenglon) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
  });

  it('[MCP.3.15] con indicaciones, «Terminé de surtir» espera a «Cumplí las indicaciones»', async () => {
    conIndicaciones();
    await montar();
    clic('Preventa');
    clic('Surtir este');
    clic('Completo');
    clic('Completo');
    expect(c.pendientesTotal()).toBe(0);
    expect(boton('Terminé de surtir')?.disabled).toBe(true);
    expect(texto()).toContain('Falta marcar «Cumplí las indicaciones»');
    const marca = el().querySelector<HTMLInputElement>('#sr-ind-ok');
    marca!.click();
    fix.detectChanges();
    expect(boton('Terminé de surtir')?.disabled).toBe(false);
    clic('Terminé de surtir');
    expect(pv['finish']).toHaveBeenCalled();
  });

  it('[MCP.3.15] prueba negativa: sin indicaciones no hay recuadro ni marca que pedir', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    expect(el().querySelector('.sr-ind')).toBeNull();
    clic('Completo');
    clic('Completo');
    expect(boton('Terminé de surtir')?.disabled).toBe(false);
    expect(texto()).not.toContain('Cumplí las indicaciones');
  });

  it('[MCP.3.15] la marca no se arrastra al siguiente pedido', async () => {
    conIndicaciones();
    await montar();
    clic('Preventa');
    clic('Surtir este');
    el().querySelector<HTMLInputElement>('#sr-ind-ok')!.click();
    fix.detectChanges();
    expect(c.indicacionesOk()).toBe(true);
    c['abrirPedido']({ ...DETALLE(), order: { ...DETALLE().order, order_id: 'o-otro', instructions: 'Otra cosa' } });
    fix.detectChanges();
    expect(c.indicacionesOk()).toBe(false);
    expect(c.faltaMarcarIndicaciones()).toBe(true);
  });

  it('prueba negativa: no deja cerrar con renglones sin tocar', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    clic('Completo');
    expect(boton('Terminé de surtir')?.disabled).toBe(true);
    expect(pv.finish).not.toHaveBeenCalled();
  });

  it('lo marcado se queda en el celular: si se cierra la app, al continuar sigue marcado', async () => {
    await montar();
    clic('Preventa');
    clic('Surtir este');
    clic('Completo');
    TestBed.resetTestingModule();
    pv.inbox = vi.fn(() => of(BANDEJA([DETALLE().order]))); // sigue "surtiendo" a mi nombre
    await montar({}, 'abre'); // vuelve a abrir en Sucursal, donde quedó el pedido a medias
    clic('Continuar');
    const b = c.ola()!.lines.find((l) => l.id === 'pl1')!;
    expect(b.status).toBe('surtido');
    expect(b.qty_picked).toBe(5);
  });

  it('un pedido que surte OTRA persona se ve, pero no se puede tomar', async () => {
    pv.inbox = vi.fn(() => of(BANDEJA([PV({ state: 'surtiendo', started: { user_id: 'otro', name: 'Félix Herrera', at: '2026-10-19T19:00:00.000Z' } })])));
    await montar();
    clic('Preventa');
    expect(texto()).toContain('Lo está surtiendo Félix Herrera');
    expect(boton('Surtir este')).toBeFalsy();
    expect(boton('Continuar')).toBeFalsy();
  });

  it('si otro lo tomó primero, lo dice y refresca la lista (no se queda atorado)', async () => {
    pv.start = vi.fn(() => throwError(() => ({ status: 409, error: { message: 'Ya lo está surtiendo Félix Herrera desde 13:05.' } })));
    await montar({}, 'abre'); // abre en Sucursal: la bandeja se pide una vez al abrir
    clic('Surtir este');
    expect(c.fase()).toBe('listo');
    expect(c.tomando()).toBe(false);
    expect(pv.inbox).toHaveBeenCalledTimes(2);
  });

  it('⭐ el aviso de la campana (?pedido=) abre ese pedido directo en esta pantalla', async () => {
    await montar({ pedido: 'o-rosy' });
    expect(c.origen()).toBe('SUCURSAL');
    expect(pv.start).toHaveBeenCalledWith('o-rosy');
    expect(c.fase()).toBe('surtiendo');
  });

  // [GP.RF.27] Antes, con un surtido de Telemarketing a medias, el aviso de la campana lo retomaba
  // primero y el pedido avisado no se abría. Ahora se abre el pedido, y lo de Telemarketing no se
  // pierde: queda en el aviso de la lista.
  it('[GP.RF.27] con un surtido de Telemarketing a medias, el aviso de la campana abre su pedido y lo otro queda avisado', async () => {
    api.misOlas = vi.fn(() => of([OLA()]));
    await montar({ pedido: 'o-rosy' });
    expect(pv.start).toHaveBeenCalledWith('o-rosy');
    expect(api.tomarSiguiente).not.toHaveBeenCalled();
    expect(c.olaAMedias()?.code).toBe(OLA().code);
  });

  it('⭐ [GP.11.5] NEGATIVA: con la ola tomada y SIN carreta, no hay renglones ni «Terminé de surtir»: primero la carreta', async () => {
    carretaLista = false;
    await montar();
    clic('Tomar el que más urge');
    expect(el().querySelector('.sc-sustituta')).not.toBeNull();
    expect(cantidades()).toEqual([]);
    expect(texto()).not.toContain('Terminé de surtir');
  });

  it('⭐ con la ola tomada, la cantidad sale en la presentación de la hoja y la base debajo', async () => {
    await montar();
    clic('Tomar el que más urge');
    expect(cantidades()).toEqual(['Surtir 3 BTO']);
    expect(texto()).toContain('= 75 KG');
    expect(texto()).toContain('UD4001-0002840');
  });

  it('sin presentación (pedido de la Suite) muestra la unidad base, sin el "=" de abajo', async () => {
    api.tomarSiguiente = vi.fn(() => of(ASIGNADA(OLA([L({ qty_presentacion: null, unidad_presentacion: null, qty_requested: 12, qty_unit: 'PAQ' })]))));
    await montar();
    clic('Tomar el que más urge');
    expect(cantidades()).toEqual(['Surtir 12 PAQ']);
    expect(texto()).not.toContain('= 12');
  });

  it('una presentación en 0 se ignora: no muestra "0 BTO"', async () => {
    api.tomarSiguiente = vi.fn(() => of(ASIGNADA(OLA([L({ qty_presentacion: 0 })]))));
    await montar();
    clic('Tomar el que más urge');
    expect(cantidades()).toEqual(['Surtir 75 KG']);
  });

  it('sin trabajo: lo dice y lista los pedidos bloqueados para avisar a la consola', async () => {
    api.tomarSiguiente = vi.fn(() =>
      of({
        estado: 'sin_trabajo',
        motivo: 'No hay pedidos autorizados por surtir en este almacén.',
        armado: {
          creadas: [], fallidas: [], vacios: [],
          bloqueados: [{ code: 'UD4001-0002999', motivo: '1 renglón(es) con clave fuera del catálogo' }],
          atorados: { count: 7, desde: '2026-07-15' },
        },
        atoradas: [],
      } as PickerTakeNextResponse),
    );
    await montar();
    clic('Tomar el que más urge');
    expect(c.fase()).toBe('listo');
    expect(texto()).toContain('No hay pedidos por surtir');
    expect(texto()).toContain('UD4001-0002999');
    expect(texto()).toContain('7 pedidos siguen autorizados');
  });

  it('las olas de la consola que no arrancaron se avisan arriba', async () => {
    api.tomarSiguiente = vi.fn(() => of(ASIGNADA(OLA(), { atoradas: [{ code: 'W-2026-00007', motivo: 'clave fuera del catálogo' }] })));
    await montar();
    clic('Tomar el que más urge');
    expect(texto()).toContain('Avísale a tu supervisor');
    expect(texto()).toContain('W-2026-00007');
  });

  it('si tomar falla, avisa y sigue en "listo" (no se queda cargando)', async () => {
    api.tomarSiguiente = vi.fn(() => throwError(() => ({ error: { message: 'sin conexión' } })));
    await montar();
    clic('Tomar el que más urge');
    expect(c.tomando()).toBe(false);
    expect(c.fase()).toBe('listo');
  });

  // ── Surtir ──────────────────────────────────────────────────────────────────────────────

  async function surtiendo(lines: PickerWaveLine[] = [L()]): Promise<void> {
    api.tomarSiguiente = vi.fn(() => of(ASIGNADA(OLA(lines))));
    await montar();
    clic('Tomar el que más urge');
  }

  /** [GP.ST.3] En Telemarketing el renglón pendiente es un botón compacto: tocarlo abre «¿Cuánto surtiste?». */
  function abrirRenglon(): void {
    (el().querySelector('.sr-fila') as HTMLButtonElement).click();
    fix.detectChanges();
  }

  /**
   * [GP.ST.2] En Telemarketing no hay «Completo» de un toque: se abre la cantidad del primer renglón pendiente,
   * se teclea (`'todo'` = lo pedido, en la unidad en que cuenta) y, si faltó, se elige el motivo.
   */
  function surtirCon(n: number | 'todo', motivo?: string): void {
    abrirRenglon();
    const max = Number((texto().match(/Entre 0 y ([\d.]+)/) ?? [])[1]);
    c.borrador.set(n === 'todo' ? max : n);
    fix.detectChanges();
    if (motivo) clic(motivo);
    clic('Guardar');
  }

  it('[GP.ST.2] NEGATIVA: en Telemarketing no hay «Completo» de un toque; el renglón pide teclear cuánto', async () => {
    await surtiendo();
    expect(boton('Completo')).toBeUndefined();
    expect(boton('Faltó')).toBeUndefined();
    expect(el().querySelector('.sr-fila')).toBeTruthy();
  });

  it('⭐ teclear lo pedido manda lo pedido en la unidad BASE y el renglón pasa a "Ya surtidos"', async () => {
    await surtiendo();
    surtirCon('todo');
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 75, status: undefined });
    expect(c.pendientes().length).toBe(0);
    expect(c.hechas().length).toBe(1);
    expect(texto()).toContain('1 / 1');
  });

  it('⭐ Faltante se captura en la presentación (2 BTO) y se guarda convertido a la base (50 KG)', async () => {
    await surtiendo();
    abrirRenglon();
    expect(texto()).toContain('¿Cuánto surtiste? (BTO)');
    c.borrador.set(2);
    fix.detectChanges();
    // [GP.ST.2] NEGATIVA: sin motivo elegido no guarda (nada viene elegido de antemano).
    expect(texto()).toContain('Faltaron 1 BTO: elige por qué para guardar');
    expect(boton('Guardar')?.disabled).toBe(true);
    c.guardarFaltante(c.pendientes()[0]);
    expect(api.pick).not.toHaveBeenCalled();
    clic('El sistema dice que hay, pero no lo encontré');
    clic('Guardar');
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 50, status: undefined, reason_code: 'no_localizado' });
    expect(texto()).toContain('Faltaron 1 de 3 BTO');
  });

  // [GP.9.2] El caso Canindo: 10 CJA capturadas con caja de 40 (= 400 PAQ); hoy la CJA es de 25.
  const CANINDO = L({
    sku: '95644', product_name: 'CHILITO', qty_requested: 400, qty_unit: 'PAQ', qty_presentacion: 10, unidad_presentacion: 'CJA',
    existencia: 900, existencia_unidad: 'PAQ',
    aviso_caja: {
      tipo: 'capturada_con_otra', unidad: 'CJA', factor_antes: 40, factor_hoy: 25, desde: null,
      texto: 'El pedido se capturó con CJA de 40 y hoy la CJA es de 25. Cuenta 400 PAQ, no cajas.',
    },
  });

  it('⭐ [GP.9.2] caja capturada con otro factor: la hoja manda contar en la BASE (400 PAQ), no «10 CJA», y lo dice', async () => {
    await surtiendo([CANINDO]);
    expect(texto()).toContain('Cuenta 400 PAQ, no cajas.');
    expect(c.cantidadPrincipal(c.pendientes()[0])).toBe('400 PAQ');
    abrirRenglon();
    expect(texto()).toContain('¿Cuánto surtiste? (PAQ)');
    c.borrador.set(250);
    fix.detectChanges();
    clic('No había en la sucursal');
    clic('Guardar');
    // 250 PAQ tal cual — con el factor viejo habrían sido 250 × 40.
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 250, status: undefined, reason_code: 'sin_existencia' });
  });

  it('[GP.9.2] caja en transición: se avisa, pero se sigue contando en la presentación de la hoja', async () => {
    await surtiendo([L({ aviso_caja: { tipo: 'transicion', unidad: 'BTO', factor_antes: 20, factor_hoy: 25, desde: '2026-11-10T16:00:00.000Z',
      texto: 'La BTO cambió de 20 a 25 el 10 nov: revisa cuántas piezas trae antes de contarla por caja.' } })]);
    expect(texto()).toContain('La BTO cambió de 20 a 25 el 10 nov');
    abrirRenglon();
    expect(texto()).toContain('¿Cuánto surtiste? (BTO)');
  });

  it('[GP.9.2] sin aviso no se pinta ninguna nota de caja (prueba negativa)', async () => {
    await surtiendo();
    expect(fix.nativeElement.querySelector('.sr-tip-caja')).toBeNull();
  });

  it('no deja guardar más de lo pedido (4 BTO de 3) ni el campo vacío (prueba negativa)', async () => {
    await surtiendo();
    abrirRenglon();
    // [GP.ST.2] Sale vacío: no se puede dar Enter sin contar.
    expect(c.borrador()).toBeNull();
    c.borrador.set(4);
    fix.detectChanges();
    expect(boton('Guardar')?.disabled).toBe(true);
    c.borrador.set(null);
    fix.detectChanges();
    expect(boton('Guardar')?.disabled).toBe(true);
  });

  it('capturar la presentación completa guarda lo pedido EXACTO (sin 74.99999 por la división)', async () => {
    await surtiendo([L({ qty_requested: 61.74, qty_presentacion: 3 })]);
    abrirRenglon();
    c.borrador.set(3);
    fix.detectChanges();
    clic('Guardar');
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 61.74, status: undefined });
  });

  it('No había manda 0 con causa "agotado", y en Telemarketing también espera el motivo', async () => {
    await surtiendo();
    abrirRenglon();
    clic('No había nada');
    expect(api.pick).not.toHaveBeenCalled();
    clic('Dañado o caducado');
    clic('Guardar');
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 0, status: 'agotado', reason_code: 'danado' });
    expect(texto()).toContain('No había');
  });

  it('un renglón ya surtido se puede corregir', async () => {
    await surtiendo();
    surtirCon('todo');
    clic('Corregir');
    expect(c.editando()).toBe('l1');
  });

  it('el buscador filtra por nombre o código', async () => {
    await surtiendo([L(), L({ id: 'l2', product_id: 'p2', product_name: 'PAL JUMBO CEREZA', sku: '70079' })]);
    c.busqueda.set('70079');
    fix.detectChanges();
    expect(c.pendientes().map((l) => l.id)).toEqual(['l2']);
  });

  it('al marcar un renglón encontrado con el buscador, el buscador se limpia para escanear el siguiente', async () => {
    await surtiendo([L(), L({ id: 'l2', product_id: 'p2', product_name: 'PAL JUMBO CEREZA', sku: '70079' })]);
    c.busqueda.set('70079');
    fix.detectChanges();
    surtirCon('todo');
    expect(c.busqueda()).toBe('');
    expect(c.pendientes().map((l) => l.id)).toEqual(['l1']);
  });

  it('⭐ el escáner encuentra el producto por su CÓDIGO DE BARRAS (lo que trae la etiqueta)', async () => {
    await surtiendo([L(), L({ id: 'l2', product_id: 'p2', product_name: 'PAL JUMBO CEREZA', sku: '70079', barcode: '7509999999999' })]);
    c.busqueda.set('7509999999999');
    fix.detectChanges();
    expect(c.visibles().map((l) => l.id)).toEqual(['l2']);
  });

  it('⭐ escanear algo que no está en el surtido lo DICE (no "ya pasaste por todos")', async () => {
    await surtiendo();
    c.busqueda.set('000000');
    fix.detectChanges();
    expect(texto()).toContain('Ningún renglón de este surtido coincide');
    expect(texto()).not.toContain('Ya pasaste por todos');
  });

  it('[GP.ST.2] Enter del escáner con una sola coincidencia abre «¿Cuánto surtiste?» de ese renglón (no lo marca)', async () => {
    await surtiendo([L(), L({ id: 'l2', product_id: 'p2', sku: '70079', barcode: '7509999999999' })]);
    c.busqueda.set('70079');
    fix.detectChanges();
    c.enterBuscar();
    fix.detectChanges();
    expect(c.editando()).toBe('l2');
    expect(c.borrador()).toBeNull();
    expect(api.pick).not.toHaveBeenCalled();
  });

  it('[GP.ST.2] ⭐ escanear la presentación pedida en Telemarketing NO marca Completo: abre la cantidad vacía', async () => {
    await surtiendo([L({ presentaciones: [{ unit: 'BTO', codigos: ['7500000000777'] }] })]);
    c.busqueda.set('7500000000777');
    fix.detectChanges();
    c.enterBuscar();
    fix.detectChanges();
    expect(api.pick).not.toHaveBeenCalled();
    expect(c.ola()!.lines[0].status).toBe('pendiente');
    expect(c.editando()).toBe('l1');
    expect(texto()).toContain('¿Cuánto surtiste? (BTO)');
    expect(c.busqueda()).toBe('');
  });

  it('[GP.ST.2] ⭐ escanear la presentación pedida en Telemarketing NO marca Completo: abre la cantidad vacía', async () => {
    await surtiendo([L({ presentaciones: [{ unit: 'BTO', codigos: ['7500000000777'] }] })]);
    c.busqueda.set('7500000000777');
    fix.detectChanges();
    c.enterBuscar();
    fix.detectChanges();
    expect(api.pick).not.toHaveBeenCalled();
    expect(c.ola()!.lines[0].status).toBe('pendiente');
    expect(c.editando()).toBe('l1');
    expect(texto()).toContain('¿Cuánto surtiste? (BTO)');
    expect(c.busqueda()).toBe('');
  });

  it('⭐ un renglón marcado se queda EN SU LUGAR (encogido): la lista no se mueve bajo el dedo', async () => {
    await surtiendo([L(), L({ id: 'l2', product_id: 'p2', sku: '70079' }), L({ id: 'l3', product_id: 'p3', sku: '70080' })]);
    const orden = (): string[] => c.visibles().map((l) => l.id);
    surtirCon('todo');
    expect(orden()).toEqual(['l1', 'l2', 'l3']);
    expect(el().querySelectorAll('.sr-hecho').length).toBe(1);
  });

  it('"Ocultar los ya surtidos" deja sólo lo pendiente', async () => {
    await surtiendo([L(), L({ id: 'l2', product_id: 'p2', sku: '70079' })]);
    surtirCon('todo');
    clic('Ocultar los ya surtidos');
    expect(c.visibles().map((l) => l.id)).toEqual(['l2']);
  });

  it('el faltante dice el máximo, y explica por qué no deja guardar si se pasa', async () => {
    await surtiendo();
    abrirRenglon();
    expect(texto()).toContain('Entre 0 y 3 BTO');
    c.borrador.set(5);
    fix.detectChanges();
    expect(texto()).toContain('No puede ser más de 3 BTO');
  });

  it('sin conexión lo avisa arriba', async () => {
    await surtiendo();
    window.dispatchEvent(new Event('offline'));
    fix.detectChanges();
    expect(texto()).toContain('Sin conexión');
    window.dispatchEvent(new Event('online'));
    fix.detectChanges();
    expect(texto()).not.toContain('Sin conexión');
  });

  it('si guardar falla, el renglón sigue pendiente y los botones vuelven a servir', async () => {
    await surtiendo();
    api.pick = vi.fn(() => throwError(() => ({ status: 500, error: { message: 'caído' } })));
    surtirCon('todo');
    expect(c.pendientes().length).toBe(1);
    expect(c.guardando().size).toBe(0);
    // Lo tecleado sigue ahí para volver a guardar.
    expect(boton('Guardar')?.disabled).toBe(false);
  });

  it('⭐ un 409 al guardar (la consola canceló la ola) regresa a "Tomar siguiente": no deja la pantalla sin salida', async () => {
    await surtiendo();
    api.pick = vi.fn(() => throwError(() => ({ status: 409, error: { message: 'La ola está cancelada' } })));
    surtirCon('todo');
    expect(c.fase()).toBe('listo');
    expect(c.ola()).toBeNull();
  });

  // ── [GP.ST.3] Renglón compacto, cajas + piezas, aviso tras guardar, resumen de faltantes ─────

  /** 2 CJA de 25 = 50 PZA: se cuenta en cajas completas + piezas sueltas. */
  const CAJAS = (p: Partial<PickerWaveLine> = {}): PickerWaveLine =>
    L({ product_name: 'PALETA FRESA', qty_requested: 50, qty_unit: 'PZA', qty_presentacion: 2, unidad_presentacion: 'CJA',
      existencia: 300, existencia_unidad: 'PZA', ...p });
  /** El servidor decide el estado por la cantidad, contra lo pedido de cada renglón. */
  const pickContra = (pedido: number) =>
    vi.fn((_w: string, lineId: string, dto: { qty_picked: number; status?: string }) =>
      of({ id: lineId, qty_picked: dto.qty_picked, status: dto.status ?? (dto.qty_picked === 0 ? 'agotado' : dto.qty_picked < pedido ? 'faltante' : 'surtido') }));
  const casilla = (id: string): HTMLInputElement | null => el().querySelector('#' + id);

  it('[GP.ST.3] ⭐ el renglón pendiente es UN botón compacto: cantidad, producto y existencia; no abre nada solo', async () => {
    await surtiendo([CAJAS()]);
    const fila = el().querySelector('.sr-fila') as HTMLButtonElement;
    expect(fila.tagName).toBe('BUTTON');
    expect(fila.getAttribute('aria-label')).toBe('Contar PALETA FRESA, 2 CJA');
    expect(cantidades()).toEqual(['Surtir 2 CJA']);
    expect(datoExist()).toBe('Hay 300 PZA en el sistema');
    expect(boton('Guardar')).toBeUndefined();
    expect(c.editando()).toBeNull();
  });

  it('[GP.ST.3] ⭐ cajas completas + piezas sueltas: 1 CJA y 7 PZA se guardan como 32 PZA (la base)', async () => {
    api.pick = pickContra(50);
    await surtiendo([CAJAS()]);
    abrirRenglon();
    expect(casilla('sr-q-l1')).toBeTruthy();
    expect(casilla('sr-qp-l1')).toBeTruthy();
    expect(texto()).toContain('CJA completas');
    expect(texto()).toContain('PZA sueltas');
    c.borrador.set(1);
    c.borradorPz.set(7);
    fix.detectChanges();
    expect(texto()).toContain('= 32 de 50 PZA');
    // Faltó: sin motivo no guarda (la regla de GP.ST.2 sigue igual con dos casillas).
    expect(boton('Guardar')?.disabled).toBe(true);
    clic('No había en la sucursal');
    clic('Guardar');
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 32, status: undefined, reason_code: 'sin_existencia' });
    expect(texto()).toContain('Faltaron 18 PZA');
  });

  it('[GP.ST.3] las cajas pedidas completas guardan lo pedido EXACTO, y 0 CJA + 50 PZA también es completo', async () => {
    api.pick = pickContra(50);
    await surtiendo([CAJAS(), CAJAS({ id: 'l2', product_id: 'p2', sku: '70079' })]);
    abrirRenglon();
    c.borrador.set(2);
    fix.detectChanges();
    clic('Guardar');
    expect(api.pick).toHaveBeenLastCalledWith('ola-1', 'l1', { qty_picked: 50, status: undefined });
    abrirRenglon();
    c.borrador.set(0);
    c.borradorPz.set(50);
    fix.detectChanges();
    expect(texto()).not.toContain('elige por qué');
    clic('Guardar');
    expect(api.pick).toHaveBeenLastCalledWith('ola-1', 'l2', { qty_picked: 50, status: undefined });
    expect(c.pendientes().length).toBe(0);
  });

  it('[GP.ST.3] NEGATIVA: medias cajas o piezas negativas no se guardan, y dice por qué', async () => {
    await surtiendo([CAJAS()]);
    abrirRenglon();
    c.borrador.set(1.5);
    fix.detectChanges();
    expect(texto()).toContain('Escribe números enteros.');
    expect(boton('Guardar')?.disabled).toBe(true);
    c.borrador.set(1);
    c.borradorPz.set(-3);
    fix.detectChanges();
    expect(texto()).toContain('Escribe números enteros.');
    expect(boton('Guardar')?.disabled).toBe(true);
    expect(api.pick).not.toHaveBeenCalled();
  });

  it('[GP.ST.3] NEGATIVA: más de lo pedido (2 CJA y 1 PZA de 50 PZA) no se guarda y lo dice en las dos unidades', async () => {
    await surtiendo([CAJAS()]);
    abrirRenglon();
    c.borrador.set(2);
    c.borradorPz.set(1);
    fix.detectChanges();
    expect(texto()).toContain('No puede ser más de 2 CJA (50 PZA).');
    expect(boton('Guardar')?.disabled).toBe(true);
    expect(texto()).not.toContain('= 51');
  });

  it('[GP.ST.3] NEGATIVA: con las dos casillas vacías no se guarda', async () => {
    await surtiendo([CAJAS()]);
    abrirRenglon();
    expect(c.borrador()).toBeNull();
    expect(c.borradorPz()).toBeNull();
    expect(boton('Guardar')?.disabled).toBe(true);
  });

  it('[GP.ST.3] Enter en las cajas: si faltan, pasa a las piezas; si completa, guarda', async () => {
    api.pick = pickContra(50);
    await surtiendo([CAJAS()]);
    abrirRenglon();
    c.borrador.set(1);
    fix.detectChanges();
    c.enterCajas(c.pendientes()[0]);
    expect(document.activeElement?.id).toBe('sr-qp-l1');
    expect(api.pick).not.toHaveBeenCalled();
    c.borrador.set(2);
    fix.detectChanges();
    c.enterCajas(c.pendientes()[0]);
    expect(api.pick).toHaveBeenCalledWith('ola-1', 'l1', { qty_picked: 50, status: undefined });
  });

  it('[GP.ST.3] «No había nada» pone las dos casillas en 0', async () => {
    await surtiendo([CAJAS()]);
    abrirRenglon();
    clic('No había nada');
    expect(c.borrador()).toBe(0);
    expect(c.borradorPz()).toBe(0);
  });

  it('[GP.ST.3] ⭐ tras guardar se ve qué quedó, con «Corregir», y se va solo a los 8 s', async () => {
    api.pick = pickContra(50);
    await surtiendo([CAJAS(), CAJAS({ id: 'l2', product_id: 'p2', sku: '70079' })]);
    vi.useFakeTimers();
    try {
      abrirRenglon();
      c.borrador.set(1);
      c.borradorPz.set(7);
      fix.detectChanges();
      clic('No había en la sucursal');
      clic('Guardar');
      expect(el().querySelector('.sr-guardado span')?.textContent?.trim()).toBe('PALETA FRESA: faltaron 18 PZA');
      expect(el().querySelector('.sr-guardado-b')?.textContent?.trim()).toBe('Corregir');
      vi.advanceTimersByTime(7999);
      fix.detectChanges();
      expect(el().querySelector('.sr-guardado')).toBeTruthy();
      vi.advanceTimersByTime(1);
      fix.detectChanges();
      expect(el().querySelector('.sr-guardado')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('[GP.ST.3] ⭐ «Corregir» del aviso reabre el renglón con lo guardado partido en cajas y piezas', async () => {
    api.pick = pickContra(50);
    await surtiendo([CAJAS(), CAJAS({ id: 'l2', product_id: 'p2', sku: '70079' })]);
    abrirRenglon();
    c.borrador.set(1);
    c.borradorPz.set(7);
    fix.detectChanges();
    clic('No había en la sucursal');
    clic('Guardar');
    (el().querySelector('.sr-guardado-b') as HTMLButtonElement).click();
    fix.detectChanges();
    expect(c.editando()).toBe('l1');
    expect(c.borrador()).toBe(1);
    expect(c.borradorPz()).toBe(7);
    expect(el().querySelector('.sr-guardado')).toBeNull();
  });

  it('[GP.ST.3] con una sola casilla (BTO de KG) corregir trae lo guardado en la presentación', async () => {
    await surtiendo();
    abrirRenglon();
    c.borrador.set(2);
    fix.detectChanges();
    clic('No había en la sucursal');
    clic('Guardar');
    c.corregirUltimo();
    fix.detectChanges();
    expect(c.editando()).toBe('l1');
    expect(c.borrador()).toBe(2);
  });

  it('[GP.ST.3] NEGATIVA: bultos de peso (3 BTO = 75 KG) siguen con UNA casilla: el factor es un promedio', async () => {
    await surtiendo();
    abrirRenglon();
    expect(casilla('sr-q-l1')).toBeTruthy();
    expect(casilla('sr-qp-l1')).toBeNull();
    expect(c.dosCampos(c.pendientes()[0])).toBe(false);
  });

  it('[GP.ST.3] NEGATIVA: factor no entero (61.74 KG en 3) o sin presentación: una casilla', async () => {
    await surtiendo([CAJAS({ qty_requested: 52 , qty_presentacion: 3 }), L({ id: 'l2', qty_presentacion: null, unidad_presentacion: null, qty_unit: 'PAQ' })]);
    const [a, b] = c.ola()!.lines;
    expect(c.dosCampos(a)).toBe(false);
    expect(c.dosCampos(b)).toBe(false);
  });

  it('[GP.ST.3] ⭐ al pasar por todos, la lista de lo que faltó va antes de «Terminé», y cada uno se corrige de un toque', async () => {
    api.pick = pickContra(50);
    await surtiendo([CAJAS(), CAJAS({ id: 'l2', product_id: 'p2', sku: '70079', product_name: 'PALETA UVA' })]);
    surtirCon('todo');
    surtirCon(1, 'No había en la sucursal');
    expect(texto()).toContain('Ya pasaste por todos los renglones: 1 completo, 1 con faltante.');
    const b = el().querySelector('.sr-res-b') as HTMLButtonElement;
    expect(b.getAttribute('aria-label')).toBe('Corregir PALETA UVA');
    expect(b.textContent).toContain('Faltaron 1 CJA');
    b.click();
    fix.detectChanges();
    expect(c.editando()).toBe('l2');
  });

  it('[GP.ST.3] NEGATIVA: un renglón guardado con faltante NO despliega los motivos debajo; se cambian con «Corregir»', async () => {
    api.pick = pickContra(50);
    await surtiendo([CAJAS(), CAJAS({ id: 'l2', product_id: 'p2', sku: '70079' })]);
    surtirCon(1, 'El sistema dice que hay, pero no lo encontré');
    expect(c.editando()).toBeNull();
    expect(el().querySelector('.sr-motivo')).toBeNull();
    clic('Corregir');
    expect(el().querySelector('.sr-falta .sr-motivo')).toBeTruthy();
    expect(c.motivoListo('l1')).toBe(true);
  });

  it('[GP.ST.3] NEGATIVA: si todo salió completo no hay lista de faltantes, sólo «Revisa y termina»', async () => {
    api.pick = pickContra(50);
    await surtiendo([CAJAS()]);
    surtirCon('todo');
    expect(el().querySelector('.sr-res')).toBeNull();
    expect(texto()).toContain('Ya pasaste por todos los renglones. Revisa y termina.');
  });

  it('[GP.ST.3] el encabezado dice cuánto suma el pedido por unidad, y «Sin ubicación» UNA vez, no en cada renglón', async () => {
    await surtiendo([CAJAS(), CAJAS({ id: 'l2', product_id: 'p2', sku: '70079' }), L({ id: 'l3', product_id: 'p3', sku: '70080' })]);
    expect(texto()).toContain('3 renglones · 4 CJA, 3 BTO · Sin ubicación dada de alta');
    expect(texto().split('Sin ubicación dada de alta').length - 1).toBe(1);
  });

  it('[GP.ST.3] NEGATIVA: con una ubicación dada de alta no se dice «Sin ubicación» en el encabezado', async () => {
    await surtiendo([CAJAS({ bin_code: 'BC110' }), CAJAS({ id: 'l2', product_id: 'p2', sku: '70079' })]);
    expect(texto()).not.toContain('Sin ubicación dada de alta');
    expect(texto()).toContain('Ubicación BC110');
  });

  // ── [GP.3c] Existencia y ubicación ─────────────────────────────────────────────────────

  const datoExist = (): string => (el().querySelector('.sr-ren .sr-dato')?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('⭐ alcanza: "Hay 300 KG en el sistema", sin alarma', async () => {
    await surtiendo();
    expect(datoExist()).toBe('Hay 300 KG en el sistema');
    expect(c.existenciaEstado(c.ola()!.lines[0])).toBe('ok');
  });

  it('⭐ alcanza para menos de lo pedido: lo marca ANTES de caminar', async () => {
    await surtiendo([L({ existencia: 40 })]);
    expect(datoExist()).toBe('Hay sólo 40 KG en el sistema');
    expect(el().querySelector('.sr-exist-poca')).toBeTruthy();
  });

  it('existencia en cero: "Sin existencia en el sistema", en rojo', async () => {
    await surtiendo([L({ existencia: 0 })]);
    expect(datoExist()).toBe('Sin existencia en el sistema');
    expect(el().querySelector('.sr-exist-cero')).toBeTruthy();
  });

  it('sin dato (null) NO se dibuja como cero (prueba negativa)', async () => {
    await surtiendo([L({ existencia: null, existencia_unidad: null })]);
    expect(datoExist()).toBe('Existencia: sin dato en el sistema');
    expect(el().querySelector('.sr-exist-cero')).toBeNull();
  });

  it('unidad de existencia distinta a la del pedido: la muestra pero NO compara (0.35% medido)', async () => {
    await surtiendo([L({ qty_unit: 'PAQ', existencia: 5, existencia_unidad: 'KG' })]);
    expect(datoExist()).toBe('Hay 5 KG en el sistema (otra unidad, no se compara)');
    expect(el().querySelector('.sr-exist-poca')).toBeNull();
  });

  it('existencia negativa (ajuste pendiente en Kepler) no se lee igual que un cero', async () => {
    await surtiendo([L({ existencia: -4 })]);
    expect(datoExist()).toBe('Kepler marca existencia negativa');
  });

  it('dice de cuándo es la existencia, y la ubicación cuando no está dada de alta', async () => {
    await surtiendo();
    expect(texto()).toContain('Existencia de Kepler de hace 42 min');
    expect(texto()).toContain('Sin ubicación dada de alta');
  });

  it('con ubicación la muestra', async () => {
    await surtiendo([L({ bin_code: 'BC110' })]);
    expect(texto()).toContain('Ubicación BC110');
  });

  it('el botón principal apagado se ve GRIS, no naranja tenue', async () => {
    await surtiendo();
    const fin = boton('Terminé de surtir');
    expect(fin?.disabled).toBe(true);
    expect(fin?.classList.contains('sr-btn-go')).toBe(true);
  });

  // ── Cerrar ──────────────────────────────────────────────────────────────────────────────

  it('⭐ "Terminé de surtir" está apagado mientras haya renglones sin tocar', async () => {
    await surtiendo([L(), L({ id: 'l2', product_id: 'p2', sku: '70079' })]);
    expect(boton('Terminé de surtir')?.disabled).toBe(true);
    surtirCon('todo');
    expect(boton('Terminé de surtir')?.disabled).toBe(true);
    surtirCon(1, 'No había en la sucursal');
    expect(boton('Terminé de surtir')?.disabled).toBe(false);
  });

  it('al cerrar muestra el resumen y el aviso si el pedido cambió en Kepler', async () => {
    api.finish = vi.fn(() => of({ id: 'ola-1', status: 'surtida', cambios_en_kepler: ['clave 70034: 75 → 50'] }));
    await surtiendo();
    surtirCon('todo');
    clic('Terminé de surtir');
    expect(c.fase()).toBe('cerrada');
    expect(texto()).toContain('Surtido terminado');
    expect(texto()).toContain('1 renglón completo');
    expect(texto()).toContain('clave 70034: 75 → 50');
    // [GP.ST.1] Al terminar regresa a la lista (antes «Tomar siguiente»): ahí escoge el que sigue.
    clic('Ver pedidos');
    expect(c.fase()).toBe('listo');
    expect(boton('Tomar el que más urge')).toBeTruthy();
  });

  it('[GP.RF.23] un cierre rechazado deja su motivo por el canal de incidentes', async () => {
    api.finish = vi.fn(() => throwError(() => ({ status: 422, error: { message: 'El renglón 2 ya lo cerró otra persona' } })));
    await surtiendo();
    surtirCon('todo');
    clic('Terminé de surtir');
    expect(uso.reportarIncidente).toHaveBeenCalledTimes(1);
    const [nombre, props] = uso.reportarIncidente.mock.calls[0];
    expect(nombre).toBe('surtir_cierre_rechazado');
    expect(props).toMatchObject({ accion: 'cerrar_kepler', status: 422, motivo: 'El renglón 2 ya lo cerró otra persona', ola_id: 'ola-1' });
  });

  it('[GP.RF.23] NEGATIVA: un cierre que pasa no reporta nada', async () => {
    await surtiendo();
    surtirCon('todo');
    clic('Terminé de surtir');
    expect(api.finish).toHaveBeenCalled();
    expect(uso.reportarIncidente).not.toHaveBeenCalled();
  });

  it('si cerrar falla, sigue surtiendo con la ola intacta', async () => {
    api.finish = vi.fn(() => throwError(() => ({ status: 500, error: { message: 'caído' } })));
    await surtiendo();
    surtirCon('todo');
    clic('Terminé de surtir');
    expect(c.fase()).toBe('surtiendo');
    expect(c.ola()).not.toBeNull();
    expect(c.cerrando()).toBe(false);
  });

  // `[GP.RF.30]` Antes iba a /almacen, que brinca a la primera pantalla del área (para el surtidor,
  // Surtir misma: «Salir» no hacía nada). Abierta directo, sin pantalla anterior, va al Tablero: su
  // ruta la abre quien surte (`COMMERCIAL_PICKING_GESTIONAR`), que es quien entra aquí. El regreso a
  // la pantalla anterior se prueba con un router de verdad en `salida-de-foco.spec.ts`.
  it('[GP.RF.30] abierta directo, Salir va al Tablero (lo abre quien surte), no a /almacen', async () => {
    await montar();
    TestBed.inject(PermissionsService).load({ [Permission.COMMERCIAL_PICKING_GESTIONAR]: true }, 'surtidor');
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    clic('Salir');
    // `[MT.5.4]` Se afirma sobre el DESTINO, no sobre el mecanismo: desde que
    // «Salir» pasa por `irConservandoPanel` (para no tirar la pantalla partida)
    // el argumento es un `UrlTree`, no el texto.
    expect(nav).toHaveBeenCalledTimes(1);
    expect(router.serializeUrl(nav.mock.calls[0][0] as UrlTree)).toBe('/almacen/pedidos');
  });

  it('[GP.RF.30] NEGATIVA: sin permiso del Tablero no lo manda a «sin acceso»: va a «Mi trabajo»', async () => {
    await montar();
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    clic('Salir');
    expect(router.serializeUrl(nav.mock.calls[0][0] as UrlTree)).toBe('/projects');
  });

  // ── [MCP.3.6] Rutas de hoy arriba de los sueltos ─────────────────────────────────────────

  it('⭐ [MCP.3.6] si las rutas no cargan, lo dice con Reintentar y los pedidos sueltos SIGUEN', async () => {
    pv.routes = vi.fn(() => throwError(() => ({ status: 500 })));
    await montar();
    clic('Preventa');
    expect(texto()).toContain('No se pudieron cargar las rutas');
    // Los sueltos de siempre, intactos y tomables.
    expect(texto()).toContain('ABARROTES ROSY');
    expect(boton('Surtir este')).toBeTruthy();
    expect(Array.from(el().querySelectorAll('app-almacen-rutas-hoy button')).some((b) => (b.textContent ?? '').includes('Reintentar'))).toBe(true);
  });

  it('[MCP.3.6] con una ruta lista, va arriba y los de abajo se rotulan «Pedidos sueltos»', async () => {
    pv.routes = vi.fn(() => of({ today: '2026-10-19', scope: 'propios', data: [{
      route_day_id: 'rd-1', kind: 'ruta', seller_name: 'Vendedora Prueba', work_date: '2026-10-19', state: 'lista',
      started_at: '2026-10-19T14:00:00.000Z', finished_at: '2026-10-19T20:10:00.000Z', orders: 4, products: 18,
      pick_started: null, pick_finished: null,
    }] }));
    await montar();
    clic('Preventa');
    const t = texto();
    expect(t).toContain('Ruta de Vendedora Prueba');
    expect(t).toContain('Pedidos sueltos');
    expect(t.indexOf('Ruta de Vendedora Prueba')).toBeLessThan(t.indexOf('ABARROTES ROSY'));
  });

  it('[MCP.3.6] sin rutas hoy no se pinta nada de rutas (ni «Pedidos sueltos»)', async () => {
    await montar();
    clic('Preventa');
    expect(texto()).not.toContain('Rutas de hoy');
    expect(texto()).not.toContain('Pedidos sueltos');
    expect(texto()).toContain('ABARROTES ROSY');
  });

  // ── [MCP.27] No hubo nada: se avisa a la vendedora, no se cierra en cero ──
  // Medido en prod el 2026-11-20: 7 «Terminé de surtir» en 3 minutos sobre un pedido vacío, todos rechazados.
  describe('[MCP.27] pedido de preventa en el que no hubo nada', () => {
    it('⭐ todo «No había»: el botón es «Avisar a la vendedora», avisa y regresa a la lista (no llama a finish)', async () => {
      await montar({}, 'abre');
      clic('Preventa');
      clic('Surtir este');
      c.noHabia(c.pendientes()[0]);
      c.noHabia(c.pendientes()[0]);
      fix.detectChanges();
      expect(boton('Terminé de surtir')).toBeUndefined();
      clic('Avisar a la vendedora: no hubo nada');
      expect(pv['reportEmpty']).toHaveBeenCalledWith('o-rosy');
      expect(pv['finish']).not.toHaveBeenCalled();
      expect(c.fase()).toBe('listo');
      expect(c.ola()).toBeNull();
    });

    it('NEGATIVA: con algo surtido sigue siendo «Terminé de surtir» (el aviso no aparece)', async () => {
      await montar({}, 'abre');
      clic('Preventa');
      clic('Surtir este');
      clic('Completo');
      c.noHabia(c.pendientes()[0]);
      fix.detectChanges();
      expect(boton('Avisar a la vendedora')).toBeUndefined();
      expect(boton('Terminé de surtir')).toBeDefined();
    });

    it('si el aviso falla, se dice y deja su motivo en el canal de incidentes', async () => {
      pv['reportEmpty'] = vi.fn(() => throwError(() => ({ status: 403, error: { message: 'Lo está surtiendo Ana.' } })));
      await montar({}, 'abre');
      clic('Preventa');
      clic('Surtir este');
      c.noHabia(c.pendientes()[0]);
      c.noHabia(c.pendientes()[0]);
      fix.detectChanges();
      clic('Avisar a la vendedora: no hubo nada');
      expect(uso.reportarIncidente).toHaveBeenCalledWith('surtir_aviso_vacio_rechazado', expect.objectContaining({ status: 403, motivo: 'Lo está surtiendo Ana.' }));
      expect(c.fase()).toBe('surtiendo');
    });
  });

});
