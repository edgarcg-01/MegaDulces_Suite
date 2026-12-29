import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import type { BloqueTickets, DiaSinFacturaDto, DiasDeBloqueDto, TicketsSinFacturaDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { FinanzasTicketsSinFacturaComponent } from './finanzas-tickets-sin-factura.component';

/**
 * `[CSU.35b]` La pantalla carga por bloques de días: qué pide al abrir y en qué orden, que cada bloque se pinte al llegar, que
 * una cifra a medias lo diga, y que uno que falla no tire los demás. La respuesta completa de antes (sin `bloque`) la prueba
 * `finanzas-tickets-sin-factura.component.spec.ts`.
 */
const HOY = '2026-12-29';
const CONF = { encendida: true, motivos: [], tope_dia: null, escritas_hoy: 0, sucursales_v1: ['03', '08'] };
const dia = (fecha: string, tickets: number, importe: number): DiaSinFacturaDto => ({ fecha, por_clase: { convertible: { tickets, importe } }, conversion: {} });
const suma = (ds: DiaSinFacturaDto[]) => (ds.length
  ? { convertible: { tickets: ds.reduce((s, d) => s + (d.por_clase.convertible?.tickets ?? 0), 0), importe: ds.reduce((s, d) => s + (d.por_clase.convertible?.importe ?? 0), 0) } } : {});
const base = (sucursal: string, nombre: string, dias: DiaSinFacturaDto[], hoy = HOY): TicketsSinFacturaDto => ({
  sucursal, nombre, alcance: { todas: true, sucursales: [] }, bloque: 'hoy', hoy, dias_de_gracia: 0, configuracion: CONF, por_clase: suma(dias), dias });
const bloque = (b: BloqueTickets, de03: DiaSinFacturaDto[], de08: DiaSinFacturaDto[] = [], hoy = HOY): DiasDeBloqueDto => ({
  bloque: b, hoy, sucursales: [{ sucursal: '03', nombre: '8 Esquinas', por_clase: suma(de03), dias: de03 }, { sucursal: '08', nombre: 'Morelia Abastos', por_clase: suma(de08), dias: de08 }] });

function montar(query: Record<string, string> = {}) {
  TestBed.configureTestingModule({
    imports: [FinanzasTicketsSinFacturaComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ConfirmationService,
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } }],
  });
  TestBed.inject(PermissionsService).load({ FINANCE_CORTES_VER: true, FINANCE_CORTES_CONVERTIR: true }, 'finanzas');
  const fixture = TestBed.createComponent(FinanzasTicketsSinFacturaComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const deBase = (r: { url: string }) => r.url.endsWith('/finance/cortes-sucursales/tickets-sin-factura');
  const deBloque = (r: { url: string }) => r.url.endsWith('/tickets-sin-factura/dias');
  /** Los bloques en vuelo, sin contestarlos. */
  const enVuelo = (): BloqueTickets[] => abiertos.filter((x) => !x.cancelled && !contestados.has(x)).map((x) => x.request.params.get('bloque') as BloqueTickets);
  const abiertos: TestRequest[] = [];
  const contestados = new Set<TestRequest>();
  const juntar = () => { abiertos.push(...http.match(deBloque)); };
  const pide = (b: BloqueTickets): TestRequest => {
    juntar();
    const r = abiertos.filter((x) => !x.cancelled && !contestados.has(x) && x.request.params.get('bloque') === b);
    if (r.length !== 1) throw new Error(`se esperaba una petición del bloque ${b} y hay ${r.length}`);
    contestados.add(r[0]);
    return r[0];
  };
  const llega = (b: BloqueTickets, d: DiasDeBloqueDto) => { pide(b).flush(d); fixture.detectChanges(); };
  const falla = (b: BloqueTickets) => { pide(b).flush('x', { status: 500, statusText: 'Error' }); fixture.detectChanges(); };
  const llegaBase = (d: TicketsSinFacturaDto) => { const r = http.expectOne(deBase); r.flush(d); fixture.detectChanges(); return r.request; };
  return { fixture, http, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, llega, falla, llegaBase, deBase,
    enVuelo: () => { juntar(); return enVuelo(); } };
}
const plano = (e: Element | null | undefined) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
const celdas = (r: Element | null | undefined) => [...(r?.children ?? [])].map(plano).join(' | ');
const total = (el: HTMLElement) => celdas(el.querySelector('tr.ts-total'));
const boton = (el: HTMLElement, re: RegExp) => [...el.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '')) as HTMLButtonElement | undefined;

describe('[CSU.35b] abrir una sucursal', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('pide a la vez la sucursal con hoy, la semana y el mes; lo de más de un mes, hasta que terminan esos dos', () => {
    const { enVuelo, llega, llegaBase } = montar();
    expect(enVuelo()).toEqual(['semana', 'mes']);
    expect(llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)])).params.get('bloque')).toBe('hoy');
    llega('semana', bloque('semana', []));
    expect(enVuelo()).toEqual(['mes']);
    llega('mes', bloque('mes', []));
    expect(enVuelo()).toEqual(['antes']);
  });

  it('cada bloque se pinta al llegar, y mientras falte uno las cifras dicen que son parciales y de qué fechas', () => {
    const { c, el, llega, llegaBase, enVuelo } = montar();
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    expect(c.kpis()[0]).toMatchObject({ value: 5, state: 'parcial' });
    expect(el.textContent).toContain('Cargando los tickets hasta el 27/12/26: las cifras todavía no los incluyen.');
    llega('semana', bloque('semana', [dia('2026-12-24', 7, 200)], [dia('2026-12-24', 99, 999)]));
    expect(c.kpis()[0]).toMatchObject({ value: 12, state: 'parcial' });
    llega('mes', bloque('mes', []));
    enVuelo();
    llega('antes', bloque('antes', [dia('2026-03-13', 1, 50.5)]));
    // Sólo suma lo de su sucursal: los 99 son de la 08.
    expect(c.kpis()[0]).toMatchObject({ value: 13, sub: '$350.50 con impuestos · 3 días' });
    expect(c.kpis().some((k) => k.state)).toBe(false);
    expect(c.diasVisibles().map((d) => d.fecha)).toEqual(['2026-12-28', '2026-12-24', '2026-03-13']);
    expect(el.textContent).toContain('Las cifras cuentan los tickets de todas las fechas.');
  });

  it('❌ un bloque que falla se dice, no tira los demás ni se lee como cero, y Reintentar sólo pide ése', () => {
    const { c, el, llega, falla, llegaBase, enVuelo, http, deBase, fixture } = montar();
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    llega('semana', bloque('semana', []));
    falla('mes');
    llega('antes', bloque('antes', []));
    expect(c.kpis()[0]).toMatchObject({ value: 5, state: 'parcial' });
    expect(el.textContent).toContain('No se pudieron cargar los tickets del 28/11/26 al 21/12/26: las cifras no los incluyen.');
    boton(el, /Reintentar/)!.click();
    expect(enVuelo()).toEqual(['mes']);
    expect(http.match(deBase).length).toBe(0);
    llega('mes', bloque('mes', [dia('2026-12-10', 2, 20)]));
    fixture.detectChanges();
    expect(c.kpis()[0].value).toBe(7);
    expect(boton(el, /Reintentar/)).toBeUndefined();
  });

  it('❌ «Ningún ticket sin factura» sólo con todos los bloques cargados: antes, sigue cargando; con uno fallido, error', () => {
    const { el, llega, falla, llegaBase } = montar();
    const vacia = /Ningún ticket sin factura en esta sucursal/;
    llegaBase(base('03', '8 Esquinas', []));
    llega('semana', bloque('semana', []));
    llega('mes', bloque('mes', []));
    expect(el.textContent).not.toMatch(vacia);
    expect(el.querySelector('.ls-sk')).toBeTruthy();
    falla('antes');
    expect(el.textContent).not.toMatch(vacia);
    expect(el.querySelector('.ls-error')?.textContent).toMatch(/No se pudieron cargar los tickets hasta el 27\/11\/26/);
    boton(el, /Reintentar/)!.click();
    llega('antes', bloque('antes', []));
    expect(el.textContent).toMatch(vacia);
  });

  it('con un rango, sólo importan los bloques que lo tocan', () => {
    const { c, llega, llegaBase } = montar({ desde: '2026-12-23', hasta: '2026-12-26' });
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    expect(c.cifrasCompletas()).toBe(false);
    llega('semana', bloque('semana', [dia('2026-12-24', 7, 200), dia('2026-12-27', 1, 1)]));
    expect(c.cifrasCompletas()).toBe(true);
    expect(c.kpis()[0]).toMatchObject({ value: 7 });
    expect(c.avisoCifras()).toBe('Las cifras cuentan los tickets del 23/12/26 al 26/12/26.');
  });

  it('❌ un rango cuyo bloque no ha llegado no se pinta en ceros: carga, y si falla, error', () => {
    const { c, el, llega, falla, llegaBase, enVuelo } = montar({ desde: '2026-11-01', hasta: '2026-11-10' });
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    llega('semana', bloque('semana', []));
    llega('mes', bloque('mes', []));
    enVuelo();
    expect(el.querySelector('.ls-sk')).toBeTruthy();
    expect(el.querySelector('app-metric-strip')).toBeNull();
    falla('antes');
    expect(el.querySelector('.ls-error')?.textContent).toMatch(/No se pudieron cargar los tickets/);
    expect(el.querySelector('app-metric-strip')).toBeNull();
    boton(el, /Reintentar/)!.click();
    llega('antes', bloque('antes', [dia('2026-11-05', 4, 40)]));
    expect(c.kpis()[0]).toMatchObject({ value: 4 });
  });

  it('❌ a medias, una cifra en cero es «—» y el total dice que es parcial; con todo cargado, cero es cero', () => {
    const { c, el, llega, falla, llegaBase } = montar();
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    expect(c.kpis().map((k) => [k.value, k.sub])).toEqual([[5, '$100.00 con impuestos · 1 día'], ['—', 'faltan fechas'], ['—', 'faltan fechas'], ['—', 'faltan fechas']]);
    llega('semana', bloque('semana', []));
    llega('mes', bloque('mes', []));
    falla('antes');
    expect(total(el)).toBe('Total parcial1 día · faltan fechas | 5 · $100.00 | — | —');
    boton(el, /Reintentar/)!.click();
    llega('antes', bloque('antes', []));
    expect(c.kpis().map((k) => [k.value, k.sub]).slice(1)).toEqual([[0, 'ninguno'], [0, 'ninguno'], [0, 'nada en cola']]);
    expect(total(el)).toBe('Total1 día | 5 · $100.00 | 0 tickets | 0 escritas');
  });

  it('al llegar un bloque, los días que se pueden convertir no cambian de lugar y ningún renglón se rehace', () => {
    const { c, el, llega, llegaBase, enVuelo } = montar();
    const ya = (fecha: string): DiaSinFacturaDto => ({ fecha, por_clase: { ya_facturado: { tickets: 1, importe: 1 } }, conversion: {} });
    llegaBase(base('03', '8 Esquinas', [ya('2026-12-29'), dia('2026-12-28', 5, 100)]));
    const [ayer, hoy] = [...el.querySelectorAll('tbody tr')];
    llega('semana', bloque('semana', [dia('2026-12-24', 7, 200)]));
    llega('mes', bloque('mes', []));
    enVuelo();
    llega('antes', bloque('antes', [dia('2026-03-13', 1, 5)]));
    expect(c.diasVisibles().map((d) => d.fecha)).toEqual(['2026-12-28', '2026-12-24', '2026-03-13', '2026-12-29']);
    const filas = [...el.querySelectorAll('tbody tr')];
    expect([filas[0] === ayer, filas[3] === hoy]).toEqual([true, true]);
  });

  it('el lector de pantalla oye un aviso al terminar, no uno por bloque', () => {
    const { el, llega, llegaBase, enVuelo } = montar();
    const oye = () => plano(el.querySelector('[role="status"].sr-only'));
    const dichos = [oye()];
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)])); dichos.push(oye());
    llega('semana', bloque('semana', [])); dichos.push(oye());
    llega('mes', bloque('mes', [])); dichos.push(oye());
    enVuelo();
    expect(dichos).toEqual(['', '', '', '']);
    llega('antes', bloque('antes', []));
    expect(oye()).toBe('1 día. Las cifras cuentan los tickets de todas las fechas.');
    // La pastilla de «actualizado hace…» trae el suyo; ni las cifras ni la tabla llevan otro.
    expect([...el.querySelectorAll('[aria-live]')].filter((x) => !x.closest('app-freshness-pill'))).toEqual([]);
  });

  it('pasar a otra sucursal sólo pide la sucursal: los otros días ya están', () => {
    const { c, llega, llegaBase, enVuelo } = montar();
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    llega('semana', bloque('semana', [], [dia('2026-12-24', 9, 90)]));
    llega('mes', bloque('mes', []));
    llega('antes', bloque('antes', []));
    c.pickSucursal('08');
    expect(enVuelo()).toEqual([]);
    const p = llegaBase(base('08', 'Morelia Abastos', [dia('2026-12-29', 1, 10)])).params;
    expect([p.get('sucursal'), p.get('bloque')]).toEqual(['08', 'hoy']);
    expect(c.kpis()[0].value).toBe(10);
  });

  it('❌ si la otra sucursal falla: no se pinta la anterior bajo su nombre, y Reintentar y la dirección siguen en la que se eligió', () => {
    const { c, el, llega, llegaBase, enVuelo, http, deBase, fixture } = montar();
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    llega('semana', bloque('semana', []));
    llega('mes', bloque('mes', []));
    enVuelo();
    llega('antes', bloque('antes', []));
    c.pickSucursal('08');
    fixture.detectChanges();
    expect([c.sucPedida(), c.data()]).toEqual(['08', null]);
    expect(el.querySelector('.ls-sk')).toBeTruthy();
    http.expectOne(deBase).flush('x', { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(el.querySelector('.ls-error')).toBeTruthy();
    expect(el.textContent).not.toContain('Días de 8 Esquinas');
    expect(TestBed.inject(Location).path()).toContain('sucursal=08');
    boton(el, /Reintentar/)!.click();
    expect(llegaBase(base('08', 'Morelia Abastos', [dia('2026-12-29', 1, 10)])).params.get('sucursal')).toBe('08');
    expect(el.textContent).toContain('Días de Morelia Abastos');
  });

  it('❌ entrar directo a una sucursal que falla: Reintentar pide ésa, no la de siempre', () => {
    const { c, http, deBase, fixture, el } = montar({ sucursal: '08' });
    http.expectOne(deBase).flush('x', { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(TestBed.inject(Location).path()).toContain('sucursal=08');
    boton(el, /Reintentar/)!.click();
    expect(http.expectOne(deBase).request.params.get('sucursal')).toBe('08');
    expect(c.sucPedida()).toBe('08');
  });

  it('❌ volver a la anterior: tras un fallo la carga otra vez, y antes de que conteste la nueva gana la última elegida', () => {
    const { c, llegaBase, http, deBase, fixture } = montar();
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    c.pickSucursal('08');
    http.expectOne(deBase).flush('x', { status: 500, statusText: 'Error' });
    c.pickSucursal('03');
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 6, 100)]));
    expect([c.err(), c.data()?.sucursal, c.kpis()[0].value]).toEqual([null, '03', 6]);
    c.pickSucursal('08');
    c.pickSucursal('03');
    const [a08, a03] = http.match(deBase);
    expect(a08.cancelled).toBe(true);
    a03.flush(base('03', '8 Esquinas', [dia('2026-12-28', 7, 100)]));
    fixture.detectChanges();
    expect([c.sucPedida(), c.data()?.sucursal, c.kpis()[0].value]).toEqual(['03', '03', 7]);
  });

  it('pasada la medianoche no se suman bloques cortados contra fechas distintas: se carga todo otra vez', () => {
    const { c, llega, llegaBase, enVuelo } = montar();
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)]));
    llega('semana', bloque('semana', [dia('2026-12-28', 5, 100)], [], '2026-12-30'));
    expect(c.data()).toBeNull();
    expect(enVuelo()).toEqual(['semana', 'mes']);
    llegaBase(base('03', '8 Esquinas', [dia('2026-12-29', 1, 1)], '2026-12-30'));
    llega('semana', bloque('semana', [dia('2026-12-28', 5, 100)], [], '2026-12-30'));
    expect(c.kpis()[0].value).toBe(6);
  });

  it('una sucursal que no viene en los bloques (la 00, por la dirección) se pide completa', () => {
    const { c, llegaBase, enVuelo } = montar({ sucursal: '00' });
    const { bloque: _b, ...completa } = base('00', 'CEDIS', [dia('2026-12-10', 4, 40)]);
    expect(llegaBase(completa).params.has('bloque')).toBe(false);
    expect(c.kpis()[0].value).toBe(4);
    expect(c.cifrasCompletas()).toBe(true);
    expect(enVuelo()).toEqual([]);
  });
});

describe('[CSU.35b] todas las sucursales', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('no espera a ninguna sucursal: pinta con el primer bloque, y hasta tenerlos todos ni cambia el orden ni dice «el día con más»', () => {
    const { c, el, llega, enVuelo, http, deBase } = montar({ sucursal: 'todas' });
    expect(http.match(deBase).length).toBe(0);
    expect(enVuelo()).toEqual(['hoy', 'semana', 'mes']);
    llega('hoy', bloque('hoy', [dia('2026-12-28', 5, 100)], [dia('2026-12-28', 1, 900)]));
    expect(c.resumenTodas().map((r) => [r.nombre, r.convertible.tickets, r.diaMayor])).toEqual([['8 Esquinas', 5, null], ['Morelia Abastos', 1, null]]);
    expect(total(el)).toBe('Total parcialfaltan fechas | 6 · $1,000.00 | — | —');
    expect(el.textContent).toContain('Cargando los tickets hasta el 27/12/26');
    llega('mes', bloque('mes', [], [dia('2026-12-10', 3, 1000)]));
    llega('semana', bloque('semana', []));
    expect(c.resumenTodas().map((r) => r.nombre)).toEqual(['8 Esquinas', 'Morelia Abastos']);
    enVuelo();
    llega('antes', bloque('antes', []));
    expect(c.resumenTodas().map((r) => [r.nombre, r.convertible.importe, r.diaMayor?.fecha])).toEqual([['Morelia Abastos', 1900, '2026-12-10'], ['8 Esquinas', 100, '2026-12-28']]);
    expect(total(el)).toBe('Total2 sucursales leídas | 9 · $2,000.00 | — | 0');
  });

  it('❌ un bloque que falla con los otros en vuelo no dice que las sucursales no contestaron', () => {
    const { c, el, llega, falla } = montar({ sucursal: 'todas' });
    falla('hoy');
    expect(el.querySelector('.ls-error')).toBeNull();
    expect(el.querySelector('.ls-sk')).toBeTruthy();
    llega('semana', bloque('semana', [dia('2026-12-24', 7, 200)]));
    expect(c.resumenTodas()[0].convertible.tickets).toBe(7);
    expect(el.textContent).toContain('No se pudieron cargar los tickets');
  });

  it('❌ a medias, una sucursal sin nada todavía no dice «ninguno»', () => {
    const { el, llega, enVuelo } = montar({ sucursal: 'todas' });
    llega('hoy', bloque('hoy', [dia('2026-12-28', 5, 100)]));
    const abastos = () => celdas([...el.querySelectorAll('tbody tr')].find((r) => /Morelia Abastos/.test(r.textContent ?? '')));
    expect(abastos()).toBe('Morelia Abastos | — | — | —');
    llega('semana', bloque('semana', []));
    llega('mes', bloque('mes', []));
    enVuelo();
    llega('antes', bloque('antes', []));
    expect(abastos()).toBe('Morelia Abastos | ninguno | — | —');
  });

  it('❌ si ningún bloque contesta, error con Reintentar; no una lista vacía ni en ceros', () => {
    const { el, falla, enVuelo } = montar({ sucursal: 'todas' });
    for (const b of ['hoy', 'semana', 'mes', 'antes'] as const) falla(b);
    expect(el.querySelector('.ls-error')).toBeTruthy();
    boton(el, /Reintentar/)!.click();
    expect(enVuelo()).toEqual(['hoy', 'semana', 'mes']);
  });

  it('abrir una sucursal desde la lista pide ésa y su día más grande', () => {
    const { c, llega, llegaBase, http, enVuelo } = montar({ sucursal: 'todas' });
    llega('hoy', bloque('hoy', [dia('2026-12-28', 5, 100)]));
    llega('semana', bloque('semana', []));
    llega('mes', bloque('mes', []));
    enVuelo();
    llega('antes', bloque('antes', []));
    c.abrirSucursal(c.resumenTodas()[0]);
    http.expectOne((r) => r.url.includes('/tickets-sin-factura/dia?fecha=2026-12-28&sucursal=03'));
    expect(llegaBase(base('03', '8 Esquinas', [dia('2026-12-28', 5, 100)])).params.get('sucursal')).toBe('03');
  });
});
