import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { computed, provideZonelessChangeDetection } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import type { BandejaAutorizacion, DecisionVigente, PedidoPasoSolo, PedidoPorAutorizar, PedidosPasaronSolos, ResultadoAutorizacion, ResultadoDecisionPedido } from '@megadulces/contracts';
import { FinanzasPorAutorizarComponent, datoDe, etiquetaDe, fraseDe, hechosDe } from './finanzas-por-autorizar.component';
import { AutorizacionPedidosService } from '../autorizacion-pedidos.service';
import { CarteraService } from '../cartera.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';

/** `[GP.A.4]` La bandeja «Por autorizar» montada: lo que ve Crédito y cobranza y lo que todavía no puede hacer. */
const res = (motivos: ResultadoAutorizacion['motivos'], o: Partial<ResultadoAutorizacion['numeros']> = {}): ResultadoAutorizacion => ({
  decision: motivos.some((m) => m.condicion === 7 || m.condicion === 8) ? 'aparte' : motivos.length ? 'bandeja' : 'autorizar',
  bloqueado: motivos.some((m) => m.condicion === 4),
  motivos,
  numeros: { limite: 25_000, comprometido: null, excedente: null, vencido_fuera_de_gracia: 0, dias_vencido_max: null, resto_ignorado: 0, dias_sin_movimiento: 1, ...o },
  cubierto_por_saldo_a_favor: false,
});
const ped = (folio: string, nombre: string, motivos: ResultadoAutorizacion['motivos'], o: Partial<PedidoPorAutorizar> = {}): PedidoPorAutorizar => ({
  sucursal: '08', sucursal_nombre: 'Morelia Abastos', serie: 1, folio, fecha: '2026-11-14', dias_esperando: 6,
  cliente: 'C' + folio, cliente_nombre: nombre, es_contado: false, ruta_vecinal: false, importe: 18_420.5, resultado: res(motivos),
  limite: 25_000, plazo_dias: 15, por_cobrar_kepler: 12_760.9, saldo_cartera: 12_760.9, otros_pedidos: 0,
  pago: { facturas_pagadas: 23, mediana_dias: 14, a_tiempo: 20, peor_atraso: 16 },
  otros_pedidos_detalle: [],
  decision: null,
  ...o,
});
const apagado = { condicion: 6 as const, texto: 'la autorización automática está apagada en esta sucursal' };
const bandeja = (pendientes: PedidoPorAutorizar[], aparte: PedidoPorAutorizar[] = [], o: Partial<BandejaAutorizacion> = {}): BandejaAutorizacion => ({
  hoy: '2026-11-20',
  freshness: { data_as_of: '2026-11-20T18:00:00Z', status: 'fresh', stale: false, age_human: '2 min', inputs: [] },
  parametros: { graciaDias: 15, pedidoViejoDias: 2, abiertosHorizonteDias: 30, frescuraMaxMin: 15, origen: 'propuesta' },
  pendientes, aparte, contado: [], decididos: [], sucursales_encendidas: [], sucursales_automaticas: [], autorizados_hoy: 0,
  ...o,
});

describe('FinanzasPorAutorizarComponent — [GP.A.4]', () => {
  /** Lo que mandó el panel al servidor, para probar la decisión sin base. */
  let enviado: Array<{ sucursal: string; serie: number; folio: string; accion: string; motivo: string }>;
  /** `[GP.A.5c]` A quién se le pidió el auxiliar: sirve para probar que NO se pide al abrir el panel. */
  let detallePedido: Array<[string, string]>;
  /** `[GP.A.3.f]` Lo que devuelve el historial de lo que pasó solo. Vacío salvo en sus pruebas. */
  let historialSolos: PedidosPasaronSolos = { dias: 30, pedidos: [], topado: false };
  let historialFalla = false;
  afterEach(() => { historialSolos = { dias: 30, pedidos: [], topado: false }; historialFalla = false; });
  /** Dos facturas: una vencida vieja y una al corriente, para probar el orden. */
  const DETALLE = {
    hoy: '2026-11-23', saldo: 20_000, vencido: 12_000, saldo_a_favor: 0,
    cliente: { telefono: '3511234567', cliente_nombre: 'A', limite_credito: 25_000 },
    abonos: [
      { doc_label: 'Pago', folio: 'P-9', fecha: '2026-10-02', importe: 5_000 },
      { doc_label: 'Pago', folio: 'P-8', fecha: '2026-09-11', importe: 3_000 },
    ],
    compromisos: [],
    partidas: [
      { doc_label: 'Fac', folio: 'F-1', folio_digital: 'UD0801-1', fecha: '2026-11-15', vencimiento: '2026-11-30', saldo_documento: 8_000, vencida: false, saldada: false, dias_vencido: null, aplicaciones: [] },
      { doc_label: 'Fac', folio: 'F-2', folio_digital: 'UD0801-2', fecha: '2026-07-30', vencimiento: '2026-08-14', saldo_documento: 12_000, vencida: true, saldada: false, dias_vencido: 101, aplicaciones: [] },
    ],
  };
  function crear(b: BandejaAutorizacion, opts: { puede?: boolean; resultado?: ResultadoDecisionPedido } = {}) {
    enviado = [];
    detallePedido = [];
    const api = {
      bandeja: () => of(b),
      // `[GP.A.3.c]` La banda de automáticos: el componente la pide al arrancar. Sin estos dos, `ngOnInit`
      // reventaba y las 35 pruebas que montan el componente fallaban desde que se agregó la banda.
      automaticos: () => of([]),
      acusarAutomaticos: () => of({ vistos: 0 }),
      // `[GP.A.3.f]` El historial de lo que pasó solo: también se pide al arrancar. Vacío aquí; sus casos van aparte.
      historialAutomaticos: () => (historialFalla ? throwError(() => new Error('caído')) : of(historialSolos)),
      decidir: (p: PedidoPorAutorizar, accion: string, motivo: string) => {
        enviado.push({ sucursal: p.sucursal, serie: p.serie, folio: p.folio, accion, motivo });
        return of(opts.resultado ?? { id: 'x', accion, estado: 'escrito', mensaje: 'Autorizado en Kepler.', reintentable: false } as ResultadoDecisionPedido);
      },
    };
    TestBed.configureTestingModule({
      imports: [FinanzasPorAutorizarComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: AutorizacionPedidosService, useValue: api },
        { provide: AuthService, useValue: { user: () => ({ permissions: {} }) } },
        {
          provide: CarteraService,
          useValue: {
            detalle: (s: string, c: string) => { detallePedido.push([s, c]); return of(DETALLE); },
            estadoCuentaPdf: () => of(new Blob(['%PDF'], { type: 'application/pdf' })),
          },
        },
        { provide: PermissionsService, useValue: { isAdmin: () => true, has$: () => computed(() => opts.puede ?? true) } },
      ],
    });
    const f = TestBed.createComponent(FinanzasPorAutorizarComponent);
    f.detectChanges();
    return f;
  }
  const boton = (f: { nativeElement: HTMLElement }, texto: string) =>
    Array.from((f.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => b.textContent?.includes(texto)) as HTMLButtonElement;
  afterEach(() => TestBed.resetTestingModule());
  const el = (f: { nativeElement: HTMLElement }) => f.nativeElement as HTMLElement;

  it('abre con la respuesta: cuántos esperan, por qué cada uno, y que el automático está apagado', () => {
    const f = crear(bandeja([
      ped('0001842', 'Abarrotes El Sol', [{ condicion: 2, texto: 'excede $6,181.40 su límite' }, apagado]),
      ped('0001851', 'Cremería Doña Lupe', [{ condicion: 1, texto: 'sin límite en Kepler' }, apagado], { limite: null }),
    ], [ped('0000312', 'Abarrotes Santa Fe', [{ condicion: 7, texto: 'lleva 58 días sin movimiento' }])]));
    const t = el(f).textContent ?? '';
    expect(t).toContain('Esperan tu decisión');
    expect(f.componentInstance.cifras().map((c) => c.value)).toEqual([2, 1]);
    expect(t).toContain('Nada se autoriza solo: la autorización automática está apagada en todas las sucursales');
    expect(t).toContain('Viejos, aparte');
    expect(t).toContain('Excede');
    expect(t).toContain('excede $6,181.40 su límite');
    expect(t).toContain('Sin límite');
    // la condición del sistema (6) NO se repite en cada fila
    expect(t.match(/está apagada en esta sucursal/g)).toBeNull();
  });

  // ── `[GP.A.5e]` Lo que la auditoría del 2026-12-03 encontró y acá queda sellado ───────────────
  /**
   * ⛔ El caso que costaba: encendidas pero sin poder autorizar solas, y el aviso que lo habría dicho sólo se
   * pintaba cuando NINGUNA estaba encendida. Nadie lo veía nunca. `[D-A16]` (2026-12-04) quitó la causa de
   * entonces —el tope del día— pero el aviso sigue haciendo falta: una sucursal puede quedar fuera por otra razón.
   */
  it('⛔ encendidas pero ninguna autoriza sola: la pantalla LO DICE', () => {
    const f = crear(bandeja([ped('1', 'A', [{ condicion: 6, texto: 'la autorización automática está apagada en esta sucursal' }])], [],
      { sucursales_encendidas: ['01', '08'], sucursales_automaticas: [] }));
    const t = el(f).textContent ?? '';
    expect(t).toContain('Nada se autoriza solo');
    expect(t).toContain('ninguna sucursal puede autorizar sola');
    expect(t).not.toContain('La regla autoriza sola en');
  });

  it('con al menos una que autoriza sola, dice en cuántas y cuántas lleva hoy', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['01', '08'], sucursales_automaticas: ['08'], autorizados_hoy: 4 }));
    const t = el(f).textContent ?? '';
    expect(t).toContain('La regla autoriza sola en 1 de 2 sucursales');
    expect(t).toContain('lleva 4 hoy');
    expect(t).not.toContain('Nada se autoriza solo');
  });

  it('la regla sin firmar se declara: dice que es propuesta y con qué números', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    const t = el(f).textContent ?? '';
    expect(t).toContain('Regla propuesta, sin firmar');
    expect(t).toContain('gracia de 15 días');
  });

  /** ⛔ Cruce 1: el conteo de contado se publicaba en una frase suelta y no había forma de llegar a esos pedidos. */
  it('⛔ «De contado» es una lista que se abre, no una frase: la cifra se puede recorrer', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], {
      contado: [ped('9', 'CONTADO', [], { es_contado: true, cliente: 'CONTADO' })],
    }));
    const c = f.componentInstance;
    expect(c.cifras().map((x) => x.label)).toContain('Pedidos de contado');
    expect(c.cifras().find((x) => x.label === 'Pedidos de contado')?.drill).toBe('contado');
    c.verLista('contado');
    f.detectChanges();
    expect(c.lista().map((p) => p.folio)).toEqual(['9']);
    expect(el(f).textContent).toContain('no necesitan tu autorización');
  });

  it('sin pedidos de contado, la tarjeta no aparece: un cero no es trabajo', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    expect(f.componentInstance.cifras().map((x) => x.label)).not.toContain('Pedidos de contado');
  });

  /**
   * `[GP.A.3.f]` Lo que pasó solo y ya se vio no salía en ninguna lista (los dos del 12-dic de la 01: uno cancelado y
   * otro facturado sin pagar). La cifra se abre a sus pedidos y cada uno dice cómo terminó.
   */
  const solo = (o: Partial<PedidoPasoSolo>): PedidoPasoSolo => ({
    id: 'a', sucursal: '01', serie: 1, folio: '0005101', cliente: 'C1139', cliente_nombre: 'JOSE', importe_con_iva: 5001,
    cuando: '2026-12-12T18:55:00Z', limite: 10_000, comprometido: 0, estado: 'escrito', avisado_at: null,
    visto_at: '2026-12-12T19:30:00Z', visto_by: 'perla_garcia', visto_nombre: 'Perla García', kepler_estado: 'EMBARCADO',
    cancelado: false, factura: { folio: '0002935', importe: 5001, cancelada: false, saldo: 5001 }, ...o,
  });

  it('⭐ «Pasaron solos» se abre a sus pedidos: el ya visto sigue ahí, con cómo terminó', () => {
    historialSolos = { dias: 30, topado: false, pedidos: [
      solo({}),
      solo({ id: 'b', folio: '0005098', limite: 5002, cancelado: true, factura: null }),
    ] };
    const f = crear(bandeja([ped('1', 'A', [])]));
    const c = f.componentInstance;
    expect(el(f).textContent).toContain('Pasaron solos (2)');
    // No es una cifra de la tira: la tira es lo que espera decisión.
    expect(c.cifras().some((x) => x.drill === 'solos')).toBe(false);
    c.verLista('solos');
    f.detectChanges();
    const t = el(f).textContent ?? '';
    expect(t).toContain('Facturado (0002935), con saldo');
    expect(t).toContain('Debe $5,001.00 con impuestos');
    expect(t).toContain('Cancelado en Kepler');
    expect(t).toContain('Perla García');
    expect(t).not.toContain('perla_garcia');
    // La lista de decidir no se pinta encima: es otra vista.
    expect(c.lista()).toEqual([]);
    expect(t).not.toContain('Por qué no pasó solo');
    expect(t).toContain('Volver a pendientes');
  });

  it('sin pedidos que pasaran solos, el botón dice cero y abre la lista vacía con su porqué', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    expect(el(f).textContent).toContain('Pasaron solos (0)');
    f.componentInstance.verLista('solos');
    f.detectChanges();
    expect(el(f).textContent).toContain('Ningún pedido pasó solo en los últimos 30 días.');
  });

  it('⛔ si el historial no carga, el botón lo dice y la vista ofrece reintentar; nunca pinta un cero', () => {
    historialFalla = true;
    const f = crear(bandeja([ped('1', 'A', [])]));
    const t0 = el(f).textContent ?? '';
    expect(t0).toContain('Pasaron solos: sin dato');
    expect(t0).not.toContain('Pasaron solos (0)');
    f.componentInstance.verLista('solos');
    f.detectChanges();
    const t = el(f).textContent ?? '';
    expect(t).toContain('No se pudo cargar.');
    expect(t).toContain('Reintentar');
    expect(t).not.toContain('Ningún pedido pasó solo');
  });

  it('con el historial topado, el botón dice «más de»', () => {
    historialSolos = { dias: 30, topado: true, pedidos: [solo({})] };
    const f = crear(bandeja([ped('1', 'A', [])]));
    expect(el(f).textContent).toContain('Pasaron solos (más de 1)');
  });

  /**
   * ⛔ 807 de 809 pedidos vivían en «aparte» ($1,734,359.85, el más viejo de 253 días) y sacarlos de uno en
   * uno costaba ~2,400 interacciones. Rechazar en bloque usa el mismo endpoint, uno por uno y en orden.
   */
  it('⭐ rechaza en bloque con un solo motivo, y manda uno por pedido marcado', async () => {
    const f = crear(bandeja([], [ped('1', 'A', []), ped('2', 'B', []), ped('3', 'C', [])]));
    const c = f.componentInstance;
    c.verLista('aparte');
    c.marcarTodos(true);
    f.detectChanges();
    expect(c.marcados().length).toBe(3);
    expect(el(f).textContent).toContain('3 seleccionados');
    c.motivoLote.set('Pedidos muertos de más de 90 días');
    await c.rechazarLote();
    expect(enviado.map((e) => e.folio)).toEqual(['1', '2', '3']);
    expect(enviado.every((e) => e.accion === 'rechazar' && e.motivo === 'Pedidos muertos de más de 90 días')).toBe(true);
    expect(c.resultadoLote()).toBe('3 de 3 rechazados.');
    expect(c.marcados().length).toBe(0);
  });

  it('⛔ sin motivo el bloque no manda nada y marca el campo', async () => {
    const f = crear(bandeja([], [ped('1', 'A', [])]));
    const c = f.componentInstance;
    c.verLista('aparte');
    c.marcarTodos(true);
    f.detectChanges();
    await c.rechazarLote();
    expect(enviado).toEqual([]);
    expect(c.loteInvalido()).toBe(true);
  });

  it('⛔ un lote PARCIAL no se reporta como falla total: lo que falló sigue seleccionado', async () => {
    const f = crear(bandeja([], [ped('1', 'A', []), ped('2', 'B', [])]));
    const c = f.componentInstance;
    // El segundo pedido falla; el primero pasa.
    const api = TestBed.inject(AutorizacionPedidosService) as unknown as { decidir: (p: PedidoPorAutorizar, a: string, m: string) => Observable<ResultadoDecisionPedido> };
    const real = api.decidir.bind(api);
    api.decidir = (p, a, m) => (p.folio === '2' ? throwError(() => ({ error: { message: 'no' } })) : real(p, a, m));
    c.verLista('aparte');
    c.marcarTodos(true);
    c.motivoLote.set('limpieza');
    await c.rechazarLote();
    expect(c.resultadoLote()).toContain('1 de 2 rechazados');
    expect(c.resultadoLote()).toContain('1 no se pudieron y siguen seleccionados');
    expect(c.marcados().map((p) => p.folio)).toEqual(['2']);
  });

  /** ⛔ El servidor aceptaba 4 acciones y la pantalla ofrecía 2: el proceso no se podía terminar desde aquí. */
  it('⭐ «Pasar a Dirección» manda la acción escalar', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.motivo.set('No me toca a mí: pasa de mi tope');
    f.detectChanges();
    boton(f, 'Pasar a Dirección').click();
    expect(enviado[0].accion).toBe('escalar');
  });

  it('⭐ [D-A7] «Regresar a CREADO» sólo en lo que autorizó la SUITE, y manda regresar', () => {
    const decision: DecisionVigente = { accion: 'autorizar', estado: 'escrito', motivo: 'ok', automatica: false, quien: 'perla_garcia', cuando: '2026-12-03T10:00:00Z' };
    const f = crear(bandeja([], [], { decididos: [ped('1', 'A', [], { decision })], sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    c.verLista('decididos');
    c.abrir(c.lista()[0]);
    c.motivo.set('Se canceló con el cliente');
    f.detectChanges();
    expect(boton(f, 'Pasar a Dirección')).toBeUndefined();
    boton(f, 'Regresar a CREADO').click();
    expect(enviado[0].accion).toBe('regresar');
  });

  it('un pedido sin decisión de la Suite NO ofrece «Regresar a CREADO»', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['08'] }));
    f.componentInstance.abrir(f.componentInstance.lista()[0]);
    f.detectChanges();
    expect(boton(f, 'Regresar a CREADO')).toBeUndefined();
    expect(boton(f, 'Pasar a Dirección')).toBeDefined();
  });

  it('sin el permiso de decidir no hay casillas de selección', () => {
    const f = crear(bandeja([], [ped('1', 'A', [])]), { puede: false });
    f.componentInstance.verLista('aparte');
    f.detectChanges();
    expect(el(f).querySelectorAll('.pa-check input').length).toBe(0);
  });

  it('tocar un pedido abre el panel con el veredicto y los 3 números; con la escritura apagada, Autorizar dice dónde se hace hoy', () => {
    const f = crear(bandeja([ped('0001842', 'Abarrotes El Sol', [{ condicion: 2, texto: 'excede $6,181.40 su límite' }, apagado])]));
    f.componentInstance.abrir(f.componentInstance.lista()[0]);
    f.componentInstance.motivo.set('Lo revisé con el cliente');
    f.detectChanges();
    const t = el(f).textContent ?? '';
    expect(t).toContain('Excede $6,181.40 su límite');
    expect(t).toContain('Por cobrar en Kepler');
    expect(t).toContain('$12,760.90');
    expect(t).toContain('está apagado en Morelia Abastos');
    expect(t).toContain('en Kepler › Autorización de Pedidos');
    expect(boton(f, 'Autorizar').disabled).toBe(true);
    // ⭐ Rechazar NO depende de Kepler: no lo toca, sólo deja dicho por qué.
    expect(boton(f, 'Rechazar').disabled).toBe(false);
  });

  it('la cifra «Viejos, aparte» cambia a la lista de los viejos, y regresa', () => {
    const f = crear(bandeja([ped('1', 'A', [apagado])], [ped('2', 'Viejo', [{ condicion: 7, texto: 'lleva 58 días sin movimiento' }])]));
    f.componentInstance.vista.set('aparte');
    f.detectChanges();
    expect(el(f).textContent).toContain('no se autorizan solos');
    expect(f.componentInstance.lista().map((p) => p.folio)).toEqual(['2']);
    f.componentInstance.vista.set('pendientes');
    f.detectChanges();
    expect(f.componentInstance.lista().map((p) => p.folio)).toEqual(['1']);
  });

  // ── `[GP.A.5]` La decisión ───────────────────────────────────────────────────────────────────
  it('⭐ con la sucursal encendida y un motivo, Autorizar manda la acción, el motivo y el pedido', () => {
    const f = crear(bandeja([ped('0001842', 'Abarrotes El Sol', [{ condicion: 2, texto: 'excede $6,181.40 su límite' }])], [], { sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.motivo.set('Habló el cliente, deposita mañana');
    f.detectChanges();
    expect(boton(f, 'Autorizar').disabled).toBe(false);
    boton(f, 'Autorizar').click();
    expect(enviado).toEqual([{ sucursal: '08', serie: 1, folio: '0001842', accion: 'autorizar', motivo: 'Habló el cliente, deposita mañana' }]);
  });

  // ⭐ Los botones quedan HABILITADOS a propósito: uno apagado no se enfoca y no dice por qué
  // (modern-web-guidance «required-field-feedback»). El que no se mande nada lo garantiza el código.
  it('⛔ sin motivo no se manda nada: el botón sigue vivo, el campo se marca inválido y el error se dice', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    f.detectChanges();
    const campo = el(f).querySelector('#pa-motivo') as HTMLTextAreaElement;
    expect(boton(f, 'Rechazar').disabled).toBe(false);
    // Al abrir, el campo NO está marcado inválido: un required vacío marcado de entrada hace que un lector
    // de pantalla cante «no válido» antes de que la persona lo toque.
    expect(campo.getAttribute('aria-invalid')).toBe('false');
    expect(el(f).textContent).not.toContain('Escribe el motivo');

    boton(f, 'Rechazar').click();
    f.detectChanges();
    expect(enviado).toEqual([]);
    expect(c.motivoInvalido()).toBe(true);
    expect((el(f).querySelector('#pa-motivo') as HTMLTextAreaElement).getAttribute('aria-invalid')).toBe('true');
    expect(el(f).textContent).toContain('Escribe el motivo: queda registrado con tu nombre.');
    expect(el(f).querySelector('#pa-motivo-error')).not.toBeNull();

    // Y al escribir, el error se va.
    c.escribirMotivo('ya lo revisé');
    f.detectChanges();
    expect(c.motivoInvalido()).toBe(false);
  });

  it('⭐ lo tecleado no se pierde: el panel se declara sucio para que cerrar pregunte', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    f.detectChanges();
    const peek = () => f.debugElement.query((n) => n.name === 'app-side-peek')?.componentInstance as { sucio: () => boolean };
    expect(peek().sucio()).toBe(false);
    c.escribirMotivo('debe desde agosto');
    f.detectChanges();
    expect(peek().sucio()).toBe(true);
  });

  it('el resultado se dice DENTRO del panel (un toast de afuera no llega a un lector dentro de un modal)', () => {
    const f = crear(bandeja([ped('1', 'A', []), ped('2', 'B', [])], [], { sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.escribirMotivo('va');
    c.decidir(c.lista()[0], 'autorizar');
    f.detectChanges();
    const vivo = el(f).querySelector('[role="status"]');
    expect(vivo?.textContent).toContain('Autorizado en Kepler.');
  });

  it('un error del servidor conserva lo tecleado para reintentar', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    TestBed.inject(AutorizacionPedidosService).decidir = (() =>
      throwError(() => ({ error: { message: 'Ese pedido se está escribiendo en Kepler en este momento.' } }))) as never;
    c.abrir(c.lista()[0]);
    c.escribirMotivo('reintento');
    c.decidir(c.lista()[0], 'autorizar');
    expect(c.motivo()).toBe('reintento');
    expect(c.resultado()).toContain('se está escribiendo en Kepler');
  });

  it('⛔ el doble clic del pánico no decide dos veces', () => {
    // El resultado nunca llega: el segundo clic cae con la primera en vuelo.
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    TestBed.inject(AutorizacionPedidosService).decidir = ((p: PedidoPorAutorizar, accion: string, motivo: string) => {
      enviado.push({ sucursal: p.sucursal, serie: p.serie, folio: p.folio, accion, motivo });
      return new Observable<ResultadoDecisionPedido>(() => undefined);
    }) as never;
    c.abrir(c.lista()[0]);
    c.motivo.set('va');
    c.decidir(c.lista()[0], 'autorizar');
    c.decidir(c.lista()[0], 'autorizar');
    expect(enviado).toHaveLength(1);
    expect(c.enviando()).toBe('autorizar');
  });

  it('un error del servidor se dice con su mensaje y no deja el botón trabado', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['08'] }));
    const c = f.componentInstance;
    TestBed.inject(AutorizacionPedidosService).decidir = (() =>
      throwError(() => ({ error: { message: 'Autorizar desde la Suite está apagado en esta sucursal.' } }))) as never;
    c.abrir(c.lista()[0]);
    c.motivo.set('va');
    c.decidir(c.lista()[0], 'autorizar');
    expect(c.enviando()).toBeNull();
    expect(c.motivo()).toBe('va');
  });

  it('⭐ lo ya decidido no se vuelve a pedir: sale en su propia cifra, con quién y por qué', () => {
    const dec: DecisionVigente = { accion: 'rechazar', estado: 'registrado', motivo: 'Debe de agosto', automatica: false, quien: 'ggarcia', cuando: '2026-11-23T16:00:00Z' };
    const f = crear(bandeja([], [], { decididos: [ped('0001842', 'Abarrotes El Sol', [], { decision: dec })] }));
    const c = f.componentInstance;
    expect(c.cifras().map((x) => x.label)).toContain('Ya decididos');
    c.vista.set('decididos');
    f.detectChanges();
    c.abrir(c.lista()[0]);
    f.detectChanges();
    const t = el(f).textContent ?? '';
    expect(t).toContain('ggarcia lo rechazó');
    expect(t).toContain('Debe de agosto');
  });

  it('negativo: sin la cifra en cero — si nadie decidió nada, no aparece la lista', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    expect(f.componentInstance.cifras().map((x) => x.label)).not.toContain('Ya decididos');
  });

  // ── `[GP.A.5c]` El desglose: nada se pide al abrir el panel, todo al abrirlo ─────────────────
  it('⭐ las facturas NO se piden al abrir el panel: sólo al abrir el desglose', () => {
    const f = crear(bandeja([ped('1', 'A', [{ condicion: 3, texto: 'tiene vencido' }])]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    f.detectChanges();
    expect(detallePedido).toEqual([]);          // ⛔ el control: abrir el panel no pide nada
    expect(c.detalle()).toBeNull();

    c.abrirFacturas(c.lista()[0], true);
    expect(detallePedido).toEqual([['08', 'C1']]);
    expect(c.detalle()?.partidas.length).toBe(2);
    // ⭐ El MISMO orden que el estado de cuenta del cliente en toda la suite: la más nueva primero
    // (`masNuevaPrimero` de contracts, la función que ya usan la ficha y el PDF). Dos órdenes distintos
    // del mismo documento se leen como dos documentos.
    expect(c.facturas().map((x) => x.folio)).toEqual(['F-1', 'F-2']);
    // Y el próximo vencimiento sale de la misma función que la ficha, no de una cuenta propia.
    expect(c.proximo()).toEqual({ fecha: '2026-11-30', monto: 8_000 });
  });

  // ⭐ Edgar, 2026-11-23: «¿si quiero ver el estado de cuenta tengo que descargar el pdf?». No: el estado de
  // cuenta se VE en la ficha del cliente, que es el estado de cuenta en pantalla (CXC.50/51). El panel liga
  // a ESE cliente por el enlace profundo de CXC.26; el PDF vive allá, para enviárselo.
  it('⭐ el estado de cuenta se VE: liga a la ficha del cliente, y el panel ya no baja ningún PDF', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.abrirFacturas(c.lista()[0], true);
    f.detectChanges();
    const liga = el(f).querySelector('.pa-ec-liga') as HTMLAnchorElement;
    expect(liga).not.toBeNull();
    expect(liga.getAttribute('href')).toBe('/finanzas/cartera?suc=08&cliente=C1');
    expect(liga.textContent).toContain('Ver su estado de cuenta completo');
    // El botón del PDF salió del panel: con él se fue el window.open que abrir-pdf documenta como bloqueado.
    expect(Array.from(el(f).querySelectorAll('button')).some((b) => /pdf|estado de cuenta/i.test(b.textContent ?? ''))).toBe(false);
  });

  // ── `[GP.A.5d]` Todo lo que pidió Crédito, de la MISMA llamada y sólo al abrir cada bloque ───
  it('⭐ lo vencido por antigüedad sale de las partidas ya leídas, y los tramos vacíos no se pintan', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.abrirFacturas(c.lista()[0], true);
    // F-2 lleva 101 días vencida ($12,000); F-1 está al corriente. Sólo el tramo «más de 90» tiene algo.
    expect(c.aging()).toEqual([{ rotulo: 'más de 90', alto: true, monto: 12_000 }]);
  });

  it('⭐ los últimos pagos, los más nuevos primero, y lo que no cabe se dice', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.abrirFacturas(c.lista()[0], true);
    expect(c.abonos().map((x) => x.folio)).toEqual(['P-9', 'P-8']);
    expect(c.abonosDeMas()).toBe(0);
  });

  it('⛔ sin promesa de pago NO se inventa: la tabla está vacía en toda la base y el panel lo dice', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.abrirFacturas(c.lista()[0], true);
    f.detectChanges();
    expect(c.compromiso()).toBeNull();
    expect(el(f).textContent).toContain('Sin promesa de pago registrada');
  });

  it('el teléfono se ve sin abrir nada, para llamarle antes de decidir', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.abrirFacturas(c.lista()[0], true);
    f.detectChanges();
    expect(c.telefono()).toBe('3511234567');
    expect(el(f).textContent).toContain('3511234567');
  });

  it('⭐ los otros pedidos se abren con su folio: ya viajaban en la bandeja, sin llamada nueva', () => {
    const f = crear(bandeja([ped('1', 'A', [], {
      otros_pedidos: 7_500,
      otros_pedidos_detalle: [
        { serie: 1, folio: '0001900', fecha: '2026-11-20', importe: 5_000 },
        { serie: 1, folio: '0001880', fecha: '2026-11-12', importe: 2_500 },
      ],
    })]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    f.detectChanges();
    const t = el(f).textContent ?? '';
    expect(t).toContain('Sus otros pedidos sin facturar');
    expect(t).toContain('0001900');
    expect(t).toContain('$5,000.00');
    // ⛔ Y no se pidió nada para mostrarlos.
    expect(detallePedido).toEqual([]);
  });

  it('negativo: sin otros pedidos, el bloque no existe', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    f.componentInstance.abrir(f.componentInstance.lista()[0]);
    f.detectChanges();
    expect(el(f).textContent).not.toContain('Sus otros pedidos sin facturar');
  });

  it('negativo: cerrar el desglose no vuelve a pedir, y el mismo cliente no se pide dos veces', () => {
    const f = crear(bandeja([ped('1', 'A', [])]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    c.abrirFacturas(c.lista()[0], true);
    c.abrirFacturas(c.lista()[0], false);
    c.abrirFacturas(c.lista()[0], true);
    expect(detallePedido).toHaveLength(1);
  });

  it('⭐ «Para decidir» arranca por lo vencido: es lo que más pesa y el corte es de 3 hechos', () => {
    const p = ped('1', 'x', [{ condicion: 3, texto: 'tiene vencido' }], { otros_pedidos: 7_500 });
    p.resultado.numeros.vencido_fuera_de_gracia = 83_552.8;
    p.resultado.numeros.dias_vencido_max = 111;
    expect(hechosDe(p)[0]).toBe('Debe $83,552.80 vencidos, lo más viejo de hace 111 días.');
  });

  it('[D-A15] el pedido que cubre su saldo a favor dice por qué no necesita límite', () => {
    const p = ped('1', 'x', [], { limite: null, por_cobrar_kepler: -41_332.57 });
    p.resultado.cubierto_por_saldo_a_favor = true;
    expect(hechosDe(p)).toContain('Tiene $41,332.57 a favor: cubren este pedido, no usa crédito.');
  });

  it('[D-A15] ⛔ negativo: sin el saldo que cubre, el hecho no aparece', () => {
    const p = ped('1', 'x', [], { limite: null, por_cobrar_kepler: -0.08 });
    expect(hechosDe(p).some((h) => h.includes('a favor'))).toBe(false);
  });

  it('negativo: sin vencido, «Para decidir» no inventa el hecho', () => {
    const p = ped('1', 'x', []);
    p.resultado.numeros.vencido_fuera_de_gracia = 0;
    expect(hechosDe(p).some((h) => h.includes('vencidos'))).toBe(false);
  });

  it('⛔ sin el permiso no hay botones de decisión, y se dice dónde se hace', () => {
    const f = crear(bandeja([ped('1', 'A', [])], [], { sucursales_encendidas: ['08'] }), { puede: false });
    f.componentInstance.abrir(f.componentInstance.lista()[0]);
    f.detectChanges();
    expect(boton(f, 'Autorizar')).toBeUndefined();
    expect(boton(f, 'Rechazar')).toBeUndefined();
    expect(el(f).textContent).toContain('No tienes el permiso para autorizar pedidos');
  });

  it('«Siguiente pedido» recorre la lista sin cerrar el panel', () => {
    const f = crear(bandeja([ped('1', 'A', [apagado]), ped('2', 'B', [apagado])]));
    const c = f.componentInstance;
    c.abrir(c.lista()[0]);
    expect(c.posicion()).toBe('1 de 2');
    c.siguiente();
    expect(c.sel()?.folio).toBe('2');
    expect(c.haySiguiente()).toBe(false);
  });
});

describe('[GP.A.4] las frases de cada caso', () => {
  /**
   * `[GP.A.5e]` ⛔ La prueba que ANTES sellaba el defecto. Decía que con sólo condiciones del sistema la fila
   * rotula «Pasaría solo», en verde — y medido en prod el 2026-12-03 eso era falso en las nueve sucursales:
   * `tope_dia` estaba en NULL en todas, la condición 6 fallaba siempre y la regla nunca autorizó nada sola
   * (0 automáticas de 550 decisiones en 10 días). Verde es una afirmación, y afirmaba algo que no iba a pasar.
   */
  it('⛔ si lo detiene el SISTEMA, la fila no dice «Pasaría solo» ni se pinta en verde: dice qué lo detiene', () => {
    const p = ped('1', 'x', [apagado]);
    expect(etiquetaDe(p).texto).toBe('Cumple todo');
    expect(etiquetaDe(p).tono).not.toBe('success');
    expect(fraseDe(p)).toContain('la autorización automática está apagada en esta sucursal');
    // `[D-A16]` El otro texto que todavía puede dar la condición 6: el tope CONFIGURADO y agotado.
    const topeLleno = ped('2', 'y', [{ condicion: 6 as const, texto: 'ya se autorizaron 3 hoy: es el tope del día' }]);
    expect(fraseDe(topeLleno)).toContain('es el tope del día');
    // La frescura (condición 5) también es del sistema y también se dice.
    const anejo = ped('3', 'z', [{ condicion: 5 as const, texto: 'no pude verificar el saldo: la lectura es de hace 40 min' }]);
    expect(fraseDe(anejo)).toContain('hace 40 min');
    // Y cuando de verdad no falla NADA, ahí sí es verde.
    expect(etiquetaDe(ped('4', 'w', [])).texto).toBe('Pasaría solo');
    expect(etiquetaDe(ped('4', 'w', [])).tono).toBe('success');
  });

  it('cada condición tiene su palabra', () => {
    // La etiqueta dice «Bloqueado» y no una marca concreta: Kepler escribe «NO TOCAR» y también
    // «NO USAR» (63 filas medidas el 2026-11-23), y nombrar sólo una dejaba la otra sin etiqueta.
    expect(etiquetaDe(ped('1', 'x', [{ condicion: 4, texto: 'el cliente está marcado «NO USAR» en Kepler' }])).texto).toBe('Bloqueado');
    expect(etiquetaDe(ped('1', 'x', [{ condicion: 4, texto: 'el cliente está marcado «NO TOCAR» en Kepler' }])).texto).toBe('Bloqueado');
    expect(etiquetaDe(ped('1', 'x', [{ condicion: 3, texto: 'vencido' }])).texto).toBe('Vencido');
    expect(etiquetaDe(ped('1', 'x', [{ condicion: 1, texto: 'sin límite en Kepler' }])).texto).toBe('Sin límite');
  });

  it('[D-A13] en «aparte», la ruta vecinal se nombra y su motivo va primero', () => {
    const p = ped('1', 'x', [{ condicion: 1, texto: 'sin límite en Kepler' }, { condicion: 8, texto: 'es de la ruta vecinal: va aparte' }], { ruta_vecinal: true });
    expect(etiquetaDe(p).texto).toBe('Ruta vecinal');
    expect(fraseDe(p)).toBe('es de la ruta vecinal: va aparte');
  });

  it('CONTADO: «venta de contado», sin segunda línea de pago', () => {
    const p = ped('1', 'CONTADO', [{ condicion: 2, texto: 'no pude verificar el saldo' }], { es_contado: true, por_cobrar_kepler: null, saldo_cartera: null });
    expect(etiquetaDe(p).texto).toBe('Contado');
    expect(fraseDe(p)).toBe('venta de contado: no usa crédito');
    expect(datoDe(p)).toBeNull();
  });

  it('la segunda línea dice primero si Kepler cuenta de más; si no, cómo paga', () => {
    expect(datoDe(ped('1', 'x', [], { por_cobrar_kepler: 12_760.9, saldo_cartera: 8_550.9 }))).toBe('Kepler cuenta $4,210.00 más que la cartera');
    expect(datoDe(ped('1', 'x', []))).toBe('suele pagar a 14 días con plazo de 15');
    expect(datoDe(ped('1', 'x', [], { pago: { facturas_pagadas: 0, mediana_dias: null, a_tiempo: null, peor_atraso: null } }))).toBe('sin historial de pago');
  });

  it('negativo: una diferencia de centavos con Kepler no se dice', () => {
    expect(datoDe(ped('1', 'x', [], { por_cobrar_kepler: 100.5, saldo_cartera: 100 }))).toBe('suele pagar a 14 días con plazo de 15');
  });

  it('«Para decidir» trae a lo más 3 hechos', () => {
    const p = ped('1', 'x', [], { otros_pedidos: 7_500 });
    p.resultado.numeros.resto_ignorado = 0.37;
    expect(hechosDe(p).length).toBeLessThanOrEqual(3);
    expect(hechosDe(p)[0]).toBe('Pagó 23 facturas; suele pagar a 14 días con plazo de 15; 20 a tiempo.');
  });
});
