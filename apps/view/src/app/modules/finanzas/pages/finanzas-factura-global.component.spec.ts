import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { DiaFacturaGlobalDetalleDto, DiaFacturaGlobalDto, FacturaGlobalDto, GlobalKeplerDto, TicketFacturaGlobalDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { FinanzasFacturaGlobalComponent } from './finanzas-factura-global.component';

/** `[CSU.GL.1]` La pestaña «Factura global» contra la API simulada con la forma del contrato. Cifras inventadas. */
const n = (tickets: number, importe: number) => ({ tickets, importe });
const GLOBAL: GlobalKeplerDto = { folio: '0000312', fecha: '2026-12-13', total: 900, capturada: '2026-12-14', hora: '09:12', usuario: '04', uuid: 'ABCD-1', total_cfdi: 900 };
const dia = (x: Partial<DiaFacturaGlobalDto>): DiaFacturaGlobalDto => ({
  sucursal: '04', fecha: '2026-12-14', estado: 'por_timbrar', cortes: { cerrados: 2, total: 2 }, vendidos: n(12, 1200), deben: n(10, 1000), esperan: n(0, 0), fuera: n(2, 200),
  partidos: 0, tomados: n(0, 0), de_mas: n(0, 0), de_menos: n(0, 0), difiere: 0, globales: [], ...x,
});
const LISTA: FacturaGlobalDto = {
  alcance: { todas: true, sucursales: [] }, periodo: { from: '2026-12-08', to: '2026-12-14' },
  dias: [
    dia({}), dia({ sucursal: '03', estado: 'falta_corte', cortes: { cerrados: 1, total: 3 }, deben: n(5, 500), esperan: n(7, 700) }), dia({ sucursal: '02', estado: 'sin_venta', deben: n(0, 0) }),
    dia({ fecha: '2026-12-13', estado: 'de_mas', tomados: n(9, 900), de_mas: n(1, 50), globales: [GLOBAL] }),
    dia({ sucursal: '03', fecha: '2026-12-13', estado: 'cuadra', tomados: n(4, 400), globales: [{ ...GLOBAL, folio: '0000777', total: 400, uuid: null, total_cfdi: null }] }),
  ],
};
const ticket = (x: Partial<TicketFacturaGlobalDto>): TicketFacturaGlobalDto => ({
  caja: 1, folio: '1', documento: 'UD1001-0000001', total: 100, fuera: null, facturas: [], devoluciones: [], globales: [], cubierto: 0, tomado: 0, de_mas: 0, de_menos: 0, ...x,
});
const CAJAS = [{ caja: 1, apertura: '21', cerrada: true, deben: n(10, 1000), esperan: n(0, 0) }];
const PENDIENTE: DiaFacturaGlobalDetalleDto = {
  nombre: 'Yurécuaro', dia: LISTA.dias[0], cajas: CAJAS,
  tickets: [ticket({}), ticket({ documento: 'UD1001-0000002', fuera: 'devuelto', facturas: ['UD0501-0000009'], devoluciones: ['UA2101-0000003'] })],
};
const TIMBRADO: DiaFacturaGlobalDetalleDto = {
  nombre: 'Yurécuaro', dia: LISTA.dias[3], cajas: CAJAS,
  tickets: [ticket({ globales: ['0000312'], tomado: 100 }), ticket({ documento: 'UD1001-0000002', fuera: 'devuelto', facturas: ['UD0501-0000009'], devoluciones: ['UA2101-0000003'], globales: ['0000312'], tomado: 50, de_mas: 50 })],
};
const RUTA = '/finance/cortes-sucursales/factura-global';

function montar({ query = {}, permisos = { FINANCE_CORTES_VER: true }, lista = LISTA }: { query?: Record<string, string>; permisos?: Record<string, boolean>; lista?: FacturaGlobalDto | null } = {}) {
  TestBed.configureTestingModule({
    imports: [FinanzasFacturaGlobalComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } }],
  });
  TestBed.inject(PermissionsService).load(permisos, 'finanzas');
  const fixture = TestBed.createComponent(FinanzasFacturaGlobalComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const esLista = (u: string) => u.endsWith(RUTA);
  const req = http.expectOne((r) => esLista(r.url));
  if (lista) req.flush(lista);
  // [CSU.GL.4] Los pedidos llegan aparte. Aquí, sin ninguna sucursal encendida: la pantalla es la de siempre.
  http.expectOne((r) => r.url.endsWith(`${RUTA}/pedidos`)).flush({ sucursales: [], desde: '2026-12-13', pedidos: [] });
  fixture.detectChanges();
  const c = fixture.componentInstance;
  const abrir = (sucursal: string, fecha: string, det: DiaFacturaGlobalDetalleDto) => {
    c.abrir(c.visibles().find((r) => r.sucursal === sucursal && r.fecha === fecha));
    const d = http.expectOne((r) => r.url.endsWith(`${RUTA}/dia`));
    expect([d.request.params.get('sucursal'), d.request.params.get('fecha')]).toEqual([sucursal, fecha]);
    d.flush(det);
    fixture.detectChanges();
  };
  return { fixture, http, c, req, abrir, texto: () => (document.body.textContent ?? '').replace(/\s+/g, ' '), el: fixture.nativeElement as HTMLElement };
}

describe('[CSU.GL.1] la pestaña Factura global', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('abre en lo que falta timbrar, sin pedir fechas: el periodo lo pone el servidor', () => {
    const { c, req, el } = montar();
    expect([req.request.params.keys(), c.vista()]).toEqual([[], 'pend']);
    expect(c.vistas().map((v) => v.label)).toEqual(['Por timbrar (2)', 'Timbradas']);
    expect(c.visibles().map((r) => r.dia.estado)).toEqual(['por_timbrar', 'falta_corte']);
    expect(c.periodoTexto()).toBe('del 08/12/26 al 14/12/26');
    expect(el.textContent).toMatch(/1 de 3 cortes cerrados/);
    expect(el.textContent).toMatch(/1 más no tiene nada que timbrar/);
    expect(el.textContent).toMatch(/Esperan su corte/);
    expect(c.cuenta()).toBe('2');
  });

  it('no ofrece timbrar: en esta rebanada la global se hace en Kepler', () => {
    const { el, abrir, texto } = montar({ permisos: { FINANCE_CORTES_VER: true, FISCAL_CFDI_VER: true } });
    abrir('04', '2026-12-14', PENDIENTE);
    expect(texto()).toMatch(/Tímbrala en Kepler con los tickets del 14\/12\/26\. Deja en «N» UD1001-0000002: tuvo devolución/);
    const botones = [...el.ownerDocument.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
    expect(botones.filter((b) => /^timbrar/i.test(b))).toEqual([]);
  });

  it('el total del pie es el de lo que se ve: con el filtro de la cifra, sólo las listas', () => {
    const { c } = montar();
    expect(c.suma()).toMatchObject({ tickets: 15, total: 1500 });
    c.drill('por_timbrar');
    expect([c.suma().total, c.cuenta()]).toEqual([1000, '1 de 2']);
    c.drill('por_timbrar');
    expect(c.filtro()).toBe('');
  });

  it('la tira de totales de la tabla apilada dice lo mismo que el pie, en las dos vistas y en el panel', () => {
    const { c, fixture, el, abrir } = montar();
    const limpio = (e: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const tira = (raiz: ParentNode) => [...raiz.querySelectorAll('.dt-totales')].map((t) => [...t.querySelectorAll('dl > div')].map((d) => [limpio(d.querySelector('dt')), limpio(d.querySelector('dd'))]));
    const pie = (raiz: ParentNode) => [...raiz.querySelectorAll('tfoot')].map((t) => [...t.querySelectorAll('td[data-label]')].map((d) => [d.getAttribute('data-label'), limpio(d)]));
    expect(pie(el)).toEqual([[['Deben entrar', '15'], ['Esperan su corte', '7'], ['Ya con factura', '4'], ['Total con impuestos', '$1,500.00hasta ahora']]]);
    expect(tira(el)).toEqual([[['Deben entrar', '15'], ['Esperan su corte', '7'], ['Ya con factura', '4'], ['Total con impuestos, hasta ahora', '$1,500.00']]]);
    c.ponerVista('hist'); fixture.detectChanges();
    expect(pie(el)).toEqual([[['Tickets', '13'], ['Total con impuestos', '$1,300.00'], ['Revisión', '1 de más · 0 de menos']]]);
    expect(tira(el)).toEqual([[['Tickets', '13'], ['Total con impuestos', '$1,300.00'], ['De más', '1'], ['De menos', '0']]]);
    c.ponerVista('pend'); fixture.detectChanges();
    abrir('04', '2026-12-14', PENDIENTE);
    const panel = el.ownerDocument.querySelector('.fg-dia') as HTMLElement;
    expect(pie(panel)).toEqual([[['Con impuestos', '$100.00']], [['Deben entrar', '10'], ['Con impuestos', '$1,000.00']]]);
    expect(tira(panel)).toEqual([[['Tickets', '1'], ['Con impuestos', '$100.00']], [['Deben entrar', '10'], ['Con impuestos', '$1,000.00']]]);
  });

  it('las timbradas: lo de más con su importe, y buscar por folio', () => {
    const { c, fixture, el } = montar();
    c.ponerVista('hist'); fixture.detectChanges();
    expect(c.kpis().map((k) => [k.label, k.value, k.tone ?? 'default'])).toEqual([['Cuadran', 1, 'default'], ['Tickets de más', 1, 'bad'], ['Tickets de menos', 0, 'default']]);
    expect(c.kpis()[1].drillLabel).toBe('Tickets de más: 1. Ver las facturas que los tienen');
    expect(el.textContent).toMatch(/Sin XML/);
    expect(c.kpis()[1].sub).toBe('$50.00 con impuestos, facturados dos veces');
    expect(el.textContent).toMatch(/1 de más/);
    c.q.set('777');
    expect(c.visibles().map((r) => r.folios)).toEqual(['0000777']);
  });

  it('la sucursal se escoge sin volver a leer, y la tira cuenta lo mismo que la tabla', () => {
    const { c, http } = montar();
    c.suc.set('03');
    expect([c.visibles().length, c.kpis()[0].value, c.kpis()[1].value]).toEqual([1, 0, 1]);
    http.verify();
  });

  it('al abrir una timbrada: primero lo que está de más, con su motivo y sus documentos', () => {
    const { c, fixture, abrir, texto } = montar();
    c.ponerVista('hist'); fixture.detectChanges();
    abrir('04', '2026-12-13', TIMBRADO);
    expect([c.grupo(), c.delGrupo().length]).toEqual(['mas', 1]);
    expect(texto()).toMatch(/Tuvo devolución y ya tenía factura/);
    expect(texto()).toMatch(/UD0501-0000009, UA2101-0000003/);
    expect(texto()).toMatch(/14\/12\/26 09:12, usuario 04 de Kepler/);
  });

  it('«Ver factura» va con la llave de la pestaña y sólo cuando su XML ya llegó (D8, Edgar, 2026-12-17)', () => {
    const sin = montar({ permisos: { FINANCE_CORTES_VER: true, FISCAL_CFDI_VER: true } });
    sin.c.ponerVista('hist'); sin.fixture.detectChanges();
    sin.abrir('04', '2026-12-13', TIMBRADO);
    expect(sin.texto()).not.toMatch(/Ver factura/);
    expect(sin.texto()).toMatch(/Su XML no ha llegado/);
    TestBed.resetTestingModule();
    const con = montar();
    con.c.ponerVista('hist'); con.fixture.detectChanges();
    con.abrir('04', '2026-12-13', { ...TIMBRADO, dia: { ...TIMBRADO.dia, globales: TIMBRADO.dia.globales.map((g) => ({ ...g, con_xml: true })) } });
    expect(con.texto()).toMatch(/Ver factura/);
  });

  it('más de 31 días no se piden: lo dice y se queda como estaba', () => {
    const { c, http } = montar();
    c.cambiarRango([new Date(2026, 8, 1), new Date(2026, 9, 2)]);
    expect(c.avisoRango()).toBe('Escoge 31 días o menos.');
    http.verify();
    c.cambiarRango([new Date(2026, 8, 1), new Date(2026, 9, 1)]);
    const r = http.expectOne((x) => x.url.endsWith(RUTA));
    expect([r.request.params.get('from'), r.request.params.get('to'), c.avisoRango()]).toEqual(['2026-09-01', '2026-10-01', '']);
  });

  it('la dirección guarda la vista, el filtro, la sucursal y el día abierto; y al volver los abre', () => {
    const { c, fixture } = montar({ query: { vista: 'hist', filtro: 'de_mas', sucursal: '04', desde: '2026-12-01', hasta: '2026-12-14' } });
    expect([c.vista(), c.filtro(), c.suc(), c.rango()]).toEqual(['hist', 'de_mas', '04', { from: '2026-12-01', to: '2026-12-14' }]);
    c.abre.set({ sucursal: '04', fecha: '2026-12-13' }); fixture.detectChanges();
    expect(TestBed.inject(Location).path()).toMatch(/\?vista=hist&filtro=de_mas&sucursal=04&desde=2026-12-01&hasta=2026-12-14&abre=04&fecha=2026-12-13$/);
  });

  it('una dirección mal escrita no rompe: un filtro de otra vista, una sucursal que no existe o un día suelto se ignoran', () => {
    const { c } = montar({ query: { filtro: 'de_mas', sucursal: '99', abre: '99', fecha: 'ayer', desde: '2026-12-01' } });
    expect([c.filtro(), c.suc(), c.abre(), c.rango()]).toEqual(['', '', null, null]);
  });

  it('un día que todavía no termina no se pide, ni por el calendario ni por la dirección (D3)', () => {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    const { c, http } = montar({ query: { desde: '2026-12-01', hasta: hoy, abre: '04', fecha: hoy } });
    expect([c.rango(), c.abre()]).toEqual([null, null]);
    expect(c.ayer.toLocaleDateString('en-CA') < hoy).toBe(true);
    http.verify();
  });

  it('sin sucursal en la ficha, dice qué falta y dónde se arregla; no «sin venta»', () => {
    const { el } = montar({ lista: { ...LISTA, alcance: { todas: false, sucursales: [] }, dias: [] } });
    expect(el.textContent).toMatch(/Tu ficha no tiene una sucursal asignada/);
    expect(el.textContent).toMatch(/Administración › Personas/);
    expect(el.textContent).not.toMatch(/Sin venta de contado/);
  });

  it('la dirección con una sucursal ajena no deja la lista vacía: se ignora', () => {
    const { c } = montar({ query: { sucursal: '05' }, lista: { ...LISTA, alcance: { todas: false, sucursales: [{ codigo: '03', nombre: '8 Esquinas' }, { codigo: '04', nombre: 'Yurécuaro' }] } } });
    expect([c.suc(), c.visibles().length, c.opcionesSucursal().length]).toEqual(['', 2, 3]);
  });

  it('si al abrir un día ya la timbraron, la lista lo dice igual que el panel', () => {
    const { c, abrir } = montar();
    abrir('04', '2026-12-14', { ...TIMBRADO, dia: { ...LISTA.dias[3], fecha: '2026-12-14' } });
    expect([c.visibles().map((r) => r.sucursal), c.vistas()[0].label]).toEqual([['03'], 'Por timbrar (1)']);
  });

  it('cambiar lo que se ve regresa a la primera página; refrescar un día, no', () => {
    const muchos = Array.from({ length: 60 }, (_, i) => dia({ fecha: `2026-${i < 30 ? '10' : '11'}-${String((i % 30) + 1).padStart(2, '0')}` }));
    const { c } = montar({ lista: { ...LISTA, dias: muchos } });
    c.primera.set(50);
    c.data.update((x) => (x ? { ...x, dias: [...x.dias] } : x));
    expect(c.primera()).toBe(50);
    c.drill('por_timbrar');
    expect(c.primera()).toBe(0);
  });

  it('si la API falla, lo dice y ofrece reintentar', () => {
    const { req, fixture, el } = montar({ lista: null });
    req.flush({ message: 'Internal server error' }, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(el.textContent).toMatch(/Reintentar/);
    expect(el.textContent).toMatch(/El servidor falló al leer las facturas globales/);
    expect(el.textContent).not.toMatch(/Sin venta de contado/);
  });

  it('con todo timbrado dice «Nada por timbrar»', () => {
    const { el } = montar({ lista: { ...LISTA, dias: [LISTA.dias[3]] } });
    expect(el.textContent).toMatch(/Nada por timbrar/);
  });
});
