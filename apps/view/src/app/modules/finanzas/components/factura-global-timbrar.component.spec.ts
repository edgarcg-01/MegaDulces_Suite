import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { EventEmitter } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ConfirmationService, type Confirmation } from 'primeng/api';
import type { DiaFacturaGlobalDetalleDto, DiaFacturaGlobalDto, FacturaGlobalDto, PedidoFacturaGlobalDto, PedidosFacturaGlobalDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { FinanzasFacturaGlobalComponent } from '../pages/finanzas-factura-global.component';

/** `[CSU.GL.4]` Timbrar la global desde la pestaña, contra la API simulada con la forma del contrato. Cifras inventadas. */
const n = (tickets: number, importe: number) => ({ tickets, importe });
const AHORA = new Date('2026-12-15T16:45:00Z');
const hace = (min: number): string => new Date(AHORA.getTime() - min * 60_000).toISOString();
const dia = (x: Partial<DiaFacturaGlobalDto> = {}): DiaFacturaGlobalDto => ({
  sucursal: '04', fecha: '2026-12-14', estado: 'por_timbrar', cortes: { cerrados: 2, total: 2 }, vendidos: n(12, 1200), deben: n(10, 1000.5), esperan: n(0, 0), fuera: n(2, 200),
  partidos: 0, tomados: n(0, 0), de_mas: n(0, 0), de_menos: n(0, 0), difiere: 0, globales: [], ...x,
});
const LISTA: FacturaGlobalDto = { alcance: { todas: true, sucursales: [] }, periodo: { from: '2026-12-08', to: '2026-12-14' }, dias: [dia(), dia({ sucursal: '05' })] };
const DET: DiaFacturaGlobalDetalleDto = {
  nombre: 'X', dia: dia(), cajas: [{ caja: 1, apertura: '21', cerrada: true, deben: n(10, 1000.5), esperan: n(0, 0) }],
  tickets: [{ caja: 1, folio: '1', documento: 'UD1001-0000001', total: 100, fuera: null, facturas: [], devoluciones: [], globales: [], cubierto: 0, tomado: 0, de_mas: 0, de_menos: 0 }],
};
const ID = '00000000-0000-0000-0000-0000000000a1';
const pedido = (x: Partial<PedidoFacturaGlobalDto> = {}): PedidoFacturaGlobalDto => ({
  id: ID, sucursal: '04', fecha: '2026-12-14', estado: 'pendiente', tickets: 10, importe: 1000.5, folio: null, uuid: null, poliza: null, total: null, nota: 'La pidió ana', pidio: 'ana',
  pedida: hace(0), cambio: hace(0), ...x,
});
const hecho = pedido({ estado: 'escrito', folio: '0000313', uuid: 'UUID-1', poliza: '197', total: 1000.5, nota: 'Quedó en Kepler con el folio 0000313' });
const con = (pedidos: PedidoFacturaGlobalDto[] = [], x: Partial<PedidosFacturaGlobalDto> = {}): PedidosFacturaGlobalDto => ({
  sucursales: [{ codigo: '04', puede: true, tope_lleno: false }, { codigo: '05', puede: true, tope_lleno: false }], desde: '2026-12-13', pedidos, ...x,
});
const RUTA = '/finance/cortes-sucursales/factura-global';
const CONTA = { FINANCE_CORTES_VER: true, FINANCE_CORTES_TIMBRAR_GLOBAL: true };

function montar(pedidos: PedidosFacturaGlobalDto | 'falla' = con(), permisos: Record<string, boolean> = CONTA, rol = 'finanzas') {
  TestBed.configureTestingModule({
    imports: [FinanzasFacturaGlobalComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ConfirmationService,
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } }],
  });
  TestBed.inject(PermissionsService).load(permisos, rol);
  const preguntas: Confirmation[] = [];
  const servicio = TestBed.inject(ConfirmationService);
  vi.spyOn(servicio, 'confirm').mockImplementation((c) => { preguntas.push(c); return servicio; });
  const fixture = TestBed.createComponent(FinanzasFacturaGlobalComponent);
  const http = TestBed.inject(HttpTestingController);
  const c = fixture.componentInstance;
  const ver = (): void => { fixture.detectChanges(); };
  const uno = (fin: string, metodo = 'GET'): TestRequest => http.expectOne((r) => r.url.endsWith(fin) && r.method === metodo);
  const responde = (fin: string, cuerpo: unknown, metodo = 'GET'): TestRequest => { const r = uno(fin, metodo); r.flush(cuerpo as object); ver(); return r; };
  ver();
  responde(RUTA, LISTA);
  if (pedidos === 'falla') { uno('/pedidos').flush({}, { status: 500, statusText: 'Error' }); ver(); } else responde('/pedidos', pedidos);
  const abrir = (sucursal = '04', det = DET): void => { c.abrir([...c.visibles()].find((r) => r.sucursal === sucursal)); responde('/dia', det); };
  const texto = (): string => (document.body.textContent ?? '').replace(/\s+/g, ' ');
  const boton = (rotulo: string): HTMLButtonElement | undefined =>
    [...document.querySelectorAll<HTMLButtonElement>('app-factura-global-timbrar button')].find((b) => b.textContent?.trim() === rotulo);
  const pica = (rotulo: string): void => { const b = boton(rotulo); if (!b) throw new Error(`no está «${rotulo}»`); b.click(); ver(); };
  const vacio = (): boolean | undefined => document.querySelector('app-factura-global-timbrar')?.classList.contains('ft-vacio');
  return { vacio, fixture, http, c, ver, uno, responde, abrir, texto, boton, pica, preguntas };
}

describe('[CSU.GL.4] timbrar la global desde el panel del día', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: AHORA }); });
  afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); });

  it('pregunta antes con la sucursal, el día y lo que se ve, con el foco en «Revisar otra vez»; y manda justo eso', () => {
    const { abrir, pica, preguntas, uno, texto } = montar();
    abrir();
    expect(texto()).not.toMatch(/Tímbrala en Kepler/);
    pica('Timbrar global');
    expect(preguntas[0]).toMatchObject({ header: '¿Timbrar la global de Yurécuaro?', acceptLabel: 'Timbrar global', defaultFocus: 'reject' });
    expect(preguntas[0].message).toMatch(/Venta del lunes,? 14 de diciembre: 10 tickets por \$1,000\.50 con impuestos\. Queda timbrada ante el SAT: si algo está mal, hay que cancelarla en Kepler\./);
    preguntas[0].accept?.();
    expect(uno('/pedidos', 'POST').request.body).toEqual({ sucursal: '04', fecha: '2026-12-14', tickets: 10, total: 1000.5 });
  });

  it('⛔ doble clic: sale una sola petición', () => {
    const { abrir, pica, preguntas, uno, boton, ver } = montar();
    abrir();
    pica('Timbrar global');
    pica('Timbrar global');
    preguntas[0].acceptEvent = new EventEmitter();
    preguntas[0].accept?.();
    preguntas[1].accept?.();
    ver();
    uno('/pedidos', 'POST');
    expect(boton('Timbrar global')?.disabled).toBe(true);
    // El segundo clic sobre «Timbrar global» de la pregunta ya no encuentra a quién avisar: PrimeNG truena si lo encuentra cerrado.
    expect(preguntas[0].acceptEvent).toBeUndefined();
  });

  it('pedida: «Timbrando», se pregunta sola cada 4 segundos y al quedar pasa a Timbradas con su folio, y ofrece la siguiente', () => {
    const { abrir, pica, preguntas, responde, c, http, texto, ver, vacio } = montar();
    abrir();
    expect(vacio()).toBe(false);
    pica('Timbrar global');
    preguntas[0].accept?.();
    responde('/pedidos', { ok: true, id: ID, tickets: 10, total: 1000.5 }, 'POST');
    responde('/pedidos', con([pedido()]));
    expect(texto()).toMatch(/La pidió ana a las 10:45\. Kepler la está haciendo: puedes cerrar, sigue sola\./);
    expect(vacio()).toBe(true);
    expect(c.visibles().map((r) => [r.sucursal, r.etapa])).toEqual([['04', 'timbrando'], ['05', null]]);
    vi.advanceTimersByTime(4000);
    responde('/pedidos', con([pedido({ estado: 'escribiendo' })]));
    vi.advanceTimersByTime(4000);
    responde('/pedidos', con([hecho]));
    responde(RUTA, LISTA);
    responde('/dia', DET);
    expect(texto()).toMatch(/Global 0000313 timbrada/);
    expect(texto()).toMatch(/Folio fiscal ?UUID-1 ?Póliza de diario ?197/);
    expect(c.vistas()[0].label).toBe('Por timbrar (1)');
    // Ya terminó: no se sigue preguntando.
    vi.advanceTimersByTime(20_000);
    http.verify();
    expect(texto()).toMatch(/Sigue .+, venta del lunes/);
    expect(vacio()).toBe(false);
    pica('Abrir siguiente');
    expect(c.abre()?.sucursal).toBe('05');
    c.ponerVista('hist'); ver();
    expect(c.visibles().map((r) => [r.folios, c.timbradaEl(r)])).toEqual([['0000313', '15/12/26 10:45']]);
  });

  it('si una lectura falla a la mitad, la siguiente sigue preguntando', () => {
    const { uno, responde, c } = montar(con([pedido()]));
    vi.advanceTimersByTime(4000);
    uno('/pedidos').flush({}, { status: 502, statusText: 'Error' });
    expect(c.visibles()[0].etapa).toBe('timbrando');
    vi.advanceTimersByTime(4000);
    responde('/pedidos', con([pedido({ estado: 'rechazado', nota: 'Kepler no la hizo: sin timbres' })]));
    expect(c.visibles()[0].etapa).toBeNull();
  });

  it('el servidor dice que el día cambió: no se pidió, se lee otra vez y lo que dijo se queda a la vista', () => {
    const { abrir, pica, preguntas, responde, texto, boton } = montar();
    abrir();
    pica('Timbrar global');
    preguntas[0].accept?.();
    responde('/pedidos', { ok: false, motivo: 'El día cambió: ahora son 9 tickets' }, 'POST');
    responde('/pedidos', con());
    responde(RUTA, LISTA);
    responde('/dia', { ...DET, dia: dia({ deben: n(9, 900) }) });
    expect(texto()).toMatch(/No se pidió\. El día cambió: ahora son 9 tickets\./);
    expect(texto()).toMatch(/\$900\.00 en 9 tickets/);
    expect(boton('Timbrar global')?.disabled).toBe(false);
  });

  it('sin permiso del servidor lo dice; sin respuesta, se vuelve a leer por si sí llegó', () => {
    const { abrir, pica, preguntas, uno, responde, texto, ver } = montar();
    abrir();
    pica('Timbrar global');
    preguntas[0].accept?.();
    uno('/pedidos', 'POST').flush({ message: 'x' }, { status: 403, statusText: 'Forbidden' }); ver();
    expect(texto()).toMatch(/Tu puesto no tiene el permiso para timbrar en esta sucursal/);
    responde('/pedidos', con());
    pica('Timbrar global');
    preguntas[1].accept?.();
    uno('/pedidos', 'POST').error(new ProgressEvent('error')); ver();
    expect(texto()).toMatch(/No hubo respuesta del servidor/);
    responde('/pedidos', con([pedido()]));
    expect(texto()).toMatch(/Kepler la está haciendo/);
  });

  it('⛔ sin la llave, con la sucursal apagada o sin poder leerlo: no hay botón, y dice quién o dónde se timbra', () => {
    const sin = montar(con(), { FINANCE_CORTES_VER: true });
    sin.abrir();
    expect([sin.boton('Timbrar global'), /La timbra Contabilidad desde aquí\./.test(sin.texto())]).toEqual([undefined, true]);
    TestBed.resetTestingModule();
    const total = montar(con(), { FINANCE_CORTES_VER: true }, 'superadmin'); // D4: el acceso total no la salta
    total.abrir();
    expect([total.boton('Timbrar global'), /La timbra Contabilidad desde aquí\./.test(total.texto())]).toEqual([undefined, true]);
    TestBed.resetTestingModule();
    const propia = montar(con(), CONTA, 'superadmin'); // superoot: la lleva a su nombre
    propia.abrir();
    expect(propia.boton('Timbrar global')).toBeDefined();
    TestBed.resetTestingModule();
    const apagada = montar(con([], { sucursales: [] }));
    apagada.abrir();
    expect([apagada.boton('Timbrar global'), /Tímbrala en Kepler con los tickets del 14\/12\/26/.test(apagada.texto())]).toEqual([undefined, true]);
    TestBed.resetTestingModule();
    const falla = montar('falla');
    falla.abrir();
    expect([falla.boton('Timbrar global'), /Tímbrala en Kepler/.test(falla.texto())]).toEqual([undefined, false]);
    expect(falla.texto()).toMatch(/No se pudo leer si se timbra desde aquí\. Reintentar/);
    falla.c.cargarPedidos();
    falla.responde('/pedidos', con());
    expect(falla.boton('Timbrar global')).toBeTruthy();
  });

  it('por confirmar: se busca en Kepler; sólo cuando ya no puede aparecer se descarta, con su porqué', () => {
    const duda = pedido({ estado: 'en_duda', nota: 'Kepler no contestó si la hizo', pedida: hace(40), cambio: hace(20) });
    const { c, abrir, pica, boton, responde, texto, ver, uno } = montar(con([duda]));
    expect(c.kpis()[0]).toMatchObject({ label: 'Por confirmar', value: 1, tone: 'warn' });
    abrir();
    expect(texto()).toMatch(/Kepler no contestó si la hizo\. No pidas otra ni la timbres en Kepler hasta confirmarla\./);
    expect([boton('Timbrar global'), boton('Descartar pedido')]).toEqual([undefined, undefined]);
    pica('Buscar en Kepler');
    responde(`/pedidos/${ID}/buscar`, { encontrada: false, descartable: false, motivo: 'Kepler no contesta: sin saber si la tiene, no se puede descartar' }, 'POST');
    expect([/Kepler no contesta: sin saber/.test(texto()), boton('Descartar pedido')]).toEqual([true, undefined]);
    pica('Buscar en Kepler');
    responde(`/pedidos/${ID}/buscar`, { encontrada: false, descartable: true, motivo: 'Kepler no tiene ninguna global de ese día' }, 'POST');
    expect(boton('Descartar pedido')?.disabled).toBe(true);
    const campo = document.querySelector<HTMLInputElement>('#ft-porque') as HTMLInputElement;
    campo.value = 'No está en el SAT'; campo.dispatchEvent(new Event('input')); ver();
    pica('Descartar pedido');
    expect(uno(`/pedidos/${ID}/descartar`, 'POST').request.body).toEqual({ motivo: 'No está en el SAT' });
  });

  it('la busca y sí estaba: lo dice y se lee todo otra vez', () => {
    const { abrir, pica, responde, texto } = montar(con([pedido({ estado: 'en_duda', nota: 'x' })]));
    abrir();
    pica('Buscar en Kepler');
    responde(`/pedidos/${ID}/buscar`, { encontrada: true, descartable: false, motivo: 'La global 0000313 sí quedó' }, 'POST');
    responde('/pedidos', con([hecho]));
    responde(RUTA, LISTA);
    responde('/dia', DET);
    expect(texto()).toMatch(/Kepler sí la tiene/);
    expect(texto()).toMatch(/Folio fiscal ?UUID-1/);
  });

  it('lleva más de dos minutos en espera: se puede cancelar', () => {
    const { abrir, pica, uno, texto, vacio } = montar(con([pedido({ pedida: hace(3) })]));
    abrir();
    expect(vacio()).toBe(false);
    expect(texto()).toMatch(/Sigue en espera\./);
    pica('Cancelar pedido');
    expect(uno(`/pedidos/${ID}/descartar`, 'POST').request.body).toEqual({ motivo: 'La canceló antes de mandarse' });
  });

  it('se quiso cancelar y Kepler ya la estaba haciendo: lo que se contestó se queda a la vista', () => {
    const { abrir, pica, responde, texto, vacio } = montar(con([pedido({ pedida: hace(3) })]));
    abrir();
    pica('Cancelar pedido');
    responde(`/pedidos/${ID}/descartar`, { ok: false, motivo: 'Kepler la está haciendo en este momento' }, 'POST');
    responde('/pedidos', con([pedido({ pedida: hace(3), estado: 'escribiendo' })]));
    expect(texto()).toMatch(/No se descartó\. Kepler la está haciendo en este momento\./);
    expect(vacio()).toBe(false);
  });

  it('recién timbrada: ofrece la siguiente sólo si también se puede desde aquí', () => {
    const { abrir, c, boton, vacio } = montar(con([hecho], { sucursales: [{ codigo: '04', puede: true, tope_lleno: false }] }));
    c.ponerVista('hist');
    abrir();
    expect([c.accion(), boton('Abrir siguiente'), vacio()]).toEqual(['recien', undefined, true]);
  });

  it('al abrir otro día, lo que se contestó del anterior se borra', () => {
    const { abrir, pica, preguntas, responde, texto } = montar();
    abrir();
    pica('Timbrar global');
    preguntas[0].accept?.();
    responde('/pedidos', { ok: false, motivo: 'Motivo del primero' }, 'POST');
    responde('/pedidos', con());
    responde(RUTA, LISTA);
    responde('/dia', DET);
    expect(texto()).toMatch(/Motivo del primero/);
    abrir('05', { ...DET, dia: dia({ sucursal: '05' }) });
    expect(texto()).not.toMatch(/Motivo del primero/);
  });
});
